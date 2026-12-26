import { REFUSAL_INSTRUCTION, isACheck, aimsAtACheck } from "./index.ts";

const declarees = process.argv.slice(2).map(decodeURIComponent);
let entree = "";
process.stdin.setEncoding("utf8");
process.stdin.on("data", (morceau) => (entree += morceau));
process.stdin.on("end", () => {
  let commande: unknown;
  try {
    commande = (JSON.parse(entree) as { tool_input?: { command?: unknown } }).tool_input?.command;
  } catch {
    return;
  }
  if (typeof commande !== "string") return;
  const sortie = (decision: object) => process.stdout.write(JSON.stringify({ hookSpecificOutput: { hookEventName: "PreToolUse", ...decision } }));
  if (isACheck(commande, declarees)) sortie({ permissionDecision: "allow", permissionDecisionReason: "commande de vérification du projet" });
  else if (aimsAtACheck(commande, declarees)) sortie({ permissionDecision: "deny", permissionDecisionReason: REFUSAL_INSTRUCTION, additionalContext: REFUSAL_INSTRUCTION });
  else sortie({ additionalContext: REFUSAL_INSTRUCTION });
});
