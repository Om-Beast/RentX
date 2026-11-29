import { api } from "../context/AuthContext";
export const createBooking = (selection, key) =>
  api.post("/api/bookings", selection, {
    headers: { "x-idempotency-key": key },
  });
export const createPaymentOrder = (bookingId, key) =>
  api.post(
    "/api/payments/create-order",
    { bookingId },
    { headers: { "x-idempotency-key": key } },
  );
export const verifyPaymentSignature = (body) =>
  api.post("/api/payments/verify", body);
