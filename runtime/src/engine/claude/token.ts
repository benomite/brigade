import { readFileSync } from "node:fs";
import { format } from "node:util";
import { maskCredentials, holdToken } from "../../relay/index.ts";

export const FICHIER_DU_JETON = "BRIGADE_CLAUDE_TOKEN_FILE";
export const VARIABLE_DU_JETON = "CLAUDE_CODE_OAUTH_TOKEN";
export const fichierDeCreation = (jeton: string) => `${jeton}.cree`;

function lire(fichier: string): string | null {
  try {
    const jeton = readFileSync(fichier, "utf8").trim() || null;
    if (jeton !== null) holdToken(jeton);
    return jeton;
  } catch {
    return null;
  }
}

export function environnementClaude(base: NodeJS.ProcessEnv, env: Record<string, string | undefined>): NodeJS.ProcessEnv {
  const { [VARIABLE_DU_JETON]: ecarte, ...sans } = base;
  holdToken(ecarte);
  holdToken(env[VARIABLE_DU_JETON]);
  const fichier = env[FICHIER_DU_JETON];
  const jeton = fichier ? lire(fichier) : null;
  return jeton === null ? sans : { ...sans, [VARIABLE_DU_JETON]: jeton };
}

export function masquerLaConsole(sortie: Pick<Console, "log" | "info" | "warn" | "error"> = console): void {
  for (const methode of ["log", "info", "warn", "error"] as const) {
    const ecrire = sortie[methode].bind(sortie);
    sortie[methode] = (...valeurs: unknown[]) => ecrire("%s", maskCredentials(format(...valeurs)).texte);
  }
}
