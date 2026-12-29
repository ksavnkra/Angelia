// Lists endpoints with an API key, which every request will go through. Ingest joins it in milestone 2.
import { check } from "k6";
import http from "k6/http";

const api = __ENV.API_URL || "http://localhost:3002";

export const options = { vus: 20, duration: "15s" };

export function setup() {
  const { apiKey } = http.post(`${api}/v1/tenants`, JSON.stringify({ name: "Load test" }), {
    headers: { "content-type": "application/json" },
  }).json();
  return { headers: { authorization: `Bearer ${apiKey}` } };
}

export default function (params) {
  check(http.get(`${api}/v1/endpoints`, params), { "status is 200": (r) => r.status === 200 });
}
