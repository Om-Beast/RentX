import { Router } from "express";
import { protect, authorize } from "../../middlewares/auth.middleware.js";
import {
  aiLimiter,
  bookingLimiter,
} from "../../middlewares/rateLimit.middleware.js";
import { search, prepare, approve } from "../../compiled/assistant.js";
export function assistantRoutes(planner) {
  const r = Router(),
    actor = (req) => ({ id: req.user._id, role: req.user.role });
  r.use(protect, authorize("CUSTOMER"));
  r.post("/search", aiLimiter, async (req, res) => {
    const abort = new AbortController();
    res.on("close", () => abort.abort());
    res.json(await search(req.body, planner, abort.signal));
  });
  r.post("/proposals", aiLimiter, async (req, res) =>
    res.status(201).json(await prepare(req.body, actor(req))),
  );
  r.post("/proposals/:id/approve", bookingLimiter, async (req, res) =>
    res.json({
      stage: "reserved",
      booking: await approve(req.params.id, req.body, actor(req)),
    }),
  );
  return r;
}
