// An epic the manager split stays open after its children close, and a child that depends on it would wait for ever:
// the kitchen closes it once every child is closed (#4672).
import { isParked, LABELS, triesOf, TRIES_MAX, type Issue, type PullRequest } from "./kitchen/decide.ts";
import type { Gestures } from "./kitchen/github.ts";
import type { Gh } from "./kitchen/github.ts";
import type { Git } from "./kitchen/kitchen.ts";
import { unlessTimedOut } from "./worktree-git.ts";
import { join } from "node:path";

// The manager's split comment: `The kitchen's manager: split into #…` since #4878, `Split by the manager into #…` before.
export const SPLIT = /^(?:The kitchen's manager: split|Split by the manager) into /;
export async function closeFinishedEpics(
  issues: Issue[],
  commentsOf: (issue: number) => Promise<Array<{ body: string }>>,
  act: Pick<Gestures, "close">,
  log: (line: string) => void,
  branches: readonly number[] = [],
): Promise<void> {
  const parents = new Set(issues.flatMap((one) => (one.epic === undefined ? [] : [one.epic])));
  // An epic with an open child is not done, and one with a branch ends in its own PR (openFinishedEpics); the issues list holds open tickets only, so any other child is closed.
  for (const epic of issues.filter((one) => one.trusted && one.labels.includes("epic") && !parents.has(one.number) && !branches.includes(one.number))) {
    try {
      const split = (await commentsOf(epic.number)).find((one) => SPLIT.test(one.body));
      if (split === undefined) continue;
      await act.close(epic.number, "Closed by the kitchen: every ticket it was split into is closed.", "completed");
      log(`#${epic.number} closed: its children are all closed`);
    } catch (error) {
      log(`#${epic.number} epic not closed — ${(error as Error).message}`);
    }
  }
}

// An epic's children are cooked, judged and merged on its branch; every other ticket goes to the base branch.
export const epicBranch = (epic: number): string => `epic/${epic}`;
export const baseOf = (issue: Issue, base: string): string => (issue.epic === undefined ? base : epicBranch(issue.epic));

// A merge into an epic's branch does not close the child by itself (`Closes #N` acts on the default branch only).
export const closeMergedChild = async (act: Pick<Gestures, "close">, issue: Issue): Promise<void> => {
  if (issue.epic === undefined) return;
  await act.close(issue.number, `Merged into ${epicBranch(issue.epic)}: ships with #${issue.epic}.`, "completed");
};

// One child for an epic whose branch cannot reach `main` by itself; the epic waits while it is open. The epic records why
// in a comment: a refusal by the pass recorded there cancels the chef's earlier approvals (chef-approval.ts, #4878).
type Opener = Pick<Gestures, "open" | "comment">;
export async function openEpicChild(act: Opener, epic: Issue, title: string, body: string, why: string, priority = epic.labels.filter((label) => /^prio:\d+$/.test(label))): Promise<number> {
  const child = await act.open(`Epic #${epic.number}: ${title}`, `Epic: #${epic.number}\n\n${body}`, ["fire", ...priority]);
  await act.comment(epic.number, `The kitchen: ${why}. Child #${child} is opened for it.`);
  return child;
}
// `tries`: this reason counts as one try of the epic's final PR (spec 8.3), once per head; at the third no child opens.
export async function epicChildOfAction(act: Opener & Pick<Gestures, "labels">, epic: Issue, reason: string, log: (line: string) => void, tries?: EpicTries): Promise<void> {
  if (tries !== undefined && (await countEpicTry(act, epic, reason, await tries.head(epic.number), await tries.comments(epic.number))) === "parked") return log(`#${epic.number} epic parked for the supervisor after ${TRIES_MAX} tries — ${reason}`);
  log(`#${epic.number} epic: child #${await openEpicChild(act, epic, `fix its pull request (${reason.slice(0, 50)})`, `The pull request of epic/${epic.number} cannot be merged: ${reason}. Fix it on the branch epic/${epic.number}.`, reason)} opened — ${reason}`);
}

// What an epic's tries need: the head of its branch now, and its trusted comments (oldest first), where each counted head is written.
export type EpicTries = { head: (epic: number) => Promise<string>; comments: (epic: number) => Promise<string[]> };
export const epicTries = (git: Git, clone: string, comments: EpicTries["comments"]): EpicTries => ({
  head: async (epic) => (await git(clone, ["fetch", "--quiet", "origin"]), (await git(clone, ["rev-parse", `origin/${epicBranch(epic)}`])).trim()),
  comments,
});

// One try of an epic's final PR, in its own `try:N` label: a pass refusal, a red CI, missing or old captures. A head already written in
// a comment of the epic counts once, so a turn read again or a restart adds nothing. The third parks the epic for the supervisor.
// A conflict and the chef's send-back never come here; nor does the red CI of a head the chef approved (`FREE_RED`). Only the
// comments after the epic's last return to the pass (`BACK`) count: its tries start again from zero (#5105).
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
    await act.labels(epic.number, [LABELS.parked], [LABELS.inPass, LABELS.taken]);
    await act.comment(epic.number, `Parked for the supervisor: refused ${tries} times. Last reason: ${reason}`);
  }
  return "parked";
}

// An epic parked at its third try loses `in-pass`; unparked with its pull request still open, nothing else would move it: it goes
// back to the pass, its tries from zero. The comment comes first: a kitchen stopped before the labels writes both again (#5105).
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

// An open issue whose branch `epic/N` exists is an epic, whatever its labels say (#5423): a lost `epic` label is put back, and this
// turn already reads it, so its pull request is judged on its epic branch even if GitHub refuses the label.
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

// The ticket that takes an epic's captures when its final PR has none, or old ones (spec 8.3); the caller opens only one at a time.
export const openCapturesChild = (act: Opener, epic: Issue, reason: string): Promise<number> =>
  openEpicChild(act, epic, "take its captures", `Captures of epic #${epic.number}\n\nTake the captures of epic #${epic.number}: ${reason}.`, reason);

// The epic's own "Done when" section, up to the next heading.
export const doneWhen = (body: string): string => {
  const lines = body.split("\n");
  const at = lines.findIndex((line) => /done when/i.test(line));
  if (at < 0) return "";
  const next = lines.findIndex((line, i) => i > at && /^#/.test(line));
  return lines.slice(at, next < 0 ? undefined : next).join("\n").trim();
};

type Deps = { act: Pick<Gestures, "labels" | "open" | "comment" | "openEpicPr">; git: Git; gh: Gh; repo: string; clone: string; worktrees: string; base: string; log: (line: string) => void };

// An epic with a branch, no open child, no open PR and a branch ahead of the base gets the base merged in, then its PR;
// a conflict opens one child instead (#4701). It is not looked at again while that child or PR is open.
export async function openFinishedEpics(state: { issues: Issue[]; prs: Array<{ issue: number }>; epicBranches: number[] }, deps: Deps): Promise<void> {
  const { act, git, gh, repo, clone, base, log } = deps;
  const busy = new Set([...state.issues.flatMap((one) => (one.epic === undefined ? [] : [one.epic])), ...state.prs.map((pr) => pr.issue)]);
  const waiting = (one: Issue) => one.labels.some((label) => label.startsWith("parked") || label === "human");
  const epics = state.issues.filter((one) => one.trusted && one.labels.includes("epic") && state.epicBranches.includes(one.number) && !busy.has(one.number) && !waiting(one));
  if (epics.length > 0) await git(clone, ["fetch", "--quiet", "--prune", "origin"]);
  for (const epic of epics) {
    const branch = epicBranch(epic.number);
    const wt = join(deps.worktrees, `epic-${epic.number}`);
    try {
      if ((await git(clone, ["rev-list", "--count", `origin/${base}..origin/${branch}`])).trim() === "0") continue;
      await git(clone, ["worktree", "remove", "--force", wt]).catch(() => "");
      await git(clone, ["worktree", "add", "--force", "--detach", wt, `origin/${branch}`]);
      const merged = await git(wt, ["merge", "--no-edit", `origin/${base}`]).then(() => true, unlessTimedOut(() => false));
      if (!merged) {
        await git(wt, ["merge", "--abort"]).catch(() => "");
        const child = await openEpicChild(act, epic, `merge ${base} into ${branch}`, `The branch ${branch} conflicts with ${base}: merge \`origin/${base}\` into it and resolve the conflicts.`, `its branch conflicts with ${base}`);
        log(`#${epic.number} epic: ${base} conflicts, child #${child} opened`);
        continue;
      }
      await git(wt, ["push", "--quiet", "origin", `HEAD:refs/heads/${branch}`]);
      const raw = JSON.parse(await gh(["issue", "list", "-R", repo, "--state", "all", "--limit", "100", "--search", `"Epic: #${epic.number}" in:body`, "--json", "number,title,body,stateReason"])) as Array<{ number: number; title: string; body: string; stateReason?: string }>;
      // A ticket closed as not planned (one replaced by its split, #4967) is no work of the epic.
      const children = raw.filter((one) => new RegExp(`^Epic: #${epic.number}\\b`, "m").test(one.body) && one.stateReason !== "NOT_PLANNED").map((one) => `- #${one.number} — ${one.title}`);
      const body = (await gh(["api", `repos/${repo}/issues/${epic.number}`]).then((out) => (JSON.parse(out) as { body: string | null }).body ?? ""));
      await act.openEpicPr(epic.number, base, epic.title, [`Closes #${epic.number}`, doneWhen(body), children.length > 0 ? `## Children\n\n${children.join("\n")}` : ""].filter((part) => part !== "").join("\n\n"));
      await act.labels(epic.number, ["in-pass"]);
      log(`#${epic.number} epic: pull request opened on ${base}`);
    } catch (error) {
      log(`#${epic.number} epic PR not opened — ${(error as Error).message}`);
    } finally {
      await git(clone, ["worktree", "remove", "--force", wt]).catch(() => "");
    }
  }
}

// The pass's `## What changes for the user` on an epic PR: the release notes read it from the PR's body (#4698); a later pass replaces it.
const USER_SECTION = /^## What changes for the user\n[\s\S]*?(?=^#{1,2} |^VERDICT:|(?![\s\S]))/m;
export const userChanges = (answer: string): string => USER_SECTION.exec(answer)?.[0].trim() ?? "";
export async function userChangesInBody(gh: Gh, repo: string, pr: number, answer: string): Promise<void> {
  const section = userChanges(answer);
  if (section === "") return;
  const body = (JSON.parse(await gh(["pr", "view", String(pr), "-R", repo, "--json", "body"])) as { body: string }).body;
  await gh(["pr", "edit", String(pr), "-R", repo, "--body-file", "-"], `${body.replace(USER_SECTION, "").trimEnd()}\n\n${section}\n`);
}

// A split's ticket says `Depends on ticket K` (K = a sibling's rank, from 1): once the K-th child is open, it reads `Depends on #<its number>`. A K that is not an earlier sibling is dropped.
export const siblingDependencies = (body: string, opened: readonly number[]): string =>
  body.replace(/^[ \t]*Depends on ticket (\d+)[ \t]*$/gim, (_line, k: string) => (Number(k) >= 1 && Number(k) <= opened.length ? `Depends on #${opened[Number(k) - 1]}` : "")).replace(/\n{3,}/g, "\n\n");
