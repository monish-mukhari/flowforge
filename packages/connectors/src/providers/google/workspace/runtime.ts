import { ProviderApi, ProviderActionError } from "../../../shared/http-client";
import type { ConnectorRuntime } from "../../../runtime-types";
import { workspaceDefinitions } from "./definition";
const endpoints: Record<string, string> = {
  "google-calendar": "https://www.googleapis.com/calendar/v3/",
  "google-docs": "https://docs.googleapis.com/v1/",
  "google-forms": "https://forms.googleapis.com/v1/",
};
export const workspaceRuntimes: ConnectorRuntime[] = workspaceDefinitions.map(
  (def) => ({
    key: def.key,
    versions: {
      1: async ({ metadata: m, token, signal }) => {
        def.schema.parse(m);
        const api = new ProviderApi(
          { key: def.key, baseUrl: endpoints[def.key]! },
          token,
          signal,
        );
        const page: Record<string, string> = m.pageToken
          ? { pageToken: m.pageToken }
          : {};
        const events =
          "calendars/" +
          encodeURIComponent(m.calendarId || "primary") +
          "/events";
        const document = "documents/" + encodeURIComponent(m.documentId ?? "");
        const form = "forms/" + encodeURIComponent(m.formId ?? "");
        const readOnly = def.actions!.find(
          (e) => e.value === m.event,
        )!.readOnly;
        async function call() {
          switch (m.event) {
            case "list_events":
              return api.request(events, "GET", undefined, {
                ...page,
                timeMin: m.start!,
                timeMax: m.end!,
                singleEvents: "true",
                orderBy: "startTime",
                maxResults: "10",
              });
            case "get_event":
              return api.request(events + "/" + encodeURIComponent(m.eventId!));
            case "create_event":
              return api.request(events, "POST", {
                summary: m.title,
                description: m.description,
                start: { dateTime: m.start },
                end: { dateTime: m.end },
              });
            case "create_document":
              return api.request("documents", "POST", { title: m.title });
            case "get_document": {
              const data = await api.request(document);
              const content: Array<{
                paragraph?: { elements?: { textRun?: { content?: string } }[] };
              }> = data.body?.content ?? [];
              return {
                documentId: data.documentId,
                title: data.title,
                text: content
                  .flatMap((p) => p.paragraph?.elements ?? [])
                  .map((e) => e.textRun?.content ?? "")
                  .join(""),
              };
            }
            case "append_text":
              return api.request(document + ":batchUpdate", "POST", {
                requests: [
                  { insertText: { endOfSegmentLocation: {}, text: m.text } },
                ],
              });
            case "get_form":
              return api.request(form);
            case "list_responses":
              return api.request(form + "/responses", "GET", undefined, {
                ...page,
                pageSize: "10",
              });
            case "get_response":
              return api.request(
                form + "/responses/" + encodeURIComponent(m.responseId!),
              );
            default:
              throw new Error("Unsupported action.");
          }
        }
        try {
          const result = await call();
          if (!readOnly && !(result.id || result.documentId))
            throw new Error("Missing confirmation.");
          if (JSON.stringify(result).length > 64000)
            throw new Error("Response exceeds 64,000 characters.");
          return result;
        } catch (e) {
          if (
            readOnly ||
            (e instanceof ProviderActionError &&
              [
                "CONNECTION_PERMISSIONS_REQUIRED",
                "CONNECTION_RECONNECT_REQUIRED",
              ].includes(e.code))
          )
            throw e;
          throw new ProviderActionError(
            "Check " +
              def.name +
              " before replaying. The write was not confirmed.",
            "PROVIDER_WRITE_UNCERTAIN",
          );
        }
      },
    },
  }),
);
