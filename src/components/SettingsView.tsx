import React, { useState, useEffect } from "react";
import { Settings, ShieldCheck, Database, Key, HelpCircle, Save, Check, RefreshCw, Download, CheckCircle2, AlertTriangle } from "lucide-react";
import { CredentialSettings } from "../types";

interface SettingsViewProps {
  onSaveSettings: (settings: CredentialSettings) => void;
}

export default function SettingsView({ onSaveSettings }: SettingsViewProps) {
  const [mode, setMode] = useState<'Demo' | 'Enterprise'>("Demo");
  const [geminiApiKey, setGeminiApiKey] = useState("");
  const [openaiApiKey, setOpenaiApiKey] = useState("");
  const [databricksHost, setDatabricksHost] = useState("adb-71284591.azuredatabricks.net");
  const [databricksToken, setDatabricksToken] = useState("");
  const [databricksUser, setDatabricksUser] = useState("datadoctor");
  const [databricksClusterId, setDatabricksClusterId] = useState("");
  const [snowflakeAccount, setSnowflakeAccount] = useState("");
  const [postgresUrl, setPostgresUrl] = useState("postgresql://demouser:****@localhost:5432/datadoctor");
  const [ollamaEnabled, setOllamaEnabled] = useState(false);
  const [ollamaUrl, setOllamaUrl] = useState("http://localhost:11434");
  const [ollamaModel, setOllamaModel] = useState("llama3");
  const [maxRetries, setMaxRetries] = useState(3);
  const [saved, setSaved] = useState(false);
  const [testingDb, setTestingDb] = useState(false);
  const [dbTestResult, setDbTestResult] = useState<any>(null);
  const [sqliteStatus, setSqliteStatus] = useState<any>(null);

  const loadDbStatus = () => {
    fetch("/api/db/status")
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (data) setSqliteStatus(data);
      })
      .catch(() => {});
  };

  useEffect(() => {
    // Fetch current settings on load
    fetch("/api/settings")
      .then(res => res.json())
      .then((data: CredentialSettings) => {
        if (data) {
          setMode(data.mode || "Demo");
          setGeminiApiKey(data.geminiApiKey || "");
          setOpenaiApiKey(data.openaiApiKey || "");
          setDatabricksHost(data.databricksHost || "adb-71284591.azuredatabricks.net");
          setDatabricksToken(data.databricksToken || "");
          setDatabricksUser(data.databricksUser || "datadoctor");
          setDatabricksClusterId(data.databricksClusterId || "");
          setSnowflakeAccount(data.snowflakeAccount || "");
          setPostgresUrl(data.postgresUrl || "postgresql://demouser:****@localhost:5432/datadoctor");
          setOllamaEnabled(!!data.ollamaEnabled);
          setOllamaUrl(data.ollamaUrl || "http://localhost:11434");
          setOllamaModel(data.ollamaModel || "llama3");
        }
      })
      .catch(err => console.error("Error loading settings", err));
    loadDbStatus();
  }, []);

  const handleTestDatabricks = async () => {
    setTestingDb(true);
    setDbTestResult(null);
    try {
      const res = await fetch("/api/databricks/test", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          databricksHost,
          databricksToken,
          databricksClusterId
        })
      });
      const data = await res.json();
      setDbTestResult(data);
    } catch (err: any) {
      setDbTestResult({
        ok: false,
        editionHint: "Request Failed",
        auth: { ok: false, error: err?.message || "Network error" },
        clusters: { ok: false, count: 0, items: [] },
        warehouses: { ok: false, count: 0, items: [] },
        recommendation: "Check your connection and try again."
      });
    } finally {
      setTestingDb(false);
    }
  };

  const handleSave = async () => {
    const updated: CredentialSettings = {
      mode,
      geminiApiKey,
      openaiApiKey,
      databricksHost,
      databricksToken,
      databricksUser,
      databricksClusterId,
      snowflakeAccount,
      postgresUrl,
      ollamaEnabled,
      ollamaUrl,
      ollamaModel
    };

    try {
      const res = await fetch("/api/settings", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(updated)
      });
      const data = await res.json();
      if (data.success) {
        onSaveSettings(updated);
        setSaved(true);
        setTimeout(() => setSaved(false), 2500);
      }
    } catch (err) {
      console.error("Error saving settings", err);
    }
  };

  return (
    <div id="settings-view" className="space-y-6">
      {/* Header */}
      <div>
        <h2 className="text-xl font-bold text-white tracking-tight">Enterprise & BYOK Settings</h2>
        <p className="text-slate-400 text-xs mt-0.5">Toggle orchestration modes, input API credentials, configure retry policies, and setup external catalogs.</p>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Left Column: Mode Toggle and explanation */}
        <div className="space-y-6">
          <div className="bg-slate-900 border border-slate-800 rounded-xl p-5 space-y-4">
            <h3 className="text-sm font-semibold text-white">Execution Mode Selector</h3>
            
            <div className="p-1 bg-slate-950 border border-slate-800 rounded-lg flex gap-1">
              <button 
                type="button"
                onClick={() => setMode("Demo")}
                className={`flex-1 text-center py-2 text-xs font-semibold rounded-md transition-colors cursor-pointer ${
                  mode === "Demo" 
                    ? "bg-slate-800 text-cyan-400 border border-slate-700" 
                    : "text-slate-500 hover:text-slate-300"
                }`}
              >
                Free Mode (Default)
              </button>
              <button 
                type="button"
                onClick={() => setMode("Enterprise")}
                className={`flex-1 text-center py-2 text-xs font-semibold rounded-md transition-colors cursor-pointer ${
                  mode === "Enterprise" 
                    ? "bg-slate-800 text-amber-400 border border-slate-700" 
                    : "text-slate-500 hover:text-slate-300"
                }`}
              >
                Enterprise (Paid)
              </button>
            </div>

            <div className="p-3.5 bg-slate-950 rounded-lg border border-slate-800 text-xs text-slate-400 leading-relaxed space-y-2.5">
              {mode === "Demo" ? (
                <>
                  <div className="flex items-center gap-1.5 font-semibold text-cyan-400">
                    <Database className="h-4 w-4" />
                    <span>Free Mode Active (Full Working Flow)</span>
                  </div>
                  <p>You get the entire app working right out of the box without paying for cloud servers or API keys: load CSV/JSON or API data, clean it automatically, browse tables, ask the AI Copilot questions about your real data, schedule runs, and use safety logs.</p>
                  <p>Data stays saved inside your workspace so you never lose progress between runs. You can also plug in free Databricks Community Edition or local Ollama if you want.</p>
                </>
              ) : (
                <>
                  <div className="flex items-center gap-1.5 font-semibold text-amber-400">
                    <ShieldCheck className="h-4 w-4" />
                    <span>Enterprise Mode Active (Your Own Cloud)</span>
                  </div>
                  <p>Use this only when you want the exact same workflow to run on your own paid cloud accounts: Databricks clusters, Snowflake warehouses, PostgreSQL, or OpenAI / Gemini API keys.</p>
                  <p>Enter your credentials on the right and click Save Configurations.</p>
                </>
              )}
            </div>
          </div>

          {/* Built-in Open-Source SQLite Database Card */}
          <div className="bg-slate-900 border border-slate-800 rounded-xl p-5 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold text-white flex items-center gap-2">
                <Database className="h-4 w-4 text-emerald-400" />
                Built-In Database (SQLite)
              </h3>
              <button
                type="button"
                onClick={loadDbStatus}
                className="text-[10px] font-mono text-slate-400 hover:text-cyan-400 cursor-pointer"
              >
                Refresh
              </button>
            </div>
            <p className="text-xs text-slate-400 leading-relaxed">
              Open-source SQLite database built directly into Node.js—no paid database account needed. Stores user logins, workspaces, sessions, and activity history safely.
            </p>
            <div className="grid grid-cols-2 gap-2 text-xs font-mono tabular-nums">
              <div className="p-2.5 bg-slate-950 border border-slate-800 rounded-lg">
                <span className="text-[10px] text-slate-500 uppercase block">Users</span>
                <span className="text-base font-bold text-white">{sqliteStatus?.counts?.users ?? 0}</span>
              </div>
              <div className="p-2.5 bg-slate-950 border border-slate-800 rounded-lg">
                <span className="text-[10px] text-slate-500 uppercase block">Workspaces</span>
                <span className="text-base font-bold text-cyan-400">{sqliteStatus?.counts?.workspaces ?? 0}</span>
              </div>
              <div className="p-2.5 bg-slate-950 border border-slate-800 rounded-lg">
                <span className="text-[10px] text-slate-500 uppercase block">Active Logins</span>
                <span className="text-base font-bold text-emerald-400">{sqliteStatus?.counts?.activeSessions ?? 0}</span>
              </div>
              <div className="p-2.5 bg-slate-950 border border-slate-800 rounded-lg">
                <span className="text-[10px] text-slate-500 uppercase block">Events</span>
                <span className="text-base font-bold text-amber-400">{sqliteStatus?.counts?.activityEvents ?? 0}</span>
              </div>
            </div>
            <a
              href="/api/db/export"
              className="w-full py-2 px-3 bg-slate-950 hover:bg-slate-800 border border-slate-700 text-slate-200 text-xs font-medium rounded-lg flex items-center justify-center gap-1.5"
            >
              <Download className="h-3.5 w-3.5 text-cyan-400" />
              Download Database Backup (JSON)
            </a>
          </div>
        </div>

        {/* Center/Right Column: Key configurations */}
        <div className="lg:col-span-2 space-y-6">
          <div className="bg-slate-900 border border-slate-800 rounded-xl p-5 space-y-5">
            <h3 className="text-sm font-semibold text-white">Catalog & API Key Parameters</h3>
            
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {/* Gemini API Key */}
              <div>
                <label className="block text-[11px] font-mono text-slate-400 uppercase flex items-center gap-1">
                  <Key className="h-3.5 w-3.5 text-cyan-400" />
                  Gemini API Key
                </label>
                <input 
                  type="password"
                  value={geminiApiKey}
                  onChange={(e) => setGeminiApiKey(e.target.value)}
                  placeholder="Injected automatically or paste here..."
                  className="w-full mt-1.5 px-3 py-2 bg-slate-950 border border-slate-800 rounded-lg text-xs text-slate-200 focus:outline-none focus:border-cyan-500 font-mono"
                />
              </div>

              {/* OpenAI API Key */}
              <div>
                <label className="block text-[11px] font-mono text-slate-400 uppercase flex items-center gap-1">
                  <Key className="h-3.5 w-3.5 text-amber-400" />
                  OpenAI API Key
                </label>
                <input 
                  type="password"
                  value={openaiApiKey}
                  onChange={(e) => setOpenaiApiKey(e.target.value)}
                  placeholder="sk-proj-..."
                  className="w-full mt-1.5 px-3 py-2 bg-slate-950 border border-slate-800 rounded-lg text-xs text-slate-200 focus:outline-none focus:border-cyan-500 font-mono"
                />
              </div>

              {/* Databricks Workspace Host */}
              <div>
                <label className="block text-[11px] font-mono text-slate-400 uppercase">Databricks Workspace Host</label>
                <input 
                  type="text"
                  value={databricksHost}
                  onChange={(e) => setDatabricksHost(e.target.value)}
                  placeholder="adb-xxx.azuredatabricks.net"
                  className="w-full mt-1.5 px-3 py-2 bg-slate-950 border border-slate-800 rounded-lg text-xs text-slate-200 focus:outline-none focus:border-cyan-500"
                />
              </div>

              {/* Databricks Personal Token */}
              <div>
                <label className="block text-[11px] font-mono text-slate-400 uppercase">Databricks Personal Token (PAT)</label>
                <input 
                  type="password"
                  value={databricksToken}
                  onChange={(e) => setDatabricksToken(e.target.value)}
                  placeholder="dapi..."
                  className="w-full mt-1.5 px-3 py-2 bg-slate-950 border border-slate-800 rounded-lg text-xs text-slate-200 focus:outline-none focus:border-cyan-500 font-mono"
                />
              </div>

              {/* Databricks User / Path */}
              <div>
                <div className="flex justify-between items-center">
                  <label className="block text-[11px] font-mono text-slate-400 uppercase">Databricks User / Path</label>
                  <span className="text-[9px] text-amber-400 font-semibold bg-amber-500/10 px-1.5 rounded border border-amber-500/20">Community Safe</span>
                </div>
                <input 
                  type="text"
                  value={databricksUser}
                  onChange={(e) => setDatabricksUser(e.target.value)}
                  placeholder="datadoctor"
                  className="w-full mt-1.5 px-3 py-2 bg-slate-950 border border-slate-800 rounded-lg text-xs text-slate-200 focus:outline-none focus:border-cyan-500 font-mono"
                />
                <span className="text-[9px] text-slate-500 mt-1 block">Leaving as `datadoctor` automatically saves to `/Shared/datadoctor_runs/` to bypass Free Edition limitations.</span>
              </div>

              {/* Databricks Cluster ID */}
              <div>
                <label className="block text-[11px] font-mono text-slate-400 uppercase">Databricks Cluster ID</label>
                <input 
                  type="text"
                  value={databricksClusterId}
                  onChange={(e) => setDatabricksClusterId(e.target.value)}
                  placeholder="0123-456789-abcde123 (Optional)"
                  className="w-full mt-1.5 px-3 py-2 bg-slate-950 border border-slate-800 rounded-lg text-xs text-slate-200 focus:outline-none focus:border-cyan-500 font-mono"
                />
                <span className="text-[9px] text-slate-500 mt-1 block">Go to Compute, select your Free Cluster, and copy the ID from the URL.</span>
              </div>

              {/* Snowflake Account ID */}
              <div>
                <label className="block text-[11px] font-mono text-slate-400 uppercase">Snowflake Account ID</label>
                <input 
                  type="text"
                  value={snowflakeAccount}
                  onChange={(e) => setSnowflakeAccount(e.target.value)}
                  placeholder="xy12345.us-east-1"
                  className="w-full mt-1.5 px-3 py-2 bg-slate-950 border border-slate-800 rounded-lg text-xs text-slate-200 focus:outline-none focus:border-cyan-500 font-mono"
                />
              </div>

              {/* PostgreSQL connection URL */}
              <div>
                <label className="block text-[11px] font-mono text-slate-400 uppercase">PostgreSQL Connection URL</label>
                <input 
                  type="text"
                  value={postgresUrl}
                  onChange={(e) => setPostgresUrl(e.target.value)}
                  className="w-full mt-1.5 px-3 py-2 bg-slate-950 border border-slate-800 rounded-lg text-xs text-slate-200 focus:outline-none focus:border-cyan-500 font-mono"
                />
              </div>
            </div>

            {/* Live Databricks Free Edition / Cluster / SQL Warehouse Tester */}
            <div className="p-4 bg-slate-950 border border-slate-800 rounded-xl space-y-3">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <div>
                  <h4 className="text-xs font-semibold text-white">Test Databricks Cluster or Free SQL Warehouse</h4>
                  <p className="text-[11px] text-slate-400 mt-0.5">
                    Checks your token, classic clusters, and Databricks Free Edition Serverless SQL Warehouses (and runs a live test query if running).
                  </p>
                </div>
                <button
                  type="button"
                  onClick={handleTestDatabricks}
                  disabled={testingDb}
                  className="px-3.5 py-2 bg-cyan-500/15 hover:bg-cyan-500/25 border border-cyan-500/40 text-cyan-300 text-xs font-semibold rounded-lg flex items-center gap-1.5 whitespace-nowrap cursor-pointer disabled:opacity-50"
                >
                  <RefreshCw className={`h-3.5 w-3.5 ${testingDb ? "animate-spin" : ""}`} />
                  {testingDb ? "Testing..." : "Test Databricks Connection"}
                </button>
              </div>

              {dbTestResult && (
                <div className={`p-3 rounded-lg border text-xs space-y-2 ${
                  dbTestResult.ok
                    ? "bg-emerald-500/10 border-emerald-500/30"
                    : "bg-amber-500/10 border-amber-500/30"
                }`}>
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-white flex items-center gap-1.5">
                      {dbTestResult.ok ? (
                        <CheckCircle2 className="h-4 w-4 text-emerald-400 shrink-0" />
                      ) : (
                        <AlertTriangle className="h-4 w-4 text-amber-400 shrink-0" />
                      )}
                      {dbTestResult.editionHint || "Connection Check"}
                    </span>
                    <span className="text-[10px] font-mono text-slate-300">{dbTestResult.auth?.ok ? "TOKEN OK" : "AUTH FAILED"}</span>
                  </div>

                  {dbTestResult.auth?.user && (
                    <p className="text-[11px] text-slate-300">Signed in as: <strong className="text-white">{dbTestResult.auth.user}</strong></p>
                  )}
                  {dbTestResult.auth?.error && (
                    <p className="text-[11px] text-rose-300">{dbTestResult.auth.error}</p>
                  )}

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-[11px] font-mono">
                    <div className="p-2 bg-slate-900/80 border border-slate-800 rounded">
                      <span className="text-slate-400 block">Classic Clusters</span>
                      <span className="text-white font-semibold">{dbTestResult.clusters?.count ?? 0} found</span>
                      {dbTestResult.clusters?.note && (
                        <span className="text-[10px] text-slate-400 font-sans block mt-0.5">{dbTestResult.clusters.note}</span>
                      )}
                    </div>
                    <div className="p-2 bg-slate-900/80 border border-slate-800 rounded">
                      <span className="text-slate-400 block">Free SQL Warehouses</span>
                      <span className="text-white font-semibold">{dbTestResult.warehouses?.count ?? 0} found</span>
                      {dbTestResult.warehouses?.items?.[0] && (
                        <span className="text-[10px] text-emerald-300 block mt-0.5">
                          {dbTestResult.warehouses.items[0].name} ({dbTestResult.warehouses.items[0].state})
                        </span>
                      )}
                      {dbTestResult.warehouses?.note && (
                        <span className="text-[10px] text-slate-400 font-sans block mt-0.5">{dbTestResult.warehouses.note}</span>
                      )}
                    </div>
                  </div>

                  {dbTestResult.sqlProbe && (
                    <p className={`text-[11px] font-mono ${dbTestResult.sqlProbe.ok ? "text-emerald-300" : "text-rose-300"}`}>
                      SQL Query Probe: {dbTestResult.sqlProbe.ok ? dbTestResult.sqlProbe.result : dbTestResult.sqlProbe.error}
                    </p>
                  )}

                  <p className="text-[11px] text-slate-200">{dbTestResult.recommendation}</p>
                </div>
              )}
            </div>

            {/* Ollama Local AI Parameters */}
            <div className="pt-4 border-t border-slate-850 space-y-4">
              <div className="flex items-center justify-between">
                <div>
                  <h4 className="text-xs font-semibold text-white flex items-center gap-2">
                    <Database className="h-4 w-4 text-emerald-400" />
                    Ollama Local AI Integration
                  </h4>
                  <p className="text-[10px] text-slate-400 mt-0.5">Redirect LLM inference (RAG, code optimization, repair) to your locally-running Ollama service.</p>
                </div>
                <label className="relative inline-flex items-center cursor-pointer">
                  <input 
                    type="checkbox" 
                    checked={ollamaEnabled} 
                    onChange={(e) => setOllamaEnabled(e.target.checked)} 
                    className="sr-only peer" 
                  />
                  <div className="w-9 h-5 bg-slate-850 peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-slate-400 after:border-slate-300 after:border after:rounded-full after:h-4 after:w-4 after:transition-all peer-checked:bg-emerald-500 peer-checked:after:bg-white peer-checked:after:border-emerald-500"></div>
                </label>
              </div>

              {ollamaEnabled && (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4 animate-fade-in">
                  <div>
                    <label className="block text-[11px] font-mono text-slate-400 uppercase">Ollama Connection URL</label>
                    <input 
                      type="text"
                      value={ollamaUrl}
                      onChange={(e) => setOllamaUrl(e.target.value)}
                      placeholder="http://localhost:11434"
                      className="w-full mt-1.5 px-3 py-2 bg-slate-950 border border-slate-800 rounded-lg text-xs text-slate-200 focus:outline-none focus:border-emerald-500 font-mono"
                    />
                    <span className="text-[9px] text-slate-500 mt-1 block">Ensure Ollama is running and started with OLLAMA_ORIGINS="*" to permit sandbox connectivity.</span>
                  </div>

                  <div>
                    <label className="block text-[11px] font-mono text-slate-400 uppercase">Ollama LLM Model</label>
                    <input 
                      type="text"
                      value={ollamaModel}
                      onChange={(e) => setOllamaModel(e.target.value)}
                      placeholder="llama3"
                      className="w-full mt-1.5 px-3 py-2 bg-slate-950 border border-slate-800 rounded-lg text-xs text-slate-200 focus:outline-none focus:border-emerald-500 font-mono"
                    />
                    <span className="text-[9px] text-slate-500 mt-1 block">E.g., llama3, mistral, phi3, codellama, etc. Run "ollama pull &lt;model&gt;" locally to install.</span>
                  </div>
                </div>
              )}
            </div>

            {/* General parameters */}
            <div className="pt-4 border-t border-slate-850 grid grid-cols-1 md:grid-cols-2 gap-4">
              <div>
                <label className="block text-[11px] font-mono text-slate-400 uppercase">Max Checkpoint Retries</label>
                <select 
                  value={maxRetries}
                  onChange={(e) => setMaxRetries(Number(e.target.value))}
                  className="w-full mt-1.5 px-3 py-2 bg-slate-950 border border-slate-800 rounded-lg text-xs text-slate-300 focus:outline-none"
                >
                  <option value={2}>2 attempts</option>
                  <option value={3}>3 attempts (Recommended)</option>
                  <option value={4}>4 attempts</option>
                  <option value={5}>5 attempts</option>
                </select>
              </div>
            </div>

            {/* Submit button footer */}
            <div className="pt-4 border-t border-slate-850 flex justify-end gap-3 items-center">
              {saved && (
                <span className="text-xs text-emerald-400 font-semibold flex items-center gap-1 animate-fade-in">
                  <Check className="h-4 w-4" /> Settings updated successfully
                </span>
              )}
              <button 
                onClick={handleSave}
                className="px-5 py-2.5 bg-cyan-500 hover:bg-cyan-600 text-slate-950 font-bold text-xs rounded-lg flex items-center gap-1.5 transition-all shadow-lg"
              >
                <Save className="h-4 w-4" /> Save Configurations
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
