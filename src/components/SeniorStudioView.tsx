import React, { useEffect, useState } from "react";
import {
  Database,
  Play,
  RefreshCw,
  Terminal,
  Copy,
  Check,
  ShieldCheck,
  AlertTriangle,
  Activity,
  Brain,
  BookOpen,
  Cloud,
  Plus,
  CheckCircle2,
  Clock
} from "lucide-react";

interface SyncedSqlTable {
  sqlTableName: string;
  layer: string;
  id: string;
  rowCount: number;
  columns: Array<{ name: string; type: string }>;
}

interface SqlQueryResult {
  ok: boolean;
  sql: string;
  columns: string[];
  rows: Record<string, any>[];
  rowCount: number;
  truncated: boolean;
  executionMs: number;
  traceId?: string;
  error?: string;
}

interface DatabricksStep {
  step: string;
  statement: string;
  ok: boolean;
  columns?: string[];
  rows?: any[][];
  error?: string;
  durationMs: number;
}

interface DatabricksRunResponse {
  ok: boolean;
  warehouseId?: string;
  warehouseName?: string;
  steps: DatabricksStep[];
  error?: string;
}

interface McpToolDef {
  name: string;
  description: string;
  inputSchema: Record<string, any>;
}

interface McpResourceDef {
  uri: string;
  name: string;
  mimeType: string;
  description: string;
}

interface McpInfoResponse {
  serverInfo: { name: string; version: string };
  protocolVersion: string;
  endpoint: string;
  tools: McpToolDef[];
  resources: McpResourceDef[];
  prompts: Array<{ name: string; description: string }>;
  claudeConfig: Record<string, any>;
}

interface IncidentRecord {
  id: string;
  errorSignature: string;
  pipelineId: string;
  stepId: string;
  rootCause: string;
  appliedFix: string;
  outcome: string;
  reuseCount: number;
  createdAt: string;
}

interface TraceSpan {
  traceId: string;
  spanId: string;
  component: string;
  operation: string;
  status: "OK" | "WARN" | "ERROR";
  durationMs: number;
  attributes: Record<string, any>;
  timestamp: string;
}

interface HealthSummary {
  status: string;
  uptimeSeconds: number;
  engine: string;
  lakeTableCount: number;
  mcpToolCount: number;
  incidentMemoryCount: number;
  auditChainValid: boolean;
  timestamp: string;
}

const DEFAULT_TOOL_ARGS: Record<string, string> = {
  list_lake_tables: JSON.stringify({}, null, 2),
  query_lake_sql: JSON.stringify({ sql: "SELECT name FROM sqlite_master WHERE type='table' ORDER BY name" }, null, 2),
  get_pipeline_runs: JSON.stringify({ limit: 5 }, null, 2),
  search_rag_knowledge: JSON.stringify({ query: "quarantine null revenue", topK: 4 }, null, 2),
  get_data_contracts: JSON.stringify({}, null, 2),
  scan_table_pii: JSON.stringify({ layer: "bronze", tableId: "" }, null, 2),
  search_incident_memory: JSON.stringify({ errorQuery: "deviceId schema drift" }, null, 2),
  diagnose_latest_failure: JSON.stringify({}, null, 2)
};

export default function SeniorStudioView() {
  const [activeSubTab, setActiveSubTab] = useState<"sql" | "mcp" | "memory">("sql");

  // SQL Workbench state
  const [sqlTables, setSqlTables] = useState<SyncedSqlTable[]>([]);
  const [sqlSyncing, setSqlSyncing] = useState(false);
  const [sqlText, setSqlText] = useState("SELECT name FROM sqlite_master WHERE type='table' ORDER BY name");
  const [sqlRunning, setSqlRunning] = useState(false);
  const [sqlResult, setSqlResult] = useState<SqlQueryResult | null>(null);
  const [dbxRunning, setDbxRunning] = useState(false);
  const [dbxResult, setDbxResult] = useState<DatabricksRunResponse | null>(null);

  // MCP Inspector state
  const [mcpInfo, setMcpInfo] = useState<McpInfoResponse | null>(null);
  const [selectedTool, setSelectedTool] = useState("list_lake_tables");
  const [toolArgsJson, setToolArgsJson] = useState(DEFAULT_TOOL_ARGS.list_lake_tables);
  const [mcpInvoking, setMcpInvoking] = useState(false);
  const [mcpLastReq, setMcpLastReq] = useState<string>("");
  const [mcpLastRes, setMcpLastRes] = useState<string>("");
  const [selectedResource, setSelectedResource] = useState("datadoctor://contracts");
  const [resourceReading, setResourceReading] = useState(false);
  const [resourceOutput, setResourceOutput] = useState<string>("");
  const [copiedConfig, setCopiedConfig] = useState(false);

  // Memory, Traces & Health state
  const [incidents, setIncidents] = useState<IncidentRecord[]>([]);
  const [traces, setTraces] = useState<TraceSpan[]>([]);
  const [health, setHealth] = useState<HealthSummary | null>(null);
  const [incErrorSig, setIncErrorSig] = useState("");
  const [incPipelineId, setIncPipelineId] = useState("pipeline_medallion_batch");
  const [incRootCause, setIncRootCause] = useState("");
  const [incFix, setIncFix] = useState("");
  const [incSaving, setIncSaving] = useState(false);
  const [incFeedback, setIncFeedback] = useState<string | null>(null);

  const loadSqlTables = async (forceSync = false) => {
    setSqlSyncing(true);
    try {
      const res = await fetch(forceSync ? "/api/sql/sync" : "/api/sql/tables", {
        method: forceSync ? "POST" : "GET"
      });
      const data = await res.json();
      const list: SyncedSqlTable[] = Array.isArray(data.tables) ? data.tables : [];
      setSqlTables(list);
      if (list.length > 0 && sqlText.includes("sqlite_master")) {
        const gold = list.find((t) => t.layer === "gold") || list[0];
        setSqlText(`SELECT * FROM "${gold.sqlTableName}" LIMIT 25`);
      }
    } catch {
      // handled quietly
    } finally {
      setSqlSyncing(false);
    }
  };

  const loadMcpInfo = async () => {
    try {
      const res = await fetch("/api/mcp/info");
      if (res.ok) {
        const data: McpInfoResponse = await res.json();
        setMcpInfo(data);
        if (data.resources.length > 0 && !selectedResource) {
          setSelectedResource(data.resources[0].uri);
        }
      }
    } catch {
      // ignore
    }
  };

  const loadMemoryAndHealth = async () => {
    try {
      const [incRes, trRes, hRes] = await Promise.all([
        fetch("/api/incidents"),
        fetch("/api/traces"),
        fetch("/api/health")
      ]);
      if (incRes.ok) setIncidents(await incRes.json());
      if (trRes.ok) setTraces(await trRes.json());
      if (hRes.ok) setHealth(await hRes.json());
    } catch {
      // ignore
    }
  };

  useEffect(() => {
    loadSqlTables(false);
    loadMcpInfo();
    loadMemoryAndHealth();
  }, []);

  const handleRunSql = async (queryOverride?: string) => {
    const query = (queryOverride ?? sqlText).trim();
    if (!query || sqlRunning) return;
    if (queryOverride) setSqlText(queryOverride);
    setSqlRunning(true);
    try {
      const res = await fetch("/api/sql/query", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ sql: query })
      });
      const data: SqlQueryResult = await res.json();
      setSqlResult(data);
      loadMemoryAndHealth();
    } catch (err: any) {
      setSqlResult({
        ok: false,
        sql: query,
        columns: [],
        rows: [],
        rowCount: 0,
        truncated: false,
        executionMs: 0,
        error: err?.message || "Failed to execute SQL query."
      });
    } finally {
      setSqlRunning(false);
    }
  };

  const handleRunDatabricksSql = async () => {
    if (dbxRunning) return;
    setDbxRunning(true);
    setDbxResult(null);
    try {
      const res = await fetch("/api/databricks/run-sql", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({})
      });
      const data: DatabricksRunResponse = await res.json();
      setDbxResult(data);
      loadMemoryAndHealth();
    } catch (err: any) {
      setDbxResult({
        ok: false,
        steps: [],
        error: err?.message || "Could not reach Databricks runner."
      });
    } finally {
      setDbxRunning(false);
    }
  };

  const handleSelectTool = (toolName: string) => {
    setSelectedTool(toolName);
    if (toolName === "query_lake_sql" && sqlTables.length > 0) {
      const target = sqlTables.find((t) => t.layer === "gold") || sqlTables[0];
      setToolArgsJson(JSON.stringify({ sql: `SELECT * FROM "${target.sqlTableName}" LIMIT 10` }, null, 2));
      return;
    }
    if (toolName === "scan_table_pii" && sqlTables.length > 0) {
      const target = sqlTables.find((t) => t.layer === "bronze") || sqlTables[0];
      setToolArgsJson(JSON.stringify({ layer: target.layer, tableId: target.id }, null, 2));
      return;
    }
    setToolArgsJson(DEFAULT_TOOL_ARGS[toolName] || "{}");
  };

  const handleInvokeMcpTool = async () => {
    setMcpInvoking(true);
    let parsedArgs: Record<string, any> = {};
    try {
      parsedArgs = toolArgsJson.trim() ? JSON.parse(toolArgsJson) : {};
    } catch {
      setMcpLastRes(JSON.stringify({ error: "Arguments must be valid JSON." }, null, 2));
      setMcpInvoking(false);
      return;
    }

    const rpcBody = {
      jsonrpc: "2.0",
      id: Date.now(),
      method: "tools/call",
      params: { name: selectedTool, arguments: parsedArgs }
    };
    setMcpLastReq(JSON.stringify(rpcBody, null, 2));

    try {
      const res = await fetch("/mcp", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(rpcBody)
      });
      const data = await res.json();
      setMcpLastRes(JSON.stringify(data, null, 2));
      loadMemoryAndHealth();
    } catch (err: any) {
      setMcpLastRes(JSON.stringify({ error: err?.message || "MCP call failed." }, null, 2));
    } finally {
      setMcpInvoking(false);
    }
  };

  const handleReadResource = async () => {
    if (!selectedResource) return;
    setResourceReading(true);
    try {
      const res = await fetch("/mcp", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          jsonrpc: "2.0",
          id: Date.now(),
          method: "resources/read",
          params: { uri: selectedResource }
        })
      });
      const data = await res.json();
      const rawText = data?.result?.contents?.[0]?.text;
      setResourceOutput(rawText || JSON.stringify(data, null, 2));
      loadMemoryAndHealth();
    } catch (err: any) {
      setResourceOutput(err?.message || "Failed to read resource.");
    } finally {
      setResourceReading(false);
    }
  };

  const handleCopyConfig = () => {
    if (!mcpInfo?.claudeConfig) return;
    navigator.clipboard?.writeText(JSON.stringify(mcpInfo.claudeConfig, null, 2));
    setCopiedConfig(true);
    setTimeout(() => setCopiedConfig(false), 1800);
  };

  const handleAddIncident = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!incErrorSig.trim() || !incFix.trim()) return;
    setIncSaving(true);
    setIncFeedback(null);
    try {
      const res = await fetch("/api/incidents", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          errorSignature: incErrorSig.trim(),
          pipelineId: incPipelineId.trim() || "custom",
          rootCause: incRootCause.trim() || "Recorded manually",
          appliedFix: incFix.trim()
        })
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Could not save incident.");
      setIncErrorSig("");
      setIncRootCause("");
      setIncFix("");
      setIncFeedback("Saved to agent memory — future diagnostics can reuse this fix.");
      loadMemoryAndHealth();
    } catch (err: any) {
      setIncFeedback(err?.message || "Failed to save.");
    } finally {
      setIncSaving(false);
    }
  };

  const starterQueries = (() => {
    const list: Array<{ label: string; sql: string }> = [
      { label: "List all SQL tables", sql: "SELECT name FROM sqlite_master WHERE type='table' ORDER BY name" }
    ];
    const gold = sqlTables.find((t) => t.layer === "gold");
    const silver = sqlTables.find((t) => t.layer === "silver");
    const quarantine = sqlTables.find((t) => t.layer === "quarantine");
    if (gold) {
      list.push({ label: `Preview Gold (${gold.rowCount})`, sql: `SELECT * FROM "${gold.sqlTableName}" LIMIT 25` });
    }
    if (silver) {
      list.push({ label: `Silver row count`, sql: `SELECT COUNT(*) AS silver_rows FROM "${silver.sqlTableName}"` });
    }
    if (quarantine) {
      list.push({ label: `Inspect Quarantine`, sql: `SELECT * FROM "${quarantine.sqlTableName}" LIMIT 25` });
    }
    return list;
  })();

  const activeToolDef = mcpInfo?.tools.find((t) => t.name === selectedTool);

  return (
    <div id="senior-studio-view" className="space-y-6">
      {/* Header */}
      <div className="flex flex-col md:flex-row justify-between items-start md:items-center gap-4">
        <div>
          <h2 className="text-xl font-bold text-white tracking-tight">SQL &amp; MCP Studio</h2>
          <p className="text-slate-400 text-xs mt-0.5">
            Query your synced lake tables with real SQL, test MCP tools, and inspect agent memory &amp; traces — 100% free.
          </p>
        </div>

        <div className="flex bg-slate-900 border border-slate-800 p-1 rounded-xl shrink-0 overflow-x-auto max-w-full">
          <button
            type="button"
            onClick={() => setActiveSubTab("sql")}
            className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer flex items-center gap-1.5 ${
              activeSubTab === "sql" ? "bg-slate-800 text-cyan-400" : "text-slate-400 hover:text-white"
            }`}
          >
            <Database className="h-3.5 w-3.5" />
            SQL Workbench
          </button>
          <button
            type="button"
            onClick={() => setActiveSubTab("mcp")}
            className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer flex items-center gap-1.5 ${
              activeSubTab === "mcp" ? "bg-slate-800 text-cyan-400" : "text-slate-400 hover:text-white"
            }`}
          >
            <Terminal className="h-3.5 w-3.5" />
            MCP Server
          </button>
          <button
            type="button"
            onClick={() => {
              setActiveSubTab("memory");
              loadMemoryAndHealth();
            }}
            className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer flex items-center gap-1.5 ${
              activeSubTab === "memory" ? "bg-slate-800 text-cyan-400" : "text-slate-400 hover:text-white"
            }`}
          >
            <Brain className="h-3.5 w-3.5" />
            Memory &amp; Traces
          </button>
        </div>
      </div>

      {/* TAB 1: SQL WORKBENCH */}
      {activeSubTab === "sql" && (
        <div className="grid grid-cols-1 lg:grid-cols-4 gap-5">
          {/* Schema Sidebar */}
          <div className="bg-slate-900 border border-slate-800 rounded-xl p-4 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] font-mono uppercase text-slate-400 font-semibold">
                SQLite Tables ({sqlTables.length})
              </span>
              <button
                type="button"
                onClick={() => loadSqlTables(true)}
                disabled={sqlSyncing}
                className="text-[11px] text-cyan-400 hover:text-cyan-300 flex items-center gap-1 cursor-pointer"
                title="Sync JSON lake tables into SQLite"
              >
                <RefreshCw className={`h-3 w-3 ${sqlSyncing ? "animate-spin" : ""}`} />
                Sync
              </button>
            </div>

            {sqlTables.length === 0 ? (
              <p className="text-[11px] text-slate-500 leading-relaxed">
                No lake tables synced yet. Run a pipeline in Pipelines first, then click Sync.
              </p>
            ) : (
              <div className="space-y-2 max-h-[460px] overflow-y-auto pr-1">
                {sqlTables.map((t) => (
                  <button
                    key={t.sqlTableName}
                    type="button"
                    onClick={() => setSqlText(`SELECT * FROM "${t.sqlTableName}" LIMIT 25`)}
                    className="w-full text-left p-2.5 rounded-lg bg-slate-950 border border-slate-800 hover:border-cyan-500/50 transition-colors cursor-pointer space-y-1"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[11px] font-mono text-white truncate font-medium">
                        {t.sqlTableName}
                      </span>
                      <span className="text-[10px] font-mono text-emerald-400 shrink-0 tabular-nums">
                        {t.rowCount}
                      </span>
                    </div>
                    <p className="text-[10px] text-slate-500 truncate">
                      {t.layer.toUpperCase()} · {t.columns.map((c) => c.name).slice(0, 4).join(", ")}
                      {t.columns.length > 4 ? "…" : ""}
                    </p>
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* Query Editor + Results */}
          <div className="lg:col-span-3 space-y-4 min-w-0">
            <div className="bg-slate-900 border border-slate-800 rounded-xl p-4 space-y-3">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <span className="text-xs font-semibold text-white flex items-center gap-2">
                  <ShieldCheck className="h-4 w-4 text-emerald-400 shrink-0" />
                  Read-Only SQLite Analytical Engine
                </span>
                <span className="text-[11px] text-slate-400">
                  Single SELECT / WITH / EXPLAIN queries only · writes blocked
                </span>
              </div>

              <div className="flex gap-2 overflow-x-auto pb-1">
                {starterQueries.map((sq) => (
                  <button
                    key={sq.label}
                    type="button"
                    onClick={() => handleRunSql(sq.sql)}
                    className="px-2.5 py-1 rounded-lg bg-slate-950 border border-slate-800 hover:border-slate-600 text-[11px] text-slate-300 whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    {sq.label}
                  </button>
                ))}
              </div>

              <textarea
                value={sqlText}
                onChange={(e) => setSqlText(e.target.value)}
                rows={4}
                spellCheck={false}
                placeholder='SELECT * FROM "lake_gold_..." LIMIT 25'
                className="w-full bg-slate-950 border border-slate-800 rounded-lg p-3 text-xs font-mono text-cyan-200 focus:outline-none focus:border-cyan-500 resize-y"
              />

              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => handleRunSql()}
                    disabled={sqlRunning}
                    className="px-4 py-2 rounded-lg bg-cyan-500 hover:bg-cyan-400 disabled:opacity-50 text-slate-950 font-semibold text-xs flex items-center gap-1.5 cursor-pointer"
                  >
                    {sqlRunning ? <RefreshCw className="h-3.5 w-3.5 animate-spin" /> : <Play className="h-3.5 w-3.5 fill-slate-950" />}
                    Run SQL Query
                  </button>

                  <button
                    type="button"
                    onClick={handleRunDatabricksSql}
                    disabled={dbxRunning}
                    className="px-3.5 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 disabled:opacity-50 text-slate-100 font-medium text-xs flex items-center gap-1.5 cursor-pointer"
                    title="Runs a real 3-step Bronze → Silver → Gold SQL demo on your saved Databricks Free Edition Serverless SQL Warehouse"
                  >
                    {dbxRunning ? <RefreshCw className="h-3.5 w-3.5 animate-spin text-amber-400" /> : <Cloud className="h-3.5 w-3.5 text-amber-400" />}
                    Run on Databricks Free SQL
                  </button>
                </div>

                {sqlResult && (
                  <span className="text-[11px] font-mono text-slate-400 tabular-nums">
                    {sqlResult.ok
                      ? `${sqlResult.rowCount} row${sqlResult.rowCount === 1 ? "" : "s"}${sqlResult.truncated ? " (showing first 200)" : ""} · ${sqlResult.executionMs}ms`
                      : `Blocked / Error · ${sqlResult.executionMs}ms`}
                  </span>
                )}
              </div>
            </div>

            {/* SQL Results Table */}
            {sqlResult && (
              <div className="bg-slate-900 border border-slate-800 rounded-xl overflow-hidden">
                {!sqlResult.ok ? (
                  <div className="p-4 text-xs text-rose-300 flex items-start gap-2 bg-rose-500/5">
                    <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" />
                    <div>
                      <p className="font-semibold">Query could not run</p>
                      <p className="text-rose-200/80 mt-0.5">{sqlResult.error}</p>
                    </div>
                  </div>
                ) : sqlResult.rows.length === 0 ? (
                  <div className="p-6 text-center text-xs text-slate-400">
                    Query ran cleanly in {sqlResult.executionMs}ms and returned 0 rows.
                  </div>
                ) : (
                  <div className="overflow-x-auto max-h-[380px]">
                    <table className="w-full text-left border-collapse text-xs">
                      <thead className="bg-slate-950 sticky top-0 border-b border-slate-800">
                        <tr>
                          {sqlResult.columns.map((col) => (
                            <th key={col} className="px-3 py-2 font-mono text-[11px] text-slate-400 whitespace-nowrap">
                              {col}
                            </th>
                          ))}
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-800/70">
                        {sqlResult.rows.map((row, idx) => (
                          <tr key={idx} className="hover:bg-slate-800/40">
                            {sqlResult.columns.map((col) => (
                              <td key={col} className="px-3 py-2 font-mono text-[11px] text-slate-200 whitespace-nowrap max-w-[260px] truncate">
                                {row[col] === null || row[col] === undefined ? (
                                  <span className="text-slate-500 italic">null</span>
                                ) : (
                                  String(row[col])
                                )}
                              </td>
                            ))}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            )}

            {/* Databricks Free SQL Pipeline Output */}
            {dbxResult && (
              <div className="bg-slate-900 border border-slate-800 rounded-xl p-4 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-white flex items-center gap-2">
                    <Cloud className="h-4 w-4 text-amber-400" />
                    Databricks Serverless SQL Pipeline {dbxResult.warehouseName ? `· ${dbxResult.warehouseName}` : ""}
                  </span>
                  <span className={`text-[11px] font-mono font-semibold ${dbxResult.ok ? "text-emerald-400" : "text-amber-400"}`}>
                    {dbxResult.ok ? "SUCCEEDED" : "NEEDS SETUP"}
                  </span>
                </div>
                {dbxResult.error && (
                  <p className="text-xs text-amber-300 bg-amber-500/10 border border-amber-500/20 rounded-lg p-3">
                    {dbxResult.error}
                  </p>
                )}
                {dbxResult.steps.map((st, idx) => (
                  <div key={idx} className="p-3 bg-slate-950 border border-slate-800 rounded-lg space-y-2">
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <span className="font-semibold text-slate-100">{st.step}</span>
                      <span className={`text-[11px] font-mono ${st.ok ? "text-emerald-400" : "text-rose-400"}`}>
                        {st.ok ? `OK · ${st.durationMs}ms` : `ERR · ${st.durationMs}ms`}
                      </span>
                    </div>
                    {st.error && <p className="text-[11px] text-rose-300">{st.error}</p>}
                    {st.ok && st.columns && st.rows && (
                      <div className="overflow-x-auto">
                        <table className="w-full text-left text-[11px] font-mono">
                          <thead>
                            <tr className="border-b border-slate-800 text-slate-400">
                              {st.columns.map((c) => (
                                <th key={c} className="pr-4 py-1">{c}</th>
                              ))}
                            </tr>
                          </thead>
                          <tbody>
                            {st.rows.map((r, ri) => (
                              <tr key={ri} className="text-slate-200">
                                {r.map((val, ci) => (
                                  <td key={ci} className="pr-4 py-1">{String(val ?? "")}</td>
                                ))}
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB 2: MCP SERVER & INSPECTOR */}
      {activeSubTab === "mcp" && (
        <div className="space-y-5">
          {/* Endpoint + Claude/Cursor config */}
          <div className="bg-slate-900 border border-slate-800 rounded-xl p-5 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h3 className="text-sm font-semibold text-white">Live Model Context Protocol (MCP) Server</h3>
                <p className="text-xs text-slate-400 mt-0.5">
                  Endpoint: <span className="font-mono text-cyan-400">{mcpInfo?.endpoint || "/mcp"}</span> · Protocol {mcpInfo?.protocolVersion || "2025-03-26"} · {mcpInfo?.tools.length || 0} tools
                </p>
              </div>
              <button
                type="button"
                onClick={handleCopyConfig}
                className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-xs text-white flex items-center gap-1.5 cursor-pointer self-start sm:self-auto"
              >
                {copiedConfig ? <Check className="h-3.5 w-3.5 text-emerald-400" /> : <Copy className="h-3.5 w-3.5 text-cyan-400" />}
                {copiedConfig ? "Copied Config" : "Copy Claude / Cursor Config"}
              </button>
            </div>
            <pre className="p-3 bg-slate-950 border border-slate-800 rounded-lg text-[11px] font-mono text-emerald-300 overflow-x-auto">
              {JSON.stringify(mcpInfo?.claudeConfig || { mcpServers: { "datadoctor-ai": { type: "http", url: "/mcp" } } }, null, 2)}
            </pre>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
            {/* Tool Tester */}
            <div className="bg-slate-900 border border-slate-800 rounded-xl p-5 space-y-3">
              <h3 className="text-sm font-semibold text-white flex items-center gap-2">
                <Terminal className="h-4 w-4 text-cyan-400" />
                MCP Tool Inspector (JSON-RPC 2.0)
              </h3>
              <label className="block text-[11px] font-mono text-slate-400">Select MCP Tool</label>
              <select
                value={selectedTool}
                onChange={(e) => handleSelectTool(e.target.value)}
                className="w-full bg-slate-950 border border-slate-800 rounded-lg px-3 py-2 text-xs text-white font-mono focus:outline-none focus:border-cyan-500"
              >
                {(mcpInfo?.tools || []).map((t) => (
                  <option key={t.name} value={t.name}>{t.name}</option>
                ))}
              </select>
              {activeToolDef && (
                <p className="text-[11px] text-slate-400 leading-relaxed">{activeToolDef.description}</p>
              )}

              <label className="block text-[11px] font-mono text-slate-400">Arguments (JSON)</label>
              <textarea
                value={toolArgsJson}
                onChange={(e) => setToolArgsJson(e.target.value)}
                rows={4}
                spellCheck={false}
                className="w-full bg-slate-950 border border-slate-800 rounded-lg p-3 text-xs font-mono text-cyan-200 focus:outline-none focus:border-cyan-500"
              />

              <button
                type="button"
                onClick={handleInvokeMcpTool}
                disabled={mcpInvoking}
                className="px-4 py-2 rounded-lg bg-cyan-500 hover:bg-cyan-400 disabled:opacity-50 text-slate-950 font-semibold text-xs flex items-center gap-1.5 cursor-pointer"
              >
                {mcpInvoking ? <RefreshCw className="h-3.5 w-3.5 animate-spin" /> : <Play className="h-3.5 w-3.5 fill-slate-950" />}
                Invoke Tool via POST /mcp
              </button>

              {mcpLastReq && (
                <div className="space-y-1.5">
                  <span className="text-[10px] font-mono text-slate-500 uppercase">Request Payload</span>
                  <pre className="p-2.5 bg-slate-950 border border-slate-800 rounded-lg text-[10px] font-mono text-slate-300 overflow-x-auto max-h-36">
                    {mcpLastReq}
                  </pre>
                </div>
              )}
              {mcpLastRes && (
                <div className="space-y-1.5">
                  <span className="text-[10px] font-mono text-slate-500 uppercase">JSON-RPC Response</span>
                  <pre className="p-2.5 bg-slate-950 border border-slate-800 rounded-lg text-[10px] font-mono text-emerald-300 overflow-x-auto max-h-64">
                    {mcpLastRes}
                  </pre>
                </div>
              )}
            </div>

            {/* Resources Browser */}
            <div className="bg-slate-900 border border-slate-800 rounded-xl p-5 space-y-3">
              <h3 className="text-sm font-semibold text-white flex items-center gap-2">
                <BookOpen className="h-4 w-4 text-emerald-400" />
                MCP Resources Browser
              </h3>
              <label className="block text-[11px] font-mono text-slate-400">Available URIs</label>
              <select
                value={selectedResource}
                onChange={(e) => setSelectedResource(e.target.value)}
                className="w-full bg-slate-950 border border-slate-800 rounded-lg px-3 py-2 text-xs text-white font-mono focus:outline-none focus:border-cyan-500"
              >
                {(mcpInfo?.resources || []).map((r) => (
                  <option key={r.uri} value={r.uri}>{r.uri} — {r.name}</option>
                ))}
              </select>
              <button
                type="button"
                onClick={handleReadResource}
                disabled={resourceReading}
                className="px-4 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-xs text-white font-medium flex items-center gap-1.5 cursor-pointer"
              >
                {resourceReading ? <RefreshCw className="h-3.5 w-3.5 animate-spin text-emerald-400" /> : <BookOpen className="h-3.5 w-3.5 text-emerald-400" />}
                Read Resource
              </button>

              {resourceOutput && (
                <pre className="p-3 bg-slate-950 border border-slate-800 rounded-lg text-[10px] font-mono text-slate-200 overflow-x-auto max-h-[380px]">
                  {resourceOutput}
                </pre>
              )}
            </div>
          </div>
        </div>
      )}

      {/* TAB 3: INCIDENT MEMORY, TRACES & HEALTH */}
      {activeSubTab === "memory" && (
        <div className="space-y-5">
          {/* Health Strip */}
          {health && (
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
              <div className="p-4 bg-slate-900 border border-slate-800 rounded-xl">
                <span className="text-[11px] text-slate-400 block">Runtime Status</span>
                <span className={`text-sm font-bold font-mono mt-1 block ${health.status === "healthy" ? "text-emerald-400" : "text-amber-400"}`}>
                  {health.status.toUpperCase()}
                </span>
              </div>
              <div className="p-4 bg-slate-900 border border-slate-800 rounded-xl">
                <span className="text-[11px] text-slate-400 block">Lake Tables</span>
                <span className="text-sm font-bold font-mono text-white mt-1 block tabular-nums">{health.lakeTableCount}</span>
              </div>
              <div className="p-4 bg-slate-900 border border-slate-800 rounded-xl">
                <span className="text-[11px] text-slate-400 block">MCP Tools Exposed</span>
                <span className="text-sm font-bold font-mono text-cyan-400 mt-1 block tabular-nums">{health.mcpToolCount}</span>
              </div>
              <div className="p-4 bg-slate-900 border border-slate-800 rounded-xl">
                <span className="text-[11px] text-slate-400 block">Learned Fixes</span>
                <span className="text-sm font-bold font-mono text-emerald-400 mt-1 block tabular-nums">{health.incidentMemoryCount}</span>
              </div>
            </div>
          )}

          <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
            {/* Teach a Fix Form */}
            <form onSubmit={handleAddIncident} className="bg-slate-900 border border-slate-800 rounded-xl p-5 space-y-3">
              <h3 className="text-sm font-semibold text-white flex items-center gap-2">
                <Plus className="h-4 w-4 text-cyan-400" />
                Teach Agent a Resolved Fix
              </h3>
              <p className="text-[11px] text-slate-400">
                Approved pipeline patches are saved automatically. You can also record known fixes here so AI diagnostics reuse them.
              </p>
              <input
                type="text"
                value={incErrorSig}
                onChange={(e) => setIncErrorSig(e.target.value)}
                placeholder="Error message or symptom..."
                required
                className="w-full bg-slate-950 border border-slate-800 rounded-lg px-3 py-2 text-xs text-white focus:outline-none focus:border-cyan-500"
              />
              <input
                type="text"
                value={incPipelineId}
                onChange={(e) => setIncPipelineId(e.target.value)}
                placeholder="Pipeline ID"
                className="w-full bg-slate-950 border border-slate-800 rounded-lg px-3 py-2 text-xs text-white font-mono focus:outline-none focus:border-cyan-500"
              />
              <input
                type="text"
                value={incRootCause}
                onChange={(e) => setIncRootCause(e.target.value)}
                placeholder="Root cause (optional)"
                className="w-full bg-slate-950 border border-slate-800 rounded-lg px-3 py-2 text-xs text-white focus:outline-none focus:border-cyan-500"
              />
              <textarea
                value={incFix}
                onChange={(e) => setIncFix(e.target.value)}
                placeholder="Applied fix or SQL/PySpark solution..."
                rows={3}
                required
                className="w-full bg-slate-950 border border-slate-800 rounded-lg px-3 py-2 text-xs text-white focus:outline-none focus:border-cyan-500"
              />
              <button
                type="submit"
                disabled={incSaving}
                className="w-full py-2 rounded-lg bg-cyan-500 hover:bg-cyan-400 disabled:opacity-50 text-slate-950 font-semibold text-xs cursor-pointer"
              >
                {incSaving ? "Saving..." : "Save to Incident Memory"}
              </button>
              {incFeedback && (
                <p className="text-[11px] text-emerald-300 flex items-center gap-1.5">
                  <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
                  {incFeedback}
                </p>
              )}
            </form>

            {/* Saved Incident Memory List */}
            <div className="lg:col-span-2 bg-slate-900 border border-slate-800 rounded-xl p-5 space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-semibold text-white flex items-center gap-2">
                  <Brain className="h-4 w-4 text-emerald-400" />
                  Closed-Loop Incident Memory ({incidents.length})
                </h3>
                <button
                  type="button"
                  onClick={loadMemoryAndHealth}
                  className="text-[11px] text-slate-400 hover:text-cyan-400 flex items-center gap-1 cursor-pointer"
                >
                  <RefreshCw className="h-3 w-3" />
                  Refresh
                </button>
              </div>
              <div className="space-y-2.5 max-h-[360px] overflow-y-auto pr-1">
                {incidents.map((inc) => (
                  <div key={inc.id} className="p-3.5 rounded-lg bg-slate-950 border border-slate-800 space-y-1.5">
                    <div className="flex items-start justify-between gap-2">
                      <span className="text-xs font-semibold text-white">{inc.errorSignature}</span>
                      <span className="text-[10px] font-mono text-emerald-400 shrink-0">{inc.outcome}</span>
                    </div>
                    <p className="text-[11px] text-slate-400">
                      <span className="text-slate-300 font-medium">Root cause:</span> {inc.rootCause}
                    </p>
                    <p className="text-[11px] text-cyan-200/90 font-mono bg-slate-900 p-2 rounded border border-slate-800/80">
                      {inc.appliedFix}
                    </p>
                    <div className="text-[10px] font-mono text-slate-500 flex items-center gap-3">
                      <span>{inc.pipelineId}</span>
                      <span>·</span>
                      <span>{new Date(inc.createdAt).toLocaleString()}</span>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>

          {/* OpenTelemetry-Style Execution Trace Spans */}
          <div className="bg-slate-900 border border-slate-800 rounded-xl p-5 space-y-3">
            <h3 className="text-sm font-semibold text-white flex items-center gap-2">
              <Activity className="h-4 w-4 text-cyan-400" />
              Recent Execution Trace Spans ({traces.length})
            </h3>
            {traces.length === 0 ? (
              <p className="text-xs text-slate-400">Run a SQL query, MCP tool call, or AI Copilot question to record trace spans.</p>
            ) : (
              <div className="overflow-x-auto max-h-[300px]">
                <table className="w-full text-left border-collapse text-xs">
                  <thead className="border-b border-slate-800 text-[11px] font-mono text-slate-400">
                    <tr>
                      <th className="py-2 pr-3">Trace ID</th>
                      <th className="py-2 pr-3">Component</th>
                      <th className="py-2 pr-3">Operation</th>
                      <th className="py-2 pr-3">Status</th>
                      <th className="py-2 pr-3">Duration</th>
                      <th className="py-2">Time</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800/70 font-mono text-[11px]">
                    {traces.map((sp) => (
                      <tr key={sp.spanId} className="hover:bg-slate-800/40">
                        <td className="py-2 pr-3 text-slate-400 whitespace-nowrap">{sp.traceId}</td>
                        <td className="py-2 pr-3 text-cyan-400 uppercase whitespace-nowrap">{sp.component}</td>
                        <td className="py-2 pr-3 text-slate-200 whitespace-nowrap">{sp.operation}</td>
                        <td className={`py-2 pr-3 font-semibold whitespace-nowrap ${
                          sp.status === "OK" ? "text-emerald-400" : sp.status === "WARN" ? "text-amber-400" : "text-rose-400"
                        }`}>
                          {sp.status}
                        </td>
                        <td className="py-2 pr-3 text-slate-300 tabular-nums whitespace-nowrap flex items-center gap-1">
                          <Clock className="h-3 w-3 text-slate-500" />
                          {sp.durationMs}ms
                        </td>
                        <td className="py-2 text-slate-500 whitespace-nowrap">{new Date(sp.timestamp).toLocaleTimeString()}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
