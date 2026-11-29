# Operations runbook

## Know which dependency failed

- `/live` checks that Express can respond. `/health` also asks MongoDB whether a primary is writable. Redis recovery remains independent of this readiness check.
- Inspect `X-RentX-Instance` and `traceparent` in responses. Set `TRACE_LOG=true` for JSON spans. Search for the same trace ID in the worker log. The stored outbox record carries the original span as parent.
- Administrators can read `/internal/metrics` directly on each API. It reports per-process request counts and duration buckets, RSS, cache and assistant counters. Aggregate these per-instance series from a private monitoring network.
- Readiness includes the worker's private port 5001 and Nginx's upstream health. Check `docker compose ps` and `docker compose logs api1 api2 worker mongo redis`. Queue congestion appears as rising event age and repeated leased or dead rows. Payment review and dead letters have bounded admin endpoints described in the [contract](../backend/openapi.json).

## Stalled or failed delivery

1. Read the durable event ID, state, generation and due time in MongoDB.
2. Check if the worker and Redis are available. If a lease expires, the next publisher uses the same job ID.
3. If the event is dead, identify and correct the cause. An administrator submits `POST /api/admin/operations/dead-letters/{id}/replay`. A successful replay increments the generation and records the administrator.
4. Verify the event reaches `done` and exactly one related notification exists. Inspect the worker trace for the original request. Redis can be rebuilt from unfinished MongoDB events.

## Payment discrepancy

Match the booking, immutable quote and payment record. Read `GET /api/admin/operations/payment-review` as an administrator. If creation timed out after intent commit, check the provider using that intent's receipt. A successful capture advances the booking only if its hold is still valid. Compare amount, currency, order and capture IDs. Inspect the webhook inbox before altering financial state. Payment refund claims and late captures may require dashboard reconciliation.

## Migrating older databases

Build the backend and use the connection for the intended database. `npm run migrate:holds` lists legacy TTL indexes on booking `expiresAt`. Review the results and take a backup. On the approved target, `npm run migrate:holds -- --apply` drops only the listed index. Start APIs and worker afterward. For a Compose database use `docker compose run --rm api1 node scripts/migrate-holds.js` to preview, then add `--apply` when the target has been verified. Index creation fails if historical data conflicts with a new unique constraint. Resolve specific conflicts before retrying.

Use [system design](SYSTEM_DESIGN.md) for transaction boundaries and [the lab reproduction](TESTING.md) to exercise these conditions in isolation.
