// @ts-check

export const source = {
  /**
   * @param {string} project
   * @returns {Promise<unknown>}
   */
  lire: async (project) => {
    if (window.brigade.tokensOfProject === undefined) throw new Error("the app does not read the tokens here");
    return window.brigade.tokensOfProject(project);
  },
};
