// Colors and order through look-<id>.json (#5367): two devices, a fake GitHub, fictional data.
import assert from "node:assert/strict";
import { test } from "node:test";
import { READ_EVERY_MS, sharedList, type Reading, type Transport } from "../src/shared-list/gist.ts";
import { lookSync, orderApplied, type OfTheBar } from "../src/shared-list/look-sync.ts";

const IDS: Record<string, string> = { "acme/alpha": "1001", "acme/beta": "1002", "acme/gamma": "1003" };

function fakeGitHub() {
  const files = new Map<string, string>([["brigade.json", JSON.stringify({ format: 1, marker: "brigade-shared-list" })]]);
  const state = { offline: false, noGist: false, creates: 0, reads: 0, updates: [] as string[][] };
  const fail = () => {
    if (state.offline) throw new Error("GitHub cannot be reached");
  };
  const transport = (): Transport => ({
    async list() {
      fail();
      if (state.noGist) return [];
      return [{ id: "9", createdAt: "2026-12-01T10:00:00Z", fileNames: [...files.keys()] }];
    },
    async read(_id, etag): Promise<Reading | null> {
      fail();
      state.reads++;
      const tag = JSON.stringify([...files]);
      return etag === tag ? { notModified: true } : { files: Object.fromEntries(files), etag: tag };
    },
    async create() {
      state.creates++;
      return "9";
    },
    async update(_id, changed) {
      fail();
      state.updates.push(Object.keys(changed));
      for (const [name, text] of Object.entries(changed)) files.set(name, text);
    },
  });
  return { files, state, transport };
}

function device(github: ReturnType<typeof fakeGitHub>, bar: OfTheBar[]) {
  const time = { now: 0 };
  const sync = lookSync({ list: sharedList({ transport: github.transport(), now: () => time.now, quotaPause: () => false }), idOf: async (repository) => IDS[repository] ?? null });
  return { bar, sync, next: () => (time.now += READ_EVERY_MS + 1) };
}
const project = (name: string, tab: string, accent: string): OfTheBar => ({ name, repository: `acme/${name}`, colors: { onglet: tab, accent } });
const bar = () => [project("alpha", "#111111", "#222222"), project("beta", "#333333", "#444444"), project("gamma", "#555555", "#666666")];

test("a color change on device A shows on device B at its next reading", async () => {
  const github = fakeGitHub();
  const a = device(github, bar());
  const b = device(github, bar());
  await a.sync.change(a.bar);
  await b.sync.pull(b.bar);
  a.bar[0] = project("alpha", "#aa0000", "#222222");
  await a.sync.change(a.bar);
  b.next();
  const applied = await b.sync.pull(b.bar);
  assert.deepEqual(applied?.colors.get("alpha"), { onglet: "#aa0000", accent: "#222222" });
});

test("an order change on device A shows on device B at its next reading", async () => {
  const github = fakeGitHub();
  const a = device(github, bar());
  const b = device(github, bar());
  await a.sync.change(a.bar);
  await b.sync.pull(b.bar);
  a.bar.reverse();
  await a.sync.change(a.bar);
  b.next();
  assert.deepEqual((await b.sync.pull(b.bar))?.order, ["gamma", "beta", "alpha"]);
});

test("a color change writes only look-<id>.json, with colors and a rank and nothing else", async () => {
  const github = fakeGitHub();
  const a = device(github, bar());
  await a.sync.change(a.bar);
  github.state.updates.length = 0;
  a.bar[1] = project("beta", "#00ff00", "#444444");
  await a.sync.change(a.bar);
  assert.deepEqual(github.state.updates, [["look-1002.json"]]);
  assert.deepEqual(JSON.parse(github.files.get("look-1002.json")!), { colors: ["#00ff00", "#444444"], rank: 1 });
  assert.deepEqual([...github.files.keys()].filter((name) => name.startsWith("project-") || name.startsWith("station-")), []);
  assert.doesNotMatch(JSON.stringify([...github.files]), /alpha|beta|gamma|acme/);
});

test("a change made offline reaches the gist once GitHub can be reached again", async () => {
  const github = fakeGitHub();
  const a = device(github, bar());
  await a.sync.change(a.bar);
  github.state.offline = true;
  a.bar[2] = project("gamma", "#abcdef", "#666666");
  await a.sync.change(a.bar);
  assert.equal(a.sync.waiting(), 1);
  assert.equal(github.files.has("look-1003.json"), false);
  github.state.offline = false;
  a.next();
  await a.sync.pull(a.bar);
  assert.deepEqual(JSON.parse(github.files.get("look-1003.json")!).colors, ["#abcdef", "#666666"]);
  assert.equal(a.sync.waiting(), 0);
});

test("a local change waiting offline wins over what an older gist holds", async () => {
  const github = fakeGitHub();
  const a = device(github, bar());
  await a.sync.change(a.bar);
  const b = device(github, bar());
  await b.sync.change(b.bar);
  github.state.offline = true;
  b.bar[0] = project("alpha", "#0000ff", "#222222");
  await b.sync.change(b.bar);
  github.state.offline = false;
  b.next();
  const applied = await b.sync.pull(b.bar);
  assert.equal(applied?.colors.has("alpha"), false);
  assert.deepEqual(JSON.parse(github.files.get("look-1001.json")!).colors, ["#0000ff", "#222222"]);
});

test("a project the gist has no look for keeps its colors here, and its look is written for the others", async () => {
  const github = fakeGitHub();
  const b = device(github, bar());
  const applied = await b.sync.pull(b.bar);
  assert.equal(applied?.colors.size, 0);
  assert.deepEqual(applied?.order, ["alpha", "beta", "gamma"]);
  assert.deepEqual(JSON.parse(github.files.get("look-1001.json")!), { colors: ["#111111", "#222222"], rank: 0 });
});

test("a project with no repository, or an unreadable ID, writes nothing", async () => {
  const github = fakeGitHub();
  const a = device(github, [{ name: "local", colors: { onglet: "#111111", accent: "#222222" } }, project("alpha", "#111111", "#222222")]);
  await a.sync.change(a.bar);
  a.bar[0] = { name: "local", colors: { onglet: "#999999", accent: "#222222" } };
  await a.sync.change(a.bar);
  assert.deepEqual(github.state.updates, []);
});

test("orderApplied: looked projects take the places looked projects hold; the others stay", () => {
  assert.deepEqual(orderApplied(["a", "x", "b", "c"], new Map([["a", 2], ["b", 0], ["c", 1]])), ["b", "x", "c", "a"]);
  assert.deepEqual(orderApplied(["a", "b"], new Map()), ["a", "b"]);
});

test("applying a two-color look read from the gist writes nothing back, even through its intermediate states", async () => {
  const github = fakeGitHub();
  const a = device(github, bar());
  const b = device(github, bar());
  await a.sync.change(a.bar);
  await b.sync.change(b.bar);
  await b.sync.pull(b.bar);
  a.bar[0] = project("alpha", "#aa0000", "#bb0000");
  await a.sync.change(a.bar);
  b.next();
  const applied = (await b.sync.pull(b.bar))!;
  const updates = github.state.updates.length;
  // B applies one color at a time, the file watcher reporting each state, concurrently with a tick.
  const steps = [project("alpha", "#aa0000", "#222222"), project("alpha", "#aa0000", "#bb0000")];
  assert.deepEqual(applied.colors.get("alpha"), { onglet: "#aa0000", accent: "#bb0000" });
  await Promise.all([b.sync.change([steps[0]!, ...b.bar.slice(1)]), b.sync.flush(), b.sync.change([steps[1]!, ...b.bar.slice(1)]), b.sync.flush()]);
  assert.equal(github.state.updates.length, updates);
  assert.deepEqual(JSON.parse(github.files.get("look-1001.json")!).colors, ["#aa0000", "#bb0000"]);
  // The next change by the user is still written.
  await b.sync.change([project("alpha", "#cc0000", "#bb0000"), ...b.bar.slice(1)]);
  assert.deepEqual(JSON.parse(github.files.get("look-1001.json")!).colors, ["#cc0000", "#bb0000"]);
});

test("the first change after a reading, with no change before it, is written and not undone by the next reading", async () => {
  const github = fakeGitHub();
  const a = device(github, bar());
  await a.sync.change(a.bar);
  const b = device(github, bar());
  await b.sync.pull(b.bar);
  b.bar[0] = project("alpha", "#abcdef", "#222222");
  await b.sync.change(b.bar);
  assert.deepEqual(JSON.parse(github.files.get("look-1001.json")!).colors, ["#abcdef", "#222222"]);
  b.next();
  assert.equal((await b.sync.pull(b.bar))?.colors.get("alpha")?.onglet, "#abcdef");
});

test("a color change with no gist creates nothing and writes nothing: the migration stays to do", async () => {
  const github = fakeGitHub();
  github.state.noGist = true;
  const a = device(github, bar());
  await a.sync.change(a.bar);
  a.bar[0] = project("alpha", "#aa0000", "#222222");
  await a.sync.change(a.bar);
  await a.sync.flush();
  assert.equal(github.state.creates, 0);
  assert.deepEqual(github.state.updates, []);
  assert.equal(a.sync.waiting(), 1);
  // Once the gist exists (the migration made it), the look waiting is written.
  github.state.noGist = false;
  a.next();
  await a.sync.pull(a.bar);
  assert.deepEqual(JSON.parse(github.files.get("look-1001.json")!).colors, ["#aa0000", "#222222"]);
});

test("one shared list for the list and the colors: read at most once a minute, never during a pause", async () => {
  const github = fakeGitHub();
  const time = { now: 0, pause: false };
  const list = sharedList({ transport: github.transport(), now: () => time.now, quotaPause: () => time.pause });
  const sync = lookSync({ list, idOf: async (repository) => IDS[repository] ?? null });
  const b = bar();
  for (const [at, one] of b.entries()) github.files.set(`look-${IDS[one.repository!]}.json`, JSON.stringify({ colors: Object.values(one.colors!), rank: at }));
  await list.read();
  const reads = github.state.reads;
  await sync.pull(b);
  time.now += 30_000;
  await list.read();
  await sync.pull(b);
  assert.equal(github.state.reads, reads);
  time.now += READ_EVERY_MS;
  time.pause = true;
  await list.read();
  await sync.pull(b);
  assert.equal(github.state.reads, reads);
});
