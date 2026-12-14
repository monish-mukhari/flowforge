import { tokenDefinition, personalToken } from "../../shared/token-definition";
import { LINEAR_ACTIONS } from "./actions";

export const linearDefinition = tokenDefinition({
  key: "linear",
  oauthProvider: "linear",
  name: "Linear",
  description: "Find teams, look up issues and create issues.",
  actions: LINEAR_ACTIONS,
  credential: {
    label: "Linear personal API key",
    help: "Use a personal API key from your Linear settings.",
    valid: personalToken,
  },
  validateField(item, value) {
    if (["teamId", "issueId"].includes(item.key) && !/^[\w-]+$/.test(value))
      return ["Enter a valid " + item.label + "."];
    return [];
  },
});
