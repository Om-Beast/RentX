# Architecture decisions

| Problem | Considered | Selected | Trade-off |
| --- | --- | --- | --- |
| Correct overlapping reservations | Independent inserts, Redis lock, time buckets, serializable SQL | Write the vehicle in the same MongoDB transaction as the interval check and booking. Keep arbitrary timestamp intervals. | The hottest vehicle limits write parallelism. Every writer must use the same protocol. |
| Durable asynchronous effects | Fire an in-memory event, queue first, distributed transaction with Redis | Store an outbox event in the database transaction. Use it as the source of truth for BullMQ. | Delivery is eventually consistent and may repeat. The consumer must be idempotent. |
| Uncertain provider writes | Retry POST immediately, depend on the browser handler, reconcile remotely | Record intent and lookup receipt or existing refund before another financial side effect. | An ambiguous response can require an administrator decision. |
| Fleet deployment | New service per module, one process for everything, independently deployed entrypoints in one codebase | Modular monolith with worker processes, Nginx and multiple stateless APIs. | API and workers share schema change coordination. They can scale separately. |
| Catalog latency | Cache every query, apply aggressive TTLs, cache authoritative availability | Cache the default public catalog generation for 20 seconds. Conditional fill uses a bounded Redis lease and MongoDB backpressure. | Complex queries bypass the cache. Published price and availability may be fresher than a cached list item. |
| AI integration | Free-form responses, unrestricted agent tools, deterministic form only | One constrained, typed search tool and a separate human-approved domain command. | Useful requests must resolve to explicit city and dates. Agents cannot initiate payments. |
| Secure ownership | Trust request IDs or JWT role claims, current database checks | Verify HS256 token, load account, enforce current role and check ownership on each resource. | Each protected request reads the account. Immediate suspension is worth the read. |

Read the [transaction, queue and failure diagrams](SYSTEM_DESIGN.md) and the [module reading order](START_HERE.md).
