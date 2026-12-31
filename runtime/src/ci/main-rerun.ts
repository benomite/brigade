import { readState, writeState } from "../shared/index.ts";
import type { Gestures } from "../kitchen/index.ts";
import type { Run } from "../code-host/index.ts";

const RED = new Set(["failure", "timed_out"]);
type Deps = { file: string; head: () => Promise<string | undefined>; waitedFor: (sha: string, red: Run[]) => Promise<boolean>; act: Pick<Gestures, "runs" | "rerunFailed">; log: (line: string) => void };

export function mainRerun({ file, head, waitedFor, act, log }: Deps) {
  return async function rerunRedMain(): Promise<void> {
    const sha = await head();
    if (sha === undefined) return;
    const done: string[] = readState(file, [], log), runs = await act.runs(sha);
    if (done.includes(sha) || runs.length === 0 || runs.some((run) => run.status !== "completed")) return;
    const latest = [...new Map([...runs].sort((a, b) => a.id - b.id).map((run) => [run.name, run])).values()];
    const red = latest.filter((run) => RED.has(run.conclusion ?? ""));
    if (red.length === 0 || (await waitedFor(sha, red))) return;
    writeState(file, [...done, sha].slice(-20));
    for (const run of red) await act.rerunFailed(run.id);
    log(`main is red on ${sha.slice(0, 7)}: its failed jobs run again once`);
  };
}
