# RentX backend interview guide

Open [the code map](START_HERE.md) and [the experiment results](BENCHMARKS.md). Practice each answer by finding the code and stating the observable effect when a dependency fails.

## Fundamentals

1. **What problem does RentX solve?** A customer finds a vehicle for a date range, holds it, pays in sandbox mode and gets an owner decision. The backend keeps the booking correct when concurrent requests, delayed messages or retries occur.
2. **Why use a modular monolith?** One domain model and database simplify atomic booking and payment transitions. The HTTP and worker processes still scale independently.
3. **What does Nginx do?** It serves the browser build and proxies API requests across two Express instances. It writes the forwarding IP used at the next trusted hop.
4. **How do you show two APIs served requests?** Compare each response's `X-RentX-Instance` header. The contention run counts responses from both IDs.
5. **Why separate `server.js` and `app.js`?** The app registers middleware and routes. The server starts listening and manages dependencies. Tests construct an app with fixtures without triggering startup or process exit.
6. **How does login work?** The API verifies a bcrypt password hash and signs a JWT carrying the user ID. Protected requests verify HS256 and reload the user.
7. **Why reload the user from MongoDB?** Role and suspension can change after token issuance. A database read applies those changes on the next protected request.
8. **What is the difference between authentication and role authorization?** The JWT identifies the account. Role checking validates that its current permissions include the operation.
9. **Why check resource ownership separately?** Two customers have the same role but own different bookings. The payment service checks the booking's user inside the transaction.
10. **How is admin signup prevented?** The public registration service accepts two permitted roles. Admin provisioning belongs to a trusted local or operator process.
11. **How do status codes help debug?** 401 means the request lacks valid authentication, 403 means permission failed, and 409 identifies a business conflict. Availability competition normally yields 409.
12. **What prevents an untrusted browser from setting the charge?** The request supplies a booking ID. The service reads the stored quote and selects the amount and currency itself.
13. **What happens at graceful shutdown?** The API stops accepting new HTTP work and closes database and Redis connections after in-flight requests. The worker stops polling and closes BullMQ. A deadline handles hangs.
14. **How do you trace one request across processes?** The HTTP span stores its trace and span IDs in an outbox event. The worker starts a child span from that event.
15. **What does the measured throughput describe?** It describes a named local workload, code revision, dependency versions and request mix. It cannot establish capacity for a production fleet.

## Reservations and MongoDB

16. **What is the overlap predicate?** An existing interval overlaps when its start is before the requested end and its end is after the requested start.
17. **Why use half-open intervals?** A booking ending at 10:00 makes a booking beginning at 10:00 possible. Endpoints do not count as overlapping.
18. **Why use timezone-bearing times?** A naive local clock can be interpreted differently by two clients. A date-only input is UTC midnight, while a timestamp specifies a real instant.
19. **Why does a transaction around check-and-insert permit overlap?** Snapshot readers can both see no booking and insert different rows. The database has no shared modified document to resolve.
20. **What does `reservationVersion` accomplish?** Each command writes the same vehicle document. That makes MongoDB detect competing transactions for the same vehicle.
21. **Why begin with the vehicle write?** Once the guard is obtained, all other successful commands for that vehicle have serialized with it. The same session reads intervals and mutates state.
22. **Can requests for different cars proceed concurrently?** Yes. They write different guard documents. Shared infrastructure such as the connection pool can still become a bottleneck.
23. **What changes on a transient transaction retry?** The driver can re-run the callback in a new transaction and snapshot. The retried request sees the latest committed booking.
24. **What happens when commit result is unknown?** The driver retries commit against the existing transaction. A client that lost its HTTP response can use the same idempotency key to recover its hold.
25. **Why avoid I/O to Razorpay inside `withTransaction`?** The callback can repeat. External side effects cannot roll back with MongoDB.
26. **What does the partial unique index do?** It reserves a chosen request key for one actor when the key is a string. Old rows without keys can coexist.
27. **What is a price snapshot?** It is the authoritative quote stored with a booking and used by checkout. A listing price update cannot change that amount.
28. **What is the difference between a hold deadline and deletion?** A deadline stops the hold from blocking new dates. The worker marks it expired while retaining financial and timeline history.
29. **How do maintenance windows compete with bookings?** The owner command uses the same guard and interval predicate. An overlapping customer hold and maintenance block cannot both succeed.
30. **What does calendar availability guarantee?** It reports the current visible blocks. The command checks again before committing because another writer could act after the read.

## Money and webhooks

31. **Why use integer paise?** One integer expresses an exact quote amount at the gateway boundary. It avoids binary floating-point accumulation in pricing and signatures.
32. **What makes the quote versioned?** The policy version is part of the stored quote. Existing rows remain readable if a future release introduces a new policy.
33. **How does the assistant handle a changed price?** It compares the proposed quote with the new server price under the vehicle guard. Approval fails and the customer can review again.
34. **How does a historical booking without a quote pay?** It uses its recorded total, converted to paise. The gateway never recalculates from the listing.
35. **What is a payment intent in this project?** It is a durable record linking a booking, customer, amount, currency and eventual gateway order ID.
36. **Why persist the intent before contacting a provider?** A response can disappear after the provider creates an order. The stable intent receipt gives reconciliation a way to match it.
37. **What does payment idempotency cover?** The same user and booking return the same known order. Binding a key to a different booking conflicts.
38. **When does reconciliation leave an order for manual review?** When an absent or ambiguous provider response cannot prove which created order belongs to the intent.
39. **Why query the provider after a browser callback?** The callback signature binds IDs. The server also checks that the provider recorded the expected capture.
40. **Why use the original request bytes for a webhook?** Razorpay signs those bytes. Parsing and serializing JSON can change whitespace or field order and change the digest.
41. **Why compare signatures with `timingSafeEqual`?** Given equal-length digests, it avoids leaking the matching prefix through a comparison that short-circuits.
42. **What can a duplicate provider event ID change?** The stored ID and digest bind it to the original content. Repeating the same body leaves a single inbox entry, and a changed body conflicts.
43. **What if capture arrives before its payment order is known?** The inbox retains the message for later processing. A timeout can take the item to review.
44. **What if a failure arrives after capture?** A paid payment stays paid. The later message can be acknowledged without applying a backward transition.
45. **How do late captures work?** Money is recorded, the expired booking stays expired, and a refund obligation is stored. A newer hold keeps its dates.

## Workers and events

46. **What is a transactional outbox?** An event row saved alongside a domain write in the same transaction. After commit they either both exist or both aborted.
47. **What happens if Redis is down after creation?** The booking and pending event remain in MongoDB. Dispatch retries when queue connectivity returns.
48. **What is a lease in this flow?** A temporary MongoDB claim allows one publisher to work on a row. Another publisher can reclaim it after the due time.
49. **How does a stable job ID help?** The combination of event ID and generation lets BullMQ identify repeated enqueue attempts while a job exists.
50. **Can the same job execute twice?** Yes. A crash can happen after a database commit and before acknowledgement. The consumer's durable receipt and completion check make the repeat harmless.
51. **What commits with a notification?** The optional trust history and score update, the notification and the durable event completion all share a transaction.
52. **How do you avoid incrementing trust twice?** Completion is checked when delivery reads the outbox. The trust history uses the event ID, with the score and marker written in the same transaction.
53. **What is exponential backoff?** Each retry waits longer after failure. The configured retry count caps attempts.
54. **Why apply jitter?** If many jobs fail together, randomized delays spread the next attempts across time.
55. **What is the dead letter and how is it replayed?** A failed outbox row requires administrator action. Replay creates a new job generation and records who requested it.
56. **Why does the consumer check generation?** An old job can arrive after an operator has scheduled a new generation. A mismatched generation cannot apply a stale delivery.
57. **How do you prove API-to-worker tracing?** Read the event's saved trace and find a worker JSON span with that trace ID and matching parent span ID.
58. **What evidence shows a durable event survives loss of Redis data?** The isolated lab clears its Redis queue after enqueue and before delivery. On restart the publisher reclaims the row and one notification appears.

## Redis, capacity and indexes

59. **What is cached?** The default public catalog page under one generation. Personalized information, quotes and reservations come from their authoritative services.
60. **What invalidates a cached page?** A successful listing or review mutation advances the Redis generation. Old keys expire on their own.
61. **Why use a cache fill lease?** Many simultaneous misses would otherwise launch overlapping MongoDB reads. One process publishes a filled value while others wait briefly.
62. **Why compare a lock token at release?** A slow loader can outlive its lease. It must not delete a new owner's lease or publish stale work as the current owner's fill.
63. **How does rate limiting work across sharing APIs?** They compute the same window and identity key. Lua increments the counter and sets the expiry as one Redis operation.
64. **What is the Redis failure policy?** Booking commands fall back to an atomic MongoDB counter. Sensitive admission returns 503, and public inventory reads are bounded at the API.
65. **Why place city, visibility and availability before price in the index?** They are equality predicates. Within that prefix the database can follow the index's price ordering.
66. **Why set collation on the query and index?** Case-insensitive equality must use matching rules for index order and key lookup.
67. **What does `explain("executionStats")` tell you here?** It reports the winning plan, document and key counts, output size and execution time. Compare the returned IDs before claiming a useful improvement.
68. **Why might p95 grow despite a fast index?** It also includes network, queue, connection-pool and lock waits. Index performance is one component of end-to-end latency.

## Agent boundary and verification

69. **What actual tool can the language provider choose?** A single inventory search tool with Zod-validated arguments. Application code determines availability and price.
70. **What happens if the model proposes an unknown tool?** Validation fails. The API uses structured form fields or asks for the missing city and dates.
71. **How does the assistant avoid congestion when the provider fails?** It applies a timed request, concurrency limit and circuit breaker. The structured fallback still searches MongoDB inventory.
72. **Why does an approval need both an actor and a fingerprint?** The actor owns the proposed operation. The fingerprint binds the precise quote and interval shown for this proposal.
73. **How do concurrent approvals create one hold?** Approval and its resulting booking link commit in one transaction. A retried approval reads the recorded booking and returns it.
74. **How does RentX resume a booking stream on another instance?** Each timeline position is a durable event ID. The API authorizes the booking, reads entries after the last ID and sends heartbeats. A new connection can use either process because both read the same MongoDB document.
75. **Which results would you put on your resume?** Cite the measured invariant, actual workload and architecture. Describe the sandbox and fixture boundaries and state which operational assumptions still need production validation.

76. **Why sort rental demands by priority and number of eligible vehicles?** It gives scarce requests a chance before flexible ones take their only option. It is a greedy choice with measured fixture results and no global optimality guarantee.
