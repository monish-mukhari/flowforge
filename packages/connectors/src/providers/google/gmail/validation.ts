import type { ActionValidation } from "../../../types";
import { identifierErrors } from "../../../shared/validation";
export const gmailValidation: ActionValidation = {
  optionalField: (key, event, raw, rendered) =>
    key === "messageId" &&
    ["reply_to_email", "create_draft_reply"].includes(event.value) &&
    typeof raw.threadId === "string" &&
    (/^[A-Za-z0-9_-]{1,200}$/.test(raw.threadId) ||
      (!rendered && /\{[^{}]+\}/.test(raw.threadId))),
  field: (field, value) => {
    if (["messageId", "threadId"].includes(field.key))
      return identifierErrors(field.label, value);
    if (field.key !== "labelIds") return [];
    try {
      const ids = value.trim().startsWith("[")
        ? JSON.parse(value)
        : value
            .split(",")
            .map((item) => item.trim())
            .filter(Boolean);
      if (
        !Array.isArray(ids) ||
        !ids.length ||
        ids.length > 100 ||
        ids.some(
          (item) =>
            typeof item !== "string" || !/^[A-Za-z0-9_-]{1,200}$/.test(item),
        )
      )
        throw new Error();
      return [];
    } catch {
      return ["Choose at least one valid label."];
    }
  },
  complete: (event, raw) =>
    ["send_email", "find_or_send", "forward_email"].includes(event.value) &&
    !["to", "cc", "bcc"].some((key) => String(raw[key] ?? "").trim())
      ? ["Enter at least one recipient."]
      : [],
};
