import { action } from "../../shared/token-definition";
import { field } from "../../shared/fields";

const pageId = field("pageId", "Page ID");
const properties = field("properties", "Properties (JSON object)", {
  acceptsJson: true,
  type: "textarea",
  help: 'Use Notion property values, for example {"Name":{"title":[{"text":{"content":"Hello"}}]}}. Match the parent data source schema.',
});
export const NOTION_ACTIONS = [
  action(
    "create_page",
    "Create page",
    "Creates a page under a page or data source shared with the integration.",
    [
      field("parentType", "Parent type", {
        type: "select",
        options: [
          { value: "page_id", label: "Page" },
          { value: "data_source_id", label: "Data source" },
        ],
      }),
      field("parentId", "Parent ID"),
      properties,
    ],
  ),
  action(
    "get_page",
    "Get page",
    "Reads page properties. Does not retrieve page body blocks.",
    [pageId],
    true,
  ),
  action(
    "update_page",
    "Update page properties",
    "Updates properties on a page shared with the integration.",
    [pageId, properties],
  ),
];
