// A delivery's captures, checked before the pass (spec 8.3): `docs/captures/<n>/review.json` and its PNG files are read from the commit,
// never from the worktree, and must be valid and current. Nothing here trusts a file name, a mode or an image's own words.
import { parseReview, reviewHash, type KitchenSettings, type Review } from "./review-file.ts";
import type { Git } from "../kitchen/kitchen.ts";
import type { Issue } from "../kitchen/decide.ts";
import type { Gestures } from "../kitchen/github.ts";
import { openCapturesChild } from "../epics.ts";

export type Captures =
  | { kind: "not-needed" }
  | { kind: "no-change"; reason: string }
  | { kind: "review"; review: Review; images: string }
  | { kind: "bad"; reason: string };

const MAX_BYTES = 1_048_576;
// `git` hands its output back as UTF-8 text: the signature's first byte, 0x89, reads as U+FFFD; the other seven are exact.
const PNG_START = "�PNG\r\n\x1a\n";
const inside = (path: string, prefixes: readonly string[]) => prefixes.some((prefix) => path.startsWith(prefix));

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
  // In `screens`, or, when the list is empty, anywhere but the captures' own folder.
  const touches = (path: string) => !path.startsWith(`${folder}/`) && (settings.screens.length === 0 || inside(path, settings.screens));
  const changed = (await run("diff", "--name-only", "-z", `${base}...${head}`)).split("\0").filter(Boolean);
  const needed = input.required === true || settings.screens.length === 0 || changed.some(touches);

  const files = new Map<string, { mode: string; type: string; blob: string }>();
  for (const entry of (await run("ls-tree", "-z", head, "--", `${folder}/`)).split("\0").filter(Boolean)) {
    const [info, path] = entry.split("\t") as [string, string];
    const [mode, type, blob] = info.split(" ") as [string, string, string];
    files.set(path.slice(folder.length + 1), { mode, type, blob });
  }
  const bad = (reason: string): Captures => ({ kind: "bad", reason });
  const file = files.get("review.json");
  if (file === undefined) return needed ? bad(`${folder}/review.json is missing: the captures of this delivery are required`) : { kind: "not-needed" };
  if (file.mode !== "100644" || file.type !== "blob") return bad(`${folder}/review.json is not a regular file`);
  const review = parseReview(await run("cat-file", "blob", file.blob));
  if ("invalid" in review) return bad(`${folder}/review.json is invalid: ${review.invalid}`);

  const blobs = new Map<string, string>();
  for (const name of new Set(review.screens.flatMap((one) => [one.before, one.after]).filter((one): one is string => one !== null))) {
    const image = files.get(name);
    if (image === undefined) return bad(`${folder}/${name} is missing`);
    if (image.mode !== "100644" || image.type !== "blob") return bad(`${folder}/${name} is not a regular file (mode ${image.mode}, ${image.type}): a link or an executable is refused`);
    if (Number((await run("cat-file", "-s", image.blob)).trim()) > MAX_BYTES) return bad(`${folder}/${name} is over 1 MB`);
    if (!(await run("cat-file", "blob", image.blob)).startsWith(PNG_START)) return bad(`${folder}/${name} is not a PNG image`);
    blobs.set(name, image.blob);
  }

  // Current: nothing in `screens` has changed since `source`, but what a clean update from the base brought.
  const stale = (what: string) => bad(`the captures are out of date: ${what}; take them again from a new commit and put its SHA in "source"`);
  if (!(await run("merge-base", "--is-ancestor", review.source, head).then(() => true, () => false))) return stale(`"source" ${review.source} is not a commit of this branch`);
  const since = (await run("rev-list", "--parents", `${review.source}..${head}`, `^${base}`)).split("\n").filter(Boolean).map((line) => line.split(" ") as [string, ...string[]]);
  for (const [commit, ...parents] of since) {
    if (parents.length === 1) {
      const paths = (await run("diff-tree", "-r", "--name-only", "--no-commit-id", "-z", commit)).split("\0").filter(Boolean);
      if (paths.some(touches)) return stale(`commit ${commit.slice(0, 10)} changes ${paths.find(touches)}`);
    } else {
      // A merge counts when it is exactly what a clean `git merge` of its parents gives, under `screens`.
      const merged = parents.length === 2 ? await run("merge-tree", "--write-tree", parents[0] as string, parents[1] as string).then((out) => out.split("\n")[0] as string, () => null) : null;
      const paths = merged === null ? [] : (await run("diff-tree", "-r", "--name-only", "-z", merged, `${commit}^{tree}`)).split("\0").filter(Boolean);
      if (merged === null) return stale(`merge ${commit.slice(0, 10)} was not a clean merge of its parents`);
      if (paths.some(touches)) return stale(`merge ${commit.slice(0, 10)} changes ${paths.find(touches)} beyond a clean merge`);
    }
  }
  return review.screens.length === 0 ? { kind: "no-change", reason: review.reason as string } : { kind: "review", review, images: await reviewHash(review, blobs) };
}

// Which captures a delivery needs (spec 8.2): a lone ticket and an epic's final PR on their own folder; an epic's captures ticket on the
// epic's folder against its branch, whatever the diff; any other child none. Bad captures are handled here: a ticket goes back to a cook
// (a counted try), an epic gets one captures ticket, never a second while one is open. Returns what the pass is told (in French like its
// prompt), or `null` when the delivery was refused and no pass must judge it.
export function capturesGate(deps: { git: Git; base: string; settings: () => KitchenSettings | null; epicBranches: () => number[]; issues: () => Issue[]; act: Pick<Gestures, "open" | "comment">; sendBack: (issue: Issue, reason: string, counts: boolean) => Promise<void>; log: (line: string) => void }) {
  return async (issue: Issue, cwd: string): Promise<string | null> => {
    const settings = deps.settings();
    const child = issue.epic !== undefined && deps.epicBranches().includes(issue.epic);
    if (settings === null || settings.design !== "chef" || (child && issue.capturesOf !== issue.epic)) return "";
    const n = child ? (issue.epic as number) : issue.number;
    const head = (await deps.git(cwd, ["rev-parse", "HEAD"])).trim();
    const result = await checkCaptures({ git: deps.git, cwd, head, base: `origin/${child ? `epic/${n}` : deps.base}`, folder: `docs/captures/${n}`, settings, required: child });
    if (result.kind === "bad") {
      if (!issue.labels.includes("epic")) await deps.sendBack(issue, result.reason, true);
      else if (!deps.issues().some((one) => one.capturesOf === issue.number)) deps.log(`#${issue.number} epic: captures child #${await openCapturesChild(deps.act, issue, result.reason)} opened — ${result.reason}`);
      return null;
    }
    return result.kind === "no-change" ? `Les captures disent qu'aucun écran ne change : « ${result.reason} ». Vérifie cette raison contre le diff : refuse si un écran change.`
      : result.kind === "review" ? `Les captures de docs/captures/${n}/ sont valides (${result.review.screens.length} écran(s), l'empreinte des images est ${result.images}). Ouvre chaque image.`
      : "Cette livraison n'a pas besoin de captures.";
  };
}
