// The git of the kitchen, which runs outside the agents' sandbox (#5078). In a ticket's worktree it never looks for its
// repository: the clone's is imposed, once the worktree is checked to be one of the clone's. No hook script and no file
// watcher is started, and git never works inside a submodule. It is made for one clone, so no caller can leave the rules out.
import { existsSync, lstatSync, readdirSync, readFileSync, realpathSync, rmSync } from "node:fs";
import { basename, dirname, join, resolve } from "node:path";
import { execFile, spawn, type ChildProcess } from "./sans-invite.ts";

export type Git = (cwd: string, args: string[], input?: string) => Promise<string>;

// The only commands the kitchen runs in a ticket's worktree, each written first (#5090): any other is refused before git
// starts. What reads a delivery's commits runs in the clone.
export const WORKTREE_COMMANDS: ReadonlySet<string> = new Set(["status", "add", "commit", "diff", "merge", "reset", "rev-list", "rev-parse", "push"]);

// How long a git command of the kitchen may run (#5100): one that never ends would stop every project of the station. Two
// minutes, as the old runtime gave; a command that waits on the remote gets five times as long. `BRIGADE_GIT_LIMIT_SECONDS`
// (a test's) sets the first.
export type GitLimits = { local: number; network: number };
export const gitLimits = (env: NodeJS.ProcessEnv = process.env): GitLimits => {
  const local = Number(env.BRIGADE_GIT_LIMIT_SECONDS || 120) * 1000;
  return { local, network: 5 * local };
};
const NETWORK = new Set(["fetch", "push", "pull", "ls-remote", "clone"]);
export const limitOf = (args: readonly string[], limits: GitLimits): number => (NETWORK.has(args.find((arg) => !arg.startsWith("-")) ?? "") ? limits.network : limits.local);

// A command stopped at its limit says nothing of the ticket: it counts no try, parks nothing, and its work is read again later.
export class GitTimeout extends Error {}
// Neither does a command that waits for an agent to end (#5111): it is read again later in the same way.
export class GitDeferred extends GitTimeout {}
export const timedOut = (error: unknown): boolean => error instanceof GitTimeout;
// A failure taken for an answer (`false`, "", "0"), unless the command was stopped at its limit: that one is thrown again.
export const unlessTimedOut = <T>(answer: (error: Error) => T) => (error: Error): T => {
  if (error instanceof GitTimeout) throw error;
  return answer(error);
};

// The command and every process it started: its process group, or on Windows its tree.
function stop(child: ChildProcess): void {
  if (child.pid === undefined) return;
  if (process.platform === "win32") execFile("taskkill", ["/pid", String(child.pid), "/T", "/F"], () => {});
  else try { process.kill(-child.pid, "SIGKILL"); } catch { /* already gone */ }
}

// The locks a stopped command took since `since` (`index.lock`, a ref's): left there, they would fail every later command.
// Looked for in its git folder and the references, never in the objects.
function removeLocks(folders: string[], since: number): void {
  const sweep = (folder: string, deep: boolean): void => {
    for (const name of readdirSync(folder)) {
      const path = join(folder, name), found = lstatSync(path, { throwIfNoEntry: false });
      if (found?.isFile() && name.endsWith(".lock") && found.mtimeMs >= since) rmSync(path, { force: true });
      else if (found?.isDirectory() && (deep || name === "refs")) sweep(path, true);
    }
  };
  for (const folder of new Set(folders)) try { sweep(folder, false); } catch { /* gone */ }
}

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

// Another git, the cook's or another project's, takes and lets go of its locks (`HEAD.lock`) while the entries are looked at:
// a name gone between the listing and the look is no link nor pipe.
const look = (path: string) => lstatSync(path, { throwIfNoEntry: false });
function names(folder: string): string[] {
  try { return readdirSync(folder); } catch (error) { if ((error as NodeJS.ErrnoException).code === "ENOENT") return []; throw error; }
}

// Git would write through a link, and wait for a pipe. A submodule's repository (`modules`) is not looked into: no command opens it.
function holdsLink(folder: string): boolean {
  return names(folder).some((name) => {
    const path = join(folder, name), found = look(path);
    return found !== undefined && (found.isSymbolicLink() || found.isFIFO() || (found.isDirectory() && name !== "modules" && holdsLink(path)));
  });
}

// Plain files and folders only, looked at without opening a file. A socket, which git's file watcher puts there, is one
// git never reads as a file (#5111).
export const onlyPlain = (path: string): boolean => {
  const found = look(path);
  return found === undefined || found.isFile() || found.isSocket() || (found.isDirectory() && names(path).every((name) => onlyPlain(join(path, name))));
};

// The entries of the worktrees where an agent is at work (#5111): the one its `.git` names, the one whose `gitdir` names
// it, and the one of its folder's name, as git names them. Any of them is enough: the agent may rewrite the first two.
function entriesAtWork(entries: string, worktrees: readonly string[]): Set<string> {
  const read = (path: string) => { try { return plain(path); } catch { return ""; } };
  const dots = worktrees.map((worktree) => join(resolve(worktree), ".git"));
  const named = dots.flatMap((dot) => [basename(dirname(dot)), basename(/^gitdir: (.+)$/.exec(read(dot))?.[1] ?? "")]);
  return new Set([...named, ...names(entries).filter((name) => dots.includes(read(join(entries, name, "gitdir"))))].filter(Boolean));
}

// Before git can read the worktrees' entries (#5100): an entry that holds anything else (a link, a pipe) is removed, links
// not followed. Its worktree is then one git cannot read, and is repaired with its files kept (worktree-repair.ts). The
// entry of a worktree where an agent is at work is kept (#5111): its names are returned, and git does not run.
function removeUnplainEntries(common: string, atWork: readonly string[]): string[] {
  const entries = join(common, "worktrees");
  const found = lstatSync(entries, { throwIfNoEntry: false });
  if (found !== undefined && !found.isDirectory()) rmSync(entries, { force: true });
  if (found === undefined || !found.isDirectory()) return [];
  const unplain = names(entries).filter((name) => !onlyPlain(join(entries, name)));
  const kept = unplain.length === 0 ? new Set<string>() : entriesAtWork(entries, atWork);
  for (const name of unplain) if (!kept.has(name)) rmSync(join(entries, name), { recursive: true, force: true });
  return unplain.filter((name) => kept.has(name));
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

// `atWork`: the worktrees where an agent is at work, whose entries are never removed (#5111).
export function gitCli(given: NodeJS.ProcessEnv, clone: string, limits = gitLimits(given), atWork: () => readonly string[] = () => []): Git {
  const env = strict(given);
  // `bytes`: what git reads and prints is kept byte for byte (one character each), as a path may not be UTF-8. At its limit,
  // the command is stopped with what it started, and the error names it.
  const run = (cwd: string, args: string[], place: NodeJS.ProcessEnv, input = "", bytes = false) =>
    new Promise<string>((done, reject) => {
      const encoding = bytes ? "latin1" : "utf8", limit = limitOf(args, limits), started = Date.now();
      // Its own process group, so that what it started is stopped with it.
      const child = spawn("git", ["-C", cwd, ...args], { env: { ...env, ...place }, detached: process.platform !== "win32", stdio: "pipe" });
      const out: Buffer[] = [], err: Buffer[] = [];
      let size = 0;
      const end = (error: Error | null) => {
        clearTimeout(timer);
        if (error !== null) reject(error);
        else done(Buffer.concat(out).toString(encoding));
      };
      const timer = setTimeout(() => {
        stop(child);
        // Once it is gone (or after five seconds), once, the locks it left are removed.
        let gone = false;
        const stopped = () => {
          if (gone) return;
          gone = true;
          removeLocks([place.GIT_DIR, read?.common].filter((one) => one !== undefined), started - 2000);
          end(new GitTimeout(`git ${args.join(" ")} (in ${cwd}): stopped after ${limit / 1000} s, its time limit`));
        };
        if (child.exitCode !== null || child.signalCode !== null) return stopped();
        child.once("exit", stopped);
        setTimeout(stopped, 5000).unref();
      }, limit);
      child.stdout.on("data", (chunk: Buffer) => ((size += chunk.length) > 64 * 1024 * 1024 ? (stop(child), end(new Error(`git ${args[0]}: its output is over 64 MB`))) : out.push(chunk)));
      child.stderr.on("data", (chunk: Buffer) => err.push(chunk));
      child.on("error", (error) => end(new Error(`git ${args[0]}: ${error.message}`)));
      // A failure keeps what git printed: `merge-tree` writes its tree even on a conflict (design/captures.ts).
      child.on("close", (code, signal) => end(code === 0 ? null : Object.assign(new Error(`git ${args[0]}: ${Buffer.concat(err).toString().trim() || `exited with ${code ?? signal}`}`), { stdout: Buffer.concat(out).toString(encoding) })));
      child.stdin.on("error", () => {}).end(input, encoding);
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
    // An entry kept for its agent may hold a pipe or a link that git would wait on or write through: no git runs in the
    // clone until the agent ends, and the station's other projects go on.
    const check = (common: string) => {
      const kept = removeUnplainEntries(common, atWork());
      if (kept.length > 0) throw new GitDeferred(`git ${args.join(" ")} (in ${cwd}): the entry ${kept.join(", ")} holds a link or a pipe while its agent is at work: git runs once it has ended`);
    };
    // A folder git does not read as a repository has no entries: the command says what it lacks.
    if (resolve(cwd) === resolve(clone)) await facts().then(({ common }) => check(common), unlessTimedOut(() => {}));
    else {
      if (!WORKTREE_COMMANDS.has(args[0] ?? "")) throw new Error(`git ${args[0]}: the kitchen does not run this command in a worktree, only ${[...WORKTREE_COMMANDS].join(", ")}`);
      const { common, ownConfig } = await facts();
      check(common);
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
