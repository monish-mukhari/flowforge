import { describe, expect, it } from "vitest";
import {
  actionSetupErrors,
  invalidateActionReviews,
  signature,
  wizardProgress,
} from "./step-wizard";
import { validateAction } from "./builder-validation";
const app = (id: string) => ({ id, name: id, image: "" });
describe("sequential step configuration", () => {
  it("clears downstream verification when an upstream action is retested", () => {
    const reviewed = {
      setup: "s",
      configure: "c",
      reviewed: "c",
      outcome: "passed" as const,
      output: { text: "old" },
      runId: "old-run",
    };
    const records = {
      trigger: reviewed,
      "action:1": reviewed,
      "action:2": reviewed,
      "action:3": reviewed,
    };
    const next = invalidateActionReviews(records, [2, 3]);
    expect(next["action:1"]).toBe(reviewed);
    expect(next.trigger).toBe(reviewed);
    for (const key of ["action:2", "action:3"]) {
      expect(next[key]).toMatchObject({ setup: "s", configure: "c" });
      expect(next[key]?.reviewed).toBeUndefined();
      expect(next[key]?.outcome).toBeUndefined();
      expect(next[key]?.output).toBeUndefined();
      expect(next[key]?.runId).toBeUndefined();
    }
    expect(records["action:2"].output).toEqual({ text: "old" });
  });
  it("locks Configure and Test until Setup is confirmed", () => {
    expect(
      wizardProgress({ stage: "test", configure: "c" }, "s", "c", [], []),
    ).toMatchObject({
      setupDone: false,
      configureDone: false,
      stage: "setup",
      complete: false,
    });
  });
  it("requires valid configuration before opening Test", () => {
    expect(
      wizardProgress(
        { stage: "test", setup: "s", configure: "c" },
        "s",
        "c",
        [],
        ["Recipient required"],
      ),
    ).toMatchObject({ stage: "configure", configureDone: false });
  });
  it("invalidates stale account, field, and upstream sample results", () => {
    const record = {
      stage: "test" as const,
      setup: "s",
      configure: "c",
      reviewed: "c",
      outcome: "passed" as const,
    };
    expect(wizardProgress(record, "new-account", "c", [], []).stage).toBe(
      "setup",
    );
    expect(wizardProgress(record, "s", "new-input", [], []).complete).toBe(
      false,
    );
    expect(signature([{ amount: 1 }, "output"])).not.toBe(
      signature([{ amount: 2 }, "output"]),
    );
  });
  it("supports Setup → Test for a webhook without configuration fields", () => {
    expect(
      wizardProgress({ setup: "s", stage: "test" }, "s", "c", [], [], false),
    ).toMatchObject({ stage: "test", configureDone: true, complete: false });
  });
  it("keeps explicit skips distinct from successful tests", () => {
    const skipped = {
      setup: "s",
      configure: "c",
      reviewed: "c",
      outcome: "skipped" as const,
    };
    expect(wizardProgress(skipped, "s", "c", [], []).complete).toBe(true);
    expect(skipped.outcome).not.toBe("passed");
  });
  it("requires app-compatible accounts and a Solana wallet", () => {
    expect(actionSetupErrors("slack", {}, [], null)).toHaveLength(1);
    expect(actionSetupErrors("solana", {}, [], null)).toHaveLength(1);
    expect(actionSetupErrors("email", {}, [], null)).toEqual([]);
    expect(
      actionSetupErrors(
        "http",
        { connectionId: "other" },
        [{ id: "other", connectorKey: "slack", status: "ACTIVE" }],
        null,
      ),
    ).toHaveLength(1);
    expect(actionSetupErrors("ai", { tier: "byok" }, [], null)).toHaveLength(1);
    expect(
      actionSetupErrors(
        "slack",
        { connectionId: "broken" },
        [{ id: "broken", connectorKey: "slack", status: "ERROR" }],
        null,
      ),
    ).toHaveLength(1);
  });
  it("rejects malformed HTTP headers and spreadsheet rows before Test", () => {
    expect(
      validateAction({
        app: app("http"),
        metadata: {
          method: "POST",
          url: "https://example.com",
          headers: "{bad}",
        },
      }),
    ).toContain("HTTP headers must be valid JSON.");
    expect(
      validateAction({
        app: app("google-sheets"),
        metadata: {
          connectionId: "key",
          spreadsheetId: "sheet",
          range: "A:Z",
          values: "{}",
        },
      }),
    ).toContain("Row values must be a valid JSON array (maximum 500 items).");
  });
});
