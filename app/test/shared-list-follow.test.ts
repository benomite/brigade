// The desktop project list follows the shared gist (#5365): two devices on one fake GitHub, fictional data.
import assert from "node:assert/strict";
import { test } from "node:test";
import { lookSync } from "../src/shared-list/look-sync.ts";
import { followTheList } from "../src/shared-list/follow.ts";
import { READ_EVERY_MS, sharedList, type Transport } from "../src/shared-list/gist.ts";
import type { Repositories } from "../src/account/shared-list/repositories-gh.ts";

function fakeGitHub() {
  const gists = new Map<string, Record<string, string>>();
  const state = { down: false, reads: 0 };
  const repositories = new Map([["acme/widgets", "101"], ["acme/gadgets", "102"]]);
  const transport: Transport = {
    async list() {
      if (state.down) throw new Error("error connecting to api.github.com");
      return [...gists].map(([id, files]) => ({ id, createdAt: "2026-12-01T10:00:00Z", fileNames: Object.keys(files) }));
    },
    async read(id, etag) {
      if (state.down) throw new Error("error connecting to api.github.com");
      state.reads++;
      const files = gists.get(id);
      if (files === undefined) return null;
      const tag = JSON.stringify(files);
      return etag === tag ? { notModified: true } : { files: { ...files }, etag: tag };
    },
    async create(files) {
      gists.set("g1", { ...files });
      return "g1";
    },
    async update(id, files) {
      Object.assign(gists.get(id)!, files);
    },
  };
  // What a device can read: its own access, by repository. `unreadable` is what it gets a 404 for.
  const device = (unreadable: string[] = [], shared?: { list?: ReturnType<typeof sharedList> }) => {
    const clock = { now: Date.parse("2026-12-01T10:00:00Z"), pause: false };
    const access: Repositories = {
      async nameOf(id) {
        if (state.down) throw new Error("error connecting to api.github.com");
        const found = [...repositories].find(([, one]) => one === id);
        return found === undefined || unreadable.includes(found[0]) ? null : found[0];
      },
      async idOf(name) {
        return repositories.get(name) ?? null;
      },
    };
    const list = sharedList({ transport, now: () => clock.now, quotaPause: () => clock.pause });
    if (shared) shared.list = list;
    const follow = followTheList({ list, repositories: access, now: () => clock.now });
    return { follow, clock };
  };
  return { gists, state, device };
}

const names = (view: ReturnType<ReturnType<typeof followTheList>["view"]>) => view.partages.map((one) => one.nom);

test("a project added on device A appears on device B at B's next reading, without a folder", async () => {
  const github = fakeGitHub();
  const a = github.device();
  const b = github.device();
  await b.follow.refresh();
  assert.deepEqual(names(b.follow.view([])), []);
  await a.follow.add("acme/widgets");
  b.clock.now += READ_EVERY_MS;
  assert.equal(await b.follow.refresh(), true);
  assert.deepEqual(names(b.follow.view([])), ["acme/widgets"]);
  // A has its folder: the project is in its file, not shown a second time.
  a.clock.now += READ_EVERY_MS;
  await a.follow.refresh();
  assert.deepEqual(names(a.follow.view([{ nom: "widgets", depot: "acme/widgets" }])), []);
});

test("a repository this device cannot read is listed and marked, not dropped", async () => {
  const github = fakeGitHub();
  await github.device().follow.add("acme/gadgets");
  const b = github.device(["acme/gadgets"]);
  await b.follow.refresh();
  const [shown] = b.follow.view([]).partages;
  assert.equal(shown?.id, "102");
  assert.match(shown?.illisible ?? "", /404/);
  assert.ok(!JSON.stringify(shown).includes("gadgets"), "the gist's ID is shown, never a name this device cannot read");
});

test("with GitHub unreachable, the last list shows with its not up to date sign", async () => {
  const github = fakeGitHub();
  const a = github.device();
  await a.follow.add("acme/widgets");
  const b = github.device();
  await b.follow.refresh();
  const readAt = b.clock.now;
  assert.equal(b.follow.view([]).listePasAJour, undefined);
  github.state.down = true;
  b.clock.now += READ_EVERY_MS;
  await b.follow.refresh();
  const view = b.follow.view([]);
  assert.deepEqual(names(view), ["acme/widgets"]);
  assert.deepEqual(view.listePasAJour, { lueLe: readAt });
  // A reading that comes back throttled (no minute passed) does not clear the sign.
  await b.follow.refresh();
  assert.deepEqual(b.follow.view([]).listePasAJour, { lueLe: readAt });
  github.state.down = false;
  b.clock.now += READ_EVERY_MS;
  await b.follow.refresh();
  assert.equal(b.follow.view([]).listePasAJour, undefined);
});

test("the gist holds only numeric IDs and `removed`; removing deletes nothing", async () => {
  const github = fakeGitHub();
  const a = github.device();
  await a.follow.add("acme/widgets");
  await a.follow.add("acme/gadgets");
  a.clock.now += READ_EVERY_MS;
  await a.follow.refresh();
  assert.equal(await a.follow.remove("acme/gadgets"), undefined);
  const files = github.gists.get("g1")!;
  assert.deepEqual(Object.keys(files).sort(), ["brigade.json", "project-101.json", "project-102.json"]);
  assert.deepEqual(JSON.parse(files["project-101.json"]!), { removed: false });
  assert.deepEqual(JSON.parse(files["project-102.json"]!), { removed: true });
  assert.ok(!JSON.stringify(files).match(/acme|widgets|gadgets/));
  const b = github.device();
  await b.follow.refresh();
  assert.deepEqual(names(b.follow.view([])), ["acme/widgets"]);
});

test("a removal with GitHub unreachable is refused, not queued", async () => {
  const github = fakeGitHub();
  const a = github.device();
  await a.follow.add("acme/widgets");
  a.clock.now += READ_EVERY_MS;
  await a.follow.refresh();
  github.state.down = true;
  assert.match((await a.follow.remove("acme/widgets")) ?? "", /could not be updated/);
  github.state.down = false;
  assert.deepEqual(JSON.parse(github.gists.get("g1")!["project-101.json"]!), { removed: false });
});

test("the gist is read at most once a minute, and never during a quota pause", async () => {
  const github = fakeGitHub();
  const a = github.device();
  await a.follow.add("acme/widgets");
  const b = github.device();
  await b.follow.refresh();
  const reads = github.state.reads;
  b.clock.now += READ_EVERY_MS - 1;
  await b.follow.refresh();
  assert.equal(github.state.reads, reads);
  b.clock.now += 1;
  b.clock.pause = true;
  await b.follow.refresh();
  assert.equal(github.state.reads, reads);
  b.clock.pause = false;
  await b.follow.refresh();
  assert.equal(github.state.reads, reads + 1);
});

test("an add that GitHub refused is written at the next reading", async () => {
  const github = fakeGitHub();
  const a = github.device();
  github.state.down = true;
  await a.follow.add("acme/widgets");
  assert.equal(github.gists.size, 0);
  github.state.down = false;
  a.clock.now += READ_EVERY_MS;
  await a.follow.refresh();
  assert.ok("project-101.json" in github.gists.get("g1")!);
});

test("the project list and the colors read one list across several minutes: the first reader's reading serves the other, GitHub unreachable included", async () => {
  const github = fakeGitHub();
  const a = github.device();
  await a.follow.add("acme/widgets");
  const shared: { list?: ReturnType<typeof sharedList> } = {};
  const b = github.device([], shared);
  const colors = lookSync({ list: shared.list!, idOf: async () => null });
  const tick = async () => {
    // The colors read first, as at a tick; the project list then finds a throttled reading.
    await colors.pull([]);
    await b.follow.refresh();
  };
  await tick();
  assert.deepEqual(names(b.follow.view([])), ["acme/widgets"]);
  // Another device adds a project; a minute later the bar has it though the colors' reading came first.
  await a.follow.add("acme/gadgets");
  b.clock.now += READ_EVERY_MS;
  await tick();
  assert.deepEqual(names(b.follow.view([])), ["acme/widgets", "acme/gadgets"]);
  // GitHub unreachable: the colors' failed reading shows as "not up to date" in the bar, and again the minute after.
  github.state.down = true;
  b.clock.now += READ_EVERY_MS;
  await tick();
  assert.ok(b.follow.view([]).listePasAJour);
  b.clock.now += READ_EVERY_MS;
  await tick();
  assert.ok(b.follow.view([]).listePasAJour);
  assert.deepEqual(names(b.follow.view([])), ["acme/widgets", "acme/gadgets"]);
  github.state.down = false;
  b.clock.now += READ_EVERY_MS;
  await tick();
  assert.equal(b.follow.view([]).listePasAJour, undefined);
});

test("before any project is added here, no shared tile shows; once one is, they show as today", async () => {
  const { withoutSharedBeforeFirst } = await import("../src/shared-list/follow.ts");
  const followed = { partages: [{ id: "101", nom: "acme/widgets", sigle: "WID" }], listePasAJour: { lueLe: null } };
  assert.deepEqual(withoutSharedBeforeFirst(followed, 0), { partages: [], listePasAJour: { lueLe: null } });
  assert.equal(withoutSharedBeforeFirst(followed, 1), followed);
});
