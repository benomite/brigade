// The GitLab transport against a fake server: the project addressed by its path, paging by `x-next-page`, an error that names the call, a missing token, the kitchen's own identity.
import assert from "node:assert/strict";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { test } from "node:test";
import { gitlabApi, GITLAB_API } from "../../src/code-host/gitlab/api.ts";

async function serve(handle: (url: URL, headers: Record<string, string | string[] | undefined>, method: string) => { status?: number; headers?: Record<string, string>; body: unknown }) {
  const seen: string[] = [];
  const server = createServer((req, res) => {
    const url = new URL(req.url ?? "/", "http://x");
    seen.push(`${req.method} ${req.url}`);
    const answer = handle(url, req.headers, req.method ?? "GET");
    res.writeHead(answer.status ?? 200, { "content-type": "application/json", ...answer.headers });
    res.end(typeof answer.body === "string" ? answer.body : JSON.stringify(answer.body));
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  return { base: `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/v4`, seen, close: () => server.close() };
}

test("the transport speaks REST v4 of gitlab.com, and a project is addressed by its URL-encoded path", () => {
  const gl = gitlabApi({ GITLAB_TOKEN: "t" });
  assert.equal(GITLAB_API, "https://gitlab.com/api/v4");
  assert.equal(gl.project("group/sub/project", "/issues"), "/projects/group%2Fsub%2Fproject/issues");
});

test("a list is read page after page by x-next-page, with the token as the kitchen's; the kitchen's identity is /user", async () => {
  const auth: string[] = [];
  const server = await serve((url, headers) => {
    auth.push(String(headers.authorization));
    if (url.pathname === "/api/v4/user") return { body: { id: 7, username: "kitchen" } };
    const page = Number(url.searchParams.get("page"));
    return { headers: { "x-next-page": page < 3 ? String(page + 1) : "" }, body: [{ n: page }] };
  });
  try {
    const gl = gitlabApi({ GITLAB_TOKEN: "secret" }, { base: server.base });
    assert.deepEqual(await gl.pages({ path: gl.project("g/p", "/issues"), query: { state: "opened" } }), [{ n: 1 }, { n: 2 }, { n: 3 }]);
    const asked = server.seen.slice(0, 3).map((line) => new URL(line.slice(4), "http://x"));
    assert.deepEqual(asked.map((url) => [url.pathname, url.searchParams.get("state"), url.searchParams.get("per_page"), url.searchParams.get("page")]), [1, 2, 3].map((page) => ["/api/v4/projects/g%2Fp/issues", "opened", "100", String(page)]));
    assert.deepEqual(await gl.user(), { id: 7, username: "kitchen" });
    assert.ok(auth.every((one) => one === "Bearer secret"), auth.join());
  } finally { server.close(); }
});

test("a write is sent with its method; an answer without a body is null", async () => {
  const server = await serve((_url, _headers, method) => (method === "DELETE" ? { status: 204, body: "" } : { body: { ok: true } }));
  try {
    const gl = gitlabApi({ GITLAB_TOKEN: "t" }, { base: server.base });
    assert.deepEqual(await gl.call({ method: "POST", path: "/projects/g%2Fp/issues", body: { title: "x" } }), { ok: true });
    assert.equal(await gl.call({ method: "DELETE", path: "/projects/g%2Fp/issues/1" }), null);
    assert.deepEqual(server.seen, ["POST /api/v4/projects/g%2Fp/issues", "DELETE /api/v4/projects/g%2Fp/issues/1"]);
  } finally { server.close(); }
});

test("an error names the call and what GitLab said", async () => {
  const server = await serve(() => ({ status: 404, body: { message: "404 Project Not Found" } }));
  try {
    const gl = gitlabApi({ GITLAB_TOKEN: "t" }, { base: server.base });
    await assert.rejects(gl.call({ path: "/projects/g%2Fp/issues/9" }), /^Error: gitlab GET \/projects\/g%2Fp\/issues\/9: 404 .*Project Not Found/);
    await assert.rejects(gl.pages({ path: "/projects/g%2Fp/issues" }), /gitlab GET \/projects\/g%2Fp\/issues: 404/);
  } finally { server.close(); }
});

test("a missing token says so, naming the call, and nothing is sent", async () => {
  const server = await serve(() => ({ body: [] }));
  try {
    const gl = gitlabApi({}, { base: server.base });
    await assert.rejects(gl.user(), /gitlab GET \/user: GITLAB_TOKEN is not set: sign in to GitLab/);
    assert.deepEqual(server.seen, []);
  } finally { server.close(); }
});

test("a plain-text answer (a job's trace) is returned as it is, even when it would parse as JSON", async () => {
  const server = await serve(() => ({ body: "123" }));
  try {
    const gl = gitlabApi({ GITLAB_TOKEN: "t" }, { base: server.base });
    assert.equal(await gl.text({ path: "/projects/g%2Fp/jobs/1/trace" }), "123");
  } finally { server.close(); }
});
