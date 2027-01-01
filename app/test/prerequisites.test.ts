// The newcomer's prerequisites (prerequisites.ts): `git`, `gh` and every engine this computer offers read at once, each missing
// piece with its action; and the Claude Code log in the app runs itself. The stand-ins are fake `git`, `gh`, `claude` and `codex` programs.
import assert from "node:assert/strict";
import { chmodSync, existsSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, test, type TestContext } from "node:test";
import { checkThePrerequisites, holdLoginOfClaude, PAGE_OF_GH, PAGE_OF_GIT, PAGE_OF_GLAB, refusalWithoutGlab } from "../src/prerequisites.ts";
import { PAGE_OF_CLAUDE } from "../src/engine/here.ts";
import type { Prerequisites } from "../src/vue/bridge.d.ts";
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
  const env = { ...process.env, BRIGADE_CODEX_BIN: missing, BRIGADE_ANTHROPIC_API_KEY_FILE: "" };
  type Over = Partial<{ git: string; gh: string; glab: string; claude: string; env: NodeJS.ProcessEnv; endpointSaved: boolean; platform: NodeJS.Platform; lacks: (id: string) => string | null; engine: string }>;
  const check = ({ claude: engineClaude = claude, env: engineEnv = env, endpointSaved = false, platform = "linux", lacks = () => null, engine = "claude-subscription", ...over }: Over = {}) =>
    checkThePrerequisites({ git, gh, env, ...over, engines: { claude: engineClaude, env: engineEnv, endpointSaved, lacks, platform }, engine });
  return { directory, git, gh, claude, missing, env, check };
}
const engineOf = (read: Prerequisites, id: string) => read.engines.find((one) => one.id === id);

describe("the GitLab CLI, needed only by a project on GitLab", { skip: WITHOUT_POSIX }, () => {
  test("not asked without a GitLab project; asked, ready when signed in, signed-out or missing otherwise", async (t) => {
    const { directory, check } = computer(t);
    assert.deepEqual((await check()).items.map((item) => item.id), ["git", "gh"]);
    const ready = program(directory, "glab", `exit 0`);
    const asked = await check({ glab: ready });
    assert.deepEqual(asked.items.map(({ id, state }) => [id, state]), [["git", "ready"], ["gh", "ready"], ["glab", "ready"]]);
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
      [["git", "ready"], ["gh", "ready"]],
    );
    assert.equal(engineOf(result, "claude-subscription")?.state, "ready");
    assert.equal(result.items.find((item) => item.id === "gh")?.login, "chef");
  });

  test("any engine this computer offers is enough: Claude missing, Codex signed in, the newcomer is ready on Codex", async (t) => {
    const { directory, check, missing, env } = computer(t, { logged: false });
    const signed = join(directory, "codex-session");
    const codex = program(directory, "codex", `[ "$1 $2" = "login status" ] && [ -e "${signed}" ]`);
    const onCodex = { ...env, BRIGADE_CODEX_BIN: codex };
    const out = await check({ claude: missing, env: onCodex });
    assert.equal(out.ready, false, "no engine ready, nothing goes on");
    assert.deepEqual(out.engines.map(({ id, state }) => [id, state]), [["claude-subscription", "missing"], ["claude-api-key", "missing"], ["codex", "signed-out"], ["endpoint", "not-set"]]);
    assert.equal(engineOf(out, "codex")?.action?.kind, "words");
    writeFileSync(signed, "");
    const ready = await check({ claude: missing, env: onCodex });
    assert.equal(ready.ready, true);
    assert.equal(engineOf(ready, "codex")?.state, "ready");
  });

  test("a platform that cannot supply an engine's safeguards does not offer it: a Mac lists the Claude engines only", async (t) => {
    const onAMac = await computer(t).check({ platform: "darwin" });
    assert.deepEqual(onAMac.engines.map(({ id }) => id), ["claude-subscription", "claude-api-key"]);
  });

  test("Codex too old for its safeguards says what it lacks and is not ready", async (t) => {
    const { directory, check, env, missing } = computer(t, { logged: false });
    const codex = program(directory, "codex", "exit 0");
    const read = await check({ claude: missing, env: { ...env, BRIGADE_CODEX_BIN: codex }, lacks: (id) => (id === "codex" ? "engine Codex cannot supply the safeguard" : null) });
    assert.deepEqual([engineOf(read, "codex")?.state, engineOf(read, "codex")?.action], ["unknown", { kind: "words", words: "engine Codex cannot supply the safeguard" }]);
  });

  test("the Claude API key is ready once its file holds a key, and says how to set it until then", async (t) => {
    const { directory, check, env, missing } = computer(t, { logged: false });
    const unset = engineOf(await check(), "claude-api-key");
    assert.equal(unset?.state, "not-set");
    assert.match(unset?.action?.kind === "words" ? unset.action.words : "", /BRIGADE_ANTHROPIC_API_KEY_FILE/);
    const file = join(directory, "anthropic-key");
    writeFileSync(file, "sk-ant-test\n");
    const set = await check({ env: { ...env, BRIGADE_ANTHROPIC_API_KEY_FILE: file } });
    assert.equal(engineOf(set, "claude-api-key")?.state, "ready");
    assert.equal(set.ready, true, "Claude logged out, the API key is enough");
    assert.equal(engineOf(await check({ claude: missing, env: { ...env, BRIGADE_ANTHROPIC_API_KEY_FILE: file } }), "claude-api-key")?.state, "missing");
  });

  test("the model endpoint asks its address in place until one answered and was saved, then is ready", async (t) => {
    const { directory, check, env } = computer(t, { logged: false });
    const onCodexCli = { ...env, BRIGADE_CODEX_BIN: program(directory, "codex", "exit 1") };
    assert.deepEqual(engineOf(await check({ env: onCodexCli }), "endpoint"), { id: "endpoint", name: "Model endpoint", state: "not-set", action: { kind: "endpoint" } });
    const saved = await check({ env: onCodexCli, endpointSaved: true, engine: "endpoint" });
    assert.deepEqual([engineOf(saved, "endpoint")?.state, saved.engine, saved.ready], ["ready", "endpoint", true]);
  });

  test("Claude logged out: its engine offers the log in action, and the others stay ready", async (t) => {
    const result = await computer(t, { logged: false }).check();
    assert.equal(result.ready, false);
    const claude = engineOf(result, "claude-subscription");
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
      [...result.items, ...result.engines.slice(0, 1)].map(({ id, state, action }) => [id, state, action?.kind === "install" ? action.page : undefined]),
      [["git", "missing", PAGE_OF_GIT], ["gh", "missing", PAGE_OF_GH], ["claude-subscription", "missing", PAGE_OF_CLAUDE]],
    );
    assert.equal(result.ready, false);
  });
});

describe("the Claude Code log in the app runs itself", { skip: WITHOUT_POSIX }, () => {
  test("a login that succeeds leaves the check green on the next call", async (t) => {
    const { check, claude, env } = computer(t, { logged: false });
    assert.equal(engineOf(await check(), "claude-subscription")?.state, "signed-out");
    assert.deepEqual(await holdLoginOfClaude({ claude, env })(), { state: "logged-in" });
    const after = await check();
    assert.equal(engineOf(after, "claude-subscription")?.state, "ready");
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
