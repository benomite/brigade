export type EndpointTried = { baseUrl: string; model: string; key: string | null };
export type TryAnswer = { answers: boolean; line: string };

const WAIT_MS = 30_000;
const oneLine = (text: string): string => text.replace(/\s+/g, " ").trim().slice(0, 160);

function saidBy(body: string): string {
  try {
    const read = JSON.parse(body) as { error?: { message?: unknown } | string; message?: unknown };
    const said = typeof read.error === "string" ? read.error : (read.error?.message ?? read.message);
    if (typeof said === "string") return oneLine(said);
  } catch {}
  return oneLine(body);
}

export async function tryTheEndpoint(tried: EndpointTried, fetchOne: typeof fetch = fetch, waitMs = WAIT_MS): Promise<TryAnswer> {
  const host = new URL(tried.baseUrl).host;
  const bearer: Record<string, string> = tried.key === null ? {} : { authorization: `Bearer ${tried.key}` };
  const body = JSON.stringify({ model: tried.model, input: "Reply with OK.", max_output_tokens: 16 });
  let answer: Response;
  try {
    answer = await fetchOne(`${tried.baseUrl.replace(/\/+$/, "")}/responses`, { method: "POST", headers: { "content-type": "application/json", ...bearer }, body, signal: AbortSignal.timeout(waitMs) });
  } catch (error) {
    const code = (error as { cause?: { code?: unknown } }).cause?.code;
    const why = (error as Error).name === "TimeoutError" ? ` within ${Math.ceil(waitMs / 1000)} s` : `: ${typeof code === "string" ? code : oneLine((error as Error).message)}`;
    return { answers: false, line: `${host} does not answer${why}` };
  }
  if (answer.ok) return { answers: true, line: `${tried.model} answers at ${host}` };
  const said = saidBy(await answer.text());
  const refused = answer.status === 401 || answer.status === 403 ? ` ${tried.key === null ? "asks for a key" : "refuses the key"} (HTTP ${answer.status})` : ` answers HTTP ${answer.status}`;
  return { answers: false, line: `${host}${refused}${said === "" ? "" : `: ${said}`}` };
}
