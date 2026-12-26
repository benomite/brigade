# The simulation: the kitchen against random sequences of events

Our worst failures were all of one kind: a rule the kitchen keeps in every state it reaches, broken in one it did not
expect — a ticket cooked 571 times (#4880), an old approval that stayed valid (#4878), tries lost to a failure the base
already had (#4919). Each was found in production, then got its own test. The simulation looks for the next ones before a
project meets them (#4936). It borrows the idea of model checking (Lauren Tan, "All Code Is Slop (Except Mine)") without TLA+:
it runs **the real kitchen**, `openKitchen`, not a model of it.

It lives in `runtime/test/simulation/` and is test code only: nothing in `runtime/src` knows it.

## A world

| Part | What it is |
|---|---|
| The kitchen | `openKitchen`, as `main.ts` opens it, on a fake clock. A restart is a new kitchen on the same state folder |
| GitHub | `fakeGh` (`test/support/fake-kitchen.ts`) wrapped to fail the way the network does, and to be watched at every write |
| git | A real bare origin and a real clone; every ticket repository is real. The kitchen's `git push` can fail |
| Agents | One fake program for every role. The sequence says what the next cook, pass, manager or supervisor does |
| The CI | Follows the head of each pull request: a new commit gets the result the sequence planned for it |

A **sequence** is a list of plain steps (`steps.ts`); everything random is in the generator, so a world replays a sequence
the same way each time. The steps: tickets filed (with a dependency, or on no rail), epics already split, kitchen turns (the
clock moving on), restarts, a kitchen stopped at its n-th GitHub call (before or after the write landed), what the next
agent does (a delivery in a risk zone or not, nothing, `DONE:`, `PARK:`, `STUCK:`, `DEPENDS:`, a crash, a verdict
or none, forged approvals, a supervisor or manager that comments, unparks, closes or drops an approval), agents held
across turns, a CI red, running or green, now or for the next commit, a base red on some tests, a conflict, the chef's
answers (`merge`, the app's marker, words, noise; late, repeated, or with `parked:chef` not lifted), a push by hand, the
base moving, GitHub failing its next calls (reads too, or writes only, a write that landed or not), git pushes that fail
(network, or rejected by the remote), merges that fail.

At the end of a sequence the world **heals** (no more failures, every CI finished, every agent released) and the kitchen
runs until nothing changes: the rules about where a ticket ends are judged there.

## The rules

Judged in `rules.ts`, from what the world sees at the kitchen's two borders (what it writes to GitHub, what it launches)
and from what the world itself did. No rule reads the kitchen's own state.

| Rule | Must hold |
|---|---|
| `one-agent-per-ticket` | A ticket never has two agents at once (a cook and a pass included) |
| `answer-lost` | No run is launched over a run of the same name the kitchen has not read |
| `no-cook-without-cause` | A cook is launched again only if something happened to the ticket since its last launch: a red CI, a conflict, a refusal, a chef's answer, an unparked ticket, a delivery that did not come, a push the remote refused, a merge that failed, an agent's gesture, a dependency that closed, a commit pushed by hand |
| `cook-loop` | No ticket is cooked more than 14 times in one world |
| `taken-while-waiting`, `taken-off-the-rail` | A ticket waiting for an open ticket, or labelled `human`/`idea`/`epic`, is never cooked |
| `approval-not-for-this-change` | A pull request that changes a risk file is merged only if the chef answered `merge` to a request that showed exactly that change; an old approval, a refusal in between, an answer before any request, an agent's words never merge it |
| `try-lost-to-the-base` | No try is counted for a red CI whose failing tests all fail on the base too (an epic's tries included) |
| `answer-applied-twice` | A pull request is merged once; a refusal, a parking or an "already done" is posted once per agent answer |
| `tries-over-the-limit` | No ticket carries more tries than the limit |
| `closed-without-a-reason`, `parked-without-a-reason`, `ticket-left-hanging` | When the kitchen is quiet, every ticket is merged, closed with a comment, parked with a comment, or waits for something it names: an open ticket, an epic holding the place, the chef. An epic whose children are all closed is parked or has a pull request |
| `never-quiet`, `turn-crashes`, `turn-hangs`, `agent-hangs` | After the world heals the kitchen settles in 60 turns; a turn never throws but for a failure the world injected; it never hangs |

The rules the ticket names, and where they are:

| The rule | Judged by |
|---|---|
| No cook is relaunched without an end | `one-agent-per-ticket`, `no-cook-without-cause`, `cook-loop`, `never-quiet` |
| A ticket never has two cooks at once | `one-agent-per-ticket` |
| An old approval never merges new code, and nothing an agent writes counts as an approval | `approval-not-for-this-change` |
| A ticket never loses a try because of a failure its base already has | `try-lost-to-the-base` |
| An answer is never applied twice | `answer-applied-twice`, `answer-lost` |
| Every ticket ends up merged, closed, parked with a reason, or waiting for something it names | `closed-without-a-reason`, `parked-without-a-reason`, `ticket-left-hanging` |

## Looking for a failure

```bash
npm --prefix runtime run simulate -- --count 1000 --workers 8       # seeds 1 to 1000, one world per process
npm --prefix runtime run simulate -- --from 5000 --count 5000 --length 40
npm --prefix runtime run simulate -- --replay 8                     # the log of one seed
npm --prefix runtime run simulate -- --rule try-lost-to-the-base    # only a failure of that rule counts
```

A world takes one to ten seconds: a real git, a real relay per agent. A failure prints:

- its **seed**, the rule broken and why;
- the **shortest sequence** that still breaks the same rule (steps are dropped, by halves and then one by one, while it does);
- that sequence **as a test**, to paste in `runtime/test/simulation/replays.ts` (next section);
- the kitchen's log of the whole sequence.

`BRIGADE_SIMULATION_TRACE=1` adds every `gh` call to the log; `BRIGADE_SIMULATION_KEEP=1` keeps the world's folder.

## A failure becomes a test

`replays.ts` keeps the sequences the simulation found, as plain data; `replays.test.ts` plays them as normal tests.

- A sequence that finds a **fault** (below) breaks no rule in the kitchen as it is: its test says so.
- A failure the simulation found in the kitchen and **nobody fixed yet** is in `FINDINGS`: its test passes while the
  sequence still breaks its rule, and fails the day the kitchen is fixed, with the instruction to move the entry to
  `FIXED`, where the test expects no rule broken.

## The first proof: three faults put back

`faults.ts` puts back, one at a time, the mistake behind #4878, #4880 and #4919, by replacing a few exact lines of the
kitchen as it loads (`fault.ts`, a module hook: the files on disk never change; a replacement whose text is no longer
there fails loudly). The simulation finds each:

| Fault | Rule it breaks | Found at | The shortest sequence |
|---|---|---|---|
| #4878 `old-approval-merges-new-code`: the chef's approval is no longer tied to the change it was given for | `approval-not-for-this-change` | seed 50 | a ticket whose cook touches a risk file, a kitchen stopped twice in the middle of a turn, the chef's `merge`: the code delivered after the request is merged on the approval of the request |
| #4878 `agent-comment-approves`: an agent's comment no longer carries `The kitchen's <role>: ` | `approval-not-for-this-change` | a sequence written by hand (800 random seeds did not reach it) | a delivery waits for the chef, the chef asks for a change, a supervisor comments `merge`: the kitchen merges |
| #4880 `unpublished-delivery-relaunches-its-cook`: a delivery that cannot be published goes back to a cook | `no-cook-without-cause` | seed 5 | `file`, `turn`, a failed `git push`, `turn`: a second cook is launched and nothing happened to the ticket |
| #4919 `try-lost-to-the-base`: a red CI is no longer read against the base's | `try-lost-to-the-base` | seed 108 | a base red on `a test`, `b test`, `c test`; a ticket red on `a test`, `c test`: it counts a try |

The sequences are in `runtime/test/simulation/replays.ts`; `faults.test.ts` plays each against the faulty kitchen (it
breaks the rule the fault names) and `replays.test.ts` against the kitchen as it is (it breaks none).

## What the simulation found in the kitchen as it is

Run on the kitchen as it is (seeds 1 to 1,300, 28 steps each), 15 sequences broke a rule, four failures of the kitchen
and no false alarm left. None is fixed here (the ticket builds the checker); each is in `FINDINGS` (`replays.ts`) as a
sequence whose test passes while the kitchen still breaks the rule, and fails the day it is fixed.

- **A ticket parked with no reason** (9 sequences). After three failed publications `repositories/kept-deliveries.ts` (`publish`)
  parks the ticket with the label first and the comment second. A GitHub error between the two leaves it parked and
  silent. The other places comment first, then label (#5154).
- **An epic left open for ever** (3). An epic whose children are all closed with nothing delivered (a cook found its goal
  already reached, or the supervisor closed the only child) has no commit on its branch: `openFinishedEpics` skips it and
  `closeFinishedEpics` skips an epic that has a branch.
- **A merged epic child cooked again** (2). A kitchen stopped right after it merged an epic child's pull request, before
  it closed the child (a merge into an epic's branch does not close the issue), finds the child in pass with no open pull
  request and puts it back on the rail: its cook starts again on work that is merged.
- **A kept answer replaced by a cook** (1). A GitHub error that comes after a write landed keeps the cook's answer in its
  run folder; if the label that write set frees the ticket, the next cook's `startRun` replaces that folder, answer and
  all. Here every gesture of the answer had landed; with an answer half applied it would not be so.

## And TLA+?

Not now. The simulation reaches the approval and review flow the talk would model: the chef's answers, late or repeated,
a kitchen stopped between two gestures, a branch that moves under an approval. It found each of #4878's and #4880's and
#4919's mistakes in a few hundred random sequences, and two failures nobody had seen. A TLA+ model would check every
interleaving of a model of the flow, where the simulation checks a sample of the real code. Consider one if the search
stops finding anything while the approval flow still fails in production, or for a rule that needs every interleaving of
two actors the simulation plays one after the other (the app's answer arriving during a merge, for example).
