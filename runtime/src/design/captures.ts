// A delivery's proof, checked before the pass (spec 8.3): the pass made it (proof.ts), and `docs/captures/<n>/review.json` and its PNG files are read
// from the proof's commit, never from a worktree, and must be valid and made at this head. Nothing here trusts a file name, a mode or an image's own words.
import { decided, filesOf, isAudioName, parseReview, parseSketches, reviewHash, sketchesHash, type KitchenSettings, type Review, type Sketches } from "../shared/design/review-file.ts";
import type { Git } from "../kitchen/kitchen.ts";
import type { Issue } from "../kitchen/decide.ts";
import { sketchesState } from "../shared/design/decisions.ts";
import { LIMITS, pngProblem } from "../shared/design/limits.ts";
import { unlessTimedOut } from "../worktree-git.ts";
import { proofRef } from "./proof.ts";

export type Captures =
  | { kind: "not-needed" }
  | { kind: "no-change" | "unseen"; reason: string }
  | { kind: "review"; review: Review; images: string }
  | { kind: "bad"; reason: string };

type Entry = { mode: string; type: string; blob: string };
type Run = (...args: string[]) => Promise<string>;
const bytesOf = async (git: Git, cwd: string, blob: string) => Buffer.from(await git(cwd, ["cat-file", "blob", blob], undefined, true), "latin1");
// A description file (a regular file of 1 MB at most), or why not.
async function textOf(run: Run, folder: string, name: string, file: Entry | undefined): Promise<{ text: string } | { bad: string }> {
  if (file === undefined) return { bad: `${folder}/${name} is missing` };
  if (file.mode !== "100644" || file.type !== "blob") return { bad: `${folder}/${name} is not a regular file` };
  if (Number((await run("cat-file", "-s", file.blob)).trim()) > LIMITS.reviewBytes) return { bad: `${folder}/${name} is over 1 MB` };
  return { text: await run("cat-file", "blob", file.blob) };
}
// The entries of a folder in a commit, by name.
async function folderOf(run: Run, head: string, folder: string): Promise<Map<string, Entry>> {
  const files = new Map<string, Entry>();
  for (const entry of (await run("ls-tree", "-z", head, "--", `${folder}/`)).split("\0").filter(Boolean)) {
    const [info, path] = entry.split("\t") as [string, string];
    const [mode, type, blob] = info.split(" ") as [string, string, string];
    files.set(path.slice(folder.length + 1), { mode, type, blob });
  }
  return files;
}
// Why an image (or an audio sample) of the folder is refused, or `null`: a regular file, a PNG, 1 MB at most (a sample: 2 MB) (its size is read first), its sides within the limit.
async function imageProblem(git: Git, cwd: string, folder: string, name: string, image: Entry | undefined): Promise<string | null> {
  if (image === undefined) return `${folder}/${name} is missing`;
  if (image.mode !== "100644" || image.type !== "blob") return `${folder}/${name} is not a regular file (mode ${image.mode}, ${image.type}): a link or an executable is refused`;
  const audio = isAudioName(name);
  if (Number((await git(cwd, ["cat-file", "-s", image.blob])).trim()) > (audio ? LIMITS.audioBytes : LIMITS.imageBytes)) return `${folder}/${name} is over ${audio ? 2 : 1} MB`;
  if (audio) return null;
  const problem = pngProblem(await bytesOf(git, cwd, image.blob));
  return problem === null ? null : `${folder}/${name} is ${problem}`;
}
// The blobs of the named images of a folder, or why one is refused.
async function blobsOf(git: Git, cwd: string, folder: string, names: Iterable<string>, files: Map<string, Entry>): Promise<Map<string, string> | { bad: string }> {
  const blobs = new Map<string, string>();
  for (const name of names) {
    const problem = await imageProblem(git, cwd, folder, name, files.get(name));
    if (problem !== null) return { bad: problem };
    blobs.set(name, (files.get(name) as Entry).blob);
  }
  return blobs;
}
// The folder of a ticket's captures and sketches: its epic's, once that epic has a branch, else its own.
export const capturesNumber = (issue: Issue, epicBranches: readonly number[]): number => (issue.epic !== undefined && epicBranches.includes(issue.epic) ? issue.epic : issue.number);

export async function checkCaptures(input: { git: Git; cwd: string; head: string; base: string; folder: string; settings: KitchenSettings; proof: string }): Promise<Captures> {
  const { git, cwd, head, base, folder, settings } = input;
  const { design, screens } = decided(settings);
  if (!design) return { kind: "not-needed" };
  const run = (...args: string[]) => git(cwd, args);
  // Renames and copies are read as a delete and an add (`--no-renames`): both sides count. In `screens`, or, when the list is empty, anywhere but the proof's own folder.
  // No proof folder is a file the proof covers (as `coveringReview` reads it): a change of captures alone needs no proof, or the pass would never be launched for it (#6104).
  const touches = (path: string) => !path.startsWith("docs/captures/") && (screens.length === 0 || screens.some((one) => path.startsWith(one)));
  const changed = (await run("diff", "--name-only", "--no-renames", "-z", `${base}...${head}`)).split("\0").filter(Boolean);
  if (!changed.some(touches)) return { kind: "not-needed" };

  // The proof the pass made, read from its own commit (`input.proof`), and made at this very head.
  const files = await folderOf(run, input.proof, folder).catch(unlessTimedOut(() => new Map<string, Entry>()));
  const bad = (reason: string): Captures => ({ kind: "bad", reason });
  const file = files.get("review.json");
  if (file === undefined) return bad("the pass has not made the proof of this delivery");
  const text = await textOf(run, folder, "review.json", file);
  if ("bad" in text) return bad(text.bad);
  const review = parseReview(text.text);
  if ("invalid" in review) return bad(`${folder}/review.json is invalid: ${review.invalid}`);
  if (review.source !== head) return bad(`the proof was made for ${review.source.slice(0, 10)}, not for ${head.slice(0, 10)}: the pass makes it again`);
  const blobs = await blobsOf(git, cwd, folder, new Set(review.screens.flatMap(filesOf)), files);
  if (!(blobs instanceof Map)) return bad(blobs.bad);
  const kind = review.reason?.match(/^(No display|The proof was not made)/) ? "unseen" : "no-change";
  return review.screens.length === 0 ? { kind, reason: review.reason as string } : { kind: "review", review, images: await reviewHash(review, blobs) };
}

// A round of sketches (spec 8.6), read from the commit like captures: it changes nothing outside its folder, `sketches.json` is valid,
// and the folder holds that file and the images it names, each a regular PNG. A new round replaces the older one.
export async function checkSketches(input: { git: Git; cwd: string; head: string; base: string; folder: string }): Promise<{ sketches: Sketches; images: string } | { bad: string }> {
  const { git, cwd, head, base, folder } = input;
  const run: Run = (...args) => git(cwd, args);
  const outside = (await run("diff", "--name-only", "--no-renames", "-z", `${base}...${head}`)).split("\0").filter(Boolean).find((path) => !path.startsWith(`${folder}/`));
  if (outside !== undefined) return { bad: `${outside} is changed beside the sketches: a delivery of sketches changes nothing outside ${folder}/` };
  const files = await folderOf(run, head, folder);
  const text = await textOf(run, folder, "sketches.json", files.get("sketches.json"));
  if ("bad" in text) return text;
  const sketches = parseSketches(text.text);
  if ("invalid" in sketches) return { bad: `${folder}/sketches.json is invalid: ${sketches.invalid}` };
  const named = new Set(sketches.sketches.map((one) => one.image));
  const stray = [...files.keys()].find((name) => name !== "sketches.json" && !named.has(name));
  if (stray !== undefined) return { bad: `${folder}/${stray} is not an image named by sketches.json: only PNG files it names belong in this folder` };
  const blobs = await blobsOf(git, cwd, folder, named, files);
  if (!(blobs instanceof Map)) return blobs;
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

// A cook's `SKETCHES: <question>` (spec 8.6): checked in the clone at the commit fetched from the ticket's repository, then kept to be
// published as sketches. A direction already chosen, a change beside the sketches, an invalid file or another question goes back to
// a cook as a counted try (only in `chef`).
export function sketchesDelivery(deps: { git: Git; clone: string; baseFor: (issue: Issue) => string; epicBranches: () => number[]; comments: (issue: number) => Promise<string[]>; sendBack: (issue: Issue, reason: string, counts: boolean) => Promise<void>; deliver: (issue: Issue, head: string, base: string, sketches: { question: string; images: string }) => Promise<void> }) {
  return async (issue: Issue, head: string, question: string): Promise<void> => {
    const state = sketchesState(await deps.comments(issue.number));
    const base = deps.baseFor(issue);
    const checked = state.kind === "chosen"
      ? { bad: `the chef already chose direction ${state.choice}: build it and remove the sketches folder; sketches are asked again only if the chef asked for others` }
      : await checkSketches({ git: deps.git, cwd: deps.clone, head, base: `origin/${base}`, folder: `docs/captures/${capturesNumber(issue, deps.epicBranches())}/sketches` });
    if ("bad" in checked) return deps.sendBack(issue, checked.bad, true);
    if (checked.sketches.question.trim() !== question.trim()) return deps.sendBack(issue, `the question of the SKETCHES line is not the one of sketches.json ("${checked.sketches.question.trim()}")`, true);
    await deps.deliver(issue, head, base, { question: checked.sketches.question.trim(), images: checked.images });
  };
}

// Which captures a delivery needs (spec 8.2): a lone ticket on its own folder; an epic's final PR carries them when it has valid ones, and
// otherwise its proof is its change (the request to its judge says so; no ticket takes captures for it); any other child of an epic none.
// Bad captures of a ticket send it back to a cook (a counted try). Returns what the pass is told (in French), or `null` when the delivery was
// refused and no pass must judge it. Everything is read in the clone, at the given head.
export function capturesGate(deps: { git: Git; clone: string; base: string; settings: () => KitchenSettings | null; epicBranches: () => number[]; comments: (issue: number) => Promise<string[]>; sendBack: (issue: Issue, reason: string, counts: boolean) => Promise<void> }) {
  return async (issue: Issue, head: string): Promise<string | null> => {
    const settings = deps.settings();
    if (settings === null || !decided(settings).design) return "";
    const child = issue.epic !== undefined && deps.epicBranches().includes(issue.epic);
    const n = capturesNumber(issue, deps.epicBranches());
    if (!issue.labels.includes("epic")) {
      // A delivery keeps no sketches; the choice ticket of an epic leaves its two direction files for the siblings.
      const direction = child && sketchesState(await deps.comments(issue.number)).kind === "chosen";
      const left = await checkChosen({ git: deps.git, cwd: deps.clone, head, folder: `docs/captures/${n}`, direction });
      if (left !== null) {
        await deps.sendBack(issue, left, true);
        return null;
      }
    }
    if (child) return "";
    const result = await checkCaptures({ git: deps.git, cwd: deps.clone, head, base: `origin/${deps.base}`, folder: `docs/captures/${issue.number}`, proof: proofRef(issue.number), settings });
    // The proof is the pass's to make, never the cook's: a delivery without a valid one waits for the pass, it goes back to no cook.
    // Nothing is held for a proof nobody could make: the pass is launched all the same, with an unseen proof that says why (#6133).
    if (result.kind === "bad") return issue.labels.includes("epic") ? `La preuve de docs/captures/${issue.number}/ n'est pas utilisable (${result.reason}) : la demande au juge de l'epic montrera le changement sans images.` : `La cuisine n'a pas pu faire la preuve de cette livraison (${result.reason}). Aucun écran n'a pu être rendu : le chef la verra à l'écran en revue de design, ne refuse pas pour cela.`;
    return result.kind === "no-change" || result.kind === "unseen" ? `La cuisine a lancé l'outil de la review sur la base et sur cette livraison (« ${result.reason} »). ${result.kind === "unseen" ? "Aucun écran n'a pu être rendu : le chef la verra à l'écran en revue de design, ne refuse pas pour cela." : "Aucun écran ne change. Vérifie-le contre le diff : refuse si un écran change."}`
      : result.kind === "review" ? `La cuisine a fait elle-même la preuve de docs/captures/${issue.number}/ avec l'outil de la review, sur la base et sur cette livraison (${result.review.screens.length} écran(s), l'empreinte des images est ${result.images}). Ouvre chaque image.`
      : "Cette livraison n'a pas besoin de preuve.";
  };
}

// A refusal that cites the kitchen's own proof (`docs/captures/<n>/review.json`) as missing asks nothing of a cook: the pass judges again, told so,
// up to twice per head, with no try counted (#6169, after #6154).
export function proofRefusals() {
  const seen = new Map<string, number>();
  return {
    again: (issue: number, head: string, reason: string) => /review\.json|docs\/captures/i.test(reason) && /missing|absent|not found|no (capture|proof|review)|lacks?|manque/i.test(reason) && (seen.get(`${issue} ${head}`) ?? 0) < 2 && !!seen.set(`${issue} ${head}`, (seen.get(`${issue} ${head}`) ?? 0) + 1),
    told: (issue: number, head: string, captures: string) => (seen.has(`${issue} ${head}`) ? `${captures}\n\nThe kitchen alone makes docs/captures/<n>/review.json: judge the code only, never refuse for that proof.` : captures),
  };
}
