import { Link } from "react-router-dom";

const TYPE_COLORS = {
  car:       "bg-blue-50 text-blue-700 border-blue-200",
  bike:      "bg-orange-50 text-orange-700 border-orange-200",
  scooter:   "bg-yellow-50 text-yellow-700 border-yellow-200",
  suv:       "bg-green-50 text-green-700 border-green-200",
  sedan:     "bg-cyan-50 text-cyan-700 border-cyan-200",
  hatchback: "bg-purple-50 text-purple-700 border-purple-200",
  luxury:    "bg-amber-50 text-amber-700 border-amber-200",
  ev:        "bg-emerald-50 text-emerald-700 border-emerald-200",
  other:     "bg-gray-100 text-gray-600 border-gray-200",
};

function StarRating({ rating, count }) {
  const full = Math.floor(rating);
  const half = rating % 1 >= 0.5;
  return (
    <div className="flex items-center gap-1">
      <div className="flex">
        {[1, 2, 3, 4, 5].map((i) => (
          <svg
            key={i}
            className={`w-3.5 h-3.5 ${i <= full ? "text-amber-400" : i === full + 1 && half ? "text-amber-300" : "text-gray-200"}`}
            fill="currentColor"
            viewBox="0 0 20 20"
            aria-hidden="true"
          >
            <path d="M9.049 2.927c.3-.921 1.603-.921 1.902 0l1.07 3.292a1 1 0 00.95.69h3.462c.969 0 1.371 1.24.588 1.81l-2.8 2.034a1 1 0 00-.364 1.118l1.07 3.292c.3.921-.755 1.688-1.54 1.118l-2.8-2.034a1 1 0 00-1.175 0l-2.8 2.034c-.784.57-1.838-.197-1.539-1.118l1.07-3.292a1 1 0 00-.364-1.118L2.98 8.72c-.783-.57-.38-1.81.588-1.81h3.461a1 1 0 00.951-.69l1.07-3.292z" />
          </svg>
        ))}
      </div>
      {count > 0 && <span className="text-xs text-gray-400">({count})</span>}
    </div>
  );
}

export default function VehicleCard({ vehicle }) {
  const {
    _id, name, brand, model, year, type, pricePerDay, city,
    transmission, fuelType, seats, images, rating = 0, reviewCount = 0,
    isAvailable = true,
  } = vehicle;

  const imageUrl = images?.[0] || null;
  const typeColor = TYPE_COLORS[type?.toLowerCase()] || TYPE_COLORS.other;

  return (
    <div className="group rounded-xl bg-white border border-gray-200 hover:border-gray-300 hover:shadow-md overflow-hidden transition-all">
      {/* Image */}
      <div className="relative h-48 bg-gray-100 overflow-hidden">
        {imageUrl ? (
          <img
            src={imageUrl}
            alt={`${brand} ${name}`}
            className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
            loading="lazy"
            onError={(e) => {
              e.target.onerror = null;
              e.target.style.display = "none";
              e.target.nextSibling.style.display = "flex";
            }}
          />
        ) : null}
        {/* Inline SVG fallback */}
        <div
          className="w-full h-full flex items-center justify-center bg-gray-100"
          style={{ display: imageUrl ? "none" : "flex" }}
          aria-hidden="true"
        >
          <svg className="w-16 h-16 text-gray-300" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1} d="M8 17h8M8 17l-2-6h12l-2 6M8 17H5l-1-3h16l-1 3h-3M7 11l1-5h8l1 5" />
          </svg>
        </div>

        {/* Type badge */}
        <div className={`absolute top-3 left-3 px-2 py-0.5 rounded-full text-xs font-semibold border capitalize ${typeColor}`}>
          {type}
        </div>

        {/* Unavailable overlay */}
        {!isAvailable && (
          <div className="absolute inset-0 bg-white/70 flex items-center justify-center">
            <span className="px-3 py-1 bg-red-100 text-red-700 text-xs font-semibold rounded-full border border-red-200">
              Unavailable
            </span>
          </div>
        )}
      </div>

      {/* Content */}
      <div className="p-4 space-y-3">
        {/* Name + Year */}
        <div>
          <h3 className="font-semibold text-gray-900 text-sm leading-tight truncate">
            {brand} {name}
          </h3>
          <p className="text-xs text-gray-400 mt-0.5">{model} · {year}</p>
        </div>

        {/* Location */}
        <div className="flex items-center gap-1.5 text-xs text-gray-500">
          <svg className="w-3.5 h-3.5 flex-shrink-0 text-gray-400" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M17.657 16.657L13.414 20.9a1.998 1.998 0 01-2.827 0l-4.244-4.243a8 8 0 1111.314 0z" />
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 11a3 3 0 11-6 0 3 3 0 016 0z" />
          </svg>
          <span className="truncate">{city}</span>
        </div>

        {/* Specs */}
        <div className="flex items-center gap-3 text-xs text-gray-500">
          <span>{seats} seats</span>
          <span className="text-gray-300">·</span>
          <span className="capitalize">{transmission}</span>
          <span className="text-gray-300">·</span>
          <span className="capitalize">{fuelType}</span>
        </div>

        {/* Rating */}
        <StarRating rating={rating} count={reviewCount} />

        {/* Price + CTA */}
        <div className="flex items-center justify-between pt-2 border-t border-gray-100">
          <div>
            <span className="text-lg font-bold text-gray-900">₹{pricePerDay?.toLocaleString("en-IN")}</span>
            <span className="text-xs text-gray-400"> / day</span>
          </div>
          <Link
            to={`/vehicles/${_id}`}
            className={`px-3 py-1.5 text-xs font-semibold rounded-lg transition-colors focus:outline-none focus:ring-2 focus:ring-blue-500 focus:ring-offset-1 ${
              isAvailable
                ? "bg-blue-600 hover:bg-blue-700 text-white"
                : "bg-gray-100 text-gray-400 cursor-not-allowed pointer-events-none"
            }`}
            aria-label={`View details for ${brand} ${name}`}
          >
            View Details
          </Link>
        </div>
      </div>
    </div>
  );
}