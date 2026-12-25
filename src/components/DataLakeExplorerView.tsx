import React, { useState, useEffect, useMemo } from "react";
import {
  Database,
  Layers,
  Search,
  Download,
  RefreshCw,
  ArrowRight,
  Play,
  AlertTriangle,
  CheckCircle2,
  FileSpreadsheet,
  Table2,
  Sparkles,
  Filter,
  Globe,
  Webhook,
  Copy,
  Check,
  History,
  GitBranch,
  ShieldAlert
} from "lucide-react";
import { LakeTableSummary, LakeTableDetail, TableVersionMeta, ColumnLineageEdge, PIIScanReport } from "../types";

interface DataLakeExplorerViewProps {
  onRunSamplePipeline?: () => void;
  onNavigateToBuilder?: () => void;
}

type LayerFilter = "all" | "bronze" | "silver" | "quarantine" | "gold";

const LAYER_META: Record<
  Exclude<LayerFilter, "all">,
  { label: string; text: string; bg: string; border: string }
> = {
  bronze: {
    label: "Bronze",
    text: "text-amber-300",
    bg: "bg-amber-500/10",
    border: "border-amber-500/25"
  },
  silver: {
    label: "Silver",
    text: "text-cyan-300",
    bg: "bg-cyan-500/10",
    border: "border-cyan-500/25"
  },
  quarantine: {
    label: "Quarantine",
    text: "text-rose-300",
    bg: "bg-rose-500/10",
    border: "border-rose-500/25"
  },
  gold: {
    label: "Gold",
    text: "text-emerald-300",
    bg: "bg-emerald-500/10",
    border: "border-emerald-500/25"
  }
};

function formatBytes(bytes: number): string {
  if (!bytes || bytes <= 0) return "0 B";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function escapeCSVValue(val: unknown): string {
  if (val === null || val === undefined) return "";
  const str = typeof val === "object" ? JSON.stringify(val) : String(val);
  if (str.includes(",") || str.includes('"') || str.includes("\n")) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export default function DataLakeExplorerView({
  onRunSamplePipeline,
  onNavigateToBuilder
}: DataLakeExplorerViewProps) {
  const [tables, setTables] = useState<LakeTableSummary[]>([]);
  const [loadingList, setLoadingList] = useState(true);
  const [layerFilter, setLayerFilter] = useState<LayerFilter>("all");
  const [selectedRef, setSelectedRef] = useState<{ layer: string; id: string } | null>(null);
  const [detail, setDetail] = useState<LakeTableDetail | null>(null);
  const [loadingDetail, setLoadingDetail] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [activeSubView, setActiveSubView] = useState<"rows" | "schema" | "lineage" | "versions" | "pii">("rows");
  const [versions, setVersions] = useState<TableVersionMeta[]>([]);
  const [lineageEdges, setLineageEdges] = useState<ColumnLineageEdge[]>([]);
  const [piiReport, setPiiReport] = useState<PIIScanReport | null>(null);
  const [snapshotting, setSnapshotting] = useState(false);
  const [loadingSample, setLoadingSample] = useState(false);
  const [statusNote, setStatusNote] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [showIngestPanel, setShowIngestPanel] = useState(false);
  const [ingestTab, setIngestTab] = useState<"url" | "webhook">("url");
  const [apiUrl, setApiUrl] = useState("https://fakestoreapi.com/products");
  const [sourceName, setSourceName] = useState("ecommerce_products_api");
  const [ingestingUrl, setIngestingUrl] = useState(false);
  const [testingWebhook, setTestingWebhook] = useState(false);
  const [copiedWebhook, setCopiedWebhook] = useState(false);

  const fetchTables = async (preserveSelection = true) => {
    setLoadingList(true);
    setErrorMsg(null);
    try {
      const res = await fetch("/api/lake/tables");
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data: LakeTableSummary[] = await res.json();
      setTables(data);

      if (data.length > 0) {
        if (
          preserveSelection &&
          selectedRef &&
          data.some((t) => t.layer === selectedRef.layer && t.id === selectedRef.id)
        ) {
          // keep current selection
        } else {
          // Prefer Gold, then Silver, then Bronze
          const preferred =
            data.find((t) => t.layer === "gold") ||
            data.find((t) => t.layer === "silver") ||
            data[0];
          setSelectedRef({ layer: preferred.layer, id: preferred.id });
        }
      } else {
        setSelectedRef(null);
        setDetail(null);
      }
    } catch (err: any) {
      setErrorMsg(err?.message || "Failed to load local lake tables.");
    } finally {
      setLoadingList(false);
    }
  };

  useEffect(() => {
    fetchTables(false);
  }, []);

  useEffect(() => {
    if (!selectedRef) {
      setDetail(null);
      return;
    }
    let cancelled = false;
    setLoadingDetail(true);
    fetch(`/api/lake/table/${encodeURIComponent(selectedRef.layer)}/${encodeURIComponent(selectedRef.id)}`)
      .then((res) => {
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        return res.json();
      })
      .then((data: LakeTableDetail) => {
        if (!cancelled) {
          setDetail(data);
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setErrorMsg(err?.message || "Failed to load table rows.");
        }
      })
      .finally(() => {
        if (!cancelled) setLoadingDetail(false);
      });

    const encLayer = encodeURIComponent(selectedRef.layer);
    const encId = encodeURIComponent(selectedRef.id);
    fetch(`/api/lake/versions/${encLayer}/${encId}`)
      .then((r) => (r.ok ? r.json() : []))
      .then((v) => { if (!cancelled) setVersions(v); })
      .catch(() => {});
    fetch(`/api/lake/lineage/${encLayer}/${encId}`)
      .then((r) => (r.ok ? r.json() : []))
      .then((l) => { if (!cancelled) setLineageEdges(l); })
      .catch(() => {});
    fetch(`/api/lake/pii/${encLayer}/${encId}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((p) => { if (!cancelled) setPiiReport(p); })
      .catch(() => {});

    return () => {
      cancelled = true;
    };
  }, [selectedRef]);

  const handleSaveSnapshot = async () => {
    if (!selectedRef) return;
    setSnapshotting(true);
    try {
      const res = await fetch(
        `/api/lake/snapshot/${encodeURIComponent(selectedRef.layer)}/${encodeURIComponent(selectedRef.id)}`,
        { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ note: "Manual UI snapshot" }) }
      );
      const data = await res.json();
      if (data.success) {
        setStatusNote(`Saved snapshot v${data.snapshot.version} for ${selectedRef.layer}/${selectedRef.id}.`);
        const vRes = await fetch(`/api/lake/versions/${encodeURIComponent(selectedRef.layer)}/${encodeURIComponent(selectedRef.id)}`);
        if (vRes.ok) setVersions(await vRes.json());
      }
    } finally {
      setSnapshotting(false);
    }
  };

  const handleRollback = async (version: number) => {
    if (!selectedRef) return;
    const res = await fetch(
      `/api/lake/rollback/${encodeURIComponent(selectedRef.layer)}/${encodeURIComponent(selectedRef.id)}`,
      { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ version }) }
    );
    const data = await res.json();
    if (data.success) {
      setStatusNote(`Rolled back ${selectedRef.layer}/${selectedRef.id} to version v${version}.`);
      setSelectedRef({ ...selectedRef });
    } else {
      setErrorMsg(data.error || "Rollback failed.");
    }
  };

  const filteredTables = useMemo(() => {
    if (layerFilter === "all") return tables;
    return tables.filter((t) => t.layer === layerFilter);
  }, [tables, layerFilter]);

  const layerCounts = useMemo(() => {
    const counts = { all: tables.length, bronze: 0, silver: 0, quarantine: 0, gold: 0 };
    for (const t of tables) {
      counts[t.layer] = (counts[t.layer] || 0) + 1;
    }
    return counts;
  }, [tables]);

  const hasProcessedLayers = layerCounts.silver > 0 || layerCounts.gold > 0;

  const columns = useMemo(() => {
    if (!detail) return [];
    if (detail.schema && detail.schema.length > 0) {
      return detail.schema.map((s) => s.name);
    }
    if (detail.rows && detail.rows.length > 0) {
      return Object.keys(detail.rows[0]);
    }
    return [];
  }, [detail]);

  const filteredRows = useMemo(() => {
    if (!detail?.rows) return [];
    const q = searchQuery.trim().toLowerCase();
    if (!q) return detail.rows;
    return detail.rows.filter((row) =>
      Object.values(row).some((val) =>
        String(val ?? "").toLowerCase().includes(q)
      )
    );
  }, [detail, searchQuery]);

  const handleLoadSample = async () => {
    setLoadingSample(true);
    setStatusNote(null);
    setErrorMsg(null);
    try {
      const res = await fetch("/api/lake/load-sample", { method: "POST" });
      const data = await res.json();
      if (!data.success) throw new Error(data.error || "Could not load sample dataset.");
      setStatusNote(
        `Loaded ${data.profile?.file_name || "sample CSV"} (${data.profile?.row_count ?? 0} rows) into Bronze layer.`
      );
      await fetchTables(false);
    } catch (err: any) {
      setErrorMsg(err?.message || "Failed to load sample dataset.");
    } finally {
      setLoadingSample(false);
    }
  };

  const webhookEndpoint =
    typeof window !== "undefined"
      ? `${window.location.origin}/api/ingest/webhook`
      : "/api/ingest/webhook";

  const handlePullFromUrl = async () => {
    if (!apiUrl.trim()) return;
    setIngestingUrl(true);
    setStatusNote(null);
    setErrorMsg(null);
    try {
      const res = await fetch("/api/ingest/url", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ url: apiUrl.trim(), sourceName: sourceName.trim() || undefined })
      });
      const data = await res.json();
      if (!res.ok || !data.success) throw new Error(data.error || "Could not ingest from URL.");
      setStatusNote(
        `Ingested ${data.rowsIngested ?? data.profile?.row_count ?? 0} real rows from URL into Bronze table "${data.tableId}".`
      );
      await fetchTables(false);
      setSelectedRef({ layer: "bronze", id: data.tableId });
    } catch (err: any) {
      setErrorMsg(err?.message || "Failed to fetch external API.");
    } finally {
      setIngestingUrl(false);
    }
  };

  const handleTestWebhook = async () => {
    setTestingWebhook(true);
    setStatusNote(null);
    setErrorMsg(null);
    try {
      const sampleOrderEvents = [
        {
          order_id: `AMZ-${Date.now().toString().slice(-5)}-1`,
          channel: "Amazon",
          category: "Electronics",
          amount: 189.99,
          customer_id: "cust_401",
          timestamp: new Date().toISOString()
        },
        {
          order_id: `AMZ-${Date.now().toString().slice(-5)}-2`,
          channel: "Amazon",
          category: "Home & Kitchen",
          amount: 64.5,
          customer_id: "cust_402",
          timestamp: new Date().toISOString()
        }
      ];
      let res = await fetch("/api/ingest/webhook", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          sourceName: "amazon_orders_webhook",
          rows: sampleOrderEvents
        })
      });
      if (res.status === 401) {
        const signRes = await fetch("/api/security/webhook-signature-demo", { method: "POST" });
        if (signRes.ok) {
          const signed = await signRes.json();
          res = await fetch("/api/ingest/webhook", {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              "X-DataDoctor-Signature": signed.signature
            },
            body: signed.payload
          });
        }
      }
      const data = await res.json();
      if (!res.ok || !data.success) throw new Error(data.error || "Webhook push failed.");
      setStatusNote(
        `Webhook received ${data.rowsIngested} JSON event(s) and wrote them to Bronze table "${data.tableId}".`
      );
      await fetchTables(false);
      setSelectedRef({ layer: "bronze", id: data.tableId });
    } catch (err: any) {
      setErrorMsg(err?.message || "Webhook test failed.");
    } finally {
      setTestingWebhook(false);
    }
  };

  const handleCopyWebhook = () => {
    const cmd = `curl -X POST ${webhookEndpoint} -H "Content-Type: application/json" -d '{"sourceName":"amazon_orders","rows":[{"order_id":"AMZ-101","category":"Electronics","amount":149.99}]}'`;
    navigator.clipboard?.writeText(cmd).then(() => {
      setCopiedWebhook(true);
      setTimeout(() => setCopiedWebhook(false), 2000);
    }).catch(() => {});
  };

  const handleExportCSV = () => {
    if (!detail || !detail.rows || detail.rows.length === 0) return;
    const header = columns.map(escapeCSVValue).join(",");
    const body = filteredRows.map((row) =>
      columns.map((col) => escapeCSVValue(row[col])).join(",")
    );
    const csv = [header, ...body].join("\n");
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `${detail.layer}_${detail.id}.csv`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  const totalStorageBytes = useMemo(
    () => tables.reduce((acc, t) => acc + (t.sizeBytes || 0), 0),
    [tables]
  );

  return (
    <div id="data-lake-explorer" className="space-y-6">
      {/* Header */}
      <div className="flex flex-col md:flex-row justify-between items-start md:items-center gap-4">
        <div>
          <h2 className="text-xl font-bold text-white tracking-tight">Data Tables Explorer</h2>
          <p className="text-slate-400 text-xs mt-0.5 font-mono">
            {tables.length} tables · {formatBytes(totalStorageBytes)} saved
          </p>
        </div>

        <div className="flex items-center gap-2.5 flex-wrap">
          <button
            type="button"
            onClick={() => fetchTables(true)}
            className="px-3 py-1.5 bg-slate-900 border border-slate-800 hover:border-slate-700 text-slate-300 hover:text-white rounded-lg text-xs font-medium flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loadingList ? "animate-spin" : ""}`} />
            Refresh
          </button>

          <button
            type="button"
            onClick={() => setShowIngestPanel((v) => !v)}
            className={`px-3 py-1.5 border rounded-lg text-xs font-medium flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer ${
              showIngestPanel
                ? "bg-slate-800 border-cyan-500/50 text-cyan-300"
                : "bg-slate-900 border-slate-800 hover:border-slate-700 text-slate-200"
            }`}
          >
            <Globe className="h-3.5 w-3.5 text-cyan-400" />
            Connect External Source
          </button>

          <button
            type="button"
            onClick={handleLoadSample}
            disabled={loadingSample}
            className="px-3 py-1.5 bg-slate-800 border border-slate-700 hover:bg-slate-700 text-slate-100 rounded-lg text-xs font-medium flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <FileSpreadsheet className="h-3.5 w-3.5 text-amber-400" />
            {loadingSample ? "Loading..." : "Load Sample Dataset"}
          </button>

          {onRunSamplePipeline && (
            <button
              type="button"
              onClick={onRunSamplePipeline}
              className="px-3 py-1.5 bg-cyan-500 hover:bg-cyan-400 text-slate-950 font-semibold rounded-lg text-xs flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Play className="h-3.5 w-3.5 fill-slate-950" />
              Run Sample Pipeline
            </button>
          )}
        </div>
      </div>

      {/* Plain-English 4-Layer Guide (click to filter) */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5 text-xs">
        {([
          { id: "bronze", title: "1. Bronze (Raw)", desc: "Original untouched files & API feeds", color: "text-amber-300", border: "border-amber-500/35" },
          { id: "silver", title: "2. Silver (Cleaned)", desc: "Duplicates removed & types fixed", color: "text-cyan-300", border: "border-cyan-500/35" },
          { id: "quarantine", title: "3. Quarantine (Bad Rows)", desc: "Rows with missing or broken data", color: "text-rose-300", border: "border-rose-500/35" },
          { id: "gold", title: "4. Gold (Summaries)", desc: "Final totals ready for charts & AI", color: "text-emerald-300", border: "border-emerald-500/35" }
        ] as Array<{ id: Exclude<LayerFilter, "all">; title: string; desc: string; color: string; border: string }>).map((layer) => (
          <button
            key={layer.id}
            type="button"
            onClick={() => setLayerFilter(layerFilter === layer.id ? "all" : layer.id)}
            className={`text-left p-3 rounded-xl border transition-colors cursor-pointer ${
              layerFilter === layer.id
                ? `bg-slate-900 ${layer.border}`
                : "bg-slate-950 border-slate-800 hover:border-slate-700"
            }`}
          >
            <span className={`font-semibold block ${layer.color}`}>{layer.title}</span>
            <span className="text-[11px] text-slate-400 block mt-0.5">{layer.desc}</span>
          </button>
        ))}
      </div>

      {/* External Source Ingestion Panel (Free REST API Pull + Webhook Push) */}
      {showIngestPanel && (
        <div className="bg-slate-900 border border-slate-800 rounded-xl p-5 space-y-4">
          <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-3 pb-3 border-b border-slate-800">
            <div>
              <h3 className="text-sm font-semibold text-white">Ingest External App or API into Bronze</h3>
              <p className="text-xs text-slate-400 mt-0.5">
                Connect third-party feeds (Amazon/Shopify exports via webhook, Zapier, n8n, Python scripts, or any public JSON/CSV API).
              </p>
            </div>
            <div className="flex bg-slate-950 border border-slate-800 p-0.5 rounded-lg shrink-0">
              <button
                type="button"
                onClick={() => setIngestTab("url")}
                className={`px-3 py-1 rounded-md text-xs font-medium flex items-center gap-1.5 cursor-pointer whitespace-nowrap ${
                  ingestTab === "url" ? "bg-slate-800 text-white" : "text-slate-400 hover:text-slate-200"
                }`}
              >
                <Globe className="h-3.5 w-3.5" />
                Pull from API URL
              </button>
              <button
                type="button"
                onClick={() => setIngestTab("webhook")}
                className={`px-3 py-1 rounded-md text-xs font-medium flex items-center gap-1.5 cursor-pointer whitespace-nowrap ${
                  ingestTab === "webhook" ? "bg-slate-800 text-white" : "text-slate-400 hover:text-slate-200"
                }`}
              >
                <Webhook className="h-3.5 w-3.5" />
                Push via Webhook
              </button>
            </div>
          </div>

          {ingestTab === "url" ? (
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3 items-end">
              <div className="md:col-span-2">
                <label className="block text-[10px] font-mono text-slate-400 uppercase mb-1">
                  Public JSON or CSV Endpoint URL
                </label>
                <input
                  type="url"
                  value={apiUrl}
                  onChange={(e) => setApiUrl(e.target.value)}
                  placeholder="https://api.example.com/orders.json"
                  className="w-full px-3 py-2 bg-slate-950 border border-slate-800 rounded-lg text-xs text-slate-200 font-mono focus:outline-none focus:border-cyan-500"
                />
              </div>
              <div className="flex gap-2">
                <div className="flex-1 min-w-0">
                  <label className="block text-[10px] font-mono text-slate-400 uppercase mb-1">
                    Bronze Table Name
                  </label>
                  <input
                    type="text"
                    value={sourceName}
                    onChange={(e) => setSourceName(e.target.value)}
                    placeholder="orders_api"
                    className="w-full px-3 py-2 bg-slate-950 border border-slate-800 rounded-lg text-xs text-slate-200 font-mono focus:outline-none focus:border-cyan-500"
                  />
                </div>
                <button
                  type="button"
                  onClick={handlePullFromUrl}
                  disabled={ingestingUrl}
                  className="self-end px-4 py-2 bg-cyan-500 hover:bg-cyan-400 disabled:opacity-50 text-slate-950 text-xs font-semibold rounded-lg whitespace-nowrap shrink-0 cursor-pointer"
                >
                  {ingestingUrl ? "Pulling..." : "Pull Now"}
                </button>
              </div>
            </div>
          ) : (
            <div className="space-y-3">
              <div className="bg-slate-950 border border-slate-800 rounded-lg p-3 flex flex-col sm:flex-row justify-between items-start sm:items-center gap-2">
                <div className="min-w-0">
                  <span className="text-[10px] font-mono text-slate-500 uppercase block">POST Webhook Endpoint</span>
                  <code className="text-xs text-cyan-400 font-mono break-all">{webhookEndpoint}</code>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={handleCopyWebhook}
                    className="px-3 py-1.5 bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 text-xs font-medium rounded-lg flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
                  >
                    {copiedWebhook ? <Check className="h-3.5 w-3.5 text-emerald-400" /> : <Copy className="h-3.5 w-3.5" />}
                    {copiedWebhook ? "Copied" : "Copy cURL"}
                  </button>
                  <button
                    type="button"
                    onClick={handleTestWebhook}
                    disabled={testingWebhook}
                    className="px-3 py-1.5 bg-cyan-500 hover:bg-cyan-400 disabled:opacity-50 text-slate-950 text-xs font-semibold rounded-lg whitespace-nowrap cursor-pointer"
                  >
                    {testingWebhook ? "Sending..." : "Test Webhook Push"}
                  </button>
                </div>
              </div>
              <p className="text-[11px] text-slate-400 leading-relaxed">
                Send any JSON array or object with <code className="text-slate-200 font-mono">{`{"sourceName":"amazon_orders","rows":[...]}`}</code> from Amazon SP-API scripts, Shopify webhooks, Zapier, n8n, or Stripe. Incoming payloads are automatically profiled and stored in <code className="text-amber-300 font-mono">/data/lake/bronze/</code>.
              </p>
            </div>
          )}
        </div>
      )}

      {/* Feedback messages */}
      {statusNote && (
        <div className="px-4 py-2.5 bg-emerald-500/10 border border-emerald-500/25 rounded-lg text-xs text-emerald-300 flex items-center gap-2">
          <CheckCircle2 className="h-4 w-4 shrink-0" />
          <span>{statusNote}</span>
        </div>
      )}
      {errorMsg && (
        <div className="px-4 py-2.5 bg-rose-500/10 border border-rose-500/25 rounded-lg text-xs text-rose-300 flex items-center gap-2">
          <AlertTriangle className="h-4 w-4 shrink-0" />
          <span>{errorMsg}</span>
        </div>
      )}

      {/* Prompt banner if Silver / Gold not built yet */}
      {!loadingList && !hasProcessedLayers && (
        <div className="bg-slate-900 border border-slate-800 rounded-xl p-4 flex flex-col sm:flex-row justify-between items-start sm:items-center gap-3">
          <div className="flex items-start gap-3">
            <Sparkles className="h-4 w-4 text-cyan-400 mt-0.5 shrink-0" />
            <div>
              <p className="text-xs font-semibold text-white">Silver & Gold layers have not been materialized yet</p>
              <p className="text-[11px] text-slate-400 mt-0.5">
                Run a pipeline to transform real Bronze rows through deduplication, quarantine filtering, schema normalization, and Gold aggregation.
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            {onNavigateToBuilder && (
              <button
                type="button"
                onClick={onNavigateToBuilder}
                className="px-3 py-1.5 bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 text-xs font-medium rounded-lg whitespace-nowrap shrink-0 cursor-pointer"
              >
                Open Builder
              </button>
            )}
            {onRunSamplePipeline && (
              <button
                type="button"
                onClick={onRunSamplePipeline}
                className="px-3 py-1.5 bg-cyan-500 hover:bg-cyan-400 text-slate-950 text-xs font-semibold rounded-lg flex items-center gap-1 whitespace-nowrap shrink-0 cursor-pointer"
              >
                Run Sample Pipeline
                <ArrowRight className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
        </div>
      )}

      {/* Layer filter bar */}
      <div className="flex items-center gap-2 flex-wrap border-b border-slate-800 pb-3">
        <span className="text-[11px] font-mono text-slate-500 uppercase flex items-center gap-1.5 mr-2">
          <Filter className="h-3.5 w-3.5" />
          Layer
        </span>
        {(["all", "bronze", "silver", "quarantine", "gold"] as LayerFilter[]).map((layer) => {
          const isActive = layerFilter === layer;
          const label = layer === "all" ? "All Layers" : LAYER_META[layer].label;
          return (
            <button
              key={layer}
              type="button"
              onClick={() => setLayerFilter(layer)}
              className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer border ${
                isActive
                  ? "bg-slate-800 text-white border-slate-600"
                  : "bg-slate-950 text-slate-400 border-slate-800 hover:text-slate-200 hover:border-slate-700"
              }`}
            >
              {label}
              <span className="ml-1.5 font-mono text-[11px] tabular-nums text-slate-500">
                {layerCounts[layer]}
              </span>
            </button>
          );
        })}
      </div>

      {/* Main layout: Table Catalog (left) + Inspector (right) */}
      <div className="grid grid-cols-1 lg:grid-cols-4 gap-6">
        {/* Catalog list */}
        <div className="bg-slate-900 border border-slate-800 rounded-xl p-4 space-y-3 h-fit">
          <div className="flex items-center justify-between pb-2 border-b border-slate-800">
            <span className="text-xs font-semibold text-white flex items-center gap-1.5">
              <Layers className="h-4 w-4 text-cyan-400" />
              Catalog Tables
            </span>
            <span className="text-[11px] font-mono text-slate-500 tabular-nums">
              {filteredTables.length}
            </span>
          </div>

          {loadingList ? (
            <div className="py-8 text-center text-xs text-slate-500 font-mono">
              Scanning /data/lake...
            </div>
          ) : filteredTables.length === 0 ? (
            <div className="py-8 text-center space-y-3">
              <p className="text-xs text-slate-500">No tables in this layer yet.</p>
              <button
                type="button"
                onClick={handleLoadSample}
                className="px-3 py-1.5 bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs rounded-lg border border-slate-700 cursor-pointer"
              >
                Load Sample CSV
              </button>
            </div>
          ) : (
            <div className="space-y-2 max-h-[540px] overflow-y-auto pr-1">
              {filteredTables.map((t) => {
                const isSelected = selectedRef?.layer === t.layer && selectedRef?.id === t.id;
                const meta = LAYER_META[t.layer];
                return (
                  <button
                    key={`${t.layer}:${t.id}`}
                    type="button"
                    onClick={() => {
                      setSelectedRef({ layer: t.layer, id: t.id });
                      setSearchQuery("");
                    }}
                    className={`w-full text-left p-3 rounded-lg border transition-colors cursor-pointer ${
                      isSelected
                        ? "bg-slate-800 border-cyan-500/50 text-white"
                        : "bg-slate-950 border-slate-800 text-slate-300 hover:border-slate-700"
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className={`text-[10px] font-mono uppercase font-semibold ${meta.text}`}>
                        {meta.label}
                      </span>
                      <span className="text-[10px] font-mono text-slate-500 tabular-nums">
                        {formatBytes(t.sizeBytes)}
                      </span>
                    </div>
                    <p className="text-xs font-semibold text-slate-100 truncate mt-1" title={t.name}>
                      {t.name}
                    </p>
                    <p className="text-[11px] font-mono text-slate-400 mt-1 tabular-nums">
                      {t.rowCount.toLocaleString()} rows · {t.columnCount} cols
                    </p>
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {/* Table Detail Inspector */}
        <div className="lg:col-span-3 space-y-4">
          {loadingDetail ? (
            <div className="bg-slate-900 border border-slate-800 rounded-xl p-12 text-center text-xs text-slate-400 font-mono">
              Reading table partition from disk...
            </div>
          ) : !detail ? (
            <div className="bg-slate-900 border border-slate-800 rounded-xl p-12 text-center space-y-3">
              <Database className="h-8 w-8 text-slate-600 mx-auto" />
              <p className="text-sm text-slate-300 font-medium">Select a table to inspect real rows and schema</p>
              <p className="text-xs text-slate-500">
                Every Bronze upload, Silver cleanse, Quarantine capture, and Gold aggregation is saved locally as JSON on disk.
              </p>
            </div>
          ) : (
            <>
              {/* Table header card */}
              <div className="bg-slate-900 border border-slate-800 rounded-xl p-5 space-y-4">
                <div className="flex flex-col md:flex-row justify-between items-start md:items-center gap-3">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 text-[11px] font-mono">
                      <span className={`uppercase font-semibold ${LAYER_META[detail.layer].text}`}>
                        {LAYER_META[detail.layer].label} Layer
                      </span>
                      <span className="text-slate-600">·</span>
                      <span className="text-slate-400 truncate">/data/lake/{detail.layer}/{detail.id}.json</span>
                    </div>
                    <h3 className="text-lg font-bold text-white mt-1 truncate">{detail.name}</h3>
                    <p className="text-xs text-slate-400 mt-0.5 font-mono tabular-nums">
                      {detail.rowCount.toLocaleString()} rows · {detail.columnCount} columns · {formatBytes(detail.sizeBytes)} · Updated {new Date(detail.updatedAt).toLocaleString()}
                    </p>
                  </div>

                  <button
                    type="button"
                    onClick={handleExportCSV}
                    disabled={filteredRows.length === 0}
                    className="px-3.5 py-2 bg-slate-800 hover:bg-slate-700 disabled:opacity-40 border border-slate-700 text-slate-100 rounded-lg text-xs font-medium flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <Download className="h-3.5 w-3.5 text-cyan-400" />
                    Export CSV ({filteredRows.length})
                  </button>
                </div>

                {/* Real Medallion Lineage Drop Bar */}
                {detail.lineage && (
                  <div className="pt-4 border-t border-slate-800 space-y-2.5">
                    <span className="text-[10px] font-mono uppercase text-slate-400 tracking-wider block">
                      Medallion Lineage Transformation Breakdown
                    </span>
                    <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5">
                      <div className="bg-slate-950 border border-slate-800 rounded-lg p-2.5">
                        <span className="text-[10px] font-mono text-amber-400 block uppercase">Bronze In</span>
                        <span className="text-sm font-bold font-mono tabular-nums text-white">
                          {detail.lineage.bronzeRows.toLocaleString()}
                        </span>
                      </div>
                      <div className="bg-slate-950 border border-slate-800 rounded-lg p-2.5">
                        <span className="text-[10px] font-mono text-slate-400 block uppercase">Dupes Removed</span>
                        <span className="text-sm font-bold font-mono tabular-nums text-rose-400">
                          -{detail.lineage.duplicatesRemoved.toLocaleString()}
                        </span>
                      </div>
                      <div className="bg-slate-950 border border-slate-800 rounded-lg p-2.5">
                        <span className="text-[10px] font-mono text-slate-400 block uppercase">Null Quarantined</span>
                        <span className="text-sm font-bold font-mono tabular-nums text-rose-400">
                          -{detail.lineage.nullsQuarantined.toLocaleString()}
                        </span>
                      </div>
                      <div className="bg-slate-950 border border-slate-800 rounded-lg p-2.5">
                        <span className="text-[10px] font-mono text-slate-400 block uppercase">Drift Fixed</span>
                        <span className="text-sm font-bold font-mono tabular-nums text-cyan-400">
                          {detail.lineage.schemaDriftFixed.toLocaleString()}
                        </span>
                      </div>
                      <div className="bg-slate-950 border border-slate-800 rounded-lg p-2.5">
                        <span className="text-[10px] font-mono text-cyan-400 block uppercase">Silver Clean</span>
                        <span className="text-sm font-bold font-mono tabular-nums text-white">
                          {detail.lineage.silverRows.toLocaleString()}
                        </span>
                      </div>
                      <div className="bg-slate-950 border border-slate-800 rounded-lg p-2.5">
                        <span className="text-[10px] font-mono text-emerald-400 block uppercase">Gold Groups</span>
                        <span className="text-sm font-bold font-mono tabular-nums text-emerald-400">
                          {detail.lineage.goldGroups.toLocaleString()}
                        </span>
                      </div>
                    </div>
                  </div>
                )}
              </div>

              {/* Rows / Schema Workspace */}
              <div className="bg-slate-900 border border-slate-800 rounded-xl p-5 space-y-4">
                <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-3 pb-3 border-b border-slate-800">
                  <div className="flex bg-slate-950 border border-slate-800 p-0.5 rounded-lg flex-wrap">
                    <button
                      type="button"
                      onClick={() => setActiveSubView("rows")}
                      className={`px-3 py-1 rounded-md text-xs font-medium flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer ${
                        activeSubView === "rows"
                          ? "bg-slate-800 text-white"
                          : "text-slate-400 hover:text-slate-200"
                      }`}
                    >
                      <Table2 className="h-3.5 w-3.5" />
                      Rows ({filteredRows.length})
                    </button>
                    <button
                      type="button"
                      onClick={() => setActiveSubView("schema")}
                      className={`px-3 py-1 rounded-md text-xs font-medium flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer ${
                        activeSubView === "schema"
                          ? "bg-slate-800 text-white"
                          : "text-slate-400 hover:text-slate-200"
                      }`}
                    >
                      <Layers className="h-3.5 w-3.5" />
                      Schema ({detail.schema.length})
                    </button>
                    <button
                      type="button"
                      onClick={() => setActiveSubView("lineage")}
                      className={`px-3 py-1 rounded-md text-xs font-medium flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer ${
                        activeSubView === "lineage"
                          ? "bg-slate-800 text-white"
                          : "text-slate-400 hover:text-slate-200"
                      }`}
                    >
                      <GitBranch className="h-3.5 w-3.5" />
                      Column Lineage
                    </button>
                    <button
                      type="button"
                      onClick={() => setActiveSubView("versions")}
                      className={`px-3 py-1 rounded-md text-xs font-medium flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer ${
                        activeSubView === "versions"
                          ? "bg-slate-800 text-white"
                          : "text-slate-400 hover:text-slate-200"
                      }`}
                    >
                      <History className="h-3.5 w-3.5" />
                      Versions ({versions.length})
                    </button>
                    <button
                      type="button"
                      onClick={() => setActiveSubView("pii")}
                      className={`px-3 py-1 rounded-md text-xs font-medium flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer ${
                        activeSubView === "pii"
                          ? "bg-slate-800 text-white"
                          : piiReport?.hasPII
                          ? "text-amber-400 hover:text-amber-300"
                          : "text-slate-400 hover:text-slate-200"
                      }`}
                    >
                      <ShieldAlert className="h-3.5 w-3.5" />
                      PII ({piiReport?.totalFindings ?? 0})
                    </button>
                  </div>

                  {activeSubView === "rows" && (
                    <div className="relative w-full sm:w-64">
                      <Search className="h-3.5 w-3.5 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2" />
                      <input
                        type="text"
                        value={searchQuery}
                        onChange={(e) => setSearchQuery(e.target.value)}
                        placeholder="Search rows..."
                        className="w-full pl-8 pr-3 py-1.5 bg-slate-950 border border-slate-800 rounded-lg text-xs text-slate-200 placeholder:text-slate-500 focus:outline-none focus:border-cyan-500"
                      />
                    </div>
                  )}
                </div>

                {activeSubView === "lineage" ? (
                  <div className="overflow-x-auto">
                    <table className="w-full text-left border-collapse text-xs font-mono">
                      <thead>
                        <tr className="border-b border-slate-800 text-slate-400 text-[10px] uppercase tracking-wider">
                          <th className="py-2.5 px-3">Source Column</th>
                          <th className="py-2.5 px-3">Transformation</th>
                          <th className="py-2.5 px-3">Target Column</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-800/60">
                        {lineageEdges.map((edge, i) => (
                          <tr key={i} className="hover:bg-slate-800/30">
                            <td className="py-2.5 px-3 text-amber-300">{edge.sourceColumn}</td>
                            <td className="py-2.5 px-3 text-slate-400">{edge.transform}</td>
                            <td className="py-2.5 px-3 text-cyan-300 font-semibold">{edge.targetColumn}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                ) : activeSubView === "versions" ? (
                  <div className="space-y-3">
                    <div className="flex justify-between items-center">
                      <span className="text-xs text-slate-400">Time-travel snapshots stored locally under /data/lake/_versions/</span>
                      <button
                        type="button"
                        onClick={handleSaveSnapshot}
                        disabled={snapshotting}
                        className="px-3 py-1.5 bg-cyan-500 hover:bg-cyan-400 text-slate-950 text-xs font-semibold rounded-lg cursor-pointer"
                      >
                        {snapshotting ? "Saving..." : "Create Snapshot"}
                      </button>
                    </div>
                    {versions.length === 0 ? (
                      <p className="text-xs text-slate-500 py-4 text-center">No snapshots yet. Click &quot;Create Snapshot&quot; to enable rollback.</p>
                    ) : (
                      <div className="space-y-2">
                        {versions.map((v) => (
                          <div key={v.version} className="p-3 bg-slate-950 border border-slate-800 rounded-lg flex items-center justify-between text-xs font-mono">
                            <div>
                              <span className="text-cyan-400 font-semibold">v{v.version}</span>
                              <span className="text-slate-300 ml-2">{v.rowCount.toLocaleString()} rows</span>
                              <span className="text-slate-500 ml-2">{v.note} · {new Date(v.savedAt).toLocaleString()}</span>
                            </div>
                            <button
                              type="button"
                              onClick={() => handleRollback(v.version)}
                              className="px-2.5 py-1 bg-slate-800 hover:bg-slate-700 border border-slate-700 text-amber-300 rounded text-[11px] font-semibold cursor-pointer"
                            >
                              Rollback
                            </button>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                ) : activeSubView === "pii" ? (
                  <div className="space-y-3">
                    {!piiReport || !piiReport.hasPII ? (
                      <div className="p-6 bg-emerald-500/10 border border-emerald-500/25 rounded-lg text-xs text-emerald-300 flex items-center gap-2">
                        <CheckCircle2 className="h-4 w-4 shrink-0" />
                        <span>No email, phone, SSN, credit card, or API token patterns detected in sampled rows.</span>
                      </div>
                    ) : (
                      <div className="space-y-2">
                        <div className="p-3 bg-amber-500/10 border border-amber-500/25 rounded-lg text-xs text-amber-300">
                          Detected {piiReport.totalFindings} potential PII value(s) across {piiReport.columns.length} column(s). Outbound LLM prompts automatically mask these patterns.
                        </div>
                        {piiReport.columns.map((c) => (
                          <div key={c.column} className="p-2.5 bg-slate-950 border border-slate-800 rounded-lg flex justify-between text-xs font-mono">
                            <span className="text-slate-200 font-semibold">{c.column}</span>
                            <span className="text-amber-400">{c.types.join(", ")} · {c.count} hits</span>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                ) : activeSubView === "schema" ? (
                  <div className="overflow-x-auto">
                    <table className="w-full text-left border-collapse text-xs">
                      <thead>
                        <tr className="border-b border-slate-800 text-slate-400 font-mono text-[10px] uppercase tracking-wider">
                          <th className="py-2.5 px-3">Column Name</th>
                          <th className="py-2.5 px-3">Inferred Type</th>
                          <th className="py-2.5 px-3 text-right">Null Count</th>
                          <th className="py-2.5 px-3 text-right">Unique Values</th>
                          <th className="py-2.5 px-3 text-right">Completeness</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-800/60 font-mono">
                        {detail.schema.length === 0 ? (
                          <tr>
                            <td colSpan={5} className="py-6 text-center text-slate-500">
                              No columns recorded.
                            </td>
                          </tr>
                        ) : (
                          detail.schema.map((col) => {
                            const pct =
                              detail.rowCount > 0
                                ? (((detail.rowCount - col.nullCount) / detail.rowCount) * 100).toFixed(1)
                                : "100.0";
                            return (
                              <tr key={col.name} className="hover:bg-slate-800/30">
                                <td className="py-2.5 px-3 text-slate-100 font-semibold">{col.name}</td>
                                <td className="py-2.5 px-3 text-cyan-400 uppercase text-[11px]">{col.type}</td>
                                <td className={`py-2.5 px-3 text-right tabular-nums ${col.nullCount > 0 ? "text-rose-400" : "text-slate-400"}`}>
                                  {col.nullCount.toLocaleString()}
                                </td>
                                <td className="py-2.5 px-3 text-right tabular-nums text-slate-300">
                                  {col.uniqueCount.toLocaleString()}
                                </td>
                                <td className={`py-2.5 px-3 text-right tabular-nums ${parseFloat(pct) < 100 ? "text-amber-400" : "text-emerald-400"}`}>
                                  {pct}%
                                </td>
                              </tr>
                            );
                          })
                        )}
                      </tbody>
                    </table>
                  </div>
                ) : filteredRows.length === 0 ? (
                  <div className="py-10 text-center text-xs text-slate-500">
                    {searchQuery
                      ? "No rows match your search filter."
                      : "This table currently contains 0 rows."}
                  </div>
                ) : (
                  <div className="overflow-x-auto max-h-[420px] overflow-y-auto border border-slate-800 rounded-lg bg-slate-950">
                    <table className="w-full text-left border-collapse text-xs font-mono">
                      <thead className="sticky top-0 bg-slate-900 border-b border-slate-800">
                        <tr className="text-slate-400 text-[10px] uppercase tracking-wider">
                          <th className="py-2.5 px-3 text-slate-500 w-10">#</th>
                          {columns.map((col) => (
                            <th key={col} className="py-2.5 px-3 whitespace-nowrap">
                              {col}
                            </th>
                          ))}
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-800/50">
                        {filteredRows.slice(0, 200).map((row, rIdx) => (
                          <tr key={rIdx} className="hover:bg-slate-900/70">
                            <td className="py-2 px-3 text-slate-500 tabular-nums">{rIdx + 1}</td>
                            {columns.map((col) => {
                              const raw = row[col];
                              const isNull = raw === null || raw === undefined || raw === "";
                              const isNum = typeof raw === "number";
                              return (
                                <td
                                  key={col}
                                  className={`py-2 px-3 whitespace-nowrap max-w-[260px] truncate ${
                                    isNull
                                      ? "text-rose-400/80 italic"
                                      : isNum
                                      ? "text-emerald-300 tabular-nums"
                                      : "text-slate-200"
                                  }`}
                                  title={isNull ? "null" : String(raw)}
                                >
                                  {isNull ? "null" : String(raw)}
                                </td>
                              );
                            })}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                    {filteredRows.length > 200 && (
                      <div className="px-3 py-2 text-[11px] font-mono text-slate-400 border-t border-slate-800 bg-slate-900">
                        Showing first 200 of {filteredRows.length.toLocaleString()} rows. Use Search or Export CSV for the full table.
                      </div>
                    )}
                  </div>
                )}
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
