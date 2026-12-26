import type { EtatMiseAJour, Issue } from "./etat.ts";

const deux = (nombre: number) => String(nombre).padStart(2, "0");

export const heureEnClair = (instant: string): string => `${deux(new Date(instant).getHours())} h ${deux(new Date(instant).getMinutes())}`;

export function direIssue(issue: Issue): string {
  if (issue.quoi === "passee") return `passée en version ${issue.version} à ${heureEnClair(issue.le)}`;
  const tete = `mise à jour vers la version ${issue.visee} ratée à ${heureEnClair(issue.le)} : ${issue.motif}`;
  return issue.retour === null ? `${tete} — revenue en version ${issue.restauree} ; ${issue.visee} n'est pas réessayée, la suivante le sera` : `${tete} — le retour en version ${issue.restauree} a échoué aussi : ${issue.retour}`;
}

export function decrireEtatMiseAJour(etat: EtatMiseAJour | null): string[] {
  if (etat === null) return ["mise à jour : aucun passage encore"];
  return [
    etat.installee === null ? "installée   aucune version (le paquet n'est pas installé tout à fait)" : `installée   ${etat.installee}`,
    `publiée     ${etat.disponible ?? "aucune version lue"}`,
    `gel         ${etat.gelee ? "oui — aucune nouvelle version n'est installée" : "non — la station suit les versions publiées"}`,
    `vérifiée    ${etat.verifieeLe}${etat.verification === null ? "" : ` — ${etat.verification}`}`,
    ...(etat.retenue === null ? [] : [`retenue     ${etat.retenue}`]),
    ...(etat.ratees.length === 0 ? [] : [`ratées      ${etat.ratees.join(", ")}`]),
    `dernière    ${etat.derniere === null ? "aucune mise à jour encore" : direIssue(etat.derniere)}`,
  ];
}
