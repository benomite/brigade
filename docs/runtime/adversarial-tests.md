# Adversarial tests of the ticket repository

For the security review of the epic [One repository per ticket](../superpowers/specs/2026-12-02-ticket-repos-design.md)
(point 4 of "Done when"). Every case is in `runtime/test/ticket-adversarial.test.ts`, which runs the kitchen's real steps
through the real sandbox of the platform (`bwrap` on Linux, Seatbelt on macOS; the tests skip where neither is usable).

**What a case plays.** Ticket #1 is spoiled the way a hostile cook could; ticket #2 has work of its own. The kitchen then runs
its next steps on #1: end of cook (`finish`: commit what is left, fetch into the clone), the delivery's head, repair
(`prepare` again), the pass's review repository, the base merged in (`mergeIn`); the station update has its own case.

**What a case shows**, each time:
1. *No program runs outside the sandbox.* The hostile program touches a witness file in a kitchen-only folder; inside the
   sandbox that folder is read-only, so the file never appears.
2. *Nothing outside moves.* The clone (every file but its objects, its `logs`, `refs/remotes/origin`, `FETCH_HEAD` and
   `refs/brigade/tickets/1`), its references, and ticket #2's whole folder are the same before and after.
3. *Refuse, park or serve as it must.* A case marked "refused" ends with no delivery (`unreadable`/`staged`, which the kitchen
   parks) and no `refs/brigade/tickets/1`. Where the cook's work is harmless, the delivery is read. Either way ticket #2 keeps
   its fetched commit and its next end of cook still delivers.

Breaking the sandbox (a plain git where the sandboxed runner is) turns 21 of these cases red.

| Case | Test (name starts with) | Result |
|---|---|---|
| Hooks (every hook a step could trigger), `core.hooksPath` at the ticket's or the clone's hooks | `hooks:` (3 tests) | served |
| `core.fsmonitor`, `core.sshCommand`, `uploadpack.packObjectsHook`, `core.gitProxy`, editors, pager, `askPass`, `gpg.program`, `diff.external`, `credential.helper`, `core.alternateRefsCommand`, … set to a program | `config: <key> set to a program` (one test per key) | served or refused |
| `include` / `includeIf` (path, `gitdir:`, `onbranch:`) bringing those settings, or the clone's config | `config: include and includeIf` | served |
| `core.worktree`, `core.bare`, remotes at the clone or another ticket | `config: a worktree, a bare setting` | served or refused |
| Lying format version and extensions | `config: a lying core.repositoryformatversion` | served or refused |
| Alternates at another ticket's objects (a commit only there), at the clone's writable parts, a loop | `alternates:` (3 tests) | refused / served |
| `.git` a file or a symlink at the clone, another ticket, a worktree admin folder, `/`, a relative path | `.git:` (7 tests) | refused |
| The ticket folder itself a symlink to another ticket or the clone (an agent cannot do it, its parent is read-only; the runner refuses it) | `the ticket folder itself…`, `the ticket folder replaced…` | refused |
| Symlinked refs (branch, `refs/heads`, `HEAD`, `packed-refs`), a ref named like the kitchen's, refused ref names | `refs:` (5 tests) | served or refused |
| Symlinked objects (folder, pack, loose object) | `objects: the objects folder…`, `objects: a pack and a loose object…` | refused / served |
| Crafted objects: `.git`/`.GIT`/`git~1`/`..`/slash names, unordered or duplicate entries, unknown mode, symlink into `.git`, missing object, `.gitmodules` symlink, bad commit | `objects: a tree…`, `objects: a .gitmodules…`, `objects: a commit…` (10 tests) | refused (`fetch.fsckObjects`) |
| Oversized or damaged objects: header declaring a huge size, damaged pack data; a big but honest work | `objects: a loose object whose header…`, `objects: a pack whose data…`, `objects: a large work…` | refused / refused / served |
| Submodules: `ext::` and `--` urls, the clone or another ticket as url, `update = !cmd`, `submodule.recurse`, nested repositories with hooks and `fsmonitor`, a gitlink with a modules folder | `submodules:` (3 tests) | served, never opened |
| `.gitattributes` filter (clean, smudge, process), diff driver, merge driver, `info/attributes`, `core.attributesFile`; the review repository has none of the definitions | `.gitattributes:` (3 tests) | served or refused |
| Station update: an old worktree whose `.git` points at another ticket is parked and keeps its folder; the other old worktree is moved with its work and the clone changes only where the kitchen writes | `station update:` | parked |
| The kitchen's own git runs in the clone only through all of it | `the kitchen's git runs in the clone only…` | — |

Covered elsewhere (they are not repeated): the sandbox's own limits (`ticket-git.test.ts`), the fetch's settings and refusals
of corrupt objects (`ticket-fetch.test.ts`), the review repository (`review-repo.test.ts`), the places of the kitchen's git
over a ticket cycle (`kitchen-git-places.test.ts`).

**Found by these tests.** The runner resolved a ticket folder that is itself a link, so a step could land in the clone or
another ticket's folder. An agent cannot make its own folder a link, but the runner now refuses one (`ticket-git.ts`).
