import { Client } from "pg";
import { createConnection } from "mysql2/promise";
import { boundedJson } from "../../builtins/data-values";
import { tokenRuntime } from "../../shared/token-runtime";
import { databaseDefinitions, parseLogin } from "./definition";

type Engine = keyof typeof databaseDefinitions;
type Login = ReturnType<typeof parseLogin>;
type Query = { sql: string; params: string[] };
const timeout = 8000;

function queryFor(
  engine: Engine,
  op: string,
  fields: Record<string, string>,
): Query {
  const postgres = engine === "postgresql";
  if (op === "test") return { sql: "SELECT 1", params: [] };
  if (op === "tables") {
    const schema = postgres ? "'public'" : "DATABASE()";
    return {
      sql:
        "SELECT table_name FROM information_schema.tables WHERE table_schema = " +
        schema +
        " ORDER BY table_name LIMIT 50",
      params: [],
    };
  }
  // The shared schema validates both identifiers again after template expansion.
  // Bind the value separately even when it looks like an identifier.
  const { table, column, value } = fields;
  if (op !== "lookup" || !table || !column || value === undefined)
    throw new Error("Invalid lookup.");
  return {
    sql: postgres
      ? 'SELECT * FROM public."' +
        table +
        '" WHERE "' +
        column +
        '" = $1 LIMIT 25'
      : "SELECT /*+ MAX_EXECUTION_TIME(8000) */ * FROM `" +
        table +
        "` WHERE `" +
        column +
        "` = ? LIMIT 25",
    params: [value],
  };
}

async function postgresRows(login: Login, { sql, params }: Query) {
  const host = process.env.POSTGRES_CONNECTOR_HOST;
  if (!host || host.includes("/")) throw new Error("Missing PostgreSQL host.");
  const client = new Client({
    ...login,
    host,
    port: 5432,
    ssl: { rejectUnauthorized: true },
    connectionTimeoutMillis: timeout,
    statement_timeout: timeout,
    query_timeout: timeout,
    options: "-c default_transaction_read_only=on",
  });
  try {
    await client.connect();
    return (await client.query(sql, params)).rows;
  } finally {
    await client.end();
  }
}

async function mysqlRows(login: Login, { sql, params }: Query) {
  const host = process.env.MYSQL_CONNECTOR_HOST;
  if (!host) throw new Error("Missing MySQL host.");
  const client = await createConnection({
    ...login,
    host,
    port: 3306,
    connectTimeout: timeout,
    ssl: { rejectUnauthorized: true, verifyIdentity: true },
  });
  try {
    const [rows] = await client.execute({ sql, timeout }, params);
    return rows;
  } finally {
    client.destroy();
  }
}

function adapter<K extends Engine>(engine: K) {
  const read = engine === "postgresql" ? postgresRows : mysqlRows;
  const { credential, schema, actions, validation } =
    databaseDefinitions[engine];
  return tokenRuntime<K>(
    { key: engine, credential, schema, actions, validation },
    async ({ token, op, fields }) => {
      const items = await read(parseLogin(token), queryFor(engine, op, fields));
      if (op === "test") return { ok: true };
      if (!Array.isArray(items))
        throw new Error("Unexpected database response.");
      return JSON.parse(boundedJson({ items, count: items.length }));
    },
  );
}
export const databaseRuntimes = {
  postgresql: adapter("postgresql"),
  mysql: adapter("mysql"),
};
