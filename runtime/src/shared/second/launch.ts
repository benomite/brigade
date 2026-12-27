// Ce que `claude` reçoit quand l'onglet Second le lance (terminals.ts) : le rôle du second, ajouté à son prompt système, et les
// réglages de ce lancement. Le rôle n'est pas un message de la conversation : une compaction ne le résume pas, et `claude --continue`
// le reçoit comme une session neuve. C'est un fichier du runtime (`role.md`, à côté de ce module), la seule source du rôle pour l'app, qui le porte avec son `runtime/src/`
// (packaging/construire.ts et packaging/windows.ts), et pour la station (docs/runtime/the-station-second.md) : `claude` le lit lui-même (`--append-system-prompt-file`) : son texte ne
// passe pas par la ligne de commande, où un `claude.cmd` sous Windows ne reçoit aucun argument sur plusieurs lignes (`ligneDeCmd`).
// Les réglages (`--settings`) sont donnés sur la ligne de commande : rien n'est écrit dans le `.claude/` du projet, ni dans aucun
// fichier qu'une autre session lirait. Un `claude` lancé dans le même dossier hors de l'onglet Second n'a ni le rôle, ni ces crochets.
import { fileURLToPath } from "node:url";
export const ROLE_OF_SECOND = fileURLToPath(new URL("./role.md", import.meta.url));

// Les crochets de `claude`, par événement (`UserPromptSubmit`, `PreToolUse`, `Stop`, `SessionStart`…).
export type Hook = { matcher?: string; hooks: { type: "command"; command: string; timeout?: number }[] };
export type Hooks = Record<string, Hook[]>;
export type SettingsOfSecond = { hooks?: Hooks };

// Les réglages d'un lancement du second : les crochets de chaque part réunis, événement par événement, dans
// l'ordre donné — `claude` ne prend qu'un `--settings`.
export function settingsOfSecond(...parts: readonly Hooks[]): SettingsOfSecond {
  const hooks: Hooks = {};
  for (const part of parts) for (const [event, hookFiles] of Object.entries(part)) hooks[event] = [...(hooks[event] ?? []), ...hookFiles];
  return Object.keys(hooks).length === 0 ? {} : { hooks };
}
export type SecondTurn = { role: string; settings: SettingsOfSecond };
