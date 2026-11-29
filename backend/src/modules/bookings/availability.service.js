import { available, bookings, vehicles } from "../../compiled/reservations.js";
import { id } from "../../compiled/store.js";
import { blocks, interval } from "../../compiled/domain.js";
export async function isVehicleAvailable(vehicleId,pickup,dropoff){
  const vehicle=id(vehicleId),{start,end}=interval(pickup,dropoff);
  const listing=await vehicles().findOne({_id:vehicle,isAvailable:true,listingStatus:"active"},{projection:{_id:1}});
  return !!listing && available(vehicle,start,end);
}
export function getBookedDateRanges(vehicleId){return bookings().find({vehicle:id(vehicleId),endDate:{$gt:new Date()},...blocks(new Date())}).project({_id:0,startDate:1,endDate:1}).sort({startDate:1}).toArray();}
