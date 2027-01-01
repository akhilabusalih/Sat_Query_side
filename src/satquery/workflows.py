"""Trusted, in-process workflow entry points. No dynamic imports from user input."""
from dataclasses import dataclass
from pathlib import Path
from types import MappingProxyType
from typing import Any, Callable, Mapping

from satquery.historical import (
    ANNUAL_CAPABILITY, ANNUAL_VERSION, HistoricalRequest, HistoricalValidationError, build_request,
    confirm_aoi, run_historical,
)

from .buildings import BuildingWorkflow, NAME
from .monthly import CAPABILITY, MonthlyRequest, build_monthly_request, run_monthly

HistoricalRunner = Callable[[HistoricalRequest, Path, Path], dict[str, Any]]


@dataclass(frozen=True)
class AnnualWorkflow:
    name: str
    version: str
    run: HistoricalRunner

    def execute(
        self, request: HistoricalRequest, approved_arguments: Mapping[str, Any],
        output_root: Path, cache_root: Path,
    ) -> dict[str, Any]:
        # Recheck bounds and policy even for a manually constructed request.
        snapshot = build_request(
            confirm_aoi(request.aoi.bounds), request.start_year, request.end_year,
            request.analysis, request.seasonal_policy, request.quality,
        )
        if snapshot.record() != approved_arguments:
            raise HistoricalValidationError("Study area or analysis parameters changed. Review the plan again.")
        return self.run(snapshot, output_root, cache_root)


@dataclass(frozen=True)
class MonthlyWorkflow:
    name: str = CAPABILITY
    version: str = "1.0"
    run: Callable = run_monthly

    def execute(self, request: MonthlyRequest, approved_arguments, output_root, cache_root):
        snapshot = build_monthly_request(confirm_aoi(request.aoi.bounds), request.start_year, request.end_year)
        if snapshot.record() != approved_arguments:
            raise HistoricalValidationError("Monthly plan changed. Review the plan again.")
        return self.run(snapshot, output_root, cache_root)


MONTHLY_NDVI = MonthlyWorkflow()
ANNUAL_NDVI = AnnualWorkflow(ANNUAL_CAPABILITY, ANNUAL_VERSION, run_historical)
REGISTRY = MappingProxyType({ANNUAL_NDVI.name: ANNUAL_NDVI, CAPABILITY: MONTHLY_NDVI, NAME: BuildingWorkflow()})


def resolve(name: str) -> AnnualWorkflow | MonthlyWorkflow | BuildingWorkflow:
    if name not in REGISTRY:
        raise ValueError("Unknown analysis capability")
    return REGISTRY[name]
