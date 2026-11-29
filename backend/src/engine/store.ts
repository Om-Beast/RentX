import mongoose from "mongoose";
import { ObjectId, type ClientSession, type Document } from "mongodb";
import { ValidationError } from "../utils/errors.js";
export { ObjectId, type ClientSession };
export function rows<T extends Document>(name: string) {
  if (!mongoose.connection.db) throw new Error("MongoDB is unavailable");
  return mongoose.connection.db.collection<T>(name);
}
export function id(value: unknown) {
  if (value instanceof ObjectId) return value;
  if (typeof value !== "string" || !/^[a-f0-9]{24}$/i.test(value))
    throw new ValidationError("Invalid resource ID");
  return new ObjectId(value);
}
export function key(value: unknown) {
  if (value === undefined) return undefined;
  if (typeof value !== "string" || !/^[a-z0-9._-]{1,96}$/i.test(value))
    throw new ValidationError("Invalid idempotency key");
  return value;
}
export function tx<T>(fn: (s: ClientSession) => Promise<T>): Promise<T> {
  return mongoose.connection.getClient().withSession((s) =>
    s.withTransaction(() => fn(s), {
      readConcern: { level: "snapshot" },
      writeConcern: { w: "majority" },
      readPreference: "primary",
      timeoutMS: 10000,
    }),
  );
}
export type Actor = {
  id: ObjectId;
  role: "CUSTOMER" | "FLEET_OWNER" | "ADMIN";
};
