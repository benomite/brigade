// The proof of a delivery is made by the pass, never by its cook (#5981): when a delivery changes files covered by a review whose `proof` names
// a project tool, the kitchen runs that tool on the base and on the delivery's head, on a station that has the tool's capability, and keeps what
// differs as the delivery's proof. The tool is run as `<command> --gallery .brigade-proof` from the folder and writes one PNG per screen there.
// The proof is a commit of its own holding only `docs/captures/<n>/` (`review.json` and the images), kept at `refs/brigade/proof/<n>` in the
// clone and on the remote, so the app reads it there; its `source` is the head it was made at, and it is valid for that head only.
import * as fs from "node:fs";
import { join } from "node:path";
import type { Git } from "../kitchen/kitchen.ts";
import type { Issue } from "../kitchen/decide.ts";
import type { ChefKitchen } from "../chef-approval.ts";
import { checkTool, type StationTools } from "../ticket-tools.ts";
import type { Tool } from "../shared/tools-declaration.ts";
import type { TicketStore } from "../ticket-store/store.ts";
import { LABELS } from "../shared/labels.ts";
import { standingReview } from "../shared/design/decisions.ts";
import { LIMITS, pngProblem, visible } from "../shared/design/limits.ts"; import { afterAwake, station } from "../station-pause.ts";
import { NO_IMAGES, coveringReview, isAudioName, filesOf, proofTool, type KitchenSettings, type ReviewScreen } from "../shared/design/review-file.ts";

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
// The reason of a proof that shows no screens because it could not draw: "No display to render this delivery…" (a tool with no display, or its failure on
// the base before #6116) or "The proof was not made…" (#6126, #6227, #6250).
const UNSEEN = /^(?:No display to render this delivery|The proof was not made), so no screenshot was taken; the chef checks it on screen: /;
// ...and when its tool failed on the base (#6126, #6227): that card is tried at once, and again when the base moves.
const FAILED_ON_BASE = /^(?:No display to render this delivery|The proof was not made), so no screenshot was taken; the chef checks it on screen: the proof tool(?: “[^”]*”)? (?:failed|fails) on the base: /;
// The base each such card was last sent back at, and the head each was last sent back for: a card is not tried again every turn, only once the base moved (a repair merged) or its branch took captures.
const triedAt = new Map<string, string>(), seen = new WeakMap<object, Set<string>>();
const unseenProof = (git: Git, clone: string, n: number): Promise<string | undefined> =>
  git(clone, ["show", `${proofRef(n)}:docs/captures/${n}/review.json`]).then((text) => JSON.parse(text)).catch(() => ({})).then((one: { reason?: string }) => (UNSEEN.test(one.reason ?? "") ? one.reason : undefined));
// Such a card, still waiting for the chef, goes back to the pass with no gesture from the chef: its proof is made again, then the chef is asked again (#6126). So does
// a card already waiting when the kitchen starts (the box may have gained a display, a fixed tool: its update restarts the kitchen), and a card whose request showed
// no image when its branch took a new commit that changes `docs/captures/<n>/` (#6250).
export async function proofAgain(k: Pick<ChefKitchen, "git" | "clone" | "act" | "log" | "comments"> & { base: (issue: Issue) => string; branch: (issue: Issue) => string; settings: () => KitchenSettings | null }, issues: readonly Issue[]) {
  const known = seen.get(k.act) ?? new Set<string>(), started = !seen.has(k.act);
  seen.set(k.act, known);
  const git = (...args: string[]) => k.git(k.clone, args).catch(() => "");
  for (const issue of issues.filter((one) => one.labels.includes(LABELS.parkedChef) && one.labels.includes(LABELS.approved))) {
    const n = issue.number, key = `${k.clone}#${n}`;
    const why = await unseenProof(k.git, k.clone, n);
    const request = standingReview(await k.comments(n))?.request, none = request?.kind === "review" && request.images === NO_IMAGES;
    // A box that never drew left no proof ref at all (#6254): that card is taken again only if a review with a proof tool covers its files, never a risk-zone or release card (`proof: null`).
    const covered = none && coveredTool(k.settings(), (await git("diff", "--name-only", "--no-renames", `origin/${k.base(issue)}...origin/${k.branch(issue)}`)).split("\n")) !== null;
    if (why === undefined && !covered) continue;
    await git("fetch", "--quiet", "origin"); // the branch may have moved since the clone was read
    const now = (await git("rev-parse", `origin/${k.base(issue)}`)).trim(), tried = triedAt.get(key);
    const head = (await git("rev-parse", `origin/${k.branch(issue)}`)).trim();
    const captured = none && request.head !== "" && head !== "" && head !== request.head && !triedAt.has(`${key}@${head}`) && (await git("diff", "--name-only", "--no-renames", request.head, head, "--", `docs/captures/${n}/`)).trim() !== "";
    const old = started && !known.has(key), failed = FAILED_ON_BASE.test(why ?? "") && (now === "" || tried !== now);
    known.add(key);
    if (!old && !failed && !captured) continue;
    triedAt.set(key, now), triedAt.set(`${key}@${head}`, now);
    await k.act.labels(n, [LABELS.inPass], [LABELS.parkedChef, LABELS.approved]).then(() => k.log(`#${n} goes back to the pass: its proof showed no screens, it is made again`));
  }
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
// The outputs of a run in a folder by screen, or why one is refused (a link, a PNG within no limit, an audio too large, a build that is no https link). A replay reads them too (commands/proof-replay.ts).
export function outputsOf(folder: string): Map<string, Output> | string {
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
// What the tool's runs left, read from their folders as soon as they end: the review's folder may be made again before they are used.
type Shots = { before?: Map<string, Output> | string; after?: Map<string, Output> | string; said: string };
const key = (one: Output | undefined) => JSON.stringify([one?.png?.toString("base64"), one?.audio?.ext, one?.audio?.bytes.toString("base64"), one?.build]);

// A tool that fails on the base is repaired by a ticket the kitchen puts on the rail, one per reason, never by the chef (#6127).
export const REPAIR_LABEL = "proof-repair";
const REPAIR_LABELS = [LABELS.ready, "prio:0", REPAIR_LABEL];
// The reason without what changes from one run to the next: up to how the program ended, never the tail of what it said.
export const repairTitle = (tool: string, reason: string) => `Repair the proof tool “${tool}”: on the base, ${visible((/^[^]*?(?:exited with -?\d+|was stopped after \d+ s)/.exec(reason)?.[0] ?? reason).replace(/\s+/g, " ")).slice(0, 180)}`;
const repairBody = (tool: string, reason: string, first: number, project?: string | null) => project !== undefined
  ? `The pass cannot make the proofs of ${project ?? "a private project"}: its proof tool “${tool}” fails on the base in the folder the kitchen prepared, a failure of the kitchen's environment (its folder, its setup, its gates), not of the project's code. It was first met on its ticket ${project === null ? "" : project}#${first}. ${project === null ? "The project is private: nothing it said is written here." : `What the tool said:\n\n\`\`\`\n${visible(reason.slice(0, 1500)).replaceAll("`", "'")}\n\`\`\``}\n\nRepair the kitchen so that the tool runs on the base as the contract of a proof tool says (\`agents/kitchen/proof-tool.md\`); the project's deliveries are judged without screens until this is merged. On the station, \`commands/proof-replay.ts <project> ${first}\` replays this proof as the pass makes it and says what the base and the delivery each produced (docs/runtime/README.md, "Replaying a proof on the station").`
  : `The proof tool “${tool}” fails on the base branch, so the pass cannot make the proof of any delivery its review covers: each one is judged without screens until this is merged. It was first met on #${first}. What the tool said:\n\n\`\`\`\n${visible(reason.slice(0, 1500)).replaceAll("`", "'")}\n\`\`\`\n\nRepair the tool, or the project's setup that prepares the folders it runs in (\`.claude/brigade/worktree-setup.sh\`), so that it runs on the base as the contract of a proof tool says. Once this is merged, the pass makes the proofs again, with no other gesture.`;

// A failure on the base that only the kitchen's folder makes (a module its install did not bring, its install itself) is no project's to repair: its ticket goes on Brigade's rail (#6247).
const KITCHEN = /ERR_MODULE_NOT_FOUND|Cannot find (?:module|package)|^installing the dependencies/;
// A failure of the pass's own environment, not of the delivery (#6238): a module the base's folder had, or a folder that was not prepared.
const ENVIRONMENT = /ERR_MODULE_NOT_FOUND|Cannot find (?:module|package)|^(?:preparing the folder failed|installing the dependencies|the project has a worktree setup)|need their dependencies/;

export function proofMaker(deps: {
  git: Git; clone: string; base: (issue: Issue) => string; settings: () => KitchenSettings | null;
  tools?: { station: () => StationTools; declared: () => Promise<readonly Tool[]> }; run?: ProofRun; baseFolder: (issue: Issue, branch: string) => Promise<string>;
  sendBack: (issue: Issue, reason: string) => Promise<unknown>;
  comments: (issue: number) => Promise<string[]>; comment: (issue: number, body: string, marker: string) => Promise<unknown>;
  tickets?: Pick<TicketStore, "labelled" | "open" | "ensureLabels">; // where the repair of a tool failing on the base is put on the rail (#6127)
  brigade?: { file: (title: string, body: string) => Promise<number>; repo: string; project: () => Promise<string | null> }; // Brigade's rail, and the project's name, `null` when it is private (#6247)
  deadlineMs?: number; // how long a proof may run before it counts as failed (tests); the default holds both sides' setup and tool, each at its own limit
}) {
  // A tool's failure, kept for the base commit and the head it failed on: the tool runs again when either moves (#6116). A failure on the base keeps its reason
  // until the delivery is told which ticket repairs it, so a GitHub error tells it again at the next turn, never by running the tool again.
  // A hold nothing lifts is never kept (#6156): once the ticket is told, a delivery that still comes back (no repair blocks it) is launched with an unseen proof that says why.
  const { git, clone } = deps, failed = new Map<string, string>(), told = new Map<string, string>(); // told: the repair its screens wait for
  // The runs of a proof, by ticket and by base and head: a turn does not wait for them, and the next turns go on
  // without them, the ticket held, until they end (#6153); then the turn that reviews it again uses them.
  const making = new Map<string, { issue: number; shots: Promise<Shots>; done: boolean; from: number }>();
  // The proofs of a project run one at a time, in the order asked (#6259): eight deliveries sent to the pass together drew sixteen renders at once, each past
  // its limit. The base is drawn once per base commit and tool, in the one base folder, and every delivery on it is compared with that render; a render that
  // drew no screen (the tool failed, or had no display) is drawn again, the box or the tool may have changed since (`proofAgain`).
  let queue: Promise<unknown> = Promise.resolve(), drawn = { at: "", folder: "", before: undefined as Shots["before"] };
  // The open repair ticket of this reason, else a new one on the project's rail, or on Brigade's when the kitchen's folder failed (which reopens its
  // closed one once its fix is installed, #6275): the delivery's card names it (#6127, #6247).
  const repair = async (issue: number, tool: string, reason: string): Promise<string> => {
    const brigade = KITCHEN.test(reason) ? deps.brigade : undefined, project = await brigade?.project(), body = repairBody(tool, reason, issue, project), title = repairTitle(tool, reason), tickets = deps.tickets!;
    if (brigade) return `${brigade.repo}#${await brigade.file(`Repair the kitchen's proof folder: the tool “${tool}” of ${project ?? "a private project"} fails on the base with ${KITCHEN.exec(reason)?.[0]}`, body)}`;
    const open = (await tickets.labelled(REPAIR_LABEL, 100)).find((one) => one.open && one.title === title);
    return `#${open ? open.number : await tickets.ensureLabels(REPAIR_LABELS).then(() => tickets.open(title, body, REPAIR_LABELS))}`;
  };
  // `true` when the delivery needs no proof or its proof is made; `false` when the pass cannot make it: the ticket says why, once, and nothing merges;
  // `"making"` while its tool still runs: the ticket waits, and its project's other tickets do not (`making()` names those tickets).
  const prove = async (issue: Issue, head: string, folder: string): Promise<boolean | "making"> => {
    const base = deps.base(issue), n = issue.number;
    const name = coveredTool(deps.settings(), (await git(clone, [..."diff --name-only --no-renames -z".split(" "), `origin/${base}...${head}`])).split("\0").filter(Boolean));
    if (name === null) return true;
    const say = async (why: string, text: string, marker = `<!-- kitchen-proof: ${why} -->`) => void (!(await deps.comments(n)).some((body) => body.includes(marker)) && (await deps.comment(n, text, `\n\n${marker}`)));
    const hold = (why: string) => say(why, `The pass cannot make the proof of this delivery with the tool “${name}”: ${why} The pass judges it without screens, for the chef to check on screen.`);
    const broken = `${(await git(clone, ["rev-parse", `origin/${base}`]).catch(() => "")).trim()}:${head}`;
    // A tool that fails on the base says nothing of the delivery, and the chef is never asked to judge blind (#6116) nor to repair it: the ticket
    // that repairs the tool is on the rail and the delivery's ticket says which, but nothing is held for it: the pass is launched with an unseen proof (#6166).
    const tell = async (reason: string): Promise<void> => {
      if (deps.tickets !== undefined) failed.set(broken, reason); // with no rail to put its repair on, nothing is held for it, and it is tried again at the next turn (#6128)
      const fix = deps.tickets === undefined ? "" : await repair(n, name, reason), held = fix && `, and this delivery is not held for it`;
      await say(`base ${broken}`, `The proof tool “${name}” fails on the base, so the pass cannot make the proof of this delivery: ${visible(reason.slice(0, 500))} ${/^#|^$/.test(fix) ? `The tool needs repair${fix && `: ${fix} repairs it, on the rail`}${held} (its project's setup, \`.claude/brigade/worktree-setup.sh\`, prepares the folders it runs in)` : `This is the kitchen's own environment, not this project's code: Brigade's ticket ${fix} repairs it${held}`}; the pass judges it without screens, for the chef to check on screen.`);
      told.set(broken, fix);
    };
    const waits = () => (told.get(broken) ? `its screens wait for ${told.get(broken)}: ` : "");
    const { tools, run } = deps, declared = (await tools?.declared()) ?? [], lack = tools && checkTool(name, declared, tools.station());
    // A tool this kitchen cannot run says so on the ticket, once, and the pass is launched without screens: nothing is held for a proof nobody can make (#6114).
    const cannot = tools === undefined || run === undefined ? "this kitchen runs no tool." : lack && !lack.ok ? lack.message : "";
    if (cannot) await hold(cannot);
    else if (failed.has(broken) && !told.has(broken)) await tell(failed.get(broken) as string); // told again: a code host error did not let it be told
    const taken: Record<"before" | "after", Map<string, Output>> = { before: new Map(), after: new Map() };
    let unmade = cannot && `the proof tool “${name}” cannot run here: ${cannot}`; // never "no display": that comes only from the tool's own file (#6116)
    if (!cannot && failed.has(broken)) unmade = `the proof tool “${name}” failed here: ${waits()}${visible((failed.get(broken) as string).slice(0, 300))}`;
    let shots: Shots = { said: "" };
    if (unmade === "") {
      const at = `${n} ${broken}`;
      for (const [other, one] of making) if (one.issue === n && other !== at) making.delete(other); // made for a base or a head that moved
      if (!making.has(at)) {
        // A run that never ends (a child of the tool keeping its pipe open after the kill) held the review for ever: past the deadline the proof fails as a run stopped at its limit does.
        // The deadline counts from the proof's own start, never from when it was queued behind the others (#6259).
        const deadline = deps.deadlineMs ?? 2 * (LIMITS.setupSeconds + LIMITS.proofSeconds) * 1000, stopped = `the proof was stopped after ${Math.round(deadline / 1000)} s`;
        const [tool, npm] = [name, "npm-install"].map((one) => declared.find((it) => it.name === one)), onBase = broken.replace(/:.*/, ` ${name}`);
        const draw = async (dir: string) => (fs.rmSync(join(dir, PROOF_DIR), { recursive: true, force: true }), (await (deps.run as ProofRun)(dir, tool as Tool, npm, { from: drawn.folder, issue: n })) ?? outputsOf(dir));
        const shoot = async (): Promise<Shots> => {
          if (drawn.at !== onBase || !(drawn.before instanceof Map && drawn.before.size > 0)) drawn = { at: onBase, folder: await deps.baseFolder(issue, base), before: undefined };
          const shots: Shots = { before: (drawn.before ??= await draw(drawn.folder)), said: "" }, file = join(folder, PROOF_DIR, NO_DISPLAY);
          if (typeof shots.before === "string" && !issue.labels.includes(REPAIR_LABEL)) return shots; // the delivery is not drawn when the base fails, but for the repair's own
          // An empty file still says the tool could not render: never read as a proof that shows no change (#6240).
          return { ...shots, after: await draw(folder), said: fs.existsSync(file) ? fs.readFileSync(file, "utf8").trim() || `the tool wrote ${NO_DISPLAY} with no reason` : "" };
        };
        let timer: NodeJS.Timeout | undefined;
        const late = () => new Promise<Shots>((next) => void (timer = afterAwake(deadline, () => next({ before: stopped, after: stopped, said: "" }))).unref()); // a sleep or a lost network uses none of it (#6278)
        const runs = queue.then(() => Promise.race([shoot(), late()])).finally(() => clearTimeout(timer));
        const one = { issue: n, shots: runs, done: false, from: Date.now() };
        making.set(at, one), (queue = runs.then(() => (one.done = true), () => (one.done = true)));
        await new Promise((next) => setImmediate(next)); // a tool that ends at once (nothing to draw, a fake) is used in this very turn
      }
      const one = making.get(at)!;
      if (!one.done) return "making";
      making.delete(at), (shots = await one.shots);
      // A side that failed while the station slept or had no network says nothing of the tool: it is drawn again, nothing told, filed or sent back (#6278).
      if ([shots.before, shots.after].some((side) => typeof side === "string") && (await station.paused(one.from))) return "making";
    }
    for (const side of unmade === "" ? (["before", "after"] as const) : []) {
      const pictures = shots[side] as Map<string, Output> | string;
      // A tool that works on the base and fails on the delivery is the delivery's fault: its cook gets the ticket back with the reason.
      // ...unless the pass's own folder is what failed (a module or a setup the base's folder had): that is said, nothing is sent back, and the pass judges it without screens (#6238).
      if (typeof pictures === "string" && side === "after") {
        failed.set(broken, pictures); told.set(broken, "");
        if (!ENVIRONMENT.test(pictures)) { await deps.sendBack(issue, `the proof tool “${name}” works on the base and fails on this delivery: ${pictures}`); return false; }
        await say(`environment ${broken}`, `The pass could not prepare its folder to make the proof of this delivery, though the tool “${name}” works on the base: ${visible(pictures.slice(0, 500))} This is a failure of the pass's environment, not of the delivery: nothing is sent back for it, and the pass judges it without screens, for the chef to check on screen.`);
        unmade = `the proof tool “${name}” could not run in the pass's folder: ${visible(pictures.slice(0, 300))}`;
        break;
      }
      // The repair itself is proved by its head alone: the failure on its base is the one it repairs, so every screen it draws is new.
      if (typeof pictures === "string" && issue.labels.includes(REPAIR_LABEL)) continue;
      if (typeof pictures === "string") { await tell(pictures); unmade = `the proof tool “${name}” fails on the base: ${waits()}${visible(pictures.slice(0, 300))}`; break; }
      taken[side] = pictures;
    }
    // What differs, byte for byte (the tool draws the same screen as the same bytes): a screen that is new, gone or changed, its sample and its build too.
    const said = unmade || shots.said;
    const differing: ReviewScreen[] = [], lost: string[] = [];
    for (const stem of [...new Set([...taken.before.keys(), ...taken.after.keys()])].sort()) {
      const [before, after] = [taken.before.get(stem), taken.after.get(stem)];
      if (said !== "" || key(before) === key(after)) continue;
      const screen: ReviewScreen = { name: stem, note: "Changed on screen.", before: before?.png === undefined ? null : `${stem}-before.png`, after: after?.png === undefined ? null : `${stem}-after.png`, ...(after?.audio === undefined ? {} : { sample: `${stem}-sample.${after.audio.ext}` }), ...(after?.build === undefined ? {} : { build: after.build }) };
      if (filesOf(screen).length === 0 && screen.build === undefined) lost.push(stem);
      else differing.push(screen);
    }
    // A screen whose only change is a sample or a build that is gone shows nothing: it is never read as "no change".
    if (lost.length > 0) { const why = `${lost.join(", ")} lost a sample or a build, which a review cannot show.`; await hold(why); unmade = `the proof tool “${name}” cannot show it: ${why}`; differing.length = 0; }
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
    // One line, the chef's card shows it as it is (#6240).
    const line = (text: string) => visible(text.replace(/\s+/g, " ").trim().slice(0, 300));
    const reason = unmade !== "" ? `The proof was not made, so no screenshot was taken; the chef checks it on screen: ${line(unmade)}` : said !== "" ? `No display to render this delivery, so no screenshot was taken; the chef checks it on screen: ${line(said)}` : `the tool “${name}” shows the same on the base and on this delivery`;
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
  return Object.assign(prove, { making: () => [...making.values()].flatMap((one) => (one.done ? [] : [one.issue])) });
}
