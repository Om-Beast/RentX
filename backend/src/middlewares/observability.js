import { span, parentTrace, currentTrace } from "../compiled/trace.js";
import { counts } from "../compiled/redis.js";
import { agentCounts } from "../compiled/assistant.js";
const totals = new Map(),
  bounds = [0.01, 0.05, 0.1, 0.3, 0.75, 2, 10],
  buckets = bounds.map(() => 0);
let count = 0,
  sum = 0;
export function observe(req, res, next) {
  void span(
    "http." + req.method,
    parentTrace(req.get("traceparent")),
    () =>
      new Promise((done) => {
        const c = currentTrace(),
          start = performance.now();
        res.set("traceparent", "00-" + c.traceId + "-" + c.spanId + "-01");
        res.set("X-RentX-Instance", process.env.INSTANCE_ID ?? "local");
        res.set("X-Content-Type-Options", "nosniff");
        res.once("close", () => {
          const seconds = (performance.now() - start) / 1000;
          sum += seconds;
          count++;
          bounds.forEach((b, i) => {
            if (seconds <= b) buckets[i]++;
          });
          totals.set(res.statusCode, (totals.get(res.statusCode) ?? 0) + 1);
          done();
        });
        next();
      }),
  );
}
export function metrics(_req, res) {
  const lines = [...totals].map(
    ([status, n]) => 'rentx_http_requests_total{status="' + status + '"} ' + n,
  );
  bounds.forEach((b, i) =>
    lines.push(
      'rentx_http_duration_seconds_bucket{le="' + b + '"} ' + buckets[i],
    ),
  );
  lines.push(
    'rentx_http_duration_seconds_bucket{le="+Inf"} ' + count,
    "rentx_http_duration_seconds_sum " + sum,
    "rentx_http_duration_seconds_count " + count,
    "rentx_process_rss_bytes " + process.memoryUsage.rss(),
  );
  for (const [k, n] of Object.entries(counts))
    lines.push('rentx_cache_total{outcome="' + k + '"} ' + n);
  for (const [k, n] of Object.entries(agentCounts))
    lines.push('rentx_agent_total{operation="' + k + '"} ' + n);
  res.type("text/plain").send(lines.join("\n") + "\n");
}
