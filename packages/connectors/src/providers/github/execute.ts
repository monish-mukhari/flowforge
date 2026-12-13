import { tokenRuntime } from "../../shared/token-runtime";
import { githubDefinition } from "./definition";

export const runtime = tokenRuntime(
  githubDefinition,
  async ({ token, op, fields: input, request }) => {
    const check = op === "test";
    const headers = {
      Authorization: "Bearer " + token,
      "User-Agent": "FlowForge",
    };
    let body: unknown;

    const base = "https://api.github.com";
    const issues = base + "/repos/" + input.repository + "/issues";
    const url = check
      ? base + "/user"
      : op === "create_issue"
        ? issues
        : issues + "/" + input.number + (op === "comment" ? "/comments" : "");
    if (op === "create_issue")
      body = { title: input.title, body: input.description };
    if (op === "comment") body = { body: input.text };
    const data = await request({ url, body, headers });
    if (!data.id) throw new Error();
    if (check) return { connected: true };
    return {
      id: String(data.id),
      number: data.number ?? Number(input.number),
      title: data.title ?? "",
      url: data.html_url,
      state: data.state ?? "",
      body: String(data.body ?? "").slice(0, 32000),
    };
  },
);
