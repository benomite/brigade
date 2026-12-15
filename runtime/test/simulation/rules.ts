// The rules the kitchen must keep in every world (#4936). They are judged from what the world sees at the kitchen's two borders (what it writes
// to GitHub, what it launches) and from what the world itself did; none reads the kitchen's own state, so none can agree with its mistakes.
import { existsSync } from "node:fs";
import { TRIES_MAX } from "../../src/kitchen/decide.ts";
import { issueOfBranch } from "../../src/code-host/github/github.ts";
import type { Kind } from "../../src/kitchen/runs.ts";
import type { fakeGh, FakePr } from "../support/fake-kitchen.ts";

export type Violation = { invariant: string; message: string; step: number };
export type Launch = { id: number; kind: Kind; issue: number | null; act: string; name: string; exit: string; gate: string | null };
export type Facts = {
  tickets: number[];
  // Why a ticket may be cooked again, since its last cook was launched.
  causes: Map<number, string[]>;
  // The ticket each ticket waits for, while it is open.
  waits: Map<number, number>;
  // What the kitchen wrote on each ticket, oldest first (the chef's own answers are not in it).
  kitchen: Map<number, string[]>;
  // The merge request the chef was last shown on a ticket: the risk files' change it names. What the chef approved: those changes.
  requests: Map<number, string | null>;
  approvals: Map<number, Set<string>>;
  // The children of each epic.
  epics: Map<number, number[]>;
  // Tickets that are on no rail by design (human, idea, backlog).
  exempt: Set<number>;
  // How many agents of each answer ended on a ticket: the gestures one answer makes are made once.
  acts: Map<string, number>;
  launches: Launch[];
  merges: number[];
  fake: ReturnType<typeof fakeGh>;
  bare: string;
  baseState?: "green" | "red" | "missing";
  baseFails: string[];
  violation: Violation | null;
  clock: number;
  now: () => number;
  step?: number;
  fail: (invariant: string, message: string) => void;
  cause: (issue: number, why: string) => void;
  sync: () => void;
  riskContent: (head: string) => string;
};

export const newFacts = (fake: Facts["fake"], bare: string): Facts => {
  const facts: Facts = {
    tickets: [], causes: new Map(), waits: new Map(), kitchen: new Map(), requests: new Map(), approvals: new Map(), exempt: new Set(), epics: new Map(), acts: new Map(), launches: [], merges: [], fake, bare, baseFails: [], violation: null, clock: 100_000_000, now: () => facts.clock,
    fail: (invariant, message) => { facts.violation ??= { invariant, message, step: facts.step ?? -1 }; },
    cause: (issue, why) => facts.causes.set(issue, [...(facts.causes.get(issue) ?? []), why]),
    sync: () => {},
    riskContent: () => "",
  };
  return facts;
};

const MAX_COOKS = 14; // a ticket cooked more often than this in one world is in a loop, whatever the reasons
const namesOf = (log: string) => [...log.matchAll(/✖ (.+?) \(\d+(?:\.\d+)?ms\)$/gm)].map((found) => found[1] as string);
const countOf = (facts: Facts, key: string) => facts.acts.get(key) ?? 0;
const prOf = (facts: Facts, issue: number): FakePr | undefined => facts.fake.prs.find((pr) => !pr.merged && Number(issueOfBranch(pr.head)) === issue);

function lostToTheBase(facts: Facts, issue: number, what: string) {
  const pr = prOf(facts, issue);
  if (pr === undefined || pr.checks !== "FAILURE" || facts.baseState !== "red") return;
  const ours = namesOf(pr.log ?? "");
  if (ours.length > 0 && ours.every((name) => facts.baseFails.includes(name))) facts.fail("try-lost-to-the-base", `#${issue} lost a try (${what}) for ${ours.join(", ")}, which the base already fails (${facts.baseFails.join(", ")})`);
}

export const rules = {
  // No two agents on a ticket at once; no launch over a run nobody read; a cook is relaunched only for a reason the world explains;
  // a ticket that waits for an open ticket, or is on no rail, is never cooked.
  onLaunch(facts: Facts, launch: Launch, runLeft: boolean) {
    if (runLeft) facts.fail("answer-lost", `${launch.name} was launched over a run of the same name that the kitchen had not read yet`);
    if (launch.issue === null || (launch.kind !== "cook" && launch.kind !== "pass")) return;
    const { issue } = launch;
    const busy = facts.launches.find((one) => one.issue === issue && (one.kind === "cook" || one.kind === "pass") && !existsSync(one.exit));
    if (busy !== undefined) facts.fail("one-agent-per-ticket", `${launch.name} was launched while ${busy.name} (agent ${busy.id}) had not ended`);
    if (launch.kind !== "cook") return;
    const before = facts.launches.filter((one) => one.issue === issue && one.kind === "cook").length;
    if (before > 0 && (facts.causes.get(issue) ?? []).length === 0) facts.fail("no-cook-without-cause", `a cook was launched again on #${issue} (launch ${before + 1}) and nothing happened to it since its last cook was launched`);
    if (before >= MAX_COOKS) facts.fail("cook-loop", `#${issue} was cooked ${before + 1} times`);
    facts.causes.set(issue, []);
    const waitsFor = facts.waits.get(issue);
    if (waitsFor !== undefined && facts.fake.issues.get(waitsFor)?.closed === false) facts.fail("taken-while-waiting", `#${issue} was cooked while it waits for #${waitsFor}, which is open`);
    const labels = facts.fake.issues.get(issue)?.labels ?? [];
    if (labels.some((label) => ["human", "idea", "epic"].includes(label)) || facts.exempt.has(issue) && !labels.includes("fire")) facts.fail("taken-off-the-rail", `#${issue} was cooked with labels ${labels.join(", ")}`);
    facts.acts.set(`${issue}:cooked:${launch.act}`, countOf(facts, `${issue}:cooked:${launch.act}`) + 1);
  },
  onComment(facts: Facts, issue: number, body: string) {
    facts.kitchen.set(issue, [...(facts.kitchen.get(issue) ?? []), body]);
    const request = /^The pass approves PR #(\d+), but /.exec(body);
    if (request !== null) {
      const head = /head=([0-9a-f]+)/.exec(body)?.[1];
      facts.requests.set(issue, head === undefined ? null : facts.riskContent(head));
      facts.approvals.set(issue, new Set());
    }
    if (/^The kitchen: try \d+\/\d+ of this epic's pull request, at [0-9a-f]+: the CI is red/.test(body)) lostToTheBase(facts, issue, "a try of the epic's pull request");
    // A refusal by the pass cancels the chef's approvals.
    if (/refused by the pass: /.test(body)) { facts.requests.delete(issue); facts.approvals.delete(issue); }
  },
  // A try counted for a red CI is never counted for tests the base already fails: a lone ticket's try is its `try:<n>` label, said by the
  // comment just before it; an epic's try is a comment of its own.
  onLabels(facts: Facts, issue: number, added: string[]) {
    if (!added.some((label) => /^try:\d+$/.test(label))) return;
    if (/^Sent back to a cook \(try \d+\/\d+\): the CI is red/.test((facts.kitchen.get(issue) ?? []).at(-1) ?? "")) lostToTheBase(facts, issue, added.join(", "));
  },
  onClose(_facts: Facts, _issue: number) {},
  onPrCreate(_facts: Facts, _head: string) {},
  // The chef's answer approves what the latest merge request showed, and nothing else.
  onChef(facts: Facts, issue: number, approves: boolean) {
    const shown = facts.requests.get(issue);
    if (approves && shown !== undefined && shown !== null) facts.approvals.set(issue, new Set([...(facts.approvals.get(issue) ?? []), shown]));
  },
  // A merge happens once per pull request, and an approval is for the very change merged: a risk file changed after the chef's answer, or
  // an answer an agent wrote, never merges.
  onMerge(facts: Facts, pr: FakePr, issue: number, head: string) {
    if (facts.merges.includes(pr.number)) facts.fail("answer-applied-twice", `PR #${pr.number} was merged twice`);
    facts.merges.push(pr.number);
    if (pr.base !== "main") return;
    const change = facts.riskContent(head);
    if (change !== "" && facts.approvals.get(issue)?.has(change) !== true) facts.fail("approval-not-for-this-change", `PR #${pr.number} of #${issue} merged ${head.slice(0, 7)}, whose risk files the chef never approved (approved: ${facts.approvals.get(issue)?.size ?? 0} change(s))`);
  },
  // Each gesture of an agent's answer is made once.
  afterStep(facts: Facts) {
    for (const issue of facts.tickets) {
      const said = facts.kitchen.get(issue) ?? [];
      const passes = facts.launches.filter((one) => one.issue === issue && one.kind === "pass" && one.act !== "merge").length;
      const refused = said.filter((body) => /^(?:Sent back to a cook \(try \d+\/\d+\): |The kitchen: )refused by the pass: /.test(body)).length;
      if (refused > passes) facts.fail("answer-applied-twice", `#${issue} was refused ${refused} times by the pass for ${passes} refusing answers`);
      for (const [text, act] of [["Parked for the chef by its cook", "park"], ["Parked for the supervisor by its cook", "stuck"], ["Already done, according to its cook", "done"]] as const) {
        const posted = said.filter((body) => body.startsWith(text)).length, wrote = countOf(facts, `${issue}:cooked:${act}`);
        if (posted > wrote) facts.fail("answer-applied-twice", `#${issue} has ${posted} comments “${text}” for ${wrote} cooks that gave that answer`);
      }
      const tries = Math.max(0, ...(facts.fake.issues.get(issue)?.labels ?? []).filter((label) => /^try:\d+$/.test(label)).map((label) => Number(label.slice(4))));
      if (tries > TRIES_MAX) facts.fail("tries-over-the-limit", `#${issue} carries try:${tries}`);
    }
  },
  // Once the world is healed and the kitchen quiet, every ticket is merged, closed, parked with a reason, or waits for something it names.
  atEnd(facts: Facts) {
    for (const issue of facts.tickets) {
      const ticket = facts.fake.issues.get(issue);
      if (ticket === undefined) continue;
      const said = facts.kitchen.get(issue) ?? [];
      const labels = ticket.labels.join(", ") || "none";
      if (ticket.closed) {
        const merged = facts.fake.prs.some((pr) => pr.merged && Number(issueOfBranch(pr.head)) === issue);
        if (!merged && !said.some((body) => /^(?:Already done|The kitchen's \w+: Closed|Closed by the kitchen)/.test(body))) facts.fail("closed-without-a-reason", `#${issue} is closed, its pull request is not merged and nothing says why (labels: ${labels})`);
        continue;
      }
      if (facts.epics.has(issue)) {
        // An epic waits for its children, or for the chef; its own pull request is judged like any other ticket's.
        // Its children include those the kitchen opened for it (a red CI, a conflict, a refusal).
        const open = [...facts.fake.issues.values()].filter((one) => !one.closed && new RegExp(`^Epic: #${issue}\\b`, "m").test(one.body));
        const parked = ticket.labels.some((label) => label === "parked" || label.startsWith("parked:"));
        if (open.length === 0 && !(parked && said.length > 0)) facts.fail("ticket-left-hanging", `epic #${issue} is open with labels ${labels}, every child is closed, and it is neither parked with a reason nor waiting for anything`);
        continue;
      }
      if (ticket.labels.some((label) => ["human", "idea", "epic"].includes(label)) || (facts.exempt.has(issue) && !ticket.labels.includes("fire"))) continue;
      if (ticket.labels.some((label) => label === "parked" || label.startsWith("parked:"))) {
        if (said.length === 0) facts.fail("parked-without-a-reason", `#${issue} is parked (${labels}) and the kitchen wrote nothing on it`);
        continue;
      }
      const waitsFor = facts.waits.get(issue);
      if (waitsFor !== undefined && facts.fake.issues.get(waitsFor)?.closed === false) continue;
      // A child of an epic waits for its turn while another epic is open: one epic at a time (the kitchen's log says which).
      const own = [...facts.epics].find(([, children]) => children.includes(issue))?.[0];
      if (own !== undefined && [...facts.epics.keys()].some((epic) => epic !== own && facts.fake.issues.get(epic)?.closed === false)) continue;
      facts.fail("ticket-left-hanging", `#${issue} is open with labels ${labels}, parked for no one, waiting for nothing: ${prOf(facts, issue) === undefined ? "no pull request" : `PR #${prOf(facts, issue)?.number}, CI ${prOf(facts, issue)?.checks}${prOf(facts, issue)?.running ? " running" : ""}${prOf(facts, issue)?.conflicting ? ", conflicting" : ""}`}`);
    }
  },
};
