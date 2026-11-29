import { payments, inbox, observed, processEvent } from "./payments.js";
import { bookings } from "./reservations.js";
import type { Gateway } from "./gateway.js";
export async function reconcile(provider: () => Gateway) {
  const now = new Date();
  for (const m of await inbox()
    .find({ state: "pending", dueAt: { $lte: now } })
    .sort({ dueAt: 1 })
    .limit(20)
    .toArray())
    await processEvent(m._id);
  const p = await payments().findOneAndUpdate(
    {
      status: { $in: ["creating", "created", "review", "failed", "paid"] },
      $or: [{ nextCheck: { $lte: now } }, { nextCheck: { $exists: false } }],
    },
    { $set: { nextCheck: new Date(+now + 60000) } },
    { sort: { nextCheck: 1 }, returnDocument: "after" },
  );
  if (!p) return;
  const b = await bookings().findOne({ _id: p.booking });
  if (!b) return;
  if (p.status === "paid" && b.paymentStatus !== "refund_pending") {
    await payments().updateOne(
      { _id: p._id },
      { $set: { nextCheck: new Date(+now + 3600000) } },
    );
    return;
  }
  const g = provider();
  if (!p.razorpayOrderId) {
    const receipt = String(p._id),
      orders = (await g.orders(receipt)).filter(
        (o) =>
          o.receipt === receipt &&
          o.amount === Math.round(p.amount * 100) &&
          o.currency === p.currency,
      );
    if (orders.length === 1)
      await payments().updateOne(
        { _id: p._id, razorpayOrderId: { $exists: false } },
        {
          $set: {
            razorpayOrderId: orders[0]!.id,
            status: "created",
            nextCheck: now,
          },
        },
      );
    return;
  }
  if (p.status !== "paid") {
    for (const c of await g.charges(p.razorpayOrderId))
      if (
        c.order_id === p.razorpayOrderId &&
        (c.status === "failed" || c.status === "captured")
      )
        await observed({
          type: c.status === "failed" ? "payment.failed" : "payment.captured",
          charge: c,
        });
    return;
  }
  const ref = p.razorpayPaymentId,
    amount = Math.round((b.refundAmount ?? 0) * 100);
  if (!ref || amount <= 0 || amount > Math.round(p.amount * 100)) return;
  const existing = await g.refunds(ref);
  if (existing.length) {
    for (const r of existing)
      if (r.payment_id === ref && r.status === "processed")
        await observed({ type: "refund.processed", refund: r });
    return;
  }
  if (p.refundClaim) return;
  const receipt = "refund-" + p._id;
  const claim = await payments().updateOne(
    { _id: p._id, refundClaim: { $exists: false } },
    { $set: { refundClaim: receipt } },
  );
  if (!claim.modifiedCount) return;
  const r = await g.refund(ref, amount, receipt);
  if (r.payment_id === ref && r.status === "processed")
    await observed({ type: "refund.processed", refund: r });
}
