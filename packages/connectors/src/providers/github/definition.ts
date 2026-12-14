import { tokenDefinition, personalToken } from "../../shared/token-definition";
import { GITHUB_ACTIONS } from "./actions";

export const githubDefinition = tokenDefinition({
  key: "github",
  oauthProvider: "github",
  name: "GitHub",
  description: "Create, look up and comment on repository issues.",
  actions: GITHUB_ACTIONS,
  credential: {
    label: "GitHub personal access token",
    help: "Grant access to the repository and Issues read or write permissions for the actions you need.",
    valid: personalToken,
  },
  validateField(item, value) {
    if (
      item.key === "repository" &&
      !/^[a-zA-Z0-9-]+\/(?!\.{1,2}$)[\w.-]+$/.test(value)
    )
      return ["Enter a repository as owner/repository."];
    if (item.key === "number" && !/^[1-9]\d*$/.test(value))
      return ["Enter a positive issue number."];
    return [];
  },
});
