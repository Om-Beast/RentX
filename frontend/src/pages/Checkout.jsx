import { useEffect, useRef, useState } from "react";
import { useParams, useLocation, useNavigate, Link } from "react-router-dom";
import { api } from "../context/AuthContext";
import { createBooking } from "../api/payment.api";
import { useCheckoutFlow } from "../hooks/useCheckoutFlow";
import { Quote, TripFrame } from "../components/TripReview";
import { money } from "../utils/formatPrice";
export default function Checkout() {
  const { id } = useParams(),
    { state } = useLocation(),
    navigate = useNavigate(),
    [booking, setBooking] = useState(null),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false),
    gate = useRef(false),
    key = useRef(null);
  const { pay, processing, error: paymentError } = useCheckoutFlow();
  useEffect(() => {
    if (!id) return;
    const c = new AbortController();
    api
      .get("/api/bookings/" + id, { signal: c.signal })
      .then((r) => setBooking(r.data.booking))
      .catch((e) => {
        if (!c.signal.aborted) setError(e.message);
      });
    return () => c.abort();
  }, [id]);
  async function reserve() {
    if (gate.current) return;
    gate.current = true;
    setBusy(true);
    setError("");
    try {
      key.current ??= crypto.randomUUID();
      const r = await createBooking(
        {
          vehicleId: state.vehicle._id,
          pickupDate: state.pickupDate,
          returnDate: state.returnDate,
        },
        key.current,
      );
      navigate("/checkout/" + r.data.booking._id, { replace: true });
    } catch (e) {
      setError(e.message);
    } finally {
      gate.current = false;
      setBusy(false);
    }
  }
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);
  const b = booking?._id === id ? booking : null;
  return (
    <TripFrame title="Checkout">
      <section className="trip-panel trip-single">
        {(error || paymentError) && (
          <p role="alert" className="trip-error">
            {error || paymentError}
          </p>
        )}
        {id ? (
          b ? (
            <>
              <h2>{b.vehicle?.name || "Your rental"}</h2>
              <p>
                {b.startDate.slice(0, 10)} to {b.endDate.slice(0, 10)}
              </p>
              {b.quote ? (
                <Quote quote={b.quote} />
              ) : (
                <p>Total payable {money(b.totalAmount * 100)}</p>
              )}
              {["pending_payment", "payment_pending"].includes(
                b.bookingStatus,
              ) &&
              (!b.expiresAt || Date.parse(b.expiresAt) > now) ? (
                <>
                  <p>
                    Payment opens in Razorpay test checkout.{" "}
                    {b.expiresAt &&
                      "Hold expires at " +
                        new Date(b.expiresAt).toLocaleTimeString() +
                        "."}
                  </p>
                  <button
                    className="trip-primary"
                    disabled={processing}
                    onClick={() => pay(id)}
                  >
                    {processing ? "Opening payment…" : "Pay with Razorpay"}
                  </button>
                </>
              ) : (
                <Link className="trip-primary" to={"/booking-success/" + id}>
                  View booking status
                </Link>
              )}
            </>
          ) : (
            <p>
              {error ? "Booking unavailable." : "Loading your reservation…"}
            </p>
          )
        ) : state?.vehicle ? (
          <>
            <h2>{state.vehicle.name}</h2>
            <p>
              {state.pickupDate} to {state.returnDate}
            </p>
            <p>
              Reserve these dates to get the final price, including fees and the
              deposit. You can review the total before paying.
            </p>
            <button className="trip-primary" disabled={busy} onClick={reserve}>
              {busy ? "Reserving…" : "Reserve and review price"}
            </button>
          </>
        ) : (
          <Link to="/vehicles">Choose a vehicle</Link>
        )}
      </section>
    </TripFrame>
  );
}
