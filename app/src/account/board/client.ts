// L'accès des apps à l'API REST de GitHub, pour lire le rail d'un projet (read.ts) : un `GET`, avec le jeton GitHub de l'app quand elle
// en a un ; et un `POST` (`posterParFetch`), pour ce que l'app écrit sur une issue. Ce module ne fait que composer la demande ; ce qui
// la porte est donné par la plateforme — le `fetch` du desktop (`parFetch`), le HTTP natif du téléphone (app/android/web/lecture.ts) —
// et le jeton aussi : celui du `gh` de l'ordinateur sur le desktop (token-gh.ts), celui du coffre du téléphone sur Android. Il ne parle
// qu'à GitHub : aucune box, aucune station n'est jointe.

export const API_GITHUB = "https://api.github.com";
// La version de l'API REST que ces lectures supposent.
const VERSION_OF_THE_API = "2022-11-28";
// Au-delà, la demande est abandonnée : GitHub ne répond pas.
export const DELAY_MS = 30_000;

// Ce que GitHub a rendu : son code, et son corps — lu en JSON quand il en est, sinon le texte tel quel.
// `etag` : celui que GitHub donne, pour relire sans coût tant que rien n'a changé (`If-None-Match`, réponse 304).
// `limite` : ce que GitHub dit du budget horaire du jeton (`x-ratelimit-*`) — ce qu'il en reste, sur combien, et l'heure
// (en ms) où il se remplit ; `reessayerApresMs` : son `retry-after`. Absents quand GitHub ne les donne pas
// (budget-github.ts les lit).
export type AnswerGitHub = { status: number; data: unknown; etag?: string; limite?: LimitGitHub; reessayerApresMs?: number };
export type LimitGitHub = { restant: number; total: number; repriseLe: number };
export type CallGitHub = (path: string, headers?: Record<string, string>) => Promise<AnswerGitHub>;
export type Send = (address: string, headers: Record<string, string>) => Promise<AnswerGitHub>;

export type OptionsClient = {
  // Le jeton GitHub de l'app ; nul sans lui — la demande part alors sans, et ne lit que ce qui est public.
  jeton: () => Promise<string | null>;
  envoyer: Send;
};

export function clientGitHub({ jeton: token, envoyer: send }: OptionsClient): CallGitHub {
  return async (path, added) => {
    // Un jeton qui ne se lit pas n'empêche pas la lecture : elle part sans, et GitHub dit ce qu'il en refuse.
    const readOne = await token().catch(() => null);
    const headers: Record<string, string> = { Accept: "application/vnd.github+json", "X-GitHub-Api-Version": VERSION_OF_THE_API, ...added };
    if (readOne !== null && readOne !== "") headers.Authorization = `Bearer ${readOne}`;
    return send(`${API_GITHUB}${path}`, headers);
  };
}

export type Raw = Record<string, unknown>;
export const object = (value: unknown): Raw | null => (typeof value === "object" && value !== null && !Array.isArray(value) ? (value as Raw) : null);
export const text = (value: unknown): string => (typeof value === "string" ? value : "");
export const list = (value: unknown): Raw[] => (Array.isArray(value) ? value.flatMap((one: unknown) => { const o = object(one); return o === null ? [] : [o]; }) : []);
export const labelsOf = (issue: Raw): string[] => list(issue.labels).flatMap(({ name }) => (typeof name === "string" ? [name] : []));

export function bodyRead(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
}

// Un en-tête qui est un entier positif ou nul ; nul sinon — absent ou illisible, il ne dit rien.
const whole = (value: string | null | undefined): number | null => (value != null && /^\d+$/.test(value.trim()) ? Number(value.trim()) : null);
// Le budget horaire que les en-têtes `x-ratelimit-*` disent ; nul s'il en manque un, ou qu'un ne se lit pas.
function limitOf(headers: { get(name: string): string | null } | undefined): LimitGitHub | null {
  const remaining = whole(headers?.get("x-ratelimit-remaining"));
  const total = whole(headers?.get("x-ratelimit-limit"));
  const resumption = whole(headers?.get("x-ratelimit-reset"));
  return remaining === null || total === null || total === 0 || resumption === null ? null : { restant: remaining, total, repriseLe: resumption * 1000 };
}

// Un appel gardé : abandonné, avec ce message, quand rien n'a répondu dans le délai.
async function guarded<T>(delay: number, run: (signal: AbortSignal) => Promise<T>): Promise<T> {
  const abandon = new AbortController();
  const guard = setTimeout(() => abandon.abort(new Error(`GitHub gave no answer within ${Math.round(delay / 1000)} s`)), delay);
  try {
    return await run(abandon.signal);
  } catch (error) {
    throw abandon.signal.aborted && abandon.signal.reason instanceof Error ? abandon.signal.reason : error;
  } finally {
    clearTimeout(guard);
  }
}

export function byFetch(options: { fetch?: typeof fetch; delaiMs?: number } = {}): Send {
  const call = options.fetch ?? fetch;
  return (address, headers) =>
    guarded(options.delaiMs ?? DELAY_MS, async (signal) => {
      const answer = await call(address, { headers: headers, signal });
      const etag = answer.headers?.get("etag");
      const limit = limitOf(answer.headers);
      const after = whole(answer.headers?.get("retry-after"));
      return { status: answer.status, data: bodyRead(await answer.text()), ...(etag == null ? {} : { etag }), ...(limit === null ? {} : { limite: limit }), ...(after === null ? {} : { reessayerApresMs: after * 1000 }) };
    });
}

// Un `POST` à cette adresse, avec ces en-têtes et ce corps — un objet, que la plateforme écrit en JSON. Lève quand rien
// n'a répondu.
export type Workstation = (address: string, headers: Record<string, string>, body: unknown) => Promise<AnswerGitHub>;

function messageOf(data: unknown): string | null {
  const message = typeof data === "object" && data !== null && "message" in data ? data.message : null;
  if (typeof message !== "string") return null;
  const sentence = (message.trim().split(/(?<=[.!?])\s/)[0] ?? "").replace(/[.\s]+$/, "");
  return sentence === "" || sentence.length > 200 ? null : sentence;
}

export function refusalOf(what: string, { status, data }: AnswerGitHub): Error {
  const message = messageOf(data);
  if (status === 401) return new Error(`GitHub refused the app's GitHub sign-in (HTTP 401)${message === null ? "" : `: ${message}`} — sign in to GitHub again`);
  return new Error(`GitHub refused ${what} (HTTP ${status})${message === null ? "" : `: ${message}`}`);
}

export function postByFetch(options: { fetch?: typeof fetch; delaiMs?: number } = {}): Workstation {
  const call = options.fetch ?? fetch;
  return (address, headers, body) =>
    guarded(options.delaiMs ?? DELAY_MS, async (signal) => {
      const answer = await call(address, { method: "POST", headers: headers, body: JSON.stringify(body), signal });
      return { status: answer.status, data: bodyRead(await answer.text()) };
    });
}

// Every page of a list (or of its `key`, for a search), ten at most; `until`: stop after a page whose last item says nothing further comes.
export async function pages(read: (path: string) => Promise<unknown>, path: string, key?: string, until?: (last: Record<string, unknown>) => boolean): Promise<Record<string, unknown>[]> {
  const all: Record<string, unknown>[] = [];
  for (let page = 1; page <= 10; page++) {
    const data = await read(`${path}${path.includes("?") ? "&" : "?"}per_page=100&page=${page}`);
    const items = key === undefined ? data : (data as Record<string, unknown> | null)?.[key];
    if (key === undefined && !Array.isArray(items)) throw new Error("GitHub's answer is not a list");
    const got = Array.isArray(items) ? items.filter((one) => typeof one === "object" && one !== null && !Array.isArray(one)) : [];
    all.push(...got);
    if (got.length < 100 || until?.(got[99]) === true) break;
  }
  return all;
}
