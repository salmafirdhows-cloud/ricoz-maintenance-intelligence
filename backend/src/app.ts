import cors from "cors";
import express from "express";
import helmet from "helmet";
import mongoose from "mongoose";
import { env } from "./config/env.js";
import { supportsTransactions } from "./config/database.js";
import { authenticate, requireTenant } from "./middleware/auth.js";
import { errorHandler, notFound } from "./middleware/errors.js";
import { requestId } from "./middleware/request-id.js";
import { authRouter } from "./routes/auth.js";
import { organizationsRouter } from "./routes/organizations.js";
import { buildingsAssetsRouter } from "./routes/buildings-assets.js";
import { monitoringRouter } from "./routes/monitoring.js";
import { workOrdersRouter } from "./routes/work-orders.js";
import { adminRouter, dashboardResponse } from "./routes/admin.js";
import { platformOnboardingRouter, publicOnboardingRouter } from "./routes/onboarding.js";

export const app = express();
app.disable("x-powered-by");
app.set("trust proxy", 1);
app.use(requestId);
app.use(helmet({ crossOriginResourcePolicy: { policy: "cross-origin" } }));
app.use(cors({ origin: env.WEB_ORIGIN, methods: ["GET", "POST", "PATCH", "OPTIONS"], allowedHeaders: ["Authorization", "Content-Type", "X-Organization-Id", "X-Request-Id"] }));
app.use(express.json({ limit: "1mb", strict: true }));

app.get("/health/live", (_req, res) => res.json({ status: "ok", service: "ricoz-api" }));
app.get("/api/v1/health/ready", (_req, res) => {
  const ready = mongoose.connection.readyState === 1;
  res.status(ready ? 200 : 503).json({
    status: ready ? "ready" : "not_ready",
    database: ready ? "connected" : "disconnected",
    transactionsSupported: ready ? supportsTransactions() : false,
  });
});

app.use("/api/v1/auth", authRouter);
app.use("/api/v1/onboarding-requests", publicOnboardingRouter);
app.use("/api/v1/admin/onboarding-requests", platformOnboardingRouter);
app.use("/api/v1/organizations", organizationsRouter);
app.use("/api/v1", buildingsAssetsRouter);
app.use("/api/v1", monitoringRouter);
app.use("/api/v1", workOrdersRouter);
app.use("/api/v1", adminRouter);
app.get("/api/v1/dashboard", authenticate, requireTenant, async (req, res, next) => {
  try { res.json(await dashboardResponse(req)); } catch (error) { next(error); }
});

app.use(notFound);
app.use(errorHandler);
