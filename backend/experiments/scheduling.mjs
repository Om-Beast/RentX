import assert from "node:assert/strict";
import { bookings, vehicles } from "../src/compiled/reservations.js";
import { dates, expect } from "./checks.mjs";

export async function schedulingCheck(h, owner) {
  const city = "PlannerCity",
    wide = await h.vehicle(owner, city),
    compact = await h.vehicle(owner, city);
  const outsideOwner = await h.user("FLEET_OWNER"),
    outside = await h.vehicle(outsideOwner, city);
  await vehicles().updateOne({ _id: compact._id }, { $set: { seats: 4 } });
  await vehicles().updateOne({ _id: outside._id }, { $set: { seats: 12 } });
  const window = dates(177),
    block = expect(
      await h.http("/api/bookings/maintenance", {
        actor: owner,
        method: "POST",
        body: { vehicleId: compact._id, ...window },
      }),
      201,
    ).booking;
  const requests = Array.from({ length: 4 }, (_, i) => [
    { requestId: "Flexible " + i, city, minSeats: 4, ...dates(171 + 2 * i) },
    {
      requestId: "Large " + i,
      city,
      minSeats: 7,
      priority: 1,
      ...dates(171 + 2 * i),
    },
  ]).flat();
  requests.push({
    requestId: "Outside fleet",
    city,
    minSeats: 10,
    priority: 2,
    ...dates(171),
  });
  const path = "/api/fleet/plan",
    request = (strategy, actor = owner) =>
      h.http(path, { method: "POST", actor, body: { strategy, requests } });
  expect(await request("first-fit", await h.user()), 403);
  const byId = new Map([
    [String(wide._id), 7],
    [String(compact._id), 4],
  ]);
  function score(data) {
    const demand = new Map(requests.map((r) => [r.requestId, r])),
      seen = new Map([
        [
          String(compact._id),
          [[+new Date(block.startDate), +new Date(block.endDate)]],
        ],
      ]);
    let hours = 0,
      violations = 0;
    for (const a of data.assignments) {
      const r = demand.get(a.requestId),
        start = +new Date(a.pickupDate),
        end = +new Date(a.returnDate),
        busy = seen.get(a.vehicleId) ?? [];
      if (
        !r ||
        !byId.has(a.vehicleId) ||
        byId.get(a.vehicleId) < r.minSeats ||
        start !== +new Date(r.pickupDate) ||
        end !== +new Date(r.returnDate) ||
        busy.some(([s, e]) => s < end && e > start)
      )
        violations++;
      busy.push([start, end]);
      seen.set(a.vehicleId, busy);
      hours += (end - start) / 3600000;
    }
    assert.equal(violations, 0);
    assert.equal(data.inventoryCount, 2);
    assert.equal(data.existingBlocks.length, 1);
    assert.ok(data.waitlist.some((a) => a.requestId === "Outside fleet"));
    return {
      fulfilled: data.assignments.length,
      waitlisted: data.waitlist.length,
      allocatedHours: hours,
      utilization: hours / (14 * 24),
      violations,
      algorithmMs: data.planningTimeMs,
    };
  }
  const baseline = score(expect(await request("first-fit"), 200)),
    constrained = score(expect(await request("most-constrained"), 200));
  assert.equal(baseline.fulfilled, 4);
  assert.equal(constrained.fulfilled, 7);
  assert.equal(
    await bookings().countDocuments({
      vehicle: { $in: [wide._id, compact._id, outside._id] },
    }),
    1,
  );
  return {
    requests: requests.length,
    availableFleetHours: 336,
    baseline,
    constrained,
    additionalBookingWrites: 0,
    unauthorizedStatus: 403,
  };
}
