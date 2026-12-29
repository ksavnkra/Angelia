import { receiver } from "./server.ts";

const port = Number(process.env.RECEIVER_PORT ?? 4000);
receiver.listen(port, "127.0.0.1", () => {
  console.log(`receiver on http://localhost:${port}, with /ok, /fail/503, /slow/20 and /hang`);
});
