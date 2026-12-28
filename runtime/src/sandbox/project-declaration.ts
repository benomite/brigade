import { SANDBOX_DECLARATION } from "./declaration.ts";
import { isACheck } from "./verification.ts";
import { TOOLS_DECLARATION, readTools, programsOf } from "../shared/index.ts";

export const GATES_SCRIPT = ".claude/brigade/gates.sh";

type Read = (file: string) => Promise<string | null>;

export async function readProjectDeclaration(read: Read) {
  const declared = await read(SANDBOX_DECLARATION);
  const gates = await read(GATES_SCRIPT);
  if (declared !== null || gates === null) return declared;
  const tools = readTools((await read(TOOLS_DECLARATION)) ?? "{}").tools;
  const commands = [GATES_SCRIPT, ...tools.map((tool) => tool.command), ...programsOf(gates)];
  return JSON.stringify({ verification: [...new Set(commands)].filter((entry) => isACheck(entry, [entry])) });
}
