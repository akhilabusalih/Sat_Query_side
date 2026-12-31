"""Append-only confirmed boundaries. Null boundary records explicit removal."""
from alembic import op

revision = "002_study_areas"
down_revision = "001_chat"


def upgrade():
    op.execute("""
    CREATE TABLE study_areas (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        chat uuid NOT NULL REFERENCES conversations(id),
        version integer NOT NULL CHECK (version > 0),
        boundary jsonb,
        area_km2 double precision,
        created timestamptz NOT NULL DEFAULT clock_timestamp(),
        UNIQUE(chat, version),
        CHECK ((boundary IS NULL AND area_km2 IS NULL) OR
               (boundary IS NOT NULL AND area_km2 IS NOT NULL AND area_km2 > 0 AND area_km2 <= 25))
    );
    CREATE TRIGGER immutable_study_areas BEFORE UPDATE OR DELETE OR TRUNCATE ON study_areas
        FOR EACH STATEMENT EXECUTE FUNCTION protect_audit();
    """)
