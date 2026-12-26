import { ruleOf, type Origin, type Rule } from "../shared/index.ts";

export type Regle = Rule;
const PORTS_PAR_DEFAUT = [443, 80];
const domaines = (origine: Origin, ...hotes: string[]): Regle[] => hotes.map((hote) => ({ hote, sousDomaines: true, port: null, origine }));

export const REGLES_DE_BASE: Regle[] = [...domaines("anthropic", "anthropic.com", "claude.ai", "claude.com"), ...domaines("github", "github.com", "githubusercontent.com")];

export const STATION_RULES: Regle[] = [...REGLES_DE_BASE, ...domaines("github", "blob.core.windows.net")];

export function reglesDuProjet(hotes: string[], services: { ticketStore: string; codeHost: string } = { ticketStore: "github", codeHost: "github" }): Regle[] {
  return [...REGLES_DE_BASE, ...(services.ticketStore === "gitlab" || services.codeHost === "gitlab" ? domaines("gitlab", "gitlab.com") : []), ...hotes.map(ruleOf).filter((regle) => typeof regle !== "string")];
}

export function autorise(regles: Regle[], hote: string, port: number): boolean {
  const vise = hote.toLowerCase().replace(/\.$/, "");
  return regles.some(
    (regle) => (vise === regle.hote || (regle.sousDomaines && vise.endsWith(`.${regle.hote}`))) && (regle.port === null ? PORTS_PAR_DEFAUT.includes(port) : regle.port === port),
  );
}

export function variablesDeRelais(port: number): Record<string, string> {
  const porte = `http://127.0.0.1:${port}`;
  const directs = "localhost,127.0.0.1,::1";
  return { HTTPS_PROXY: porte, HTTP_PROXY: porte, https_proxy: porte, http_proxy: porte, NO_PROXY: directs, no_proxy: directs, NODE_USE_ENV_PROXY: "1" };
}

export function passerParLaPorte(port: number): void {
  Object.assign(process.env, variablesDeRelais(port));
  process.getBuiltinModule("node:http").setGlobalProxyFromEnv();
}
