import type { ErrorRequestHandler, RequestHandler } from "express";
import { AppError } from "../errors.js";
import { TransactionsUnavailableError } from "../config/database.js";

export const notFound: RequestHandler = (_req, _res, next) => next(new AppError(404, "NOT_FOUND", "Resource not found"));

export const errorHandler: ErrorRequestHandler = (error, req, res, _next) => {
  if (error?.type === "entity.parse.failed") {
    return res.status(400).json({ code: "INVALID_JSON", message: "Request body must be valid JSON", requestId: req.requestId });
  }
  if (error instanceof TransactionsUnavailableError) {
    return res.status(503).json({ code: "TRANSACTIONS_UNAVAILABLE", message: error.message, requestId: req.requestId });
  }
  if (error instanceof AppError) {
    const message = error.code === "VALIDATION_ERROR"
      ? "Request validation failed"
      : error.message;
    return res.status(error.status).json({
      code: error.code,
      message,
      ...(error.code === "VALIDATION_ERROR" ? { fields: JSON.parse(error.message) } : {}),
      requestId: req.requestId,
    });
  }
  if (error?.code === 11000) {
    return res.status(409).json({ code: "DUPLICATE_RESOURCE", message: "A record with that unique value already exists", requestId: req.requestId });
  }
  if (error?.name === "ValidationError" || error?.name === "CastError") {
    return res.status(422).json({ code: "DATA_VALIDATION_ERROR", message: "Request data is invalid", requestId: req.requestId });
  }
  console.error(JSON.stringify({ event: "api_error", requestId: req.requestId, name: error?.name ?? "Error" }));
  return res.status(500).json({ code: "INTERNAL_ERROR", message: "Internal server error", requestId: req.requestId });
};
