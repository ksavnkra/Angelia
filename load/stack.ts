import { execFileSync, spawn } from "node:child_process";
import type { ChildProcess } from "node:child_process";
import { createServer } from "node:http";
import type { ServerResponse } from "node:http";
import { setTimeout as wait } from "node:timers/promises";
import { connect, migrate } from "../packages/db/src/index.ts";

const API_PORT = 3012;
const RECEIVER_PORT = 4010;
const REDIS_PORT = 6390;

export const api = `http://localhost:${API_PORT}`;
export const receiver = `http://localhost:${RECEIVER_PORT}`;

const docker = (...args: string[]) => execFileSync("docker", args, { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] });

export async function until(what: string, isTrue: () => Promise<boolean>, seconds: number, everyMs = 200): Promise<void> {
  const end = Date.now() + seconds * 1000;
  while (!(await isTrue().catch(() => false))) {
    if (Date.now() > end) throw new Error(`Waited ${seconds} seconds for this: ${what}`);
    await wait(everyMs);
  }
}

/**
 * The real programs, with a database and a Redis of their own. So a run can break them, and leaves nothing behind.
 * `answer` is the receiver. It gets the path and the ID of every event that arrives.
 */
export async function startStack(answer: (path: string, eventId: string, response: ServerResponse) => void) {
  const { DATABASE_URL } = process.env;
  const admin = connect(DATABASE_URL);
  await admin.query("drop database if exists angelia_load with (force)");
  await admin.query("create database angelia_load");
  const url = new URL(DATABASE_URL as string);
  url.pathname = "/angelia_load";
  const db = connect(url.href);
  await migrate(db);

  const redis = {
    start: () =>
      docker("run", "-d", "--rm", "--name", "angelia-load-redis", "-p", `127.0.0.1:${REDIS_PORT}:6379`, "redis:8", "redis-server", "--maxmemory-policy", "noeviction"),
    /** It keeps nothing on disk, so everything in it is lost. */
    kill: () => docker("kill", "angelia-load-redis"),
  };
  redis.start();

  const running = new Set<ChildProcess>();
  const run = (file: string) => {
    const child = spawn(process.execPath, [file], {
      env: {
        ...process.env,
        DATABASE_URL: url.href,
        REDIS_URL: `redis://localhost:${REDIS_PORT}`,
        PORT: String(API_PORT),
        ALLOW_LOCAL_ENDPOINTS: "true",
        EVENTS_PER_MINUTE: "Infinity",
        LOG_LEVEL: "silent",
      },
      stdio: ["ignore", "ignore", "inherit"],
    });
    running.add(child.once("exit", () => running.delete(child)));
    return child;
  };

  const server = createServer(async (request, response) => {
    let body = "";
    for await (const chunk of request.setEncoding("utf8")) body += chunk;
    answer(request.url ?? "", JSON.parse(body).id, response);
  });
  await new Promise<void>((resolve) => server.listen(RECEIVER_PORT, resolve));

  run("apps/api/src/index.ts");
  await until("the API is up", async () => (await fetch(`${api}/v1/health`)).ok, 10);

  return {
    db,
    redis,
    startWorker: () => run("apps/worker/src/index.ts"),
    async stop() {
      for (const child of running) child.kill("SIGKILL");
      server.closeAllConnections();
      server.close();
      try {
        redis.kill();
      } catch {
        // It was not running.
      }
      await db.end();
      await admin.query("drop database angelia_load with (force)");
      await admin.end();
    },
  };
}

/** Posts JSON with a key, and returns the answer. */
export async function post(path: string, body: object, headers: Record<string, string> = {}): Promise<Response> {
  return fetch(api + path, { method: "POST", headers: { "content-type": "application/json", ...headers }, body: JSON.stringify(body) });
}
