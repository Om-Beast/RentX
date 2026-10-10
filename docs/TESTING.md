# RentX — Testing Guide

## Test Summary

| Suite | Tests | Coverage |
|-------|-------|----------|
| `auth.test.js` | Auth flows (register, login, token, roles) | Full auth module |
| `booking.test.js` | Booking creation, overlap detection, TOCTOU concurrency | Booking service + model |
| `admin.test.js` | Admin CRUD, role enforcement, suspension flows | Admin module |
| `trust.test.js` | Trust score events, bounds (0–1000), delta calculations | Trust service |
| `migration.test.js` | Demo image migration idempotency, Cloudinary mocking | Migration job |
| **Total** | **76 tests** | 5 suites |

---

## Running Tests

```bash
cd backend
npm test
```

CI-safe environment variables (already in `ci.yml`):

```env
NODE_ENV=test
JWT_SECRET=test_secret_key_for_ci_only_not_real_minimum_64_chars_rentx_portfolio_2025
RAZORPAY_KEY_ID=rzp_test_dummy
RAZORPAY_KEY_SECRET=dummy_razorpay_secret_32chars_ok_
RAZORPAY_WEBHOOK_SECRET=dummy_webhook_secret_32chars_ok__
GEMINI_API_KEY=dummy_gemini_key
FRONTEND_URL=http://localhost:5173
```

**Expected output:**
```
Test Suites: 5 passed, 5 total
Tests:       76 passed, 76 total
```

---

## Test Infrastructure

### MongoDB Memory Server

Tests use `mongodb-memory-server` running as a **single-node replica set** (`MongoMemoryReplSet`).
A replica set is required because booking creation uses MongoDB transactions.

```js
// tests/setup.js
import { MongoMemoryReplSet } from "mongodb-memory-server";
const replSet = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
```

### ESM Jest Configuration

All test files import Jest globals explicitly (required for ESM `--experimental-vm-modules`):

```js
import { jest, describe, test, expect, beforeAll, afterAll, afterEach } from "@jest/globals";
```

This is NOT optional — omitting this causes `jest is not defined` runtime errors in ESM mode.

### Rate Limit Bypass

`rateLimit.middleware.js` exports an `isTest` check:
```js
if (process.env.NODE_ENV === "test") return next(); // bypass in test
```

This lets integration tests call rate-limited endpoints without throttling.

---

## Key Test Cases

### 1. Concurrency / TOCTOU Booking Test

```js
// booking.test.js
test("concurrent booking attempts: exactly one succeeds", async () => {
  const results = await Promise.allSettled([
    createBooking(vehicleId, dates),
    createBooking(vehicleId, dates),  // same dates — race condition
    createBooking(vehicleId, dates),
  ]);
  const successes = results.filter(r => r.status === "fulfilled");
  expect(successes).toHaveLength(1);  // only one must succeed
});
```

This verifies the MongoDB transaction prevents double-booking under concurrent load.

### 2. Trust Score Bounds Test

```js
// trust.test.js
test("trust score never exceeds 1000 or drops below 0", async () => {
  // Apply many positive events
  for (let i = 0; i < 100; i++) await trustService.applyEvent(userId, "BOOKING_COMPLETED");
  const user = await User.findById(userId);
  expect(user.trustScore).toBeLessThanOrEqual(1000);
});
```

### 3. Auth Token Tests

```js
// auth.test.js
test("expired token is rejected with 401", ...);
test("FLEET_OWNER cannot access ADMIN routes", ...);
test("registration with duplicate email returns 409", ...);
```

### 4. Migration Idempotency

```js
// migration.test.js
test("running migration twice does not duplicate Cloudinary uploads", async () => {
  await migrateDemoImages();
  await migrateDemoImages();
  // verify uploadStream was called exactly once per vehicle
});
```

---

## Frontend Build Verification

```bash
cd frontend
npm run build
```

Expected: exit 0, `dist/` created with bundled assets.

The build serves as a lint + type-check smoke test for JSX syntax errors.

---

## Security Audit

```bash
cd backend && npm audit --audit-level=high
cd frontend && npm audit --audit-level=high
```

Expected: 0 high/critical vulnerabilities.

---

## CI Pipeline (GitHub Actions)

File: `.github/workflows/ci.yml`

```
push/PR to main or develop
  ├── backend job
  │   ├── npm ci
  │   ├── npm test  (76 tests)
  │   └── npm audit --audit-level=high
  └── frontend job
      ├── npm ci
      └── npm run build
```

Both jobs run in parallel on `ubuntu-latest` with Node.js 20.

---

## Adding New Tests

1. Create `backend/tests/<module>.test.js`
2. Import from `@jest/globals` (required for ESM):
   ```js
   import { describe, test, expect, beforeAll, afterAll } from "@jest/globals";
   ```
3. Use `connectForTests()` and `disconnectAfterTests()` from `tests/testDb.js`
4. All test data is in memory — no Atlas connection needed

---

## What Is NOT Tested (and Why)

| Area | Reason |
|------|--------|
| Gemini AI responses | External service — mocked in tests that need it |
| Razorpay webhooks | Requires real Razorpay test event delivery; verified manually |
| Cloudinary uploads | Mocked in migration tests; real uploads verified in staging |
| Frontend E2E | No Playwright/Cypress setup yet — manual verification |
| Frontend unit tests | No Vitest setup yet — build check serves as smoke test |
