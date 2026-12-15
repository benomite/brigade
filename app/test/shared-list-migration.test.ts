// The shared list's migration (#5366): a fake GitHub, fictional data, three sources with duplicates and one 404.
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import type { AnswerGitHub, CallGitHub } from "../src/account/board/client.ts";
import { sharedList, type Reading, type Transport } from "../src/shared-list/gist.ts";
import { holdTheMigration } from "../src/shared-list/migration.ts";
import { readTheProjectsOfAccount } from "../src/account/read-github-phone.ts";
import { projectsOfTheKitchen } from "../../runtime/src/shared/projects.ts";

const IDS: Record<string, number> = { "chef/parade": 111, "chef/cantine": 222, "chef/vitrine": 333, "chef/office": 444 };
const OLD_GISTS: Record<string, Record<string, string>> = {
  a1: { "brigade-selection.json": JSON.stringify({ brigade: "station-selection", format: 1, repositories: ["chef/cantine", "chef/office", "chef/gone"] }) },
};
const SNAPSHOT = JSON.stringify(OLD_GISTS);

function fakeGitHub() {
  const created: Array<Record<string, string>> = [];
  const gists: Array<{ id: string; createdAt: string; files: Record<string, string> }> = [];
  const requests: string[] = [];
  const call: CallGitHub = async (path): Promise<AnswerGitHub> => {
    requests.push(path);
    const repository = /^\/repos\/(.+)$/.exec(path)?.[1]?.toLowerCase();
    if (repository !== undefined) return IDS[repository] === undefined ? { status: 404, data: { message: "Not Found" } } : { status: 200, data: { id: IDS[repository], full_name: repository } };
    if (path.startsWith("/gists?")) return { status: 200, data: Object.entries(OLD_GISTS).map(([id, files]) => ({ id, files: Object.fromEntries(Object.keys(files).map((name) => [name, {}])) })) };
    const one = OLD_GISTS[path.slice("/gists/".length)];
    return one === undefined ? { status: 404, data: null } : { status: 200, data: { files: Object.fromEntries(Object.entries(one).map(([name, content]) => [name, { content }])) } };
  };
  const transport: Transport = {
    async list() {
      return gists.map((one) => ({ id: one.id, createdAt: one.createdAt, fileNames: Object.keys(one.files) }));
    },
    async read(id): Promise<Reading | null> {
      const one = gists.find((candidate) => candidate.id === id);
      return one === undefined ? null : { files: { ...one.files }, etag: null };
    },
    async create(files) {
      created.push(files);
      gists.push({ id: `n${gists.length}`, createdAt: "2026-12-01T10:00:00Z", files: { ...files } });
      return `n${gists.length - 1}`;
    },
    async update(id, files) {
      Object.assign(gists.find((one) => one.id === id)!.files, files);
    },
  };
  return { call, transport, gists, created, requests };
}

function station(): string {
  const dir = mkdtempSync(join(tmpdir(), "migration-station-"));
  mkdirSync(join(dir, "kitchen"));
  writeFileSync(join(dir, "kitchen", "projects"), "# the station's file\nparade chef/parade main\nvitrine Chef/Vitrine main PLACES=2\n");
  return dir;
}

function open(github: ReturnType<typeof fakeGitHub>, stationDir: string) {
  return holdTheMigration({
    list: sharedList({ transport: github.transport, now: () => 0, quotaPause: () => false }),
    call: github.call,
    sources: {
      computer: () => ["chef/parade", "chef/cantine"],
      station: () => projectsOfTheKitchen(stationDir).map(({ repo }) => repo),
      phone: async () => (await readTheProjectsOfAccount(github.call)).map(({ depot }) => depot),
    },
  });
}

test("the screen lists each project once across the three sources, and shows the unreadable one", async () => {
  const github = fakeGitHub();
  const plan = await open(github, station()).see();
  assert.ok(plan !== null);
  assert.deepEqual(plan.ready.map(({ id }) => id).sort(), ["111", "222", "333", "444"]);
  assert.deepEqual(plan.ready.find(({ id }) => id === "222")!.sources.sort(), ["computer", "phone"]);
  assert.deepEqual(plan.ready.find(({ id }) => id === "333")!.sources, ["station"]);
  assert.deepEqual(plan.unreadable.map(({ repository, sources }) => [repository, sources]), [["chef/gone", ["phone"]]]);
  assert.match(plan.unreadable[0]!.reason, /404/);
  assert.equal(github.gists.length, 0, "nothing is written before the confirmation");
});

test("confirming creates the gist with the numeric IDs only; the old gists and the station's file do not change", async () => {
  const github = fakeGitHub();
  const dir = station();
  const file = readFileSync(join(dir, "kitchen", "projects"), "utf8");
  const migration = open(github, dir);
  await migration.see();
  await migration.confirm();
  assert.equal(github.gists.length, 1);
  const files = github.gists[0]!.files;
  assert.deepEqual(Object.keys(files).sort(), ["brigade.json", "project-111.json", "project-222.json", "project-333.json", "project-444.json"]);
  for (const [name, text] of Object.entries(files)) if (name !== "brigade.json") assert.equal(text, JSON.stringify({ removed: false }), "no station, no name");
  assert.equal(JSON.stringify(OLD_GISTS), SNAPSHOT);
  assert.equal(readFileSync(join(dir, "kitchen", "projects"), "utf8"), file);
  assert.equal(await migration.see(), null, "once confirmed, the screen is gone");
});

test("cancelling writes nothing", async () => {
  const github = fakeGitHub();
  const migration = open(github, station());
  assert.ok((await migration.see()) !== null);
  migration.cancel();
  assert.equal(github.gists.length, 0);
  assert.equal(github.created.length, 0);
  assert.equal(await migration.see(), null);
});

test("an account that already has a shared gist, or has nothing to migrate, sees no screen", async () => {
  const github = fakeGitHub();
  github.gists.push({ id: "x", createdAt: "2026-12-01T09:00:00Z", files: { "brigade.json": JSON.stringify({ format: 1, marker: "brigade-shared-list" }) } });
  assert.equal(await open(github, station()).see(), null);
  const empty = fakeGitHub();
  const none = holdTheMigration({ list: sharedList({ transport: empty.transport, now: () => 0, quotaPause: () => false }), call: empty.call, sources: { computer: () => [], station: () => [], phone: () => [] } });
  assert.equal(await none.see(), null);
  assert.equal(empty.gists.length, 0, "the gist is created when the first project is added");
});

test("a repository name that is not owner/name is shown, and never sent to GitHub", async () => {
  const github = fakeGitHub();
  const migration = holdTheMigration({ list: sharedList({ transport: github.transport, now: () => 0, quotaPause: () => false }), call: github.call, sources: { computer: () => ["../user", "chef/parade"], station: () => [], phone: () => { throw new Error("offline"); } } });
  const plan = await migration.see();
  assert.deepEqual(plan!.unreadable.map(({ repository }) => repository), ["../user"]);
  assert.ok(!github.requests.some((path) => path.includes("..")));
  assert.match(plan!.notes[0]!, /phone source could not be read: offline/);
});

test("a write that fails keeps the plan: a second confirmation writes again, and only then the screen is gone", async () => {
  const github = fakeGitHub();
  const dir = station();
  const real = sharedList({ transport: github.transport, now: () => 0, quotaPause: () => false });
  let failures = 1;
  const migration = holdTheMigration({
    list: {
      find: () => real.find(),
      writeProjects: async (ids) => {
        if (failures-- > 0) throw new Error("GitHub said no");
        return real.writeProjects(ids);
      },
    },
    call: github.call,
    sources: { computer: () => ["chef/parade"], station: () => projectsOfTheKitchen(dir).map(({ repo }) => repo), phone: () => [] },
  });
  await migration.see();
  await assert.rejects(migration.confirm(), /GitHub said no/);
  assert.notEqual(await migration.see(), null, "the screen stays after a failure");
  await migration.confirm();
  assert.equal(github.gists.length, 1);
  assert.ok("project-111.json" in github.gists[0]!.files);
  assert.equal(await migration.see(), null);
});
