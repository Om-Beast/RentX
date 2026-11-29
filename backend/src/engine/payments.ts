import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import { z } from "zod";
import {
  AppError,
  AuthorizationError,
  ConflictError,
  NotFoundError,
  ValidationError,
} from "../utils/errors.js";
import { ObjectId, id, key, rows, tx } from "./store.js";
import { locked, record } from "./reservations.js";
import { holdStates, type Booking } from "./domain.js";
import {
  charge,
  refund,
  type Charge,
  type Refund,
  type Gateway,
} from "./gateway.js";
interface Payment {
  _id: ObjectId;
  booking: ObjectId;
  user: ObjectId;
  amount: number;
  currency: string;
  status: "creating" | "created" | "review" | "paid" | "failed" | "refunded";
  razorpayOrderId?: string;
  razorpayPaymentId?: string;
  createdAt: Date;
  updatedAt: Date;
  paidAt?: Date;
  nextCheck?: Date;
  engineVersion?: number;
  refundClaim?: string;
  refundDetails?: { refundId: string; refundAmount: number; refundedAt: Date };
}
type Payload =
  | { type: "payment.captured" | "payment.failed"; charge: Charge }
  | { type: "refund.processed"; refund: Refund }
  | { type: "ignored" };
interface Message {
  _id: string;
  fingerprint: string;
  payload: Payload;
  state: "pending" | "done" | "review";
  createdAt: Date;
  dueAt: Date;
  reason?: string;
}
export const payments = () => rows<Payment>("payments"),
  inbox = () => rows<Message>("payment_inbox");
function signature(bytes: string | Buffer, value: unknown, secret?: string) {
  if (!secret)
    throw new AppError("Verification unavailable", "PAYMENTS_UNAVAILABLE", 503);
  if (
    typeof value !== "string" ||
    !/^\w{64}$/.test(value) ||
    !/^[a-f0-9]+$/i.test(value) ||
    !timingSafeEqual(
      createHmac("sha256", secret).update(bytes).digest(),
      Buffer.from(value, "hex"),
    )
  )
    throw new AuthorizationError("Invalid payment signature");
}
const eligible = (b: Booking) =>
  holdStates.includes(b.bookingStatus) &&
  !!b.expiresAt &&
  b.expiresAt > new Date();
export async function createOrder(
  bookingId: unknown,
  user: ObjectId,
  rawKey: unknown,
  g: Gateway,
) {
  const booking = id(bookingId);
  const k = key(rawKey) ?? booking.toHexString();
  const { p, fresh } = await tx(async (s) => {
    const { b } = await locked(booking, s);
    if (!b.user.equals(user)) throw new AuthorizationError();
    if (!eligible(b)) throw new ConflictError("This hold cannot be paid");
    const keys = rows<{ _id: string; booking: ObjectId }>("payment_keys");
    const binding = await keys.findOneAndUpdate(
      { _id: String(user) + "/" + k },
      { $setOnInsert: { booking: b._id } },
      { session: s, upsert: true, returnDocument: "after" },
    );
    if (!binding?.booking.equals(b._id))
      throw new ConflictError("Payment key belongs to another booking");
    const prior = await payments().findOne(
      { booking: b._id },
      { session: s, sort: { createdAt: -1 } },
    );
    if (prior) return { p: prior, fresh: false };
    const amount = b.quote?.total ?? Math.round(b.totalAmount * 100);
    if (!Number.isSafeInteger(amount) || amount <= 0)
      throw new ConflictError("Booking price requires review");
    const now = new Date(),
      p: Payment = {
        _id: new ObjectId(),
        booking: b._id,
        user,
        amount: amount / 100,
        currency: "INR",
        status: "creating",
        createdAt: now,
        updatedAt: now,
        nextCheck: new Date(+now + 60000),
        engineVersion: 1,
      };
    await payments().insertOne(p, { session: s });
    return { p, fresh: true };
  });
  const amount = Math.round(p.amount * 100);
  if (fresh) {
    try {
      const receipt = String(p._id),
        o = await g.create(receipt, amount);
      if (
        o.amount !== amount ||
        o.receipt !== receipt ||
        o.currency !== p.currency
      )
        throw Error("Invalid order");
      await payments().updateOne(
        { _id: p._id, status: "creating" },
        {
          $set: {
            razorpayOrderId: o.id,
            status: "created",
            updatedAt: new Date(),
          },
        },
      );
      p.razorpayOrderId = o.id;
    } catch {
      await payments().updateOne(
        { _id: p._id, status: "creating" },
        { $set: { status: "review" } },
      );
      throw new AppError(
        "Order outcome is being reconciled",
        "ORDER_UNCERTAIN",
        503,
      );
    }
  }
  if (!p.razorpayOrderId)
    throw new ConflictError("Order is being reconciled", "ORDER_PENDING");
  return {
    orderId: p.razorpayOrderId,
    amount,
    currency: p.currency,
    isIdempotent: !fresh,
  };
}
export async function callback(body: unknown, user: ObjectId, g: Gateway) {
  const input = z
    .object({
      razorpayOrderId: z.string().min(1).max(100),
      razorpayPaymentId: z.string().min(1).max(100),
      razorpaySignature: z.string().length(64),
    })
    .safeParse(body);
  if (!input.success) throw new ValidationError("Missing payment details");
  const { razorpayOrderId, razorpayPaymentId, razorpaySignature } = input.data;
  const p = await payments().findOne({ razorpayOrderId, user });
  if (!p) throw new NotFoundError("Order not found");
  signature(
    razorpayOrderId + "|" + razorpayPaymentId,
    razorpaySignature,
    process.env.RAZORPAY_KEY_SECRET,
  );
  const captured = (await g.charges(razorpayOrderId)).find(
    (c) =>
      c.id === razorpayPaymentId &&
      c.order_id === razorpayOrderId &&
      c.status === "captured",
  );
  if (!captured) throw new ConflictError("Capture has not been confirmed");
  await observed({ type: "payment.captured", charge: captured });
  const final = await payments().findOne({ _id: p._id });
  if (final?.status !== "paid" || final.razorpayPaymentId !== razorpayPaymentId)
    throw new ConflictError("Payment requires review");
  return final;
}
export async function webhook(raw: Buffer, mac: unknown, eventId: unknown) {
  if (!Buffer.isBuffer(raw)) throw new ValidationError("Expected raw JSON");
  signature(raw, mac, process.env.RAZORPAY_WEBHOOK_SECRET);
  if (typeof eventId !== "string" || !/^[-\w.]{1,128}$/.test(eventId))
    throw new ValidationError("Invalid event ID");
  let body: unknown;
  try {
    body = JSON.parse(raw.toString());
  } catch {
    throw new ValidationError("Invalid JSON");
  }
  const msg = z
    .object({
      event: z.string(),
      payload: z.object({
        payment: z.object({ entity: z.unknown() }).optional(),
        refund: z.object({ entity: z.unknown() }).optional(),
      }),
    })
    .safeParse(body);
  if (!msg.success) throw new ValidationError("Invalid event");
  const { event, payload } = msg.data;
  let data: Payload = { type: "ignored" };
  if (event === "payment.captured" || event === "payment.failed") {
    const c = charge.safeParse(payload.payment?.entity);
    if (!c.success || event !== "payment." + c.data.status)
      throw new ValidationError("Invalid payment event");
    data = { type: event, charge: c.data };
  }
  if (event === "refund.processed") {
    const r = refund.safeParse(payload.refund?.entity);
    if (!r.success || r.data.status !== "processed")
      throw new ValidationError("Invalid refund");
    data = { type: event, refund: r.data };
  }
  return accept("webhook/" + eventId, digest(raw), data);
}
const digest = (value: string | Buffer) =>
  createHash("sha256").update(value).digest("hex");
export function observed(payload: Payload) {
  const fp = digest(JSON.stringify(payload));
  return accept("poll/" + fp, fp, payload);
}
async function accept(_id: string, fingerprint: string, payload: Payload) {
  const now = new Date(),
    m = await inbox().findOneAndUpdate(
      { _id },
      {
        $setOnInsert: {
          fingerprint,
          payload,
          state: "pending",
          createdAt: now,
          dueAt: now,
        },
      },
      {
        upsert: true,
        returnDocument: "after",
        writeConcern: { w: "majority" },
      },
    );
  if (m?.fingerprint !== fingerprint)
    throw new ConflictError("Event ID changed content");
  return processEvent(_id);
}
export function processEvent(_id: string) {
  return tx(async (s) => {
    const m = await inbox().findOne({ _id }, { session: s });
    if (!m || m.state !== "pending") return m?.state;
    async function finish(state: Message["state"], reason?: string) {
      await inbox().updateOne(
        { _id },
        {
          $set: {
            state,
            dueAt: new Date(Date.now() + 60000),
            ...(reason ? { reason } : {}),
          },
        },
        { session: s },
      );
      return state;
    }
    const data = m.payload;
    if (data.type === "ignored") return finish("done");
    const p = await payments().findOne(
      data.type === "refund.processed"
        ? { razorpayPaymentId: data.refund.payment_id }
        : { razorpayOrderId: data.charge.order_id },
      { session: s },
    );
    if (!p)
      return finish(
        Date.now() - +m.createdAt > 86400000 ? "review" : "pending",
        "Awaiting matching order or capture",
      );
    const { b } = await locked(p.booking, s);
    if (data.type === "refund.processed") {
      const r = data.refund;
      if (p.status === "refunded" && p.refundDetails?.refundId === r.id)
        return finish("done");
      if (
        p.status !== "paid" ||
        b.paymentStatus !== "refund_pending" ||
        r.currency !== p.currency ||
        r.amount !== Math.round((b.refundAmount ?? -1) * 100)
      )
        return finish("review", "Unexpected refund");
      await payments().updateOne(
        { _id: p._id },
        {
          $set: {
            status: "refunded",
            refundDetails: {
              refundId: r.id,
              refundAmount: r.amount / 100,
              refundedAt: new Date(),
            },
          },
        },
        { session: s },
      );
      b.paymentStatus = "refunded";
      await record(b, b.bookingStatus, "REFUND_PROCESSED", b.user, s);
      return finish("done");
    }
    const c = data.charge;
    if (c.currency !== p.currency || c.amount !== Math.round(p.amount * 100))
      return finish("review", "Amount or currency mismatch");
    if (p.status === "paid" || p.status === "refunded")
      return data.type === "payment.captured" && p.razorpayPaymentId !== c.id
        ? finish("review", "Second capture")
        : finish("done");
    if (data.type === "payment.failed") {
      if (p.status !== "failed") {
        await payments().updateOne(
          { _id: p._id },
          { $set: { status: "failed" } },
          { session: s },
        );
        b.paymentStatus = "failed";
        await record(b, b.bookingStatus, "PAYMENT_FAILED", b.user, s);
      }
      return finish("done");
    }
    const onTime = eligible(b);
    await payments().updateOne(
      { _id: p._id },
      { $set: { status: "paid", paidAt: new Date(), razorpayPaymentId: c.id } },
      { session: s },
    );
    b.paymentStatus = onTime ? "paid" : "refund_pending";
    if (!onTime) b.refundAmount = p.amount;
    await record(
      b,
      onTime
        ? "pending_owner_approval"
        : holdStates.includes(b.bookingStatus)
          ? "expired"
          : b.bookingStatus,
      onTime ? "PAYMENT_COMPLETED" : "LATE_CAPTURE_REFUND_DUE",
      b.user,
      s,
    );
    return finish("done");
  });
}
