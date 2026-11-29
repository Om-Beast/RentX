# System design

RentX keeps one Express codebase and one MongoDB database. The HTTP and worker entrypoints run as separate processes. Every accepted rental, quote, financial outcome, and durable event can be reconstructed from MongoDB.

```mermaid
flowchart TD
    Browser[Browser] --> Proxy[Nginx]
    Proxy --> API1[API 1]
    Proxy --> API2[API 2]
    API1 & API2 --> Mongo[(MongoDB replica set)]
    API1 & API2 --> Redis[(Redis)]
    Worker[BullMQ worker] <--> Redis
    Worker <--> Mongo
    API1 & API2 --> Gemini[Gemini search]
    API1 & API2 & Worker --> Razorpay[Razorpay sandbox]
```

The published port is loopback-only in Compose. Nginx overwrites the forwarded IP and load-balances requests per connection. The API fetches the account and role from MongoDB on protected requests. Neither API instance owns session state or background job scheduling.

## Low-level design

| Boundary | Main code | Reason to keep it separate |
| --- | --- | --- |
| HTTP and role checks | [Express app](../backend/src/app.js), [auth middleware](../backend/src/middlewares/auth.middleware.js) | Translate requests, authenticate and report errors before calling domain code. |
| Rental model and commands | [domain.ts](../backend/src/engine/domain.ts), [reservations.ts](../backend/src/engine/reservations.ts) | Centralize interval rules, price calculation and state transitions. |
| Storage | [store.ts](../backend/src/engine/store.ts), [indexes.ts](../backend/src/engine/indexes.ts) | Native typed collections share the Mongoose client's connection and database. |
| Payment integration | [payments.ts](../backend/src/engine/payments.ts), [gateway.ts](../backend/src/engine/gateway.ts), [reconcile.ts](../backend/src/engine/reconcile.ts) | Contract for the provider is small enough to replace with a deterministic test adapter. |
| Events | [events.ts](../backend/src/engine/events.ts), [dispatch.ts](../backend/src/engine/dispatch.ts), [worker.js](../backend/src/worker.js) | Commit durable intent with the booking and retry delivery independently. |
| AI | [assistant.ts](../backend/src/engine/assistant.ts), [HTTP routes](../backend/src/modules/ai/assistant.routes.js) | The provider extracts search inputs. Quote, approval and hold are explicit service calls. |

```mermaid
sequenceDiagram
    participant A as API command
    participant S as Mongo session
    participant V as Vehicle row
    participant B as Bookings
    participant E as Outbox
    A->>S: Begin snapshot transaction
    S->>V: Increment reservationVersion
    S->>B: Find blocking overlap
    alt Overlap exists
        S-->>A: Abort and return 409
    else Slot is free
        S->>B: Insert hold and price
        S->>E: Insert BOOKING_CREATED
        S-->>A: Commit with majority write concern
    end
```

Two overlapping insertions alone can succeed under snapshot isolation because they write different documents. Both commands here modify the same vehicle. MongoDB aborts a conflicting transaction and the driver retries with a fresh snapshot. The interval query uses `existing.start < requested.end AND existing.end > requested.start`. Adjacent intervals can share an endpoint. MongoDB's document write conflict and unique indexes enforce the protocol for every supported booking writer. Direct arbitrary writes require operator controls. [MongoDB transaction behavior](https://www.mongodb.com/docs/manual/core/transactions-production-consideration/)

## Stored data

| MongoDB collection | What belongs here | Key guarantees and indexes |
| --- | --- | --- |
| `vehicles` | Inventory, owner, status, published price, `reservationVersion` | A common write target for rental commands. `agent_city_price` supports assistant search. |
| `bookings` | Customer, vehicle, half-open date range, state, payment state, quote, timeline, hold expiry | Overlap lookup prefix is vehicle + start + end. Actor + request key is unique when a key is provided. Hold expiry index supports scans. |
| `payments` and `payment_keys` | Provider references, locked amount, intent status, retry date and refund claim | Unique provider order/payment IDs, unique current-generation intent per booking and durable key-to-booking binding. Historical rows can remain. |
| `payment_inbox` | Signed event ID, body digest and validated event fields | Unique `_id` deduplicates the provider ID. State + due time supports retry. |
| `reservation_events` | Source event, recipient, lease, generation, status and trace | Source transaction owns event existence. State + due time indexes dispatch. |
| `notifications` and `trusthistories` | User-visible side effects | Same event ID provides unique effect identity. Both writes share the consumer transaction with the completion marker. |
| `agent_proposals` | Proposal owner, interval, price, fingerprint, expiry and resulting booking | Five-minute approval deadline. Later TTL cleanup of the proposal is safe. |
| `rate_windows` | Fallback booking counters and expiry | Unique window/actor key and TTL cleanup. Counts are operational data. |

## State and time

| Action | Allowed source | Result |
| --- | --- | --- |
| Customer holds | Free, active listing | `pending_payment`. New checkout displays a 30-minute hold. |
| Provider confirms on-time capture | Payable pending state and unexpired hold | `pending_owner_approval` and payment `paid`. |
| Owner approves or rejects | `pending_owner_approval` | `confirmed` or `rejected`. Rejection can request a refund. |
| Pickup and return | `confirmed` during rental period, then `active` | `active` then `completed`. |
| Customer or authorized manager cancels | Pending or confirmed | `cancelled`. Financial policy can initiate a refund separately. |
| Hold sweeper | Expired pending hold | `expired`. Booking history remains queryable. |
| Owner blocks or releases maintenance | Free interval, or owned maintenance block | `maintenance` or `cancelled`. Same overlap guard. |

Availability treats a hold as expired from its deadline even if the sweeper has not run. A signed late capture can create a refund obligation while preserving the old booking's terminal state and the new hold. Payment reconciliation is eventually consistent.

## Consistency and boundaries

| Operation | Atomic changes | Recovery after an interruption |
| --- | --- | --- |
| Reservation or transition | Vehicle write, booking change, timeline and outbox event | Driver retries transient transactions and ambiguous commits within the operation budget. Retry a client command with its original key. |
| Begin payment | Intent and actor-scoped key commit before remote order creation | Query the provider for the stored receipt after an uncertain result. An unmatched or ambiguous order stays in operator review. |
| Financial inbox | First acknowledge receipt durably, then change financial state, booking, event and inbox status in a transaction | Duplicate ID returns stored disposition. Polling retries pending messages and supplements webhooks. |
| Send to queue | Claim a MongoDB lease, then add a stable BullMQ job | If enqueue or acknowledgement is lost, the next publisher can reclaim the lease. |
| Deliver notification | Effect, optional trust adjustment and durable completion commit together | A second job execution checks the generation and state, then returns. |

Redis serves shared counters and short-lived derived catalog reads. Booking commands use a MongoDB fallback counter during Redis loss. Authentication, AI and payment entrypoints return 503 when their central admission counters are unavailable. A cache invalidation can lag a database write for up to the cache TTL if Redis is unavailable. Choose the booking service for final availability and pricing.

## Payment and event sequence

```mermaid
sequenceDiagram
    participant C as Checkout
    participant A as API
    participant M as MongoDB
    participant P as Razorpay
    participant W as Worker
    C->>A: Create order for a hold
    A->>M: Commit priced intent
    A->>P: Create order with receipt
    alt Known order
        P-->>A: Order reference
        A->>M: Attach gateway order
    else Response lost
        W->>P: Look up stored receipt
        W->>M: Recover unique order
    end
    P->>A: Send signed capture
    A->>M: Persist inbox and apply transition
    W->>M: Deliver durable event
```

A payment order is a provider object. A capture is a separate verified fact. When a capture arrives before RentX knows the order, it stays pending in the inbox. The worker retries processing. It polls known orders by provider ID and recovers uncertain orders by receipt. When money exists after the hold loses its dates, payment state becomes a refund obligation. One durable refund claim prevents repeat create-refund calls after an ambiguous response. [Razorpay webhook validation](https://razorpay.com/docs/webhooks/validate-test)

The independent publisher turns a due MongoDB event into a BullMQ job. One healthy delivery attempts a transaction and completes. If a consumer loses its lease or process after that transaction, the next execution observes a completed event and can acknowledge without applying effects again. A crash before the transaction commits leaves durable work to retry. [Outbox implementation](../backend/src/engine/dispatch.ts)

## Fleet planning and booking status streaming

[Fleet planning](FLEET_SCHEDULING.md) builds advisory assignments over an owner's existing timelines. Its available intervals can change between reads. Customers act on an assignment by entering normal checkout, which serializes and revalidates the dates.

The booking status page opens an authenticated Server-Sent Events stream. The API reuses the booking resource check, then reads the append-only timeline. The event cursor is its 1-based position. A client can reconnect to either API with the last received ID. Payloads contain the event name and the current state, with no customer record. Heartbeats run every four seconds. A connection expires after 55 seconds, and the browser then reconnects with a fresh authentication check. Each process permits 32 streams and two per account. Slow clients close on backpressure and can resume. The HTTP process cancels streams at shutdown. MongoDB polling keeps history durable and avoids an extra pub/sub dependency at this scale. It adds periodic reads per subscriber. [Stream code](../backend/src/modules/bookings/booking.events.js)

## Capacity and failure boundaries

- The hottest vehicle is a serialization point. Additional API instances help independent vehicles. At high contention, repeated guard writes and database pool waits increase p95. One-size-fits-all throughput numbers hide that effect.
- The Compose replica set has one member for development. External high availability requires a replica set across failure domains, tested backups and a failover drill. MongoDB unavailability makes authoritative writes unavailable.
- Fixed windows allow a burst across a boundary. MongoDB fallback and Redis counters are separate when switching stores. Strict continuity would require a single authority for admission through transitions.
- Successful jobs have limited Redis retention. Failed job records remain to support dead-letter detection. Operate a Redis memory budget and alert on overdue outbox rows and retained failures.
- Each maintenance sweep is bounded. The worker independently schedules publishing, hold expiry, reminders and reconciliation. Slow reconciliation cannot block the outbox publisher. Booking dashboards still use offset paging or legacy list queries.
- Payment and AI network calls are timed. Financial side effects span two systems and can require manual reconciliation. The API promises durability inside MongoDB and idempotent retries for tested effects.
- [Engineering measurements](BENCHMARKS.md) state the sample size and the verification boundary for each claim.
