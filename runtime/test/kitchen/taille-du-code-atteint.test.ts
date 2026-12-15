// gates: compte runtime/src/ docs/runtime/README.md
// The core the kitchen reaches stays under 10,000 lines (#4777): from each entry point of the table of docs/runtime/README.md,
// the relative imports are followed with the rules of fermeture-des-imports.test.ts, and the lines of the reached files are summed.
// A provider adapter (`<service>/<provider>/` under ticket-store, code-host or engine) is outside that count and has its own ceiling (#5812).
import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { test } from "node:test";

const SRC = resolve(import.meta.dirname, "../../src");
const README = resolve(import.meta.dirname, "../../../docs/runtime/README.md");
const LIMIT = 10_000;
const ADAPTER_LIMIT = 1_500;
const SERVICES = ["ticket-store", "code-host", "engine"];

// The first cell of each row of the "Entry point" table: every backticked path, under runtime/src.
function entryPointsOf(readme: string, src: string): string[] {
  const rows = readme.split("\n").filter((line) => line.startsWith("|"));
  const header = rows.findIndex((row) => /^\|\s*Entry point\s*\|/.test(row));
  const body = header < 0 ? [] : rows.slice(header + 2);
  return body.flatMap((row) => [...(row.split("|")[1] ?? "").matchAll(/`([^`]+\.ts)`/g)].map((m) => resolve(src, m[1] as string)));
}

function reachedFrom(entries: string[]): Map<string, number> {
  const seen = new Map<string, number>();
  const todo = [...entries];
  while (todo.length) {
    const file = todo.pop() as string;
    if (seen.has(file) || !file.endsWith(".ts")) continue;
    const text = readFileSync(file, "utf8");
    seen.set(file, text.split("\n").length - (text.endsWith("\n") ? 1 : 0));
    for (const m of text.matchAll(/(?:from|import|new URL)\s*\(?\s*["'](\.[^"']+)["']|["']([\w.-]+\.ts)["']/g)) {
      const target = resolve(dirname(file), (m[1] ?? m[2]) as string);
      if (existsSync(target)) todo.push(target);
    }
  }
  return seen;
}

// The adapter a file belongs to ("code-host/github"), or null for a file of the core: only a folder `<service>/<provider>/` is an adapter.
function adapterOf(file: string, src: string): string | null {
  const [service, provider, ...rest] = file.slice(src.length + 1).split(/[\\/]/);
  return SERVICES.includes(service as string) && rest.length > 0 ? `${service}/${provider}` : null;
}

// Fails above the limit, printing the total and the biggest files; the adapters are not counted.
function checkSize(entries: string[], src: string, limit: number): void {
  const reached = new Map([...reachedFrom(entries)].filter(([file]) => adapterOf(file, src) === null));
  const total = [...reached.values()].reduce((a, b) => a + b, 0);
  const biggest = [...reached].sort((a, b) => b[1] - a[1]).slice(0, 10).map(([file, lines]) => `${lines} ${file.slice(src.length + 1).replaceAll("\\", "/")}`);
  assert.ok(total <= limit, `the reached code is ${total} lines, above ${limit}; the biggest files:\n${biggest.join("\n")}`);
}

test("the code reached from the README's entry points stays under 10,000 lines (#4777)", () => {
  const entries = [join(SRC, "kitchen/main.ts"), ...entryPointsOf(readFileSync(README, "utf8"), SRC)];
  assert.ok(entries.length >= 6, "kitchen/main.ts and the table's entry points");
  assert.ok(entries.every((entry) => existsSync(entry)), "every entry point of the table is a file of runtime/src");
  checkSize(entries, SRC, LIMIT);
});

// Fails when an adapter is above the limit, naming it with its total and its biggest files.
function checkAdapters(src: string, limit: number): void {
  const files = (dir: string): string[] => readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? files(join(dir, e.name)) : e.name.endsWith(".ts") ? [join(dir, e.name)] : []));
  const byAdapter = new Map<string, [string, number][]>();
  for (const file of files(src)) {
    const adapter = adapterOf(file, src);
    if (adapter === null) continue;
    const text = readFileSync(file, "utf8");
    byAdapter.set(adapter, [...(byAdapter.get(adapter) ?? []), [file.slice(src.length + 1).replaceAll("\\", "/"), text.split("\n").length - (text.endsWith("\n") ? 1 : 0)]]);
  }
  for (const [adapter, list] of byAdapter) {
    const total = list.reduce((a, [, n]) => a + n, 0);
    const biggest = list.sort((a, b) => b[1] - a[1]).slice(0, 10).map(([file, lines]) => `${lines} ${file}`);
    assert.ok(total <= limit, `the adapter ${adapter} is ${total} lines, above ${limit}; the biggest files:\n${biggest.join("\n")}`);
  }
}

test("each provider adapter stays under 1,500 lines (#5812)", () => {
  checkAdapters(SRC, ADAPTER_LIMIT);
});

test("an adapter is outside the core's count, has a ceiling of its own that names it, and any other file counts in the core (#5812)", () => {
  const dir = mkdtempSync(join(tmpdir(), "taille-"));
  const src = join(dir, "src");
  mkdirSync(join(src, "code-host/gitlab"), { recursive: true });
  writeFileSync(join(src, "main.ts"), 'import "./code-host/gitlab/a.ts";\nimport "./code-host/host.ts";\n');
  writeFileSync(join(src, "code-host/host.ts"), "export const h = 1;\n");
  writeFileSync(join(src, "code-host/gitlab/a.ts"), "export const a = 1;\n".repeat(60));
  checkSize([join(src, "main.ts")], src, 5);
  assert.throws(() => checkAdapters(src, 50), /the adapter code-host\/gitlab is 60 lines, above 50[\s\S]*60 code-host\/gitlab\/a\.ts/);
  writeFileSync(join(src, "code-host/ci.ts"), "export const c = 1;\n".repeat(60));
  writeFileSync(join(src, "main.ts"), 'import "./code-host/ci.ts";\n');
  assert.throws(() => checkSize([join(src, "main.ts")], src, 5), /is 61 lines, above 5/);
});

test("the check fails, with the total and the biggest files, when a file over the margin joins the reached set", () => {
  const dir = mkdtempSync(join(tmpdir(), "taille-"));
  mkdirSync(join(dir, "src"));
  const src = join(dir, "src");
  writeFileSync(join(src, "main.ts"), 'import "./small.ts";\n');
  writeFileSync(join(src, "small.ts"), "export const a = 1;\n");
  checkSize([join(src, "main.ts")], src, 100);
  writeFileSync(join(src, "small.ts"), 'import "./big.ts";\nexport const a = 1;\n');
  writeFileSync(join(src, "big.ts"), "export const b = 1;\n".repeat(101));
  assert.throws(() => checkSize([join(src, "main.ts")], src, 100), /is 104 lines, above 100[\s\S]*101 big\.ts/);
});

test("the entry points are read from the table's first column only", () => {
  const readme = "| Page | x |\n|---|---|\n| `no.ts` | y |\n\n| Entry point | Launched by |\n|---|---|\n| `a.ts`, `b/c.ts` | the kitchen `d.ts` |\n";
  assert.deepEqual(entryPointsOf(readme, "/s"), [resolve("/s", "a.ts"), resolve("/s", "b/c.ts")]);
});
