# RentX — AI Design Document

## Overview

RentX uses **Google Gemini (gemini-2.5-flash)** for three AI features. Every AI feature follows the same core principle:

> **AI extracts intent or generates text. The database and backend business logic make all decisions.**

The AI never creates bookings, never determines prices, never verifies payments, and never modifies the database directly.

---

## AI Features

### 1. Natural Language Vehicle Discovery (`POST /api/ai/discover`)

**What it does:**
User types: *"automatic SUV in Delhi under ₹2000/day"*
AI extracts: `{ type: "suv", city: "Delhi", maxPrice: 2000, transmission: "automatic" }`
Backend applies these as real MongoDB filters and returns live inventory.

**Security model:**
All extracted values are validated before use in any query:

| Field | Validation |
|-------|-----------|
| `type` | Must be in `VALID_TYPES` Set — no other string accepted |
| `transmission` | Must be `"manual"` or `"automatic"` — else null |
| `fuelType` | Must be in `VALID_FUEL_TYPES` Set |
| `city` | Escaped via `escapeRegex()` (all regex metacharacters replaced) + length ≤ 100 |
| `maxPrice` | Must be finite, positive, < 1,000,000 — then `Math.floor()` |
| `seats` | Must be integer 1–20 |

This prevents:
- **ReDoS** via pathological regex strings in `city`
- **MongoDB operator injection** via type/transmission fields (e.g., AI returning `{ "$gt": 0 }`)
- **Integer overflow** or out-of-bounds numeric values

**What AI does NOT do:**
- Decide which vehicles are available
- Rank or sort results (MongoDB does this)
- Generate inventory

---

### 2. AI Trip Planner (`POST /api/ai/trip-planner`)

**What it does:**
User provides source, destination, days, passengers, optional budget.
Backend queries real vehicles from DB → AI picks a vehicle from the provided list and generates an itinerary.

**Grounding mechanism — prevents hallucination:**

```
┌──────────────┐     ┌────────────────────────────────────┐
│  User Input  │────▶│  Validate input (controller)       │
└──────────────┘     └─────────────────┬──────────────────┘
                                        │
                     ┌─────────────────▼──────────────────┐
                     │  DB Query: real vehicles matching    │
                     │  seats ≥ passengers, budget filter  │
                     └─────────────────┬──────────────────┘
                                        │ vehicle list (real IDs)
                     ┌─────────────────▼──────────────────┐
                     │  Gemini: pick vehicleId from list,  │
                     │  generate itinerary, fuel estimate  │
                     └─────────────────┬──────────────────┘
                                        │ AI response
                     ┌─────────────────▼──────────────────┐
                     │  Validate: vehicleId ∈ real DB list?│
                     │  If not → fallback to top-rated     │
                     └─────────────────┬──────────────────┘
                                        │
                     ┌─────────────────▼──────────────────┐
                     │  Override rental cost server-side:  │
                     │  rentalCost = pricePerDay × days    │
                     │  (AI's cost numbers are discarded)  │
                     └─────────────────┬──────────────────┘
                                        │
                     ┌─────────────────▼──────────────────┐
                     │  Return: vehicles, recommendedVehicle│
                     │  (with real ID for detail page link),│
                     │  tripPlan, costAnalysis, travelTips  │
                     └──────────────────────────────────────┘
```

**Key safety properties:**
- Gemini cannot hallucinate a vehicle that doesn't exist — the returned `vehicleId` is checked against the real DB list
- Rental cost is always computed server-side from `pricePerDay × days`
- Fuel estimate is validated as a finite positive number < 500,000 before use
- Vehicle detail page link uses the real MongoDB `_id`

---

### 3. Fleet Listing Description Generator (`POST /api/ai/generate-description`)

**What it does:**
Fleet owners provide vehicle specs (brand, model, year, type, features, city).
AI generates a professional 120–200 word listing description.
Owner reviews and edits before publishing — AI is a drafting tool, not an auto-publisher.

**Auth:** Requires `FLEET_OWNER` role JWT.

---

### 4. Explainable Recommendations (`GET /api/ai/recommendations`)

**What it does:**
User provides preferences (type, city, maxBudget, transmission).
Backend queries matching vehicles deterministically (no AI in the filter logic).
AI generates a 1-2 sentence explanation for *why* these vehicles match the preferences.

**Auth:** Requires authenticated user JWT.

---

## Gemini Integration Details

**Model:** `gemini-2.5-flash`
**Config:** `responseMimeType: "application/json"`, `temperature: 0.2` (low for deterministic extraction)
**Timeout:** 10 seconds (with `clearTimeout` on success to prevent timer leak)
**Prompt size cap:** 4000 characters (prevents runaway token usage)
**Fallback:** Every call provides a typed fallback value — AI unavailability never crashes the endpoint

```js
// gemini.service.js pattern
const aiResult = await geminiService.callGemini(prompt, fallbackValue);
// If Gemini times out or fails → returns fallbackValue
// Caller never throws unless fallback is null
```

---

## What AI Is NOT Used For

| Feature | Reason |
|---------|--------|
| Booking creation/approval | Real money and legal agreements — deterministic only |
| Payment amounts | Server-authoritative pricing, never AI-computed |
| Vehicle availability | Database decides, not AI |
| Trust score computation | Rule-based, auditable, not probabilistic |
| User identity verification | Requires human review |
| Review authenticity | Would be fabrication |

---

## Rate Limiting for AI Endpoints

All AI endpoints use `aiLimiter`: **30 requests per 15 minutes per IP**.

Rationale: Each Gemini call has a real API cost. Rate limiting prevents abuse and runaway spend in the portfolio demo context.

---

## Interview Talking Points

**Q: How do you prevent the AI from injecting malicious content into your database?**

> "Every field the AI returns is validated before any database operation. For city strings, we escape all regex metacharacters to prevent ReDoS. For enum fields like vehicle type, we validate against a known-safe Set — if the model returns anything outside that set, it's treated as null. Numeric values are bounds-checked. For the trip planner, we validate the returned vehicleId against the real database list — if it doesn't match, we fall back to the top-rated real vehicle. The AI is a text generator; the backend is the gatekeeper."

**Q: How is pricing handled with AI features?**

> "AI never sets prices. In the trip planner, Gemini returns a fuel estimate (which we validate) but the rental cost is always `pricePerDay × days` using the real database value. We display the AI's fuel estimate as an approximation with a clear disclaimer about assumptions."
