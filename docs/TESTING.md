# Testing

Run on Linux or WSL with Node.js 24. Jest provisions a real MongoDB replica set using `mongodb-memory-server`. Supply an existing MongoDB binary through `MONGOMS_SYSTEM_BINARY` when binaries cannot be downloaded, or set `MONGOMS_VERSION=7.0.24` to match the evidence. Tests generate isolated accounts and do not contact a payment provider.

```sh
npm --prefix backend ci
npm --prefix frontend ci
npm --prefix backend run typecheck
npm --prefix backend run format:check
npm --prefix backend run contract:check
MONGOMS_VERSION=7.0.24 npm --prefix backend test
npm --prefix frontend run lint
npm --prefix frontend run build
npm --prefix backend audit --omit=dev --audit-level=high
npm --prefix frontend audit --omit=dev --audit-level=high
```

For the distributed experiment install Redis and Nginx locally. The runner starts its own loopback processes and chooses temporary ports. `REDIS_BIN` and `NGINX_BIN` can override executable paths. It uses fresh databases throughout. Browser evidence also uses a locally installed Chromium or Chrome binary.

```sh
npm --prefix backend run build
npm --prefix frontend run build
BROWSER_BIN="$(command -v chromium)" EVIDENCE_DIR="$(pwd)/rentx-lab" npm --prefix backend run experiment
```

Set `KEEP_LAB=1` to retain the temporary process logs. The lab kills its own workers, restarts its own Redis and modifies its own index and failpoints. It does not need a deployed environment.

For coverage of the compiled TypeScript engine in the Jest runner:

```sh
cd backend
MONGOMS_VERSION=7.0.24 npm test -- --coverage --coverageProvider=v8 '--collectCoverageFrom=src/compiled/*.js'
```

The Jest suite tests the HTTP contract and transactional components. The lab covers live Redis, a real Nginx proxy, BullMQ and process-failure cases as well as the browser. Coverage collected from Jest does not include those separate processes. Use the detailed [measurements](BENCHMARKS.md) before citing a number.
