import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdtempSync, writeFileSync } from "node:fs";
import { createConnection } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { connect as tlsConnect } from "node:tls";
import { stationPublisher } from "../../src/account/github/publication.ts";
import { certificateOf } from "../../src/terminal/certificate.ts";
import { addressesOf } from "../../src/terminal/publication.ts";
import { nodePty, type OpenPty, type Pty } from "../../src/terminal/pty.ts";
import { terminalServer } from "../../src/terminal/server.ts";
import { serveTerminal } from "../../src/terminal/station-terminal.ts";
import { CLOSE_NORMAL, OPCODE, closeFrame, encodeFrame, messageReader } from "../../src/terminal/websocket.ts";

const CHEF = 4242;
const CHEFS_TOKEN = "chef-token-secret";
const OTHERS_TOKEN = "other-token-secret";
const ACCOUNTS: Record<string, number> = { [CHEFS_TOKEN]: CHEF, [OTHERS_TOKEN]: 7 };
const SECOND_STAND_IN = "process.stdout.write('ready\\n');process.stdin.on('data',(d)=>{const t=String(d).trim();if(t==='quit')process.exit(3);process.stdout.write('got:'+t+'\\n')})";

const folder = () => mkdtempSync(join(tmpdir(), "terminal-"));

function pipedPty(spawned: string[][], resized: Array<[number, number]>, killed: string[]): OpenPty {
  return (command, args, options) => {
    spawned.push([command, ...args]);
    const child = spawn(command, args, { env: options.env, stdio: ["pipe", "pipe", "ignore"] });
    const pty: Pty = {
      onData: (listener) => void child.stdout.on("data", (chunk: Buffer) => listener(chunk.toString("utf8"))),
      onExit: (listener) => void child.on("close", (code) => listener(code ?? 1)),
      write: (data) => void child.stdin.write(data),
      resize: (cols, rows) => void resized.push([cols, rows]),
      kill: () => { killed.push(String(child.pid)); child.kill(); },
    };
    return pty;
  };
}

async function station(t: { after: (cleanup: () => Promise<void>) => void }, extra: { served?: string[]; waits?: number[]; lines?: string[] } = {}) {
  const spawned: string[][] = [];
  const resized: Array<[number, number]> = [];
  const killed: string[] = [];
  const lines = extra.lines ?? [];
  const certificate = certificateOf(folder());
  const server = terminalServer({
    certificate,
    port: 0,
    served: () => extra.served ?? ["brigade"],
    stationAccount: async () => CHEF,
    accountOfToken: async (token) => ACCOUNTS[token] ?? null,
    commandOf: (project) => ({ command: process.execPath, args: ["-e", SECOND_STAND_IN, project], env: process.env }),
    openPty: () => pipedPty(spawned, resized, killed),
    say: (line) => void lines.push(line),
    wait: async (ms) => void extra.waits?.push(ms),
  });
  const port = await server.listen();
  t.after(() => server.close());
  return { port, certificate, spawned, resized, killed, lines, server };
}

type Client = { status: number; frames: Array<Record<string, unknown>>; send: (message: object) => void; sendRaw: (frame: Buffer) => void; closed: Promise<void>; waitFor: (match: (frame: Record<string, unknown>) => boolean) => Promise<Record<string, unknown>>; end: () => void };

function client(port: number, options: { token?: string; path?: string; pin: string | null }): Promise<Client> {
  return new Promise((resolve, reject) => {
    const socket = tlsConnect({ host: "127.0.0.1", port, rejectUnauthorized: false });
    const frames: Array<Record<string, unknown>> = [];
    const waiting: Array<{ match: (frame: Record<string, unknown>) => boolean; done: (frame: Record<string, unknown>) => void }> = [];
    let head = Buffer.alloc(0);
    let upgraded = false;
    let answered = false;
    const read = messageReader(({ opcode, payload }) => {
      if (opcode !== OPCODE.text) return;
      const frame = JSON.parse(payload.toString("utf8")) as Record<string, unknown>;
      frames.push(frame);
      for (const one of waiting.filter((each) => each.match(frame))) one.done(frame);
    }, () => {});
    const closed = new Promise<void>((done) => socket.on("close", () => done()));
    socket.on("error", reject);
    socket.on("secureConnect", () => {
      const seen = `sha256:${createHash("sha256").update(socket.getPeerCertificate().raw).digest("hex")}`;
      if (options.pin !== null && seen !== options.pin) return reject(new Error("fingerprint differs from the pinned one"));
      const authorization = options.token === undefined ? "" : `Authorization: Bearer ${options.token}\r\n`;
      socket.write(`GET ${options.path ?? "/second/brigade"} HTTP/1.1\r\nHost: station\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==\r\nSec-WebSocket-Version: 13\r\n${authorization}\r\n`);
    });
    const answer = (status: number) => {
      if (answered) return;
      answered = true;
      const mask = Buffer.from([1, 2, 3, 4]);
      resolve({
        status,
        frames,
        send: (message) => void socket.write(encodeFrame(OPCODE.text, Buffer.from(JSON.stringify(message)), mask)),
        sendRaw: (frame) => void socket.write(frame),
        closed,
        end: () => socket.end(),
        waitFor: (match) => {
          const have = frames.find(match);
          return have === undefined ? new Promise((done) => waiting.push({ match, done })) : Promise.resolve(have);
        },
      });
    };
    socket.on("data", (chunk: Buffer) => {
      if (upgraded) return read(chunk);
      head = Buffer.concat([head, chunk]);
      const end = head.indexOf("\r\n\r\n");
      if (end < 0) return;
      const status = Number(/^HTTP\/1.1 (\d+)/.exec(head.toString("utf8"))?.[1]);
      upgraded = status === 101;
      answer(status);
      if (upgraded) read(head.subarray(end + 4));
    });
    socket.on("close", () => answer(0));
  });
}

test("the paired account's token, pinned to the published fingerprint, gets the second's output, types into it, resizes it and sees it exit", async (t) => {
  const one = await station(t);
  const phone = await client(one.port, { token: CHEFS_TOKEN, pin: one.certificate.fingerprint });
  assert.equal(phone.status, 101);
  await phone.waitFor((frame) => frame.type === "output" && String(frame.data).includes("ready"));
  assert.deepEqual(one.spawned[0]!.slice(-1), ["brigade"]);
  phone.send({ type: "input", data: "hello\n" });
  await phone.waitFor((frame) => frame.type === "output" && String(frame.data).includes("got:hello"));
  phone.send({ type: "resize", cols: 100, rows: 30 });
  phone.send({ type: "input", data: "quit\n" });
  assert.deepEqual(await phone.waitFor((frame) => frame.type === "exit"), { type: "exit", code: 3 });
  await phone.closed;
  assert.deepEqual(one.resized, [[100, 30]]);
});

test("a token of another account, or no token, gets 401 and no output, and the journal names the address and never the token", async (t) => {
  const waits: number[] = [];
  const one = await station(t, { waits });
  for (const token of [OTHERS_TOKEN, undefined, "unknown-token"]) {
    const phone = await client(one.port, { ...(token === undefined ? {} : { token }), pin: one.certificate.fingerprint });
    assert.equal(phone.status, 401);
    assert.deepEqual(phone.frames, []);
  }
  assert.deepEqual(one.spawned, []);
  assert.equal(one.lines.length, 3);
  assert.match(one.lines[0]!, /refused (::ffff:)?127\.0\.0\.1 for brigade/);
  assert.doesNotMatch(one.lines.join("\n"), /secret|unknown-token/);
  assert.deepEqual(waits, [0, 1000, 2000]);
});

test("repeated failures from one address are slowed down, and a good connection clears the slowing", async (t) => {
  const waits: number[] = [];
  const one = await station(t, { waits });
  await client(one.port, { token: OTHERS_TOKEN, pin: null });
  await client(one.port, { token: OTHERS_TOKEN, pin: null });
  const good = await client(one.port, { token: CHEFS_TOKEN, pin: null });
  good.end();
  await client(one.port, { token: OTHERS_TOKEN, pin: null });
  assert.deepEqual(waits, [0, 1000, 2000, 0]);
});

test("a project the station does not serve gets 404", async (t) => {
  const one = await station(t);
  const phone = await client(one.port, { token: CHEFS_TOKEN, path: "/second/unknown", pin: one.certificate.fingerprint });
  assert.equal(phone.status, 404);
  assert.deepEqual(one.spawned, []);
});

test("a client that does not pin the fingerprint cannot trust the certificate, and nothing is served in clear text", async (t) => {
  const one = await station(t);
  const refused = await new Promise<NodeJS.ErrnoException>((resolve) => {
    const socket = tlsConnect({ host: "127.0.0.1", port: one.port }, () => resolve(new Error("trusted")));
    socket.on("error", resolve);
  });
  assert.equal(refused.code, "DEPTH_ZERO_SELF_SIGNED_CERT");
  const clear = await new Promise<string>((resolve) => {
    const socket = createConnection({ host: "127.0.0.1", port: one.port }, () => socket.write(`GET /second/brigade HTTP/1.1\r\nHost: station\r\nAuthorization: Bearer ${CHEFS_TOKEN}\r\n\r\n`));
    let said = "";
    socket.on("data", (chunk) => { said += chunk.toString("latin1"); });
    socket.on("close", () => resolve(said));
    socket.on("error", () => resolve(said));
  });
  assert.doesNotMatch(clear, /HTTP\/1\.1/);
  assert.deepEqual(one.spawned, []);
});

test("a new connection for a project replaces the old session, which is closed with its second", async (t) => {
  const one = await station(t);
  const first = await client(one.port, { token: CHEFS_TOKEN, pin: null });
  await first.waitFor((frame) => frame.type === "output");
  const second = await client(one.port, { token: CHEFS_TOKEN, pin: null });
  await first.closed;
  assert.equal(one.killed.length, 1);
  await second.waitFor((frame) => frame.type === "output" && String(frame.data).includes("ready"));
  second.send({ type: "input", data: "still here\n" });
  await second.waitFor((frame) => frame.type === "output" && String(frame.data).includes("got:still here"));
  assert.equal(one.spawned.length, 2);
});

test("closing the socket ends the session's terminal", async (t) => {
  const one = await station(t);
  const phone = await client(one.port, { token: CHEFS_TOKEN, pin: null });
  await phone.waitFor((frame) => frame.type === "output");
  phone.sendRaw(encodeFrame(OPCODE.close, closeFrame(CLOSE_NORMAL).subarray(2), Buffer.from([1, 2, 3, 4])));
  await phone.closed;
  assert.equal(one.killed.length, 1);
});

test("a terminal that cannot open tells the phone and exits 1 instead of hanging", async (t) => {
  const lines: string[] = [];
  const certificate = certificateOf(folder());
  const server = terminalServer({ certificate, port: 0, served: () => ["brigade"], stationAccount: async () => CHEF, accountOfToken: async () => CHEF, commandOf: () => ({ command: "x", args: [], env: {} }), openPty: () => () => { throw new Error("node-pty is not installed"); }, say: (line) => void lines.push(line), wait: async () => {} });
  const port = await server.listen();
  t.after(() => server.close());
  const phone = await client(port, { token: CHEFS_TOKEN, pin: certificate.fingerprint });
  assert.deepEqual(await phone.waitFor((frame) => frame.type === "exit"), { type: "exit", code: 1 });
  assert.match(String(phone.frames[0]!.data), /node-pty is not installed/);
});

test("the certificate survives a restart of the station and terminal.json in the gist matches it", async (t) => {
  const root = folder();
  const before = certificateOf(root);
  assert.equal(certificateOf(root).fingerprint, before.fingerprint);
  assert.match(before.fingerprint, /^sha256:[0-9a-f]{64}$/);
  const lines: string[] = [];
  const terminal = serveTerminal({ root, env: { BRIGADE_TERMINAL_PORT: "0", BRIGADE_TERMINAL_ADDRESSES: "vpn.example, 10.9.0.2" }, served: () => ["brigade"], stationAccount: async () => CHEF, accountOfToken: async () => CHEF, say: (line) => void lines.push(line) });
  assert.deepEqual(terminal.documents(), {});
  await terminal.start();
  const published = terminal.documents()["terminal.json"] as { port: number; addresses: string[]; fingerprint: string };
  assert.equal(published.fingerprint, before.fingerprint);
  assert.ok(published.port > 0);
  assert.deepEqual(published.addresses.slice(-2), ["vpn.example", "10.9.0.2"]);
  const patched: Array<{ files: Record<string, { content: string }> }> = [];
  writeFileSync(join(root, "appairage.json"), JSON.stringify({ gist: "abc123" }));
  const publish = stationPublisher({ root, gh: async (args, input) => { if (args.includes("PATCH")) { patched.push(JSON.parse(input ?? "{}")); return "{}"; } return JSON.stringify({ files: {} }); }, engine: () => undefined, identity: { nom: "box", machine: "x", version: "1" }, documents: terminal.documents, say: (line) => void lines.push(line) });
  assert.equal(await publish(), true);
  assert.deepEqual(JSON.parse(patched[0]!.files["terminal.json"]!.content), published);
  assert.deepEqual(lines.filter((line) => /terminal|not published/.test(line)), []);
});

test("terminal.json lists the non-loopback interface addresses, then the host name, then the declared ones", () => {
  const interfaces = {
    lo: [{ address: "127.0.0.1", internal: true }],
    eth0: [{ address: "192.168.1.20", internal: false }, { address: "fe80::1", internal: false }, { address: "2001:db8::5", internal: false }],
  } as unknown as ReturnType<typeof import("node:os").networkInterfaces>;
  assert.deepEqual(addressesOf({ BRIGADE_TERMINAL_ADDRESSES: "vpn.example,192.168.1.20" }, interfaces, "box"), ["192.168.1.20", "2001:db8::5", "box", "vpn.example"]);
});

test("the real pseudo-terminal of the platform carries the second's output when node-pty is installed", async (t) => {
  let open: OpenPty;
  try {
    open = nodePty();
  } catch (error) {
    return t.skip(`node-pty is not built here — ${(error as Error).message.split("\n")[0]}`);
  }
  const pty = open(process.execPath, ["-e", "process.stdout.write('from-pty')"], { cols: 80, rows: 24, env: process.env });
  let seen = "";
  pty.onData((data) => { seen += data; });
  await new Promise<void>((done) => pty.onExit(() => done()));
  assert.match(seen, /from-pty/);
});
