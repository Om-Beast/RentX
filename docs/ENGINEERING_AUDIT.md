# Engineering audit

Baseline source was `6615913a608143b0337f73e63745e513e1cb4e67`. The initial inspection covered package manifests and locks, application entrypoints, data models, routes, workers, frontend journeys, environment files, Compose, CI and deployment links. The branch introduces strict TypeScript in the correctness-critical paths and preserves the Express/Mongoose modules used by existing dashboards and tests.

| Severity | Baseline evidence and root cause | Branch correction | Verification |
| --- | --- | --- | --- |
| High | `booking.service.js` checked overlaps and inserted a different booking document in its transaction. Concurrent requests could both see an empty snapshot. | The transaction writes the vehicle before checking overlapping intervals. | Two-instance 100-request lab, maintenance race, adjacent interval case, transient-write and ambiguous-commit injection. |
| High | `Booking.js` had a TTL index over `expiresAt`. TTL deletes whole documents including history. | Replace with logical expiry, index by state + expiry, and refuse startup until a legacy TTL index is reviewed and removed. | Migration test and expired-hold turnover in the lab. |
| High | Payment idempotency lookup ran before ownership validation, and order amount used the current inventory price. | Check the booking owner first. Pin amount to the stored, versioned quote and bind idempotency keys to the actor and booking. | Cross-user order rejection and mutated inventory price after hold. |
| High | Webhook validation operated on parsed and reserialized JSON. Provider retries could produce repeated effects or get a misleading 200. | Verify the original HMAC, store a unique inbox entry, and reconcile monotonic transitions including late captures. | Twelve concurrent signed duplicates, raw whitespace, invalid signatures, reordered events and changed amount. |
| High | Public registration accepted an administrative role. Some routes authenticated an actor without checking resource ownership. | Self-service roles limited to customer and fleet owner. Booking, payment, assistant and admin replay check the actual actor and resource. | HTTP security tests and approval checks. |
| Medium | API-local cron work and process-local rate counters did not coordinate when deployed behind multiple API instances. | Worker entrypoint, durable outbox, BullMQ delivery and shared Redis rate protection. | Killed publisher and consumer, cold Redis state, dead-letter replay and cross-instance quota. |
| Medium | Catalog filtering traversed broad sets and the search UI used API payloads inconsistently. | Add a case-insensitive index for assistant search, cache one bounded catalog view and invalidate after mutations. | Same-result Mongo explain, warm HTTP A/B and cold fill concurrency. |
| Medium | The browser expected payment order fields under a nested payload and showed a hardcoded successful booking page. | Checkout reads the owned persisted hold and provider order response. Receipt and state show actual capture status. | Chromium fixture checkout and receipt download. |
| Medium | Deployment did not define a reproducible local primary, Redis or two API instances. | Compose definitions, initialization, health checks, graceful shutdown and smoke script. | See the [release status](../PROJECT_STATUS.md) for runtime verification. |
| Medium | Public demo credentials could be provisioned by seed scripts outside the local environment. | Restrict demo seeding to local database hosts and known demo database names. | Explicit local guard. Existing deployments need their own account audit. |

The source audit found remaining legacy services and broad reporting queries. Coverage and performance below refer to this release's executed checks. Historical numbers in earlier notes represent earlier code. [Measured results](BENCHMARKS.md)

## Baseline measurements

The baseline was checked out separately and tested on the same MongoDB 7.0.24 binary. The local test launcher disabled the Unix socket to fit the runtime's permissions. No baseline source was changed.

| Check | Baseline | Verified implementation |
| --- | ---: | ---: |
| Jest tests passed | 103/103 | 108/108 |
| Frontend build | Pass | Pass |
| Frontend ESLint errors | 20 | 0 |
| Backend runtime audit | 6 advisories, including 4 high | 0 advisories |
| Frontend runtime audit | 1 high advisory | 0 advisories |

For the query and cache comparison, one clean implementation revision ran both modes against identical data and requests. Baseline application throughput was unmeasured. The runtime audit was run from each checkout's lockfiles.

## Migration safety

Review the database and back it up. Run the migration command without `--apply` to list matching TTL indexes. Only an operator using `--apply` drops them. It changes index metadata and leaves booking documents in place. Reuse a clean fixture database for all experiments. No shared database migration is part of the experiment.
