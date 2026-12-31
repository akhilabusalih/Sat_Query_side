"""Attach validated analysis plans to their originating conversation turn."""
from alembic import op

revision = "004_chat_ndvi"
down_revision = "003_analysis"


def upgrade():
    op.execute("""
    ALTER TABLE runs ADD COLUMN ndvi jsonb;
    ALTER TABLE analysis_plans ADD COLUMN source_run uuid REFERENCES runs(id);
    CREATE INDEX plans_by_turn ON analysis_plans(source_run, created) WHERE source_run IS NOT NULL;
    """)
