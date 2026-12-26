// The sandbox: what an agent may do. Its enclosure (`bwrap` on Linux, Claude Code's sandbox on macOS), the network rules of a
// project, what no cook reads, and the hooks that let a cook run its project's checks. A risk zone; launching in it is `launch/`.
export {
  authorizesBrigade, // Whether a ticket lets its cook write the project's own `.claude/brigade/` files: it names one by its path.
} from "./brigade-ticket.ts";
export {
  CONSIGNE_DE_REFUS as REFUSAL_INSTRUCTION, // What a cook reads when `claude` refuses it a command.
  LECTURES_INTERDITES as FORBIDDEN_READS, // What the chef keeps under the home folder that no cook reads.
} from "./configuration.ts";
export {
  sondesDeLaMachine as machineProbes, // The probes of the machine the runtime runs on.
  startTurn, // A new turn of the kitchen: what the last turn could not tell is probed again.
  type Sondes, // What the detection reads of the machine; a test simulates it.
} from "./detection.ts";
export {
  dansLeBacASableLocal as inLocalSandbox, // A local kitchen's `claude` command line, wrapped in Claude Code's sandbox.
  lireCaches as readCaches, // The package caches a local cook may write (`BRIGADE_SANDBOX_CACHES`).
  PLATEFORME_LOCALE as LOCAL_PLATFORM, // The platform of a local kitchen: macOS.
  verifier as checkLocalSandbox, // Whether Claude Code's sandbox is usable here for a local kitchen, or what is missing.
  type BacASableLocal as LocalSandbox, // What a local kitchen keeps of its sandbox.
} from "./local.ts";
export {
  autorise as allows, // Whether a host and port are in a list of rules.
  passerParLaPorte as throughTheDoor, // Sends the runtime itself, and all it launches, through a gate.
  REGLES_DE_BASE as BASE_RULES, // What every cook reaches: Anthropic and GitHub, no package registry.
  reglesDuProjet as projectRules, // A project's allowlist: the base rules, GitLab when a service of it is there, then what its repository declares.
  STATION_RULES, // What the station itself reaches, never a cook: the base rules and GitHub's log storage.
  variablesDeRelais as proxyVariables, // The environment that sends a process through a gate.
  type Regle as HostRule, // One rule: a host, or a domain and its subdomains, and a port.
} from "./reseau.ts";
export {
  estUneVerification as isACheck, // Whether a command is one of the project's checks (tests, linters) that a cook may run.
  viseUneVerification as aimsAtACheck, // Whether a command aims at a check without being one: the hook says what to run instead.
} from "./verification.ts";
