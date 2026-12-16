import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { databaseRuntimes } from "./execute";
import { databaseDefinitions } from "./definition";

const mocks = vi.hoisted(() => ({
  connect: vi.fn(),
  query: vi.fn(),
  execute: vi.fn(),
  close: vi.fn(),
}));
vi.mock("pg", () => ({
  Client: vi.fn(() => ({
    connect: mocks.connect,
    query: mocks.query,
    end: mocks.close,
  })),
}));
vi.mock("mysql2/promise", () => ({
  createConnection: vi.fn(async () => ({
    execute: mocks.execute,
    destroy: mocks.close,
  })),
}));

const token = JSON.stringify({
  user: "reader",
  password: "fixture-password",
  database: "example",
});
const value = "O'Brien";
beforeEach(() => {
  vi.stubEnv("POSTGRES_CONNECTOR_HOST", "postgres.example.com");
  vi.stubEnv("MYSQL_CONNECTOR_HOST", "mysql.example.com");
  mocks.query.mockResolvedValue({ rows: [{ id: 1 }] });
  mocks.execute.mockResolvedValue([[{ id: 1 }]]);
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.clearAllMocks();
});

for (const key of ["postgresql", "mysql"] as const) {
  const runtime = databaseRuntimes[key];
  const lookup = (table: string) =>
    runtime.versions[1]({
      actionMetadata: {
        event: "lookup",
        table: "{table}",
        column: "name",
        value,
        connectionId: "00000000-0000-4000-8000-000000000001",
      },
      runMetadata: { table },
      idempotencyKey: "fixture",
      parse: (raw) => (raw === "{table}" ? table : raw),
      connectionCredentials: async () => ({ token }),
    });
  it(key + " binds values separately and closes the connection", async () => {
    expect(await lookup("customers")).toEqual({ items: [{ id: 1 }], count: 1 });
    if (key === "postgresql")
      expect(mocks.query).toHaveBeenCalledWith(
        'SELECT * FROM public."customers" WHERE "name" = $1 LIMIT 25',
        [value],
      );
    else
      expect(mocks.execute).toHaveBeenCalledWith(
        expect.objectContaining({
          sql: expect.stringContaining("WHERE `name` = ? LIMIT 25"),
        }),
        [value],
      );
    expect(mocks.close).toHaveBeenCalledOnce();
  });
  it(
    key + " rejects host overrides and invalid rendered table names",
    async () => {
      expect(
        databaseDefinitions[key].credential.valid(
          JSON.stringify({ ...JSON.parse(token), host: "other" }),
        ),
      ).toBe(false);
      await expect(lookup("foo.bar")).rejects.toThrow();
      expect(mocks.query).not.toHaveBeenCalled();
      expect(mocks.execute).not.toHaveBeenCalled();
    },
  );
  it(key + " checks access and masks driver failures", async () => {
    await expect(runtime.test(token)).resolves.toEqual({ ok: true });
    const driver = key === "postgresql" ? mocks.query : mocks.execute;
    driver.mockRejectedValueOnce(new Error("fixture-password"));
    await expect(runtime.test(token)).rejects.toThrow(
      "could not return a valid response",
    );
    expect(mocks.close).toHaveBeenCalledTimes(2);
  });
}
