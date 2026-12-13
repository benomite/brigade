// #5644: the real first launch on a Mac, no project yet: the welcome sheet is open, and the line that says what runs in
// the background sits over it, at the top, not covered.
import { NOTICE_BODY, NOTICE_TITLE } from "../../../app/src/station-background/notice.ts";
import { type Ecran } from "./commun.ts";
import { ecran as bienvenue } from "./bienvenue.ts";

export const ecran: Ecran = {
  ...bienvenue,
  dit: "The first launch on a Mac, no project, the welcome open: the background line sits over the welcome, not covered (#5644)",
  donnees: () => {
    const { reponses, ...reste } = bienvenue.donnees();
    return { ...reste, reponses: { ...reponses, avisDeFond: { title: NOTICE_TITLE, body: NOTICE_BODY } } };
  },
};
