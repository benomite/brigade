import type { Project } from "./config.ts";
export const REMOVE = "Remove from the app";
export const DOC = `docs/installer.md, "Stop serving a project"`;

export type Removal = {
  projet: string;
  titre: string;
  retirer: { libelle: string; lignes: string[] };
  stopHere?: string;
  appOnly?: string;
};

export type Opinion = { titre: string; lignes: string[] };

export type ServedHere = { projectsFile: string; kitchenName: string; clone: string; state: string };
export type ServingStation = { nom: string; machine: string };
export type WhereServed = { here?: ServedHere; elsewhere: ServingStation[]; stationsRead: boolean };
export type StopHere = () => { depots: string[] } | { refus: string };

const DELETE_ITS_LINE = (file: string, kitchenName: string) => `open ${file} in a text editor, delete the line that starts with “${kitchenName} ”, and save`;
const READS_IT_AGAIN = "the station reads that file again on its own and starts no cook for it any more; its clone, state and log stay";

export function projectsFileOn(machine: string): string {
  if (/^Windows/i.test(machine)) return "%USERPROFILE%\\.config\\brigade\\station\\kitchen\\projects";
  if (/^(macOS|Darwin)/i.test(machine)) return "~/.config/brigade/station/kitchen/projects";
  return "/var/lib/brigade/kitchen/projects (or ~/.config/brigade/station/kitchen/projects where Brigade's app runs it)";
}

const gestureElsewhere = (name: string, { nom: station, machine }: ServingStation) =>
  `${station} still serves “${name}”. To stop it there: on ${station}, ${DELETE_ITS_LINE(projectsFileOn(machine), name)}; ${READS_IT_AGAIN} (${DOC}).`;

function whereItStays(name: string, where: WhereServed): string[] {
  const elsewhere = where.elsewhere.map((station) => gestureElsewhere(name, station));
  if (where.stationsRead) return where.here === undefined && elsewhere.length === 0 ? ["No station serves it: nothing cooks it any more."] : elsewhere;
  return [...elsewhere, `Your stations on GitHub could not be read: if another one serves “${name}”, on that station, ${DELETE_ITS_LINE("its kitchen/projects file", name)} (${DOC}).`];
}

function stoppedHere(here: ServedHere, stop: StopHere | undefined): string {
  const keepsServing = (why: string) => `This computer's station still serves it${why}. To stop it: ${DELETE_ITS_LINE(here.projectsFile, here.kitchenName)}; ${READS_IT_AGAIN} (${DOC}).`;
  if (stop === undefined) return keepsServing("");
  const stopped = stop();
  if ("refus" in stopped) return keepsServing(` (${stopped.refus})`);
  return `This computer's station no longer serves it: no cook starts again for it. Its clone (${here.clone}), its state (${here.state}) and the station's log are kept.`;
}

export function holdRemovals(options: {
  chemin: string;
  retirer(name: string): string | undefined;
}) {
  const REMAINS = "Its terminals open here are stopped; nothing else in its folder on this workstation is touched — a brigade plugin you installed yourself stays.";

  return {
    etat({ nom: name }: Project, where: WhereServed): Removal {
      const served = where.here === undefined ? [] : ["This computer's station serves it: you are asked whether to stop serving it here too."];
      const elsewhere = where.elsewhere.map(({ nom: station }) => `${station} serves it: removing it here does not stop it there, and the app says how to.`);
      return {
        projet: name,
        titre: "Remove this project from the app",
        retirer: { libelle: REMOVE, lignes: [`“${REMOVE}” takes “${name}” off the bar and out of ${options.chemin}.`, ...served, ...elsewhere, REMAINS] },
        ...(where.here === undefined ? {} : { stopHere: `Yes, remove “${name}” and stop serving it here`, appOnly: `Yes, remove “${name}” from the app only` }),
      };
    },

    retirerDeLApp(project: Project, where: WhereServed, stop?: StopHere): { avis: Opinion } | { refus: string } {
      const { nom: name } = project;
      const refusal = options.retirer(name);
      if (refusal !== undefined) return { refus: `Not removed — ${refusal}` };
      const here = where.here === undefined ? [] : [stoppedHere(where.here, stop)];
      return { avis: { titre: `“${name}” is removed from the app.`, lignes: [...here, ...whereItStays(name, where)] } };
    },
  };
}
