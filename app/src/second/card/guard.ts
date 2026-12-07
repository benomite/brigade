// Le crochet `PreToolUse` du second d'une carte (#5401) : il refuse, avec le motif, tout ce qui écrit ailleurs que sur
// l'issue de la carte — un `gh` qui écrit sur une autre issue ou PR, un `git` qui pousse ou change le code, un outil
// d'édition de fichier — et laisse tout lire. `node guard.ts guard <depot> <n>` lit l'appel d'outil de `claude` sur
// l'entrée standard ; `node guard.ts context <depot> <n>` rend, à l'ouverture de la session, ce qui dit au second sa carte.
// Le crochet est un garde-fou, pas une cellule : il lit la commande, il ne l'exécute pas.
import { EVENT } from "../hook-of-the-file.ts";

export type Card = { depot: string; numero: number };
export type Verdict = { ok: true } | { ok: false; motif: string };

const EDIT_TOOLS = new Set(["Edit", "Write", "MultiEdit", "NotebookEdit"]);
// Les verbes de `gh` qui écrivent, quel que soit le groupe (`issue`, `pr`, `label`, `release`…).
const GH_WRITES = new Set(["comment", "edit", "close", "reopen", "lock", "unlock", "transfer", "delete", "pin", "unpin", "create", "merge", "review", "ready", "develop", "clone", "rename", "archive", "set-default"]);
// Les sous-commandes de `git` qui ne changent ni le code ni le dépôt distant.
const GIT_READS = new Set(["status", "log", "diff", "show", "blame", "grep", "ls-files", "ls-tree", "rev-parse", "rev-list", "describe", "cat-file", "shortlog", "fetch", "help", "version"]);
const GIT_OPTIONS_WITH_VALUE = new Set(["-C", "-c", "--git-dir", "--work-tree", "--namespace"]);

// Les commandes simples d'une ligne de shell, découpées en mots, sans lire les mots cités comme des séparateurs.
export function simpleCommands(line: string): string[][] {
  const commands: string[][] = [];
  let words: string[] = [];
  let word = "";
  let started = false;
  let quote = "";
  const endWord = () => { if (started) words.push(word); word = ""; started = false; };
  const endCommand = () => { endWord(); if (words.length > 0) commands.push(words); words = []; };
  for (let i = 0; i < line.length; i++) {
    const c = line.charAt(i);
    if (quote) {
      if (c === quote) quote = "";
      else if (c === "\\" && quote === '"' && i + 1 < line.length) word += line[++i];
      else word += c;
    } else if (c === "'" || c === '"') { quote = c; started = true; }
    else if (c === "\\" && i + 1 < line.length) { word += line[++i]; started = true; }
    else if (/\s/.test(c) && c !== "\n") endWord();
    else if (";|&\n()`".includes(c)) endCommand();
    else { word += c; started = true; }
  }
  endCommand();
  return commands;
}

const ownNumber = (value: string, card: Card): boolean => {
  const url = /^https:\/\/github\.com\/([^/]+\/[^/]+)\/(?:issues|pull)\/(\d+)\/?$/.exec(value);
  if (url) return (url[1] ?? "").toLowerCase() === card.depot.toLowerCase() && Number(url[2]) === card.numero;
  return value.replace(/^#/, "") === String(card.numero);
};
const denied = (motif: string): Verdict => ({ ok: false, motif });
const OTHER = (card: Card) => `this conversation is the second of card #${card.numero} of ${card.depot}: it writes on that issue only`;

function optionRepo(words: string[]): string | undefined {
  for (let i = 0; i < words.length; i++) {
    const word = words[i] ?? "";
    if (word === "-R" || word === "--repo") return words[i + 1];
    if (word.startsWith("--repo=")) return word.slice(7);
  }
}

function ghVerdict(words: string[], card: Card): Verdict {
  const repo = optionRepo(words);
  const positional = words.slice(1).filter((word, i, all) => !word.startsWith("-") && !["-R", "--repo", "-X", "--method"].includes(all[i - 1] ?? ""));
  if (positional[0] === "api") return apiVerdict(words, card, repo);
  const verb = positional[1];
  if (verb === undefined || !GH_WRITES.has(verb)) return { ok: true };
  if (repo !== undefined && repo.toLowerCase() !== card.depot.toLowerCase()) return denied(`gh ${positional[0]} ${verb} on ${repo}: ${OTHER(card)}`);
  const target = positional[2];
  if (["issue", "pr"].includes(positional[0] ?? "") && target !== undefined && ownNumber(target, card)) return { ok: true };
  return denied(`gh ${positional[0]} ${verb}${target === undefined ? "" : ` ${target}`}: ${OTHER(card)}`);
}

function apiVerdict(words: string[], card: Card, repo: string | undefined): Verdict {
  const args = words.slice(1);
  const method = args.find((word, i) => args[i - 1] === "-X" || args[i - 1] === "--method")?.toUpperCase() ?? args.find((word) => word.startsWith("--method="))?.slice(9).toUpperCase();
  const sends = args.some((word) => ["-f", "-F", "--field", "--raw-field", "--input"].includes(word) || /^--(?:raw-)?field=|^--input=/.test(word));
  const path = args.find((word, i) => !word.startsWith("-") && word !== "api" && !["-X", "--method", "-H", "--header", "-f", "-F", "--field", "--raw-field", "--input", "--jq", "-q", "--template", "-t"].includes(args[i - 1] ?? "")) ?? "";
  if (path === "graphql") return args.some((word) => /\bmutation\b/.test(word)) ? denied(`gh api graphql mutation: ${OTHER(card)}`) : { ok: true };
  if ((method === undefined || method === "GET") && !sends) return { ok: true };
  if (repo !== undefined && repo.toLowerCase() !== card.depot.toLowerCase()) return denied(`gh api ${method ?? "POST"} on ${repo}: ${OTHER(card)}`);
  const own = new RegExp(`^/?repos/${card.depot.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}/(?:issues|pulls)/${card.numero}(?:/|$)`, "i").test(path);
  return own ? { ok: true } : denied(`gh api ${method ?? "POST"} ${path}: ${OTHER(card)}`);
}

function gitVerdict(words: string[]): Verdict {
  let i = 1;
  while (i < words.length && (words[i] ?? "").startsWith("-")) i += GIT_OPTIONS_WITH_VALUE.has(words[i] ?? "") ? 2 : 1;
  const sub = words[i];
  if (sub === undefined || GIT_READS.has(sub)) return { ok: true };
  return denied(`git ${sub}: the card's second pushes nothing and changes no code`);
}

export function verdictOfCall(call: { tool_name?: string; tool_input?: { command?: unknown } }, card: Card): Verdict {
  if (call.tool_name !== undefined && EDIT_TOOLS.has(call.tool_name)) return denied(`${call.tool_name}: the card's second writes no code and edits no file`);
  if (call.tool_name !== "Bash" || typeof call.tool_input?.command !== "string") return { ok: true };
  for (const words of simpleCommands(call.tool_input.command)) {
    const start = words.findIndex((word) => !/^\w+=/.test(word));
    const command = words.slice(start < 0 ? words.length : start);
    const verdict = command[0] === "gh" ? ghVerdict(command, card) : command[0] === "git" ? gitVerdict(command) : { ok: true as const };
    if (!verdict.ok) return verdict;
  }
  return { ok: true };
}

// Ce que le second lit à l'ouverture de sa session : sa carte, et ce qu'il peut en faire.
export function contextOfCard(card: Card): string {
  return `You are the second of card #${card.numero} of ${card.depot} (https://github.com/${card.depot}/issues/${card.numero}). The card is \`${card.depot}#${card.numero}\`; \`gh issue view ${card.numero} --repo ${card.depot} --comments\` reads it. A hook of the app refuses any write on another issue or pull request, any push, any change of code.`;
}

if (import.meta.main) {
  const [mode, depot = "", numero = ""] = process.argv.slice(2);
  const card: Card = { depot, numero: Number(numero) };
  if (mode === "context") {
    process.stdout.write(`${JSON.stringify({ hookSpecificOutput: { hookEventName: EVENT, additionalContext: contextOfCard(card) } })}\n`);
  } else if (mode === "guard") {
    let input = "";
    for await (const chunk of process.stdin) input += chunk;
    let verdict: Verdict;
    try { verdict = verdictOfCall(JSON.parse(input), card); } catch { verdict = denied("the call could not be read"); }
    if (!verdict.ok) process.stdout.write(`${JSON.stringify({ hookSpecificOutput: { hookEventName: "PreToolUse", permissionDecision: "deny", permissionDecisionReason: `Refused: ${verdict.motif}.` } })}\n`);
  }
  process.exit(0);
}
