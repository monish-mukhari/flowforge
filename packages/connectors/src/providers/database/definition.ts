import { z } from "zod";
import { action, tokenDefinition } from "../../shared/token-definition";
import { field } from "../../shared/fields";

const identifier = /^[A-Za-z_][A-Za-z0-9_]{0,62}$/;
const loginSchema = z
  .object({
    user: z.string().trim().min(1).max(128),
    password: z.string().min(1).max(1024),
    database: z.string().regex(identifier),
  })
  .strict();

export function parseLogin(raw: string) {
  try {
    return loginSchema.parse(JSON.parse(raw));
  } catch {
    throw new Error("Invalid database credentials.");
  }
}

function database<K extends "postgresql" | "mysql">(key: K, name: string) {
  const definition = tokenDefinition({
    key,
    name,
    description:
      "List tables or look up matching rows on the configured server.",
    credential: {
      label: name + " login",
      help: "Use a dedicated read-only account on the administrator-configured host. TLS is required.",
      valid(raw) {
        try {
          parseLogin(raw);
          return true;
        } catch {
          return false;
        }
      },
    },
    actions: [
      action(
        "tables",
        "List tables",
        "List up to 50 accessible tables.",
        [],
        true,
      ),
      action(
        "lookup",
        "Look up rows",
        "Read up to 25 matching rows from a table.",
        [
          field(
            "table",
            "Table name" + (key === "postgresql" ? " (public schema)" : ""),
          ),
          field("column", "Match column"),
          field("value", "Exact value"),
        ],
        true,
      ),
    ],
    validateField(item, value) {
      if (["table", "column"].includes(item.key) && !identifier.test(value))
        return ["Use a simple SQL identifier of up to 63 characters."];
      return [];
    },
  });
  return { ...definition, icon: { ...definition.icon, monochrome: false } };
}

export const databaseDefinitions = {
  postgresql: database("postgresql", "PostgreSQL"),
  mysql: database("mysql", "MySQL"),
};
