// The browser suite's only code that opens the test DB file directly, bypassing the app: it puts
// the schema into states the app's API cannot reach (a missing or drifted table) and reads table
// shapes and rows back for before / after comparisons (DEC-F019-2, DEC-F019-5). Test DB only.
//
// Contract shared by every function here: it takes no path — it opens the location `testDb.ts`
// defines (`testDbPath`), re-runs `assertTestDb()` first, does its work on one short-lived
// `node:sqlite` connection with a busy timeout, and closes that connection before returning or
// throwing. Every table / column / index name argument must match `[A-Za-z_][A-Za-z0-9_]*`;
// anything else is refused with a throw before the file is opened. The only statements used are
// `DROP TABLE`, `CREATE TABLE`, `ALTER TABLE … ADD COLUMN`, `CREATE INDEX`, `INSERT … SELECT`,
// `UPDATE`, reads, and (in a retype) the table's own stored index / trigger statements — never
// `ALTER TABLE … RENAME`. Foreign keys are not enforced on the tamper connection. Helpers act and
// read; they never assert an expected outcome (DEC-F017-6).

import { existsSync } from "node:fs";
import { DatabaseSync, type SQLInputValue, type SQLOutputValue } from "node:sqlite";
import { assertTestDb, testDbPath } from "./testDb.ts";

/**
 * One column's shape as SQLite reports it for the table (`PRAGMA table_info`): its name, its
 * declared type exactly as SQLite stores it, and whether it is declared NOT NULL.
 */
export interface TestDbColumn {
  name: string;
  type: string;
  notNull: boolean;
}

/** A value `updateTestDbRows` may write or match on: text, a number, or SQL NULL. */
export type TestDbValue = string | number | null;

/**
 * How long one call waits for the app's backend to release a lock on the file before SQLite
 * gives up with `SQLITE_BUSY`. The app writes in short transactions (WAL), so a few seconds is
 * ample; a test that hits this bound has a stuck backend, not a slow one.
 */
const BUSY_TIMEOUT_MS = 5_000;

/** The only identifier shape accepted (DEC-F019-2); it needs no escaping inside double quotes. */
const PLAIN_IDENTIFIER = /^[A-Za-z_][A-Za-z0-9_]*$/;

/**
 * Refuses anything that is not a plain SQL identifier. Every name reaches the SQL text only after
 * this check, which is what makes splicing it (double-quoted) safe.
 * @param value The candidate name.
 * @param what What the name is (e.g. `"table"`), for the message.
 * @returns `value`, unchanged.
 * @throws When `value` does not match `[A-Za-z_][A-Za-z0-9_]*`.
 */
function plainIdentifier(value: string, what: string): string {
  if (!PLAIN_IDENTIFIER.test(value)) {
    throw new Error(`Refusing ${what} name ${JSON.stringify(value)}: not a plain SQL identifier`);
  }
  return value;
}

/**
 * A plain identifier as a double-quoted SQL identifier (so a name that is also a keyword still
 * parses as a name).
 * @param identifier A name already checked by `plainIdentifier`.
 * @returns The quoted name.
 */
function quoted(identifier: string): string {
  return `"${identifier}"`;
}

/**
 * Runs `work` on one short-lived connection to the test DB and closes it, whatever happens.
 * Re-runs the test-DB guard and opens only `testDbPath` — there is no other path in this module.
 * @param work What to do on the open connection.
 * @returns What `work` returns.
 * @throws When the guard fails, the file does not exist, or `work` throws.
 */
function withTestDb<T>(work: (db: DatabaseSync) => T): T {
  assertTestDb();
  // Opening a missing file would create an empty database in its place, which the backend would
  // then find (or the next run would wipe) — refuse instead: the backend has not created it yet.
  if (!existsSync(testDbPath)) {
    throw new Error(`The test DB ${testDbPath} does not exist; start the suite's backend first`);
  }
  const db = new DatabaseSync(testDbPath, {
    timeout: BUSY_TIMEOUT_MS,
    // Snowflake ids exceed 2^53: integers come back as bigint, never as a lossy JS number.
    readBigInts: true,
    // `node:sqlite` enforces foreign keys by default (unlike the sqlite3 C default). Off here, so
    // dropping or re-creating a table never cascades into, or is refused by, its neighbours.
    enableForeignKeyConstraints: false,
  });
  try {
    return work(db);
  } finally {
    db.close();
  }
}

/**
 * Runs `work` inside one `BEGIN IMMEDIATE` transaction: committed when it returns, rolled back
 * when it throws, so a multi-statement tamper never leaves the file half-changed.
 * @param db The open connection.
 * @param work The statements to run.
 * @returns What `work` returns.
 * @throws What `work` throws, after the rollback.
 */
function inTransaction<T>(db: DatabaseSync, work: () => T): T {
  // IMMEDIATE takes the write lock up front (waiting out the busy timeout), so the app cannot
  // write between this call's reads and its writes.
  db.exec("BEGIN IMMEDIATE");
  let result: T;
  try {
    result = work();
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }
  db.exec("COMMIT");
  return result;
}

/**
 * A value to bind for a write or a match. An integral JS number is bound as a bigint so SQLite
 * stores it as INTEGER: `node:sqlite` binds every JS number as REAL, which a TEXT column would
 * keep as `"5.0"` rather than `"5"`.
 * @param value The caller's value.
 * @returns The value to bind.
 */
function toBound(value: TestDbValue): SQLInputValue {
  if (typeof value === "number" && Number.isSafeInteger(value)) {
    return BigInt(value);
  }
  return value;
}

/**
 * The text form of a value read with `readBigInts` (DEC-F019-5): integers via bigint (exact
 * beyond 2^53), reals via `String`, text as is, a blob as lower-case hex.
 * @param value The value as `node:sqlite` returned it.
 * @returns Its text form, or `null` for SQL NULL.
 */
function toText(value: SQLOutputValue): string | null {
  if (value === null) {
    return null;
  }
  if (typeof value === "string") {
    return value;
  }
  if (typeof value === "number" || typeof value === "bigint") {
    return value.toString();
  }
  return Buffer.from(value).toString("hex");
}

/**
 * Reads a table's columns on an open connection (`pragma_table_info`), in declaration order.
 * @param db The open connection.
 * @param table A plain identifier.
 * @returns The columns; empty when the table does not exist.
 */
function columnsOf(db: DatabaseSync, table: string): TestDbColumn[] {
  const rows = db
    .prepare('SELECT name, type, "notnull" AS not_null FROM pragma_table_info(?) ORDER BY cid')
    .all(table);
  return rows.map((row) => ({
    name: String(row.name),
    type: String(row.type),
    // `notnull` is 0 / 1, read as a bigint.
    notNull: Number(row.not_null) !== 0,
  }));
}

/**
 * Drops one table from the test DB (`DROP TABLE`). Foreign keys are not enforced on the tamper
 * connection, so the drop never cascades into other tables' rows.
 * @param table The table's name; a plain SQL identifier.
 * @throws When `table` is not a plain SQL identifier, the test-DB guard fails, or SQLite refuses
 *   the statement (e.g. the table does not exist).
 */
export function dropTestDbTable(table: string): void {
  const name = plainIdentifier(table, "table");
  withTestDb((db) => {
    db.exec(`DROP TABLE ${quoted(name)}`);
  });
}

/**
 * Adds one nullable column to a table (`ALTER TABLE … ADD COLUMN`), with no default.
 * @param table The table's name; a plain SQL identifier.
 * @param column The new column's name; a plain SQL identifier.
 * @param declaredType The column's declared type (e.g. `"TEXT"`); a plain SQL identifier.
 * @throws When any name is not a plain SQL identifier, the test-DB guard fails, or SQLite refuses
 *   the statement (e.g. the table is missing or already has that column).
 */
export function addTestDbColumn(table: string, column: string, declaredType: string): void {
  const tableName = plainIdentifier(table, "table");
  const columnName = plainIdentifier(column, "column");
  const type = plainIdentifier(declaredType, "declared type");
  withTestDb((db) => {
    // The type is spliced bare, not quoted: a quoted word would be read as a name, not a type.
    db.exec(`ALTER TABLE ${quoted(tableName)} ADD COLUMN ${quoted(columnName)} ${type}`);
  });
}

/**
 * Creates one explicit, non-unique index on a table (`CREATE INDEX`).
 * @param table The table's name; a plain SQL identifier.
 * @param indexName The index's name; a plain SQL identifier.
 * @param columns The indexed columns, in index order; each a plain SQL identifier, at least one.
 * @throws When any name is not a plain SQL identifier, `columns` is empty, the test-DB guard
 *   fails, or SQLite refuses the statement (e.g. the index name is taken).
 */
export function addTestDbIndex(table: string, indexName: string, columns: readonly string[]): void {
  const tableName = plainIdentifier(table, "table");
  const index = plainIdentifier(indexName, "index");
  if (columns.length === 0) {
    throw new Error(`Refusing index ${index} on ${tableName}: no columns given`);
  }
  const columnList = columns.map((column) => quoted(plainIdentifier(column, "column"))).join(", ");
  withTestDb((db) => {
    db.exec(`CREATE INDEX ${quoted(index)} ON ${quoted(tableName)} (${columnList})`);
  });
}

/** Words that end a column's type name in a column definition (the first constraint keyword). */
const COLUMN_CONSTRAINT_START =
  /^(?:CONSTRAINT|PRIMARY|NOT|NULL|UNIQUE|CHECK|DEFAULT|COLLATE|REFERENCES|GENERATED|AS)$/i;

/**
 * A definition's leading whitespace, its first name (double-quoted, backquoted, bracketed or
 * bare) and the rest of it.
 */
const DEFINITION_HEAD = /^(\s*)("(?:[^"]|"")*"|`[^`]*`|\[[^\]]*\]|[A-Za-z_][A-Za-z0-9_$]*)([\s\S]*)$/;

/** Words that open a table constraint rather than a column definition. */
const TABLE_CONSTRAINT_START = /^(?:CONSTRAINT|PRIMARY|UNIQUE|CHECK|FOREIGN)$/i;

/**
 * Splits the inside of a `CREATE TABLE (…)` into its comma-separated definitions, ignoring commas
 * nested in parentheses (`NUMERIC(10, 2)`, `UNIQUE (a, b)`) or inside quotes.
 * @param body The text between the statement's outer parentheses.
 * @returns The definitions, each with its surrounding whitespace kept.
 */
function splitDefinitions(body: string): string[] {
  const parts: string[] = [];
  let depth = 0;
  let closer: string | null = null;
  let start = 0;
  for (let i = 0; i < body.length; i += 1) {
    const char = body[i];
    if (closer !== null) {
      // A doubled quote inside a quoted run is an escaped quote and toggles twice — harmless.
      if (char === closer) {
        closer = null;
      }
      continue;
    }
    if (char === "'" || char === '"' || char === "`") {
      closer = char;
    } else if (char === "[") {
      closer = "]";
    } else if (char === "(") {
      depth += 1;
    } else if (char === ")") {
      depth -= 1;
    } else if (char === "," && depth === 0) {
      parts.push(body.slice(start, i));
      start = i + 1;
    }
  }
  parts.push(body.slice(start));
  return parts;
}

/**
 * Rewrites a table's stored `CREATE TABLE` statement so that one column carries another declared
 * type; every other character — other columns, constraints, formatting — is kept.
 * @param createSql The table's statement as `sqlite_master` stores it.
 * @param column The column to re-declare (a plain identifier, matched case-insensitively).
 * @param declaredType The new declared type (a plain identifier).
 * @returns The rewritten statement.
 * @throws When the statement has no column definition for `column`.
 */
function retypedCreateSql(createSql: string, column: string, declaredType: string): string {
  const open = createSql.indexOf("(");
  const close = createSql.lastIndexOf(")");
  if (open < 0 || close < open) {
    throw new Error(`Cannot read the column list of: ${createSql}`);
  }
  let found = false;
  const definitions = splitDefinitions(createSql.slice(open + 1, close)).map((definition) => {
    const match = DEFINITION_HEAD.exec(definition);
    if (match === null) {
      return definition;
    }
    const [, lead, rawName, rest] = match;
    const bare = /^[A-Za-z_]/.test(rawName);
    if (bare && TABLE_CONSTRAINT_START.test(rawName)) {
      return definition;
    }
    const name = bare ? rawName : rawName.slice(1, -1).replace(/""/g, '"');
    if (name.toLowerCase() !== column.toLowerCase()) {
      return definition;
    }
    found = true;
    // The old type is the run of words before the first constraint keyword, plus an optional
    // parenthesised size (`VARCHAR(20)`); whatever follows (NOT NULL, DEFAULT …) is kept as is.
    let cursor = 0;
    const word = /^\s*([A-Za-z_][A-Za-z0-9_]*)/;
    for (;;) {
      const next = word.exec(rest.slice(cursor));
      if (next === null || COLUMN_CONSTRAINT_START.test(next[1])) {
        break;
      }
      cursor += next[0].length;
    }
    const size = /^\s*\([^)]*\)/.exec(rest.slice(cursor));
    if (size !== null) {
      cursor += size[0].length;
    }
    const remainder = rest.slice(cursor);
    const constraints = remainder.trimStart();
    // Nothing after the type: keep the trailing whitespace (the formatting before the comma).
    return constraints === ""
      ? `${lead}${rawName} ${declaredType}${remainder}`
      : `${lead}${rawName} ${declaredType} ${constraints}`;
  });
  if (!found) {
    throw new Error(`No definition of column ${column} in: ${createSql}`);
  }
  return `${createSql.slice(0, open + 1)}${definitions.join(",")}${createSql.slice(close)}`;
}

/**
 * Re-declares one column of a table with another declared type, keeping every other column's
 * declaration, the table's constraints and every row as they were. Done without a rename: the rows
 * go to a scratch table, the table is dropped and re-created under its own name with only that
 * column's type changed, and the rows are copied back (DEC-F019-2). The table's explicit indexes
 * and triggers (which the drop removes) are re-created from their stored statements. All of it is
 * one transaction; on any failure nothing changes. Values are stored under the new type's
 * affinity (e.g. an INTEGER value becomes its text under `TEXT`).
 * @param table The table's name; a plain SQL identifier.
 * @param column The column to re-declare; a plain SQL identifier.
 * @param declaredType The column's new declared type (e.g. `"TEXT"`); a plain SQL identifier.
 * @throws When any name is not a plain SQL identifier, the test-DB guard fails, the table or the
 *   column does not exist, or SQLite refuses a statement.
 */
export function retypeTestDbColumn(table: string, column: string, declaredType: string): void {
  const tableName = plainIdentifier(table, "table");
  const columnName = plainIdentifier(column, "column");
  const type = plainIdentifier(declaredType, "declared type");
  withTestDb((db) => {
    inTransaction(db, () => {
      const columns = columnsOf(db, tableName);
      if (columns.length === 0) {
        throw new Error(`Table ${tableName} does not exist in the test DB`);
      }
      if (!columns.some((shape) => shape.name.toLowerCase() === columnName.toLowerCase())) {
        throw new Error(`Table ${tableName} has no column ${columnName}`);
      }
      const created = db
        .prepare("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = ?")
        .get(tableName);
      if (created === undefined || typeof created.sql !== "string") {
        throw new Error(`Table ${tableName} has no stored CREATE TABLE statement`);
      }
      const newSql = retypedCreateSql(created.sql, columnName, type);
      // Indexes and triggers die with the table; their stored statements re-create them. Implicit
      // (PRIMARY KEY / UNIQUE) indexes have no statement and come back with the table itself.
      const companions = db
        .prepare(
          "SELECT sql FROM sqlite_master WHERE tbl_name = ? AND type IN ('index', 'trigger') " +
            "AND sql IS NOT NULL ORDER BY rowid",
        )
        .all(tableName)
        .map((row) => String(row.sql));

      const scratch = quoted(`_tamper_scratch_${tableName}`);
      const target = quoted(tableName);
      const columnList = columns.map((shape) => quoted(shape.name)).join(", ");
      // The scratch columns are untyped (no affinity), so every value is held exactly as stored;
      // `ORDER BY rowid` both ways keeps the rows' storage order (DEC-F019-5 reads by rowid).
      db.exec(`CREATE TABLE ${scratch} (${columnList})`);
      db.exec(
        `INSERT INTO ${scratch} (${columnList}) SELECT ${columnList} FROM ${target} ORDER BY rowid`,
      );
      db.exec(`DROP TABLE ${target}`);
      db.exec(newSql);
      db.exec(
        `INSERT INTO ${target} (${columnList}) SELECT ${columnList} FROM ${scratch} ORDER BY rowid`,
      );
      db.exec(`DROP TABLE ${scratch}`);
      for (const sql of companions) {
        db.exec(sql);
      }
    });
  });
}

/**
 * Updates the rows of a table whose columns equal every given condition (`UPDATE … SET … WHERE`).
 * Values are bound as parameters, never spliced into the SQL. A `null` condition matches SQL NULL
 * (the comparison is `IS`, not `=`). An integral number is written as an INTEGER.
 * @param table The table's name; a plain SQL identifier.
 * @param set Column → new value; at least one entry. Keys are plain SQL identifiers.
 * @param where Column → value each matching row's column must equal; keys are plain SQL
 *   identifiers. An empty record matches every row.
 * @returns How many rows changed.
 * @throws When any name is not a plain SQL identifier, `set` is empty, the test-DB guard fails, or
 *   SQLite refuses the statement.
 */
export function updateTestDbRows(
  table: string,
  set: Readonly<Record<string, TestDbValue>>,
  where: Readonly<Record<string, TestDbValue>>,
): number {
  const tableName = plainIdentifier(table, "table");
  const assignments = Object.entries(set);
  if (assignments.length === 0) {
    throw new Error(`Refusing an update of ${tableName} with nothing to set`);
  }
  const conditions = Object.entries(where);
  const setSql = assignments
    .map(([column]) => `${quoted(plainIdentifier(column, "column"))} = ?`)
    .join(", ");
  // `IS` rather than `=`: equal for values, and also true for NULL IS NULL, so a `null`
  // condition finds the rows whose column is NULL instead of none.
  const whereSql =
    conditions.length === 0
      ? ""
      : ` WHERE ${conditions
          .map(([column]) => `${quoted(plainIdentifier(column, "column"))} IS ?`)
          .join(" AND ")}`;
  const values = [...assignments, ...conditions].map(([, value]) => toBound(value));
  return withTestDb((db) => {
    const statement = db.prepare(`UPDATE ${quoted(tableName)} SET ${setSql}${whereSql}`);
    const result = statement.run(...values);
    return Number(result.changes);
  });
}

/**
 * Reads a table's columns, in declaration order.
 * @param table The table's name; a plain SQL identifier.
 * @returns Each column's shape; an empty list when the table does not exist.
 * @throws When `table` is not a plain SQL identifier or the test-DB guard fails.
 */
export function readTestDbColumns(table: string): TestDbColumn[] {
  const tableName = plainIdentifier(table, "table");
  return withTestDb((db) => columnsOf(db, tableName));
}

/**
 * Reads the names of a table's explicit indexes — those made by `CREATE INDEX`, not the implicit
 * ones SQLite makes for PRIMARY KEY / UNIQUE constraints.
 * @param table The table's name; a plain SQL identifier.
 * @returns The index names, sorted; empty when there are none or the table does not exist.
 * @throws When `table` is not a plain SQL identifier or the test-DB guard fails.
 */
export function readTestDbIndexes(table: string): string[] {
  const tableName = plainIdentifier(table, "table");
  return withTestDb((db) =>
    db
      // origin 'c' = made by CREATE INDEX; 'pk' / 'u' are the implicit constraint indexes.
      .prepare("SELECT name FROM pragma_index_list(?) WHERE origin = 'c'")
      .all(tableName)
      .map((row) => String(row.name))
      .sort(),
  );
}

/**
 * Reads the names of every ordinary table in the test DB (`sqlite_master` entries of type
 * `table`, virtual tables excluded), including leftover scratch tables such as `_alembic_tmp_*`
 * and the shadow tables behind virtual tables.
 * @returns The table names, sorted.
 * @throws When the test-DB guard fails.
 */
export function readTestDbTableNames(): string[] {
  return withTestDb((db) =>
    db
      // `sqlite_master` lists a virtual table as type 'table' too; its statement tells it apart.
      .prepare(
        "SELECT name FROM sqlite_master WHERE type = 'table' " +
          "AND (sql IS NULL OR sql NOT LIKE 'CREATE VIRTUAL TABLE%')",
      )
      .all()
      .map((row) => String(row.name))
      .sort(),
  );
}

/**
 * Reads every row of a table, in storage (rowid) order. Each value is its text form — numbers
 * included, so snowflake ids beyond 2^53 survive exactly — or `null` for SQL NULL (DEC-F019-5).
 * Integers read as their decimal digits, reals as JS `String` renders them, blobs as hex.
 * @param table The table's name; a plain SQL identifier.
 * @returns One record per row, column name → text value or `null`.
 * @throws When `table` is not a plain SQL identifier, the test-DB guard fails, or the table does
 *   not exist.
 */
export function readTestDbRows(table: string): Array<Record<string, string | null>> {
  const tableName = plainIdentifier(table, "table");
  return withTestDb((db) =>
    db
      .prepare(`SELECT * FROM ${quoted(tableName)} ORDER BY rowid`)
      .all()
      .map((row) => {
        const record: Record<string, string | null> = {};
        for (const [column, value] of Object.entries(row)) {
          record[column] = toText(value);
        }
        return record;
      }),
  );
}
