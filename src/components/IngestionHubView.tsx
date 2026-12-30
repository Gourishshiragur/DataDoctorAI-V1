import React, { useEffect, useState } from "react";
import {
  Globe,
  Play,
  RefreshCw,
  CheckCircle2,
  AlertTriangle,
  Database,
  Clock,
  Activity,
  Trash2,
  ArrowRight,
  Radio,
  ShieldCheck
} from "lucide-react";

interface IngestionSource {
  id: string;
  name: string;
  domain: string;
  kind: "LIVE_REST_API" | "STREAM_SIMULATOR";
  description: string;
  endpointUrl?: string;
  targetBronzeTable: string;
  enabled: boolean;
  pollIntervalSeconds: number;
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

interface DlqEntry {
  id: string;
  sourceId: string;
  sourceName: string;
  reason: string;
  severity: "WARN" | "ERROR";
  payloadSnippet: string;
  resolved: boolean;
  createdAt: string;
}

interface MultiSourceSummary {
  runId: string;
  traceId: string;
  durationMs: number;
  sourcesSynced: Array<{ sourceId: string; name: string; mode: string; rows: number; latencyMs: number; status: string }>;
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

interface IngestionHubViewProps {
  onNavigateToReport?: () => void;
  onNavigateToLake?: () => void;
  onRefreshData?: () => void;
}

const DOMAIN_COLORS: Record<string, string> = {
  ecommerce: "text-cyan-400",
  finance: "text-amber-400",
  reference: "text-emerald-400",
  operations: "text-indigo-400"
};

export default function IngestionHubView({
  onNavigateToReport,
  onNavigateToLake,
  onRefreshData
}: IngestionHubViewProps) {
  const [sources, setSources] = useState<IngestionSource[]>([]);
  const [dlq, setDlq] = useState<DlqEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [syncingId, setSyncingId] = useState<string | null>(null);
  const [runningE2E, setRunningE2E] = useState(false);
  const [lastSummary, setLastSummary] = useState<MultiSourceSummary | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const loadAll = async () => {
    setLoading(true);
    try {
      const [sRes, dRes] = await Promise.all([fetch("/api/sources"), fetch("/api/dlq")]);
      if (sRes.ok) {
        const sData = await sRes.json();
        setSources(sData.sources || []);
      }
      if (dRes.ok) {
        setDlq(await dRes.json());
      }
    } catch (err: any) {
      setErrorMsg(err?.message || "Failed to load sources.");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadAll();
  }, []);

  const handleSyncSource = async (id: string) => {
    setSyncingId(id);
    setErrorMsg(null);
    try {
      const res = await fetch(`/api/sources/${encodeURIComponent(id)}/sync`, { method: "POST" });
      const data = await res.json();
      if (!res.ok && !data.ok) {
        setErrorMsg(data.error || "Sync failed.");
      }
      await loadAll();
      onRefreshData?.();
    } catch (err: any) {
      setErrorMsg(err?.message || "Failed to sync source.");
    } finally {
      setSyncingId(null);
    }
  };

  const handleUpdatePoll = async (id: string, pollIntervalSeconds: number) => {
    await fetch(`/api/sources/${encodeURIComponent(id)}/toggle`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ pollIntervalSeconds, enabled: true })
    });
    loadAll();
  };

  const handleRunE2E = async () => {
    setRunningE2E(true);
    setErrorMsg(null);
    try {
      const res = await fetch("/api/pipelines/run-multisource", { method: "POST" });
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error || "Pipeline execution failed.");
      }
      setLastSummary(data.summary);
      await loadAll();
      onRefreshData?.();
    } catch (err: any) {
      setErrorMsg(err?.message || "Multi-source pipeline failed.");
    } finally {
      setRunningE2E(false);
    }
  };

  const handleResolveDlq = async (id: string) => {
    await fetch(`/api/dlq/${encodeURIComponent(id)}/resolve`, { method: "POST" });
    loadAll();
  };

  const handleClearResolved = async () => {
    await fetch("/api/dlq", { method: "DELETE" });
    loadAll();
  };

  const openDlqCount = dlq.filter((e) => !e.resolved).length;
  const totalIngested = sources.reduce((sum, s) => sum + (s.totalRowsIngested || 0), 0);
  const liveApiCount = sources.filter((s) => s.kind === "LIVE_REST_API").length;

  return (
    <div id="ingestion-hub-view" className="space-y-6">
      {/* Header */}
      <div className="bg-slate-900 border border-slate-800 rounded-2xl p-6 flex flex-col xl:flex-row justify-between items-start xl:items-center gap-5">
        <div className="space-y-1.5 max-w-3xl">
          <span className="text-[11px] font-mono uppercase tracking-wider text-cyan-400">
            Multi-Source Ingestion Layer · Bronze → Silver Join → Quarantine → Gold
          </span>
          <h2 className="text-xl font-bold text-white tracking-tight">Live Sources &amp; Ingestion Hub</h2>
          <p className="text-xs text-slate-300 leading-relaxed">
            Ingest real free public REST APIs (Products, Currency FX, Weather) alongside live Amazon-style e-commerce orders and Banking transactions—complete with watermarks, auto-polling, cross-source FX joins, PII masking, and a Dead-Letter Queue.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          <button
            type="button"
            onClick={handleRunE2E}
            disabled={runningE2E}
            className="px-4 py-2.5 rounded-lg bg-cyan-500 hover:bg-cyan-400 disabled:opacity-50 text-slate-950 font-semibold text-xs flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
          >
            {runningE2E ? <RefreshCw className="h-3.5 w-3.5 animate-spin" /> : <Play className="h-3.5 w-3.5 fill-slate-950" />}
            {runningE2E ? "Running Multi-Source Pipeline..." : "Run 1-Click End-to-End Demo"}
          </button>
          {onNavigateToReport && (
            <button
              type="button"
              onClick={onNavigateToReport}
              className="px-3.5 py-2.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-100 text-xs font-medium flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
            >
              View Gold Charts <ArrowRight className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="p-4 bg-slate-900 border border-slate-800 rounded-xl">
          <span className="text-[11px] text-slate-400 block">Connected Sources</span>
          <span className="text-lg font-bold font-mono text-white mt-0.5 block tabular-nums">{sources.length}</span>
          <span className="text-[10px] text-emerald-400">{liveApiCount} live REST APIs + 2 streams</span>
        </div>
        <div className="p-4 bg-slate-900 border border-slate-800 rounded-xl">
          <span className="text-[11px] text-slate-400 block">Total Rows Ingested</span>
          <span className="text-lg font-bold font-mono text-cyan-400 mt-0.5 block tabular-nums">{totalIngested}</span>
          <span className="text-[10px] text-slate-400">Persisted in local Bronze lake</span>
        </div>
        <div className="p-4 bg-slate-900 border border-slate-800 rounded-xl">
          <span className="text-[11px] text-slate-400 block">Open DLQ Items</span>
          <span className={`text-lg font-bold font-mono mt-0.5 block tabular-nums ${openDlqCount > 0 ? "text-amber-400" : "text-emerald-400"}`}>
            {openDlqCount}
          </span>
          <span className="text-[10px] text-slate-400">Quarantined &amp; API retry alerts</span>
        </div>
        <div className="p-4 bg-slate-900 border border-slate-800 rounded-xl">
          <span className="text-[11px] text-slate-400 block">Outbound Guard</span>
          <span className="text-sm font-bold font-mono text-emerald-400 mt-1 flex items-center gap-1.5">
            <ShieldCheck className="h-4 w-4" /> HTTPS ONLY
          </span>
          <span className="text-[10px] text-slate-400">Private hosts blocked + 9s timeout</span>
        </div>
      </div>

      {errorMsg && (
        <div className="p-3 bg-rose-500/10 border border-rose-500/25 rounded-lg text-xs text-rose-300 flex items-center gap-2">
          <AlertTriangle className="h-4 w-4 shrink-0" />
          {errorMsg}
        </div>
      )}

      {/* Last End-to-End Multi-Source Pipeline Summary */}
      {lastSummary && (
        <div className="bg-slate-900 border border-emerald-500/30 rounded-2xl p-5 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <CheckCircle2 className="h-4 w-4 text-emerald-400 shrink-0" />
              <span className="text-sm font-semibold text-white">
                End-to-End Multi-Source Pipeline Completed ({lastSummary.durationMs}ms)
              </span>
            </div>
            <span className="text-[11px] font-mono text-slate-400">Trace: {lastSummary.traceId}</span>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5 text-center">
            <div className="p-2.5 bg-slate-950 border border-slate-800 rounded-lg">
              <span className="text-[10px] text-slate-400 block">Bronze Raw</span>
              <span className="text-sm font-bold font-mono text-amber-300 tabular-nums">{lastSummary.funnel.bronzeRows}</span>
            </div>
            <div className="p-2.5 bg-slate-950 border border-slate-800 rounded-lg">
              <span className="text-[10px] text-slate-400 block">Silver Clean</span>
              <span className="text-sm font-bold font-mono text-cyan-300 tabular-nums">{lastSummary.funnel.silverRows}</span>
            </div>
            <div className="p-2.5 bg-slate-950 border border-slate-800 rounded-lg">
              <span className="text-[10px] text-slate-400 block">Dupes Removed</span>
              <span className="text-sm font-bold font-mono text-white tabular-nums">{lastSummary.funnel.duplicatesRemoved}</span>
            </div>
            <div className="p-2.5 bg-slate-950 border border-slate-800 rounded-lg">
              <span className="text-[10px] text-slate-400 block">PII Masked</span>
              <span className="text-sm font-bold font-mono text-amber-400 tabular-nums">{lastSummary.funnel.piiFieldsMasked}</span>
            </div>
            <div className="p-2.5 bg-slate-950 border border-slate-800 rounded-lg">
              <span className="text-[10px] text-slate-400 block">Quarantined</span>
              <span className="text-sm font-bold font-mono text-rose-400 tabular-nums">{lastSummary.funnel.quarantinedRows}</span>
            </div>
            <div className="p-2.5 bg-slate-950 border border-slate-800 rounded-lg">
              <span className="text-[10px] text-slate-400 block">Gold Marts</span>
              <span className="text-sm font-bold font-mono text-emerald-400 tabular-nums">{lastSummary.funnel.goldTablesPublished}</span>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 text-xs pt-1">
            <div className="text-slate-300 font-mono">
              E-Com: <span className="text-emerald-400 font-semibold">${lastSummary.kpis.ecommerceGrossUsd.toLocaleString()}</span> ·
              Banking: <span className="text-cyan-400 font-semibold">${lastSummary.kpis.bankingVolumeUsd.toLocaleString()}</span> ·
              Flagged Risk: <span className="text-rose-400 font-semibold">{lastSummary.kpis.highRiskFlaggedCount}</span>
            </div>
            <div className="flex items-center gap-2">
              {onNavigateToLake && (
                <button
                  type="button"
                  onClick={onNavigateToLake}
                  className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs text-white cursor-pointer"
                >
                  Inspect Tables
                </button>
              )}
              {onNavigateToReport && (
                <button
                  type="button"
                  onClick={onNavigateToReport}
                  className="px-3 py-1.5 rounded-lg bg-emerald-500/20 hover:bg-emerald-500/30 border border-emerald-500/30 text-xs text-emerald-300 font-semibold cursor-pointer"
                >
                  Open Gold Report Charts →
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Free Tier Honesty Note */}
      <div className="p-3.5 rounded-xl bg-slate-900/70 border border-slate-800 text-[11px] text-slate-300 flex items-start gap-2.5">
        <Radio className="h-4 w-4 text-cyan-400 shrink-0 mt-0.5" />
        <span>
          <strong className="text-white">100% Free Real Engineering Design:</strong> Live product catalog, currency exchange rates, and weather telemetry pull from real free public HTTPS APIs. Because live production Amazon SP-API and banking/Plaid accounts require business approval, the Amazon Orders and Banking Transactions streams run realistic multi-currency, duplicate, null, PII, and fraud-scoring batches through the exact same Bronze → Silver → Quarantine → Gold engine.
        </span>
      </div>

      {/* Connector Cards Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {loading ? (
          <div className="col-span-2 p-8 text-center text-xs text-slate-400">Loading connectors...</div>
        ) : (
          sources.map((src) => {
            const isSyncing = syncingId === src.id;
            return (
              <div key={src.id} className="bg-slate-900 border border-slate-800 rounded-xl p-5 flex flex-col justify-between gap-4">
                <div className="space-y-2.5">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <Globe className={`h-4 w-4 shrink-0 ${DOMAIN_COLORS[src.domain] || "text-cyan-400"}`} />
                        <h3 className="text-sm font-semibold text-white">{src.name}</h3>
                        <span className="text-[10px] font-mono text-slate-400 uppercase">
                          {src.kind === "LIVE_REST_API" ? "LIVE API" : "STREAM"}
                        </span>
                      </div>
                      <p className="text-[11px] text-slate-400 mt-1 leading-relaxed">{src.description}</p>
                    </div>
                    <span
                      className={`text-[10px] font-mono font-semibold shrink-0 ${
                        src.lastStatus === "OK"
                          ? "text-emerald-400"
                          : src.lastStatus === "WARN"
                          ? "text-amber-400"
                          : src.lastStatus === "ERROR"
                          ? "text-rose-400"
                          : "text-slate-500"
                      }`}
                    >
                      {src.lastStatus}
                    </span>
                  </div>

                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 text-[11px] font-mono bg-slate-950 border border-slate-800 rounded-lg p-2.5">
                    <div>
                      <span className="text-[10px] text-slate-500 block">Bronze Table</span>
                      <span className="text-slate-200 truncate block">{src.targetBronzeTable}</span>
                    </div>
                    <div>
                      <span className="text-[10px] text-slate-500 block">Total Rows</span>
                      <span className="text-cyan-400 tabular-nums">{src.totalRowsIngested}</span>
                    </div>
                    <div>
                      <span className="text-[10px] text-slate-500 block">Latency / Mode</span>
                      <span className="text-slate-300 tabular-nums">
                        {src.latencyMs ? `${src.latencyMs}ms` : "—"} {src.lastMode === "LIVE_API" ? "· LIVE" : src.lastMode === "FALLBACK_CACHED" ? "· CACHED" : ""}
                      </span>
                    </div>
                  </div>

                  {src.watermark && (
                    <p className="text-[10px] font-mono text-slate-500 flex items-center gap-1.5">
                      <Clock className="h-3 w-3 shrink-0" />
                      Watermark: {new Date(src.watermark).toLocaleString()}
                    </p>
                  )}
                  {src.lastError && (
                    <p className="text-[11px] text-amber-300 bg-amber-500/10 border border-amber-500/20 rounded-lg px-2.5 py-1.5">
                      {src.lastError}
                    </p>
                  )}
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-800">
                  <div className="flex items-center gap-2">
                    <span className="text-[11px] text-slate-400">Auto-poll:</span>
                    <select
                      value={src.pollIntervalSeconds}
                      onChange={(e) => handleUpdatePoll(src.id, Number(e.target.value))}
                      className="bg-slate-950 border border-slate-800 rounded px-2 py-1 text-[11px] font-mono text-slate-200 focus:outline-none focus:border-cyan-500"
                    >
                      <option value={0}>Manual</option>
                      <option value={60}>Every 60s</option>
                      <option value={120}>Every 2m</option>
                      <option value={300}>Every 5m</option>
                    </select>
                  </div>

                  <button
                    type="button"
                    onClick={() => handleSyncSource(src.id)}
                    disabled={isSyncing}
                    className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-xs text-white font-medium flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                  >
                    {isSyncing ? <RefreshCw className="h-3.5 w-3.5 animate-spin text-cyan-400" /> : <Database className="h-3.5 w-3.5 text-cyan-400" />}
                    {isSyncing ? "Syncing..." : "Sync Now"}
                  </button>
                </div>
              </div>
            );
          })
        )}
      </div>

      {/* Dead-Letter Queue (DLQ) */}
      <div className="bg-slate-900 border border-slate-800 rounded-xl p-5 space-y-3">
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <h3 className="text-sm font-semibold text-white flex items-center gap-2">
            <Activity className="h-4 w-4 text-amber-400" />
            Dead-Letter Queue (DLQ) &amp; Quarantine Alerts ({dlq.length})
          </h3>
          {dlq.some((e) => e.resolved) && (
            <button
              type="button"
              onClick={handleClearResolved}
              className="text-[11px] text-slate-400 hover:text-rose-400 flex items-center gap-1 cursor-pointer"
            >
              <Trash2 className="h-3 w-3" />
              Clear Resolved
            </button>
          )}
        </div>

        {dlq.length === 0 ? (
          <p className="text-xs text-slate-400">
            No DLQ events yet. Run the 1-click end-to-end demo to see quarantined null/negative records and API fallback alerts isolated safely.
          </p>
        ) : (
          <div className="space-y-2 max-h-[280px] overflow-y-auto pr-1">
            {dlq.slice(0, 20).map((entry) => (
              <div
                key={entry.id}
                className={`p-3 rounded-lg border text-xs flex flex-col sm:flex-row sm:items-center justify-between gap-2 ${
                  entry.resolved
                    ? "bg-slate-950/60 border-slate-800/60 opacity-65"
                    : "bg-slate-950 border-amber-500/25"
                }`}
              >
                <div className="min-w-0 space-y-0.5">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="font-semibold text-white">{entry.sourceName}</span>
                    <span className="text-[10px] font-mono text-amber-400">{entry.severity}</span>
                    <span className="text-[10px] font-mono text-slate-500">
                      {new Date(entry.createdAt).toLocaleTimeString()}
                    </span>
                  </div>
                  <p className="text-[11px] text-slate-300">{entry.reason}</p>
                  <p className="text-[10px] font-mono text-slate-500 truncate">{entry.payloadSnippet}</p>
                </div>
                {entry.resolved ? (
                  <span className="text-[10px] font-mono text-emerald-400 shrink-0">RESOLVED</span>
                ) : (
                  <button
                    type="button"
                    onClick={() => handleResolveDlq(entry.id)}
                    className="px-2.5 py-1 rounded bg-slate-800 hover:bg-slate-700 text-[11px] text-white shrink-0 cursor-pointer self-start sm:self-center"
                  >
                    Mark Resolved
                  </button>
                )}
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
