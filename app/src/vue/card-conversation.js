// @ts-check
// The conversation of each card with its second (main process, card-conversations.ts), kept by `project#ticket`, with the chef's
// unsent text and the reason a send was refused. What the view owns comes in `env`.

/** @typedef {import("../bar.ts").Shown["projets"][number]} Project */

/** @param {{ brigade: Record<string, any>, isOpen: (project: Project, ticket: number) => boolean, isOpenByName: (project: string, ticket: number) => boolean, render: () => void }} env */
export function conversationsOfCards(env) {
  /** @type {Map<string, import("../card-conversations.ts").Conversation>} */
  const conversations = new Map();
  /** @type {Map<string, string>} */
  const drafts = new Map();
  /** @type {Map<string, string>} */
  const refusals = new Map();
  /** @param {unknown} error */
  const said = (error) => (error instanceof Error ? error.message : String(error));

  env.brigade.surConversationDeCarte((/** @type {string} */ projectName, /** @type {number} */ ticket, /** @type {import("../card-conversations.ts").Conversation} */ conversation) => {
    conversations.set(`${projectName}#${ticket}`, conversation);
    if (env.isOpenByName(projectName, ticket)) env.render();
  });

  return {
    conversations,
    drafts,
    refusals,
    /** @param {Project} project @param {number} ticket */
    async read(project, ticket) {
      try {
        const read = await env.brigade.lireConversationDeCarte(project.nom, ticket);
        if (read !== undefined) conversations.set(`${project.nom}#${ticket}`, read);
      } catch (error) {
        refusals.set(`${project.nom}#${ticket}`, said(error));
      }
      if (env.isOpen(project, ticket)) env.render();
    },
    /** @param {Project} project @param {number} ticket @param {string} message */
    async send(project, ticket, message) {
      const key = `${project.nom}#${ticket}`;
      refusals.delete(key);
      try {
        const sent = await env.brigade.envoyerALaCarte(project.nom, ticket, message);
        if (sent !== undefined && "refus" in sent) refusals.set(key, sent.refus);
      } catch (error) {
        refusals.set(key, said(error));
      }
      if (env.isOpen(project, ticket)) env.render();
    },
  };
}
