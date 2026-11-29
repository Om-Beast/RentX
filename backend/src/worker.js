import "dotenv/config";
import mongoose from "mongoose";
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
const queue = makeQueue(),
  worker = consumer(),
  log = (e) =>
    console.warn(JSON.stringify({ event: "worker_error", name: e.name }));
queue.on("error", log);
worker.on("error", log);
let stopping = false,
  nextSweep = 0;
function stop() {
  stopping = true;
  setTimeout(() => process.exit(1), 12000).unref();
}
process.once("SIGTERM", stop);
process.once("SIGINT", stop);
while (!stopping) {
  try {
    if (Date.now() >= nextSweep) {
      nextSweep = Date.now() + 5000;
      await expire();
      await reminders();
      await reconcile(razorpay);
    }
    if (!(await publishOne(queue))) await wait(200);
  } catch (e) {
    log(e);
    await wait(300);
  }
}
await worker.close();
await queue.close();
await mongoose.disconnect();
