// The supervisor tells a ticket that waits, a stuck one and a station asleep or offline apart, and files a defect once (#6277).
// The case replayed is the lectore station of Dec 22: four defects filed for one cause, reviews parked for the chef while they only
// waited for their proof, and while the computer slept with no network.
import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { gitCli } from "../../src/kitchen/kitchen.ts";
import { applyAgentActions, type AgentAction } from "../../src/kitchen/agents.ts"; import type { ObservedDefect } from "../../src/ticket-store/index.ts";
import type { Gestures } from "../../src/kitchen/gestures.ts"; import type { Gh } from "../../src/code-host/github/gh.ts";
import type { Issue } from "../../src/kitchen/decide.ts";
import type { Kind } from "../../src/kitchen/runs.ts";
import { stationPauses } from "../../src/supervision/station-pause.ts";
import { openKitchen } from "../support/plain-kitchen.ts";
import { fakeGh, origin, turnsUntil, type FakeIssue } from "../support/fake-kitchen.ts";
import { ENV_GIT } from "../outils.ts";

const MIN = 60_000;
const DEFECT = { title: "The kitchen again launches no pass for in-pass tickets whose PRs have green CI and no conflict while no pass runs (regression of #6264)", body: "facts", proof: "a pass runs for each in-pass ticket", observed: "o/r" };

// A project whose supervisor answers `answer` at each pass: Brigade's defects are `defects`, and its station (station-pause.ts) runs on the
// test's clock. A turn is a round of the station, every quarter of an hour, then the kitchen's turn unless the station pauses, as main.ts does.
function station(answer: (ticket: number, waiting: number) => AgentAction[], defects = "[]") {
  const { root, clone } = origin();
  const fake = fakeGh();
  const ticket = fake.add("Something that waits for the supervisor", ["parked"]);
  const waiting = fake.add("A screen that waits for the first", ["fire", "prio:1"], `Depends on #${ticket}`);
  const brigade: string[][] = [], launched: Kind[] = [], lines: string[] = [];
  const gh: Gh = (args, input) => {
    if (args[args.indexOf("-R") + 1] !== "benomite/brigade") return fake.gh(args, input);
    brigade.push(args);
    return Promise.resolve(args[1] === "list" ? defects : args[1] === "create" ? "https://github.com/benomite/brigade/issues/9000\n" : "");
  };
  const result = JSON.stringify({ type: "result", result: `\`\`\`json\n${JSON.stringify({ actions: answer(ticket, waiting) })}\n\`\`\`` });
  writeFileSync(join(root, "supervisor.sh"), `#!/bin/sh\ncat > /dev/null\ncat <<'END'\n${result}\nEND\n`, { mode: 0o755 });
  const clock = { now: 10 * 60 * MIN }, net = { up: true }, pauses = stationPauses(() => clock.now);
  pauses.reach = async () => net.up;
  void pauses.round(15 * MIN); // the station's first round
  const kitchen = openKitchen({
    repo: "o/r", base: "main", clone, worktrees: join(root, "wt"), state: join(root, "state"), gh, git: gitCli({ ...ENV_GIT }, clone),
    launch: (kind: Kind, cwd, _write, _calibration, input) => (launched.push(kind), { command: kind === "supervisor" ? join(root, "supervisor.sh") : "true", args: [], input, cwd, env: { ...ENV_GIT }, secrets: {} }),
    places: () => 2, supervisorEveryMs: 15 * MIN, now: () => clock.now, resumed: pauses.resumed, log: (line) => lines.push(line),
  });
  const issue = (n: number) => fake.issues.get(n) as FakeIssue;
  return {
    kitchen, turn: async () => void ((await pauses.round(15 * MIN)) && (await kitchen.turn())), launched, lines, brigade, ticket: issue(ticket), waiting: issue(waiting),
    pass: (ms: number) => void (clock.now += ms), network: (up: boolean) => void (net.up = up),
    filed: () => brigade.filter((args) => args[0] === "issue" && args[1] !== "list"),
  };
}
const toChefAndBrigade = (ticket: number): AgentAction[] => [{ kitchen: DEFECT }, { chef: ticket, question: "Every review waits: should the kitchen be restarted?" }];

const WHY = "the station came back from a sleep or a lost network less than 15 minutes ago";

test("right after the station wakes from sleep, the supervisor is not launched: it files no defect and parks nothing for the chef until a quarter of an hour has passed (#6277, 2)", async (t) => {
  t.mock.method(console, "log", () => {});
  const s = station(toChefAndBrigade);
  s.pass(8 * 60 * MIN); // the computer sleeps: no round for eight hours
  await s.turn();
  s.pass(14 * MIN);
  await s.turn();
  assert.deepEqual(s.launched, [], s.lines.join("\n"));
  assert.ok(s.lines.includes(`the supervisor waits: ${WHY}`), s.lines.join("\n"));
  assert.deepEqual(s.filed(), []);
  assert.ok(!s.ticket.labels.includes("parked:chef"));
  // Steady again, the same answer is applied: the wake was the only thing holding it.
  s.pass(2 * MIN);
  await turnsUntil(() => s.ticket.labels.includes("parked:chef"), s.turn, 50);
  assert.deepEqual(s.launched, ["supervisor"]);
  assert.ok(s.filed().some((args) => args[1] === "create"), s.lines.join("\n"));
});

test("a supervisor's answer that ends after the station slept is not applied: no defect filed, nothing parked for the chef (#6277, 2)", async (t) => {
  t.mock.method(console, "log", () => {});
  const s = station(toChefAndBrigade);
  await s.turn();
  assert.deepEqual(s.launched, ["supervisor"], s.lines.join("\n"));
  s.pass(3 * 60 * MIN);
  await turnsUntil(() => s.lines.some((line) => line.startsWith("the supervisor's answer is not applied")), s.turn, 50);
  assert.ok(s.lines.includes(`the supervisor's answer is not applied: ${WHY}`), s.lines.join("\n"));
  assert.deepEqual(s.filed(), []);
  assert.ok(!s.ticket.labels.includes("parked:chef"));
});

test("while the station has no network, and for a quarter of an hour after it is back, the supervisor is not launched (#6277, 2)", async (t) => {
  t.mock.method(console, "log", () => {});
  const s = station(toChefAndBrigade);
  s.network(false);
  await s.turn();
  s.pass(MIN);
  await s.turn();
  s.network(true);
  s.pass(MIN);
  await s.turn();
  assert.deepEqual(s.launched, [], s.lines.join("\n"));
  assert.ok(s.lines.includes(`the supervisor waits: ${WHY}`), s.lines.join("\n"));
  s.pass(15 * MIN);
  await s.turn();
  assert.deepEqual(s.launched, ["supervisor"], s.lines.join("\n"));
});

test("a ticket that waits for a ticket it depends on is never put on the chef's card, blocked or parked by the supervisor; its other gestures are applied (#6277, 1)", async () => {
  const s = station((ticket, waiting) => [
    { chef: waiting, question: "It is stuck: what should the kitchen do?" },
    { blocked: waiting, cause: "it is stuck", who: "you", gesture: "look at it" },
    { park: waiting, reason: "for the chef: it is stuck; follow up on 2026-12-24" },
    { comment: waiting, body: "It waits for its dependency." },
    { comment: ticket, body: "Read." },
  ]);
  await turnsUntil(() => s.ticket.comments.length > 0, s.turn, 50);
  assert.deepEqual(s.waiting.labels, ["fire", "prio:1"], s.lines.join("\n"));
  assert.deepEqual(s.waiting.comments.filter((one) => one.startsWith("The kitchen's supervisor")), ["The kitchen's supervisor: It waits for its dependency."]);
  const ignored = s.lines.flatMap((line) => /^supervisor: gesture ignored — \{"(\w+)":(\d+)/.exec(line)?.slice(1) ?? []);
  assert.deepEqual(ignored, ["chef", String(s.waiting.number), "blocked", String(s.waiting.number), "park", String(s.waiting.number)], s.lines.join("\n"));
  assert.match(readFileSync(join(import.meta.dirname, "../../../agents/kitchen/supervisor.md"), "utf8"), /\*\*Un ticket qui attend n'est pas bloqué\.\*\*[^\n]*ni `chef`, ni `blocked`, ni `park`/);
});

test("a ticket whose proof is made or waits its turn is never put on the chef's card, blocked or parked by the supervisor (#6277, 1)", async () => {
  const done: string[] = [];
  const act = { labels: async (n: number, add: string[]) => void done.push(`labels #${n} +${add.join(",")}`), comment: async (n: number) => void done.push(`comment #${n}`) } as unknown as Gestures;
  const issues = new Map<number, Issue>([[7, { number: 7, title: "Review", labels: ["in-pass"], trusted: true, dependsOn: [] }]]);
  const answer: AgentAction[] = [{ chef: 7, question: "Stuck?" }, { blocked: 7, cause: "c", who: "w", gesture: "g" }, { park: 7, reason: "r" }];
  await applyAgentActions(answer, { act, issues, log: () => {}, who: "supervisor", proofs: [7] });
  assert.deepEqual(done, []);
  await applyAgentActions(answer, { act, issues, log: () => {}, who: "supervisor", proofs: [] });
  assert.ok(done.length > 0, "without its proof under way, the same answer acts");
});

// Brigade's kitchen defects as `gh issue list --state all` gives them, newest first, and what the `kitchen` gesture did there.
async function file(listed: Array<{ number: number; title: string; state: "OPEN" | "CLOSED" }>, defect: ObservedDefect) {
  const calls: string[][] = [];
  const gh: Gh = async (args) => (calls.push(args), args[1] === "list" ? JSON.stringify(listed) : args[1] === "create" ? "https://github.com/benomite/brigade/issues/9000\n" : "");
  const lines: string[] = [];
  await applyAgentActions([{ kitchen: defect }], { act: {} as Gestures, issues: new Map(), log: (line) => lines.push(line), who: "supervisor", gh });
  const did = (verb: string) => calls.filter((args) => args[0] === "issue" && args[1] === verb).map((args) => args[2] ?? "");
  return { created: did("create").length, reopened: did("reopen"), commented: did("comment"), list: calls.find((args) => args[1] === "list") ?? [], lines };
}
const REGRESSION = (of: number) => `The kitchen again launches no pass for in-pass tickets whose PRs have green CI and no conflict while no pass runs (regression of #${of})`;

test("one cause gives one open defect: a repeat in other words comments on it, a closed one is reopened rather than filed again (#6277, 3)", async () => {
  // The four defects of Dec 22, each a regression of the one before: the second and the next ones comment on the first.
  const open = await file([{ number: 6257, title: REGRESSION(6231), state: "OPEN" }], DEFECT);
  assert.deepEqual([open.created, open.reopened, open.commented], [0, [], ["6257"]], open.lines.join("\n"));
  assert.ok(open.list.includes("all"), "the closed defects are read too");
  const closed = await file([{ number: 6257, title: REGRESSION(6231), state: "CLOSED" }], DEFECT);
  assert.deepEqual([closed.created, closed.reopened, closed.commented], [0, ["6257"], ["6257"]]);
  assert.ok(closed.lines.includes("supervisor: kitchen defect already filed, reopened benomite/brigade#6257"), closed.lines.join("\n"));
  // The open one is preferred to a closed one of the same cause.
  const both = await file([{ number: 6269, title: REGRESSION(6264), state: "OPEN" }, { number: 6257, title: REGRESSION(6231), state: "CLOSED" }], DEFECT);
  assert.deepEqual([both.created, both.reopened, both.commented], [0, [], ["6269"]]);
  // The supervisor names the defect it repeats, whatever its title; a number that is no kitchen defect files a new one.
  const named = await file([{ number: 6180, title: "The kitchen launches no pass for an in-pass ticket whose PR has green CI", state: "CLOSED" }], { ...DEFECT, defect: 6180 });
  assert.deepEqual([named.created, named.reopened, named.commented], [0, ["6180"], ["6180"]]);
  const other = await file([{ number: 6180, title: "A cook cannot reach main", state: "CLOSED" }], { ...DEFECT, defect: 42 });
  assert.deepEqual([other.created, other.reopened, other.commented], [1, [], []]);
  assert.match(readFileSync(join(import.meta.dirname, "../../../agents/kitchen/supervisor.md"), "utf8"), /Une cause n'a qu'un ticket ouvert[^\n]*donne son numéro dans `defect`[^\n]*rouvre un ticket fermé plutôt que d'en déposer un autre/);
});
