"""Offline georeferenced fixtures. No live imagery, credentials or model required."""
import json
from pathlib import Path
import sys
import tempfile
import unittest
from unittest.mock import patch
import numpy as np
import rasterio as rio

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "src"))
from satquery import buildings as b
from satquery.server.orchestration import route

BOUNDS=(76.349,9.489,76.351,9.491)


def fixtures(root):
    area = b.h.confirm_aoi(BOUNDS)
    grid = b.display_grid(area)
    x,y = grid.bounds[0],grid.bounds[3]
    for directory in (root/"rgb",root/"clips"):
        directory.mkdir()
    for year in (2021,2022):
        with rio.open(root/"rgb"/f"{year}.tif","w",driver="GTiff",width=256,height=256,
                      count=3,dtype="uint8",crs=grid.crs,
                      transform=rio.transform.from_origin(x+40,y-40,.5,.5)) as dst:
            dst.write(np.full((3,256,256),110,"uint8"))
            dst.update_tags(ACQUISITION_DATE=f"{year}-06-30")
        path=root/"clips"/f"{year}.tif"
        with rio.open(path,"w",driver="GTiff",width=512,height=512,count=2,dtype="float32",
                      crs=grid.crs,transform=rio.transform.from_origin(x,y,.5,.5)) as dst:
            dst.write(np.full((512,512),.001,"float32"),1)
            dst.write(np.full((512,512),year-2021,"float32"),2)
        path.with_suffix(".json").write_text(json.dumps(dict(bounds=BOUNDS,year=year,
            url=b.BUCKET+f"v1/geotiffs/test_{year}.tif")))
    return area


class Buildings(unittest.TestCase):
    def setUp(self):
        self.root=Path(self.enterContext(tempfile.TemporaryDirectory()))
        self.area=fixtures(self.root)
        self.enterContext(patch.object(b,"RGB",self.root/"rgb"))
        self.enterContext(patch.object(b,"PILOT",self.root/"clips"))
        self.enterContext(patch.object(b,"catalogue",side_effect=OSError))

    def run_plan(self):
        req=b.build(self.area,2021,2022)
        return b.BuildingWorkflow().execute(req,req.record(),self.root,None)

    def test_partial_support_and_integrity(self):
        from satquery.server.change_view import compare
        with rio.open(self.root/"clips"/"2022.tif", "r+") as src:
            band=src.read(2)
            band[100:135,100:135]=-99
            src.write(band,2)
        with patch.object(b, "infer", return_value=np.zeros((256,256),bool)):
            record=self.run_plan()
        folder=self.root/"buildings"
        args=(record, folder, 2021, 2022, .30, 13, "blue", False, None, None)
        result=compare(*args)
        self.assertLess(result["summary"]["coverage"],.98)
        self.assertEqual(result["summary"]["mean"],1)
        (folder/"2022-support.tif").write_bytes(b"tampered")
        with self.assertRaises(ValueError):
            compare(*args)

    def test_display_classes_do_not_modify_summary(self):
        from satquery.raster_change import difference
        first=np.array([[0.,1.,.3,0.,1.]])
        area=np.ones(first.shape,bool)
        support=np.array([[True,True,True,True,False]])
        d=difference(first,np.array([[1.,0.,.3,.2,.8]]),area,support)
        self.assertEqual(d.classes(.3).tolist(),[[4,3,2,2,1]])
        self.assertEqual(d.classes(0).tolist(),[[4,3,2,4,1]])
        self.assertAlmostEqual(d.summary["mean"],.05)
        with self.assertRaises(ValueError):
            difference(first,first,area,~area)

    def test_route_and_limits(self):
        self.assertEqual(route("Alappuzha building changes 2021–2023")["mode"],"buildings")
        self.assertIsNone(route("Explain building history"))
        with self.assertRaises(ValueError):
            b.build(self.area,2021,2025)

    def test_comparison(self):
        mask=np.zeros((256,256),bool)
        mask[0,0]=True
        with patch.object(b,"infer",return_value=mask):
            result=self.run_plan()
        check=result["outcome"]["check"]
        self.assertEqual(check["status"],"compared")
        self.assertEqual((check["both"],check["google_only"],check["mci_only"]),(1,1023,0))
        self.assertGreater(result["buildings"][0]["estimate"],0)

    def test_changed_pair(self):
        req=b.build(self.area,2021,2022)
        with rio.open(b.RGB/"2021.tif","r+") as src:
            src.update_tags(ACQUISITION_DATE="2020-06-30")
        with self.assertRaises(ValueError):
            b.BuildingWorkflow().execute(req,req.record(),self.root,None)

    def test_missing_endpoint(self):
        with patch.object(b,"infer",return_value=np.zeros((256,256),bool)),patch.object(b,"local",side_effect=[b.local(b.build(self.area,2021,2022),2021),None]):
            result=self.run_plan()
        self.assertEqual(result["missing_years"],[2022])
        self.assertEqual(result["outcome"]["check"]["status"],"missing_endpoint")

    def test_primary_error(self):
        with patch.object(b,"infer",side_effect=RuntimeError):
            result=self.run_plan()
        self.assertEqual(result["outcome"]["check"]["status"],"primary_failed")
        self.assertEqual(result["available_years"],[2021,2022])
