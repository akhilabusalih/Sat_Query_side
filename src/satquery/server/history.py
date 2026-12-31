"""PostgreSQL transactions for one local workspace. Never hold a connection during inference."""
from functools import lru_cache
import json
from pathlib import Path

from alembic import command
from alembic.config import Config
from fastapi import HTTPException
from sqlalchemy import URL, create_engine, text
from sqlalchemy.exc import IntegrityError

from .status import MODEL, ROOT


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


def start(actor, chat, run, body, retry, new):
    try:
        with engine().begin() as db:
            if new:
                execute(db, """INSERT INTO conversations(id,owner,title)
                        VALUES(:chat,:actor,:title)""", chat=chat, actor=actor, title=body[:60])
                event(db, actor, chat, None, 'created')
            if owned(db, actor, chat)["archived"]:
                raise HTTPException(409, "Restore this chat before sending.")
            last = execute(db, """SELECT seq,run FROM messages WHERE chat=:chat
                           ORDER BY seq DESC LIMIT 1""", chat=chat).first()
            if retry:
                if not last or retry != last.run:
                    raise HTTPException(409, "Only the latest reply can be regenerated.")
                body = execute(db, "SELECT body FROM messages WHERE run=:run AND role='user'",
                               run=retry).scalar_one()
            execute(db, "INSERT INTO runs(id,chat,model) VALUES(:run,:chat,:model)",
                    run=run, chat=chat, model=MODEL)
            seq = last.seq if last else 0
            execute(db, """INSERT INTO messages(chat,seq,run,role,body) VALUES
                    (:chat,:seq+1,:run,'user',:body),(:chat,:seq+2,:run,'assistant','')""",
                    chat=chat, run=run, seq=seq, body=body)
            execute(db, "UPDATE conversations SET updated=now() WHERE id=:chat", chat=chat)
            event(db, actor, chat, run, 'accepted', retry=str(retry) if retry else None, model=MODEL)
            pairs = execute(db, """SELECT u.body,a.body FROM messages u
                JOIN messages a ON a.run=u.run AND a.role='assistant'
                JOIN runs r ON u.run=r.id WHERE u.chat=:chat AND u.role='user'
                AND r.status='complete' AND r.id IS DISTINCT FROM :retry
                ORDER BY u.seq DESC LIMIT 8""", chat=chat, retry=retry).all()
            return body, pairs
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
