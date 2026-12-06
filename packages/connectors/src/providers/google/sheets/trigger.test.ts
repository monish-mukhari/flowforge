import { afterEach, describe, expect, it, vi } from "vitest";
import { SHEETS_TRIGGERS, sheetsTriggerSchema } from "./trigger-definition";
import { sheetsBaseline, sheetsDelta, sheetsPreview } from "./trigger";
const configuration = (event = "new_or_updated_row", extra = {}) => ({
  event,
  connectionId: "00000000-0000-4000-8000-000000000001",
  spreadsheetId: "sheet1",
  sheetId: "7",
  ...extra,
});
function fixture() {
  let rows: (string | number)[][] = [
    ["Name", "Status"],
    ["Ada", "New"],
  ];
  let sheets = [{ properties: { sheetId: 7, title: "Orders" } }];
  let files = [{ id: "sheet1", name: "Orders" }];
  let fail = false;
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: URL) => {
      if (fail)
        return new Response("private provider failure", { status: 503 });
      const url = new URL(String(input));
      if (url.hostname === "www.googleapis.com")
        return Response.json({ files });
      if (url.pathname.includes("/values/"))
        return Response.json({ values: rows });
      return Response.json({ spreadsheetId: "sheet1", sheets });
    }),
  );
  return {
    rows: (value: typeof rows) => {
      rows = value;
    },
    sheets: (value: typeof sheets) => {
      sheets = value;
    },
    files: (value: typeof files) => {
      files = value;
    },
    fail: () => {
      fail = true;
    },
  };
}
afterEach(() => vi.unstubAllGlobals());
describe("Google Sheets triggers", () => {
  it("requires a spreadsheet/worksheet only for the appropriate events", () => {
    const account = { connectionId: crypto.randomUUID() };
    expect(
      sheetsTriggerSchema.safeParse({ ...account, event: "new_spreadsheet" })
        .success,
    ).toBe(true);
    expect(
      sheetsTriggerSchema.safeParse({
        ...account,
        event: "new_worksheet",
        spreadsheetId: "sheet1",
      }).success,
    ).toBe(true);
    expect(
      sheetsTriggerSchema.safeParse({
        ...account,
        event: "new_row",
        spreadsheetId: "sheet1",
      }).success,
    ).toBe(false);
  });
  it.each(SHEETS_TRIGGERS.map((event) => event.value))(
    "previews %s without advancing its published state",
    async (event) => {
      fixture();
      expect(
        (await sheetsPreview("fixture-token", configuration(event))).length,
      ).toBeGreaterThan(0);
    },
  );
  it("establishes a baseline and emits only appended rows for New Row", async () => {
    const data = fixture(),
      config = configuration("new_row"),
      baseline = await sheetsBaseline("fixture-token", config);
    expect(
      (await sheetsDelta("fixture-token", config, baseline)).records,
    ).toHaveLength(0);
    data.rows([
      ["Name", "Status"],
      ["Ada changed", "New"],
      ["Grace", "New"],
    ]);
    const delta = await sheetsDelta("fixture-token", config, baseline);
    expect(delta.records).toHaveLength(1);
    expect(delta.records[0]!.data.row).toBe(3);
  });
  it("emits edits and later reversions as distinct changes", async () => {
    const data = fixture(),
      config = configuration(),
      baseline = await sheetsBaseline("fixture-token", config);
    data.rows([
      ["Name", "Status"],
      ["Ada", "Done"],
    ]);
    const changed = await sheetsDelta("fixture-token", config, baseline);
    expect(changed.records).toHaveLength(1);
    data.rows([
      ["Name", "Status"],
      ["Ada", "New"],
    ]);
    const reversed = await sheetsDelta(
      "fixture-token",
      config,
      changed.checkpoint,
    );
    expect(reversed.records).toHaveLength(1);
    expect(reversed.records[0]!.identity).not.toBe(
      changed.records[0]!.identity,
    );
  });
  it("does not count new rows as updates in Updated Row", async () => {
    const data = fixture(),
      config = configuration("updated_row"),
      baseline = await sheetsBaseline("fixture-token", config);
    data.rows([
      ["Name", "Status"],
      ["Ada", "New"],
      ["Grace", "New"],
    ]);
    expect(
      (await sheetsDelta("fixture-token", config, baseline)).records,
    ).toHaveLength(0);
  });
  it("watches a selected column instead of unrelated cell changes", async () => {
    const data = fixture(),
      config = configuration("new_or_updated_row", { watchColumn: "1" }),
      baseline = await sheetsBaseline("fixture-token", config);
    data.rows([
      ["Name", "Status"],
      ["Ada changed", "New"],
    ]);
    expect(
      (await sheetsDelta("fixture-token", config, baseline)).records,
    ).toHaveLength(0);
  });
  it("emits newly added worksheets and spreadsheets", async () => {
    const data = fixture(),
      sheetsConfig = configuration("new_worksheet"),
      filesConfig = configuration("new_spreadsheet");
    const sheets = await sheetsBaseline("fixture-token", sheetsConfig),
      files = await sheetsBaseline("fixture-token", filesConfig);
    data.sheets([
      { properties: { sheetId: 7, title: "Orders" } },
      { properties: { sheetId: 8, title: "Invoices" } },
    ]);
    data.files([
      { id: "sheet1", name: "Orders" },
      { id: "sheet2", name: "New" },
    ]);
    expect(
      (await sheetsDelta("fixture-token", sheetsConfig, sheets)).records[0]!
        .data.sheetId,
    ).toBe("8");
    expect(
      (await sheetsDelta("fixture-token", filesConfig, files)).records[0]!.data
        .spreadsheetId,
    ).toBe("sheet2");
  });
  it("drains a backlog from its saved pending records before fetching again", async () => {
    const data = fixture(),
      config = configuration(),
      baseline = await sheetsBaseline("fixture-token", config);
    data.rows([
      ["Name", "Status"],
      ...Array.from({ length: 60 }, (_, index) => [`Person ${index}`, "New"]),
    ]);
    const first = await sheetsDelta("fixture-token", config, baseline);
    expect(first.records).toHaveLength(25);
    expect(first.checkpoint.pending).toHaveLength(35);
    data.fail();
    const second = await sheetsDelta("fixture-token", config, first.checkpoint);
    expect(second.records).toHaveLength(25);
    expect(second.checkpoint.pending).toHaveLength(10);
    const third = await sheetsDelta("fixture-token", config, second.checkpoint);
    expect(third.records).toHaveLength(10);
    expect(
      new Set(
        [...first.records, ...second.records, ...third.records].map(
          (item) => item.identity,
        ),
      ).size,
    ).toBe(60);
  });
  it("does not mutate a checkpoint when the provider fails", async () => {
    const data = fixture(),
      config = configuration(),
      baseline = await sheetsBaseline("fixture-token", config),
      original = structuredClone(baseline);
    data.fail();
    await expect(
      sheetsDelta("fixture-token", config, baseline),
    ).rejects.toThrow();
    expect(baseline).toEqual(original);
  });
});
