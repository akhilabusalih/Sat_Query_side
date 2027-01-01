"""Full calendar Sentinel-2 screening and monthly NDVI on a fixed study grid."""
from dataclasses import dataclass
from datetime import datetime, timezone
from itertools import groupby
import json
from pathlib import Path
from urllib.parse import urljoin, urlsplit
import warnings

import httpx
import numpy as np

from . import historical as h

SEARCH = h.EARTH_SEARCH_URL + "/search"
CAPABILITY = "monthly_vegetation"
MIN_COVERAGE = 0.8
EPSILON = 1e-6


@dataclass(frozen=True)
class MonthlyRequest:
    aoi: h.ConfirmedAOI
    start_year: int
    end_year: int

    @property
    def years(self):
        return range(self.start_year, self.end_year + 1)

    def record(self):
        return dict(aoi=self.aoi.record(), start_year=self.start_year, end_year=self.end_year,
                    cadence="calendar month UTC", reducer="median of acquisition NDVI per pixel",
                    valid_scl_classes=list(h.VALID_SCL_CLASSES), denominator_epsilon=EPSILON,
                    minimum_mean_coverage=MIN_COVERAGE)


def build_monthly_request(aoi, start, end):
    validated = h.build_request(aoi, start, end)
    return MonthlyRequest(validated.aoi, validated.start_year, validated.end_year)


def _fetch(url, body):
    if body is not None:
        return h._post_json(url, body)
    response = httpx.get(url, timeout=30)
    response.raise_for_status()
    return response.json()


def _discover(request, year, transport):
    query = dict(collections=[h.HISTORICAL_COLLECTION], bbox=list(request.aoi.bounds),
                 datetime=f"{year}-01-01T00:00:00Z/{year}-12-31T23:59:59.999999Z", limit=100)
    url, body = SEARCH, query
    visited, scenes, issues = set(), {}, []
    matched = None
    pages = 0
    try:
        for _ in range(100):
            key = (url, json.dumps(body, sort_keys=True))
            if key in visited:
                issues.append("repeated page")
                break
            visited.add(key)
            page = transport(url, body)
            pages += 1
            if not isinstance(page["features"], list):
                raise ValueError()
            total = page.get("numberMatched", (page.get("context") or {}).get("matched"))
            if total is not None:
                matched = int(total)
            for item in page["features"]:
                try:
                    stamp = datetime.fromisoformat(item["properties"]["datetime"])
                    if not stamp.tzinfo or item["collection"] != h.HISTORICAL_COLLECTION:
                        raise ValueError()
                    stamp = stamp.astimezone(timezone.utc)
                    if stamp.year != year or not isinstance(item["id"], str) or not item["id"]:
                        raise ValueError()
                    scenes[item["id"]] = (stamp, item)
                except (KeyError, TypeError, ValueError):
                    issues.append("invalid catalogue item")
            link = next((l for l in page.get("links", []) if l["rel"] == "next"), None)
            if not link:
                if matched is None and len(page["features"]) >= query["limit"]:
                    issues.append("full page without continuation or total")
                break
            url = urljoin(url, link["href"])
            if url.split("?")[0] != SEARCH or urlsplit(url).fragment:
                raise ValueError("Unexpected search endpoint")
            method = link.get("method", "GET").upper()
            if method == "POST":
                body = {**query, **link["body"]} if link.get("merge") else link["body"]
                if not isinstance(body, dict):
                    raise ValueError()
            elif method == "GET":
                body = None
            else:
                raise ValueError()
        else:
            issues.append("pagination limit")
    except (OSError, httpx.HTTPError, h.HistoricalNetworkError, KeyError, TypeError,
            ValueError, AttributeError) as error:
        issues.append(type(error).__name__)
    if matched is not None and matched != len(scenes):
        issues.append("catalogue count mismatch")
    return list(scenes.values()), dict(year=year, query=query, pages=pages, matched=matched,
                                      found=len(scenes), issues=sorted(set(issues)))


def _acquisition(scene):
    stamp, item = scene
    props = item["properties"]
    # Adjacent tiles from the same pass can have slightly different sensing times.
    orbit = props.get("sat:relative_orbit")
    return (stamp.date().isoformat(), props.get("platform") or "",
            str(orbit) if orbit is not None else stamp.isoformat())


def _screen(item, grid, request, cache_root, reader, source):
    def load(key):
        asset = h.load_asset(item, key, grid, request.aoi.cache_key, cache_root, reader=reader)
        source["assets"][key] = dict(asset.record, cache_status=asset.cache_status)
        return asset

    scl = load("scl")
    mask = grid.aoi_mask & scl.valid & np.isin(scl.values, h.VALID_SCL_CLASSES)
    if not mask.any():
        source["status"] = "masked"
        return None
    red, nir = load("red"), load("nir")
    _, _, index, valid = h.calculate_ndvi(red.values, nir.values, 1., 0., 1., 0.,
                                          mask & red.valid & nir.valid, EPSILON)
    valid &= np.isfinite(index) & (np.abs(index) <= 1)
    source["valid_pixels"] = int(valid.sum())
    source["status"] = "usable" if valid.any() else "invalid"
    return np.where(valid, index, np.nan).astype("float32") if valid.any() else None


def _composite(period, scenes, grid, request, cache_root, reader, directory, sources):
    label = f"{period // 100}-{period % 100:02d}"
    dates, stack = [], []
    failed = usable = 0
    scenes.sort(key=lambda scene: (_acquisition(scene), scene[1]["id"]))
    for key, tiles in groupby(scenes, key=_acquisition):
        mosaic = np.full(grid.aoi_mask.shape, np.nan, dtype="float32")
        for stamp, item in tiles:
            source = dict(id=item["id"], datetime=stamp.isoformat(), acquisition=key, assets={})
            sources.append(source)
            try:
                values = _screen(item, grid, request, cache_root, reader, source)
            except (h.HistoricalNetworkError, OSError, ValueError, KeyError, TypeError) as exc:
                source.update(status="failed", error=type(exc).__name__)
                failed += 1
                continue
            if values is not None:
                usable += 1
                np.copyto(mosaic, values, where=np.isnan(mosaic))
        if np.isfinite(mosaic).any():
            stack.append(mosaic)
            dates.append(key[0])
    month = dict(period=period, label=label, found=len(scenes), usable=usable, failed=failed,
                 dates=dates, mean=None, coverage=None, status="no clear pixels" if scenes else "no scenes")
    if not stack:
        return month
    count = np.zeros(grid.aoi_mask.shape, dtype="uint16")
    for values in stack:
        count += np.isfinite(values)
    valid = count > 0
    coverage = int(valid.sum()) / int(grid.aoi_mask.sum())
    median = np.full(count.shape, np.nan, dtype="float32")
    # Bound temporary sorting arrays independently of grid size.
    rows = max(1, 500_000 // (grid.width * len(stack)))
    with warnings.catch_warnings():
        warnings.filterwarnings("ignore", message="All-NaN slice encountered", category=RuntimeWarning)
        for i in range(0, grid.height, rows):
            median[i:i+rows] = np.nanmedian([v[i:i+rows] for v in stack], axis=0)
    month.update(coverage=coverage, status="low coverage")
    if coverage >= MIN_COVERAGE:
        month.update(mean=float(median[valid].mean(dtype="float64")), status="available")
    h._write_analysis_raster(directory / f"{label}-ndvi.tif", median, grid, h.FLOAT_NODATA, "float32")
    h._write_analysis_raster(directory / f"{label}-valid-mask.tif", valid, grid, 0, "uint8")
    h._write_analysis_raster(directory / f"{label}-observations.tif", count, grid, 0, "uint16")
    h.render_ndvi(median).save(directory / f"{label}-ndvi.png")
    return month


def run_monthly(request, output_root: Path, cache_root: Path, transport=_fetch, asset_reader=None):
    directory = output_root / "monthly"
    directory.mkdir(parents=True, exist_ok=False)
    grid = h.build_analysis_grid(request.aoi)
    started = datetime.now(timezone.utc)
    months, sources, searches = [], [], []

    def progress(label):
        try:
            h._atomic_json(directory / "progress.json",
                           dict(stage=label, completed=len(months), total=len(request.years)*12,
                                screened=len(sources)))
        except PermissionError:
            pass  # A concurrent Windows reader may briefly prevent replacing this optional file.

    for year in request.years:
        progress(f"Searching {year}")
        scenes, search = _discover(request, year, transport)
        searches.append(search)
        for number in range(1, 13):
            period = year * 100 + number
            subset = [scene for scene in scenes if scene[0].month == number]
            progress(f"Processing {year}-{number:02d} · {len(subset)} scenes")
            month = _composite(period, subset, grid,
                               request, cache_root, asset_reader, directory / "months", sources)
            month["incomplete"] = bool(search["issues"] or month["failed"])
            if month["incomplete"]:
                month.update(status="incomplete", mean=None)
            if period >= started.year * 100 + started.month:
                month.update(status="month in progress" if number == started.month else "future", mean=None)
            months.append(month)
    periods = [m["period"] for m in months if m["dates"]]
    years = sorted({p // 100 for p in periods})
    complete = sum(m["mean"] is not None for m in months)
    outcome = dict(available_count=len(periods), requested_count=len(months), means=complete,
                   screened=len(sources), usable=sum(m["usable"] for m in months),
                   failed=sum(m["failed"] for m in months),
                   incomplete_searches=[s["year"] for s in searches if s["issues"]])
    path = directory / "run.json"
    record = dict(request=request.record(), grid=grid.record(), started=started.isoformat(),
                  status="success" if complete == len(months) else "partial" if periods else
                  "incomplete" if outcome["failed"] or outcome["incomplete_searches"] else "no_data",
                  outcome=outcome, months=months, sources=sources, searches=searches,
                  available_periods=periods, available_years=years,
                  missing_years=sorted(set(request.years) - set(years)),
                  outputs={"execution_record": str(path.resolve())})
    h._atomic_json(path, record)
    progress("Saving result")
    return record
