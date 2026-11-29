import { ValidationError, ConflictError } from "../utils/errors.js";
import { type ObjectId } from "./store.js";
export type State =
  | "pending_payment"
  | "payment_pending"
  | "pending_owner_approval"
  | "confirmed"
  | "active"
  | "completed"
  | "cancelled"
  | "rejected"
  | "expired"
  | "maintenance"
  | "refunded"
  | "refund_pending";
export interface Vehicle {
  _id: ObjectId;
  owner: ObjectId;
  city: string;
  name: string;
  type?: string;
  pricePerDay: number;
  securityDeposit?: number;
  seats: number;
  transmission: string;
  listingStatus: string;
  isAvailable: boolean;
  reservationVersion?: number;
}
export interface Price {
  version: 1;
  currency: "INR";
  days: number;
  base: number;
  gst: number;
  fee: number;
  deposit: number;
  total: number;
}
export interface Booking {
  _id: ObjectId;
  vehicle: ObjectId;
  user: ObjectId;
  startDate: Date;
  endDate: Date;
  bookingStatus: State;
  paymentStatus: "pending" | "paid" | "failed" | "refund_pending" | "refunded";
  expiresAt: Date | null;
  quote?: Price;
  requestKey?: string;
  totalAmount: number;
  baseAmount: number;
  gstAmount: number;
  platformFee: number;
  securityDeposit: number;
  rentalDays: number;
  timeline: { eventType: string; createdAt: Date; actor?: ObjectId }[];
  createdAt: Date;
  updatedAt: Date;
  cancelledBy?: ObjectId;
  cancelledAt?: Date;
  refundAmount?: number;
}
export const holdStates: State[] = ["pending_payment", "payment_pending"];
export const blocks = (now: Date) => ({
  $or: [
    {
      bookingStatus: {
        $in: [
          "pending_owner_approval",
          "active",
          "confirmed",
          "maintenance",
        ] as State[],
      },
    },
    {
      bookingStatus: { $in: holdStates },
      $or: [{ expiresAt: { $gt: now } }, { expiresAt: null }],
    },
  ],
});
function date(value: unknown) {
  if (
    typeof value !== "string" ||
    !/^\d{4}-\d\d-\d\d(?:T\d\d:\d\d:\d\d(?:\.\d{1,3})?(?:Z|[+-]\d\d:\d\d))?$/.test(
      value,
    )
  )
    throw new ValidationError("Supply a date or a timestamp with a timezone");
  const day = value.slice(0, 10),
    d = new Date(day),
    result = new Date(value);
  if (
    !Number.isFinite(+d) ||
    !Number.isFinite(+result) ||
    d.toISOString().slice(0, 10) !== day
  )
    throw new ValidationError("Invalid calendar date");
  return result;
}
export function interval(pickup: unknown, dropoff: unknown, now = new Date()) {
  const start = date(pickup),
    end = date(dropoff);
  if (start < now || end <= start || +end - +start > 366 * 86400000)
    throw new ValidationError(
      "Choose a future rental from one instant to at most 366 days later",
    );
  return { start, end };
}
export function price(
  v: Pick<Vehicle, "pricePerDay" | "securityDeposit">,
  start: Date,
  end: Date,
): Price {
  const days = Math.ceil((+end - +start) / 86400000),
    base = Math.round(v.pricePerDay * 100) * days,
    gst = Math.round((base * 18) / 100),
    fee = 9900,
    deposit = Math.round((v.securityDeposit ?? 1000) * 100),
    total = base + gst + fee + deposit;
  if (
    base <= 0 ||
    deposit < 0 ||
    !Number.isSafeInteger(total) ||
    total > 10000000000
  )
    throw new ValidationError("Invalid booking price");
  return { version: 1, currency: "INR", days, base, gst, fee, deposit, total };
}
const rules = {
  cancel: {
    from: [
      "pending_payment",
      "payment_pending",
      "pending_owner_approval",
      "confirmed",
    ],
    to: "cancelled",
    event: "BOOKING_CANCELLED",
  },
  confirm: {
    from: ["pending_owner_approval"],
    to: "confirmed",
    event: "BOOKING_APPROVED",
  },
  reject: {
    from: ["pending_owner_approval"],
    to: "rejected",
    event: "BOOKING_REJECTED",
  },
  pickup: { from: ["confirmed"], to: "active", event: "VEHICLE_PICKED_UP" },
  return: { from: ["active"], to: "completed", event: "BOOKING_COMPLETED" },
} satisfies Record<string, { from: State[]; to: State; event: string }>;
export type Action = keyof typeof rules;
export function transition(state: State, action: Action) {
  const rule: { from: State[]; to: State; event: string } = rules[action];
  if (!rule.from.includes(state))
    throw new ConflictError(
      "Invalid booking transition",
      "INVALID_STATUS_TRANSITION",
    );
  return rule;
}
