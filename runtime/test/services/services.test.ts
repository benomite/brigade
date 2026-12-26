// runtime/src reads like a wiki (#6443): one folder per service, one interface per service (`<service>/index.ts`, each export
// with one line saying what it does), no service importing another's internal files, and entry points that call services by
// their interface only, so a cook reads the entry point and the interfaces it names to know how the program works.
import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { boundaryBreaches, entryPoints, entryPointsOf, importsOf, interfaceProblems, loadedBy, servicesOf, SRC } from "./services.ts";

function tree(files: Record<string, string>): string {
  const src = join(mkdtempSync(join(tmpdir(), "services-")), "src");
  for (const [file, text] of Object.entries(files)) {
    mkdirSync(dirname(join(src, file)), { recursive: true });
    writeFileSync(join(src, file), text);
  }
  return src;
}

const INTERFACE_OF_A = '// The service a.\nexport {\n  one, // What one does, in a line.\n} from "./one.ts";\n';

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
  const src = tree({ "a/main.ts": 'import type { T } from "../b/index.ts";\nimport { u } from "../c/index.ts";\n', "b/index.ts": "", "c/index.ts": '// The service c.\nexport type {\n  V, // The kitchen\'s "V", a type.\n} from "./v.ts";\nexport {\n  u, // The kitchen\'s "u": see https://example.com.\n} from "./u.ts";\n', "c/u.ts": "", "c/v.ts": "" });
  assert.deepEqual(loadedBy(src, "a/main.ts"), ["a/main.ts", "c/index.ts", "c/u.ts"]);
});

test("a service importing another's internal file fails, naming the file, the import and how to fix it", () => {
  const src = tree({ "a/index.ts": INTERFACE_OF_A, "a/one.ts": "export const one = 1;\n", "b/index.ts": '// The service b.\nexport {\n  two, // What two does, in a line.\n} from "./two.ts";\n', "b/two.ts": 'import { one } from "../a/one.ts";\nimport { type X } from "../a/index.ts";\nexport const two = one;\n' });
  assert.deepEqual(boundaryBreaches(src), ["b/two.ts imports a/one.ts, internal to the service a: import it from a/index.ts, where each export has one line saying what it does"]);
  writeFileSync(join(src, "b/two.ts"), 'import { one } from "../a/index.ts";\nexport const two = one;\n');
  assert.deepEqual(boundaryBreaches(src), []);
});

test("an entry point that imports an internal file, even of its own service, fails, naming it", () => {
  const src = tree({ "a/index.ts": INTERFACE_OF_A, "a/one.ts": "export const one = 1;\n", "a/main.ts": 'import { one } from "./one.ts";\nconsole.log(one);\n' });
  assert.deepEqual(boundaryBreaches(src, ["a/main.ts"]), ["a/main.ts is an entry point and imports a/one.ts: an entry point calls services by their interface only, so import it from a/index.ts"]);
  assert.deepEqual(boundaryBreaches(src), [], "another file of the service imports its internals freely");
});

test("a loose file, a service without its interface, an export with no line and code in an interface fail, each named", () => {
  const src = tree({ "loose.ts": "", "a/index.ts": '// The service a.\nexport {\n  one,\n  two, // What two does, in a line.\n} from "./one.ts";\nexport const three = 3;\n', "a/one.ts": "export const one = 1, two = 2;\n", "b/two.ts": "" });
  assert.deepEqual(interfaceProblems(src), [
    "loose.ts is loose at the root of runtime/src: move it into the folder of its service",
    "a/index.ts: one, has no line saying what it does: write it after the export, as a comment",
    "a/index.ts holds more than its exports: export const three = 3; — an interface only re-exports its service's files (`export { a, // what a does` … `} from \"./file.ts\";`)",
    "the service b has no interface: write b/index.ts, one line per export saying what it does",
  ]);
  assert.deepEqual(interfaceProblems(tree({ "a/index.ts": '// The service a.\nexport {\n  one, // What one does, in a line.\n} from "../b/one.ts";\n' })), ['a/index.ts holds more than its exports: } from "../b/one.ts"; — an interface only re-exports its service\'s files (`export { a, // what a does` … `} from "./file.ts";`)']);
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
