import { connect, migrate } from "@angelia/db";
import { buildApp } from "./app.ts";

const {
  DATABASE_URL,
  PORT = "3002",
  HOST = "127.0.0.1",
  ALLOW_LOCAL_ENDPOINTS,
  EVENTS_PER_MINUTE = "600",
  WORKSPACES_PER_HOUR = "10",
  WEB_ORIGIN,
  LOG_LEVEL = "info",
} = process.env;

const db = connect(DATABASE_URL);
await migrate(db);

const app = buildApp(db, {
  allowHttp: ALLOW_LOCAL_ENDPOINTS === "true",
  eventsPerMinute: Number(EVENTS_PER_MINUTE),
  workspacesPerHour: Number(WORKSPACES_PER_HOUR),
  webOrigin: WEB_ORIGIN || undefined,
  log: { level: LOG_LEVEL },
});
await app.listen({ port: Number(PORT), host: HOST });

for (const signal of ["SIGINT", "SIGTERM"] as const) {
  process.once(signal, async () => {
    await app.close();
    await db.end();
  });
}
