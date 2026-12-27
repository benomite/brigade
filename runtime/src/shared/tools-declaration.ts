import { ruleOf } from "./host-rules.ts";

export const TOOLS_DECLARATION = ".brigade/tools.json";
export type Tool = { name: string; command: string; hosts: string[]; secret?: string; capability?: string; display?: true };

const ALLOWED = new Set(["name", "command", "hosts", "secret", "capability", "display"]);
const NAME = /^[a-z0-9][a-z0-9._-]{0,63}$/;
const SECRET_NAME = /^[A-Z][A-Z0-9_]{0,63}$/;
const CAPABILITY = /^[\p{L}\p{N}][\p{L}\p{N}_-]{0,59}$/u;
const text = (value: unknown): value is string => typeof value === "string";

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

export function readTools(source: string): { tools: Tool[]; problemes: string[] } {
  const tools: Tool[] = [], problems: string[] = [];
  let parsed: unknown;
  try { parsed = JSON.parse(source); } catch { return { tools, problemes: [`\`${TOOLS_DECLARATION}\` is not valid JSON`] }; }
  const list = (parsed as { tools?: unknown } | null)?.tools;
  if (!Array.isArray(list)) return { tools, problemes: [`\`${TOOLS_DECLARATION}\` must be an object with a \`tools\` list`] };
  const seen = new Set<string>();
  list.forEach((entry, rank) => {
    const tool = toolOf(entry, seen);
    if (typeof tool === "string") problems.push(`tool ${rank + 1} of \`${TOOLS_DECLARATION}\`: ${tool}`);
    else tools.push(tool);
  });
  return { tools, problemes: problems };
}

export const agentHosts = (tools: Tool[]): string[] => [...new Set(tools.filter((tool) => tool.secret === undefined).flatMap((tool) => tool.hosts))];
