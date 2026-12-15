// The GitLab transport (REST v4), as `ghCli` is the GitHub one: what the ticket store and the code host speak GitLab through (`ticket-store/gitlab/gitlab.ts`, `code-host/gitlab.ts`).
// The kitchen's token is the station's `GITLAB_TOKEN` (kitchen/secrets.ts), read the way `gh` reads its own from the environment.
export type GlMethod = "GET" | "POST" | "PUT" | "DELETE";
export type GlCall = { method?: GlMethod; path: string; query?: Record<string, string | number>; body?: unknown };
// `call`: the parsed JSON answer (null without a body); `text`: a plain-text answer (a job's trace); `pages`: every page of a list by `x-next-page`; `user`: the account the kitchen acts as; `project`: the API path of a project addressed by its path (`group/sub/project`), then what is under it.
export type Gl = { call: (call: GlCall) => Promise<unknown>; text: (call: Pick<GlCall, "path" | "query">) => Promise<string>; pages: (call: Omit<GlCall, "method" | "body">) => Promise<unknown[]>; user: () => Promise<{ id: number; username: string }>; project: (repo: string, rest?: string) => string };
export const GITLAB_API = "https://gitlab.com/api/v4", GITLAB_TOKEN_MISSING = "GITLAB_TOKEN is not set: sign in to GitLab (glab auth login) so the app gives the station its token";

export const gitlabApi = (env: NodeJS.ProcessEnv, options: { base?: string; fetch?: typeof fetch } = {}): Gl => {
  const base = (options.base ?? GITLAB_API).replace(/\/+$/, ""), send = options.fetch ?? fetch;
  const url = ({ path, query = {} }: Pick<GlCall, "path" | "query">) => `${base}${path}${Object.keys(query).length === 0 ? "" : `?${new URLSearchParams(Object.entries(query).map(([key, value]) => [key, String(value)]))}`}`;
  async function request(call: GlCall, plain = false): Promise<{ data: unknown; next: string }> {
    const method = call.method ?? "GET", name = `gitlab ${method} ${call.path}`;
    const token = env.GITLAB_TOKEN;
    if (!token) throw new Error(`${name}: ${GITLAB_TOKEN_MISSING}`);
    let response: Response;
    try {
      response = await send(url(call), { method, headers: { authorization: `Bearer ${token}`, ...(call.body === undefined ? {} : { "content-type": "application/json" }) }, ...(call.body === undefined ? {} : { body: JSON.stringify(call.body) }) });
    } catch (error) { throw new Error(`${name}: ${(error as Error).message}`); }
    const text = await response.text();
    if (!response.ok) throw new Error(`${name}: ${response.status} ${text.trim().slice(0, 500) || response.statusText}`);
    if (plain) return { data: text, next: "" };
    try { return { data: text === "" ? null : JSON.parse(text), next: response.headers.get("x-next-page") ?? "" }; } catch { throw new Error(`${name}: the answer is not JSON: ${text.slice(0, 200)}`); }
  }
  const call: Gl["call"] = async (one) => (await request(one)).data;
  const text: Gl["text"] = async (one) => (await request(one, true)).data as string;
  const pages: Gl["pages"] = async (one) => {
    const all: unknown[] = [];
    for (let page = "1"; page !== ""; ) {
      const { data, next } = await request({ ...one, query: { per_page: 100, ...one.query, page } });
      if (!Array.isArray(data)) throw new Error(`gitlab GET ${one.path}: a list was expected`);
      all.push(...data);
      page = next;
    }
    return all;
  };
  return { call, text, pages, user: async () => (await call({ path: "/user" })) as { id: number; username: string }, project: (repo, rest = "") => `/projects/${encodeURIComponent(repo)}${rest}` };
};
