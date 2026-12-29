import { connect, migrate } from "@angelia/db";
import { buildApp } from "./app.ts";

const { DATABASE_URL, PORT = "3002", HOST = "127.0.0.1", ALLOW_LOCAL_ENDPOINTS } = process.env;

const db = connect(DATABASE_URL);
await migrate(db);

const app = buildApp(db, { allowHttp: ALLOW_LOCAL_ENDPOINTS === "true", logger: true });
await app.listen({ port: Number(PORT), host: HOST });

for (const signal of ["SIGINT", "SIGTERM"] as const) {
  process.once(signal, async () => {
    await app.close();
    await db.end();
  });
}
