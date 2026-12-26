import { existsSync, mkdirSync, readdirSync, rmSync } from "node:fs";
import { sleep, projectsOfTheKitchen } from "../shared/index.ts";
import { join } from "node:path";
import { lireEnService } from "./en-service.ts";
import { ecrireEtatMiseAJour, lireEtatMiseAJour, noterIssue, PAQUETS, type EtatMiseAJour, type Issue } from "./etat.ts";
import type { Publication, Publications } from "./publications.ts";
import { lireReglages } from "./reglages.ts";
import { PAQUET, type Systeme } from "./systeme.ts";
import { comparerVersions } from "./versions.ts";

export type OptionsMiseAJour = {
  racine: string;
  dossier: string;
  systeme: Systeme;
  publications: Publications;
  dire: (ligne: string) => void;
  maintenant?: () => Date;
  gardeMs?: number;
  pasMs?: number;
};

export const GARDE_MS = 120_000;
const OUVERTURE = 5;
const PAS_MS = 250;

const message = (erreur: unknown) => (erreur instanceof Error ? erreur.message : String(erreur));

export type Passage = { etat: EtatMiseAJour; issue: Issue | null };

export async function passer(options: OptionsMiseAJour): Promise<Passage> {
  const { racine, dossier, systeme, publications, dire } = options;
  const maintenant = options.maintenant ?? (() => new Date());
  const gardeMs = options.gardeMs ?? GARDE_MS, pasMs = options.pasMs ?? PAS_MS;
  const paquets = join(dossier, PAQUETS), paquetDe = (version: string) => join(paquets, `${version}.deb`);

  const avant = lireEtatMiseAJour(dossier);
  const ratees = new Set(avant?.ratees ?? []);
  const reglages = lireReglages(racine);
  for (const probleme of reglages.problemes) dire(`brigade : mise à jour — ${probleme}`);
  const etat: EtatMiseAJour = {
    installee: systeme.installee(),
    disponible: avant?.disponible ?? null,
    gelee: reglages.gel,
    verifieeLe: maintenant().toISOString(),
    verification: null,
    retenue: null,
    ratees: [],
    derniere: avant?.derniere ?? null,
    essai: avant?.essai ?? null,
  };
  const ecrire = () => {
    etat.ratees = [...ratees].sort(comparerVersions);
    ecrireEtatMiseAJour(dossier, etat);
  };
  const conclure = (issue: Issue | null = null): Passage => {
    ecrire();
    for (const ligne of [etat.verification, etat.retenue]) if (ligne !== null) dire(`brigade : mise à jour — ${ligne}`);
    return { etat, issue };
  };

  const regarder = (version: string, debut: number, servis: string[], pid: number): { le: string } | { manque: string; ouverture: boolean } => {
    const dite = lireEnService(racine);
    if (dite === null || comparerVersions(dite.version, version) !== 0 || dite.pid !== pid || Date.parse(dite.depuis) < debut - 1000) return { manque: `la station ne s'est pas dite en service en ${version}`, ouverture: false };
    const configures = new Set(projectsOfTheKitchen(racine).map((projet) => projet.name));
    const perdus = servis.filter((projet) => configures.has(projet) && !dite.servis.includes(projet));
    if (perdus.length === 0) return { le: dite.depuis };
    return { manque: perdus.map((projet) => `le projet ${projet} n'est plus servi en ${version} : ${dite.refuses[projet] ?? "la station ne l'a encore ni ouvert ni refusé"}`).join(" ; "), ouverture: perdus.some((projet) => dite.refuses[projet] === undefined) };
  };

  const attendreEnService = async (version: string, debut: number, servis: string[]): Promise<{ le: string } | { motif: string }> => {
    const depart = Date.now();
    const relances = systeme.service().redemarrages;
    for (;;) {
      const service = systeme.service();
      if (service.actif === "failed") return { motif: `la station s'est arrêtée en échec en ${version} (systemd : failed)` };
      if (service.redemarrages > relances) return { motif: `la station est tombée en ${version} : systemd l'a relancée ${service.redemarrages - relances} fois` };
      const vu = regarder(version, debut, servis, service.pid);
      if ("le" in vu) return vu;
      const garde = vu.ouverture ? gardeMs * OUVERTURE : gardeMs;
      if (Date.now() >= depart + garde) return { motif: `${vu.manque} en ${Math.round(garde / 1000)} s (systemd : ${service.actif})` };
      await sleep(pasMs);
    }
  };

  const installer = async (fichier: string, version: string, servis: string[]): Promise<{ le: string } | { motif: string }> => {
    const debut = Date.now();
    const pose = systeme.installer(fichier);
    if (!pose.ok) return { motif: `son installation a échoué : ${pose.motif}` };
    return attendreEnService(version, debut, servis);
  };

  const conclureEssai = async (visee: string, depuis: string, servis: string[], essai: { le: string } | { motif: string }): Promise<Issue> => {
    let issue: Issue;
    if ("le" in essai) {
      issue = { quoi: "passee", version: visee, depuis, le: essai.le };
      for (const nom of readdirSync(paquets)) if (![`${visee}.deb`, `${depuis}.deb`].includes(nom)) rmSync(join(paquets, nom), { force: true, recursive: true });
      dire(`brigade : mise à jour — passée en version ${visee}`);
    } else {
      ratees.add(visee);
      dire(`brigade : mise à jour — ${visee} n'a pas démarré (${essai.motif}) : retour à ${depuis}`);
      const revenue = await installer(paquetDe(depuis), depuis, servis);
      issue = { quoi: "revenue", visee, restauree: depuis, motif: essai.motif, le: maintenant().toISOString(), retour: "le" in revenue ? null : revenue.motif, servis };
      dire(`brigade : mise à jour — ${"le" in revenue ? `revenue en version ${depuis}` : `le retour à ${depuis} a échoué aussi : ${revenue.motif}`}`);
    }
    noterIssue(dossier, issue);
    etat.derniere = issue;
    etat.essai = null;
    etat.installee = systeme.installee();
    return issue;
  };

  mkdirSync(paquets, { recursive: true, mode: 0o755 });

  if (etat.essai) {
    const { visee, depuis, servis } = etat.essai;
    dire(`brigade : mise à jour — l'essai de ${visee} n'a pas été conclu : la station est regardée`);
    const installee = etat.installee;
    if (installee !== null && comparerVersions(installee, depuis) === 0) etat.essai = null;
    else {
      const constat =
        installee !== null && comparerVersions(installee, visee) === 0
          ? await attendreEnService(visee, 0, servis)
          : { motif: `l'installation de ${visee} a été interrompue (dpkg : ${installee ?? "le paquet n'est pas installé tout à fait"})` };
      return conclure(await conclureEssai(visee, depuis, servis, constat));
    }
  }

  const installee = etat.installee;
  if (installee === null) {
    etat.verification = `le paquet ${PAQUET} n'est pas installé tout à fait (dpkg) : rien n'est mis à jour`;
    return conclure();
  }

  let liste: Publication[];
  try {
    liste = await publications.lister();
  } catch (erreur) {
    etat.verification = `les versions publiées ne se lisent pas (${publications.nom}) : ${message(erreur)}`;
    return conclure();
  }
  const plusRecente = liste.reduce<Publication | null>((meilleure, publication) => (meilleure === null || comparerVersions(publication.version, meilleure.version) > 0 ? publication : meilleure), null);
  etat.disponible = plusRecente?.version ?? null;
  if (plusRecente === null || comparerVersions(plusRecente.version, installee) <= 0) {
    dire(`brigade : mise à jour — à jour en ${installee}`);
    return conclure();
  }
  const visee = plusRecente.version;
  if (reglages.gel) {
    etat.retenue = `version gelée en ${installee} : ${visee} attend que le gel soit levé`;
    return conclure();
  }
  if (ratees.has(visee)) {
    etat.retenue = `${visee} n'a pas démarré à son essai : elle n'est pas réessayée, la version publiée après elle le sera — ${installee} reste en service`;
    return conclure();
  }

  const derniere = etat.derniere;
  if (derniere?.quoi === "revenue" && derniere.retour !== null) {
    const vu = regarder(installee, 0, derniere.servis ?? [], systeme.service().pid);
    if ("manque" in vu) {
      etat.retenue = `le retour à ${derniere.restauree} a échoué aussi : ${visee} n'est pas essayée tant que ${vu.manque} — ${installee} reste en service`;
      return conclure();
    }
  }

  const obtenir = async (version: string, publication: Publication | undefined): Promise<string> => {
    const fichier = paquetDe(version);
    const lu = existsSync(fichier) ? systeme.lirePaquet(fichier) : null;
    if (lu?.paquet === PAQUET && comparerVersions(lu.version, version) === 0) return fichier;
    if (publication === undefined) throw new Error(`aucune publication de ${version}, et aucun paquet de côté`);
    await publications.telecharger(publication, fichier);
    const telecharge = systeme.lirePaquet(fichier);
    if (telecharge?.paquet !== PAQUET || comparerVersions(telecharge.version, version) !== 0) {
      rmSync(fichier, { force: true });
      throw new Error(`le paquet publié pour ${version} n'est pas celui de ${PAQUET} en ${version}${telecharge === null ? "" : ` (${telecharge.paquet} ${telecharge.version})`}`);
    }
    return fichier;
  };

  try {
    await obtenir(installee, liste.find((publication) => comparerVersions(publication.version, installee) === 0));
  } catch (erreur) {
    etat.retenue = `${visee} n'est pas installée : rien ne permettrait de revenir à ${installee} si elle ne démarrait pas — ${message(erreur)}`;
    return conclure();
  }
  let nouveau: string;
  try {
    nouveau = await obtenir(visee, plusRecente);
  } catch (erreur) {
    etat.verification = `le paquet de ${visee} ne s'obtient pas : ${message(erreur)}`;
    return conclure();
  }

  const enServiceAvant = lireEnService(racine);
  const servis = enServiceAvant !== null && comparerVersions(enServiceAvant.version, installee) === 0 ? enServiceAvant.servis : [];

  etat.essai = { visee, depuis: installee, servis };
  ecrire();
  dire(`brigade : mise à jour — ${installee} → ${visee}`);
  const essai = await installer(nouveau, visee, servis);
  return conclure(await conclureEssai(visee, installee, servis, essai));
}
