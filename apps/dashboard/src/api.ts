import type { Endpoint, EndpointInput, Secret } from "@angelia/api/endpoints";
import type { Delivery, DeliveryState, EventDetail, EventFilter, EventSummary } from "@angelia/api/events";
import { NOT_READY, serverReady, serverUrl } from "./server.ts";

export type { Delivery, DeliveryState, Endpoint, EndpointInput, EventDetail, EventFilter, EventSummary, Secret };

export class ApiError extends Error {
  readonly status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

async function call<T>(method: string, path: string, key?: string, body?: object): Promise<T> {
  const headers: Record<string, string> = {};
  if (key) headers.authorization = `Bearer ${key}`;
  if (body) headers["content-type"] = "application/json";
  const readiness = await serverReady();
  if (readiness !== "ready") throw new ApiError(0, NOT_READY[readiness]);
  const response = await fetch(serverUrl(path), { method, headers, body: body && JSON.stringify(body) }).catch(() => {
    throw new ApiError(0, "Angelia cannot be reached. Check your connection and try again.");
  });
  if (response.status === 204) return undefined as T;
  const answer = await response.json().catch(() => ({}));
  if (!response.ok) throw new ApiError(response.status, answer.error ?? "Angelia did not answer. Try again in a moment.");
  return answer;
}

export const createTenant = (name: string) => call<{ apiKey: string }>("POST", "/v1/tenants", undefined, { name });

/** Everything that needs a key. */
export const withKey = (key: string) => ({
  tenant: () => call<{ name: string }>("GET", "/v1/tenant", key),
  list: () => call<Endpoint[]>("GET", "/v1/endpoints", key),
  create: (input: EndpointInput) => call<Endpoint>("POST", "/v1/endpoints", key, input),
  update: (id: string, change: Partial<EndpointInput>) => call<Endpoint>("PATCH", `/v1/endpoints/${id}`, key, change),
  remove: (id: string) => call<undefined>("DELETE", `/v1/endpoints/${id}`, key),
  secret: (id: string) => call<Secret>("GET", `/v1/endpoints/${id}/secret`, key),
  rotate: (id: string) => call<Secret>("POST", `/v1/endpoints/${id}/secret/rotate`, key),
  events: ({ search = "", states = [], before }: EventFilter) => {
    const query = new URLSearchParams({ search });
    for (const state of states) query.append("state", state);
    if (before) query.set("before", before);
    return call<{ events: EventSummary[]; more: boolean }>("GET", `/v1/events?${query}`, key);
  },
  event: (id: string) => call<EventDetail>("GET", `/v1/events/${id}`, key),
  replay: (delivery: string) => call<{ eventId: string }>("POST", `/v1/deliveries/${delivery}/replay`, key),
});

export type Api = ReturnType<typeof withKey>;

/** "a.b, c" and "a.b c" both become ["a.b", "c"], without repeats. */
export const parseEventTypes = (text: string) => [...new Set(text.split(/[\s,]+/).filter(Boolean))];

/** One mark and one line for all deliveries of an event. */
export function outcome(states: DeliveryState[]): { mark: "done" | "failed" | "running" | "pending"; text: string } {
  const count = (...wanted: DeliveryState[]) => states.filter((state) => wanted.includes(state)).length;
  const dead = count("dead");
  const waiting = count("pending", "delivering", "retrying");
  if (states.length === 0) return { mark: "pending", text: "No endpoint asked for it" };
  if (dead) return { mark: "failed", text: states.length === 1 ? "Failed" : `Failed at ${dead} of ${states.length}` };
  const text = `${waiting ? "On its way to" : "Delivered to"} ${waiting || states.length}${waiting && waiting < states.length ? ` of ${states.length}` : ""}`;
  return { mark: waiting ? "running" : "done", text };
}

/** "3 minutes ago" or "in 40 seconds". */
export function relative(time: string, now = Date.now()): string {
  const seconds = (new Date(time).getTime() - now) / 1000;
  const [unit, size] = ([["day", 86_400], ["hour", 3600], ["minute", 60]] as const).find(([, size]) => Math.abs(seconds) >= size) ?? ["second", 1];
  return new Intl.RelativeTimeFormat("en", { numeric: "auto" }).format(Math.trunc(seconds / size), unit);
}
