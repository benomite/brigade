// The proof of a delivery is made by the pass, never by its cook (#5981): when a delivery changes files covered by a review whose `proof` names
// a project tool, the kitchen runs that tool on the base and on the delivery's head, on a station that has the tool's capability, and keeps what
// differs as the delivery's proof. The tool is run as `<command> --gallery .brigade-proof` from the folder and writes one PNG per screen there.
// The proof is a commit of its own holding only `docs/captures/<n>/` (`review.json` and the images), kept at `refs/brigade/proof/<n>` in the
// clone and on the remote, so the app reads it there; its `source` is the head it was made at, and it is valid for that head only.
import * as fs from "node:fs";
import { join } from "node:path";
import type { Git } from "../kitchen/kitchen.ts";
import { LABELS, type Issue } from "../kitchen/decide.ts";
import type { ChefKitchen } from "../chef-approval.ts";
import { checkTool, type StationTools } from "../ticket-tools.ts";
import type { Tool } from "../shared/tools-declaration.ts";
import { LIMITS, pngProblem, visible } from "../shared/design/limits.ts";
import { coveringReview, isAudioName, filesOf, proofTool, type KitchenSettings, type ReviewScreen } from "../shared/design/review-file.ts";

export const PROOF_DIR = ".brigade-proof";
// A tool that cannot render here (no display, no GPU) writes why in this file of the proof folder and exits 0: the proof has no screens and says so, for the chef to check on screen.
export const NO_DISPLAY = "no-display.txt";
// The note of a truncated proof, under `LIMITS.text` however many screens differ: the names not shown are cut, "a, b, … and 150 more".
function overflowNote(total: number, unshown: string[]): string {
  const head = `Changed on screen: ${total} screens differ, the first ${LIMITS.screens} are shown. Not shown: `;
  const names: string[] = [];
  let length = head.length;
  for (const name of unshown) {
    const rest = unshown.length - names.length - 1, tail = rest > 0 ? `, … and ${rest} more.` : ".";
    if (length + name.length + 2 + tail.length + 20 > LIMITS.text) break;
    names.push(name);
    length += name.length + 2;
  }
  const more = unshown.length - names.length;
  return `${head}${names.join(", ")}${more > 0 ? `${names.length > 0 ? ", " : ""}… and ${more} more` : ""}.`;
}

export const proofRef = (issue: number) => `refs/brigade/proof/${issue}`;
// The reason of a proof whose tool failed on the base, as the chef got it before #6116: "No display", the words of no `no-display.txt` (#6126).
const FAILED_ON_BASE = /^No display to render this delivery, so no screenshot was taken; the chef checks it on screen: the proof tool failed on the base: /;
const failedOnBase = (git: Git, clone: string, n: number): Promise<string | undefined> =>
  git(clone, ["show", `${proofRef(n)}:docs/captures/${n}/review.json`]).then((text) => JSON.parse(text)).catch(() => ({})).then((one: { source?: string; reason?: string }) => (FAILED_ON_BASE.test(one.reason ?? "") ? one.source : undefined));
// Such a card, still waiting for the chef, goes back to the pass with no gesture from the chef: its proof is made again, then the chef is asked again (#6126).
export async function proofAgain(k: Pick<ChefKitchen, "git" | "clone" | "act" | "log">, issues: readonly Issue[]) {
  for (const { number: n } of issues.filter((one) => one.labels.includes(LABELS.parkedChef) && one.labels.includes(LABELS.approved)))
    if ((await failedOnBase(k.git, k.clone, n)) !== undefined) await k.act.labels(n, [LABELS.inPass], [LABELS.parkedChef, LABELS.approved]).then(() => k.log(`#${n} goes back to the pass: its tool failed on the base, its proof is made again`));
}
// Runs a tool in a folder (the base's or the delivery's): `null` when it ran, else why not. Nothing the folder holds runs outside a sandbox.
// `npm`: the project's `npm-install` tool, whose hosts the install of the tool's dependencies may reach.
// `setup`: the folder whose `.claude/brigade/worktree-setup.sh` prepares this one, as the station prepares a cook's worktree (the base's, never the delivery's own), and the ticket's number (#6116).
export type ProofRun = (folder: string, tool: Tool, npm?: Tool, setup?: { from: string; issue: number }) => Promise<string | null>;

// The tool of the review that covers a file of the delivery (the first of those, if several do), or `null`: the delivery has no proof.
export function coveredTool(settings: KitchenSettings | null, files: readonly string[]): string | null {
  const rule = coveringReview(settings?.reviews ?? [], files);
  return rule === undefined ? null : proofTool(rule.proof as string);
}

// What a run wrote for one screen (its file name without extension): a PNG, an audio sample, a build link (a `<name>.build` file holding an https link).
type Output = { png?: Buffer; audio?: { ext: string; bytes: Buffer }; build?: string };
const BUILD = /^https:\/\/\S{1,500}$/;
// The outputs of a run in a folder by screen, or why one is refused (a link, a PNG within no limit, an audio too large, a build that is no https link).
function outputsOf(folder: string): Map<string, Output> | string {
  const outputs = new Map<string, Output>();
  for (const entry of fs.readdirSync(join(folder, PROOF_DIR), { withFileTypes: true })) {
    const stem = entry.name.replace(/\.[^.]*$/, ""), ext = /\.([^.]*)$/.exec(entry.name)?.[1]?.toLowerCase() ?? "", one = outputs.get(stem) ?? {};
    if (ext !== "png" && ext !== "build" && !isAudioName(entry.name)) continue;
    const bytes = entry.isFile() ? fs.readFileSync(join(folder, PROOF_DIR, entry.name)) : Buffer.alloc(0);
    if (ext === "png") {
      const problem = pngProblem(bytes);
      if (problem !== null) return `${entry.name} is ${problem}`;
      one.png = bytes;
    } else if (ext === "build") {
      const link = bytes.toString().trim();
      if (!entry.isFile() || !BUILD.test(link)) return `${entry.name} is not an https link`;
      one.build = link;
    } else {
      if (!entry.isFile() || bytes.length === 0 || bytes.length > LIMITS.audioBytes) return `${entry.name} is empty, not a plain file, or larger than ${LIMITS.audioBytes} bytes`;
      one.audio = { ext, bytes };
    }
    outputs.set(stem, one);
  }
  return outputs;
}
const key = (one: Output | undefined) => JSON.stringify([one?.png?.toString("base64"), one?.audio?.ext, one?.audio?.bytes.toString("base64"), one?.build]);

export function proofMaker(deps: {
  git: Git; clone: string; base: (issue: Issue) => string; settings: () => KitchenSettings | null;
  tools?: { station: () => StationTools; declared: () => Promise<readonly Tool[]> }; run?: ProofRun; baseFolder: (issue: Issue, branch: string) => Promise<string>;
  sendBack: (issue: Issue, reason: string) => Promise<unknown>;
  comments: (issue: number) => Promise<string[]>; comment: (issue: number, body: string, marker: string) => Promise<unknown>;
}) {
  const { git, clone } = deps, failed = new Set<string>(); // a tool's failure, kept for the base commit and the head it failed on: the tool runs again when either moves (#6116)
  // `true` when the delivery needs no proof or its proof is made; `false` when the pass cannot make it: the ticket says why, once, and nothing merges.
  return async (issue: Issue, head: string, folder: string): Promise<boolean> => {
    const base = deps.base(issue), n = issue.number;
    const name = coveredTool(deps.settings(), (await git(clone, [..."diff --name-only --no-renames -z".split(" "), `origin/${base}...${head}`])).split("\0").filter(Boolean));
    if (name === null) return true;
    const say = async (why: string, text: string) => {
      const marker = `<!-- kitchen-proof: ${why} -->`;
      if (!(await deps.comments(n)).some((body) => body.includes(marker))) await deps.comment(n, text, `\n\n${marker}`);
    };
    const hold = (why: string) => say(why, `The pass cannot make the proof of this delivery with the tool “${name}”: ${why} The pass judges it without screens, for the chef to check on screen.`);
    const broken = `${(await git(clone, ["rev-parse", `origin/${base}`]).catch(() => "")).trim()}:${head}`;
    const { tools, run } = deps, declared = (await tools?.declared()) ?? [], lack = tools && checkTool(name, declared, tools.station());
    // A tool this kitchen cannot run says so on the ticket, once, and the pass is launched without screens: nothing is held for a proof nobody can make (#6114).
    const cannot = tools === undefined || run === undefined ? "this kitchen runs no tool." : lack && !lack.ok ? lack.message : "";
    if (cannot) await hold(cannot);
    else if (failed.has(broken)) return false; // its reason is already on the ticket
    const sides = { before: await deps.baseFolder(issue, base), after: folder }, taken: Record<"before" | "after", Map<string, Output>> = { before: new Map(), after: new Map() };
    let unmade = cannot && `the proof tool “${name}” cannot run here: ${cannot}`; // never "no display": that comes only from the tool's own file (#6116)
    for (const side of unmade === "" ? (["before", "after"] as const) : []) {
      fs.rmSync(join(sides[side], PROOF_DIR), { recursive: true, force: true });
      const pictures = (await (run as ProofRun)(sides[side], declared.find((one) => one.name === name) as Tool, declared.find((one) => one.name === "npm-install"), { from: sides.before, issue: n })) ?? outputsOf(sides[side]);
      // A tool that works on the base and fails on the delivery is the delivery's fault: its cook gets the ticket back with the reason.
      if (typeof pictures === "string" && side === "after") { failed.add(broken); await deps.sendBack(issue, `the proof tool “${name}” works on the base and fails on this delivery: ${pictures}`); return false; }
      // A tool that fails on the base says nothing of the delivery, and the chef is never asked to judge blind: the failure is reported on the ticket, and the proof is made again when the base or the delivery moves (#6116).
      // A card the chef already got without screens for it, at this head, is not held: its proof says it was not made, and why (#6126).
      if (typeof pictures === "string" && (await failedOnBase(git, clone, n)) === head) { unmade = `the proof tool failed on the base: ${pictures}`; break; }
      if (typeof pictures === "string") {
        failed.add(broken);
        await say(`base ${broken}`, `The proof tool “${name}” fails on the base, so the pass cannot make the proof of this delivery: ${visible(pictures.slice(0, 500))} The tool needs repair (its project's setup, \`.claude/brigade/worktree-setup.sh\`, prepares the folders it runs in); the pass makes the proof again when the base or the delivery changes.`);
        return false;
      }
      taken[side] = pictures;
    }
    // What differs, byte for byte (the tool draws the same screen as the same bytes): a screen that is new, gone or changed, its sample and its build too.
    const file = join(folder, PROOF_DIR, NO_DISPLAY), said = unmade || (fs.existsSync(file) ? fs.readFileSync(file, "utf8").trim() : "");
    const differing: ReviewScreen[] = [], lost: string[] = [];
    for (const stem of [...new Set([...taken.before.keys(), ...taken.after.keys()])].sort()) {
      const [before, after] = [taken.before.get(stem), taken.after.get(stem)];
      if (said !== "" || key(before) === key(after)) continue;
      const screen: ReviewScreen = { name: stem, note: "Changed on screen.", before: before?.png === undefined ? null : `${stem}-before.png`, after: after?.png === undefined ? null : `${stem}-after.png`, ...(after?.audio === undefined ? {} : { sample: `${stem}-sample.${after.audio.ext}` }), ...(after?.build === undefined ? {} : { build: after.build }) };
      if (filesOf(screen).length === 0 && screen.build === undefined) lost.push(stem);
      else differing.push(screen);
    }
    // A screen whose only change is a sample or a build that is gone shows nothing: it is never read as "no change".
    if (lost.length > 0) { await hold(`${lost.join(", ")} lost a sample or a build, which a review cannot show.`); return false; }
    // More screens than a review holds (a shared colour or CSS): the first ones are shown, and each says how many differ, for the judge to read the diff.
    const unshown = differing.slice(LIMITS.screens).map((one) => one.name);
    const note = unshown.length === 0 ? "" : overflowNote(differing.length, unshown);
    const screens = differing.map((one) => (unshown.length > 0 ? { ...one, note } : one)).slice(0, LIMITS.screens);
    // The proof's commit (only its folder), kept as `refs/brigade/proof/<n>` here and on the remote; the same files are in the pass's folder, for it to open.
    const shown = join(folder, "docs", "captures", String(n)), entries: string[] = [];
    fs.rmSync(shown, { recursive: true, force: true });
    fs.mkdirSync(shown, { recursive: true });
    const put = async (file: string, bytes: string | Buffer) => {
      fs.writeFileSync(join(shown, file), bytes);
      entries.push(`100644 blob ${(await git(clone, ["hash-object", "-w", "--", join(shown, file)])).trim()}\t${file}`);
    };
    const reason = unmade !== "" ? `The proof was not made, so no screenshot was taken; the chef checks it on screen: ${visible(unmade.slice(0, 300))}` : said !== "" ? `No display to render this delivery, so no screenshot was taken; the chef checks it on screen: ${visible(said.slice(0, 300))}` : `the tool “${name}” shows the same on the base and on this delivery`;
    await put("review.json", JSON.stringify({ source: head, screens, ...(screens.length === 0 ? { reason } : {}) }));
    for (const screen of screens) {
      for (const side of ["before", "after"] as const) if (screen[side] !== null) await put(screen[side] as string, taken[side].get(screen.name)?.png as Buffer);
      if (screen.sample !== undefined) await put(screen.sample, taken.after.get(screen.name)?.audio?.bytes as Buffer);
    }
    let tree = (await git(clone, ["mktree"], `${entries.join("\n")}\n`)).trim();
    for (const dir of [String(n), "captures", "docs"]) tree = (await git(clone, ["mktree"], `040000 tree ${tree}\t${dir}\n`)).trim();
    const commit = (await git(clone, [..."-c user.name=Brigade -c user.email=kitchen@brigade.invalid commit-tree".split(" "), tree, "-m", `The proof of ${head}`])).trim();
    await git(clone, ["update-ref", proofRef(n), commit]);
    await git(clone, ["push", "--quiet", "--force", "origin", `${commit}:${proofRef(n)}`]);
    return true;
  };
}
