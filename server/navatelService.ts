import type express from "express";
import type { Pool, RowDataPacket, ResultSetHeader } from "mysql2/promise";
import { extractSession, getPool, getTableColumns, resolveActualTableName, type SessionPayload } from "./mysqlApi";
import { decryptSecret, encryptSecret } from "./aiProviderService";

const NAVATEL_BASE_URL = "https://cp.navatel.ir";
const NAVATEL_LOGIN_URL = `${NAVATEL_BASE_URL}/api/v2/nlogin`;
const NAVATEL_CDRS_URL = `${NAVATEL_BASE_URL}/api/report/hangupReason/getCdrs`;
const NAVATEL_MISSED_URL = `${NAVATEL_BASE_URL}/api/v2/cdr/canceled/noanswer/cumulative/0`;

const NAVATEL_TIMEOUT_MS = 30_000;
const CDR_PAGE_SIZE = 5_000;
const MISSED_PAGE_SIZE = 5_000;
const UPSERT_BATCH_SIZE = 200;
const CONTACT_BATCH_SIZE = 20;
const INCREMENTAL_OVERLAP_MS = 5 * 60 * 1000; // 5-minute overlap window
const DEFAULT_LOOKBACK_DAYS = 30;
const MAX_CDR_PAGES = 40;
const MAX_MISSED_PAGES = 40;

export interface NavatelAccountRow {
  id: number;
  label: string;
  username: string;
  password_enc: string;
  did_number: string;
  enabled: number;
  sync_missed_to_contacts: number;
  last_sync_at: string | null;
  last_sync_status: string | null;
  last_sync_summary: string | null;
  last_error: string | null;
  created_at: string;
  updated_at: string;
}

export interface NavatelAccountPublic {
  id: number;
  label: string;
  username: string;
  didNumber: string;
  enabled: boolean;
  syncMissedToContacts: boolean;
  hasPassword: boolean;
  lastSyncAt: string | null;
  lastSyncStatus: string | null;
  lastSyncSummary: Record<string, any> | null;
  lastError: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface NavatelCdrRecord {
  id?: string | number;
  operator?: string;
  destination?: string;
  callTime?: string;
  disconnectionCause?: string;
  cid?: string;
  direction?: string;
  queueId?: string | number | null;
  queueName?: string | null;
  waitingTime?: number | string | null;
  callDuration?: number | string | null;
  labels?: unknown;
  [key: string]: unknown;
}

export interface NavatelMissedRecord {
  id?: { x_cid?: string } | string;
  count?: number;
  disconnectionCause?: string[] | string;
  caller?: string;
  call_type?: string;
  queueID?: string | number;
  queueName?: string;
  didNumber?: string;
  setup_time?: number;
  missedcall_status?: string | number;
  labels?: unknown;
  [key: string]: unknown;
}

export class NavatelAuthError extends Error {
  status: number;
  constructor(message: string, status = 401) {
    super(message);
    this.name = "NavatelAuthError";
    this.status = status;
  }
}

// ---------- Phone & Date Helpers ----------

export const normalizeIranPhoneForContact = (raw: unknown): string => {
  const cleaned = String(raw ?? "")
    .trim()
    .replace(/[^\d+]/g, "")
    .replace(/^\+/, "");
  return cleaned.replace(/^98/, "");
};

export const normalizeIranPhoneForMobile = (raw: unknown): string => {
  const cleaned = String(raw ?? "")
    .trim()
    .replace(/[^\d+]/g, "")
    .replace(/^\+/, "");
  return cleaned.replace(/^98/, "0");
};

const pad2 = (n: number): string => String(n).padStart(2, "0");

export const formatSqlDateTime = (date: Date): string =>
  `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())} ${pad2(date.getHours())}:${pad2(date.getMinutes())}:${pad2(date.getSeconds())}`;

export const formatTehranDateTime = (date: Date): string => {
  try {
    const parts = new Intl.DateTimeFormat("en-CA", {
      timeZone: "Asia/Tehran",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
      hour12: false,
    }).formatToParts(date);
    const get = (type: string) => parts.find((p) => p.type === type)?.value || "00";
    const hh = get("hour") === "24" ? "00" : get("hour");
    return `${get("year")}-${get("month")}-${get("day")} ${hh}:${get("minute")}:${get("second")}`;
  } catch {
    return formatSqlDateTime(date);
  }
};

export const parseFlexibleDateInput = (raw: unknown): string | null => {
  const s = String(raw ?? "").trim();
  if (!s) return null;
  if (/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(s)) return s;
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return `${s} 00:00:00`;
  if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(s)) {
    const normalized = s.replace("T", " ").replace(/\.\d+Z?$/, "").replace(/Z$/, "");
    if (/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/.test(normalized)) return `${normalized}:00`;
    if (/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(normalized)) return normalized;
  }
  const d = new Date(s);
  if (!Number.isNaN(d.getTime())) return formatTehranDateTime(d);
  return null;
};

export const safeNavatelNumber = (raw: unknown): string =>
  String(raw ?? "")
    .trim()
    .replace(/[^\d]/g, "");

const isValidJwtShape = (token: string): boolean => {
  const parts = token.trim().split(".");
  return parts.length === 3 && parts.every((p) => p.length > 0);
};

const safeParseJson = <T = any>(raw: string | null | undefined): T | null => {
  if (!raw) return null;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
};

// In-memory JWT cache keyed by Navatel username
const tokenCache = new Map<string, { token: string; obtainedAt: number }>();
const TOKEN_TTL_MS = 20 * 60 * 1000;

export const buildNavatelCookie = (token: string, username: string): string =>
  `accessToken=${token};adminNumber=${username};`;

// ---------- Schema Setup ----------

let schemaInitialized = false;

export const ensureNavatelTables = async (db?: Pool): Promise<void> => {
  if (schemaInitialized) return;
  const pool = db || getPool();

  await pool.query(`
    CREATE TABLE IF NOT EXISTS \`navatel_accounts\` (
      \`id\` INT AUTO_INCREMENT PRIMARY KEY,
      \`label\` VARCHAR(120) NOT NULL DEFAULT '',
      \`username\` VARCHAR(64) NOT NULL,
      \`password_enc\` TEXT NOT NULL,
      \`did_number\` VARCHAR(64) NOT NULL DEFAULT '',
      \`enabled\` TINYINT(1) NOT NULL DEFAULT 1,
      \`sync_missed_to_contacts\` TINYINT(1) NOT NULL DEFAULT 1,
      \`last_sync_at\` DATETIME NULL,
      \`last_sync_status\` VARCHAR(32) NULL,
      \`last_sync_summary\` TEXT NULL,
      \`last_error\` TEXT NULL,
      \`created_at\` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      \`updated_at\` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
      UNIQUE KEY \`uq_navatel_user_did\` (\`username\`, \`did_number\`)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  `);

  await pool.query(`
    CREATE TABLE IF NOT EXISTS \`navatel_sync_runs\` (
      \`id\` INT AUTO_INCREMENT PRIMARY KEY,
      \`account_id\` INT NOT NULL,
      \`status\` VARCHAR(32) NOT NULL,
      \`from_date\` VARCHAR(32) NULL,
      \`to_date\` VARCHAR(32) NULL,
      \`cdrs_fetched\` INT NOT NULL DEFAULT 0,
      \`cdrs_upserted\` INT NOT NULL DEFAULT 0,
      \`missed_fetched\` INT NOT NULL DEFAULT 0,
      \`contacts_inserted\` INT NOT NULL DEFAULT 0,
      \`error_message\` TEXT NULL,
      \`started_at\` DATETIME NOT NULL,
      \`finished_at\` DATETIME NULL,
      INDEX \`idx_navatel_runs_account\` (\`account_id\`),
      INDEX \`idx_navatel_runs_started\` (\`started_at\`)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  `);

  // Create crm_call_logs only if it does not exist in the DB yet
  await pool.query(`
    CREATE TABLE IF NOT EXISTS \`crm_call_logs\` (
      \`id\` VARCHAR(128) NOT NULL PRIMARY KEY,
      \`operator\` VARCHAR(128) NULL,
      \`destination\` VARCHAR(128) NULL,
      \`callTime\` VARCHAR(64) NULL,
      \`disconnectionCause\` VARCHAR(128) NULL,
      \`cid\` VARCHAR(128) NULL,
      \`direction\` VARCHAR(64) NULL,
      \`queueId\` VARCHAR(64) NULL,
      \`queueName\` VARCHAR(191) NULL,
      \`waitingTime\` INT NULL DEFAULT 0,
      \`callDuration\` INT NULL DEFAULT 0,
      INDEX \`idx_crm_call_logs_callTime\` (\`callTime\`),
      INDEX \`idx_crm_call_logs_cid\` (\`cid\`)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  `);

  schemaInitialized = true;
};

// ---------- Navatel Remote API Client ----------

export const loginNavatel = async (username: string, password: string): Promise<string> => {
  const cleanUser = safeNavatelNumber(username);
  if (!cleanUser) throw new Error("شماره کاربری نواتل نامعتبر است.");
  if (!password) throw new Error("رمز عبور نواتل وارد نشده است.");

  const res = await fetch(NAVATEL_LOGIN_URL, {
    method: "POST",
    headers: {
      accept: "application/json",
      "content-type": "application/json",
      origin: NAVATEL_BASE_URL,
      referer: `${NAVATEL_BASE_URL}/auth/login`,
      "x-api-method": "POST",
      "x-api-service": "ipbx",
      "x-api-timeout": "false",
      "x-api-url": "nlogin",
      "x-api-with": "true",
    },
    body: JSON.stringify({ username: cleanUser, password }),
    signal: AbortSignal.timeout(NAVATEL_TIMEOUT_MS),
  });

  if (res.status === 204) {
    throw new Error("پاسخ خالی از سرور نواتل (احتمالاً فرمت درخواست یا اعتبارنامه نادرست است).");
  }

  const rawText = (await res.text()).trim();
  if (!res.ok) {
    throw new NavatelAuthError(`خطای ورود به نواتل (کد ${res.status})`, res.status);
  }

  let candidate = rawText;
  if (!isValidJwtShape(candidate)) {
    const parsed = safeParseJson<any>(rawText);
    if (typeof parsed === "string") candidate = parsed.trim();
    else if (parsed && typeof parsed === "object") {
      candidate = String(parsed.accessToken || parsed.token || parsed.data || "").trim();
    }
  }

  if (!isValidJwtShape(candidate)) {
    throw new NavatelAuthError("توکن معتبر JWT از سرور نواتل دریافت نشد. نام کاربری و رمز عبور را بررسی کنید.", 401);
  }

  tokenCache.set(cleanUser, { token: candidate, obtainedAt: Date.now() });
  return candidate;
};

const getCachedOrFreshToken = async (
  username: string,
  password: string,
  forceRefresh = false
): Promise<string> => {
  const cleanUser = safeNavatelNumber(username);
  if (!forceRefresh) {
    const cached = tokenCache.get(cleanUser);
    if (cached && Date.now() - cached.obtainedAt < TOKEN_TTL_MS) {
      return cached.token;
    }
  }
  return loginNavatel(cleanUser, password);
};

const parseNavatelJsonBody = async (res: Response, endpointLabel: string): Promise<{ empty: boolean; data: any }> => {
  if (res.status === 204) {
    return { empty: true, data: null };
  }
  const raw = (await res.text()).trim();
  if (!raw) {
    return { empty: true, data: null };
  }
  try {
    return { empty: false, data: JSON.parse(raw) };
  } catch {
    const lower = raw.toLowerCase();
    if (
      lower.includes("unauthor") ||
      lower.includes("login") ||
      lower.includes("token") ||
      lower.includes("expired") ||
      lower.startsWith("<!doctype") ||
      lower.startsWith("<html")
    ) {
      throw new NavatelAuthError(`پاسخ غیرمجاز یا منقضی‌شده از سرور نواتل (${endpointLabel})`, 401);
    }
    throw new Error(`پاسخ نامعتبر JSON از سرور نواتل (${endpointLabel}, کد ${res.status}): ${raw.slice(0, 120)}`);
  }
};

export const fetchNavatelCdrs = async (
  token: string,
  username: string,
  opts: {
    fromDate: string;
    toDate: string;
    offset?: number;
    limit?: number;
    destination?: string;
    caller?: string;
    callType?: string;
    queueID?: string;
    reason?: string[];
  }
): Promise<NavatelCdrRecord[]> => {
  const cleanUser = safeNavatelNumber(username);
  const res = await fetch(NAVATEL_CDRS_URL, {
    method: "POST",
    headers: {
      accept: "application/json",
      "content-type": "application/json",
      origin: NAVATEL_BASE_URL,
      referer: `${NAVATEL_BASE_URL}/`,
      cookie: buildNavatelCookie(token, cleanUser),
    },
    body: JSON.stringify({
      from_date: opts.fromDate,
      to_date: opts.toDate,
      destination: opts.destination ?? "",
      caller: opts.caller ?? "",
      call_type: opts.callType ?? "",
      queueID: opts.queueID ?? "",
      reason: Array.isArray(opts.reason) ? opts.reason : [],
      type: "hangupReasons",
      offset: opts.offset ?? 0,
      limit: opts.limit ?? CDR_PAGE_SIZE,
    }),
    signal: AbortSignal.timeout(NAVATEL_TIMEOUT_MS),
  });

  if (res.status === 401 || res.status === 403) {
    throw new NavatelAuthError(`نشست نواتل منقضی شده است (کد ${res.status})`, res.status);
  }
  if (!res.ok) {
    throw new Error(`خطا در دریافت گزارش تماس‌ها از نواتل (کد ${res.status})`);
  }

  const parsed = await parseNavatelJsonBody(res, "getCdrs");
  if (parsed.empty || parsed.data === null) {
    return [];
  }
  const data = parsed.data;
  if (!Array.isArray(data)) {
    if (data && typeof data === "object" && Array.isArray((data as any).Data)) {
      return (data as any).Data;
    }
    if (data && typeof data === "object" && Array.isArray((data as any).cdrs)) {
      return (data as any).cdrs;
    }
    if (data && typeof data === "object" && Object.keys(data).length === 0) {
      return [];
    }
    throw new Error("پاسخ گزارش تماس‌های نواتل در قالب آرایه معتبر نبود.");
  }
  return data;
};

export const fetchNavatelMissedCalls = async (
  token: string,
  username: string,
  didNumber: string,
  opts: {
    fromDate: string;
    toDate: string;
    offset?: number;
    limit?: number;
  }
): Promise<{ totalCount: number; data: NavatelMissedRecord[] }> => {
  const cleanUser = safeNavatelNumber(username);
  const cleanDid = safeNavatelNumber(didNumber);
  if (!cleanDid) {
    return { totalCount: 0, data: [] };
  }

  const res = await fetch(NAVATEL_MISSED_URL, {
    method: "POST",
    headers: {
      accept: "application/json",
      "content-type": "application/json",
      origin: NAVATEL_BASE_URL,
      referer: `${NAVATEL_BASE_URL}/`,
      cookie: buildNavatelCookie(token, cleanUser),
      "x-api-method": "POST",
      "x-api-service": "cdr",
      "x-api-timeout": "0",
      "x-api-url": "cdr/canceled/noanswer/cumulative/0",
      "x-api-with": "true",
    },
    body: JSON.stringify({
      offset: opts.offset ?? 0,
      limit: opts.limit ?? MISSED_PAGE_SIZE,
      from_date: opts.fromDate,
      to_date: opts.toDate,
      didNumber: cleanDid,
    }),
    signal: AbortSignal.timeout(NAVATEL_TIMEOUT_MS),
  });

  if (res.status === 401 || res.status === 403) {
    throw new NavatelAuthError(`نشست نواتل منقضی شده است (کد ${res.status})`, res.status);
  }
  if (!res.ok) {
    throw new Error(`خطا در دریافت تماس‌های از دست رفته از نواتل (کد ${res.status})`);
  }

  const parsed = await parseNavatelJsonBody(res, "missedCalls");
  if (parsed.empty || !parsed.data || typeof parsed.data !== "object") {
    return { totalCount: 0, data: [] };
  }
  const payload = parsed.data;
  const data = Array.isArray(payload?.Data)
    ? payload.Data
    : Array.isArray(payload)
      ? payload
      : [];
  const totalCountRaw = payload?.TotalCount?.[0]?.Count;
  const totalCount = Number.isFinite(Number(totalCountRaw)) ? Number(totalCountRaw) : data.length;
  return { totalCount, data };
};

// ---------- Dynamic Table Helpers ----------

const findColCI = (cols: Set<string>, candidates: string[]): string | undefined => {
  const lower = new Map<string, string>();
  for (const c of cols) lower.set(c.toLowerCase(), c);
  for (const cand of candidates) {
    const match = lower.get(cand.toLowerCase());
    if (match) return match;
  }
  return undefined;
};

const getUniqueIndexedColumns = async (db: Pool, table: string): Promise<Set<string>> => {
  const uniqueCols = new Set<string>();
  try {
    const [rows] = await db.query<RowDataPacket[]>(`SHOW INDEX FROM \`${table}\``);
    const byKey = new Map<string, { nonUnique: number; cols: string[] }>();
    for (const r of rows) {
      const keyName = String(r.Key_name || "");
      const nonUnique = Number(r.Non_unique ?? 1);
      const colName = String(r.Column_name || "");
      if (!byKey.has(keyName)) byKey.set(keyName, { nonUnique, cols: [] });
      byKey.get(keyName)!.cols.push(colName);
    }
    for (const info of byKey.values()) {
      if (info.nonUnique === 0 && info.cols.length === 1) {
        uniqueCols.add(info.cols[0].toLowerCase());
      }
    }
  } catch {
    // ignore
  }
  return uniqueCols;
};

const getColumnDataTypes = async (db: Pool, table: string): Promise<Map<string, string>> => {
  const map = new Map<string, string>();
  try {
    const [rows] = await db.query<RowDataPacket[]>(`SHOW COLUMNS FROM \`${table}\``);
    for (const r of rows) {
      map.set(String(r.Field || "").toLowerCase(), String(r.Type || "").toLowerCase());
    }
  } catch {
    // ignore
  }
  return map;
};

const isNativeDateType = (sqlType: string | undefined): boolean =>
  Boolean(sqlType && /\b(datetime|timestamp|date)\b/i.test(sqlType));

const isNumericType = (sqlType: string | undefined): boolean =>
  Boolean(sqlType && /\b(int|bigint|smallint|tinyint|mediumint|decimal|float|double)\b/i.test(sqlType));

const getLatestCallTime = async (db: Pool): Promise<string | null> => {
  try {
    const table = await resolveActualTableName(db, "crm_call_logs");
    const cols = await getTableColumns(table);
    const timeCol = findColCI(cols, ["callTime", "call_time", "created_at", "timestamp"]);
    if (!timeCol) return null;
    const colTypes = await getColumnDataTypes(db, table);
    const whereSql = isNativeDateType(colTypes.get(timeCol.toLowerCase()))
      ? `\`${timeCol}\` IS NOT NULL`
      : `\`${timeCol}\` IS NOT NULL AND \`${timeCol}\` <> ''`;
    const [rows] = await db.query<RowDataPacket[]>(
      `SELECT MAX(\`${timeCol}\`) AS max_time FROM \`${table}\` WHERE ${whereSql}`
    );
    const val = rows[0]?.max_time;
    if (!val) return null;
    return parseFlexibleDateInput(val);
  } catch {
    return null;
  }
};

const sanitizeCdrForDb = (
  record: NavatelCdrRecord,
  lowerToActualCol: Map<string, string>,
  colTypes: Map<string, string>
): Record<string, any> => {
  // Always exclude `labels` before upserting into crm_call_logs
  const mapped: Record<string, any> = {};

  for (const [k, v] of Object.entries(record)) {
    if (k.toLowerCase() === "labels") continue;
    const lowerKey = k.toLowerCase();
    const actualCol = lowerToActualCol.get(lowerKey);
    if (!actualCol) continue;
    if (v === undefined) continue;
    const sqlType = colTypes.get(lowerKey);

    if (v === null) {
      mapped[actualCol] = null;
    } else if (isNativeDateType(sqlType)) {
      const parsedDt = parseFlexibleDateInput(v);
      mapped[actualCol] = parsedDt ?? null;
    } else if (isNumericType(sqlType)) {
      if (v === "" || String(v).trim() === "") {
        mapped[actualCol] = 0;
      } else {
        const n = Number(v);
        mapped[actualCol] = Number.isFinite(n) ? n : 0;
      }
    } else if (typeof v === "object") {
      mapped[actualCol] = JSON.stringify(v);
    } else {
      mapped[actualCol] = v;
    }
  }

  // Ensure common alternative casing aliases map smoothly
  const idCol = lowerToActualCol.get("id");
  const cidCol = lowerToActualCol.get("cid");
  if (idCol && (mapped[idCol] === undefined || mapped[idCol] === "")) {
    if (record.cid) mapped[idCol] = String(record.cid);
  }
  if (cidCol && (mapped[cidCol] === undefined || mapped[cidCol] === "")) {
    if (record.id !== undefined) mapped[cidCol] = String(record.id);
  }

  // Ensure numeric duration/wait default properly when omitted on unanswered rows
  const durCol = lowerToActualCol.get("callduration") || lowerToActualCol.get("call_duration");
  if (durCol && (mapped[durCol] === undefined || mapped[durCol] === null || mapped[durCol] === "")) {
    mapped[durCol] = 0;
  }
  const waitCol = lowerToActualCol.get("waitingtime") || lowerToActualCol.get("waiting_time");
  if (waitCol && (mapped[waitCol] === undefined || mapped[waitCol] === null || mapped[waitCol] === "")) {
    mapped[waitCol] = 0;
  }

  return mapped;
};

const upsertCdrBatch = async (
  db: Pool,
  table: string,
  actualCols: Set<string>,
  uniqueCols: Set<string>,
  records: NavatelCdrRecord[]
): Promise<number> => {
  if (!records.length) return 0;

  const lowerToActual = new Map<string, string>();
  for (const c of actualCols) lowerToActual.set(c.toLowerCase(), c);

  const colTypes = await getColumnDataTypes(db, table);
  const sanitized = records
    .map((r) => sanitizeCdrForDb(r, lowerToActual, colTypes))
    .filter((obj) => Object.keys(obj).length > 0);

  if (!sanitized.length) return 0;

  const keyCol =
    (lowerToActual.get("id") && uniqueCols.has("id") ? lowerToActual.get("id") : undefined) ||
    (lowerToActual.get("cid") && uniqueCols.has("cid") ? lowerToActual.get("cid") : undefined);

  const colList = Array.from(
    new Set(sanitized.flatMap((row) => Object.keys(row)))
  ).filter((c) => c.toLowerCase() !== "labels");

  if (!colList.length) return 0;

  let affected = 0;

  if (keyCol) {
    // Fast bulk UPSERT using existing PRIMARY/UNIQUE index
    for (let i = 0; i < sanitized.length; i += UPSERT_BATCH_SIZE) {
      const chunk = sanitized.slice(i, i + UPSERT_BATCH_SIZE);
      const colSql = colList.map((c) => `\`${c}\``).join(", ");
      const rowPlaceholders = chunk.map(() => `(${colList.map(() => "?").join(", ")})`).join(", ");
      const updateCols = colList.filter((c) => c.toLowerCase() !== keyCol.toLowerCase());
      const updateSql = updateCols.length
        ? updateCols.map((c) => `\`${c}\` = VALUES(\`${c}\`)`).join(", ")
        : `\`${keyCol}\` = VALUES(\`${keyCol}\`)`;

      const params: any[] = [];
      for (const row of chunk) {
        for (const c of colList) {
          params.push(row[c] === undefined ? null : row[c]);
        }
      }

      await db.query<ResultSetHeader>(
        `INSERT INTO \`${table}\` (${colSql}) VALUES ${rowPlaceholders} ON DUPLICATE KEY UPDATE ${updateSql}`,
        params
      );
      affected += chunk.length;
    }
    return affected;
  }

  // Fallback when table has no single-column UNIQUE index: deduplicate in batches
  const matchCol = lowerToActual.get("id") || lowerToActual.get("cid");
  for (let i = 0; i < sanitized.length; i += UPSERT_BATCH_SIZE) {
    const chunk = sanitized.slice(i, i + UPSERT_BATCH_SIZE);
    const existingKeys = new Set<string>();
    if (matchCol) {
      const keys = chunk
        .map((r) => (r[matchCol] !== undefined && r[matchCol] !== null ? String(r[matchCol]) : ""))
        .filter(Boolean);
      if (keys.length) {
        const placeholders = keys.map(() => "?").join(", ");
        const [found] = await db.query<RowDataPacket[]>(
          `SELECT \`${matchCol}\` AS k FROM \`${table}\` WHERE \`${matchCol}\` IN (${placeholders})`,
          keys
        );
        for (const f of found) {
          if (f.k !== null && f.k !== undefined) existingKeys.add(String(f.k));
        }
      }
    }

    const toInsert = matchCol
      ? chunk.filter((r) => !r[matchCol] || !existingKeys.has(String(r[matchCol])))
      : chunk;

    if (toInsert.length) {
      const colSql = colList.map((c) => `\`${c}\``).join(", ");
      const rowPlaceholders = toInsert.map(() => `(${colList.map(() => "?").join(", ")})`).join(", ");
      const params: any[] = [];
      for (const row of toInsert) {
        for (const c of colList) params.push(row[c] === undefined ? null : row[c]);
      }
      await db.query(
        `INSERT INTO \`${table}\` (${colSql}) VALUES ${rowPlaceholders}`,
        params
      );
      affected += toInsert.length;
    }
  }
  return affected;
};

const syncMissedCallsToContacts = async (
  db: Pool,
  missedRecords: NavatelMissedRecord[]
): Promise<number> => {
  if (!missedRecords.length) return 0;

  let contactsTable: string;
  let contactCols: Set<string>;
  try {
    contactsTable = await resolveActualTableName(db, "contacts");
    contactCols = await getTableColumns(contactsTable);
  } catch {
    return 0;
  }

  const numberCol = findColCI(contactCols, ["Number", "number", "phone"]);
  if (!numberCol) return 0;

  const descCol = findColCI(contactCols, ["Decription", "Description", "description"]);
  const fullNameCol = findColCI(contactCols, ["FullName", "fullName", "full_name"]);
  const regTimeCol = findColCI(contactCols, ["RegisterTime", "register_time", "created_at"]);
  const refCol = findColCI(contactCols, ["reference"]);
  const statusCol = findColCI(contactCols, ["leadStatus", "lead_status"]);

  // Deduplicate callers inside this sync run
  const candidateMap = new Map<string, { phone: string; queueName: string; timeStr: string }>();
  for (const rec of missedRecords) {
    const normalized = normalizeIranPhoneForContact(rec.caller);
    if (!normalized || normalized.length < 7) continue;
    const queueName = String(rec.queueName || "").trim() || "نامشخص";
    const tsSec = Number(rec.setup_time);
    const timeStr =
      Number.isFinite(tsSec) && tsSec > 0
        ? formatTehranDateTime(new Date(tsSec * 1000))
        : formatTehranDateTime(new Date());

    if (!candidateMap.has(normalized)) {
      candidateMap.set(normalized, { phone: normalized, queueName, timeStr });
    }
  }

  const candidates = Array.from(candidateMap.values());
  let inserted = 0;

  for (let i = 0; i < candidates.length; i += CONTACT_BATCH_SIZE) {
    const batch = candidates.slice(i, i + CONTACT_BATCH_SIZE);
    const variants: string[] = [];
    for (const c of batch) {
      variants.push(c.phone);
      variants.push(`0${c.phone}`);
      variants.push(`98${c.phone}`);
    }
    const placeholders = variants.map(() => "?").join(", ");
    const [existingRows] = await db.query<RowDataPacket[]>(
      `SELECT \`${numberCol}\` AS num FROM \`${contactsTable}\` WHERE \`${numberCol}\` IN (${placeholders})`,
      variants
    );
    const existingSet = new Set<string>();
    for (const row of existingRows) {
      const n = normalizeIranPhoneForContact(row.num);
      if (n) existingSet.add(n);
      existingSet.add(String(row.num || "").trim());
    }

    for (const item of batch) {
      if (existingSet.has(item.phone) || existingSet.has(`0${item.phone}`)) continue;
      const insertObj: Record<string, any> = {
        [numberCol]: item.phone,
      };
      if (descCol) insertObj[descCol] = `تماس ناموفق با ${item.queueName}`;
      if (fullNameCol) insertObj[fullNameCol] = "تماس از دست رفته نواتل";
      if (regTimeCol) insertObj[regTimeCol] = item.timeStr;
      if (refCol) insertObj[refCol] = "navatel_missed";
      if (statusCol) insertObj[statusCol] = "جدید";

      const cols = Object.keys(insertObj);
      const colSql = cols.map((c) => `\`${c}\``).join(", ");
      const qs = cols.map(() => "?").join(", ");
      const vals = cols.map((c) => insertObj[c]);

      await db.query(
        `INSERT INTO \`${contactsTable}\` (${colSql}) VALUES (${qs})`,
        vals
      );
      existingSet.add(item.phone);
      inserted += 1;
    }
  }

  return inserted;
};

// ---------- Account Mapping ----------

const toPublicAccount = (row: NavatelAccountRow): NavatelAccountPublic => ({
  id: Number(row.id),
  label: String(row.label || ""),
  username: String(row.username || ""),
  didNumber: String(row.did_number || ""),
  enabled: Boolean(row.enabled),
  syncMissedToContacts: Boolean(row.sync_missed_to_contacts),
  hasPassword: Boolean(row.password_enc && String(row.password_enc).trim().length > 0),
  lastSyncAt: row.last_sync_at ? String(row.last_sync_at) : null,
  lastSyncStatus: row.last_sync_status ? String(row.last_sync_status) : null,
  lastSyncSummary: safeParseJson<Record<string, any>>(row.last_sync_summary),
  lastError: row.last_error ? String(row.last_error) : null,
  createdAt: String(row.created_at || ""),
  updatedAt: String(row.updated_at || ""),
});

const getAccountById = async (db: Pool, id: number): Promise<NavatelAccountRow | null> => {
  await ensureNavatelTables(db);
  const [rows] = await db.execute<RowDataPacket[]>(
    "SELECT * FROM `navatel_accounts` WHERE `id` = ? LIMIT 1",
    [id]
  );
  return (rows[0] as NavatelAccountRow) || null;
};

// ---------- Core Sync Runner ----------

export const withNavatelAuthRetry = async <T>(
  username: string,
  password: string,
  fn: (token: string) => Promise<T>
): Promise<T> => {
  let token = await getCachedOrFreshToken(username, password, false);
  try {
    return await fn(token);
  } catch (err) {
    if (err instanceof NavatelAuthError) {
      token = await getCachedOrFreshToken(username, password, true);
      return await fn(token);
    }
    throw err;
  }
};

export const getNavatelAccountCredentials = async (
  accountId?: number | null
): Promise<{ id: number; label: string; username: string; password: string; didNumber: string }> => {
  const db = getPool();
  await ensureNavatelTables(db);
  let row: NavatelAccountRow | null = null;
  if (accountId && Number.isInteger(accountId) && accountId > 0) {
    row = await getAccountById(db, accountId);
  } else {
    const [rows] = await db.query<RowDataPacket[]>(
      "SELECT * FROM `navatel_accounts` WHERE `enabled` = 1 ORDER BY `id` ASC LIMIT 1"
    );
    row = (rows[0] as NavatelAccountRow) || null;
  }
  if (!row) {
    throw new Error("هیچ حساب فعال نواتلی ثبت نشده است. ابتدا در تنظیمات، حساب نواتل را اضافه کنید.");
  }
  const password = decryptSecret(row.password_enc);
  if (!password) {
    throw new Error("رمز عبور حساب نواتل در دسترس نیست. لطفاً مجدداً در تنظیمات ذخیره کنید.");
  }
  return {
    id: Number(row.id),
    label: String(row.label || ""),
    username: String(row.username || ""),
    password,
    didNumber: String(row.did_number || ""),
  };
};

export const listNavatelAccountsLight = async (): Promise<
  Array<{ id: number; label: string; username: string; didNumber: string; enabled: boolean }>
> => {
  const db = getPool();
  await ensureNavatelTables(db);
  const [rows] = await db.query<RowDataPacket[]>(
    "SELECT id, label, username, did_number, enabled FROM `navatel_accounts` ORDER BY `id` ASC"
  );
  return rows.map((r) => ({
    id: Number(r.id),
    label: String(r.label || ""),
    username: String(r.username || ""),
    didNumber: String(r.did_number || ""),
    enabled: Boolean(r.enabled),
  }));
};

export const testNavatelAccountConnection = async (
  username: string,
  password: string,
  didNumber: string
): Promise<{
  ok: boolean;
  loginOk: boolean;
  sampleCdrsCount: number;
  missedTotalCount: number;
  sampleCdrPreview: NavatelCdrRecord[];
  sampleMissedPreview: NavatelMissedRecord[];
  testedRange: { fromDate: string; toDate: string };
}> => {
  const cleanUser = safeNavatelNumber(username);
  const cleanDid = safeNavatelNumber(didNumber);
  const now = new Date();
  const from = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);
  const fromDate = formatTehranDateTime(from);
  const toDate = formatTehranDateTime(new Date(now.getTime() + 60 * 60 * 1000));

  const token = await loginNavatel(cleanUser, password);
  const cdrs = await fetchNavatelCdrs(token, cleanUser, {
    fromDate,
    toDate,
    offset: 0,
    limit: 5,
  });

  let missedTotalCount = 0;
  let missedPreview: NavatelMissedRecord[] = [];
  if (cleanDid) {
    const missed = await fetchNavatelMissedCalls(token, cleanUser, cleanDid, {
      fromDate,
      toDate,
      offset: 0,
      limit: 5,
    });
    missedTotalCount = missed.totalCount;
    missedPreview = missed.data.slice(0, 3);
  }

  return {
    ok: true,
    loginOk: true,
    sampleCdrsCount: cdrs.length,
    missedTotalCount,
    sampleCdrPreview: cdrs.slice(0, 3).map(({ labels: _labels, ...rest }) => rest),
    sampleMissedPreview: missedPreview.map(({ labels: _labels, ...rest }) => rest),
    testedRange: { fromDate, toDate },
  };
};

export const syncNavatelAccount = async (
  accountId: number,
  opts?: { fromDate?: string; toDate?: string; fullSync?: boolean }
): Promise<{
  accountId: number;
  username: string;
  didNumber: string;
  fromDate: string;
  toDate: string;
  cdrsFetched: number;
  cdrsUpserted: number;
  missedFetched: number;
  missedTotalCount: number;
  contactsInserted: number;
}> => {
  const db = getPool();
  await ensureNavatelTables(db);
  const account = await getAccountById(db, accountId);
  if (!account) {
    throw new Error("حساب نواتل یافت نشد.");
  }

  const password = decryptSecret(account.password_enc);
  if (!password) {
    throw new Error("رمز عبور حساب نواتل در دسترس نیست. لطفاً مجدداً ذخیره کنید.");
  }

  const startedAt = formatSqlDateTime(new Date());
  const now = new Date();
  let fromDate = parseFlexibleDateInput(opts?.fromDate);
  let toDate = parseFlexibleDateInput(opts?.toDate) || formatTehranDateTime(new Date(now.getTime() + 60 * 60 * 1000));

  if (!fromDate) {
    if (!opts?.fullSync) {
      const latest = await getLatestCallTime(db);
      if (latest) {
        const parsedLatest = new Date(latest.replace(" ", "T"));
        if (!Number.isNaN(parsedLatest.getTime())) {
          fromDate = formatSqlDateTime(new Date(parsedLatest.getTime() - INCREMENTAL_OVERLAP_MS));
        }
      }
    }
    if (!fromDate) {
      fromDate = formatTehranDateTime(new Date(now.getTime() - DEFAULT_LOOKBACK_DAYS * 24 * 60 * 60 * 1000));
    }
  }

  const [runInsert] = await db.execute<ResultSetHeader>(
    "INSERT INTO `navatel_sync_runs` (`account_id`, `status`, `from_date`, `to_date`, `started_at`) VALUES (?, 'running', ?, ?, ?)",
    [account.id, fromDate, toDate, startedAt]
  );
  const runId = runInsert.insertId;

  let cdrsFetched = 0;
  let cdrsUpserted = 0;
  let missedFetched = 0;
  let missedTotalCount = 0;
  let contactsInserted = 0;

  try {
    const callLogsTable = await resolveActualTableName(db, "crm_call_logs");
    const callLogCols = await getTableColumns(callLogsTable);
    const uniqueCols = await getUniqueIndexedColumns(db, callLogsTable);

    // 1. Paginated CDR fetch & upsert
    for (let page = 0; page < MAX_CDR_PAGES; page++) {
      const offset = page * CDR_PAGE_SIZE;
      const batch = await withNavatelAuthRetry(account.username, password, (token) =>
        fetchNavatelCdrs(token, account.username, {
          fromDate: fromDate!,
          toDate,
          offset,
          limit: CDR_PAGE_SIZE,
        })
      );
      if (!batch.length) break;
      cdrsFetched += batch.length;
      cdrsUpserted += await upsertCdrBatch(db, callLogsTable, callLogCols, uniqueCols, batch);
      if (batch.length < CDR_PAGE_SIZE) break;
    }

    // 2. Paginated missed calls fetch & optional contacts sync
    if (account.did_number && account.sync_missed_to_contacts) {
      const allMissed: NavatelMissedRecord[] = [];
      for (let page = 0; page < MAX_MISSED_PAGES; page++) {
        const offset = page * MISSED_PAGE_SIZE;
        const missed = await withNavatelAuthRetry(account.username, password, (token) =>
          fetchNavatelMissedCalls(token, account.username, account.did_number, {
            fromDate: fromDate!,
            toDate,
            offset,
            limit: MISSED_PAGE_SIZE,
          })
        );
        missedTotalCount = missed.totalCount;
        if (!missed.data.length) break;
        allMissed.push(...missed.data);
        missedFetched += missed.data.length;
        if (missed.data.length < MISSED_PAGE_SIZE || offset + missed.data.length >= missed.totalCount) {
          break;
        }
      }
      if (allMissed.length) {
        contactsInserted = await syncMissedCallsToContacts(db, allMissed);
      }
    }

    const summary = {
      fromDate,
      toDate,
      cdrsFetched,
      cdrsUpserted,
      missedFetched,
      missedTotalCount,
      contactsInserted,
    };
    const finishedAt = formatSqlDateTime(new Date());

    await db.execute(
      "UPDATE `navatel_accounts` SET `last_sync_at` = ?, `last_sync_status` = 'success', `last_sync_summary` = ?, `last_error` = NULL WHERE `id` = ?",
      [finishedAt, JSON.stringify(summary), account.id]
    );
    await db.execute(
      "UPDATE `navatel_sync_runs` SET `status` = 'success', `cdrs_fetched` = ?, `cdrs_upserted` = ?, `missed_fetched` = ?, `contacts_inserted` = ?, `finished_at` = ? WHERE `id` = ?",
      [cdrsFetched, cdrsUpserted, missedFetched, contactsInserted, finishedAt, runId]
    );

    return {
      accountId: account.id,
      username: account.username,
      didNumber: account.did_number,
      ...summary,
    };
  } catch (err: any) {
    const message = String(err?.message || "خطای نامشخص در همگام‌سازی نواتل").slice(0, 1000);
    const finishedAt = formatSqlDateTime(new Date());
    await db.execute(
      "UPDATE `navatel_accounts` SET `last_sync_at` = ?, `last_sync_status` = 'error', `last_error` = ? WHERE `id` = ?",
      [finishedAt, message, account.id]
    );
    await db.execute(
      "UPDATE `navatel_sync_runs` SET `status` = 'error', `cdrs_fetched` = ?, `cdrs_upserted` = ?, `missed_fetched` = ?, `contacts_inserted` = ?, `error_message` = ?, `finished_at` = ? WHERE `id` = ?",
      [cdrsFetched, cdrsUpserted, missedFetched, contactsInserted, message, finishedAt, runId]
    );
    throw err;
  }
};

export const syncAllEnabledNavatelAccounts = async (opts?: {
  fromDate?: string;
  toDate?: string;
  fullSync?: boolean;
}) => {
  const db = getPool();
  await ensureNavatelTables(db);
  const [rows] = await db.query<RowDataPacket[]>(
    "SELECT id FROM `navatel_accounts` WHERE `enabled` = 1 ORDER BY id ASC"
  );
  const results: any[] = [];
  for (const row of rows) {
    const id = Number(row.id);
    try {
      const res = await syncNavatelAccount(id, opts);
      results.push({ ok: true, ...res });
    } catch (err: any) {
      results.push({
        ok: false,
        accountId: id,
        error: String(err?.message || "خطا در همگام‌سازی"),
      });
    }
  }
  return results;
};

// ---------- Sample Detection (Strictly Synthetic Patterns) ----------

const buildSampleWhereClause = (cols: Set<string>): { clause: string; params: any[] } | null => {
  const conditions: string[] = [];
  const params: any[] = [];
  const idCol = findColCI(cols, ["id"]);
  const cidCol = findColCI(cols, ["cid"]);
  const opCol = findColCI(cols, ["operator"]);
  const destCol = findColCI(cols, ["destination"]);
  const qCol = findColCI(cols, ["queueName", "queue_name"]);

  const syntheticPrefixes = ["sample", "mock", "demo", "fake", "dummy", "test_call"];
  for (const col of [idCol, cidCol]) {
    if (!col) continue;
    for (const pfx of syntheticPrefixes) {
      conditions.push(`LOWER(COALESCE(\`${col}\`, '')) LIKE ?`);
      params.push(`${pfx}%`);
    }
  }
  for (const col of [opCol, destCol]) {
    if (!col) continue;
    conditions.push(`COALESCE(\`${col}\`, '') LIKE '0900000%'`);
    conditions.push(`COALESCE(\`${col}\`, '') LIKE '98900000%'`);
  }
  if (qCol) {
    conditions.push(`COALESCE(\`${qCol}\`, '') LIKE '%نمونه%'`);
  }
  if (!conditions.length) return null;
  return { clause: `(${conditions.join(" OR ")})`, params };
};

// ---------- Express Admin Routes ----------

const requireAdminSession = (req: express.Request, res: express.Response): SessionPayload | null => {
  const session = extractSession(req);
  if (!session) {
    res.status(401).json({ error: "برای دسترسی به تنظیمات نواتل باید وارد حساب شوید." });
    return null;
  }
  if (!session.isAdmin && session.permissionLevel !== 0 && session.permissionLevel < 10) {
    res.status(403).json({ error: "این بخش فقط برای مدیران سیستم در دسترس است." });
    return null;
  }
  return session;
};

export const mountNavatelRoutes = (app: express.Application): void => {
  // List all configured Navatel accounts (never returns plaintext passwords)
  app.get("/api/navatel/accounts", async (req, res) => {
    if (!requireAdminSession(req, res)) return;
    try {
      const db = getPool();
      await ensureNavatelTables(db);
      const [rows] = await db.query<RowDataPacket[]>(
        "SELECT * FROM `navatel_accounts` ORDER BY `id` ASC"
      );
      res.json({
        accounts: (rows as NavatelAccountRow[]).map(toPublicAccount),
      });
    } catch (err: any) {
      res.status(500).json({ error: String(err?.message || "خطا در دریافت لیست حساب‌های نواتل") });
    }
  });

  // Add new Navatel account
  app.post("/api/navatel/accounts", async (req, res) => {
    if (!requireAdminSession(req, res)) return;
    try {
      const label = String(req.body?.label || "").trim().slice(0, 120);
      const username = safeNavatelNumber(req.body?.username);
      const password = String(req.body?.password || "");
      const didNumber = safeNavatelNumber(req.body?.didNumber ?? req.body?.did_number);
      const enabled = req.body?.enabled === undefined ? 1 : req.body.enabled ? 1 : 0;
      const syncMissed = req.body?.syncMissedToContacts === undefined ? 1 : req.body.syncMissedToContacts ? 1 : 0;

      if (!username || username.length < 10) {
        return res.status(400).json({ error: "شماره کاربری نواتل نامعتبر است (مثال: 989120000000)." });
      }
      if (!password) {
        return res.status(400).json({ error: "رمز عبور نواتل الزامی است." });
      }

      const db = getPool();
      await ensureNavatelTables(db);
      const passwordEnc = encryptSecret(password);

      const [result] = await db.execute<ResultSetHeader>(
        `INSERT INTO \`navatel_accounts\`
         (\`label\`, \`username\`, \`password_enc\`, \`did_number\`, \`enabled\`, \`sync_missed_to_contacts\`)
         VALUES (?, ?, ?, ?, ?, ?)`,
        [label || `خط ${didNumber || username}`, username, passwordEnc, didNumber, enabled, syncMissed]
      );
      const created = await getAccountById(db, result.insertId);
      res.status(201).json({
        success: true,
        account: created ? toPublicAccount(created) : null,
      });
    } catch (err: any) {
      if (err?.code === "ER_DUP_ENTRY") {
        return res.status(409).json({ error: "این ترکیب نام کاربری و شماره DID قبلاً ثبت شده است." });
      }
      res.status(500).json({ error: String(err?.message || "خطا در ثبت حساب نواتل") });
    }
  });

  // Update existing Navatel account (keeps stored password if omitted/empty)
  app.put("/api/navatel/accounts/:id", async (req, res) => {
    if (!requireAdminSession(req, res)) return;
    try {
      const id = Number(req.params.id);
      if (!Number.isInteger(id) || id <= 0) {
        return res.status(400).json({ error: "شناسه حساب نامعتبر است." });
      }
      const db = getPool();
      const existing = await getAccountById(db, id);
      if (!existing) {
        return res.status(404).json({ error: "حساب نواتل یافت نشد." });
      }

      const label =
        req.body?.label !== undefined ? String(req.body.label).trim().slice(0, 120) : existing.label;
      const username =
        req.body?.username !== undefined ? safeNavatelNumber(req.body.username) : existing.username;
      const didNumber =
        req.body?.didNumber !== undefined || req.body?.did_number !== undefined
          ? safeNavatelNumber(req.body?.didNumber ?? req.body?.did_number)
          : existing.did_number;
      const enabled =
        req.body?.enabled !== undefined ? (req.body.enabled ? 1 : 0) : existing.enabled;
      const syncMissed =
        req.body?.syncMissedToContacts !== undefined
          ? req.body.syncMissedToContacts
            ? 1
            : 0
          : existing.sync_missed_to_contacts;
      const newPassword = typeof req.body?.password === "string" ? req.body.password : "";
      const passwordEnc = newPassword.trim() ? encryptSecret(newPassword) : existing.password_enc;

      if (!username || username.length < 10) {
        return res.status(400).json({ error: "شماره کاربری نواتل نامعتبر است." });
      }

      await db.execute(
        `UPDATE \`navatel_accounts\`
         SET \`label\` = ?, \`username\` = ?, \`password_enc\` = ?, \`did_number\` = ?, \`enabled\` = ?, \`sync_missed_to_contacts\` = ?
         WHERE \`id\` = ?`,
        [label, username, passwordEnc, didNumber, enabled, syncMissed, id]
      );
      tokenCache.delete(existing.username);
      tokenCache.delete(username);

      const updated = await getAccountById(db, id);
      res.json({
        success: true,
        account: updated ? toPublicAccount(updated) : null,
      });
    } catch (err: any) {
      if (err?.code === "ER_DUP_ENTRY") {
        return res.status(409).json({ error: "این ترکیب نام کاربری و شماره DID قبلاً ثبت شده است." });
      }
      res.status(500).json({ error: String(err?.message || "خطا در ویرایش حساب نواتل") });
    }
  });

  // Delete Navatel account
  app.delete("/api/navatel/accounts/:id", async (req, res) => {
    if (!requireAdminSession(req, res)) return;
    try {
      const id = Number(req.params.id);
      if (!Number.isInteger(id) || id <= 0) {
        return res.status(400).json({ error: "شناسه حساب نامعتبر است." });
      }
      const db = getPool();
      const existing = await getAccountById(db, id);
      if (!existing) {
        return res.status(404).json({ error: "حساب نواتل یافت نشد." });
      }
      await db.execute("DELETE FROM `navatel_accounts` WHERE `id` = ?", [id]);
      tokenCache.delete(existing.username);
      res.json({ success: true });
    } catch (err: any) {
      res.status(500).json({ error: String(err?.message || "خطا در حذف حساب نواتل") });
    }
  });

  // Test live connection for an existing saved account
  app.post("/api/navatel/accounts/:id/test", async (req, res) => {
    if (!requireAdminSession(req, res)) return;
    try {
      const id = Number(req.params.id);
      if (!Number.isInteger(id) || id <= 0) {
        return res.status(400).json({ error: "شناسه حساب نامعتبر است." });
      }
      const db = getPool();
      const account = await getAccountById(db, id);
      if (!account) {
        return res.status(404).json({ error: "حساب نواتل یافت نشد." });
      }
      const password = decryptSecret(account.password_enc);
      const result = await testNavatelAccountConnection(account.username, password, account.did_number);
      res.json(result);
    } catch (err: any) {
      res.status(502).json({
        ok: false,
        error: String(err?.message || "خطا در تست اتصال به نواتل"),
      });
    }
  });

  // Test live connection without saving yet
  app.post("/api/navatel/test-connection", async (req, res) => {
    if (!requireAdminSession(req, res)) return;
    try {
      const username = safeNavatelNumber(req.body?.username);
      const password = String(req.body?.password || "");
      const didNumber = safeNavatelNumber(req.body?.didNumber ?? req.body?.did_number);
      if (!username || !password) {
        return res.status(400).json({ ok: false, error: "نام کاربری و رمز عبور نواتل الزامی است." });
      }
      const result = await testNavatelAccountConnection(username, password, didNumber);
      res.json(result);
    } catch (err: any) {
      res.status(502).json({
        ok: false,
        error: String(err?.message || "خطا در تست اتصال به نواتل"),
      });
    }
  });

  // Manual sync for a single account
  app.post("/api/navatel/accounts/:id/sync", async (req, res) => {
    if (!requireAdminSession(req, res)) return;
    try {
      const id = Number(req.params.id);
      if (!Number.isInteger(id) || id <= 0) {
        return res.status(400).json({ error: "شناسه حساب نامعتبر است." });
      }
      const result = await syncNavatelAccount(id, {
        fromDate: req.body?.fromDate,
        toDate: req.body?.toDate,
        fullSync: Boolean(req.body?.fullSync),
      });
      res.json({ success: true, ...result });
    } catch (err: any) {
      res.status(500).json({
        success: false,
        error: String(err?.message || "خطا در همگام‌سازی نواتل"),
      });
    }
  });

  // Sync all enabled accounts
  app.post("/api/navatel/sync-all", async (req, res) => {
    if (!requireAdminSession(req, res)) return;
    try {
      const results = await syncAllEnabledNavatelAccounts({
        fromDate: req.body?.fromDate,
        toDate: req.body?.toDate,
        fullSync: Boolean(req.body?.fullSync),
      });
      res.json({ success: true, results });
    } catch (err: any) {
      res.status(500).json({ error: String(err?.message || "خطا در همگام‌سازی گروهی نواتل") });
    }
  });

  // Database stats & suspected synthetic sample rows
  app.get("/api/navatel/stats", async (req, res) => {
    if (!requireAdminSession(req, res)) return;
    try {
      const db = getPool();
      await ensureNavatelTables(db);
      const table = await resolveActualTableName(db, "crm_call_logs");
      const cols = await getTableColumns(table);
      const timeCol = findColCI(cols, ["callTime", "call_time", "created_at"]);

      const [countRows] = await db.query<RowDataPacket[]>(
        `SELECT COUNT(*) AS total FROM \`${table}\``
      );
      const totalCallLogs = Number(countRows[0]?.total || 0);

      const colTypes = await getColumnDataTypes(db, table);
      let latestCallTime: string | null = null;
      let earliestCallTime: string | null = null;
      if (timeCol) {
        const whereSql = isNativeDateType(colTypes.get(timeCol.toLowerCase()))
          ? `\`${timeCol}\` IS NOT NULL`
          : `\`${timeCol}\` IS NOT NULL AND \`${timeCol}\` <> ''`;
        const [rangeRows] = await db.query<RowDataPacket[]>(
          `SELECT MIN(\`${timeCol}\`) AS min_t, MAX(\`${timeCol}\`) AS max_t FROM \`${table}\` WHERE ${whereSql}`
        );
        earliestCallTime = rangeRows[0]?.min_t ? parseFlexibleDateInput(rangeRows[0].min_t) || String(rangeRows[0].min_t) : null;
        latestCallTime = rangeRows[0]?.max_t ? parseFlexibleDateInput(rangeRows[0].max_t) || String(rangeRows[0].max_t) : null;
      }

      let suspectedSampleCount = 0;
      const sampleWhere = buildSampleWhereClause(cols);
      if (sampleWhere) {
        const [sampleRows] = await db.query<RowDataPacket[]>(
          `SELECT COUNT(*) AS cnt FROM \`${table}\` WHERE ${sampleWhere.clause}`,
          sampleWhere.params
        );
        suspectedSampleCount = Number(sampleRows[0]?.cnt || 0);
      }

      const [acctStats] = await db.query<RowDataPacket[]>(
        "SELECT COUNT(*) AS total, SUM(CASE WHEN `enabled` = 1 THEN 1 ELSE 0 END) AS enabled_cnt FROM `navatel_accounts`"
      );
      const [recentRuns] = await db.query<RowDataPacket[]>(
        `SELECT r.id, r.account_id, a.label AS account_label, a.username AS account_username, a.did_number AS account_did,
                r.status, r.from_date, r.to_date, r.cdrs_fetched, r.cdrs_upserted, r.missed_fetched, r.contacts_inserted,
                r.error_message, r.started_at, r.finished_at
         FROM \`navatel_sync_runs\` r
         LEFT JOIN \`navatel_accounts\` a ON a.id = r.account_id
         ORDER BY r.id DESC LIMIT 10`
      );
      const [lastThreeSuccessRuns] = await db.query<RowDataPacket[]>(
        `SELECT r.id, r.account_id, a.label AS account_label, a.username AS account_username, a.did_number AS account_did,
                r.status, r.from_date, r.to_date, r.cdrs_fetched, r.cdrs_upserted, r.missed_fetched, r.contacts_inserted,
                r.started_at, r.finished_at
         FROM \`navatel_sync_runs\` r
         LEFT JOIN \`navatel_accounts\` a ON a.id = r.account_id
         WHERE r.status = 'success'
         ORDER BY r.id DESC LIMIT 3`
      );

      res.json({
        totalCallLogs,
        earliestCallTime,
        latestCallTime,
        suspectedSampleCount,
        accountsCount: Number(acctStats[0]?.total || 0),
        enabledAccountsCount: Number(acctStats[0]?.enabled_cnt || 0),
        recentRuns,
        lastThreeSuccessRuns,
      });
    } catch (err: any) {
      res.status(500).json({ error: String(err?.message || "خطا در دریافت آمار تماس‌ها") });
    }
  });

  // Safe cleanup for clearly synthetic sample rows only (never deletes real Navatel rows)
  app.post("/api/navatel/cleanup-samples", async (req, res) => {
    if (!requireAdminSession(req, res)) return;
    try {
      const db = getPool();
      await ensureNavatelTables(db);
      const table = await resolveActualTableName(db, "crm_call_logs");
      const cols = await getTableColumns(table);
      const sampleWhere = buildSampleWhereClause(cols);
      if (!sampleWhere) {
        return res.json({ success: true, deletedCount: 0 });
      }
      const [result] = await db.query<ResultSetHeader>(
        `DELETE FROM \`${table}\` WHERE ${sampleWhere.clause}`,
        sampleWhere.params
      );
      res.json({ success: true, deletedCount: Number(result.affectedRows || 0) });
    } catch (err: any) {
      res.status(500).json({ error: String(err?.message || "خطا در پاکسازی رکوردهای نمونه") });
    }
  });
};
