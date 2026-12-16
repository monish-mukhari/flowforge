import { afterEach, expect, it, vi } from "vitest";
import { bindEndpoint, verifyEndpoint } from "./token-runtimes";

afterEach(() => {
  vi.unstubAllEnvs();
});
it.each([
  ["mysql", "MYSQL_CONNECTOR_HOST"],
  ["postgresql", "POSTGRES_CONNECTOR_HOST"],
  ["qdrant", "QDRANT_CLOUD_URL"],
] as const)(
  "requires reconnection after changing the %s destination",
  (app, variable) => {
    vi.stubEnv(variable, "original.example");
    const credentials = bindEndpoint(app, { token: "fixture" });
    expect(() => verifyEndpoint(app, credentials)).not.toThrow();
    expect(() => verifyEndpoint(app, { token: "fixture" })).toThrow(
      "Reconnect",
    );
    vi.stubEnv(variable, "new.example");
    expect(() => verifyEndpoint(app, credentials)).toThrow("Reconnect");
    vi.stubEnv(variable, "");
    expect(() => verifyEndpoint(app, credentials)).toThrow("Reconnect");
  },
);
