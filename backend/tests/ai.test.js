/**
 * AI SERVICE TESTS — Security, Validation, Grounding, Fallbacks
 *
 * Tests the AI layer in isolation by mocking gemini.service.js via
 * jest.unstable_mockModule (required for ESM) so Gemini is NEVER called
 * for real during tests.
 *
 * KEY SECURITY INVARIANTS TESTED:
 * 1. ReDoS: adversarial city strings must be escaped before use in $regex
 * 2. Injection: AI-returned type/transmission/fuelType must be allowlisted
 * 3. Hallucination: trip planner vehicleId must be validated against real DB list
 * 4. Server-side pricing: rental cost must come from DB, never from AI output
 * 5. Fallback: malformed/missing/timed-out Gemini responses must not crash the endpoint
 * 6. Prompt safety: user-supplied source/destination must be bounded before prompt construction
 */

// ESM jest.unstable_mockModule MUST be called before any imports of the mocked module.
import { jest, describe, test, expect, beforeAll, afterAll, afterEach } from "@jest/globals";

// We capture a reference to the mock function so tests can control what Gemini returns.
const mockCallGemini = jest.fn();

jest.unstable_mockModule("../src/modules/ai/gemini.service.js", () => ({
  default: { callGemini: mockCallGemini },
}));

// Dynamic imports AFTER the mock is registered
const { default: request } = await import("supertest");
const { default: mongoose } = await import("mongoose");
const { default: app } = await import("../src/app.js");
const { default: Vehicle } = await import("../src/models/Vehicle.js");
const { default: User } = await import("../src/models/User.js");
const { connectForTests, disconnectAfterTests } = await import("./testDb.js");

// ─── Test state ───────────────────────────────────────────────────────────────
let ownerToken;
let testVehicleId;
let testVehicle;

beforeAll(async () => {
  await connectForTests();
  await User.deleteMany({ email: /@aitest\.com$/ });
  await Vehicle.deleteMany({ name: "__AITestVehicle__" });

  // Create a fleet owner
  await request(app).post("/api/auth/register").send({
    name: "AI Test Owner", email: "owner@aitest.com",
    password: "password123", role: "FLEET_OWNER",
  });
  const ownerLogin = await request(app).post("/api/auth/login").send({
    email: "owner@aitest.com", password: "password123",
  });
  ownerToken = ownerLogin.body.token;

  const owner = await User.findOne({ email: "owner@aitest.com" });

  // Seed real vehicle in Delhi
  testVehicle = await Vehicle.create({
    owner: owner._id,
    name: "__AITestVehicle__",
    brand: "TestBrand",
    model: "TM1",
    year: 2023,
    type: "suv",
    description: "Test vehicle for AI tests",
    pricePerDay: 2000,
    securityDeposit: 2000,
    fuelType: "petrol",
    transmission: "automatic",
    seats: 5,
    location: "Delhi, India",
    city: "Delhi",
    isAvailable: true,
    listingStatus: "active",
    rating: 4.5,
  });
  testVehicleId = testVehicle._id.toString();
});

afterAll(async () => {
  await User.deleteMany({ email: /@aitest\.com$/ });
  await Vehicle.deleteMany({ name: "__AITestVehicle__" });
  await disconnectAfterTests();
});

afterEach(() => {
  mockCallGemini.mockClear();
});


// ─── A. Natural Language Discovery ────────────────────────────────────────────

describe("AI Discovery — POST /api/ai/discover", () => {

  test("Valid query returns vehicles from DB using AI-extracted filters", async () => {
    mockCallGemini.mockResolvedValueOnce({
      type: "suv", city: "Delhi", maxPrice: 5000,
      transmission: "automatic", fuelType: null, seats: null,
      understood: "SUV in Delhi under ₹5000",
    });

    const res = await request(app).post("/api/ai/discover").send({ query: "automatic SUV in Delhi under 5000" });
    expect(res.statusCode).toBe(200);
    expect(res.body.success).toBe(true);
    expect(Array.isArray(res.body.vehicles)).toBe(true);
    expect(res.body.vehicles.length).toBeGreaterThan(0);
    expect(res.body.vehicles[0].type).toBe("suv");
  });

  test("Short query (< 5 chars) is rejected with 400 before calling Gemini", async () => {
    const res = await request(app).post("/api/ai/discover").send({ query: "suv" });
    expect(res.statusCode).toBe(400);
    expect(res.body.success).toBe(false);
    expect(mockCallGemini).not.toHaveBeenCalled();
  });

  test("Missing query body is rejected with 400 before calling Gemini", async () => {
    const res = await request(app).post("/api/ai/discover").send({});
    expect(res.statusCode).toBe(400);
    expect(mockCallGemini).not.toHaveBeenCalled();
  });

  test("AI returns unknown vehicle type — filter.type is null, not passed to DB", async () => {
    mockCallGemini.mockResolvedValueOnce({
      type: "hovercraft", city: "Mumbai",
      maxPrice: null, transmission: null, fuelType: null, seats: null,
      understood: "hovercraft",
    });

    const res = await request(app).post("/api/ai/discover").send({ query: "a hovercraft in Mumbai please" });
    expect(res.statusCode).toBe(200);
    expect(res.body.filters.type).toBeNull();
  });

  test("ReDoS: adversarial regex city input is escaped and does not crash", async () => {
    const adversarialCity = "((((((a+)+)+)+)+)+";
    mockCallGemini.mockResolvedValueOnce({
      type: null, city: adversarialCity, maxPrice: null,
      transmission: null, fuelType: null, seats: null,
      understood: "adversarial",
    });

    const start = Date.now();
    const res = await request(app).post("/api/ai/discover").send({ query: "anything in a weird city please" });
    const elapsed = Date.now() - start;

    expect(res.statusCode).toBe(200);
    // Must complete quickly — allow 3s including network overhead
    expect(elapsed).toBeLessThan(3000);
    // No vehicles match the escaped adversarial string
    expect(res.body.vehicles.length).toBe(0);
  });

  test("City over 100 chars is treated as null (not passed to DB)", async () => {
    const longCity = "a".repeat(101);
    mockCallGemini.mockResolvedValueOnce({
      type: null, city: longCity, maxPrice: null,
      transmission: null, fuelType: null, seats: null,
      understood: "long city",
    });

    const res = await request(app).post("/api/ai/discover").send({ query: "long city name vehicle please" });
    expect(res.statusCode).toBe(200);
    expect(res.body.filters.city).toBeNull();
  });

  test("AI returns injection-style transmission — must be null (not in VALID_TRANSMISSIONS)", async () => {
    mockCallGemini.mockResolvedValueOnce({
      type: null, city: null, maxPrice: null,
      transmission: "$where",
      fuelType: null, seats: null,
      understood: "injection",
    });

    const res = await request(app).post("/api/ai/discover").send({ query: "show me all vehicles somehow" });
    expect(res.statusCode).toBe(200);
    expect(res.body.filters.transmission).toBeNull();
  });

  test("AI returns negative maxPrice — must be null", async () => {
    mockCallGemini.mockResolvedValueOnce({
      type: null, city: null, maxPrice: -9999,
      transmission: null, fuelType: null, seats: null,
      understood: "negative price",
    });

    const res = await request(app).post("/api/ai/discover").send({ query: "cheapest vehicle possible please" });
    expect(res.statusCode).toBe(200);
    expect(res.body.filters.maxPrice).toBeNull();
  });

  test("AI returns out-of-range seats (99) — must be null", async () => {
    mockCallGemini.mockResolvedValueOnce({
      type: null, city: null, maxPrice: null,
      transmission: null, fuelType: null, seats: 99,
      understood: "too many seats",
    });

    const res = await request(app).post("/api/ai/discover").send({ query: "a bus with 99 seats please" });
    expect(res.statusCode).toBe(200);
    expect(res.body.filters.seats).toBeNull();
  });

  test("Gemini fallback (all null) — returns 200 with results (no filter applied)", async () => {
    mockCallGemini.mockResolvedValueOnce({
      type: null, city: null, maxPrice: null,
      transmission: null, fuelType: null, seats: null,
      understood: "Could not parse query",
    });

    const res = await request(app).post("/api/ai/discover").send({ query: "something when AI fails completely" });
    expect(res.statusCode).toBe(200);
    expect(res.body.success).toBe(true);
    expect(Array.isArray(res.body.vehicles)).toBe(true);
  });

  test("Response does not leak GEMINI_API_KEY, JWT_SECRET, or MONGO_URI", async () => {
    mockCallGemini.mockResolvedValueOnce({
      type: "car", city: null, maxPrice: null,
      transmission: null, fuelType: null, seats: null,
      understood: "car",
    });

    const res = await request(app).post("/api/ai/discover").send({ query: "a car for tomorrow please" });
    const responseText = JSON.stringify(res.body);
    expect(responseText).not.toMatch(/dummy_gemini_key/);
    expect(responseText).not.toMatch(/JWT_SECRET/i);
    expect(responseText).not.toMatch(/MONGO/i);
  });
});


// ─── B. AI Trip Planner ───────────────────────────────────────────────────────

describe("AI Trip Planner — POST /api/ai/trip-planner", () => {

  test("Valid request returns grounded vehicle from real DB", async () => {
    mockCallGemini.mockResolvedValueOnce({
      recommendedVehicleId: testVehicleId,
      recommendedVehicleName: "TestBrand __AITestVehicle__",
      reason: "Best SUV for the trip.",
      tripPlan: [{ day: 1, title: "Depart Delhi", activities: ["Drive to Manali"] }],
      estimatedFuelCost: 3000,
      travelTips: ["Carry warm clothes"],
    });

    const res = await request(app).post("/api/ai/trip-planner").send({
      source: "Delhi", destination: "Manali", days: 3, passengers: 3,
    });

    expect(res.statusCode).toBe(200);
    expect(res.body.success).toBe(true);
    expect(res.body.recommendedVehicle).toBeTruthy();
    // vehicleId must match a real DB vehicle
    expect(res.body.recommendedVehicle.vehicleId).toBe(testVehicleId);
    expect(res.body.recommendedVehicle.vehicleName).toContain("TestBrand");
    expect(Array.isArray(res.body.tripPlan)).toBe(true);
  });

  test("Rental cost is server-computed: pricePerDay × days (AI cannot set it)", async () => {
    mockCallGemini.mockResolvedValueOnce({
      recommendedVehicleId: testVehicleId,
      recommendedVehicleName: "TestBrand __AITestVehicle__",
      reason: "Good vehicle.",
      tripPlan: [],
      estimatedFuelCost: 1000,
      travelTips: [],
    });

    const res = await request(app).post("/api/ai/trip-planner").send({
      source: "Delhi", destination: "Agra", days: 2, passengers: 2,
    });

    expect(res.statusCode).toBe(200);
    // 2000 (pricePerDay) × 2 (days) = 4000 — always server-side
    expect(res.body.costAnalysis.estimatedRentalCost).toBe(4000);
    // Total = 4000 + 1000 (AI fuel, within bounds) = 5000
    expect(res.body.costAnalysis.totalEstimatedCost).toBe(5000);
  });

  test("AI returns hallucinated vehicleId — falls back to first real vehicle", async () => {
    const hallucinatedId = new mongoose.Types.ObjectId().toString();
    mockCallGemini.mockResolvedValueOnce({
      recommendedVehicleId: hallucinatedId,
      recommendedVehicleName: "FakeVehicle 9000",
      reason: "Best vehicle ever.",
      tripPlan: [],
      estimatedFuelCost: 500,
      travelTips: [],
    });

    const res = await request(app).post("/api/ai/trip-planner").send({
      source: "Delhi", destination: "Jaipur", days: 1, passengers: 1,
    });

    expect(res.statusCode).toBe(200);
    // Must NOT use the hallucinated ID
    expect(res.body.recommendedVehicle.vehicleId).not.toBe(hallucinatedId);
    // Must be a real DB vehicle ID
    const allIds = res.body.vehicles.map(v => v._id.toString());
    expect(allIds).toContain(res.body.recommendedVehicle.vehicleId);
  });

  test("AI returns null vehicleId — falls back to top-rated real vehicle", async () => {
    mockCallGemini.mockResolvedValueOnce({
      recommendedVehicleId: null,
      recommendedVehicleName: null,
      reason: null,
      tripPlan: [],
      estimatedFuelCost: 0,
      travelTips: [],
    });

    const res = await request(app).post("/api/ai/trip-planner").send({
      source: "Delhi", destination: "Chandigarh", days: 1, passengers: 1,
    });

    expect(res.statusCode).toBe(200);
    expect(res.body.recommendedVehicle).toBeTruthy();
    const allIds = res.body.vehicles.map(v => v._id.toString());
    expect(allIds).toContain(res.body.recommendedVehicle.vehicleId);
  });

  test("AI returns absurd estimatedFuelCost (999_999_999) — standard formula is used instead", async () => {
    mockCallGemini.mockResolvedValueOnce({
      recommendedVehicleId: testVehicleId,
      recommendedVehicleName: "TestBrand __AITestVehicle__",
      reason: "Good.",
      tripPlan: [],
      estimatedFuelCost: 999_999_999,
      travelTips: [],
    });

    const res = await request(app).post("/api/ai/trip-planner").send({
      source: "Delhi", destination: "Manali", days: 2, passengers: 2,
    });

    expect(res.statusCode).toBe(200);
    // Standard formula: round(200 × 2 × 100 / 15) = 2667
    const stdFuel = Math.round(200 * 2 * 100 / 15);
    expect(res.body.costAnalysis.estimatedFuelCost).toBe(stdFuel);
  });

  test("withinBudget is correctly computed server-side", async () => {
    mockCallGemini.mockResolvedValueOnce({
      recommendedVehicleId: testVehicleId,
      recommendedVehicleName: "TestBrand __AITestVehicle__",
      reason: "Good.",
      tripPlan: [],
      estimatedFuelCost: 1000,
      travelTips: [],
    });

    // Budget 10000: rental=4000 (2000×2) + fuel=1000 = 5000 → within budget
    const res = await request(app).post("/api/ai/trip-planner").send({
      source: "Delhi", destination: "Agra", days: 2, passengers: 2, budget: 10000,
    });

    expect(res.statusCode).toBe(200);
    expect(res.body.costAnalysis.withinBudget).toBe(true);
  });

  test("Source too long (>100 chars) is rejected with 400 before calling Gemini", async () => {
    const longSource = "a".repeat(101);
    const res = await request(app).post("/api/ai/trip-planner").send({
      source: longSource, destination: "Manali", days: 1, passengers: 1,
    });
    expect(res.statusCode).toBe(400);
    expect(mockCallGemini).not.toHaveBeenCalled();
  });

  test("Trip planner does NOT create a booking or change payment state", async () => {
    const { default: Booking } = await import("../src/models/Booking.js");
    const bookingsBefore = await Booking.countDocuments();

    mockCallGemini.mockResolvedValueOnce({
      recommendedVehicleId: testVehicleId,
      recommendedVehicleName: "TestBrand __AITestVehicle__",
      reason: "Good vehicle.",
      tripPlan: [{ day: 1, title: "Day 1", activities: ["Drive"] }],
      estimatedFuelCost: 1000,
      travelTips: ["Tip"],
    });

    await request(app).post("/api/ai/trip-planner").send({
      source: "Delhi", destination: "Manali", days: 1, passengers: 1,
    });

    const bookingsAfter = await Booking.countDocuments();
    expect(bookingsAfter).toBe(bookingsBefore);
  });

  test("Missing source returns 400", async () => {
    const res = await request(app).post("/api/ai/trip-planner").send({ destination: "Manali", days: 3, passengers: 2 });
    expect(res.statusCode).toBe(400);
    expect(mockCallGemini).not.toHaveBeenCalled();
  });

  test("days > 30 returns 400", async () => {
    const res = await request(app).post("/api/ai/trip-planner").send({ source: "Delhi", destination: "Goa", days: 31, passengers: 1 });
    expect(res.statusCode).toBe(400);
    expect(mockCallGemini).not.toHaveBeenCalled();
  });

  test("passengers > 20 returns 400", async () => {
    const res = await request(app).post("/api/ai/trip-planner").send({ source: "Delhi", destination: "Goa", days: 3, passengers: 21 });
    expect(res.statusCode).toBe(400);
    expect(mockCallGemini).not.toHaveBeenCalled();
  });

  test("Negative budget returns 400", async () => {
    const res = await request(app).post("/api/ai/trip-planner").send({ source: "Delhi", destination: "Goa", days: 3, passengers: 2, budget: -500 });
    expect(res.statusCode).toBe(400);
    expect(mockCallGemini).not.toHaveBeenCalled();
  });

  test("No matching vehicles returns structured empty response without calling Gemini", async () => {
    // 20 passengers — no DB vehicle has >= 20 seats
    const res = await request(app).post("/api/ai/trip-planner").send({
      source: "Delhi", destination: "Manali", days: 1, passengers: 20,
    });

    expect(res.statusCode).toBe(200);
    expect(res.body.success).toBe(true);
    expect(res.body.vehicles).toHaveLength(0);
    expect(res.body.recommendedVehicle).toBeNull();
    // Gemini must NOT be called if there are no candidates
    expect(mockCallGemini).not.toHaveBeenCalled();
  });

  test("travelTips: non-string and oversized items are filtered out", async () => {
    mockCallGemini.mockResolvedValueOnce({
      recommendedVehicleId: testVehicleId,
      recommendedVehicleName: "TestBrand __AITestVehicle__",
      reason: "Good.",
      tripPlan: [],
      estimatedFuelCost: 500,
      travelTips: [
        "Valid tip",
        12345,               // number — must be excluded
        "a".repeat(400),     // too long — must be excluded
        { evil: "object" },  // object — must be excluded
        "Another valid tip",
      ],
    });

    const res = await request(app).post("/api/ai/trip-planner").send({
      source: "Delhi", destination: "Agra", days: 1, passengers: 1,
    });

    expect(res.statusCode).toBe(200);
    expect(res.body.travelTips.every(t => typeof t === "string" && t.length <= 300)).toBe(true);
    expect(res.body.travelTips).toContain("Valid tip");
    expect(res.body.travelTips).toContain("Another valid tip");
  });

  test("Response includes fuelCostDisclaimer and availabilityNote", async () => {
    mockCallGemini.mockResolvedValueOnce({
      recommendedVehicleId: testVehicleId,
      recommendedVehicleName: "TestBrand __AITestVehicle__",
      reason: "Good.",
      tripPlan: [],
      estimatedFuelCost: 500,
      travelTips: [],
    });

    const res = await request(app).post("/api/ai/trip-planner").send({
      source: "Delhi", destination: "Agra", days: 1, passengers: 1,
    });

    expect(res.statusCode).toBe(200);
    // Must include fuel cost disclaimer
    expect(res.body.costAnalysis.fuelCostDisclaimer).toBeTruthy();
    // Must include availability note
    expect(res.body.availabilityNote).toBeTruthy();
  });
});
