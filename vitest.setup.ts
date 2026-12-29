import type { TestProject } from "vitest/node";
import { connect } from "./packages/db/src/index.ts";

/** Gives the tests an empty database of their own, so that a running worker cannot take their deliveries. */
export default async function setup({ config }: TestProject) {
  const db = connect(config.env.DATABASE_URL?.replace(/_test$/, ""));
  await db.query("drop database if exists angelia_test with (force)");
  await db.query("create database angelia_test");
  await db.end();
}
