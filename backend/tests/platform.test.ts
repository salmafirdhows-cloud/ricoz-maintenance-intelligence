import argon2 from "argon2";
import mongoose from "mongoose";
import { MongoMemoryReplSet } from "mongodb-memory-server";
import request from "supertest";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

let replicaSet: MongoMemoryReplSet;
let app: (typeof import("../src/app.js"))["app"];
let connectDatabase: (typeof import("../src/config/database.js"))["connectDatabase"];
let authHeader = "";
let organizationId = "";

describe("Ricoz Express/Mongoose MVP vertical slice", () => {
  beforeAll(async () => {
    process.env.MONGOMS_START_TIMEOUT = "60000";
    process.env.MONGOMS_VERSION = "7.0.14";
    replicaSet = await MongoMemoryReplSet.create({
      instanceOpts: [{ launchTimeout: 60_000 }],
      replSet: { count: 1, storageEngine: "wiredTiger" },
    });
    process.env.NODE_ENV = "test";
    process.env.PORT = "4000";
    process.env.MONGODB_URI = replicaSet.getUri("ricoz_test");
    process.env.AUTH_SECRET = "test-secret-that-is-at-least-thirty-two-characters-long";
    process.env.ACCESS_TOKEN_MINUTES = "30";
    process.env.WEB_ORIGIN = "http://127.0.0.1:3000";
    process.env.BOOTSTRAP_ADMIN_EMAIL = "platform@example.test";
    process.env.BOOTSTRAP_ADMIN_PASSWORD = "a sufficiently long test password";
    ({ app } = await import("../src/app.js"));
    ({ connectDatabase } = await import("../src/config/database.js"));
    await connectDatabase();
    const { User } = await import("../src/models/index.js");
    await User.create({
      email: "platform@example.test",
      fullName: "Platform Admin",
      passwordHash: await argon2.hash("a sufficiently long test password", { type: argon2.argon2id }),
      platformRole: "platform_super_admin",
    });
  }, 120_000);

  beforeEach(async () => {
    for (const collection of Object.values(mongoose.connection.collections)) await collection.deleteMany({});
    const { User } = await import("../src/models/index.js");
    await User.create({
      email: "platform@example.test",
      fullName: "Platform Admin",
      passwordHash: await argon2.hash("a sufficiently long test password", { type: argon2.argon2id }),
      platformRole: "platform_super_admin",
    });
    const login = await request(app).post("/api/v1/auth/login").send({ email: "platform@example.test", password: "a sufficiently long test password" });
    expect(login.status).toBe(200);
    authHeader = `Bearer ${login.body.accessToken}`;
    const org = await request(app).post("/api/v1/organizations").set("Authorization", authHeader).send({ name: "Ricoz Pilot", slug: "ricoz-pilot" });
    expect(org.status).toBe(201);
    organizationId = org.body.organization.id;
  });

  afterAll(async () => {
    await mongoose.disconnect();
    await replicaSet?.stop();
  });

  it("connects to a replica set and reports transaction capability", async () => {
    const ready = await request(app).get("/api/v1/health/ready");
    expect(ready.status).toBe(200);
    expect(ready.body.transactionsSupported).toBe(true);
  });

  it("persists scoped buildings/assets, ingests telemetry, triggers rules, and manages alerts/work orders", async () => {
    const scoped = { Authorization: authHeader, "X-Organization-Id": organizationId };
    const building = await request(app).post("/api/v1/buildings").set(scoped).send({
      name: "Plant A", address: "1 Main Street", timezone: "Asia/Kolkata",
    });
    expect(building.status).toBe(201);
    const asset = await request(app).post("/api/v1/assets").set(scoped).send({
      buildingId: building.body.id, name: "Chiller 1", assetType: "hvac", criticality: "high",
    });
    expect(asset.status).toBe(201);
    const rule = await request(app).post("/api/v1/rules").set(scoped).send({
      name: "High supply temperature", metric: "supply_temp", operator: ">", threshold: 10, severity: "critical",
    });
    expect(rule.status).toBe(201);
    const reading = {
      eventId: "event-0001", assetId: asset.body.id, metric: "supply_temp", value: 12.5,
      unit: "C", observedAt: new Date().toISOString(), source: "simulator",
    };
    const ingested = await request(app).post("/api/v1/telemetry/ingest").set(scoped).send(reading);
    expect(ingested.status).toBe(201);
    expect((await request(app).post("/api/v1/telemetry/ingest").set(scoped).send(reading)).status).toBe(409);
    const alerts = await request(app).get("/api/v1/alerts").set(scoped);
    expect(alerts.status).toBe(200);
    expect(alerts.body).toHaveLength(1);
    expect(alerts.body[0].reason).toContain("observed 12.5 C");
    const ack = await request(app).patch(`/api/v1/alerts/${alerts.body[0].id}`).set(scoped).send({ status: "acknowledged" });
    expect(ack.status).toBe(200);
    const order = await request(app).post("/api/v1/work-orders").set(scoped).send({
      assetId: asset.body.id, alertId: alerts.body[0].id, title: "Inspect chiller", priority: "high",
    });
    expect(order.status).toBe(201);
    expect((await request(app).patch(`/api/v1/work-orders/${order.body.id}`).set(scoped).send({ status: "completed" })).status).toBe(422);
    const completed = await request(app).patch(`/api/v1/work-orders/${order.body.id}`).set(scoped).send({
      status: "completed", completionSummary: "Filter changed; readings returned to range.",
    });
    expect(completed.status).toBe(200);
    expect(completed.body.completionSummary).toContain("Filter changed");
    const dashboard = await request(app).get("/api/v1/dashboard").set(scoped);
    expect(dashboard.status).toBe(200);
    expect(dashboard.body).toMatchObject({ buildingCount: 1, assetCount: 1, activeAlertCount: 1, openWorkOrderCount: 0 });

    await mongoose.disconnect();
    await connectDatabase();
    const persisted = await request(app).get(`/api/v1/assets/${asset.body.id}/telemetry`).set(scoped);
    expect(persisted.status).toBe(200);
    expect(persisted.body).toHaveLength(1);
    expect(persisted.body[0].value).toBe(12.5);
  });

  it("stores public onboarding requests without creating organizations and restricts request review to platform admins", async () => {
    const { Organization, OnboardingRequest, User, Membership } = await import("../src/models/index.js");
    const beforeCount = await Organization.countDocuments();
    const submitted = await request(app).post("/api/v1/onboarding-requests").send({
      contactName: "Morgan Lee",
      email: "MORGAN@EXAMPLE.COM",
      organizationName: "Northwind Facilities",
      buildingCount: 4,
      equipmentTypes: ["hvac", "elevator"],
      message: "Please coordinate a portfolio walkthrough.",
    });
    expect(submitted.status).toBe(201);
    expect(submitted.body).toMatchObject({ status: "pending" });
    expect(await Organization.countDocuments()).toBe(beforeCount);
    expect((await OnboardingRequest.findById(submitted.body.id).lean())?.email).toBe("morgan@example.com");
    const invalid = await request(app).post("/api/v1/onboarding-requests").send({
      contactName: "Morgan Lee", email: "not-an-email", organizationName: "Northwind Facilities", equipmentTypes: [],
    });
    expect(invalid.status).toBe(422);

    const queue = await request(app).get("/api/v1/admin/onboarding-requests?status=pending").set("Authorization", authHeader);
    expect(queue.status).toBe(200);
    expect(queue.body).toHaveLength(1);
    expect(queue.body[0].id).toBe(submitted.body.id);

    const reviewed = await request(app).patch(`/api/v1/admin/onboarding-requests/${submitted.body.id}`)
      .set("Authorization", authHeader).send({ status: "approved" });
    expect(reviewed.status).toBe(200);
    expect(reviewed.body).toMatchObject({ id: submitted.body.id, status: "approved" });

    const regularUser = await User.create({
      email: "org-admin@example.test",
      fullName: "Organization Admin",
      passwordHash: await argon2.hash("a user password long enough", { type: argon2.argon2id }),
    });
    await Membership.create({ organizationId, userId: regularUser._id, role: "organization_admin" });
    const login = await request(app).post("/api/v1/auth/login").send({ email: regularUser.email, password: "a user password long enough" });
    const denied = await request(app).get("/api/v1/admin/onboarding-requests")
      .set("Authorization", `Bearer ${login.body.accessToken}`);
    expect(denied.status).toBe(403);
  });

  it("denies anonymous users and prevents tenant/building scope bypass", async () => {
    const secondOrg = await request(app).post("/api/v1/organizations").set("Authorization", authHeader).send({ name: "Other Tenant", slug: "other-tenant" });
    expect(secondOrg.status).toBe(201);
    const scoped = { Authorization: authHeader, "X-Organization-Id": organizationId };
    const building = await request(app).post("/api/v1/buildings").set(scoped).send({ name: "Site One", address: "A", timezone: "UTC" });
    const otherBuilding = await request(app).post("/api/v1/buildings").set(scoped).send({ name: "Site Two", address: "B", timezone: "UTC" });
    expect(building.status).toBe(201);
    expect(otherBuilding.status).toBe(201);
    expect(otherBuilding.body.id).not.toBe(building.body.id);
    const { User, Membership } = await import("../src/models/index.js");
    const password = await argon2.hash("a user password long enough", { type: argon2.argon2id });
    const user = await User.create({ email: "site-read@example.test", fullName: "Site Reader", passwordHash: password });
    await Membership.create({ organizationId, userId: user._id, role: "read_only_owner", buildingId: building.body.id });
    const siteMembership = await Membership.findOne({ userId: user._id, organizationId }).lean();
    expect(String(siteMembership?.buildingId)).toBe(building.body.id);
    const login = await request(app).post("/api/v1/auth/login").send({ email: "site-read@example.test", password: "a user password long enough" });
    const readerHeaders = { Authorization: `Bearer ${login.body.accessToken}`, "X-Organization-Id": organizationId };
    expect((await request(app).get("/api/v1/buildings").set(readerHeaders)).body).toHaveLength(1);
    expect((await request(app).post("/api/v1/assets").set(readerHeaders).send({ buildingId: building.body.id, name: "Denied", assetType: "hvac" })).status).toBe(403);
    const hiddenBuilding = await request(app).get(`/api/v1/buildings/${otherBuilding.body.id}`).set(readerHeaders);
    expect(hiddenBuilding.status).toBe(404);
    await Membership.updateOne({ userId: user._id, organizationId }, { role: "building_admin" });
    expect((await request(app).patch(`/api/v1/buildings/${otherBuilding.body.id}`).set(readerHeaders).send({ name: "Cross-site edit" })).status).toBe(404);
    await Membership.updateOne({ userId: user._id, organizationId }, { role: "facility_manager" });
    expect((await request(app).post("/api/v1/assets").set(readerHeaders).send({ buildingId: otherBuilding.body.id, name: "Cross-site asset", assetType: "elevator" })).status).toBe(404);
    expect((await request(app).get("/api/v1/buildings").set({ Authorization: readerHeaders.Authorization, "X-Organization-Id": secondOrg.body.organization.id })).status).toBe(403);
    expect((await request(app).get("/api/v1/assets").set(readerHeaders)).status).toBe(200);
    expect((await request(app).get("/api/v1/buildings")).status).toBe(401);
  });

});
