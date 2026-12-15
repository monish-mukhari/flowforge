import { tokenRuntime } from "../../shared/token-runtime";
import { notionDefinition } from "./definition";

export const runtime = tokenRuntime(
  notionDefinition,
  async ({ token, op, fields, request }) => {
    const check = op === "test";
    const data = await request({
      url:
        "https://api.notion.com/v1/" +
        (check
          ? "users/me"
          : op === "create_page"
            ? "pages"
            : "pages/" + encodeURIComponent(fields.pageId!)),
      method:
        check || op === "get_page"
          ? "GET"
          : op === "update_page"
            ? "PATCH"
            : "POST",
      headers: {
        Authorization: "Bearer " + token,
        "Notion-Version": "2025-09-03",
      },
      body:
        check || op === "get_page"
          ? undefined
          : {
              ...(op === "create_page"
                ? { parent: { [fields.parentType!]: fields.parentId } }
                : {}),
              properties: JSON.parse(fields.properties!),
            },
    });
    if (
      typeof data.id !== "string" ||
      data.object !== (check ? "user" : "page")
    )
      throw new Error();
    if (check) return { connected: true };
    const result = {
      pageId: data.id,
      url: data.url ?? "",
      properties: data.properties ?? {},
      archived: Boolean(data.archived),
    };
    if (JSON.stringify(result).length > 64000) throw new Error();
    return result;
  },
);
