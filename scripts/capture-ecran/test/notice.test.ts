// Run by the kitchen, `capture` and `drive` render the base branch's app/: their output says so, plainly.
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { join } from "node:path";
import { test } from "node:test";
import { promisify } from "node:util";

const run = promisify(execFile);
const dir = join(import.meta.dirname, "..");

for (const [tool, flag] of [["capture", "--liste"], ["drive", "--list"]] as const) {
  test(`${tool} without BRIGADE_SOURCE says on its first line that it renders the base branch's app/, not the cook's changes`, async () => {
    const env = { ...process.env, BRIGADE_SOURCE: "" };
    delete env.BRIGADE_SOURCE;
    const { stdout } = await run(process.execPath, [join(dir, `${tool}.ts`), flag], { env });
    assert.match(stdout.split("\n")[0] ?? "", /renders the base branch's app\/, not the cook's changes/);
  });
}
