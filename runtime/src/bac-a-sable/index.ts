export {
  authorizesBrigade,
} from "./brigade-ticket.ts";
export {
  CONSIGNE_DE_REFUS as REFUSAL_INSTRUCTION,
  LECTURES_INTERDITES as FORBIDDEN_READS,
} from "./configuration.ts";
export {
  sondesDeLaMachine as machineProbes,
  startTurn,
  type Sondes,
} from "./detection.ts";
export {
  dansLeBacASableLocal as inLocalSandbox,
  lireCaches as readCaches,
  PLATEFORME_LOCALE as LOCAL_PLATFORM,
  verifier as checkLocalSandbox,
  type BacASableLocal as LocalSandbox,
} from "./local.ts";
export {
  autorise as allows,
  passerParLaPorte as throughTheDoor,
  REGLES_DE_BASE as BASE_RULES,
  reglesDuProjet as projectRules,
  STATION_RULES,
  variablesDeRelais as proxyVariables,
  type Regle as HostRule,
} from "./reseau.ts";
export {
  estUneVerification as isACheck,
  viseUneVerification as aimsAtACheck,
} from "./verification.ts";
