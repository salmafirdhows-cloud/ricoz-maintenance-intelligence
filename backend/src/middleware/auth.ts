import type { NextFunction, Request, Response } from "express";
import { jwtVerify } from "jose";
import mongoose from "mongoose";
import { env } from "../config/env.js";
import { Membership, User } from "../models/index.js";
import { AppError } from "../errors.js";

const secret = new TextEncoder().encode(env.AUTH_SECRET);

export async function authenticate(req: Request, _res: Response, next: NextFunction) {
  try {
    const authorization = req.get("authorization");
    if (!authorization?.startsWith("Bearer ")) throw new AppError(401, "AUTH_REQUIRED", "Authentication required");
    const { payload } = await jwtVerify(authorization.slice(7), secret, { algorithms: ["HS256"] });
    if (!payload.sub || !mongoose.isValidObjectId(payload.sub)) throw new AppError(401, "INVALID_SESSION", "Invalid or expired session");
    const user = await User.findById(payload.sub).select("active platformRole").lean();
    if (!user || !user.active) throw new AppError(401, "INVALID_SESSION", "Invalid or expired session");
    req.auth = { userId: user._id, platformRole: user.platformRole };
    next();
  } catch (error) {
    next(error instanceof AppError ? error : new AppError(401, "INVALID_SESSION", "Invalid or expired session"));
  }
}

export async function requireTenant(req: Request, _res: Response, next: NextFunction) {
  try {
    if (!req.auth) throw new AppError(401, "AUTH_REQUIRED", "Authentication required");
    const organizationId = req.get("X-Organization-Id");
    if (!organizationId || !mongoose.isValidObjectId(organizationId)) throw new AppError(400, "ORGANIZATION_CONTEXT_REQUIRED", "Select an organization");
    const membership = await Membership.findOne({ userId: req.auth.userId, organizationId, active: true }).lean();
    if (!membership && req.auth.platformRole !== "platform_super_admin") throw new AppError(403, "TENANT_ACCESS_DENIED", "No access to the selected organization");
    req.tenant = membership
      ? { organizationId: membership.organizationId, role: membership.role, buildingId: membership.buildingId }
      : { organizationId: new mongoose.Types.ObjectId(organizationId), role: "platform_super_admin" };
    next();
  } catch (error) { next(error); }
}

export function allowRoles(...roles: Array<string>) {
  return (req: Request, _res: Response, next: NextFunction) => {
    if (!req.tenant || !roles.includes(req.tenant.role)) return next(new AppError(403, "PERMISSION_DENIED", "Insufficient permission"));
    next();
  };
}

export const orgAdmins = allowRoles("platform_super_admin", "organization_admin");
export const operators = allowRoles("platform_super_admin", "organization_admin", "building_admin", "facility_manager");
