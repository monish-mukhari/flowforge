import { action } from "../../shared/token-definition";
import { field } from "../../shared/fields";

const pageId = field("pageId", "Page ID");
const properties = field("properties", "Properties (JSON object)", {
  acceptsJson: true,
  type: "textarea",
  help: 'Use Notion property values, for example {"Name":{"title":[{"text":{"content":"Hello"}}]}}. Match the parent data source schema.',
});
const pagination = [
  field("cursor", "Start cursor", {
    required: false,
    help: "Map nextCursor from a previous result to load another page.",
  }),
  field("size", "Page size", {
    required: false,
    type: "number",
    help: "1 to 50. Defaults to 10.",
  }),
];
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
  action(
    "search",
    "Search pages and data sources",
    "Search titles shared with this account. Returns items, hasMore and nextCursor.",
    [field("query", "Title contains"), ...pagination],
    true,
  ),
  action(
    "query_source",
    "Query data source",
    "Read records from a Notion data source.",
    [field("parentId", "Data source ID"), ...pagination],
    true,
  ),
  action(
    "read_blocks",
    "Read page content",
    "Return top-level blocks, text and a cursor for the next page.",
    [pageId, ...pagination],
    true,
  ),
  action(
    "append_text",
    "Append paragraph",
    "Add a paragraph to the end of a page.",
    [
      pageId,
      field("text", "Paragraph", {
        type: "textarea",
        help: "Up to 2,000 characters.",
      }),
    ],
  ),
  action(
    "get_block",
    "Get block",
    "Read a block using its page or block ID.",
    [pageId],
    true,
  ),
];
