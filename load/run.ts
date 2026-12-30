import { spawn } from "node:child_process";
import { cpus } from "node:os";
import { api, post, receiver, startStack, until } from "./stack.ts";

const RATE = "200";

/** Runs k6 in Docker and returns its metrics. */
function k6(scenario: string, key: string) {
  const env = Object.entries({ SCENARIO: scenario, RATE, API_URL: api, KEY: key }).flatMap(([name, value]) => ["-e", `${name}=${value}`]);
  const child = spawn("docker", ["run", "--rm", "--network", "host", "-v", `${import.meta.dirname}/events.js:/events.js:ro`, "grafana/k6", "run", "--quiet", ...env, "/events.js"], {
    stdio: ["ignore", "pipe", "inherit"],
  });
  let output = "";
  child.stdout.on("data", (chunk) => (output += chunk));
  return new Promise<Record<string, { values: Record<string, number> }>>((resolve) => child.once("close", () => resolve(JSON.parse(output))));
}

const arrived = new Set<string>();
const stack = await startStack((path, id, response) => {
  arrived.add(path + id);
  response.end();
});
try {
  stack.startWorker();
  // A column for each scenario, because the figures are too many for one line.
  const table: Record<string, Record<string, string | number>> = {};
  for (const scenario of ["steady", "peak"]) {
    const { apiKey } = await (await post("/v1/tenants", { name: scenario })).json();
    for (const path of ["/1", "/2"]) await post("/v1/endpoints", { url: receiver + path }, { authorization: `Bearer ${apiKey}` });
    arrived.clear();
    const started = Date.now();
    const { http_reqs, http_req_duration, checks } = await k6(scenario, apiKey);
    const { rows: [saved] } = await stack.db.query("select count(*)::int as count from deliveries");
    await until("everything arrived", async () => arrived.size >= saved.count, 120);
    const { rows: [first] } = await stack.db.query(
      `select percentile_cont(array[0.5, 0.95]) within group (order by extract(epoch from started_at - deliveries.created_at) * 1000) as ms,
         count(*) / extract(epoch from max(started_at) - min(started_at)) as rate
       from delivery_attempts join deliveries on deliveries.id = delivery_id where number = 1`,
    );
    const ms = (value = NaN) => `${value.toFixed(value < 10 ? 1 : 0)} ms`;
    const figures = {
      "events/s": Math.round(http_reqs?.values.rate ?? 0),
      accepted: `${((checks?.values.rate ?? 0) * 100).toFixed(2)} %`,
      "ingest median": ms(http_req_duration?.values.med),
      "ingest p95": ms(http_req_duration?.values["p(95)"]),
      deliveries: saved.count,
      "deliveries/s": Math.round(first.rate),
      "first attempt median": ms(first.ms[0]),
      "first attempt p95": ms(first.ms[1]),
      "all arrived after": `${Math.round((Date.now() - started) / 1000)} s`,
    };
    for (const [name, value] of Object.entries(figures)) table[name] = { ...table[name], [scenario]: value };
    await stack.db.query("delete from tenants");
  }
  console.log(`${cpus()[0]?.model}, Node ${process.version}`);
  console.table(table);
} finally {
  await stack.stop();
}
