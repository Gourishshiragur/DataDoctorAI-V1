import React, { useState, useEffect, useMemo } from "react";
import {
  Play,
  Pause,
  RotateCcw,
  CheckCircle2,
  XCircle,
  Clock,
  Activity,
  Database,
  Layers,
  Sparkles,
  ShieldAlert,
  ChevronRight
} from "lucide-react";

export type FlowStepStatus = "PENDING" | "RUNNING" | "COMPLETED" | "FAILED" | "SKIPPED";

export interface FlowStepItem {
  id: string;
  name: string;
  stage: "Bronze" | "Silver" | "Gold" | "Custom";
  stepType: "source" | "transform" | "sink";
  status: FlowStepStatus;
  rowsProcessed?: number;
  errorMessage?: string;
}

interface MedallionFlowCanvasProps {
  title: string;
  subtitle?: string;
  steps: FlowStepItem[];
  selectedStepId?: string | null;
  onSelectStep?: (stepId: string) => void;
  totalRowsBaseline?: number;
  autoPlay?: boolean;
  compact?: boolean;
  headerAction?: React.ReactNode;
}

function getStageTheme(stage: FlowStepItem["stage"]) {
  switch (stage) {
    case "Bronze":
      return {
        label: "Source · Bronze",
        shortLabel: "Bronze",
        hex: "#f59e0b",
        text: "text-amber-400",
        borderActive: "border-amber-500/60",
        surfaceActive: "bg-amber-500/10",
        halo: "border-amber-400/50",
        icon: Database
      };
    case "Silver":
      return {
        label: "Target · Silver",
        shortLabel: "Silver",
        hex: "#06b6d4",
        text: "text-cyan-400",
        borderActive: "border-cyan-500/60",
        surfaceActive: "bg-cyan-500/10",
        halo: "border-cyan-400/50",
        icon: Layers
      };
    case "Gold":
      return {
        label: "Curated · Gold",
        shortLabel: "Gold",
        hex: "#eab308",
        text: "text-yellow-300",
        borderActive: "border-yellow-500/60",
        surfaceActive: "bg-yellow-500/10",
        halo: "border-yellow-400/50",
        icon: Sparkles
      };
    default:
      return {
        label: "Stage · Custom",
        shortLabel: "Custom",
        hex: "#94a3b8",
        text: "text-slate-300",
        borderActive: "border-slate-500/60",
        surfaceActive: "bg-slate-800/70",
        halo: "border-slate-400/40",
        icon: Layers
      };
  }
}

function getConduitLabel(fromStep: FlowStepItem, toStep: FlowStepItem) {
  if (fromStep.stage === "Bronze" && toStep.stage === "Silver") {
    return "Ingest · Validate";
  }
  if (fromStep.stage === "Silver" && toStep.stage === "Gold") {
    return "Delta Merge · Aggregate";
  }
  if (fromStep.stepType === "source") {
    return "Extract Stream";
  }
  if (toStep.stepType === "sink") {
    return "Commit Write";
  }
  return "Transform Batch";
}

function getEstimatedRowsForIndex(
  step: FlowStepItem,
  index: number,
  totalSteps: number,
  baseline: number
) {
  if (step.rowsProcessed && step.rowsProcessed > 0) {
    return step.rowsProcessed;
  }
  if (baseline <= 0) return 0;
  // Reflect realistic cleansing drop between Bronze -> Silver -> Gold in preview
  if (index === 0) return baseline;
  if (index === totalSteps - 1) return Math.round(baseline * 0.962);
  return Math.round(baseline * 0.978);
}

export default function MedallionFlowCanvas({
  title,
  subtitle,
  steps,
  selectedStepId,
  onSelectStep,
  totalRowsBaseline = 14363,
  autoPlay = true,
  compact = false,
  headerAction
}: MedallionFlowCanvasProps) {
  const [isPlaying, setIsPlaying] = useState(autoPlay);
  // replayIndex: null means natural mode; number means active replay stage 0..steps.length
  const [replayStage, setReplayStage] = useState<number | null>(null);
  const [replayProgress, setReplayProgress] = useState(0);

  const hasLiveRun = useMemo(
    () => steps.some((s) => s.status === "RUNNING"),
    [steps]
  );

  // Sync play state when a live backend run starts
  useEffect(() => {
    if (hasLiveRun) {
      setIsPlaying(true);
      setReplayStage(null);
    }
  }, [hasLiveRun]);

  // Step-by-step replay choreography (Source -> Silver -> Gold)
  useEffect(() => {
    if (replayStage === null) return;
    if (replayStage >= steps.length) {
      const doneTimer = setTimeout(() => {
        setReplayStage(null);
        setReplayProgress(1);
      }, 900);
      return () => clearTimeout(doneTimer);
    }

    setReplayProgress(0);
    const startTime = Date.now();
    const duration = 1450;

    const frame = setInterval(() => {
      const elapsed = Date.now() - startTime;
      const pct = Math.min(1, elapsed / duration);
      setReplayProgress(pct);
      if (pct >= 1) {
        clearInterval(frame);
        setReplayStage((prev) => (prev !== null ? prev + 1 : null));
      }
    }, 40);

    return () => clearInterval(frame);
  }, [replayStage, steps.length]);

  const handleReplay = () => {
    setIsPlaying(true);
    setReplayStage(0);
    setReplayProgress(0);
  };

  const handleTogglePlay = () => {
    if (replayStage !== null) {
      setReplayStage(null);
      setIsPlaying(false);
    } else {
      setIsPlaying((prev) => !prev);
    }
  };

  // Compute effective display status and row counter for each step
  const computedSteps = useMemo(() => {
    return steps.map((step, index) => {
      const targetRows = getEstimatedRowsForIndex(
        step,
        index,
        steps.length,
        totalRowsBaseline
      );

      if (replayStage !== null) {
        if (index < replayStage) {
          return {
            ...step,
            effectiveStatus: "COMPLETED" as FlowStepStatus,
            displayRows: targetRows,
            stagePct: 100
          };
        }
        if (index === replayStage) {
          return {
            ...step,
            effectiveStatus: "RUNNING" as FlowStepStatus,
            displayRows: Math.round(targetRows * replayProgress),
            stagePct: Math.round(replayProgress * 100)
          };
        }
        return {
          ...step,
          effectiveStatus: "PENDING" as FlowStepStatus,
          displayRows: 0,
          stagePct: 0
        };
      }

      return {
        ...step,
        effectiveStatus: step.status,
        displayRows:
          step.status === "PENDING" || step.status === "SKIPPED"
            ? 0
            : targetRows,
        stagePct: step.status === "COMPLETED" ? 100 : step.status === "RUNNING" ? 68 : 0
      };
    });
  }, [steps, replayStage, replayProgress, totalRowsBaseline]);

  return (
    <div className="bg-slate-900 border border-slate-800 rounded-xl p-5 space-y-4">
      {/* Header Row */}
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-3 pb-3 border-b border-slate-800/80">
        <div className="min-w-0">
          <h3 className="text-sm font-semibold text-white tracking-tight">
            {title}
          </h3>
          {subtitle && (
            <p className="text-xs text-slate-400 mt-0.5 truncate">{subtitle}</p>
          )}
        </div>

        <div className="flex items-center gap-2 shrink-0 flex-wrap">
          <button
            type="button"
            onClick={handleTogglePlay}
            className="px-3 py-1.5 bg-slate-950 border border-slate-800 hover:border-slate-700 text-slate-200 rounded-lg text-xs font-medium flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            {isPlaying || replayStage !== null ? (
              <>
                <Pause className="h-3.5 w-3.5 text-cyan-400" />
                Pause Flow
              </>
            ) : (
              <>
                <Play className="h-3.5 w-3.5 text-cyan-400" />
                Resume Flow
              </>
            )}
          </button>

          <button
            type="button"
            onClick={handleReplay}
            className="px-3 py-1.5 bg-slate-950 border border-slate-800 hover:border-slate-700 text-slate-200 rounded-lg text-xs font-medium flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <RotateCcw className="h-3.5 w-3.5 text-amber-400" />
            {replayStage !== null ? "Replaying..." : "Replay Transfer"}
          </button>

          {headerAction}
        </div>
      </div>

      {/* Stage Legend / Flow Summary Line (unboxed text metadata) */}
      {!compact && (
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-400">
          <div className="flex items-center gap-2 flex-wrap">
            <span>{computedSteps.length} stages</span>
            <span aria-hidden="true">·</span>
            <span className="font-mono tabular-nums text-slate-300">
              {totalRowsBaseline.toLocaleString()} source rows
            </span>
            <span aria-hidden="true">·</span>
            <span>
              {replayStage !== null
                ? `Replaying stage ${Math.min(replayStage + 1, computedSteps.length)} of ${computedSteps.length}`
                : hasLiveRun
                ? "Live execution streaming"
                : isPlaying
                ? "Animated flow active"
                : "Flow paused"}
            </span>
          </div>
          <div className="flex items-center gap-3 text-xs text-slate-400">
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2 w-2 rounded-full bg-amber-500" aria-hidden="true" />
              Bronze
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2 w-2 rounded-full bg-cyan-500" aria-hidden="true" />
              Silver
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2 w-2 rounded-full bg-yellow-400" aria-hidden="true" />
              Gold
            </span>
          </div>
        </div>
      )}

      {/* Main Flow Track */}
      <div className="rounded-xl bg-slate-950/70 border border-slate-800/80 px-4 py-6 overflow-x-auto">
        <div className="flex flex-col lg:flex-row items-stretch lg:items-center justify-between gap-3 lg:gap-0 min-w-0">
          {computedSteps.map((step, index) => {
            const theme = getStageTheme(step.stage);
            const StageIcon = theme.icon;
            const isLast = index === computedSteps.length - 1;
            const isSelected = selectedStepId === step.id;
            const nextStep = !isLast ? computedSteps[index + 1] : null;
            const nextTheme = nextStep ? getStageTheme(nextStep.stage) : null;

            const isRunning = step.effectiveStatus === "RUNNING";
            const isFailed = step.effectiveStatus === "FAILED";
            const isCompleted = step.effectiveStatus === "COMPLETED";
            const isSkipped = step.effectiveStatus === "SKIPPED";

            // Determine conduit state between step -> nextStep
            const conduitFailed =
              nextStep?.effectiveStatus === "FAILED" || isFailed;
            const conduitIdle =
              isSkipped ||
              step.effectiveStatus === "PENDING" ||
              nextStep?.effectiveStatus === "SKIPPED";
            const conduitActive =
              isPlaying &&
              !isFailed &&
              !isSkipped &&
              (replayStage !== null
                ? index <= replayStage
                : nextStep?.effectiveStatus !== "SKIPPED");
            const conduitFast =
              conduitActive &&
              (isRunning ||
                nextStep?.effectiveStatus === "RUNNING" ||
                (replayStage !== null && index === replayStage));

            const gradId = `medallion-grad-${step.id}-${index}`;
            const glowId = `medallion-glow-${step.id}-${index}`;

            return (
              <React.Fragment key={step.id}>
                {/* Stage Node */}
                <button
                  type="button"
                  onClick={() => onSelectStep?.(step.id)}
                  className={`relative text-left rounded-xl border transition-all duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-400 shrink-0 ${
                    compact ? "lg:w-52 p-3.5" : "lg:w-56 p-4"
                  } w-full ${
                    onSelectStep ? "cursor-pointer" : "cursor-default"
                  } ${
                    isSelected
                      ? `${theme.surfaceActive} ${theme.borderActive} ring-1 ring-white/10`
                      : isFailed
                      ? "bg-rose-500/10 border-rose-500/50"
                      : isRunning
                      ? `${theme.surfaceActive} ${theme.borderActive}`
                      : "bg-slate-900/90 border-slate-800 hover:border-slate-700"
                  }`}
                >
                  {/* Active Processing Halo */}
                  {isRunning && (
                    <span
                      aria-hidden="true"
                      className={`medallion-stage-halo pointer-events-none absolute inset-0 rounded-xl border-2 ${theme.halo}`}
                    />
                  )}

                  {/* Top Stage Label */}
                  <div className="flex items-center justify-between gap-2">
                    <span className={`text-xs font-medium inline-flex items-center gap-1.5 whitespace-nowrap ${theme.text}`}>
                      <StageIcon className="h-3.5 w-3.5 shrink-0" />
                      {theme.label}
                    </span>
                    <span className="text-[11px] text-slate-500 font-mono tabular-nums">
                      0{index + 1}
                    </span>
                  </div>

                  {/* Step Name */}
                  <div className="text-sm font-semibold text-white mt-2 truncate" title={step.name}>
                    {step.name}
                  </div>

                  {/* Progress Track */}
                  <div className="mt-3 h-1 w-full rounded-full bg-slate-800 overflow-hidden">
                    <div
                      className="h-full rounded-full transition-all duration-300"
                      style={{
                        width: `${isFailed ? 65 : step.stagePct}%`,
                        backgroundColor: isFailed
                          ? "#ef4444"
                          : isCompleted || isRunning
                          ? theme.hex
                          : "#334155"
                      }}
                    />
                  </div>

                  {/* Status + Row Count Footer (unboxed metadata) */}
                  <div className="mt-2.5 flex items-center justify-between gap-2 text-xs">
                    <span
                      className={`inline-flex items-center gap-1 font-medium whitespace-nowrap ${
                        isCompleted
                          ? "text-emerald-400"
                          : isRunning
                          ? theme.text
                          : isFailed
                          ? "text-rose-400"
                          : "text-slate-500"
                      }`}
                    >
                      {isCompleted && <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />}
                      {isRunning && <Activity className="h-3.5 w-3.5 shrink-0 animate-spin" />}
                      {isFailed && <XCircle className="h-3.5 w-3.5 shrink-0" />}
                      {(step.effectiveStatus === "PENDING" || isSkipped) && (
                        <Clock className="h-3.5 w-3.5 shrink-0" />
                      )}
                      {isCompleted
                        ? "Completed"
                        : isRunning
                        ? "Transferring"
                        : isFailed
                        ? "Failed"
                        : isSkipped
                        ? "Skipped"
                        : "Queued"}
                    </span>

                    <span className="font-mono tabular-nums text-slate-300 whitespace-nowrap">
                      {step.displayRows > 0
                        ? `${step.displayRows.toLocaleString()} rows`
                        : "—"}
                    </span>
                  </div>
                </button>

                {/* Animated Conduit Segment (Desktop Horizontal) */}
                {!isLast && nextStep && nextTheme && (
                  <>
                    <div className="hidden lg:flex flex-col items-center justify-center flex-1 min-w-[96px] max-w-[160px] px-1">
                      <svg
                        viewBox="0 0 120 44"
                        className="w-full h-11 overflow-visible"
                        aria-hidden="true"
                      >
                        <defs>
                          <linearGradient id={gradId} x1="0%" y1="0%" x2="100%" y2="0%">
                            <stop offset="0%" stopColor={theme.hex} />
                            <stop offset="100%" stopColor={nextTheme.hex} />
                          </linearGradient>
                          <filter id={glowId} x="-50%" y="-50%" width="200%" height="200%">
                            <feGaussianBlur stdDeviation="2.5" result="blur" />
                            <feMerge>
                              <feMergeNode in="blur" />
                              <feMergeNode in="SourceGraphic" />
                            </feMerge>
                          </filter>
                        </defs>

                        {/* Base Track Rail */}
                        <line
                          x1="2"
                          y1="22"
                          x2="112"
                          y2="22"
                          stroke={conduitFailed ? "#4c0519" : "#1e293b"}
                          strokeWidth="4"
                          strokeLinecap="round"
                        />

                        {/* Animated Flowing Dash Overlay */}
                        {!conduitIdle && !isFailed && (
                          <line
                            x1="2"
                            y1="22"
                            x2="112"
                            y2="22"
                            stroke={`url(#${gradId})`}
                            strokeWidth="2.5"
                            strokeLinecap="round"
                            className={
                              conduitActive
                                ? conduitFast
                                  ? "medallion-dash-active"
                                  : "medallion-dash-slow"
                                : ""
                            }
                            opacity={conduitActive ? 0.95 : 0.4}
                          />
                        )}

                        {/* Direction Arrow Head */}
                        <path
                          d="M107 16 L116 22 L107 28"
                          fill="none"
                          stroke={
                            isFailed
                              ? "#ef4444"
                              : conduitIdle
                              ? "#334155"
                              : nextTheme.hex
                          }
                          strokeWidth="2"
                          strokeLinecap="round"
                          strokeLinejoin="round"
                        />

                        {/* Traveling Data Packets */}
                        {conduitActive && !isFailed && !conduitFailed && (
                          <g filter={`url(#${glowId})`}>
                            {[0, 0.7, 1.4].map((delay, pIdx) => (
                              <g
                                key={pIdx}
                                className="medallion-packet-x"
                                style={{
                                  animationDuration: conduitFast ? "1.35s" : "2.4s",
                                  animationDelay: `${delay * (conduitFast ? 0.65 : 1)}s`
                                }}
                              >
                                <rect
                                  x="-5"
                                  y="18.5"
                                  width="10"
                                  height="7"
                                  rx="3.5"
                                  fill={`url(#${gradId})`}
                                />
                                <circle cx="0" cy="22" r="1.4" fill="#f8fafc" />
                              </g>
                            ))}
                          </g>
                        )}

                        {/* Halted / Failed Barrier Marker */}
                        {isFailed && (
                          <g>
                            <circle cx="60" cy="22" r="8" fill="#450a0a" stroke="#ef4444" strokeWidth="1.5" />
                            <path d="M56.5 18.5 L63.5 25.5 M63.5 18.5 L56.5 25.5" stroke="#fca5a5" strokeWidth="1.6" strokeLinecap="round" />
                          </g>
                        )}
                      </svg>

                      {!compact && (
                        <span
                          className={`text-[11px] whitespace-nowrap flex items-center gap-1 -mt-1 ${
                            isFailed
                              ? "text-rose-400 font-medium"
                              : conduitIdle
                              ? "text-slate-600"
                              : "text-slate-400"
                          }`}
                        >
                          {isFailed ? (
                            <>
                              <ShieldAlert className="h-3 w-3" />
                              Stream halted
                            </>
                          ) : (
                            getConduitLabel(step, nextStep)
                          )}
                        </span>
                      )}
                    </div>

                    {/* Animated Conduit Segment (Mobile / Tablet Vertical) */}
                    <div className="flex lg:hidden items-center justify-center h-12 relative">
                      <svg viewBox="0 0 40 44" className="h-12 w-10 overflow-visible" aria-hidden="true">
                        <line
                          x1="20"
                          y1="2"
                          x2="20"
                          y2="38"
                          stroke={isFailed ? "#7f1d1d" : "#1e293b"}
                          strokeWidth="3.5"
                          strokeLinecap="round"
                        />
                        {conduitActive && !isFailed && (
                          <line
                            x1="20"
                            y1="2"
                            x2="20"
                            y2="38"
                            stroke={theme.hex}
                            strokeWidth="2"
                            strokeLinecap="round"
                            className="medallion-dash-active"
                          />
                        )}
                        <path
                          d="M14 33 L20 40 L26 33"
                          fill="none"
                          stroke={isFailed ? "#ef4444" : nextTheme.hex}
                          strokeWidth="2"
                          strokeLinecap="round"
                          strokeLinejoin="round"
                        />
                        {conduitActive && !isFailed && (
                          <>
                            <circle
                              cx="20"
                              cy="0"
                              r="3.5"
                              fill={theme.hex}
                              className="medallion-packet-y"
                            />
                            <circle
                              cx="20"
                              cy="0"
                              r="3.5"
                              fill={nextTheme.hex}
                              className="medallion-packet-y"
                              style={{ animationDelay: "0.9s" }}
                            />
                          </>
                        )}
                      </svg>
                    </div>
                  </>
                )}
              </React.Fragment>
            );
          })}
        </div>
      </div>

      {/* Subtle Footer Hint for interactive click */}
      {!compact && onSelectStep && (
        <div className="flex items-center justify-between text-xs text-slate-500">
          <span>Click any stage node to inspect its configuration or filter execution logs.</span>
          <span className="inline-flex items-center gap-1 text-slate-400 whitespace-nowrap">
            Source <ChevronRight className="h-3 w-3" /> Target <ChevronRight className="h-3 w-3" /> Gold
          </span>
        </div>
      )}
    </div>
  );
}
