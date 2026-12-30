// Posts events that two endpoints asked for, each with a key of its own, as a client app would. Started by load/run.ts.
import { check } from "k6";
import exec from "k6/execution";
import http from "k6/http";

const SCENARIOS = {
  steady: { executor: "constant-arrival-rate", rate: Number(__ENV.RATE), timeUnit: "1s", duration: "20s", preAllocatedVUs: 50 },
  peak: { executor: "constant-vus", vus: 20, duration: "15s" },
};

export const options = {
  scenarios: { [__ENV.SCENARIO]: SCENARIOS[__ENV.SCENARIO] },
  summaryTrendStats: ["med", "p(95)", "max"],
};

export default function () {
  const order = exec.scenario.iterationInTest;
  const response = http.post(
    `${__ENV.API_URL}/v1/events`,
    JSON.stringify({ type: "order.paid", payload: { order, total: "49.00", currency: "EUR" } }),
    { headers: { "content-type": "application/json", authorization: `Bearer ${__ENV.KEY}`, "idempotency-key": `order-${order}` } },
  );
  check(response, { "saved for both endpoints": (r) => r.status === 202 && r.json("deliveries") === 2 });
}

export const handleSummary = ({ metrics }) => ({ stdout: JSON.stringify(metrics) });
