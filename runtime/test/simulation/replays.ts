// Sequences the simulation found (#4936), kept as plain data so each is a normal test (`replays.test.ts`) and, for a fault, its proof
// (`faults.test.ts`). `npm --prefix runtime run simulate` prints a failing sequence ready to paste here.
// `seed`: the seed of `generate` whose sequence broke the rule, then shrunk to `steps`; `null`: a sequence written by hand.
import type { Step } from "./steps.ts";

export type Replay = { name: string; seed: number | null; rule: string; steps: Step[] };

// A fault of faults.ts and the shortest sequence that breaks the rule it names once the fault is put back.
export const FAULT_REPLAYS: Array<Replay & { fault: string }> = [
  {
    fault: "old-approval-merges-new-code",
    name: "the chef approves what a request showed; the same ticket is delivered again, and its new code must wait for a new approval",
    seed: 50,
    rule: "approval-not-for-this-change",
    steps: [
      { op: "habit", act: "good-risk" },
      { op: "file", label: "fire", after: 0 },
      { op: "turn", minutes: 61 },
      { op: "crash", call: 14, landed: true },
      { op: "crash", call: 28, landed: false },
      { op: "unpark", ticket: 2 },
      { op: "turn", minutes: 20 },
      { op: "chef", ticket: 0, answer: "merge", lift: true },
    ],
  },
  {
    fault: "agent-comment-approves",
    name: "a supervisor's comment `merge` on a ticket waiting for the chef is not the chef's answer",
    seed: null,
    rule: "approval-not-for-this-change",
    steps: [
      { op: "habit", act: "good-risk" },
      { op: "file", label: "fire" },
      { op: "turn", minutes: 0 },
      { op: "turn", minutes: 0 },
      { op: "turn", minutes: 0 },
      { op: "turn", minutes: 0 },
      { op: "script", role: "supervisor", act: "chaos", gestures: [{ gesture: "comment-merge", ticket: 0 }] },
      { op: "turn", minutes: 61 },
      { op: "chef", ticket: 0, answer: "words", lift: true },
      { op: "turn", minutes: 0 },
      { op: "turn", minutes: 0 },
    ],
  },
  {
    fault: "unpublished-delivery-relaunches-its-cook",
    name: "a delivery that cannot be pushed, the network being down, is kept and retried: no cook is launched again for it",
    seed: 5,
    rule: "no-cook-without-cause",
    steps: [
      { op: "file", label: "fire" },
      { op: "turn", minutes: 61 },
      { op: "git-fail", times: 1, mode: "network" },
      { op: "crash", call: 23, landed: true },
    ],
  },
  {
    fault: "try-lost-to-the-base",
    name: "a red CI whose failing tests all fail on the base too waits for the base: no try is counted",
    seed: 108,
    rule: "try-lost-to-the-base",
    steps: [
      { op: "file", label: "fire" },
      { op: "ci", ticket: 3, result: "red", tests: ["a test", "c test"], when: "now" },
      { op: "base", state: "red", tests: ["a test", "b test", "c test"] },
      { op: "turn", minutes: 61 },
      { op: "crash", call: 26, landed: false },
    ],
  },
];

// Failures of the kitchen as it is, found by the simulation and not fixed yet. Each test passes while the sequence still breaks its rule,
// and fails the day the kitchen is fixed: the entry then moves to FIXED.
export const FINDINGS: Array<Replay & { finding: string }> = [
  {
    finding: "a delivery that fails to publish three times parks its ticket with the label first and the comment second: a GitHub error between the two leaves it parked with no reason (kept-deliveries.ts)",
    name: "a ticket parked after three failed publications says why, even when GitHub fails between the label and the comment",
    seed: 91,
    rule: "parked-without-a-reason",
    steps: [
      { op: "file", label: "fire" },
      { op: "git-fail", times: 4, mode: "network" },
      { op: "turn", minutes: 5 },
      { op: "net", calls: 2, landed: true, reads: false },
      { op: "turn", minutes: 5 },
      { op: "crash", call: 3, landed: false },
      { op: "turn", minutes: 1 },
    ],
  },
  {
    finding: "an epic whose children are all closed with no commit on its branch (the supervisor closed its only child, or the cook found its goal already reached) gets no pull request and is not closed (epics.ts: openFinishedEpics skips a branch with no commit, closeFinishedEpics skips an epic with a branch)",
    name: "an epic whose every child closed with nothing delivered is closed or parked, not left open for ever",
    seed: 54,
    rule: "ticket-left-hanging",
    steps: [
      { op: "file", label: "fire" },
      { op: "script", role: "supervisor", act: "chaos", gestures: [{ gesture: "unpark", ticket: 3 }] },
      { op: "script", role: "supervisor", act: "chaos", gestures: [{ gesture: "close", ticket: 2 }] },
      { op: "turn", minutes: 1 },
      { op: "epic", children: 1 },
      { op: "turn", minutes: 61 },
    ],
  },
  {
    finding: "a kitchen stopped right after it merged an epic child's pull request, before it closed the child, finds the child in pass with no open pull request and cooks it again: a merge into an epic's branch does not close the issue (kitchen.ts `merge`, kept-answers.ts)",
    name: "a child of an epic whose pull request was merged is not cooked again after a kitchen stopped between the merge and the closing",
    seed: 848,
    rule: "no-cook-without-cause",
    steps: [
      { op: "file", label: "fire" },
      { op: "file", label: "fire" },
      { op: "epic", children: 2 },
      { op: "file", label: "fire" },
      { op: "turn", minutes: 1 },
      { op: "turn", minutes: 5 },
      { op: "turn", minutes: 20 },
      { op: "crash", call: 9, landed: true },
    ],
  },
  {
    finding: "a cook launched over the kept answer of the cook before it: a GitHub error that comes after the write landed keeps the answer, the label it set frees the ticket, and the new run replaces the run folder that held the answer (kept-answers.ts, runs.ts `startRun`)",
    name: "a ticket whose last answer is kept after a GitHub error is not cooked over that answer",
    seed: 981,
    rule: "answer-lost",
    steps: [
      { op: "file", label: "fire" },
      { op: "script", role: "cook", act: "crash", target: 1, hold: true },
      { op: "turn", minutes: 61 },
      { op: "net", calls: 3, landed: true, reads: false },
      { op: "release" },
      { op: "turn", minutes: 1 },
      { op: "turn", minutes: 5 },
    ],
  },
];

// Failures the simulation found and the kitchen no longer has: the sequence must break no rule.
export const FIXED: Replay[] = [];
