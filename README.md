# RentX

RentX is a vehicle-rental marketplace with concurrency-safe reservations, resilient sandbox checkout and a booking assistant that needs customer approval before it can reserve a vehicle.

**100 overlapping requests → 1 committed hold across 2 APIs.** The lab used MongoDB, Redis, Nginx and an independent BullMQ worker. It also tested duplicate webhooks, worker crashes and queue recovery. [Measured results](docs/BENCHMARKS.md)

[Implementation PR](https://github.com/Om-Beast/RentX/pull/1) · [Architecture](docs/SYSTEM_DESIGN.md) · [API contract](backend/openapi.json) · [Start learning](docs/START_HERE.md) · [Earlier hosted demo](https://rent-x-sd4b.vercel.app)

![RentX booking assistant showing a server-generated quote and its approval action](docs/evidence/assistant-desktop.png)

## Backend

- **Reservations** use a per-vehicle transaction write and exact interval overlap checks. The database commits the hold, immutable quote and outbox together.
- **Payments** use actor-scoped intents, raw signed webhooks, explicit state transitions and reconciliation for uncertain order and refund outcomes.
- **Workers** use durable leases, stable job IDs, bounded retries, idempotent delivery and administrator-only replay.
- **Redis** coordinates rate limits and caches the public catalog. Booking correctness stays in MongoDB through Redis outages.
- **Fleet and booking updates** include an owner-scoped allocation preview and resumable booking status streams. **Booking assistant** validates a single search tool and supports structured fallback. A customer reviews and explicitly approves a stored quote before booking.

## Run it locally

Use Node.js 24 for development and Docker Compose v2 for the full stack. Copy `.env.example` to `.env`, set `JWT_SECRET` to a generated random secret, then run `docker compose up --build --wait`. Open [RentX on localhost](http://127.0.0.1:8080) or view the [engineering evidence page](http://127.0.0.1:8080/engineering). [Setup, demo accounts and provider configuration](docs/DEPLOYMENT.md)

## Deploy on AWS

Terraform in [`infra/`](infra) runs the same two-API + worker topology on AWS: ECS Fargate behind an ALB, ElastiCache Redis, React on S3 + CloudFront, secrets in SSM, and GitHub Actions deploying through OIDC with automatic rollback. [Architecture, cost and step-by-step setup](docs/AWS_DEPLOYMENT.md)

## Verify

Run the isolated lab to reproduce the published claims. The test harness can run all core results with no provider credentials. [Commands](docs/TESTING.md) · [Status and limits](PROJECT_STATUS.md) · [Runbook](docs/OPERATIONS_RUNBOOK.md)

## Learn and demonstrate

Start with one booking request and follow it through the transaction, webhook and worker. [14-day guide](docs/START_HERE.md) · [76 interview questions](docs/INTERVIEW_GUIDE.md) · [Demo walkthrough and resume bullets](docs/DEMO.md)
