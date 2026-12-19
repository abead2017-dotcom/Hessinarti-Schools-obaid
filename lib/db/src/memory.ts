import { getTableName, is, Param, SQL, StringChunk } from "drizzle-orm";
import type { PgTable } from "drizzle-orm/pg-core";

type Row = Record<string, any>;

const tables = new Map<string, Row[]>();
const sequences = new Map<string, number>();

function getRows(table: PgTable | string): Row[] {
  const name = typeof table === "string" ? table : getTableName(table);
  let rows = tables.get(name);
  if (!rows) {
    rows = [];
    tables.set(name, rows);
  }
  return rows;
}

function nextId(tableName: string): number {
  const next = (sequences.get(tableName) ?? 0) + 1;
  sequences.set(tableName, next);
  return next;
}

function isColumnLike(val: any): boolean {
  return Boolean(val && typeof val === "object" && typeof val.name === "string" && val.table);
}

function resolveColKey(col: any): string {
  // Drizzle row objects in JS use the schema property name (often camelCase).
  // In this project's schema, column .name matches the property name (e.g. openId, schoolSection).
  return col.name;
}

function getColumnValue(row: Row, col: any): any {
  const key = resolveColKey(col);
  const tableName = getTableName(col.table);
  if (`${tableName}.${key}` in row) return row[`${tableName}.${key}`];
  return row[key];
}

function likeMatch(value: unknown, pattern: string): boolean {
  if (value === null || value === undefined) return false;
  const escaped = pattern.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/%/g, ".*").replace(/_/g, ".");
  return new RegExp(`^${escaped}$`, "i").test(String(value));
}

function extractValue(token: any, row: Row): any {
  if (is(token, Param)) return token.value;
  if (isColumnLike(token)) return getColumnValue(row, token);
  if (is(token, SQL)) {
    // Handle `lower(col)` etc.
    const flat = flattenChunks(token);
    const text = flat.filter((t) => typeof t === "string").join("").toLowerCase().trim();
    const col = flat.find((t) => isColumnLike(t));
    if (col && text.includes("lower(")) {
      const v = getColumnValue(row, col);
      return v === null || v === undefined ? v : String(v).toLowerCase();
    }
    return evalCondition(token, row);
  }
  return token;
}

function flattenChunks(expr: SQL): any[] {
  const out: any[] = [];
  for (const chunk of expr.queryChunks) {
    if (is(chunk, StringChunk)) {
      out.push(chunk.value.join(""));
    } else {
      out.push(chunk);
    }
  }
  return out;
}

function evalCondition(expr: any, row: Row): boolean {
  if (!expr) return true;
  if (!is(expr, SQL)) return Boolean(expr);

  const chunks = flattenChunks(expr);
  // Strip outer empty strings and whitespace-only strings while preserving SQL structure
  const nonEmpty = chunks.filter((c) => !(typeof c === "string" && c.trim() === ""));

  // Check for top-level AND / OR combinators
  const hasAnd = chunks.some((c) => typeof c === "string" && /\band\b/i.test(c));
  const hasOr = chunks.some((c) => typeof c === "string" && /\bor\b/i.test(c));

  if ((hasAnd || hasOr) && nonEmpty.every((c) => is(c, SQL) || typeof c === "string")) {
    // Split on operator strings
    const sqlParts = nonEmpty.filter((c) => is(c, SQL));
    if (sqlParts.length >= 2) {
      if (hasOr && !hasAnd) {
        return sqlParts.some((part) => evalCondition(part, row));
      }
      return sqlParts.every((part) => evalCondition(part, row));
    }
  }

  // Handle single wrapped SQL
  if (nonEmpty.length === 1 && is(nonEmpty[0], SQL)) {
    return evalCondition(nonEmpty[0], row);
  }

  const opsText = chunks
    .filter((c) => typeof c === "string")
    .join(" ")
    .toLowerCase();

  // `is null` / `is not null`
  if (opsText.includes("is not null")) {
    const target = chunks.find((c) => isColumnLike(c));
    return target ? getColumnValue(row, target) !== null && getColumnValue(row, target) !== undefined : true;
  }
  if (opsText.includes("is null")) {
    const target = chunks.find((c) => isColumnLike(c));
    const v = target ? getColumnValue(row, target) : null;
    return v === null || v === undefined;
  }

  // Binary expressions: `left OP right`
  const operands = chunks.filter((c) => typeof c !== "string");
  if (operands.length >= 2) {
    const leftVal = extractValue(operands[0], row);

    if (/\bin\b/.test(opsText)) {
      const rightOperands = operands.slice(1).flatMap((o) => {
        const v = extractValue(o, row);
        return Array.isArray(v) ? v : [v];
      });
      return rightOperands.includes(leftVal);
    }

    const rightVal = extractValue(operands[1], row);

    if (opsText.includes("like")) return likeMatch(leftVal, String(rightVal ?? ""));
    if (opsText.includes("<>") || opsText.includes("!=")) return leftVal !== rightVal;
    if (opsText.includes("=")) return leftVal === rightVal;
    if (opsText.includes(">=")) return leftVal >= rightVal;
    if (opsText.includes("<=")) return leftVal <= rightVal;
    if (opsText.includes(">")) return leftVal > rightVal;
    if (opsText.includes("<")) return leftVal < rightVal;
  }

  return true;
}

function projectRow(row: Row, projection?: Record<string, any>): Row {
  if (!projection) return { ...row };
  const result: Row = {};
  for (const [alias, expr] of Object.entries(projection)) {
    if (isColumnLike(expr)) {
      result[alias] = getColumnValue(row, expr);
    } else if (is(expr, SQL) || is(expr, Param)) {
      result[alias] = extractValue(expr, row);
    } else {
      result[alias] = row[alias];
    }
  }
  return result;
}

function applyDefaults(tableName: string, values: Row): Row {
  const now = new Date();
  const row: Row = { ...values };
  if (row.id === undefined) row.id = nextId(tableName);
  if (tableName === "users") {
    row.role ??= "user";
    row.name ??= null;
    row.email ??= null;
    row.password ??= null;
    row.loginMethod ??= null;
    row.studentId ??= null;
    row.studentNumber ??= null;
    row.schoolSection ??= null;
    row.classLevel ??= null;
    row.createdAt ??= now;
    row.updatedAt ??= now;
    row.lastSignedIn ??= now;
  } else if (tableName === "notifications") {
    row.isRead ??= 0;
    row.recipientIds ??= null;
    row.schoolSection ??= null;
    row.createdAt ??= now;
  } else if (tableName === "assignmentSubmissions") {
    row.status ??= "submitted";
    row.score ??= null;
    row.feedback ??= null;
    row.submittedAt ??= now;
    row.gradedAt ??= null;
    row.updatedAt ??= now;
  } else if (tableName === "messages") {
    row.readAt ??= null;
    row.createdAt ??= now;
  } else {
    row.createdAt ??= now;
    row.updatedAt ??= now;
  }
  return row;
}

function sortRows(rows: Row[], orderExprs: any[]): Row[] {
  if (!orderExprs.length) return rows;
  return [...rows].sort((a, b) => {
    for (const expr of orderExprs) {
      let col: any;
      let descending = false;
      if (is(expr, SQL)) {
        const chunks = flattenChunks(expr);
        col = chunks.find((c) => isColumnLike(c));
        const text = chunks.filter((c) => typeof c === "string").join(" ").toLowerCase();
        descending = text.includes("desc");
      } else if (isColumnLike(expr)) {
        col = expr;
      }
      if (!col) continue;
      const av = getColumnValue(a, col);
      const bv = getColumnValue(b, col);
      if (av === bv) continue;
      if (av === null || av === undefined) return descending ? 1 : -1;
      if (bv === null || bv === undefined) return descending ? -1 : 1;
      const aCmp = av instanceof Date ? av.getTime() : av;
      const bCmp = bv instanceof Date ? bv.getTime() : bv;
      const diff = aCmp < bCmp ? -1 : 1;
      return descending ? -diff : diff;
    }
    return 0;
  });
}

function makeSelectBuilder(projection?: Record<string, any>) {
  let baseTable: PgTable | null = null;
  const joins: Array<{ table: PgTable; on: any }> = [];
  let whereExpr: any = null;
  let orderExprs: any[] = [];
  let limitCount: number | null = null;

  const execute = async (): Promise<Row[]> => {
    if (!baseTable) return [];
    const baseName = getTableName(baseTable);
    let combined: Row[] = getRows(baseName).map((r) => {
      const prefixed: Row = { ...r };
      for (const [k, v] of Object.entries(r)) prefixed[`${baseName}.${k}`] = v;
      return prefixed;
    });

    for (const join of joins) {
      const joinName = getTableName(join.table);
      const joinRows = getRows(joinName);
      const next: Row[] = [];
      for (const left of combined) {
        for (const right of joinRows) {
          const merged: Row = { ...left, ...right };
          for (const [k, v] of Object.entries(right)) merged[`${joinName}.${k}`] = v;
          if (evalCondition(join.on, merged)) next.push(merged);
        }
      }
      combined = next;
    }

    if (whereExpr) combined = combined.filter((r) => evalCondition(whereExpr, r));
    if (orderExprs.length) combined = sortRows(combined, orderExprs);
    if (limitCount !== null) combined = combined.slice(0, limitCount);
    return combined.map((r) => {
      if (projection) return projectRow(r, projection);
      // Strip synthetic table-prefixed keys when returning full row
      const clean: Row = {};
      for (const [k, v] of Object.entries(r)) {
        if (!k.includes(".")) clean[k] = v;
      }
      return clean;
    });
  };

  const builder: any = {
    from(table: PgTable) {
      baseTable = table;
      return builder;
    },
    innerJoin(table: PgTable, on: any) {
      joins.push({ table, on });
      return builder;
    },
    leftJoin(table: PgTable, on: any) {
      joins.push({ table, on });
      return builder;
    },
    where(expr: any) {
      whereExpr = expr;
      return builder;
    },
    orderBy(...exprs: any[]) {
      orderExprs = exprs;
      return builder;
    },
    limit(n: number) {
      limitCount = n;
      return builder;
    },
    then(resolve: any, reject: any) {
      return execute().then(resolve, reject);
    },
  };
  return builder;
}

function makeInsertBuilder(table: PgTable) {
  const tableName = getTableName(table);
  let inputValues: Row[] = [];
  let conflictTarget: any = null;
  let conflictSet: Row | null = null;
  let returnProjection: Record<string, any> | undefined;
  let wantsReturning = false;

  const execute = async (): Promise<Row[]> => {
    const rows = getRows(tableName);
    const affected: Row[] = [];
    const targetCols = conflictTarget
      ? (Array.isArray(conflictTarget) ? conflictTarget : [conflictTarget])
      : [];

    for (const raw of inputValues) {
      const candidate = applyDefaults(tableName, raw);
      if (conflictSet && targetCols.length) {
        const existing = rows.find((r) =>
          targetCols.every((c) => getColumnValue(r, c) === candidate[resolveColKey(c)]),
        );
        if (existing) {
          Object.assign(existing, conflictSet);
          affected.push(existing);
          continue;
        }
      }
      rows.push(candidate);
      affected.push(candidate);
    }

    if (wantsReturning) {
      return affected.map((r) => projectRow(r, returnProjection));
    }
    return affected;
  };

  const builder: any = {
    values(val: Row | Row[]) {
      inputValues = Array.isArray(val) ? val : [val];
      return builder;
    },
    onConflictDoUpdate(opts: { target: any; set: Row }) {
      conflictTarget = opts.target;
      conflictSet = opts.set;
      return builder;
    },
    returning(projection?: Record<string, any>) {
      wantsReturning = true;
      returnProjection = projection;
      return builder;
    },
    then(resolve: any, reject: any) {
      return execute().then(resolve, reject);
    },
  };
  return builder;
}

function makeUpdateBuilder(table: PgTable) {
  const tableName = getTableName(table);
  let patch: Row = {};
  let whereExpr: any = null;
  let returnProjection: Record<string, any> | undefined;
  let wantsReturning = false;

  const execute = async (): Promise<Row[]> => {
    const rows = getRows(tableName);
    const matched = rows.filter((r) => !whereExpr || evalCondition(whereExpr, r));
    for (const r of matched) {
      Object.assign(r, patch, { updatedAt: new Date() });
    }
    return wantsReturning ? matched.map((r) => projectRow(r, returnProjection)) : matched;
  };

  const builder: any = {
    set(values: Row) {
      patch = values;
      return builder;
    },
    where(expr: any) {
      whereExpr = expr;
      return builder;
    },
    returning(projection?: Record<string, any>) {
      wantsReturning = true;
      returnProjection = projection;
      return builder;
    },
    then(resolve: any, reject: any) {
      return execute().then(resolve, reject);
    },
  };
  return builder;
}

function makeDeleteBuilder(table: PgTable) {
  const tableName = getTableName(table);
  let whereExpr: any = null;

  const execute = async (): Promise<Row[]> => {
    const rows = getRows(tableName);
    const kept: Row[] = [];
    const removed: Row[] = [];
    for (const r of rows) {
      if (!whereExpr || evalCondition(whereExpr, r)) removed.push(r);
      else kept.push(r);
    }
    tables.set(tableName, kept);
    return removed;
  };

  const builder: any = {
    where(expr: any) {
      whereExpr = expr;
      return builder;
    },
    returning() {
      return builder;
    },
    then(resolve: any, reject: any) {
      return execute().then(resolve, reject);
    },
  };
  return builder;
}

export function createMemoryDb() {
  const memDb: any = {
    select: (projection?: Record<string, any>) => makeSelectBuilder(projection),
    insert: (table: PgTable) => makeInsertBuilder(table),
    update: (table: PgTable) => makeUpdateBuilder(table),
    delete: (table: PgTable) => makeDeleteBuilder(table),
    transaction: async <T>(fn: (tx: any) => Promise<T>): Promise<T> => fn(memDb),
  };
  return memDb;
}
