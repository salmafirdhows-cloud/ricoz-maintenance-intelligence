import { Router } from "express";
import { rateLimit } from "express-rate-limit";
import mongoose from "mongoose";
import { z } from "zod";
import { assertValid, AppError } from "../errors.js";
import { authenticate } from "../middleware/auth.js";
import { OnboardingRequest } from "../models/index.js";

const requestSchema = z.object({
  contactName: z.string().trim().min(2).max(160),
  email: z.string().trim().email().max(320).transform((value) => value.toLowerCase()),
  organizationName: z.string().trim().min(2).max(160),
  buildingCount: z.number().int().min(1).max(10000).optional(),
  equipmentTypes: z.array(z.enum(["hvac", "elevator"])).min(1).max(2)
    .refine((values) => new Set(values).size === values.length, "Equipment types must be unique"),
  message: z.string().trim().max(1200).optional().default(""),
}).strict();

const reviewSchema = z.object({ status: z.enum(["approved", "declined"]) }).strict();
const requestLimit = rateLimit({ windowMs: 15 * 60 * 1000, limit: 5, standardHeaders: "draft-8", legacyHeaders: false });

export const publicOnboardingRouter = Router();
publicOnboardingRouter.post("/", requestLimit, async (req, res) => {
  const body = assertValid(requestSchema, req.body);
  const created = await OnboardingRequest.create(body);
  res.status(201).json({
    id: String(created._id),
    status: created.status,
    message: "Your request is in the Ricoz onboarding queue. The team will review it and coordinate account setup.",
  });
});

export const platformOnboardingRouter = Router();
platformOnboardingRouter.use(authenticate);

platformOnboardingRouter.get("/", async (req, res) => {
  if (req.auth?.platformRole !== "platform_super_admin") {
    throw new AppError(403, "PERMISSION_DENIED", "Platform administrator permission required");
  }
  const statusValue = req.query.status;
  const status = typeof statusValue === "string" ? statusValue : undefined;
  if (status && !["pending", "approved", "declined"].includes(status)) {
    throw new AppError(400, "INVALID_STATUS", "Status filter is invalid");
  }
  const docs = await OnboardingRequest.find(status ? { status } : {})
    .sort({ createdAt: -1 }).limit(200).lean();
  res.json(docs.map((doc) => ({ ...doc, id: String(doc._id), _id: undefined })));
});

platformOnboardingRouter.patch("/:id", async (req, res) => {
  if (req.auth?.platformRole !== "platform_super_admin") {
    throw new AppError(403, "PERMISSION_DENIED", "Platform administrator permission required");
  }
  if (!mongoose.isValidObjectId(req.params.id)) throw new AppError(400, "INVALID_ID", "Request ID is invalid");
  const body = assertValid(reviewSchema, req.body);
  const updated = await OnboardingRequest.findByIdAndUpdate(req.params.id, {
    status: body.status,
    reviewedAt: new Date(),
    reviewedBy: req.auth.userId,
  }, { returnDocument: "after", runValidators: true }).lean();
  if (!updated) throw new AppError(404, "NOT_FOUND", "Onboarding request not found");
  res.json({ ...updated, id: String(updated._id), _id: undefined });
});
