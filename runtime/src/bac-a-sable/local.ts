import { isAbsolute, posix } from "node:path";
import { REGLES_DE_BASE, type Regle } from "./reseau.ts";
import { argumentsDuBacASable, BacASableInvalide, configurer, type ConfigDeBacASable, type Cook } from "./configuration.ts";
import { lireDeclarationBacASable } from "./declaration.ts";
import { detecter, type Sondes } from "./detection.ts";
import type { ServiceLocal } from "./services-locaux.ts";

export const VARIABLE_DES_CACHES = "BRIGADE_SANDBOX_CACHES";

export const PLATEFORME_LOCALE = "darwin";

export type Verification = { ok: true; version: string } | { ok: false; raison: string };

export type BacASableLocal = { version: string; home: string; caches: string[]; hotes: () => Regle[]; services?: () => ServiceLocal[] } & Partial<Declaree>;

export type Declaree = { declaration: () => string | null; etat: string; avertir: (message: string) => void };

export type Lieux = { home: string | undefined; worktrees: string; caches: string[] };

export function lireCaches(env: Record<string, string | undefined>): string[] {
  return (env[VARIABLE_DES_CACHES] ?? "").split(":").filter(Boolean);
}

export function verifier(sondes: Sondes, lieux: Lieux, hotes: Regle[] = REGLES_DE_BASE): Verification {
  const detection = detecter(sondes);
  if (!detection.disponible) return { ok: false, raison: detection.raison };
  const { home, worktrees, caches } = lieux;
  if (home === undefined || !isAbsolute(home)) return { ok: false, raison: "HOME n'est pas un chemin absolu : le bac à sable ne sait pas quel compte protéger" };
  const relatif = caches.find((cache) => !isAbsolute(cache));
  if (relatif !== undefined) return { ok: false, raison: `${VARIABLE_DES_CACHES} nomme « ${relatif} » : un cache du projet se donne en chemin absolu` };
  const essai = posix.join(worktrees, "essai");
  try {
    configurer({ worktree: essai, caches, hotes, home, lit: [`${essai}.ticket.md`] });
  } catch (erreur) {
    if (!(erreur instanceof BacASableInvalide)) throw erreur;
    return { ok: false, raison: `la configuration du bac à sable ne tient pas sur ce Mac — ${erreur.message}` };
  }
  try {
    configurer({ worktree: sondes.temporaire(), caches, hotes, home });
  } catch (erreur) {
    return { ok: false, raison: `la configuration du bac à sable ne tient pas sur ce Mac pour les jugements du manager — ${erreur instanceof Error ? erreur.message : String(erreur)}` };
  }
  const sortie = sondes.echappement?.((worktree) => configurer({ worktree, caches, hotes, home }));
  if (sortie !== undefined && sortie.verdict !== "tenu") return { ok: false, raison: sortie.raison };
  return { ok: true, version: detection.version };
}

export function poserLeBacASable(args: readonly string[], config: ConfigDeBacASable): string[] {
  const mode = args.indexOf("--permission-mode");
  if (mode !== -1 && mode + 1 < args.length) return [...args.slice(0, mode), ...argumentsDuBacASable(config), ...args.slice(mode + 2)];
  const sources = args.indexOf("--setting-sources");
  if (sources === -1) throw new Error("arguments de `claude` sans `--permission-mode` ni `--setting-sources` : le bac à sable ne s'y pose pas");
  return [...args.slice(0, sources), ...argumentsDuBacASable(config), ...args.slice(sources)];
}

export function dansLeBacASableLocal(bac: BacASableLocal | null | undefined, args: string[], ou: string, lit: string[] = [], brigade = false, ecrit = true): string[] {
  if (!bac) return args;
  const cook: Cook = { worktree: ou, caches: bac.caches, hotes: bac.hotes(), home: bac.home, lit, brigade, services: bac.services?.(), ...(bac.etat === undefined ? {} : { etat: bac.etat }), ...(ecrit ? {} : { lecture: true }) };
  if (bac.declaration !== undefined) {
    try {
      const declaration = lireDeclarationBacASable(bac.declaration());
      if (declaration !== null) return poserLeBacASable(args, configurer({ ...cook, declaration }));
    } catch (erreur) {
      bac.avertir?.(`brigade : la déclaration de bac à sable du projet ne s'applique pas, ce lancement part sans elle — ${erreur instanceof Error ? erreur.message : String(erreur)}`);
    }
  }
  return poserLeBacASable(args, configurer(cook));
}
