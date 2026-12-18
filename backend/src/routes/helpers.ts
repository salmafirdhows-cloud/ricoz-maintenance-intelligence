import mongoose, { Types } from "mongoose";
import type { Request } from "express";
import { AppError } from "../errors.js";
import type { MembershipRole } from "../models/index.js";

export function idParam(value: string | undefined, label = "ID"): Types.ObjectId {
  if (!value || !mongoose.isValidObjectId(value)) throw new AppError(400, "INVALID_ID", `${label} is invalid`);
  return new Types.ObjectId(value);
}

export function tenant(req: Request) {
  if (!req.tenant) throw new AppError(400, "ORGANIZATION_CONTEXT_REQUIRED", "Select an organization");
  return req.tenant;
}

export function assertRoles(req: Request, ...roles: Array<MembershipRole | "platform_super_admin">) {
  const context = tenant(req);
  if (!roles.includes(context.role)) throw new AppError(403, "PERMISSION_DENIED", "Insufficient permission");
  return context;
}

export function buildingFilter(req: Request) {
  const context = tenant(req);
  return context.buildingId ? { organizationId: context.organizationId, buildingId: context.buildingId } : { organizationId: context.organizationId };
}

export function publicDocument<T extends { _id: unknown; toObject?: () => Record<string, unknown> }>(doc: T) {
  const raw = typeof doc.toObject === "function" ? doc.toObject() : doc as unknown as Record<string, unknown>;
  const { _id, __v: _version, ...data } = raw;
  return { id: String(_id), ...data };
}

export function asObjectId(value: string) {
  return new Types.ObjectId(value);
}
