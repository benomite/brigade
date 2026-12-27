import { spawnSync } from "../shared/index.ts";

export const PACKAGE = "brigade-station";
export const SERVICE = "brigade-station.service";

export type ServiceState = { actif: string; pid: number; redemarrages: number };

export type Rendered = { ok: true } | { ok: false; motif: string };

export type System = {
  installee(): string | null;
  lirePaquet(file: string): { paquet: string; version: string } | null;
  installer(file: string): Rendered;
  service(): ServiceState;
};

const INSTALL_DELAY_MS = 15 * 60_000;
const DELAY_MS = 60_000;

const lastLine = (text: string) => text.split("\n").map((line) => line.trim()).filter(Boolean).at(-1)?.slice(0, 300) ?? "";

function launch(programme: string, args: string[], delayMs = DELAY_MS, env: NodeJS.ProcessEnv = process.env) {
  const rendered = spawnSync(programme, args, { encoding: "utf8", timeout: delayMs, env, maxBuffer: 16 * 1024 * 1024 });
  return { code: rendered.status, sortie: rendered.stdout ?? "", erreurs: rendered.stderr ?? "", echec: rendered.error ?? null };
}

export function machineSystem(): System {
  return {
    installee() {
      const readOne = launch("dpkg-query", ["--show", "--showformat=${db:Status-Abbrev}${Version}", PACKAGE]);
      const [, state, version] = /^(\S+)\s*(\S*)$/.exec(readOne.sortie.trim()) ?? [];
      return readOne.code === 0 && state === "ii" && version ? version : null;
    },
    lirePaquet(file) {
      const readOne = launch("dpkg-deb", ["--field", file, "Package", "Version"]);
      if (readOne.code !== 0) return null;
      const fields = Object.fromEntries(readOne.sortie.split("\n").map((line) => [line.split(":", 1)[0]?.trim(), line.slice(line.indexOf(":") + 1).trim()]));
      return fields.Package && fields.Version ? { paquet: fields.Package, version: fields.Version } : null;
    },
    installer(file) {
      const readOne = launch("apt-get", ["install", "-y", "-q", "--allow-downgrades", file], INSTALL_DELAY_MS, { ...process.env, DEBIAN_FRONTEND: "noninteractive" });
      if (readOne.echec !== null) return { ok: false, motif: `apt-get n'a pas pu être lancé ou n'a pas rendu la main (${readOne.echec.message})` };
      const last = lastLine(readOne.erreurs || readOne.sortie);
      if (readOne.code !== 0) return { ok: false, motif: `apt-get a rendu ${readOne.code}${last ? ` — « ${last} »` : ""}` };
      return { ok: true };
    },
    service() {
      const readOne = launch("systemctl", ["show", SERVICE, "--property=ActiveState,MainPID,NRestarts"]);
      const properties = Object.fromEntries(readOne.sortie.split("\n").map((line) => [line.split("=", 1)[0], line.slice(line.indexOf("=") + 1).trim()]));
      return { actif: properties.ActiveState || "inconnu", pid: Number(properties.MainPID) || 0, redemarrages: Number(properties.NRestarts) || 0 };
    },
  };
}
