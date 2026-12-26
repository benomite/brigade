import { lstatSync, readdirSync, realpathSync, rmSync } from "node:fs";
import { join, resolve } from "node:path";
import { execFile, spawn, type ChildProcess } from "./sans-invite.ts";

export type Git = (cwd: string, args: string[], input?: string, bytes?: boolean) => Promise<string>;

export type GitLimits = { local: number; network: number };
export const gitLimits = (env: NodeJS.ProcessEnv = process.env): GitLimits => {
  const local = Number(env.BRIGADE_GIT_LIMIT_SECONDS || 120) * 1000;
  return { local, network: 5 * local };
};
const NETWORK = new Set(["fetch", "push", "pull", "ls-remote", "clone"]);
export const limitOf = (args: readonly string[], limits: GitLimits): number => (NETWORK.has(args.find((arg, i) => !arg.startsWith("-") && args[i - 1] !== "-c") ?? "") ? limits.network : limits.local);

export class Undecided extends Error {}
export class GitTimeout extends Undecided {}
export const timedOut = (error: unknown): boolean => error instanceof Undecided;
export const unlessTimedOut = <T>(answer: (error: Error) => T) => (error: Error): T => {
  if (timedOut(error)) throw error;
  return answer(error);
};

export function stop(child: ChildProcess): void {
  if (child.pid === undefined) return;
  if (process.platform === "win32") execFile("taskkill", ["/pid", String(child.pid), "/T", "/F"], () => {});
  else try { process.kill(-child.pid, "SIGKILL"); } catch { }
}

function removeLocks(folders: string[], since: number): void {
  const sweep = (folder: string, deep: boolean): void => {
    for (const name of readdirSync(folder)) {
      const path = join(folder, name), found = lstatSync(path, { throwIfNoEntry: false });
      if (found?.isFile() && name.endsWith(".lock") && found.mtimeMs >= since) rmSync(path, { force: true });
      else if (found?.isDirectory() && (deep || name === "refs")) sweep(path, true);
    }
  };
  for (const folder of new Set(folders)) try { sweep(folder, false); } catch { }
}

const CONFIG = [["core.fsmonitor", "false"], ["core.hooksPath", "/dev/null"], ["submodule.recurse", "false"], ["fetch.recurseSubmodules", "false"], ["push.recurseSubmodules", "no"], ["merge.autoStash", "false"], ["commit.gpgsign", "false"], ["tag.gpgsign", "false"], ["push.gpgsign", "false"], ["protocol.ext.allow", "never"]] as const;

export function strict(env: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  const first = Number(env.GIT_CONFIG_COUNT) || 0;
  return { ...env, ...Object.fromEntries(CONFIG.flatMap(([key, value], i) => [[`GIT_CONFIG_KEY_${first + i}`, key], [`GIT_CONFIG_VALUE_${first + i}`, value]])), GIT_CONFIG_COUNT: String(first + CONFIG.length) };
}

export function gitCli(given: NodeJS.ProcessEnv, clone: string, limits = gitLimits(given)): Git {
  const env = strict(given);
  const run = (cwd: string, args: string[], input = "", bytes = false) =>
    new Promise<string>((done, reject) => {
      const encoding = bytes ? "latin1" : "utf8", limit = limitOf(args, limits), started = Date.now();
      const child = spawn("git", ["-C", cwd, ...args], { env, detached: process.platform !== "win32", stdio: "pipe" });
      const out: Buffer[] = [], err: Buffer[] = [];
      let size = 0;
      const end = (error: Error | null) => {
        clearTimeout(timer);
        return error !== null ? reject(error) : done(Buffer.concat(out).toString(encoding));
      };
      const timer = setTimeout(() => {
        stop(child);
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
      child.on("close", (code, signal) => end(code === 0 ? null : Object.assign(new Error(`git ${args[0]}: ${Buffer.concat(err).toString().trim() || `exited with ${code ?? signal}`}`), { stdout: Buffer.concat(out).toString(encoding) })));
      child.stdin.on("error", () => {}).end(input, encoding);
    });
  let common: string | undefined;
  return async (cwd, args, input, bytes = false) => {
    if (common === undefined) common = realpathSync.native(resolve(clone, (await run(clone, ["rev-parse", "--git-common-dir"])).trim()));
    const at = args.findIndex((arg) => !arg.startsWith("-")), command = args[at];
    return run(cwd, command === "status" || command === "diff" ? [...args.slice(0, at + 1), "--ignore-submodules=dirty", ...args.slice(at + 1)] : args, input, bytes);
  };
}
