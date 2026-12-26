// Les cartes du chef sur GitHub : la sorte et le texte d'une carte, que l'app pose dans la forme de
// toute carte de TODO (card-todo.ts, `carteDuChefDeTodo`) : la question, un bouton par choix, un champ libre. Le texte
// porte ses choix, un par ligne après la question : `- [<geste>] <libellé>`, le geste parmi ceux de la forme unique. Un texte
// sans choix se lit comme une question libre ; sa réponse joue `resume`. La réponse part du `gh` du chef
// (board-actions/answer-github.ts).

// Ce que la vue pose sur une carte du chef : la sorte et le texte du commentaire.
export type FileAsked = { chemin: string; quoi: string };
// `branche`, `fichiers`: the files the park asks for (`<!-- brigade:files branch=<branch> -->`, then a `- \`<path>\` — <what>` line each), absent when it asks for none.
// `unasked`: parked for the chef, but asking nothing (`asksTheChef`): the kitchen's failure, never a card to answer.
export type CardOfChef = { sorte: string; texte: string; design?: "review" | "sketches"; juge?: string; tache?: true; branche?: string; fichiers?: FileAsked[]; unasked?: true };
const FILES_MARKER = /^[ \t]*<!-- brigade:files branch=(\S+) -->[ \t]*$/m;
const FILE_LINE = /^[ \t]*[-*][ \t]+`([^`\n]+)`[ \t]*—[ \t]*(.*)$/;
// The marker of a park comment and the file lines after it: the branch and the files asked; null when the comment has no marker.
export function filesAsked(body: string): { branche: string; fichiers: FileAsked[] } | null {
  const found = FILES_MARKER.exec(body);
  if (found === null) return null;
  const fichiers: FileAsked[] = [];
  for (const line of body.slice(found.index + found[0].length).split(/\r?\n/)) {
    const one = FILE_LINE.exec(line);
    if (one !== null) fichiers.push({ chemin: one[1] as string, quoi: (one[2] as string).trim() });
  }
  return { branche: found[1] as string, fichiers };
}
export const withoutFilesMarker = (body: string): string => body.replace(FILES_MARKER, "").replace(/\n{3,}/g, "\n\n").trim();
export const ACTIONS_OF_CHEF = ["resume"] as const;
export type ActionOfChef = (typeof ACTIONS_OF_CHEF)[number];
export type ChoiceOfChef = { texte: string; suite: ActionOfChef };
// Ce que le texte d'une carte du chef pose : sa question — sa première ligne écrite, nulle sur un texte vide —, ses choix,
// et le reste, qui la précise.
export type ShapeOfChef = { question: string | null; choix: ChoiceOfChef[]; contexte: string };

// Un choix : `- [<geste>] <libellé>`, sur sa ligne. Une case à cocher de GitHub (`- [ ]`, `- [x]`) n'en est pas un.
const CHOICE = new RegExp(`^\\s*[-*]\\s*\\[(${ACTIONS_OF_CHEF.join("|")})\\]\\s+(\\S.*)$`, "i");
// La question dite en clair : sans titre, citation ni gras autour. Un titre est un `#` suivi d'un blanc : `#30 is sensitive`,
// la question de la carte « review before merge », garde son numéro.
const inClear = (line: string) => line.replace(/^\s*(?:#+(?=\s)|>)\s*/, "").replace(/\*\*|__/g, "").trim();

// La forme d'une carte du chef, lue de son texte : la question est sa première ligne écrite ; chaque ligne
// `- [<geste>] <libellé>` qui la suit est un choix, dans l'ordre ; le reste, sans ses lignes vides en trop, la précise.
export function shapeOfChef(text: string): ShapeOfChef {
  const lines = text.split(/\r?\n/);
  const head = lines.findIndex((line) => line.trim() !== "");
  if (head === -1) return { question: null, choix: [], contexte: "" };
  const choice: ChoiceOfChef[] = [];
  const remains: string[] = [];
  for (const line of lines.slice(head + 1)) {
    const readOne = CHOICE.exec(line);
    const wording = readOne?.[2]?.trim();
    if (readOne !== null && wording !== undefined && !choice.some(({ texte: already }) => already === wording)) choice.push({ texte: wording, suite: (readOne[1] as string).toLowerCase() as ActionOfChef });
    else if (readOne === null) remains.push(line);
  }
  return { question: inClear(lines[head] as string), choix: choice, contexte: remains.join("\n").replace(/\n{3,}/g, "\n\n").trim() };
}
