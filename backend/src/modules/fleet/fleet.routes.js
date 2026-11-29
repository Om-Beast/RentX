import { Router } from "express";
import { planFleet } from "../../compiled/scheduling.js";
import { protect, authorize } from "../../middlewares/auth.middleware.js";
import { fleetPlanLimiter } from "../../middlewares/rateLimit.middleware.js";
export const fleetRoutes = Router();
fleetRoutes.post(
  "/plan",
  protect,
  authorize("FLEET_OWNER"),
  fleetPlanLimiter,
  async (req, res) => {
    res.json(await planFleet(req.body, req.user._id));
  },
);
