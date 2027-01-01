"""Offline tests with synthetic scene metadata and reflectance."""
from pathlib import Path
import sys
from tempfile import TemporaryDirectory
import unittest

import numpy as np
import rasterio

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "src"))
from satquery import historical as h, monthly as m
from satquery.workflows import resolve
from test_historical import _item, _fake_asset_reader


def scene(day):
    item = _item(2021)
    item["id"] += f"-{day}"
    item["properties"]["datetime"] = f"2021-12-{day:02d}T05:30:00Z"
    return item


class MonthlyTests(unittest.TestCase):
    def setUp(self):
        self.root = Path(self.enterContext(TemporaryDirectory()))
        area = h.confirm_aoi((76.34, 9.48, 76.342, 9.482))
        self.request = m.build_monthly_request(area, 2021, 2022)

    def execute(self, transport, reader=_fake_asset_reader):
        return m.run_monthly(self.request, self.root, self.root / "cache", transport, reader)

    def test_full_year_pages_median_overlapping_tiles_and_gaps(self):
        def search(url, body):
            if body["datetime"].startswith("2022"):
                return {"features": []}
            self.assertIn("2021-12-31", body["datetime"])
            if "token" in body:
                return {"features": [scene(5), scene(6), scene(7), dict(scene(7), id="overlap")]}
            return {"features": [scene(i) for i in range(1, 6)], "numberMatched": 8,
                    "links": [dict(rel="next", href=m.SEARCH, method="POST", merge=True,
                                   body=dict(token="next"))]}

        def reader(item, key, grid):
            values, valid, meta = _fake_asset_reader(item, key, grid)
            day = int(item["properties"]["datetime"][8:10])
            if key == "nir":
                values[valid] = day / 10
            if key == "scl" and day == 1:
                values[:, :grid.width//2] = 9
            return values, valid, meta

        result = self.execute(search, reader)
        self.assertEqual(result["available_periods"], [202112])
        self.assertEqual(len(result["months"]), 24)
        self.assertEqual(result["missing_years"], [2022])
        self.assertEqual(result["status"], "partial")
        self.assertEqual(result["outcome"]["screened"], 8)
        self.assertIsNone(result["months"][0]["mean"])
        self.assertEqual(len(result["months"][11]["dates"]), 7)
        self.assertIsNotNone(result["months"][11]["mean"])
        directory = self.root / "monthly" / "months"
        with rasterio.open(directory / "2021-12-observations.tif") as src:
            counts = src.read(1)
            self.assertEqual(set(counts[counts > 0]), {6, 7})
        with rasterio.open(directory / "2021-12-ndvi.tif") as src:
            medians = src.read(1)
            np.testing.assert_allclose(medians[counts == 7], 1/3, atol=1e-6)
            np.testing.assert_allclose(medians[counts == 6], (1/3 + 3/7)/2, atol=1e-6)

    def test_failed_scene_and_incomplete_search_keep_evidence(self):
        def search(url, body):
            if body["datetime"].startswith("2022"):
                raise h.HistoricalNetworkError()
            return {"features": [scene(1), scene(2)], "links": [
                dict(rel="next", href="https://example.invalid/search")]}

        def reader(item, key, grid):
            if item["id"].endswith("-1"):
                raise OSError()
            return _fake_asset_reader(item, key, grid)

        result = self.execute(search, reader)
        self.assertEqual(result["outcome"]["incomplete_searches"], [2021, 2022])
        self.assertEqual(result["outcome"]["failed"], 1)
        self.assertEqual(result["available_periods"], [202112])
        self.assertIsNone(result["months"][11]["mean"])

    def test_low_coverage_and_cloudy(self):
        def reader(item, key, grid):
            values, valid, meta = _fake_asset_reader(item, key, grid)
            if key == "scl":
                values[:, :grid.width//2 if item["id"].endswith("-1") else grid.width] = 9
            return values, valid, meta
        result = self.execute(lambda u, q: {"features": [scene(1), scene(2)]
                              if q["datetime"].startswith("2021") else []}, reader)
        self.assertEqual(result["months"][11]["status"], "low coverage")
        self.assertIsNone(result["months"][11]["mean"])
        self.assertEqual(result["outcome"]["usable"], 1)
        self.assertEqual(list(result["sources"][1]["assets"]), ["scl"])

    def test_get_pagination_loop_is_incomplete(self):
        def search(url, body):
            return {"features": [scene(1 if body else 2)],
                    "links": [dict(rel="next", href="?token=again")]}
        items, info = m._discover(self.request, 2021, search)
        self.assertEqual(len(items), 2)
        self.assertEqual(info["issues"], ["repeated page"])

    def test_all_months_and_numerical_masks(self):
        def search(url, body):
            year = int(body["datetime"][:4])
            features = []
            for month in range(1, 13):
                item = _item(year)
                item["id"] += f"-{month}"
                item["properties"]["datetime"] = f"{year}-{month:02d}-01T01:00:00Z"
                features.append(item)
            return {"features": features}

        def reader(item, key, grid):
            values, valid, meta = _fake_asset_reader(item, key, grid)
            if key == "nir":
                values[grid.aoi_mask] = 0.4
                values[tuple(np.argwhere(grid.aoi_mask)[0])] = -0.2
            return values, valid, meta

        result = self.execute(search, reader)
        self.assertEqual(result["status"], "success")
        self.assertEqual(result["outcome"]["means"], 24)
        for month in result["months"]:
            self.assertLess(month["coverage"], 1)
            self.assertAlmostEqual(month["mean"], 1/3, places=5)

    def test_requires_identical_approval(self):
        with self.assertRaises(h.HistoricalValidationError):
            resolve(m.CAPABILITY).execute(self.request, dict(self.request.record(), end_year=2023),
                                          self.root, self.root)
