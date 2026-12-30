// La carte « play the build » après le lancement (#6629) : « Launched. Play, then answer below. » et le champ de réponse.
import { ecranDeLaCarteJouer } from "./todo-play-commun.ts";

export const ecran = ecranDeLaCarteJouer({
  dit: "La carte « play the build » après le lancement : « Launched. Play, then answer below. » (#6629)",
  etapes: [{ cliquer: '.carte-de-jeu [data-geste="jouer"]' }],
  lancement: { launched: true },
});
