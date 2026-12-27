// The agents the kitchen runs, as files: each run is a directory under the project's state, launched through
// the relay (`relais.ts`) so it outlives the kitchen. A restarted kitchen finds the same runs: nothing lives in memory.
import { spawn, attempt, readJson, readState, readText, writeState } from "../shared/index.ts";
import { existsSync, mkdirSync, readdirSync, renameSync, rmSync } from "node:fs";
import { join } from "node:path";
import { ENGINES, engine, type Engine } from "../engine/index.ts";
import { finalAnswer } from "./final-answer.ts";
import type { RelayInstruction, RelayEnd } from "../relay/index.ts";
export { sessionOf } from "./lost-shell.ts";
export type Kind = "cook" | "pass" | "manager" | "supervisor" | "second";
// `engine`: the id of the engine that cooked the run (absent from a run of before the switch).
export type RunMeta = { kind: Kind; issue: number | null; pr: number | null; started: number; worktree: string | null; given?: number[]; engine?: string };
export type Run = RunMeta & { name: string; dir: string };
export type Finished = Run & { end: RelayEnd; result: string };
const RELAY = join(import.meta.dirname, "..", "relay", "relais.ts");
export const runName = (kind: Kind, issue: number | null) => (issue === null ? kind : `${kind}-${issue}`);
const files = (dir: string) => ({ meta: join(dir, "meta.json"), relay: join(dir, "relay.json"), stream: join(dir, "stream.jsonl"), pid: join(dir, "agent.pid"), end: join(dir, "end.json") });
function alive(dir: string, name: string): boolean {
  const pid = readJson<{ pid?: number } | null>(files(dir).relay, null)?.pid;
  if (pid === undefined || !attempt(() => process.kill(pid, 0), false)) return false;
  // A recycled pid must still be this relay; one still showing the kitchen's own cmdline is a relay not yet exec'd.
  const cmd = readText(`/proc/${pid}/cmdline`, null);
  return cmd === null || cmd.split("\0").includes(name) || cmd === readText("/proc/self/cmdline", cmd);
}
// The text the agent ended on, from the `result` of each of its turns (final-answer.ts).
// No stream: the agent never started.
// Read with the engine that cooked the run (its `meta.json`); a run with no record, or one of an engine no longer offered, with the default one.
export const engineOfRun = (id: string | undefined, engines: readonly Engine[] = ENGINES): Engine => engines.find((one) => one.id === id) ?? engine;
export const resultOf = (stream: string, id?: string, engines: readonly Engine[] = ENGINES): string => finalAnswer(engineOfRun(id, engines).readAnswers(readText(stream)));
// A run whose `meta.json` is missing or cannot be read is put away in `done/`, its broken file set aside there (#6402).
export function listRuns(root: string, log: (line: string) => void): { running: Run[]; finished: Finished[] } {
  const running: Run[] = [], finished: Finished[] = [];
  if (!existsSync(root)) return { running, finished };
  for (const name of readdirSync(root)) {
    const dir = join(root, name);
    const meta = readState<RunMeta | null>(files(dir).meta, null, log);
    if (meta === null) { forget({ name, dir, started: Date.now() } as Run); continue; }
    const run = { ...meta, name, dir };
    // Not alive and no end yet: read it again, a relay may have written it and exited since the first read. Still none: it died
    // with the machine, and ended with nothing to say.
    const end = readJson<RelayEnd | null>(files(dir).end, null) ?? (alive(dir, name) ? "running" : readJson<RelayEnd | null>(files(dir).end, null));
    if (end === "running") running.push(run);
    else finished.push({ ...run, end: end ?? { code: null, signal: null, erreur: "its relay is gone", masques: 0 }, result: end === null ? "" : resultOf(files(dir).stream, meta.engine) });
  }
  return { running, finished };
}
// Done with a finished run: its directory moves to `done/`, so the next turn
// does not see it again and its stream can still be read. The last 100 stay.
export function forget(run: Run) {
  const done = join(run.dir, "..", "..", "done");
  mkdirSync(done, { recursive: true });
  const target = join(done, `${run.started}-${run.name}`);
  rmSync(target, { recursive: true, force: true }); // an older copy under the same name would refuse the move, and the run would end again every turn (#5923)
  renameSync(run.dir, target);
  for (const old of readdirSync(done).sort().slice(0, -100)) rmSync(join(done, old), { recursive: true, force: true });
}
export type Launch = { command: string; args: string[]; input: string; cwd: string; env: NodeJS.ProcessEnv; secrets: Record<string, string>; engine?: string; temp?: string };
export function startRun(root: string, meta: Omit<RunMeta, "started">, launch: Launch): Run {
  const name = runName(meta.kind, meta.issue);
  const dir = join(root, name);
  rmSync(dir, { recursive: true, force: true });
  mkdirSync(dir, { recursive: true });
  const full: RunMeta = { ...meta, started: Date.now(), ...(launch.engine === undefined ? {} : { engine: launch.engine }) };
  writeState(files(dir).meta, full);
  const relay = spawn(process.execPath, [RELAY, name], { detached: true, stdio: ["pipe", "ignore", "ignore"], env: process.env });
  relay.stdin?.on("error", () => {});
  const { stream: flux, pid, end: fin, relay: relayFile } = files(dir);
  const order: RelayInstruction = { commande: launch.command, args: launch.args, entree: launch.input, cwd: launch.cwd, env: launch.env, flux, pid, fin, secrets: launch.secrets, graceMs: 10_000, ...(launch.temp === undefined ? {} : { temporaire: launch.temp }) };
  relay.stdin?.end(`${JSON.stringify(order)}\n`);
  writeState(relayFile, { pid: relay.pid, run: name });
  relay.unref();
  return { ...full, name, dir };
}
