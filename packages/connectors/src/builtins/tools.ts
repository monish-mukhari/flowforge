import { field } from "../shared/fields";
import { eventSchema } from "../shared/validation";
import type {
  ActionEvent,
  ConnectorDefinition,
  EventField,
  ActionValidation,
} from "../types";

function operation(
  value: string,
  label: string,
  fields: EventField[],
  output: string,
): ActionEvent {
  const description = "Returns " + output + ".";
  return {
    value,
    label,
    description,
    fields,
    scopes: [],
    readOnly: true,
    effect: "Processes data locally. " + description,
  };
}
const text = field("text", "Text", { type: "textarea" });
const list = (key = "items", label = "Items") =>
  field(key, label, {
    type: "textarea",
    acceptsList: true,
    help: "Map a list, enter one item per line, or paste a JSON array. Up to 1,000 items.",
  });
const column = field("column", "Field in each item", {
  required: false,
  placeholder: "For example, customer.name",
  help: "Use a field path for records. Leave blank for plain values.",
});
const date = field("date", "Date", {
  placeholder: "2026-12-12 or 2026-12-12T09:30:00Z",
  help: "Use an ISO date or timestamp. Results use UTC.",
});
const amount = field("amount", "Amount");
const pair = [field("left", "First number"), field("right", "Second number")];
const listResult = "items and count";
const dateResult = "ISO timestamp, date, time and Unix seconds";
const rules: ActionValidation = {
  field(item, value, event) {
    if (
      item.key === "value" &&
      event.value === "boolean" &&
      !/^(true|false)$/i.test(value.trim())
    )
      return ["Enter true or false."];
    if (
      ((item.key === "value" && event.value === "number") ||
        (item.key === "target" && ["above", "below"].includes(event.value))) &&
      !Number.isFinite(Number(value))
    )
      return ["Enter a finite number."];
    if (
      ["left", "right", "amount"].includes(item.key) &&
      !Number.isFinite(Number(value))
    )
      return [item.label + " must be a finite number."];
    if (item.key === "limit" && !(Number(value) >= 1 && Number(value) <= 1000))
      return ["Choose between 1 and 1,000 items."];
    if (item.key === "zone") {
      try {
        new Intl.DateTimeFormat("en-GB", { timeZone: value });
      } catch {
        return ["Use a valid time zone such as Asia/Kolkata."];
      }
    }
    if (item.key === "places" && !/^(?:[0-9]|1[0-2])$/.test(value))
      return ["Choose 0 to 12 decimal places."];
    if (item.key === "date" || item.key === "end") {
      const match =
        /^(\d{4}-\d\d-\d\d)(?:T\d\d:\d\d(?::\d\d(?:\.\d{1,3})?)?(?:Z|[+-]\d\d:\d\d))?$/.exec(
          value,
        );
      if (
        !match ||
        !Number.isFinite(Date.parse(value)) ||
        new Date(match[1]!).toISOString().slice(0, 10) !== match[1]
      )
        return ["Enter a valid ISO date or timestamp with a time zone."];
    }
    if (item.acceptsList && value.trimStart().startsWith("[")) {
      try {
        const array = JSON.parse(value);
        if (!Array.isArray(array) || array.length > 1000) throw new Error();
      } catch {
        return ["Enter a valid array of up to 1,000 items."];
      }
    }
    if (item.key === "column" && !/^[\w-]+(?:\.[\w-]+)*$/.test(value))
      return ["Enter a field path such as customer.name."];
    if (
      item.key === "name" &&
      (!/^[\w-]{1,80}$/.test(value) ||
        ["__proto__", "prototype", "constructor"].includes(value))
    )
      return ["Use a field name with letters, digits, underscores or hyphens."];
    return [];
  },
  complete(event, raw) {
    const errors: string[] = [];
    for (const item of event.fields) {
      const value = raw[item.key];
      if (
        value !== undefined &&
        (typeof value !== "string" || value.length > 64000)
      )
        errors.push(item.label + " must be text up to 64,000 characters.");
    }
    if (event.value === "divide" && Number(raw.right) === 0)
      errors.push("Cannot divide by zero.");
    return errors;
  },
};
function tool(
  key: string,
  name: string,
  description: string,
  actions: ActionEvent[],
): ConnectorDefinition {
  return {
    key,
    name,
    description,
    provider: "builtin",
    version: 1,
    authType: "NONE",
    image: key,
    icon: { src: `/connectors/${key}.svg`, monochrome: true },
    fields: [],
    actions,
    validation: rules,
    schema: eventSchema(actions, rules, "", false),
  };
}
export const tools = [
  tool(
    "edit-fields",
    "Edit Fields",
    "Create a named output from mapped data or a fixed value.",
    ["Text", "Number", "Boolean"].map((type) =>
      operation(
        type.toLowerCase(),
        "Set " + type.toLowerCase(),
        [
          field("name", "Output field name", { placeholder: "customerName" }),
          field("value", "Value", {
            type: "textarea",
            help: type === "Boolean" ? "Enter true or false." : undefined,
          }),
        ],
        "the named " + type.toLowerCase() + " field",
      ),
    ),
  ),
  tool(
    "documents",
    "Documents",
    "Extract text, parse XML, generate a PDF or convert UTF-8 text.",
    [
      operation(
        "pdf_text",
        "Read PDF text",
        [field("text", "Base64 PDF", { type: "textarea" })],
        "embedded text and page count",
      ),
      operation(
        "hex",
        "Binary to hex",
        [field("text", "Standard base64")],
        "hexadecimal bytes",
      ),
      operation(
        "base64",
        "Hex to binary",
        [field("text", "Hexadecimal bytes")],
        "base64",
      ),
      operation(
        "html",
        "Extract text from HTML",
        [text],
        "plain text without script or style contents",
      ),
      operation(
        "xml",
        "Parse XML",
        [text],
        "a JSON object in data, preserving text values",
      ),
      operation(
        "pdf",
        "Create PDF",
        [{ ...text, help: "Plain printable ASCII, up to 4,000 characters." }],
        "a base64 PDF and MIME type",
      ),
      operation("encode", "Encode UTF-8 as base64", [text], "base64"),
      operation("decode", "Decode base64 as UTF-8", [text], "text"),
      operation("records", "Split lines into records", [text], listResult),
      operation(
        "match",
        "Match pattern",
        [
          text,
          field("pattern", "RE2 pattern", {
            help: "Up to 256 characters. Returns non-overlapping matches.",
          }),
        ],
        listResult,
      ),
    ],
  ),
  tool("text-tools", "Text", "Clean, combine, split or replace text.", [
    ...["Trim", "Uppercase", "Lowercase"].map((label) =>
      operation(label.toLowerCase(), label, [text], "text"),
    ),
    operation(
      "length",
      "Count characters",
      [text],
      "the Unicode character count in count",
    ),
    operation("extract_links", "Extract web links", [text], listResult),
    operation("extract_numbers", "Extract numbers", [text], listResult),
    operation("extract_emails", "Extract email addresses", [text], listResult),
    operation(
      "replace",
      "Replace all",
      [
        text,
        field("find", "Find"),
        field("replacement", "Replace with", {
          required: false,
          help: "Leave blank to remove matches.",
        }),
      ],
      "text",
    ),
    operation(
      "split",
      "Split into a list",
      [
        text,
        field("separator", "Separator", {
          required: false,
          help: "Leave blank to split by line.",
        }),
      ],
      listResult,
    ),
    operation(
      "join",
      "Join a list",
      [
        list(),
        field("separator", "Separator", {
          required: false,
          help: "Leave blank to join with a new line.",
        }),
      ],
      "text",
    ),
  ]),
  tool(
    "date-time",
    "Date & Time",
    "Get the current time, format dates or calculate intervals.",
    [
      operation(
        "zone",
        "Convert time zone",
        [date, field("zone", "Time zone", { placeholder: "Asia/Kolkata" })],
        "local date, time and zone",
      ),
      operation("now", "Current date and time", [], dateResult),
      operation("format", "Format date", [date], dateResult),
      ...["Days", "Hours", "Minutes"].map((unit) =>
        operation(
          unit.toLowerCase(),
          "Shift by " + unit.toLowerCase(),
          [date, { ...amount, help: "Use a negative number to subtract." }],
          dateResult,
        ),
      ),
      operation(
        "difference",
        "Time between dates",
        [date, field("end", "End date")],
        "elapsed seconds, hours and days",
      ),
    ],
  ),
  tool("math", "Math", "Calculate with two mapped or fixed numbers.", [
    ...["Add", "Subtract", "Multiply", "Divide"].map((label) =>
      operation(label.toLowerCase(), label, pair, "result"),
    ),
    operation(
      "percentage",
      "Percentage of",
      [field("left", "Percentage"), field("right", "Number")],
      "result",
    ),
    operation(
      "round",
      "Round number",
      [
        field("left", "Number"),
        field("places", "Decimal places", { type: "number" }),
      ],
      "result",
    ),
  ]),
  tool(
    "crypto",
    "Crypto",
    "Generate a UUID or hash text with SHA-256 or SHA-512.",
    [
      operation("uuid", "Generate UUID", [], "a random UUID in uuid"),
      ...["256", "512"].map((bits) =>
        operation(
          "sha" + bits,
          "Hash with SHA-" + bits,
          [text],
          "a hexadecimal hash",
        ),
      ),
    ],
  ),
  tool(
    "sort",
    "Sort",
    "Order a list by value or by a field in each record.",
    ["Ascending", "Descending"].map((label) =>
      operation(label.toLowerCase(), label, [list(), column], listResult),
    ),
  ),
  tool(
    "limit",
    "Limit",
    "Keep the first or last items in a list.",
    ["First", "Last"].map((label) =>
      operation(
        label.toLowerCase(),
        "Keep " + label.toLowerCase() + " items",
        [list(), field("limit", "Maximum items", { type: "number" })],
        listResult,
      ),
    ),
  ),
  tool(
    "remove-duplicates",
    "Remove Duplicates",
    "Keep the first occurrence of each value.",
    [operation("unique", "Remove duplicates", [list(), column], listResult)],
  ),
  tool(
    "filter-list",
    "Filter List",
    "Keep items that meet a condition.",
    [
      ["equals", "Equals"],
      ["contains", "Contains"],
      ["above", "Greater than"],
      ["below", "Less than"],
    ].map(([value, label]) =>
      operation(
        value!,
        label!,
        [list(), column, field("target", "Compare with")],
        listResult,
      ),
    ),
  ),
  tool(
    "summarize",
    "Summarize",
    "Calculate totals, averages, extremes or counts.",
    ["Sum", "Average", "Minimum", "Maximum", "Count", "Unique count"].map(
      (label) =>
        operation(
          label.toLowerCase().replace(" ", "_"),
          label,
          [list(), ...(label === "Count" ? [] : [column])],
          "result and count",
        ),
    ),
  ),
  tool(
    "aggregate",
    "Aggregate",
    "Combine two lists or collect one field from each item.",
    [
      operation(
        "append",
        "Append lists",
        [list(), list("other", "Second list")],
        listResult,
      ),
      operation(
        "collect",
        "Collect field values",
        [
          list(),
          {
            ...column,
            required: true,
            help: "Enter a field path such as customer.name.",
          },
        ],
        listResult,
      ),
    ],
  ),
  tool(
    "compare-lists",
    "Compare Lists",
    "Find common or missing values across two lists.",
    [
      ["common", "In both lists"],
      ["only_first", "Only in first list"],
      ["only_second", "Only in second list"],
    ].map(([value, label]) =>
      operation(
        value!,
        label!,
        [list(), list("other", "Second list")],
        "unique matching items and count",
      ),
    ),
  ),
];
