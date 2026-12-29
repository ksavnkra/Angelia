// Posts events that two endpoints asked for, each with a key of its own, as a client app would.
import { check } from "k6";
import exec from "k6/execution";
import http from "k6/http";

const api = __ENV.API_URL || "http://localhost:3002";

export const options = { vus: 20, duration: "15s" };

export function setup() {
  const json = { "content-type": "application/json" };
  const { apiKey } = http.post(`${api}/v1/tenants`, JSON.stringify({ name: "Load test" }), { headers: json }).json();
  const headers = { ...json, authorization: `Bearer ${apiKey}` };
  for (const path of ["ok", "ok?second"]) {
    http.post(`${api}/v1/endpoints`, JSON.stringify({ url: `http://localhost:4000/${path}` }), { headers });
  }
  return headers;
}

export default function (headers) {
  const order = exec.scenario.iterationInTest;
  const response = http.post(
    `${api}/v1/events`,
    JSON.stringify({ type: "order.paid", payload: { order, total: "49.00", currency: "EUR" } }),
    { headers: { ...headers, "idempotency-key": `order-${order}` } },
  );
  check(response, { "saved for both endpoints": (r) => r.status === 202 && r.json("deliveries") === 2 });
}
