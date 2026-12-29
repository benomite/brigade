// The settings the kitchen applies, shown read-only under Settings: read on GitHub from the base branch, shown with their defaults.
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { fileURLToPath } from "node:url";
import { readTheKitchenSettingsOfProject, shownKitchenSettings, type ReadOfKitchenSettings } from "../../runtime/src/shared/kitchen-settings-of-project.ts";
import { changeTheSetting } from "../src/kitchen-settings-change.ts";
import { githubHost } from "../src/code-host/github.ts";
import { rowsOfKitchenSettings } from "../src/vue/kitchen-settings/kitchen-settings.js";
import { documentOfFakes } from "./helpers/document-of-fakes.ts";
import type { Fake } from "./helpers/false-vue.ts";

const b64 = (text: string) => ({ status: 200, data: { content: Buffer.from(text).toString("base64"), sha: "a" } });
const clientOf = (files: Record<string, string>, asked: string[] = []) => ({ lire: async (path: string) => (asked.push(path), path.replace(/^.*\/contents\//, "").replace(/\?.*$/, "") in files ? b64(files[path.replace(/^.*\/contents\//, "").replace(/\?.*$/, "")] as string) : { status: 404, data: {} }) }) as never;
const fileOf = (client: { lire: (path: string) => Promise<{ status: number; data: unknown }> }) => (repository: string, path: string, branch: string | null) => githubHost(repository, client.lire).file(path, branch);
const read = (files: Record<string, string>, asked: string[] = []) => readTheKitchenSettingsOfProject({ nom: "p", projet: {}, depotDe: async () => "o/p", brancheDe: () => "trunk", fichier: fileOf(clientOf(files, asked)) });
const text = (read: ReadOfKitchenSettings) => rowsOfKitchenSettings(documentOfFakes, shownKitchenSettings(read)).map((one) => (one as Fake).textContent).join("\n");

describe("the kitchen's settings under Settings", () => {
  test("a project with no .brigade/kitchen.json shows every setting at its default, read from its base branch", async () => {
    const asked: string[] = [];
    const seen = await read({}, asked);
    assert.deepEqual(asked, ["/repos/o/p/contents/.brigade/kitchen.json?ref=trunk", "/repos/o/p/contents/.brigade/tools.json?ref=trunk", "/repos/o/p/contents/.claude/brigade/reseau?ref=trunk", "/repos/o/p/contents/.claude/brigade/projet.json?ref=trunk"]);
    const shown = text(seen);
    for (const line of ["default: none", "default: Anthropic and GitHub only"]) assert.match(shown, new RegExp(line.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")));
    assert.equal((shown.match(/default: none/g) ?? []).length, 1);
    assert.doesNotMatch(shown, /risk|release|design|screens/);
  });

  test("a project that sets them shows its values, the design mode and its screens, and the hosts it opens", async () => {
    const seen = await read({ ".brigade/kitchen.json": '{"risk":["ci/"],"release":"chef","design":"chef","screens":["app/src/vue/"],"engines":["claude"],"stations":{"names":["paris-1"],"traits":["eu"]}}', ".brigade/tools.json": '{"tools":[{"name":"godot","command":"tools/godot.sh","hosts":["registry.npmjs.org"],"secret":"GODOT_TOKEN","capability":"export"},{"name":"lint","command":"tools/lint.sh","hosts":["lint.example.org"]}]}', ".claude/brigade/projet.json": '{"closer":{"calibration":{"model":"opus","effort":"high"},"maxRemovedLines":300}}' });
    const shown = text(seen);
    assert.match(shown, /stations\{"names":\["paris-1"\],"traits":\["eu"\]\}/);
    assert.match(shown, /ci\/ → none → the chef/);
    assert.match(shown, /every file → none → the chef/);
    assert.match(shown, /app\/src\/vue\/ → captures → the chef/);
    assert.match(shown, /3 of the reviews come from the old keys/);
    for (const row of ["risk", "release", "design", "screens"]) assert.ok(!shownKitchenSettings(seen).rows.some((one) => one.key === row));
    for (const part of [/godot: tools\/godot\.sh/, /registry\.npmjs\.org/, /secret: GODOT_TOKEN/, /capability: export/, /lint: tools\/lint\.sh/, /lint\.example\.org/]) assert.match(shown, part);
    assert.doesNotMatch(shown, /default:/);
  });

  test("a file with reviews shows each on one line: files, proof, judge; no line about old keys", async () => {
    const seen = await read({ ".brigade/kitchen.json": '{"reviews":[{"paths":["ci/"],"proof":null,"judge":"chef"},{"paths":[],"proof":"tests","judge":"pass"},{"paths":["docs/"],"judge":"alice"}]}' });
    const shown = shownKitchenSettings(seen);
    assert.deepEqual(shown.rows.filter((one) => one.name.startsWith("review ")).map((one) => [one.value, one.control]), [["ci/ → none → the chef", undefined], ["every file → tests → the pass", undefined], ["docs/ → none → alice", undefined]]);
    assert.doesNotMatch(shown.header ?? "", /old keys/);
  });

  test("each tool of the tools row is its own line, not one block with a line break the page collapses", async () => {
    const seen = await read({ ".brigade/tools.json": '{"tools":[{"name":"godot","command":"tools/godot.sh","hosts":["a.org"]},{"name":"lint","command":"tools/lint.sh","hosts":["b.org"]}]}' });
    const spans = rowsOfKitchenSettings(documentOfFakes, shownKitchenSettings(seen)).flatMap((one) => [one as Fake, ...(one as Fake).descendants()]).filter((one) => one.classList.contains("mono"));
    const godot = spans.filter((one) => /godot:/.test(one.textContent));
    const lint = spans.filter((one) => /lint:/.test(one.textContent));
    assert.equal(godot.length, 1);
    assert.equal(lint.length, 1);
    assert.doesNotMatch(godot[0]!.textContent, /lint/);
    assert.doesNotMatch(lint[0]!.textContent, /godot/);
  });

  test("a bad entry of the tools file shows its problem, the good ones stay; the old reseau file's hosts are shown too", async () => {
    const asked: string[] = [];
    const seen = await read({ ".brigade/tools.json": '{"tools":[{"name":"ok","command":"t.sh","hosts":["a.example.org"]},{"name":"bad","command":"t.sh","hosts":"x"}]}', ".claude/brigade/reseau": "legacy.example.org\n" }, asked);
    const shown = text(seen);
    assert.match(shown, /ok: t\.sh/);
    assert.match(shown, /tool 2 of `\.brigade\/tools\.json`: `hosts` must be a list/);
    assert.match(shown, /legacy\.example\.org/);
    assert.equal(asked.some((path) => path.includes("reseau")), true);
  });

  test("a project that only has the old reseau file shows its hosts and its problems, not \"Anthropic and GitHub only\"", async () => {
    const shown = text(await read({ ".claude/brigade/reseau": "# hosts\nregistry.npmjs.org\n*\n" }));
    assert.match(shown, /registry\.npmjs\.org/);
    assert.match(shown, /line 3 of `\.claude\/brigade\/reseau`/);
    assert.doesNotMatch(shown, /Anthropic and GitHub only/);
  });

  test("a project's ticket store and code host are shown, read-only: GitHub's when it declares nothing, a name no adapter serves an error (#5758)", async () => {
    for (const files of [{} as Record<string, string>, { ".brigade/kitchen.json": '{"ticketStore":"github","codeHost":"github"}' }]) {
      const shown = shownKitchenSettings(await read(files));
      assert.deepEqual(shown.rows.filter((one) => one.key === "ticketStore" || one.key === "codeHost").map((one) => [one.key, one.value, one.control]), [["ticketStore", "github", undefined], ["codeHost", "github", undefined]]);
      assert.match(text(await read(files)), /ticketStoregithub[\s\S]*codeHostgithub/);
    }
    const unserved = shownKitchenSettings(await read({ ".brigade/kitchen.json": '{"codeHost":"notion"}' }));
    assert.match(unserved.errors.join(" "), /"codeHost" is "notion": Brigade serves "github", "gitlab": nothing merges until it is fixed/);
  });

  test("the closer's settings of projet.json are shown, with their defaults when unset (#5719)", async () => {
    assert.match(text(await read({})), /closer\.calibration[\s\S]*default: no closing pass[\s\S]*closer\.maxRemovedLines[\s\S]*default: 500/);
    const set = text(await read({ ".claude/brigade/projet.json": '{"closer":{"calibration":{"model":"opus","effort":"high"},"maxRemovedLines":300}}' }));
    assert.match(set, /opus, high/);
    assert.match(set, /300/);
    assert.doesNotMatch(set, /no closing pass/);
  });

  test("a file the kitchen cannot read is one line, as the kitchen reports it", async () => {
    const shown = text(await read({ ".brigade/kitchen.json": "{ nope" }));
    assert.match(shown, /\.brigade\/kitchen\.json is not valid JSON: .*: nothing merges until it is fixed/);
    assert.doesNotMatch(shown, /default: none/);
  });

  test("a GitHub failure says so in one line", async () => {
    const seen = await readTheKitchenSettingsOfProject({ nom: "p", projet: {}, depotDe: async () => "o/p", brancheDe: () => null, fichier: async () => ({ status: 500, data: {} }) });
    assert.ok("sans" in seen);
    assert.match(text(seen), /not reached/);
  });
});

describe("the window loads", () => {
  test("no file of the window (app/src/vue) imports a .ts file: the Electron window cannot run TypeScript", async () => {
    const { readdirSync, readFileSync } = await import("node:fs");
    const { join } = await import("node:path");
    const walk = (dir: string): string[] => readdirSync(dir, { withFileTypes: true }).flatMap((one) => (one.isDirectory() ? walk(join(dir, one.name)) : one.name.endsWith(".js") ? [join(dir, one.name)] : []));
    const bad = walk(fileURLToPath(new URL("../src/vue", import.meta.url))).filter((file) => /^\s*(import|export)\b[^\n]*from\s+["'][^"']*\.ts["']/m.test(readFileSync(file, "utf8")));
    assert.deepEqual(bad, [], "bring plain strings from the main process instead; a JSDoc import() type is fine");
  });
});

// A change is proposed by a pull request: a fake GitHub that keeps a repository's files and a branch per proposal.
function github(files: Record<string, string>, { failAt }: { failAt?: string } = {}) {
  const requests: { method: string; path: string; body?: Record<string, unknown> }[] = [];
  const branches = new Map<string, Record<string, string>>();
  const client = {
    lire: async (path: string) => {
      const file = path.replace(/^.*\/contents\//, "").replace(/\?.*$/, "");
      if (path.includes("/git/ref/heads/")) return { status: 200, data: { object: { sha: "head" } } };
      return file in files ? b64(files[file] as string) : { status: 404, data: {} };
    },
    ecrire: async (method: string, path: string, body?: Record<string, unknown>) => {
      requests.push({ method, path, ...(body === undefined ? {} : { body }) });
      if (failAt !== undefined && path.endsWith(failAt)) return { status: 422, data: { message: "refused" } };
      if (path.endsWith("/git/refs")) return { status: 201, data: {} };
      if (path.includes("/contents/")) {
        branches.set(String(body?.branch), { ...files, [path.replace(/^.*\/contents\//, "")]: Buffer.from(String(body?.content), "base64").toString("utf8") });
        return { status: 201, data: {} };
      }
      if (path.endsWith("/pulls")) return { status: 201, data: { number: 7, html_url: "https://github.com/o/p/pull/7" } };
      return { status: 204, data: {} };
    },
  };
  return { client: client as never, requests, branches, merge: (branch: string) => Object.assign(files, branches.get(branch)) };
}
const propose = (client: never, change: unknown) => changeTheSetting({ nom: "p", projet: {}, depotDe: async () => "o/p", brancheDe: () => "trunk", client, changement: change });
const shownOf = async (files: Record<string, string>) => text(await read(files));

describe("a setting the kitchen applies is changed by a pull request", () => {
  const before = '{"risk":["ci/"],"design":"auto","screens":["a/"],"extra":{"kept":1}}';

  test("each setting opens one pull request changing its file only, the keys the screen does not show kept", async () => {
    for (const [change, key, value] of [
      [{ key: "design", value: "chef" }, "design", "chef"],
      [{ key: "release", value: "chef" }, "release", "chef"],
      [{ key: "screens", value: ["app/", "web/"] }, "screens", ["app/", "web/"]],
      [{ key: "risk", value: [] }, "risk", []],
    ] as const) {
      const fake = github({ ".brigade/kitchen.json": before });
      const rendered = await propose(fake.client, change);
      assert.ok("pr" in rendered, JSON.stringify(rendered));
      assert.equal(rendered.pr, "https://github.com/o/p/pull/7");
      const written = fake.requests.filter(({ path }) => path.includes("/contents/"));
      assert.equal(written.length, 1);
      assert.match(written[0]!.path, /\/contents\/\.brigade\/kitchen\.json$/);
      assert.equal(written[0]!.body?.sha, "a");
      const file = JSON.parse(Buffer.from(String(written[0]!.body?.content), "base64").toString());
      assert.deepEqual(file[key], value);
      assert.deepEqual(file.extra, { kept: 1 });
      assert.equal(fake.requests.find(({ path }) => path.endsWith("/pulls"))?.body?.base, "trunk");
    }
  });

  test("a project without .brigade/kitchen.json gets it created, with the one key", async () => {
    const fake = github({});
    assert.ok("pr" in (await propose(fake.client, { key: "design", value: "chef" })));
    const written = fake.requests.find(({ path }) => path.includes("/contents/"))!;
    assert.equal("sha" in written.body!, false);
    assert.deepEqual(JSON.parse([...fake.branches.values()][0]![".brigade/kitchen.json"]!), { design: "chef" });
  });

  test("until the pull request is merged the tab shows the base branch's value; once merged, the new one", async () => {
    const files = { ".brigade/kitchen.json": '{"design":"auto"}' };
    const fake = github(files);
    assert.match(await shownOf(files), /default: none/);
    await propose(fake.client, { key: "design", value: "chef" });
    assert.match(await shownOf(files), /default: none/);
    fake.merge([...fake.branches.keys()][0]!);
    const merged = await shownOf(files);
    assert.match(merged, /every file → captures → the chef/);
    assert.doesNotMatch(merged, /default: none/);
  });

  test("the row says it was proposed and links the pull request, and its control offers the value in force", () => {
    const shown = shownKitchenSettings({ settings: { reviews: [] }, tools: { tools: [], legacyHosts: [], problems: [] }, closer: { calibration: null, maxRemovedLines: null }, branche: "trunk" });
    shown.rows.push({ name: "design", key: "design", value: "auto", does: "", problems: [], control: { kind: "choice", options: ["auto", "chef"], current: "auto" } });
    const opened: string[] = [];
    const rows = rowsOfKitchenSettings(documentOfFakes, shown, { etats: new Map([["design", { pr: "https://github.com/o/p/pull/7", numero: 7 }]]), ouvrir: (url) => opened.push(url) });
    const design = rows.find((one) => (one as Fake).dataset.cle === "design") as Fake;
    assert.match(design.textContent, /proposed as a pull request|proposed in/);
    assert.match(design.textContent, /pull request #7/);
    assert.deepEqual(shown.rows.find(({ key }) => key === "design")!.control, { kind: "choice", options: ["auto", "chef"], current: "auto" });
  });

  test("a value the kitchen would refuse is refused naming why, and no pull request is opened", async () => {
    for (const [change, why, files] of [
      [{ key: "screens", value: "app/" }, /"screens" must be a list of paths/, {}],
      [{ key: "design", value: "maybe" }, /"design" must be "auto" or "chef"/, {}],
      [{ key: "reseau", value: ["registry.npmjs.org"] }, /names no setting/, {}],
      [{ key: "risk", value: ["ci/", ""] }, /empty entry/, {}],
      [{ key: "nope", value: "x" }, /names no setting/, {}],
      [{ key: "design", value: "chef" }, /cannot be changed until it is fixed: /, { ".brigade/kitchen.json": "{ nope" }],
      [{ key: "design", value: "chef" }, /design already says so/, { ".brigade/kitchen.json": '{"design":"chef"}' }],
    ] as const) {
      const fake = github({ ...files });
      const rendered = await propose(fake.client, change);
      assert.ok("refus" in rendered, JSON.stringify(rendered));
      assert.match(rendered.refus, /^nothing was proposed: /);
      assert.match(rendered.refus, why);
      assert.deepEqual(fake.requests, []);
    }
  });

  test("a step GitHub refuses opens no pull request and removes the branch it made", async () => {
    const fake = github({}, { failAt: "/contents/.brigade/kitchen.json" });
    const rendered = await propose(fake.client, { key: "design", value: "chef" });
    assert.ok("refus" in rendered);
    assert.ok(fake.requests.some(({ method, path }) => method === "DELETE" && path.includes("/git/refs/heads/brigade/")));
    assert.ok(!fake.requests.some(({ path }) => path.endsWith("/pulls")));
  });
});

describe("a review whose proof tool the project does not declare (#6107)", () => {
  test("its row says which tool is missing and what to add; declared, it says nothing", async () => {
    const kitchen = '{"reviews":[{"paths":["scenes/"],"proof":"captures","judge":"chef"}]}';
    const [row] = shownKitchenSettings(await read({ ".brigade/kitchen.json": kitchen })).rows.filter((one) => one.name === "review 1");
    assert.match(row?.problems.join(" ") ?? "", /“capture”.*declares no such tool.*Add “capture” there/);
    const declared = await read({ ".brigade/kitchen.json": kitchen, ".brigade/tools.json": '{"tools":[{"name":"capture","command":"tools/capture.sh","hosts":[]}]}' });
    assert.deepEqual(shownKitchenSettings(declared).rows.find((one) => one.name === "review 1")?.problems, []);
  });
});
