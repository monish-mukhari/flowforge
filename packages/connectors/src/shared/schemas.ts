import { z } from "zod";
export const template = z.string().trim().min(1).max(100_000);
export const connectionId = z.string().uuid();
export const optionalConnectionId = z.preprocess(
  (value) => (value === "" ? undefined : value),
  connectionId.optional(),
);
