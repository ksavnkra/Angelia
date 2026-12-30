import { afterEach, expect, test, vi } from "vitest";
import { logger } from "../src/index.ts";

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

test("a line is one JSON object, and the level decides whether it is written", () => {
  const lines: string[] = [];
  vi.spyOn(process.stdout, "write").mockImplementation((text) => lines.push(String(text)) > 0);
  const log = logger("worker");

  vi.stubEnv("LOG_LEVEL", undefined);
  log.info("attempt", { status: 503, error: "two\nlines" });
  vi.stubEnv("LOG_LEVEL", "warn");
  log.info("not this");
  log.error("but this");
  vi.stubEnv("LOG_LEVEL", "silent");
  log.error("nor this");

  expect(lines).toHaveLength(2);
  expect(lines[0]).toMatch(/^[^\n]+\n$/);
  expect(JSON.parse(lines[0] as string)).toEqual({
    level: 30,
    time: expect.any(Number),
    name: "worker",
    msg: "attempt",
    status: 503,
    error: "two\nlines",
  });
  expect(JSON.parse(lines[1] as string)).toMatchObject({ level: 50, msg: "but this" });
});
