import { Link } from "react-router-dom";
import { money } from "../utils/formatPrice";
import { useAuth } from "../context/AuthContext";
export function Quote({ quote }) {
  if (!quote) return null;
  return (
    <dl className="trip-cost">
      {[
        ["Rental · " + quote.days + " days", quote.base],
        ["GST", quote.gst],
        ["Service fee", quote.fee],
        ["Security deposit", quote.deposit],
        ["Total payable", quote.total],
      ].map(([label, amount]) => (
        <div key={label}>
          <dt>{label}</dt>
          <dd>{money(amount)}</dd>
        </div>
      ))}
    </dl>
  );
}
export function TripFrame({ title, intro, children }) {
  const { user } = useAuth();
  return (
    <main className="trip-page">
      <div className="trip-shell">
        <nav aria-label="Trip navigation">
          <Link to="/">RentX</Link>
          <span>/</span>
          <Link to="/vehicles">Vehicles</Link>
          {user?.role === "FLEET_OWNER" ? (
            <Link to="/dashboard">Fleet dashboard</Link>
          ) : (
            <Link to="/my-bookings">My bookings</Link>
          )}
        </nav>
        <header>
          <h1>{title}</h1>
          {intro && <p>{intro}</p>}
        </header>
        {children}
      </div>
    </main>
  );
}
