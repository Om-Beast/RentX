import "dotenv/config";
import mongoose from "mongoose";
import { createServer } from "node:http";
import { setTimeout as wait } from "node:timers/promises";
import connect from "./config/db.js";
import { indexes } from "./compiled/indexes.js";
import { makeQueue, consumer, publishOne } from "./compiled/dispatch.js";
import { expire } from "./compiled/reservations.js";
import { razorpay } from "./compiled/gateway.js";
import { reconcile } from "./compiled/reconcile.js";
import { reminders } from "./jobs/reminders.js";

await connect();
await indexes();

const queue = makeQueue();
const worker = consumer();
const shutdown = new AbortController();
let queueClient;

function report(operation, error) {
  console.warn(
    JSON.stringify({
      event: "worker_error",
      operation,
      name: error.name,
      instance: process.env.INSTANCE_ID || "worker",
    }),
  );
}
queue.on("error", (error) => report("queue", error));
worker.on("error", (error) => report("consumer", error));
void queue.client
  .then((client) => {
    queueClient = client;
  })
  .catch((error) => report("queue_ready", error));

const healthPort = process.env.WORKER_HEALTH_PORT;
const health = healthPort
  ? createServer((_req, res) => {
      const ready =
        !shutdown.signal.aborted &&
        mongoose.connection.readyState === 1 &&
        worker.isRunning() &&
        queueClient?.status === "ready";
      res.writeHead(ready ? 200 : 503, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ ready }));
    }).listen(Number(healthPort), "127.0.0.1")
  : null;

function stop() {
  shutdown.abort();
  health?.close();
  setTimeout(() => process.exit(1), 12000).unref();
}
process.once("SIGTERM", stop);
process.once("SIGINT", stop);

async function run(operation, work, pause) {
  while (!shutdown.signal.aborted) {
    let delay = pause;
    try {
      if ((await work()) && operation === "publish") delay = 0;
    } catch (error) {
      report(operation, error);
      delay = Math.max(pause, 300);
    }
    if (delay)
      await wait(delay, undefined, { signal: shutdown.signal }).catch(() => {});
  }
}

await Promise.all([
  run("publish", () => publishOne(queue), 200),
  run("expire_holds", expire, 5000),
  run("reminders", reminders, 30000),
  run("reconcile_payments", () => reconcile(razorpay), 5000),
]);
await worker.close();
await queue.close();
await mongoose.disconnect();
