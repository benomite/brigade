// The chef's approval (#4878): what lets the kitchen merge a pull request that touches a risk zone, or an epic whose
// release is the chef's. Only the chef's own answer approves, only for the change the chef was shown, and only the
// kitchen merges. This file is a risk zone of `.brigade/kitchen.json`: a change to it waits for the chef's merge.
import { LABELS, unjudged, type Issue, type PullRequest } from "./kitchen/decide.ts";
import type { Gestures } from "./kitchen/github.ts";
import type { Git } from "./kitchen/kitchen.ts";
import { openEpicChild } from "./epics.ts";

// A Brigade marker (`<!-- brigade:… -->`) in a text an agent wrote is made inert: it shows, and never counts.
export const inert = (text: string): string => text.replace(/<!--(?=[\s-]*brigade:)/gi, "&lt;!--");

// The chef's answer: `merge` alone (any case, a final full stop allowed), or an answer whose marker says `gesture=merge`.
// The marker counts only at the very start; its line (the app and `/brigade:todo` put it first) is not part of the text.
// Any other text is a request, whatever its first word is.
const ANSWER_MARKER = /^<!--\s*brigade:reponse\b([^>]*)-->[ \t]*(?:\r?\n|$)/;
export function answerOf(body: string): { approves: boolean; text: string } {
  const marker = ANSWER_MARKER.exec(body);
  const text = body.slice(marker?.[0].length ?? 0).trim();
  return { approves: /(?:^|\s)gesture=merge(?:\s|$)/.test(marker?.[1] ?? "") || /^merge\.?$/i.test(text), text };
}

// The kitchen's request: its first words name the pull request (the app's card reads them), its last line is the marker
// with the fingerprint of the change the chef is shown. A request posted before #4878 has no marker: it has no fingerprint.
export const REQUEST = (pr: number) => `The pass approves PR #${pr}, but `;
export const requestMarker = (pr: number, change: string) => `\n\n<!-- brigade:merge-request pr=${pr} change=${change} -->`;
const REQUEST_LINE = /^The pass approves PR #(\d+), but /;
const MARKER_LINE = /\n<!-- brigade:merge-request pr=(\d+) change=([0-9a-f]+|empty) -->\s*$/;
// A refusal by the pass, in the kitchen's words: sent back, parked for the supervisor, or recorded on an epic.
export const REFUSED = "refused by the pass: ";
const REFUSAL = /^(?:Sent back to a cook \(try \d+\/\d+\)|Parked for the supervisor: refused \d+ times\. Last reason|The kitchen): refused by the pass: /;
// The kitchen's own comments, its agents' gestures included (`The kitchen's <role>: `): never an answer.
const KITCHEN = /^(?:The kitchen(?::|'s )|The pass approves PR #|Sent back to a cook|Parked |Already done|Merged into |Closed by the kitchen|Split by the manager into )/;

export type Asked = { pr: number; change?: string; answer?: { approves: boolean; text: string } };
// The latest request still standing and the chef's latest answer to it: an answer counts only for the latest request
// posted before it, and a refusal by the pass cancels both.
export function lastRequest(comments: readonly string[]): Asked | null {
  let asked: Asked | null = null;
  for (const body of comments) {
    const request = REQUEST_LINE.exec(body);
    if (request !== null) {
      const marker = MARKER_LINE.exec(body);
      asked = { pr: Number(marker?.[1] ?? request[1]), change: marker?.[2] };
    } else if (REFUSAL.test(body)) asked = null;
    else if (asked !== null && (ANSWER_MARKER.test(body) || !KITCHEN.test(body))) asked.answer = answerOf(body);
  }
  return asked;
}
export const chefApproved = (asked: Asked | null, pr: number, change: string): boolean => asked?.pr === pr && asked.change === change && asked.answer?.approves === true;

// The fingerprint of a pull request's own change: its diff from its merge base with `base`, as `git patch-id --verbatim`
// computes it, over the files in risk zones, or the whole pull request when `zones` is null. A clean update from the
// base leaves it as it is; any other change to those files, or a file added to them, changes it.
export async function changeOf(git: Git, clone: string, base: string, head: string, zones: readonly string[] | null): Promise<{ risky: string[]; change: string }> {
  const from = (await git(clone, ["merge-base", `origin/${base}`, head])).trim();
  const files = (await git(clone, ["diff", "--name-only", "-z", "--no-renames", from, head])).split("\0").filter((file) => file !== "");
  const risky = files.filter((file) => (zones ?? []).some((zone) => file.startsWith(zone)));
  if (zones !== null && risky.length === 0) return { risky, change: "" };
  const diff = await git(clone, ["--literal-pathspecs", "diff", "--binary", "--no-color", "--no-ext-diff", "--no-renames", from, head, "--", ...(zones === null ? [] : risky)]);
  return { risky, change: (await git(clone, ["patch-id", "--verbatim"], diff)).trim().split(/\s+/)[0] || "empty" };
}

// What the kitchen gives: its gestures, its clone, the pull request's base and branch, the risk zones that apply to it
// (none for an epic's child), the project's release, the trusted comments of a ticket, and its own merge of a head.
export type ChefKitchen = {
  act: Pick<Gestures, "labels" | "comment" | "open">; git: Git; clone: string; base: string; branch: string; zones: readonly string[]; chefRelease: boolean;
  comments: (issue: number) => Promise<string[]>; merge: (issue: Issue, pr: number, head: string) => Promise<void>; log: (line: string) => void;
};
const scope = (k: ChefKitchen, issue: Issue) => (issue.labels.includes(LABELS.epic) && k.chefRelease ? null : k.zones);

// The pass approved `head` of `pr`: merged, unless it needs the chef and the chef did not approve this very change. Then the
// request is posted before the labels: a kitchen stopped between the two finds it standing, and only puts the labels.
export async function mergeOrAsk(k: ChefKitchen, issue: Issue, pr: number, head: string): Promise<void> {
  const zones = scope(k, issue);
  const { risky, change } = await changeOf(k.git, k.clone, k.base, head, zones);
  const asked = risky.length > 0 || zones === null ? lastRequest(await k.comments(issue.number)) : undefined;
  if (asked === undefined || chefApproved(asked, pr, change)) return k.merge(issue, pr, head);
  const why = risky.length > 0 ? `it touches a risk zone (${risky.slice(0, 5).join(", ")})` : "this project's release is the chef's";
  if (asked?.pr !== pr || asked.change !== change || asked.answer !== undefined) await k.act.comment(issue.number, `${REQUEST(pr)}${why}: it waits for the chef to merge it.`, requestMarker(pr, change));
  await k.act.labels(issue.number, [LABELS.parkedChef, LABELS.approved], [LABELS.inPass]);
}

// A ticket the chef answered (`approved`, no longer `parked:chef`): true when the kitchen is done with it for this turn,
// false when a cook takes it (the chef asked for a change: the cook reads the answer in the ticket).
export async function onChefAnswer(k: ChefKitchen, issue: Issue, pr: PullRequest, open: ReadonlyMap<number, Issue>): Promise<boolean> {
  const n = issue.number, epic = issue.labels.includes(LABELS.epic);
  const asked = lastRequest(await k.comments(n));
  const approves = asked?.pr === pr.number && asked.answer?.approves === true;
  if (approves && unjudged(pr)) return true;
  if (approves && !pr.conflicting && pr.checks !== "failure") {
    // Just before the merge, on the exact head merged (GitHub refuses it if the branch moved since).
    await k.git(k.clone, ["fetch", "--quiet", "origin"]);
    const head = (await k.git(k.clone, ["rev-parse", `origin/${k.branch}`])).trim();
    if ((await changeOf(k.git, k.clone, k.base, head, scope(k, issue))).change !== asked?.change) {
      k.log(`#${n} is not the change the chef approved: the pass judges it again`);
      await k.act.labels(n, [LABELS.inPass], [LABELS.approved]);
      return true;
    }
    if (await k.merge(issue, pr.number, head).then(() => true, (error: Error) => (k.log(`#${n} could not be merged as the chef answered, a cook brings it up to date — ${error.message}`), false))) return true;
  } else if (epic && asked?.answer !== undefined && !asked.answer.approves) {
    // One child with the chef's exact words: a child already open for this answer (a restart) is not opened again.
    const title = `the chef's answer on PR #${asked.pr}`;
    if (![...open.values()].some((one) => one.epic === n && one.title === `Epic #${n}: ${title}`)) await openEpicChild(k.act, issue, title, `The chef answered the merge request of PR #${asked.pr}:\n\n${asked.answer.text}`, "the chef asked for a change");
  }
  await k.act.labels(n, epic ? [LABELS.inPass] : [], [LABELS.approved]);
  return epic;
}
