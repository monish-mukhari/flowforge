import { tokenRuntime } from "../../shared/token-runtime";
import { notionDefinition } from "./definition";

export const runtime = tokenRuntime(
  notionDefinition,
  async ({ token, op, fields, request }) => {
    if (["read_blocks", "append_text", "search", "query_source"].includes(op)) {
      const blocks = op === "read_blocks" || op === "append_text";
      const append = op === "append_text";
      const paging = {
        page_size: Number(fields.size || 10),
        ...(fields.cursor ? { start_cursor: fields.cursor } : {}),
      };
      const url = new URL(
        "https://api.notion.com/v1/" +
          (blocks
            ? "blocks/" + encodeURIComponent(fields.pageId!) + "/children"
            : op === "search"
              ? "search"
              : "data_sources/" +
                encodeURIComponent(fields.parentId!) +
                "/query"),
      );
      if (op === "read_blocks")
        for (const [key, value] of Object.entries(paging))
          url.searchParams.set(key, String(value));
      const data = await request({
        url: url.href,
        method: append ? "PATCH" : blocks ? "GET" : "POST",
        headers: {
          Authorization: "Bearer " + token,
          "Notion-Version": "2025-09-03",
        },
        body: append
          ? {
              children: [
                {
                  object: "block",
                  type: "paragraph",
                  paragraph: {
                    rich_text: [
                      { type: "text", text: { content: fields.text } },
                    ],
                  },
                },
              ],
            }
          : blocks
            ? undefined
            : {
                ...paging,
                ...(op === "search" ? { query: fields.query } : {}),
              },
      });
      if (data.object !== "list" || !Array.isArray(data.results))
        throw new Error("Invalid Notion list.");
      const result = {
        items: data.results,
        count: data.results.length,
        hasMore: Boolean(data.has_more),
        nextCursor: data.next_cursor ?? null,
        ...(blocks
          ? {
              text: data.results
                .map(
                  (block: Record<string, any>) =>
                    block[block.type]?.rich_text
                      ?.map((part: { plain_text: string }) => part.plain_text)
                      .join("") ?? "",
                )
                .join("\n"),
            }
          : {}),
      };
      if (JSON.stringify(result).length > 64000)
        throw new Error("Reduce the Notion page size.");
      return result;
    }
    if (op === "get_block") {
      const block = await request({
        url:
          "https://api.notion.com/v1/blocks/" +
          encodeURIComponent(fields.pageId!),
        headers: {
          Authorization: "Bearer " + token,
          "Notion-Version": "2025-09-03",
        },
      });
      const result = {
        id: block.id,
        type: block.type,
        hasChildren: block.has_children,
        text: (block[block.type]?.rich_text ?? [])
          .map((item: { plain_text: string }) => item.plain_text)
          .join(""),
      };
      if (JSON.stringify(result).length > 64000) throw new Error();
      return result;
    }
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
