import React, { useState, useEffect } from "react";
import {
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
  AreaChart,
  Area
} from "recharts";
import {
  TrendingUp,
  CheckCircle,
  AlertCircle,
  ArrowRight,
  Wrench,
  Database,
  Server,
  Play,
  ChevronRight,
  Cpu,
  HardDrive,
  Sparkles,
  Activity,
  Bot,
  ShieldAlert
} from "lucide-react";
import { Pipeline, PipelineRun, AnalyticsResponse, SystemStats } from "../types";
import MedallionFlowCanvas, { FlowStepItem } from "./MedallionFlowCanvas";

interface DashboardViewProps {
  pipelines: Pipeline[];
  runs: PipelineRun[];
  onViewRun: (runId: string) => void;
  onNavigateToBuilder?: () => void;
  onNavigateToMonitor?: () => void;
  onNavigateToLake?: () => void;
  onNavigateToCopilot?: () => void;
  onNavigateToEnterprise?: () => void;
  onRunPipeline?: (pipelineId: string) => void;
}

function formatBytes(bytes: number): string {
  if (!bytes || bytes <= 0) return "0 B";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function formatUptime(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds || 0));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  if (h > 0) return `${h}h ${m}m`;
  if (m > 0) return `${m}m ${sec}s`;
  return `${sec}s`;
}

const AI_PROVIDER_LABEL: Record<string, string> = {
  "local-rag-free": "Built-in Free AI & Search",
  "ollama-local": "Ollama Local LLM",
  "gemini-free-tier": "Gemini Free Tier"
};

export default function DashboardView({
  pipelines,
  runs,
  onViewRun,
  onNavigateToBuilder,
  onNavigateToMonitor,
  onNavigateToLake,
  onNavigateToCopilot,
  onNavigateToEnterprise,
  onRunPipeline
}: DashboardViewProps) {
  const [analytics, setAnalytics] = useState<AnalyticsResponse | null>(null);
  const [systemStats, setSystemStats] = useState<SystemStats | null>(null);

  useEffect(() => {
    fetch("/api/analytics")
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (data) setAnalytics(data);
      })
      .catch((err) => console.error("Failed to fetch analytics", err));

    fetch("/api/system-stats")
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (data) setSystemStats(data);
      })
      .catch((err) => console.error("Failed to fetch system stats", err));
  }, [runs]);

  const totalRuns = analytics?.totalRuns ?? runs.length;
  const completedRuns = analytics?.completedRuns ?? runs.filter((r) => r.status === "COMPLETED").length;
  const failedRuns = runs.filter((r) => r.status === "FAILED");
  const failedCount = failedRuns.length;

  const successRateNum = analytics
    ? parseFloat(analytics.successRate)
    : totalRuns > 0
    ? (completedRuns / totalRuns) * 100
    : 0;
  const successRateLabel = totalRuns > 0 ? successRateNum.toFixed(1) : "—";

  const totalVolume = analytics?.totalVolume ?? runs.reduce((acc, r) => acc + (r.rows_read || 0), 0);
  const avgQuality = analytics?.avgQualityScore ?? (
    runs.length > 0
      ? (runs.reduce((acc, r) => acc + (r.quality_score || 0), 0) / runs.length).toFixed(1)
      : "—"
  );
  const goldRevenue = analytics?.goldRevenue ?? 0;
  const goldTableCount = analytics?.goldTableCount ?? 0;
  const quarantinedRows = analytics?.quarantinedRows ?? 0;
  const throughputData = analytics?.throughputData ?? [];

  const recentRuns = [...runs].reverse().slice(0, 6);
  const defaultPipeline = pipelines.find((p) => p.id === "pipeline_medallion_batch") || pipelines[0];

  const handleRunSample = () => {
    if (defaultPipeline && onRunPipeline) {
      onRunPipeline(defaultPipeline.id);
    } else if (onNavigateToBuilder) {
      onNavigateToBuilder();
    }
  };

  return (
    <div id="dashboard-container" className="space-y-6">
      {/* 1. Header Banner */}
      <div id="executive-header-banner" className="bg-slate-900 border border-slate-800 rounded-2xl p-6">
        <div className="flex flex-col xl:flex-row justify-between gap-6 items-start xl:items-center">
          <div className="space-y-2 max-w-3xl">
            <p className="text-[11px] font-mono text-emerald-400 uppercase tracking-wider">
              Full Working Flow Included · {systemStats ? AI_PROVIDER_LABEL[systemStats.activeAiProvider] || systemStats.activeAiProvider : "Built-in Free AI & Search"}
            </p>
            <h2 className="text-2xl font-bold text-white tracking-tight">Welcome to DataDoctor AI</h2>
            <p className="text-slate-300 text-sm leading-relaxed">
              This app turns messy raw data into clean, trustworthy summary tables—and gives you an AI helper to explain results and fix errors. Everything works right now in Free mode; only switch to Enterprise if you want to connect your own paid cloud accounts.
            </p>
          </div>

          <div className="flex items-center gap-2.5 flex-wrap shrink-0">
            <button
              type="button"
              onClick={handleRunSample}
              className="px-4 py-2 bg-cyan-500 hover:bg-cyan-400 text-slate-950 font-semibold text-xs rounded-lg flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Play className="h-3.5 w-3.5 fill-slate-950" />
              Try 1-Click Pipeline
            </button>
            {onNavigateToCopilot && (
              <button
                type="button"
                onClick={onNavigateToCopilot}
                className="px-4 py-2 bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-100 font-medium text-xs rounded-lg flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Bot className="h-3.5 w-3.5 text-amber-400" />
                Ask AI Copilot
              </button>
            )}
          </div>
        </div>
      </div>

      {/* 1b. Simple 4-Step Guided Journey ("Start Here") */}
      <div id="quickstart-guide" className="bg-slate-900/70 border border-slate-800 rounded-2xl p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-semibold text-white">Start Here: How to Use This App in 4 Steps</h3>
            <p className="text-xs text-slate-400 mt-0.5">
              Follow these steps in order—every step uses your real data and works in Free mode.
            </p>
          </div>
          <span className="text-[11px] font-mono text-emerald-400">
            {(systemStats?.lakeTableCount ?? 0) > 0 && completedRuns > 0
              ? "Data & pipelines active"
              : (systemStats?.lakeTableCount ?? 0) > 0
              ? "Data loaded — run Step 2"
              : "Start at Step 1"}
          </span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3">
          {/* Step 1 */}
          <div className="p-4 bg-slate-950 border border-slate-800 rounded-xl flex flex-col justify-between gap-3">
            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <span className="text-[10px] font-mono font-semibold text-cyan-400 uppercase">Step 1 · Load Data</span>
                {(systemStats?.lakeTableCount ?? 0) > 0 && <CheckCircle className="h-3.5 w-3.5 text-emerald-400" />}
              </div>
              <p className="text-xs font-semibold text-white">Bring in Raw Data</p>
              <p className="text-[11px] text-slate-400 leading-relaxed">
                Upload a CSV/JSON file, pull from a live API link, or click &ldquo;Load Sample Dataset&rdquo;.
              </p>
            </div>
            <button
              type="button"
              onClick={() => (onNavigateToLake ? onNavigateToLake() : onNavigateToBuilder?.())}
              className="w-full py-1.5 px-3 bg-slate-900 hover:bg-slate-800 border border-slate-700 text-slate-200 text-xs font-medium rounded-lg flex items-center justify-center gap-1 cursor-pointer"
            >
              Open Data Tables <ArrowRight className="h-3 w-3" />
            </button>
          </div>

          {/* Step 2 */}
          <div className="p-4 bg-slate-950 border border-slate-800 rounded-xl flex flex-col justify-between gap-3">
            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <span className="text-[10px] font-mono font-semibold text-cyan-400 uppercase">Step 2 · Clean &amp; Build</span>
                {completedRuns > 0 && <CheckCircle className="h-3.5 w-3.5 text-emerald-400" />}
              </div>
              <p className="text-xs font-semibold text-white">Run a Pipeline</p>
              <p className="text-[11px] text-slate-400 leading-relaxed">
                Removes duplicates, separates bad rows (Quarantine), and builds clean summary tables (Gold).
              </p>
            </div>
            <button
              type="button"
              onClick={handleRunSample}
              className="w-full py-1.5 px-3 bg-cyan-500/15 hover:bg-cyan-500/25 border border-cyan-500/30 text-cyan-300 text-xs font-semibold rounded-lg flex items-center justify-center gap-1 cursor-pointer"
            >
              Run Pipeline Now <Play className="h-3 w-3 fill-cyan-300" />
            </button>
          </div>

          {/* Step 3 */}
          <div className="p-4 bg-slate-950 border border-slate-800 rounded-xl flex flex-col justify-between gap-3">
            <div className="space-y-1.5">
              <span className="text-[10px] font-mono font-semibold text-amber-400 uppercase block">Step 3 · Ask AI (RAG)</span>
              <p className="text-xs font-semibold text-white">Chat With Your Data</p>
              <p className="text-[11px] text-slate-400 leading-relaxed">
                Ask &ldquo;Summarize my Gold revenue&rdquo; or &ldquo;Fix failed runs&rdquo;. AI reads your actual tables before answering.
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigateToCopilot?.()}
              className="w-full py-1.5 px-3 bg-slate-900 hover:bg-slate-800 border border-slate-700 text-slate-200 text-xs font-medium rounded-lg flex items-center justify-center gap-1 cursor-pointer"
            >
              Open AI Copilot <ArrowRight className="h-3 w-3" />
            </button>
          </div>

          {/* Step 4 */}
          <div className="p-4 bg-slate-950 border border-slate-800 rounded-xl flex flex-col justify-between gap-3">
            <div className="space-y-1.5">
              <span className="text-[10px] font-mono font-semibold text-emerald-400 uppercase block">Step 4 · Automate &amp; Protect</span>
              <p className="text-xs font-semibold text-white">Schedules, Docs &amp; Safety</p>
              <p className="text-[11px] text-slate-400 leading-relaxed">
                Set auto-run timers, test live updates, add notes for the AI, or check passwords &amp; activity logs.
              </p>
            </div>
            <button
              type="button"
              onClick={() => (onNavigateToEnterprise ? onNavigateToEnterprise() : onNavigateToMonitor?.())}
              className="w-full py-1.5 px-3 bg-slate-900 hover:bg-slate-800 border border-slate-700 text-slate-200 text-xs font-medium rounded-lg flex items-center justify-center gap-1 cursor-pointer"
            >
              Open Automation &amp; Safety <ArrowRight className="h-3 w-3" />
            </button>
          </div>
        </div>
      </div>

      {/* 2. Core Real Operational Metrics Grid */}
      <div id="telemetry-metrics-grid" className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
        {/* Metric 1: Pipeline Success Rate */}
        <div className="bg-slate-900 border border-slate-800 rounded-xl p-5 flex flex-col justify-between">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-mono text-slate-400 uppercase">Success Rate</span>
            <span className={`text-[11px] font-mono font-semibold ${
              totalRuns === 0
                ? "text-slate-500"
                : successRateNum >= 90
                ? "text-emerald-400"
                : "text-amber-400"
            }`}>
              {totalRuns === 0 ? "NO RUNS" : successRateNum >= 90 ? "HEALTHY" : "NEEDS REPAIR"}
            </span>
          </div>
          <div className="my-3 flex items-center gap-4">
            <div className="relative h-14 w-14 flex items-center justify-center shrink-0">
              <svg className="w-full h-full transform -rotate-90">
                <circle cx="28" cy="28" r="24" stroke="#1e293b" strokeWidth="4" fill="transparent" />
                <circle
                  cx="28"
                  cy="28"
                  r="24"
                  stroke={totalRuns === 0 ? "#334155" : successRateNum >= 90 ? "#10b981" : "#f59e0b"}
                  strokeWidth="4"
                  fill="transparent"
                  strokeDasharray={`${2 * Math.PI * 24}`}
                  strokeDashoffset={`${2 * Math.PI * 24 * (1 - (totalRuns > 0 ? successRateNum : 0) / 100)}`}
                  strokeLinecap="round"
                />
              </svg>
              <span className="absolute text-xs font-mono font-bold tabular-nums text-white">
                {totalRuns > 0 ? `${Math.round(successRateNum)}%` : "—"}
              </span>
            </div>
            <div>
              <span className="text-xl font-bold font-mono tabular-nums text-white block">
                {successRateLabel}{totalRuns > 0 ? "%" : ""}
              </span>
              <span className="text-[11px] text-slate-500 font-mono block tabular-nums">
                {completedRuns} / {totalRuns} runs ok
              </span>
            </div>
          </div>
          <div className="pt-2 border-t border-slate-800 flex justify-between items-center text-[11px] text-slate-400 font-mono tabular-nums">
            <span className="flex items-center gap-1">
              <CheckCircle className="h-3.5 w-3.5 text-emerald-400" />
              {completedRuns} OK
            </span>
            <span className={`flex items-center gap-1 ${failedCount > 0 ? "text-rose-400 font-semibold" : "text-slate-500"}`}>
              <AlertCircle className="h-3.5 w-3.5" />
              {failedCount} FAIL
            </span>
          </div>
        </div>

        {/* Metric 2: Total Rows Processed */}
        <div className="bg-slate-900 border border-slate-800 rounded-xl p-5 flex flex-col justify-between">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-mono text-slate-400 uppercase">Rows Processed</span>
            <span className="text-[11px] font-mono text-cyan-400">ALL RUNS</span>
          </div>
          <div className="my-2.5">
            <span className="text-3xl font-bold font-mono tabular-nums text-white block">
              {totalVolume.toLocaleString()}
            </span>
            <span className="text-xs text-slate-400 block mt-1">
              Actual rows read from local Bronze files
            </span>
          </div>
          <div className="pt-2 border-t border-slate-800 flex items-center gap-1.5 text-[11px] text-slate-400 font-mono tabular-nums">
            <TrendingUp className="h-3.5 w-3.5 text-cyan-400 shrink-0" />
            <span>
              {totalRuns > 0 ? `${Math.round(totalVolume / totalRuns).toLocaleString()} avg rows / run` : "Run a pipeline to ingest"}
            </span>
          </div>
        </div>

        {/* Metric 3: Avg Data Quality Score */}
        <div className="bg-slate-900 border border-slate-800 rounded-xl p-5 flex flex-col justify-between">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-mono text-slate-400 uppercase">Avg Data Quality</span>
            <span className="text-[11px] font-mono text-emerald-400">MEASURED</span>
          </div>
          <div className="my-2.5">
            <span className="text-3xl font-bold font-mono tabular-nums text-white block">
              {avgQuality}{avgQuality !== "—" ? "%" : ""}
            </span>
            <span className="text-xs text-slate-400 block mt-1">
              Computed from real nulls & duplicates
            </span>
          </div>
          <div className="pt-2 border-t border-slate-800 flex justify-between items-center text-[11px] text-slate-400 font-mono tabular-nums">
            <span className={`flex items-center gap-1 ${quarantinedRows > 0 ? "text-amber-400" : "text-slate-400"}`}>
              <ShieldAlert className="h-3.5 w-3.5" />
              {quarantinedRows.toLocaleString()} quarantined
            </span>
            <span>{pipelines.length} pipelines</span>
          </div>
        </div>

        {/* Metric 4: Real Gold Revenue & Local Compute Cost */}
        <div className="bg-slate-900 border border-slate-800 rounded-xl p-5 flex flex-col justify-between">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-mono text-slate-400 uppercase">Gold Revenue</span>
            <span className="text-[11px] font-mono text-emerald-400">$0 COMPUTE</span>
          </div>
          <div className="my-2.5">
            <span className="text-3xl font-bold font-mono tabular-nums text-emerald-400 block">
              ${goldRevenue.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
            </span>
            <span className="text-xs text-slate-400 block mt-1">
              Aggregated across {goldTableCount} Gold table{goldTableCount === 1 ? "" : "s"}
            </span>
          </div>
          <div className="pt-2 border-t border-slate-800 flex items-center justify-between text-[11px] text-slate-400 font-mono tabular-nums">
            <span className="text-slate-300">Cloud Cost: $0.00</span>
            <span>Local Disk</span>
          </div>
        </div>
      </div>

      {/* 2b. Animated Source -> Target -> Gold Data Flow Overview */}
      {(() => {
        const latestRun = runs.length > 0 ? runs[runs.length - 1] : null;
        const primaryPipeline = latestRun
          ? pipelines.find((p) => p.id === latestRun.pipeline_id)
          : pipelines[0];

        const flowSteps: FlowStepItem[] =
          latestRun && latestRun.step_runs.length > 0
            ? latestRun.step_runs.map((sr) => {
                const meta = primaryPipeline?.steps.find((s) => s.id === sr.step_id);
                return {
                  id: sr.step_id,
                  name: meta?.name || "Pipeline Step",
                  stage: meta?.stage || "Silver",
                  stepType: meta?.stepType || "transform",
                  status: sr.status,
                  rowsProcessed: sr.rows_processed,
                  errorMessage: sr.error_message
                };
              })
            : primaryPipeline && primaryPipeline.steps.length > 0
            ? primaryPipeline.steps.map((s) => ({
                id: s.id,
                name: s.name,
                stage: s.stage,
                stepType: s.stepType,
                status: "COMPLETED"
              }))
            : [
                { id: "src_bronze", name: "Raw Ingestion", stage: "Bronze", stepType: "source", status: "COMPLETED" },
                { id: "tgt_silver", name: "Cleanse & Dedup", stage: "Silver", stepType: "transform", status: "COMPLETED" },
                { id: "cur_gold", name: "Curated Gold KPIs", stage: "Gold", stepType: "sink", status: "COMPLETED" }
              ];

        return (
          <MedallionFlowCanvas
            title="Live Medallion Flow (Source to Gold)"
            subtitle={
              primaryPipeline
                ? `${primaryPipeline.name}${latestRun ? ` · Run ${latestRun.id}` : " · Ready to execute"}`
                : "Bronze → Silver → Gold execution preview."
            }
            steps={flowSteps}
            totalRowsBaseline={
              latestRun?.rows_read || primaryPipeline?.datasetProfile?.row_count || 120
            }
            autoPlay={true}
            onSelectStep={() => {
              if (latestRun) {
                onViewRun(latestRun.id);
              } else if (onNavigateToBuilder) {
                onNavigateToBuilder();
              }
            }}
            headerAction={
              <div className="flex items-center gap-2 shrink-0">
                {onNavigateToLake && (
                  <button
                    type="button"
                    onClick={onNavigateToLake}
                    className="px-3 py-1.5 bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-100 font-medium text-xs rounded-lg flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <Database className="h-3.5 w-3.5 text-emerald-400" />
                    Inspect Tables
                  </button>
                )}
                {onNavigateToMonitor && (
                  <button
                    type="button"
                    onClick={onNavigateToMonitor}
                    className="px-3 py-1.5 bg-cyan-500 hover:bg-cyan-400 text-slate-950 font-semibold text-xs rounded-lg flex items-center gap-1 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    Open Monitor
                    <ArrowRight className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>
            }
          />
        );
      })()}

      {/* 3. Failed Pipeline Alert */}
      {failedCount > 0 && (
        <div id="failed-pipeline-triage-panel" className="bg-rose-950/20 border border-rose-500/30 rounded-xl p-5 flex flex-col lg:flex-row justify-between items-start lg:items-center gap-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <AlertCircle className="h-4 w-4 text-rose-400 shrink-0" />
              <span className="text-xs font-bold text-rose-300 font-mono uppercase tracking-wide">
                {failedCount} Failed Pipeline Run{failedCount === 1 ? "" : "s"} Need Attention
              </span>
            </div>
            <p className="text-xs text-slate-300 max-w-3xl leading-relaxed">
              Pipeline <strong className="text-white">{failedRuns[failedRuns.length - 1].pipeline_name}</strong> stopped at step{" "}
              <strong className="text-white font-mono">
                {failedRuns[failedRuns.length - 1].step_runs.find((sr) => sr.status === "FAILED")?.step_id || "unknown"}
              </strong>. Use Monitor & Repair or ask the RAG AI Copilot to generate and apply a verified patch.
            </p>
          </div>
          <div className="flex gap-2.5 shrink-0">
            <button
              type="button"
              onClick={() => onViewRun(failedRuns[failedRuns.length - 1].id)}
              className="px-3.5 py-2 bg-rose-500 hover:bg-rose-400 text-slate-950 font-semibold text-xs rounded-lg flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Wrench className="h-3.5 w-3.5" />
              Inspect & Repair
            </button>
          </div>
        </div>
      )}

      {/* 4. Real Execution Telemetry Chart & Actionable Quick Actions */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <div className="lg:col-span-2 bg-slate-900 border border-slate-800 rounded-xl p-5 space-y-5">
          <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-2">
            <div>
              <h3 className="text-sm font-semibold text-white">Real Run Throughput & Quality History</h3>
              <p className="text-slate-400 text-xs mt-0.5">
                Last {throughputData.length} actual pipeline execution{throughputData.length === 1 ? "" : "s"} recorded locally.
              </p>
            </div>
            <div className="flex items-center gap-3 text-[11px] font-mono">
              <span className="text-cyan-400">Rows Read</span>
              <span className="text-slate-600">·</span>
              <span className="text-emerald-400">Quality %</span>
            </div>
          </div>

          {throughputData.length === 0 ? (
            <div className="h-64 rounded-xl bg-slate-950 border border-slate-800 flex flex-col items-center justify-center text-center p-6 space-y-3">
              <Activity className="h-7 w-7 text-slate-600" />
              <div>
                <p className="text-sm font-medium text-slate-300">No execution telemetry yet</p>
                <p className="text-xs text-slate-500 mt-1">
                  Run a pipeline to populate real throughput, row count, and data quality metrics.
                </p>
              </div>
              <button
                type="button"
                onClick={handleRunSample}
                className="px-3.5 py-2 bg-cyan-500 hover:bg-cyan-400 text-slate-950 text-xs font-semibold rounded-lg flex items-center gap-1.5 cursor-pointer"
              >
                <Play className="h-3.5 w-3.5 fill-slate-950" />
                Run Sample Pipeline
              </button>
            </div>
          ) : (
            <div className="h-64">
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={throughputData}>
                  <defs>
                    <linearGradient id="colorVolumeMain" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="#06b6d4" stopOpacity={0.25} />
                      <stop offset="95%" stopColor="#06b6d4" stopOpacity={0} />
                    </linearGradient>
                    <linearGradient id="colorQualityMain" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="#10b981" stopOpacity={0.25} />
                      <stop offset="95%" stopColor="#10b981" stopOpacity={0} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" />
                  <XAxis dataKey="name" stroke="#64748b" fontSize={11} tickLine={false} />
                  <YAxis stroke="#64748b" fontSize={11} tickLine={false} />
                  <Tooltip
                    contentStyle={{
                      backgroundColor: "#0f172a",
                      borderColor: "#334155",
                      color: "#fff",
                      fontSize: 12
                    }}
                  />
                  <Area
                    type="monotone"
                    dataKey="Volume"
                    name="Rows Read"
                    stroke="#06b6d4"
                    fillOpacity={1}
                    fill="url(#colorVolumeMain)"
                    strokeWidth={2}
                  />
                  <Area
                    type="monotone"
                    dataKey="Quality"
                    name="Quality Score (%)"
                    stroke="#10b981"
                    fillOpacity={1}
                    fill="url(#colorQualityMain)"
                    strokeWidth={2}
                  />
                </AreaChart>
              </ResponsiveContainer>
            </div>
          )}
        </div>

        {/* Real Actionable Quick Actions */}
        <div className="bg-slate-900 border border-slate-800 rounded-xl p-5 flex flex-col justify-between">
          <div className="space-y-4">
            <div className="flex items-center justify-between pb-2.5 border-b border-slate-800">
              <div className="flex items-center gap-2">
                <Sparkles className="h-4 w-4 text-cyan-400" />
                <h3 className="text-sm font-semibold text-white">Quick Actions</h3>
              </div>
              <span className="text-[11px] font-mono text-slate-500">FREE LOCAL</span>
            </div>

            <div className="space-y-2.5">
              <button
                type="button"
                onClick={handleRunSample}
                className="w-full text-left p-3 bg-slate-950 hover:bg-slate-800/80 border border-slate-800 rounded-xl transition-colors flex items-start gap-3 cursor-pointer"
              >
                <Play className="h-4 w-4 text-cyan-400 mt-0.5 shrink-0" />
                <div>
                  <span className="text-xs font-semibold text-white block">Run Sample Medallion Pipeline</span>
                  <span className="text-[11px] text-slate-400 block mt-0.5">
                    Ingests Bronze CSV, removes dupes, quarantines nulls, and writes Gold aggregates.
                  </span>
                </div>
              </button>

              {onNavigateToLake && (
                <button
                  type="button"
                  onClick={onNavigateToLake}
                  className="w-full text-left p-3 bg-slate-950 hover:bg-slate-800/80 border border-slate-800 rounded-xl transition-colors flex items-start gap-3 cursor-pointer"
                >
                  <Database className="h-4 w-4 text-emerald-400 mt-0.5 shrink-0" />
                  <div>
                    <span className="text-xs font-semibold text-white block">Inspect Quarantine & Gold Tables</span>
                    <span className="text-[11px] text-slate-400 block mt-0.5 font-mono tabular-nums">
                      {quarantinedRows} quarantined · {goldTableCount} Gold tables ready
                    </span>
                  </div>
                </button>
              )}

              {onNavigateToCopilot && (
                <button
                  type="button"
                  onClick={onNavigateToCopilot}
                  className="w-full text-left p-3 bg-slate-950 hover:bg-slate-800/80 border border-slate-800 rounded-xl transition-colors flex items-start gap-3 cursor-pointer"
                >
                  <Bot className="h-4 w-4 text-amber-400 mt-0.5 shrink-0" />
                  <div>
                    <span className="text-xs font-semibold text-white block">Open RAG AI Copilot & Agents</span>
                    <span className="text-[11px] text-slate-400 block mt-0.5 font-mono tabular-nums">
                      {systemStats?.ragIndexedDocs ?? 0} indexed docs · Tool-calling ready
                    </span>
                  </div>
                </button>
              )}

              {onNavigateToBuilder && (
                <button
                  type="button"
                  onClick={onNavigateToBuilder}
                  className="w-full text-left p-3 bg-slate-950 hover:bg-slate-800/80 border border-slate-800 rounded-xl transition-colors flex items-start gap-3 cursor-pointer"
                >
                  <Wrench className="h-4 w-4 text-slate-300 mt-0.5 shrink-0" />
                  <div>
                    <span className="text-xs font-semibold text-white block">Upload Custom CSV / JSON</span>
                    <span className="text-[11px] text-slate-400 block mt-0.5">
                      Profile real columns, nulls, and duplicates before building a DAG.
                    </span>
                  </div>
                </button>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* 5. Real Host Runtime & Local Engine Telemetry */}
      <div id="active-executors-section" className="bg-slate-900 border border-slate-800 rounded-xl p-5 space-y-4">
        <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-2 pb-3 border-b border-slate-800">
          <div className="flex items-center gap-2">
            <Server className="h-4 w-4 text-cyan-400" />
            <div>
              <h3 className="text-sm font-semibold text-white">Host Runtime & Local Engine Telemetry</h3>
              <p className="text-slate-400 text-xs mt-0.5">
                Live metrics reported directly from this Node.js process and local disk storage.
              </p>
            </div>
          </div>
          {systemStats && (
            <span className="text-[11px] font-mono text-slate-400 tabular-nums">
              Uptime: {formatUptime(systemStats.uptimeSeconds)} · Engine: {systemStats.executionEngine}
            </span>
          )}
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-4">
          <div className="p-4 bg-slate-950 border border-slate-800 rounded-xl space-y-2">
            <div className="flex items-center gap-2 text-xs font-semibold text-slate-200">
              <Cpu className="h-4 w-4 text-cyan-400" />
              CPU Allocation
            </div>
            <p className="text-2xl font-bold font-mono tabular-nums text-white">
              {systemStats ? `${systemStats.cpuCores} cores` : "—"}
            </p>
            <p className="text-[11px] text-slate-400 truncate" title={systemStats?.cpuModel}>
              {systemStats?.cpuModel || "Reading host CPU..."}
            </p>
          </div>

          <div className="p-4 bg-slate-950 border border-slate-800 rounded-xl space-y-2">
            <div className="flex items-center gap-2 text-xs font-semibold text-slate-200">
              <Activity className="h-4 w-4 text-emerald-400" />
              Memory & Heap
            </div>
            <p className="text-2xl font-bold font-mono tabular-nums text-white">
              {systemStats ? `${systemStats.usedMemoryPct}% used` : "—"}
            </p>
            <p className="text-[11px] font-mono tabular-nums text-slate-400">
              {systemStats
                ? `${systemStats.freeMemoryGB} / ${systemStats.totalMemoryGB} GB free · Heap ${systemStats.heapUsedMB}/${systemStats.heapTotalMB} MB`
                : "Reading memory stats..."}
            </p>
          </div>

          <div className="p-4 bg-slate-950 border border-slate-800 rounded-xl space-y-2">
            <div className="flex items-center gap-2 text-xs font-semibold text-slate-200">
              <HardDrive className="h-4 w-4 text-amber-400" />
              Local Lake Storage
            </div>
            <p className="text-2xl font-bold font-mono tabular-nums text-white">
              {systemStats ? formatBytes(systemStats.lakeStorageBytes) : "—"}
            </p>
            <p className="text-[11px] font-mono tabular-nums text-slate-400">
              {systemStats ? `${systemStats.lakeTableCount} persisted tables across 4 layers` : "Scanning /data/lake..."}
            </p>
          </div>

          <div className="p-4 bg-slate-950 border border-slate-800 rounded-xl space-y-2">
            <div className="flex items-center gap-2 text-xs font-semibold text-slate-200">
              <Bot className="h-4 w-4 text-cyan-400" />
              RAG Index & AI Provider
            </div>
            <p className="text-2xl font-bold font-mono tabular-nums text-white">
              {systemStats ? `${systemStats.ragIndexedDocs} docs` : "—"}
            </p>
            <p className="text-[11px] text-slate-400 truncate">
              {systemStats
                ? AI_PROVIDER_LABEL[systemStats.activeAiProvider] || systemStats.activeAiProvider
                : "Loading RAG index..."}
            </p>
          </div>
        </div>
      </div>

      {/* 6. Recent Telemetry Runs List */}
      <div id="recent-runs-panel" className="bg-slate-900 border border-slate-800 rounded-xl p-5">
        <div className="flex items-center justify-between pb-4 border-b border-slate-800">
          <div>
            <h3 className="text-sm font-semibold text-white">Recent Execution Runs</h3>
            <p className="text-slate-400 text-xs mt-0.5">Actual execution history saved in /data/runs.json.</p>
          </div>
          {onNavigateToMonitor && (
            <button
              type="button"
              onClick={onNavigateToMonitor}
              className="text-xs text-cyan-400 hover:text-cyan-300 font-semibold flex items-center gap-1 font-mono uppercase whitespace-nowrap shrink-0 cursor-pointer"
            >
              Monitor Workspace
              <ChevronRight className="h-4 w-4" />
            </button>
          )}
        </div>
        <div className="overflow-x-auto mt-4">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-slate-800 text-slate-400 uppercase font-mono tracking-wider text-[10px]">
                <th className="py-3 px-4">Run ID</th>
                <th className="py-3 px-4">Pipeline</th>
                <th className="py-3 px-4">Started At</th>
                <th className="py-3 px-4">Backend Engine</th>
                <th className="py-3 px-4 text-right">Rows Read</th>
                <th className="py-3 px-4 text-right">Quality</th>
                <th className="py-3 px-4">Status</th>
                <th className="py-3 px-4 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/60">
              {recentRuns.length === 0 ? (
                <tr>
                  <td colSpan={8} className="py-8 text-center text-slate-500 font-mono">
                    No runs executed yet. Click &quot;Run Medallion Pipeline&quot; to process real data.
                  </td>
                </tr>
              ) : (
                recentRuns.map((run) => (
                  <tr key={run.id} className="hover:bg-slate-800/30 transition-colors">
                    <td className="py-3 px-4 font-mono text-slate-300 font-semibold">{run.id}</td>
                    <td className="py-3 px-4 text-slate-200 font-medium">{run.pipeline_name}</td>
                    <td className="py-3 px-4 text-slate-400 font-mono tabular-nums">
                      {new Date(run.started_at).toLocaleTimeString()}
                    </td>
                    <td className="py-3 px-4 font-mono text-slate-400 text-[11px]">
                      {run.execution_backend}
                    </td>
                    <td className="py-3 px-4 text-right text-slate-300 font-mono tabular-nums">
                      {(run.rows_read ?? 0).toLocaleString()}
                    </td>
                    <td className="py-3 px-4 text-right text-slate-300 font-mono tabular-nums">
                      {run.quality_score !== undefined ? `${run.quality_score.toFixed(1)}%` : "—"}
                    </td>
                    <td className="py-3 px-4">
                      <span
                        className={`inline-flex items-center gap-1.5 text-[11px] font-semibold font-mono ${
                          run.status === "COMPLETED"
                            ? "text-emerald-400"
                            : run.status === "FAILED"
                            ? "text-rose-400"
                            : "text-cyan-400"
                        }`}
                      >
                        {run.status === "COMPLETED" && <CheckCircle className="h-3.5 w-3.5" />}
                        {run.status === "FAILED" && <AlertCircle className="h-3.5 w-3.5" />}
                        {run.status === "RUNNING" && <Activity className="h-3.5 w-3.5" />}
                        {run.status}
                      </span>
                    </td>
                    <td className="py-3 px-4 text-right">
                      <button
                        type="button"
                        onClick={() => onViewRun(run.id)}
                        className="text-cyan-400 hover:text-white font-semibold flex items-center gap-1 justify-end ml-auto whitespace-nowrap cursor-pointer"
                      >
                        Inspect <ArrowRight className="h-3.5 w-3.5" />
                      </button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
