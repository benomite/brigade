import { spendersOfToken, type CountOfHour } from "./spenders-of-token.ts";
import type { CallGitHub, AnswerGitHub } from "./account/board/client.ts";
import type { ReadOfBoardOfRepository, BoardRead, BoardNotRead, PauseOfReads } from "./board/read.ts";
export const THRESHOLD_OF_BUDGET = 0.2;
export const PAUSE_WITHOUT_HOUR_MS = 60_000;
export const PART_OF_THE_APP_MINIMAL = 0.25;
const HOUR_MS = 3_600_000;

export class ReadsInPause extends Error {
  readonly jusqua: number;
  constructor(until: number) {
    super(`the app paused its GitHub reads until ${hourOf(until)} to spare the hourly GitHub budget`);
    this.jusqua = until;
  }
}

const hourOf = (instant: number) => `${new Date(Math.ceil(instant / 60_000) * 60_000).toISOString().slice(0, 16).replace("T", " ")} UTC`;
const messageOf = (data: unknown): string => (typeof data === "object" && data !== null && "message" in data && typeof data.message === "string" ? data.message : typeof data === "string" ? data : "");

export function refusalForOverrun({ status, data, limite: limit, reessayerApresMs: retryAfterMs }: AnswerGitHub): boolean {
  if (status === 429) return true;
  return status === 403 && (limit?.restant === 0 || retryAfterMs !== undefined || /rate limit/i.test(messageOf(data)));
}

export type BudgetGitHub = ReturnType<typeof holdTheBudgetGitHub>;

export function holdTheBudgetGitHub(options: { maintenant?: () => number; seuil?: number } = {}) {
  const now = options.maintenant ?? Date.now;
  const threshold = options.seuil ?? THRESHOLD_OF_BUDGET;
  let resumption = 0;
  let why = "";
  let spending: { github: CountOfHour; app: CountOfHour } | null = null;
  let hour: CountOfHour | null = null;
  let remaining: { restant: number; total: number } | null = null;
  const parties: number[] = [];
  const counted: number[] = [];
  const purge = (instants: number[], a: number) => {
    while (instants.length > 0 && instants[0]! <= a - HOUR_MS) instants.shift();
  };
  const pause = (until: number, reason: string, limit?: AnswerGitHub["limite"]) => {
    if (until <= resumption) return;
    resumption = until;
    why = reason;
    spending = limit === undefined || hour === null ? null : { github: { count: limit.total - limit.restant, repriseLe: limit.repriseLe }, app: { ...hour } };
    remaining = limit === undefined ? null : { restant: limit.restant, total: limit.total };
  };
  const observe = (answer: AnswerGitHub, a: number) => {
    const { limite: limit, reessayerApresMs: retryAfterMs } = answer;
    if (refusalForOverrun(answer)) {
      const until = retryAfterMs !== undefined ? a + retryAfterMs : limit !== undefined && limit.repriseLe > a ? limit.repriseLe : a + PAUSE_WITHOUT_HOUR_MS;
      pause(until, `GitHub refused a read for going over the rate limit (HTTP ${answer.status})`, limit);
      return;
    }
    if (limit !== undefined && limit.restant < threshold * limit.total) {
      pause(limit.repriseLe > a ? limit.repriseLe : a + PAUSE_WITHOUT_HOUR_MS, `only ${limit.restant} of the ${limit.total} hourly GitHub requests are left, under ${Math.round(threshold * 100)}%`, limit);
    }
  };
  return {
    appeler(call: CallGitHub): CallGitHub {
      return async (path, headers) => {
        const before = now();
        if (before < resumption) throw new ReadsInPause(resumption);
        purge(parties, before);
        parties.push(before);
        const answer = await call(path, headers);
        const a = now();
        purge(counted, a);
        if (answer.status !== 304) counted.push(a);
        if (answer.limite !== undefined && answer.limite.repriseLe > (hour?.repriseLe ?? 0)) hour = { count: 0, repriseLe: answer.limite.repriseLe };
        if (answer.status !== 304 && hour !== null && (answer.limite === undefined || answer.limite.repriseLe === hour.repriseLe)) hour.count += 1;
        observe(answer, a);
        return answer;
      };
    },
    enPauseJusqua(): number | null {
      return now() < resumption ? resumption : null;
    },
    demandesDeLaDerniereHeure(): { parties: number; comptees: number } {
      const a = now();
      purge(parties, a);
      purge(counted, a);
      return { parties: parties.length, comptees: counted.length };
    },
    depenseDuCompte(): { github: CountOfHour; app: CountOfHour } | null {
      return now() < resumption ? spending : null;
    },
    resteDuCompte(): { restant: number; total: number } | null {
      return now() < resumption ? remaining : null;
    },
    raison(): string {
      return now() < resumption ? why : "";
    },
  };
}

export async function readingUnderBudget(options: { budget: BudgetGitHub; depot: string; lire: () => Promise<ReadOfBoardOfRepository>; dernier: () => BoardRead | undefined; maintenant?: () => number }): Promise<ReadOfBoardOfRepository> {
  const { budget, depot: repository } = options;
  const inPause = (): ReadOfBoardOfRepository | null => {
    const until = budget.enPauseJusqua();
    if (until === null) return null;
    const kept = options.dernier();
    if (kept === undefined) return readInPause(budget, repository, until, options.maintenant?.() ?? Date.now());
    return { ...kept, pause: pauseOf(budget, until) };
  };
  const before = inPause();
  if (before !== null) return before;
  const readEntry = await options.lire();
  return readEntry.lu ? readEntry : (inPause() ?? readEntry);
}

function pauseOf(budget: BudgetGitHub, until: number): PauseOfReads {
  const left = budget.resteDuCompte();
  return { jusqua: new Date(until).toISOString(), ...(left === null ? {} : left) };
}

function readInPause(budget: BudgetGitHub, repository: string, until: number, a: number): BoardNotRead {
  const { comptees: counted } = budget.demandesDeLaDerniereHeure();
  const spending = budget.depenseDuCompte();
  const report = spending === null || spending.github.count <= 0 ? null : spendersOfToken(spending);
  const other = report === null ? "" : `${report.app !== null && report.app < PART_OF_THE_APP_MINIMAL * report.spent ? ` Something else uses the quota on this account: GitHub counts ${report.spent} requests spent, the app only ${report.app}.` : ""} ${report.sentence}`;
  return { lu: false, depot: repository, luLe: new Date(a).toISOString(), pause: pauseOf(budget, until), raison: `The rail of ${repository} is not read until ${hourOf(until)}: ${budget.raison()}, so the app paused its GitHub reads for every project (${counted} counted requests in the last hour).${other}` };
}
