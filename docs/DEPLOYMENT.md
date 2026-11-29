# Local development and deployment

## Run the stack

Use Docker with the Compose v2 plugin. On Windows use Docker Desktop with WSL integration and run these commands from an Ubuntu terminal. The development replica set and both API instances share a private Compose network.

```sh
cp .env.example .env
# Edit .env and set JWT_SECRET to the output of the next command.
openssl rand -hex 32
docker compose up --build --wait
curl --fail http://127.0.0.1:8080/health
for i in 1 2 3 4; do
  curl -sD - -o /dev/null http://127.0.0.1:8080/api | grep -i x-rentx-instance
done
docker compose run --rm api1 node scripts/seedDemo.js
```

Open [RentX locally](http://127.0.0.1:8080). `seedDemo.js` prints demo credentials and inserts local inventory without dropping data. Use Bangalore as the city in the fleet listing or booking assistant if vehicles have been seeded. The demo seed accepts only the local database hosts and database names listed in its guard. The normal public registration creates customer or fleet-owner accounts.

Configure optional Gemini credentials in the root `.env` for language interpretation. The trip form can search without Gemini. Sandbox checkout reads `RAZORPAY_KEY_ID` and `RAZORPAY_KEY_SECRET` server-side. Use keys beginning with `rzp_test_`. Set a separate `RAZORPAY_WEBHOOK_SECRET` before configuring a test gateway webhook. The isolated browser and payment experiments use injected fixtures and require no keys or network calls to the gateway.

```sh
docker compose logs -f api1 api2 worker
docker compose down
```

`down` leaves named volumes on disk. `bash scripts/compose-smoke.sh` builds the stack, waits for readiness, reaches both APIs through Nginx and checks that the worker is running.

## Native development

Use Node.js 24, MongoDB 7 on a replica set and Redis 7. Start the database and Redis before the API. Use `backend/.env.example` for host variables and set `MONGO_URI`, `REDIS_URL`, `QUEUE_REDIS_URL` and `JWT_SECRET`. Run `npm ci` in each package directory.

| Terminal | Command |
| --- | --- |
| Backend API | `cd backend && npm run dev` |
| Worker | `cd backend && npm run worker` after the backend build |
| Frontend | `cd frontend && npm run dev` |

Vite proxies `/api` to localhost:5000. Production Compose serves the assets and API under one origin. Publish to an external network only with TLS, restricted database and Redis access, secrets management and a separate backup plan. Compose leaves Mongo, Redis and both API ports unpublished. Historical deployment links are on the [project README](../README.md).


For hosted split deployment, Vercel can serve the browser build with an API rewrite. The API and the independent worker require a shared MongoDB replica set and Redis. Render supports a background worker service. Its free web services and data stores have platform limitations and do not establish continuous processing for the worker. Run the [browser and reconnect checks](TESTING.md) on the intended hosting path when authorized. [Render worker documentation](https://render.com/docs/background-workers) · [Free service limits](https://render.com/docs/free)
