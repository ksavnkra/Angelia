import { expect, test } from "vitest";
import { parseEventTypes } from "./api.ts";
import { birdFor } from "./Bird.tsx";

test("event types are read with commas, spaces and repeats", () => {
  expect(parseEventTypes(" order.paid, order.sent order.paid,\nuser.new ")).toEqual(["order.paid", "order.sent", "user.new"]);
  expect(parseEventTypes("  ")).toEqual([]);
});

test("an endpoint keeps its bird, and every bird gets used", () => {
  expect(birdFor("019e2f6a-7c1b-7d3e-9f00-0000000000ff")).toBe(birdFor("019e2f6a-7c1b-7d3e-9f00-0000000000ff"));
  expect(new Set(Array.from({ length: 200 }, () => birdFor(crypto.randomUUID()))).size).toBe(5);
});
