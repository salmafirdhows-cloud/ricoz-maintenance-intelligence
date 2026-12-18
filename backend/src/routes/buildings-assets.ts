import { Router } from "express";
import mongoose from "mongoose";
import { z } from "zod";
import { inTransaction } from "../config/database.js";
import { assertValid, AppError } from "../errors.js";
import { authenticate, requireTenant } from "../middleware/auth.js";
import { Asset, AuditEvent, Building } from "../models/index.js";
import { asObjectId, assertRoles, buildingFilter, idParam, publicDocument, tenant } from "./helpers.js";

const buildingBody = z.object({
  name: z.string().trim().min(1).max(160),
  address: z.string().trim().min(1).max(500),
  timezone: z.string().trim().min(1).max(64),
  buildingType: z.string().trim().max(80).optional(),
  floors: z.number().int().min(0).max(1000).optional(),
  operationalContact: z.string().trim().max(160).optional(),
});
const assetBody = z.object({
  buildingId: z.string().refine(mongoose.isValidObjectId, "Building ID is invalid"),
  name: z.string().trim().min(1).max(160),
  assetType: z.enum(["hvac", "elevator"]),
  manufacturer: z.string().trim().max(120).optional(),
  model: z.string().trim().max(120).optional(),
  serialNumber: z.string().trim().max(120).optional(),
  zone: z.string().trim().max(120).optional(),
  installationDate: z.string().date().optional(),
  criticality: z.enum(["low", "medium", "high", "critical"]).default("medium"),
});

export const buildingsAssetsRouter = Router();
buildingsAssetsRouter.use(authenticate, requireTenant);

buildingsAssetsRouter.get("/buildings", async (req, res) => {
  const context = tenant(req);
  const scope = context.buildingId
    ? { organizationId: context.organizationId, _id: context.buildingId }
    : { organizationId: context.organizationId };
  const docs = await Building.find({ ...scope, status: "active" }).sort({ name: 1 }).lean();
  res.json(docs.map((doc) => publicDocument(doc)));
});

buildingsAssetsRouter.post("/buildings", async (req, res) => {
  const context = assertRoles(req, "platform_super_admin", "organization_admin");
  const body = assertValid(buildingBody, req.body);
  const building = await inTransaction(async (session) => {
    const created = new Building({ ...body, organizationId: context.organizationId });
    await created.save({ session });
    await AuditEvent.create([{
      organizationId: context.organizationId, actorId: req.auth!.userId,
      action: "building.created", targetType: "building", targetId: String(created._id),
    }], { session });
    return created;
  });
  res.status(201).json(publicDocument(building));
});

buildingsAssetsRouter.get("/buildings/:id", async (req, res) => {
  const context = tenant(req);
  const id = idParam(req.params.id, "Building ID");
  if (context.buildingId && !context.buildingId.equals(id)) throw new AppError(404, "NOT_FOUND", "Building not found");
  const filter: Record<string, unknown> = { _id: id, organizationId: context.organizationId };
  const building = await Building.findOne(filter).lean();
  if (!building) throw new AppError(404, "NOT_FOUND", "Building not found");
  res.json(publicDocument(building));
});

buildingsAssetsRouter.patch("/buildings/:id", async (req, res) => {
  const context = assertRoles(req, "platform_super_admin", "organization_admin", "building_admin");
  const id = idParam(req.params.id, "Building ID");
  if (context.buildingId && !context.buildingId.equals(id)) throw new AppError(404, "NOT_FOUND", "Building not found");
  const body = assertValid(buildingBody.partial().refine((value) => Object.keys(value).length > 0), req.body);
  const building = await inTransaction(async (session) => {
    const filter: Record<string, unknown> = { _id: id, organizationId: context.organizationId, status: "active" };
    const changed = await Building.findOneAndUpdate(filter, body, { new: true, runValidators: true, session });
    if (!changed) throw new AppError(404, "NOT_FOUND", "Building not found");
    await AuditEvent.create([{
      organizationId: context.organizationId, actorId: req.auth!.userId,
      action: "building.updated", targetType: "building", targetId: String(changed._id),
    }], { session });
    return changed;
  });
  res.json(publicDocument(building));
});

buildingsAssetsRouter.post("/buildings/:id/archive", async (req, res) => {
  const context = assertRoles(req, "platform_super_admin", "organization_admin", "building_admin");
  const id = idParam(req.params.id, "Building ID");
  if (context.buildingId && !context.buildingId.equals(id)) throw new AppError(404, "NOT_FOUND", "Building not found");
  const building = await inTransaction(async (session) => {
    const filter: Record<string, unknown> = { _id: id, organizationId: context.organizationId, status: "active" };
    const changed = await Building.findOneAndUpdate(filter, { status: "archived", archivedAt: new Date() }, { new: true, session });
    if (!changed) throw new AppError(404, "NOT_FOUND", "Building not found");
    await AuditEvent.create([{
      organizationId: context.organizationId, actorId: req.auth!.userId,
      action: "building.archived", targetType: "building", targetId: String(changed._id),
    }], { session });
    return changed;
  });
  res.json(publicDocument(building));
});

buildingsAssetsRouter.get("/assets", async (req, res) => {
  const context = tenant(req);
  const filter: Record<string, unknown> = { ...buildingFilter(req), status: "active" };
  const docs = await Asset.find(filter).sort({ name: 1 }).limit(500).lean();
  res.json(docs.map((doc) => publicDocument(doc)));
});

buildingsAssetsRouter.post("/assets", async (req, res) => {
  const context = assertRoles(req, "platform_super_admin", "organization_admin", "building_admin", "facility_manager");
  const body = assertValid(assetBody, req.body);
  const buildingId = asObjectId(body.buildingId);
  if (context.buildingId && !context.buildingId.equals(buildingId)) throw new AppError(404, "BUILDING_NOT_FOUND", "Building not found");
  const buildingFilterQuery: Record<string, unknown> = { _id: buildingId, organizationId: context.organizationId, status: "active" };
  const building = await Building.findOne(buildingFilterQuery).lean();
  if (!building) throw new AppError(404, "BUILDING_NOT_FOUND", "Building not found");
  const asset = await inTransaction(async (session) => {
    const created = new Asset({ ...body, organizationId: context.organizationId, buildingId, installationDate: body.installationDate ? new Date(body.installationDate) : undefined });
    await created.save({ session });
    await AuditEvent.create([{
      organizationId: context.organizationId, actorId: req.auth!.userId,
      action: "asset.created", targetType: "asset", targetId: String(created._id),
    }], { session });
    return created;
  });
  res.status(201).json(publicDocument(asset));
});

buildingsAssetsRouter.get("/assets/:id", async (req, res) => {
  const context = tenant(req);
  const id = idParam(req.params.id, "Asset ID");
  const filter: Record<string, unknown> = { _id: id, organizationId: context.organizationId };
  if (context.buildingId) filter.buildingId = context.buildingId;
  const asset = await Asset.findOne(filter).lean();
  if (!asset) throw new AppError(404, "NOT_FOUND", "Asset not found");
  res.json(publicDocument(asset));
});

buildingsAssetsRouter.patch("/assets/:id", async (req, res) => {
  const context = assertRoles(req, "platform_super_admin", "organization_admin", "building_admin", "facility_manager");
  const id = idParam(req.params.id, "Asset ID");
  const body = assertValid(assetBody.partial().refine((value) => Object.keys(value).length > 0), req.body);
  const current = await Asset.findOne({ _id: id, organizationId: context.organizationId, status: "active", ...(context.buildingId ? { buildingId: context.buildingId } : {}) }).lean();
  if (!current) throw new AppError(404, "NOT_FOUND", "Asset not found");
  if (body.buildingId) {
    const buildingId = asObjectId(body.buildingId);
    if (context.buildingId && !context.buildingId.equals(buildingId)) throw new AppError(404, "BUILDING_NOT_FOUND", "Building not found");
    const building = await Building.findOne({ _id: buildingId, organizationId: context.organizationId, status: "active" }).lean();
    if (!building) throw new AppError(404, "BUILDING_NOT_FOUND", "Building not found");
  }
  const patch: Record<string, unknown> = { ...body };
  if (body.buildingId) patch.buildingId = asObjectId(body.buildingId);
  if (body.installationDate) patch.installationDate = new Date(body.installationDate);
  const asset = await inTransaction(async (session) => {
    const changed = await Asset.findOneAndUpdate({ _id: id, organizationId: context.organizationId, status: "active", ...(context.buildingId ? { buildingId: context.buildingId } : {}) }, patch, { new: true, runValidators: true, session });
    if (!changed) throw new AppError(404, "NOT_FOUND", "Asset not found");
    await AuditEvent.create([{
      organizationId: context.organizationId, actorId: req.auth!.userId,
      action: "asset.updated", targetType: "asset", targetId: String(changed._id),
    }], { session });
    return changed;
  });
  res.json(publicDocument(asset));
});

buildingsAssetsRouter.post("/assets/:id/retire", async (req, res) => {
  const context = assertRoles(req, "platform_super_admin", "organization_admin", "building_admin");
  const id = idParam(req.params.id, "Asset ID");
  const asset = await inTransaction(async (session) => {
    const changed = await Asset.findOneAndUpdate({ _id: id, organizationId: context.organizationId, status: "active", ...(context.buildingId ? { buildingId: context.buildingId } : {}) }, { status: "retired", retiredAt: new Date() }, { new: true, session });
    if (!changed) throw new AppError(404, "NOT_FOUND", "Asset not found");
    await AuditEvent.create([{
      organizationId: context.organizationId, actorId: req.auth!.userId,
      action: "asset.retired", targetType: "asset", targetId: String(changed._id),
    }], { session });
    return changed;
  });
  res.json(publicDocument(asset));
});
