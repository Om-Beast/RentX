import { rows, ObjectId, type ClientSession } from "./store.js";
import { currentTrace, type Trace } from "./trace.js";
export interface RentalEvent {
  _id: ObjectId;
  booking: ObjectId;
  recipient: ObjectId;
  kind: string;
  createdAt: Date;
  dueAt: Date;
  state: "pending" | "leased" | "done" | "dead";
  generation: number;
  failures: number;
  lease?: string;
  reason?: string;
  replayedBy?: ObjectId;
  trace?: Trace;
}
export const events = () => rows<RentalEvent>("reservation_events");
export async function emit(
  s: ClientSession,
  booking: ObjectId,
  recipient: ObjectId,
  kind: string,
) {
  const now = new Date();
  await events().insertOne(
    {
      _id: new ObjectId(),
      booking,
      recipient,
      kind,
      createdAt: now,
      dueAt: now,
      state: "pending",
      generation: 0,
      failures: 0,
      trace: currentTrace(),
    },
    { session: s },
  );
}
