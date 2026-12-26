// The kitchen's epics: children, splits, repair tickets, ready-to-merge answers, and the already-done cook (split from kitchen.test.ts, #5168).
import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { gitCli } from "../../src/kitchen/kitchen.ts";
import { openKitchen } from "../support/plain-kitchen.ts";
import { fakeGh, origin, sh, turnsUntil, type FakeIssue, type FakePr } from "../support/fake-kitchen.ts";
import type { Gh } from "../../src/code-host/github/gh.ts";
import type { Kind } from "../../src/kitchen/runs.ts";
import { riskKitchen, gate, epicKitchen, SOUND } from "../support/kitchen-scenes.ts";


test("an approved epic PR with release auto and no risk path is merged and the epic closes (#4702)", async () => {
  const { fake, ticket, kitchen, lines } = epicKitchen("auto", [], SOUND);
  await turnsUntil(() => ticket.closed, kitchen.turn);
  assert.equal(fake.prs[0]?.merged, true, lines.join("\n"));
  assert.equal(ticket.closed, true);
  assert.equal(ticket.labels.includes("parked:chef"), false);
  assert.match(fake.prs[0]?.body ?? "", /## What changes for the user\nYou can now do the big thing\./);
});

test("with release chef an approved epic PR waits with parked:chef + approved and is merged on the chef's merge (#4702)", async () => {
  const { fake, ticket, kitchen, lines } = epicKitchen("chef", [], SOUND);
  await turnsUntil(() => ticket.labels.includes("parked:chef"), kitchen.turn);
  assert.ok(ticket.labels.includes("approved"), lines.join("\n"));
  assert.equal(fake.prs[0]?.merged, false);
  ticket.comments.push("<!-- brigade:reponse gesture=resume -->\nmerge");
  ticket.labels = ticket.labels.filter((label) => label !== "parked:chef");
  await turnsUntil(() => ticket.closed, kitchen.turn);
  assert.equal(fake.prs[0]?.merged, true, lines.join("\n"));
  assert.deepEqual(ticket.labels.filter((label) => label === "parked:chef" || label === "approved"), []);
});

test("a risk path in the epic's diff makes it wait for the chef even with release auto (#4702)", async () => {
  const { fake, ticket, kitchen, lines } = epicKitchen("auto", ["feature"], SOUND);
  await turnsUntil(() => ticket.labels.includes("parked:chef"), kitchen.turn);
  assert.ok(ticket.labels.includes("approved"), lines.join("\n"));
  assert.equal(fake.prs[0]?.merged, false);
  assert.equal(ticket.closed, false);
  assert.match(ticket.comments.at(-1) ?? "", /touches a risk zone/);
});

test("a refused epic PR opens one child carrying the reason, the epic stays in-pass, and the user changes join the PR's body (#4702)", async () => {
  const { fake, epic, ticket, kitchen, lines } = epicKitchen("auto", [], "Not there yet.\n## What changes for the user\nHalf of it.\nVERDICT: refuse — the export is missing");
  await turnsUntil(() => fake.issues.size > 1, kitchen.turn);
  await kitchen.turn();
  const children = [...fake.issues.values()].filter((one) => one.number !== epic);
  assert.equal(children.length, 1, lines.join("\n"));
  assert.match(children[0]?.body ?? "", new RegExp(`^Epic: #${epic}\\n\\n.*the export is missing`));
  assert.ok(ticket.labels.includes("in-pass"));
  assert.equal(ticket.closed, false);
  assert.equal(fake.prs[0]?.merged, false);
  assert.match(fake.prs[0]?.body ?? "", /## What changes for the user\nHalf of it\./);
  // The epic records the refusal: it cancels the chef's earlier approvals (#4878).
  assert.ok(ticket.comments.includes(`The kitchen: refused by the pass: the export is missing. Child #${children[0]?.number} is opened for it.`), ticket.comments.join("\n"));
});

test("a red epic PR opens one fix child whose body holds the head and the failed job's name: its cook gets the whole log, having no token to read it (#5693, #6330)", async () => {
  const { fake, epic, kitchen } = epicKitchen("auto", [], "VERDICT: approve");
  Object.assign(fake.prs[0] as FakePr, { checks: "FAILURE", sha: "deca11c7", log: "tests runtime (2/2)\tRun tests\t✖ the closer comes back (3ms)\n" });
  await turnsUntil(() => fake.issues.size > 1, kitchen.turn);
  const children = [...fake.issues.values()].filter((one) => one.number !== epic);
  assert.equal(children.length, 1);
  const body = children[0]?.body ?? "";
  assert.match(body, /^Epic: #\d+\n\n.*the CI is red/);
  assert.match(body, /head [^\n]*:/);
  assert.match(body, /\n\nThe failed jobs \(their cook gets each one's whole log as a file\):\n- tests$/);
});

test("on an epic, a chef's answer that asks for a change opens exactly one child with the chef's exact words, even after a restart (#4878, 3)", async () => {
  const { fake, epic, ticket, kitchen, restart, lines } = epicKitchen("chef", [], SOUND);
  await turnsUntil(() => ticket.labels.includes("parked:chef"), kitchen.turn);
  const words = "Rename the export button to \"Download\", then it can go.\n\nAnd keep the old column order.";
  ticket.comments.push(`<!-- brigade:reponse gesture=resume -->\n${words}`);
  ticket.labels = ticket.labels.filter((label) => label !== "parked:chef");
  // The kitchen stops once the child is open, before the epic's labels; the next one takes over.
  fake.stopAt((args) => args[1] === "edit" && args[2] === String(epic) && args.includes("in-pass"));
  await Promise.race([turnsUntil(() => false, kitchen.turn), fake.stopped]);
  const again = restart();
  for (let i = 0; i < 3; i++) await again.turn();
  const children = [...fake.issues.values()].filter((one) => one.body.startsWith(`Epic: #${epic}\n`));
  assert.deepEqual(children.map((one) => [one.title, one.body]), [[`Epic #${epic}: the chef's answer on PR #50`, `Epic: #${epic}\n\nThe chef answered the merge request of PR #50:\n\n${words}`]], lines.join("\n"));
  assert.ok(ticket.labels.includes("in-pass"), ticket.labels.join(","));
  assert.ok(!ticket.labels.includes("approved"));
  assert.equal(fake.prs[0]?.merged, false);
});

test("with kitchen.json unreadable no pass starts and nothing merges, while a cook still starts; the pass runs once it can be read (#4905)", async () => {
  const { root, clone, agent } = origin();
  const fake = fakeGh();
  const issue = fake.add("Add a feature", ["fire"]);
  const env = { ...process.env, GIT_AUTHOR_NAME: "k", GIT_AUTHOR_EMAIL: "k@k", GIT_COMMITTER_NAME: "k", GIT_COMMITTER_EMAIL: "k@k" };
  const lines: string[] = [];
  let readable = false;
  const kitchen = openKitchen({ repo: "o/r", base: "main", clone, worktrees: join(root, "wt"), state: join(root, "state"), gh: fake.gh, git: gitCli(env, clone), launch: (_kind: Kind, cwd, _write, _calibration, input) => ({ command: agent, args: [], input, cwd, env, secrets: {} }), places: () => 2, settings: () => (readable ? { reviews: [] } : null), supervisorEveryMs: Number.MAX_SAFE_INTEGER, log: (line) => lines.push(line) });
  await turnsUntil(() => lines.includes("#1 delivered"), kitchen.turn);
  for (let i = 0; i < 3; i++) await kitchen.turn();
  assert.deepEqual(lines.filter((line) => !line.startsWith("network ")), ["#1 taken", "#1 delivered", "#1 review skipped: kitchen.json cannot be read"]);
  assert.equal(fake.prs[0]?.merged, false);
  readable = true;
  await turnsUntil(() => fake.issues.get(issue)?.closed === true, kitchen.turn);
  assert.equal(fake.prs[0]?.merged, true, lines.join("\n"));
});

test("a pass that ran when kitchen.json became unreadable does not merge: its ticket stays in-pass and is judged again (#4905)", async () => {
  const { root, clone, agent } = origin();
  const fake = fakeGh();
  const issue = fake.add("Add a feature", ["fire"]);
  const env = { ...process.env, GIT_AUTHOR_NAME: "k", GIT_AUTHOR_EMAIL: "k@k", GIT_COMMITTER_NAME: "k", GIT_COMMITTER_EMAIL: "k@k" };
  const lines: string[] = [];
  let readable = true;
  const kitchen = openKitchen({ repo: "o/r", base: "main", clone, worktrees: join(root, "wt"), state: join(root, "state"), gh: fake.gh, git: gitCli(env, clone), launch: (_kind: Kind, cwd, _write, _calibration, input) => ({ command: agent, args: [], input, cwd, env, secrets: {} }), places: () => 2, settings: () => (readable ? { reviews: [] } : null), supervisorEveryMs: Number.MAX_SAFE_INTEGER, log: (line) => lines.push(line) });
  await turnsUntil(() => lines.includes("#1 in review (PR #100)"), kitchen.turn);
  readable = false;
  await turnsUntil(() => lines.some((line) => line.includes("not merged")), kitchen.turn);
  for (let i = 0; i < 3; i++) await kitchen.turn();
  const ticket = fake.issues.get(issue) as FakeIssue;
  assert.equal(fake.prs[0]?.merged, false);
  assert.ok(ticket.labels.includes("in-pass"), ticket.labels.join(","));
  assert.equal(lines.filter((line) => line.endsWith("in review (PR #100)")).length, 1);
  readable = true;
  await turnsUntil(() => ticket.closed, kitchen.turn);
  assert.equal(fake.prs[0]?.merged, true, lines.join("\n"));
  assert.equal(lines.filter((line) => line.endsWith("in review (PR #100)")).length, 2);
});

test("an approved ticket stays as it is while kitchen.json is unreadable, and is merged once it can be read (#4905)", async () => {
  const { fake, ticket, kitchen, lines } = await riskKitchen();
  gate.unreadable = true;
  for (let i = 0; i < 4; i++) await kitchen.turn();
  assert.equal(fake.prs[0]?.merged, false, lines.join("\n"));
  assert.deepEqual(lines, ["#1 take skipped: kitchen.json cannot be read"]);
  assert.ok(ticket.labels.includes("approved"));
  gate.unreadable = false;
  await turnsUntil(() => ticket.closed, kitchen.turn);
  assert.equal(fake.prs[0]?.merged, true, lines.join("\n"));
});

// An epic whose branch holds its own work and has one child open (so its PR is not opened): `result` plays the CI of a head commit (#4923).
function redEpic(places = 0) {
  const { root, clone, agent, seed } = origin();
  const fake = fakeGh();
  fake.options.origin = join(root, "origin.git");
  const epic = fake.add("Big thing", ["epic", "prio:2"]);
  fake.add("Some work", ["fire"], `Epic: #${epic}`);
  sh(seed, "checkout", "-q", "-b", `epic/${epic}`);
  writeFileSync(join(seed, "epic-feature.txt"), "epic work");
  sh(seed, "add", "epic-feature.txt");
  sh(seed, "-c", "user.email=s@s", "-c", "user.name=s", "commit", "-qm", "epic work");
  sh(seed, "push", "-q", "origin", `HEAD:refs/heads/epic/${epic}`);
  fake.options.epicBranches.push(epic);
  const result = (branch: string, conclusion: string) => fake.options.results.set(branch, { sha: sh(join(root, "origin.git"), "rev-parse", `refs/heads/${branch}`).trim(), conclusion });
  const env = { ...process.env, GIT_AUTHOR_NAME: "k", GIT_AUTHOR_EMAIL: "k@k", GIT_COMMITTER_NAME: "k", GIT_COMMITTER_EMAIL: "k@k" };
  const lines: string[] = [];
  const restart = () => openKitchen({ repo: "o/r", base: "main", clone, worktrees: join(root, "wt"), state: join(root, "state"), gh: fake.gh, git: gitCli(env, clone), launch: (_kind: Kind, cwd, _write, _calibration, input) => ({ command: agent, args: [], input, cwd, env, secrets: {} }), places: () => places, supervisorEveryMs: Number.MAX_SAFE_INTEGER, log: (line) => lines.push(line) });
  const repairs = () => [...fake.issues.values()].filter((one) => one.title.includes("repair the red branch"));
  return { fake, epic, seed, root, result, kitchen: restart(), restart, lines, repairs, main: () => sh(join(root, "origin.git"), "rev-parse", "refs/heads/main").trim() };
}

test("a red epic branch on a green main opens one repair ticket at prio:0, a child of the epic, naming the failing tests (#4923, 1)", async () => {
  const { fake, epic, result, kitchen, repairs, lines } = redEpic();
  result("main", "success");
  result("epic/" + epic, "failure");
  await kitchen.turn();
  assert.equal(repairs().length, 1, lines.join("\n"));
  const [ticket] = repairs() as [FakeIssue];
  assert.equal(ticket.title, `Epic #${epic}: repair the red branch epic/${epic}`);
  assert.deepEqual(ticket.labels, ["fire", "prio:0"]);
  assert.match(ticket.body, new RegExp(`^Epic: #${epic}\\n`));
  assert.match(ticket.body, /not ok 1 - the epic's own test/);
  // The last lines of the failing step, none chosen for what it says (#6330): the duration guard's, the slow test and the limit (#5088).
  assert.match(ticket.body, /✖ garde de durée \(#2129\)[^\n]*\n[^\n]*le test « slow » dure 3010 ms, la limite est 2000 ms/);
  assert.ok(fake.issues.get(epic)?.comments.some((one) => one.includes(`Child #${ticket.number} is opened`)));
});

test("the cook of a repair ticket works on a branch that starts from epic/<n>, which its folder holds by name (#6361)", async () => {
  const { fake, epic, result, kitchen, repairs, root, seed, lines } = redEpic(2);
  (fake.issues.get(epic + 1) as FakeIssue).closed = true; // the epic's own child is done: only the repair is left to take
  result("main", "success");
  result("epic/" + epic, "failure");
  await turnsUntil(() => lines.some((line) => line.endsWith(" taken")), kitchen.turn);
  const folder = join(root, "wt", String(repairs()[0]?.number), "");
  assert.equal(sh(folder, "rev-parse", `origin/epic/${epic}`), sh(seed, "rev-parse", `epic/${epic}`));
  assert.equal(sh(folder, "rev-parse", `epic/${epic}`), sh(seed, "rev-parse", `epic/${epic}`));
  assert.equal(readFileSync(join(folder, "epic-feature.txt"), "utf8"), "epic work");
});

test("a second red result opens no second ticket while the first is open; a new red one opens another once it is closed (#4923, 2)", async () => {
  const { epic, result, kitchen, repairs, fake } = redEpic();
  result("main", "success");
  result("epic/" + epic, "failure");
  await kitchen.turn();
  await kitchen.turn();
  await kitchen.turn();
  assert.equal(repairs().length, 1);
  (repairs()[0] as FakeIssue).closed = true;
  await kitchen.turn();
  assert.equal(repairs().length, 2, "the first one is closed: the branch is still red");
  assert.equal(fake.issues.size, 4);
});

test("a restarted kitchen opens no second repair ticket (#4923, 2)", async () => {
  const { epic, result, kitchen, restart, repairs } = redEpic();
  result("main", "success");
  result("epic/" + epic, "failure");
  await kitchen.turn();
  await restart().turn();
  await restart().turn();
  assert.equal(repairs().length, 1);
});

test("a green or unfinished epic branch opens nothing; a red one waits while main is red (#4923, 1, 3)", async () => {
  const { epic, result, kitchen, repairs, fake } = redEpic();
  await kitchen.turn();
  result("epic/" + epic, "success");
  result("main", "success");
  await kitchen.turn();
  result("epic/" + epic, "failure");
  result("main", "failure");
  await kitchen.turn();
  assert.equal(repairs().length, 0);
  assert.equal(fake.issues.size, 2, "main's own repair stays the supervisor's");
});

test("a branch still red after its repair is merged, on a test main does not fail, gets a new repair while main is red or still running (#5879, 1)", async () => {
  for (const baseResult of ["red", "waiting"] as const) {
    const { fake, epic, root, seed, kitchen, repairs, lines } = redEpic();
    const bare = join(root, "origin.git");
    const sha = (branch: string) => sh(bare, "rev-parse", `refs/heads/${branch}`).trim();
    // Main: its tip has no result yet (`waiting`) or fails another test; the branch fails the test of its own.
    fake.options.results.set(`main@${sha("main")}`, { sha: sha("main"), conclusion: "failure", test: "the base's test" });
    if (baseResult === "waiting") { // a newer commit of main, its CI not finished
      sh(seed, "checkout", "-q", "main"); writeFileSync(join(seed, "newer.txt"), "newer"); sh(seed, "add", "newer.txt");
      sh(seed, "-c", "user.email=s@s", "-c", "user.name=s", "commit", "-qm", "newer"); sh(seed, "push", "-q", "origin", "HEAD:main");
    }
    fake.options.results.set(`epic/${epic}`, { sha: sha(`epic/${epic}`), conclusion: "failure", test: "import closure" });
    await kitchen.turn();
    assert.equal(repairs().length, 1, `${baseResult}: ${lines.join("\n")}`);
    assert.match((repairs()[0] as FakeIssue).body, /✖ import closure/);
    (repairs()[0] as FakeIssue).closed = true;
    await kitchen.turn();
    assert.equal(repairs().length, 2, "the repair is merged and closed, the branch is still red");
    assert.ok(fake.issues.get(epic)?.comments.length, "the epic is told");
  }
});

test("a red branch whose failing tests all fail on main too gets no repair while main is red (#5879, 1)", async () => {
  const { fake, epic, root, kitchen, repairs } = redEpic();
  const sha = (branch: string) => sh(join(root, "origin.git"), "rev-parse", `refs/heads/${branch}`).trim();
  fake.options.results.set("main", { sha: sha("main"), conclusion: "failure", test: "the same test" });
  fake.options.results.set(`epic/${epic}`, { sha: sha(`epic/${epic}`), conclusion: "failure", test: "the same test" });
  await kitchen.turn();
  assert.equal(repairs().length, 0);
});

test("a fix merged on main reaches the red epic branch once main is green, and opens no repair ticket (#4923, 4)", async () => {
  const { fake, epic, seed, root, result, kitchen, repairs, main, lines } = redEpic();
  // The epic was cut from a red main; the fix lands on main afterwards.
  result("main", "failure");
  result("epic/" + epic, "failure");
  await kitchen.turn();
  assert.equal(repairs().length, 0);
  sh(seed, "checkout", "-q", "main");
  writeFileSync(join(seed, "fix.txt"), "the fix");
  sh(seed, "add", "fix.txt");
  sh(seed, "-c", "user.email=s@s", "-c", "user.name=s", "commit", "-qm", "the fix");
  sh(seed, "push", "-q", "origin", "HEAD:main");
  result("main", "success");
  await kitchen.turn();
  const bare = join(root, "origin.git");
  assert.equal(sh(bare, "merge-base", "--is-ancestor", main(), `refs/heads/epic/${epic}`), "", lines.join("\n"));
  assert.equal(repairs().length, 0);
  assert.ok(sh(bare, "ls-tree", "--name-only", `refs/heads/epic/${epic}`).includes("fix.txt"));
  await kitchen.turn();
  assert.equal(repairs().length, 0, "the new head has no result yet");
  assert.equal(fake.issues.size, 2);
});

// A manager that splits one ticket in two (#4967); any other agent is the fake one.
function splitter(root: string, agent: string, ticket: number, before: object[] = []) {
  const answer = `Two parts.\n\n\`\`\`json\n${JSON.stringify({ actions: [...before, { split: ticket, tickets: [{ title: "Part one", body: "First half." }, { title: "Part two", body: "Second half." }] }] })}\n\`\`\``;
  const script = join(root, "splitter.sh");
  writeFileSync(script, `#!/bin/sh\ninput=$(cat)\ncase "$input" in\n  *"Tu es le **manager**"*) cat <<'EOF_ANSWER'\n${JSON.stringify({ type: "result", result: answer })}\nEOF_ANSWER\n  ;;\n  *) printf '%s' "$input" | "${agent}" ;;\nesac\n`, { mode: 0o755 });
  return script;
}

// Epic #1 (its branch pushed) has a child #2 the manager splits; #3 waits for #2 in its body, #4 by a GitHub link (#4967).
// `events` says, in order, which tickets were taken and closed.
function childSplit() {
  const { root, clone, agent, seed } = origin();
  const fake = fakeGh();
  fake.options.origin = join(root, "origin.git");
  const epic = fake.add("Big thing", ["epic", "prio:1"]);
  sh(seed, "push", "-q", "origin", `HEAD:refs/heads/epic/${epic}`);
  fake.options.epicBranches.push(epic);
  const child = fake.add("Too big a child", ["prio:2"], `All of it.\n\nEpic: #${epic}`);
  (fake.issues.get(epic) as FakeIssue).comments.push(`The kitchen's manager: split into #${child}.`);
  const byBody = fake.add("Waits in its body", ["fire"], `Depends on #${child}`);
  const byLink = fake.add("Waits by a link", ["fire"]);
  (fake.issues.get(byLink) as FakeIssue).blockedBy = [child];
  const events: string[] = [];
  const gh: Gh = async (args, input) => {
    const out = await fake.gh(args, input);
    if (args[0] === "issue" && args[1] === "edit" && args.includes("--add-label") && args[args.indexOf("--add-label") + 1]?.split(",").includes("taken")) events.push(`taken #${args[2]}`);
    if (args[0] === "issue" && args[1] === "close") events.push(`closed #${args[2]}`);
    return out;
  };
  const manager = splitter(root, agent, child);
  const env = { ...process.env, GIT_AUTHOR_NAME: "k", GIT_AUTHOR_EMAIL: "k@k", GIT_COMMITTER_NAME: "k", GIT_COMMITTER_EMAIL: "k@k" };
  const lines: string[] = [];
  const restart = () => openKitchen({ repo: "o/r", base: "main", clone, worktrees: join(root, "wt"), state: join(root, "state"), gh, git: gitCli(env, clone), launch: (_kind: Kind, cwd, _write, _calibration, input) => ({ command: manager, args: [], input, cwd, env, secrets: {} }), places: () => 2, supervisorEveryMs: Number.MAX_SAFE_INTEGER, log: (line) => lines.push(line) });
  const replacements = () => [...fake.issues.values()].filter((one) => new RegExp(`^Split from #${child}\\.$`, "m").test(one.body));
  // Nothing that waited for the split ticket is taken before every replacement is closed.
  const startedEarly = () => [byBody, byLink].filter((n) => events.includes(`taken #${n}`) && replacements().some((r) => !events.slice(0, events.indexOf(`taken #${n}`)).includes(`closed #${r.number}`)));
  return { fake, root, epic, child, byBody, byLink, events, lines, kitchen: restart(), restart, replacements, startedEarly, bare: join(root, "origin.git") };
}

test("a split child's tickets are children of its epic, cooked and merged on epic/<epic>; it never becomes an epic and gets no branch (#4967, 1)", async () => {
  const { fake, epic, child, kitchen, replacements, startedEarly, lines, bare } = childSplit();
  await turnsUntil(() => replacements().length === 2 && replacements().every((one) => one.closed), kitchen.turn, 20);
  const [one, two] = replacements() as [FakeIssue, FakeIssue];
  assert.deepEqual([one.title, two.title], ["Part one", "Part two"], lines.join("\n"));
  for (const ticket of [one, two]) {
    assert.match(ticket.body, new RegExp(`\\n\\nEpic: #${epic}\\nSplit from #${child}\\.$`));
    assert.deepEqual(ticket.labels.filter((label) => label !== "fire"), ["prio:2"]);
    assert.ok(ticket.closed, lines.join("\n"));
    assert.equal(ticket.comments.at(-1), `Merged into epic/${epic}: ships with #${epic}.`);
    const pr = fake.prs.find((p) => p.head === `cook/${ticket.number}`);
    assert.deepEqual([pr?.base, pr?.merged], [`epic/${epic}`, true]);
  }
  const split = fake.issues.get(child) as FakeIssue;
  assert.ok(!split.labels.includes("epic"));
  assert.deepEqual(fake.branches, []);
  assert.equal(sh(bare, "for-each-ref", "--format=%(refname)", "refs/heads/epic/").trim(), `refs/heads/epic/${epic}`);
  assert.deepEqual(startedEarly(), []);
});

test("a split child closes as not planned with a comment naming its replacements, and what waited for it waits for all of them, in its body and its links (#4967, 2, 3)", async () => {
  const { fake, child, byBody, byLink, kitchen, replacements, lines } = childSplit();
  await turnsUntil(() => fake.issues.get(child)?.closed === true, kitchen.turn, 20);
  const [one, two] = replacements().map((r) => r.number) as [number, number];
  const split = fake.issues.get(child) as FakeIssue;
  assert.equal(split.reason, "not planned", lines.join("\n"));
  assert.deepEqual(split.comments, [`The kitchen's manager: split into #${one}, #${two}, children of #1: they replace this ticket, which closes.`, `The kitchen's manager: Closed: replaced by #${one}, #${two}.`]);
  assert.equal(fake.issues.get(byBody)?.body, `Depends on #${child}\n\nDepends on #${one}, #${two}: they replace #${child}.\n`);
  assert.deepEqual(fake.issues.get(byLink)?.blockedBy, [child, one, two]);
  assert.equal(fake.issues.get(byLink)?.body, "");
});

// The split's writes on GitHub, in order: two tickets opened, #3's body, #4's two links, the comment, the closing, its comment.
const SPLIT_WRITES = ["issue create", "issue create", "issue edit 3", "POST repos/o/r/issues/4/dependencies/blocked_by", "POST repos/o/r/issues/4/dependencies/blocked_by", "issue comment 2", "issue close 2", "issue comment 2"];
// The kitchen's own held-ticket notice (#5927) is not one of the split's writes.
const writeOf = (args: string[], input = "") => ([...args, input].some((arg) => arg.includes("kitchen-held")) ? null : args[0] === "issue" && ["create", "edit", "comment", "close"].includes(args[1] ?? "") ? args.slice(0, args[1] === "create" ? 2 : 3).join(" ") : args.includes("POST") ? `POST ${args[3]}` : null);
for (let stop = 1; stop <= SPLIT_WRITES.length; stop++) {
  test(`a kitchen stopped before the split's write ${stop} of ${SPLIT_WRITES.length} (${SPLIT_WRITES[stop - 1]}) finishes it once restarted: no ticket twice, nothing started early (#4967, 2, 6)`, async () => {
    const { fake, child, byBody, byLink, kitchen, restart, replacements, startedEarly, lines } = childSplit();
    const seen: string[] = [];
    fake.stopAt((args, input) => writeOf(args, input) !== null && seen.push(writeOf(args, input) as string) === stop);
    await Promise.race([turnsUntil(() => false, kitchen.turn, 20), fake.stopped]);
    assert.deepEqual(seen, SPLIT_WRITES.slice(0, stop), lines.join("\n"));
    const again = restart();
    await turnsUntil(() => fake.issues.get(child)?.closed === true, again.turn, 20);
    await again.turn();
    const [one, two] = replacements().map((r) => r.number) as [number, number];
    assert.deepEqual(replacements().map((r) => r.title), ["Part one", "Part two"], lines.join("\n"));
    const split = fake.issues.get(child) as FakeIssue;
    assert.deepEqual([split.closed, split.reason], [true, "not planned"]);
    assert.deepEqual(split.comments.filter((body) => body.includes("they replace this ticket")), [`The kitchen's manager: split into #${one}, #${two}, children of #1: they replace this ticket, which closes.`]);
    // The closing's own comment is the one write a stop just before it loses: the comment above already names the replacements.
    assert.equal(split.comments.filter((body) => body.includes("Closed: replaced by")).length, stop === SPLIT_WRITES.length ? 0 : 1);
    assert.equal(fake.issues.get(byBody)?.body.split(`Depends on #${one}, #${two}`).length, 2);
    assert.deepEqual(fake.issues.get(byLink)?.blockedBy, [child, one, two]);
    assert.deepEqual(fake.branches, []);
    assert.deepEqual(startedEarly(), []);
  });
}

test("a lone ticket, and an epic with no parent, split as before: a branch epic/<n> from main, children of the ticket, which becomes an epic and stays open (#4967, 4)", async () => {
  for (const labels of [[], ["epic"]]) {
    const { root, clone, agent } = origin();
    const fake = fakeGh();
    fake.options.origin = join(root, "origin.git");
    const ticket = fake.add("Big work", [...labels, "prio:3"], "All of it.");
    const manager = splitter(root, agent, ticket);
    const lines: string[] = [];
    // One place for the manager to be called; none once the split is done, so no child is cooked.
    const kitchen = openKitchen({ repo: "o/r", base: "main", clone, worktrees: join(root, "wt"), state: join(root, "state"), gh: fake.gh, git: gitCli(process.env, clone), launch: (_kind: Kind, cwd, _write, _calibration, input) => ({ command: manager, args: [], input, cwd, env: process.env, secrets: {} }), places: () => (fake.issues.size > 1 ? 0 : 1), supervisorEveryMs: Number.MAX_SAFE_INTEGER, log: (line) => lines.push(line) });
    await turnsUntil(() => fake.issues.size === 3, kitchen.turn, 20);
    const split = fake.issues.get(ticket) as FakeIssue;
    const children = [...fake.issues.values()].filter((one) => one.number !== ticket);
    assert.deepEqual(children.map((one) => [one.title, one.body, one.labels]), [["Part one", `First half.\n\nEpic: #${ticket}\nSplit from #${ticket}.`, ["fire", "prio:3"]], ["Part two", `Second half.\n\nEpic: #${ticket}\nSplit from #${ticket}.`, ["fire", "prio:3"]]], lines.join("\n"));
    assert.deepEqual(fake.branches, [`refs/heads/epic/${ticket}`]);
    assert.equal(sh(join(root, "origin.git"), "rev-parse", `refs/heads/epic/${ticket}`), sh(join(root, "origin.git"), "rev-parse", "refs/heads/main"));
    assert.deepEqual([split.closed, split.labels.includes("epic"), split.comments], [false, true, [`The kitchen's manager: split into #${children[0]?.number}, #${children[1]?.number}.`]]);
  }
});

// A lone ticket's split (#5136): a manager that splits it in two, a kitchen whose GitHub stops or fails around each write, and a restart.
function loneSplit(wrap: (gh: Gh) => Gh = (gh) => gh, before: object[] = [], extra = 0) {
  const { root, clone, agent } = origin();
  const fake = fakeGh();
  fake.options.origin = join(root, "origin.git");
  const ticket = fake.add("Big work", ["prio:3"], "All of it.");
  const manager = splitter(root, agent, ticket, before);
  const lines: string[] = [];
  const restart = () => openKitchen({ repo: "o/r", base: "main", clone, worktrees: join(root, "wt"), state: join(root, "state"), gh: wrap(fake.gh), git: gitCli(process.env, clone), launch: (_kind: Kind, cwd, _write, _calibration, input) => ({ command: manager, args: [], input, cwd, env: process.env, secrets: {} }), places: () => (fake.issues.size > 1 + extra ? 0 : 1), supervisorEveryMs: Number.MAX_SAFE_INTEGER, log: (line) => lines.push(line) });
  const children = () => [...fake.issues.values()].filter((one) => one.number !== ticket);
  const done = () => (fake.issues.get(ticket) as FakeIssue).comments.length > 0;
  return { fake, ticket, lines, kitchen: restart(), restart, children, done };
}
const LONE_WRITES = ["POST repos/o/r/git/refs", "issue create", "issue create", "issue edit 1", "issue comment 1"];
for (let stop = 1; stop <= LONE_WRITES.length; stop++) {
  test(`a kitchen stopped before a lone split's write ${stop} of ${LONE_WRITES.length} (${LONE_WRITES[stop - 1]}) finishes it once restarted, without asking the manager again and without a child twice (#5136, 1, 2, 3, 4)`, async () => {
    const { fake, ticket, kitchen, restart, children, done, lines } = loneSplit();
    const seen: string[] = [];
    fake.stopAt((args, input) => writeOf(args, input) !== null && seen.push(writeOf(args, input) as string) === stop);
    await Promise.race([turnsUntil(() => false, kitchen.turn, 20), fake.stopped]);
    assert.deepEqual(seen, LONE_WRITES.slice(0, stop), lines.join("\n"));
    // Until every child exists, the parent has neither its label nor its comment.
    const parent = fake.issues.get(ticket) as FakeIssue;
    if (stop <= 3) assert.deepEqual([parent.labels.includes("epic"), parent.comments], [false, []]);
    const again = restart();
    await turnsUntil(done, again.turn, 20);
    await again.turn();
    assert.deepEqual(children().map((one) => one.title), ["Part one", "Part two"], lines.join("\n"));
    assert.deepEqual([parent.labels.includes("epic"), parent.comments], [true, [`The kitchen's manager: split into #${children()[0]?.number}, #${children()[1]?.number}.`]]);
    assert.equal(lines.filter((line) => line.startsWith("manager called")).length, 1);
  });
}

test("a child created on GitHub whose creation answered with an error is found again, not created twice; the parent waits for all its children (#5136, 2, 3, 4)", async () => {
  let armed = true;
  const failing = (gh: Gh): Gh => async (args, input) => {
    const out = await gh(args, input);
    if (armed && args[0] === "issue" && args[1] === "create" && input?.includes("First half.")) { armed = false; throw new Error("gh: HTTP 502"); }
    return out;
  };
  const { fake, ticket, kitchen, children, done, lines } = loneSplit(failing);
  await kitchen.turn(); await kitchen.turn();
  await turnsUntil(() => !armed, kitchen.turn, 20);
  assert.equal(children().length, 1);
  assert.deepEqual([(fake.issues.get(ticket) as FakeIssue).labels.includes("epic"), (fake.issues.get(ticket) as FakeIssue).comments], [false, []]);
  await turnsUntil(done, kitchen.turn, 20);
  assert.deepEqual(children().map((one) => one.title), ["Part one", "Part two"], lines.join("\n"));
  assert.equal(lines.filter((line) => line.startsWith("manager called")).length, 1);
});

test("a split that keeps failing replays only itself, then parks its ticket and forgets the run; the gestures before it are done once (#5136, 1, 3)", async () => {
  const failing = (gh: Gh): Gh => async (args, input) => {
    if (args[0] === "issue" && args[1] === "create" && input?.includes("First half.")) throw new Error("gh: HTTP 502");
    return gh(args, input);
  };
  const before = [{ open: { title: "Side ticket", body: "Aside." } }, { comment: 1, body: "Noted." }];
  const { fake, ticket, kitchen, lines } = loneSplit(failing, before);
  await turnsUntil(() => (fake.issues.get(ticket) as FakeIssue).labels.includes("parked"), kitchen.turn, 40);
  const side = [...fake.issues.values()].filter((one) => one.title === "Side ticket");
  assert.equal(side.length, 1, lines.join("\n"));
  const parent = fake.issues.get(ticket) as FakeIssue;
  assert.equal(parent.comments.filter((one) => one.includes("Noted.")).length, 1);
  assert.equal(parent.labels.includes("epic"), false);
  assert.equal(parent.labels.includes("parked"), true, lines.join("\n"));
  assert.equal(parent.comments.filter((one) => one.includes("split stopped")).length, 1);
  assert.equal(lines.filter((line) => line.startsWith("manager called")).length, 1);
  assert.equal(lines.filter((line) => line.includes("split stopped") || line.includes("could not be applied")).length >= 4, true);
});

test("a temporary error on a gesture before a split that stops is kept through the replay, retried later, and never parks its ticket for the chef (#5136, 1, 3)", async () => {
  let armed = true, stops = true;
  const failing = (gh: Gh): Gh => async (args, input) => {
    if (armed && args[0] === "issue" && args[1] === "comment" && args[2] === "2") { armed = false; throw new Error("gh: HTTP 502"); }
    if (stops && args[0] === "issue" && args[1] === "create" && input?.includes("First half.")) { stops = false; throw new Error("gh: HTTP 502"); }
    return gh(args, input);
  };
  const { fake, ticket, kitchen, children, done, lines } = loneSplit(failing, [{ comment: 2, body: "Noted." }], 1);
  const other = fake.add("Other work", ["prio:3"], "Elsewhere.");
  assert.equal(other, 2);
  await turnsUntil(done, kitchen.turn, 40);
  assert.deepEqual(children().filter((one) => one.number !== other).map((one) => one.title), ["Part one", "Part two"], lines.join("\n"));
  assert.equal(lines.some((line) => line.includes("#2 the code host answered with a temporary error, retried later")), true, lines.join("\n"));
  assert.equal((fake.issues.get(other) as FakeIssue).labels.includes("parked:chef"), false, lines.join("\n"));
  assert.equal(lines.filter((line) => line.startsWith("manager called")).length, 1);
  assert.equal((fake.issues.get(ticket) as FakeIssue).labels.includes("epic"), true);
});

test("a nested epic split before #4967 keeps its branch: its child is merged on it, and its own pull request goes to main as before (#4967, 5)", async () => {
  const { root, clone, agent, seed } = origin();
  const fake = fakeGh();
  const bare = join(root, "origin.git");
  fake.options.origin = bare;
  const top = fake.add("Top epic", ["epic"]);
  const nested = fake.add("Nested epic", ["epic"], `Epic: #${top}`);
  (fake.issues.get(top) as FakeIssue).comments.push(`The kitchen's manager: split into #${nested}.`);
  (fake.issues.get(nested) as FakeIssue).comments.push("The kitchen's manager: split into #3.");
  const child = fake.add("Child of the nested epic", ["fire"], `Epic: #${nested}`);
  sh(seed, "push", "-q", "origin", `HEAD:refs/heads/epic/${top}`);
  writeFileSync(join(seed, "nested.txt"), "nested work");
  sh(seed, "add", "nested.txt");
  sh(seed, "-c", "user.email=s@s", "-c", "user.name=s", "commit", "-qm", "nested work");
  sh(seed, "push", "-q", "origin", `HEAD:refs/heads/epic/${nested}`);
  fake.options.epicBranches.push(top, nested);
  const heads = () => [top, nested].map((n) => sh(bare, "rev-parse", `refs/heads/epic/${n}`).trim());
  const [topHead] = heads();
  const env = { ...process.env, GIT_AUTHOR_NAME: "k", GIT_AUTHOR_EMAIL: "k@k", GIT_COMMITTER_NAME: "k", GIT_COMMITTER_EMAIL: "k@k" };
  const lines: string[] = [];
  const kitchen = openKitchen({ repo: "o/r", base: "main", clone, worktrees: join(root, "wt"), state: join(root, "state"), gh: fake.gh, git: gitCli(env, clone), launch: (_kind: Kind, cwd, _write, _calibration, input) => ({ command: agent, args: [], input, cwd, env, secrets: {} }), places: () => 2, supervisorEveryMs: Number.MAX_SAFE_INTEGER, log: (line) => lines.push(line) });
  await turnsUntil(() => fake.prs.some((pr) => pr.head === `epic/${nested}`), kitchen.turn, 20);
  assert.deepEqual(fake.prs.map((pr) => [pr.head, pr.base, pr.merged]), [[`cook/${child}`, `epic/${nested}`, true], [`epic/${nested}`, "main", false]], lines.join("\n"));
  assert.match(fake.prs[1]?.body ?? "", new RegExp(`## Children\n\n- #${child} — Child of the nested epic$`));
  assert.equal(heads()[0], topHead, "the parent epic's branch does not move");
  assert.ok(sh(bare, "ls-tree", "--name-only", `refs/heads/epic/${nested}`).includes("nested.txt"));
  assert.deepEqual([fake.issues.size, fake.branches, lines.some((line) => line.startsWith("manager called"))], [3, [], false]);
});

test("the kitchen stays under 1,000 lines", () => {
  const dir = join(import.meta.dirname, "../../src/kitchen");
  const lines = readdirSync(dir).reduce((sum, file) => sum + readFileSync(join(dir, file), "utf8").split("\n").length - 1, 0);
  assert.ok(lines < 1000, `${lines} lines`);
});

test("the worktree of a ticket closed without a merge is removed, the one of an open ticket stays (#4658)", async () => {
  const { root, clone, agent } = origin();
  const fake = fakeGh();
  const closed = fake.add("Closed by hand", []);
  const open = fake.add("Still open", ["parked"]);
  (fake.issues.get(closed) as FakeIssue).closed = true;
  const worktrees = join(root, "wt");
  for (const n of [closed, open]) sh(clone, "worktree", "add", "-q", "-b", `cook/${n}`, join(worktrees, `${n}`), "origin/main");
  const env = { ...process.env };
  const lines: string[] = [];
  const kitchen = openKitchen({
    repo: "o/r", base: "main", clone, worktrees, state: join(root, "state"), gh: fake.gh, git: gitCli(env, clone),
    launch: (_kind: Kind, cwd, _write, _calibration, input) => ({ command: agent, args: [], input, cwd, env, secrets: {} }),
    places: () => 0, supervisorEveryMs: Number.MAX_SAFE_INTEGER, log: (line) => lines.push(line),
  });
  await kitchen.turn();
  assert.equal(existsSync(join(worktrees, `${closed}`)), false, lines.join("\n"));
  assert.equal(existsSync(join(worktrees, `${open}`)), true);
  assert.equal(sh(clone, "worktree", "list", "--porcelain").split("\n").some((line) => line.endsWith(`/wt/${closed}`)), false);
});

// A cook that proves its ticket is already done commits nothing and ends on `DONE:`; the pass answers `verdict`.
async function alreadyDone(verdict: string, tries: string[] = []) {
  const { root, clone } = origin();
  const agent = join(root, "done.sh");
  writeFileSync(agent, `#!/bin/sh\ninput=$(cat)\ncase "$input" in\n  *"Tu es un **cook**"*) printf '%s\\n' '{"type":"result","result":"Nothing to change.\\nDONE: the run 42 on main is green"}' ;;\n  *"Tu es le **pass**"*) printf '%s\\n' '{"type":"result","result":"${verdict}"}' ;;\nesac\n`, { mode: 0o755 });
  const fake = fakeGh();
  const issue = fake.add("Make main green", ["fire", ...tries]);
  const env = { ...process.env, GIT_AUTHOR_NAME: "k", GIT_AUTHOR_EMAIL: "k@k", GIT_COMMITTER_NAME: "k", GIT_COMMITTER_EMAIL: "k@k" };
  const kitchen = openKitchen({
    repo: "o/r", base: "main", clone, worktrees: join(root, "wt"), state: join(root, "state"), gh: fake.gh, git: gitCli(env, clone),
    launch: (_kind: Kind, cwd, _write, _calibration, input) => ({ command: agent, args: [], input, cwd, env, secrets: {} }),
    places: () => 1, supervisorEveryMs: Number.MAX_SAFE_INTEGER, log: () => {},
  });
  const ticket = fake.issues.get(issue) as FakeIssue;
  return { fake, ticket, kitchen, until: (condition: () => boolean) => turnsUntil(condition, kitchen.turn) };
}

test("a cook that proves its ticket is already done: the accepted proof closes it with no try counted, and no PR is opened (#4822)", async () => {
  const { fake, ticket, until: wait } = await alreadyDone("The proof holds.\\nVERDICT: merge");
  await wait(() => ticket.closed);
  assert.equal(ticket.closed, true, ticket.comments.join("\n"));
  assert.equal(fake.prs.length, 0);
  assert.ok(!ticket.labels.some((label) => label.startsWith("try:")), ticket.labels.join(","));
  assert.match(ticket.comments.join("\n"), /DONE: the run 42 on main is green/);
});

test("a refused proof counts a try and sends the ticket back to a cook (#4822)", async () => {
  const { ticket, until: wait } = await alreadyDone("Run 42 is not on main.\\nVERDICT: refuse — run 42 is not a run of main, so nothing proves it is green");
  await wait(() => ticket.labels.includes("try:1"));
  assert.equal(ticket.closed, false);
  assert.ok(ticket.labels.includes("try:1"), ticket.labels.join(","));
  assert.match(ticket.comments.join("\n"), /the proof that it is already done was refused: run 42 is not a run of main/);
  assert.match(ticket.comments.join("\n"), /^Sent back to a cook \(try 1\/3\): refused by the pass: /m);
});


// #5361: refused twice, its fix child merged, then calibrated as a plain ticket (no `epic`, `fire`, a model): its PR stayed in pass with no verdict.
test("an epic re-qualified after its fix child, without its `epic` label, gets it back and its pass verdict on its epic branch (#5423, 1, 4)", async () => {
  const { fake, epic, ticket, kitchen, lines } = epicKitchen("auto", [], SOUND);
  ticket.labels = ["fire", "in-pass", "prio:1", "model:opus", "effort:high", "try:2"];
  ticket.comments.push(...["refused 1/3", "child #11 opened", "refused 2/3", "child #12 opened", "child merged", "calibrated"]);
  await turnsUntil(() => ticket.closed, kitchen.turn);
  assert.equal(fake.prs[0]?.merged, true, lines.join("\n"));
  assert.ok(lines.includes(`#${epic} gets its epic label back: its branch epic/${epic} exists`), lines.join("\n"));
  assert.ok(lines.includes(`#${epic} in review (PR #50)`), lines.join("\n"));
});

test("an epic whose split comment is past its last five comments is never given to the manager, so it keeps `epic` (#5423, 2)", async () => {
  const { fake, epic, ticket, kitchen, lines } = epicKitchen("auto", [], SOUND);
  (fake.prs[0] as FakePr).running = true;
  ticket.comments.push(...["one", "two", "three", "four", "five"]);
  for (let i = 0; i < 3; i++) await kitchen.turn();
  assert.deepEqual(lines.filter((line) => line.startsWith("manager called")), [], lines.join("\n"));
  assert.ok(ticket.labels.includes("epic"));
});
