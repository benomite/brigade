// The settings the kitchen applies to a project, shown read-only in its Settings: `.brigade/kitchen.json` (read by the
// kitchen's own `readSettings`) and the network allowlist `.claude/brigade/reseau` (`lireDeclaration`), both read on GitHub
// from the project's base branch — what the kitchen reads, not the working copy. A missing file is the defaults.
import { readSettings, type KitchenSettings } from "../../../../runtime/src/shared/design/review-file.ts";
import { DECLARATION_RESEAU, lireDeclaration } from "../../../../runtime/src/reseau.ts";
import { refusalOf } from "../../board/client.ts";
import type { ClientOfThePriority } from "../../priority.ts";
import { NOT_REACHED } from "../lexicon.js";

export const SETTINGS_FILE = ".brigade/kitchen.json";
// The network: the hosts the repository opens, and the lines of its file that open nothing.
export type NetworkOfProject = { hosts: string[]; problems: string[] };
export type ReadOfKitchenSettings = { settings: KitchenSettings | { unreadable: string }; network: NetworkOfProject; branche: string | null } | { sans: string; detail?: string };

async function readTheText(client: ClientOfThePriority, repository: string, branch: string | null, path: string): Promise<string | null> {
  const readOne = await client.lire(`/repos/${repository}/contents/${path}${branch === null ? "" : `?ref=${encodeURIComponent(branch)}`}`);
  if (readOne.status === 404) return null;
  if (readOne.status !== 200) throw refusalOf(`the reading of ${path}`, readOne);
  const content = typeof readOne.data === "object" && readOne.data !== null && !Array.isArray(readOne.data) ? (readOne.data as Record<string, unknown>).content : undefined;
  if (typeof content !== "string") throw new Error(`GitHub gave ${path} without its content`);
  return Buffer.from(content, "base64").toString("utf8");
}

export async function readTheKitchenSettings(client: ClientOfThePriority, repository: string, branch: string | null): Promise<ReadOfKitchenSettings> {
  const file = await readTheText(client, repository, branch, SETTINGS_FILE);
  const network = await readTheText(client, repository, branch, DECLARATION_RESEAU);
  const { hotes: hosts, problemes: problems } = lireDeclaration(network ?? "");
  return { settings: readSettings(file), network: { hosts, problems }, branche: branch };
}

// The project the screen names, as the main process knows it (the same as the know-how's).
export type ProjectOfSettings<P> = { nom: unknown; projet: P | undefined; depotDe: (project: P) => Promise<string>; brancheDe: (project: P) => string | null; client: ClientOfThePriority };

// The screen's reading: never throws, a failure says so in one line.
export async function readTheKitchenSettingsOfProject<P>({ nom: name, projet: project, depotDe: repositoryOf, brancheDe: branchOf, client }: ProjectOfSettings<P>): Promise<ReadOfKitchenSettings> {
  if (project === undefined) return { sans: `${String(name)} is no longer in the projects file` };
  try {
    return await readTheKitchenSettings(client, await repositoryOf(project), branchOf(project));
  } catch (error) {
    return { sans: NOT_REACHED("the kitchen's settings of the project"), detail: error instanceof Error ? error.message : String(error) };
  }
}
