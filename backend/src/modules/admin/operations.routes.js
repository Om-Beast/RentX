import { Router } from "express";
import { protect, authorize } from "../../middlewares/auth.middleware.js";
import { events } from "../../compiled/events.js";
import { replay } from "../../compiled/dispatch.js";
import { inbox, payments } from "../../compiled/payments.js";
export const operations = Router();
operations.use(protect, authorize("ADMIN"));
operations.get("/dead-letters", async (_req, res) =>
  res.json(await events().find({ state: "dead" }).limit(50).toArray()),
);
operations.post("/dead-letters/:id/replay", async (req, res) =>
  res.json(await replay(req.params.id, req.user._id)),
);
operations.get("/payment-review", async (_req, res) =>
  res.json({
    orders: await payments().find({ status: "review" }).limit(50).toArray(),
    webhooks: await inbox()
      .find({ state: "review" })
      .project({ payload: 0 })
      .limit(50)
      .toArray(),
    refunds: await payments()
      .find({ refundClaim: { $exists: true }, status: "paid" })
      .limit(50)
      .toArray(),
  }),
);
