import fs from "fs";
import path from "path";
import crypto from "crypto";
import { redactPII } from "./enterpriseSecurity";

const DATA_DIR = path.join(process.cwd(), "data");
if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });

const CUSTOM_DOCS_FILE = path.join(DATA_DIR, "rag_docs.json");
const AI_USAGE_FILE = path.join(DATA_DIR, "ai_usage.json");

export interface CustomRAGDoc {
  id: string;
  title: string;
  category: string;
  content: string;
  chunks: string[];
  createdAt: string;
}

export function chunkText(text: string, chunkSize = 360, overlap = 60): string[] {
  const clean = text.replace(/\r\n/g, "\n").trim();
  if (!clean) return [];
  if (clean.length <= chunkSize) return [clean];
  const chunks: string[] = [];
  let start = 0;
  while (start < clean.length) {
    const end = Math.min(clean.length, start + chunkSize);
    chunks.push(clean.slice(start, end).trim());
    if (end >= clean.length) break;
    start = Math.max(0, end - overlap);
  }
  return chunks;
}

export function listCustomRAGDocs(): CustomRAGDoc[] {
  try {
    if (fs.existsSync(CUSTOM_DOCS_FILE)) {
      return JSON.parse(fs.readFileSync(CUSTOM_DOCS_FILE, "utf-8"));
    }
  } catch {
    // ignore
  }
  return [];
}

export function addCustomRAGDoc(title: string, category: string, content: string): CustomRAGDoc {
  const docs = listCustomRAGDocs();
  const safeContent = redactPII(content).sanitized;
  const doc: CustomRAGDoc = {
    id: `doc_${crypto.randomBytes(5).toString("hex")}`,
    title: title.trim().slice(0, 100) || "Untitled Doc",
    category: category.trim().slice(0, 40) || "runbook",
    content: safeContent,
    chunks: chunkText(safeContent),
    createdAt: new Date().toISOString()
  };
  docs.push(doc);
  fs.writeFileSync(CUSTOM_DOCS_FILE, JSON.stringify(docs, null, 2), "utf-8");
  return doc;
}

export function deleteCustomRAGDoc(id: string): boolean {
  const docs = listCustomRAGDocs();
  const next = docs.filter((d) => d.id !== id);
  if (next.length === docs.length) return false;
  fs.writeFileSync(CUSTOM_DOCS_FILE, JSON.stringify(next, null, 2), "utf-8");
  return true;
}

// -------------------------------------------------------------
// DENSE CHAR N-GRAM VECTOR HASHING (128-dim unit vector, $0 local)
// -------------------------------------------------------------
const VEC_DIM = 128;

export function computeSemanticHashVector(text: string): number[] {
  const vec = new Array<number>(VEC_DIM).fill(0);
  const normalized = text.toLowerCase().replace(/[^a-z0-9_ ]/g, " ").replace(/\s+/g, " ").trim();
  if (!normalized) return vec;

  // Word unigrams + character trigrams for typo/morphological resilience
  const tokens = normalized.split(" ");
  for (const tok of tokens) {
    if (tok.length < 2) continue;
    const h = crypto.createHash("md5").update(tok).digest();
    const bucket = h[0] % VEC_DIM;
    const sign = h[1] % 2 === 0 ? 1 : -1;
    vec[bucket] += sign * 2.0;

    for (let i = 0; i <= tok.length - 3; i++) {
      const tri = tok.slice(i, i + 3);
      const th = crypto.createHash("md5").update(tri).digest();
      vec[th[0] % VEC_DIM] += (th[1] % 2 === 0 ? 1 : -1) * 0.6;
    }
  }

  let norm = 0;
  for (let i = 0; i < VEC_DIM; i++) norm += vec[i] * vec[i];
  norm = Math.sqrt(norm);
  if (norm > 0) {
    for (let i = 0; i < VEC_DIM; i++) vec[i] /= norm;
  }
  return vec;
}

export function cosineVec(a: number[], b: number[]): number {
  let dot = 0;
  for (let i = 0; i < a.length; i++) dot += a[i] * b[i];
  return Math.max(0, dot);
}

// -------------------------------------------------------------
// PATCH DRY-RUN STATIC VALIDATOR
// -------------------------------------------------------------
export interface PatchValidationResult {
  valid: boolean;
  checks: Array<{ name: string; status: "PASS" | "WARN" | "FAIL"; detail: string }>;
  safetyScore: number;
}

export function validatePatchDryRun(code: string): PatchValidationResult {
  const checks: PatchValidationResult["checks"] = [];
  const src = (code || "").trim();

  if (!src) {
    return {
      valid: false,
      checks: [{ name: "Non-empty patch", status: "FAIL", detail: "Patch code is empty." }],
      safetyScore: 0
    };
  }

  // Balanced delimiters check
  let parens = 0;
  let brackets = 0;
  let braces = 0;
  for (const ch of src) {
    if (ch === "(") parens++;
    else if (ch === ")") parens--;
    else if (ch === "[") brackets++;
    else if (ch === "]") brackets--;
    else if (ch === "{") braces++;
    else if (ch === "}") braces--;
  }
  const balanced = parens === 0 && brackets === 0 && braces === 0;
  checks.push({
    name: "Syntax delimiter balance",
    status: balanced ? "PASS" : "FAIL",
    detail: balanced
      ? "All (), [], and {} delimiters are balanced."
      : `Unbalanced delimiters ((): ${parens}, []: ${brackets}, {}: ${braces})`
  });

  // Dangerous pattern check
  const dangerous = /\b(os\.system|subprocess\.|eval\(|exec\(|DROP\s+TABLE|rm\s+-rf|__import__)\b/i;
  const hasDanger = dangerous.test(src);
  checks.push({
    name: "Safety guardrail scan",
    status: hasDanger ? "FAIL" : "PASS",
    detail: hasDanger
      ? "Unsafe shell/eval/destructive SQL pattern detected."
      : "No unsafe shell, eval, or destructive statements found."
  });

  // Resilience patterns check
  const hasResilience = /try:|except|retry|coalesce|dropDuplicates|na\.drop|AQE|adaptive/i.test(src);
  checks.push({
    name: "Resilience / guard pattern",
    status: hasResilience ? "PASS" : "WARN",
    detail: hasResilience
      ? "Includes defensive retry, null-handling, schema, or AQE logic."
      : "Consider adding retry/exception handling for production safety."
  });

  const valid = checks.every((c) => c.status !== "FAIL");
  const passed = checks.filter((c) => c.status === "PASS").length;
  const safetyScore = Math.round((passed / checks.length) * 100);
  return { valid, checks, safetyScore };
}

// -------------------------------------------------------------
// AI USAGE & COST LEDGER
// -------------------------------------------------------------
export interface AIUsageRecord {
  id: string;
  timestamp: string;
  agentRole: string;
  provider: string;
  inputTokens: number;
  outputTokens: number;
  latencyMs: number;
  estimatedCostUSD: number;
  piiRedactedCount: number;
}

export function recordAIUsage(entry: Omit<AIUsageRecord, "id" | "timestamp">) {
  const list = getAIUsageHistory(200);
  list.unshift({
    id: `use_${crypto.randomBytes(4).toString("hex")}`,
    timestamp: new Date().toISOString(),
    ...entry
  });
  fs.writeFileSync(AI_USAGE_FILE, JSON.stringify(list.slice(0, 200), null, 2), "utf-8");
}

export function getAIUsageHistory(limit = 50): AIUsageRecord[] {
  try {
    if (fs.existsSync(AI_USAGE_FILE)) {
      const parsed: AIUsageRecord[] = JSON.parse(fs.readFileSync(AI_USAGE_FILE, "utf-8"));
      return parsed.slice(0, limit);
    }
  } catch {
    // ignore
  }
  return [];
}

// -------------------------------------------------------------
// AUTOMATED RAG EVALUATION HARNESS
// -------------------------------------------------------------
export interface RAGEvalResult {
  executedAt: string;
  indexedDocs: number;
  hitRateAt3: number;
  mrr: number;
  piiGuardPassed: boolean;
  cases: Array<{
    query: string;
    expectedKeyword: string;
    matchedRank: number | null;
    passed: boolean;
    topTitle: string;
  }>;
}

export function runRAGEvaluation(
  searchFn: (query: string, topK: number) => Array<{ title: string; snippet: string; score: number }>,
  indexedDocs: number
): RAGEvalResult {
  const benchmark = [
    { query: "How to fix Delta concurrent append conflict?", expectedKeyword: "concurrent" },
    { query: "deviceId camelCase schema drift in Silver", expectedKeyword: "device" },
    { query: "Spark executor OutOfMemoryError OOM skew", expectedKeyword: "memory" },
    { query: "SCD Type 2 effective_to merge logic", expectedKeyword: "scd" },
    { query: "null rows quarantined reconciliation assertion", expectedKeyword: "quarantine" }
  ];

  let hits = 0;
  let mrrSum = 0;
  const cases = benchmark.map((b) => {
    const results = searchFn(b.query, 3);
    const idx = results.findIndex((r) =>
      `${r.title} ${r.snippet}`.toLowerCase().includes(b.expectedKeyword)
    );
    const matchedRank = idx >= 0 ? idx + 1 : null;
    if (matchedRank !== null) {
      hits++;
      mrrSum += 1 / matchedRank;
    }
    return {
      query: b.query,
      expectedKeyword: b.expectedKeyword,
      matchedRank,
      passed: matchedRank !== null,
      topTitle: results[0]?.title || "None"
    };
  });

  const piiProbe = redactPII("Contact user@example.com with sk-1234567890abcdefghijklmnop");
  const piiGuardPassed =
    piiProbe.sanitized.includes("[REDACTED_EMAIL]") &&
    piiProbe.sanitized.includes("[REDACTED_SECRET]");

  return {
    executedAt: new Date().toISOString(),
    indexedDocs,
    hitRateAt3: Number(((hits / benchmark.length) * 100).toFixed(1)),
    mrr: Number((mrrSum / benchmark.length).toFixed(3)),
    piiGuardPassed,
    cases
  };
}
