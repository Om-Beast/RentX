import { useEffect, useState } from "react";
import { useParams, Link } from "react-router-dom";
import { api, useAuth } from "../context/AuthContext";
import { readBookingEvents } from "../api/bookingEvents";
import { TripFrame, Quote } from "../components/TripReview";
export default function BookingSuccess() {
  const { token } = useAuth();
  const { id } = useParams(),
    [current, setBooking] = useState(null),
    [error, setError] = useState(""),
    [refresh, setRefresh] = useState(0);
  const b = current?._id === id ? current : null;
  useEffect(() => {
    const c = new AbortController();
    let update;
    function merge(booking) {
      if (
        !update ||
        Date.parse(booking.updatedAt) >= Date.parse(update.updatedAt)
      )
        return booking;
      return {
        ...booking,
        bookingStatus: update.bookingStatus,
        paymentStatus: update.paymentStatus,
        updatedAt: update.updatedAt,
      };
    }
    api
      .get("/api/bookings/" + id, { signal: c.signal })
      .then((r) => {
        if (c.signal.aborted) return;
        setBooking(merge(r.data.booking));
        setError("");
      })
      .catch((e) => {
        if (!c.signal.aborted) setError(e.message);
      });
    if (token)
      void readBookingEvents(id, token, c.signal, (data) => {
        update = data;
        setBooking((previous) =>
          previous?._id === id ? merge(previous) : previous,
        );
      });
    return () => c.abort();
  }, [id, refresh, token]);
  async function receipt() {
    try {
      const r = await api.get("/api/payments/bookings/" + id + "/invoice", {
          responseType: "blob",
        }),
        url = URL.createObjectURL(r.data),
        a = document.createElement("a");
      a.href = url;
      a.download = "rentx-" + id + ".txt";
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (e) {
      setError(e.message);
    }
  }
  return (
    <TripFrame title="Booking status">
      <section className="trip-panel trip-single" aria-live="polite">
        {error && (
          <p role="alert" className="trip-error">
            {error}
          </p>
        )}
        {b ? (
          <>
            <h2>{b.vehicle?.name || "Your rental"}</h2>
            <p>Reservation · {b.bookingStatus.replaceAll("_", " ")}</p>
            <p>Payment · {b.paymentStatus.replaceAll("_", " ")}</p>
            <Quote quote={b.quote} />
            {["paid", "refunded"].includes(b.paymentStatus) && (
              <button onClick={receipt} className="trip-secondary">
                Download receipt
              </button>
            )}
          </>
        ) : (
          !error && <p>Checking your reservation…</p>
        )}
        <button
          className="trip-secondary"
          onClick={() => setRefresh((n) => n + 1)}
        >
          Refresh status
        </button>
        <Link to="/my-bookings">My bookings</Link>
      </section>
    </TripFrame>
  );
}
