import { Router } from "express";
import mongoose from "mongoose";
import { z } from "zod";
import { inTransaction } from "../config/database.js";
import { assertValid, AppError } from "../errors.js";
import { authenticate, requireTenant } from "../middleware/auth.js";
import { Alert, AuditEvent, Asset, Membership, User, WorkOrder } from "../models/index.js";
import { assertRoles, buildingFilter, idParam, tenant } from "./helpers.js";

const createSchema = z.object({
  assetId: z.string().refine(mongoose.isValidObjectId),
  alertId: z.string().refine(mongoose.isValidObjectId).optional(),
  title: z.string().trim().min(1).max(200),
  description: z.string().max(5000).default(""),
  priority: z.enum(["low", "normal", "high", "critical"]).default("normal"),
  assignedTo: z.string().refine(mongoose.isValidObjectId).optional(),
  dueAt: z.string().datetime({ offset: true }).optional(),
});
const updateSchema = z.object({
  status: z.enum(["open", "assigned", "accepted", "in_progress", "on_hold", "completed", "verified", "cancelled"]),
  completionSummary: z.string().trim().max(5000).optional(),
});
const assignSchema = z.object({ assignedTo: z.string().refine(mongoose.isValidObjectId) });

export const workOrdersRouter = Router();
workOrdersRouter.use(authenticate, requireTenant);

workOrdersRouter.get("/work-orders/assignees", async (req, res) => {
  const context = assertRoles(req, "platform_super_admin", "organization_admin", "building_admin", "facility_manager");
  const query: Record<string, unknown> = { organizationId: context.organizationId, role: "technician", active: true };
  if (context.buildingId) query.$or = [{ buildingId: context.buildingId }, { buildingId: { $exists: false } }];
  const memberships = await Membership.find(query).populate("userId", "fullName email active").lean();
  res.json(memberships.flatMap((item) => {
    const user = item.userId as unknown as { _id: mongoose.Types.ObjectId; fullName: string; email: string; active: boolean };
    if (!user?.active) return [];
    return [{ id: String(user._id), fullName: user.fullName, email: user.email, buildingId: item.buildingId ? String(item.buildingId) : undefined }];
  }));
});

workOrdersRouter.get("/work-orders", async (req, res) => {
  const context = tenant(req);
  const filter: Record<string, unknown> = buildingFilter(req);
  if (context.role === "technician") filter.assignedTo = req.auth!.userId;
  const records = await WorkOrder.find(filter).sort({ createdAt: -1 }).limit(500).lean();
  res.json(records.map((record) => ({
    id: String(record._id),
    ...record,
    _id: undefined,
    assetId: String(record.assetId),
    buildingId: String(record.buildingId),
    alertId: record.alertId ? String(record.alertId) : undefined,
    assignedTo: record.assignedTo ? String(record.assignedTo) : undefined,
    createdBy: String(record.createdBy),
  })));
});

workOrdersRouter.post("/work-orders", async (req, res) => {
  const context = assertRoles(req, "platform_super_admin", "organization_admin", "building_admin", "facility_manager");
  const body = assertValid(createSchema, req.body);
  const asset = await Asset.findOne({
    _id: body.assetId, organizationId: context.organizationId, status: "active",
    ...(context.buildingId ? { buildingId: context.buildingId } : {}),
  }).lean();
  if (!asset) throw new AppError(404, "ASSET_NOT_FOUND", "Asset not found");
  if (body.alertId) {
    const alert = await Alert.findOne({ _id: body.alertId, organizationId: context.organizationId, assetId: asset._id }).select("_id").lean();
    if (!alert) throw new AppError(404, "ALERT_NOT_FOUND", "Alert not found for this asset");
  }
  if (body.assignedTo) await validateTechnician(body.assignedTo, String(context.organizationId), String(asset.buildingId));
  const order = await inTransaction(async (session) => {
    const created = new WorkOrder({
      organizationId: context.organizationId, buildingId: asset.buildingId, assetId: asset._id,
      alertId: body.alertId, title: body.title, description: body.description, priority: body.priority,
      assignedTo: body.assignedTo, createdBy: req.auth!.userId, status: body.assignedTo ? "assigned" : "open",
      dueAt: body.dueAt ? new Date(body.dueAt) : undefined,
    });
    await created.save({ session });
    await AuditEvent.create([{
      organizationId: context.organizationId, actorId: req.auth!.userId,
      action: "work_order.created", targetType: "work_order", targetId: String(created._id),
    }], { session });
    return created;
  });
  res.status(201).json(toWorkOrder(order));
});

workOrdersRouter.post("/work-orders/:id/assign", async (req, res) => {
  const context = assertRoles(req, "platform_super_admin", "organization_admin", "building_admin", "facility_manager");
  const id = idParam(req.params.id, "Work order ID");
  const body = assertValid(assignSchema, req.body);
  const order = await inTransaction(async (session) => {
    const item = await WorkOrder.findOne({ _id: id, ...buildingFilter(req) }).session(session);
    if (!item) throw new AppError(404, "NOT_FOUND", "Work order not found");
    await validateTechnician(body.assignedTo, String(context.organizationId), String(item.buildingId), session);
    const previous = item.assignedTo;
    item.assignedTo = new mongoose.Types.ObjectId(body.assignedTo);
    if (item.status === "open") item.status = "assigned";
    await item.save({ session });
    await AuditEvent.create([{
      organizationId: context.organizationId, actorId: req.auth!.userId,
      action: "work_order.assigned", targetType: "work_order", targetId: String(item._id),
    }], { session });
    if (previous && String(previous) === body.assignedTo) return item;
    return item;
  });
  res.json(toWorkOrder(order));
});

workOrdersRouter.patch("/work-orders/:id", async (req, res) => {
  const context = tenant(req);
  const id = idParam(req.params.id, "Work order ID");
  const body = assertValid(updateSchema, req.body);
  const order = await inTransaction(async (session) => {
    const filter: Record<string, unknown> = { _id: id, ...buildingFilter(req) };
    if (context.role === "technician") filter.assignedTo = req.auth!.userId;
    const item = await WorkOrder.findOne(filter).session(session);
    if (!item) throw new AppError(404, "NOT_FOUND", "Work order not found");
    const technicianAllowed = ["accepted", "in_progress", "on_hold", "completed"].includes(body.status);
    if (!["platform_super_admin", "organization_admin", "building_admin", "facility_manager"].includes(context.role) && !(context.role === "technician" && technicianAllowed)) {
      throw new AppError(403, "PERMISSION_DENIED", "Insufficient permission");
    }
    if (["completed", "verified"].includes(body.status) && !(body.completionSummary ?? item.completionSummary ?? "").trim()) {
      throw new AppError(422, "COMPLETION_SUMMARY_REQUIRED", "Completion summary is required");
    }
    const previous = item.status;
    item.status = body.status;
    if (body.completionSummary !== undefined) item.completionSummary = body.completionSummary;
    await item.save({ session });
    await AuditEvent.create([{
      organizationId: context.organizationId, actorId: req.auth!.userId,
      action: `work_order.${body.status}`, targetType: "work_order", targetId: String(item._id),
    }], { session });
    if (previous === item.status && body.completionSummary === undefined) return item;
    return item;
  });
  res.json(toWorkOrder(order));
});

async function validateTechnician(userId: string, organizationId: string, buildingId: string, session?: mongoose.ClientSession) {
  const query = Membership.findOne({
    userId, organizationId, role: "technician", active: true,
    $or: [{ buildingId }, { buildingId: { $exists: false } }],
  }).session(session ?? null);
  const membership = await query.lean();
  if (!membership) throw new AppError(422, "INVALID_ASSIGNEE", "Assignee must be an active technician scoped to this building");
  const user = await User.findOne({ _id: userId, active: true }).select("_id").session(session ?? null).lean();
  if (!user) throw new AppError(422, "INVALID_ASSIGNEE", "Assignee account is inactive");
}

function toWorkOrder(record: InstanceType<typeof WorkOrder>) {
  const raw = record.toObject();
  return {
    id: String(raw._id),
    assetId: String(raw.assetId),
    buildingId: String(raw.buildingId),
    alertId: raw.alertId ? String(raw.alertId) : undefined,
    title: raw.title,
    description: raw.description,
    priority: raw.priority,
    status: raw.status,
    assignedTo: raw.assignedTo ? String(raw.assignedTo) : undefined,
    createdBy: String(raw.createdBy),
    completionSummary: raw.completionSummary,
    dueAt: raw.dueAt,
    createdAt: raw.createdAt,
  };
}
