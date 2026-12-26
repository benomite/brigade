// Ce que `claude` reçoit pour le second d'une carte : le rôle de la carte, et des réglages qui portent son crochet
// de garde (guard.ts) et ce qui lui dit sa carte — son numéro et son dépôt. Rien n'est lancé ici : les arguments
// sont ceux du moteur (engine/claude.ts).
import { join, sep } from "node:path";
import { cite1 } from "../../../../runtime/src/shared/second/hook-of-the-file.ts";
import type { Hooks } from "../../../../runtime/src/shared/second/launch.ts";
export const ROLE_OF_CARD = join(import.meta.dirname, "role.md");
const DELAY_OF_HOOK_S = 10;

export function hooksOfCard(options: { node: string; depot: string; numero: number; ticketStore?: "github" | "gitlab"; script?: string; separateur?: string }): Hooks {
  const separator = options.separateur ?? sep;
  const script = options.script ?? join(import.meta.dirname, "guard.ts");
  const command = (mode: string) => [options.node, script, mode, options.depot, String(options.numero), ...(options.ticketStore === "gitlab" ? ["gitlab"] : [])].map((word) => cite1(word, separator)).join(" ");
  return {
    SessionStart: [{ matcher: "startup|resume|compact", hooks: [{ type: "command", command: command("context"), timeout: DELAY_OF_HOOK_S }] }],
    PreToolUse: [{ matcher: "Bash|Edit|Write|MultiEdit|NotebookEdit", hooks: [{ type: "command", command: command("guard"), timeout: DELAY_OF_HOOK_S }] }],
  };
}
