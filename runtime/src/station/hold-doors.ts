import { resolve } from "node:path";
import { InvalidConfig } from "../shared/index.ts";
import { doorsFile, holdDoors, DOORS_VARIABLE } from "./index.ts";

const REFUSAL = 2;

function refuse(reason: string): never {
  console.error(`brigade : les portes de la station refusent de démarrer — ${reason}`);
  process.exit(REFUSAL);
}

const root = resolve(process.env.BRIGADE_STATION_DIR || refuse("BRIGADE_STATION_DIR n'est pas défini"));
let file: string | null;
try {
  file = doorsFile(process.env);
} catch (error) {
  if (error instanceof InvalidConfig) refuse(error.message);
  throw error;
}
if (file === null) refuse(`${DOORS_VARIABLE} n'est pas défini`);

const held = await holdDoors({ racine: root, fichier: file, dire: (line) => console.log(line) });
for (const signal of ["SIGTERM", "SIGINT"] as const) {
  process.on(signal, () => {
    void held.arreter().then(() => {
      console.log(`brigade : portes de la station fermées (${signal})`);
      process.exit(0);
    });
  });
}
process.on("SIGHUP", () => void held.relire());

const names = Object.keys(held.ports().projets);
console.log(`brigade : portes de la station ouvertes — pid ${process.pid}, ports écrits dans ${file} ; ${names.length === 0 ? "aucun projet" : `${names.length} projet${names.length > 1 ? "s" : ""} : ${names.join(", ")}`}`);
