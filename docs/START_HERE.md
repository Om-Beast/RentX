# Learn RentX from the code

Start by opening [the architecture](SYSTEM_DESIGN.md). Then run the isolated lab and follow one reservation from HTTP to MongoDB and the worker. A useful test of understanding is to predict which documents exist after each failure and check them.

## Repository reading order

| Read | Responsibility | Recreate it yourself |
| --- | --- | --- |
| [Compose](../docker-compose.yml) and [Nginx](../frontend/nginx.conf) | Boot one MongoDB primary, Redis, two APIs, independent worker and browser proxy. | Run a single Express process, add an instance header, then run another behind Nginx. |
| [server.js](../backend/src/server.js), [app.js](../backend/src/app.js) and [auth middleware](../backend/src/middlewares/auth.middleware.js) | Process startup, routes, correlation, JWT and roles. | Write an authenticated Express GET that loads the current user by signed ID. Pass the actor into an ownership check. |
| [domain.ts](../backend/src/engine/domain.ts), [store.ts](../backend/src/engine/store.ts) and [reservations.ts](../backend/src/engine/reservations.ts) | Pure interval and price rules, transaction wrapper and critical writes. | Implement the overlap predicate in a unit test. Then transactionally touch one shared vehicle and insert only after the check. |
| [Payment engine](../backend/src/engine/payments.ts), [adapter](../backend/src/engine/gateway.ts) and [reconciliation](../backend/src/engine/reconcile.ts) | Persist one order intent, verify raw messages, advance money states and recover uncertain external operations. | Build an adapter with an in-memory test provider, then simulate losing the response after the provider creates an order. |
| [Outbox](../backend/src/engine/events.ts), [dispatch and delivery](../backend/src/engine/dispatch.ts) and [worker](../backend/src/worker.js) | Durable event, queue lease, retry, idempotent handler and shutdown. | Insert an outbox row beside a booking. Dequeue it using its ID and perform one idempotent update. |
| [Redis](../backend/src/engine/redis.ts) and [rate middleware](../backend/src/middlewares/rateLimit.middleware.js) | Shared fixed windows and cache-aside catalog reads. | Implement an atomic increment with a TTL in one Lua script. Try racing two commands against one limit. |
| [Assistant](../backend/src/engine/assistant.ts) and [browser screen](../frontend/src/pages/BookingAssistant.jsx) | Validate one tool call, run search, save quote and require approval. | Inject a function that returns structured search arguments. Keep proposal and approval as separate endpoints. |
| [Scheduling](../backend/src/engine/scheduling.ts) and [booking stream](../backend/src/modules/bookings/booking.events.js) | Plan owned inventory and reconnect to durable booking history after a disconnect. | Build a timeline with one maintenance block, then add a numeric SSE cursor to a protected resource. |
| [Indexes](../backend/src/engine/indexes.ts), [models](../backend/src/models) and [lab](../backend/experiments/run.mjs) | Match queries to indexes and verify invariants with real processes. | Run the same find with and without the assistant index. Inspect keys visited and document count. |

The older `backend/src/modules` folders keep the HTTP-facing vehicle, booking, account, AI, dashboard and admin features. The new engine is in `backend/src/engine`. `npm run build` emits `backend/src/compiled` for the JavaScript entrypoints. `backend/tests` exercises the app on a disposable MongoDB replica set. `backend/experiments` drives two independent APIs against shared stores. `frontend/src/pages` contains browser journeys. Start with [local setup](DEPLOYMENT.md) and use [the OpenAPI contract](../backend/openapi.json) while tracing requests.

## Follow one booking

1. Nginx sends `POST /api/bookings` to either instance. Express assigns tracing and a request ID, checks the body, verifies the bearer token and loads the user's role.
2. The shared rate middleware applies the customer quota. The controller passes the actor, vehicle, dates and optional request key to the domain command.
3. The command starts a MongoDB session and increments the vehicle's reservation version. It checks active overlaps and commits a held booking and outbox event together.
4. The customer reviews the exact stored price. A payment request binds the customer and booking to the provider order. The browser's response alone cannot establish capture.
5. Verified webhook or provider polling advances the financial and booking states. The owner can then confirm, reject or later check pickup and return.
6. The independent worker claims a due event and enqueues by its ID. Delivery writes a notification and completes the durable event in one transaction. The UI can read the owned booking and download the paid receipt.

## Debugging checks

| Symptom | First check | Useful evidence |
| --- | --- | --- |
| Unexpected 409 | Check the error `code`, actor and exact timezone-bearing dates. | Query blocking intervals for the vehicle. Verify adjacent dates and hold expiry. |
| Payment order returns 503 or pending | Look up the payment intent by booking and inspect order ID and next reconciliation time. | One stored receipt and order binding. `payment-review` lists unresolved records. |
| No notification | Follow `reservation_events.state` and `dueAt`. Check worker process and queue before replay. | The persisted event ID should match the notification ID and worker trace parent. |
| Two API responses disagree on catalog | Compare `X-Cache` and the catalog generation. | A cache miss after invalidation, then hits. Reservation authorizes against MongoDB. |
| Agent fails | Check `mode` and whether city and dates were supplied. | Structured form returns a result with no language provider required. |
| Start or integration test fails | Read the first blocked dependency and the last failed assertion. | Test setup uses an actual replica set. `/health` needs a writable primary. |

## Fourteen days to ownership

Work in a throwaway branch and a disposable database. Predict the result before checking it. Interview numbers refer to the [question bank](INTERVIEW_GUIDE.md).

| Day | Read and understand | Debugging exercise | Small change to practice | Explain without looking |
| --- | --- | --- | --- | --- |
| 1 | `app.js` and `AppRoutes.jsx`. HTTP middleware and routing. | Break the frontend proxy target and diagnose the status code. | Add a request marker to a local health endpoint. | Trace the request and name where the error occurred. Q1–Q5. |
| 2 | `auth.middleware.js`. Token and resource ownership. | Compare 401, 403 and 404 with two fixture customers. | Add an ownership test for a read endpoint. | Explain why the role comes from MongoDB. Q6–Q12. |
| 3 | `domain.ts` and booking tests. Intervals. | Recreate a write skew in a disposable database and add a common write. | Add an adjacent interval boundary test. | Draw the two transactions. Q16–Q20. |
| 4 | `store.ts` and `reservations.ts`. Driver retries. | Enable the lab's transient-write and unclear-commit cases. | Add a test for reusing a key on different dates. | Say which callback runs again. Q21–Q30. |
| 5 | `domain.ts` and `payments.ts`. Integer prices. | Change the listing price between hold and payment. | Add a pure discount option and a rounding test in the scratch branch. | Explain why previous quotes stay stable. Q31–Q34. |
| 6 | `gateway.ts` and `reconcile.ts`. External intent and recovery. | Drop the fixture provider response after order creation. | Add a test that leaves two matching receipts for review. | Explain why another POST is unsafe. Q35–Q39. |
| 7 | `app.js` and `payments.ts`. Webhook security. | Change whitespace after signing and inspect the response. | Add an out-of-order fixture case. | Trace raw bytes through verification and the inbox. Q40–Q45. |
| 8 | `events.ts` and `dispatch.ts`. Durable delivery. | Kill the publisher after enqueue. Check the lease and the final notification. | Add an event type and an idempotence test. | Draw the crash window. Q46–Q52. |
| 9 | `worker.js` and `dispatch.ts`. Retries and dead letters. | Follow the lab's five-attempt case and authorized replay. | Add a bounded queue metric. | Explain retry exhaustion, generation and lost Redis. Q53–Q58. |
| 10 | `redis.ts`. Caching and shared admission. | Stop Redis and run the 20-request test. | Add a cacheable read with a generation namespace. | Explain the degradation policy for four route types. Q59–Q64. |
| 11 | `indexes.ts` and lab query. Query plans. | Remove the assistant index in the lab and compare plans. | Create a candidate index on an isolated copy and re-run explain. | Explain the prefix and collation. Q65–Q68. |
| 12 | `assistant.ts` and its HTTP adapter. Tool boundaries. | Return an unknown tool name and run the fallback. | Add a read-only tool in the scratch branch, with schema and authorization tests. | Trace ownership, approval and quote fingerprint. Q69–Q73. |
| 13 | `trace.ts` and `observability.js`. Distributed diagnostics. | Find an HTTP trace ID in the worker log. Run the two-account and cross-instance SSE case. | Add one latency bucket or test heartbeat behavior with a delayed update. | Explain why an event cursor still needs resource authorization. Q14, Q57, Q74. |
| 14 | [Benchmarks](BENCHMARKS.md), [runbook](OPERATIONS_RUNBOOK.md) and lab. Evidence. | Rerun one failed scenario, identify the first diverging invariant, then rerun clean. | Add a regression assertion for a missing failure case. | Give the five-minute demo with real numbers and honest limits. Q15, Q75. |
