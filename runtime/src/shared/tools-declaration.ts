// Les outils extérieurs d'un projet (`.brigade/tools.json`) : partagés entre le runtime et l'app. Un outil qui tient un secret est lancé par la cuisine, jamais par l'agent : le fichier ne dit que le NOM du secret.
import { ruleOf } from "./host-rules.ts";

export const TOOLS_DECLARATION = ".brigade/tools.json";
export type Tool = { name: string; command: string; hosts: string[]; secret?: string; capability?: string; display?: true };

const ALLOWED = new Set(["name", "command", "hosts", "secret", "capability", "display"]);
const NAME = /^[a-z0-9][a-z0-9._-]{0,63}$/;
// Un nom de secret s'écrit comme une variable d'environnement : une valeur (jeton, clé, mot de passe) ne passe pas cette forme.
const SECRET_NAME = /^[A-Z][A-Z0-9_]{0,63}$/;
const CAPABILITY = /^[\p{L}\p{N}][\p{L}\p{N}_-]{0,59}$/u;
const text = (value: unknown): value is string => typeof value === "string";

// Ce qui ressemble à une valeur de secret : un préfixe de jeton connu, ou une longue chaîne aléatoire (lettres et chiffres mêlés).
const KNOWN_SECRET = /^(?:gh[pousr]_[A-Za-z0-9]{8,}|github_pat_[A-Za-z0-9_]{8,}|sk-[A-Za-z0-9_-]{16,}|xox[abprs]-[A-Za-z0-9-]{8,}|(?:AKIA|ASIA)[0-9A-Z]{16})$/;
const RANDOM = /^(?=.*[A-Za-z])(?=.*\d)[A-Za-z0-9+_-]{32,}$/;
const looksLikeSecret = (value: string) => value.split(/[\s/:=,;"'@]+/).some((part) => KNOWN_SECRET.test(part) || RANDOM.test(part));

function toolOf(entry: unknown, seen: Set<string>): Tool | string {
  if (typeof entry !== "object" || entry === null || Array.isArray(entry)) return "not an object";
  const fields = entry as Record<string, unknown>;
  const extra = Object.keys(fields).filter((key) => !ALLOWED.has(key));
  if (extra.length > 0) return `field not allowed: ${extra.map((key) => `\`${key}\``).join(", ")} (allowed: ${[...ALLOWED].join(", ")}; a secret is declared by its name only, never its value)`;
  for (const [key, value] of Object.entries(fields)) {
    for (const part of Array.isArray(value) ? value : [value]) {
      if (text(part) && looksLikeSecret(part)) return `\`${key}\` looks like a secret value: a secret is declared by its name only, never its value`;
    }
  }
  const { name, command, hosts, secret, capability, display } = fields;
  if (!text(name) || !NAME.test(name)) return "`name` is missing or not a name (lower case letters, digits, `.`, `_`, `-`)";
  if (seen.has(name)) return `\`name\` “${name}” is already used by another tool`;
  if (!text(command) || command.trim() === "") return "`command` is missing";
  if (command.startsWith("/") || /(^|[\\/])\.\.([\\/]|$)/.test(command)) return "`command` must stay inside the repository (relative, no `..`)";
  if (hosts !== undefined && !Array.isArray(hosts)) return "`hosts` must be a list of the hosts the tool reaches (leave it out for a tool that reaches none)";
  for (const host of hosts ?? []) {
    const rule = text(host) ? ruleOf(host.trim().toLowerCase()) : "not a text";
    if (typeof rule === "string") return `host “${String(host).slice(0, 80)}”: ${rule}`;
  }
  if (secret !== undefined && (!text(secret) || !SECRET_NAME.test(secret))) return "`secret` must be the NAME of the secret (like `GODOT_TOKEN`), never its value";
  if (capability !== undefined && (!text(capability) || !CAPABILITY.test(capability))) return "`capability` is not a capability name";
  if (display !== undefined && typeof display !== "boolean") return "`display` must be true or false (true: the tool draws, so it is given a screen)";
  seen.add(name);
  return {
    name, command: command.trim(), hosts: ((hosts ?? []) as string[]).map((host) => host.trim().toLowerCase()),
    ...(secret === undefined ? {} : { secret: secret as string }), ...(capability === undefined ? {} : { capability: capability as string }), ...(display === true ? { display: true as const } : {}),
  };
}

// Lit la déclaration. `tools` : les outils valides ; `problemes` : un par entrée refusée, sans gêner les autres.
export function readTools(texte: string): { tools: Tool[]; problemes: string[] } {
  const tools: Tool[] = [], problemes: string[] = [];
  let parsed: unknown;
  try { parsed = JSON.parse(texte); } catch { return { tools, problemes: [`\`${TOOLS_DECLARATION}\` is not valid JSON`] }; }
  const list = (parsed as { tools?: unknown } | null)?.tools;
  if (!Array.isArray(list)) return { tools, problemes: [`\`${TOOLS_DECLARATION}\` must be an object with a \`tools\` list`] };
  const seen = new Set<string>();
  list.forEach((entry, rang) => {
    const tool = toolOf(entry, seen);
    if (typeof tool === "string") problemes.push(`tool ${rang + 1} of \`${TOOLS_DECLARATION}\`: ${tool}`);
    else tools.push(tool);
  });
  return { tools, problemes };
}

// Les hôtes que l'AGENT joint : ceux des outils sans secret. Ceux d'un outil qui tient un secret ne sont joints que par la cuisine, quand elle le lance.
export const agentHosts = (tools: Tool[]): string[] => [...new Set(tools.filter((tool) => tool.secret === undefined).flatMap((tool) => tool.hosts))];

// What a project's cooks may reach besides Anthropic and GitHub: the hosts of its tools without a secret. A missing file is `null`.
export function projectNetwork(toolsText: string | null): { hosts: string[]; problems: string[] } {
  const { tools, problemes } = toolsText === null ? { tools: [], problemes: [] } : readTools(toolsText);
  return { hosts: agentHosts(tools), problems: problemes };
}
