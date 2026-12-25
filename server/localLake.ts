import fs from "fs";
import path from "path";
import { DatasetProfile, Pipeline, PipelineStep, StepRun } from "../src/types";

export interface LakeTableRecord {
  id: string;
  name: string;
  layer: "bronze" | "silver" | "quarantine" | "gold";
  pipelineId?: string;
  pipelineName?: string;
  sourceFile?: string;
  rowCount: number;
  columnCount: number;
  sizeBytes: number;
  updatedAt: string;
  schema: Array<{ name: string; type: string; nullCount: number; uniqueCount: number }>;
  rows: Record<string, any>[];
  lineage?: {
    bronzeRows: number;
    duplicatesRemoved: number;
    nullsQuarantined: number;
    schemaDriftFixed: number;
    silverRows: number;
    goldGroups: number;
  };
}

export interface LakeTableSummary {
  id: string;
  name: string;
  layer: "bronze" | "silver" | "quarantine" | "gold";
  pipelineId?: string;
  pipelineName?: string;
  sourceFile?: string;
  rowCount: number;
  columnCount: number;
  sizeBytes: number;
  updatedAt: string;
  schema: Array<{ name: string; type: string; nullCount: number; uniqueCount: number }>;
  lineage?: LakeTableRecord["lineage"];
}

const DATA_DIR = path.join(process.cwd(), "data");
const LAKE_DIR = path.join(DATA_DIR, "lake");
const BRONZE_DIR = path.join(LAKE_DIR, "bronze");
const SILVER_DIR = path.join(LAKE_DIR, "silver");
const QUARANTINE_DIR = path.join(LAKE_DIR, "quarantine");
const GOLD_DIR = path.join(LAKE_DIR, "gold");

export const SAMPLE_DATASET_ID = "enterprise_sales_sample";

function ensureLakeDirs() {
  [DATA_DIR, LAKE_DIR, BRONZE_DIR, SILVER_DIR, QUARANTINE_DIR, GOLD_DIR].forEach((dir) => {
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
  });
}

function sanitizeId(raw: string): string {
  return (raw || "dataset")
    .toLowerCase()
    .replace(/\.(csv|json)$/i, "")
    .replace(/[^a-z0-9_-]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .slice(0, 64) || "dataset";
}

function getLayerDir(layer: LakeTableRecord["layer"]): string {
  ensureLakeDirs();
  if (layer === "bronze") return BRONZE_DIR;
  if (layer === "silver") return SILVER_DIR;
  if (layer === "quarantine") return QUARANTINE_DIR;
  return GOLD_DIR;
}

// Parse CSV text cleanly (supports quoted fields and commas inside quotes)
export function parseCSV(text: string): Record<string, any>[] {
  const lines: string[] = [];
  let current = "";
  let inQuotes = false;

  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (ch === '"') {
      if (inQuotes && text[i + 1] === '"') {
        current += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if ((ch === "\n" || ch === "\r") && !inQuotes) {
      if (ch === "\r" && text[i + 1] === "\n") i++;
      if (current.trim().length > 0) lines.push(current);
      current = "";
    } else {
      current += ch;
    }
  }
  if (current.trim().length > 0) lines.push(current);
  if (lines.length < 2) return [];

  const splitRow = (rowLine: string): string[] => {
    const result: string[] = [];
    let field = "";
    let insideQuotes = false;
    for (let i = 0; i < rowLine.length; i++) {
      const ch = rowLine[i];
      if (ch === '"') {
        if (insideQuotes && rowLine[i + 1] === '"') {
          field += '"';
          i++;
        } else {
          insideQuotes = !insideQuotes;
        }
      } else if (ch === "," && !insideQuotes) {
        result.push(field.trim());
        field = "";
      } else {
        field += ch;
      }
    }
    result.push(field.trim());
    return result;
  };

  const headers = splitRow(lines[0]).map((h) => h.replace(/^"|"$/g, "").trim());
  const rows: Record<string, any>[] = [];

  for (let i = 1; i < lines.length; i++) {
    const values = splitRow(lines[i]);
    const obj: Record<string, any> = {};
    headers.forEach((h, idx) => {
      if (!h) return;
      const rawVal = values[idx] !== undefined ? values[idx] : "";
      if (rawVal === "" || rawVal.toLowerCase() === "null" || rawVal.toLowerCase() === "none") {
        obj[h] = null;
      } else if (!Number.isNaN(Number(rawVal)) && rawVal !== "" && !/^0\d+/.test(rawVal)) {
        obj[h] = Number(rawVal);
      } else if (rawVal.toLowerCase() === "true" || rawVal.toLowerCase() === "false") {
        obj[h] = rawVal.toLowerCase() === "true";
      } else {
        obj[h] = rawVal;
      }
    });
    rows.push(obj);
  }
  return rows;
}

export function parseJSONRows(text: string): Record<string, any>[] {
  const parsed = JSON.parse(text);
  if (Array.isArray(parsed)) {
    return parsed.filter((item) => item && typeof item === "object");
  }
  if (parsed && typeof parsed === "object") {
    const firstArray = Object.values(parsed).find((v) => Array.isArray(v));
    if (Array.isArray(firstArray)) {
      return firstArray.filter((item) => item && typeof item === "object");
    }
    return [parsed];
  }
  return [];
}

function inferColumnType(values: any[]): string {
  const nonNull = values.filter((v) => v !== null && v !== undefined && v !== "");
  if (nonNull.length === 0) return "string";
  if (nonNull.every((v) => typeof v === "boolean")) return "boolean";
  if (nonNull.every((v) => typeof v === "number" && Number.isInteger(v))) return "integer";
  if (nonNull.every((v) => typeof v === "number" || (!Number.isNaN(Number(v)) && String(v).trim() !== ""))) {
    return "double";
  }
  const isoDateRegex = /^\d{4}-\d{2}-\d{2}/;
  if (nonNull.every((v) => typeof v === "string" && isoDateRegex.test(v))) {
    return "timestamp";
  }
  return "string";
}

function computeSchema(rows: Record<string, any>[]) {
  if (rows.length === 0) return [];
  const colSet = new Set<string>();
  rows.forEach((r) => Object.keys(r).forEach((k) => colSet.add(k)));
  return Array.from(colSet).map((col) => {
    const vals = rows.map((r) => r[col]);
    const nullCount = vals.filter((v) => v === null || v === undefined || v === "").length;
    const uniqueCount = new Set(
      vals.filter((v) => v !== null && v !== undefined && v !== "").map((v) => String(v))
    ).size;
    return {
      name: col,
      type: inferColumnType(vals),
      nullCount,
      uniqueCount
    };
  });
}

function detectDuplicateCount(rows: Record<string, any>[]): number {
  const seen = new Set<string>();
  let dupes = 0;
  for (const row of rows) {
    const key = row.id ?? row.transaction_id ?? JSON.stringify(row);
    const keyStr = String(key);
    if (key === null || key === undefined || keyStr === "") continue;
    if (seen.has(keyStr)) dupes++;
    else seen.add(keyStr);
  }
  return dupes;
}

export function profileDataset(rows: Record<string, any>[], fileName: string): DatasetProfile {
  const schema = computeSchema(rows);
  const rowCount = rows.length;
  const columnCount = schema.length;
  const missingCells = schema.reduce((sum, c) => sum + c.nullCount, 0);
  const duplicateRows = detectDuplicateCount(rows);
  const totalCells = Math.max(1, rowCount * Math.max(1, columnCount));

  const completeness = parseFloat((((totalCells - missingCells) / totalCells) * 100).toFixed(2));
  const uniqueness = rowCount > 0
    ? parseFloat((((rowCount - duplicateRows) / rowCount) * 100).toFixed(2))
    : 100;
  const qualityScore = parseFloat(Math.max(0, Math.min(100, completeness * 0.55 + uniqueness * 0.45)).toFixed(1));

  // Compute real business metrics if amount/revenue columns exist
  const amountCol = schema.find((c) => /amount|revenue|price|total|sales/i.test(c.name) && (c.type === "double" || c.type === "integer"));
  const userCol = schema.find((c) => /user|customer|buyer|device/i.test(c.name));
  const businessMetrics: Record<string, number> = {};

  if (amountCol) {
    const sum = rows.reduce((acc, r) => acc + (Number(r[amountCol.name]) || 0), 0);
    businessMetrics["Total Revenue"] = parseFloat(sum.toFixed(2));
    businessMetrics["Average Order Value"] = rowCount > 0 ? parseFloat((sum / rowCount).toFixed(2)) : 0;
  }
  if (userCol) {
    businessMetrics["Unique Entities"] = userCol.uniqueCount;
  }
  businessMetrics["Valid Records"] = Math.max(0, rowCount - duplicateRows);

  return {
    file_name: fileName,
    row_count: rowCount,
    column_count: columnCount,
    duplicate_rows: duplicateRows,
    missing_cells: missingCells,
    data_quality_score: qualityScore,
    completeness_percentage: completeness,
    uniqueness_percentage: uniqueness,
    columns: schema,
    business_metrics: businessMetrics
  };
}

export function writeLakeTable(
  layer: LakeTableRecord["layer"],
  id: string,
  meta: Omit<LakeTableRecord, "id" | "layer" | "rowCount" | "columnCount" | "sizeBytes" | "updatedAt" | "schema">
): LakeTableRecord {
  const safeId = sanitizeId(id);
  const dir = getLayerDir(layer);
  const filePath = path.join(dir, `${safeId}.json`);
  const schema = computeSchema(meta.rows);
  const payloadBase = {
    id: safeId,
    layer,
    name: meta.name,
    pipelineId: meta.pipelineId,
    pipelineName: meta.pipelineName,
    sourceFile: meta.sourceFile,
    rowCount: meta.rows.length,
    columnCount: schema.length,
    updatedAt: new Date().toISOString(),
    schema,
    lineage: meta.lineage,
    rows: meta.rows
  };
  const serialized = JSON.stringify(payloadBase, null, 2);
  const sizeBytes = Buffer.byteLength(serialized, "utf-8");
  const finalRecord: LakeTableRecord = { ...payloadBase, sizeBytes };
  fs.writeFileSync(filePath, JSON.stringify(finalRecord, null, 2), "utf-8");
  return finalRecord;
}

export function getLakeTable(layer: LakeTableRecord["layer"], id: string): LakeTableRecord | null {
  const safeId = sanitizeId(id);
  const filePath = path.join(getLayerDir(layer), `${safeId}.json`);
  if (!fs.existsSync(filePath)) return null;
  try {
    return JSON.parse(fs.readFileSync(filePath, "utf-8"));
  } catch {
    return null;
  }
}

export function listLakeTables(): LakeTableSummary[] {
  ensureLakeDirs();
  const layers: Array<LakeTableRecord["layer"]> = ["bronze", "silver", "quarantine", "gold"];
  const results: LakeTableSummary[] = [];

  for (const layer of layers) {
    const dir = getLayerDir(layer);
    const files = fs.readdirSync(dir).filter((f) => f.endsWith(".json"));
    for (const file of files) {
      try {
        const raw = JSON.parse(fs.readFileSync(path.join(dir, file), "utf-8")) as LakeTableRecord;
        results.push({
          id: raw.id,
          name: raw.name,
          layer: raw.layer,
          pipelineId: raw.pipelineId,
          pipelineName: raw.pipelineName,
          sourceFile: raw.sourceFile,
          rowCount: raw.rowCount,
          columnCount: raw.columnCount,
          sizeBytes: raw.sizeBytes,
          updatedAt: raw.updatedAt,
          schema: raw.schema,
          lineage: raw.lineage
        });
      } catch {
        // skip corrupted file
      }
    }
  }
  return results.sort((a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime());
}

export function getLakeStorageBytes(): number {
  return listLakeTables().reduce((sum, t) => sum + (t.sizeBytes || 0), 0);
}

// Deterministic realistic sample enterprise sales dataset (120 rows)
export function generateSampleSalesRows(): Record<string, any>[] {
  const categories = [
    { name: "Electronics", base: 145, spread: 190 },
    { name: "Software Services", base: 260, spread: 220 },
    { name: "Automotive Parts", base: 45, spread: 110 },
    { name: "Apparel & Clothing", base: 38, spread: 68 },
    { name: "Industrial Hardware", base: 190, spread: 150 }
  ];
  const regions = ["NA-West", "NA-East", "EU-Central", "APAC-SG"];
  const rows: Record<string, any>[] = [];

  for (let i = 1; i <= 112; i++) {
    const cat = categories[i % categories.length];
    const region = regions[i % regions.length];
    const amount = Number((cat.base + ((i * 37) % cat.spread) + ((i * 13) % 100) / 100).toFixed(2));
    const day = String(1 + (i % 24)).padStart(2, "0");
    const hour = String(8 + (i % 12)).padStart(2, "0");
    const min = String((i * 7) % 60).padStart(2, "0");
    const hasNullId = i === 19 || i === 73;
    const hasNullCategory = i === 41 || i === 98;
    const hasCamelDrift = i === 12 || i === 44 || i === 86;

    const record: Record<string, any> = {
      id: hasNullId ? null : `tx_${100000 + i}`,
      timestamp: `2026-12-${day}T${hour}:${min}:00Z`,
      user_id: `usr_${1000 + (i % 38)}`,
      amount,
      category: hasNullCategory ? null : cat.name,
      region
    };

    if (hasCamelDrift) {
      record.deviceId = `dev-${region.toLowerCase()}-${i}`;
    } else {
      record.device_id = `dev-${region.toLowerCase()}-${i}`;
    }

    rows.push(record);
  }

  // Inject 8 genuine duplicate transaction rows for Silver dedup to remove
  const dupeIndices = [2, 14, 27, 35, 49, 63, 78, 91];
  dupeIndices.forEach((idx) => {
    if (rows[idx]) rows.push({ ...rows[idx] });
  });

  return rows;
}

export function ensureSeedBronzeDataset(): LakeTableRecord {
  const existing = getLakeTable("bronze", SAMPLE_DATASET_ID);
  if (existing && existing.rows.length > 0) return existing;

  const sampleRows = generateSampleSalesRows();
  return writeLakeTable("bronze", SAMPLE_DATASET_ID, {
    name: "enterprise_sales_sample",
    sourceFile: "enterprise_sales_sample.csv",
    rows: sampleRows
  });
}

// Execute REAL Medallion Data Transformation (Bronze -> Silver -> Quarantine -> Gold)
export async function executeLocalMedallionPipeline(params: {
  pipeline: Pipeline;
  runId: string;
  stepRuns: StepRun[];
  completedStepIds: Set<string>;
  addLog: (level: "INFO" | "WARN" | "ERROR", stepId: string, message: string) => void;
  onProgress: () => void;
}): Promise<{ failed: boolean; totalRowsRead: number; qualityScore: number; businessMetrics: Record<string, number> }> {
  const { pipeline, stepRuns, completedStepIds, addLog, onProgress } = params;
  ensureSeedBronzeDataset();

  // Select Bronze input table: match uploaded file name if attached, otherwise sample dataset
  const preferredBronzeId = pipeline.datasetProfile?.file_name
    ? sanitizeId(pipeline.datasetProfile.file_name)
    : SAMPLE_DATASET_ID;
  const bronzeSource = getLakeTable("bronze", preferredBronzeId) || ensureSeedBronzeDataset();

  let currentRows: Record<string, any>[] = [];
  let bronzeRows = 0;
  let duplicatesRemoved = 0;
  let nullsQuarantined = 0;
  let schemaDriftFixed = 0;
  let silverRows = 0;
  let goldGroups = 0;
  let failed = false;
  let businessMetrics: Record<string, number> = {};

  for (let i = 0; i < pipeline.steps.length; i++) {
    const step: PipelineStep = pipeline.steps[i];
    const stepRun = stepRuns.find((sr) => sr.step_id === step.id)!;

    if (completedStepIds.has(step.id)) {
      if (step.stage === "Bronze") {
        currentRows = bronzeSource.rows;
        bronzeRows = currentRows.length;
      } else if (step.stage === "Silver") {
        const existingSilver = getLakeTable("silver", pipeline.id);
        if (existingSilver) {
          currentRows = existingSilver.rows;
          silverRows = currentRows.length;
        }
      }
      continue;
    }

    if (failed) {
      stepRun.status = "SKIPPED";
      stepRun.error_message = "Upstream step failed.";
      stepRun.ended_at = new Date().toISOString();
      addLog("WARN", step.id, `Skipped step ${step.name} due to upstream failure.`);
      onProgress();
      continue;
    }

    const stepStartMs = Date.now();
    stepRun.status = "RUNNING";
    stepRun.started_at = new Date().toISOString();
    onProgress();
    addLog("INFO", step.id, `Starting ${step.stage} step '${step.name}' on local Medallion engine...`);

    // Short realistic delay so the user sees live animated packet transfer on the DAG
    await new Promise((r) => setTimeout(r, 950));

    // Intentional error simulation triggers so AI Auto-Repair remains testable
    const codeLower = (step.code || "").toLowerCase();
    let errorTriggered = false;
    let errorMessage = "";
    if (codeLower.includes("concurrentwrite") || codeLower.includes("merge conflict")) {
      errorTriggered = true;
      errorMessage = "AnalysisException: ConcurrentAppendException: Concurrent write detected on Delta Table partitions.";
    } else if (codeLower.includes("outofmemory") || codeLower.includes("oom")) {
      errorTriggered = true;
      errorMessage = "OutOfMemoryError: Java heap space. Executor memory limit exceeded during shuffle join.";
    } else if (codeLower.includes("assert") && codeLower.includes("reconciliation failed")) {
      errorTriggered = true;
      errorMessage = `AssertionError: Reconciliation failed: expected=${bronzeRows || bronzeSource.rowCount}, actual=${currentRows.length}`;
    }

    if (errorTriggered) {
      failed = true;
      stepRun.status = "FAILED";
      stepRun.error_message = errorMessage;
      stepRun.ended_at = new Date().toISOString();
      addLog("ERROR", step.id, errorMessage);
      addLog("WARN", step.id, "Diagnostic agent ready: open AI Copilot Hub or click Auto-Repair to patch.");
      onProgress();
      continue;
    }

    if (step.stage === "Bronze" || step.stepType === "source") {
      currentRows = bronzeSource.rows.map((r) => ({ ...r }));
      bronzeRows = currentRows.length;

      writeLakeTable("bronze", `${pipeline.id}_bronze`, {
        name: `${pipeline.name} (Bronze)`,
        pipelineId: pipeline.id,
        pipelineName: pipeline.name,
        sourceFile: bronzeSource.sourceFile,
        rows: currentRows,
        lineage: {
          bronzeRows,
          duplicatesRemoved: 0,
          nullsQuarantined: 0,
          schemaDriftFixed: 0,
          silverRows: 0,
          goldGroups: 0
        }
      });

      stepRun.rows_processed = bronzeRows;
      stepRun.execution_details = {
        metrics: {
          rowsProcessed: bronzeRows,
          durationMs: Date.now() - stepStartMs,
          sourceTable: bronzeSource.name,
          layer: "bronze"
        }
      };
      addLog(
        "INFO",
        step.id,
        `Ingested ${bronzeRows.toLocaleString()} raw records from '${bronzeSource.sourceFile || bronzeSource.name}' into /data/lake/bronze/.`
      );
    } else if (step.stage === "Silver" || step.stepType === "transform") {
      const inputRows = currentRows.length > 0 ? currentRows : bronzeSource.rows;
      if (bronzeRows === 0) bronzeRows = inputRows.length;

      const dedupEnabled = step.qualityChecks?.duplicateDetection !== false;
      const nullCheckEnabled = step.qualityChecks?.nullDetection !== false;
      const schemaDriftEnabled = step.qualityChecks?.schemaDrift !== false;

      const seenIds = new Set<string>();
      const cleanedRows: Record<string, any>[] = [];
      const quarantinedRows: Record<string, any>[] = [];

      for (const rawRow of inputRows) {
        const row: Record<string, any> = { ...rawRow };

        // Schema Drift normalization: camelCase deviceId -> snake_case device_id
        if (schemaDriftEnabled && row.deviceId !== undefined) {
          row.device_id = row.device_id ?? row.deviceId;
          delete row.deviceId;
          schemaDriftFixed++;
        }

        // Determine primary key column
        const pkVal = row.id ?? row.transaction_id ?? row.customer_id ?? row.user_id;
        const missingRequired =
          nullCheckEnabled &&
          (pkVal === null || pkVal === undefined || String(pkVal).trim() === "" ||
            (Object.prototype.hasOwnProperty.call(row, "category") &&
              (row.category === null || row.category === undefined || String(row.category).trim() === "")));

        if (missingRequired) {
          quarantinedRows.push({
            ...row,
            _quarantine_reason: pkVal == null || String(pkVal).trim() === ""
              ? "NULL_PRIMARY_KEY"
              : "NULL_CATEGORY"
          });
          nullsQuarantined++;
          continue;
        }

        // Deduplication
        if (dedupEnabled && pkVal !== undefined && pkVal !== null) {
          const pkKey = String(pkVal);
          if (seenIds.has(pkKey)) {
            quarantinedRows.push({
              ...row,
              _quarantine_reason: "DUPLICATE_PRIMARY_KEY"
            });
            duplicatesRemoved++;
            continue;
          }
          seenIds.add(pkKey);
        }

        row._processed_at = new Date().toISOString();
        cleanedRows.push(row);
      }

      currentRows = cleanedRows;
      silverRows = cleanedRows.length;

      const lineage = {
        bronzeRows,
        duplicatesRemoved,
        nullsQuarantined,
        schemaDriftFixed,
        silverRows,
        goldGroups: 0
      };

      writeLakeTable("silver", pipeline.id, {
        name: `${pipeline.name} (Silver)`,
        pipelineId: pipeline.id,
        pipelineName: pipeline.name,
        sourceFile: bronzeSource.sourceFile,
        rows: cleanedRows,
        lineage
      });

      if (quarantinedRows.length > 0) {
        writeLakeTable("quarantine", pipeline.id, {
          name: `${pipeline.name} (Quarantine)`,
          pipelineId: pipeline.id,
          pipelineName: pipeline.name,
          sourceFile: bronzeSource.sourceFile,
          rows: quarantinedRows,
          lineage
        });
      }

      stepRun.rows_processed = silverRows;
      stepRun.execution_details = {
        metrics: {
          rowsProcessed: silverRows,
          duplicatesRemoved,
          nullsQuarantined,
          schemaDriftFixed,
          durationMs: Date.now() - stepStartMs,
          layer: "silver"
        }
      };

      addLog(
        "INFO",
        step.id,
        `Silver cleanse complete: ${silverRows.toLocaleString()} valid rows written (${duplicatesRemoved} dupes removed, ${nullsQuarantined} nulls quarantined, ${schemaDriftFixed} schema drift fields normalized).`
      );
    } else {
      // Gold aggregation stage — compute real group-by KPIs
      const inputRows = currentRows.length > 0 ? currentRows : bronzeSource.rows;
      if (silverRows === 0) silverRows = inputRows.length;

      const sampleCols = inputRows[0] ? Object.keys(inputRows[0]) : [];
      const groupCol =
        sampleCols.find((c) => /^category$|^product_category$|^region$|^department$|^segment$/i.test(c)) ||
        sampleCols.find((c) => typeof inputRows[0][c] === "string" && !/id|time|date|_processed/i.test(c));
      const amountCol =
        sampleCols.find((c) => /amount|revenue|price|total|sales/i.test(c) && typeof inputRows[0][c] === "number") ||
        sampleCols.find((c) => typeof inputRows[0][c] === "number");

      const grouped = new Map<string, { orders: number; revenue: number; uniqueUsers: Set<string>; validCount: number }>();

      for (const row of inputRows) {
        const key = groupCol ? String(row[groupCol] ?? "Uncategorized") : "All Records";
        const entry = grouped.get(key) || { orders: 0, revenue: 0, uniqueUsers: new Set<string>(), validCount: 0 };
        entry.orders++;
        if (amountCol) entry.revenue += Number(row[amountCol]) || 0;
        const userVal = row.user_id ?? row.customer_id ?? row.device_id;
        if (userVal) entry.uniqueUsers.add(String(userVal));
        if (row.id !== null && row.id !== undefined) entry.validCount++;
        grouped.set(key, entry);
      }

      const goldRows = Array.from(grouped.entries())
        .map(([group, stats]) => ({
          category: group,
          total_orders: stats.orders,
          total_revenue: Number(stats.revenue.toFixed(2)),
          avg_ticket_size: stats.orders > 0 ? Number((stats.revenue / stats.orders).toFixed(2)) : 0,
          unique_buyers: stats.uniqueUsers.size,
          dq_score: stats.orders > 0 ? Number(((stats.validCount / stats.orders) * 100).toFixed(1)) : 100,
          status: "READY",
          last_updated: new Date().toISOString()
        }))
        .sort((a, b) => b.total_revenue - a.total_revenue);

      goldGroups = goldRows.length;
      const totalRevenue = goldRows.reduce((s, r) => s + r.total_revenue, 0);
      const totalOrders = goldRows.reduce((s, r) => s + r.total_orders, 0);

      businessMetrics = {
        "Total Revenue": Number(totalRevenue.toFixed(2)),
        "Total Orders": totalOrders,
        "Average Order Value": totalOrders > 0 ? Number((totalRevenue / totalOrders).toFixed(2)) : 0,
        "Gold Segments": goldGroups
      };

      const lineage = {
        bronzeRows: bronzeRows || bronzeSource.rowCount,
        duplicatesRemoved,
        nullsQuarantined,
        schemaDriftFixed,
        silverRows,
        goldGroups
      };

      writeLakeTable("gold", pipeline.id, {
        name: `${pipeline.name} (Gold KPIs)`,
        pipelineId: pipeline.id,
        pipelineName: pipeline.name,
        sourceFile: bronzeSource.sourceFile,
        rows: goldRows,
        lineage
      });

      stepRun.rows_processed = goldRows.length;
      stepRun.execution_details = {
        metrics: {
          rowsProcessed: goldRows.length,
          totalRevenue: businessMetrics["Total Revenue"],
          totalOrders,
          durationMs: Date.now() - stepStartMs,
          layer: "gold"
        }
      };

      addLog(
        "INFO",
        step.id,
        `Gold table published: ${goldGroups} aggregated KPI groups ($${totalRevenue.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} total revenue) saved to /data/lake/gold/.`
      );
    }

    stepRun.status = "COMPLETED";
    stepRun.ended_at = new Date().toISOString();
    onProgress();
  }

  const finalQuality = bronzeRows > 0
    ? Number((((bronzeRows - nullsQuarantined - duplicatesRemoved) / bronzeRows) * 100).toFixed(1))
    : 100;

  return {
    failed,
    totalRowsRead: bronzeRows || bronzeSource.rowCount,
    qualityScore: Math.max(0, Math.min(100, finalQuality)),
    businessMetrics
  };
}
