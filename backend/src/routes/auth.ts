import { Router } from "express";
import argon2 from "argon2";
import { SignJWT } from "jose";
import { z } from "zod";
import { env } from "../config/env.js";
import { assertValid, AppError } from "../errors.js";
import { authenticate } from "../middleware/auth.js";
import { Membership, User } from "../models/index.js";
import { rateLimit } from "express-rate-limit";

const loginSchema = z.object({
  email: z.string().trim().email().max(320),
  password: z.string().min(1).max(200),
});
const signingKey = new TextEncoder().encode(env.AUTH_SECRET);
const loginLimit = rateLimit({ windowMs: 60_000, limit: 10, standardHeaders: "draft-8", legacyHeaders: false });
export const authRouter = Router();

authRouter.post("/login", loginLimit, async (req, res) => {
  const body = assertValid(loginSchema, req.body);
  const email = body.email.toLowerCase();
  const user = await User.findOne({ email }).select("+passwordHash");
  if (!user || !user.active || !(await argon2.verify(user.passwordHash, body.password))) {
    throw new AppError(401, "INVALID_CREDENTIALS", "Invalid email or password");
  }
  const accessToken = await new SignJWT()
    .setProtectedHeader({ alg: "HS256", typ: "JWT" })
    .setSubject(String(user._id))
    .setIssuedAt()
    .setExpirationTime(`${env.ACCESS_TOKEN_MINUTES}m`)
    .sign(signingKey);
  res.json({ accessToken, tokenType: "Bearer", expiresIn: env.ACCESS_TOKEN_MINUTES * 60 });
});

authRouter.post("/logout", authenticate, (_req, res) => res.status(204).end());

authRouter.get("/me", authenticate, async (req, res) => {
  const user = await User.findById(req.auth!.userId).select("email fullName active platformRole").lean();
  if (!user) throw new AppError(401, "INVALID_SESSION", "Invalid or expired session");
  const memberships = await Membership.find({ userId: user._id, active: true })
    .populate("organizationId", "name slug")
    .lean();
  res.json({
    user: { id: String(user._id), email: user.email, fullName: user.fullName, active: user.active, platformRole: user.platformRole },
    memberships: memberships.map((item) => {
      const organization = item.organizationId as unknown as { _id: { toString(): string }; name: string; slug: string };
      return {
        id: String(item._id),
        organizationId: organization._id.toString(),
        organizationName: organization.name,
        organizationSlug: organization.slug,
        role: item.role,
        ...(item.buildingId ? { buildingId: String(item.buildingId) } : {}),
      };
    }),
  });
});
