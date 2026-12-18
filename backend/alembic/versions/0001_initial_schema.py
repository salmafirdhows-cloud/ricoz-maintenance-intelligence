"""Initial tenant, equipment, telemetry, alert, maintenance, and audit schema."""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa

revision: str = "0001_initial"
down_revision: Union[str, None] = None
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.create_table("organizations",
        sa.Column("id", sa.String(36), primary_key=True), sa.Column("name", sa.String(160), nullable=False),
        sa.Column("status", sa.String(24), nullable=False), sa.Column("created_at", sa.DateTime(timezone=True), nullable=False))
    op.create_table("users",
        sa.Column("id", sa.String(36), primary_key=True), sa.Column("email", sa.String(320), nullable=False),
        sa.Column("password_hash", sa.String(512), nullable=False), sa.Column("full_name", sa.String(160), nullable=False),
        sa.Column("active", sa.Boolean(), nullable=False), sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.UniqueConstraint("email", name="uq_users_email"))
    op.create_index("ix_users_email", "users", ["email"], unique=True)
    op.create_table("buildings",
        sa.Column("id", sa.String(36), primary_key=True), sa.Column("organization_id", sa.String(36), sa.ForeignKey("organizations.id", ondelete="CASCADE"), nullable=False),
        sa.Column("name", sa.String(160), nullable=False), sa.Column("address", sa.String(500), nullable=False),
        sa.Column("timezone", sa.String(64), nullable=False), sa.Column("building_type", sa.String(80)),
        sa.Column("floors", sa.Integer()), sa.Column("operational_contact", sa.String(160)),
        sa.Column("status", sa.String(24), nullable=False), sa.Column("created_at", sa.DateTime(timezone=True), nullable=False))
    op.create_index("ix_buildings_organization_id", "buildings", ["organization_id"])
    op.create_table("memberships",
        sa.Column("id", sa.String(36), primary_key=True), sa.Column("user_id", sa.String(36), sa.ForeignKey("users.id", ondelete="CASCADE"), nullable=False),
        sa.Column("organization_id", sa.String(36), sa.ForeignKey("organizations.id", ondelete="CASCADE"), nullable=False),
        sa.Column("role", sa.String(32), nullable=False), sa.Column("building_id", sa.String(36)),
        sa.UniqueConstraint("user_id", "organization_id", "building_id", name="uq_membership_scope"))
    op.create_index("ix_memberships_user_id", "memberships", ["user_id"])
    op.create_index("ix_memberships_organization_id", "memberships", ["organization_id"])
    op.create_index("ix_memberships_building_id", "memberships", ["building_id"])
    op.create_table("assets",
        sa.Column("id", sa.String(36), primary_key=True), sa.Column("organization_id", sa.String(36), sa.ForeignKey("organizations.id", ondelete="CASCADE"), nullable=False),
        sa.Column("building_id", sa.String(36), sa.ForeignKey("buildings.id", ondelete="RESTRICT"), nullable=False),
        sa.Column("name", sa.String(160), nullable=False), sa.Column("asset_type", sa.String(40), nullable=False),
        sa.Column("manufacturer", sa.String(120)), sa.Column("model", sa.String(120)), sa.Column("serial_number", sa.String(120)),
        sa.Column("zone", sa.String(120)), sa.Column("installation_date", sa.Date()),
        sa.Column("criticality", sa.String(24), nullable=False), sa.Column("status", sa.String(24), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False))
    op.create_index("ix_assets_organization_id", "assets", ["organization_id"])
    op.create_index("ix_assets_building_id", "assets", ["building_id"])
    op.create_table("rules",
        sa.Column("id", sa.String(36), primary_key=True), sa.Column("organization_id", sa.String(36), sa.ForeignKey("organizations.id", ondelete="CASCADE"), nullable=False),
        sa.Column("name", sa.String(160), nullable=False), sa.Column("metric", sa.String(100), nullable=False),
        sa.Column("operator", sa.String(8), nullable=False), sa.Column("threshold", sa.Float(), nullable=False),
        sa.Column("severity", sa.String(24), nullable=False), sa.Column("version", sa.Integer(), nullable=False), sa.Column("enabled", sa.Boolean(), nullable=False))
    op.create_index("ix_rules_organization_id", "rules", ["organization_id"])
    op.create_table("telemetry_readings",
        sa.Column("id", sa.String(36), primary_key=True), sa.Column("event_id", sa.String(100), nullable=False),
        sa.Column("organization_id", sa.String(36), sa.ForeignKey("organizations.id", ondelete="CASCADE"), nullable=False),
        sa.Column("building_id", sa.String(36), sa.ForeignKey("buildings.id", ondelete="CASCADE"), nullable=False),
        sa.Column("asset_id", sa.String(36), sa.ForeignKey("assets.id", ondelete="CASCADE"), nullable=False),
        sa.Column("metric", sa.String(100), nullable=False), sa.Column("value", sa.Float(), nullable=False), sa.Column("unit", sa.String(40), nullable=False),
        sa.Column("observed_at", sa.DateTime(timezone=True), nullable=False), sa.Column("received_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("quality", sa.String(24), nullable=False), sa.UniqueConstraint("organization_id", "event_id", name="uq_telemetry_event_tenant"))
    for name in ("organization_id", "building_id", "asset_id"):
        op.create_index(f"ix_telemetry_readings_{name}", "telemetry_readings", [name])
    op.create_index("ix_telemetry_asset_metric_time", "telemetry_readings", ["asset_id", "metric", "observed_at"])
    op.create_table("alerts",
        sa.Column("id", sa.String(36), primary_key=True), sa.Column("organization_id", sa.String(36), sa.ForeignKey("organizations.id", ondelete="CASCADE"), nullable=False),
        sa.Column("building_id", sa.String(36), sa.ForeignKey("buildings.id", ondelete="CASCADE"), nullable=False),
        sa.Column("asset_id", sa.String(36), sa.ForeignKey("assets.id", ondelete="CASCADE"), nullable=False),
        sa.Column("rule_id", sa.String(36), sa.ForeignKey("rules.id", ondelete="RESTRICT"), nullable=False),
        sa.Column("rule_version", sa.Integer(), nullable=False), sa.Column("metric", sa.String(100), nullable=False),
        sa.Column("observed_value", sa.Float(), nullable=False), sa.Column("threshold", sa.Float(), nullable=False),
        sa.Column("severity", sa.String(24), nullable=False), sa.Column("status", sa.String(24), nullable=False),
        sa.Column("reason", sa.Text(), nullable=False), sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False))
    for name in ("organization_id", "building_id", "asset_id"):
        op.create_index(f"ix_alerts_{name}", "alerts", [name])
    op.create_table("work_orders",
        sa.Column("id", sa.String(36), primary_key=True), sa.Column("organization_id", sa.String(36), sa.ForeignKey("organizations.id", ondelete="CASCADE"), nullable=False),
        sa.Column("building_id", sa.String(36), sa.ForeignKey("buildings.id", ondelete="CASCADE"), nullable=False),
        sa.Column("asset_id", sa.String(36), sa.ForeignKey("assets.id", ondelete="CASCADE"), nullable=False),
        sa.Column("alert_id", sa.String(36), sa.ForeignKey("alerts.id", ondelete="SET NULL")),
        sa.Column("title", sa.String(200), nullable=False), sa.Column("description", sa.Text(), nullable=False),
        sa.Column("priority", sa.String(24), nullable=False), sa.Column("status", sa.String(24), nullable=False),
        sa.Column("assigned_to", sa.String(36), sa.ForeignKey("users.id", ondelete="SET NULL")),
        sa.Column("created_by", sa.String(36), sa.ForeignKey("users.id"), nullable=False), sa.Column("completion_summary", sa.Text()),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False), sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False))
    for name in ("organization_id", "building_id", "asset_id"):
        op.create_index(f"ix_work_orders_{name}", "work_orders", [name])
    op.create_table("audit_events",
        sa.Column("id", sa.String(36), primary_key=True), sa.Column("organization_id", sa.String(36), sa.ForeignKey("organizations.id", ondelete="SET NULL")),
        sa.Column("actor_id", sa.String(36), sa.ForeignKey("users.id", ondelete="SET NULL")), sa.Column("action", sa.String(100), nullable=False),
        sa.Column("target_type", sa.String(80), nullable=False), sa.Column("target_id", sa.String(36), nullable=False),
        sa.Column("outcome", sa.String(24), nullable=False), sa.Column("created_at", sa.DateTime(timezone=True), nullable=False))
    op.create_index("ix_audit_events_organization_id", "audit_events", ["organization_id"])


def downgrade() -> None:
    for table in ("audit_events", "work_orders", "alerts", "telemetry_readings", "rules", "assets", "memberships", "buildings", "users", "organizations"):
        op.drop_table(table)
