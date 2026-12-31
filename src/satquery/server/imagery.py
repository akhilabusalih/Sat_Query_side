"""Display saved annual observations in Leaflet without running analysis."""
from io import BytesIO
import json
from threading import Lock
from typing import Literal
from uuid import UUID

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
        return row, record, path.parent
    except (OSError, ValueError, KeyError, TypeError):
        raise HTTPException(410, "The saved analysis file is missing or inconsistent.") from None


@router.get("/{run}/viewer")
def viewer(chat: UUID, run: UUID, actor=Depends(h.local_actor)):
    row, record, _ = _record(actor, chat, run)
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
    stem = f'{item["year"]}-{item["date"]}'
    suffix = "ndvi" if layer == "ndvi" else "true-color"
    image = (directory / "annual" / f"{stem}-{suffix}.png").resolve()
    mask = (directory / "annual" / f"{stem}-valid-mask.tif").resolve()
    if any(p.parent != directory / "annual" for p in (image, mask)):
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
def overlay(chat: UUID, run: UUID, year: int, layer: Literal["rgb", "ndvi"],
            actor=Depends(h.local_actor)):
    row, record, directory = _record(actor, chat, run)
    item = next((o for o in row["details"]["observations"] if o["year"] == year and o["date"]), None)
    if not item:
        raise HTTPException(404, "No usable observation for this year.")
    try:
        content = _project(directory, item, layer, record["request"]["aoi"]["bounds_wgs84"], record["grid"])
    except (OSError, ValueError, KeyError, TypeError, rasterio.errors.RasterioError):
        raise HTTPException(410, "Imagery missing or unreadable.") from None
    return Response(content, media_type="image/png")
