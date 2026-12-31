import crypto from "node:crypto";
import fs from "node:fs";
import https from "node:https";
import http from "node:http";
import path from "node:path";
import net from "node:net";
import type express from "express";
import type { Pool, ResultSetHeader, RowDataPacket } from "mysql2/promise";
import { HttpsProxyAgent } from "https-proxy-agent";
import { SocksProxyAgent } from "socks-proxy-agent";
import { getPool, extractSession, resolveActualTableName } from "./mysqlApi";
import { getInventoryItems } from "./systemNotifications";
import { generateSmartAutoReply, isGeminiConfigured } from "./geminiClient";

export type OmniChannel = "telegram" | "bale" | "whatsapp" | "chatbox";
export type OmniMediaType = "text" | "photo" | "video" | "voice" | "audio" | "document";

export interface OmniBotConfigRow extends RowDataPacket {
  id: number;
  telegram_bot_token: string | null;
  telegram_proxy_url: string | null;
  telegram_proxy_enabled: number;
  telegram_polling_enabled: number;
  bale_bot_token: string | null;
  bale_polling_enabled: number;
  auto_reply_enabled: number;
  ai_enabled: number;
  ai_system_prompt: string | null;
  ai_include_inventory: number;
  ai_include_prices: number;
  ai_channels_json: string | null;
  global_override_enabled: number;
  global_override_message: string | null;
  global_override_channels_json: string | null;
  global_override_start_hour: number | null;
  global_override_end_hour: number | null;
  chatbox_enabled: number;
  chatbox_title: string | null;
  chatbox_welcome: string | null;
  chatbox_primary_color: string | null;
  chatbox_allowed_origins: string | null;
  updated_by: string | null;
  updated_at: string | null;
}

const UPLOAD_ROOT = path.resolve(process.cwd(), "uploads", "omni_media");
const ALLOWED_UPLOAD_MIMES = new Map<string, string>([
  ["image/jpeg", ".jpg"],
  ["image/png", ".png"],
  ["image/webp", ".webp"],
  ["image/gif", ".gif"],
  ["video/mp4", ".mp4"],
  ["video/webm", ".webm"],
  ["audio/ogg", ".ogg"],
  ["audio/mpeg", ".mp3"],
  ["audio/wav", ".wav"],
  ["audio/webm", ".webm"],
  ["audio/mp4", ".m4a"],
  ["application/pdf", ".pdf"],
  ["application/vnd.openxmlformats-officedocument.wordprocessingml.document", ".docx"],
  ["application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", ".xlsx"],
  ["text/plain", ".txt"],
]);

const ensureUploadDir = () => {
  if (!fs.existsSync(UPLOAD_ROOT)) {
    fs.mkdirSync(UPLOAD_ROOT, { recursive: true });
  }
};

export const maskSecret = (val?: string | null): string | null => {
  const s = String(val || "").trim();
  if (!s) return null;
  if (s.length <= 4) return "••••";
  return `••••${s.slice(-4)}`;
};

const maskProxyUrl = (raw?: string | null): string => {
  const s = String(raw || "").trim();
  if (!s) return "";
  try {
    const u = new URL(s);
    if (u.username || u.password) {
      u.username = u.username ? "••••" : "";
      u.password = u.password ? "••••" : "";
      return u.toString();
    }
    return s;
  } catch {
    return "";
  }
};

export const validateProxyUrl = (raw: string): { ok: true; value: string } | { ok: false; error: string } => {
  const trimmed = raw.trim();
  if (!trimmed) return { ok: true, value: "" };
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return { ok: false, error: "فرمت آدرس پروکسی نامعتبر است (مثال: http://127.0.0.1:7890 یا socks5://user:pass@host:1080)." };
  }
  const allowedProtocols = new Set(["http:", "https:", "socks:", "socks4:", "socks4a:", "socks5:", "socks5h:"]);
  if (!allowedProtocols.has(parsed.protocol.toLowerCase())) {
    return { ok: false, error: "پروتکل پروکسی باید یکی از http, https, socks4 یا socks5 باشد." };
  }
  if (!parsed.hostname) {
    return { ok: false, error: "نام میزبان (host) پروکسی مشخص نشده است." };
  }
  return { ok: true, value: trimmed };
};

const isPrivateIp = (host: string): boolean => {
  const clean = host.replace(/^\[|\]$/g, "").toLowerCase();
  if (clean === "localhost" || clean.endsWith(".localhost") || clean.endsWith(".local")) return true;
  const ipType = net.isIP(clean);
  if (ipType === 4) {
    const parts = clean.split(".").map(Number);
    if (parts[0] === 10) return true;
    if (parts[0] === 127) return true;
    if (parts[0] === 0) return true;
    if (parts[0] === 169 && parts[1] === 254) return true;
    if (parts[0] === 172 && parts[1] >= 16 && parts[1] <= 31) return true;
    if (parts[0] === 192 && parts[1] === 168) return true;
    return false;
  }
  if (ipType === 6) {
    if (clean === "::1" || clean.startsWith("fe80:") || clean.startsWith("fc") || clean.startsWith("fd")) return true;
  }
  return false;
};

export const validateExternalMediaUrl = (raw: string): { ok: true; value: string } | { ok: false; error: string } => {
  const trimmed = raw.trim();
  if (!trimmed) return { ok: true, value: "" };
  // Allow internal saved media references
  if (trimmed.startsWith("/api/omni/media/") || trimmed.startsWith("/api/whatsapp/media/")) {
    return { ok: true, value: trimmed };
  }
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return { ok: false, error: "آدرس فایل چندرسانه‌ای نامعتبر است." };
  }
  if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
    return { ok: false, error: "آدرس فایل باید با https یا http شروع شود." };
  }
  if (isPrivateIp(parsed.hostname)) {
    return { ok: false, error: "استفاده از آدرس‌های داخلی/خصوصی برای بارگذاری رسانه مجاز نیست." };
  }
  return { ok: true, value: parsed.toString() };
};

export const saveBase64MediaFile = (
  dataUrl: string,
  originalName?: string
): { filename: string; mime: string; relUrl: string; buffer: Buffer; fullPath: string } => {
  const match = String(dataUrl || "").match(/^data:([a-zA-Z0-9.+\-\/]+);base64,([A-Za-z0-9+/=\s]+)$/);
  if (!match) {
    throw new Error("فرمت فایل پیوست (Base64 Data URL) نامعتبر است.");
  }
  const mime = match[1].toLowerCase().trim();
  const ext = ALLOWED_UPLOAD_MIMES.get(mime);
  if (!ext) {
    throw new Error(`نوع فایل «${mime}» پشتیبانی نمی‌شود.`);
  }
  const rawBase64 = match[2].replace(/\s+/g, "");
  const buffer = Buffer.from(rawBase64, "base64");
  if (buffer.length === 0) throw new Error("فایل خالی است.");
  if (buffer.length > 20 * 1024 * 1024) {
    throw new Error("حداکثر حجم مجاز پیوست ۲۰ مگابایت است.");
  }
  ensureUploadDir();
  const safeBase = crypto.randomUUID();
  const storedName = `${safeBase}${ext}`;
  const fullPath = path.resolve(UPLOAD_ROOT, storedName);
  if (!fullPath.startsWith(UPLOAD_ROOT + path.sep)) {
    throw new Error("مسیر فایل نامعتبر است.");
  }
  fs.writeFileSync(fullPath, buffer);
  const displayName = String(originalName || storedName)
    .replace(/[^\p{L}\p{N}._-]/gu, "_")
    .slice(0, 120);
  return {
    filename: displayName || storedName,
    mime,
    relUrl: `/api/omni/media/${storedName}`,
    buffer,
    fullPath,
  };
};

// =====================================================================
// Database Schema
// =====================================================================

let omniTablesReady = false;
let omniTablesPromise: Promise<void> | null = null;

export const ensureOmnichannelTables = async (): Promise<void> => {
  if (omniTablesReady) return;
  if (omniTablesPromise) return omniTablesPromise;
  omniTablesPromise = (async () => {
    const db = getPool();

    await db.query(`
      CREATE TABLE IF NOT EXISTS \`omni_bot_config\` (
        \`id\` INT NOT NULL,
        \`telegram_bot_token\` TEXT NULL,
        \`telegram_proxy_url\` TEXT NULL,
        \`telegram_proxy_enabled\` TINYINT(1) NOT NULL DEFAULT 0,
        \`telegram_polling_enabled\` TINYINT(1) NOT NULL DEFAULT 0,
        \`bale_bot_token\` TEXT NULL,
        \`bale_polling_enabled\` TINYINT(1) NOT NULL DEFAULT 0,
        \`auto_reply_enabled\` TINYINT(1) NOT NULL DEFAULT 1,
        \`ai_enabled\` TINYINT(1) NOT NULL DEFAULT 0,
        \`ai_system_prompt\` TEXT NULL,
        \`ai_include_inventory\` TINYINT(1) NOT NULL DEFAULT 1,
        \`ai_include_prices\` TINYINT(1) NOT NULL DEFAULT 1,
        \`ai_channels_json\` VARCHAR(255) NOT NULL DEFAULT '["telegram","bale","whatsapp","chatbox"]',
        \`global_override_enabled\` TINYINT(1) NOT NULL DEFAULT 0,
        \`global_override_message\` TEXT NULL,
        \`global_override_channels_json\` VARCHAR(255) NOT NULL DEFAULT '["telegram","bale","whatsapp","chatbox"]',
        \`global_override_start_hour\` INT NULL,
        \`global_override_end_hour\` INT NULL,
        \`chatbox_enabled\` TINYINT(1) NOT NULL DEFAULT 1,
        \`chatbox_title\` VARCHAR(150) NOT NULL DEFAULT 'پشتیبانی آنلاین',
        \`chatbox_welcome\` TEXT NULL,
        \`chatbox_primary_color\` VARCHAR(20) NOT NULL DEFAULT '#0284c7',
        \`chatbox_allowed_origins\` TEXT NULL,
        \`updated_by\` VARCHAR(128) NULL,
        \`updated_at\` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        PRIMARY KEY (\`id\`)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `);

    await db.query(`
      INSERT IGNORE INTO \`omni_bot_config\` (\`id\`, \`chatbox_welcome\`, \`ai_system_prompt\`)
      VALUES (
        1,
        'سلام! خوش آمدید. چطور می‌توانیم در خرید خودرو یا استعلام قیمت به شما کمک کنیم؟',
        'شما کارشناس فروش هوشمند AutoLead هستید. به فارسی روان، کوتاه و محترمانه پاسخ دهید. هنگام پرسش درباره موجودی یا قیمت فقط به داده‌های لحظه‌ای ارائه‌شده استناد کنید.'
      )
    `);

    await db.query(`
      CREATE TABLE IF NOT EXISTS \`omni_channels\` (
        \`id\` INT NOT NULL AUTO_INCREMENT,
        \`platform\` VARCHAR(20) NOT NULL,
        \`chat_id\` VARCHAR(128) NOT NULL,
        \`title\` VARCHAR(255) NOT NULL,
        \`username\` VARCHAR(128) NULL,
        \`chat_type\` VARCHAR(32) NOT NULL DEFAULT 'channel',
        \`is_active\` TINYINT(1) NOT NULL DEFAULT 1,
        \`created_by\` VARCHAR(128) NULL,
        \`created_at\` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
        PRIMARY KEY (\`id\`),
        UNIQUE KEY \`uniq_omni_platform_chat\` (\`platform\`, \`chat_id\`)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `);

    await db.query(`
      CREATE TABLE IF NOT EXISTS \`omni_conversations\` (
        \`id\` INT NOT NULL AUTO_INCREMENT,
        \`channel\` VARCHAR(20) NOT NULL,
        \`external_chat_id\` VARCHAR(191) NOT NULL,
        \`owner_username\` VARCHAR(128) NOT NULL DEFAULT '',
        \`display_name\` VARCHAR(255) NOT NULL DEFAULT '',
        \`username_handle\` VARCHAR(128) NULL,
        \`phone\` VARCHAR(40) NULL,
        \`crm_contact_id\` INT NULL,
        \`last_message_text\` TEXT NULL,
        \`last_message_at\` DATETIME NULL,
        \`unread_count\` INT NOT NULL DEFAULT 0,
        \`ai_paused\` TINYINT(1) NOT NULL DEFAULT 0,
        \`status\` VARCHAR(24) NOT NULL DEFAULT 'open',
        \`created_at\` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
        \`updated_at\` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        PRIMARY KEY (\`id\`),
        UNIQUE KEY \`uniq_omni_conv\` (\`channel\`, \`external_chat_id\`, \`owner_username\`),
        KEY \`idx_omni_conv_last\` (\`last_message_at\`),
        KEY \`idx_omni_conv_owner\` (\`owner_username\`)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `);

    await db.query(`
      CREATE TABLE IF NOT EXISTS \`omni_messages\` (
        \`id\` BIGINT NOT NULL AUTO_INCREMENT,
        \`conversation_id\` INT NOT NULL,
        \`channel\` VARCHAR(20) NOT NULL,
        \`direction\` VARCHAR(8) NOT NULL,
        \`sender_type\` VARCHAR(16) NOT NULL,
        \`sender_name\` VARCHAR(160) NULL,
        \`message_type\` VARCHAR(20) NOT NULL DEFAULT 'text',
        \`text_content\` LONGTEXT NULL,
        \`media_url\` VARCHAR(1000) NULL,
        \`media_mime\` VARCHAR(120) NULL,
        \`media_filename\` VARCHAR(255) NULL,
        \`external_message_id\` VARCHAR(191) NULL,
        \`status\` VARCHAR(24) NOT NULL DEFAULT 'sent',
        \`metadata_json\` TEXT NULL,
        \`created_at\` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
        PRIMARY KEY (\`id\`),
        KEY \`idx_omni_msg_conv\` (\`conversation_id\`, \`id\`),
        KEY \`idx_omni_msg_ext\` (\`channel\`, \`external_message_id\`)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `);

    await db.query(`
      CREATE TABLE IF NOT EXISTS \`omni_auto_reply_rules\` (
        \`id\` INT NOT NULL AUTO_INCREMENT,
        \`name\` VARCHAR(180) NOT NULL,
        \`enabled\` TINYINT(1) NOT NULL DEFAULT 1,
        \`priority\` INT NOT NULL DEFAULT 10,
        \`channel\` VARCHAR(20) NOT NULL DEFAULT 'all',
        \`match_type\` VARCHAR(20) NOT NULL DEFAULT 'contains',
        \`trigger_keyword\` VARCHAR(500) NOT NULL DEFAULT '',
        \`reply_text\` LONGTEXT NOT NULL,
        \`include_inventory\` TINYINT(1) NOT NULL DEFAULT 0,
        \`include_prices\` TINYINT(1) NOT NULL DEFAULT 0,
        \`created_by\` VARCHAR(128) NULL,
        \`updated_at\` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        PRIMARY KEY (\`id\`)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `);

    await db.query(`
      CREATE TABLE IF NOT EXISTS \`omni_broadcast_logs\` (
        \`id\` INT NOT NULL AUTO_INCREMENT,
        \`platform\` VARCHAR(20) NOT NULL,
        \`target_chat_ids_json\` TEXT NOT NULL,
        \`media_type\` VARCHAR(20) NOT NULL DEFAULT 'text',
        \`text_content\` LONGTEXT NULL,
        \`media_url\` VARCHAR(1000) NULL,
        \`results_json\` LONGTEXT NULL,
        \`sent_by\` VARCHAR(128) NULL,
        \`created_at\` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
        PRIMARY KEY (\`id\`)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `);

    await db.query(`
      CREATE TABLE IF NOT EXISTS \`omni_media_blobs\` (
        \`id\` VARCHAR(80) NOT NULL,
        \`mime\` VARCHAR(120) NOT NULL,
        \`filename\` VARCHAR(255) NOT NULL,
        \`data\` LONGBLOB NOT NULL,
        \`owner_username\` VARCHAR(128) NOT NULL DEFAULT '',
        \`created_at\` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
        PRIMARY KEY (\`id\`)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `);

    omniTablesReady = true;
  })().finally(() => {
    omniTablesPromise = null;
  });
  return omniTablesPromise;
};

// =====================================================================
// Config Loader (falls back to crm_messaging_config for Bale Bot Token)
// =====================================================================

const getOmniConfigInternal = async (db: Pool): Promise<OmniBotConfigRow> => {
  await ensureOmnichannelTables();
  const [rows] = await db.query<OmniBotConfigRow[]>("SELECT * FROM `omni_bot_config` WHERE id = 1 LIMIT 1");
  const row = rows[0] || ({ id: 1 } as OmniBotConfigRow);

  // Fallback Bale bot token from existing crm_messaging_config if not overridden
  if (!String(row.bale_bot_token || "").trim()) {
    try {
      const [mRows] = await db.query<RowDataPacket[]>(
        "SELECT bot_token FROM `crm_messaging_config` WHERE id = 1 LIMIT 1"
      );
      const fallbackToken = String(mRows[0]?.bot_token || process.env.BALE_BOT_TOKEN || "").trim();
      if (fallbackToken) {
        row.bale_bot_token = fallbackToken;
      }
    } catch {
      // ignore if crm_messaging_config not yet created
    }
  }
  if (!String(row.telegram_bot_token || "").trim() && process.env.TELEGRAM_BOT_TOKEN) {
    row.telegram_bot_token = String(process.env.TELEGRAM_BOT_TOKEN).trim();
  }
  return row;
};

// =====================================================================
// Low-level HTTP/HTTPS request with optional Proxy Agent (Telegram)
// =====================================================================

const buildMultipartBody = (
  fields: Record<string, string | number | boolean | undefined>,
  file?: { fieldName: string; buffer: Buffer; filename: string; contentType: string }
): { body: Buffer; contentType: string } => {
  const boundary = "----AutoLeadBoundary" + crypto.randomBytes(12).toString("hex");
  const parts: Buffer[] = [];
  for (const [key, val] of Object.entries(fields)) {
    if (val === undefined || val === null) continue;
    parts.push(
      Buffer.from(
        `--${boundary}\r\nContent-Disposition: form-data; name="${key}"\r\n\r\n${String(val)}\r\n`,
        "utf8"
      )
    );
  }
  if (file) {
    const safeName = file.filename.replace(/["\r\n]/g, "_");
    parts.push(
      Buffer.from(
        `--${boundary}\r\nContent-Disposition: form-data; name="${file.fieldName}"; filename="${safeName}"\r\nContent-Type: ${file.contentType}\r\n\r\n`,
        "utf8"
      )
    );
    parts.push(file.buffer);
    parts.push(Buffer.from("\r\n", "utf8"));
  }
  parts.push(Buffer.from(`--${boundary}--\r\n`, "utf8"));
  return {
    body: Buffer.concat(parts),
    contentType: `multipart/form-data; boundary=${boundary}`,
  };
};

const createProxyAgent = (proxyUrl?: string | null) => {
  const raw = String(proxyUrl || "").trim();
  if (!raw) return undefined;
  const validated = validateProxyUrl(raw);
  if (!validated.ok || !validated.value) return undefined;
  const lower = validated.value.toLowerCase();
  if (lower.startsWith("socks")) {
    return new SocksProxyAgent(validated.value);
  }
  return new HttpsProxyAgent(validated.value);
};

const httpRequestJson = (
  targetUrl: string,
  options: {
    method?: string;
    headers?: Record<string, string>;
    body?: Buffer | string;
    agent?: any;
    timeoutMs?: number;
  } = {}
): Promise<{ status: number; data: any }> => {
  return new Promise((resolve, reject) => {
    const parsed = new URL(targetUrl);
    const lib = parsed.protocol === "https:" ? https : http;
    const req = lib.request(
      parsed,
      {
        method: options.method || "GET",
        headers: options.headers,
        agent: options.agent,
        timeout: options.timeoutMs || 25000,
      },
      (res) => {
        const chunks: Buffer[] = [];
        res.on("data", (chunk) => chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk)));
        res.on("end", () => {
          const text = Buffer.concat(chunks).toString("utf8");
          let data: any = {};
          try {
            data = text ? JSON.parse(text) : {};
          } catch {
            data = { rawText: text };
          }
          resolve({ status: res.statusCode || 500, data });
        });
      }
    );
    req.on("timeout", () => {
      req.destroy(new Error("اتصال به سرور پیام‌رسان به دلیل طولانی شدن قطع شد (Timeout)."));
    });
    req.on("error", (err) => reject(err));
    if (options.body) req.write(options.body);
    req.end();
  });
};

export const callTelegramApi = async (
  cfg: OmniBotConfigRow,
  method: string,
  payload?: Record<string, any>,
  file?: { fieldName: string; buffer: Buffer; filename: string; contentType: string },
  override?: { token?: string; proxyUrl?: string; proxyEnabled?: boolean }
): Promise<any> => {
  const token = String(override?.token ?? cfg.telegram_bot_token ?? "").trim();
  if (!token) throw new Error("توکن ربات تلگرام تنظیم نشده است.");
  if (!/^\d{5,}:[A-Za-z0-9_-]{20,}$/.test(token)) {
    throw new Error("فرمت توکن ربات تلگرام نامعتبر است.");
  }
  const useProxy = override?.proxyEnabled ?? Boolean(cfg.telegram_proxy_enabled);
  const proxyUrl = useProxy ? String(override?.proxyUrl ?? cfg.telegram_proxy_url ?? "").trim() : "";
  const agent = proxyUrl ? createProxyAgent(proxyUrl) : undefined;
  const url = `https://api.telegram.org/bot${token}/${method}`;

  let body: Buffer | string | undefined;
  const headers: Record<string, string> = {};
  if (file) {
    const mp = buildMultipartBody(payload || {}, file);
    body = mp.body;
    headers["Content-Type"] = mp.contentType;
    headers["Content-Length"] = String(mp.body.length);
  } else if (payload) {
    const json = JSON.stringify(payload);
    body = Buffer.from(json, "utf8");
    headers["Content-Type"] = "application/json";
    headers["Content-Length"] = String(body.length);
  }

  const res = await httpRequestJson(url, {
    method: payload || file ? "POST" : "GET",
    headers,
    body,
    agent,
    timeoutMs: method === "getUpdates" ? 35000 : 25000,
  });

  if (res.status >= 400 || res.data?.ok === false) {
    throw new Error(res.data?.description || `خطای API تلگرام (HTTP ${res.status})`);
  }
  return res.data?.result;
};

export const callBaleBotApi = async (
  cfg: OmniBotConfigRow,
  method: string,
  payload?: Record<string, any>,
  file?: { fieldName: string; buffer: Buffer; filename: string; contentType: string },
  overrideToken?: string
): Promise<any> => {
  const token = String(overrideToken ?? cfg.bale_bot_token ?? "").trim();
  if (!token) throw new Error("توکن ربات بله تنظیم نشده است.");
  const url = `https://tapi.bale.ai/bot${token}/${method}`;

  let body: Buffer | string | undefined;
  const headers: Record<string, string> = {};
  if (file) {
    const mp = buildMultipartBody(payload || {}, file);
    body = mp.body;
    headers["Content-Type"] = mp.contentType;
    headers["Content-Length"] = String(mp.body.length);
  } else if (payload) {
    const json = JSON.stringify(payload);
    body = Buffer.from(json, "utf8");
    headers["Content-Type"] = "application/json";
    headers["Content-Length"] = String(body.length);
  }

  const res = await httpRequestJson(url, {
    method: payload || file ? "POST" : "GET",
    headers,
    body,
    timeoutMs: 25000,
  });

  if (res.status >= 400 || res.data?.ok === false) {
    throw new Error(res.data?.description || `خطای API ربات بله (HTTP ${res.status})`);
  }
  return res.data?.result;
};

const sendBotMediaOrText = async (
  platform: "telegram" | "bale",
  cfg: OmniBotConfigRow,
  chatId: string,
  opts: {
    mediaType: OmniMediaType;
    text?: string;
    mediaUrl?: string;
    file?: { buffer: Buffer; filename: string; contentType: string };
  }
): Promise<any> => {
  const caller = platform === "telegram" ? callTelegramApi : callBaleBotApi;
  const text = String(opts.text || "").trim();
  const type = opts.mediaType || "text";

  if (type === "text" || (!opts.file && !opts.mediaUrl)) {
    return caller(cfg, "sendMessage", { chat_id: chatId, text });
  }

  const methodMap: Record<Exclude<OmniMediaType, "text">, { method: string; field: string }> = {
    photo: { method: "sendPhoto", field: "photo" },
    video: { method: "sendVideo", field: "video" },
    voice: { method: "sendVoice", field: "voice" },
    audio: { method: "sendAudio", field: "audio" },
    document: { method: "sendDocument", field: "document" },
  };
  const info = methodMap[type];

  if (opts.file) {
    return caller(
      cfg,
      info.method,
      { chat_id: chatId, caption: text || undefined },
      { fieldName: info.field, ...opts.file }
    );
  }

  const urlCheck = validateExternalMediaUrl(String(opts.mediaUrl || ""));
  if (urlCheck.ok === false) throw new Error(urlCheck.error);
  return caller(cfg, info.method, {
    chat_id: chatId,
    [info.field]: urlCheck.value,
    caption: text || undefined,
  });
};

// =====================================================================
// WhatsApp Sender Hook (registered by whatsappService.ts)
// =====================================================================

type WhatsAppSendHandler = (params: {
  ownerUsername: string;
  jidOrPhone: string;
  mediaType: OmniMediaType;
  text?: string;
  file?: { buffer: Buffer; filename: string; contentType: string };
  mediaUrl?: string;
}) => Promise<{ externalMessageId?: string }>;

let whatsappSendHandler: WhatsAppSendHandler | null = null;
export const registerWhatsAppSender = (handler: WhatsAppSendHandler) => {
  whatsappSendHandler = handler;
};

// =====================================================================
// Inventory & Prices Context Builders for AI / Rules
// =====================================================================

const buildLiveInventoryContext = async (db: Pool): Promise<string> => {
  try {
    const items = await getInventoryItems(db, resolveActualTableName, 25);
    if (!items.length) return "در حال حاضر موردی در لیست موجودی ثبت نشده است.";
    return items
      .map(
        (it, idx) =>
          `${idx + 1}. ${it.carName}${it.modelYear ? ` (${it.modelYear})` : ""} | ${it.saleType} | رنگ: ${it.colors || "-"} | تحویل: ${it.deliveryTime || "-"} | پیش‌پرداخت/قیمت: ${it.priceFormatted} | وضعیت: ${it.status}`
      )
      .join("\n");
  } catch {
    return "";
  }
};

const buildLivePricesContext = async (db: Pool): Promise<string> => {
  try {
    const table = await resolveActualTableName(db, "prices");
    const [rows] = await db.query<RowDataPacket[]>(
      `SELECT model_name, price_text, status, source_name FROM \`${table}\` ORDER BY id DESC LIMIT 40`
    );
    if (!rows.length) return "";
    return rows
      .map((r) => `- ${r.model_name}: ${r.price_text} (${r.status || "بازار"} - ${r.source_name || ""})`)
      .join("\n");
  } catch {
    return "";
  }
};

// =====================================================================
// CRM Contact Auto-Matching Helper
// =====================================================================

const normalizePhoneTail = (raw?: string | null): string => {
  const digits = String(raw || "")
    .replace(/[۰-۹]/g, (d) => String("۰۱۲۳۴۵۶۷۸۹".indexOf(d)))
    .replace(/\D/g, "");
  return digits.length >= 10 ? digits.slice(-10) : "";
};

const findMatchingCrmContactId = async (
  db: Pool,
  phone?: string | null,
  _name?: string | null
): Promise<number | null> => {
  const tail = normalizePhoneTail(phone);
  if (!tail) return null;
  try {
    const table = await resolveActualTableName(db, "contacts");
    const [cols] = await db.query<RowDataPacket[]>(
      `SELECT COLUMN_NAME FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ?`,
      [table]
    );
    const colNames = cols.map((c) => String(c.COLUMN_NAME));
    const phoneCol =
      colNames.find((c) => c.toLowerCase() === "phone") ||
      colNames.find((c) => c.toLowerCase() === "mobile") ||
      colNames.find((c) => c.toLowerCase().includes("phone"));
    if (!phoneCol) return null;
    const [rows] = await db.query<RowDataPacket[]>(
      `SELECT id FROM \`${table}\` WHERE REPLACE(REPLACE(REPLACE(\`${phoneCol}\`, ' ', ''), '-', ''), '+98', '0') LIKE ? ORDER BY id DESC LIMIT 1`,
      [`%${tail}`]
    );
    return rows[0]?.id ? Number(rows[0].id) : null;
  } catch {
    return null;
  }
};

// =====================================================================
// Auto-Reply Engine (Global Override -> Keyword Rules -> Gemini AI)
// =====================================================================

const getTehranHour = (): number => {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: "Asia/Tehran",
    hour: "2-digit",
    hour12: false,
  }).formatToParts(new Date());
  const h = Number(parts.find((p) => p.type === "hour")?.value || 0);
  return h === 24 ? 0 : h;
};

const parseChannelList = (json?: string | null): string[] => {
  if (!json) return ["telegram", "bale", "whatsapp", "chatbox"];
  try {
    const arr = JSON.parse(json);
    return Array.isArray(arr) ? arr.map((x) => String(x).toLowerCase()) : [];
  } catch {
    return ["telegram", "bale", "whatsapp", "chatbox"];
  }
};

export const evaluateAutoReply = async (params: {
  db: Pool;
  channel: OmniChannel;
  text: string;
  senderName?: string;
  conversationId?: number;
  aiPaused?: boolean;
  dryRun?: boolean;
}): Promise<{ reply: string; source: "global_override" | "rule" | "ai"; ruleName?: string } | null> => {
  const text = String(params.text || "").trim();
  if (!text) return null;

  const cfg = await getOmniConfigInternal(params.db);
  if (!cfg.auto_reply_enabled && !params.dryRun) return null;

  // 1. Global override rule (reply to ALL messages under special conditions/schedule)
  if (cfg.global_override_enabled && String(cfg.global_override_message || "").trim()) {
    const allowed = parseChannelList(cfg.global_override_channels_json);
    if (allowed.includes(params.channel) || allowed.includes("all")) {
      const startH = cfg.global_override_start_hour;
      const endH = cfg.global_override_end_hour;
      let withinWindow = true;
      if (startH !== null && endH !== null && startH !== undefined && endH !== undefined) {
        const nowH = getTehranHour();
        withinWindow =
          startH <= endH ? nowH >= startH && nowH < endH : nowH >= startH || nowH < endH;
      }
      if (withinWindow) {
        return {
          reply: String(cfg.global_override_message).trim(),
          source: "global_override",
          ruleName: "پاسخ سراسری (شرایط ویژه)",
        };
      }
    }
  }

  // 2. Keyword automation rules (equals / contains / starts_with / all)
  const [rules] = await params.db.query<RowDataPacket[]>(
    "SELECT * FROM `omni_auto_reply_rules` WHERE enabled = 1 ORDER BY priority ASC, id ASC"
  );
  const normText = text.toLowerCase().replace(/\u200c/g, " ").replace(/\s+/g, " ").trim();

  for (const r of rules) {
    const ruleCh = String(r.channel || "all").toLowerCase();
    if (ruleCh !== "all" && ruleCh !== params.channel) continue;

    const matchType = String(r.match_type || "contains").toLowerCase();
    const rawKeywords = String(r.trigger_keyword || "")
      .split(/[,\n،]+/)
      .map((k) => k.toLowerCase().replace(/\u200c/g, " ").replace(/\s+/g, " ").trim())
      .filter(Boolean);

    let matched = false;
    if (matchType === "all") {
      matched = true;
    } else if (rawKeywords.length > 0) {
      if (matchType === "equals") matched = rawKeywords.some((k) => normText === k);
      else if (matchType === "starts_with") matched = rawKeywords.some((k) => normText.startsWith(k));
      else matched = rawKeywords.some((k) => normText.includes(k));
    }

    if (matched) {
      let reply = String(r.reply_text || "").trim();
      if (r.include_inventory) {
        const inv = await buildLiveInventoryContext(params.db);
        if (inv) reply = `${reply}\n\n${inv}`;
      }
      if (r.include_prices) {
        const pr = await buildLivePricesContext(params.db);
        if (pr) reply = `${reply}\n\n${pr}`;
      }
      if (reply) {
        return { reply, source: "rule", ruleName: String(r.name || "قانون کلیدواژه") };
      }
    }
  }

  // 3. Gemini AI smart auto-reply
  if (cfg.ai_enabled && !params.aiPaused && isGeminiConfigured()) {
    const allowedAi = parseChannelList(cfg.ai_channels_json);
    if (allowedAi.includes(params.channel) || allowedAi.includes("all")) {
      let recentHistory: Array<{ direction: "in" | "out"; text: string }> = [];
      if (params.conversationId) {
        const [histRows] = await params.db.query<RowDataPacket[]>(
          "SELECT direction, text_content FROM `omni_messages` WHERE conversation_id = ? AND text_content IS NOT NULL ORDER BY id DESC LIMIT 10",
          [params.conversationId]
        );
        recentHistory = histRows
          .reverse()
          .map((m) => ({
            direction: (m.direction === "out" ? "out" : "in") as "in" | "out",
            text: String(m.text_content || ""),
          }))
          .filter((m) => m.text.trim().length > 0);
      }

      const [inventoryContext, pricesContext] = await Promise.all([
        cfg.ai_include_inventory ? buildLiveInventoryContext(params.db) : Promise.resolve(""),
        cfg.ai_include_prices ? buildLivePricesContext(params.db) : Promise.resolve(""),
      ]);

      const aiReply = await generateSmartAutoReply({
        userMessage: text,
        channel: params.channel,
        senderName: params.senderName,
        systemPrompt: cfg.ai_system_prompt || undefined,
        inventoryContext,
        pricesContext,
        recentHistory,
      });

      return { reply: aiReply, source: "ai", ruleName: "هوش مصنوعی (Gemini)" };
    }
  }

  return null;
};

// =====================================================================
// Shared Inbound Message Ingestion & Auto-Reply Pipeline
// (Used by Telegram Poller, Bale Poller, Site Chatbox, AND WhatsApp!)
// =====================================================================

export const ingestIncomingMessage = async (params: {
  channel: OmniChannel;
  externalChatId: string;
  ownerUsername?: string;
  displayName?: string;
  usernameHandle?: string;
  phone?: string;
  messageType?: OmniMediaType;
  textContent?: string;
  mediaUrl?: string;
  mediaMime?: string;
  mediaFilename?: string;
  externalMessageId?: string;
  skipAutoReply?: boolean;
}): Promise<{ conversationId: number; messageId: number; autoReplySent?: string }> => {
  const db = getPool();
  await ensureOmnichannelTables();

  const owner = String(params.ownerUsername || "").trim();
  const chatId = String(params.externalChatId || "").trim();
  const msgType = params.messageType || "text";
  const text = String(params.textContent || "").trim();
  const summaryText =
    text ||
    (msgType === "photo"
      ? "[تصویر]"
      : msgType === "video"
      ? "[ویدئو]"
      : msgType === "voice"
      ? "[پیام صوتی]"
      : msgType === "audio"
      ? "[فایل صوتی]"
      : msgType === "document"
      ? `[فایل: ${params.mediaFilename || "پیوست"}]`
      : "");

  // Deduplicate by external_message_id if provided
  if (params.externalMessageId) {
    const [dup] = await db.query<RowDataPacket[]>(
      "SELECT id, conversation_id FROM `omni_messages` WHERE channel = ? AND external_message_id = ? LIMIT 1",
      [params.channel, params.externalMessageId]
    );
    if (dup[0]) {
      return { conversationId: Number(dup[0].conversation_id), messageId: Number(dup[0].id) };
    }
  }

  const matchedCrmId = await findMatchingCrmContactId(db, params.phone, params.displayName);

  await db.execute(
    `INSERT INTO \`omni_conversations\`
      (channel, external_chat_id, owner_username, display_name, username_handle, phone, crm_contact_id, last_message_text, last_message_at, unread_count, status)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, NOW(), 1, 'open')
     ON DUPLICATE KEY UPDATE
      display_name = IF(VALUES(display_name) <> '', VALUES(display_name), display_name),
      username_handle = COALESCE(NULLIF(VALUES(username_handle), ''), username_handle),
      phone = COALESCE(NULLIF(VALUES(phone), ''), phone),
      crm_contact_id = COALESCE(crm_contact_id, VALUES(crm_contact_id)),
      last_message_text = VALUES(last_message_text),
      last_message_at = NOW(),
      unread_count = unread_count + 1,
      status = 'open'`,
    [
      params.channel,
      chatId,
      owner,
      String(params.displayName || chatId).slice(0, 255),
      params.usernameHandle || null,
      params.phone || null,
      matchedCrmId,
      summaryText.slice(0, 500),
    ]
  );

  const [convRows] = await db.query<RowDataPacket[]>(
    "SELECT id, ai_paused FROM `omni_conversations` WHERE channel = ? AND external_chat_id = ? AND owner_username = ? LIMIT 1",
    [params.channel, chatId, owner]
  );
  const conversationId = Number(convRows[0].id);
  const aiPaused = Boolean(convRows[0].ai_paused);

  const [msgResult] = await db.execute<ResultSetHeader>(
    `INSERT INTO \`omni_messages\`
      (conversation_id, channel, direction, sender_type, sender_name, message_type, text_content, media_url, media_mime, media_filename, external_message_id, status)
     VALUES (?, ?, 'in', 'user', ?, ?, ?, ?, ?, ?, ?, 'received')`,
    [
      conversationId,
      params.channel,
      String(params.displayName || chatId).slice(0, 160),
      msgType,
      text || null,
      params.mediaUrl || null,
      params.mediaMime || null,
      params.mediaFilename || null,
      params.externalMessageId || null,
    ]
  );

  const messageId = Number(msgResult.insertId);
  let autoReplySent: string | undefined;

  if (!params.skipAutoReply && text) {
    try {
      const decision = await evaluateAutoReply({
        db,
        channel: params.channel,
        text,
        senderName: params.displayName,
        conversationId,
        aiPaused,
      });

      if (decision?.reply) {
        await sendOutboundToConversation(conversationId, {
          text: decision.reply,
          mediaType: "text",
          senderType: decision.source === "ai" ? "ai" : "rule",
          senderName: decision.ruleName || "پاسخگویی خودکار",
          ownerUsername: owner,
          isAdmin: true,
        });
        autoReplySent = decision.reply;
      }
    } catch (err: any) {
      console.warn("Auto-reply error:", err?.message || err);
    }
  }

  return { conversationId, messageId, autoReplySent };
};

export const sendOutboundToConversation = async (
  conversationId: number,
  opts: {
    text?: string;
    mediaType?: OmniMediaType;
    mediaUrl?: string;
    mediaDataUrl?: string;
    mediaFilename?: string;
    senderType?: "agent" | "bot" | "ai" | "rule";
    senderName?: string;
    ownerUsername?: string;
    isAdmin?: boolean;
  }
): Promise<{ message: any }> => {
  const db = getPool();
  await ensureOmnichannelTables();

  const [convRows] = await db.query<RowDataPacket[]>(
    "SELECT * FROM `omni_conversations` WHERE id = ? LIMIT 1",
    [conversationId]
  );
  const conv = convRows[0];
  if (!conv) throw new Error("گفتگو یافت نشد.");

  // Enforce per-user ownership on WhatsApp conversations
  if (
    conv.channel === "whatsapp" &&
    !opts.isAdmin &&
    conv.owner_username &&
    conv.owner_username !== opts.ownerUsername
  ) {
    throw new Error("دسترسی به این گفتگوی واتساپ مجاز نیست.");
  }

  let storedMediaUrl = opts.mediaUrl ? String(opts.mediaUrl).trim() : "";
  let fileForSend: { buffer: Buffer; filename: string; contentType: string } | undefined;
  let mediaMime: string | null = null;
  let mediaFilename: string | null = opts.mediaFilename || null;

  if (opts.mediaDataUrl) {
    const saved = saveBase64MediaFile(opts.mediaDataUrl, opts.mediaFilename);
    storedMediaUrl = saved.relUrl;
    fileForSend = { buffer: saved.buffer, filename: saved.filename, contentType: saved.mime };
    mediaMime = saved.mime;
    mediaFilename = saved.filename;
  }

  const mediaType: OmniMediaType = opts.mediaType || (fileForSend ? "document" : "text");
  const text = String(opts.text || "").trim();
  if (!text && !fileForSend && !storedMediaUrl) {
    throw new Error("متن پیام یا فایل پیوست الزامی است.");
  }

  const cfg = await getOmniConfigInternal(db);
  let externalMessageId: string | null = null;

  if (conv.channel === "telegram") {
    const res = await sendBotMediaOrText("telegram", cfg, String(conv.external_chat_id), {
      mediaType,
      text,
      mediaUrl: storedMediaUrl || undefined,
      file: fileForSend,
    });
    externalMessageId = res?.message_id ? String(res.message_id) : null;
  } else if (conv.channel === "bale") {
    const res = await sendBotMediaOrText("bale", cfg, String(conv.external_chat_id), {
      mediaType,
      text,
      mediaUrl: storedMediaUrl || undefined,
      file: fileForSend,
    });
    externalMessageId = res?.message_id ? String(res.message_id) : null;
  } else if (conv.channel === "whatsapp") {
    if (!whatsappSendHandler) {
      throw new Error("سرویس واتساپ در دسترس نیست.");
    }
    const res = await whatsappSendHandler({
      ownerUsername: String(conv.owner_username || opts.ownerUsername || ""),
      jidOrPhone: String(conv.external_chat_id),
      mediaType,
      text,
      file: fileForSend,
      mediaUrl: storedMediaUrl || undefined,
    });
    externalMessageId = res.externalMessageId || null;
  } else if (conv.channel === "chatbox") {
    // Chatbox messages are polled directly from DB by the embeddable widget
    externalMessageId = `cb-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
  }

  const [ins] = await db.execute<ResultSetHeader>(
    `INSERT INTO \`omni_messages\`
      (conversation_id, channel, direction, sender_type, sender_name, message_type, text_content, media_url, media_mime, media_filename, external_message_id, status)
     VALUES (?, ?, 'out', ?, ?, ?, ?, ?, ?, ?, ?, 'sent')`,
    [
      conversationId,
      conv.channel,
      opts.senderType || "agent",
      String(opts.senderName || "اپراتور").slice(0, 160),
      mediaType,
      text || null,
      storedMediaUrl || null,
      mediaMime,
      mediaFilename,
      externalMessageId,
    ]
  );

  const summaryText = text || `[${mediaType}]`;
  await db.execute(
    "UPDATE `omni_conversations` SET last_message_text = ?, last_message_at = NOW(), unread_count = 0 WHERE id = ?",
    [summaryText.slice(0, 500), conversationId]
  );

  const [rows] = await db.query<RowDataPacket[]>("SELECT * FROM `omni_messages` WHERE id = ? LIMIT 1", [
    ins.insertId,
  ]);
  return { message: rows[0] };
};

// =====================================================================
// Background Pollers for Telegram & Bale Bot 1-to-1 Chats
// =====================================================================

let pollersStarted = false;
let telegramOffset = 0;
let baleOffset = 0;
let telegramPollingActive = false;
let balePollingActive = false;

const extractIncomingMediaMeta = (msg: any): { type: OmniMediaType; filename?: string } => {
  if (msg.photo?.length) return { type: "photo" };
  if (msg.video) return { type: "video", filename: msg.video.file_name };
  if (msg.voice) return { type: "voice" };
  if (msg.audio) return { type: "audio", filename: msg.audio.file_name };
  if (msg.document) return { type: "document", filename: msg.document.file_name };
  return { type: "text" };
};

const pollTelegramOnce = async () => {
  if (telegramPollingActive) return;
  telegramPollingActive = true;
  try {
    const db = getPool();
    const cfg = await getOmniConfigInternal(db);
    if (!cfg.telegram_polling_enabled || !cfg.telegram_bot_token) return;
    const updates = await callTelegramApi(cfg, "getUpdates", {
      offset: telegramOffset,
      timeout: 0,
      allowed_updates: ["message", "channel_post"],
    });
    if (!Array.isArray(updates)) return;
    for (const upd of updates) {
      telegramOffset = Math.max(telegramOffset, Number(upd.update_id || 0) + 1);
      const msg = upd.message;
      if (!msg || !msg.chat) continue;
      if (msg.chat.type === "channel" || msg.chat.type === "group" || msg.chat.type === "supergroup") {
        // Auto-save discovered channels/groups
        try {
          await db.execute(
            `INSERT INTO \`omni_channels\` (platform, chat_id, title, username, chat_type, created_by)
             VALUES ('telegram', ?, ?, ?, ?, 'auto-discovery')
             ON DUPLICATE KEY UPDATE title = VALUES(title), username = VALUES(username)`,
            [
              String(msg.chat.id),
              String(msg.chat.title || msg.chat.username || msg.chat.id).slice(0, 255),
              msg.chat.username || null,
              String(msg.chat.type),
            ]
          );
        } catch {}
        continue;
      }
      if (msg.from?.is_bot) continue;
      const meta = extractIncomingMediaMeta(msg);
      const displayName = [msg.from?.first_name, msg.from?.last_name].filter(Boolean).join(" ").trim() || msg.from?.username || String(msg.chat.id);
      await ingestIncomingMessage({
        channel: "telegram",
        externalChatId: String(msg.chat.id),
        displayName,
        usernameHandle: msg.from?.username ? `@${msg.from.username}` : undefined,
        messageType: meta.type,
        textContent: msg.text || msg.caption || "",
        mediaFilename: meta.filename,
        externalMessageId: `tg-${msg.chat.id}-${msg.message_id}`,
      });
    }
  } catch (err: any) {
    console.warn("Telegram poll warning:", err?.message || err);
  } finally {
    telegramPollingActive = false;
  }
};

const pollBaleOnce = async () => {
  if (balePollingActive) return;
  balePollingActive = true;
  try {
    const db = getPool();
    const cfg = await getOmniConfigInternal(db);
    if (!cfg.bale_polling_enabled || !cfg.bale_bot_token) return;
    const updates = await callBaleBotApi(cfg, "getUpdates", {
      offset: baleOffset,
      timeout: 0,
    });
    if (!Array.isArray(updates)) return;
    for (const upd of updates) {
      baleOffset = Math.max(baleOffset, Number(upd.update_id || 0) + 1);
      const msg = upd.message;
      if (!msg || !msg.chat) continue;
      if (msg.chat.type === "channel" || msg.chat.type === "group" || msg.chat.type === "supergroup") {
        try {
          await db.execute(
            `INSERT INTO \`omni_channels\` (platform, chat_id, title, username, chat_type, created_by)
             VALUES ('bale', ?, ?, ?, ?, 'auto-discovery')
             ON DUPLICATE KEY UPDATE title = VALUES(title), username = VALUES(username)`,
            [
              String(msg.chat.id),
              String(msg.chat.title || msg.chat.username || msg.chat.id).slice(0, 255),
              msg.chat.username || null,
              String(msg.chat.type),
            ]
          );
        } catch {}
        continue;
      }
      if (msg.from?.is_bot) continue;
      const meta = extractIncomingMediaMeta(msg);
      const displayName = [msg.from?.first_name, msg.from?.last_name].filter(Boolean).join(" ").trim() || msg.from?.username || String(msg.chat.id);
      await ingestIncomingMessage({
        channel: "bale",
        externalChatId: String(msg.chat.id),
        displayName,
        usernameHandle: msg.from?.username ? `@${msg.from.username}` : undefined,
        messageType: meta.type,
        textContent: msg.text || msg.caption || "",
        mediaFilename: meta.filename,
        externalMessageId: `bale-${msg.chat.id}-${msg.message_id}`,
      });
    }
  } catch (err: any) {
    console.warn("Bale poll warning:", err?.message || err);
  } finally {
    balePollingActive = false;
  }
};

export const startOmnichannelPollers = () => {
  if (pollersStarted) return;
  pollersStarted = true;
  setInterval(() => {
    void pollTelegramOnce();
  }, 5000);
  setInterval(() => {
    void pollBaleOnce();
  }, 5000);
};

// =====================================================================
// Rate Limiter for Public Site Chatbox Widget
// =====================================================================

const chatboxRateMap = new Map<string, { count: number; resetAt: number }>();
const checkChatboxRate = (key: string): boolean => {
  const now = Date.now();
  const entry = chatboxRateMap.get(key);
  if (!entry || now > entry.resetAt) {
    chatboxRateMap.set(key, { count: 1, resetAt: now + 60_000 });
    return true;
  }
  if (entry.count >= 25) return false;
  entry.count += 1;
  return true;
};

// =====================================================================
// Auth Middleware Helpers
// =====================================================================

const requireAuth: express.RequestHandler = (req, res, next) => {
  const session = extractSession(req);
  if (!session) {
    return res.status(401).json({ error: "لطفاً ابتدا وارد حساب کاربری خود شوید." });
  }
  (req as any).session = session;
  next();
};

const requireAdmin: express.RequestHandler = (req, res, next) => {
  const session = extractSession(req);
  if (!session) {
    return res.status(401).json({ error: "لطفاً ابتدا وارد حساب کاربری خود شوید." });
  }
  const isFull = session.isAdmin || session.permissionLevel === 0 || session.permissionLevel >= 10;
  if (!isFull) {
    return res.status(403).json({ error: "فقط مدیر کل مجاز به تغییر تنظیمات سراسری پیام‌رسان است." });
  }
  (req as any).session = session;
  next();
};

// =====================================================================
// Route Mounter (mounted on both /api/omni/* and /omni/*)
// =====================================================================

export const mountOmnichannelRoutes = (app: express.Express | express.Router): void => {
  const register = (
    method: "get" | "post" | "put" | "patch" | "delete",
    routePath: string,
    ...handlers: express.RequestHandler[]
  ) => {
    (app as any)[method](`/api/omni${routePath}`, ...handlers);
    (app as any)[method](`/omni${routePath}`, ...handlers);
  };

  // Start background bot pollers once
  startOmnichannelPollers();

  // Serve safely stored media files (filename strictly sanitized & confined)
  register("get", "/media/:filename", requireAuth, (req, res) => {
    const rawName = path.basename(String(req.params.filename || ""));
    if (!/^[a-f0-9-]{36}\.[a-z0-9]{2,5}$/i.test(rawName)) {
      return res.status(400).json({ error: "نام فایل نامعتبر است." });
    }
    const fullPath = path.resolve(UPLOAD_ROOT, rawName);
    if (!fullPath.startsWith(UPLOAD_ROOT + path.sep) || !fs.existsSync(fullPath)) {
      return res.status(404).json({ error: "فایل یافت نشد." });
    }
    res.sendFile(fullPath);
  });

  // Dashboard Overview Stats
  register("get", "/stats", requireAuth, async (req, res) => {
    try {
      const session = (req as any).session;
      const isFull = session.isAdmin || session.permissionLevel === 0 || session.permissionLevel >= 10;
      const db = getPool();
      await ensureOmnichannelTables();

      const ownerCond = isFull ? "1=1" : "(channel <> 'whatsapp' OR owner_username = ?)";
      const ownerParams = isFull ? [] : [session.username];

      const [convCounts] = await db.query<RowDataPacket[]>(
        `SELECT channel, COUNT(*) AS total, COALESCE(SUM(unread_count), 0) AS unread
         FROM \`omni_conversations\` WHERE ${ownerCond} GROUP BY channel`,
        ownerParams
      );
      const [chanCounts] = await db.query<RowDataPacket[]>(
        "SELECT platform, COUNT(*) AS total FROM `omni_channels` WHERE is_active = 1 GROUP BY platform"
      );
      const [rulesCount] = await db.query<RowDataPacket[]>(
        "SELECT COUNT(*) AS total FROM `omni_auto_reply_rules` WHERE enabled = 1"
      );
      const [bcastCount] = await db.query<RowDataPacket[]>(
        "SELECT COUNT(*) AS total FROM `omni_broadcast_logs`"
      );
      const cfg = await getOmniConfigInternal(db);

      res.json({
        conversationsByChannel: convCounts,
        channelsByPlatform: chanCounts,
        activeRules: Number(rulesCount[0]?.total || 0),
        totalBroadcasts: Number(bcastCount[0]?.total || 0),
        status: {
          telegramConfigured: Boolean(cfg.telegram_bot_token),
          telegramProxyEnabled: Boolean(cfg.telegram_proxy_enabled),
          telegramPolling: Boolean(cfg.telegram_polling_enabled),
          baleConfigured: Boolean(cfg.bale_bot_token),
          balePolling: Boolean(cfg.bale_polling_enabled),
          aiEnabled: Boolean(cfg.ai_enabled),
          geminiAvailable: isGeminiConfigured(),
          autoReplyEnabled: Boolean(cfg.auto_reply_enabled),
          globalOverrideEnabled: Boolean(cfg.global_override_enabled),
          chatboxEnabled: Boolean(cfg.chatbox_enabled),
        },
      });
    } catch (err: any) {
      res.status(500).json({ error: err?.message || "خطا در دریافت آمار داشبورد سوشال مدیا." });
    }
  });

  // Get Config (secrets masked)
  register("get", "/config", requireAuth, async (_req, res) => {
    try {
      const db = getPool();
      const cfg = await getOmniConfigInternal(db);
      res.json({
        hasTelegramToken: Boolean(cfg.telegram_bot_token),
        telegramTokenHint: maskSecret(cfg.telegram_bot_token),
        telegramProxyUrl: maskProxyUrl(cfg.telegram_proxy_url),
        hasTelegramProxy: Boolean(cfg.telegram_proxy_url),
        telegramProxyEnabled: Boolean(cfg.telegram_proxy_enabled),
        telegramPollingEnabled: Boolean(cfg.telegram_polling_enabled),
        hasBaleToken: Boolean(cfg.bale_bot_token),
        baleTokenHint: maskSecret(cfg.bale_bot_token),
        balePollingEnabled: Boolean(cfg.bale_polling_enabled),
        autoReplyEnabled: Boolean(cfg.auto_reply_enabled),
        aiEnabled: Boolean(cfg.ai_enabled),
        geminiAvailable: isGeminiConfigured(),
        aiSystemPrompt: String(cfg.ai_system_prompt || ""),
        aiIncludeInventory: Boolean(cfg.ai_include_inventory),
        aiIncludePrices: Boolean(cfg.ai_include_prices),
        aiChannels: parseChannelList(cfg.ai_channels_json),
        globalOverrideEnabled: Boolean(cfg.global_override_enabled),
        globalOverrideMessage: String(cfg.global_override_message || ""),
        globalOverrideChannels: parseChannelList(cfg.global_override_channels_json),
        globalOverrideStartHour: cfg.global_override_start_hour,
        globalOverrideEndHour: cfg.global_override_end_hour,
        chatboxEnabled: Boolean(cfg.chatbox_enabled),
        chatboxTitle: String(cfg.chatbox_title || "پشتیبانی آنلاین"),
        chatboxWelcome: String(cfg.chatbox_welcome || ""),
        chatboxPrimaryColor: String(cfg.chatbox_primary_color || "#0284c7"),
        chatboxAllowedOrigins: String(cfg.chatbox_allowed_origins || ""),
        updatedAt: cfg.updated_at,
      });
    } catch (err: any) {
      res.status(500).json({ error: err?.message || "خطا در خواندن تنظیمات پیام‌رسان یکپارچه." });
    }
  });

  // Update Config (Admin Only)
  register("put", "/config", requireAdmin, async (req, res) => {
    try {
      const session = (req as any).session;
      const body = req.body || {};
      const db = getPool();
      const existing = await getOmniConfigInternal(db);

      const telegramToken =
        body.clearTelegramToken
          ? null
          : typeof body.telegramBotToken === "string" && body.telegramBotToken.trim()
          ? body.telegramBotToken.trim()
          : existing.telegram_bot_token || null;

      let telegramProxyUrl = existing.telegram_proxy_url || null;
      if (body.clearTelegramProxy) {
        telegramProxyUrl = null;
      } else if (typeof body.telegramProxyUrl === "string" && body.telegramProxyUrl.trim() && !body.telegramProxyUrl.includes("••••")) {
        const check = validateProxyUrl(body.telegramProxyUrl);
        if (check.ok === false) return res.status(400).json({ error: check.error });
        telegramProxyUrl = check.value || null;
      }

      const baleToken =
        body.clearBaleToken
          ? null
          : typeof body.baleBotToken === "string" && body.baleBotToken.trim()
          ? body.baleBotToken.trim()
          : existing.bale_bot_token || null;

      const aiChannels = Array.isArray(body.aiChannels) ? body.aiChannels : parseChannelList(existing.ai_channels_json);
      const overrideChannels = Array.isArray(body.globalOverrideChannels)
        ? body.globalOverrideChannels
        : parseChannelList(existing.global_override_channels_json);

      const startHour =
        body.globalOverrideStartHour === "" || body.globalOverrideStartHour === null || body.globalOverrideStartHour === undefined
          ? null
          : Math.max(0, Math.min(23, Number(body.globalOverrideStartHour)));
      const endHour =
        body.globalOverrideEndHour === "" || body.globalOverrideEndHour === null || body.globalOverrideEndHour === undefined
          ? null
          : Math.max(0, Math.min(23, Number(body.globalOverrideEndHour)));

      const color = /^#[0-9a-fA-F]{6}$/.test(String(body.chatboxPrimaryColor || ""))
        ? String(body.chatboxPrimaryColor)
        : String(existing.chatbox_primary_color || "#0284c7");

      await db.execute(
        `UPDATE \`omni_bot_config\` SET
          telegram_bot_token = ?,
          telegram_proxy_url = ?,
          telegram_proxy_enabled = ?,
          telegram_polling_enabled = ?,
          bale_bot_token = ?,
          bale_polling_enabled = ?,
          auto_reply_enabled = ?,
          ai_enabled = ?,
          ai_system_prompt = ?,
          ai_include_inventory = ?,
          ai_include_prices = ?,
          ai_channels_json = ?,
          global_override_enabled = ?,
          global_override_message = ?,
          global_override_channels_json = ?,
          global_override_start_hour = ?,
          global_override_end_hour = ?,
          chatbox_enabled = ?,
          chatbox_title = ?,
          chatbox_welcome = ?,
          chatbox_primary_color = ?,
          chatbox_allowed_origins = ?,
          updated_by = ?
        WHERE id = 1`,
        [
          telegramToken,
          telegramProxyUrl,
          body.telegramProxyEnabled !== undefined ? (body.telegramProxyEnabled ? 1 : 0) : existing.telegram_proxy_enabled,
          body.telegramPollingEnabled !== undefined ? (body.telegramPollingEnabled ? 1 : 0) : existing.telegram_polling_enabled,
          baleToken,
          body.balePollingEnabled !== undefined ? (body.balePollingEnabled ? 1 : 0) : existing.bale_polling_enabled,
          body.autoReplyEnabled !== undefined ? (body.autoReplyEnabled ? 1 : 0) : existing.auto_reply_enabled,
          body.aiEnabled !== undefined ? (body.aiEnabled ? 1 : 0) : existing.ai_enabled,
          typeof body.aiSystemPrompt === "string" ? body.aiSystemPrompt.slice(0, 4000) : existing.ai_system_prompt,
          body.aiIncludeInventory !== undefined ? (body.aiIncludeInventory ? 1 : 0) : existing.ai_include_inventory,
          body.aiIncludePrices !== undefined ? (body.aiIncludePrices ? 1 : 0) : existing.ai_include_prices,
          JSON.stringify(aiChannels),
          body.globalOverrideEnabled !== undefined ? (body.globalOverrideEnabled ? 1 : 0) : existing.global_override_enabled,
          typeof body.globalOverrideMessage === "string" ? body.globalOverrideMessage.slice(0, 2000) : existing.global_override_message,
          JSON.stringify(overrideChannels),
          Number.isFinite(startHour) ? startHour : null,
          Number.isFinite(endHour) ? endHour : null,
          body.chatboxEnabled !== undefined ? (body.chatboxEnabled ? 1 : 0) : existing.chatbox_enabled,
          typeof body.chatboxTitle === "string" ? body.chatboxTitle.slice(0, 120) : existing.chatbox_title,
          typeof body.chatboxWelcome === "string" ? body.chatboxWelcome.slice(0, 500) : existing.chatbox_welcome,
          color,
          typeof body.chatboxAllowedOrigins === "string" ? body.chatboxAllowedOrigins.slice(0, 1000) : existing.chatbox_allowed_origins,
          session.username,
        ]
      );

      res.json({ success: true, message: "تنظیمات با موفقیت ذخیره شد." });
    } catch (err: any) {
      res.status(500).json({ error: err?.message || "خطا در ذخیره تنظیمات." });
    }
  });

  // Test Telegram Bot Connection (with optional proxy override)
  register("post", "/telegram/test", requireAdmin, async (req, res) => {
    try {
      const db = getPool();
      const cfg = await getOmniConfigInternal(db);
      const token = String(req.body?.telegramBotToken || "").trim() || String(cfg.telegram_bot_token || "");
      const proxyUrlRaw = String(req.body?.telegramProxyUrl || "").trim();
      let proxyUrl = String(cfg.telegram_proxy_url || "");
      if (proxyUrlRaw && !proxyUrlRaw.includes("••••")) {
        const chk = validateProxyUrl(proxyUrlRaw);
        if (chk.ok === false) return res.status(400).json({ error: chk.error });
        proxyUrl = chk.value;
      }
      const proxyEnabled =
        req.body?.telegramProxyEnabled !== undefined
          ? Boolean(req.body.telegramProxyEnabled)
          : Boolean(cfg.telegram_proxy_enabled);
      const me = await callTelegramApi(cfg, "getMe", undefined, undefined, {
        token,
        proxyUrl,
        proxyEnabled,
      });
      res.json({ success: true, bot: me });
    } catch (err: any) {
      res.status(502).json({ error: err?.message || "اتصال به ربات تلگرام ناموفق بود." });
    }
  });

  // Test Bale Bot Connection
  register("post", "/bale/test", requireAdmin, async (req, res) => {
    try {
      const db = getPool();
      const cfg = await getOmniConfigInternal(db);
      const token = String(req.body?.baleBotToken || "").trim() || String(cfg.bale_bot_token || "");
      const me = await callBaleBotApi(cfg, "getMe", undefined, undefined, token);
      res.json({ success: true, bot: me });
    } catch (err: any) {
      res.status(502).json({ error: err?.message || "اتصال به ربات بله ناموفق بود." });
    }
  });

  // Channels & Groups CRUD (Telegram / Bale)
  register("get", "/channels", requireAuth, async (req, res) => {
    try {
      const db = getPool();
      await ensureOmnichannelTables();
      const platform = String(req.query.platform || "").trim();
      const [rows] = platform
        ? await db.query<RowDataPacket[]>(
            "SELECT * FROM `omni_channels` WHERE platform = ? ORDER BY id DESC",
            [platform]
          )
        : await db.query<RowDataPacket[]>("SELECT * FROM `omni_channels` ORDER BY id DESC");
      res.json(rows);
    } catch (err: any) {
      res.status(500).json({ error: err?.message || "خطا در دریافت کانال‌ها." });
    }
  });

  register("post", "/channels", requireAuth, async (req, res) => {
    try {
      const session = (req as any).session;
      const platform = String(req.body?.platform || "").trim();
      const chatId = String(req.body?.chatId || "").trim();
      let title = String(req.body?.title || "").trim();
      let username = String(req.body?.username || "").trim().replace(/^@/, "") || null;
      let chatType = String(req.body?.chatType || "channel").trim();

      if (!["telegram", "bale"].includes(platform)) {
        return res.status(400).json({ error: "پلتفرم باید telegram یا bale باشد." });
      }
      if (!chatId) {
        return res.status(400).json({ error: "شناسه عددی یا @username کانال/گروه الزامی است." });
      }

      const db = getPool();
      // Optionally resolve title via getChat
      if (!title) {
        try {
          const cfg = await getOmniConfigInternal(db);
          const info =
            platform === "telegram"
              ? await callTelegramApi(cfg, "getChat", { chat_id: chatId })
              : await callBaleBotApi(cfg, "getChat", { chat_id: chatId });
          if (info?.title) title = String(info.title);
          if (info?.username && !username) username = String(info.username);
          if (info?.type) chatType = String(info.type);
        } catch {
          title = chatId;
        }
      }

      await db.execute(
        `INSERT INTO \`omni_channels\` (platform, chat_id, title, username, chat_type, created_by)
         VALUES (?, ?, ?, ?, ?, ?)
         ON DUPLICATE KEY UPDATE title = VALUES(title), username = VALUES(username), chat_type = VALUES(chat_type), is_active = 1`,
        [platform, chatId, title || chatId, username, chatType, session.username]
      );
      const [rows] = await db.query<RowDataPacket[]>(
        "SELECT * FROM `omni_channels` WHERE platform = ? AND chat_id = ? LIMIT 1",
        [platform, chatId]
      );
      res.json({ success: true, channel: rows[0] });
    } catch (err: any) {
      res.status(500).json({ error: err?.message || "خطا در ثبت کانال/گروه." });
    }
  });

  register("delete", "/channels/:id", requireAuth, async (req, res) => {
    try {
      const db = getPool();
      await db.execute("DELETE FROM `omni_channels` WHERE id = ?", [Number(req.params.id)]);
      res.json({ success: true });
    } catch (err: any) {
      res.status(500).json({ error: err?.message || "خطا در حذف کانال." });
    }
  });

  // Publish text or multimedia post to Telegram / Bale channels & groups
  register("post", "/channels/publish", requireAuth, async (req, res) => {
    try {
      const session = (req as any).session;
      const platform = String(req.body?.platform || "").trim() as "telegram" | "bale";
      const targetChatIds: string[] = Array.isArray(req.body?.targetChatIds)
        ? req.body.targetChatIds.map((x: any) => String(x).trim()).filter(Boolean)
        : [];
      const text = String(req.body?.text || "").trim();
      const mediaType = (String(req.body?.mediaType || "text").trim() || "text") as OmniMediaType;
      const mediaUrl = String(req.body?.mediaUrl || "").trim();
      const mediaDataUrl = String(req.body?.mediaDataUrl || "").trim();
      const mediaFilename = String(req.body?.mediaFilename || "").trim();

      if (!["telegram", "bale"].includes(platform)) {
        return res.status(400).json({ error: "پلتفرم نامعتبر است." });
      }
      if (!targetChatIds.length) {
        return res.status(400).json({ error: "حداقل یک کانال یا گروه را انتخاب کنید." });
      }
      if (!text && !mediaUrl && !mediaDataUrl) {
        return res.status(400).json({ error: "متن یا فایل چندرسانه‌ای الزامی است." });
      }

      let fileForSend: { buffer: Buffer; filename: string; contentType: string } | undefined;
      let storedUrl = mediaUrl;
      if (mediaDataUrl) {
        const saved = saveBase64MediaFile(mediaDataUrl, mediaFilename);
        storedUrl = saved.relUrl;
        fileForSend = { buffer: saved.buffer, filename: saved.filename, contentType: saved.mime };
      }

      const db = getPool();
      const cfg = await getOmniConfigInternal(db);
      const results: Array<{ chatId: string; ok: boolean; messageId?: string; error?: string }> = [];

      for (const chatId of targetChatIds) {
        try {
          const sent = await sendBotMediaOrText(platform, cfg, chatId, {
            mediaType,
            text,
            mediaUrl: mediaUrl || undefined,
            file: fileForSend,
          });
          results.push({
            chatId,
            ok: true,
            messageId: sent?.message_id ? String(sent.message_id) : undefined,
          });
        } catch (err: any) {
          results.push({
            chatId,
            ok: false,
            error: err?.message || "خطا در ارسال",
          });
        }
      }

      await db.execute(
        `INSERT INTO \`omni_broadcast_logs\` (platform, target_chat_ids_json, media_type, text_content, media_url, results_json, sent_by)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
        [
          platform,
          JSON.stringify(targetChatIds),
          mediaType,
          text || null,
          storedUrl || null,
          JSON.stringify(results),
          session.username,
        ]
      );

      const okCount = results.filter((r) => r.ok).length;
      res.json({
        success: okCount > 0,
        sent: okCount,
        failed: results.length - okCount,
        results,
      });
    } catch (err: any) {
      res.status(500).json({ error: err?.message || "خطا در انتشار محتوا." });
    }
  });

  register("get", "/broadcast-logs", requireAuth, async (_req, res) => {
    try {
      const db = getPool();
      await ensureOmnichannelTables();
      const [rows] = await db.query<RowDataPacket[]>(
        "SELECT * FROM `omni_broadcast_logs` ORDER BY id DESC LIMIT 50"
      );
      res.json(rows);
    } catch (err: any) {
      res.status(500).json({ error: err?.message || "خطا در دریافت تاریخچه انتشار." });
    }
  });

  // Unified Inbox Conversations
  register("get", "/conversations", requireAuth, async (req, res) => {
    try {
      const session = (req as any).session;
      const isFull = session.isAdmin || session.permissionLevel === 0 || session.permissionLevel >= 10;
      const db = getPool();
      await ensureOmnichannelTables();

      const channel = String(req.query.channel || "").trim();
      const search = String(req.query.search || "").trim();
      const status = String(req.query.status || "").trim();

      const wheres: string[] = [];
      const params: any[] = [];
      if (!isFull) {
        wheres.push("(channel <> 'whatsapp' OR owner_username = ?)");
        params.push(session.username);
      }
      if (channel && channel !== "all") {
        wheres.push("channel = ?");
        params.push(channel);
      }
      if (status && status !== "all") {
        wheres.push("status = ?");
        params.push(status);
      }
      if (search) {
        wheres.push("(display_name LIKE ? OR phone LIKE ? OR username_handle LIKE ? OR last_message_text LIKE ?)");
        const like = `%${search}%`;
        params.push(like, like, like, like);
      }

      const whereSql = wheres.length ? `WHERE ${wheres.join(" AND ")}` : "";
      const [rows] = await db.query<RowDataPacket[]>(
        `SELECT * FROM \`omni_conversations\` ${whereSql} ORDER BY COALESCE(last_message_at, updated_at) DESC, id DESC LIMIT 150`,
        params
      );
      res.json(rows);
    } catch (err: any) {
      res.status(500).json({ error: err?.message || "خطا در دریافت لیست گفتگوها." });
    }
  });

  // Messages in Conversation
  register("get", "/conversations/:id/messages", requireAuth, async (req, res) => {
    try {
      const session = (req as any).session;
      const isFull = session.isAdmin || session.permissionLevel === 0 || session.permissionLevel >= 10;
      const convId = Number(req.params.id);
      const db = getPool();

      const [cRows] = await db.query<RowDataPacket[]>("SELECT * FROM `omni_conversations` WHERE id = ? LIMIT 1", [convId]);
      const conv = cRows[0];
      if (!conv) return res.status(404).json({ error: "گفتگو یافت نشد." });
      if (conv.channel === "whatsapp" && !isFull && conv.owner_username && conv.owner_username !== session.username) {
        return res.status(403).json({ error: "دسترسی مجاز نیست." });
      }

      const [messages] = await db.query<RowDataPacket[]>(
        "SELECT * FROM `omni_messages` WHERE conversation_id = ? ORDER BY id ASC LIMIT 500",
        [convId]
      );

      // Mark read
      await db.execute("UPDATE `omni_conversations` SET unread_count = 0 WHERE id = ?", [convId]);

      // Fetch linked CRM contact if any
      let crmContact: any = null;
      if (conv.crm_contact_id) {
        try {
          const table = await resolveActualTableName(db, "contacts");
          const [cnt] = await db.query<RowDataPacket[]>(`SELECT * FROM \`${table}\` WHERE id = ? LIMIT 1`, [
            conv.crm_contact_id,
          ]);
          crmContact = cnt[0] || null;
        } catch {}
      }

      res.json({ conversation: { ...conv, unread_count: 0 }, messages, crmContact });
    } catch (err: any) {
      res.status(500).json({ error: err?.message || "خطا در دریافت پیام‌ها." });
    }
  });

  // Reply to Conversation
  register("post", "/conversations/:id/reply", requireAuth, async (req, res) => {
    try {
      const session = (req as any).session;
      const isFull = session.isAdmin || session.permissionLevel === 0 || session.permissionLevel >= 10;
      const convId = Number(req.params.id);
      const result = await sendOutboundToConversation(convId, {
        text: req.body?.text,
        mediaType: req.body?.mediaType,
        mediaUrl: req.body?.mediaUrl,
        mediaDataUrl: req.body?.mediaDataUrl,
        mediaFilename: req.body?.mediaFilename,
        senderType: "agent",
        senderName: session.fullName || session.username,
        ownerUsername: session.username,
        isAdmin: isFull,
      });
      res.json({ success: true, ...result });
    } catch (err: any) {
      res.status(500).json({ error: err?.message || "خطا در ارسال پاسخ." });
    }
  });

  // Update Conversation metadata (ai_paused, status, crm_contact_id, unread_count)
  register("patch", "/conversations/:id", requireAuth, async (req, res) => {
    try {
      const session = (req as any).session;
      const isFull = session.isAdmin || session.permissionLevel === 0 || session.permissionLevel >= 10;
      const convId = Number(req.params.id);
      const db = getPool();
      const [cRows] = await db.query<RowDataPacket[]>("SELECT * FROM `omni_conversations` WHERE id = ? LIMIT 1", [convId]);
      const conv = cRows[0];
      if (!conv) return res.status(404).json({ error: "گفتگو یافت نشد." });
      if (conv.channel === "whatsapp" && !isFull && conv.owner_username && conv.owner_username !== session.username) {
        return res.status(403).json({ error: "دسترسی مجاز نیست." });
      }

      const updates: string[] = [];
      const params: any[] = [];
      if (req.body?.aiPaused !== undefined) {
        updates.push("ai_paused = ?");
        params.push(req.body.aiPaused ? 1 : 0);
      }
      if (req.body?.status && ["open", "resolved"].includes(req.body.status)) {
        updates.push("status = ?");
        params.push(req.body.status);
      }
      if (req.body?.crmContactId !== undefined) {
        updates.push("crm_contact_id = ?");
        params.push(req.body.crmContactId ? Number(req.body.crmContactId) : null);
      }
      if (req.body?.phone !== undefined) {
        updates.push("phone = ?");
        params.push(String(req.body.phone || "").trim() || null);
      }
      if (!updates.length) return res.json({ success: true });
      params.push(convId);
      await db.execute(`UPDATE \`omni_conversations\` SET ${updates.join(", ")} WHERE id = ?`, params);
      res.json({ success: true });
    } catch (err: any) {
      res.status(500).json({ error: err?.message || "خطا در بروزرسانی گفتگو." });
    }
  });

  // Search CRM contacts to link with conversation
  register("get", "/crm/search-contacts", requireAuth, async (req, res) => {
    try {
      const q = String(req.query.q || "").trim();
      const db = getPool();
      const table = await resolveActualTableName(db, "contacts");
      const [cols] = await db.query<RowDataPacket[]>(
        `SELECT COLUMN_NAME FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ?`,
        [table]
      );
      const colNames = cols.map((c) => String(c.COLUMN_NAME));
      const nameCol = colNames.find((c) => ["fullname", "name", "full_name"].includes(c.toLowerCase())) || colNames[1] || "id";
      const phoneCol = colNames.find((c) => ["phone", "mobile", "phone_number"].includes(c.toLowerCase())) || "";
      const like = `%${q}%`;
      const [rows] = phoneCol
        ? await db.query<RowDataPacket[]>(
            `SELECT * FROM \`${table}\` WHERE \`${nameCol}\` LIKE ? OR \`${phoneCol}\` LIKE ? ORDER BY id DESC LIMIT 20`,
            [like, like]
          )
        : await db.query<RowDataPacket[]>(
            `SELECT * FROM \`${table}\` WHERE \`${nameCol}\` LIKE ? ORDER BY id DESC LIMIT 20`,
            [like]
          );
      res.json(rows);
    } catch (err: any) {
      res.status(500).json({ error: err?.message || "خطا در جستجوی مشتریان CRM." });
    }
  });

  // Create new CRM lead directly from a conversation
  register("post", "/conversations/:id/create-lead", requireAuth, async (req, res) => {
    try {
      const session = (req as any).session;
      const convId = Number(req.params.id);
      const db = getPool();
      const [cRows] = await db.query<RowDataPacket[]>("SELECT * FROM `omni_conversations` WHERE id = ? LIMIT 1", [convId]);
      const conv = cRows[0];
      if (!conv) return res.status(404).json({ error: "گفتگو یافت نشد." });

      const table = await resolveActualTableName(db, "contacts");
      const [cols] = await db.query<RowDataPacket[]>(
        `SELECT COLUMN_NAME FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ?`,
        [table]
      );
      const colSet = new Map(cols.map((c) => [String(c.COLUMN_NAME).toLowerCase(), String(c.COLUMN_NAME)]));

      const fullName = String(req.body?.fullName || conv.display_name || "مشتری پیام‌رسان").trim();
      const phone = String(req.body?.phone || conv.phone || "").trim();
      const carModel = String(req.body?.carModel || "").trim();
      const notes = String(req.body?.notes || `ثبت‌شده از چت یکپارچه (${conv.channel})`).trim();

      const fields: string[] = [];
      const values: any[] = [];
      const pushIfExists = (cands: string[], val: any) => {
        for (const c of cands) {
          const actual = colSet.get(c.toLowerCase());
          if (actual) {
            fields.push(`\`${actual}\``);
            values.push(val);
            return;
          }
        }
      };

      pushIfExists(["full_name", "fullname", "name", "customer_name"], fullName);
      pushIfExists(["phone", "mobile", "phone_number"], phone);
      pushIfExists(["car_model", "carModel", "interested_car", "model"], carModel);
      pushIfExists(["source", "lead_source", "channel"], `سوشال (${conv.channel})`);
      pushIfExists(["notes", "description", "last_note"], notes);
      pushIfExists(["status", "lead_status"], "جدید");
      pushIfExists(["created_by", "agent", "expert", "assigned_to"], session.username);

      if (!fields.length) {
        return res.status(400).json({ error: "ستون‌های مناسب در جدول contacts یافت نشد." });
      }
      const placeholders = fields.map(() => "?").join(", ");
      const [ins] = await db.execute<ResultSetHeader>(
        `INSERT INTO \`${table}\` (${fields.join(", ")}) VALUES (${placeholders})`,
        values
      );
      const contactId = Number(ins.insertId);
      await db.execute("UPDATE `omni_conversations` SET crm_contact_id = ?, phone = COALESCE(NULLIF(?, ''), phone) WHERE id = ?", [
        contactId,
        phone,
        convId,
      ]);
      res.json({ success: true, crmContactId: contactId });
    } catch (err: any) {
      res.status(500).json({ error: err?.message || "خطا در ثبت مشتری در CRM." });
    }
  });

  // Start new outbound chat via Telegram/Bale/WhatsApp
  register("post", "/conversations/start", requireAuth, async (req, res) => {
    try {
      const session = (req as any).session;
      const isFull = session.isAdmin || session.permissionLevel === 0 || session.permissionLevel >= 10;
      const channel = String(req.body?.channel || "").trim() as OmniChannel;
      const externalChatId = String(req.body?.externalChatId || "").trim();
      const displayName = String(req.body?.displayName || externalChatId).trim();
      const text = String(req.body?.text || "").trim();

      if (!["telegram", "bale", "whatsapp"].includes(channel)) {
        return res.status(400).json({ error: "کانال نامعتبر است." });
      }
      if (!externalChatId) {
        return res.status(400).json({ error: "شناسه چت یا شماره موبایل مقصد الزامی است." });
      }

      const db = getPool();
      await ensureOmnichannelTables();
      const owner = channel === "whatsapp" ? session.username : "";

      await db.execute(
        `INSERT INTO \`omni_conversations\` (channel, external_chat_id, owner_username, display_name, phone, status, last_message_at)
         VALUES (?, ?, ?, ?, ?, 'open', NOW())
         ON DUPLICATE KEY UPDATE display_name = IF(VALUES(display_name) <> '', VALUES(display_name), display_name)`,
        [channel, externalChatId, owner, displayName, channel === "whatsapp" ? externalChatId : null]
      );

      const [cRows] = await db.query<RowDataPacket[]>(
        "SELECT id FROM `omni_conversations` WHERE channel = ? AND external_chat_id = ? AND owner_username = ? LIMIT 1",
        [channel, externalChatId, owner]
      );
      const convId = Number(cRows[0].id);
      if (text) {
        await sendOutboundToConversation(convId, {
          text,
          mediaType: "text",
          senderType: "agent",
          senderName: session.fullName || session.username,
          ownerUsername: session.username,
          isAdmin: isFull,
        });
      }
      res.json({ success: true, conversationId: convId });
    } catch (err: any) {
      res.status(500).json({ error: err?.message || "خطا در شروع گفتگوی جدید." });
    }
  });

  // Auto-Reply Rules CRUD
  register("get", "/rules", requireAuth, async (_req, res) => {
    try {
      const db = getPool();
      await ensureOmnichannelTables();
      const [rows] = await db.query<RowDataPacket[]>(
        "SELECT * FROM `omni_auto_reply_rules` ORDER BY priority ASC, id ASC"
      );
      res.json(rows);
    } catch (err: any) {
      res.status(500).json({ error: err?.message || "خطا در دریافت قوانین پاسخگویی." });
    }
  });

  register("post", "/rules", requireAdmin, async (req, res) => {
    try {
      const session = (req as any).session;
      const b = req.body || {};
      const name = String(b.name || "").trim();
      const replyText = String(b.replyText || "").trim();
      if (!name || !replyText) {
        return res.status(400).json({ error: "عنوان قانون و متن پاسخ الزامی است." });
      }
      const db = getPool();
      await ensureOmnichannelTables();
      const [ins] = await db.execute<ResultSetHeader>(
        `INSERT INTO \`omni_auto_reply_rules\`
          (name, enabled, priority, channel, match_type, trigger_keyword, reply_text, include_inventory, include_prices, created_by)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          name,
          b.enabled === false ? 0 : 1,
          Number(b.priority || 10),
          String(b.channel || "all"),
          String(b.matchType || "contains"),
          String(b.triggerKeyword || "").trim(),
          replyText,
          b.includeInventory ? 1 : 0,
          b.includePrices ? 1 : 0,
          session.username,
        ]
      );
      res.json({ success: true, id: ins.insertId });
    } catch (err: any) {
      res.status(500).json({ error: err?.message || "خطا در ایجاد قانون." });
    }
  });

  register("put", "/rules/:id", requireAdmin, async (req, res) => {
    try {
      const b = req.body || {};
      const db = getPool();
      await db.execute(
        `UPDATE \`omni_auto_reply_rules\`
         SET name = ?, enabled = ?, priority = ?, channel = ?, match_type = ?, trigger_keyword = ?, reply_text = ?, include_inventory = ?, include_prices = ?
         WHERE id = ?`,
        [
          String(b.name || "").trim(),
          b.enabled ? 1 : 0,
          Number(b.priority || 10),
          String(b.channel || "all"),
          String(b.matchType || "contains"),
          String(b.triggerKeyword || "").trim(),
          String(b.replyText || "").trim(),
          b.includeInventory ? 1 : 0,
          b.includePrices ? 1 : 0,
          Number(req.params.id),
        ]
      );
      res.json({ success: true });
    } catch (err: any) {
      res.status(500).json({ error: err?.message || "خطا در ویرایش قانون." });
    }
  });

  register("delete", "/rules/:id", requireAdmin, async (req, res) => {
    try {
      const db = getPool();
      await db.execute("DELETE FROM `omni_auto_reply_rules` WHERE id = ?", [Number(req.params.id)]);
      res.json({ success: true });
    } catch (err: any) {
      res.status(500).json({ error: err?.message || "خطا در حذف قانون." });
    }
  });

  // Test Automation / AI Simulator
  register("post", "/automation/test", requireAuth, async (req, res) => {
    try {
      const text = String(req.body?.text || "").trim();
      const channel = (String(req.body?.channel || "telegram").trim() || "telegram") as OmniChannel;
      if (!text) return res.status(400).json({ error: "متن پیام تستی را وارد کنید." });
      const db = getPool();
      const result = await evaluateAutoReply({
        db,
        channel,
        text,
        senderName: "کاربر تست",
        dryRun: true,
      });
      res.json({ matched: Boolean(result), result });
    } catch (err: any) {
      res.status(500).json({ error: err?.message || "خطا در شبیه‌سازی پاسخگویی." });
    }
  });

  // Manual trigger for polling updates right now
  register("post", "/poll-now", requireAuth, async (_req, res) => {
    try {
      await Promise.all([pollTelegramOnce(), pollBaleOnce()]);
      res.json({ success: true });
    } catch (err: any) {
      res.status(500).json({ error: err?.message || "خطا در همگام‌سازی پیام‌ها." });
    }
  });
};

// =====================================================================
// Public Embeddable Site Chatbox Widget Routes (mounted ONLY on app)
// =====================================================================

export const mountSiteChatboxPublicRoutes = (app: express.Express): void => {
  // Public CORS specifically for the embeddable website widget (no credentials/cookies)
  const chatboxCors: express.RequestHandler = (req, res, next) => {
    res.setHeader("Access-Control-Allow-Origin", "*");
    res.setHeader("Access-Control-Allow-Methods", "GET,POST,OPTIONS");
    res.setHeader("Access-Control-Allow-Headers", "Content-Type");
    if (req.method === "OPTIONS") return res.sendStatus(204);
    next();
  };

  app.get("/api/chatbox/config", chatboxCors, async (_req, res) => {
    try {
      const db = getPool();
      const cfg = await getOmniConfigInternal(db);
      res.json({
        enabled: Boolean(cfg.chatbox_enabled),
        title: String(cfg.chatbox_title || "پشتیبانی آنلاین"),
        welcome: String(cfg.chatbox_welcome || "سلام! چطور می‌توانیم کمکتان کنیم؟"),
        primaryColor: String(cfg.chatbox_primary_color || "#0284c7"),
      });
    } catch {
      res.json({
        enabled: true,
        title: "پشتیبانی آنلاین",
        welcome: "سلام! چطور می‌توانیم کمکتان کنیم؟",
        primaryColor: "#0284c7",
      });
    }
  });

  app.get("/api/chatbox/messages", chatboxCors, async (req, res) => {
    try {
      const sessionId = String(req.query.sessionId || "").trim();
      if (!/^[a-zA-Z0-9_-]{8,80}$/.test(sessionId)) {
        return res.status(400).json({ error: "شناسه نشست نامعتبر است." });
      }
      const db = getPool();
      await ensureOmnichannelTables();
      const [conv] = await db.query<RowDataPacket[]>(
        "SELECT id FROM `omni_conversations` WHERE channel = 'chatbox' AND external_chat_id = ? LIMIT 1",
        [sessionId]
      );
      if (!conv[0]) return res.json({ messages: [] });
      const [messages] = await db.query<RowDataPacket[]>(
        "SELECT id, direction, sender_type, sender_name, text_content, created_at FROM `omni_messages` WHERE conversation_id = ? ORDER BY id ASC LIMIT 100",
        [conv[0].id]
      );
      res.json({ messages });
    } catch (err: any) {
      res.status(500).json({ error: err?.message || "خطا در دریافت پیام‌ها." });
    }
  });

  app.post("/api/chatbox/send", chatboxCors, async (req, res) => {
    try {
      const ip = String(req.ip || req.socket.remoteAddress || "unknown");
      const sessionId = String(req.body?.sessionId || "").trim();
      const text = String(req.body?.text || "").trim().slice(0, 1500);
      const name = String(req.body?.name || "بازدیدکننده سایت").trim().slice(0, 120);
      const phone = String(req.body?.phone || "").trim().slice(0, 30);

      if (!/^[a-zA-Z0-9_-]{8,80}$/.test(sessionId)) {
        return res.status(400).json({ error: "شناسه نشست نامعتبر است." });
      }
      if (!text) return res.status(400).json({ error: "متن پیام خالی است." });
      if (!checkChatboxRate(`${ip}:${sessionId}`)) {
        return res.status(429).json({ error: "تعداد درخواست‌ها بیش از حد مجاز است. کمی صبر کنید." });
      }

      const db = getPool();
      const cfg = await getOmniConfigInternal(db);
      if (!cfg.chatbox_enabled) {
        return res.status(403).json({ error: "چت‌باکس سایت در حال حاضر غیرفعال است." });
      }

      const result = await ingestIncomingMessage({
        channel: "chatbox",
        externalChatId: sessionId,
        displayName: name,
        phone: phone || undefined,
        messageType: "text",
        textContent: text,
      });
      res.json({ success: true, ...result });
    } catch (err: any) {
      res.status(500).json({ error: err?.message || "خطا در ارسال پیام." });
    }
  });

  // Self-contained RTL embeddable JavaScript widget (uses safe DOM APIs only — zero innerHTML)
  app.get("/api/chatbox/widget.js", chatboxCors, async (req, res) => {
    const db = getPool();
    let title = "پشتیبانی آنلاین";
    let welcome = "سلام! چطور می‌توانیم کمکتان کنیم؟";
    let color = "#0284c7";
    let enabled = true;
    try {
      const cfg = await getOmniConfigInternal(db);
      enabled = Boolean(cfg.chatbox_enabled);
      title = String(cfg.chatbox_title || title);
      welcome = String(cfg.chatbox_welcome || welcome);
      color = /^#[0-9a-fA-F]{6}$/.test(String(cfg.chatbox_primary_color || ""))
        ? String(cfg.chatbox_primary_color)
        : color;
    } catch {}

    const proto = String(req.headers["x-forwarded-proto"] || req.protocol || "https");
    const host = String(req.headers["x-forwarded-host"] || req.headers.host || "");
    const baseUrl = `${proto}://${host}`.replace(/\/+$/, "");

    const script = `(function(){
  if (window.__autoleadChatboxLoaded) return;
  window.__autoleadChatboxLoaded = true;
  var cfg = ${JSON.stringify({ enabled, title, welcome, color, baseUrl })};
  if (!cfg.enabled) return;

  var sidKey = 'autolead_cb_sid';
  var sid = localStorage.getItem(sidKey);
  if (!sid || sid.length < 8) {
    sid = 'cb_' + Math.random().toString(36).slice(2) + Date.now().toString(36);
    localStorage.setItem(sidKey, sid);
  }
  var nameKey = 'autolead_cb_name';
  var phoneKey = 'autolead_cb_phone';

  var wrap = document.createElement('div');
  wrap.dir = 'rtl';
  wrap.style.cssText = 'position:fixed;bottom:20px;right:20px;z-index:2147483000;font-family:Vazirmatn,Tahoma,sans-serif;';

  var btn = document.createElement('button');
  btn.type = 'button';
  btn.textContent = 'گفتگو با ما';
  btn.style.cssText = 'background:' + cfg.color + ';color:#fff;border:none;border-radius:999px;padding:12px 18px;font-size:13px;font-weight:700;cursor:pointer;box-shadow:0 8px 24px rgba(0,0,0,0.18);';

  var panel = document.createElement('div');
  panel.style.cssText = 'display:none;width:330px;max-width:calc(100vw - 32px);height:440px;background:#fff;border:1px solid #e2e8f0;border-radius:14px;overflow:hidden;box-shadow:0 16px 40px rgba(0,0,0,0.2);flex-direction:column;margin-bottom:10px;';

  var hdr = document.createElement('div');
  hdr.style.cssText = 'background:' + cfg.color + ';color:#fff;padding:12px 14px;display:flex;justify-content:space-between;align-items:center;font-size:13px;font-weight:700;';
  var hdrTitle = document.createElement('span');
  hdrTitle.textContent = cfg.title;
  var closeBtn = document.createElement('button');
  closeBtn.type = 'button';
  closeBtn.textContent = '×';
  closeBtn.style.cssText = 'background:transparent;border:none;color:#fff;font-size:20px;cursor:pointer;line-height:1;';
  hdr.appendChild(hdrTitle);
  hdr.appendChild(closeBtn);

  var infoBar = document.createElement('div');
  infoBar.style.cssText = 'padding:8px;background:#f8fafc;border-bottom:1px solid #e2e8f0;display:flex;gap:6px;';
  var nameInput = document.createElement('input');
  nameInput.placeholder = 'نام شما';
  nameInput.value = localStorage.getItem(nameKey) || '';
  nameInput.style.cssText = 'flex:1;padding:6px 8px;border:1px solid #cbd5e1;border-radius:8px;font-size:11px;';
  var phoneInput = document.createElement('input');
  phoneInput.placeholder = 'موبایل';
  phoneInput.value = localStorage.getItem(phoneKey) || '';
  phoneInput.dir = 'ltr';
  phoneInput.style.cssText = 'flex:1;padding:6px 8px;border:1px solid #cbd5e1;border-radius:8px;font-size:11px;';
  infoBar.appendChild(nameInput);
  infoBar.appendChild(phoneInput);

  var body = document.createElement('div');
  body.style.cssText = 'flex:1;overflow-y:auto;padding:10px;display:flex;flex-direction:column;gap:8px;background:#fff;';

  var form = document.createElement('form');
  form.style.cssText = 'display:flex;gap:6px;padding:8px;border-top:1px solid #e2e8f0;background:#f8fafc;';
  var msgInput = document.createElement('input');
  msgInput.placeholder = 'پیام خود را بنویسید...';
  msgInput.style.cssText = 'flex:1;padding:8px 10px;border:1px solid #cbd5e1;border-radius:8px;font-size:12px;';
  var sendBtn = document.createElement('button');
  sendBtn.type = 'submit';
  sendBtn.textContent = 'ارسال';
  sendBtn.style.cssText = 'background:' + cfg.color + ';color:#fff;border:none;border-radius:8px;padding:8px 12px;font-size:12px;font-weight:700;cursor:pointer;';
  form.appendChild(msgInput);
  form.appendChild(sendBtn);

  panel.appendChild(hdr);
  panel.appendChild(infoBar);
  panel.appendChild(body);
  panel.appendChild(form);
  wrap.appendChild(panel);
  wrap.appendChild(btn);
  document.body.appendChild(wrap);

  var renderMessages = function(list) {
    while (body.firstChild) body.removeChild(body.firstChild);
    var welcomeEl = document.createElement('div');
    welcomeEl.textContent = cfg.welcome;
    welcomeEl.style.cssText = 'align-self:flex-start;background:#f1f5f9;color:#0f172a;padding:8px 11px;border-radius:10px;font-size:12px;max-width:85%;line-height:1.6;';
    body.appendChild(welcomeEl);
    (list || []).forEach(function(m) {
      var el = document.createElement('div');
      el.textContent = m.text_content || '';
      var isIn = m.direction === 'in';
      el.style.cssText = (isIn
        ? 'align-self:flex-end;background:' + cfg.color + ';color:#fff;'
        : 'align-self:flex-start;background:#f1f5f9;color:#0f172a;') +
        'padding:8px 11px;border-radius:10px;font-size:12px;max-width:85%;line-height:1.6;white-space:pre-wrap;';
      body.appendChild(el);
    });
    body.scrollTop = body.scrollHeight;
  };

  var fetchMsgs = function() {
    fetch(cfg.baseUrl + '/api/chatbox/messages?sessionId=' + encodeURIComponent(sid))
      .then(function(r){ return r.json(); })
      .then(function(d){ renderMessages(d.messages || []); })
      .catch(function(){});
  };

  var open = false;
  var timer = null;
  var toggle = function() {
    open = !open;
    panel.style.display = open ? 'flex' : 'none';
    if (open) {
      fetchMsgs();
      if (!timer) timer = setInterval(fetchMsgs, 4000);
    } else if (timer) {
      clearInterval(timer);
      timer = null;
    }
  };
  btn.addEventListener('click', toggle);
  closeBtn.addEventListener('click', toggle);

  form.addEventListener('submit', function(e) {
    e.preventDefault();
    var text = msgInput.value.trim();
    if (!text) return;
    localStorage.setItem(nameKey, nameInput.value.trim());
    localStorage.setItem(phoneKey, phoneInput.value.trim());
    msgInput.value = '';
    fetch(cfg.baseUrl + '/api/chatbox/send', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        sessionId: sid,
        text: text,
        name: nameInput.value.trim() || 'بازدیدکننده سایت',
        phone: phoneInput.value.trim()
      })
    }).then(function(){ fetchMsgs(); }).catch(function(){});
  });
})();`;

    res.setHeader("Content-Type", "application/javascript; charset=utf-8");
    res.setHeader("Cache-Control", "no-store");
    res.send(script);
  });
};
