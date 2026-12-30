import fs from "fs";
import path from "path";
import { DatabaseSync } from "node:sqlite";
import { listLakeTables, getLakeTable } from "./localLake";

const DATA_DIR = path.join(process.cwd(), "data");
if (!fs.existsSync(DATA_DIR)) {
  fs.mkdirSync(DATA_DIR, { recursive: true });
}

const LAKE_SQL_PATH = path.join(DATA_DIR, "lake_sql.sqlite");
const sqlDb = new DatabaseSync(LAKE_SQL_PATH);
sqlDb.exec("PRAGMA journal_mode = WAL;");

export interface SyncedSqlTable {
  sqlTableName: string;
  layer: string;
  id: string;
  rowCount: number;
  columns: Array<{ name: string; type: string }>;
}

export interface SqlQueryResult {
  ok: boolean;
  sql: string;
  columns: string[];
  rows: Record<string, any>[];
  rowCount: number;
  truncated: boolean;
  executionMs: number;
  error?: string;
}

function sanitizeIdent(raw: string): string {
  const cleaned = raw
    .toLowerCase()
    .replace(/[^a-z0-9_]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .slice(0, 48);
  return cleaned || "col";
}

function inferSqliteType(values: unknown[]): "INTEGER" | "REAL" | "TEXT" {
  let seenNum = false;
  let seenFloat = false;
  for (const v of values) {
    if (v === null || v === undefined || v === "") continue;
    if (typeof v === "number") {
      seenNum = true;
      if (!Number.isInteger(v)) seenFloat = true;
      continue;
    }
    if (typeof v === "boolean") continue;
    const str = String(v).trim();
    if (/^-?\d+(\.\d+)?$/.test(str)) {
      seenNum = true;
      if (str.includes(".")) seenFloat = true;
    } else {
      return "TEXT";
    }
  }
  if (seenNum) return seenFloat ? "REAL" : "INTEGER";
  return "TEXT";
}

function serializeValue(val: unknown, colType: "INTEGER" | "REAL" | "TEXT"): number | string | null {
  if (val === null || val === undefined || val === "") return null;
  if (colType === "INTEGER" || colType === "REAL") {
    const n = Number(val);
    return Number.isFinite(n) ? n : null;
  }
  if (typeof val === "object") return JSON.stringify(val);
  return String(val);
}

/**
 * Syncs all local Lakehouse JSON tables (bronze, silver, quarantine, gold)
 * into real relational SQLite tables so users and AI agents can execute real SQL.
 */
export function syncLakeToSqlite(): SyncedSqlTable[] {
  const metaTables = listLakeTables();
  const synced: SyncedSqlTable[] = [];

  // Clear previously synced lake_* tables so deletions stay consistent
  const existing = sqlDb
    .prepare("SELECT name FROM sqlite_master WHERE type='table' AND name LIKE 'lake_%'")
    .all() as Array<{ name: string }>;
  for (const t of existing) {
    const safeName = sanitizeIdent(t.name);
    sqlDb.exec(`DROP TABLE IF EXISTS "${safeName}"`);
  }

  for (const meta of metaTables) {
    const detail = getLakeTable(meta.layer, meta.id);
    if (!detail || !Array.isArray(detail.rows)) continue;

    const sqlTableName = sanitizeIdent(`lake_${meta.layer}_${meta.id}`);
    const colSet = new Set<string>();
    for (const row of detail.rows.slice(0, 500)) {
      if (row && typeof row === "object") {
        Object.keys(row).forEach((k) => colSet.add(k));
      }
    }
    const rawCols = Array.from(colSet);
    if (rawCols.length === 0) continue;

    // Ensure unique sanitized column identifiers
    const used = new Map<string, number>();
    const colMappings = rawCols.map((orig) => {
      let base = sanitizeIdent(orig);
      const count = used.get(base) || 0;
      used.set(base, count + 1);
      if (count > 0) base = `${base}_${count}`;
      const sampleVals = detail.rows.slice(0, 100).map((r) => r?.[orig]);
      const colType = inferSqliteType(sampleVals);
      return { orig, name: base, type: colType };
    });

    const colDefs = colMappings.map((c) => `"${c.name}" ${c.type}`).join(", ");
    sqlDb.exec(`CREATE TABLE "${sqlTableName}" (${colDefs})`);

    const placeholders = colMappings.map(() => "?").join(", ");
    const colList = colMappings.map((c) => `"${c.name}"`).join(", ");
    const insertStmt = sqlDb.prepare(`INSERT INTO "${sqlTableName}" (${colList}) VALUES (${placeholders})`);

    sqlDb.exec("BEGIN");
    try {
      for (const row of detail.rows) {
        const vals = colMappings.map((c) => serializeValue(row?.[c.orig], c.type));
        insertStmt.run(...vals);
      }
      sqlDb.exec("COMMIT");
    } catch (err) {
      sqlDb.exec("ROLLBACK");
      throw err;
    }

    synced.push({
      sqlTableName,
      layer: meta.layer,
      id: meta.id,
      rowCount: detail.rows.length,
      columns: colMappings.map((c) => ({ name: c.name, type: c.type }))
    });
  }

  return synced;
}

export function listSyncedSqlTables(): SyncedSqlTable[] {
  // Always reflect current lake tables cleanly on demand
  return syncLakeToSqlite();
}

const FORBIDDEN_SQL = /\b(insert|update|delete|drop|alter|create|replace|truncate|attach|detach|vacuum|reindex|grant|revoke)\b/i;

export function validateReadOnlySql(rawSql: string): { ok: boolean; normalized: string; error?: string } {
  const cleaned = (rawSql || "")
    .replace(/--[^\n]*/g, " ")
    .replace(/\/\*[\s\S]*?\*\//g, " ")
    .trim();

  if (!cleaned) {
    return { ok: false, normalized: "", error: "SQL query cannot be empty." };
  }

  // Strip a single trailing semicolon, block stacked multi-statement queries
  const withoutTrailingSemi = cleaned.replace(/;+\s*$/, "");
  if (withoutTrailingSemi.includes(";")) {
    return { ok: false, normalized: "", error: "Only single read-only SQL statements are allowed." };
  }

  const startsAllowed = /^(select|with|explain|pragma\s+table_info)\b/i.test(withoutTrailingSemi);
  if (!startsAllowed) {
    return { ok: false, normalized: "", error: "Only read-only SELECT, WITH, EXPLAIN, or PRAGMA table_info queries are permitted." };
  }

  if (FORBIDDEN_SQL.test(withoutTrailingSemi)) {
    return { ok: false, normalized: "", error: "Write/DDL keywords are blocked in the read-only SQL Workbench." };
  }

  return { ok: true, normalized: withoutTrailingSemi };
}

export function executeReadOnlyLakeSql(rawSql: string, maxRows = 200): SqlQueryResult {
  const started = Date.now();
  const check = validateReadOnlySql(rawSql);
  if (!check.ok) {
    return {
      ok: false,
      sql: rawSql,
      columns: [],
      rows: [],
      rowCount: 0,
      truncated: false,
      executionMs: Date.now() - started,
      error: check.error
    };
  }

  try {
    syncLakeToSqlite();
    const allRows = sqlDb.prepare(check.normalized).all() as Record<string, any>[];
    const truncated = allRows.length > maxRows;
    const rows = truncated ? allRows.slice(0, maxRows) : allRows;
    const columns = rows.length > 0 ? Object.keys(rows[0]) : [];
    return {
      ok: true,
      sql: check.normalized,
      columns,
      rows,
      rowCount: allRows.length,
      truncated,
      executionMs: Date.now() - started
    };
  } catch (err: any) {
    return {
      ok: false,
      sql: check.normalized,
      columns: [],
      rows: [],
      rowCount: 0,
      truncated: false,
      executionMs: Date.now() - started,
      error: err?.message || "SQL execution failed."
    };
  }
}
