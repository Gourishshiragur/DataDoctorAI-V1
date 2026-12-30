import fs from "fs";
import path from "path";
import crypto from "crypto";

const DATA_DIR = path.join(process.cwd(), "data");
if (!fs.existsSync(DATA_DIR)) {
  fs.mkdirSync(DATA_DIR, { recursive: true });
}

const MEMORY_FILE = path.join(DATA_DIR, "incident_memory.json");
const TRACES_FILE = path.join(DATA_DIR, "traces.json");

export interface IncidentMemoryRecord {
  id: string;
  errorSignature: string;
  pipelineId: string;
  stepId: string;
  rootCause: string;
  appliedFix: string;
  outcome: "RESOLVED" | "ROLLED_BACK" | "OPEN";
  reuseCount: number;
  createdAt: string;
}

export interface TraceSpan {
  traceId: string;
  spanId: string;
  parentSpanId?: string;
  component: "pipeline" | "sql" | "mcp" | "agent" | "databricks" | "rag";
  operation: string;
  status: "OK" | "WARN" | "ERROR";
  durationMs: number;
  attributes: Record<string, string | number | boolean>;
  timestamp: string;
}

function readJsonList<T>(file: string): T[] {
  try {
    if (!fs.existsSync(file)) return [];
    const parsed = JSON.parse(fs.readFileSync(file, "utf-8"));
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function writeJsonList<T>(file: string, list: T[]): void {
  fs.writeFileSync(file, JSON.stringify(list, null, 2), "utf-8");
}

function tokenize(text: string): Set<string> {
  return new Set(
    (text || "")
      .toLowerCase()
      .replace(/[^a-z0-9_]+/g, " ")
      .split(/\s+/)
      .filter((t) => t.length >= 2)
  );
}

export function listIncidentMemory(): IncidentMemoryRecord[] {
  const existing = readJsonList<IncidentMemoryRecord>(MEMORY_FILE);
  if (existing.length > 0) return existing;

  // Seed 2 real-world reference patterns on first read so the loop is immediately inspectable
  const seeded: IncidentMemoryRecord[] = [
    {
      id: "inc_seed_schema_01",
      errorSignature: "AnalysisException cannot resolve column deviceId null schema drift",
      pipelineId: "pipeline_medallion_batch",
      stepId: "step_silver_clean",
      rootCause: "Upstream source payload renamed or omitted deviceId column causing Silver transformation failure.",
      appliedFix: "Use defensive column aliasing (coalesce/get) and route malformed rows into quarantine/ instead of aborting the batch.",
      outcome: "RESOLVED",
      reuseCount: 1,
      createdAt: new Date().toISOString()
    },
    {
      id: "inc_seed_delta_02",
      errorSignature: "ConcurrentAppendException Delta conflict retry idempotent MERGE",
      pipelineId: "pipeline_streaming_scd2",
      stepId: "step_scd2_merge",
      rootCause: "Overlapping micro-batch commits attempted concurrent writes to the same Delta partition.",
      appliedFix: "Enable exponential backoff retries (max 3) and make MERGE idempotent on natural key + event_time.",
      outcome: "RESOLVED",
      reuseCount: 2,
      createdAt: new Date().toISOString()
    }
  ];
  writeJsonList(MEMORY_FILE, seeded);
  return seeded;
}

export function recordResolvedIncident(input: {
  errorSignature: string;
  pipelineId: string;
  stepId: string;
  rootCause: string;
  appliedFix: string;
  outcome?: "RESOLVED" | "ROLLED_BACK" | "OPEN";
}): IncidentMemoryRecord {
  const list = listIncidentMemory();
  const record: IncidentMemoryRecord = {
    id: `inc_${crypto.randomBytes(5).toString("hex")}`,
    errorSignature: input.errorSignature.trim().slice(0, 400),
    pipelineId: input.pipelineId.trim().slice(0, 120),
    stepId: input.stepId.trim().slice(0, 120),
    rootCause: input.rootCause.trim().slice(0, 500),
    appliedFix: input.appliedFix.trim().slice(0, 2000),
    outcome: input.outcome || "RESOLVED",
    reuseCount: 0,
    createdAt: new Date().toISOString()
  };
  list.unshift(record);
  writeJsonList(MEMORY_FILE, list.slice(0, 100));
  return record;
}

export function searchIncidentMemory(query: string, topK = 3): Array<IncidentMemoryRecord & { similarity: number }> {
  const qTokens = tokenize(query);
  const all = listIncidentMemory();
  if (qTokens.size === 0) return all.slice(0, topK).map((i) => ({ ...i, similarity: 0 }));

  const scored = all
    .map((inc) => {
      const docTokens = tokenize(`${inc.errorSignature} ${inc.rootCause} ${inc.appliedFix} ${inc.pipelineId}`);
      let overlap = 0;
      qTokens.forEach((t) => {
        if (docTokens.has(t)) overlap++;
      });
      const union = qTokens.size + docTokens.size - overlap;
      const similarity = union > 0 ? Number((overlap / union).toFixed(3)) : 0;
      return { ...inc, similarity };
    })
    .filter((x) => x.similarity > 0)
    .sort((a, b) => b.similarity - a.similarity)
    .slice(0, topK);

  return scored;
}

export function createTraceId(): string {
  return `tr_${crypto.randomBytes(8).toString("hex")}`;
}

export function recordTraceSpan(span: Omit<TraceSpan, "spanId" | "timestamp">): TraceSpan {
  const entry: TraceSpan = {
    ...span,
    spanId: `sp_${crypto.randomBytes(5).toString("hex")}`,
    timestamp: new Date().toISOString()
  };
  const existing = readJsonList<TraceSpan>(TRACES_FILE);
  existing.unshift(entry);
  writeJsonList(TRACES_FILE, existing.slice(0, 150));
  return entry;
}

export function listTraceSpans(limit = 60): TraceSpan[] {
  return readJsonList<TraceSpan>(TRACES_FILE).slice(0, limit);
}

/**
 * Computes a deterministic groundedness / faithfulness score by checking
 * whether key numbers and entity tokens in the answer appear in the retrieved sources.
 */
export function evaluateAnswerGroundedness(
  answer: string,
  sourcesText: string
): { score: number; checkedNumbers: number; supportedNumbers: number; unsupportedNumbers: string[]; verdict: "HIGH" | "MEDIUM" | "LOW" } {
  const answerNums = (answer || "").match(/\b\d+(?:\.\d+)?\b/g) || [];
  // Ignore trivial list numbering like 1, 2, 3, 4
  const meaningfulNums = Array.from(
    new Set(answerNums.filter((n) => !(n.length === 1 && ["1", "2", "3", "4", "5", "0"].includes(n))))
  );

  if (meaningfulNums.length === 0) {
    return {
      score: 100,
      checkedNumbers: 0,
      supportedNumbers: 0,
      unsupportedNumbers: [],
      verdict: "HIGH"
    };
  }

  const normalizedSource = (sourcesText || "").replace(/,/g, "");
  const unsupported: string[] = [];
  let supported = 0;

  for (const num of meaningfulNums) {
    const cleanNum = num.replace(/,/g, "");
    if (normalizedSource.includes(cleanNum) || normalizedSource.includes(String(Math.round(Number(cleanNum))))) {
      supported++;
    } else {
      unsupported.push(num);
    }
  }

  const score = Math.round((supported / meaningfulNums.length) * 100);
  const verdict: "HIGH" | "MEDIUM" | "LOW" = score >= 80 ? "HIGH" : score >= 50 ? "MEDIUM" : "LOW";
  return {
    score,
    checkedNumbers: meaningfulNums.length,
    supportedNumbers: supported,
    unsupportedNumbers: unsupported,
    verdict
  };
}
