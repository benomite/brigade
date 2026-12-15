// The GitLab sign-in lent to this computer's git, and the token given to the station (#5769): real git, a blank HOME, a fake `glab`.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { chmodSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";
import { lendTheGitLabSignInToGit } from "../../runtime/src/shared/connection-gitlab.ts";
import { explainGitLabSignInFailure, hasGitLabSignIn, markGitLabSignIn, readTheAccountGitLab, tokenOfGlab, withTheGitLabToken } from "../../runtime/src/shared/connection-gitlab.ts";
import { WITHOUT_POSIX } from "./helpers/posix.ts";

const made: string[] = [];
after(() => made.forEach((dir) => rmSync(dir, { recursive: true, force: true })));

function blankMac() {
  const home = mkdtempSync(join(tmpdir(), "git-sign-in-gitlab-"));
  made.push(home);
  const glab = join(home, "glab");
  writeFileSync(
    glab,
    [
      "#!/bin/sh",
      'if [ "$1 $2" = "auth git-credential" ]; then printf "protocol=https\\nhost=gitlab.com\\nusername=oauth2\\npassword=glpat_app\\n"; exit 0; fi',
      'if [ "$1 $2 $3" = "config get token" ]; then echo glpat_app; exit 0; fi',
      `if [ "$1 $2" = "api user" ]; then echo '{"username":"chef"}'; exit 0; fi`,
      "exit 1",
      "",
    ].join("\n"),
  );
  chmodSync(glab, 0o755);
  const env = { PATH: process.env.PATH, HOME: home, XDG_CONFIG_HOME: join(home, ".config"), GIT_CONFIG_NOSYSTEM: "1" };
  return { home, glab, env };
}
const fill = (env: Record<string, string | undefined>, host: string): string => {
  try {
    return execFileSync("git", ["credential", "fill"], { input: `protocol=https\nhost=${host}\n\n`, env: { ...env, GIT_TERMINAL_PROMPT: "0", GIT_ASKPASS: "false" }, encoding: "utf8", stdio: ["pipe", "pipe", "pipe"] });
  } catch (error) {
    return String((error as { stderr?: string }).stderr);
  }
};

test("git gets the GitLab sign-in for gitlab.com only, once, with no prompt", { skip: WITHOUT_POSIX }, async () => {
  const mac = blankMac();
  assert.match(fill(mac.env, "gitlab.com"), /terminal prompts disabled/);
  assert.deepEqual(await lendTheGitLabSignInToGit({ git: "git", glab: mac.glab, env: mac.env }), { setUp: true });
  assert.match(fill(mac.env, "gitlab.com"), /^password=glpat_app$/m);
  assert.match(fill(mac.env, "github.com"), /terminal prompts disabled/, "github.com is left alone");
  assert.deepEqual(await lendTheGitLabSignInToGit({ git: "git", glab: mac.glab, env: mac.env }), { kept: true });
  assert.equal(readFileSync(join(mac.home, ".gitconfig"), "utf8").match(/glab/g)?.length, 1);
});

test("a git that already answers for gitlab.com is left as it is", { skip: WITHOUT_POSIX }, async () => {
  const mac = blankMac();
  execFileSync("git", ["config", "--global", "credential.https://gitlab.com.helper", "!f() { echo username=me; echo password=own; }; f"], { env: mac.env });
  assert.deepEqual(await lendTheGitLabSignInToGit({ git: "git", glab: mac.glab, env: mac.env }), { kept: true });
  assert.doesNotMatch(readFileSync(join(mac.home, ".gitconfig"), "utf8"), /glab/);
});

test("the token goes to the station only after a sign-in from the app", { skip: WITHOUT_POSIX }, async () => {
  const mac = blankMac();
  const mark = join(mac.home, "state", "gitlab-sign-in");
  const read = tokenOfGlab({ glab: mac.glab, env: mac.env, delayMs: 5_000, signedIn: () => hasGitLabSignIn(mark) });
  assert.equal(await read(), null, "no GitLab project: glab is never asked");
  assert.equal(withTheGitLabToken({ A: "1" }, await read()).GITLAB_TOKEN, undefined);
  markGitLabSignIn(mark);
  assert.equal(await read(), "glpat_app");
  assert.equal(withTheGitLabToken({ A: "1" }, "glpat_app").GITLAB_TOKEN, "glpat_app");
  assert.deepEqual(await readTheAccountGitLab({ glab: mac.glab, env: mac.env }), { login: "chef" });
});

test("a failed or missing GitLab sign-in says so, in GitHub's words", async () => {
  assert.match(explainGitLabSignInFailure("HTTP 503").refus, /GitLab is not answering/);
  assert.match(explainGitLabSignInFailure("dial tcp: no such host").refus, /cannot be reached/);
  assert.match(explainGitLabSignInFailure("access_denied").refus, /refused or cancelled/);
  assert.match(explainGitLabSignInFailure("", "SIGTERM").refus, /stopped/);
  const missing = await readTheAccountGitLab({ glab: "/nonexistent/glab", env: {} });
  assert.ok("refus" in missing && /not installed/.test(missing.refus));
});
