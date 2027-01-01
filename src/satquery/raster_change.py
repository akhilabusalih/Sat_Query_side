"""Common-grid score differences. Display filters never modify the observations."""
from dataclasses import dataclass
from heapq import nlargest

import numpy as np
from rasterio.features import shapes, geometry_mask, geometry_window
from rasterio.warp import transform_geom
from rasterio.windows import transform as window_transform


@dataclass
class Difference:
    area: np.ndarray
    valid: np.ndarray
    delta: np.ndarray
    summary: dict

    def classes(self, minimum):
        # 0 outside, 1 missing, 2 below, 3 decrease, 4 increase.
        result = self.area.astype("uint8")
        result[self.valid] = 2
        shown = self.valid & (np.abs(self.delta) >= minimum)
        result[shown & (self.delta < 0)] = 3
        result[shown & (self.delta > 0)] = 4
        return result

    def regions(self, classes, grid):
        # Bound polygonization on noisy rasters. Never present a truncated ranking.
        active = classes >= 3
        borders = sum(np.count_nonzero(np.diff(np.where(active, classes, 0), axis=i))
                      for i in (0, 1))
        if borders > 60000:
            return None
        parts = shapes(classes, mask=active, connectivity=4, transform=grid.transform)
        def candidates():
            for polygon, kind in parts:
                window = geometry_window(grid, [polygon])
                mask = geometry_mask([polygon], (int(window.height), int(window.width)),
                                     window_transform(window, grid.transform), invert=True)
                size = int(mask.sum())
                if size >= 4:
                    yield size, polygon, float(self.delta[window.toslices()][mask].mean(dtype="float64"))
        result = []
        for size, polygon, mean in nlargest(3, candidates(), key=lambda part: part[0]):
            result.append(dict(geometry=transform_geom(grid.crs, "EPSG:4326", polygon),
                               cells=size, mean=mean, area=size * abs(grid.transform.determinant),
                               coverage=1.0))
        return result


def difference(first, last, area, supported):
    if not all(x.shape == area.shape for x in (first, last, supported)):
        raise ValueError("Mismatched grids")
    valid = area & supported & np.isfinite(first) & np.isfinite(last)
    n = int(valid.sum())
    if not n:
        raise ValueError("No comparable cells")
    delta = np.zeros_like(first, dtype="float32")
    np.subtract(last, first, out=delta, where=valid)
    def mean(a):
        return float(np.mean(a, where=valid, dtype="float64"))
    return Difference(area, valid, delta, dict(first=mean(first), last=mean(last),
                      mean=mean(delta), cells=n, total=int(area.sum()), coverage=n/int(area.sum())))
