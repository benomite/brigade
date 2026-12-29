import { proofMissing, readSettings, reviewsOfOldKeys, type KitchenSettings } from "./design/review-file.ts";
import { CLOSER_FILE, DEFAULT_REMOVED_LINES, readCloserSettings, type CloserOfProject } from "./closer-settings.ts";
import { GITHUB } from "./providers.ts";
import { engineRules, projectRules, ruleOf, type Rule } from "./host-rules.ts";
import { LEGACY_NETWORK_FILE, readLegacyHosts } from "./legacy-network-file.ts";
import { TOOLS_DECLARATION, readTools, type Tool } from "./tools-declaration.ts";

export const SETTINGS_FILE = ".brigade/kitchen.json";
export type ToolsOfProject = { tools: Tool[]; legacyHosts: string[]; problems: string[] };
export type ReadOfKitchenSettings = { settings: KitchenSettings | { unreadable: string }; tools: ToolsOfProject; closer: CloserOfProject; branche: string | null; fromOldKeys?: number } | { sans: string; detail?: string };
export type ReaderOfFiles = (repository: string, path: string, branch: string | null) => Promise<{ status: number; data: unknown }>;

async function readTheText(file: ReaderOfFiles, repository: string, branch: string | null, path: string): Promise<string | null> {
  const answer = await file(repository, path, branch);
  if (answer.status === 404) return null;
  const content = typeof answer.data === "object" && answer.data !== null ? (answer.data as Record<string, unknown>).content : undefined;
  if (answer.status !== 200 || typeof content !== "string") throw new Error(`GitHub refused the reading of ${path} (HTTP ${answer.status})`);
  return Buffer.from(content, "base64").toString("utf8");
}

export type ProjectOfSettings<P> = { nom: unknown; projet: P | undefined; depotDe: (project: P) => Promise<string>; brancheDe: (project: P) => string | null; fichier: ReaderOfFiles };

export async function readTheKitchenSettingsOfProject<P>({ nom: name, projet: project, depotDe: repositoryOf, brancheDe: branchOf, fichier: file }: ProjectOfSettings<P>): Promise<ReadOfKitchenSettings> {
  if (project === undefined) return { sans: `${String(name)} is no longer in the projects file` };
  try {
    const [repository, branch] = [await repositoryOf(project), branchOf(project)];
    const settings = await readTheText(file, repository, branch, SETTINGS_FILE);
    const declared = await readTheText(file, repository, branch, TOOLS_DECLARATION);
    const { tools, problemes: problems } = readTools(declared ?? '{"tools": []}');
    const legacy = readLegacyHosts((await readTheText(file, repository, branch, LEGACY_NETWORK_FILE)) ?? "");
    const closer = readCloserSettings(await readTheText(file, repository, branch, CLOSER_FILE));
    const read = readSettings(settings);
    const fromOldKeys = settings === null || "unreadable" in read ? 0 : reviewsOfOldKeys(JSON.parse(settings)).length;
    return { settings: read, tools: { tools, legacyHosts: legacy.hosts, problems: [...problems, ...legacy.problems] }, closer, branche: branch, fromOldKeys };
  } catch (error) {
    return { sans: "The kitchen's settings of the project not reached.", detail: error instanceof Error ? error.message : String(error) };
  }
}

export type ControlOfSetting = { kind: "choice"; options: string[]; current: string } | { kind: "list"; items: string[] };
export type ShownSettings = { header: string | null; errors: string[]; rows: { name: string; key: string; value: string; does: string; problems: string[]; control?: ControlOfSetting }[] };

const hostOf = (rule: Rule) => `${rule.sousDomaines ? "*." : ""}${rule.hote}${rule.port === null ? "" : `:${rule.port}`}`;
const line = (what: string, rules: Rule[], ...origins: string[]) => `${what}: ${rules.filter((rule) => origins.includes(rule.origine)).map(hostOf).join(", ") || "nothing"}`;

function whatLeaves(settings: KitchenSettings, tools: ToolsOfProject, endpointHosts: string[]): ShownSettings["rows"] {
  if (settings.engines === undefined) return [];
  const rules = [...projectRules([...tools.tools.flatMap((tool) => tool.hosts), ...tools.legacyHosts], settings.providers ?? GITHUB), ...engineRules(endpointHosts)];
  const modelEndpoint = endpointHosts.some((host) => typeof ruleOf(host) === "string") ? "model endpoint: the station itself" : line("model endpoint", rules, "engine");
  const lines = [line("code host", rules, "github", "gitlab"), line("Claude API", rules, "anthropic"), modelEndpoint, line("project hosts", rules, "project")];
  return [{ name: "what leaves the machine", key: "what leaves the machine", value: lines.join("\n"), does: "What the relay lets out for this project (docs/what-leaves-the-machine.md).", problems: [] }];
}

export function shownKitchenSettings(read: ReadOfKitchenSettings, endpointHosts: string[] = []): ShownSettings {
  if ("sans" in read) return { header: null, errors: [read.detail === undefined ? read.sans : `${read.sans} ${read.detail}`], rows: [] };
  const { settings, tools, closer } = read;
  const header = `Read from ${read.branche === null ? "the base branch" : `\`${read.branche}\``} of the repository, as the kitchen applies them.`;
  const row = (name: string, value: string, does: string, isDefault = false, control?: ControlOfSetting, problems: string[] = []) => ({ name, key: name, value: isDefault ? `default: ${value}` : value, does, problems, control });
  const none = tools.tools.length === 0 && tools.legacyHosts.length === 0;
  const describe = (tool: Tool) => `${tool.name}: ${tool.command} · hosts: ${tool.hosts.join(", ")}${tool.secret === undefined ? "" : ` · secret: ${tool.secret}`}${tool.capability === undefined ? "" : ` · capability: ${tool.capability}`}`;
  const toolsRow = row("tools", none ? "Anthropic and GitHub only" : [...tools.tools.map(describe), ...tools.legacyHosts.map((host) => `${LEGACY_NETWORK_FILE}: hosts: ${host}`)].join("\n"), "The outside tools the project declares (.brigade/tools.json, and the old .claude/brigade/reseau until it is deleted): the hosts each reaches besides Anthropic and GitHub, and the name of its secret, never a value.", none, undefined, tools.problems);
  const shownCloser = [
    row("closer.calibration", closer.calibration === null ? "no closing pass" : `${closer.calibration.model}, ${closer.calibration.effort}`, "The model and effort of the closing pass (.claude/brigade/projet.json); without them the kitchen opens none.", closer.calibration === null),
    row("closer.maxRemovedLines", String(closer.maxRemovedLines ?? DEFAULT_REMOVED_LINES), "The most lines a closing pass may remove (.claude/brigade/projet.json).", closer.maxRemovedLines === null),
  ];
  if ("unreadable" in settings) return { header, errors: [`${settings.unreadable}: nothing merges until it is fixed`], rows: [toolsRow, ...shownCloser] };
  const judges: Record<string, string> = { pass: "the pass", chef: "the chef" };
  const held = (key: "ticketStore" | "codeHost", what: string) => row(key, (settings.providers ?? GITHUB)[key], `The service that holds the project's ${what} (.brigade/kitchen.json); read-only: GitHub is the one Brigade serves today.`);
  const lines = settings.reviews.map((r) => [r.paths.join(", ") || "every file", r.proof ?? "none", judges[r.judge] ?? r.judge].join(" → "));
  return {
    header: read.fromOldKeys ? `${header} ${read.fromOldKeys} of the reviews come from the old keys of .brigade/kitchen.json.` : header,
    errors: settings.warning === undefined ? [] : [settings.warning],
    rows: [
      held("ticketStore", "tickets, labels and comments"),
      held("codeHost", "code, deliveries and CI results"),
      row("stations", JSON.stringify(settings.stations) ?? "any station", "The stations that may cook the project (.brigade/kitchen.json): a station whose name is listed or that carries every listed trait; any other refuses it.", settings.stations === undefined),
      ...(lines.length ? lines : ["none"]).map((v, i) => row(`review ${i + 1}`, v, "A review: the files it covers, the proof it asks for, who judges.", !settings.reviews.length, undefined, proofMissing(settings.reviews[i], tools.tools))),
      row("engines", Array.isArray(settings.engines) ? settings.engines.join(", ") : (settings.engines?.problem ?? "any engine"), "The engines allowed to read the project's code (.brigade/kitchen.json); no agent of the project starts on another one, the station's fallback engine included.", settings.engines === undefined),
      toolsRow,
      ...whatLeaves(settings, tools, endpointHosts),
      ...shownCloser,
    ],
  };
}
