import { z } from "zod";
export const identifier = (raw: string) =>
  z
    .string()
    .regex(/^[A-Za-z0-9_-]{1,512}$/)
    .parse(raw);
export const integer = (raw: string, minimum = 0) =>
  z.coerce.number().int().min(minimum).max(1000000).parse(raw);
