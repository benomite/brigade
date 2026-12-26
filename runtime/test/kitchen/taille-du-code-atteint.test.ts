// gates: compte runtime/src/ docs/runtime/README.md
// The core the kitchen reaches stays under LIMIT lines of code (#4777): from each entry point of the table of docs/runtime/README.md,
// the relative imports are followed with the rules of fermeture-des-imports.test.ts, and the code lines of the reached files are summed.
// A code line is counted after automatic formatting, without comments or blank lines (code-lines.ts, #5821): packing lines or
// shortening comments changes nothing, so the ceiling is met by deleting code.
// A provider adapter (`<service>/<provider>/` under ticket-store, code-host, engine or account) is outside that count and has its own ceiling (#5812).
import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { test } from "node:test";
import { codeLines, codeLinesOf } from "./code-lines.ts";

const SRC = resolve(import.meta.dirname, "../../src");
const README = resolve(import.meta.dirname, "../../../docs/runtime/README.md");
// A round number with room above the core: a delivery under it never edits this line, so two deliveries never conflict on it (#6210).
// Only a closing pass that deleted code lowers it; a delivery over it is red and deletes code, it does not raise it.
// #6405: 17,000 + the 319 lines of the second's role and hooks that moved from app/ to shared/second/ (the app's ceiling fell by the same).
const LIMIT = 17_319;
const ADAPTER_LIMIT = 2_400;
const SERVICES = ["ticket-store", "code-host", "engine", "account"];

// The first cell of each row of the "Entry point" table: every backticked path, under runtime/src.
function entryPointsOf(readme: string, src: string): string[] {
  const rows = readme.split("\n").filter((line) => line.startsWith("|"));
  const header = rows.findIndex((row) => /^\|\s*Entry point\s*\|/.test(row));
  const body = header < 0 ? [] : rows.slice(header + 2);
  return body.flatMap((row) => [...(row.split("|")[1] ?? "").matchAll(/`([^`]+\.ts)`/g)].map((m) => resolve(src, m[1] as string)));
}

function reachedFrom(entries: string[]): string[] {
  const seen = new Set<string>();
  const todo = [...entries];
  while (todo.length) {
    const file = todo.pop() as string;
    if (seen.has(file) || !file.endsWith(".ts")) continue;
    seen.add(file);
    for (const m of readFileSync(file, "utf8").matchAll(/(?:from|import|new URL)\s*\(?\s*["'](\.[^"']+)["']|["']([\w.-]+\.ts)["']/g)) {
      const target = resolve(dirname(file), (m[1] ?? m[2]) as string);
      if (existsSync(target)) todo.push(target);
    }
  }
  return [...seen];
}

// The adapter a file belongs to ("code-host/github"), or null for a file of the core: only a folder `<service>/<provider>/` is an adapter.
function adapterOf(file: string, src: string): string | null {
  const [service, provider, ...rest] = file.slice(src.length + 1).split(/[\\/]/);
  return SERVICES.includes(service as string) && rest.length > 0 ? `${service}/${provider}` : null;
}

// Fails above the limit, printing the total and the biggest files; the adapters are not counted.
async function checkSize(entries: string[], src: string, limit: number): Promise<void> {
  const reached = await codeLinesOf(reachedFrom(entries).filter((file) => adapterOf(file, src) === null));
  const total = [...reached.values()].reduce((a, b) => a + b, 0);
  const biggest = [...reached].sort((a, b) => b[1] - a[1]).slice(0, 10).map(([file, lines]) => `${lines} ${file.slice(src.length + 1).replaceAll("\\", "/")}`);
  assert.ok(total <= limit, `the reached code is ${total} code lines, ${total - limit} over the ceiling of ${limit}: delete code, never raise the ceiling; the biggest files:\n${biggest.join("\n")}`);
}

test("the code reached from the README's entry points stays under the ceiling", async () => {
  const entries = [join(SRC, "kitchen/main.ts"), ...entryPointsOf(readFileSync(README, "utf8"), SRC)];
  assert.ok(entries.length >= 6, "kitchen/main.ts and the table's entry points");
  assert.ok(entries.every((entry) => existsSync(entry)), "every entry point of the table is a file of runtime/src");
  await checkSize(entries, SRC, LIMIT);
});

// Fails when an adapter is above the limit, naming it with its total and its biggest files.
async function checkAdapters(src: string, limit: number): Promise<void> {
  const files = (dir: string): string[] => readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? files(join(dir, e.name)) : e.name.endsWith(".ts") ? [join(dir, e.name)] : []));
  const counts = await codeLinesOf(files(src).filter((file) => adapterOf(file, src) !== null));
  const byAdapter = new Map<string, [string, number][]>();
  for (const [file, lines] of counts) {
    const adapter = adapterOf(file, src) as string;
    byAdapter.set(adapter, [...(byAdapter.get(adapter) ?? []), [file.slice(src.length + 1).replaceAll("\\", "/"), lines]]);
  }
  for (const [adapter, list] of byAdapter) {
    const total = list.reduce((a, [, n]) => a + n, 0);
    const biggest = list.sort((a, b) => b[1] - a[1]).slice(0, 10).map(([file, lines]) => `${lines} ${file}`);
    assert.ok(total <= limit, `the adapter ${adapter} is ${total} code lines, above ${limit}; the biggest files:\n${biggest.join("\n")}`);
  }
}

test("each provider adapter stays under 2,400 lines of code (#5812, #5821)", async () => {
  await checkAdapters(SRC, ADAPTER_LIMIT);
});

// `n` statements, one code line each.
const lines = (name: string, n: number): string => Array.from({ length: n }, (_, i) => `export const ${name}${i} = ${i};\n`).join("");

test("an adapter is outside the core's count, has a ceiling of its own that names it, and any other file counts in the core (#5812)", async () => {
  const dir = mkdtempSync(join(tmpdir(), "taille-"));
  const src = join(dir, "src");
  mkdirSync(join(src, "code-host/gitlab"), { recursive: true });
  writeFileSync(join(src, "main.ts"), 'import "./code-host/gitlab/a.ts";\nimport "./code-host/host.ts";\n');
  writeFileSync(join(src, "code-host/host.ts"), "export const h = 1;\n");
  writeFileSync(join(src, "code-host/gitlab/a.ts"), lines("a", 60));
  await checkSize([join(src, "main.ts")], src, 5);
  await assert.rejects(checkAdapters(src, 50), /the adapter code-host\/gitlab is 60 code lines, above 50[\s\S]*60 code-host\/gitlab\/a\.ts/);
  writeFileSync(join(src, "code-host/ci.ts"), lines("c", 60));
  writeFileSync(join(src, "main.ts"), 'import "./code-host/ci.ts";\n');
  await assert.rejects(checkSize([join(src, "main.ts")], src, 5), /is 61 code lines, 56 over the ceiling of 5/);
});

test("the check fails, with the total and the biggest files, when a file over the margin joins the reached set", async () => {
  const dir = mkdtempSync(join(tmpdir(), "taille-"));
  mkdirSync(join(dir, "src"));
  const src = join(dir, "src");
  writeFileSync(join(src, "main.ts"), 'import "./small.ts";\n');
  writeFileSync(join(src, "small.ts"), "export const a = 1;\n");
  await checkSize([join(src, "main.ts")], src, 100);
  writeFileSync(join(src, "small.ts"), 'import "./big.ts";\nexport const a = 1;\n');
  writeFileSync(join(src, "big.ts"), lines("b", 101));
  await assert.rejects(checkSize([join(src, "main.ts")], src, 100), /is 104 code lines, 4 over the ceiling of 100[\s\S]*101 big\.ts/);
});

test("packing lines or removing comments changes the count by nothing; only deleting code lowers it (#5821)", async () => {
  const spread = `// A comment.
export const LIST = [
  // One.
  "alpha",
  // Two.
  "beta",
];

export function add(a: number, b: number): number {
  // Adds.
  return a + b;
}
`;
  const packed = 'export const LIST = ["alpha", "beta"]; export function add(a: number, b: number): number { return a + b; }\n';
  const deleted = 'export const LIST = ["alpha", "beta"];\n';
  assert.equal(await codeLines(spread), await codeLines(packed));
  assert.ok((await codeLines(deleted)) < (await codeLines(packed)));
});

test("the entry points are read from the table's first column only", () => {
  const readme = "| Page | x |\n|---|---|\n| `no.ts` | y |\n\n| Entry point | Launched by |\n|---|---|\n| `a.ts`, `b/c.ts` | the kitchen `d.ts` |\n";
  assert.deepEqual(entryPointsOf(readme, "/s"), [resolve("/s", "a.ts"), resolve("/s", "b/c.ts")]);
});
