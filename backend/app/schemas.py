from datetime import date, datetime
from typing import Literal
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from pydantic import BaseModel, ConfigDict, Field, field_validator


class LoginIn(BaseModel):
    email: str = Field(min_length=3, max_length=320)
    password: str = Field(min_length=1, max_length=200)


class AdminUserIn(BaseModel):
    email: str = Field(min_length=3, max_length=320)
    full_name: str = Field(min_length=1, max_length=160)
    password: str = Field(min_length=12, max_length=200)
    role: Literal["organization_admin", "building_admin", "facility_manager", "technician", "read_only_owner"]
    building_id: str | None = None


class TokenOut(BaseModel):
    access_token: str
    token_type: str = "bearer"
    expires_in: int


class UserOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: str
    email: str
    full_name: str
    active: bool


class BuildingIn(BaseModel):
    name: str = Field(min_length=1, max_length=160)
    address: str = Field(min_length=1, max_length=500)
    timezone: str = Field(min_length=1, max_length=64)
    building_type: str | None = Field(default=None, max_length=80)
    floors: int | None = Field(default=None, ge=0, le=1000)
    operational_contact: str | None = Field(default=None, max_length=160)

    @field_validator("timezone")
    @classmethod
    def valid_timezone(cls, value: str) -> str:
        try:
            ZoneInfo(value)
        except ZoneInfoNotFoundError as exc:
            raise ValueError("timezone must be a valid IANA timezone") from exc
        return value


class BuildingOut(BuildingIn):
    model_config = ConfigDict(from_attributes=True)
    id: str
    organization_id: str
    status: str


class AssetIn(BaseModel):
    building_id: str
    name: str = Field(min_length=1, max_length=160)
    asset_type: Literal["hvac", "elevator"]
    manufacturer: str | None = Field(default=None, max_length=120)
    model: str | None = Field(default=None, max_length=120)
    serial_number: str | None = Field(default=None, max_length=120)
    zone: str | None = Field(default=None, max_length=120)
    installation_date: date | None = None
    criticality: Literal["low", "medium", "high", "critical"] = "medium"


class AssetOut(AssetIn):
    model_config = ConfigDict(from_attributes=True)
    id: str
    organization_id: str
    status: str


class TelemetryIn(BaseModel):
    event_id: str = Field(min_length=1, max_length=100)
    asset_id: str
    metric: str = Field(min_length=1, max_length=100)
    value: float = Field(allow_inf_nan=False)
    unit: str = Field(min_length=1, max_length=40)
    observed_at: datetime


class TelemetryOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: str
    event_id: str
    asset_id: str
    metric: str
    value: float
    unit: str
    observed_at: datetime
    received_at: datetime
    quality: str


class RuleIn(BaseModel):
    name: str = Field(min_length=1, max_length=160)
    metric: str = Field(min_length=1, max_length=100)
    operator: Literal[">", ">=", "<", "<="]
    threshold: float = Field(allow_inf_nan=False)
    severity: Literal["low", "medium", "high", "critical"]


class AlertOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: str
    asset_id: str
    rule_id: str
    rule_version: int
    metric: str
    observed_value: float
    threshold: float
    severity: str
    status: str
    reason: str
    created_at: datetime


class AlertTransition(BaseModel):
    status: Literal["acknowledged", "in_progress", "resolved", "dismissed", "reopened"]
    reason: str | None = Field(default=None, max_length=500)


class WorkOrderIn(BaseModel):
    asset_id: str
    alert_id: str | None = None
    title: str = Field(min_length=1, max_length=200)
    description: str = Field(default="", max_length=5000)
    priority: Literal["low", "normal", "high", "critical"] = "normal"
    assigned_to: str | None = None


class WorkOrderOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: str
    asset_id: str
    alert_id: str | None
    title: str
    description: str
    priority: str
    status: str
    assigned_to: str | None
    completion_summary: str | None
    created_at: datetime


class WorkOrderUpdate(BaseModel):
    status: Literal["open", "assigned", "accepted", "in_progress", "on_hold", "completed", "verified", "cancelled"]
    completion_summary: str | None = Field(default=None, max_length=5000)


class AssignmentIn(BaseModel):
    assigned_to: str
