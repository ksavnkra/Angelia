# Angelia

A webhook delivery service. Your app posts an event once, and Angelia sends it to every endpoint that asked for it, retries what fails, and keeps a record of every attempt.

Angelia was the Greek spirit of messages, a daughter of Hermes.

![The start page: one event on its way to three receivers, over an engraving of Paris under siege. One has it, one turned it away and gets it again, and to the third it is still flying](docs/start.webp)

## What works so far

Angelia is built in milestones. The first four are done.

- [x] Workspaces with an API key, and endpoints that can be added, changed, paused and deleted
- [x] Posting events, with idempotency and a transactional outbox
- [x] Sending them, signed, with timeouts and a log of each attempt
- [x] Retries with backoff, a dead-letter state, and a circuit breaker per endpoint
- [ ] Searching events, the timeline of attempts, and replay
- [ ] Protection against SSRF, secret rotation, rate limits
- [ ] Load and failure tests, a small library to verify signatures, deployment

**Do not put it on the public internet yet.** Anyone who reaches it can create a workspace, nothing limits how fast, and an endpoint can be an address inside your own network.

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
| `pnpm test` | Tests against the real Postgres and Redis (needs `docker compose up -d`), in a database of their own |
| `pnpm load` | A [k6](https://k6.io) load scenario that posts events, run through Docker, while `pnpm dev` is running |
| `pnpm lint`, `pnpm typecheck` | Static checks |

## The API

Every request except the first needs the key: `Authorization: Bearer ang_…`. Errors come as `{ "error": "what is wrong" }`.

| Request | |
| --- | --- |
| `POST /v1/tenants` | Creates a workspace from a `name`. The answer holds the API key, which is never shown again |
| `GET /v1/tenant` | The workspace the key belongs to |
| `GET /v1/endpoints` | All endpoints. `failing` tells that one has failed ten times in a row and is tried once a minute |
| `POST /v1/endpoints` | Adds one: `url`, and if you like `eventTypes` (none means all) and `enabled` |
| `GET`, `PATCH`, `DELETE /v1/endpoints/:id` | Reads, changes or deletes one |
| `GET /v1/endpoints/:id/secret` | The secret its requests are signed with |
| `POST /v1/events` | Accepts an event: a `type` and a `payload`, which is a JSON object. Up to 64 KiB |

An endpoint must use `https://`. With `ALLOW_LOCAL_ENDPOINTS=true`, which is meant for development, `http://` works too, so that `pnpm receiver` can be one.

### Posting an event

```sh
curl http://localhost:3002/v1/events \
  -H "Authorization: Bearer $ANGELIA_KEY" \
  -H "Idempotency-Key: order-1042" \
  -H "Content-Type: application/json" \
  -d '{ "type": "order.paid", "payload": { "order": 1042 } }'
```

The answer is `202` with the event's `id` and the number of `deliveries`, one for each endpoint that is receiving and asked for this type. By then all of it is in Postgres.

Send an `Idempotency-Key` (up to 255 characters) so that you can repeat the request when no answer came. The repeat gets the first event back, with the header `Idempotent-Replayed: true`. The same key with a different type or payload gets `422`. Keys do not expire.

### Receiving one

Each endpoint gets a `POST` with this body. The payload is the text that was posted, down to the spaces.

```
{"id":"019e…","type":"order.paid","createdAt":"2026-12-30T06:00:16.804Z","payload":{ "order": 1042 }}
```

Answer with any 2xx within 15 seconds, and do slow work afterwards. Everything else is a failure, redirects too.

A delivery that fails is tried again, up to 10 times. The first wait is at most 10 seconds, and the limit triples after every failure, up to 18 hours. The actual wait is random, anywhere below the limit. After the tenth failure, or after three days, the delivery is `dead`.

After ten failures in a row, an endpoint is marked `failing`. It then gets one delivery a minute, and the others wait without losing an attempt. The first success, or a change to the endpoint, brings everything back.

Delivery is **at least once**, so a receiver can get the same event twice. The `id` stays the same. Store it, and skip what you have seen.

Anyone can post to your address, so check the signature. `Angelia-Signature: t=1798610416,v1=5f2c…` holds the time in seconds, and the HMAC-SHA256 of that time, a dot and the body, with the endpoint's secret as the key. In Node:

```js
import { createHmac, timingSafeEqual } from "node:crypto";

// rawBody is the body as it arrived. Parsed and written again, it can differ.
function isFromAngelia(header = "", rawBody, secret) {
  const time = /^t=(\d+),/.exec(header)?.[1];
  // Older than five minutes: maybe someone is sending a recorded request again.
  if (!time || Math.abs(Date.now() / 1000 - time) > 300) return false;
  const expected = createHmac("sha256", secret).update(`${time}.${rawBody}`).digest();
  // There can be more than one v1, and one that fits is enough.
  return [...header.matchAll(/,v1=([0-9a-f]{64})(?=,|$)/g)].some(([, sent]) => timingSafeEqual(Buffer.from(sent, "hex"), expected));
}
```

To watch events arrive, run `pnpm receiver` and add `http://localhost:4000/ok` as an endpoint.

## How it fits together

```
apps/api         Fastify. Accepts requests and saves them. Does not need Redis
apps/worker      The relay, from Postgres to the BullMQ queue, and the sending
apps/dashboard   React and Vite. The start page and the endpoints screen
packages/db      Connection and numbered SQL migrations, shared by the API and the worker
receiver         The endpoint to test with
```

```
POST /v1/events ──> Postgres: event + deliveries, in one transaction
                       │
                       │ relay, every 200 ms
                       v
                    Redis: queue ──> worker ──> your endpoint
                                   │
                                   v
                       Postgres: the attempt and how it ended
```

Postgres is the source of truth and Redis only schedules. While Redis is down, events are still accepted. If Redis loses its data, or a worker crashes while sending, the relay queues those deliveries again within about a minute. No more than 10 are under way to one endpoint at a time, so a slow one does not hold up the others.

Why things are the way they are is in [docs/decisions.md](docs/decisions.md).

## Credits

The [birds, the envelope and the dispatch](apps/dashboard/public/birds/CREDITS.txt) are in the public domain: plates from Bonaparte's *Iconographie des pigeons* (1857), and two papers of the pigeon post into besieged Paris (1870). The page scrolls with [Lenis](https://github.com/darkroomengineering/lenis). The controls come from [React Bits, and the accordion from Annnimate](apps/dashboard/src/vendor/README.md). The typefaces are Young Serif, Instrument Sans and Red Hat Mono, all under the Open Font License.
