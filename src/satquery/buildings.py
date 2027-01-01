"""Approved building evidence. Never infer individual construction from count estimates."""
from dataclasses import dataclass
from datetime import date
import hashlib
import json
from pathlib import Path
import re

import httpx
import numpy as np
from PIL import Image
import rasterio as rio
from rasterio.features import geometry_mask
from rasterio.warp import transform_bounds, transform_geom, reproject, Resampling
from rasterio.windows import Window

from . import historical as h

ROOT = Path(__file__).resolve().parents[2]
RGB = ROOT / "data" / "buildings"
PILOT = ROOT / "outputs" / "building-pilot"
BUCKET = "https://storage.googleapis.com/open-buildings-temporal-data/"
NAME = "building_history"
COLLECTION = "GOOGLE/Research/open-buildings-temporal/v1"


def digest(path):
    with path.open("rb") as f:
        return hashlib.file_digest(f, "sha256").hexdigest()


def primary(aoi, years):
    """Only a registered, dated, overlapping, aligned 128 m chip is eligible."""
    pair = []
    for year in years:
        path = RGB / f"{year}.tif"
        if not path.is_file():
            return []
        try:
            with rio.open(path) as src:
                stamp = date.fromisoformat(src.tags()["ACQUISITION_DATE"])
                if (src.driver != "GTiff" or stamp.year != year or src.shape != (256, 256)
                        or src.dtypes != ("uint8",)*3 or not src.crs or not src.crs.is_projected
                        or src.crs.linear_units != "metre" or src.transform.a != .5
                        or src.transform.e != -.5 or src.transform.b or src.transform.d
                        or not src.read_masks().all()):
                    return []
                w, s, e, n = transform_bounds(src.crs, "EPSG:4326", *src.bounds)
                if not (aoi.west <= w and aoi.south <= s and e <= aoi.east and n <= aoi.north):
                    return []
                grid = dict(crs=str(src.crs), transform=list(src.transform)[:6])
                if pair and pair[0]["grid"] != grid:
                    return []
                pair.append(dict(year=year, date=str(stamp), sha256=digest(path), grid=grid,
                                 bounds=[w, s, e, n]))
        except (OSError, ValueError, KeyError, rio.errors.RasterioError):
            return []
    return pair


@dataclass(frozen=True)
class Request:
    aoi: h.ConfirmedAOI
    start_year: int
    end_year: int
    pair: list

    def record(self):
        return dict(aoi=self.aoi.record(), start_year=self.start_year, end_year=self.end_year,
                    pair=self.pair, source=COLLECTION, score_cutoffs=[.3, .7],
                    cross_check_block_m=4, google_years=[2016, 2023])


def build(aoi, start, end):
    if not 2016 <= start < end <= 2023:
        raise h.HistoricalValidationError("Google building history requires two different years within 2016–2023.")
    return Request(aoi, start, end, primary(aoi, (start, end)))


def display_grid(aoi):
    # Bound the Leaflet layer independently of the native count grid.
    base = h.build_analysis_grid(aoi)
    west, south, east, north = transform_bounds("EPSG:4326", base.crs, *aoi.bounds)
    left, bottom = np.floor(np.array([west,south])/4)*4
    right, top = np.ceil(np.array([east,north])/4)*4
    width, height = int((right-left)/4), int((top-bottom)/4)
    if width*height > 4_000_000:
        raise h.HistoricalValidationError("Choose a smaller building study area.")
    transform = rio.transform.from_origin(left, top, 4, 4)
    inside = geometry_mask([transform_geom("EPSG:4326",base.crs,aoi.geometry)],
                           (height,width), transform, invert=True)
    return h.AnalysisGrid(width,height,base.crs,transform,(left,bottom,right,top),4,inside)


def local(request, year):
    path = PILOT / f"{year}.tif"
    if not path.exists():
        return None
    try:
        meta = json.loads(path.with_suffix(".json").read_text())
        w, s, e, n = meta["bounds"]
        a = request.aoi
        if (meta["year"] == year and meta["url"].startswith(BUCKET + "v1/geotiffs/")
                and w <= a.west and s <= a.south and e >= a.east and n >= a.north):
            return dict(path=str(path), url=meta["url"], sha256=digest(path), bands=[1, 2])
    except (OSError, ValueError, KeyError, TypeError):
        pass
    return None


def catalogue():
    names = []
    params = dict(prefix="v1/manifests/", fields="items(name),nextPageToken", maxResults=1000)
    for _ in range(20):
        response = httpx.get(
            "https://storage.googleapis.com/storage/v1/b/open-buildings-temporal-data/o",
            params=params, timeout=30)
        response.raise_for_status()
        result = response.json()
        names.extend(item["name"] for item in result["items"])
        if not result.get("nextPageToken"):
            return names
        params["pageToken"] = result["nextPageToken"]
    raise ValueError("Incomplete manifest listing")


def remote(names, grid, year):
    epsg = grid.crs.to_epsg()
    w, s, e, n = grid.bounds
    for name in names:
        if not re.fullmatch(f"v1/manifests/[0-9a-f]+_EPSG_{epsg}_{year}_06_30.json", name):
            continue
        response = httpx.get(BUCKET + name, timeout=30)
        response.raise_for_status()
        data = response.json()
        if [b["id"] for b in data["bands"]] != ["building_fractional_count", "building_height", "building_presence"]:
            raise ValueError("Unexpected bands")
        for tile in data["tilesets"][0]["sources"]:
            a, dim = tile["affineTransform"], tile["dimensions"]
            x, y = a["translateX"], a["translateY"]
            if x <= w and y >= n and x + dim["width"]*.5 >= e and y - dim["height"]*.5 <= s:
                uri = data["uriPrefix"] + tile["uris"][0]
                if not re.fullmatch(f"gs://open-buildings-temporal-data/v1/geotiffs/[0-9a-f]+_{year}_06_30/tile_[A-Za-z0-9_-]+.tif", uri):
                    raise ValueError("Unexpected source")
                url = BUCKET + uri.split("/", 3)[3]
                return dict(path=url, url=url, manifest=name, bands=[1, 3])
    raise ValueError("No single tile covers this area")


def read_year(source, request, grid, year, folder):
    """Sum fractional counts at native spacing in strips. Display at 4 m."""
    aoi = request.aoi
    score = np.full(grid.aoi_mask.shape, -99, dtype="float32")
    chip = None
    total = count = good = 0
    with rio.Env(GDAL_DISABLE_READDIR_ON_OPEN="EMPTY_DIR", GDAL_HTTP_TIMEOUT="30",
                 GDAL_HTTP_MAX_RETRY="2"), rio.open(source["path"]) as src:
        if (src.crs != grid.crs or src.res != (.5, .5) or src.transform.b or src.transform.d
                or src.transform.e >= 0 or src.transform.a <= 0):
            raise ValueError("Unexpected grid")
        geom = transform_geom("EPSG:4326", src.crs, aoi.geometry)
        win = src.window(*transform_bounds("EPSG:4326", src.crs, *aoi.bounds))
        x, y = int(np.floor(win.col_off)), int(np.floor(win.row_off))
        right, bottom = int(np.ceil(win.col_off+win.width)), int(np.ceil(win.row_off+win.height))
        if x < 0 or y < 0 or right > src.width or bottom > src.height:
            raise ValueError("Incomplete footprint")
        # Mark every 4 m cell touched by an invalid source sample, including
        # samples straddling a grid edge. Process bounded strips like the counts.
        supported = grid.aoi_mask.copy()
        for top in range(y, bottom, 512):
            window = Window(x, top, right-x, min(512, bottom-top))
            c, p = src.read(source["bands"], window=window)
            inside = geometry_mask([geom], c.shape, src.window_transform(window), invert=True)
            valid = inside & np.isfinite(c) & (c >= 0) & (c <= 1) & (p >= 0) & (p <= 1)
            missing = inside & ~valid
            if missing.any():
                rr, cc = np.nonzero(missing)
                for offset in (0.0001, 0.9999):
                    cols = np.floor((src.transform.c + (x+cc+offset)*.5 - grid.transform.c)/4).astype(int)
                    for vertical in (0.0001, 0.9999):
                        rows = np.floor((grid.transform.f - src.transform.f + (top+rr+vertical)*.5)/4).astype(int)
                        supported[rows.clip(0,grid.height-1), cols.clip(0,grid.width-1)] = False
            count += c[valid].sum(dtype=float)
            good += int(valid.sum())
            total += int(inside.sum())
        reproject(rio.band(src, source["bands"][1]), score, dst_transform=grid.transform,
                  dst_crs=grid.crs, src_nodata=-99, dst_nodata=-99, resampling=Resampling.average)
        if request.pair and year in (request.start_year, request.end_year):
            target = request.pair[0]["grid"]
            chip = np.full((256, 256), -99, "float32")
            reproject(rio.band(src, source["bands"][1]), chip, dst_crs=target["crs"],
                      dst_transform=rio.Affine(*target["transform"]), src_nodata=-99,
                      dst_nodata=-99, resampling=Resampling.nearest)
    valid = grid.aoi_mask & (score >= 0) & (score <= 1)
    if not good or not valid.any():
        raise ValueError("No valid data")
    stem = folder / str(year)
    h._write_analysis_raster(Path(f"{stem}-valid-mask.tif"), valid, grid, 0, "uint8")
    h._write_analysis_raster(Path(f"{stem}-presence.tif"), np.where(valid, score, -99), grid, -99, "float32")
    rgb = np.stack([np.interp(score, [0, .5, 1], colors) for colors in
                    [(10, 24, 142), (24, 119, 245), (40, 157, 225)]], axis=2)
    Image.fromarray(rgb.astype("uint8")).save(f"{stem}-presence.png")
    h._write_analysis_raster(Path(f"{stem}-support.tif"), supported, grid, 0, "uint8")
    fingerprints = {key:digest(Path(f"{stem}-{key}.tif")) for key in ("presence","support","valid-mask")}
    return dict(year=year, date=str(year), coverage=good/total, hashes=fingerprints,
                estimate=float(count) if good == total else None,
                source={k:v for k,v in source.items() if k != "path"}), chip


def infer(pair, folder):
    from . import change_agent as mci
    paths = []
    for item in pair:
        path = RGB / f"{item['year']}.tif"
        if digest(path) != item["sha256"]:
            raise ValueError("Pair changed")
        with rio.open(path) as src:
            image = np.moveaxis(src.read(), 0, -1)
        paths.append(folder / f"{item['year']}.png")
        Image.fromarray(image).save(paths[-1])
    args = mci.build_parser().parse_args(["--before", str(paths[0]), "--after", str(paths[1]),
        "--device", "cpu", "--checkpoint", str(ROOT/"weights"/"MCI_model.pth"),
        "--output-dir", str(folder/"mci")])
    mci.run(args)
    with Image.open(folder/"mci"/"class_mask.png") as image:
        return np.asarray(image) == 2


def compare(mask, first, last):
    # Compare non-directional change signals on the common chip at 4 m.
    def blocks(a):
        return a.reshape(32, 8, 32, 8)
    valid = blocks((first >= 0) & (first <= 1) & (last >= 0) & (last <= 1)).all(axis=(1, 3))
    a, b = (blocks(p).mean(axis=(1, 3)) for p in (first, last))
    google = ((a <= .3) & (b >= .7)) | ((b <= .3) & (a >= .7))
    mci = blocks(mask).any(axis=(1, 3))
    return dict(valid=int(valid.sum()), both=int((valid & mci & google).sum()),
                google_only=int((valid & ~mci & google).sum()), mci_only=int((valid & mci & ~google).sum()))


@dataclass(frozen=True)
class BuildingWorkflow:
    name: str = NAME
    version: str = "1.0"

    def execute(self, request, approved_arguments, output_root, cache_root):
        req = build(h.confirm_aoi(request.aoi.bounds), request.start_year, request.end_year)
        if req.record() != approved_arguments:
            raise h.HistoricalValidationError("Building inputs changed. Review again.")
        folder = output_root / "buildings"
        folder.mkdir()
        grid = display_grid(req.aoi)
        rows, chips, names = [], {}, None
        for year in range(req.start_year, req.end_year+1):
            try:
                source = local(req, year)
                if not source:
                    if names is None:
                        names = catalogue()
                    source = remote(names, grid, year)
                row, chip = read_year(source, req, grid, year, folder)
                if chip is not None:
                    chips[year] = chip
            except (OSError, ValueError, KeyError, httpx.HTTPError, rio.errors.RasterioError) as exc:
                row = dict(year=year, date=None, coverage=None, estimate=None, error=type(exc).__name__)
            rows.append(row)
        check = dict(status="no_pair")
        if req.pair:
            try:
                mask = infer(req.pair, folder)
                check = dict(status="missing_endpoint", predicted_pixels=int(mask.sum()))
                if len(chips)==2:
                    stats = compare(mask, chips[req.start_year], chips[req.end_year])
                    check.update(stats, status="compared" if stats["valid"] else "no_overlap")
            except Exception as exc:
                check = dict(status="primary_failed", error=type(exc).__name__)
        available = [r["year"] for r in rows if r["date"]]
        missing = [r["year"] for r in rows if not r["date"]]
        complete = all(r["estimate"] is not None for r in rows)
        status = "success" if complete and check["status"] in ("compared","no_pair") else "partial"
        if not available and "predicted_pixels" not in check:
            status = "no_data"
        record = dict(request=req.record(), grid=dict(grid.record(), continuous_resampling="average"),
                      available_years=available, missing_years=missing, status=status,
                      outcome=dict(available_count=len(available), requested_count=len(rows), check=check),
                      buildings=rows, outputs=dict(execution_record=str((folder/"run.json").resolve())))
        h._atomic_json(folder/"run.json", record)
        return record
