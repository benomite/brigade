// The phone reads the shared list gist (#5368, epic #5361): fictional data, a fake GitHub behind the phone's own send. With a
// shared gist the phone lists its projects in its order and colors; with none it falls back to the old station gists; with
// GitHub out of reach it keeps its last list; it reads at most once a minute, with an ETag, never in a quota pause, and never writes.
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { openTheReadGitHub, type PhoneGitHub, type ProjectOfAccount } from "../src/account/read-github-phone.ts";
import { API_GITHUB, type AnswerGitHub, type Send } from "../src/account/board/client.ts";
import { MARKER, FORMAT } from "../src/shared-list/format.ts";
import { transportOfPhone } from "../src/account/shared-list/transport-phone.ts";

const START = Date.parse("2026-12-06T09:00:00.000Z");
const main = (replaced = false) => JSON.stringify({ format: FORMAT, marker: MARKER, ...(replaced ? { replaced: true } : {}) });
const project = (removed = false) => JSON.stringify({ removed });
const look = (colors: string[], rank: number) => JSON.stringify({ colors, rank });
const oldRequest = JSON.stringify({ brigade: "projets", format: 1, projets: [{ nom: "ancien", depot: "chef/ancien", base: "main", principale: true, cooks: 2, manager: { modele: "opus", effort: "high" }, reviewer: { modele: "opus", effort: "high" }, ouvertLe: null, demandeLe: null }] });

// Repositories by numeric ID: a name, or `null` when the account cannot read it (GitHub answers 404).
type World = { gists: Record<string, { createdAt: string; files: Record<string, string> }>; repositories: Record<string, string | null> };
const SHARED: World = {
  gists: {
    s1: { createdAt: "2026-12-02T00:00:00Z", files: { "brigade.json": main(), "project-11.json": project(), "project-22.json": project(), "project-33.json": project(), "project-44.json": project(true), "look-11.json": look(["#112233", "#445566"], 3), "look-22.json": look(["#aabbcc"], 1), "look-44.json": look(["#000000"], 0) } },
    o1: { createdAt: "2026-11-01T00:00:00Z", files: { "brigade-projets.json": oldRequest } },
  },
  repositories: { "11": "chef/parade", "22": "chef/cantine", "33": null, "44": "chef/ancien" },
};
const OLD_ONLY: World = { gists: { o1: SHARED.gists.o1! }, repositories: {} };

function github(world: World, refuse: (path: string) => AnswerGitHub | Error | undefined = () => undefined) {
  const requests: { path: string; headers: Record<string, string> }[] = [];
  const send: Send = async (address, headers) => {
    const path = address.slice(API_GITHUB.length);
    requests.push({ path, headers });
    const refusal = refuse(path);
    if (refusal instanceof Error) throw refusal;
    if (refusal !== undefined) return refusal;
    if (path.startsWith("/gists?")) return { status: 200, data: /[?&]page=1(&|$)/.test(path) ? Object.entries(world.gists).map(([id, gist]) => ({ id, created_at: gist.createdAt, files: Object.fromEntries(Object.keys(gist.files).map((name) => [name, { filename: name }])) })) : [] };
    const gist = /^\/gists\/([^/?]+)$/.exec(path)?.[1];
    if (gist !== undefined) {
      const found = world.gists[gist];
      if (found === undefined) return { status: 404, data: { message: "Not Found" } };
      const etag = `"${gist}-${JSON.stringify(found.files).length}"`;
      if (headers["If-None-Match"] === etag) return { status: 304, data: null };
      return { status: 200, etag, data: { id: gist, files: Object.fromEntries(Object.entries(found.files).map(([name, content]) => [name, { filename: name, content }])) } };
    }
    const id = /^\/repositories\/(\d+)$/.exec(path)?.[1];
    if (id !== undefined) {
      const name = world.repositories[id];
      return typeof name === "string" ? { status: 200, data: { full_name: name } } : { status: 404, data: { message: "Not Found" } };
    }
    return { status: 404, data: { message: "Not Found" } };
  };
  return { send, requests };
}

function phone(send: Send, clock: { ms: number }, known: ProjectOfAccount[] = []) {
  const said: Record<string, unknown[]> = {};
  const kept: ProjectOfAccount[][] = [];
  const reading = openTheReadGitHub({
    jeton: async () => "gho_du_coffre",
    envoyer: send,
    compte: "chef",
    connus: known,
    garder: (projects) => kept.push(projects),
    maintenant: () => new Date(clock.ms),
    planifier: () => () => undefined,
    dire: ((channel: string, first: unknown) => void (said[channel] ??= []).push(first)) as Parameters<typeof openTheReadGitHub>[0]["dire"],
  });
  return { reading, kept, phoneSaid: () => said.surTelephone?.at(-1) as PhoneGitHub | undefined };
}

describe("the phone reads the shared list gist", () => {
  test("with a shared gist, it lists every project in it that is not removed, in its order and colors, named by its own access", async () => {
    const { send, requests } = github(SHARED);
    const { reading, kept } = phone(send, { ms: START });
    await reading.faits(1);
    assert.deepEqual(reading.configuration().projets.map(({ nom, depot, couleurs }) => ({ nom, depot, couleurs })), [
      { nom: "cantine", depot: "chef/cantine", couleurs: { onglet: "#aabbcc" } },
      { nom: "parade", depot: "chef/parade", couleurs: { onglet: "#112233", accent: "#445566" } },
      { nom: "repository-33", depot: undefined, couleurs: {} },
    ]);
    assert.equal(kept.length, 1);
    // The old station gists are not read when there is a shared one.
    assert.ok(!requests.some(({ path }) => path === "/gists/o1"));
    assert.ok(requests.some(({ path }) => path === "/repositories/11"));
  });

  test("a repository the phone cannot read is shown with its reason, not dropped", async () => {
    const { send } = github(SHARED);
    const { reading } = phone(send, { ms: START });
    await reading.faits(1);
    const unreadable = reading.configuration().projets.find(({ nom }) => nom === "repository-33");
    assert.match(unreadable?.refus ?? "", /cannot read repository 33 \(HTTP 404\)/);
  });

  test("with no shared gist, it lists the projects of the old gists as before", async () => {
    const { send } = github(OLD_ONLY);
    const { reading, kept, phoneSaid } = phone(send, { ms: START });
    await reading.faits(1);
    assert.deepEqual(kept.at(-1), [{ nom: "ancien", depot: "chef/ancien" }]);
    assert.equal(phoneSaid()?.liste?.lue, true);
  });

  test("a gist marked replaced is not the shared list: the phone falls back to the old gists, and never marks one", async () => {
    const { send } = github({ ...OLD_ONLY, gists: { ...OLD_ONLY.gists, s0: { createdAt: "2026-12-01T00:00:00Z", files: { "brigade.json": main(true), "project-11.json": project() } } } });
    const { reading, kept } = phone(send, { ms: START });
    await reading.faits(1);
    assert.deepEqual(kept.at(-1), [{ nom: "ancien", depot: "chef/ancien" }]);
  });

  test("with GitHub unreachable, the last list stays and the phone says it is not up to date", async () => {
    const clock = { ms: START };
    let down = false;
    const { send } = github(SHARED, () => (down ? new Error("Unable to resolve host \"api.github.com\"") : undefined));
    const { reading, phoneSaid } = phone(send, clock);
    await reading.faits(1);
    assert.equal(phoneSaid()?.liste?.lue, true);
    down = true;
    clock.ms += 61_000;
    await reading.relire();
    assert.equal(phoneSaid()?.liste?.lue, false);
    assert.equal((phoneSaid()?.liste as { reason?: string }).reason, "injoignable");
    assert.deepEqual(reading.configuration().projets.map(({ nom }) => nom), ["cantine", "parade", "repository-33"]);
  });

  test("it reads the gist at most once a minute, with its ETag after the first time", async () => {
    const clock = { ms: START };
    const { send, requests } = github(SHARED);
    const { reading } = phone(send, clock);
    const reads = () => requests.filter(({ path }) => path === "/gists/s1").length;
    await reading.faits(1);
    const first = reads();
    clock.ms += 30_000;
    await reading.relire();
    assert.equal(reads(), first, "no reading within the minute");
    clock.ms += 31_000;
    await reading.relire();
    assert.equal(reads(), first + 1);
    assert.match(requests.filter(({ path }) => path === "/gists/s1").at(-1)?.headers["If-None-Match"] ?? "", /^"s1-/);
    assert.deepEqual(reading.configuration().projets.map(({ nom }) => nom), ["cantine", "parade", "repository-33"]);
  });

  test("never during a quota pause", async () => {
    const clock = { ms: START };
    const until = START + 20 * 60_000;
    let limited = false;
    const { send, requests } = github(SHARED, () => (limited ? { status: 403, data: { message: "API rate limit exceeded" }, limite: { restant: 0, total: 5000, repriseLe: until } } : undefined));
    const { reading } = phone(send, clock);
    await reading.faits(1);
    limited = true;
    clock.ms += 61_000;
    await reading.relire();
    const before = requests.length;
    clock.ms += 61_000;
    await reading.relire();
    assert.equal(requests.length, before, "nothing leaves during the pause");
    assert.deepEqual(reading.configuration().projets.map(({ nom }) => nom), ["cantine", "parade", "repository-33"]);
  });

  test("with two live shared gists, it reads the oldest, then the lowest ID, and writes nothing", async () => {
    const twin = { createdAt: "2026-12-02T00:00:00Z", files: { "brigade.json": main(), "project-22.json": project(), "look-22.json": look(["#abcdef"], 1) } };
    const world: World = { ...SHARED, gists: { ...SHARED.gists, s2: { ...twin, createdAt: "2026-12-03T00:00:00Z" }, s0: twin } };
    const { send, requests } = github(world);
    const { reading } = phone(send, { ms: START });
    await reading.faits(1);
    // s0 and s1 are equally old: the lowest ID (s0) is the list, so only its project shows.
    assert.deepEqual(reading.configuration().projets.map(({ depot }) => depot), ["chef/cantine"]);
    assert.ok(requests.every(({ path }) => !path.startsWith("/gists/o1")));
  });

  test("the phone's transport only reads: it never creates a gist or writes to one", async () => {
    const transport = transportOfPhone(async () => ({ status: 200, data: [] }));
    await assert.rejects(transport.create({ "brigade.json": main() }), /only reads/);
    await assert.rejects(transport.update("s1", { "brigade.json": main(true) }), /only reads/);
  });
});
