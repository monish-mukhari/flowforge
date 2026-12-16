import { field } from "../../shared/fields";
import { action, title, description } from "../../shared/token-definition";
const task = field("taskId", "Task ID");
export const TODOIST_ACTIONS = [
  action(
    "create_task",
    "Create task",
    "Adds a Todoist task. Leave Project ID blank for Inbox.",
    [
      title,
      description,
      field("projectId", "Project ID", { required: false }),
      field("due", "Due date", {
        required: false,
        placeholder: "tomorrow at 10am",
      }),
    ],
  ),
  action("get_task", "Get task", "Reads a Todoist task by ID.", [task], true),
  action(
    "close",
    "Complete task",
    "Completes a Todoist task or advances its recurrence.",
    [task],
  ),
  action("reopen", "Reopen task", "Reopens a completed Todoist task.", [task]),
  action(
    "projects",
    "List projects",
    "Read up to 30 projects and their IDs.",
    [],
    true,
  ),
];
