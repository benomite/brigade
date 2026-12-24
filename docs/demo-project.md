# The demonstration project: Brigade on a project that is not Brigade's own

**What it shows.** Brigade names no language, build tool, test tool or code host of its own: a project declares what it needs, in files of its
repository ([`stations-and-declarations.md`](stations-and-declarations.md)). The demonstration project, [`docs/demo-project/`](demo-project/),
is the proof: a small **C library** built by **`make`**, tested by its own test programs, with its CI on **GitLab**. Nothing in it is Node,
npm, TypeScript or GitHub. You put a ticket on it, and a ticket goes from `fire` to a merged merge request — with a red pipeline in the
middle, fixed by the cook from the failed job's log.

The same run is a test: `runtime/test/kitchen/demo-project.test.ts` takes the ticket through the real kitchen, with only the code host's REST
API faked (`runtime/test/support/fake-gitlab.ts`). This page is the same run on a real station.

## What the project holds

| File | What it declares |
|---|---|
| `src/`, `test/`, `Makefile` | The library (`clamp`) and its tests: `make test` builds and runs each `test/test_*.c` |
| `.gitlab-ci.yml` | The CI of its code host: one job, `make test` |
| `.brigade/kitchen.json` | Its services: tickets and code on `gitlab`; one review, `src/`, `test/` and `Makefile`, proved by the tool `report`, judged by the pass |
| `.brigade/tools.json`, `tools/proof.sh` | Its proof tool `report` ([the contract](../agents/kitchen/proof-tool.md)): a library draws no screen, so it writes `no-display.txt` with the tests' summary |
| `.claude/brigade/bac-a-sable.json` | The commands a cook may run: `make`, `make test`, `make clean`, `tools/proof.sh` |
| `.claude/brigade/worktree-setup.sh` | What a fresh worktree needs: the `build/` folder (nothing to install) |
| `.claude/brigade/projet.json` | The files a tool generates, left out of the chef's approval: `build/**`, objects, archives |

## Run it on a real station

You need a station ([`installation-station.md`](installation-station.md)) and a gitlab.com account. A self-hosted GitLab is not served
([`seams.md`](seams.md#gitlab-the-second-provider-gitlabcom)).

1. **Create the project on GitLab.** On gitlab.com, create a blank project, `<you>/demo-project`, private or public. Make sure its pipelines can
   run (shared runners; GitLab asks an account to verify itself once). Its Developers and above are the people Brigade trusts.
2. **Put the demonstration project in it.** Copy the folder `docs/demo-project/` of this repository to a place of its own, and push it as the
   project's `main`:

   ```sh
   cp -R docs/demo-project /tmp/demo-project && cd /tmp/demo-project
   git init -b main && git add -A && git update-index --chmod=+x .claude/brigade/worktree-setup.sh tools/proof.sh
   git commit -m "the demonstration project" && git remote add origin https://gitlab.com/<you>/demo-project.git && git push -u origin main
   ```

   **What to see:** a first pipeline on `main`, with one job `test`, green. The project's own tests pass before any ticket.
3. **Give the station its GitLab token.** The station holds one secret for GitLab, `GITLAB_TOKEN` (scope `api`): the app gives it the token of
   your `glab` once you are signed in; on a server, put it in the station's environment. An agent never holds it.
4. **Register the project.** Add one line to the station's `kitchen/projects` file, read again at every turn, no restart
   ([`runtime/README.md`](runtime/README.md#declaring-a-project)):

   ```
   demo <you>/demo-project main
   ```

   Or use the app's add-project screen, with the project's gitlab.com address. **What to see:** the project in the app, its Settings
   showing `ticketStore` and `codeHost` as `gitlab`, read-only, from `.brigade/kitchen.json`; no setting names a language or a tool.
5. **Open the ticket.** On the project's issues, create one with the label `fire` (the kitchen creates the labels it needs):

   > **Add `wrap(value, size)`: the value held in 0..size-1, a negative one too**
   > `wrap(7, 5)` is 2, `wrap(-1, 5)` is 4. Add it to the library, with its test.

6. **Watch it go.** In the app, or on the issue and the merge requests:
   - the ticket is **taken**: a branch `cook/<n>` and a cook in its own worktree. The cook runs the project's `worktree-setup.sh`, and may run
     only the commands of `bac-a-sable.json` (`make test` is one);
   - the cook **delivers**: a merge request `#<n> — …` whose description starts with `Closes #<n>`, and its pipeline runs `make test` on GitLab;
   - **if the pipeline is red** (a first attempt with C's `%`, which is negative for a negative value, is): the ticket gets the comment
     `Sent back to a cook (try 1/3): the CI is red: test`, and the next cook is given the failed job's whole log as a file
     (`FAIL test/test_wrap.c:7: wrap(-1, 5) expected 4, got -1`). It fixes it on the same branch; a new pipeline is green;
   - the **pass** reads the delivery, the pipeline and the report of the proof tool `report`, and answers `VERDICT: merge`;
   - the kitchen **merges** the merge request at the commit the pass judged, GitLab deletes the branch and closes the ticket.

   **What to see at the end:** the ticket closed, the merge request merged into `main`, `src/wrap.c` there, a green pipeline on `main`, and
   `build/` committed nowhere. Brigade ran no `npm`, no `node` for the project and made no call to GitHub for it.

If it stops: the ticket carries a label and a comment that say why (`parked`, a missing `GITLAB_TOKEN`, a pipeline that did not start). The
station's log says it once per turn.
