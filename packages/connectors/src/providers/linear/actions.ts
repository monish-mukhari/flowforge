import { field } from "../../shared/fields";
import { action, title, description } from "../../shared/token-definition";
export const LINEAR_ACTIONS = [
  action(
    "teams",
    "List teams",
    "Reads up to 100 Linear teams and their IDs.",
    [],
    true,
  ),
  action(
    "create_issue",
    "Create issue",
    "Creates a Linear issue in the specified team.",
    [
      field("teamId", "Team ID", {
        help: "Use List teams to find the team UUID.",
      }),
      title,
      description,
    ],
  ),
  action(
    "get_issue",
    "Get issue",
    "Reads a Linear issue by ID or identifier.",
    [field("issueId", "Issue ID", { placeholder: "ENG-123" })],
    true,
  ),
  action("issues", "List recent issues", "Read 20 recent issues.", [], true),
];
