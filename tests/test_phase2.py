"""Set SATQUERY_TEST_DB=1 for an isolated PostgreSQL schema, plus SATQUERY_TEST_MODEL=1 for Qwen."""
import importlib.util
import json
import os
from pathlib import Path
import sys
import unittest
from unittest.mock import patch
from uuid import uuid4

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "src"))
available = all(importlib.util.find_spec(m) for m in ('sqlalchemy','httpx','fastapi','alembic'))


@unittest.skipUnless(available, "Optional API dependencies")
class Checks(unittest.TestCase):
    def test_map_validation(self):
        from satquery.server.geography import Boundary, MapState
        sample = dict(points=[[9.48,76.34],[9.48,76.36],[9.50,76.36],[9.50,76.34]],
                      source="Sample", shape="Rectangle", confirmed=True)
        self.assertAlmostEqual(Boundary(**sample).area_km2(), 4.87805, places=4)
        for invalid in [
            dict(confirmed=False), dict(points=[[0,0],[0,1],[1,1],[1,0]]),
            dict(shape="Polygon", points=[[0,0],[.01,.01],[.01,0],[0,.01]]),
            dict(shape="Polygon", points=[[0,179],[0,-179],[.01,179]]),
            dict(points=[[0,0],[0,.01],[.01,.008],[.01,0]]),
            dict(shape="Polygon", points=[[0,0],[0,.01],[0,.02]]),
            dict(shape="Polygon", points=[[0,0],[0,.01],[0,.01],[.01,0]]),
        ]:
            with self.subTest(invalid=invalid), self.assertRaises(ValueError):
                Boundary(**(sample | invalid))
        for view in [[91,0,5],[0,0,20],[0,0,False],[0,float("nan"),5]]:
            with self.assertRaises(ValueError):
                MapState(mode="Map",view=view,dim=True,width=36,area=None)

    def test_context(self):
        from satquery.server.chat import context
        items = context('Now', [('recent','answer'),('older','x'*1500)])
        self.assertEqual([m['content'] for m in items[1:]], ['recent','answer','Now'])

    def test_filter(self):
        from satquery.server.voice import accepted
        base = dict(text="show the roads", avg_logprob=-.4, no_speech_prob=.1, compression_ratio=1)
        self.assertEqual(accepted([base, base]), base["text"])
        for change in [dict(text="thank you "*6), dict(avg_logprob=-2), dict(no_speech_prob=.9),
                       dict(compression_ratio=3)]:
            self.assertEqual(accepted([base | change]), "")

    @unittest.skipUnless(importlib.util.find_spec("webrtcvad"), "Voice dependencies")
    def test_silence_and_noise(self):
        import numpy as np
        from satquery.server.voice import speech
        self.assertIsNone(speech(bytes(32000)))
        self.assertIsNone(speech(np.random.default_rng(3).normal(0, 20, 32000).astype('<i2').tobytes()))
        self.assertIsNone(speech(bytes([252,12])*2400))
        t = np.arange(64000)/16000
        fan = .03*np.sin(2*np.pi*120*t) + np.random.default_rng(123).normal(0,.008,len(t))
        pcm = (fan*32767).astype('<i2').tobytes()
        self.assertIsNone(speech(pcm))
        self.assertIsNone(speech(bytes(8000)+pcm+bytes(8000)))


@unittest.skipUnless(available and os.getenv("SATQUERY_TEST_DB") == "1", "Opt-in PostgreSQL")
class Integration(unittest.IsolatedAsyncioTestCase):
    async def test_chat(self):
        from sqlalchemy import create_engine
        from sqlalchemy.exc import DBAPIError
        from fastapi import HTTPException
        import httpx
        from satquery.server.main import app
        from satquery.server import history as h, chat
        schema = 'phase2_' + uuid4().hex
        base = h.engine()
        with base.begin() as db:
            db.exec_driver_sql('CREATE SCHEMA ' + schema)
        engine = create_engine(base.url, connect_args={"options": "-csearch_path="+schema})
        try:
            with patch.object(h, 'engine', return_value=engine):
                h.migrate()
                actor, cid, run = h.local_actor(), uuid4(), uuid4()
                path = '/api/chats/'+str(cid)
                async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app),
                          base_url='http://localhost',headers={'x-satquery':'local'}) as client:
                    async def stub(*args):
                        yield {'message':{'content':'OK'},'done':True}
                    async def broken(*args):
                        raise httpx.ConnectError("offline")
                        yield
                    area = dict(points=[[9.48,76.34],[9.48,76.36],[9.50,76.36],[9.50,76.34]],
                                source="Sample", shape="Rectangle", confirmed=True)
                    initial = dict(area=area,mode="Split",view=[9.49,76.35,14],width=40,dim=False)
                    data = dict(run=str(run), new=True, text="Reply with OK", initial_map=initial)
                    with patch.object(chat,'tokens',chat.tokens if os.getenv("SATQUERY_TEST_MODEL")=='1' else stub):
                        r = await client.post(path+'/messages', json=data)
                        self.assertEqual(r.status_code,200,r.text)
                        self.assertEqual(json.loads(r.text.splitlines()[-1])['done'],'complete', r.text)
                    engine.dispose()
                    url = path + '/map'
                    stored = (await client.get(url)).json()
                    self.assertEqual([stored[k] for k in initial], list(initial.values()))
                    self.assertEqual(stored["version"], 1)
                    update = initial | dict(revision=stored["revision"],view=[10,77,12])
                    pan = (await client.patch(url,json=update)).json()
                    self.assertEqual(pan["version"],1)
                    self.assertEqual(pan["areaId"],stored["areaId"])
                    self.assertEqual((await client.patch(url,json=update)).status_code,409)
                    polygon = dict(area,shape="Polygon",points=area["points"][:3])
                    update.update(revision=pan["revision"],area=polygon)
                    changed = (await client.patch(url,json=update)).json()
                    self.assertEqual(changed["version"],2)
                    self.assertNotEqual(changed["areaId"],stored["areaId"])
                    update.update(revision=changed["revision"],area=None)
                    removed = (await client.patch(url,json=update)).json()
                    self.assertEqual(removed["version"],3)
                    self.assertIsNone(removed["area"])
                    versions = (await client.get(path+'/areas')).json()
                    self.assertEqual([v["area"] for v in versions],[None,polygon,area])
                    update.update(revision=removed["revision"],area=area)
                    restored = (await client.patch(url,json=update)).json()
                    self.assertEqual(restored["version"],4)
                    self.assertEqual((await client.get(path+'/areas?before=2')).json(),versions[-1:])
                    with self.assertRaises(HTTPException):
                        h.read_map(uuid4(),cid)
                    with self.assertRaises(HTTPException):
                        h.area_versions(uuid4(),cid,10)
                    with self.assertRaises(DBAPIError), engine.begin() as db:
                        db.exec_driver_sql("UPDATE study_areas SET version=version")
                    other = uuid4()
                    h.start(actor,other,uuid4(),"Other",None,True)
                    self.assertIsNone(h.read_map(actor,other)["area"])
                    engine.dispose()
                    self.assertEqual((await client.get(url)).json(),restored)
                    saved = (await client.get(path)).json()
                    self.assertTrue(saved['messages'][1]['text'])
                    self.assertEqual((await client.post(path+'/messages',json=data)).status_code,409)
                    with engine.connect() as db:
                        self.assertEqual(db.exec_driver_sql(
                            "SELECT count(*) FROM audit_events WHERE event='rejected'").scalar(),1)
                    self.assertEqual((await client.post(path+'/messages',json=data,
                                     headers={'Origin':'https://external.invalid'})).status_code,403)
                    self.assertEqual(len((await client.get('/api/chats?q=Reply')).json()),1)
                    with self.assertRaises(HTTPException):
                        h.read(uuid4(),cid)
                    with patch.object(chat,'tokens',broken):
                        await client.post(path+'/messages',json=dict(run=str(uuid4()), retry=str(run)))
                    self.assertEqual(h.read(actor,cid)['messages'][-1]['status'],'failed')
                    h.start(actor,cid,uuid4(),'next',None,False)
                    h.recover()
                    self.assertEqual(h.read(actor,cid)['messages'][-1]['status'],'interrupted')
                    self.assertEqual(h.events(actor,run)[-1]['event'],'complete')
                    h.edit(actor,cid,'New name',True)
                    self.assertTrue(h.read(actor,cid)['archived'])
                    update.update(revision=restored["revision"])
                    self.assertEqual((await client.patch(url,json=update)).status_code,409)
                    with self.assertRaises(DBAPIError), engine.begin() as db:
                        db.exec_driver_sql('UPDATE audit_events SET event=event')
        finally:
            engine.dispose()
            with base.begin() as db:
                db.exec_driver_sql('DROP SCHEMA '+schema+' CASCADE')
