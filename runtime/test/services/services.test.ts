// runtime/src reads like a wiki (#6443): one folder per service, one interface per service (`<service>/index.ts`, its exports
// named alone, no comment), no service importing another's internal files, and entry points that call services by
// their interface only, so a cook reads the entry point and the interfaces it names to know how the program works.
import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { boundaryBreaches, commentProblems, entryPoints, entryPointsOf, importsOf, interfaceProblems, loadedBy, servicesOf, SRC } from "./services.ts";
import { ROOT, unreachedExports } from "./reached.ts";

function tree(files: Record<string, string>): string {
  const src = join(mkdtempSync(join(tmpdir(), "services-")), "src");
  for (const [file, text] of Object.entries(files)) {
    mkdirSync(dirname(join(src, file)), { recursive: true });
    writeFileSync(join(src, file), text);
  }
  return src;
}

const INTERFACE_OF_A = 'export {\n  one,\n} from "./one.ts";\n';

test("runtime/src holds one folder per service, each with its interface, and no file loose at its root", () => {
  assert.ok(servicesOf(SRC).length >= 10, servicesOf(SRC).join(", "));
  assert.deepEqual(interfaceProblems(SRC), []);
});

test("no service imports another service's internal files, and every entry point imports interfaces only", () => {
  const entries = entryPoints();
  assert.ok(entries.includes("kitchen/main.ts") && entries.length >= 6, entries.join(", "));
  assert.deepEqual(entries.filter((entry) => !existsSync(join(SRC, entry))), [], "every entry point of docs/runtime/README.md is a file of runtime/src");
  assert.deepEqual(boundaryBreaches(SRC, entries), []);
});

test("the station's other programs (gates, update, hooks, relay, Max connection) load none of the kitchen's files", () => {
  const kitchen = ["kitchen", "supervision", "epics", "ci", "repositories", "design", "launch", "ticket-store", "code-host"];
  const programs = entryPoints().filter((entry) => entry !== "kitchen/main.ts");
  assert.ok(programs.length >= 5, programs.join(", "));
  for (const program of programs) {
    const loaded = loadedBy(SRC, program);
    assert.deepEqual(loaded.filter((file) => kitchen.some((service) => file.startsWith(`${service}/`))), [], `${program} loads the kitchen: a service it imports imports one of ${kitchen.join(", ")}; import a type with \`import type\`, or move what it needs to a service of its own`);
  }
});

test("what a program loads skips the imports of types only, which nothing loads", () => {
  const src = tree({ "a/main.ts": 'import type { T } from "../b/index.ts";\nimport { u } from "../c/index.ts";\n', "b/index.ts": "", "c/index.ts": 'export type {\n  V,\n} from "./v.ts";\nexport {\n  u,\n} from "./u.ts";\n', "c/u.ts": "", "c/v.ts": "" });
  assert.deepEqual(loadedBy(src, "a/main.ts"), ["a/main.ts", "c/index.ts", "c/u.ts"]);
});

test("no file of runtime/src holds a comment or commented-out code: the code is its own documentation", async () => {
  assert.deepEqual(await commentProblems(SRC), []);
});

test("a line comment, a block comment and commented-out code each fail, naming the file and the line, but a // in a string does not", async () => {
  const src = tree({ "a/index.ts": INTERFACE_OF_A, "a/one.ts": 'export const one = "https://example.org";\nconst two = 2; // why two\n/* why three */\n// const four = 4;\n' });
  const problems = await commentProblems(src);
  assert.deepEqual(problems.map((problem) => problem.split(" ")[0]), ["a/one.ts:2", "a/one.ts:3", "a/one.ts:4"]);
  assert.match(problems[0] as string, /holds a comment: the code is its own documentation, so rename, type or split what the comment explains, put its why in the test that guards it, and delete commented-out code/);
});

test("every export of runtime/src is reached by code, and every name of an interface by another service or an entry point", () => {
  assert.deepEqual(unreachedExports(ROOT, entryPoints()), []);
});

test("an export only tests name, one nothing names, and an interface's name no other service uses each fail, naming the file", () => {
  const src = tree({
    "a/index.ts": 'export {\n  one,\n  two,\n  three as third,\n} from "./one.ts";\n',
    "a/one.ts": "export const one = 1, two = 2, three = 3;\nexport function four() {}\nexport function five() {}\nfive();\n",
    "a/one.test.ts": "four();\n",
    "b/index.ts": 'export {\n  seven,\n} from "./seven.ts";\n',
    "b/seven.ts": 'import { one, third } from "../a/index.ts";\nexport const seven = one + third;\n',
    "b/main.ts": 'import { seven } from "./index.ts";\nconsole.log(seven);\n',
  });
  const root = dirname(src);
  mkdirSync(join(root, "runtime"));
  renameSync(src, join(root, "runtime/src"));
  assert.deepEqual(unreachedExports(root, ["b/main.ts"]), [
    "a/one.ts:2 exports four, which no code reaches: delete it, with what exists only for it",
    "a/index.ts offers two, which no other service and no entry point uses: take it out of the interface",
  ]);
  mkdirSync(join(root, "app/src"), { recursive: true });
  writeFileSync(join(root, "app/src/reader.ts"), "two;\n");
  assert.deepEqual(unreachedExports(root, ["b/main.ts"]), ["a/one.ts:2 exports four, which no code reaches: delete it, with what exists only for it"], "the app reads the code it shares with the runtime");
});

test("the project's CLAUDE.md says the code is its own documentation: no comments, no commented-out code, no dead or outdated code", () => {
  const claude = readFileSync(join(ROOT, "CLAUDE.md"), "utf8");
  assert.match(claude, /^## The code is its own documentation\n\nNo comments, no commented-out code, no dead or outdated code/m);
});

test("a service importing another's internal file fails, naming the file, the import and how to fix it", () => {
  const src = tree({ "a/index.ts": INTERFACE_OF_A, "a/one.ts": "export const one = 1;\n", "b/index.ts": 'export {\n  two,\n} from "./two.ts";\n', "b/two.ts": 'import { one } from "../a/one.ts";\nimport { type X } from "../a/index.ts";\nexport const two = one;\n' });
  assert.deepEqual(boundaryBreaches(src), ["b/two.ts imports a/one.ts, internal to the service a: import it from a/index.ts"]);
  writeFileSync(join(src, "b/two.ts"), 'import { one } from "../a/index.ts";\nexport const two = one;\n');
  assert.deepEqual(boundaryBreaches(src), []);
});

test("an entry point that imports an internal file, even of its own service, fails, naming it", () => {
  const src = tree({ "a/index.ts": INTERFACE_OF_A, "a/one.ts": "export const one = 1;\n", "a/main.ts": 'import { one } from "./one.ts";\nconsole.log(one);\n' });
  assert.deepEqual(boundaryBreaches(src, ["a/main.ts"]), ["a/main.ts is an entry point and imports a/one.ts: an entry point calls services by their interface only, so import it from a/index.ts"]);
  assert.deepEqual(boundaryBreaches(src), [], "another file of the service imports its internals freely");
});

test("a loose file, a service without its interface and code in an interface fail, each named", () => {
  const src = tree({ "loose.ts": "", "a/index.ts": 'export {\n  one,\n  two,\n} from "./one.ts";\nexport const three = 3;\n', "a/one.ts": "export const one = 1, two = 2;\n", "b/two.ts": "" });
  assert.deepEqual(interfaceProblems(src), [
    "loose.ts is loose at the root of runtime/src: move it into the folder of its service",
    "a/index.ts holds more than its exports: export const three = 3; — an interface only re-exports its service's files (`export {` … `} from \"./file.ts\";`)",
    "the service b has no interface: write b/index.ts, the exports of its files that other services use",
  ]);
  assert.deepEqual(interfaceProblems(tree({ "a/index.ts": 'export {\n  one,\n} from "../b/one.ts";\n' })), ['a/index.ts holds more than its exports: } from "../b/one.ts"; — an interface only re-exports its service\'s files (`export {` … `} from "./file.ts";`)']);
  assert.deepEqual(interfaceProblems(tree({ "a/index.ts": INTERFACE_OF_A, "a/one.ts": "" })), []);
});

test("the imports read are the static ones, the re-exports and the dynamic ones, of relative paths only", () => {
  const src = tree({ "a/x.ts": 'import { a } from "./y.ts"; import type { B } from "../b/index.ts";\nexport {\n  c,\n} from "../c/z.ts";\nimport "../d/side.ts";\nconst e = await import("../e/index.ts");\nimport { f } from "node:fs";\n// import { g } from "../g/x.ts";\n' });
  assert.deepEqual(importsOf(src, "a/x.ts"), ["a/y.ts", "b/index.ts", "c/z.ts", "d/side.ts", "e/index.ts"]);
});

test("the entry points are read from the table's first column only", () => {
  const readme = "| Page | x |\n|---|---|\n| `no.ts` | y |\n\n| Entry point | Launched by |\n|---|---|\n| `a.ts`, `b/c.ts` | the kitchen `d.ts` |\n";
  assert.deepEqual(entryPointsOf(readme), ["a.ts", "b/c.ts"]);
});

test("the cook starts from the entry points and the interfaces, in words that hold for any project, and Brigade's runtime page names its own (#6443)", () => {
  const root = join(SRC, "../..");
  const cook = readFileSync(join(root, "agents/kitchen/cook.md"), "utf8");
  const line = cook.split("\n").find((one) => one.includes("points d'entrée")) ?? "";
  assert.match(line, /pars des points d'entrée et des interfaces de services que le projet nomme \(son `CLAUDE\.md`, sa doc\)/);
  assert.match(line, /n'ouvre l'intérieur d'un service que si ton ticket le touche/);
  assert.doesNotMatch(line, /runtime|index\.ts|TypeScript|Node|GitHub/, "the cook's prompt serves every project: it names no file, language, tool or host");
  assert.match(readFileSync(join(root, "CLAUDE.md"), "utf8"), /To read: `docs\/runtime\/README\.md`/, "Brigade's CLAUDE.md sends its cooks to the runtime's page, which names the entry points and the interfaces");
  assert.match(readFileSync(join(root, "docs/runtime/README.md"), "utf8").replace(/\s+/g, " "), /\*\*Read an entry point and the interfaces it names first\*\*[^|]*Open a service's internal files only when your ticket touches that service\./);
});
