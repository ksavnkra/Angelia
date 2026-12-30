import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, expect, test, vi } from "vitest";
import { signature } from "../apps/worker/src/send.ts";
import { receiver } from "./server.ts";

let base: string;
beforeAll(async () => {
  await new Promise<void>((resolve) => receiver.listen(0, "127.0.0.1", resolve));
  base = `http://127.0.0.1:${(receiver.address() as AddressInfo).port}`;
});
afterAll(() => {
  receiver.closeAllConnections();
  receiver.close();
});

test("answers as the path says", async () => {
  const status = async (path: string) => (await fetch(base + path, { method: "POST", body: "{}" })).status;
  expect(await status("/ok")).toBe(200);
  expect(await status("/fail")).toBe(500);
  expect(await status("/fail/503")).toBe(503);
  expect(await status("/slow/0.05")).toBe(200);
  expect(await status("/other")).toBe(404);
});

test("hangs without an answer", async () => {
  await expect(fetch(`${base}/hang`, { signal: AbortSignal.timeout(200) })).rejects.toThrow(/timeout/);
});

test("checks the signature if it knows the secret", async () => {
  vi.stubEnv("ANGELIA_SECRET", "whsec_a");
  const post = (headers: Record<string, string>) => fetch(`${base}/ok`, { method: "POST", body: "{}", headers });
  expect((await post({ "angelia-signature": signature(["whsec_a"], "{}") })).status).toBe(200);
  expect((await post({})).status).toBe(400);
  vi.unstubAllEnvs();
});
