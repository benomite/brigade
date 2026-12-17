// The shared list gist (#5364): a fake GitHub, fictional data.
import assert from "node:assert/strict";
import { chmodSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { parseLook, parseMain, parseProject, serializeLook, serializeMain, serializeProject } from "../src/shared-list/format.ts";
import { READ_EVERY_MS, sharedList, type GistSummary, type Reading, type Transport } from "../src/shared-list/gist.ts";
import { transportOfGh } from "../src/account/shared-list/transport-gh.ts";
import { WITHOUT_POSIX } from "./helpers/posix.ts";

type Gist = { id: string; createdAt: string; secret: boolean; files: Record<string, string> };

function fakeGitHub() {
  const gists = new Map<string, Gist>();
  const calls = { reads: [] as Array<{ id: string; etag: string | null }>, lists: 0, deletes: 0 };
  let next = 100;
  let clock = Date.parse("2026-12-01T10:00:00Z");
  let stale: GistSummary[] | null = null;
  const summary = (): GistSummary[] => [...gists.values()].map((one) => ({ id: one.id, createdAt: one.createdAt, fileNames: Object.keys(one.files) }));
  const transport = (): Transport => ({
    async list() {
      calls.lists++;
      const taken = stale;
      stale = null;
      return taken ?? summary();
    },
    async read(id, etag): Promise<Reading | null> {
      calls.reads.push({ id, etag });
      const one = gists.get(id);
      if (one === undefined) return null;
      const tag = `"${JSON.stringify(one.files).length}-${Object.keys(one.files).join()}-${JSON.stringify(Object.values(one.files))}"`;
      return etag === tag ? { notModified: true } : { files: { ...one.files }, etag: tag };
    },
    async create(files) {
      const id = String(next++);
      gists.set(id, { id, createdAt: new Date((clock += 1000)).toISOString(), secret: true, files: { ...files } });
      return id;
    },
    async update(id, files) {
      Object.assign(gists.get(id)!.files, files);
    },
  });
  return { gists, calls, transport, staleOnce: () => (stale = summary()) };
}

const open = (github: ReturnType<typeof fakeGitHub>, time = { now: 0, pause: false }) => ({ time, list: sharedList({ transport: github.transport(), now: () => time.now, quotaPause: () => time.pause }) });

test("the first write on an account with no gist creates one secret gist with brigade.json; a second client reads the same projects", async () => {
  const github = fakeGitHub();
  const first = open(github);
  assert.equal(await first.list.find(), null);
  assert.equal(github.gists.size, 0);
  await first.list.writeProject("123456", { removed: false });
  await first.list.writeLook("123456", { colors: ["#112233"], rank: 2 });
  assert.equal(github.gists.size, 1);
  const gist = [...github.gists.values()][0]!;
  assert.equal(gist.secret, true);
  assert.deepEqual(parseMain(gist.files["brigade.json"]!), { replaced: false });
  const second = open(github);
  const read = await second.list.read();
  assert.equal(read.status, "fresh");
  assert.deepEqual([...read.content!.projects], [["123456", { removed: false }]]);
  assert.deepEqual(read.content!.looks.get("123456"), { colors: ["#112233"], rank: 2 });
});

test("two clients that create at the same time end on the oldest gist; the other is marked replaced and nothing is deleted", async () => {
  const github = fakeGitHub();
  const a = open(github);
  // B listed an empty account before A created: its first listing is empty, the next ones are real.
  const real = github.transport();
  let first = true;
  const b = sharedList({ transport: { ...real, list: async () => (first ? ((first = false), []) : real.list()) }, now: () => 0, quotaPause: () => false });
  await a.list.writeProject("11", { removed: false });
  await b.writeProject("22", { removed: true });
  assert.equal(github.gists.size, 2);
  const live = [...github.gists.values()].filter((one) => !parseMain(one.files["brigade.json"]!)!.replaced);
  assert.deepEqual(live.map((one) => one.id), ["100"], "the oldest is the one left");
  assert.deepEqual(parseMain(github.gists.get("101")!.files["brigade.json"]!), { replaced: true });
    assert.deepEqual(parseProject(github.gists.get("100")!.files["project-22.json"]!), { removed: true });
  assert.deepEqual(parseProject(github.gists.get("100")!.files["project-11.json"]!), { removed: false });
  const found = await open(github).list.find();
  assert.equal(found!.id, "100");
  assert.equal(found!.notice, null);
  // The device that finds two live gists says so.
  github.gists.set("102", { id: "102", createdAt: "2030-01-01T00:00:00Z", secret: true, files: { "brigade.json": serializeMain(false) } });
  const merged = await open(github).list.find();
  assert.deepEqual(merged!.replaced, ["102"]);
  assert.match(merged!.notice!, /marked replaced/);
});

test("the lowest ID breaks a tie on the date", async () => {
  const github = fakeGitHub();
  for (const id of ["9", "10"]) github.gists.set(id, { id, createdAt: "2026-12-01T10:00:00Z", secret: true, files: { "brigade.json": serializeMain(false) } });
  assert.equal((await open(github).list.find())!.id, "9");
});

test("replacing copies every file to a new secret gist and marks the old one replaced, without the new link", async () => {
  const github = fakeGitHub();
  const client = open(github);
  await client.list.writeProject("123456", { removed: false });
  await client.list.writeLook("123456", { colors: ["#112233"], rank: 3 });
  const created = await client.list.replace();
  assert.notEqual(created, "100");
  const fresh = github.gists.get(created)!;
  assert.equal(fresh.secret, true);
  assert.deepEqual(Object.keys(fresh.files).sort(), ["brigade.json", "look-123456.json", "project-123456.json"]);
  assert.deepEqual(parseMain(fresh.files["brigade.json"]!), { replaced: false });
  const old = github.gists.get("100")!;
  assert.deepEqual(parseMain(old.files["brigade.json"]!), { replaced: true });
  assert.ok(!JSON.stringify(old).includes(created), "the new link is nowhere in the old gist");
  assert.equal((await open(github).list.find())!.id, created);
});

test("a device that knew a gist moves to the new one after a replace or a merge, and writes nothing to the old one", async () => {
  const github = fakeGitHub();
  const a = open(github);
  const b = open(github);
  await a.list.writeProject("11", { removed: false });
  assert.equal((await b.list.read()).status, "fresh");
  // A replaces the gist; B reads, then writes.
  const created = await a.list.replace();
  b.time.now += READ_EVERY_MS;
  const read = await b.list.read();
  assert.equal(read.status, "fresh");
  assert.deepEqual([...read.content!.projects.keys()], ["11"]);
  const oldBefore = JSON.stringify(github.gists.get("100"));
  await b.list.writeProject("22", { removed: false });
  assert.equal(JSON.stringify(github.gists.get("100")), oldBefore, "nothing written to the old gist");
  assert.ok("project-22.json" in github.gists.get(created)!.files);
  // B writes without reading first: it still checks and moves.
  const c = open(github);
  await c.list.read();
  const again = await a.list.replace();
  const oldCreated = JSON.stringify(github.gists.get(created));
  await c.list.writeProject("33", { removed: false });
  assert.equal(JSON.stringify(github.gists.get(created)), oldCreated);
  assert.ok("project-33.json" in github.gists.get(again)!.files);
  // A merge: B sits on a gist that another device marks replaced in favour of an older one.
  const d = open(github);
  await d.list.read();
  github.gists.set("1", { id: "1", createdAt: "2000-01-01T00:00:00Z", secret: true, files: { "brigade.json": serializeMain(false) } });
  await open(github).list.find();
  d.time.now += READ_EVERY_MS;
  await d.list.read();
  const before = JSON.stringify(github.gists.get(again));
  await d.list.writeProject("44", { removed: false });
  assert.equal(JSON.stringify(github.gists.get(again)), before);
  assert.ok("project-44.json" in github.gists.get("1")!.files);
});

test("no repository name and no token is ever written to the gist, whatever goes in", async () => {
  const github = fakeGitHub();
  const client = open(github);
  const hostile = { removed: false, name: "acme/secret-repo", token: "ghp_SECRET123", station: "s1" } as never;
  await client.list.writeProject("123456", hostile);
  await client.list.writeLook("123456", { colors: ["#112233"], rank: 1, name: "acme/secret-repo", token: "ghp_SECRET123" } as never);
  await assert.rejects(client.list.writeProject("acme/secret-repo", { removed: false }));
  await assert.rejects(client.list.writeLook("123456", { colors: ["ghp_SECRET123"], rank: 1 }));
  await assert.rejects(client.list.writeLook("123456", { colors: [], rank: "acme/secret-repo" } as never));
  // A foreign gist with free text is cleaned when copied, never copied as is.
  github.gists.set("5", { id: "5", createdAt: "2030-01-01T00:00:00Z", secret: true, files: { "brigade.json": serializeMain(false), "project-7.json": JSON.stringify({ removed: false, name: "acme/secret-repo", token: "ghp_SECRET123" }), "notes.txt": "ghp_SECRET123 acme/secret-repo" } });
  await client.list.find();
  await client.list.replace();
  // Gist 5 is the planted foreign one, which Brigade did not write.
  const everything = JSON.stringify([...github.gists.values()].filter((one) => one.id !== "5"));
  assert.ok(!everything.includes("acme") && !everything.includes("ghp_") && !everything.includes("station"), everything);
  assert.ok(everything.includes("project-7.json"));
});

test("removing writes removed and never deletes; a missing file is an error", async () => {
  const github = fakeGitHub();
  const client = open(github);
  await client.list.writeProject("123456", { removed: false });
  await assert.rejects(client.list.removeProject("999"), /nothing to remove/);
  assert.ok(!("project-999.json" in github.gists.get("100")!.files));
  await client.list.removeProject("123456");
  assert.deepEqual(parseProject(github.gists.get("100")!.files["project-123456.json"]!), { removed: true });
  assert.equal(github.calls.deletes, 0);
  // A write updates only the file it names.
  github.gists.get("100")!.files["look-1.json"] = "kept";
  await client.list.writeProject("123456", { removed: false });
  assert.equal(github.gists.get("100")!.files["look-1.json"], "kept");
});

test("reads: at most once a minute, with the ETag, and none during a quota pause", async () => {
  const github = fakeGitHub();
  const writer = open(github);
  await writer.list.writeProject("5", { removed: false });
  const reader = open(github);
  assert.equal((await reader.list.read()).status, "fresh");
  const listsAfterFirst = github.calls.lists;
  const readsAfterFirst = github.calls.reads.length;
  reader.time.now = READ_EVERY_MS - 1;
  const throttled = await reader.list.read();
  assert.equal(throttled.status, "throttled");
  assert.ok(throttled.content!.projects.has("5"));
  assert.equal(github.calls.reads.length, readsAfterFirst);
  reader.time.now = READ_EVERY_MS;
  assert.equal((await reader.list.read()).status, "unchanged");
  assert.equal(github.calls.lists, listsAfterFirst, "the gist is not listed again");
  const last = github.calls.reads.at(-1)!;
  assert.ok(last.etag !== null, "the ETag is sent");
  reader.time.pause = true;
  reader.time.now = 10 * READ_EVERY_MS;
  const before = github.calls.reads.length;
  assert.equal((await reader.list.read()).status, "paused");
  assert.equal(github.calls.reads.length, before);
  reader.time.pause = false;
  await writer.list.writeProject("6", { removed: false });
  const changed = await reader.list.read();
  assert.equal(changed.status, "fresh");
  assert.ok(changed.content!.projects.has("6"));
});

test("strict parsing: wrong types, unknown fields and oversized files", () => {
  assert.equal(parseMain(JSON.stringify({ format: 2, marker: "brigade-shared-list" })), null);
  assert.equal(parseMain(JSON.stringify({ format: 1, marker: "other" })), null);
  assert.equal(parseMain(JSON.stringify({ format: 1, marker: "brigade-shared-list", replaced: "yes" })), null);
  assert.deepEqual(parseMain(JSON.stringify({ format: 1, marker: "brigade-shared-list", extra: 1 })), { replaced: false });
  assert.equal(parseProject(JSON.stringify({ removed: "no" })), null);
  assert.deepEqual(parseProject(JSON.stringify({ removed: true, other: 1 })), { removed: true });
  assert.equal(parseLook(JSON.stringify({ colors: ["red"], rank: 1 })), null);
  assert.equal(parseLook(JSON.stringify({ colors: [], rank: 1.5 })), null);
  assert.equal(parseProject(JSON.stringify({ removed: true, pad: "x".repeat(5000) })), null);
  assert.equal(parseProject("not json"), null);
});

test("the gh transport creates a secret gist and sends the ETag", { skip: WITHOUT_POSIX }, () => {
  const dir = mkdtempSync(join(tmpdir(), "shared-list-"));
  const fake = join(dir, "gh");
  const log = join(dir, "log");
  writeFileSync(fake, `#!/bin/sh\necho "$@" >> ${log}\ncat >> ${log}\nprintf 'HTTP/2.0 200 OK\\r\\nEtag: "abc"\\r\\n\\r\\n{"id":"77","files":{"brigade.json":{"content":"{}"}}}'\n`);
  chmodSync(fake, 0o755);
  const transport = transportOfGh({ gh: fake, delayMs: 5000 });
  return (async () => {
    assert.equal(await transport.create({ "brigade.json": serializeMain(false) }), "77");
    const reading = await transport.read("77", '"old"');
    assert.deepEqual(reading, { files: { "brigade.json": "{}" }, etag: '"abc"' });
    const logged = readFileSync(log, "utf8");
    assert.match(logged, /"public":false/);
    assert.match(logged, /If-None-Match: "old"/);
  })();
});

test("the pure modules import no node: module, so the phone can bundle them", () => {
  for (const file of ["format.ts", "gist.ts"]) assert.doesNotMatch(readFileSync(join(import.meta.dirname, "../src/shared-list", file), "utf8"), /from "node:/);
});
