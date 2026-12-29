// @ts-check
import { lineOfAlert } from "../stations/line-of-alert.js";

/**
 * @param {{ document: any, alertOfKitchen: HTMLElement, open: () => void }} where
 * @param {{ acces?: any, clone?: any, refus?: any, worktree?: { acces?: any } | null } | undefined} seenOne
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
