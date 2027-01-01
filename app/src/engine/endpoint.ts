export type EndpointTried = { baseUrl: string; model: string; key: string | null };
export type TryAnswer = { answers: boolean; line: string };

const WAIT_MS = 30_000;
const SAID_CHARACTERS = 160;

const oneLine = (text: string): string => text.replace(/\s+/g, " ").trim().slice(0, SAID_CHARACTERS);
const responsesOf = (baseUrl: string): string => `${baseUrl.replace(/\/+$/, "")}/responses`;

function messageOf(body: string): string {
  try {
    const read = JSON.parse(body) as { error?: { message?: unknown } | string; message?: unknown; detail?: unknown };
    const said = typeof read.error === "string" ? read.error : read.error?.message ?? read.message ?? read.detail;
    if (typeof said === "string" && said.trim() !== "") return oneLine(said);
  } catch {}
  return oneLine(body);
}

function causeOf(error: unknown): string {
  const cause = (error as { cause?: { code?: unknown; message?: unknown } }).cause;
  if (typeof cause?.code === "string") return cause.code;
  return oneLine(typeof cause?.message === "string" ? cause.message : error instanceof Error ? error.message : String(error));
}

export async function tryTheEndpoint(tried: EndpointTried, fetchOne: typeof fetch = fetch, waitMs = WAIT_MS): Promise<TryAnswer> {
  const host = new URL(tried.baseUrl).host;
  let answer: Response;
  try {
    answer = await fetchOne(responsesOf(tried.baseUrl), {
      method: "POST",
      headers: { "content-type": "application/json", ...(tried.key === null ? {} : { authorization: `Bearer ${tried.key}` }) },
      body: JSON.stringify({ model: tried.model, input: "Reply with OK.", max_output_tokens: 16 }),
      signal: AbortSignal.timeout(waitMs),
    });
  } catch (error) {
    if ((error as { name?: unknown }).name === "TimeoutError") return { answers: false, line: `${host} does not answer within ${Math.ceil(waitMs / 1000)} s` };
    return { answers: false, line: `${host} does not answer: ${causeOf(error)}` };
  }
  if (answer.ok) return { answers: true, line: `${tried.model} answers at ${host}` };
  const said = messageOf(await answer.text().catch(() => ""));
  const because = said === "" ? "" : `: ${said}`;
  if (answer.status === 401 || answer.status === 403) return { answers: false, line: `${host} ${tried.key === null ? "asks for a key" : "refuses the key"} (HTTP ${answer.status})${because}` };
  return { answers: false, line: `${host} answers HTTP ${answer.status}${because}` };
}
