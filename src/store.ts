import fs from "node:fs";
import path from "node:path";
import os from "node:os";

const STATE_DIR = path.join(os.homedir(), ".weixin-opencode-bot");

function ensureDir(dir: string) {
  fs.mkdirSync(dir, { recursive: true });
}

// --- Credentials ---

export type Credentials = {
  botToken: string;
  accountId: string;
  baseUrl: string;
  userId?: string;
  savedAt: string;
};

function credentialsPath(): string {
  return path.join(STATE_DIR, "credentials.json");
}

export function saveCredentials(creds: Omit<Credentials, "savedAt">): void {
  ensureDir(STATE_DIR);
  const data: Credentials = { ...creds, savedAt: new Date().toISOString() };
  fs.writeFileSync(credentialsPath(), JSON.stringify(data, null, 2));
  fs.chmodSync(credentialsPath(), 0o600);
  console.log(`凭证已保存到 ${credentialsPath()}`);
}

export function loadCredentials(): Credentials | null {
  try {
    const raw = fs.readFileSync(credentialsPath(), "utf-8");
    return JSON.parse(raw) as Credentials;
  } catch {
    return null;
  }
}

// --- Sync buffer (getUpdates cursor) ---

function syncBufPath(): string {
  return path.join(STATE_DIR, "sync-buf.txt");
}

export function loadSyncBuf(): string {
  try {
    return fs.readFileSync(syncBufPath(), "utf-8");
  } catch {
    return "";
  }
}

export function saveSyncBuf(buf: string): void {
  ensureDir(STATE_DIR);
  fs.writeFileSync(syncBufPath(), buf);
}

// --- Context tokens (per-user) ---

function contextTokensPath(): string {
  return path.join(STATE_DIR, "context-tokens.json");
}

let tokenCache: Record<string, string> = {};

export function loadContextTokens(): void {
  try {
    const raw = fs.readFileSync(contextTokensPath(), "utf-8");
    tokenCache = JSON.parse(raw) as Record<string, string>;
  } catch {
    tokenCache = {};
  }
}

export function getContextToken(userId: string): string | undefined {
  return tokenCache[userId];
}

export function setContextToken(userId: string, token: string): void {
  tokenCache[userId] = token;
  ensureDir(STATE_DIR);
  fs.writeFileSync(contextTokensPath(), JSON.stringify(tokenCache));
}

// --- Bot config ---

export type BotConfig = {
  opencodeUrl?: string;
  cwd?: string;
  systemPrompt?: string;
  multiTurn?: boolean;
};

const DEFAULT_CONFIG: Required<BotConfig> = {
  opencodeUrl: "http://127.0.0.1:4096",
  cwd: process.cwd(),
  systemPrompt: "用简洁的纯文本格式回复，不要使用 Markdown 语法。",
  multiTurn: true,
};

function configPath(): string {
  return path.join(STATE_DIR, "config.json");
}

export function loadConfig(): Required<BotConfig> {
  try {
    const raw = fs.readFileSync(configPath(), "utf-8");
    const saved = JSON.parse(raw) as BotConfig;
    return { ...DEFAULT_CONFIG, ...saved };
  } catch {
    return { ...DEFAULT_CONFIG };
  }
}

export function saveConfig(config: BotConfig): void {
  ensureDir(STATE_DIR);
  const existing = loadConfig();
  const merged = { ...existing, ...config };
  fs.writeFileSync(configPath(), JSON.stringify(merged, null, 2));
  console.log(`配置已保存到 ${configPath()}`);
}

// --- Session IDs (per-user, for multi-turn conversations) ---

function sessionIdsPath(): string {
  return path.join(STATE_DIR, "session-ids.json");
}

let sessionCache: Record<string, string> = {};

export function loadSessionIds(): void {
  try {
    const raw = fs.readFileSync(sessionIdsPath(), "utf-8");
    sessionCache = JSON.parse(raw) as Record<string, string>;
  } catch {
    sessionCache = {};
  }
}

export function getSessionId(userId: string): string | undefined {
  return sessionCache[userId];
}

export function setSessionId(userId: string, sessionId: string): void {
  sessionCache[userId] = sessionId;
  ensureDir(STATE_DIR);
  fs.writeFileSync(sessionIdsPath(), JSON.stringify(sessionCache));
}

export function clearSessionId(userId: string): void {
  delete sessionCache[userId];
  ensureDir(STATE_DIR);
  fs.writeFileSync(sessionIdsPath(), JSON.stringify(sessionCache));
}

export function getAllSessionIds(): Record<string, string> {
  return { ...sessionCache };
}

// --- Notify target (推送目标：最后给 bot 发消息的用户) ---

function notifyTargetPath(): string {
  return path.join(STATE_DIR, "notify-target.json");
}

export function setNotifyTarget(userId: string): void {
  ensureDir(STATE_DIR);
  fs.writeFileSync(
    notifyTargetPath(),
    JSON.stringify({ userId, savedAt: new Date().toISOString() }),
  );
}

export function getNotifyTarget(): string | undefined {
  try {
    const raw = fs.readFileSync(notifyTargetPath(), "utf-8");
    return (JSON.parse(raw) as { userId: string }).userId;
  } catch {
    return undefined;
  }
}

export function getAllContextTokens(): Record<string, string> {
  loadContextTokens();
  return { ...tokenCache };
}
