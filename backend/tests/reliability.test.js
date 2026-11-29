import request from "supertest";
import jwt from "jsonwebtoken";
import mongoose from "mongoose";
import { createHmac } from "node:crypto";
import { beforeAll, afterAll, test, expect } from "@jest/globals";
import { createApp } from "../src/app.js";
import { ObjectId, rows } from "../src/compiled/store.js";
import { indexes } from "../src/compiled/indexes.js";
import { payments, inbox } from "../src/compiled/payments.js";
import { reconcile } from "../src/compiled/reconcile.js";

let customer, owner, vehicle;
const makeUser = async (role) => {
  const _id = new ObjectId();
  await rows("users").insertOne({
    _id,
    role,
    name: "Tester",
    email: _id + "@reliability.test",
  });
  return {
    id: _id,
    token: jwt.sign({ userId: _id }, process.env.JWT_SECRET, {
      algorithm: "HS256",
      expiresIn: "1h",
    }),
  };
};
const auth = (user) => ({ Authorization: "Bearer " + user.token });
const ranges = (hours) => {
  const stamp = Date.now() + hours * 3600000;
  return {
    pickupDate: new Date(stamp).toISOString(),
    returnDate: new Date(stamp + 3600000).toISOString(),
  };
};
beforeAll(async () => {
  await mongoose.connect(process.env.MONGO_URI, { dbName: "reliability" });
  await indexes();
  customer = await makeUser("CUSTOMER");
  owner = await makeUser("FLEET_OWNER");
  vehicle = new ObjectId();
  await rows("vehicles").insertOne({
    _id: vehicle,
    owner: owner.id,
    name: "Test vehicle",
    city: "Reliability",
    pricePerDay: 1700,
    securityDeposit: 1000,
    seats: 4,
    isAvailable: true,
    listingStatus: "active",
  });
});
afterAll(async () => {
  await mongoose.disconnect();
});

test("public signup excludes the administrator role", async () => {
  const email = "admin-forbidden@reliability.test";
  await request(createApp())
    .post("/api/auth/register")
    .send({ name: "Test", email, password: "sample-password", role: "ADMIN" })
    .expect(400);
  expect(await rows("users").countDocuments({ email })).toBe(0);
});

test("unanswered order POST recovers by receipt on a separate attempt without a new order", async () => {
  let createCalls = 0,
    order;
  const adapter = {
    async create(receipt, amount) {
      createCalls++;
      order = {
        id: "order_uncertain_fixture",
        receipt,
        amount,
        currency: "INR",
      };
      throw new Error("Simulated response loss after recording order");
    },
    async orders(receipt) {
      return order?.receipt === receipt ? [order] : [];
    },
    async charges() {
      return [];
    },
  };
  const api = request(createApp({ provider: () => adapter }));
  const selection = { vehicleId: String(vehicle), ...ranges(300) };
  const hold = (
    await api
      .post("/api/bookings")
      .set(auth(customer))
      .send(selection)
      .expect(201)
  ).body.booking;
  const start = () =>
    api
      .post("/api/payments/create-order")
      .set(auth(customer))
      .set("x-idempotency-key", "retry-lost-order")
      .send({ bookingId: hold._id });
  await start().expect(503);
  await start().expect(409);
  const payment = await payments().findOne({ booking: new ObjectId(hold._id) });
  expect(payment.status).toBe("review");
  await payments().updateOne(
    { _id: payment._id },
    { $set: { nextCheck: new Date(0) } },
  );
  await reconcile(() => adapter);
  expect((await start().expect(201)).body).toMatchObject({
    orderId: order.id,
    amount: hold.quote.total,
    isIdempotent: true,
  });
  expect(createCalls).toBe(1);
});

test("duplicate signed event ID with different bytes preserves the original inbox entry", async () => {
  const api = request(createApp()),
    key = "reliability-duplicate-fixture";
  const send = (raw) =>
    api
      .post("/api/payments/webhook")
      .type("application/json")
      .set("x-razorpay-event-id", key)
      .set(
        "x-razorpay-signature",
        createHmac("sha256", process.env.RAZORPAY_WEBHOOK_SECRET)
          .update(raw)
          .digest("hex"),
      )
      .send(raw);
  await send('{"event":"fixture.ignored","payload":{}}').expect(200);
  await send('{"event":"fixture.changed","payload":{}}').expect(409);
  expect(
    await inbox().countDocuments({ _id: "webhook/" + key, state: "done" }),
  ).toBe(1);
});

test("owner can release maintenance and the same interval becomes bookable", async () => {
  const api = request(createApp()),
    selection = { vehicleId: String(vehicle), ...ranges(600) };
  const place = () =>
    api.post("/api/bookings").set(auth(customer)).send(selection);
  const block = (
    await api
      .post("/api/bookings/maintenance")
      .set(auth(owner))
      .send(selection)
      .expect(201)
  ).body.booking;
  await place().expect(409);
  await api
    .patch("/api/bookings/" + block._id + "/cancel")
    .set(auth(customer))
    .expect(403);
  await api
    .patch("/api/bookings/" + block._id + "/cancel")
    .set(auth(owner))
    .expect(200);
  await place().expect(201);
});

test("malformed JSON returns the documented error and a safe correlation ID", async () => {
  const result = await request(createApp())
    .post("/api/bookings")
    .set("x-request-id", "invalid value")
    .type("application/json")
    .send("{")
    .expect(400);
  expect(result.body.error).toMatchObject({
    code: "INVALID_JSON",
    requestId: result.headers["x-request-id"],
  });
  expect(result.headers["x-request-id"]).toMatch(/^[0-9a-f-]{36}$/);
});
