// What the kitchen tells its agents, and what it takes back from them. The
// behaviour lives in `agents/kitchen/<role>.md`; this file only assembles the
// input and applies the few gestures an agent may ask for.
import { existsSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { split, SplitStopped } from "../epics/index.ts";
import { LABELS, type Issue, type PullRequest } from "./decide.ts";
import { ACCEPTED } from "../shared/index.ts";
import { type Gestures } from "./gestures.ts"; import type { Gh } from "../code-host/index.ts";
import type { Run } from "./runs.ts";
import { parseActions } from "./final-answer.ts";
import { askChef, askChefBlocked, type Block } from "./ask-chef.ts"; import { fileKitchenDefect } from "../ticket-store/index.ts";
import { isTemporary } from "./host-temporary.ts";
export type Prompts = { dir: string; design?: () => "auto" | "chef" };
// Next to the runtime in a station's package, at the repository's root in a clone.
export const DEFAULT_DIR = [join(import.meta.dirname, "..", "..", "agents", "kitchen"), join(import.meta.dirname, "..", "..", "..", "agents", "kitchen")].find((dir) => existsSync(dir)) ?? "";
const fill = (template: string, values: Record<string, string | number>) => template.replace(/\{\{(\w+)\}\}/g, (all, key: string) => (key in values ? String(values[key]) : all));
// Told to the pass of a delivery the kitchen made no proof for (a child of an epic, a change no review covers): it never refuses for the proof it does not find (#6154).
const NO_PROOF = "La cuisine n'a fait aucune preuve pour cette livraison, et n'en fera pas : il n'y a pas de `docs/captures/<n>/review.json` à attendre. Juge le code et le diff ; ne refuse jamais, ni ne renvoie au cook, parce que cette preuve manque : aucun cook ne la produit.";
export function prompts(options: Prompts = { dir: DEFAULT_DIR }) {
  // Read at each launch: a prompt changed on the base branch acts at the next agent.
  const role = (name: string, values: Record<string, string | number> = {}) => fill(readFileSync(join(options.dir, `${name}.md`), "utf8"), values);
  // Only a `chef` project's agents read the design rules (`design-<role>.md`, spec 8.1); in `auto` a prompt is its role's file and its input.
  const design = (name: string, values: Record<string, string | number> = {}) => (options.design?.() === "chef" ? [role(`design-${name}`, values)] : []);
  // The contract of a proof tool (proof-tool.md, one file) is told to every cook and to the pass, in any project.
  const ownDocumentation = () => role("self-documenting-code");
  return {
    // A ticket sent back gets the report of its open pull request, and how to make its own one complete report.
    cook: (input: { issue: number; base: string; worktree: string; ticket: string; pr: number; previous: string; aside?: string; remote?: string; tools?: string; ci?: string }) => [role("cook", input), ownDocumentation(), ...design("cook", input), role("proof-tool"), "# Ton ticket", input.ticket, ...(input.ci ? ["# La CI rouge de ton ticket", input.ci] : []), ...(input.tools ? ["# Les outils de ton ticket", input.tools] : []), ...(input.remote ? ["# Les PR de ton ticket et de son epic sur GitHub (lues par la cuisine : tu n'as pas de remote, ne cherche pas à fetcher)", input.remote] : []), ...(input.aside ? [`Ton ancien dossier, illisible pour git, est gardé dans ${input.aside} : tu y retrouves ce qui n'a pas été livré ; ton dossier de travail est neuf.`] : []), ...(input.previous === "" ? [] : [role("cook-again", input), input.previous])].join("\n\n"),
    // `captures`: what the kitchen found in the delivery's captures (design only), told to the pass.
    pass: (input: { issue: number; base: string; pr: number; ticket: string; description: string; captures?: string }) =>
      [role("pass", input), ownDocumentation(), ...design("pass", input), role("proof-tool"), ...(options.design?.() === "chef" ? ["# Les captures de cette livraison (vérifiées par la cuisine)", input.captures || NO_PROOF] : []), `# Le ticket de la PR #${input.pr}`, input.ticket, `# La description de la PR #${input.pr} (le compte rendu du cook)`, input.description].join("\n\n"),
    // A cook whose commands Claude Code refused, started again on its own conversation (lost-shell.ts).
    resumed: () => role("cook-resumed"),
    manager: (input: { tickets: string[] }) => [role("manager"), ...design("manager"), "# Les prochains tickets", ...input.tickets].join("\n\n"),
    // An `in-pass` ticket no pass runs for, and whose proof is not being made or waiting its turn (#6259, #6267), is said so, with its PR's CI: it is not under review; one whose proof is under way is said so too.
    supervisor: (input: { issues: Issue[]; running: Run[]; now: number; main: string; parked: string[]; defects?: string; pulls?: string; prs?: PullRequest[]; notTaken?: ReadonlyMap<number, string>; proofs?: readonly number[]; failing?: readonly string[] }) =>
      [
        role("supervisor"), "# La branche principale", `maintenant : ${new Date(input.now).toISOString()}\n${input.main}`, "# Les tickets garés (`parked`, les bloqués sur la carte du chef par ton geste `blocked`, et ceux garés pour le chef sans question : `NO QUESTION`), leur dernier commentaire de la cuisine", input.parked.join("\n\n") || "aucun", "# Les PR ouvertes (lues par la cuisine : tu n'as pas de jeton GitHub)", input.pulls ?? "aucune", "# Les tickets ouverts",
        input.issues.map((issue) => `#${issue.number} [${issue.labels.join(", ")}] ${issue.title}${input.notTaken?.has(issue.number) ? ` — prêt, la cuisine ne le prend pas : ${input.notTaken.get(issue.number)}` : ""}${issue.labels.includes(LABELS.inPass) && !input.running.some((run) => run.kind === "pass" && run.issue === issue.number) ? input.proofs?.includes(issue.number) ? " — sa preuve se fait ou attend son tour" : ` — aucune passe ne tourne pour lui${((pr) => (pr ? ` ; sa PR #${pr.number} : CI ${pr.checks}${pr.conflicting ? ", en conflit" : ", sans conflit"}` : ""))(input.prs?.find((pr) => pr.issue === issue.number))}` : ""}`).join("\n"), "# Les défauts de la cuisine déjà déposés sur Brigade", input.defects ?? "aucun", "# Les étapes de la cuisine qui échouent de la même façon depuis une heure (dites une seule fois)", input.failing?.join("\n") || "aucune", "# Les agents qui tournent",
        input.running.map((run) => `${run.name} depuis ${Math.max(0, Math.round((input.now - run.started) / 60_000))} min, dernière activité il y a ${lastActivity(run, input.now)} min`).join("\n") || "aucun",
      ].join("\n\n"),
  };
}
// Minutes since the agent last wrote to its stream: a long run that still writes is working, not stuck.
// A write dated after `now` (clock skew) or before the start (a stream left by an earlier run) is clamped: the age is never negative nor above the run's own age.
export const lastActivity = (run: Run, now: number): number => {
  const stream = join(run.dir, "stream.jsonl");
  const wrote = existsSync(stream) ? statSync(stream).mtimeMs : run.started;
  const started = Math.min(now, Number(run.started)), last = Math.min(now, Math.max(started, wrote));
  // An unreadable time (NaN) is no activity seen: the age is the run's own, never a negative or missing number.
  return Math.max(0, Math.round((now - (Number.isFinite(last) ? last : started)) / 60_000)) || 0;
};
// How far an answer was applied: the gestures done, the tickets acted on, the turns a stopped split was replayed.
export type Applied = { done: number; acted: number[]; tries: number; failed?: Array<[number, string]> };
export type AgentAction =
  | { calibrate: number; model: string; effort: string }
  | { split: number; tickets: Array<{ title: string; body: string }> }
  | { park: number; reason: string; after?: number[] }
  | { unpark: number }
  | { chef: number; question: string } | { kitchen: { title: string; body: string; defect?: number } } | ({ blocked: number } & Block)
  | { labels: number; add?: string[]; remove?: string[] }
  | { comment: number; body: string }
  | { close: number; reason: string }
  | { open: { title: string; body: string; labels?: string[] }; replaces?: number; reason?: string };
export const parseAgentActions = (result: string): AgentAction[] => (parseActions(result) ?? []) as AgentAction[];
const MODELS = new Set(["sonnet", "opus", "haiku"]);
const EFFORTS = new Set(["low", "medium", "high", "xhigh"]);
// Labels an agent never sets or removes: the try count, trust and the pass's approval stay the kitchen's.
const LOCKED = (label: string) => /^try:/.test(label) || label === ACCEPTED || label === LABELS.taken || label === LABELS.inPass || label === LABELS.approved;
// Applies what an agent asked for, and says which tickets it acted on.
export async function applyAgentActions(actions: AgentAction[], context: { act: Gestures; issues: Map<number, Issue>; log: (line: string) => void; who: string; base?: string; gh?: Gh; repo?: string; brigade?: string; resume?: Applied; save?: (applied: Applied) => void; failed?: Map<number, string>; proofs?: readonly number[] }): Promise<Set<number>> {
  const acted = new Set<number>(context.resume?.acted); // temporary errors of earlier turns are kept, to be retried:
  for (const [n, message] of context.resume?.failed ?? []) context.failed?.set(n, message);
  const { act, issues, log, who, base = "main" } = context;
  // An agent acts only on open, trusted tickets.
  const known = (n: unknown): n is number => typeof n === "number" && issues.get(n)?.trusted === true;
  // A pull request approved by the pass that waits for the chef's merge: no agent unparks or closes it.
  const held = (n: number) => [LABELS.approved, LABELS.parkedChef].every((label) => issues.get(n)?.labels.includes(label));
  const movable = (n: unknown): n is number => known(n) && !held(n); // an agent may unpark, close or replace it
  // A ticket that waits, its proof made or queued or an open ticket it depends on, is not stuck: no agent parks it or puts it on the chef's card (#6277).
  const waits = (n: number) => context.proofs?.includes(n) || issues.get(n)?.dependsOn.some((d) => issues.has(d)), free = (n: number) => !held(n) && !waits(n);
  // A label the kitchen keeps is refused, and said: the agent's comments on that ticket are not posted, so none says it changed.
  const refuse = (n: number, label: string) => LOCKED(label) || (label === LABELS.parkedChef && held(n)) || (label === LABELS.epic && issues.get(n)?.split === true); // a split epic keeps `epic`
  const refusedOf = (action: AgentAction) => ("labels" in action && known(action.labels) ? [...(action.add ?? []), ...(action.remove ?? [])].filter((label) => refuse(action.labels, label)) : []);
  // The supervisor replaces an epic's child, or adds children to a split epic; any other split of a ticket is the manager's.
  const splits = (n: number) => who === "manager" || issues.get(n)?.epic !== undefined || issues.get(n)?.split === true;
  const splitRefused = (action: AgentAction | undefined) => action !== undefined && "split" in action && known(action.split) && !splits(action.split) && Array.isArray(action.tickets);
  const refused = new Set(actions.slice(0, 20).flatMap((action) => (refusedOf(action).length > 0 ? [(action as { labels: number }).labels] : splitRefused(action) ? [(action as { split: number }).split] : [])));
  const says = `The kitchen's ${who}: `;
  const waitingFor = (action: { park: number; after?: number[] }) => (Array.isArray(action.after) ? action.after : []).filter((n) => typeof n === "number" && n !== action.park && issues.has(n));
  const did = (n: number, what: string) => { acted.add(n); log(`${who}: #${n} ${what}`); };
  let opened = 0; // bounds on what one answer may create: a confused agent cannot flood the backlog
  // A replay starts after the gestures already done: none of them is done twice.
  let index = context.resume?.done ?? 0;
  const saved = () => context.save?.({ done: index, acted: [...acted], tries: context.resume?.tries ?? 0, failed: [...(context.failed ?? [])] });
  for (const action of actions.slice(0, 20).slice(index)) {
    try {
      if ("calibrate" in action && known(action.calibrate) && MODELS.has(action.model) && EFFORTS.has(action.effort)) {
        const old = issues.get(action.calibrate)?.labels.filter((label) => label.startsWith("model:") || label.startsWith("effort:") || (label === LABELS.epic && issues.get(action.calibrate)?.split !== true)) ?? []; // an epic not split, calibrated as one ticket, loses `epic`: a cook takes it
        await act.labels(action.calibrate, [LABELS.ready, `model:${action.model}`, `effort:${action.effort}`], old);
        did(action.calibrate, `calibrated ${action.model}/${action.effort}`);
      } else if ("split" in action && known(action.split) && splits(action.split) && Array.isArray(action.tickets) && action.tickets.length > 0 && action.tickets.length <= 30) {
        // A child of an epic is replaced by children of that epic; a split epic gets more children; any other ticket becomes an epic (split.ts), or waits for its group's epic.
        did(action.split, ((children) => (children.length > 0 ? `split into ${children.join(", ")}` : "not split: it waits for its group's epic"))(await split({ ...context, base, says }, issues.get(action.split) as Issue, action)));
      } else if ("split" in action && known(action.split) && who !== "manager" && Array.isArray(action.tickets)) {
        // Only the manager splits a ticket into an epic; the supervisor replaces an epic's child or adds to a split epic. Refused, it says so.
        await act.comment(action.split, `${says}split refused: only the manager splits a ticket that is not an epic's child or a split epic; no ticket was created.`);
        log(`${who}: #${action.split} split refused, only the manager splits a ticket that is not an epic's child or a split epic`);
      } else if ("park" in action && who === "supervisor" && known(action.park) && typeof action.reason === "string" && waitingFor(action).length > 0) {
        // Held back for other tickets of this project: a dependency, which the kitchen lifts itself once they are merged (closed).
        const on = waitingFor(action).map((n) => `#${n}`).join(", ");
        await act.appendToBody(action.park, `Depends on ${on} (noted by the supervisor).`);
        await act.labels(action.park, [], [LABELS.parked]);
        await act.comment(action.park, `${says}Held back until ${on} ${waitingFor(action).length > 1 ? "are" : "is"} merged, then it resumes by itself: ${action.reason}`); did(action.park, `held back for ${on}`);
      } else if ("park" in action && known(action.park) && !waits(action.park) && typeof action.reason === "string") {
        const forChef = who !== "supervisor" ? " for the chef" : "";
        await act.labels(action.park, [forChef ? LABELS.parkedChef : LABELS.parked]);
        await act.comment(action.park, `${says}Parked${forChef}: ${action.reason}`); did(action.park, `parked${forChef}`);
      } else if ("chef" in action && who === "supervisor" && known(action.chef) && free(action.chef) && typeof action.question === "string" && action.question.trim() !== "") { await askChef(act, action.chef, says, action.question); did(action.chef, "parked for the chef");
      } else if ("blocked" in action && who === "supervisor" && known(action.blocked) && free(action.blocked) && [action.cause, action.who, action.gesture].every((one) => typeof one === "string" && one.trim() !== "")) { await askChefBlocked(act, action.blocked, says, action, context.brigade); did(action.blocked, "blocked, on the chef's card");
      } else if ("kitchen" in action && who === "supervisor" && context.gh && typeof action.kitchen?.title === "string" && typeof action.kitchen.body === "string") { log(`${who}: ${await fileKitchenDefect(context.gh, action.kitchen, says, context.brigade)}`);
      } else if ("unpark" in action && movable(action.unpark)) {
        await act.labels(action.unpark, [], [LABELS.parkedChef, LABELS.parked]); log(`${who}: #${action.unpark} unparked`);
      } else if ("labels" in action && known(action.labels)) {
        const allowed = (labels: string[] = []) => labels.filter((label) => !refuse(action.labels, label));
        const [add, remove] = [allowed(action.add), allowed(action.remove)];
        if (add.length + remove.length > 0) { await act.labels(action.labels, add, remove); log(`${who}: #${action.labels} labels +${add.join(",")} -${remove.join(",")}`); }
        if (refusedOf(action).length > 0) log(`${who}: #${action.labels} label change refused, the kitchen keeps ${refusedOf(action).join(", ")}`);
      } else if ("close" in action && movable(action.close) && typeof action.reason === "string") {
        await act.close(action.close, `${says}Closed: ${action.reason}`); did(action.close, "closed");
      } else if ("comment" in action && refused.has(action.comment)) {
        log(`${who}: #${action.comment} comment not posted, its ${splitRefused(actions.find((one) => "split" in one && one.split === action.comment) as AgentAction) ? "split" : "label change"} was refused`);
      } else if ("comment" in action && known(action.comment) && typeof action.body === "string") {
        await act.comment(action.comment, `${says}${action.body}`), acted.add(action.comment); // a comment alone: answered, not unusable
      } else if ("open" in action && typeof action.open?.title === "string" && (action.replaces === undefined || movable(action.replaces)) && opened++ < 2) {
        const n = await act.open(action.open.title, `${action.open.body}\n\nOpened by the kitchen's ${who}.`, (action.open.labels ?? []).filter((label) => !LOCKED(label)));
        log(`${who}: opened #${n}`); // a rewrite closes the ticket it replaces only once it is open, and names it
        if (action.replaces) await act.close(action.replaces, `${says}Replaced by #${n}: ${action.reason ?? ""}`), did(action.replaces, `replaced by #${n}`);
      } else {
        log(`${who}: gesture ignored — ${JSON.stringify(action).slice(0, 200)}`);
      }
    } catch (error) {
      if (error instanceof SplitStopped) { saved(); throw error; } // the kitchen replays the rest of the answer at its next turn
      // A temporary GitHub error: the ticket is told apart, to be retried later.
      const n = Object.values(action).find((value) => typeof value === "number");
      if (isTemporary(error) && typeof n === "number") context.failed?.set(n, (error as Error).message);
      log(`${who}: gesture failed — ${(error as Error).message}`);
    }
    index += 1; saved();
  }
  return acted;
}
