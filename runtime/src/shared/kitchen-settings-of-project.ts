// The settings the kitchen applies to a project, shown read-only in its Settings: `.brigade/kitchen.json` (read by the
// kitchen's own `readSettings`) and the project's tools `.brigade/tools.json` (`readTools`), both read on GitHub
// from the project's base branch — what the kitchen reads, not the working copy. A missing file is the defaults.
import { proofTool, readSettings, reviewsOfOldKeys, type KitchenSettings } from "./design/review-file.ts";
import { CLOSER_FILE, DEFAULT_REMOVED_LINES, readCloserSettings, type CloserOfProject } from "./closer-settings.ts";
import { GITHUB } from "./providers.ts";
import { LEGACY_NETWORK_FILE, readLegacyHosts } from "./legacy-network-file.ts";
import { TOOLS_DECLARATION, readTools, type Tool } from "./tools-declaration.ts";

export const SETTINGS_FILE = ".brigade/kitchen.json";
export { CLOSER_FILE, DEFAULT_REMOVED_LINES, readCloserSettings, type CloserOfProject };
// The tools: the ones the project declares, the hosts of the old network file still on its base branch (migration), and the entries of both files the reader refuses.
export type ToolsOfProject = { tools: Tool[]; legacyHosts: string[]; problems: string[] };
export type ReadOfKitchenSettings = { settings: KitchenSettings | { unreadable: string }; tools: ToolsOfProject; closer: CloserOfProject; branche: string | null; fromOldKeys?: number } | { sans: string; detail?: string };
// What the app's GitHub client answers to a read.
// How a file of the repository is read, on a branch (null: the default one): what the code host gives, so nothing here names its paths.
export type ReaderOfFiles = (repository: string, path: string, branch: string | null) => Promise<{ status: number; data: unknown }>;

async function readTheText(file: ReaderOfFiles, repository: string, branch: string | null, path: string): Promise<string | null> {
  const answer = await file(repository, path, branch);
  if (answer.status === 404) return null;
  const content = typeof answer.data === "object" && answer.data !== null ? (answer.data as Record<string, unknown>).content : undefined;
  if (answer.status !== 200 || typeof content !== "string") throw new Error(`GitHub refused the reading of ${path} (HTTP ${answer.status})`);
  return Buffer.from(content, "base64").toString("utf8");
}

// The project the screen names, as the main process knows it (the same as the know-how's).
export type ProjectOfSettings<P> = { nom: unknown; projet: P | undefined; depotDe: (project: P) => Promise<string>; brancheDe: (project: P) => string | null; fichier: ReaderOfFiles };

// The screen's reading: never throws, a failure says so in one line.
export async function readTheKitchenSettingsOfProject<P>({ nom: name, projet: project, depotDe: repositoryOf, brancheDe: branchOf, fichier: file }: ProjectOfSettings<P>): Promise<ReadOfKitchenSettings> {
  if (project === undefined) return { sans: `${String(name)} is no longer in the projects file` };
  try {
    const [repository, branch] = [await repositoryOf(project), branchOf(project)];
    const settings = await readTheText(file, repository, branch, SETTINGS_FILE);
    const declared = await readTheText(file, repository, branch, TOOLS_DECLARATION);
    const { tools, problemes: problems } = declared === null ? { tools: [], problemes: [] } : readTools(declared);
    const legacy = readLegacyHosts((await readTheText(file, repository, branch, LEGACY_NETWORK_FILE)) ?? "");
    const closer = readCloserSettings(await readTheText(file, repository, branch, CLOSER_FILE));
    const read = readSettings(settings);
    // How many of the last reviews the old keys translate to (a file that parsed, since `read` is not unreadable).
    const fromOldKeys = settings === null || "unreadable" in read ? 0 : reviewsOfOldKeys(JSON.parse(settings)).length;
    return { settings: read, tools: { tools, legacyHosts: legacy.hosts, problems: [...problems, ...legacy.problems] }, closer, branche: branch, fromOldKeys };
  } catch (error) {
    return { sans: "The kitchen's settings of the project not reached.", detail: error instanceof Error ? error.message : String(error) };
  }
}

// What the screen shows of a reading: a line on where it comes from, the lines that are errors, then one row per setting
// (`value` says `default: …` when the project leaves it so; `problems` are the lines of the row that open nothing).
// `control`: what changes the row — a choice among `options`, or a list of lines — with the value now in force.
export type ControlOfSetting = { kind: "choice"; options: string[]; current: string } | { kind: "list"; items: string[] };
export type ShownSettings = { header: string | null; errors: string[]; rows: { name: string; key: string; value: string; does: string; problems: string[]; control?: ControlOfSetting }[] };

export function shownKitchenSettings(read: ReadOfKitchenSettings): ShownSettings {
  if ("sans" in read) return { header: null, errors: [read.detail === undefined ? read.sans : `${read.sans} ${read.detail}`], rows: [] };
  const { settings, tools, closer } = read;
  const header = `Read from ${read.branche === null ? "the base branch" : `\`${read.branche}\``} of the repository, as the kitchen applies them.`;
  const row = (name: string, value: string, isDefault: boolean, does: string, control: ControlOfSetting | undefined, problems: string[] = []) => ({ name, key: name, value: isDefault ? `default: ${value}` : value, does, problems, control });
  const none = tools.tools.length === 0 && tools.legacyHosts.length === 0;
  const describe = (tool: Tool) => `${tool.name}: ${tool.command} · hosts: ${tool.hosts.join(", ")}${tool.secret === undefined ? "" : ` · secret: ${tool.secret}`}${tool.capability === undefined ? "" : ` · capability: ${tool.capability}`}`;
  // Read-only: the declaration is changed by a pull request on .brigade/tools.json, not from Settings.
  const toolsRow = row("tools", none ? "Anthropic and GitHub only" : [...tools.tools.map(describe), ...tools.legacyHosts.map((host) => `${LEGACY_NETWORK_FILE}: hosts: ${host}`)].join("\n"), none, "The outside tools the project declares (.brigade/tools.json, and the old .claude/brigade/reseau until it is deleted): the hosts each reaches besides Anthropic and GitHub, and the name of its secret, never a value.", undefined, tools.problems);
  // Read-only: they live in `.claude/brigade/projet.json`, which a change from Settings does not write.
  const shownCloser = [
    row("closer.calibration", closer.calibration === null ? "no closing pass" : `${closer.calibration.model}, ${closer.calibration.effort}`, closer.calibration === null, "The model and effort of the closing pass (.claude/brigade/projet.json); without them the kitchen opens none.", undefined),
    row("closer.maxRemovedLines", String(closer.maxRemovedLines ?? DEFAULT_REMOVED_LINES), closer.maxRemovedLines === null, "The most lines a closing pass may remove (.claude/brigade/projet.json).", undefined),
  ];
  if ("unreadable" in settings) return { header, errors: [`${settings.unreadable}: nothing merges until it is fixed`], rows: [toolsRow, ...shownCloser] };
  // Read-only: one row per review (files → proof → judge); a change from Settings would write `reviews`, which no screen does yet.
  const judges: Record<string, string> = { pass: "the pass", chef: "the chef" };
  const lacking = settings.reviews.map((r) => (r.proof !== null && !tools.tools.some((t) => t.name === proofTool(r.proof as string)) ? [`The tool “${proofTool(r.proof as string)}” is not declared: add it to .brigade/tools.json, or a ticket that changes these files waits.`] : []));
  const lines = settings.reviews.map((r) => [r.paths.join(", ") || "every file", r.proof ?? "none", judges[r.judge] ?? r.judge].join(" → "));
  return {
    header: read.fromOldKeys ? `${header} ${read.fromOldKeys} of the reviews come from the old keys of .brigade/kitchen.json.` : header,
    errors: settings.warning === undefined ? [] : [settings.warning],
    rows: [
      row("ticketStore", (settings.providers ?? GITHUB).ticketStore, false, "The service that holds the project's tickets, labels and comments (.brigade/kitchen.json); read-only: GitHub is the one Brigade serves today.", undefined),
      row("codeHost", (settings.providers ?? GITHUB).codeHost, false, "The service that holds the project's code, deliveries and CI results (.brigade/kitchen.json); read-only: GitHub is the one Brigade serves today.", undefined),
      ...(lines.length ? lines : ["none"]).map((v, i) => row(`review ${i + 1}`, v, !settings.reviews.length, "A review: the files it covers, the proof it asks for, who judges.", undefined, lacking[i])),
      toolsRow,
      ...shownCloser,
    ],
  };
}
