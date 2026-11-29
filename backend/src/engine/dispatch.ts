import { Queue, Worker } from "bullmq";
import type { RedisOptions } from "ioredis";
import { randomUUID } from "node:crypto";
import { events } from "./events.js";
import { id, rows, tx, type ObjectId } from "./store.js";
import { span } from "./trace.js";
import { ConflictError } from "../utils/errors.js";
import { bookings } from "./reservations.js";
export const queueName = "rentx-notifications";
type Delivery = { eventId: string; generation: number };
export function connection(): RedisOptions {
  const u = new URL(
    process.env.QUEUE_REDIS_URL ??
      process.env.REDIS_URL ??
      "redis://127.0.0.1:6379",
  );
  return {
    host: u.hostname,
    port: Number(u.port || 6379),
    db: Number(u.pathname.slice(1) || 0),
    username: decodeURIComponent(u.username) || undefined,
    password: decodeURIComponent(u.password) || undefined,
    ...(u.protocol === "rediss:" ? { tls: {} } : {}),
    connectTimeout: 1500,
    maxRetriesPerRequest: null,
  };
}
export const makeQueue = () =>
  new Queue<Delivery>(queueName, {
    connection: {
      ...connection(),
      enableOfflineQueue: false,
      commandTimeout: 1500,
      maxRetriesPerRequest: 1,
    },
  });
export async function publishOne(q: ReturnType<typeof makeQueue>) {
  const lease = randomUUID(),
    now = new Date(),
    e = await events().findOneAndUpdate(
      { state: { $in: ["pending", "leased"] }, dueAt: { $lte: now } },
      { $set: { lease, state: "leased", dueAt: new Date(+now + 5000) } },
      { sort: { dueAt: 1 }, returnDocument: "after" },
    );
  if (!e) return false;
  try {
    const eventId = String(e._id);
    const job = await q.add(
      "notify",
      { eventId, generation: e.generation },
      {
        jobId: eventId + "-" + e.generation,
        attempts: 5,
        backoff: { type: "exponential", delay: 250, jitter: 0.5 },
        removeOnComplete: 500,
        removeOnFail: false,
      },
    );
    if ((await job.getState()) === "failed")
      await events().updateOne(
        { _id: e._id, lease, state: "leased" },
        { $set: { state: "dead", reason: "Consumer exhausted retries" } },
      );
  } catch {
    const n = e.failures + 1,
      delay =
        Math.min(60000, 500 * 2 ** Math.min(n, 7)) * (0.5 + Math.random() / 2);
    await events().updateOne(
      { _id: e._id, lease, state: "leased" },
      {
        $inc: { failures: 1 },
        $set: {
          state: n >= 12 ? "dead" : "pending",
          reason: "Queue unavailable",
          dueAt: new Date(Date.now() + delay),
        },
      },
    );
  }
  return true;
}
const messages: Record<string, string> = {
  BOOKING_CREATED: "New reservation request",
  BOOKING_APPROVED: "Booking confirmed",
  BOOKING_REJECTED: "Booking declined",
  BOOKING_CANCELLED: "Booking cancelled",
  MAINTENANCE_CANCELLED: "Maintenance cancelled",
  BOOKING_EXPIRED: "Checkout hold expired",
  PAYMENT_COMPLETED: "Payment received",
  PAYMENT_FAILED: "Payment attempt failed",
  REFUND_PROCESSED: "Refund processed",
  LATE_CAPTURE_REFUND_DUE: "Late payment received. Refund pending.",
  VEHICLE_PICKED_UP: "Vehicle picked up",
  BOOKING_COMPLETED: "Rental completed",
  MAINTENANCE_SCHEDULED: "Maintenance scheduled",
  PICKUP_REMINDER: "Your pickup is tomorrow",
  RETURN_REMINDER: "Your return is tomorrow",
};
const trust: Record<string, [string, number]> = {
  BOOKING_APPROVED: ["OWNER_APPROVED", 5],
  BOOKING_REJECTED: ["OWNER_REJECTED", -5],
  PAYMENT_COMPLETED: ["PAYMENT_SUCCESS", 5],
  PAYMENT_FAILED: ["PAYMENT_FAILED", -20],
  BOOKING_COMPLETED: ["BOOKING_COMPLETED", 15],
};
export async function deliver({ eventId, generation }: Delivery) {
  await tx(async (s) => {
    const e = await events().findOne(
      { _id: id(eventId), generation, state: { $in: ["pending", "leased"] } },
      { session: s },
    );
    if (!e) return;
    await span("worker.notify", e.trace, async () => {
      const title = messages[e.kind],
        now = new Date();
      if (!title) throw Error("Unknown notification type");
      const type = [
        "BOOKING_CREATED",
        "BOOKING_CANCELLED",
        "BOOKING_APPROVED",
        "BOOKING_REJECTED",
        "PAYMENT_COMPLETED",
      ].includes(e.kind)
        ? e.kind
        : "SYSTEM";
      await rows("notifications").updateOne(
        { _id: e._id },
        {
          $setOnInsert: {
            user: e.recipient,
            type,
            title,
            message: title,
            priority: "HIGH",
            isRead: false,
            metadata: { bookingId: e.booking },
            createdAt: now,
            updatedAt: now,
          },
        },
        { upsert: true, session: s },
      );
      const adjustment = trust[e.kind];
      if (adjustment) {
        const b = await bookings().findOne({ _id: e.booking }, { session: s });
        if (b) {
          const users = rows<{ _id: ObjectId; trustScore: number }>("users"),
            u = await users.findOne({ _id: b.user }, { session: s });
          if (u) {
            const previous = u.trustScore ?? 500,
              score = Math.min(1000, Math.max(0, previous + adjustment[1]));
            await users.updateOne(
              { _id: b.user },
              { $set: { trustScore: score } },
              { session: s },
            );
            await rows("trusthistories").insertOne(
              {
                _id: e._id,
                user: b.user,
                previousScore: previous,
                newScore: score,
                delta: score - previous,
                eventType: adjustment[0],
                reason: title,
                booking: e.booking,
                createdAt: now,
              },
              { session: s },
            );
          }
        }
      }
      await events().updateOne(
        { _id: e._id, generation },
        { $set: { state: "done" } },
        { session: s },
      );
    });
  });
}
export function consumer() {
  const worker = new Worker<Delivery>(queueName, (job) => deliver(job.data), {
    connection: connection(),
    concurrency: 4,
    stalledInterval: 3000,
    lockDuration: 15000,
  });
  return worker;
}
export async function replay(eventId: string, admin: ObjectId) {
  const e = await events().findOneAndUpdate(
    { _id: id(eventId), state: "dead" },
    {
      $inc: { generation: 1 },
      $set: {
        state: "pending",
        failures: 0,
        dueAt: new Date(),
        replayedBy: admin,
      },
    },
    { returnDocument: "after" },
  );
  if (!e) throw new ConflictError("Only dead letters can be replayed");
  return e;
}
