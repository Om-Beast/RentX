import { setTimeout as wait } from "node:timers/promises";
import { AppError, ValidationError } from "../../utils/errors.js";
import logger from "../../utils/logger.js";
import { getBookingByIdService } from "./booking.service.js";

const perUser = new Map();
const open = new Set();

export function stopBookingStreams() {
  for (const controller of open) controller.abort();
}

export async function streamBooking(req, res) {
  const requested = req.get("last-event-id") ?? "0";
  if (!/^\d{1,6}$/.test(requested))
    throw new ValidationError("Invalid event cursor");
  let cursor = Number(requested);
  const actor = req.user._id.toString();
  if (open.size >= 32 || (perUser.get(actor) ?? 0) >= 2)
    throw new AppError("Too many open booking streams", "STREAM_LIMIT", 429);

  const closed = new AbortController();
  open.add(closed);
  perUser.set(actor, (perUser.get(actor) ?? 0) + 1);
  res.once("close", () => closed.abort());
  const load = () =>
    getBookingByIdService(req.params.id, req.user._id, req.user.role);
  try {
    let booking = await load();
    if (closed.signal.aborted) {
      if (!res.destroyed) res.sendStatus(503);
      return;
    }
    if (cursor > booking.timeline.length)
      throw new ValidationError("Event cursor exceeds booking history");

    res.set({
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-store, no-transform",
      "X-Accel-Buffering": "no",
    });
    res.flushHeaders();
    res.write("retry: 1500\n\n");
    const deadline = Date.now() + 55000;
    while (!closed.signal.aborted && Date.now() < deadline) {
      for (; cursor < booking.timeline.length; cursor++) {
        const entry = booking.timeline[cursor];
        const data = {
          type: entry.eventType,
          occurredAt: entry.createdAt,
          bookingStatus: booking.bookingStatus,
          paymentStatus: booking.paymentStatus,
          updatedAt: booking.updatedAt,
        };
        if (
          !res.write(
            "id: " +
              (cursor + 1) +
              "\nevent: booking\ndata: " +
              JSON.stringify(data) +
              "\n\n",
          )
        )
          return;
      }
      if (!res.write(": heartbeat\n\n")) return;
      await wait(4000, undefined, { signal: closed.signal });
      booking = await load();
    }
  } catch (e) {
    if (!res.headersSent) throw e;
    if (!closed.signal.aborted)
      logger.warn("BookingEvents", "STREAM_INTERRUPTED", {
        requestId: req.requestId,
        name: e.name,
      });
  } finally {
    open.delete(closed);
    const count = perUser.get(actor);
    if (count === 1) perUser.delete(actor);
    else perUser.set(actor, count - 1);
    if (res.headersSent && !res.writableEnded && !res.destroyed) res.end();
  }
}
