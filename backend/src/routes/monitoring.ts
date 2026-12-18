import { Router } from "express";
import mongoose from "mongoose";
import { z } from "zod";
import { inTransaction } from "../config/database.js";
import { assertValid, AppError } from "../errors.js";
import { authenticate, requireTenant } from "../middleware/auth.js";
import { Alert, AlertTransition, Asset, AuditEvent, Rule, TelemetryReading } from "../models/index.js";
import { assertRoles, asObjectId, buildingFilter, idParam, publicDocument, tenant } from "./helpers.js";

const ruleSchema = z.object({
  name: z.string().trim().min(1).max(160),
  metric: z.string().trim().toLowerCase().min(1).max(100),
  operator: z.enum([">", ">=", "<", "<="]),
  threshold: z.number().finite().min(-1e12).max(1e12),
  severity: z.enum(["low", "medium", "high", "critical"]),
});
const telemetrySchema = z.object({
  eventId: z.string().trim().min(1).max(120),
  assetId: z.string().refine(mongoose.isValidObjectId, "Asset ID is invalid"),
  metric: z.string().trim().toLowerCase().min(1).max(100),
  value: z.number().finite().min(-1e15).max(1e15),
  unit: z.string().trim().min(1).max(40),
  observedAt: z.string().datetime({ offset: true }),
  source: z.enum(["simulator", "integration"]).default("simulator"),
});
const transitionSchema = z.object({
  status: z.enum(["acknowledged", "in_progress", "resolved", "dismissed", "reopened"]),
  reason: z.string().trim().max(500).optional(),
});

function ruleMatches(value: number, operator: string, threshold: number) {
  switch (operator) {
    case ">": return value > threshold;
    case ">=": return value >= threshold;
    case "<": return value < threshold;
    case "<=": return value <= threshold;
    default: return false;
  }
}

export const monitoringRouter = Router();
monitoringRouter.use(authenticate, requireTenant);

monitoringRouter.post("/rules", async (req, res) => {
  const context = assertRoles(req, "platform_super_admin", "organization_admin", "building_admin", "facility_manager");
  const body = assertValid(ruleSchema, req.body);
  const rule = await inTransaction(async (session) => {
    const created = new Rule({ ...body, organizationId: context.organizationId });
    await created.save({ session });
    await AuditEvent.create([{
      organizationId: context.organizationId, actorId: req.auth!.userId,
      action: "rule.created", targetType: "rule", targetId: String(created._id),
    }], { session });
    return created;
  });
  res.status(201).json(publicDocument(rule));
});

monitoringRouter.post("/telemetry/ingest", async (req, res) => {
  const context = assertRoles(req, "platform_super_admin", "organization_admin", "building_admin", "facility_manager", "integration_service_account");
  const body = assertValid(telemetrySchema, req.body);
  const observedAt = new Date(body.observedAt);
  if (observedAt.getTime() > Date.now() + 5 * 60_000) throw new AppError(422, "FUTURE_TIMESTAMP", "observedAt is too far in the future");
  const asset = await Asset.findOne({
    _id: body.assetId, organizationId: context.organizationId, status: "active",
    ...(context.buildingId ? { buildingId: context.buildingId } : {}),
  }).lean();
  if (!asset) throw new AppError(404, "ASSET_NOT_FOUND", "Asset not found");
  if (await TelemetryReading.exists({ organizationId: context.organizationId, eventId: body.eventId })) {
    throw new AppError(409, "DUPLICATE_EVENT", "Telemetry event has already been received");
  }

  let reading;
  try {
    reading = await inTransaction(async (session) => {
      const created = new TelemetryReading({
        organizationId: context.organizationId,
        buildingId: asset.buildingId,
        assetId: asset._id,
        eventId: body.eventId,
        source: body.source,
        metric: body.metric,
        value: body.value,
        unit: body.unit,
        observedAt,
        receivedAt: new Date(),
        quality: "valid",
      });
      await created.save({ session });
      const rules = await Rule.find({ organizationId: context.organizationId, metric: body.metric, enabled: true }).session(session).lean();
      for (const rule of rules) {
        if (!ruleMatches(body.value, rule.operator, rule.threshold)) continue;
        const active = await Alert.exists({
          organizationId: context.organizationId,
          assetId: asset._id,
          ruleId: rule._id,
          status: { $in: ["new", "acknowledged", "in_progress", "reopened"] },
        }).session(session);
        if (active) continue;
        await Alert.create([{
          organizationId: context.organizationId,
          buildingId: asset.buildingId,
          assetId: asset._id,
          ruleId: rule._id,
          ruleVersion: rule.version,
          metric: body.metric,
          observedValue: body.value,
          threshold: rule.threshold,
          unit: body.unit,
          severity: rule.severity,
          reason: `${body.metric} ${rule.operator} ${rule.threshold}; observed ${body.value} ${body.unit}`,
        }], { session });
      }
      await AuditEvent.create([{
        organizationId: context.organizationId, actorId: req.auth!.userId,
        action: "telemetry.ingested", targetType: "telemetry", targetId: String(created._id),
      }], { session });
      return created;
    });
  } catch (error) {
    if ((error as { code?: number }).code === 11000) throw new AppError(409, "DUPLICATE_EVENT", "Telemetry event has already been received");
    throw error;
  }
  res.status(201).json(publicDocument(reading));
});

monitoringRouter.get("/assets/:id/telemetry", async (req, res) => {
  const context = tenant(req);
  const assetId = idParam(req.params.id, "Asset ID");
  const asset = await Asset.findOne({ _id: assetId, organizationId: context.organizationId, ...(context.buildingId ? { buildingId: context.buildingId } : {}) }).select("_id").lean();
  if (!asset) throw new AppError(404, "NOT_FOUND", "Asset not found");
  const limit = Math.max(1, Math.min(500, Number.parseInt(String(req.query.limit ?? "100"), 10) || 100));
  const records = await TelemetryReading.find({ organizationId: context.organizationId, assetId }).sort({ observedAt: -1 }).limit(limit).lean();
  res.json(records.map((record) => publicDocument(record)));
});

monitoringRouter.get("/alerts", async (req, res) => {
  const context = tenant(req);
  const filter = { ...buildingFilter(req) };
  const records = await Alert.find(filter).sort({ createdAt: -1 }).limit(500).lean();
  res.json(records.map((record) => publicDocument(record)));
});

monitoringRouter.patch("/alerts/:id", async (req, res) => {
  const context = assertRoles(req, "platform_super_admin", "organization_admin", "building_admin", "facility_manager");
  const alertId = idParam(req.params.id, "Alert ID");
  const body = assertValid(transitionSchema, req.body);
  if (body.status === "dismissed" && !body.reason) throw new AppError(422, "DISMISSAL_REASON_REQUIRED", "Dismissal requires a reason");
  const allowed: Record<string, string[]> = {
    new: ["acknowledged", "dismissed"],
    acknowledged: ["in_progress", "resolved", "dismissed"],
    in_progress: ["resolved", "dismissed"],
    resolved: ["reopened"],
    dismissed: ["reopened"],
    reopened: ["acknowledged", "in_progress", "resolved", "dismissed"],
  };
  const result = await inTransaction(async (session) => {
    const filter = { _id: alertId, ...buildingFilter(req) };
    const alert = await Alert.findOne(filter).session(session);
    if (!alert) throw new AppError(404, "NOT_FOUND", "Alert not found");
    if (!allowed[alert.status]?.includes(body.status)) throw new AppError(409, "INVALID_TRANSITION", `Cannot transition alert from ${alert.status} to ${body.status}`);
    const previous = alert.status;
    alert.status = body.status;
    await alert.save({ session });
    await AlertTransition.create([{
      organizationId: context.organizationId, alertId: alert._id, actorId: req.auth!.userId,
      fromStatus: previous, toStatus: body.status, reason: body.reason,
    }], { session });
    await AuditEvent.create([{
      organizationId: context.organizationId, actorId: req.auth!.userId,
      action: `alert.${body.status}`, targetType: "alert", targetId: String(alert._id),
    }], { session });
    return alert;
  });
  res.json(publicDocument(result));
});
