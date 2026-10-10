import { useState } from "react";
import { Link } from "react-router-dom";
import { api } from "../../context/AuthContext";
import {
  Sparkles, MapPin, Calendar, IndianRupee, Users,
  Car, Loader2, AlertTriangle, Map, Lightbulb, Fuel,
  ChevronRight, Info,
} from "lucide-react";

const PURPOSES = ["Leisure", "Business", "Family", "Adventure", "Road Trip"];

function InputField({ label, id, icon: Icon, ...props }) {
  return (
    <div>
      <label htmlFor={id} className="block text-sm font-medium text-gray-700 mb-1">
        {label}
      </label>
      <div className="relative">
        {Icon && (
          <Icon className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400 pointer-events-none" aria-hidden="true" />
        )}
        <input
          id={id}
          className={`w-full ${Icon ? "pl-9" : "pl-3"} pr-3 py-2.5 rounded-lg border border-gray-300 text-gray-900 placeholder-gray-400 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-transparent transition-colors bg-white`}
          {...props}
        />
      </div>
    </div>
  );
}

export default function TripPlanner() {
  const [formData, setFormData] = useState({
    source: "",
    destination: "",
    days: "",
    budget: "",
    passengers: "1",
    purpose: "Leisure",
  });
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);
  const [result, setResult] = useState(null);

  const handleChange = (e) => {
    const { name, value } = e.target;
    setFormData((prev) => ({ ...prev, [name]: value }));
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    const { source, destination, days, passengers, budget, purpose } = formData;

    if (!source.trim() || !destination.trim()) {
      setError("Source and destination are required.");
      return;
    }
    const numDays = parseInt(days, 10);
    const numPassengers = parseInt(passengers, 10);
    if (!numDays || numDays < 1 || numDays > 30) {
      setError("Duration must be between 1 and 30 days.");
      return;
    }
    if (!numPassengers || numPassengers < 1 || numPassengers > 20) {
      setError("Passengers must be between 1 and 20.");
      return;
    }

    setLoading(true);
    setError(null);
    setResult(null);

    try {
      const payload = {
        source: source.trim(),
        destination: destination.trim(),
        days: numDays,
        passengers: numPassengers,
        purpose,
      };
      if (budget && Number(budget) > 0) {
        payload.budget = Number(budget);
      }

      const { data } = await api.post("/api/ai/trip-planner", payload);
      setResult(data);
    } catch (err) {
      setError(
        err.response?.data?.error?.message ||
        err.response?.data?.message ||
        "AI Trip Planner temporarily unavailable. Please try again."
      );
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-gray-50 pt-20 pb-20">
      <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8">

        {/* Header */}
        <div className="text-center py-10">
          <div className="inline-flex items-center gap-2 px-3 py-1.5 rounded-full bg-blue-100 text-blue-700 text-sm font-medium mb-4">
            <Sparkles className="w-4 h-4" aria-hidden="true" />
            Powered by Google Gemini
          </div>
          <h1 className="text-3xl sm:text-4xl font-bold text-gray-900">AI Trip Planner</h1>
          <p className="mt-3 text-gray-500 max-w-xl mx-auto text-sm leading-relaxed">
            Enter your trip details and we'll recommend a vehicle from live inventory,
            build a day-wise itinerary, and estimate your total costs.
          </p>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-5 gap-8">

          {/* Form Card */}
          <div className="lg:col-span-2">
            <div className="bg-white border border-gray-200 rounded-xl shadow-sm p-6">
              <h2 className="font-semibold text-gray-900 mb-5 flex items-center gap-2">
                <Map className="w-4 h-4 text-blue-600" aria-hidden="true" />
                Trip Details
              </h2>
              <form onSubmit={handleSubmit} className="space-y-4">
                <InputField
                  label="From (Source)"
                  id="source"
                  name="source"
                  icon={MapPin}
                  value={formData.source}
                  onChange={handleChange}
                  placeholder="e.g. Delhi"
                  required
                />
                <InputField
                  label="To (Destination)"
                  id="destination"
                  name="destination"
                  icon={MapPin}
                  value={formData.destination}
                  onChange={handleChange}
                  placeholder="e.g. Manali"
                  required
                />

                <div className="grid grid-cols-2 gap-3">
                  <InputField
                    label="Duration (days)"
                    id="days"
                    name="days"
                    icon={Calendar}
                    type="number"
                    min="1"
                    max="30"
                    value={formData.days}
                    onChange={handleChange}
                    placeholder="e.g. 5"
                    required
                  />
                  <InputField
                    label="Passengers"
                    id="passengers"
                    name="passengers"
                    icon={Users}
                    type="number"
                    min="1"
                    max="20"
                    value={formData.passengers}
                    onChange={handleChange}
                    placeholder="e.g. 2"
                    required
                  />
                </div>

                <InputField
                  label="Budget (₹, optional)"
                  id="budget"
                  name="budget"
                  icon={IndianRupee}
                  type="number"
                  min="0"
                  value={formData.budget}
                  onChange={handleChange}
                  placeholder="Total trip budget"
                />

                <div>
                  <label htmlFor="purpose" className="block text-sm font-medium text-gray-700 mb-1">
                    Trip Purpose
                  </label>
                  <select
                    id="purpose"
                    name="purpose"
                    value={formData.purpose}
                    onChange={handleChange}
                    className="w-full px-3 py-2.5 rounded-lg border border-gray-300 text-gray-700 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-transparent bg-white"
                  >
                    {PURPOSES.map((p) => (
                      <option key={p} value={p}>{p}</option>
                    ))}
                  </select>
                </div>

                {error && (
                  <div role="alert" className="flex items-start gap-2 p-3 bg-red-50 border border-red-200 text-red-700 rounded-lg text-sm">
                    <AlertTriangle className="w-4 h-4 mt-0.5 flex-shrink-0" aria-hidden="true" />
                    {error}
                  </div>
                )}

                <button
                  type="submit"
                  disabled={loading}
                  className="w-full flex items-center justify-center gap-2 py-2.5 bg-blue-600 hover:bg-blue-700 disabled:opacity-50 disabled:cursor-not-allowed text-white font-semibold rounded-lg text-sm transition-colors focus:outline-none focus:ring-2 focus:ring-blue-500 focus:ring-offset-2"
                >
                  {loading ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
                      Planning your trip…
                    </>
                  ) : (
                    <>
                      <Sparkles className="w-4 h-4" aria-hidden="true" />
                      Plan My Trip
                    </>
                  )}
                </button>
              </form>
            </div>
          </div>

          {/* Results */}
          <div className="lg:col-span-3 space-y-5">
            {!result && !loading && (
              <div className="bg-white border border-gray-200 rounded-xl p-10 text-center text-gray-400">
                <Map className="w-12 h-12 mx-auto text-gray-200 mb-3" aria-hidden="true" />
                <p className="text-sm font-medium text-gray-500">Fill in your trip details to get started</p>
                <p className="text-xs mt-1 text-gray-400">Our AI will recommend a vehicle and build a day-wise itinerary.</p>
              </div>
            )}

            {loading && (
              <div className="bg-white border border-gray-200 rounded-xl p-10 text-center">
                <Loader2 className="w-8 h-8 animate-spin text-blue-600 mx-auto mb-3" aria-hidden="true" />
                <p className="text-sm font-medium text-gray-600">Querying live inventory and building your itinerary…</p>
                <p className="text-xs text-gray-400 mt-1">This may take a few seconds.</p>
              </div>
            )}

            {result && (
              <>
                {/* City mismatch warning */}
                {result.cityMismatch && (
                  <div role="alert" className="flex items-start gap-3 p-4 bg-amber-50 border border-amber-200 text-amber-800 rounded-xl text-sm">
                    <AlertTriangle className="w-4 h-4 mt-0.5 flex-shrink-0" aria-hidden="true" />
                    <div>
                      <p className="font-medium">No vehicles found in {formData.source}</p>
                      <p className="text-amber-700 text-xs mt-0.5">{result.availabilityNote}</p>
                    </div>
                  </div>
                )}

                {/* Recommended Vehicle */}
                {result.recommendedVehicle ? (
                  <div className="bg-white border border-blue-200 rounded-xl shadow-sm overflow-hidden">
                    <div className="bg-blue-50 px-5 py-3 border-b border-blue-100">
                      <div className="flex items-center gap-2 text-blue-700 font-semibold text-sm">
                        <Sparkles className="w-4 h-4" aria-hidden="true" />
                        AI Recommended Vehicle
                      </div>
                    </div>
                    <div className="p-5">
                      <div className="flex items-start justify-between gap-4">
                        <div>
                          <h3 className="text-lg font-bold text-gray-900">
                            {result.recommendedVehicle.vehicleName}
                          </h3>
                          <p className="text-gray-500 text-sm mt-1 leading-relaxed">
                            {result.recommendedVehicle.reason}
                          </p>
                          {result.recommendedVehicle.vehicleDetail && (
                            <div className="flex flex-wrap gap-2 mt-3">
                              <span className="inline-flex items-center gap-1 px-2.5 py-1 bg-gray-100 text-gray-600 rounded-full text-xs capitalize">
                                <Car className="w-3 h-3" aria-hidden="true" />
                                {result.recommendedVehicle.vehicleDetail.type}
                              </span>
                              <span className="inline-flex items-center gap-1 px-2.5 py-1 bg-gray-100 text-gray-600 rounded-full text-xs">
                                <Users className="w-3 h-3" aria-hidden="true" />
                                {result.recommendedVehicle.vehicleDetail.seats} seats
                              </span>
                              <span className="inline-flex items-center gap-1 px-2.5 py-1 bg-gray-100 text-gray-600 rounded-full text-xs">
                                <Fuel className="w-3 h-3" aria-hidden="true" />
                                {result.recommendedVehicle.vehicleDetail.fuelType}
                              </span>
                              <span className="inline-flex items-center gap-1 px-2.5 py-1 bg-gray-100 text-gray-600 rounded-full text-xs">
                                <MapPin className="w-3 h-3" aria-hidden="true" />
                                {result.recommendedVehicle.vehicleDetail.city}
                              </span>
                            </div>
                          )}
                        </div>
                        <div className="text-right flex-shrink-0">
                          <div className="text-xl font-bold text-gray-900">
                            ₹{result.recommendedVehicle.vehicleDetail?.pricePerDay?.toLocaleString("en-IN")}
                          </div>
                          <div className="text-xs text-gray-400">per day</div>
                        </div>
                      </div>
                      <Link
                        to={`/vehicles/${result.recommendedVehicle.vehicleId}`}
                        className="mt-4 w-full flex items-center justify-center gap-2 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-lg text-sm font-medium transition-colors"
                      >
                        View & Book This Vehicle
                        <ChevronRight className="w-4 h-4" aria-hidden="true" />
                      </Link>
                    </div>
                  </div>
                ) : result.vehicles.length === 0 ? (
                  <div className="bg-white border border-gray-200 rounded-xl p-8 text-center">
                    <Car className="w-10 h-10 mx-auto text-gray-200 mb-3" aria-hidden="true" />
                    <p className="text-gray-600 font-medium text-sm">No vehicles match your requirements</p>
                    <p className="text-gray-400 text-xs mt-1">Try increasing the budget or reducing the passenger count.</p>
                    <Link to="/vehicles" className="mt-4 inline-block text-blue-600 hover:underline text-sm">Browse all vehicles</Link>
                  </div>
                ) : null}

                {/* Cost Analysis */}
                {result.costAnalysis && result.recommendedVehicle && (
                  <div className="bg-white border border-gray-200 rounded-xl p-5">
                    <h3 className="font-semibold text-gray-900 mb-4 flex items-center gap-2 text-sm">
                      <IndianRupee className="w-4 h-4 text-blue-600" aria-hidden="true" />
                      Estimated Cost Breakdown
                    </h3>
                    <div className="space-y-2">
                      <div className="flex justify-between text-sm">
                        <span className="text-gray-600">Vehicle Rental</span>
                        <span className="font-medium text-gray-900">₹{result.costAnalysis.estimatedRentalCost?.toLocaleString("en-IN")}</span>
                      </div>
                      <div className="flex justify-between text-sm">
                        <span className="text-gray-600">Est. Fuel Cost</span>
                        <span className="font-medium text-gray-900">₹{result.costAnalysis.estimatedFuelCost?.toLocaleString("en-IN")}</span>
                      </div>
                      <div className="border-t border-gray-100 pt-2 flex justify-between text-sm font-semibold">
                        <span className="text-gray-900">Total Estimate</span>
                        <span className="text-blue-600">₹{result.costAnalysis.totalEstimatedCost?.toLocaleString("en-IN")}</span>
                      </div>
                      {result.costAnalysis.withinBudget !== null && (
                        <div className={`mt-2 p-2 rounded-lg text-xs font-medium ${result.costAnalysis.withinBudget ? "bg-green-50 text-green-700" : "bg-red-50 text-red-700"}`}>
                          {result.costAnalysis.withinBudget ? "✓ Within your budget" : "⚠ Exceeds your stated budget"}
                        </div>
                      )}
                    </div>
                    {result.costAnalysis.fuelCostDisclaimer && (
                      <p className="mt-3 text-xs text-gray-400 italic flex items-start gap-1.5">
                        <Info className="w-3 h-3 mt-0.5 flex-shrink-0" aria-hidden="true" />
                        {result.costAnalysis.fuelCostDisclaimer}
                      </p>
                    )}
                  </div>
                )}

                {/* Availability Note */}
                {result.availabilityNote && !result.cityMismatch && (
                  <div className="flex items-start gap-2 p-3 bg-blue-50 border border-blue-100 text-blue-700 rounded-lg text-xs">
                    <Info className="w-3.5 h-3.5 mt-0.5 flex-shrink-0" aria-hidden="true" />
                    {result.availabilityNote}
                  </div>
                )}

                {/* Day-wise Itinerary */}
                {result.tripPlan && result.tripPlan.length > 0 && (
                  <div className="bg-white border border-gray-200 rounded-xl p-5">
                    <h3 className="font-semibold text-gray-900 mb-4 text-sm flex items-center gap-2">
                      <Calendar className="w-4 h-4 text-blue-600" aria-hidden="true" />
                      Day-wise Itinerary
                    </h3>
                    <div className="space-y-4">
                      {result.tripPlan.map((day, idx) => (
                        <div key={idx} className="flex gap-3">
                          <div className="flex-shrink-0 w-7 h-7 rounded-full bg-blue-100 text-blue-700 text-xs font-bold flex items-center justify-center">
                            {day.day || idx + 1}
                          </div>
                          <div>
                            <p className="text-sm font-semibold text-gray-900">{day.title}</p>
                            {Array.isArray(day.activities) && (
                              <ul className="mt-1 space-y-1">
                                {day.activities.map((act, i) => (
                                  <li key={i} className="text-xs text-gray-500 flex items-start gap-1.5">
                                    <span className="mt-1 w-1.5 h-1.5 rounded-full bg-gray-300 flex-shrink-0" aria-hidden="true" />
                                    {act}
                                  </li>
                                ))}
                              </ul>
                            )}
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {/* Travel Tips */}
                {result.travelTips && result.travelTips.length > 0 && (
                  <div className="bg-white border border-gray-200 rounded-xl p-5">
                    <h3 className="font-semibold text-gray-900 mb-3 text-sm flex items-center gap-2">
                      <Lightbulb className="w-4 h-4 text-amber-500" aria-hidden="true" />
                      Travel Tips
                    </h3>
                    <ul className="space-y-2">
                      {result.travelTips.map((tip, idx) => (
                        <li key={idx} className="flex items-start gap-2 text-sm text-gray-600">
                          <span className="mt-1.5 w-1.5 h-1.5 rounded-full bg-amber-400 flex-shrink-0" aria-hidden="true" />
                          {tip}
                        </li>
                      ))}
                    </ul>
                  </div>
                )}

                {/* Other Available Vehicles */}
                {result.vehicles && result.vehicles.length > 0 && (
                  <div className="bg-white border border-gray-200 rounded-xl p-5">
                    <h3 className="font-semibold text-gray-900 mb-4 text-sm">
                      Other Available Vehicles ({result.vehicles.length})
                    </h3>
                    <div className="space-y-3">
                      {result.vehicles.map((v) => (
                        <Link
                          key={v._id}
                          to={`/vehicles/${v._id}`}
                          className="flex items-center justify-between p-3 rounded-lg border border-gray-100 hover:border-blue-200 hover:bg-blue-50 transition-colors group"
                        >
                          <div>
                            <p className="text-sm font-medium text-gray-900 group-hover:text-blue-700">
                              {v.brand} {v.name}
                            </p>
                            <p className="text-xs text-gray-500 capitalize">
                              {v.type} · {v.seats} seats · {v.city}
                            </p>
                          </div>
                          <div className="text-right">
                            <p className="text-sm font-bold text-gray-900">₹{v.pricePerDay?.toLocaleString("en-IN")}</p>
                            <p className="text-xs text-gray-400">/day</p>
                          </div>
                        </Link>
                      ))}
                    </div>
                  </div>
                )}
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}