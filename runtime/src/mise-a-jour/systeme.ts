import { spawnSync } from "../shared/index.ts";

export const PAQUET = "brigade-station";
export const SERVICE = "brigade-station.service";

export type EtatDuService = { actif: string; pid: number; redemarrages: number };

export type Rendu = { ok: true } | { ok: false; motif: string };

export type Systeme = {
  installee(): string | null;
  lirePaquet(fichier: string): { paquet: string; version: string } | null;
  installer(fichier: string): Rendu;
  service(): EtatDuService;
};

const DELAI_INSTALLATION_MS = 15 * 60_000;
const DELAI_MS = 60_000;

const derniereLigne = (texte: string) => texte.split("\n").map((ligne) => ligne.trim()).filter(Boolean).at(-1)?.slice(0, 300) ?? "";

function lancer(programme: string, args: string[], delaiMs = DELAI_MS, env: NodeJS.ProcessEnv = process.env) {
  const rendu = spawnSync(programme, args, { encoding: "utf8", timeout: delaiMs, env, maxBuffer: 16 * 1024 * 1024 });
  return { code: rendu.status, sortie: rendu.stdout ?? "", erreurs: rendu.stderr ?? "", echec: rendu.error ?? null };
}

export function systemeDeLaMachine(): Systeme {
  return {
    installee() {
      const lu = lancer("dpkg-query", ["--show", "--showformat=${db:Status-Abbrev}${Version}", PAQUET]);
      const [, etat, version] = /^(\S+)\s*(\S*)$/.exec(lu.sortie.trim()) ?? [];
      return lu.code === 0 && etat === "ii" && version ? version : null;
    },
    lirePaquet(fichier) {
      const lu = lancer("dpkg-deb", ["--field", fichier, "Package", "Version"]);
      if (lu.code !== 0) return null;
      const champs = Object.fromEntries(lu.sortie.split("\n").map((ligne) => [ligne.split(":", 1)[0]?.trim(), ligne.slice(ligne.indexOf(":") + 1).trim()]));
      return champs.Package && champs.Version ? { paquet: champs.Package, version: champs.Version } : null;
    },
    installer(fichier) {
      const lu = lancer("apt-get", ["install", "-y", "-q", "--allow-downgrades", fichier], DELAI_INSTALLATION_MS, { ...process.env, DEBIAN_FRONTEND: "noninteractive" });
      if (lu.echec !== null) return { ok: false, motif: `apt-get n'a pas pu être lancé ou n'a pas rendu la main (${lu.echec.message})` };
      const derniere = derniereLigne(lu.erreurs || lu.sortie);
      if (lu.code !== 0) return { ok: false, motif: `apt-get a rendu ${lu.code}${derniere ? ` — « ${derniere} »` : ""}` };
      return { ok: true };
    },
    service() {
      const lu = lancer("systemctl", ["show", SERVICE, "--property=ActiveState,MainPID,NRestarts"]);
      const proprietes = Object.fromEntries(lu.sortie.split("\n").map((ligne) => [ligne.split("=", 1)[0], ligne.slice(ligne.indexOf("=") + 1).trim()]));
      return { actif: proprietes.ActiveState || "inconnu", pid: Number(proprietes.MainPID) || 0, redemarrages: Number(proprietes.NRestarts) || 0 };
    },
  };
}
