/**
 * FounderDashboard — Placeholder
 *
 * This route is not yet publicly linked. It will provide aggregate metrics
 * visible to the platform founder (ADMIN role), distinct from the per-owner
 * FleetDashboard. Currently redirecting to AdminDashboard.
 *
 * TODO: Implement aggregate revenue, user growth, and booking funnel charts.
 */
import { Navigate } from "react-router-dom";
import { useAuth } from "../context/AuthContext";

export default function FounderDashboard() {
  const { user } = useAuth();
  // Temporarily redirect to admin dashboard until this view is implemented
  if (user?.role === "ADMIN") return <Navigate to="/admin" replace />;
  return <Navigate to="/" replace />;
}