import { existsSync, readFileSync } from "node:fs";
import { writeWhole, LEGACY_NETWORK_FILE, projectNetwork, TOOLS_DECLARATION, GITHUB, type Providers } from "../shared/index.ts";
import { AUTRES_HOTES, compterLesRefus, garderLaListe } from "./porte.ts";
import { BASE_RULES, projectRules, type HostRule } from "../bac-a-sable/index.ts";

const RELECTURE_MS = 5000;
const RELECTURE_AVANT_REFUS_MS = 1000;

const dire = (erreur: unknown) => (erreur instanceof Error ? erreur.message : String(erreur));

export const KITCHEN_ALLOWLIST = "network.json";

export function allowlistPublisher(path: string, base: string, git: (args: string[]) => Promise<string>, log: (line: string) => void, services: () => Providers | undefined = () => undefined): () => Promise<void> {
  let unreadable: string | null = null;
  return async () => {
    try {
      await git(["fetch", "--quiet", "origin", base]).catch(() => "");
      const read = async (file: string) => ((await git(["ls-tree", `origin/${base}`, "--", file])).trim() === "" ? null : git(["show", `origin/${base}:${file}`]));
      const { hosts: hotes, problems: problemes } = projectNetwork(await read(TOOLS_DECLARATION), await read(LEGACY_NETWORK_FILE));
      const { ticketStore, codeHost } = services() ?? GITHUB;
      const declared = `${JSON.stringify({ base, hosts: hotes, problems: problemes, services: { ticketStore, codeHost } })}\n`;
      unreadable = null;
      if (existsSync(path) && readFileSync(path, "utf8") === declared) return;
      writeWhole(path, declared, 0o644);
      log(`network allowlist published — ${hotes.length} declared host${hotes.length === 1 ? "" : "s"}${problemes.length > 0 ? `, ${problemes.length} line${problemes.length === 1 ? "" : "s"} ignored` : ""}`);
    } catch (error) {
      if (dire(error) !== unreadable) log(`network declaration unreadable on ${base}, the last allowlist holds — ${dire(error)}`);
      unreadable = dire(error);
    }
  };
}

export function publishedList(options: { avertir?: (message: string) => void; published?: string } = {}): (fraiches?: boolean) => HostRule[] {
  return garderLaListe(
    (): HostRule[] => {
      if (options.published !== undefined && existsSync(options.published)) {
        const { hosts, services } = JSON.parse(readFileSync(options.published, "utf8")) as { hosts?: unknown; services?: { ticketStore: string; codeHost: string } };
        if (!Array.isArray(hosts) || !hosts.every((hote) => typeof hote === "string")) throw new Error(`${options.published}: no list of hosts`);
        return projectRules(hosts, { ...GITHUB, ...services });
      }
      return BASE_RULES;
    },
    { delaiMs: RELECTURE_MS, plancherFraisMs: RELECTURE_AVANT_REFUS_MS, avertir: options.avertir },
  );
}

export function doorRefusals(options: { dire?: (ligne: string) => void } = {}): (hote: string, port: number) => void {
  const ecrire = options.dire ?? ((ligne: string) => console.error(ligne));
  return compterLesRefus((refus) => {
    ecrire(`brigade : outgoing connection refused — ${refus.host === AUTRES_HOTES ? "other hosts still, no longer named" : `${refus.host}:${refus.port}`}${refus.count > 1 ? ` (${refus.count} attempts)` : ""}`);
  });
}
