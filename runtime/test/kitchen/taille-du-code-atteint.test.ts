// gates: compte runtime/src/ docs/runtime/README.md
// Each service of runtime/src stays under its own ceiling of code lines (#6443), and so does what a cook reads first: the entry
// points and the services' interfaces. A service over its ceiling is named, with its biggest files: the delivery deletes code in
// that service, it never raises the ceiling. A ceiling started at the service's size when it got one, plus a small margin.
// A code line is counted after automatic formatting, without comments or blank lines (code-lines.ts, #5821): packing lines or
// shortening comments changes nothing, so a ceiling is met by deleting code.
// A provider adapter (`<service>/<provider>/` under ticket-store, code-host, engine or account) is outside its service's count and
// has a ceiling of its own (#5812).
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { codeLines, codeLinesOf } from "./code-lines.ts";
import { entryPoints, filesUnder, INTERFACE, servicesOf, SRC } from "../services/services.ts";

// One line per service: a delivery that changes a service's size edits no other service's line.
// A new service gets a ceiling here at its size plus a small margin (2%, at least 20 lines, rounded up to ten).
const CEILINGS: Record<string, number> = {
  account: 30,
  ci: 520,
  closing: 590,
  "code-host": 320,
  design: 1440,
  engine: 240,
  epics: 1120,
  kitchen: 3590,
  launch: 1290,
  lock: 340,
  "main-runner-wait": 50,
  "max-connection": 420,
  relay: 490,
  "runner-wait": 70,
  "review-rounds": 50,
  "scenario-writer": 130,
  scenarios: 60,
  repositories: 1380,
  sandbox: 1050,
  shared: 3280,
  station: 710,
  supervision: 430,
  "project-engines": 70,
  "project-turn": 110,
  "ticket-store": 80,
  "token-report": 150,
  terminal: 650,
  tokens: 130,
  tools: 700,
  "trial-time": 80,
  update: 990,
  stations: 80,
  "worktree-setup": 180,
  wanted: 320,
};
// What a cook reads first: the entry points (`kitchen/main.ts` and the table of docs/runtime/README.md) and every interface.
const FIRST_READ_LIMIT = 1280;
const ADAPTER_LIMIT = 2_400;
const ADAPTED = ["ticket-store", "code-host", "engine", "account"];

// The adapter a file belongs to ("code-host/github"), or null: only a folder `<service>/<provider>/` of an adapted service is one.
function adapterOf(file: string): string | null {
  const [service, provider, ...rest] = file.split("/");
  return ADAPTED.includes(service as string) && rest.length > 0 ? `${service}/${provider}` : null;
}

// The code lines of each part (a service, or an adapter) of `src`, with its files.
async function partsOf(src: string): Promise<Map<string, [string, number][]>> {
  const files = filesUnder(src);
  const counts = await codeLinesOf(files.map((file) => join(src, file)));
  const parts = new Map<string, [string, number][]>();
  for (const file of files) {
    const part = adapterOf(file) ?? (file.split("/")[0] as string);
    parts.set(part, [...(parts.get(part) ?? []), [file, counts.get(join(src, file)) ?? 0]]);
  }
  return parts;
}

const totalOf = (files: [string, number][]) => files.reduce((sum, [, lines]) => sum + lines, 0);
const biggest = (files: [string, number][]) => [...files].sort((a, b) => b[1] - a[1]).slice(0, 10).map(([file, lines]) => `${lines} ${file}`).join("\n");

// Fails on the first service above its ceiling, naming it with its total and its biggest files.
export async function checkServices(src: string, ceilings: Record<string, number>): Promise<void> {
  for (const [part, files] of await partsOf(src)) {
    const ceiling = ceilings[part];
    if (part.includes("/") || ceiling === undefined) continue;
    const total = totalOf(files);
    assert.ok(total <= ceiling, `the service ${part} is ${total} code lines, ${total - ceiling} over its ceiling of ${ceiling}: delete code in ${part}, never raise its ceiling; its biggest files:\n${biggest(files)}`);
  }
}

// Fails when an adapter is above the limit, naming it with its total and its biggest files.
async function checkAdapters(src: string, limit: number): Promise<void> {
  for (const [part, files] of await partsOf(src)) {
    if (!part.includes("/")) continue;
    const total = totalOf(files);
    assert.ok(total <= limit, `the adapter ${part} is ${total} code lines, above ${limit}; the biggest files:\n${biggest(files)}`);
  }
}

// Fails when the entry points and the interfaces are above the limit, naming them by size.
async function checkFirstRead(src: string, entries: readonly string[], limit: number): Promise<void> {
  const read = [...entries, ...servicesOf(src).map((service) => `${service}/${INTERFACE}`)];
  const counts = await codeLinesOf(read.map((file) => join(src, file)));
  const files = read.map((file): [string, number] => [file, counts.get(join(src, file)) ?? 0]);
  const total = totalOf(files);
  assert.ok(total <= limit, `what a cook reads first (the entry points and the interfaces) is ${total} code lines, ${total - limit} over its ceiling of ${limit}: make an interface smaller, never raise the ceiling; the biggest:\n${biggest(files)}`);
}

test("every service has its own ceiling, and every ceiling a service", () => {
  const services = servicesOf(SRC);
  assert.deepEqual(services.filter((service) => CEILINGS[service] === undefined), [], "a new service gets its ceiling in CEILINGS: its size plus a small margin");
  assert.deepEqual(Object.keys(CEILINGS).filter((service) => !services.includes(service)), [], "a ceiling of a service that is gone: remove its line");
});

test("each service stays under its own ceiling of code lines (#6443)", async () => {
  await checkServices(SRC, CEILINGS);
});

test("what a cook reads first, the entry points and the interfaces, stays under its own ceiling (#6443)", async () => {
  await checkFirstRead(SRC, entryPoints(), FIRST_READ_LIMIT);
});

test("each provider adapter stays under 2,400 lines of code (#5812, #5821)", async () => {
  await checkAdapters(SRC, ADAPTER_LIMIT);
});

// `n` statements, one code line each.
const lines = (name: string, n: number): string => Array.from({ length: n }, (_, i) => `export const ${name}${i} = ${i};\n`).join("");

function tree(files: Record<string, string>): string {
  const src = join(mkdtempSync(join(tmpdir(), "taille-")), "src");
  for (const [file, text] of Object.entries(files)) {
    mkdirSync(join(src, file, ".."), { recursive: true });
    writeFileSync(join(src, file), text);
  }
  return src;
}

test("a service over its ceiling fails naming it, its total and its biggest files; its adapters count apart (#6443, #5812)", async () => {
  const src = tree({ "a/index.ts": lines("i", 2), "a/big.ts": lines("b", 30), "code-host/host.ts": lines("h", 3), "code-host/gitlab/x.ts": lines("g", 60) });
  await checkServices(src, { a: 32, "code-host": 3 });
  writeFileSync(join(src, "a/more.ts"), lines("m", 5));
  await assert.rejects(checkServices(src, { a: 32, "code-host": 3 }), /the service a is 37 code lines, 5 over its ceiling of 32: delete code in a, never raise its ceiling; its biggest files:\n30 a\/big\.ts\n5 a\/more\.ts\n2 a\/index\.ts/);
  await assert.rejects(checkAdapters(src, 50), /the adapter code-host\/gitlab is 60 code lines, above 50[\s\S]*60 code-host\/gitlab\/x\.ts/);
});

test("the entry points and the interfaces over their ceiling fail, naming the biggest", async () => {
  const src = tree({ "a/index.ts": lines("i", 4), "a/main.ts": lines("m", 3), "a/inner.ts": lines("n", 50), "b/index.ts": lines("j", 2) });
  await checkFirstRead(src, ["a/main.ts"], 9);
  await assert.rejects(checkFirstRead(src, ["a/main.ts"], 8), /what a cook reads first \(the entry points and the interfaces\) is 9 code lines, 1 over its ceiling of 8[\s\S]*4 a\/index\.ts\n3 a\/main\.ts\n2 b\/index\.ts$/);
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
