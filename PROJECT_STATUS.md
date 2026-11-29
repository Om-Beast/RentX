# RentX backend engineering

Base revision `6615913`. Work proceeds on the dedicated implementation branch. The default branch is the deployed version.

| Baseline finding | Implementation target | Acceptance check |
| --- | --- | --- |
| Two overlapping bookings can insert different rows in one snapshot | Write the vehicle document before checking intervals | One hold from 100 concurrent requests |
| Booking expiry has a destructive TTL index | Logical expiry and guarded index migration | Expired records survive a new hold |
| Webhooks reserialize JSON and acknowledge errors | Raw HMAC, durable inbox and monotonic captures | Duplicate, delayed and invalid events |
| API-local cron and counters | MongoDB outbox, independent BullMQ worker and shared rate limits | Kill workers, restart Redis and inspect MongoDB |
| Public registration accepts an administrative role | Provision privileged roles separately | Public registration regression |
