"""Display saved Sentinel-2 observations in Leaflet without running analysis."""
from io import BytesIO
import json
from threading import Lock
from typing import Literal
from uuid import UUID, uuid4

from fastapi import APIRouter, Depends, HTTPException, Response
import numpy as np
from PIL import Image
import rasterio
from rasterio.transform import from_bounds
from rasterio.warp import reproject, transform_bounds, Resampling

from . import analysis, history as h


router = APIRouter(prefix=analysis.router.prefix)
# Paired layers arrive together. Serialize GDAL display operations to avoid
# intermittent missing-geotransform warnings during concurrent array warps.
_display_lock = Lock()


def _record(actor, chat, run):
    with h.engine().begin() as db:
        h.owned(db, actor, chat)
        row = h.execute(db, analysis._RECORDS + """
            WHERE a.chat=:chat AND d.run_id=:run AND r.status='completed'""",
            chat=chat, run=run).mappings().first()
    if not row:
        raise HTTPException(404, "Analysis unavailable.")
    try:
        root = (analysis.OUTPUT / str(run)).resolve()
        path = (root / row["details"]["record"]).resolve()
        if (root.parent != analysis.OUTPUT.resolve() or path.parent.parent != root
                or path.name != "run.json"):
            raise ValueError()
        record = json.loads(path.read_text(encoding="utf8"))
        if (record["request"] != row["snapshot"]["request"]
                or record["available_years"] != row["details"]["available_years"]
                or record["outcome"] != row["details"]["outcome"]):
            raise ValueError()
        if row["snapshot"]["capability"] == analysis.CAPABILITY:
            if (record["months"] != row["details"]["months"]
                    or record["available_periods"] != row["details"]["available_periods"]):
                raise ValueError()
        if record.get("buildings") != row["details"].get("buildings"):
            raise ValueError()
        return row, record, path.parent
    except (OSError, ValueError, KeyError, TypeError):
        raise HTTPException(410, "The saved analysis file is missing or inconsistent.") from None


@router.get("/{run}/viewer")
def viewer(chat: UUID, run: UUID, actor=Depends(h.local_actor)):
    row, record, _ = _record(actor, chat, run)
    if "months" in row["details"]:
        return {"version": row["area_version"], "bounds": record["request"]["aoi"]["bounds_wgs84"],
                "months": record["months"], "years": [], "outcome": record["outcome"]}
    if "buildings" in record:
        return dict(version=row["area_version"], bounds=record["request"]["aoi"]["bounds_wgs84"],
                    buildings=record["buildings"], years=[], outcome=record["outcome"])
    trend = record["common_valid_trend"]
    validity = record["outcome"]["trend_validity"]
    means = {entry["year"]: entry["mean"] for entry in trend.get("annual_statistics", [])
             if validity != "withheld"}
    return {
        "version": row["area_version"], "bounds": record["request"]["aoi"]["bounds_wgs84"],
        "validity": validity, "pixels": trend["pixels"], "coverage": trend["coverage"],
        "years": [dict(item, mean=means.get(item["year"])) for item in row["details"]["observations"]],
    }


def _project(directory, item, layer, bounds, grid):
    # Only read the known files in this run. Never follow paths supplied by a client
    # or absolute paths from another machine inside an exported execution record.
    folder = directory / "annual"
    if layer == "presence":
        folder = directory
        stem = str(item["year"])
    elif "period" in item:
        folder = directory / "months"
        stem = f'{item["period"] // 100}-{item["period"] % 100:02d}'
    else:
        stem = f'{item["year"]}-{item["date"]}'
    suffix = "presence" if layer == "presence" else "ndvi" if layer == "ndvi" else "true-color"
    image = (folder / f"{stem}-{suffix}.png").resolve()
    mask = (folder / f"{stem}-valid-mask.tif").resolve()
    if any(p.parent != folder for p in (image, mask)):
        raise ValueError()
    with _display_lock, rasterio.open(mask) as src, Image.open(image) as rgb:
        if (str(src.crs) != grid["crs"] or list(src.transform)[:6] != grid["transform"][:6]
                or src.shape != (grid["height"], grid["width"])):
            raise ValueError("Display grid differs from the analysis record")
        if rgb.size != (src.width, src.height) or src.width * src.height > 4_000_000:
            raise ValueError()
        rgba = np.array(rgb.convert("RGBA"))
        rgba[:, :, 3] = (src.read(1) == 1).astype("uint8") * 255
        target = np.zeros_like(rgba)
        # Restrict the projected display to the exact requested bounds. The
        # analysis grid includes a small margin and can be rotated relative to north.
        extent = transform_bounds("EPSG:4326", "EPSG:3857", *bounds)
        reproject(np.moveaxis(rgba, -1, 0), np.moveaxis(target, -1, 0),
                  src_transform=src.transform, src_crs=src.crs,
                  dst_transform=from_bounds(*extent, src.width, src.height),
                  dst_crs="EPSG:3857", resampling=Resampling.nearest)
    buffer = BytesIO()
    Image.fromarray(target).save(buffer, format="PNG")
    return buffer.getvalue()


@router.get("/{run}/viewer/{year}/{layer}")
def overlay(chat: UUID, run: UUID, year: int, layer: Literal["rgb", "ndvi", "presence"],
            actor=Depends(h.local_actor)):
    row, record, directory = _record(actor, chat, run)
    item = next((o for o in row["details"]["observations"] if o["year"] == year and o["date"]), None)
    if "months" in row["details"] and layer == "ndvi" and year in record["available_periods"]:
        item = {"period": year}
    if layer == "presence":
        item = {"year": year} if "buildings" in record and year in record["available_years"] else None
    if not item:
        raise HTTPException(404, "No usable observation for this period and layer.")
    try:
        content = _project(directory, item, layer, record["request"]["aoi"]["bounds_wgs84"], record["grid"])
    except (OSError, ValueError, KeyError, TypeError, rasterio.errors.RasterioError):
        raise HTTPException(410, "Imagery missing or unreadable.") from None
    return Response(content, media_type="image/png")

@router.get("/{run}/changes")
def changes(chat: UUID, run: UUID, start: int, end: int, minimum: float = 0.3,
            visible: int = 13, palette: Literal["blue", "green"] = "blue",
            hotspots: bool = False, lat: float | None = None, lon: float | None = None,
            actor=Depends(h.local_actor)):
    from .change_view import compare
    if not (0 <= minimum <= 1 and 0 <= visible <= 15 and
            (lat is None or -85 <= lat <= 85) and (lon is None or -180 <= lon <= 180)):
        raise HTTPException(422, "Invalid display settings or coordinates.")
    row, record, folder = _record(actor, chat, run)
    try:
        with _display_lock:
            data = compare(record, folder, start, end, minimum, visible, palette, hotspots, lat, lon)
    except (OSError, ValueError, KeyError, TypeError, rasterio.errors.RasterioError):
        raise HTTPException(410, "Saved comparison evidence is missing, altered or misaligned.") from None
    if "provenance" in data:
        data["reference"] = str(uuid4())
        regions = [{k:v for k,v in r.items() if k != "geometry"} for r in data["regions"] or []]
        with h.engine().begin() as db:
            h.event(db, actor, chat, None, "comparison_viewed", analysis_run=str(run),
                    area_version=row["area_version"], reference=data["reference"], regions=regions,
                    summary=data["summary"], shares=data["shares"], **data["provenance"])
    return data
