// A red base branch whose runs are all over has its failed jobs run again once per commit, by the kitchen itself: a flaky
// test that passes on rerun never holds the kitchen until a person reruns it. The commits already rerun are kept in
// `main-reruns.json` in the project's state, so a restart does not rerun one twice; a rerun that is red again is left to
// the supervisor's reading of the base.
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import type { Gestures } from "./kitchen/github.ts";

const RED = new Set(["failure", "timed_out"]);
type Deps = { file: string; head: () => Promise<string | undefined>; act: Pick<Gestures, "runs" | "rerunFailed">; log: (line: string) => void };

export function mainRerun({ file, head, act, log }: Deps) {
  return async function rerunRedMain(): Promise<void> {
    const sha = await head();
    if (sha === undefined) return;
    const done: string[] = existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) : [];
    if (done.includes(sha)) return;
    const runs = await act.runs(sha);
    // Still running, or green: nothing to rerun yet. Only the latest run of each workflow counts.
    if (runs.length === 0 || runs.some((run) => run.status !== "completed")) return;
    const latest = [...new Map([...runs].sort((a, b) => a.id - b.id).map((run) => [run.name, run])).values()];
    const red = latest.filter((run) => RED.has(run.conclusion ?? ""));
    if (red.length === 0) return;
    writeFileSync(file, JSON.stringify([...done, sha].slice(-20)));
    for (const run of red) await act.rerunFailed(run.id);
    log(`main is red on ${sha.slice(0, 7)} (${red.map((run) => run.name).join(", ")}): its failed jobs run again once`);
  };
}
