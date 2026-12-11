// La démo de l'accueil, sans projet, dont la création est refusée parce que la connexion GitHub de ce PC n'a pas le droit `workflow` (#5623) : la raison
// en clair, et « Sign in to GitHub », le geste dans l'app, à côté de « Create the demo ».
import { demoRefusee } from "./demo-echec-commun.ts";

export const ecran = demoRefusee("L'offre de démo refusée faute du droit `workflow` : la raison et « Sign in to GitHub » dans l'app (#5623)", {
  state: "failed",
  reason: "GitHub refused to publish the demo: this computer's GitHub sign-in lacks the workflow permission. Choose Sign in to GitHub in the app, then Create the demo again.",
  signIn: true,
});
