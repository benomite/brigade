import { SANDBOX_DECLARATION } from "./declaration.ts";
import { isACheck } from "./verification.ts";
import { TOOLS_DECLARATION, readTools } from "../shared/tools-declaration.ts";

export const GATES_SCRIPT = ".claude/brigade/gates.sh";

const SHELL_WORDS = new Set(["echo", "printf", "exit", "return", "set", "cd", "export", "local", "read", "test", "true", "false", "source", "unset", "shift", "trap", "wait", "declare", "readonly", "[", "[["]);
const OPENS_EVERYTHING = new Set(["sh", "bash", "zsh", "dash", "env", "eval", "exec", "xargs", "sudo", "command", "builtin", "rm", "curl", "wget", "ssh", "scp", "nc", "git"]);
const OPENERS = new Set(["if", "then", "else", "elif", "while", "until", "do", "!"]);
const BLOCK_HEADS = new Set(["for", "case", "select", "function", "fi", "done", "esac", "in"]);
const PROGRAM = /^(\.\/)?[A-Za-z0-9_][\w.\/+-]*$/;
const ASSIGNMENT = /^[A-Za-z_]\w*=/;
const FUNCTION_DEFINITION = /^\s*(?:function\s+)?([A-Za-z_]\w*)\s*\(\)/;

const programOf = (piece: string): string | null => {
  const words = piece.trim().split(/\s+/).filter((word) => !ASSIGNMENT.test(word));
  while (OPENERS.has(words[0] ?? "")) words.shift();
  const first = words[0] ?? "";
  return BLOCK_HEADS.has(first) || SHELL_WORDS.has(first) || OPENS_EVERYTHING.has(first) || !PROGRAM.test(first) ? null : first;
};

const programsOf = (script: string): string[] => {
  const own = new Set(script.split("\n").map((line) => FUNCTION_DEFINITION.exec(line)?.[1]).filter((name): name is string => name !== undefined));
  const lines = script.split("\n").filter((line) => !line.trim().startsWith("#"));
  return lines.flatMap((line) => line.split(/&&|\|\||[;|(`]|\$\(/).map(programOf)).filter((program): program is string => program !== null && !own.has(program));
};

export function projectDeclaration(read: (file: string) => string | null): string | null {
  const declared = read(SANDBOX_DECLARATION);
  if (declared !== null) return declared;
  const gates = read(GATES_SCRIPT);
  if (gates === null) return null;
  const tools = readTools(read(TOOLS_DECLARATION) ?? "{}").tools.map((tool) => tool.command);
  const verification = [...new Set([GATES_SCRIPT, ...tools, ...programsOf(gates)])].filter((entry) => isACheck(entry, [entry]));
  return JSON.stringify({ verification });
}
