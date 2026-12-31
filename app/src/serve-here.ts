// « Which station also cooks <project>? → this computer »: the project joins this computer's new kitchen, as
// docs/runtime/mac-new-kitchen.md says — one line `<name> <owner/repo> <base> [CLONE=<path>] [TICKETS=<project>]` in
// `<station dir>/kitchen/projects`, which the station rereads on its own. The clone is the one the app already holds when
// it is a copy of the repository, else one made at `<station dir>/<name>/depot`. A refusal is one sentence naming its cause.
import { execFileSync } from "node:child_process";
import { appendFileSync, existsSync, mkdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { SEATBELT, MINIMUM_VERSION, atLeast } from "../../runtime/src/shared/sandbox-probes.ts";
import { projectsFile, projectsOfTheKitchen } from "../../runtime/src/shared/projects.ts";
import { writeWhole } from "../../runtime/src/shared/read-json.ts";
import type { LocalCopy } from "./first-launch.ts";
import type { ServedHere } from "./removal.ts";
import type { SignInForGit } from "./account/git-sign-in.ts";
import { isOneMac } from "./platform.ts";
import { isRepositoryOf, NAMES_OF_PROVIDERS, type Provider } from "./projects/services.ts";
export type ProjectToServe = { nom: string; dossier: string; base?: string; ticketsDepot?: string };
export type ReadOfServed = { depots: string[] } | { refus: string; detail?: string };
type Probes = { platform: string; seatbelt: boolean; claude: string | null; minimum: string; atLeast(version: string, minimum: string): boolean };
// This machine's sandbox probes. The minimum version is the runtime's own (runtime/src/shared/sandbox-probes.ts): the app and the runtime ship together.
export function probesOfThisMachine(claude: string): () => Probes {
  return () => {
    let version: string | null = null;
    try { version = execFileSync(claude, ["--version"], { encoding: "utf8", timeout: 30_000, stdio: ["ignore", "pipe", "ignore"] }); } catch {}
    return { platform: process.platform, seatbelt: existsSync(SEATBELT), claude: version, minimum: MINIMUM_VERSION, atLeast: atLeast };
  };
}
type Options = {
  stationDir: string;
  repository: string;
  // Where the project's code lives, GitHub unless it says gitlab: the copy is cloned from there, and git is lent that service's sign-in.
  host?: Provider;
  project: ProjectToServe | undefined;
  probes(): Probes;
  // The app's own copy of the repository, or the one at the station's default place, else a new clone there.
  openCopy(options: { repository: string; host?: Provider; project: string; folder?: string; root: string }): Promise<LocalCopy>;
  readBase(folder: string): Promise<string | undefined>;
  // The kitchen fetches and pushes with this computer's git: it is given the app's GitHub sign-in when it holds none (git-sign-in.ts).
  lendSignIn(): Promise<SignInForGit>;
};

const WORD = /^[A-Za-z0-9][A-Za-z0-9_.-]*$/;
export const canNameAKitchen = (name: string): boolean => WORD.test(name);
const VERSION = /(\d+\.\d+\.\d+)/;
const refuse = (refus: string, detail?: string): ReadOfServed => ({ refus, ...(detail === undefined ? {} : { detail }) });
const unwritable = (error: unknown) => refuse(`this computer's kitchen could not be written to (${error instanceof Error ? error.message : String(error)})`);
const alike = (a: string | undefined, b: string) => a?.toLowerCase() === b.toLowerCase();

function linesOf(stationDir: string): string[][] {
  let text = "";
  try { text = readFileSync(projectsFile(stationDir), "utf8"); } catch {}
  return text.split("\n").map((line) => line.trim()).filter((line) => line !== "" && !line.startsWith("#")).map((line) => line.split(/\s+/));
}

// Why this computer cannot cook a project in its new kitchen, in a sentence; undefined when it can.
export function whyNoSandbox(probes: Probes): string | undefined {
  if (!isOneMac(probes.platform)) return "this computer is not a Mac, and only a Mac's sandbox keeps a cook away from the chef's keys: serve it from the box instead";
  if (!probes.seatbelt) return "this Mac has no sandbox for its cooks (macOS's sandbox-exec is missing), and a cook never runs without one";
  if (probes.claude === null) return "Claude Code did not answer on this Mac, so it cannot be told whether it knows the sandbox: install or open Claude Code, then try again";
  const version = VERSION.exec(probes.claude)?.[1];
  if (version === undefined) return "Claude Code's version cannot be read on this Mac, so it cannot be told whether it knows the sandbox: update Claude Code, then try again";
  if (!probes.atLeast(version, probes.minimum)) return `Claude Code ${version} on this Mac is too old for its sandbox (${probes.minimum} or newer is needed): run \`claude update\`, then try again`;
  return undefined;
}

export async function serveHere(options: Options): Promise<ReadOfServed> {
  const { stationDir, repository } = options;
  const served = () => linesOf(stationDir).flatMap(([, repo]) => (repo === undefined ? [] : [repo]));
  const host = options.host ?? "github";
  if (!isRepositoryOf(host, repository)) return refuse(`“${repository}” is not a ${NAMES_OF_PROVIDERS[host]} ${host === "gitlab" ? "project written as <group>/<project>" : "repository written as <owner>/<name>"}`);
  const lend = async (): Promise<ReadOfServed | undefined> => {
    const given = await options.lendSignIn();
    return "refus" in given ? refuse(`this computer's kitchen could neither fetch nor push ${repository}: ${given.refus}`, given.detail) : undefined;
  };
  if (served().some((repo) => alike(repo, repository))) return (await lend()) ?? { depots: served() };

  const name = options.project?.nom ?? repository.split("/").at(-1) ?? repository;
  if (!canNameAKitchen(name)) return refuse(`“${name}” cannot name a folder in this computer's kitchen`);
  const taken = linesOf(stationDir).find(([other]) => other === name);
  if (taken !== undefined) return refuse(`this computer's kitchen already serves another project called ${name} (${taken[1] ?? "?"})`);
  const cannot = whyNoSandbox(options.probes());
  if (cannot !== undefined) return refuse(`this computer cannot cook ${repository}: ${cannot}`);

  const beside = join(stationDir, name);
  const copy = await options.openCopy({ repository, ...(host === "gitlab" ? { host } : {}), project: "depot", ...(options.project === undefined ? {} : { folder: options.project.dossier }), root: beside });
  if (copy.state !== "open") return refuse(`${repository} has no clone on this computer and none could be made: ${copy.reason}`, "detail" in copy ? copy.detail : undefined);
  const base = options.project?.base ?? (await options.readBase(copy.folder).catch(() => undefined)) ?? "main";
  if (!WORD.test(base)) return refuse(`the base branch “${base}” of ${repository} cannot be written in this computer's kitchen`);
  const defaultClone = join(beside, "depot");
  if (copy.folder !== defaultClone && /\s/.test(copy.folder)) return refuse(`the clone of ${repository} is in a folder whose name has a space, which this computer's kitchen cannot take: move the project's folder under a name without one, then try again`);

  const refused = await lend();
  if (refused !== undefined) return refused;

  const line = `${name} ${repository} ${base}${copy.folder === defaultClone ? "" : ` CLONE=${copy.folder}`}${options.project?.ticketsDepot === undefined ? "" : ` TICKETS=${options.project.ticketsDepot}`}`;
  try {
    mkdirSync(join(stationDir, "kitchen"), { recursive: true });
    let text = "";
    try { text = readFileSync(projectsFile(stationDir), "utf8"); } catch {}
    appendFileSync(projectsFile(stationDir), `${text === "" || text.endsWith("\n") ? "" : "\n"}${line}\n`);
  } catch (error) {
    return unwritable(error);
  }
  return { depots: served() };
}

export function servedHere(stationDir: string, repository: string): ServedHere | undefined {
  const served = projectsOfTheKitchen(stationDir).find(({ repo }) => alike(repo, repository));
  return served === undefined ? undefined : { projectsFile: projectsFile(stationDir), kitchenName: served.name, clone: served.clone, state: join(stationDir, "kitchen", served.name) };
}

export function stopServingHere(stationDir: string, repository: string): ReadOfServed {
  try {
    const lines = readFileSync(projectsFile(stationDir), "utf8").split("\n");
    writeWhole(projectsFile(stationDir), lines.filter((line) => line.trim().startsWith("#") || !alike(line.trim().split(/\s+/)[1], repository)).join("\n"));
  } catch (error) {
    return unwritable(error);
  }
  return { depots: projectsOfTheKitchen(stationDir).map(({ repo }) => repo) };
}
