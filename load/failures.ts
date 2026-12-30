import { setTimeout as wait } from "node:timers/promises";
import { post, receiver, startStack, until } from "./stack.ts";

const SECONDS = 25;
const PER_SECOND = 20;

const arrivals: Record<string, string[]> = { "/steady": [], "/slow": [], "/flaky": [], "/hanging": [] };
let hanging = true;

const stack = await startStack((path, id, response) => {
  if (path === "/dead" || (path === "/flaky" && Math.random() < 0.3)) return void response.writeHead(500).end();
  if (path === "/hanging" && hanging) return;
  arrivals[path]?.push(id);
  // Slow enough that a worker always dies with some of these under way.
  setTimeout(() => response.end(), path === "/slow" ? 250 : 0);
});
const begun = Date.now();
const say = (what: string) => console.log(`${String(Math.round((Date.now() - begun) / 1000)).padStart(3)} s  ${what}`);

try {
  const { apiKey } = await (await post("/v1/tenants", { name: "Failures" })).json();
  const headers = { authorization: `Bearer ${apiKey}` };
  for (const path of Object.keys(arrivals)) await post("/v1/endpoints", { url: receiver + path, eventTypes: ["order.paid"] }, headers);
  await post("/v1/endpoints", { url: `${receiver}/dead`, eventTypes: ["order.lost"] }, headers);

  let workers = [stack.startWorker(), stack.startWorker()];
  const troubles: [second: number, what: string, run: () => void][] = [
    [5, "kill -9 for one of two workers", () => workers[0]?.kill("SIGKILL")],
    [6, "a new worker", () => (workers = [stack.startWorker(), ...workers.slice(1)])],
    [10, "kill -9 for Redis, with everything in it", () => stack.redis.kill()],
    [14, "an empty Redis", () => stack.redis.start()],
    [18, "kill -9 for both workers", () => workers.forEach((worker) => worker.kill("SIGKILL"))],
    [19, "two new workers", () => (workers = [stack.startWorker(), stack.startWorker()])],
    [SECONDS, "the endpoint that hung answers again", () => (hanging = false)],
  ];

  say(`posting ${PER_SECOND} events a second`);
  const accepted: string[] = [];
  let refused = 0;
  const send = async (type: string) => {
    const answer = await post("/v1/events", { type, payload: {} }, headers);
    if (answer.status !== 202) refused++;
    else if (type === "order.paid") accepted.push((await answer.json()).id);
  };
  const posts = Array.from({ length: 5 }, () => send("order.lost"));
  for (let i = 0; i < SECONDS * PER_SECOND; i++) {
    posts.push(send("order.paid"));
    await wait(Math.max(0, begun + ((i + 1) * 1000) / PER_SECOND - Date.now()));
    while (troubles[0] && Date.now() - begun >= troubles[0][0] * 1000) {
      const [, what, run] = troubles.shift() as (typeof troubles)[0];
      say(what);
      run();
    }
  }
  await Promise.all(posts);
  for (const [, what, run] of troubles) {
    say(what);
    run();
  }

  // Retries wait for up to 18 hours. Their time comes sooner here, by moving it. A crashed worker's minute really passes.
  await until("every delivery has ended", async () => {
    await stack.db.query("update deliveries set enqueue_at = now() where state = 'retrying'");
    await stack.db.query("update endpoints set open_until = now() where open_until is not null");
    const { rows } = await stack.db.query("select count(*)::int as open from deliveries where state not in ('succeeded', 'dead')");
    return rows[0].open === 0;
  }, 150, 500);
  say("every delivery has ended");

  const { rows } = await stack.db.query(
    `select replace(url, $1, '') as path, count(*) filter (where state = 'succeeded')::int as succeeded, count(*) filter (where state = 'dead')::int as dead
     from deliveries join endpoints on endpoints.id = endpoint_id group by url order by url`,
    [receiver],
  );
  let lost = 0;
  const table: Record<string, object> = {};
  for (const { path, succeeded, dead } of rows) {
    const ids = arrivals[path];
    const seen = new Set(ids);
    const missing = ids ? accepted.filter((id) => !seen.has(id)).length - dead : 0;
    lost += Math.max(0, missing);
    table[path] = { succeeded, dead, "arrived": ids ? seen.size : "-", "arrived twice": ids ? ids.length - seen.size : "-", lost: ids ? missing : "-" };
  }
  console.table(table);
  console.log(`${accepted.length} events accepted, ${refused} refused, ${lost} lost`);
  if (lost || refused || accepted.length !== SECONDS * PER_SECOND) process.exitCode = 1;
} finally {
  await stack.stop();
}
