import { Router } from "express";
import { protect, authorize } from "../../middlewares/auth.middleware.js";
import { paymentLimiter } from "../../middlewares/rateLimit.middleware.js";
import {
  createOrder,
  webhook,
  callback,
  payments,
} from "../../compiled/payments.js";
import { id } from "../../compiled/store.js";
import { razorpay } from "../../compiled/gateway.js";
import { NotFoundError } from "../../utils/errors.js";
export function paymentRoutes(provider = razorpay) {
  const r = Router();
  r.post(
    "/create-order",
    protect,
    authorize("CUSTOMER"),
    paymentLimiter,
    async (req, res) =>
      res
        .status(201)
        .json({
          success: true,
          keyId: process.env.RAZORPAY_KEY_ID,
          ...(await createOrder(
            req.body.bookingId,
            req.user._id,
            req.get("x-idempotency-key"),
            provider(),
          )),
        }),
  );
  r.post(
    "/verify",
    protect,
    authorize("CUSTOMER"),
    paymentLimiter,
    async (req, res) => {
      const p = await callback(req.body, req.user._id, provider());
      res.json({ success: true, paymentId: p._id, status: p.status });
    },
  );
  r.post("/webhook", async (req, res) => {
    const state = await webhook(
      req.body,
      req.get("x-razorpay-signature"),
      req.get("x-razorpay-event-id"),
    );
    res.status(state === "done" ? 200 : 202).json({ accepted: true, state });
  });
  r.get("/bookings/:id/invoice", protect, async (req, res) => {
    const p = await payments().findOne({
      booking: id(req.params.id),
      user: req.user._id,
      status: { $in: ["paid", "refunded"] },
    });
    if (!p) throw new NotFoundError("Payment receipt not found");
    res
      .attachment("rentx-" + p.booking + ".txt")
      .type("text/plain")
      .send(
        [
          "RentX sandbox payment receipt",
          "Booking " + p.booking,
          "Gateway payment " + p.razorpayPaymentId,
          "Amount INR " + p.amount.toFixed(2),
          "Status " + p.status,
        ].join("\n"),
      );
  });
  return r;
}
export default paymentRoutes();
