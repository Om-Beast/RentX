import { z } from "zod";
import { AppError } from "../utils/errors.js";
export const order = z.object({
  id: z.string(),
  receipt: z.string().nullable().optional(),
  currency: z.string(),
  amount: z.number().int(),
});
export const charge = z.object({
  id: z.string(),
  order_id: z.string(),
  amount: z.number().int().nonnegative(),
  currency: z.string(),
  status: z.string(),
});
export const refund = z.object({
  id: z.string(),
  payment_id: z.string(),
  amount: z.number().int().nonnegative(),
  currency: z.string(),
  status: z.string(),
});
export type Charge = z.infer<typeof charge>;
export type Refund = z.infer<typeof refund>;
type Order = z.infer<typeof order>;
export interface Gateway {
  create(receipt: string, amount: number): Promise<Order>;
  orders(receipt: string): Promise<Order[]>;
  charges(orderId: string): Promise<Charge[]>;
  refunds(payment: string): Promise<Refund[]>;
  refund(payment: string, amount: number, receipt: string): Promise<Refund>;
}
export function razorpay(): Gateway {
  const key = process.env.RAZORPAY_KEY_ID,
    secret = process.env.RAZORPAY_KEY_SECRET;
  if (!key?.startsWith("rzp_test_") || !secret)
    throw new AppError(
      "Razorpay test credentials required",
      "PAYMENTS_UNAVAILABLE",
      503,
    );
  async function call(path: string, data?: object): Promise<unknown> {
    try {
      const response = await fetch("https://api.razorpay.com/v1/" + path, {
        method: data ? "POST" : "GET",
        signal: AbortSignal.timeout(4000),
        headers: {
          authorization:
            "Basic " + Buffer.from(key + ":" + secret).toString("base64"),
          "content-type": "application/json",
        },
        body: data ? JSON.stringify(data) : undefined,
      });
      if (!response.ok) throw new Error("Unexpected provider status");
      return await response.json();
    } catch {
      throw new AppError(
        "Payment provider unavailable",
        "PROVIDER_UNAVAILABLE",
        503,
      );
    }
  }
  return {
    create: async (receipt, amount) =>
      order.parse(await call("orders", { receipt, amount, currency: "INR" })),
    orders: async (receipt) =>
      z
        .object({ items: z.array(order) })
        .parse(await call("orders?receipt=" + encodeURIComponent(receipt)))
        .items,
    charges: async (ref) =>
      z
        .object({ items: z.array(charge) })
        .parse(await call("orders/" + encodeURIComponent(ref) + "/payments"))
        .items,
    refunds: async (ref) =>
      z
        .object({ items: z.array(refund) })
        .parse(await call("payments/" + encodeURIComponent(ref) + "/refunds"))
        .items,
    refund: async (ref, amount, receipt) =>
      refund.parse(
        await call("payments/" + encodeURIComponent(ref) + "/refund", {
          amount,
          receipt,
        }),
      ),
  };
}
