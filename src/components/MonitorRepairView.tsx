import React, { useState, useEffect } from "react";
import { 
  Play, 
  RotateCcw, 
  CheckCircle2, 
  XCircle, 
  AlertTriangle, 
  Clock, 
  Terminal, 
  Sparkles, 
  Activity, 
  Cpu, 
  ChevronRight,
  ArrowRight,
  Database
} from "lucide-react";
import { Pipeline, PipelineRun, StepRun, ExecutionLog } from "../types";
import MedallionFlowCanvas from "./MedallionFlowCanvas";

function getDetailedDiagnostic(errorMessage: string) {
  const err = (errorMessage || "").toLowerCase();
  if (err.includes("concurrent") || err.includes("append") || err.includes("conflict")) {
    return {
      errorClass: "Delta Concurrent Transaction Append Exception",
      whatHappened: "Multiple parallel spark streaming nodes or scheduled tasks attempted to commit writes to the same Delta storage partitioning directory simultaneously, triggering conflict errors.",
      howResolved: "Inject an exponential-backoff retry loop. Upstream writer threads will wait, yield execution, and safely sequence write commits.",
      severity: "CRITICAL"
    };
  } else if (err.includes("deviceid") || err.includes("schema") || err.includes("column")) {
    return {
      errorClass: "Unity Catalog Schema Drift Anomaly",
      whatHappened: "The incoming dataset payload contains 'deviceId' columns in camelCase format, violating the strict snake_case schema ('device_id') registered in Unity Catalog.",
      howResolved: "Apply a programmatic schema mapping layer to cast and project camelCase column labels onto valid target database fields automatically.",
      severity: "HIGH"
    };
  } else if (err.includes("outofmemory") || err.includes("oom") || err.includes("memory")) {
    return {
      errorClass: "JVM Executor Memory Limit OutOfMemoryError",
      whatHappened: "Data partitioning skew led to high-volume partitions accumulating on a single worker node, exceeding JVM memory limits during shuffle join.",
      howResolved: "Configure Adaptive Query Execution (AQE) to dynamically coalesce partitions, balance data sizes, and throttle memory allocation boundaries.",
      severity: "CRITICAL"
    };
  } else if (err.includes("assert") || err.includes("reconciliation") || err.includes("check")) {
    return {
      errorClass: "Governance Data Quality Constraint Violation",
      whatHappened: "A strict data validation check (null fields or duplicate records) failed because row quality fell below required service levels.",
      howResolved: "Configure warning logging for failed assertions and resume execution, routing records to quarantined storage folders.",
      severity: "WARNING"
    };
  } else {
    return {
      errorClass: "PySpark Exception / Runtime Anomaly",
      whatHappened: "The Spark session threw an unhandled runtime error during processing. A system assertion or schema mismatch was encountered.",
      howResolved: "Wrap raw transformations with safe try-except statements, capture active transaction states, and log clean diagnostic results.",
      severity: "HIGH"
    };
  }
}

interface MonitorRepairViewProps {
  pipelines: Pipeline[];
  runs: PipelineRun[];
  activeRunId: string | null;
  onRunPipeline: (pipelineId: string, resumeRunId?: string) => void;
  onRefreshRuns: () => void;
  onNavigateToLake?: () => void;
}

export default function MonitorRepairView({ 
  pipelines, 
  runs, 
  activeRunId, 
  onRunPipeline, 
  onRefreshRuns,
  onNavigateToLake
}: MonitorRepairViewProps) {
  const [selectedRunId, setSelectedRunId] = useState<string | null>(activeRunId);
  const [selectedStepId, setSelectedStepId] = useState<string | null>(null);
  const [stepLogs, setStepLogs] = useState<ExecutionLog[]>([]);
  const [repairing, setRepairing] = useState(false);
  const [repairResult, setRepairResult] = useState<{ repairedCode: string; explanation: string } | null>(null);

  // Auto-refresh runs during execution
  useEffect(() => {
    if (activeRunId) {
      setSelectedRunId(activeRunId);
    }
  }, [activeRunId]);

  const currentRun = runs.find(r => r.id === (selectedRunId || (runs.length > 0 ? runs[runs.length - 1].id : null)));
  const currentPipeline = currentRun ? pipelines.find(p => p.id === currentRun.pipeline_id) : null;

  // Fetch step logs for selected run
  useEffect(() => {
    if (currentRun) {
      fetch(`/api/logs/${currentRun.id}`)
        .then(res => res.json())
        .then((data: ExecutionLog[]) => {
          setStepLogs(data);
        })
        .catch(err => console.error("Error fetching logs", err));
    }
  }, [currentRun, runs]);

  const handleTriggerRun = () => {
    if (currentPipeline) {
      onRunPipeline(currentPipeline.id);
    }
  };

  const handleResumeRun = () => {
    if (currentPipeline && currentRun) {
      onRunPipeline(currentPipeline.id, currentRun.id);
      setRepairResult(null);
    }
  };

  const handleAutoRepair = async () => {
    if (!currentRun || !currentPipeline) return;
    const failedStepRun = currentRun.step_runs.find(sr => sr.status === "FAILED");
    if (!failedStepRun) return;

    setRepairing(true);
    setRepairResult(null);

    try {
      const res = await fetch("/api/repair", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          pipelineId: currentPipeline.id,
          stepId: failedStepRun.step_id,
          errorMessage: failedStepRun.error_message || ""
        })
      });
      const data = await res.json();
      if (data.success) {
        setRepairResult({
          repairedCode: data.repairedCode,
          explanation: data.explanation
        });
      }
    } catch (err) {
      console.error(err);
    } finally {
      setRepairing(false);
    }
  };

  const filteredLogs = selectedStepId 
    ? stepLogs.filter(l => l.step_id === selectedStepId || l.step_id === "-")
    : stepLogs;

  const failedStepRun = currentRun?.step_runs.find(sr => sr.status === "FAILED");
  const failedPipelineStep = failedStepRun && currentPipeline 
    ? currentPipeline.steps.find(s => s.id === failedStepRun.step_id)
    : null;

  return (
    <div id="monitor-repair-view" className="space-y-6">
      {/* Header */}
      <div id="monitor-header" className="flex flex-col md:flex-row justify-between items-start md:items-center gap-4">
        <div>
          <h2 className="text-xl font-bold text-white tracking-tight font-sans">Active Pipeline Telemetry & Live Repair</h2>
          <p className="text-slate-400 text-xs mt-0.5">Step-level checkpointing, DAG execution timeline, and autonomous LLM diagnostic repair.</p>
        </div>
        
        <div className="flex items-center gap-3">
          <select 
            value={selectedRunId || ""}
            onChange={(e) => setSelectedRunId(e.target.value)}
            className="px-3 py-1.5 bg-slate-900 border border-slate-800 rounded-lg text-xs text-slate-300 font-mono focus:outline-none"
          >
            <option value="" disabled>Select Execution Run...</option>
            {[...runs].reverse().map(r => (
              <option key={r.id} value={r.id}>{r.id} ({r.pipeline_name})</option>
            ))}
          </select>

          <button 
            onClick={onRefreshRuns}
            className="p-1.5 bg-slate-900 border border-slate-800 text-slate-400 hover:text-white rounded-lg transition-all"
            title="Refresh runs"
          >
            <RotateCcw className="h-4 w-4" />
          </button>

          {onNavigateToLake && (
            <button
              type="button"
              onClick={onNavigateToLake}
              className="px-3 py-1.5 bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-100 font-medium text-xs rounded-lg flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Database className="h-3.5 w-3.5 text-emerald-400" />
              Open Data Lake
            </button>
          )}

          {currentPipeline && (
            <button 
              type="button"
              onClick={handleTriggerRun}
              className="px-3 py-1.5 bg-cyan-500 hover:bg-cyan-400 text-slate-950 font-semibold text-xs rounded-lg flex items-center gap-1 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Play className="h-3.5 w-3.5 fill-slate-950" /> Run Pipeline
            </button>
          )}
        </div>
      </div>

      {currentRun ? (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          {/* Left Column: DAG Stages and Details */}
          <div className="lg:col-span-2 space-y-6">
            {/* Animated Medallion DAG Execution Flow */}
            <MedallionFlowCanvas
              title="Live Pipeline Data Flow"
              subtitle={`Target engine: ${currentRun.execution_backend}`}
              steps={currentRun.step_runs.map((sr) => {
                const stepMeta = currentPipeline?.steps.find(s => s.id === sr.step_id);
                return {
                  id: sr.step_id,
                  name: stepMeta?.name || "Pipeline Step",
                  stage: stepMeta?.stage || "Silver",
                  stepType: stepMeta?.stepType || "transform",
                  status: sr.status,
                  rowsProcessed: sr.rows_processed,
                  errorMessage: sr.error_message
                };
              })}
              selectedStepId={selectedStepId}
              onSelectStep={(stepId) => setSelectedStepId(stepId === selectedStepId ? null : stepId)}
              totalRowsBaseline={currentRun.rows_read || currentPipeline?.datasetProfile?.row_count || 120}
              autoPlay={true}
            />

            {/* Real step-level data lake metrics summary */}
            {(() => {
              const metrics = currentRun.step_runs
                .map((sr) => sr.execution_details?.metrics)
                .find((m) => m && typeof m === "object");
              if (!metrics) return null;
              return (
                <div className="bg-slate-900 border border-slate-800 rounded-xl p-4 flex flex-col sm:flex-row justify-between items-start sm:items-center gap-3">
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 text-xs font-mono tabular-nums flex-1">
                    <div>
                      <span className="text-[10px] text-slate-500 uppercase block">Dupes Removed</span>
                      <span className="text-rose-400 font-semibold">{(metrics.duplicatesRemoved ?? 0).toLocaleString()}</span>
                    </div>
                    <div>
                      <span className="text-[10px] text-slate-500 uppercase block">Null Quarantined</span>
                      <span className="text-amber-400 font-semibold">{(metrics.nullsQuarantined ?? 0).toLocaleString()}</span>
                    </div>
                    <div>
                      <span className="text-[10px] text-slate-500 uppercase block">Drift Normalized</span>
                      <span className="text-cyan-400 font-semibold">{(metrics.schemaDriftFixed ?? 0).toLocaleString()}</span>
                    </div>
                    <div>
                      <span className="text-[10px] text-slate-500 uppercase block">Gold Groups</span>
                      <span className="text-emerald-400 font-semibold">{(metrics.goldGroups ?? 0).toLocaleString()}</span>
                    </div>
                  </div>
                  {onNavigateToLake && currentRun.status === "COMPLETED" && (
                    <button
                      type="button"
                      onClick={onNavigateToLake}
                      className="px-3 py-1.5 bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/30 text-emerald-300 text-xs font-medium rounded-lg flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      <Database className="h-3.5 w-3.5" />
                      View Output Tables
                    </button>
                  )}
                </div>
              );
            })()}

            {/* Step-filtered console log output */}
            <div className="bg-slate-950 border border-slate-850 rounded-xl p-5 font-mono text-xs text-slate-300 flex flex-col h-[350px]">
              <div className="flex justify-between items-center pb-3 border-b border-slate-850 mb-3 text-slate-400">
                <span className="flex items-center gap-2">
                  <Terminal className="h-4 w-4 text-cyan-400" />
                  LOG CONSOLE: {selectedStepId ? `Filtered on ${currentPipeline?.steps.find(s => s.id === selectedStepId)?.name}` : "All Steps Timeline"}
                </span>
                {selectedStepId && (
                  <button 
                    onClick={() => setSelectedStepId(null)}
                    className="text-[10px] hover:text-white bg-slate-900 border border-slate-800 px-2 py-0.5 rounded"
                  >
                    Clear Filter
                  </button>
                )}
              </div>
              
              <div className="flex-1 overflow-y-auto space-y-2 pr-2">
                {filteredLogs.length === 0 ? (
                  <span className="text-slate-500">Retrieving executor cluster buffer...</span>
                ) : (
                  filteredLogs.map((log, idx) => (
                    <div key={idx} className="leading-relaxed">
                      <span className="text-slate-500">[{new Date(log.timestamp).toLocaleTimeString()}]</span>{" "}
                      <span className={`font-semibold ${
                        log.level === "ERROR" ? "text-rose-400" : (log.level === "WARN" ? "text-amber-400" : "text-cyan-400")
                      }`}>
                        {log.level}
                      </span>{" "}
                      {log.step_id !== "-" && (
                        <span className="text-slate-400">[{currentPipeline?.steps.find(s => s.id === log.step_id)?.name || log.step_id}]</span>
                      )}{" "}
                      <span className="text-slate-200">{log.message}</span>
                    </div>
                  ))
                )}
              </div>
            </div>
          </div>

          {/* Right Column: AI Diagnoses & Repair Hub */}
          <div className="space-y-6">
            {/* If there is a failed step, show the Diagnostic banner */}
            {failedStepRun && failedPipelineStep ? (
              <div className="bg-rose-500/5 border border-rose-500/20 rounded-xl p-5 space-y-4">
                <div className="flex items-start gap-3">
                  <AlertTriangle className="h-5 w-5 text-rose-400 mt-0.5 shrink-0" />
                  <div>
                    <h3 className="text-sm font-bold text-white">Execution Interrupted</h3>
                    <p className="text-xs text-rose-300 mt-1 leading-relaxed">
                      DataDoctor's autonomous pipeline guard interrupted step <span className="font-semibold text-white">'{failedPipelineStep.name}'</span>. 
                      An active exception was intercepted in your Databricks Workspace environment.
                    </p>
                  </div>
                </div>

                {/* Rich Detailed Diagnostic Breakdown */}
                {(() => {
                  const diagnostic = getDetailedDiagnostic(failedStepRun.error_message || "");
                  return (
                    <div className="space-y-3 bg-slate-950 border border-slate-850 p-4 rounded-xl">
                      <div className="flex items-center justify-between">
                        <span className="text-[10px] font-mono text-rose-400 font-bold uppercase tracking-wider bg-rose-500/10 px-2 py-0.5 rounded border border-rose-500/20">
                          {diagnostic.errorClass}
                        </span>
                        <span className="text-[9px] font-mono text-slate-500 font-semibold uppercase">
                          SEVERITY: {diagnostic.severity}
                        </span>
                      </div>
                      
                      <div className="space-y-1">
                        <span className="text-[9px] font-mono font-semibold text-slate-400 uppercase block">What Happened:</span>
                        <p className="text-xs text-slate-300 leading-relaxed font-sans">{diagnostic.whatHappened}</p>
                      </div>

                      <div className="space-y-1 pt-2 border-t border-slate-900/50">
                        <span className="text-[9px] font-mono font-semibold text-cyan-400 uppercase block">How It Is Resolved:</span>
                        <p className="text-xs text-slate-300 leading-relaxed font-sans">{diagnostic.howResolved}</p>
                      </div>
                    </div>
                  );
                })()}

                <div className="space-y-1">
                  <span className="text-[9px] font-mono text-slate-400 uppercase block">Raw Workspace Log Stack Trace:</span>
                  <div className="p-3 bg-slate-950 rounded-lg border border-slate-850 max-h-[100px] overflow-y-auto font-mono text-[10px] text-rose-400 leading-relaxed">
                    {failedStepRun.error_message}
                  </div>
                </div>

                {!repairResult ? (
                  <button 
                    onClick={handleAutoRepair}
                    disabled={repairing}
                    className="w-full py-2.5 bg-rose-500 hover:bg-rose-600 text-white font-bold text-xs rounded-lg flex items-center justify-center gap-2 transition-all shadow-lg shadow-rose-950/20"
                  >
                    <Cpu className={`h-4 w-4 ${repairing ? "animate-spin" : ""}`} />
                    {repairing ? "AI Agent Diagnostics Active..." : "One-Click AI Auto Repair"}
                  </button>
                ) : null}
              </div>
            ) : (
              <div className="bg-slate-900 border border-slate-800 rounded-xl p-5 text-center py-10 space-y-3">
                <div className="h-10 w-10 mx-auto rounded-lg bg-cyan-500/5 border border-cyan-500/10 flex items-center justify-center">
                  <CheckCircle2 className="h-5 w-5 text-cyan-400" />
                </div>
                <div>
                  <h4 className="text-xs font-semibold text-white">Pipeline Guard Secure</h4>
                  <p className="text-[11px] text-slate-400 mt-1 leading-relaxed">No active exception drift. All stages checkpointed and green.</p>
                </div>
              </div>
            )}

            {/* AI Auto Repair Results modal/card inline */}
            {repairResult && failedPipelineStep && (
              <div className="bg-cyan-500/5 border border-cyan-500/20 rounded-xl p-5 space-y-4">
                <div className="flex items-center gap-2 pb-2 border-b border-cyan-500/10">
                  <Sparkles className="h-4 w-4 text-cyan-400" />
                  <h3 className="text-sm font-bold text-white">AI Diagnostic & Repaired Patch</h3>
                </div>

                <div className="space-y-1">
                  <span className="text-[10px] font-mono text-cyan-400 block uppercase font-bold">Isolated Root Cause</span>
                  <p className="text-xs text-slate-200 leading-relaxed bg-slate-950 border border-slate-850 p-3.5 rounded-lg font-sans">
                    {getDetailedDiagnostic(failedStepRun.error_message || "").whatHappened}
                  </p>
                </div>

                <div className="space-y-1">
                  <span className="text-[10px] font-mono text-cyan-400 block uppercase font-bold">Applied Healing Resolution</span>
                  <p className="text-xs text-slate-300 leading-relaxed bg-slate-950/80 border border-slate-850/60 p-3.5 rounded-lg font-sans italic">
                    {repairResult.explanation}
                  </p>
                </div>

                <div className="space-y-1.5">
                  <span className="text-[10px] font-mono text-slate-400 block uppercase font-bold">Repaired PySpark Delta Block</span>
                  <pre className="p-3 bg-slate-950 rounded-lg border border-slate-850 overflow-x-auto text-[10px] font-mono text-emerald-400 leading-relaxed max-h-[180px]">
                    {repairResult.repairedCode}
                  </pre>
                </div>

                <div className="p-3 bg-cyan-500/5 border border-cyan-500/10 rounded-lg text-xs text-slate-300 leading-relaxed flex items-start gap-2">
                  <Clock className="h-4 w-4 text-cyan-400 shrink-0 mt-0.5" />
                  <div>
                    <span className="font-semibold text-white block">Step-Level Checkpointing Enabled</span>
                    Resuming will skip all successfully completed stages (avoiding expensive re-runs) and resume directly from Bronze checkpoint.
                  </div>
                </div>

                <button 
                  onClick={handleResumeRun}
                  className="w-full py-2.5 bg-cyan-500 hover:bg-cyan-600 text-slate-950 font-bold text-xs rounded-lg flex items-center justify-center gap-2 transition-all shadow-lg"
                >
                  <ArrowRight className="h-4 w-4" /> Apply & Resume Pipeline
                </button>
              </div>
            )}
          </div>
        </div>
      ) : (
        <div className="bg-slate-900 border border-slate-800 rounded-xl p-12 text-center text-slate-500 space-y-2">
          <p className="text-sm">No pipeline run selected.</p>
          <p className="text-xs">Publish a pipeline in the builder or click run to trigger.</p>
        </div>
      )}
    </div>
  );
}
