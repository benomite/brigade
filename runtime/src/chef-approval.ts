// The chef's approval: what lets the kitchen merge a pull request that touches a risk zone, or an epic whose
// release is the chef's. Only the chef's own answer approves, only for the change the chef was shown, and only the
// kitchen merges. This file is a risk zone of `.brigade/kitchen.json`: a change to it waits for the chef's merge.
import { LABELS, unjudged, type Issue, type PullRequest } from "./kitchen/decide.ts";
import type { Gestures } from "./kitchen/github.ts";
import type { Git } from "./kitchen/kitchen.ts";
import { freeRed, openEpicChild } from "./epics.ts";
import { checkCaptures, type Captures } from "./design/captures.ts";
import { CHEF_CHANGE, CHEF_WHY, REFUSAL, REFUSED, requestBody, reviewState, reviewWords } from "./shared/design/decisions.ts";
import { requestMarker as designMarker, type KitchenSettings } from "./shared/design/review-file.ts";
export { REFUSED };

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
// with the fingerprint of the change the chef is shown and the commit the pass judged. Older requests may have no
// marker, so no fingerprint; somewhat less old ones have a marker without `head=`, so they name no commit.
// Requests posted today always carry both.
export const REQUEST = (pr: number) => `The pass approves PR #${pr}, but `;
export const requestMarker = (pr: number, change: string, head: string) => `\n\n<!-- brigade:merge-request pr=${pr} change=${change} head=${head} -->`;
const REQUEST_LINE = /^The pass approves PR #(\d+), but /;
const MARKER_LINE = /\n<!-- brigade:merge-request pr=(\d+) change=([0-9a-f]+|empty)(?: head=([0-9a-f]+))? -->\s*$/;
// The kitchen's own comments, its agents' gestures included (`The kitchen's <role>: `): never an answer.
const KITCHEN = /^(?:The kitchen(?::|'s )|The pass approves PR #|Sent back to a cook|Parked |Already done|Merged into |Closed by the kitchen|Split by the manager into )/;

export type Asked = { pr: number; change?: string; head?: string; answer?: { approves: boolean; text: string } };
// The latest request still standing and the chef's latest answer to it: an answer counts only for the latest request
// posted before it, and a refusal by the pass cancels both.
export function lastRequest(comments: readonly string[]): Asked | null {
  let asked: Asked | null = null;
  for (const body of comments) {
    const request = REQUEST_LINE.exec(body);
    if (request !== null) {
      const marker = MARKER_LINE.exec(body);
      asked = { pr: Number(marker?.[1] ?? request[1]), change: marker?.[2], head: marker?.[3] };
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
// (none for an epic's child), the project's release, the design review's settings (`null`: off, or an epic's child), the trusted
// comments of a ticket, and its own merge of a head.
export type ChefKitchen = {
  act: Pick<Gestures, "labels" | "comment" | "open">; git: Git; clone: string; base: string; branch: string; zones: readonly string[]; chefRelease: boolean; design?: KitchenSettings | null;
  comments: (issue: number) => Promise<string[]>; merge: (issue: Issue, pr: number, head: string) => Promise<void>; log: (line: string) => void;
};
const scope = (k: ChefKitchen, issue: Issue) => (issue.labels.includes(LABELS.epic) && k.chefRelease ? null : k.zones);
// The captures of the exact head, read again from the commit (spec 8.3): `null` when the design review is off for this ticket.
const captures = (k: ChefKitchen, issue: Issue, head: string): Promise<Captures | null> =>
  !k.design ? Promise.resolve(null) : checkCaptures({ git: k.git, cwd: k.clone, head, base: `origin/${k.base}`, folder: `docs/captures/${issue.number}`, settings: k.design });
const headOf = async (k: ChefKitchen): Promise<string> => {
  await k.git(k.clone, ["fetch", "--quiet", "origin"]);
  return (await k.git(k.clone, ["rev-parse", `origin/${k.branch}`])).trim();
};

// The pass approved `head` of `pr`: merged, unless it needs the chef and the chef did not approve this very change. Then the
// request is posted before the labels: a kitchen stopped between the two finds it standing, and only puts the labels.
// A delivery whose screens change is asked as a design review (decisions.ts), with every other reason in the same request.
export async function mergeOrAsk(k: ChefKitchen, issue: Issue, pr: number, head: string): Promise<void> {
  const n = issue.number, zones = scope(k, issue);
  const { risky, change } = await changeOf(k.git, k.clone, k.base, head, zones);
  const seen = await captures(k, issue, head);
  // Missing, invalid or out-of-date captures never merge, a risk zone's approval or not: the pass and the captures check judge it again.
  if (seen?.kind === "bad") {
    k.log(`#${n} has bad captures, so it is not merged: the pass judges it again — ${seen.reason}`);
    return k.act.labels(n, [LABELS.inPass], [LABELS.approved, LABELS.parkedChef]);
  }
  if (seen?.kind === "review") {
    const request = { kind: "review", pr, head, images: seen.images, change: change || "none" } as const;
    const state = reviewState(await k.comments(n), request);
    if (state.kind === "approved") return k.merge(issue, pr, head);
    const protectedFiles = zones === null ? (await changeOf(k.git, k.clone, k.base, head, k.zones)).risky : risky;
    // A send-back still standing here is stale: the pass approved a version after it, and the chef is asked about that one.
    if (state.kind === "ask" || state.kind === "send-back") await k.act.comment(n, requestBody(request, { screens: seen.review.screens.length, risky: protectedFiles, release: zones === null }), `\n\n${designMarker(request)}`);
    return k.act.labels(n, [LABELS.parkedChef, LABELS.approved], [LABELS.inPass]);
  }
  const asked = risky.length > 0 || zones === null ? lastRequest(await k.comments(n)) : undefined;
  if (asked === undefined || chefApproved(asked, pr, change)) return k.merge(issue, pr, head);
  const why = risky.length > 0 ? `it touches a risk zone (${risky.slice(0, 5).join(", ")})` : "this project's release is the chef's";
  // A request standing for another commit is posted again: the chef's approval is for the commit the pass last judged.
  if (asked?.pr !== pr || asked.change !== change || asked.head !== head || asked.answer !== undefined) await k.act.comment(n, `${REQUEST(pr)}${why}: it waits for the chef to merge it.`, requestMarker(pr, change, head));
  await k.act.labels(n, [LABELS.parkedChef, LABELS.approved], [LABELS.inPass]);
}

// A ticket the chef answered (`approved`, no longer `parked:chef`): true when the kitchen is done with it for this turn,
// false when a cook takes it (the chef asked for a change: the cook reads the answer in the ticket).
export async function onChefAnswer(k: ChefKitchen, issue: Issue, pr: PullRequest, open: ReadonlyMap<number, Issue>): Promise<boolean> {
  const n = issue.number, epic = issue.labels.includes(LABELS.epic);
  const comments = await k.comments(n);
  const asked = lastRequest(comments);
  // The exact head merged, and what the chef was shown, read again just before the merge (GitHub refuses it if the branch moved since).
  const head = await headOf(k);
  const { change } = await changeOf(k.git, k.clone, k.base, head, scope(k, issue));
  const seen = await captures(k, issue, head);
  const state = seen?.kind === "review" ? reviewState(comments, { pr: pr.number, images: seen.images, change: change || "none" }) : null;
  const again = async () => {
    k.log(`#${n} is not the change the chef approved: the pass judges it again`);
    await k.act.labels(n, [LABELS.inPass], [LABELS.approved]);
    return true;
  };
  // An approval is for the commit the pass judged: a branch that moved since is judged again by the pass, and the chef is asked
  // again only if its images or its change differ (`ask`). A version whose screens changed, or whose captures are bad or gone, is for the pass and the captures check to judge again.
  // Bad captures never merge; if the chef had asked for a change, its words still reach the cook.
  const asks = asked?.answer !== undefined && !asked.answer.approves ? asked.answer.text : undefined;
  const wanted = seen?.kind === "bad" ? (reviewWords(comments, pr.number) ?? asks) : undefined;
  if (state?.kind === "ask" || (state?.kind === "approved" && state.head !== head) || (seen !== null && seen.kind !== "review" && asked === null && wanted === undefined) || (seen?.kind === "bad" && wanted === undefined)) return again();
  const approves = seen?.kind === "bad" ? false : state === null ? asked?.pr === pr.number && asked.answer?.approves === true : state.kind === "approved";
  // A risk zone's or a release's approval is for the commit the pass judged too: a branch that moved since, or a request
  // posted earlier that names no commit, is judged again by the pass, which merges it with no new request if its change is the same.
  if (approves && state === null && asked?.head !== head) return again();
  // The CI read is for the PR's head: for any other commit than the one to merge, it says nothing, and the merge waits.
  if (approves && (unjudged(pr) || (pr.head !== undefined && pr.head !== head))) return true;
  // A red CI after an approval: a design review is judged again; any other goes as on main, at no try: a lone ticket to
  // a cook, an epic to the pass, whose child for it counts nothing (epics.ts `freeRed`).
  const red = approves && pr.checks === "failure";
  if (red && state !== null) return again();
  if (red && epic && !comments.includes(freeRed(head))) await k.act.comment(n, freeRed(head));
  const words = state?.kind === "send-back" ? state.text : wanted ?? (state === null ? asks : undefined);
  if (approves && !red && !pr.conflicting) {
    if (state === null && change !== asked?.change) return again();
    if (await k.merge(issue, pr.number, head).then(() => true, (error: Error) => (k.log(`#${n} could not be merged as the chef answered, a cook brings it up to date — ${error.message}`), false))) return true;
  } else if (epic && words !== undefined) {
    // One child with the chef's exact words: a child already open for this answer (a restart) is not opened again.
    const title = `the chef's answer on PR #${pr.number}`;
    if (![...open.values()].some((one) => one.epic === n && one.title === `Epic #${n}: ${title}`)) await openEpicChild(k.act, issue, title, `The chef answered the merge request of PR #${pr.number}:\n\n${words}`, CHEF_WHY);
  }
  await k.act.labels(n, epic ? [LABELS.inPass] : [], [LABELS.approved]);
  // A lone ticket's send-back is recorded once its labels are right: a new request can follow only a new version.
  if (!epic && (state?.kind === "send-back" || (wanted !== undefined && reviewWords(comments, pr.number) !== undefined))) await k.act.comment(n, `${CHEF_CHANGE}. A cook gets its words.`);
  return epic;
}
