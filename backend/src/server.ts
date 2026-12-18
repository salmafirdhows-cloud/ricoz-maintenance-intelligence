
import { app } from "./app.js";
import { connectDatabase } from "./config/database.js";
import { env } from "./config/env.js";
import mongoose from "mongoose";

async function start() {
  await connectDatabase();

  const server = app.listen(env.PORT, "0.0.0.0", () => {
    console.info(
      JSON.stringify({
        event: "api_listening",
        host: "0.0.0.0",
        port: env.PORT,
        environment: env.NODE_ENV,
      }),
    );
  });

  const shutdown = async () => {
    server.close(async () => {
      await mongoose.disconnect();
      process.exit(0);
    });
  };

  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);
}

start().catch((error: unknown) => {
  console.error(
    JSON.stringify({
      event: "api_start_failed",
      name: error instanceof Error ? error.name : "Error",
    }),
  );
  process.exit(1);
});
