# Engineering evidence

The tables below describe one clean checkout of [the measured code revision](https://github.com/Om-Beast/RentX/commit/374cb66a79b3457bad712b705c9bc8a16dd6aabd), run on 30 November 2026 India time. The lab ran Node.js 24.22.3, MongoDB 7.0.24, Redis 7.2.7 and Nginx 1.28 on Linux. It used two independent API processes and one MongoDB replica set member on a host exposing nine logical CPUs and 9,967 MiB of memory.

[Raw observations and query plans](../frontend/public/evidence/observations.json) · [Per-request HTTP samples](evidence/http-samples.json) · [Reproduction](TESTING.md)

## Eight experiments

| Experiment | Measured outcome |
| --- | --- |
| Overlapping reservations | 100 simultaneous POSTs using 100 customer accounts, 50 through each API. 1 HTTP 201, 99 HTTP 409 with the booking conflict code, and exactly 1 blocking MongoDB row. |
| Duplicate and out-of-order webhooks | 12 concurrent copies of one signed capture produced 1 inbox row and 1 capture transition. The branch also processed the same event under another ID, ignored a late failure after payment, sent the wrong amount to review and completed 1 late-capture fixture refund. |
| Crash recovery | Publisher killed after enqueue and consumer killed after commit. A restarted consumer acknowledged the job with 1 notification. A separate event survived loss of Redis queue data. Five failures triggered a dead letter, a customer received 403 on replay, and an administrator replayed generation 1. Three scenarios produced 3 events with 3 notifications. API and worker spans shared the stored trace ID. |
| Distributed rate limit | One customer sent 12 requests across both APIs. A single window allowed 10 and rejected 2. The test verified the database held 1 booking for the replayed key. |
| Cache | 200 requests per mode. Cache bypass delivered 416.75 req/s with 23.657 ms p95. Warm cache delivered 1,191.88 req/s with 6.967 ms p95 and 200 hits. After a listing update an eight-request cold burst had 1 fill and 7 hits. |
| Query execution | The same query against 1,208 vehicles returned the same 5 IDs. Keys and documents examined fell from 1,208 each to 5 each. The winning plan removed its blocking sort. The recorded execution time was 2 ms before and 1 ms after. |
| Redis process stopped | 20 overlapping requests split 10 and 10 across both APIs. 1 hold, 19 conflicts and 1 blocking row. Login returned HTTP 503 during the outage. |
| Assistant authorization and fallback | Five disallowed approval cases created 0 bookings. Two concurrent valid approvals returned 1 booking. The test also rejected an expired proposal, a changed price and an unknown tool. Valid structured searches continued after a simulated provider failure. |

The lab also rejected a partial overlap, admitted adjacent intervals, injected a transient transaction failure and an uncertain commit acknowledgement, and verified cancellation, maintenance and late capture with an expiry sweep. An idempotent reservation replay returned the same booking after both APIs restarted.

## HTTP and process measures

| Workload | Requests | Requests/sec | p50 ms | p95 ms | p99 ms | Unexpected errors | CPU seconds | RSS start → end, MiB |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Healthy hot-vehicle burst | 100 | 56.46 | 1399.254 | 1741.777 | 1757.051 | 0 | 8.87 | 413 → 513 |
| Redis-outage hot-vehicle burst | 20 | 107.95 | 138.372 | 181.439 | 184.259 | 0 | — | — |
| Public catalog, cache bypass | 200 | 416.75 | 14.550 | 23.657 | 29.400 | 0 | 1.50 | 458 → 499 |
| Public catalog, warm cache | 200 | 1191.88 | 4.992 | 6.967 | 7.821 | 0 | 0.26 | 438 → 440 |

HTTP timing covers the local client through Nginx and receipt of the body. Percentiles use nearest rank. The throughput denominator is the measured wall-clock time for the full workload. With positive and conflict responses both expected, the healthy contention burst had a 0% unexpected error rate. The CPU and RSS readings sum two API processes, MongoDB, Redis and the Nginx master. The load generator and Nginx worker are outside that resource sample. RSS is a point-in-time reading of a specific process mix. Cached and bypass runs each warmed up for 20 requests and issued 25 groups of eight. The cache run restarted the APIs before warming, so the RSS snapshots cannot isolate cache memory savings.

The 20-request Redis-outage run and 100-request healthy run have different contention levels. The local numbers measure this fixture workload. Cross-region latency, failover to another MongoDB member and production load remain unmeasured.

## Scheduling and live updates

| Synthetic scheduler strategy | Fulfilled | Waitlisted | Vehicle-hours used | Utilization of 336 available hours | Violations | Algorithm time |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| First fit | 4 | 5 | 192 | 57.14% | 0 | 0.517 ms |
| Priority and fewest options first | 7 | 2 | 336 | 100% | 0 | 0.529 ms |

The same nine demand items and maintenance interval ran through both strategies. Neither simulation wrote a booking. Algorithm time covers the in-memory plan only. [Scheduling design](FLEET_SCHEDULING.md)

The booking stream returned 403 to another customer. The owner of the booking received its creation on API 2. The same customer then resumed on API 1 and received event 2, the cancellation.

## Verification scope

- Jest passed 110 of 110 tests across eight suites. Its compiled TypeScript engine coverage was 49.65% of lines and 65.17% of branches. This count excludes worker and browser executions in the separate lab.
- Chromium 141 exercised the quote review at 1280 px and 390 px, saw zero horizontal overflow at the mobile width, created one hold after approval, recovered checkout after reload, and downloaded a paid receipt. The browser also displayed a live owner confirmation, rendered the evidence page and opened the planned vehicle with its dates prefilled. Gateway checkout and capture used local adapters. [Desktop](evidence/assistant-desktop.png) · [Mobile](evidence/assistant-mobile.png)
- TypeScript build and checking, OpenAPI validation, frontend lint and frontend build passed. The production-only audit reported zero advisories for either package at execution. The full backend audit reported 19 moderate development advisories and no high or critical advisories.
- The fictional inventory and financial payloads belong to the isolated lab. Razorpay test credentials and Gemini credentials are needed for direct provider-backed measurements. The checked-in numbers count zero external provider calls.
