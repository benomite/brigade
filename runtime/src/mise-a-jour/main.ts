import { resolve } from "node:path";
import { readUpdateState, describeUpdateState, GUARD_MS, runUpdate, publications, machineSystem } from "./index.ts";

const REFUS = 2;
function refuser(motif: string): never { console.error(`brigade : mise à jour refusée — ${motif}`); process.exit(REFUS); }

const racine = resolve(process.env.BRIGADE_STATION_DIR || refuser("BRIGADE_STATION_DIR n'est pas défini"));
const dossier = resolve(process.env.BRIGADE_MISE_A_JOUR_DIR || refuser("BRIGADE_MISE_A_JOUR_DIR n'est pas défini"));
const [commande] = process.argv.slice(2);

if (commande === "etat") {
  for (const ligne of describeUpdateState(readUpdateState(dossier))) console.log(ligne);
  process.exit(0);
}
if (commande !== undefined) refuser(`commande inconnue « ${commande} » — attendu rien (un passage) ou etat`);

const ARCHITECTURES: Record<string, string> = { x64: "amd64", arm64: "arm64" };
const arch = ARCHITECTURES[process.arch] ?? refuser(`aucun paquet de la station pour l'architecture ${process.arch}`);
const garde = process.env.BRIGADE_MISE_A_JOUR_GARDE_S;
if (garde !== undefined && !/^[1-9]\d*$/.test(garde)) refuser(`BRIGADE_MISE_A_JOUR_GARDE_S=${garde} — attendu un nombre entier de secondes`);

let source;
try {
  source = publications(process.env.BRIGADE_MISE_A_JOUR_SOURCE, arch);
} catch (erreur) {
  refuser((erreur as Error).message);
}

const { issue } = await runUpdate({
  racine,
  dossier,
  systeme: machineSystem(),
  publications: source,
  dire: (ligne) => console.log(ligne),
  gardeMs: garde === undefined ? GUARD_MS : Number(garde) * 1000,
});
process.exit(issue?.quoi === "revenue" && issue.retour !== null ? 1 : 0);
