import type { UpdateState, Outcome } from "./state.ts";

const two = (count: number) => String(count).padStart(2, "0");

export const plainTime = (instant: string): string => `${two(new Date(instant).getHours())} h ${two(new Date(instant).getMinutes())}`;

export function sayOutcome(issue: Outcome): string {
  if (issue.quoi === "passee") return `passée en version ${issue.version} à ${plainTime(issue.le)}`;
  const head = `mise à jour vers la version ${issue.visee} ratée à ${plainTime(issue.le)} : ${issue.motif}`;
  return issue.retour === null ? `${head} — revenue en version ${issue.restauree} ; ${issue.visee} n'est pas réessayée, la suivante le sera` : `${head} — le retour en version ${issue.restauree} a échoué aussi : ${issue.retour}`;
}

export function describeUpdateState(state: UpdateState | null): string[] {
  if (state === null) return ["mise à jour : aucun passage encore"];
  return [
    state.installee === null ? "installée   aucune version (le paquet n'est pas installé tout à fait)" : `installée   ${state.installee}`,
    `publiée     ${state.disponible ?? "aucune version lue"}`,
    `gel         ${state.gelee ? "oui — aucune nouvelle version n'est installée" : "non — la station suit les versions publiées"}`,
    `vérifiée    ${state.verifieeLe}${state.verification === null ? "" : ` — ${state.verification}`}`,
    ...(state.retenue === null ? [] : [`retenue     ${state.retenue}`]),
    ...(state.ratees.length === 0 ? [] : [`ratées      ${state.ratees.join(", ")}`]),
    `dernière    ${state.derniere === null ? "aucune mise à jour encore" : sayOutcome(state.derniere)}`,
  ];
}
