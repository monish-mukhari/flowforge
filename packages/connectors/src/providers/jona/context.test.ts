import { expect, it, vi } from "vitest";
import { prepareTask } from "./context";
const context = () => ({
  actionMetadata: {},
  idempotencyKey: "fixture",
  runMetadata: {},
  parse: (text: string) => text,
  connectionCredentials: vi.fn(),
  dataStore: vi.fn().mockResolvedValue({ value: "prior" }),
});
it("checks structured keys before updating memory", async () => {
  const ctx = context();
  const task = await prepareTask(ctx, {
    input: "invoice",
    instructions: "Extract",
    memoryKey: "k",
    responseFields: "amount,due",
  });
  expect(JSON.parse(task.input)).toEqual({
    input: "invoice",
    previous: "prior",
  });
  await expect(task.complete('{"amount":2}')).rejects.toThrow("fields");
  expect(ctx.dataStore).toHaveBeenCalledTimes(1);
  expect(await task.complete('{"amount":2,"due":null}')).toMatchObject({
    data: { amount: 2, due: null },
  });
  expect(ctx.dataStore).toHaveBeenLastCalledWith(
    expect.objectContaining({ op: "set", key: "k", namespace: "jona-memory" }),
  );
});
it("restricts model tools to operations on selected input", async () => {
  const task = await prepareTask(context(), {
    input: "[2,3]",
    instructions: "Add",
    tool: "auto",
  });
  expect(await task.complete('{"tool":"sum","text":"ok"}')).toMatchObject({
    tool: { name: "sum", sum: 5 },
  });
  await expect(task.complete('{"tool":"other","text":"x"}')).rejects.toThrow();
});
