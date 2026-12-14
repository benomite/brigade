// The settings the kitchen applies, shown read-only under Settings: read on GitHub from the base branch, shown with their defaults.
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { readTheKitchenSettingsOfProject, shownKitchenSettings, type ReadOfKitchenSettings } from "../../runtime/src/shared/kitchen-settings-of-project.ts";
import { rowsOfKitchenSettings } from "../src/vue/kitchen-settings/kitchen-settings.js";
import { documentOfFakes } from "./helpers/document-of-fakes.ts";
import type { Fake } from "./helpers/false-vue.ts";

const b64 = (text: string) => ({ status: 200, data: { content: Buffer.from(text).toString("base64"), sha: "a" } });
const clientOf = (files: Record<string, string>, asked: string[] = []) => ({ lire: async (path: string) => (asked.push(path), path.replace(/^.*\/contents\//, "").replace(/\?.*$/, "") in files ? b64(files[path.replace(/^.*\/contents\//, "").replace(/\?.*$/, "")] as string) : { status: 404, data: {} }) }) as never;
const read = (files: Record<string, string>, asked: string[] = []) => readTheKitchenSettingsOfProject({ nom: "p", projet: {}, depotDe: async () => "o/p", brancheDe: () => "trunk", client: clientOf(files, asked) });
const text = (read: ReadOfKitchenSettings) => rowsOfKitchenSettings(documentOfFakes, shownKitchenSettings(read)).map((one) => (one as Fake).textContent).join("\n");

describe("the kitchen's settings under Settings", () => {
  test("a project with no .brigade/kitchen.json shows every setting at its default, read from its base branch", async () => {
    const asked: string[] = [];
    const seen = await read({}, asked);
    assert.deepEqual(asked, ["/repos/o/p/contents/.brigade/kitchen.json?ref=trunk", "/repos/o/p/contents/.claude/brigade/reseau?ref=trunk"]);
    const shown = text(seen);
    for (const line of ["default: none", "default: auto", "default: auto: the pass alone judges the screens", "default: Anthropic and GitHub only"]) assert.match(shown, new RegExp(line.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")));
    assert.equal((shown.match(/default: none/g) ?? []).length, 2);
  });

  test("a project that sets them shows its values, the design mode and its screens, and the hosts it opens", async () => {
    const seen = await read({ ".brigade/kitchen.json": '{"risk":["ci/"],"release":"chef","design":"chef","screens":["app/src/vue/"]}', ".claude/brigade/reseau": "# hosts\nregistry.npmjs.org\n" });
    const shown = text(seen);
    assert.match(shown, /ci\//);
    assert.match(shown, /chef: you approve every visible change/);
    assert.match(shown, /app\/src\/vue\//);
    assert.match(shown, /registry\.npmjs\.org/);
    assert.doesNotMatch(shown, /default:/);
  });

  test("a file the kitchen cannot read is one line, as the kitchen reports it", async () => {
    const shown = text(await read({ ".brigade/kitchen.json": "{ nope" }));
    assert.match(shown, /\.brigade\/kitchen\.json is not valid JSON: .*: nothing merges until it is fixed/);
    assert.doesNotMatch(shown, /default: none/);
  });

  test("a GitHub failure says so in one line", async () => {
    const seen = await readTheKitchenSettingsOfProject({ nom: "p", projet: {}, depotDe: async () => "o/p", brancheDe: () => null, client: { lire: async () => ({ status: 500, data: {} }) } as never });
    assert.ok("sans" in seen);
    assert.match(text(seen), /not reached/);
  });
});

describe("the window loads", () => {
  test("no file of the window (app/src/vue) imports a .ts file: the Electron window cannot run TypeScript", async () => {
    const { readdirSync, readFileSync } = await import("node:fs");
    const { join } = await import("node:path");
    const walk = (dir: string): string[] => readdirSync(dir, { withFileTypes: true }).flatMap((one) => (one.isDirectory() ? walk(join(dir, one.name)) : one.name.endsWith(".js") ? [join(dir, one.name)] : []));
    const bad = walk(new URL("../src/vue", import.meta.url).pathname).filter((file) => /^\s*(import|export)\b[^\n]*from\s+["'][^"']*\.ts["']/m.test(readFileSync(file, "utf8")));
    assert.deepEqual(bad, [], "bring plain strings from the main process instead; a JSDoc import() type is fine");
  });
});
