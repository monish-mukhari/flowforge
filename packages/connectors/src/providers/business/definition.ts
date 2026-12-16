import { field } from "../../shared/fields";
import { action } from "../../shared/token-definition";
import { eventSchema } from "../../shared/validation";
import type {
  ActionEvent,
  ActionValidation,
  ConnectorDefinition,
  EventField,
} from "../../types";
import { businessServices, type BusinessKey } from "./services";

const text = field("text", "Message", { type: "textarea" });
const name = field("name", "Name");
const email = field("email", "Email address");
const id = (key: string, label: string) => field(key, label + " ID");
const json = field("json", "Fields as JSON", {
  acceptsJson: true,
  type: "textarea",
  help: "Enter a JSON object with field names and values.",
});
const file = id("fileId", "File"),
  table = field("table", "Table name or ID"),
  base = id("baseId", "Base"),
  task = id("taskId", "Task"),
  team = id("teamId", "Team"),
  site = id("siteId", "Site"),
  issue = field("issue", "Issue key");
const read = (value: string, label: string, fields: EventField[] = []) =>
  action(value, label, "Reads data from the connected account.", fields, true);
const write = (value: string, label: string, fields: EventField[]) =>
  action(
    value,
    label,
    "Performs a live write in the connected account.",
    fields,
  );
const validate: ActionValidation = {
  field(item, value) {
    if (item.key === "email" && !/^[^\s@,;]+@[^\s@,;]+\.[^\s@,;]+$/.test(value))
      return ["Enter one email address."];
    if (
      (item.key.endsWith("Id") || item.key === "issue") &&
      !/^[A-Za-z0-9_:@.!-]{1,256}$/.test(value)
    )
      return ["Enter a valid " + item.label + "."];
    if (
      [".", ".."].includes(value) &&
      (["table", "issue"].includes(item.key) || item.key.endsWith("Id"))
    )
      return ["Invalid identifier."];
    if (item.key === "phone" && !/^\d{7,15}$/.test(value))
      return ["Use the country code and digits only."];
    if (item.key === "json" || item.key === "row") {
      try {
        const data = JSON.parse(value);
        if (
          !data ||
          typeof data !== "object" ||
          !Object.keys(data).length ||
          Array.isArray(data) !== (item.key === "row")
        )
          throw new Error();
        if (
          item.key === "row" &&
          data.some((v: unknown) => v !== null && typeof v === "object")
        )
          throw new Error();
      } catch {
        return [
          item.key === "row"
            ? "Enter one JSON array of cell values."
            : "Enter a non-empty JSON object.",
        ];
      }
    }
    return value.length > (item.type === "textarea" ? 32000 : 1024)
      ? ["Shorten " + item.label + "."]
      : [];
  },
  complete(event, raw) {
    const allowed = new Set([
      "event",
      "connectionId",
      ...event.fields.map((f) => f.key),
    ]);
    return Object.entries(raw).some(
      ([key, v]) => !allowed.has(key) || typeof v !== "string",
    )
      ? ["Only the selected action's fields are supported."]
      : [];
  },
};
const pickerResources: Partial<Record<BusinessKey, Record<string, string>>> = {
  gitlab: { projectId: "gitlab-projects" },
  trello: { boardId: "trello-boards" },
  asana: { workspaceId: "asana-workspaces" },
  teams: { teamId: "joined-teams" },
  supabase: { projectId: "supabase-projects" },
  jira: { siteId: "jira-sites" },
};
function app(
  key: BusinessKey,
  name: string,
  description: string,
  actions: ActionEvent[],
): ConnectorDefinition & { key: BusinessKey; actions: ActionEvent[] } {
  return {
    key,
    name,
    description,
    version: 1,
    provider: businessServices[key].family,
    authType: "OAUTH2",
    oauthProvider: key,
    image: key,
    icon: { src: "/connectors/" + key + ".svg", monochrome: false },
    fields: [
      {
        key: "connectionId",
        label: name + " account",
        type: "connection",
        required: true,
      },
    ],
    accountFields: [
      ...new Set(
        actions.flatMap((a) =>
          a.fields.map((f) => f.key).filter((k) => k.endsWith("Id")),
        ),
      ),
    ],
    actions: actions.map((event) => ({
      ...event,
      fields: event.fields.map((item) => {
        const resource = pickerResources[key]?.[item.key];
        return resource ? { ...item, resource } : item;
      }),
    })),
    validation: validate,
    schema: eventSchema(actions, validate),
  };
}
export const businessDefinitions = [
  app("outlook", "Microsoft Outlook", "Read recent email and send messages.", [
    read("inbox", "List inbox messages"),
    read("get", "Get message", [field("message", "Message ID")]),
    write("send", "Send email", [email, field("subject", "Subject"), text]),
  ]),
  app(
    "excel",
    "Microsoft Excel",
    "Read tables and append rows to workbooks in OneDrive for Business.",
    [
      read("tables", "List tables", [file]),
      read("rows", "List rows", [file, table]),
      write("append", "Append row", [
        file,
        table,
        field("row", "Row as JSON array", {
          acceptsJson: true,
          type: "textarea",
          placeholder: '["Ada",42]',
        }),
      ]),
    ],
  ),
  app(
    "teams",
    "Microsoft Teams",
    "List teams and channels or send a channel message.",
    [
      read("teams", "List joined teams"),
      read("channels", "List channels", [team]),
      write("send", "Post channel message", [
        team,
        id("channelId", "Channel"),
        text,
      ]),
    ],
  ),
  app(
    "onedrive",
    "Microsoft OneDrive",
    "Browse folders and look up file details.",
    [
      read("root", "List root files"),
      read("list", "List folder contents", [file]),
      read("get", "Get file details", [file]),
    ],
  ),
  app("airtable", "Airtable", "List, create and update records.", [
    read("list", "List records", [base, table]),
    write("create", "Create record", [base, table, json]),
    write("update", "Update record", [
      base,
      table,
      id("recordId", "Record"),
      json,
    ]),
  ]),
  app("asana", "Asana", "Browse workspaces, read tasks and create tasks.", [
    read("workspaces", "List workspaces"),
    read("get", "Get task", [task]),
    write("create", "Create task", [id("workspaceId", "Workspace"), name]),
  ]),
  app(
    "clickup",
    "ClickUp",
    "Browse workspaces, read tasks and add tasks to a list.",
    [
      read("workspaces", "List workspaces"),
      read("get", "Get task", [task]),
      write("create", "Create task", [id("listId", "List"), name]),
    ],
  ),
  app(
    "gitlab",
    "GitLab",
    "Read projects, issues and merge requests on GitLab.com.",
    [
      read("projects", "List projects"),
      read("issues", "List project issues", [id("projectId", "Project")]),
      read("merge", "List merge requests", [id("projectId", "Project")]),
    ],
  ),
  app("dropbox", "Dropbox", "Browse files and read file metadata.", [
    read("root", "List root files"),
    read("folder", "List folder", [field("path", "Folder path")]),
    read("get", "Get metadata", [field("path", "File path")]),
  ]),
  app(
    "calendly",
    "Calendly",
    "Read your profile, scheduled events and invitees.",
    [
      read("profile", "Get profile"),
      read("events", "List scheduled events"),
      read("invitees", "List invitees", [id("eventId", "Scheduled event")]),
    ],
  ),
  app(
    "stripe",
    "Stripe",
    "Read connected account payments, balances and customers.",
    [
      read("balance", "Get balance"),
      read("payments", "List payment intents"),
      read("get", "Get payment intent", [id("paymentId", "Payment intent")]),
      read("customers", "List customers"),
    ],
  ),
  app("hubspot", "HubSpot", "Find, read and create CRM contacts.", [
    read("contacts", "List contacts"),
    read("get", "Get contact", [id("contactId", "Contact")]),
    write("create", "Create contact", [
      email,
      field("firstName", "First name"),
    ]),
  ]),
  app(
    "wordpress",
    "WordPress.com",
    "List sites and posts or save a draft post.",
    [
      read("sites", "List sites"),
      read("posts", "List posts", [site]),
      write("draft", "Create draft post", [
        site,
        field("title", "Title"),
        field("content", "Content", { type: "textarea" }),
      ]),
    ],
  ),
  app(
    "jira",
    "Jira Cloud",
    "Browse accessible sites, look up issues and add comments.",
    [
      read("sites", "List sites"),
      read("get", "Get issue", [site, issue]),
      write("comment", "Add comment", [site, issue, text]),
    ],
  ),
  app("mailchimp", "Mailchimp", "Read audiences, members and campaigns.", [
    read("audiences", "List audiences"),
    read("members", "List members", [id("listId", "Audience")]),
    read("campaigns", "List campaigns"),
  ]),
  app(
    "razorpay",
    "Razorpay",
    "Read payments and orders through a partner connection.",
    [
      read("payments", "List payments"),
      read("get", "Get payment", [id("paymentId", "Payment")]),
      read("orders", "List orders"),
    ],
  ),
  app(
    "whatsapp",
    "WhatsApp Business",
    "Read registered numbers and send Cloud API messages.",
    [
      read("numbers", "List business phone numbers", [
        id("businessId", "WhatsApp business account"),
      ]),
      write("text", "Send a session message", [
        id("phoneId", "Phone number"),
        field("phone", "Recipient digits with country code"),
        text,
      ]),
      write("template", "Send a parameter-free template", [
        id("phoneId", "Phone number"),
        field("phone", "Recipient digits with country code"),
        name,
        field("language", "Language code"),
      ]),
    ],
  ),

  app("supabase", "Supabase", "Browse organizations and projects.", [
    read("organizations", "List organizations"),
    read("projects", "List projects"),
    read("project", "Get project", [id("projectId", "Project")]),
  ]),
  app("trello", "Trello", "Browse boards and lists or create a card.", [
    read("boards", "List boards"),
    read("lists", "List board lists", [id("boardId", "Board")]),
    write("create", "Create card", [id("listId", "List"), name]),
  ]),
  app(
    "shopify",
    "Shopify",
    "Read recent orders and products from the configured store.",
    [read("products", "List products"), read("orders", "List orders")],
  ),
  app(
    "woocommerce",
    "WooCommerce",
    "Read orders and products from the configured store.",
    [read("products", "List products"), read("orders", "List orders")],
  ),
];
