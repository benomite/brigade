import * as fs from "node:fs";
import { join } from "node:path";
import { type Git, type Tool, LABELS, standingReview, LIMITS, pngProblem, visible, NO_IMAGES, coveringReview, isAudioName, filesOf, proofTool, type KitchenSettings, type ReviewScreen } from "../shared/index.ts";
import type { Issue } from "../kitchen/index.ts";
import type { ChefKitchen } from "./chef-approval.ts";
import { checkTool, type StationTools } from "../tools/index.ts";
import type { TicketStore } from "../ticket-store/index.ts";
 import { afterAwake, station } from "../supervision/index.ts";

export const PROOF_DIR = ".brigade-proof";
export const NO_DISPLAY = "no-display.txt";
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
const UNSEEN = /^(?:No display to render this delivery|The proof was not made), so no screenshot was taken; the chef checks it on screen: /;
const FAILED_ON_BASE = /^(?:No display to render this delivery|The proof was not made), so no screenshot was taken; the chef checks it on screen: the proof tool(?: “[^”]*”)? (?:failed|fails) on the base: /;
const triedAt = new Map<string, string>(), seen = new WeakMap<object, Set<string>>();
const unseenProof = (git: Git, clone: string, n: number): Promise<string | undefined> =>
  git(clone, ["show", `${proofRef(n)}:docs/captures/${n}/review.json`]).then((text) => JSON.parse(text)).catch(() => ({})).then((one: { reason?: string }) => (UNSEEN.test(one.reason ?? "") ? one.reason : undefined));
export async function proofAgain(k: Pick<ChefKitchen, "git" | "clone" | "act" | "log" | "comments"> & { base: (issue: Issue) => string; branch: (issue: Issue) => string; settings: () => KitchenSettings | null }, issues: readonly Issue[]) {
  const known = seen.get(k.act) ?? new Set<string>(), started = !seen.has(k.act);
  seen.set(k.act, known);
  const git = (...args: string[]) => k.git(k.clone, args).catch(() => "");
  for (const issue of issues.filter((one) => one.labels.includes(LABELS.parkedChef) && one.labels.includes(LABELS.approved))) {
    const n = issue.number, key = `${k.clone}#${n}`;
    const why = await unseenProof(k.git, k.clone, n);
    const request = standingReview(await k.comments(n))?.request, none = request?.kind === "review" && request.images === NO_IMAGES;
    const covered = none && coveredTool(k.settings(), (await git("diff", "--name-only", "--no-renames", `origin/${k.base(issue)}...origin/${k.branch(issue)}`)).split("\n")) !== null;
    if (why === undefined && !covered) continue;
    await git("fetch", "--quiet", "origin");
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
export type ProofRun = (folder: string, tool: Tool, setup?: { from: string; issue: number }) => Promise<string | null>;

export function coveredTool(settings: KitchenSettings | null, files: readonly string[]): string | null {
  const rule = coveringReview(settings?.reviews ?? [], files);
  return rule === undefined ? null : proofTool(rule.proof as string);
}

type Output = { png?: Buffer; audio?: { ext: string; bytes: Buffer }; build?: string };
const BUILD = /^https:\/\/\S{1,500}$/;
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
type Shots = { before?: Map<string, Output> | string; after?: Map<string, Output> | string; said: string };
const key = (one: Output | undefined) => JSON.stringify([one?.png?.toString("base64"), one?.audio?.ext, one?.audio?.bytes.toString("base64"), one?.build]);

export const REPAIR_LABEL = "proof-repair";
const REPAIR_LABELS = [LABELS.ready, "prio:0", REPAIR_LABEL];
export const repairTitle = (tool: string, reason: string) => `Repair the proof tool “${tool}”: on the base, ${visible((/^[^]*?(?:exited with -?\d+|was stopped after \d+ s)/.exec(reason)?.[0] ?? reason).replace(/\s+/g, " ")).slice(0, 180)}`;
const repairBody = (tool: string, reason: string, first: number, project?: string | null) => project !== undefined
  ? `The pass cannot make the proofs of ${project ?? "a private project"}: its proof tool “${tool}” fails on the base in the folder the kitchen prepared, a failure of the kitchen's environment (its folder, its setup, its gates), not of the project's code. It was first met on its ticket ${project === null ? "" : project}#${first}. ${project === null ? "The project is private: nothing it said is written here." : `What the tool said:\n\n\`\`\`\n${visible(reason.slice(0, 1500)).replaceAll("`", "'")}\n\`\`\``}\n\nRepair the kitchen so that the tool runs on the base as the contract of a proof tool says (\`agents/kitchen/proof-tool.md\`); the project's deliveries are judged without screens until this is merged. On the station, \`commands/proof-replay.ts <project> ${first}\` replays this proof as the pass makes it and says what the base and the delivery each produced (docs/runtime/README.md, "Replaying a proof on the station").`
  : `The proof tool “${tool}” fails on the base branch, so the pass cannot make the proof of any delivery its review covers: each one is judged without screens until this is merged. It was first met on #${first}. What the tool said:\n\n\`\`\`\n${visible(reason.slice(0, 1500)).replaceAll("`", "'")}\n\`\`\`\n\nRepair the tool, or the project's setup that prepares the folders it runs in (\`.claude/brigade/worktree-setup.sh\`), so that it runs on the base as the contract of a proof tool says. Once this is merged, the pass makes the proofs again, with no other gesture.`;

const KITCHEN = /ERR_MODULE_NOT_FOUND|Cannot find (?:module|package)/;
const ENVIRONMENT = /ERR_MODULE_NOT_FOUND|Cannot find (?:module|package)|^preparing the folder failed/;

export function proofMaker(deps: {
  git: Git; clone: string; base: (issue: Issue) => string; settings: () => KitchenSettings | null;
  tools?: { station: () => StationTools; declared: () => Promise<readonly Tool[]> }; run?: ProofRun; baseFolder: (issue: Issue, branch: string) => Promise<string>;
  sendBack: (issue: Issue, reason: string) => Promise<unknown>;
  comments: (issue: number) => Promise<string[]>; comment: (issue: number, body: string, marker: string) => Promise<unknown>;
  tickets?: Pick<TicketStore, "labelled" | "open" | "ensureLabels">;
  brigade?: { file: (title: string, body: string) => Promise<number>; repo: string; project: () => Promise<string | null> };
  deadlineMs?: number;
}) {
  const { git, clone } = deps, failed = new Map<string, string>(), told = new Map<string, string>();
  const making = new Map<string, { issue: number; shots: Promise<Shots>; done: boolean; from: number }>();
  let queue: Promise<unknown> = Promise.resolve(), drawn = { at: "", folder: "", before: undefined as Shots["before"] };
  const repair = async (issue: number, tool: string, reason: string): Promise<string> => {
    const brigade = KITCHEN.test(reason) ? deps.brigade : undefined, project = await brigade?.project(), body = repairBody(tool, reason, issue, project), title = repairTitle(tool, reason), tickets = deps.tickets!;
    if (brigade) return `${brigade.repo}#${await brigade.file(`Repair the kitchen's proof folder: the tool “${tool}” of ${project ?? "a private project"} fails on the base with ${KITCHEN.exec(reason)?.[0]}`, body)}`;
    const open = (await tickets.labelled(REPAIR_LABEL, 100)).find((one) => one.open && one.title === title);
    return `#${open ? open.number : await tickets.ensureLabels(REPAIR_LABELS).then(() => tickets.open(title, body, REPAIR_LABELS))}`;
  };
  const prove = async (issue: Issue, head: string, folder: string): Promise<boolean | "making"> => {
    const base = deps.base(issue), n = issue.number;
    const name = coveredTool(deps.settings(), (await git(clone, [..."diff --name-only --no-renames -z".split(" "), `origin/${base}...${head}`])).split("\0").filter(Boolean));
    if (name === null) return true;
    const say = async (why: string, text: string, marker = `<!-- kitchen-proof: ${why} -->`) => void (!(await deps.comments(n)).some((body) => body.includes(marker)) && (await deps.comment(n, text, `\n\n${marker}`)));
    const hold = (why: string) => say(why, `The pass cannot make the proof of this delivery with the tool “${name}”: ${why} The pass judges it without screens, for the chef to check on screen.`);
    const broken = `${(await git(clone, ["rev-parse", `origin/${base}`]).catch(() => "")).trim()}:${head}`;
    const tell = async (reason: string): Promise<void> => {
      if (deps.tickets !== undefined) failed.set(broken, reason);
      const fix = deps.tickets === undefined ? "" : await repair(n, name, reason), held = fix && `, and this delivery is not held for it`;
      await say(`base ${broken}`, `The proof tool “${name}” fails on the base, so the pass cannot make the proof of this delivery: ${visible(reason.slice(0, 500))} ${/^#|^$/.test(fix) ? `The tool needs repair${fix && `: ${fix} repairs it, on the rail`}${held} (its project's setup, \`.claude/brigade/worktree-setup.sh\`, prepares the folders it runs in)` : `This is the kitchen's own environment, not this project's code: Brigade's ticket ${fix} repairs it${held}`}; the pass judges it without screens, for the chef to check on screen.`);
      told.set(broken, fix);
    };
    const waits = () => (told.get(broken) ? `its screens wait for ${told.get(broken)}: ` : "");
    const { tools, run } = deps, declared = (await tools?.declared()) ?? [], lack = tools && checkTool(name, declared, tools.station());
    const cannot = tools === undefined || run === undefined ? "this kitchen runs no tool." : lack && !lack.ok ? lack.message : "";
    if (cannot) await hold(cannot);
    else if (failed.has(broken) && !told.has(broken)) await tell(failed.get(broken) as string);
    const taken: Record<"before" | "after", Map<string, Output>> = { before: new Map(), after: new Map() };
    let unmade = cannot && `the proof tool “${name}” cannot run here: ${cannot}`;
    if (!cannot && failed.has(broken)) unmade = `the proof tool “${name}” failed here: ${waits()}${visible((failed.get(broken) as string).slice(0, 300))}`;
    let shots: Shots = { said: "" };
    if (unmade === "") {
      const at = `${n} ${broken}`;
      for (const [other, one] of making) if (one.issue === n && other !== at) making.delete(other);
      if (!making.has(at)) {
        const deadline = deps.deadlineMs ?? 2 * (LIMITS.setupSeconds + LIMITS.proofSeconds) * 1000, stopped = `the proof was stopped after ${Math.round(deadline / 1000)} s`;
        const tool = declared.find((it) => it.name === name), onBase = broken.replace(/:.*/, ` ${name}`);
        const draw = async (dir: string) => (fs.rmSync(join(dir, PROOF_DIR), { recursive: true, force: true }), (await (deps.run as ProofRun)(dir, tool as Tool, { from: drawn.folder, issue: n })) ?? outputsOf(dir));
        const shoot = async (): Promise<Shots> => {
          if (drawn.at !== onBase || !(drawn.before instanceof Map && drawn.before.size > 0)) drawn = { at: onBase, folder: await deps.baseFolder(issue, base), before: undefined };
          const shots: Shots = { before: (drawn.before ??= await draw(drawn.folder)), said: "" }, file = join(folder, PROOF_DIR, NO_DISPLAY);
          if (typeof shots.before === "string" && !issue.labels.includes(REPAIR_LABEL)) return shots;
          return { ...shots, after: await draw(folder), said: fs.existsSync(file) ? fs.readFileSync(file, "utf8").trim() || `the tool wrote ${NO_DISPLAY} with no reason` : "" };
        };
        let timer: NodeJS.Timeout | undefined;
        const late = () => new Promise<Shots>((next) => void (timer = afterAwake(deadline, () => next({ before: stopped, after: stopped, said: "" }))).unref());
        const runs = queue.then(() => Promise.race([shoot(), late()])).finally(() => clearTimeout(timer));
        const one = { issue: n, shots: runs, done: false, from: Date.now() };
        making.set(at, one), (queue = runs.then(() => (one.done = true), () => (one.done = true)));
        await new Promise((next) => setImmediate(next));
      }
      const one = making.get(at)!;
      if (!one.done) return "making";
      making.delete(at), (shots = await one.shots);
      if ([shots.before, shots.after].some((side) => typeof side === "string") && (await station.paused(one.from))) return "making";
    }
    for (const side of unmade === "" ? (["before", "after"] as const) : []) {
      const pictures = shots[side] as Map<string, Output> | string;
      if (typeof pictures === "string" && side === "after") {
        failed.set(broken, pictures); told.set(broken, "");
        if (!ENVIRONMENT.test(pictures)) { await deps.sendBack(issue, `the proof tool “${name}” works on the base and fails on this delivery: ${pictures}`); return false; }
        await say(`environment ${broken}`, `The pass could not prepare its folder to make the proof of this delivery, though the tool “${name}” works on the base: ${visible(pictures.slice(0, 500))} This is a failure of the pass's environment, not of the delivery: nothing is sent back for it, and the pass judges it without screens, for the chef to check on screen.`);
        unmade = `the proof tool “${name}” could not run in the pass's folder: ${visible(pictures.slice(0, 300))}`;
        break;
      }
      if (typeof pictures === "string" && issue.labels.includes(REPAIR_LABEL)) continue;
      if (typeof pictures === "string") { await tell(pictures); unmade = `the proof tool “${name}” fails on the base: ${waits()}${visible(pictures.slice(0, 300))}`; break; }
      taken[side] = pictures;
    }
    const said = unmade || shots.said;
    const differing: ReviewScreen[] = [], lost: string[] = [];
    for (const stem of [...new Set([...taken.before.keys(), ...taken.after.keys()])].sort()) {
      const [before, after] = [taken.before.get(stem), taken.after.get(stem)];
      if (said !== "" || key(before) === key(after)) continue;
      const screen: ReviewScreen = { name: stem, note: "Changed on screen.", before: before?.png === undefined ? null : `${stem}-before.png`, after: after?.png === undefined ? null : `${stem}-after.png`, ...(after?.audio === undefined ? {} : { sample: `${stem}-sample.${after.audio.ext}` }), ...(after?.build === undefined ? {} : { build: after.build }) };
      if (filesOf(screen).length === 0 && screen.build === undefined) lost.push(stem);
      else differing.push(screen);
    }
    if (lost.length > 0) { const why = `${lost.join(", ")} lost a sample or a build, which a review cannot show.`; await hold(why); unmade = `the proof tool “${name}” cannot show it: ${why}`; differing.length = 0; }
    const unshown = differing.slice(LIMITS.screens).map((one) => one.name);
    const note = unshown.length === 0 ? "" : overflowNote(differing.length, unshown);
    const screens = differing.map((one) => (unshown.length > 0 ? { ...one, note } : one)).slice(0, LIMITS.screens);
    const shown = join(folder, "docs", "captures", String(n)), entries: string[] = [];
    fs.rmSync(shown, { recursive: true, force: true });
    fs.mkdirSync(shown, { recursive: true });
    const put = async (file: string, bytes: string | Buffer) => {
      fs.writeFileSync(join(shown, file), bytes);
      entries.push(`100644 blob ${(await git(clone, ["hash-object", "-w", "--", join(shown, file)])).trim()}\t${file}`);
    };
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
