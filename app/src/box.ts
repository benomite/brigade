// Ce que l'app dit d'une lecture : ses sorties ou son échec, rendues mot pour mot. L'app ne lance rien du runtime
// que la cuisine (`runtime/src/kitchen/main.ts`) : ces lectures viennent de GitHub (board/rail.ts).
import type { PauseOfReads } from "./board/read.ts";
import type { ImagesShare } from "../../runtime/src/shared/design/decisions.ts";
export type Output = { commande: string; texte: string };
// `atteinte` : la station a été jointe et la commande a échoué ou n'a rien rendu ; fausse : rien ne le prouve (commande non lancée, ou arrêtée sans dire jusqu'où).
// `cas` : toujours nul, la lecture de GitHub ne dit aucun refus. `duTableau` : la lecture du projet sur GitHub (board/rail.ts) a échoué, `erreur` en est la raison.
export type Failure = { erreur: string; atteinte: boolean; cas: null; duTableau?: true; pasPublie?: true; horsLigne?: true; pause?: PauseOfReads };
// `a` : l'instant où la lecture a fini. Une lecture a des sorties, ou une
// erreur — jamais les deux.
export type Reading = { projet: string; demande: number; a: string } & ({ sorties: Output[]; mainVerte?: { etat: "green" | "checking" | "red" | null; luLe: string }; imagesDesRevues?: ImagesShare } | Failure);

// La station de cet ordinateur : le `node` qui la joue, le dossier du runtime et le répertoire de la
// station (`BRIGADE_STATION_DIR`) — ceux avec lesquels l'app la lance (workstation/station.ts).
export type Locale = { node: string; runtime: string; racine: string; env: Record<string, string | undefined> };
export type Kitchen = { locale: Locale };
export const PROPOSES = "proposed as a pull request — it applies once merged";
