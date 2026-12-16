import { field } from "../../shared/fields";
import {
  action,
  message,
  title,
  description,
} from "../../shared/token-definition";
const repo = field("repository", "Repository", {
  placeholder: "owner/repository",
});
const issue = field("number", "Issue number");
export const GITHUB_ACTIONS = [
  action(
    "create_issue",
    "Create issue",
    "Creates an issue in the selected GitHub repository.",
    [repo, title, description],
  ),
  action(
    "get_issue",
    "Get issue",
    "Reads a GitHub issue by number.",
    [repo, issue],
    true,
  ),
  action("comment", "Add issue comment", "Posts a comment on a GitHub issue.", [
    repo,
    issue,
    message,
  ]),
  action(
    "repositories",
    "List repositories",
    "Read the first 30 accessible repositories.",
    [],
    true,
  ),
];
