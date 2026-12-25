// The judge's approval: what lets the kitchen merge a pull request held by a review judged by a human (a risk zone, the screens, an epic's
// release). One request asks the judge, with its proof; only the judge's own answer approves, only for the change shown, and only the kitchen merges.
// This file is a risk zone of `.brigade/kitchen.json`: a change to it waits for the chef's merge.
import { LABELS, unjudged, type Issue, type PullRequest } from "./kitchen/decide.ts";
import type { Gestures } from "./kitchen/gestures.ts";
import type { Git } from "./kitchen/kitchen.ts";
import { freeRed, openEpicChild } from "./epics.ts";
import { checkCaptures, type Captures } from "./design/captures.ts";
import { proofRef } from "./design/proof.ts";
import { answerOf, LOOK_OPENING, lookMarker, standingReview, CHEF_CHANGE, CHEF_WHY, REFUSED, requestBody, reviewState, reviewWords, type ReviewState, type Said } from "./shared/design/decisions.ts";
import { GENERATED_FILE, generatedOn } from "./shared/generated-files.ts";
import { decided, NO_IMAGES, requestMarker, type KitchenSettings } from "./shared/design/review-file.ts";
export { answerOf, REFUSED };

// A Brigade marker (`<!-- brigade:… -->`) in a text an agent wrote is made inert: it shows, and never counts.
export const inert = (text: string): string => text.replace(/<!--(?=[\s-]*brigade:)/gi, "&lt;!--");

// The fingerprint of a pull request's own change: its diff from its merge base with `base` (no context lines, so lines the base moved around it
// do not count), as `git patch-id --verbatim` computes it, over the files in risk zones, or the whole pull request when `zones` is null. Files
// a tool generates, as the project declares them (`generatedFiles`), are no part of it. A clean update from the base leaves it as it is;
// any other change to those files, or a file added to them, changes it. `prior` (the head last shown and
// its print) settles where a line sits, which the print ignores, over the files of both heads (one put back to the base asks again): the prior head merged with the base gives, file for file, the tree of this head
// (the print is then the prior's), or the change is another, even with the same print (a line moved, one of two identical lines removed). `since`: those files that changed.
export async function changeOf(git: Git, clone: string, base: string, head: string, zones: readonly string[] | null, prior?: { head: string; change: string } | null): Promise<{ risky: string[]; change: string; files: string[]; since: string[] }> {
  const from = (await git(clone, ["merge-base", `origin/${base}`, head])).trim();
  const { keep } = await generatedOn(git, clone, base);
  const files = keep(await git(clone, ["diff", "--name-only", "-z", "--no-renames", from, head]));
  const risky = files.filter((file) => (zones ?? []).some((zone) => file.startsWith(zone)));
  if (files.length === 0 || (zones !== null && risky.length === 0)) return { risky, change: files.length === 0 ? "empty" : "", files, since: [] };
  const diff = await git(clone, ["--literal-pathspecs", "diff", "-U0", "--binary", "--no-color", "--no-ext-diff", "--no-renames", from, head, "--", ...(zones === null ? files : risky)]);
  const change = (await git(clone, ["patch-id", "--verbatim"], diff)).trim().split(/\s+/)[0] || "empty";
  if (!prior || prior.head === head) return { risky, change, files, since: [] };
  const approved = keep(await Promise.resolve().then(async () => git(clone, ["diff", "--name-only", "-z", "--no-renames", (await git(clone, ["merge-base", `origin/${base}`, prior.head])).trim(), prior.head])).catch(() => ""));
  const scoped = [...new Set([...(zones === null ? files : risky), ...approved.filter((file) => zones === null || zones.some((zone) => file.startsWith(zone)))])];
  const since = await changedSince(git, clone, base, prior.head, head, scoped);
  if (since !== null && since.length === 0) return { risky, change: prior.change, files, since };
  return { risky, change: change === prior.change ? `${change}${head.slice(0, 12)}` : change, files, since: since ?? scoped };
}
// Which of `files` the prior head merged with the base does not give as this head has them, or the merge leaves in conflict. A conflict in a file
// outside them (a test, a doc the base changed too) says nothing of them (#6372). `null`: the merge could not be made at all.
const changedSince = async (git: Git, clone: string, base: string, prior: string, head: string, files: readonly string[]): Promise<string[] | null> => {
  const out = await git(clone, ["merge-tree", "--write-tree", "-z", "--name-only", `origin/${base}`, prior]).catch((error: { stdout?: string }) => error.stdout ?? "");
  const [tree = "", ...conflicts] = (out.split("\0\0")[0] ?? "").split("\0");
  if (!/^[0-9a-f]+$/.test(tree)) return null;
  const differ = await git(clone, ["--literal-pathspecs", "diff", "--name-only", "-z", "--no-renames", tree, head, "--", ...files]).then((names) => names.split("\0"), () => null);
  return differ === null ? null : files.filter((file) => conflicts.includes(file) || differ.includes(file));
};
// The head and print of the request the judge was last shown, when there is one for this pull request.
const priorOf = (comments: readonly Said[], pr: number): { head: string; change: string } | null => {
  const last = standingReview(comments)?.request;
  return last?.kind === "review" && last.pr === pr && last.head ? { head: last.head, change: last.change } : null;
};

// What the kitchen gives: its gestures, clone, the pull request's base and branch, the risk zones that apply (none for an
// epic's child), whether the project's release is held, who judges what (the chef when it says nothing), the design review's settings
// (`null`: off, or an epic's child), the trusted comments of a ticket with their authors, and its own merge of a head.
export type Judges = { zone: (files: readonly string[]) => string; release: string; design: (files: readonly string[]) => string };
export type ChefKitchen = {
  act: Pick<Gestures, "labels" | "comment" | "open">; git: Git; clone: string; base: string; branch: string; zones: readonly string[]; chefRelease: boolean; judges?: Judges; design?: KitchenSettings | null;
  comments: (issue: number) => Promise<Array<{ author?: string; body: string }>>; merge: (issue: Issue, pr: number, head: string) => Promise<void | boolean>; log: (line: string) => void;
  // Where a person reads a file of the repository at a commit as an image (`null`: the host gives none).
  imageLink?: (sha: string, path: string) => string | null;
};
const release = (k: ChefKitchen, issue: Issue) => issue.labels.includes(LABELS.epic) && k.chefRelease;
// What the change fingerprint covers: the risk zones, or the whole pull request when its release is the judge's; with screens it cannot show, the paths
// of the reviews that show screens too (every file when one covers them all). A change elsewhere is the pass's alone (#6372).
const scope = (k: ChefKitchen, issue: Issue, seen: { kind: string } | null) => {
  const { screens } = decided(k.design ?? null);
  if (release(k, issue) || (seen?.kind === "unseen" && screens.length === 0)) return null;
  return seen?.kind === "unseen" ? [...k.zones, ...screens] : k.zones;
};
const bodies = (comments: readonly Said[]) => comments.map((one) => (typeof one === "string" ? one : one.body));
// The captures of the exact head, read again from the commit (spec 8.3): `null` when the design review is off for this ticket. An epic's pull
// request carries them when it has valid ones; with none, or bad ones, its proof is its change alone: nothing asks a cook for them.
// `unseen`: such an epic or ticket, or a delivery no display could render (`no-display.txt`), changes screens it cannot show, and its judge is still asked.
const captures = async (k: ChefKitchen, issue: Issue, head: string): Promise<Captures | null> => {
  if (!k.design) return null;
  const seen = await checkCaptures({ git: k.git, cwd: k.clone, head, base: `origin/${k.base}`, folder: `docs/captures/${issue.number}`, proof: proofRef(issue.number), settings: k.design });
  return seen.kind === "bad" ? { kind: "unseen", reason: seen.reason } : seen;
};
const headOf = async (k: ChefKitchen): Promise<string> => (await k.git(k.clone, ["fetch", "--quiet", "origin"]), (await k.git(k.clone, ["rev-parse", `origin/${k.branch}`])).trim());

// The pass approved `head` of `pr`: merged, unless a review held by a human covers it and its judge did not approve this very change. Then the
// request is posted before the labels: a kitchen stopped between the two finds it standing, and only puts the labels. The request is one,
// whatever the review: it names the judge, shows the captures when there are (their hash is its `images`) and the change, and gives every reason.
export async function mergeOrAsk(k: ChefKitchen, issue: Issue, pr: number, head: string): Promise<void> {
  const n = issue.number, seen = await captures(k, issue, head), zones = scope(k, issue, seen);
  const { risky, files } = await changeOf(k.git, k.clone, k.base, head, zones);
  for (const refused of (await generatedOn(k.git, k.clone, k.base)).refused) k.log(`#${n} ${GENERATED_FILE} refuses generatedFiles ${refused}`);
  // Missing, invalid or out-of-date captures never merge, a risk zone's approval or not: the pass and the captures check judge it again.
  if (seen?.kind === "bad") {
    k.log(`#${n} has bad captures, so it is not merged: the pass judges it again — ${seen.reason}`);
    return k.act.labels(n, [LABELS.inPass], [LABELS.approved, LABELS.parkedChef]);
  }
  const shown = seen?.kind === "review", unseen = seen?.kind === "unseen", released = release(k, issue);
  if (!shown && !unseen && risky.length === 0 && !released) return void (await k.merge(issue, pr, head));
  const judges = k.judges ?? { zone: () => "chef", release: "chef", design: () => "chef" };
  const protectedFiles = zones === k.zones ? risky : (await changeOf(k.git, k.clone, k.base, head, k.zones)).risky;
  // A repair of main never waits for the judge because its proof could not be made: its CI is the proof (#6207). A risk zone it touches is still judged.
  if (unseen && !released && issue.labels.includes("repair-main") && protectedFiles.length === 0) {
    const marker = `<!-- kitchen-repair-unseen: ${head} -->`;
    if (!(await k.comments(n)).some((one) => one.body.includes(marker))) await k.act.comment(n, `The proof of this repair of main was not made, so it is merged on its green CI without the chef: ${inert(seen.reason).replace(/\s+/g, " ").slice(0, 300)}`, `\n\n${marker}`);
    return void (await k.merge(issue, pr, head));
  }
  // Screens whose proof was made, judged by the chef, with no risk zone and no release held: merged without waiting, and left as a mark to look at (#6376).
  if (shown && !released && protectedFiles.length === 0 && judges.design(files) === "chef") return mergeThenLook(k, issue, pr, head, seen);
  const judge = shown || unseen ? judges.design(files) : released ? judges.release : judges.zone(risky);
  const asked = await k.comments(n), { change, since } = await changeOf(k.git, k.clone, k.base, head, zones, priorOf(asked, pr));
  const request = { kind: "review", pr, head, images: shown ? seen.images : NO_IMAGES, change: change || "none", judge } as const;
  const state = reviewState(asked, request), standing = standingReview(asked);
  if (state.kind === "approved") return void (await k.merge(issue, pr, head));
  // A send-back still standing here is stale: the pass approved a version after it, and the judge is asked about that one. So is a request
  // whose reason for showing no screens changed (a proof made again, #6126).
  if (state.kind === "ask" || state.kind === "send-back" || (unseen && seen.reason.startsWith("The proof was not made") && !asked[standing?.at ?? -1]?.body.includes(seen.reason))) {
    // `since`: the covered files the delivery's own change touched since the version the judge was last asked about, and only those (#6372).
    const screens = shown ? seen.review.screens.length : unseen ? seen.reason : 0;
    await k.act.comment(n, requestBody(request, { screens, risky: protectedFiles, release: released, since }), `\n\n${requestMarker(request)}`);
  }
  return k.act.labels(n, [LABELS.parkedChef, LABELS.approved], [LABELS.inPass]);
}

// The mark that a merged change shows screens to look at: a comment (the marker and the images the review card showed) and the label `look:chef`, which the app's card reads.
async function mergeThenLook(k: ChefKitchen, issue: Issue, pr: number, head: string, seen: Extract<Captures, { kind: "review" }>): Promise<void> {
  const n = issue.number;
  if ((await k.merge(issue, pr, head)) === false) return;
  const sha = (await k.git(k.clone, ["rev-parse", proofRef(n)]).catch(() => "")).trim();
  const link = (name: string | null) => (name === null || sha === "" ? null : k.imageLink?.(sha, `docs/captures/${n}/${name}`) ?? null);
  const shown = (label: string, name: string | null) => (link(name) === null ? "" : `![${label}](${link(name)})`);
  const screens = seen.review.screens.map((one) => `**${inert(one.name)}** — ${inert(one.note).replace(/\s+/g, " ")}\n${[shown("before", one.before), shown("after", one.after)].filter(Boolean).join(" ")}`);
  await k.act.comment(n, [`${LOOK_OPENING}${pr} merged: it changes ${seen.review.screens.length} screen${seen.review.screens.length === 1 ? "" : "s"}, whose captures were made and which the pass judged right. Look at them when you can; nothing waits for you.`, ...screens].join("\n\n"), `\n\n${lookMarker(pr, seen.images)}`);
  await k.act.labels(n, [LABELS.look], []);
}

// A ticket its judge answered (`approved`, no longer `parked:chef`): true when the kitchen is done with it for this turn,
// false when a cook takes it (the judge asked for a change: the cook reads the answer in the ticket).
export async function onChefAnswer(k: ChefKitchen, issue: Issue, pr: PullRequest, open: ReadonlyMap<number, Issue>): Promise<boolean> {
  const n = issue.number, epic = issue.labels.includes(LABELS.epic);
  const comments = await k.comments(n), text = bodies(comments);
  // The exact head merged, and what the judge was shown, read again just before the merge (GitHub refuses it if the branch moved since).
  const head = await headOf(k);
  const seen = await captures(k, issue, head);
  const { change } = await changeOf(k.git, k.clone, k.base, head, scope(k, issue, seen), priorOf(comments, pr.number));
  const again = async () => (k.log(`#${n} is not the change the chef approved: the pass judges it again`), await k.act.labels(n, [LABELS.inPass], [LABELS.approved]), true);
  // Bad captures never merge; if the judge had asked for a change, its words still reach the cook, otherwise the pass judges it again.
  const wanted = seen?.kind === "bad" ? reviewWords(comments, pr.number) : undefined;
  if (seen?.kind === "bad" && wanted === undefined) return again();
  const state: ReviewState = seen?.kind === "bad" ? { kind: "wait" } : reviewState(comments, { pr: pr.number, images: seen?.kind === "review" ? seen.images : NO_IMAGES, change: change || "none" });
  // An approval is for the commit the pass judged: a branch that moved since is judged again by the pass, which merges it with no new
  // request if its change is the same; and the judge is asked again only if its images or its change differ (`ask`).
  if (state.kind === "ask" || (state.kind === "approved" && state.head !== head)) return again();
  // Nothing from the judge: the answer that lifted the park was someone else's (it counts for nothing), so the ticket waits for the judge again.
  if (state.kind === "wait" && seen?.kind !== "bad") return (await k.act.labels(n, [LABELS.parkedChef], []), true);
  const approves = state.kind === "approved";
  // The CI read is for the PR's head: for any other commit than the one to merge, it says nothing, and the merge waits.
  if (approves && (unjudged(pr) || (pr.head !== undefined && pr.head !== head))) return true;
  // A red CI after an approval: a review with images is judged again; any other goes as on main, at no try: a lone ticket to
  // a cook, an epic to the pass, whose child for it counts nothing (epics.ts `freeRed`).
  const red = approves && pr.checks === "failure";
  if (red && seen?.kind === "review") return again();
  if (red && epic && !text.includes(freeRed(head))) await k.act.comment(n, freeRed(head));
  const words = state.kind === "send-back" ? state.text : wanted;
  if (approves && !red && !pr.conflicting) {
    if (await k.merge(issue, pr.number, head).then(() => true, (error: Error) => (k.log(`#${n} could not be merged as the chef answered, a cook brings it up to date — ${error.message}`), false))) return true;
  } else if (epic && words !== undefined) {
    // One child with the judge's exact words: a child already open for this answer (a restart) is not opened again.
    const title = `the chef's answer on PR #${pr.number}`;
    if (![...open.values()].some((one) => one.epic === n && one.title === `Epic #${n}: ${title}`)) await openEpicChild(k.act, issue, title, `The chef answered the merge request of PR #${pr.number}:\n\n${words}`, CHEF_WHY);
  }
  await k.act.labels(n, epic ? [LABELS.inPass] : [], [LABELS.approved]);
  // A lone ticket's send-back is recorded once its labels are right: a new request can follow only a new version.
  if (!epic && words !== undefined) await k.act.comment(n, `${CHEF_CHANGE}. A cook gets its words.`);
  return epic;
}
