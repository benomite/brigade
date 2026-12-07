// Le crochet `PreToolUse` du second d'une carte (#5401) : il refuse, avec le motif, tout ce qui écrit ailleurs que sur
// l'issue de la carte — un `gh` qui écrit sur une autre issue ou PR, un `git` qui pousse ou change le code, un outil
// d'édition de fichier — et laisse tout lire. `node guard.ts guard <depot> <n>` lit l'appel d'outil de `claude` sur
// l'entrée standard ; `node guard.ts context <depot> <n>` rend, à l'ouverture de la session, ce qui dit au second sa carte.
// Le crochet est un garde-fou, pas une cellule : il lit la commande, il ne l'exécute pas.
import { join } from "node:path";
import { EVENT } from "../hook-of-the-file.ts";

export type Card = { depot: string; numero: number };
export type Verdict = { ok: true } | { ok: false; motif: string };

const EDIT_TOOLS = new Set(["Edit", "Write", "MultiEdit", "NotebookEdit"]);
// Les verbes de `gh` connus, par groupe : les lectures, et les écritures qui ne visent que l'issue ou la PR de la carte.
// Tout autre groupe ou verbe (`alias`, `extension`, `secret`, `workflow`, `repo sync`, `pr checkout`…) est refusé.
const GH_READS: Record<string, string[]> = {
  issue: ["view", "list", "status"],
  pr: ["view", "list", "status", "diff", "checks"],
  repo: ["view", "list"],
  label: ["list"],
  release: ["view", "list"],
  run: ["view", "list"],
  search: ["issues", "prs", "repos", "code", "commits"],
};
const GH_CARD_WRITES: Record<string, string[]> = {
  issue: ["comment", "edit", "close", "reopen"],
  pr: ["comment", "edit", "close", "reopen"],
};
// Les sous-commandes de `git` qui ne changent ni le code ni le dépôt distant.
const GIT_READS = new Set(["status", "log", "diff", "show", "blame", "grep", "ls-files", "ls-tree", "rev-parse", "rev-list", "describe", "cat-file", "shortlog", "version"]);
// Les options de `git` qui lancent un programme ou écrivent un fichier ; les abréviations sans ambiguïté comptent aussi.
const GIT_FORBIDDEN_LONG = ["--config-env", "--exec-path", "--output", "--upload-pack", "--receive-pack", "--ext-diff", "--open-files-in-pager"];
const GIT_OPTIONS_WITH_VALUE = new Set(["-C", "--git-dir", "--work-tree", "--namespace"]);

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
  return value === String(card.numero);
};
const ownRepo = (value: string, card: Card): boolean => {
  const name = /^https:\/\/github\.com\/([^/]+\/[^/]+?)\/?$/.exec(value)?.[1] ?? value;
  return name.toLowerCase() === card.depot.toLowerCase();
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
      // Un groupe d'options courtes se lit lettre à lettre, comme gh : la première lettre qui prend une valeur prend le reste du mot.
      for (let j = 1; j < word.length; j++) {
        const name = `-${word[j]}`;
        if (!SHORT_VALUED.has(name)) {
          options.push([name, undefined]);
          continue;
        }
        const rest = word.slice(j + 1);
        options.push([name, rest.length > 0 ? (rest[0] === "=" ? rest.slice(1) : rest) : args[++i]]);
        break;
      }
    } else positional.push(word);
  }
  return { positional, options };
}

const optionValue = (options: Array<[string, string | undefined]>, ...names: string[]): string | undefined => options.filter(([name]) => names.includes(name)).map(([, value]) => value).at(-1);

function ghVerdict(words: string[], card: Card): Verdict {
  const { positional, options } = ghWords(words.slice(1));
  if (positional[0] === "api") return apiVerdict(positional.slice(1), options, card);
  const [group, verb] = [positional[0] ?? "", positional[1] ?? ""];
  const reads = GH_READS[group]?.includes(verb) ?? false;
  const writes = GH_CARD_WRITES[group]?.includes(verb) ?? false;
  if (!reads && !writes) return denied(`gh ${group} ${verb}: not a gh command the card's second knows`);
  const repo = optionValue(options, "-R", "--repo");
  if (reads) return { ok: true };
  if (repo !== undefined && !ownRepo(repo, card)) return denied(`gh ${group} ${verb} on ${repo}: ${OTHER(card)}`);
  // Toute valeur d'une option inconnue passe pour un mot seul : chaque mot seul doit être la carte, et il en faut un.
  const targets = positional.slice(2);
  // Sans `--repo`, `gh` peut viser un autre dépôt (`upstream`) : seule une URL de la carte porte son dépôt.
  const named = repo !== undefined || targets.every((target) => target.includes("://"));
  if (named && targets.length > 0 && targets.every((target) => ownNumber(target, card))) return { ok: true };
  return denied(`gh ${group} ${verb}${targets.length === 0 ? "" : ` ${targets.join(" ")}`}: ${OTHER(card)}`);
}

// Tout `gh api` qui n'est pas un GET est refusé, sauf sur le chemin de la carte.
function apiVerdict(positional: string[], options: Array<[string, string | undefined]>, card: Card): Verdict {
  const path = positional[0] ?? "";
  if (path === "graphql") return [...options.map(([, value]) => value ?? ""), ...positional].some((word) => /\bmutation\b/.test(word)) ? denied(`gh api graphql mutation: ${OTHER(card)}`) : { ok: true };
  const sends = options.some(([name]) => ["-f", "-F", "--field", "--raw-field", "--input"].includes(name));
  const method = (optionValue(options, "-X", "--method") ?? (sends ? "POST" : "GET")).toUpperCase();
  if (method === "GET") return { ok: true };
  // Après `issues|pulls/<n>`, seuls des segments simples : ni `.`, ni `..`, ni `%` ne font sortir le chemin de la carte.
  const segments = path.replace(/^\//, "").split("/");
  const [root, owner, name, kind, number, ...rest] = segments;
  const own = !path.includes("%") && root === "repos" && `${owner}/${name}`.toLowerCase() === card.depot.toLowerCase() && (kind === "issues" || kind === "pulls") && number === String(card.numero) && rest.every((segment) => /^[A-Za-z0-9_-]+$/.test(segment));
  return own ? { ok: true } : denied(`gh api ${method} ${path}: ${OTHER(card)}`);
}

const forbiddenGitOption = (word: string): boolean => {
  const name = word.split("=")[0] ?? "";
  if (/^-O/.test(word)) return true;
  return name.startsWith("--") && name.length >= 3 && GIT_FORBIDDEN_LONG.some((option) => option.startsWith(name));
};

function gitVerdict(words: string[]): Verdict {
  const bad = words.slice(1).find(forbiddenGitOption);
  if (bad !== undefined) return denied(`git ${bad}: this option runs a program or writes a file`);
  let i = 1;
  while (i < words.length && (words[i] ?? "").startsWith("-")) {
    const word = words[i] ?? "";
    if (word === "-c" || /^-c./.test(word)) return denied(`git ${word}: a config override can run a program`);
    i += GIT_OPTIONS_WITH_VALUE.has(word) ? 2 : 1;
  }
  const sub = words[i];
  if (sub === undefined || GIT_READS.has(sub)) return { ok: true };
  return denied(`git ${sub}: the card's second pushes nothing and changes no code`);
}

// Ce que la ligne ne doit jamais contenir, hors des apostrophes : de quoi enchaîner, rediriger, substituer, développer (accolades, jokers, `~`) ou écrire sur place — `$` compris,
// qui développerait un numéro ou un dépôt que le crochet n'a pas lu. Entre apostrophes, bash ne développe rien : le texte d'un commentaire y passe tel quel.
const FORBIDDEN = /[;|&<>`$\n\r{}*?\[\]~]|\bsed\s+-\w*i/;
// Hors des guillemets, rien que des lettres, chiffres et `-_./:=,@`, et `#` seulement dans un mot : en tête de mot, bash
// jette le reste de la ligne comme un commentaire, et la commande viserait une autre cible que celle que le crochet a lue.
const SAFE_CHAR = /[A-Za-z0-9\-_./:=,@#]/;
function unknownCharacter(line: string): string | undefined {
  let quote = "";
  let wordStart = true;
  for (let i = 0; i < line.length; i++) {
    const c = line.charAt(i);
    if (quote) {
      // Entre guillemets doubles, `\` protège le caractère suivant (comme bash) : `\"` ne ferme rien.
      if (c === "\\" && quote === '"') i++;
      else if (c === quote) quote = "";
      continue;
    }
    if (c === "'" || c === '"') { quote = c; wordStart = false; }
    else if (c === " " || c === "\t") wordStart = true;
    else if (!SAFE_CHAR.test(c) || (c === "#" && wordStart)) return c;
    else wordStart = false;
  }
  return quote ? quote : undefined;
}
// La ligne sans le contenu de ses apostrophes (même lecture des guillemets que `unknownCharacter` : une apostrophe entre guillemets doubles n'ouvre rien).
function outsideApostrophes(line: string): string {
  let quote = "";
  let kept = "";
  for (let i = 0; i < line.length; i++) {
    const c = line.charAt(i);
    if (quote === "'") { if (c === "'") { quote = ""; kept += c; } continue; }
    if (quote) {
      if (c === "\\") { kept += c + line.charAt(i + 1); i++; continue; }
      if (c === quote) quote = "";
    } else if (c === "'" || c === '"') quote = c;
    kept += c;
  }
  return kept;
}
const PARKING = join(import.meta.dirname, "..", "parking.ts");

// Le crochet n'accepte que ce qu'il connaît : `gh`, `git`, et la commande de parking (le `node` de ce poste et son script).
function parkingVerdict(words: string[], card: Card): Verdict {
  const [verb, target] = [words[2], words[3]];
  if (verb !== "park" && verb !== "unpark") return denied(`${words.slice(2).join(" ")}: only park and unpark are allowed`);
  if ((target ?? "").toLowerCase() !== `${card.depot}#${card.numero}`.toLowerCase()) return denied(`${verb} ${target ?? ""}: ${OTHER(card)}`);
  return { ok: true };
}

export function verdictOfCall(call: { tool_name?: string; tool_input?: { command?: unknown } }, card: Card): Verdict {
  if (call.tool_name !== undefined && EDIT_TOOLS.has(call.tool_name)) return denied(`${call.tool_name}: the card's second writes no code and edits no file`);
  if (call.tool_name !== "Bash" || typeof call.tool_input?.command !== "string") return { ok: true };
  const line = call.tool_input.command;
  if (FORBIDDEN.test(outsideApostrophes(line))) return denied(`${line}: no chaining, redirection, substitution or in-place edit — one gh, git or parking command at a time`);
  const unknown = unknownCharacter(line);
  if (unknown !== undefined) return denied(`${line}: ${JSON.stringify(unknown)} is not a character the guard knows outside quotes`);
  const commands = simpleCommands(line);
  const words = commands[0] ?? [];
  if (commands.length !== 1) return denied(`${line}: one command at a time`);
  const first = words[0] ?? "";
  if (first === "gh") return ghVerdict(words, card);
  if (first === "git") return gitVerdict(words);
  if ((first === process.execPath || first === "node") && words[1] === PARKING) return parkingVerdict(words, card);
  return denied(`${first}: only gh, git and the parking command run here`);
}

// Ce que le second lit à l'ouverture de sa session : sa carte, et ce qu'il peut en faire.
export function contextOfCard(card: Card): string {
  return `You are the second of card #${card.numero} of ${card.depot} (https://github.com/${card.depot}/issues/${card.numero}). The card is \`${card.depot}#${card.numero}\`; \`gh issue view ${card.numero} --repo ${card.depot} --comments\` reads it. A hook of the app refuses any write that does not carry \`--repo ${card.depot}\` (or \`-R\`), any write on another issue or pull request, any push, any change of code. Put the text of a comment between apostrophes (\`--body '…'\`): it may then hold several lines, \`?\`, Markdown, \`&\` and \`$\`; outside apostrophes, or between double quotes, those characters are refused.`;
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
