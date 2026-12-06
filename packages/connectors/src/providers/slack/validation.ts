import type { ActionValidation } from "../../types";
export const slackValidation: ActionValidation = {
  field: (field, value) =>
    field.key === "timestamp" && !/^\d+\.\d+$/.test(value)
      ? ["Choose a Slack message or enter its timestamp."]
      : [],
};
