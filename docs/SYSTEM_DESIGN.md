# RentX — System Design

## Overview

RentX is a full-stack vehicle rental marketplace built for India's peer-to-peer rental market. It connects vehicle owners (Fleet Owners) with renters (Customers) through a secure, payment-integrated web platform.

**Stack:** React + Vite · Node.js + Express 5 · MongoDB Atlas · Razorpay · Google Gemini AI · Cloudinary · Vercel + Render

---

## Architecture Diagram

```
┌──────────────────────────────────────────────────────────────────┐
│                          BROWSER (React)                         │
│  Vite SPA · Tailwind CSS · Lucide Icons · react-router-dom v7   │
│                                                                  │
│  ┌─────────────┐  ┌──────────────┐  ┌────────────────────────┐ │
│  │  AuthContext │  │ vehicleService│  │  payment.api / hooks  │ │
│  │  api (axios) │  │  (axios)     │  │  useCheckoutFlow      │ │
│  └──────┬──────┘  └──────┬───────┘  └──────────┬─────────────┘ │
│         │  baseURL=""    │  relative /api/*      │               │
└─────────┼────────────────┼───────────────────────┼───────────────┘
          │                │                       │
          ▼ HTTPS          ▼                       ▼
┌──────────────────────────────────────────────────────────────────┐
│                     VERCEL (CDN + Edge)                          │
│  Static SPA bundle · vercel.json rewrites /api/:path* → Render  │
└──────────────────────────────────────────────────────────────────┘
          │
          ▼ Proxy /api/*
┌──────────────────────────────────────────────────────────────────┐
│              RENDER (Node.js Backend — Free Tier)                │
│                                                                  │
│  Express 5  ·  ESM  ·  trust proxy 1                            │
│  CORS: localhost + rent-x-sd4b.vercel.app                        │
│  Rate limiting: express-rate-limit (per-route limits)            │
│                                                                  │
│  ┌──────────┐  ┌──────────┐  ┌──────────┐  ┌────────────────┐  │
│  │  /auth   │  │/vehicles │  │/bookings │  │  /payments     │  │
│  └──────────┘  └──────────┘  └──────────┘  └────────────────┘  │
│  ┌──────────┐  ┌──────────┐  ┌──────────┐  ┌────────────────┐  │
│  │   /ai    │  │ /reviews │  │  /admin  │  │/notifications  │  │
│  └──────────┘  └──────────┘  └──────────┘  └────────────────┘  │
│                                                                  │
│  JWT Auth Middleware · Error Handler · Structured Logging        │
└─────────────────────────────┬────────────────────────────────────┘
                              │
          ┌───────────────────┼───────────────────┐
          ▼                   ▼                   ▼
┌──────────────────┐  ┌──────────────┐  ┌───────────────────┐
│  MongoDB Atlas   │  │   Razorpay   │  │    Cloudinary     │
│  (Replica Set)   │  │  (Payments)  │  │ (Vehicle Images)  │
│  Transactions ✓  │  │  Webhooks    │  │  Upload Stream    │
└──────────────────┘  └──────────────┘  └───────────────────┘
          │
          ▼
┌──────────────────┐
│  Google Gemini   │
│  gemini-2.5-flash│
│  AI Discovery    │
│  Trip Planner    │
│  Descriptions    │
└──────────────────┘
```

---

## Key Data Models

### User
```
role: CUSTOMER | FLEET_OWNER | ADMIN
trustScore: 0–1000 (default 500)
isVerified: boolean
```

### Vehicle
```
owner: ref User
type: car | bike | scooter | suv | sedan | hatchback | luxury | ev | other
pricePerDay: Number  ← canonical price field (NOT rentPerDay)
images: [String]     ← Cloudinary URLs
listingStatus: active | inactive | suspended
isAvailable: boolean
demoKey: String      ← for idempotent seed migrations
Indexes: (owner), (type, city, listingStatus, isAvailable)
```

### Booking
```
user: ref User       ← the renter
vehicle: ref Vehicle
pickupDate / returnDate: Date
status: pending_payment | payment_held | confirmed | active |
        completed | cancelled | pending_cancel | cancel_approved |
        no_show | disputed
totalAmount: Number  ← canonical field (NOT totalPrice)
ACTIVE_BOOKING_STATUSES exported for overlap checks
```

### Payment
```
booking: ref Booking
razorpayOrderId: String
razorpayPaymentId: String
idempotencyKey: String (unique sparse)  ← prevents duplicate orders
status: created | captured | refunded | failed
```

---

## Critical Engineering Decisions

### 1. Atomic Booking with MongoDB Transactions

**Problem:** Two concurrent booking requests for the same vehicle and overlapping dates would both pass a naive "check availability" query, resulting in a double-booking.

**Solution:** MongoDB replica set transaction wraps the overlap check + insert atomically.

```js
// booking.service.js
const session = await mongoose.startSession();
session.startTransaction();

// Read: Does any ACTIVE booking overlap this date range?
const conflict = await Booking.findOne({
  vehicle: vehicleId,
  status: { $in: ACTIVE_BOOKING_STATUSES },
  pickupDate: { $lt: end },
  returnDate: { $gt: start },
}).session(session);

if (conflict) throw new ConflictError("Dates unavailable");

// Write: Insert new booking — atomic with the read above
const booking = new Booking({ ... });
await booking.save({ session });

await session.commitTransaction();
```

**Interview answer:** "The check-then-insert pattern has a race condition. We fix it with a MongoDB session transaction — both the overlap query and the insert run in the same session, so two concurrent writes serialize. MongoDB Atlas runs as a replica set, so transactions are available by default."

### 2. Server-Authoritative Pricing

The frontend **never** sends a payment amount. The backend always recomputes from first principles:

```
baseAmount = pricePerDay × rentalDays
gstAmount  = baseAmount × 0.18
platformFee = ₹99 (flat)
deposit     = securityDeposit ?? ₹1000
totalAmount = baseAmount + gstAmount + platformFee + deposit
```

The Razorpay order is created with this server-computed amount. If the frontend tries to pass a modified amount, it's ignored.

### 3. Payment Idempotency

`Payment.idempotencyKey` has a unique sparse index. If a client retries the same `x-idempotency-key`, the service returns the existing order instead of creating a new Razorpay order. This prevents duplicate charges on network retries.

### 4. AI Security — Untrusted Model Output

All Gemini output is treated as **untrusted user input**:

- **City strings** are escaped for regex metacharacters (`escapeRegex()`) before use in MongoDB `$regex` — prevents ReDoS.
- **Type/transmission/fuelType** are validated against known enum sets — prevents operator injection.
- **maxPrice/seats** are validated as positive finite numbers within bounds.
- **Trip Planner vehicleId** is validated against the real DB list before use — prevents hallucinated IDs from reaching the database.
- **Rental cost** is always computed server-side from `pricePerDay × days` — AI's cost estimates are displayed as informational estimates only.

See [AI_DESIGN.md](./AI_DESIGN.md) for full details.

### 5. Trust Score System

Each account has a `trustScore` (0–1000, default 500). Events that increase/decrease it:

| Event | Delta |
|-------|-------|
| Booking completed on time | +20 |
| Cancellation (renter) | −15 |
| No-show | −50 |
| Positive review received | +10 |
| Payment dispute | −30 |

Score is clamped to [0, 1000] — never overflows. See `trust.service.js`.

### 6. Vercel Proxy Pattern

The frontend uses **empty `baseURL`** (relative paths like `/api/...`). Vercel's `vercel.json` rewrites `/api/:path*` → the Render backend. In development, Vite's proxy does the same.

```json
// frontend/vercel.json
{ "rewrites": [{ "source": "/api/:path*", "destination": "https://rentx-1-ltjq.onrender.com/api/:path*" }] }
```

This means no `VITE_API_URL` env var is needed in Vercel dashboard. CORS is handled by Express against the Vercel origin.

---

## Rate Limiting

| Endpoint group | Limit |
|---------------|-------|
| All `/api/*` | 200 req / 15 min per IP |
| Auth (`/login`, `/register`) | 20 req / 15 min per IP |
| AI endpoints | 30 req / 15 min per IP |
| Payments | 50 req / 15 min per IP |

Test environment bypasses all limits (`isTest` check in middleware).

---

## Image Upload

Cloudinary images are uploaded via `upload_stream()` (multer memory storage → stream to Cloudinary). Images are scoped to `rentx/vehicles/<vehicleId>/` folder. A custom `CloudinaryStreamStorage` class replaces the removed `multer-storage-cloudinary` package (which conflicted with cloudinary@2).

---

## Deployment

| Service | Provider | URL |
|---------|----------|-----|
| Frontend | Vercel | https://rent-x-sd4b.vercel.app |
| Backend | Render (free) | https://rentx-1-ltjq.onrender.com |
| Database | MongoDB Atlas | Shared cluster (M0) |
| Images | Cloudinary | Free tier |
| Payments | Razorpay | Test mode |
| AI | Google Gemini | gemini-2.5-flash |

## CI/CD

GitHub Actions (`.github/workflows/ci.yml`) runs on every push/PR to `main`:

```
backend: npm ci → npm test (76 tests) → npm audit --audit-level=high
frontend: npm ci → npm run build
```

Both jobs run in parallel on `ubuntu-latest` with Node.js 20.
