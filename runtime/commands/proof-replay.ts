// The proof of a review, replayed on the station that serves its project as the pass makes it (#6274): one command, for the second on the
// box and for a cook on a station of its own. It draws the base and the delivery again with the station's own proof chain (the review's
// tool, `proofRun`'s enclosure, gates and project setup, `outputsOf`), in folders of its own (`<worktrees>/replay/`, never the pass's,
// removed after), and says what each side produced: its number of screens, or its failure and the step it broke at. It exits 0 when both
// sides drew, 1 when one did not, 2 when it was called wrong.
//
//   sudo /usr/lib/brigade-station/node/bin/node /usr/lib/brigade-station/runtime/commands/proof-replay.ts <project> <ticket> [<branch>]
//
// Run as root, it runs itself again as the station's service runs: under `systemd-run`, with the user, environment, network rules and
// folders of brigade-station.service (`systemctl cat`, so its drop-ins too). Run as any other user, it runs as it is, on the station
// `BRIGADE_STATION_DIR` names. It is no part of the kitchen: nothing in runtime/src runs it.
import { existsSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { proofRun } from "../src/bac-a-sable/proof-run.ts";
import { branchOf } from "../src/code-host/github/github.ts";
import { coveredTool, NO_DISPLAY, outputsOf, PROOF_DIR, type ProofRun } from "../src/design/proof.ts";
import { settingsOfBase } from "../src/design/settings-of-base.ts";
import { reviewRepos } from "../src/review-repo.ts";
import type { KitchenSettings } from "../src/shared/design/review-file.ts";
import { projectsOfTheKitchen, worktreesOf } from "../src/shared/projects.ts";
import { spawnSync } from "../src/shared/sans-invite.ts";
import type { Tool } from "../src/shared/tools-declaration.ts";
import { lirePortes } from "../src/station/portes.ts";
import { SYSTEMD_PATH } from "../src/systemd-path.ts";
import { declaredTools } from "../src/ticket-tools.ts";
import { gitCli, type Git } from "../src/worktree-git.ts";

// The step a failure belongs to: the tool says its own first, the pass says the others in its own words (proof-run.ts, `outputsOf`).
export function stepOf(said: string): string {
  const own = /\b(dependencies|display|fonts|modules): /.exec(said)?.[1];
  if (own !== undefined) return own;
  if (/^preparing the folder failed|has a worktree setup/.test(said)) return "setup";
  if (/^installing the dependencies|need their dependencies|outside the hosts/.test(said)) return "dependencies";
  if (/^what it wrote: /.test(said)) return "output";
  if (/display/i.test(said)) return "display";
  return /ERR_MODULE_NOT_FOUND|Cannot find (?:module|package)/.test(said) ? "modules" : "tool";
}

// What one side produced: its screens (and why it had no display, when the tool said so), or why it failed.
export type Side = { side: "base" | "delivery"; commit: string; drawn: string | { screens: number; noDisplay?: string } };
export const sideLine = ({ side, commit, drawn }: Side) =>
  `${side} ${commit.slice(0, 12)}: ${typeof drawn === "string" ? `failed at its ${stepOf(drawn)} step: ${drawn}` : `${drawn.screens} screen${drawn.screens === 1 ? "" : "s"}${drawn.noDisplay === undefined ? "" : `, no display: ${drawn.noDisplay}`}`}`;

export type Replay = { git: Git; clone: string; worktrees: string; base: string; branch: string; issue: number; settings: KitchenSettings | null; declared: readonly Tool[]; run: ProofRun };
// The tool of the review that covers what the delivery changes, run on the base's folder and then on the delivery's, the delivery's prepared
// by the base's setup as the pass prepares it. Throws when no review of the delivery names a tool the project declares.
export async function replayProof(o: Replay): Promise<Side[]> {
  const { git, clone } = o, place = join(o.worktrees, "replay"), folders = reviewRepos({ git, clone, worktrees: place });
  await git(clone, ["fetch", "--quiet", "--prune", "origin"]);
  const name = coveredTool(o.settings, (await git(clone, [..."diff --name-only --no-renames -z".split(" "), `origin/${o.base}...origin/${o.branch}`])).split("\0").filter(Boolean));
  const [tool, npm] = [name, "npm-install"].map((one) => o.declared.find((it) => it.name === one));
  if (tool === undefined) throw new Error(name === null ? `no review whose proof names a tool covers what ${o.branch} changes on ${o.base}` : `the tool “${name}” is not declared on ${o.base} (.brigade/tools.json)`);
  try {
    const from = await folders.kitchenFolder(o.base), sides: Side[] = [];
    for (const side of ["base", "delivery"] as const) {
      const folder = side === "base" ? from : await folders.open(o.issue, o.branch), said = join(folder, PROOF_DIR, NO_DISPLAY);
      rmSync(join(folder, PROOF_DIR), { recursive: true, force: true });
      const failed = await o.run(folder, tool, npm, { from, issue: o.issue }), out = failed ?? outputsOf(folder);
      const drawn = typeof out === "string" ? (failed ?? `what it wrote: ${out}`) : { screens: out.size, ...(existsSync(said) ? { noDisplay: readFileSync(said, "utf8").trim() || `the tool wrote ${NO_DISPLAY} with no reason` } : {}) };
      sides.push({ side, commit: (await folders.head(folder)).trim(), drawn });
    }
    return sides;
  } finally {
    rmSync(place, { recursive: true, force: true });
    await git(clone, ["worktree", "prune"]).catch(() => "");
  }
}

// The `systemd-run` properties that make the service's conditions, from its unit as `systemctl cat` prints it: who it runs as, its
// environment, its network rules and its folders; never how it starts, stops or restarts.
const KEPT = /^(User|Group|SupplementaryGroups|WorkingDirectory|Environment|EnvironmentFile|IPAddress(?:Allow|Deny)|(?:Bind|BindReadOnly|ReadWrite|ReadOnly|Inaccessible)Paths|(?:State|Cache|Runtime|Logs|Configuration)Directory(?:Mode)?|Private\w+|Protect\w+|NoNewPrivileges|UMask)=/;
export function serviceProperties(unit: string): string[] {
  let service = false;
  return unit.split("\n").flatMap((raw) => {
    const line = raw.trim();
    if (/^\[.+\]$/.test(line)) service = line === "[Service]";
    return service && KEPT.test(line) ? ["-p", line] : [];
  });
}

const ENCLOSED = "BRIGADE_PROOF_REPLAY";
if (import.meta.main) {
  const [name, ticket, given] = process.argv.slice(2), issue = Number(ticket);
  if (name === undefined || !Number.isInteger(issue) || issue <= 0) {
    console.error("usage: proof-replay.ts <project> <ticket> [<branch>] — the project as the station's kitchen/projects names it, the ticket whose delivery is replayed");
    process.exit(2);
  }
  if (process.getuid?.() === 0 && process.env[ENCLOSED] !== "enclosed") {
    const unit = spawnSync("systemctl", ["cat", "brigade-station.service"], { encoding: "utf8", env: { PATH: SYSTEMD_PATH } });
    if (unit.status !== 0) { console.error(`proof-replay: the station's service cannot be read: ${String(unit.stderr).trim() || unit.error?.message}`); process.exit(2); }
    const again = spawnSync("systemd-run", ["--quiet", "--pipe", "--wait", "--collect", "--service-type=exec", ...serviceProperties(String(unit.stdout)), "-p", `Environment=${ENCLOSED}=enclosed`, "--", process.execPath, import.meta.filename, ...process.argv.slice(2)], { stdio: "inherit", env: { PATH: SYSTEMD_PATH } });
    process.exit(again.status ?? 2);
  }
  const root = process.env.BRIGADE_STATION_DIR ?? "", project = projectsOfTheKitchen(root).find((one) => one.name === name);
  if (project === undefined) { console.error(`proof-replay: ${name} is not a project of the station ${root || "(BRIGADE_STATION_DIR is not set)"}`); process.exit(2); }
  const { clone, base } = project, git = gitCli(process.env, clone), branch = given ?? branchOf(issue), ports = process.env.BRIGADE_STATION_PORTES;
  const read = await settingsOfBase(git, clone, base), settings = "unreadable" in read ? null : read;
  // The project's own gate, read as the kitchen reads it at each launch (kitchen/main.ts).
  const run = proofRun(clone, process.env, process.platform, () => (ports && existsSync(ports) ? (lirePortes(ports).projets[project.name] ?? null) : null));
  console.log(`The proof of ${branch} on ${base}, replayed on this station as the pass makes it:`);
  try {
    const sides = await replayProof({ git, clone, worktrees: worktreesOf(project), base, branch, issue, settings, declared: await declaredTools(git, clone, base), run });
    for (const side of sides) console.log(`- ${sideLine(side)}`);
    process.exit(sides.every((one) => typeof one.drawn !== "string") ? 0 : 1);
  } catch (error) {
    console.log(`- the replay failed: ${(error as Error).message}`);
    process.exit(1);
  }
}
