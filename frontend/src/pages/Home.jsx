import { useState, useEffect } from "react";
import { useNavigate, Link } from "react-router-dom";
import { api } from "../context/AuthContext";
import VehicleCard from "../components/VehicleCard";
import {
  Search, Car, Bike, ShieldCheck, Lock, BadgeIndianRupee,
  Star, ChevronRight, Zap, Map, ArrowRight,
} from "lucide-react";

// ─── Vehicle type icons using SVG-based Lucide ────────────────────────────────
const VEHICLE_TYPES = [
  { value: "all",      label: "All",      Icon: Car },
  { value: "car",      label: "Car",      Icon: Car },
  { value: "bike",     label: "Bike",     Icon: Bike },
  { value: "scooter",  label: "Scooter",  Icon: Bike },
  { value: "suv",      label: "SUV",      Icon: Car },
  { value: "sedan",    label: "Sedan",    Icon: Car },
  { value: "hatchback",label: "Hatchback",Icon: Car },
  { value: "luxury",   label: "Luxury",   Icon: Star },
  { value: "ev",       label: "Electric", Icon: Zap },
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
    Icon: Star,
    title: "Trust Score System",
    desc: "Our rule-based trust engine evaluates every account. Higher trust unlocks better vehicles and faster approval.",
  },
];

function CategoryCard({ label, value, Icon }) {
  const navigate = useNavigate();
  return (
    <button
      onClick={() => navigate(`/vehicles?type=${value}`)}
      className="flex flex-col items-center gap-2 p-4 rounded-xl bg-slate-800/60 border border-slate-700 hover:border-indigo-500/60 hover:bg-slate-800 transition-all group focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500"
      aria-label={`Browse ${label} vehicles`}
    >
      <Icon className="w-6 h-6 text-slate-400 group-hover:text-indigo-400 transition-colors" />
      <span className="text-xs font-medium text-slate-400 group-hover:text-white transition-colors">{label}</span>
    </button>
  );
}

function SkeletonCard() {
  return (
    <div className="rounded-2xl bg-slate-800 border border-slate-700 overflow-hidden animate-pulse">
      <div className="h-48 bg-slate-700" />
      <div className="p-4 space-y-3">
        <div className="h-4 bg-slate-700 rounded w-3/4" />
        <div className="h-3 bg-slate-700 rounded w-1/2" />
        <div className="h-3 bg-slate-700 rounded w-1/3" />
      </div>
    </div>
  );
}

export default function Home() {
  const navigate = useNavigate();
  const [featuredVehicles, setFeaturedVehicles] = useState([]);
  const [loadingFeatured, setLoadingFeatured] = useState(true);
  const [heroCity, setHeroCity] = useState("");
  const [heroType, setHeroType] = useState("all");

  useEffect(() => {
    api.get("/api/vehicles?limit=6&sortBy=rating&order=desc")
      .then(({ data }) => setFeaturedVehicles(data.vehicles || []))
      .catch(() => {})
      .finally(() => setLoadingFeatured(false));
  }, []);

  const handleHeroSearch = (e) => {
    e.preventDefault();
    const params = new URLSearchParams();
    if (heroCity.trim()) params.set("city", heroCity.trim());
    if (heroType !== "all") params.set("type", heroType);
    navigate(`/vehicles?${params.toString()}`);
  };

  return (
    <div className="min-h-screen bg-slate-950 text-white">

      {/* ── HERO ──────────────────────────────────────────────────── */}
      <section className="relative overflow-hidden pt-28 pb-24 px-4">
        {/* Ambient glow — decorative only, no animation to respect reduced-motion */}
        <div
          className="pointer-events-none absolute inset-0"
          aria-hidden="true"
        >
          <div className="absolute top-0 left-1/2 -translate-x-1/2 w-[700px] h-[420px] bg-indigo-600/12 rounded-full blur-[120px]" />
        </div>

        <div className="relative max-w-4xl mx-auto text-center">
          {/* Live badge */}
          <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-indigo-500/10 border border-indigo-500/20 text-indigo-400 text-xs font-medium mb-6">
            <span className="w-1.5 h-1.5 rounded-full bg-indigo-400 animate-pulse" aria-hidden="true" />
            India's smarter vehicle rental marketplace
          </div>

          <h1 className="text-4xl sm:text-5xl lg:text-6xl font-bold tracking-tight leading-tight">
            Find Your Perfect{" "}
            <span className="bg-gradient-to-r from-indigo-400 to-violet-400 bg-clip-text text-transparent">
              Ride
            </span>
          </h1>
          <p className="mt-5 text-lg text-slate-400 max-w-2xl mx-auto leading-relaxed">
            Discover and rent cars, bikes, SUVs and more from verified owners across India.
            Transparent pricing. Secure payments. Zero hidden fees.
          </p>

          {/* Hero search */}
          <form
            onSubmit={handleHeroSearch}
            className="mt-8 flex flex-col sm:flex-row gap-3 max-w-2xl mx-auto"
            role="search"
          >
            <label className="sr-only" htmlFor="hero-city">City</label>
            <div className="relative flex-1">
              <Map className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-500 pointer-events-none" />
              <input
                id="hero-city"
                type="text"
                value={heroCity}
                onChange={(e) => setHeroCity(e.target.value)}
                placeholder="City — e.g. Delhi, Mumbai"
                className="w-full pl-10 pr-4 py-3 rounded-xl bg-slate-800 border border-slate-700 text-white placeholder-slate-500 focus:outline-none focus:border-indigo-500 focus:ring-1 focus:ring-indigo-500 transition-all"
              />
            </div>

            <label className="sr-only" htmlFor="hero-type">Vehicle type</label>
            <select
              id="hero-type"
              value={heroType}
              onChange={(e) => setHeroType(e.target.value)}
              className="px-4 py-3 rounded-xl bg-slate-800 border border-slate-700 text-white focus:outline-none focus:border-indigo-500 focus:ring-1 focus:ring-indigo-500"
            >
              {VEHICLE_TYPES.map((t) => (
                <option key={t.value} value={t.value}>{t.label}</option>
              ))}
            </select>

            <button
              type="submit"
              className="inline-flex items-center justify-center gap-2 px-6 py-3 bg-indigo-600 hover:bg-indigo-500 text-white font-semibold rounded-xl transition-colors whitespace-nowrap focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400"
            >
              <Search className="w-4 h-4" aria-hidden="true" />
              Search
            </button>
          </form>

          {/* Quick links */}
          <div className="mt-5 flex flex-wrap items-center justify-center gap-4 text-sm">
            <Link
              to="/ai-discover"
              className="inline-flex items-center gap-1.5 text-indigo-400 hover:text-indigo-300 transition-colors font-medium"
            >
              <Zap className="w-3.5 h-3.5" aria-hidden="true" />
              Try AI Search
            </Link>
            <Link
              to="/trip-planner"
              className="inline-flex items-center gap-1.5 text-slate-400 hover:text-slate-300 transition-colors"
            >
              <Map className="w-3.5 h-3.5" aria-hidden="true" />
              Trip Planner
            </Link>
          </div>
        </div>
      </section>

      {/* ── CATEGORY GRID ─────────────────────────────────────────── */}
      <section className="py-10 px-4" aria-labelledby="categories-heading">
        <div className="max-w-5xl mx-auto">
          <h2 id="categories-heading" className="text-lg font-semibold text-slate-300 mb-5 text-center">
            Browse by Category
          </h2>
          <div className="grid grid-cols-4 sm:grid-cols-5 md:grid-cols-8 gap-3">
            {VEHICLE_TYPES.filter((t) => t.value !== "all").map((type) => (
              <CategoryCard key={type.value} {...type} />
            ))}
          </div>
        </div>
      </section>

      {/* ── FEATURED VEHICLES ─────────────────────────────────────── */}
      <section className="py-12 px-4" aria-labelledby="featured-heading">
        <div className="max-w-7xl mx-auto">
          <div className="flex items-center justify-between mb-6">
            <div>
              <h2 id="featured-heading" className="text-xl font-semibold text-white">
                Top Rated Vehicles
              </h2>
              <p className="text-sm text-slate-500 mt-0.5">Highest-rated listings from our live inventory</p>
            </div>
            <Link
              to="/vehicles"
              className="inline-flex items-center gap-1 text-sm text-indigo-400 hover:text-indigo-300 font-medium transition-colors"
            >
              View All <ChevronRight className="w-4 h-4" aria-hidden="true" />
            </Link>
          </div>

          {loadingFeatured ? (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6">
              {[...Array(6)].map((_, i) => <SkeletonCard key={i} />)}
            </div>
          ) : featuredVehicles.length > 0 ? (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6">
              {featuredVehicles.map((v) => <VehicleCard key={v._id} vehicle={v} />)}
            </div>
          ) : (
            <div className="text-center py-16 text-slate-500">
              <Car className="w-12 h-12 mx-auto mb-4 opacity-20" aria-hidden="true" />
              <p>No vehicles found. Be the first to list one!</p>
            </div>
          )}
        </div>
      </section>

      {/* ── HOW IT WORKS ─────────────────────────────────────────── */}
      <section className="py-16 px-4 bg-slate-900/40" aria-labelledby="how-it-works-heading">
        <div className="max-w-4xl mx-auto">
          <h2 id="how-it-works-heading" className="text-2xl font-bold text-center text-white mb-2">
            How RentX Works
          </h2>
          <p className="text-center text-slate-500 text-sm mb-10">Simple, secure, transparent — from search to return.</p>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-8">
            {HOW_IT_WORKS.map((item) => (
              <div key={item.step} className="text-center">
                <div className="mx-auto w-14 h-14 rounded-2xl bg-indigo-600/15 border border-indigo-500/25 flex items-center justify-center mb-4">
                  <item.Icon className="w-6 h-6 text-indigo-400" aria-hidden="true" />
                </div>
                <div className="text-xs font-bold text-indigo-400 uppercase tracking-widest mb-2">
                  Step {item.step}
                </div>
                <h3 className="font-semibold text-white mb-2">{item.title}</h3>
                <p className="text-sm text-slate-400 leading-relaxed">{item.desc}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* ── AI DISCOVERY CTA ──────────────────────────────────────── */}
      <section className="py-14 px-4" aria-labelledby="ai-cta-heading">
        <div className="max-w-3xl mx-auto">
          <div className="rounded-2xl bg-gradient-to-br from-indigo-950/60 to-slate-900 border border-indigo-500/20 p-8 sm:p-10 text-center">
            <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-indigo-500/10 border border-indigo-500/20 text-indigo-400 text-xs font-medium mb-4">
              Powered by Google Gemini
            </div>
            <h2 id="ai-cta-heading" className="text-2xl font-bold text-white mb-3">
              Search in Plain English
            </h2>
            <p className="text-slate-400 text-sm mb-6 max-w-lg mx-auto leading-relaxed">
              Tell us what you need — <em className="text-slate-300 not-italic">"automatic SUV in Delhi under ₹2500/day"</em> — and our AI extracts the right filters and searches the live inventory for you.
            </p>
            <div className="flex flex-col sm:flex-row gap-3 justify-center">
              <Link
                to="/ai-discover"
                className="inline-flex items-center justify-center gap-2 px-6 py-3 bg-indigo-600 hover:bg-indigo-500 text-white font-semibold rounded-xl transition-colors"
              >
                <Zap className="w-4 h-4" aria-hidden="true" />
                Try AI Vehicle Search
              </Link>
              <Link
                to="/trip-planner"
                className="inline-flex items-center justify-center gap-2 px-6 py-3 bg-slate-800 hover:bg-slate-700 text-white font-medium rounded-xl transition-colors border border-slate-700"
              >
                <Map className="w-4 h-4" aria-hidden="true" />
                Plan a Trip
              </Link>
            </div>
          </div>
        </div>
      </section>

      {/* ── TRUST SECTION ────────────────────────────────────────── */}
      <section className="py-14 px-4" aria-labelledby="trust-heading">
        <div className="max-w-5xl mx-auto">
          <h2 id="trust-heading" className="text-2xl font-bold text-center text-white mb-2">Why RentX?</h2>
          <p className="text-center text-slate-500 text-sm mb-10">Built on real engineering, not marketing copy.</p>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5">
            {TRUST_POINTS.map(({ Icon, title, desc }) => (
              <div
                key={title}
                className="p-5 rounded-xl bg-slate-800/60 border border-slate-700 hover:border-slate-600 transition-colors"
              >
                <div className="w-10 h-10 rounded-xl bg-indigo-600/15 flex items-center justify-center mb-3">
                  <Icon className="w-5 h-5 text-indigo-400" aria-hidden="true" />
                </div>
                <h3 className="font-semibold text-white mb-1.5 text-sm">{title}</h3>
                <p className="text-xs text-slate-400 leading-relaxed">{desc}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* ── FLEET OWNER CTA ──────────────────────────────────────── */}
      <section className="py-14 px-4">
        <div className="max-w-3xl mx-auto text-center">
          <div className="relative p-px rounded-2xl bg-gradient-to-r from-indigo-500/40 via-violet-500/40 to-indigo-500/40">
            <div className="rounded-[calc(1rem-1px)] bg-slate-900 p-8 sm:p-10">
              <h2 className="text-2xl font-bold text-white mb-3">Own a Vehicle? Earn with RentX</h2>
              <p className="text-slate-400 mb-6 text-sm leading-relaxed max-w-lg mx-auto">
                List your car, bike, or SUV on the RentX marketplace.
                Full control over availability and pricing. Bookings paid directly to you.
              </p>
              <Link
                to="/register?role=FLEET_OWNER"
                className="inline-flex items-center gap-2 px-6 py-3 bg-indigo-600 hover:bg-indigo-500 text-white font-semibold rounded-xl transition-colors"
              >
                Become a Fleet Owner
                <ArrowRight className="w-4 h-4" aria-hidden="true" />
              </Link>
            </div>
          </div>
        </div>
      </section>

      {/* ── FOOTER ───────────────────────────────────────────────── */}
      <footer className="border-t border-slate-800 py-8 px-4" role="contentinfo">
        <div className="max-w-7xl mx-auto flex flex-col sm:flex-row items-center justify-between gap-4">
          <div className="flex items-center gap-2">
            <Car className="w-5 h-5 text-indigo-400" aria-hidden="true" />
            <span className="font-bold text-white">
              Rent<span className="text-indigo-400">X</span>
            </span>
          </div>
          <nav aria-label="Footer navigation" className="flex gap-6 text-sm text-slate-500">
            <Link to="/vehicles" className="hover:text-slate-300 transition-colors">Browse</Link>
            <Link to="/ai-discover" className="hover:text-slate-300 transition-colors">AI Search</Link>
            <Link to="/trip-planner" className="hover:text-slate-300 transition-colors">Trip Planner</Link>
            <Link to="/register?role=FLEET_OWNER" className="hover:text-slate-300 transition-colors">For Owners</Link>
          </nav>
          <p className="text-xs text-slate-600">© {new Date().getFullYear()} RentX</p>
        </div>
      </footer>
    </div>
  );
}