// A cook's or the pass's answer survives a temporary GitHub error (#5154): each GitHub call the kitchen makes while it applies
// an answer (onCookEnd, onPassEnd, sendBack) is stopped in turn, then let through, with and without a restart between the two.
// The end is the one of a kitchen GitHub never stopped: no comment, try, pull request or merge twice, no reason missing.
import assert from "node:assert/strict";
import { existsSync, mkdirSync, readdirSync, utimesSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { gitCli } from "../../src/kitchen/kitchen.ts";
import { openKitchen } from "../support/plain-kitchen.ts";
import { TEMPORARY_LIMIT } from "../../src/host-temporary.ts";
import type { Gh } from "../../src/code-host/github/gh.ts";
import type { Kind } from "../../src/kitchen/runs.ts";
import { fakeGh, origin, sh, turnsUntil } from "../support/fake-kitchen.ts";

// `back`: the answer sends the ticket back to a cook.
type Setup = { labels: string[]; kind: Kind; result: string; pr?: boolean; work?: boolean; left?: boolean; epic?: boolean; back?: boolean };
// Each answer, and the GitHub calls its application makes when GitHub answers them all.
const ANSWERS: Array<[string, Setup, string[]]> = [
  ["a cook that delivered nothing is sent back", { labels: ["fire", "taken"], kind: "cook", back: true, result: "I found nothing to change in this ticket, sorry." }, ["issue comment 1", "issue edit 1"]],
  ["a cook that parks its ticket for the chef", { labels: ["fire", "taken"], kind: "cook", result: "A question.\nPARK: which colour should the button be?" }, ["issue edit 1", "issue comment 1"]],
  ["a cook that parks its ticket for the supervisor", { labels: ["fire", "taken"], kind: "cook", result: "A question.\nSTUCK: should I finish at -113 net lines instead of -150?" }, ["issue edit 1", "issue comment 1"]],
  ["a cook whose ticket depends on another", { labels: ["fire", "taken"], kind: "cook", result: "It needs the other one first.\nDEPENDS: #2" }, ["api repos/o/r/issues/1", "issue edit 1", "issue edit 1"]],
  ["a cook that proves its ticket already done", { labels: ["fire", "taken"], kind: "cook", result: "DONE: the feature is already there, see README" }, ["api repos/o/r/issues/1", "api repos/o/r/issues/1/comments?per_page=100", "issue comment 1", "issue edit 1"]],
  ["a cook's delivery", { labels: ["fire", "taken"], kind: "cook", work: true, result: "Done: the work is committed, and this report is long enough to be one" }, ["pr create", "issue edit 1"]],
  ["the pass's refusal", { labels: ["fire", "in-pass"], kind: "pass", pr: true, back: true, result: "VERDICT: refuse — the tests of the second criterion are missing" }, ["issue comment 1", "issue edit 1"]],
  ["the pass's third refusal parks the ticket", { labels: ["fire", "in-pass", "try:2"], kind: "pass", pr: true, back: true, result: "VERDICT: refuse — the tests of the second criterion are missing" }, ["issue comment 1", "issue edit 1"]],
  ["the pass's approval", { labels: ["fire", "in-pass"], kind: "pass", pr: true, work: true, result: "fine\nVERDICT: merge" }, ["pr merge 100", "issue edit 1"]],
  ["the pass's approval of an epic's child", { labels: ["fire", "in-pass"], kind: "pass", pr: true, work: true, epic: true, result: "fine\nVERDICT: merge" }, ["pr merge 100", "issue close 1", "api repos/o/r/issues/1", "issue comment 1", "issue edit 1"]],
  ["the pass's acceptance of a proof", { labels: ["fire", "in-pass"], kind: "pass", result: "the proof holds\nVERDICT: merge" }, ["issue close 1", "api repos/o/r/issues/1", "issue comment 1", "issue edit 1"]],
];

const ERROR = "gh: HTTP 502: Bad Gateway";
const callOf = (args: string[]) => (args[0] === "api" ? `api ${args.find((one) => one.startsWith("repos/"))}` : args.slice(0, 3).filter((one) => !one.startsWith("-")).join(" "));

// A finished run as its relay leaves it, on ticket #1 (#2 is the ticket it may depend on, #3 the epic of a child).
function answer(setup: Setup) {
  const { root, clone, agent } = origin();
  const fake = fakeGh();
  fake.add("Add a feature", [...setup.labels], setup.epic ? "Epic: #3" : "");
  fake.add("The other one", []);
  if (setup.epic) {
    fake.add("The epic", ["epic"]);
    fake.options.epicBranches = [3];
    sh(clone, "push", "-q", "origin", "origin/main:refs/heads/epic/3");
    sh(clone, "fetch", "-q", "origin");
  }
  const base = setup.epic ? "epic/3" : "main";
  const worktree = join(root, "wt", "1-github");
  if (setup.kind === "cook" || setup.work) sh(clone, "worktree", "add", "-q", "-B", "cook/1-github", worktree, `origin/${base}`);
  if (setup.work) {
    writeFileSync(join(worktree, "feature.txt"), "work");
    sh(worktree, "add", "feature.txt");
    sh(worktree, "-c", "user.email=c@k", "-c", "user.name=cook", "commit", "-qm", "#1 — work");
    if (setup.kind === "pass") sh(worktree, "push", "-q", "origin", "HEAD:refs/heads/cook/1-github");
  }
  if (setup.left) writeFileSync(join(worktree, "left.txt"), "left uncommitted");
  if (setup.pr) fake.prs.push({ number: 100, head: "cook/1-github", checks: "SUCCESS", merged: false, base });
  const dir = join(root, "state", "runs", `${setup.kind}-1`);
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, "meta.json"), JSON.stringify({ kind: setup.kind, issue: 1, pr: setup.pr ? 100 : null, started: 1, worktree: setup.kind === "cook" || setup.work ? worktree : null }));
  writeFileSync(join(dir, "stream.jsonl"), `${JSON.stringify({ type: "result", result: setup.result })}\n`);
  writeFileSync(join(dir, "end.json"), JSON.stringify({ code: 0, signal: null, erreur: null, masques: 0 }));
  // `stop`: the call of the application (counted from 1) GitHub answers with a temporary error in the first turn, with its
  // retry in place; `landed`: GitHub does it before answering so. `refuse`: the calls it refuses every time. `calls`: the
  // application's calls in the first turn, between its two readings of the state.
  const calls: string[] = [], lines: string[] = [];
  const control = { stop: 0, landed: false, places: 0, passPlaces: 0, launches: 0, merges: 0, refuse: (_args: string[], _input?: string) => false };
  let reads = 0, refused = "";
  const answered = async (args: string[], input?: string) => {
    const out = await fake.gh(args, input);
    if (args[0] === "pr" && args[1] === "merge") control.merges += 1;
    return out;
  };
  const gh: Gh = async (args, input) => {
    const key = JSON.stringify([args, input]);
    if (args[1] === "graphql") reads += 1;
    else if (reads === 1 && args[0] !== "label" && key === refused) throw new Error(ERROR);
    else if (reads === 1 && args[0] !== "label" && calls.push(callOf(args)) === control.stop) {
      calls.push("refused");
      refused = key;
      if (control.landed) await answered(args, input);
      throw new Error(ERROR);
    }
    if (control.refuse(args, input)) throw new Error(ERROR);
    return answered(args, input);
  };
  const open = () => openKitchen({
    repo: "o/r", base: "main", clone, worktrees: join(root, "wt"), state: join(root, "state"), gh, git: gitCli(process.env, clone),
    launch: (_kind: Kind, cwd, _write, _calibration, input) => (control.launches += 1, { command: agent, args: [], input, cwd, env: process.env, secrets: {} }),
    places: () => control.places, passPlaces: control.passPlaces, supervisorEveryMs: Number.MAX_SAFE_INTEGER, log: (line) => lines.push(line),
  });
  const runs = () => readdirSync(join(root, "state", "runs")).filter((name) => name === `${setup.kind}-1`);
  const kept = () => (existsSync(join(root, "state", "kept")) ? readdirSync(join(root, "state", "kept")) : []);
  // What GitHub holds once the answer is applied; a closed ticket's labels no longer matter.
  const end = () => ({
    issues: [...fake.issues.values()].map((one) => ({ number: one.number, closed: one.closed, labels: one.closed ? [] : [...one.labels].sort(), body: one.body, comments: one.comments.filter((body) => !body.startsWith("The kitchen could not close this ticket")) })),
    prs: fake.prs.map((pr) => ({ number: pr.number, merged: pr.merged })),
    launches: control.launches,
    merges: control.merges,
  });
  return { clone, fake, calls, lines, control, open, runs, kept, end, ticket: () => fake.issues.get(1) as NonNullable<ReturnType<typeof fake.issues.get>> };
}

const finished = (a: ReturnType<typeof answer>) => a.runs().length === 0 && a.kept().length === 0;
type End = ReturnType<ReturnType<typeof answer>["end"]>;
const baselines = new Map<string, Promise<End>>();
const baseline = (name: string, setup: Setup): Promise<End> => {
  if (!baselines.has(name)) baselines.set(name, (async () => {
    const a = answer(setup);
    const kitchen = a.open();
    await turnsUntil(() => finished(a), kitchen.turn, 10);
    return a.end();
  })());
  return baselines.get(name) as Promise<End>;
};

for (const [name, setup, calls] of ANSWERS) {
  test(`${name}: its application makes these GitHub calls (#5154, 4)`, async () => {
    const a = answer(setup);
    await a.open().turn();
    assert.deepEqual(a.calls, calls, a.lines.join("\n"));
    assert.ok(finished(a) || setup.work === true, a.lines.join("\n"));
  });
  for (const [i, call] of calls.entries()) {
    // A comment or a merge GitHub may do and still answer with an error.
    for (const [restart, landed] of [[false, false], [true, false], ...(/^(issue comment|pr merge)/.test(call) ? [[false, true], [true, true]] : [])]) {
      test(`${name}: GitHub ${landed ? "does" : "refuses"} call ${i + 1} of ${calls.length} (${call})${landed ? " but answers with an error" : ""}, then lets it through${restart ? " after a restart" : ""}: applied once, nothing twice (#5154, 1, 2, 4)`, async () => {
        const a = answer(setup);
        a.control.stop = i + 1;
        a.control.landed = landed === true;
        let kitchen = a.open();
        await kitchen.turn();
        assert.deepEqual(a.calls.slice(0, i + 2), [...calls.slice(0, i + 1), "refused"], a.lines.join("\n"));
        const ticket = a.ticket();
        // The reason of a send-back comes first: no try and no label moves without it.
        if (setup.back && !ticket.comments.some((body) => /^(Sent back to a cook|Parked for the supervisor: refused)/.test(body))) assert.deepEqual(ticket.labels, setup.labels, a.lines.join("\n"));
        assert.ok(!ticket.labels.includes("parked:chef") || /PARK:/.test(setup.result), a.lines.join("\n"));
        if (restart) kitchen = a.open();
        await turnsUntil(() => finished(a), kitchen.turn, 10);
        assert.deepEqual(a.end(), await baseline(name, setup), a.lines.join("\n"));
      });
    }
  }
}

test("an error that lasts parks the ticket for the supervisor with no try, keeps the answer, frees its place; unparked, the answer is applied once (#5154, 3)", async () => {
  const a = answer(ANSWERS[0]?.[1] as Setup);
  a.control.refuse = (args, input) => args[1] === "comment" && input?.startsWith("Sent back") === true;
  a.control.places = 1;
  const other = a.fake.issues.get(2) as NonNullable<ReturnType<typeof a.fake.issues.get>>;
  other.labels.push("fire");
  const kitchen = a.open();
  // Kept, the answer holds its cook's place: the other ticket waits.
  for (let i = 1; i < TEMPORARY_LIMIT; i++) await kitchen.turn();
  const ticket = a.ticket();
  assert.deepEqual([ticket.labels, other.labels, a.runs()], [["fire", "taken"], ["fire"], ["cook-1"]], a.lines.join("\n"));
  await kitchen.turn();
  assert.deepEqual(ticket.labels.filter((label) => label.startsWith("parked") || label.startsWith("try:")), ["parked"], a.lines.join("\n"));
  assert.match(ticket.comments.at(-1) ?? "", new RegExp(`^Parked for the supervisor: The code host answered with a temporary error ${TEMPORARY_LIMIT} times in a row while the kitchen applied its cook's answer\\. The answer is kept: .*HTTP 502`));
  // Parked, it holds no place: the other ticket goes on, its own ticket is neither requeued nor taken.
  assert.deepEqual([a.runs(), other.labels, ticket.labels.includes("taken")], [["cook-1"], ["fire", "taken"], true], a.lines.join("\n"));
  for (let i = 0; i < 2; i++) await kitchen.turn();
  assert.deepEqual([a.runs(), ticket.comments.filter((body) => body.startsWith("Parked for the supervisor")).length], [["cook-1"], 1]);
  // The supervisor unparks it once GitHub answers again: the cook's answer is applied, as try 1.
  a.control.refuse = () => false;
  ticket.labels = ticket.labels.filter((label) => label !== "parked");
  await turnsUntil(() => a.runs().length === 0, kitchen.turn, 10);
  assert.deepEqual(ticket.labels.filter((label) => label.startsWith("parked") || label.startsWith("try:") || label === "taken"), ["try:1"], a.lines.join("\n"));
  assert.equal(ticket.comments.filter((body) => body.startsWith("Sent back to a cook (try 1/3): the cook delivered nothing")).length, 1, ticket.comments.join("\n---\n"));
});

test("a pass's kept answer parked for the supervisor never holds a green, conflict-free in-pass ticket without a pass: a parked label on the ticket, parked:chef included, is not a reason to wait (#6185, regression of #6183)", async () => {
  const a = answer(ANSWERS[8]?.[1] as Setup);
  a.control.refuse = (args, input) => args[0] === "pr" && args[1] === "merge";
  a.control.passPlaces = 1;
  const kitchen = a.open();
  for (let i = 0; i < TEMPORARY_LIMIT; i++) await kitchen.turn();
  const ticket = a.ticket();
  assert.ok(ticket.labels.includes("parked") && ticket.labels.includes("in-pass"), a.lines.join("\n"));
  // Parked by the kitchen alone, GitHub still failing: no new pass, no new parking comment.
  const parked = a.control.launches, comments = ticket.comments.length;
  for (let i = 0; i < 4; i++) await kitchen.turn();
  assert.equal(a.control.launches, parked, a.lines.join("\n"));
  assert.equal(ticket.comments.length, comments, ticket.comments.join("\n---\n"));
  // The supervisor answers with its blocked gesture instead of unparking.
  ticket.labels.push("parked:chef");
  a.control.refuse = () => false;
  const before = a.control.launches;
  for (let i = 0; i < 3; i++) await kitchen.turn();
  assert.ok(a.control.launches > before, `no pass was launched for the green, conflict-free in-pass ticket\n${a.lines.join("\n")}`);
});

test("a pass's answer kept for over 2 hours no longer holds its green, conflict-free in-pass ticket out of the pass: it is dropped and a pass is launched (#6183, regression of #6185)", async () => {
  const a = answer(ANSWERS[8]?.[1] as Setup);
  a.control.refuse = (args) => args[0] === "pr" && args[1] === "merge";
  a.control.passPlaces = 1;
  const kitchen = a.open();
  await kitchen.turn();
  assert.deepEqual([a.runs(), a.control.launches], [["pass-1"], 0], a.lines.join("\n"));
  // Kept for under 2 hours: it holds its ticket, no pass is launched over it.
  // Kept for over 2 hours, GitHub still failing, the ticket not parked: no answer is replayed any more, the pass judges again.
  const old = new Date(Date.now() - 121 * 60_000);
  utimesSync(join(a.clone, "..", "state", "runs", "pass-1", "end.json"), old, old);
  await kitchen.turn();
  assert.ok(a.control.launches > 0, `no pass was launched for the green, conflict-free in-pass ticket\n${a.lines.join("\n")}`);
  assert.ok(a.lines.some((line) => /ended over 2 hours ago/.test(line)), a.lines.join("\n"));
});

// #5300 replayed: a cook's technical question never reaches the chef's TODO; its product or design question still does.
for (const [name, result, labels, comment] of [
  ["#5295: the cook asks for a gh token or a pasted CI log", "I cannot read the log.\nSTUCK: please give me a gh token or paste the failed CI log", ["parked"], /^Parked for the supervisor by its cook: /],
  ["#5282: the cook asks to choose between -113 net lines and two more screens", "STUCK: finish at -113 net lines instead of the -150 required, or redo two more screens?", ["parked"], /^Parked for the supervisor by its cook: /],
  ["a design question: which of two wordings", "PARK: which of these two wordings does the chef want on screen?", ["parked:chef"], /^Parked for the chef by its cook: /],
] as Array<[string, string, string[], RegExp]>) {
  test(`${name} (#5300)`, async () => {
    const a = answer({ labels: ["fire", "taken"], kind: "cook", result });
    await turnsUntil(() => finished(a), a.open().turn, 10);
    const ticket = a.ticket();
    assert.deepEqual([...ticket.labels].filter((one) => one.startsWith("parked")), labels, a.lines.join("\n"));
    assert.ok(ticket.comments.some((body) => comment.test(body)), a.lines.join("\n"));
    assert.ok(!ticket.labels.includes("taken"));
  });
}

// #5713: a cook whose station refuses `git commit` parks its ticket with finished work in its folder; the kitchen commits and delivers it.
test("a cook that parks its ticket but left its work uncommitted is delivered, not parked (#5713)", async () => {
  const a = answer({ labels: ["fire", "taken"], kind: "cook", left: true, result: "Done but git commit is refused.\nSTUCK: please commit my work by hand" });
  await turnsUntil(() => finished(a), a.open().turn, 10);
  const ticket = a.ticket();
  assert.ok(!ticket.labels.some((one) => one.startsWith("parked")), a.lines.join("\n"));
  assert.ok(!ticket.comments.some((body) => body.startsWith("Parked for")), ticket.comments.join("\n---\n"));
  assert.ok(a.calls.some((call) => call.startsWith("pr create")) || ticket.labels.includes("in-pass"), a.lines.join("\n"));
});

test("a PARK: question still reaches the chef when the cook left uncommitted work (#5713)", async () => {
  const a = answer({ labels: ["fire", "taken"], kind: "cook", left: true, result: "Which of the two texts?\nPARK: which text do you prefer?" });
  await turnsUntil(() => finished(a), a.open().turn, 10);
  const ticket = a.ticket();
  assert.ok(ticket.labels.includes("parked:chef"), a.lines.join("\n"));
  assert.ok(ticket.comments.some((body) => body.startsWith("Parked for the chef")), ticket.comments.join("\n---\n"));
});

// #6010: a park for the chef names the branch the chef's files land on, and the files its cook waits for.
test("a PARK: with two FILE: lines parks with the marker, the branch and both paths, and the branch is pushed (#6010)", async () => {
  const a = answer({ labels: ["fire", "taken"], kind: "cook", result: "Which voice?\nPARK: record the intro voice\nFILE: assets/_inbox/voice-intro.ogg — the intro voice\nFILE: assets/_inbox/voice-outro.ogg — the outro voice" });
  await turnsUntil(() => finished(a), a.open().turn, 10);
  const comment = a.ticket().comments.find((body) => body.startsWith("Parked for the chef")) ?? "";
  assert.ok(comment.includes("<!-- brigade:files branch=cook/1-github -->\n- `assets/_inbox/voice-intro.ogg` — the intro voice\n- `assets/_inbox/voice-outro.ogg` — the outro voice"), comment);
  assert.match(sh(a.clone, "ls-remote", "origin", "refs/heads/cook/1-github"), /refs\/heads\/cook\/1-github/);
});

test("a PARK: with no FILE: line still carries the branch marker and no file line (#6010)", async () => {
  const a = answer({ labels: ["fire", "taken"], kind: "cook", result: "PARK: which text do you prefer?" });
  await turnsUntil(() => finished(a), a.open().turn, 10);
  const comment = a.ticket().comments.find((body) => body.startsWith("Parked for the chef")) ?? "";
  assert.ok(comment.endsWith("\n\n<!-- brigade:files branch=cook/1-github -->"), comment);
});

test("a pass that refuses only for the kitchen's missing proof counts no try and sends no cook back, twice per head; a refusal for the code still does (#6169)", async () => {
  const refuse = (reason: string) => ({ labels: ["fire", "in-pass"], kind: "pass" as const, pr: true, work: true, result: `VERDICT: refuse — ${reason}` });
  const missing = answer(refuse("docs/captures/1/review.json is missing: the kitchen's capture proof is absent"));
  await missing.open().turn();
  assert.deepEqual(missing.ticket().labels, ["fire", "in-pass"]);
  assert.deepEqual(missing.ticket().comments, []);
  assert.ok(missing.lines.some((line) => line.includes("refused only for the kitchen's missing proof")), missing.lines.join("\n"));
  const code = answer(refuse("the tests of the second criterion are missing"));
  await code.open().turn();
  assert.ok(code.ticket().labels.some((label) => label.startsWith("try:")) || code.ticket().comments.length > 0);
});
