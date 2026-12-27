import type { IncomingMessage, ServerResponse } from "node:http";
import { connect, type AddressInfo, type Socket } from "node:net";
import type { Duplex } from "node:stream";
import { TOOLS_DECLARATION } from "../shared/index.ts";
import { allows, BASE_RULES, type HostRule } from "../sandbox/index.ts";

const { createServer, request } = process.getBuiltinModule("node:http");

export type DoorOptions = {
  port: number;
  projet: string;
  regles: (fraiches?: boolean) => HostRule[];
  surRefus?: (host: string, port: number) => void;
  joindre?: (host: string, port: number) => Socket;
};

export type Door = { port: number; fermer(): Promise<void> };

export function keepList(read: () => HostRule[], options: { delaiMs: number; plancherFraisMs?: number; maintenant?: () => number; avertir?: (message: string) => void }): (fraiches?: boolean) => HostRule[] {
  const now = options.maintenant ?? Date.now;
  const warn = options.avertir ?? ((message: string) => console.error(message));
  let readItems: { regles: HostRule[]; le: number } | null = null;
  let freshOn: number | null = null;
  return (fraiches = false) => {
    if (readItems !== null && (fraiches ? freshOn !== null && now() - freshOn < (options.plancherFraisMs ?? 0) : now() - readItems.le < options.delaiMs)) return readItems.regles;
    if (fraiches) freshOn = now();
    let current: HostRule[];
    try {
      current = read();
    } catch (error) {
      warn(`brigade : allowlist unreadable, the door sticks to ${readItems === null ? "the base list" : "the last one read"} — ${error instanceof Error ? error.message : String(error)}`);
      current = readItems?.regles ?? BASE_RULES;
    }
    readItems = { regles: current, le: now() };
    return current;
  };
}

export const REFUSAL_HEADER = "x-brigade-refus";

export const sayRefusal = (project: string, host: string, port: number) =>
  `brigade : “${host}:${port}” is refused — not on the network allowlist of project “${project}”. To open it: name “${host}” in the hosts of a tool without a secret in ${TOOLS_DECLARATION}, merged on the integration branch.\n`;

function target(raw: string): { hote: string; port: number } | null {
  const [, host, port] = /^\[?([^\]]+?)\]?:([0-9]{1,5})$/.exec(raw) ?? [];
  return host === undefined ? null : { hote: host, port: Number(port) };
}

export function openDoor(options: DoorOptions): Promise<Door> {
  const { projet: project } = options;
  const reach = options.joindre ?? ((host, port) => connect({ host: host, port }));
  const pass = (host: string, port: number): boolean => {
    if (allows(options.regles(), host, port) || allows(options.regles(true), host, port)) return true;
    try { options.surRefus?.(host, port); } catch {}
    return false;
  };
  const answer = (status: string, text: string, headers: string[] = []) =>
    [`HTTP/1.1 ${status}`, ...headers, "Content-Type: text/plain; charset=utf-8", `Content-Length: ${Buffer.byteLength(text)}`, "Connection: close", "", text].join("\r\n");

  const server = createServer((incoming: IncomingMessage, rendered: ServerResponse) => {
    const tell = (status: number, text: string, headers: Record<string, string> = {}) => rendered.writeHead(status, { "content-type": "text/plain; charset=utf-8", ...headers }).end(text);
    if (!/^http:\/\//i.test(incoming.url ?? "")) return tell(200, `brigade : door of project “${project}”\n`);
    let url: URL;
    try {
      url = new URL(incoming.url ?? "");
    } catch {
      return tell(400, "brigade : unreadable address\n");
    }
    const port = Number(url.port || 80);
    if (!pass(url.hostname, port)) return tell(403, sayRefusal(project, url.hostname, port), { [REFUSAL_HEADER]: url.hostname });
    const upstream = request({ method: incoming.method, host: url.hostname, port, path: `${url.pathname}${url.search}`, headers: incoming.headers, createConnection: () => reach(url.hostname, port) }, (received) => {
      rendered.writeHead(received.statusCode ?? 502, received.headers);
      received.pipe(rendered);
      for (const end of ["error", "aborted"]) received.on(end, () => rendered.destroy());
    });
    upstream.on("error", (error) => (rendered.headersSent ? rendered.destroy() : tell(502, `brigade : “${url.hostname}:${port}” is on the allowlist but does not answer — ${error.message}\n`)));
    rendered.on("close", () => upstream.destroy());
    incoming.pipe(upstream);
  });

  const tunnels = new Set<Duplex>();
  const follow = (taking: Duplex) => {
    tunnels.add(taking);
    taking.once("close", () => tunnels.delete(taking));
  };

  server.on("connect", (incoming: IncomingMessage, client: Duplex, head: Buffer) => {
    client.on("error", () => {});
    follow(client);
    const to = target(incoming.url ?? "");
    if (to === null) return void client.end(answer("400 Bad Request", "brigade : unreadable target\n"));
    if (!pass(to.hote, to.port)) return void client.end(answer("403 Forbidden", sayRefusal(project, to.hote, to.port), [`${REFUSAL_HEADER}: ${to.hote}`]));
    const upstream = reach(to.hote, to.port);
    follow(upstream);
    let opened = false;
    upstream.once("connect", () => {
      opened = true;
      client.write("HTTP/1.1 200 Connection Established\r\n\r\n");
      upstream.write(head);
      upstream.pipe(client);
      client.pipe(upstream);
    });
    upstream.on("error", (error) => {
      if (opened) client.destroy();
      else client.end(answer("502 Bad Gateway", `brigade : “${to.hote}:${to.port}” is on the allowlist but does not answer — ${error.message}\n`));
    });
    client.on("close", () => upstream.destroy());
  });

  return new Promise((resolve, rejeter) => {
    server.once("error", rejeter);
    server.listen(options.port, "127.0.0.1", () => {
      resolve({
        port: (server.address() as AddressInfo).port,
        fermer: () => new Promise((closes) => {
          server.close(() => closes());
          server.closeAllConnections();
          for (const taking of tunnels) taking.destroy();
        }),
      });
    });
  });
}

const SILENCE_MS = 600_000;
const MAX_HOSTS = 100;
export const OTHER_HOSTS = "*";

export function countRefusals(note: (refusal: { host: string; port: number; count: number }) => void, now: () => number = Date.now): (host: string, port: number) => void {
  const seen = new Map<string, { dit: number; tus: number }>();
  let window = { debut: now(), dits: 0, tus: 0 };
  return (host, port) => {
    const instant = now();
    if (instant - window.debut >= SILENCE_MS) {
      if (window.tus > 0) note({ host: OTHER_HOSTS, port: 0, count: window.tus });
      for (const [key, seenOne] of seen) if (instant - seenOne.dit >= SILENCE_MS && seenOne.tus === 0) seen.delete(key);
      window = { debut: instant, dits: 0, tus: 0 };
    }
    const key = `${host}:${port}`;
    const seenOne = seen.get(key);
    if (seenOne !== undefined && instant - seenOne.dit < SILENCE_MS) return void (seenOne.tus += 1);
    if (window.dits >= MAX_HOSTS) return void (window.tus += 1);
    window.dits += 1;
    seen.set(key, { dit: instant, tus: 0 });
    note({ host: host, port, count: (seenOne?.tus ?? 0) + 1 });
  };
}
