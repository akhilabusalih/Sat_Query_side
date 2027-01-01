"""PostgreSQL transactions for one local workspace. Never hold a connection during inference."""
from functools import lru_cache
import json
import re
from pathlib import Path

from alembic import command
from alembic.config import Config
from fastapi import HTTPException
from sqlalchemy import URL, create_engine, text
from sqlalchemy.exc import IntegrityError

from . import orchestration
from .status import MODEL, ROOT
from .geography import MapState, MapUpdate


@lru_cache
def engine():
    secret = (ROOT / 'data/local-db/app.key').read_text('ascii').strip()
    url = URL.create("postgresql+psycopg", username="satquery", password=secret,
                     host="127.0.0.1", port=55432, database="satquery")
    return create_engine(url, pool_pre_ping=True, connect_args={"connect_timeout": 3})


def migrate():
    cfg = Config()
    cfg.set_main_option("script_location", str(Path(__file__).parent / "migrations"))
    with engine().begin() as db:
        cfg.attributes["connection"] = db
        command.upgrade(cfg, "head")


def execute(db, query, **params):
    return db.execute(text(query), params)


def local_actor():
    with engine().connect() as db:
        return execute(db, "SELECT id FROM actors WHERE name='local'").scalar_one()


def event(db, actor, chat, run, kind, **details):
    execute(db, """INSERT INTO audit_events(actor,chat,run,event,details)
            VALUES (:actor,:chat,:run,:kind,CAST(:details AS jsonb))""",
            actor=actor, chat=chat, run=run, kind=kind, details=json.dumps(details))


def owned(db, actor, chat):
    row = execute(db, """SELECT id,title,archived FROM conversations
                  WHERE id=:chat AND owner=:actor FOR UPDATE""", chat=chat, actor=actor).mappings().first()
    if not row:
        raise HTTPException(404, "Chat unavailable")
    return dict(row)


def listing(actor, search='', offset=0):
    with engine().connect() as db:
        return [dict(r) for r in execute(db, """SELECT id,title,archived FROM conversations c
            WHERE owner=:actor AND (:term='' OR strpos(lower(title),lower(:term))>0 OR EXISTS
            (SELECT FROM messages WHERE chat=c.id AND strpos(lower(body),lower(:term))>0))
            ORDER BY updated DESC,id LIMIT 50 OFFSET :offset""",
            actor=actor, term=search, offset=offset).mappings()]


def read(actor, chat):
    with engine().begin() as db:
        item = owned(db, actor, chat)
        item["messages"] = [dict(r) for r in execute(db, """SELECT m.id,role,body AS text,run,
            CASE WHEN role='assistant' THEN r.ndvi END AS ndvi,
            CASE WHEN role='user' THEN 'complete' ELSE r.status END AS status
            FROM messages m JOIN runs r ON r.id=m.run WHERE m.chat=:chat ORDER BY seq""",
            chat=chat).mappings()]
        return item


def edit(actor, chat, title, archived):
    with engine().begin() as db:
        owned(db, actor, chat)
        execute(db, """UPDATE conversations SET title=coalesce(:title,title),
                archived=coalesce(:archived,archived),updated=now() WHERE id=:chat""",
                title=title, archived=archived, chat=chat)
        event(db, actor, chat, None, "chat_updated", archived=archived, renamed=bool(title))


def _map_state(db, chat):
    row = execute(db, """SELECT c.context->'map' AS settings,
            a.id, a.version, a.boundary FROM conversations c
            LEFT JOIN LATERAL (SELECT id,version,boundary FROM study_areas
                WHERE chat=c.id ORDER BY version DESC LIMIT 1) a ON true
            WHERE c.id=:chat""", chat=chat).mappings().one()
    return {**(row["settings"] or {"revision": 0, "view": None, "mode": "Chat",
                                   "dim": True, "width": 36}),
            "version": row["version"] or 0, "area": row["boundary"], "areaId": row["id"]}


def read_map(actor, chat):
    with engine().begin() as db:
        owned(db, actor, chat)
        return _map_state(db, chat)


def area_versions(actor, chat, before):
    with engine().begin() as db:
        owned(db, actor, chat)
        rows = execute(db, """SELECT id,version,created,boundary AS area,area_km2
            FROM study_areas WHERE chat=:chat AND version<:before
            ORDER BY version DESC LIMIT 25""", chat=chat, before=before)
        return [dict(row) for row in rows.mappings()]


def _save_map(db, actor, chat, state: MapState):
    # Callers hold the conversation row lock through the snapshot and pointer write.
    previous = _map_state(db, chat)
    if isinstance(state, MapUpdate) and state.revision != previous["revision"]:
        raise HTTPException(409, "Map changed in another window. Reload before editing.")
    values = state.model_dump(mode="json", exclude={"revision"})
    area = values.pop("area")
    if state.viewer:
        viewer = state.viewer
        if not viewer.display:
            values["viewer"].pop("display", None)
        years = execute(db, """SELECT CASE WHEN (r.details->'buildings' IS NOT NULL) = :building
            THEN COALESCE(r.details->'available_periods', r.details->'available_years') END FROM analysis_results r
            JOIN analysis_decisions d ON d.run_id=r.run_id JOIN analysis_plans p ON p.id=d.plan
            JOIN study_areas a ON a.id=p.area_id
            WHERE r.run_id=:run AND a.chat=:chat AND r.status='completed'""",
            run=viewer.run, chat=chat, building=viewer.layer in ('presence','changes')).scalar_one_or_none()
        if (area != previous["area"] or not years or viewer.left not in years
                or (viewer.left > 9999 and viewer.layer != "ndvi")
                or (viewer.layer == "changes" and (viewer.compare or viewer.left >= viewer.right))
                or viewer.right not in years or (viewer.compare and viewer.left == viewer.right)):
            raise HTTPException(422, "Select valid dates from a completed analysis in this chat.")
    if area != previous["area"]:
        version = previous["version"] + 1
        area_id = execute(db, """INSERT INTO study_areas(chat,version,boundary,area_km2)
            VALUES (:chat,:version,CAST(:boundary AS jsonb),:km) RETURNING id""",
            chat=chat, version=version, boundary=json.dumps(area) if area else None,
            km=state.area.area_km2() if state.area else None).scalar_one()
        event(db, actor, chat, None, "area_confirmed" if area else "area_removed",
              version=version, area_id=str(area_id))
    elif all(previous.get(k) == v for k, v in values.items()) and previous["revision"]:
        return previous
    values["revision"] = previous["revision"] + 1
    execute(db, """UPDATE conversations SET context=jsonb_set(context,'{map}',CAST(:settings AS jsonb))
        WHERE id=:chat""", chat=chat, settings=json.dumps(values))
    return _map_state(db, chat)


def save_map(actor, chat, state: MapUpdate):
    with engine().begin() as db:
        if owned(db, actor, chat)["archived"]:
            raise HTTPException(409, "Restore this chat before editing the map.")
        return _save_map(db, actor, chat, state)


def region_answer(db, chat, body):
    # A citation pins a particular ranked result even if the map subsequently changes.
    refs = re.findall(r"\[Region ([123]) / evidence ([a-f0-9-]{36})\]", body)
    if not refs:
        return None
    if len(refs) != 1:
        return {"answer": "Choose one region reference at a time."}
    index, reference = refs[0]
    evidence = execute(db, """SELECT details FROM audit_events WHERE chat=:chat
        AND event='comparison_viewed' AND details->>'reference'=:ref LIMIT 1""",
        chat=chat, ref=reference).scalar_one_or_none()
    if not evidence or len(evidence['regions']) < int(index):
        return {"answer": "This region is unavailable in this conversation."}
    item = evidence["regions"][int(index)-1]
    answer = (f"**Region {index}** | {evidence['start']} to {evidence['end']} | area v{evidence['area_version']}\n\n"
              f"Mean predicted building presence score change **{item['mean']:+.3f}** over "
              f"{item['area']:,.0f} m^2 of qualifying grid cells. Ranked by grid area at a "
              f"{evidence['filter']:.2f} cutoff. This cannot confirm construction or demolition.\n\n"
              f"Google Open Buildings Temporal | run `{evidence['analysis_run']}`. "
              "Region references support this saved summary only. Other analyses require separate review.")
    return dict(answer=answer, reference=reference, region=index)


def start(actor, chat, run, body, retry, new, initial_map=None):
    try:
        with engine().begin() as db:
            if initial_map is not None and not new:
                raise HTTPException(422, "Initial map requires a new chat.")
            if new:
                execute(db, """INSERT INTO conversations(id,owner,title)
                        VALUES(:chat,:actor,:title)""", chat=chat, actor=actor, title=body[:60])
                event(db, actor, chat, None, 'created')
            if owned(db, actor, chat)["archived"]:
                raise HTTPException(409, "Restore this chat before sending.")
            if initial_map is not None:
                _save_map(db, actor, chat, initial_map)
            last = execute(db, """SELECT seq,run FROM messages WHERE chat=:chat
                           ORDER BY seq DESC LIMIT 1""", chat=chat).first()
            if retry:
                if not last or retry != last.run:
                    raise HTTPException(409, "Only the latest reply can be regenerated.")
                body = execute(db, "SELECT body FROM messages WHERE run=:run AND role='user'",
                               run=retry).scalar_one()
            spatial = region_answer(db, chat, body)
            intent = None if spatial else orchestration.route(body)
            model = ('satquery.buildings.v1' if intent.get('mode') == 'buildings' else orchestration.ROUTER) if intent else MODEL
            if spatial:
                model = "satquery.region.v1"
            execute(db, """INSERT INTO runs(id,chat,model,ndvi)
                    VALUES(:run,:chat,:model,CAST(:ndvi AS jsonb))""",
                    run=run, chat=chat, model=model, ndvi=json.dumps(intent) if intent else None)
            seq = last.seq if last else 0
            execute(db, """INSERT INTO messages(chat,seq,run,role,body) VALUES
                    (:chat,:seq+1,:run,'user',:body),(:chat,:seq+2,:run,'assistant','')""",
                    chat=chat, run=run, seq=seq, body=body)
            execute(db, "UPDATE conversations SET updated=now() WHERE id=:chat", chat=chat)
            event(db, actor, chat, run, 'accepted', retry=str(retry) if retry else None, model=model)
            if intent or spatial:
                execute(db, "UPDATE runs SET status='complete', finished=now() WHERE id=:run", run=run)
                execute(db, "UPDATE messages SET body=:body WHERE run=:run AND role='assistant'",
                        run=run, body=spatial["answer"] if spatial else orchestration.reply(intent))
                if spatial:
                    event(db, actor, chat, run, 'region_summary', **spatial)
                    return body, [], spatial
                event(db, actor, chat, run, 'buildings_requested' if intent.get('mode') == 'buildings' else 'ndvi_requested', **intent)
                return body, [], intent
            pairs = execute(db, """SELECT u.body,a.body FROM messages u
                JOIN messages a ON a.run=u.run AND a.role='assistant'
                JOIN runs r ON u.run=r.id WHERE u.chat=:chat AND u.role='user'
                AND r.status='complete' AND r.id IS DISTINCT FROM :retry
                ORDER BY u.seq DESC LIMIT 8""", chat=chat, retry=retry).all()
            return body, pairs, None
    except IntegrityError:
        raise HTTPException(409, "Duplicate request or active generation. Refresh this chat.") from None


def record(actor, chat, run, kind, **details):
    with engine().begin() as db:
        owned(db, actor, chat)
        event(db, actor, chat, run, kind, **details)


def rejected(actor, request_id, code):
    with engine().begin() as db:
        event(db, actor, None, None, 'rejected', request_id=str(request_id), code=code)


def save(actor, chat, run, body, status, **metrics):
    with engine().begin() as db:
        owned(db, actor, chat)
        if not execute(db, """UPDATE runs SET status=:status,
                finished=CASE WHEN :status='running' THEN NULL ELSE now() END
                WHERE id=:run AND chat=:chat AND status='running'""",
                run=run, chat=chat, status=status).rowcount:
            return
        execute(db, """UPDATE messages SET body=:body WHERE run=:run AND role='assistant'""",
                run=run, body=body)
        if status != 'running':
            event(db, actor, chat, run, status, **metrics)


def recover():
    with engine().begin() as db:
        execute(db, """WITH stale AS (UPDATE runs SET status='interrupted',finished=now()
            WHERE status='running' RETURNING id,chat)
            INSERT INTO audit_events(actor,chat,run,event)
            SELECT c.owner,c.id,s.id,'interrupted' FROM stale s JOIN conversations c ON c.id=s.chat""")


def events(actor, run):
    with engine().connect() as db:
        return [dict(r) for r in execute(db, """SELECT event,created,details FROM audit_events
            WHERE actor=:actor AND run=:run ORDER BY id""", actor=actor, run=run).mappings()]


if __name__ == "__main__":
    migrate()
