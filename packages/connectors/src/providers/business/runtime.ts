import type { ConnectorRuntime, OAuthActionContext } from "../../runtime-types";
import { ProviderActionError } from "../../shared/http-client";
import { businessDefinitions } from "./definition";
import { businessRequest } from "./http";
import { businessOptions } from "./options";
import { handlers } from "./handlers";
import type { BusinessKey } from "./services";

function dispatch(
  key: BusinessKey,
  { metadata, signal, token }: OAuthActionContext,
  write: boolean,
) {
  const call = (
    route: string,
    method = "GET",
    body?: unknown,
    region?: string,
  ) =>
    businessRequest(key, token, route, { signal, method, body, write, region });
  return handlers[key]({
    operation: metadata.event!,
    fields: metadata,
    call,
    post: (route, body) => call(route, "POST", body),
  });
}

export const businessRuntimes: ConnectorRuntime[] = businessDefinitions.map(
  (def) => ({
    key: def.key,
    options: businessOptions(def.key),
    versions: {
      1: async (ctx) => {
        def.schema.parse(ctx.metadata);
        const event = def.actions.find(
          (action) => action.value === ctx.metadata.event,
        )!;
        const result = await dispatch(def.key, ctx, !event.readOnly);
        if (JSON.stringify(result).length > 64000)
          throw new ProviderActionError(
            "Response exceeds 64,000 characters.",
            event.readOnly
              ? "PROVIDER_RESPONSE_TOO_LARGE"
              : "PROVIDER_WRITE_UNCERTAIN",
          );
        return result;
      },
    },
  }),
);
