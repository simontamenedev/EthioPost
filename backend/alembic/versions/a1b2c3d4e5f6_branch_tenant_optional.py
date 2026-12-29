"""branches.tenant_id is optional (shared Ethio Post branches)

Revision ID: a1b2c3d4e5f6
Revises: 3658f29992e2
"""
import sqlalchemy as sa
from alembic import op

revision = "a1b2c3d4e5f6"
down_revision = "3658f29992e2"
branch_labels = None
depends_on = None


def upgrade() -> None:
    with op.batch_alter_table("branches") as batch:
        batch.alter_column("tenant_id", existing_type=sa.Uuid(), nullable=True)


def downgrade() -> None:
    # Fails while any branch has no organization.
    with op.batch_alter_table("branches") as batch:
        batch.alter_column("tenant_id", existing_type=sa.Uuid(), nullable=False)
