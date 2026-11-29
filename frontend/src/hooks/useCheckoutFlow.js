import { useState, useRef } from "react";
import { useNavigate } from "react-router-dom";
import { createPaymentOrder, verifyPaymentSignature } from "../api/payment.api";
import { loadRazorpayScript } from "../utils/razorpay.utils";
export function useCheckoutFlow() {
  const [processing, setProcessing] = useState(false),
    [error, setError] = useState(""),
    lock = useRef(false),
    navigate = useNavigate();
  async function pay(bookingId) {
    if (lock.current) return;
    lock.current = true;
    setProcessing(true);
    setError("");
    function finish(message = "") {
      lock.current = false;
      setProcessing(false);
      setError(message);
    }
    try {
      const { data } = await createPaymentOrder(bookingId, bookingId);
      if (!data.orderId || !data.keyId)
        throw Error("Payment gateway configuration is unavailable.");
      if (!(await loadRazorpayScript()))
        throw Error(
          "Could not open the payment gateway. Your hold can be resumed from My bookings.",
        );
      const gateway = new window.Razorpay({
        key: data.keyId,
        amount: data.amount,
        currency: data.currency,
        name: "RentX",
        order_id: data.orderId,
        handler: async (r) => {
          try {
            await verifyPaymentSignature({
              razorpayOrderId: r.razorpay_order_id,
              razorpayPaymentId: r.razorpay_payment_id,
              razorpaySignature: r.razorpay_signature,
            });
            finish();
            navigate("/booking-success/" + bookingId, { replace: true });
          } catch (e) {
            finish(e.message);
          }
        },
        modal: {
          ondismiss: () =>
            finish("Checkout closed. You can resume while the hold is active."),
        },
      });
      gateway.on("payment.failed", () =>
        finish("Payment failed. Check your booking before retrying."),
      );
      gateway.open();
    } catch (e) {
      finish(e.message);
    }
  }
  return { pay, processing, error };
}
