// The newcomer's prerequisites (prerequisites.ts): `git`, `gh` and `claude` read at once, each missing piece with its
// action; and the Claude Code log in the app runs itself. The stand-ins are fake `git`, `gh` and `claude` programs.
import assert from "node:assert/strict";
import { chmodSync, existsSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, test, type TestContext } from "node:test";
import { checkThePrerequisites, holdLoginOfClaude, PAGE_OF_CLAUDE, PAGE_OF_GH, PAGE_OF_GIT, PAGE_OF_GLAB, refusalWithoutGlab } from "../src/prerequisites.ts";
import { WITHOUT_POSIX } from "./helpers/posix.ts";

const folder = (t: TestContext) => {
  const made = mkdtempSync(join(tmpdir(), "brigade-5590-"));
  t.after(() => rmSync(made, { recursive: true, force: true }));
  return made;
};
const program = (directory: string, name: string, body: string) => {
  const path = join(directory, name);
  writeFileSync(path, `#!/bin/sh\n${body}\n`);
  chmodSync(path, 0o755);
  return path;
};

// The three programs of a computer. `claude` is logged in while the file `session` exists, and `auth login` makes it
// (`loginBody` replaces that). `gh` says `chef` unless it is signed out.
function computer(t: TestContext, { logged = true, signedIn = true, loginBody }: { logged?: boolean; signedIn?: boolean; loginBody?: string } = {}) {
  const directory = folder(t);
  const session = join(directory, "session");
  if (logged) writeFileSync(session, "");
  const git = program(directory, "git", `echo "git version 2.0"`);
  const gh = program(directory, "gh", signedIn ? `echo chef` : `echo "To get started with GitHub CLI, please run:  gh auth login" >&2\nexit 4`);
  const claude = program(
    directory,
    "claude",
    `case "$2" in
status) if [ -e "${session}" ]; then echo '{"loggedIn": true}'; else echo '{"loggedIn": false}'; exit 1; fi ;;
login) ${loginBody ?? `touch "${session}"`} ;;
esac`,
  );
  const missing = join(directory, "not-installed");
  return { directory, git, gh, claude, missing, env: process.env, check: (over: Partial<{ git: string; gh: string; glab: string; claude: string; codex: boolean; env: NodeJS.ProcessEnv }> = {}) => checkThePrerequisites({ git, gh, claude, env: process.env, ...over }) };
}

describe("the GitLab CLI, needed only by a project on GitLab", { skip: WITHOUT_POSIX }, () => {
  test("not asked without a GitLab project; asked, ready when signed in, signed-out or missing otherwise", async (t) => {
    const { directory, check } = computer(t);
    assert.deepEqual((await check()).items.map((item) => item.id), ["git", "gh", "claude"]);
    const ready = program(directory, "glab", `exit 0`);
    const asked = await check({ glab: ready });
    assert.deepEqual(asked.items.map(({ id, state }) => [id, state]), [["git", "ready"], ["gh", "ready"], ["glab", "ready"], ["claude", "ready"]]);
    const out = program(directory, "glab-out", `echo "not logged in" >&2; exit 1`);
    const signedOut = await check({ glab: out });
    assert.equal(signedOut.ready, false);
    assert.equal(signedOut.items.find((item) => item.id === "glab")?.state, "signed-out");
    const gone = await check({ glab: join(directory, "no-glab") });
    const item = gone.items.find((one) => one.id === "glab");
    assert.equal(item?.state, "missing");
    assert.equal(item?.action?.kind === "install" ? item.action.page : "", PAGE_OF_GLAB);
  });
});

describe("glab at the turn of a GitLab card", { skip: WITHOUT_POSIX }, () => {
  test("ready: no refusal; signed out: the sign-in line; missing: the install page", async (t) => {
    const { directory } = computer(t);
    assert.equal(await refusalWithoutGlab(program(directory, "glab", `exit 0`), process.env), undefined);
    assert.match((await refusalWithoutGlab(program(directory, "glab-out", `exit 1`), process.env)) ?? "", /glab auth login --hostname gitlab\.com/);
    assert.ok(((await refusalWithoutGlab(join(directory, "no-glab"), process.env)) ?? "").includes(PAGE_OF_GLAB));
  });
});

describe("the prerequisites of a newcomer", { skip: WITHOUT_POSIX }, () => {
  test("everything present and connected: every piece is ready, with the GitHub login", async (t) => {
    const { check } = computer(t);
    const result = await check();
    assert.equal(result.ready, true);
    assert.deepEqual(
      result.items.map(({ id, state }) => [id, state]),
      [["git", "ready"], ["gh", "ready"], ["claude", "ready"]],
    );
    assert.equal(result.items.find((item) => item.id === "gh")?.login, "chef");
  });

  test("a station on Codex asks for Codex and never for Claude: a `claude` that is missing or logged out changes nothing (#5865)", async (t) => {
    const { directory, check, missing } = computer(t, { logged: false });
    const signed = join(directory, "codex-session");
    const codex = program(directory, "codex", `[ "$1 $2" = "login status" ] && [ -e "${signed}" ]`);
    const out = await check({ codex: true, claude: missing, env: { ...process.env, BRIGADE_CODEX_BIN: codex } });
    assert.deepEqual(out.items.map(({ id, state }) => [id, state]), [["git", "ready"], ["gh", "ready"], ["codex", "signed-out"]]);
    assert.equal(out.items.at(-1)?.action?.kind, "words");
    writeFileSync(signed, "");
    const ready = await check({ codex: true, claude: missing, env: { ...process.env, BRIGADE_CODEX_BIN: codex } });
    assert.equal(ready.ready, true);
    const absent = (await check({ codex: true, claude: missing, env: { ...process.env, BRIGADE_CODEX_BIN: missing } })).items.at(-1);
    assert.deepEqual([absent?.id, absent?.state], ["codex", "missing"]);
  });

  test("Claude logged out: its piece offers the log in action, and the others stay ready", async (t) => {
    const result = await computer(t, { logged: false }).check();
    assert.equal(result.ready, false);
    const claude = result.items.find((item) => item.id === "claude");
    assert.equal(claude?.state, "signed-out");
    assert.deepEqual(claude?.action, { kind: "app", id: "claude-login", label: "Log in to Claude" });
    assert.deepEqual(result.items.filter((item) => item.state === "ready").map((item) => item.id), ["git", "gh"]);
  });

  test("`gh` signed out: its piece offers the GitHub sign-in action", async (t) => {
    const result = await computer(t, { signedIn: false }).check();
    const gh = result.items.find((item) => item.id === "gh");
    assert.equal(gh?.state, "signed-out");
    assert.deepEqual(gh?.action, { kind: "app", id: "github-sign-in", label: "Sign in to GitHub" });
  });

  test("a tool missing: its piece offers its install page", async (t) => {
    const { check, missing } = computer(t);
    const result = await check({ git: missing, gh: missing, claude: missing });
    assert.deepEqual(
      result.items.map(({ id, state, action }) => [id, state, action?.kind === "install" ? action.page : undefined]),
      [["git", "missing", PAGE_OF_GIT], ["gh", "missing", PAGE_OF_GH], ["claude", "missing", PAGE_OF_CLAUDE]],
    );
    assert.equal(result.ready, false);
  });
});

describe("the Claude Code log in the app runs itself", { skip: WITHOUT_POSIX }, () => {
  test("a login that succeeds leaves the check green on the next call", async (t) => {
    const { check, claude, env } = computer(t, { logged: false });
    assert.equal((await check()).items.find((item) => item.id === "claude")?.state, "signed-out");
    assert.deepEqual(await holdLoginOfClaude({ claude, env })(), { state: "logged-in" });
    const after = await check();
    assert.equal(after.items.find((item) => item.id === "claude")?.state, "ready");
    assert.equal(after.ready, true);
  });

  test("a login closed in the browser is cancelled; one that fails says why; a login that lies is failed", async (t) => {
    const cancelled = computer(t, { logged: false, loginBody: `echo "Login cancelled" >&2; exit 1` });
    assert.deepEqual(await holdLoginOfClaude({ claude: cancelled.claude, env: cancelled.env })(), { state: "cancelled" });
    const failed = computer(t, { logged: false, loginBody: `echo "network is down" >&2; exit 2` });
    const result = await holdLoginOfClaude({ claude: failed.claude, env: failed.env })();
    assert.equal(result.state, "failed");
    assert.match(result.state === "failed" ? result.reason : "", /network is down/);
    const lying = computer(t, { logged: false, loginBody: "exit 0" });
    assert.equal((await holdLoginOfClaude({ claude: lying.claude, env: lying.env })()).state, "failed");
    assert.equal(existsSync(join(lying.directory, "session")), false);
  });

  test("without `claude` the login is failed with a plain reason; a second click while one runs gets the same answer", async (t) => {
    const { missing, env, claude } = computer(t, { logged: false, loginBody: `sleep 0.2; touch "$(dirname "$0")/session"` });
    const none = await holdLoginOfClaude({ claude: missing, env })();
    assert.equal(none.state, "failed");
    assert.match(none.state === "failed" ? none.reason : "", /not installed/);
    const login = holdLoginOfClaude({ claude, env });
    const [first, second] = await Promise.all([login(), login()]);
    assert.deepEqual(first, { state: "logged-in" });
    assert.deepEqual(second, first);
  });
});
