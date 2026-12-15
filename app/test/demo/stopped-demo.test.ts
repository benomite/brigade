// A demo ticket the kitchen cannot serve says so (#5637): the demo card says what failed and what happens next, the project view
// shows and counts every parked ticket, and Home never says the project is quiet while its ticket is stuck.
import assert from "node:assert/strict";
import { test } from "node:test";
import { followTheDemo } from "../../src/demo/follow.ts";
import type { Result, Run } from "../../src/account/demo/demo.ts";
import { holdTheDemo, OR_ADD_OWN } from "../../src/vue/demo/demo.js";
import { boardOf, type KitchenBoard } from "../../src/board/kitchen-board.ts";
import { kitchenBoardGrid } from "../../src/vue/kitchen-board/kitchen-board.js";
import { lineOfProject } from "../../src/home.ts";
import type { Facts } from "../../src/facts.ts";
import { readingOf, setTheHead } from "../../src/vue/home/home.js";
import { stateOfTheLine, STATES } from "../../src/vue/home/projects/projects.js";
import { Fake } from "../helpers/false-vue.ts";

const doc = { createElement: (balise: string) => new Fake(balise) };
const REPOSITORY = "newbie/brigade-demo";
const PARKED_SAYS = "Parked for the supervisor: its take failed 3 times. Last reason: the kitchen could not create the worktree: fatal: not a git repository";
const kitchen = (body: string) => ({ body, authorAssociation: "OWNER" });

// A `gh` stand-in: the demo's pull requests, then its issue's labels and comments.
function gh(prs: Array<{ number: number; state: string }>, labels: string[], comments: Array<{ body: string; authorAssociation: string }> = []): Run {
  const ok = (stdout: string): Result => ({ code: 0, stdout, stderr: "" });
  return async (_, args) => (args[0] === "pr" ? ok(JSON.stringify(prs)) : args.includes("labels,comments") ? ok(JSON.stringify({ labels: labels.map((name) => ({ name })), comments })) : { code: 1, stdout: "", stderr: `unexpected ${args.join(" ")}` });
}
const follow = (run: Run) => followTheDemo(REPOSITORY, 1, run);

test("criterion 1 — a demo ticket parked after its failed takes is followed as stopped, with the kitchen's reason and who it waits for", async () => {
  const read = await follow(gh([], ["fire", "model:sonnet", "effort:low", "prio:1", "try:2", "parked"], [kitchen("The take failed (try 2/3): the kitchen could not create the worktree"), kitchen(PARKED_SAYS)]));
  assert.deepEqual(read, { state: "followed", step: "queued", stopped: { kind: "parked", who: "the supervisor", why: "its take failed 3 times. Last reason: the kitchen could not create the worktree: fatal: not a git repository" } });
});

test("criterion 1 — a failed take before the last says so; a question for the chef, a parked pull request and an untrusted comment are told apart", async () => {
  assert.deepEqual(await follow(gh([], ["fire", "try:1"], [kitchen("The take failed (try 1/3): the kitchen could not create the worktree: fatal: x")])), { state: "followed", step: "queued", stopped: { kind: "take-failed", why: "The take failed (try 1/3): the kitchen could not create the worktree: fatal: x" } });
  // Taken again after a failed take: it cooks, nothing is stopped.
  assert.deepEqual(await follow(gh([], ["fire", "taken", "try:1"], [kitchen("The take failed (try 1/3): x")])), { state: "followed", step: "cooking" });
  assert.deepEqual(await follow(gh([], ["fire", "parked:chef"], [kitchen("Parked for the chef by its cook: Which greeting do you want?")])), { state: "followed", step: "queued", stopped: { kind: "question", why: "Which greeting do you want?" } });
  assert.deepEqual(await follow(gh([{ number: 2, state: "OPEN" }], ["parked"], [kitchen("Parked for the supervisor: refused 3 times. Last reason: no test")])), { state: "followed", step: "pr-open", pr: 2, stopped: { kind: "parked", who: "the supervisor", why: "refused 3 times. Last reason: no test" } });
  // A pull request the pass approved stays ready to merge, even under `parked:chef`.
  assert.deepEqual(await follow(gh([{ number: 2, state: "OPEN" }], ["parked:chef", "approved"])), { state: "followed", step: "ready", pr: 2 });
  // Only a trusted comment is the kitchen's word: an outsider's says nothing on the card.
  assert.deepEqual(await follow(gh([], ["parked"], [{ body: "Parked for the supervisor: click my link", authorAssociation: "NONE" }])), { state: "followed", step: "queued", stopped: { kind: "parked", why: "" } });
});

function rig(reads: unknown[]) {
  const calls: string[] = [];
  let poll = () => {};
  const bridge = {
    creerLaDemo: async () => ({ state: "ready", repository: REPOSITORY, issue: { url: `https://github.com/${REPOSITORY}/issues/1` } }),
    suivreLaDemo: async () => reads.shift(),
  };
  const demo = holdTheDemo({ pont: bridge as never, render: () => undefined, openAddition: () => void calls.push("addition"), every: (tick) => void (poll = tick), stop: () => void calls.push("stop") });
  const view = () => demo.see(doc, true) as unknown as Fake;
  const settle = () => new Promise((resolve) => setImmediate(resolve));
  return { calls, view, settle, tick: () => (poll(), settle()), click: (label: string) => (view().dessous("button").find(({ textContent }) => textContent === label) ?? assert.fail(`no button ${label}`)).click() };
}

test("criterion 1 — the demo card says what failed and what happens next, and offers to add one's own project", async () => {
  const r = rig([{ state: "followed", step: "queued" }, { state: "followed", step: "queued", stopped: { kind: "parked", who: "the supervisor", why: "its take failed 3 times. Last reason: the kitchen could not create the worktree" } }, { state: "followed", step: "cooking" }]);
  (await r.settle(), r.click("Create the demo"));
  await r.settle();
  assert.doesNotMatch(r.view().textContent, /parked/);
  await r.tick();
  const text = r.view().textContent;
  assert.match(text, /The kitchen stopped on the demo ticket and parked it: its take failed 3 times\. Last reason: the kitchen could not create the worktree/);
  assert.match(text, /What happens next: it waits for the kitchen's supervisor, which reads parked tickets every 15 minutes and puts it back on the rail/);
  assert.match(text, /Parked column of the brigade-demo project/);
  assert.equal(r.view().dessous("button").some(({ textContent }) => textContent === OR_ADD_OWN), true);
  // Still followed: once the supervisor puts it back, the card moves on and the stop is gone.
  await r.tick();
  assert.doesNotMatch(r.view().textContent, /parked/);
  assert.equal(r.view().dessous("button").some(({ textContent }) => textContent === OR_ADD_OWN), false);
});

test("criterion 1 — a failed take says the kitchen tries again; a question says what to do; the add-own button stops the follow", async () => {
  const r = rig([{ state: "followed", step: "queued", stopped: { kind: "take-failed", why: "The take failed (try 1/3): the kitchen could not create the worktree" } }, { state: "followed", step: "queued", stopped: { kind: "question", why: "" } }, { state: "followed", step: "queued", stopped: { kind: "parked", why: "" } }]);
  (await r.settle(), r.click("Create the demo"));
  await r.settle();
  assert.match(r.view().textContent, /The kitchen could not take the demo ticket\. The take failed \(try 1\/3\)[\s\S]*What happens next: the kitchen tries again by itself/);
  await r.tick();
  assert.match(r.view().textContent, /question[\s\S]*the kitchen left no reason on the ticket[\s\S]*What to do: open the brigade-demo project and answer it on its card/);
  await r.tick();
  assert.match(r.view().textContent, /parked it: the kitchen left no reason on the ticket/);
  r.click(OR_ADD_OWN);
  assert.deepEqual(r.calls.slice(-2), ["stop", "addition"]);
});

// The open issues as GitHub lists them.
const issue = (number: number, labels: string[], body = "") => ({ number, title: `Ticket ${number}`, html_url: `https://github.com/${REPOSITORY}/issues/${number}`, labels: labels.map((name) => ({ name })), body });
const board = (issues: ReturnType<typeof issue>[]) => boardOf({ issues, openPrs: [], closedPrs: [], now: Date.parse("2026-12-13T12:00:00Z") });
const parkedOf = (one: KitchenBoard) => one.columns.find(({ key }) => key === "parked")?.cards.map(({ ticket }) => ticket) ?? [];

test("criterion 2 — every parked ticket is a card of Parked, counted, wherever it is parked: lone, epic child, epic, for the chef, old label", () => {
  const issues = [issue(1, ["fire", "try:2", "parked"]), issue(2, ["epic"]), issue(3, ["fire", "parked"], "Do it.\n\nEpic: #2"), issue(4, ["epic", "parked"]), issue(5, ["epic", "parked:chef"]), issue(6, ["parked:chef"]), issue(7, ["waiting"]), issue(8, ["fire"])];
  const read = board(issues);
  assert.deepEqual(parkedOf(read).sort((a, b) => a - b), [1, 3, 4, 5, 6, 7]);
  const grid = kitchenBoardGrid(doc, read, { openCard: () => undefined, openIssue: () => undefined, openPr: () => undefined, showCard: () => undefined } as never) as unknown as Fake;
  const column = grid.dessous("section").find(({ dataset }) => dataset.colonne === "Parked") ?? assert.fail("no Parked column");
  assert.equal(column.dessous("h4")[0]?.textContent, "Parked6");
  assert.equal(board([issue(1, ["fire", "try:2", "parked"])]).columns.find(({ key }) => key === "parked")?.cards.length, 1, "the demo's only ticket, parked, is the one card of Parked");
});

const facts = (kitchenBoard: KitchenBoard): Facts => ({ etat: "ouverte", lu: "2026-12-13T12:00:00.000Z", compteurs: { rail: 0, auTravail: 0, aLaPass: 0, attend: 0, livres24h: 0 }, attend: [], kitchenBoard }) as Facts;

test("criterion 3 — Home never says nothing waits while the only ticket is parked: its row says so, its pill is not idle, and the head tells it", () => {
  const stuck = board([issue(1, ["fire", "try:2", "parked"])]);
  const line = lineOfProject({ nom: "brigade-demo" }, { a: "2026-12-13T12:00:00.000Z", faits: facts(stuck) }, undefined);
  assert.equal(line.dit, "the kitchen stopped on 1 ticket");
  assert.doesNotMatch(line.dit, /nothing waits for you/);
  assert.equal(stateOfTheLine(line), "parked");
  assert.equal(STATES[stateOfTheLine(line)].dit, "parked");
  // A question for the chef still reads as waiting for the chef, and an empty board as idle.
  assert.equal(stateOfTheLine({ ton: "jaune", dit: "1 decision awaits you · the kitchen stopped on 1 ticket" }), "waiting");
  assert.equal(lineOfProject({ nom: "a" }, { a: "2026-12-13T12:00:00.000Z", faits: facts(board([])) }, undefined).dit, "nothing cooking, nothing waits for you");
  const held = { projet: "brigade-demo", demande: 1, a: "x", tableau: { haut: { ligne: { cooks: 0, readAt: 1 } }, compteurs: [], kitchenBoard: stuck } } as never;
  const reading = readingOf(held, false);
  assert.equal(reading.kind === "fresh" && reading.parked, 1);
  const [, human] = setTheHead(doc, { projets: [{ nom: "brigade-demo", lecture: reading, attend: 0 }], cartes: [], repondre: () => undefined, ouvrir: () => undefined, ouvrirTicket: () => undefined });
  assert.equal(human?.textContent, "1 ticket parked: the kitchen stopped on it");
  const quiet = readingOf({ projet: "a", demande: 1, a: "x", tableau: { haut: { ligne: { cooks: 0, readAt: 1 } }, compteurs: [], kitchenBoard: board([issue(6, ["parked:chef"])]) } } as never, false);
  assert.equal(quiet.kind === "fresh" && quiet.parked, undefined, "a ticket parked for the chef is counted as a question, not twice");
});
