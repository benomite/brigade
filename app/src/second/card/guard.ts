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

// Les options de `gh` qui prennent une valeur : leur valeur n'est jamais une cible (`--body 614 7` vise 7).
const SHORT_VALUED = new Set(["-X", "-H", "-f", "-F", "-q", "-t", "-R", "-b", "-a", "-l", "-m", "-p", "-r", "-c", "-B"]);
const LONG_VALUED = new Set(["--method", "--header", "--field", "--raw-field", "--input", "--jq", "--template", "--preview", "--hostname", "--cache", "--repo", "--body", "--body-file", "--title", "--label", "--add-label", "--remove-label", "--assignee", "--add-assignee", "--remove-assignee", "--milestone", "--project", "--add-project", "--remove-project", "--reason", "--comment", "--duplicate-of", "--base", "--head", "--subject", "--match-head-commit", "--author", "--search", "--state", "--limit", "--json", "--app"]);

// Les mots de `gh` après son nom : les options (collées ou non : `-XPATCH`, `-fbody=x`, `--repo=a/b`) et les mots seuls.
function ghWords(args: string[]): { positional: string[]; options: Array<[string, string | undefined]> } {
  const positional: string[] = [];
  const options: Array<[string, string | undefined]> = [];
  for (let i = 0; i < args.length; i++) {
    const word = args[i] ?? "";
    if (word.startsWith("--") && word.length > 2) {
      const eq = word.indexOf("=");
      if (eq > 0) options.push([word.slice(0, eq), word.slice(eq + 1)]);
      else options.push([word, LONG_VALUED.has(word) ? args[++i] : undefined]);
    } else if (/^-[A-Za-z]/.test(word)) {
      const name = word.slice(0, 2);
      if (!SHORT_VALUED.has(name)) options.push([name, undefined]);
      else options.push([name, word.length > 2 ? word.slice(word[2] === "=" ? 3 : 2) : args[++i]]);
    } else positional.push(word);
  }
  return { positional, options };
}

const optionValue = (options: Array<[string, string | undefined]>, ...names: string[]): string | undefined => options.filter(([name]) => names.includes(name)).map(([, value]) => value).at(-1);

function ghVerdict(words: string[], card: Card, env: Map<string, string>): Verdict {
  const { positional, options } = ghWords(words.slice(1));
  if (positional[0] === "api") return apiVerdict(positional.slice(1), options, card);
  const verb = positional[1];
  if (verb === undefined || !GH_WRITES.has(verb)) return { ok: true };
  const repo = optionValue(options, "-R", "--repo") ?? env.get("GH_REPO");
  if (repo !== undefined && repo.toLowerCase() !== card.depot.toLowerCase()) return denied(`gh ${positional[0]} ${verb} on ${repo}: ${OTHER(card)}`);
  // Toute valeur d'une option inconnue passe pour un mot seul : chaque mot seul doit être la carte, et il en faut un.
  const targets = positional.slice(2);
  if (["issue", "pr"].includes(positional[0] ?? "") && targets.length > 0 && targets.every((target) => ownNumber(target, card))) return { ok: true };
  return denied(`gh ${positional[0]} ${verb}${targets.length === 0 ? "" : ` ${targets.join(" ")}`}: ${OTHER(card)}`);
}

// Tout `gh api` qui n'est pas un GET est refusé, sauf sur le chemin de la carte.
function apiVerdict(positional: string[], options: Array<[string, string | undefined]>, card: Card): Verdict {
  const path = positional[0] ?? "";
  if (path === "graphql") return [...options.map(([, value]) => value ?? ""), ...positional].some((word) => /\bmutation\b/.test(word)) ? denied(`gh api graphql mutation: ${OTHER(card)}`) : { ok: true };
  const sends = options.some(([name]) => ["-f", "-F", "--field", "--raw-field", "--input"].includes(name));
  const method = (optionValue(options, "-X", "--method") ?? (sends ? "POST" : "GET")).toUpperCase();
  if (method === "GET") return { ok: true };
  const own = new RegExp(`^/?repos/${card.depot.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}/(?:issues|pulls)/${card.numero}(?:/|$)`, "i").test(path);
  return own ? { ok: true } : denied(`gh api ${method} ${path}: ${OTHER(card)}`);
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
    const env = new Map<string, string>();
    let start = 0;
    while (start < words.length && (/^\w+=/.test(words[start] ?? "") || words[start] === "env")) {
      const assignment = /^(\w+)=(.*)$/s.exec(words[start] ?? "");
      if (assignment) env.set(assignment[1] ?? "", assignment[2] ?? "");
      start++;
    }
    const command = words.slice(start);
    const verdict = command[0] === "gh" ? ghVerdict(command, card, env) : command[0] === "git" ? gitVerdict(command) : { ok: true as const };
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
