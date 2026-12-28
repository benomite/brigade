// @ts-check
import { lineOfAlert } from "../stations/line-of-alert.js";

// La ligne d'alerte de Rail, d'après les derniers faits du projet — rien tant que sa box ne répond pas — et ce que la station publie
// de l'accès à son dépôt et de son refus (projets/demande.ts) ; elle ouvre Stations, qui le détaille.
/**
 * @param {{ document: any, alertOfKitchen: HTMLElement, open: () => void }} where
 * @param {{ acces?: any, clone?: any, refus?: any, worktree?: { acces?: any } | null } | undefined} seenOne ce que la station lit du projet
 */
export function setCooking({ document, alertOfKitchen, open }, seenOne) {
  const alert = lineOfAlert(document, {
    refusee: false,
    acces: seenOne?.acces ?? seenOne?.worktree?.acces ?? null,
    clone: seenOne?.clone ?? null,
    refus: seenOne?.refus ?? null,
    ouvrir: open,
  });
  alertOfKitchen.hidden = alert === null;
  alertOfKitchen.replaceChildren(...(alert === null ? [] : [alert]));
}
