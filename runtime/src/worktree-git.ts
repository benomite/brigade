// The git of the kitchen, which runs outside the agents' sandbox (#5078). In a ticket's worktree it never looks for its
// repository: the clone's is imposed, once the worktree is checked to be one of the clone's. Nothing a repository may name
// is started: no hook, no file watcher, and no git inside a submodule.
import { lstatSync, readFileSync, realpathSync } from "node:fs";
import { basename, join, resolve } from "node:path";
import { execFile } from "./sans-invite.ts";

// `place`: the variables that impose the repository (`inClone`).
export type Git = (cwd: string, args: string[], input?: string, place?: NodeJS.ProcessEnv) => Promise<string>;

type Setting = readonly [key: string, value: string];
const CONFIG: Setting[] = [["core.fsmonitor", "false"], ["core.hooksPath", "/dev/null"], ["submodule.recurse", "false"], ["fetch.recurseSubmodules", "false"], ["push.recurseSubmodules", "no"], ["diff.ignoreSubmodules", "dirty"]];

// Given by the environment, which wins over every configuration file; what the environment already gives is kept.
function strict(env: NodeJS.ProcessEnv, settings: Setting[]): NodeJS.ProcessEnv {
  const first = Number(env.GIT_CONFIG_COUNT) || 0;
  const given = settings.flatMap(([key, value], i) => [[`GIT_CONFIG_KEY_${first + i}`, key], [`GIT_CONFIG_VALUE_${first + i}`, value]]);
  return { ...env, ...Object.fromEntries(given), GIT_CONFIG_COUNT: String(first + settings.length) };
}

// The commands that run git inside a submodule to tell whether its files changed (`merge` does, by a stash of its own).
const LOOKS_INSIDE = ["status", "diff", "add", "merge"];
// Where git reads `.gitmodules` from: the file, else the index, else the last commit.
const GITMODULES = [["--file", ".gitmodules"], ["--blob", ":.gitmodules"], ["--blob", "HEAD:.gitmodules"]];

export function gitCli(env: NodeJS.ProcessEnv): Git {
  const run = (cwd: string, args: string[], settings: Setting[], input?: string, place?: NodeJS.ProcessEnv) =>
    new Promise<string>((done, reject) => {
      execFile("git", ["-C", cwd, ...args], { env: { ...strict(env, settings), ...place }, maxBuffer: 64 * 1024 * 1024 }, (error, stdout, stderr) => (error ? reject(new Error(`git ${args[0]}: ${stderr.trim() || error.message}`)) : done(stdout))).stdin?.on("error", () => {}).end(input ?? "");
    });
  return async (cwd, args, input, place) => {
    if (!LOOKS_INSIDE.includes(args[0] ?? "")) return run(cwd, args, CONFIG, input, place);
    // Only the commit a submodule is on is compared. `.gitmodules` may ask for more: the same key, given for each name, wins.
    const names = await Promise.all(GITMODULES.map((from) => run(cwd, ["config", "--no-includes", ...from, "--name-only", "-z", "--get-regexp", "^submodule\\."], CONFIG, "", place).catch(() => "")));
    const keys = new Set(names.join("").split("\0").filter(Boolean).map((key) => `${key.slice(0, key.lastIndexOf("."))}.ignore`));
    const settings = [...CONFIG, ...[...keys].map((key) => [key, "dirty"] as const)];
    if (args.join(" ") !== "add -A") return run(cwd, args, settings, input, place);
    // `add` looks inside all the same: the submodules the index knows are left out.
    const known = (await run(cwd, ["ls-files", "--stage", "-z"], CONFIG, "", place)).split("\0").filter((entry) => entry.startsWith("160000 "));
    return run(cwd, ["add", "-A", "--", ":/", ...known.map((entry) => `:(top,literal,exclude)${entry.slice(entry.indexOf("\t") + 1)}`)], settings, input, place);
  };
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
    const named = resolve(worktree, /^gitdir: (.+)$/.exec(plain(join(worktree, ".git")))?.[1] ?? "");
    const entry = realpathSync.native(named);
    if (entry !== join(common, "worktrees", basename(entry))) return null;
    if (realpathSync.native(resolve(entry, plain(join(entry, "commondir")))) !== common) return null;
    return realpathSync.native(resolve(entry, plain(join(entry, "gitdir")))) === join(realpathSync.native(worktree), ".git") ? entry : null;
  } catch {
    return null;
  }
}

// `git`, for a project: as it is in its clone; anywhere else, only in a worktree of that clone.
export const inClone = (clone: string, git: Git): Git => async (cwd, args, input) => {
  if (resolve(cwd) === resolve(clone)) return git(cwd, args, input);
  const dot = join(clone, ".git");
  const common = realpathSync.native(lstatSync(dot, { throwIfNoEntry: false })?.isDirectory() ? dot : clone);
  const entry = entryOf(common, cwd);
  if (entry === null) throw new Error(`git ${args[0]}: ${cwd} does not belong to the clone ${clone}: git does not run there`);
  return git(cwd, args, input, { GIT_DIR: entry, GIT_WORK_TREE: resolve(cwd), GIT_COMMON_DIR: common });
};
