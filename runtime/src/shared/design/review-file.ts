// The design review's files and markers (spec 8.1, 8.3, 8.4, 8.6): the project's setting, `review.json` and `sketches.json`, the hash of what the
// chef sees, and the markers the kitchen and the app write in comments. The app imports this file too: it uses no `node:` module, only web APIs.
import { LIMITS, misleading } from "./limits.ts";
import { GITHUB, readProviders, type Providers } from "../providers.ts";
// The app reads the same limits through this file (the kitchen imports it; the app names no other file of the old runtime).
export { LIMITS, pngProblem, visible } from "./limits.ts";

// One rule: these files, this proof, this judge. `judge` is "pass", "chef", or a human of the project by their login on the code host.
// `epic`: the rule covers only an epic's pull request (what `release: chef` translates to).
export type ReviewRule = { paths: string[]; proof: string | null; judge: string; reference?: string; epic?: boolean };
export type KitchenSettings = { reviews: ReviewRule[]; providers?: Providers; warning?: string };
// The old keys as the file has them: `risk` and `screens` lists of paths, `release` and `design` words.
export type OldKeys = Record<string, any>;

const isList = (value: unknown): value is string[] => Array.isArray(value) && value.every((one) => typeof one === "string");
const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);

// What the old keys `risk`, `release`, `design` and `screens` mean, as reviews.
export const reviewsOfOldKeys = (old: OldKeys): ReviewRule[] => [
  ...(old.risk?.length ? [{ paths: [...old.risk], proof: null, judge: "chef" }] : []),
  ...(old.release === "chef" ? [{ paths: [], proof: null, judge: "chef", epic: true }] : []),
  ...(old.design !== undefined && old.design !== "auto" ? [{ paths: [...(old.screens ?? [])], proof: "captures", judge: "chef" }] : []),
];

const LOGIN = /^[a-z0-9][a-z0-9._-]*$/i;
const named = (value: unknown) => typeof value === "string" && value !== "";
function readReviews(value: unknown): ReviewRule[] | string {
  const readable = (one: unknown) => isRecord(one) && isList(one.paths) && (one.proof === undefined || one.proof === null || named(one.proof)) && (one.judge === undefined || (named(one.judge) && LOGIN.test(one.judge as string))) && (one.reference === undefined || named(one.reference)) && (one.epic === undefined || typeof one.epic === "boolean");
  if (Array.isArray(value) && value.every(readable)) return value.map((one) => ({ proof: null, judge: "chef", ...one }));
  return '.brigade/kitchen.json: "reviews" must be a list of reviews, each with "paths" (a list), and optionally "proof" (a tool or null), "judge" ("pass", "chef" or a login), "reference" (a path), "epic" (true or false)';
}

// The project tool a review's proof names (the old `design` key's "captures" is the tool `capture`).
export const proofTool = (proof: string): string => (proof === "captures" ? "capture" : proof);

// What a review asking for a proof tool the project does not declare says to the chef, with what to add (#6107); nothing if it is declared.
export function proofMissing(rule: ReviewRule | undefined, declared: readonly { name: string }[]): string[] {
  const tool = rule?.proof ? proofTool(rule.proof) : "";
  const files = rule?.paths.join(", ") || "every file";
  if (tool === "" || declared.some((one) => one.name === tool)) return [];
  return [`The review of ${files} (.brigade/kitchen.json) asks for the tool “${tool}” to prove a change, but the project declares no such tool (.brigade/tools.json). Add “${tool}” there, in a pull request: until then, a ticket that changes ${files} waits.`];
}

// The first review asking for a proof that covers a file of the delivery (the proof's own folder is never a file it covers), or `undefined`:
// its tool, its judge and its reference are the delivery's, not those of the first review that asks for a proof.
export const coveringReview = <R extends ReviewRule>(reviews: readonly R[], files: readonly string[]): R | undefined =>
  reviews.find((one) => one.proof !== null && one.epic !== true && files.some((file) => !file.startsWith("docs/captures/") && (one.paths.length === 0 || one.paths.some((path) => file.startsWith(path)))));

// What the kitchen decides from the reviews: those judged by a human hold a delivery. `zones`: the paths whose change waits for the judge
// (`[""]` is every file); `release`: an epic's pull request waits for its judge; `design`: what carries captures waits for it too; `screens`:
// the paths that carry them (empty: every file). `judges`: who judges what applies, "chef" when no review says (the review that covers the delivery's files, for a proof).
export function decided(settings: KitchenSettings | null) {
  const human = (settings?.reviews ?? []).filter((one) => one.judge !== "pass");
  const lone = human.filter((one) => !one.epic);
  const shots = lone.filter((one) => one.proof !== null);
  const zones = lone.filter((one) => one.proof === null).map((one) => ({ paths: one.paths.length === 0 ? [""] : one.paths, judge: one.judge }));
  const release = human.find((one) => one.epic && one.proof === null);
  return {
    zones: zones.flatMap((one) => one.paths),
    release: release !== undefined,
    design: shots.length > 0,
    screens: shots.some((one) => one.paths.length === 0) ? [] : shots.flatMap((one) => one.paths),
    judges: {
      zone: (files: readonly string[]) => zones.find((one) => files.some((file) => one.paths.some((path) => file.startsWith(path))))?.judge ?? "chef",
      release: release?.judge ?? "chef",
      design: (files: readonly string[]) => coveringReview(shots, files)?.judge ?? "chef",
    },
  };
}

// `null`: `.brigade/kitchen.json` is confirmed missing from the base branch. Any other trouble is `unreadable`: nothing merges until it is fixed.
export function readSettings(text: string | null): KitchenSettings | { unreadable: string } {
  if (text === null) return { reviews: [], providers: GITHUB };
  const file = parseJson(text, ".brigade/kitchen.json");
  if (typeof file === "string") return { unreadable: file };
  for (const key of ["risk", "screens"]) if (file[key] !== undefined && !isList(file[key])) return { unreadable: `.brigade/kitchen.json: "${key}" must be a list of paths` };
  const declared = file.reviews === undefined ? [] : readReviews(file.reviews);
  if (typeof declared === "string") return { unreadable: declared };
  const providers = readProviders(file);
  if ("unreadable" in providers) return providers;
  const warning = file.design !== undefined && file.design !== "auto" && file.design !== "chef" ? `.brigade/kitchen.json: unknown "design" value ${JSON.stringify(file.design)}, counted as "chef"` : undefined;
  const reviews = [...declared, ...reviewsOfOldKeys(file as OldKeys)];
  return { reviews, providers, ...(warning === undefined ? {} : { warning }) };
}

// A screen's proof: the captures `before` and `after`, and optionally an audio `sample` to play, a `build` to try (an https link).
export type ReviewScreen = { name: string; note: string; before: string | null; after: string | null; sample?: string; build?: string };
export type Review = { source: string; screens: ReviewScreen[]; reason?: string };
export type Sketch = { letter: "A" | "B" | "C"; name: string; image: string; reason: string; recommended: boolean };
export type Sketches = { question: string; sketches: Sketch[] };

const FILE_NAME = /^[a-z0-9][a-z0-9._-]*\.png$/i;
const isFileName = (value: unknown): value is string => typeof value === "string" && FILE_NAME.test(value) && !value.includes("..");
const AUDIO_NAME = /^[a-z0-9][a-z0-9._-]*\.(?:mp3|ogg|wav|m4a)$/i;
export const isAudioName = (value: unknown): value is string => typeof value === "string" && AUDIO_NAME.test(value) && !value.includes("..");
const isBuild = (value: unknown) => /^https:\/\/\S{1,500}$/.test(String(value));
// The files a screen names, to read in its folder.
export const filesOf = (one: ReviewScreen): string[] => [one.before, one.after, one.sample].filter((name): name is string => typeof name === "string");
// What a screen may carry besides its captures, and how each is read.
const PROOFS = { sample: isAudioName, build: isBuild };
const isText = (value: unknown): value is string => typeof value === "string" && value.trim() !== "";
// Why a text is refused, or `null`: too long, or hiding something from the reader (the same on both sides).
const textProblem = (text: string): string | null => {
  if (text.length > LIMITS.text) return `a text of ${text.length} characters: at most ${LIMITS.text}`;
  const hidden = misleading(text);
  return hidden === null ? null : `a text has the hidden character ${hidden}`;
};
// The parsed object, or why the text is not one.
const parseJson = (text: string, name: string): Record<string, unknown> | string => {
  try {
    const file: unknown = JSON.parse(text);
    return isRecord(file) ? file : `${name} is not a JSON object`;
  } catch (error) {
    return `${name} is not valid JSON: ${(error as Error).message}`;
  }
};

export function parseReview(text: string): Review | { invalid: string } {
  const file = parseJson(text, "review.json");
  if (typeof file === "string") return { invalid: file };
  if (typeof file.source !== "string" || !/^(?:[0-9a-f]{40}|[0-9a-f]{64})$/i.test(file.source)) return { invalid: '"source" must be the full SHA of a commit' };
  if (!Array.isArray(file.screens)) return { invalid: '"screens" must be a list' };
  if (file.screens.length > LIMITS.screens) return { invalid: `${file.screens.length} screens: at most ${LIMITS.screens}` };
  if (file.reason !== undefined && typeof file.reason !== "string") return { invalid: '"reason" must be text' };
  if (file.screens.length === 0 && !isText(file.reason)) return { invalid: "no screens and no reason: say why nothing changes on screen" };
  const screens: ReviewScreen[] = [];
  for (const [i, one] of (file.screens as unknown[]).entries()) {
    const at = `screen ${i + 1}`;
    if (!isRecord(one)) return { invalid: `${at} is not an object` };
    if (!isText(one.name)) return { invalid: `${at}: "name" must be text, not blank` };
    if (typeof one.note !== "string") return { invalid: `${at}: "note" must be text` };
    for (const side of ["before", "after"] as const) if (one[side] !== null && !isFileName(one[side])) return { invalid: `${at}: "${side}" must be null or a PNG file name of the folder` };
    const proof: Record<string, string> = {};
    for (const [key, valid] of Object.entries(PROOFS)) {
      if (one[key] === undefined) continue;
      if (!valid(one[key])) return { invalid: `${at}: "${key}" must be ${key === "build" ? "an https link" : key === "sample" ? "an audio file name (mp3, ogg, wav or m4a)" : "a PNG file name"} of the folder` };
      proof[key] = one[key] as string;
    }
    if (one.before === null && one.after === null && Object.keys(proof).length === 0) return { invalid: `${at}: "before" and "after" are both null, and it has no sample or build` };
    for (const problem of [one.name, one.note].map(textProblem)) if (problem !== null) return { invalid: `${at}: ${problem}` };
    screens.push({ name: one.name, note: one.note, before: one.before as string | null, after: one.after as string | null, ...proof });
  }
  if (typeof file.reason === "string" && textProblem(file.reason) !== null) return { invalid: `"reason": ${textProblem(file.reason)}` };
  return { source: file.source, screens, ...(file.reason === undefined ? {} : { reason: file.reason }) };
}

export function parseSketches(text: string): Sketches | { invalid: string } {
  const file = parseJson(text, "sketches.json");
  if (typeof file === "string") return { invalid: file };
  if (!isText(file.question)) return { invalid: '"question" must be text, not blank' };
  if (textProblem(file.question) !== null) return { invalid: `"question": ${textProblem(file.question)}` };
  if (!Array.isArray(file.sketches) || file.sketches.length < 2 || file.sketches.length > 3) return { invalid: "2 or 3 sketches are needed" };
  const sketches: Sketch[] = [];
  for (const [i, one] of (file.sketches as unknown[]).entries()) {
    const letter = "ABC"[i] as "A" | "B" | "C";
    if (!isRecord(one)) return { invalid: `sketch ${letter} is not an object` };
    if (one.letter !== letter) return { invalid: `sketch ${i + 1} must have the letter ${letter}: letters are A, B, then C, in order` };
    if (!isText(one.name)) return { invalid: `sketch ${letter}: "name" must be text, not blank` };
    if (!isFileName(one.image)) return { invalid: `sketch ${letter}: "image" must be a PNG file name of the folder` };
    if (typeof one.reason !== "string") return { invalid: `sketch ${letter}: "reason" must be text` };
    if (typeof one.recommended !== "boolean") return { invalid: `sketch ${letter}: "recommended" must be true or false` };
    for (const problem of [one.name, one.reason].map(textProblem)) if (problem !== null) return { invalid: `sketch ${letter}: ${problem}` };
    sketches.push({ letter, name: one.name, image: one.image, reason: one.reason, recommended: one.recommended });
  }
  if (sketches.filter((one) => one.recommended).length !== 1) return { invalid: "exactly one sketch must be recommended" };
  return { question: file.question, sketches };
}

async function sha256(text: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}
// A file with no blob is an error, never a `null`: the hash would then say an image was seen when it was not.
const blobOf = (blobs: ReadonlyMap<string, string>, file: string | null): string | null => {
  if (file === null) return null;
  const blob = blobs.get(file);
  if (blob === undefined) throw new Error(`no git blob for ${file}`);
  return blob;
};

// What the chef sees, in order: names, notes and images (by git blob). `source` is left out: identical images retaken keep the approval.
export const reviewHash = async (review: Review, blobs: ReadonlyMap<string, string>): Promise<string> =>
  sha256(JSON.stringify(review.screens.map((s) => [s.name, s.note, blobOf(blobs, s.before), blobOf(blobs, s.after), ...((s.sample ?? s.build) === undefined ? [] : [s.sample === undefined ? null : blobOf(blobs, s.sample), s.build ?? null])])));
export const sketchesHash = async (sketches: Sketches, blobs: ReadonlyMap<string, string>): Promise<string> =>
  sha256(JSON.stringify([sketches.question, sketches.sketches.map((s) => [s.letter, s.name, s.reason, s.recommended, blobOf(blobs, s.image)])]));

// One request to a human judge (the chef when `judge` is missing), whatever the review: `images` is the hash of the captures it shows, or `none` when its proof is the change alone.
export const NO_IMAGES = "none";
export type ReviewRequest = { kind: "review"; pr: number; head: string; images: string; change: string; judge?: string };
export type SketchesRequest = { kind: "sketches"; head: string; images: string };
export type DesignRequest = ReviewRequest | SketchesRequest;
export type DesignAnswer =
  | { decision: "approve" | "send-back"; pr: number; images: string; change: string; text: string }
  | { decision: "choose"; choice: "A" | "B" | "C"; images: string; text: string }
  | { decision: "others"; images: string; text: string };

const SHA = "[0-9a-f]{40}(?:[0-9a-f]{24})?", HASH = "[0-9a-f]{64}", CHANGE = "(?:[0-9a-f]+|none|empty)";
const OLD_REVIEW_REQUEST = new RegExp(`^<!-- brigade:design-review ()pr=(\\d+) head=(${SHA}) images=(${HASH}) change=(${CHANGE}) -->$`);
const REVIEW_REQUEST = new RegExp(`^<!-- brigade:review-request judge=([a-zA-Z0-9][a-zA-Z0-9._-]*) pr=(\\d+) head=(${SHA}) images=(${HASH}|${NO_IMAGES}) change=(${CHANGE}) -->$`);
const SKETCHES_REQUEST = new RegExp(`^<!-- brigade:design-sketches head=(${SHA}) images=(${HASH}) -->$`);
const REVIEW_ANSWER = new RegExp(`^<!-- brigade:design-answer pr=(\\d+) images=(${HASH}) change=(${CHANGE}) decision=(approve|send-back) -->[ \\t]*(?:\\r?\\n|$)`);
const CHOOSE_ANSWER = new RegExp(`^<!-- brigade:design-answer images=(${HASH}) decision=choose choice=([ABC]) -->[ \\t]*(?:\\r?\\n|$)`);
const OTHERS_ANSWER = new RegExp(`^<!-- brigade:design-answer images=(${HASH}) decision=others -->[ \\t]*(?:\\r?\\n|$)`);

export function requestMarker(request: DesignRequest): string {
  return request.kind === "review" ? `<!-- brigade:review-request judge=${request.judge ?? "chef"} pr=${request.pr} head=${request.head} images=${request.images} change=${request.change} -->` : `<!-- brigade:design-sketches head=${request.head} images=${request.images} -->`;
}

// A request posted in the old form (`design-review`, the chef's) is read as one of the chef: its empty first group stands for the judge. The marker counts only alone on its line, outside a quote and a fenced or indented code block; the last one wins.
export function readRequest(body: string): DesignRequest | null {
  let found: DesignRequest | null = null;
  let fence: string | null = null;
  for (const line of body.split(/\r?\n/)) {
    const opening = /^ {0,3}(`{3,}|~{3,})/.exec(line)?.[1];
    if (fence !== null) {
      if (opening !== undefined && opening[0] === fence[0] && opening.length >= fence.length && /^ {0,3}[`~]+\s*$/.test(line)) fence = null;
      continue;
    }
    if (opening !== undefined) fence = opening;
    else if (/^(?: {4}|\t)/.test(line) || /^ {0,3}>/.test(line)) continue;
    const text = line.trimEnd();
    const review = REVIEW_REQUEST.exec(text) ?? OLD_REVIEW_REQUEST.exec(text);
    const sketches = SKETCHES_REQUEST.exec(text);
    if (review !== null) found = { kind: "review", judge: review[1] || "chef", pr: Number(review[2]), head: review[3] as string, images: review[4] as string, change: review[5] as string };
    else if (sketches !== null) found = { kind: "sketches", head: sketches[1] as string, images: sketches[2] as string };
  }
  return found;
}

export function answerBody(answer: DesignAnswer): string {
  const marker =
    answer.decision === "choose" ? `<!-- brigade:design-answer images=${answer.images} decision=choose choice=${answer.choice} -->`
    : answer.decision === "others" ? `<!-- brigade:design-answer images=${answer.images} decision=others -->`
    : `<!-- brigade:design-answer pr=${answer.pr} images=${answer.images} change=${answer.change} decision=${answer.decision} -->`;
  return `${marker}\n${answer.text}`;
}

// An answer is a comment that starts with its marker. A request to change something needs the chef's words.
export function readAnswer(body: string): DesignAnswer | null {
  const rest = (match: RegExpExecArray) => body.slice(match[0].length).trim();
  const review = REVIEW_ANSWER.exec(body), choose = CHOOSE_ANSWER.exec(body);
  if (review !== null) {
    const decision = review[4] as "approve" | "send-back", text = rest(review);
    return decision === "send-back" && text === "" ? null : { decision, pr: Number(review[1]), images: review[2] as string, change: review[3] as string, text };
  }
  if (choose !== null) return { decision: "choose", choice: choose[2] as "A" | "B" | "C", images: choose[1] as string, text: rest(choose) };
  const others = OTHERS_ANSWER.exec(body);
  if (others === null || rest(others) === "") return null;
  return { decision: "others", images: others[1] as string, text: rest(others) };
}
