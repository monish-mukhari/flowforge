import { tokenDefinition, personalToken } from "../../shared/token-definition";
import { NOTION_ACTIONS } from "./actions";

export const notionDefinition = {
  ...tokenDefinition({
    key: "notion",
    oauthProvider: "notion",
    name: "Notion",
    description:
      "Create, read and update pages authorized through your Notion account.",
    actions: NOTION_ACTIONS,
    credential: {
      label: "Notion integration token",
      help: "Create an internal integration in Notion, grant Read/Insert/Update content as needed, and share the parent pages or data sources with it.",
      valid: personalToken,
    },
    validateField(item, value) {
      if (
        ["pageId", "parentId"].includes(item.key) &&
        !/^(?:[a-f0-9]{32}|[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12})$/i.test(
          value,
        )
      )
        return ["Enter a Notion page or data source ID, not a URL."];
      if (item.key === "properties") {
        try {
          const parsed = JSON.parse(value);
          if (
            !parsed ||
            typeof parsed !== "object" ||
            Array.isArray(parsed) ||
            !Object.keys(parsed).length
          )
            throw new Error();
        } catch {
          return ["Properties must be a non-empty JSON object."];
        }
      }
      return [];
    },
  }),
  icon: { src: "/connectors/notion.png", monochrome: false },
  accountFields: ["pageId", "parentId", "properties"],
};
