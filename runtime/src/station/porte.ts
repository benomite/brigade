import type { IncomingMessage, ServerResponse } from "node:http";
import { connect, type AddressInfo, type Socket } from "node:net";
import type { Duplex } from "node:stream";
import { TOOLS_DECLARATION } from "../shared/index.ts";
import { allows, BASE_RULES, type HostRule } from "../bac-a-sable/index.ts";

const { createServer, request } = process.getBuiltinModule("node:http");

export type OptionsPorte = {
  port: number;
  projet: string;
  regles: (fraiches?: boolean) => HostRule[];
  surRefus?: (hote: string, port: number) => void;
  joindre?: (hote: string, port: number) => Socket;
};

export type Porte = { port: number; fermer(): Promise<void> };

export function garderLaListe(lire: () => HostRule[], options: { delaiMs: number; plancherFraisMs?: number; maintenant?: () => number; avertir?: (message: string) => void }): (fraiches?: boolean) => HostRule[] {
  const maintenant = options.maintenant ?? Date.now;
  const avertir = options.avertir ?? ((message: string) => console.error(message));
  let lues: { regles: HostRule[]; le: number } | null = null;
  let fraicheLe: number | null = null;
  return (fraiches = false) => {
    if (lues !== null && (fraiches ? fraicheLe !== null && maintenant() - fraicheLe < (options.plancherFraisMs ?? 0) : maintenant() - lues.le < options.delaiMs)) return lues.regles;
    if (fraiches) fraicheLe = maintenant();
    let courantes: HostRule[];
    try {
      courantes = lire();
    } catch (erreur) {
      avertir(`brigade : allowlist unreadable, the door sticks to ${lues === null ? "the base list" : "the last one read"} — ${erreur instanceof Error ? erreur.message : String(erreur)}`);
      courantes = lues?.regles ?? BASE_RULES;
    }
    lues = { regles: courantes, le: maintenant() };
    return courantes;
  };
}

export const ENTETE_DE_REFUS = "x-brigade-refus";

export const direRefus = (projet: string, hote: string, port: number) =>
  `brigade : “${hote}:${port}” is refused — not on the network allowlist of project “${projet}”. To open it: name “${hote}” in the hosts of a tool without a secret in ${TOOLS_DECLARATION}, merged on the integration branch.\n`;

function cible(brute: string): { hote: string; port: number } | null {
  const [, hote, port] = /^\[?([^\]]+?)\]?:([0-9]{1,5})$/.exec(brute) ?? [];
  return hote === undefined ? null : { hote, port: Number(port) };
}

export function ouvrirPorte(options: OptionsPorte): Promise<Porte> {
  const { projet } = options;
  const joindre = options.joindre ?? ((hote, port) => connect({ host: hote, port }));
  const passe = (hote: string, port: number): boolean => {
    if (allows(options.regles(), hote, port) || allows(options.regles(true), hote, port)) return true;
    try { options.surRefus?.(hote, port); } catch {}
    return false;
  };
  const reponse = (statut: string, texte: string, entetes: string[] = []) =>
    [`HTTP/1.1 ${statut}`, ...entetes, "Content-Type: text/plain; charset=utf-8", `Content-Length: ${Buffer.byteLength(texte)}`, "Connection: close", "", texte].join("\r\n");

  const serveur = createServer((demande: IncomingMessage, rendu: ServerResponse) => {
    const dire = (statut: number, texte: string, entetes: Record<string, string> = {}) => rendu.writeHead(statut, { "content-type": "text/plain; charset=utf-8", ...entetes }).end(texte);
    if (!/^http:\/\//i.test(demande.url ?? "")) return dire(200, `brigade : door of project “${projet}”\n`);
    let url: URL;
    try {
      url = new URL(demande.url ?? "");
    } catch {
      return dire(400, "brigade : unreadable address\n");
    }
    const port = Number(url.port || 80);
    if (!passe(url.hostname, port)) return dire(403, direRefus(projet, url.hostname, port), { [ENTETE_DE_REFUS]: url.hostname });
    const amont = request({ method: demande.method, host: url.hostname, port, path: `${url.pathname}${url.search}`, headers: demande.headers, createConnection: () => joindre(url.hostname, port) }, (recu) => {
      rendu.writeHead(recu.statusCode ?? 502, recu.headers);
      recu.pipe(rendu);
      for (const fin of ["error", "aborted"]) recu.on(fin, () => rendu.destroy());
    });
    amont.on("error", (erreur) => (rendu.headersSent ? rendu.destroy() : dire(502, `brigade : “${url.hostname}:${port}” is on the allowlist but does not answer — ${erreur.message}\n`)));
    rendu.on("close", () => amont.destroy());
    demande.pipe(amont);
  });

  const tunnels = new Set<Duplex>();
  const suivre = (prise: Duplex) => {
    tunnels.add(prise);
    prise.once("close", () => tunnels.delete(prise));
  };

  serveur.on("connect", (demande: IncomingMessage, client: Duplex, tete: Buffer) => {
    client.on("error", () => {});
    suivre(client);
    const vers = cible(demande.url ?? "");
    if (vers === null) return void client.end(reponse("400 Bad Request", "brigade : unreadable target\n"));
    if (!passe(vers.hote, vers.port)) return void client.end(reponse("403 Forbidden", direRefus(projet, vers.hote, vers.port), [`${ENTETE_DE_REFUS}: ${vers.hote}`]));
    const amont = joindre(vers.hote, vers.port);
    suivre(amont);
    let ouvert = false;
    amont.once("connect", () => {
      ouvert = true;
      client.write("HTTP/1.1 200 Connection Established\r\n\r\n");
      amont.write(tete);
      amont.pipe(client);
      client.pipe(amont);
    });
    amont.on("error", (erreur) => {
      if (ouvert) client.destroy();
      else client.end(reponse("502 Bad Gateway", `brigade : “${vers.hote}:${vers.port}” is on the allowlist but does not answer — ${erreur.message}\n`));
    });
    client.on("close", () => amont.destroy());
  });

  return new Promise((resoudre, rejeter) => {
    serveur.once("error", rejeter);
    serveur.listen(options.port, "127.0.0.1", () => {
      resoudre({
        port: (serveur.address() as AddressInfo).port,
        fermer: () => new Promise((ferme) => {
          serveur.close(() => ferme());
          serveur.closeAllConnections();
          for (const prise of tunnels) prise.destroy();
        }),
      });
    });
  });
}

const SILENCE_MS = 600_000;
const HOTES_MAX = 100;
export const AUTRES_HOTES = "*";

export function compterLesRefus(noter: (refus: { host: string; port: number; count: number }) => void, maintenant: () => number = Date.now): (hote: string, port: number) => void {
  const vus = new Map<string, { dit: number; tus: number }>();
  let fenetre = { debut: maintenant(), dits: 0, tus: 0 };
  return (hote, port) => {
    const instant = maintenant();
    if (instant - fenetre.debut >= SILENCE_MS) {
      if (fenetre.tus > 0) noter({ host: AUTRES_HOTES, port: 0, count: fenetre.tus });
      for (const [cle, vu] of vus) if (instant - vu.dit >= SILENCE_MS && vu.tus === 0) vus.delete(cle);
      fenetre = { debut: instant, dits: 0, tus: 0 };
    }
    const cle = `${hote}:${port}`;
    const vu = vus.get(cle);
    if (vu !== undefined && instant - vu.dit < SILENCE_MS) return void (vu.tus += 1);
    if (fenetre.dits >= HOTES_MAX) return void (fenetre.tus += 1);
    fenetre.dits += 1;
    vus.set(cle, { dit: instant, tus: 0 });
    noter({ host: hote, port, count: (vu?.tus ?? 0) + 1 });
  };
}
