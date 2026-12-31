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
                    data = dict(run=str(run), new=True, text="Reply with OK")
                    with patch.object(chat,'tokens',chat.tokens if os.getenv("SATQUERY_TEST_MODEL")=='1' else stub):
                        r = await client.post(path+'/messages', json=data)
                        self.assertEqual(r.status_code,200,r.text)
                        self.assertEqual(json.loads(r.text.splitlines()[-1])['done'],'complete', r.text)
                    engine.dispose()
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
                    with self.assertRaises(DBAPIError), engine.begin() as db:
                        db.exec_driver_sql('UPDATE audit_events SET event=event')
        finally:
            engine.dispose()
            with base.begin() as db:
                db.exec_driver_sql('DROP SCHEMA '+schema+' CASCADE')
