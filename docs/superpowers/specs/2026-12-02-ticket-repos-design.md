# One repository per ticket: agents never write where the kitchen's git works

Date: 2 Dec. 2026. Status: approved by the chef on 2 Dec. 2026, not built yet. It is built after the first step of the
lock ([plan](../plans/2026-12-01-one-station-lock.md)) has passed its gate, and before its second step.

## Why

The kitchen's git runs outside the sandbox, with the station's rights. Today each ticket is a `git worktree` of the
project's clone, so agents work inside the same repository the kitchen's git uses. Every place where an agent can
write and the kitchen's git later reads has needed its own guard: about 600 lines in `runtime/src`
(`worktree-git.ts`, `worktree-repair.ts`, `bac-a-sable/worktree-view.ts`, `copy-inside.ts`, part of `cloison.ts`),
and each review still finds more. The goal is a rule simple enough to hold without that list.

**The rule:** no agent can write in a folder where the kitchen's git runs, and the kitchen's git never runs in a
folder an agent can write to. The kitchen takes an agent's work only by fetching it, the way git fetches from a
repository it does not trust.

## Goals

- The rule holds on Linux and on macOS, with the same behaviour on both (the chef's choice of 1 Dec. 2026).
- No work is lost: what a cook committed or left uncommitted reaches the kitchen as today.
- Most of the guards above are deleted. `runtime/src` loses more lines than it gains, and `runtime/src/kitchen/`
  stays under its limit.

## Non-goals

- No change to what agents may do inside their own ticket folder, to the network gates or to the risk zones.
- No new outside source and no new way out.
- No change to the order of tickets, to epics, or to the chef's approvals.

## Anti-goals

- A design that keeps the old guards "just in case": that would add the new code to the old one.
- A design that makes the kitchen run git commands in a ticket folder, even read-only: that is the hole being closed.

## Approaches considered

1. **One repository per ticket** (chosen). Each ticket has its own repository, which borrows the clone's objects read-only. The kitchen
   fetches the result. Works the same on Linux and macOS, and deletes most guards.
2. **A separate system user for agents.** Strong isolation, but Linux only: the Mac would lose features. Refused.
3. **The kitchen's git in a sandbox too.** Keeps every guard and adds another layer. Refused: the opposite of
   simplification.

## Design

### The ticket repository

- `<worktrees>/<n>-github` becomes a repository of its own, made by the kitchen in an empty folder from the
  project's clone. It reads the clone's objects without copying them, and has no write access to them.
- The project's clone is read-only for every agent, on both systems. Agents never see its `config`, `hooks` or the
  other tickets' folders.
- Every git command that runs in a ticket repository runs inside the agent sandbox, with no network. This includes
  the kitchen's own steps there: bringing in the base, committing what a cook left, resetting for a review. The
  kitchen's unsandboxed git never runs there.
- An agent may make further worktrees or clones inside its own folder (comparison runs, #4998). They stay inside it.

### Taking the work out

- When a cook ends, a sandboxed step commits what it left, as today.
- The kitchen fetches the ticket's branch from that repository into its clone, under a kitchen-only reference. The
  part of git that reads the ticket repository runs inside the sandbox, read-only. The kitchen checks every object it
  receives, and pushes from its clone only what it fetched.
- Nothing else about the delivery changes: same branch, same pull request, same checks.

### The pass, the manager and the supervisor

- The pass judges in a fresh read-only repository at the commit it judges, never in the cook's folder.
- The manager and the supervisor keep reading the project's clone read-only.
- Folders that only the kitchen uses (epic updates, a merge of the base before a red CI is read again) stay worktrees
  of the clone: no agent runs there.

### Repairs

- A ticket repository git cannot read is never repaired in place. The kitchen moves it aside and makes a new one
  from the ticket's last fetched or published commit. The cook is told where the old folder is. The old folder is
  removed when the ticket closes.
- The recovery path of `worktree-repair.ts`, which copies files back, goes away.

### Moving tickets in progress

- When a station updates, each open ticket keeps its work. What was committed or left uncommitted in the old worktree is
  taken one last time, through the sandboxed path above, then the old worktree is moved aside. The next take uses a
  ticket repository.
- A ticket the update cannot move is parked with its reason, and its folder is kept.

## Constraints

- Git 2.39 or newer, as on the box today.
- The macOS sandbox must give the sandboxed git step the same limits as an agent: no network, write only in its own
  folder.
- The disk used per ticket stays small: objects are borrowed, not copied.
- Line limits as they are: `runtime/src/kitchen/` under 1,000, `app/src` at most 30,000. No limit is raised.

## Done when

1. On Linux and on macOS, no agent can write in the project's clone or another ticket's folder, and the kitchen's
   unsandboxed git runs in no folder an agent can write to. Tests show both.
2. A cook's committed and uncommitted work reaches its pull request as today, and an update moves tickets in
   progress without losing work.
3. The guards listed in "Why" are deleted or reduced to what the new design still needs. The report lists each one.
4. A security review of the final pull request finds no way for an agent to make the kitchen's git read or write
   outside the ticket repository, or run a program.
5. A real station serves its projects through one release without a hand repair.

## Left to the builder

- How the ticket repository borrows the clone's objects, and how the sandboxed fetch is wired on each system.
- The split into tickets, in small steps that each stay green. The order between stopping old worktrees and starting
  ticket repositories is left to the builder.
