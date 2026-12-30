import crypto from "crypto";
import express from "express";
import type { Pool, RowDataPacket } from "mysql2/promise";

export interface MessagingActor {
  id: number;
  username: string;
  fullName: string;
  isAdmin: boolean;
  permissionLevel: number;
}

export interface MessagingRouteDeps {
  getPool: () => Pool;
  requireAuth: express.RequestHandler;
  requireAdmin: express.RequestHandler;
  asyncHandler: (
    fn: (req: express.Request, res: express.Response) => Promise<any>
  ) => express.RequestHandler;
  resolveActualTableName: (db: Pool, requested: string) => Promise<string>;
  getTableColumns: (table: string) => Promise<Set<string>>;
  findColumnCI: (cols: Set<string>, candidates: readonly string[]) => string | undefined;
  signToken: (payload: {
    id: number;
    username: string;
    fullName: string;
    isAdmin: boolean;
    permissionLevel: number;
  }) => string;
  isFullAccessUserRow: (user: Record<string, any>) => boolean;
  loadUserPermissionProfile: (
    username: string,
    baseIsAdmin: boolean,
    baseLevel: number
  ) => Promise<{
    isFullAccess: boolean;
    userLevel: number;
    roleId: string | null;
    roleTitle: string;
    permissions: Record<string, any>;
  }>;
}

export type SmsProvider = "custom_json" | "kavenegar" | "melipayamak" | "ippanel";

interface InternalMessagingConfig {
  safirApiKey: string;
  safirBotId: number | null;
  secondaryBotId: number | null;
  botToken: string;
  smsProvider: SmsProvider;
  smsApiUrl: string;
  smsApiKey: string;
  smsSender: string;
  smsOtpPatternCode: string;
  otpEnabled: boolean;
  otpBaleEnabled: boolean;
  otpSmsEnabled: boolean;
  otpDefaultChannel: "bale" | "sms";
  otpTtlSeconds: number;
  updatedBy: string | null;
  updatedAt: string | null;
}

export interface RuleCondition {
  field: string;
  operator: "equals" | "not_equals" | "contains" | "gte" | "lte" | "is_true" | "in";
  value: string;
}

interface MatchedRecipient {
  id: string | number;
  name: string;
  phone: string;
  carModel?: string;
  status?: string;
  username?: string;
}

// =====================================================================
// Security & Validation Helpers
// =====================================================================

const PERSIAN_DIGIT_MAP: Record<string, string> = {
  "۰": "0", "۱": "1", "۲": "2", "۳": "3", "۴": "4",
  "۵": "5", "۶": "6", "۷": "7", "۸": "8", "۹": "9",
  "٠": "0", "١": "1", "٢": "2", "٣": "3", "٤": "4",
  "٥": "5", "٦": "6", "٧": "7", "٨": "8", "٩": "9",
};

const toAsciiDigits = (input: unknown): string =>
  String(input ?? "").replace(/[۰-۹٠-٩]/g, (ch) => PERSIAN_DIGIT_MAP[ch] ?? ch);

/** Returns Iranian mobile as `989XXXXXXXXX` (12 digits) for Bale Safir v3 */
export const normalizeBalePhone = (raw: unknown): string | null => {
  let digits = toAsciiDigits(raw).replace(/\D/g, "");
  if (digits.startsWith("0098")) digits = digits.slice(4);
  if (digits.startsWith("98") && digits.length === 12 && digits[2] === "9") return digits;
  if (digits.startsWith("09") && digits.length === 11) return `98${digits.slice(1)}`;
  if (digits.startsWith("9") && digits.length === 10) return `98${digits}`;
  return null;
};

/** Returns Iranian mobile as `09XXXXXXXXX` (11 digits) for SMS panels */
export const normalizeLocalPhone = (raw: unknown): string | null => {
  const bale = normalizeBalePhone(raw);
  return bale ? `0${bale.slice(2)}` : null;
};

/** Returns last 10 digits (`9XXXXXXXXX`) for phone suffix matching */
const phoneSuffix10 = (raw: unknown): string | null => {
  const bale = normalizeBalePhone(raw);
  return bale ? bale.slice(2) : null;
};

const maskSecret = (val: string): string | null => {
  const s = val.trim();
  if (!s) return null;
  if (s.length <= 4) return "••••";
  return `••••${s.slice(-4)}`;
};

const isPrivateOrLoopbackHost = (hostname: string): boolean => {
  const h = hostname.trim().toLowerCase().replace(/^\[|\]$/g, "");
  if (
    h === "localhost" ||
    h === "0.0.0.0" ||
    h === "::1" ||
    h.endsWith(".localhost") ||
    h.endsWith(".local") ||
    h.endsWith(".internal")
  ) {
    return true;
  }
  const m = h.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (m) {
    const a = Number(m[1]);
    const b = Number(m[2]);
    if (a === 127 || a === 10 || a === 0) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
  }
  return false;
};

const isSafeExternalHttpsUrl = (rawUrl: string): boolean => {
  const trimmed = rawUrl.trim();
  if (!trimmed) return false;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== "https:" && parsed.protocol !== "http:") return false;
    if (isPrivateOrLoopbackHost(parsed.hostname)) return false;
    return true;
  } catch {
    return false;
  }
};

const hashOtpCode = (code: string, salt: string): string => {
  return crypto.scryptSync(code, salt, 32).toString("hex");
};

const verifyOtpHash = (code: string, salt: string, expectedHex: string): boolean => {
  try {
    const actual = Buffer.from(hashOtpCode(code, salt), "hex");
    const expected = Buffer.from(expectedHex, "hex");
    if (actual.length !== expected.length) return false;
    return crypto.timingSafeEqual(actual, expected);
  } catch {
    return false;
  }
};

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

const safeJsonParse = (raw: unknown, fallback: any) => {
  if (raw === null || raw === undefined) return fallback;
  if (typeof raw === "object") return raw;
  try {
    return JSON.parse(String(raw));
  } catch {
    return fallback;
  }
};

const sanitizeBotToken = (raw: string): string => raw.trim().replace(/^bot/i, "");

const isValidBotTokenFormat = (token: string): boolean =>
  /^\d{4,16}:[A-Za-z0-9_-]{12,128}$/.test(sanitizeBotToken(token));

const renderTemplate = (template: string, recipient: MatchedRecipient): string => {
  const nowFa = new Intl.DateTimeFormat("fa-IR", {
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
  return template
    .replace(/\{fullName\}/g, recipient.name || "کاربر گرامی")
    .replace(/\{name\}/g, recipient.name || "کاربر گرامی")
    .replace(/\{phone\}/g, recipient.phone || "")
    .replace(/\{carModel\}/g, recipient.carModel || "")
    .replace(/\{status\}/g, recipient.status || "")
    .replace(/\{username\}/g, recipient.username || "")
    .replace(/\{date\}/g, nowFa);
};

// In-memory rate limiter for public OTP requests (key -> timestamps[])
const otpIpHits = new Map<string, number[]>();
const OTP_IP_WINDOW_MS = 10 * 60 * 1000;
const OTP_IP_MAX_HITS = 15;
const OTP_COOLDOWN_MS = 60 * 1000;

const checkOtpIpRateLimit = (ip: string): boolean => {
  const now = Date.now();
  const prev = (otpIpHits.get(ip) || []).filter((t) => now - t < OTP_IP_WINDOW_MS);
  if (prev.length >= OTP_IP_MAX_HITS) {
    otpIpHits.set(ip, prev);
    return false;
  }
  prev.push(now);
  otpIpHits.set(ip, prev);
  if (otpIpHits.size > 5000) {
    for (const [k, list] of otpIpHits.entries()) {
      if (list.every((t) => now - t >= OTP_IP_WINDOW_MS)) otpIpHits.delete(k);
    }
  }
  return true;
};

// =====================================================================
// Database Schema Bootstrap
// =====================================================================

let messagingTablesReady = false;
let ensureTablesPromise: Promise<void> | null = null;

export const ensureMessagingTables = async (getPool: () => Pool): Promise<void> => {
  if (messagingTablesReady) return;
  if (ensureTablesPromise) return ensureTablesPromise;

  ensureTablesPromise = (async () => {
    const db = getPool();
    await db.query(`
      CREATE TABLE IF NOT EXISTS \`crm_messaging_config\` (
        \`id\` TINYINT NOT NULL,
        \`safir_api_key\` TEXT NULL,
        \`safir_bot_id\` BIGINT NULL,
        \`secondary_bot_id\` BIGINT NULL,
        \`bot_token\` TEXT NULL,
        \`sms_provider\` VARCHAR(32) NOT NULL DEFAULT 'custom_json',
        \`sms_api_url\` TEXT NULL,
        \`sms_api_key\` TEXT NULL,
        \`sms_sender\` VARCHAR(64) NULL,
        \`sms_otp_pattern_code\` VARCHAR(128) NULL,
        \`otp_enabled\` TINYINT(1) NOT NULL DEFAULT 1,
        \`otp_bale_enabled\` TINYINT(1) NOT NULL DEFAULT 1,
        \`otp_sms_enabled\` TINYINT(1) NOT NULL DEFAULT 1,
        \`otp_default_channel\` VARCHAR(16) NOT NULL DEFAULT 'bale',
        \`otp_ttl_seconds\` INT NOT NULL DEFAULT 120,
        \`updated_by\` VARCHAR(128) NULL,
        \`updated_at\` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        PRIMARY KEY (\`id\`)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `);

    await db.query(`
      CREATE TABLE IF NOT EXISTS \`crm_messaging_rules\` (
        \`id\` VARCHAR(96) NOT NULL,
        \`name\` VARCHAR(255) NOT NULL,
        \`description\` TEXT NULL,
        \`enabled\` TINYINT(1) NOT NULL DEFAULT 1,
        \`audience\` VARCHAR(32) NOT NULL DEFAULT 'crm_customers',
        \`channel\` VARCHAR(16) NOT NULL DEFAULT 'bale',
        \`bale_bot_id\` BIGINT NULL,
        \`conditions_json\` LONGTEXT NOT NULL,
        \`message_template\` TEXT NOT NULL,
        \`trigger_type\` VARCHAR(32) NOT NULL DEFAULT 'manual',
        \`event_name\` VARCHAR(64) NULL,
        \`created_by\` VARCHAR(128) NULL,
        \`created_by_name\` VARCHAR(255) NULL,
        \`updated_by\` VARCHAR(128) NULL,
        \`updated_by_name\` VARCHAR(255) NULL,
        \`last_run_at\` TIMESTAMP NULL,
        \`last_run_count\` INT NOT NULL DEFAULT 0,
        \`created_at\` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
        \`updated_at\` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        PRIMARY KEY (\`id\`),
        KEY \`idx_msg_rules_enabled\` (\`enabled\`),
        KEY \`idx_msg_rules_audience\` (\`audience\`)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `);

    await db.query(`
      CREATE TABLE IF NOT EXISTS \`crm_messaging_logs\` (
        \`id\` VARCHAR(96) NOT NULL,
        \`channel\` VARCHAR(24) NOT NULL,
        \`kind\` VARCHAR(24) NOT NULL,
        \`rule_id\` VARCHAR(96) NULL,
        \`recipient_name\` VARCHAR(255) NULL,
        \`recipient_phone\` VARCHAR(64) NOT NULL,
        \`message_preview\` TEXT NULL,
        \`bot_id\` BIGINT NULL,
        \`provider_message_id\` VARCHAR(128) NULL,
        \`status\` VARCHAR(24) NOT NULL,
        \`error_message\` TEXT NULL,
        \`sent_by\` VARCHAR(128) NULL,
        \`sent_by_name\` VARCHAR(255) NULL,
        \`created_at\` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
        PRIMARY KEY (\`id\`),
        KEY \`idx_msg_logs_created\` (\`created_at\`),
        KEY \`idx_msg_logs_channel\` (\`channel\`),
        KEY \`idx_msg_logs_status\` (\`status\`)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `);

    await db.query(`
      CREATE TABLE IF NOT EXISTS \`crm_otp_codes\` (
        \`id\` VARCHAR(96) NOT NULL,
        \`user_id\` INT NOT NULL,
        \`username\` VARCHAR(128) NOT NULL,
        \`phone_normalized\` VARCHAR(32) NOT NULL,
        \`channel\` VARCHAR(16) NOT NULL,
        \`code_hash\` VARCHAR(128) NOT NULL,
        \`code_salt\` VARCHAR(64) NOT NULL,
        \`attempts\` INT NOT NULL DEFAULT 0,
        \`max_attempts\` INT NOT NULL DEFAULT 5,
        \`used_at\` TIMESTAMP NULL,
        \`expires_at\` TIMESTAMP NOT NULL,
        \`request_ip\` VARCHAR(64) NULL,
        \`created_at\` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
        PRIMARY KEY (\`id\`),
        KEY \`idx_otp_phone\` (\`phone_normalized\`),
        KEY \`idx_otp_username\` (\`username\`),
        KEY \`idx_otp_expires\` (\`expires_at\`)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `);

    await db.query(`
      CREATE TABLE IF NOT EXISTS \`crm_messaging_templates\` (
        \`id\` VARCHAR(96) NOT NULL,
        \`title\` VARCHAR(255) NOT NULL,
        \`category\` VARCHAR(128) NULL,
        \`channel\` VARCHAR(24) NOT NULL DEFAULT 'ALL',
        \`content\` TEXT NOT NULL,
        \`created_by\` VARCHAR(128) NULL,
        \`created_by_name\` VARCHAR(255) NULL,
        \`created_at\` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
        \`updated_at\` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        PRIMARY KEY (\`id\`)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `);

    messagingTablesReady = true;
  })().finally(() => {
    ensureTablesPromise = null;
  });

  return ensureTablesPromise;
};

// =====================================================================
// Config Loader (DB + process.env fallback, never exposes raw secrets)
// =====================================================================

export const loadMessagingConfig = async (
  db: Pool,
  resolveActualTableName: (db: Pool, name: string) => Promise<string>
): Promise<InternalMessagingConfig> => {
  let row: RowDataPacket | undefined;
  try {
    const [rows] = await db.query<RowDataPacket[]>(
      "SELECT * FROM `crm_messaging_config` WHERE id = 1 LIMIT 1"
    );
    row = rows[0];
  } catch {
    row = undefined;
  }

  let legacySettingsSmsKey = "";
  if (!row?.sms_api_key && !process.env.SMS_API_KEY) {
    try {
      const settingsTable = await resolveActualTableName(db, "settings");
      const [sRows] = await db.query<RowDataPacket[]>(
        `SELECT smsApiKey FROM \`${settingsTable}\` LIMIT 1`
      );
      if (sRows[0]?.smsApiKey) legacySettingsSmsKey = String(sRows[0].smsApiKey).trim();
    } catch {
      // ignore if settings table doesn't expose smsApiKey
    }
  }

  const envBotIdRaw = Number(process.env.BALE_SAFIR_BOT_ID || 0);
  const dbBotIdRaw = Number(row?.safir_bot_id || 0);
  const dbSecBotIdRaw = Number(row?.secondary_bot_id || 0);
  const providerRaw = String(row?.sms_provider || process.env.SMS_PROVIDER || "custom_json").trim().toLowerCase();
  const smsProvider: SmsProvider =
    providerRaw === "kavenegar" || providerRaw === "melipayamak" || providerRaw === "ippanel"
      ? providerRaw
      : "custom_json";

  const ttlRaw = Number(row?.otp_ttl_seconds || 120);

  return {
    safirApiKey: String(row?.safir_api_key || process.env.BALE_SAFIR_API_KEY || "").trim(),
    safirBotId: dbBotIdRaw > 0 ? dbBotIdRaw : envBotIdRaw > 0 ? envBotIdRaw : null,
    secondaryBotId: dbSecBotIdRaw > 0 ? dbSecBotIdRaw : null,
    botToken: String(row?.bot_token || process.env.BALE_BOT_TOKEN || "").trim(),
    smsProvider,
    smsApiUrl: String(row?.sms_api_url || process.env.SMS_API_URL || "").trim(),
    smsApiKey: String(row?.sms_api_key || process.env.SMS_API_KEY || legacySettingsSmsKey || "").trim(),
    smsSender: String(row?.sms_sender || process.env.SMS_SENDER || "").trim(),
    smsOtpPatternCode: String(row?.sms_otp_pattern_code || process.env.SMS_OTP_PATTERN_CODE || "").trim(),
    otpEnabled: row ? Boolean(row.otp_enabled) : true,
    otpBaleEnabled: row ? Boolean(row.otp_bale_enabled) : true,
    otpSmsEnabled: row ? Boolean(row.otp_sms_enabled) : true,
    otpDefaultChannel: row?.otp_default_channel === "sms" ? "sms" : "bale",
    otpTtlSeconds: Math.min(600, Math.max(60, Number.isFinite(ttlRaw) ? ttlRaw : 120)),
    updatedBy: row?.updated_by ? String(row.updated_by) : null,
    updatedAt: row?.updated_at ? new Date(row.updated_at).toISOString() : null,
  };
};

const toPublicConfig = (cfg: InternalMessagingConfig) => ({
  hasSafirApiKey: Boolean(cfg.safirApiKey),
  safirApiKeyHint: maskSecret(cfg.safirApiKey),
  safirBotId: cfg.safirBotId,
  secondaryBotId: cfg.secondaryBotId,
  hasBotToken: Boolean(cfg.botToken),
  botTokenHint: maskSecret(cfg.botToken),
  smsProvider: cfg.smsProvider,
  smsApiUrl: cfg.smsApiUrl,
  hasSmsApiKey: Boolean(cfg.smsApiKey),
  smsApiKeyHint: maskSecret(cfg.smsApiKey),
  smsSender: cfg.smsSender,
  smsOtpPatternCode: cfg.smsOtpPatternCode,
  otpEnabled: cfg.otpEnabled,
  otpBaleEnabled: cfg.otpBaleEnabled,
  otpSmsEnabled: cfg.otpSmsEnabled,
  otpDefaultChannel: cfg.otpDefaultChannel,
  otpTtlSeconds: cfg.otpTtlSeconds,
  safirConfigured: Boolean(cfg.safirApiKey && cfg.safirBotId),
  smsConfigured: Boolean(
    cfg.smsApiKey && (cfg.smsProvider !== "custom_json" || isSafeExternalHttpsUrl(cfg.smsApiUrl))
  ),
  updatedBy: cfg.updatedBy,
  updatedAt: cfg.updatedAt,
});

// =====================================================================
// Delivery Logging Helper (NEVER logs raw OTP codes)
// =====================================================================

export const recordDeliveryLog = async (
  db: Pool,
  entry: {
    channel: "BALE" | "SMS" | "BALE_BOT";
    kind: "SINGLE" | "BULK" | "OTP" | "RULE";
    ruleId?: string | null;
    recipientName?: string | null;
    recipientPhone: string;
    messagePreview: string;
    botId?: number | null;
    providerMessageId?: string | null;
    status: "SENT" | "FAILED";
    errorMessage?: string | null;
    sentBy?: string | null;
    sentByName?: string | null;
  }
) => {
  try {
    const id = `msg-${Date.now()}-${crypto.randomBytes(4).toString("hex")}`;
    await db.execute(
      `INSERT INTO \`crm_messaging_logs\`
        (id, channel, kind, rule_id, recipient_name, recipient_phone, message_preview, bot_id, provider_message_id, status, error_message, sent_by, sent_by_name)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        id,
        entry.channel,
        entry.kind,
        entry.ruleId || null,
        entry.recipientName ? String(entry.recipientName).slice(0, 255) : null,
        String(entry.recipientPhone || "").slice(0, 64),
        String(entry.messagePreview || "").slice(0, 1000),
        entry.botId || null,
        entry.providerMessageId ? String(entry.providerMessageId).slice(0, 128) : null,
        entry.status,
        entry.errorMessage ? String(entry.errorMessage).slice(0, 500) : null,
        entry.sentBy ? String(entry.sentBy).slice(0, 128) : null,
        entry.sentByName ? String(entry.sentByName).slice(0, 255) : null,
      ]
    );
  } catch (err: any) {
    console.warn("Messaging log write skipped:", err?.code || err?.message);
  }
};

// =====================================================================
// Bale Safir v3 & Bale Bot API Dispatchers
// Docs: https://docs.bale.ai/ and https://docs.bale.ai/safir
// =====================================================================

const translateBaleError = (status: number, body: any): string => {
  const errCode = body?.error_data?.code || body?.error_code || body?.code || "";
  const errDesc = body?.error_data?.description || body?.description || body?.message || "";
  if (status === 401 || status === 403) {
    return "کلید دسترسی api-access-key یا شناسه ربات بله (bot_id) نامعتبر است.";
  }
  if (status === 402 || String(errCode).toLowerCase().includes("balance") || String(errCode).toLowerCase().includes("credit")) {
    return "اعتبار/موجودی سرویس سفیر بله کافی نیست.";
  }
  if (status === 404 || String(errDesc).toLowerCase().includes("not found")) {
    return "کاربر با این شماره موبایل در پیام‌رسان بله یافت نشد.";
  }
  if (status === 429) {
    return "تعداد درخواست‌ها به سرویس سفیر بله بیش از حد مجاز است. کمی بعد دوباره تلاش کنید.";
  }
  return errDesc
    ? `خطای سرویس سفیر بله (${status}): ${String(errDesc).slice(0, 180)}`
    : `خطای سرویس سفیر بله (کد HTTP ${status})`;
};

export const sendViaBaleSafir = async (
  cfg: InternalMessagingConfig,
  params: {
    phone: string;
    botId?: number | null;
    text?: string;
    otp?: string;
    requestId?: string;
  }
): Promise<{ ok: boolean; messageId?: string; error?: string; phoneNormalized: string }> => {
  const phoneNormalized = normalizeBalePhone(params.phone);
  if (!phoneNormalized) {
    return {
      ok: false,
      error: "شماره موبایل نامعتبر است (باید شماره موبایل معتبر ایران باشد).",
      phoneNormalized: String(params.phone || ""),
    };
  }
  if (!cfg.safirApiKey) {
    return {
      ok: false,
      error: "کلید API سفیر بله (BALE_SAFIR_API_KEY) تنظیم نشده است.",
      phoneNormalized,
    };
  }
  const botId = Number(params.botId || cfg.safirBotId || 0);
  if (!botId || !Number.isFinite(botId)) {
    return {
      ok: false,
      error: "شناسه ربات بله (bot_id) تنظیم نشده است.",
      phoneNormalized,
    };
  }

  let messageData: Record<string, any>;
  if (params.otp !== undefined) {
    const cleanOtp = toAsciiDigits(params.otp).replace(/\D/g, "");
    if (!cleanOtp || cleanOtp.length < 4 || cleanOtp.length > 10) {
      return { ok: false, error: "کد OTP باید بین ۴ تا ۱۰ رقم عددی باشد.", phoneNormalized };
    }
    messageData = { otp_message: { otp: cleanOtp } };
  } else {
    const text = String(params.text || "").trim();
    if (!text) {
      return { ok: false, error: "متن پیام خالی است.", phoneNormalized };
    }
    messageData = { message: { text } };
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 15_000);
  try {
    const resp = await fetch("https://safir.bale.ai/api/v3/send_message", {
      method: "POST",
      headers: {
        "api-access-key": cfg.safirApiKey,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        bot_id: botId,
        phone_number: phoneNormalized,
        request_id: params.requestId || crypto.randomUUID(),
        message_data: messageData,
      }),
      signal: controller.signal,
    });
    const textBody = await resp.text();
    const jsonBody = safeJsonParse(textBody, {});

    if (!resp.ok || jsonBody?.error_data) {
      return {
        ok: false,
        error: translateBaleError(resp.status, jsonBody),
        phoneNormalized,
      };
    }

    return {
      ok: true,
      messageId: jsonBody?.message_id ? String(jsonBody.message_id) : undefined,
      phoneNormalized,
    };
  } catch (err: any) {
    const isTimeout = err?.name === "AbortError";
    return {
      ok: false,
      error: isTimeout
        ? "مهلت زمانی اتصال به سرویس سفیر بله به پایان رسید."
        : `خطا در ارتباط با سرویس سفیر بله: ${err?.message || "نامشخص"}`,
      phoneNormalized,
    };
  } finally {
    clearTimeout(timer);
  }
};

const callBaleBotApi = async (
  botToken: string,
  method: "getMe" | "sendMessage",
  payload?: Record<string, any>
): Promise<{ ok: boolean; result?: any; error?: string }> => {
  const token = sanitizeBotToken(botToken);
  if (!isValidBotTokenFormat(token)) {
    return { ok: false, error: "فرمت توکن ربات بله نامعتبر است (باید مانند 123456:ABC... باشد)." };
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 12_000);
  try {
    const url = `https://tapi.bale.ai/bot${encodeURIComponent(token)}/${method}`;
    const resp = await fetch(url, {
      method: payload ? "POST" : "GET",
      headers: payload ? { "Content-Type": "application/json" } : undefined,
      body: payload ? JSON.stringify(payload) : undefined,
      signal: controller.signal,
    });
    const body = safeJsonParse(await resp.text(), {});
    if (!resp.ok || body?.ok === false) {
      return {
        ok: false,
        error: body?.description
          ? `خطای API ربات بله: ${String(body.description).slice(0, 180)}`
          : `اتصال به ربات بله ناموفق بود (کد ${resp.status}).`,
      };
    }
    return { ok: true, result: body?.result ?? body };
  } catch (err: any) {
    return {
      ok: false,
      error: err?.name === "AbortError"
        ? "مهلت اتصال به API ربات بله به پایان رسید."
        : `خطا در اتصال به ربات بله: ${err?.message || "نامشخص"}`,
    };
  } finally {
    clearTimeout(timer);
  }
};

// =====================================================================
// SMS Panel Adapter (Kavenegar / Melipayamak / IPPanel / Custom HTTPS)
// =====================================================================

export const sendViaSmsPanel = async (
  cfg: InternalMessagingConfig,
  params: { phone: string; message: string; otp?: string }
): Promise<{ ok: boolean; messageId?: string; error?: string; phoneNormalized: string }> => {
  const phoneNormalized = normalizeLocalPhone(params.phone);
  if (!phoneNormalized) {
    return {
      ok: false,
      error: "شماره موبایل نامعتبر است (باید مانند 09123456789 باشد).",
      phoneNormalized: String(params.phone || ""),
    };
  }
  if (!cfg.smsApiKey) {
    return {
      ok: false,
      error: "کلید API پنل پیامکی (SMS_API_KEY) تنظیم نشده است.",
      phoneNormalized,
    };
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 15_000);
  try {
    if (cfg.smsProvider === "kavenegar") {
      const apiKey = encodeURIComponent(cfg.smsApiKey);
      const url = params.otp && cfg.smsOtpPatternCode
        ? `https://api.kavenegar.com/v1/${apiKey}/verify/lookup.json`
        : `https://api.kavenegar.com/v1/${apiKey}/sms/send.json`;
      const form = new URLSearchParams();
      form.set("receptor", phoneNormalized);
      if (params.otp && cfg.smsOtpPatternCode) {
        form.set("token", params.otp);
        form.set("template", cfg.smsOtpPatternCode);
      } else {
        form.set("message", params.message);
        if (cfg.smsSender) form.set("sender", cfg.smsSender);
      }
      const resp = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: form.toString(),
        signal: controller.signal,
      });
      const data = safeJsonParse(await resp.text(), {});
      if (!resp.ok || Number(data?.return?.status) !== 200) {
        return {
          ok: false,
          error: data?.return?.message
            ? `خطای کاوه‌نگار: ${String(data.return.message)}`
            : `خطای کاوه‌نگار (کد ${resp.status})`,
          phoneNormalized,
        };
      }
      return {
        ok: true,
        messageId: data?.entries?.[0]?.messageid ? String(data.entries[0].messageid) : undefined,
        phoneNormalized,
      };
    }

    if (cfg.smsProvider === "melipayamak") {
      const apiKey = encodeURIComponent(cfg.smsApiKey);
      const endpoint = params.otp && cfg.smsOtpPatternCode
        ? `https://console.melipayamak.com/api/send/otp/${encodeURIComponent(cfg.smsOtpPatternCode)}`
        : `https://console.melipayamak.com/api/send/advanced/${apiKey}`;
      const payload = params.otp && cfg.smsOtpPatternCode
        ? { to: phoneNormalized, otp: params.otp }
        : { from: cfg.smsSender || "", to: [phoneNormalized], text: params.message, udh: "" };
      const resp = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
        signal: controller.signal,
      });
      const data = safeJsonParse(await resp.text(), {});
      if (!resp.ok) {
        return {
          ok: false,
          error: data?.status ? `خطای ملی‌پیامک: ${String(data.status)}` : `خطای ملی‌پیامک (کد ${resp.status})`,
          phoneNormalized,
        };
      }
      const msgId = Array.isArray(data?.recIds) ? String(data.recIds[0]) : (data?.recId || data?.receiptId ? String(data.recId || data.receiptId) : undefined);
      return { ok: true, messageId: msgId, phoneNormalized };
    }

    if (cfg.smsProvider === "ippanel") {
      const endpoint = params.otp && cfg.smsOtpPatternCode
        ? "https://api2.ippanel.com/api/v1/sms/pattern/normal/send"
        : "https://api2.ippanel.com/api/v1/sms/send/webservice/single";
      const payload = params.otp && cfg.smsOtpPatternCode
        ? {
            code: cfg.smsOtpPatternCode,
            sender: cfg.smsSender,
            recipient: phoneNormalized,
            variable: { code: params.otp, otp: params.otp },
          }
        : {
            recipient: [phoneNormalized],
            sender: cfg.smsSender,
            message: params.message,
          };
      const resp = await fetch(endpoint, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          apikey: cfg.smsApiKey,
        },
        body: JSON.stringify(payload),
        signal: controller.signal,
      });
      const data = safeJsonParse(await resp.text(), {});
      if (!resp.ok || (data?.status && data.status !== "OK")) {
        return {
          ok: false,
          error: data?.error_message
            ? `خطای IPPanel: ${String(data.error_message)}`
            : `خطای IPPanel (کد ${resp.status})`,
          phoneNormalized,
        };
      }
      return { ok: true, messageId: data?.data?.message_id ? String(data.data.message_id) : undefined, phoneNormalized };
    }

    // custom_json gateway (must pass SSRF URL validation)
    if (!isSafeExternalHttpsUrl(cfg.smsApiUrl)) {
      return {
        ok: false,
        error: "آدرس وب‌سرویس پیامک (SMS_API_URL) معتبر نیست یا تنظیم نشده است.",
        phoneNormalized,
      };
    }
    const resp = await fetch(cfg.smsApiUrl, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${cfg.smsApiKey}`,
        "x-api-key": cfg.smsApiKey,
      },
      body: JSON.stringify({
        to: phoneNormalized,
        number: phoneNormalized,
        sender: cfg.smsSender || undefined,
        message: params.message,
        ...(params.otp ? { otp: params.otp, pattern_code: cfg.smsOtpPatternCode || undefined } : {}),
      }),
      signal: controller.signal,
    });
    const data = safeJsonParse(await resp.text(), {});
    if (!resp.ok) {
      return {
        ok: false,
        error: data?.message ? `خطای پنل پیامک: ${String(data.message)}` : `خطای پنل پیامک (کد ${resp.status})`,
        phoneNormalized,
      };
    }
    return { ok: true, messageId: data?.message_id || data?.id ? String(data.message_id || data.id) : undefined, phoneNormalized };
  } catch (err: any) {
    return {
      ok: false,
      error: err?.name === "AbortError"
        ? "مهلت زمانی اتصال به پنل پیامک به پایان رسید."
        : `خطا در ارتباط با پنل پیامک: ${err?.message || "نامشخص"}`,
      phoneNormalized,
    };
  } finally {
    clearTimeout(timer);
  }
};

// =====================================================================
// Rule Condition Evaluator (against live MySQL contacts / users_auth)
// =====================================================================

const evalCondition = (actualRaw: unknown, cond: RuleCondition): boolean => {
  const actualStr = String(actualRaw ?? "").trim().toLowerCase();
  const targetStr = String(cond.value ?? "").trim().toLowerCase();

  switch (cond.operator) {
    case "is_true":
      return Boolean(actualRaw && actualStr !== "0" && actualStr !== "false" && actualStr !== "no");
    case "equals":
      return actualStr === targetStr;
    case "not_equals":
      return actualStr !== targetStr;
    case "contains":
      return Boolean(targetStr) && actualStr.includes(targetStr);
    case "in": {
      const list = targetStr.split(/[,،\n]/).map((x) => x.trim()).filter(Boolean);
      return list.includes(actualStr);
    }
    case "gte": {
      const a = Number(actualRaw);
      const b = Number(cond.value);
      return Number.isFinite(a) && Number.isFinite(b) && a >= b;
    }
    case "lte": {
      const a = Number(actualRaw);
      const b = Number(cond.value);
      return Number.isFinite(a) && Number.isFinite(b) && a <= b;
    }
    default:
      return true;
  }
};

const evaluateRuleRecipients = async (
  deps: MessagingRouteDeps,
  audience: string,
  conditions: RuleCondition[]
): Promise<MatchedRecipient[]> => {
  const db = deps.getPool();
  const results: MatchedRecipient[] = [];

  if (audience === "staff") {
    const usersTable = await deps.resolveActualTableName(db, "users_auth");
    const [rows] = await db.query<RowDataPacket[]>(
      `SELECT id, username, full_name, permission_level, isAdmin, mobile, email, birth_date FROM \`${usersTable}\` ORDER BY id ASC LIMIT 2000`
    );
    for (const r of rows) {
      const mobile = String(r.mobile || "").trim();
      const validPhone = normalizeBalePhone(mobile);
      if (!validPhone) continue;
      let birthMonth = "";
      if (r.birth_date) {
        const parts = toAsciiDigits(r.birth_date).split(/[\/\-]/);
        if (parts.length >= 2) birthMonth = String(Number(parts[1]) || "");
      }
      const fieldValues: Record<string, unknown> = {
        full_name: r.full_name || r.username,
        username: r.username,
        permission_level: Number(r.permission_level ?? 1),
        is_admin: r.isAdmin ? "1" : "0",
        has_mobile: Boolean(validPhone),
        birth_month: birthMonth,
        mobile,
      };
      const matched = conditions.every((c) => evalCondition(fieldValues[c.field], c));
      if (matched) {
        results.push({
          id: r.id,
          name: String(r.full_name || r.username || "همکار گرامی"),
          phone: normalizeLocalPhone(mobile) || mobile,
          username: String(r.username || ""),
        });
      }
    }
    return results;
  }

  if (audience === "custom") {
    const rawCond = conditions.find((c) => c.field === "custom_phones");
    if (!rawCond?.value) return [];
    const tokens = toAsciiDigits(rawCond.value)
      .split(/[\s,،;\n]+/)
      .map((x) => x.trim())
      .filter(Boolean);
    const seen = new Set<string>();
    tokens.forEach((t, idx) => {
      const norm = normalizeLocalPhone(t);
      if (norm && !seen.has(norm)) {
        seen.add(norm);
        results.push({ id: `custom-${idx}`, name: "مخاطب", phone: norm });
      }
    });
    return results;
  }

  // Default: CRM customers (`contacts` table)
  const contactsTable = await deps.resolveActualTableName(db, "contacts");
  const cols = await deps.getTableColumns(contactsTable);
  const idCol = deps.findColumnCI(cols, ["id"]) || "id";
  const nameCol = deps.findColumnCI(cols, ["name", "full_name", "fullName", "customer_name"]);
  const phoneCol = deps.findColumnCI(cols, ["Number", "phone", "mobile", "contact_phone"]);
  const carCol = deps.findColumnCI(cols, ["car_model", "carModel", "model", "car"]);
  const statusCol = deps.findColumnCI(cols, ["status", "lead_status", "stage"]);
  const sourceCol = deps.findColumnCI(cols, ["source", "channel", "origin"]);
  const cityCol = deps.findColumnCI(cols, ["city", "province", "location"]);
  const agentCol = deps.findColumnCI(cols, ["sales_agent", "agent", "owner", "assigned_to", "created_by_name"]);
  const createdCol = deps.findColumnCI(cols, ["created_at", "createdAt", "date", "register_time"]);
  const followUpCol = deps.findColumnCI(cols, ["next_follow_up", "follow_up_date", "reminder_date"]);

  if (!phoneCol) return [];

  const selectCols = [
    `\`${idCol}\` AS _id`,
    nameCol ? `\`${nameCol}\` AS _name` : "'' AS _name",
    `\`${phoneCol}\` AS _phone`,
    carCol ? `\`${carCol}\` AS _car` : "'' AS _car",
    statusCol ? `\`${statusCol}\` AS _status` : "'' AS _status",
    sourceCol ? `\`${sourceCol}\` AS _source` : "'' AS _source",
    cityCol ? `\`${cityCol}\` AS _city` : "'' AS _city",
    agentCol ? `\`${agentCol}\` AS _agent` : "'' AS _agent",
    createdCol ? `\`${createdCol}\` AS _created` : "NULL AS _created",
    followUpCol ? `\`${followUpCol}\` AS _followup` : "NULL AS _followup",
  ];

  const [rows] = await db.query<RowDataPacket[]>(
    `SELECT ${selectCols.join(", ")} FROM \`${contactsTable}\` ORDER BY \`${idCol}\` DESC LIMIT 5000`
  );

  const nowMs = Date.now();
  const seenPhones = new Set<string>();

  for (const r of rows) {
    const localPhone = normalizeLocalPhone(r._phone);
    if (!localPhone || seenPhones.has(localPhone)) continue;

    let createdDaysAgo = 0;
    if (r._created) {
      const dt = new Date(r._created).getTime();
      if (Number.isFinite(dt)) {
        createdDaysAgo = Math.max(0, Math.floor((nowMs - dt) / 86_400_000));
      }
    }

    let followUpOverdue = false;
    if (r._followup) {
      const dt = new Date(r._followup).getTime();
      if (Number.isFinite(dt) && dt < nowMs) followUpOverdue = true;
    }

    const fieldValues: Record<string, unknown> = {
      status: r._status || "",
      car_model: r._car || "",
      source: r._source || "",
      city: r._city || "",
      sales_agent: r._agent || "",
      has_phone: true,
      created_days_ago: createdDaysAgo,
      follow_up_overdue: followUpOverdue,
      full_name: r._name || "",
      custom_text_search: `${r._name || ""} ${r._car || ""} ${r._status || ""} ${r._source || ""}`,
    };

    const matched = conditions.every((c) => evalCondition(fieldValues[c.field], c));
    if (matched) {
      seenPhones.add(localPhone);
      results.push({
        id: r._id,
        name: String(r._name || "مشتری گرامی"),
        phone: localPhone,
        carModel: String(r._car || ""),
        status: String(r._status || ""),
      });
      if (results.length >= 500) break;
    }
  }

  return results;
};

// =====================================================================
// Mount Express Routes
// =====================================================================

export const mountMessagingAndOtpRoutes = (
  router: express.Router,
  deps: MessagingRouteDeps
): void => {
  const { getPool, requireAuth, requireAdmin, asyncHandler } = deps;

  // ---------------- Public OTP Login Endpoints ----------------

  router.get(
    "/auth/otp/options",
    asyncHandler(async (_req, res) => {
      await ensureMessagingTables(getPool);
      const cfg = await loadMessagingConfig(getPool(), deps.resolveActualTableName);
      const baleReady = Boolean(cfg.otpBaleEnabled && cfg.safirApiKey && cfg.safirBotId);
      const smsReady = Boolean(
        cfg.otpSmsEnabled &&
          cfg.smsApiKey &&
          (cfg.smsProvider !== "custom_json" || isSafeExternalHttpsUrl(cfg.smsApiUrl))
      );
      res.json({
        enabled: cfg.otpEnabled,
        channels: { bale: baleReady, sms: smsReady },
        defaultChannel:
          cfg.otpDefaultChannel === "bale" && baleReady
            ? "bale"
            : smsReady
              ? "sms"
              : "bale",
        ttlSeconds: cfg.otpTtlSeconds,
      });
    })
  );

  router.post(
    "/auth/otp/request",
    asyncHandler(async (req, res) => {
      await ensureMessagingTables(getPool);
      const clientIp = String(req.headers["x-forwarded-for"] || req.socket.remoteAddress || "unknown")
        .split(",")[0]
        .trim();
      if (!checkOtpIpRateLimit(clientIp)) {
        return res.status(429).json({ message: "تعداد درخواست‌های کد یکبار مصرف زیاد است. لطفاً چند دقیقه دیگر تلاش کنید." });
      }

      const identifier = String(req.body?.identifier || req.body?.phone || req.body?.username || "").trim();
      const channel: "bale" | "sms" = req.body?.channel === "sms" ? "sms" : "bale";
      if (!identifier) {
        return res.status(400).json({ message: "لطفاً شماره موبایل یا نام کاربری خود را وارد کنید." });
      }

      const db = getPool();
      const cfg = await loadMessagingConfig(db, deps.resolveActualTableName);
      if (!cfg.otpEnabled) {
        return res.status(403).json({ message: "ورود با رمز یکبار مصرف (OTP) توسط مدیر سیستم غیرفعال است." });
      }
      if (channel === "bale" && (!cfg.otpBaleEnabled || !cfg.safirApiKey || !cfg.safirBotId)) {
        return res.status(503).json({ message: "ارسال رمز یکبار مصرف از طریق پیام‌رسان بله هنوز پیکربندی نشده است." });
      }
      if (
        channel === "sms" &&
        (!cfg.otpSmsEnabled ||
          !cfg.smsApiKey ||
          (cfg.smsProvider === "custom_json" && !isSafeExternalHttpsUrl(cfg.smsApiUrl)))
      ) {
        return res.status(503).json({ message: "ارسال رمز یکبار مصرف از طریق پنل پیامکی هنوز پیکربندی نشده است." });
      }

      const usersTable = await deps.resolveActualTableName(db, "users_auth");
      const suffix = phoneSuffix10(identifier);

      let user: RowDataPacket | undefined;
      if (suffix) {
        const [rows] = await db.query<RowDataPacket[]>(
          `SELECT id, username, full_name, mobile, isAdmin, permission_level FROM \`${usersTable}\` WHERE mobile IS NOT NULL AND mobile != ''`
        );
        user = rows.find((u) => phoneSuffix10(u.mobile) === suffix);
      }
      if (!user) {
        const [rows] = await db.execute<RowDataPacket[]>(
          `SELECT id, username, full_name, mobile, isAdmin, permission_level FROM \`${usersTable}\` WHERE username = ? LIMIT 1`,
          [identifier]
        );
        user = rows[0];
      }

      if (!user || !normalizeBalePhone(user.mobile)) {
        return res.status(404).json({
          message: "کاربری با این شماره موبایل یا نام کاربری (دارای شماره موبایل معتبر) در سیستم یافت نشد.",
        });
      }

      const normalizedPhone = normalizeBalePhone(user.mobile)!;

      // Cooldown check (60 seconds per user & channel)
      const [recent] = await db.execute<RowDataPacket[]>(
        `SELECT created_at FROM \`crm_otp_codes\`
         WHERE user_id = ? AND channel = ?
         ORDER BY created_at DESC LIMIT 1`,
        [Number(user.id), channel]
      );
      if (recent[0]?.created_at) {
        const elapsed = Date.now() - new Date(recent[0].created_at).getTime();
        if (elapsed < OTP_COOLDOWN_MS) {
          const waitSec = Math.ceil((OTP_COOLDOWN_MS - elapsed) / 1000);
          return res.status(429).json({
            message: `لطفاً ${waitSec} ثانیه صبر کنید و سپس دوباره درخواست کد دهید.`,
            retryAfterSeconds: waitSec,
          });
        }
      }

      // Generate cryptographically secure 6-digit OTP & store only its scrypt hash
      const otpCode = String(crypto.randomInt(100000, 1000000));
      const salt = crypto.randomBytes(16).toString("hex");
      const hash = hashOtpCode(otpCode, salt);
      const otpId = `otp-${Date.now()}-${crypto.randomBytes(4).toString("hex")}`;
      const expiresAt = new Date(Date.now() + cfg.otpTtlSeconds * 1000);

      // Invalidate previous unused codes for this user
      await db.execute(
        "UPDATE `crm_otp_codes` SET used_at = NOW() WHERE user_id = ? AND used_at IS NULL",
        [Number(user.id)]
      );

      await db.execute(
        `INSERT INTO \`crm_otp_codes\`
          (id, user_id, username, phone_normalized, channel, code_hash, code_salt, attempts, max_attempts, expires_at, request_ip)
         VALUES (?, ?, ?, ?, ?, ?, ?, 0, 5, ?, ?)`,
        [otpId, Number(user.id), String(user.username), normalizedPhone, channel, hash, salt, expiresAt, clientIp.slice(0, 64)]
      );

      const dispatch =
        channel === "bale"
          ? await sendViaBaleSafir(cfg, {
              phone: normalizedPhone,
              botId: cfg.safirBotId,
              otp: otpCode,
            })
          : await sendViaSmsPanel(cfg, {
              phone: normalizedPhone,
              message: `کد ورود به سامانه AutoLead: ${otpCode}\nاین کد تا ${Math.round(cfg.otpTtlSeconds / 60)} دقیقه معتبر است.`,
              otp: otpCode,
            });

      await recordDeliveryLog(db, {
        channel: channel === "bale" ? "BALE" : "SMS",
        kind: "OTP",
        recipientName: String(user.full_name || user.username),
        recipientPhone: `0${normalizedPhone.slice(2)}`,
        messagePreview: "ارسال کد یکبار مصرف ورود (OTP)",
        botId: channel === "bale" ? cfg.safirBotId : null,
        providerMessageId: dispatch.messageId,
        status: dispatch.ok ? "SENT" : "FAILED",
        errorMessage: dispatch.error,
        sentBy: "otp_auth",
        sentByName: "سامانه ورود OTP",
      });

      if (!dispatch.ok) {
        await db.execute("DELETE FROM `crm_otp_codes` WHERE id = ?", [otpId]);
        return res.status(502).json({ message: dispatch.error || "ارسال کد یکبار مصرف ناموفق بود." });
      }

      const maskedPhone = `${normalizedPhone.slice(2, 5)}••••${normalizedPhone.slice(-3)}`;
      res.json({
        success: true,
        channel,
        maskedPhone: `0${maskedPhone}`,
        expiresInSeconds: cfg.otpTtlSeconds,
        message:
          channel === "bale"
            ? `کد یکبار مصرف به پیام‌رسان بله شماره 0${maskedPhone} ارسال شد.`
            : `کد یکبار مصرف از طریق پیامک به شماره 0${maskedPhone} ارسال شد.`,
      });
    })
  );

  router.post(
    "/auth/otp/verify",
    asyncHandler(async (req, res) => {
      await ensureMessagingTables(getPool);
      const identifier = String(req.body?.identifier || req.body?.phone || req.body?.username || "").trim();
      const code = toAsciiDigits(req.body?.code || "").replace(/\D/g, "");
      if (!identifier || code.length < 4) {
        return res.status(400).json({ message: "نام کاربری/شماره موبایل و کد یکبار مصرف الزامی است." });
      }

      const db = getPool();
      const suffix = phoneSuffix10(identifier);
      const phoneKey = suffix ? `98${suffix}` : null;

      const [rows] = phoneKey
        ? await db.execute<RowDataPacket[]>(
            `SELECT * FROM \`crm_otp_codes\`
             WHERE (phone_normalized = ? OR username = ?) AND used_at IS NULL
             ORDER BY created_at DESC LIMIT 1`,
            [phoneKey, identifier]
          )
        : await db.execute<RowDataPacket[]>(
            `SELECT * FROM \`crm_otp_codes\`
             WHERE username = ? AND used_at IS NULL
             ORDER BY created_at DESC LIMIT 1`,
            [identifier]
          );

      const otpRow = rows[0];
      if (!otpRow) {
        return res.status(401).json({ message: "کد یکبار مصرف معتبری یافت نشد. لطفاً مجدداً کد درخواست کنید." });
      }
      if (new Date(otpRow.expires_at).getTime() < Date.now()) {
        await db.execute("UPDATE `crm_otp_codes` SET used_at = NOW() WHERE id = ?", [otpRow.id]);
        return res.status(401).json({ message: "کد یکبار مصرف منقضی شده است. لطفاً کد جدید دریافت کنید." });
      }
      if (Number(otpRow.attempts || 0) >= Number(otpRow.max_attempts || 5)) {
        await db.execute("UPDATE `crm_otp_codes` SET used_at = NOW() WHERE id = ?", [otpRow.id]);
        return res.status(429).json({ message: "تعداد تلاش‌های ناموفق به حد مجاز رسید. لطفاً کد جدید دریافت کنید." });
      }

      const isMatch = verifyOtpHash(code, String(otpRow.code_salt), String(otpRow.code_hash));
      if (!isMatch) {
        await db.execute("UPDATE `crm_otp_codes` SET attempts = attempts + 1 WHERE id = ?", [otpRow.id]);
        return res.status(401).json({ message: "کد یکبار مصرف وارد شده صحیح نیست." });
      }

      // Single-use invalidation
      await db.execute("UPDATE `crm_otp_codes` SET used_at = NOW() WHERE id = ?", [otpRow.id]);

      const usersTable = await deps.resolveActualTableName(db, "users_auth");
      const [uRows] = await db.execute<RowDataPacket[]>(
        `SELECT id, username, full_name, isAdmin, permission_level FROM \`${usersTable}\` WHERE id = ? LIMIT 1`,
        [Number(otpRow.user_id)]
      );
      const user = uRows[0];
      if (!user) {
        return res.status(404).json({ message: "حساب کاربری مرتبط یافت نشد." });
      }

      try {
        await db.execute(`UPDATE \`${usersTable}\` SET last_login = NOW() WHERE id = ?`, [user.id]);
      } catch {
        // ignore if column missing
      }

      const permProfile = await deps.loadUserPermissionProfile(
        String(user.username),
        deps.isFullAccessUserRow(user),
        Number(user.permission_level ?? 1)
      );
      const token = deps.signToken({
        id: Number(user.id),
        username: String(user.username),
        fullName: String(user.full_name || user.username),
        isAdmin: permProfile.isFullAccess,
        permissionLevel: permProfile.userLevel,
      });

      res.json([
        {
          token,
          id: Number(user.id),
          username: String(user.username),
          full_name: String(user.full_name || ""),
          isAdmin: permProfile.isFullAccess ? 1 : 0,
          permission_level: Number(user.permission_level ?? (permProfile.isFullAccess ? 0 : 1)),
          roleId: permProfile.roleId,
          roleTitle: permProfile.roleTitle,
          userLevel: permProfile.userLevel,
          permissions: permProfile.permissions,
        },
      ]);
    })
  );

  // ---------------- Messaging Config (Admin Only, Secrets Masked) ----------------

  router.get(
    "/messaging/config",
    requireAuth,
    asyncHandler(async (_req, res) => {
      await ensureMessagingTables(getPool);
      const cfg = await loadMessagingConfig(getPool(), deps.resolveActualTableName);
      res.json(toPublicConfig(cfg));
    })
  );

  router.put(
    "/messaging/config",
    requireAdmin,
    asyncHandler(async (req, res) => {
      await ensureMessagingTables(getPool);
      const db = getPool();
      const session = (req as any).session as MessagingActor;
      const body = req.body || {};

      const current = await loadMessagingConfig(db, deps.resolveActualTableName);

      // Only update secret keys when non-empty new value is explicitly submitted
      const safirApiKey =
        body.clearSafirApiKey === true
          ? null
          : typeof body.safirApiKey === "string" && body.safirApiKey.trim()
            ? body.safirApiKey.trim()
            : current.safirApiKey || null;

      const botToken =
        body.clearBotToken === true
          ? null
          : typeof body.botToken === "string" && body.botToken.trim()
            ? sanitizeBotToken(body.botToken.trim())
            : current.botToken || null;

      if (botToken && !isValidBotTokenFormat(botToken)) {
        return res.status(400).json({ message: "فرمت توکن ربات بله نامعتبر است." });
      }

      const smsApiKey =
        body.clearSmsApiKey === true
          ? null
          : typeof body.smsApiKey === "string" && body.smsApiKey.trim()
            ? body.smsApiKey.trim()
            : current.smsApiKey || null;

      const smsApiUrl =
        typeof body.smsApiUrl === "string" ? body.smsApiUrl.trim() : current.smsApiUrl;
      if (smsApiUrl && !isSafeExternalHttpsUrl(smsApiUrl)) {
        return res.status(400).json({ message: "آدرس وب‌سرویس پیامک باید یک آدرس HTTP/HTTPS عمومی و معتبر باشد." });
      }

      const providerRaw = String(body.smsProvider || current.smsProvider || "custom_json").toLowerCase();
      const smsProvider: SmsProvider =
        providerRaw === "kavenegar" || providerRaw === "melipayamak" || providerRaw === "ippanel"
          ? providerRaw
          : "custom_json";

      const safirBotId =
        body.safirBotId !== undefined && body.safirBotId !== ""
          ? Number(toAsciiDigits(body.safirBotId)) || null
          : current.safirBotId;
      const secondaryBotId =
        body.secondaryBotId !== undefined && body.secondaryBotId !== ""
          ? Number(toAsciiDigits(body.secondaryBotId)) || null
          : body.secondaryBotId === ""
            ? null
            : current.secondaryBotId;

      const smsSender = typeof body.smsSender === "string" ? body.smsSender.trim() : current.smsSender;
      const smsOtpPatternCode =
        typeof body.smsOtpPatternCode === "string" ? body.smsOtpPatternCode.trim() : current.smsOtpPatternCode;
      const otpEnabled = body.otpEnabled !== undefined ? Boolean(body.otpEnabled) : current.otpEnabled;
      const otpBaleEnabled = body.otpBaleEnabled !== undefined ? Boolean(body.otpBaleEnabled) : current.otpBaleEnabled;
      const otpSmsEnabled = body.otpSmsEnabled !== undefined ? Boolean(body.otpSmsEnabled) : current.otpSmsEnabled;
      const otpDefaultChannel = body.otpDefaultChannel === "sms" ? "sms" : "bale";
      const otpTtlSeconds = Math.min(600, Math.max(60, Number(body.otpTtlSeconds || current.otpTtlSeconds || 120)));

      await db.execute(
        `INSERT INTO \`crm_messaging_config\`
          (id, safir_api_key, safir_bot_id, secondary_bot_id, bot_token, sms_provider, sms_api_url, sms_api_key, sms_sender, sms_otp_pattern_code, otp_enabled, otp_bale_enabled, otp_sms_enabled, otp_default_channel, otp_ttl_seconds, updated_by)
         VALUES (1, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON DUPLICATE KEY UPDATE
          safir_api_key = VALUES(safir_api_key),
          safir_bot_id = VALUES(safir_bot_id),
          secondary_bot_id = VALUES(secondary_bot_id),
          bot_token = VALUES(bot_token),
          sms_provider = VALUES(sms_provider),
          sms_api_url = VALUES(sms_api_url),
          sms_api_key = VALUES(sms_api_key),
          sms_sender = VALUES(sms_sender),
          sms_otp_pattern_code = VALUES(sms_otp_pattern_code),
          otp_enabled = VALUES(otp_enabled),
          otp_bale_enabled = VALUES(otp_bale_enabled),
          otp_sms_enabled = VALUES(otp_sms_enabled),
          otp_default_channel = VALUES(otp_default_channel),
          otp_ttl_seconds = VALUES(otp_ttl_seconds),
          updated_by = VALUES(updated_by)`,
        [
          safirApiKey,
          safirBotId,
          secondaryBotId,
          botToken,
          smsProvider,
          smsApiUrl || null,
          smsApiKey,
          smsSender || null,
          smsOtpPatternCode || null,
          otpEnabled ? 1 : 0,
          otpBaleEnabled ? 1 : 0,
          otpSmsEnabled ? 1 : 0,
          otpDefaultChannel,
          otpTtlSeconds,
          session.username,
        ]
      );

      const updated = await loadMessagingConfig(db, deps.resolveActualTableName);
      res.json({ success: true, config: toPublicConfig(updated) });
    })
  );

  // ---------------- Bale Bot API (getMe & direct sendMessage) ----------------

  router.post(
    "/bale/test-bot",
    requireAdmin,
    asyncHandler(async (req, res) => {
      await ensureMessagingTables(getPool);
      const cfg = await loadMessagingConfig(getPool(), deps.resolveActualTableName);
      const token = String(req.body?.botToken || "").trim() || cfg.botToken;
      if (!token) {
        return res.status(400).json({ message: "توکن ربات بله تنظیم نشده است." });
      }
      const result = await callBaleBotApi(token, "getMe");
      if (!result.ok) {
        return res.status(502).json({ ok: false, message: result.error });
      }
      res.json({ ok: true, bot: result.result });
    })
  );

  router.post(
    "/bale/bot/send",
    requireAuth,
    asyncHandler(async (req, res) => {
      await ensureMessagingTables(getPool);
      const session = (req as any).session as MessagingActor;
      const db = getPool();
      const cfg = await loadMessagingConfig(db, deps.resolveActualTableName);
      const chatId = String(req.body?.chat_id || req.body?.chatId || "").trim();
      const text = String(req.body?.text || req.body?.message || "").trim();
      if (!chatId || !text) {
        return res.status(400).json({ message: "شناسه چت (chat_id) و متن پیام الزامی است." });
      }
      if (!cfg.botToken) {
        return res.status(503).json({ message: "توکن ربات بله تنظیم نشده است." });
      }
      const result = await callBaleBotApi(cfg.botToken, "sendMessage", { chat_id: chatId, text });
      await recordDeliveryLog(db, {
        channel: "BALE_BOT",
        kind: "SINGLE",
        recipientName: String(req.body?.recipientName || `چت ${chatId}`),
        recipientPhone: chatId,
        messagePreview: text,
        providerMessageId: result.result?.message_id ? String(result.result.message_id) : null,
        status: result.ok ? "SENT" : "FAILED",
        errorMessage: result.error,
        sentBy: session.username,
        sentByName: session.fullName,
      });
      if (!result.ok) {
        return res.status(502).json({ ok: false, message: result.error });
      }
      res.json({ ok: true, result: result.result });
    })
  );

  // ---------------- Bale Safir v3 Send Single / Bulk / OTP ----------------

  router.post(
    "/bale/send",
    requireAuth,
    asyncHandler(async (req, res) => {
      await ensureMessagingTables(getPool);
      const session = (req as any).session as MessagingActor;
      const db = getPool();
      const cfg = await loadMessagingConfig(db, deps.resolveActualTableName);
      const body = req.body || {};

      const phone = String(body.phone_number || body.phone || body.number || "").trim();
      const botId = Number(body.bot_id || body.botId || cfg.safirBotId || 0) || cfg.safirBotId;
      const otpVal = body.message_data?.otp_message?.otp ?? body.otp;
      const textVal = body.message_data?.message?.text ?? body.message ?? body.text;
      const recipientName = String(body.recipientName || body.name || "").trim() || null;

      if (!phone || (!textVal && !otpVal)) {
        return res.status(400).json({ message: "شماره موبایل و متن پیام یا کد OTP الزامی است." });
      }

      const out = await sendViaBaleSafir(cfg, {
        phone,
        botId,
        ...(otpVal !== undefined ? { otp: String(otpVal) } : { text: String(textVal) }),
      });

      await recordDeliveryLog(db, {
        channel: "BALE",
        kind: otpVal !== undefined ? "OTP" : "SINGLE",
        recipientName,
        recipientPhone: out.phoneNormalized,
        messagePreview: otpVal !== undefined ? "ارسال رمز یکبار مصرف (OTP)" : String(textVal),
        botId,
        providerMessageId: out.messageId,
        status: out.ok ? "SENT" : "FAILED",
        errorMessage: out.error,
        sentBy: session.username,
        sentByName: session.fullName,
      });

      if (!out.ok) {
        return res.status(502).json({ ok: false, message: out.error });
      }
      res.json({ ok: true, message_id: out.messageId || null, phone_number: out.phoneNormalized });
    })
  );

  router.post(
    "/bale/send-bulk",
    requireAuth,
    asyncHandler(async (req, res) => {
      await ensureMessagingTables(getPool);
      const session = (req as any).session as MessagingActor;
      const db = getPool();
      const cfg = await loadMessagingConfig(db, deps.resolveActualTableName);
      const body = req.body || {};

      const rawRecipients: Array<{ phone: string; name?: string }> = Array.isArray(body.recipients)
        ? body.recipients
            .map((r: any) =>
              typeof r === "string"
                ? { phone: r }
                : { phone: String(r?.phone || r?.number || ""), name: String(r?.name || "") }
            )
            .filter((r: { phone: string }) => r.phone.trim())
        : [];

      const textTemplate = String(body.message || body.text || "").trim();
      const botId = Number(body.bot_id || body.botId || cfg.safirBotId || 0) || cfg.safirBotId;

      if (rawRecipients.length === 0 || !textTemplate) {
        return res.status(400).json({ message: "لیست شماره‌ها و متن پیام الزامی است." });
      }
      const batch = rawRecipients.slice(0, 500);
      let sent = 0;
      let failed = 0;
      const results: Array<{ phone: string; name: string; ok: boolean; error?: string }> = [];

      for (const r of batch) {
        const msg = renderTemplate(textTemplate, {
          id: r.phone,
          name: r.name || "مخاطب گرامی",
          phone: r.phone,
        });
        const out = await sendViaBaleSafir(cfg, { phone: r.phone, botId, text: msg });
        if (out.ok) sent++;
        else failed++;
        results.push({ phone: out.phoneNormalized, name: r.name || "", ok: out.ok, error: out.error });
        await recordDeliveryLog(db, {
          channel: "BALE",
          kind: "BULK",
          recipientName: r.name || null,
          recipientPhone: out.phoneNormalized,
          messagePreview: msg,
          botId,
          providerMessageId: out.messageId,
          status: out.ok ? "SENT" : "FAILED",
          errorMessage: out.error,
          sentBy: session.username,
          sentByName: session.fullName,
        });
        if (batch.length > 1) await sleep(60);
      }

      res.json({ success: true, total: batch.length, sent, failed, results });
    })
  );

  // ---------------- SMS Panel Send Single / Bulk / OTP ----------------

  router.post(
    "/sms/send",
    requireAuth,
    asyncHandler(async (req, res) => {
      await ensureMessagingTables(getPool);
      const session = (req as any).session as MessagingActor;
      const db = getPool();
      const cfg = await loadMessagingConfig(db, deps.resolveActualTableName);
      const phone = String(req.body?.number || req.body?.phone || "").trim();
      const message = String(req.body?.message || "").trim();
      const otp = req.body?.otp ? String(req.body.otp) : undefined;
      const recipientName = String(req.body?.recipientName || req.body?.name || "").trim() || null;

      if (!phone || (!message && !otp)) {
        return res.status(400).json({ message: "شماره موبایل و متن پیام یا کد OTP الزامی است." });
      }
      const out = await sendViaSmsPanel(cfg, {
        phone,
        message: message || `کد تأیید: ${otp}`,
        otp,
      });
      await recordDeliveryLog(db, {
        channel: "SMS",
        kind: otp ? "OTP" : "SINGLE",
        recipientName,
        recipientPhone: out.phoneNormalized,
        messagePreview: otp ? "ارسال رمز یکبار مصرف (OTP)" : message,
        providerMessageId: out.messageId,
        status: out.ok ? "SENT" : "FAILED",
        errorMessage: out.error,
        sentBy: session.username,
        sentByName: session.fullName,
      });
      if (!out.ok) {
        return res.status(502).json({ ok: false, message: out.error });
      }
      res.json({ ok: true, Sent: out.messageId || "OK", phone_number: out.phoneNormalized });
    })
  );

  router.post(
    "/sms/bulksend",
    requireAuth,
    asyncHandler(async (req, res) => {
      await ensureMessagingTables(getPool);
      const session = (req as any).session as MessagingActor;
      const db = getPool();
      const cfg = await loadMessagingConfig(db, deps.resolveActualTableName);
      const body = req.body || {};

      const rawRecipients: Array<{ phone: string; name?: string }> = Array.isArray(body.recipients)
        ? body.recipients
            .map((r: any) =>
              typeof r === "string"
                ? { phone: r }
                : { phone: String(r?.phone || r?.number || ""), name: String(r?.name || "") }
            )
            .filter((r: { phone: string }) => r.phone.trim())
        : Array.isArray(body.number)
          ? body.number.map((n: any) => ({ phone: String(n || "") })).filter((r: { phone: string }) => r.phone.trim())
          : [];

      const textTemplate = String(body.message || "").trim();
      if (rawRecipients.length === 0 || !textTemplate) {
        return res.status(400).json({ message: "لیست شماره‌ها و متن پیام الزامی است." });
      }
      const batch = rawRecipients.slice(0, 500);
      let sent = 0;
      let failed = 0;
      const results: Array<{ phone: string; name: string; ok: boolean; error?: string }> = [];

      if (cfg.smsProvider === "melipayamak" && batch.length > 0 && cfg.smsApiKey) {
        const apiKey = encodeURIComponent(cfg.smsApiKey);
        const endpoint = `https://console.melipayamak.com/api/send/advanced/${apiKey}`;
        const phoneList = batch.map((r) => normalizeLocalPhone(r.phone)).filter(Boolean) as string[];
        const sampleMsg = renderTemplate(textTemplate, { id: "bulk", name: batch[0]?.name || "مخاطب", phone: phoneList[0] || "" });
        try {
          const resp = await fetch(endpoint, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              from: cfg.smsSender || "",
              to: phoneList,
              text: sampleMsg,
              udh: "",
            }),
          });
          const data = safeJsonParse(await resp.text(), {});
          const recIds = Array.isArray(data?.recIds) ? data.recIds : [];
          const success = resp.ok && !data?.status;
          for (let i = 0; i < batch.length; i++) {
            const r = batch[i];
            const pNorm = phoneList[i] || r.phone;
            const ok = success;
            if (ok) sent++; else failed++;
            results.push({ phone: pNorm, name: r.name || "", ok, error: data?.status });
            await recordDeliveryLog(db, {
              channel: "SMS",
              kind: "BULK",
              recipientName: r.name || null,
              recipientPhone: pNorm,
              messagePreview: sampleMsg,
              providerMessageId: recIds[i] ? String(recIds[i]) : undefined,
              status: ok ? "SENT" : "FAILED",
              errorMessage: data?.status,
              sentBy: session.username,
              sentByName: session.fullName,
            });
          }
          return res.json({ success: true, total: batch.length, sent, failed, results });
        } catch {
          // fallback to individual loop
        }
      }

      for (const r of batch) {
        const msg = renderTemplate(textTemplate, {
          id: r.phone,
          name: r.name || "مخاطب گرامی",
          phone: r.phone,
        });
        const out = await sendViaSmsPanel(cfg, { phone: r.phone, message: msg });
        if (out.ok) sent++;
        else failed++;
        results.push({ phone: out.phoneNormalized, name: r.name || "", ok: out.ok, error: out.error });
        await recordDeliveryLog(db, {
          channel: "SMS",
          kind: "BULK",
          recipientName: r.name || null,
          recipientPhone: out.phoneNormalized,
          messagePreview: msg,
          providerMessageId: out.messageId,
          status: out.ok ? "SENT" : "FAILED",
          errorMessage: out.error,
          sentBy: session.username,
          sentByName: session.fullName,
        });
        if (batch.length > 1) await sleep(50);
      }

      res.json({ success: true, total: batch.length, sent, failed, results });
    })
  );

  router.post(
    "/sms/schedule",
    requireAuth,
    asyncHandler(async (req, res) => {
      await ensureMessagingTables(getPool);
      const session = (req as any).session as MessagingActor;
      const db = getPool();
      const cfg = await loadMessagingConfig(db, deps.resolveActualTableName);
      const body = req.body || {};

      const phone = normalizeLocalPhone(body.phone || body.to);
      const message = String(body.message || body.text || "").trim();
      const dateStr = String(body.date || "").trim();
      const period = body.period !== undefined ? Number(body.period) : undefined;

      if (!phone || !message || !dateStr) {
        return res.status(400).json({ message: "شماره گیرنده، متن پیام و تاریخ زمان‌بندی الزامی است." });
      }
      if (!cfg.smsApiKey) {
        return res.status(400).json({ message: "کلید API پنل پیامکی تنظیم نشده است." });
      }

      const apiKey = encodeURIComponent(cfg.smsApiKey);
      const endpoint = `https://console.melipayamak.com/api/send/schedule/${apiKey}`;
      const payload: Record<string, any> = {
        message,
        from: cfg.smsSender || "",
        to: phone,
        date: dateStr,
      };
      if (period !== undefined && Number.isFinite(period) && period > 0) {
        payload.period = period;
      }

      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 15_000);
      try {
        const resp = await fetch(endpoint, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload),
          signal: controller.signal,
        });
        const data = safeJsonParse(await resp.text(), {});
        clearTimeout(timer);

        if (!resp.ok || data?.status) {
          return res.status(502).json({
            ok: false,
            message: data?.status ? `خطای زمان‌بندی ملی‌پیامک: ${String(data.status)}` : `خطای زمان‌بندی (کد ${resp.status})`,
          });
        }

        const scheduleId = data?.id ? Number(data.id) : undefined;
        await recordDeliveryLog(db, {
          channel: "SMS",
          kind: "BULK",
          recipientName: body.name || null,
          recipientPhone: phone,
          messagePreview: `[زمان‌بندی شده: ${dateStr}] ${message}`,
          providerMessageId: scheduleId ? String(scheduleId) : undefined,
          status: "SENT",
          sentBy: session.username,
          sentByName: session.fullName,
        });

        res.json({ ok: true, scheduleId, message: "پیامک با موفقیت زمان‌بندی شد." });
      } catch (err: any) {
        clearTimeout(timer);
        res.status(500).json({ ok: false, message: `خطا در ارتباط با وب‌سرویس ملی‌پیامک: ${err?.message || "نامشخص"}` });
      }
    })
  );

  // ---------------- Directory Lookup (CRM Customers & Staff) ----------------

  router.get(
    "/messaging/recipients",
    requireAuth,
    asyncHandler(async (req, res) => {
      await ensureMessagingTables(getPool);
      const audience = req.query.audience === "staff" ? "staff" : "crm_customers";
      const search = String(req.query.q || "").trim().toLowerCase();
      const conditions: RuleCondition[] = search
        ? [
            {
              field: audience === "staff" ? "full_name" : "custom_text_search",
              operator: "contains",
              value: search,
            },
          ]
        : [];
      const rows = await evaluateRuleRecipients(deps, audience, conditions);
      res.json(rows.slice(0, 200));
    })
  );

  // ---------------- Rule-Based Smart Messaging CRUD + Preview + Run ----------------

  router.get(
    "/messaging/rules",
    requireAuth,
    asyncHandler(async (_req, res) => {
      await ensureMessagingTables(getPool);
      const db = getPool();
      const [rows] = await db.query<RowDataPacket[]>(
        "SELECT * FROM `crm_messaging_rules` ORDER BY updated_at DESC"
      );
      res.json(
        rows.map((r) => ({
          id: r.id,
          name: r.name,
          description: r.description || "",
          enabled: Boolean(r.enabled),
          audience: r.audience,
          channel: r.channel,
          baleBotId: r.bale_bot_id ? Number(r.bale_bot_id) : null,
          conditions: safeJsonParse(r.conditions_json, []),
          messageTemplate: r.message_template,
          triggerType: r.trigger_type,
          eventName: r.event_name || "",
          createdBy: r.created_by,
          createdByName: r.created_by_name,
          updatedBy: r.updated_by,
          updatedByName: r.updated_by_name,
          lastRunAt: r.last_run_at,
          lastRunCount: Number(r.last_run_count || 0),
          createdAt: r.created_at,
          updatedAt: r.updated_at,
        }))
      );
    })
  );

  router.post(
    "/messaging/rules",
    requireAuth,
    asyncHandler(async (req, res) => {
      await ensureMessagingTables(getPool);
      const db = getPool();
      const session = (req as any).session as MessagingActor;
      const body = req.body || {};
      const name = String(body.name || "").trim();
      const messageTemplate = String(body.messageTemplate || "").trim();
      if (!name || !messageTemplate) {
        return res.status(400).json({ message: "نام قانون و متن پیام الزامی است." });
      }
      const id = `rule-${Date.now()}-${crypto.randomBytes(3).toString("hex")}`;
      const audience = ["crm_customers", "staff", "custom"].includes(body.audience)
        ? body.audience
        : "crm_customers";
      const channel = ["bale", "sms", "both"].includes(body.channel) ? body.channel : "bale";
      const conditions = Array.isArray(body.conditions) ? body.conditions : [];
      const triggerType = ["manual", "event", "scheduled"].includes(body.triggerType)
        ? body.triggerType
        : "manual";

      await db.execute(
        `INSERT INTO \`crm_messaging_rules\`
          (id, name, description, enabled, audience, channel, bale_bot_id, conditions_json, message_template, trigger_type, event_name, created_by, created_by_name, updated_by, updated_by_name)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          id,
          name.slice(0, 255),
          String(body.description || "").trim() || null,
          body.enabled === false ? 0 : 1,
          audience,
          channel,
          body.baleBotId ? Number(body.baleBotId) : null,
          JSON.stringify(conditions),
          messageTemplate,
          triggerType,
          String(body.eventName || "").trim() || null,
          session.username,
          session.fullName,
          session.username,
          session.fullName,
        ]
      );
      res.status(201).json({ success: true, id });
    })
  );

  router.put(
    "/messaging/rules/:id",
    requireAuth,
    asyncHandler(async (req, res) => {
      await ensureMessagingTables(getPool);
      const db = getPool();
      const session = (req as any).session as MessagingActor;
      const id = String(req.params.id || "").trim();
      const body = req.body || {};

      const [existingRows] = await db.execute<RowDataPacket[]>(
        "SELECT * FROM `crm_messaging_rules` WHERE id = ? LIMIT 1",
        [id]
      );
      if (!existingRows[0]) {
        return res.status(404).json({ message: "قانون یافت نشد." });
      }
      const prev = existingRows[0];

      const name = body.name !== undefined ? String(body.name).trim() : String(prev.name);
      const description = body.description !== undefined ? String(body.description || "").trim() : prev.description;
      const enabled = body.enabled !== undefined ? (body.enabled ? 1 : 0) : prev.enabled;
      const audience = ["crm_customers", "staff", "custom"].includes(body.audience)
        ? body.audience
        : prev.audience;
      const channel = ["bale", "sms", "both"].includes(body.channel) ? body.channel : prev.channel;
      const baleBotId = body.baleBotId !== undefined ? (body.baleBotId ? Number(body.baleBotId) : null) : prev.bale_bot_id;
      const conditionsJson = Array.isArray(body.conditions) ? JSON.stringify(body.conditions) : prev.conditions_json;
      const messageTemplate = body.messageTemplate !== undefined ? String(body.messageTemplate).trim() : prev.message_template;
      const triggerType = ["manual", "event", "scheduled"].includes(body.triggerType)
        ? body.triggerType
        : prev.trigger_type;
      const eventName = body.eventName !== undefined ? String(body.eventName || "").trim() || null : prev.event_name;

      await db.execute(
        `UPDATE \`crm_messaging_rules\`
         SET name = ?, description = ?, enabled = ?, audience = ?, channel = ?, bale_bot_id = ?, conditions_json = ?, message_template = ?, trigger_type = ?, event_name = ?, updated_by = ?, updated_by_name = ?
         WHERE id = ?`,
        [name, description || null, enabled, audience, channel, baleBotId, conditionsJson, messageTemplate, triggerType, eventName, session.username, session.fullName, id]
      );
      res.json({ success: true, id });
    })
  );

  router.delete(
    "/messaging/rules/:id",
    requireAuth,
    asyncHandler(async (req, res) => {
      await ensureMessagingTables(getPool);
      const db = getPool();
      const id = String(req.params.id || "").trim();
      await db.execute("DELETE FROM `crm_messaging_rules` WHERE id = ?", [id]);
      res.json({ success: true, id });
    })
  );

  router.post(
    "/messaging/rules/:id/preview",
    requireAuth,
    asyncHandler(async (req, res) => {
      await ensureMessagingTables(getPool);
      const db = getPool();
      const id = String(req.params.id || "").trim();
      const [rows] = await db.execute<RowDataPacket[]>(
        "SELECT * FROM `crm_messaging_rules` WHERE id = ? LIMIT 1",
        [id]
      );
      const rule = rows[0];
      if (!rule) return res.status(404).json({ message: "قانون یافت نشد." });

      const conditions = safeJsonParse(rule.conditions_json, []) as RuleCondition[];
      const matched = await evaluateRuleRecipients(deps, String(rule.audience), conditions);
      res.json({
        count: matched.length,
        sample: matched.slice(0, 20).map((m) => ({
          ...m,
          renderedPreview: renderTemplate(String(rule.message_template), m),
        })),
      });
    })
  );

  router.post(
    "/messaging/rules/preview-draft",
    requireAuth,
    asyncHandler(async (req, res) => {
      await ensureMessagingTables(getPool);
      const audience = String(req.body?.audience || "crm_customers");
      const conditions = Array.isArray(req.body?.conditions) ? (req.body.conditions as RuleCondition[]) : [];
      const template = String(req.body?.messageTemplate || "");
      const matched = await evaluateRuleRecipients(deps, audience, conditions);
      res.json({
        count: matched.length,
        sample: matched.slice(0, 15).map((m) => ({
          ...m,
          renderedPreview: template ? renderTemplate(template, m) : "",
        })),
      });
    })
  );

  router.post(
    "/messaging/rules/:id/run",
    requireAuth,
    asyncHandler(async (req, res) => {
      await ensureMessagingTables(getPool);
      const db = getPool();
      const session = (req as any).session as MessagingActor;
      const cfg = await loadMessagingConfig(db, deps.resolveActualTableName);
      const id = String(req.params.id || "").trim();

      const [rows] = await db.execute<RowDataPacket[]>(
        "SELECT * FROM `crm_messaging_rules` WHERE id = ? LIMIT 1",
        [id]
      );
      const rule = rows[0];
      if (!rule) return res.status(404).json({ message: "قانون یافت نشد." });
      if (!rule.enabled) {
        return res.status(400).json({ message: "این قانون غیرفعال است. ابتدا آن را فعال کنید." });
      }

      const conditions = safeJsonParse(rule.conditions_json, []) as RuleCondition[];
      const matched = await evaluateRuleRecipients(deps, String(rule.audience), conditions);
      const batch = matched.slice(0, 500);
      const sendBale = rule.channel === "bale" || rule.channel === "both";
      const sendSms = rule.channel === "sms" || rule.channel === "both";
      const botId = rule.bale_bot_id ? Number(rule.bale_bot_id) : cfg.safirBotId;

      let sent = 0;
      let failed = 0;

      for (const recipient of batch) {
        const msg = renderTemplate(String(rule.message_template), recipient);
        if (sendBale) {
          const out = await sendViaBaleSafir(cfg, { phone: recipient.phone, botId, text: msg });
          if (out.ok) sent++;
          else failed++;
          await recordDeliveryLog(db, {
            channel: "BALE",
            kind: "RULE",
            ruleId: id,
            recipientName: recipient.name,
            recipientPhone: out.phoneNormalized,
            messagePreview: msg,
            botId,
            providerMessageId: out.messageId,
            status: out.ok ? "SENT" : "FAILED",
            errorMessage: out.error,
            sentBy: session.username,
            sentByName: session.fullName,
          });
        }
        if (sendSms) {
          const out = await sendViaSmsPanel(cfg, { phone: recipient.phone, message: msg });
          if (out.ok) sent++;
          else failed++;
          await recordDeliveryLog(db, {
            channel: "SMS",
            kind: "RULE",
            ruleId: id,
            recipientName: recipient.name,
            recipientPhone: out.phoneNormalized,
            messagePreview: msg,
            providerMessageId: out.messageId,
            status: out.ok ? "SENT" : "FAILED",
            errorMessage: out.error,
            sentBy: session.username,
            sentByName: session.fullName,
          });
        }
        if (batch.length > 1) await sleep(50);
      }

      await db.execute(
        "UPDATE `crm_messaging_rules` SET last_run_at = NOW(), last_run_count = ? WHERE id = ?",
        [batch.length, id]
      );

      res.json({
        success: true,
        matchedCount: matched.length,
        processed: batch.length,
        sent,
        failed,
      });
    })
  );

  // ---------------- Logs & Templates ----------------

  router.get(
    "/messaging/logs",
    requireAuth,
    asyncHandler(async (req, res) => {
      await ensureMessagingTables(getPool);
      const db = getPool();
      const channel = String(req.query.channel || "").trim().toUpperCase();
      const kind = String(req.query.kind || "").trim().toUpperCase();
      const status = String(req.query.status || "").trim().toUpperCase();
      const limit = Math.min(500, Math.max(10, Number(req.query.limit || 200)));

      const where: string[] = [];
      const params: any[] = [];
      if (channel && channel !== "ALL") {
        where.push("channel = ?");
        params.push(channel);
      }
      if (kind && kind !== "ALL") {
        where.push("kind = ?");
        params.push(kind);
      }
      if (status && status !== "ALL") {
        where.push("status = ?");
        params.push(status);
      }
      const whereSql = where.length > 0 ? `WHERE ${where.join(" AND ")}` : "";
      const [rows] = await db.execute<RowDataPacket[]>(
        `SELECT * FROM \`crm_messaging_logs\` ${whereSql} ORDER BY created_at DESC LIMIT ${limit}`,
        params
      );
      res.json(
        rows.map((r) => ({
          id: r.id,
          type: r.channel,
          kind: r.kind,
          ruleId: r.rule_id,
          recipientName: r.recipient_name || "مخاطب",
          recipientNumber: r.recipient_phone,
          message: r.message_preview || "",
          botId: r.bot_id ? Number(r.bot_id) : null,
          providerMessageId: r.provider_message_id || null,
          status: r.status,
          errorMessage: r.error_message || null,
          sender: r.sent_by_name || r.sent_by || "سیستم",
          sentAt: r.created_at,
        }))
      );
    })
  );

  router.get(
    "/messaging/templates",
    requireAuth,
    asyncHandler(async (_req, res) => {
      await ensureMessagingTables(getPool);
      const db = getPool();
      const [rows] = await db.query<RowDataPacket[]>(
        "SELECT * FROM `crm_messaging_templates` ORDER BY updated_at DESC"
      );
      res.json(
        rows.map((r) => ({
          id: r.id,
          title: r.title,
          category: r.category || "عمومی",
          channel: r.channel || "ALL",
          content: r.content,
          createdBy: r.created_by_name || r.created_by || "",
          createdAt: r.created_at,
        }))
      );
    })
  );

  router.post(
    "/messaging/templates",
    requireAuth,
    asyncHandler(async (req, res) => {
      await ensureMessagingTables(getPool);
      const db = getPool();
      const session = (req as any).session as MessagingActor;
      const title = String(req.body?.title || "").trim();
      const content = String(req.body?.content || "").trim();
      if (!title || !content) {
        return res.status(400).json({ message: "عنوان و متن پیام آماده الزامی است." });
      }
      const id = `tpl-${Date.now()}-${crypto.randomBytes(3).toString("hex")}`;
      await db.execute(
        `INSERT INTO \`crm_messaging_templates\` (id, title, category, channel, content, created_by, created_by_name)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
        [
          id,
          title.slice(0, 255),
          String(req.body?.category || "عمومی").slice(0, 128),
          String(req.body?.channel || "ALL").slice(0, 24),
          content,
          session.username,
          session.fullName,
        ]
      );
      res.status(201).json({
        id,
        title,
        category: String(req.body?.category || "عمومی"),
        channel: String(req.body?.channel || "ALL"),
        content,
        createdBy: session.fullName,
        createdAt: new Date().toISOString(),
      });
    })
  );

  router.delete(
    "/messaging/templates/:id",
    requireAuth,
    asyncHandler(async (req, res) => {
      await ensureMessagingTables(getPool);
      const db = getPool();
      const id = String(req.params.id || "").trim();
      await db.execute("DELETE FROM `crm_messaging_templates` WHERE id = ?", [id]);
      res.json({ success: true, id });
    })
  );
};
