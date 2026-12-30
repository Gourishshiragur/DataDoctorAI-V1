import React, { useState, useRef, useEffect } from "react";
import {
  Send,
  Bot,
  Sparkles,
  User,
  CheckCircle2,
  AlertTriangle,
  Wrench,
  ShieldCheck,
  Cpu,
  Terminal,
  BookOpen,
  ChevronDown,
  ChevronRight,
  Database,
  Play,
  RefreshCw,
  Search
} from "lucide-react";
import { Pipeline, RAGHit, AgentToolTrace, ProposedPatch } from "../types";

interface ConversationalAIViewProps {
  pipelines?: Pipeline[];
  onRunPipeline?: (pipelineId: string) => void;
  onRefreshData?: () => void;
}

interface AgentMessage {
  id: string;
  role: "user" | "assistant";
  content: string;
  agentRole?: string;
  provider?: string;
  retrievalMode?: string;
  piiRedactedCount?: number;
  sources?: RAGHit[];
  toolCalls?: AgentToolTrace[];
  proposedPatch?: ProposedPatch;
  traceId?: string;
  groundedness?: {
    score: number;
    checkedNumbers: number;
    supportedNumbers: number;
    unsupportedNumbers: string[];
    verdict: "HIGH" | "MEDIUM" | "LOW";
  };
}

interface RAGStats {
  totalDocs: number;
  breakdown?: Record<string, number>;
}

const PROVIDER_LABELS: Record<string, string> = {
  "local-rag-free": "Free Local RAG",
  "ollama-local": "Ollama Local",
  "gemini-free-tier": "Gemini Free Tier"
};

const TEAM_AGENTS = [
  {
    name: "Diagnostic Lead",
    desc: "Inspects failed runs, stack traces, and proposes code patches.",
    icon: Cpu
  },
  {
    name: "Drift Guardian",
    desc: "Audits null quarantine rows, duplicate rates, and schema drift.",
    icon: ShieldCheck
  },
  {
    name: "SQL Optimizer",
    desc: "Checks Gold aggregates and drafts PySpark / Delta optimizations.",
    icon: Terminal
  }
];

function renderInline(text: string): React.ReactNode[] {
  const parts = text.split(/(\*\*[^*]+\*\*|`[^`]+`)/g);
  return parts.map((part, i) => {
    if (part.startsWith("**") && part.endsWith("**") && part.length > 4) {
      return (
        <strong key={i} className="font-semibold text-white">
          {part.slice(2, -2)}
        </strong>
      );
    }
    if (part.startsWith("`") && part.endsWith("`") && part.length > 2) {
      return (
        <code key={i} className="px-1 py-0.5 rounded bg-slate-800 text-cyan-300 font-mono text-[10px]">
          {part.slice(1, -1)}
        </code>
      );
    }
    return <React.Fragment key={i}>{part}</React.Fragment>;
  });
}

function FormattedMessage({ content }: { content: string }) {
  const lines = (content || "").split("\n");
  const blocks: React.ReactNode[] = [];
  let i = 0;

  while (i < lines.length) {
    const trimmed = lines[i].trim();

    if (!trimmed) {
      i++;
      continue;
    }

    if (/^-{3,}$/.test(trimmed)) {
      blocks.push(<hr key={`hr-${i}`} className="border-slate-800 my-2" />);
      i++;
      continue;
    }

    // Markdown table block
    if (trimmed.startsWith("|") && i + 1 < lines.length && /^\|\s*[-:|\s]+\|$/.test(lines[i + 1].trim())) {
      const parseRow = (line: string) =>
        line
          .trim()
          .replace(/^\|/, "")
          .replace(/\|$/, "")
          .split("|")
          .map((c) => c.trim());

      const headers = parseRow(trimmed);
      i += 2;
      const bodyRows: string[][] = [];
      while (i < lines.length && lines[i].trim().startsWith("|")) {
        bodyRows.push(parseRow(lines[i]));
        i++;
      }

      blocks.push(
        <div key={`tbl-${i}`} className="overflow-x-auto my-2 rounded-lg border border-slate-800 bg-slate-900/70">
          <table className="w-full text-left border-collapse text-[11px]">
            <thead className="bg-slate-900 border-b border-slate-800">
              <tr>
                {headers.map((h, hi) => (
                  <th key={hi} className="px-2.5 py-1.5 font-mono text-[10px] text-slate-300 whitespace-nowrap font-semibold">
                    {renderInline(h)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/70">
              {bodyRows.map((row, ri) => (
                <tr key={ri} className="hover:bg-slate-800/40">
                  {row.map((cell, ci) => (
                    <td key={ci} className="px-2.5 py-1.5 text-slate-200 whitespace-nowrap">
                      {renderInline(cell)}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      );
      continue;
    }

    // Headings
    if (trimmed.startsWith("### ")) {
      blocks.push(
        <h4 key={`h-${i}`} className="text-xs font-semibold text-cyan-300 mt-2.5 mb-1">
          {renderInline(trimmed.slice(4))}
        </h4>
      );
      i++;
      continue;
    }
    if (trimmed.startsWith("## ")) {
      blocks.push(
        <h3 key={`h2-${i}`} className="text-sm font-semibold text-white mt-2.5 mb-1">
          {renderInline(trimmed.slice(3))}
        </h3>
      );
      i++;
      continue;
    }

    // Bullet list items
    if (/^[•*-]\s+/.test(trimmed)) {
      const items: string[] = [];
      while (i < lines.length && /^[•*-]\s+/.test(lines[i].trim())) {
        items.push(lines[i].trim().replace(/^[•*-]\s+/, ""));
        i++;
      }
      blocks.push(
        <ul key={`ul-${i}`} className="space-y-1 my-1 pl-1">
          {items.map((item, idx) => (
            <li key={idx} className="flex items-start gap-2 text-slate-200">
              <span className="text-cyan-400 mt-0.5 shrink-0">•</span>
              <span className="min-w-0">{renderInline(item)}</span>
            </li>
          ))}
        </ul>
      );
      continue;
    }

    blocks.push(
      <p key={`p-${i}`} className="text-slate-200 leading-relaxed my-1">
        {renderInline(trimmed)}
      </p>
    );
    i++;
  }

  return <div className="space-y-0.5">{blocks}</div>;
}

function TraceAndSources({
  message,
  onApprovePatch,
  applyingPatchId,
  appliedPatchIds
}: {
  message: AgentMessage;
  onApprovePatch: (msgId: string, patch: ProposedPatch) => void;
  applyingPatchId: string | null;
  appliedPatchIds: Record<string, boolean>;
}) {
  const [showTraces, setShowTraces] = useState(false);
  const [showSources, setShowSources] = useState(false);

  const hasTraces = message.toolCalls && message.toolCalls.length > 0;
  const hasSources = message.sources && message.sources.length > 0;
  const patch = message.proposedPatch;
  const isApplied = appliedPatchIds[message.id];
  const isApplying = applyingPatchId === message.id;

  if (!hasTraces && !hasSources && !patch) return null;

  return (
    <div className="space-y-2.5 max-w-2xl">
      {/* Compact toggle bar */}
      {(hasTraces || hasSources) && (
        <div className="flex items-center gap-3 flex-wrap text-[11px] font-mono">
          {hasTraces && (
            <button
              type="button"
              onClick={() => setShowTraces((v) => !v)}
              className="flex items-center gap-1 text-slate-400 hover:text-cyan-400 transition-colors cursor-pointer"
            >
              {showTraces ? <ChevronDown className="h-3.5 w-3.5" /> : <ChevronRight className="h-3.5 w-3.5" />}
              <span>{message.toolCalls!.length} tool call{message.toolCalls!.length === 1 ? "" : "s"}</span>
            </button>
          )}
          {hasSources && (
            <button
              type="button"
              onClick={() => setShowSources((v) => !v)}
              className="flex items-center gap-1 text-slate-400 hover:text-emerald-400 transition-colors cursor-pointer"
            >
              {showSources ? <ChevronDown className="h-3.5 w-3.5" /> : <ChevronRight className="h-3.5 w-3.5" />}
              <span>{message.sources!.length} RAG source{message.sources!.length === 1 ? "" : "s"}</span>
            </button>
          )}
          {message.provider && (
            <span className="text-slate-500">
              · {PROVIDER_LABELS[message.provider] || message.provider}
            </span>
          )}
          {message.retrievalMode && (
            <span className="text-slate-500">· {message.retrievalMode}</span>
          )}
          {Boolean(message.piiRedactedCount && message.piiRedactedCount > 0) && (
            <span className="text-amber-400">· {message.piiRedactedCount} PII masked</span>
          )}
          {message.groundedness && (
            <span
              className={
                message.groundedness.verdict === "HIGH"
                  ? "text-emerald-400"
                  : message.groundedness.verdict === "MEDIUM"
                  ? "text-amber-400"
                  : "text-rose-400"
              }
              title={`Numeric claims verified against retrieved sources (${message.groundedness.supportedNumbers}/${message.groundedness.checkedNumbers})`}
            >
              · Grounded {message.groundedness.score}%
            </span>
          )}
          {message.traceId && (
            <span className="text-slate-500">· {message.traceId}</span>
          )}
        </div>
      )}

      {/* Tool execution trace panel */}
      {showTraces && hasTraces && (
        <div className="bg-slate-950 border border-slate-800 rounded-xl p-3 space-y-2">
          <span className="text-[10px] font-mono uppercase text-slate-500 block">
            Backend Tool Execution Trace
          </span>
          {message.toolCalls!.map((tc, i) => (
            <div key={i} className="p-2.5 rounded-lg bg-slate-900 border border-slate-800 text-[11px] font-mono space-y-1">
              <div className="flex items-center justify-between gap-2">
                <span className="text-cyan-400 font-semibold">{tc.tool}</span>
                <span className={`tabular-nums ${
                  tc.status === "error"
                    ? "text-rose-400"
                    : tc.status === "warn"
                    ? "text-amber-400"
                    : "text-emerald-400"
                }`}>
                  {tc.status.toUpperCase()} · {tc.durationMs}ms
                </span>
              </div>
              <p className="text-slate-400 text-[10px] break-all">in: {tc.input}</p>
              <p className="text-slate-200 text-[11px] font-sans">{tc.outputSummary}</p>
            </div>
          ))}
        </div>
      )}

      {/* Grounded RAG sources panel */}
      {showSources && hasSources && (
        <div className="bg-slate-950 border border-slate-800 rounded-xl p-3 space-y-2">
          <span className="text-[10px] font-mono uppercase text-slate-500 block flex items-center gap-1.5">
            <BookOpen className="h-3 w-3 text-emerald-400" />
            Retrieved Hybrid RAG Citations
          </span>
          {message.sources!.map((src, i) => (
            <div key={i} className="p-2.5 rounded-lg bg-slate-900 border border-slate-800 space-y-1">
              <div className="flex items-center justify-between gap-2 text-[11px] font-mono">
                <span className="text-slate-200 font-semibold truncate">{src.title}</span>
                <span className="text-emerald-400 tabular-nums shrink-0">
                  {src.sourceType} · {(src.score * 100).toFixed(0)}%
                </span>
              </div>
              <p className="text-[11px] text-slate-400 leading-relaxed line-clamp-3">
                {src.snippet}
              </p>
            </div>
          ))}
        </div>
      )}

      {/* Proposed human-approved code patch card */}
      {patch && (
        <div className="bg-slate-950 border border-cyan-500/30 rounded-xl p-4 space-y-3">
          <div className="flex items-center justify-between gap-2 pb-2 border-b border-slate-800">
            <div className="flex items-center gap-2 text-xs font-semibold text-white">
              <Wrench className="h-4 w-4 text-cyan-400 shrink-0" />
              <span>Proposed Patch · {patch.stepName}</span>
            </div>
            <span className="text-[10px] font-mono text-slate-400 truncate">{patch.pipelineId}</span>
          </div>

          <p className="text-[11px] text-slate-300 leading-relaxed">{patch.explanation}</p>

          {patch.validation && (
            <div className="p-2.5 bg-slate-900 border border-slate-800 rounded-lg space-y-1 text-[11px] font-mono">
              <div className="flex justify-between">
                <span className="text-slate-400">Dry-Run Validation</span>
                <span className={patch.validation.valid ? "text-emerald-400 font-semibold" : "text-rose-400 font-semibold"}>
                  {patch.validation.valid ? "SAFE" : "BLOCKED"} · {patch.validation.safetyScore}%
                </span>
              </div>
              {patch.validation.checks.map((c, idx) => (
                <div key={idx} className="text-[10px] text-slate-400 flex justify-between gap-2">
                  <span>{c.name}</span>
                  <span className={c.status === "PASS" ? "text-emerald-400" : c.status === "WARN" ? "text-amber-400" : "text-rose-400"}>
                    {c.status}
                  </span>
                </div>
              ))}
            </div>
          )}

          <pre className="p-3 bg-slate-900 border border-slate-800 rounded-lg overflow-x-auto text-[10px] font-mono text-emerald-400 leading-relaxed max-h-[160px]">
            {patch.repairedCode}
          </pre>

          {isApplied ? (
            <div className="p-2.5 bg-emerald-500/10 border border-emerald-500/25 rounded-lg text-xs text-emerald-300 flex items-center gap-2 font-medium">
              <CheckCircle2 className="h-4 w-4 shrink-0" />
              Patch saved to pipeline and re-run triggered.
            </div>
          ) : (
            <button
              type="button"
              onClick={() => onApprovePatch(message.id, patch)}
              disabled={isApplying}
              className="w-full py-2 bg-cyan-500 hover:bg-cyan-400 disabled:opacity-50 text-slate-950 font-semibold text-xs rounded-lg flex items-center justify-center gap-1.5 cursor-pointer"
            >
              {isApplying ? (
                <>
                  <RefreshCw className="h-3.5 w-3.5 animate-spin" />
                  Applying Patch & Starting Run...
                </>
              ) : (
                <>
                  <Play className="h-3.5 w-3.5 fill-slate-950" />
                  Approve Patch & Re-run Pipeline
                </>
              )}
            </button>
          )}
        </div>
      )}
    </div>
  );
}

export default function ConversationalAIView({
  onRunPipeline,
  onRefreshData
}: ConversationalAIViewProps) {
  const [activeSubTab, setActiveSubTab] = useState<"assistant" | "swarm">("assistant");
  const [ragStats, setRagStats] = useState<RAGStats | null>(null);
  const [activeProvider, setActiveProvider] = useState<string>("local-rag-free");
  const [applyingPatchId, setApplyingPatchId] = useState<string | null>(null);
  const [appliedPatchIds, setAppliedPatchIds] = useState<Record<string, boolean>>({});
  const [patchError, setPatchError] = useState<string | null>(null);

  const [chatMessages, setChatMessages] = useState<AgentMessage[]>([
    {
      id: "init-copilot",
      role: "assistant",
      agentRole: "AI Copilot",
      content:
        "Hi! Ask me anything about your data tables, recent pipeline runs, errors, or fixes. I look up your real saved tables and documents first—so answers are based on your actual data, not guesses. Try one of the quick questions below to start."
    }
  ]);
  const [chatInput, setChatInput] = useState("");
  const [chatLoading, setChatLoading] = useState(false);
  const chatBottomRef = useRef<HTMLDivElement>(null);

  const [swarmMessages, setSwarmMessages] = useState<AgentMessage[]>([
    {
      id: "init-swarm",
      role: "assistant",
      agentRole: "Diagnostic Lead",
      content:
        "Pick a specialist on the left and ask a question. Each helper checks your actual runs, tables, or docs before replying—and can suggest a safe fix for you to approve."
    }
  ]);
  const [swarmInput, setSwarmInput] = useState("");
  const [swarmLoading, setSwarmLoading] = useState(false);
  const [activeSwarmAgent, setActiveSwarmAgent] = useState("Diagnostic Lead");
  const swarmBottomRef = useRef<HTMLDivElement>(null);

  const loadStats = () => {
    fetch("/api/rag/stats")
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (data) setRagStats(data);
      })
      .catch((err) => console.error("Failed to fetch RAG stats", err));

    fetch("/api/system-stats")
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (data?.activeAiProvider) setActiveProvider(data.activeAiProvider);
      })
      .catch(() => {});
  };

  useEffect(() => {
    loadStats();
  }, []);

  useEffect(() => {
    if (activeSubTab === "assistant") {
      chatBottomRef.current?.scrollIntoView({ behavior: "smooth" });
    }
  }, [chatMessages, chatLoading, activeSubTab]);

  useEffect(() => {
    if (activeSubTab === "swarm") {
      swarmBottomRef.current?.scrollIntoView({ behavior: "smooth" });
    }
  }, [swarmMessages, swarmLoading, activeSubTab]);

  const handleApprovePatch = async (msgId: string, patch: ProposedPatch) => {
    setApplyingPatchId(msgId);
    setPatchError(null);
    try {
      const res = await fetch("/api/repair", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          pipelineId: patch.pipelineId,
          stepId: patch.stepId,
          errorMessage: patch.errorMessage,
          repairedCodeOverride: patch.repairedCode,
          apply: true
        })
      });
      const data = await res.json();
      if (!data.success) {
        throw new Error(data.error || "Failed to apply patch.");
      }
      setAppliedPatchIds((prev) => ({ ...prev, [msgId]: true }));
      if (onRefreshData) onRefreshData();
      if (onRunPipeline) onRunPipeline(patch.pipelineId);
    } catch (err: any) {
      setPatchError(err?.message || "Failed to apply proposed patch.");
    } finally {
      setApplyingPatchId(null);
    }
  };

  const handleChatSend = async (textToSend?: string) => {
    const text = (textToSend ?? chatInput).trim();
    if (!text || chatLoading) return;
    if (!textToSend) setChatInput("");

    const userMsg: AgentMessage = {
      id: `u-${Date.now()}`,
      role: "user",
      content: text
    };
    const nextHistory = [...chatMessages, userMsg];
    setChatMessages(nextHistory);
    setChatLoading(true);
    setPatchError(null);

    try {
      const res = await fetch("/api/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          message: text,
          agentRole: "RAG Copilot",
          history: nextHistory.map((m) => ({ role: m.role, content: m.content }))
        })
      });
      const data = await res.json();
      if (data.provider) setActiveProvider(data.provider);
      setChatMessages([
        ...nextHistory,
        {
          id: `a-${Date.now()}`,
          role: "assistant",
          agentRole: data.agentRole || "RAG Copilot",
          provider: data.provider,
          retrievalMode: data.retrievalMode,
          piiRedactedCount: data.piiRedactedCount,
          content: data.response || data.error || "No response returned.",
          sources: data.sources,
          toolCalls: data.toolCalls,
          proposedPatch: data.proposedPatch,
          traceId: data.traceId,
          groundedness: data.groundedness
        }
      ]);
      loadStats();
    } catch (err: any) {
      setChatMessages([
        ...nextHistory,
        {
          id: `err-${Date.now()}`,
          role: "assistant",
          content: `Could not reach backend RAG service: ${err?.message || "network error"}`
        }
      ]);
    } finally {
      setChatLoading(false);
    }
  };

  const handleSwarmSend = async (textToSend?: string) => {
    const text = (textToSend ?? swarmInput).trim();
    if (!text || swarmLoading) return;
    if (!textToSend) setSwarmInput("");

    const userMsg: AgentMessage = {
      id: `su-${Date.now()}`,
      role: "user",
      content: text
    };
    const nextHistory = [...swarmMessages, userMsg];
    setSwarmMessages(nextHistory);
    setSwarmLoading(true);
    setPatchError(null);

    try {
      const res = await fetch("/api/agent/run", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          agentRole: activeSwarmAgent,
          query: text,
          history: nextHistory.map((m) => ({ role: m.role, content: m.content }))
        })
      });
      const data = await res.json();
      if (data.provider) setActiveProvider(data.provider);
      setSwarmMessages([
        ...nextHistory,
        {
          id: `sa-${Date.now()}`,
          role: "assistant",
          agentRole: data.agentRole || activeSwarmAgent,
          provider: data.provider,
          retrievalMode: data.retrievalMode,
          piiRedactedCount: data.piiRedactedCount,
          content: data.response || data.error || "No response returned.",
          sources: data.sources,
          toolCalls: data.toolCalls,
          proposedPatch: data.proposedPatch,
          traceId: data.traceId,
          groundedness: data.groundedness
        }
      ]);
      loadStats();
    } catch (err: any) {
      setSwarmMessages([
        ...nextHistory,
        {
          id: `serr-${Date.now()}`,
          role: "assistant",
          agentRole: activeSwarmAgent,
          content: `Could not reach agent coordinator: ${err?.message || "network error"}`
        }
      ]);
    } finally {
      setSwarmLoading(false);
    }
  };

  const assistantSuggestions = [
    "Summarize my Gold table revenue and row counts",
    "Why were rows quarantined in the latest run?",
    "Check for failed runs and propose a repair patch"
  ];

  const swarmSuggestions = [
    "Inspect latest run failures and generate a fix",
    "Audit null rates and deviceId schema drift",
    "How do I fix Delta concurrent append conflicts?"
  ];

  const breakdownSummary = ragStats?.breakdown
    ? Object.entries(ragStats.breakdown)
        .filter(([, count]) => Number(count) > 0)
        .map(([k, v]) => `${Number(v)} ${k.replace(/_/g, " ")}`)
        .join(" · ")
    : "";

  return (
    <div id="conversational-ai" className="space-y-6">
      {/* Header */}
      <div id="copilot-header" className="flex flex-col md:flex-row justify-between items-start md:items-center gap-4">
        <div>
          <h2 className="text-xl font-bold text-white tracking-tight">AI Copilot &amp; Helpers</h2>
          <p className="text-slate-400 text-xs mt-0.5 font-mono">
            {PROVIDER_LABELS[activeProvider] || activeProvider} · {ragStats?.totalDocs ?? 0} searchable docs
            {breakdownSummary ? ` (${breakdownSummary})` : ""}
          </p>
        </div>

        <div className="flex bg-slate-900 border border-slate-800 p-1 rounded-xl shrink-0">
          <button
            type="button"
            onClick={() => setActiveSubTab("assistant")}
            className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
              activeSubTab === "assistant"
                ? "bg-slate-800 text-white"
                : "text-slate-400 hover:text-white"
            }`}
          >
            Ask AI (RAG)
          </button>
          <button
            type="button"
            onClick={() => setActiveSubTab("swarm")}
            className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
              activeSubTab === "swarm"
                ? "bg-slate-800 text-white"
                : "text-slate-400 hover:text-white"
            }`}
          >
            Specialist Helpers
          </button>
        </div>
      </div>

      {/* Plain-English explainer of how RAG works */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
        <div className="p-3 bg-slate-900/70 border border-slate-800 rounded-xl">
          <span className="font-semibold text-cyan-400 block">1. Searches Your Real Data</span>
          <span className="text-[11px] text-slate-400 block mt-0.5">Reads your tables, run logs, and any notes you added in Automation &amp; Safety.</span>
        </div>
        <div className="p-3 bg-slate-900/70 border border-slate-800 rounded-xl">
          <span className="font-semibold text-amber-400 block">2. Protects Private Info</span>
          <span className="text-[11px] text-slate-400 block mt-0.5">Masks emails, phones, cards, and tokens before sending anything to an AI model.</span>
        </div>
        <div className="p-3 bg-slate-900/70 border border-slate-800 rounded-xl">
          <span className="font-semibold text-emerald-400 block">3. Answers or Suggests Fixes</span>
          <span className="text-[11px] text-slate-400 block mt-0.5">Shows its sources and lets you approve any code fix before it runs.</span>
        </div>
      </div>

      {patchError && (
        <div className="px-4 py-2.5 bg-rose-500/10 border border-rose-500/25 rounded-lg text-xs text-rose-300 flex items-center gap-2">
          <AlertTriangle className="h-4 w-4 shrink-0" />
          <span>{patchError}</span>
        </div>
      )}

      {/* TAB 1: RAG COPILOT */}
      {activeSubTab === "assistant" && (
        <div className="bg-slate-900 border border-slate-800 rounded-2xl flex flex-col h-[580px] overflow-hidden">
          <div className="bg-slate-950 px-5 py-3.5 border-b border-slate-800 flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Bot className="h-4 w-4 text-cyan-400 shrink-0" />
              <span className="text-xs font-semibold text-white font-mono uppercase tracking-wider">
                Smart Data Assistant (Hybrid RAG)
              </span>
            </div>
            <button
              type="button"
              onClick={loadStats}
              className="text-[11px] font-mono text-slate-400 hover:text-cyan-400 flex items-center gap-1 cursor-pointer"
            >
              <Search className="h-3 w-3" />
              {ragStats?.totalDocs ?? 0} docs indexed
            </button>
          </div>

          <div className="flex-1 overflow-y-auto p-5 space-y-5">
            {chatMessages.map((m) => (
              <div
                key={m.id}
                className={`flex items-start gap-3 ${
                  m.role === "user" ? "ml-auto flex-row-reverse max-w-[75%]" : "mr-auto max-w-[92%]"
                }`}
              >
                <div
                  className={`h-8 w-8 rounded-lg flex items-center justify-center border shrink-0 ${
                    m.role === "user"
                      ? "bg-cyan-500/10 border-cyan-500/20 text-cyan-400"
                      : "bg-slate-950 border-slate-800 text-cyan-400"
                  }`}
                >
                  {m.role === "user" ? <User className="h-4 w-4" /> : <Bot className="h-4 w-4" />}
                </div>

                <div className="space-y-2.5 min-w-0">
                  <div
                    className={`px-4 py-3 rounded-xl text-xs leading-relaxed ${
                      m.role === "user"
                        ? "bg-cyan-500 text-slate-950 font-semibold rounded-tr-none"
                        : "bg-slate-950 border border-slate-800 text-slate-200 rounded-tl-none"
                    }`}
                  >
                    {m.role === "assistant" ? <FormattedMessage content={m.content} /> : m.content}
                  </div>
                  {m.role === "assistant" && (
                    <TraceAndSources
                      message={m}
                      onApprovePatch={handleApprovePatch}
                      applyingPatchId={applyingPatchId}
                      appliedPatchIds={appliedPatchIds}
                    />
                  )}
                </div>
              </div>
            ))}

            {chatLoading && (
              <div className="flex items-start gap-3 mr-auto">
                <div className="h-8 w-8 rounded-lg bg-slate-950 border border-slate-800 flex items-center justify-center shrink-0">
                  <RefreshCw className="h-4 w-4 text-cyan-400 animate-spin" />
                </div>
                <div className="px-4 py-3 rounded-xl text-xs bg-slate-950 border border-slate-800 text-slate-400 font-mono">
                  Running RAG search, lake table inspection, and run diagnostics...
                </div>
              </div>
            )}
            <div ref={chatBottomRef} />
          </div>

          <div className="px-5 py-2.5 bg-slate-950/60 border-t border-slate-800 flex gap-2 overflow-x-auto">
            {assistantSuggestions.map((prompt) => (
              <button
                key={prompt}
                type="button"
                onClick={() => handleChatSend(prompt)}
                className="px-3 py-1 bg-slate-950 border border-slate-800 hover:border-slate-600 rounded-lg text-[11px] text-slate-300 hover:text-white font-mono whitespace-nowrap shrink-0 cursor-pointer flex items-center gap-1.5"
              >
                <Database className="h-3 w-3 text-cyan-400 shrink-0" />
                {prompt}
              </button>
            ))}
          </div>

          <div className="bg-slate-950 p-4 border-t border-slate-800 flex gap-2.5">
            <input
              type="text"
              value={chatInput}
              onChange={(e) => setChatInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") handleChatSend();
              }}
              placeholder="Ask about your Gold revenue, quarantined rows, failed runs, or PySpark fixes..."
              className="flex-1 bg-slate-900 border border-slate-800 text-slate-200 text-xs px-3.5 py-2.5 rounded-lg focus:outline-none focus:border-cyan-500"
            />
            <button
              type="button"
              onClick={() => handleChatSend()}
              disabled={chatLoading}
              className="px-4 py-2.5 bg-cyan-500 hover:bg-cyan-400 disabled:opacity-50 text-slate-950 rounded-lg transition-colors cursor-pointer"
              aria-label="Send message"
            >
              <Send className="h-4 w-4" />
            </button>
          </div>
        </div>
      )}

      {/* TAB 2: MULTI-AGENT SWARM */}
      {activeSubTab === "swarm" && (
        <div className="grid grid-cols-1 lg:grid-cols-4 gap-6 h-[580px]">
          <div className="bg-slate-900 border border-slate-800 rounded-xl p-4 space-y-3 overflow-y-auto">
            <span className="text-[11px] font-mono text-slate-400 block uppercase font-semibold tracking-wider">
              Select Agent Role
            </span>
            <div className="space-y-2.5">
              {TEAM_AGENTS.map((agent) => {
                const Icon = agent.icon;
                const isActive = activeSwarmAgent === agent.name;
                return (
                  <button
                    key={agent.name}
                    type="button"
                    onClick={() => setActiveSwarmAgent(agent.name)}
                    className={`w-full text-left p-3 rounded-lg border transition-colors cursor-pointer ${
                      isActive
                        ? "bg-slate-800 border-cyan-500/50 text-white"
                        : "bg-slate-950 border-slate-800 hover:border-slate-700 text-slate-300"
                    }`}
                  >
                    <div className="flex items-center gap-2">
                      <Icon className={`h-4 w-4 shrink-0 ${isActive ? "text-cyan-400" : "text-slate-500"}`} />
                      <span className="text-xs font-semibold">{agent.name}</span>
                    </div>
                    <p className="text-[11px] text-slate-400 mt-1.5 leading-relaxed font-sans">
                      {agent.desc}
                    </p>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="lg:col-span-3 bg-slate-900 border border-slate-800 rounded-xl flex flex-col h-full overflow-hidden">
            <div className="bg-slate-950 px-5 py-3.5 border-b border-slate-800 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Sparkles className="h-4 w-4 text-cyan-400 shrink-0" />
                <span className="text-xs font-semibold text-white font-mono uppercase">
                  {activeSwarmAgent}
                </span>
              </div>
              <span className="text-[11px] font-mono text-slate-400">
                {PROVIDER_LABELS[activeProvider] || activeProvider}
              </span>
            </div>

            <div className="flex-1 overflow-y-auto p-5 space-y-4">
              {swarmMessages.map((m) => (
                <div
                  key={m.id}
                  className={`flex flex-col ${
                    m.role === "user" ? "ml-auto items-end max-w-[75%]" : "mr-auto items-start max-w-[92%]"
                  }`}
                >
                  {m.agentRole && (
                    <span className="text-[10px] font-mono text-slate-400 mb-1 uppercase font-semibold">
                      {m.agentRole}
                    </span>
                  )}
                  <div
                    className={`px-4 py-3 rounded-xl text-xs leading-relaxed ${
                      m.role === "user"
                        ? "bg-cyan-500 text-slate-950 font-semibold rounded-tr-none"
                        : "bg-slate-950 border border-slate-800 text-slate-200 rounded-tl-none"
                    }`}
                  >
                    {m.role === "assistant" ? <FormattedMessage content={m.content} /> : m.content}
                  </div>
                  {m.role === "assistant" && (
                    <div className="mt-2 w-full">
                      <TraceAndSources
                        message={m}
                        onApprovePatch={handleApprovePatch}
                        applyingPatchId={applyingPatchId}
                        appliedPatchIds={appliedPatchIds}
                      />
                    </div>
                  )}
                </div>
              ))}

              {swarmLoading && (
                <div className="flex flex-col items-start max-w-[80%]">
                  <span className="text-[10px] font-mono text-slate-400 mb-1 uppercase">
                    {activeSwarmAgent}
                  </span>
                  <div className="px-4 py-3 rounded-xl text-xs bg-slate-950 border border-slate-800 text-slate-400 font-mono flex items-center gap-2">
                    <RefreshCw className="h-3.5 w-3.5 animate-spin text-cyan-400" />
                    Executing agent tools and retrieving local context...
                  </div>
                </div>
              )}
              <div ref={swarmBottomRef} />
            </div>

            <div className="px-5 py-2.5 bg-slate-950/60 border-t border-slate-800 flex gap-2 overflow-x-auto">
              {swarmSuggestions.map((prompt) => (
                <button
                  key={prompt}
                  type="button"
                  onClick={() => handleSwarmSend(prompt)}
                  className="px-3 py-1 bg-slate-950 border border-slate-800 hover:border-slate-600 rounded-lg text-[11px] text-slate-300 hover:text-white font-mono whitespace-nowrap shrink-0 cursor-pointer"
                >
                  {prompt}
                </button>
              ))}
            </div>

            <div className="bg-slate-950 p-4 border-t border-slate-800 flex gap-2.5">
              <input
                type="text"
                value={swarmInput}
                onChange={(e) => setSwarmInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") handleSwarmSend();
                }}
                placeholder={`Ask ${activeSwarmAgent} to diagnose, audit, or optimize...`}
                className="flex-1 bg-slate-900 border border-slate-800 text-slate-200 text-xs px-3.5 py-2.5 rounded-lg focus:outline-none focus:border-cyan-500"
              />
              <button
                type="button"
                onClick={() => handleSwarmSend()}
                disabled={swarmLoading}
                className="px-4 py-2.5 bg-cyan-500 hover:bg-cyan-400 disabled:opacity-50 text-slate-950 rounded-lg transition-colors cursor-pointer"
                aria-label="Send agent request"
              >
                <Send className="h-4 w-4" />
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
