import type { DatabaseSync } from "node:sqlite";
import type { Fetch } from "./http.js";

type Value = string | number | null;
export type Row = Record<string, Value>;
/** The same statement, with its parameters by name, against the binding, the REST API or a local file. */
export type Sql = (sql: string, params?: Row) => Promise<Row[]>;

/** D1 only takes parameters by position. */
export function positional(sql: string, params: Row): { sql: string; values: Value[] } {
  const names: string[] = [];
  const text = sql.replace(/:([a-z_]+)/g, (_, name: string) => {
    if (!Object.hasOwn(params, name)) throw new Error(`missing parameter: ${name}`);
    if (!names.includes(name)) names.push(name);
    return `?${names.indexOf(name) + 1}`;
  });
  return { sql: text, values: names.map((name) => params[name] ?? null) };
}

/** What is used of the binding of a Worker. */
export type D1 = {
  prepare(sql: string): { bind(...values: Value[]): { all(): Promise<{ results: Row[] }> } };
};

export const bindingSql =
  (db: D1): Sql =>
  async (sql, params = {}) => {
    const { sql: text, values } = positional(sql, params);
    return (
      await db
        .prepare(text)
        .bind(...values)
        .all()
    ).results;
  };

export type Cloud = { accountId: string; databaseId: string; apiToken: string };

/** The same database from the PC. */
export const restSql =
  (fetch: Fetch, { accountId, databaseId, apiToken }: Cloud): Sql =>
  async (sql, params = {}) => {
    const { sql: text, values } = positional(sql, params);
    const response = await fetch(
      `https://api.cloudflare.com/client/v4/accounts/${accountId}/d1/database/${databaseId}/query`,
      {
        method: "POST",
        headers: { authorization: `Bearer ${apiToken}`, "content-type": "application/json" },
        body: JSON.stringify({ sql: text, params: values }),
        signal: AbortSignal.timeout(30_000),
      },
    );
    const body = (await response.json()) as {
      success: boolean;
      errors?: { message: string }[];
      result?: { results: Row[] }[];
    };
    if (!body.success)
      throw new Error(`D1: ${body.errors?.map((e) => e.message).join("; ") ?? response.status}`);
    return body.result?.[0]?.results ?? [];
  };

/** The same tables in a file of the PC, while there is no Cloudflare account. */
export const fileSql =
  (db: DatabaseSync): Sql =>
  async (sql, params = {}) => {
    const { sql: text, values } = positional(sql, params);
    return db.prepare(text).all(...values) as Row[];
  };
