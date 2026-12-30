import { expect, test } from "vitest";
import { outcome, parseEventTypes, relative } from "./api.ts";
import { birdFor } from "./Bird.tsx";

test("event types are read with commas, spaces and repeats", () => {
  expect(parseEventTypes(" order.paid, order.sent order.paid,\nuser.new ")).toEqual(["order.paid", "order.sent", "user.new"]);
  expect(parseEventTypes("  ")).toEqual([]);
});

test("an endpoint keeps its bird, and every bird gets used", () => {
  expect(birdFor("019e2f6a-7c1b-7d3e-9f00-0000000000ff")).toBe(birdFor("019e2f6a-7c1b-7d3e-9f00-0000000000ff"));
  expect(new Set(Array.from({ length: 200 }, () => birdFor(crypto.randomUUID()))).size).toBe(5);
});

test("all deliveries of an event become one line", () => {
  expect(outcome([])).toEqual({ mark: "pending", text: "No endpoint asked for it" });
  expect(outcome(["succeeded"])).toEqual({ mark: "done", text: "Delivered to 1" });
  expect(outcome(["succeeded", "retrying", "pending"])).toEqual({ mark: "running", text: "On its way to 2 of 3" });
  expect(outcome(["succeeded", "retrying", "dead"])).toEqual({ mark: "failed", text: "Failed at 1 of 3" });
});

test("times are told from now", () => {
  const now = Date.parse("2026-12-30T12:00:00Z");
  expect(relative("2026-12-30T11:59:20Z", now)).toBe("40 seconds ago");
  expect(relative("2026-12-30T11:57:01Z", now)).toBe("2 minutes ago");
  expect(relative("2026-12-30T18:00:00Z", now)).toBe("in 6 hours");
});
