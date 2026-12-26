// The engine: what runs an agent. The kitchen starts every agent through `startAgent` with the engine the station's switch
// chooses; only this service knows the engines (`claude/`, `claude-api/`, `codex/`). The seam: `docs/seams.md`.
export {
  fichierDeCreation as creationFileOf, // The file beside the Max token that holds its creation date.
  masquerLaConsole as maskConsole, // Masks the token in everything the runtime writes on its console.
  FICHIER_DU_JETON as TOKEN_FILE_VARIABLE, // The variable that names the Max token's file.
} from "./claude/token.ts";
export {
  DENIED_COMMANDS, // What an agent may never run, whatever the engine and the code host (`git push`).
  missingSafeguard, // The first safeguard an engine cannot supply, named (from shared).
  SAFEGUARDS, // The safeguards of Brigade's security goal that every engine must supply (from shared).
  startAgent, // Starts an agent on an engine, or refuses naming the safeguard it lacks.
  type Engine, // An engine: its id, what it needs, how it renders an agent's command line and reads its answer.
  type Role, // An agent's role: cook, pass, manager, supervisor, closer, second or conversation.
  type Safeguard, // One safeguard (from shared).
  type StartRequest, // What the kitchen hands the engine to start one agent.
} from "./engine.ts";
export {
  binaryOfEngine, // The binary an engine starts: Codex's own, else the station's.
  engine, // The engine by default: Claude.
  engineBinary, // The `claude` the station runs (`BRIGADE_CLAUDE_BIN`, else `claude`).
  engineOf, // The engine as this station can run it (Codex as its setup supplies it).
  ENGINES, // The engines that really run: Claude, by its subscription or an API key, and Codex.
} from "./engines.ts";
export {
  engineSettings, // The station's engine and fallback, read from its settings file at each choice.
  engineSwitch, // The station's switch: the engine an agent starts on now, the fallback while a quota is used up, or a wait.
  type EngineState, // The engine in service, as the station publishes it: its id, whether it is the fallback, and until when.
  type EngineSwitch, // What the switch offers: the choice, the quota seen used up, the state.
} from "./switch.ts";
