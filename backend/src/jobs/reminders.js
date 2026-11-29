import {bookings} from "../compiled/reservations.js";
import {tx} from "../compiled/store.js";
import {emit} from "../compiled/events.js";
export async function reminders(){const start=new Date();start.setUTCHours(24,0,0,0);const end=new Date(+start+86400000);
 for(const [status,field,kind] of [["confirmed","startDate","PICKUP_REMINDER"],["active","endDate","RETURN_REMINDER"]]){
 const filter={bookingStatus:status,[field]:{$gte:start,$lt:end},reminders:{$ne:kind}};
 for(const {_id} of await bookings().find(filter).project({_id:1}).limit(20).toArray())await tx(async s=>{
 const b=await bookings().findOneAndUpdate({_id,...filter},{$addToSet:{reminders:kind}},{session:s});if(b)await emit(s,_id,b.user,kind);});}}
