import { expect, test } from "vitest";
import { waitForServer } from "./server.ts";

const timing = { everyMs: 1, giveUpAfterMs: 50 };
const upAfter = (times: number) => async () => times-- <= 0;

test("it waits until the server is up", async () => {
  expect(await waitForServer({ wake: async () => "starting", isUp: upAfter(3), ...timing })).toBe("ready");
});

test("a server that is on is used, whatever the answer to the wake-up is", async () => {
  expect(await waitForServer({ wake: async () => "resting", isUp: upAfter(0), ...timing })).toBe("ready");
  expect(await waitForServer({ wake: () => Promise.reject(new Error("offline")), isUp: upAfter(3), ...timing })).toBe("ready");
});

test("it says why there is no server", async () => {
  const isUp = async () => false;
  for (const state of ["resting", "busy"]) expect(await waitForServer({ wake: async () => state, isUp, ...timing })).toBe(state);
  expect(await waitForServer({ wake: async () => "starting", isUp, ...timing })).toBe("failed");
});
