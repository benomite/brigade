// L'app et la station de fond (#3630) : à son ouverture, l'app inscrit la station à l'ouverture de session
// (registration.ts), puis la rejoint si elle tourne, ou la lance (background.ts). Ensuite elle la regarde : tourne-t-elle,
// redémarre-t-elle sur une release, attend-elle d'être appairée — le code qu'elle affiche est tapé par le geste de la
// home, comme quand l'app la tenait. En quittant, l'app ne fait que cesser de regarder : la station continue, et ses
// cooks avec elle.
import type { StateStationLocale } from "../workstation/station.ts";
import { holdingOfTheStation } from "../workstation/station.ts";
import { rmSync, existsSync, statSync } from "node:fs";
import { join } from "node:path";
import type { Pairing } from "../stations/stations.ts";
import type { Registration } from "./registration.ts";
import { readStateOfBackground, joinOrLaunch, answerAtPairings, STOPPED_BY_A_PERSON, type Attachment } from "./background.ts";

type OptionsStationOfBackground = {
  racine: string;
  // Inscrit la station à l'ouverture de session ; `launchd` : elle y est lancée, l'app n'a rien à lancer.
  inscrire: () => Promise<Registration>;
  // Lance l'hôte, quand rien ne tourne et que l'ouverture de session ne l'a pas lancé.
  lancer: () => void | Promise<void>;
  // Sur un Mac, où launchd tient la station : la relancer par lui (nouvelle inscription, `kickstart`), jamais en lançant l'hôte
  // hors de launchd — il y tournerait sans que launchd le sache (la panne du 30 novembre).
  relancerParLaunchd?: () => Promise<Registration>;
  appairer: (code: string) => Promise<Pairing>;
  dire: (line: string) => void;
  // La station tourne, ou ne tourne plus.
  surChangement?: () => void;
  pasMs?: number;
  attenteMs?: number;
  // Combien de temps sans station avant de la relancer (un remplacement ou une mise à jour en laisse une seconde), et entre
  // deux essais ratés.
  graceMs?: number;
  reessaiMs?: number;
};

// Après trois essais ratés, l'app cesse d'essayer et le dit.
const TRIES = 3;

export type StationOfBackground = {
  // `demarree` : lancée par cette app ; `tenue-ailleurs` : elle tournait déjà, l'app l'a rejointe.
  etat(): StateStationLocale;
  tourne(): boolean;
  // Le pid du process qui la tient, tant qu'il vit.
  pid(): number | undefined;
  // La release vers laquelle elle redémarre, nulle sinon.
  redemarrage(): string | null;
  // Que l'app a fini de la trouver : rejointe, lancée, ou refusée.
  pret: Promise<Attachment>;
  // Pourquoi l'app a cessé de la relancer, en une ligne ; rien tant qu'elle tourne, ou qu'une personne l'a arrêtée.
  arretee(): string | undefined;
  // « Start it again » : un seul essai de plus. Rend la raison s'il rate.
  relancer(): Promise<string | undefined>;
  // Cesse de la regarder. La station continue.
  fermer(): void;
};

export function holdTheStationOfBackground(options: OptionsStationOfBackground): StationOfBackground {
  const { racine: root, dire: tell } = options;
  let attachment: Attachment | undefined;
  let pid: number | undefined;
  let closes = false;
  let said = false;
  let pairing: Promise<void> = Promise.resolve();
  let downSince: number | undefined;
  let nextAt = 0;
  let failures = 0;
  let trying = false;
  let gaveUp: string | undefined;
  let byLaunchd = false;
  const marker = join(root, STOPPED_BY_A_PERSON);
  const launchAgain = async (): Promise<void> => {
    if (!byLaunchd || options.relancerParLaunchd === undefined) return options.lancer();
    const registered = await options.relancerParLaunchd();
    if ("refus" in registered) throw new Error(registered.refus);
  };
  // Un redémarrage vers une release est en cours (l'hôte l'a écrit il y a moins d'une minute) : launchd relance l'hôte, l'app attend.
  const restarting = (): boolean => {
    try {
      return readStateOfBackground(root)?.redemarrage != null && Date.now() - statSync(join(root, "fond.json")).mtimeMs < 60_000;
    } catch {
      return false;
    }
  };

  // Un essai : la station est lancée et attendue. Rend la raison s'il rate.
  const attempt = async (): Promise<string | undefined> => {
    trying = true;
    try {
      const rendered = await joinOrLaunch({ racine: root, lancer: launchAgain, ...(options.attenteMs === undefined ? {} : { attenteMs: options.attenteMs }) });
      if ("refus" in rendered) return rendered.refus;
      tell(`brigade: this computer's station started again in the background (pid ${"lancee" in rendered ? rendered.lancee : rendered.rejointe})`);
      return undefined;
    } finally {
      trying = false;
    }
  };
  const failed = (why: string) => {
    failures += 1;
    nextAt = Date.now() + (options.reessaiMs ?? 15_000);
    if (failures >= TRIES) {
      gaveUp = why;
      tell(`brigade: this computer's station is stopped — ${why}; the app stops trying after ${TRIES} tries`);
      options.surChangement?.();
    } else tell(`brigade: this computer's station did not start again (try ${failures} of ${TRIES}) — ${why}`);
  };
  // Rien ne tourne et personne ne l'a arrêtée : au bout de `graceMs`, l'app la relance, trois fois au plus.
  const startAgain = () => {
    const now = Date.now();
    if (restarting()) downSince = now;
    downSince ??= now;
    if (trying || gaveUp !== undefined || existsSync(marker) || now - downSince < (options.graceMs ?? 10_000) || now < nextAt) return;
    void attempt().then((why) => (why === undefined ? undefined : failed(why)), (error: unknown) => failed(error instanceof Error ? error.message : String(error)));
  };

  const look = () => {
    pid = holdingOfTheStation(root);
    const runs = pid !== undefined;
    if (runs) {
      downSince = undefined;
      failures = 0;
      nextAt = 0;
      gaveUp = undefined;
      rmSync(marker, { force: true });
    } else startAgain();
    if (runs !== said) {
      if (said) tell(`brigade: this computer's station stopped — it starts again at the next login, or when the app opens`);
      said = runs;
      options.surChangement?.();
    }
    // Un seul appairage à la fois : le geste de la home peut prendre plusieurs secondes.
    if (runs) pairing = pairing.then(() => answerAtPairings(root, options.appairer)).catch((error: unknown) => tell(`brigade: this computer's station could not be paired — ${error instanceof Error ? error.message : String(error)}`));
  };

  const ready = (async (): Promise<Attachment> => {
    const registration = await options.inscrire().catch((error: unknown): Registration => ({ refus: error instanceof Error ? error.message : String(error) }));
    if ("refus" in registration) tell(`brigade: this computer's station is not started at login — ${registration.refus}`);
    const byTheSession = "par" in registration && registration.par === "launchd";
    // Sur un Mac, une inscription refusée ne dispense pas de launchd : l'hôte n'est jamais lancé hors de lui.
    const refusedOnAMac = "refus" in registration && process.platform === "darwin" && options.relancerParLaunchd !== undefined;
    byLaunchd = byTheSession || refusedOnAMac;
    const rendered = await joinOrLaunch({ racine: root, lancer: byTheSession ? () => {} : refusedOnAMac ? launchAgain : options.lancer, ...(options.attenteMs === undefined ? {} : { attenteMs: options.attenteMs }) });
    if ("rejointe" in rendered) tell(`brigade: this computer's station already runs in the background (pid ${rendered.rejointe}) — the app attaches to it`);
    else if ("lancee" in rendered) tell(`brigade: this computer's station started in the background (pid ${rendered.lancee}) — it keeps running when the app quits`);
    else tell(`brigade: this computer's station is not running — ${rendered.refus}`);
    attachment = rendered;
    if ("refus" in rendered) failures = 1;
    return rendered;
  })();

  const timer = setInterval(() => {
    if (!closes && attachment !== undefined) look();
  }, options.pasMs ?? 2_000);
  timer.unref();
  void ready.then(() => {
    if (!closes) look();
  });

  return {
    etat() {
      if (attachment === undefined) return "demarree";
      if (pid === undefined) return "refus" in attachment ? "refusee" : "arretee";
      return "rejointe" in attachment ? "tenue-ailleurs" : "demarree";
    },
    tourne: () => pid !== undefined,
    pid: () => pid,
    redemarrage() {
      const readOne = readStateOfBackground(root);
      return readOne !== null && readOne.pid === pid ? readOne.redemarrage : null;
    },
    pret: ready,
    arretee: () => (gaveUp === undefined ? undefined : `this computer's kitchen is stopped — ${gaveUp}`),
    async relancer() {
      if (trying) return undefined;
      rmSync(marker, { force: true });
      gaveUp = undefined;
      const why = await attempt();
      if (why === undefined) {
        failures = 0;
        downSince = undefined;
      } else {
        failures = TRIES - 1;
        failed(why);
      }
      look();
      options.surChangement?.();
      return why;
    },
    fermer() {
      closes = true;
      clearInterval(timer);
    },
  };
}
