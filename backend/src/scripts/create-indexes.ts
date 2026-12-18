import mongoose from "mongoose";
import { connectDatabase } from "../config/database.js";
import { Asset, Alert, AlertTransition, AuditEvent, Building, Membership, Organization, Rule, TelemetryReading, User, WorkOrder } from "../models/index.js";

async function createIndexes() {
  await connectDatabase();
  const models = [Organization, User, Membership, Building, Asset, Rule, TelemetryReading, Alert, AlertTransition, WorkOrder, AuditEvent];
  for (const model of models) {
    await model.createIndexes();
    console.info(JSON.stringify({ event: "indexes_ready", collection: model.collection.collectionName }));
  }
}

createIndexes().catch((error: unknown) => {
  console.error(JSON.stringify({ event: "index_creation_failed", name: error instanceof Error ? error.name : "Error" }));
  process.exitCode = 1;
}).finally(async () => {
  await mongoose.disconnect();
});
