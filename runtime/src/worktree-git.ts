// The git of the kitchen, which runs outside the agents' sandbox (#5078). In a ticket's worktree it never looks for its
// repository: the clone's is imposed, once the worktree is checked to be one of the clone's. No hook script and no file
// watcher is started, and git never works inside a submodule. It is made for one clone, so no caller can leave the rules out.
import { existsSync, lstatSync, readFileSync, realpathSync } from "node:fs";
import { basename, join, resolve } from "node:path";
import { execFile } from "./sans-invite.ts";

export type Git = (cwd: string, args: string[], input?: string) => Promise<string>;

const CONFIG = [["core.fsmonitor", "false"], ["core.hooksPath", "/dev/null"], ["submodule.recurse", "false"], ["fetch.recurseSubmodules", "false"], ["push.recurseSubmodules", "no"]] as const;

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
  const run = (cwd: string, args: string[], place: NodeJS.ProcessEnv, input = "") =>
    new Promise<string>((done, reject) => {
      execFile("git", ["-C", cwd, ...args], { env: { ...env, ...place }, maxBuffer: 64 * 1024 * 1024 }, (error, stdout, stderr) => (error ? reject(new Error(`git ${args[0]}: ${stderr.trim() || error.message}`)) : done(stdout))).stdin?.on("error", () => {}).end(input);
    });
  // Read once, in the clone, which no agent writes: its common folder, and whether it fetches its missing objects later.
  let read: { common: string; partial: boolean } | undefined;
  const facts = async () => (read ??= {
    common: realpathSync.native(resolve(clone, (await run(clone, ["rev-parse", "--git-common-dir"], {})).trim())),
    partial: (await run(clone, ["config", "--get", "extensions.partialClone"], {}).catch(() => "")) !== "",
  });

  return async (cwd, args, input) => {
    const place: NodeJS.ProcessEnv = {};
    if (resolve(cwd) !== resolve(clone)) {
      const { common } = await facts(), entry = entryOf(common, cwd);
      if (entry === null) throw new Error(`git ${args[0]}: ${cwd} does not belong to the clone ${clone}: git does not run there`);
      Object.assign(place, { GIT_DIR: entry, GIT_WORK_TREE: resolve(cwd), GIT_COMMON_DIR: common });
    }
    const at = args.findIndex((arg) => !arg.startsWith("-")), command = args[at];
    // Only the commit a submodule is on is compared: for its files, git would run inside it. `.gitmodules` has no say.
    if (command === "status" || command === "diff") return run(cwd, [...args.slice(0, at + 1), "--ignore-submodules=dirty", ...args.slice(at + 1)], place, input);
    const adds = args.join(" ") === "add -A";
    if (!adds && (command !== "merge" || args.includes("--abort"))) return run(cwd, args, place, input);
    const submodules = (await run(cwd, ["ls-files", "--stage", "-z"], place)).split("\0").filter((line) => line.startsWith("160000 ")).map((line) => line.slice(line.indexOf("\t") + 1));
    // `add` and `merge` have no such option. `add` leaves the submodules out; a merge where one is checked out is its cook's.
    if (adds) return run(cwd, ["add", "-A", "--pathspec-from-file=-", "--pathspec-file-nul"], place, [":/", ...submodules.map((path) => `:(top,literal,exclude)${path}`)].join("\0"));
    if (submodules.some((path) => existsSync(join(cwd, path, ".git")))) throw new Error(`git merge: a submodule is checked out there: its cook merges`);
    return run(cwd, args, (await facts()).partial ? place : { ...place, GIT_NO_LAZY_FETCH: "1" }, input);
  };
}
