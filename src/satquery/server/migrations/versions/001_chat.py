"""Local owner, ordered messages and append-only execution events."""
from alembic import op

revision = "001_chat"
down_revision = None


def upgrade():
    op.execute("""
    CREATE TABLE actors (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), name text UNIQUE NOT NULL);
    INSERT INTO actors(name) VALUES ('local');
    CREATE TABLE conversations (
        id uuid PRIMARY KEY, owner uuid NOT NULL REFERENCES actors,
        title text NOT NULL, archived boolean NOT NULL DEFAULT false,
        updated timestamptz NOT NULL DEFAULT now(),
        context jsonb NOT NULL DEFAULT '{"version": 1}'
    );
    CREATE INDEX recent ON conversations(owner,updated DESC);
    CREATE TABLE runs (
        id uuid PRIMARY KEY, chat uuid NOT NULL REFERENCES conversations,
        model text NOT NULL, status text NOT NULL DEFAULT 'running',
        started timestamptz NOT NULL DEFAULT now(), finished timestamptz
    );
    CREATE UNIQUE INDEX one_running ON runs(chat) WHERE status='running';
    CREATE TABLE messages (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(), chat uuid NOT NULL REFERENCES conversations,
        seq int NOT NULL, role text NOT NULL CHECK(role IN ('user','assistant')),
        body text NOT NULL, run uuid NOT NULL REFERENCES runs,
        created timestamptz NOT NULL DEFAULT now(), UNIQUE(chat,seq), UNIQUE(run,role)
    );
    CREATE TABLE audit_events (
        id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
        actor uuid NOT NULL REFERENCES actors, chat uuid REFERENCES conversations,
        run uuid REFERENCES runs, event text NOT NULL, details jsonb NOT NULL DEFAULT '{}',
        created timestamptz NOT NULL DEFAULT clock_timestamp()
    );
    CREATE INDEX events_by_run ON audit_events(run,id);
    CREATE FUNCTION protect_audit() RETURNS trigger LANGUAGE plpgsql AS $$
    BEGIN RAISE EXCEPTION 'Audit events are append-only'; END $$;
    CREATE TRIGGER immutable_audit BEFORE UPDATE OR DELETE OR TRUNCATE ON audit_events
        FOR EACH STATEMENT EXECUTE FUNCTION protect_audit();
    """)
