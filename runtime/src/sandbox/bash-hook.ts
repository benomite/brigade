import { REFUSAL_INSTRUCTION, isACheck, aimsAtACheck } from "./index.ts";

const declared = process.argv.slice(2).map(decodeURIComponent);
let entry = "";
process.stdin.setEncoding("utf8");
process.stdin.on("data", (piece) => (entry += piece));
process.stdin.on("end", () => {
  let command: unknown;
  try {
    command = (JSON.parse(entry) as { tool_input?: { command?: unknown } }).tool_input?.command;
  } catch {
    return;
  }
  if (typeof command !== "string") return;
  const output = (decision: object) => process.stdout.write(JSON.stringify({ hookSpecificOutput: { hookEventName: "PreToolUse", ...decision } }));
  if (isACheck(command, declared)) output({ permissionDecision: "allow", permissionDecisionReason: "commande de vérification du projet" });
  else if (aimsAtACheck(command, declared)) output({ permissionDecision: "deny", permissionDecisionReason: REFUSAL_INSTRUCTION, additionalContext: REFUSAL_INSTRUCTION });
  else output({ additionalContext: REFUSAL_INSTRUCTION });
});
