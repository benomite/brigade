# App design: one source of truth, new screens, and the chef's design review

Status: approved by the chef on 2026-11-29; the epics in 7.1 on 2026-11-30. Steps 1 and 2 of section 10 are done: #4878 is merged and installed, and the pass read a PNG in its real sandbox on the Linux box (trial #4889). The Mac sandbox has not been tried. Section 1 and the faults listed in 8.4 describe the app and the kitchen as they were on 2026-11-29.

"Chef" marks a decision the chef approved. "Call" marks one the second made, with its reason: the chef can change it while reading.

## 1. Intent

The app must be pleasant and consistent, and serve **autonomy and trust** (Chef). There is no single complaint to fix.

**The test for each overview** (Call): within five seconds, it says whether a human must act, whether the kitchen is moving, and what was delivered. Uncertain or old information is never shown as certain.

What is wrong today:

- The mockup of 8 November is called the source of truth, but nobody works from it: its repo copies differ from the canvas, the canvas shows 3 project tabs where the app has 5, and the cook and manager prompts do not name it.
- Every card on the board has about the same weight, whether it needs a human or is only a record.
- The screen on which the chef validated a design was removed by #4797. Its ticket, written by the second, said "there is no designer in V2". That was a mistake: validating a screen is the chef's role, not a designer's. No code was found in the kitchen that waits for a design validation. Only the text question `Design choice` remains, without an image.

## 2. Goals, non-goals, anti-goals

**Goals**

1. One source of truth: the app itself, plus a short page of rules.
2. The approved look on every screen, on desktop and phone.
3. The chef can choose a direction before the code and approve finished screens, on the projects that ask for it.
4. A useful sheet when a ticket is opened.

**Non-goals**: a light theme, a new font, a new information architecture (the five project tabs stay), a designer agent, changes in other projects' repositories. Stations, Agents and Know-how take the new rules and components; their content does not change.

**Anti-goals**: the work has failed if any of these happens, even if the screens look right.

- A second design reference appears beside the app.
- A ticket loses its card or is no longer counted.
- Projects can no longer be told apart by color.
- The chef is asked about something an agent can decide, or is shown a delivery the pass has not approved.
- An approval covers images the chef has not seen, or an agent's text counts as the chef's approval.
- A missing reading is shown as a fact ("main is green", "nothing cooking").

## 3. Constraints

- **Security.** No leg of the lethal trifecta reopens. No new network destination. Images and their texts are data, never commands.
- **Size.** `app/src` stays under 30,000 lines, as `app/test/taille-de-app-src.test.ts` counts them: 28,923 on 29 November, so 1,077 are left. The review and the sketches share their components. Epic 1 may first remove code that nothing uses, or move to epic 1 the replacement of an old component it needs, but it does not cut a feature to make room. `runtime/src/kitchen/` stays under 1,000 lines (997 today) and the code it reaches under 10,000. These limits are not raised. The new kitchen rules go in a file beside `runtime/src/epics/epics.ts`; the call in `kitchen.ts` replaces code that moves there. New components replace old ones; they are not added beside them.
- **GitHub quota.** At most one automatic read a minute per project, and none during a quota pause. The desktop already does this. The Android app does not: it starts a read every 30 seconds and has no pause, so it gets both limits before it gets any new read. See section 9.
- **Protected tests.** Tests follow the behavior they check. A test is removed only with the behavior it covers, and each new check is proved by breaking the code. This work has no line target for tests.
- **Fictional data only.** Brigade is public: scenarios, captures and docs name no real client, project or person.
- **Where the app runs.** Mac, Windows, Linux and Android. The app has no build step.

## 4. Approaches considered

**Source of truth**

| | What it is | Trade-off |
|---|---|---|
| **A. The app (chosen, Chef)** | Variables, components, a short page of rules, and a gallery generated from real screens | Always true, since it is the product. Exploring still needs a throwaway canvas. |
| B. A design canvas | The app copies the canvas | Good for drawing, but it drifts. That is what happened to the 8 November mockup. |
| C. A separate design system | A package or site used by the app | Built for several products; here it is one more thing to keep in step. |

**Look**: A (warm and dark), B (control room) and C (daylight) were drawn. The chef chose A's structure and mood with B's card style, without the metal rail, and rejected C.

**Cards**: one color per column was drawn and rejected, because the column already gives the state. The chef chose one card in three sizes, by importance.

**Design review**

| | What it is | Trade-off |
|---|---|---|
| **A. The kitchen's existing merge stop, with images (chosen, Call)** | Same labels and same wait for the chef as a risk zone. The captures are in the delivery. | Little new code and one merge path. PNG files stay in git history. |
| B. Restore the 1.2.4 code | Its screen plus the old runtime's `design` command | The command and the state behind it are gone, and it had two merge paths (desktop and phone). |
| C. GitHub's own PR review | The chef reviews images on GitHub | No app code, but no side-by-side view or zoom, and a poor phone experience. |

The chef approved the review screens, its rules and the setting in section 8. Approach A is how the second proposes to build them.

## 5. Source of truth (Chef)

- **Values**: `app/src/vue/tokens.css` for the skin, `app/src/colors.ts` for project colors. No other file writes a color, text size, spacing or radius.
- **Components**: `app/src/vue/components/`. A pattern used on two screens is a component.
- **Rules**: `docs/design.md`, in English, at most 150 lines (Call). It covers priorities, card sizes, color meanings, states, words, and what a visual change must deliver. It points to the code for values and does not copy them.
- **Gallery**: `node scripts/capture-ecran/capture.ts --gallery <dir>` (Call) renders every scenario, plus a page of components in all their states, and writes an `index.html` beside the images. It uses the real view and the frozen fictional data. It is generated on demand and never committed, so it cannot drift. Scenarios for screens that no longer exist are removed. There is no new CI job.
- **Canvas**: the canvas used to explore is private. Cooks cannot open it, so **this document is enough to build from**. Once its screens are in the app, its mockups have no authority.
- **Removed**: `docs/maquettes/app/`, and every comment, doc or instruction that names it, `CLAUDE.md` included. Its tests (`app/test/skin.test.ts`, `app/test/lexicon.test.ts` and the others that name the folder) move in the same delivery. A check that a color appears in a mockup becomes a check that only the token files write colors. Word checks read `app/src/vue/lexicon.js`.
- **Agents**: the project's `CLAUDE.md` names `docs/design.md` and the gallery command. The cook and pass prompts serve every project, so they say only: follow the design rules the project's `CLAUDE.md` names, if any.

**New checks**: every `var(--x)` without a fallback is defined in CSS or set by the view. Today `cards-of-chef.css:69` uses `--pas-6`, which `tokens.css` does not define: it becomes 32px. The color checks are in 6.1.

## 6. Visual rules (Chef)

### 6.1 Color: each one has one job

**The color says which project you are in. Cream says a human must act.** Color is never the only signal.

| Use | Color |
|---|---|
| Project | Its tile in the left bar, the 4px line above its space and its second, its name, the 3px line under the open tab, the recommended button. The separate tile (`onglet`) and space (`accent`) colors stay: the tile uses the first, everything else the second. |
| A human must act | Cream `#f3efe6` with ink `#1b1c1e`, filling large cards. The question at the top of a project has only a `#d8d2c6` outline. |
| Unusual, still handled by the kitchen | The state yellow `#e9c46a`, always with a triangle and text. |
| Everything else | Neutral. Columns have no color. (2026-12-05, #5319: unchanged. The chef judged the board too flat and chose to work the card, not to color the columns; see 6.3.) |

- Red stays for errors and for removing something. The other state colors stay where a component gives them a meaning, but not on board cards.
- This replaces the 8 November rule that put every ticket on cream paper.
- **On Home**, `#ece6dc` (the accent outside a project) is close to cream. It never fills an area there. It only marks focus and the selected item; cream fills only cards and count pills that need a human (Call).
- **Surfaces**: page `#151310`, left bar `#0f0e0c`, second `#0c0b09`, raised block `#211e1a`, medium card `#2a2620`, selected `#35302a`. **Lines**: `#35302a`; `#39342c` in lists; `#7a6a59` around secondary buttons and fields. **Text**: `#f0ebe2`, soft `#d6cfc3`, muted `#bdb5a8`. Ink on a project color: `#0f0e0c`. Removal text: `#ffb4a8`.
- **Project names**: text in a project color goes only on the page, left-bar and second backgrounds. On a raised, medium or selected surface, some palette colors are too dark to read as text (cobalt is 4.10:1 on the raised block), so the name uses normal text with a square of the project color beside it. This changes some mockups, such as the active rows on Home (Call).
- **Checks**: for each of the 16 palette colors, the ink has a contrast of at least 4.5:1 on it, and `gap()` to cream is at least `DISTINCT` (15). A custom color closer than `CLOSE` (10) to cream gets the existing similarity warning. Text has a contrast of at least 4.5:1 on each surface it uses. A custom color on which the ink has less than 4.5:1 also gets a warning; it is not refused (Call).

### 6.2 Type and space

Archivo for the interface; JetBrains Mono only for what is copied as is (ticket numbers, paths, commands). Desktop text: 11, 13, 15 and 20px, plus 28px for a page's main sentence (Call: a new token). Phone: body text at least 15px, 13px only for context lines, 16px in fields, targets at least 44px. Steps: 4, 8, 12, 16, 24 and 32px. Radius: 6px for cards, 8px for buttons, fields and blocks.

### 6.3 One card, three sizes

> **2026-12-05 (#5319), the board rule changed by the chef's choice.** A card shows its title on up to three lines (full on hover and in the sheet), a summary (the first line of prose of the ticket), and **every** fact it has as small tags in one row; columns are at least 206px wide. This replaces the two-line title, the one-line small title and the "at most one key fact" rule below. The other rules of this section stay.

The size depends on importance, never on the column. Inside a card: the title, the key fact if there is one, then a small context line.

| Size | When | Look |
|---|---|---|
| Large | A human must act, in any column | Cream, full title (15px, semibold), and `Answer`, `Choose a direction`, `Approve screens`, `Review and merge` or `See what to do` |
| Medium | The ticket is moving or can be taken | Medium-card color, two-line title (13px, semibold), key fact if there is one |
| Small | A record: served, set aside, held by another ticket, or not ready | No background, a thin line, one-line title (13px), one context line |

- In each column, large cards come first, then medium, then small. Within a size, the kitchen's order stays. **Every ticket keeps a card and is counted.**
- **At most one key fact is highlighted**, the first that applies: human action; `Last try, 3 of 3` (yellow); `<time>, longer than usual` (yellow); `Urgent`; `Try 2 of 3`; PR and changed lines; time. The first try shows nothing.
- `Urgent` is for `prio:0` only. A merge card always shows its changed lines. The epic's name is small, on large and medium cards. `Served` has one subheading, `Not released yet · N`. `waits for #N` shows only on a card that is held.
- A card's action leads to its question at the top of the project, or opens its full-screen review. It does not repeat the answer buttons.
- "A human must act" means `parked:chef` without `approved`, `parked:chef` with `approved` (a merge or a design review), or `human`. Cards assigned to someone else stay under `Awaiting others` and are not counted as the chef's.
- **A card never shows a CI state**: the app has none per card.

**`longer than usual`** (Call). It applies to Cooking and Pass cards. Take the median `durationMs` of the tickets served in the last 24 hours. With fewer than 5 durations, there is no alert. Otherwise, the alert shows when the time in the column is above both twice the median and the median plus 15 minutes. Served durations cover the time from the last take to the merge, which is longer than one step, so the alert comes late rather than too early. It asks nothing of the chef.

## 7. Screens (Chef)

### 7.1 Project

- Header: project name and the five tabs (Rail, Stations, Agents, Know-how, Settings).
- The first question waiting for the chef, outlined: question, recommendation, choice buttons, `Answer in my words`. If there are others, a line unfolds them, as today.
- State line (15px), for example `3 cooks at work. Main is green.`, with the last merge and how old the reading is beside it. See section 9 for what it may say.
- **Open epics**, all visible and counted, in this order (Chef). Each one always shows its count, and a count such as 14/16 still says what holds the rest:
  1. **Moving**: the first lines, with the count, a 4px neutral bar and the number of cooks at work.
  2. **Waiting for a human**: a cream line that says what to do, for example `Try it on Windows with WSL · #4747`.
  3. **Parked, or held with nothing for the chef to do**: a small line at the end, with the reason.
  - An epic is moving if one of its children is cooking, at the pass or ready with nothing holding it, or if its own final PR is at the pass. If it is also waiting for a human, it stays among the moving ones with a cream mark (Call). An epic that waits for the chef's answer or merge is in the second group, unless work is still moving.
  - An epic that is not split yet is a small line that says so. It uses only what the board already reads (Call).
- The six columns at equal width, then the second panel (about 340px). At 1440px, all six columns fit without sideways scrolling. Below that, today's behavior stays.
- The keyboard works as today: 1–5 and Enter answer, Esc closes. After an answer, focus moves to the next card.

### 7.2 A ticket's sheet

A click on any card's title opens the sheet. This includes large cards; their action link still leads to the question.

- **Desktop**: a 480px panel on the right, over the second, with the project's line on top. The board does not move. Esc or the close button closes it and puts focus back on the card. It replaces the current sheet and the idea of a card that unfolds in its column.
- **Phone**: it takes the full screen, with a way back to the project.
- **Order**: number and column; full title; the human action or the key fact; useful details (time, tries, epic, priority, PR and lines, what it waits for); the latest refusal while it still applies; what the ticket asks; what was done, once there is a delivery; history; `Open on GitHub`, plus `Ask the second` on desktop. The current sheet's actions that still work stay.
- **History**: filed, taken, delivered, sent back (with the try), parked, answered, merged, released. Only dated facts found on GitHub appear. A missing fact is left out, never guessed.
- If the details cannot be read, the sheet shows what the board knows and says the rest could not be read, with a retry.
- "What it asks" is the ticket's acceptance criteria, or the start of its body if it has none. "What was done" is the PR description without its closing lines. They are GitHub text, shown as text: no HTML, no remote image.

### 7.3 Home

- `N cooks at work on M projects`. A project that could not be read is not counted, and a yellow line says so.
- `N tickets need a human`: the first with its answer buttons, the others as cream cards that name their project and show its color.
- All projects, **always in the left bar's order**. An active project has a 52px row; a quiet one, 38px. A row shows the name with its project color (see 6.1), one sentence, a cream count when a human must act, and tickets served in 24 hours (only when read).
- A project that is held, stuck, paused, or not read never looks quiet: it says so in yellow (`Not read since 14:02: its state may have changed`). "No station" or "offline" is never shown without proof.
- Adding a project, connecting GitHub when there is no project, and the update line keep their current behavior.

### 7.4 TODO card

- **Question**: context, choices (the recommended one first, with its reason), free text, `Ask the second`, `Open on GitHub`.
- **Merge**: why it waits, the PR and its lines, the protected files by path, `Merge`, `Read the change`, and a field to ask for a change.
- **Task** (`human`): the title and `See what to do on GitHub`. The kitchen already leaves these tickets alone. They join every human count.
- **Sending**: `Sending "<answer>"…`. **Sent**: a small two-line record.
- **Not sent**: `Nothing was sent. Your answer is still here.`, with `Try again` and `Change my answer`. This shows only when the app knows that nothing was written. Otherwise (a timeout, or a comment posted without its label change), it reads GitHub before saying anything, then finishes only the missing step. **A retry never posts the answer twice.**

### 7.5 Settings

Two parts: **In this app**, applied at once (bar label, tile color, space color, menu bar or notification area), and **In the repository**, shared by the project (the project sheet, with its `Save`). `Remove from the app…` is last and keeps its confirmation. Color warnings follow 6.1. The design setting in section 8 is in the repository and changes through a PR, like `release`; the app has no control for it.

### 7.6 Phone

- Home comes first: the cooks' state, what needs a human, then the projects. A question opens full screen, then confirms the answer.
- In a project, all six columns and their counts are always visible, in a 3×2 grid. A tap shows that column's cards. The board does not scroll sideways.
- Sheets and design reviews take the full screen.
- **This replaces "on a phone, the chef only answers cards" for the Android app.** The narrow desktop window uses the same layout. Today's sign-in, notifications and 15-minute background reading stay. Projects still cannot be added from the phone.

## 8. Design review

### 8.1 The setting (Chef)

`.brigade/kitchen.json` has a new key, `"design": "auto" | "chef"`:

- **`auto`, the default**: the pass decides alone. Nothing in the rest of this section applies, and the kitchen works as today. The existing text question (`PARK:`) stays for a design choice that no agent can make. The setting only concerns finished screens and sketches (Call: changing when every project asks a question is outside this work).
- **`chef`**: the chef approves each visible change before its merge. A design question with nothing to draw still uses `PARK:`. The kitchen tells the cook, pass and manager which value applies, so the new rules reach only `chef` projects.

Brigade uses `chef`. The second changes no other project's setting.

A `chef` project also gives its screen paths: `"screens": ["app/src/vue/"]`, prefixes like those of `risk`. If `design` is `chef` and `screens` is missing or empty, every delivery needs the file described in 8.3 (Call: a missing list must not let a screen through). An unknown value of `design` counts as `chef`, and the kitchen logs it. A missing key, or a file confirmed missing from the base branch, is `auto`. If Git cannot read the file, or its JSON is invalid, the kitchen merges nothing in that project until this is fixed, and logs it. Today both cases silently give the default settings (`main.ts:41`).

For Brigade, `screens` starts as `app/src/vue/`, `app/src/colors.ts` and `app/android/web/`. The builder adds any other file that draws what people see.

### 8.2 When the chef sees a delivery (Chef)

- **After the CI and the pass.** The chef sees only deliveries that are ready to go.
- **An epic is reviewed once**, on its final PR to the base branch. Its children's merges on `epic/<n>` are not reviewed. A lone ticket that changes a screen has its own review, even at `prio:0`.
- **One action**: when the PR also touches a risk zone, or the release is the chef's, the review shows every reason and the protected files. One approval covers them all.
- The chef approves or sends back all the screens together.

### 8.3 Captures

A PR to the base branch that touches `screens` carries `docs/captures/<ticket>/review.json` and its PNG files (Call: the folder already used today). For an epic, `<ticket>` is the epic's number. **An epic's ordinary children need no captures**; only its captures ticket writes that folder.

```json
{
  "source": "<full SHA of the commit the after images show>",
  "screens": [
    { "name": "Card form, with an error", "note": "Each error is now under its field.", "before": "card-form-before.png", "after": "card-form-after.png" },
    { "name": "Saved cards", "note": "New screen.", "before": null, "after": "saved-cards-after.png" }
  ]
}
```

- `before` is `null` for a new screen and `after` is `null` for a removed one; never both. "Before" shows the base the PR will merge into. Both images of a pair come from the same browser and use the same size.
- **No visible change**: `{ "source": "<SHA>", "screens": [], "reason": "<why nothing changes on screen>" }`. The pass checks the reason against the diff. If it agrees, the chef is not asked; if not, it refuses.
- **Limits** (Call): PNG only (no SVG), 1 to 12 screens, 1 MB per image. File names are plain names in that folder, with no path or link. Names and notes are shown as text.
- **The kitchen checks** what it can before asking the pass: the file is valid, the images exist, and the captures are current. They are current when nothing in `screens` differs between `source` and the PR head, except what a clean update from the base brought. If a cook resolved a conflict in `screens`, new captures are needed.
- **Missing, invalid or out-of-date captures** send the ticket back to a cook with the exact reason. This counts as a try, so the existing three-try limit stops any loop. They never reach the chef.
- **The pass looks at the images** with its file-reading tool: each matches its name and note, shows what the ticket asked, follows the project's design rules, and the listed screens cover the visible diff. Its launch does not forbid that tool, but **reading a PNG in the pass's real sandbox has not been tried**: see step 2 in section 10. The chef never becomes the first check.
- **How a project takes its captures** is the project's business: its `CLAUDE.md` gives the command. Brigade uses `scripts/capture-ecran/` (on a Mac, `BRIGADE_CAPTURE_CHROME` names the browser). If a cook has no way to take captures, its ticket follows the normal retry limit; the project must fix its tools.
- **For an epic**, the manager ends the split with a ticket that takes the captures and depends on all its siblings. Its body has a line `Captures of epic #N`. **The kitchen checks that ticket's captures when it is delivered, before its pass**, so bad captures go back to the same cook and count toward that ticket's three tries. If captures are missing or out of date on the final PR, the kitchen opens one captures ticket, and no second one while the first is open.
- **An epic's final PR also has a three-try limit** (Call: today it has none, because each refusal opens a new child). Each pass refusal, red CI, or missing or old captures on that PR counts in the epic's own `try:N` label. At the third, the epic gets `parked` for the supervisor, as a ticket does, and no new child opens. Conflicts and the chef's requests do not count.
- **Cost**: the PNG files stay in git history. Deleting a folder later does not shrink it. That is why there is a size limit, no committed gallery, and captures only for `chef` projects.

### 8.4 Asking, approving, sending back

**The request.** After the pass approves, the kitchen puts `parked:chef` and `approved`, as for a risk zone, and posts one comment. It starts with `Parked for the chef: the pass approved PR #N, but `, lists every reason, and has this marker on its own line:

`<!-- brigade:design-review pr=N head=<sha> images=<hash> change=<hash> -->`

A design request does **not** use the risk-zone opening `The pass approves PR #N, but `. An old app turns that opening into a direct merge; with this one, it shows only a text answer.

- `images` is a SHA-256 over the ordered list of screen names, notes, before/after roles and git blob IDs. It leaves out `source`: retaking identical images keeps the approval.
- `change` covers what the chef approves besides the images. It is a fingerprint of the PR's own change (its diff from its merge base, as `git patch-id --verbatim` computes it). It covers the protected files, or the whole PR when the release is the chef's; it is `none` when neither reason applies. So a clean update from the base normally keeps the approval. If that update changes the PR's own diff, the chef is asked again: the safe side.

**The answer** is a comment by a trusted author, posted by the app, with the chef's text below it:

`<!-- brigade:design-answer pr=N images=<hash> change=<hash> decision=approve|send-back -->`

- The app removes `parked:chef` after the comment is posted. **The app no longer merges a PR that waits for the chef, with or without screens, on desktop or phone.** It records the decision and the kitchen merges: there is one merge path. If the kitchen is stopped, the merge waits, and the app says the answer was sent, not that the PR was merged.
- **Approve**: the kitchen checks again just before the merge. The answer must name the PR and the current `images` and `change` hashes, the captures must be current, the CI must be green, and the branch must have no conflict. The merge names the head that was checked, so GitHub refuses it if the branch has moved. If the CI is still running, the approval waits.
- **If either hash changes**, the pass looks again, then the chef is asked again with the new version. The kitchen never merges on the old approval.
- **Send back** needs a comment. It cancels any earlier approval of that PR, and a cook gets the chef's exact words. It does not count as a try: the chef changing their mind is not a failure. **For an epic, the kitchen opens one child with those words.** Today the epic would only go back to the pass, and no cook would get the request.
- The latest decision wins. An answer about an older version has no effect: the app says the delivery changed and shows the new one. Any pass refusal, including the third one, also cancels earlier approvals. For an epic, the refusal is also written on the epic.
- On GitHub itself, the chef can see the request and its PR, but approval is given in the app. A hand-written `merge` does not approve a design review, because it does not say which images were seen.

**Approval must come from the chef: first delivery, whatever happens to the rest.** It also covers today's risk zones and chef releases. The code has four faults today:

1. `chefSaidMerge` accepts any trusted comment that starts with "merge", so a request such as "Merge the two buttons" approves the PR.
2. The manager's and supervisor's `comment` gesture posts their text as is, from a trusted account. If it starts with "merge", it can count as the chef's answer. No real case is known; the history was not searched.
3. A third refusal does not cancel an approval: the code looks for `Parked for the chef: refused`, but the kitchen writes `Parked for the supervisor: refused`.
4. On an epic, a refusal, a red CI or a conflict opens a child without writing anything on the epic. An old approval therefore also covers the code that child adds.

The fix:

- **Who answers.** For a risk zone or a chef release without screens, an approval is an answer with `gesture=merge`, or a comment whose whole text is `merge`, once the known `brigade:reponse` marker is removed (`/brigade:todo` writes `gesture=resume`, and this still works). It answers the latest request before it. A request to change something never approves.
- **What it covers.** The request carries the `change` fingerprint above, in `<!-- brigade:merge-request pr=N change=<hash> -->`, and the kitchen compares it again just before the merge. If it differs, the pass looks again and the chef is asked again. A request from before the fix has no fingerprint, so the chef is asked once more. This is one rule for faults 3 and 4; every refusal is also recorded, on the epic too, and cancels earlier approvals.
- **What agents can write.** Every comment from an agent's gesture starts with a fixed `The kitchen's <role>: ` prefix, and any Brigade marker in it is made inert. The same goes for agent text inside the kitchen's own comments and for issues an agent opens. A marker counts only at the very start of an answer, or on its own line in the kitchen's request.
- **What agents can do.** Agents cannot set or remove `approved`, cannot unpark a ticket that has both `approved` and `parked:chef`, and cannot close it. The supervisor's prompt asks it to repair these labels today: it is updated in the same delivery, and the kitchen itself repairs labels that were only partly applied.
- Tests play each fault and each forged approval, and prove that nothing merges.

This trusts the project's write collaborators, as today: the kitchen and the chef can share one GitHub account, so the author's name alone cannot tell them apart. Agents have no GitHub token, so their text reaches GitHub only through the gestures above.

### 8.5 The review screen (Chef)

- **Desktop, full screen**: the project's line and name, the title, `What was asked`, and the PR. On the left, the screens, with `Changed`, `New screen` or `Removed` (Call: the third was not drawn) and what changed on the selected one. In the middle, `Side by side`, `Before` or `After`. Screens open on `Side by side`. A pair shares its zoom and position; a single image can also be zoomed. Arrow keys change screen.
- **Footer**: a field with `Send back`, off while it is empty, and `Approve and merge`. It says `This approves the 3 screens. If one changes before the merge, you will see it again.` Protected files and the other reasons are listed just above it.
- **Phone**: one image at a time, with `Before` and `After`, previous and next, and pinch zoom. `Ask for a change` opens a full-screen field.
- **Afterwards**: `3 screens approved`, then `The kitchen merges <title> once its tests are green.` Or `Sent back to the kitchen`.
- **If an image cannot be read**, its place says so and offers a retry. `Approve and merge` stays off until every image has loaded; `Send back` still works. Closing decides nothing.
- **Reading images**: through the GitHub API, with the app's existing access (so private repositories work), only from the project's own repository, at the request's `head`, in that review's folder. The app checks the limits in 8.3, computes the `images` hash itself, and refuses to approve if it differs. Images are never loaded from a URL found in text.

### 8.6 Choosing a direction before the code

Only in `chef` projects, and **only for a new screen or a real change of direction that nothing approved already covers** (Chef). Otherwise, the cook follows the design rules.

- The cook commits 2 or 3 sketches and `sketches.json` (the question, then for each sketch its letter, name, image, reason, and whether it is recommended; exactly one is) in `docs/captures/<ticket>/sketches/`. It changes nothing else and ends with a line `SKETCHES: <question>`. The limits in 8.3 apply. Sketches are drawn with the project's capture tool.
- The kitchen checks the files, pushes the branch **without opening a PR**, puts `parked:chef` on the ticket and posts a request, with `<!-- brigade:design-sketches head=<sha> images=<hash> -->`. If the files are invalid, or anything else changed, the ticket goes back to a cook and this counts as a try. The pass does not review sketches: there is no code to judge.
- **The app** shows them side by side with a comment field. On the phone, they show one at a time, like the review (Call: this phone screen was not drawn). The chef picks one, with or without a comment, or asks for others, which needs a comment. The answer carries `<!-- brigade:design-answer images=<hash> decision=choose choice=A -->` or `decision=others`. `parked:chef` is then removed, and the next cook reads the answer in the ticket.
- Once a sketch is chosen, the cook builds it and removes the `sketches/` folder. The finished screens go through the normal review, and **the kitchen refuses a delivery that still has sketches**.
- **For an epic**, the manager makes the choice its first ticket when one is needed, and the tickets that depend on it wait for it. Cooks cannot read another ticket, so **the choice is always committed**: that ticket delivers `docs/captures/<epic>/direction.md` (the choice, the chef's exact words and what it means for the screens) and the chosen image as `direction.png`. It removes the `sketches/` folder and merges on `epic/<n>` like any child. The manager names these two files in each ticket that depends on the choice. They stay beside the epic's `review.json`, and the final review does not count them as captures.
- Asking for other sketches does not count as a try.

## 9. Readings and quota

| Reading | When | Rule |
|---|---|---|
| Board, priority, `human` | As today | Already in what the app reads: no extra call. |
| Time of the last reading, per project | Kept with each reading, including a failed one | No extra call. A failed reading keeps the last state, dimmed, with its time. With no earlier reading, the app says the project could not be read. |
| `Main is green` | Only for the open project, with the board and at most once a minute | The app does not read it today. Read the base branch's head and its checks and statuses, with ETags. Show `Main is green` only when every check and status on that commit is finished and good. Otherwise show `Main is being checked` or `Main is red`; with no check, or a failed reading, show nothing. |
| A sheet's details | When it opens | Issue, comments, timeline and PR; kept until the ticket changes; not polled. |
| Review images | When the review opens | Kept by blob ID; not polled. |

During a GitHub quota pause, none of these readings starts, and the app gives the resume time, as today. "Longer than usual" uses data already read.

## 10. Delivery

Two epics, with steps before and between them (Call). The second epic then goes through the review that the first one builds, so the chef judges the new look in the new tool. Tests epic #4838 is closed, so it no longer blocks this work.

The order is strict. The second files each step only when the one before it is finished: an epic with `Depends on` is still split and its children put on the rail, so a dependency would not hold it back (`decide.ts:128`).

1. **One lone `prio:0` security ticket**: the fix in 8.4, "Approval must come from the chef", including the app no longer merging by itself. It touches what decides a merge, so the chef merges it, even if none of its files is in a declared risk zone (Call).
2. **Proof that the pass can read a PNG**, led by the second before epic 1 is filed, with the kitchen's real pass on the kind of station that cooks Brigade. A throwaway trial delivery contains an image with a random word that is written nowhere else, and its criteria say the image must not contain a word. The pass must refuse it and quote the word. The trial is then closed without a merge, and the result is written in epic 1. If it fails, epic 1 is not filed and this document is revised. The Linux and Mac sandboxes differ: before a project cooked on the other kind uses `chef`, the same proof is made there.
3. **Epic 1: the reference and the review.**
   - Tokens, color checks, the undefined-variable check, `docs/design.md`, the gallery; remove the old mockup and move its tests.
   - Kitchen: the setting, captures, the request, approve, send back (lone tickets and epics), and sketches. Update the cook, pass, manager and supervisor prompts, and `docs/runtime/`.
   - App: review and sketch screens, desktop and phone, built with the new tokens and components.
   - Brigade's setting **does not change here**: `design` stays missing. An epic reaches `main` in one merge, so even its last ticket would turn the setting on before anything is installed. The chef merges epic 1 only if it touches a risk zone. Its PR includes captures of the new screens.
4. **Installation.** The second checks that every station that cooks Brigade runs epic 1's code. The chef confirms that their desktop app and phone are up to date: the phone app cannot update itself.
5. **One lone ticket turns on the setting**: Brigade's `design` becomes `chef` and `screens` is filled. `.brigade/kitchen.json` is a risk zone, so the chef merges it. The second then checks that the stations read it.
6. **Epic 2** is filed only after that.

**Epic 2: the screens, in three epics** (Chef, 2026-12-04). Epic 2 is three epics, one after the other, so that no epic branch lives for weeks on `app/src/vue/vue.js`:
   1. Cards, board, project header, sheet (epic #5275).
   2. Home (7.3), the TODO card (7.4), Settings (7.5).
   3. Phone (7.6), then Stations, Agents, Know-how and the other existing screens (adding a project, connection, confirmations, errors). The old tokens and components are removed last.

The second files the next one only when this one is merged. Each ends with its own captures. If there are more than 12 changed screens, the captures ticket chooses the ones that cover every changed area, and `note` says what each stands for.

Between two of these epics, `main` may show the new look on some screens and the old one on others.

**Docs**: each delivery updates `docs/app.md`, `docs/runtime/` and `docs/glossary.md` when it changes what they describe. `README.md` explains the `design` setting.

## 11. Done when

- `docs/maquettes/app/` is gone and nothing refers to it. `docs/design.md` and the gallery replace it, and the checks in sections 5 and 6 fail when the code is broken on purpose.
- The screens in sections 7 and 8.5 match this document at 1440px and 390px, and are in the gallery.
- On a board with all six columns, every ticket has a card, the counts are right, and the cards that need a human come first. The same cards are checked with six project colors, including peach, mint and cobalt.
- In a test kitchen with `design: chef`:
  - no captures, or old ones: nothing reaches the chef, and a cook gets the reason;
  - approval, then a clean update from the base: it merges without asking again;
  - approval, then a changed image, a new protected file, or a change inside a protected file already listed: the chef is asked again;
  - approval, then a third refusal, or a child that changes the epic: the old approval is not used;
  - captures that stay wrong, on an epic's captures ticket or its final PR: three tries, then it is parked for the supervisor, with no endless series of children;
  - "Merge the two buttons" sent as a requested change: nothing merges, and a cook gets those words; for an epic, exactly one child gets them;
  - a forged approval from an agent: nothing merges;
  - no visible change, confirmed by the pass: no question to the chef;
  - a direction chosen from sketches: the next cook gets it, the epic's other cooks find it on the epic's branch, and the final delivery has no `sketches/` folder.
- With `design` missing or `auto`, the kitchen behaves as before, apart from the security fix, the epic's try limit, and no merge while `kitchen.json` cannot be read. The app records every merge answer, and the kitchen merges.
- A failed or unclear send never loses or repeats an answer. A failed reading never shows as a current state.
- The limits in section 3 still hold.

## 12. Left to the builder

File and function names, how the view is split into components, how the epics are cut into tickets beyond the order in section 10, how the gallery is laid out, the exact wording of errors that this document does not quote, and how images are cached. Choose what adds the least code and keeps the rules above. If a limit in section 3 cannot be met, stop and ask the second; do not raise it.
