# The review card, as the kitchen reads it

Generated from `runtime/test/design/flow-model.ts`, which `runtime/test/design/flow.test.ts` plays on the real `reviewState` and `sketchesState`: every state against every event. After a change, redraw it with `node runtime/test/design/flow-model.ts > docs/design-review-flow.md`. There is one card for every review a human judges (the chef, or a login of the project): the review's `judge` says who is asked, its `proof` says what the card shows (the captures of a `capture` proof, or the change alone). The old kinds (a risk zone, an epic's release, a design review) are reviews read from the old keys of `.brigade/kitchen.json` and have no card of their own. The states are what the kitchen and the app read from a ticket's comments alone (`runtime/src/shared/design/decisions.ts`); an event that is not on an arrow changes nothing.

## Review of a delivery, judged by a human

```mermaid
stateDiagram-v2
  [*] --> ask
  ask --> wait: the kitchen asks the chef
  wait --> approved: the chef approves
  wait --> send_back: the chef sends back, with words
  wait --> drop: the chef drops it, with words
  wait --> ask: the pass refuses
  wait --> ask: the kitchen applies the send-back
  approved --> wait: the kitchen asks the chef
  approved --> send_back: the chef sends back, with words
  approved --> drop: the chef drops it, with words
  approved --> ask: the pass refuses
  approved --> ask: the kitchen applies the send-back
  send_back --> approved: the chef approves
  send_back --> drop: the chef drops it, with words
  send_back --> wait: the kitchen asks the chef
  send_back --> ask: the pass refuses
  send_back --> ask: the kitchen applies the send-back
  drop --> approved: the chef approves
  drop --> send_back: the chef sends back, with words
  drop --> wait: the kitchen asks the chef
  drop --> ask: the pass refuses
  drop --> ask: the kitchen applies the send-back
  note right of approved: the kitchen merges the pull request
  note right of send_back: a cook gets the chef's words, then delivers again
  note right of drop: the kitchen closes the ticket and its pull request, unmerged, each with the chef's words
  note right of ask: a cook delivers captures; the pass approves; the kitchen asks again
```

## Sketches before the code

```mermaid
stateDiagram-v2
  [*] --> none
  none --> asked: a cook delivers sketches
  asked --> chosen: the chef chooses B
  asked --> others: the chef asks for others, with words
  chosen --> asked: a cook delivers sketches
  chosen --> others: the chef asks for others, with words
  others --> asked: a cook delivers sketches
  others --> chosen: the chef chooses B
  note right of chosen: a cook builds that direction, deletes the sketches folder and delivers with captures: a review follows
  note right of others: a cook draws a new round
```

## Screens whose proof was made, or a risk zone that reopens no leg of the lethal trifecta, judged by the chef: merged, then left to look at

```mermaid
stateDiagram-v2
  [*] --> none
  none --> look: the pass approves screens whose proof was made, and the kitchen merges
  none --> look: the pass approves a risk zone and names no leg of the lethal trifecta, and the kitchen merges
  note right of look: the ticket carries the label look:chef; nothing waits for the chef, who may look when able. A risk zone whose pass names a leg of the lethal trifecta, doubts one or says nothing, a release the chef holds, a proof not made or a named judge ask first, as above
```
