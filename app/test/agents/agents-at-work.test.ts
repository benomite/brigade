// The Agents tab: every agent of the kitchen (manager, cook, pass, supervisor, closer), what it is for, what it does now and
// its last actions, read from a fake GitHub alone (#5624) — no command is launched and nothing is read from the station.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { afterEach, test } from "node:test";
import type { AnswerGitHub, CallGitHub } from "../../src/account/board/client.ts";
import { readTheBoardOfRepository } from "../../src/board/read.ts";
import { PURPOSES, readTheAgents, type Agent } from "../../src/team-of-the-box.ts";
import { holdTheAgents } from "../../src/vue/agents/agents.js";
import { WORDS, type AgentRole } from "../../src/vue/components/role-mark/role-mark.js";
import { source } from "../../src/vue/agents/source.js";
import { Fake, repos } from "../helpers/false-vue.ts";

const REPOSITORY = "chef/neuve";
const NOW = new Date("2026-11-26T12:00:00.000Z");
const HOUR = 3_600_000;
const at = (hoursAgo: number) => new Date(NOW.getTime() - hoursAgo * HOUR).toISOString();
const ok = (data: unknown): AnswerGitHub => ({ status: 200, data });
const url = (n: number) => `https://github.com/${REPOSITORY}/issues/${n}`;
const issue = (number: number, labels: string[]) => ({ number, title: `Ticket ${number}`, html_url: url(number), created_at: at(30), labels: labels.map((name) => ({ name })) });
const labeled = (name: string, hoursAgo: number) => ({ event: "labeled", label: { name }, created_at: at(hoursAgo) });
// What the agents left on GitHub: a comment on a ticket, a label put on one, an issue or a pull request.
const comment = (n: number, body: string, hoursAgo: number, association = "OWNER") => ({ issue_url: `https://api.github.com/repos/${REPOSITORY}/issues/${n}`, body, created_at: at(hoursAgo), author_association: association });
const labelEvent = (n: number, name: string, hoursAgo: number) => ({ event: "labeled", label: { name }, created_at: at(hoursAgo), issue: { number: n } });
const opened = (number: number, title: string, body: string, hoursAgo: number, more: object = {}) => ({ number, title, body, created_at: at(hoursAgo), author_association: "OWNER", state: "closed", ...more });

type Kitchen = { issues?: object[]; timelines?: Record<number, object[]>; comments?: object[]; events?: object[]; recent?: object[]; closings?: object[] };
// A fake GitHub: the board's reads, and the repository's latest comments, label events and issues. Every path asked is kept.
function github({ issues = [], timelines = {}, comments = [], events = [], recent = [], closings = [] }: Kitchen, asked: string[] = []): CallGitHub {
  return async (path) => {
    asked.push(path);
    if (path.startsWith(`/repos/${REPOSITORY}/issues?state=open`)) return ok(issues);
    if (path.startsWith(`/repos/${REPOSITORY}/issues?state=all`)) return ok(recent);
    if (path.startsWith(`/repos/${REPOSITORY}/issues/comments?`)) return ok(comments);
    if (path.startsWith(`/repos/${REPOSITORY}/issues/events?`)) return ok(events);
    if (path.startsWith("/search/issues?")) return ok({ items: closings });
    if (path.startsWith(`/repos/${REPOSITORY}/pulls`)) return ok([]);
    if (path === `/repos/${REPOSITORY}`) return ok({ default_branch: "main", permissions: { push: true } });
    if (/\/pulls\/\d+$/.test(path)) return ok({ additions: 1, deletions: 0 });
    if (/\/issues\/\d+\/timeline/.test(path)) return ok(timelines[Number(/issues\/(\d+)\//.exec(path)?.[1])] ?? []);
    return { status: 404, data: { message: "Not Found" } };
  };
}

// The agents of a project whose GitHub holds `call`.
async function read(call: CallGitHub, cooksHere = true, closerSaid?: () => { serves: boolean; reason: string | null }) {
  return readTheAgents({
    station: "box",
    cooksHere,
    board: () => readTheBoardOfRepository({ depot: REPOSITORY, appeler: call, maintenant: () => NOW }),
    repository: REPOSITORY,
    call,
    now: () => NOW.getTime(),
    closerSaid,
  });
}
const of = (agents: Agent[], name: string): Agent => agents.find(({ agent }) => agent === name) ?? assert.fail(`no ${name}`);

// Criterion 1.
test("every agent of the kitchen is listed even when none is at work, each with what it is for in one line", async () => {
  const { agents } = await read(github({ issues: [issue(1, []), issue(2, ["fire"])] }));
  assert.deepEqual(agents.map(({ agent }) => agent), ["manager", "cook", "pass", "supervisor", "closer"]);
  for (const one of agents) {
    assert.equal(one.purpose, PURPOSES[one.agent]);
    assert.match(one.purpose, /^[A-Z][^\n]{10,100}\.$/, `${one.agent}: one line`);
    assert.deepEqual(one.now, []);
  }
  const tab = await shown({ agents });
  for (const name of ["manager", "cook", "pass", "supervisor", "closer"]) {
    const mark = block(tab, name).descendants().find((one) => one.className === "role-mark") ?? assert.fail(`no mark for ${name}`);
    assert.equal(mark.dataset.role, name);
    assert.equal(mark.ariaLabel, WORDS[name as AgentRole], "the role word is the mark's accessible label");
    assert.equal(mark.title, WORDS[name as AgentRole], "and its hover");
    assert.doesNotMatch(block(tab, name).textContent, new RegExp(`^${WORDS[name as AgentRole]}`), "the role word is no longer text");
  }
  for (const purpose of Object.values(PURPOSES)) assert.ok(tab.textContent.includes(purpose), purpose);
  assert.doesNotMatch(tab.textContent, /No agent at work/);
});

// Criterion 2.
test("an agent at work says its ticket, since when and on which station; one with nothing to do is idle since its last action", async () => {
  const call = github({
    issues: [issue(3, ["fire", "taken"]), issue(4, ["fire", "in-pass"]), issue(5, ["fire"])],
    timelines: { 3: [labeled("taken", 4)], 4: [labeled("in-pass", 2)] },
    comments: [comment(5, "The kitchen's supervisor: Parked for the chef: which wording?", 2)],
  });
  const { agents } = await read(call);
  assert.deepEqual(of(agents, "cook").now, [{ ticket: 3, since: at(4), station: "box", url: url(3) }]);
  assert.deepEqual(of(agents, "pass").now, [{ ticket: 4, since: at(2), station: "box", url: url(4) }]);
  assert.equal(of(agents, "cook").idleSince, null);
  assert.equal(of(agents, "supervisor").idleSince, at(2));
  assert.equal(of(agents, "manager").idleSince, null);
  assert.deepEqual((await read(call, false)).agents.flatMap(({ now }) => now.map(({ station }) => station)), [null, null]);
  const tab = await shown({ agents });
  assert.match(block(tab, "cook").textContent, /Now: #3 for 4 h, on box/);
  assert.match(block(tab, "pass").textContent, /Now: #4 for 2 h, on box/);
  assert.match(block(tab, "supervisor").textContent, /Idle for 2 h/);
  assert.match(block(tab, "manager").textContent, /IdleNo action read yet\./);
});

// Criterion 3.
test("each agent's last actions are read from what it signed or did on GitHub, dated, in plain words, about the last five", async () => {
  const call = github({
    comments: [
      comment(10, "The kitchen's supervisor: Parked for the chef: which of the two texts?", 1),
      comment(11, "The kitchen's supervisor: Closed: already served by #9.", 2),
      comment(12, "The kitchen's supervisor: Parked: waits for kitchen defect #99.", 3),
      comment(13, "The kitchen's supervisor: the cook is stuck on its tests.", 4),
      comment(14, "The kitchen's supervisor: Parked for the chef: one more.", 5),
      comment(15, "The kitchen's supervisor: Parked for the chef: the oldest.", 6),
      comment(16, "The kitchen's supervisor: Parked for the chef: from someone who cannot write.", 0.5, "NONE"),
      comment(20, "The kitchen's manager: split into #21, #22.", 7),
      comment(23, "Sent back to a cook (try 1/3): refused by the pass: the test is missing.", 1.5),
      comment(24, "The pass approves PR #30, but it touches a risk zone: it waits for the chef to merge it.", 2.5),
      comment(25, "Parked for the chef by its cook: which colour?", 3.5),
      comment(26, "Parked for the supervisor: refused 3 times. Last reason: red.", 0.2),
    ],
    events: [labelEvent(40, "taken", 0.7), labelEvent(41, "model:opus", 8), labelEvent(41, "effort:high", 8), labelEvent(41, "ready", 8), labelEvent(42, "in-pass", 0.3)],
    recent: [
      opened(30, "#24 — the risk zone", "Closes #24", 9, { pull_request: { merged_at: at(0.1) } }),
      opened(31, "#27 — a delivery", "Closes #27", 9, { pull_request: { merged_at: at(1.2) } }),
      opened(32, "#28 — still open", "Closes #28", 9, { pull_request: { merged_at: null } }),
      opened(33, "fire: repair main", "The jobs.\n\nOpened by the kitchen's supervisor.", 0.8),
      opened(34, "Closing pass on `main`: prune dead code and duplicates", "<!-- brigade:fermeture sha=abc -->", 30, { state: "open" }),
      opened(35, "Closing pass on `main`: prune dead code and duplicates", "<!-- brigade:fermeture sha=abd -->", 50, { author_association: "NONE" }),
    ],
    closings: [opened(36, "Closing pass on `main`: prune dead code and duplicates", "<!-- brigade:fermeture sha=old -->", 200)],
  });
  const { agents } = await read(call);
  const words = (name: string) => of(agents, name).actions.map(({ words }) => words);
  assert.deepEqual(words("supervisor"), ["opened #33", "parked #10 for the chef", "closed #11", "parked #12", "commented on #13"], "the five newest, untrusted text left out");
  assert.deepEqual(words("manager"), ["split #20 into #21, #22", "qualified #41 for opus"]);
  assert.deepEqual(words("pass"), ["merged PR #31 of #27", "sent #23 back to a cook", "approved PR #30 of #24, for the chef to merge"], "a PR the chef merged is the pass's approval, not its merge");
  assert.deepEqual(words("cook"), ["delivered #42 to the pass", "took #40", "asked the chef about #25"]);
  assert.deepEqual(words("closer"), ["opened closing issue #34", "opened closing issue #36"]);
  assert.deepEqual(of(agents, "closer").now, [{ ticket: 34, since: at(30), station: null, url: url(34) }]);
  const first = of(agents, "supervisor").actions[1];
  assert.deepEqual(first, { at: at(1), ticket: 10, words: "parked #10 for the chef", url: url(10) });

  const opens: string[] = [];
  const tab = await shown({ agents }, "parade", async (link) => (opens.push(link), true));
  const line = block(tab, "supervisor").descendants().filter((one) => one.className === "agent-action")[1] ?? assert.fail("no second action");
  assert.match(line.textContent, /^parked #10 for the chef1 h ago$/);
  assert.equal(line.descendants().find((one) => one.className === "agent-quand")?.title, at(1), "its date on hover");
  (line.descendants().find((one) => one.className === "agent-lien") ?? assert.fail("no link")).click();
  await repos();
  assert.deepEqual(opens, [url(10)]);
});

test("each activity line starts with its agent's role mark, whose word is its label and hover, and no longer says the role as text", async () => {
  const action = (n: number) => ({ at: at(1), ticket: n, words: `took #${n}`, url: url(n) });
  const names = ["manager", "cook", "pass", "supervisor", "closer"];
  const agents = names.map((agent) => ({ agent, purpose: PURPOSES[agent as keyof typeof PURPOSES], now: [], idleSince: null, actions: [action(7)], ...(agent === "closer" ? { closer: { station: true, reason: null, last: null } } : {}) }));
  const tab = await shown({ agents }, "parade", async () => true);
  for (const name of names) {
    const line = block(tab, name).descendants().find((one) => one.className === "agent-action") ?? assert.fail(`no action of ${name}`);
    const mark = line.children[0] ?? assert.fail(`no mark on the line of ${name}`);
    assert.equal(mark.className, "role-mark");
    assert.equal(mark.dataset.role, name);
    assert.equal(mark.ariaLabel, name.charAt(0).toUpperCase() + name.slice(1));
    assert.equal(mark.title, mark.ariaLabel);
    assert.equal(line.textContent, "took #71 h ago", "the word is not in the line's text");
  }
});

// Criterion 4.
test("all of it is read from GitHub: the reading asks only GitHub's API, and team-of-the-box.ts reads no station and launches nothing", async () => {
  const asked: string[] = [];
  await read(github({}, asked));
  assert.ok(asked.length > 0);
  assert.deepEqual(asked.filter((path) => !path.startsWith(`/repos/${REPOSITORY}`) && !path.startsWith("/search/issues?q=repo%3Achef%2Fneuve")), []);
  const code = readFileSync(new URL("../../src/team-of-the-box.ts", import.meta.url), "utf8").replace(/^\/\/.*$/gm, "");
  assert.doesNotMatch(code, /launch|facts|COMMAND|from "node:|\/station\/|spawn|ofRuntime/i);
  const refusing: CallGitHub = async () => ({ status: 403, data: { message: "rate limited" } });
  await assert.rejects(read(refusing), /./);
});

const THE_REAL = { ...source };
afterEach(() => void Object.assign(source, THE_REAL));
async function shown(reading: unknown, project = "parade", open: (url: string) => Promise<boolean> = async () => true) {
  Object.assign(source, { lire: async () => reading, ouvrir: open });
  const tab = holdTheAgents({ createElement: (tag: string) => new Fake(tag) }, { maintenant: () => NOW.getTime() });
  tab.lire(project);
  for (let i = 0; i < 3; i++) await repos();
  return tab.element as unknown as Fake;
}
const block = (tab: Fake, name: string): Fake => tab.descendants().find((one) => one.className === "agent" && one.dataset.agent === name) ?? assert.fail(`no block for ${name}`);

test("a ticket that was not opened says so above the agents", async () => {
  const { agents } = await read(github({ comments: [comment(10, "The kitchen's supervisor: Closed: done.", 1)] }));
  const tab = await shown({ agents }, "parade", async () => false);
  (block(tab, "supervisor").descendants().find((one) => one.className === "agent-lien") ?? assert.fail("no link")).click();
  for (let i = 0; i < 3; i++) await repos();
  assert.match(tab.textContent, /^#10 was not opened/);
});

test("a reading that fails says the agents were not reached, its detail on hover; one that is not a reading says so", async () => {
  Object.assign(source, { lire: () => Promise.reject(new Error("GitHub answered HTTP 403")) });
  const tab = holdTheAgents({ createElement: (tag: string) => new Fake(tag) });
  tab.lire("parade");
  for (let i = 0; i < 3; i++) await repos();
  const element = tab.element as unknown as Fake;
  assert.match(element.textContent, /^The agents not reached\./);
  assert.match([element, ...element.descendants()].map(({ title, ariaLabel }) => `${title} ${ariaLabel}`).join(" "), /HTTP 403/);
  assert.match((await shown({ error: "boom" })).textContent, /^The agents' reading is not readable/);
  assert.match((await shown({ agents: [{ agent: "cook", ticket: 3, since: null, station: null }] })).textContent, /^The agents' reading is not readable/, "the old shape is not a reading");
});

// #5672: the closer's block says its last closing issue, why it cannot run, never "Idle".
const closingIssue = (number: number, hoursAgo: number, more: object = {}) => opened(number, "Closing pass on `main`: prune dead code and duplicates", "<!-- brigade:fermeture sha=abc -->", hoursAgo, more);
async function closerBlock(said: (() => { serves: boolean; reason: string | null }) | undefined, closings: object[] = [closingIssue(7, 400)]) {
  const { agents } = await read(github({ closings }), true, said);
  const tab = await shown({ agents });
  return { agent: of(agents, "closer"), text: block(tab, "closer").textContent };
}

test("the closer's block shows its last closing issue, linked, and the date it opened", async () => {
  const { agent, text } = await closerBlock(() => ({ serves: true, reason: null }), [closingIssue(7, 400), closingIssue(9, 100)]);
  assert.deepEqual(agent.closer?.last, { ticket: 9, at: at(100), url: url(9) });
  assert.match(text, /Last closing issue: #9 opened 4 d 4 h ago/);
  const opens: string[] = [];
  const { agents } = await read(github({ closings: [closingIssue(9, 100)] }), true, () => ({ serves: true, reason: null }));
  const tab = await shown({ agents }, "parade", async (link) => (opens.push(link), true));
  (block(tab, "closer").descendants().find((one) => one.className === "agent-lien" && one.textContent === "#9") ?? assert.fail("no link")).click();
  await repos();
  assert.deepEqual(opens, [url(9)]);
});

test("a closer that cannot run shows the reason its station gives, never Idle", async () => {
  for (const reason of ["no calibration: set closer.calibration in .claude/brigade/projet.json", "closing issue #7 is still open", "12 of 20 merges since the last closing issue #7"]) {
    const { agent, text } = await closerBlock(() => ({ serves: true, reason }));
    assert.equal(agent.closer?.reason, reason);
    assert.match(text, new RegExp(`Cannot run: ${reason.replace(/[.#]/g, "\\$&")}`));
    assert.doesNotMatch(text, /Idle/);
  }
  const { text } = await closerBlock(() => ({ serves: true, reason: null }), []);
  assert.doesNotMatch(text, /Idle/);
  assert.match(text, /Waiting for its next pass/);
  assert.match(text, /No closing issue read yet/);
});

// What the Stations tab says of the project, as the view gives it to the Agents tab when this computer's station does not serve it.
async function closerWithout(of: unknown) {
  const { agents } = await read(github({ closings: [closingIssue(7, 400)] }), true, () => ({ serves: false, reason: "closing issue #7 is still open" }));
  Object.assign(source, { lire: async () => ({ agents }), ouvrir: async () => true });
  const tab = holdTheAgents({ createElement: (tag: string) => new Fake(tag) }, { maintenant: () => NOW.getTime(), stations: () => of as never });
  tab.lire("parade");
  for (let i = 0; i < 3; i++) await repos();
  return block(tab.element as unknown as Fake, "closer").textContent;
}

test("without this computer's station, the closer's block says what the Stations tab says: no station only when none serves, else where it runs or that nothing was read", async () => {
  const none = await closerWithout({ lues: true, haut: { etat: "personne", vert: false }, servantes: [] });
  assert.match(none, /No station serves this project/);
  const there = await closerWithout({ lues: true, haut: { etat: "cuit", vert: true, stations: ["the box"] }, servantes: [{ nom: "the box", ici: false }] });
  assert.match(there, /the box cooks this project: its closer runs there, and its state is not read here/);
  assert.doesNotMatch(there, /No station serves|Idle|Cannot run/);
  const set = await closerWithout({ lues: true, haut: { etat: "hors-ligne", vert: false, station: "the box", ici: false, sorte: "box", dit: "offline since 09:00 UTC", illisible: false }, servantes: [{ nom: "the box", ici: false }] });
  assert.match(set, /the box cooks this project, but it is offline since 09:00 UTC/);
  assert.doesNotMatch(set, /No station serves/);
  const unread = await closerWithout({ lues: false, haut: { etat: "personne", vert: false }, servantes: [] });
  assert.match(unread, /stations are not read yet/);
  assert.doesNotMatch(unread, /No station serves/);
  assert.match(await closerWithout(undefined), /stations are not read yet/);
});
