# Fleet scheduling

Sign in as a fleet owner and open `/fleet-schedule`, or call `POST /api/fleet/plan`. The plan uses the owner's active available listings and the same blocking states as the reservation engine. Its output is a preview. The vehicle link includes the requested dates, and normal customer checkout rechecks the choice in a transaction.

## How the implementation works

1. Validate up to 40 demand items, unique IDs, time ranges and numeric priorities. Filter by owner and requested cities. Bound inventory to 100 vehicles and historical blocks to 5,000.
2. Load existing hard reservations, maintenance and current holds. Each vehicle gets a sorted non-overlapping timeline, even if legacy rows overlap. A binary search checks the immediate predecessor and successor of a new interval.
3. Compute eligible vehicles for each request by city, category, transmission, capacity and availability. First-fit walks demand in input order and uses the first eligible vehicle. The second strategy tries larger priorities, then requests with fewer initial options, then earlier pickups. It chooses the smallest available seat capacity that fits.
4. Add each tentative assignment to the in-memory timeline. Report an advisory waitlist sorted by priority and a reason for each unassigned item. No planned or historical booking is mutated by a preview.

For `R` requests and `V` vehicles, candidate generation takes up to `R × V` checks, each logarithmic in the number of normalized intervals on that vehicle. Sorting and merging the existing ranges costs up to `B log B` for `B` blockers. Inserting a tentative assignment can move up to the timeline's length in an array. Memory is bounded by the existing intervals and the request-to-candidate pairs. The greedy algorithm can produce a suboptimal assignment on more complex demand. Exact matching across overlapping time windows would require a more involved model and stronger evidence that operators need it.

## Reproduce the comparison

[The lab case](../backend/experiments/scheduling.mjs) evaluates two owners, two vehicle types of capacity, one maintenance block and nine demand items. It independently checks seat counts, dates, ownership and every overlap. The two methods use the same fixtures and available fleet hours. [Measured results](BENCHMARKS.md) · [TypeScript implementation](../backend/src/engine/scheduling.ts) · [UI](../frontend/src/pages/FleetSchedule.jsx)
