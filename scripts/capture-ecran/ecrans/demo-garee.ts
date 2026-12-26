// #5637: the demo of Home, created, whose ticket the kitchen parked after its third failed take: the card says what failed, in the
// kitchen's words, then what happens next, and offers to add one's own project.
import type { Donnees, Ecran } from "./commun.ts";
import { demoRefusee } from "./demo-echec-commun.ts";

// The demo offer clicked, `creerLaDemo` answering `creee`, then the demo followed: what `suivreLaDemo` answers, and what the app sends.
export function demoSuivie(dit: string, creee: unknown, suivie: unknown, envois: Donnees["envois"] = {}): Ecran {
  const demo = demoRefusee(dit, creee);
  return { ...demo, donnees: () => ({ ...demo.donnees(), reponses: { ...demo.donnees().reponses, suivreLaDemo: suivie }, envois }) };
}

export const ecran = demoSuivie(
  "The demo whose ticket the kitchen parked: what failed, what happens next, and « or add your own project » (#5637)",
  { state: "ready", project: "brigade-demo", repository: "chef/brigade-demo", base: "main", reused: false, issue: { url: "https://github.com/chef/brigade-demo/issues/1", opened: true } },
  { state: "followed", step: "queued", stopped: { kind: "parked", who: "the supervisor", why: "its take failed 3 times. Last reason: the kitchen could not create the ticket's worktree: fatal: not a git repository" } },
);
