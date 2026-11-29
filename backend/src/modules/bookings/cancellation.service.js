const CANCELLATION_POLICY = Object.freeze({
  FULL_REFUND_HOURS: 48,
  PARTIAL_REFUND_HOURS: 24,
  PARTIAL_REFUND_PERCENT: 0.5,
});

/**
 * Determine the refund amount for a cancellation.
 * Returns { refundAmount, refundPercent, policy }
 */
export function determineRefund(booking, cancellerRole) {
  // Owner/admin cancellations always get full refund
  if (cancellerRole === "ADMIN" || cancellerRole === "FLEET_OWNER") {
    return {
      refundAmount: booking.totalAmount - booking.platformFee,
      refundPercent: 100,
      policy: "OWNER_ADMIN_CANCELLATION_FULL_REFUND",
    };
  }

  const now = new Date();
  const pickupTime = new Date(booking.startDate);
  const hoursUntilPickup = (pickupTime - now) / (1000 * 60 * 60);

  // Security deposit always refunded in all customer cases
  const depositRefund = booking.securityDeposit;

  if (hoursUntilPickup >= CANCELLATION_POLICY.FULL_REFUND_HOURS) {
    return {
      refundAmount: booking.baseAmount + booking.gstAmount + depositRefund,
      refundPercent: 100,
      policy: "FULL_REFUND_48H_PLUS",
    };
  }

  if (hoursUntilPickup >= CANCELLATION_POLICY.PARTIAL_REFUND_HOURS) {
    const baseRefund = booking.baseAmount * CANCELLATION_POLICY.PARTIAL_REFUND_PERCENT;
    const gstRefund = booking.gstAmount * CANCELLATION_POLICY.PARTIAL_REFUND_PERCENT;
    return {
      refundAmount: Math.round(baseRefund + gstRefund + depositRefund),
      refundPercent: 50,
      policy: "PARTIAL_REFUND_24_48H",
    };
  }

  // < 24h — only deposit returned
  return {
    refundAmount: depositRefund,
    refundPercent: 0,
    policy: "NO_REFUND_UNDER_24H",
  };
}

