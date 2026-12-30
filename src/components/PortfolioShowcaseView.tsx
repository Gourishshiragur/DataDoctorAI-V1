import React, { useEffect, useState } from "react";
import {
  Sparkles,
  Play,
  ArrowRight,
  ExternalLink,
  Download,
  CheckCircle2,
  Database,
  ShieldCheck,
  Terminal,
  Brain,
  BarChart3,
  Globe,
  RefreshCw,
  Award,
  Layers
} from "lucide-react";

interface PortfolioShowcaseViewProps {
  onNavigate: (tab: string) => void;
  onRefreshData?: () => void;
}

interface HealthStats {
  status: string;
  lakeTableCount: number;
  mcpToolCount: number;
  incidentMemoryCount: number;
  auditChainValid: boolean;
}

interface RagEvalReport {
  hitRateAt3: number;
  mrr: number;
  piiGuardPassed: boolean;
  indexedDocs: number;
}

const DEMO_STEPS = [
  {
    id: 1,
    tab: "sources",
    title: "Live Multi-Source Ingestion",
    talkingPoint:
      "Ingests real free public HTTPS APIs (Products, Currency FX, Weather) plus Amazon-style orders & Banking streams with watermarks, auto-polling, and a Dead-Letter Queue."
  },
  {
    id: 2,
    tab: "lake",
    title: "Medallion Quality, Lineage & Time Travel",
    talkingPoint:
      "Inspects Bronze raw data, Silver FX-normalized & joined records, isolated Quarantine failures, column lineage, PII scanning, and rollback snapshots."
  },
  {
    id: 3,
    tab: "report",
    title: "Gold BI Charts & Databricks Sync",
    talkingPoint:
      "Delivers executive Recharts analytics (revenue, daily trend, banking fraud risk donut, channel volume, funnel) and generates real Unity Catalog SQL for Databricks Free Edition."
  },
  {
    id: 4,
    tab: "studio",
    title: "SQLite SQL Workbench & Live MCP Server",
    talkingPoint:
      "Runs safe read-only SQL across synced Medallion tables, exposes 8 standard JSON-RPC 2.0 MCP tools for Claude/Cursor, and tracks OpenTelemetry-style trace spans."
  },
  {
    id: 5,
    tab: "conversational_ai",
    title: "Hybrid RAG Copilot & Groundedness",
    talkingPoint:
      "Combines BM25 + semantic vectors + incident memory, masks PII before inference, checks numeric groundedness, and proposes dry-run-validated code patches."
  }
];

const SKILL_MATRIX = [
  {
    domain: "Data Engineering & Medallion Architecture",
    skills: "Bronze / Silver / Quarantine / Gold, cross-source FX & catalog joins, idempotent dedup, SCD Type 2, watermarks, DLQ",
    proofTab: "sources",
    cta: "Open Live Sources"
  },
  {
    domain: "Analytics, BI & Cloud Warehousing",
    skills: "Built-in SQLite analytical engine, read-only SQL guardrails, Recharts executive reporting, Databricks Free Edition Serverless SQL sync",
    proofTab: "report",
    cta: "Open Gold Report"
  },
  {
    domain: "AI Engineering, Hybrid RAG & Agents",
    skills: "BM25 + dense hash vector RRF search, tool-calling agent loop, closed-loop incident memory, groundedness scoring, automated Hit@3/MRR evals",
    proofTab: "conversational_ai",
    cta: "Open AI Copilot"
  },
  {
    domain: "MCP & Production Platform Engineering",
    skills: "Standard JSON-RPC 2.0 MCP server (8 tools, resources, prompts), OpenTelemetry-style trace spans, health endpoint, Node.js test suite, Docker, CI template",
    proofTab: "studio",
    cta: "Open SQL & MCP Studio"
  },
  {
    domain: "Security, Governance & Data Quality",
    skills: "AES-256-GCM vault, HMAC-SHA256 webhooks, immutable SHA-256 audit chain, PII masking (email/phone/SSN/card/token), SSRF HTTPS allowlist, data contracts",
    proofTab: "enterprise",
    cta: "Open Automation & Safety"
  }
];

export default function PortfolioShowcaseView({ onNavigate, onRefreshData }: PortfolioShowcaseViewProps) {
  const [health, setHealth] = useState<HealthStats | null>(null);
  const [evalReport, setEvalReport] = useState<RagEvalReport | null>(null);
  const [runningDemo, setRunningDemo] = useState(false);
  const [runningEval, setRunningEval] = useState(false);
  const [demoCompleted, setDemoCompleted] = useState(false);
  const [demoNote, setDemoNote] = useState<string | null>(null);

  useEffect(() => {
    fetch("/api/health")
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => d && setHealth(d))
      .catch(() => {});
  }, []);

  const handleRunGuidedDemo = async () => {
    setRunningDemo(true);
    setDemoNote(null);
    try {
      const res = await fetch("/api/pipelines/run-multisource", { method: "POST" });
      const data = await res.json();
      if (res.ok && data.success) {
        setDemoCompleted(true);
        setDemoNote(
          `Fresh live run done: ${data.summary.funnel.bronzeRows} raw rows → ${data.summary.funnel.silverRows} clean Silver → ${data.summary.funnel.quarantinedRows} quarantined → ${data.summary.funnel.goldTablesPublished} Gold marts synced to SQLite.`
        );
        const hRes = await fetch("/api/health");
        if (hRes.ok) setHealth(await hRes.json());
        onRefreshData?.();
      }
    } finally {
      setRunningDemo(false);
    }
  };

  const handleRunLiveRagEval = async () => {
    setRunningEval(true);
    try {
      const res = await fetch("/api/rag/eval", { method: "POST" });
      if (res.ok) setEvalReport(await res.json());
    } finally {
      setRunningEval(false);
    }
  };

  const handleDownloadBrief = () => {
    const lines = [
      "Gourish Shiragur — DataDoctor AI (Data & AI Engineering Case Study)",
      "Portfolio: https://gourishshiragur.github.io/portfolio/",
      "GitHub: https://github.com/Gourishshiragur/DataDoctorAI-V1",
      "",
      "PROBLEM",
      "Modern data platforms break silently from schema drift, duplicate events, multi-currency mismatches, PII leaks, and unverified AI answers.",
      "",
      "ARCHITECTURE IMPLEMENTED (100% Free Stack)",
      "1. Multi-Source Ingestion Layer: Live public HTTPS APIs (Product Catalog, Currency FX, Weather) + Amazon-style orders & Banking streams with watermarks, auto-polling, HMAC webhooks & DLQ.",
      "2. Medallion Lakehouse: Bronze -> Silver (FX normalization, catalog join, dedup, PII redaction, fraud scoring) -> Quarantine -> Gold KPI marts with time-travel snapshots & column lineage.",
      "3. Dual SQL Engines: Built-in SQLite (node:sqlite) read-only analytical Workbench + real Databricks Free Edition Serverless SQL sync script generator & live runner.",
      "4. Executive BI Reporting: Recharts dashboards (Revenue by Category, Daily Trend, Banking Fraud Risk Donut, Channel Volume, Medallion Funnel) with reconciliation assertions & CSV/PDF export.",
      "5. Production AI & MCP: Hybrid BM25 + dense vector RRF RAG, closed-loop incident memory, groundedness scoring, automated Hit@3/MRR evaluation harness, and standard JSON-RPC 2.0 MCP server (8 tools).",
      "6. Security & Reliability: AES-256-GCM secrets vault, immutable SHA-256 hash-chained audit log, SSRF-safe HTTPS fetcher, OpenTelemetry-style trace spans, Node.js automated tests, Dockerfile, and CI template.",
      "",
      "HONEST SCOPE (REAL VS SIMULATED FOR $0)",
      "- Real today: Public HTTPS API pulls, SQLite read-only SQL, Medallion transforms, PII masking, SHA-256 audit log, MCP JSON-RPC 2.0 server, Hybrid RAG + groundedness, Databricks SQL sync, 15 automated tests.",
      "- Simulated for $0 cost: Amazon SP-API & Banking/Plaid feeds (require paid business approval), local JSON/SQLite storage instead of distributed Spark/Kafka/S3.",
      "- Production scale path: Swap local storage -> S3/ADLS Delta Lake, simulated streams -> Kafka + Spark Structured Streaming, hash vectors -> pgvector/Vector Search.",
      "",
      "LIVE RUNTIME SNAPSHOT",
      `- Lake Tables Active: ${health?.lakeTableCount ?? "N/A"}`,
      `- MCP Tools Exposed: ${health?.mcpToolCount ?? 8}`,
      `- Audit Chain Integrity: ${health?.auditChainValid ? "VERIFIED" : "CHECK"}`,
      `- Learned Incident Fixes: ${health?.incidentMemoryCount ?? 2}`,
      evalReport ? `- RAG Eval Hit@3: ${evalReport.hitRateAt3}% (MRR ${evalReport.mrr})` : "- RAG Eval: Click 'Verify RAG Eval' inside the app to benchmark live."
    ];
    const blob = new Blob([lines.join("\n")], { type: "text/plain;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "Gourish-Shiragur-DataDoctorAI-Case-Study.txt";
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div id="portfolio-showcase-view" className="space-y-6">
      {/* Hero Banner */}
      <div className="bg-slate-900 border border-slate-800 rounded-2xl p-6 space-y-5">
        <div className="flex flex-col xl:flex-row justify-between items-start xl:items-center gap-5">
          <div className="space-y-2 max-w-3xl">
            <span className="text-[11px] font-mono uppercase tracking-wider text-cyan-400 flex items-center gap-1.5">
              <Award className="h-3.5 w-3.5" />
              Gourish Shiragur · Data &amp; AI Engineering Portfolio Project
            </span>
            <h2 className="text-2xl font-bold text-white tracking-tight">
              DataDoctor AI — End-to-End Production Case Study
            </h2>
            <p className="text-sm text-slate-300 leading-relaxed">
              An interactive, 100% free platform demonstrating real production data engineering patterns—multi-source ingestion, Medallion architecture, data quality, SQL/Databricks sync, Hybrid RAG, MCP, and security. Built to be transparently explainable in any interview, including what runs live today versus what is simulated to stay free.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            <button
              type="button"
              onClick={handleRunGuidedDemo}
              disabled={runningDemo}
              className="px-4 py-2.5 rounded-lg bg-cyan-500 hover:bg-cyan-400 disabled:opacity-50 text-slate-950 font-semibold text-xs flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
            >
              {runningDemo ? <RefreshCw className="h-3.5 w-3.5 animate-spin" /> : <Play className="h-3.5 w-3.5 fill-slate-950" />}
              {runningDemo ? "Running Live Demo..." : "Run 60-Sec Recruiter Demo"}
            </button>
            <button
              type="button"
              onClick={handleDownloadBrief}
              className="px-3.5 py-2.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-xs text-white flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
            >
              <Download className="h-3.5 w-3.5 text-emerald-400" />
              Case Study Brief
            </button>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-4 pt-3 border-t border-slate-800 text-xs">
          <a
            href="https://gourishshiragur.github.io/portfolio/"
            target="_blank"
            rel="noopener noreferrer"
            className="text-cyan-400 hover:text-cyan-300 flex items-center gap-1 font-medium"
          >
            Portfolio Website <ExternalLink className="h-3 w-3" />
          </a>
          <a
            href="https://github.com/Gourishshiragur/DataDoctorAI-V1"
            target="_blank"
            rel="noopener noreferrer"
            className="text-slate-300 hover:text-white flex items-center gap-1 font-medium"
          >
            GitHub Repository <ExternalLink className="h-3 w-3" />
          </a>
          <button
            type="button"
            onClick={handleRunLiveRagEval}
            disabled={runningEval}
            className="text-emerald-400 hover:text-emerald-300 flex items-center gap-1 font-medium cursor-pointer"
          >
            {runningEval ? <RefreshCw className="h-3 w-3 animate-spin" /> : <Sparkles className="h-3 w-3" />}
            Verify Live RAG Eval
          </button>
        </div>

        {demoNote && (
          <div className="p-3 rounded-lg bg-emerald-500/10 border border-emerald-500/25 text-xs text-emerald-200 flex items-center justify-between gap-3 flex-wrap">
            <span className="flex items-center gap-2">
              <CheckCircle2 className="h-4 w-4 text-emerald-400 shrink-0" />
              {demoNote}
            </span>
            <button
              type="button"
              onClick={() => onNavigate("report")}
              className="px-3 py-1 rounded bg-emerald-500 text-slate-950 font-semibold text-[11px] cursor-pointer"
            >
              View Gold Charts Now →
            </button>
          </div>
        )}
      </div>

      {/* Live Engineering Proof Metrics */}
      <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
        <div className="p-4 bg-slate-900 border border-slate-800 rounded-xl">
          <span className="text-[11px] text-slate-400 block">Lake Tables Live</span>
          <span className="text-lg font-bold font-mono text-white mt-0.5 block tabular-nums">{health?.lakeTableCount ?? "—"}</span>
        </div>
        <div className="p-4 bg-slate-900 border border-slate-800 rounded-xl">
          <span className="text-[11px] text-slate-400 block">MCP Tools Exposed</span>
          <span className="text-lg font-bold font-mono text-cyan-400 mt-0.5 block tabular-nums">{health?.mcpToolCount ?? 8}</span>
        </div>
        <div className="p-4 bg-slate-900 border border-slate-800 rounded-xl">
          <span className="text-[11px] text-slate-400 block">Audit Chain</span>
          <span className={`text-sm font-bold font-mono mt-1 block ${health?.auditChainValid ? "text-emerald-400" : "text-amber-400"}`}>
            {health?.auditChainValid ? "VERIFIED" : "PENDING"}
          </span>
        </div>
        <div className="p-4 bg-slate-900 border border-slate-800 rounded-xl">
          <span className="text-[11px] text-slate-400 block">Learned Fixes</span>
          <span className="text-lg font-bold font-mono text-emerald-400 mt-0.5 block tabular-nums">{health?.incidentMemoryCount ?? 2}</span>
        </div>
        <div className="p-4 bg-slate-900 border border-slate-800 rounded-xl">
          <span className="text-[11px] text-slate-400 block">RAG Benchmark</span>
          <span className="text-sm font-bold font-mono text-amber-400 mt-1 block tabular-nums">
            {evalReport ? `Hit@3 ${evalReport.hitRateAt3}%` : "Click Verify ↑"}
          </span>
        </div>
      </div>

      {/* End-to-End Architecture Flow Diagram */}
      <div className="bg-slate-900 border border-slate-800 rounded-xl p-5 space-y-4">
        <h3 className="text-sm font-semibold text-white flex items-center gap-2">
          <Layers className="h-4 w-4 text-cyan-400" />
          Production System Architecture (Every Layer Runs Live)
        </h3>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3 text-xs">
          <div className="p-3.5 bg-slate-950 border border-slate-800 rounded-xl space-y-1">
            <span className="text-[10px] font-mono text-amber-400 uppercase flex items-center gap-1"><Globe className="h-3 w-3" /> 1. Ingestion</span>
            <p className="font-semibold text-white">Multi-Source + DLQ</p>
            <p className="text-[11px] text-slate-400">REST APIs, Amazon &amp; Banking streams, CSV/JSON, HMAC webhooks, SSRF guard.</p>
          </div>
          <div className="p-3.5 bg-slate-950 border border-slate-800 rounded-xl space-y-1">
            <span className="text-[10px] font-mono text-cyan-400 uppercase flex items-center gap-1"><Database className="h-3 w-3" /> 2. Lakehouse</span>
            <p className="font-semibold text-white">Medallion Engine</p>
            <p className="text-[11px] text-slate-400">Bronze → Silver FX join, dedup, PII mask, Quarantine, SCD2, time-travel.</p>
          </div>
          <div className="p-3.5 bg-slate-950 border border-slate-800 rounded-xl space-y-1">
            <span className="text-[10px] font-mono text-emerald-400 uppercase flex items-center gap-1"><BarChart3 className="h-3 w-3" /> 3. SQL &amp; BI</span>
            <p className="font-semibold text-white">SQLite &amp; Databricks</p>
            <p className="text-[11px] text-slate-400">Read-only SQL Workbench, Unity Catalog sync, Recharts Gold report.</p>
          </div>
          <div className="p-3.5 bg-slate-950 border border-slate-800 rounded-xl space-y-1">
            <span className="text-[10px] font-mono text-indigo-400 uppercase flex items-center gap-1"><Brain className="h-3 w-3" /> 4. AI &amp; MCP</span>
            <p className="font-semibold text-white">RAG, Agents &amp; MCP</p>
            <p className="text-[11px] text-slate-400">Hybrid BM25+vector RAG, incident memory, groundedness, 8 MCP tools.</p>
          </div>
          <div className="p-3.5 bg-slate-950 border border-slate-800 rounded-xl space-y-1">
            <span className="text-[10px] font-mono text-rose-400 uppercase flex items-center gap-1"><ShieldCheck className="h-3 w-3" /> 5. Governance</span>
            <p className="font-semibold text-white">Security &amp; Ops</p>
            <p className="text-[11px] text-slate-400">AES-256-GCM vault, SHA-256 audit chain, traces, tests, Docker, CI.</p>
          </div>
        </div>
      </div>

      {/* 60-Second Guided Demo Walkthrough */}
      <div className="bg-slate-900 border border-slate-800 rounded-xl p-5 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-sm font-semibold text-white">60-Second Recruiter Walkthrough</h3>
          {demoCompleted && <span className="text-[11px] font-mono text-emerald-400">LIVE DATA READY</span>}
        </div>
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-5 gap-3">
          {DEMO_STEPS.map((st) => (
            <button
              key={st.id}
              type="button"
              onClick={() => onNavigate(st.tab)}
              className="text-left p-3.5 rounded-xl bg-slate-950 border border-slate-800 hover:border-cyan-500/50 transition-colors cursor-pointer flex flex-col justify-between gap-2.5"
            >
              <div className="space-y-1">
                <span className="text-[10px] font-mono text-cyan-400">STEP {st.id}</span>
                <p className="text-xs font-semibold text-white">{st.title}</p>
                <p className="text-[11px] text-slate-400 leading-relaxed">{st.talkingPoint}</p>
              </div>
              <span className="text-[11px] text-cyan-400 font-medium flex items-center gap-1">
                Open Step <ArrowRight className="h-3 w-3" />
              </span>
            </button>
          ))}
        </div>
      </div>

      {/* 5-Year Experience Skill Matrix */}
      <div className="bg-slate-900 border border-slate-800 rounded-xl p-5 space-y-3">
        <h3 className="text-sm font-semibold text-white flex items-center gap-2">
          <Terminal className="h-4 w-4 text-emerald-400" />
          Skills Demonstrated (Click Any Row to Verify Live)
        </h3>
        <div className="space-y-2.5">
          {SKILL_MATRIX.map((row) => (
            <div
              key={row.domain}
              className="p-3.5 rounded-lg bg-slate-950 border border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
            >
              <div className="space-y-0.5 min-w-0">
                <p className="text-xs font-semibold text-white">{row.domain}</p>
                <p className="text-[11px] text-slate-400">{row.skills}</p>
              </div>
              <button
                type="button"
                onClick={() => onNavigate(row.proofTab)}
                className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-[11px] text-cyan-300 font-medium whitespace-nowrap shrink-0 cursor-pointer self-start sm:self-center"
              >
                {row.cta} →
              </button>
            </div>
          ))}
        </div>
      </div>

      {/* Honest Scope: Real Today vs Simulated ($0) vs How It Scales */}
      <div className="bg-slate-900 border border-slate-800 rounded-xl p-5 space-y-3">
        <div>
          <h3 className="text-sm font-semibold text-white">Transparent Engineering Scope (Real vs Simulated vs Production Scale)</h3>
          <p className="text-[11px] text-slate-400 mt-0.5">
            Senior interviewers value honesty about trade-offs over buzzwords—here is exactly what runs live here versus how it maps to large enterprise cloud scale.
          </p>
        </div>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs">
          <div className="p-3.5 bg-slate-950 border border-emerald-500/25 rounded-xl space-y-1.5">
            <span className="text-[10px] font-mono uppercase text-emerald-400 font-semibold block">Real &amp; Live Today ($0)</span>
            <ul className="space-y-1 text-[11px] text-slate-300 list-disc pl-4">
              <li>Public HTTPS API ingestion (Catalog, FX rates, Weather)</li>
              <li>Medallion transforms, FX normalization, catalog joins &amp; dedup</li>
              <li>Built-in SQLite read-only SQL Workbench &amp; Recharts Gold BI</li>
              <li>Databricks Free SQL connectivity &amp; Unity Catalog SQL sync</li>
              <li>JSON-RPC 2.0 MCP server (8 tools), Hybrid RAG &amp; groundedness</li>
              <li>PII masking, AES-256-GCM vault, SHA-256 audit chain &amp; 15 tests</li>
            </ul>
          </div>
          <div className="p-3.5 bg-slate-950 border border-amber-500/25 rounded-xl space-y-1.5">
            <span className="text-[10px] font-mono uppercase text-amber-400 font-semibold block">Simulated for $0 Access</span>
            <ul className="space-y-1 text-[11px] text-slate-300 list-disc pl-4">
              <li>Amazon Orders stream (real SP-API needs business approval)</li>
              <li>Banking Transactions stream (real Plaid/bank APIs are gated)</li>
              <li>Single-node JSON + SQLite storage instead of distributed Spark</li>
              <li>Local hash embeddings instead of paid embedding APIs</li>
            </ul>
          </div>
          <div className="p-3.5 bg-slate-950 border border-cyan-500/25 rounded-xl space-y-1.5">
            <span className="text-[10px] font-mono uppercase text-cyan-400 font-semibold block">How to Scale to 100M+ Rows</span>
            <ul className="space-y-1 text-[11px] text-slate-300 list-disc pl-4">
              <li>Replace local JSON/SQLite → S3 / ADLS Delta Lake + Iceberg</li>
              <li>Replace simulators → Kafka / Event Hubs + Spark Streaming</li>
              <li>Replace SQL engine → Databricks Photon / Snowflake / BigQuery</li>
              <li>Replace local hash vectors → pgvector / Databricks Vector Search</li>
            </ul>
          </div>
        </div>
      </div>

      {/* Interview Cheat Sheet */}
      <div className="bg-slate-900 border border-slate-800 rounded-xl p-5 space-y-3">
        <div>
          <h3 className="text-sm font-semibold text-white">2-Minute Interview Cheat Sheet (Explain What You Built)</h3>
          <p className="text-[11px] text-slate-400 mt-0.5">
            Plain-English answers to the exact technical questions recruiters and hiring managers ask about this project.
          </p>
        </div>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
          <div className="p-3.5 bg-slate-950 border border-slate-800 rounded-xl space-y-1">
            <p className="font-semibold text-cyan-300">1. Why Quarantine instead of dropping bad rows?</p>
            <p className="text-[11px] text-slate-300 leading-relaxed">Silent drops hide revenue and break audits. Routing null IDs or negative amounts to Quarantine with exact reasons keeps Gold accurate while letting engineers inspect and replay bad data.</p>
          </div>
          <div className="p-3.5 bg-slate-950 border border-slate-800 rounded-xl space-y-1">
            <p className="font-semibold text-cyan-300">2. How do you stop duplicates when a pipeline reruns?</p>
            <p className="text-[11px] text-slate-300 leading-relaxed">Idempotency: Silver deduplicates by natural keys (order_id / txn_id) and tracks watermarks, so re-running the same batch never double-counts revenue.</p>
          </div>
          <div className="p-3.5 bg-slate-950 border border-slate-800 rounded-xl space-y-1">
            <p className="font-semibold text-cyan-300">3. How does your AI avoid making up revenue numbers?</p>
            <p className="text-[11px] text-slate-300 leading-relaxed">Before answering, the backend reads every Gold and Quarantine table, pre-computes verified sums via SQLite SQL, masks PII, and scores numeric groundedness against the real retrieved context.</p>
          </div>
          <div className="p-3.5 bg-slate-950 border border-slate-800 rounded-xl space-y-1">
            <p className="font-semibold text-cyan-300">4. What is MCP and why expose it here?</p>
            <p className="text-[11px] text-slate-300 leading-relaxed">Model Context Protocol (JSON-RPC 2.0) lets external AI tools like Claude Desktop or Cursor securely call our 8 read-only data tools (SQL, contracts, PII scan, incident memory) through one standard endpoint.</p>
          </div>
        </div>
      </div>
    </div>
  );
}
