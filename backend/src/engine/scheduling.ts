import { z } from "zod";
import { AppError, ValidationError } from "../utils/errors.js";
import { blocks, interval } from "./domain.js";
import { bookings, vehicles } from "./reservations.js";
import type { ObjectId } from "./store.js";

type Window = { start: number; end: number };
export type Demand = Window & {
  requestId: string;
  city: string;
  minSeats: number;
  type?: string;
  transmission?: string;
  priority: number;
};
export type FleetVehicle = {
  id: string;
  name: string;
  city: string;
  seats: number;
  type: string;
  transmission: string;
  busy: Window[];
};
type Choice = {
  requestId: string;
  vehicleId: string;
  vehicleName: string;
  pickupDate: string;
  returnDate: string;
};
export type Strategy = "first-fit" | "most-constrained";

function position(list: Window[], start: number) {
  let lo = 0,
    hi = list.length;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if (list[mid]!.start < start) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

function mergeBusy(windows: Window[]) {
  const merged: Window[] = [];
  for (const range of [...windows].sort((a, b) => a.start - b.start)) {
    const last = merged.at(-1);
    if (last && last.end >= range.start)
      last.end = Math.max(last.end, range.end);
    else merged.push({ ...range });
  }
  return merged;
}

function free(list: Window[], range: Window) {
  const i = position(list, range.start);
  return (
    (list[i - 1]?.end ?? -Infinity) <= range.start &&
    (list[i]?.start ?? Infinity) >= range.end
  );
}

const eligible = (vehicle: FleetVehicle, demand: Demand) =>
  vehicle.city.toLowerCase() === demand.city.toLowerCase() &&
  vehicle.seats >= demand.minSeats &&
  (!demand.type || vehicle.type === demand.type) &&
  (!demand.transmission || vehicle.transmission === demand.transmission);

export function makePlan(
  fleet: FleetVehicle[],
  requests: Demand[],
  strategy: Strategy,
) {
  const timelines = new Map(fleet.map((v) => [v.id, mergeBusy(v.busy)]));
  const work = requests.map((request) => ({
    request,
    candidates: fleet.filter(
      (v) => eligible(v, request) && free(timelines.get(v.id)!, request),
    ),
  }));
  if (strategy === "most-constrained")
    work.sort(
      (a, b) =>
        b.request.priority - a.request.priority ||
        a.candidates.length - b.candidates.length ||
        a.request.start - b.request.start ||
        a.request.requestId.localeCompare(b.request.requestId),
    );

  const assignments: Choice[] = [];
  const waitlist: Array<{
    requestId: string;
    reason: "no_compatible_window" | "capacity_allocated";
    priority: number;
  }> = [];
  for (const { request, candidates } of work) {
    if (strategy === "most-constrained")
      candidates.sort((a, b) => a.seats - b.seats || a.id.localeCompare(b.id));
    const candidate = candidates.find((v) =>
      free(timelines.get(v.id)!, request),
    );
    if (!candidate) {
      waitlist.push({
        requestId: request.requestId,
        reason: candidates.length
          ? "capacity_allocated"
          : "no_compatible_window",
        priority: request.priority,
      });
      continue;
    }
    const busy = timelines.get(candidate.id)!;
    busy.splice(position(busy, request.start), 0, {
      start: request.start,
      end: request.end,
    });
    assignments.push({
      requestId: request.requestId,
      vehicleId: candidate.id,
      vehicleName: candidate.name,
      pickupDate: new Date(request.start).toISOString(),
      returnDate: new Date(request.end).toISOString(),
    });
  }
  waitlist.sort((a, b) => b.priority - a.priority);
  return { strategy, assignments, waitlist };
}

const input = z
  .object({
    strategy: z
      .enum(["first-fit", "most-constrained"])
      .default("most-constrained"),
    requests: z
      .array(
        z
          .object({
            requestId: z.string().trim().min(1).max(40),
            city: z.string().trim().min(1).max(60),
            minSeats: z.number().int().min(1).max(20),
            pickupDate: z.string().max(35),
            returnDate: z.string().max(35),
            priority: z.number().int().min(0).max(10).default(0),
            type: z
              .enum([
                "car",
                "bike",
                "scooter",
                "suv",
                "sedan",
                "hatchback",
                "luxury",
                "ev",
                "other",
              ])
              .optional(),
            transmission: z.enum(["automatic", "manual"]).optional(),
          })
          .strict(),
      )
      .min(1)
      .max(40),
  })
  .strict();

export async function planFleet(body: unknown, owner: ObjectId) {
  const parsed = input.safeParse(body);
  if (!parsed.success)
    throw new ValidationError("Supply up to 40 valid rental requests");
  const now = new Date();
  const requests = parsed.data.requests.map(
    ({ pickupDate, returnDate, ...request }) => {
      const { start, end } = interval(pickupDate, returnDate, now);
      return { ...request, start: +start, end: +end };
    },
  );
  if (new Set(requests.map((r) => r.requestId)).size !== requests.length)
    throw new ValidationError("Each request ID must be unique");
  const start = Math.min(...requests.map((r) => r.start)),
    end = Math.max(...requests.map((r) => r.end));
  if (end - start > 366 * 86400000)
    throw new ValidationError("Select a smaller planning period");

  const inventory = await vehicles()
    .find(
      {
        owner,
        isAvailable: true,
        listingStatus: "active",
        city: { $in: [...new Set(requests.map((r) => r.city))] },
      },
      { collation: { locale: "en", strength: 2 } },
    )
    .sort({ _id: 1 })
    .limit(101)
    .maxTimeMS(1200)
    .toArray();
  if (inventory.length > 100)
    throw new AppError(
      "Schedule at most 100 vehicles per request",
      "FLEET_PLAN_LIMIT",
      400,
    );
  const conflicts = inventory.length
    ? await bookings()
        .find({
          vehicle: { $in: inventory.map((v) => v._id) },
          startDate: { $lt: new Date(end) },
          endDate: { $gt: new Date(start) },
          ...blocks(now),
        })
        .project<{ vehicle: ObjectId; startDate: Date; endDate: Date }>({
          vehicle: 1,
          startDate: 1,
          endDate: 1,
        })
        .limit(5001)
        .maxTimeMS(1200)
        .toArray()
    : [];
  if (conflicts.length > 5000)
    throw new ValidationError(
      "Select a shorter period with fewer existing bookings",
    );

  const blocked = new Map<string, Window[]>();
  for (const range of conflicts) {
    const key = String(range.vehicle),
      list = blocked.get(key) ?? [];
    list.push({ start: +range.startDate, end: +range.endDate });
    blocked.set(key, list);
  }
  const fleet = inventory.map((v) => ({
    id: String(v._id),
    name: v.name,
    city: v.city,
    seats: v.seats,
    type: v.type ?? "other",
    transmission: v.transmission,
    busy: blocked.get(String(v._id)) ?? [],
  }));
  const tick = performance.now();
  const plan = makePlan(fleet, requests, parsed.data.strategy);
  const planningTimeMs = +(performance.now() - tick).toFixed(3);
  const vehicleNames = new Map(fleet.map((v) => [v.id, v.name]));
  return {
    ...plan,
    planningTimeMs,
    inventoryCount: fleet.length,
    existingBlocks: conflicts.map((r) => ({
      vehicleId: String(r.vehicle),
      vehicleName: vehicleNames.get(String(r.vehicle)),
      startDate: r.startDate,
      endDate: r.endDate,
    })),
  };
}
