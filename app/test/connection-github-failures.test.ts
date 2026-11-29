// A `gh` that fails, judged by the app: what is the step to take, what is a cause (#4511).
import assert from "node:assert/strict";
import { chmodSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, test, type TestContext } from "node:test";
import { failureOfGh, readTheAccountGitHub, signInToGitHub } from "../src/connection-github.ts";
import { WITHOUT_POSIX } from "./helpers/posix.ts";

const folder = (t: TestContext) => {
  const made = mkdtempSync(join(tmpdir(), "brigade-4511-"));
  t.after(() => rmSync(made, { recursive: true, force: true }));
  return made;
};
// A stand-in program: a shell script that writes `output` and `errors`, and exits with `code`.
const program = (t: TestContext, body: string) => {
  const path = join(folder(t), "program");
  writeFileSync(path, `#!/bin/sh\n${body}\n`);
  chmodSync(path, 0o755);
  return path;
};

describe("a `gh` that fails, judged by the app", () => {
  const judged = (code: string | number | null, errors: string, killed = false) => failureOfGh("gh", 30_000, { code, killed, message: "Command failed" }, errors);

  test("no account is the step to take; no `gh`, no network, a limit, a timeout are causes", () => {
    assert.deepEqual(judged(4, "To get started with GitHub CLI, please run:  gh auth login"), { state: "sign-in-required" });
    assert.deepEqual(judged("ENOENT", ""), { state: "unavailable", cause: "gh-missing", link: "https://cli.github.com", detail: "Command failed" });
    assert.deepEqual(judged(1, "error connecting to api.github.com"), { state: "unavailable", cause: "network", detail: "error connecting to api.github.com" });
    assert.deepEqual(judged(1, "API rate limit exceeded"), { state: "unavailable", cause: "rate-limit", detail: "API rate limit exceeded" });
    assert.deepEqual(judged(null, "", true), { state: "unavailable", cause: "timeout", detail: "Command failed" });
    assert.deepEqual(judged(1, "HTTP 500: boom"), { state: "unavailable", cause: "github", detail: "HTTP 500: boom" });
  });

  test("the sign-in is `gh auth login` in the browser, over HTTPS", () => {
    assert.deepEqual(signInToGitHub("gh"), ["gh", "auth", "login", "--hostname", "github.com", "--web", "--git-protocol", "https"]);
  });

  test("the account is read with the app's own judgment when the main process passes none", { skip: WITHOUT_POSIX }, async (t) => {
    const signedOut = program(t, "echo 'To get started with GitHub CLI, please run:  gh auth login' >&2\nexit 4");
    assert.deepEqual(await readTheAccountGitHub({ gh: signedOut, env: process.env }), { nonConnecte: true });
    const offline = program(t, "echo 'error connecting to api.github.com' >&2\nexit 1");
    const readOne = await readTheAccountGitHub({ gh: offline, env: process.env });
    assert.ok("refus" in readOne && /cannot be reached/.test(readOne.refus));
  });
});

