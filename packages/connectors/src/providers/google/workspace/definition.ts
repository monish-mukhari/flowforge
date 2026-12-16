import { field } from "../../../shared/fields";
import { action } from "../../../shared/token-definition";
import { eventSchema, identifierErrors } from "../../../shared/validation";
import type {
  ActionEvent,
  ActionValidation,
  ConnectorDefinition,
} from "../../../types";

export const workspaceScopes = {
  "google-calendar": ["calendar.events"],
  "google-docs": ["documents"],
  "google-forms": ["forms.body.readonly", "forms.responses.readonly"],
};
type Service = keyof typeof workspaceScopes;
export function scopesFor(service: Service) {
  return workspaceScopes[service].map(
    (s) => "https://www.googleapis.com/auth/" + s,
  );
}
const page = field("pageToken", "Page token", { required: false });
const calendar = field("calendarId", "Calendar ID", {
  required: false,
  help: "Leave empty for your primary calendar.",
});
const start = field("start", "Start timestamp", {
  placeholder: "2027-01-15T10:00:00+05:30",
});
const end = field("end", "End timestamp", {
  placeholder: "2027-01-15T11:00:00+05:30",
});
const doc = field("documentId", "Document ID");
const form = field("formId", "Form ID");
const validation: ActionValidation = {
  field(item, value) {
    if (["documentId", "formId", "eventId", "responseId"].includes(item.key))
      return identifierErrors(item.label, value);
    if (item.key === "calendarId" && !/^[a-z0-9_@.+-]{1,256}$/i.test(value))
      return ["Use a valid calendar ID."];
    if (
      ["start", "end"].includes(item.key) &&
      (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d\d:\d\d)$/.test(
        value,
      ) ||
        !Number.isFinite(Date.parse(value)))
    )
      return ["Use a timestamp including seconds and time zone."];
    return value.length > (item.key === "text" ? 32000 : 2000)
      ? [item.label + " is too long."]
      : [];
  },
  complete(event, raw) {
    if (
      typeof raw.start === "string" &&
      typeof raw.end === "string" &&
      Date.parse(raw.start) >= Date.parse(raw.end)
    )
      return ["End must be after start."];
    const allowed = new Set([
      "event",
      "connectionId",
      ...event.fields.map((f) => f.key),
    ]);
    return Object.entries(raw).some(
      ([k, v]) => typeof v !== "string" || !allowed.has(k),
    )
      ? ["Use only this action's fields."]
      : [];
  },
};
function service(
  key: Service,
  name: string,
  description: string,
  events: ActionEvent[],
): ConnectorDefinition {
  const actions = events.map((e) => ({ ...e, scopes: scopesFor(key) }));
  return {
    key,
    name,
    description,
    provider: "google",
    version: 1,
    image: key,
    icon: { src: "/connectors/" + key + ".png", monochrome: false },
    authType: "OAUTH2",
    oauthProvider: key,
    fields: [
      {
        key: "connectionId",
        type: "connection",
        required: true,
        label: name + " connection",
      },
    ],
    accountFields: [
      "calendarId",
      "eventId",
      "documentId",
      "formId",
      "pageToken",
    ],
    actions,
    validation,
    schema: eventSchema(actions, validation),
  };
}
export const workspaceDefinitions = [
  service(
    "google-calendar",
    "Google Calendar",
    "Find events and schedule meetings.",
    [
      action(
        "list_events",
        "List events",
        "Return events in a time range and the next page token.",
        [calendar, start, end, page],
        true,
      ),
      action(
        "get_event",
        "Get event",
        "Read an event by ID.",
        [calendar, field("eventId", "Event ID")],
        true,
      ),
      action("create_event", "Create event", "Schedule a calendar event.", [
        calendar,
        field("title", "Title"),
        start,
        end,
        field("description", "Description", {
          type: "textarea",
          required: false,
        }),
      ]),
    ],
  ),
  service(
    "google-docs",
    "Google Docs",
    "Create documents, read text and append content.",
    [
      action(
        "create_document",
        "Create document",
        "Create a blank Google document.",
        [field("title", "Title")],
      ),
      action(
        "get_document",
        "Read document",
        "Read paragraphs from the first tab.",
        [doc],
        true,
      ),
      action(
        "append_text",
        "Append text",
        "Insert text at the end of the document.",
        [doc, field("text", "Text", { type: "textarea" })],
      ),
    ],
  ),
  service(
    "google-forms",
    "Google Forms",
    "Read forms and retrieve submitted responses.",
    [
      action(
        "get_form",
        "Get form",
        "Read form details and questions.",
        [form],
        true,
      ),
      action(
        "list_responses",
        "List responses",
        "Return up to ten responses and the next page token.",
        [form, page],
        true,
      ),
      action(
        "get_response",
        "Get response",
        "Read an individual response.",
        [form, field("responseId", "Response ID")],
        true,
      ),
    ],
  ),
];
