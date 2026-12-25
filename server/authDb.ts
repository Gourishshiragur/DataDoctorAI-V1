import fs from "fs";
import path from "path";
import crypto from "crypto";
import { DatabaseSync } from "node:sqlite";

const DB_DIR = path.join(process.cwd(), "data");
if (!fs.existsSync(DB_DIR)) {
  fs.mkdirSync(DB_DIR, { recursive: true });
}

const DB_PATH = path.join(DB_DIR, "datadoctor.sqlite");
const db = new DatabaseSync(DB_PATH);

// Enable WAL mode for better concurrent read/write safety
db.exec("PRAGMA journal_mode = WAL;");
db.exec("PRAGMA foreign_keys = ON;");

// Initialize relational schema (open-source SQLite via Node.js built-in)
db.exec(`
  CREATE TABLE IF NOT EXISTS workspaces (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    owner_user_id TEXT NOT NULL,
    plan TEXT NOT NULL DEFAULT 'free',
    created_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS users (
    id TEXT PRIMARY KEY,
    email TEXT UNIQUE NOT NULL,
    name TEXT NOT NULL,
    password_hash TEXT NOT NULL,
    role TEXT NOT NULL DEFAULT 'admin',
    workspace_id TEXT NOT NULL,
    created_at TEXT NOT NULL,
    FOREIGN KEY (workspace_id) REFERENCES workspaces(id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS sessions (
    token_hash TEXT PRIMARY KEY,
    user_id TEXT NOT NULL,
    workspace_id TEXT NOT NULL,
    expires_at TEXT NOT NULL,
    created_at TEXT NOT NULL,
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
    FOREIGN KEY (workspace_id) REFERENCES workspaces(id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS activity_events (
    id TEXT PRIMARY KEY,
    workspace_id TEXT NOT NULL,
    user_email TEXT NOT NULL,
    event_type TEXT NOT NULL,
    summary TEXT NOT NULL,
    created_at TEXT NOT NULL
  );
`);

export interface PublicUser {
  id: string;
  email: string;
  name: string;
  role: string;
  workspaceId: string;
  workspaceName: string;
  plan: string;
  createdAt: string;
}

const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000; // 7 days

function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString("hex");
  const derived = crypto.scryptSync(password, salt, 64).toString("hex");
  return `${salt}:${derived}`;
}

function verifyPassword(password: string, storedHash: string): boolean {
  const parts = storedHash.split(":");
  if (parts.length !== 2) return false;
  const [salt, keyHex] = parts;
  if (!salt || !keyHex) return false;
  const derived = crypto.scryptSync(password, salt, 64);
  const storedBuf = Buffer.from(keyHex, "hex");
  if (derived.length !== storedBuf.length) return false;
  return crypto.timingSafeEqual(derived, storedBuf);
}

function hashToken(rawToken: string): string {
  return crypto.createHash("sha256").update(rawToken).digest("hex");
}

function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

export function isValidEmail(email: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) && email.length <= 160;
}

export function recordActivityEvent(
  workspaceId: string,
  userEmail: string,
  eventType: string,
  summary: string
): void {
  const stmt = db.prepare(`
    INSERT INTO activity_events (id, workspace_id, user_email, event_type, summary, created_at)
    VALUES (?, ?, ?, ?, ?, ?)
  `);
  stmt.run(
    `evt_${crypto.randomBytes(6).toString("hex")}`,
    workspaceId,
    userEmail,
    eventType,
    summary.slice(0, 400),
    new Date().toISOString()
  );
}

function issueSession(userId: string, workspaceId: string): { token: string; expiresAt: string } {
  const rawToken = `dd_sess_${crypto.randomBytes(24).toString("hex")}`;
  const expiresAt = new Date(Date.now() + SESSION_TTL_MS).toISOString();
  const stmt = db.prepare(`
    INSERT INTO sessions (token_hash, user_id, workspace_id, expires_at, created_at)
    VALUES (?, ?, ?, ?, ?)
  `);
  stmt.run(hashToken(rawToken), userId, workspaceId, expiresAt, new Date().toISOString());
  return { token: rawToken, expiresAt };
}

export function registerUser(input: {
  email: string;
  password: string;
  name?: string;
  workspaceName?: string;
}): { user: PublicUser; token: string; expiresAt: string } {
  const email = normalizeEmail(input.email || "");
  const password = String(input.password || "");
  const name = (input.name || "").trim().slice(0, 80) || email.split("@")[0] || "User";
  const workspaceName = (input.workspaceName || "").trim().slice(0, 80) || `${name}'s Workspace`;

  if (!isValidEmail(email)) {
    throw new Error("Please enter a valid email address.");
  }
  if (password.length < 8) {
    throw new Error("Password must be at least 8 characters long.");
  }

  const existing = db.prepare("SELECT id FROM users WHERE email = ?").get(email) as { id: string } | undefined;
  if (existing) {
    const err = new Error("An account with this email already exists.");
    (err as any).statusCode = 409;
    throw err;
  }

  const userId = `usr_${crypto.randomBytes(8).toString("hex")}`;
  const workspaceId = `ws_${crypto.randomBytes(8).toString("hex")}`;
  const now = new Date().toISOString();
  const passwordHash = hashPassword(password);

  db.prepare(`
    INSERT INTO workspaces (id, name, owner_user_id, plan, created_at)
    VALUES (?, ?, ?, 'free', ?)
  `).run(workspaceId, workspaceName, userId, now);

  db.prepare(`
    INSERT INTO users (id, email, name, password_hash, role, workspace_id, created_at)
    VALUES (?, ?, ?, ?, 'admin', ?, ?)
  `).run(userId, email, name, passwordHash, workspaceId, now);

  const session = issueSession(userId, workspaceId);
  recordActivityEvent(workspaceId, email, "USER_SIGNUP", `Created account and workspace "${workspaceName}"`);

  return {
    user: {
      id: userId,
      email,
      name,
      role: "admin",
      workspaceId,
      workspaceName,
      plan: "free",
      createdAt: now
    },
    token: session.token,
    expiresAt: session.expiresAt
  };
}

export function loginUser(input: {
  email: string;
  password: string;
}): { user: PublicUser; token: string; expiresAt: string } {
  const email = normalizeEmail(input.email || "");
  const password = String(input.password || "");

  if (!isValidEmail(email) || !password) {
    const err = new Error("Email and password are required.");
    (err as any).statusCode = 400;
    throw err;
  }

  const row = db.prepare(`
    SELECT u.id, u.email, u.name, u.password_hash, u.role, u.workspace_id, u.created_at,
           w.name AS workspace_name, w.plan
    FROM users u
    JOIN workspaces w ON w.id = u.workspace_id
    WHERE u.email = ?
  `).get(email) as any;

  if (!row || !verifyPassword(password, row.password_hash)) {
    const err = new Error("Invalid email or password.");
    (err as any).statusCode = 401;
    throw err;
  }

  const session = issueSession(row.id, row.workspace_id);
  recordActivityEvent(row.workspace_id, row.email, "USER_LOGIN", "Signed in to workspace");

  return {
    user: {
      id: row.id,
      email: row.email,
      name: row.name,
      role: row.role,
      workspaceId: row.workspace_id,
      workspaceName: row.workspace_name,
      plan: row.plan,
      createdAt: row.created_at
    },
    token: session.token,
    expiresAt: session.expiresAt
  };
}

export function getUserBySessionToken(rawToken?: string): PublicUser | null {
  if (!rawToken || !rawToken.startsWith("dd_sess_")) return null;
  const tokenHash = hashToken(rawToken);

  const row = db.prepare(`
    SELECT u.id, u.email, u.name, u.role, u.workspace_id, u.created_at,
           w.name AS workspace_name, w.plan, s.expires_at
    FROM sessions s
    JOIN users u ON u.id = s.user_id
    JOIN workspaces w ON w.id = s.workspace_id
    WHERE s.token_hash = ?
  `).get(tokenHash) as any;

  if (!row) return null;
  if (new Date(row.expires_at).getTime() < Date.now()) {
    db.prepare("DELETE FROM sessions WHERE token_hash = ?").run(tokenHash);
    return null;
  }

  return {
    id: row.id,
    email: row.email,
    name: row.name,
    role: row.role,
    workspaceId: row.workspace_id,
    workspaceName: row.workspace_name,
    plan: row.plan,
    createdAt: row.created_at
  };
}

export function revokeSessionToken(rawToken?: string): boolean {
  if (!rawToken) return false;
  const tokenHash = hashToken(rawToken);
  const existing = db.prepare(`
    SELECT s.workspace_id, u.email
    FROM sessions s
    JOIN users u ON u.id = s.user_id
    WHERE s.token_hash = ?
  `).get(tokenHash) as any;
  const result = db.prepare("DELETE FROM sessions WHERE token_hash = ?").run(tokenHash);
  if (existing && result.changes > 0) {
    recordActivityEvent(existing.workspace_id, existing.email, "USER_LOGOUT", "Signed out from workspace");
  }
  return result.changes > 0;
}

export function getDatabaseStatus(): {
  engine: string;
  filePath: string;
  sizeBytes: number;
  counts: {
    users: number;
    workspaces: number;
    activeSessions: number;
    activityEvents: number;
  };
  recentEvents: Array<{
    id: string;
    userEmail: string;
    eventType: string;
    summary: string;
    createdAt: string;
  }>;
} {
  let sizeBytes = 0;
  try {
    sizeBytes = fs.statSync(DB_PATH).size;
  } catch {}

  const usersCount = Number((db.prepare("SELECT COUNT(*) AS c FROM users").get() as any)?.c || 0);
  const wsCount = Number((db.prepare("SELECT COUNT(*) AS c FROM workspaces").get() as any)?.c || 0);
  const nowIso = new Date().toISOString();
  const sessCount = Number(
    (db.prepare("SELECT COUNT(*) AS c FROM sessions WHERE expires_at > ?").get(nowIso) as any)?.c || 0
  );
  const eventsCount = Number((db.prepare("SELECT COUNT(*) AS c FROM activity_events").get() as any)?.c || 0);

  const recentEvents = (
    db.prepare(`
      SELECT id, user_email AS userEmail, event_type AS eventType, summary, created_at AS createdAt
      FROM activity_events
      ORDER BY created_at DESC
      LIMIT 12
    `).all() as any[]
  ).map((r) => ({
    id: String(r.id),
    userEmail: String(r.userEmail),
    eventType: String(r.eventType),
    summary: String(r.summary),
    createdAt: String(r.createdAt)
  }));

  return {
    engine: "SQLite (built-in node:sqlite)",
    filePath: "data/datadoctor.sqlite",
    sizeBytes,
    counts: {
      users: usersCount,
      workspaces: wsCount,
      activeSessions: sessCount,
      activityEvents: eventsCount
    },
    recentEvents
  };
}

export function exportDatabaseBackup(): Record<string, any> {
  const workspaces = db.prepare("SELECT id, name, owner_user_id, plan, created_at FROM workspaces").all();
  const users = db.prepare("SELECT id, email, name, role, workspace_id, created_at FROM users").all();
  const events = db.prepare("SELECT id, workspace_id, user_email, event_type, summary, created_at FROM activity_events ORDER BY created_at DESC LIMIT 200").all();
  return {
    exportedAt: new Date().toISOString(),
    engine: "SQLite (node:sqlite)",
    workspaces,
    users,
    activityEvents: events
  };
}
