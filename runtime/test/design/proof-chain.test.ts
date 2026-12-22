// The proof chain end to end, as the pass runs it on a box (#6248): the proof-run.ts of the station package (built by construire.ts, so a file
// the package does not carry fails here as on the box), the real enclosure, the project's setup, npm through a gate to the registry, the real
// xvfb-run, and a tool that draws with a real browser (proof-chain/tools/capture/draw.mjs), on a sample project of npm workspaces whose
// workspace has its own node_modules: the base's folder, then a delivery's. A failure names the step that broke.
import assert from "node:assert/strict";
import { execFile, execFileSync, spawnSync } from "node:child_process";
import { chmodSync, cpSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { pathToFileURL } from "node:url";
import type { proofRun } from "../../src/bac-a-sable/proof-run.ts";
import type { ouvrirPorte } from "../../src/porte.ts";
import type { reviewRepos } from "../../src/review-repo.ts";

const RUNTIME = join(import.meta.dirname, "..", ".."), SAMPLE = join(import.meta.dirname, "proof-chain");
const works = (bin: string, args: string[]) => spawnSync(bin, args, { stdio: "ignore" }).status === 0;
const lacking = process.platform !== "linux" || process.arch !== "x64" ? "the sample tool's Chromium is for Linux x64"
  : !works("/usr/bin/bwrap", ["--ro-bind", "/", "/", "true"]) ? "bubblewrap does not run here"
  : !works("sh", ["-c", "command -v xvfb-run && command -v Xvfb"]) ? "xvfb-run is not installed"
  : !works("dpkg-deb", ["--version"]) ? "dpkg-deb is missing, so the station package cannot be built" : null;
// On the CI's Linux runners the chain always runs: a missing piece fails there, never skips.
const skip = lacking !== null && (process.platform !== "linux" || process.env.CI !== "true") && `skipped: ${lacking}`;

// The step a failure belongs to: the tool says its own first (draw.mjs), the pass says the others in its own words.
function stepOf(said: string): string {
  const own = /\b(dependencies|display|fonts|modules): /.exec(said)?.[1];
  if (own !== undefined) return own;
  if (/^preparing the folder failed|has a worktree setup/.test(said)) return "setup";
  if (/^installing the dependencies|need their dependencies|outside the hosts/.test(said)) return "dependencies";
  if (/display/i.test(said)) return "display";
  return /ERR_MODULE_NOT_FOUND|Cannot find (?:module|package)/.test(said) ? "modules" : "tool";
}

// The station package, built from this checkout and unpacked: the modules the box runs, with only what the package carries beside them.
async function stationPackage(root: string) {
  const node = join(root, "node");
  writeFileSync(node, `#!/bin/sh\necho ${process.version}\n`);
  chmodSync(node, 0o755);
  execFileSync(process.execPath, [join(RUNTIME, "paquet", "construire.ts"), "--repo", "acme/brigade", "--maintainer", "Test <test@example.org>", "--version", "1.0.0", "--node", node, "--sortie", join(root, "deb")], { stdio: "pipe" });
  execFileSync("dpkg-deb", ["-x", join(root, "deb", readdirSync(join(root, "deb"))[0] as string), join(root, "station")]);
  const load = (file: string) => import(pathToFileURL(join(root, "station", "usr", "lib", "brigade-station", "runtime", "src", file)).href);
  const [run, repos, gates] = await Promise.all([load("bac-a-sable/proof-run.ts"), load("review-repo.ts"), load("porte.ts")]);
  return { proofRun: run.proofRun as typeof proofRun, reviewRepos: repos.reviewRepos as typeof reviewRepos, ouvrirPorte: gates.ouvrirPorte as typeof ouvrirPorte };
}

// The sample project on its origin, its base on `main` and a delivery on `cook/7` that changes the label the screen shows, and the kitchen's clone of it.
function sampleProject(root: string): string {
  const work = join(root, "work"), clone = join(root, "depot"), git = (cwd: string, ...args: string[]) => execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@t", ...args], { cwd, stdio: "pipe" });
  cpSync(SAMPLE, work, { recursive: true, filter: (from) => !from.includes("node_modules") });
  mkdirSync(join(work, ".claude", "brigade"), { recursive: true });
  renameSync(join(work, "setup.sh"), join(work, ".claude", "brigade", "worktree-setup.sh"));
  writeFileSync(join(work, ".gitignore"), "node_modules/\n.brigade-proof/\n");
  git(work, "init", "-q", "-b", "main");
  git(work, "add", "-A");
  git(work, "commit", "-qm", "base");
  git(work, "checkout", "-qb", "cook/7");
  const ui = join(work, "app", "packages", "ui", "index.js");
  writeFileSync(ui, readFileSync(ui, "utf8").replace("`Brigade ", "`Brigade kitchen "));
  git(work, "commit", "-qam", "delivery");
  git(root, "clone", "-q", "--bare", work, "origin.git");
  git(root, "clone", "-q", join(root, "origin.git"), clone);
  return clone;
}

test("the proof chain draws the base and a delivery of an npm workspaces project with nested node_modules, as on a box (#6248)", { skip, timeout: 300_000 }, async (t) => {
  assert.equal(lacking, null, `the proof chain failed at its setup step: ${lacking}`);
  const root = realpathSync(mkdtempSync(join(tmpdir(), "proof-chain-")));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const clone = sampleProject(root), station = await stationPackage(root);
  const git = (cwd: string, args: string[]) => new Promise<string>((done, failed) => execFile("git", ["-C", cwd, ...args], (error, out) => (error ? failed(error) : done(out))));
  const reviews = station.reviewRepos({ git, clone, worktrees: join(root, "worktrees") });
  const base = await reviews.kitchenFolder(7, "main"), head = await reviews.open(7, "cook/7");
  const tool = { name: "capture", command: "tools/capture/draw.sh", hosts: [], capability: "navigateur-headless" };
  const npm = { name: "npm-install", command: ".claude/brigade/worktree-setup.sh", hosts: ["registry.npmjs.org"] };
  // The base reaches the registry: through the project's gate on a station whose service reaches only localhost (#6229), else through one the pass opens.
  // The delivery does not: its package files are the base's, so it runs on the modules the base's folder has (#6238), whatever its own setup could fetch.
  const own = /^http:\/\/127\.0\.0\.1:(\d+)\/?$/.exec(process.env.HTTPS_PROXY ?? "")?.[1], closed = await station.ouvrirPorte({ port: 0, projet: "sample", regles: () => [] });
  try {
    for (const [side, folder, gate] of [["base", base, own === undefined ? null : Number(own)], ["delivery", head, closed.port]] as const) {
      const said = await station.proofRun(clone, { PATH: process.env.PATH }, "linux", () => gate)(folder, tool, npm, { from: base, issue: 7 }).catch((error: Error) => error.message);
      assert.equal(said, null, `the proof chain failed at its ${stepOf(said ?? "")} step, on the ${side}: ${said}`);
    }
  } finally {
    await closed.fermer();
  }
  const [before, after] = [base, head].map((folder) => readFileSync(join(folder, ".brigade-proof", "home.png")));
  assert.equal(before?.subarray(1, 4).toString(), "PNG");
  assert.notDeepEqual(before, after, "the delivery's label shows on its screen");
});
