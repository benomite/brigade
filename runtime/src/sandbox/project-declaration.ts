import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { SANDBOX_DECLARATION } from "./declaration.ts";
import { isACheck } from "./verification.ts";
import { TOOLS_DECLARATION, readTools } from "../shared/tools-declaration.ts";

export const GATES_SCRIPT = ".claude/brigade/gates.sh";

const NOT_A_PROJECT_PROGRAM = /^(\[\[?|echo|printf|exit|return|set|cd|export|local|read|test|true|false|source|unset|shift|trap|wait|declare|readonly|for|case|select|function|fi|done|esac|in|sh|bash|zsh|dash|env|eval|exec|xargs|sudo|command|builtin|rm|curl|wget|ssh|scp|nc|git)$/;
const LEADING = /^\s*((if|then|else|elif|while|until|do|!|\w+=\S*)\s+)*/;

const programsOf = (script: string): string[] => {
  const own = [...script.matchAll(/^\s*(?:function\s+)?(\w+)\s*\(\)/gm)].map((definition) => definition[1]);
  return script
    .split(/\n|&&|\|\||[;|(`]|\$\(/)
    .map((piece) => piece.replace(LEADING, "").split(/\s/)[0] ?? "")
    .filter((program) => /^(\.\/)?\w[\w.\/+-]*$/.test(program) && !NOT_A_PROJECT_PROGRAM.test(program) && !own.includes(program));
};

export function projectDeclaration(read: (file: string) => string | null): string | null {
  const declared = read(SANDBOX_DECLARATION);
  const gates = read(GATES_SCRIPT);
  if (declared !== null || gates === null) return declared;
  const tools = readTools(read(TOOLS_DECLARATION) ?? "{}").tools.map((tool) => tool.command);
  const verification = [...new Set([GATES_SCRIPT, ...tools, ...programsOf(gates)])].filter((entry) => isACheck(entry, [entry]));
  return JSON.stringify({ verification });
}

export const worktreeDeclaration = (worktree: string) => projectDeclaration((file) => existsSync(join(worktree, file)) ? readFileSync(join(worktree, file), "utf8") : null);
