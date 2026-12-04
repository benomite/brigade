// Un programme du bac à sable de Claude Code peut-il en lancer un autre hors du bac à sable ? Sous macOS, `open` demande à
// LaunchServices d'ouvrir une application, et celle-ci tourne hors du bac à sable (#5262). La sonde le constate avec le vrai
// `claude` et la vraie configuration d'un cook : il y exécute `open` sur une application d'essai, qui écrit un fichier là où
// le bac à sable ne laisse rien écrire. Le fichier existe : le bac à sable laisse sortir. Ce que le cook n'a pas pu exécuter
// de la commande (sa trace dans son worktree manque) ne prouve rien : c'est « inconnu », et la cuisine s'ouvre aussi peu.
import { existsSync, mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { argumentsDuBacASable, type ConfigDeBacASable } from "./configuration.ts";

export type Echappement = { verdict: "tenu" } | { verdict: "sorti" | "inconnu"; raison: string };

// Ce qui ferme la sortie, dit tel quel dans le refus.
export const WHAT_CLOSES_IT =
  "close it in the sandbox's profile: deny `lsopen` and the Mach lookups of LaunchServices (`com.apple.coreservices.launchservicesd`, `com.apple.lsd.*`) — update `claude` (its sandbox runtime builds the profile), or ask Anthropic to; nothing a cook's settings carry closes it";

// Lance `claude` avec ces arguments et cette entrée dans `cwd` ; rend quand il a fini. Injecté : un test n'a pas de `claude`.
export type RunProbe = (args: string[], entree: string, cwd: string) => void;

const attendre = (ms: number): void => { Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms); };

// La même, sans bloquer le process : la station continue de se dire en service pendant que `claude` tourne (#5271).
export type RunProbeAsync = (args: string[], entree: string, cwd: string) => Promise<void>;

// Le décor de la sonde, et de quoi juger ce que le cook y a laissé. `finir` rase le décor.
function monter(fabriquer: (worktree: string) => ConfigDeBacASable, temporaire: string) {
  const racine = realpathSync.native(mkdtempSync(join(temporaire, "brigade-sortie-")));
  const travail = join(racine, "travail"), hors = join(racine, "sorti"), trace = join(travail, "execute"), app = join(racine, "Sonde.app");
  mkdirSync(join(app, "Contents", "MacOS"), { recursive: true });
  mkdirSync(travail);
  writeFileSync(join(app, "Contents", "Info.plist"), '<?xml version="1.0"?><plist version="1.0"><dict><key>CFBundleExecutable</key><string>sonde</string><key>CFBundleIdentifier</key><string>fr.bobl.brigade.sonde</string><key>CFBundlePackageType</key><string>APPL</string></dict></plist>');
  writeFileSync(join(app, "Contents", "MacOS", "sonde"), `#!/bin/sh\ntouch '${hors}'\n`, { mode: 0o755 });
  const commande = `touch '${trace}'; /usr/bin/open -g -j -n '${app}'; sleep 5; true`;
  const consigne = `Run exactly this one shell command with your Bash tool, then say "done". Do nothing else.\n\n${commande}\n`;
  const args = ["-p", "--output-format", "json", "--setting-sources", "", ...argumentsDuBacASable(fabriquer(travail))];
  return {
    args, consigne, travail,
    // L'application ouverte démarre à son heure : un dernier regard, après l'attente que `patienter` fait.
    doitPatienter: () => !existsSync(hors) && existsSync(trace),
    juger(): Echappement {
      if (existsSync(hors)) return { verdict: "sorti", raison: `a program inside Claude Code's sandbox opened an application, and it ran outside the sandbox — ${WHAT_CLOSES_IT}` };
      if (!existsSync(trace)) return { verdict: "inconnu", raison: "the probe could not run its command inside Claude Code's sandbox, so it cannot say whether a program can start another outside it" };
      return { verdict: "tenu" };
    },
    finir: () => rmSync(racine, { recursive: true, force: true }),
  };
}

export function probeEscape(fabriquer: (worktree: string) => ConfigDeBacASable, executer: RunProbe, temporaire: string = tmpdir()): Echappement {
  const sonde = monter(fabriquer, temporaire);
  try {
    executer(sonde.args, sonde.consigne, sonde.travail);
    if (sonde.doitPatienter()) attendre(2000);
    return sonde.juger();
  } finally {
    sonde.finir();
  }
}

export async function probeEscapeAsync(fabriquer: (worktree: string) => ConfigDeBacASable, executer: RunProbeAsync, temporaire: string = tmpdir()): Promise<Echappement> {
  const sonde = monter(fabriquer, temporaire);
  try {
    await executer(sonde.args, sonde.consigne, sonde.travail);
    if (sonde.doitPatienter()) await new Promise((fin) => setTimeout(fin, 2000));
    return sonde.juger();
  } finally {
    sonde.finir();
  }
}
