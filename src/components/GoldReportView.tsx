import React, { useEffect, useState } from "react";
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  AreaChart,
  Area,
  PieChart,
  Pie,
  Cell,
  Legend
} from "recharts";
import {
  BarChart3,
  Download,
  Printer,
  Play,
  RefreshCw,
  ShieldCheck,
  AlertTriangle,
  CheckCircle2,
  Cloud,
  Copy,
  Check,
  DollarSign,
  Landmark
} from "lucide-react";

interface GoldReportData {
  hasData: boolean;
  summary: Record<string, any> | null;
  revenueByCategory: Array<{ category: string; orders: number; gross_usd: number; avg_order_usd: number; share_pct: number; currencies: string }>;
  dailyTrend: Array<{ date: string; orders: number; revenue_usd: number; avg_basket_usd: number }>;
  riskTierPie: Array<{ name: string; value: number; count: number }>;
  channelVolume: Array<{ channel: string; volumeUsd: number; txns: number; flagged: number }>;
  currencyMix: Array<{ currency: string; orders: number; usdVolume: number }>;
  funnel: Array<{ stage: string; count: number }>;
  flaggedTxns: Array<Record<string, any>>;
  assertions: Array<{ name: string; status: string; detail: string }>;
}

interface SyncScriptData {
  schemaName: string;
  fullScript: string;
  rowCount: number;
}

interface DatabricksSyncResult {
  ok: boolean;
  warehouseName?: string;
  schemaName?: string;
  results: Array<{ label: string; ok: boolean; durationMs: number; rows?: any[][]; error?: string }>;
  error?: string;
}

const PIE_COLORS: Record<string, string> = {
  LOW: "#10b981",
  MEDIUM: "#f59e0b",
  HIGH: "#f43f5e"
};

export default function GoldReportView({ onRefreshData }: { onRefreshData?: () => void }) {
  const [report, setReport] = useState<GoldReportData | null>(null);
  const [loading, setLoading] = useState(true);
  const [runningPipeline, setRunningPipeline] = useState(false);
  const [scriptData, setScriptData] = useState<SyncScriptData | null>(null);
  const [showScript, setShowScript] = useState(false);
  const [copiedScript, setCopiedScript] = useState(false);
  const [pushingDbx, setPushingDbx] = useState(false);
  const [dbxResult, setDbxResult] = useState<DatabricksSyncResult | null>(null);

  const loadReport = async () => {
    setLoading(true);
    try {
      const [rRes, sRes] = await Promise.all([
        fetch("/api/reports/gold"),
        fetch("/api/databricks/sync-script")
      ]);
      if (rRes.ok) setReport(await rRes.json());
      if (sRes.ok) setScriptData(await sRes.json());
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadReport();
  }, []);

  const handleRunDemoPipeline = async () => {
    setRunningPipeline(true);
    try {
      const res = await fetch("/api/pipelines/run-multisource", { method: "POST" });
      if (res.ok) {
        await loadReport();
        onRefreshData?.();
      }
    } finally {
      setRunningPipeline(false);
    }
  };

  const handleCopyScript = () => {
    if (!scriptData?.fullScript) return;
    navigator.clipboard?.writeText(scriptData.fullScript);
    setCopiedScript(true);
    setTimeout(() => setCopiedScript(false), 1800);
  };

  const handlePushDatabricks = async () => {
    setPushingDbx(true);
    setDbxResult(null);
    try {
      const res = await fetch("/api/databricks/sync-real", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({})
      });
      setDbxResult(await res.json());
    } catch (err: any) {
      setDbxResult({ ok: false, results: [], error: err?.message || "Sync request failed." });
    } finally {
      setPushingDbx(false);
    }
  };

  if (loading) {
    return <div className="p-10 text-center text-xs text-slate-400">Loading Gold Analytics Report...</div>;
  }

  return (
    <div id="gold-report-view" className="space-y-6">
      {/* Header */}
      <div className="flex flex-col xl:flex-row justify-between items-start xl:items-center gap-4">
        <div>
          <span className="text-[11px] font-mono uppercase tracking-wider text-emerald-400">
            Executive Business Intelligence · Live Gold Marts
          </span>
          <h2 className="text-xl font-bold text-white tracking-tight mt-0.5">Gold Report &amp; Analytics</h2>
          <p className="text-xs text-slate-400 mt-0.5">
            Real multi-chart report generated directly from your cleaned Amazon-style orders (FX-normalized to USD), Banking transactions, and Quarantine funnel.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0 print:hidden">
          <button
            type="button"
            onClick={handleRunDemoPipeline}
            disabled={runningPipeline}
            className="px-3.5 py-2 rounded-lg bg-cyan-500 hover:bg-cyan-400 disabled:opacity-50 text-slate-950 font-semibold text-xs flex items-center gap-1.5 cursor-pointer"
          >
            {runningPipeline ? <RefreshCw className="h-3.5 w-3.5 animate-spin" /> : <Play className="h-3.5 w-3.5 fill-slate-950" />}
            {runningPipeline ? "Refreshing Data..." : "Run Pipeline & Refresh"}
          </button>
          <a
            href="/api/reports/gold/export-csv"
            className="px-3 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-xs text-slate-100 flex items-center gap-1.5"
          >
            <Download className="h-3.5 w-3.5 text-emerald-400" />
            Export CSV
          </a>
          <button
            type="button"
            onClick={() => window.print()}
            className="px-3 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-xs text-slate-100 flex items-center gap-1.5 cursor-pointer"
          >
            <Printer className="h-3.5 w-3.5 text-cyan-400" />
            Print / PDF
          </button>
        </div>
      </div>

      {/* Empty state if multi-source pipeline hasn't run yet */}
      {!report?.hasData ? (
        <div className="bg-slate-900 border border-slate-800 rounded-2xl p-10 text-center space-y-4">
          <BarChart3 className="h-10 w-10 text-cyan-400 mx-auto" />
          <div className="space-y-1 max-w-lg mx-auto">
            <h3 className="text-base font-semibold text-white">No Gold Report Data Yet</h3>
            <p className="text-xs text-slate-400">
              Click below to ingest live public APIs (Product Catalog &amp; Currency FX) alongside Amazon-style orders and Banking transactions, clean and join them into Silver, and build your Gold charts in one click.
            </p>
          </div>
          <button
            type="button"
            onClick={handleRunDemoPipeline}
            disabled={runningPipeline}
            className="px-5 py-2.5 rounded-lg bg-cyan-500 hover:bg-cyan-400 text-slate-950 font-semibold text-xs inline-flex items-center gap-2 cursor-pointer"
          >
            {runningPipeline ? <RefreshCw className="h-4 w-4 animate-spin" /> : <Play className="h-4 w-4 fill-slate-950" />}
            Generate Live Multi-Source Gold Report
          </button>
        </div>
      ) : (
        <>
          {/* KPI Strip */}
          <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
            <div className="p-4 bg-slate-900 border border-slate-800 rounded-xl">
              <span className="text-[11px] text-slate-400 flex items-center gap-1"><DollarSign className="h-3 w-3 text-emerald-400" /> E-Com Gross (USD)</span>
              <span className="text-lg font-bold font-mono text-emerald-400 mt-1 block tabular-nums">
                ${Number(report.summary?.ecommerce_gross_usd || 0).toLocaleString()}
              </span>
              <span className="text-[10px] text-slate-500">{report.summary?.ecommerce_orders_clean} clean orders</span>
            </div>
            <div className="p-4 bg-slate-900 border border-slate-800 rounded-xl">
              <span className="text-[11px] text-slate-400 flex items-center gap-1"><Landmark className="h-3 w-3 text-cyan-400" /> Banking Volume</span>
              <span className="text-lg font-bold font-mono text-cyan-400 mt-1 block tabular-nums">
                ${Number(report.summary?.banking_volume_usd || 0).toLocaleString()}
              </span>
              <span className="text-[10px] text-slate-500">{report.summary?.banking_txns_clean} verified txns</span>
            </div>
            <div className="p-4 bg-slate-900 border border-slate-800 rounded-xl">
              <span className="text-[11px] text-slate-400 block">High-Risk Flagged</span>
              <span className="text-lg font-bold font-mono text-rose-400 mt-1 block tabular-nums">
                {report.summary?.high_risk_flagged || 0} txns
              </span>
              <span className="text-[10px] text-slate-500">${Number(report.summary?.high_risk_volume_usd || 0).toLocaleString()} exposed</span>
            </div>
            <div className="p-4 bg-slate-900 border border-slate-800 rounded-xl">
              <span className="text-[11px] text-slate-400 block">Quality Score</span>
              <span className="text-lg font-bold font-mono text-white mt-1 block tabular-nums">
                {report.summary?.quality_score_pct}%
              </span>
              <span className="text-[10px] text-slate-500">{report.summary?.quarantined_rows} quarantined · {report.summary?.duplicates_removed} deduped</span>
            </div>
            <div className="p-4 bg-slate-900 border border-slate-800 rounded-xl">
              <span className="text-[11px] text-slate-400 block">PII Fields Masked</span>
              <span className="text-lg font-bold font-mono text-amber-400 mt-1 block tabular-nums">
                {report.summary?.pii_masked_fields || 0}
              </span>
              <span className="text-[10px] text-slate-500">Emails &amp; phones redacted</span>
            </div>
          </div>

          {/* Row 1: Revenue by Category + Daily Trend */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
            <div className="bg-slate-900 border border-slate-800 rounded-xl p-5 space-y-3">
              <div>
                <h3 className="text-sm font-semibold text-white">E-Commerce Revenue by Category (USD)</h3>
                <p className="text-[11px] text-slate-400">Multi-currency orders normalized via live FX rates &amp; joined to catalog API</p>
              </div>
              <div className="h-[260px] w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={report.revenueByCategory}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" />
                    <XAxis dataKey="category" stroke="#64748b" fontSize={10} interval={0} angle={-12} textAnchor="end" height={50} />
                    <YAxis stroke="#64748b" fontSize={10} />
                    <Tooltip
                      contentStyle={{ backgroundColor: "#020617", border: "1px solid #334155", borderRadius: "8px", fontSize: "11px" }}
                      formatter={(val: any) => [`$${Number(val).toLocaleString()}`, "Gross USD"]}
                    />
                    <Bar dataKey="gross_usd" fill="#06b6d4" radius={[6, 6, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>

            <div className="bg-slate-900 border border-slate-800 rounded-xl p-5 space-y-3">
              <div>
                <h3 className="text-sm font-semibold text-white">Daily Revenue Trend (USD)</h3>
                <p className="text-[11px] text-slate-400">Aggregated from Silver enriched orders over the event window</p>
              </div>
              <div className="h-[260px] w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <AreaChart data={report.dailyTrend}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" />
                    <XAxis dataKey="date" stroke="#64748b" fontSize={10} />
                    <YAxis stroke="#64748b" fontSize={10} />
                    <Tooltip
                      contentStyle={{ backgroundColor: "#020617", border: "1px solid #334155", borderRadius: "8px", fontSize: "11px" }}
                      formatter={(val: any) => [`$${Number(val).toLocaleString()}`, "Revenue USD"]}
                    />
                    <Area type="monotone" dataKey="revenue_usd" stroke="#10b981" fill="#10b981" fillOpacity={0.18} strokeWidth={2} />
                  </AreaChart>
                </ResponsiveContainer>
              </div>
            </div>
          </div>

          {/* Row 2: Banking Risk Donut + Channel Volume + Medallion Funnel */}
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
            <div className="bg-slate-900 border border-slate-800 rounded-xl p-5 space-y-3">
              <div>
                <h3 className="text-sm font-semibold text-white">Banking Risk Distribution</h3>
                <p className="text-[11px] text-slate-400">Volume split by fraud risk tier (USD)</p>
              </div>
              <div className="h-[240px] w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart>
                    <Pie data={report.riskTierPie} dataKey="value" nameKey="name" innerRadius={52} outerRadius={80} paddingAngle={3}>
                      {report.riskTierPie.map((entry) => (
                        <Cell key={entry.name} fill={PIE_COLORS[entry.name] || "#64748b"} />
                      ))}
                    </Pie>
                    <Tooltip
                      contentStyle={{ backgroundColor: "#020617", border: "1px solid #334155", borderRadius: "8px", fontSize: "11px" }}
                      formatter={(val: any) => [`$${Number(val).toLocaleString()}`, "Volume USD"]}
                    />
                    <Legend wrapperStyle={{ fontSize: "11px" }} />
                  </PieChart>
                </ResponsiveContainer>
              </div>
            </div>

            <div className="bg-slate-900 border border-slate-800 rounded-xl p-5 space-y-3">
              <div>
                <h3 className="text-sm font-semibold text-white">Banking Volume by Channel</h3>
                <p className="text-[11px] text-slate-400">CARD, WIRE, ACH, and UPI settled totals</p>
              </div>
              <div className="h-[240px] w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={report.channelVolume}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" />
                    <XAxis dataKey="channel" stroke="#64748b" fontSize={10} />
                    <YAxis stroke="#64748b" fontSize={10} />
                    <Tooltip
                      contentStyle={{ backgroundColor: "#020617", border: "1px solid #334155", borderRadius: "8px", fontSize: "11px" }}
                      formatter={(val: any) => [`$${Number(val).toLocaleString()}`, "Volume USD"]}
                    />
                    <Bar dataKey="volumeUsd" fill="#f59e0b" radius={[6, 6, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>

            <div className="bg-slate-900 border border-slate-800 rounded-xl p-5 space-y-3">
              <div>
                <h3 className="text-sm font-semibold text-white">Medallion Quality Funnel</h3>
                <p className="text-[11px] text-slate-400">Row flow from Raw Bronze to Gold Marts</p>
              </div>
              <div className="h-[240px] w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={report.funnel} layout="vertical" margin={{ left: 12 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" />
                    <XAxis type="number" stroke="#64748b" fontSize={10} />
                    <YAxis dataKey="stage" type="category" stroke="#94a3b8" fontSize={10} width={86} />
                    <Tooltip contentStyle={{ backgroundColor: "#020617", border: "1px solid #334155", borderRadius: "8px", fontSize: "11px" }} />
                    <Bar dataKey="count" fill="#818cf8" radius={[0, 6, 6, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>
          </div>

          {/* Row 3: Automated Data Quality Assertions + High-Risk Banking Transactions */}
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
            <div className="bg-slate-900 border border-slate-800 rounded-xl p-5 space-y-3">
              <h3 className="text-sm font-semibold text-white flex items-center gap-2">
                <ShieldCheck className="h-4 w-4 text-emerald-400" />
                Reconciliation Assertions
              </h3>
              <div className="space-y-2">
                {report.assertions.map((a) => (
                  <div key={a.name} className="p-2.5 bg-slate-950 border border-slate-800 rounded-lg text-xs">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-medium text-white">{a.name}</span>
                      <span className={`text-[10px] font-mono font-semibold ${a.status === "PASS" ? "text-emerald-400" : "text-amber-400"}`}>
                        {a.status}
                      </span>
                    </div>
                    <p className="text-[11px] text-slate-400 mt-0.5">{a.detail}</p>
                  </div>
                ))}
              </div>
            </div>

            <div className="lg:col-span-2 bg-slate-900 border border-slate-800 rounded-xl p-5 space-y-3">
              <h3 className="text-sm font-semibold text-white flex items-center gap-2">
                <AlertTriangle className="h-4 w-4 text-rose-400" />
                Top Flagged Banking Transactions
              </h3>
              {report.flaggedTxns.length === 0 ? (
                <p className="text-xs text-slate-400">No high-risk transactions detected in the latest batch.</p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs border-collapse">
                    <thead className="border-b border-slate-800 text-[11px] font-mono text-slate-400">
                      <tr>
                        <th className="py-2 pr-3">TXN ID</th>
                        <th className="py-2 pr-3">Channel</th>
                        <th className="py-2 pr-3">Merchant</th>
                        <th className="py-2 pr-3">Country</th>
                        <th className="py-2 pr-3">Amount (USD)</th>
                        <th className="py-2">Risk Score</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-800/70 font-mono text-[11px]">
                      {report.flaggedTxns.map((t) => (
                        <tr key={t.txn_id} className="hover:bg-slate-800/40">
                          <td className="py-2 pr-3 text-slate-300">{t.txn_id}</td>
                          <td className="py-2 pr-3 text-amber-400">{t.payment_channel}</td>
                          <td className="py-2 pr-3 text-white font-sans">{t.merchant}</td>
                          <td className="py-2 pr-3 text-slate-400">{t.country}</td>
                          <td className="py-2 pr-3 text-rose-400 tabular-nums">${Number(t.amount_usd).toLocaleString()}</td>
                          <td className="py-2 text-rose-300 font-semibold tabular-nums">{t.device_risk_score}/100</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </div>

          {/* Databricks Free Edition Real Data Sync Card */}
          <div className="bg-slate-900 border border-slate-800 rounded-xl p-5 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h3 className="text-sm font-semibold text-white flex items-center gap-2">
                  <Cloud className="h-4 w-4 text-amber-400" />
                  Sync Real Gold Tables to Databricks Free Edition
                </h3>
                <p className="text-xs text-slate-400 mt-0.5">
                  Pushes these exact ingested Gold summary rows ({scriptData?.rowCount || 0} rows) into <span className="font-mono text-cyan-400">{scriptData?.schemaName || "workspace.datadoctor_gold"}</span> on your Serverless SQL Warehouse—or copy the generated SQL script to run anytime.
                </p>
              </div>
              <div className="flex flex-wrap gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => setShowScript((v) => !v)}
                  className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-xs text-white cursor-pointer"
                >
                  {showScript ? "Hide SQL Script" : "Preview SQL Script"}
                </button>
                <button
                  type="button"
                  onClick={handleCopyScript}
                  className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-xs text-white flex items-center gap-1.5 cursor-pointer"
                >
                  {copiedScript ? <Check className="h-3.5 w-3.5 text-emerald-400" /> : <Copy className="h-3.5 w-3.5 text-cyan-400" />}
                  {copiedScript ? "Copied SQL" : "Copy SQL"}
                </button>
                <button
                  type="button"
                  onClick={handlePushDatabricks}
                  disabled={pushingDbx}
                  className="px-3.5 py-1.5 rounded-lg bg-amber-500 hover:bg-amber-400 disabled:opacity-50 text-slate-950 font-semibold text-xs flex items-center gap-1.5 cursor-pointer"
                >
                  {pushingDbx ? <RefreshCw className="h-3.5 w-3.5 animate-spin" /> : <Cloud className="h-3.5 w-3.5" />}
                  {pushingDbx ? "Pushing..." : "Push Live to Databricks"}
                </button>
              </div>
            </div>

            {dbxResult && (
              <div className={`p-3 rounded-lg border text-xs space-y-1.5 ${dbxResult.ok ? "bg-emerald-500/10 border-emerald-500/25 text-emerald-200" : "bg-amber-500/10 border-amber-500/25 text-amber-200"}`}>
                <p className="font-semibold flex items-center gap-1.5">
                  {dbxResult.ok ? <CheckCircle2 className="h-4 w-4" /> : <AlertTriangle className="h-4 w-4" />}
                  {dbxResult.ok
                    ? `Synced real Gold tables to ${dbxResult.warehouseName} (${dbxResult.schemaName}).`
                    : dbxResult.error || "Sync incomplete — you can copy and run the SQL script below in Databricks SQL Editor."}
                </p>
                {dbxResult.results.map((r, i) => (
                  <p key={i} className="text-[11px] font-mono">
                    {r.ok ? "PASS" : "ERR"} · {r.label} ({r.durationMs}ms){r.error ? ` — ${r.error}` : ""}
                  </p>
                ))}
              </div>
            )}

            {showScript && scriptData?.fullScript && (
              <pre className="p-3.5 bg-slate-950 border border-slate-800 rounded-lg text-[11px] font-mono text-emerald-300 overflow-x-auto max-h-72">
                {scriptData.fullScript}
              </pre>
            )}
          </div>
        </>
      )}
    </div>
  );
}
