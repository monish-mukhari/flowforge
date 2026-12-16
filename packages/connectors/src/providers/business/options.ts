import type { ConnectorRuntime } from "../../runtime-types";
import {
  unsupportedResource,
  ConnectorOptionsError,
} from "../../shared/options";
import { businessRequest, object } from "./http";
import { businessServices, type BusinessKey } from "./services";

type Picker = { resource: string; path: string; collection: string };
const pickers: Partial<Record<BusinessKey, Picker>> = {
  gitlab: {
    resource: "gitlab-projects",
    path: "projects?membership=true&per_page=50",
    collection: "items",
  },
  trello: {
    resource: "trello-boards",
    path: "members/me/boards?fields=name",
    collection: "items",
  },
  asana: {
    resource: "asana-workspaces",
    path: "workspaces?limit=50",
    collection: "data",
  },
  teams: {
    resource: "joined-teams",
    path: "me/joinedTeams",
    collection: "value",
  },
  supabase: {
    resource: "supabase-projects",
    path: "projects",
    collection: "items",
  },
  jira: {
    resource: "jira-sites",
    path: businessServices.jira.profile,
    collection: "items",
  },
};
export function businessOptions(key: BusinessKey): ConnectorRuntime["options"] {
  const picker = pickers[key];
  if (!picker) return undefined;
  return async (token, query) => {
    if (query.resource !== picker.resource) return unsupportedResource();
    try {
      const result = await businessRequest(key, token, picker.path);
      const records = result[picker.collection];
      if (!Array.isArray(records)) throw new Error();
      const options = records.slice(0, 100).flatMap((record) => {
        const item = object(record);
        const id = item.gid ?? item.id;
        const label = item.path_with_namespace ?? item.displayName ?? item.name;
        if (id == null || typeof label !== "string") return [];
        return [{ value: String(id), label }];
      });
      return { options, nextCursor: null };
    } catch {
      throw new ConnectorOptionsError(
        502,
        "OPTIONS_UNAVAILABLE",
        "Could not load these resources. Check access or enter an ID.",
      );
    }
  };
}
