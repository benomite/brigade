// The sample app's one component. Its semver is this workspace's own (7, in packages/ui/node_modules), never the app's (5, hoisted): semver 5 has no functions/.
import valid from "semver/functions/valid.js";

export const label = (version) => `Brigade ${valid(version)}`;
