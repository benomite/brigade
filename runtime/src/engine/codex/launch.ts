import { DENIED_COMMANDS } from "../engine.ts";
import { TRUSTED_TEXT_ONLY } from "../../shared/index.ts";

export const KEY_VARIABLES = ["OPENAI_API_KEY", "CODEX_API_KEY"];

const refused = (command: string) => {
  const words = command.split(/\s+/);
  return `prefix_rule(pattern=[${words.map((word) => JSON.stringify(word)).join(", ")}], decision="forbidden", justification="Brigade does this itself", match=[[${[...words, "x"].map((word) => JSON.stringify(word)).join(", ")}]])`;
};

export const rulesFile = (denied: readonly string[] = DENIED_COMMANDS): string => denied.map(refused).join("\n") + "\n";

export function argumentsCodex(calibration: { model: string; effort: string }, write: boolean, session?: string, provider: string[] = []): string[] {
  return [
    "exec", ...(session === undefined ? [] : ["resume", session]), "--json", "--skip-git-repo-check",
    "--model", calibration.model, "-c", `model_reasoning_effort=${JSON.stringify(calibration.effort)}`,
    "--sandbox", write ? "danger-full-access" : "read-only",
    "-c", 'approval_policy="never"',
    ...provider,
    ...TRUSTED_TEXT_ONLY,
    "-",
  ];
}

export function codexEnvironment(env: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  return Object.fromEntries(Object.entries(env).filter(([name]) => !name.startsWith("BRIGADE_") && !KEY_VARIABLES.includes(name)));
}
