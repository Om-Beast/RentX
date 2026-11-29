import { useState, useEffect } from "react";
import { useNavigate, Link } from "react-router-dom";
import { api } from "../context/AuthContext";
import VehicleCard from "../components/VehicleCard";
import {
  Search, Car, Bike, ShieldCheck, Lock, BadgeIndianRupee,
  Star, ChevronRight, Zap, Map, ArrowRight, Sparkles, MapPin,
} from "lucide-react";

const VEHICLE_TYPES = [
  { value: "all",       label: "All",       Icon: Car },
  { value: "car",       label: "Car",        Icon: Car },
  { value: "bike",      label: "Bike",       Icon: Bike },
  { value: "scooter",   label: "Scooter",    Icon: Bike },
  { value: "suv",       label: "SUV",        Icon: Car },
  { value: "sedan",     label: "Sedan",      Icon: Car },
  { value: "hatchback", label: "Hatchback",  Icon: Car },
  { value: "luxury",    label: "Luxury",     Icon: Star },
  { value: "ev",        label: "Electric",   Icon: Zap },
];

const HOW_IT_WORKS = [
  {
    step: "1",
    Icon: Search,
    title: "Browse & Select",
    desc: "Search by city, type, and budget. Check real availability and read verified reviews.",
  },
  {
    step: "2",
    Icon: BadgeIndianRupee,
    title: "Book & Pay Securely",
    desc: "Reserve with a transparent price breakdown — base rent, GST, platform fee, deposit. Pay via Razorpay.",
  },
  {
    step: "3",
    Icon: Car,
    title: "Drive & Enjoy",
    desc: "Pick up your vehicle at the confirmed location. Return by the agreed time and get your deposit back.",
  },
];

const TRUST_POINTS = [
  {
    Icon: ShieldCheck,
    title: "Verified Owners",
    desc: "Every fleet owner completes registration before listing. Bookings create a verifiable rental agreement.",
  },
  {
    Icon: Lock,
    title: "Secure Payments",
    desc: "Payments processed via Razorpay with HMAC-SHA256 signature verification on every transaction.",
  },
  {
    Icon: BadgeIndianRupee,
    title: "Transparent Pricing",
    desc: "See the full breakdown before you pay — base rent, GST, platform fee, and security deposit. No surprises.",
  },
  {
    Icon: ShieldCheck,
    title: "Trust Score System",
    desc: "Every user has a real trust score (0–1000) updated by completed bookings, reviews, and cancellations.",
  },
];

export default function Home() {
  const navigate = useNavigate();
  const [city, setCity] = useState("");
  const [vehicleType, setVehicleType] = useState("all");
  const [featuredVehicles, setFeaturedVehicles] = useState([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    api
      .get("/api/vehicles?limit=6&sort=rating")
      .then(({ data }) => setFeaturedVehicles(data.vehicles || []))
      .catch(() => setFeaturedVehicles([]))
      .finally(() => setLoading(false));
  }, []);

  const handleSearch = (e) => {
    e.preventDefault();
    const params = new URLSearchParams();
    if (city.trim()) params.set("city", city.trim());
    if (vehicleType && vehicleType !== "all") params.set("type", vehicleType);
    navigate(`/vehicles?${params.toString()}`);
  };

  return (
    <div className="min-h-screen bg-white">
      {/* ── Hero ─────────────────────────────────────────────────────────────── */}
      <section className="pt-24 pb-16 bg-gradient-to-b from-blue-50 to-white">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="max-w-3xl mx-auto text-center mb-10">
            <div className="inline-flex items-center gap-2 bg-blue-100 text-blue-700 rounded-full px-4 py-1.5 text-sm font-medium mb-6">
              <Sparkles className="w-4 h-4" aria-hidden="true" />
              AI-Powered Vehicle Discovery
            </div>
            <h1 className="text-4xl sm:text-5xl font-bold text-gray-900 leading-tight mb-4">
              Find Your Perfect{" "}
              <span className="text-blue-600">Ride</span>{" "}
              Anywhere in India
            </h1>
            <p className="text-lg text-gray-600 max-w-xl mx-auto">
              Browse cars, bikes, SUVs, and EVs from verified owners. Transparent pricing, secure payments, and real availability.
            </p>
          </div>

          {/* Search Panel */}
          <form
            onSubmit={handleSearch}
            role="search"
            aria-label="Vehicle search"
            className="max-w-2xl mx-auto bg-white rounded-2xl shadow-lg border border-gray-200 p-4"
          >
            <div className="flex flex-col sm:flex-row gap-3">
              <div className="flex-1">
                <label htmlFor="city-input" className="sr-only">City</label>
                <div className="relative">
                  <MapPin className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400" aria-hidden="true" />
                  <input
                    id="city-input"
                    type="text"
                    value={city}
                    onChange={(e) => setCity(e.target.value)}
                    placeholder="City (e.g. Mumbai, Delhi)"
                    className="w-full pl-9 pr-3 py-2.5 border border-gray-300 rounded-lg text-sm text-gray-900 placeholder-gray-400 focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-transparent"
                  />
                </div>
              </div>

              <div>
                <label htmlFor="type-select" className="sr-only">Vehicle type</label>
                <select
                  id="type-select"
                  value={vehicleType}
                  onChange={(e) => setVehicleType(e.target.value)}
                  className="w-full sm:w-36 px-3 py-2.5 border border-gray-300 rounded-lg text-sm text-gray-700 bg-white focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-transparent"
                >
                  {VEHICLE_TYPES.map((t) => (
                    <option key={t.value} value={t.value}>{t.label}</option>
                  ))}
                </select>
              </div>

              <button
                type="submit"
                className="flex items-center justify-center gap-2 px-6 py-2.5 bg-blue-600 hover:bg-blue-700 text-white font-semibold rounded-lg text-sm transition-colors focus:outline-none focus:ring-2 focus:ring-blue-500 focus:ring-offset-2"
              >
                <Search className="w-4 h-4" aria-hidden="true" />
                Search
              </button>
            </div>
          </form>

          {/* Quick links */}
          <div className="flex flex-wrap justify-center gap-3 mt-6">
            <Link
              to="/assistant"
              className="inline-flex items-center gap-1.5 text-sm text-blue-600 hover:text-blue-700 font-medium"
            >
              <Sparkles className="w-4 h-4" aria-hidden="true" />
              Try Booking assistant
              <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
            </Link>
            <span className="text-gray-300">|</span>
            <Link
              to="/trip-planner"
              className="inline-flex items-center gap-1.5 text-sm text-blue-600 hover:text-blue-700 font-medium"
            >
              <Map className="w-4 h-4" aria-hidden="true" />
              Plan a Trip
              <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
            </Link>
          </div>
        </div>
      </section>

      {/* ── Featured Vehicles ────────────────────────────────────────────────── */}
      <section className="py-16 bg-white" aria-labelledby="featured-heading">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="flex items-center justify-between mb-8">
            <div>
              <h2 id="featured-heading" className="text-2xl font-bold text-gray-900">
                Featured Vehicles
              </h2>
              <p className="text-gray-500 text-sm mt-1">Top-rated vehicles from verified owners</p>
            </div>
            <Link
              to="/vehicles"
              className="inline-flex items-center gap-1 text-sm text-blue-600 hover:text-blue-700 font-medium"
            >
              View all
              <ChevronRight className="w-4 h-4" aria-hidden="true" />
            </Link>
          </div>

          {loading ? (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6">
              {[...Array(6)].map((_, i) => (
                <div key={i} className="bg-gray-100 rounded-xl h-72 animate-pulse" />
              ))}
            </div>
          ) : featuredVehicles.length > 0 ? (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6">
              {featuredVehicles.map((v) => (
                <VehicleCard key={v._id} vehicle={v} />
              ))}
            </div>
          ) : (
            <div className="text-center py-16 text-gray-500">
              <Car className="w-12 h-12 mx-auto text-gray-300 mb-3" aria-hidden="true" />
              <p>No vehicles available right now.</p>
              <Link to="/vehicles" className="mt-3 inline-block text-blue-600 hover:underline text-sm">Browse all listings</Link>
            </div>
          )}
        </div>
      </section>

      {/* ── AI Features ─────────────────────────────────────────────────────── */}
      <section className="py-16 bg-blue-50" aria-labelledby="ai-heading">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="text-center mb-10">
            <h2 id="ai-heading" className="text-2xl font-bold text-gray-900 mb-2">
              AI-Powered Features
            </h2>
            <p className="text-gray-600 text-sm max-w-md mx-auto">
              Describe what you need in plain language. Our AI finds matching vehicles from real inventory.
            </p>
          </div>
          <div className="grid sm:grid-cols-2 gap-6 max-w-3xl mx-auto">
            <Link
              to="/assistant"
              className="bg-white rounded-xl border border-gray-200 p-6 hover:shadow-md transition-shadow group"
            >
              <div className="w-10 h-10 bg-blue-100 rounded-lg flex items-center justify-center mb-4">
                <Sparkles className="w-5 h-5 text-blue-600" aria-hidden="true" />
              </div>
              <h3 className="font-semibold text-gray-900 mb-1 group-hover:text-blue-600 transition-colors">
                Booking assistant
              </h3>
              <p className="text-gray-500 text-sm mb-3">
                Type "automatic SUV in Delhi under ₹2000/day" — AI extracts filters and searches real inventory.
              </p>
              <span className="inline-flex items-center gap-1 text-blue-600 text-sm font-medium">
                Try it <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
              </span>
            </Link>

            <Link
              to="/trip-planner"
              className="bg-white rounded-xl border border-gray-200 p-6 hover:shadow-md transition-shadow group"
            >
              <div className="w-10 h-10 bg-blue-100 rounded-lg flex items-center justify-center mb-4">
                <Map className="w-5 h-5 text-blue-600" aria-hidden="true" />
              </div>
              <h3 className="font-semibold text-gray-900 mb-1 group-hover:text-blue-600 transition-colors">
                Trip Planner
              </h3>
              <p className="text-gray-500 text-sm mb-3">
                Enter your route, days, and passengers. Get a day-wise itinerary and a recommended vehicle from real inventory.
              </p>
              <span className="inline-flex items-center gap-1 text-blue-600 text-sm font-medium">
                Plan a trip <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
              </span>
            </Link>
          </div>
        </div>
      </section>

      {/* ── How It Works ─────────────────────────────────────────────────────── */}
      <section className="py-16 bg-white" aria-labelledby="how-it-works-heading">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="text-center mb-10">
            <h2 id="how-it-works-heading" className="text-2xl font-bold text-gray-900 mb-2">
              How It Works
            </h2>
            <p className="text-gray-500 text-sm">Book in three simple steps</p>
          </div>
          <div className="grid sm:grid-cols-3 gap-8">
            {HOW_IT_WORKS.map(({ step, Icon, title, desc }) => (
              <div key={step} className="text-center">
                <div className="w-14 h-14 bg-blue-100 rounded-full flex items-center justify-center mx-auto mb-4">
                  <Icon className="w-6 h-6 text-blue-600" aria-hidden="true" />
                </div>
                <div className="text-xs font-bold text-blue-600 uppercase tracking-widest mb-1">Step {step}</div>
                <h3 className="font-semibold text-gray-900 mb-2">{title}</h3>
                <p className="text-gray-500 text-sm leading-relaxed">{desc}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* ── Trust ────────────────────────────────────────────────────────────── */}
      <section className="py-16 bg-gray-50" aria-labelledby="trust-heading">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="text-center mb-10">
            <h2 id="trust-heading" className="text-2xl font-bold text-gray-900 mb-2">
              Built on Real Trust
            </h2>
            <p className="text-gray-500 text-sm max-w-md mx-auto">
              Every feature is backed by real security and verification — no fabricated badges or fake metrics.
            </p>
          </div>
          <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-6">
            {TRUST_POINTS.map(({ Icon, title, desc }) => (
              <div key={title} className="bg-white rounded-xl border border-gray-200 p-5">
                <div className="w-9 h-9 bg-blue-100 rounded-lg flex items-center justify-center mb-3">
                  <Icon className="w-5 h-5 text-blue-600" aria-hidden="true" />
                </div>
                <h3 className="font-semibold text-gray-900 text-sm mb-1">{title}</h3>
                <p className="text-gray-500 text-xs leading-relaxed">{desc}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* ── CTA ──────────────────────────────────────────────────────────────── */}
      <section className="py-16 bg-blue-600">
        <div className="max-w-2xl mx-auto text-center px-4">
          <h2 className="text-2xl font-bold text-white mb-3">
            Ready to Find Your Ride?
          </h2>
          <p className="text-blue-100 mb-6 text-sm">
            Browse verified vehicles or list your own fleet to start earning.
          </p>
          <div className="flex flex-col sm:flex-row gap-3 justify-center">
            <Link
              to="/vehicles"
              className="px-6 py-3 bg-white text-blue-600 font-semibold rounded-lg hover:bg-blue-50 transition-colors text-sm"
            >
              Browse Vehicles
            </Link>
            <Link
              to="/register?role=FLEET_OWNER"
              className="px-6 py-3 border border-blue-400 text-white font-semibold rounded-lg hover:bg-blue-700 transition-colors text-sm"
            >
              List Your Fleet
            </Link>
          </div>
        </div>
      </section>

      {/* ── Footer ───────────────────────────────────────────────────────────── */}
      <footer className="bg-gray-900 text-gray-400 py-10">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="flex flex-col sm:flex-row items-center justify-between gap-4">
            <div className="flex items-center gap-2">
              <div className="w-7 h-7 bg-blue-600 rounded-lg flex items-center justify-center">
                <Car className="w-4 h-4 text-white" aria-hidden="true" />
              </div>
              <span className="text-white font-bold text-lg">
                Rent<span className="text-blue-400">X</span>
              </span>
            </div>
            <p className="text-xs text-gray-500">
              Vehicle Rental Marketplace · Portfolio Project · Not a real commercial service
            </p>
            <div className="flex gap-4 text-sm">
              <Link to="/vehicles" className="hover:text-white transition-colors">Browse</Link>
              <Link to="/assistant" className="hover:text-white transition-colors">Booking assistant</Link>
              <Link to="/engineering" className="hover:text-white transition-colors">Engineering evidence</Link>
              <Link to="/trip-planner" className="hover:text-white transition-colors">Trip Planner</Link>
            </div>
          </div>
        </div>
      </footer>
    </div>
  );
}