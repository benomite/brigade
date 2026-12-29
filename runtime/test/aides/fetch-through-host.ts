const host = process.env.FAKE_HOST_URL;
if (host !== undefined) {
  const real = globalThis.fetch;
  globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = String(input);
    if (!url.startsWith("https://gitlab.com/api/v4")) return real(input, init);
    const answered = await real(`${host}/forward`, { method: "POST", body: JSON.stringify({ url, method: init?.method, body: init?.body }) });
    const { status, body } = (await answered.json()) as { status: number; body: string };
    return new Response(status === 204 ? null : body, { status });
  }) as typeof fetch;
}
