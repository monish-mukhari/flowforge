import { object, type RecordData } from "./http";
import { businessServices, type BusinessKey } from "./services";

type RequestContext = {
  operation: string;
  fields: Record<string, string>;
  call: (
    route: string,
    method?: string,
    body?: unknown,
    region?: string,
  ) => Promise<RecordData>;
  post: (route: string, body: unknown) => Promise<RecordData>;
};
type Handler = (context: RequestContext) => Promise<RecordData>;

function segment(value: string | undefined) {
  if (!value || value === "." || value === "..")
    throw new Error("Enter a resource identifier.");
  return encodeURIComponent(value);
}

// Handlers receive a provider-bound HTTP client. They never need the account token.
export const handlers: Record<BusinessKey, Handler> = {
  async supabase({ operation, fields, call }) {
    return call(
      operation === "organizations"
        ? "organizations"
        : operation === "projects"
          ? "projects"
          : "projects/" + segment(fields.projectId),
    );
  },

  async trello({ operation, fields, call, post }) {
    if (operation === "boards")
      return call("members/me/boards?fields=name,url");
    return operation === "lists"
      ? call("boards/" + segment(fields.boardId) + "/lists?fields=name")
      : post("cards", { name: fields.name, idList: fields.listId });
  },

  async shopify({ operation, post }) {
    const result = await post("graphql.json", {
      query:
        operation === "products"
          ? "{products(first:10){nodes{id title handle status}}}"
          : "{orders(first:10,reverse:true){nodes{id name createdAt displayFinancialStatus}}}",
    });
    if (result.errors || !result.data)
      throw new Error("Check the Shopify store permissions.");
    return object(result.data);
  },

  async woocommerce({ operation, call }) {
    return call(
      operation === "orders"
        ? "orders?per_page=10&_fields=id,status,date_created,total,currency"
        : "products?per_page=10&_fields=id,name,sku,price,status",
    );
  },

  async outlook({ operation, fields, call, post }) {
    if (operation === "send")
      return post("me/sendMail", {
        message: {
          subject: fields.subject,
          body: { contentType: "Text", content: fields.text },
          toRecipients: [{ emailAddress: { address: fields.email } }],
        },
      });
    return call(
      operation === "inbox"
        ? "me/mailFolders/inbox/messages?$top=10&$select=id,subject,from,receivedDateTime,bodyPreview"
        : "me/messages/" +
            segment(fields.message) +
            "?$select=id,subject,from,receivedDateTime,bodyPreview",
    );
  },

  async excel({ operation, fields, call, post }) {
    const tables =
      "me/drive/items/" + segment(fields.fileId) + "/workbook/tables";
    if (operation === "tables") return call(tables);
    const rows = tables + "/" + segment(fields.table) + "/rows";
    return operation === "rows"
      ? call(rows + "?$top=10")
      : post(rows + "/add", { values: [JSON.parse(fields.row!)] });
  },

  async teams({ operation, fields, call, post }) {
    if (operation === "teams") return call("me/joinedTeams");
    if (operation === "channels")
      return call("teams/" + segment(fields.teamId) + "/channels");
    return post(
      "teams/" +
        segment(fields.teamId) +
        "/channels/" +
        segment(fields.channelId) +
        "/messages",
      { body: { contentType: "text", content: fields.text } },
    );
  },

  async onedrive({ operation, fields, call }) {
    const directory =
      operation === "root"
        ? "me/drive/root"
        : "me/drive/items/" + segment(fields.fileId);
    return call(
      directory +
        (operation === "get" ? "" : "/children") +
        "?$select=id,name,size,webUrl,lastModifiedDateTime,folder,file" +
        (operation === "get" ? "" : "&$top=20"),
    );
  },

  async airtable({ operation, fields, call, post }) {
    const route = segment(fields.baseId) + "/" + segment(fields.table);
    if (operation === "list") return call(route + "?pageSize=10");
    const body = { fields: JSON.parse(fields.json!) };
    return operation === "create"
      ? post(route, body)
      : call(route + "/" + segment(fields.recordId), "PATCH", body);
  },

  async asana({ operation, fields, call, post }) {
    if (operation === "workspaces") return call("workspaces?limit=20");
    return operation === "get"
      ? call("tasks/" + segment(fields.taskId))
      : post("tasks", {
          data: { workspace: fields.workspaceId, name: fields.name },
        });
  },

  async clickup({ operation, fields, call, post }) {
    if (operation === "workspaces") return call("team");
    return operation === "get"
      ? call("task/" + segment(fields.taskId))
      : post("list/" + segment(fields.listId) + "/task", { name: fields.name });
  },

  async gitlab({ operation, fields, call }) {
    return call(
      operation === "projects"
        ? "projects?membership=true&per_page=10"
        : "projects/" +
            segment(fields.projectId) +
            "/" +
            (operation === "issues" ? "issues" : "merge_requests") +
            "?per_page=10",
    );
  },

  async dropbox({ operation, fields, post }) {
    return operation === "get"
      ? post("files/get_metadata", { path: fields.path })
      : post("files/list_folder", {
          path: operation === "root" ? "" : fields.path,
          limit: 20,
        });
  },

  async calendly({ operation, fields, call }) {
    if (operation === "invitees")
      return call(
        "scheduled_events/" + segment(fields.eventId) + "/invitees?count=10",
      );
    const profile = await call("users/me");
    if (operation === "profile") return profile;
    return call(
      "scheduled_events?count=10&user=" +
        segment(String(object(profile.resource).uri)),
    );
  },

  async stripe({ operation, fields, call }) {
    if (operation === "balance") return call("balance");
    if (operation === "customers") return call("customers?limit=10");
    if (operation === "payments") return call("payment_intents?limit=10");
    return call("payment_intents/" + segment(fields.paymentId));
  },

  async hubspot({ operation, fields, call, post }) {
    if (operation === "create")
      return post("crm/v3/objects/contacts", {
        properties: { email: fields.email, firstname: fields.firstName },
      });
    return call(
      "crm/v3/objects/contacts" +
        (operation === "contacts"
          ? "?limit=10"
          : "/" + segment(fields.contactId)),
    );
  },

  async wordpress({ operation, fields, call, post }) {
    if (operation === "sites") return call("me/sites?fields=ID,name,URL");
    return operation === "posts"
      ? call(
          "sites/" +
            segment(fields.siteId) +
            "/posts?number=10&fields=ID,title,URL,status",
        )
      : post("sites/" + segment(fields.siteId) + "/posts/new", {
          title: fields.title,
          content: fields.content,
          status: "draft",
        });
  },

  async jira({ operation, fields, call, post }) {
    if (operation === "sites") return call(businessServices.jira.profile);
    const url =
      "ex/jira/" +
      segment(fields.siteId) +
      "/rest/api/3/issue/" +
      segment(fields.issue);
    return operation === "get"
      ? call(url + "?fields=summary,status,assignee")
      : post(url + "/comment", {
          body: {
            type: "doc",
            version: 1,
            content: [
              {
                type: "paragraph",
                content: [{ type: "text", text: fields.text }],
              },
            ],
          },
        });
  },

  async mailchimp({ operation, fields, call }) {
    const info = await call("metadata");
    const region = String(info.dc);
    if (!/^us\d{1,3}$/.test(region))
      throw new Error("Unknown Mailchimp region.");
    return call(
      operation === "campaigns"
        ? "campaigns?count=10"
        : operation === "members"
          ? "lists/" + segment(fields.listId) + "/members?count=10"
          : "lists?count=10",
      "GET",
      undefined,
      region,
    );
  },

  async razorpay({ operation, fields, call }) {
    return call(
      operation === "payments"
        ? "payments?count=10"
        : operation === "orders"
          ? "orders?count=10"
          : "payments/" + segment(fields.paymentId),
    );
  },

  async whatsapp({ operation, fields, call, post }) {
    if (operation === "numbers")
      return call(segment(fields.businessId) + "/phone_numbers");
    return post(segment(fields.phoneId) + "/messages", {
      messaging_product: "whatsapp",
      to: fields.phone,
      type: operation,
      ...(operation === "text"
        ? { text: { body: fields.text } }
        : {
            template: {
              name: fields.name,
              language: { code: fields.language },
            },
          }),
    });
  },
};
