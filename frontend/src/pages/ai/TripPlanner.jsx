import { useState } from "react";
import { Link } from "react-router-dom";
import { api } from "../../context/AuthContext";
import {
  Sparkles, MapPin, Calendar, IndianRupee, Users,
  Car, Loader2, CheckCircle2, XCircle,
  Map, Lightbulb, Fuel, ChevronRight,
} from "lucide-react";

const PURPOSES = ["Leisure", "Business", "Family", "Adventure", "Road Trip"];

function InputField({ label, id, icon: Icon, ...props }) {
  return (
    <div>
      <label htmlFor={id} className="block text-xs font-medium text-slate-400 mb-1.5">
        {label}
      </label>
      <div className="relative">
        {Icon && (
          <Icon className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-500 pointer-events-none" aria-hidden="true" />
        )}
        <input
          id={id}
          className={`w-full ${Icon ? "pl-9" : "pl-3"} pr-3 py-2.5 rounded-xl bg-slate-800 border border-slate-700 text-white placeholder-slate-500 text-sm focus:outline-none focus:border-indigo-500 focus:ring-1 focus:ring-indigo-500 transition-colors`}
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

    // Client-side validation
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
    <div className="min-h-screen bg-slate-950 text-white pt-20 pb-20 px-4">
      <div className="max-w-6xl mx-auto">

        {/* Header */}
        <div className="text-center py-10">
          <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-indigo-500/10 border border-indigo-500/20 text-indigo-400 text-xs font-medium mb-4">
            <Sparkles className="w-3.5 h-3.5" aria-hidden="true" />
            Powered by Google Gemini
          </div>
          <h1 className="text-3xl sm:text-4xl font-bold text-white">AI Trip Planner</h1>
          <p className="mt-3 text-slate-400 max-w-xl mx-auto text-sm leading-relaxed">
            Tell us your trip details and we'll recommend a vehicle from our live inventory,
            build a day-wise itinerary, and estimate your total costs.
          </p>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-5 gap-8">

          {/* Form */}
          <div className="lg:col-span-2">
            <div className="bg-slate-900 border border-slate-800 rounded-2xl p-6">
              <h2 className="font-semibold text-white mb-5 flex items-center gap-2">
                <Map className="w-4 h-4 text-indigo-400" aria-hidden="true" />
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
                  <label htmlFor="purpose" className="block text-xs font-medium text-slate-400 mb-1.5">
                    Trip Purpose
                  </label>
                  <select
                    id="purpose"
                    name="purpose"
                    value={formData.purpose}
                    onChange={handleChange}
                    className="w-full px-3 py-2.5 rounded-xl bg-slate-800 border border-slate-700 text-white text-sm focus:outline-none focus:border-indigo-500 focus:ring-1 focus:ring-indigo-500 transition-colors"
                  >
                    {PURPOSES.map((p) => (
                      <option key={p} value={p}>{p}</option>
                    ))}
                  </select>
                </div>

                <button
                  type="submit"
                  disabled={loading}
                  className="w-full flex items-center justify-center gap-2 py-3 bg-indigo-600 hover:bg-indigo-500 disabled:opacity-60 disabled:cursor-not-allowed text-white font-semibold rounded-xl transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400"
                >
                  {loading ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
                      <span>Generating plan…</span>
                    </>
                  ) : (
                    <>
                      <Sparkles className="w-4 h-4" aria-hidden="true" />
                      <span>Generate Trip Plan</span>
                    </>
                  )}
                </button>
              </form>

              {error && (
                <div className="mt-4 p-4 bg-red-500/10 border border-red-500/20 text-red-400 rounded-xl text-sm flex items-start gap-2">
                  <XCircle className="w-4 h-4 flex-shrink-0 mt-0.5" aria-hidden="true" />
                  <p>{error}</p>
                </div>
              )}
            </div>
          </div>

          {/* Results */}
          <div className="lg:col-span-3 space-y-5">

            {loading && (
              <div className="flex flex-col items-center justify-center h-full min-h-[400px] text-slate-500 space-y-4">
                <Loader2 className="w-10 h-10 animate-spin text-indigo-500" aria-hidden="true" />
                <p className="text-sm">Crafting your itinerary with AI…</p>
                <p className="text-xs text-slate-600">Searching live inventory for the best vehicle</p>
              </div>
            )}

            {!loading && !result && !error && (
              <div className="flex flex-col items-center justify-center h-full min-h-[400px] text-slate-600 border border-dashed border-slate-800 rounded-2xl">
                <Map className="w-12 h-12 mb-4 text-slate-700" aria-hidden="true" />
                <p className="text-sm text-slate-500">Your tailored trip plan will appear here.</p>
              </div>
            )}

            {!loading && result && (
              <>
                {/* Vehicle + Cost Cards */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-5">
                  {/* Recommended Vehicle */}
                  <div className="bg-slate-900 border border-slate-800 rounded-2xl p-6">
                    <div className="w-10 h-10 rounded-xl bg-indigo-600/15 flex items-center justify-center mb-4">
                      <Car className="w-5 h-5 text-indigo-400" aria-hidden="true" />
                    </div>
                    <p className="text-xs font-semibold text-slate-500 uppercase tracking-wider mb-1">
                      Recommended Vehicle
                    </p>
                    <h3 className="text-xl font-bold text-white mb-2">
                      {result.recommendedVehicle?.vehicleName || "Standard Vehicle"}
                    </h3>
                    <p className="text-slate-400 text-sm leading-relaxed">
                      {result.recommendedVehicle?.reason || "Best match for your trip requirements."}
                    </p>
                    {result.recommendedVehicle?.vehicleDetail && (
                      <div className="mt-4 flex flex-wrap gap-2 text-xs text-slate-500">
                        <span className="px-2 py-1 rounded-lg bg-slate-800 capitalize">
                          {result.recommendedVehicle.vehicleDetail.type}
                        </span>
                        <span className="px-2 py-1 rounded-lg bg-slate-800">
                          {result.recommendedVehicle.vehicleDetail.seats} seats
                        </span>
                        <span className="px-2 py-1 rounded-lg bg-slate-800 capitalize">
                          {result.recommendedVehicle.vehicleDetail.fuelType}
                        </span>
                      </div>
                    )}
                    {result.recommendedVehicle?.vehicleId && (
                      <Link
                        to={`/vehicle/${result.recommendedVehicle.vehicleId}`}
                        className="mt-4 inline-flex items-center gap-1 text-indigo-400 hover:text-indigo-300 text-sm font-medium transition-colors"
                      >
                        View Vehicle <ChevronRight className="w-4 h-4" aria-hidden="true" />
                      </Link>
                    )}
                  </div>

                  {/* Cost Breakdown */}
                  {result.costAnalysis && (
                    <div className="bg-slate-900 border border-slate-800 rounded-2xl p-6">
                      <div className={`w-10 h-10 rounded-xl flex items-center justify-center mb-4 ${result.costAnalysis.withinBudget ? "bg-emerald-500/15" : "bg-amber-500/15"}`}>
                        {result.costAnalysis.withinBudget
                          ? <CheckCircle2 className="w-5 h-5 text-emerald-400" aria-hidden="true" />
                          : <IndianRupee className="w-5 h-5 text-amber-400" aria-hidden="true" />
                        }
                      </div>
                      <p className="text-xs font-semibold text-slate-500 uppercase tracking-wider mb-3">
                        Estimated Cost Breakdown
                      </p>
                      <div className="space-y-3 text-sm">
                        <div className="flex justify-between items-center">
                          <span className="text-slate-400 flex items-center gap-1.5">
                            <Car className="w-4 h-4" aria-hidden="true" />
                            Rental
                          </span>
                          <span className="font-medium text-white">
                            ₹{result.costAnalysis.estimatedRentalCost?.toLocaleString() ?? "—"}
                          </span>
                        </div>
                        <div className="flex justify-between items-center">
                          <span className="text-slate-400 flex items-center gap-1.5">
                            <Fuel className="w-4 h-4" aria-hidden="true" />
                            Fuel (est.)
                          </span>
                          <span className="font-medium text-white">
                            ₹{result.costAnalysis.estimatedFuelCost?.toLocaleString() ?? "—"}
                          </span>
                        </div>
                        <div className="pt-3 border-t border-slate-800 flex justify-between items-center">
                          <span className="font-semibold text-white">Total Estimate</span>
                          <span className="text-xl font-bold text-white">
                            ₹{result.costAnalysis.totalEstimatedCost?.toLocaleString() ?? "—"}
                          </span>
                        </div>
                      </div>
                      <p className="mt-3 text-xs text-slate-600">
                        Fuel estimate assumes 15 km/L efficiency, ₹100/L petrol, ~200 km/day.
                        Actual costs may vary.
                      </p>
                    </div>
                  )}
                </div>

                {/* Itinerary */}
                {result.tripPlan?.length > 0 && (
                  <div className="bg-slate-900 border border-slate-800 rounded-2xl p-6">
                    <h3 className="text-lg font-semibold text-white mb-6">Day-wise Itinerary</h3>
                    <ol className="space-y-8">
                      {result.tripPlan.map((day, idx) => (
                        <li key={idx} className="relative pl-7">
                          <div className="absolute left-0 top-0.5 w-5 h-5 rounded-full bg-indigo-600/20 border border-indigo-500/30 flex items-center justify-center">
                            <span className="text-indigo-400 text-xs font-bold">{day.day}</span>
                          </div>
                          <h4 className="font-semibold text-white mb-2">{day.title}</h4>
                          <ul className="space-y-1.5">
                            {day.activities?.map((activity, aIdx) => (
                              <li key={aIdx} className="flex items-start gap-2 text-sm text-slate-400">
                                <span className="text-slate-600 mt-0.5">•</span>
                                <span className="leading-relaxed">{activity}</span>
                              </li>
                            ))}
                          </ul>
                        </li>
                      ))}
                    </ol>
                  </div>
                )}

                {/* Travel Tips */}
                {result.travelTips?.length > 0 && (
                  <div className="bg-indigo-950/40 border border-indigo-500/20 rounded-2xl p-6">
                    <div className="flex items-center gap-2 mb-4">
                      <Lightbulb className="w-5 h-5 text-indigo-400" aria-hidden="true" />
                      <h3 className="font-semibold text-white">Pro Tips</h3>
                    </div>
                    <ul className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      {result.travelTips.map((tip, idx) => (
                        <li key={idx} className="text-slate-400 text-sm bg-slate-900/60 rounded-xl p-4 leading-relaxed">
                          {tip}
                        </li>
                      ))}
                    </ul>
                  </div>
                )}

                {/* Available Vehicles */}
                {result.vehicles?.length > 0 && (
                  <div className="bg-slate-900 border border-slate-800 rounded-2xl p-6">
                    <h3 className="font-semibold text-white mb-4">Available Matching Vehicles</h3>
                    <div className="space-y-3">
                      {result.vehicles.map((v) => (
                        <Link
                          key={v._id}
                          to={`/vehicle/${v._id}`}
                          className="flex items-center justify-between p-3 rounded-xl bg-slate-800/60 border border-slate-700 hover:border-indigo-500/50 transition-colors group"
                        >
                          <div>
                            <p className="font-medium text-white text-sm group-hover:text-indigo-300 transition-colors">
                              {v.brand} {v.name}
                            </p>
                            <p className="text-xs text-slate-500 mt-0.5">
                              {v.city} • {v.seats} seats • {v.fuelType}
                            </p>
                          </div>
                          <div className="text-right">
                            <p className="font-semibold text-white text-sm">₹{v.pricePerDay?.toLocaleString()}/day</p>
                            <ChevronRight className="w-4 h-4 text-slate-600 ml-auto mt-1 group-hover:text-indigo-400 transition-colors" aria-hidden="true" />
                          </div>
                        </Link>
                      ))}
                    </div>
                    <p className="mt-3 text-xs text-slate-600">
                      These are real vehicles from our live inventory matching your passenger count and budget.
                    </p>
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