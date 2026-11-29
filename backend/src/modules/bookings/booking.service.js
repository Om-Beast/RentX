import Booking from "../../models/Booking.js";
import Vehicle from "../../models/Vehicle.js";
import { NotFoundError, AuthorizationError } from "../../utils/errors.js";
import { reserve, change } from "../../compiled/reservations.js";
export const createBookingService=(data,id,key)=>reserve(data,{id,role:"CUSTOMER"},key);
export const getMyBookingsService = async (customerId) => {
  return Booking.find({ user: customerId })
    .populate("vehicle", "name brand model type pricePerDay images city")
    .sort({ createdAt: -1 });
};

export const getOwnerBookingsService = async (ownerId) => {
  const vehicles = await Vehicle.find({ owner: ownerId }).select("_id");
  const vehicleIds = vehicles.map((v) => v._id);

  return Booking.find({ vehicle: { $in: vehicleIds } })
    .populate("vehicle", "name brand model type pricePerDay images city")
    .populate("user", "name email phone")
    .sort({ createdAt: -1 });
};

export const getBookingByIdService = async (bookingId, requesterId, requesterRole) => {
  const booking = await Booking.findById(bookingId)
    .populate("vehicle")
    .populate("user", "name email phone trustScore");

  if (!booking) throw new NotFoundError("Booking not found");

  const isCustomer = booking.user._id.toString() === requesterId.toString();
  const isOwner = booking.vehicle?.owner?.toString() === requesterId.toString();
  const isAdmin = requesterRole === "ADMIN";

  if (!isCustomer && !isOwner && !isAdmin) {
    throw new AuthorizationError("You do not have permission to view this booking");
  }

  return booking;
};


export const cancelBookingService=(booking,id,role)=>change(booking,{id,role},"cancel");
export const confirmBookingService=(booking,id,role)=>change(booking,{id,role},"confirm");
export const rejectBookingService=(booking,id,role)=>change(booking,{id,role},"reject");
