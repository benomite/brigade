// A project's lock (#5149): `refs/brigade/station` on GitHub, read with `ls-remote` and moved with a lease on the exact
// commit that was read. Of two stations that take a free lock at once, one gets it; an old view changes nothing; nothing
// deletes it; and a lock that cannot be read is never taken for a free one.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { cpSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { LOCK_REF, markOf, moveLock, readLock, STOPPED } from "../../src/lock/lock.ts";
import { gitCli, timedOut, Undecided, GitTimeout, unlessTimedOut } from "../../src/shared/worktree-git.ts";
import { depotGit, ENV_GIT, git, repertoireTemporaire } from "../outils.ts";

const A = "a".repeat(32), B = "b".repeat(32);
const kitchenGit = (clone: string) => gitCli(ENV_GIT, clone);
// What the origin itself holds, read there.
const onOrigin = (origin: string) => git(origin, "for-each-ref", "--format=%(objectname) %(refname)", "refs/brigade/");

// A project with two stations: each has its own clone of one origin.
function twoStations(t: Parameters<typeof repertoireTemporaire>[0]) {
  const { origine: origin, clone } = depotGit(t);
  const other = join(repertoireTemporaire(t), "clone");
  cpSync(clone, other, { recursive: true });
  return { origin, one: { clone, git: kitchenGit(clone) }, two: { clone: other, git: kitchenGit(other) } };
}

test("every machine computes the same commit", (t) => {
  for (const [what, config] of [["a new repository", []], ["a repository with i18n.commitEncoding=latin1", [["i18n.commitEncoding", "latin1"]]]] as const) {
    const repo = repertoireTemporaire(t);
    git(repo, "init", "-q");
    for (const [key, value] of config) git(repo, "config", key, value);
    for (const holder of [A, STOPPED]) {
      const content = `tree 4b825dc642cb6eb9a060e54bf8d69288fbee4904\nauthor brigade <brigade@localhost> 1000000000 +0000\ncommitter brigade <brigade@localhost> 1000000000 +0000\n\nbrigade station ${holder}\n`;
      const printed = execGit(repo, ["hash-object", "-t", "commit", "--stdin"], content);
      assert.equal(markOf(holder), printed, `${what}, ${holder}`);
    }
  }
  assert.notEqual(markOf(A), markOf(B));
});

test("the commit a station pushes is its mark, in a repository with i18n.commitEncoding=latin1 too", async (t) => {
  const { origin, one } = twoStations(t);
  git(one.clone, "config", "i18n.commitEncoding", "latin1");
  assert.equal(await moveLock(one.git, one.clone, null, A), "moved");
  assert.equal(onOrigin(origin), `${markOf(A)} ${LOCK_REF}`);
  assert.equal(git(origin, "cat-file", "-p", markOf(A)).split("\n").at(-1), `brigade station ${A}`);
});

test("a free lock is taken by only one station, 20 times out of 20", async (t) => {
  const { origin, one, two } = twoStations(t);
  for (let round = 0; round < 20; round++) {
    // The test's own reset, done in the origin: no gesture of the lock deletes it.
    if (round > 0) git(origin, "update-ref", "-d", LOCK_REF);
    const said = await Promise.all([moveLock(one.git, one.clone, null, A), moveLock(two.git, two.clone, null, B)]);
    assert.equal(said.filter((one) => one === "moved").length, 1, `round ${round}: ${said.join(", ")}`);
    assert.equal(said.filter((one) => one === "changed").length, 1, `round ${round}: ${said.join(", ")}`);
    const winner = said[0] === "moved" ? A : B;
    assert.equal(await readLock(round % 2 === 0 ? one.git : two.git, round % 2 === 0 ? one.clone : two.clone), markOf(winner), `round ${round}`);
  }
});

test("an old view changes nothing", async (t) => {
  const { origin, one, two } = twoStations(t);
  assert.equal(await moveLock(one.git, one.clone, null, A), "moved");
  // Two seeing the lock free is an old view now.
  assert.equal(await moveLock(two.git, two.clone, null, B), "changed");
  assert.equal(onOrigin(origin), `${markOf(A)} ${LOCK_REF}`);
  // The lock changed holders and came back: a view of the time in between is old too.
  assert.equal(await moveLock(one.git, one.clone, markOf(A), STOPPED), "moved");
  const between = markOf(STOPPED);
  assert.equal(await moveLock(one.git, one.clone, between, A), "moved");
  assert.equal(await moveLock(two.git, two.clone, between, B), "changed");
  assert.equal(onOrigin(origin), `${markOf(A)} ${LOCK_REF}`);
});

test("the lock passes straight from one station to another, and to stopped", async (t) => {
  const { origin, one, two } = twoStations(t);
  assert.equal(await moveLock(one.git, one.clone, null, A), "moved");
  assert.equal(await moveLock(one.git, one.clone, markOf(A), B), "moved");
  assert.equal(await readLock(two.git, two.clone), markOf(B));
  assert.equal(await moveLock(two.git, two.clone, markOf(B), STOPPED), "moved");
  assert.equal(await readLock(one.git, one.clone), markOf(STOPPED));
  assert.equal(onOrigin(origin), `${markOf(STOPPED)} ${LOCK_REF}`);
});

test("nothing can delete the lock", async (t) => {
  const { origin, one } = twoStations(t);
  assert.equal(await moveLock(one.git, one.clone, null, A), "moved");
  const pushes: string[][] = [];
  const watched = (cwd: string, args: string[], input?: string) => (args[0] === "push" && pushes.push(args), one.git(cwd, args, input));
  for (const holder of ["", " ", "A".repeat(32), "a".repeat(31), "a".repeat(64), "Stopped", "stopped\n", `${A}\n`, `:${LOCK_REF}`]) {
    assert.throws(() => markOf(holder), /the lock's holder must be a station ID or "stopped"/, JSON.stringify(holder));
    await assert.rejects(moveLock(watched, one.clone, markOf(A), holder), /the lock's holder must be/, JSON.stringify(holder));
  }
  for (const from of ["", " ", "0".repeat(39), markOf(A).toUpperCase(), `${markOf(A)}:`]) await assert.rejects(moveLock(watched, one.clone, from, B), /the lock's last reading must be a commit/, JSON.stringify(from));
  assert.deepEqual(pushes, [], "no push is tried");
  assert.equal(git(one.clone, "ls-remote", "origin", LOCK_REF), `${markOf(A)}\t${LOCK_REF}`);
  assert.equal(onOrigin(origin), `${markOf(A)} ${LOCK_REF}`);
});

test("a refused push with an unchanged lock is an error, not a move", { skip: process.platform === "win32" && "skipped on win32: the hook is a shell script" }, async (t) => {
  const { origin, one, two } = twoStations(t);
  const refuse = () => {
    mkdirSync(join(origin, "hooks"), { recursive: true });
    writeFileSync(join(origin, "hooks", "pre-receive"), `#!/bin/sh\necho "refs/brigade/ is not allowed here" >&2\nexit 1\n`, { mode: 0o755 });
  };
  refuse();
  await assert.rejects(moveLock(one.git, one.clone, null, A), /pre-receive hook declined/);
  assert.equal(await readLock(one.git, one.clone), null, "still free, and never taken for held");
  assert.equal(onOrigin(origin), "");
  // Refused once it exists: the lock stays where it was.
  writeFileSync(join(origin, "hooks", "pre-receive"), "#!/bin/sh\nexit 0\n", { mode: 0o755 });
  assert.equal(await moveLock(two.git, two.clone, null, B), "moved");
  refuse();
  await assert.rejects(moveLock(two.git, two.clone, markOf(B), A), /pre-receive hook declined/);
  assert.equal(await readLock(one.git, one.clone), markOf(B));
});

test("a lock that cannot be read is never taken for a free one", async (t) => {
  const { one } = twoStations(t);
  git(one.clone, "remote", "set-url", "origin", join(repertoireTemporaire(t), "gone.git").replaceAll("\\", "/"));
  await assert.rejects(readLock(one.git, one.clone), /^Error: git ls-remote/);
  // Nor moved: the lease's reading cannot be checked, so no move is said.
  await assert.rejects(moveLock(one.git, one.clone, null, A));
  // A time limit says nothing either: it is undecided.
  const stopped = (cwd: string, args: string[], input?: string) => (args[0] === "ls-remote" ? Promise.reject(new GitTimeout("git ls-remote: stopped after 600 s, its time limit")) : one.git(cwd, args, input));
  await assert.rejects(readLock(stopped, one.clone), GitTimeout);
});

test("an answer from GitHub that cannot be read, or from a SHA-256 repository, is an error", async () => {
  const answering = (said: string) => async () => said;
  await assert.rejects(readLock(answering(`${"f".repeat(64)}\tHEAD\n`), "x"), /SHA-256/);
  await assert.rejects(readLock(answering(`${"f".repeat(64)}\t${LOCK_REF}\n`), "x"), /SHA-256/);
  await assert.rejects(readLock(answering(`nonsense\t${LOCK_REF}\n`), "x"), /cannot be read/);
  await assert.rejects(readLock(answering(`${markOf(A)}\t${LOCK_REF}\n${markOf(B)}\t${LOCK_REF}\n`), "x"), /cannot be read/);
  assert.equal(await readLock(answering(`${"1".repeat(40)}\tHEAD\n${markOf(A)}\trefs/x/${LOCK_REF}\n`), "x"), null, "only the exact name counts");
  assert.equal(await readLock(answering(`${"1".repeat(40)}\tHEAD\n${markOf(A)}\t${LOCK_REF}\n`), "x"), markOf(A));
});

test("a local reference does not count", async (t) => {
  const { one, two } = twoStations(t);
  git(one.clone, "update-ref", LOCK_REF, "HEAD");
  assert.equal(await readLock(one.git, one.clone), null);
  assert.equal(await moveLock(two.git, two.clone, null, B), "moved");
  git(one.clone, "update-ref", LOCK_REF, "HEAD");
  assert.equal(await readLock(one.git, one.clone), markOf(B));
});

test("a time limit and every other undecided failure are thrown again where a failure is taken for an answer", () => {
  assert.ok(new GitTimeout("x") instanceof Undecided);
  assert.equal(timedOut(new GitTimeout("x")), true);
  assert.equal(timedOut(new Undecided("x")), true);
  assert.equal(timedOut(new Error("x")), false);
  assert.throws(() => unlessTimedOut(() => false)(new Undecided("no lock")), Undecided);
  assert.equal(unlessTimedOut(() => false)(new Error("refused")), false);
});

function execGit(cwd: string, args: string[], input: string): string {
  return execFileSync("git", args, { cwd, env: ENV_GIT, input, encoding: "utf8" }).trim();
}
