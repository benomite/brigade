// Sur un poste où `claude` n'a jamais tourné, son premier lancement montre ses écrans d'accueil (le choix du thème…) à la
// place du second. Avant de lancer le second, on écrit donc les deux réglages qui les passent — seulement ceux qui manquent :
// ce que le chef a déjà réglé n'est jamais réécrit, et un fichier illisible n'est pas touché.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";

export const DEFAULTS_OF_FIRST_RUN = { hasCompletedOnboarding: true, theme: "dark" } as const;

// Le fichier d'état global de `claude` : `$CLAUDE_CONFIG_DIR/.claude.json`, sinon `~/.claude.json`.
export const fileOfClaude = (env: Record<string, string | undefined>, home: string): string =>
  env.CLAUDE_CONFIG_DIR ? join(env.CLAUDE_CONFIG_DIR, ".claude.json") : join(home, ".claude.json");

export function passFirstRun(env: Record<string, string | undefined>, home: string): void {
  const file = fileOfClaude(env, home);
  try {
    let current: Record<string, unknown> = {};
    if (existsSync(file)) {
      const parsed: unknown = JSON.parse(readFileSync(file, "utf8"));
      if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) return;
      current = parsed as Record<string, unknown>;
    }
    const missing = Object.entries(DEFAULTS_OF_FIRST_RUN).filter(([key]) => !(key in current));
    if (missing.length === 0) return;
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, `${JSON.stringify({ ...current, ...Object.fromEntries(missing) }, null, 2)}\n`);
  } catch {
    // Sans ce fichier, `claude` montre ses écrans d'accueil : le second part quand même.
  }
}
