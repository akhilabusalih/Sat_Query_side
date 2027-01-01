"""Read-only comparisons of approved, saved Google presence scores."""
from base64 import b64encode
from io import BytesIO

import numpy as np
from PIL import Image
import rasterio as rio
from rasterio.warp import reproject, transform_bounds, transform
from rasterio.transform import from_bounds, rowcol
from fastapi import HTTPException

from .. import buildings as b
from ..raster_change import difference

VERSION = "presence-delta-1"


def read(folder, item, grid, fingerprints):
    year = item["year"]
    hashes = item.get("hashes")
    if not hashes and item.get("coverage") != 1:
        raise HTTPException(422, "Older partial observation lacks cell support. Use Presence or review a new run.")

    def band(key):
        path = (folder / f"{year}-{key}.tif").resolve()
        if path.parent != folder:
            raise ValueError()
        fingerprint = b.digest(path)
        if hashes and hashes[key] != fingerprint:
            raise ValueError()
        fingerprints[path.name] = fingerprint
        with rio.open(path) as src:
            if (src.crs != grid.crs or src.transform != grid.transform or
                    src.shape != grid.aoi_mask.shape or src.count != 1):
                raise ValueError()
            return src.read(1)
    scores = band("presence")
    valid = (band("valid-mask") == 1) & (scores >= 0) & (scores <= 1)
    if hashes:
        valid &= band("support") == 1
    return scores, valid


def render(result, classes, grid, bounds, visible, palette):
    colors = [(245, 132, 24), (0, 147, 255)] if palette == "blue" else [(230, 63, 62), (15, 185, 116)]
    rgba = np.zeros((*classes.shape, 4), "uint8")
    for kind, color in enumerate([(145, 151, 160), (155, 163, 172), *colors], 1):
        if not visible & (1 << (kind-1)):
            continue
        pixels = classes == kind
        rgba[pixels,:3] = color
        if kind == 1:
            y, x = np.nonzero(pixels)
            rgba[y,x,3] = np.where((x+y)%6 < 2, 255, 65)
        elif kind == 2:
            rgba[pixels,3] = 90
        else:
            rgba[pixels,3] = 65 + 190*np.abs(result.delta[pixels])
    target = np.zeros_like(rgba)
    extent = transform_bounds("EPSG:4326", "EPSG:3857", *bounds)
    reproject(np.moveaxis(rgba,-1,0), np.moveaxis(target,-1,0),
              src_transform=grid.transform, src_crs=grid.crs,
              dst_transform=from_bounds(*extent, grid.width, grid.height), dst_crs="EPSG:3857")
    stream = BytesIO()
    Image.fromarray(target).save(stream, format="PNG", compress_level=2)
    return b64encode(stream.getvalue()).decode("ascii")


def compare(record, folder, start, end, minimum, visible, palette, hotspots, lat, lon):
    if "buildings" not in record:
        raise HTTPException(422, "This analysis does not support presence changes.")
    items = {x["year"]:x for x in record["buildings"] if x["date"]}
    if start >= end or start not in items or end not in items:
        raise HTTPException(422, "Select two available years in chronological order.")
    bounds = record["request"]["aoi"]["bounds_wgs84"]
    grid = b.display_grid(b.h.confirm_aoi(tuple(bounds)))
    saved = record["grid"]
    if (saved["crs"] != str(grid.crs) or saved["transform"][:6] != list(grid.transform)[:6]
            or saved["width"] != grid.width or saved["height"] != grid.height):
        raise ValueError()
    fingerprints = {}
    a, va = read(folder, items[start], grid, fingerprints)
    z, vz = read(folder, items[end], grid, fingerprints)
    area = grid.aoi_mask
    # Exclude the perimeter where averaging could incorporate samples outside the AOI.
    interior = np.zeros_like(area)
    interior[1:-1,1:-1] = np.logical_and.reduce(
        [area[i:i+grid.height-2,j:j+grid.width-2] for i in range(3) for j in range(3)])
    valid = va & vz & interior
    if lat is not None or lon is not None:
        if lat is None or lon is None:
            raise HTTPException(422, "Choose a map point.")
        x,y = transform("EPSG:4326", grid.crs, [lon], [lat])
        r,c = rowcol(grid.transform, x[0], y[0])
        if not (0 <= r < grid.height and 0 <= c < grid.width and area[r,c]):
            raise HTTPException(422, "Select a cell inside the saved boundary.")
        if not valid[r,c]:
            return dict(valid=False)
        return dict(valid=True, first=float(a[r,c]), last=float(z[r,c]), mean=float(z[r,c]-a[r,c]))
    if not valid.any():
        raise HTTPException(422, "No jointly supported interior cells. Comparison withheld.")
    result = difference(a,z,area,valid)
    classes = result.classes(minimum)
    shares = np.bincount(classes.ravel(), minlength=5)[1:] / result.summary["total"]
    regions = result.regions(classes, grid) if hotspots else []
    return dict(summary=result.summary, shares=shares.tolist(), regions=regions,
                image=render(result, classes, grid, bounds, visible, palette),
                provenance=dict(version=VERSION, collection=b.COLLECTION, start=start, end=end,
                    filter=minimum, hotspots=hotspots, sources=fingerprints,
                    legacy=any(not items[y].get("hashes") for y in (start,end))))
