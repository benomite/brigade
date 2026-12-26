import { existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { execFile, execFileSync, SEATBELT, MINIMUM_VERSION as VERSION_MINIMALE, VERSION, atLeast as auMoins } from "../shared/index.ts";
import type { ConfigDeBacASable } from "./configuration.ts";
import { probeEscapeAsync, type Echappement } from "./echappement.ts";

export type Detection = { disponible: true; version: string } | { disponible: false; raison: string };

export type Sondes = {
  plateforme: NodeJS.Platform;
  existe(chemin: string): boolean;
  versionDeClaude(): string | null;
  temporaire(): string;
  echappement?(fabriquer: (worktree: string) => ConfigDeBacASable): Echappement;
};

export { SEATBELT, VERSION_MINIMALE, auMoins };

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

type Constat = { garde?: Echappement; enCours: boolean; tour: number; inconnu?: { tour: number; constat: Echappement } };
const constats = new Map<string, Constat>();
const constatDe = (bin: string): Constat => { let c = constats.get(bin); if (c === undefined) constats.set(bin, c = { enCours: false, tour: 0 }); return c; };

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

export function sondesDeLaMachine(bin: string): Sondes {
  return {
    plateforme: process.platform,
    existe: existsSync,
    temporaire: tmpdir,
    echappement: keepVerdict(bin, (fabriquer) => probeEscapeAsync(fabriquer, (args, entree, cwd) => new Promise<void>((fin) => {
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
