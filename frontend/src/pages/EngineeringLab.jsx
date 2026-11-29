import { useEffect, useState } from "react";
import { TripFrame } from "../components/TripReview";
const source = "https://github.com/Om-Beast/RentX";
const reference =
  source + "/blob/feat/backend-reservation-reliability/docs/BENCHMARKS.md";
function resultRows(run) {
  return [
    [
      "Reservation contention",
      run.contention.requests +
        " attempts · " +
        run.contention.blockingRows +
        " blocking MongoDB row",
      run.contention.p95Ms + " ms p95",
      "checks.mjs",
    ],
    [
      "Duplicate webhooks",
      run.payments.simultaneousDuplicates +
        " signed deliveries · " +
        run.payments.logicalCaptures +
        " capture",
      "One effect per payment",
      "checks.mjs",
    ],
    [
      "Worker and queue recovery",
      run.workerCrash.durableEvents +
        " durable events · " +
        run.workerCrash.notifications +
        " notifications",
      "Confirmed after process and Redis failures",
      "checks.mjs",
    ],
    [
      "Shared rate limit",
      run.limits.allowed + " allowed · " + run.limits.rejected + " rejected",
      "Two API instances",
      "checks.mjs",
    ],
    [
      "Public catalog cache",
      run.catalog.uncached.p95Ms +
        " to " +
        run.catalog.cached.p95Ms +
        " ms p95",
      run.catalog.cached.hits + " observed hits",
      "run.mjs",
    ],
    [
      "MongoDB query execution",
      run.queryPlan.before.docs +
        " to " +
        run.queryPlan.after.docs +
        " documents examined",
      "Same " + run.queryPlan.after.returned + " results",
      "run.mjs",
    ],
    [
      "Booking during Redis outage",
      run.redisOutage.holds +
        " hold · " +
        run.redisOutage.conflicts +
        " conflicts",
      "Login returned " + run.redisOutage.authStatus,
      "run.mjs",
    ],
    [
      "Assistant authorization",
      run.assistant.deniedApprovalCases +
        " denied approvals · " +
        run.assistant.unauthorizedBookings +
        " unauthorized bookings",
      "Structured provider fallback worked",
      "checks.mjs",
    ],
    ...(run.scheduling
      ? [
          [
            "Fleet scheduling",
            run.scheduling.baseline.fulfilled +
              " to " +
              run.scheduling.constrained.fulfilled +
              " requests fulfilled",
            "Synthetic fleet and demand",
            "scheduling.mjs",
          ],
        ]
      : []),
  ];
}
export default function EngineeringLab() {
  const [report, setReport] = useState(null);
  const [error, setError] = useState(false);
  useEffect(() => {
    const c = new AbortController();
    fetch("/evidence/observations.json", { signal: c.signal })
      .then((r) => {
        if (!r.ok) throw Error("Evidence missing");
        return r.json();
      })
      .then(setReport)
      .catch(() => {
        if (!c.signal.aborted) setError(true);
      });
    return () => c.abort();
  }, []);
  return (
    <TripFrame
      title="Backend engineering lab"
      intro="Recorded experiments against two RentX API processes, an isolated MongoDB replica set, Redis and Nginx."
    >
      <section className="trip-panel">
        <h2>Measured results</h2>
        <p>
          Inventory and gateway data are isolated fixtures.{" "}
          <a href={reference}>Reproduce the run and read the raw samples</a>.
        </p>
        {error ? (
          <p role="alert">
            The recorded artifact could not be loaded.{" "}
            <a href={reference}>Open the GitHub report</a>.
          </p>
        ) : report ? (
          <>
            <p>
              Run recorded at {new Date(report.timestamp).toLocaleString()} ·{" "}
              <a href={source + "/commit/" + report.environment.commit}>
                Commit {report.environment.commit.slice(0, 7)}
              </a>
            </p>
            <div className="evidence-grid">
              {resultRows(report).map(([title, outcome, context, file]) => (
                <article className="trip-option" key={title}>
                  <h3>{title}</h3>
                  <p>{outcome}</p>
                  <p>{context}</p>
                  <a
                    href={
                      source +
                      "/blob/" +
                      report.environment.commit +
                      "/backend/experiments/" +
                      file
                    }
                  >
                    Experiment code
                  </a>
                </article>
              ))}
            </div>
          </>
        ) : (
          <p>Loading the recorded artifact…</p>
        )}
      </section>
    </TripFrame>
  );
}
