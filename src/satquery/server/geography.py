"""Map state at the API boundary. Points use Leaflet [latitude, longitude]."""
from uuid import UUID
from math import radians, sin
from typing import Annotated, Literal

from pydantic import BaseModel, ConfigDict, Field, model_validator

Lat = Annotated[float, Field(strict=True, ge=-85, le=85, allow_inf_nan=False)]
Lon = Annotated[float, Field(strict=True, ge=-180, le=180, allow_inf_nan=False)]
Point = tuple[Lat, Lon]


def intersects(a: Point, b: Point, c: Point, d: Point) -> bool:
    def side(u, v, w):
        return (v[0]-u[0])*(w[1]-u[1]) - (v[1]-u[1])*(w[0]-u[0])

    return (all(max(a[i], b[i]) >= min(c[i], d[i]) and
                max(c[i], d[i]) >= min(a[i], b[i]) for i in (0, 1))
            and side(a, b, c)*side(a, b, d) <= 0 and side(c, d, a)*side(c, d, b) <= 0)


class Boundary(BaseModel):
    model_config = ConfigDict(extra="forbid")
    points: list[Point] = Field(min_length=3, max_length=100)
    shape: Literal["Rectangle", "Polygon"]
    source: Literal["Custom", "Imported", "Sample"]
    confirmed: bool = Field(strict=True)

    def area_km2(self) -> float:
        # Same spherical ring integral and mean Earth radius as Turf.
        p = self.points
        integral = sum(radians(p[(i+1) % len(p)][1] - p[i-1][1]) * sin(radians(lat))
                       for i, (lat, _) in enumerate(p))
        return abs(integral) * 6371.0088**2 / 2

    @model_validator(mode="after")
    def check_ring(self):
        p = self.points
        n = len(p)
        if not self.confirmed or len(set(p)) != n:
            raise ValueError("Confirm a boundary with distinct vertices.")
        for i, a in enumerate(p):
            b = p[(i+1) % n]
            if abs(a[1] - b[1]) > 180:
                raise ValueError("Date-line crossings are unsupported.")
            if self.shape == "Rectangle" and (n != 4 or (a[0] != b[0] and a[1] != b[1])):
                raise ValueError("Expected an axis-aligned rectangle.")
            for j in range(i+2, n):
                if i == 0 and j == n-1:
                    continue
                if intersects(a, b, p[j], p[(j+1) % n]):
                    raise ValueError("Boundary crosses itself.")
        if not 0 < self.area_km2() <= 25:
            raise ValueError("Expected a study area up to 25 square kilometres.")
        return self


class DisplayOptions(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)
    minimum: float = Field(ge=0, le=1, allow_inf_nan=False)
    opacity: int = Field(ge=0, le=100)
    visible: int = Field(ge=0, le=15)
    palette: Literal["blue", "green"]
    hotspots: bool
    selected: int | None = Field(default=None, ge=0, le=2)


class Viewer(BaseModel):
    display: DisplayOptions | None = None
    model_config = ConfigDict(extra="forbid")
    run: UUID
    layer: Literal["rgb", "ndvi", "presence", "changes"]
    left: int = Field(strict=True)
    right: int = Field(strict=True)
    compare: bool = Field(strict=True)
    split: int = Field(strict=True, ge=0, le=100)
    chart: Literal["ndvi", "coverage"]


class MapState(BaseModel):
    viewer: Viewer | None = None
    model_config = ConfigDict(extra="forbid")
    mode: Literal["Chat", "Split", "Map"]
    view: tuple[Lat, Lon, Annotated[float, Field(strict=True, ge=2, le=19)]] | None
    dim: bool = Field(strict=True)
    width: int = Field(strict=True, ge=28, le=58)
    area: Boundary | None


class MapUpdate(MapState):
    revision: int = Field(strict=True, ge=0)
