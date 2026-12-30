import assert from "node:assert/strict";
import { execFile, spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { createServer, type Server } from "node:https";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import { after, before, test } from "node:test";
import { X509Certificate } from "node:crypto";

const APP = join(import.meta.dirname, "..", "..");
const JAVA_SOURCES = join(APP, "android", "natif", "app", "src", "main", "java", "com", "github", "benomite", "brigade", "Empreinte.java");
const HARNESS = join(import.meta.dirname, "..", "helpers", "EssaiEmpreinte.java");
const tools = ["javac", "java", "openssl"].every((tool) => spawnSync(tool, [tool === "openssl" ? "version" : "-version"]).status === 0);

const work = mkdtempSync(join(tmpdir(), "brigade-terminal-pinning-"));
let server: Server;
let url = "";
let fingerprint = "";

before(async () => {
  if (!tools) return;
  const made = spawnSync("openssl", ["req", "-x509", "-newkey", "rsa:2048", "-nodes", "-keyout", join(work, "key.pem"), "-out", join(work, "cert.pem"), "-days", "2", "-subj", "/CN=station"], { encoding: "utf8" });
  assert.equal(made.status, 0, made.stderr);
  const cert = readFileSync(join(work, "cert.pem"));
  fingerprint = `sha256:${new X509Certificate(cert).fingerprint256.replaceAll(":", "").toLowerCase()}`;
  server = createServer({ key: readFileSync(join(work, "key.pem")), cert }, (_, answer) => answer.end("terminal"));
  await new Promise<void>((listening) => server.listen(0, "127.0.0.1", listening));
  url = `https://127.0.0.1:${(server.address() as AddressInfo).port}/second/brigade`;
  const compiled = spawnSync("javac", ["-d", join(work, "classes"), JAVA_SOURCES, HARNESS], { encoding: "utf8" });
  assert.equal(compiled.status, 0, compiled.stderr);
});
after(() => {
  server?.close();
  rmSync(work, { recursive: true, force: true });
});

const run = promisify(execFile);
const connect = (pinned: string) => run("java", ["-cp", join(work, "classes"), "EssaiEmpreinte", url, pinned], { timeout: 60_000 });

test("against a self-signed server, the pinned TLS connects when the fingerprint is the certificate's", { skip: !tools && "no JDK or openssl on this machine" }, async () => {
  const done = await connect(fingerprint);
  assert.equal(done.stdout.trim(), "connected 200");
});

test("against a self-signed server, the pinned TLS refuses a fingerprint that is not the certificate's, and says both", { skip: !tools && "no JDK or openssl on this machine" }, async () => {
  const other = `sha256:${"0".repeat(64)}`;
  const done = await connect(other);
  assert.equal(done.stdout.trim(), `refused the station's certificate is ${fingerprint}, not ${other}`);
});
