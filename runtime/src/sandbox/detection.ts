import { existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { execFile, execFileSync, SEATBELT, MINIMUM_VERSION as MIN_VERSION, VERSION, atLeast as atLeast } from "../shared/index.ts";
import type { SandboxConfig } from "./configuration.ts";
import { probeEscapeAsync, type Escape } from "./escape.ts";

export type Detection = { disponible: true } | { disponible: false; raison: string };

export type Probes = {
  plateforme: NodeJS.Platform;
  existe(path: string): boolean;
  versionDeClaude(): string | null;
  temporaire(): string;
  echappement?(fabriquer: (worktree: string) => SandboxConfig): Escape;
};

export { SEATBELT, MIN_VERSION, atLeast };

export function detect(sondes: Probes, claude = true): Detection {
  if (sondes.plateforme !== "darwin") return { disponible: false, raison: `le bac à sable des cooks est celui de macOS, et cette machine tourne sous ${sondes.plateforme}` };
  if (!sondes.existe(SEATBELT)) return { disponible: false, raison: `Seatbelt est introuvable : \`${SEATBELT}\` n'existe pas sur ce Mac` };
  if (!claude) return { disponible: true };
  const output = sondes.versionDeClaude();
  if (output === null) return { disponible: false, raison: "`claude --version` n'a pas répondu : impossible de savoir si ce `claude` connaît le bac à sable" };
  const version = VERSION.exec(output)?.[0];
  if (version === undefined) return { disponible: false, raison: `\`claude --version\` ne donne pas de version lisible (« ${output.trim().slice(0, 80)} »)` };
  if (!atLeast(version, MIN_VERSION))
    return { disponible: false, raison: `\`claude\` ${version} est trop ancien : il faut ${MIN_VERSION} au moins pour qu'il lise la configuration du bac à sable — \`claude update\`` };
  return { disponible: true };
}

type Finding = { garde?: Escape; enCours: boolean; tour: number; inconnu?: { tour: number; constat: Escape } };
const findings = new Map<string, Finding>();
const findingOf = (bin: string): Finding => { let c = findings.get(bin); if (c === undefined) findings.set(bin, c = { enCours: false, tour: 0 }); return c; };

export function startTurn(bin: string): void { findingOf(bin).tour++; }

export function keepVerdict(bin: string, probe: (fabriquer: (worktree: string) => SandboxConfig) => Promise<Escape>): NonNullable<Probes["echappement"]> {
  return (fabriquer) => {
    const c = findingOf(bin);
    if (c.garde !== undefined) return c.garde;
    if (c.enCours) return { verdict: "inconnu", raison: "the probe is still running, and has not said whether a program can start another outside Claude Code's sandbox" };
    if (c.inconnu?.tour === c.tour) return c.inconnu.constat;
    c.enCours = true;
    const finished = (finding: Escape) => {
      c.enCours = false;
      if (finding.verdict !== "inconnu") c.garde = finding; else c.inconnu = { tour: c.tour, constat: finding };
    };
    probe(fabriquer).then(finished, (error: Error) => finished({ verdict: "inconnu", raison: `the probe failed: ${error.message}` }));
    return { verdict: "inconnu", raison: "the probe has just started, and has not said whether a program can start another outside Claude Code's sandbox" };
  };
}

export function machineProbes(bin: string): Probes {
  return {
    plateforme: process.platform,
    existe: existsSync,
    temporaire: tmpdir,
    echappement: keepVerdict(bin, (fabriquer) => probeEscapeAsync(fabriquer, (args, entry, cwd) => new Promise<void>((end) => {
      const child = execFile(bin, args, { cwd, timeout: 180_000 }, () => end());
      child.stdin?.on("error", () => {});
      child.stdin?.end(entry);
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
