import { Router } from "express";
import mongoose from "mongoose";
import { z } from "zod";
import { inTransaction } from "../config/database.js";
import { assertValid, AppError } from "../errors.js";
import { authenticate } from "../middleware/auth.js";
import { AuditEvent, Membership, Organization, User } from "../models/index.js";

const orgSchema = z.object({
  name: z.string().trim().min(2).max(160),
  slug: z.string().trim().toLowerCase().regex(/^[a-z0-9-]{2,80}$/),
});
const patchOrgSchema = z.object({
  name: z.string().trim().min(2).max(160),
  slug: z.string().trim().toLowerCase().regex(/^[a-z0-9-]{2,80}$/),
});
export const organizationsRouter = Router();
organizationsRouter.use(authenticate);

organizationsRouter.get("/", async (req, res) => {
  if (!req.auth) throw new AppError(401, "AUTH_REQUIRED", "Authentication required");
  if (req.auth.platformRole === "platform_super_admin") {
    const organizations = await Organization.find({ status: { $ne: "archived" } }).sort({ name: 1 }).lean();
    return res.json(organizations.map((o) => ({ id: String(o._id), name: o.name, slug: o.slug, status: o.status })));
  }
  const memberships = await Membership.find({ userId: req.auth.userId, active: true })
    .populate("organizationId", "name slug status")
    .lean();
  return res.json(memberships.map((m) => {
    const org = m.organizationId as unknown as { _id: mongoose.Types.ObjectId; name: string; slug: string; status: string };
    return { id: String(org._id), name: org.name, slug: org.slug, status: org.status, role: m.role, buildingId: m.buildingId ? String(m.buildingId) : undefined };
  }));
});

organizationsRouter.post("/", async (req, res) => {
  if (!req.auth || req.auth.platformRole !== "platform_super_admin") {
    throw new AppError(403, "PERMISSION_DENIED", "Platform administrator permission required");
  }
  const body = assertValid(orgSchema, req.body);
  const user = await User.findById(req.auth.userId).select("active");
  if (!user?.active) throw new AppError(401, "INVALID_SESSION", "Invalid or expired session");
  const result = await inTransaction(async (session) => {
    const organization = new Organization(body);
    await organization.save({ session });
    const membership = new Membership({ organizationId: organization._id, userId: user._id, role: "organization_admin" });
    await membership.save({ session });
    await AuditEvent.create([{
      organizationId: organization._id,
      actorId: user._id,
      action: "organization.created",
      targetType: "organization",
      targetId: String(organization._id),
    }], { session });
    return { organization, membership };
  });
  res.status(201).json({
    organization: { id: String(result.organization._id), name: result.organization.name, slug: result.organization.slug, status: result.organization.status },
    membership: { id: String(result.membership._id), organizationId: String(result.organization._id), organizationName: result.organization.name, role: result.membership.role },
  });
});

organizationsRouter.patch("/:organizationId", async (req, res) => {
  if (!req.auth || !req.auth.platformRole) throw new AppError(403, "PERMISSION_DENIED", "Platform administrator permission required");
  if (!mongoose.isValidObjectId(req.params.organizationId)) throw new AppError(400, "INVALID_ID", "Organization ID is invalid");
  const body = assertValid(patchOrgSchema, req.body);
  const result = await inTransaction(async (session) => {
    const organization = await Organization.findByIdAndUpdate(req.params.organizationId, body, { new: true, runValidators: true, session });
    if (!organization) throw new AppError(404, "NOT_FOUND", "Organization not found");
    await AuditEvent.create([{
      organizationId: organization._id,
      actorId: req.auth!.userId,
      action: "organization.updated",
      targetType: "organization",
      targetId: String(organization._id),
    }], { session });
    return organization;
  });
  res.json({ id: String(result._id), name: result.name, slug: result.slug, status: result.status });
});
