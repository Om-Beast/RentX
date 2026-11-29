import { useState } from "react";
import { Link } from "react-router-dom";
import { api } from "../context/AuthContext";
import { TripFrame } from "../components/TripReview";

const empty = (n) => ({
  requestId: "Request " + n,
  city: "",
  pickupDate: "",
  returnDate: "",
  minSeats: 4,
  priority: 0,
  type: "",
  transmission: "",
});

export default function FleetSchedule() {
  const [requests, setRequests] = useState([empty(1)]);
  const [strategy, setStrategy] = useState("most-constrained");
  const [plan, setPlan] = useState(null),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false);

  function field(index, name, numeric = false) {
    return {
      value: requests[index][name],
      onChange: (e) => {
        const value = numeric ? Number(e.target.value) : e.target.value;
        setPlan(null);
        setRequests((list) =>
          list.map((item, i) =>
            i === index ? { ...item, [name]: value } : item,
          ),
        );
      },
    };
  }
  async function preview(e) {
    e.preventDefault();
    setBusy(true);
    setError("");
    setPlan(null);
    try {
      const body = requests.map(({ type, transmission, ...r }) => ({
        ...r,
        ...(type ? { type } : {}),
        ...(transmission ? { transmission } : {}),
      }));
      setPlan(
        (await api.post("/api/fleet/plan", { strategy, requests: body })).data,
      );
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <TripFrame
      title="Fleet scheduling"
      intro="Compare vehicle assignments for upcoming rental requests. Customers confirm availability through checkout."
    >
      <div className="trip-grid">
        <section className="trip-panel">
          <h2>Rental requests</h2>
          <form onSubmit={preview}>
            <fieldset disabled={busy}>
              {requests.map((r, i) => (
                <fieldset className="trip-option" key={r.requestId}>
                  <legend>{r.requestId}</legend>
                  <label>
                    City
                    <input required maxLength={60} {...field(i, "city")} />
                  </label>
                  <div className="trip-dates">
                    <label>
                      Pickup date
                      <input required type="date" {...field(i, "pickupDate")} />
                    </label>
                    <label>
                      Return date
                      <input required type="date" {...field(i, "returnDate")} />
                    </label>
                    <label>
                      Minimum seats
                      <input
                        required
                        type="number"
                        min={1}
                        max={20}
                        {...field(i, "minSeats", true)}
                      />
                    </label>
                    <label>
                      Priority
                      <input
                        required
                        type="number"
                        min={0}
                        max={10}
                        {...field(i, "priority", true)}
                      />
                    </label>
                  </div>
                  <div className="trip-dates">
                    <label>
                      Vehicle category
                      <select {...field(i, "type")}>
                        <option value="">Any</option>
                        {[
                          "car",
                          "bike",
                          "scooter",
                          "suv",
                          "sedan",
                          "hatchback",
                          "luxury",
                          "ev",
                          "other",
                        ].map((t) => (
                          <option key={t}>{t}</option>
                        ))}
                      </select>
                    </label>
                    <label>
                      Transmission
                      <select {...field(i, "transmission")}>
                        <option value="">Any</option>
                        <option>automatic</option>
                        <option>manual</option>
                      </select>
                    </label>
                  </div>
                </fieldset>
              ))}
              <label>
                Strategy
                <select
                  value={strategy}
                  onChange={(e) => {
                    setStrategy(e.target.value);
                    setPlan(null);
                  }}
                >
                  <option value="most-constrained">
                    Priority and fewest options first
                  </option>
                  <option value="first-fit">First available vehicle</option>
                </select>
              </label>
              <button
                type="button"
                className="trip-secondary"
                disabled={requests.length >= 10}
                onClick={() => {
                  setPlan(null);
                  setRequests((list) => [...list, empty(list.length + 1)]);
                }}
              >
                Add request
              </button>
              <button className="trip-primary">
                {busy ? "Planning…" : "Preview assignments"}
              </button>
            </fieldset>
          </form>
        </section>
        <section className="trip-panel" aria-live="polite">
          <h2>Results</h2>
          {error && (
            <p role="alert" className="trip-error">
              {error}
            </p>
          )}
          {plan ? (
            <>
              <p>
                {plan.assignments.length} suggested · {plan.waitlist.length}{" "}
                waiting · {plan.inventoryCount} owned vehicles evaluated
              </p>
              {plan.assignments.map((a) => (
                <article className="trip-option" key={a.requestId}>
                  <h3>
                    {a.requestId} · {a.vehicleName}
                  </h3>
                  <p>
                    {a.pickupDate.slice(0, 10)} to {a.returnDate.slice(0, 10)}
                  </p>
                  <Link
                    to={
                      "/vehicles/" +
                      a.vehicleId +
                      "?pickup=" +
                      a.pickupDate.slice(0, 10) +
                      "&return=" +
                      a.returnDate.slice(0, 10)
                    }
                  >
                    Open vehicle and dates
                  </Link>
                </article>
              ))}
              {plan.waitlist.map((a) => (
                <article className="trip-option" key={a.requestId}>
                  <h3>{a.requestId} · Waiting</h3>
                  <p>
                    {a.reason === "capacity_allocated"
                      ? "Available vehicles assigned to other requests."
                      : "No compatible vehicle has a free interval."}
                  </p>
                </article>
              ))}
              {plan.existingBlocks.length > 0 && (
                <details className="trip-option">
                  <summary>
                    Occupied intervals ({plan.existingBlocks.length})
                  </summary>
                  {plan.existingBlocks.slice(0, 30).map((r, i) => (
                    <p key={i}>
                      {r.vehicleName} · {r.startDate.slice(0, 10)} to{" "}
                      {r.endDate.slice(0, 10)}
                    </p>
                  ))}
                </details>
              )}
            </>
          ) : (
            <p>Add trip details to preview a fleet plan.</p>
          )}
        </section>
      </div>
    </TripFrame>
  );
}
