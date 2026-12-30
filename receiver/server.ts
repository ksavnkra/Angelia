import { createServer } from "node:http";
import { setTimeout as wait } from "node:timers/promises";
import { verify } from "../packages/verify/src/index.ts";

/** An endpoint to point Angelia at. The path chooses how it behaves. With ANGELIA_SECRET set, it checks signatures. */
export const receiver = createServer(async (request, response) => {
  let body = "";
  for await (const chunk of request.setEncoding("utf8")) body += chunk;
  console.log(request.method, request.url, body);
  const { ANGELIA_SECRET } = process.env;
  try {
    if (ANGELIA_SECRET) verify(body, request.headers["angelia-signature"], ANGELIA_SECRET);
  } catch (error) {
    return response.writeHead(400).end((error as Error).message);
  }

  const [, mode, value] = (request.url ?? "").split("/");
  switch (mode) {
    case "ok":
      return response.end("ok");
    case "fail":
      return response.writeHead(Number(value) || 500).end("failed on purpose");
    case "slow":
      await wait((Number(value) || 5) * 1000);
      return response.end("ok, late");
    case "hang":
      return;
    default:
      return response.writeHead(404).end("use /ok, /fail, /fail/503, /slow, /slow/20 or /hang");
  }
});
