import crypto from "crypto";
import fs from "fs";
import path from "path";
import type { Request, Response, NextFunction } from "express";

const DATA_DIR = path.join(process.cwd(), "data");
if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });

const VAULT_FILE = path.join(DATA_DIR, "vault.enc.json");
const AUDIT_FILE = path.join(DATA_DIR, "audit.jsonl");
const API_KEYS_FILE = path.join(DATA_DIR, "api_keys.json");

// In-memory fallback master key if VAULT_MASTER_KEY env var is not configured
const EPHEMERAL_MASTER_KEY = crypto.randomBytes(32);

function getMasterKey(): Buffer {
  const envKey = process.env.VAULT_MASTER_KEY;
  if (envKey && envKey.trim().length >= 8) {
    return crypto.createHash("sha256").update(envKey.trim()).digest();
  }
  return EPHEMERAL_MASTER_KEY;
}

export function isVaultEnvKeyConfigured(): boolean {
  return Boolean(process.env.VAULT_MASTER_KEY && process.env.VAULT_MASTER_KEY.trim().length >= 8);
}

// -------------------------------------------------------------
// 1. AES-256-GCM ENCRYPTED SECRETS VAULT
// -------------------------------------------------------------
interface EncryptedEntry {
  iv: string;
  tag: string;
  cipher: string;
  updatedAt: string;
  last4: string;
}

function readVault(): Record<string, EncryptedEntry> {
  try {
    if (fs.existsSync(VAULT_FILE)) {
      return JSON.parse(fs.readFileSync(VAULT_FILE, "utf-8"));
    }
  } catch {
    // ignore corrupt read
  }
  return {};
}

function writeVault(data: Record<string, EncryptedEntry>) {
  fs.writeFileSync(VAULT_FILE, JSON.stringify(data, null, 2), "utf-8");
}

export function encryptSecret(name: string, plaintext: string): { masked: string; updatedAt: string } {
  const key = getMasterKey();
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", key, iv);
  const encrypted = Buffer.concat([cipher.update(plaintext, "utf-8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  const updatedAt = new Date().toISOString();
  const last4 = plaintext.length > 4 ? plaintext.slice(-4) : "****";

  const vault = readVault();
  vault[name] = {
    iv: iv.toString("base64"),
    tag: tag.toString("base64"),
    cipher: encrypted.toString("base64"),
    updatedAt,
    last4
  };
  writeVault(vault);
  return { masked: `••••••••${last4}`, updatedAt };
}

export function decryptSecret(name: string): string | null {
  const vault = readVault();
  const entry = vault[name];
  if (!entry) return null;
  try {
    const key = getMasterKey();
    const decipher = crypto.createDecipheriv("aes-256-gcm", key, Buffer.from(entry.iv, "base64"));
    decipher.setAuthTag(Buffer.from(entry.tag, "base64"));
    const decrypted = Buffer.concat([
      decipher.update(Buffer.from(entry.cipher, "base64")),
      decipher.final()
    ]);
    return decrypted.toString("utf-8");
  } catch {
    return null;
  }
}

export function listVaultSecrets(): Array<{ name: string; masked: string; updatedAt: string }> {
  const vault = readVault();
  return Object.entries(vault).map(([name, entry]) => ({
    name,
    masked: `••••••••${entry.last4}`,
    updatedAt: entry.updatedAt
  }));
}

export function deleteVaultSecret(name: string): boolean {
  const vault = readVault();
  if (!(name in vault)) return false;
  delete vault[name];
  writeVault(vault);
  return true;
}

// -------------------------------------------------------------
// 2. IMMUTABLE HASH-CHAINED AUDIT LOG (SHA-256)
// -------------------------------------------------------------
export interface AuditEntry {
  id: string;
  timestamp: string;
  actor: string;
  role: string;
  action: string;
  resource: string;
  status: "OK" | "WARN" | "DENY";
  details: string;
  prevHash: string;
  hash: string;
}

function readAllAuditEntries(): AuditEntry[] {
  if (!fs.existsSync(AUDIT_FILE)) return [];
  const lines = fs
    .readFileSync(AUDIT_FILE, "utf-8")
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean);
  const parsed: AuditEntry[] = [];
  for (const line of lines) {
    try {
      parsed.push(JSON.parse(line));
    } catch {
      // skip malformed line
    }
  }
  return parsed;
}

function computeAuditHash(payload: Omit<AuditEntry, "hash">): string {
  return crypto.createHash("sha256").update(JSON.stringify(payload)).digest("hex");
}

export function appendAuditLog(params: {
  actor?: string;
  role?: string;
  action: string;
  resource: string;
  status?: "OK" | "WARN" | "DENY";
  details: string;
}): AuditEntry {
  const existing = readAllAuditEntries();
  const prevHash = existing.length > 0 ? existing[existing.length - 1].hash : "GENESIS";
  const base: Omit<AuditEntry, "hash"> = {
    id: `aud_${crypto.randomBytes(6).toString("hex")}`,
    timestamp: new Date().toISOString(),
    actor: params.actor || "local-workspace",
    role: params.role || "admin",
    action: params.action,
    resource: params.resource,
    status: params.status || "OK",
    details: params.details.slice(0, 400),
    prevHash
  };
  const entry: AuditEntry = { ...base, hash: computeAuditHash(base) };
  fs.appendFileSync(AUDIT_FILE, JSON.stringify(entry) + "\n", "utf-8");
  return entry;
}

export function getRecentAuditLogs(limit = 50): AuditEntry[] {
  const all = readAllAuditEntries();
  return all.slice(-Math.max(1, Math.min(limit, 200))).reverse();
}

export function verifyAuditChain(): { valid: boolean; totalEntries: number; brokenAtId?: string } {
  const all = readAllAuditEntries();
  let expectedPrev = "GENESIS";
  for (const entry of all) {
    const { hash, ...rest } = entry;
    const recomputed = computeAuditHash(rest);
    if (entry.prevHash !== expectedPrev || recomputed !== hash) {
      return { valid: false, totalEntries: all.length, brokenAtId: entry.id };
    }
    expectedPrev = hash;
  }
  return { valid: true, totalEntries: all.length };
}

// -------------------------------------------------------------
// 3. SCOPED API KEYS (scrypt-hashed, RBAC roles)
// -------------------------------------------------------------
export type WorkspaceRole = "admin" | "engineer" | "viewer";

export interface StoredApiKey {
  id: string;
  label: string;
  role: WorkspaceRole;
  prefix: string;
  salt: string;
  hash: string;
  createdAt: string;
}

function readApiKeys(): StoredApiKey[] {
  try {
    if (fs.existsSync(API_KEYS_FILE)) {
      return JSON.parse(fs.readFileSync(API_KEYS_FILE, "utf-8"));
    }
  } catch {
    // ignore
  }
  return [];
}

function writeApiKeys(keys: StoredApiKey[]) {
  fs.writeFileSync(API_KEYS_FILE, JSON.stringify(keys, null, 2), "utf-8");
}

function hashSecretScrypt(secret: string, salt: string): string {
  return crypto.scryptSync(secret, salt, 32).toString("hex");
}

export function createApiKey(label: string, role: WorkspaceRole): {
  key: string;
  meta: Omit<StoredApiKey, "salt" | "hash">;
} {
  const raw = `dd_${crypto.randomBytes(20).toString("hex")}`;
  const salt = crypto.randomBytes(16).toString("hex");
  const hash = hashSecretScrypt(raw, salt);
  const record: StoredApiKey = {
    id: `key_${crypto.randomBytes(5).toString("hex")}`,
    label: label.trim().slice(0, 60) || "Workspace Key",
    role,
    prefix: raw.slice(0, 10) + "...",
    salt,
    hash,
    createdAt: new Date().toISOString()
  };
  const keys = readApiKeys();
  keys.push(record);
  writeApiKeys(keys);
  return {
    key: raw,
    meta: {
      id: record.id,
      label: record.label,
      role: record.role,
      prefix: record.prefix,
      createdAt: record.createdAt
    }
  };
}

export function listApiKeys(): Array<Omit<StoredApiKey, "salt" | "hash">> {
  return readApiKeys().map(({ id, label, role, prefix, createdAt }) => ({
    id,
    label,
    role,
    prefix,
    createdAt
  }));
}

export function revokeApiKey(id: string): boolean {
  const keys = readApiKeys();
  const next = keys.filter((k) => k.id !== id);
  if (next.length === keys.length) return false;
  writeApiKeys(next);
  return true;
}

export function verifyApiKey(rawKey: string): Omit<StoredApiKey, "salt" | "hash"> | null {
  if (!rawKey) return null;
  const keys = readApiKeys();
  for (const k of keys) {
    const computed = Buffer.from(hashSecretScrypt(rawKey, k.salt), "hex");
    const expected = Buffer.from(k.hash, "hex");
    if (computed.length === expected.length && crypto.timingSafeEqual(computed, expected)) {
      return {
        id: k.id,
        label: k.label,
        role: k.role,
        prefix: k.prefix,
        createdAt: k.createdAt
      };
    }
  }
  return null;
}

// -------------------------------------------------------------
// 4. WEBHOOK HMAC-SHA256 SIGNATURE VERIFICATION
// -------------------------------------------------------------
export function getActiveWebhookSecret(): string | null {
  if (process.env.WEBHOOK_SECRET && process.env.WEBHOOK_SECRET.trim()) {
    return process.env.WEBHOOK_SECRET.trim();
  }
  return decryptSecret("webhook_signing_secret");
}

export function signWebhookPayload(payload: string, secret: string): string {
  return "sha256=" + crypto.createHmac("sha256", secret).update(payload).digest("hex");
}

export function verifyWebhookSignature(payload: string, signatureHeader: string | undefined, secret: string): boolean {
  if (!signatureHeader) return false;
  const expected = signWebhookPayload(payload, secret);
  const a = Buffer.from(signatureHeader);
  const b = Buffer.from(expected);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

// -------------------------------------------------------------
// 5. SLIDING-WINDOW RATE LIMITER MIDDLEWARE
// -------------------------------------------------------------
const buckets = new Map<string, number[]>();

export function rateLimit(maxRequests: number, windowMs: number) {
  return (req: Request, res: Response, next: NextFunction) => {
    const ip = req.ip || req.socket.remoteAddress || "local";
    const key = `${req.path}:${ip}`;
    const now = Date.now();
    const recent = (buckets.get(key) || []).filter((ts) => now - ts < windowMs);
    if (recent.length >= maxRequests) {
      return res.status(429).json({ error: "Rate limit exceeded. Please retry shortly." });
    }
    recent.push(now);
    buckets.set(key, recent);
    next();
  };
}

// -------------------------------------------------------------
// 6. PII DETECTION & REDACTION ENGINE
// -------------------------------------------------------------
const PII_PATTERNS: Array<{ type: string; regex: RegExp; mask: string }> = [
  {
    type: "EMAIL",
    regex: /\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Z|a-z]{2,}\b/g,
    mask: "[REDACTED_EMAIL]"
  },
  {
    type: "SSN",
    regex: /\b\d{3}-\d{2}-\d{4}\b/g,
    mask: "[REDACTED_SSN]"
  },
  {
    type: "PHONE",
    regex: /\b(?:\+?1[-.\s]?)?\(?\d{3}\)?[-.\s]\d{3}[-.\s]\d{4}\b/g,
    mask: "[REDACTED_PHONE]"
  },
  {
    type: "CREDIT_CARD",
    regex: /\b(?:\d[ -]*?){13,16}\b/g,
    mask: "[REDACTED_CARD]"
  },
  {
    type: "API_TOKEN",
    regex: /\b(?:sk-[A-Za-z0-9_-]{16,}|dapi[A-Za-z0-9]{16,}|AIza[A-Za-z0-9_-]{20,})\b/g,
    mask: "[REDACTED_SECRET]"
  }
];

export function redactPII(text: string): { sanitized: string; redactedCount: number; findings: string[] } {
  let sanitized = text || "";
  let redactedCount = 0;
  const findings = new Set<string>();
  for (const rule of PII_PATTERNS) {
    const matches = sanitized.match(rule.regex);
    if (matches && matches.length > 0) {
      redactedCount += matches.length;
      findings.add(rule.type);
      sanitized = sanitized.replace(rule.regex, rule.mask);
    }
  }
  return { sanitized, redactedCount, findings: Array.from(findings) };
}

export function scanRowsForPII(rows: Record<string, any>[]): {
  hasPII: boolean;
  totalFindings: number;
  columns: Array<{ column: string; types: string[]; count: number }>;
} {
  const colMap = new Map<string, { types: Set<string>; count: number }>();
  const sample = rows.slice(0, 500);
  for (const row of sample) {
    for (const [col, val] of Object.entries(row)) {
      if (val === null || val === undefined) continue;
      const str = String(val);
      for (const rule of PII_PATTERNS) {
        const m = str.match(rule.regex);
        if (m && m.length > 0) {
          const entry = colMap.get(col) || { types: new Set<string>(), count: 0 };
          entry.types.add(rule.type);
          entry.count += m.length;
          colMap.set(col, entry);
        }
      }
    }
  }
  const columns = Array.from(colMap.entries()).map(([column, info]) => ({
    column,
    types: Array.from(info.types),
    count: info.count
  }));
  const totalFindings = columns.reduce((acc, c) => acc + c.count, 0);
  return { hasPII: totalFindings > 0, totalFindings, columns };
}
