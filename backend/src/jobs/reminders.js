import { bookings } from "../compiled/reservations.js";
import { tx } from "../compiled/store.js";
import { emit } from "../compiled/events.js";

export async function reminders() {
  const start = new Date();
  start.setUTCHours(24, 0, 0, 0);
  const end = new Date(+start + 86400000);
  for (const [status, field, kind] of [
    ["confirmed", "startDate", "PICKUP_REMINDER"],
    ["active", "endDate", "RETURN_REMINDER"],
  ]) {
    const filter = {
      bookingStatus: status,
      [field]: { $gte: start, $lt: end },
      reminders: { $ne: kind },
    };
    const upcoming = await bookings()
      .find(filter)
      .project({ _id: 1 })
      .limit(20)
      .toArray();
    for (const { _id } of upcoming) {
      await tx(async (session) => {
        const booking = await bookings().findOneAndUpdate(
          { _id, ...filter },
          { $addToSet: { reminders: kind } },
          { session },
        );
        if (booking) await emit(session, _id, booking.user, kind);
      });
    }
  }
}
