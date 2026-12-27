import { readState, writeState } from "../shared/index.ts";
import type { Gestures } from "../kitchen/index.ts";

const RED = new Set(["failure", "timed_out"]);
type Deps = { file: string; head: () => Promise<string | undefined>; act: Pick<Gestures, "runs" | "rerunFailed">; log: (line: string) => void };

export function mainRerun({ file, head, act, log }: Deps) {
  return async function rerunRedMain(): Promise<void> {
    const sha = await head();
    if (sha === undefined) return;
    const done: string[] = readState(file, [], log);
    if (done.includes(sha)) return;
    const runs = await act.runs(sha);
    if (runs.length === 0 || runs.some((run) => run.status !== "completed")) return;
    const latest = [...new Map([...runs].sort((a, b) => a.id - b.id).map((run) => [run.name, run])).values()];
    const red = latest.filter((run) => RED.has(run.conclusion ?? ""));
    if (red.length === 0) return;
    writeState(file, [...done, sha].slice(-20));
    for (const run of red) await act.rerunFailed(run.id);
    log(`main is red on ${sha.slice(0, 7)} (${red.map((run) => run.name).join(", ")}): its failed jobs run again once`);
  };
}
