from datetime import datetime, timedelta, timezone

from fastapi import APIRouter, Depends, Header, HTTPException, status
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from sqlalchemy import func, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from .database import get_db
from .models import Alert, Asset, AuditEvent, Building, Membership, Organization, Rule, TelemetryReading, User, WorkOrder, new_id
from .schemas import (
    AdminUserIn, AlertOut, AlertTransition, AssetIn, AssetOut, AssignmentIn, BuildingIn, BuildingOut, LoginIn, RuleIn,
    TelemetryIn, TelemetryOut, TokenOut, UserOut, WorkOrderIn, WorkOrderOut, WorkOrderUpdate,
)
from .security import decode_token, hash_password, issue_token, verify_password

router = APIRouter(prefix="/api/v1")
bearer = HTTPBearer(auto_error=False)
WRITE_ROLES = {"platform_super_admin", "organization_admin", "building_admin", "facility_manager"}
ADMIN_ROLES = {"platform_super_admin", "organization_admin"}
ALLOWED_ROLES = {"organization_admin", "building_admin", "facility_manager", "technician", "read_only_owner"}


class Context:
    def __init__(self, user: User, membership: Membership):
        self.user, self.membership = user, membership
        self.organization_id, self.role = membership.organization_id, membership.role
        self.building_id = membership.building_id


def get_context(
    credentials: HTTPAuthorizationCredentials | None = Depends(bearer),
    organization_id: str | None = Header(default=None, alias="X-Organization-Id"),
    db: Session = Depends(get_db),
) -> Context:
    if not credentials:
        raise HTTPException(status_code=401, detail="Authentication required", headers={"WWW-Authenticate": "Bearer"})
    user_id = decode_token(credentials.credentials)
    user = db.get(User, user_id) if user_id else None
    if not user or not user.active:
        raise HTTPException(status_code=401, detail="Invalid or expired session", headers={"WWW-Authenticate": "Bearer"})
    memberships = list(db.scalars(select(Membership).where(Membership.user_id == user.id)))
    membership = next((m for m in memberships if m.organization_id == organization_id), None) if organization_id else (memberships[0] if memberships else None)
    if not membership:
        raise HTTPException(status_code=403, detail="No access to the selected organization")
    return Context(user, membership)


def require_roles(ctx: Context, allowed: set[str]) -> None:
    if ctx.role not in allowed:
        raise HTTPException(status_code=403, detail="Insufficient permission")


def scoped_building_query(ctx: Context, db: Session):
    query = select(Building).where(Building.organization_id == ctx.organization_id, Building.status == "active")
    if ctx.building_id:
        query = query.where(Building.id == ctx.building_id)
    return db.scalars(query)


def require_building(ctx: Context, db: Session, building_id: str) -> Building:
    building = db.scalar(select(Building).where(Building.id == building_id, Building.organization_id == ctx.organization_id))
    if not building or (ctx.building_id and ctx.building_id != building.id):
        raise HTTPException(status_code=404, detail="Building not found")
    return building


def scoped_assets(ctx: Context, db: Session):
    query = select(Asset).where(Asset.organization_id == ctx.organization_id, Asset.status == "active")
    if ctx.building_id:
        query = query.where(Asset.building_id == ctx.building_id)
    return db.scalars(query)


def require_asset(ctx: Context, db: Session, asset_id: str, include_retired: bool = False) -> Asset:
    query = select(Asset).where(Asset.id == asset_id, Asset.organization_id == ctx.organization_id)
    if not include_retired:
        query = query.where(Asset.status == "active")
    asset = db.scalar(query)
    if not asset or (ctx.building_id and ctx.building_id != asset.building_id):
        raise HTTPException(status_code=404, detail="Asset not found")
    return asset


def audit(db: Session, ctx: Context, action: str, target_type: str, target_id: str) -> None:
    db.add(AuditEvent(organization_id=ctx.organization_id, actor_id=ctx.user.id, action=action, target_type=target_type, target_id=target_id))


@router.post("/auth/login", response_model=TokenOut)
def login(payload: LoginIn, db: Session = Depends(get_db)):
    user = db.scalar(select(User).where(User.email == payload.email.strip().lower()))
    if not user or not user.active or not verify_password(payload.password, user.password_hash):
        raise HTTPException(status_code=401, detail="Invalid email or password")
    token, seconds = issue_token(user.id)
    return TokenOut(access_token=token, expires_in=seconds)


@router.get("/auth/me")
def me(ctx: Context = Depends(get_context), db: Session = Depends(get_db)):
    memberships = list(db.scalars(select(Membership).where(Membership.user_id == ctx.user.id)))
    return {"user": UserOut.model_validate(ctx.user), "memberships": [{"organization_id": m.organization_id, "organization": db.get(Organization, m.organization_id).name, "role": m.role, "building_id": m.building_id} for m in memberships]}


@router.get("/organizations")
def list_organizations(ctx: Context = Depends(get_context), db: Session = Depends(get_db)):
    memberships = db.scalars(select(Membership).where(Membership.user_id == ctx.user.id))
    return [{"id": m.organization_id, "name": db.get(Organization, m.organization_id).name, "role": m.role} for m in memberships]


@router.get("/buildings", response_model=list[BuildingOut])
def list_buildings(ctx: Context = Depends(get_context), db: Session = Depends(get_db)):
    return list(scoped_building_query(ctx, db))


@router.post("/buildings", response_model=BuildingOut, status_code=201)
def create_building(payload: BuildingIn, ctx: Context = Depends(get_context), db: Session = Depends(get_db)):
    require_roles(ctx, ADMIN_ROLES)
    building = Building(organization_id=ctx.organization_id, **payload.model_dump())
    db.add(building)
    db.flush()
    audit(db, ctx, "building.created", "building", building.id)
    db.commit()
    db.refresh(building)
    return building


@router.get("/buildings/{building_id}", response_model=BuildingOut)
def get_building(building_id: str, ctx: Context = Depends(get_context), db: Session = Depends(get_db)):
    return require_building(ctx, db, building_id)


@router.patch("/buildings/{building_id}", response_model=BuildingOut)
def update_building(building_id: str, payload: BuildingIn, ctx: Context = Depends(get_context), db: Session = Depends(get_db)):
    require_roles(ctx, WRITE_ROLES)
    building = require_building(ctx, db, building_id)
    for key, value in payload.model_dump().items():
        setattr(building, key, value)
    audit(db, ctx, "building.updated", "building", building.id)
    db.commit()
    db.refresh(building)
    return building


@router.post("/buildings/{building_id}/archive", response_model=BuildingOut)
def archive_building(building_id: str, ctx: Context = Depends(get_context), db: Session = Depends(get_db)):
    require_roles(ctx, ADMIN_ROLES)
    building = require_building(ctx, db, building_id)
    building.status = "archived"
    audit(db, ctx, "building.archived", "building", building.id)
    db.commit()
    db.refresh(building)
    return building


@router.get("/assets", response_model=list[AssetOut])
def list_assets(ctx: Context = Depends(get_context), db: Session = Depends(get_db)):
    return list(scoped_assets(ctx, db))


@router.post("/assets", response_model=AssetOut, status_code=201)
def create_asset(payload: AssetIn, ctx: Context = Depends(get_context), db: Session = Depends(get_db)):
    require_roles(ctx, WRITE_ROLES)
    building = require_building(ctx, db, payload.building_id)
    if building.status != "active":
        raise HTTPException(status_code=409, detail="Cannot register an asset in an archived building")
    asset = Asset(organization_id=ctx.organization_id, building_id=building.id, **payload.model_dump(exclude={"building_id"}))
    db.add(asset)
    db.flush()
    audit(db, ctx, "asset.created", "asset", asset.id)
    db.commit()
    db.refresh(asset)
    return asset


@router.get("/assets/{asset_id}", response_model=AssetOut)
def get_asset(asset_id: str, ctx: Context = Depends(get_context), db: Session = Depends(get_db)):
    return require_asset(ctx, db, asset_id, include_retired=True)


@router.patch("/assets/{asset_id}", response_model=AssetOut)
def update_asset(asset_id: str, payload: AssetIn, ctx: Context = Depends(get_context), db: Session = Depends(get_db)):
    require_roles(ctx, WRITE_ROLES)
    asset = require_asset(ctx, db, asset_id)
    building = require_building(ctx, db, payload.building_id)
    if building.status != "active":
        raise HTTPException(status_code=409, detail="Cannot assign an asset to an archived building")
    asset.building_id = building.id
    for key, value in payload.model_dump(exclude={"building_id"}).items():
        setattr(asset, key, value)
    audit(db, ctx, "asset.updated", "asset", asset.id)
    db.commit()
    db.refresh(asset)
    return asset


@router.post("/assets/{asset_id}/retire", response_model=AssetOut)
def retire_asset(asset_id: str, ctx: Context = Depends(get_context), db: Session = Depends(get_db)):
    require_roles(ctx, ADMIN_ROLES)
    asset = require_asset(ctx, db, asset_id)
    asset.status = "retired"
    audit(db, ctx, "asset.retired", "asset", asset.id)
    db.commit()
    db.refresh(asset)
    return asset


@router.post("/rules", status_code=201)
def create_rule(payload: RuleIn, ctx: Context = Depends(get_context), db: Session = Depends(get_db)):
    require_roles(ctx, WRITE_ROLES)
    rule = Rule(organization_id=ctx.organization_id, **payload.model_dump())
    db.add(rule)
    db.flush()
    audit(db, ctx, "rule.created", "rule", rule.id)
    db.commit()
    return {"id": rule.id, "name": rule.name, "metric": rule.metric, "operator": rule.operator, "threshold": rule.threshold, "severity": rule.severity, "version": rule.version, "enabled": rule.enabled}


def matches(value: float, operator: str, threshold: float) -> bool:
    return {">": value > threshold, ">=": value >= threshold, "<": value < threshold, "<=": value <= threshold}[operator]


@router.post("/telemetry/ingest", response_model=TelemetryOut, status_code=201)
def ingest_telemetry(payload: TelemetryIn, ctx: Context = Depends(get_context), db: Session = Depends(get_db)):
    require_roles(ctx, WRITE_ROLES)
    asset = require_asset(ctx, db, payload.asset_id)
    observed = payload.observed_at
    if observed.tzinfo is None:
        raise HTTPException(status_code=422, detail="observed_at must include a timezone")
    if observed > datetime.now(timezone.utc) + timedelta(minutes=5):
        raise HTTPException(status_code=422, detail="observed_at is too far in the future")
    if db.scalar(select(TelemetryReading.id).where(TelemetryReading.organization_id == ctx.organization_id, TelemetryReading.event_id == payload.event_id)):
        raise HTTPException(status_code=409, detail="Duplicate telemetry event")
    reading = TelemetryReading(event_id=payload.event_id, organization_id=ctx.organization_id, building_id=asset.building_id, asset_id=asset.id, metric=payload.metric, value=payload.value, unit=payload.unit, observed_at=observed.astimezone(timezone.utc))
    db.add(reading)
    rules = list(db.scalars(select(Rule).where(Rule.organization_id == ctx.organization_id, Rule.metric == payload.metric, Rule.enabled.is_(True))))
    for rule in rules:
        if not matches(payload.value, rule.operator, rule.threshold):
            continue
        existing = db.scalar(select(Alert.id).where(Alert.asset_id == asset.id, Alert.rule_id == rule.id, Alert.status.in_(["new", "acknowledged", "in_progress"])))
        if existing:
            continue
        db.add(Alert(organization_id=ctx.organization_id, building_id=asset.building_id, asset_id=asset.id, rule_id=rule.id, rule_version=rule.version, metric=payload.metric, observed_value=payload.value, threshold=rule.threshold, severity=rule.severity, reason=f"{payload.metric} {rule.operator} {rule.threshold}; observed {payload.value} {payload.unit}"))
    audit(db, ctx, "telemetry.ingested", "telemetry", reading.id)
    try:
        db.commit()
    except IntegrityError:
        db.rollback()
        raise HTTPException(status_code=409, detail="Duplicate telemetry event")
    db.refresh(reading)
    return reading


@router.get("/assets/{asset_id}/telemetry", response_model=list[TelemetryOut])
def asset_telemetry(asset_id: str, limit: int = 100, ctx: Context = Depends(get_context), db: Session = Depends(get_db)):
    asset = require_asset(ctx, db, asset_id)
    return list(db.scalars(select(TelemetryReading).where(TelemetryReading.asset_id == asset.id, TelemetryReading.organization_id == ctx.organization_id).order_by(TelemetryReading.observed_at.desc()).limit(max(1, min(limit, 500)))))


@router.get("/alerts", response_model=list[AlertOut])
def list_alerts(ctx: Context = Depends(get_context), db: Session = Depends(get_db)):
    query = select(Alert).where(Alert.organization_id == ctx.organization_id).order_by(Alert.created_at.desc())
    if ctx.building_id:
        query = query.where(Alert.building_id == ctx.building_id)
    return list(db.scalars(query))


@router.patch("/alerts/{alert_id}", response_model=AlertOut)
def transition_alert(alert_id: str, payload: AlertTransition, ctx: Context = Depends(get_context), db: Session = Depends(get_db)):
    require_roles(ctx, WRITE_ROLES)
    query = select(Alert).where(Alert.id == alert_id, Alert.organization_id == ctx.organization_id)
    if ctx.building_id:
        query = query.where(Alert.building_id == ctx.building_id)
    alert = db.scalar(query)
    if not alert:
        raise HTTPException(status_code=404, detail="Alert not found")
    if payload.status == "dismissed" and not (payload.reason or "").strip():
        raise HTTPException(status_code=422, detail="Dismissal requires a reason")
    transitions = {
        "new": {"acknowledged", "dismissed"},
        "acknowledged": {"in_progress", "resolved", "dismissed"},
        "in_progress": {"resolved", "dismissed"},
        "resolved": {"reopened"},
        "dismissed": {"reopened"},
        "reopened": {"acknowledged", "in_progress", "resolved", "dismissed"},
    }
    if payload.status not in transitions.get(alert.status, set()):
        raise HTTPException(status_code=409, detail=f"Cannot transition alert from {alert.status} to {payload.status}")
    alert.status = payload.status
    if payload.reason:
        alert.reason += f" | {payload.status}: {payload.reason.strip()}"
    audit(db, ctx, f"alert.{payload.status}", "alert", alert.id)
    db.commit()
    db.refresh(alert)
    return alert


@router.get("/work-orders", response_model=list[WorkOrderOut])
def list_work_orders(ctx: Context = Depends(get_context), db: Session = Depends(get_db)):
    query = select(WorkOrder).where(WorkOrder.organization_id == ctx.organization_id).order_by(WorkOrder.created_at.desc())
    if ctx.building_id:
        query = query.where(WorkOrder.building_id == ctx.building_id)
    if ctx.role == "technician":
        query = query.where(WorkOrder.assigned_to == ctx.user.id)
    return list(db.scalars(query))


@router.get("/work-orders/assignees")
def work_order_assignees(ctx: Context = Depends(get_context), db: Session = Depends(get_db)):
    require_roles(ctx, WRITE_ROLES)
    query = select(User, Membership).join(Membership, Membership.user_id == User.id).where(
        Membership.organization_id == ctx.organization_id,
        Membership.role == "technician",
        User.active.is_(True),
    )
    if ctx.building_id:
        query = query.where(Membership.building_id == ctx.building_id)
    return [{"id": u.id, "full_name": u.full_name, "email": u.email, "building_id": m.building_id} for u, m in db.execute(query)]


@router.post("/work-orders", response_model=WorkOrderOut, status_code=201)
def create_work_order(payload: WorkOrderIn, ctx: Context = Depends(get_context), db: Session = Depends(get_db)):
    require_roles(ctx, WRITE_ROLES)
    asset = require_asset(ctx, db, payload.asset_id)
    if payload.alert_id:
        alert = db.scalar(select(Alert).where(Alert.id == payload.alert_id, Alert.organization_id == ctx.organization_id, Alert.asset_id == asset.id))
        if not alert:
            raise HTTPException(status_code=404, detail="Alert not found")
    if payload.assigned_to:
        target = db.get(User, payload.assigned_to)
        member = db.scalar(select(Membership).where(Membership.user_id == payload.assigned_to, Membership.organization_id == ctx.organization_id))
        if not target or not target.active or not member or (member.building_id and member.building_id != asset.building_id):
            raise HTTPException(status_code=422, detail="Assignee must be an active organization member")
    item = WorkOrder(organization_id=ctx.organization_id, building_id=asset.building_id, created_by=ctx.user.id, status="assigned" if payload.assigned_to else "open", **payload.model_dump())
    db.add(item)
    db.flush()
    audit(db, ctx, "work_order.created", "work_order", item.id)
    db.commit()
    db.refresh(item)
    return item


@router.patch("/work-orders/{work_order_id}", response_model=WorkOrderOut)
def update_work_order(work_order_id: str, payload: WorkOrderUpdate, ctx: Context = Depends(get_context), db: Session = Depends(get_db)):
    query = select(WorkOrder).where(WorkOrder.id == work_order_id, WorkOrder.organization_id == ctx.organization_id)
    if ctx.building_id:
        query = query.where(WorkOrder.building_id == ctx.building_id)
    if ctx.role == "technician":
        query = query.where(WorkOrder.assigned_to == ctx.user.id)
    item = db.scalar(query)
    if not item:
        raise HTTPException(status_code=404, detail="Work order not found")
    if ctx.role not in WRITE_ROLES and not (ctx.role == "technician" and payload.status in {"accepted", "in_progress", "on_hold", "completed"}):
        raise HTTPException(status_code=403, detail="Insufficient permission")
    if payload.status in {"completed", "verified"} and not (payload.completion_summary or item.completion_summary or "").strip():
        raise HTTPException(status_code=422, detail="Completion summary is required")
    item.status = payload.status
    if payload.completion_summary is not None:
        item.completion_summary = payload.completion_summary
    audit(db, ctx, f"work_order.{payload.status}", "work_order", item.id)
    db.commit()
    db.refresh(item)
    return item


@router.post("/work-orders/{work_order_id}/assign", response_model=WorkOrderOut)
def assign_work_order(work_order_id: str, payload: AssignmentIn, ctx: Context = Depends(get_context), db: Session = Depends(get_db)):
    require_roles(ctx, WRITE_ROLES)
    query = select(WorkOrder).where(WorkOrder.id == work_order_id, WorkOrder.organization_id == ctx.organization_id)
    if ctx.building_id:
        query = query.where(WorkOrder.building_id == ctx.building_id)
    item = db.scalar(query)
    if not item:
        raise HTTPException(status_code=404, detail="Work order not found")
    assignee = db.execute(select(User, Membership).join(Membership, Membership.user_id == User.id).where(
        User.id == payload.assigned_to, User.active.is_(True), Membership.organization_id == ctx.organization_id,
        Membership.role == "technician",
    )).first()
    if not assignee or (assignee[1].building_id and assignee[1].building_id != item.building_id):
        raise HTTPException(status_code=422, detail="Assignee must be an active technician scoped to this building")
    item.assigned_to = assignee[0].id
    if item.status == "open":
        item.status = "assigned"
    audit(db, ctx, "work_order.assigned", "work_order", item.id)
    db.commit()
    db.refresh(item)
    return item


@router.get("/dashboard")
def dashboard(ctx: Context = Depends(get_context), db: Session = Depends(get_db)):
    buildings = list(scoped_building_query(ctx, db))
    building_ids = [b.id for b in buildings]
    assets_query = select(func.count(Asset.id)).where(Asset.organization_id == ctx.organization_id, Asset.status == "active")
    alerts_query = select(func.count(Alert.id)).where(Alert.organization_id == ctx.organization_id, Alert.status.in_(["new", "acknowledged", "in_progress"]))
    orders_query = select(func.count(WorkOrder.id)).where(WorkOrder.organization_id == ctx.organization_id, WorkOrder.status.not_in(["verified", "cancelled"]))
    if ctx.building_id:
        assets_query = assets_query.where(Asset.building_id == ctx.building_id)
        alerts_query = alerts_query.where(Alert.building_id == ctx.building_id)
        orders_query = orders_query.where(WorkOrder.building_id == ctx.building_id)
    return {"building_count": len(buildings), "asset_count": db.scalar(assets_query) or 0, "active_alert_count": db.scalar(alerts_query) or 0, "open_work_order_count": db.scalar(orders_query) or 0, "health_label": "Not assessed", "data_source": "live database records"}


@router.get("/admin/users")
def list_users(ctx: Context = Depends(get_context), db: Session = Depends(get_db)):
    require_roles(ctx, ADMIN_ROLES | {"building_admin"})
    query = select(User).join(Membership, Membership.user_id == User.id).where(Membership.organization_id == ctx.organization_id)
    if ctx.role == "building_admin":
        query = query.where(Membership.building_id == ctx.building_id)
    return [{"id": u.id, "email": u.email, "full_name": u.full_name, "active": u.active} for u in db.scalars(query.distinct())]


@router.post("/admin/users", status_code=201)
def create_user(payload: AdminUserIn, ctx: Context = Depends(get_context), db: Session = Depends(get_db)):
    require_roles(ctx, ADMIN_ROLES | {"building_admin"})
    # Validate explicitly here to keep admin provisioning narrowly scoped.
    email = payload.email.strip().lower()
    full_name = payload.full_name.strip()
    password = payload.password
    role = payload.role
    building_id = payload.building_id
    if "@" not in email or not full_name:
        raise HTTPException(status_code=422, detail="Provide a valid email and name")
    if ctx.role == "building_admin" and (role not in {"facility_manager", "technician", "read_only_owner"} or building_id != ctx.building_id):
        raise HTTPException(status_code=403, detail="Building admins can only grant permitted roles within their building")
    if role in {"building_admin", "facility_manager", "technician", "read_only_owner"} and not building_id:
        raise HTTPException(status_code=422, detail="A building scope is required for this role")
    if building_id:
        require_building(ctx, db, building_id)
    if role in {"organization_admin", "building_admin"} and ctx.role not in ADMIN_ROLES:
        raise HTTPException(status_code=403, detail="Cannot grant an administrative role")
    user = db.scalar(select(User).where(User.email == email))
    if user:
        raise HTTPException(status_code=409, detail="A user with this email already exists")
    user = User(email=email, full_name=full_name, password_hash=hash_password(password))
    db.add(user)
    db.flush()
    membership = Membership(user_id=user.id, organization_id=ctx.organization_id, role=role, building_id=building_id)
    db.add(membership)
    audit(db, ctx, "user.created", "user", user.id)
    db.commit()
    return {"id": user.id, "email": user.email, "full_name": user.full_name, "role": role, "building_id": building_id}
