import { join } from "node:path";
import { readState, writeState, type Git, unlessTimedOut } from "../shared/index.ts";
import { bringBaseIn } from "../code-host/index.ts";
import { repairTitle } from "./epic-ci.ts";
import { epicBranch, openEpicChild } from "./epics.ts";
import type { Issue, Gestures } from "../kitchen/index.ts";

export const SYNC_EVERY_MS = 60 * 60_000;
export const syncTitle = (epic: number, base: string) => `Epic #${epic}: merge ${base} into ${epicBranch(epic)}`;
type Look = { at: number; base: string };
type Deps = { act: Pick<Gestures, "open" | "comment" | "result" | "hasRun">; git: Git; clone: string; worktrees: string; base: string; state: string; now: () => number; log: (line: string) => void };

export const STALE_AFTER_MS = 15 * 60_000;
type Stale = { sha: string; since: number; tried: boolean; logged: boolean };
export async function syncEpicBranches(state: { issues: Issue[]; prs: Array<{ issue: number }>; epicBranches: number[] }, deps: Deps): Promise<void> {
  const { act, git, clone, base, log } = deps;
  const read = <T>(name: string) => readState<Record<number, T>>(join(deps.state, name), {}, log);
  const looks = read<Look>("epic-sync.json");
  const stale = read<Stale>("epic-stale.json");
  const epics = state.issues.filter((one) => one.trusted && one.labels.includes("epic") && state.epicBranches.includes(one.number));
  const childOpen = (epic: number, ...titles: string[]) => state.issues.some((child) => child.epic === epic && titles.includes(child.title));
  const quietOf = (epic: Issue) => state.prs.some((pr) => pr.issue === epic.number) || epic.labels.some((label) => label === "in-pass" || label === "human" || label.startsWith("parked"));
  if (epics.length === 0) return;
  const bringIn = async (epic: Issue, quiet: boolean): Promise<string> => {
    const branch = epicBranch(epic.number);
    const wt = join(deps.worktrees, `epic-${epic.number}`);
    try {
      if (await git(clone, ["merge-base", "--is-ancestor", `origin/${base}`, `origin/${branch}`]).then(() => true, unlessTimedOut(() => false))) return "";
      const done = await bringBaseIn(git, clone, wt, branch, base, !quiet);
      if ("sha" in done) return quiet ? "" : (log(`#${epic.number} epic: ${base} merged into ${branch}`), done.sha);
      const { files } = done, title = syncTitle(epic.number, base);
      if (state.issues.some((child) => child.epic === epic.number && (quiet || child.title === title))) return "";
      const child = await openEpicChild(act, epic, title.replace(/^Epic #\d+: /, ""), `The branch ${branch} conflicts with ${base}. Merge \`origin/${base}\` into it and resolve the conflicts in:\n\n${files.map((name) => `- \`${name}\``).join("\n")}`, `its branch conflicts with ${base}`, ["prio:0"]);
      state.issues.push({ number: child, title, labels: ["fire", "prio:0"], trusted: true, dependsOn: [], epic: epic.number });
      log(`#${epic.number} epic: ${base} conflicts with ${branch} (${files.join(", ")}), child #${child} opened`);
    } catch (error) {
      log(`#${epic.number} epic branch not brought up to date — ${(error as Error).message}`);
    }
    return "";
  };
  try {
    await git(clone, ["fetch", "--quiet", "--prune", "origin"]);
    const tip = (await git(clone, ["rev-parse", `origin/${base}`])).trim();
    let baseGreen: Promise<boolean> | undefined;
    const green = () => (baseGreen ??= act.result(base, tip).then((result) => result.state === "green"));
    const due = epics.filter((one) => !one.labels.includes("parked") && deps.now() - (looks[one.number]?.at ?? Number.NEGATIVE_INFINITY) >= SYNC_EVERY_MS
      && !childOpen(one.number, syncTitle(one.number, base), repairTitle(one.number)) && looks[one.number]?.base !== tip);
    if (due.length > 0 && (await green())) for (const epic of due) {
      await bringIn(epic, quietOf(epic));
      looks[epic.number] = { at: deps.now(), base: tip };
    }
    for (const epic of epics.filter((one) => !quietOf(one) && !childOpen(one.number, repairTitle(one.number)))) {
      try {
        const branch = epicBranch(epic.number);
        const sha = (await git(clone, ["rev-parse", `origin/${branch}`])).trim();
        const files = (await git(clone, ["ls-tree", "--name-only", `origin/${branch}`, ".github/workflows/"])).split("\n").filter((name) => /\.ya?ml$/.test(name));
        const starts = (await Promise.all(files.map((name) => git(clone, ["show", `origin/${branch}:${name}`])))).some((text) => /epic\/\*\*/.test(text));
        if (files.length === 0 || starts || (await act.hasRun(branch, sha))) { delete stale[epic.number]; continue; }
        const rec = stale[epic.number]?.sha === sha ? stale[epic.number] as Stale : (stale[epic.number] = { sha, since: deps.now(), tried: false, logged: false });
        if (deps.now() - rec.since < STALE_AFTER_MS || rec.logged) continue;
        if (rec.tried) {
          rec.logged = true;
          log(`#${epic.number} epic: still no run for ${sha.slice(0, 7)} of ${branch} after ${base} was merged in or conflicted: its workflows have no \`push\` on \`epic/**\``);
        } else if (await green()) {
          const pushed = await bringIn(epic, false);
          looks[epic.number] = { at: deps.now(), base: tip };
          stale[epic.number] = { sha: pushed || sha, since: deps.now(), tried: true, logged: false };
        }
      } catch (error) {
        log(`#${epic.number} epic branch with no run not checked — ${(error as Error).message}`);
      }
    }
  } catch (error) {
    log(`epic branches not brought up to date — ${(error as Error).message}`);
  } finally {
    writeState(join(deps.state, "epic-sync.json"), looks);
    writeState(join(deps.state, "epic-stale.json"), stale);
  }
}
