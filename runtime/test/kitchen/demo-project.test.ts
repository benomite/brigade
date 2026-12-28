// A demonstration project on another language (C), build tool (make), test tool (its own test programs) and code host (GitLab) than Brigade's own goes from a ticket
// to a merged delivery (#6348): a ticket, a cook whose first delivery has a red pipeline, the same cook sent back with the failed job's log and fixing it, the pass, the merge.
// The code host is faked at its REST API (`support/fake-gitlab.ts`); the kitchen, its adapters and the project's own declarations are the real ones.
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, statSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, relative } from "node:path";
import { test } from "node:test";
import { readSandboxDeclaration } from "../../src/sandbox/declaration.ts";
import { gitCli } from "../../src/kitchen/kitchen.ts";
import type { Kind } from "../../src/kitchen/runs.ts";
import { readGeneratedFiles } from "../../src/shared/generated-files.ts";
import { readSettings } from "../../src/shared/design/review-file.ts";
import { readTools } from "../../src/shared/tools-declaration.ts";
import { DEMO, EXECUTABLE, FIRST_ATTEMPT, FIX, lay, standInCi, TICKET } from "../support/demo-project.ts";
import { fakeGitlab, git, projectOrigin } from "../support/fake-gitlab.ts";
import { openKitchen } from "../support/plain-kitchen.ts";
import { turnsUntil } from "../support/fake-kitchen.ts";

const text = (path: string) => readFileSync(join(DEMO, path), "utf8");
const files = (dir: string): string[] => readdirSync(dir, { withFileTypes: true }).flatMap((one) => (one.isDirectory() ? files(join(dir, one.name)) : [join(dir, one.name)]));

test("the demonstration project declares everything a kitchen reads, in its own words: a build tool's commands, a setup, generated files, a proof tool, a code host", () => {
  const settings = readSettings(text(".brigade/kitchen.json"));
  assert.ok(!("unreadable" in settings), JSON.stringify(settings));
  assert.deepEqual(settings.providers, { ticketStore: "gitlab", codeHost: "gitlab" });
  assert.deepEqual(settings.reviews, [{ paths: ["src/", "test/", "Makefile"], proof: "report", judge: "pass" }]);
  const tools = readTools(text(".brigade/tools.json"));
  assert.deepEqual([tools.problemes, tools.tools.map((one) => one.name)], [[], ["report"]]);
  assert.ok(existsSync(join(DEMO, tools.tools[0]?.command ?? "missing")));
  assert.deepEqual(readSandboxDeclaration(text(".claude/brigade/bac-a-sable.json"))?.verification, ["make", "make test", "make clean", "tools/proof.sh"]);
  const generated = readGeneratedFiles(text(".claude/brigade/projet.json"));
  assert.deepEqual([generated.refused, generated.keep(["build/test_clamp", "build/clamp.o", "build/libdemo.a", "src/wrap.c"].join("\0"))], [[], ["src/wrap.c"]]);
  if (process.platform !== "win32") for (const path of EXECUTABLE) assert.ok(statSync(join(DEMO, path)).mode & 0o100, `${path} is not executable`);
  assert.match(text(".gitlab-ci.yml"), /^\s+- make test$/m);
  assert.match(text("Makefile"), /^test:/m);
});

test("no file of the demonstration project names Brigade's own package manager, language or code host", () => {
  const own = /\b(?:npm|npx|node|nodejs|yarn|pnpm|package\.json|typescript|tsc|github|gh|actions)\b/i;
  const found = files(DEMO).flatMap((file) => readFileSync(file, "utf8").split("\n").map((line, at) => (own.test(line) ? `${relative(DEMO, file)}:${at + 1}: ${line}` : "")).filter(Boolean));
  assert.deepEqual(found, []);
  assert.ok(!existsSync(join(DEMO, "package.json")) && !existsSync(join(DEMO, ".github")));
});

test("the proof tool follows the contract of a proof tool: run in a folder with a bare environment, it exits 0 and writes only no-display.txt in .brigade-proof", { skip: process.platform === "win32" && "a POSIX shell script" }, () => {
  const folder = mkdtempSync(join(tmpdir(), "demo-proof-"));
  execFileSync("cp", ["-R", `${DEMO}/.`, folder]);
  // A `make` that only reports a pass: the real build is the next test's, and a cold compile here would outlast the 2 s guard.
  const bin = join(folder, "fake-bin");
  mkdirSync(bin);
  writeFileSync(join(bin, "make"), "#!/bin/sh\necho 'ok test_clamp'\n", { mode: 0o755 });
  execFileSync("sh", ["tools/proof.sh", "--gallery", ".brigade-proof"], { cwd: folder, env: { PATH: `${bin}:${process.env.PATH ?? ""}`, LANG: "C.UTF-8", HOME: folder, TMPDIR: folder, BRIGADE_WORKTREE: folder } });
  assert.deepEqual(readdirSync(join(folder, ".brigade-proof")), ["no-display.txt"]);
  assert.match(readFileSync(join(folder, ".brigade-proof", "no-display.txt"), "utf8"), /^a library draws no screen/);
});

test("a ticket on the demonstration project goes from the ticket to a merged delivery: a red pipeline fixed by the cook from the failed job's log, the pass, the merge (#6348)", async () => {
  const { root, bare, clone } = projectOrigin(DEMO, EXECUTABLE);
  const host = fakeGitlab({ project: "demo/clib", bare, ci: standInCi });
  const issue = host.open(TICKET.title, TICKET.body, ["fire"]);
  // The cook works the way a cook does: runs the project's setup, writes its change, or, sent back with a failed job's log, reads it and fixes what it says.
  const first = join(root, "first"), fix = join(root, "fix");
  lay(first, FIRST_ATTEMPT); lay(fix, FIX);
  const slash = (path: string) => path.replaceAll("\\", "/");
  const agent = join(root, "agent.sh");
  writeFileSync(agent, `#!/bin/sh
input=$(cat)
case "$input" in
  *"Tu es un **cook**"*)
    sh .claude/brigade/worktree-setup.sh ${issue.iid} "$PWD"
    log=$(printf '%s\\n' "$input" | sed -n 's/^- \`\\(.*\\)\` — le job.*/\\1/p' | head -1)
    if [ -n "$log" ]; then
      grep -q 'wrap(-1, 5) expected 4, got -1' "$log" || { echo '{"type":"result","result":"STUCK: the log does not say what failed"}'; exit 0; }
      cp "${slash(fix)}/src/wrap.c" src/wrap.c
    else
      cp -R "${slash(first)}/." .
    fi
    git add -A
    git -c user.email=c@k -c user.name=cook commit -qm "#${issue.iid} — wrap"
    echo '{"type":"result","result":"Done: wrap is added to the library with its test, and this report is long enough to be one"}' ;;
  *"Tu es le **pass**"*) printf '%s\\n' '{"type":"result","result":"fine\\nVERDICT: merge"}' ;;
  *) echo '{"type":"result","result":"none"}' ;;
esac
`, { mode: 0o755 });
  const env = { ...process.env, GIT_AUTHOR_NAME: "k", GIT_AUTHOR_EMAIL: "k@k", GIT_COMMITTER_NAME: "k", GIT_COMMITTER_EMAIL: "k@k" };
  const settings = readSettings(text(".brigade/kitchen.json"));
  assert.ok(!("unreadable" in settings));
  const launched: Array<{ kind: Kind; input: string }> = [], lines: string[] = [], ghCalls: string[][] = [];
  const kitchen = openKitchen({
    repo: "demo/clib", base: "main", clone, worktrees: join(root, "wt"), state: join(root, "state"),
    gh: async (args) => { ghCalls.push(args); throw new Error(`gh is no part of this project: ${args.join(" ")}`); },
    gl: host.gl, git: gitCli(env, clone),
    launch: (kind: Kind, cwd, _write, _calibration, input) => (launched.push({ kind, input }), { command: agent, args: [], input, cwd, env, secrets: {} }),
    settings: () => settings,
    tools: { station: () => ({ name: "station", capabilities: new Set<string>(), secrets: new Set<string>() }), declared: async () => readTools(text(".brigade/tools.json")).tools },
    proof: async (folder) => { mkdirSync(join(folder, ".brigade-proof"), { recursive: true }); writeFileSync(join(folder, ".brigade-proof", "no-display.txt"), "a library draws no screen"); return null; },
    places: () => 2, supervisorEveryMs: Number.MAX_SAFE_INTEGER, log: (line) => lines.push(line),
  });
  await turnsUntil(() => issue.state === "closed", kitchen.turn, 5).catch((error) => { throw new Error(`${(error as Error).message}\n${lines.join("\n")}\n${host.called.join("\n")}`); });

  // The ticket was taken, delivered with a red pipeline, sent back with the failed job named, fixed by the same cook on the same branch, judged and merged.
  assert.deepEqual(host.pipelines.filter((one) => one.ref === "cook/1").map((one) => one.status), ["failed", "success"], lines.join("\n"));
  const sentBack = issue.notes.find((one) => one.body.startsWith("Sent back to a cook"));
  assert.match(sentBack?.body ?? "", /^Sent back to a cook \(try 1\/3\): the CI is red: test\n[^]*\n- test\n\n````\n[^]*FAIL test\/test_wrap\.c:\d+: wrap\(-1, 5\) expected 4, got -1[^]*\n````$/);
  const cooks = launched.filter((one) => one.kind === "cook");
  assert.equal(cooks.length, 2);
  const log = /^- `(.*)` — le job test/m.exec(cooks[1]?.input ?? "")?.[1] ?? "";
  assert.match(cooks[1]?.input ?? "", /# La CI rouge de ton ticket/);
  assert.match(readFileSync(log, "utf8"), /FAIL test\/test_wrap\.c:\d+: wrap\(-1, 5\) expected 4, got -1/);
  assert.ok(launched.some((one) => one.kind === "pass"), "the pass judged the delivery");
  const [mr] = host.mrs;
  assert.deepEqual([host.mrs.length, mr?.state, mr?.source_branch, mr?.target_branch], [1, "merged", "cook/1", "main"]);
  assert.match(mr?.description ?? "", /^Closes #1\n/);
  assert.equal(git(bare, "show", "main:src/wrap.c").includes("((value % size) + size) % size"), true);
  assert.equal(git(bare, "log", "--format=%s", "main").split("\n").filter(Boolean).length, 3, "the project, the first delivery, its fix");
  assert.equal(host.tip("cook/1"), null, "the merged branch is gone");
  // What the project's own worktree setup made is no part of what was delivered.
  assert.equal(git(bare, "ls-tree", "-r", "--name-only", "main").split("\n").some((path) => path.startsWith("build/")), false);
  // Every call went to the code host's API: `gh` was never asked, the whole way.
  assert.deepEqual(ghCalls, []);
  assert.ok(host.called.some((one) => one.startsWith("PUT /projects/demo%2Fclib/merge_requests/1/merge")));
  assert.ok(!existsSync(join(root, "wt", "1", "build", "test_wrap")), "no binary was committed or built here");
});

// The project's own tests, run by its own build tool where the machine has one (the CI of this repository does): the fixture is a real project, and the stand-in CI says what `make test` says.
const hasMake = ["make", "cc"].every((tool) => spawnSync(tool, ["--version"], { stdio: "ignore" }).status === 0);
test("the demonstration project's own `make test` passes, fails on the first attempt with the line the cook reads, and passes with the fix", { skip: !hasMake && "this machine has no make or no C compiler" }, () => {
  const folder = mkdtempSync(join(tmpdir(), "demo-make-"));
  execFileSync("cp", ["-R", `${DEMO}/.`, folder]);
  const make = () => spawnSync("make", ["test"], { cwd: folder, encoding: "utf8" });
  // A file laid right after a build can carry the build's own timestamp (coarse clocks): date it a few seconds later, so make sees it changed, with no sleep.
  // The same goes for what make built: a rebuilt object can carry the archive's own timestamp, so date the build's files in the past.
  const laid = (files: Record<string, string>) => {
    lay(folder, files);
    const later = new Date(Date.now() + 5000), earlier = new Date(Date.now() - 5000);
    for (const path of Object.keys(files)) utimesSync(join(folder, path), later, later);
    for (const name of readdirSync(join(folder, "build"))) utimesSync(join(folder, "build", name), earlier, earlier);
  };
  const base = make();
  assert.equal(base.status, 0, base.stdout + base.stderr);
  assert.match(base.stdout, /^ok test\/test_clamp\.c$/m);
  laid(FIRST_ATTEMPT);
  const red = make();
  assert.notEqual(red.status, 0);
  const trace = standInCi((path) => (existsSync(join(folder, path)) ? readFileSync(join(folder, path), "utf8") : null)).trace;
  assert.ok(red.stdout.includes(trace.split("\n").find((one) => one.startsWith("FAIL ")) ?? "no stand-in line"), `${red.stdout}\nthe stand-in CI says:\n${trace}`);
  laid(FIX);
  const green = make();
  assert.equal(green.status, 0, green.stdout + green.stderr);
  assert.match(green.stdout, /^ok test\/test_wrap\.c$/m);
});
