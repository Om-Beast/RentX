import {
  ConflictError,
  AuthorizationError,
  NotFoundError,
  ValidationError,
} from "../utils/errors.js";
import {
  id,
  key,
  ObjectId,
  rows,
  tx,
  type ClientSession,
  type Actor,
} from "./store.js";
import {
  blocks,
  holdStates,
  interval,
  price,
  transition,
  type Action,
  type Booking,
  type Price,
  type Vehicle,
  type State,
} from "./domain.js";
import { emit } from "./events.js";
export const bookings = () => rows<Booking>("bookings"),
  vehicles = () => rows<Vehicle>("vehicles");
export type Selection = {
  vehicleId: string;
  pickupDate: string;
  returnDate: string;
};
export async function lockVehicle(vehicle: ObjectId, s: ClientSession) {
  const v = await vehicles().findOneAndUpdate(
    { _id: vehicle },
    { $inc: { reservationVersion: 1 } },
    { session: s, returnDocument: "after" },
  );
  if (!v) throw new NotFoundError("Vehicle not found");
  return v;
}
export function checkListing(v: Vehicle) {
  if (!v.isAvailable || v.listingStatus !== "active")
    throw new ConflictError("Vehicle unavailable", "VEHICLE_UNAVAILABLE");
}
export async function available(
  vehicle: ObjectId,
  start: Date,
  end: Date,
  s?: ClientSession,
) {
  return !(await bookings().findOne(
    {
      vehicle,
      startDate: { $lt: end },
      endDate: { $gt: start },
      ...blocks(new Date()),
    },
    { session: s, projection: { _id: 1 } },
  ));
}
export async function hold(
  s: ClientSession,
  sel: Selection,
  actor: Actor,
  opts: { key?: string; expected?: Price; maintenance?: boolean } = {},
) {
  if (!sel) throw new ValidationError("Select a vehicle and interval");
  const { start, end } = interval(sel.pickupDate, sel.returnDate),
    v = await lockVehicle(id(sel.vehicleId), s);
  if (
    opts.maintenance
      ? !v.owner.equals(actor.id) && actor.role !== "ADMIN"
      : actor.role !== "CUSTOMER"
  )
    throw new AuthorizationError();
  if (opts.key) {
    const prior = await bookings().findOne(
      { user: actor.id, requestKey: opts.key },
      { session: s },
    );
    if (prior) {
      if (
        !prior.vehicle.equals(v._id) ||
        +prior.startDate !== +start ||
        +prior.endDate !== +end ||
        (prior.bookingStatus === "maintenance") !== !!opts.maintenance
      )
        throw new ConflictError(
          "Request key belongs to a different reservation",
        );
      return prior;
    }
  }
  if (!opts.maintenance) checkListing(v);
  if (!(await available(v._id, start, end, s)))
    throw new ConflictError(
      "Vehicle is already booked for these dates",
      "BOOKING_DATE_CONFLICT",
    );
  const quote = price(v, start, end);
  if (
    opts.expected &&
    (Object.keys(quote) as (keyof Price)[]).some(
      (k) => quote[k] !== opts.expected![k],
    )
  )
    throw new ConflictError("Review the updated quote", "QUOTE_CHANGED");
  const now = new Date(),
    kind = opts.maintenance ? "MAINTENANCE_SCHEDULED" : "BOOKING_CREATED";
  const b: Booking = {
    _id: new ObjectId(),
    user: actor.id,
    vehicle: v._id,
    startDate: start,
    endDate: end,
    quote,
    bookingStatus: opts.maintenance ? "maintenance" : "pending_payment",
    paymentStatus: "pending",
    expiresAt: opts.maintenance ? null : new Date(+now + 1800000),
    ...(opts.key ? { requestKey: opts.key } : {}),
    rentalDays: quote.days,
    baseAmount: quote.base / 100,
    gstAmount: quote.gst / 100,
    platformFee: quote.fee / 100,
    securityDeposit: quote.deposit / 100,
    totalAmount: quote.total / 100,
    createdAt: now,
    updatedAt: now,
    timeline: [{ eventType: kind, createdAt: now, actor: actor.id }],
  };
  await bookings().insertOne(b, { session: s });
  await emit(s, b._id, v.owner, kind);
  return b;
}
export function reserve(
  sel: Selection,
  actor: Actor,
  requestKey?: string,
  maintenance = false,
) {
  const k = key(requestKey);
  return tx((s) => hold(s, sel, actor, { key: k, maintenance }));
}
export async function locked(booking: ObjectId, s: ClientSession) {
  const b = await bookings().findOne({ _id: booking }, { session: s });
  if (!b) throw new NotFoundError("Booking not found");
  return { b, v: await lockVehicle(b.vehicle, s) };
}
export async function record(
  b: Booking,
  state: State,
  event: string,
  recipient: ObjectId,
  s: ClientSession,
  actor?: ObjectId,
) {
  b.bookingStatus = state;
  b.updatedAt = new Date();
  if (!holdStates.includes(state)) b.expiresAt = null;
  const entry = {
    eventType: event,
    createdAt: b.updatedAt,
    ...(actor ? { actor } : {}),
  };
  b.timeline.push(entry);
  const {
    bookingStatus,
    paymentStatus,
    expiresAt,
    updatedAt,
    refundAmount,
    cancelledBy,
    cancelledAt,
  } = b;
  await bookings().updateOne(
    { _id: b._id },
    {
      $set: {
        bookingStatus,
        paymentStatus,
        expiresAt,
        updatedAt,
        ...(refundAmount !== undefined ? { refundAmount } : {}),
        ...(cancelledAt ? { cancelledAt, cancelledBy } : {}),
      },
      $push: { timeline: entry },
    },
    { session: s },
  );
  await emit(s, b._id, recipient, event);
  return b;
}
export function change(bookingId: string, actor: Actor, action: Action) {
  return tx(async (s) => {
    const { b, v } = await locked(id(bookingId), s),
      manager = v.owner.equals(actor.id) || actor.role === "ADMIN";
    if (!manager && !(action === "cancel" && b.user.equals(actor.id)))
      throw new AuthorizationError();
    if (manager && b.bookingStatus === "maintenance" && action === "cancel")
      return record(
        b,
        "cancelled",
        "MAINTENANCE_CANCELLED",
        b.user,
        s,
        actor.id,
      );
    const rule = transition(b.bookingStatus, action);
    if (
      action === "pickup" &&
      (b.startDate > new Date() || b.endDate <= new Date())
    )
      throw new ConflictError("Outside the pickup period");
    if (["cancel", "reject"].includes(action)) {
      b.cancelledBy = actor.id;
      b.cancelledAt = new Date();
      if (b.paymentStatus === "paid") {
        const hours = (+b.startDate - Date.now()) / 36e5;
        const fraction = manager || hours >= 48 ? 1 : hours >= 24 ? 0.5 : 0;
        b.refundAmount =
          Math.round(
            100 * (b.securityDeposit + fraction * (b.baseAmount + b.gstAmount)),
          ) / 100;
        if (b.refundAmount > 0) b.paymentStatus = "refund_pending";
        await rows("payments").updateOne(
          { booking: b._id, status: "paid" },
          { $set: { nextCheck: new Date() } },
          { session: s },
        );
      }
    }
    return record(b, rule.to, rule.event, b.user, s, actor.id);
  });
}
export async function expire() {
  const due = await bookings()
    .find({
      bookingStatus: { $in: holdStates },
      expiresAt: { $type: "date", $lte: new Date() },
    })
    .project<{ _id: ObjectId }>({ _id: 1 })
    .limit(40)
    .toArray();
  for (const row of due)
    await tx(async (s) => {
      const { b } = await locked(row._id, s);
      if (
        holdStates.includes(b.bookingStatus) &&
        b.expiresAt &&
        b.expiresAt <= new Date()
      )
        await record(b, "expired", "BOOKING_EXPIRED", b.user, s);
    });
}
