"""Append-only proposals, decisions and terminal analysis records."""
from alembic import op

revision = "003_analysis"
down_revision = "002_study_areas"


def upgrade():
    op.execute("""
    CREATE TABLE analysis_plans (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        area_id uuid NOT NULL REFERENCES study_areas(id),
        actor uuid NOT NULL REFERENCES actors(id),
        snapshot jsonb NOT NULL,
        created timestamptz NOT NULL DEFAULT clock_timestamp()
    );
    CREATE INDEX plans_by_area ON analysis_plans(area_id,created);
    CREATE TABLE analysis_decisions (
        plan uuid PRIMARY KEY REFERENCES analysis_plans(id),
        actor uuid NOT NULL REFERENCES actors(id),
        decision text NOT NULL CHECK (decision IN ('approved','declined')),
        run_id uuid UNIQUE,
        decided timestamptz NOT NULL DEFAULT clock_timestamp(),
        CHECK ((decision='approved') = (run_id IS NOT NULL))
    );
    CREATE TABLE analysis_results (
        run_id uuid PRIMARY KEY REFERENCES analysis_decisions(run_id),
        status text NOT NULL CHECK (status IN ('completed','failed','interrupted')),
        details jsonb NOT NULL,
        finished timestamptz NOT NULL DEFAULT clock_timestamp()
    );
    CREATE TRIGGER fixed_plans BEFORE UPDATE OR DELETE OR TRUNCATE ON analysis_plans
        FOR EACH STATEMENT EXECUTE FUNCTION protect_audit();
    CREATE TRIGGER fixed_decisions BEFORE UPDATE OR DELETE OR TRUNCATE ON analysis_decisions
        FOR EACH STATEMENT EXECUTE FUNCTION protect_audit();
    CREATE TRIGGER fixed_results BEFORE UPDATE OR DELETE OR TRUNCATE ON analysis_results
        FOR EACH STATEMENT EXECUTE FUNCTION protect_audit();
    """)
