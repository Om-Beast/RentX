import { bookings, vehicles } from "./reservations.js";
import { events } from "./events.js";
import { inbox, payments } from "./payments.js";
import { rows } from "./store.js";
export async function legacyTtl() {
  try {
    return (await bookings().indexes()).filter(
      (i) =>
        i.name &&
        Object.keys(i.key).length === 1 &&
        i.key.expiresAt === 1 &&
        i.expireAfterSeconds !== undefined,
    );
  } catch (e) {
    if (e instanceof Error && "code" in e && e.code === 26) return [];
    throw e;
  }
}
export async function indexes() {
  if ((await legacyTtl()).length)
    throw Error(
      "Preview the booking TTL migration with npm run migrate:holds before starting",
    );
  await Promise.all([
    bookings().createIndex(
      { user: 1, requestKey: 1 },
      {
        unique: true,
        partialFilterExpression: { requestKey: { $type: "string" } },
      },
    ),
    bookings().createIndex({ vehicle: 1, startDate: 1, endDate: 1 }),
    bookings().createIndex({ bookingStatus: 1, expiresAt: 1 }),
    events().createIndex({ state: 1, dueAt: 1 }),
    inbox().createIndex({ state: 1, dueAt: 1 }),
    payments().createIndex(
      { booking: 1 },
      {
        name: "one_engine_intent",
        unique: true,
        partialFilterExpression: { engineVersion: 1 },
      },
    ),
    payments().createIndex(
      { razorpayOrderId: 1 },
      { unique: true, sparse: true },
    ),
    payments().createIndex(
      { razorpayPaymentId: 1 },
      { unique: true, sparse: true },
    ),
    payments().createIndex({ status: 1, nextCheck: 1 }),
    rows("rate_windows").createIndex(
      { expiresAt: 1 },
      { expireAfterSeconds: 0 },
    ),
    rows("agent_proposals").createIndex(
      { garbageAfter: 1 },
      { expireAfterSeconds: 0 },
    ),
    vehicles().createIndex(
      { city: 1, listingStatus: 1, isAvailable: 1, pricePerDay: 1, _id: 1 },
      { name: "agent_city_price", collation: { locale: "en", strength: 2 } },
    ),
  ]);
}
