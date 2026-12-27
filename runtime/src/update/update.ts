import { existsSync, mkdirSync, readdirSync, rmSync } from "node:fs";
import { sleep, projectsOfTheKitchen } from "../shared/index.ts";
import { join } from "node:path";
import { readInService } from "./in-service.ts";
import { writeUpdateState, readUpdateState, noteOutcome, PACKAGES, type UpdateState, type Outcome } from "./state.ts";
import type { Publication, Publications } from "./publications.ts";
import { readSettings } from "./settings.ts";
import { PACKAGE, type System } from "./system.ts";
import { compareVersions } from "./versions.ts";

export type UpdateOptions = {
  racine: string;
  dossier: string;
  systeme: System;
  publications: Publications;
  dire: (line: string) => void;
  maintenant?: () => Date;
  gardeMs?: number;
  pasMs?: number;
};

export const GUARD_MS = 120_000;
const OPENING = 5;
const STEP_MS = 250;

const message = (error: unknown) => (error instanceof Error ? error.message : String(error));

export type Passage = { etat: UpdateState; issue: Outcome | null };

export async function runUpdate(options: UpdateOptions): Promise<Passage> {
  const { racine: root, dossier: folder, systeme: system, publications, dire: tell } = options;
  const now = options.maintenant ?? (() => new Date());
  const guardMs = options.gardeMs ?? GUARD_MS, stepMs = options.pasMs ?? STEP_MS;
  const packages = join(folder, PACKAGES), packageOf = (version: string) => join(packages, `${version}.deb`);

  const before = readUpdateState(folder);
  const failed = new Set(before?.ratees ?? []);
  const settings = readSettings(root);
  for (const problem of settings.problemes) tell(`brigade : mise à jour — ${problem}`);
  const state: UpdateState = {
    installee: system.installee(),
    disponible: before?.disponible ?? null,
    gelee: settings.gel,
    verifieeLe: now().toISOString(),
    verification: null,
    retenue: null,
    ratees: [],
    derniere: before?.derniere ?? null,
    essai: before?.essai ?? null,
  };
  const write = () => {
    state.ratees = [...failed].sort(compareVersions);
    writeUpdateState(folder, state);
  };
  const conclude = (issue: Outcome | null = null): Passage => {
    write();
    for (const line of [state.verification, state.retenue]) if (line !== null) tell(`brigade : mise à jour — ${line}`);
    return { etat: state, issue };
  };

  const look = (version: string, start: number, served: string[], pid: number): { le: string } | { manque: string; ouverture: boolean } => {
    const saidOne = readInService(root);
    if (saidOne === null || compareVersions(saidOne.version, version) !== 0 || saidOne.pid !== pid || Date.parse(saidOne.depuis) < start - 1000) return { manque: `la station ne s'est pas dite en service en ${version}`, ouverture: false };
    const configures = new Set(projectsOfTheKitchen(root).map((project) => project.name));
    const lost = served.filter((project) => configures.has(project) && !saidOne.servis.includes(project));
    if (lost.length === 0) return { le: saidOne.depuis };
    return { manque: lost.map((project) => `le projet ${project} n'est plus servi en ${version} : ${saidOne.refuses[project] ?? "la station ne l'a encore ni ouvert ni refusé"}`).join(" ; "), ouverture: lost.some((project) => saidOne.refuses[project] === undefined) };
  };

  const waitInService = async (version: string, start: number, served: string[]): Promise<{ le: string } | { motif: string }> => {
    const startedAt = Date.now();
    const relaunches = system.service().redemarrages;
    for (;;) {
      const service = system.service();
      if (service.actif === "failed") return { motif: `la station s'est arrêtée en échec en ${version} (systemd : failed)` };
      if (service.redemarrages > relaunches) return { motif: `la station est tombée en ${version} : systemd l'a relancée ${service.redemarrages - relaunches} fois` };
      const seenOne = look(version, start, served, service.pid);
      if ("le" in seenOne) return seenOne;
      const guard = seenOne.ouverture ? guardMs * OPENING : guardMs;
      if (Date.now() >= startedAt + guard) return { motif: `${seenOne.manque} en ${Math.round(guard / 1000)} s (systemd : ${service.actif})` };
      await sleep(stepMs);
    }
  };

  const install = async (file: string, version: string, served: string[]): Promise<{ le: string } | { motif: string }> => {
    const start = Date.now();
    const installed = system.installer(file);
    if (!installed.ok) return { motif: `son installation a échoué : ${installed.motif}` };
    return waitInService(version, start, served);
  };

  const concludeAttempt = async (aimed: string, since: string, served: string[], attempt: { le: string } | { motif: string }): Promise<Outcome> => {
    let issue: Outcome;
    if ("le" in attempt) {
      issue = { quoi: "passee", version: aimed, depuis: since, le: attempt.le };
      for (const name of readdirSync(packages)) if (![`${aimed}.deb`, `${since}.deb`].includes(name)) rmSync(join(packages, name), { force: true, recursive: true });
      tell(`brigade : mise à jour — passée en version ${aimed}`);
    } else {
      failed.add(aimed);
      tell(`brigade : mise à jour — ${aimed} n'a pas démarré (${attempt.motif}) : retour à ${since}`);
      const back = await install(packageOf(since), since, served);
      issue = { quoi: "revenue", visee: aimed, restauree: since, motif: attempt.motif, le: now().toISOString(), retour: "le" in back ? null : back.motif, servis: served };
      tell(`brigade : mise à jour — ${"le" in back ? `revenue en version ${since}` : `le retour à ${since} a échoué aussi : ${back.motif}`}`);
    }
    noteOutcome(folder, issue);
    state.derniere = issue;
    state.essai = null;
    state.installee = system.installee();
    return issue;
  };

  mkdirSync(packages, { recursive: true, mode: 0o755 });

  if (state.essai) {
    const { visee: aimed, depuis: since, servis: served } = state.essai;
    tell(`brigade : mise à jour — l'essai de ${aimed} n'a pas été conclu : la station est regardée`);
    const installedOne = state.installee;
    if (installedOne !== null && compareVersions(installedOne, since) === 0) state.essai = null;
    else {
      const finding =
        installedOne !== null && compareVersions(installedOne, aimed) === 0
          ? await waitInService(aimed, 0, served)
          : { motif: `l'installation de ${aimed} a été interrompue (dpkg : ${installedOne ?? "le paquet n'est pas installé tout à fait"})` };
      return conclude(await concludeAttempt(aimed, since, served, finding));
    }
  }

  const installedOne = state.installee;
  if (installedOne === null) {
    state.verification = `le paquet ${PACKAGE} n'est pas installé tout à fait (dpkg) : rien n'est mis à jour`;
    return conclude();
  }

  let list: Publication[];
  try {
    list = await publications.lister();
  } catch (error) {
    state.verification = `les versions publiées ne se lisent pas (${publications.nom}) : ${message(error)}`;
    return conclude();
  }
  const newer = list.reduce<Publication | null>((meilleure, publication) => (meilleure === null || compareVersions(publication.version, meilleure.version) > 0 ? publication : meilleure), null);
  state.disponible = newer?.version ?? null;
  if (newer === null || compareVersions(newer.version, installedOne) <= 0) {
    tell(`brigade : mise à jour — à jour en ${installedOne}`);
    return conclude();
  }
  const aimed = newer.version;
  if (settings.gel) {
    state.retenue = `version gelée en ${installedOne} : ${aimed} attend que le gel soit levé`;
    return conclude();
  }
  if (failed.has(aimed)) {
    state.retenue = `${aimed} n'a pas démarré à son essai : elle n'est pas réessayée, la version publiée après elle le sera — ${installedOne} reste en service`;
    return conclude();
  }

  const last = state.derniere;
  if (last?.quoi === "revenue" && last.retour !== null) {
    const seenOne = look(installedOne, 0, last.servis ?? [], system.service().pid);
    if ("manque" in seenOne) {
      state.retenue = `le retour à ${last.restauree} a échoué aussi : ${aimed} n'est pas essayée tant que ${seenOne.manque} — ${installedOne} reste en service`;
      return conclude();
    }
  }

  const get = async (version: string, publication: Publication | undefined): Promise<string> => {
    const file = packageOf(version);
    const readOne = existsSync(file) ? system.lirePaquet(file) : null;
    if (readOne?.paquet === PACKAGE && compareVersions(readOne.version, version) === 0) return file;
    if (publication === undefined) throw new Error(`aucune publication de ${version}, et aucun paquet de côté`);
    await publications.telecharger(publication, file);
    const downloaded = system.lirePaquet(file);
    if (downloaded?.paquet !== PACKAGE || compareVersions(downloaded.version, version) !== 0) {
      rmSync(file, { force: true });
      throw new Error(`le paquet publié pour ${version} n'est pas celui de ${PACKAGE} en ${version}${downloaded === null ? "" : ` (${downloaded.paquet} ${downloaded.version})`}`);
    }
    return file;
  };

  try {
    await get(installedOne, list.find((publication) => compareVersions(publication.version, installedOne) === 0));
  } catch (error) {
    state.retenue = `${aimed} n'est pas installée : rien ne permettrait de revenir à ${installedOne} si elle ne démarrait pas — ${message(error)}`;
    return conclude();
  }
  let newOne: string;
  try {
    newOne = await get(aimed, newer);
  } catch (error) {
    state.verification = `le paquet de ${aimed} ne s'obtient pas : ${message(error)}`;
    return conclude();
  }

  const inServiceBefore = readInService(root);
  const served = inServiceBefore !== null && compareVersions(inServiceBefore.version, installedOne) === 0 ? inServiceBefore.servis : [];

  state.essai = { visee: aimed, depuis: installedOne, servis: served };
  write();
  tell(`brigade : mise à jour — ${installedOne} → ${aimed}`);
  const attempt = await install(newOne, aimed, served);
  return conclude(await concludeAttempt(aimed, installedOne, served, attempt));
}
