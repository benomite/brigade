// #5644: the first launch on a Mac, the window of the installed app: the line at the top says what runs in the background and why,
// before macOS announces "App Background Activity". The text is the one of station-background/notice.ts.
import { NOTICE_BODY, NOTICE_TITLE } from "../../../app/src/station-background/notice.ts";
import { type Ecran } from "./commun.ts";
import { ecran as installee } from "./tous-les-projets-installee.ts";

export const ecran: Ecran = {
  ...installee,
  dit: "The first launch on a Mac: the line at the top of the window says what runs in the background, and that macOS will announce it (#5644)",
  donnees: () => {
    const { reponses, ...reste } = installee.donnees();
    return { ...reste, reponses: { ...reponses, avisDeFond: { title: NOTICE_TITLE, body: NOTICE_BODY } } };
  },
};
