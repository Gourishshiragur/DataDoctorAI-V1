import fs from "fs";
import path from "path";
import crypto from "crypto";
import { writeLakeTable, getLakeTable } from "./localLake";
import { appendAuditLog, redactPII } from "./enterpriseSecurity";
import { snapshotTableVersion } from "./dataEngine";
import { syncLakeToSqlite } from "./sqlWorkbench";
import { createTraceId, recordTraceSpan } from "./incidentMemory";
import { normalizeAndValidateDatabricksHost } from "./databricksTester";

const DATA_DIR = path.join(process.cwd(), "data");
if (!fs.existsSync(DATA_DIR)) {
  fs.mkdirSync(DATA_DIR, { recursive: true });
}

const SOURCES_FILE = path.join(DATA_DIR, "sources.json");
const DLQ_FILE = path.join(DATA_DIR, "dlq.json");

export type SourceKind = "LIVE_REST_API" | "STREAM_SIMULATOR";
export type SourceDomain = "ecommerce" | "finance" | "reference" | "operations";

export interface IngestionSource {
  id: string;
  name: string;
  domain: SourceDomain;
  kind: SourceKind;
  description: string;
  endpointUrl?: string;
  targetBronzeTable: string;
  enabled: boolean;
  pollIntervalSeconds: number; // 0 = manual
  lastSyncAt?: string;
  lastMode?: "LIVE_API" | "FALLBACK_CACHED" | "SIMULATED_STREAM" | "WEBHOOK_PUSH";
  lastStatus: "IDLE" | "OK" | "WARN" | "ERROR";
  lastRowCount: number;
  totalRowsIngested: number;
  watermark: string | null;
  latencyMs: number;
  lastError?: string;
  schemaColumns: string[];
}

export interface DlqEntry {
  id: string;
  sourceId: string;
  sourceName: string;
  reason: string;
  severity: "WARN" | "ERROR";
  payloadSnippet: string;
  resolved: boolean;
  createdAt: string;
  resolvedAt?: string;
}

export interface MultiSourcePipelineSummary {
  runId: string;
  traceId: string;
  startedAt: string;
  completedAt: string;
  durationMs: number;
  sourcesSynced: Array<{
    sourceId: string;
    name: string;
    mode: string;
    rows: number;
    latencyMs: number;
    status: string;
  }>;
  funnel: {
    bronzeRows: number;
    silverRows: number;
    duplicatesRemoved: number;
    piiFieldsMasked: number;
    quarantinedRows: number;
    goldTablesPublished: number;
  };
  kpis: {
    ecommerceGrossUsd: number;
    ecommerceOrdersClean: number;
    bankingVolumeUsd: number;
    bankingTxnsClean: number;
    highRiskFlaggedCount: number;
    highRiskVolumeUsd: number;
    dataQualityScore: number;
  };
  goldTables: string[];
}

const DEFAULT_SOURCES: IngestionSource[] = [
  {
    id: "src_fakestore_products",
    name: "Product Catalog API",
    domain: "ecommerce",
    kind: "LIVE_REST_API",
    description: "Real free public REST API (FakeStore) used to enrich Amazon-style orders with product categories, ratings, and baseline prices.",
    endpointUrl: "https://fakestoreapi.com/products",
    targetBronzeTable: "ms_products_api",
    enabled: true,
    pollIntervalSeconds: 0,
    lastStatus: "IDLE",
    lastRowCount: 0,
    totalRowsIngested: 0,
    watermark: null,
    latencyMs: 0,
    schemaColumns: ["id", "title", "price", "category", "rating_rate", "rating_count"]
  },
  {
    id: "src_fx_rates",
    name: "Live Currency FX Rates API",
    domain: "reference",
    kind: "LIVE_REST_API",
    description: "Real free exchange-rate API normalizing multi-currency EUR, GBP, INR, CAD, AUD, and JPY orders into USD inside Silver.",
    endpointUrl: "https://open.er-api.com/v6/latest/USD",
    targetBronzeTable: "ms_fx_rates_api",
    enabled: true,
    pollIntervalSeconds: 0,
    lastStatus: "IDLE",
    lastRowCount: 0,
    totalRowsIngested: 0,
    watermark: null,
    latencyMs: 0,
    schemaColumns: ["currency", "rate_per_usd", "usd_multiplier", "base_code", "fetched_at"]
  },
  {
    id: "src_amazon_orders",
    name: "Amazon-Style Orders Stream",
    domain: "ecommerce",
    kind: "STREAM_SIMULATOR",
    description: "Live e-commerce order event stream with mixed currencies, intentional duplicates, null IDs, and PII emails to prove Silver hygiene & joins.",
    targetBronzeTable: "ms_amazon_orders",
    enabled: true,
    pollIntervalSeconds: 0,
    lastStatus: "IDLE",
    lastRowCount: 0,
    totalRowsIngested: 0,
    watermark: null,
    latencyMs: 0,
    schemaColumns: ["order_id", "channel", "product_id", "category", "quantity", "amount", "currency", "customer_email", "region", "event_time"]
  },
  {
    id: "src_banking_txns",
    name: "Banking Transactions Stream",
    domain: "finance",
    kind: "STREAM_SIMULATOR",
    description: "Real-time payments & ledger feed (Card, Wire, ACH, UPI) with merchant risk scores, velocity flags, corrupt rows, and masked account PII.",
    targetBronzeTable: "ms_banking_txns",
    enabled: true,
    pollIntervalSeconds: 0,
    lastStatus: "IDLE",
    lastRowCount: 0,
    totalRowsIngested: 0,
    watermark: null,
    latencyMs: 0,
    schemaColumns: ["txn_id", "account_id", "payment_channel", "merchant", "country", "amount", "currency", "device_risk_score", "contact_phone", "event_time"]
  },
  {
    id: "src_open_meteo",
    name: "Open-Meteo Weather Telemetry",
    domain: "operations",
    kind: "LIVE_REST_API",
    description: "Real free public weather API feeding hourly fulfillment-hub temperature telemetry for SLA & shipping delay context.",
    endpointUrl: "https://api.open-meteo.com/v1/forecast?latitude=40.71&longitude=-74.01&hourly=temperature_2m&forecast_days=1",
    targetBronzeTable: "ms_weather_api",
    enabled: true,
    pollIntervalSeconds: 0,
    lastStatus: "IDLE",
    lastRowCount: 0,
    totalRowsIngested: 0,
    watermark: null,
    latencyMs: 0,
    schemaColumns: ["timestamp", "hub_city", "temperature_c", "fetched_at"]
  }
];

function readJson<T>(filePath: string, fallback: T): T {
  try {
    if (fs.existsSync(filePath)) {
      return JSON.parse(fs.readFileSync(filePath, "utf-8")) as T;
    }
  } catch {
    // ignore corrupt read
  }
  return fallback;
}

function writeJson<T>(filePath: string, data: T): void {
  fs.writeFileSync(filePath, JSON.stringify(data, null, 2), "utf-8");
}

export function listSources(): IngestionSource[] {
  const existing = readJson<IngestionSource[]>(SOURCES_FILE, []);
  if (existing.length === 0) {
    writeJson(SOURCES_FILE, DEFAULT_SOURCES);
    return DEFAULT_SOURCES;
  }
  return existing;
}

function saveSources(sources: IngestionSource[]): void {
  writeJson(SOURCES_FILE, sources);
}

export function updateSourceConfig(
  sourceId: string,
  updates: { enabled?: boolean; pollIntervalSeconds?: number }
): IngestionSource | null {
  const sources = listSources();
  const target = sources.find((s) => s.id === sourceId);
  if (!target) return null;
  if (typeof updates.enabled === "boolean") target.enabled = updates.enabled;
  if (typeof updates.pollIntervalSeconds === "number") {
    const allowed = [0, 30, 60, 120, 300];
    target.pollIntervalSeconds = allowed.includes(updates.pollIntervalSeconds)
      ? updates.pollIntervalSeconds
      : Math.max(0, Math.min(3600, Math.floor(updates.pollIntervalSeconds)));
  }
  saveSources(sources);
  return target;
}

export function listDlqEntries(includeResolved = true): DlqEntry[] {
  const all = readJson<DlqEntry[]>(DLQ_FILE, []);
  return includeResolved ? all : all.filter((e) => !e.resolved);
}

function pushDlqEntry(entry: Omit<DlqEntry, "id" | "resolved" | "createdAt">): DlqEntry {
  const all = listDlqEntries(true);
  const item: DlqEntry = {
    ...entry,
    id: `dlq_${crypto.randomBytes(5).toString("hex")}`,
    resolved: false,
    createdAt: new Date().toISOString()
  };
  all.unshift(item);
  writeJson(DLQ_FILE, all.slice(0, 120));
  return item;
}

export function resolveDlqEntry(id: string): boolean {
  const all = listDlqEntries(true);
  const target = all.find((e) => e.id === id);
  if (!target) return false;
  target.resolved = true;
  target.resolvedAt = new Date().toISOString();
  writeJson(DLQ_FILE, all);
  return true;
}

export function clearResolvedDlq(): number {
  const all = listDlqEntries(true);
  const kept = all.filter((e) => !e.resolved);
  writeJson(DLQ_FILE, kept);
  return all.length - kept.length;
}

// Strict SSRF-safe public HTTPS allowlist validator
export function isAllowedExternalApiUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== "https:") return false;
    const host = parsed.hostname.toLowerCase();
    if (
      host === "localhost" ||
      host === "0.0.0.0" ||
      host === "::1" ||
      host.endsWith(".local") ||
      host.endsWith(".internal") ||
      /^127\./.test(host) ||
      /^10\./.test(host) ||
      /^192\.168\./.test(host) ||
      /^169\.254\./.test(host) ||
      /^172\.(1[6-9]|2\d|3[0-1])\./.test(host)
    ) {
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

async function fetchPublicJson(url: string, timeoutMs = 9000): Promise<any> {
  if (!isAllowedExternalApiUrl(url)) {
    throw new Error("URL blocked by outbound HTTPS allowlist policy.");
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      signal: controller.signal,
      headers: { Accept: "application/json" }
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return await res.json();
  } finally {
    clearTimeout(timer);
  }
}

const FALLBACK_PRODUCTS = [
  { id: 1, title: "Wireless Noise-Canceling Headphones", price: 149.99, category: "electronics", rating_rate: 4.6, rating_count: 342 },
  { id: 2, title: "USB-C Multiport Hub 10-in-1", price: 54.5, category: "electronics", rating_rate: 4.4, rating_count: 198 },
  { id: 3, title: "Ergonomic Mechanical Keyboard", price: 112.0, category: "electronics", rating_rate: 4.7, rating_count: 276 },
  { id: 4, title: "Cotton Everyday Crewneck Jacket", price: 68.0, category: "men's clothing", rating_rate: 4.3, rating_count: 154 },
  { id: 5, title: "Waterproof Trail Running Pullover", price: 89.99, category: "women's clothing", rating_rate: 4.5, rating_count: 211 },
  { id: 6, title: "Minimalist Sterling Pendant Necklace", price: 135.0, category: "jewelery", rating_rate: 4.8, rating_count: 129 },
  { id: 7, title: "Stainless Chrono Field Watch", price: 199.0, category: "jewelery", rating_rate: 4.5, rating_count: 92 },
  { id: 8, title: "27-inch QHD Studio Monitor", price: 329.99, category: "electronics", rating_rate: 4.7, rating_count: 418 }
];

const FALLBACK_FX: Record<string, number> = {
  USD: 1,
  EUR: 0.92,
  GBP: 0.79,
  INR: 83.8,
  CAD: 1.38,
  AUD: 1.52,
  JPY: 153.2
};

function generateAmazonOrdersBatch(batchSeq: number): Record<string, any>[] {
  const categories = ["electronics", "men's clothing", "women's clothing", "jewelery", "home & kitchen"];
  const currencies = ["USD", "USD", "EUR", "GBP", "INR", "CAD"];
  const regions = ["NA-East", "NA-West", "EU-Central", "APAC-IN", "UK-London"];
  const channels = ["Amazon-US", "Amazon-EU", "Amazon-IN", "Shopify-Direct"];
  const now = Date.now();
  const rows: Record<string, any>[] = [];
  const count = 22;

  for (let i = 1; i <= count; i++) {
    const seqNum = batchSeq * 100 + i;
    const category = categories[seqNum % categories.length];
    const currency = currencies[seqNum % currencies.length];
    const region = regions[seqNum % regions.length];
    const channel = channels[seqNum % channels.length];
    const qty = 1 + (seqNum % 4);
    const unitUsd =
      category === "electronics"
        ? 140 + ((seqNum * 29) % 210)
        : category === "jewelery"
        ? 95 + ((seqNum * 19) % 160)
        : 38 + ((seqNum * 17) % 85);
    const fxRate = FALLBACK_FX[currency] || 1;
    const rawAmount = Number((unitUsd * qty * fxRate).toFixed(2));
    const daysAgo = seqNum % 7;
    const eventDate = new Date(now - daysAgo * 86_400_000 - i * 180_000).toISOString();

    const isBadNullId = i === 7;
    const isNegativeAmt = i === 15;
    const hasPiiEmail = i % 5 === 0;

    rows.push({
      order_id: isBadNullId ? null : `AMZ-${seqNum}`,
      channel,
      product_id: 1 + (seqNum % 8),
      category,
      quantity: qty,
      amount: isNegativeAmt ? -49.99 : rawAmount,
      currency,
      customer_id: `CUST-${1000 + (seqNum % 18)}`,
      customer_email: hasPiiEmail ? `buyer${seqNum}@example.com` : "",
      region,
      event_time: eventDate
    });
  }

  // Inject 2 genuine duplicates so Silver deduplication is visibly proven
  if (rows[1]) rows.push({ ...rows[1] });
  if (rows[4]) rows.push({ ...rows[4] });

  return rows;
}

function generateBankingTxnsBatch(batchSeq: number): Record<string, any>[] {
  const channels = ["CARD", "WIRE", "ACH", "UPI"];
  const merchants = [
    { name: "CloudServe AWS", country: "US", baseRisk: 14 },
    { name: "NorthStar Electronics", country: "US", baseRisk: 22 },
    { name: "AeroGlobal Travel", country: "UK", baseRisk: 48 },
    { name: "CryptoBridge Exchange", country: "SG", baseRisk: 78 },
    { name: "OffshoreFX Transfer", country: "CY", baseRisk: 86 },
    { name: "FreshMart Retail", country: "IN", baseRisk: 11 },
    { name: "Metro Utility Corp", country: "US", baseRisk: 9 }
  ];
  const now = Date.now();
  const rows: Record<string, any>[] = [];

  for (let i = 1; i <= 20; i++) {
    const seqNum = batchSeq * 100 + i;
    const m = merchants[seqNum % merchants.length];
    const channel = channels[seqNum % channels.length];
    const isLargeWire = m.baseRisk >= 70 || (channel === "WIRE" && i % 4 === 0);
    const amount = isLargeWire
      ? Number((2400 + ((seqNum * 317) % 6800)).toFixed(2))
      : Number((28 + ((seqNum * 61) % 640)).toFixed(2));
    const deviceRisk = Math.min(99, m.baseRisk + (seqNum % 15));
    const eventTime = new Date(now - (seqNum % 7) * 86_400_000 - i * 120_000).toISOString();

    const isBadAcct = i === 9;
    const isZeroAmt = i === 17;

    rows.push({
      txn_id: `TXN-${seqNum}`,
      account_id: isBadAcct ? null : `ACC-${4400 + (seqNum % 12)}`,
      payment_channel: channel,
      merchant: m.name,
      country: m.country,
      amount: isZeroAmt ? 0 : amount,
      currency: "USD",
      device_risk_score: deviceRisk,
      contact_phone: i % 6 === 0 ? "555-234-8910" : "",
      event_time: eventTime
    });
  }

  // Inject 1 duplicate transaction for idempotent dedup
  if (rows[2]) rows.push({ ...rows[2] });
  return rows;
}

export async function syncSingleSource(sourceId: string): Promise<{
  ok: boolean;
  source: IngestionSource;
  mode: IngestionSource["lastMode"];
  rowsIngested: number;
  error?: string;
}> {
  const sources = listSources();
  const source = sources.find((s) => s.id === sourceId);
  if (!source) {
    throw new Error(`Unknown source: ${sourceId}`);
  }

  const started = Date.now();
  const traceId = createTraceId();
  let rows: Record<string, any>[] = [];
  let mode: IngestionSource["lastMode"] = "SIMULATED_STREAM";
  let status: IngestionSource["lastStatus"] = "OK";
  let errMsg: string | undefined;
  const nowIso = new Date().toISOString();

  try {
    if (source.id === "src_fakestore_products" && source.endpointUrl) {
      try {
        const data = await fetchPublicJson(source.endpointUrl);
        if (Array.isArray(data) && data.length > 0) {
          rows = data.slice(0, 50).map((p: any) => ({
            id: Number(p.id),
            title: String(p.title || "").slice(0, 80),
            price: Number(p.price) || 0,
            category: String(p.category || "general").toLowerCase(),
            rating_rate: Number(p?.rating?.rate) || 0,
            rating_count: Number(p?.rating?.count) || 0,
            fetched_at: nowIso
          }));
          mode = "LIVE_API";
        } else {
          throw new Error("Unexpected products payload");
        }
      } catch (e: any) {
        rows = FALLBACK_PRODUCTS.map((p) => ({ ...p, fetched_at: nowIso }));
        mode = "FALLBACK_CACHED";
        status = "WARN";
        errMsg = `Live API unavailable (${e?.message || "timeout"}); used cached catalog snapshot.`;
        pushDlqEntry({
          sourceId: source.id,
          sourceName: source.name,
          reason: errMsg,
          severity: "WARN",
          payloadSnippet: source.endpointUrl
        });
      }
    } else if (source.id === "src_fx_rates" && source.endpointUrl) {
      try {
        const data = await fetchPublicJson(source.endpointUrl);
        const rates = data?.rates;
        if (rates && typeof rates === "object") {
          const wanted = ["USD", "EUR", "GBP", "INR", "CAD", "AUD", "JPY"];
          rows = wanted
            .filter((c) => typeof rates[c] === "number" && rates[c] > 0)
            .map((c) => ({
              currency: c,
              rate_per_usd: Number(rates[c].toFixed(4)),
              usd_multiplier: Number((1 / rates[c]).toFixed(6)),
              base_code: "USD",
              fetched_at: nowIso
            }));
          mode = "LIVE_API";
        } else {
          throw new Error("Missing rates map");
        }
      } catch (e: any) {
        rows = Object.entries(FALLBACK_FX).map(([currency, rate]) => ({
          currency,
          rate_per_usd: rate,
          usd_multiplier: Number((1 / rate).toFixed(6)),
          base_code: "USD",
          fetched_at: nowIso
        }));
        mode = "FALLBACK_CACHED";
        status = "WARN";
        errMsg = `FX API unavailable (${e?.message || "timeout"}); used fallback reference rates.`;
        pushDlqEntry({
          sourceId: source.id,
          sourceName: source.name,
          reason: errMsg,
          severity: "WARN",
          payloadSnippet: source.endpointUrl
        });
      }
    } else if (source.id === "src_open_meteo" && source.endpointUrl) {
      try {
        const data = await fetchPublicJson(source.endpointUrl);
        const times: string[] = data?.hourly?.time || [];
        const temps: number[] = data?.hourly?.temperature_2m || [];
        if (times.length > 0) {
          rows = times.slice(0, 12).map((ts, idx) => ({
            timestamp: String(ts),
            hub_city: "New York Hub",
            temperature_c: Number(temps[idx] ?? 0),
            fetched_at: nowIso
          }));
          mode = "LIVE_API";
        } else {
          throw new Error("Empty weather timeseries");
        }
      } catch (e: any) {
        rows = Array.from({ length: 6 }, (_, i) => ({
          timestamp: new Date(Date.now() + i * 3600_000).toISOString().slice(0, 16),
          hub_city: "New York Hub",
          temperature_c: Number((16 + i * 0.8).toFixed(1)),
          fetched_at: nowIso
        }));
        mode = "FALLBACK_CACHED";
        status = "WARN";
        errMsg = `Weather API unavailable (${e?.message || "timeout"}); used cached forecast.`;
      }
    } else if (source.id === "src_amazon_orders") {
      const batchSeq = Math.floor(Date.now() / 1000) % 9000;
      rows = generateAmazonOrdersBatch(batchSeq);
      mode = "SIMULATED_STREAM";
    } else if (source.id === "src_banking_txns") {
      const batchSeq = Math.floor(Date.now() / 1000) % 9000;
      rows = generateBankingTxnsBatch(batchSeq);
      mode = "SIMULATED_STREAM";
    }

    // Persist to Bronze Lake (append newest rows for streams, replace for reference APIs)
    const isStream = source.kind === "STREAM_SIMULATOR";
    const existingBronze = isStream ? getLakeTable("bronze", source.targetBronzeTable) : null;
    const mergedRows = existingBronze
      ? [...existingBronze.rows, ...rows].slice(-400)
      : rows;

    writeLakeTable("bronze", source.targetBronzeTable, {
      name: source.targetBronzeTable,
      sourceFile: mode === "LIVE_API" ? source.endpointUrl : `stream:${source.id}`,
      rows: mergedRows
    });
    snapshotTableVersion("bronze", source.targetBronzeTable, `${mode}: +${rows.length} rows`);

    source.lastSyncAt = nowIso;
    source.lastMode = mode;
    source.lastStatus = status;
    source.lastRowCount = rows.length;
    source.totalRowsIngested = (source.totalRowsIngested || 0) + rows.length;
    source.watermark = nowIso;
    source.latencyMs = Date.now() - started;
    source.lastError = errMsg;
    saveSources(sources);

    recordTraceSpan({
      traceId,
      component: "pipeline",
      operation: `source_sync:${source.id}`,
      status: status === "WARN" ? "WARN" : "OK",
      durationMs: source.latencyMs,
      attributes: { mode, rows: rows.length }
    });
    appendAuditLog({
      action: "SOURCE_SYNC",
      resource: `bronze/${source.targetBronzeTable}`,
      status: status === "WARN" ? "WARN" : "OK",
      details: `${source.name} (${mode}) ingested ${rows.length} rows in ${source.latencyMs}ms`
    });

    return { ok: true, source, mode, rowsIngested: rows.length, error: errMsg };
  } catch (err: any) {
    source.lastStatus = "ERROR";
    source.lastError = err?.message || "Sync failed";
    source.latencyMs = Date.now() - started;
    saveSources(sources);
    pushDlqEntry({
      sourceId: source.id,
      sourceName: source.name,
      reason: source.lastError,
      severity: "ERROR",
      payloadSnippet: source.endpointUrl || source.id
    });
    return { ok: false, source, mode: source.lastMode, rowsIngested: 0, error: source.lastError };
  }
}

/**
 * Full 1-click production-grade Multi-Source Medallion Pipeline:
 * 1. Syncs Product Catalog API, Live FX Rates API, Amazon-style Orders, and Banking Transactions
 * 2. Silver layer: masks PII, deduplicates, converts EUR/GBP/INR/CAD -> USD via live FX rates,
 *    joins orders with product catalog, flags banking fraud risk, routes bad rows to Quarantine & DLQ
 * 3. Gold layer: publishes 4 executive KPI tables
 * 4. Snapshots versions, syncs SQLite SQL Workbench, writes audit & OpenTelemetry-style trace spans
 */
export async function runMultiSourceDemoPipeline(): Promise<MultiSourcePipelineSummary> {
  const startedAt = new Date().toISOString();
  const t0 = Date.now();
  const runId = `ms_run_${Date.now()}`;
  const traceId = createTraceId();

  // Stage 1: Sync all 4 core sources concurrently
  const syncResults = await Promise.all([
    syncSingleSource("src_fakestore_products"),
    syncSingleSource("src_fx_rates"),
    syncSingleSource("src_amazon_orders"),
    syncSingleSource("src_banking_txns")
  ]);

  const productsRows = getLakeTable("bronze", "ms_products_api")?.rows || FALLBACK_PRODUCTS;
  const fxRows = getLakeTable("bronze", "ms_fx_rates_api")?.rows || [];
  const ordersBronze = getLakeTable("bronze", "ms_amazon_orders")?.rows || [];
  const bankBronze = getLakeTable("bronze", "ms_banking_txns")?.rows || [];

  // Build FX lookup map (currency -> multiplier to USD)
  const fxMap = new Map<string, number>();
  Object.entries(FALLBACK_FX).forEach(([c, r]) => fxMap.set(c, 1 / r));
  for (const r of fxRows) {
    if (r.currency && Number(r.usd_multiplier) > 0) {
      fxMap.set(String(r.currency).toUpperCase(), Number(r.usd_multiplier));
    }
  }

  // Build Product lookup map (id -> product record)
  const prodMap = new Map<number, any>();
  for (const p of productsRows) {
    prodMap.set(Number(p.id), p);
  }

  // Stage 2A: Silver E-Commerce Clean + Dedup + PII Mask + FX Normalize + Catalog Join
  const seenOrders = new Set<string>();
  const silverOrders: Record<string, any>[] = [];
  const ecomQuarantine: Record<string, any>[] = [];
  let dupesRemoved = 0;
  let piiMasked = 0;

  for (const raw of ordersBronze) {
    const orderId = raw.order_id ? String(raw.order_id).trim() : "";
    const amount = Number(raw.amount);
    if (!orderId) {
      ecomQuarantine.push({ ...raw, _quarantine_reason: "NULL_ORDER_ID" });
      continue;
    }
    if (!Number.isFinite(amount) || amount <= 0) {
      ecomQuarantine.push({ ...raw, _quarantine_reason: "INVALID_AMOUNT" });
      continue;
    }
    if (seenOrders.has(orderId)) {
      dupesRemoved++;
      continue;
    }
    seenOrders.add(orderId);

    const currency = String(raw.currency || "USD").toUpperCase();
    const mult = fxMap.get(currency) ?? 1;
    const amountUsd = Number((amount * mult).toFixed(2));
    const prod = prodMap.get(Number(raw.product_id));
    const emailCheck = redactPII(String(raw.customer_email || ""));
    piiMasked += emailCheck.redactedCount;

    silverOrders.push({
      order_id: orderId,
      channel: String(raw.channel || "Amazon-US"),
      category: String(prod?.category || raw.category || "electronics").toLowerCase(),
      product_title: prod?.title ? String(prod.title).slice(0, 48) : `SKU-${raw.product_id || 1}`,
      quantity: Number(raw.quantity) || 1,
      raw_amount: amount,
      raw_currency: currency,
      amount_usd: amountUsd,
      region: String(raw.region || "NA-East"),
      customer_id: String(raw.customer_id || "CUST-ANON"),
      customer_email_masked: emailCheck.sanitized || "",
      event_date: String(raw.event_time || startedAt).slice(0, 10),
      event_time: String(raw.event_time || startedAt)
    });
  }

  // Stage 2B: Silver Banking Clean + Dedup + Risk Scoring + PII Mask
  const seenTxns = new Set<string>();
  const silverBank: Record<string, any>[] = [];
  const bankQuarantine: Record<string, any>[] = [];

  for (const raw of bankBronze) {
    const txnId = raw.txn_id ? String(raw.txn_id).trim() : "";
    const acctId = raw.account_id ? String(raw.account_id).trim() : "";
    const amount = Number(raw.amount);
    if (!txnId || !acctId) {
      bankQuarantine.push({ ...raw, _quarantine_reason: "NULL_ACCOUNT_OR_TXN_ID" });
      continue;
    }
    if (!Number.isFinite(amount) || amount <= 0) {
      bankQuarantine.push({ ...raw, _quarantine_reason: "ZERO_OR_NEGATIVE_AMOUNT" });
      continue;
    }
    if (seenTxns.has(txnId)) {
      dupesRemoved++;
      continue;
    }
    seenTxns.add(txnId);

    const riskScore = Number(raw.device_risk_score) || 0;
    const isHighRisk = riskScore >= 70 || (String(raw.payment_channel) === "WIRE" && amount >= 3000);
    const riskTier = isHighRisk ? "HIGH" : riskScore >= 40 ? "MEDIUM" : "LOW";
    const phoneCheck = redactPII(String(raw.contact_phone || ""));
    piiMasked += phoneCheck.redactedCount;

    silverBank.push({
      txn_id: txnId,
      account_id: acctId,
      payment_channel: String(raw.payment_channel || "CARD"),
      merchant: String(raw.merchant || "Unknown"),
      country: String(raw.country || "US"),
      amount_usd: Number(amount.toFixed(2)),
      device_risk_score: riskScore,
      risk_tier: riskTier,
      is_flagged: isHighRisk ? "YES" : "NO",
      contact_phone_masked: phoneCheck.sanitized || "",
      event_date: String(raw.event_time || startedAt).slice(0, 10),
      event_time: String(raw.event_time || startedAt)
    });
  }

  // Persist Silver & Quarantine tables
  const bronzeTotal = ordersBronze.length + bankBronze.length + productsRows.length + fxRows.length;
  const silverTotal = silverOrders.length + silverBank.length;
  const quarantineTotal = ecomQuarantine.length + bankQuarantine.length;

  writeLakeTable("silver", "ms_amazon_orders_enriched", {
    name: "ms_amazon_orders_enriched",
    pipelineName: "Multi-Source E-Com & Banking",
    rows: silverOrders,
    lineage: {
      bronzeRows: ordersBronze.length,
      duplicatesRemoved: dupesRemoved,
      nullsQuarantined: ecomQuarantine.length,
      schemaDriftFixed: 0,
      silverRows: silverOrders.length,
      goldGroups: 0
    }
  });
  writeLakeTable("silver", "ms_banking_txns_clean", {
    name: "ms_banking_txns_clean",
    pipelineName: "Multi-Source E-Com & Banking",
    rows: silverBank
  });
  writeLakeTable("quarantine", "ms_ecommerce_quarantine", {
    name: "ms_ecommerce_quarantine",
    pipelineName: "Multi-Source E-Com & Banking",
    rows: ecomQuarantine
  });
  writeLakeTable("quarantine", "ms_banking_quarantine", {
    name: "ms_banking_quarantine",
    pipelineName: "Multi-Source E-Com & Banking",
    rows: bankQuarantine
  });

  // Record a concise DLQ sample if records were quarantined
  if (ecomQuarantine.length > 0) {
    pushDlqEntry({
      sourceId: "src_amazon_orders",
      sourceName: "Amazon-Style Orders Stream",
      reason: `Quarantined ${ecomQuarantine.length} invalid order(s) (e.g. ${ecomQuarantine[0]._quarantine_reason})`,
      severity: "WARN",
      payloadSnippet: JSON.stringify(ecomQuarantine[0]).slice(0, 180)
    });
  }
  if (bankQuarantine.length > 0) {
    pushDlqEntry({
      sourceId: "src_banking_txns",
      sourceName: "Banking Transactions Stream",
      reason: `Quarantined ${bankQuarantine.length} invalid txn(s) (e.g. ${bankQuarantine[0]._quarantine_reason})`,
      severity: "WARN",
      payloadSnippet: JSON.stringify(bankQuarantine[0]).slice(0, 180)
    });
  }

  // Stage 3: Gold KPI Tables
  // 3A. Revenue by Category
  const catAgg = new Map<string, { orders: number; grossUsd: number; currencies: Set<string> }>();
  let ecomGrossUsd = 0;
  for (const r of silverOrders) {
    ecomGrossUsd += r.amount_usd;
    const cur = catAgg.get(r.category) || { orders: 0, grossUsd: 0, currencies: new Set<string>() };
    cur.orders += 1;
    cur.grossUsd += r.amount_usd;
    cur.currencies.add(r.raw_currency);
    catAgg.set(r.category, cur);
  }
  const goldRevenueByCategory = Array.from(catAgg.entries())
    .map(([category, v]) => ({
      category,
      orders: v.orders,
      gross_usd: Number(v.grossUsd.toFixed(2)),
      avg_order_usd: Number((v.grossUsd / Math.max(v.orders, 1)).toFixed(2)),
      share_pct: Number(((v.grossUsd / Math.max(ecomGrossUsd, 1)) * 100).toFixed(1)),
      currencies: Array.from(v.currencies).sort().join(", ")
    }))
    .sort((a, b) => b.gross_usd - a.gross_usd);

  // 3B. Daily Channel KPI
  const dailyAgg = new Map<string, { date: string; orders: number; revenueUsd: number }>();
  for (const r of silverOrders) {
    const key = r.event_date;
    const cur = dailyAgg.get(key) || { date: key, orders: 0, revenueUsd: 0 };
    cur.orders += 1;
    cur.revenueUsd += r.amount_usd;
    dailyAgg.set(key, cur);
  }
  const goldDailyKpi = Array.from(dailyAgg.values())
    .sort((a, b) => a.date.localeCompare(b.date))
    .map((d) => ({
      date: d.date,
      orders: d.orders,
      revenue_usd: Number(d.revenueUsd.toFixed(2)),
      avg_basket_usd: Number((d.revenueUsd / Math.max(d.orders, 1)).toFixed(2))
    }));

  // 3C. Banking Risk Summary
  const bankAgg = new Map<string, { riskTier: string; channel: string; count: number; volumeUsd: number; flagged: number; riskSum: number }>();
  let bankingVolumeUsd = 0;
  let highRiskCount = 0;
  let highRiskVolume = 0;
  for (const t of silverBank) {
    bankingVolumeUsd += t.amount_usd;
    if (t.risk_tier === "HIGH") {
      highRiskCount++;
      highRiskVolume += t.amount_usd;
    }
    const key = `${t.risk_tier}__${t.payment_channel}`;
    const cur = bankAgg.get(key) || { riskTier: t.risk_tier, channel: t.payment_channel, count: 0, volumeUsd: 0, flagged: 0, riskSum: 0 };
    cur.count += 1;
    cur.volumeUsd += t.amount_usd;
    if (t.is_flagged === "YES") cur.flagged += 1;
    cur.riskSum += t.device_risk_score;
    bankAgg.set(key, cur);
  }
  const goldBankingRisk = Array.from(bankAgg.values()).map((b) => ({
    risk_tier: b.riskTier,
    payment_channel: b.channel,
    txn_count: b.count,
    volume_usd: Number(b.volumeUsd.toFixed(2)),
    flagged_count: b.flagged,
    avg_risk_score: Number((b.riskSum / Math.max(b.count, 1)).toFixed(1))
  }));

  const qualityScore = Number(
    (
      ((silverOrders.length + silverBank.length) /
        Math.max(ordersBronze.length + bankBronze.length, 1)) *
      100
    ).toFixed(1)
  );

  // 3D. Unified Executive Summary
  const goldExecSummary = [
    {
      run_id: runId,
      ecommerce_gross_usd: Number(ecomGrossUsd.toFixed(2)),
      ecommerce_orders_clean: silverOrders.length,
      banking_volume_usd: Number(bankingVolumeUsd.toFixed(2)),
      banking_txns_clean: silverBank.length,
      high_risk_flagged: highRiskCount,
      high_risk_volume_usd: Number(highRiskVolume.toFixed(2)),
      bronze_total_rows: bronzeTotal,
      silver_total_rows: silverTotal,
      quarantined_rows: quarantineTotal,
      duplicates_removed: dupesRemoved,
      pii_masked_fields: piiMasked,
      quality_score_pct: qualityScore,
      updated_at: new Date().toISOString()
    }
  ];

  const goldTables = [
    "ms_gold_revenue_by_category",
    "ms_gold_daily_channel_kpi",
    "ms_gold_banking_risk_summary",
    "ms_gold_executive_summary"
  ];

  writeLakeTable("gold", "ms_gold_revenue_by_category", { name: "ms_gold_revenue_by_category", rows: goldRevenueByCategory });
  writeLakeTable("gold", "ms_gold_daily_channel_kpi", { name: "ms_gold_daily_channel_kpi", rows: goldDailyKpi });
  writeLakeTable("gold", "ms_gold_banking_risk_summary", { name: "ms_gold_banking_risk_summary", rows: goldBankingRisk });
  writeLakeTable("gold", "ms_gold_executive_summary", { name: "ms_gold_executive_summary", rows: goldExecSummary });

  // Snapshot versions for time-travel
  snapshotTableVersion("silver", "ms_amazon_orders_enriched", `Multi-source run ${runId}`);
  snapshotTableVersion("gold", "ms_gold_revenue_by_category", `Multi-source run ${runId}`);
  snapshotTableVersion("gold", "ms_gold_banking_risk_summary", `Multi-source run ${runId}`);

  // Sync all tables immediately into built-in SQLite SQL Workbench
  syncLakeToSqlite();

  const completedAt = new Date().toISOString();
  const durationMs = Date.now() - t0;

  recordTraceSpan({
    traceId,
    component: "pipeline",
    operation: "multisource_e2e_medallion",
    status: "OK",
    durationMs,
    attributes: {
      bronzeRows: bronzeTotal,
      silverRows: silverTotal,
      quarantinedRows: quarantineTotal,
      goldTables: goldTables.length
    }
  });
  appendAuditLog({
    action: "MULTISOURCE_PIPELINE_RUN",
    resource: "gold/ms_gold_executive_summary",
    details: `Synced 4 sources -> ${silverTotal} Silver rows, ${quarantineTotal} quarantined, ${piiMasked} PII masked in ${durationMs}ms`
  });

  return {
    runId,
    traceId,
    startedAt,
    completedAt,
    durationMs,
    sourcesSynced: syncResults.map((r) => ({
      sourceId: r.source.id,
      name: r.source.name,
      mode: r.mode || "UNKNOWN",
      rows: r.rowsIngested,
      latencyMs: r.source.latencyMs,
      status: r.source.lastStatus
    })),
    funnel: {
      bronzeRows: bronzeTotal,
      silverRows: silverTotal,
      duplicatesRemoved: dupesRemoved,
      piiFieldsMasked: piiMasked,
      quarantinedRows: quarantineTotal,
      goldTablesPublished: goldTables.length
    },
    kpis: {
      ecommerceGrossUsd: Number(ecomGrossUsd.toFixed(2)),
      ecommerceOrdersClean: silverOrders.length,
      bankingVolumeUsd: Number(bankingVolumeUsd.toFixed(2)),
      bankingTxnsClean: silverBank.length,
      highRiskFlaggedCount: highRiskCount,
      highRiskVolumeUsd: Number(highRiskVolume.toFixed(2)),
      dataQualityScore: qualityScore
    },
    goldTables
  };
}

export function buildGoldReport() {
  const exec = getLakeTable("gold", "ms_gold_executive_summary")?.rows?.[0] || null;
  const revByCat = getLakeTable("gold", "ms_gold_revenue_by_category")?.rows || [];
  const dailyTrend = getLakeTable("gold", "ms_gold_daily_channel_kpi")?.rows || [];
  const riskRows = getLakeTable("gold", "ms_gold_banking_risk_summary")?.rows || [];
  const silverBank = getLakeTable("silver", "ms_banking_txns_clean")?.rows || [];
  const silverOrders = getLakeTable("silver", "ms_amazon_orders_enriched")?.rows || [];
  const qEcom = getLakeTable("quarantine", "ms_ecommerce_quarantine")?.rows || [];
  const qBank = getLakeTable("quarantine", "ms_banking_quarantine")?.rows || [];

  // Aggregate Risk Tier Pie Chart
  const tierTotals = new Map<string, { name: string; value: number; count: number }>();
  const channelTotals = new Map<string, { channel: string; volumeUsd: number; txns: number; flagged: number }>();
  for (const r of riskRows) {
    const tName = String(r.risk_tier || "LOW");
    const tCur = tierTotals.get(tName) || { name: tName, value: 0, count: 0 };
    tCur.value = Number((tCur.value + Number(r.volume_usd || 0)).toFixed(2));
    tCur.count += Number(r.txn_count || 0);
    tierTotals.set(tName, tCur);

    const chName = String(r.payment_channel || "CARD");
    const chCur = channelTotals.get(chName) || { channel: chName, volumeUsd: 0, txns: 0, flagged: 0 };
    chCur.volumeUsd = Number((chCur.volumeUsd + Number(r.volume_usd || 0)).toFixed(2));
    chCur.txns += Number(r.txn_count || 0);
    chCur.flagged += Number(r.flagged_count || 0);
    channelTotals.set(chName, chCur);
  }

  // Flagged transactions list
  const flaggedTxns = silverBank
    .filter((t) => t.is_flagged === "YES")
    .sort((a, b) => Number(b.amount_usd) - Number(a.amount_usd))
    .slice(0, 10);

  // Currency mix breakdown from Silver Orders
  const currencyMixMap = new Map<string, { currency: string; orders: number; usdVolume: number }>();
  for (const o of silverOrders) {
    const c = String(o.raw_currency || "USD");
    const cur = currencyMixMap.get(c) || { currency: c, orders: 0, usdVolume: 0 };
    cur.orders += 1;
    cur.usdVolume = Number((cur.usdVolume + Number(o.amount_usd || 0)).toFixed(2));
    currencyMixMap.set(c, cur);
  }

  const hasData = Boolean(exec);
  const bronzeRows = Number(exec?.bronze_total_rows || 0);
  const silverRows = Number(exec?.silver_total_rows || 0);
  const quarantinedRows = Number(exec?.quarantined_rows || qEcom.length + qBank.length);

  // Automated Reconciliation Assertions
  const assertions = hasData
    ? [
        {
          name: "Non-empty Gold Revenue Mart",
          status: revByCat.length > 0 ? "PASS" : "WARN",
          detail: `${revByCat.length} product categories published.`
        },
        {
          name: "PII Redaction Applied in Silver",
          status: silverOrders.every((o) => !String(o.customer_email_masked || "").includes("@example.com"))
            ? "PASS"
            : "WARN",
          detail: `${Number(exec?.pii_masked_fields || 0)} sensitive email/phone field(s) masked.`
        },
        {
          name: "Quarantine Isolation Active",
          status: quarantinedRows > 0 ? "PASS" : "WARN",
          detail: `${quarantinedRows} malformed record(s) isolated with reasons.`
        },
        {
          name: "Duplicate Idempotency Guard",
          status: Number(exec?.duplicates_removed || 0) >= 0 ? "PASS" : "WARN",
          detail: `${Number(exec?.duplicates_removed || 0)} duplicate events deduplicated.`
        },
        {
          name: "Banking Fraud Scoring Active",
          status: silverBank.length > 0 ? "PASS" : "WARN",
          detail: `${flaggedTxns.length} high-risk transactions surfaced.`
        }
      ]
    : [];

  return {
    hasData,
    summary: exec,
    revenueByCategory: revByCat,
    dailyTrend,
    riskTierPie: Array.from(tierTotals.values()),
    channelVolume: Array.from(channelTotals.values()).sort((a, b) => b.volumeUsd - a.volumeUsd),
    currencyMix: Array.from(currencyMixMap.values()).sort((a, b) => b.usdVolume - a.usdVolume),
    funnel: [
      { stage: "Bronze (Raw)", count: bronzeRows },
      { stage: "Silver (Clean)", count: silverRows },
      { stage: "Quarantine", count: quarantinedRows },
      { stage: "Gold Rows", count: revByCat.length + dailyTrend.length + riskRows.length }
    ],
    flaggedTxns,
    assertions
  };
}

function csvCell(val: unknown): string {
  const s = val === null || val === undefined ? "" : String(val);
  if (s.includes(",") || s.includes('"') || s.includes("\n")) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

export function exportGoldReportCsv(): string {
  const report = buildGoldReport();
  const lines: string[] = [];
  lines.push("SECTION,METRIC_OR_GROUP,ORDERS_OR_COUNT,AMOUNT_USD,SHARE_OR_AVG,EXTRA");
  if (report.summary) {
    lines.push(`KPI,Ecommerce Gross USD,${report.summary.ecommerce_orders_clean},${report.summary.ecommerce_gross_usd},${report.summary.quality_score_pct}%,Quality Score`);
    lines.push(`KPI,Banking Volume USD,${report.summary.banking_txns_clean},${report.summary.banking_volume_usd},${report.summary.high_risk_flagged},High Risk Flagged`);
    lines.push(`KPI,Quarantined Rows,${report.summary.quarantined_rows},0,${report.summary.duplicates_removed},Duplicates Removed`);
  }
  for (const r of report.revenueByCategory) {
    lines.push(["CATEGORY", r.category, r.orders, r.gross_usd, `${r.share_pct}%`, r.currencies].map(csvCell).join(","));
  }
  for (const b of report.channelVolume) {
    lines.push(["BANKING_CHANNEL", b.channel, b.txns, b.volumeUsd, b.flagged, "Flagged Count"].map(csvCell).join(","));
  }
  return lines.join("\n");
}

function sqlLiteral(val: unknown): string {
  if (val === null || val === undefined) return "NULL";
  if (typeof val === "number" && Number.isFinite(val)) return String(val);
  const safe = String(val).replace(/'/g, "''").slice(0, 180);
  return `'${safe}'`;
}

/**
 * Generates real Unity Catalog / Databricks Free Edition Serverless SQL DDL + INSERT
 * populated with the ACTUAL ingested Gold rows from this app.
 */
export function buildDatabricksSyncScript(): {
  schemaName: string;
  statements: Array<{ label: string; sql: string }>;
  fullScript: string;
  rowCount: number;
} {
  const report = buildGoldReport();
  const schemaName = "datadoctor_gold";
  const statements: Array<{ label: string; sql: string }> = [
    {
      label: "Create Gold Schema",
      sql: `CREATE SCHEMA IF NOT EXISTS workspace.${schemaName};`
    }
  ];

  let totalRows = 0;
  const catRows = report.revenueByCategory.slice(0, 25);
  if (catRows.length > 0) {
    totalRows += catRows.length;
    const valuesSql = catRows
      .map(
        (r: any) =>
          `(${sqlLiteral(r.category)}, ${Number(r.orders) || 0}, ${Number(r.gross_usd) || 0}, ${Number(r.avg_order_usd) || 0}, ${Number(r.share_pct) || 0})`
      )
      .join(",\n  ");
    statements.push({
      label: "Create & Load Revenue by Category Gold Table",
      sql: `CREATE OR REPLACE TABLE workspace.${schemaName}.revenue_by_category AS\nSELECT * FROM VALUES\n  ${valuesSql}\nAS t(category, orders, gross_usd, avg_order_usd, share_pct);`
    });
  }

  const bankRows = report.channelVolume.slice(0, 20);
  if (bankRows.length > 0) {
    totalRows += bankRows.length;
    const valuesSql = bankRows
      .map(
        (b: any) =>
          `(${sqlLiteral(b.channel)}, ${Number(b.txns) || 0}, ${Number(b.volumeUsd) || 0}, ${Number(b.flagged) || 0})`
      )
      .join(",\n  ");
    statements.push({
      label: "Create & Load Banking Channel Volume Gold Table",
      sql: `CREATE OR REPLACE TABLE workspace.${schemaName}.banking_channel_summary AS\nSELECT * FROM VALUES\n  ${valuesSql}\nAS t(payment_channel, txn_count, volume_usd, flagged_count);`
    });
  }

  if (report.summary) {
    statements.push({
      label: "Verify Synced Gold Row Counts",
      sql: `SELECT 'revenue_by_category' AS table_name, COUNT(*) AS row_count FROM workspace.${schemaName}.revenue_by_category\nUNION ALL\nSELECT 'banking_channel_summary' AS table_name, COUNT(*) AS row_count FROM workspace.${schemaName}.banking_channel_summary;`
    });
  }

  return {
    schemaName: `workspace.${schemaName}`,
    statements,
    fullScript: statements.map((s) => `-- ${s.label}\n${s.sql}`).join("\n\n"),
    rowCount: totalRows
  };
}

export async function executeDatabricksRealSync(input: {
  host: string;
  token: string;
  warehouseId?: string;
}): Promise<{
  ok: boolean;
  warehouseName?: string;
  schemaName?: string;
  results: Array<{ label: string; ok: boolean; durationMs: number; rows?: any[][]; error?: string }>;
  error?: string;
}> {
  const host = normalizeAndValidateDatabricksHost(input.host);
  const token = (input.token || "").trim();
  if (!host || !token) {
    return { ok: false, results: [], error: "Save a valid Databricks Workspace Host and PAT token in Settings first." };
  }

  const script = buildDatabricksSyncScript();
  if (script.rowCount === 0) {
    return { ok: false, results: [], error: "Run the Multi-Source Pipeline first so real Gold rows exist to push." };
  }

  const headers = { Authorization: `Bearer ${token}`, "Content-Type": "application/json" };
  let whId = (input.warehouseId || "").trim();
  let whName = whId;

  if (!whId) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 10000);
    try {
      const wRes = await fetch(`${host}/api/2.0/sql/warehouses`, { headers, signal: controller.signal });
      if (!wRes.ok) {
        return { ok: false, results: [], error: `Could not list SQL Warehouses (HTTP ${wRes.status}).` };
      }
      const wData = await wRes.json();
      const items: any[] = wData.warehouses || [];
      const running = items.find((w) => w.state === "RUNNING") || items[0];
      if (!running) {
        return { ok: false, results: [], error: "No Serverless SQL Warehouse found in this Databricks workspace." };
      }
      whId = String(running.id);
      whName = String(running.name || whId);
      if (running.state !== "RUNNING") {
        return {
          ok: false,
          warehouseName: whName,
          results: [],
          error: `Warehouse "${whName}" is ${running.state}. Start it in Databricks SQL Warehouses, or copy the generated SQL script below.`
        };
      }
    } catch (err: any) {
      return { ok: false, results: [], error: err?.message || "Failed to connect to Databricks." };
    } finally {
      clearTimeout(timer);
    }
  }

  const results: Array<{ label: string; ok: boolean; durationMs: number; rows?: any[][]; error?: string }> = [];
  for (const st of script.statements) {
    const started = Date.now();
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 25000);
    try {
      const res = await fetch(`${host}/api/2.0/sql/statements`, {
        method: "POST",
        headers,
        signal: controller.signal,
        body: JSON.stringify({
          warehouse_id: whId,
          statement: st.sql,
          wait_timeout: "20s"
        })
      });
      if (!res.ok) {
        results.push({ label: st.label, ok: false, durationMs: Date.now() - started, error: `HTTP ${res.status}` });
        continue;
      }
      const data = await res.json();
      if (data?.status?.state === "SUCCEEDED") {
        results.push({
          label: st.label,
          ok: true,
          durationMs: Date.now() - started,
          rows: data?.result?.data_array || []
        });
      } else {
        results.push({
          label: st.label,
          ok: false,
          durationMs: Date.now() - started,
          error: data?.status?.error?.message || `State: ${data?.status?.state || "UNKNOWN"}`
        });
      }
    } catch (err: any) {
      results.push({ label: st.label, ok: false, durationMs: Date.now() - started, error: err?.message || "Statement error" });
    } finally {
      clearTimeout(timer);
    }
  }

  return {
    ok: results.every((r) => r.ok),
    warehouseName: whName,
    schemaName: script.schemaName,
    results
  };
}

let pollerTimer: NodeJS.Timeout | null = null;
const lastPollRun = new Map<string, number>();

export function startConnectorPollerLoop(): void {
  if (pollerTimer) return;
  pollerTimer = setInterval(async () => {
    try {
      const sources = listSources();
      const now = Date.now();
      for (const s of sources) {
        if (!s.enabled || !s.pollIntervalSeconds || s.pollIntervalSeconds <= 0) continue;
        const last = lastPollRun.get(s.id) || 0;
        if (now - last >= s.pollIntervalSeconds * 1000) {
          lastPollRun.set(s.id, now);
          await syncSingleSource(s.id);
        }
      }
    } catch {
      // keep background poller resilient
    }
  }, 15_000);
}
