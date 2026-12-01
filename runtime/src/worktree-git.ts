// The git of the kitchen, which runs outside the agents' sandbox (#5078). In a ticket's worktree it never looks for its
// repository: the clone's is imposed, once the worktree is checked to be one of the clone's. No hook script and no file
// watcher is started, and git never works inside a submodule. It is made for one clone, so no caller can leave the rules out.
import { existsSync, lstatSync, readdirSync, readFileSync, realpathSync, rmSync } from "node:fs";
import { basename, join, resolve } from "node:path";
import { execFile } from "./sans-invite.ts";

export type Git = (cwd: string, args: string[], input?: string) => Promise<string>;

// The only commands the kitchen runs in a ticket's worktree, each written first (#5090): any other is refused before git
// starts. What reads a delivery's commits runs in the clone.
export const WORKTREE_COMMANDS: ReadonlySet<string> = new Set(["status", "add", "commit", "diff", "merge", "reset", "rev-list", "rev-parse", "push"]);

const CONFIG = [["core.fsmonitor", "false"], ["core.hooksPath", "/dev/null"], ["submodule.recurse", "false"], ["fetch.recurseSubmodules", "false"], ["push.recurseSubmodules", "no"], ["merge.autoStash", "false"]] as const;

// Given by the environment, which wins over every configuration file; what the environment already gives is kept.
function strict(env: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  const first = Number(env.GIT_CONFIG_COUNT) || 0;
  const given = CONFIG.flatMap(([key, value], i) => [[`GIT_CONFIG_KEY_${first + i}`, key], [`GIT_CONFIG_VALUE_${first + i}`, value]]);
  return { ...env, ...Object.fromEntries(given), GIT_CONFIG_COUNT: String(first + CONFIG.length) };
}

// The content of a plain file: never a link's, nor a pipe's.
export function plain(path: string): string {
  const file = lstatSync(path);
  if (!file.isFile() || file.size > 4096) throw new Error("not a plain file");
  return readFileSync(path, "utf8").trim();
}

// Git would write through a link, and wait for a pipe. A submodule's repository (`modules`) is not looked into: no command opens it.
function holdsLink(folder: string): boolean {
  return readdirSync(folder).some((name) => {
    const path = join(folder, name), found = lstatSync(path);
    return found.isSymbolicLink() || found.isFIFO() || (found.isDirectory() && name !== "modules" && holdsLink(path));
  });
}

// The entry of `worktree` in the clone, with no link nor pipe in it, both ways: its `.git` file names the entry, and the entry names this worktree and the clone.
function entryOf(common: string, worktree: string): string | null {
  try {
    const entry = realpathSync.native(resolve(worktree, /^gitdir: (.+)$/.exec(plain(join(worktree, ".git")))?.[1] ?? ""));
    if (entry !== join(common, "worktrees", basename(entry))) return null;
    if (realpathSync.native(resolve(entry, plain(join(entry, "commondir")))) !== common) return null;
    if (realpathSync.native(resolve(entry, plain(join(entry, "gitdir")))) !== join(realpathSync.native(worktree), ".git")) return null;
    return holdsLink(entry) ? null : entry;
  } catch {
    return null;
  }
}

// Every setting git reads in `clone`, in one call that succeeds even when there is none; the last value of a key wins.
async function settings(git: Git, clone: string): Promise<Map<string, string>> {
  const listed = (await git(clone, ["config", "--list", "-z"])).split("\0").filter(Boolean);
  return new Map(listed.map((one) => { const [key = "", ...value] = one.split("\n"); return [key.toLowerCase(), value.join("\n")] as const; }));
}

// Throws for a clone the kitchen does not serve. With `reftable`, what a merge leaves is a reference and not a file, so
// `keepStash` would not see it.
export async function checkServed(git: Git, clone: string): Promise<void> {
  const format = (await settings(git, clone)).get("extensions.refstorage") ?? "files";
  if (format.toLowerCase() !== "files") throw new Error(`the clone ${clone} keeps its references in ${format}: it is not served, only the "files" format is`);
}

export function gitCli(given: NodeJS.ProcessEnv, clone: string): Git {
  const env = strict(given);
  // `bytes`: what git reads and prints is kept byte for byte (one character each), as a path may not be UTF-8.
  const run = (cwd: string, args: string[], place: NodeJS.ProcessEnv, input = "", bytes = false) =>
    new Promise<string>((done, reject) => {
      execFile("git", ["-C", cwd, ...args], { env: { ...env, ...place }, maxBuffer: 64 * 1024 * 1024, encoding: bytes ? "latin1" : "utf8" }, (error, stdout, stderr) => (error ? reject(new Error(`git ${args[0]}: ${stderr.trim() || error.message}`)) : done(stdout))).stdin?.on("error", () => {}).end(input, bytes ? "latin1" : "utf8");
    });
  // Read once, in the clone, whose configuration no agent writes: its common folder, whether it fetches the objects it lacks
  // (a partial clone), and whether a worktree may have a configuration of its own. A failed read is never taken for "not set".
  let read: { common: string; partial: boolean; ownConfig: boolean } | undefined;
  const facts = async () => {
    if (read !== undefined) return read;
    const keys = [...(await settings((cwd, args) => run(cwd, args, {}), clone)).keys()];
    const common = realpathSync.native(resolve(clone, (await run(clone, ["rev-parse", "--git-common-dir"], {})).trim()));
    return (read = { common, partial: keys.some((key) => /^(extensions\.partialclone|remote\..*\.(promisor|partialclonefilter))$/s.test(key)), ownConfig: keys.includes("extensions.worktreeconfig") });
  };
  // A stash left for the end of a merge would be applied by the next commit or merge, and git would then look inside the
  // submodules. Its commit is kept under `refs/brigade/autostash/` instead; what names no commit holds no work.
  async function keepStash(cwd: string, entry: string, place: NodeJS.ProcessEnv) {
    const file = join(entry, "MERGE_AUTOSTASH");
    if (lstatSync(file, { throwIfNoEntry: false }) === undefined) return;
    let commit = "";
    try { commit = /^(?:[0-9a-f]{40}|[0-9a-f]{64})$/.exec(plain(file))?.[0] ?? ""; } catch { /* not a plain file */ }
    // A failure here, or to keep a real commit, stops the command: nothing is removed.
    if (commit !== "" && / commit \d+$/.test((await run(cwd, ["cat-file", "--batch-check"], place, `${commit}\n`)).trim())) await run(cwd, ["update-ref", `refs/brigade/autostash/${commit}`, commit], place);
    rmSync(file, { recursive: true, force: true });
  }

  return async (cwd, args, input) => {
    const place: NodeJS.ProcessEnv = {};
    let entry: string | null = null;
    if (resolve(cwd) !== resolve(clone)) {
      if (!WORKTREE_COMMANDS.has(args[0] ?? "")) throw new Error(`git ${args[0]}: the kitchen does not run this command in a worktree, only ${[...WORKTREE_COMMANDS].join(", ")}`);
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
    // With several common starting points, git merges those first, and may open a submodule that the index no longer has.
    const target = args.at(-1) ?? "";
    if (target.startsWith("-") || (await run(cwd, ["merge-base", "--all", "HEAD", target], place)).trim().includes("\n")) throw new Error("git merge: the branches have several common starting points: its cook merges");
    return run(cwd, args, partial ? place : { ...place, GIT_NO_LAZY_FETCH: "1" }, input);
  };
}
