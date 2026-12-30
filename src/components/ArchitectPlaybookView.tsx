import React, { useState } from "react";
import {
  Cpu,
  Zap,
  DollarSign,
  Code2,
  Brain,
  Copy,
  Check,
  ShieldCheck,
  ArrowRight,
  CheckCircle2,
  AlertTriangle,
  RefreshCw,
  Layers
} from "lucide-react";

interface ArchitectPlaybookViewProps {
  onNavigate: (tab: string) => void;
}

interface PySparkExample {
  id: string;
  title: string;
  plainSummary: string;
  impact: string;
  beforeCode: string;
  afterCode: string;
  whyItWorks: string[];
}

interface ValidationResult {
  valid: boolean;
  safetyScore: number;
  checks: Array<{ name: string; status: "PASS" | "WARN" | "FAIL"; detail: string }>;
}

const PYSPARK_EXAMPLES: PySparkExample[] = [
  {
    id: "incremental_merge",
    title: "1. Full Reload → Incremental Watermark MERGE",
    plainSummary:
      "Instead of re-reading and overwriting every order from day one every hour, only read brand-new or updated rows since the last checkpoint and upsert them safely.",
    impact: "Cuts daily compute & I/O by ~70–90% on growing tables",
    beforeCode: `# ❌ Slow & Expensive: reloads entire history every run
df = spark.read.table("bronze.orders")
df_clean = df.dropDuplicates(["order_id"])
df_clean.write.mode("overwrite").saveAsTable("silver.orders")`,
    afterCode: `# ✅ Fast & Idempotent: reads only new rows + Delta MERGE
from delta.tables import DeltaTable
from pyspark.sql import functions as F

new_df = (
    spark.read.table("bronze.orders")
    .filter(F.col("event_time") > last_watermark)
    .dropDuplicates(["order_id"])
    .na.drop(subset=["order_id"])
)
target = DeltaTable.forName(spark, "silver.orders")
(
    target.alias("t")
    .merge(new_df.alias("s"), "t.order_id = s.order_id")
    .whenMatchedUpdateAll()
    .whenNotMatchedInsertAll()
    .execute()
)`,
    whyItWorks: [
      "Re-running the same batch never double-counts revenue (idempotent).",
      "Skips old partitions already processed yesterday.",
      "Matches the watermark logic running live in this app's Live Sources."
    ]
  },
  {
    id: "broadcast_aqe",
    title: "2. Slow Shuffle Join → Broadcast Join + AQE",
    plainSummary:
      "When joining a huge orders table with a tiny 20-row product catalog or FX currency table, copying the tiny table to every worker avoids moving millions of order rows across the network.",
    impact: "Eliminates network shuffle & prevents Out-of-Memory crashes",
    beforeCode: `# ❌ Triggers huge shuffle across all executors
enriched = orders_df.join(fx_rates_df, "currency", "left")
enriched = enriched.join(products_df, "product_id", "left")`,
    afterCode: `# ✅ Broadcast tiny lookup tables + enable Adaptive Query Execution
from pyspark.sql import functions as F

spark.conf.set("spark.sql.adaptive.enabled", "true")
spark.conf.set("spark.sql.adaptive.skewJoin.enabled", "true")

enriched = (
    orders_df
    .join(F.broadcast(fx_rates_df), "currency", "left")
    .join(F.broadcast(products_df), "product_id", "left")
    .withColumn("amount_usd", F.round(F.col("amount") * F.col("usd_multiplier"), 2))
)`,
    whyItWorks: [
      "Tiny tables (< 100 MB) are sent once to each worker in memory.",
      "AQE automatically splits skewed partitions at runtime.",
      "Directly mirrors the FX + Product Catalog join running in this app."
    ]
  },
  {
    id: "quarantine_split",
    title: "3. Silent Data Loss → Quarantine Bad Rows",
    plainSummary:
      "Never silently throw away null or negative orders. Split clean rows to Silver and park bad rows in Quarantine with the exact reason so finance and engineers can audit and fix them.",
    impact: "Protects audit accuracy & eliminates silent revenue gaps",
    beforeCode: `# ❌ Silently drops invalid rows — nobody knows revenue went missing
silver_df = bronze_df.filter("order_id IS NOT NULL AND amount > 0")
silver_df.write.mode("append").saveAsTable("silver.orders")`,
    afterCode: `# ✅ Split cleanly: Silver gets valid rows, Quarantine keeps bad rows + reason
from pyspark.sql import functions as F

valid_cond = F.col("order_id").isNotNull() & (F.col("amount") > 0)
silver_df = bronze_df.filter(valid_cond)

quarantine_df = (
    bronze_df.filter(~valid_cond)
    .withColumn(
        "_quarantine_reason",
        F.when(F.col("order_id").isNull(), F.lit("NULL_ORDER_ID"))
         .otherwise(F.lit("INVALID_AMOUNT"))
    )
)
silver_df.write.mode("append").saveAsTable("silver.orders")
quarantine_df.write.mode("append").saveAsTable("quarantine.orders")`,
    whyItWorks: [
      "Row accounting adds up: Bronze = Silver + Quarantine + Duplicates.",
      "Engineers can replay fixed Quarantine rows without re-running everything.",
      "Same exact split runs live inside this app's Data Tables → Quarantine."
    ]
  },
  {
    id: "schema_drift",
    title: "4. Broken Job on Rename → Defensive Schema Drift Guard",
    plainSummary:
      "If an upstream API suddenly sends deviceId (camelCase) instead of device_id (snake_case), defensive coalescing keeps the pipeline alive instead of waking someone up at 3 AM.",
    impact: "Prevents overnight pipeline outages from upstream payload changes",
    beforeCode: `# ❌ Crashes with AnalysisException if upstream renames column
clean_df = bronze_df.select("id", "device_id", "amount")`,
    afterCode: `# ✅ Defensive COALESCE normalizes camelCase & snake_case safely
from pyspark.sql import functions as F

has_camel = "deviceId" in bronze_df.columns
clean_df = bronze_df.withColumn(
    "device_id",
    F.coalesce(F.col("device_id"), F.col("deviceId")) if has_camel else F.col("device_id")
).drop("deviceId")`,
    whyItWorks: [
      "Handles mixed old and new payloads in the same batch gracefully.",
      "Pairs with data contracts to alert teams about schema changes early.",
      "Matches the exact repair pattern stored in Incident Memory."
    ]
  }
];

const AI_LAYERS = [
  {
    step: "1",
    name: "User Question",
    tag: "Plain English",
    analogy: "Like asking a senior analyst: 'Summarize Gold revenue and flag risky banking payments.'",
    howBuilt: "React AI Copilot UI sends question to POST /api/chat or /api/agent/run."
  },
  {
    step: "2",
    name: "PII Safety Shield",
    tag: "Security Guard",
    analogy: "Covers up emails, phone numbers, SSNs, credit cards, and API keys with black tape before AI reads them.",
    howBuilt: "Regex redactor masks sensitive values in both user input and retrieved table rows."
  },
  {
    step: "3",
    name: "Hybrid RAG Search",
    tag: "RAG (Open-Book Exam)",
    analogy: "Instead of guessing from memory, the AI first flips to the exact right pages of your saved tables, logs, and runbooks.",
    howBuilt: "BM25 keyword match + 128-dim semantic hash vectors fused via Reciprocal Rank Fusion (RRF)."
  },
  {
    step: "4",
    name: "Agentic Tool Loop",
    tag: "Agent (Doer, Not Just Talker)",
    analogy: "The assistant doesn't just write text—it actively runs checks: reads tables, runs SQLite SQL, scans failed runs, and checks past fixes.",
    howBuilt: "6 backend tools + standard JSON-RPC 2.0 MCP server (8 tools) reusable by Claude/Cursor."
  },
  {
    step: "5",
    name: "Closed-Loop Memory",
    tag: "Learns Over Time",
    analogy: "Like keeping a team troubleshooting notebook so you never waste hours solving the same bug twice.",
    howBuilt: "Approved patches save to incident memory and match future errors by token overlap."
  },
  {
    step: "6",
    name: "Groundedness & Human Gate",
    tag: "Trust & Control",
    analogy: "An editor double-checks every number against the real data—and a human must click Approve before any code patch runs.",
    howBuilt: "Checks answer numbers against retrieved sources (0–100% score) + dry-run code validator."
  }
];

export default function ArchitectPlaybookView({ onNavigate }: ArchitectPlaybookViewProps) {
  const [subTab, setSubTab] = useState<"perf" | "cost" | "pyspark" | "ai">("perf");
  const [selectedExampleId, setSelectedExampleId] = useState(PYSPARK_EXAMPLES[0].id);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [validating, setValidating] = useState(false);
  const [validationMap, setValidationMap] = useState<Record<string, ValidationResult>>({});

  // Interactive FinOps estimator inputs (illustrative cloud comparison)
  const [dailyGb, setDailyGb] = useState(120);
  const [idleHoursSaved, setIdleHoursSaved] = useState(10);
  const [llmQueriesPerDay, setLlmQueriesPerDay] = useState(1500);

  // Simple transparent illustrative calculations
  const baselineMonthly = Math.round(dailyGb * 18 + 650 + llmQueriesPerDay * 0.14);
  const optimizedCompute = Math.round(dailyGb * 5.4); // incremental watermark + broadcast + partition pruning (~70% reduction)
  const optimizedWarehouse = Math.round(Math.max(120, 650 - idleHoursSaved * 42)); // serverless auto-stop
  const optimizedAi = Math.round(llmQueriesPerDay * 0.025); // local RAG + compact context + caching (~82% reduction)
  const optimizedMonthly = optimizedCompute + optimizedWarehouse + optimizedAi;
  const monthlySaved = Math.max(0, baselineMonthly - optimizedMonthly);
  const savedPct = Math.round((monthlySaved / Math.max(1, baselineMonthly)) * 100);

  const activeExample = PYSPARK_EXAMPLES.find((e) => e.id === selectedExampleId) || PYSPARK_EXAMPLES[0];
  const activeValidation = validationMap[activeExample.id];

  const handleCopy = (id: string, code: string) => {
    navigator.clipboard?.writeText(code);
    setCopiedId(id);
    setTimeout(() => setCopiedId(null), 1800);
  };

  const handleDryRunValidate = async (ex: PySparkExample) => {
    setValidating(true);
    try {
      const res = await fetch("/api/repair/validate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ code: ex.afterCode })
      });
      if (res.ok) {
        const data: ValidationResult = await res.json();
        setValidationMap((prev) => ({ ...prev, [ex.id]: data }));
      }
    } finally {
      setValidating(false);
    }
  };

  return (
    <div id="architect-playbook-view" className="space-y-6">
      {/* Header */}
      <div className="bg-slate-900 border border-slate-800 rounded-2xl p-6 space-y-4">
        <div className="flex flex-col xl:flex-row justify-between items-start xl:items-center gap-4">
          <div className="space-y-1.5 max-w-3xl">
            <span className="text-[11px] font-mono uppercase tracking-wider text-cyan-400 flex items-center gap-1.5">
              <Layers className="h-3.5 w-3.5" />
              Plain-English Architect Playbook
            </span>
            <h2 className="text-xl font-bold text-white tracking-tight">
              Performance, Cost Cutting, PySpark &amp; How AI/RAG/Agents Work
            </h2>
            <p className="text-xs text-slate-300 leading-relaxed">
              Written so anyone—from a non-technical recruiter to a principal data engineer—can immediately understand <strong>how</strong> this platform is optimized, <strong>where</strong> cloud money is saved, <strong>what</strong> PySpark changes make jobs fast, and <strong>how</strong> GenAI, RAG, Agents, and MCP work together safely.
            </p>
          </div>
          <div className="flex bg-slate-950 border border-slate-800 p-1 rounded-xl shrink-0 overflow-x-auto max-w-full">
            <button
              type="button"
              onClick={() => setSubTab("perf")}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap cursor-pointer ${
                subTab === "perf" ? "bg-slate-800 text-cyan-400" : "text-slate-400 hover:text-white"
              }`}
            >
              <Zap className="h-3.5 w-3.5" /> Speed &amp; Tuning
            </button>
            <button
              type="button"
              onClick={() => setSubTab("cost")}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap cursor-pointer ${
                subTab === "cost" ? "bg-slate-800 text-emerald-400" : "text-slate-400 hover:text-white"
              }`}
            >
              <DollarSign className="h-3.5 w-3.5" /> Cost Cutting
            </button>
            <button
              type="button"
              onClick={() => setSubTab("pyspark")}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap cursor-pointer ${
                subTab === "pyspark" ? "bg-slate-800 text-amber-400" : "text-slate-400 hover:text-white"
              }`}
            >
              <Code2 className="h-3.5 w-3.5" /> PySpark Lab
            </button>
            <button
              type="button"
              onClick={() => setSubTab("ai")}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap cursor-pointer ${
                subTab === "ai" ? "bg-slate-800 text-indigo-400" : "text-slate-400 hover:text-white"
              }`}
            >
              <Brain className="h-3.5 w-3.5" /> GenAI, RAG &amp; Agent
            </button>
          </div>
        </div>
      </div>

      {/* TAB 1: PERFORMANCE OPTIMIZATION */}
      {subTab === "perf" && (
        <div className="space-y-4">
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {[
              {
                title: "1. Incremental Watermarks",
                layman: "Read only today's new mail instead of re-reading every letter from the past 5 years.",
                technical: "Tracks event_time watermark per source so Bronze→Silver only processes delta rows.",
                impact: "Saves 70–90% scan time"
              },
              {
                title: "2. Broadcast Small Joins",
                layman: "Hand every worker a pocket cheat-sheet (20 products or 7 FX rates) instead of shouting across the room for every order.",
                technical: "F.broadcast() sends lookup tables <100MB to executors once, avoiding expensive shuffle.",
                impact: "Zero shuffle bottleneck"
              },
              {
                title: "3. Predicate Pushdown & Column Pruning",
                layman: "Ask the warehouse only for 'date = today' and the 4 columns you need—not the entire filing cabinet.",
                technical: "Filters pushed to Parquet/Delta storage headers skip irrelevant row groups.",
                impact: "5–10x faster queries"
              },
              {
                title: "4. Small-File Compaction & Z-Order",
                layman: "Combine 10,000 tiny sticky notes into a few organized binders sorted by date and category.",
                technical: "Delta OPTIMIZE + ZORDER BY (event_date, category) cuts file-open overhead.",
                impact: "Huge BI speedup"
              },
              {
                title: "5. Adaptive Query Execution (AQE)",
                layman: "If one lane of traffic gets jammed, automatically split the cars into extra lanes mid-trip.",
                technical: "spark.sql.adaptive.enabled fixes skewed joins and tunes shuffle partitions at runtime.",
                impact: "Prevents OOM crashes"
              },
              {
                title: "6. Read-Only SQLite Analytical Layer",
                layman: "Pre-sync summary tables into a fast local index so dashboards and AI answer in milliseconds.",
                technical: "WAL-mode SQLite with typed columns serves SQL Workbench & MCP tools safely.",
                impact: "Sub-50ms local reads"
              }
            ].map((item) => (
              <div key={item.title} className="bg-slate-900 border border-slate-800 rounded-xl p-5 space-y-2.5 flex flex-col justify-between">
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="text-sm font-semibold text-white">{item.title}</h3>
                  </div>
                  <p className="text-xs text-slate-300 leading-relaxed">{item.layman}</p>
                  <p className="text-[11px] font-mono text-slate-400 pt-1">{item.technical}</p>
                </div>
                <span className="text-[11px] font-mono text-cyan-400 font-semibold pt-2 border-t border-slate-800">
                  {item.impact}
                </span>
              </div>
            ))}
          </div>

          <div className="bg-slate-900 border border-slate-800 rounded-xl p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <p className="text-xs text-slate-300">
              Want to see the exact PySpark code changes behind these speedups and run our live safety validator on them?
            </p>
            <button
              type="button"
              onClick={() => setSubTab("pyspark")}
              className="px-4 py-2 rounded-lg bg-cyan-500 hover:bg-cyan-400 text-slate-950 font-semibold text-xs flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0"
            >
              Open PySpark Before/After Lab <ArrowRight className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      )}

      {/* TAB 2: COST CUTTING / FINOPS */}
      {subTab === "cost" && (
        <div className="space-y-5">
          <div className="bg-slate-900 border border-slate-800 rounded-xl p-5 space-y-5">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-semibold text-white">Interactive Cloud Cost-Cutting Estimator (FinOps)</h3>
                <p className="text-[11px] text-slate-400 mt-0.5">
                  Illustrative monthly cloud model showing how these architecture choices lower compute, warehouse, and AI bills.
                </p>
              </div>
              <span className="text-xs font-mono font-semibold text-emerald-400">
                Est. Savings: ${monthlySaved.toLocaleString()}/mo ({savedPct}%)
              </span>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
              <div className="space-y-2">
                <label className="flex justify-between text-xs text-slate-300">
                  <span>Daily Raw Data Volume</span>
                  <span className="font-mono text-cyan-400">{dailyGb} GB/day</span>
                </label>
                <input
                  type="range"
                  min={20}
                  max={500}
                  step={10}
                  value={dailyGb}
                  onChange={(e) => setDailyGb(Number(e.target.value))}
                  className="w-full accent-cyan-400 cursor-pointer"
                />
              </div>

              <div className="space-y-2">
                <label className="flex justify-between text-xs text-slate-300">
                  <span>Idle Warehouse Hours Cut</span>
                  <span className="font-mono text-emerald-400">{idleHoursSaved} hrs/day</span>
                </label>
                <input
                  type="range"
                  min={2}
                  max={18}
                  step={1}
                  value={idleHoursSaved}
                  onChange={(e) => setIdleHoursSaved(Number(e.target.value))}
                  className="w-full accent-emerald-400 cursor-pointer"
                />
              </div>

              <div className="space-y-2">
                <label className="flex justify-between text-xs text-slate-300">
                  <span>AI Copilot Questions</span>
                  <span className="font-mono text-amber-400">{llmQueriesPerDay.toLocaleString()}/day</span>
                </label>
                <input
                  type="range"
                  min={200}
                  max={5000}
                  step={100}
                  value={llmQueriesPerDay}
                  onChange={(e) => setLlmQueriesPerDay(Number(e.target.value))}
                  className="w-full accent-amber-400 cursor-pointer"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-2">
              <div className="p-4 bg-slate-950 border border-slate-800 rounded-xl">
                <span className="text-[11px] text-slate-400 block">Naive Unoptimized Setup</span>
                <span className="text-xl font-bold font-mono text-rose-400 mt-1 block tabular-nums">
                  ${baselineMonthly.toLocaleString()}/mo
                </span>
                <span className="text-[10px] text-slate-500">Full reloads + always-on cluster + raw LLM</span>
              </div>
              <div className="p-4 bg-slate-950 border border-emerald-500/30 rounded-xl">
                <span className="text-[11px] text-slate-400 block">With This Architecture</span>
                <span className="text-xl font-bold font-mono text-emerald-400 mt-1 block tabular-nums">
                  ${optimizedMonthly.toLocaleString()}/mo
                </span>
                <span className="text-[10px] text-slate-500">Incremental + auto-stop + Hybrid RAG</span>
              </div>
              <div className="p-4 bg-slate-950 border border-cyan-500/30 rounded-xl">
                <span className="text-[11px] text-slate-400 block">Annualized Savings</span>
                <span className="text-xl font-bold font-mono text-cyan-400 mt-1 block tabular-nums">
                  ${(monthlySaved * 12).toLocaleString()}/yr
                </span>
                <span className="text-[10px] text-slate-500">Illustrative FinOps projection</span>
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
            {[
              {
                title: "1. Zero-Dollar Core Stack (Real in This App)",
                body: "Uses built-in Node.js SQLite, local JSON Medallion storage, free public APIs, local BM25 + hash-vector RAG, and Databricks Free Edition Serverless SQL instead of paying for managed warehouses, Pinecone, or NAT gateways."
              },
              {
                title: "2. Pre-Aggregate Gold Once, Serve Many",
                body: "Compute expensive joins and currency conversions once in Silver/Gold. Every dashboard chart, SQL query, and AI question reads small pre-aggregated Gold tables instead of scanning raw Bronze data repeatedly."
              },
              {
                title: "3. Compact AI Context & Token Budgets",
                body: "Instead of dumping 100,000 raw rows into a paid LLM prompt, this app runs SQLite aggregation first and passes compact verified totals + top RAG chunks—cutting token cost and raising groundedness accuracy."
              },
              {
                title: "4. Serverless Auto-Stop & Right-Sizing",
                body: "Databricks Serverless SQL Warehouses spin down automatically when idle—no paying for forgotten clusters overnight—and this app gracefully falls back to a copy-ready SQL script when compute is stopped."
              }
            ].map((c) => (
              <div key={c.title} className="p-4 bg-slate-900 border border-slate-800 rounded-xl space-y-1.5">
                <h4 className="font-semibold text-white">{c.title}</h4>
                <p className="text-[11px] text-slate-300 leading-relaxed">{c.body}</p>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* TAB 3: PYSPARK BEFORE / AFTER LAB */}
      {subTab === "pyspark" && (
        <div className="space-y-4">
          <div className="flex gap-2 overflow-x-auto pb-1">
            {PYSPARK_EXAMPLES.map((ex) => (
              <button
                key={ex.id}
                type="button"
                onClick={() => setSelectedExampleId(ex.id)}
                className={`px-3 py-2 rounded-lg text-xs font-medium whitespace-nowrap shrink-0 cursor-pointer border transition-colors ${
                  selectedExampleId === ex.id
                    ? "bg-slate-800 border-amber-500/50 text-white"
                    : "bg-slate-900 border-slate-800 text-slate-400 hover:text-white"
                }`}
              >
                {ex.title}
              </button>
            ))}
          </div>

          <div className="bg-slate-900 border border-slate-800 rounded-xl p-5 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="space-y-1">
                <h3 className="text-sm font-semibold text-white">{activeExample.title}</h3>
                <p className="text-xs text-slate-300 max-w-3xl">{activeExample.plainSummary}</p>
              </div>
              <span className="text-[11px] font-mono text-emerald-400 shrink-0">{activeExample.impact}</span>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              <div className="space-y-1.5 min-w-0">
                <span className="text-[10px] font-mono uppercase text-rose-400 font-semibold">Before (Slow / Risky)</span>
                <pre className="p-3.5 bg-slate-950 border border-rose-500/25 rounded-lg text-[11px] font-mono text-rose-200 overflow-x-auto leading-relaxed">
                  {activeExample.beforeCode}
                </pre>
              </div>

              <div className="space-y-1.5 min-w-0">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[10px] font-mono uppercase text-emerald-400 font-semibold">After (Production Optimized)</span>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => handleDryRunValidate(activeExample)}
                      disabled={validating}
                      className="text-[10px] font-mono text-cyan-400 hover:text-cyan-300 flex items-center gap-1 cursor-pointer"
                    >
                      {validating ? <RefreshCw className="h-3 w-3 animate-spin" /> : <ShieldCheck className="h-3 w-3" />}
                      Run Safety Check
                    </button>
                    <button
                      type="button"
                      onClick={() => handleCopy(activeExample.id, activeExample.afterCode)}
                      className="text-[10px] font-mono text-slate-300 hover:text-white flex items-center gap-1 cursor-pointer"
                    >
                      {copiedId === activeExample.id ? <Check className="h-3 w-3 text-emerald-400" /> : <Copy className="h-3 w-3" />}
                      {copiedId === activeExample.id ? "Copied" : "Copy"}
                    </button>
                  </div>
                </div>
                <pre className="p-3.5 bg-slate-950 border border-emerald-500/25 rounded-lg text-[11px] font-mono text-emerald-200 overflow-x-auto leading-relaxed">
                  {activeExample.afterCode}
                </pre>
              </div>
            </div>

            {activeValidation && (
              <div className={`p-3 rounded-lg border text-xs space-y-1 ${activeValidation.valid ? "bg-emerald-500/10 border-emerald-500/25 text-emerald-200" : "bg-rose-500/10 border-rose-500/25 text-rose-200"}`}>
                <p className="font-semibold flex items-center gap-1.5">
                  {activeValidation.valid ? <CheckCircle2 className="h-4 w-4" /> : <AlertTriangle className="h-4 w-4" />}
                  Live Backend Dry-Run Validation: {activeValidation.valid ? "SAFE" : "REVIEW"} · Score {activeValidation.safetyScore}%
                </p>
                {activeValidation.checks.map((c, idx) => (
                  <p key={idx} className="text-[11px] font-mono text-slate-200">
                    [{c.status}] {c.name}: {c.detail}
                  </p>
                ))}
              </div>
            )}

            <div className="pt-2 border-t border-slate-800 space-y-1">
              <span className="text-[10px] font-mono uppercase text-slate-400">Why this matters in plain English</span>
              <ul className="space-y-1 text-xs text-slate-300 list-disc pl-4">
                {activeExample.whyItWorks.map((pt, i) => (
                  <li key={i}>{pt}</li>
                ))}
              </ul>
            </div>
          </div>
        </div>
      )}

      {/* TAB 4: GENAI, RAG, AGENTIC AI & MCP EXPLAINED FOR ANYONE */}
      {subTab === "ai" && (
        <div className="space-y-5">
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4 text-xs">
            <div className="p-4 bg-slate-900 border border-slate-800 rounded-xl space-y-1.5">
              <span className="text-[10px] font-mono uppercase text-cyan-400 font-semibold">GenAI (The Writer)</span>
              <p className="text-sm font-semibold text-white">Explains in plain English</p>
              <p className="text-[11px] text-slate-300 leading-relaxed">
                Turns complex SQL results, error logs, and banking risk numbers into crisp summaries, tables, and suggested code fixes.
              </p>
            </div>
            <div className="p-4 bg-slate-900 border border-slate-800 rounded-xl space-y-1.5">
              <span className="text-[10px] font-mono uppercase text-emerald-400 font-semibold">RAG (The Fact-Checker)</span>
              <p className="text-sm font-semibold text-white">Open-book exam, no guessing</p>
              <p className="text-[11px] text-slate-300 leading-relaxed">
                Before the AI answers, it searches your real Gold/Silver/Quarantine tables, runbooks, and uploaded docs so answers use real facts.
              </p>
            </div>
            <div className="p-4 bg-slate-900 border border-slate-800 rounded-xl space-y-1.5">
              <span className="text-[10px] font-mono uppercase text-amber-400 font-semibold">Agentic AI + MCP (The Doer)</span>
              <p className="text-sm font-semibold text-white">Takes safe, checked actions</p>
              <p className="text-[11px] text-slate-300 leading-relaxed">
                Calls 6 internal tools (SQL, logs, incident memory, patch dry-run) and exposes 8 standard MCP tools so external apps like Claude/Cursor can use them too.
              </p>
            </div>
          </div>

          <div className="bg-slate-900 border border-slate-800 rounded-xl p-5 space-y-3">
            <h3 className="text-sm font-semibold text-white flex items-center gap-2">
              <Cpu className="h-4 w-4 text-indigo-400" />
              Exact Step-by-Step Flow When You Ask a Question
            </h3>
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
              {AI_LAYERS.map((layer) => (
                <div key={layer.step} className="p-4 bg-slate-950 border border-slate-800 rounded-xl space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[10px] font-mono text-indigo-400 font-semibold">STEP {layer.step} · {layer.tag}</span>
                  </div>
                  <p className="text-xs font-semibold text-white">{layer.name}</p>
                  <p className="text-[11px] text-slate-300 leading-relaxed">{layer.analogy}</p>
                  <p className="text-[10px] font-mono text-slate-500 pt-1">{layer.howBuilt}</p>
                </div>
              ))}
            </div>
          </div>

          <div className="flex flex-wrap gap-3">
            <button
              type="button"
              onClick={() => onNavigate("conversational_ai")}
              className="px-4 py-2 rounded-lg bg-cyan-500 hover:bg-cyan-400 text-slate-950 font-semibold text-xs flex items-center gap-1.5 cursor-pointer"
            >
              Try AI Copilot Live (RAG + Groundedness) <ArrowRight className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={() => onNavigate("studio")}
              className="px-4 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-white text-xs font-medium flex items-center gap-1.5 cursor-pointer"
            >
              Inspect Live MCP Tools &amp; Trace Spans <ArrowRight className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
