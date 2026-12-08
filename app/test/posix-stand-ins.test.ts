// A test whose stand-in (fake `gh`, `claude`, shell) is a `#!/bin/sh` script cannot run on Windows (#5441):
// app-windows runs every app test, so such a file must skip with WITHOUT_POSIX or PACKAGES (test/helpers/posix.ts) or
// branch on `win32` itself.
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

export function lacksWindowsGuard(source: string): boolean {
  return source.includes("#!/bin/sh") && !/WITHOUT_POSIX|PACKAGES|win32/.test(source);
}

function testFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    return entry.isDirectory() ? testFiles(path) : entry.name.endsWith(".test.ts") ? [path] : [];
  });
}

test("a script stand-in without a Windows guard is caught", () => {
  assert.equal(lacksWindowsGuard("writeFileSync(gh, '#!/bin/sh\\nexit 0')"), true);
  assert.equal(lacksWindowsGuard("import { WITHOUT_POSIX } from './posix.ts'; '#!/bin/sh'"), false);
  assert.equal(lacksWindowsGuard("process.platform === 'win32'; '#!/bin/sh'"), false);
});

test("every app test that writes a #!/bin/sh stand-in skips on Windows", () => {
  const bare = testFiles(import.meta.dirname).filter((file) => !file.endsWith("posix-stand-ins.test.ts") && lacksWindowsGuard(readFileSync(file, "utf8")));
  assert.deepEqual(bare, [], "these tests write a #!/bin/sh stand-in with no Windows guard: pass `{ skip: WITHOUT_POSIX }` (import it from test/helpers/posix.ts) to their test() calls (#5441)");
});
