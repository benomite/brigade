// The repair of a worktree git cannot read (#5001), with real git repositories: a fake `act` and `deliver` record what the kitchen says.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { chmodSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, readlinkSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { gitCli } from "../src/kitchen/kitchen.ts";
import type { Issue } from "../src/kitchen/decide.ts";
import { worktreeRepair } from "../src/worktree-repair.ts";

const env = { ...process.env, GIT_AUTHOR_NAME: "t", GIT_AUTHOR_EMAIL: "t@t", GIT_COMMITTER_NAME: "t", GIT_COMMITTER_EMAIL: "t@t" };
const sh = (cwd: string, ...args: string[]) => execFileSync("git", ["-C", cwd, ...args], { env, encoding: "utf8" }).trim();
const REPORT = "Done: the delivery is complete, and every criterion has its test. ".repeat(2);
const issue = { number: 5001, title: "t", labels: [] } as unknown as Issue;

function setup() {
  const root = mkdtempSync(join(tmpdir(), "repair-"));
  const origin = join(root, "origin.git"), clone = join(root, "clone"), wt = join(root, "wt"), state = join(root, "state");
  sh(root, "init", "--bare", "-b", "main", origin);
  sh(root, "clone", "-q", origin, clone);
  writeFileSync(join(clone, "a.txt"), "a\n");
  sh(clone, "add", "-A"); sh(clone, "commit", "-qm", "init"); sh(clone, "push", "-q", "origin", "main");
  sh(clone, "worktree", "add", "-q", "-b", "cook/5001", wt, "origin/main");
  const said = { labels: [] as string[][], comments: [] as string[], delivered: [] as string[], back: [] as string[] };
  const make = (git = gitCli(env, clone)) => worktreeRepair({
    dir: join(state, "repairs"), clone, git, log: () => {},
    act: { labels: async (_n: number, add: string[], remove: string[]) => void said.labels.push([...add, "-", ...remove]), comment: async (_n: number, body: string) => void said.comments.push(body) } as never,
    deliver: async (_i, tree, _b, report) => void said.delivered.push(`${sh(tree, "rev-parse", "HEAD")} ${report.length}`),
    toCook: async (_i, reason) => void said.back.push(reason),
  });
  const commit = (dir: string, name: string) => { writeFileSync(join(dir, name), name); sh(dir, "add", "-A"); sh(dir, "commit", "-qm", name); return sh(dir, "rev-parse", "HEAD"); };
  const breakIt = () => rmSync(join(clone, ".git", "worktrees"), { recursive: true });
  return { root, origin, clone, wt, state, said, make, commit, breakIt, ensure: (repair = make(), finished?: { issue: Issue; base: string; report: string }) => repair.ensure(5001, wt, "cook/5001", "main", finished) };
}

test("a worktree git reads is left alone", async () => {
  const t = setup();
  assert.equal(await t.ensure(), "ok");
  assert.equal(existsSync(join(t.state, "repairs", "5001.json")), false);
});

test("a commit that exists only locally stays on its branch, and the worktree reads again", async () => {
  const t = setup();
  const local = t.commit(t.wt, "local.txt");
  t.breakIt();
  await assert.rejects(async () => sh(t.wt, "status"));
  assert.equal(await t.ensure(), "ok");
  assert.equal(sh(t.clone, "rev-parse", "cook/5001"), local);
  assert.equal(sh(t.wt, "rev-parse", "HEAD"), local);
  assert.equal(sh(t.wt, "branch", "--show-current"), "cook/5001");
  assert.equal(existsSync(`${t.wt}.broken`), false);
});

test("the files the broken folder held, uncommitted, are committed on top of the branch", async () => {
  const t = setup();
  const local = t.commit(t.wt, "local.txt");
  writeFileSync(join(t.wt, "wip.txt"), "wip");
  writeFileSync(join(t.wt, "a.txt"), "changed\n");
  t.breakIt();
  await t.ensure();
  assert.equal(readFileSync(join(t.wt, "wip.txt"), "utf8"), "wip");
  assert.equal(sh(t.wt, "status", "--porcelain"), "");
  assert.equal(sh(t.wt, "rev-parse", "HEAD~1"), local);
  assert.equal(sh(t.wt, "show", "HEAD:a.txt"), "changed");
});

test("with the cook's report, the kept work is delivered with no cook", async () => {
  const t = setup();
  const local = t.commit(t.wt, "local.txt");
  t.breakIt();
  assert.equal(await t.ensure(t.make(), { issue, base: "main", report: REPORT }), "handled");
  assert.deepEqual(t.said.delivered, [`${local} ${REPORT.length}`]);
  assert.deepEqual(t.said.back, []);
});

test("with no report, a cook continues from the commit, only to write it", async () => {
  const t = setup();
  const local = t.commit(t.wt, "local.txt");
  t.breakIt();
  assert.equal(await t.ensure(t.make(), { issue, base: "main", report: "" }), "handled");
  assert.deepEqual(t.said.delivered, []);
  assert.equal(t.said.back.length, 1);
  assert.match(t.said.back[0] as string, new RegExp(`${local}.*only the report`));
  assert.equal(sh(t.clone, "rev-parse", "cook/5001"), local);
});

test("before a cook, a repair with no report says on the ticket what is left to write", async () => {
  const t = setup();
  t.commit(t.wt, "local.txt");
  t.breakIt();
  assert.equal(await t.ensure(), "ok");
  assert.match(t.said.comments.join("\n"), /write only the report/);
});

test("both branches moved: nothing is overwritten, the ticket is parked with both commits named", async () => {
  const t = setup();
  const local = t.commit(t.wt, "local.txt");
  const other = join(t.root, "other");
  sh(t.root, "clone", "-q", t.origin, other);
  sh(other, "checkout", "-q", "-b", "cook/5001", "origin/main");
  const remote = t.commit(other, "remote.txt");
  sh(other, "push", "-q", "origin", "cook/5001");
  sh(t.clone, "fetch", "-q", "origin");
  t.breakIt();
  assert.equal(await t.ensure(t.make(), { issue, base: "main", report: REPORT }), "handled");
  assert.equal(sh(t.clone, "rev-parse", "cook/5001"), local);
  assert.equal(sh(t.clone, "rev-parse", "origin/cook/5001"), remote);
  assert.deepEqual(t.said.labels, [["parked", "-", "taken", "in-pass"]]);
  assert.match(t.said.comments[0] as string, new RegExp(`${local}[\\s\\S]*${remote}`));
  assert.deepEqual(t.said.delivered, []);
  assert.equal(existsSync(t.wt), true);
});

test("a published branch that only the remote moved is taken from the remote, as before", async () => {
  const t = setup();
  const other = join(t.root, "other");
  sh(t.root, "clone", "-q", t.origin, other);
  sh(other, "checkout", "-q", "-b", "cook/5001", "origin/main");
  const remote = t.commit(other, "remote.txt");
  sh(other, "push", "-q", "origin", "cook/5001");
  sh(t.clone, "fetch", "-q", "origin");
  t.breakIt();
  await t.ensure();
  assert.equal(sh(t.wt, "rev-parse", "HEAD"), remote);
});

test("a broken folder older than the published branch never goes back over it: its files stay aside, and the ticket says where (#5016)", async () => {
  const t = setup();
  const other = join(t.root, "other");
  sh(t.root, "clone", "-q", t.origin, other);
  sh(other, "checkout", "-q", "-b", "cook/5001", "origin/main");
  writeFileSync(join(other, "a.txt"), "newer\n");
  const remote = t.commit(other, "remote.txt");
  sh(other, "push", "-q", "origin", "cook/5001");
  sh(t.clone, "fetch", "-q", "origin");
  writeFileSync(join(t.wt, "wip.txt"), "wip");
  t.breakIt();
  assert.equal(await t.ensure(), "ok");
  assert.equal(sh(t.wt, "rev-parse", "HEAD"), remote, "nothing is committed on top");
  assert.equal(sh(t.wt, "status", "--porcelain"), "");
  assert.equal(readFileSync(join(t.wt, "a.txt"), "utf8"), "newer\n");
  const kept = readdirSync(t.root).filter((one) => one.startsWith("wt.broken-"));
  assert.equal(kept.length, 1);
  assert.equal(readFileSync(join(t.root, kept[0]!, "wip.txt"), "utf8"), "wip");
  assert.ok(t.said.comments.some((body) => body.includes(kept[0]!)), t.said.comments.join("\n"));
});

for (const [name, fails] of [["adding the worktree", "worktree"], ["committing the kept files", "commit"]] as const) {
  test(`a restart of the kitchen while ${name} resumes the repair where it stopped`, async () => {
    const t = setup();
    const local = t.commit(t.wt, "local.txt");
    writeFileSync(join(t.wt, "wip.txt"), "wip");
    t.breakIt();
    const real = gitCli(env, t.clone);
    const crashing = worktreeRepair({ dir: join(t.state, "repairs"), clone: t.clone, log: () => {}, act: { comment: async () => "" } as never, deliver: async () => {}, toCook: async () => {}, git: async (cwd, args, input) => { if (args[0] === fails && args[1] !== "--is-ancestor") throw new Error("kitchen stopped"); return real(cwd, args, input); } });
    await assert.rejects(t.ensure(crashing, { issue, base: "main", report: REPORT }), /kitchen stopped/);
    assert.equal(existsSync(join(t.state, "repairs", "5001.json")), true);
    // The new kitchen has no memory but the state folder: the report comes from it.
    assert.equal(await t.ensure(t.make(), { issue, base: "main", report: "" }), "handled");
    assert.equal(sh(t.clone, "rev-parse", "cook/5001"), sh(t.wt, "rev-parse", "HEAD"));
    assert.equal(sh(t.wt, "rev-parse", "HEAD~1"), local);
    assert.equal(readFileSync(join(t.wt, "wip.txt"), "utf8"), "wip");
    assert.equal(t.said.delivered.length, 1);
    assert.equal(readdirSync(join(t.state, "repairs")).length, 0);
  });
}

test("a branch already published, with one more commit only locally, keeps that commit", async () => {
  const t = setup();
  t.commit(t.wt, "one.txt");
  sh(t.wt, "push", "-q", "origin", "cook/5001");
  const local = t.commit(t.wt, "two.txt");
  t.breakIt();
  await t.ensure();
  assert.equal(sh(t.clone, "rev-parse", "cook/5001"), local);
  assert.equal(sh(t.wt, "rev-parse", "HEAD"), local);
});

for (const [name, moved] of [["the remote", "remote"], ["the target", "target"]] as const) {
  test(`a tracked file changed on ${name} is not reverted by the files the broken folder held`, async () => {
    const t = setup();
    const other = join(t.root, "other");
    sh(t.root, "clone", "-q", t.origin, other);
    if (moved === "remote") { sh(other, "checkout", "-q", "-b", "cook/5001", "origin/main"); writeFileSync(join(other, "a.txt"), "published\n"); sh(other, "commit", "-qam", "published"); sh(other, "push", "-q", "origin", "cook/5001"); }
    else { writeFileSync(join(other, "a.txt"), "published\n"); sh(other, "commit", "-qam", "published"); sh(other, "push", "-q", "origin", "main"); }
    sh(t.clone, "fetch", "-q", "origin");
    writeFileSync(join(t.wt, "wip.txt"), "wip");
    t.breakIt();
    await t.ensure();
    assert.equal(readFileSync(join(t.wt, "a.txt"), "utf8"), "published\n");
    assert.equal(existsSync(join(t.wt, "wip.txt")), false, "the new worktree starts elsewhere: the old files stay aside");
    assert.equal(sh(t.wt, "show", "HEAD:a.txt"), "published");
    assert.equal(sh(t.wt, "status", "--porcelain"), "");
    const kept = readdirSync(t.root).filter((one) => one.startsWith("wt.broken-"));
    assert.equal(readFileSync(join(t.root, kept[0]!, "wip.txt"), "utf8"), "wip");
  });
}

test("a review with a local commit and the published branch moved: the ticket is really parked, with both commits in the comment", async () => {
  const t = setup();
  t.commit(t.wt, "one.txt"); sh(t.wt, "push", "-q", "origin", "cook/5001");
  const published = sh(t.wt, "rev-parse", "HEAD");
  sh(t.wt, "reset", "-q", "--hard", "origin/main");
  const local = t.commit(t.wt, "other.txt");
  sh(t.clone, "fetch", "-q");
  assert.equal(await t.make().resetForReview(5001, t.wt, "cook/5001"), "handled");
  assert.deepEqual(t.said.labels, [["parked", "-", "taken", "in-pass"]]);
  assert.equal(t.said.comments.length, 1);
  assert.match(t.said.comments[0] as string, new RegExp(local));
  assert.match(t.said.comments[0] as string, new RegExp(published));
  assert.equal(sh(t.wt, "rev-parse", "HEAD"), local);
});

test("a review with nothing to lose resets and does not park", async () => {
  const t = setup();
  sh(t.wt, "push", "-q", "origin", "cook/5001"); sh(t.clone, "fetch", "-q");
  assert.equal(await t.make().resetForReview(5001, t.wt, "cook/5001"), "ok");
  assert.deepEqual(t.said.labels, []);
  assert.equal(sh(t.wt, "rev-parse", "HEAD"), sh(t.wt, "rev-parse", "origin/cook/5001"));
});

const links = process.platform === "win32" ? { skip: "Windows lets an ordinary account make no link, and keeps no execute permission" } : {};

test("a repair writes only inside the worktree: a link in the new one is replaced, never followed (#5078)", links, async () => {
  const t = setup();
  const outside = join(t.root, "outside");
  mkdirSync(outside);
  writeFileSync(join(outside, "kept.txt"), "kept");
  symlinkSync(outside, join(t.wt, "folder"));
  symlinkSync(join(outside, "kept.txt"), join(t.wt, "file.txt"));
  t.commit(t.wt, "local.txt");
  rmSync(join(t.wt, "folder")); rmSync(join(t.wt, "file.txt"));
  mkdirSync(join(t.wt, "folder"));
  writeFileSync(join(t.wt, "folder", "kept.txt"), "changed");
  writeFileSync(join(t.wt, "folder", "new.txt"), "new");
  writeFileSync(join(t.wt, "file.txt"), "changed");
  t.breakIt();
  assert.equal(await t.ensure(), "ok");
  assert.deepEqual(readdirSync(outside), ["kept.txt"]);
  assert.equal(readFileSync(join(outside, "kept.txt"), "utf8"), "kept");
  assert.equal(sh(t.wt, "show", "HEAD:folder/kept.txt"), "changed");
  assert.equal(sh(t.wt, "show", "HEAD:file.txt"), "changed");
});

test("a repair keeps the links as they are and the execute permission (#5078)", links, async () => {
  const t = setup();
  t.commit(t.wt, "local.txt");
  symlinkSync("a.txt", join(t.wt, "link"));
  writeFileSync(join(t.wt, "run.sh"), "#!/bin/sh\n");
  chmodSync(join(t.wt, "run.sh"), 0o755);
  t.breakIt();
  await t.ensure();
  assert.equal(readlinkSync(join(t.wt, "link")), "a.txt");
  assert.equal(lstatSync(join(t.wt, "run.sh")).mode & 0o111, 0o111);
});

for (const locked of [false, true]) test(`a worktree whose entry names another folder${locked ? ", locked" : ""} is repaired, with no unpublished commit (#5078)`, async () => {
  const t = setup();
  const entry = join(t.clone, ".git", "worktrees", "wt");
  writeFileSync(join(t.wt, "wip.txt"), "wip");
  writeFileSync(join(entry, "gitdir"), `${join(t.clone, "elsewhere", ".git")}\n`);
  mkdirSync(join(t.clone, "elsewhere", ".git"), { recursive: true });
  if (locked) writeFileSync(join(entry, "locked"), "");
  assert.equal(await t.ensure(), "ok");
  assert.equal(sh(t.wt, "branch", "--show-current"), "cook/5001");
  assert.equal(sh(t.wt, "show", "HEAD:wip.txt"), "wip");
});

test("a submodule replaced by a file in the broken folder does not stop the repair (#5078)", async () => {
  const t = setup();
  sh(t.wt, "update-index", "--add", "--cacheinfo", `160000,${"1".repeat(40)},sub`);
  sh(t.wt, "commit", "-qm", "sub");
  rmSync(join(t.wt, "sub"), { recursive: true, force: true });
  writeFileSync(join(t.wt, "sub"), "a file now");
  t.breakIt();
  assert.equal(await t.ensure(), "ok");
  assert.equal(existsSync(join(t.state, "repairs", "5001.json")), false);
});

test("a repair never deletes a folder outside the worktrees' folder, even one that claims to be a worktree (#5078)", async () => {
  for (const name of ["wt", "other"]) {
    const t = setup();
    const outside = join(t.root, "far", "outside"), entry = join(t.clone, ".git", "worktrees", name);
    if (name === "other") {
      sh(t.wt, "checkout", "-q", "--detach");
      sh(t.clone, "worktree", "add", "-q", join(t.root, "other"), "cook/5001");
      rmSync(join(t.root, "other"), { recursive: true });
      t.breakIt = () => rmSync(join(t.clone, ".git", "worktrees", "wt"), { recursive: true });
    } else t.breakIt = () => {};
    mkdirSync(outside, { recursive: true });
    writeFileSync(join(outside, "kept.txt"), "kept");
    writeFileSync(join(outside, ".git"), `gitdir: ${entry}\n`);
    writeFileSync(join(entry, "gitdir"), `${join(outside, ".git")}\n`);
    t.breakIt();
    assert.equal(await t.ensure(), "ok", name);
    assert.equal(readFileSync(join(outside, "kept.txt"), "utf8"), "kept", name);
    assert.equal(sh(t.wt, "branch", "--show-current"), "cook/5001", name);
  }
});

test("a worktree whose entry holds a link is repaired, and its files are kept (#5078)", links, async () => {
  const t = setup();
  const outside = join(t.root, "outside");
  writeFileSync(outside, "kept");
  writeFileSync(join(t.wt, "wip.txt"), "wip");
  symlinkSync(outside, join(t.clone, ".git", "worktrees", "wt", "COMMIT_EDITMSG"));
  assert.equal(await t.ensure(), "ok");
  assert.equal(readFileSync(outside, "utf8"), "kept");
  assert.equal(sh(t.wt, "show", "HEAD:wip.txt"), "wip");
});
