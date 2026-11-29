/**
 * server.js — Production entry point.
 * Connects to DB, starts HTTP server, starts background jobs.
 * Tests do NOT import this file — they import app.js directly.
 */
import "dotenv/config";
import mongoose from "mongoose";
import connectDB from "./config/db.js";
import app from "./app.js";
import logger from "./utils/logger.js";
import { indexes } from "./compiled/indexes.js";
import { redis, closeRedis } from "./compiled/redis.js";
import { runDemoImageMigration } from "./jobs/migrateDemoImages.js";
import { stopBookingStreams } from "./modules/bookings/booking.events.js";

// 1. Connect to database (exits with code 1 on failure)
if ((process.env.JWT_SECRET?.length ?? 0) < 32)
  throw Error("Set JWT_SECRET to at least 32 characters");
await connectDB();
await indexes();
redis();

// 2. Start HTTP server
const PORT = process.env.PORT || 5000;
const server = app.listen(PORT, () => {
  logger.info("Server", "SERVER_STARTED", {
    port: PORT,
    env: process.env.NODE_ENV || "development",
  });
  // 3. Start background jobs after server is ready

  // 4. One-time demo image migration — ONLY when explicitly requested.
  //    Set RUN_DEMO_IMAGE_MIGRATION=true in Render env vars, restart once.
  //    After logs show "DEMO_IMAGE_MIGRATION_COMPLETE", remove the variable.
  if (process.env.RUN_DEMO_IMAGE_MIGRATION === "true") {
    logger.info("Server", "DEMO_MIGRATION_TRIGGERED", {
      message:
        "RUN_DEMO_IMAGE_MIGRATION=true detected. Starting async migration...",
    });
    // Fire-and-forget: never blocks startup, never crashes server
    setImmediate(() => runDemoImageMigration());
  }
});

// ─── Graceful Shutdown ────────────────────────────────────────────────────────
const shutdown = async (signal) => {
  logger.info("Server", "SHUTDOWN_INITIATED", { signal });
  stopBookingStreams();

  server.close(async () => {
    logger.info("Server", "HTTP_SERVER_CLOSED");
    try {
      closeRedis();
      await mongoose.connection.close();
      logger.info("Server", "MONGODB_DISCONNECTED");
    } catch (err) {
      logger.error("Server", "SHUTDOWN_ERROR", { error: err.message });
    } finally {
      process.exit(0);
    }
  });

  // Force exit after 10 seconds if graceful shutdown stalls
  setTimeout(() => {
    logger.error("Server", "FORCED_EXIT", {
      reason: "Graceful shutdown timed out",
    });
    process.exit(1);
  }, 10_000);
};

process.on("SIGTERM", () => shutdown("SIGTERM"));
process.on("SIGINT", () => shutdown("SIGINT"));

process.on("uncaughtException", (err) => {
  logger.error("Server", "UNCAUGHT_EXCEPTION", {
    error: err.message,
    stack: err.stack,
  });
  process.exit(1);
});

process.on("unhandledRejection", (reason) => {
  logger.error("Server", "UNHANDLED_REJECTION", { reason: String(reason) });
  process.exit(1);
});

export default app;
