import type { IncomingMessage } from "node:http";
import { createServer } from "node:https";
import type { Duplex } from "node:stream";
import type { Certificate } from "./certificate.ts";
import type { OpenPty, Pty } from "./pty.ts";
import { CLOSE_NORMAL, CLOSE_TOO_BIG, OPCODE, acceptKeyOf, closeFrame, encodeFrame, messageReader } from "./websocket.ts";

export type Command = { command: string; args: string[]; env: NodeJS.ProcessEnv };

export type TerminalOptions = {
  certificate: Pick<Certificate, "key" | "cert">;
  port: number;
  inheritedFd?: number;
  served: () => string[];
  stationAccount: () => Promise<number>;
  accountOfToken: (token: string) => Promise<number | null>;
  commandOf: (project: string) => Command;
  openPty: () => OpenPty;
  say: (line: string) => void;
  wait?: (ms: number) => Promise<void>;
};

const SECOND_PATH = /^\/second\/([^/]+)$/;
const BEARER = /^Bearer (\S+)$/i;
const FIRST_SIZE = { cols: 80, rows: 24 };
const FAILURE_STEP_MS = 1000;
const FAILURE_STEPS = 8;
const PTY_UNAVAILABLE_EXIT = 1;

const STATUS: Record<number, string> = { 400: "Bad Request", 401: "Unauthorized", 404: "Not Found", 426: "Upgrade Required" };

const send = (socket: Duplex, opcode: number, payload: Buffer) => void socket.write(encodeFrame(opcode, payload));
const sendJson = (socket: Duplex, message: object) => send(socket, OPCODE.text, Buffer.from(JSON.stringify(message)));
const whole = (value: unknown): value is number => typeof value === "number" && Number.isInteger(value) && value > 0;

function refuse(socket: Duplex, status: number): void {
  socket.end(`HTTP/1.1 ${status} ${STATUS[status]}\r\nConnection: close\r\nContent-Length: 0\r\n\r\n`);
}

type Session = { replace: () => void };

export function terminalServer(options: TerminalOptions) {
  const wait = options.wait ?? ((ms: number) => new Promise<void>((done) => setTimeout(done, ms)));
  const failures = new Map<string, number>();
  const sessions = new Map<string, Session>();

  const slowDownOf = (address: string) => Math.min(failures.get(address) ?? 0, FAILURE_STEPS) * FAILURE_STEP_MS;
  const fail = (socket: Duplex, address: string, project: string, why: string) => {
    failures.set(address, (failures.get(address) ?? 0) + 1);
    options.say(`terminal: refused ${address} for ${project} — ${why}`);
    refuse(socket, 401);
  };

  async function isTheStationsAccount(header: string | undefined): Promise<string | null> {
    const token = BEARER.exec(header ?? "")?.[1];
    if (token === undefined) return "no bearer token";
    const account = await options.accountOfToken(token).catch(() => null);
    if (account === null) return "GitHub does not know this token";
    const mine = await options.stationAccount().catch(() => null);
    if (mine === null) return "the station's own account is unknown";
    return account === mine ? null : "the token is another account's";
  }

  function open(socket: Duplex, project: string): void {
    sessions.get(project)?.replace();
    let ended = false;
    let terminal: Pty | null = null;
    const end = () => {
      if (ended) return;
      ended = true;
      terminal?.kill();
      if (sessions.get(project) === session) sessions.delete(project);
    };
    const session: Session = { replace: () => { socket.end(closeFrame(CLOSE_NORMAL)); end(); } };
    sessions.set(project, session);
    socket.on("close", end);
    socket.on("error", end);
    const finish = (code: number) => {
      if (ended) return;
      sendJson(socket, { type: "exit", code });
      socket.end(closeFrame(CLOSE_NORMAL));
      end();
    };
    try {
      const { command, args, env } = options.commandOf(project);
      terminal = options.openPty()(command, args, { ...FIRST_SIZE, env });
    } catch (error) {
      options.say(`terminal: the second of ${project} cannot open a terminal — ${(error as Error).message}`);
      sendJson(socket, { type: "output", data: `the station cannot open a terminal: ${(error as Error).message}\r\n` });
      return finish(PTY_UNAVAILABLE_EXIT);
    }
    const pty = terminal;
    pty.onData((data) => { if (!ended) sendJson(socket, { type: "output", data }); });
    pty.onExit(finish);
    const read = messageReader(
      ({ opcode, payload }) => {
        if (opcode === OPCODE.close) { socket.end(closeFrame(CLOSE_NORMAL)); return end(); }
        if (opcode === OPCODE.ping) return send(socket, OPCODE.pong, payload);
        if (opcode !== OPCODE.text) return;
        let message: { type?: unknown; data?: unknown; cols?: unknown; rows?: unknown };
        try { message = JSON.parse(payload.toString("utf8")); } catch { return; }
        if (message.type === "input" && typeof message.data === "string") pty.write(message.data);
        if (message.type === "resize" && whole(message.cols) && whole(message.rows)) pty.resize(message.cols, message.rows);
      },
      () => { socket.end(closeFrame(CLOSE_TOO_BIG)); end(); },
    );
    socket.on("data", read);
  }

  async function upgrade(request: IncomingMessage, socket: Duplex, head: Buffer): Promise<void> {
    const address = request.socket.remoteAddress ?? "unknown";
    const [path = ""] = (request.url ?? "").split("?");
    const project = SECOND_PATH.exec(path)?.[1];
    const named = project === undefined ? path : decodeURIComponent(project);
    await wait(slowDownOf(address));
    const why = await isTheStationsAccount(request.headers.authorization);
    if (why !== null) return fail(socket, address, named, why);
    failures.delete(address);
    if (project === undefined || !options.served().includes(named)) return refuse(socket, 404);
    const key = request.headers["sec-websocket-key"];
    if (request.headers.upgrade?.toLowerCase() !== "websocket" || typeof key !== "string") return refuse(socket, 400);
    socket.write(`HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${acceptKeyOf(key)}\r\n\r\n`);
    open(socket, named);
    if (head.length > 0) socket.emit("data", head);
  }

  const server = createServer({ key: options.certificate.key, cert: options.certificate.cert, minVersion: "TLSv1.3" });
  server.on("request", (_request, response) => { response.writeHead(426).end(); });
  server.on("upgrade", (request, socket, head) => {
    socket.on("error", () => {});
    upgrade(request, socket, head).catch((error: Error) => { options.say(`terminal: ${error.message}`); socket.destroy(); });
  });
  server.on("tlsClientError", () => {});

  return {
    listen: () => new Promise<number>((done, failed) => {
      server.once("error", failed);
      server.listen(options.inheritedFd === undefined ? { port: options.port } : { fd: options.inheritedFd }, () => { server.off("error", failed); done((server.address() as { port: number }).port); });
    }),
    close: () => new Promise<void>((done) => {
      for (const session of [...sessions.values()]) session.replace();
      server.close(() => done());
      server.closeAllConnections();
    }),
  };
}
