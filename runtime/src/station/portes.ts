import { mkdirSync } from "node:fs";
import { dirname, isAbsolute, join } from "node:path";
import { AUTRES_HOTES, compterLesRefus, ouvrirPorte, type OptionsPorte, type Porte } from "./porte.ts";
import { KITCHEN_ALLOWLIST, publishedList, doorRefusals } from "./porte-journal.ts";
import { projectsOfTheKitchen, InvalidConfig, readJson, writeWhole } from "../shared/index.ts";
import { STATION_RULES } from "../bac-a-sable/index.ts";
import { CONFIGURATION, lireFichierDeConfiguration } from "./configuration.ts";

export const VARIABLE_PORTES = "BRIGADE_STATION_PORTES";

export type Portes = { station: number | null; projets: Record<string, number> };
const AUCUNE: Portes = { station: null, projets: {} };
const estUnPort = (valeur: unknown): valeur is number => typeof valeur === "number" && Number.isSafeInteger(valeur) && valeur >= 1 && valeur <= 65535;

export function configPortes(env: Record<string, string | undefined>): string | null {
  const fichier = env[VARIABLE_PORTES];
  if (fichier === undefined || fichier === "") return null;
  if (!isAbsolute(fichier)) throw new InvalidConfig(`${VARIABLE_PORTES} vaut « ${fichier} » — attendu un chemin absolu`);
  return fichier;
}

export function lirePortes(fichier: string): Portes {
  const lu = readJson<unknown>(fichier, null);
  if (typeof lu !== "object" || lu === null) return AUCUNE;
  const { station, projets } = lu as { station?: unknown; projets?: unknown };
  const lus: Record<string, number> = {};
  if (typeof projets === "object" && projets !== null) for (const [nom, port] of Object.entries(projets)) if (estUnPort(port)) lus[nom] = port;
  return { station: estUnPort(station) ? station : null, projets: lus };
}

export function ecrirePortes(fichier: string, portes: Portes): void {
  mkdirSync(dirname(fichier), { recursive: true });
  writeWhole(fichier, `${JSON.stringify(portes)}\n`, 0o644);
}

export type OptionsPortes = {
  racine: string;
  fichier: string;
  dire: (ligne: string) => void;
  relectureMs?: number;
  ouvrir?: (options: OptionsPorte) => Promise<Porte>;
};

export type PortesTenues = {
  relire(): Promise<void>;
  ports(): Portes;
  arreter(): Promise<void>;
};

const RELECTURE_MS = 2000;
const message = (erreur: unknown) => (erreur instanceof Error ? erreur.message : String(erreur));
const auNomDe = (projet: string, ligne: string) => `brigade [${projet}] : ${ligne.replace(/^brigade : /, "")}`;

export async function tenirPortes(options: OptionsPortes): Promise<PortesTenues> {
  const { racine, fichier, dire } = options;
  const ouvrir = options.ouvrir ?? ouvrirPorte;
  const avant = lirePortes(fichier);
  const ouvertes = new Map<string, Porte>();
  let station: Porte | null = null;
  let arretee = false;
  const dits = new Map<string, string>();

  const ouvrirSur = async (nom: string, voulu: number | null, regles: OptionsPorte["regles"], surRefus: OptionsPorte["surRefus"], dit: (ligne: string) => void): Promise<Porte> => {
    if (voulu !== null) {
      try {
        return await ouvrir({ port: voulu, projet: nom, regles, surRefus });
      } catch (erreur) {
        const code = (erreur as NodeJS.ErrnoException).code;
        if (code !== "EADDRINUSE" && code !== "EACCES") throw erreur;
        dit(`le port ${voulu} de sa porte est pris (${code}) : elle en prend un autre`);
      }
    }
    return ouvrir({ port: 0, projet: nom, regles, surRefus });
  };

  const ports = (): Portes => ({
    station: station?.port ?? null,
    projets: Object.fromEntries([...ouvertes].sort(([a], [b]) => a.localeCompare(b)).map(([nom, porte]) => [nom, porte.port])),
  });

  const unTour = async () => {
    if (arretee) return;
    let change = false;
    if (station === null) {
      const surRefus = compterLesRefus((refus) =>
        dire(`brigade : sortie de la station refusée — ${refus.host === AUTRES_HOTES ? "d'autres hôtes encore" : `${refus.host}:${refus.port}`}${refus.count > 1 ? ` (${refus.count} tentatives)` : ""}`),
      );
      station = await ouvrirSur("la station", avant.station, () => STATION_RULES, surRefus, dire);
      change = true;
      dire(`brigade : porte de la station ouverte — 127.0.0.1:${station.port} (Anthropic et GitHub seulement)`);
    }
    const projets = [...lireFichierDeConfiguration(join(racine, CONFIGURATION)).projets, ...projectsOfTheKitchen(racine).map(({ name }) => ({ nom: name }))];
    const voulus = new Set(projets.map((projet) => projet.nom));
    for (const [nom, porte] of [...ouvertes]) {
      if (voulus.has(nom)) continue;
      ouvertes.delete(nom);
      await porte.fermer();
      change = true;
      dire(auNomDe(nom, "retiré de la configuration : sa porte est fermée"));
    }
    for (const nom of [...dits.keys()]) if (!voulus.has(nom)) dits.delete(nom);
    for (const { nom } of projets) {
      if (ouvertes.has(nom) || arretee) continue;
      const dit = (ligne: string) => dire(auNomDe(nom, ligne));
      const publiee = join(racine, "kitchen", nom, KITCHEN_ALLOWLIST);
      try {
        const porte = await ouvrirSur(nom, avant.projets[nom] ?? null, publishedList({ avertir: dit, published: publiee }), doorRefusals({ dire: dit }), dit);
        ouvertes.set(nom, porte);
        dits.delete(nom);
        change = true;
        dit(`porte ouverte — 127.0.0.1:${porte.port}, liste blanche lue dans ${publiee}`);
      } catch (erreur) {
        const pourquoi = message(erreur);
        if (dits.get(nom) !== pourquoi) dit(`sa porte ne s'ouvre pas, ses cooks ne partiront pas — ${pourquoi}`);
        dits.set(nom, pourquoi);
      }
    }
    if (change && !arretee) ecrirePortes(fichier, ports());
  };

  let file: Promise<void> = Promise.resolve();
  const relire = () => {
    file = file.then(unTour).catch((erreur) => dire(`brigade : portes de la station — relecture en échec : ${message(erreur)}`));
    return file;
  };

  await file.then(unTour);
  const veille = setInterval(() => void relire(), options.relectureMs ?? RELECTURE_MS);

  return {
    relire,
    ports,
    async arreter() {
      if (arretee) return;
      arretee = true;
      clearInterval(veille);
      await file;
      const toutes = [...ouvertes.values(), ...(station ? [station] : [])];
      ouvertes.clear();
      station = null;
      await Promise.all(toutes.map((porte) => porte.fermer()));
    },
  };
}
