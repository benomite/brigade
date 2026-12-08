// Le bac à sable natif de Claude Code est-il là, sur cette machine ? C'est la
// condition pour qu'un cook ordinaire tourne sur le Mac du chef : sans lui, le
// cook lirait tout ce que lit le compte — la clé ssh vers la box, les accès de
// prod, les identifiants du chef. Le bac à sable des cooks du Mac est celui de
// macOS (Seatbelt, piloté par `sandbox-exec`) : sur une autre plateforme, il
// est indisponible, même si `claude` sait en monter un — la box a sa cloison
// à elle (`cloison.ts`).
//
// Trois choses à réunir : macOS, l'outil de Seatbelt, et un `claude` assez
// récent pour lire la configuration que `configuration.ts` écrit. Ce dernier
// point n'est pas un confort : lancé avec `-p`, `claude` ignore sans rien dire
// des réglages qu'il ne sait pas valider — et le cook partirait sans bac à
// sable.
import { existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { execFile, execFileSync } from "../sans-invite.ts";
import type { ConfigDeBacASable } from "./configuration.ts";
import type { SandboxDetectionModule } from "../shared/sandbox-probes.ts";
import { probeEscapeAsync, type Echappement } from "./echappement.ts";

export type Detection = { disponible: true; version: string } | { disponible: false; raison: string };

// Ce que la détection regarde de la machine : de quoi la simuler dans un test.
export type Sondes = {
  plateforme: NodeJS.Platform;
  existe(chemin: string): boolean;
  // La sortie de `claude --version`, null s'il n'a pas répondu.
  versionDeClaude(): string | null;
  // Le répertoire temporaire de la machine, où partent les jugements du
  // manager. Sans valeur par défaut : un test d'un Mac simulé le donne en chemin POSIX, le `tmpdir()` de l'hôte étant un
  // chemin de lecteur sous Windows (#5273).
  temporaire(): string;
  // Si un programme du bac à sable peut en lancer un autre hors de lui (`echappement.ts`). Absente : on ne sonde pas.
  echappement?(fabriquer: (worktree: string) => ConfigDeBacASable): Echappement;
};

// L'outil par lequel le bac à sable de Claude Code monte Seatbelt.
export const SEATBELT = "/usr/bin/sandbox-exec";

// La version de `claude` la plus ancienne qui lit toute la configuration du
// bac à sable : `network.strictAllowlist` (v2.1.219), sans quoi un cook
// joindrait les hôtes hors de la liste, et le bac à sable bâti des seuls
// réglages de `--settings` quand `--setting-sources` coupe les autres sources
// (v2.1.246) — c'est ainsi qu'un cook est lancé (`claude.ts`).
export const VERSION_MINIMALE = "2.1.246";

const VERSION = /(\d+)\.(\d+)\.(\d+)/;

// Vrai si `version` est au moins `minimale` — deux « majeur.mineur.correctif ».
export function auMoins(version: string, minimale: string): boolean {
  const [a, b] = [version, minimale].map((texte) => (VERSION.exec(texte) ?? []).slice(1).map(Number));
  if (a?.length !== 3 || b?.length !== 3) return false;
  for (let rang = 0; rang < 3; rang++) if (a[rang] !== b[rang]) return (a[rang] ?? 0) > (b[rang] ?? 0);
  return true;
}

export function detecter(sondes: Sondes): Detection {
  if (sondes.plateforme !== "darwin") return { disponible: false, raison: `le bac à sable des cooks est celui de macOS, et cette machine tourne sous ${sondes.plateforme}` };
  if (!sondes.existe(SEATBELT)) return { disponible: false, raison: `Seatbelt est introuvable : \`${SEATBELT}\` n'existe pas sur ce Mac` };
  const sortie = sondes.versionDeClaude();
  if (sortie === null) return { disponible: false, raison: "`claude --version` n'a pas répondu : impossible de savoir si ce `claude` connaît le bac à sable" };
  const version = VERSION.exec(sortie)?.[0];
  if (version === undefined) return { disponible: false, raison: `\`claude --version\` ne donne pas de version lisible (« ${sortie.trim().slice(0, 80)} »)` };
  if (!auMoins(version, VERSION_MINIMALE))
    return { disponible: false, raison: `\`claude\` ${version} est trop ancien : il faut ${VERSION_MINIMALE} au moins pour qu'il lise la configuration du bac à sable — \`claude update\`` };
  return { disponible: true, version };
}

// Le constat de la sonde, gardé pour toute la station : elle fait tourner un `claude`, des minutes parfois. Un « tenu » et
// un « sorti » se gardent — un Mac qui laisse sortir un programme ne change pas sans que la station redémarre ; un
// « inconnu » (réseau coupé, quota, `claude` en panne) ne se garde pas, il se refait au tour suivant : une seule
// sonde par tour pour tous les projets, et elle tourne en fond, sans figer la boucle de la station. Tant qu'elle
// n'a pas conclu, chaque projet est refusé.
type Constat = { garde?: Echappement; enCours: boolean; tour: number; inconnu?: { tour: number; constat: Echappement } };
const constats = new Map<string, Constat>();
const constatDe = (bin: string): Constat => { let c = constats.get(bin); if (c === undefined) constats.set(bin, c = { enCours: false, tour: 0 }); return c; };

// Un nouveau tour de la cuisine : un « inconnu » du tour d'avant se sonde de nouveau.
export function startTurn(bin: string): void { constatDe(bin).tour++; }

export function keepVerdict(bin: string, sonder: (fabriquer: (worktree: string) => ConfigDeBacASable) => Promise<Echappement>): NonNullable<Sondes["echappement"]> {
  return (fabriquer) => {
    const c = constatDe(bin);
    if (c.garde !== undefined) return c.garde;
    if (c.enCours) return { verdict: "inconnu", raison: "the probe is still running, and has not said whether a program can start another outside Claude Code's sandbox" };
    if (c.inconnu?.tour === c.tour) return c.inconnu.constat;
    c.enCours = true;
    const fini = (constat: Echappement) => {
      c.enCours = false;
      if (constat.verdict !== "inconnu") c.garde = constat; else c.inconnu = { tour: c.tour, constat };
    };
    sonder(fabriquer).then(fini, (erreur: Error) => fini({ verdict: "inconnu", raison: `the probe failed: ${erreur.message}` }));
    return { verdict: "inconnu", raison: "the probe has just started, and has not said whether a program can start another outside Claude Code's sandbox" };
  };
}

// Les sondes de la machine où tourne le runtime. `bin` : le `claude` que la
// station lance (`BRIGADE_CLAUDE_BIN`, sinon `claude`).
export function sondesDeLaMachine(bin: string): Sondes {
  return {
    plateforme: process.platform,
    existe: existsSync,
    temporaire: tmpdir,
    echappement: keepVerdict(bin, (fabriquer) => probeEscapeAsync(fabriquer, (args, entree, cwd) => new Promise<void>((fin) => {
      // Ce que la commande a laissé se lit dans le worktree d'essai : une erreur de `claude` ne change rien.
      const enfant = execFile(bin, args, { cwd, timeout: 180_000 }, () => fin());
      enfant.stdin?.on("error", () => {});
      enfant.stdin?.end(entree);
    }), tmpdir())),
    versionDeClaude() {
      try {
        return execFileSync(bin, ["--version"], { encoding: "utf8", timeout: 30_000, stdio: ["ignore", "pipe", "ignore"] });
      } catch {
        return null;
      }
    },
  };
}

// The app names this shape (shared/sandbox-probes.ts): this module must keep it, or this line fails to compile.
type MustHold<T extends true> = T;
export type SandboxModuleCheck = MustHold<typeof import("./detection.ts") extends SandboxDetectionModule ? true : false>;
