// The git of the kitchen, which runs outside the agents' sandbox (#5078). It runs in the clone and in the kitchen's own
// worktrees of it, never in a ticket's folder (each ticket has a repository of its own, which the sandboxed runner serves).
// No hook script, no file watcher and no signing program is started, and git never works inside a submodule.
import { lstatSync, readdirSync, realpathSync, rmSync } from "node:fs";
import { join, resolve } from "node:path";
import { execFile, spawn, type ChildProcess } from "./sans-invite.ts";

// `bytes`: the output is given byte for byte, one character per byte (for a binary file), not read as UTF-8.
export type Git = (cwd: string, args: string[], input?: string, bytes?: boolean) => Promise<string>;

// How long a git command of the kitchen may run (#5100): one that never ends would stop every project of the station. Two
// minutes, as the old runtime gave; a command that waits on the remote gets five times as long. `BRIGADE_GIT_LIMIT_SECONDS`
// (a test's) sets the first.
export type GitLimits = { local: number; network: number };
export const gitLimits = (env: NodeJS.ProcessEnv = process.env): GitLimits => {
  const local = Number(env.BRIGADE_GIT_LIMIT_SECONDS || 120) * 1000;
  return { local, network: 5 * local };
};
const NETWORK = new Set(["fetch", "push", "pull", "ls-remote", "clone"]);
// The value after `-c` is a setting, never the command.
export const limitOf = (args: readonly string[], limits: GitLimits): number => (NETWORK.has(args.find((arg, i) => !arg.startsWith("-") && args[i - 1] !== "-c") ?? "") ? limits.network : limits.local);

// A failure that says nothing of the ticket: it counts no try, parks nothing, and its work is read again later. A command
// stopped at its limit is one, and so will be a project's lock this station does not hold (#5149).
export class Undecided extends Error {}
export class GitTimeout extends Undecided {}
export const timedOut = (error: unknown): boolean => error instanceof Undecided;
// A failure taken for an answer (`false`, "", "0"), unless it is undecided: that one is thrown again.
export const unlessTimedOut = <T>(answer: (error: Error) => T) => (error: Error): T => {
  if (timedOut(error)) throw error;
  return answer(error);
};

// The command and every process it started: its process group, or on Windows its tree.
export function stop(child: ChildProcess): void {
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

const CONFIG = [["core.fsmonitor", "false"], ["core.hooksPath", "/dev/null"], ["submodule.recurse", "false"], ["fetch.recurseSubmodules", "false"], ["push.recurseSubmodules", "no"], ["merge.autoStash", "false"], ["commit.gpgsign", "false"], ["tag.gpgsign", "false"], ["push.gpgsign", "false"], ["protocol.ext.allow", "never"]] as const;

// Given by the environment, which wins over every configuration file; what the environment already gives is kept.
export function strict(env: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  const first = Number(env.GIT_CONFIG_COUNT) || 0;
  const given = CONFIG.flatMap(([key, value], i) => [[`GIT_CONFIG_KEY_${first + i}`, key], [`GIT_CONFIG_VALUE_${first + i}`, value]]);
  return { ...env, ...Object.fromEntries(given), GIT_CONFIG_COUNT: String(first + CONFIG.length) };
}

export function gitCli(given: NodeJS.ProcessEnv, clone: string, limits = gitLimits(given)): Git {
  const env = strict(given);
  // `bytes`: what git reads and prints is kept byte for byte (one character each), as a path may not be UTF-8. At its limit,
  // the command is stopped with what it started, and the error names it.
  const run = (cwd: string, args: string[], input = "", bytes = false) =>
    new Promise<string>((done, reject) => {
      const encoding = bytes ? "latin1" : "utf8", limit = limitOf(args, limits), started = Date.now();
      // Its own process group, so that what it started is stopped with it.
      const child = spawn("git", ["-C", cwd, ...args], { env, detached: process.platform !== "win32", stdio: "pipe" });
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
          removeLocks(common === undefined ? [] : [common], started - 2000);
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
  // Read once, in the clone: its common folder, where a stopped command's locks are.
  let common: string | undefined;
  return async (cwd, args, input, bytes = false) => {
    if (common === undefined) common = realpathSync.native(resolve(clone, (await run(clone, ["rev-parse", "--git-common-dir"])).trim()));
    // Only the commit a submodule is on is compared: for its files, git would run inside it.
    const at = args.findIndex((arg) => !arg.startsWith("-")), command = args[at];
    return run(cwd, command === "status" || command === "diff" ? [...args.slice(0, at + 1), "--ignore-submodules=dirty", ...args.slice(at + 1)] : args, input, bytes);
  };
}
