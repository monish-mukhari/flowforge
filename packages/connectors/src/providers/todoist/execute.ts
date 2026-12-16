import { tokenRuntime } from "../../shared/token-runtime";
import { todoistDefinition } from "./definition";

export const runtime = tokenRuntime(
  todoistDefinition,
  async ({ token, op, fields: input, request }) => {
    if (op === "projects") {
      const data = await request({
        url: "https://api.todoist.com/api/v1/projects?limit=30",
        headers: { Authorization: "Bearer " + token },
      });
      return {
        items: data.results.map((p: { id: string; name: string }) => ({
          id: p.id,
          name: p.name,
        })),
      };
    }
    const check = op === "test";
    const headers = { Authorization: "Bearer " + token };
    let body: unknown;

    const base = "https://api.todoist.com/api/v1/";
    const url =
      base +
      (check
        ? "projects?limit=1"
        : op === "create_task"
          ? "tasks"
          : "tasks/" + input.taskId + (op === "get_task" ? "" : "/" + op));
    if (op === "create_task")
      body = {
        content: input.title,
        description: input.description,
        project_id: input.projectId || undefined,
        due_string: input.due || undefined,
      };
    else if (!check && op !== "get_task") body = {};
    const emptyResponse = op === "close" || op === "reopen";
    const data = await request({ url, body, headers, emptyResponse });
    if (emptyResponse)
      return { taskId: input.taskId, completed: op === "close" };
    if (check) {
      if (!Array.isArray(data.results)) throw new Error();
      return { connected: true };
    }
    if (!data.id) throw new Error();
    return {
      taskId: String(data.id),
      title: data.content,
      description: data.description ?? "",
      projectId: data.project_id,
      due: data.due?.date ?? "",
      completed: data.checked ?? false,
    };
  },
);
