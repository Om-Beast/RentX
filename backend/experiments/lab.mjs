import { fork, spawn, execFileSync } from "node:child_process";
import { mkdtemp, mkdir, rm, writeFile, readFile } from "node:fs/promises";
import { openSync, closeSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { tmpdir } from "node:os";
import { once } from "node:events";
import { createServer } from "node:net";
import { randomBytes } from "node:crypto";
import { setTimeout as wait } from "node:timers/promises";
import mongoose from "mongoose";
import jwt from "jsonwebtoken";
import { Redis } from "ioredis";
import { MongoMemoryReplSet } from "mongodb-memory-server";
import { rows, ObjectId } from "../src/compiled/store.js";
import { indexes } from "../src/compiled/indexes.js";
export const root = fileURLToPath(new URL("../../", import.meta.url));
export async function until(fn, label, ms = 20000) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if (await fn()) return;
    await wait(60);
  }
  throw Error("Timed out waiting for " + label);
}
async function port() {
  const s = createServer();
  s.listen(0, "127.0.0.1");
  await once(s, "listening");
  const p = s.address().port;
  await new Promise((ok) => s.close(ok));
  return p;
}
export async function stop(p, signal = "SIGTERM") {
  if (!p || p.exitCode !== null || p.signalCode !== null) return;
  const done = once(p, "exit");
  p.kill(signal);
  const timer = setTimeout(() => p.kill("SIGKILL"), 6500);
  try {
    await done;
  } finally {
    clearTimeout(timer);
  }
}
export function milestone(p, label) {
  return new Promise((ok, fail) => {
    const timer = setTimeout(() => end(Error("Missing " + label)), 25000);
    function end(e) {
      clearTimeout(timer);
      p.off("message", msg);
      p.off("exit", exit);
      e ? fail(e) : ok();
    }
    function msg(value) {
      if (value === label) end();
    }
    function exit(n) {
      end(Error("Child exited " + n + " before " + label));
    }
    p.on("message", msg);
    p.once("exit", exit);
  });
}
export async function lab() {
  const dir = await mkdtemp(join(tmpdir(), "rentx-")),
    logs = openSync(join(dir, "process.log"), "a");
  const rs = await MongoMemoryReplSet.create({
    binary: { version: "7.0.24" },
    instanceOpts: [
      {
        args: [
          "--nounixsocket",
          "--wiredTigerCacheSizeGB",
          "0.25",
          "--setParameter",
          "enableTestCommands=1",
        ],
      },
    ],
    replSet: { count: 1, storageEngine: "wiredTiger" },
  });
  const redisPort = await port(),
    proxyPort = await port(),
    ports = [await port(), await port()],
    base = "http://127.0.0.1:" + proxyPort;
  const url = "redis://127.0.0.1:" + redisPort,
    env = {
      ...process.env,
      MONGO_URI: rs.getUri("rentx_lab"),
      REDIS_URL: url,
      QUEUE_REDIS_URL: url,
      NODE_ENV: "production",
      FRONTEND_URL: base,
      TRUST_PROXY_HOPS: "1",
      TRACE_LOG: "true",
      PUBLIC_RATE_MAX: "100000",
      JWT_SECRET: randomBytes(32).toString("hex"),
      RAZORPAY_WEBHOOK_SECRET: randomBytes(32).toString("hex"),
      RAZORPAY_KEY_SECRET: randomBytes(32).toString("hex"),
      RAZORPAY_KEY_ID: "rzp_test_fixture",
    };
  const all = new Set(),
    apis = [];
  let redisProcess, proxy;
  const client = new Redis(url, {
    lazyConnect: true,
    enableOfflineQueue: false,
    retryStrategy: (n) => Math.min(500, n * 100),
  });
  client.on("error", () => {});
  const remember = (p) => {
    all.add(p);
    p.on("error", (e) => console.error(e.message));
    return p;
  };
  function launch(mode, extra = {}) {
    return remember(
      fork(
        resolve(
          root,
          mode === "worker"
            ? "backend/src/worker.js"
            : "backend/experiments/process.mjs",
        ),
        mode === "worker" ? [] : [mode],
        { env: { ...env, ...extra }, stdio: ["ignore", logs, logs, "ipc"] },
      ),
    );
  }
  async function startRedis() {
    redisProcess = remember(
      spawn(
        process.env.REDIS_BIN || "redis-server",
        [
          "--bind",
          "127.0.0.1",
          "--port",
          String(redisPort),
          "--dir",
          dir,
          "--appendonly",
          "yes",
          "--save",
          "",
          "--maxmemory-policy",
          "noeviction",
        ],
        { stdio: ["ignore", logs, logs] },
      ),
    );
    if (client.status === "wait") void client.connect().catch(() => {});
    await until(async () => {
      try {
        return (await client.ping()) === "PONG";
      } catch {
        return false;
      }
    }, "Redis");
  }
  async function apiPair(cache) {
    await Promise.all(apis.splice(0).map((p) => stop(p)));
    await Promise.all(
      ports.map(async (p, i) => {
        const c = launch("api", {
          INSTANCE_ID: "api" + (i + 1),
          PORT: String(p),
          CACHE_ENABLED: String(cache),
        });
        apis.push(c);
        await milestone(c, "ready");
      }),
    );
    await until(async () => {
      try {
        return (await fetch(base + "/health")).ok;
      } catch {
        return false;
      }
    }, "Nginx proxy");
  }
  async function close() {
    client.disconnect();
    await Promise.all([...all].map((p) => stop(p)));
    await mongoose.disconnect();
    await rs.stop();
    closeSync(logs);
    if (process.env.KEEP_LAB) console.log("Local logs", dir);
    else await rm(dir, { recursive: true, force: true });
  }
  try {
    await mongoose.connect(env.MONGO_URI);
    await indexes();
    await startRedis();
    for (const name of [
      "logs",
      "client_body_temp",
      "proxy_temp",
      "fastcgi_temp",
      "uwsgi_temp",
      "scgi_temp",
    ])
      await mkdir(join(dir, name), { recursive: true });
    await writeFile(
      join(dir, "nginx.conf"),
      `worker_processes 1; pid "${dir}/nginx.pid"; error_log "${dir}/nginx.log"; events {worker_connections 1024;}
 http { access_log off; types { text/html html; application/javascript js; text/css css; image/png png; image/svg+xml svg; }
 upstream rentx_api {server 127.0.0.1:${ports[0]};server 127.0.0.1:${ports[1]};}
 server {listen 127.0.0.1:${proxyPort};root "${resolve(root, "frontend/dist")}";location / {try_files $uri /index.html;}
 location /api/ {proxy_pass http://rentx_api;proxy_http_version 1.1;proxy_set_header X-Forwarded-For $remote_addr;proxy_buffering off;}
 location = /health {proxy_pass http://rentx_api;} } }`,
    );
    proxy = remember(
      spawn(
        process.env.NGINX_BIN || "nginx",
        ["-p", dir, "-c", join(dir, "nginx.conf"), "-g", "daemon off;"],
        { stdio: ["ignore", logs, logs] },
      ),
    );
    await apiPair(false);
  } catch (e) {
    await close();
    throw e;
  }
  async function user(role = "CUSTOMER") {
    const _id = new ObjectId(),
      u = {
        _id,
        name: "Lab user",
        email: _id + "@example.invalid",
        role,
        trustScore: 500,
      };
    await rows("users").insertOne(u);
    return {
      ...u,
      token: jwt.sign({ userId: _id }, env.JWT_SECRET, { expiresIn: "1h" }),
    };
  }
  async function vehicle(owner, city = "Bangalore") {
    const v = {
      _id: new ObjectId(),
      owner: owner._id,
      city,
      name: "Innova Crysta",
      brand: "Toyota",
      model: "Crysta",
      year: 2024,
      type: "suv",
      seats: 7,
      transmission: "automatic",
      pricePerDay: 1700,
      securityDeposit: 1000,
      listingStatus: "active",
      isAvailable: true,
      images: [],
      location: city,
      description: "Vehicle for the isolated reservation experiment.",
      createdAt: new Date(),
    };
    await rows("vehicles").insertOne(v);
    return v;
  }
  async function http(
    path,
    { actor, method = "GET", body, raw, headers = {} } = {},
  ) {
    const start = performance.now();
    const r = await fetch(base + path, {
      method,
      headers: {
        ...(actor ? { authorization: "Bearer " + actor.token } : {}),
        ...(body || raw ? { "content-type": "application/json" } : {}),
        ...headers,
      },
      body: raw ?? (body ? JSON.stringify(body) : undefined),
      signal: AbortSignal.timeout(20000),
    });
    const text = await r.text();
    let json;
    try {
      json = JSON.parse(text);
    } catch {
      json = {};
    }
    return {
      status: r.status,
      json,
      ms: performance.now() - start,
      instance: r.headers.get("x-rentx-instance"),
      cache: r.headers.get("x-cache"),
    };
  }
  return {
    user,
    vehicle,
    http,
    env,
    base,
    client,
    dir,
    launch,
    close,
    apiPair,
    startRedis,
    stopRedis: () => stop(redisProcess),
    pids: () => [
      ...apis.map((p) => p.pid),
      rs.servers[0].instanceInfo.instance.mongodProcess.pid,
      redisProcess.pid,
      proxy.pid,
    ],
  };
}
export async function resources(pids) {
  const hz = +execFileSync("getconf", ["CLK_TCK"]).toString();
  let rssKiB = 0,
    cpuSeconds = 0;
  for (const p of pids) {
    const [stat, status] = await Promise.all([
      readFile("/proc/" + p + "/stat", "utf8"),
      readFile("/proc/" + p + "/status", "utf8"),
    ]);
    const a = stat.slice(stat.lastIndexOf(")") + 2).split(" ");
    cpuSeconds += (+a[11] + +a[12]) / hz;
    rssKiB += Number(/VmRSS:\s+(\d+)/.exec(status)?.[1] ?? 0);
  }
  return { cpuSeconds, rssKiB };
}
