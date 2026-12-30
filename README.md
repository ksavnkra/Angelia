# Angelia

A webhook delivery service. Your app posts an event once, and Angelia sends it to every endpoint that asked for it, retries what fails, and keeps a record of every attempt.

Angelia was the Greek spirit of messages, a daughter of Hermes.

It is live at [angelia.n4kr4.in](https://angelia.n4kr4.in). The server behind it sleeps while nobody is there. Opening the page wakes it, which takes about a minute.

![The start page: one event on its way to three receivers, over an engraving of Paris under siege. One has it, one turned it away and gets it again, and to the third it is still flying](docs/start.webp)

## What it does

- Takes events over HTTP, once per `Idempotency-Key`, and saves each with its deliveries in one transaction
- Signs every request, and keeps signing with the old secret for a day after a change
- Tries up to 10 times over about a day, with growing random waits, and leaves a failing endpoint alone except for one try a minute
- Shows every event with every attempt, finds them again, and sends them again when you ask
- Never connects to an address that is not on the public internet
- Writes a log in which one event ID leads from the request to each attempt

![The events screen: a list of events, and one of them with its payload and its attempts at three endpoints](apps/dashboard/public/events.webp)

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
| `pnpm receiver` | An endpoint to test with, on port 4000. `/ok` succeeds, `/fail/503` fails, `/slow/20` answers after 20 seconds, `/hang` never does. With `ANGELIA_SECRET` set, it checks signatures |
| `pnpm test` | Tests against the real Postgres and Redis (needs `docker compose up -d`), in a database of their own |
| `pnpm load` | Prints the figures under [Measurements](#measurements), with [k6](https://k6.io) in Docker |
| `pnpm failures` | Kills workers and Redis while events come in, and counts what is lost |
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
| `GET /v1/endpoints/:id/secret` | The secret its requests are signed with, and until when the one before signs too |
| `POST /v1/endpoints/:id/secret/rotate` | Makes a new secret. The old one signs as well for a day |
| `POST /v1/events` | Accepts an event: a `type` and a `payload`, which is a JSON object. Up to 64 KiB |
| `GET /v1/events` | 50 events, newest first. `search` looks at ID, type and payload, `state` at the deliveries (it can be repeated), and `before` takes the last ID of the page before |
| `GET /v1/events/:id` | One event with its payload as text, its deliveries and all their attempts |
| `POST /v1/deliveries/:id/replay` | Sends a delivery again, with ten new attempts. `409` if it is on its way already |
| `GET /v1/health` | Needs no key. Says whether the API reaches its database |

An endpoint must use `https://`. With `ALLOW_LOCAL_ENDPOINTS=true`, which is meant for development, `http://` works too, and so do addresses in your own network, so that `pnpm receiver` can be one.

A workspace can post 600 events a minute and have 20 endpoints, and one address can create 10 workspaces an hour. Beyond that the answer is `429`, with the seconds to wait in `Retry-After`. The first and the last number are settings.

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

Anyone can post to your address, so check the signature. [`packages/verify`](packages/verify/src/index.ts) does it in Node. It is one file without dependencies, and not on npm, so copy it:

```js
import { verify } from "./verify.ts";

// rawBody is the body as it arrived. Parsed and written again, it can differ.
const event = verify(rawBody, request.headers["angelia-signature"], process.env.ANGELIA_SECRET);
if (await isNew(event.id)) await handle(event);
```

It throws if the signature does not fit, or if it is older than five minutes, because then somebody may be sending a recorded request again. While you change the secret, you can give it both in an array.

In another language: `Angelia-Signature: t=1798610416,v1=5f2c…` holds the time in seconds, and the HMAC-SHA256 of that time, a dot and the body, with the secret as the key. There can be two `v1`, and one that fits is enough. Compare them in constant time.

To watch events arrive, run `pnpm receiver` and add `http://localhost:4000/ok` as an endpoint.

## How it fits together

```
apps/api          Fastify. Accepts requests and saves them. Does not need Redis
apps/worker       The relay, from Postgres to the BullMQ queue, and the sending
apps/dashboard    React and Vite. The start page, the endpoints and the events
packages/db       Connection and numbered SQL migrations, shared by the API and the worker
packages/log      The logger
packages/verify   Checks signatures, for receivers
receiver          The endpoint to test with
load              The load and failure runs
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

A worker looks up the name of an endpoint itself, and connects only if every address it gets is public. The connection goes to the address that was checked, so a name cannot change in between.

Why things are the way they are is in [docs/decisions.md](docs/decisions.md).

## Logs

The API and the worker write one JSON object per line to stdout:

```
{"level":30,"time":1798613083507,"name":"api","reqId":"7881…","method":"POST","path":"/v1/events","status":202,"ms":5,"ip":"…","tenant":"01a2…","event":"01a2c5b1…","deliveries":2,"msg":"request"}
{"level":40,"time":1798613083943,"name":"worker","msg":"attempt","delivery":"01a2…","event":"01a2c5b1…","endpoint":"01a2…","host":"example.com","number":1,"state":"retrying","status":503,"error":null,"ms":254}
```

The first is written for every request, the second for every attempt. Others tell when a breaker opens or closes, when deliveries are given up, and when Postgres or Redis cannot be reached. To follow one event, search for its ID:

```sh
docker compose logs --no-log-prefix api worker | grep 01a2c5b1
```

Keys, secrets, payloads, searches and the answers of receivers are never in the log. Of an endpoint's address only the host is, because some services put a key into the path. `LOG_LEVEL` can be `info`, `warn`, `error` or `silent`.

## Measurements

Measured with `pnpm load` on 30 December 2026. The API, one worker, Postgres, Redis, k6 and the receiver shared one laptop (Intel i5-12450H, Node 24.18), so there is no network delay in these figures. Every event went to two endpoints.

| | 200 events a second | As many as 20 clients can post |
| --- | --- | --- |
| Events accepted per second | 200 | 3,516 |
| Time to accept one, median and p95 | 1.7 and 2.3 ms | 5.4 and 7.8 ms |
| Deliveries per second | 402 | 1,294 |
| From accepted to first attempt, median and p95 | 88 and 195 ms | A line builds up, see below |
| Events lost | 0 | 0 |

In the second run, events come in faster than one worker sends them to two endpoints. They wait in Postgres: 105,522 deliveries were all made 82 seconds after the start.

`pnpm failures` posts 500 events in 25 seconds to four endpoints. Meanwhile it kills one of two workers, then Redis with everything in it, then both workers, all with `kill -9`. One endpoint hangs, one fails three times in ten, and a fifth never works.

| Endpoint | Delivered | Given up | Arrived twice | Lost |
| --- | --- | --- | --- | --- |
| Always works | 500 | 0 | 0 | 0 |
| Takes 250 ms | 500 | 0 | 10 | 0 |
| Fails 30 % of the time | 500 | 0 | 0 | 0 |
| Hangs, then works | 500 | 0 | 0 | 0 |
| Never works (5 events) | 0 | 5 | | |

The ten had arrived when the worker was killed, before it could write that down. No event was refused while Redis was gone.

## Deploy it

One Linux machine with Docker runs everything. Point a domain at it, open ports 80 and 443, copy `.env.example` to `.env`, set `DOMAIN` and a `POSTGRES_PASSWORD` from `openssl rand -hex 32`, and start it:

```sh
docker compose -f compose.yaml -f compose.production.yaml up -d --build
```

[Caddy](https://caddyserver.com) serves the page, passes `/v1` to the API and gets the certificate by itself. Postgres and Redis are not reachable from outside. The logs are kept up to 50 MB for each program.

The page is only files, so it can live somewhere that is always on, while the machine sleeps until somebody comes. [vercel.json](vercel.json) does that on Vercel. Two variables are needed when it is built:

- `VITE_SERVER_URL`: the address of the machine, such as `https://angelia-live.example.com`. On the machine, set `DOMAIN` to that name and `WEB_ORIGIN` to the address of the page.
- `VITE_WAKE_URL`: an address that turns the machine on when it receives a `POST`. It answers `{"state": "starting"}`, or `resting` or `busy` if it will not. Leave it out if the machine is always on.

The server only answers the page at `WEB_ORIGIN`, so [vercel.json](vercel.json) sends visitors from Vercel's own addresses there. Change the name in it to yours.

What was accepted before the machine went to sleep goes out when it is back.

## Credits

The [birds, the envelope and the dispatch](apps/dashboard/public/birds/CREDITS.txt) are in the public domain: plates from Bonaparte's *Iconographie des pigeons* (1857), and two papers of the pigeon post into besieged Paris (1870). The page scrolls with [Lenis](https://github.com/darkroomengineering/lenis). The controls come from [React Bits, and the accordion from Annnimate](apps/dashboard/src/vendor/README.md). The typefaces are Young Serif, Instrument Sans and Red Hat Mono, all under the Open Font License.
