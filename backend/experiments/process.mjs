// Only the isolated experiment injects these providers. Production starts src/server.js.
import mongoose from "mongoose";
import { once } from "node:events";
import { Worker } from "bullmq";
import { createApp } from "../src/app.js";
import { indexes } from "../src/compiled/indexes.js";
import { redis, closeRedis } from "../src/compiled/redis.js";
import {
  connection,
  makeQueue,
  queueName,
  publishOne,
  deliver,
} from "../src/compiled/dispatch.js";
import { rows, ObjectId } from "../src/compiled/store.js";
import { reconcile } from "../src/compiled/reconcile.js";
import { expire } from "../src/compiled/reservations.js";
await mongoose.connect(process.env.MONGO_URI, {
  maxPoolSize: 40,
  waitQueueTimeoutMS: 3000,
});
await indexes();
const adapter = {
  async create(receipt, amount) {
    const o = {
      id: "order_" + new ObjectId(),
      amount,
      receipt,
      currency: "INR",
    };
    await rows("lab_orders").insertOne(o);
    return o;
  },
  orders: (receipt) => rows("lab_orders").find({ receipt }).toArray(),
  charges: (order_id) => rows("lab_charges").find({ order_id }).toArray(),
  refunds: (payment_id) => rows("lab_refunds").find({ payment_id }).toArray(),
  async refund(payment_id, amount, receipt) {
    const r = {
      id: "rfnd_" + new ObjectId(),
      payment_id,
      amount,
      receipt,
      currency: "INR",
      status: "processed",
    };
    await rows("lab_refunds").insertOne(r);
    return r;
  },
};
switch (process.argv[2]) {
  case "api": {
    redis();
    const planner = async (message) => {
      if (message === "valid fixture")
        return { name: "searchVehicles", args: { minSeats: 4 } };
      if (message === "invalid fixture") return { name: "approve", args: {} };
      throw Error("Scripted provider outage");
    };
    const s = createApp({ provider: () => adapter, planner }).listen(
      Number(process.env.PORT),
      "127.0.0.1",
      () => process.send("ready"),
    );
    process.once("SIGTERM", () =>
      s.close(async () => {
        closeRedis();
        await mongoose.disconnect();
        process.exit(0);
      }),
    );
    break;
  }
  case "publish": {
    const q = makeQueue();
    await q.waitUntilReady();
    if (!(await publishOne(q))) throw Error("Missing event");
    process.send("enqueued");
    setInterval(() => {}, 60000);
    break;
  }
  case "consume": {
    new Worker(
      queueName,
      async (job) => {
        await deliver(job.data);
        process.send("committed");
        await new Promise(() => {});
      },
      { connection: connection(), stalledInterval: 500, lockDuration: 1500 },
    );
    break;
  }
  case "poll":
    await reconcile(() => adapter);
    await mongoose.disconnect();
    break;
  case "expire": {
    const start = once(process, "message");
    process.send("ready");
    await start;
    await expire();
    await mongoose.disconnect();
    break;
  }
  default:
    throw Error("Unknown experiment phase");
}
