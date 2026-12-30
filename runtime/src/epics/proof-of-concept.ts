import { productDocPath, type Git } from "../shared/index.ts";

const BOX = /^##[ \t]+Direction[ \t]*$(?:(?!^##[ \t])[\s\S])*?^###[ \t]+Proof of concept[ \t]*$(?:(?!^###?[ \t])[\s\S])*?^[ \t]*[-*][ \t]*\[([ xX])\][ \t]*runs end to end/im;
const SENTENCE = /^[ \t]*End to end:[ \t]*(\S.*?)[ \t]*$/im;

export const proofChecked = (doc: string) => BOX.exec(doc)?.[1]?.toLowerCase() === "x";

export async function proofOfConceptRead(git: Git, clone: string, base: string): Promise<string[]> {
  const show = (path: string) => git(clone, ["show", `origin/${base}:${path}`]).catch(() => "");
  const path = productDocPath(await show("CLAUDE.md"));
  const doc = path ? await show(path) : "";
  const box = BOX.exec(doc)?.[1];
  const told = box === " " ? `Pas coché : ${SENTENCE.exec(doc)?.[1]}` : "Coché";
  return box === undefined ? [] : ["# Le proof of concept du projet", told];
}
