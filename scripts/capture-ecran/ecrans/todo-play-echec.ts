// La carte « play the build » dont le lancement a échoué (#6629) : une ligne dit pourquoi, le bouton devient « Try again ».
import { ecranDeLaCarteJouer } from "./todo-play-commun.ts";

export const ecran = ecranDeLaCarteJouer({
  dit: "La carte « play the build » en échec : la raison en une ligne, « Try again » (#6629)",
  etapes: [{ cliquer: '.carte-de-jeu [data-geste="jouer"]' }],
  lancement: { launched: false, reason: "the Play command exited with code 1" },
});
