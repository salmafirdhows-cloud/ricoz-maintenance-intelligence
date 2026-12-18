import os

os.environ["APP_ENV"] = "test"
os.environ["APP_SECRET_KEY"] = "test-key-that-is-long-enough-for-tests"
os.environ["DATABASE_URL"] = "sqlite:///./test-ricoz.db"

from fastapi.testclient import TestClient

from app import models  # noqa: E402
from app.database import Base, SessionLocal, engine  # noqa: E402
from app.main import app  # noqa: E402
from app.models import Membership, Organization, User  # noqa: E402
from app.security import hash_password  # noqa: E402


def setup_function():
    Base.metadata.drop_all(bind=engine)
    Base.metadata.create_all(bind=engine)
    with SessionLocal.begin() as db:
        org1 = Organization(name="Tenant One")
        org2 = Organization(name="Tenant Two")
        db.add_all([org1, org2])
        db.flush()
        user1 = User(email="admin@one.test", full_name="One Admin", password_hash=hash_password("a sufficiently long test password"))
        user2 = User(email="admin@two.test", full_name="Two Admin", password_hash=hash_password("another sufficiently long password"))
        db.add_all([user1, user2])
        db.flush()
        db.add_all([
            Membership(user_id=user1.id, organization_id=org1.id, role="organization_admin"),
            Membership(user_id=user2.id, organization_id=org2.id, role="organization_admin"),
        ])
        db.flush()
        globals()["ORG1_ID"] = org1.id
        globals()["ORG2_ID"] = org2.id
        globals()["USER1_ID"] = user1.id


def auth(email="admin@one.test", password="a sufficiently long test password"):
    with TestClient(app) as client:
        response = client.post("/api/v1/auth/login", json={"email": email, "password": password})
    assert response.status_code == 200
    return {"Authorization": f"Bearer {response.json()['access_token']}"}


def test_login_and_tenant_isolation():
    headers = auth()
    with TestClient(app) as client:
        assert client.get("/api/v1/auth/me", headers=headers).status_code == 200
        created = client.post("/api/v1/buildings", headers=headers, json={"name": "One Site", "address": "1 Main", "timezone": "Asia/Kolkata"})
        assert created.status_code == 201
        building_id = created.json()["id"]
        update = client.patch(f"/api/v1/buildings/{building_id}", headers=headers, json={"name": "One Site Updated", "address": "1 Main", "timezone": "Asia/Kolkata", "floors": 8})
        assert update.status_code == 200 and update.json()["floors"] == 8
        denied = client.get("/api/v1/buildings", headers={**headers, "X-Organization-Id": ORG2_ID})
        assert denied.status_code == 403
        archived = client.post(f"/api/v1/buildings/{building_id}/archive", headers=headers)
        assert archived.status_code == 200 and archived.json()["status"] == "archived"
        assert client.get("/api/v1/buildings", headers=headers).json() == []
        assert client.get(f"/api/v1/buildings/{building_id}", headers=headers).status_code == 200
        assert client.get("/api/v1/buildings").status_code == 401


def test_asset_telemetry_alert_and_work_order_loop():
    headers = auth()
    with TestClient(app) as client:
        building = client.post("/api/v1/buildings", headers=headers, json={"name": "Plant", "address": "1 Main", "timezone": "Asia/Kolkata"}).json()
        asset = client.post("/api/v1/assets", headers=headers, json={"building_id": building["id"], "name": "Chiller A", "asset_type": "hvac", "criticality": "high"}).json()
        rule = client.post("/api/v1/rules", headers=headers, json={"name": "High temp", "metric": "supply_temp", "operator": ">", "threshold": 10, "severity": "critical"})
        assert rule.status_code == 201
        event = {"event_id": "evt-1", "asset_id": asset["id"], "metric": "supply_temp", "value": 12.5, "unit": "C", "observed_at": "2026-12-10T10:00:00Z"}
        assert client.post("/api/v1/telemetry/ingest", headers=headers, json=event).status_code == 201
        assert client.post("/api/v1/telemetry/ingest", headers=headers, json=event).status_code == 409
        alerts = client.get("/api/v1/alerts", headers=headers).json()
        assert len(alerts) == 1 and alerts[0]["severity"] == "critical"
        assert client.patch(f"/api/v1/alerts/{alerts[0]['id']}", headers=headers, json={"status": "dismissed"}).status_code == 422
        assert client.patch(f"/api/v1/alerts/{alerts[0]['id']}", headers=headers, json={"status": "acknowledged"}).status_code == 200
        assert client.patch(f"/api/v1/alerts/{alerts[0]['id']}", headers=headers, json={"status": "reopened"}).status_code == 409
        order = client.post("/api/v1/work-orders", headers=headers, json={"asset_id": asset["id"], "alert_id": alerts[0]["id"], "title": "Inspect chiller", "priority": "high"})
        assert order.status_code == 201
        assert client.patch(f"/api/v1/work-orders/{order.json()['id']}", headers=headers, json={"status": "completed"}).status_code == 422
        closed = client.patch(f"/api/v1/work-orders/{order.json()['id']}", headers=headers, json={"status": "completed", "completion_summary": "Filter replaced and readings normal"})
        assert closed.status_code == 200
        assert closed.json()["status"] == "completed"
        retired = client.post(f"/api/v1/assets/{asset['id']}/retire", headers=headers)
        assert retired.status_code == 200 and retired.json()["status"] == "retired"
        assert client.get(f"/api/v1/assets/{asset['id']}", headers=headers).status_code == 200
        assert all(row["id"] != asset["id"] for row in client.get("/api/v1/assets", headers=headers).json())


def test_admin_user_role_scope_and_validation():
    headers = auth()
    with TestClient(app) as client:
        building = client.post("/api/v1/buildings", headers=headers, json={"name": "Site", "address": "2 Main", "timezone": "UTC"}).json()
        response = client.post("/api/v1/admin/users", headers=headers, json={"email": "tech@one.test", "full_name": "Tech", "password": "a secure password 2026", "role": "technician", "building_id": building["id"]})
        assert response.status_code == 201
        asset = client.post("/api/v1/assets", headers=headers, json={"building_id": building["id"], "name": "Lift 1", "asset_type": "elevator"}).json()
        updated_asset = client.patch(f"/api/v1/assets/{asset['id']}", headers=headers, json={"building_id": building["id"], "name": "Lift 1A", "asset_type": "elevator", "manufacturer": "ACME", "criticality": "high"})
        assert updated_asset.status_code == 200 and updated_asset.json()["name"] == "Lift 1A"
        order = client.post("/api/v1/work-orders", headers=headers, json={"asset_id": asset["id"], "title": "Inspect lift"}).json()
        assigned = client.post(f"/api/v1/work-orders/{order['id']}/assign", headers=headers, json={"assigned_to": response.json()["id"]})
        assert assigned.status_code == 200
        assert assigned.json()["status"] == "assigned"
        bad = client.post("/api/v1/admin/users", headers=headers, json={"email": "tech2@one.test", "full_name": "Tech", "password": "short", "role": "technician", "building_id": building["id"]})
        assert bad.status_code == 422


def test_building_scope_limits_access():
    headers = auth()
    with TestClient(app) as client:
        site_a = client.post("/api/v1/buildings", headers=headers, json={"name": "Site A", "address": "A", "timezone": "UTC"}).json()
        site_b = client.post("/api/v1/buildings", headers=headers, json={"name": "Site B", "address": "B", "timezone": "UTC"}).json()
        provisioned = client.post("/api/v1/admin/users", headers=headers, json={"email": "site@one.test", "full_name": "Site Manager", "password": "a secure password 2026", "role": "building_admin", "building_id": site_a["id"]})
        assert provisioned.status_code == 201
        login = client.post("/api/v1/auth/login", json={"email": "site@one.test", "password": "a secure password 2026"}).json()
        scoped = {"Authorization": f"Bearer {login['access_token']}", "X-Organization-Id": ORG1_ID}
        sites = client.get("/api/v1/buildings", headers=scoped).json()
        assert [b["id"] for b in sites] == [site_a["id"]]
        assert client.get(f"/api/v1/buildings/{site_b['id']}", headers=scoped).status_code == 404
        denied_asset = client.post("/api/v1/assets", headers=scoped, json={"building_id": site_b["id"], "name": "Out of scope", "asset_type": "hvac"})
        assert denied_asset.status_code == 404
