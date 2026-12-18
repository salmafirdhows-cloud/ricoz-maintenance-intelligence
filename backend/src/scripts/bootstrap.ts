import argon2 from "argon2";
import mongoose from "mongoose";
import { connectDatabase } from "../config/database.js";
import { env } from "../config/env.js";
import { User } from "../models/index.js";

async function bootstrap() {
  if (!env.BOOTSTRAP_ADMIN_EMAIL || !env.BOOTSTRAP_ADMIN_PASSWORD) {
    throw new Error("Set BOOTSTRAP_ADMIN_EMAIL and BOOTSTRAP_ADMIN_PASSWORD in the backend environment first.");
  }
  if (env.BOOTSTRAP_ADMIN_PASSWORD.length < 16) {
    throw new Error("BOOTSTRAP_ADMIN_PASSWORD must contain at least 16 characters.");
  }
  await connectDatabase();
  const email = env.BOOTSTRAP_ADMIN_EMAIL.toLowerCase();
  if (await User.exists({ email })) throw new Error("That email already exists; bootstrap does not reset credentials.");
  const user = new User({
    email,
    fullName: env.BOOTSTRAP_ADMIN_NAME,
    passwordHash: await argon2.hash(env.BOOTSTRAP_ADMIN_PASSWORD, { type: argon2.argon2id }),
    platformRole: "platform_super_admin",
  });
  await user.save();
  console.info(JSON.stringify({ event: "bootstrap_admin_created", email }));
}

bootstrap().catch((error: unknown) => {
  console.error(JSON.stringify({ event: "bootstrap_failed", name: error instanceof Error ? error.name : "Error", message: error instanceof Error ? error.message : "Unknown error" }));
  process.exitCode = 1;
}).finally(async () => {
  await mongoose.disconnect();
});
