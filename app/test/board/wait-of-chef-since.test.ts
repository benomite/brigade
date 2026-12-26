// How long a card waits for the chef (#4951): from the kitchen's request now waiting — a question, a merge, a design review,
// a choice between sketches —, else from when `parked:chef` was put, if the board's reading knows it; else no time. The age of
// the issue is never a wait. Played on a fake GitHub: its open issues, their comments, their timelines.
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { readWhatAwaitingTheChef, withWhatAwaitingTheChef, blockOfChef } from "../../src/board/wait-of-chef.ts";
import type { CallGitHub } from "../../src/account/board/client.ts";
import { readTheBoardOfRepository } from "../../src/board/read.ts";
import { FACTS, readOfBoard, STATUS, statusOfBoard } from "../../src/board/rail.ts";
import { putAside } from "../../src/awaiting.ts";
import { holdFacts, type Facts } from "../../src/facts.ts";
import { lineOfProject } from "../../src/home.ts";
import { probe, type NotifiedEntries, type Notification } from "../../src/notifications-todo.ts";
import { requestMarker } from "../../../runtime/src/shared/design/review-file.ts";

const REPOSITORY = "acme/kitchen";
type Comment = { id?: number; body: string; created_at: string; author_association: string };
type Issue = { created_at: string; labels: string[]; comments?: Comment[]; labelled?: string };
const kitchen = (body: string, created_at: string, id?: number): Comment => ({ ...(id === undefined ? {} : { id }), body, created_at, author_association: "OWNER" });

function github(world: Record<number, Issue>): CallGitHub {
  const ok = (data: unknown) => ({ status: 200, data });
  return async (path) => {
    if (/\/issues\?/.test(path)) return ok(Object.entries(world).map(([n, issue]) => ({ number: Number(n), title: `Ticket ${n}`, html_url: `https://github.com/${REPOSITORY}/issues/${n}`, created_at: issue.created_at, labels: issue.labels.map((name) => ({ name })) })));
    if (path.includes("/pulls")) return ok([]);
    const [, n, what] = /\/issues\/(\d+)\/(comments|timeline)/.exec(path) ?? [];
    const issue = world[Number(n)];
    if (issue !== undefined && what === "comments") return ok(issue.comments ?? []);
    if (issue !== undefined && what === "timeline") return ok(issue.labelled === undefined ? [] : [{ event: "labeled", label: { name: "parked:chef" }, created_at: issue.labelled }]);
    return { status: 404, data: { message: "Not Found" } };
  };
}

// The reading the desktop and the phone make (main.ts, read-github-phone.ts): the board, then what waits for the chef.
const byTheApp = async (world: Record<number, Issue>, read: string) => {
  const call = github(world);
  const readOne = await withWhatAwaitingTheChef(await readTheBoardOfRepository({ depot: REPOSITORY, appeler: call, maintenant: () => new Date(read) }), call);
  assert.ok(readOne.lu, JSON.stringify(readOne));
  return readOne;
};
const block = async (world: Record<number, Issue>, read: string) => statusOfBoard(await byTheApp(world, read)).split("\n").filter((line) => /^(awaiting|  #)/.test(line));

const SHA = "a".repeat(40);
const IMAGES = "b".repeat(64);
const MERGE_4919 = "The pass approves PR #5020, but it touches a risk zone (runtime/src/kitchen/): it waits for the chef to merge it.";

describe("the wait of a card starts with the request now waiting for the chef (#4951)", () => {
  test("replay of #4919: a merge asked at 09:48:39 shows 1 min at 09:50:21, not the 58 min of the issue", async () => {
    const world = { 4919: { created_at: "2026-11-30T08:51:55Z", labels: ["approved", "parked:chef"], comments: [kitchen("Sent back to a cook: the CI is red.", "2026-11-30T09:10:00Z"), kitchen(MERGE_4919, "2026-11-30T09:48:39Z")], labelled: "2026-11-30T09:48:40Z" } };
    const [head, line] = await block(world, "2026-11-30T09:50:21Z");
    assert.equal(head, "awaiting   1 decision awaits the chef — for 1 min");
    assert.ok(line?.startsWith("  #4919  for 1 min  Review PR #5020 — on its Todo card: open the review"), String(line));
  });

  test("each kind of request: a question, a merge, a design review, a choice between sketches", async () => {
    const world: Record<number, Issue> = {
      10: { created_at: "2026-11-01T00:00:00Z", labels: ["parked:chef"], comments: [kitchen("The kitchen's manager: Parked for the chef: which export format?", "2026-11-30T11:00:00Z")] },
      11: { created_at: "2026-11-01T00:00:00Z", labels: ["parked:chef"], comments: [kitchen("The pass approves PR #111, but it touches the pass: it waits for the chef to merge it.\n\n<!-- brigade:merge-request pr=111 change=abc -->", "2026-11-30T10:00:00Z")] },
      12: { created_at: "2026-11-01T00:00:00Z", labels: ["parked:chef"], comments: [kitchen(`The screens changed: review them.\n${requestMarker({ kind: "review", pr: 112, head: SHA, images: IMAGES, change: "abc" })}`, "2026-11-30T09:00:00Z", 1)] },
      13: { created_at: "2026-11-01T00:00:00Z", labels: ["parked:chef"], comments: [kitchen(`Choose a direction.\n${requestMarker({ kind: "sketches", head: SHA, images: IMAGES })}`, "2026-11-30T08:00:00Z", 2)] },
    };
    const lines = await block(world, "2026-11-30T12:00:00Z");
    assert.equal(lines[0], "awaiting   4 decisions await the chef — the oldest for 4 h 00");
    assert.deepEqual(lines.slice(1).map((line) => /^ {2}(#\d+) {2}for (\S+ \S+)/.exec(line)?.slice(1).join(" ")), ["#13 4 h", "#12 3 h", "#11 2 h", "#10 1 h"]);
  });

  test("the kitchen asks again after a change: the time starts from the new request", async () => {
    const asked = (pr: number) => `The pass approves PR #${pr}, but it touches the pass: it waits for the chef to merge it.`;
    const world = { 20: { created_at: "2026-11-01T00:00:00Z", labels: ["parked:chef"], comments: [kitchen(asked(120), "2026-11-30T08:00:00Z"), kitchen(asked(120), "2026-11-30T11:30:00Z")] } };
    assert.equal((await block(world, "2026-11-30T12:00:00Z"))[1]?.slice(0, 18), "  #20  for 30 min ");
  });

  test("only a trusted kitchen comment counts: an outsider's « Parked for the chef » starts nothing", async () => {
    const world = { 21: { created_at: "2026-11-01T00:00:00Z", labels: ["parked:chef"], comments: [kitchen("Parked for the chef: which colour?", "2026-11-30T10:00:00Z"), { body: "Parked for the chef: me too", created_at: "2026-11-30T11:55:00Z", author_association: "NONE" }] } };
    assert.match((await block(world, "2026-11-30T12:00:00Z"))[1] ?? "", /^ {2}#21 {2}for 2 h 00 /);
  });
});

describe("a label put by hand, with no request of the kitchen (#4951): it asks nothing, the kitchen's failure (#6433)", () => {
  const BY_HAND = { 30: { created_at: "2026-11-01T00:00:00Z", labels: ["parked:chef"], comments: [{ body: "Chef, look at this", created_at: "2026-11-30T11:00:00Z", author_association: "OWNER" }], labelled: "2026-11-30T11:40:00Z" } };

  test("the board read when `parked:chef` was put: the time starts there", async () => {
    assert.deepEqual(await block(BY_HAND, "2026-11-30T12:00:00Z"), ["awaiting   1 decision awaits the chef — for 20 min", "  #30  for 20 min  The kitchen failed to ask you a question here: there is nothing to answer. The kitchen puts it back on the rail, or asks you the real question, on its own within 15 minutes.  Ticket 30"]);
  });

  test("not known without another read: no time — never the age of the issue", async () => {
    const reading = await readWhatAwaitingTheChef({ depot: REPOSITORY, appeler: github(BY_HAND), maintenant: () => new Date("2026-11-30T12:00:00Z") });
    assert.ok(reading.lue);
    assert.equal(reading.attentes[0]?.depuis, null);
    assert.deepEqual(blockOfChef(reading).slice(0, 2), ["awaiting   1 decision awaits the chef", "  #30  The kitchen failed to ask you a question here: there is nothing to answer. The kitchen puts it back on the rail, or asks you the real question, on its own within 15 minutes.  Ticket 30"]);
  });

  test("the order of the cards uses the same date, and a card with no known time comes last", async () => {
    const world: Record<number, Issue> = {
      5: { created_at: "2020-01-01T00:00:00Z", labels: ["parked:chef"] },
      40: { created_at: "2026-11-01T00:00:00Z", labels: ["parked:chef"], comments: [kitchen("Parked for the chef: which colour?", "2026-11-30T11:00:00Z")] },
      41: { created_at: "2026-11-29T00:00:00Z", labels: ["parked:chef"], comments: [kitchen("Parked for the chef: which font?", "2026-11-30T10:00:00Z")] },
    };
    const lines = await block(world, "2026-11-30T12:00:00Z");
    assert.equal(lines[0], "awaiting   3 decisions await the chef — the oldest for 2 h 00");
    assert.deepEqual(lines.slice(1).map((line) => line.split("  ").slice(1, 3).join(" | ")), ["#41 | for 2 h 00", "#40 | for 1 h 00", "#5 | Parked for the chef, with no kitchen comment that says why: read the issue, then answer. — on its Todo card: Answer, in your own words — the ticket goes back on the rail"]);
  });
});

describe("the block, the Todo, Home, the phone and the notifications say the same time (#4951)", () => {
  const WORLD = { 4919: { created_at: "2026-11-30T08:51:55Z", labels: ["approved", "parked:chef"], comments: [kitchen(MERGE_4919, "2026-11-30T09:48:39Z")] } };
  const READ = "2026-11-30T09:50:21Z";

  test("the Todo card and Home read the block's time: 1 min, the desktop and the phone alike (one reading, main.ts and read-github-phone.ts)", async () => {
    const readOne = await byTheApp(WORLD, READ);
    const facts = holdFacts();
    facts.recevoir(readOfBoard(readOne, "kitchen", 1, [FACTS]));
    const shown = putAside(readOfBoard(readOne, "kitchen", 2, [STATUS]));
    assert.ok("attend" in shown && shown.attend !== undefined);
    assert.match(shown.attend, /^ {2}#4919 {2}for 1 min /m);
    const drawn = facts.attendre(shown);
    assert.ok(drawn !== undefined && "tableau" in drawn);
    assert.match(JSON.stringify(drawn.tableau.rail), /for 1 min/);
    assert.doesNotMatch(JSON.stringify(drawn.tableau.rail), /58 min/);
    const home = lineOfProject({ nom: "kitchen" }, { a: READ, faits: { ...(readOne.faits as unknown as Facts), compteurs: { rail: 0, auTravail: 0, aLaPass: 0, attend: 1, livres24h: 0 } } }, { texte: "", attend: shown.attend });
    assert.match(home.dit, /1 decision awaits you, for 1 min/);
  });

  test("the notification names the card, and no other time", async () => {
    const shown: Notification[] = [];
    let kept: NotifiedEntries = {};
    await probe({ appeler: github(WORLD), memoire: { lire: () => kept, ecrire: (next) => void (kept = next) }, notifier: { montrer: (one) => void shown.push(one), retirer: () => {} }, projets: async () => [{ nom: "kitchen", depot: REPOSITORY }] });
    assert.equal(shown.length, 1);
    assert.doesNotMatch(shown[0]?.texte ?? "", /\bmin\b|\bd\b/);
  });
});
