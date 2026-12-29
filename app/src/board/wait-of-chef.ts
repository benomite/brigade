// Ce qui attend le chef, lu de GitHub seul : le TODO de l'app et la file du second (second/file.ts) sont cette lecture, le même bloc
// `awaiting` (rail.ts `blocAwaiting`), sans tableau de cuisine ni station.
// Une entrée est un fait de GitHub : une issue ouverte `parked:chef` (carte posée par le dernier commentaire de la cuisine, réponse par
// Answer, board/parked-chef-github.ts) ou au label `human`. Chaque entrée dit sa question puis son geste ; le bloc les range de la plus
// ancienne à la plus récente et dit « nothing awaits the chef » s'il n'y en a aucune. Une lecture qui échoue n'est jamais « rien
// n'attend » : elle dit pourquoi.
import type { Share } from "../vue/connection-github/cards-assigned.ts";
import type { CallGitHub } from "../account/board/client.ts";
import { ticketStore, ticketUrl, type TicketProvider } from "../ticket-store/provider.ts";
import type { IssueParkedForTheChef, ReadOfBoardOfRepository, LineOfTheFile, BoardRead } from "./read.ts";
import { LABELS } from "../../../runtime/src/shared/labels.ts";
import { withDesigns } from "./card-facts.ts";
import type { KitchenBoard } from "./kitchen-board.ts";
import { blockAwaiting } from "../../../runtime/src/shared/second/block-awaiting.ts";
import { parkedChefCard, LABEL_PARKED_CHEF, askedAt, KIND_PARKED_CHEF, NOT_ASKED, NOT_ASKED_NEXT } from "./parked-chef-github.ts";
import { readToLookAtKept } from "./look-github.ts";
import { shapeOfChef, type CardOfChef } from "./todo-github.ts";
const { human: LABEL_HUMAN } = LABELS;
const KIND_HUMAN = "human-task";
// Une entrée : son ticket, depuis quand elle attend, sa ligne (question puis geste) et ce que sa carte de TODO en fait.
// `depuis` : quand la demande de la carte a été postée (`askedAt`) ; sans demande de la cuisine, quand `parked:chef` a été posé
// si le kanban le sait ; sinon nul. La création de l'issue n'est jamais une attente.
export type WaitOfChef = {
  ticket: number;
  titre: string;
  url: string;
  depuis: string | null;
  quoi: "carte";
  ligne: string;
  chef?: CardOfChef;
  // Les logins de ses assignés sur GitHub, quand elle en a : qui elle attend, à la place du chef (vue/connection-github/).
  assignes?: string[];
};
// Ce que la lecture rend : les entrées et l'heure de la lecture — ou pourquoi rien ne se lit. `horsLigne` : GitHub n'a
// pas été joint du tout. `illisibles` : les lignes du bloc qui ne sont pas des entrées — ce qui ne se lit pas.
export type WaitRead = { lue: true; lu: string; attentes: WaitOfChef[]; illisibles: string[] } | { lue: false; raison: string; horsLigne?: true };
type Raw = Record<string, unknown>;
const object = (value: unknown): Raw | null => (typeof value === "object" && value !== null && !Array.isArray(value) ? (value as Raw) : null);
const list = (value: unknown): Raw[] => (Array.isArray(value) ? value.flatMap((oneOf: unknown) => { const o = object(oneOf); return o === null ? [] : [o]; }) : []);
const text = (value: unknown): string => (typeof value === "string" ? value : "");
const date = (value: unknown): string | null => (typeof value === "string" && !Number.isNaN(Date.parse(value)) ? value : null);
const labelsOf = (issue: Raw): string[] => list(issue.labels).flatMap(({ name }) => (typeof name === "string" ? [name] : []));

class Refusal extends Error {}
class OutsideLine extends Error {}

// La ligne d'une carte du chef : sa question, puis comment y répondre — un choix de la carte, ou ses propres mots.
function lineOfTheCard({ sorte: kind, texte: said, design, unasked }: CardOfChef): string {
  if (unasked === true) return `${NOT_ASKED}. ${NOT_ASKED_NEXT}.`;
  const { question, choix: choice } = shapeOfChef(said);
  if (kind === KIND_HUMAN) return `${question} — on its Todo card: see what to do on GitHub`;
  if (design !== undefined) return `${question} — on its Todo card: open the ${design === "review" ? "review" : "sketches"}`;
  if (kind === KIND_PARKED_CHEF && question !== null && choice.length > 0) return `${question} — on its Todo card: ${choice.map(({ texte: wording }) => `“${wording}”`).join(" or ")} — or answer in your own words`;
  if (kind === KIND_PARKED_CHEF && question !== null) return `${question} — on its Todo card: Answer, in your own words — the ticket goes back on the rail`;
  const reply = choice.length === 0 ? "answer on its Todo card, in your own words" : `answer on its Todo card: ${choice.map(({ texte: wording }) => `“${wording}”`).join(" or ")} — or in your own words`;
  return `${question ?? `A ${kind} card without its question: what does it ask you?`} — ${reply}`;
}

// Ce qui attend le chef dans `depot`, lu de GitHub par `appeler` (le `GET` de l'app, conditionnel, ou le `gh` du poste pour le
// second) ; `maintenant` borne les durées du bloc. `parqueesPourLeChef` : les issues `parked:chef` et `human` que la lecture du
// rail a déjà tirées de sa liste ; sans elles, la liste de chaque label est lue.
export async function readWhatAwaitingTheChef(options: { depot: string; appeler: CallGitHub; maintenant?: () => Date; parqueesPourLeChef?: readonly IssueParkedForTheChef[]; provider?: TicketProvider }): Promise<WaitRead> {
  const { depot: repository, appeler: call } = options;
  const read = async (path: string): Promise<unknown> => {
    const answer = await call(path).catch((error: unknown) => {
      throw new OutsideLine(error instanceof Error ? error.message : String(error));
    });
    if (answer.status !== 200) throw new Refusal(`GitHub answered HTTP ${answer.status} on ${path.split("?")[0]}`);
    return answer.data;
  };
  const tickets = ticketStore(options.provider, repository, read);

  try {
    const readOne = (options.maintenant ?? (() => new Date()))().toISOString();
    // Les issues `parked:chef` que la lecture du rail a déjà listées ne se relisent pas (le budget GitHub de l'app, budget-github.ts).
    const labelled = new Map(options.parqueesPourLeChef?.map(({ ticket, etiquetee }) => [ticket, etiquetee ?? null]));
    const alreadyListed = options.parqueesPourLeChef?.map(({ ticket, titre: title, url, creee: created, labels, assignes }): Raw => ({ number: ticket, title: title, html_url: url, created_at: created, labels: labels.map((name) => ({ name })), assignees: (assignes ?? []).map((login) => ({ login })) }));
    const ofLabel = async (label: string) => (await tickets.open(label)).filter((issue) => issue.pull_request === undefined && typeof issue.number === "number" && labelsOf(issue).includes(label));
    const listed = alreadyListed ?? [...new Map((await Promise.all([LABEL_PARKED_CHEF, LABEL_HUMAN].map(ofLabel))).flat().map((issue) => [issue.number, issue])).values()];
    const parked = await Promise.all(listed.map((issue) => (labelsOf(issue).includes(LABEL_PARKED_CHEF) ? tickets.allComments(issue.number as number) : Promise.resolve([])).then((readOnes) => ({ issue, lus: readOnes }))));
    const waits: WaitOfChef[] = parked.map(({ issue, lus: readOnes }) => {
      const chef: CardOfChef = labelsOf(issue).includes(LABEL_PARKED_CHEF) ? parkedChefCard(readOnes) : { sorte: KIND_HUMAN, texte: text(issue.title), tache: true };
      // A review judged by a named human waits for that human, whoever the issue is assigned to.
      const assignes = chef.juge === undefined ? list(issue.assignees).flatMap(({ login }) => (typeof login === "string" ? [login] : [])) : [chef.juge];
      return {
        ticket: issue.number as number,
        titre: text(issue.title),
        url: text(issue.html_url) || ticketUrl(options.provider, repository, issue.number as number),
        ...(assignes.length === 0 ? {} : { assignes }),
        depuis: askedAt(readOnes) ?? date(labelled.get(issue.number as number)),
        quoi: "carte",
        ligne: lineOfTheCard(chef),
        chef,
      };
    });
    // La plus ancienne d'abord ; une entrée sans durée connue, en dernier.
    const instant = (iso: string | null) => (iso === null ? Infinity : Date.parse(iso));
    waits.sort((a, b) => (instant(a.depuis) === instant(b.depuis) ? 0 : instant(a.depuis) - instant(b.depuis)) || a.ticket - b.ticket);
    return { lue: true, lu: readOne, attentes: waits, illisibles: [] };
  } catch (error) {
    const said = (error instanceof Error ? error.message : String(error)).split("\n")[0]?.replace(/[.\s]+$/, "") ?? "";
    const reason = `What awaits the chef in ${repository} was not read from GitHub: ${said}.`;
    return error instanceof OutsideLine ? { lue: false, raison: reason, horsLigne: true } : { lue: false, raison: reason };
  }
}

// Les entrées comme lignes de la file, dans la forme que le bloc `awaiting` écrit (rail.ts, `blocAwaiting`).
export const fileOfChef = (waits: readonly WaitOfChef[]): LineOfTheFile[] =>
  waits.map(({ ticket, titre: title, depuis: since, quoi: what, ligne: line }) => ({ nom: `#${ticket}`, ticket, titre: title === "" ? null : title, quoi: what, depuis: since, ligne: line }));

// Le bloc `awaiting` de ce qui attend le chef, de sa tête à `end awaiting` : ce que le second relaie, et ce que le TODO
// de l'app lit.
export const blockOfChef = ({ lu: readOne, attentes: waits, illisibles: unreadable }: { lu: string; attentes: readonly WaitOfChef[]; illisibles: readonly string[] }): string[] =>
  blockAwaiting({ file: fileOfChef(waits), bilans: [...unreadable], lu: readOne });

// La lecture du rail, dont ce qui attend le chef est cette lecture, et rien d'autre : la file du bloc `awaiting` de `status` et
// `faits.attend`, que TODO dessine, dans le même ordre. `autres` : les entrées qui attendent un autre humain que le compte connecté,
// repliées sous « Awaiting others » (`faits.attendAutres`) — hors de la file.
export function withTheWaitOfChef(readOne: BoardRead, { attentes: waits, illisibles: unreadable, autres: others = [] }: { attentes: readonly WaitOfChef[]; illisibles: readonly string[]; autres?: Share<WaitOfChef>["autres"] }): BoardRead {
  const said = ({ ticket, titre: title, url, chef }: WaitOfChef) => ({
    ticket,
    titre: title,
    url,
    ...(chef === undefined ? {} : { chef }),
  });
  const awaiting = waits.map(said);
  // On the board, a card the chef answers through a design view says so, and one assigned to someone else is a record.
  const board = readOne.faits.kitchenBoard as KitchenBoard | undefined;
  const placed = board === undefined ? undefined : { ...board, columns: withDesigns(board.columns, new Map(waits.flatMap(({ ticket, chef }) => (chef?.design === undefined ? [] : [[ticket, chef.design] as const]))), new Set(others.map(({ attente }) => attente.ticket)), new Set(waits.flatMap(({ ticket, chef }) => (chef?.unasked === true ? [ticket] : [])))) };
  return {
    ...readOne,
    file: fileOfChef(waits),
    bilans: [...unreadable],
    faits: { ...readOne.faits, ...(placed === undefined ? {} : { kitchenBoard: placed }), attend: awaiting, ...(others.length === 0 ? {} : { attendAutres: others.map(({ attente: wait, qui: who }) => ({ ...said(wait), qui: who })) }), compteurs: { ...(object(readOne.faits.compteurs) ?? {}), attend: awaiting.filter(({ chef }) => chef?.unasked !== true).length } },
  };
}

// La lecture du rail, avec ce qui attend le chef lu de GitHub comme le second le lit (main.ts) : l'app ne dit jamais autre
// chose que lui. Pas lu : une lecture ratée, jamais un TODO vide. `partager` : les cartes qui attendent le compte connecté,
// et celles qui attendent un autre humain (vue/connection-github/).
export async function withWhatAwaitingTheChef(readOne: ReadOfBoardOfRepository, call: CallGitHub, share?: (waits: WaitOfChef[]) => Promise<Share<WaitOfChef>>, provider?: TicketProvider): Promise<ReadOfBoardOfRepository> {
  if (!readOne.lu) return readOne;
  const wait = await readWhatAwaitingTheChef({ depot: readOne.depot, appeler: call, maintenant: () => new Date(readOne.luLe), ...(provider === undefined ? {} : { provider }), ...(readOne.parqueesPourLeChef === undefined ? {} : { parqueesPourLeChef: readOne.parqueesPourLeChef }) });
  if (!wait.lue) return { lu: false, depot: readOne.depot, luLe: readOne.luLe, raison: wait.raison, ...(wait.horsLigne === undefined ? {} : { horsLigne: true as const }) };
  // What the pass merged on its proof and the chef looks at afterwards (`look:chef`): listed apart, never a waiting ticket, never counted.
  const look = await readToLookAtKept({ depot: readOne.depot, appeler: call, now: Date.parse(readOne.luLe), ...(provider === undefined ? {} : { provider }) });
  const withLook = (read: BoardRead): BoardRead => (look === undefined || look.length === 0 ? read : { ...read, faits: { ...read.faits, toLookAt: look } });
  if (share === undefined) return withLook(withTheWaitOfChef(readOne, wait));
  const { siennes: itsOwn, autres: others } = await share(wait.attentes);
  return withLook(withTheWaitOfChef(readOne, { ...wait, attentes: itsOwn, autres: others }));
}
