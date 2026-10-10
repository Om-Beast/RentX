import { useState } from "react";
import { Link } from "react-router-dom";
import { api } from "../context/AuthContext";
import VehicleCard from "../components/VehicleCard";
import { Sparkles, Search, Loader2, AlertTriangle, Bot, Car } from "lucide-react";

const EXAMPLES = [
  "automatic SUV under ₹2000/day in Delhi",
  "electric car in Bangalore with 5 seats",
  "cheap bike in Mumbai",
  "luxury sedan for weekend in Pune",
];

export default function AiDiscover() {
  const [query, setQuery] = useState("");
  const [result, setResult] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  const handleSearch = async (q) => {
    const searchQuery = q || query;
    if (!searchQuery.trim() || searchQuery.trim().length < 5) {
      setError("Please enter a more specific query (at least 5 characters)");
      return;
    }
    setLoading(true);
    setError("");
    setResult(null);
    try {
      const { data } = await api.post("/api/ai/discover", { query: searchQuery });
      setResult(data);
      setQuery(searchQuery);
    } catch (err) {
      setError(err.response?.data?.error?.message || "AI search temporarily unavailable. Try again shortly.");
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-gray-50 pt-20 pb-16">
      <div className="max-w-4xl mx-auto px-4 sm:px-6 lg:px-8">

        {/* Header */}
        <div className="text-center py-10">
          <div className="inline-flex items-center gap-2 px-3 py-1.5 rounded-full bg-blue-100 text-blue-700 text-sm font-medium mb-4">
            <Sparkles className="w-4 h-4" aria-hidden="true" />
            Powered by Google Gemini
          </div>
          <h1 className="text-3xl sm:text-4xl font-bold text-gray-900">AI Vehicle Discovery</h1>
          <p className="mt-3 text-gray-500 max-w-xl mx-auto text-sm leading-relaxed">
            Describe what you need in plain English. Our AI extracts the right filters and finds
            matching vehicles from our live database.
          </p>
        </div>

        {/* Search bar */}
        <div className="bg-white rounded-xl border border-gray-200 shadow-sm p-4">
          <div className="flex gap-3">
            <label htmlFor="ai-query" className="sr-only">Vehicle search query</label>
            <div className="relative flex-1">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400" aria-hidden="true" />
              <input
                id="ai-query"
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                onKeyDown={(e) => e.key === "Enter" && handleSearch()}
                placeholder="e.g. automatic SUV under ₹2000/day in Delhi"
                className="w-full pl-9 pr-3 py-2.5 rounded-lg border border-gray-300 text-gray-900 placeholder-gray-400 focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-transparent text-sm"
              />
            </div>
            <button
              onClick={() => handleSearch()}
              disabled={loading}
              className="px-5 py-2.5 bg-blue-600 hover:bg-blue-700 disabled:opacity-60 text-white font-semibold rounded-lg transition-colors whitespace-nowrap flex items-center gap-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500 focus:ring-offset-2"
            >
              {loading ? (
                <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
              ) : (
                <Search className="w-4 h-4" aria-hidden="true" />
              )}
              Search
            </button>
          </div>

          {/* Example queries */}
          <div className="mt-3 flex flex-wrap gap-2 items-center">
            <span className="text-xs text-gray-400">Try:</span>
            {EXAMPLES.map((ex) => (
              <button
                key={ex}
                onClick={() => { setQuery(ex); handleSearch(ex); }}
                className="text-xs px-3 py-1 rounded-full border border-gray-200 text-gray-500 hover:text-blue-600 hover:border-blue-300 hover:bg-blue-50 transition-colors"
              >
                {ex}
              </button>
            ))}
          </div>
        </div>

        {/* Error */}
        {error && (
          <div role="alert" className="mt-5 flex items-center gap-2 p-4 rounded-xl bg-red-50 border border-red-200 text-red-700 text-sm">
            <AlertTriangle className="w-4 h-4 flex-shrink-0" aria-hidden="true" />
            {error}
          </div>
        )}

        {/* Loading */}
        {loading && (
          <div className="mt-10 text-center">
            <Loader2 className="w-8 h-8 animate-spin text-blue-600 mx-auto mb-3" aria-hidden="true" />
            <p className="text-sm text-gray-600">Querying live inventory…</p>
          </div>
        )}

        {/* Results */}
        {result && (
          <div className="mt-8">
            {/* AI explanation */}
            <div className="mb-6 p-4 rounded-xl bg-blue-50 border border-blue-100">
              <div className="flex items-start gap-3">
                <div className="w-8 h-8 bg-blue-100 rounded-lg flex items-center justify-center flex-shrink-0">
                  <Bot className="w-4 h-4 text-blue-600" aria-hidden="true" />
                </div>
                <div>
                  <p className="text-sm font-medium text-blue-800 mb-1">AI understood your query as:</p>
                  <p className="text-sm text-gray-700">{result.understood}</p>
                  {/* Extracted filters */}
                  <div className="mt-3 flex flex-wrap gap-2">
                    {result.filters?.type && (
                      <span className="px-2.5 py-1 bg-white border border-gray-200 rounded-full text-xs text-gray-600 capitalize">
                        Type: {result.filters.type}
                      </span>
                    )}
                    {result.filters?.city && (
                      <span className="px-2.5 py-1 bg-white border border-gray-200 rounded-full text-xs text-gray-600">
                        City: {result.filters.city}
                      </span>
                    )}
                    {result.filters?.maxPrice && (
                      <span className="px-2.5 py-1 bg-white border border-gray-200 rounded-full text-xs text-gray-600">
                        Max: ₹{result.filters.maxPrice}/day
                      </span>
                    )}
                    {result.filters?.transmission && (
                      <span className="px-2.5 py-1 bg-white border border-gray-200 rounded-full text-xs text-gray-600 capitalize">
                        {result.filters.transmission}
                      </span>
                    )}
                    {result.filters?.fuelType && (
                      <span className="px-2.5 py-1 bg-white border border-gray-200 rounded-full text-xs text-gray-600 capitalize">
                        {result.filters.fuelType}
                      </span>
                    )}
                    {result.filters?.seats && (
                      <span className="px-2.5 py-1 bg-white border border-gray-200 rounded-full text-xs text-gray-600">
                        {result.filters.seats}+ seats
                      </span>
                    )}
                  </div>
                  <p className="text-xs text-gray-400 mt-2">
                    AI extracts intent — all filters are validated and applied to a live DB query.
                  </p>
                </div>
              </div>
            </div>

            {result.count === 0 ? (
              <div className="text-center py-16 bg-white rounded-xl border border-gray-200">
                <Car className="w-12 h-12 mx-auto text-gray-200 mb-4" aria-hidden="true" />
                <h3 className="text-lg font-semibold text-gray-900 mb-2">No vehicles match this query</h3>
                <p className="text-gray-500 text-sm">Try a different city, higher price range, or different vehicle type.</p>
                <Link
                  to="/vehicles"
                  className="mt-4 inline-block px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white text-sm rounded-lg font-medium transition-colors"
                >
                  Browse All Vehicles
                </Link>
              </div>
            ) : (
              <>
                <p className="text-sm text-gray-500 mb-4">
                  Found <span className="text-gray-900 font-semibold">{result.count}</span> matching vehicle{result.count !== 1 ? "s" : ""}
                </p>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5">
                  {result.vehicles.map((v) => <VehicleCard key={v._id} vehicle={v} />)}
                </div>
                <div className="mt-6 text-center">
                  <Link
                    to={`/vehicles?${new URLSearchParams(Object.fromEntries(
                      Object.entries(result.filters || {}).filter(([, v]) => v && v !== "null")
                    )).toString()}`}
                    className="text-sm text-blue-600 hover:text-blue-700 font-medium transition-colors"
                  >
                    See all results with these filters →
                  </Link>
                </div>
              </>
            )}
          </div>
        )}

        {/* Empty state */}
        {!result && !loading && !error && (
          <div className="text-center py-20 text-gray-400">
            <div className="w-16 h-16 bg-gray-100 rounded-full flex items-center justify-center mx-auto mb-4">
              <Sparkles className="w-8 h-8 text-gray-300" aria-hidden="true" />
            </div>
            <p className="text-sm text-gray-500">Type your query above to find vehicles using natural language</p>
          </div>
        )}
      </div>
    </div>
  );
}
