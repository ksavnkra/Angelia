import type { Endpoint, EndpointInput } from "@angelia/api/endpoints";

export type { Endpoint, EndpointInput };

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
  const response = await fetch(path, { method, headers, body: body && JSON.stringify(body) }).catch(() => {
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
  secret: (id: string) => call<{ secret: string }>("GET", `/v1/endpoints/${id}/secret`, key),
});

export type Api = ReturnType<typeof withKey>;

/** "a.b, c" and "a.b c" both become ["a.b", "c"], without repeats. */
export const parseEventTypes = (text: string) => [...new Set(text.split(/[\s,]+/).filter(Boolean))];
