# demo-project: a small C library, built with `make`, hosted on GitLab

A tiny library (`clamp`), its tests, and everything Brigade reads to cook a ticket on it. It is **the demonstration project**
of [`docs/demo-project.md`](../demo-project.md): none of its files names the language, package manager or code host Brigade itself is
made with.

| Where | What |
|---|---|
| `src/`, `test/` | The library and its tests: each `test/test_*.c` is a program, built and run by `make test` |
| `Makefile` | The build tool: `make` builds `build/libdemo.a`, `make test` runs every test program |
| `.gitlab-ci.yml` | The CI of the code host: one job, `make test` |
| `.brigade/kitchen.json` | The project's services (`gitlab` for tickets and code) and its one review |
| `.brigade/tools.json`, `tools/proof.sh` | The project's proof tool, `report` |
| `.claude/brigade/bac-a-sable.json` | The commands a cook may run: `make`, `make test`, `make clean`, `tools/proof.sh` |
| `.claude/brigade/worktree-setup.sh` | What a fresh worktree needs: the `build/` folder |
| `.claude/brigade/projet.json` | The files a tool generates (`build/**`, objects, archives), left out of the chef's approval |
