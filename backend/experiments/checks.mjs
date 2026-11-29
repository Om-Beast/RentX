import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { once } from "node:events";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import mongoose from "mongoose";
import { ObjectId, rows } from "../src/compiled/store.js";
import { bookings, vehicles } from "../src/compiled/reservations.js";
import { blocks } from "../src/compiled/domain.js";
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
  assert.ok(event.trace);
  const spans = (await readFile(join(h.dir, "process.log"), "utf8"))
    .split("\n")
    .flatMap((line) => {
      try {
        return [JSON.parse(line)];
      } catch {
        return [];
      }
    });
  assert.ok(
    spans.some(
      (s) =>
        s.event === "span" &&
        s.name === "worker.notify" &&
        s.traceId === event.trace.traceId &&
        s.parentSpanId === event.trace.spanId,
    ),
  );

  const next = expect(
    await h.http("/api/bookings", {
      actor: user,
      method: "POST",
      body: { vehicleId: vehicle._id, ...dates(22) },
    }),
    201,
  ).booking;
  const queued = await events().findOne({ booking: new ObjectId(next._id) });
  const secondPublisher = h.launch("publish");
  await milestone(secondPublisher, "enqueued");
  await stop(secondPublisher, "SIGKILL");
  assert.equal(
    await h.client.exists("bull:rentx-notifications:" + queued._id + "-0"),
    1,
  );
  // This Redis process belongs to the disposable experiment.
  await h.client.flushdb();
  const restarted = h.launch("worker");
  await until(
    async () => (await events().findOne({ _id: queued._id })).state === "done",
    "event to survive the loss of the Redis queue",
  );
  assert.equal(
    await rows("notifications").countDocuments({ _id: queued._id }),
    1,
  );

  const broken = {
    _id: new ObjectId(),
    booking: new ObjectId(next._id),
    recipient: user._id,
    kind: "UNSUPPORTED_TEST_EVENT",
    createdAt: new Date(),
    dueAt: new Date(),
    state: "pending",
    generation: 0,
    failures: 0,
  };
  await events().insertOne(broken);
  await until(
    async () => (await events().findOne({ _id: broken._id })).state === "dead",
    "consumer to exhaust bounded retry attempts",
  );
  const attempts = Number(
    await h.client.hget("bull:rentx-notifications:" + broken._id + "-0", "atm"),
  );
  assert.equal(attempts, 5);
  const replayPath =
    "/api/admin/operations/dead-letters/" + broken._id + "/replay";
  expect(await h.http(replayPath, { actor: user, method: "POST" }), 403);
  const administrator = await h.user("ADMIN");
  assert.ok(
    expect(
      await h.http("/api/admin/operations/dead-letters", {
        actor: administrator,
      }),
      200,
    ).some((e) => e._id === String(broken._id)),
  );
  // Repair the isolated fixture before the administrator replays it.
  await events().updateOne(
    { _id: broken._id },
    { $set: { kind: "PICKUP_REMINDER" } },
  );
  expect(
    await h.http(replayPath, { actor: administrator, method: "POST" }),
    200,
  );
  await until(
    async () => (await events().findOne({ _id: broken._id })).state === "done",
    "replayed event delivery",
  );
  assert.equal(
    await rows("notifications").countDocuments({ _id: broken._id }),
    1,
  );
  assert.equal((await events().findOne({ _id: broken._id })).generation, 1);
  await stop(restarted);
  return {
    dispatcherKilledAfterEnqueue: true,
    consumerKilledAfterCommit: true,
    queueCompletionObserved: true,
    firstEventNotifications: n,
    redisQueueResetRecovered: true,
    consumerAttemptsBeforeDeadLetter: attempts,
    unauthorizedReplayStatus: 403,
    adminReplayGeneration: 1,
    durableEvents: 3,
    notifications: n + 2,
    traceContinuedInWorker: true,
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
  const expiry = h.launch("expire");
  const exit = once(expiry, "exit");
  await milestone(expiry, "ready");
  expiry.send("start");
  const [lateCapture, expiryExit] = await Promise.all([
    send("late-capture", {
      ...c,
      id: "pay_late",
      order_id: ord.orderId,
      amount: ord.amount,
    }),
    exit,
  ]);
  expect(lateCapture, 200);
  assert.equal(expiryExit[0], 0);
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
    captureRacedExpiry: true,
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
    await mongoose.connection.db.admin().command({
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
  const range = dates(130);
  const create = (actor, selection, key) =>
    h.http("/api/bookings", {
      actor,
      method: "POST",
      body: { vehicleId: v._id, ...selection },
      headers: key ? { "x-idempotency-key": key } : {},
    });
  const overlap = {
    pickupDate: range.pickupDate + "T12:00:00Z",
    returnDate: dates(132).returnDate,
  };
  const original = expect(await create(u, range), 201).booking;
  const synced = await h.user();
  const partial = expect(await create(synced, overlap), 409);
  assert.equal(partial.error.code, "BOOKING_DATE_CONFLICT");
  const [cancel, contender] = await Promise.all([
    h.http("/api/bookings/" + original._id + "/cancel", {
      actor: u,
      method: "PATCH",
    }),
    create(synced, range),
  ]);
  expect(cancel, 200);
  assert.ok([201, 409].includes(contender.status));
  if (contender.status === 409) expect(await create(synced, range), 201);
  assert.equal(
    await bookings().countDocuments({
      vehicle: v._id,
      startDate: new Date(range.pickupDate),
      ...blocks(new Date()),
    }),
    1,
  );

  const restartRange = dates(135),
    restartKey = "api-restart-fixture";
  const stored = expect(
    await create(synced, restartRange, restartKey),
    201,
  ).booking;
  await h.apiPair(false);
  const readback = expect(
    await create(synced, restartRange, restartKey),
    201,
  ).booking;
  assert.equal(readback._id, stored._id);
  return {
    transientWrite: true,
    uncertainCommit: true,
    adjacentInterval: true,
    maintenanceRace: [m.status, b.status],
    partialOverlapRejected: true,
    cancelRaceThenOneBlockingRow: true,
    replaySurvivedApiRestart: true,
  };
}
