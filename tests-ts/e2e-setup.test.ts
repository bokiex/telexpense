import { test } from "node:test";
import { strict as assert } from "node:assert";
import { spawnSync } from "node:child_process";
import { mkdtempSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const runner = resolve("scripts/e2e.mjs");
const testUrl = "postgresql://test:fake-password@127.0.0.1:5432/telexpense_e2e";

for (const [name, url] of [
  ["missing URL", undefined],
  ["remote host", testUrl.replace("127.0.0.1", "example.invalid")],
  ["wrong database", testUrl.replace("telexpense_e2e", "telexpense_dev")],
  ["URL options", `${testUrl}?host=example.invalid`]
] as const) {
  test(`E2E refuses unsafe database configuration: ${name}`, () => {
    const result = spawnSync(process.execPath, [runner], { env: { NODE_ENV: "test", E2E_DATABASE_URL: url }, encoding: "utf8" });
    assert.equal(result.status, 1);
    assert.match(result.stderr, /Set E2E_DATABASE_URL/);
    assert.doesNotMatch(result.stderr, /fake-password/);
  });
}

test("E2E refuses a checkout with a production environment file", () => {
  const cwd = mkdtempSync(join(tmpdir(), "telexpense-e2e-guard-"));
  try {
    writeFileSync(join(cwd, ".env.production.local"), "API_KEY=synthetic");
    const result = spawnSync(process.execPath, [runner], { cwd, env: { NODE_ENV: "test", E2E_DATABASE_URL: testUrl }, encoding: "utf8" });
    assert.equal(result.status, 1);
    assert.match(result.stderr, /Use a clean worktree without .env.production.local/);
  } finally {
    rmSync(cwd, { recursive: true, force: true });
  }
});
