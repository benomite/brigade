// Account: what a station publishes of itself on its account, so another computer's app shows it (on GitHub, a secret gist).
export {
  identityOf, // What the station says it is: its name, machine, version and cores.
  stationPublisher, // Publishes the station's identity, projects and engine in service when they change, and a sign of life.
} from "./github/publication.ts";
