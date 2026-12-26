// The station's gates: the only way out of a station. Each project's launches reach the network through its own gate, an HTTP
// relay on the local loop that lets only its allowlist through; the station holds them (`tenir-portes.ts`, its own service).
export {
  allowlistPublisher, // Publishes, when it changed, the hosts the base's tools open to the agents, where the project's gate reads them.
  KITCHEN_ALLOWLIST, // The file of a project's state where the kitchen publishes its allowlist (`network.json`).
} from "./porte-journal.ts";
export {
  ouvrirPorte as openDoor, // Opens one gate on the local loop, letting only its rules through.
} from "./porte.ts";
export {
  configPortes as doorsFile, // The gates' ports file (`BRIGADE_STATION_PORTES`), or null when the station holds no gate.
  lirePortes as readDoors, // The ports the gates wrote; a gate that wrote none is not open.
  tenirPortes as holdDoors, // Opens the station's gate and each project's, and holds them, rereading the projects.
  VARIABLE_PORTES as DOORS_VARIABLE, // The variable that names the gates' ports file.
} from "./portes.ts";
