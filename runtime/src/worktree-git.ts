// The git of the kitchen, which runs outside the agents' sandbox (#5078). In a ticket's worktree it never looks for its
// repository: the clone's is imposed, once the worktree is checked to be one of the clone's. No hook script and no file
// watcher is started, and git never works inside a submodule. It is made for one clone, so no caller can leave the rules out.
import { existsSync, lstatSync, readFileSync, realpathSync, rmSync } from "node:fs";
import { basename, join, resolve } from "node:path";
import { execFile } from "./sans-invite.ts";

export type Git = (cwd: string, args: string[], input?: string) => Promise<string>;

const CONFIG = [["core.fsmonitor", "false"], ["core.hooksPath", "/dev/null"], ["submodule.recurse", "false"], ["fetch.recurseSubmodules", "false"], ["push.recurseSubmodules", "no"], ["merge.autoStash", "false"]] as const;

// Given by the environment, which wins over every configuration file; what the environment already gives is kept.
function strict(env: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  const first = Number(env.GIT_CONFIG_COUNT) || 0;
  const given = CONFIG.flatMap(([key, value], i) => [[`GIT_CONFIG_KEY_${first + i}`, key], [`GIT_CONFIG_VALUE_${first + i}`, value]]);
  return { ...env, ...Object.fromEntries(given), GIT_CONFIG_COUNT: String(first + CONFIG.length) };
}

// The content of a plain file: never a link's, nor a pipe's.
function plain(path: string): string {
  const file = lstatSync(path);
  if (!file.isFile() || file.size > 4096) throw new Error("not a plain file");
  return readFileSync(path, "utf8").trim();
}

// The entry of `worktree` in the clone, both ways: its `.git` file names the entry, and the entry names this worktree and the clone.
function entryOf(common: string, worktree: string): string | null {
  try {
    const entry = realpathSync.native(resolve(worktree, /^gitdir: (.+)$/.exec(plain(join(worktree, ".git")))?.[1] ?? ""));
    if (entry !== join(common, "worktrees", basename(entry))) return null;
    if (realpathSync.native(resolve(entry, plain(join(entry, "commondir")))) !== common) return null;
    return realpathSync.native(resolve(entry, plain(join(entry, "gitdir")))) === join(realpathSync.native(worktree), ".git") ? entry : null;
  } catch {
    return null;
  }
}

export function gitCli(given: NodeJS.ProcessEnv, clone: string): Git {
  const env = strict(given);
  // `bytes`: what git reads and prints is kept byte for byte (one character each), as a path may not be UTF-8.
  const run = (cwd: string, args: string[], place: NodeJS.ProcessEnv, input = "", bytes = false) =>
    new Promise<string>((done, reject) => {
      execFile("git", ["-C", cwd, ...args], { env: { ...env, ...place }, maxBuffer: 64 * 1024 * 1024, encoding: bytes ? "latin1" : "utf8" }, (error, stdout, stderr) => (error ? reject(new Error(`git ${args[0]}: ${stderr.trim() || error.message}`)) : done(stdout))).stdin?.on("error", () => {}).end(input, bytes ? "latin1" : "utf8");
    });
  // Read once, in the clone, whose configuration no agent writes: its common folder, whether it fetches the objects it lacks
  // (a partial clone), and whether a worktree may have a configuration of its own.
  let read: { common: string; partial: boolean; ownConfig: boolean } | undefined;
  const facts = async () => {
    const has = (pattern: string) => run(clone, ["config", "--get-regexp", pattern], {}).then((out) => out.trim() !== "", () => false);
    return (read ??= {
      common: realpathSync.native(resolve(clone, (await run(clone, ["rev-parse", "--git-common-dir"], {})).trim())),
      partial: await has("^(extensions\\.partialclone|remote\\..*\\.(promisor|partialclonefilter))$"),
      ownConfig: await has("^extensions\\.worktreeconfig$"),
    });
  };
  // A stash left for the end of a merge would be applied by the next commit or merge, and git would then look inside the
  // submodules. Its commit is kept under `refs/brigade/autostash/` instead; what names no commit holds no work.
  async function keepStash(cwd: string, entry: string, place: NodeJS.ProcessEnv) {
    const file = join(entry, "MERGE_AUTOSTASH");
    if (lstatSync(file, { throwIfNoEntry: false }) === undefined) return;
    let commit = "";
    try { commit = /^[0-9a-f]{40,64}$/.exec(plain(file))?.[0] ?? ""; } catch { /* not a plain file */ }
    if (commit !== "") await run(cwd, ["update-ref", `refs/brigade/autostash/${commit}`, commit], place);
    rmSync(file, { recursive: true, force: true });
  }

  return async (cwd, args, input) => {
    const place: NodeJS.ProcessEnv = {};
    let entry: string | null = null;
    if (resolve(cwd) !== resolve(clone)) {
      const { common, ownConfig } = await facts();
      entry = entryOf(common, cwd);
      if (entry === null) throw new Error(`git ${args[0]}: ${cwd} does not belong to the clone ${clone}: git does not run there`);
      // Removed, not refused: git may give one to every new worktree, and the repair would never end.
      if (ownConfig) rmSync(join(entry, "config.worktree"), { recursive: true, force: true });
      Object.assign(place, { GIT_DIR: entry, GIT_WORK_TREE: resolve(cwd), GIT_COMMON_DIR: common });
    }
    const at = args.findIndex((arg) => !arg.startsWith("-")), command = args[at];
    // Only the commit a submodule is on is compared: for its files, git would run inside it. `.gitmodules` has no say.
    if (command === "status" || command === "diff") return run(cwd, [...args.slice(0, at + 1), "--ignore-submodules=dirty", ...args.slice(at + 1)], place, input);
    if (entry !== null && (command === "commit" || command === "merge")) await keepStash(cwd, entry, place);
    // With nothing to commit, `commit` would print a status of its own. A merge in progress is always something to commit.
    if (command === "commit" && !args.includes("--allow-empty") && !(entry !== null && existsSync(join(entry, "MERGE_HEAD")))) {
      const staged = await run(cwd, ["diff", "--cached", "--name-only", "--ignore-submodules=dirty"], place);
      if (staged === "") throw new Error("git commit: nothing to commit");
    }
    const adds = args.join(" ") === "add -A";
    if (!adds && (command !== "merge" || args.includes("--abort"))) return run(cwd, args, place, input);
    const submodules = (await run(cwd, ["ls-files", "--stage", "-z"], place, "", true)).split("\0").filter((line) => line.startsWith("160000 ")).map((line) => line.slice(line.indexOf("\t") + 1));
    // `add` and `merge` have no such option. `add` leaves the submodules out; a merge that could open one is its cook's.
    if (adds) return run(cwd, ["add", "-A", "--pathspec-from-file=-", "--pathspec-file-nul"], place, [":/", ...submodules.map((path) => `:(top,literal,exclude)${path}`)].join("\0"), true);
    const { common, partial } = await facts();
    const checkedOut = (path: string) => existsSync(Buffer.concat([Buffer.from(`${cwd}/`), Buffer.from(`${path}/.git`, "latin1")]));
    if ((entry !== null && existsSync(join(entry, "modules"))) || (submodules.length > 0 && existsSync(join(common, "modules"))) || submodules.some(checkedOut)) throw new Error("git merge: a submodule is checked out there: its cook merges");
    return run(cwd, args, partial ? place : { ...place, GIT_NO_LAZY_FETCH: "1" }, input);
  };
}
