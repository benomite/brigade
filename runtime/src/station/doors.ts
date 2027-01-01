import { mkdirSync } from "node:fs";
import { dirname, isAbsolute, join } from "node:path";
import { OTHER_HOSTS, countRefusals, openDoor, type DoorOptions, type Door } from "./door.ts";
import { KITCHEN_ALLOWLIST, publishedList, doorRefusals } from "./door-log.ts";
import { projectsOfTheKitchen, InvalidConfig, readJson, writeWhole } from "../shared/index.ts";
import { STATION_RULES } from "../sandbox/index.ts";
import { CONFIGURATION, readConfigurationFile } from "./configuration.ts";

export const DOORS_VARIABLE = "BRIGADE_STATION_PORTES";

export type Doors = { station: number | null; projets: Record<string, number> };
const NONE: Doors = { station: null, projets: {} };
const isAPort = (value: unknown): value is number => typeof value === "number" && Number.isSafeInteger(value) && value >= 1 && value <= 65535;

export function doorsFile(env: Record<string, string | undefined>): string | null {
  const portsFile = env[DOORS_VARIABLE];
  if (portsFile === undefined || portsFile === "") return null;
  if (!isAbsolute(portsFile)) throw new InvalidConfig(`${DOORS_VARIABLE} vaut « ${portsFile} » — attendu un chemin absolu`);
  return portsFile;
}

export function stationDoors(root: string, env: NodeJS.ProcessEnv) {
  const file = doorsFile(env);
  if (file !== null) return { file, station: readDoors(file).station };
  const own = join(root, "kitchen", "doors.json");
  holdDoors({ racine: root, fichier: own, dire: console.log }).catch(console.error);
  return { file: own, station: null };
}

export function readDoors(portsFile: string): Doors {
  const readOne = readJson<unknown>(portsFile, null);
  if (typeof readOne !== "object" || readOne === null) return NONE;
  const { station, projets: projects } = readOne as { station?: unknown; projets?: unknown };
  const readItems: Record<string, number> = {};
  if (typeof projects === "object" && projects !== null) for (const [name, port] of Object.entries(projects)) if (isAPort(port)) readItems[name] = port;
  return { station: isAPort(station) ? station : null, projets: readItems };
}

export function writeDoors(portsFile: string, doors: Doors): void {
  mkdirSync(dirname(portsFile), { recursive: true });
  writeWhole(portsFile, `${JSON.stringify(doors)}\n`, 0o644);
}

export type DoorsOptions = {
  racine: string;
  fichier: string;
  dire: (line: string) => void;
  relectureMs?: number;
  ouvrir?: (options: DoorOptions) => Promise<Door>;
};

export type HeldDoors = {
  relire(): Promise<void>;
  ports(): Doors;
  arreter(): Promise<void>;
};

const REREAD_MS = 2000;
const message = (error: unknown) => (error instanceof Error ? error.message : String(error));
const inNameOf = (project: string, line: string) => `brigade [${project}] : ${line.replace(/^brigade : /, "")}`;

export async function holdDoors(options: DoorsOptions): Promise<HeldDoors> {
  const { racine: root, fichier: portsFile, dire: tell } = options;
  const open = options.ouvrir ?? openDoor;
  const before = readDoors(portsFile);
  const opened = new Map<string, Door>();
  let station: Door | null = null;
  let stopped = false;
  const told = new Map<string, string>();

  const openOn = async (name: string, wanted: number | null, rules: DoorOptions["regles"], onRefusal: DoorOptions["surRefus"], said: (line: string) => void): Promise<Door> => {
    if (wanted !== null) {
      try {
        return await open({ port: wanted, projet: name, regles: rules, surRefus: onRefusal });
      } catch (error) {
        const code = (error as NodeJS.ErrnoException).code;
        if (code !== "EADDRINUSE" && code !== "EACCES") throw error;
        said(`le port ${wanted} de sa porte est pris (${code}) : elle en prend un autre`);
      }
    }
    return open({ port: 0, projet: name, regles: rules, surRefus: onRefusal });
  };

  const ports = (): Doors => ({
    station: station?.port ?? null,
    projets: Object.fromEntries([...opened].sort(([a], [b]) => a.localeCompare(b)).map(([name, door]) => [name, door.port])),
  });

  const oneTurn = async () => {
    if (stopped) return;
    let change = false;
    if (station === null) {
      const onRefusal = countRefusals((refusal) =>
        tell(`brigade : sortie de la station refusée — ${refusal.host === OTHER_HOSTS ? "d'autres hôtes encore" : `${refusal.host}:${refusal.port}`}${refusal.count > 1 ? ` (${refusal.count} tentatives)` : ""}`),
      );
      station = await openOn("la station", before.station, () => STATION_RULES, onRefusal, tell);
      change = true;
      tell(`brigade : porte de la station ouverte — 127.0.0.1:${station.port} (Anthropic et GitHub seulement)`);
    }
    const projects = [...readConfigurationFile(join(root, CONFIGURATION)).projets, ...projectsOfTheKitchen(root).map(({ name }) => ({ nom: name }))];
    const wanted = new Set(projects.map((project) => project.nom));
    for (const [name, door] of [...opened]) {
      if (wanted.has(name)) continue;
      opened.delete(name);
      await door.fermer();
      change = true;
      tell(inNameOf(name, "retiré de la configuration : sa porte est fermée"));
    }
    for (const name of [...told.keys()]) if (!wanted.has(name)) told.delete(name);
    for (const { nom: name } of projects) {
      if (opened.has(name) || stopped) continue;
      const said = (line: string) => tell(inNameOf(name, line));
      const published = join(root, "kitchen", name, KITCHEN_ALLOWLIST);
      try {
        const door = await openOn(name, before.projets[name] ?? null, publishedList({ avertir: said, published: published }), doorRefusals({ dire: said }), said);
        opened.set(name, door);
        told.delete(name);
        change = true;
        said(`porte ouverte — 127.0.0.1:${door.port}, liste blanche lue dans ${published}`);
      } catch (error) {
        const why = message(error);
        if (told.get(name) !== why) said(`sa porte ne s'ouvre pas, ses cooks ne partiront pas — ${why}`);
        told.set(name, why);
      }
    }
    if (change && !stopped) writeDoors(portsFile, ports());
  };

  let file: Promise<void> = Promise.resolve();
  const reread = () => {
    file = file.then(oneTurn).catch((error) => tell(`brigade : portes de la station — relecture en échec : ${message(error)}`));
    return file;
  };

  await file.then(oneTurn);
  const standby = setInterval(() => void reread(), options.relectureMs ?? REREAD_MS);

  return {
    relire: reread,
    ports,
    async arreter() {
      if (stopped) return;
      stopped = true;
      clearInterval(standby);
      await file;
      const all = [...opened.values(), ...(station ? [station] : [])];
      opened.clear();
      station = null;
      await Promise.all(all.map((door) => door.fermer()));
    },
  };
}
