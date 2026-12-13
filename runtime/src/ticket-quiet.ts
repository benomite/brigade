// No process of a cook runs while the kitchen writes in the ticket's folder. On Linux the cook's enclosure has its own
// process namespace: nothing outlives it. On macOS there is none, and the relay (`relais.ts`) signals only the cook's process
// group: a process that left it (`setsid`, a second fork) lives on, and may write while the kitchen does. So before the kitchen
// writes in a folder, on macOS, every process that has a file or its current directory under it, or names it on its command
// line, is killed; the step goes on only once none is left.
import { execFile } from "./sans-invite.ts";
import { Undecided } from "./worktree-git.ts";

// The folder could not be looked at (no permission, no tool): not an answer about what runs in it.
export class ListingFailed extends Error {}

export type Quiet = (folder: string) => Promise<void>;

export type Probes = {
  platform: NodeJS.Platform;
  // The pids of the processes that hold something under `folder`, or name it.
  holders: (folder: string) => Promise<number[]>;
  kill: (pid: number) => void;
  wait: (ms: number) => Promise<void>;
  // How many times the folder is looked at, and the pause between two looks.
  rounds: number;
  pause: number;
};

const FAILED = "\0failed";
const run = (file: string, args: string[]): Promise<string> =>
  new Promise((done) => execFile(file, args, { encoding: "utf8", timeout: 60_000, maxBuffer: 16 << 20 }, (error, out) => done(error === null || (error as { code?: unknown }).code === 1 ? String(out) : FAILED)));

export const pidsOf = (text: string): number[] => [...new Set(text.split("\n").map((line) => /^\s*(\d+)\b/.exec(line)?.[1]).filter((pid): pid is string => pid !== undefined).map(Number))];

// `lsof +D` lists the open files and working directories under the folder (it exits 1 when there is none); `ps` the processes
// whose command line names it.
export async function macHolders(folder: string, self = process.pid): Promise<number[]> {
  // One after the other: `lsof` itself names the folder on its command line, and `ps` must not see it.
  const named = await run("/bin/ps", ["-axo", "pid=,command="]);
  const open = await run("/usr/sbin/lsof", ["-t", "+D", folder]);
  if (open === FAILED || named === FAILED) throw new ListingFailed(`the processes under ${folder} cannot be listed`);
  return [...new Set([...pidsOf(open), ...named.split("\n").filter((line) => line.includes(folder)).flatMap((line) => pidsOf(line))])].filter((pid) => pid !== self && pid !== process.ppid);
}

const real: Probes = {
  platform: process.platform,
  holders: macHolders,
  kill: (pid) => { try { process.kill(pid, "SIGKILL"); } catch { /* gone */ } },
  wait: (ms) => new Promise((done) => setTimeout(done, ms)),
  rounds: 5,
  pause: 200,
};

export const quietFolder = (probes: Partial<Probes> = {}): Quiet => {
  const p = { ...real, ...probes };
  return async (folder) => {
    if (p.platform !== "darwin") return;
    for (let round = 0; round < p.rounds; round++) {
      const found = await p.holders(folder);
      if (found.length === 0) return;
      for (const pid of found) p.kill(pid);
      await p.wait(p.pause);
    }
    const left = await p.holders(folder);
    if (left.length > 0) throw new Undecided(`${folder}: processes ${left.join(", ")} still run there and could not be stopped: nothing is written in it yet`);
  };
};
