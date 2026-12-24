// The demonstration project (`docs/demo-project/`: a C library, `make`, its own CI config and declarations) and the work a cook does on it
// in the tests: a ticket asks for `wrap`, the first attempt uses C's `%` (negative for a negative value), the fix follows the failed test's line.
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import type { CiVerdict } from "./fake-gitlab.ts";

export const DEMO = resolve(import.meta.dirname, "../../../docs/demo-project");
export const EXECUTABLE = [".claude/brigade/worktree-setup.sh", "tools/proof.sh"];
export const TICKET = { title: "Add wrap(value, size): the value held in 0..size-1, a negative one too", body: "`wrap(7, 5)` is 2, `wrap(-1, 5)` is 4. Add it to the library, with its test." };

const HEADER = "#ifndef WRAP_H\n#define WRAP_H\n\n/* The value held in 0..size-1: wrap(-1, 5) is 4. */\nint wrap(int value, int size);\n\n#endif\n";
const TEST = '#include "check.h"\n#include "wrap.h"\n\nint main(void) {\n    CHECK_EQ(wrap(7, 5), 2);\n    CHECK_EQ(wrap(-1, 5), 4);\n    return CHECK_DONE();\n}\n';
const body = (expression: string) => `#include "wrap.h"\n\nint wrap(int value, int size) {\n    return ${expression};\n}\n`;
export const FIRST_ATTEMPT = { "src/wrap.h": HEADER, "src/wrap.c": body("value % size"), "test/test_wrap.c": TEST };
export const FIX = { "src/wrap.c": body("((value % size) + size) % size") };

// Writes `files` under `dir`.
export function lay(dir: string, files: Record<string, string>) {
  for (const [path, text] of Object.entries(files)) { mkdirSync(dirname(join(dir, path)), { recursive: true }); writeFileSync(join(dir, path), text); }
}

// The project's CI, as the host's runner would report it for `make test` where there is no C compiler: the one check of the test that fails with the first attempt, in the line the test program prints.
export function standInCi(read: (path: string) => string | null): CiVerdict {
  const code = read("src/wrap.c"), test = read("test/test_wrap.c");
  if (code === null || test === null || !code.includes("return value % size;")) return { ok: true, trace: "$ make test\nok test/test_clamp.c\n" };
  const line = test.split("\n").findIndex((one) => one.includes("wrap(-1, 5)")) + 1;
  return { ok: false, trace: `$ make test\ncc -std=c99 -Wall -Wextra -Isrc -Itest test/test_wrap.c build/libdemo.a -o build/test_wrap\nFAIL test/test_wrap.c:${line}: wrap(-1, 5) expected 4, got -1\nmake: *** [Makefile:20: test] Error 1\nERROR: Job failed: exit code 2\n` };
}
