// The scenarios of a ticket are held back from its cook (#6736): under the kitchen's state folder, which every enclosure hides, on every station platform.
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, realpathSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { partitionConfig } from "../src/launch/partition.ts";
import { seatbeltRefusal } from "../src/launch/ticket-git.ts";
import { ticketSandbox } from "../src/launch/ticket-sandbox.ts";
import { ENV_GIT } from "./outils.ts";

const mac = process.platform === "darwin";
const usable = mac ? seatbeltRefusal("/usr/bin/sandbox-exec") === null
  : process.platform === "linux" && existsSync("/usr/bin/bwrap") && (() => { try { execFileSync("/usr/bin/bwrap", ["--ro-bind", "/", "/", "true"], { stdio: "ignore" }); return true; } catch { return false; } })();
const posix = { skip: process.platform === "win32" ? "builds POSIX paths" : false };
const sh = (cwd: string, ...args: string[]) => execFileSync("git", ["-C", cwd, ...args], { env: ENV_GIT, encoding: "utf8", stdio: "pipe" }).trim();

function station() {
  const root = realpathSync.native(mkdtempSync(join(tmpdir(), "scenarios-hidden-")));
  const stationDir = join(root, "station"), clone = join(stationDir, "project", "depot"), dir = join(root, "wt", "6736"), home = join(root, "home");
  mkdirSync(join(stationDir, "project"), { recursive: true });
  sh(root, "init", "-q", "-b", "main", clone);
  writeFileSync(join(clone, "a.txt"), "a\n");
  sh(clone, "add", "-A"); sh(clone, "-c", "user.email=s@s", "-c", "user.name=s", "commit", "-qm", "init");
  sh(root, "init", "-q", "-b", "main", dir);
  writeFileSync(join(dir, ".git", "objects", "info", "alternates"), join(clone, ".git", "objects") + "\n");
  sh(dir, "update-ref", "refs/heads/main", sh(clone, "rev-parse", "HEAD"));
  sh(dir, "reset", "-q", "--hard", "main");
  const state = join(stationDir, "kitchen", "project"), scenarios = join(state, "scenarios", "6736.md"), open = join(root, "open.md");
  mkdirSync(join(state, "scenarios"), { recursive: true }); mkdirSync(home, { recursive: true });
  writeFileSync(scenarios, "## hidden\n"); writeFileSync(open, "## open\n");
  return { root, clone, dir, home, stationDir, scenarios, open, env: { ...process.env, HOME: home, BRIGADE_SANDBOX_HIDDEN: stationDir } };
}

test("a cook's enclosure reads the file of a scenario as an empty place, and reads what is not hidden", { skip: !usable }, async () => {
  const w = station(), sandbox = ticketSandbox(w.clone, w.env);
  for (const run of [sandbox.write, sandbox.read]) {
    assert.equal(await run(w.dir, ["-c", `alias.x=!cat '${w.scenarios}' 2>/dev/null; true`, "x"]), "");
    assert.equal(await run(w.dir, ["-c", `alias.x=!ls '${join(w.stationDir, "kitchen", "project")}' 2>/dev/null; true`, "x"]), "");
  }
});

test("on Linux and on a Mac, the argument list of the cook's enclosure hides the state folder that holds the scenarios", posix, () => {
  const w = station(), fakeSeatbelt = join(w.root, "sandbox-exec");
  writeFileSync(fakeSeatbelt, "#!/bin/sh\nexit 0\n"); chmodSync(fakeSeatbelt, 0o755);
  const hidden = realpathSync.native(w.stationDir);
  const linux = ticketSandbox(w.clone, w.env, "linux", fakeSeatbelt).uploadPack(w.dir);
  assert.ok(linux.some((arg, i) => arg === "--tmpfs" && linux[i + 1] === hidden), linux.join(" "));
  const mounts = linux.flatMap((arg, i) => (/^--(ro-)?bind$/.test(arg) ? [linux[i + 2] as string] : []));
  assert.deepEqual(mounts.filter((mount) => w.scenarios.startsWith(mount) && mount !== "/"), [], "nothing binds the scenarios back");
  const darwin = ticketSandbox(w.clone, w.env, "darwin", fakeSeatbelt).uploadPack(w.dir), profile = darwin[darwin.indexOf("-p") + 1] as string;
  assert.ok(darwin.includes(`HIDDEN0=${hidden}`) && profile.includes('(deny file-read* (subpath (param "HIDDEN0")))'), darwin.join(" "));
  assert.ok(profile.lastIndexOf('(deny file-read* (subpath (param "HIDDEN0")))') < profile.indexOf('(allow file-read* (subpath (param "FOLDER")))'));
});

test("the partition of a cook puts a tmpfs over the station folder and lends it nothing under the scenarios folder", posix, () => {
  const w = station(), partition = partitionConfig({ ...w.env, BRIGADE_SANDBOX_BIN: "/bin/sh" }, { repertoireEtat: join(w.stationDir, "kitchen", "project"), clone: w.clone });
  const { args } = partition!.envelopper({ commande: "cat", args: [w.scenarios] }, { cwd: w.dir, depot: "ecriture" });
  const hidden = args.flatMap((arg, i) => (arg === "--tmpfs" && args[i + 1] === w.stationDir ? [i] : []));
  assert.equal(hidden.length, 1, args.join(" "));
  const lent = args.flatMap((arg, i) => (/^--(ro-)?bind(-try)?$/.test(arg) && i > (hidden[0] as number) ? [args[i + 2] as string] : [])).filter((path) => w.scenarios.startsWith(path) || path.startsWith(dirname(w.scenarios)));
  assert.deepEqual(lent, []);
});

test("through the real partition, a cook reads nothing of the scenarios folder", { skip: !usable || mac ? "needs bwrap on Linux" : false }, () => {
  const w = station(), partition = partitionConfig({ ...w.env, BRIGADE_SANDBOX_BIN: "/usr/bin/bwrap" }, { repertoireEtat: join(w.stationDir, "kitchen", "project"), clone: w.clone });
  const run = (file: string) => {
    const { commande, args } = partition!.envelopper({ commande: "/bin/sh", args: ["-c", `cat '${file}' 2>/dev/null; true`] }, { cwd: w.dir, depot: "ecriture" });
    return spawnSync(commande, args, { encoding: "utf8", env: { PATH: process.env.PATH, HOME: w.home } }).stdout;
  };
  assert.equal(run(w.scenarios), "");
  assert.equal(run(w.open), "## open\n");
});
