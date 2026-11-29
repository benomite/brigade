// The workstation's `gh` for the tests of the board: `gh auth token` says the chef's token; nothing else is asked of it.
// An sh script, which Windows does not run: the tests that use it are skipped there (WITHOUT_SH).
import { chmodSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { TestContext } from "node:test";

export const WITHOUT_SH = process.platform === "win32" ? "the fake `gh` is an sh script, which Windows does not run" : false;

export function fakeGhToken(t: TestContext, token: string): string {
  const dir = mkdtempSync(join(tmpdir(), "brigade-gh-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const gh = join(dir, "gh");
  writeFileSync(gh, `#!/bin/sh\n[ "$1 $2" = "auth token" ] || exit 9\nprintf '%s\\n' '${token}'\n`);
  chmodSync(gh, 0o755);
  return gh;
}
