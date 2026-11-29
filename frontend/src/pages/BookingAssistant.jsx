import { useState, useRef } from "react";
import { Link } from "react-router-dom";
import { api } from "../context/AuthContext";
import { Quote, TripFrame } from "../components/TripReview";
import { money } from "../utils/formatPrice";
export default function BookingAssistant() {
  const [input, setInput] = useState({
      city: "",
      pickupDate: "",
      returnDate: "",
      message: "",
    }),
    [result, setResult] = useState(null),
    [proposal, setProposal] = useState(null),
    [hold, setHold] = useState(null),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false);
  const lock = useRef(false);
  async function act(work) {
    if (lock.current) return;
    lock.current = true;
    setBusy(true);
    setError("");
    try {
      await work();
    } catch (e) {
      setError(e.message);
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }
  function field(k) {
    return {
      value: input[k],
      disabled: busy,
      onChange: (e) => {
        setInput({ ...input, [k]: e.target.value });
        setResult(null);
        setProposal(null);
        setHold(null);
        setError("");
      },
    };
  }
  function search(e) {
    e.preventDefault();
    act(async () => {
      setProposal(null);
      setHold(null);
      setResult(null);
      const { message, ...values } = input;
      const filters = Object.fromEntries(
        Object.entries(values).filter(([, v]) => v),
      );
      setResult(
        (
          await api.post("/api/assistant/search", {
            filters,
            ...(message.trim() ? { message: message.trim() } : {}),
          })
        ).data,
      );
    });
  }
  function review(vehicleId) {
    act(async () => {
      setProposal(
        (
          await api.post("/api/assistant/proposals", {
            vehicleId,
            pickupDate: result.filters.pickupDate,
            returnDate: result.filters.returnDate,
          })
        ).data,
      );
    });
  }
  function approve() {
    act(async () => {
      setHold(
        (
          await api.post(
            "/api/assistant/proposals/" + proposal.proposalId + "/approve",
            { approved: true, fingerprint: proposal.fingerprint },
          )
        ).data.booking,
      );
    });
  }
  return (
    <TripFrame
      title="Booking assistant"
      intro="Find a vehicle for your dates, review its full price and choose whether to reserve it."
    >
      <div className="trip-grid">
        <section className="trip-panel">
          <h2>Your trip</h2>
          <form onSubmit={search}>
            <label>
              Pickup city
              <input
                maxLength={60}
                placeholder="e.g. Bengaluru"
                {...field("city")}
              />
            </label>
            <div className="trip-dates">
              <label>
                Pickup date
                <input type="date" {...field("pickupDate")} />
              </label>
              <label>
                Return date
                <input type="date" {...field("returnDate")} />
              </label>
            </div>
            <label>
              Trip preferences <small>(optional)</small>
              <textarea
                maxLength={600}
                placeholder="An automatic SUV for four people"
                {...field("message")}
              />
            </label>
            <button className="trip-primary" disabled={busy}>
              Find available vehicles
            </button>
          </form>
        </section>
        <section className="trip-panel" aria-live="polite">
          <h2>
            {hold
              ? "Reservation held"
              : proposal
                ? "Review your quote"
                : "Available vehicles"}
          </h2>
          {error && (
            <p role="alert" className="trip-error">
              {error}
            </p>
          )}
          {hold ? (
            <>
              <p>
                Your hold expires at{" "}
                {new Date(hold.expiresAt).toLocaleTimeString([], {
                  hour: "2-digit",
                  minute: "2-digit",
                })}
                .
              </p>
              <Quote quote={hold.quote} />
              <Link className="trip-primary" to={"/checkout/" + hold._id}>
                Continue to payment
              </Link>
            </>
          ) : proposal ? (
            <>
              <h3>{proposal.vehicleName}</h3>
              <p>
                {proposal.selection.pickupDate} to{" "}
                {proposal.selection.returnDate}
              </p>
              <Quote quote={proposal.quote} />
              <p>Approval holds this vehicle. Payment is a separate step.</p>
              <button
                className="trip-primary"
                disabled={busy}
                onClick={approve}
              >
                Approve reservation hold
              </button>
              <button
                className="trip-secondary"
                disabled={busy}
                onClick={() => setProposal(null)}
              >
                Back to vehicles
              </button>
            </>
          ) : result ? (
            <>
              {result.mode === "fallback" && (
                <p>
                  Using your trip details while the language provider is
                  unavailable.
                </p>
              )}
              {result.stage === "clarify" ? (
                <p>
                  Add{" "}
                  {result.missing
                    .map(
                      (v) =>
                        ({
                          city: "pickup city",
                          pickupDate: "pickup date",
                          returnDate: "return date",
                        })[v],
                    )
                    .join(", ")}{" "}
                  to search.
                </p>
              ) : result.options.length === 0 ? (
                <p>No vehicles match these dates and preferences.</p>
              ) : (
                result.options.map((v) => (
                  <article className="trip-option" key={v.vehicleId}>
                    <h3>{v.name}</h3>
                    <p>
                      {v.seats} seats · {v.transmission}
                    </p>
                    <strong>{money(v.quote.total)} total</strong>
                    <button
                      className="trip-secondary"
                      disabled={busy}
                      onClick={() => review(v.vehicleId)}
                    >
                      Review quote
                    </button>
                  </article>
                ))
              )}
            </>
          ) : (
            <p>
              Enter your trip details to see available vehicles and their total
              rental prices.
            </p>
          )}
        </section>
      </div>
    </TripFrame>
  );
}
