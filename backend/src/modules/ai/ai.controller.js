import aiService from "./ai.service.js";

export const discoverVehicles = async (req, res, next) => {
  try {
    const { query } = req.body;
    if (!query || typeof query !== "string" || query.trim().length < 5) {
      return res.status(400).json({ success: false, error: { code: "VALIDATION_ERROR", message: "Query must be at least 5 characters" } });
    }
    const result = await aiService.discoverByNaturalLanguage(query.trim());
    res.status(200).json({ success: true, ...result });
  } catch (error) {
    next(error);
  }
};

export const generateDescription = async (req, res, next) => {
  try {
    const result = await aiService.generateListingDescription(req.body);
    res.status(200).json({ success: true, ...result });
  } catch (error) {
    next(error);
  }
};

export const getRecommendations = async (req, res, next) => {
  try {
    const { preferredType, preferredCity, maxBudget, preferredTransmission } = req.query;
    const result = await aiService.getRecommendations(
      { preferredType, preferredCity, maxBudget: maxBudget ? parseInt(maxBudget) : null, preferredTransmission },
      req.user._id
    );
    res.status(200).json({ success: true, ...result });
  } catch (error) {
    next(error);
  }
};

export const planTrip = async (req, res, next) => {
  try {
    const { source, destination, days, passengers, budget, purpose } = req.body;

    // Validate required string fields
    if (!source || typeof source !== "string" || source.trim().length < 2 || source.trim().length > 100) {
      return res.status(400).json({ success: false, error: { code: "VALIDATION_ERROR", message: "source must be a string between 2 and 100 characters" } });
    }
    if (!destination || typeof destination !== "string" || destination.trim().length < 2 || destination.trim().length > 100) {
      return res.status(400).json({ success: false, error: { code: "VALIDATION_ERROR", message: "destination must be a string between 2 and 100 characters" } });
    }

    // Validate numeric fields
    const numDays = parseInt(days, 10);
    if (!Number.isInteger(numDays) || numDays < 1 || numDays > 30) {
      return res.status(400).json({ success: false, error: { code: "VALIDATION_ERROR", message: "days must be an integer between 1 and 30" } });
    }
    const numPassengers = parseInt(passengers, 10);
    if (!Number.isInteger(numPassengers) || numPassengers < 1 || numPassengers > 20) {
      return res.status(400).json({ success: false, error: { code: "VALIDATION_ERROR", message: "passengers must be an integer between 1 and 20" } });
    }

    // Optional budget — must be a positive finite number if provided
    let numBudget = null;
    if (budget !== undefined && budget !== null && budget !== "") {
      numBudget = Number(budget);
      if (!isFinite(numBudget) || numBudget <= 0 || numBudget >= 10_000_000) {
        return res.status(400).json({ success: false, error: { code: "VALIDATION_ERROR", message: "budget must be a positive number" } });
      }
    }

    const safePurpose = (typeof purpose === "string" && purpose.trim().length <= 50) ? purpose.trim() : "Leisure";

    const result = await aiService.planTrip({
      source: source.trim(),
      destination: destination.trim(),
      days: numDays,
      passengers: numPassengers,
      budget: numBudget,
      purpose: safePurpose,
    });

    res.status(200).json({ success: true, ...result });
  } catch (error) {
    next(error);
  }
};
