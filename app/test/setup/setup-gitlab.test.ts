// The setup of a GitLab project (#5773): `init-gitlab.sh`, the counterpart of `init.sh`, against the real `git` (a bare local
// origin standing for gitlab.com) and a `glab` stand-in that keeps a fake GitLab API in a folder. A project whose tickets and
// code are on two providers runs each script for its half (`--steps`).
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test, type TestContext } from "node:test";
import { CATALOG_OF_LABELS, INSTRUCTIONS, OWN, SCRIPT, SCRIPT_GITLAB, setTheSetup } from "../../src/setup/setup.ts";
import { WITHOUT_POSIX } from "../helpers/posix.ts";

const NAMES = readFileSync(join(OWN, CATALOG_OF_LABELS), "utf8").trim().split("\n").map((line) => line.split("\t")[0] ?? "");
const MR_URL = "https://gitlab.com/acme/shop/-/merge_requests/3";

// The fake `glab api`: state lives in $GLAB_STATE — `labels` (one `<project> <name>` per line), `calls`, `mrs` (the web_urls).
const FAKE_GLAB = `#!/usr/bin/env bash
echo "$*" >>"$GLAB_STATE/calls"
[ "$1" = auth ] && exit 0
shift
METHOD=GET; [ "$1" = -X ] && { METHOD="$2"; shift 2; }
ROUTE="$1"; shift
PROJECT="\${ROUTE#projects/}"; PROJECT="\${PROJECT%%/*}"
FIELDS=""; while [ $# -gt 0 ]; do [ "$1" = -f ] && FIELDS="$FIELDS$2"$'\\n'; shift 2; done
field() { printf '%s' "$FIELDS" | grep "^$1=" | head -1 | cut -d= -f2-; }
touch "$GLAB_STATE/labels" "$GLAB_STATE/mrs"
case "$METHOD $ROUTE" in
  "POST projects/"*"/labels") NAME="$(field name)"; grep -qxF "$PROJECT $NAME" "$GLAB_STATE/labels" && exit 1; echo "$PROJECT $NAME" >>"$GLAB_STATE/labels"; echo '{}' ;;
  "PUT projects/"*"/labels/"*) echo '{}' ;;
  "GET projects/"*"/labels/"*) NAME="\${ROUTE##*/labels/}"; NAME="\${NAME//%3A/:}"; grep -qxF "$PROJECT $NAME" "$GLAB_STATE/labels" || exit 1; echo '{}' ;;
  "GET projects/"*"/merge_requests?"*) if [ -s "$GLAB_STATE/mrs" ]; then echo "[{\\"author\\":{\\"web_url\\":\\"x\\"},\\"web_url\\":\\"$(head -1 "$GLAB_STATE/mrs")\\"}]"; else echo '[]'; fi ;;
  "POST projects/"*"/merge_requests") echo "${MR_URL}" >>"$GLAB_STATE/mrs"; echo "{\\"web_url\\":\\"${MR_URL}\\"}" ;;
esac
exit 0
`;

function trial(t: TestContext) {
  const root = realpathSync(mkdtempSync(join(tmpdir(), "brigade-setup-gitlab-")));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const state = join(root, "state");
  mkdirSync(state);
  mkdirSync(join(root, "bin"));
  writeFileSync(join(root, "bin", "glab"), FAKE_GLAB, { mode: 0o755 });
  writeFileSync(join(root, "bin", "gh"), `#!/usr/bin/env bash\necho "$*" >>"$GLAB_STATE/gh"\ncase "$1 $2" in\n  "label create") exit 0 ;;\n  "pr create") echo "https://github.com/acme/shop/pull/9" ;;\nesac\nexit 0\n`, { mode: 0o755 });
  const env = {
    ...process.env, PATH: `${join(root, "bin")}:${process.env.PATH}`, GLAB_STATE: state, TMPDIR: root,
    GIT_AUTHOR_NAME: "t", GIT_AUTHOR_EMAIL: "t@t", GIT_COMMITTER_NAME: "t", GIT_COMMITTER_EMAIL: "t@t",
    GIT_CONFIG_COUNT: "1", GIT_CONFIG_KEY_0: "commit.gpgsign", GIT_CONFIG_VALUE_0: "false",
  };
  const git = (...args: string[]) => execFileSync("git", args, { env, encoding: "utf8" });
  const origin = join(root, "origin.git");
  git("init", "-q", "--bare", "-b", "main", origin);
  const folder = join(root, "shop");
  git("init", "-q", "-b", "main", folder);
  writeFileSync(join(folder, "CLAUDE.md"), "# shop\n");
  git("-C", folder, "add", ".");
  git("-C", folder, "commit", "-q", "-m", "x");
  // `origin` is a gitlab.com project; git reaches the bare folder in its place.
  git("-C", folder, "remote", "add", "origin", "https://gitlab.com/acme/shop.git");
  git("-C", folder, "config", `url.${origin}.insteadOf`, "https://gitlab.com/acme/shop.git");
  git("-C", folder, "push", "-q", "origin", "main");
  const setup = join(root, "config", "setup");
  setTheSetup(setup);
  const run = (script: string, ...args: string[]) => execFileSync("bash", [join(setup, script), "--test", "true", ...args], { cwd: folder, env, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim().split("\n").at(-1);
  const read = (name: string) => { try { return readFileSync(join(state, name), "utf8").trim().split("\n").filter(Boolean); } catch { return []; } };
  return { git, origin, folder, setup, run, read };
}

test("a GitLab project: the labels are created once on its project, the setup commit opens one merge request, the replay is unchanged", { skip: WITHOUT_POSIX }, (t) => {
  const { git, origin, folder, run, read } = trial(t);

  assert.equal(run(SCRIPT_GITLAB), `pr ${MR_URL}`);

  assert.deepEqual(read("labels"), NAMES.map((name) => `acme%2Fshop ${name}`));
  assert.equal(read("calls").filter((call) => call.includes("-X POST") && call.includes("/merge_requests")).length, 1);
  assert.match(read("calls").find((call) => call.includes("-X POST") && call.includes("/merge_requests")) ?? "", /source_branch=brigade\/init -f target_branch=main /);
  assert.match(git("--git-dir", origin, "show", "brigade/init:CLAUDE.md"), /^## Équipe multi-agents/m);
  assert.deepEqual(read("gh"), []);
  assert.equal(git("-C", folder, "status", "--porcelain"), "");
  assert.equal(git("-C", folder, "worktree", "list").trim().split("\n").length, 1);

  // Replayed with the request still open: no label created twice, no second merge request, the same one answered.
  assert.equal(run(SCRIPT_GITLAB), `pr ${MR_URL}`);
  assert.equal(read("labels").length, NAMES.length);
  assert.equal(read("calls").filter((call) => call.includes("-X POST") && call.includes("/merge_requests")).length, 1);

  // Merged: nothing is left to propose.
  git("--git-dir", origin, "update-ref", "refs/heads/main", "brigade/init");
  assert.equal(run(SCRIPT_GITLAB), "unchanged");
  assert.equal(read("labels").length, NAMES.length);
});

test("the legacy label hors-cuisine is renamed on GitLab, only when served-elsewhere is absent", { skip: WITHOUT_POSIX }, (t) => {
  const { run, read, setup } = trial(t);
  writeFileSync(join(setup, "..", "..", "state", "labels"), "acme%2Fshop hors-cuisine\n");

  run(SCRIPT_GITLAB, "--steps", "labels");

  assert.ok(read("calls").some((call) => call.includes("-X PUT projects/acme%2Fshop/labels/hors-cuisine -f new_name=served-elsewhere")));
});

test("a label already on the GitLab project keeps its colour: only its description is corrected", { skip: WITHOUT_POSIX }, (t) => {
  const { run, read, setup } = trial(t);
  writeFileSync(join(setup, "..", "..", "state", "labels"), "acme%2Fshop fix\n");

  run(SCRIPT_GITLAB, "--steps", "labels");

  const calls = read("calls");
  assert.ok(calls.some((call) => call.startsWith("api -X PUT projects/acme%2Fshop/labels/fix -f description=")));
  assert.equal(calls.filter((call) => call.startsWith("api -X PUT") && call.includes("color")).length, 0);
  assert.equal(read("labels").filter((one) => one === "acme%2Fshop fix").length, 1);
});

test("mixed, tickets on GitLab and code on GitHub: the labels go to the GitLab tickets project, the setup pull request to GitHub", { skip: WITHOUT_POSIX }, (t) => {
  const { run, read } = trial(t);

  assert.equal(run(SCRIPT_GITLAB, "--steps", "labels", "--tickets-project", "acme/tickets"), "unchanged");
  assert.deepEqual(read("labels"), NAMES.map((name) => `acme%2Ftickets ${name}`));
  assert.equal(read("calls").filter((call) => call.includes("merge_requests")).length, 0);
  assert.equal(read("gh").filter((call) => call.startsWith("label ")).length, 0);

  assert.equal(run(SCRIPT, "--steps", "request"), "pr https://github.com/acme/shop/pull/9");
  assert.equal(read("gh").filter((call) => call.startsWith("label ")).length, 0);
  assert.equal(read("gh").filter((call) => call.startsWith("pr create")).length, 1);
});

test("mixed, tickets on GitHub and code on GitLab: the labels go to the GitHub tickets repository, the merge request to GitLab", { skip: WITHOUT_POSIX }, (t) => {
  const { run, read } = trial(t);

  assert.equal(run(SCRIPT, "--steps", "labels", "--tickets-repo", "acme/tickets"), "unchanged");
  const creations = read("gh").filter((call) => call.startsWith("label create "));
  assert.equal(creations.length, NAMES.length);
  assert.ok(creations.every((call) => call.includes(" -R acme/tickets ")));
  assert.equal(read("gh").filter((call) => call.startsWith("pr ")).length, 0);

  assert.equal(run(SCRIPT_GITLAB, "--steps", "request"), `pr ${MR_URL}`);
  assert.deepEqual(read("labels"), []);
});

test("an all-GitHub setup does not change: the same calls, with no -R and its pull request", { skip: WITHOUT_POSIX }, (t) => {
  const { run, read } = trial(t);

  assert.equal(run(SCRIPT), "pr https://github.com/acme/shop/pull/9");

  const creations = read("gh").filter((call) => call.startsWith("label create "));
  assert.equal(creations.length, NAMES.length);
  assert.ok(creations.every((call) => /^label create \S+ --color /.test(call)));
  assert.deepEqual(read("calls"), []);
});

test("without a gitlab.com origin and no tickets project, the request step refuses and writes nothing", { skip: WITHOUT_POSIX }, (t) => {
  const { git, folder, origin, run } = trial(t);
  git("-C", folder, "remote", "set-url", "origin", origin);

  assert.throws(() => run(SCRIPT_GITLAB, "--steps", "request"), /no `origin` remote on gitlab\.com/);
  assert.throws(() => run(SCRIPT_GITLAB, "--steps", "labels"), /no project for the labels/);
  assert.equal(git("--git-dir", origin, "branch", "--list", "brigade/init"), "");
});

test("the instructions name both scripts, and the packaged setup carries the shared bindings file", { skip: WITHOUT_POSIX }, (t) => {
  const { setup } = trial(t);
  const instructions = readFileSync(join(setup, INSTRUCTIONS), "utf8");
  assert.ok(instructions.includes(join(setup, SCRIPT_GITLAB)));
  assert.doesNotMatch(instructions, /@[A-Z_]+@/);
  assert.equal(readFileSync(join(setup, "bindings.sh"), "utf8"), readFileSync(join(OWN, "bindings.sh"), "utf8"));
});
