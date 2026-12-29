// @ts-check
import { clickable, created } from "../components/element/element.js";

/**
 * @param {Document} document
 * @param {{ place: HTMLElement, welcome: HTMLElement, brigade: { avisDeFondVu?: () => unknown } }} env
 */
export function holdTheBackgroundNotice(document, { place, welcome, brigade }) {
  let seenAfterWelcome = false;
  let marked = false;
  const markSeen = () => {
    if (!marked) {
      marked = true;
      void brigade.avisDeFondVu?.();
    }
  };
  return {
    markSeenAfterWelcome: () => seenAfterWelcome && markSeen(),
    show(/** @type {{ title: string, body: string } | undefined} */ notice) {
      if (notice === undefined || !place.hidden) return;
      const title = created(document, "strong", notice.title + ". ");
      const close = Object.assign(
        clickable(document, "OK", () => {
          markSeen();
          place.replaceChildren();
          place.hidden = true;
        }),
        { type: "button" },
      );
      place.replaceChildren(title, notice.body, " ", close);
      place.hidden = false;
      if (welcome.hidden) markSeen();
      else seenAfterWelcome = true;
    },
  };
}
