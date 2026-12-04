import assert from "node:assert/strict";
import test from "node:test";
import { Client } from "pg";
import { withSmokeSchema } from "../scripts/pg-smoke-test";

test("the smoke test checks the connected database before any fixture DDL", async (t) => {
  const client = new Client();
  const statements: string[] = [];
  t.mock.method(client, "query", async (sql: string) => {
    statements.push(sql);
    return { rows: [{ disposable: false }] };
  });
  const fixtures = t.mock.fn(async () => {});
  await assert.rejects(withSmokeSchema(client, fixtures), /disposable database named llmlab_smoke/);
  assert.equal(fixtures.mock.callCount(), 0);
  assert.deepEqual(statements, ["BEGIN", "SELECT pg_catalog.current_database() = 'llmlab_smoke' AS disposable", "ROLLBACK"]);
});

test("each smoke run isolates its fixtures and rolls back on success and failure", async (t) => {
  const client = new Client();
  const statements: string[] = [];
  t.mock.method(client, "query", async (sql: string) => {
    statements.push(sql);
    return { rows: [{ disposable: true }] };
  });
  const schemas = new Set<string>();
  for (const fail of [false, true]) {
    statements.length = 0;
    const run = withSmokeSchema(client, async () => {
      statements.push("fixture");
      if (fail) throw new Error("fixture failed");
    });
    if (fail) await assert.rejects(run, /fixture failed/);
    else await run;
    const schema = /^CREATE SCHEMA (smoke_[0-9a-f]{32})$/.exec(statements[2])?.[1];
    assert.ok(schema);
    schemas.add(schema);
    assert.deepEqual(statements.slice(3), [
      `SET LOCAL search_path TO ${schema}, pg_catalog, pg_temp`, "fixture", "ROLLBACK",
    ]);
  }
  assert.equal(schemas.size, 2);
});
