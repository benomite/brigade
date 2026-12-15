// The app's GitHub sign-in lent to this computer's git (#5636): on a blank Mac, the kitchen's fetch and push of the demo ticket
// failed with « could not read Username for 'https://github.com': terminal prompts disabled ». Played with the real git, a
// blank HOME, and a fake `gh` that does what `gh auth setup-git` does.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { chmodSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";
import { lendTheSignInToGit } from "../src/account/git-sign-in.ts";
import { WITHOUT_POSIX } from "./helpers/posix.ts";

const made: string[] = [];
after(() => made.forEach((dir) => rmSync(dir, { recursive: true, force: true })));

// A Mac with no `~/.gitconfig` and no system helper, and a `gh` signed in (or not) by the app.
function blankMac(signedIn = true) {
  const home = mkdtempSync(join(tmpdir(), "git-sign-in-"));
  made.push(home);
  const gh = join(home, "gh");
  const calls = join(home, "gh-calls");
  writeFileSync(
    gh,
    [
      "#!/bin/sh",
      `echo "$*" >> '${calls}'`,
      'if [ "$1 $2" = "auth setup-git" ]; then',
      signedIn ? "" : "  echo 'You are not logged into any GitHub hosts. To log in, run: gh auth login' >&2; exit 1",
      '  git config --global --replace-all credential.https://github.com.helper "" &&',
      `  git config --global --add credential.https://github.com.helper "!'${gh}' auth git-credential"; exit $?`,
      "fi",
      'if [ "$1 $2 $3" = "auth git-credential get" ]; then printf "protocol=https\\nhost=github.com\\nusername=x-access-token\\npassword=gho_app\\n"; exit 0; fi',
      "exit 1",
      "",
    ].join("\n"),
  );
  chmodSync(gh, 0o755);
  const env = { PATH: process.env.PATH, HOME: home, XDG_CONFIG_HOME: join(home, ".config"), GIT_CONFIG_NOSYSTEM: "1" };
  return { home, gh, env, calls: () => (existsSync(calls) ? readFileSync(calls, "utf8").trim().split("\n") : []) };
}

// What the kitchen's git does before a fetch or a push of github.com, with no prompt (runtime/src/shared/sans-invite.ts).
const credentialsOfGit = (env: Record<string, string | undefined>): string => {
  try {
    return execFileSync("git", ["credential", "fill"], { input: "protocol=https\nhost=github.com\n\n", env: { ...env, GIT_TERMINAL_PROMPT: "0", GIT_ASKPASS: "false" }, encoding: "utf8", stdio: ["pipe", "pipe", "pipe"] });
  } catch (error) {
    return String((error as { stderr?: string }).stderr);
  }
};

test("on a blank Mac, git gets the app's GitHub sign-in, with no prompt and no command typed", { skip: WITHOUT_POSIX }, async () => {
  const mac = blankMac();
  assert.match(credentialsOfGit(mac.env), /could not read Username for 'https:\/\/github.com': terminal prompts disabled/);
  assert.deepEqual(await lendTheSignInToGit({ git: "git", gh: mac.gh, env: mac.env }), { setUp: true });
  assert.match(credentialsOfGit(mac.env), /^password=gho_app$/m);
  assert.deepEqual(mac.calls(), ["auth setup-git --hostname github.com", "auth git-credential get"]);
  // Lent once: the next project finds git's credentials and changes nothing.
  assert.deepEqual(await lendTheSignInToGit({ git: "git", gh: mac.gh, env: mac.env }), { kept: true });
  assert.equal(mac.calls().filter((call) => call.startsWith("auth setup-git")).length, 1);
});

test("a Mac where git already has its own credentials keeps them unchanged", { skip: WITHOUT_POSIX }, async () => {
  const mac = blankMac();
  const own = '[user]\n\tname = Chef\n[credential]\n\thelper = "!f() { echo username=chef; echo password=own; }; f"\n';
  writeFileSync(join(mac.home, ".gitconfig"), own);
  assert.deepEqual(await lendTheSignInToGit({ git: "git", gh: mac.gh, env: mac.env }), { kept: true });
  assert.equal(readFileSync(join(mac.home, ".gitconfig"), "utf8"), own);
  assert.deepEqual(mac.calls(), []);
  assert.match(credentialsOfGit(mac.env), /^password=own$/m);
});

test("a gh that is not signed in leaves git as it was, and says to sign in from the app, with no command to type", { skip: WITHOUT_POSIX }, async () => {
  const mac = blankMac(false);
  const lent = await lendTheSignInToGit({ git: "git", gh: mac.gh, env: mac.env });
  assert.ok("refus" in lent, JSON.stringify(lent));
  assert.equal(lent.refus, "git on this computer cannot use your GitHub sign-in: choose Sign in to GitHub in the app, then try again");
  assert.match(lent.detail ?? "", /not logged into any GitHub hosts/);
  assert.equal(existsSync(join(mac.home, ".gitconfig")), false);
});

test("a missing gh is named", async () => {
  const lent = await lendTheSignInToGit({ git: "git", gh: join(tmpdir(), "no-such-gh-here"), env: { PATH: process.env.PATH, HOME: blankMac().home, GIT_CONFIG_NOSYSTEM: "1" } });
  assert.ok("refus" in lent && /is not installed on this computer/.test(lent.refus), JSON.stringify(lent));
});
