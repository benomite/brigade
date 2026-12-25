// The chef's two answers to a card to look at (board/look-github.ts), played on the ticket's issue with the chef's token:
//   - Dismiss: `look:chef` is removed, in one gesture;
//   - a remark: one new ticket on the rail (`product`, `fire`) whose body links the ticket and the PR and quotes the remark, then
//     `look:chef` removed. A failure never files twice: a retry reads the open tickets for the one already filed (its key is in its body)
//     and plays only the missing step.
import { ticketStore } from "../ticket-store/provider.ts";
import { LABEL_LOOK, forgetToLookAt } from "../board/look-github.ts";
import { LENGTH_MAX } from "../discussion.ts";
import type { ToLookAt, LookSent } from "../../../runtime/src/shared/to-look-at.ts";
import type { ClientOfTheAnswer } from "./answer-github.ts";

const message = (error: unknown) => (error instanceof Error ? error.message : String(error));
const UNKNOWN = "nothing was sent: this card is not on the last reading, read again";
// The remarks tried and not finished, by card: the number of the ticket once it exists.
const tried = new Map<string, { filed?: number }>();

async function unlabel(repository: string, card: ToLookAt, client: ClientOfTheAnswer): Promise<string | null> {
  try {
    const removed = await ticketStore(client.provider, repository, client.lire, client.ecrire).unlabel(card.ticket, LABEL_LOOK);
    if (removed.status === 200 || removed.status === 404) return forgetToLookAt(repository), null;
    return `HTTP ${removed.status}`;
  } catch (error) {
    return message(error);
  }
}

export async function dismissLook({ depot: repository, card, client }: { depot: string; card: ToLookAt | undefined; client: ClientOfTheAnswer }): Promise<LookSent> {
  if (card === undefined) return { notSent: UNKNOWN };
  const failure = await unlabel(repository, card, client);
  return failure === null ? { sent: `#${card.ticket} dismissed` } : { notSent: `nothing was changed: \`${LABEL_LOOK}\` was not removed from #${card.ticket} (${failure})` };
}

export async function remarkOnLook({ depot: repository, card, remark, client }: { depot: string; card: ToLookAt | undefined; remark: unknown; client: ClientOfTheAnswer }): Promise<LookSent> {
  if (card === undefined) return { notSent: UNKNOWN };
  const words = typeof remark === "string" ? remark.trim() : "";
  if (words === "" || words.length > LENGTH_MAX / 2 || words.includes("\0")) return { notSent: "nothing was sent: this remark is empty or too long" };
  // The key of the card: its ticket and its PR, so a retry finds the ticket the first try filed.
  const key = `lookremark${card.ticket}x${card.pr}`;
  const memory = `${repository}#${key}`;
  const store = ticketStore(client.provider, repository, client.lire, client.ecrire);
  // The ticket already filed with this key, among the open tickets (a search would lag); null when GitHub cannot be read.
  const filedOf = async (): Promise<number | null | undefined> => {
    const read = async (path: string): Promise<unknown> => {
      const answer = await client.lire(path);
      if (answer.status !== 200) throw new Error(`HTTP ${answer.status}`);
      return answer.data;
    };
    try {
      const found = (await ticketStore(client.provider, repository, read).open()).find((one) => typeof one.body === "string" && one.body.includes(key));
      return typeof found?.number === "number" ? found.number : undefined;
    } catch {
      return null;
    }
  };
  let filed = tried.get(memory)?.filed;
  if (tried.has(memory) && filed === undefined) {
    const there = await filedOf();
    if (there === null) return { unknown: `GitHub could not be read to check whether your remark was already filed: send it again, it is not filed twice` };
    filed = there;
  }
  if (filed === undefined) {
    tried.set(memory, {});
    let status = 0;
    let failure = "";
    try {
      const body = `<!-- brigade:look-remark ${key} -->\nA remark on #${card.ticket} (${card.url}), whose screens changed in PR #${card.pr} (${card.prUrl}):\n\n${words.replace(/^/gm, "> ")}`;
      const made = await store.create(`Remark on #${card.ticket}: ${words.split(/\r?\n/)[0]?.slice(0, 60)}`, body, ["product", "fire"]);
      status = made.status;
      const number = (made.data as { number?: unknown } | null)?.number;
      if (made.status === 201 && typeof number === "number") filed = number;
      else failure = `HTTP ${made.status}`;
    } catch (error) {
      failure = message(error);
    }
    if (filed === undefined) {
      // A refusal below 500 wrote nothing. A timeout or a 5xx may have: read before saying.
      const landed = status > 0 && status < 500 ? undefined : await filedOf();
      if (landed === null) return { unknown: `your remark may be filed (${failure}): send it again, it is not filed twice` };
      if (landed === undefined) return tried.delete(memory), { notSent: `nothing was sent: the new ticket was not filed (${failure})` };
      filed = landed;
    }
    tried.set(memory, { filed });
  }
  const failure = await unlabel(repository, card, client);
  if (failure !== null) return { unknown: `your remark is filed as #${filed}, but \`${LABEL_LOOK}\` was not removed from #${card.ticket} (${failure}): send it again, only the label is retried` };
  tried.delete(memory);
  return { sent: `remark filed as #${filed}; #${card.ticket} dismissed` };
}
