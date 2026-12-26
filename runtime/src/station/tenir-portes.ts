import { resolve } from "node:path";
import { InvalidConfig } from "../shared/index.ts";
import { doorsFile, holdDoors, DOORS_VARIABLE } from "./index.ts";

const REFUS = 2;

function refuser(motif: string): never {
  console.error(`brigade : les portes de la station refusent de démarrer — ${motif}`);
  process.exit(REFUS);
}

const racine = resolve(process.env.BRIGADE_STATION_DIR || refuser("BRIGADE_STATION_DIR n'est pas défini"));
let fichier: string | null;
try {
  fichier = doorsFile(process.env);
} catch (erreur) {
  if (erreur instanceof InvalidConfig) refuser(erreur.message);
  throw erreur;
}
if (fichier === null) refuser(`${DOORS_VARIABLE} n'est pas défini`);

const tenues = await holdDoors({ racine, fichier, dire: (ligne) => console.log(ligne) });
for (const signal of ["SIGTERM", "SIGINT"] as const) {
  process.on(signal, () => {
    void tenues.arreter().then(() => {
      console.log(`brigade : portes de la station fermées (${signal})`);
      process.exit(0);
    });
  });
}
process.on("SIGHUP", () => void tenues.relire());

const noms = Object.keys(tenues.ports().projets);
console.log(`brigade : portes de la station ouvertes — pid ${process.pid}, ports écrits dans ${fichier} ; ${noms.length === 0 ? "aucun projet" : `${noms.length} projet${noms.length > 1 ? "s" : ""} : ${noms.join(", ")}`}`);
