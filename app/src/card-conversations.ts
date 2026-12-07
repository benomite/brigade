// #5402 — la conversation de chaque carte avec son second, tenue ici, en mémoire seulement : rien n'est écrit sur disque, et un registre neuf
// (l'app relancée) n'en a aucune. Ouvrir une carte ne lance rien : `claude` part au premier message du chef, en mode headless
// (`-p`, `--output-format stream-json`) dans le dossier du projet, avec les arguments du second de la carte (second/card/launch.ts). Le
// `--allowedTools Bash` : en `-p` rien ne peut demander la permission, et le second lit et écrit son issue par `gh` ; le crochet de garde
// (guard.ts) refuse toujours tout ce qui sort de sa carte. Le crochet de parking lui donne la commande pour parquer. Le numéro de session qu'il rend est gardé ; chaque message suivant relance `claude -p --resume <session>`. Un tour à la fois par carte.
import { argumentsOfCard } from "./second/card/launch.ts";
import { hooksOfParking } from "./second/hook-of-parking.ts";

export type Line = { de: "chef" | "second" | "note"; texte: string };
export type Conversation = { messages: Line[]; enCours: boolean; erreur?: string };
export type Run = { code: number | null; sortie: string; erreur?: string };
export type Runner = (command: string, args: string[], folder: string) => Promise<Run>;
export type Sent = { envoye: true } | { refus: string };

type Held = { messages: Line[]; enCours: boolean; erreur?: string; session?: string };

const UNKNOWN_SESSION = /no conversation found|session.*not found|unknown session/i;

// Ce que dit un tour : le numéro de session et la réponse, lus des lignes JSON du flux.
function readTurn(output: string): { session?: string; reponse?: string; erreur?: string } {
  let session: string | undefined;
  let answer: string | undefined;
  let error: string | undefined;
  for (const line of output.split("\n")) {
    let event: { type?: unknown; session_id?: unknown; result?: unknown; is_error?: unknown };
    try {
      event = JSON.parse(line);
    } catch {
      continue;
    }
    if (typeof event !== "object" || event === null) continue;
    if (typeof event.session_id === "string") session = event.session_id;
    if (event.type === "result" && typeof event.result === "string") {
      if (event.is_error === true) error = event.result;
      else answer = event.result;
    }
  }
  return { ...(session === undefined ? {} : { session }), ...(answer === undefined ? {} : { reponse: answer }), ...(error === undefined ? {} : { erreur: error }) };
}

export function openCardConversations(options: { claude: string; node: string; run: Runner; surChangement?(project: string, ticket: number): void }) {
  const held = new Map<string, Held>();
  const key = (project: string, ticket: number) => `${project}#${ticket}`;

  const seen = (one: Held | undefined): Conversation => ({ messages: [...(one?.messages ?? [])], enCours: one?.enCours ?? false, ...(one?.erreur === undefined ? {} : { erreur: one.erreur }) });

  // Un tour de `claude`, en reprise (`session`) ou neuf.
  async function turn(card: { depot: string; numero: number; dossier: string }, message: string, session: string | undefined): Promise<{ session?: string; reponse?: string; erreur?: string; inconnue?: boolean }> {
    const args = [...argumentsOfCard({ node: options.node, depot: card.depot, numero: card.numero, reprise: false, others: [hooksOfParking({ node: options.node, cible: { nom: card.depot, depot: card.depot } })] }), "--allowedTools", "Bash", "-p", message, "--output-format", "stream-json", "--verbose", ...(session === undefined ? [] : ["--resume", session])];
    let run: Run;
    try {
      run = await options.run(options.claude, args, card.dossier);
    } catch (error) {
      return { erreur: `claude could not start (${error instanceof Error ? error.message : String(error)})` };
    }
    const read = readTurn(run.sortie);
    if (run.erreur !== undefined) return { erreur: `claude could not start (${run.erreur})` };
    const failure = read.erreur ?? (run.code === 0 ? undefined : `claude exited with code ${run.code}`);
    if (failure !== undefined || read.reponse === undefined) {
      const reason = failure ?? "the turn ended without an answer";
      return { erreur: reason, inconnue: session !== undefined && UNKNOWN_SESSION.test(`${reason} ${run.sortie}`) };
    }
    return read;
  }

  return {
    // La conversation d'une carte : rien n'est lancé pour la lire.
    lire(project: string, ticket: number): Conversation {
      return seen(held.get(key(project, ticket)));
    },
    async envoyer(project: string, card: { depot: string; numero: number; dossier: string }, message: unknown): Promise<Sent> {
      if (typeof message !== "string" || message.trim() === "") return { refus: "nothing was sent: the message is empty" };
      const k = key(project, card.numero);
      const one = held.get(k) ?? { messages: [], enCours: false };
      held.set(k, one);
      if (one.enCours) return { refus: "nothing was sent: the second is still answering the previous message of this card" };
      one.enCours = true;
      delete one.erreur;
      one.messages.push({ de: "chef", texte: message });
      const changed = () => options.surChangement?.(project, card.numero);
      changed();
      let result = await turn(card, message, one.session);
      if (result.inconnue) {
        delete one.session;
        one.messages.push({ de: "note", texte: "The previous conversation of this card could not be resumed: a new one started from the issue." });
        result = await turn(card, message, undefined);
      }
      if (result.session !== undefined) one.session = result.session;
      if (result.reponse !== undefined && result.erreur === undefined) one.messages.push({ de: "second", texte: result.reponse });
      else one.erreur = result.erreur ?? "the turn ended without an answer";
      one.enCours = false;
      changed();
      return { envoye: true };
    },
  };
}
