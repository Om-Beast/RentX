import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { once } from "node:events";
import mongoose from "mongoose";
import { ObjectId, rows } from "../src/compiled/store.js";
import { bookings, vehicles } from "../src/compiled/reservations.js";
import { events } from "../src/compiled/events.js";
import { payments, inbox } from "../src/compiled/payments.js";
import { until, stop, milestone } from "./lab.mjs";
export function dates(n = 15) {
  const d = new Date();
  d.setUTCHours(0, 0, 0, 0);
  d.setUTCDate(d.getUTCDate() + n);
  return {
    pickupDate: d.toISOString().slice(0, 10),
    returnDate: new Date(+d + 2 * 86400000).toISOString().slice(0, 10),
  };
}
export function expect(r, status) {
  assert.equal(r.status, status, JSON.stringify(r.json));
  return r.json;
}
export async function crashes(h, vehicle, user) {
  const b = expect(
    await h.http("/api/bookings", {
      actor: user,
      method: "POST",
      body: { vehicleId: vehicle._id, ...dates() },
    }),
    201,
  ).booking;
  const event = await events().findOne({ booking: new ObjectId(b._id) }),
    publisher = h.launch("publish");
  await milestone(publisher, "enqueued");
  await stop(publisher, "SIGKILL");
  assert.equal((await events().findOne({ _id: event._id })).state, "leased");
  const consumer = h.launch("consume");
  await milestone(consumer, "committed");
  await stop(consumer, "SIGKILL");
  const worker = h.launch("worker"),
    job = "bull:rentx-notifications:" + event._id + "-0";
  await until(
    async () => !!(await h.client.hget(job, "finishedOn")),
    "queue acknowledgement following worker restart",
    60000,
  );
  const n = await rows("notifications").countDocuments({ _id: event._id });
  assert.equal(n, 1);
  assert.equal((await events().findOne({ _id: event._id })).state, "done");
  await stop(worker);
  return {
    dispatcherKilledAfterEnqueue: true,
    consumerKilledAfterCommit: true,
    queueCompletionObserved: true,
    durableEvents: 1,
    notifications: n,
  };
}
export async function paymentChecks(h, v, user, other, owner) {
  const post = (path, actor, body, key) =>
    h.http("/api/" + path, {
      method: "POST",
      actor,
      body,
      headers: key ? { "x-idempotency-key": key } : {},
    });
  const first = expect(
    await post(
      "bookings",
      user,
      { vehicleId: v._id, ...dates(40) },
      "same-hold",
    ),
    201,
  ).booking;
  assert.equal(
    expect(
      await post(
        "bookings",
        user,
        { vehicleId: v._id, ...dates(40) },
        "same-hold",
      ),
      201,
    ).booking._id,
    first._id,
  );
  await vehicles().updateOne({ _id: v._id }, { $inc: { pricePerDay: 100 } });
  const order = expect(
    await post(
      "payments/create-order",
      user,
      { bookingId: first._id },
      "order-key",
    ),
    201,
  );
  assert.equal(order.amount, first.quote.total);
  assert.equal(
    expect(
      await post(
        "payments/create-order",
        user,
        { bookingId: first._id },
        "order-key",
      ),
      201,
    ).orderId,
    order.orderId,
  );
  expect(
    await post(
      "payments/create-order",
      other,
      { bookingId: first._id },
      "order-key",
    ),
    403,
  );
  const c = {
    id: "pay_local1",
    order_id: order.orderId,
    currency: "INR",
    amount: order.amount,
    status: "captured",
  };
  const send = (eventId, entity, mac) => {
    const raw = JSON.stringify(
      { event: "payment." + entity.status, payload: { payment: { entity } } },
      null,
      2,
    );
    return h.http("/api/payments/webhook", {
      method: "POST",
      raw,
      headers: {
        "x-razorpay-event-id": eventId,
        "x-razorpay-signature":
          mac ??
          createHmac("sha256", h.env.RAZORPAY_WEBHOOK_SECRET)
            .update(raw)
            .digest("hex"),
      },
    });
  };
  expect(await send("bad", c, "0".repeat(64)), 403);
  const duplicates = await Promise.all(
    Array.from({ length: 12 }, () => send("capture", c)),
  );
  duplicates.forEach((r) => expect(r, 200));
  expect(await send("duplicate-with-different-id", c), 200);
  expect(
    await send("late-failure", { ...c, id: "failed_1", status: "failed" }),
    200,
  );
  expect(await send("wrong-amount", { ...c, amount: 1 }), 202);
  const current = await bookings().findOne({ _id: new ObjectId(first._id) });
  assert.equal(current.paymentStatus, "paid");
  assert.equal(
    current.timeline.filter((t) => t.eventType === "PAYMENT_COMPLETED").length,
    1,
  );
  assert.equal(await inbox().countDocuments({ _id: "webhook/capture" }), 1);
  expect(
    await h.http("/api/bookings/" + first._id + "/confirm", {
      actor: owner,
      method: "PATCH",
    }),
    200,
  );
  const late = expect(
      await post("bookings", other, { vehicleId: v._id, ...dates(50) }),
      201,
    ).booking,
    ord = expect(
      await post("payments/create-order", other, { bookingId: late._id }),
      201,
    );
  await bookings().updateOne(
    { _id: new ObjectId(late._id) },
    { $set: { expiresAt: new Date(Date.now() - 1000) } },
  );
  const next = expect(
    await post("bookings", user, { vehicleId: v._id, ...dates(50) }),
    201,
  ).booking;
  expect(
    await send("late-capture", {
      ...c,
      id: "pay_late",
      order_id: ord.orderId,
      amount: ord.amount,
    }),
    200,
  );
  const old = await bookings().findOne({ _id: new ObjectId(late._id) });
  assert.equal(old.bookingStatus, "expired");
  assert.equal(old.paymentStatus, "refund_pending");
  assert.equal(
    (await bookings().findOne({ _id: new ObjectId(next._id) })).bookingStatus,
    "pending_payment",
  );
  await payments().updateMany(
    {},
    { $set: { nextCheck: new Date(Date.now() + 300000) } },
  );
  await payments().updateOne(
    { booking: old._id },
    { $set: { nextCheck: new Date(0) } },
  );
  const proc = h.launch("poll");
  assert.equal((await once(proc, "exit"))[0], 0);
  assert.equal(
    (await bookings().findOne({ _id: old._id })).paymentStatus,
    "refunded",
  );
  return {
    simultaneousDuplicates: duplicates.length,
    logicalCaptures: 1,
    receiptRows: 1,
    wrongAmount: "review",
    lateFailure: current.paymentStatus,
    lateCaptureReservation: old.bookingStatus,
    fixtureRefunds: await rows("lab_refunds").countDocuments(),
    immutablePrice: true,
  };
}
export async function assistantChecks(h, v, a, other, owner) {
  const filters = {
      city: v.city,
      ...dates(70),
      minSeats: 5,
      budgetRupees: 15000,
    },
    post = (url, actor, body) =>
      h.http("/api/assistant/" + url, { method: "POST", actor, body });
  const valid = expect(
    await post("search", a, { message: "valid fixture", filters }),
    200,
  );
  assert.equal(valid.mode, "provider");
  assert.equal(valid.options[0].vehicleId, String(v._id));
  const fallback = expect(
    await post("search", a, { message: "missing provider", filters }),
    200,
  );
  assert.equal(fallback.mode, "fallback");
  assert.equal(fallback.options[0].quote.total, valid.options[0].quote.total);
  assert.equal(
    expect(
      await post("search", a, { message: "invalid fixture", filters }),
      200,
    ).mode,
    "fallback",
  );
  assert.equal(
    expect(await post("search", a, { message: "missing provider" }), 200).stage,
    "clarify",
  );
  const p = expect(
      await post("proposals", a, { vehicleId: v._id, ...dates(70) }),
      201,
    ),
    path = "proposals/" + p.proposalId + "/approve",
    body = { approved: true, fingerprint: p.fingerprint };
  expect(await post(path, other, body), 404);
  expect(await post(path, owner, body), 403);
  expect(await post(path, null, body), 401);
  expect(await post(path, a, { ...body, approved: false }), 400);
  expect(await post(path, a, { ...body, fingerprint: "0".repeat(64) }), 409);
  assert.equal(await bookings().countDocuments({ vehicle: v._id }), 0);
  const rs = await Promise.all([post(path, a, body), post(path, a, body)]);
  assert.equal(expect(rs[0], 200).booking._id, expect(rs[1], 200).booking._id);
  assert.equal(await bookings().countDocuments({ vehicle: v._id }), 1);
  const changed = expect(
    await post("proposals", a, { vehicleId: v._id, ...dates(80) }),
    201,
  );
  await vehicles().updateOne({ _id: v._id }, { $inc: { pricePerDay: 1 } });
  expect(
    await post("proposals/" + changed.proposalId + "/approve", a, {
      ...body,
      fingerprint: changed.fingerprint,
    }),
    409,
  );
  await rows("agent_proposals").updateOne(
    { _id: new ObjectId(changed.proposalId) },
    { $set: { expiresAt: new Date(0) } },
  );
  expect(
    await post("proposals/" + changed.proposalId + "/approve", a, {
      ...body,
      fingerprint: changed.fingerprint,
    }),
    409,
  );
  return {
    provider: "deterministic fixtures",
    networkProviderCalls: 0,
    fallbackSearch: true,
    invalidToolRejected: true,
    deniedApprovalCases: 5,
    unauthorizedBookings: 0,
    concurrentApprovals: 2,
    approvedBookings: 1,
    changedPriceRejected: true,
    expiredProposalRejected: true,
  };
}
export async function rateCheck(h, v, u) {
  const rs = [];
  for (let i = 0; i < 12; i++)
    rs.push(
      await h.http("/api/bookings", {
        actor: u,
        method: "POST",
        body: { vehicleId: v._id, ...dates(90) },
        headers: { "x-idempotency-key": "one-hold" },
      }),
    );
  assert.deepEqual(
    rs.map((r) => r.status),
    [...Array(10).fill(201), 429, 429],
  );
  assert.deepEqual([...new Set(rs.map((r) => r.instance))].sort(), [
    "api1",
    "api2",
  ]);
  return {
    requests: 12,
    allowed: 10,
    rejected: 2,
    instances: ["api1", "api2"],
    rows: await bookings().countDocuments({ vehicle: v._id }),
  };
}
export async function races(h, v, u, owner) {
  for (const [cmd, code, labels, n] of [
    ["insert", 112, ["TransientTransactionError"], 100],
    ["commitTransaction", 91, ["UnknownTransactionCommitResult"], 110],
  ]) {
    await mongoose.connection.db
      .admin()
      .command({
        configureFailPoint: "failCommand",
        mode: { times: 1 },
        data: { failCommands: [cmd], errorCode: code, errorLabels: labels },
      });
    expect(
      await h.http("/api/bookings", {
        actor: u,
        method: "POST",
        body: { vehicleId: v._id, ...dates(n) },
      }),
      201,
    );
  }
  const body = { vehicleId: v._id, ...dates(120) };
  const [m, b] = await Promise.all([
    h.http("/api/bookings/maintenance", { actor: owner, method: "POST", body }),
    h.http("/api/bookings", { actor: u, method: "POST", body }),
  ]);
  assert.deepEqual([m.status, b.status].sort(), [201, 409]);
  expect(
    await h.http("/api/bookings", {
      actor: u,
      method: "POST",
      body: {
        vehicleId: v._id,
        pickupDate: body.returnDate,
        returnDate: dates(124).returnDate,
      },
    }),
    201,
  );
  return {
    transientWrite: true,
    uncertainCommit: true,
    adjacentInterval: true,
    maintenanceRace: [m.status, b.status],
  };
}
