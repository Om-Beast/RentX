/**
 * Vehicle Service — listing creation and server-side search.
 *
 * Search design:
 * - ALL filtering happens server-side. The frontend sends filter params.
 * - We build a MongoDB query dynamically from the params.
 * - Pagination uses skip/limit with a total count for the client.
 * - This prevents fetching thousands of documents to the browser.
 *
 * Index used by the primary search query:
 *   { type: 1, city: 1, isAvailable: 1, pricePerDay: 1 }
 */

import Vehicle from "../../models/Vehicle.js";
import { createVehicle, getAllVehicles } from "./vehicle.repository.js";
import { ValidationError } from "../../utils/errors.js";
export const LISTING_FIELDS = [
  "name",
  "brand",
  "model",
  "year",
  "type",
  "description",
  "pricePerDay",
  "securityDeposit",
  "fuelType",
  "transmission",
  "seats",
  "features",
  "location",
  "city",
  "latitude",
  "longitude",
  "images",
  "isAvailable",
  "listingStatus",
  "rules",
];

const REQUIRED_FIELDS = [
  "name",
  "brand",
  "model",
  "year",
  "type",
  "description",
  "pricePerDay",
  "seats",
  "location",
  "city",
];

export const addVehicleService = async (vehicleData, ownerId) => {
  for (const field of REQUIRED_FIELDS) {
    if (!vehicleData[field]) {
      throw new ValidationError(`Field '${field}' is required`);
    }
  }
  const listing = Object.fromEntries(
    LISTING_FIELDS.filter((k) => vehicleData[k] !== undefined).map((k) => [
      k,
      vehicleData[k],
    ]),
  );
  return createVehicle({ ...listing, owner: ownerId });
};

/**
 * Server-driven vehicle search with filtering, sorting, and pagination.
 *
 * Supported query params:
 *   category/type, city, minPrice, maxPrice, transmission, fuelType,
 *   seats, search (text), sortBy, page, limit
 */
export const getAllVehiclesService = async (queryParams = {}) => {
  const {
    type,
    city,
    minPrice,
    maxPrice,
    transmission,
    fuelType,
    seats,
    search,
    isAvailable,
    sortBy = "createdAt",
    order = "desc",
    page = 1,
    limit = 12,
  } = queryParams;

  for (const value of Object.values(queryParams)) {
    if (typeof value !== "string" || value.length > 100)
      throw new ValidationError("Invalid catalog filter");
  }
  const literal = (value) => RegExp.escape(value);
  const filter = { listingStatus: "active" };

  if (type && type !== "all") filter.type = type.toLowerCase();
  if (city) filter.city = { $regex: literal(city), $options: "i" };
  if (transmission) filter.transmission = transmission.toLowerCase();
  if (fuelType) filter.fuelType = fuelType.toLowerCase();
  if (seats) filter.seats = { $gte: parseInt(seats, 10) };
  if (isAvailable !== undefined) filter.isAvailable = isAvailable === "true";
  if (minPrice || maxPrice) {
    filter.pricePerDay = {};
    if (minPrice) filter.pricePerDay.$gte = parseInt(minPrice, 10);
    if (maxPrice) filter.pricePerDay.$lte = parseInt(maxPrice, 10);
  }
  if (search) {
    filter.$or = [
      { name: { $regex: literal(search), $options: "i" } },
      { brand: { $regex: literal(search), $options: "i" } },
      { model: { $regex: literal(search), $options: "i" } },
    ];
  }

  const safePage = Math.max(1, parseInt(page, 10));
  const safeLimit = Math.min(50, Math.max(1, parseInt(limit, 10)));
  if (
    !Number.isSafeInteger(safePage) ||
    !Number.isSafeInteger(safeLimit) ||
    safePage > 10000
  )
    throw new ValidationError("Invalid page");
  const skip = (safePage - 1) * safeLimit;

  const sortOrder = order === "asc" ? 1 : -1;
  const sortMap = {
    price: { pricePerDay: sortOrder },
    rating: { rating: -1 },
    newest: { createdAt: -1 },
    oldest: { createdAt: 1 },
  };
  const sort = sortMap[sortBy] || sortMap.newest;

  const [vehicles, total] = await Promise.all([
    Vehicle.find(filter)
      .select(
        "name brand model type year pricePerDay fuelType transmission seats images city rating reviewCount isAvailable owner",
      )
      .populate("owner", "name trustScore")
      .sort(sort)
      .maxTimeMS(2000)
      .skip(skip)
      .limit(safeLimit)
      .lean(),
    Vehicle.countDocuments(filter).maxTimeMS(2000),
  ]);

  return {
    vehicles,
    pagination: {
      total,
      page: safePage,
      limit: safeLimit,
      totalPages: Math.ceil(total / safeLimit),
      hasNext: safePage < Math.ceil(total / safeLimit),
      hasPrev: safePage > 1,
    },
  };
};

export const getOwnerVehiclesService = async (ownerId) => {
  return Vehicle.find({ owner: ownerId }).sort({ createdAt: -1 });
};
