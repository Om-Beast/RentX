import Vehicle from "../../models/Vehicle.js";
import geminiService from "./gemini.service.js";
import logger from "../../utils/logger.js";

/** Escape regex metacharacters to prevent ReDoS via AI-extracted strings */
function escapeRegex(str) {
  return str.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/** Known-safe enums. AI output is UNTRUSTED — only accept values the schema defines. */
const VALID_TYPES = new Set(["car","bike","scooter","suv","sedan","hatchback","luxury","ev","other"]);
const VALID_TRANSMISSIONS = new Set(["manual","automatic"]);
const VALID_FUEL_TYPES = new Set(["petrol","diesel","electric","hybrid"]);

const aiService = {
  /**
   * A. Natural Language Vehicle Discovery
   *
   * Input: "I need an automatic SUV under ₹2500/day in Delhi for 3 days"
   *
   * AI's role: extract structured intent from plain English.
   * Backend's role: validate every extracted field, then apply real DB filters.
   * AI does NOT decide availability — the database does.
   * All AI output is UNTRUSTED before use in MongoDB queries.
   */
  async discoverByNaturalLanguage(query) {
    const extractionPrompt = `
You are a vehicle rental filter extractor. Extract structured filters from this user query.
Query: "${query}"

Return ONLY valid JSON matching this schema:
{
  "type": "car|bike|scooter|suv|sedan|hatchback|luxury|ev|other|null",
  "city": "string or null",
  "maxPrice": "number or null",
  "transmission": "manual|automatic|null",
  "fuelType": "petrol|diesel|electric|hybrid|null",
  "seats": "number or null",
  "days": "number or null",
  "understood": "brief explanation of what you understood"
}

Only extract what is clearly stated. Return null for anything not mentioned.`;

    const extracted = await geminiService.callGemini(extractionPrompt, {
      type: null, city: null, maxPrice: null, transmission: null,
      fuelType: null, seats: null, days: null, understood: "Could not parse query",
    });

    logger.info("AIService", "NL_DISCOVERY_PARSED", { query: query.substring(0, 100), extracted });

    // ── Validate and sanitize ALL AI-extracted values before use in MongoDB ──
    // Never pass raw model output as a MongoDB query value directly.
    // Each field is checked against a known-safe allowlist or numeric bound.

    const safeType = VALID_TYPES.has(extracted.type) ? extracted.type : null;
    const safeTransmission = VALID_TRANSMISSIONS.has(extracted.transmission) ? extracted.transmission : null;
    const safeFuelType = VALID_FUEL_TYPES.has(extracted.fuelType) ? extracted.fuelType : null;

    // maxPrice and seats must be positive finite numbers within realistic bounds
    const safeMaxPrice = (
      typeof extracted.maxPrice === "number" &&
      isFinite(extracted.maxPrice) &&
      extracted.maxPrice > 0 &&
      extracted.maxPrice < 1_000_000
    ) ? Math.floor(extracted.maxPrice) : null;

    const safeSeats = (
      typeof extracted.seats === "number" &&
      isFinite(extracted.seats) &&
      extracted.seats > 0 &&
      extracted.seats <= 20
    ) ? Math.floor(extracted.seats) : null;

    // City: escape ALL regex metacharacters and enforce a length bound
    // This prevents a ReDoS attack where the model returns a pathological regex pattern
    const safeCity = (
      typeof extracted.city === "string" &&
      extracted.city.trim().length > 0 &&
      extracted.city.trim().length <= 100
    ) ? escapeRegex(extracted.city.trim()) : null;

    // Build MongoDB query from validated, sanitized filters only
    const filter = { listingStatus: "active", isAvailable: true };
    if (safeType) filter.type = safeType;
    if (safeCity) filter.city = { $regex: safeCity, $options: "i" };
    if (safeMaxPrice) filter.pricePerDay = { $lte: safeMaxPrice };
    if (safeTransmission) filter.transmission = safeTransmission;
    if (safeFuelType) filter.fuelType = safeFuelType;
    if (safeSeats) filter.seats = { $gte: safeSeats };

    const vehicles = await Vehicle.find(filter)
      .select("name brand model type pricePerDay fuelType transmission seats images city rating reviewCount")
      .limit(8)
      .lean();

    return {
      understood: extracted.understood,
      filters: { type: safeType, city: safeCity, maxPrice: safeMaxPrice, transmission: safeTransmission, fuelType: safeFuelType, seats: safeSeats },
      vehicles,
      count: vehicles.length,
    };
  },

  /**
   * B. Listing Description Generator
   *
   * Fleet owners provide structured vehicle data.
   * AI generates a professional, compelling listing description.
   * Owner reviews and edits before publishing.
   */
  async generateListingDescription(vehicleData) {
    const { brand, model, year, type, fuelType, transmission, seats, city, features } = vehicleData;

    const prompt = `
You are writing a professional vehicle rental listing description for RentX marketplace.

Vehicle Details:
- Brand: ${brand}
- Model: ${model}
- Year: ${year}
- Type: ${type}
- Fuel: ${fuelType}
- Transmission: ${transmission}
- Seats: ${seats}
- City: ${city}
- Features: ${(features || []).join(", ")}

Write a compelling, professional rental description (120-200 words). 
Focus on practical benefits for renters. No exaggeration.

Return JSON: { "description": "the description text", "highlights": ["up to 3 key selling points"] }`;

    return geminiService.callGemini(prompt, {
      description: `${brand} ${model} (${year}) — a reliable ${type} available for rent in ${city}. ${transmission} transmission with ${seats} seats. Contact for details.`,
      highlights: ["Well-maintained vehicle", "Convenient pickup location"],
    });
  },

  /**
   * C. Explainable Recommendations
   *
   * Uses user's booking history to suggest vehicles they'd likely enjoy.
   * AI generates the human-readable explanation; filtering is deterministic.
   *
   * NOT: "Recommended for you" (black box)
   * YES: "Recommended because it's an automatic SUV under ₹2000/day in Delhi,
   *       matching your 3 previous rentals"
   */
  async getRecommendations(userPreferences, userId) {
    const { preferredType, preferredCity, maxBudget, preferredTransmission } = userPreferences;

    // Validate user-provided query params — same security boundaries as AI output
    const safeType = VALID_TYPES.has(preferredType) ? preferredType : null;
    const safeTransmission = VALID_TRANSMISSIONS.has(preferredTransmission) ? preferredTransmission : null;
    const safeBudget = (typeof maxBudget === "number" && isFinite(maxBudget) && maxBudget > 0 && maxBudget < 1_000_000)
      ? Math.floor(maxBudget) : null;
    const safeCity = (typeof preferredCity === "string" && preferredCity.trim().length > 0 && preferredCity.trim().length <= 100)
      ? escapeRegex(preferredCity.trim()) : null;

    // Deterministic filter — AI only generates the explanation text, not the recommendations
    const filter = { listingStatus: "active", isAvailable: true };
    if (safeType) filter.type = safeType;
    if (safeCity) filter.city = { $regex: safeCity, $options: "i" };
    if (safeBudget) filter.pricePerDay = { $lte: safeBudget };
    if (safeTransmission) filter.transmission = safeTransmission;

    const vehicles = await Vehicle.find(filter)
      .sort({ rating: -1 })
      .limit(4)
      .lean();

    if (vehicles.length === 0) return { recommendations: [], message: "No matching vehicles found" };

    // AI generates the explanation text only — not the recommendations themselves
    const explanationPrompt = `
A user is looking for a rental vehicle with these preferences:
- Type: ${preferredType || "any"}
- City: ${preferredCity || "any"}
- Max budget: ₹${maxBudget || "any"}/day
- Transmission: ${preferredTransmission || "any"}

Write a short (1-2 sentence) explanation for why these vehicles are recommended.
Be specific about which preference(s) they match.
Return JSON: { "explanation": "the explanation text" }`;

    const explainer = await geminiService.callGemini(explanationPrompt, {
      explanation: `Recommended based on your preferences for ${preferredType || "vehicles"} in ${preferredCity || "your city"}.`,
    });

    return {
      recommendations: vehicles,
      explanation: explainer.explanation,
    };
  },

  /**
   * D. AI Trip Planner
   *
   * Grounds every recommendation in the real database:
   * 1. Query vehicles from DB matching passengers + budget — DB decides candidates.
   * 2. Pass safe plain-text list to Gemini (no raw query injection).
   * 3. Validate returned vehicleId against real DB IDs — prevents hallucination.
   * 4. Compute rental cost server-side from real pricePerDay — never trust AI numbers.
   */
  async planTrip({ source, destination, days, passengers, budget, purpose }) {
    // Validate and escape source before use in $regex — same pattern as discoverByNaturalLanguage
    const safeSource = source.substring(0, 100).trim();
    const safeDestination = destination.substring(0, 100).trim();
    const safePurpose = (purpose || "Leisure").substring(0, 50);

    const vehicleFilter = {
      listingStatus: "active",
      isAvailable: true,
      seats: { $gte: passengers },
    };

    if (budget && days) {
      const maxPerDay = Math.floor(budget / days);
      if (maxPerDay > 0) vehicleFilter.pricePerDay = { $lte: maxPerDay };
    }

    // Apply source city filter with escaped regex — prevents ReDoS on user input
    // The vehicle.city field stores the pickup city for the vehicle.
    const escapedSourceCity = escapeRegex(safeSource);
    const cityFilter = { ...vehicleFilter, city: { $regex: escapedSourceCity, $options: "i" } };

    let vehicles = await Vehicle.find(cityFilter)
      .sort({ rating: -1 })
      .limit(6)
      .select("_id name brand type pricePerDay city seats fuelType transmission rating")
      .lean();

    // Honest no-match: if no vehicles in the requested source city, widen the search
    // but make the limitation explicit in the response.
    let cityMismatch = false;
    if (vehicles.length === 0) {
      vehicles = await Vehicle.find(vehicleFilter)
        .sort({ rating: -1 })
        .limit(6)
        .select("_id name brand type pricePerDay city seats fuelType transmission rating")
        .lean();
      cityMismatch = vehicles.length > 0;
    }

    // Standard fuel cost: 200 km/day × Rs.100/L ÷ 15 km/L
    // DISCLAIMER: this is a rough estimate, not a measured route cost.
    const stdFuelCost = Math.round(200 * days * 100 / 15);

    if (vehicles.length === 0) {
      return {
        vehicles: [],
        recommendedVehicle: null,
        tripPlan: [],
        costAnalysis: { estimatedRentalCost: 0, estimatedFuelCost: stdFuelCost, totalEstimatedCost: stdFuelCost, withinBudget: false },
        travelTips: ["No vehicles matched your requirements. Try adjusting the passenger count or budget."],
        cityMismatch: false,
        availabilityNote: "isAvailable indicates the vehicle is not currently blocked; date-specific availability is confirmed only after booking.",
      };
    }

    // Format as safe plain text — never embed raw user data or JSON operators
    const vehicleListText = vehicles.map((v, i) =>
      `${i + 1}. ID=${v._id} | ${v.brand} ${v.name} | ${v.type} | Rs.${v.pricePerDay}/day | ${v.city} | ${v.seats} seats | ${v.fuelType}`
    ).join("\n");

    const budgetLine = budget ? ` | Budget: Rs.${budget}` : "";
    const prompt = `You are an AI trip planner for a vehicle rental marketplace.

TRIP: ${safeSource} to ${safeDestination} | ${days} day(s) | ${passengers} passenger(s) | ${safePurpose}${budgetLine}

AVAILABLE VEHICLES (use exact ID strings from this list):
${vehicleListText}

Return ONLY valid JSON matching this exact schema:
{
  "recommendedVehicleId": "<exact ID from list above>",
  "recommendedVehicleName": "<brand and name>",
  "reason": "<1-2 sentences why this vehicle>",
  "tripPlan": [{"day": 1, "title": "<title>", "activities": ["<activity>"]}],
  "estimatedFuelCost": <integer rupees, use 200 km/day, 15 km/L, Rs.100/L>,
  "travelTips": ["<practical tip>"]
}`;

    const aiResult = await geminiService.callGemini(prompt, null);

    // Validate: vehicleId MUST exist in real DB list — reject any hallucinated ID
    const realIdSet = new Set(vehicles.map((v) => v._id.toString()));
    let selectedVehicle = null;

    if (aiResult && typeof aiResult.recommendedVehicleId === "string") {
      const candidateId = aiResult.recommendedVehicleId.trim();
      if (realIdSet.has(candidateId)) {
        selectedVehicle = vehicles.find((v) => v._id.toString() === candidateId);
      }
    }

    if (!selectedVehicle) {
      selectedVehicle = vehicles[0];
      logger.warn("AIService", "TRIP_PLANNER_INVALID_VEHICLE_ID", {
        returnedId: aiResult?.recommendedVehicleId,
        fallbackId: selectedVehicle._id.toString(),
      });
    }

    // Compute rental cost SERVER-SIDE — real pricePerDay × days, never AI numbers
    const rentalCost = selectedVehicle.pricePerDay * days;
    const fuelCost = (
      typeof aiResult?.estimatedFuelCost === "number" &&
      isFinite(aiResult.estimatedFuelCost) &&
      aiResult.estimatedFuelCost > 0 &&
      aiResult.estimatedFuelCost < 500_000
    ) ? Math.round(aiResult.estimatedFuelCost) : stdFuelCost;

    logger.info("AIService", "TRIP_PLANNER_COMPLETE", {
      source: safeSource, destination: safeDestination, days,
      selectedVehicleId: selectedVehicle._id.toString(), vehiclesFound: vehicles.length,
    });

    return {
      vehicles,
      recommendedVehicle: {
        vehicleId: selectedVehicle._id.toString(),
        vehicleName: `${selectedVehicle.brand} ${selectedVehicle.name}`,
        reason: (typeof aiResult?.reason === "string" && aiResult.reason.length < 500)
          ? aiResult.reason
          : `Top-rated ${selectedVehicle.type} with ${selectedVehicle.seats} seats for ${passengers} passenger(s).`,
        vehicleDetail: selectedVehicle,
      },
      tripPlan: Array.isArray(aiResult?.tripPlan) ? aiResult.tripPlan.slice(0, days + 2) : [],
      costAnalysis: {
        estimatedRentalCost: rentalCost,
        // fuelCost is a rough estimate based on 200 km/day, Rs.100/L, 15 km/L fuel efficiency.
        // Actual fuel cost depends on route distance and vehicle efficiency.
        estimatedFuelCost: fuelCost,
        fuelCostDisclaimer: "Estimated at 200 km/day, ₹100/L, 15 km/L fuel efficiency. Actual cost will vary.",
        totalEstimatedCost: rentalCost + fuelCost,
        withinBudget: budget ? (rentalCost + fuelCost) <= budget : null,
      },
      // cityMismatch=true means no vehicles were found in the requested pickup city.
      // The vehicles shown are the nearest available alternatives from other cities.
      cityMismatch,
      availabilityNote: cityMismatch
        ? `No vehicles found in ${safeSource}. Showing vehicles from other cities — pickup location will differ.`
        : `Vehicles shown are listed in ${safeSource}. isAvailable indicates the vehicle is not currently blocked; date-specific availability is confirmed only at booking.`,
      travelTips: Array.isArray(aiResult?.travelTips)
        ? aiResult.travelTips.filter((t) => typeof t === "string" && t.length > 0 && t.length < 300).slice(0, 4)
        : ["Book early for better availability.", "Carry valid ID and driving licence."],
    };
  },
};

export default aiService;