# Angelia

A webhook delivery service. Your app posts an event once, and Angelia sends it to every endpoint that asked for it, retries what fails, and keeps a record of every attempt.

Angelia was the Greek spirit of messages, a daughter of Hermes.

![The start page, with five Greek stamps of 1861 that stand for the five states of a delivery](docs/start.webp)

## What works so far

Angelia is built in milestones. The first one is done.

- [x] Workspaces with an API key, and endpoints that can be added, changed, paused and deleted
- [ ] Posting events, with idempotency and a transactional outbox
- [ ] Sending them, signed, with timeouts and a log of each attempt
- [ ] Retries with backoff, a dead-letter state, and a circuit breaker per endpoint
- [ ] Searching events, the timeline of attempts, and replay
- [ ] Protection against SSRF, secret rotation, rate limits
- [ ] Load and failure tests, a small library to verify signatures, deployment

**Do not put it on the public internet yet.** Anyone who reaches it can create a workspace, and nothing limits how fast.

## Run it

You need Node 24, pnpm (`corepack enable`) and Docker.

```sh
cp .env.example .env
docker compose up -d
pnpm install
pnpm dev
```

Open <http://localhost:5174>. The API listens on port 3002.

| Command | What it does |
| --- | --- |
| `pnpm dev` | API, worker and dashboard |
| `pnpm receiver` | An endpoint to test with, on port 4000. `/ok` succeeds, `/fail/503` fails, `/slow/20` answers after 20 seconds, `/hang` never does |
| `pnpm test` | Tests against the real Postgres (needs `docker compose up -d`) |
| `pnpm load` | A [k6](https://k6.io) load scenario, run through Docker, while `pnpm dev` is running |
| `pnpm lint`, `pnpm typecheck` | Static checks |

## The API

Every request except the first needs the key: `Authorization: Bearer ang_…`. Errors come as `{ "error": "what is wrong" }`.

| Request | |
| --- | --- |
| `POST /v1/tenants` | Creates a workspace from a `name`. The answer holds the API key, which is never shown again |
| `GET /v1/tenant` | The workspace the key belongs to |
| `GET /v1/endpoints` | All endpoints |
| `POST /v1/endpoints` | Adds one: `url`, and if you like `eventTypes` (none means all) and `enabled` |
| `GET`, `PATCH`, `DELETE /v1/endpoints/:id` | Reads, changes or deletes one |
| `GET /v1/endpoints/:id/secret` | The secret its requests will be signed with |

An endpoint must use `https://`. With `ALLOW_LOCAL_ENDPOINTS=true`, which is meant for development, `http://` works too, so that `pnpm receiver` can be one.

## How it fits together

```
apps/api         Fastify. Accepts requests, and runs the migrations when it starts
apps/worker      BullMQ. Will send the deliveries, and only waits for now
apps/dashboard   React and Vite. The start page and the endpoints screen
packages/db      Connection and numbered SQL migrations, shared by the API and the worker
receiver         The endpoint to test with
```

Postgres is the source of truth. Redis only schedules, so losing it must not lose an event.

Why things are the way they are is in [docs/decisions.md](docs/decisions.md).

## Credits

The stamps and the letter are [CC0 and public domain](apps/dashboard/public/stamps/CREDITS.txt), from Wikimedia Commons. The strip of stamps moves with [smooothy](https://github.com/vallafederico/smooothy). Some components come from [Annnimate and React Bits](apps/dashboard/src/vendor/README.md). The typefaces are Commissioner and Red Hat Mono, both under the Open Font License.
