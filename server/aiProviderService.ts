import crypto from "node:crypto";
import type { RowDataPacket } from "mysql2/promise";
import { getPool } from "./mysqlApi";

export type AiProviderMode = "gemini" | "custom";

export interface AiProviderProfileRow {
  id: string;
  name: string;
  base_url: string;
  chat_route: string;
  models_route: string;
  model: string;
  api_key_enc: string | null;
  auth_header_name: string;
  auth_prefix: string;
  custom_headers_json: string | null;
  supports_tools: number;
  temperature: number | null;
  timeout_ms: number;
  created_at?: Date | string;
  updated_at?: Date | string;
}

export interface PublicAiProviderProfile {
  id: string;
  name: string;
  baseUrl: string;
  chatRoute: string;
  modelsRoute: string;
  resolvedChatUrl: string;
  resolvedModelsUrl: string;
  model: string;
  hasApiKey: boolean;
  apiKeyHint: string;
  apiKeySource: "db" | "env" | "none";
  authHeaderName: string;
  authPrefix: string;
  customHeaders: Record<string, string>;
  supportsTools: boolean;
  temperature: number | null;
  timeoutMs: number;
  updatedAt: string | null;
}

export interface ResolvedCustomAiProfile {
  id: string;
  name: string;
  baseUrl: string;
  chatRoute: string;
  modelsRoute: string;
  resolvedChatUrl: string;
  resolvedModelsUrl: string;
  model: string;
  apiKey: string;
  apiKeySource: "db" | "env" | "none";
  authHeaderName: string;
  authPrefix: string;
  customHeaders: Record<string, string>;
  supportsTools: boolean;
  temperature: number | null;
  timeoutMs: number;
}

export interface AiProviderState {
  activeMode: AiProviderMode;
  activeProfileId: string | null;
  geminiConfigured: boolean;
  geminiModel: string;
  profiles: PublicAiProviderProfile[];
  envFallbackAvailable: boolean;
}

const GEMINI_DEFAULT_MODEL = "gemini-helium";

const FORBIDDEN_CUSTOM_HEADERS = new Set([
  "host",
  "content-length",
  "connection",
  "transfer-encoding",
  "cookie",
  "set-cookie",
  "accept-encoding",
]);

let tablesReady = false;
let tablesPromise: Promise<void> | null = null;

// Deterministic server-side AES-256-GCM key derived from server secrets (never exposed to clients)
const deriveEncryptionKey = (): Buffer => {
  const material =
    process.env.AI_CONFIG_ENCRYPTION_KEY ||
    process.env.SESSION_SECRET ||
    process.env.DATABASE_URL ||
    process.env.MYSQL_PASSWORD ||
    "autolead-local-ai-config-key-v1";
  return crypto.createHash("sha256").update(`autolead:ai-provider:${material}`).digest();
};

export const encryptSecret = (plain: string): string => {
  const value = String(plain || "").trim();
  if (!value) return "";
  const iv = crypto.randomBytes(12);
  const key = deriveEncryptionKey();
  const cipher = crypto.createCipheriv("aes-256-gcm", key, iv);
  const encrypted = Buffer.concat([cipher.update(value, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `v1:${iv.toString("base64")}:${tag.toString("base64")}:${encrypted.toString("base64")}`;
};

export const decryptSecret = (enc: string | null | undefined): string => {
  const raw = String(enc || "").trim();
  if (!raw) return "";
  if (!raw.startsWith("v1:")) {
    // Support legacy/unencrypted migration gracefully
    return raw;
  }
  try {
    const parts = raw.split(":");
    if (parts.length !== 4) return "";
    const iv = Buffer.from(parts[1], "base64");
    const tag = Buffer.from(parts[2], "base64");
    const data = Buffer.from(parts[3], "base64");
    const key = deriveEncryptionKey();
    const decipher = crypto.createDecipheriv("aes-256-gcm", key, iv);
    decipher.setAuthTag(tag);
    const decrypted = Buffer.concat([decipher.update(data), decipher.final()]);
    return decrypted.toString("utf8");
  } catch {
    return "";
  }
};

export const maskSecret = (secret: string): string => {
  const s = String(secret || "").trim();
  if (!s) return "";
  if (s.length <= 8) return "••••";
  return `${s.slice(0, 4)}••••${s.slice(-4)}`;
};

export const ensureAiProviderTables = async (): Promise<void> => {
  if (tablesReady) return;
  if (tablesPromise) return tablesPromise;
  tablesPromise = (async () => {
    const db = getPool();
    await db.query(`
      CREATE TABLE IF NOT EXISTS \`ai_provider_config\` (
        \`id\` TINYINT NOT NULL,
        \`active_mode\` VARCHAR(32) NOT NULL DEFAULT 'gemini',
        \`active_profile_id\` VARCHAR(96) NULL,
        \`updated_by\` VARCHAR(120) NULL,
        \`updated_at\` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        PRIMARY KEY (\`id\`)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `);

    await db.query(`
      CREATE TABLE IF NOT EXISTS \`ai_provider_profiles\` (
        \`id\` VARCHAR(96) NOT NULL,
        \`name\` VARCHAR(140) NOT NULL,
        \`base_url\` VARCHAR(500) NOT NULL,
        \`chat_route\` VARCHAR(200) NOT NULL DEFAULT '/chat/completions',
        \`models_route\` VARCHAR(200) NOT NULL DEFAULT '/models',
        \`model\` VARCHAR(180) NOT NULL,
        \`api_key_enc\` TEXT NULL,
        \`auth_header_name\` VARCHAR(80) NOT NULL DEFAULT 'Authorization',
        \`auth_prefix\` VARCHAR(40) NOT NULL DEFAULT 'Bearer ',
        \`custom_headers_json\` TEXT NULL,
        \`supports_tools\` TINYINT(1) NOT NULL DEFAULT 1,
        \`temperature\` DECIMAL(4,2) NULL,
        \`timeout_ms\` INT NOT NULL DEFAULT 60000,
        \`created_at\` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
        \`updated_at\` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        PRIMARY KEY (\`id\`)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `);

    await db.query(
      `INSERT IGNORE INTO \`ai_provider_config\` (id, active_mode, active_profile_id) VALUES (1, 'gemini', NULL)`
    );
    tablesReady = true;
  })().finally(() => {
    tablesPromise = null;
  });
  return tablesPromise;
};

// =====================================================================
// SSRF-Safe URL & Route Validation / Joining
// =====================================================================

export const validateBaseUrl = (rawUrl: string): URL => {
  const trimmed = String(rawUrl || "").trim();
  if (!trimmed) {
    throw new Error("آدرس پایه (Base URL) الزامی است.");
  }
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new Error("فرمت Base URL نامعتبر است. مثال صحیح: https://ai.liara.ir/api/.../v1");
  }
  if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
    throw new Error("فقط پروتکل‌های https:// و http:// مجاز هستند.");
  }
  const host = parsed.hostname.toLowerCase();
  if (
    host === "169.254.169.254" ||
    host === "169.254.170.2" ||
    host === "metadata.google.internal" ||
    host === "metadata" ||
    host === "0.0.0.0" ||
    host.startsWith("169.254.") ||
    host === "fd00:ec2::254"
  ) {
    throw new Error("آدرس واردشده به دلایل امنیتی مجاز نیست.");
  }
  return parsed;
};

export const normalizeRoutePath = (rawRoute: string | undefined, fallback: string): string => {
  const trimmed = String(rawRoute ?? fallback).trim();
  if (!trimmed) return "";
  if (trimmed.includes("://") || trimmed.startsWith("//") || trimmed.includes("..")) {
    throw new Error("مسیر (Route) نامعتبر است؛ باید یک مسیر نسبی مثل /chat/completions باشد.");
  }
  return trimmed.startsWith("/") ? trimmed : `/${trimmed}`;
};

export const joinProviderUrl = (baseUrl: string, route: string): string => {
  const parsed = validateBaseUrl(baseUrl);
  const cleanBase = parsed.toString().replace(/\/+$/, "");
  const cleanRoute = normalizeRoutePath(route, "");
  if (!cleanRoute) return cleanBase;
  // Avoid duplicating trailing route if admin pasted full endpoint URL as baseUrl
  if (cleanBase.toLowerCase().endsWith(cleanRoute.toLowerCase())) {
    return cleanBase;
  }
  return `${cleanBase}${cleanRoute}`;
};

export const parseCustomHeaders = (raw: unknown): Record<string, string> => {
  let obj: Record<string, unknown> = {};
  if (typeof raw === "string" && raw.trim()) {
    try {
      const p = JSON.parse(raw);
      if (p && typeof p === "object" && !Array.isArray(p)) {
        obj = p as Record<string, unknown>;
      }
    } catch {
      throw new Error("هدرهای سفارشی باید یک JSON معتبر باشند.");
    }
  } else if (raw && typeof raw === "object" && !Array.isArray(raw)) {
    obj = raw as Record<string, unknown>;
  }
  const clean: Record<string, string> = {};
  for (const [k, v] of Object.entries(obj)) {
    const key = String(k || "").trim();
    if (!key || !/^[A-Za-z0-9-]+$/.test(key)) continue;
    if (FORBIDDEN_CUSTOM_HEADERS.has(key.toLowerCase())) continue;
    clean[key] = String(v ?? "").trim().slice(0, 500);
  }
  return clean;
};

const resolveEnvKeyForUrl = (baseUrl: string): { key: string; isEnv: boolean } => {
  try {
    const host = new URL(baseUrl).hostname.toLowerCase();
    if ((host === "ai.liara.ir" || host.endsWith(".liara.ir")) && process.env.LIARA_API_KEY?.trim()) {
      return { key: process.env.LIARA_API_KEY.trim(), isEnv: true };
    }
    if (host === "api.openai.com" && process.env.OPENAI_API_KEY?.trim()) {
      return { key: process.env.OPENAI_API_KEY.trim(), isEnv: true };
    }
    const envBase = String(process.env.CUSTOM_AI_BASE_URL || "").trim();
    if (envBase && process.env.CUSTOM_AI_API_KEY?.trim()) {
      try {
        if (new URL(envBase).hostname.toLowerCase() === host) {
          return { key: process.env.CUSTOM_AI_API_KEY.trim(), isEnv: true };
        }
      } catch {
        // ignore invalid env base
      }
    }
  } catch {
    // ignore invalid URL
  }
  return { key: "", isEnv: false };
};

const mapRowToResolved = (row: AiProviderProfileRow): ResolvedCustomAiProfile => {
  const dbKey = decryptSecret(row.api_key_enc);
  let apiKey = dbKey;
  let apiKeySource: "db" | "env" | "none" = dbKey ? "db" : "none";
  if (!apiKey) {
    const envFallback = resolveEnvKeyForUrl(row.base_url);
    if (envFallback.key) {
      apiKey = envFallback.key;
      apiKeySource = "env";
    }
  }
  const chatRoute = row.chat_route || "/chat/completions";
  const modelsRoute = row.models_route || "/models";
  let resolvedChatUrl = row.base_url;
  let resolvedModelsUrl = "";
  try {
    resolvedChatUrl = joinProviderUrl(row.base_url, chatRoute);
    resolvedModelsUrl = modelsRoute ? joinProviderUrl(row.base_url, modelsRoute) : "";
  } catch {
    resolvedChatUrl = row.base_url;
  }
  let customHeaders: Record<string, string> = {};
  try {
    customHeaders = parseCustomHeaders(row.custom_headers_json || "");
  } catch {
    customHeaders = {};
  }
  return {
    id: String(row.id),
    name: String(row.name || "Custom AI"),
    baseUrl: String(row.base_url || ""),
    chatRoute,
    modelsRoute,
    resolvedChatUrl,
    resolvedModelsUrl,
    model: String(row.model || ""),
    apiKey,
    apiKeySource,
    authHeaderName: String(row.auth_header_name || "Authorization"),
    authPrefix: row.auth_prefix ?? "Bearer ",
    customHeaders,
    supportsTools: Boolean(row.supports_tools),
    temperature:
      row.temperature === null || row.temperature === undefined ? null : Number(row.temperature),
    timeoutMs: Math.max(5000, Math.min(180000, Number(row.timeout_ms || 60000))),
  };
};

export const toPublicProfile = (p: ResolvedCustomAiProfile, updatedAt?: string | null): PublicAiProviderProfile => ({
  id: p.id,
  name: p.name,
  baseUrl: p.baseUrl,
  chatRoute: p.chatRoute,
  modelsRoute: p.modelsRoute,
  resolvedChatUrl: p.resolvedChatUrl,
  resolvedModelsUrl: p.resolvedModelsUrl,
  model: p.model,
  hasApiKey: Boolean(p.apiKey),
  apiKeyHint: maskSecret(p.apiKey),
  apiKeySource: p.apiKeySource,
  authHeaderName: p.authHeaderName,
  authPrefix: p.authPrefix,
  customHeaders: p.customHeaders,
  supportsTools: p.supportsTools,
  temperature: p.temperature,
  timeoutMs: p.timeoutMs,
  updatedAt: updatedAt ?? null,
});

// Optional env-only fallback profile (when admin sets CUSTOM_AI_BASE_URL + CUSTOM_AI_MODEL in .env)
export const getEnvFallbackCustomProfile = (): ResolvedCustomAiProfile | null => {
  const baseUrl = String(process.env.CUSTOM_AI_BASE_URL || "").trim();
  const model = String(process.env.CUSTOM_AI_MODEL || "").trim();
  if (!baseUrl || !model) return null;
  try {
    const chatRoute = normalizeRoutePath(process.env.CUSTOM_AI_CHAT_ROUTE, "/chat/completions");
    const modelsRoute = normalizeRoutePath(process.env.CUSTOM_AI_MODELS_ROUTE, "/models");
    const envKey = String(process.env.CUSTOM_AI_API_KEY || "").trim() || resolveEnvKeyForUrl(baseUrl).key;
    return {
      id: "env-custom",
      name: "سرویس سفارشی (ENV)",
      baseUrl,
      chatRoute,
      modelsRoute,
      resolvedChatUrl: joinProviderUrl(baseUrl, chatRoute),
      resolvedModelsUrl: modelsRoute ? joinProviderUrl(baseUrl, modelsRoute) : "",
      model,
      apiKey: envKey,
      apiKeySource: envKey ? "env" : "none",
      authHeaderName: "Authorization",
      authPrefix: "Bearer ",
      customHeaders: {},
      supportsTools: true,
      temperature: null,
      timeoutMs: 60000,
    };
  } catch {
    return null;
  }
};

// =====================================================================
// Database Read / Write Operations
// =====================================================================

export const getAiProviderState = async (): Promise<AiProviderState> => {
  await ensureAiProviderTables();
  const db = getPool();
  const [[cfgRows], [profileRows]] = await Promise.all([
    db.query<RowDataPacket[]>("SELECT active_mode, active_profile_id FROM `ai_provider_config` WHERE id = 1 LIMIT 1"),
    db.query<RowDataPacket[]>("SELECT * FROM `ai_provider_profiles` ORDER BY updated_at DESC, created_at DESC"),
  ]);

  const cfg: Record<string, any> = cfgRows[0] || {};
  const activeMode: AiProviderMode = String(cfg.active_mode) === "custom" ? "custom" : "gemini";
  const activeProfileId = cfg.active_profile_id ? String(cfg.active_profile_id) : null;

  const profiles = (profileRows as AiProviderProfileRow[]).map((row) =>
    toPublicProfile(mapRowToResolved(row), row.updated_at ? new Date(row.updated_at).toISOString() : null)
  );

  return {
    activeMode,
    activeProfileId,
    geminiConfigured: Boolean(String(process.env.GEMINI_API_KEY || "").trim()),
    geminiModel: GEMINI_DEFAULT_MODEL,
    profiles,
    envFallbackAvailable: Boolean(getEnvFallbackCustomProfile()),
  };
};

export const getActiveCustomAiProfile = async (
  overrideProfileId?: string | null
): Promise<ResolvedCustomAiProfile | null> => {
  await ensureAiProviderTables();
  const db = getPool();

  if (overrideProfileId && overrideProfileId !== "env-custom") {
    const [rows] = await db.execute<RowDataPacket[]>(
      "SELECT * FROM `ai_provider_profiles` WHERE id = ? LIMIT 1",
      [overrideProfileId]
    );
    if (rows[0]) return mapRowToResolved(rows[0] as AiProviderProfileRow);
    return null;
  }
  if (overrideProfileId === "env-custom") {
    return getEnvFallbackCustomProfile();
  }

  const [cfgRows] = await db.query<RowDataPacket[]>(
    "SELECT active_mode, active_profile_id FROM `ai_provider_config` WHERE id = 1 LIMIT 1"
  );
  const cfg = cfgRows[0];
  if (!cfg || String(cfg.active_mode) !== "custom") return null;

  const pid = cfg.active_profile_id ? String(cfg.active_profile_id) : "";
  if (pid === "env-custom") return getEnvFallbackCustomProfile();

  if (pid) {
    const [rows] = await db.execute<RowDataPacket[]>(
      "SELECT * FROM `ai_provider_profiles` WHERE id = ? LIMIT 1",
      [pid]
    );
    if (rows[0]) return mapRowToResolved(rows[0] as AiProviderProfileRow);
  }
  const [fallbackRows] = await db.query<RowDataPacket[]>(
    "SELECT * FROM `ai_provider_profiles` ORDER BY updated_at DESC LIMIT 1"
  );
  if (fallbackRows[0]) return mapRowToResolved(fallbackRows[0] as AiProviderProfileRow);
  return getEnvFallbackCustomProfile();
};

export const setActiveAiProvider = async (
  mode: AiProviderMode,
  activeProfileId: string | null,
  updatedBy: string
): Promise<AiProviderState> => {
  await ensureAiProviderTables();
  const db = getPool();
  const cleanMode: AiProviderMode = mode === "custom" ? "custom" : "gemini";
  let cleanProfileId: string | null = activeProfileId ? String(activeProfileId).trim() : null;

  if (cleanMode === "custom" && cleanProfileId && cleanProfileId !== "env-custom") {
    const [rows] = await db.execute<RowDataPacket[]>(
      "SELECT id FROM `ai_provider_profiles` WHERE id = ? LIMIT 1",
      [cleanProfileId]
    );
    if (!rows[0]) {
      throw new Error("پروفایل انتخاب‌شده یافت نشد.");
    }
  }
  if (cleanMode === "custom" && !cleanProfileId) {
    const [rows] = await db.query<RowDataPacket[]>(
      "SELECT id FROM `ai_provider_profiles` ORDER BY updated_at DESC LIMIT 1"
    );
    if (rows[0]) {
      cleanProfileId = String(rows[0].id);
    } else if (getEnvFallbackCustomProfile()) {
      cleanProfileId = "env-custom";
    } else {
      throw new Error("ابتدا یک پروفایل URL و Route سفارشی ثبت کنید.");
    }
  }

  await db.execute(
    "UPDATE `ai_provider_config` SET active_mode = ?, active_profile_id = ?, updated_by = ? WHERE id = 1",
    [cleanMode, cleanProfileId, updatedBy.slice(0, 120)]
  );
  return getAiProviderState();
};

export interface SaveProfileInput {
  name: string;
  baseUrl: string;
  chatRoute?: string;
  modelsRoute?: string;
  model: string;
  apiKey?: string;
  clearApiKey?: boolean;
  authHeaderName?: string;
  authPrefix?: string;
  customHeaders?: Record<string, string> | string;
  supportsTools?: boolean;
  temperature?: number | null;
  timeoutMs?: number;
}

const sanitizeAuthHeader = (raw: string | undefined): string => {
  const s = String(raw || "Authorization").trim();
  if (!/^[A-Za-z0-9-]+$/.test(s)) {
    throw new Error("نام هدر احراز هویت نامعتبر است.");
  }
  return s.slice(0, 80);
};

export const createAiProviderProfile = async (
  input: SaveProfileInput,
  setAsActive = false,
  updatedBy = "admin"
): Promise<PublicAiProviderProfile> => {
  await ensureAiProviderTables();
  const name = String(input.name || "").trim().slice(0, 140);
  if (!name) throw new Error("نام پروفایل الزامی است.");
  const parsedBase = validateBaseUrl(input.baseUrl);
  const cleanBase = parsedBase.toString().replace(/\/+$/, "");
  const chatRoute = normalizeRoutePath(input.chatRoute, "/chat/completions");
  const modelsRoute = normalizeRoutePath(input.modelsRoute, "/models");
  const model = String(input.model || "").trim().slice(0, 180);
  if (!model) throw new Error("نام مدل (Model) الزامی است.");
  const authHeaderName = sanitizeAuthHeader(input.authHeaderName);
  const authPrefix = input.authPrefix !== undefined ? String(input.authPrefix).slice(0, 40) : "Bearer ";
  const customHeaders = parseCustomHeaders(input.customHeaders);
  const supportsTools = input.supportsTools === undefined ? 1 : input.supportsTools ? 1 : 0;
  const temperature =
    input.temperature === null || input.temperature === undefined || String(input.temperature) === ""
      ? null
      : Math.max(0, Math.min(2, Number(input.temperature)));
  const timeoutMs = Math.max(5000, Math.min(180000, Math.floor(Number(input.timeoutMs || 60000))));
  const apiKeyPlain = String(input.apiKey || "").trim();
  const apiKeyEnc = apiKeyPlain ? encryptSecret(apiKeyPlain) : null;

  const id = `aip-${Date.now()}-${crypto.randomBytes(4).toString("hex")}`;
  const db = getPool();
  await db.execute(
    `INSERT INTO \`ai_provider_profiles\`
      (id, name, base_url, chat_route, models_route, model, api_key_enc, auth_header_name, auth_prefix, custom_headers_json, supports_tools, temperature, timeout_ms)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      id,
      name,
      cleanBase,
      chatRoute,
      modelsRoute,
      model,
      apiKeyEnc,
      authHeaderName,
      authPrefix,
      Object.keys(customHeaders).length ? JSON.stringify(customHeaders) : null,
      supportsTools,
      Number.isFinite(temperature as number) ? temperature : null,
      timeoutMs,
    ]
  );

  if (setAsActive) {
    await db.execute(
      "UPDATE `ai_provider_config` SET active_mode = 'custom', active_profile_id = ?, updated_by = ? WHERE id = 1",
      [id, updatedBy.slice(0, 120)]
    );
  }

  const [rows] = await db.execute<RowDataPacket[]>(
    "SELECT * FROM `ai_provider_profiles` WHERE id = ? LIMIT 1",
    [id]
  );
  return toPublicProfile(mapRowToResolved(rows[0] as AiProviderProfileRow), new Date().toISOString());
};

export const updateAiProviderProfile = async (
  id: string,
  input: SaveProfileInput
): Promise<PublicAiProviderProfile> => {
  await ensureAiProviderTables();
  const db = getPool();
  const [existingRows] = await db.execute<RowDataPacket[]>(
    "SELECT * FROM `ai_provider_profiles` WHERE id = ? LIMIT 1",
    [id]
  );
  if (!existingRows[0]) {
    throw new Error("پروفایل مورد نظر یافت نشد.");
  }
  const existing = existingRows[0] as AiProviderProfileRow;

  const name = String(input.name || existing.name).trim().slice(0, 140);
  if (!name) throw new Error("نام پروفایل الزامی است.");
  const parsedBase = validateBaseUrl(input.baseUrl || existing.base_url);
  const cleanBase = parsedBase.toString().replace(/\/+$/, "");
  const chatRoute = normalizeRoutePath(
    input.chatRoute !== undefined ? input.chatRoute : existing.chat_route,
    "/chat/completions"
  );
  const modelsRoute = normalizeRoutePath(
    input.modelsRoute !== undefined ? input.modelsRoute : existing.models_route,
    "/models"
  );
  const model = String(input.model || existing.model).trim().slice(0, 180);
  if (!model) throw new Error("نام مدل (Model) الزامی است.");
  const authHeaderName = sanitizeAuthHeader(
    input.authHeaderName !== undefined ? input.authHeaderName : existing.auth_header_name
  );
  const authPrefix =
    input.authPrefix !== undefined ? String(input.authPrefix).slice(0, 40) : existing.auth_prefix;
  const customHeaders =
    input.customHeaders !== undefined
      ? parseCustomHeaders(input.customHeaders)
      : parseCustomHeaders(existing.custom_headers_json || "");
  const supportsTools =
    input.supportsTools !== undefined ? (input.supportsTools ? 1 : 0) : existing.supports_tools;
  const temperature =
    input.temperature === undefined
      ? existing.temperature
      : input.temperature === null || String(input.temperature) === ""
      ? null
      : Math.max(0, Math.min(2, Number(input.temperature)));
  const timeoutMs =
    input.timeoutMs !== undefined
      ? Math.max(5000, Math.min(180000, Math.floor(Number(input.timeoutMs))))
      : existing.timeout_ms;

  let apiKeyEnc = existing.api_key_enc;
  if (input.clearApiKey) {
    apiKeyEnc = null;
  } else if (typeof input.apiKey === "string" && input.apiKey.trim()) {
    apiKeyEnc = encryptSecret(input.apiKey.trim());
  }

  await db.execute(
    `UPDATE \`ai_provider_profiles\`
     SET name = ?, base_url = ?, chat_route = ?, models_route = ?, model = ?, api_key_enc = ?, auth_header_name = ?, auth_prefix = ?, custom_headers_json = ?, supports_tools = ?, temperature = ?, timeout_ms = ?
     WHERE id = ?`,
    [
      name,
      cleanBase,
      chatRoute,
      modelsRoute,
      model,
      apiKeyEnc,
      authHeaderName,
      authPrefix,
      Object.keys(customHeaders).length ? JSON.stringify(customHeaders) : null,
      supportsTools,
      temperature !== null && Number.isFinite(Number(temperature)) ? Number(temperature) : null,
      timeoutMs,
      id,
    ]
  );

  const [rows] = await db.execute<RowDataPacket[]>(
    "SELECT * FROM `ai_provider_profiles` WHERE id = ? LIMIT 1",
    [id]
  );
  return toPublicProfile(mapRowToResolved(rows[0] as AiProviderProfileRow), new Date().toISOString());
};

export const deleteAiProviderProfile = async (id: string): Promise<void> => {
  await ensureAiProviderTables();
  const db = getPool();
  const [res] = await db.execute<any>("DELETE FROM `ai_provider_profiles` WHERE id = ?", [id]);
  if (!res?.affectedRows) {
    throw new Error("پروفایل مورد نظر یافت نشد.");
  }
  await db.execute(
    "UPDATE `ai_provider_config` SET active_mode = 'gemini', active_profile_id = NULL WHERE id = 1 AND active_profile_id = ?",
    [id]
  );
};

// =====================================================================
// OpenAI-Compatible HTTP Client (Zero extra deps, supports custom routes)
// =====================================================================

const buildRequestHeaders = (profile: ResolvedCustomAiProfile): Record<string, string> => {
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    Accept: "application/json",
    ...profile.customHeaders,
  };
  if (profile.apiKey) {
    const headerName = profile.authHeaderName || "Authorization";
    const prefix = profile.authPrefix ?? "Bearer ";
    headers[headerName] = `${prefix}${profile.apiKey}`;
  }
  return headers;
};

export interface OpenAiToolCall {
  id: string;
  type: "function";
  function: {
    name: string;
    arguments: string;
  };
}

export interface OpenAiChatMessage {
  role: "system" | "user" | "assistant" | "tool";
  content: string | null;
  tool_calls?: OpenAiToolCall[];
  tool_call_id?: string;
  name?: string;
}

export interface OpenAiToolDef {
  type: "function";
  function: {
    name: string;
    description: string;
    parameters: Record<string, any>;
  };
}

const extractOpenAiMessageContent = (content: unknown): string => {
  if (typeof content === "string") return content;
  if (Array.isArray(content)) {
    return content
      .map((part: any) => {
        if (typeof part === "string") return part;
        if (part && typeof part.text === "string") return part.text;
        return "";
      })
      .filter(Boolean)
      .join("\n");
  }
  return "";
};

const formatUpstreamError = (status: number, bodyText: string, endpointUrl: string): string => {
  let detail = "";
  try {
    const parsed = JSON.parse(bodyText);
    detail =
      parsed?.error?.message ||
      parsed?.message ||
      parsed?.detail ||
      (typeof parsed?.error === "string" ? parsed.error : "");
  } catch {
    detail = bodyText.slice(0, 240);
  }
  detail = String(detail || "").replace(/\s+/g, " ").trim().slice(0, 260);
  if (status === 401 || status === 403) {
    return `احراز هویت با سرویس سفارشی ناموفق بود (HTTP ${status}). کلید API یا هدر احراز هویت را بررسی کنید.${detail ? ` — ${detail}` : ""}`;
  }
  if (status === 404) {
    return `مسیر API یافت نشد (HTTP 404): ${endpointUrl} — Base URL و Chat Route را بررسی کنید.`;
  }
  if (status === 429) {
    return `سقف درخواست سرویس هوش مصنوعی سفارشی تکمیل شده است (HTTP 429).${detail ? ` — ${detail}` : ""}`;
  }
  return `خطا از سرویس هوش مصنوعی سفارشی (HTTP ${status})${detail ? `: ${detail}` : ""}`;
};

export const callOpenAiCompatibleChat = async (
  profile: ResolvedCustomAiProfile,
  payload: {
    messages: OpenAiChatMessage[];
    tools?: OpenAiToolDef[];
    maxTokens?: number;
  }
): Promise<{
  content: string;
  toolCalls: OpenAiToolCall[];
  modelUsed: string;
  rawFinishReason: string | null;
}> => {
  const endpointUrl = joinProviderUrl(profile.baseUrl, profile.chatRoute || "/chat/completions");
  const body: Record<string, any> = {
    model: profile.model,
    messages: payload.messages,
  };
  if (profile.temperature !== null && Number.isFinite(profile.temperature)) {
    body.temperature = profile.temperature;
  }
  if (payload.maxTokens) {
    body.max_tokens = payload.maxTokens;
  }
  if (payload.tools && payload.tools.length > 0 && profile.supportsTools) {
    body.tools = payload.tools;
    body.tool_choice = "auto";
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), profile.timeoutMs || 60000);

  let response: Response;
  try {
    response = await fetch(endpointUrl, {
      method: "POST",
      headers: buildRequestHeaders(profile),
      body: JSON.stringify(body),
      signal: controller.signal,
    });
  } catch (err: any) {
    clearTimeout(timer);
    if (err?.name === "AbortError") {
      throw new Error(`زمان انتظار برای پاسخ سرویس سفارشی به پایان رسید (${Math.round((profile.timeoutMs || 60000) / 1000)} ثانیه).`);
    }
    throw new Error(`عدم امکان اتصال به ${endpointUrl}: ${err?.message || "خطای شبکه"}`);
  } finally {
    clearTimeout(timer);
  }

  const rawText = await response.text();
  if (!response.ok) {
    throw new Error(formatUpstreamError(response.status, rawText, endpointUrl));
  }

  let data: any;
  try {
    data = JSON.parse(rawText);
  } catch {
    throw new Error(`پاسخ دریافتی از ${endpointUrl} JSON معتبر نبود.`);
  }

  const choice = Array.isArray(data?.choices) ? data.choices[0] : null;
  const msg = choice?.message || data?.message || {};
  const content = extractOpenAiMessageContent(msg?.content ?? data?.output_text ?? "");
  const toolCalls: OpenAiToolCall[] = Array.isArray(msg?.tool_calls)
    ? msg.tool_calls
        .filter((tc: any) => tc && tc.function && typeof tc.function.name === "string")
        .map((tc: any, idx: number) => ({
          id: String(tc.id || `call_${Date.now()}_${idx}`),
          type: "function" as const,
          function: {
            name: String(tc.function.name),
            arguments:
              typeof tc.function.arguments === "string"
                ? tc.function.arguments
                : JSON.stringify(tc.function.arguments || {}),
          },
        }))
    : [];

  return {
    content: content.trim(),
    toolCalls,
    modelUsed: String(data?.model || profile.model),
    rawFinishReason: choice?.finish_reason ? String(choice.finish_reason) : null,
  };
};

// Build a ResolvedCustomAiProfile from unsaved draft input (or merge existing DB key if editing)
export const resolveProfileForTesting = async (
  input: Partial<SaveProfileInput> & { profileId?: string }
): Promise<ResolvedCustomAiProfile> => {
  let existing: ResolvedCustomAiProfile | null = null;
  if (input.profileId) {
    existing = await getActiveCustomAiProfile(input.profileId);
  }
  const baseUrl = String(input.baseUrl || existing?.baseUrl || "").trim();
  const parsedBase = validateBaseUrl(baseUrl);
  const cleanBase = parsedBase.toString().replace(/\/+$/, "");
  const chatRoute = normalizeRoutePath(
    input.chatRoute !== undefined ? input.chatRoute : existing?.chatRoute,
    "/chat/completions"
  );
  const modelsRoute = normalizeRoutePath(
    input.modelsRoute !== undefined ? input.modelsRoute : existing?.modelsRoute,
    "/models"
  );
  const model = String(input.model || existing?.model || "").trim();
  const incomingKey = typeof input.apiKey === "string" ? input.apiKey.trim() : "";
  let apiKey = incomingKey || existing?.apiKey || "";
  let apiKeySource: "db" | "env" | "none" = incomingKey
    ? "db"
    : existing?.apiKeySource || "none";
  if (!apiKey) {
    const envFallback = resolveEnvKeyForUrl(cleanBase);
    if (envFallback.key) {
      apiKey = envFallback.key;
      apiKeySource = "env";
    }
  }
  return {
    id: existing?.id || "draft",
    name: String(input.name || existing?.name || "Draft"),
    baseUrl: cleanBase,
    chatRoute,
    modelsRoute,
    resolvedChatUrl: joinProviderUrl(cleanBase, chatRoute),
    resolvedModelsUrl: modelsRoute ? joinProviderUrl(cleanBase, modelsRoute) : "",
    model,
    apiKey,
    apiKeySource,
    authHeaderName: sanitizeAuthHeader(
      input.authHeaderName !== undefined ? input.authHeaderName : existing?.authHeaderName
    ),
    authPrefix:
      input.authPrefix !== undefined ? String(input.authPrefix).slice(0, 40) : existing?.authPrefix ?? "Bearer ",
    customHeaders:
      input.customHeaders !== undefined
        ? parseCustomHeaders(input.customHeaders)
        : existing?.customHeaders || {},
    supportsTools:
      input.supportsTools !== undefined ? Boolean(input.supportsTools) : existing?.supportsTools ?? true,
    temperature:
      input.temperature === undefined
        ? existing?.temperature ?? null
        : input.temperature === null || String(input.temperature) === ""
        ? null
        : Math.max(0, Math.min(2, Number(input.temperature))),
    timeoutMs: Math.max(5000, Math.min(60000, Number(input.timeoutMs || existing?.timeoutMs || 25000))),
  };
};

export const testCustomProviderConnection = async (
  profile: ResolvedCustomAiProfile
): Promise<{
  ok: boolean;
  latencyMs: number;
  endpointUrl: string;
  model: string;
  sampleReply?: string;
  error?: string;
}> => {
  if (!profile.model) {
    return {
      ok: false,
      latencyMs: 0,
      endpointUrl: profile.resolvedChatUrl,
      model: "",
      error: "نام مدل (Model) وارد نشده است.",
    };
  }
  const start = Date.now();
  try {
    const res = await callOpenAiCompatibleChat(
      { ...profile, supportsTools: false },
      {
        messages: [
          {
            role: "user",
            content: "فقط در یک جمله بسیار کوتاه فارسی بگو اتصال برقرار است.",
          },
        ],
        maxTokens: 60,
      }
    );
    return {
      ok: true,
      latencyMs: Date.now() - start,
      endpointUrl: profile.resolvedChatUrl,
      model: res.modelUsed || profile.model,
      sampleReply: res.content || "OK",
    };
  } catch (err: any) {
    return {
      ok: false,
      latencyMs: Date.now() - start,
      endpointUrl: profile.resolvedChatUrl,
      model: profile.model,
      error: err?.message || "خطا در تست اتصال",
    };
  }
};

export const fetchCustomProviderModels = async (
  profile: ResolvedCustomAiProfile
): Promise<{ ok: boolean; endpointUrl: string; models: string[]; error?: string }> => {
  if (!profile.modelsRoute) {
    return { ok: false, endpointUrl: "", models: [], error: "مسیر لیست مدل‌ها (Models Route) خالی است." };
  }
  const endpointUrl = joinProviderUrl(profile.baseUrl, profile.modelsRoute);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), Math.min(profile.timeoutMs || 20000, 20000));
  try {
    const res = await fetch(endpointUrl, {
      method: "GET",
      headers: buildRequestHeaders(profile),
      signal: controller.signal,
    });
    const text = await res.text();
    if (!res.ok) {
      return {
        ok: false,
        endpointUrl,
        models: [],
        error: formatUpstreamError(res.status, text, endpointUrl),
      };
    }
    const json = JSON.parse(text);
    const list = Array.isArray(json?.data)
      ? json.data
      : Array.isArray(json?.models)
      ? json.models
      : Array.isArray(json)
      ? json
      : [];
    const models = Array.from(
      new Set(
        list
          .map((item: any) => (typeof item === "string" ? item : item?.id || item?.name || ""))
          .map((s: any) => String(s || "").trim())
          .filter(Boolean)
      )
    ).slice(0, 120) as string[];
    return { ok: true, endpointUrl, models };
  } catch (err: any) {
    return {
      ok: false,
      endpointUrl,
      models: [],
      error: err?.name === "AbortError" ? "زمان انتظار دریافت لیست مدل‌ها به پایان رسید." : err?.message || "خطا در دریافت مدل‌ها",
    };
  } finally {
    clearTimeout(timer);
  }
};
