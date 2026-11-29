import { z } from "zod";
import { createHash } from "node:crypto";
import {
  AppError,
  ConflictError,
  NotFoundError,
  ValidationError,
} from "../utils/errors.js";
import { ObjectId, id, rows, tx, type Actor } from "./store.js";
import {
  available,
  bookings,
  checkListing,
  hold,
  vehicles,
  type Selection,
} from "./reservations.js";
import { interval, price, type Price } from "./domain.js";
const filters = z
  .object({
    city: z.string().trim().min(1).max(60),
    pickupDate: z.string().max(35),
    returnDate: z.string().max(35),
    minSeats: z.number().int().min(1).max(50).optional(),
    transmission: z.enum(["manual", "automatic"]).optional(),
    budgetRupees: z.number().positive().max(1e8).optional(),
  })
  .strict();
const searchCall = z
  .object({ name: z.literal("searchVehicles"), args: filters.partial() })
  .strict();
export type Planner = (
  message: string,
  signal: AbortSignal,
) => Promise<unknown>;
export const gemini: Planner = async (message, signal) => {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) throw Error("Provider unavailable");
  const model = process.env.GEMINI_MODEL ?? "gemini-2.5-flash";
  const r = await fetch(
    "https://generativelanguage.googleapis.com/v1beta/models/" +
      encodeURIComponent(model) +
      ":generateContent",
    {
      method: "POST",
      signal,
      headers: { "x-goog-api-key": apiKey, "content-type": "application/json" },
      body: JSON.stringify({
        systemInstruction: {
          parts: [
            {
              text: "Extract only explicit trip constraints. Omit missing information. Use ISO dates.",
            },
          ],
        },
        contents: [{ role: "user", parts: [{ text: message }] }],
        tools: [
          {
            functionDeclarations: [
              {
                name: "searchVehicles",
                description: "Search vehicle inventory",
                parameters: {
                  type: "OBJECT",
                  properties: {
                    city: { type: "STRING" },
                    pickupDate: { type: "STRING" },
                    returnDate: { type: "STRING" },
                    minSeats: { type: "INTEGER" },
                    transmission: {
                      type: "STRING",
                      enum: ["manual", "automatic"],
                    },
                    budgetRupees: { type: "NUMBER" },
                  },
                },
              },
            ],
          },
        ],
        toolConfig: {
          functionCallingConfig: {
            mode: "ANY",
            allowedFunctionNames: ["searchVehicles"],
          },
        },
        generationConfig: { temperature: 0, maxOutputTokens: 256 },
      }),
    },
  );
  if (!r.ok) throw Error("Provider unavailable");
  const result = z
    .object({
      candidates: z
        .array(
          z.object({
            content: z.object({
              parts: z
                .array(z.object({ functionCall: searchCall.optional() }))
                .max(4),
            }),
          }),
        )
        .min(1),
    })
    .parse(await r.json());
  const calls = result.candidates[0]!.content.parts.flatMap((p) =>
    p.functionCall ? [p.functionCall] : [],
  );
  if (calls.length !== 1) throw Error("Expected one search call");
  return calls[0];
};
let failures = 0,
  openUntil = 0,
  active = 0;
export const agentCounts = { fallbacks: 0, providerCalls: 0 };
export async function search(
  raw: unknown,
  planner: Planner = gemini,
  cancel?: AbortSignal,
) {
  const input = z
    .object({
      message: z.string().trim().min(1).max(600).optional(),
      filters: filters.partial().optional(),
    })
    .strict()
    .safeParse(raw);
  if (!input.success) throw new ValidationError("Invalid search fields");
  let parsed: z.infer<typeof searchCall> | undefined,
    mode = "form";
  if (input.data.message) {
    mode = "fallback";
    if (Date.now() >= openUntil && active < 4) {
      active++;
      try {
        agentCounts.providerCalls++;
        const timeout = AbortSignal.timeout(2500);
        parsed = searchCall.parse(
          await planner(
            input.data.message,
            cancel ? AbortSignal.any([cancel, timeout]) : timeout,
          ),
        );
        mode = "provider";
        failures = 0;
      } catch {
        if (++failures >= 3) {
          openUntil = Date.now() + 30000;
          failures = 0;
        }
      } finally {
        active--;
      }
    }
    if (mode === "fallback") agentCounts.fallbacks++;
  }
  if (cancel?.aborted)
    throw new AppError("Request cancelled", "CANCELLED", 408);
  const args = { ...parsed?.args, ...input.data.filters },
    missing = (["city", "pickupDate", "returnDate"] as const).filter(
      (k) => !args[k],
    );
  if (missing.length)
    return { stage: "clarify", mode, filters: args, missing, options: [] };
  const f = filters.parse(args),
    { start, end } = interval(f.pickupDate, f.returnDate);
  const candidates = await vehicles()
    .find(
      {
        city: f.city,
        isAvailable: true,
        listingStatus: "active",
        ...(f.minSeats ? { seats: { $gte: f.minSeats } } : {}),
        ...(f.transmission ? { transmission: f.transmission } : {}),
      },
      { collation: { locale: "en", strength: 2 } },
    )
    .sort({ pricePerDay: 1, _id: 1 })
    .limit(40)
    .maxTimeMS(1200)
    .toArray();
  const options = [];
  for (const v of candidates) {
    const quote = price(v, start, end);
    if (f.budgetRupees && quote.total > Math.round(f.budgetRupees * 100))
      continue;
    if (await available(v._id, start, end))
      options.push({
        vehicleId: v._id,
        name: v.name,
        seats: v.seats,
        transmission: v.transmission,
        quote,
      });
    if (options.length === 5) break;
  }
  return { stage: "results", mode, filters: f, options };
}
interface Proposal {
  _id: ObjectId;
  user: ObjectId;
  selection: Selection;
  quote: Price;
  fingerprint: string;
  expiresAt: Date;
  garbageAfter: Date;
  booking?: ObjectId;
}
const proposals = () => rows<Proposal>("agent_proposals");
function customer(a: Actor) {
  if (a.role !== "CUSTOMER")
    throw new AppError("Customer account required", "FORBIDDEN", 403);
}
export async function prepare(raw: unknown, a: Actor) {
  customer(a);
  const result = z
    .object({
      vehicleId: z.string(),
      pickupDate: z.string(),
      returnDate: z.string(),
    })
    .strict()
    .safeParse(raw);
  if (!result.success) throw new ValidationError("Select a vehicle and dates");
  const selection = result.data,
    { start, end } = interval(selection.pickupDate, selection.returnDate),
    v = await vehicles().findOne({ _id: id(selection.vehicleId) });
  if (!v) throw new NotFoundError();
  checkListing(v);
  if (!(await available(v._id, start, end)))
    throw new ConflictError("Vehicle is unavailable");
  const quote = price(v, start, end),
    _id = new ObjectId(),
    expiresAt = new Date(Date.now() + 300000);
  const fingerprint = createHash("sha256")
    .update(
      JSON.stringify([
        "reserve",
        _id,
        a.id,
        v._id,
        start,
        end,
        quote,
        expiresAt,
      ]),
    )
    .digest("hex");
  await proposals().insertOne({
    _id,
    user: a.id,
    selection,
    quote,
    fingerprint,
    expiresAt,
    garbageAfter: new Date(+expiresAt + 86400000),
  });
  return {
    stage: "awaiting_approval",
    proposalId: _id,
    vehicleName: v.name,
    selection,
    quote,
    fingerprint,
    expiresAt,
  };
}
export function approve(proposalId: string, raw: unknown, a: Actor) {
  customer(a);
  const r = z
    .object({ approved: z.literal(true), fingerprint: z.string().length(64) })
    .strict()
    .safeParse(raw);
  if (!r.success)
    throw new ValidationError(
      "Explicit approval of the displayed quote is required",
    );
  return tx(async (s) => {
    const p = await proposals().findOne(
      { _id: id(proposalId), user: a.id },
      { session: s },
    );
    if (!p) throw new NotFoundError("Proposal not found");
    if (p.fingerprint !== r.data.fingerprint)
      throw new ConflictError("Quote fingerprint mismatch");
    if (p.booking)
      return bookings().findOne({ _id: p.booking, user: a.id }, { session: s });
    if (p.expiresAt <= new Date()) throw new ConflictError("Quote expired");
    const b = await hold(s, p.selection, a, { expected: p.quote });
    if (p.expiresAt <= new Date())
      throw new ConflictError("Quote expired during reservation");
    await proposals().updateOne(
      { _id: p._id },
      { $set: { booking: b._id } },
      { session: s },
    );
    return b;
  });
}
