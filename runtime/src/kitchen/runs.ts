// The agents the kitchen runs, as files: each run is a directory under the
// project's state, launched through the relay (`relais.ts`) so it outlives
// the kitchen. A restarted kitchen lists the same directories and finds the
// same runs: nothing about them lives in memory.
import { spawn } from "../sans-invite.ts";
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { finalAnswer } from "../final-answer.ts";
import { ecrireAtomique, type ConsigneDuRelais, type FinDuRelais } from "../relais.ts";
export type Kind = "cook" | "pass" | "manager" | "supervisor";
export type RunMeta = { kind: Kind; issue: number | null; pr: number | null; started: number; worktree: string | null; given?: number[] };
export type Run = RunMeta & { name: string; dir: string };
export type Finished = Run & { end: FinDuRelais; result: string };
const RELAY = join(import.meta.dirname, "..", "relais.ts");
export const runName = (kind: Kind, issue: number | null) => (issue === null ? kind : `${kind}-${issue}`);
const files = (dir: string) => ({ meta: join(dir, "meta.json"), relay: join(dir, "relay.json"), stream: join(dir, "stream.jsonl"), pid: join(dir, "agent.pid"), end: join(dir, "end.json") });
const readJson = <T>(file: string): T | null => {
  try { return JSON.parse(readFileSync(file, "utf8")) as T; } catch { return null; }
};
function alive(dir: string, name: string): boolean {
  try {
    const { pid } = JSON.parse(readFileSync(files(dir).relay, "utf8")) as { pid: number };
    process.kill(pid, 0);
    // A recycled pid must still be this relay; one still showing the kitchen's own cmdline is a relay not yet exec'd.
    try { const cmd = readFileSync(`/proc/${pid}/cmdline`, "utf8"); return cmd.split("\0").includes(name) || cmd === readFileSync("/proc/self/cmdline", "utf8"); } catch { return true; }
  } catch { return false; }
}
// The text the agent ended on, from the `result` of each of its turns (final-answer.ts).
export function resultOf(stream: string): string {
  const answers: string[] = [];
  // A line that is no JSON (the agent was cut while writing it) is skipped; no stream: the agent never started.
  for (const line of existsSync(stream) ? readFileSync(stream, "utf8").split("\n") : []) {
    try {
      const event = JSON.parse(line) as { type?: string; result?: string };
      if (event.type === "result" && typeof event.result === "string") answers.push(event.result);
    } catch {}
  }
  return finalAnswer(answers);
}
export function listRuns(root: string): { running: Run[]; finished: Finished[] } {
  const running: Run[] = [];
  const finished: Finished[] = [];
  if (!existsSync(root)) return { running, finished };
  for (const name of readdirSync(root)) {
    const dir = join(root, name);
    const meta = readJson<RunMeta>(files(dir).meta);
    if (meta === null) {
      rmSync(dir, { recursive: true, force: true });
      continue;
    }
    const run = { ...meta, name, dir };
    // Not alive and no end yet: read it again, a relay may have written it and exited since the first read. Still none: it died
    // with the machine, and ended with nothing to say.
    const end = readJson<FinDuRelais>(files(dir).end) ?? (alive(dir, name) ? "running" : readJson<FinDuRelais>(files(dir).end));
    if (end === "running") running.push(run);
    else finished.push({ ...run, end: end ?? { code: null, signal: null, erreur: "its relay is gone", masques: 0 }, result: end === null ? "" : resultOf(files(dir).stream) });
  }
  return { running, finished };
}
// The worktrees where an agent is at work, read from the runs' files without their streams: the kitchen's git removes no
// entry of theirs (#5111).
export const worktreesAtWork = (root: string): string[] => (existsSync(root) ? readdirSync(root) : []).flatMap((name) => {
  const dir = join(root, name), worktree = readJson<RunMeta>(files(dir).meta)?.worktree;
  return worktree && !existsSync(files(dir).end) && alive(dir, name) ? [worktree] : [];
});
// Done with a finished run: its directory moves to `done/`, so the next turn
// does not see it again and its stream can still be read. The last 100 stay.
export function forget(run: Run) {
  const done = join(run.dir, "..", "..", "done");
  mkdirSync(done, { recursive: true });
  renameSync(run.dir, join(done, `${run.started}-${run.name}`));
  for (const old of readdirSync(done).sort().slice(0, -100)) rmSync(join(done, old), { recursive: true, force: true });
}
export type Launch = { command: string; args: string[]; input: string; cwd: string; env: NodeJS.ProcessEnv; secrets: Record<string, string> };
export function startRun(root: string, meta: Omit<RunMeta, "started">, launch: Launch): Run {
  const name = runName(meta.kind, meta.issue);
  const dir = join(root, name);
  rmSync(dir, { recursive: true, force: true });
  mkdirSync(dir, { recursive: true });
  const full: RunMeta = { ...meta, started: Date.now() };
  writeFileSync(files(dir).meta, JSON.stringify(full));
  const relay = spawn(process.execPath, [RELAY, name], { detached: true, stdio: ["pipe", "ignore", "ignore"], env: process.env });
  relay.stdin?.on("error", () => {});
  const { stream: flux, pid, end: fin } = files(dir);
  const order: ConsigneDuRelais = { commande: launch.command, args: launch.args, entree: launch.input, cwd: launch.cwd, env: launch.env, flux, pid, fin, secrets: launch.secrets, graceMs: 10_000 };
  relay.stdin?.end(`${JSON.stringify(order)}\n`);
  ecrireAtomique(files(dir).relay, JSON.stringify({ pid: relay.pid, run: name }));
  relay.unref();
  return { ...full, name, dir };
}
