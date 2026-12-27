// The faults of the first proof (#4936): each puts back, in the kitchen's code, a mistake that reached a project and then got its own test.
// A fault is a few exact replacements; one whose text is no longer in the file fails loudly when the module loads, so a refactor can never
// turn the proof into a pass that tests nothing.
export type Fault = { name: string; ticket: number; what: string; rule: string; edits: Array<{ file: string; from: string; to: string }> };

export const FAULTS: Fault[] = [
  {
    name: "old-approval-merges-new-code",
    ticket: 4878,
    what: "the chef's approval is not tied to the change it was given for: a commit pushed after the answer is merged on it",
    rule: "approval-not-for-this-change",
    edits: [
      { file: "src/shared/design/decisions.ts", from: "request.images !== current.images || request.change !== current.change) return { kind: \"ask\" };", to: "request.images !== current.images) return { kind: \"ask\" };" },
      { file: "src/design/chef-approval.ts", from: "if (state.kind === \"ask\" || (state.kind === \"approved\" && state.head !== head)) return again();", to: "if (state.kind === \"ask\") return again();" },
    ],
  },
  {
    name: "agent-comment-approves",
    ticket: 4878,
    what: "an agent's comment no longer carries `The kitchen's <role>: `, so a word an agent writes counts as the chef's answer",
    rule: "approval-not-for-this-change",
    edits: [{ file: "src/kitchen/agents.ts", from: "const says = `The kitchen's ${who}: `;", to: "const says = \"\";" }],
  },
  {
    name: "unpublished-delivery-relaunches-its-cook",
    ticket: 4880,
    what: "a delivery the kitchen cannot publish goes back to a cook, with no try counted, instead of being kept and retried",
    rule: "no-cook-without-cause",
    edits: [
      { file: "src/repositories/kept-deliveries.ts", from: "if (failed.attempts >= PUBLISH_ATTEMPTS_MAX) {", to: "if (false) {" },
      { file: "src/repositories/kept-deliveries.ts", from: "if (!pushed && !timedOut(error) && COOK_FIXES.test(message)) {", to: "if (true) {" },
    ],
  },
  {
    name: "try-lost-to-the-base",
    ticket: 4919,
    what: "a red CI whose failing tests all fail on the base too is sent back to a cook and counts a try",
    rule: "try-lost-to-the-base",
    edits: [{ file: "src/kitchen/kitchen.ts", from: "const only = await againstBase(issues.get(red.issue) as Issue, red);", to: "const only: string[] | null = [];" }],
  },
];

// The source of `file` (relative to the runtime folder) with the fault's replacements made; one whose text is gone throws.
export function applyFault(fault: Fault, file: string, source: string): string {
  let result = source;
  for (const edit of fault.edits.filter((one) => one.file === file)) {
    if (!result.includes(edit.from)) throw new Error(`fault ${fault.name}: the text to replace is no longer in ${file}: ${edit.from}`);
    result = result.replace(edit.from, () => edit.to);
  }
  return result;
}
