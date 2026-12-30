import { afterEach, expect, test, vi } from "vitest";
import { signature } from "../../../apps/worker/src/send.ts";
import { VerificationError, verify } from "../src/index.ts";

const event = { id: "019e", type: "order.paid", createdAt: "2026-12-30T06:00:00.000Z", payload: { name: "Zoë" } };
const body = JSON.stringify(event);
const refused = (run: () => unknown, message: RegExp) => {
  expect(run).toThrow(VerificationError);
  expect(run).toThrow(message);
};

afterEach(() => void vi.useRealTimers());

test("what the worker signs is accepted, as text and as bytes", () => {
  const header = signature(["whsec_a"], body);
  expect(verify(body, header, "whsec_a")).toEqual(event);
  expect(verify(new TextEncoder().encode(body), header, "whsec_a")).toEqual(event);
});

test("while the secret changes, either side may be first", () => {
  expect(verify(body, signature(["whsec_new", "whsec_old"], body), "whsec_old")).toEqual(event);
  expect(verify(body, signature(["whsec_new", "whsec_old"], body), "whsec_new")).toEqual(event);
  expect(verify(body, signature(["whsec_old"], body), ["whsec_new", "whsec_old"])).toEqual(event);
});

test("anything that was not signed is refused", () => {
  const header = signature(["whsec_a"], body);
  refused(() => verify(body, undefined, "whsec_a"), /no Angelia-Signature/);
  refused(() => verify(body, "v1=abc", "whsec_a"), /no time/);
  refused(() => verify(body, header, "whsec_b"), /does not fit/);
  refused(() => verify(`${body} `, header, "whsec_a"), /does not fit/);
  refused(() => verify(body, header.split(",")[0], "whsec_a"), /does not fit/);
  refused(() => verify(body, header.slice(0, -2), "whsec_a"), /does not fit/);
  // The time is signed too, so it cannot be renewed.
  refused(() => verify(body, header.replace(/t=\d+/, "t=1"), "whsec_a"), /does not fit/);
  expect(() => verify(body, header, "")).toThrow(TypeError);
});

test("a recorded request is refused after five minutes", () => {
  vi.useFakeTimers({ now: 1_798_610_000_000 });
  const header = signature(["whsec_a"], body);
  vi.advanceTimersByTime(300_000);
  expect(verify(body, header, "whsec_a")).toEqual(event);
  vi.advanceTimersByTime(1000);
  refused(() => verify(body, header, "whsec_a"), /too old/);
  expect(verify(body, header, "whsec_a", { toleranceSeconds: 600 })).toEqual(event);
});
