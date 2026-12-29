import { existsSync, readFileSync } from "node:fs";
import { writeWhole, LEGACY_NETWORK_FILE, projectNetwork, TOOLS_DECLARATION, GITHUB, ruleOf, type Providers } from "../shared/index.ts";
import { OTHER_HOSTS, countRefusals, keepList } from "./door.ts";
import { BASE_RULES, projectRules, type HostRule } from "../sandbox/index.ts";

const REREAD_MS = 5000;
const REREAD_BEFORE_REFUSAL_MS = 1000;

const tell = (error: unknown) => (error instanceof Error ? error.message : String(error));

export const KITCHEN_ALLOWLIST = "network.json";

export function allowlistPublisher(path: string, base: string, git: (args: string[]) => Promise<string>, log: (line: string) => void, services: () => Providers | undefined = () => undefined, engineHosts: () => string[] = () => []): () => Promise<void> {
  let unreadable: string | null = null;
  return async () => {
    try {
      await git(["fetch", "--quiet", "origin", base]).catch(() => "");
      const read = async (file: string) => ((await git(["ls-tree", `origin/${base}`, "--", file])).trim() === "" ? null : git(["show", `origin/${base}:${file}`]));
      const { hosts: hosts, problems: problems } = projectNetwork(await read(TOOLS_DECLARATION), await read(LEGACY_NETWORK_FILE));
      const { ticketStore, codeHost } = services() ?? GITHUB;
      const declared = `${JSON.stringify({ base, hosts: hosts, problems: problems, services: { ticketStore, codeHost }, engineHosts: engineHosts() })}\n`;
      unreadable = null;
      if (existsSync(path) && readFileSync(path, "utf8") === declared) return;
      writeWhole(path, declared, 0o644);
      log(`network allowlist published — ${hosts.length} declared host${hosts.length === 1 ? "" : "s"}${problems.length > 0 ? `, ${problems.length} line${problems.length === 1 ? "" : "s"} ignored` : ""}`);
    } catch (error) {
      if (tell(error) !== unreadable) log(`network declaration unreadable on ${base}, the last allowlist holds — ${tell(error)}`);
      unreadable = tell(error);
    }
  };
}

export function publishedList(options: { avertir?: (message: string) => void; published?: string } = {}): (fraiches?: boolean) => HostRule[] {
  return keepList(
    (): HostRule[] => {
      if (options.published !== undefined && existsSync(options.published)) {
        const { hosts, services, engineHosts = [] } = JSON.parse(readFileSync(options.published, "utf8")) as { hosts?: unknown; services?: { ticketStore: string; codeHost: string }; engineHosts?: unknown };
        if (!Array.isArray(hosts) || !hosts.every((host) => typeof host === "string")) throw new Error(`${options.published}: no list of hosts`);
        if (!Array.isArray(engineHosts) || !engineHosts.every((host) => typeof host === "string")) throw new Error(`${options.published}: no list of engine hosts`);
        return [...projectRules(hosts, { ...GITHUB, ...services }), ...engineHosts.map(ruleOf).flatMap((rule) => (typeof rule === "string" ? [] : [{ ...rule, origine: "engine" }]))];
      }
      return BASE_RULES;
    },
    { delaiMs: REREAD_MS, plancherFraisMs: REREAD_BEFORE_REFUSAL_MS, avertir: options.avertir },
  );
}

export function doorRefusals(options: { dire?: (line: string) => void } = {}): (host: string, port: number) => void {
  const write = options.dire ?? ((line: string) => console.error(line));
  return countRefusals((refusal) => {
    write(`brigade : outgoing connection refused — ${refusal.host === OTHER_HOSTS ? "other hosts still, no longer named" : `${refusal.host}:${refusal.port}`}${refusal.count > 1 ? ` (${refusal.count} attempts)` : ""}`);
  });
}
