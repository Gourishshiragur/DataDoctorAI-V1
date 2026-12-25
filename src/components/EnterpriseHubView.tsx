import React, { useState, useEffect } from "react";
import {
  ShieldCheck,
  Key,
  Lock,
  Clock,
  Activity,
  BookOpen,
  Play,
  Trash2,
  CheckCircle2,
  AlertTriangle,
  RefreshCw,
  FileText,
  Sparkles,
  Copy,
  Check,
  Zap,
  Database
} from "lucide-react";
import { Pipeline } from "../types";

interface EnterpriseHubViewProps {
  pipelines: Pipeline[];
  onNavigateToLake?: () => void;
}

type HubTab = "streaming" | "rag" | "security";

export default function EnterpriseHubView({ pipelines, onNavigateToLake }: EnterpriseHubViewProps) {
  const [activeTab, setActiveTab] = useState<HubTab>("streaming");
  const [note, setNote] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Streaming + SCD2 + Scheduler state
  const [streamStatus, setStreamStatus] = useState<any>(null);
  const [ticking, setTicking] = useState(false);
  const [schedules, setSchedules] = useState<any[]>([]);
  const [newSchedPipeline, setNewSchedPipeline] = useState("");
  const [newSchedInterval, setNewSchedInterval] = useState(15);
  const [contracts, setContracts] = useState<any[]>([]);

  // RAG Docs, Eval & Usage state
  const [customDocs, setCustomDocs] = useState<any[]>([]);
  const [docTitle, setDocTitle] = useState("");
  const [docCategory, setDocCategory] = useState("runbook");
  const [docContent, setDocContent] = useState("");
  const [savingDoc, setSavingDoc] = useState(false);
  const [evalReport, setEvalReport] = useState<any>(null);
  const [runningEval, setRunningEval] = useState(false);
  const [usageHistory, setUsageHistory] = useState<any[]>([]);

  // Security Vault, API Keys & Audit state
  const [security, setSecurity] = useState<any>(null);
  const [auditEntries, setAuditEntries] = useState<any[]>([]);
  const [secretName, setSecretName] = useState("webhook_signing_secret");
  const [secretValue, setSecretValue] = useState("");
  const [keyLabel, setKeyLabel] = useState("");
  const [keyRole, setKeyRole] = useState<"admin" | "engineer" | "viewer">("engineer");
  const [issuedRawKey, setIssuedRawKey] = useState<string | null>(null);
  const [copiedKey, setCopiedKey] = useState(false);

  useEffect(() => {
    if (!newSchedPipeline && pipelines.length > 0) {
      setNewSchedPipeline(pipelines[0].id);
    }
  }, [pipelines, newSchedPipeline]);

  const loadAll = async () => {
    try {
      const [stRes, scRes, ctRes, docRes, useRes, secRes, audRes] = await Promise.all([
        fetch("/api/stream/status"),
        fetch("/api/schedules"),
        fetch("/api/contracts"),
        fetch("/api/rag/documents"),
        fetch("/api/ai/usage"),
        fetch("/api/security/status"),
        fetch("/api/audit")
      ]);
      if (stRes.ok) setStreamStatus(await stRes.json());
      if (scRes.ok) setSchedules(await scRes.json());
      if (ctRes.ok) setContracts(await ctRes.json());
      if (docRes.ok) setCustomDocs(await docRes.json());
      if (useRes.ok) setUsageHistory(await useRes.json());
      if (secRes.ok) setSecurity(await secRes.json());
      if (audRes.ok) {
        const aud = await audRes.json();
        setAuditEntries(aud.entries || []);
      }
    } catch (err: any) {
      setErrorMsg(err?.message || "Failed to load enterprise telemetry.");
    }
  };

  useEffect(() => {
    loadAll();
  }, []);

  const flashNote = (msg: string) => {
    setErrorMsg(null);
    setNote(msg);
  };

  const handleStreamTick = async () => {
    setTicking(true);
    setErrorMsg(null);
    try {
      const res = await fetch("/api/stream/tick", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ batchSize: 4 })
      });
      const data = await res.json();
      if (!res.ok || !data.success) throw new Error(data.error || "Stream tick failed");
      flashNote(
        `Processed micro-batch: ${data.acceptedEvents.length} accepted, ${data.droppedLateEvents.length} late dropped past watermark, ${data.scdChanges} SCD-2 dimension change(s).`
      );
      await loadAll();
    } catch (err: any) {
      setErrorMsg(err?.message || "Stream tick failed");
    } finally {
      setTicking(false);
    }
  };

  const handleCreateSchedule = async () => {
    if (!newSchedPipeline) return;
    try {
      const res = await fetch("/api/schedules", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          pipelineId: newSchedPipeline,
          intervalMinutes: newSchedInterval,
          enabled: true
        })
      });
      const data = await res.json();
      if (!res.ok || !data.success) throw new Error(data.error || "Could not create schedule");
      flashNote(`Scheduled "${data.schedule.pipelineName}" every ${data.schedule.intervalMinutes}m.`);
      await loadAll();
    } catch (err: any) {
      setErrorMsg(err?.message || "Schedule creation failed");
    }
  };

  const handleToggleSchedule = async (s: any) => {
    await fetch("/api/schedules", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        id: s.id,
        pipelineId: s.pipelineId,
        intervalMinutes: s.intervalMinutes,
        enabled: !s.enabled
      })
    });
    await loadAll();
  };

  const handleDeleteSchedule = async (id: string) => {
    await fetch(`/api/schedules/${encodeURIComponent(id)}`, { method: "DELETE" });
    await loadAll();
  };

  const handleAddDoc = async () => {
    if (!docTitle.trim() || !docContent.trim()) return;
    setSavingDoc(true);
    try {
      const res = await fetch("/api/rag/documents", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ title: docTitle, category: docCategory, content: docContent })
      });
      const data = await res.json();
      if (!res.ok || !data.success) throw new Error(data.error || "Failed to index document");
      setDocTitle("");
      setDocContent("");
      flashNote(`Indexed "${data.doc.title}" into ${data.doc.chunks.length} hybrid RAG chunk(s) with PII redaction.`);
      await loadAll();
    } catch (err: any) {
      setErrorMsg(err?.message || "Document upload failed");
    } finally {
      setSavingDoc(false);
    }
  };

  const handleDeleteDoc = async (id: string) => {
    await fetch(`/api/rag/documents/${encodeURIComponent(id)}`, { method: "DELETE" });
    await loadAll();
  };

  const handleRunEval = async () => {
    setRunningEval(true);
    try {
      const res = await fetch("/api/rag/eval", { method: "POST" });
      const data = await res.json();
      setEvalReport(data);
      flashNote(`RAG eval complete: Hit@3 ${data.hitRateAt3}%, MRR ${data.mrr}, PII Guard ${data.piiGuardPassed ? "PASS" : "FAIL"}.`);
      await loadAll();
    } catch (err: any) {
      setErrorMsg(err?.message || "Evaluation failed");
    } finally {
      setRunningEval(false);
    }
  };

  const handleStoreSecret = async () => {
    if (!secretName.trim() || !secretValue.trim()) return;
    try {
      const res = await fetch("/api/security/vault", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: secretName.trim(), value: secretValue })
      });
      const data = await res.json();
      if (!res.ok || !data.success) throw new Error(data.error || "Failed to store secret");
      setSecretValue("");
      flashNote(`Stored encrypted secret "${data.name}" in AES-256-GCM vault.`);
      await loadAll();
    } catch (err: any) {
      setErrorMsg(err?.message || "Vault store failed");
    }
  };

  const handleDeleteSecret = async (name: string) => {
    await fetch(`/api/security/vault/${encodeURIComponent(name)}`, { method: "DELETE" });
    await loadAll();
  };

  const handleCreateApiKey = async () => {
    try {
      const res = await fetch("/api/security/api-keys", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ label: keyLabel || "Workspace Key", role: keyRole })
      });
      const data = await res.json();
      if (!res.ok || !data.success) throw new Error(data.error || "Failed to create key");
      setIssuedRawKey(data.key);
      setKeyLabel("");
      flashNote(`Issued scoped ${data.meta.role} API key. Copy it now—only its scrypt hash is stored.`);
      await loadAll();
    } catch (err: any) {
      setErrorMsg(err?.message || "Key creation failed");
    }
  };

  const handleRevokeKey = async (id: string) => {
    await fetch(`/api/security/api-keys/${encodeURIComponent(id)}`, { method: "DELETE" });
    await loadAll();
  };

  const cp = streamStatus?.checkpoint;
  const dimPreview: any[] = streamStatus?.dimPreview || [];

  return (
    <div id="enterprise-hub" className="space-y-6">
      {/* Header */}
      <div className="flex flex-col md:flex-row justify-between items-start md:items-center gap-4">
        <div>
          <h2 className="text-xl font-bold text-white tracking-tight">Automation, AI Knowledge &amp; Safety</h2>
          <p className="text-slate-400 text-xs mt-1">
            Pick one of the 3 areas below—every tool works out of the box in Free mode.
          </p>
        </div>

        <div className="flex bg-slate-900 border border-slate-800 p-1 rounded-xl shrink-0">
          {([
            { id: "streaming", label: "Schedules & Live Stream" },
            { id: "rag", label: "AI Knowledge & Checks" },
            { id: "security", label: "Security & Activity Log" }
          ] as Array<{ id: HubTab; label: string }>).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id)}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                activeTab === tab.id ? "bg-slate-800 text-white" : "text-slate-400 hover:text-white"
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      {/* Plain-English 3-card map explaining what everything here is for */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
        <button
          type="button"
          onClick={() => setActiveTab("streaming")}
          className={`text-left p-4 rounded-xl border transition-colors cursor-pointer ${
            activeTab === "streaming"
              ? "bg-slate-900 border-cyan-500/40"
              : "bg-slate-950 border-slate-800 hover:border-slate-700"
          }`}
        >
          <span className="text-xs font-semibold text-white block">1. Schedules &amp; Live Stream</span>
          <span className="text-[11px] text-slate-400 block mt-1 leading-relaxed">
            Auto-run pipelines on a timer, simulate live customer updates (keeping old &amp; new versions), and check table health rules.
          </span>
        </button>

        <button
          type="button"
          onClick={() => setActiveTab("rag")}
          className={`text-left p-4 rounded-xl border transition-colors cursor-pointer ${
            activeTab === "rag"
              ? "bg-slate-900 border-emerald-500/40"
              : "bg-slate-950 border-slate-800 hover:border-slate-700"
          }`}
        >
          <span className="text-xs font-semibold text-white block">2. AI Knowledge &amp; Checks</span>
          <span className="text-[11px] text-slate-400 block mt-1 leading-relaxed">
            Paste your own notes or SQL guides so the AI Copilot can use them. Run a quick test to verify accuracy and privacy.
          </span>
        </button>

        <button
          type="button"
          onClick={() => setActiveTab("security")}
          className={`text-left p-4 rounded-xl border transition-colors cursor-pointer ${
            activeTab === "security"
              ? "bg-slate-900 border-amber-500/40"
              : "bg-slate-950 border-slate-800 hover:border-slate-700"
          }`}
        >
          <span className="text-xs font-semibold text-white block">3. Security &amp; Activity Log</span>
          <span className="text-[11px] text-slate-400 block mt-1 leading-relaxed">
            Save secret passwords safely, create access keys for scripts, and review a tamper-proof history of every action.
          </span>
        </button>
      </div>

      {note && (
        <div className="px-4 py-2.5 bg-emerald-500/10 border border-emerald-500/25 rounded-lg text-xs text-emerald-300 flex items-center gap-2">
          <CheckCircle2 className="h-4 w-4 shrink-0" />
          <span>{note}</span>
        </div>
      )}
      {errorMsg && (
        <div className="px-4 py-2.5 bg-rose-500/10 border border-rose-500/25 rounded-lg text-xs text-rose-300 flex items-center gap-2">
          <AlertTriangle className="h-4 w-4 shrink-0" />
          <span>{errorMsg}</span>
        </div>
      )}

      {/* TAB 1: SCHEDULER, STREAMING SCD-2 & DATA CONTRACTS */}
      {activeTab === "streaming" && (
        <div className="space-y-6">
          {/* Streaming Micro-Batch + Watermark + SCD Type 2 */}
          <div className="bg-slate-900 border border-slate-800 rounded-xl p-5 space-y-4">
            <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-3 pb-3 border-b border-slate-800">
              <div>
                <h3 className="text-sm font-semibold text-white flex items-center gap-2">
                  <Zap className="h-4 w-4 text-cyan-400" />
                  Live Updates Simulator (Keeps Full Change History)
                </h3>
                <p className="text-xs text-slate-400 mt-0.5">
                  Click &ldquo;Run Micro-Batch&rdquo; to send 4 sample customer changes. Very late events (&gt;5 min old) are skipped automatically, and whenever a customer changes city or plan, the old row is saved as history while the new row becomes active (SCD Type 2).
                </p>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                {onNavigateToLake && (
                  <button
                    type="button"
                    onClick={onNavigateToLake}
                    className="px-3 py-1.5 bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 text-xs font-medium rounded-lg flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                  >
                    <Database className="h-3.5 w-3.5 text-emerald-400" />
                    Inspect Table
                  </button>
                )}
                <button
                  type="button"
                  onClick={handleStreamTick}
                  disabled={ticking}
                  className="px-3.5 py-1.5 bg-cyan-500 hover:bg-cyan-400 disabled:opacity-50 text-slate-950 font-semibold text-xs rounded-lg flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                >
                  {ticking ? <RefreshCw className="h-3.5 w-3.5 animate-spin" /> : <Play className="h-3.5 w-3.5 fill-slate-950" />}
                  {ticking ? "Processing..." : "Run Micro-Batch (4 events)"}
                </button>
              </div>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-5 gap-3 font-mono tabular-nums">
              <div className="p-3 bg-slate-950 border border-slate-800 rounded-lg">
                <span className="text-[10px] text-slate-500 uppercase block">Offset</span>
                <span className="text-lg font-bold text-white">{cp?.offset ?? 0}</span>
              </div>
              <div className="p-3 bg-slate-950 border border-slate-800 rounded-lg">
                <span className="text-[10px] text-slate-500 uppercase block">Accepted</span>
                <span className="text-lg font-bold text-emerald-400">{cp?.totalEventsProcessed ?? 0}</span>
              </div>
              <div className="p-3 bg-slate-950 border border-slate-800 rounded-lg">
                <span className="text-[10px] text-slate-500 uppercase block">Late Dropped</span>
                <span className="text-lg font-bold text-rose-400">{cp?.lateEventsDropped ?? 0}</span>
              </div>
              <div className="p-3 bg-slate-950 border border-slate-800 rounded-lg">
                <span className="text-[10px] text-slate-500 uppercase block">SCD-2 Active</span>
                <span className="text-lg font-bold text-cyan-400">{cp?.scdActiveRows ?? 0}</span>
              </div>
              <div className="p-3 bg-slate-950 border border-slate-800 rounded-lg">
                <span className="text-[10px] text-slate-500 uppercase block">SCD-2 History</span>
                <span className="text-lg font-bold text-amber-400">{cp?.scdHistoricalRows ?? 0}</span>
              </div>
            </div>

            {dimPreview.length > 0 && (
              <div className="overflow-x-auto border border-slate-800 rounded-lg bg-slate-950 max-h-[220px] overflow-y-auto">
                <table className="w-full text-left text-xs font-mono">
                  <thead className="bg-slate-900 border-b border-slate-800 text-[10px] uppercase text-slate-400 sticky top-0">
                    <tr>
                      <th className="py-2 px-3">Customer</th>
                      <th className="py-2 px-3">Tier</th>
                      <th className="py-2 px-3">City</th>
                      <th className="py-2 px-3 text-center">Ver</th>
                      <th className="py-2 px-3">is_current</th>
                      <th className="py-2 px-3">effective_to</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800/50">
                    {[...dimPreview].reverse().map((r, i) => (
                      <tr key={i} className="hover:bg-slate-900/70">
                        <td className="py-2 px-3 text-slate-200">{r.customer_id}</td>
                        <td className="py-2 px-3 text-cyan-300">{r.plan_tier}</td>
                        <td className="py-2 px-3 text-slate-300">{r.city}</td>
                        <td className="py-2 px-3 text-center tabular-nums text-slate-300">v{r.version}</td>
                        <td className={`py-2 px-3 font-semibold ${r.is_current ? "text-emerald-400" : "text-slate-500"}`}>
                          {String(r.is_current)}
                        </td>
                        <td className="py-2 px-3 text-slate-400 text-[11px]">
                          {r.effective_to ? new Date(r.effective_to).toLocaleTimeString() : "ACTIVE"}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          {/* Pipeline Scheduler */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <div className="bg-slate-900 border border-slate-800 rounded-xl p-5 space-y-4">
              <div className="flex items-center gap-2 pb-2 border-b border-slate-800">
                <Clock className="h-4 w-4 text-amber-400" />
                <h3 className="text-sm font-semibold text-white">Auto-Run Timer (Scheduler)</h3>
              </div>
              <p className="text-[11px] text-slate-400">
                Choose a pipeline and how often it should run automatically—no manual clicking needed.
              </p>

              <div className="flex gap-2 flex-wrap sm:flex-nowrap">
                <select
                  value={newSchedPipeline}
                  onChange={(e) => setNewSchedPipeline(e.target.value)}
                  className="flex-1 min-w-[140px] px-2.5 py-2 bg-slate-950 border border-slate-800 rounded-lg text-xs text-slate-200"
                >
                  {pipelines.map((p) => (
                    <option key={p.id} value={p.id}>{p.name}</option>
                  ))}
                </select>
                <select
                  value={newSchedInterval}
                  onChange={(e) => setNewSchedInterval(Number(e.target.value))}
                  className="px-2.5 py-2 bg-slate-950 border border-slate-800 rounded-lg text-xs text-slate-200 font-mono"
                >
                  <option value={1}>Every 1m</option>
                  <option value={5}>Every 5m</option>
                  <option value={15}>Every 15m</option>
                  <option value={60}>Every 1h</option>
                  <option value={1440}>Daily</option>
                </select>
                <button
                  type="button"
                  onClick={handleCreateSchedule}
                  className="px-3.5 py-2 bg-cyan-500 hover:bg-cyan-400 text-slate-950 text-xs font-semibold rounded-lg whitespace-nowrap cursor-pointer"
                >
                  Add
                </button>
              </div>

              <div className="space-y-2">
                {schedules.length === 0 ? (
                  <p className="text-xs text-slate-500 py-4 text-center">No active schedules configured.</p>
                ) : (
                  schedules.map((s) => (
                    <div key={s.id} className="p-3 bg-slate-950 border border-slate-800 rounded-lg flex items-center justify-between gap-2 text-xs">
                      <div className="min-w-0">
                        <p className="font-semibold text-slate-200 truncate">{s.pipelineName}</p>
                        <p className="text-[11px] font-mono text-slate-400 tabular-nums">
                          Every {s.intervalMinutes}m · {s.totalExecutions} runs · Next {new Date(s.nextRunAt).toLocaleTimeString()}
                        </p>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <button
                          type="button"
                          onClick={() => handleToggleSchedule(s)}
                          className={`px-2.5 py-1 rounded text-[11px] font-semibold cursor-pointer ${
                            s.enabled ? "bg-emerald-500/15 text-emerald-300" : "bg-slate-800 text-slate-400"
                          }`}
                        >
                          {s.enabled ? "Active" : "Paused"}
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDeleteSchedule(s.id)}
                          className="p-1 text-slate-500 hover:text-rose-400 cursor-pointer"
                          aria-label="Delete schedule"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>
                  ))
                )}
              </div>
            </div>

            {/* Data Contract SLA Monitor */}
            <div className="bg-slate-900 border border-slate-800 rounded-xl p-5 space-y-4">
              <div className="flex items-center gap-2 pb-2 border-b border-slate-800">
                <Activity className="h-4 w-4 text-emerald-400" />
                <h3 className="text-sm font-semibold text-white">Table Health Checks (Data Contracts)</h3>
              </div>
              <p className="text-[11px] text-slate-400">
                Shows whether each table is fresh, non-empty, and free of too many blank values.
              </p>
              <div className="space-y-2 max-h-[260px] overflow-y-auto pr-1">
                {contracts.length === 0 ? (
                  <p className="text-xs text-slate-500 py-4 text-center">No lake tables yet.</p>
                ) : (
                  contracts.map((c) => (
                    <div key={`${c.layer}:${c.tableId}`} className="p-3 bg-slate-950 border border-slate-800 rounded-lg space-y-1.5">
                      <div className="flex items-center justify-between text-xs">
                        <span className="font-semibold text-slate-200 truncate">
                          [{c.layer.toUpperCase()}] {c.name}
                        </span>
                        <span className={`font-mono text-[11px] font-semibold ${
                          c.status === "PASS" ? "text-emerald-400" : c.status === "WARN" ? "text-amber-400" : "text-rose-400"
                        }`}>
                          {c.status}
                        </span>
                      </div>
                      <div className="text-[11px] font-mono text-slate-400 flex flex-wrap gap-x-3 gap-y-0.5">
                        {c.checks.map((ck: any, idx: number) => (
                          <span key={idx}>
                            {ck.check}: <span className={ck.status === "PASS" ? "text-emerald-400" : ck.status === "WARN" ? "text-amber-400" : "text-rose-400"}>{ck.status}</span>
                          </span>
                        ))}
                      </div>
                    </div>
                  ))
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* TAB 2: HYBRID RAG KNOWLEDGE BASE, EVAL & USAGE */}
      {activeTab === "rag" && (
        <div className="space-y-6">
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            {/* Custom Document Chunking Ingestion */}
            <div className="bg-slate-900 border border-slate-800 rounded-xl p-5 space-y-4">
              <div className="flex items-center gap-2 pb-2 border-b border-slate-800">
                <BookOpen className="h-4 w-4 text-cyan-400" />
                <h3 className="text-sm font-semibold text-white">Teach the AI Your Docs (RAG Knowledge)</h3>
              </div>
              <p className="text-[11px] text-slate-400">
                Paste notes, SQL rules, or business definitions below. The app splits them into searchable pieces and automatically hides emails, phone numbers, and tokens before saving.
              </p>

              <div className="space-y-2.5">
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={docTitle}
                    onChange={(e) => setDocTitle(e.target.value)}
                    placeholder="Title (e.g. Orders dbt Model Docs)"
                    className="flex-1 px-3 py-2 bg-slate-950 border border-slate-800 rounded-lg text-xs text-slate-200 focus:outline-none focus:border-cyan-500"
                  />
                  <select
                    value={docCategory}
                    onChange={(e) => setDocCategory(e.target.value)}
                    className="px-2.5 py-2 bg-slate-950 border border-slate-800 rounded-lg text-xs text-slate-300"
                  >
                    <option value="runbook">Runbook</option>
                    <option value="sql">SQL / dbt</option>
                    <option value="schema">Data Dictionary</option>
                  </select>
                </div>
                <textarea
                  rows={4}
                  value={docContent}
                  onChange={(e) => setDocContent(e.target.value)}
                  placeholder="Paste SQL, dbt specs, SLA notes, or architecture docs. Emails/tokens/phones are automatically masked before indexing."
                  className="w-full px-3 py-2 bg-slate-950 border border-slate-800 rounded-lg text-xs text-slate-200 focus:outline-none focus:border-cyan-500 font-mono"
                />
                <button
                  type="button"
                  onClick={handleAddDoc}
                  disabled={savingDoc}
                  className="px-4 py-2 bg-cyan-500 hover:bg-cyan-400 disabled:opacity-50 text-slate-950 text-xs font-semibold rounded-lg cursor-pointer"
                >
                  {savingDoc ? "Chunking & Indexing..." : "Chunk & Add to Hybrid RAG Index"}
                </button>
              </div>

              <div className="space-y-2 pt-2 border-t border-slate-800 max-h-[200px] overflow-y-auto">
                {customDocs.length === 0 ? (
                  <p className="text-xs text-slate-500 py-2">No custom documents uploaded yet.</p>
                ) : (
                  customDocs.map((d) => (
                    <div key={d.id} className="p-2.5 bg-slate-950 border border-slate-800 rounded-lg flex items-center justify-between gap-2 text-xs">
                      <div className="min-w-0">
                        <p className="font-semibold text-slate-200 truncate">{d.title}</p>
                        <p className="text-[11px] font-mono text-slate-500">
                          {d.category} · {d.chunks.length} chunk{d.chunks.length === 1 ? "" : "s"}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => handleDeleteDoc(d.id)}
                        className="p-1 text-slate-500 hover:text-rose-400 cursor-pointer"
                        aria-label="Delete doc"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  ))
                )}
              </div>
            </div>

            {/* Automated RAG Evaluation Harness */}
            <div className="bg-slate-900 border border-slate-800 rounded-xl p-5 space-y-4">
              <div className="flex items-center justify-between pb-2 border-b border-slate-800">
                <div className="flex items-center gap-2">
                  <Sparkles className="h-4 w-4 text-emerald-400" />
                  <h3 className="text-sm font-semibold text-white">Check AI Search Quality</h3>
                </div>
                <button
                  type="button"
                  onClick={handleRunEval}
                  disabled={runningEval}
                  className="px-3 py-1.5 bg-emerald-500 hover:bg-emerald-400 disabled:opacity-50 text-slate-950 text-xs font-semibold rounded-lg flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                >
                  {runningEval ? <RefreshCw className="h-3.5 w-3.5 animate-spin" /> : <Play className="h-3.5 w-3.5 fill-slate-950" />}
                  Run Eval
                </button>
              </div>

              {!evalReport ? (
                <p className="text-xs text-slate-400 py-6 text-center">
                  Click &quot;Run Eval&quot; to test whether the AI finds the right answers (Hit@3 &amp; MRR) and properly hides private details like emails and tokens.
                </p>
              ) : (
                <div className="space-y-4">
                  <div className="grid grid-cols-3 gap-3 font-mono tabular-nums">
                    <div className="p-3 bg-slate-950 border border-slate-800 rounded-lg">
                      <span className="text-[10px] text-slate-500 uppercase block">Hit@3</span>
                      <span className="text-xl font-bold text-emerald-400">{evalReport.hitRateAt3}%</span>
                    </div>
                    <div className="p-3 bg-slate-950 border border-slate-800 rounded-lg">
                      <span className="text-[10px] text-slate-500 uppercase block">MRR</span>
                      <span className="text-xl font-bold text-cyan-400">{evalReport.mrr}</span>
                    </div>
                    <div className="p-3 bg-slate-950 border border-slate-800 rounded-lg">
                      <span className="text-[10px] text-slate-500 uppercase block">PII Guard</span>
                      <span className={`text-xl font-bold ${evalReport.piiGuardPassed ? "text-emerald-400" : "text-rose-400"}`}>
                        {evalReport.piiGuardPassed ? "PASS" : "FAIL"}
                      </span>
                    </div>
                  </div>
                  <div className="space-y-1.5">
                    {evalReport.cases.map((c: any, idx: number) => (
                      <div key={idx} className="p-2.5 bg-slate-950 border border-slate-800 rounded-lg flex items-center justify-between gap-2 text-xs">
                        <div className="min-w-0">
                          <p className="text-slate-200 truncate">{c.query}</p>
                          <p className="text-[10px] font-mono text-slate-500 truncate">Top: {c.topTitle}</p>
                        </div>
                        <span className={`font-mono text-[11px] font-semibold shrink-0 ${c.passed ? "text-emerald-400" : "text-rose-400"}`}>
                          {c.passed ? `RANK #${c.matchedRank}` : "MISS"}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          </div>

          {/* AI Token & Cost Ledger */}
          <div className="bg-slate-900 border border-slate-800 rounded-xl p-5 space-y-3">
            <h3 className="text-sm font-semibold text-white">AI Usage, Latency & Cost Ledger</h3>
            <div className="overflow-x-auto max-h-[240px] overflow-y-auto border border-slate-800 rounded-lg bg-slate-950">
              <table className="w-full text-left text-xs font-mono">
                <thead className="bg-slate-900 border-b border-slate-800 text-[10px] uppercase text-slate-400 sticky top-0">
                  <tr>
                    <th className="py-2 px-3">Time</th>
                    <th className="py-2 px-3">Agent</th>
                    <th className="py-2 px-3">Provider</th>
                    <th className="py-2 px-3 text-right">Tokens (in/out)</th>
                    <th className="py-2 px-3 text-right">Latency</th>
                    <th className="py-2 px-3 text-right">PII Masked</th>
                    <th className="py-2 px-3 text-right">Cost</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/50 tabular-nums">
                  {usageHistory.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="py-6 text-center text-slate-500">
                        Ask a question in AI Copilot Hub to log usage.
                      </td>
                    </tr>
                  ) : (
                    usageHistory.map((u) => (
                      <tr key={u.id}>
                        <td className="py-2 px-3 text-slate-400">{new Date(u.timestamp).toLocaleTimeString()}</td>
                        <td className="py-2 px-3 text-slate-200">{u.agentRole}</td>
                        <td className="py-2 px-3 text-cyan-400">{u.provider}</td>
                        <td className="py-2 px-3 text-right text-slate-300">{u.inputTokens} / {u.outputTokens}</td>
                        <td className="py-2 px-3 text-right text-slate-300">{u.latencyMs}ms</td>
                        <td className={`py-2 px-3 text-right ${u.piiRedactedCount > 0 ? "text-amber-400 font-semibold" : "text-slate-500"}`}>
                          {u.piiRedactedCount}
                        </td>
                        <td className="py-2 px-3 text-right text-emerald-400">${Number(u.estimatedCostUSD || 0).toFixed(4)}</td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* TAB 3: ENCRYPTED VAULT, SCOPED API KEYS & HASH-CHAINED AUDIT LOG */}
      {activeTab === "security" && (
        <div className="space-y-6">
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            {/* AES-256-GCM Encrypted Secrets Vault */}
            <div className="bg-slate-900 border border-slate-800 rounded-xl p-5 space-y-4">
              <div className="flex items-center justify-between pb-2 border-b border-slate-800">
                <div className="flex items-center gap-2">
                  <Lock className="h-4 w-4 text-emerald-400" />
                  <h3 className="text-sm font-semibold text-white">Encrypted Passwords &amp; Secrets Vault</h3>
                </div>
                <span className="text-[10px] font-mono text-slate-400">
                  {security?.vaultEnvKeyConfigured ? "ENV MASTER KEY" : "EPHEMERAL KEY"}
                </span>
              </div>

              <div className="flex gap-2 flex-wrap sm:flex-nowrap">
                <input
                  type="text"
                  value={secretName}
                  onChange={(e) => setSecretName(e.target.value)}
                  placeholder="secret_name"
                  className="w-44 px-3 py-2 bg-slate-950 border border-slate-800 rounded-lg text-xs text-slate-200 font-mono"
                />
                <input
                  type="password"
                  value={secretValue}
                  onChange={(e) => setSecretValue(e.target.value)}
                  placeholder="Secret value (never returned)"
                  className="flex-1 min-w-[140px] px-3 py-2 bg-slate-950 border border-slate-800 rounded-lg text-xs text-slate-200 font-mono"
                />
                <button
                  type="button"
                  onClick={handleStoreSecret}
                  className="px-3.5 py-2 bg-cyan-500 hover:bg-cyan-400 text-slate-950 text-xs font-semibold rounded-lg whitespace-nowrap cursor-pointer"
                >
                  Encrypt
                </button>
              </div>

              <p className="text-[11px] text-slate-400">
                Store <code className="text-slate-200 font-mono">webhook_signing_secret</code> here to enforce HMAC-SHA256 signature verification on external webhook pushes.
              </p>

              <div className="space-y-1.5">
                {(security?.vaultSecrets || []).length === 0 ? (
                  <p className="text-xs text-slate-500 py-2">No secrets stored in vault.</p>
                ) : (
                  security.vaultSecrets.map((s: any) => (
                    <div key={s.name} className="p-2.5 bg-slate-950 border border-slate-800 rounded-lg flex items-center justify-between text-xs font-mono">
                      <div>
                        <span className="text-slate-200 font-semibold">{s.name}</span>
                        <span className="text-slate-500 ml-2">{s.masked}</span>
                      </div>
                      <button
                        type="button"
                        onClick={() => handleDeleteSecret(s.name)}
                        className="p-1 text-slate-500 hover:text-rose-400 cursor-pointer"
                        aria-label="Delete secret"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  ))
                )}
              </div>
            </div>

            {/* Scoped RBAC API Keys */}
            <div className="bg-slate-900 border border-slate-800 rounded-xl p-5 space-y-4">
              <div className="flex items-center gap-2 pb-2 border-b border-slate-800">
                <Key className="h-4 w-4 text-amber-400" />
                <h3 className="text-sm font-semibold text-white">Access Keys for Scripts &amp; Apps</h3>
              </div>
              <p className="text-[11px] text-slate-400">
                Create keys with limited access: <strong className="text-slate-300">viewer</strong> (read only), <strong className="text-slate-300">engineer</strong> (run pipelines), or <strong className="text-slate-300">admin</strong> (full access).
              </p>

              <div className="flex gap-2 flex-wrap sm:flex-nowrap">
                <input
                  type="text"
                  value={keyLabel}
                  onChange={(e) => setKeyLabel(e.target.value)}
                  placeholder="Key label (e.g. CI Runner)"
                  className="flex-1 min-w-[140px] px-3 py-2 bg-slate-950 border border-slate-800 rounded-lg text-xs text-slate-200"
                />
                <select
                  value={keyRole}
                  onChange={(e) => setKeyRole(e.target.value as any)}
                  className="px-2.5 py-2 bg-slate-950 border border-slate-800 rounded-lg text-xs text-slate-200 font-mono"
                >
                  <option value="viewer">viewer</option>
                  <option value="engineer">engineer</option>
                  <option value="admin">admin</option>
                </select>
                <button
                  type="button"
                  onClick={handleCreateApiKey}
                  className="px-3.5 py-2 bg-cyan-500 hover:bg-cyan-400 text-slate-950 text-xs font-semibold rounded-lg whitespace-nowrap cursor-pointer"
                >
                  Issue Key
                </button>
              </div>

              {issuedRawKey && (
                <div className="p-3 bg-emerald-500/10 border border-emerald-500/30 rounded-lg flex items-center justify-between gap-2 text-xs font-mono">
                  <code className="text-emerald-300 break-all">{issuedRawKey}</code>
                  <button
                    type="button"
                    onClick={() => {
                      navigator.clipboard?.writeText(issuedRawKey);
                      setCopiedKey(true);
                      setTimeout(() => setCopiedKey(false), 2000);
                    }}
                    className="px-2.5 py-1 bg-slate-900 border border-slate-700 rounded text-slate-200 flex items-center gap-1 shrink-0 cursor-pointer"
                  >
                    {copiedKey ? <Check className="h-3.5 w-3.5 text-emerald-400" /> : <Copy className="h-3.5 w-3.5" />}
                    {copiedKey ? "Copied" : "Copy"}
                  </button>
                </div>
              )}

              <div className="space-y-1.5">
                {(security?.apiKeys || []).length === 0 ? (
                  <p className="text-xs text-slate-500 py-2">No scoped API keys issued.</p>
                ) : (
                  security.apiKeys.map((k: any) => (
                    <div key={k.id} className="p-2.5 bg-slate-950 border border-slate-800 rounded-lg flex items-center justify-between text-xs font-mono">
                      <div>
                        <span className="text-slate-200 font-semibold">{k.label}</span>
                        <span className="text-cyan-400 ml-2 uppercase text-[10px]">{k.role}</span>
                        <span className="text-slate-500 ml-2">{k.prefix}</span>
                      </div>
                      <button
                        type="button"
                        onClick={() => handleRevokeKey(k.id)}
                        className="text-rose-400 hover:text-rose-300 text-[11px] font-semibold cursor-pointer"
                      >
                        Revoke
                      </button>
                    </div>
                  ))
                )}
              </div>
            </div>
          </div>

          {/* Immutable SHA-256 Hash-Chained Audit Log */}
          <div className="bg-slate-900 border border-slate-800 rounded-xl p-5 space-y-4">
            <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-2 pb-2 border-b border-slate-800">
              <div className="flex items-center gap-2">
                <FileText className="h-4 w-4 text-cyan-400" />
                <h3 className="text-sm font-semibold text-white">Tamper-Proof Activity Log</h3>
              </div>
              <div className="flex items-center gap-3">
                <span className={`text-xs font-mono font-semibold flex items-center gap-1.5 ${
                  security?.auditChain?.valid ? "text-emerald-400" : "text-rose-400"
                }`}>
                  <ShieldCheck className="h-4 w-4" />
                  {security?.auditChain?.valid
                    ? `CHAIN VERIFIED (${security.auditChain.totalEntries} entries)`
                    : `CHAIN TAMPER DETECTED`}
                </span>
                <button
                  type="button"
                  onClick={loadAll}
                  className="px-2.5 py-1 bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 text-[11px] rounded cursor-pointer"
                >
                  Re-verify
                </button>
              </div>
            </div>

            <div className="overflow-x-auto max-h-[280px] overflow-y-auto border border-slate-800 rounded-lg bg-slate-950">
              <table className="w-full text-left text-xs font-mono">
                <thead className="bg-slate-900 border-b border-slate-800 text-[10px] uppercase text-slate-400 sticky top-0">
                  <tr>
                    <th className="py-2 px-3">Time</th>
                    <th className="py-2 px-3">Action</th>
                    <th className="py-2 px-3">Resource</th>
                    <th className="py-2 px-3">Details</th>
                    <th className="py-2 px-3">Hash</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/50">
                  {auditEntries.map((e) => (
                    <tr key={e.id}>
                      <td className="py-2 px-3 text-slate-400 whitespace-nowrap">{new Date(e.timestamp).toLocaleTimeString()}</td>
                      <td className={`py-2 px-3 font-semibold whitespace-nowrap ${
                        e.status === "DENY" ? "text-rose-400" : e.status === "WARN" ? "text-amber-400" : "text-cyan-400"
                      }`}>{e.action}</td>
                      <td className="py-2 px-3 text-slate-300 whitespace-nowrap">{e.resource}</td>
                      <td className="py-2 px-3 text-slate-300 font-sans max-w-[300px] truncate">{e.details}</td>
                      <td className="py-2 px-3 text-slate-500 text-[10px]">{String(e.hash).slice(0, 12)}...</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
