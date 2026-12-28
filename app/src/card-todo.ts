import { LENGTH_MAX } from "./discussion.ts";
import { KIND_PARKED_CHEF } from "./board/parked-chef-github.ts";
import { shapeOfChef, type CardOfChef, type FileAsked } from "./board/todo-github.ts";

export type ChoiceRead = { texte: string; suite: string };
export type CardRead = { type: string; question: string | null; choix: ChoiceRead[]; branche?: string; fichiers?: FileAsked[] };

export type SendSeen = { commentaire: number; reponse: string; le: string } & ({ etat: "attente" } | { etat: "joue"; dit: string } | { etat: "refuse"; dit: string; raison: string });
export type ChoiceOfCard = { texte: string; prix: string };
export type CardOfTodo = { sorte: string; resume?: string; question: string | null; contexte?: string; choix: ChoiceOfCard[]; prixDuTexte: string; repondre?: string; surGithub?: true; envoi?: SendSeen; design?: "review" | "sketches"; tache?: true; fichiers?: FileAsked[] };


export type AnswerFile = { nom: string; pour?: string; octets: Uint8Array };
export type Answer = { question: string | null; fichiers?: AnswerFile[] } & ({ choix: number } | { texte: string });
export type Rendered = { repondue: true; dit: string; commentaire?: number } | { refus: string; detail: string; incertain?: true };
const POSTED = "your answer is posted on the issue from your GitHub account";
const PRICE_ON_GITHUB = `${POSTED}, and the app removes what holds the ticket: it resumes exactly where it was and its cook reads your answer`;
const PRICE_PARKED_CHEF = `${POSTED}, and the app removes \`parked:chef\`: the ticket goes back on the rail, and its cook reads your answer`;

export function questionOfChef({ texte: text }: CardOfChef): string | null {
  return shapeOfChef(text).question;
}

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
  if (card.tache === true) return { sorte: kind, question, choix: [], prixDuTexte: "", surGithub: true, tache: true };
  if (card.design !== undefined) return { sorte: kind, question, ...(context === "" ? {} : { contexte: context }), choix: [], prixDuTexte: "", surGithub: true, design: card.design };
  if (kind === KIND_PARKED_CHEF) {
    return { sorte: kind, ...(card.branche === undefined ? {} : { fichiers: card.fichiers ?? [] }), question, ...(context === "" ? {} : { contexte: context }), choix: choice.map(({ texte: wording }) => ({ texte: wording, prix: PRICE_ON_GITHUB })), prixDuTexte: PRICE_PARKED_CHEF, repondre: "Answer", surGithub: true };
  }
  const situation = situationOf(context);
  const takesFiles = card.branche === undefined ? {} : { fichiers: card.fichiers ?? [] };
  return {
    sorte: kind,
    ...takesFiles,
    ...(situation === undefined ? {} : { resume: situation }),
    question,
    ...(context === "" ? {} : { contexte: context }),
    choix: choice.map(({ texte: wording }) => ({ texte: wording, prix: PRICE_ON_GITHUB })),
    prixDuTexte: PRICE_ON_GITHUB,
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
  const typed = text(answer.texte) ? answer.texte.trim().replace(/\r\n?/g, "\n") : "";
  if (typed === "" && placed.length === 0) return { refus: EMPTY, detail: "" };
  if (typed.includes("\0")) return { refus: "nothing was sent: your answer carries a NUL character", detail: "" };
  if (typed.length > LENGTH_MAX) return { refus: `nothing was sent: GitHub refuses a comment longer than ${LENGTH_MAX} characters, this one has ${typed.length}`, detail: "" };
  return { ticket, texte: typed, ...files };
}
