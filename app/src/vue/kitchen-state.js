// @ts-check
// Ce qu'une station dit du projet qu'on lui a confié, et le ton de sa pastille.
/** @param {import("../projects/projects.ts").StationOfProject["etat"]} state */
export function kitchenState(state) {
  if (state === "servi") return { dit: "served", ton: "vert" };
  if (state === "refuse") return { dit: "refused", ton: "rouge" };
  if (state === "a-autoriser") return { dit: "waiting for your authorization on GitHub", ton: "jaune" };
  return { dit: state === "en-preparation" ? "being prepared" : "not read yet", ton: "gris" };
}
