import assert from "node:assert/strict";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { test } from "node:test";
import { tryTheEndpoint } from "../src/engine/endpoint.ts";

type Seen = { method?: string; url?: string; authorization?: string; body: string };
async function endpointAnswering(answer: (seen: Seen, reply: ServerResponse) => void, run: (baseUrl: string, seen: Seen[]) => Promise<void>): Promise<void> {
  const seen: Seen[] = [];
  const server = createServer((incoming: IncomingMessage, reply) => {
    let body = "";
    incoming.on("data", (chunk) => (body += chunk));
    incoming.on("end", () => {
      const one = { method: incoming.method, url: incoming.url, authorization: incoming.headers.authorization, body };
      seen.push(one);
      answer(one, reply);
    });
  });
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  try {
    await run(`http://127.0.0.1:${(server.address() as { port: number }).port}/v1/`, seen);
  } finally {
    server.closeAllConnections();
    server.close();
  }
}
const json = (status: number, body: object) => (_: Seen, reply: ServerResponse) => reply.writeHead(status, { "content-type": "application/json" }).end(JSON.stringify(body));

test("an endpoint that answers is asked once on its Responses API, the agents' own, with the model and the key as a bearer; it answers in one line", async () => {
  await endpointAnswering(json(200, { output: [] }), async (baseUrl, seen) => {
    const host = new URL(baseUrl).host;
    assert.deepEqual(await tryTheEndpoint({ baseUrl, model: "open-model", key: "sk-given" }), { answers: true, line: `open-model answers at ${host}` });
    assert.deepEqual(seen.map(({ method, url, authorization }) => [method, url, authorization]), [["POST", "/v1/responses", "Bearer sk-given"]]);
    assert.equal(JSON.parse(seen[0]?.body ?? "{}").model, "open-model");
  });
});

test("an endpoint on the machine with no key is asked with no authorization", async () => {
  await endpointAnswering(json(200, {}), async (baseUrl, seen) => {
    assert.equal((await tryTheEndpoint({ baseUrl, model: "local", key: null })).answers, true);
    assert.equal(seen[0]?.authorization, undefined);
  });
});

test("why an endpoint does not answer, in one line: a key it asks for, a key it refuses, the error it gives", async () => {
  await endpointAnswering(json(401, { error: { message: "Invalid API key" } }), async (baseUrl) => {
    const host = new URL(baseUrl).host;
    assert.deepEqual(await tryTheEndpoint({ baseUrl, model: "m", key: null }), { answers: false, line: `${host} asks for a key (HTTP 401): Invalid API key` });
    assert.deepEqual(await tryTheEndpoint({ baseUrl, model: "m", key: "sk-wrong" }), { answers: false, line: `${host} refuses the key (HTTP 401): Invalid API key` });
  });
  await endpointAnswering(json(404, { error: { message: "The model `nope`\ndoes not exist" } }), async (baseUrl) => {
    assert.deepEqual(await tryTheEndpoint({ baseUrl, model: "nope", key: null }), { answers: false, line: `${new URL(baseUrl).host} answers HTTP 404: The model \`nope\` does not exist` });
  });
  await endpointAnswering((_, reply) => reply.writeHead(500).end(`<html>${"x".repeat(400)}</html>`), async (baseUrl) => {
    const { line } = await tryTheEndpoint({ baseUrl, model: "m", key: null });
    assert.ok(line.startsWith(`${new URL(baseUrl).host} answers HTTP 500: <html>`) && !line.includes("\n") && line.length < 220, line);
  });
});

test("an endpoint that is not there, or does not reply in time, does not answer", async () => {
  let closed = "";
  await endpointAnswering(json(200, {}), async (baseUrl) => { closed = baseUrl; });
  assert.deepEqual(await tryTheEndpoint({ baseUrl: closed, model: "m", key: null }), { answers: false, line: `${new URL(closed).host} does not answer: ECONNREFUSED` });
  await endpointAnswering(() => {}, async (baseUrl) => {
    assert.deepEqual(await tryTheEndpoint({ baseUrl, model: "m", key: null }, fetch, 200), { answers: false, line: `${new URL(baseUrl).host} does not answer within 1 s` });
  });
});
