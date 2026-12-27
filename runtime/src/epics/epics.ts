import { isParked, triesOf, TRIES_MAX, type Issue, type Gestures, parkForSupervisor } from "../kitchen/index.ts";
import { type Git, LABELS } from "../shared/index.ts";
import { bringBaseIn } from "../code-host/index.ts";
import { join } from "node:path";

export const waiting = (one: Issue) => one.labels.some((label) => label.startsWith("parked") || label === "human");
export const SPLIT = /^(?:The kitchen's manager: split|Split by the manager) into /;
export async function closeFinishedEpics(
  issues: Issue[],
  commentsOf: (issue: number) => Promise<Array<{ body: string }>>,
  act: Pick<Gestures, "close">,
  log: (line: string) => void,
  branches: readonly number[] = [],
): Promise<void> {
  const parents = new Set(issues.flatMap((one) => (one.epic === undefined ? [] : [one.epic])));
  for (const epic of issues.filter((one) => one.trusted && one.labels.includes("epic") && !parents.has(one.number) && !branches.includes(one.number))) {
    try {
      if (!(await commentsOf(epic.number)).some((one) => SPLIT.test(one.body))) continue;
      await act.close(epic.number, "Closed by the kitchen: every ticket it was split into is closed.", "completed");
      log(`#${epic.number} closed: its children are all closed`);
    } catch (error) {
      log(`#${epic.number} epic not closed — ${(error as Error).message}`);
    }
  }
}

export const epicBranch = (epic: number): string => `epic/${epic}`;
export const baseOf = (issue: Issue, base: string): string => (issue.epic === undefined ? base : epicBranch(issue.epic));

export const closeMergedChild = async (act: Pick<Gestures, "close">, issue: Issue): Promise<void> => {
  if (issue.epic !== undefined) await act.close(issue.number, `Merged into ${epicBranch(issue.epic)}: ships with #${issue.epic}.`, "completed");
};

type Opener = Pick<Gestures, "open" | "comment">;
export async function openEpicChild(act: Opener, epic: Issue, title: string, body: string, why: string, priority = epic.labels.filter((label) => /^prio:\d+$/.test(label))): Promise<number> {
  const child = await act.open(`Epic #${epic.number}: ${title}`, `Epic: #${epic.number}\n\n${body}`, ["fire", ...priority]);
  await act.comment(epic.number, `The kitchen: ${why}. Child #${child} is opened for it.`);
  return child;
}
export async function epicChildOfAction(act: Opener & Pick<Gestures, "labels">, epic: Issue, reason: string, log: (line: string) => void, tries?: EpicTries, details = ""): Promise<void> {
  if (tries !== undefined && (await countEpicTry(act, epic, reason, await tries.head(epic.number), await tries.comments(epic.number))) === "parked") return log(`#${epic.number} epic parked for the supervisor after ${TRIES_MAX} tries — ${reason}`);
  log(`#${epic.number} epic: child #${await openEpicChild(act, epic, `fix its pull request (${reason.slice(0, 50)})`, `The pull request of epic/${epic.number} cannot be merged: ${reason}. Fix it on the branch epic/${epic.number}.${details}`, reason)} opened — ${reason}`);
}

export type EpicTries = { head: (epic: number) => Promise<string>; comments: (epic: number) => Promise<string[]> };
export const epicTries = (git: Git, clone: string, comments: EpicTries["comments"]): EpicTries => ({
  head: async (epic) => (await git(clone, ["fetch", "--quiet", "origin"]), (await git(clone, ["rev-parse", `origin/${epicBranch(epic)}`])).trim()),
  comments,
});

const TRY_COMMENT = /^The kitchen: try (\d+)\/\d+ of this epic's pull request, at ([0-9a-f]{40,64}): /;
const FREE_RED = /^The kitchen: the CI of this epic's pull request is red at ([0-9a-f]{40,64}) after the chef approved it/;
export const freeRed = (head: string) => `The kitchen: the CI of this epic's pull request is red at ${head} after the chef approved it: it goes back to the pass, and this red costs no try.`;
const BACK = /^The kitchen: this epic is unparked with its pull request open/;
export async function countEpicTry(act: Pick<Gestures, "labels" | "comment">, epic: Issue, reason: string, head: string, all: readonly string[]): Promise<"again" | "parked"> {
  const comments = all.slice(all.findLastIndex((body) => BACK.test(body)) + 1);
  if (reason.startsWith("the CI is red") && comments.some((body) => FREE_RED.exec(body)?.[1] === head)) return "again";
  const seen = comments.map((body) => TRY_COMMENT.exec(body)).find((found) => found !== null && found[2] === head);
  const tries = seen === undefined || seen === null ? triesOf(epic.labels) + 1 : Number(seen[1]);
  if (seen === undefined) await act.comment(epic.number, `The kitchen: try ${tries}/${TRIES_MAX} of this epic's pull request, at ${head}: ${reason}.`);
  if (tries !== triesOf(epic.labels)) await act.labels(epic.number, [`try:${tries}`], epic.labels.filter((label) => /^try:\d+$/.test(label)));
  if (tries < TRIES_MAX) return "again";
  if (!epic.labels.includes(LABELS.parked)) {
    await parkForSupervisor(act, epic.number, `refused ${tries} times. Last reason: ${reason}`);
  }
  return "parked";
}

export async function backToThePass(state: { issues: Issue[]; prs: Array<{ issue: number }> }, act: Pick<Gestures, "labels" | "comment">, log: (line: string) => void): Promise<void> {
  const still = (one: Issue) => isParked(one) || one.labels.some((label) => label === LABELS.inPass || label === LABELS.approved || label === LABELS.taken || label === LABELS.human);
  for (const epic of state.issues.filter((one) => one.trusted && one.labels.includes(LABELS.epic) && state.prs.some((pr) => pr.issue === one.number) && !still(one))) {
    try {
      await act.comment(epic.number, "The kitchen: this epic is unparked with its pull request open: it goes back to the pass, and its tries start again from zero.");
      await act.labels(epic.number, [LABELS.inPass], epic.labels.filter((label) => /^try:\d+$/.test(label)));
      log(`#${epic.number} epic back in the pass, its tries from zero`);
    } catch (error) {
      log(`#${epic.number} epic not put back in the pass — ${(error as Error).message}`);
    }
  }
}

export async function keepEpicLabels<State extends { issues: Issue[]; epicBranches: number[] }>(state: State, act: Pick<Gestures, "labels">, log: (line: string) => void): Promise<State> {
  for (const epic of state.issues.filter((one) => state.epicBranches.includes(one.number) && !one.labels.includes(LABELS.epic))) {
    epic.labels.push(LABELS.epic);
    await act.labels(epic.number, [LABELS.epic]).then(
      () => log(`#${epic.number} gets its epic label back: its branch ${epicBranch(epic.number)} exists`),
      (error: Error) => log(`#${epic.number} epic label not put back — ${error.message}`),
    );
  }
  return state;
}

export const doneWhen = (body: string): string => {
  const lines = body.split("\n");
  const at = lines.findIndex((line) => /done when/i.test(line));
  const next = lines.findIndex((line, i) => i > at && /^#/.test(line));
  return at < 0 ? "" : lines.slice(at, next < 0 ? undefined : next).join("\n").trim();
};

type Deps = { act: Pick<Gestures, "labels" | "open" | "comment" | "openEpicPr" | "childrenOf" | "body">; git: Git; clone: string; worktrees: string; base: string; log: (line: string) => void };

export async function openFinishedEpics(state: { issues: Issue[]; prs: Array<{ issue: number }>; epicBranches: number[] }, deps: Deps): Promise<void> {
  const { act, git, clone, base, log } = deps;
  const busy = new Set([...state.issues.flatMap((one) => (one.epic === undefined ? [] : [one.epic])), ...state.prs.map((pr) => pr.issue)]);
  const epics = state.issues.filter((one) => one.trusted && one.labels.includes("epic") && state.epicBranches.includes(one.number) && !busy.has(one.number) && !waiting(one));
  if (epics.length > 0) await git(clone, ["fetch", "--quiet", "--prune", "origin"]);
  for (const epic of epics) {
    const branch = epicBranch(epic.number);
    const wt = join(deps.worktrees, `epic-${epic.number}`);
    try {
      if ((await git(clone, ["rev-list", "--count", `origin/${base}..origin/${branch}`])).trim() === "0") continue;
      if (!("sha" in await bringBaseIn(git, clone, wt, branch, base))) {
        const child = await openEpicChild(act, epic, `merge ${base} into ${branch}`, `The branch ${branch} conflicts with ${base}: merge \`origin/${base}\` into it and resolve the conflicts.`, `its branch conflicts with ${base}`);
        log(`#${epic.number} epic: ${base} conflicts, child #${child} opened`);
        continue;
      }
      const children = (await act.childrenOf(epic.number)).filter((one) => new RegExp(`^Epic: #${epic.number}\\b`, "m").test(one.body) && !one.dropped).map((one) => `- #${one.number} — ${one.title}`);
      await act.openEpicPr(epic.number, base, epic.title, [`Closes #${epic.number}`, doneWhen(await act.body(epic.number)), children.length > 0 ? `## Children\n\n${children.join("\n")}` : ""].filter((part) => part !== "").join("\n\n"));
      await act.labels(epic.number, ["in-pass"]);
      log(`#${epic.number} epic: pull request opened on ${base}`);
    } catch (error) {
      log(`#${epic.number} epic PR not opened — ${(error as Error).message}`);
    }
  }
}

const USER_SECTION = /^## What changes for the user\n[\s\S]*?(?=^#{1,2} |^VERDICT:|(?![\s\S]))/m;
export async function userChangesInBody(act: Pick<Gestures, "prBody" | "setPrBody">, pr: number, answer: string): Promise<void> {
  const section = USER_SECTION.exec(answer)?.[0].trim() ?? "";
  if (section === "") return;
  await act.setPrBody(pr, `${(await act.prBody(pr)).replace(USER_SECTION, "").trimEnd()}\n\n${section}\n`);
}

export const siblingDependencies = (body: string, opened: readonly number[]): string =>
  body.replace(/^([ \t]*(?:[-*+][ \t]+)?)Depends on tickets?[ \t]+(\d+(?:[ \t]*(?:,|and|&)[ \t]*\d+)*)[ \t]*[.;]?[ \t]*$/gim, (_line, lead: string, ks: string) => {
    const numbers = [...ks.matchAll(/\d+/g)].map((k) => Number(k[0])).filter((k) => k >= 1 && k <= opened.length).map((k) => `#${opened[k - 1]}`);
    return numbers.length === 0 ? "" : `${lead}Depends on ${numbers.join(", ")}`;
  }).replace(/\n{3,}/g, "\n\n");
