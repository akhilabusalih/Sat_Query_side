"""Shared outcome contract for the annual greenness workflow."""
from math import isfinite
from dataclasses import asdict, dataclass
from typing import Any, Literal, Mapping, Sequence


@dataclass(frozen=True)
class AnnualOutcome:
    execution_status: Literal["completed"]
    data_completeness: Literal["complete", "partial", "no_data"]
    available_count: int
    requested_count: int
    trend_validity: Literal["supported", "conditional", "withheld"]
    limitations: tuple[str, ...]

    @property
    def status(self) -> str:
        """Compatibility summary for callers with only one status field."""
        if self.data_completeness == "no_data":
            return "no_data"
        return "success" if self.trend_validity == "supported" else "partial"

    def record(self) -> dict[str, Any]:
        return {**asdict(self), "limitations": list(self.limitations)}


def assess_annual(result: Mapping[str, Any], years: Sequence[int]) -> AnnualOutcome:
    available = result["available_years"]
    missing = result["missing_years"]
    if (sorted([*available, *missing]) != list(years)
            or any(type(y) is not int for y in (*available, *missing))):
        raise ValueError("Annual evidence must account for each requested year exactly once")
    completeness = "no_data" if not available else "partial" if missing else "complete"
    trend = result.get("common_valid_trend", {})
    limitations = list(result.get("limitations", []))
    if missing:
        limitations.append("Unavailable years: " + ", ".join(map(str, missing)))
    stats = trend.get("annual_statistics", [])
    usable = (
        len(available) >= 2 and trend.get("sufficient") is True
        and trend.get("pixels", 0) > 0
        and [item["year"] for item in stats] == list(available)
        and all(isfinite(item["mean"]) for item in stats)
    )
    if trend.get("sufficient") and not usable:
        raise ValueError("Common-pixel trend conflicts with its supporting evidence")
    if not usable:
        limitations.append(trend.get("reason") or "No supported common-pixel comparison.")
    validity = "withheld" if not usable else "conditional" if missing else "supported"
    return AnnualOutcome("completed", completeness, len(available), len(years), validity, tuple(limitations))
