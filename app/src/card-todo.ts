// La carte de TODO : une carte du chef lue de GitHub — un ticket parqué pour lui (`parked:chef`, runtime/src/kitchen/), une question du
// manager — porte une seule question, ses choix. La carte du rail la montre telle quelle : la question, un bouton par choix, un champ
// pour répondre en texte libre.
import { LENGTH_MAX } from "./discussion.ts";
import { KIND_PARKED_CHEF } from "./board/parked-chef-github.ts";
import { shapeOfChef, type CardOfChef, type FileAsked } from "./board/todo-github.ts";

// La carte telle que la réponse du chef se contrôle : sa sorte, sa question, ses choix — chacun son texte et sa suite
// (`resume`, `merge`, `drop`, `close`), numérotés à partir de 1.
export type ChoiceRead = { texte: string; suite: string };
export type CardRead = { type: string; question: string | null; choix: ChoiceRead[]; branche?: string; fichiers?: FileAsked[] };

// La dernière réponse du chef à la carte, que la vue sait montrer (vue/components/card-todo/card-todo.js) : son commentaire, la
// réponse dite en mots, son heure, et ce que la box en a fait. Aucune lecture ne la porte plus : le tableau de la cuisine
// qui la donnait n'est plus écrit.
export type SendSeen = { commentaire: number; reponse: string; le: string } & ({ etat: "attente" } | { etat: "joue"; dit: string } | { etat: "refuse"; dit: string; raison: string });
export type ChoiceOfCard = { texte: string; prix: string };
// `contexte` : ce que le commentaire d'une carte du chef lue de GitHub dit après sa question — absent ailleurs.
// `repondre` : le libellé du bouton de la réponse libre, quand ce n'est pas « send » ; `surGithub` : la carte a son bouton
// « Open on GitHub » — celle d'un ticket que la nouvelle cuisine parque pour le chef, absents ailleurs.
export type CardOfTodo = { sorte: string; resume?: string; question: string | null; contexte?: string; choix: ChoiceOfCard[]; prixDuTexte: string; repondre?: string; surGithub?: true; envoi?: SendSeen; design?: "review" | "sketches"; fusion?: { pr: number; fichiers: string[] }; tache?: true; fichiers?: FileAsked[] };
// `fichiers` : the card takes files — the park named a branch to write them on — and these are the ones it asks for (maybe none).

// `fusion` : la carte attend le merge du chef : la PR et les fichiers protégés que la cuisine nomme. `tache` : le ticket est
// une tâche `human` : son titre et un bouton vers GitHub, rien à répondre ici.

// Ce que la vue envoie : la question qu'elle montre — nulle sur une carte à un seul geste ; rien ne part sur une carte qui a changé sous
// les yeux du chef —, et le rang d'un choix, à partir de 1, ou le texte du chef.
// `fichiers` : the files the chef attached — `pour`, the expected path he gave one to —, written on the ticket's branch before the comment.
export type AnswerFile = { nom: string; pour?: string; octets: Uint8Array };
export type Answer = { question: string | null; fichiers?: AnswerFile[] } & ({ choix: number } | { texte: string });
// Ce qu'il en est advenu : la réponse est écrite — `dit`, ce que la box en dit —, ou rien ne l'est, et pourquoi, en une ligne.
// `commentaire` : celui que la réponse a posté — la carte attend la cuisine jusqu'à ce qu'une lecture dise ce qu'il en est de lui, ou
// d'une réponse plus récente.
export type Rendered = { repondue: true; dit: string; commentaire?: number } | { refus: string; detail: string; incertain?: true };
const POSTED = "your answer is posted on the issue from your GitHub account";
const PRICE_ON_GITHUB: Readonly<Record<string, string>> = {
  resume: `${POSTED}, and the app removes what holds the ticket: it resumes exactly where it was and its cook reads your answer`,
  merge: `${POSTED}, and the app removes \`parked:chef\`: your answer goes to the kitchen, which merges the PR if it is still the change you were shown`,
};
const PRICE_PARKED_CHEF = `${POSTED}, and the app removes \`parked:chef\`: the ticket goes back on the rail, and its cook reads your answer`;

// La carte du chef dans la forme de toute carte de TODO : sa question, un bouton par choix — chacun son prix —, le champ
// libre, qui joue `resume`, et ce que le commentaire dit d'autre. Rien pour une issue sans commentaire marqué, ni pour un
// commentaire vide : il n'y a rien à quoi répondre.
export function questionOfChef({ texte: text }: CardOfChef): string | null {
  return shapeOfChef(text).question;
}

// La situation d'une carte du chef, en une ligne : la première phrase de ce que son commentaire dit après la question,
// entière — jamais coupée en son milieu. Le reste du commentaire est derrière « details ». Rien quand il ne dit rien.
function situationOf(context: string): string | undefined {
  const line = context.split("\n").find((one) => one.trim() !== "")?.trim();
  if (line === undefined) return undefined;
  return line.split(/(?<=[.!?])\s+/)[0];
}

export function cardOfChefOfTodo(card: CardOfChef): CardOfTodo | undefined {
  const { sorte: kind, texte: text } = card;
  const { choix: choice, contexte: context } = shapeOfChef(text);
  const question = questionOfChef(card);
  if (question === null) return undefined;
  // Un ticket que la nouvelle cuisine parque pour le chef : ce qu'elle en dit, un seul geste — Answer, qui poste le
  // texte du chef et retire `parked:chef` —, et « Open on GitHub ». Aucun choix : le commentaire de la cuisine n'en propose pas.
  // A `human` ticket: its title and a button to GitHub, nothing to answer here.
  if (card.tache === true) return { sorte: kind, question, choix: [], prixDuTexte: "", surGithub: true, tache: true };
  // A design request has no choice and no answer field: the card only opens its view.
  if (card.design !== undefined) return { sorte: kind, question, ...(context === "" ? {} : { contexte: context }), choix: [], prixDuTexte: "", surGithub: true, design: card.design };
  // The kitchen's request for the chef's merge names the PR and, between parentheses, the protected files that made it wait.
  const merging = choice.some(({ suite }) => suite === "merge") ? /\bPR #(\d+)\b/.exec(question) : null;
  const files = /risk zone \(([^)]*)\)/.exec(question)?.[1]?.split(",").map((path) => path.trim()).filter((path) => path !== "") ?? [];
  const merge = merging === null ? {} : { fusion: { pr: Number(merging[1]), fichiers: files } };
  if (kind === KIND_PARKED_CHEF) {
    return { sorte: kind, ...merge, ...(card.branche === undefined ? {} : { fichiers: card.fichiers ?? [] }), question, ...(context === "" ? {} : { contexte: context }), choix: choice.map(({ texte: wording, suite }) => ({ texte: wording, prix: PRICE_ON_GITHUB[suite] as string })), prixDuTexte: PRICE_PARKED_CHEF, repondre: "Answer", surGithub: true };
  }
  const situation = situationOf(context);
  const takesFiles = card.branche === undefined ? {} : { fichiers: card.fichiers ?? [] };
  return {
    sorte: kind,
    ...takesFiles,
    ...merge,
    ...(situation === undefined ? {} : { resume: situation }),
    question,
    ...(context === "" ? {} : { contexte: context }),
    choix: choice.map(({ texte: wording, suite }) => ({ texte: wording, prix: PRICE_ON_GITHUB[suite] as string })),
    prixDuTexte: PRICE_ON_GITHUB.resume as string,
  };
}

export function cardReadOfChef({ sorte: kind, texte: text, branche: branch, fichiers: files }: CardOfChef): CardRead | undefined {
  const { question, choix: choice } = shapeOfChef(text);
  return question === null ? undefined : { type: kind, question, choix: choice, ...(branch === undefined ? {} : { branche: branch, fichiers: files ?? [] }) };
}

const text = (value: unknown): value is string => typeof value === "string";
const object = (value: unknown): Record<string, unknown> | undefined => (typeof value === "object" && value !== null && !Array.isArray(value) ? (value as Record<string, unknown>) : undefined);
export const answerSaid = (choice: readonly { texte: string }[], answer: { choix: number } | { texte: string }): string =>
  "choix" in answer ? (choice[answer.choix - 1]?.texte ?? `choice ${answer.choix}`) : answer.texte;

export const UNKNOWN = "nothing was sent: this card is not in the latest facts read (it was answered elsewhere, or it left TODO)";
export const CHANGED = "nothing was sent: the card's question changed since you read it, read it again";
export const EMPTY = "nothing was sent: your answer is empty, write something to send";

export const INBOX = "_inbox";
// The repo path each attached file goes to. `attached`: the files' names, `for` the expected path the chef assigned one to (or
// nothing). An expected file is given by its path (assigned) or by its file name; each one must be given, and a file with no
// request goes to the folder of the first requested path, or to `_inbox/` at the repo root when the card asks for nothing.
export type FileDestination = { nom: string; chemin: string };
function destinations(asked: readonly FileAsked[], attached: readonly { nom: string; pour?: string }[]): FileDestination[] | string {
  const base = (path: string) => path.slice(path.lastIndexOf("/") + 1);
  const taken = new Set<number>();
  const target = new Map<number, string>();
  for (const { chemin: path } of asked) {
    const free = (match: (one: { nom: string; pour?: string }) => boolean) => attached.findIndex((one, index) => !taken.has(index) && match(one));
    const assigned = free((one) => one.pour === path);
    const at = assigned >= 0 ? assigned : free((one) => one.pour === undefined && one.nom === base(path));
    if (at < 0) return `nothing was sent: the card asks for ${path} and no file was given for it`;
    taken.add(at);
    target.set(at, path);
  }
  const folder = asked[0] === undefined ? INBOX : asked[0].chemin.includes("/") ? asked[0].chemin.slice(0, asked[0].chemin.lastIndexOf("/")) : "";
  return attached.map((one, index) => ({ nom: one.nom, chemin: target.get(index) ?? (folder === "" ? one.nom : `${folder}/${one.nom}`) }));
}
const SIMPLE_NAME = /^[^/\\\0]+$/;

// La réponse du chef à la carte de TODO de `ticket`, lue de ce que la vue envoie : le rang d'un choix, ou son texte — ou pourquoi rien ne
// part. `connue` : la carte que les derniers faits lus portent pour ce ticket — sans elle, ou sur une autre question, rien ne part.
// With attached files (`fichiers`: `nom`, and `pour`, the expected path the chef assigned it to), `fichiers` of the result gives each one's destination.
export function answerRead(known: CardRead | undefined, ticket: unknown, raw: unknown): { ticket: number; choix: number; fichiers?: FileDestination[] } | { ticket: number; texte: string; fichiers?: FileDestination[] } | { refus: string; detail: string } {
  if (typeof ticket !== "number" || !Number.isSafeInteger(ticket) || ticket < 1 || known === undefined) return { refus: UNKNOWN, detail: "" };
  const answer = object(raw);
  if (answer === undefined || answer.question !== known.question) return { refus: CHANGED, detail: "" };
  const attached = Array.isArray(answer.fichiers) ? answer.fichiers.map(object).filter((one): one is Record<string, unknown> => one !== undefined) : [];
  const names = attached.map(({ nom: name, pour: assigned }) => ({ nom: text(name) && SIMPLE_NAME.test(name) && name !== "." && name !== ".." ? name : "", ...(text(assigned) ? { pour: assigned } : {}) }));
  if (names.some(({ nom: name }) => name === "")) return { refus: "nothing was sent: an attached file has no usable name", detail: "" };
  const placed = names.length === 0 ? [] : destinations(known.fichiers ?? [], names);
  if (typeof placed === "string") return { refus: placed, detail: "" };
  const files = placed.length === 0 ? {} : { fichiers: placed };
  if ("choix" in answer) {
    const { choix: choice } = answer;
    if (typeof choice !== "number" || !Number.isSafeInteger(choice) || choice < 1 || choice > known.choix.length) return { refus: `nothing was sent: the card offers choices 1 to ${known.choix.length}`, detail: "" };
    return { ticket, choix: choice, ...files };
  }
  // Les retours à la ligne du poste sont ceux de GitHub : `\n`.
  const typed = text(answer.texte) ? answer.texte.trim().replace(/\r\n?/g, "\n") : "";
  if (typed === "" && placed.length === 0) return { refus: EMPTY, detail: "" };
  if (typed.includes("\0")) return { refus: "nothing was sent: your answer carries a NUL character", detail: "" };
  if (typed.length > LENGTH_MAX) return { refus: `nothing was sent: GitHub refuses a comment longer than ${LENGTH_MAX} characters, this one has ${typed.length}`, detail: "" };
  return { ticket, texte: typed, ...files };
}
