import { AsyncLocalStorage } from "node:async_hooks";
import { randomBytes } from "node:crypto";
export type Trace = { traceId: string; spanId: string };
const storage = new AsyncLocalStorage<Trace>();
export const currentTrace = () => storage.getStore();
export function parentTrace(value: unknown): Trace | undefined {
  const m =
    typeof value === "string" &&
    /^00-([0-9a-f]{32})-([0-9a-f]{16})-[0-9a-f]{2}$/.exec(value);
  if (m && !/^0+$/.test(m[1]!) && !/^0+$/.test(m[2]!))
    return { traceId: m[1]!, spanId: m[2]! };
}
export function span<T>(
  name: string,
  parent: Trace | undefined,
  run: () => Promise<T>,
): Promise<T> {
  const ctx = {
    traceId: parent?.traceId ?? randomBytes(16).toString("hex"),
    spanId: randomBytes(8).toString("hex"),
  };
  return storage.run(ctx, async () => {
    const start = performance.now();
    try {
      return await run();
    } finally {
      if (process.env.TRACE_LOG === "true")
        console.info(
          JSON.stringify({
            event: "span",
            name,
            ...ctx,
            parentSpanId: parent?.spanId,
            durationMs: performance.now() - start,
            instance: process.env.INSTANCE_ID ?? "local",
          }),
        );
    }
  });
}
