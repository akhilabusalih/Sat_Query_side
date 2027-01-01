"""Offline annual workflow with an isolated PostgreSQL schema."""
from dataclasses import replace
from functools import partial
import json
import os
from pathlib import Path
import sys
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import patch
from uuid import UUID, uuid4

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "src"))


class RoutingTests(unittest.TestCase):
    def test_route(self):
        from satquery.server.orchestration import route
        for prompt in ("What does NDVI measure?", "What is NDVI?", "Explain NDVI",
                       "Don't run NDVI for 2021 to 2024", "Compare buildings", "Define NDVI"):
            self.assertIsNone(route(prompt), prompt)
        self.assertEqual(route("Alappuzha 2021–2025 NDVI"), {"start": 2021, "end": 2025})
        self.assertEqual(route("Show N D V I here"), {"start": None, "end": None})
        self.assertEqual(route("monthly NDVI 2021-2025")["mode"], "detailed")
        self.assertIsNone(route("NDVI 2020 vs 2024")["end"])


@unittest.skipUnless(os.getenv("SATQUERY_TEST_DB") == "1", "Requires local PostgreSQL")
class AnalysisTests(unittest.IsolatedAsyncioTestCase):
    async def asyncSetUp(self):
        import httpx
        from sqlalchemy import create_engine
        from satquery.server import analysis as a, history as h
        from satquery.server.main import app
        from satquery.server.geography import MapState
        from satquery.workflows import ANNUAL_NDVI
        from test_historical import _item, _fake_asset_reader

        schema = "analysis_" + uuid4().hex
        base = h.engine()
        with base.begin() as db:
            db.exec_driver_sql("CREATE SCHEMA " + schema)

        def cleanup():
            with base.begin() as db:
                db.exec_driver_sql("DROP SCHEMA " + schema + " CASCADE")

        self.addCleanup(cleanup)
        self.engine = create_engine(base.url, connect_args={"options": "-csearch_path=" + schema})
        self.addCleanup(self.engine.dispose)
        self.enterContext(patch.object(h, "engine", return_value=self.engine))
        h.migrate()
        self.actor, self.chat = h.local_actor(), uuid4()
        self.area = dict(points=[[9.48,76.34],[9.48,76.36],[9.50,76.36],[9.50,76.34]],
                         source="Sample", shape="Rectangle", confirmed=True)
        self.state = dict(area=self.area, mode="Split", view=None, width=40, dim=False)
        h.start(self.actor, self.chat, uuid4(), "test", None, True, MapState(**self.state))
        self.path = f"/api/chats/{self.chat}/analyses"
        self.client = await self.enterAsyncContext(httpx.AsyncClient(
            transport=httpx.ASGITransport(app=app), base_url="http://localhost",
            headers={"x-satquery": "local"}))
        root = Path(self.enterContext(TemporaryDirectory()))
        self.enterContext(patch.object(a, "OUTPUT", root / "runs"))
        self.enterContext(patch.object(a, "CACHE", root / "cache"))
        runner = partial(ANNUAL_NDVI.run, asset_reader=_fake_asset_reader,
                         transport=lambda url, q: {"features": [_item(int(q["datetime"][:4]))]})
        self.workflow = replace(ANNUAL_NDVI, run=runner)
        self.resolve = self.enterContext(patch.object(a, "resolve", return_value=self.workflow))
        self.args = dict(area_version=1, start_year=2021, end_year=2022)

    async def propose(self):
        r = await self.client.post(self.path, json=self.args)
        self.assertEqual(r.status_code, 201, r.text)
        return r.json()["id"]

    async def decide(self, plan, approve=True):
        return await self.client.post(f"{self.path}/{plan}/decision", json={"approve": approve})

    async def records(self):
        return (await self.client.get(self.path)).json()

    async def change(self):
        path = f"/api/chats/{self.chat}/map"
        current = (await self.client.get(path)).json()
        polygon = dict(self.area, shape="Polygon", points=self.area["points"][:3])
        r = await self.client.patch(path, json=dict(self.state, revision=current["revision"], area=polygon))
        self.assertEqual(r.json()["version"], 2)

    async def test_original_version_survives_edit_and_reconnect(self):
        from fastapi import BackgroundTasks
        from sqlalchemy.exc import DBAPIError
        from satquery.server import analysis as a
        pending, plan = await self.propose(), await self.propose()
        self.assertFalse(a.OUTPUT.exists())
        tasks = BackgroundTasks()
        a.decide(self.chat, UUID(plan), a.Decision(approve=True), tasks, self.actor)
        self.assertEqual((await self.decide(pending)).status_code, 409)
        await self.change()
        self.assertEqual((await self.decide(pending)).status_code, 409)
        self.assertEqual((await self.client.post(self.path, json=dict(self.args, area_version=2))).status_code, 422)
        await tasks()
        self.engine.dispose()
        record, stale = await self.records()
        self.assertEqual(stale["status"], "stale")
        self.assertEqual(record["status"], "completed", record)
        self.assertEqual(record["boundary"], self.area)
        self.assertEqual(record["area_version"], 1)
        self.assertEqual(record["details"]["available_years"], [2021, 2022])
        folder = a.OUTPUT / record["run_id"]
        self.assertTrue((folder / record["details"]["record"]).is_file())
        self.assertEqual(json.loads((folder / "snapshot.json").read_text())["area_id"], record["area_id"])
        for table in ("analysis_plans", "analysis_decisions", "analysis_results"):
            with self.assertRaises(DBAPIError), self.engine.begin() as db:
                db.exec_driver_sql("DELETE FROM " + table)

    async def test_rejection_and_recovery(self):
        from fastapi import BackgroundTasks
        from satquery.server import analysis as a
        invalid = await self.client.post(self.path, json=dict(self.args, bounds=[1,2,3,4]))
        self.assertEqual(invalid.status_code, 422)
        plan = await self.propose()
        self.resolve.return_value = replace(self.workflow, version="changed")
        self.assertEqual((await self.decide(plan)).status_code, 409)
        self.resolve.return_value = self.workflow
        self.assertEqual((await self.decide(plan, False)).json()["decision"], "declined")
        self.assertEqual((await self.decide(plan)).status_code, 409)
        plan = await self.propose()
        a.decide(self.chat, UUID(plan), a.Decision(approve=True), BackgroundTasks(), self.actor)
        a.recover()
        a.recover()
        self.assertEqual([r["status"] for r in await self.records()], ["interrupted", "declined"])
        self.assertFalse(a.OUTPUT.exists())

    async def test_chat_approval_flow(self):
        from satquery.server import chat, analysis
        cid, turn = uuid4(), str(uuid4())
        base = f"/api/chats/{cid}"
        path = base + "/analyses"
        with patch.object(chat, "tokens", side_effect=AssertionError("Unexpected inference")):
            response = await self.client.post(base+"/messages", json=dict(
                run=turn, new=True, text="Alappuzha 2021–2022 NDVI"))
        self.assertEqual(json.loads(response.text)["ndvi"], {"start": 2021, "end": 2022})
        saved = (await self.client.get(base)).json()["messages"][-1]
        self.assertEqual(saved["ndvi"]["start"], 2021)
        self.assertEqual(saved["status"], "complete")
        args = dict(self.args, source_run=turn)
        self.assertEqual((await self.client.post(path, json=args)).status_code, 409)
        self.assertEqual((await self.client.post(self.path, json=args)).status_code, 404)
        await self.client.patch(base+"/map", json=dict(self.state, revision=0))
        proposal = (await self.client.post(path, json=args)).json()
        self.assertEqual((await self.client.post(path, json=args)).status_code, 409)
        self.assertFalse(analysis.OUTPUT.exists())
        decision = await self.client.post(path+"/"+proposal["id"]+"/decision", json={"approve": True})
        self.assertEqual(decision.status_code, 200)
        self.engine.dispose()
        result, = (await self.client.get(path+"?source_run="+turn)).json()
        self.assertEqual(result["status"], "completed")
        self.assertEqual(result["source_run"], turn)
        evidence = (await self.client.get(path+"/"+result["run_id"]+"/viewer")).json()
        self.assertEqual(evidence["version"], 1)
        self.assertIsNotNone(evidence["years"][0]["mean"])

    async def test_buildings(self):
        from test_buildings import fixtures, b, BOUNDS
        from satquery.workflows import resolve
        root = Path(self.enterContext(TemporaryDirectory()))
        fixtures(root)
        self.enterContext(patch.object(b, "PILOT", root/"clips"))
        self.enterContext(patch.object(b, "RGB", root/"missing"))
        self.enterContext(patch.object(b, "catalogue", side_effect=AssertionError))
        self.resolve.side_effect = resolve
        w,s,e,n=BOUNDS
        area=dict(self.area, points=[[s,w],[s,e],[n,e],[n,w]])
        cid, turn = uuid4(), str(uuid4())
        base=f"/api/chats/{cid}"
        response=await self.client.post(base+"/messages",json=dict(
            run=turn,new=True,text="Building changes 2021–2022"))
        self.assertEqual(json.loads(response.text)["ndvi"]["mode"],"buildings")
        state=dict(self.state,area=area,view=[9.49,76.35,14.375])
        url=base+"/map"
        await self.client.patch(url,json=dict(state,revision=0))
        self.args.update(mode="buildings",source_run=turn)
        self.path=base+"/analyses"
        plan=await self.propose()
        run=(await self.decide(plan)).json()["run_id"]
        row=(await self.records())[0]
        self.assertEqual(row["status"],"completed",row["details"])
        self.assertEqual(row["details"]["outcome"]["check"]["status"],"no_pair")
        path=f"{self.path}/{run}/viewer"
        self.assertEqual(len((await self.client.get(path)).json()["buildings"]),2)
        self.assertEqual((await self.client.get(path+"/2021/presence")).status_code,200)
        self.assertEqual((await self.client.get(path+"/2021/ndvi")).status_code,404)
        pair=f"{self.path}/{run}/changes?start=2021&end=2022"
        comparison=await self.client.get(pair+"&hotspots=true")
        self.assertEqual(comparison.status_code,200,comparison.text[:300])
        result=comparison.json()
        prompt=f"[Region 1 / evidence {result['reference']}]"
        reply=await self.client.post(base+"/messages",json=dict(run=str(uuid4()),text=prompt))
        self.assertIn("+1.000",json.loads(reply.text)["delta"])
        self.assertNotIn("ndvi",json.loads(reply.text))
        self.assertEqual(result["summary"]["mean"],1)
        self.assertAlmostEqual(sum(result["shares"]),1)
        self.assertEqual(result["regions"][0]["area"],16*result["summary"]["cells"])
        self.assertEqual((await self.client.get(pair+"&lat=9.49&lon=76.35")).json()["mean"],1)
        self.assertEqual((await self.client.get(pair+"&minimum=2")).status_code,422)
        view=dict(run=run,left=2021,right=2022,compare=True,layer="presence",chart="coverage",split=40)
        rev=(await self.client.get(url)).json()["revision"]
        self.assertEqual((await self.client.patch(url,json=dict(state,revision=rev,viewer=view))).status_code,200)
        self.engine.dispose()
        self.assertEqual((await self.client.get(url)).json()["viewer"],view)
        self.assertEqual((await self.client.get(url)).json()["view"],state["view"])

        display=dict(minimum=.3, visible=13, opacity=75, palette="blue", hotspots=True, selected=0)
        changes=dict(view, layer="changes", compare=False, display=display)
        rev=(await self.client.get(url)).json()["revision"]
        invalid=dict(changes,left=2022,right=2021)
        self.assertEqual((await self.client.patch(url,json=dict(state,revision=rev,viewer=invalid))).status_code,422)
        self.assertEqual((await self.client.patch(url,json=dict(state,revision=rev,viewer=changes))).status_code,200)
        self.engine.dispose()
        self.assertEqual((await self.client.get(url)).json()["viewer"],changes)

    @unittest.skipUnless(os.getenv("SATQUERY_TEST_BUILDING_PILOT")=="1","Requires local pilot clips")
    async def test_saved_alappuzha_buildings(self):
        from satquery import buildings as b
        from satquery.workflows import resolve
        self.resolve.side_effect = resolve
        self.args.update(mode="buildings",end_year=2023)
        with patch.object(b,"catalogue",side_effect=AssertionError), patch.object(b,"primary",return_value=[]):
            run=(await self.decide(await self.propose())).json()["run_id"]
        self.engine.dispose()
        path=f"{self.path}/{run}/viewer"
        rows=(await self.client.get(path)).json()["buildings"]
        self.assertEqual([round(r["estimate"]) for r in rows],[7408,8963,9387])
        for year in (2021,2022,2023):
            self.assertEqual((await self.client.get(f"{path}/{year}/presence")).status_code,200)

        pair=f"{self.path}/{run}/changes?start=2021&end=2023"
        base=(await self.client.get(pair)).json()
        filtered=(await self.client.get(pair+"&minimum=0.6&hotspots=true")).json()
        self.assertEqual(base["summary"],filtered["summary"])
        self.assertGreaterEqual(filtered["shares"][1],base["shares"][1])
        self.assertTrue(filtered["image"])
        self.assertGreater(base["summary"]["cells"],0)

    async def test_monthly_viewer(self):
        from satquery.workflows import MONTHLY_NDVI
        from test_historical import _item, _fake_asset_reader
        runner = partial(MONTHLY_NDVI.run, asset_reader=_fake_asset_reader,
                         transport=lambda url, q: {"features": [_item(int(q["datetime"][:4]))]})
        self.resolve.return_value = replace(MONTHLY_NDVI, run=runner)
        self.args.update(mode="detailed")
        run = (await self.decide(await self.propose())).json()["run_id"]
        row = (await self.records())[0]
        self.assertEqual(row["status"], "completed", row["details"])
        self.assertEqual(row["details"]["available_periods"], [202102, 202202])
        path = f"{self.path}/{run}/viewer"
        data = (await self.client.get(path)).json()
        self.assertEqual(len(data["months"]), 24)
        self.assertIsNotNone(data["months"][1]["mean"])
        self.assertEqual((await self.client.get(path + "/202102/ndvi")).status_code, 200)
        for suffix in ("/202102/rgb", "/202103/ndvi", "/2021/ndvi"):
            self.assertEqual((await self.client.get(path + suffix)).status_code, 404)
        view = dict(run=run, left=202102, right=202202, compare=True, layer="ndvi", chart="coverage", split=37)
        url = f"/api/chats/{self.chat}/map"
        revision = (await self.client.get(url)).json()["revision"]
        change = dict(self.state, revision=revision, viewer=view)
        for invalid in (dict(view, left=2021), dict(view, layer="rgb")):
            self.assertEqual((await self.client.patch(url, json=dict(change, viewer=invalid))).status_code, 422)
        self.assertEqual((await self.client.patch(url, json=change)).status_code, 200)
        self.engine.dispose()
        self.assertEqual((await self.client.get(url)).json()["viewer"], view)

    async def test_viewer(self):
        from io import BytesIO
        from PIL import Image
        from satquery.server import history as h, analysis as a
        response = await self.decide(await self.propose())
        run = response.json()["run_id"]
        path = f"{self.path}/{run}/viewer"
        data = (await self.client.get(path)).json()
        self.assertEqual(data["version"], 1)
        self.assertEqual(data["bounds"], [76.34, 9.48, 76.36, 9.5])
        self.assertEqual([x["year"] for x in data["years"]], [2021, 2022])
        self.assertIsNotNone(data["years"][0]["mean"])
        for layer in ("rgb", "ndvi"):
            image = await self.client.get(path + "/2021/" + layer)
            self.assertEqual(image.status_code, 200, image.content[:120])
            with Image.open(BytesIO(image.content)) as im:
                self.assertEqual(im.mode, "RGBA")
                self.assertEqual(im.getextrema()[3][1], 255)
        self.assertEqual((await self.client.get(path + "/2024/rgb")).status_code, 404)
        self.assertEqual((await self.client.get(path + "/2021/raw")).status_code, 422)
        other = uuid4()
        h.start(self.actor, other, uuid4(), "other", None, True)
        self.assertEqual((await self.client.get(path.replace(str(self.chat), str(other)))).status_code, 404)
        view = dict(run=run, left=2021, right=2022, compare=True, layer="ndvi", chart="coverage", split=37)
        url = f"/api/chats/{self.chat}/map"
        revision = (await self.client.get(url)).json()["revision"]
        change = dict(self.state, revision=revision, viewer=view)
        for invalid in (dict(view, right=2024), dict(view, split=101), dict(view, run=str(uuid4()))):
            self.assertEqual((await self.client.patch(url, json=dict(change, viewer=invalid))).status_code, 422)
        self.assertEqual((await self.client.patch(url, json=change)).status_code, 200)
        self.engine.dispose()
        self.assertEqual((await self.client.get(url)).json()["viewer"], view)
        await self.change()
        self.assertIsNone((await self.client.get(url)).json()["viewer"])
        self.assertEqual((await self.client.get(path)).json(), data)
        record_file = a.OUTPUT / run / (await self.records())[0]["details"]["record"]
        altered = json.loads(record_file.read_text(encoding="utf8"))
        altered["grid"]["transform"][2] += 10
        record_file.write_text(json.dumps(altered), encoding="utf8")
        self.assertEqual((await self.client.get(path+"/2021/ndvi")).status_code, 410)
        with patch.object(a, "OUTPUT", a.OUTPUT / "missing"):
            self.assertEqual((await self.client.get(path)).status_code, 410)

    async def test_chat_scope_and_archived_history(self):
        from satquery.server import history as h
        plan = await self.propose()
        other = uuid4()
        h.start(self.actor, other, uuid4(), "other", None, True)
        url = f"/api/chats/{other}/analyses/{plan}/decision"
        self.assertEqual((await self.client.post(url, json={"approve": True})).status_code, 404)
        h.edit(self.actor, self.chat, None, True)
        self.assertEqual((await self.decide(plan)).status_code, 409)
        self.assertEqual((await self.records())[0]["status"], "pending")
        with self.engine.connect() as db:
            self.assertEqual(db.exec_driver_sql(
                "SELECT count(*) FROM audit_events WHERE event='analysis_blocked'").scalar(), 1)

    async def test_empty_catalogue_is_not_a_supported_trend(self):
        from satquery.workflows import ANNUAL_NDVI
        runner = partial(ANNUAL_NDVI.run, transport=lambda *_: {"features": []})
        self.resolve.return_value = replace(self.workflow, run=runner)
        self.assertEqual((await self.decide(await self.propose())).status_code, 200)
        record, = await self.records()
        self.assertEqual(record["status"], "completed")
        self.assertEqual(record["details"]["result"], "no_data")
        self.assertEqual(record["details"]["outcome"]["trend_validity"], "withheld")

    async def test_failure_is_terminal(self):
        def fail(*args):
            raise RuntimeError("private path")
        self.resolve.return_value = replace(self.workflow, run=fail)
        plan = await self.propose()
        with self.assertLogs(level="ERROR"):
            self.assertEqual((await self.decide(plan)).status_code, 200)
        self.assertEqual((await self.decide(plan)).status_code, 409)
        record, = await self.records()
        self.assertEqual(record["status"], "failed")
        self.assertEqual(record["details"], {"error": "RuntimeError"})
