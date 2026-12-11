// La démo de l'accueil dont la création échoue pour une cause que se reconnecter ne répare pas (#5623) : la raison, sans « Sign in to GitHub ».
import { demoRefusee } from "./demo-echec-commun.ts";

export const ecran = demoRefusee("L'offre de démo qui échoue pour une cause que se reconnecter ne répare pas : la raison, sans « Sign in to GitHub » (#5623)", {
  state: "failed",
  reason: "GitHub could not be reached to create the demo: check your internet connection, then choose Create the demo again.",
});
