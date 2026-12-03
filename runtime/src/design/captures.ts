// A delivery's captures, checked before the pass (spec 8.3): `docs/captures/<n>/review.json` and its PNG files are read from the commit,
// never from the worktree, and must be valid and current. Nothing here trusts a file name, a mode or an image's own words.
import { parseReview, parseSketches, reviewHash, sketchesHash, type KitchenSettings, type Review, type Sketches } from "./review-file.ts";
import type { Git } from "../kitchen/kitchen.ts";
import type { Issue } from "../kitchen/decide.ts";
import type { Gestures } from "../kitchen/github.ts";
import { countEpicTry, openCapturesChild, type EpicTries } from "../epics.ts";
import { sketchesState } from "./decisions.ts";
import { LIMITS, pngProblem } from "./limits.ts";
import { unlessTimedOut } from "../worktree-git.ts";

export type Captures =
  | { kind: "not-needed" }
  | { kind: "no-change"; reason: string }
  | { kind: "review"; review: Review; images: string }
  // `later`: out of date only because of a change made after the captures were taken.
  | { kind: "bad"; reason: string; later?: true };

const inside = (path: string, prefixes: readonly string[]) => prefixes.some((prefix) => path.startsWith(prefix));

type Entry = { mode: string; type: string; blob: string };
type Run = (...args: string[]) => Promise<string>;
// A blob's bytes, one character each.
const bytesOf = async (git: Git, cwd: string, blob: string) => Buffer.from(await git(cwd, ["cat-file", "blob", blob], undefined, true), "latin1");
// A description file (a regular file of 1 MB at most), or why not.
async function textOf(run: Run, folder: string, name: string, file: Entry | undefined): Promise<{ text: string } | { bad: string }> {
  if (file === undefined) return { bad: `${folder}/${name} is missing` };
  if (file.mode !== "100644" || file.type !== "blob") return { bad: `${folder}/${name} is not a regular file` };
  if (Number((await run("cat-file", "-s", file.blob)).trim()) > LIMITS.reviewBytes) return { bad: `${folder}/${name} is over 1 MB` };
  return { text: await run("cat-file", "blob", file.blob) };
}
// The entries of a folder in a commit, by name (a sub-folder is a `tree`).
async function folderOf(run: Run, head: string, folder: string): Promise<Map<string, Entry>> {
  const files = new Map<string, Entry>();
  for (const entry of (await run("ls-tree", "-z", head, "--", `${folder}/`)).split("\0").filter(Boolean)) {
    const [info, path] = entry.split("\t") as [string, string];
    const [mode, type, blob] = info.split(" ") as [string, string, string];
    files.set(path.slice(folder.length + 1), { mode, type, blob });
  }
  return files;
}
// Why an image of the folder is refused, or `null`: a regular file, a PNG, 1 MB at most, its sides within the limit (read from the header).
async function imageProblem(git: Git, cwd: string, folder: string, name: string, image: Entry | undefined): Promise<string | null> {
  const run: Run = (...args) => git(cwd, args);
  if (image === undefined) return `${folder}/${name} is missing`;
  if (image.mode !== "100644" || image.type !== "blob") return `${folder}/${name} is not a regular file (mode ${image.mode}, ${image.type}): a link or an executable is refused`;
  // The size first: an image over the limit is never read.
  if (Number((await run("cat-file", "-s", image.blob)).trim()) > LIMITS.imageBytes) return `${folder}/${name} is over 1 MB`;
  const problem = pngProblem(await bytesOf(git, cwd, image.blob));
  return problem === null ? null : `${folder}/${name} is ${problem}`;
}
// The folder of a ticket's captures and sketches: its epic's, once that epic has a branch, else its own.
export const capturesNumber = (issue: Issue, epicBranches: readonly number[]): number => (issue.epic !== undefined && epicBranches.includes(issue.epic) ? issue.epic : issue.number);

// The first `Captures of epic #N` line of a body, outside quotes and code blocks.
export function capturesOfBody(body: string): number | undefined {
  let fence: string | null = null;
  for (const line of body.split(/\r?\n/)) {
    const opening = /^ {0,3}(`{3,}|~{3,})/.exec(line)?.[1];
    if (fence !== null) {
      if (opening !== undefined && opening[0] === fence[0] && opening.length >= fence.length && /^ {0,3}[`~]+\s*$/.test(line)) fence = null;
      continue;
    }
    if (opening !== undefined) fence = opening;
    else if (!/^(?: {4}|\t)/.test(line) && !/^ {0,3}>/.test(line)) {
      const found = /^Captures of epic #(\d+)$/.exec(line.trimEnd());
      if (found !== null) return Number(found[1]);
    }
  }
  return undefined;
}

export async function checkCaptures(input: { git: Git; cwd: string; head: string; base: string; folder: string; settings: KitchenSettings; required?: boolean }): Promise<Captures> {
  const { git, cwd, head, base, folder, settings } = input;
  if (settings.design !== "chef") return { kind: "not-needed" };
  const run = (...args: string[]) => git(cwd, args);
  // Renames and copies are read as a delete and an add (`--no-renames`): both sides count. In `screens`, or, when the list is empty, anywhere but the captures' own folder.
  const touches = (path: string) => !path.startsWith(`${folder}/`) && (settings.screens.length === 0 || inside(path, settings.screens));
  const changed = (await run("diff", "--name-only", "--no-renames", "-z", `${base}...${head}`)).split("\0").filter(Boolean);
  const needed = input.required === true || settings.screens.length === 0 || changed.some(touches);

  const files = await folderOf(run, head, folder);
  const bad = (reason: string): Captures => ({ kind: "bad", reason });
  const file = files.get("review.json");
  if (file === undefined) return needed ? bad(`${folder}/review.json is missing: the captures of this delivery are required`) : { kind: "not-needed" };
  const text = await textOf(run, folder, "review.json", file);
  if ("bad" in text) return bad(text.bad);
  const review = parseReview(text.text);
  if ("invalid" in review) return bad(`${folder}/review.json is invalid: ${review.invalid}`);

  const blobs = new Map<string, string>();
  for (const name of new Set(review.screens.flatMap((one) => [one.before, one.after]).filter((one): one is string => one !== null))) {
    const problem = await imageProblem(git, cwd, folder, name, files.get(name));
    if (problem !== null) return bad(problem);
    blobs.set(name, (files.get(name) as Entry).blob);
  }

  const why = await staleAt(run, review.source, head, base, touches);
  if (why !== null) {
    // Current at the commit that last wrote `review.json`, old only since: a change made after them, that whoever took them could not see (#5107).
    const taken = (await run("log", "-1", "--format=%H", head, "--", `${folder}/review.json`)).trim();
    const later = taken !== "" && (await staleAt(run, review.source, taken, base, touches)) === null;
    return { kind: "bad", reason: `the captures are out of date: ${why}; take them again from a new commit and put its SHA in "source"`, ...(later ? { later } : {}) };
  }
  return review.screens.length === 0 ? { kind: "no-change", reason: review.reason as string } : { kind: "review", review, images: await reviewHash(review, blobs) };
}

// Why captures of `source` are out of date at `head`, or `null`: something in `screens` changed since, beyond what a clean update
// from the base brought. A git stopped at its time limit is no answer: it is thrown (#5100).
async function staleAt(run: Run, source: string, head: string, base: string, touches: (path: string) => boolean): Promise<string | null> {
  if (!(await run("merge-base", "--is-ancestor", source, head).then(() => true, unlessTimedOut(() => false)))) return `"source" ${source} is not a commit of this branch`;
  const since = (await run("rev-list", "--parents", `${source}..${head}`, `^${base}`)).split("\n").filter(Boolean).map((line) => line.split(" ") as [string, ...string[]]);
  for (const [commit, ...parents] of since) {
    if (parents.length === 1) {
      const paths = (await run("diff-tree", "-r", "--no-renames", "--name-only", "--no-commit-id", "-z", commit)).split("\0").filter(Boolean);
      if (paths.some(touches)) return `commit ${commit.slice(0, 10)} changes ${paths.find(touches)}`;
      continue;
    }
    // A merge counts when, under `screens`, it is exactly what `git merge` of its parents gives, with no conflict there: on a conflict
    // `merge-tree` still writes its tree, then the conflicted paths. One resolved outside `screens` changes nothing on screen (#5107).
    const out = parents.length === 2 ? await run("merge-tree", "--write-tree", "-z", "--name-only", "--no-messages", parents[0] as string, parents[1] as string).catch(unlessTimedOut((error: Error & { stdout?: string }) => error.stdout ?? "")) : "";
    const [merged = "", ...conflicts] = out.split("\0").filter(Boolean);
    if (!/^[0-9a-f]{40,64}$/.test(merged)) return `merge ${commit.slice(0, 10)} was not a clean merge of its parents`;
    if (conflicts.some(touches)) return `merge ${commit.slice(0, 10)} was not a clean merge of its parents: it resolves a conflict in ${conflicts.find(touches)}`;
    const paths = (await run("diff-tree", "-r", "--no-renames", "--name-only", "-z", merged, `${commit}^{tree}`)).split("\0").filter(Boolean);
    if (paths.some(touches)) return `merge ${commit.slice(0, 10)} changes ${paths.find(touches)} beyond a clean merge`;
  }
  return null;
}

// A round of sketches (spec 8.6), read from the commit like captures: it changes nothing outside its folder, `sketches.json` is valid,
// and the folder holds that file and the images it names, each a regular PNG. A new round replaces the older one in the same folder.
export async function checkSketches(input: { git: Git; cwd: string; head: string; base: string; folder: string }): Promise<{ sketches: Sketches; images: string } | { bad: string }> {
  const { git, cwd, head, base, folder } = input;
  const run: Run = (...args) => git(cwd, args);
  const outside = (await run("diff", "--name-only", "-z", `${base}...${head}`)).split("\0").filter(Boolean).find((path) => !path.startsWith(`${folder}/`));
  if (outside !== undefined) return { bad: `${outside} is changed beside the sketches: a delivery of sketches changes nothing outside ${folder}/` };
  const files = await folderOf(run, head, folder);
  const file = files.get("sketches.json");
  const text = await textOf(run, folder, "sketches.json", file);
  if ("bad" in text) return text;
  const sketches = parseSketches(text.text);
  if ("invalid" in sketches) return { bad: `${folder}/sketches.json is invalid: ${sketches.invalid}` };
  const named = new Set(sketches.sketches.map((one) => one.image));
  const stray = [...files.keys()].find((name) => name !== "sketches.json" && !named.has(name));
  if (stray !== undefined) return { bad: `${folder}/${stray} is not an image named by sketches.json: only PNG files it names belong in this folder` };
  const blobs = new Map<string, string>();
  for (const name of named) {
    const problem = await imageProblem(git, cwd, folder, name, files.get(name));
    if (problem !== null) return { bad: problem };
    blobs.set(name, (files.get(name) as Entry).blob);
  }
  return { sketches, images: await sketchesHash(sketches, blobs) };
}

// After a choice (spec 8.6): the delivery has no `sketches/` folder left, and an epic's choice ticket (`direction`) carries
// `direction.md` and `direction.png` in the epic's folder, the image following the image rules. Returns why not, or `null`.
export async function checkChosen(input: { git: Git; cwd: string; head: string; folder: string; direction: boolean }): Promise<string | null> {
  const run: Run = (...args) => input.git(input.cwd, args);
  const { folder } = input;
  const files = await folderOf(run, input.head, folder);
  if (files.has("sketches")) return `${folder}/sketches/ is still there: remove it, a delivery keeps none`;
  if (!input.direction) return null;
  const text = files.get("direction.md");
  if (text === undefined) return `${folder}/direction.md is missing: it holds the chosen direction, the chef's exact words and what they mean for the screens`;
  if (text.mode !== "100644" || text.type !== "blob") return `${folder}/direction.md is not a regular file`;
  if ((await run("cat-file", "blob", text.blob)).trim() === "") return `${folder}/direction.md is empty`;
  return imageProblem(input.git, input.cwd, folder, "direction.png", files.get("direction.png"));
}

// A cook's `SKETCHES: <question>` (spec 8.6): checked in the clone at the worktree's commit, then kept to be published as sketches. A direction already chosen, a change beside the
// sketches, an invalid file or another question goes back to a cook as a counted try; it only reaches here in `chef`.
export function sketchesDelivery(deps: { git: Git; clone: string; baseFor: (issue: Issue) => string; epicBranches: () => number[]; comments: (issue: number) => Promise<string[]>; sendBack: (issue: Issue, reason: string, counts: boolean) => Promise<void>; deliver: (issue: Issue, worktree: string, base: string, sketches: { question: string; images: string }) => Promise<void> }) {
  return async (issue: Issue, worktree: string, question: string): Promise<void> => {
    const state = sketchesState(await deps.comments(issue.number));
    const base = deps.baseFor(issue);
    const head = (await deps.git(worktree, ["rev-parse", "HEAD"])).trim();
    const checked = state.kind === "chosen"
      ? { bad: `the chef already chose direction ${state.choice}: build it and remove the sketches folder; sketches are asked again only if the chef asked for others` }
      : await checkSketches({ git: deps.git, cwd: deps.clone, head, base: `origin/${base}`, folder: `docs/captures/${capturesNumber(issue, deps.epicBranches())}/sketches` });
    if ("bad" in checked) return deps.sendBack(issue, checked.bad, true);
    if (checked.sketches.question.trim() !== question.trim()) return deps.sendBack(issue, `the question of the SKETCHES line is not the one of sketches.json ("${checked.sketches.question.trim()}")`, true);
    await deps.deliver(issue, worktree, base, { question: checked.sketches.question.trim(), images: checked.images });
  };
}

// Which captures a delivery needs (spec 8.2): a lone ticket and an epic's final PR on their own folder; an epic's captures ticket on the
// epic's folder against its branch, whatever the diff; any other child none. Bad captures are handled here: a ticket goes back to a cook
// (a counted try), an epic gets one captures ticket, never a second while one is open. Returns what the pass is told (in French like its
// prompt), or `null` when the delivery was refused and no pass must judge it. Only the head is read in the worktree: the rest in the clone (#5090).
export function capturesGate(deps: { git: Git; clone: string; base: string; head?: (cwd: string) => Promise<string>; settings: () => KitchenSettings | null; epicBranches: () => number[]; issues: () => Issue[]; comments: (issue: number) => Promise<string[]>; tries: EpicTries; act: Pick<Gestures, "open" | "comment" | "labels">; sendBack: (issue: Issue, reason: string, counts: boolean) => Promise<void>; log: (line: string) => void }) {
  return async (issue: Issue, cwd: string): Promise<string | null> => {
    const settings = deps.settings();
    if (settings === null || settings.design !== "chef") return "";
    const child = issue.epic !== undefined && deps.epicBranches().includes(issue.epic);
    const n = capturesNumber(issue, deps.epicBranches());
    const head = (await (deps.head ?? ((dir) => deps.git(dir, ["rev-parse", "HEAD"])))(cwd)).trim();
    if (!issue.labels.includes("epic")) {
      // A delivery keeps no sketches; the choice ticket of an epic leaves its two direction files for the siblings.
      const direction = child && sketchesState(await deps.comments(issue.number)).kind === "chosen";
      const left = await checkChosen({ git: deps.git, cwd: deps.clone, head, folder: `docs/captures/${n}`, direction });
      if (left !== null) {
        await deps.sendBack(issue, left, true);
        return null;
      }
    }
    // Only a trusted ticket of the epic is its captures ticket (#5107): any other child takes none.
    if (child && (issue.capturesOf !== issue.epic || !issue.trusted)) return "";
    const result = await checkCaptures({ git: deps.git, cwd: deps.clone, head, base: `origin/${child ? `epic/${n}` : deps.base}`, folder: `docs/captures/${n}`, settings, required: child });
    if (result.kind === "bad") {
      if (!issue.labels.includes("epic")) await deps.sendBack(issue, result.reason, true);
      else if (!deps.issues().some((one) => one.trusted && one.epic === issue.number && one.capturesOf === issue.number)) {
        // A try of the epic's own, counted once for this head: at the third it is parked and no captures ticket opens. Captures made old
        // by a change after them (one the chef, the pass or a conflict asked for) cost no try: they are taken again (#5107).
        if (result.later !== true && (await countEpicTry(deps.act, issue, result.reason, head, await deps.tries.comments(issue.number))) === "parked") deps.log(`#${issue.number} epic parked for the supervisor after 3 tries — ${result.reason}`);
        else deps.log(`#${issue.number} epic: captures child #${await openCapturesChild(deps.act, issue, result.reason)} opened${result.later === true ? ", at no try" : ""} — ${result.reason}`);
      }
      return null;
    }
    return result.kind === "no-change" ? `Les captures disent qu'aucun écran ne change : « ${result.reason} ». Vérifie cette raison contre le diff : refuse si un écran change.`
      : result.kind === "review" ? `Les captures de docs/captures/${n}/ sont valides (${result.review.screens.length} écran(s), l'empreinte des images est ${result.images}). Ouvre chaque image.`
      : "Cette livraison n'a pas besoin de captures.";
  };
}
