import { expect, it, vi, afterEach } from "vitest";
import { integrationRuntimeFor } from "../../runtime";
import { businessDefinitions } from "./definition";
import { businessServices, type BusinessKey } from "./services";
import { grantRequest } from "./grants";
import { accountProfile } from "./http";
const fixture: Record<string, string> = {
  email: "test@example.invalid",
  phone: "14155550100",
  json: '{"name":"Test"}',
  row: "[1,2]",
};
const transport = vi.fn();
afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.resetAllMocks();
});
for (const def of businessDefinitions) {
  for (const action of def.actions!) {
    it(def.name + " / " + action.label, async () => {
      vi.stubGlobal("fetch", transport);
      vi.stubEnv("SHOPIFY_SHOP", "fixture.myshopify.com");
      vi.stubEnv("WOOCOMMERCE_STORE_URL", "https://store.example.invalid");
      transport.mockImplementation(() =>
        Promise.resolve(
          Response.json({
            data: {},
            id: "test",
            dc: "us12",
            resource: { uri: "https://api.calendly.com/users/123" },
          }),
        ),
      );
      const metadata = {
        connectionId: "00000000-0000-4000-8000-000000000001",
        event: action.value,
        ...Object.fromEntries(
          action.fields.map((f) => [f.key, fixture[f.key] ?? "fixture"]),
        ),
      };
      const store =
        def.key === "shopify"
          ? "https://fixture.myshopify.com/admin/api/2026-04/"
          : def.key === "woocommerce"
            ? "https://store.example.invalid/wp-json/wc/v3/"
            : "";
      const token =
        store || def.key === "trello"
          ? JSON.stringify({
              base: store,
              appKey: "app",
              grant: "fixture-token",
            })
          : "fixture-token";
      await integrationRuntimeFor(def.key)!.execute({
        token,
        metadata,
        idempotencyKey: "fixture",
      });
      const [url, options] = transport.mock.calls.at(-1)!;
      expect(String(url)).not.toContain("fixture-token");
      expect(
        String(url).startsWith(
          store ||
            (def.key === "mailchimp"
              ? "https://us12.api.mailchimp.com/"
              : businessServices[def.key as BusinessKey].api),
        ),
      ).toBe(true);
      expect(
        options.headers.authorization ??
          options.headers["X-Shopify-Access-Token"],
      ).toContain("fixture-token");
      expect(options.redirect).toBe("error");
      if (!action.readOnly) expect(["POST", "PATCH"]).toContain(options.method);
    });
  }
}
it("refreshes Airtable with Basic authorization and an isolated form body", () => {
  const request = grantRequest(
    "airtable",
    { clientId: "test", clientSecret: "private" },
    { refresh_token: "refresh" },
  );
  expect(request.headers.authorization).toMatch(/^Basic /);
  expect(String(request.body)).not.toContain("private");
});
it("does not follow a provider-supplied host", async () => {
  vi.stubGlobal("fetch", transport);
  transport.mockResolvedValueOnce(Response.json({ dc: "us1.other.invalid" }));
  await expect(
    integrationRuntimeFor("mailchimp")!.execute({
      token: "fixture",
      metadata: {
        event: "audiences",
        connectionId: "00000000-0000-4000-8000-000000000001",
      },
      idempotencyKey: "a",
    }),
  ).rejects.toThrow("region");
  expect(transport).toHaveBeenCalledTimes(1);
});
it("uses the Asana gid and does not expose provider errors on uncertain writes", async () => {
  vi.stubGlobal("fetch", transport);
  transport
    .mockResolvedValueOnce(
      Response.json({ data: { gid: "123", name: "Test" } }),
    )
    .mockRejectedValueOnce(new Error("secret"));
  expect(await accountProfile("asana", "test")).toEqual({
    id: "123",
    name: "Test",
  });
  await expect(
    integrationRuntimeFor("asana")!.execute({
      token: "fixture",
      metadata: {
        event: "create",
        workspaceId: "123",
        name: "test",
        connectionId: "00000000-0000-4000-8000-000000000001",
      },
      idempotencyKey: "a",
    }),
  ).rejects.toMatchObject({ code: "PROVIDER_WRITE_UNCERTAIN" });
});

it("binds resource pickers to a provider and returns only identifiers and labels", async () => {
  vi.stubGlobal("fetch", transport);
  transport.mockResolvedValueOnce(
    Response.json([
      { id: 23, path_with_namespace: "team/project", other: "private" },
    ]),
  );
  const picker = integrationRuntimeFor("gitlab")!.options!;
  await expect(
    picker("fixture", { resource: "asana-workspaces" }),
  ).rejects.toThrow();
  expect(transport).not.toHaveBeenCalled();
  expect(await picker("fixture", { resource: "gitlab-projects" })).toEqual({
    options: [{ label: "team/project", value: "23" }],
    nextCursor: null,
  });
});
