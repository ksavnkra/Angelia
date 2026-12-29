import { expect, test } from "vitest";
import { parseEventTypes } from "./api.ts";

test("event types are read with commas, spaces and repeats", () => {
  expect(parseEventTypes(" order.paid, order.sent order.paid,\nuser.new ")).toEqual(["order.paid", "order.sent", "user.new"]);
  expect(parseEventTypes("  ")).toEqual([]);
});
