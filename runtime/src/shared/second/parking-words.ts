// The words of parking a ticket, one source for the app (vue/wait/wait-github.ts, second/parking.ts) and the station's second
// (station-parking.ts): what the chef fills in, read before anything is written, and the comment that parks the ticket. Nothing of
// Node.
import { LABELS } from "../labels.ts";

export type Input = { quoi: string; qui: string; relance: string };
const two = (n: number) => String(n).padStart(2, "0");
// Un jour du calendrier du poste, tel qu'un `<input type="date">` l'écrit.
export const dayOf = (date: Date) => `${date.getFullYear()}-${two(date.getMonth() + 1)}-${two(date.getDate())}`;

// Un caractère de contrôle (terminals.ts, `CONTROLE`) : un saut de ligne enverrait la commande avant son terme.
const CONTROL = /[\x00-\x1f\x7f]/;
const DAY = /^([0-9]{4})-([0-9]{2})-([0-9]{2})$/;
const WITHOUT_CONTROL = "nothing is written: what you typed carries a control character, and a line break would have sent the command";
export const WITHOUT_WHAT = "nothing is written: say what it waits for, in your words";
const WITHOUT_WHO = "nothing is written: say whom it waits for — the client, a team, a person";

// Ce que le formulaire dit de la relance, ou pourquoi elle ne part pas : un jour du
// calendrier, après aujourd'hui — le runtime prend ce jour-là à minuit, et refuse ce qui est passé.
function relaunchOf(value: string, today: Date): string | { refus: string } {
  const [, an, month, day] = DAY.exec(value) ?? [];
  const date = an === undefined ? undefined : new Date(Number(an), Number(month) - 1, Number(day));
  if (date === undefined || dayOf(date) !== value) return { refus: `nothing is written: the follow-up date “${value}” is not a day of the calendar (YYYY-MM-DD)` };
  if (value <= dayOf(today)) return { refus: `nothing is written: the follow-up date ${value} is not after today — a follow-up is to come` };
  return value;
}

// Ce que le chef a rempli, débarrassé de ses blancs — ou pourquoi rien ne part : rien sur ce qu'il attend ou de qui, un
// caractère de contrôle, une relance qui n'est pas un jour à venir. `aujourdhui` : le jour du poste, qui borne la relance.
export function inputRead(input: unknown, today: Date): Input | { refus: string } {
  const fields = typeof input === "object" && input !== null ? (input as Record<string, unknown>) : {};
  const [what = "", who = "", relaunch = ""] = [fields.quoi, fields.qui, fields.relance].map((value) => (typeof value === "string" ? value.trim() : ""));
  if (what === "") return { refus: WITHOUT_WHAT };
  if (who === "") return { refus: WITHOUT_WHO };
  if ([what, who, relaunch].some((value) => CONTROL.test(value))) return { refus: WITHOUT_CONTROL };
  const day = relaunchOf(relaunch, today);
  return typeof day === "string" ? { quoi: what, qui: who, relance: day } : day;
}

const LABEL_PARKED = LABELS.parked;
export const AT_THE_ARRIVAL = "it resumes exactly where it was";

// La marque en tête du commentaire de parking ; l'ancienne, `brigade:waiting`, se lit encore.
const BRAND = "<!-- brigade:parked";
// Une date dite avec son année : `2026-11-16 15:05 UTC`.
const dateSaid = (iso: string) => `${iso.slice(0, 10)} ${iso.slice(11, 16)} UTC`;

// Le commentaire qui parque le ticket : la marque, que `thirdOfComments` relit — `>` y est échappé : un `-->` des mots du
// chef ne la fermerait pas —, puis qui, quoi, jusqu'à quand. `relance` : minuit, au jour du poste, du jour que le chef a choisi.
export function brandOfWait({ quoi: what, qui: who }: { quoi: string; qui: string }, relaunch: Date): string {
  const followUp = relaunch.toISOString();
  return [
    `${BRAND} ${JSON.stringify({ what, who, followUp }).replace(/>/g, "\\u003e")} -->`,
    `**PARKED: waits for ${who}.** ${what}`,
    "",
    `- **who**: ${who}`,
    `- **for what**: ${what}`,
    `- **until**: ${dateSaid(followUp)}`,
    "",
    `As long as it carries \`${LABEL_PARKED}\`, the kitchen does not take it. Once \`${LABEL_PARKED}\` is removed, ${AT_THE_ARRIVAL}.`,
  ].join("\n");
}

