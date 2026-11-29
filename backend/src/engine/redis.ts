import { Redis } from "ioredis";
import { randomUUID } from "node:crypto";
import { setTimeout as wait } from "node:timers/promises";
import { rows } from "./store.js";
import { AppError } from "../utils/errors.js";
let shared: Redis | undefined;
export function redis() {
  if (!process.env.REDIS_URL) return undefined;
  if (!shared) {
    shared = new Redis(process.env.REDIS_URL, {
      enableOfflineQueue: false,
      commandTimeout: 350,
      connectTimeout: 500,
      maxRetriesPerRequest: 1,
      retryStrategy: (n) => Math.min(n * 100, 2000),
    });
    shared.on("error", () => {});
  }
  return shared;
}
export function closeRedis() {
  shared?.disconnect();
  shared = undefined;
}
const increment =
  "local n=redis.call('INCR',KEYS[1]);if n==1 then redis.call('PEXPIRE',KEYS[1],ARGV[1]) end;return n";
export async function rate(
  scope: string,
  actor: string,
  windowMs: number,
  max: number,
  policy: "public" | "booking" | "sensitive",
) {
  const window = Math.floor(Date.now() / windowMs),
    id = ["rentx", "rl", scope, window, actor].join(":"),
    until = (window + 1) * windowMs;
  try {
    const r = redis();
    if (r?.status !== "ready") throw Error("Offline");
    return (
      Number(await r.eval(increment, 1, id, Math.max(1, until - Date.now()))) <=
      max
    );
  } catch {
    if (policy === "public") return true;
    if (policy === "sensitive")
      throw new AppError(
        "Rate protection is unavailable",
        "RATE_STORE_UNAVAILABLE",
        503,
      );
    const c = await rows<{ _id: string; n: number; expiresAt: Date }>(
      "rate_windows",
    ).findOneAndUpdate(
      { _id: id },
      { $inc: { n: 1 }, $setOnInsert: { expiresAt: new Date(until) } },
      { upsert: true, returnDocument: "after" },
    );
    return !!c && c.n <= max;
  }
}
const version = "rentx:catalog:generation";
let readers = 0;
export const counts = { hits: 0, misses: 0, bypass: 0 };
async function bounded<T>(load: () => Promise<T>) {
  if (readers >= 32) throw new AppError("Inventory busy", "CATALOG_BUSY", 503);
  readers++;
  try {
    return await load();
  } finally {
    readers--;
  }
}
export async function invalidate() {
  const r = redis();
  if (r?.status === "ready")
    try {
      await r.incr(version);
    } catch {
      /* Old generations expire in 20 seconds. */
    }
}
export async function catalog<T>(cacheable: boolean, load: () => Promise<T>) {
  const r = redis(),
    bypass = async () => {
      counts.bypass++;
      return { value: await bounded(load), cache: "bypass" };
    };
  if (
    !cacheable ||
    process.env.CACHE_ENABLED === "false" ||
    r?.status !== "ready"
  )
    return bypass();
  let cacheKey: string, lock: string;
  const token = randomUUID();
  try {
    cacheKey = "rentx:catalog:default:" + ((await r.get(version)) ?? "0");
    lock = cacheKey + ":lock";
    const read = async () => {
      const value = await r.get(cacheKey);
      if (value !== null) {
        counts.hits++;
        return { value: JSON.parse(value) as T, cache: "hit" };
      }
    };
    const hit = await read();
    if (hit) return hit;
    if (!(await r.set(lock, token, "PX", 1500, "NX"))) {
      for (const ms of [10, 25, 50]) {
        await wait(ms);
        const ready = await read();
        if (ready) return ready;
      }
      return bypass();
    }
  } catch {
    return bypass();
  }
  counts.misses++;
  try {
    const value = await bounded(load);
    try {
      await r.eval(
        "if redis.call('GET',KEYS[2])==ARGV[1] then redis.call('SET',KEYS[1],ARGV[2],'EX',20) end",
        2,
        cacheKey,
        lock,
        token,
        JSON.stringify(value),
      );
    } catch {
      /* Read still succeeded. */
    }
    return { value, cache: "miss" };
  } finally {
    try {
      await r.eval(
        "if redis.call('GET',KEYS[1])==ARGV[1] then redis.call('DEL',KEYS[1]) end",
        1,
        lock,
        token,
      );
    } catch {
      /* Lease expires. */
    }
  }
}
