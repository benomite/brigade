// Taking a ticket's work out of its repository (#5217): fetched as from an untrusted repository, under a kitchen-only reference.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fetchTicket, ticketRef } from "../src/ticket-fetch.ts";
import { gitCli, limitOf, type Git } from "../src/worktree-git.ts";
import { ENV_GIT } from "./outils.ts";

const env = { ...ENV_GIT };
const sh = (cwd: string, ...args: string[]) => execFileSync("git", ["-C", cwd, ...args], { env, encoding: "utf8", stdio: "pipe" }).trim();
const PLAIN = ["git", "upload-pack"];

function setup() {
  const root = realpathSync.native(mkdtempSync(join(tmpdir(), "ticket-fetch-")));
  const clone = join(root, "clone"), ticket = join(root, "wt", "7-github");
  sh(root, "init", "-q", "-b", "main", clone);
  writeFileSync(join(clone, "a.txt"), "a\n");
  sh(clone, "add", "-A"); sh(clone, "commit", "-qm", "init");
  // The ticket repository is a foreign one that has the clone's history.
  sh(root, "clone", "-q", clone, ticket);
  sh(ticket, "switch", "-q", "-c", "cook/7-github");
  const calls: { cwd: string; args: string[] }[] = [];
  const real = gitCli(env, clone);
  const git: Git = (cwd, args, input, bytes) => { calls.push({ cwd, args }); return real(cwd, args, input, bytes); };
  const refs = () => sh(clone, "for-each-ref", "--format=%(refname) %(objectname)");
  return { root, clone, ticket, git, calls, refs };
}

test("committed work in a ticket repository arrives under the kitchen-only reference, with its commit", async () => {
  const t = setup();
  writeFileSync(join(t.ticket, "b.txt"), "b\n");
  sh(t.ticket, "add", "-A"); sh(t.ticket, "commit", "-qm", "work");
  const commit = sh(t.ticket, "rev-parse", "HEAD");
  assert.equal(await fetchTicket(t.git, PLAIN, t.clone, t.ticket, "cook/7-github", 7), commit);
  assert.equal(sh(t.clone, "rev-parse", ticketRef(7)), commit);
  assert.equal(sh(t.clone, "show", `${commit}:b.txt`), "b");
  // Nothing else moved: the clone's branch is where it was.
  assert.equal(sh(t.clone, "symbolic-ref", "--short", "HEAD"), "main");
  assert.notEqual(sh(t.clone, "rev-parse", "main"), commit);
});

test("a ticket repository with a malformed object is refused, and the clone is unchanged", async () => {
  const t = setup();
  const before = t.refs();
  const tree = sh(t.ticket, "rev-parse", "HEAD^{tree}");
  // A commit with no author: git writes it only when told not to check.
  const bad = execFileSync("git", ["-C", t.ticket, "hash-object", "-t", "commit", "-w", "--literally", "--stdin"], { env, input: `tree ${tree}\n\nno author\n`, encoding: "utf8" }).trim();
  sh(t.ticket, "update-ref", "refs/heads/cook/7-github", bad);
  await assert.rejects(fetchTicket(t.git, PLAIN, t.clone, t.ticket, "cook/7-github", 7));
  assert.equal(t.refs(), before);
  assert.throws(() => sh(t.clone, "cat-file", "-e", bad));
});

test("a ticket repository with a corrupt object is refused, and the clone is unchanged", async () => {
  const t = setup();
  const before = t.refs();
  writeFileSync(join(t.ticket, "c.txt"), "c\n");
  sh(t.ticket, "add", "-A"); sh(t.ticket, "commit", "-qm", "work");
  const blob = sh(t.ticket, "rev-parse", "HEAD:c.txt");
  // The blob's loose file is cut: upload-pack cannot read it.
  const file = join(t.ticket, ".git", "objects", blob.slice(0, 2), blob.slice(2));
  execFileSync("chmod", ["u+w", file]);
  writeFileSync(file, "garbage");
  await assert.rejects(fetchTicket(t.git, PLAIN, t.clone, t.ticket, "cook/7-github", 7));
  assert.equal(t.refs(), before);
  assert.throws(() => sh(t.clone, "cat-file", "-e", blob));
});

test("other references, hooks and uploadpack settings of the ticket repository change nothing outside the kitchen-only reference", async () => {
  const t = setup();
  writeFileSync(join(t.ticket, "b.txt"), "b\n");
  sh(t.ticket, "add", "-A"); sh(t.ticket, "commit", "-qm", "work");
  const commit = sh(t.ticket, "rev-parse", "HEAD");
  sh(t.ticket, "tag", "v1");
  sh(t.ticket, "update-ref", "refs/heads/main", commit);
  sh(t.ticket, "update-ref", "refs/heads/other", commit);
  sh(t.ticket, "update-ref", "refs/brigade/tickets/9", commit);
  sh(t.ticket, "update-ref", "refs/notes/x", commit);
  const witness = join(t.root, "witness");
  const program = join(t.root, "program.sh");
  writeFileSync(program, `#!/bin/sh\ntouch '${witness}'\n`, { mode: 0o755 });
  mkdirSync(join(t.ticket, ".git", "hooks"), { recursive: true });
  for (const hook of ["post-checkout", "post-merge", "reference-transaction", "pre-auto-gc", "post-update"]) writeFileSync(join(t.ticket, ".git", "hooks", hook), `#!/bin/sh\ntouch '${witness}'\n`, { mode: 0o755 });
  for (const [key, value] of [["uploadpack.packObjectsHook", program], ["uploadpack.hideRefs", "refs/heads/other"], ["uploadpack.allowAnySHA1InWant", "true"], ["core.fsmonitor", program], ["core.hooksPath", join(t.ticket, ".git", "hooks")]] as const) sh(t.ticket, "config", key, value);
  const before = t.refs();
  const got = await fetchTicket(t.git, PLAIN, t.clone, t.ticket, "cook/7-github", 7);
  const after = t.refs();
  const added = after.split("\n").filter((line) => !before.split("\n").includes(line));
  assert.deepEqual(added.map((line) => line.split(" ")[0]), [ticketRef(7)]);
  assert.equal(existsSync(witness), false);
  assert.equal(t.refs().includes("refs/tags/v1"), false);
});

test("the kitchen's git runs in the clone only, never with a ticket folder as cwd or git dir", async () => {
  const t = setup();
  writeFileSync(join(t.ticket, "b.txt"), "b\n");
  sh(t.ticket, "add", "-A"); sh(t.ticket, "commit", "-qm", "work");
  await fetchTicket(t.git, PLAIN, t.clone, t.ticket, "cook/7-github", 7);
  assert.ok(t.calls.length >= 2);
  for (const { cwd, args } of t.calls) {
    assert.equal(cwd, t.clone);
    assert.equal(args.some((arg) => arg === "-C" || arg === "--git-dir" || arg.startsWith("--git-dir=") || arg === "--work-tree"), false);
    // The ticket repository is only ever the source of the fetch.
    if (args.includes("fetch")) assert.equal(args.at(-2), t.ticket); else assert.equal(args.some((arg) => arg.includes(t.ticket)), false);
  }
});

test("the upload-pack side is the one given, and it is the one that gets the ticket repository", async () => {
  const t = setup();
  const log = join(t.root, "log");
  const runner = join(t.root, "runner.sh");
  writeFileSync(runner, `#!/bin/sh\necho "$PWD|$*" >> '${log}'\nexec git upload-pack "$@"\n`, { mode: 0o755 });
  await fetchTicket(t.git, [runner], t.clone, t.ticket, "cook/7-github", 7);
  // Git for Windows' sh writes the path as /c/... with doubled backslashes: only its letters and digits are compared.
  const bare = (path: string) => path.replace(/[^A-Za-z0-9]/g, "");
  assert.ok(bare(readFileSync(log, "utf8").split("|")[1] ?? "").includes(bare(t.ticket).slice(process.platform === "win32" ? 1 : 0)));
});

test("a branch or number the kitchen does not take is refused before git starts", async () => {
  const t = setup();
  for (const branch of ["--upload-pack=x", "a..b", "a b", "x.lock", ""]) await assert.rejects(fetchTicket(t.git, PLAIN, t.clone, t.ticket, branch, 7));
  await assert.rejects(fetchTicket(t.git, PLAIN, t.clone, t.ticket, "cook/7-github", 0));
  await assert.rejects(fetchTicket(t.git, [], t.clone, t.ticket, "cook/7-github", 7));
  assert.equal(t.calls.length, 0);
});

test("a fetch with settings still gets the network time limit", () => {
  const limits = { local: 1, network: 5 };
  assert.equal(limitOf(["-c", "a=b", "fetch"], limits), 5);
  assert.equal(limitOf(["-c", "fetch=b", "status"], limits), 1);
});
