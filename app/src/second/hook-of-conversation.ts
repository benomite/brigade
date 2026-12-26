// The hooks of the second for the conversation channel (conversation.ts), as the launch settings of the Second tab declare them
// (launch.ts, `--settings`): `UserPromptSubmit` publishes the chef's message and gives what was said elsewhere; `Stop` publishes the
// answer. Like hook-of-the-file.ts, this module reads nothing: only Node is imported.
import { join, sep } from "node:path";
import { cite1, type Target } from "../../../runtime/src/shared/second/hook-of-the-file.ts";
import type { Hooks } from "../../../runtime/src/shared/second/launch.ts";

// A prompt hook waits the claim's settle time (2 s) and a few calls to GitHub.
const DELAY_OF_PROMPT_S = 60;
const DELAY_OF_STOP_S = 45;

export function hooksOfConversation(options: { node: string; gh: string; cible: Target; script?: string; separateur?: string }): Hooks {
  const separator = options.separateur ?? sep;
  const script = options.script ?? join(import.meta.dirname, "conversation.ts");
  const command = (mode: string) => [options.node, script, mode, options.cible.nom, options.cible.depot ?? "", options.gh].map((word) => cite1(word, separator)).join(" ");
  return {
    UserPromptSubmit: [{ hooks: [{ type: "command", command: command("prompt"), timeout: DELAY_OF_PROMPT_S }] }],
    Stop: [{ hooks: [{ type: "command", command: command("stop"), timeout: DELAY_OF_STOP_S }] }],
  };
}
