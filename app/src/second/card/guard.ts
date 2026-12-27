// Le crochet `PreToolUse` du second d'une carte : il refuse, avec le motif, tout ce qui écrit ailleurs que sur
// le ticket de la carte — un geste de la cuisine (gestures/gestures.ts) qui écrit sur un autre ticket ou une autre livraison, un `git`
// qui pousse ou change le code, un outil
// d'édition de fichier — et laisse tout lire. `node guard.ts guard <depot> <n>` lit l'appel d'outil de `claude` sur
// l'entrée standard ; `node guard.ts context <depot> <n>` rend, à l'ouverture de la session, ce qui dit au second sa carte.
// Le crochet est un garde-fou, pas une cellule : il lit la commande, il ne l'exécute pas.
import { join } from "node:path";
import { EVENT } from "../../../../runtime/src/shared/second/hook-of-the-file.ts";
import { commandOf } from "../../gestures/context.ts";
import { wordsOf } from "../../gestures/words.ts";
// `ticketStore`: where the card lives; absent means GitHub (a GitHub project's second is unchanged).
export type Card = { depot: string; numero: number; ticketStore?: "github" | "gitlab" };
export type Verdict = { ok: true } | { ok: false; motif: string };
const EDIT_TOOLS = new Set(["Edit", "Write", "MultiEdit", "NotebookEdit"]);
// Les gestes de la cuisine que le second d'une carte connaît (gestures/gestures.ts) : les lectures, et les écritures qui ne visent que le
// ticket ou la livraison de la carte. Tout autre geste (`ticket open`, `delivery open`, `ticket ensure-labels`…) est refusé.
const GESTURE_READS: Record<string, string[]> = { ticket: ["read", "list"], delivery: ["read", "list"], account: ["status", "repository"] };
const GESTURE_CARD_WRITES: Record<string, string[]> = { ticket: ["comment", "label", "close", "reopen"], delivery: ["comment", "close", "reopen"] };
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

// The page of the card on its provider; a GitLab project's path may hold subgroups (`group/sub/project`).
export const urlOfCard = (card: Card): string => (card.ticketStore === "gitlab" ? `https://gitlab.com/${card.depot}/-/issues/${card.numero}` : `https://github.com/${card.depot}/issues/${card.numero}`);
const PROVIDER_TOOLS = ["gh", "glab"];
const denied = (motif: string): Verdict => ({ ok: false, motif });
const OTHER = (card: Card) => `this conversation is the second of card #${card.numero} of ${card.depot}: it writes on that issue only`;

// Un geste de la cuisine : une lecture est libre, sur tout dépôt ; une écriture est sur le dépôt de la carte et vise son ticket, le seul mot seul qu'elle a.
function gestureVerdict(words: string[], card: Card): Verdict {
  const [repository = "", family = "", verb = "", ...rest] = words.slice(2);
  const read = wordsOf(rest);
  if (read === null) return denied(`${family} ${verb}: an option the kitchen's gestures do not know`);
  if (GESTURE_READS[family]?.includes(verb)) return { ok: true };
  if (!GESTURE_CARD_WRITES[family]?.includes(verb)) return denied(`${family} ${verb}: not a gesture the card's second knows`);
  if (repository.toLowerCase() !== card.depot.toLowerCase()) return denied(`${repository} ${family} ${verb}: ${OTHER(card)}`);
  const [target, ...more] = read.positional;
  if (target === String(card.numero) && more.length === 0) return { ok: true };
  return denied(`${family} ${verb}${read.positional.length === 0 ? "" : ` ${read.positional.join(" ")}`}: ${OTHER(card)}`);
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
const GESTURES = join(import.meta.dirname, "..", "..", "gestures", "gestures.ts");

// Le crochet n'accepte que ce qu'il connaît : `git`, la commande des gestes de la cuisine et la commande de parking (le `node` de ce poste et son script).
function parkingVerdict(words: string[], card: Card): Verdict {
  const offset = card.ticketStore === "gitlab" && words[2] === "--gitlab" ? 3 : 2;
  const [verb, target] = [words[offset], words[offset + 1]];
  if (verb !== "park" && verb !== "unpark") return denied(`${words.slice(offset).join(" ")}: only park and unpark are allowed`);
  if ((target ?? "").toLowerCase() !== `${card.depot}#${card.numero}`.toLowerCase()) return denied(`${verb} ${target ?? ""}: ${OTHER(card)}`);
  return { ok: true };
}

export function verdictOfCall(call: { tool_name?: string; tool_input?: { command?: unknown } }, card: Card): Verdict {
  if (call.tool_name !== undefined && EDIT_TOOLS.has(call.tool_name)) return denied(`${call.tool_name}: the card's second writes no code and edits no file`);
  if (call.tool_name !== "Bash" || typeof call.tool_input?.command !== "string") return { ok: true };
  const line = call.tool_input.command;
  if (FORBIDDEN.test(outsideApostrophes(line))) return denied(`${line}: no chaining, redirection, substitution or in-place edit — one gesture, git or parking command at a time`);
  const unknown = unknownCharacter(line);
  if (unknown !== undefined) return denied(`${line}: ${JSON.stringify(unknown)} is not a character the guard knows outside quotes`);
  const commands = simpleCommands(line);
  const words = commands[0] ?? [];
  if (commands.length !== 1) return denied(`${line}: one command at a time`);
  const first = words[0] ?? "";
  if (first === "git") return gitVerdict(words);
  const isNode = first === process.execPath || first === "node";
  if (isNode && words[1] === GESTURES) return gestureVerdict(words, card);
  if (isNode && words[1] === PARKING) return parkingVerdict(words, card);
  return denied(`${first}: only the kitchen's gestures, git and the parking command run here${PROVIDER_TOOLS.includes(first) ? ` — read and write the card with ${commandOf(card.depot, process.execPath, GESTURES)}` : ""}`);
}

// Ce que le second lit à l'ouverture de sa session : sa carte, et ce qu'il peut en faire.
export function contextOfCard(card: Card): string {
  const run = commandOf(card.depot, process.execPath, GESTURES);
  return `You are the second of card #${card.numero} of ${card.depot} (${urlOfCard(card)}). The card is \`${card.depot}#${card.numero}\`; \`${run} ticket read ${card.numero}\` reads it, comments and labels included. A hook of the app refuses any write that does not carry that command with \`${card.depot}\`, any write on another ticket or delivery, any push, any change of code. Put the text of a comment between apostrophes (\`--body '…'\`): it may then hold several lines, \`?\`, Markdown, \`&\` and \`$\`; outside apostrophes, or between double quotes, those characters are refused. The gestures: \`ticket comment ${card.numero} --body '…'\`, \`ticket label ${card.numero} --add <label> --remove <label>\`, \`ticket close ${card.numero}\`, \`ticket reopen ${card.numero}\`, \`delivery comment ${card.numero} --body '…'\`, \`ticket list [--search '…']\`, \`delivery read|list\`.`;
}

if (import.meta.main) {
  const [mode, depot = "", numero = "", store = ""] = process.argv.slice(2);
  const card: Card = { depot, numero: Number(numero), ...(store === "gitlab" ? { ticketStore: "gitlab" as const } : {}) };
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
