import { ipKeyGenerator } from "express-rate-limit";
import { rate } from "../compiled/redis.js";
const minute = 60000;
function limiter(scope, max, ms, policy) {
  return async (req, res, next) => {
    if (process.env.NODE_ENV === "test" && !process.env.REDIS_URL)
      return next();
    const who = req.user?._id.toString() ?? ipKeyGenerator(req.ip);
    if (await rate(scope, who, ms, max, policy)) return next();
    res
      .set("Retry-After", String(Math.ceil((ms - (Date.now() % ms)) / 1000)))
      .status(429)
      .json({
        success: false,
        error: {
          code: "RATE_LIMIT_EXCEEDED",
          message: "Please retry after this window",
          requestId: req.requestId,
        },
      });
  };
}
export const loginLimiter = limiter("login", 5, 15 * minute, "sensitive"),
  registerLimiter = limiter("register", 3, 60 * minute, "sensitive"),
  bookingLimiter = limiter("booking", 10, 60 * minute, "booking"),
  paymentLimiter = limiter("payment", 10, 15 * minute, "sensitive"),
  aiLimiter = limiter("assistant", 20, 60 * minute, "sensitive"),
  fleetPlanLimiter = limiter("fleet-plan", 30, 15 * minute, "sensitive"),
  generalLimiter = limiter(
    "public",
    Number(process.env.PUBLIC_RATE_MAX ?? 200),
    15 * minute,
    "public",
  );
