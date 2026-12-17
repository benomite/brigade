// The scenes several kitchen test files share: a kitchen with a risk zone, an epic with its PR open, a project with a design review (#5168).
import { reviewsOfOldKeys } from "../../src/shared/design/review-file.ts";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, join } from "node:path";
import { test } from "node:test";
import { gitCli, type Git } from "../../src/kitchen/kitchen.ts";
import { openKitchen } from "./plain-kitchen.ts";
import { gestures } from "../../src/kitchen/github.ts";
import { AGENT, fakeGh, origin, sh, turnsUntil, type FakeIssue, type FakePr } from "./fake-kitchen.ts";
import { applyAgentActions } from "../../src/kitchen/agents.ts";
import { answerBody, readRequest, type ReviewRequest } from "../../src/shared/design/review-file.ts";
import { GitTimeout } from "../../src/worktree-git.ts";
import { ENV_GIT } from "../outils.ts";
import type { Gh } from "../../src/kitchen/github.ts";
import type { Kind } from "../../src/kitchen/runs.ts";

// The fingerprint of a branch's own diff on `files`, computed apart from the kitchen: `git patch-id --verbatim`.
export const changeOn = (clone: string, branch: string, files: string[]) => {
  sh(clone, "fetch", "-q", "origin");
  const diff = execFileSync("git", ["-C", clone, "diff", "--binary", "--no-renames", "origin/main", `origin/${branch}`, "--", ...files]);
  return execFileSync("git", ["-C", clone, "patch-id", "--verbatim"], { input: diff }).toString().split(" ")[0];
};

// Flipped by a test: kitchen.json cannot be read (settings() is null).
export const gate = { unreadable: false };
export async function riskKitchen(body = "", stopAt?: (args: string[]) => boolean) {
  gate.unreadable = false;
  const { root, clone, agent, seed } = origin();
  const fake = fakeGh();
  fake.options.origin = join(root, "origin.git");
  const issue = fake.add("Touch the kitchen", ["fire"], body);
  if (body !== "") {
    sh(seed, "push", "-q", "origin", "HEAD:refs/heads/epic/7");
    fake.options.epicBranches.push(7);
  }
  const env = { ...process.env, GIT_AUTHOR_NAME: "k", GIT_AUTHOR_EMAIL: "k@k", GIT_COMMITTER_NAME: "k", GIT_COMMITTER_EMAIL: "k@k" };
  const lines: string[] = [];
  // A restarted kitchen is a new one on the same state.
  const open = () => openKitchen({
    repo: "o/r",
    base: "main",
    clone,
    worktrees: join(root, "wt"),
    state: join(root, "state"),
    gh: fake.gh,
    git: gitCli(env, clone),
    launch: (_kind: Kind, cwd, _write, _calibration, input) => ({ command: agent, args: [], input, cwd, env, secrets: {} }),
    places: () => 2,
    settings: () => (gate.unreadable ? null : { reviews: reviewsOfOldKeys({ risk: ["feature"] }) }),
    supervisorEveryMs: Number.MAX_SAFE_INTEGER,
    log: (line) => lines.push(line),
  });
  let kitchen = open();
  if (body !== "") return { fake, ticket: fake.issues.get(issue) as FakeIssue, kitchen, lines, seed, clone };
  if (stopAt !== undefined) {
    fake.stopAt(stopAt);
    await Promise.race([turnsUntil(() => false, kitchen.turn), fake.stopped]);
    kitchen = open();
  }
  await turnsUntil(() => fake.issues.get(issue)?.labels.includes("parked:chef") === true, kitchen.turn);
  const ticket = fake.issues.get(issue) as FakeIssue;
  assert.match(ticket.comments.at(-1) ?? "", /^The pass approves PR #100, but it touches a risk zone/);
  // Its last line is the one request: the judge, the PR, the fingerprint of the change the chef is shown, the PR's own diff on its risk files (#4878),
  // and the commit the pass judged: the branch's tip (#5198).
  const judged = sh(clone, "rev-parse", "origin/cook/1-github").trim();
  assert.ok(ticket.comments.at(-1)?.endsWith(`\n\n<!-- brigade:review-request judge=chef pr=100 head=${judged} images=none change=${changeOn(clone, "cook/1-github", ["feature.txt"])} -->`), ticket.comments.at(-1) ?? "");
  assert.ok(ticket.labels.includes("approved"));
  // The chef answers merge on the TODO card: the app posts the answer and lifts parked:chef (app/src/board-actions/answer-github.ts).
  ticket.comments.push("<!-- brigade:reponse gesture=resume -->\nmerge");
  ticket.labels = ticket.labels.filter((label) => label !== "parked:chef");
  lines.length = 0;
  return { fake, ticket, kitchen, lines, seed, clone, judged };
}


// An epic whose branch is pushed and whose PR into main is open: the pass answers `answer`, the project releases as `release`.
export function epicKitchen(release: "auto" | "chef", riskPaths: string[], answer: string, design: "auto" | "chef" = "auto", withCaptures = false) {
  const { root, clone, agent, seed } = origin();
  const fake = fakeGh();
  fake.options.origin = join(root, "origin.git");
  const epic = fake.add("Big thing", ["epic", "in-pass", "prio:1"]);
  (fake.issues.get(epic) as FakeIssue).comments.push("Split by the manager into #8.");
  // The epic's branch holds its own work: the kitchen reads the files in risk zones from the PR's own diff (#4878).
  writeFileSync(join(seed, "feature.txt"), "epic work");
  sh(seed, "add", "feature.txt");
  sh(seed, "-c", "user.email=s@s", "-c", "user.name=s", "commit", "-qm", "epic work");
  if (withCaptures) {
    const folder = join(seed, "docs/captures", String(epic));
    mkdirSync(folder, { recursive: true });
    for (const name of ["before.png", "after.png"]) writeFileSync(join(folder, name), Buffer.from("\x89PNG\r\n\x1a\n\x00\x00\x00\rIHDR\x00\x00\x00\x01\x00\x00\x00\x01image", "latin1"));
    writeFileSync(join(folder, "review.json"), JSON.stringify({ source: sh(seed, "rev-parse", "HEAD").trim(), screens: [{ name: "Feature", note: "Changed.", before: "before.png", after: "after.png" }] }));
    sh(seed, "add", "-A");
    sh(seed, "-c", "user.email=s@s", "-c", "user.name=s", "commit", "-qm", "captures");
  }
  sh(seed, "push", "-q", "origin", `HEAD:refs/heads/epic/${epic}`);
  fake.options.epicBranches.push(epic);
  fake.prs.push({ number: 50, head: `epic/${epic}`, checks: "SUCCESS", merged: false, base: "main", body: "Epic PR.\n" });
  const pass = join(root, "pass.sh");
  writeFileSync(pass, `#!/bin/sh\ncat >/dev/null\ncat <<'EOF_ANSWER'\n${JSON.stringify({ type: "result", result: answer })}\nEOF_ANSWER\n`, { mode: 0o755 });
  const env = { ...process.env, GIT_AUTHOR_NAME: "k", GIT_AUTHOR_EMAIL: "k@k", GIT_COMMITTER_NAME: "k", GIT_COMMITTER_EMAIL: "k@k" };
  const lines: string[] = [];
  const restart = () => openKitchen({ repo: "o/r", base: "main", clone, worktrees: join(root, "wt"), state: join(root, "state"), gh: fake.gh, git: gitCli(env, clone), launch: (kind: Kind, cwd, _write, _calibration, input) => ({ command: kind === "pass" ? pass : agent, args: [], input, cwd, env, secrets: {} }), places: () => 2, settings: () => ({ reviews: reviewsOfOldKeys({ risk: riskPaths, release, design, screens: design === "chef" ? ["feature"] : [] }) }), supervisorEveryMs: Number.MAX_SAFE_INTEGER, log: (line) => lines.push(line) });
  return { fake, epic, ticket: fake.issues.get(epic) as FakeIssue, kitchen: restart(), restart, lines, seed };
}
export const SOUND = "All of Done when is there.\n## What changes for the user\nYou can now do the big thing.\nVERDICT: merge";

// A `chef` (or `auto`) project whose screens are `feature.txt`. The cook commits that file, and its captures when `captures` is a folder.
export function designKitchen(options: { design: "auto" | "chef"; body?: string; folder?: string; pass?: string; risk?: string[]; release?: "auto" | "chef"; cook?: string; noChange?: boolean; labels?: string[] }) {
  const { root, clone, seed } = origin();
  const fake = fakeGh();
  fake.options.origin = join(root, "origin.git");
  const body = options.body ?? "";
  const issue = fake.add("Draw the thing", options.labels ?? ["fire"], body);
  if (body.includes("Epic: #7")) {
    sh(seed, "push", "-q", "origin", "HEAD:refs/heads/epic/7");
    fake.options.epicBranches.push(7);
  }
  const folder = options.folder;
  const screens = options.noChange === true ? `[],\\"reason\\":\\"Only a rename.\\"` : `[{\\"name\\":\\"Feature\\",\\"note\\":\\"Changed.\\",\\"before\\":\\"before.png\\",\\"after\\":\\"after.png\\"}]`;
  const capture = folder === undefined ? "" : `src=$(git rev-parse HEAD); mkdir -p ${folder}; for f in before after; do printf '\\211PNG\\r\\n\\032\\n\\0\\0\\0\\rIHDR\\0\\0\\0\\1\\0\\0\\0\\1image' > ${folder}/$f.png; done
echo "{\\"source\\":\\"$src\\",\\"screens\\":${screens}}" > ${folder}/review.json; git add -A; git -c user.email=c@k -c user.name=cook commit -qm "captures";`;
  const script = join(root, "design-agent.sh");
  writeFileSync(script, `#!/bin/sh
input=$(cat)
case "$input" in
  *"Tu es un **cook**"*) echo "work $RANDOM" > feature.txt; ${options.cook ?? ""} git add feature.txt; git -c user.email=c@k -c user.name=cook commit -qm "#1 — work"; ${capture} echo '{"type":"result","result":"Done: the work is committed, and this report is long enough to be one"}' ;;
  *"Tu es le **pass**"*) ${options.pass ?? ""} printf '%s\\n' '{"type":"result","result":"fine\\nVERDICT: merge"}' ;;
  *) echo '{"type":"result","result":"none"}' ;;
esac
`, { mode: 0o755 });
  const env = { ...process.env, GIT_AUTHOR_NAME: "k", GIT_AUTHOR_EMAIL: "k@k", GIT_COMMITTER_NAME: "k", GIT_COMMITTER_EMAIL: "k@k" };
  const lines: string[] = [];
  const inputs: Array<{ kind: Kind; input: string }> = [];
  const restart = () => openKitchen({ repo: "o/r", base: "main", clone, worktrees: join(root, "wt"), state: join(root, "state"), gh: fake.gh, git: gitCli(env, clone), launch: (kind: Kind, cwd, _write, _calibration, input) => (inputs.push({ kind, input }), { command: script, args: [], input, cwd, env, secrets: {} }), places: () => 2, settings: () => ({ reviews: reviewsOfOldKeys({ risk: options.risk ?? [], release: options.release ?? "auto", design: options.design, screens: ["feature"] }) }), supervisorEveryMs: Number.MAX_SAFE_INTEGER, log: (line) => lines.push(line) });
  return { fake, root, clone, seed, ticket: fake.issues.get(issue) as FakeIssue, kitchen: restart(), restart, lines, inputs, passes: () => inputs.filter((one) => one.kind === "pass").length };
}
