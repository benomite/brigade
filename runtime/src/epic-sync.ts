// An open epic's branch takes `main` in while the epic is cooked (#4953), so it never falls far behind. When the base is
// green and has moved since the last look, and at most once an hour per epic, the base is merged into the branch with a
// real merge commit. A conflict pushes nothing and opens one child at `prio:0` naming the files; that open child is the
// memory against a second one, and the last look (its time and the base's commit) is a file, so a restart keeps both.
// An epic whose final pull request is at the pass or waits for the chef is not changed, unless it conflicts.
// A ticket's branch is never touched: it takes the epic's branch in at its own next step (`prepare`), no try counted.
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { repairTitle, resultOf } from "./epic-ci.ts";
import { epicBranch, openEpicChild } from "./epics.ts";
import type { Issue } from "./kitchen/decide.ts";
import type { Gestures, Gh } from "./kitchen/github.ts";
import type { Git } from "./kitchen/kitchen.ts";

export const SYNC_EVERY_MS = 60 * 60_000;
export const syncTitle = (epic: number, base: string) => `Epic #${epic}: merge ${base} into ${epicBranch(epic)}`;
type Look = { at: number; base: string };
type Deps = { act: Pick<Gestures, "open" | "comment">; git: Git; gh: Gh; repo: string; clone: string; worktrees: string; base: string; state: string; now: () => number; log: (line: string) => void };

export async function syncEpicBranches(state: { issues: Issue[]; prs: Array<{ issue: number }>; epicBranches: number[] }, deps: Deps): Promise<void> {
  const { act, git, gh, repo, clone, base, log } = deps;
  const file = join(deps.state, "epic-sync.json");
  const looks = (existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) : {}) as Record<number, Look>;
  const due = state.issues.filter((one) => one.trusted && one.labels.includes("epic") && state.epicBranches.includes(one.number)
    && deps.now() - (looks[one.number]?.at ?? Number.NEGATIVE_INFINITY) >= SYNC_EVERY_MS
    && !state.issues.some((child) => child.epic === one.number && (child.title === syncTitle(one.number, base) || child.title === repairTitle(one.number))));
  if (due.length === 0) return;
  try {
    await git(clone, ["fetch", "--quiet", "--prune", "origin"]);
    const tip = (await git(clone, ["rev-parse", `origin/${base}`])).trim();
    const todo = due.filter((one) => looks[one.number]?.base !== tip);
    if (todo.length === 0 || (await resultOf(gh, repo, base, tip)).state !== "green") return;
    for (const epic of todo) {
      const branch = epicBranch(epic.number);
      const wt = join(deps.worktrees, `epic-${epic.number}`);
      // At the pass or waiting for the chef: the branch changes only to say it conflicts.
      const quiet = state.prs.some((pr) => pr.issue === epic.number) || epic.labels.some((label) => label === "in-pass" || label === "human" || label.startsWith("parked"));
      try {
        if (await git(clone, ["merge-base", "--is-ancestor", `origin/${base}`, `origin/${branch}`]).then(() => true, () => false)) continue;
        await git(clone, ["worktree", "remove", "--force", wt]).catch(() => "");
        await git(clone, ["worktree", "add", "--force", "--detach", wt, `origin/${branch}`]);
        if (await git(wt, ["merge", "--no-ff", "--no-edit", `origin/${base}`]).then(() => true, () => false)) {
          if (quiet) continue;
          await git(wt, ["push", "--quiet", "origin", `HEAD:refs/heads/${branch}`]);
          log(`#${epic.number} epic: ${base} merged into ${branch}`);
          continue;
        }
        const files = (await git(wt, ["diff", "--name-only", "--diff-filter=U"])).split("\n").filter(Boolean);
        await git(wt, ["merge", "--abort"]).catch(() => "");
        if (state.issues.some((child) => child.epic === epic.number && (quiet || child.title === syncTitle(epic.number, base)))) continue;
        const title = syncTitle(epic.number, base);
        const child = await openEpicChild(act, epic, title.replace(/^Epic #\d+: /, ""), `The branch ${branch} conflicts with ${base}. Merge \`origin/${base}\` into it and resolve the conflicts in:\n\n${files.map((name) => `- \`${name}\``).join("\n")}`, `its branch conflicts with ${base}`, ["prio:0"]);
        state.issues.push({ number: child, title, labels: ["fire", "prio:0"], trusted: true, dependsOn: [], epic: epic.number });
        log(`#${epic.number} epic: ${base} conflicts with ${branch} (${files.join(", ")}), child #${child} opened`);
      } catch (error) {
        log(`#${epic.number} epic branch not brought up to date — ${(error as Error).message}`);
      } finally {
        looks[epic.number] = { at: deps.now(), base: tip };
        await git(clone, ["worktree", "remove", "--force", wt]).catch(() => "");
      }
    }
  } catch (error) {
    log(`epic branches not brought up to date — ${(error as Error).message}`);
  } finally {
    writeFileSync(file, JSON.stringify(looks));
  }
}
