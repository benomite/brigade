// Shared: the code every service uses, and the rules the app reads alike (it imports these files directly). Nothing here imports
// another service: launching a process with no prompt, the kitchen's git, state files written whole, the projects file, the
// labels, the trust of a ticket, the design review's files and decisions, the tools' declaration.
export {
  CLOSER_FILE, // The file of a project that holds the closer's settings (`.claude/brigade/projet.json`).
  DEFAULT_REMOVED_LINES, // The lines a closing pass may remove when the project sets none.
  readCloserSettings, // The closer's settings of a project: its calibration and the lines it may remove.
} from "./closer-settings.ts";
export {
  isClosing, // Whether an issue is a closing issue.
} from "./closing.ts";
export {
  planComment, // The kitchen's comment that holds a cook's plan on its ticket.
  planIn, // The steps of the last plan block of a text, at most eight.
} from "./cook-plan.ts";
export {
  dependenciesOf, // What a ticket depends on: its body's `Depends on` and its open "blocked by" links.
  dependsOn, // The tickets a body's `Depends on` names, its own epic left out.
} from "./dependencies.ts";
export {
  answerOf, // What a chef's answer says: whether it approves, and its words.
  asksTheChef, // Whether a ticket parked for the chef asks the chef anything, from its trusted comments.
  CHEF_CHANGE, // The kitchen's comment once it applied a chef's send-back.
  CHEF_WHY, // Why a send-back goes back to a cook, in the kitchen's words.
  imagesOf, // Whether a review request showed images, or why not.
  LOOK_OPENING, // The kitchen's word once it merged screens whose proof was made, for the chef to look at afterwards.
  lookMarker, // The marker of that word, naming the delivery and its images.
  OTHER_REQUEST, // The opening of any other request to the chef.
  REFUSED, // A refusal by the pass, in the kitchen's words.
  requestBody, // The text of a review request: every reason that applies.
  reviewState, // A design review's state from the trusted comments: ask, wait, approved or send-back.
  reviewWords, // The chef's words asking for a change to a pull request.
  SKETCHES_OPENING, // The opening of a round of sketches.
  sketchesState, // A round of sketches' state: asked, chosen (with the chef's words) or others.
  standingReview, // The request standing and its judge's latest valid answer: how the kitchen and the app read it.
  type ReviewState, // What `reviewState` reads.
  type Said, // A comment, with its author when the reader has it.
} from "./design/decisions.ts";
export {
  LIMITS, // The design review's limits: screens, image sizes, a proof's run.
  pngProblem, // Why some bytes are no image the reviewer may be shown, or null.
  visible, // A text with its hidden characters written out (`<U+200B>`).
} from "./design/limits.ts";
export {
  coveringReview, // The first review asking for a proof that covers a file of the delivery.
  decided, // What the kitchen decides from the reviews: risk zones, judges, design, proofs.
  filesOf, // The files a screen of a proof names.
  isAudioName, // Whether a name is a valid audio sample of a proof.
  NO_IMAGES, // What a request names as its images when its proof is the change alone.
  parseReview, // A proof's `review.json`, checked, or why it is invalid.
  parseSketches, // A round's `sketches.json`, checked, or why it is invalid.
  proofMissing, // What a review asking for an undeclared proof tool says to the chef, with what to add.
  proofTool, // The project tool a review's proof names.
  readSettings, // A project's `.brigade/kitchen.json`, read with its old keys, or null when it cannot be read.
  requestMarker, // The marker of a request to the chef: a review or a round of sketches.
  reviewHash, // The hash of what the chef sees of a review.
  sketchesHash, // The hash of what the chef sees of a round of sketches.
  type KitchenSettings, // A project's kitchen settings: its reviews and providers.
  type Review, // A proof's `review.json`: its source, screens and reason.
  type ReviewRule, // One review of the settings: its paths, proof and judge.
  type ReviewScreen, // One screen of a proof: its before, after and note.
  type Sketches, // A round's `sketches.json`: the question and the sketches.
} from "./design/review-file.ts";
export {
  ouvertADAutres as openToOthers, // Why others than the service's account may read a file, or null.
  writeSecret, // Writes a file only the service's account reads.
} from "./droits.ts";
export {
  CLAUDE_SAFEGUARDS, // How the Claude adapter supplies each safeguard.
  CODEX_SAFEGUARDS, // How the Codex adapter supplies each safeguard.
  codexSafeguards, // The safeguards Codex has on this station.
  missingSafeguard, // The first safeguard an engine cannot supply, named.
  SAFEGUARDS, // The safeguards of Brigade's security goal, shared by the runtime's engine seam and the app's.
  type CodexStation, // What a station's Codex setup is.
  type Safeguard, // One safeguard.
} from "./engine-safeguards.ts";
export {
  TRUSTED_TEXT_ONLY, // What Codex reads besides its input, switched off.
} from "./engine/codex-trusted.ts";
export {
  CLAUDE_API_SHOWN, // Claude by an API key, as an engine is named to the chef.
  CLAUDE_SHOWN, // Claude, as an engine is named to the chef.
  CODEX_SHOWN, // Codex, as an engine is named to the chef.
} from "./engines-shown.ts";
export {
  GENERATED_FILE, // The project's file that names what its tools generate, left out of the chef's approval.
  generatedOn, // The generated files a project declares on its base.
} from "./generated-files.ts";
export {
  ruleOf, // The rule a declared host gives, or why it is refused.
  type Origin, // A host as a project declares it.
  type Rule, // A host rule: a host or a domain, and a port.
} from "./host-rules.ts";
export {
  InvalidConfig, // The error that keeps the kitchen, the gates or the sandbox from starting on a configuration.
} from "./invalid-config.ts";
export {
  LABELS, // The labels the kitchen keeps its state in.
} from "./labels.ts";
export {
  LEGACY_NETWORK_FILE, // The old file where a project declared its network.
  projectNetwork, // What a project's cooks may reach besides Anthropic and GitHub.
} from "./legacy-network-file.ts";
export {
  projectsFile, // A station's projects file: `<station>/kitchen/projects`.
  projectsOfTheKitchen, // The projects a station serves, or none when the file cannot be read.
  readProjects, // The projects of a projects file's text.
  worktreesOf, // Where a project's tickets have their folders: beside the clone.
  type KitchenProject, // One project a station serves: its name, repository, base and clone.
} from "./projects.ts";
export {
  GITHUB, // A project's providers by default: GitHub for its tickets and its code.
  type Providers, // A project's providers: its ticket store's and its code host's.
} from "./providers.ts";
export {
  attempt, // What a function returns, or a fallback when it throws.
  readJson, // A JSON file's content, or a fallback when it is missing or unreadable.
  readState, // A state file of the kitchen; a broken one is set aside and said once.
  readText, // A file's text, or a fallback when it is missing or unreadable.
  writeState, // Writes a state file of the kitchen whole, or not at all.
  writeWhole, // Writes a file aside, then renames it over the old one.
} from "./read-json.ts";
export {
  REFUSAL_CODES, // The reasons a station refuses a project, as `en-service` keeps them.
  type RefusalCode, // One of those reasons.
} from "./refusal-codes.ts";
export {
  footingGuard, // Restarts the kitchen when its working folder or a binary it runs has vanished.
} from "./restart-check.ts";
export {
  atLeast, // Whether a `major.minor.patch` version is at least another.
  MINIMUM_VERSION, // The oldest `claude` that reads the whole sandbox configuration.
  SEATBELT, // The tool Claude Code's sandbox runs on macOS.
  VERSION, // A `major.minor.patch` version in a text.
} from "./sandbox-probes.ts";
export {
  execFile, // Runs a program and waits for it, never asking a question (no prompt from git, gh or ssh).
  execFileSync, // The same, synchronously.
  spawn, // Starts a program that never asks a question.
  spawnSync, // The same, synchronously.
  type ChildProcess, // A started program.
} from "./sans-invite.ts";
export {
  sleep, // The one place where the runtime waits for a delay.
} from "./sleep.ts";
export {
  takeFailedText, // The kitchen's word on a ticket whose take failed.
} from "./take-failed.ts";
export {
  readTools, // A project's `.brigade/tools.json`, checked, or why it is refused.
  TOOLS_DECLARATION, // The file where a project declares its tools.
  type Tool, // One declared tool: its name, command, hosts, secret and capability.
} from "./tools-declaration.ts";
export {
  ACCEPTED, // The label a writer puts on a ticket from an outside author so the kitchen takes it.
  TRUSTED, // Whose ticket the kitchen takes.
  trustedIssue, // Whether a ticket is trusted: its author writes to the repository, a writer accepted it, or it is the publication alert.
} from "./trust.ts";
export {
  gitCli, // The kitchen's git, run in the clone and its own worktrees, stopped at its time limit.
  gitLimits, // How long a git command may run: locally, and when it waits on the remote.
  GitTimeout, // A git command stopped at its limit.
  limitOf, // The limit of one git command, from its arguments.
  stop, // Stops a command and every process it started.
  strict, // The environment that makes git read no configuration a folder could plant.
  timedOut, // Whether an error says nothing of the ticket (a time limit, an undecided step).
  Undecided, // A failure that says nothing of the ticket.
  unlessTimedOut, // Takes a failure for an answer, unless it is undecided.
  type Git, // A git command of the kitchen: its folder and arguments, its output.
  type GitLimits, // How long a git command of the kitchen may run.
} from "./worktree-git.ts";
