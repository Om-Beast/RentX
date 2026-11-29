# Demo and interview walkthrough

## Thirty seconds

RentX is a vehicle rental marketplace designed around a difficult backend problem. Two customers can request the same car for the same dates at the same time. MongoDB serializes competing writes. Razorpay test-mode intents and webhook processing preserve financial state through retries. An independent BullMQ worker can resume delivery from a durable MongoDB outbox.

## Two-minute product demo

1. Open `/assistant` as a demo customer. Search Bangalore with future dates and choose an available vehicle.
2. Review the final quote. Mention that the amount comes from the server and is stored with the proposal.
3. Approve the hold. Open checkout, then refresh to show the saved hold and price.
4. Show the status screen and receipt with the browser fixture. Keep the sandbox label visible.
5. Open the engineering evidence and show the 100-request result and two API instance IDs.

## Five-minute technical walkthrough

| Time | Screen and explanation |
| --- | --- |
| 0:00–0:50 | Read the 100-request result. Sketch two clients trying to book one vehicle. |
| 0:50–1:40 | Open `hold`. Point to the vehicle write, overlap predicate, booking insert and outbox insert. Explain where the driver retries. |
| 1:40–2:30 | Open `createOrder` and `processEvent`. Show the saved quote, provider receipt, raw webhook signature and monotonic state transitions. |
| 2:30–3:30 | Open `publishOne` and `deliver`. Walk through a process death between commit and acknowledgement. |
| 3:30–4:20 | Open the Redis and MongoDB evidence. Discuss the single shared quota, cache TTL and scanned documents. |
| 4:20–5:00 | Show the assistant approval and the deployment boundary. Give one known scale limit and one realistic improvement. |

For a ten-minute design discussion, add one minute each on isolation level and read/write conflicts, client retries after a lost response, queue loss recovery and reconciliation, cache consistency, and capacity trade-offs. Start each segment from a specific line in the [code map](START_HERE.md). Record locally with fixture accounts. Keep credentials, personal data and unrelated browser tabs out of the recording.

## Resume options

Choose the bullets that match the position and prepare to explain the test workload.

- Built a TypeScript reservation engine on MongoDB transactions. Verified one durable hold and 99 expected conflicts under 100 simultaneous overlapping HTTP requests routed across two APIs.
- Implemented a transactional outbox and idempotent BullMQ delivery. Recovered a queued event after Redis data loss and resumed after process kills at both dispatch and acknowledgement boundaries.
- Implemented Razorpay sandbox order reconciliation, raw-body HMAC verification and deduplicated webhooks. Twelve simultaneous copies produced one capture transition in an isolated integration run.
- Improved warm catalog p95 from 14.715 ms to 6.855 ms in a 200-request-per-mode local test. A separate compound index reduced documents examined from 1,208 to 5 for the same query results.
- Shipped a tool-calling booking assistant that verifies customer ownership and quote approval before using the reservation engine. Five denied approval cases created zero bookings in fixture-backed evaluation.

## Founder-facing paragraph

I built RentX to learn what happens after a booking request leaves the browser. The project includes a two-instance test environment, a MongoDB reservation invariant, idempotent sandbox payments and a durable worker. I can walk through the exact code paths and show the experiment that sends 100 overlapping requests and verifies one booking in the database.
