import { tokenDefinition, personalToken } from "../../shared/token-definition";
import { TODOIST_ACTIONS } from "./actions";

export const todoistDefinition = tokenDefinition({
  key: "todoist",
  oauthProvider: "todoist",
  name: "Todoist",
  description: "Create, look up, complete or reopen tasks.",
  actions: TODOIST_ACTIONS,
  credential: {
    label: "Todoist API token",
    help: "Copy your personal API token from Todoist integration settings.",
    valid: personalToken,
  },
  validateField(item, value) {
    if (["taskId", "projectId"].includes(item.key) && !/^[\w-]+$/.test(value))
      return ["Enter a valid " + item.label + "."];
    return [];
  },
});
