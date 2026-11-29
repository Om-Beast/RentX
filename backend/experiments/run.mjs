import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { availableParallelism, cpus, release, totalmem } from "node:os";
import { resolve } from "node:path";
import { mkdir, writeFile } from "node:fs/promises";
import { lab, resources, root } from "./lab.mjs";
import {
  crashes,
  paymentChecks,
  assistantChecks,
  rateCheck,
  races,
  expect,
  dates,
} from "./checks.mjs";
import { blocks } from "../src/compiled/domain.js";
import { bookings, vehicles } from "../src/compiled/reservations.js";
import { indexes } from "../src/compiled/indexes.js";
import { schedulingCheck } from "./scheduling.mjs";
import { streamCheck } from "./streams.mjs";
import { ObjectId } from "../src/compiled/store.js";
const git = (...args) =>
  execFileSync("git", args, { cwd: root }).toString().trim();
const h = await lab(),
  output =
    process.env.EVIDENCE_DIR || resolve(root, "backend/experiments/results"),
  samples = {};
const report = {
  timestamp: new Date().toISOString(),
  environment: {
    commit: git("rev-parse", "HEAD"),
    tree: git("rev-parse", "HEAD^{tree}"),
    dirty: !!git("status", "--porcelain"),
    node: process.version,
    kernel: release(),
    cpus: availableParallelism(),
    cpu: cpus()[0]?.model,
    hostMemoryMiB: Math.round(totalmem() / 1048576),
    apiProcesses: 2,
    replicaMembers: 1,
    mongo: "7.0.24",
    redis: (await h.client.info("server")).match(
      /redis_version:([^\r\n]+)/,
    )?.[1],
  },
};
function metrics(name, list, elapsed, expected) {
  const times = list.map((r) => r.ms).sort((a, b) => a - b),
    pct = (q) => +times[Math.ceil(q * times.length) - 1].toFixed(3),
    statuses = {},
    instances = {};
  samples[name] = list.map((r) => [
    r.status,
    +r.ms.toFixed(3),
    r.instance,
    r.cache,
  ]);
  for (const r of list) {
    statuses[r.status] = (statuses[r.status] ?? 0) + 1;
    instances[r.instance] = (instances[r.instance] ?? 0) + 1;
  }
  const errors = list.filter((r) => !expected.includes(r.status)).length;
  return {
    requests: list.length,
    statuses,
    instances,
    seconds: +(elapsed / 1000).toFixed(4),
    rps: +((1000 * list.length) / elapsed).toFixed(2),
    p50Ms: pct(0.5),
    p95Ms: pct(0.95),
    p99Ms: pct(0.99),
    unexpectedErrors: errors,
    unexpectedErrorRate: errors / list.length,
  };
}
const save = (key, data) => {
  report[key] = data;
  console.log(key, JSON.stringify(data));
};
try {
  const owner = await h.user("FLEET_OWNER"),
    users = await Promise.all(Array.from({ length: 100 }, () => h.user()));
  save("workerCrash", await crashes(h, await h.vehicle(owner), users[0]));
  const target = await h.vehicle(owner),
    body = { vehicleId: target._id, ...dates() },
    before = await resources(h.pids()),
    start = performance.now();
  const burst = await Promise.all(
      users.map((actor) =>
        h.http("/api/bookings", { method: "POST", actor, body }),
      ),
    ),
    elapsed = performance.now() - start,
    after = await resources(h.pids()),
    m = metrics("contention", burst, elapsed, [201, 409]);
  assert.deepEqual(m.statuses, { 201: 1, 409: 99 });
  assert.deepEqual(Object.keys(m.instances).sort(), ["api1", "api2"]);
  assert.ok(
    burst
      .filter((r) => r.status === 409)
      .every((r) => r.json.error.code === "BOOKING_DATE_CONFLICT"),
  );
  const active = await bookings().countDocuments({
    vehicle: target._id,
    ...blocks(new Date()),
  });
  assert.equal(active, 1);
  save("contention", {
    ...m,
    blockingRows: active,
    processCpuSeconds: +(after.cpuSeconds - before.cpuSeconds).toFixed(3),
    rssStartKiB: before.rssKiB,
    rssEndKiB: after.rssKiB,
    resourceScope: "two APIs, mongod, Redis, Nginx master",
  });
  save(
    "payments",
    await paymentChecks(h, await h.vehicle(owner), users[1], users[2], owner),
  );
  save(
    "assistant",
    await assistantChecks(
      h,
      await h.vehicle(owner, "AssistantCity"),
      users[3],
      users[4],
      owner,
    ),
  );
  save("limits", await rateCheck(h, await h.vehicle(owner), await h.user()));
  save("races", await races(h, await h.vehicle(owner), users[5], owner));
  const outage = await h.vehicle(owner);
  await h.stopRedis();
  const outageStart = performance.now();
  const off = await Promise.all(
    users.slice(10, 30).map((actor) =>
      h.http("/api/bookings", {
        method: "POST",
        actor,
        body: { vehicleId: outage._id, ...dates() },
      }),
    ),
  );
  const outageMetrics = metrics(
    "redisOutage",
    off,
    performance.now() - outageStart,
    [201, 409],
  );
  assert.equal(off.filter((r) => r.status === 201).length, 1);
  assert.equal(off.filter((r) => r.status === 409).length, 19);
  assert.equal(
    await bookings().countDocuments({
      vehicle: outage._id,
      ...blocks(new Date()),
    }),
    1,
  );
  const sensitive = await h.http("/api/auth/login", {
    method: "POST",
    body: { email: "test@example.invalid", password: "fixture" },
  });
  expect(sensitive, 503);
  save("redisOutage", {
    ...outageMetrics,
    holds: 1,
    conflicts: 19,
    blockingRows: 1,
    authStatus: sensitive.status,
  });
  await h.startRedis();
  const template = await h.vehicle(owner, "CatalogCity");
  await vehicles().insertMany(
    Array.from({ length: 1200 }, (_, i) => ({
      ...template,
      _id: new ObjectId(),
      city: i % 15 === 0 ? "QueryCity" : "CatalogCity",
      pricePerDay: 1000 + i,
    })),
  );
  const query = () =>
    vehicles()
      .find(
        { city: "QueryCity", listingStatus: "active", isAvailable: true },
        { collation: { locale: "en", strength: 2 } },
      )
      .sort({ pricePerDay: 1, _id: 1 })
      .limit(5);
  await vehicles().dropIndex("agent_city_price");
  const pre = await query().explain("executionStats"),
    ids = (await query().toArray()).map((v) => String(v._id));
  await indexes();
  const post = await query().explain("executionStats");
  assert.deepEqual(
    ids,
    (await query().toArray()).map((v) => String(v._id)),
  );
  const stats = (p) => ({
    docs: p.executionStats.totalDocsExamined,
    keys: p.executionStats.totalKeysExamined,
    returned: p.executionStats.nReturned,
    ms: p.executionStats.executionTimeMillis,
    winningPlan: p.queryPlanner.winningPlan,
  });
  assert.ok(stats(post).docs < stats(pre).docs);
  save("queryPlan", {
    vehicles: await vehicles().countDocuments(),
    before: stats(pre),
    after: stats(post),
  });
  async function reads(name) {
    for (let i = 0; i < 20; i++) expect(await h.http("/api/vehicles"), 200);
    const beforeRead = await resources(h.pids());
    const t = performance.now(),
      list = [];
    for (let i = 0; i < 25; i++)
      list.push(
        ...(await Promise.all(
          Array.from({ length: 8 }, () => h.http("/api/vehicles")),
        )),
      );
    const m = metrics(name, list, performance.now() - t, [200]);
    const afterRead = await resources(h.pids());
    assert.equal(m.unexpectedErrors, 0);
    return {
      ...m,
      hits: list.filter((r) => r.cache === "hit").length,
      processCpuSeconds: +(
        afterRead.cpuSeconds - beforeRead.cpuSeconds
      ).toFixed(3),
      rssStartKiB: beforeRead.rssKiB,
      rssEndKiB: afterRead.rssKiB,
    };
  }
  const uncached = await reads("uncached");
  await h.apiPair(true);
  const cached = await reads("cached");
  assert.equal(cached.hits, 200);
  expect(
    await h.http("/api/vehicles/" + template._id, {
      method: "PATCH",
      actor: owner,
      body: { name: "Edited fixture" },
    }),
    200,
  );
  const coldFill = await Promise.all(
    Array.from({ length: 8 }, () => h.http("/api/vehicles")),
  );
  coldFill.forEach((r) => expect(r, 200));
  const cacheOutcomes = {};
  for (const r of coldFill)
    cacheOutcomes[r.cache] = (cacheOutcomes[r.cache] ?? 0) + 1;
  assert.equal(cacheOutcomes.miss, 1);
  save("catalog", {
    uncached,
    cached,
    invalidated: true,
    coldFill: cacheOutcomes,
  });
  save("scheduling", await schedulingCheck(h, owner));
  save("streams", await streamCheck(h, owner, users[8], users[9]));
  await mkdir(output, { recursive: true });
  if (process.env.BROWSER_BIN) {
    const { browserCheck } = await import("./browser.mjs");
    save("browser", await browserCheck(h, owner, output));
  }
  await writeFile(
    resolve(output, "observations.json"),
    JSON.stringify(report, null, 2) + "\n",
  );
  await writeFile(
    resolve(output, "http-samples.json"),
    JSON.stringify({
      columns: ["status", "ms", "instance", "cache"],
      ...samples,
    }) + "\n",
  );
} finally {
  await h.close();
}
