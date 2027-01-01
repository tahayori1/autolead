import fs from "node:fs";
import path from "node:path";
import type express from "express";
import type { Pool, RowDataPacket } from "mysql2/promise";
import { GoogleGenAI } from "@google/genai";
import { extractSession, getPool, type SessionPayload } from "./mysqlApi";
import {
  NavatelAuthError,
  buildNavatelCookie,
  formatTehranDateTime,
  getNavatelAccountCredentials,
  listNavatelAccountsLight,
  normalizeIranPhoneForContact,
  parseFlexibleDateInput,
  withNavatelAuthRetry,
} from "./navatelService";

const NAVATEL_BASE_URL = "https://cp.navatel.ir";
const NAVATEL_GET_CDR_URL = `${NAVATEL_BASE_URL}/api/report/cdr/getCdr`;
const NAVAPHONE_DOWNLOAD_BASE = "https://navaphone.com/ipbx/api/v1/download";

const DEFAULT_CUSTOM_STT_BASE_URL = "https://ai.liara.ir/api/683580a8fe913a5ae3e52a34/v1";
const DEFAULT_CUSTOM_STT_MODEL = "microsoft/mai-transcribe-2.5";

const TINYASR_CACHE_DIR = path.resolve(process.cwd(), "data", "tinyasr_models");
const TINYASR_MODEL_ALLOWLIST: Record<string, { url: string; contentType: string }> = {
  "fa.tzf.gz": {
    url: "https://huggingface.co/TelegramMessenger/TinyASR/resolve/main/models/fa.tzf.gz",
    contentType: "application/gzip",
  },
  "silero_vad.onnx.gz": {
    url: "https://huggingface.co/TelegramMessenger/TinyASR/resolve/main/models/silero_vad.onnx.gz",
    contentType: "application/gzip",
  },
  "tinypar.tpar.gz": {
    url: "https://huggingface.co/TelegramMessenger/TinyASR/resolve/main/models/tinypar.tpar.gz",
    contentType: "application/gzip",
  },
  "tinyasr-relaxed.wasm": {
    url: "https://dkaraush.github.io/tinyasr/web/tinyasr-relaxed.wasm",
    contentType: "application/wasm",
  },
  "tinyasr.wasm": {
    url: "https://dkaraush.github.io/tinyasr/web/tinyasr.wasm",
    contentType: "application/wasm",
  },
};

const AUDIO_TIMEOUT_MS = 45_000;
const STT_TIMEOUT_MS = 120_000;
const MAX_AUDIO_BYTES = 25 * 1024 * 1024; // 25 MB safety cap

// Dedicated module-scope Gemini clients (per @google/genai skill: v1beta for audio transcription)
let cachedAudioAi: GoogleGenAI | null = null;
let cachedAudioAiKey = "";
let cachedTextAi: GoogleGenAI | null = null;
let cachedTextAiKey = "";

const getGeminiApiKey = (): string => String(process.env.GEMINI_API_KEY || "").trim();

const getAudioAiClient = (): GoogleGenAI => {
  const apiKey = getGeminiApiKey();
  if (!apiKey) {
    throw new Error("کلید GEMINI_API_KEY در تنظیمات سرور (Settings > Secrets) تعریف نشده است.");
  }
  if (!cachedAudioAi || cachedAudioAiKey !== apiKey) {
    cachedAudioAi = new GoogleGenAI({
      apiKey,
      apiVersion: "v1beta",
      httpOptions: {
        headers: {
          "User-Agent": "aistudio-build",
        },
      },
    });
    cachedAudioAiKey = apiKey;
  }
  return cachedAudioAi;
};

const getTextAiClient = (): GoogleGenAI => {
  const apiKey = getGeminiApiKey();
  if (!apiKey) {
    throw new Error("کلید GEMINI_API_KEY در تنظیمات سرور (Settings > Secrets) تعریف نشده است.");
  }
  if (!cachedTextAi || cachedTextAiKey !== apiKey) {
    cachedTextAi = new GoogleGenAI({
      apiKey,
      httpOptions: {
        headers: {
          "User-Agent": "aistudio-build",
        },
      },
    });
    cachedTextAiKey = apiKey;
  }
  return cachedTextAi;
};

// ---------- Custom OpenAI-Compatible STT Config Validation (SSRF-safe) ----------

const isPrivateOrLocalHostname = (hostname: string): boolean => {
  const h = hostname.trim().toLowerCase().replace(/^\[|\]$/g, "");
  if (!h) return true;
  if (h === "localhost" || h === "127.0.0.1" || h === "::1" || h === "0.0.0.0") return true;
  if (h.endsWith(".local") || h.endsWith(".internal")) return true;
  if (/^10\./.test(h)) return true;
  if (/^192\.168\./.test(h)) return true;
  if (/^169\.254\./.test(h)) return true;
  if (/^172\.(1[6-9]|2\d|3[0-1])\./.test(h)) return true;
  if (/^fc00:|^fd[0-9a-f]{2}:|^fe80:/i.test(h)) return true;
  return false;
};

const getCustomSttConfig = () => {
  const apiKey = String(process.env.CUSTOM_STT_API_KEY || process.env.LIARA_API_KEY || "").trim();
  const rawBaseUrl = String(process.env.CUSTOM_STT_BASE_URL || DEFAULT_CUSTOM_STT_BASE_URL)
    .trim()
    .replace(/\/+$/, "");
  const model = String(process.env.CUSTOM_STT_MODEL || DEFAULT_CUSTOM_STT_MODEL).trim();

  let customUrlValid = false;
  try {
    const parsed = new URL(rawBaseUrl);
    if (
      parsed.protocol === "https:" &&
      !parsed.username &&
      !parsed.password &&
      !isPrivateOrLocalHostname(parsed.hostname)
    ) {
      customUrlValid = true;
    }
  } catch {
    customUrlValid = false;
  }

  return {
    apiKey,
    baseUrl: rawBaseUrl,
    model,
    customConfigured: Boolean(apiKey),
    customUrlValid,
  };
};

// ---------- ID & Formatting Helpers ----------

const sanitizeRecordingId = (raw: unknown): string | null => {
  const cleaned = String(raw ?? "")
    .trim()
    .replace(/\.(wav|mp3)$/i, "");
  if (!cleaned) return null;
  if (!/^[A-Za-z0-9_-]{8,128}$/.test(cleaned)) return null;
  return cleaned;
};

const formatSqlNow = (): string => {
  const d = new Date();
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`;
};

const safeParseJson = <T = any>(raw: unknown): T | null => {
  if (!raw || typeof raw !== "string") return null;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
};

const requireAuthenticatedSession = (
  req: express.Request,
  res: express.Response
): SessionPayload | null => {
  const session = extractSession(req);
  if (!session) {
    res.status(401).json({ error: "برای دسترسی به ضبط و تحلیل تماس‌ها باید وارد حساب کاربری شوید." });
    return null;
  }
  return session;
};

// ---------- Schema Initialization ----------

let transcriptsSchemaReady = false;

export const ensureNavatelRecordingsSchema = async (db?: Pool): Promise<void> => {
  if (transcriptsSchemaReady) return;
  const pool = db || getPool();

  await pool.query(`
    CREATE TABLE IF NOT EXISTS \`navatel_call_transcripts\` (
      \`recording_id\` VARCHAR(128) NOT NULL PRIMARY KEY,
      \`account_id\` INT NULL,
      \`caller\` VARCHAR(64) NULL,
      \`caller_normalized\` VARCHAR(64) NULL,
      \`destination\` VARCHAR(64) NULL,
      \`did_number\` VARCHAR(64) NULL,
      \`queue_name\` VARCHAR(191) NULL,
      \`call_type\` VARCHAR(64) NULL,
      \`setup_time\` VARCHAR(64) NULL,
      \`duration_sec\` INT NULL DEFAULT 0,
      \`transcript\` LONGTEXT NULL,
      \`transcript_provider\` VARCHAR(32) NULL,
      \`transcript_model\` VARCHAR(128) NULL,
      \`language_hint\` VARCHAR(16) NULL,
      \`transcribed_at\` DATETIME NULL,
      \`analysis_json\` LONGTEXT NULL,
      \`analysis_model\` VARCHAR(128) NULL,
      \`summary\` TEXT NULL,
      \`agent_name\` VARCHAR(128) NULL,
      \`customer_name\` VARCHAR(128) NULL,
      \`tone_rating\` VARCHAR(32) NULL,
      \`needs_follow_up\` TINYINT(1) NULL,
      \`has_purchase_intent\` TINYINT(1) NULL,
      \`purchase_intent_level\` VARCHAR(32) NULL,
      \`has_after_sales_mention\` TINYINT(1) NULL,
      \`is_awaiting_delivery\` TINYINT(1) NULL,
      \`tags_json\` TEXT NULL,
      \`analyzed_at\` DATETIME NULL,
      \`created_at\` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      \`updated_at\` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
      INDEX \`idx_nct_caller_norm\` (\`caller_normalized\`),
      INDEX \`idx_nct_setup_time\` (\`setup_time\`),
      INDEX \`idx_nct_needs_followup\` (\`needs_follow_up\`),
      INDEX \`idx_nct_purchase_intent\` (\`has_purchase_intent\`)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  `);

  transcriptsSchemaReady = true;
};

// ---------- Navatel Recordings Fetchers ----------

export interface NavatelRecordingMeta {
  recordingId: string;
  recPath: string;
  accountId: number;
  xCid: string;
  caller: string;
  callerNormalized: string;
  destination: string;
  didNumber: string;
  queueName: string;
  callType: string;
  setupTime: string;
  durationSec: number;
  waitingTime: number;
  transcript: string | null;
  transcriptProvider: string | null;
  transcriptModel: string | null;
  languageHint: string | null;
  transcribedAt: string | null;
  analysis: CallAnalysisResult | null;
  analysisModel: string | null;
  analyzedAt: string | null;
}

export interface CallAnalysisResult {
  recordingId?: string;
  summary: string;
  agentName: string;
  customerName: string;
  locationsMentioned: string[];
  hasAfterSalesMention: boolean;
  afterSalesDetails: string;
  isAwaitingDelivery: boolean;
  deliveryStatusDetails: string;
  customerRequest: string;
  vehiclesDiscussed: string[];
  responseTone: string;
  toneRating: "positive" | "neutral" | "mixed" | "negative";
  needsFollowUp: boolean;
  followUpReason: string;
  hasPurchaseIntent: boolean;
  purchaseIntentLevel: "high" | "medium" | "low" | "none";
  purchaseIntentNote: string;
  followUpSms: string;
  surveyTopic: string;
  tags: string[];
  model?: string;
  outputLanguage?: "fa" | "en";
}

const formatSavedRow = (row: RowDataPacket) => ({
  recordingId: String(row.recording_id),
  transcript: row.transcript ? String(row.transcript) : null,
  transcriptProvider: row.transcript_provider ? String(row.transcript_provider) : null,
  transcriptModel: row.transcript_model ? String(row.transcript_model) : null,
  languageHint: row.language_hint ? String(row.language_hint) : null,
  transcribedAt: row.transcribed_at ? String(row.transcribed_at) : null,
  analysis: safeParseJson<CallAnalysisResult>(row.analysis_json),
  analysisModel: row.analysis_model ? String(row.analysis_model) : null,
  analyzedAt: row.analyzed_at ? String(row.analyzed_at) : null,
});

const fetchNavatelCdrListWithRecordings = async (
  accountId: number | null,
  opts: { fromDate: string; toDate: string; offset?: number; limit?: number; caller?: string; destination?: string }
): Promise<{ totalCnt: number; cdrs: any[]; account: { id: number; label: string; username: string; didNumber: string } }> => {
  const creds = await getNavatelAccountCredentials(accountId);
  const result = await withNavatelAuthRetry(creds.username, creds.password, async (token) => {
    const body: Record<string, any> = {
      offset: opts.offset ?? 0,
      limit: opts.limit ?? 50,
      from_date: opts.fromDate,
      to_date: opts.toDate,
    };
    if (opts.caller) body.caller = opts.caller;
    if (opts.destination) body.destination = opts.destination;

    const res = await fetch(NAVATEL_GET_CDR_URL, {
      method: "POST",
      headers: {
        accept: "application/json",
        "content-type": "application/json",
        origin: NAVATEL_BASE_URL,
        referer: `${NAVATEL_BASE_URL}/`,
        cookie: buildNavatelCookie(token, creds.username),
      },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(AUDIO_TIMEOUT_MS),
    });

    if (res.status === 401 || res.status === 403) {
      throw new NavatelAuthError(`نشست نواتل منقضی شده است (کد ${res.status})`, res.status);
    }
    if (!res.ok) {
      throw new Error(`خطا در دریافت لیست ضبط‌های تماس از نواتل (کد ${res.status})`);
    }
    return res.json();
  });

  const rawCdrs = Array.isArray(result?.cdrs) ? result.cdrs : [];
  const totalCnt = Number.isFinite(Number(result?.totalCnt)) ? Number(result.totalCnt) : rawCdrs.length;
  return {
    totalCnt,
    cdrs: rawCdrs,
    account: {
      id: creds.id,
      label: creds.label,
      username: creds.username,
      didNumber: creds.didNumber,
    },
  };
};

const downloadNavatelRecordingMp3 = async (
  recordingId: string,
  accountId?: number | null
): Promise<Buffer> => {
  const safeId = sanitizeRecordingId(recordingId);
  if (!safeId) {
    throw new Error("شناسه فایل صوتی نامعتبر است.");
  }
  const creds = await getNavatelAccountCredentials(accountId);
  const url = `${NAVAPHONE_DOWNLOAD_BASE}/${encodeURIComponent(safeId)}.mp3`;

  const buf = await withNavatelAuthRetry(creds.username, creds.password, async (token) => {
    const res = await fetch(url, {
      method: "GET",
      headers: {
        Authorization: `Bearer ${token}`,
        origin: NAVATEL_BASE_URL,
        referer: `${NAVATEL_BASE_URL}/`,
        accept: "audio/mpeg, audio/*;q=0.9, */*;q=0.5",
      },
      signal: AbortSignal.timeout(AUDIO_TIMEOUT_MS),
    });

    if (res.status === 401 || res.status === 403) {
      throw new NavatelAuthError(`مجوز دریافت فایل صوتی رد شد (کد ${res.status})`, res.status);
    }
    if (res.status === 404) {
      throw new Error("فایل صوتی این تماس در سرور نواتل یافت نشد.");
    }
    if (!res.ok) {
      throw new Error(`خطا در دانلود فایل صوتی از نواتل (کد ${res.status})`);
    }

    const contentLength = Number(res.headers.get("content-length") || 0);
    if (contentLength > MAX_AUDIO_BYTES) {
      throw new Error("حجم فایل صوتی بیش از حد مجاز (۲۵ مگابایت) است.");
    }
    const arr = await res.arrayBuffer();
    if (arr.byteLength === 0) {
      throw new Error("فایل صوتی دریافت‌شده خالی است.");
    }
    if (arr.byteLength > MAX_AUDIO_BYTES) {
      throw new Error("حجم فایل صوتی بیش از حد مجاز (۲۵ مگابایت) است.");
    }
    return Buffer.from(arr);
  });

  return buf;
};

// ---------- DB Persistence Helpers ----------

const upsertTranscriptRecord = async (
  db: Pool,
  data: {
    recordingId: string;
    accountId?: number | null;
    caller?: string | null;
    destination?: string | null;
    didNumber?: string | null;
    queueName?: string | null;
    callType?: string | null;
    setupTime?: string | null;
    durationSec?: number | null;
    transcript: string;
    provider: string;
    model: string;
    languageHint?: string | null;
  }
) => {
  await ensureNavatelRecordingsSchema(db);
  const now = formatSqlNow();
  const callerNormalized = data.caller ? normalizeIranPhoneForContact(data.caller) : null;

  await db.execute(
    `INSERT INTO \`navatel_call_transcripts\` (
      \`recording_id\`, \`account_id\`, \`caller\`, \`caller_normalized\`,
      \`destination\`, \`did_number\`, \`queue_name\`, \`call_type\`,
      \`setup_time\`, \`duration_sec\`,
      \`transcript\`, \`transcript_provider\`, \`transcript_model\`, \`language_hint\`, \`transcribed_at\`
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON DUPLICATE KEY UPDATE
      \`account_id\` = COALESCE(VALUES(\`account_id\`), \`account_id\`),
      \`caller\` = COALESCE(NULLIF(VALUES(\`caller\`), ''), \`caller\`),
      \`caller_normalized\` = COALESCE(NULLIF(VALUES(\`caller_normalized\`), ''), \`caller_normalized\`),
      \`destination\` = COALESCE(NULLIF(VALUES(\`destination\`), ''), \`destination\`),
      \`did_number\` = COALESCE(NULLIF(VALUES(\`did_number\`), ''), \`did_number\`),
      \`queue_name\` = COALESCE(NULLIF(VALUES(\`queue_name\`), ''), \`queue_name\`),
      \`call_type\` = COALESCE(NULLIF(VALUES(\`call_type\`), ''), \`call_type\`),
      \`setup_time\` = COALESCE(NULLIF(VALUES(\`setup_time\`), ''), \`setup_time\`),
      \`duration_sec\` = COALESCE(VALUES(\`duration_sec\`), \`duration_sec\`),
      \`transcript\` = VALUES(\`transcript\`),
      \`transcript_provider\` = VALUES(\`transcript_provider\`),
      \`transcript_model\` = VALUES(\`transcript_model\`),
      \`language_hint\` = VALUES(\`language_hint\`),
      \`transcribed_at\` = VALUES(\`transcribed_at\`)`,
    [
      data.recordingId,
      data.accountId ?? null,
      data.caller ?? null,
      callerNormalized,
      data.destination ?? null,
      data.didNumber ?? null,
      data.queueName ?? null,
      data.callType ?? null,
      data.setupTime ?? null,
      data.durationSec ?? null,
      data.transcript,
      data.provider,
      data.model,
      data.languageHint ?? "fa",
      now,
    ]
  );

  return now;
};

const upsertAnalysisRecord = async (
  db: Pool,
  recordingId: string,
  analysis: CallAnalysisResult,
  model: string,
  meta?: {
    accountId?: number | null;
    caller?: string | null;
    destination?: string | null;
    didNumber?: string | null;
    queueName?: string | null;
    callType?: string | null;
    setupTime?: string | null;
    durationSec?: number | null;
    transcript?: string | null;
  }
) => {
  await ensureNavatelRecordingsSchema(db);
  const now = formatSqlNow();
  const callerNormalized = meta?.caller ? normalizeIranPhoneForContact(meta.caller) : null;

  await db.execute(
    `INSERT INTO \`navatel_call_transcripts\` (
      \`recording_id\`, \`account_id\`, \`caller\`, \`caller_normalized\`,
      \`destination\`, \`did_number\`, \`queue_name\`, \`call_type\`,
      \`setup_time\`, \`duration_sec\`, \`transcript\`,
      \`analysis_json\`, \`analysis_model\`, \`summary\`, \`agent_name\`, \`customer_name\`,
      \`tone_rating\`, \`needs_follow_up\`, \`has_purchase_intent\`, \`purchase_intent_level\`,
      \`has_after_sales_mention\`, \`is_awaiting_delivery\`, \`tags_json\`, \`analyzed_at\`
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON DUPLICATE KEY UPDATE
      \`analysis_json\` = VALUES(\`analysis_json\`),
      \`analysis_model\` = VALUES(\`analysis_model\`),
      \`summary\` = VALUES(\`summary\`),
      \`agent_name\` = VALUES(\`agent_name\`),
      \`customer_name\` = VALUES(\`customer_name\`),
      \`tone_rating\` = VALUES(\`tone_rating\`),
      \`needs_follow_up\` = VALUES(\`needs_follow_up\`),
      \`has_purchase_intent\` = VALUES(\`has_purchase_intent\`),
      \`purchase_intent_level\` = VALUES(\`purchase_intent_level\`),
      \`has_after_sales_mention\` = VALUES(\`has_after_sales_mention\`),
      \`is_awaiting_delivery\` = VALUES(\`is_awaiting_delivery\`),
      \`tags_json\` = VALUES(\`tags_json\`),
      \`analyzed_at\` = VALUES(\`analyzed_at\`),
      \`transcript\` = COALESCE(\`transcript\`, VALUES(\`transcript\`))`,
    [
      recordingId,
      meta?.accountId ?? null,
      meta?.caller ?? null,
      callerNormalized,
      meta?.destination ?? null,
      meta?.didNumber ?? null,
      meta?.queueName ?? null,
      meta?.callType ?? null,
      meta?.setupTime ?? null,
      meta?.durationSec ?? null,
      meta?.transcript ?? null,
      JSON.stringify(analysis),
      model,
      analysis.summary || "",
      analysis.agentName || "",
      analysis.customerName || "",
      analysis.toneRating || "neutral",
      analysis.needsFollowUp ? 1 : 0,
      analysis.hasPurchaseIntent ? 1 : 0,
      analysis.purchaseIntentLevel || "none",
      analysis.hasAfterSalesMention ? 1 : 0,
      analysis.isAwaitingDelivery ? 1 : 0,
      JSON.stringify(Array.isArray(analysis.tags) ? analysis.tags : []),
      now,
    ]
  );
  return now;
};

// ---------- Server-Side STT & Call Analysis ----------

const transcribeWithGemini = async (
  audioBuffer: Buffer,
  languageHint: "auto" | "fa" | "en"
): Promise<{ transcript: string; model: string }> => {
  const model = "gemini-3.5-transcribe";
  const ai = getAudioAiClient();
  const prompt =
    languageHint === "fa"
      ? "این فایل صوتی یک تماس تلفنی فارسی (ممکن است شامل اصطلاحات انگلیسی خودرویی باشد) است. متن کامل مکالمه را دقیق، با علائم نگارشی مناسب و با حفظ نیم‌فاصله‌ها پیاده‌سازی کن."
      : languageHint === "en"
        ? "Transcribe this phone call accurately in English with proper punctuation."
        : "Transcribe this phone call accurately in its original spoken language (likely Persian/Farsi with possible English car brand names) with proper punctuation.";

  const interaction = await ai.interactions.create({
    model,
    input: [
      {
        type: "audio",
        data: audioBuffer.toString("base64"),
        mime_type: "audio/mp3",
      },
      {
        type: "text",
        text: prompt,
      },
    ],
    store: false,
  });

  const transcript = String(interaction.output_text || "").trim();
  if (!transcript) {
    throw new Error("مدل Gemini متن خالی برگرداند.");
  }
  return { transcript, model };
};

const transcribeWithCustomOpenAiStt = async (
  audioBuffer: Buffer,
  recordingId: string,
  languageHint: "auto" | "fa" | "en"
): Promise<{ transcript: string; model: string }> => {
  const cfg = getCustomSttConfig();
  if (!cfg.customConfigured) {
    throw new Error("کلید API سفارشی (LIARA_API_KEY یا CUSTOM_STT_API_KEY) در سرور تنظیم نشده است.");
  }
  if (!cfg.customUrlValid) {
    throw new Error("آدرس CUSTOM_STT_BASE_URL معتبر نیست (باید HTTPS عمومی باشد).");
  }

  const form = new FormData();
  const blob = new Blob([new Uint8Array(audioBuffer)], { type: "audio/mpeg" });
  form.append("file", blob, `${recordingId}.mp3`);
  form.append("model", cfg.model);
  if (languageHint === "fa" || languageHint === "en") {
    form.append("language", languageHint);
  }

  const res = await fetch(`${cfg.baseUrl}/audio/transcriptions`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${cfg.apiKey}`,
    },
    body: form,
    signal: AbortSignal.timeout(STT_TIMEOUT_MS),
  });

  if (!res.ok) {
    const errText = await res.text().catch(() => "");
    throw new Error(`خطا از سرویس تبدیل صدا به متن سفارشی (کد ${res.status}): ${errText.slice(0, 200)}`);
  }

  const data = await res.json().catch(() => null);
  const transcript = String(data?.text || data?.transcript || "").trim();
  if (!transcript) {
    throw new Error("سرویس STT سفارشی متن خالی برگرداند.");
  }
  return { transcript, model: cfg.model };
};

const CALL_ANALYSIS_SCHEMA = {
  type: "object",
  properties: {
    summary: { type: "string", description: "خلاصه کوتاه و دقیق نتیجه مکالمه" },
    agentName: { type: "string", description: "نام کارشناس پاسخگو در صورت ذکر شدن، در غیر این صورت رشته خالی" },
    customerName: { type: "string", description: "نام مشتری در صورت ذکر شدن، در غیر این صورت رشته خالی" },
    locationsMentioned: {
      type: "array",
      items: { type: "string" },
      description: "شهرها، استان‌ها یا مکان‌های اشاره‌شده در مکالمه",
    },
    hasAfterSalesMention: { type: "boolean", description: "آیا به خدمات پس از فروش، تعمیر یا قطعات اشاره شد؟" },
    afterSalesDetails: { type: "string", description: "جزئیات خدمات پس از فروش در صورت اشاره" },
    isAwaitingDelivery: { type: "boolean", description: "آیا مشتری قبلاً خودرو سفارش داده و منتظر تحویل است؟" },
    deliveryStatusDetails: { type: "string", description: "جزئیات وضعیت تحویل خودرو در صورت اشاره" },
    customerRequest: { type: "string", description: "درخواست اصلی مشتری" },
    vehiclesDiscussed: {
      type: "array",
      items: { type: "string" },
      description: "نام برندها و مدل‌های خودرو که در مکالمه مطرح شد",
    },
    responseTone: { type: "string", description: "توضیح کوتاه لحن پاسخگویی" },
    toneRating: {
      type: "string",
      enum: ["positive", "neutral", "mixed", "negative"],
      description: "امتیاز لحن مکالمه",
    },
    needsFollowUp: { type: "boolean", description: "آیا نیاز به پیگیری بعدی توسط کارشناس است؟" },
    followUpReason: { type: "string", description: "دلیل نیاز به پیگیری" },
    hasPurchaseIntent: { type: "boolean", description: "آیا مشتری قصد خرید خودرو دارد؟" },
    purchaseIntentLevel: {
      type: "string",
      enum: ["high", "medium", "low", "none"],
      description: "شدت قصد خرید مشتری",
    },
    purchaseIntentNote: { type: "string", description: "توضیح کوتاه درباره قصد خرید مشتری" },
    followUpSms: { type: "string", description: "پیش‌نویس کوتاه و مودبانه پیامک پیگیری" },
    surveyTopic: { type: "string", description: "موضوع پیشنهادی برای نظرسنجی پس از تماس" },
    tags: {
      type: "array",
      items: { type: "string" },
      description: "تگ‌های کوتاه و کاربردی برای CRM",
    },
  },
  required: [
    "summary",
    "agentName",
    "customerName",
    "locationsMentioned",
    "hasAfterSalesMention",
    "afterSalesDetails",
    "isAwaitingDelivery",
    "deliveryStatusDetails",
    "customerRequest",
    "vehiclesDiscussed",
    "responseTone",
    "toneRating",
    "needsFollowUp",
    "followUpReason",
    "hasPurchaseIntent",
    "purchaseIntentLevel",
    "purchaseIntentNote",
    "followUpSms",
    "surveyTopic",
    "tags",
  ],
};

const analyzeTranscriptWithGemini = async (
  transcript: string,
  language: "fa" | "en"
): Promise<CallAnalysisResult> => {
  const model = "gemini-helium";
  const ai = getTextAiClient();
  const langInstruction =
    language === "en"
      ? "Return all string values in concise professional English."
      : "تمامی مقادیر متنی را به زبان فارسی روان، دقیق و مناسب CRM خودرویی بنویس. اگر نامی ذکر نشده، رشته خالی برگردان.";

  const interaction = await ai.interactions.create({
    model,
    system_instruction: `تو تحلیلگر حرفه‌ای مکالمات مرکز تماس نمایندگی خودرو هستی. متن مکالمه را دقیق تحلیل کن و فقط ساختار JSON خواسته‌شده را برگردان. ${langInstruction}`,
    input: `متن مکالمه تماس:\n\n${transcript.slice(0, 40_000)}`,
    response_format: {
      type: "text",
      mime_type: "application/json",
      schema: CALL_ANALYSIS_SCHEMA as any,
    },
    store: false,
  });

  const rawJson = String(interaction.output_text || "").trim();
  const parsed = safeParseJson<CallAnalysisResult>(
    rawJson.replace(/^```json\s*/i, "").replace(/^```\s*/i, "").replace(/\s*```$/i, "").trim()
  );
  if (!parsed) {
    throw new Error("پاسخ تحلیل مکالمه در قالب JSON معتبر نبود.");
  }

  return {
    summary: String(parsed.summary || ""),
    agentName: String(parsed.agentName || ""),
    customerName: String(parsed.customerName || ""),
    locationsMentioned: Array.isArray(parsed.locationsMentioned) ? parsed.locationsMentioned.map(String) : [],
    hasAfterSalesMention: Boolean(parsed.hasAfterSalesMention),
    afterSalesDetails: String(parsed.afterSalesDetails || ""),
    isAwaitingDelivery: Boolean(parsed.isAwaitingDelivery),
    deliveryStatusDetails: String(parsed.deliveryStatusDetails || ""),
    customerRequest: String(parsed.customerRequest || ""),
    vehiclesDiscussed: Array.isArray(parsed.vehiclesDiscussed) ? parsed.vehiclesDiscussed.map(String) : [],
    responseTone: String(parsed.responseTone || ""),
    toneRating: ["positive", "neutral", "mixed", "negative"].includes(parsed.toneRating)
      ? parsed.toneRating
      : "neutral",
    needsFollowUp: Boolean(parsed.needsFollowUp),
    followUpReason: String(parsed.followUpReason || ""),
    hasPurchaseIntent: Boolean(parsed.hasPurchaseIntent),
    purchaseIntentLevel: ["high", "medium", "low", "none"].includes(parsed.purchaseIntentLevel)
      ? parsed.purchaseIntentLevel
      : "none",
    purchaseIntentNote: String(parsed.purchaseIntentNote || ""),
    followUpSms: String(parsed.followUpSms || ""),
    surveyTopic: String(parsed.surveyTopic || ""),
    tags: Array.isArray(parsed.tags) ? parsed.tags.map(String) : [],
    model,
    outputLanguage: language,
  };
};

// ---------- Express Routes ----------

export const mountNavatelRecordingsRoutes = (app: express.Application): void => {
  // Non-secret STT provider configuration status
  app.get("/api/navatel/stt-status", (req, res) => {
    if (!requireAuthenticatedSession(req, res)) return;
    const custom = getCustomSttConfig();
    res.json({
      geminiConfigured: Boolean(getGeminiApiKey()),
      customConfigured: custom.customConfigured,
      customBaseUrl: custom.baseUrl,
      customModel: custom.model,
      customUrlValid: custom.customUrlValid,
      tinyasrLocalSupported: true,
    });
  });

  // Allowlisted local tinyasr WASM & model proxy with disk cache
  app.get("/api/tinyasr/models/:file", async (req, res) => {
    const fileName = String(req.params.file || "").trim();
    const entry = TINYASR_MODEL_ALLOWLIST[fileName];
    if (!entry) {
      return res.status(404).json({ error: "فایل مدل درخواستی مجاز نیست." });
    }

    try {
      fs.mkdirSync(TINYASR_CACHE_DIR, { recursive: true });
      const diskPath = path.join(TINYASR_CACHE_DIR, fileName);

      if (fs.existsSync(diskPath) && fs.statSync(diskPath).size > 1024) {
        const stat = fs.statSync(diskPath);
        res.setHeader("Content-Type", entry.contentType);
        res.setHeader("Content-Length", String(stat.size));
        res.setHeader("Cache-Control", "public, max-age=31536000, immutable");
        return fs.createReadStream(diskPath).pipe(res);
      }

      const upstream = await fetch(entry.url, {
        signal: AbortSignal.timeout(120_000),
      });
      if (!upstream.ok) {
        return res.status(502).json({ error: `دانلود مدل از منبع اصلی ناموفق بود (کد ${upstream.status}).` });
      }
      const buffer = Buffer.from(await upstream.arrayBuffer());
      const tmpPath = `${diskPath}.tmp.${process.pid}`;
      fs.writeFileSync(tmpPath, buffer);
      fs.renameSync(tmpPath, diskPath);

      res.setHeader("Content-Type", entry.contentType);
      res.setHeader("Content-Length", String(buffer.length));
      res.setHeader("Cache-Control", "public, max-age=31536000, immutable");
      return res.send(buffer);
    } catch (err: any) {
      return res.status(502).json({
        error: String(err?.message || "خطا در دریافت فایل مدل tinyasr"),
      });
    }
  });

  // List available Navatel call recordings merged with saved DB transcripts & analysis
  app.get("/api/navatel/recordings", async (req, res) => {
    if (!requireAuthenticatedSession(req, res)) return;
    try {
      const accountIdRaw = req.query.accountId ? Number(req.query.accountId) : null;
      const accountId = accountIdRaw && Number.isInteger(accountIdRaw) && accountIdRaw > 0 ? accountIdRaw : null;
      const now = new Date();
      const defaultFrom = formatTehranDateTime(new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000));
      const defaultTo = formatTehranDateTime(new Date(now.getTime() + 60 * 60 * 1000));
      const fromDate = parseFlexibleDateInput(req.query.fromDate) || defaultFrom;
      const toDate = parseFlexibleDateInput(req.query.toDate) || defaultTo;
      const offset = Math.max(0, Number(req.query.offset) || 0);
      const limit = Math.min(200, Math.max(1, Number(req.query.limit) || 50));
      const caller = String(req.query.caller || "").trim();
      const destination = String(req.query.destination || "").trim();

      const accounts = await listNavatelAccountsLight();
      const { totalCnt, cdrs, account } = await fetchNavatelCdrListWithRecordings(accountId, {
        fromDate,
        toDate,
        offset,
        limit,
        caller: caller || undefined,
        destination: destination || undefined,
      });

      const withRec = cdrs
        .map((c: any) => {
          const recPath = String(c?.rec_path || "").trim();
          const recordingId = sanitizeRecordingId(recPath);
          if (!recPath || !recordingId) return null;
          const callerRaw = String(c?.caller || "");
          return {
            recordingId,
            recPath,
            accountId: account.id,
            xCid: String(c?.x_cid || c?.id || recordingId),
            caller: callerRaw,
            callerNormalized: normalizeIranPhoneForContact(callerRaw),
            destination: String(c?.destination || ""),
            didNumber: String(c?.didNumber || account.didNumber || ""),
            queueName: String(c?.queue || c?.queueName || ""),
            callType: String(c?.call_type || ""),
            setupTime: String(c?.setup_time || ""),
            durationSec: Number(c?.usge ?? c?.callDuration ?? 0) || 0,
            waitingTime: Number(c?.waitingTime ?? 0) || 0,
          };
        })
        .filter(Boolean) as Array<any>;

      const db = getPool();
      await ensureNavatelRecordingsSchema(db);
      const savedMap = new Map<string, ReturnType<typeof formatSavedRow>>();
      if (withRec.length > 0) {
        const ids = withRec.map((r) => r.recordingId);
        const placeholders = ids.map(() => "?").join(", ");
        const [rows] = await db.query<RowDataPacket[]>(
          `SELECT * FROM \`navatel_call_transcripts\` WHERE \`recording_id\` IN (${placeholders})`,
          ids
        );
        for (const row of rows) {
          savedMap.set(String(row.recording_id), formatSavedRow(row));
        }
      }

      const recordings: NavatelRecordingMeta[] = withRec.map((r) => {
        const saved = savedMap.get(r.recordingId);
        return {
          ...r,
          transcript: saved?.transcript ?? null,
          transcriptProvider: saved?.transcriptProvider ?? null,
          transcriptModel: saved?.transcriptModel ?? null,
          languageHint: saved?.languageHint ?? null,
          transcribedAt: saved?.transcribedAt ?? null,
          analysis: saved?.analysis ?? null,
          analysisModel: saved?.analysisModel ?? null,
          analyzedAt: saved?.analyzedAt ?? null,
        };
      });

      res.json({
        account,
        accounts,
        totalCnt,
        fromDate,
        toDate,
        offset,
        limit,
        recordings,
      });
    } catch (err: any) {
      res.status(502).json({
        error: String(err?.message || "خطا در دریافت لیست مکالمات ضبط‌شده"),
      });
    }
  });

  // Get single saved transcript & analysis from DB
  app.get("/api/navatel/recordings/:recordingId", async (req, res) => {
    if (!requireAuthenticatedSession(req, res)) return;
    const recordingId = sanitizeRecordingId(req.params.recordingId);
    if (!recordingId) return res.status(400).json({ error: "شناسه فایل ضبط‌شده نامعتبر است." });
    try {
      const db = getPool();
      await ensureNavatelRecordingsSchema(db);
      const [rows] = await db.execute<RowDataPacket[]>(
        "SELECT * FROM `navatel_call_transcripts` WHERE `recording_id` = ? LIMIT 1",
        [recordingId]
      );
      if (!rows[0]) return res.json({ recordingId, transcript: null, analysis: null });
      res.json(formatSavedRow(rows[0]));
    } catch (err: any) {
      res.status(500).json({ error: String(err?.message || "خطا در خواندن اطلاعات مکالمه") });
    }
  });

  // Stream MP3 audio from navaphone.com using Bearer JWT (NOT cookie auth)
  app.get("/api/navatel/recordings/:recordingId/audio", async (req, res) => {
    if (!requireAuthenticatedSession(req, res)) return;
    const recordingId = sanitizeRecordingId(req.params.recordingId);
    if (!recordingId) {
      return res.status(400).json({ error: "شناسه فایل صوتی نامعتبر است." });
    }
    const accountIdRaw = req.query.accountId ? Number(req.query.accountId) : null;
    const accountId = accountIdRaw && Number.isInteger(accountIdRaw) && accountIdRaw > 0 ? accountIdRaw : null;

    try {
      const audioBuf = await downloadNavatelRecordingMp3(recordingId, accountId);
      res.setHeader("Content-Type", "audio/mpeg");
      res.setHeader("Content-Length", String(audioBuf.length));
      res.setHeader("Cache-Control", "private, max-age=300");
      res.send(audioBuf);
    } catch (err: any) {
      res.status(502).json({
        error: String(err?.message || "خطا در دریافت فایل صوتی از نواتل"),
      });
    }
  });

  // Save a locally transcribed (tinyasr WebAssembly / live mic / edited) transcript to DB
  app.post("/api/navatel/recordings/:recordingId/transcript", async (req, res) => {
    if (!requireAuthenticatedSession(req, res)) return;
    const recordingId = sanitizeRecordingId(req.params.recordingId);
    if (!recordingId) return res.status(400).json({ error: "شناسه فایل ضبط‌شده نامعتبر است." });

    const transcript = String(req.body?.transcript || "").trim();
    if (!transcript) return res.status(400).json({ error: "متن مکالمه نمی‌تواند خالی باشد." });

    const provider = String(req.body?.provider || "tinyasr").slice(0, 32);
    const model = String(req.body?.model || "fa.tzf.gz").slice(0, 128);
    const languageHint = ["auto", "fa", "en"].includes(req.body?.languageHint)
      ? req.body.languageHint
      : "fa";

    try {
      const db = getPool();
      const generatedAt = await upsertTranscriptRecord(db, {
        recordingId,
        accountId: req.body?.accountId ? Number(req.body.accountId) : null,
        caller: req.body?.caller ? String(req.body.caller) : null,
        destination: req.body?.destination ? String(req.body.destination) : null,
        didNumber: req.body?.didNumber ? String(req.body.didNumber) : null,
        queueName: req.body?.queueName ? String(req.body.queueName) : null,
        callType: req.body?.callType ? String(req.body.callType) : null,
        setupTime: req.body?.setupTime ? String(req.body.setupTime) : null,
        durationSec: req.body?.durationSec !== undefined ? Number(req.body.durationSec) : null,
        transcript,
        provider,
        model,
        languageHint,
      });

      res.json({
        success: true,
        recordingId,
        transcript,
        provider,
        model,
        languageHint,
        generatedAt,
      });
    } catch (err: any) {
      res.status(500).json({ error: String(err?.message || "خطا در ذخیره متن مکالمه در دیتابیس") });
    }
  });

  // Server-side STT transcription (Gemini 3.5 Transcribe or Custom OpenAI-Compatible API)
  app.post("/api/navatel/transcribe", async (req, res) => {
    if (!requireAuthenticatedSession(req, res)) return;
    const recordingId = sanitizeRecordingId(req.body?.recordingId);
    if (!recordingId) {
      return res.status(400).json({ error: "شناسه فایل صوتی (recordingId) نامعتبر است." });
    }
    const provider: "gemini" | "custom" = req.body?.provider === "custom" ? "custom" : "gemini";
    const languageHint: "auto" | "fa" | "en" = ["auto", "fa", "en"].includes(req.body?.languageHint)
      ? req.body.languageHint
      : "fa";
    const accountIdRaw = req.body?.accountId ? Number(req.body.accountId) : null;
    const accountId = accountIdRaw && Number.isInteger(accountIdRaw) && accountIdRaw > 0 ? accountIdRaw : null;

    try {
      const audioBuffer = await downloadNavatelRecordingMp3(recordingId, accountId);
      const { transcript, model } =
        provider === "custom"
          ? await transcribeWithCustomOpenAiStt(audioBuffer, recordingId, languageHint)
          : await transcribeWithGemini(audioBuffer, languageHint);

      const db = getPool();
      const generatedAt = await upsertTranscriptRecord(db, {
        recordingId,
        accountId,
        caller: req.body?.caller ? String(req.body.caller) : null,
        destination: req.body?.destination ? String(req.body.destination) : null,
        didNumber: req.body?.didNumber ? String(req.body.didNumber) : null,
        queueName: req.body?.queueName ? String(req.body.queueName) : null,
        callType: req.body?.callType ? String(req.body.callType) : null,
        setupTime: req.body?.setupTime ? String(req.body.setupTime) : null,
        durationSec: req.body?.durationSec !== undefined ? Number(req.body.durationSec) : null,
        transcript,
        provider,
        model,
        languageHint,
      });

      res.json({
        recordingId,
        transcript,
        model,
        provider,
        bytes: audioBuffer.length,
        languageHint,
        generatedAt,
      });
    } catch (err: any) {
      res.status(502).json({
        error: String(err?.message || "خطا در تبدیل صدا به متن"),
      });
    }
  });

  // Server-side Call Analysis (Gemini Helium -> structured CRM JSON saved to MySQL)
  app.post("/api/navatel/analyze-call", async (req, res) => {
    if (!requireAuthenticatedSession(req, res)) return;
    const recordingId = sanitizeRecordingId(req.body?.recordingId);
    if (!recordingId) {
      return res.status(400).json({ error: "شناسه فایل صوتی (recordingId) نامعتبر است." });
    }
    const language: "fa" | "en" = req.body?.language === "en" ? "en" : "fa";
    let transcript = String(req.body?.transcript || "").trim();

    try {
      const db = getPool();
      await ensureNavatelRecordingsSchema(db);

      if (!transcript) {
        const [rows] = await db.execute<RowDataPacket[]>(
          "SELECT `transcript` FROM `navatel_call_transcripts` WHERE `recording_id` = ? LIMIT 1",
          [recordingId]
        );
        transcript = String(rows[0]?.transcript || "").trim();
      }
      if (!transcript) {
        return res.status(400).json({ error: "ابتدا متن مکالمه را استخراج یا وارد کنید." });
      }

      const analysis = await analyzeTranscriptWithGemini(transcript, language);
      const analyzedAt = await upsertAnalysisRecord(db, recordingId, analysis, "gemini-helium", {
        accountId: req.body?.accountId ? Number(req.body.accountId) : null,
        caller: req.body?.caller ? String(req.body.caller) : null,
        destination: req.body?.destination ? String(req.body.destination) : null,
        didNumber: req.body?.didNumber ? String(req.body.didNumber) : null,
        queueName: req.body?.queueName ? String(req.body.queueName) : null,
        callType: req.body?.callType ? String(req.body.callType) : null,
        setupTime: req.body?.setupTime ? String(req.body.setupTime) : null,
        durationSec: req.body?.durationSec !== undefined ? Number(req.body.durationSec) : null,
        transcript,
      });

      res.json({
        recordingId,
        ...analysis,
        model: "gemini-helium",
        outputLanguage: language,
        analyzedAt,
      });
    } catch (err: any) {
      res.status(502).json({
        error: String(err?.message || "خطا در تحلیل هوشمند مکالمه"),
      });
    }
  });
};
