// The closer of the new kitchen: one closing issue after 20 merges since the last one, and one line saying why it opens none.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { closerOf } from "../src/closing/closer.ts";
import { gestures } from "../src/code-host/registry.ts"; import { type Gh } from "../src/code-host/github/gh.ts";
import { announceInService, readInService } from "../src/update/in-service.ts";
import { gitCli } from "../src/shared/worktree-git.ts";
import { ENV_GIT, repertoireTemporaire } from "./outils.ts";
import { origin, sh } from "./support/fake-kitchen.ts";

const DAY = 24 * 3_600_000;
const CALIBRATION = { calibration: { model: "opus", effort: "high" }, maxRemovedLines: 500 };
type Stored = { number: number; title: string; body: string; state: "open" | "closed"; created_at: string; author_association: string; labels: Array<{ name: string }> };
const CODE = Array.from({ length: 10 }, (_, i) => `  const step${i} = compute(${i}) + ${i};`).join("\n");

// A project whose base has `old` merges three days ago and `recent` merges now, over two files that repeat ten lines and an export nothing names.
function project(old: number, recent: number) {
  const { clone, seed } = origin();
  writeFileSync(join(seed, "a.ts"), `export function one() {\n${CODE}\n}\nexport const orphan = 1;\n`);
  writeFileSync(join(seed, "b.ts"), `export function two() {\n${CODE}\n}\n`);
  sh(seed, "add", ".");
  // The base's first commit, the seed, is one of the recent ones.
  for (let n = 0; n < old + recent - 1; n++) {
    const at = new Date(Date.now() - (n < old ? 3 * DAY : 0)).toISOString();
    writeFileSync(join(seed, "log.txt"), `${n}\n`);
    sh(seed, "add", ".");
    execFileSync("git", ["-C", seed, "commit", "-qm", `merge ${n}`], { env: { ...ENV_GIT, GIT_COMMITTER_DATE: at, GIT_AUTHOR_DATE: at, GIT_AUTHOR_NAME: "s", GIT_AUTHOR_EMAIL: "s@s", GIT_COMMITTER_NAME: "s", GIT_COMMITTER_EMAIL: "s@s" } });
  }
  sh(seed, "push", "-q", "origin", "HEAD:main");
  return clone;
}

// A GitHub that holds issues: `existing` ones already there, and the ones the closer creates.
function github(existing: Array<Partial<Stored>> = []) {
  const issues: Stored[] = existing.map((one, i) => ({ number: i + 1, title: "", body: "", state: "closed", created_at: new Date(Date.now() - 2 * DAY).toISOString(), author_association: "OWNER", labels: [], ...one }));
  const created: Array<{ title: string; labels: string; body: string }> = [];
  const gh: Gh = async (args, input) => {
    if (args[0] === "api" && args[1]?.startsWith("repos/o/r/issues?state=all")) return JSON.stringify(args[1].endsWith("page=1") ? [...issues].reverse() : []);
    if (args[0] === "api" && args[1]?.startsWith("repos/o/r/pulls?")) return "[]";
    if (args[0] === "label") return "";
    if (args[0] === "issue" && args[1] === "create") {
      const flag = (name: string) => args[args.indexOf(name) + 1] ?? "";
      created.push({ title: flag("--title"), labels: flag("--label"), body: input ?? "" });
      issues.push({ number: issues.length + 1, title: flag("--title"), body: input ?? "", state: "open", created_at: new Date().toISOString(), author_association: "OWNER", labels: [] });
      return `https://github.com/o/r/issues/${issues.length}\n`;
    }
    throw new Error(`unexpected gh ${args.join(" ")}`);
  };
  return { gh, created, issues };
}

function closer(clone: string, gh: Gh, settings: { calibration: { model: string; effort: string } | null; maxRemovedLines: number } = CALIBRATION, now = () => Date.now()) {
  const lines: string[] = [];
  const git = gitCli(ENV_GIT, clone);
  return { lines, closer: closerOf({ act: gestures(gh, "o/r"), git, clone, base: "main", now, log: (line) => lines.push(line), settings: async () => settings }) };
}

test("20 merges since the last closing issue, none open, none in the last 24 h: the kitchen opens one, as #4340 reads", async () => {
  const fake = github([{ title: "Closing pass on `main`: prune dead code and duplicates", body: "<!-- brigade:fermeture sha=abc -->" }]);
  const { closer: one, lines } = closer(project(5, 21), fake.gh);
  await one.run();
  assert.equal(fake.created.length, 1, lines.join("\n"));
  const [issue] = fake.created as [(typeof fake.created)[number]];
  assert.match(issue.title, /^Closing pass on `main`/);
  assert.equal(issue.labels, "fire,model:opus,effort:high");
  assert.match(issue.body, /^<!-- brigade:fermeture sha=[0-9a-f]{40} -->$/m);
  assert.match(issue.body, /## Drift[\s\S]*- last 20 merges: \+\d+ \/ −\d+[^\n]*\n- last 26 merges: \+\d+ \/ −\d+[^\n]*\n\n## Times/);
  assert.match(issue.body, /## Times\n\nNo merged ticket to measure\./);
  assert.match(issue.body, /- D1 — 10 identical lines of code: `a\.ts:\d+-\d+` = `b\.ts:\d+-\d+`/);
  assert.match(issue.body, /- M\d — export `orphan` of `a\.ts:\d+` — referenced nowhere/);
  assert.match(issue.body, /## Files\n\n- `a\.ts`\n- `b\.ts`/);
  assert.match(issue.body, /Goal: remove as much as it safely can, by deleting dead and outdated code/, "#6449: the closer deletes outdated code too");
  assert.match(issue.body, /- Outdated code met in the files below [^\n]*: delete it too, as the kitchen's way of coding says, unless the project's written conventions say otherwise\./);
  assert.match(issue.body, /The diff of this ticket removes more lines than it adds\./);
  assert.match(issue.body, /No more than 500 lines removed/);
  assert.match(issue.body, /- Outdated code met in the files below \(a comment, commented-out code, [^\n]*\. A name, a type or a split says what a deleted comment said, and a false name is renamed\./);
  assert.equal(one.reason(), null);
  // A second look, later, finds its own issue open on GitHub: no duplicate.
  const later = closer(project(5, 21), fake.gh, CALIBRATION, () => Date.now() + 11 * 60_000);
  await later.closer.run();
  assert.equal(fake.created.length, 1);
  assert.equal(later.closer.reason(), "closing issue #2 is still open");
});

test("no calibration: the reason is one line, and nothing is opened", async () => {
  const fake = github();
  const { closer: one, lines } = closer(project(0, 25), fake.gh, { calibration: null, maxRemovedLines: 500 });
  await one.run();
  assert.equal(fake.created.length, 0);
  assert.equal(one.reason(), "no calibration: set closer.calibration in .claude/brigade/projet.json");
  assert.deepEqual(lines, [], "a project with no closer set is not logged about it");
});

test("a closing issue still open: nothing is opened, and the reason names it", async () => {
  const fake = github([{ title: "Closing pass on `main`: prune dead code and duplicates", state: "open" }]);
  const { closer: one } = closer(project(0, 25), fake.gh);
  await one.run();
  assert.equal(fake.created.length, 0);
  assert.equal(one.reason(), "closing issue #1 is still open");
});

test("fewer than 20 merges since the last closing issue: the reason counts them", async () => {
  const fake = github([{ body: "<!-- brigade:fermeture sha=abc -->" }]);
  const { closer: one, lines } = closer(project(10, 19), fake.gh);
  await one.run();
  assert.deepEqual(lines, ["closer: no closing issue — 19 of 20 merges since the last closing issue #1"]);
  assert.equal(fake.created.length, 0);
  assert.equal(one.reason(), "19 of 20 merges since the last closing issue #1");
});

test("the last closing issue under 24 h ago: nothing is opened, and the reason says so", async () => {
  const fake = github([{ title: "Closing pass on `main`: prune dead code and duplicates", created_at: new Date(Date.now() - 3_600_000).toISOString() }]);
  const { closer: one } = closer(project(0, 25), fake.gh);
  await one.run();
  assert.equal(fake.created.length, 0);
  assert.equal(one.reason(), "the last closing issue #1 was opened less than 24 h ago");
});

test("the previous closing issue is found by its mark or by its title alone, and an untrusted author's is not one", async () => {
  for (const [existing, opens] of [
    [{ body: "<!-- brigade:fermeture sha=abc -->", state: "open" as const }, false],
    [{ title: "Closing pass on `develop`: prune", state: "open" as const }, false],
    [{ title: "Closing pass on `main`", body: "<!-- brigade:fermeture -->", state: "open" as const, author_association: "NONE" }, true],
    [{ title: "Add a feature", body: "mentions brigade:fermeture", state: "open" as const }, true],
  ] as const) {
    const fake = github([existing]);
    await closer(project(0, 25), fake.gh).closer.run();
    assert.equal(fake.created.length, opens ? 1 : 0, JSON.stringify(existing));
  }
});

test("the station publishes why a project's closer opens nothing, beside what it already publishes", (t) => {
  const root = repertoireTemporaire(t);
  const stop = announceInService(root, () => ({ servis: ["brigade"], refuses: {}, closers: { brigade: "19 of 20 merges since the last closing issue #1" } }), { version: "1.0.0", pid: 1, intervalleMs: 60_000 });
  t.after(stop);
  assert.deepEqual(readInService(root)?.closers, { brigade: "19 of 20 merges since the last closing issue #1" });
});
