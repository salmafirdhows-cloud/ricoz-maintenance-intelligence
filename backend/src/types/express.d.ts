import type { Types } from "mongoose";
import type { MembershipRole } from "../models/index.js";

declare global {
  namespace Express {
    interface Request {
      auth?: { userId: Types.ObjectId; platformRole?: string };
      tenant?: { organizationId: Types.ObjectId; role: MembershipRole | "platform_super_admin"; buildingId?: Types.ObjectId };
      requestId?: string;
    }
  }
}

export {};
