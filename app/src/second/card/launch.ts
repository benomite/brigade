// Ce que `claude` reçoit pour le second d'une carte (#5401) : le rôle de la carte, et des réglages qui portent son crochet
// de garde (guard.ts) et ce qui lui dit sa carte — son numéro et son dépôt. Rien n'est lancé ici : le lancement passe ces
// arguments à `claude`, comme pour le second du projet (../launch.ts, dont `settingsOfSecond` est repris).
import { join, sep } from "node:path";
import { cite1 } from "../hook-of-the-file.ts";
import { argumentsOfSecond, settingsOfSecond, type Hooks } from "../launch.ts";

export const ROLE_OF_CARD = join(import.meta.dirname, "role.md");
const DELAY_OF_HOOK_S = 10;

export function hooksOfCard(options: { node: string; depot: string; numero: number; script?: string; separateur?: string }): Hooks {
  const separator = options.separateur ?? sep;
  const script = options.script ?? join(import.meta.dirname, "guard.ts");
  const command = (mode: string) => [options.node, script, mode, options.depot, String(options.numero)].map((word) => cite1(word, separator)).join(" ");
  return {
    SessionStart: [{ matcher: "startup|resume|compact", hooks: [{ type: "command", command: command("context"), timeout: DELAY_OF_HOOK_S }] }],
    PreToolUse: [{ matcher: "Bash|Edit|Write|MultiEdit|NotebookEdit", hooks: [{ type: "command", command: command("guard"), timeout: DELAY_OF_HOOK_S }] }],
  };
}

// Les arguments de `claude` pour le second d'une carte ; `others` : les crochets du second du projet qu'il garde (la file, le parking).
export function argumentsOfCard(options: { node: string; depot: string; numero: number; reprise: boolean; others?: readonly Hooks[]; script?: string; separateur?: string }): string[] {
  return argumentsOfSecond({ reprise: options.reprise, role: ROLE_OF_CARD, reglages: settingsOfSecond(hooksOfCard(options), ...(options.others ?? [])) });
}
