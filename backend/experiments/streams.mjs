import assert from "node:assert/strict";
import { dates, expect } from "./checks.mjs";

async function firstEvent(h, id, actor, cursor) {
  const stop = new AbortController();
  const respond = await fetch(h.base + "/api/bookings/" + id + "/events", {
    signal: AbortSignal.any([stop.signal, AbortSignal.timeout(8500)]),
    headers: {
      authorization: "Bearer " + actor.token,
      ...(cursor ? { "last-event-id": String(cursor) } : {}),
    },
  });
  assert.equal(respond.status, 200);
  assert.match(respond.headers.get("content-type"), /^text\/event-stream/);
  const reader = respond.body.pipeThrough(new TextDecoderStream()).getReader();
  try {
    let data = "";
    while (!/id: \d+\nevent: booking\ndata: [^\n]+\n\n/.test(data)) {
      const r = await reader.read();
      assert.equal(r.done, false);
      data += r.value;
    }
    const m = /id: (\d+)\nevent: booking\ndata: ([^\n]+)\n\n/.exec(data);
    return {
      id: Number(m[1]),
      event: JSON.parse(m[2]),
      instance: respond.headers.get("x-rentx-instance"),
    };
  } finally {
    stop.abort();
    reader.releaseLock();
  }
}

export async function streamCheck(h, owner, customer, other) {
  const vehicle = await h.vehicle(owner, "EventsCity");
  const booking = expect(
    await h.http("/api/bookings", {
      actor: customer,
      method: "POST",
      body: { vehicleId: vehicle._id, ...dates(210) },
    }),
    201,
  ).booking;
  const url = "/api/bookings/" + booking._id;
  const denied = await h.http(url + "/events", { actor: other });
  expect(denied, 403);
  const created = await firstEvent(h, booking._id, customer);
  assert.equal(created.id, 1);
  assert.equal(created.event.type, "BOOKING_CREATED");
  assert.equal(Object.hasOwn(created.event, "actor"), false);
  expect(
    await h.http(url + "/cancel", { actor: customer, method: "PATCH" }),
    200,
  );
  // Nginx uses both upstreams. Try consecutive resumptions until one hits the other API.
  let replay = await firstEvent(h, booking._id, customer, created.id);
  if (replay.instance === created.instance)
    replay = await firstEvent(h, booking._id, customer, created.id);
  assert.ok(replay.instance && replay.instance !== created.instance);
  assert.equal(replay.id, 2);
  assert.equal(replay.event.bookingStatus, "cancelled");
  return {
    unauthorizedStatus: denied.status,
    initialInstance: created.instance,
    resumedInstance: replay.instance,
    replayedEventId: replay.id,
    replayedStatus: replay.event.bookingStatus,
  };
}
