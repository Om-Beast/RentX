import "dotenv/config";
import mongoose from "mongoose";
import {legacyTtl} from "../src/compiled/indexes.js";
import {bookings} from "../src/compiled/reservations.js";
await mongoose.connect(process.env.MONGO_URI);
try{for(const i of await legacyTtl()){console.log(JSON.stringify({collection:"bookings",index:i.name,ttl:i.expireAfterSeconds}));if(process.argv.includes("--apply"))await bookings().dropIndex(i.name);}
 console.log(process.argv.includes("--apply")?"Index migration complete":"Preview only. Pass --apply to remove the listed TTL index.");}finally{await mongoose.disconnect();}
