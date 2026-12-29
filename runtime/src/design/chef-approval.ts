import { unjudged, type Issue, type PullRequest, type Gestures } from "../kitchen/index.ts";
import { type Git, answerOf, LOOK_OPENING, lookMarker, standingReview, TRIFECTA_UNSAID, CHEF_CHANGE, CHEF_WHY, REFUSED, requestBody, reviewState, reviewWords, type ReviewState, type Said, GENERATED_FILE, generatedOn, decided, NO_IMAGES, requestMarker, diagramMarker, diagramMismatch, parseDiagram, type KitchenSettings, LABELS } from "../shared/index.ts";
import { freeRed, openEpicChild } from "../epics/index.ts";
import { checkCaptures, type Captures } from "./captures.ts";
import { proofRef } from "./proof.ts";
export { answerOf, REFUSED };

export const inert = (text: string): string => text.replace(/<!--(?=[\s-]*brigade:)/gi, "&lt;!--");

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
const changedSince = async (git: Git, clone: string, base: string, prior: string, head: string, files: readonly string[]): Promise<string[] | null> => {
  const out = await git(clone, ["merge-tree", "--write-tree", "-z", "--name-only", `origin/${base}`, prior]).catch((error: { stdout?: string }) => error.stdout ?? "");
  const [tree = "", ...conflicts] = (out.split("\0\0")[0] ?? "").split("\0");
  if (!/^[0-9a-f]+$/.test(tree)) return null;
  const differ = await git(clone, ["--literal-pathspecs", "diff", "--name-only", "-z", "--no-renames", tree, head, "--", ...files]).then((names) => names.split("\0"), () => null);
  return differ === null ? null : files.filter((file) => conflicts.includes(file) || differ.includes(file));
};
const priorOf = (comments: readonly Said[], pr: number): { head: string; change: string } | null => {
  const last = standingReview(comments)?.request;
  return last?.kind === "review" && last.pr === pr && last.head ? { head: last.head, change: last.change } : null;
};

export type Judges = { zone: (files: readonly string[]) => string; release: string; design: (files: readonly string[]) => string };
export type ChefKitchen = {
  act: Pick<Gestures, "labels" | "comment" | "open">; git: Git; clone: string; base: string; branch: string; zones: readonly string[]; chefRelease: boolean; judges?: Judges; design?: KitchenSettings | null;
  comments: (issue: number) => Promise<Array<{ author?: string; body: string }>>; merge: (issue: Issue, pr: number, head: string) => Promise<void | boolean>; log: (line: string) => void;
  imageLink?: (sha: string, path: string) => string | null;
};
const release = (k: ChefKitchen, issue: Issue) => issue.labels.includes(LABELS.epic) && k.chefRelease;
const scope = (k: ChefKitchen, issue: Issue, seen: { kind: string } | null) => {
  const { screens } = decided(k.design ?? null);
  if (release(k, issue) || (seen?.kind === "unseen" && screens.length === 0)) return null;
  return seen?.kind === "unseen" ? [...k.zones, ...screens] : k.zones;
};
const bodies = (comments: readonly Said[]) => comments.map((one) => (typeof one === "string" ? one : one.body));
const captures = async (k: ChefKitchen, issue: Issue, head: string): Promise<Captures | null> => {
  if (!k.design) return null;
  const seen = await checkCaptures({ git: k.git, cwd: k.clone, head, base: `origin/${k.base}`, folder: `docs/captures/${issue.number}`, proof: proofRef(issue.number), settings: k.design });
  return seen.kind === "bad" ? { kind: "unseen", reason: seen.reason } : seen;
};
const headOf = async (k: ChefKitchen): Promise<string> => (await k.git(k.clone, ["fetch", "--quiet", "origin"]), (await k.git(k.clone, ["rev-parse", `origin/${k.branch}`])).trim());

export async function mergeOrAsk(k: ChefKitchen, issue: Issue, pr: number, head: string, leg: string | null = TRIFECTA_UNSAID, diagram: string | null = null): Promise<void> {
  const n = issue.number, seen = await captures(k, issue, head), zones = scope(k, issue, seen);
  const { risky, files } = await changeOf(k.git, k.clone, k.base, head, zones);
  for (const refused of (await generatedOn(k.git, k.clone, k.base)).refused) k.log(`#${n} ${GENERATED_FILE} refuses generatedFiles ${refused}`);
  if (seen?.kind === "bad") {
    k.log(`#${n} has bad captures, so it is not merged: the pass judges it again — ${seen.reason}`);
    return k.act.labels(n, [LABELS.inPass], [LABELS.approved, LABELS.parkedChef]);
  }
  const drawn = diagram === null ? null : parseDiagram(diagram);
  const wrongDiagram = drawn === null ? null : "invalid" in drawn ? drawn.invalid : diagramMismatch(drawn, files);
  if (wrongDiagram !== null) {
    k.log(`#${n} has a diagram that is not the delivery, so it is not merged: the pass judges it again — ${wrongDiagram}`);
    await k.act.comment(n, `The kitchen: ${inert(wrongDiagram).replace(/\s+/g, " ").slice(0, 600)}. The pass draws it again.`);
    return k.act.labels(n, [LABELS.inPass], [LABELS.approved, LABELS.parkedChef]);
  }
  const shown = seen?.kind === "review", unseen = seen?.kind === "unseen", released = release(k, issue);
  if (!shown && !unseen && risky.length === 0 && !released) return void (await k.merge(issue, pr, head));
  const judges = k.judges ?? { zone: () => "chef", release: "chef", design: () => "chef" };
  const protectedFiles = zones === k.zones ? risky : (await changeOf(k.git, k.clone, k.base, head, k.zones)).risky;
  const zoneSafe = protectedFiles.length > 0 && leg === null && judges.zone(protectedFiles) === "chef", zoneHolds = protectedFiles.length > 0 && !zoneSafe;
  const lookedAtZone = zoneSafe ? protectedFiles : [];
  if (unseen && !released && issue.labels.includes("repair-main") && !zoneHolds) {
    const marker = `<!-- kitchen-repair-unseen: ${head} -->`;
    if (!(await k.comments(n)).some((one) => one.body.includes(marker))) await k.act.comment(n, `The proof of this repair of main was not made, so it is merged on its green CI without the chef: ${inert(seen.reason).replace(/\s+/g, " ").slice(0, 300)}`, `\n\n${marker}`);
    return zoneSafe ? mergeThenLook(k, issue, pr, head, null, lookedAtZone) : void (await k.merge(issue, pr, head));
  }
  if (shown && !released && !zoneHolds && judges.design(files) === "chef") return mergeThenLook(k, issue, pr, head, seen, lookedAtZone);
  if (!shown && !unseen && !released && zoneSafe) return mergeThenLook(k, issue, pr, head, null, lookedAtZone);
  const judge = shown || unseen ? judges.design(files) : released ? judges.release : judges.zone(risky);
  const asked = await k.comments(n), { change, since } = await changeOf(k.git, k.clone, k.base, head, zones, priorOf(asked, pr));
  const request = { kind: "review", pr, head, images: shown ? seen.images : NO_IMAGES, change: change || "none", judge } as const;
  const state = reviewState(asked, request), standing = standingReview(asked);
  if (state.kind === "approved") return void (await k.merge(issue, pr, head));
  if (state.kind === "ask" || state.kind === "send-back" || (unseen && seen.reason.startsWith("The proof was not made") && !asked[standing?.at ?? -1]?.body.includes(seen.reason))) {
    const screens = shown ? seen.review.screens.length : unseen ? seen.reason : 0;
    await k.act.comment(n, requestBody(request, { screens, risky: protectedFiles, release: released, since, leg }), `\n\n${requestMarker(request)}${diagram === null ? "" : `\n${diagramMarker(diagram)}`}`);
  }
  return k.act.labels(n, [LABELS.parkedChef, LABELS.approved], [LABELS.inPass]);
}

async function mergeThenLook(k: ChefKitchen, issue: Issue, pr: number, head: string, seen: Extract<Captures, { kind: "review" }> | null, risky: readonly string[]): Promise<void> {
  const n = issue.number;
  if ((await k.merge(issue, pr, head)) === false) return;
  const sha = seen === null ? "" : (await k.git(k.clone, ["rev-parse", proofRef(n)]).catch(() => "")).trim();
  const link = (name: string | null) => (name === null || sha === "" ? null : k.imageLink?.(sha, `docs/captures/${n}/${name}`) ?? null);
  const shown = (label: string, name: string | null) => (link(name) === null ? "" : `![${label}](${link(name)})`);
  const screens = (seen?.review.screens ?? []).map((one) => `**${inert(one.name)}** — ${inert(one.note).replace(/\s+/g, " ")}\n${[shown("before", one.before), shown("after", one.after)].filter(Boolean).join(" ")}`);
  const count = seen?.review.screens.length ?? 0;
  const why = [
    seen === null ? "" : `it changes ${count} screen${count === 1 ? "" : "s"}, whose captures were made and which the pass judged right`,
    risky.length === 0 ? "" : `it touches a risk zone (${risky.join(", ").replace(/\s+/g, " ")}), and the pass found it reopens no leg of the lethal trifecta: no new way out, no new untrusted text reaching an agent, no safeguard switched off`,
  ].filter(Boolean);
  await k.act.comment(n, [`${LOOK_OPENING}${pr} merged: ${why.join(", and ")}. Look at it when you can; nothing waits for you.`, ...screens].join("\n\n"), `\n\n${lookMarker(pr, seen?.images ?? NO_IMAGES)}`);
  await k.act.labels(n, [LABELS.look], []);
}

export async function onChefAnswer(k: ChefKitchen, issue: Issue, pr: PullRequest, open: ReadonlyMap<number, Issue>): Promise<boolean> {
  const n = issue.number, epic = issue.labels.includes(LABELS.epic);
  const comments = await k.comments(n), text = bodies(comments);
  const head = await headOf(k);
  const seen = await captures(k, issue, head);
  const { change } = await changeOf(k.git, k.clone, k.base, head, scope(k, issue, seen), priorOf(comments, pr.number));
  const again = async () => (k.log(`#${n} is not the change the chef approved: the pass judges it again`), await k.act.labels(n, [LABELS.inPass], [LABELS.approved]), true);
  const wanted = seen?.kind === "bad" ? reviewWords(comments, pr.number) : undefined;
  if (seen?.kind === "bad" && wanted === undefined) return again();
  const state: ReviewState = seen?.kind === "bad" ? { kind: "wait" } : reviewState(comments, { pr: pr.number, images: seen?.kind === "review" ? seen.images : NO_IMAGES, change: change || "none" });
  if (state.kind === "ask" || (state.kind === "approved" && state.head !== head)) return again();
  if (state.kind === "wait" && seen?.kind !== "bad") return (await k.act.labels(n, [LABELS.parkedChef], []), true);
  const approves = state.kind === "approved";
  if (approves && (unjudged(pr) || (pr.head !== undefined && pr.head !== head))) return true;
  const red = approves && pr.checks === "failure";
  if (red && seen?.kind === "review") return again();
  if (red && epic && !text.includes(freeRed(head))) await k.act.comment(n, freeRed(head));
  const words = state.kind === "send-back" ? state.text : wanted;
  if (approves && !red && !pr.conflicting) {
    if (await k.merge(issue, pr.number, head).then(() => true, (error: Error) => (k.log(`#${n} could not be merged as the chef answered, a cook brings it up to date — ${error.message}`), false))) return true;
  } else if (epic && words !== undefined) {
    const title = `the chef's answer on PR #${pr.number}`;
    if (![...open.values()].some((one) => one.epic === n && one.title === `Epic #${n}: ${title}`)) await openEpicChild(k.act, issue, title, `The chef answered the merge request of PR #${pr.number}:\n\n${words}`, CHEF_WHY);
  }
  await k.act.labels(n, epic ? [LABELS.inPass] : [], [LABELS.approved]);
  if (!epic && words !== undefined) await k.act.comment(n, `${CHEF_CHANGE}. A cook gets its words.`);
  return epic;
}
