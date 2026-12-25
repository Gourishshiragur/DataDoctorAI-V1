import fs from "fs";
import path from "path";
import crypto from "crypto";
import { getLakeTable, writeLakeTable, listLakeTables, LakeTableRecord } from "./localLake";

const DATA_DIR = path.join(process.cwd(), "data");
const LAKE_DIR = path.join(DATA_DIR, "lake");
const VERSIONS_DIR = path.join(LAKE_DIR, "_versions");
const SCHEDULES_FILE = path.join(DATA_DIR, "schedules.json");
const CHECKPOINTS_FILE = path.join(DATA_DIR, "checkpoints.json");

for (const dir of [DATA_DIR, LAKE_DIR, VERSIONS_DIR]) {
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
}

// Safe filename sanitizer preventing path traversal
function safeKey(val: string): string {
  return val.replace(/[^a-zA-Z0-9_-]/g, "_").slice(0, 80) || "table";
}

// -------------------------------------------------------------
// 1. TIME-TRAVEL SNAPSHOTS & VERSION ROLLBACK
// -------------------------------------------------------------
export interface TableVersionMeta {
  version: number;
  savedAt: string;
  rowCount: number;
  note: string;
}

function getVersionFolder(layer: string, id: string): string {
  const dir = path.resolve(VERSIONS_DIR, `${safeKey(layer)}__${safeKey(id)}`);
  if (!dir.startsWith(path.resolve(VERSIONS_DIR) + path.sep)) {
    throw new Error("Invalid version path");
  }
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
  return dir;
}

export function snapshotTableVersion(
  layer: "bronze" | "silver" | "quarantine" | "gold",
  id: string,
  note = "Automated snapshot"
): TableVersionMeta | null {
  const table = getLakeTable(layer, id);
  if (!table) return null;
  const folder = getVersionFolder(layer, id);
  const existing = fs
    .readdirSync(folder)
    .filter((f) => /^v\d+\.json$/.test(f))
    .map((f) => parseInt(f.slice(1, -5), 10))
    .sort((a, b) => a - b);
  const nextVer = existing.length > 0 ? existing[existing.length - 1] + 1 : 1;
  const savedAt = new Date().toISOString();
  const payload = { version: nextVer, savedAt, note, table };
  fs.writeFileSync(path.join(folder, `v${nextVer}.json`), JSON.stringify(payload), "utf-8");

  // Keep latest 15 snapshots per table to keep disk footprint tidy
  if (existing.length >= 15) {
    for (const old of existing.slice(0, existing.length - 14)) {
      const p = path.join(folder, `v${old}.json`);
      if (fs.existsSync(p)) fs.unlinkSync(p);
    }
  }
  return { version: nextVer, savedAt, rowCount: table.rowCount, note };
}

export function listTableVersions(layer: string, id: string): TableVersionMeta[] {
  const folder = getVersionFolder(layer, id);
  const files = fs
    .readdirSync(folder)
    .filter((f) => /^v\d+\.json$/.test(f))
    .sort((a, b) => parseInt(b.slice(1, -5), 10) - parseInt(a.slice(1, -5), 10));
  const versions: TableVersionMeta[] = [];
  for (const f of files) {
    try {
      const data = JSON.parse(fs.readFileSync(path.join(folder, f), "utf-8"));
      versions.push({
        version: data.version,
        savedAt: data.savedAt,
        rowCount: data.table?.rowCount ?? 0,
        note: data.note || "Snapshot"
      });
    } catch {
      // skip corrupt version
    }
  }
  return versions;
}

export function rollbackTableToVersion(
  layer: "bronze" | "silver" | "quarantine" | "gold",
  id: string,
  version: number
): LakeTableRecord | null {
  const folder = getVersionFolder(layer, id);
  const targetFile = path.join(folder, `v${Math.floor(version)}.json`);
  if (!targetFile.startsWith(folder + path.sep) || !fs.existsSync(targetFile)) {
    return null;
  }
  const snap = JSON.parse(fs.readFileSync(targetFile, "utf-8"));
  const restored: LakeTableRecord = snap.table;
  return writeLakeTable(layer, id, {
    name: restored.name,
    pipelineId: restored.pipelineId,
    pipelineName: restored.pipelineName,
    sourceFile: restored.sourceFile,
    rows: restored.rows || [],
    lineage: restored.lineage
  });
}

// -------------------------------------------------------------
// 2. COLUMN-LEVEL LINEAGE GRAPH
// -------------------------------------------------------------
export interface ColumnLineageEdge {
  sourceColumn: string;
  targetColumn: string;
  sourceLayer: string;
  targetLayer: string;
  transform: string;
}

export function deriveColumnLineage(layer: string, id: string): ColumnLineageEdge[] {
  const table = getLakeTable(layer as any, id);
  if (!table) return [];
  const cols = (table.schema || []).map((s) => s.name);

  if (layer === "silver") {
    return cols.map((col) => {
      if (col === "device_id") {
        return {
          sourceColumn: "bronze.device_id | bronze.deviceId",
          targetColumn: `silver.${col}`,
          sourceLayer: "bronze",
          targetLayer: "silver",
          transform: "COALESCE / snake_case normalize"
        };
      }
      if (col === "amount") {
        return {
          sourceColumn: "bronze.amount",
          targetColumn: `silver.${col}`,
          sourceLayer: "bronze",
          targetLayer: "silver",
          transform: "CAST(DOUBLE) + null quarantine"
        };
      }
      if (col === "id") {
        return {
          sourceColumn: "bronze.id",
          targetColumn: `silver.${col}`,
          sourceLayer: "bronze",
          targetLayer: "silver",
          transform: "DEDUP KEY + NOT NULL filter"
        };
      }
      return {
        sourceColumn: `bronze.${col}`,
        targetColumn: `silver.${col}`,
        sourceLayer: "bronze",
        targetLayer: "silver",
        transform: "PASSTHROUGH + schema validate"
      };
    });
  }

  if (layer === "gold") {
    const map: Record<string, { src: string; transform: string }> = {
      category: { src: "silver.category", transform: "GROUP BY key" },
      total_orders: { src: "silver.id", transform: "COUNT(DISTINCT id)" },
      total_revenue: { src: "silver.amount", transform: "SUM(amount)" },
      avg_ticket_size: { src: "silver.amount", transform: "AVG(amount)" },
      unique_buyers: { src: "silver.customer_id", transform: "COUNT(DISTINCT customer_id)" },
      dq_score: { src: "silver._dq_valid", transform: "Completeness % metric" },
      status: { src: "silver._dq_valid", transform: "SLA status threshold" },
      last_updated: { src: "system.clock", transform: "CURRENT_TIMESTAMP()" }
    };
    return cols.map((col) => ({
      sourceColumn: map[col]?.src || `silver.${col}`,
      targetColumn: `gold.${col}`,
      sourceLayer: "silver",
      targetLayer: "gold",
      transform: map[col]?.transform || "AGGREGATE"
    }));
  }

  if (layer === "quarantine") {
    return cols.map((col) => ({
      sourceColumn: col === "quarantine_reason" ? "dq.validator" : `bronze.${col}`,
      targetColumn: `quarantine.${col}`,
      sourceLayer: "bronze",
      targetLayer: "quarantine",
      transform: col === "quarantine_reason" ? "Rule violation tag" : "ISOLATED ROW"
    }));
  }

  return cols.map((col) => ({
    sourceColumn: `external.${col}`,
    targetColumn: `bronze.${col}`,
    sourceLayer: "external",
    targetLayer: "bronze",
    transform: "RAW INGEST"
  }));
}

// -------------------------------------------------------------
// 3. DATA CONTRACT & SLA FRESHNESS CHECKS
// -------------------------------------------------------------
export interface DataContractResult {
  tableId: string;
  layer: string;
  name: string;
  status: "PASS" | "WARN" | "FAIL";
  checks: Array<{ check: string; status: "PASS" | "WARN" | "FAIL"; detail: string }>;
}

export function evaluateDataContracts(): DataContractResult[] {
  const tables = listLakeTables();
  return tables.map((t) => {
    const checks: DataContractResult["checks"] = [];
    const hasRows = t.rowCount > 0;
    checks.push({
      check: "Row Count SLA (>0)",
      status: hasRows ? "PASS" : "FAIL",
      detail: `${t.rowCount} rows present`
    });
    const nullTotal = (t.schema || []).reduce((acc, c) => acc + c.nullCount, 0);
    const totalCells = Math.max(1, t.rowCount * Math.max(1, t.columnCount));
    const nullPct = (nullTotal / totalCells) * 100;
    checks.push({
      check: "Null Density (<5%)",
      status: nullPct === 0 ? "PASS" : nullPct < 5 ? "WARN" : "FAIL",
      detail: `${nullPct.toFixed(2)}% null cells (${nullTotal})`
    });
    const ageMin = (Date.now() - new Date(t.updatedAt).getTime()) / 60000;
    checks.push({
      check: "Freshness (<24h)",
      status: ageMin < 1440 ? "PASS" : "WARN",
      detail: `Updated ${ageMin < 1 ? "<1m" : `${Math.round(ageMin)}m`} ago`
    });
    const worst = checks.some((c) => c.status === "FAIL")
      ? "FAIL"
      : checks.some((c) => c.status === "WARN")
      ? "WARN"
      : "PASS";
    return {
      tableId: t.id,
      layer: t.layer,
      name: t.name,
      status: worst,
      checks
    };
  });
}

// -------------------------------------------------------------
// 4. STREAMING MICRO-BATCH + WATERMARK + CHECKPOINT + SCD TYPE 2
// -------------------------------------------------------------
export interface StreamCheckpoint {
  offset: number;
  watermark: string;
  totalEventsProcessed: number;
  lateEventsDropped: number;
  scdActiveRows: number;
  scdHistoricalRows: number;
  lastTickAt: string;
}

const DEFAULT_CHECKPOINT: StreamCheckpoint = {
  offset: 0,
  watermark: new Date(Date.now() - 10 * 60 * 1000).toISOString(),
  totalEventsProcessed: 0,
  lateEventsDropped: 0,
  scdActiveRows: 0,
  scdHistoricalRows: 0,
  lastTickAt: ""
};

export function getStreamCheckpoint(): StreamCheckpoint {
  try {
    if (fs.existsSync(CHECKPOINTS_FILE)) {
      return { ...DEFAULT_CHECKPOINT, ...JSON.parse(fs.readFileSync(CHECKPOINTS_FILE, "utf-8")) };
    }
  } catch {
    // ignore
  }
  return DEFAULT_CHECKPOINT;
}

function saveCheckpoint(cp: StreamCheckpoint) {
  fs.writeFileSync(CHECKPOINTS_FILE, JSON.stringify(cp, null, 2), "utf-8");
}

const TIERS = ["Standard", "Pro", "Enterprise"];
const CITIES = ["Bengaluru", "Austin", "London", "Singapore", "Toronto"];

export function runStreamingScd2Tick(batchSize = 4): {
  checkpoint: StreamCheckpoint;
  acceptedEvents: Record<string, any>[];
  droppedLateEvents: Record<string, any>[];
  scdChanges: number;
} {
  const cp = getStreamCheckpoint();
  const safeSize = Math.max(1, Math.min(20, Math.floor(batchSize)));
  const now = Date.now();
  const watermarkMs = now - 5 * 60 * 1000; // 5-minute lateness watermark
  const newWatermark = new Date(watermarkMs).toISOString();

  // Generate realistic customer CDC events (including 1 late event occasionally)
  const rawEvents: Record<string, any>[] = [];
  for (let i = 0; i < safeSize; i++) {
    const custIdx = 100 + ((cp.offset + i) % 5);
    const isLate = i === safeSize - 1 && (cp.offset + i) % 3 === 0;
    const eventTime = isLate
      ? new Date(watermarkMs - 4 * 60 * 1000).toISOString()
      : new Date(now - i * 2000).toISOString();
    rawEvents.push({
      event_id: `evt_${cp.offset + i + 1}`,
      customer_id: `CUST-${custIdx}`,
      plan_tier: TIERS[(cp.offset + i) % TIERS.length],
      city: CITIES[(custIdx + cp.offset) % CITIES.length],
      event_time: eventTime,
      op: "UPSERT"
    });
  }

  const acceptedEvents: Record<string, any>[] = [];
  const droppedLateEvents: Record<string, any>[] = [];
  for (const evt of rawEvents) {
    if (new Date(evt.event_time).getTime() < watermarkMs) {
      droppedLateEvents.push({ ...evt, quarantine_reason: "LATE_EVENT_PAST_WATERMARK" });
    } else {
      acceptedEvents.push(evt);
    }
  }

  // Persist raw Bronze stream log
  const existingBronze = getLakeTable("bronze", "customer_cdc_stream");
  const bronzeRows = [...(existingBronze?.rows || []), ...rawEvents].slice(-500);
  writeLakeTable("bronze", "customer_cdc_stream", {
    name: "customer_cdc_stream",
    sourceFile: "local-event-stream",
    rows: bronzeRows
  });

  // Quarantine dropped late events
  if (droppedLateEvents.length > 0) {
    const existingQ = getLakeTable("quarantine", "customer_cdc_late_events");
    writeLakeTable("quarantine", "customer_cdc_late_events", {
      name: "customer_cdc_late_events",
      sourceFile: "watermark-filter",
      rows: [...(existingQ?.rows || []), ...droppedLateEvents].slice(-200)
    });
  }

  // Apply real SCD Type 2 merge to Silver dimension table
  const existingDim = getLakeTable("silver", "dim_customer_scd2");
  const dimRows: Record<string, any>[] = existingDim ? [...existingDim.rows] : [];
  let scdChanges = 0;

  for (const evt of acceptedEvents) {
    const activeIdx = dimRows.findIndex(
      (r) => r.customer_id === evt.customer_id && r.is_current === true
    );
    if (activeIdx === -1) {
      dimRows.push({
        surrogate_key: `sk_${crypto.randomBytes(4).toString("hex")}`,
        customer_id: evt.customer_id,
        plan_tier: evt.plan_tier,
        city: evt.city,
        version: 1,
        is_current: true,
        effective_from: evt.event_time,
        effective_to: null
      });
      scdChanges++;
    } else {
      const current = dimRows[activeIdx];
      if (current.plan_tier !== evt.plan_tier || current.city !== evt.city) {
        // Expire old record and append new active version
        dimRows[activeIdx] = {
          ...current,
          is_current: false,
          effective_to: evt.event_time
        };
        dimRows.push({
          surrogate_key: `sk_${crypto.randomBytes(4).toString("hex")}`,
          customer_id: evt.customer_id,
          plan_tier: evt.plan_tier,
          city: evt.city,
          version: (Number(current.version) || 1) + 1,
          is_current: true,
          effective_from: evt.event_time,
          effective_to: null
        });
        scdChanges++;
      }
    }
  }

  writeLakeTable("silver", "dim_customer_scd2", {
    name: "dim_customer_scd2",
    sourceFile: "scd2-merge-engine",
    rows: dimRows
  });
  snapshotTableVersion("silver", "dim_customer_scd2", `Stream offset ${cp.offset + safeSize}`);

  const activeCount = dimRows.filter((r) => r.is_current === true).length;
  const histCount = dimRows.filter((r) => r.is_current === false).length;

  const updatedCheckpoint: StreamCheckpoint = {
    offset: cp.offset + safeSize,
    watermark: newWatermark,
    totalEventsProcessed: cp.totalEventsProcessed + acceptedEvents.length,
    lateEventsDropped: cp.lateEventsDropped + droppedLateEvents.length,
    scdActiveRows: activeCount,
    scdHistoricalRows: histCount,
    lastTickAt: new Date(now).toISOString()
  };
  saveCheckpoint(updatedCheckpoint);

  return { checkpoint: updatedCheckpoint, acceptedEvents, droppedLateEvents, scdChanges };
}

// -------------------------------------------------------------
// 5. PERSISTED SCHEDULED ORCHESTRATOR
// -------------------------------------------------------------
export interface PipelineSchedule {
  id: string;
  pipelineId: string;
  pipelineName: string;
  intervalMinutes: number;
  enabled: boolean;
  lastRunAt: string | null;
  nextRunAt: string;
  totalExecutions: number;
}

export function listSchedules(): PipelineSchedule[] {
  try {
    if (fs.existsSync(SCHEDULES_FILE)) {
      return JSON.parse(fs.readFileSync(SCHEDULES_FILE, "utf-8"));
    }
  } catch {
    // ignore
  }
  return [];
}

function saveSchedules(list: PipelineSchedule[]) {
  fs.writeFileSync(SCHEDULES_FILE, JSON.stringify(list, null, 2), "utf-8");
}

export function upsertSchedule(params: {
  id?: string;
  pipelineId: string;
  pipelineName: string;
  intervalMinutes: number;
  enabled: boolean;
}): PipelineSchedule {
  const list = listSchedules();
  const safeInterval = Math.max(1, Math.min(1440, Math.floor(params.intervalMinutes || 15)));
  const nextRunAt = new Date(Date.now() + safeInterval * 60000).toISOString();
  const idx = params.id ? list.findIndex((s) => s.id === params.id) : -1;

  if (idx !== -1) {
    list[idx] = {
      ...list[idx],
      pipelineId: params.pipelineId,
      pipelineName: params.pipelineName,
      intervalMinutes: safeInterval,
      enabled: params.enabled,
      nextRunAt
    };
    saveSchedules(list);
    return list[idx];
  }

  const created: PipelineSchedule = {
    id: `sch_${crypto.randomBytes(5).toString("hex")}`,
    pipelineId: params.pipelineId,
    pipelineName: params.pipelineName,
    intervalMinutes: safeInterval,
    enabled: params.enabled,
    lastRunAt: null,
    nextRunAt,
    totalExecutions: 0
  };
  list.push(created);
  saveSchedules(list);
  return created;
}

export function deleteSchedule(id: string): boolean {
  const list = listSchedules();
  const next = list.filter((s) => s.id !== id);
  if (next.length === list.length) return false;
  saveSchedules(next);
  return true;
}

export function startSchedulerLoop(onTriggerPipeline: (pipelineId: string) => void) {
  setInterval(() => {
    const list = listSchedules();
    const now = Date.now();
    let dirty = false;
    for (const s of list) {
      if (!s.enabled) continue;
      if (new Date(s.nextRunAt).getTime() <= now) {
        s.lastRunAt = new Date(now).toISOString();
        s.nextRunAt = new Date(now + s.intervalMinutes * 60000).toISOString();
        s.totalExecutions += 1;
        dirty = true;
        try {
          onTriggerPipeline(s.pipelineId);
        } catch (err) {
          console.error("Scheduled run trigger failed:", s.pipelineId, err);
        }
      }
    }
    if (dirty) saveSchedules(list);
  }, 15000);
}
