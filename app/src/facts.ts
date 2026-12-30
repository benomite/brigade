// Ce que l'app dessine : les faits qu'elle lit de GitHub dans une forme faite pour un programme (board/read.ts). L'app n'y déduit rien :
// un état est un mot lu, un compteur un nombre lu. Une sortie qui n'est pas cette forme n'est pas dessinée — ce qui a été rendu se lit à
// sa place. Une couleur ne se pose que sur un mot de la liste fermée. Le rail est le kanban de la cuisine (board/kitchen-board.ts), dessiné
// tel quel ; TODO — ce que le chef peut trancher maintenant — se range d'après `attend` et les numéros du bloc `attend` de `status`
// (awaiting.ts).
import { boardOfFacts, type BoardCard, type KitchenBoard } from "./board/kitchen-board.ts";
import type { PlayCard } from "./board/play-card.ts";
import { ticketsOf, saysOf, type Shown } from "./awaiting.ts";
import { THE_CHEF, wordOfState, parkedOf, type Door } from "./words-of-state.ts";
import { lineAwaitingMe, lineUnreadable, type LineOfCard } from "./line-card.ts";
import type { Failure, Reading } from "./box.ts";
import type { PauseOfReads } from "./board/read.ts";
import { groupEpics, stateLine, type EpicGroups, type StateLine } from "./board/epic-groups.ts";
import { header, type Header } from "./card.ts";
import { cardOfChefOfTodo, type CardOfTodo } from "./card-todo.ts";
import type { ToLookAt } from "../../runtime/src/shared/to-look-at.ts";
import type { CardOfChef, FileAsked } from "./board/todo-github.ts";
import { NOT_ASKED, NOT_ASKED_NEXT } from "./board/parked-chef-github.ts";
import { quotaRead, type QuotaGithub } from "./vue/stations/quota-read.ts";
import type { ImagesShare } from "./board/epic-groups.ts";
export const COMMAND = "facts";

// La carte du chef lue de GitHub (board/todo-github.ts) : sa sorte et son texte, ou rien si elle n'a pas cette forme.
function chefRead(raw: unknown): CardOfChef | undefined {
  const readOne = typeof raw === "object" && raw !== null ? (raw as Record<string, unknown>) : undefined;
  if (typeof readOne?.sorte !== "string" || typeof readOne.texte !== "string") return undefined;
  const asked = Array.isArray(readOne.fichiers) ? readOne.fichiers.filter((one): one is FileAsked => typeof one?.chemin === "string" && typeof one.quoi === "string") : [];
  const files = typeof readOne.branche === "string" ? { branche: readOne.branche, fichiers: asked } : {};
  return { sorte: readOne.sorte, texte: readOne.texte, ...files, ...(readOne.tache === true ? { tache: true as const } : {}), ...(readOne.design === "review" || readOne.design === "sketches" ? { design: readOne.design } : {}), ...(readOne.unasked === true ? { unasked: true as const } : {}) };
}
// Ce qu'une carte du chef attend de lui, en une phrase, selon sa sorte ; une sorte que l'app ne connaît pas est dite telle quelle.
const WHO_M_AWAITING_OF_CHEF: Readonly<Record<string, string>> = {
  blocked: "Blocked: a ticket cannot go on without you.",
  "merge-by-hand": "Green, but not merged: merge it yourself.",
  "product-question": "A product question waits for your answer.",
  abandoned: "The kitchen gave this ticket up.",
  "manager-epic-question": "The manager asked you a question before splitting this epic: it waits for your answer.",
  "manager-parked": "Parked for you by a waiting label of before parked: it waits for your answer.",
  "human-task": "A task for you, not for a cook: see what to do on GitHub.",
  "parked-chef": "Parked for you by the kitchen: it goes back on the rail once you answer.",
};
const sentenceOfChef = (kind: string): string => WHO_M_AWAITING_OF_CHEF[kind] ?? `Waits for you: ${kind}.`;

// Un ticket que le bloc `attend` nomme, et ce que `faits` en donne : son titre et l'adresse de son issue, nulle quand elle n'en a pas ;
// l'app n'en compose aucune. Une carte qui attend un autre humain du projet que le compte connecté (vue/connection-github/) : TODO la replie
// sous « Awaiting others », avec `qui` elle attend (logins GitHub) ; tout humain du projet l'ouvre et y répond.
export type ExpectedOfOthers = Expected & { qui: string[] };
export type Expected = { ticket: number; titre: string; url: string | null; chef?: CardOfChef; illisible?: string };
export type Facts = {
  etat: string;
  lu: string;
  quotaGithub?: QuotaGithub;
  // Le dépôt du projet, quand le compte GitHub de l'app ne peut pas y écrire (board/read.ts, `lectureSeule`) ; absent sinon, et quand GitHub ne l'a pas dit.
  lectureSeule?: { depot: string };
  questionDeDirection?: { question: string; derniere: string | null };
  carteJouer?: PlayCard;
  kitchenBoard?: KitchenBoard;
  compteurs: { rail: number; auTravail: number; aLaPass: number; attend: number; livres24h: number };
  // Ce qui attend le chef, une entrée par ticket (board/wait-of-chef.ts) ; absent, la liste n'est pas lue.
  attend?: Expected[];
  // Ce qui attend un autre humain du projet que le compte connecté : hors de `attend` et de toute colonne ; TODO le replie sous
  // « Awaiting others ». Absent quand rien n'attend un autre humain.
  attendAutres?: ExpectedOfOthers[];
  // What the pass merged on its proof and the chef looks at afterwards (board/look-github.ts): not counted, never waiting.
  toLookAt?: ToLookAt[];
};

// Une carte de TODO : `ouvrable` (s'ouvre sur son issue), `attendu` (attend le chef), `attend` (le bloc `attend`, mot pour mot), `ligne` et `signal` (line-card.ts), `fiche` (en-tête de sa fiche, card.ts),
// `todo` (question et choix d'une carte du chef lue de GitHub, card-todo.ts) et `etape` (sa colonne).
// `unasked` : parquée pour le chef sans question, l'échec de la cuisine : ni rouge, ni comptée, ni répondue ; la vue le dit.
export type Card = Partial<LineOfCard> & { ticket: number; titre?: string; ouvrable: boolean; attendu: boolean; attend: string[]; fiche: Header; todo?: CardOfTodo; chef?: CardOfChef; qui?: string[]; etape?: string; tableau?: { carte: BoardCard; colonne: string }; unasked?: true } & Door;
// `compte` : le nombre de ses cartes — ou `?`, pour TODO, tant que rien ne dit qui attend. `vide` : ce qui se lit à la place des cartes
// quand il n'y en a pas. `autres` : dans TODO, les cartes qui attendent un autre humain du projet, repliées sous « Awaiting others » après
// les siennes ; absent quand il n'y en a aucune.
export type Column = { nom: string; ton: string; compte: string; cartes: Card[]; vide: string; defile?: true; autres?: Card[] };
// `attendLu` : l'heure de la lecture de `status` dont vient le bloc — absente, il n'a pas été pris.
export type Rail = { colonnes: Column[]; hors: Card[]; aucunTicket?: true; attendLu?: string };
export type BlockRead = { bloc: string; a: string };
export type Board = {
  etat: string;
  mot?: string;
  ton?: string;
  compteurs: { libelle: string; nombre: number }[];
  rail: Rail;
  kitchenBoard?: KitchenBoard;
  // What the chef looks at after the pass merged it (`look:chef`): listed apart from `rail`, counted nowhere.
  toLookAt?: ToLookAt[];
  // The top of the project: the open epics in their groups, and the state line, from the board and main's reading.
  haut?: { epics: EpicGroups; ligne: StateLine };
  // Le dépôt du projet quand le compte GitHub de l'app ne peut pas y écrire : la vue l'ouvre en lecture seule, sans geste, et une ligne
  // en tête le dit. Absent : la vue ordinaire.
  lectureSeule?: { depot: string };
  // The long-term question of a project with no work (board/direction-card.ts); absent otherwise.
  questionDeDirection?: { question: string; derniere: string | null };
  carteJouer?: PlayCard;
  quotaGithub?: QuotaGithub;
};

// Ce qu'une lecture de `faits` donne à la vue : le tableau ; ou, sous un `titre` qui dit lequel, ce qui a été `rendu` à la place, mot pour
// mot, et en quoi ce n'est pas la forme (`informe`) ; ou l'échec de la veille, tel quel. `publieLe` : l'heure où GitHub a été lu pour ce
// rail — absent d'une lecture qui ne vient pas du tableau.
export type Drawable = { projet: string; demande: number; a: string; publieLe?: string; pause?: PauseOfReads } & ({ tableau: Board } | { titre: string; informe: string; rendu: string } | ({ titre: string } & Failure));

class Informs extends Error {}

const refuse = (field: string, expected: string): never => {
  throw new Informs(`“${field}” is not ${expected}`);
};
const object = (value: unknown, field: string): Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value) ? (value as Record<string, unknown>) : refuse(field, "an object");
const text = (value: unknown, field: string): string => (typeof value === "string" ? value : refuse(field, "a string"));
const whole = (value: unknown, field: string): number => (typeof value === "number" && Number.isSafeInteger(value) && value >= 0 ? value : refuse(field, "a non-negative integer"));
const hour = (value: unknown, field: string): string => (typeof value === "string" && !Number.isNaN(Date.parse(value)) ? value : refuse(field, "a time"));
const orNothing = <T>(value: unknown, field: string, read: (value: unknown, field: string) => T): T | null => (value === null ? null : read(value, field));
const textsRead = (value: unknown, field: string): string[] => (Array.isArray(value) ? value.map((oneOf, rank) => text(oneOf, `${field}[${rank}]`)) : refuse(field, "a list"));

function readOnlyRead(value: unknown): { lectureSeule?: { depot: string } } {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return {};
  const { depot: repository } = value as Record<string, unknown>;
  return typeof repository === "string" && repository !== "" ? { lectureSeule: { depot: repository } } : {};
}

function directionRead(value: unknown): { questionDeDirection?: { question: string; derniere: string | null } } {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return {};
  const { question, derniere } = value as Record<string, unknown>;
  return typeof question === "string" && question !== "" ? { questionDeDirection: { question, derniere: typeof derniere === "string" ? derniere : null } } : {};
}

function expectedRead(readOne: Record<string, unknown>, which: string): Expected {
  const base = { ticket: whole(readOne.ticket, `${which}.ticket`), titre: typeof readOne.titre === "string" ? readOne.titre : "" };
  try {
    const chef = chefRead(readOne.chef);
    return { ticket: base.ticket, titre: text(readOne.titre, `${which}.titre`), url: orNothing(readOne.url, `${which}.url`, text), ...(chef === undefined ? {} : { chef }) };
  } catch (error) {
    if (error instanceof Informs) return { ticket: base.ticket, titre: base.titre, url: null, illisible: error.message };
    throw error;
  }
}

// The cards to look at as `faits` carries them (board/look-github.ts wrote them); one without its ticket and PR is left out.
const lookRead = (raw: unknown): ToLookAt[] => (Array.isArray(raw) ? raw.filter((one): one is ToLookAt => typeof one?.ticket === "number" && typeof one.pr === "number" && Array.isArray(one.images)) : []);

// L'entrée de TODO d'un ticket que `faits` porte : celle qui attend le compte connecté, ou un autre humain du projet.
export const entryOf = (facts: Pick<Facts, "attend" | "attendAutres"> | undefined, ticket: unknown): Expected | undefined =>
  facts?.attend?.find((candidate) => candidate.ticket === ticket) ?? facts?.attendAutres?.find((candidate) => candidate.ticket === ticket);

export function understand(output: string): Facts | { informe: string } {
  if (output.trim() === "") return { informe: "the command returned nothing" };
  let readOne: unknown;
  try {
    readOne = JSON.parse(output);
  } catch {
    return { informe: "this is not JSON" };
  }
  try {
    const root = typeof readOne === "object" && readOne !== null && !Array.isArray(readOne) ? (readOne as Record<string, unknown>) : refuse("the output", "an object");
    const counters = object(root.compteurs, "compteurs");
    return {
      etat: text(root.etat, "etat"),
      lu: hour(root.lu, "lu"),
      ...quotaRead(root.quotaGithub),
      ...readOnlyRead(root.lectureSeule),
      ...directionRead(root.questionDeDirection),
      ...playRead(root.carteJouer),
      ...boardOfFacts(root.kitchenBoard),
      compteurs: {
        rail: whole(counters.rail, "compteurs.rail"),
        auTravail: whole(counters.auTravail, "compteurs.auTravail"),
        aLaPass: whole(counters.aLaPass, "compteurs.aLaPass"),
        attend: whole(counters.attend, "compteurs.attend"),
        livres24h: whole(counters.livres24h, "compteurs.livres24h"),
      },
      ...(root.attend === undefined
        ? {}
        : {
            attend: (Array.isArray(root.attend) ? root.attend : refuse("attend", "a list")).map((expected: unknown, rank) => expectedRead(object(expected, `attend[${rank}]`), `attend[${rank}]`)),
          }),
      ...(root.toLookAt === undefined ? {} : { toLookAt: lookRead(root.toLookAt) }),
      ...(root.attendAutres === undefined
        ? {}
        : {
            attendAutres: (Array.isArray(root.attendAutres) ? root.attendAutres : refuse("attendAutres", "a list")).map((expected: unknown, rank) => {
              const which = `attendAutres[${rank}]`;
              const readOne = object(expected, which);
              return { ...expectedRead(readOne, which), qui: textsRead(readOne.qui, `${which}.qui`) };
            }),
          }),
    };
  } catch (error) {
    if (error instanceof Informs) return { informe: error.message };
    throw error;
  }
}

export const isOutsideLine = (reading: object): boolean => "horsLigne" in reading && reading.horsLigne === true;
// Une lecture de GitHub qui a raté, hors ligne ou non — appels limités, refusés, sans réponse à temps (board/rail.ts, `duTableau`) : elle
// ne dit rien de ce que GitHub tient encore. Rien ne s'efface ; la vue garde le dernier rail lu et dit depuis quand il est périmé.
export const isMissedOfBoard = (reading: object): boolean => "erreur" in reading && "duTableau" in reading && reading.duTableau === true;

export function titleOfFailure({ atteinte: reached, duTableau: ofBoard }: Failure, withoutAnswer = "REACHED, BUT `facts` DID NOT ANSWER"): string {
  if (ofBoard === true) return "NOT READ FROM GITHUB";
  return reached ? withoutAnswer : "NOT REACHED";
}

// Une lecture de la veille, et ce qui s'en dessine. Sans faits, rien n'est dessiné : le titre dit quel cas, et ce qui a été obtenu suit.
function read(reading: Reading, awaiting?: BlockRead): { faits?: Facts; recue: Drawable } {
  if ("erreur" in reading) return { recue: { ...reading, titre: titleOfFailure(reading) } };
  const { projet: project, demande: request, a } = reading;
  const rendered = reading.sorties.find(({ commande: command }) => command === COMMAND)?.texte ?? "";
  const facts = understand(rendered);
  if ("informe" in facts) return { recue: { projet: project, demande: request, a, titre: "THE STATION DID NOT RETURN THE SHAPE OF `facts`", informe: facts.informe, rendu: rendered } };
  const publishedThe = "publieLe" in reading && typeof reading.publieLe === "string" ? { publieLe: reading.publieLe } : {};
  const paused = "pause" in reading && typeof reading.pause === "object" && reading.pause !== null ? { pause: reading.pause as PauseOfReads } : {};
  return { faits: facts, recue: { projet: project, demande: request, a, ...publishedThe, ...paused, tableau: board(facts, awaiting, { at: a, main: reading.mainVerte, images: reading.imagesDesRevues }) } };
}

const TONES_OF_PROJECT = new Map([
  ["ouverte", "vert"],
  ["retenue", "jaune"],
  ["arrêtée", "rouge"],
  ["éteinte", "rouge"],
]);
// Le mot et, s'il est de la liste, sa couleur : un mot inconnu n'en porte aucune.
// `mot` : ce qui s'affiche à sa place, en anglais (words-of-state.ts) ; `etat` reste la valeur lue.
const colored = (tones: ReadonlyMap<string, string>, state: string): { etat: string; mot?: string; ton?: string } => {
  const your = tones.get(state);
  const word = wordOfState(state);
  return { etat: state, ...(word === state ? {} : { mot: word }), ...(your === undefined ? {} : { ton: your }) };
};

export function duration(ms: number): string {
  const seconds = Math.max(0, Math.floor(ms / 1000));
  if (seconds < 60) return `${seconds} s`;
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes} min`;
  if (minutes < 24 * 60) return `${Math.floor(minutes / 60)} h ${String(minutes % 60).padStart(2, "0")}`;
  return `${Math.floor(minutes / (24 * 60))} d`;
}

// Seule une adresse https s'ouvre : rien de ce que GitHub rend n'est lancé comme un fichier ou un programme.
const openable = (url: string) => URL.parse(url)?.protocol === "https:";

// La liste de ce qui attend le chef, et la colonne où une carte sans étape connue est posée : un ticket pas encore pris est sur le rail.
const AWAITING_YOU = "Awaiting you";
const THE_KITCHEN = "the kitchen";
const ON_THE_RAIL = "On the rail";
const NO_NUMBER = "no ticket at the head of a line of the `attend` block";
const NO_EXPECTED = "no ticket in `attend`, according to `facts`";
const NOTHING_N_AWAITING = "nothing awaits you";
const blockEmpty = ({ bloc: block }: BlockRead) => /^(awaiting|attend)\s+(nothing awaits the chef|rien n'attend le chef)\s*$/.test(block.split("\n")[0] ?? "");
const NOTHING_OF_READ = "not read: this station's runtime does not give `attend` in `facts`, and the `attend` block of the station's “status” step was not taken for this project. This is not “nothing awaits you” — the tickets stay in their columns";

// La liste de ce qui attend le chef (TODO, « Awaiting you »), que la vue pose carte par carte, en rouge, dans la colonne de son étape (`etape`). Un ticket qui attend une décision du chef est dans TODO, et là seulement,
// dès que la file le nomme (`attend` de `faits`, ou en tête d'une ligne du bloc `attend` de `status`) ; l'ordre est celui du bloc, le plus ancien d'abord, puis celui de `faits`.
export function rail(facts: Facts, awaiting?: BlockRead): Rail {
  const ofOthers = new Map((facts.attendAutres ?? []).map((expected) => [expected.ticket, expected]));
  const saidOnes = new Map<number, string[]>();
  for (const entry of awaiting === undefined ? [] : ticketsOf(awaiting.bloc)) saidOnes.set(entry.ticket, [...(saidOnes.get(entry.ticket) ?? []), saysOf(entry)]);
  for (const { ticket } of facts.attend ?? []) if (!saidOnes.has(ticket)) saidOnes.set(ticket, []);

  // La carte d'un ticket qui attend : ce que `faits.attend` en donne — son titre s'il y en a un, son adresse si GitHub l'a
  // rendue —, puis ce que la file dit de lui.
  const card = (ticket: number): Card => {
    const gives = facts.attend?.find((expected) => expected.ticket === ticket) ?? ofOthers.get(ticket);
    const url = gives?.url;
    const title = gives?.titre === undefined || gives.titre === "" ? undefined : gives.titre;
    const said = saidOnes.get(ticket) ?? (ofOthers.has(ticket) ? [] : undefined);
    // Sans carte du chef, ou une carte qui ne demande rien : l'échec de la cuisine, jamais une carte de TODO.
    const chef = gives?.illisible !== undefined || gives?.chef?.unasked === true ? undefined : gives?.chef;
    const unasked = gives?.illisible === undefined && chef === undefined;
    // La carte du chef lue de GitHub, dans la forme de toute carte de TODO : sa question n'est dite qu'une fois, sur la carte.
    const ofChef = said === undefined || chef === undefined ? undefined : cardOfChefOfTodo(chef);
    const line: LineOfCard = gives?.illisible !== undefined ? lineUnreadable() : chef === undefined ? { ligne: NOT_ASKED, signal: NOT_ASKED_NEXT } : lineAwaitingMe(sentenceOfChef(chef.sorte));
    const setOne: Card = {
      ticket,
      ...line,
      ...(title === undefined ? {} : { titre: title }),
      ouvrable: url != null && openable(url),
      attendu: said !== undefined,
      attend: said ?? [],
      ...(said === undefined ? {} : { etape: ON_THE_RAIL }),
      fiche: {
        ...header({ ...(title === undefined ? {} : { titre: title }), url }),
        ...(said === undefined ? {} : { attendu: chef !== undefined ? sentenceOfChef(chef.sorte) : unasked ? `${NOT_ASKED}. ${NOT_ASKED_NEXT}.` : line.ligne }),
      },
      ...(said !== undefined && chef !== undefined ? { chef } : {}),
      ...(ofChef === undefined ? {} : { todo: ofChef }),
      ...(unasked ? { unasked: true as const } : {}),
      dit: [],
    };
    // Ce qui attend le chef, ou un autre humain du projet, est parked pour lui : pour sa question — ou ce que sa carte attend —, sans date.
    if (said === undefined) return setOne;
    const others = saidOnes.has(ticket) ? undefined : ofOthers.get(ticket)?.qui.join(", ");
    return { ...setOne, parque: parkedOf(unasked ? THE_KITCHEN : (others ?? THE_CHEF), setOne.todo?.question ?? setOne.fiche.attendu, null) };
  };

  const others = (facts.attendAutres ?? []).filter(({ ticket }) => !saidOnes.has(ticket));
  const nothingOfRead = awaiting === undefined && facts.attend === undefined;
  const awaitingYou: Column = {
    nom: AWAITING_YOU,
    ton: "rouge",
    compte: nothingOfRead ? "?" : String(saidOnes.size),
    cartes: [...saidOnes.keys()].map(card),
    vide: nothingOfRead ? NOTHING_OF_READ : awaiting === undefined ? NO_EXPECTED : blockEmpty(awaiting) ? NOTHING_N_AWAITING : NO_NUMBER,
    ...(others.length === 0 ? {} : { autres: others.map(({ ticket, qui: who }) => ({ ...card(ticket), qui: who })) }),
  };
  return {
    colonnes: [awaitingYou],
    hors: [],
    ...(awaiting === undefined ? {} : { attendLu: awaiting.a }),
  };
}

function playRead(value: unknown): { carteJouer?: PlayCard } {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return {};
  const { commit, merged, neverPlayed } = value as Record<string, unknown>;
  return typeof commit === "string" && commit !== "" && Array.isArray(merged) ? { carteJouer: { commit, merged: merged.filter((title): title is string => typeof title === "string"), neverPlayed: neverPlayed === true } } : {};
}

export function board(facts: Facts, awaiting?: BlockRead, read?: { at: string; main?: { etat: "green" | "checking" | "red" | null }; images?: ImagesShare | undefined }): Board {
  const { compteurs: counters } = facts;
  return {
    ...colored(TONES_OF_PROJECT, facts.etat),
    compteurs: [
      { libelle: "rail", nombre: counters.rail },
      { libelle: "taken", nombre: counters.auTravail },
      { libelle: "at pass", nombre: counters.aLaPass },
      { libelle: "awaiting you", nombre: counters.attend },
      { libelle: "served 24 h", nombre: counters.livres24h },
    ],
    rail: rail(facts, awaiting),
    ...(facts.toLookAt === undefined ? {} : { toLookAt: facts.toLookAt }),
    ...(facts.lectureSeule === undefined ? {} : { lectureSeule: facts.lectureSeule }),
    ...(facts.questionDeDirection === undefined ? {} : { questionDeDirection: facts.questionDeDirection }),
    ...(facts.carteJouer === undefined ? {} : { carteJouer: facts.carteJouer }),
    ...(facts.quotaGithub === undefined ? {} : { quotaGithub: facts.quotaGithub }),
    ...(facts.kitchenBoard === undefined ? {} : { kitchenBoard: facts.kitchenBoard, haut: { epics: groupEpics(facts.kitchenBoard), ligne: stateLine(facts.kitchenBoard, read === undefined ? null : Date.parse(read.at), false, read?.main?.etat, read?.images) } }),
  };
}

const cardOfKanban = (given: Facts | undefined, ticket: unknown) => given?.kitchenBoard?.columns.flatMap(({ cards }) => cards).find((card) => card.ticket === ticket);
const epicOfKanban = (given: Facts | undefined, ticket: unknown) => given?.kitchenBoard?.epics?.find((epic) => epic.number === ticket);

// Les derniers faits de chaque projet, tenus par le process principal : la vue nomme un projet et un ticket, jamais une adresse. Le dernier
// bloc `attend` de chaque projet y est tenu aussi : il vient d'une autre lecture, et le rail se dessine des deux.
export function holdFacts() {
  const heldOnes = new Map<string, { faits: Facts; lecture: Reading }>();
  const blocks = new Map<string, BlockRead>();
  const factsOf = (project: unknown) => (typeof project === "string" ? heldOnes.get(project)?.faits : undefined);
  return {
    // Hors ligne, ou d'un tableau qui ne s'est pas lu, les derniers faits lus restent : la fiche, ses adresses et le rail s'y lisent.
    recevoir(reading: Reading): Drawable {
      const { faits: facts, recue: receivedOne } = read(reading, blocks.get(reading.projet));
      if (facts === undefined && isMissedOfBoard(reading)) return receivedOne;
      if (facts === undefined) heldOnes.delete(reading.projet);
      else heldOnes.set(reading.projet, { faits: facts, lecture: reading });
      return receivedOne;
    },
    // Ce que `status` vient de rendre pour un projet, son bloc mis à part : s'il change ce qui est dessiné, les derniers faits du projet
    // reviennent redessinés. Une lecture ratée retire tout de celle d'avant ; hors ligne, ou d'un tableau qui ne s'est pas lu, rien n'est
    // retiré et rien ne se redessine.
    attendre(shownOne: Shown): Drawable | undefined {
      if (isMissedOfBoard(shownOne)) return undefined;
      const before = blocks.has(shownOne.projet);
      const readEntry = "erreur" in shownOne ? undefined : shownOne;
      const block = readEntry?.attend === undefined ? undefined : { bloc: readEntry.attend, a: shownOne.a };
      if (block === undefined) blocks.delete(shownOne.projet);
      else blocks.set(shownOne.projet, block);
      const held = heldOnes.get(shownOne.projet);
      if (held === undefined || (!before && block === undefined)) return undefined;
      return read(held.lecture, block).recue;
    },
    // Les projets dont `status` est lu désormais — celui qui est affiché, ou tous. Ce qu'il a rendu pour un projet qui n'en
    // est plus est lâché. Rend ce qui est à redessiner, sans lui.
    veiller(projects: readonly string[]): Drawable[] {
      return [...blocks.keys()].filter((project) => !projects.includes(project)).flatMap((project) => {
        blocks.delete(project);
        const held = heldOnes.get(project);
        return held === undefined ? [] : [read(held.lecture).recue];
      });
    },
    adresse(project: unknown, ticket: unknown): string | undefined {
      const given = factsOf(project);
      const url = entryOf(given, ticket)?.url ?? cardOfKanban(given, ticket)?.url ?? epicOfKanban(given, ticket)?.url;
      return url != null && openable(url) ? url : undefined;
    },
    // La carte du chef d'un ticket, lue de GitHub à la dernière lecture (board/todo-github.ts). Rien pour un ticket qui n'en a pas.
    chef(project: unknown, ticket: unknown): CardOfChef | undefined {
      const given = factsOf(project);
      return entryOf(given, ticket)?.chef;
    },
    // The card to look at of a ticket, as the last reading carries it; nothing for a ticket that has none.
    look(project: unknown, ticket: unknown): ToLookAt | undefined {
      return factsOf(project)?.toLookAt?.find((card) => card.ticket === ticket);
    },
    pr(project: unknown, ticket: unknown): string | undefined {
      const given = factsOf(project);
      const url = cardOfKanban(given, ticket)?.pr?.url ?? epicOfKanban(given, ticket)?.pr?.url;
      return url != null && openable(url) ? url : undefined;
    },
    // Les derniers faits lus d'un projet, et l'heure de leur lecture : les gestes en tirent leur adresse.
    dernier(project: unknown): { faits: Facts; a: string } | undefined {
      const held = typeof project === "string" ? heldOnes.get(project) : undefined;
      return held === undefined ? undefined : { faits: held.faits, a: held.lecture.a };
    },
    // Ce que le dernier bloc `attend` dit de ce ticket, ligne pour ligne, et son titre si `faits` le donne. Rien quand le bloc ne le nomme pas.
    attendu(project: unknown, ticket: unknown): { lignes: string[]; titre?: string } | undefined {
      const block = typeof project === "string" ? blocks.get(project) : undefined;
      if (block === undefined || typeof ticket !== "number") return undefined;
      const entries = ticketsOf(block.bloc).filter((expected) => expected.ticket === ticket);
      if (entries.length === 0) return undefined;
      const title = entryOf(heldOnes.get(project as string)?.faits, ticket)?.titre;
      return { lignes: entries.flatMap(({ ligne: line, suite }) => [line, ...suite]), ...(title === undefined || title === "" ? {} : { titre: title }) };
    },
    ticket(project: unknown, ticket: unknown): { etat?: string; titre?: string } | undefined {
      const given = factsOf(project);
      const expected = entryOf(given, ticket);
      if (expected === undefined) return undefined;
      return expected.titre === "" ? {} : { titre: expected.titre };
    },
    oublier(): void {
      heldOnes.clear();
      blocks.clear();
    },
  };
}
