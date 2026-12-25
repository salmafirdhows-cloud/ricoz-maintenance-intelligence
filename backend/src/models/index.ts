import mongoose, { InferSchemaType, Schema, Types } from "mongoose";

const { ObjectId } = Schema.Types;

function registerModel(name: string, schema: Schema): mongoose.Model<any> {
  return (mongoose.models[name] ?? mongoose.model(name, schema)) as mongoose.Model<any>;
}

export const roleValues = ["organization_admin", "building_admin", "facility_manager", "technician", "read_only_owner", "integration_service_account"] as const;
export type MembershipRole = typeof roleValues[number];
export type PlatformRole = "platform_super_admin";

const organizationSchema = new Schema({
  name: { type: String, required: true, trim: true, minlength: 2, maxlength: 160 },
  slug: { type: String, required: true, lowercase: true, trim: true, match: /^[a-z0-9-]{2,80}$/ },
  status: { type: String, enum: ["active", "suspended", "archived"], default: "active", required: true },
}, { timestamps: true, versionKey: false });
organizationSchema.index({ slug: 1 }, { unique: true });
export type OrganizationRecord = InferSchemaType<typeof organizationSchema> & { _id: Types.ObjectId };
export const Organization = registerModel("Organization", organizationSchema);

const userSchema = new Schema({
  email: { type: String, required: true, lowercase: true, trim: true, maxlength: 320 },
  passwordHash: { type: String, required: true, select: false },
  fullName: { type: String, required: true, trim: true, minlength: 1, maxlength: 160 },
  active: { type: Boolean, default: true, required: true },
  platformRole: { type: String, enum: ["platform_super_admin"] },
}, { timestamps: true, versionKey: false });
userSchema.index({ email: 1 }, { unique: true });
export const User = registerModel("User", userSchema);

const membershipSchema = new Schema({
  organizationId: { type: ObjectId, ref: "Organization", required: true, index: true },
  userId: { type: ObjectId, ref: "User", required: true, index: true },
  role: { type: String, enum: roleValues, required: true },
  buildingId: { type: ObjectId, ref: "Building" },
  active: { type: Boolean, default: true, required: true },
}, { timestamps: true, versionKey: false });
membershipSchema.index({ userId: 1, organizationId: 1, buildingId: 1 }, { unique: true, name: "membership_scope_unique" });
membershipSchema.index({ organizationId: 1, role: 1, buildingId: 1, active: 1 });
export const Membership = registerModel("Membership", membershipSchema);

const onboardingRequestSchema = new Schema({
  contactName: { type: String, required: true, trim: true, minlength: 2, maxlength: 160 },
  email: { type: String, required: true, lowercase: true, trim: true, maxlength: 320 },
  organizationName: { type: String, required: true, trim: true, minlength: 2, maxlength: 160 },
  buildingCount: { type: Number, min: 1, max: 10000 },
  equipmentTypes: { type: [String], enum: ["hvac", "elevator"], required: true, validate: [(value: string[]) => value.length > 0, "Select at least one equipment type"] },
  message: { type: String, trim: true, maxlength: 1200, default: "" },
  status: { type: String, enum: ["pending", "approved", "declined"], default: "pending", required: true },
  reviewedAt: Date,
  reviewedBy: { type: ObjectId, ref: "User" },
}, { timestamps: true, versionKey: false });
onboardingRequestSchema.index({ status: 1, createdAt: -1 });
onboardingRequestSchema.index({ email: 1, createdAt: -1 });
export const OnboardingRequest = registerModel("OnboardingRequest", onboardingRequestSchema);

const buildingSchema = new Schema({
  organizationId: { type: ObjectId, ref: "Organization", required: true, index: true },
  name: { type: String, required: true, trim: true, minlength: 1, maxlength: 160 },
  address: { type: String, required: true, trim: true, maxlength: 500 },
  timezone: { type: String, required: true, trim: true, maxlength: 64 },
  buildingType: { type: String, trim: true, maxlength: 80 },
  floors: { type: Number, min: 0, max: 1000 },
  operationalContact: { type: String, trim: true, maxlength: 160 },
  status: { type: String, enum: ["active", "archived"], default: "active", required: true },
  archivedAt: Date,
}, { timestamps: true, versionKey: false });
buildingSchema.index({ organizationId: 1, status: 1, name: 1 });
export const Building = registerModel("Building", buildingSchema);

const assetSchema = new Schema({
  organizationId: { type: ObjectId, ref: "Organization", required: true, index: true },
  buildingId: { type: ObjectId, ref: "Building", required: true, index: true },
  name: { type: String, required: true, trim: true, minlength: 1, maxlength: 160 },
  assetType: { type: String, enum: ["hvac", "elevator"], required: true },
  manufacturer: { type: String, trim: true, maxlength: 120 },
  model: { type: String, trim: true, maxlength: 120 },
  serialNumber: { type: String, trim: true, maxlength: 120 },
  zone: { type: String, trim: true, maxlength: 120 },
  installationDate: Date,
  criticality: { type: String, enum: ["low", "medium", "high", "critical"], default: "medium", required: true },
  status: { type: String, enum: ["active", "retired"], default: "active", required: true },
  retiredAt: Date,
}, { timestamps: true, versionKey: false });
assetSchema.index({ organizationId: 1, buildingId: 1, status: 1, assetType: 1 });
assetSchema.index({ organizationId: 1, serialNumber: 1 }, { partialFilterExpression: { serialNumber: { $type: "string" } } });
export const Asset = registerModel("Asset", assetSchema);

const ruleSchema = new Schema({
  organizationId: { type: ObjectId, ref: "Organization", required: true, index: true },
  name: { type: String, required: true, trim: true, minlength: 1, maxlength: 160 },
  metric: { type: String, required: true, trim: true, lowercase: true, maxlength: 100 },
  operator: { type: String, enum: [">", ">=", "<", "<="], required: true },
  threshold: { type: Number, required: true, min: -1e12, max: 1e12 },
  severity: { type: String, enum: ["low", "medium", "high", "critical"], required: true },
  version: { type: Number, default: 1, min: 1, required: true },
  enabled: { type: Boolean, default: true, required: true },
}, { timestamps: true, versionKey: false });
ruleSchema.index({ organizationId: 1, metric: 1, enabled: 1 });
export const Rule = registerModel("Rule", ruleSchema);

const telemetrySchema = new Schema({
  organizationId: { type: ObjectId, ref: "Organization", required: true },
  buildingId: { type: ObjectId, ref: "Building", required: true },
  assetId: { type: ObjectId, ref: "Asset", required: true },
  sensorId: { type: ObjectId, ref: "Sensor" },
  eventId: { type: String, required: true, trim: true, maxlength: 120 },
  source: { type: String, enum: ["simulator", "integration"], required: true },
  metric: { type: String, required: true, trim: true, lowercase: true, maxlength: 100 },
  value: { type: Number, required: true, min: -1e15, max: 1e15 },
  unit: { type: String, required: true, trim: true, maxlength: 40 },
  observedAt: { type: Date, required: true },
  receivedAt: { type: Date, required: true, default: Date.now },
  quality: { type: String, enum: ["valid", "late", "out_of_range"], default: "valid", required: true },
}, { versionKey: false });
telemetrySchema.index({ organizationId: 1, eventId: 1 }, { unique: true, name: "tenant_event_idempotency" });
telemetrySchema.index({ organizationId: 1, assetId: 1, metric: 1, observedAt: -1 });
export const TelemetryReading = registerModel("TelemetryReading", telemetrySchema);

const alertSchema = new Schema({
  organizationId: { type: ObjectId, ref: "Organization", required: true },
  buildingId: { type: ObjectId, ref: "Building", required: true },
  assetId: { type: ObjectId, ref: "Asset", required: true },
  ruleId: { type: ObjectId, ref: "Rule", required: true },
  ruleVersion: { type: Number, required: true },
  metric: { type: String, required: true },
  observedValue: { type: Number, required: true },
  threshold: { type: Number, required: true },
  unit: { type: String, required: true },
  severity: { type: String, enum: ["low", "medium", "high", "critical"], required: true },
  status: { type: String, enum: ["new", "acknowledged", "in_progress", "resolved", "dismissed", "reopened"], default: "new", required: true },
  reason: { type: String, required: true, maxlength: 2000 },
}, { timestamps: true, versionKey: false });
alertSchema.index({ organizationId: 1, buildingId: 1, status: 1, createdAt: -1 });
alertSchema.index({ organizationId: 1, assetId: 1, ruleId: 1, status: 1 });
export const Alert = registerModel("Alert", alertSchema);

const transitionSchema = new Schema({
  organizationId: { type: ObjectId, ref: "Organization", required: true, index: true },
  alertId: { type: ObjectId, ref: "Alert", required: true, index: true },
  actorId: { type: ObjectId, ref: "User", required: true },
  fromStatus: { type: String, required: true },
  toStatus: { type: String, required: true },
  reason: { type: String, maxlength: 500 },
  occurredAt: { type: Date, default: Date.now, required: true },
}, { versionKey: false });
export const AlertTransition = registerModel("AlertTransition", transitionSchema);

const workOrderSchema = new Schema({
  organizationId: { type: ObjectId, ref: "Organization", required: true, index: true },
  buildingId: { type: ObjectId, ref: "Building", required: true, index: true },
  assetId: { type: ObjectId, ref: "Asset", required: true, index: true },
  alertId: { type: ObjectId, ref: "Alert" },
  title: { type: String, required: true, trim: true, minlength: 1, maxlength: 200 },
  description: { type: String, default: "", maxlength: 5000 },
  priority: { type: String, enum: ["low", "normal", "high", "critical"], default: "normal", required: true },
  status: { type: String, enum: ["open", "assigned", "accepted", "in_progress", "on_hold", "completed", "verified", "cancelled"], default: "open", required: true },
  assignedTo: { type: ObjectId, ref: "User" },
  createdBy: { type: ObjectId, ref: "User", required: true },
  completionSummary: { type: String, maxlength: 5000 },
  dueAt: Date,
}, { timestamps: true, versionKey: false });
workOrderSchema.index({ organizationId: 1, buildingId: 1, status: 1, dueAt: 1 });
export const WorkOrder = registerModel("WorkOrder", workOrderSchema);

const auditSchema = new Schema({
  organizationId: { type: ObjectId, ref: "Organization", required: true, index: true },
  actorId: { type: ObjectId, ref: "User", required: true },
  action: { type: String, required: true, maxlength: 100 },
  targetType: { type: String, required: true, maxlength: 80 },
  targetId: { type: String, required: true, maxlength: 40 },
  outcome: { type: String, enum: ["success", "failure"], default: "success", required: true },
  occurredAt: { type: Date, default: Date.now, required: true },
}, { versionKey: false });
auditSchema.index({ organizationId: 1, occurredAt: -1 });
export const AuditEvent = registerModel("AuditEvent", auditSchema);

export type ScopedMembership = InferSchemaType<typeof membershipSchema> & { _id: Types.ObjectId };
