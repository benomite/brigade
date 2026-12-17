// Run by the cook in its sandbox, `capture` and `drive` render the app/ of the worktree they run in: their output says so, plainly.
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { join } from "node:path";
import { test } from "node:test";
import { promisify } from "node:util";

const run = promisify(execFile);
const dir = join(import.meta.dirname, "..");

for (const [tool, flag] of [["capture", "--liste"], ["drive", "--list"]] as const) {
  test(`${tool} says on its first line that it renders the app/ of the worktree it runs in`, async () => {
    const env = { ...process.env, BRIGADE_SOURCE: "" };
    delete env.BRIGADE_SOURCE;
    const { stdout } = await run(process.execPath, [join(dir, `${tool}.ts`), flag], { env });
    assert.match(stdout.split("\n")[0] ?? "", /renders the app\/ of the worktree it runs in/);
  });
}
