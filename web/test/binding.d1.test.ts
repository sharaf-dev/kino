import { expect, test } from "vitest";
import { getDb } from "../db";
import { sql } from "drizzle-orm";

test("runs a bound statement through the local D1 database", async () => {
  const result = await getDb().get<{ label: string }>(sql`SELECT ${"Kino"} AS label`);

  expect(result).toEqual({ label: "Kino" });
});
