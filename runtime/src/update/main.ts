import { resolve } from "node:path";
import { readUpdateState, describeUpdateState, GUARD_MS, runUpdate, publications, machineSystem } from "./index.ts";

const REFUSAL = 2;
function refuse(reason: string): never { console.error(`brigade : mise à jour refusée — ${reason}`); process.exit(REFUSAL); }

const root = resolve(process.env.BRIGADE_STATION_DIR || refuse("BRIGADE_STATION_DIR n'est pas défini"));
const folder = resolve(process.env.BRIGADE_MISE_A_JOUR_DIR || refuse("BRIGADE_MISE_A_JOUR_DIR n'est pas défini"));
const [command] = process.argv.slice(2);

if (command === "etat") {
  for (const line of describeUpdateState(readUpdateState(folder))) console.log(line);
  process.exit(0);
}
if (command !== undefined) refuse(`commande inconnue « ${command} » — attendu rien (un passage) ou etat`);

const ARCHITECTURES: Record<string, string> = { x64: "amd64", arm64: "arm64" };
const arch = ARCHITECTURES[process.arch] ?? refuse(`aucun paquet de la station pour l'architecture ${process.arch}`);
const guard = process.env.BRIGADE_MISE_A_JOUR_GARDE_S;
if (guard !== undefined && !/^[1-9]\d*$/.test(guard)) refuse(`BRIGADE_MISE_A_JOUR_GARDE_S=${guard} — attendu un nombre entier de secondes`);

let source;
try {
  source = publications(process.env.BRIGADE_MISE_A_JOUR_SOURCE, arch);
} catch (error) {
  refuse((error as Error).message);
}

const { issue } = await runUpdate({
  racine: root,
  dossier: folder,
  systeme: machineSystem(),
  publications: source,
  dire: (line) => console.log(line),
  gardeMs: guard === undefined ? GUARD_MS : Number(guard) * 1000,
});
process.exit(issue?.quoi === "revenue" && issue.retour !== null ? 1 : 0);
