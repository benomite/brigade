// Main est vert ? : la tête de la branche de base du projet ouvert, ses checks et ses statuts, lus de
// GitHub avec la lecture du rail — au plus une fois par minute, par des lectures conditionnelles (un 304 ne coûte rien),
// et jamais pendant la pause du budget (budget-github.ts : l'appel sous budget lève `ReadsInPause`, le dernier résultat reste).
// `green` : tout est fini et bon ; `checking` : quelque chose n'est pas fini ; `red` : quelque chose a échoué ; nul : aucun
// check, ou une lecture ratée. Jamais un vert sans une lecture finie et bonne.
import type { AnswerGitHub, CallGitHub } from "./account/board/client.ts";
import { githubHost } from "./code-host/github.ts";
import type { CodeHost } from "./code-host/host.ts";
import { ReadsInPause } from "./budget-github.ts";

export type GreenOfMain = { etat: "green" | "checking" | "red" | null; luLe: string };
const FRESHNESS_MS = 60_000;
const GOOD = new Set(["success", "neutral", "skipped"]);

type Seen = "good" | "pending" | "failed";
const worst = (seen: Seen[]): Seen | null => (seen.includes("failed") ? "failed" : seen.includes("pending") ? "pending" : seen.length > 0 ? "good" : null);

// Les checks de la tête (`check-runs`), les statuts (`status`) : null si une lecture ne se lit pas, ou n'est pas entière.
function seenOf(runs: unknown, statuses: unknown): Seen[] | null {
  const list = (runs as { check_runs?: Array<{ status?: unknown; conclusion?: unknown }>; total_count?: unknown } | null)?.check_runs;
  const all = (statuses as { statuses?: Array<{ state?: unknown }>; total_count?: unknown } | null)?.statuses;
  if (!Array.isArray(list) || !Array.isArray(all)) return null;
  if ((runs as { total_count?: unknown }).total_count !== list.length || (statuses as { total_count?: unknown }).total_count !== all.length) return null;
  return [
    ...list.map((run): Seen => (run.status !== "completed" ? "pending" : GOOD.has(run.conclusion as string) ? "good" : "failed")),
    ...all.map((one): Seen => (one.state === "success" ? "good" : one.state === "pending" ? "pending" : "failed")),
  ];
}

// `hoteDe`: the code host of a project (GitHub's when none is given): a GitLab project reads its pipeline, shaped as a check.
export function holdTheGreenOfMain({ appeler: call, maintenant: now = Date.now, hoteDe: hostOf = (repository) => githubHost(repository, call) }: { appeler: CallGitHub; maintenant?: () => number; hoteDe?: (repository: string) => CodeHost<AnswerGitHub> }) {
  const last = new Map<string, { at: number; read: GreenOfMain }>();
  return {
    // Rien (`undefined`) pour un projet qui n'est pas ouvert, ou si la pause retient la lecture sans résultat gardé.
    async lire(repository: string, open: boolean, base?: string): Promise<GreenOfMain | undefined> {
      if (!open) return undefined;
      const kept = last.get(repository);
      if (kept !== undefined && now() - kept.at < FRESHNESS_MS) return kept.read;
      const at = now();
      let etat: GreenOfMain["etat"] = null;
      try {
        const [runs, statuses] = await hostOf(repository).checks(base ?? "HEAD");
        const seen = runs.status === 200 && statuses.status === 200 ? seenOf(runs.data, statuses.data) : null;
        const one = seen === null ? null : worst(seen);
        etat = one === "failed" ? "red" : one === "pending" ? "checking" : one === "good" ? "green" : null;
      } catch (error) {
        if (error instanceof ReadsInPause) return kept?.read;
      }
      const read = { etat, luLe: new Date(at).toISOString() };
      last.set(repository, { at, read });
      return read;
    },
  };
}
