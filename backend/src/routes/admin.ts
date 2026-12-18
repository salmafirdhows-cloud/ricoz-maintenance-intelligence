import { Router } from "express";
import argon2 from "argon2";
import { z } from "zod";
import { inTransaction } from "../config/database.js";
import { assertValid, AppError } from "../errors.js";
import { authenticate, requireTenant } from "../middleware/auth.js";
import { Alert, Asset, AuditEvent, Building, Membership, User, WorkOrder } from "../models/index.js";
import { assertRoles, tenant } from "./helpers.js";

const userSchema = z.object({
  email: z.string().trim().email().max(320),
  fullName: z.string().trim().min(1).max(160),
  password: z.string().min(12).max(200),
  role: z.enum(["organization_admin", "building_admin", "facility_manager", "technician", "read_only_owner"]),
  buildingId: z.string().refine((value) => /^[a-f\d]{24}$/i.test(value), "Building ID is invalid").optional(),
});
export const adminRouter = Router();
adminRouter.use(authenticate, requireTenant);

adminRouter.get("/admin/users", async (req, res) => {
  const context = assertRoles(req, "platform_super_admin", "organization_admin", "building_admin");
  const filter: Record<string, unknown> = { organizationId: context.organizationId, active: true };
  if (context.buildingId) filter.buildingId = context.buildingId;
  const memberships = await Membership.find(filter).populate("userId", "email fullName active").sort({ createdAt: -1 }).limit(500).lean();
  res.json(memberships.flatMap((m) => {
    const user = m.userId as unknown as { _id: { toString(): string }; email: string; fullName: string; active: boolean };
    if (!user?.active) return [];
    return [{ id: user._id.toString(), email: user.email, fullName: user.fullName, active: user.active, role: m.role, buildingId: m.buildingId ? String(m.buildingId) : undefined }];
  }));
});

adminRouter.post("/admin/users", async (req, res) => {
  const context = assertRoles(req, "platform_super_admin", "organization_admin", "building_admin");
  const body = assertValid(userSchema, req.body);
  const email = body.email.toLowerCase();
  if (body.role !== "organization_admin" && !body.buildingId) {
    throw new AppError(422, "BUILDING_SCOPE_REQUIRED", "This role requires an explicit building scope");
  }
  if (context.role === "building_admin") {
    const allowed = ["facility_manager", "technician", "read_only_owner"].includes(body.role);
    if (!allowed || !context.buildingId || body.buildingId !== String(context.buildingId)) {
      throw new AppError(403, "ROLE_GRANT_DENIED", "Building admins can only grant permitted roles within their assigned building");
    }
  }
  if (body.buildingId) {
    if (context.buildingId && body.buildingId !== String(context.buildingId)) throw new AppError(404, "BUILDING_NOT_FOUND", "Building not found");
    const building = await Building.findOne({
      _id: body.buildingId, organizationId: context.organizationId, status: "active",
    }).select("_id").lean();
    if (!building) throw new AppError(404, "BUILDING_NOT_FOUND", "Building not found");
  }
  if (await User.exists({ email })) throw new AppError(409, "EMAIL_IN_USE", "A user with this email already exists");
  const created = await inTransaction(async (session) => {
    const user = new User({ email, fullName: body.fullName, passwordHash: await argon2.hash(body.password, { type: argon2.argon2id }) });
    await user.save({ session });
    const membership = new Membership({
      organizationId: context.organizationId, userId: user._id, role: body.role,
      buildingId: body.buildingId,
    });
    await membership.save({ session });
    await AuditEvent.create([{
      organizationId: context.organizationId, actorId: req.auth!.userId,
      action: "user.created", targetType: "user", targetId: String(user._id),
    }], { session });
    return { user, membership };
  });
  res.status(201).json({
    id: String(created.user._id), email: created.user.email, fullName: created.user.fullName,
    role: created.membership.role, buildingId: created.membership.buildingId ? String(created.membership.buildingId) : undefined,
  });
});

export async function dashboardResponse(req: import("express").Request) {
  const context = tenant(req);
  const scope: Record<string, unknown> = { organizationId: context.organizationId };
  if (context.buildingId) scope.buildingId = context.buildingId;
  const buildingScope = context.buildingId
    ? { organizationId: context.organizationId, _id: context.buildingId }
    : { organizationId: context.organizationId };
  const [buildingCount, assetCount, activeAlertCount, openWorkOrderCount] = await Promise.all([
    Building.countDocuments({ ...buildingScope, status: "active" }),
    Asset.countDocuments({ ...scope, status: "active" }),
    Alert.countDocuments({ ...scope, status: { $in: ["new", "acknowledged", "in_progress", "reopened"] } }),
    WorkOrder.countDocuments({ ...scope, status: { $nin: ["completed", "verified", "cancelled"] } }),
  ]);
  return { buildingCount, assetCount, activeAlertCount, openWorkOrderCount, healthLabel: "Not assessed", dataSource: "MongoDB records" };
}
