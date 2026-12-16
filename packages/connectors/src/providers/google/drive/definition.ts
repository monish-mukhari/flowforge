import type {
  ConnectorDefinition,
  ActionEvent,
  ActionValidation,
} from "../../../types";
import { field } from "../../../shared/fields";
import { action } from "../../../shared/token-definition";
import { eventSchema, identifierErrors } from "../../../shared/validation";

export const DRIVE_READ = "https://www.googleapis.com/auth/drive.readonly";
export const DRIVE_FILE = "https://www.googleapis.com/auth/drive.file";
const fileId = field("fileId", "File ID");
const actions: ActionEvent[] = [
  {
    ...action(
      "find_files",
      "Find files",
      "Lists up to 100 matching files and a nextPageToken for another page.",
      [
        field("query", "Drive search query", {
          required: false,
          help: "Optional Drive query, for example name = 'report.csv'. Trashed files are excluded.",
        }),
        field("pageToken", "Page token", { required: false }),
      ],
      true,
    ),
    scopes: [DRIVE_READ],
  },
  {
    ...action(
      "get_file",
      "Get file details",
      "Reads file metadata.",
      [fileId],
      true,
    ),
    scopes: [DRIVE_READ],
  },
  {
    ...action(
      "download_file",
      "Download file",
      "Returns a stored file as Base64, up to 32 KiB. Native Google Docs require export and are not supported.",
      [fileId],
      true,
    ),
    scopes: [DRIVE_READ],
  },
  {
    ...action(
      "upload_file",
      "Upload file",
      "Creates a file from UTF-8 text or Base64 content, up to 32 KiB.",
      [
        field("name", "File name"),
        field("content", "File content", { type: "textarea", required: false }),
        field("encoding", "Content encoding", {
          type: "select",
          options: [
            { value: "utf8", label: "UTF-8 text" },
            { value: "base64", label: "Base64" },
          ],
        }),
        field("mimeType", "MIME type", {
          required: false,
          placeholder: "text/plain",
        }),
        field("parentId", "Folder ID", {
          required: false,
          help: "Leave blank for My Drive. A folder must be accessible to this app's drive.file grant.",
        }),
      ],
    ),
    scopes: [DRIVE_FILE],
  },
  {
    ...action(
      "quota",
      "Get storage quota",
      "Read Drive storage usage and capacity.",
      [],
      true,
    ),
    scopes: [DRIVE_READ],
  },
];
const validation: ActionValidation = {
  field(item, value) {
    if (["fileId", "parentId"].includes(item.key))
      return identifierErrors(item.label, value);
    if (value.length > (item.key === "content" ? 44000 : 2000))
      return [item.label + " is too long."];
    if (item.key === "mimeType" && !/^[\w.+-]+\/[\w.+-]+$/.test(value))
      return ["Enter a MIME type such as text/plain."];
    return [];
  },
  complete(event, raw) {
    const allowed = new Set([
      "event",
      "connectionId",
      ...event.fields.map((f) => f.key),
    ]);
    return Object.entries(raw).some(
      ([key, value]) => !allowed.has(key) || typeof value !== "string",
    )
      ? ["Use the action's text fields and save credentials in Connections."]
      : [];
  },
};
export const driveDefinition: ConnectorDefinition = {
  key: "google-drive",
  provider: "google",
  version: 1,
  name: "Google Drive",
  description: "Find files, read details, upload and download small files.",
  image: "google-drive",
  icon: { src: "/connectors/google-drive.png" },
  authType: "OAUTH2",
  oauthProvider: "google-drive",
  fields: [
    {
      key: "connectionId",
      label: "Google Drive connection",
      type: "connection",
      required: true,
    },
  ],
  accountFields: ["fileId", "parentId", "pageToken"],
  actions,
  validation,
  schema: eventSchema(actions, validation),
};
