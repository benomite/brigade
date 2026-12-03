// A git command of the kitchen in a ticket's own repository (#5214), run inside the agents' bwrap enclosure (the flags are
// those of `cloison.ts`): no network, a write only in the ticket's folder (none for a reading), and of the project's clone
// only the `objects` the ticket repository borrows, read-only. Nothing the folder holds can start a program outside it.
import { existsSync, realpathSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { limitOf, GitTimeout, gitLimits, type GitLimits } from "../worktree-git.ts";
import { spawn, type ChildProcess } from "../sans-invite.ts";

export type TicketGit = (dir: string, args: string[], input?: string) => Promise<string>;

// What git is given by its environment, which wins over every configuration file: no hook, no file watcher.
const CONFIG = [["core.fsmonitor", "false"], ["core.hooksPath", "/dev/null"], ["submodule.recurse", "false"]] as const;

export function bwrapArgs(clone: string, dir: string, write: boolean): string[] {
  const folder = realpathSync.native(dir), home = realpathSync.native(clone), parent = dirname(folder);
  // A working clone keeps them in `.git`, a bare one beside its `config`.
  const objects = existsSync(join(home, ".git", "objects")) ? join(home, ".git", "objects") : join(home, "objects");
  return [
    "--die-with-parent", "--new-session", "--unshare-pid", "--unshare-net",
    // In this order: a mount covers those before it.
    "--ro-bind", "/", "/", "--dev", "/dev", "--proc", "/proc",
    // The other tickets' folders are an empty place; so is the clone, but for the objects the repository borrows.
    ...(parent === "/" ? [] : ["--tmpfs", parent]),
    "--tmpfs", home, "--ro-bind", objects, objects, "--remount-ro", home,
    write ? "--bind" : "--ro-bind", folder, folder,
    ...(parent === "/" ? [] : ["--remount-ro", parent]),
    // The enclosure's own /dev is writable, and the mount points made under it with it: close it.
    "--remount-ro", "/dev", "--chdir", folder, "--",
  ];
}

function stop(child: ChildProcess): void {
  if (child.pid !== undefined) try { process.kill(-child.pid, "SIGKILL"); } catch { /* already gone */ }
}

export function ticketGit(clone: string, write: boolean, options: { bin?: string; env?: NodeJS.ProcessEnv; limits?: GitLimits } = {}): TicketGit {
  const given = options.env ?? process.env, bin = options.bin ?? given.BRIGADE_SANDBOX_BIN ?? "/usr/bin/bwrap", limits = options.limits ?? gitLimits(given);
  return (dir, args, input = "") =>
    new Promise<string>((done, reject) => {
      const folder = resolve(dir), limit = limitOf(args, limits);
      const env: NodeJS.ProcessEnv = {
        PATH: given.PATH, LANG: "C", HOME: "/nonexistent", GIT_CONFIG_NOSYSTEM: "1", GIT_CONFIG_GLOBAL: "/dev/null", GIT_TERMINAL_PROMPT: "0", GIT_OPTIONAL_LOCKS: "0",
        GIT_CONFIG_COUNT: String(CONFIG.length),
        ...Object.fromEntries(CONFIG.flatMap(([key, value], i) => [[`GIT_CONFIG_KEY_${i}`, key], [`GIT_CONFIG_VALUE_${i}`, value]])),
      };
      let child: ChildProcess;
      try {
        child = spawn(bin, [...bwrapArgs(clone, folder, write), "git", ...args], { env, detached: true, stdio: "pipe" });
      } catch (error) {
        return reject(error);
      }
      const out: Buffer[] = [], err: Buffer[] = [];
      let over = false;
      const timer = setTimeout(() => { over = true; stop(child); }, limit);
      child.stdout!.on("data", (chunk: Buffer) => out.push(chunk));
      child.stderr!.on("data", (chunk: Buffer) => err.push(chunk));
      child.on("error", (error) => { clearTimeout(timer); reject(new Error(`git ${args[0]}: ${error.message}`)); });
      child.on("close", (code, signal) => {
        clearTimeout(timer);
        if (over) return reject(new GitTimeout(`git ${args.join(" ")} (in ${folder}): stopped after ${limit / 1000} s, its time limit`));
        if (code === 0) return done(Buffer.concat(out).toString());
        reject(Object.assign(new Error(`git ${args[0]}: ${Buffer.concat(err).toString().trim() || `exited with ${code ?? signal}`}`), { stdout: Buffer.concat(out).toString() }));
      });
      child.stdin!.on("error", () => {}).end(input);
    });
}
