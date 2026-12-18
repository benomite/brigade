// The proof of a delivery is made by the pass, never by its cook (#5981): when a delivery changes files covered by a review whose `proof` names
// a project tool, the kitchen runs that tool on the base and on the delivery's head, on a station that has the tool's capability, and keeps what
// differs as the delivery's proof. The tool is run as `<command> --gallery .brigade-proof` from the folder and writes one PNG per screen there.
// The proof is a commit of its own holding only `docs/captures/<n>/` (`review.json` and the images), kept at `refs/brigade/proof/<n>` in the
// clone and on the remote, so the app reads it there; its `source` is the head it was made at, and it is valid for that head only.
import * as fs from "node:fs";
import { join } from "node:path";
import type { Git } from "../kitchen/kitchen.ts";
import type { Issue } from "../kitchen/decide.ts";
import { checkTool, type StationTools } from "../ticket-tools.ts";
import type { Tool } from "../shared/tools-declaration.ts";
import { LIMITS, pngProblem } from "../shared/design/limits.ts";
import { proofTool, type KitchenSettings, type ReviewScreen } from "../shared/design/review-file.ts";

export const PROOF_DIR = ".brigade-proof";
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
// Runs a tool in a folder (the base's or the delivery's): `null` when it ran, else why not. Nothing the folder holds runs outside a sandbox.
// `npm`: the project's `npm-install` tool, whose hosts the install of the tool's dependencies may reach.
export type ProofRun = (folder: string, tool: Tool, npm?: Tool) => Promise<string | null>;

// The tool of the first review that covers a file of the delivery and asks for a proof, or `null`: the delivery has no proof. The proof's own folder is never a file it covers.
export function coveredTool(settings: KitchenSettings | null, files: readonly string[]): string | null {
  const rule = settings?.reviews.find((one) => one.proof !== null && one.epic !== true && files.some((file) => !file.startsWith("docs/captures/") && (one.paths.length === 0 || one.paths.some((path) => file.startsWith(path)))));
  return rule === undefined ? null : proofTool(rule.proof as string);
}

// The PNG files a run wrote in a folder, or why one is refused (a link, a file that is no PNG within the limits).
function picturesOf(folder: string): Map<string, Buffer> | string {
  const pictures = new Map<string, Buffer>();
  for (const entry of fs.readdirSync(join(folder, PROOF_DIR), { withFileTypes: true }).filter((one) => /\.png$/i.test(one.name))) {
    const bytes = entry.isFile() ? fs.readFileSync(join(folder, PROOF_DIR, entry.name)) : Buffer.alloc(0), problem = pngProblem(bytes);
    if (problem !== null) return `${entry.name} is ${problem}`;
    pictures.set(entry.name, bytes);
  }
  return pictures;
}

export function proofMaker(deps: {
  git: Git; clone: string; base: (issue: Issue) => string; settings: () => KitchenSettings | null;
  tools?: { station: () => StationTools; declared: () => Promise<readonly Tool[]> }; run?: ProofRun; baseFolder: (issue: Issue, branch: string) => Promise<string>;
  sendBack: (issue: Issue, reason: string) => Promise<unknown>;
  comments: (issue: number) => Promise<string[]>; comment: (issue: number, body: string, marker: string) => Promise<unknown>;
}) {
  const { git, clone } = deps, failed = new Set<string>(); // a tool's failure, kept for the commit it failed on: the tool runs again only at a new commit
  // `true` when the delivery needs no proof or its proof is made; `false` when the pass cannot make it: the ticket says why, once, and nothing merges.
  return async (issue: Issue, head: string, folder: string): Promise<boolean> => {
    const base = deps.base(issue), n = issue.number;
    const name = coveredTool(deps.settings(), (await git(clone, [..."diff --name-only --no-renames -z".split(" "), `origin/${base}...${head}`])).split("\0").filter(Boolean));
    if (name === null) return true;
    const hold = async (why: string) => {
      const marker = `<!-- kitchen-proof: ${why} -->`;
      if (!(await deps.comments(n)).some((body) => body.includes(marker))) await deps.comment(n, `The pass cannot make the proof of this delivery with the tool “${name}”, so it is not merged: ${why}`, `\n\n${marker}`);
      return false;
    };
    if (deps.tools === undefined || deps.run === undefined) return hold("this kitchen runs no tool");
    const declared = await deps.tools.declared(), lack = checkTool(name, declared, deps.tools.station());
    if (!lack.ok) return hold(lack.message);
    if (failed.has(head)) return false; // its reason is already on the ticket
    const sides = { before: await deps.baseFolder(issue, base), after: folder }, taken = {} as Record<"before" | "after", Map<string, Buffer>>;
    for (const side of ["before", "after"] as const) {
      fs.rmSync(join(sides[side], PROOF_DIR), { recursive: true, force: true });
      const pictures = (await deps.run(sides[side], declared.find((one) => one.name === name) as Tool, declared.find((one) => one.name === "npm-install"))) ?? picturesOf(sides[side]);
      // A tool that works on the base and fails on the delivery is the delivery's fault: its cook gets the ticket back with the reason.
      if (typeof pictures === "string" && side === "after") { failed.add(head); await deps.sendBack(issue, `the proof tool “${name}” works on the base and fails on this delivery: ${pictures}`); return false; }
      if (typeof pictures === "string") { failed.add(head); return hold(`the tool failed on the ${side === "before" ? "base" : "delivery"}: ${pictures}`); }
      taken[side] = pictures;
    }
    // What differs, byte for byte (the tool draws the same screen as the same bytes): a screen that is new, gone or changed.
    const differing: ReviewScreen[] = [...new Set([...taken.before.keys(), ...taken.after.keys()])].sort().flatMap((file) => {
      const [before, after] = [taken.before.get(file), taken.after.get(file)], stem = file.slice(0, -4);
      return before !== undefined && before.equals(after ?? Buffer.alloc(0)) ? [] : [{ name: stem, note: "Changed on screen.", before: before === undefined ? null : `${stem}-before.png`, after: after === undefined ? null : `${stem}-after.png` }];
    });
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
    await put("review.json", JSON.stringify({ source: head, screens, ...(screens.length === 0 ? { reason: `the tool “${name}” shows the same on the base and on this delivery` } : {}) }));
    for (const screen of screens) for (const side of ["before", "after"] as const) if (screen[side] !== null) await put(screen[side] as string, taken[side].get(`${screen.name}.png`) as Buffer);
    let tree = (await git(clone, ["mktree"], `${entries.join("\n")}\n`)).trim();
    for (const dir of [String(n), "captures", "docs"]) tree = (await git(clone, ["mktree"], `040000 tree ${tree}\t${dir}\n`)).trim();
    const commit = (await git(clone, [..."-c user.name=Brigade -c user.email=kitchen@brigade.invalid commit-tree".split(" "), tree, "-m", `The proof of ${head}`])).trim();
    await git(clone, ["update-ref", proofRef(n), commit]);
    await git(clone, ["push", "--quiet", "--force", "origin", `${commit}:${proofRef(n)}`]);
    return true;
  };
}
