import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import express from "express";
import mysql, { type Pool, type RowDataPacket, type ResultSetHeader } from "mysql2/promise";
import {
  type AuditActor,
  ensureAppTables,
  ensureAuditColumnsOnTable,
  mountAppStoreRoutes,
} from "./mysqlAppStore";
import { mountMessagingAndOtpRoutes, normalizeLocalPhone } from "./messagingService";
import {
  dispatchSystemEvent,
  ensureSystemNotificationTables,
  mountSystemNotificationRoutes,
  notifyAdminsOfPasswordResetRequest,
  processCallLogNotification,
  sendPasswordResetTokenMessage,
} from "./systemNotifications";
import {
  actorMatchesDeal,
  actorMatchesOrder,
  mountCommissionApiRoutes,
  redactDealForAccess,
  redactOrderForAccess,
  resolveCommissionAccessForSession,
  SENSITIVE_ORDER_FIELDS,
} from "./commissionApi";
import { mountWordpressApiRoutes } from "./wordpressApi";
import { mountPwaNotificationRoutes } from "./pwaNotifications";
import { mountOmnichannelRoutes } from "./omnichannelService";
import { mountWhatsappRoutes } from "./whatsappService";
import { mountStaffAnalyticsRoutes } from "./staffAnalyticsApi";
import { mountCounterRotationRoutes } from "./counterRotationApi";

const LEGACY_AUDIT_TABLES: readonly string[] = [
  "cars",
  "conditions",
  "contacts",
  "crm_meetings",
  "customerjournal",
  "ZeroCarDelivery",
  "CarOrders",
  "anouncement",
  "CorrectiveActions",
  "requests",
  "OverTime",
  "SalaryAdvance",
  "meetings",
  "messages",
  "permissions",
  "collab_list",
  "collab_inventory_list",
  "storage_center",
  "storage_transactions",
  "adCampaigns",
  "advertisements",
  "employee_timesheets",
  "settings",
  "price_stats_snapshot",
  "users_auth",
  "crm_call_logs",
  "crm_locks",
];

const tableColumnsCache = new Map<string, Set<string>>();

export const getTableColumns = async (table: string): Promise<Set<string>> => {
  const cached = tableColumnsCache.get(table);
  if (cached) return cached;
  const db = getPool();
  const [cols] = await db.execute<RowDataPacket[]>(
    `SELECT COLUMN_NAME FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ?`,
    [table]
  );
  const set = new Set(cols.map((c) => String(c.COLUMN_NAME)));
  tableColumnsCache.set(table, set);
  return set;
};

const tableColumnTypesCache = new Map<string, Map<string, string>>();

const getTableColumnTypes = async (table: string): Promise<Map<string, string>> => {
  const cached = tableColumnTypesCache.get(table);
  if (cached) return cached;
  const db = getPool();
  const [cols] = await db.execute<RowDataPacket[]>(
    `SELECT COLUMN_NAME, DATA_TYPE FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ?`,
    [table]
  );
  const map = new Map<string, string>();
  for (const c of cols) {
    map.set(String(c.COLUMN_NAME), String(c.DATA_TYPE || "").toLowerCase());
  }
  tableColumnTypesCache.set(table, map);
  return map;
};

const findColumnCI = (cols: Set<string>, candidates: readonly string[]): string | undefined => {
  const lowerMap = new Map<string, string>();
  for (const c of cols) lowerMap.set(c.toLowerCase(), c);
  for (const cand of candidates) {
    const found = lowerMap.get(cand.toLowerCase());
    if (found) return found;
  }
  return undefined;
};

const buildSqlTimestampExpr = (colName: string, dataType?: string): string => {
  const q = `\`${colName}\``;
  const dt = (dataType || "").toLowerCase();
  if (dt === "datetime" || dt === "timestamp" || dt === "date") {
    return q;
  }
  if (dt === "int" || dt === "bigint" || dt === "decimal" || dt === "double" || dt === "float") {
    return `CASE WHEN ${q} > 99999999999 THEN FROM_UNIXTIME(${q} / 1000) WHEN ${q} > 0 THEN FROM_UNIXTIME(${q}) ELSE NULL END`;
  }
  return `CASE
    WHEN ${q} REGEXP '^[0-9]{13}$' THEN FROM_UNIXTIME(CAST(${q} AS UNSIGNED) / 1000)
    WHEN ${q} REGEXP '^[0-9]{10}$' THEN FROM_UNIXTIME(CAST(${q} AS UNSIGNED))
    ELSE COALESCE(
      STR_TO_DATE(SUBSTRING(REPLACE(REPLACE(${q}, 'T', ' '), '/', '-'), 1, 19), '%Y-%m-%d %H:%i:%s'),
      STR_TO_DATE(SUBSTRING(REPLACE(${q}, '/', '-'), 1, 10), '%Y-%m-%d')
    )
  END`;
};

const buildSqlNumberExpr = (colName: string, dataType?: string): string => {
  const q = `\`${colName}\``;
  const dt = (dataType || "").toLowerCase();
  if (["int", "bigint", "smallint", "tinyint", "mediumint", "decimal", "float", "double"].includes(dt)) {
    return `COALESCE(${q}, 0)`;
  }
  return `COALESCE(CAST(NULLIF(TRIM(${q}), '') AS DECIMAL(12,2)), 0)`;
};

const buildPhoneLookupVariants = (rawDigits: string): string[] => {
  const digits = String(rawDigits || "").replace(/\D/g, "");
  if (!digits) return [];
  const p10 = digits.length >= 10 ? digits.slice(-10) : digits;
  if (p10.length < 10) return [digits];
  return Array.from(
    new Set([p10, `0${p10}`, `98${p10}`, `+98${p10}`, `0098${p10}`])
  );
};

const parseIsoDateBound = (raw: unknown, isEnd: boolean): string | null => {
  const s = String(raw || "").trim();
  if (!s) return null;
  const norm = s.replace(/\//g, "-").slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(norm)) return null;
  return isEnd ? `${norm} 23:59:59` : `${norm} 00:00:00`;
};

const SURVEY_SQL_WHERE = (contentCol: string): string => {
  const c = `\`${contentCol}\``;
  return `(
    ${c} LIKE '%نظرسنجی%'
    OR ${c} LIKE '%رضایت‌سنجی%'
    OR ${c} LIKE '%رضایت سنجی%'
    OR LOWER(${c}) LIKE '%survey%'
    OR LOWER(${c}) LIKE '%csi%'
    OR (
      ${c} LIKE '%امتیاز%'
      AND (
        ${c} LIKE '%تحویل%'
        OR ${c} LIKE '%نمایندگی%'
        OR ${c} LIKE '%پرسنل%'
        OR ${c} LIKE '%ثبت‌نام%'
        OR ${c} LIKE '%خرید%'
      )
    )
  )`;
};

const REPORT_INDEX_SPECS: ReadonlyArray<{ table: string; indexName: string; column: string }> = [
  { table: "contacts", indexName: "idx_contacts_leadstatus", column: "leadStatus" },
  { table: "contacts", indexName: "idx_contacts_province", column: "Province" },
  { table: "contacts", indexName: "idx_contacts_reference", column: "reference" },
  { table: "contacts", indexName: "idx_contacts_crmperson", column: "crmPerson" },
  { table: "contacts", indexName: "idx_contacts_regtime", column: "RegisterTime" },
  { table: "contacts", indexName: "idx_contacts_number", column: "Number" },
  { table: "contacts", indexName: "idx_contacts_carmodel", column: "CarModel" },
  { table: "crm_call_logs", indexName: "idx_calllogs_dest", column: "destination" },
  { table: "crm_call_logs", indexName: "idx_calllogs_operator", column: "operator" },
  { table: "crm_call_logs", indexName: "idx_calllogs_direction", column: "direction" },
  { table: "crm_call_logs", indexName: "idx_calllogs_cid", column: "cid" },
  { table: "crm_call_logs", indexName: "idx_calllogs_duration", column: "callDuration" },
  { table: "crm_call_logs", indexName: "idx_calllogs_calltime", column: "callTime" },
  { table: "crm_call_logs", indexName: "idx_calllogs_created", column: "created_at" },
  { table: "customerjournal", indexName: "idx_journal_userid", column: "userId" },
  { table: "customerjournal", indexName: "idx_journal_created", column: "createdAt" },
  { table: "crm_meetings", indexName: "idx_meetings_cust", column: "customer_id" },
  { table: "crm_meetings", indexName: "idx_meetings_date", column: "meeting_date" },
  { table: "crm_meetings", indexName: "idx_meetings_stage", column: "meeting_stage" },
  { table: "crm_meetings", indexName: "idx_meetings_agent", column: "agent_name" },
  { table: "CarOrders", indexName: "idx_carorders_status", column: "status" },
  { table: "price_quotes", indexName: "idx_pricequotes_captured", column: "captured_at" },
];

const ensureReportIndexes = async (db: Pool): Promise<string[]> => {
  const added: string[] = [];
  const tables = Array.from(new Set(REPORT_INDEX_SPECS.map((s) => s.table)));
  const existingIdxByTable = new Map<string, Set<string>>();
  const colMetaByTable = new Map<string, Map<string, { dataType: string; charLen: number | null }>>();

  for (const t of tables) {
    try {
      const [stats] = await db.execute<RowDataPacket[]>(
        `SELECT DISTINCT INDEX_NAME FROM INFORMATION_SCHEMA.STATISTICS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ?`,
        [t]
      );
      existingIdxByTable.set(t, new Set(stats.map((r) => String(r.INDEX_NAME).toLowerCase())));

      const [cols] = await db.execute<RowDataPacket[]>(
        `SELECT COLUMN_NAME, DATA_TYPE, CHARACTER_MAXIMUM_LENGTH FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ?`,
        [t]
      );
      const map = new Map<string, { dataType: string; charLen: number | null }>();
      for (const c of cols) {
        map.set(String(c.COLUMN_NAME).toLowerCase(), {
          dataType: String(c.DATA_TYPE || "").toLowerCase(),
          charLen: c.CHARACTER_MAXIMUM_LENGTH ? Number(c.CHARACTER_MAXIMUM_LENGTH) : null,
        });
      }
      colMetaByTable.set(t, map);
    } catch {
      // skip inaccessible tables
    }
  }

  for (const spec of REPORT_INDEX_SPECS) {
    const idxSet = existingIdxByTable.get(spec.table);
    const colMeta = colMetaByTable.get(spec.table)?.get(spec.column.toLowerCase());
    if (!idxSet || !colMeta || idxSet.has(spec.indexName.toLowerCase())) continue;

    // Safely prefix text/long varchar columns to stay under InnoDB key size limit
    const isText = colMeta.dataType.includes("text") || colMeta.dataType.includes("blob");
    const isLongVarchar = colMeta.dataType.includes("char") && (colMeta.charLen ?? 0) > 191;
    const colExpr = isText || isLongVarchar ? `\`${spec.column}\`(100)` : `\`${spec.column}\``;

    try {
      await db.query(`ALTER TABLE \`${spec.table}\` ADD INDEX \`${spec.indexName}\` (${colExpr})`);
      idxSet.add(spec.indexName.toLowerCase());
      added.push(`${spec.table}.${spec.indexName}`);
    } catch (err: any) {
      if (err?.code !== "ER_DUP_KEYNAME") {
        console.warn(`Index skip (${spec.table}.${spec.indexName}):`, err?.code || err?.message);
      }
    }
  }
  return added;
};

// Lightweight short-TTL in-memory cache with in-flight deduplication and stale-while-error fallback
// Non-sensitive public catalog snapshots are also persisted to disk so restarts/brief MySQL blips never drop the public storefront
const PUBLIC_CACHE_DIR = path.join(process.cwd(), "data", "mysql_public_cache");
const isPersistablePublicCacheKey = (key: string): boolean =>
  key === "pub_settings_public" ||
  key === "pub_cars" ||
  key === "pub_prices" ||
  key === "pub_car_price_stats" ||
  key === "pub_car_price_quotes" ||
  key.startsWith("pub_conditions_pub_");

const diskCachePathForKey = (key: string): string => {
  const safe = key.replace(/[^a-zA-Z0-9_-]/g, "_").slice(0, 120);
  return path.join(PUBLIC_CACHE_DIR, `${safe}.json`);
};

const readDiskSnapshot = <T>(key: string): T | undefined => {
  if (!isPersistablePublicCacheKey(key)) return undefined;
  try {
    const file = diskCachePathForKey(key);
    if (!fs.existsSync(file)) return undefined;
    const raw = fs.readFileSync(file, "utf8");
    const parsed = JSON.parse(raw);
    if (parsed && "value" in parsed) return parsed.value as T;
  } catch {
    // ignore corrupt/unreadable snapshot
  }
  return undefined;
};

const writeDiskSnapshot = (key: string, value: any): void => {
  if (!isPersistablePublicCacheKey(key)) return;
  try {
    fs.mkdirSync(PUBLIC_CACHE_DIR, { recursive: true });
    const file = diskCachePathForKey(key);
    const tmp = `${file}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify({ savedAt: Date.now(), value }), "utf8");
    fs.renameSync(tmp, file);
  } catch {
    // ignore disk snapshot errors
  }
};

const deleteDiskSnapshotsByPrefix = (prefix: string): void => {
  try {
    if (!fs.existsSync(PUBLIC_CACHE_DIR)) return;
    const safePrefix = prefix.replace(/[^a-zA-Z0-9_-]/g, "_");
    for (const entry of fs.readdirSync(PUBLIC_CACHE_DIR)) {
      if (entry.startsWith(safePrefix) && entry.endsWith(".json")) {
        fs.unlinkSync(path.join(PUBLIC_CACHE_DIR, entry));
      }
    }
  } catch {
    // ignore cleanup errors
  }
};

const reportMemoryCache = new Map<string, { expiresAt: number; value: any }>();
const reportInFlight = new Map<string, Promise<any>>();

const invalidateReportCachePrefix = (prefix: string) => {
  for (const k of Array.from(reportMemoryCache.keys())) {
    if (k.startsWith(prefix)) reportMemoryCache.delete(k);
  }
  deleteDiskSnapshotsByPrefix(prefix);
};

const runSettledSequential = async (
  tasks: Array<() => Promise<[RowDataPacket[], any]>>
): Promise<Array<PromiseSettledResult<[RowDataPacket[], any]>>> => {
  const results: Array<PromiseSettledResult<[RowDataPacket[], any]>> = [];
  for (const task of tasks) {
    try {
      const value = await task();
      results.push({ status: "fulfilled", value });
    } catch (reason) {
      results.push({ status: "rejected", reason });
    }
  }
  return results;
};

const TRANSIENT_MYSQL_CODES = new Set([
  "PROTOCOL_CONNECTION_LOST",
  "ECONNRESET",
  "EPIPE",
  "ECONNREFUSED",
  "ETIMEDOUT",
  "EHOSTUNREACH",
  "ENETUNREACH",
  "ER_CON_COUNT_ERROR",
  "PROTOCOL_ENQUEUE_AFTER_FATAL_ERROR",
  "PROTOCOL_ENQUEUE_AFTER_QUIT",
  "POOL_CLOSED",
  "1040",
  "2006",
  "2013",
]);

const extractMysqlErrorCode = (err: any): string => {
  const direct = err?.code || err?.errno;
  if (direct) return String(direct);
  const causeCode = err?.cause?.code || err?.cause?.errno;
  if (causeCode) return String(causeCode);
  if (Array.isArray(err?.errors)) {
    for (const sub of err.errors) {
      const subCode = sub?.code || sub?.errno;
      if (subCode) return String(subCode);
    }
  }
  const msg = String(err?.message || "").toLowerCase();
  if (msg.includes("pool is closed") || msg.includes("pool is already closed")) {
    return "POOL_CLOSED";
  }
  if (msg.includes("econnrefused")) return "ECONNREFUSED";
  if (msg.includes("etimedout")) return "ETIMEDOUT";
  if (msg.includes("econnreset")) return "ECONNRESET";
  if (msg.includes("connection lost") || msg.includes("closed state")) {
    return "PROTOCOL_CONNECTION_LOST";
  }
  return "UNKNOWN";
};

const isTransientConnectionError = (err: any): boolean => {
  const code = extractMysqlErrorCode(err);
  if (TRANSIENT_MYSQL_CODES.has(code)) return true;
  const msg = String(err?.message || "").toLowerCase();
  return (
    msg.includes("pool is closed") ||
    msg.includes("pool is already closed") ||
    msg.includes("connection lost") ||
    msg.includes("closed state") ||
    msg.includes("econnreset") ||
    msg.includes("econnrefused") ||
    msg.includes("etimedout") ||
    msg.includes("too many connections")
  );
};

const sleepMs = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

const getCachedReport = async <T>(
  key: string,
  ttlMs: number,
  bypass: boolean,
  loader: () => Promise<T>
): Promise<T> => {
  const now = Date.now();
  const existing = reportMemoryCache.get(key);
  if (!bypass && existing && existing.expiresAt > now) {
    return existing.value as T;
  }
  const inFlight = reportInFlight.get(key);
  if (inFlight && !bypass) {
    return inFlight as Promise<T>;
  }
  const promise = (async () => {
    try {
      const value = await loader();
      reportMemoryCache.set(key, { expiresAt: Date.now() + ttlMs, value });
      writeDiskSnapshot(key, value);
      return value;
    } catch (err) {
      // Stale-while-error fallback: serve last known good snapshot (RAM or disk for public catalogs) on transient MySQL disconnects
      if (isTransientConnectionError(err)) {
        if (existing) {
          return existing.value as T;
        }
        const diskFallback = readDiskSnapshot<T>(key);
        if (diskFallback !== undefined) {
          reportMemoryCache.set(key, { expiresAt: Date.now() + 5_000, value: diskFallback });
          console.warn(`Served stale public snapshot for "${key}" during transient MySQL error (${extractMysqlErrorCode(err)})`);
          return diskFallback;
        }
      }
      throw err;
    } finally {
      reportInFlight.delete(key);
    }
  })();
  reportInFlight.set(key, promise);
  return promise;
};

let legacyAuditEnsured = false;
let lastEnsureAttemptAt = 0;
const ENSURE_RETRY_COOLDOWN_MS = 15_000;

export const ensureAllMysqlTables = async () => {
  const now = Date.now();
  if (legacyAuditEnsured) {
    return ensureAppTables(getPool);
  }
  if (now - lastEnsureAttemptAt < ENSURE_RETRY_COOLDOWN_MS) {
    return { created: [], total: 0 };
  }
  lastEnsureAttemptAt = now;
  await runWithAuthFallback(async (db) => {
    await db.query("SELECT 1");
  });
  const res = await ensureAppTables(getPool);
  const db = getPool();
  for (const t of LEGACY_AUDIT_TABLES) {
    try {
      const actual = await resolveActualTableName(db, t);
      await ensureAuditColumnsOnTable(db, actual);
      tableColumnsCache.delete(t);
      tableColumnsCache.delete(actual);
    } catch (err: any) {
      console.warn(`Audit column skip (${t}):`, err?.code || err?.message);
    }
  }
  try {
    await ensureSettingsSchema(db);
  } catch (err: any) {
    console.warn("Settings schema ensure skip:", err?.code || err?.message);
  }
  try {
    await ensureConditionsSchema(db);
  } catch (err: any) {
    console.warn("Conditions schema ensure skip:", err?.code || err?.message);
  }
  try {
    await ensureReportIndexes(db);
  } catch (err: any) {
    console.warn("Report indexes skip:", err?.code || err?.message);
  }
  try {
    await ensureMeetingsSchema(db);
  } catch (err: any) {
    console.warn("Meetings schema ensure skip:", err?.code || err?.message);
  }
  legacyAuditEnsured = true;
  return res;
};

export const ensureMeetingsSchema = async (db: Pool): Promise<void> => {
  const actualTable = await resolveActualTableName(db, "meetings");
  await db.query(`
    CREATE TABLE IF NOT EXISTS \`${actualTable}\` (
      \`id\` INT NOT NULL AUTO_INCREMENT,
      \`title\` VARCHAR(255) NOT NULL,
      \`date\` VARCHAR(100) NOT NULL,
      \`attendees\` TEXT NULL,
      \`decisions\` TEXT NULL,
      \`category\` VARCHAR(100) DEFAULT 'عمومی',
      \`is_private\` TINYINT DEFAULT 0,
      \`allowed_usernames\` TEXT NULL,
      \`created_by\` VARCHAR(120) NULL,
      \`created_by_name\` VARCHAR(255) NULL,
      \`created_at\` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
      \`updated_at\` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
      PRIMARY KEY (\`id\`)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  `);
  const colsToEnsure = [
    ["category", "VARCHAR(100) DEFAULT 'عمومی'"],
    ["is_private", "TINYINT DEFAULT 0"],
    ["allowed_usernames", "TEXT NULL"],
    ["external_attendees", "TEXT NULL"],
    ["created_by", "VARCHAR(120) NULL"],
    ["created_by_name", "VARCHAR(255) NULL"],
  ];
  for (const [col, def] of colsToEnsure) {
    try {
      await db.query(`ALTER TABLE \`${actualTable}\` ADD COLUMN \`${col}\` ${def}`);
    } catch {
      // Ignore duplicate column
    }
  }
};

const CONDITIONS_EXTRA_COLUMN_DEFS: ReadonlyArray<[string, string]> = [
  ["partner_notes", "TEXT NULL"],
  ["contract_status", "VARCHAR(120) NULL"],
  ["attorney_status", "VARCHAR(120) NULL"],
  ["owner_notes", "TEXT NULL"],
];

let conditionsSchemaEnsured = false;
let conditionsSchemaPromise: Promise<void> | null = null;

const ensureConditionsSchema = async (db: Pool): Promise<void> => {
  if (conditionsSchemaEnsured) return;
  if (conditionsSchemaPromise) return conditionsSchemaPromise;
  conditionsSchemaPromise = (async () => {
    const actualTable = await resolveActualTableName(db, "conditions");
    try {
      const [cols] = await db.execute<RowDataPacket[]>(
        `SELECT COLUMN_NAME FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ?`,
        [actualTable]
      );
      if (cols.length > 0) {
        const existingLower = new Set(cols.map((c) => String(c.COLUMN_NAME).toLowerCase()));
        let addedAny = false;
        for (const [colName, colDef] of CONDITIONS_EXTRA_COLUMN_DEFS) {
          if (!existingLower.has(colName.toLowerCase())) {
            try {
              await db.query(`ALTER TABLE \`${actualTable}\` ADD COLUMN \`${colName}\` ${colDef}`);
              addedAny = true;
            } catch (err: any) {
              if (err?.code !== "ER_DUP_FIELDNAME") {
                console.warn(`Conditions column add skip (${colName}):`, err?.code || err?.message);
              }
            }
          }
        }
        if (addedAny) {
          tableColumnsCache.delete("conditions");
          tableColumnsCache.delete(actualTable);
        }
        conditionsSchemaEnsured = true;
      }
    } catch (err: any) {
      console.warn("Conditions schema inspection skip:", err?.code || err?.message);
    }
  })().finally(() => {
    conditionsSchemaPromise = null;
  });
  return conditionsSchemaPromise;
};

const CONDITION_OWNER_FIELDS = [
  "owner_id",
  "owner_name",
  "owner_phone",
  "contract_status",
  "attorney_status",
  "owner_notes",
] as const;

const ALLOWED_CONDITION_HTML_TAGS = new Set([
  "table", "thead", "tbody", "tfoot", "tr", "th", "td",
  "p", "br", "ul", "ol", "li", "strong", "b",
]);

const sanitizeConditionRichText = (raw: any): string => {
  if (raw === null || raw === undefined) return "";
  const input = String(raw);
  if (!input.trim()) return "";
  if (!/<[a-z][\s\S]*>/i.test(input)) return input.trim();

  // Drop dangerous container tags with contents
  let s = input
    .replace(/<!--[\s\S]*?-->/g, "")
    .replace(/<(script|style|head|title|iframe|object|embed|applet|svg|math|noscript|form|select|textarea|button)\b[^>]*>[\s\S]*?<\/\1>/gi, "")
    .replace(/<(script|style|meta|link|iframe|object|embed|img|input|source|video|audio)\b[^>]*\/?>/gi, "");

  // Keep only strictly allowlisted semantic tags and safe numeric colspan/rowspan attributes
  s = s.replace(/<\/?([a-z][a-z0-9:_-]*)\b([^>]*)>/gi, (full, tagRaw, attrsRaw) => {
    const tag = String(tagRaw).toLowerCase();
    const isClosing = full.startsWith("</");
    if (!ALLOWED_CONDITION_HTML_TAGS.has(tag)) return "";
    if (isClosing) return tag === "br" ? "" : `</${tag}>`;
    if (tag === "br") return "<br />";
    if (tag === "td" || tag === "th") {
      const attrs: string[] = [];
      const cs = String(attrsRaw || "").match(/\bcolspan\s*=\s*["']?(\d{1,2})["']?/i);
      const rs = String(attrsRaw || "").match(/\browspan\s*=\s*["']?(\d{1,2})["']?/i);
      if (cs && Number(cs[1]) > 1) attrs.push(`colspan="${Math.min(Number(cs[1]), 20)}"`);
      if (rs && Number(rs[1]) > 1) attrs.push(`rowspan="${Math.min(Number(rs[1]), 20)}"`);
      return `<${tag}${attrs.length ? " " + attrs.join(" ") : ""}>`;
    }
    return `<${tag}>`;
  });

  return s.trim();
};

const resolveConditionAccessScope = async (
  session: SessionPayload | null
): Promise<"pub" | "partner" | "sales"> => {
  if (!session) return "pub";
  if (session.isAdmin || session.permissionLevel === 0 || session.permissionLevel >= 10) {
    return "sales";
  }
  const perm = await loadUserPermissionProfile(session.username, session.isAdmin, session.permissionLevel);
  if (perm.isFullAccess) return "sales";

  const roleId = String(perm.roleId || "").trim().toLowerCase();
  const roleTitle = String(perm.roleTitle || "").trim().toLowerCase();

  const isExternalPartner =
    roleId.includes("partner") ||
    roleId.includes("colleague") ||
    roleId.includes("dealer") ||
    roleId.includes("showroom") ||
    roleTitle.includes("همکار") ||
    roleTitle.includes("نمایشگاه همکار") ||
    roleTitle.includes("واسطه");

  if (isExternalPartner) return "partner";

  const salesRoles = new Set([
    "software-author",
    "management",
    "sales-manager",
    "sales-supervisor",
    "sales-expert",
    "customer-affairs",
  ]);
  if (
    salesRoles.has(roleId) ||
    roleTitle.includes("مدیر کل") ||
    roleTitle.includes("مدیریت") ||
    roleTitle.includes("مدیر فروش") ||
    roleTitle.includes("سرپرست فروش") ||
    roleTitle.includes("کارشناس فروش") ||
    roleTitle.includes("پرسنل فروش") ||
    roleTitle.includes("فروش") ||
    roleTitle.includes("امور مشتریان")
  ) {
    return "sales";
  }

  return "partner";
};

const SETTINGS_COLUMN_DEFS: ReadonlyArray<[string, string]> = [
  ["dealership_name", "VARCHAR(255) NULL"],
  ["company_name", "VARCHAR(255) NULL"],
  ["logo_url", "TEXT NULL"],
  ["activity_area", "VARCHAR(255) NULL"],
  ["address", "TEXT NULL"],
  ["working_hours", "TEXT NULL"],
  ["google_maps_url", "TEXT NULL"],
  ["neshan_maps_url", "TEXT NULL"],
  ["contact_phones", "TEXT NULL"],
  ["mobile_numbers", "TEXT NULL"],
  ["instagram_url", "TEXT NULL"],
  ["youtube_url", "TEXT NULL"],
  ["telegram_channel_url", "TEXT NULL"],
  ["whatsapp_channel_url", "TEXT NULL"],
  ["threads_url", "TEXT NULL"],
  ["competitive_advantages", "TEXT NULL"],
  ["description", "TEXT NULL"],
  ["whatsappApiKey", "TEXT NULL"],
  ["smsApiKey", "TEXT NULL"],
  ["didarApiKey", "TEXT NULL"],
  ["establishment_year", "INT NULL"],
];

const SETTINGS_URL_FIELDS = new Set([
  "logo_url",
  "google_maps_url",
  "neshan_maps_url",
  "instagram_url",
  "youtube_url",
  "telegram_channel_url",
  "whatsapp_channel_url",
  "threads_url",
]);

let settingsSchemaEnsured = false;
let settingsSchemaPromise: Promise<void> | null = null;

const ensureSettingsSchema = async (db: Pool): Promise<void> => {
  if (settingsSchemaEnsured) return;
  if (settingsSchemaPromise) return settingsSchemaPromise;
  settingsSchemaPromise = (async () => {
    try {
      await db.query(`
        CREATE TABLE IF NOT EXISTS \`settings\` (
          \`id\` INT NOT NULL AUTO_INCREMENT,
          \`dealership_name\` VARCHAR(255) NULL,
          \`company_name\` VARCHAR(255) NULL,
          \`logo_url\` TEXT NULL,
          \`activity_area\` VARCHAR(255) NULL,
          \`address\` TEXT NULL,
          \`working_hours\` TEXT NULL,
          \`google_maps_url\` TEXT NULL,
          \`neshan_maps_url\` TEXT NULL,
          \`contact_phones\` TEXT NULL,
          \`mobile_numbers\` TEXT NULL,
          \`instagram_url\` TEXT NULL,
          \`youtube_url\` TEXT NULL,
          \`telegram_channel_url\` TEXT NULL,
          \`whatsapp_channel_url\` TEXT NULL,
          \`threads_url\` TEXT NULL,
          \`competitive_advantages\` TEXT NULL,
          \`description\` TEXT NULL,
          \`whatsappApiKey\` TEXT NULL,
          \`smsApiKey\` TEXT NULL,
          \`didarApiKey\` TEXT NULL,
          \`establishment_year\` INT NULL,
          \`updatedAt\` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
          PRIMARY KEY (\`id\`)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
      `);
    } catch (err: any) {
      console.warn("Settings table create skip:", err?.code || err?.message);
    }

    const actualTable = await resolveActualTableName(db, "settings");
    try {
      const [cols] = await db.execute<RowDataPacket[]>(
        `SELECT COLUMN_NAME FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ?`,
        [actualTable]
      );
      if (cols.length > 0) {
        const existingLower = new Set(cols.map((c) => String(c.COLUMN_NAME).toLowerCase()));
        let addedAny = false;
        for (const [colName, colDef] of SETTINGS_COLUMN_DEFS) {
          if (!existingLower.has(colName.toLowerCase())) {
            try {
              await db.query(`ALTER TABLE \`${actualTable}\` ADD COLUMN \`${colName}\` ${colDef}`);
              addedAny = true;
            } catch (err: any) {
              if (err?.code !== "ER_DUP_FIELDNAME") {
                console.warn(`Settings column add skip (${colName}):`, err?.code || err?.message);
              }
            }
          }
        }
        if (addedAny) {
          tableColumnsCache.delete("settings");
          tableColumnsCache.delete(actualTable);
        }
        settingsSchemaEnsured = true;
      }
    } catch (err: any) {
      console.warn("Settings schema inspection skip:", err?.code || err?.message);
    }
  })().finally(() => {
    settingsSchemaPromise = null;
  });
  return settingsSchemaPromise;
};

const sanitizeSettingsPayload = (
  body: Record<string, any> | undefined | null,
  actualCols: Set<string>
): { ok: boolean; payload: Record<string, any>; allowedCols: string[]; message?: string } => {
  const input = body && typeof body === "object" ? { ...body } : {};
  const actualLower = new Map<string, string>();
  for (const col of actualCols) {
    actualLower.set(col.toLowerCase(), col);
  }
  const allowedCols: string[] = [];
  const payload: Record<string, any> = {};
  for (const col of COLS.settings) {
    const actualCol = actualLower.get(col.toLowerCase());
    if (!actualCol) continue;
    allowedCols.push(actualCol);
    if (!Object.prototype.hasOwnProperty.call(input, col) || input[col] === undefined) {
      continue;
    }
    const rawVal = input[col];
    if (col === "establishment_year") {
      if (rawVal === null || String(rawVal).trim() === "") {
        payload[actualCol] = null;
      } else {
        const num = Number(rawVal);
        if (!Number.isFinite(num) || num < 1200 || num > 2500) {
          return { ok: false, payload: {}, allowedCols: [], message: "سال تاسیس باید عددی معتبر باشد." };
        }
        payload[actualCol] = Math.round(num);
      }
      continue;
    }
    if (SETTINGS_URL_FIELDS.has(col) && rawVal !== null && String(rawVal).trim() !== "") {
      const strUrl = String(rawVal).trim();
      try {
        const parsed = new URL(strUrl);
        if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
          return { ok: false, payload: {}, allowedCols: [], message: `آدرس واردشده برای فیلد «${col}» باید با http:// یا https:// شروع شود.` };
        }
        payload[actualCol] = strUrl;
      } catch {
        return { ok: false, payload: {}, allowedCols: [], message: `آدرس واردشده برای فیلد «${col}» نامعتبر است.` };
      }
      continue;
    }
    payload[actualCol] = rawVal === null ? null : String(rawVal);
  }
  return { ok: true, payload, allowedCols };
};

// Case-insensitive table name cache (fixes Linux MySQL lower_case_table_names=0 errors)
let actualTableNamesCache: Map<string, string> | null = null;
let actualTableNamesTs = 0;
const TABLE_CACHE_TTL_MS = 5 * 60 * 1000;

export const resolveActualTableName = async (db: Pool, requested: string): Promise<string> => {
  const now = Date.now();
  if (!actualTableNamesCache || now - actualTableNamesTs > TABLE_CACHE_TTL_MS) {
    try {
      const [rows] = await db.query<RowDataPacket[]>("SHOW TABLES");
      const map = new Map<string, string>();
      for (const r of rows) {
        const val = Object.values(r)[0];
        if (val) {
          const name = String(val);
          map.set(name.toLowerCase(), name);
        }
      }
      actualTableNamesCache = map;
      actualTableNamesTs = now;
    } catch {
      return requested;
    }
  }
  return actualTableNamesCache.get(requested.toLowerCase()) || requested;
};

// Lazy signing key so .env loaded in server.ts is always respected (never hardcoded)
let ephemeralFallbackSecret = "";
const getSessionSecret = (): string => {
  const fromEnv = String(process.env.SESSION_SECRET || "").trim();
  if (fromEnv) return fromEnv;
  if (!ephemeralFallbackSecret) {
    ephemeralFallbackSecret = crypto.randomBytes(32).toString("hex");
  }
  return ephemeralFallbackSecret;
};
const TOKEN_TTL_MS = 7 * 24 * 60 * 60 * 1000;

let pool: Pool | null = null;
let poolKey = "";

const stripWrappingQuotes = (val: string): string => {
  const s = String(val || "").trim();
  if (
    (s.startsWith('"') && s.endsWith('"') && s.length >= 2) ||
    (s.startsWith("'") && s.endsWith("'") && s.length >= 2)
  ) {
    return s.slice(1, -1).trim();
  }
  return s;
};

const getDbUri = (): string => {
  let raw = stripWrappingQuotes(
    String(
      process.env.DATABASE_URL ||
        process.env.MYSQL_URL ||
        process.env.MYSQL_CONNECTION_STRING ||
        ""
    )
  );
  if (/^(DATABASE_URL|MYSQL_URL)=/i.test(raw)) {
    raw = stripWrappingQuotes(raw.replace(/^(DATABASE_URL|MYSQL_URL)=/i, ""));
  }
  if (/^mariadb:\/\//i.test(raw)) {
    raw = raw.replace(/^mariadb:\/\//i, "mysql://");
  }
  return raw;
};

const getDiscreteMysqlConfig = (): {
  host: string;
  port: number;
  user: string;
  password: string;
  database: string;
} | null => {
  const host = stripWrappingQuotes(String(process.env.MYSQL_HOST || process.env.DB_HOST || ""));
  const user = stripWrappingQuotes(String(process.env.MYSQL_USER || process.env.DB_USER || ""));
  const database = stripWrappingQuotes(
    String(process.env.MYSQL_DATABASE || process.env.DB_NAME || process.env.DB_DATABASE || "")
  );
  if (!host || !user || !database) return null;
  const portRaw = Number(process.env.MYSQL_PORT || process.env.DB_PORT || 3306);
  const password = stripWrappingQuotes(
    String(process.env.MYSQL_PASSWORD ?? process.env.DB_PASSWORD ?? "")
  );
  return {
    host,
    port: Number.isFinite(portRaw) && portRaw > 0 ? Math.floor(portRaw) : 3306,
    user,
    password,
    database,
  };
};

type PoolAuthMode = "tls" | "plain-apkr";

const getExplicitSslEnv = (): "enable" | "disable" | null => {
  const envSsl = String(process.env.MYSQL_SSL || process.env.DB_SSL || "").trim().toLowerCase();
  if (["false", "0", "disable", "disabled", "off"].includes(envSsl)) return "disable";
  if (["true", "1", "require", "required", "on"].includes(envSsl)) return "enable";
  return null;
};

const getExplicitPublicKeyRetrievalEnv = (): boolean | null => {
  const envFlag = String(
    process.env.MYSQL_ALLOW_PUBLIC_KEY_RETRIEVAL || process.env.DB_ALLOW_PUBLIC_KEY_RETRIEVAL || ""
  )
    .trim()
    .toLowerCase();
  if (envFlag === "true" || envFlag === "1") return true;
  if (envFlag === "false" || envFlag === "0") return false;
  return null;
};

const isAuthOrSslRetryableError = (err: any): boolean => {
  const code = String(err?.code || err?.errno || "");
  if (code === "PUBLIC_KEY_RETRIEVAL_NOT_ALLOWED" || code === "HANDSHAKE_NO_SSL_SUPPORT") {
    return true;
  }
  if (code.startsWith("ERR_SSL_") || code === "ER_SSL_CONNECTION_ERROR") {
    return true;
  }
  const msg = String(err?.message || "");
  return /PUBLIC_KEY_RETRIEVAL_NOT_ALLOWED|does not support SSL|server public key/i.test(msg);
};

// Tracks active auth mode per connection key so TLS-first is preserved and fallback is sticky
const activeAuthModeByKey = new Map<string, PoolAuthMode>();

const getCurrentPoolKey = (): string => {
  const uri = getDbUri();
  if (uri) return `uri:${uri}`;
  const d = getDiscreteMysqlConfig();
  return d ? `disc:${d.host}:${d.port}:${d.user}:${d.database}` : "";
};

const getPreferredInitialMode = (key: string): PoolAuthMode => {
  const cached = activeAuthModeByKey.get(key);
  if (cached) return cached;
  // Always prefer encrypted TLS first unless explicitly disabled via MYSQL_SSL=false
  if (getExplicitSslEnv() === "disable") return "plain-apkr";
  return "tls";
};

export const isMysqlConfigured = (): boolean =>
  Boolean(getDbUri() || getDiscreteMysqlConfig());

const parseSafeUriOptions = (uri: string): Record<string, any> => {
  try {
    const parsed = new URL(uri);
    const out: Record<string, any> = {
      host: decodeURIComponent(
        parsed.hostname.startsWith("[") ? parsed.hostname.slice(1, -1) : parsed.hostname
      ),
      port: parsed.port ? parseInt(parsed.port, 10) : 3306,
      database: decodeURIComponent(parsed.pathname.replace(/^\/+/, "")),
      user: decodeURIComponent(parsed.username),
      password: decodeURIComponent(parsed.password),
    };
    // Preserve only non-conflicting safe params; never let ?ssl=false or ?ssl-mode=DISABLED break auth
    for (const [k, v] of parsed.searchParams) {
      if (/^(ssl|ssl-mode|sslmode|allowpublickeyretrieval|serverpublickey)$/i.test(k)) continue;
      if (k in out) continue;
      out[k] = v;
    }
    return out;
  } catch {
    const cleanUri = uri
      .replace(/([?&])(ssl-mode|sslmode|ssl|allowPublicKeyRetrieval)=[^&]*&?/gi, "$1")
      .replace(/\?&/, "?")
      .replace(/[?&]$/, "");
    return { uri: cleanUri };
  }
};

const buildPool = (
  mode: PoolAuthMode,
  uri: string,
  discrete: ReturnType<typeof getDiscreteMysqlConfig>
): Pool => {
  const rejectUnauthorized =
    String(process.env.MYSQL_SSL_REJECT_UNAUTHORIZED || "false").toLowerCase() === "true";
  const serverPublicKey = String(process.env.MYSQL_SERVER_PUBLIC_KEY || "").trim() || undefined;
  const explicitApkr = getExplicitPublicKeyRetrievalEnv();
  const useSsl = mode === "tls";
  // When TLS is unavailable/disabled, allow RSA public-key retrieval automatically unless explicitly forbidden
  const allowPublicKeyRetrieval =
    !useSsl && !serverPublicKey && explicitApkr !== false;

  const rawPoolSize = Number(process.env.MYSQL_POOL_SIZE || 5);
  const connectionLimit = Number.isFinite(rawPoolSize)
    ? Math.max(2, Math.min(15, Math.floor(rawPoolSize)))
    : 5;

  const commonOpts = {
    connectionLimit,
    maxIdle: Math.min(3, connectionLimit),
    idleTimeout: 20000,
    queueLimit: 200,
    waitForConnections: true,
    connectTimeout: 20000,
    charset: "utf8mb4",
    timezone: "Z",
    enableKeepAlive: true,
    keepAliveInitialDelay: 5000,
    ssl: useSsl ? { rejectUnauthorized } : undefined,
    allowPublicKeyRetrieval,
    ...(serverPublicKey ? { serverPublicKey } : {}),
  };

  if (uri) {
    return mysql.createPool({
      ...parseSafeUriOptions(uri),
      ...commonOpts,
    });
  }
  return mysql.createPool({
    host: discrete!.host,
    port: discrete!.port,
    user: discrete!.user,
    password: discrete!.password,
    database: discrete!.database,
    ...commonOpts,
  });
};

const schedulePoolClose = (oldPool: Pool | null | undefined, delayMs = 12_000) => {
  if (!oldPool) return;
  const timer = setTimeout(() => {
    oldPool.end().catch(() => {});
  }, delayMs);
  if (typeof (timer as any).unref === "function") {
    (timer as any).unref();
  }
};

const rotatePoolAuthMode = (err: any): boolean => {
  const key = poolKey || getCurrentPoolKey();
  if (!key) return false;
  const current = activeAuthModeByKey.get(key) || getPreferredInitialMode(key);
  const code = extractMysqlErrorCode(err);
  let nextMode: PoolAuthMode | null = null;

  if (code === "PUBLIC_KEY_RETRIEVAL_NOT_ALLOWED") {
    // If we weren't on TLS yet, try TLS first; otherwise switch to plain + allowPublicKeyRetrieval
    nextMode = current === "tls" ? "plain-apkr" : "tls";
  } else if (
    code === "HANDSHAKE_NO_SSL_SUPPORT" ||
    code.startsWith("ERR_SSL_") ||
    code === "ER_SSL_CONNECTION_ERROR"
  ) {
    if (current === "tls") nextMode = "plain-apkr";
  }

  if (!nextMode) return false;
  activeAuthModeByKey.set(key, nextMode);
  const oldPool = pool;
  pool = null;
  poolKey = "";
  schedulePoolClose(oldPool);
  console.warn(`MySQL pool switched auth mode: ${current} -> ${nextMode} (reason: ${code || "auth"})`);
  return true;
};

export const getPool = (): Pool => {
  const uri = getDbUri();
  const discrete = !uri ? getDiscreteMysqlConfig() : null;
  if (!uri && !discrete) {
    throw new Error("DATABASE_URL is not configured");
  }

  const key = uri
    ? `uri:${uri}`
    : `disc:${discrete!.host}:${discrete!.port}:${discrete!.user}:${discrete!.database}`;
  const desiredMode = getPreferredInitialMode(key);
  const fullPoolKey = `${key}|${desiredMode}`;

  if (!pool || poolKey !== fullPoolKey) {
    const oldPool = pool;
    pool = buildPool(desiredMode, uri, discrete);
    poolKey = fullPoolKey;
    activeAuthModeByKey.set(key, desiredMode);
    actualTableNamesCache = null;
    tableColumnsCache.clear();
    schedulePoolClose(oldPool);
  }
  return pool;
};

let lastPoolRecycleAt = 0;
const recyclePoolIfSame = (failedPool: Pool | null) => {
  const now = Date.now();
  // Debounce so concurrent failing requests do not thrash the pool
  if (now - lastPoolRecycleAt < 3000) return;
  if (!pool || (failedPool && pool !== failedPool)) return;
  lastPoolRecycleAt = now;
  const oldPool = pool;
  pool = null;
  poolKey = "";
  // Drain gracefully so sibling in-flight queries do not throw "Pool is closed."
  schedulePoolClose(oldPool);
};

const runWithAuthFallback = async <T>(fn: (db: Pool) => Promise<T>): Promise<T> => {
  const attempts: PoolAuthMode[] = [];
  for (let i = 0; i < 3; i++) {
    const key = getCurrentPoolKey();
    const mode = key ? getPreferredInitialMode(key) : "tls";
    attempts.push(mode);
    try {
      return await fn(getPool());
    } catch (err: any) {
      if (!isAuthOrSslRetryableError(err) || i === 2) throw err;
      const code = extractMysqlErrorCode(err);
      const nextMode: PoolAuthMode | null =
        code === "PUBLIC_KEY_RETRIEVAL_NOT_ALLOWED"
          ? mode === "tls"
            ? "plain-apkr"
            : attempts.includes("tls")
              ? "plain-apkr"
              : "tls"
          : mode === "tls"
            ? "plain-apkr"
            : null;
      if (!nextMode || !key) throw err;
      if (nextMode === mode && i > 0) throw err;
      activeAuthModeByKey.set(key, nextMode);
      const oldPool = pool;
      pool = null;
      poolKey = "";
      schedulePoolClose(oldPool);
    }
  }
  return fn(getPool());
};

const classifyMysqlError = (err: any): { code: string; message: string } => {
  const code = extractMysqlErrorCode(err);
  if (code === "POOL_CLOSED") {
    return { code, message: "ارتباط با استخر دیتابیس موقتاً در حال بازتنظیم است؛ لطفاً لحظه‌ای دیگر تلاش کنید." };
  }
  if (code === "ERR_INVALID_URL" || code === "ER_PARSE_ERROR") {
    return { code, message: "فرمت رشته اتصال دیتابیس (DATABASE_URL) نامعتبر است." };
  }
  if (code === "ER_ACCESS_DENIED_ERROR" || code === "1045") {
    return { code: "ER_ACCESS_DENIED_ERROR", message: "نام کاربری یا رمز عبور دیتابیس اشتباه است." };
  }
  if (code === "ER_BAD_DB_ERROR" || code === "1049") {
    return { code: "ER_BAD_DB_ERROR", message: "نام دیتابیس مشخص‌شده در سرور MySQL یافت نشد." };
  }
  if (code === "ECONNREFUSED") {
    return { code, message: "اتصال به سرور MySQL رد شد (سرور در دسترس نیست یا پورت بسته است)." };
  }
  if (code === "ETIMEDOUT" || code === "EHOSTUNREACH" || code === "ENETUNREACH") {
    return { code, message: "ارتباط شبکه با سرور MySQL دچار وقفه زمانی (Timeout) شد." };
  }
  if (code === "ENOTFOUND" || code === "EAI_AGAIN") {
    return { code, message: "نام دامنه یا آدرس سرور MySQL قابل شناسایی (DNS) نیست." };
  }
  if (code === "ER_CON_COUNT_ERROR" || code === "1040") {
    return { code: "ER_CON_COUNT_ERROR", message: "تعداد اتصالات همزمان به سرور MySQL به سقف مجاز رسیده است." };
  }
  if (code === "PROTOCOL_CONNECTION_LOST" || code === "ECONNRESET") {
    return { code, message: "ارتباط با سرور MySQL قطع شد." };
  }
  if (code === "ER_NO_SUCH_TABLE" || code === "1146") {
    return { code: "ER_NO_SUCH_TABLE", message: "جدول موردنظر در دیتابیس یافت نشد." };
  }
  if (code === "ER_BAD_FIELD_ERROR" || code === "1054") {
    return { code: "ER_BAD_FIELD_ERROR", message: "ستون موردنظر در ساختار جدول دیتابیس یافت نشد." };
  }
  if (code === "PUBLIC_KEY_RETRIEVAL_NOT_ALLOWED") {
    return {
      code,
      message:
        "در حال بازتنظیم اتصال امن دیتابیس MySQL؛ لطفاً چند لحظه دیگر مجدداً تلاش کنید.",
    };
  }
  if (code === "HANDSHAKE_NO_SSL_SUPPORT") {
    return {
      code,
      message:
        "سرور MySQL از SSL/TLS پشتیبانی نمی‌کند و اتصال خودکار جایگزین فعال نشد.",
    };
  }
  if (code === "ER_NOT_SUPPORTED_AUTH_MODE" || code === "1251") {
    return { code: "ER_NOT_SUPPORTED_AUTH_MODE", message: "روش احراز هویت سرور MySQL نیاز به به‌روزرسانی دارد." };
  }
  return { code, message: "خطا در برقراری ارتباط با دیتابیس MySQL." };
};

export const checkMysqlHealth = async (): Promise<{
  configured: boolean;
  connected: boolean;
  tablesCount?: number;
  errorCode?: string;
  errorMessage?: string;
}> => {
  if (!isMysqlConfigured()) {
    return {
      configured: false,
      connected: false,
      errorCode: "DATABASE_URL_MISSING",
      errorMessage: "متغیر محیطی DATABASE_URL تنظیم نشده است.",
    };
  }
  try {
    const rows = await runWithAuthFallback(async (db) => {
      const [res] = await db.query<RowDataPacket[]>("SHOW TABLES");
      return res;
    });
    return { configured: true, connected: true, tablesCount: rows.length };
  } catch (err: any) {
    const info = classifyMysqlError(err);
    console.error("MySQL health check failed:", info.code);
    return {
      configured: true,
      connected: false,
      errorCode: info.code,
      errorMessage: info.message,
    };
  }
};

// ---------------- Session Tokens & Auth Helpers ----------------

export interface SessionPayload {
  id: number;
  username: string;
  fullName: string;
  isAdmin: boolean;
  permissionLevel: number;
  exp: number;
}

const b64url = (input: string | Buffer): string =>
  Buffer.from(input)
    .toString("base64")
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");

const fromB64url = (input: string): string => {
  const padded = input.replace(/-/g, "+").replace(/_/g, "/");
  return Buffer.from(padded, "base64").toString("utf8");
};

const signToken = (payload: Omit<SessionPayload, "exp">): string => {
  const body = b64url(JSON.stringify({ ...payload, exp: Date.now() + TOKEN_TTL_MS }));
  const sig = b64url(crypto.createHmac("sha256", getSessionSecret()).update(body).digest());
  return `${body}.${sig}`;
};

const verifyToken = (token: string): SessionPayload | null => {
  if (!token || !token.includes(".")) return null;
  const parts = token.split(".");
  if (parts.length !== 2) return null;
  const [body, sig] = parts;
  const expected = b64url(crypto.createHmac("sha256", getSessionSecret()).update(body).digest());
  const a = Buffer.from(sig);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  try {
    const parsed = JSON.parse(fromB64url(body)) as SessionPayload;
    if (!parsed || typeof parsed.id !== "number" || typeof parsed.exp !== "number") return null;
    if (Date.now() > parsed.exp) return null;
    return parsed;
  } catch {
    return null;
  }
};

export const extractSession = (req: express.Request): SessionPayload | null => {
  const auth = String(req.headers.authorization || "");
  if (!auth.toLowerCase().startsWith("bearer ")) return null;
  return verifyToken(auth.slice(7).trim());
};

const sha256Hex = (value: string): string =>
  crypto.createHash("sha256").update(value, "utf8").digest("hex");

const verifySha256Match = (inputPassword: string, storedHash: string): boolean => {
  const stored = String(storedHash || "").trim().toLowerCase();
  if (!stored) return false;
  const candidate = String(inputPassword || "").trim();
  const isAlreadySha256 = /^[a-f0-9]{64}$/i.test(candidate);
  const candidateHash = isAlreadySha256 ? candidate.toLowerCase() : sha256Hex(candidate);

  const bufA = Buffer.from(candidateHash, "utf8");
  const bufB = Buffer.from(stored, "utf8");
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
};

// ---------------- Generic Safe SQL Helpers ----------------

const safeJsonParse = (val: unknown, fallback: any = null): any => {
  if (val === null || val === undefined) return fallback;
  if (typeof val === "object") return val;
  let current: any = val;
  for (let i = 0; i < 2; i++) {
    if (typeof current !== "string") break;
    const trimmed = current.trim();
    if (!trimmed) return fallback;
    try {
      current = JSON.parse(trimmed);
    } catch {
      return i === 0 ? val : current;
    }
  }
  return current;
};

type SqlValue = string | number | boolean | Buffer | Date | null;

const toMysqlValue = (val: unknown): SqlValue => {
  if (val === undefined || val === null) return null;
  if (typeof val === "boolean") return val ? 1 : 0;
  if (typeof val === "number") return Number.isFinite(val) ? val : null;
  if (typeof val === "string") return val;
  if (val instanceof Date || Buffer.isBuffer(val)) return val;
  if (Array.isArray(val) || typeof val === "object") return JSON.stringify(val);
  return String(val);
};

const pickAllowed = (
  body: Record<string, any> | undefined | null,
  allowedCols: readonly string[]
): Record<string, SqlValue> => {
  const out: Record<string, SqlValue> = {};
  if (!body || typeof body !== "object") return out;
  for (const col of allowedCols) {
    if (Object.prototype.hasOwnProperty.call(body, col) && body[col] !== undefined) {
      out[col] = toMysqlValue(body[col]);
    }
  }
  return out;
};

const parseIdParam = (req: express.Request): string | number | null => {
  const raw = req.params.id ?? req.query.id ?? req.body?.id;
  if (raw === undefined || raw === null || String(raw).trim() === "") return null;
  return String(raw).trim();
};

const getPositiveLimit = (raw: unknown, defaultLimit: number, maxLimit: number): number => {
  const str = String(raw ?? "").trim().toLowerCase();
  if (str === "all") return maxLimit;
  const n = Number(str);
  if (!Number.isFinite(n) || n <= 0) return defaultLimit;
  return Math.min(Math.floor(n), maxLimit);
};

export const isFullAccessUserRow = (user: Record<string, any>): boolean => {
  const isAdm = user.isAdmin === 1 || user.isAdmin === true || String(user.isAdmin) === "1";
  if (isAdm) return true;
  const pl = Number(user.permission_level);
  return Number.isFinite(pl) && (pl === 0 || pl >= 10);
};

const isRoleOrResetPermRow = (row: RowDataPacket): boolean => {
  const u = String(row.username || "");
  if (u.startsWith("__ROLE__:") || u.startsWith("__PWD_RESET__:")) return true;
  if (row.isRoleDefinition === 1 || row.isRoleDefinition === true || String(row.isRoleDefinition) === "1") return true;
  if (row.isPasswordResetRequest === 1 || row.isPasswordResetRequest === true) return true;
  return false;
};

export const loadUserPermissionProfile = async (
  username: string,
  isAdminFlag: boolean,
  legacyPermLevel: number
): Promise<{
  isFullAccess: boolean;
  roleId: string;
  roleTitle: string;
  userLevel: number;
  permissions: Array<{ module: string; actions: string[] }>;
}> => {
  const db = getPool();
  const fullByLegacy = isAdminFlag || legacyPermLevel === 0 || legacyPermLevel >= 10;
  let record: RowDataPacket | undefined;
  try {
    const permTable = await resolveActualTableName(db, "permissions");
    const [rows] = await db.execute<RowDataPacket[]>(
      `SELECT username, roleId, roleTitle, level, isRoleDefinition, permissions FROM \`${permTable}\` WHERE LOWER(username) = LOWER(?) LIMIT 10`,
      [username]
    );
    record = rows.find((r) => !isRoleOrResetPermRow(r));
  } catch (err: any) {
    // Missing permissions table or partial columns must never block login with 500
    console.warn("Permission profile fallback:", err?.code || err?.message);
    record = undefined;
  }
  const parsedLevel = record && record.level !== null && record.level !== undefined && record.level !== ""
    ? Number(record.level)
    : undefined;
  const userLevel =
    parsedLevel !== undefined && Number.isFinite(parsedLevel)
      ? parsedLevel
      : fullByLegacy
        ? 10
        : 4;
  const isFullAccess = fullByLegacy || userLevel >= 10;
  const rawPerms = record ? safeJsonParse(record.permissions, []) : [];
  const permissions = Array.isArray(rawPerms) ? rawPerms : [];
  return {
    isFullAccess,
    roleId: String(record?.roleId || (isFullAccess ? "management" : "sales-expert")),
    roleTitle: String(record?.roleTitle || (isFullAccess ? "مدیریت (دسترسی کامل)" : "کارشناس فروش")),
    userLevel,
    permissions: isFullAccess ? [] : permissions,
  };
};

// Table-name-validated CRUD helpers (identifiers come strictly from code constants)
export const insertRow = async (
  table: string,
  allowedCols: readonly string[],
  body: Record<string, any>,
  actor?: AuditActor
): Promise<{ insertId: number; row: Record<string, any> }> => {
  const db = getPool();
  const data = pickAllowed(body, allowedCols);
  if (actor) {
    const existingCols = await getTableColumns(table);
    if (existingCols.has("created_by") && !data.created_by) data.created_by = actor.username;
    if (existingCols.has("created_by_name") && !data.created_by_name) data.created_by_name = actor.fullName || actor.username;
    if (existingCols.has("updated_by")) data.updated_by = actor.username;
    if (existingCols.has("updated_by_name")) data.updated_by_name = actor.fullName || actor.username;
  }
  const cols = Object.keys(data);
  if (cols.length === 0) {
    throw new Error("هیچ فیلد معتبری برای ثبت ارسال نشده است.");
  }
  const placeholders = cols.map(() => "?").join(", ");
  const colList = cols.map((c) => `\`${c}\``).join(", ");
  const values: SqlValue[] = cols.map((c) => data[c]);
  const [result] = await db.execute<ResultSetHeader>(
    `INSERT INTO \`${table}\` (${colList}) VALUES (${placeholders})`,
    values
  );
  return { insertId: result.insertId, row: { ...data, id: result.insertId || data.id } };
};

export const updateRowById = async (
  table: string,
  pkCol: string,
  idVal: string | number,
  allowedCols: readonly string[],
  body: Record<string, any>,
  actor?: AuditActor
): Promise<number> => {
  const db = getPool();
  const data = pickAllowed(body, allowedCols);
  delete data[pkCol];
  // Never overwrite original creator on update
  delete data.created_by;
  delete data.created_by_name;
  if (actor) {
    const existingCols = await getTableColumns(table);
    if (existingCols.has("updated_by")) data.updated_by = actor.username;
    if (existingCols.has("updated_by_name")) data.updated_by_name = actor.fullName || actor.username;
  }
  const cols = Object.keys(data);
  if (cols.length === 0) return 0;
  const setClause = cols.map((c) => `\`${c}\` = ?`).join(", ");
  const values: SqlValue[] = [...cols.map((c) => data[c]), idVal];
  const [result] = await db.execute<ResultSetHeader>(
    `UPDATE \`${table}\` SET ${setClause} WHERE \`${pkCol}\` = ?`,
    values
  );
  return result.affectedRows;
};

export const deleteRowById = async (
  table: string,
  pkCol: string,
  idVal: string | number
): Promise<number> => {
  const db = getPool();
  const [result] = await db.execute<ResultSetHeader>(
    `DELETE FROM \`${table}\` WHERE \`${pkCol}\` = ?`,
    [idVal]
  );
  return result.affectedRows;
};

// ---------------- Column Allowlists (verified via DESCRIBE) ----------------

const COLS = {
  settings: [
    "dealership_name",
    "company_name",
    "logo_url",
    "activity_area",
    "address",
    "working_hours",
    "google_maps_url",
    "neshan_maps_url",
    "contact_phones",
    "mobile_numbers",
    "instagram_url",
    "youtube_url",
    "telegram_channel_url",
    "whatsapp_channel_url",
    "threads_url",
    "competitive_advantages",
    "description",
    "whatsappApiKey",
    "smsApiKey",
    "didarApiKey",
    "establishment_year",
  ],
  cars: [
    "name",
    "brand",
    "technical_specs",
    "comfort_features",
    "main_image_url",
    "front_image_url",
    "side_image_url",
    "rear_image_url",
    "dashboard_image_url",
    "interior_image_1_url",
    "interior_image_2_url",
    "descriptions",
  ],
  conditions: [
    "status",
    "car_model",
    "model",
    "sale_type",
    "pay_type",
    "colors",
    "indeed_status",
    "delivery_time",
    "initial_deposit",
    "descriptions",
    "partner_notes",
    "rowNumber",
    "stock_quantity",
    "is_public",
    "owner_id",
    "owner_name",
    "owner_phone",
    "contract_status",
    "attorney_status",
    "owner_notes",
    "expert_report_id",
    "expert_report_title",
    "created_by",
    "created_by_name",
    "updated_by",
    "updated_by_name",
  ],
  contacts: [
    "CarModel",
    "FullName",
    "Number",
    "Province",
    "City",
    "Decription",
    "IP",
    "RegisterTime",
    "reference",
    "LastAction",
    "crmIsSend",
    "crmPerson",
    "crmDate",
    "leadStatus",
    "lastEditedBy",
    "total_calls",
    "successful_calls",
    "last_successful_call",
  ],
  usersAuthEditable: [
    "full_name",
    "whatsapp_apikey",
    "permission_level",
    "isAdmin",
    "mobile",
    "email",
    "mbti",
    "description",
    "birth_date",
  ],
  usersAuthProfileOnly: [
    "full_name",
    "whatsapp_apikey",
    "mobile",
    "email",
    "mbti",
    "description",
    "birth_date",
  ],
  zeroCarDelivery: [
    "status",
    "customerName",
    "phoneNumber",
    "carModel",
    "color",
    "chassisNumber",
    "plateNumber",
    "contractNumber",
    "documentNumber",
    "documentDate",
    "arrivalDateTime",
    "contactDateTime",
    "deliveryDateTime",
    "secondOwnerName",
    "verificationNotes",
    "deliveryNotes",
    "installedOptions",
  ],
  carOrders: [
    "buyerName",
    "buyerNationalId",
    "buyerPhone",
    "buyerCity",
    "buyerAddress",
    "buyerPostalCode",
    "carName",
    "conditionId",
    "conditionSummary",
    "selectedColor",
    "proposedPrice",
    "finalPrice",
    "userNotes",
    "adminNotes",
    "deliveryDeadline",
    "trackingCode",
    "status",
    "createdBy",
    "carExperts",
    "expertIds",
    "deduct_from_stock",
  ],
  anouncement: [
    "title",
    "content",
    "htmlContent",
    "category",
    "isUrgent",
    "author",
    "createdBy",
    "tags",
    "targetAudience",
    "targetRoles",
    "minPermissionLevel",
    "isFromEmail",
    "emailMetadata",
  ],
  correctiveActions: [
    "title",
    "description",
    "responsiblePerson",
    "verifierPerson",
    "dueDate",
    "isCompleted",
    "executionDate",
    "executedAt",
    "registrationDate",
    "registrationTime",
    "priority",
    "department",
    "status",
    "effectiveness",
    "registeredBy",
    "rootCause",
    "actionPlan",
    "resourcesRequired",
    "executionNotes",
  ],
  requests: [
    "type",
    "status",
    "requesterName",
    "startDate",
    "hours",
    "startTime",
    "endTime",
    "hourlyCategory",
    "endDate",
    "reason",
  ],
  overtime: ["hours", "status", "requesterName", "date", "reason"],
  salaryAdvance: ["amount", "status", "requesterName", "reason", "notes", "targetDate"],
  meetings: ["title", "date", "attendees", "decisions", "category", "is_private", "allowed_usernames", "external_attendees", "created_by", "created_by_name"],
  messages: ["subject", "message", "isRead"],
  permissions: [
    "id",
    "username",
    "roleId",
    "name",
    "roleTitle",
    "code",
    "roleCode",
    "description",
    "level",
    "color",
    "isSystem",
    "isRoleDefinition",
    "permissions",
    "department",
    "parentRoleId",
  ],
  crmMeetings: [
    "customer_id",
    "agent_id",
    "agent_name",
    "meeting_stage",
    "meeting_date",
    "meeting_time",
    "location",
    "result_notes",
  ],
  customerJournal: ["userId", "content", "author"],
  collabList: [
    "name",
    "address",
    "phone",
    "contact_name",
    "contact_phone",
    "introducer",
    "product_basket",
    "status",
    "description",
  ],
  collabInventory: [
    "car_name",
    "brand",
    "model",
    "year",
    "color",
    "body_status",
    "inspection_status",
    "showroom_name",
    "showroom_id",
    "price",
    "mileage",
    "description",
  ],
  storageCenter: [
    "id",
    "name",
    "category",
    "quantity",
    "unit",
    "minStock",
    "location",
    "unitPrice",
    "totalValue",
    "lastRestockDate",
    "description",
    "transactionType",
    "transactionQuantity",
    "transactionReason",
    "transactionReceiverOrSource",
    "supplier",
    "date",
    "operator",
    "reason",
    "receiverOrSource",
    "action",
  ],
  storageTransactions: [
    "id",
    "itemId",
    "itemName",
    "category",
    "unit",
    "location",
    "type",
    "quantity",
    "transactionQuantity",
    "previousStock",
    "newStock",
    "date",
    "referenceNumber",
    "sourceOrDestination",
    "receiverOrSource",
    "reason",
    "unitPrice",
    "totalPrice",
    "operator",
    "notes",
  ],
  adCampaigns: ["status", "title", "platform", "budget", "spent", "impressions", "leads", "notes", "startDate"],
  advertisements: [
    "title",
    "campaign_date",
    "start_time",
    "author_name",
    "ig_total_followers",
    "ig_story_views",
    "ig_story_replies",
    "ig_story_notes",
    "ig_reels_views",
    "ig_reels_notes",
    "ig_channel_members",
    "ig_channel_notes",
    "telegram_members",
    "telegram_new_members",
    "telegram_notes",
    "bale_members",
    "bale_notes",
    "whatsapp_members",
    "whatsapp_notes",
    "threads_members",
    "threads_notes",
    "sms_sent_count",
    "sms_database_total",
    "sms_target_audience",
    "sms_notes",
    "call_center_inbound",
    "call_center_notes",
    "website_status",
    "sales_team_coordination",
    "total_views",
    "total_leads_calls",
    "executive_summary",
    "attachments",
    "status",
  ],
} as const;

const PUBLIC_SETTINGS_FIELDS = [
  "id",
  "dealership_name",
  "company_name",
  "logo_url",
  "activity_area",
  "address",
  "working_hours",
  "google_maps_url",
  "neshan_maps_url",
  "contact_phones",
  "mobile_numbers",
  "instagram_url",
  "youtube_url",
  "telegram_channel_url",
  "whatsapp_channel_url",
  "threads_url",
  "competitive_advantages",
  "description",
  "establishment_year",
  "updatedAt",
];

// Simple in-memory cache for latest price quotes so repeated page loads avoid re-querying 211k rows
let cachedLatestQuotes: { ts: number; rows: RowDataPacket[] } | null = null;
const QUOTES_CACHE_TTL_MS = 3 * 60 * 1000;

export const createMysqlApiRouter = (): express.Router => {
  const router = express.Router();

  const CONNECTION_ERROR_CODES = new Set([
    "ECONNREFUSED",
    "ETIMEDOUT",
    "ENOTFOUND",
    "EAI_AGAIN",
    "EHOSTUNREACH",
    "ENETUNREACH",
    "PROTOCOL_CONNECTION_LOST",
    "ECONNRESET",
    "ER_ACCESS_DENIED_ERROR",
    "ER_BAD_DB_ERROR",
    "ER_CON_COUNT_ERROR",
    "ERR_INVALID_URL",
    "POOL_CLOSED",
    "PUBLIC_KEY_RETRIEVAL_NOT_ALLOWED",
    "HANDSHAKE_NO_SSL_SUPPORT",
    "1040",
    "1045",
    "1049",
  ]);

  const asyncHandler =
    (fn: (req: express.Request, res: express.Response) => Promise<any>) =>
    (req: express.Request, res: express.Response) => {
      const execute = async (authRetryLeft: number, netRetryCount: number): Promise<void> => {
        const poolSnapshot = pool;
        try {
          await fn(req, res);
        } catch (err: any) {
          if (authRetryLeft > 0 && !res.headersSent && isAuthOrSslRetryableError(err)) {
            if (rotatePoolAuthMode(err)) {
              return execute(authRetryLeft - 1, netRetryCount);
            }
          }
          const maxTransientRetries = req.method === "GET" || req.method === "HEAD" ? 4 : 3;
          if (netRetryCount < maxTransientRetries && !res.headersSent && isTransientConnectionError(err)) {
            const code = extractMysqlErrorCode(err);
            // Only replace the pool on pool-level fatal states; mysql2 handles single dropped sockets automatically
            if (
              code === "POOL_CLOSED" ||
              code === "PROTOCOL_ENQUEUE_AFTER_FATAL_ERROR" ||
              code === "PROTOCOL_ENQUEUE_AFTER_QUIT"
            ) {
              recyclePoolIfSame(poolSnapshot);
            }
            const baseDelays = [450, 1100, 2200, 3500];
            const jitter = Math.floor(Math.random() * 260);
            await sleepMs((baseDelays[netRetryCount] ?? 3500) + jitter);
            return execute(authRetryLeft, netRetryCount + 1);
          }
          const info = classifyMysqlError(err);
          if (info.code === "UNKNOWN") {
            console.error("MySQL API error:", req.path, info.code, String(err?.message || "").slice(0, 160));
          } else {
            console.error("MySQL API error:", req.path, info.code);
          }
          if (!res.headersSent) {
            const status = CONNECTION_ERROR_CODES.has(info.code) ? 503 : 500;
            res.status(status).json({
              error: info.message,
              message: info.message,
              code: info.code,
            });
          }
        }
      };
      void execute(1, 0);
    };

  const requireAuth: express.RequestHandler = (req, res, next) => {
    const session = extractSession(req);
    if (!session) {
      return res.status(401).json({ message: "لطفاً ابتدا وارد حساب کاربری خود شوید." });
    }
    (req as any).session = session;
    next();
  };

  const requireAdmin: express.RequestHandler = (req, res, next) => {
    const session = extractSession(req);
    if (!session) {
      return res.status(401).json({ message: "لطفاً ابتدا وارد حساب کاربری خود شوید." });
    }
    const isFull =
      session.isAdmin || session.permissionLevel === 0 || session.permissionLevel >= 10;
    if (!isFull) {
      return res.status(403).json({ message: "دسترسی مدیریت برای این عملیات الزامی است." });
    }
    (req as any).session = session;
    next();
  };

  // ---------------- Auth & User Management ----------------

  router.post(
    "/auth",
    asyncHandler(async (req, res) => {
      const username = String(req.body?.username || "").trim();
      const password = String(req.body?.password || "");
      if (!username || !password) {
        return res.status(400).json({ message: "نام کاربری و رمز عبور الزامی است." });
      }
      const db = getPool();
      const usersTable = await resolveActualTableName(db, "users_auth");
      const [rows] = await db.execute<RowDataPacket[]>(
        `SELECT id, username, password, full_name, isAdmin, permission_level FROM \`${usersTable}\` WHERE username = ? LIMIT 1`,
        [username]
      );
      const user = rows[0];
      if (!user || !verifySha256Match(password, String(user.password || ""))) {
        return res.status(401).json({ message: "نام کاربری یا رمز عبور اشتباه است." });
      }
      // Best-effort last_login update (never block login if column is missing on custom schemas)
      try {
        await db.execute(`UPDATE \`${usersTable}\` SET last_login = NOW() WHERE id = ?`, [user.id]);
      } catch (err: any) {
        console.warn("last_login update skipped:", err?.code || err?.message);
      }
      const permProfile = await loadUserPermissionProfile(
        String(user.username),
        isFullAccessUserRow(user),
        Number(user.permission_level ?? 1)
      );
      const token = signToken({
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

  router.post(
    "/auth/new",
    requireAdmin,
    asyncHandler(async (req, res) => {
      const username = String(req.body?.username || "").trim();
      const rawPassword = String(req.body?.password || "");
      if (!username || !rawPassword) {
        return res.status(400).json({ message: "نام کاربری و رمز عبور الزامی است." });
      }
      const passwordHash = /^[a-f0-9]{64}$/i.test(rawPassword)
        ? rawPassword.toLowerCase()
        : sha256Hex(rawPassword);
      const db = getPool();
      try {
        const [result] = await db.execute<ResultSetHeader>(
          "INSERT INTO users_auth (username, password, full_name, permission_level, isAdmin) VALUES (?, ?, ?, ?, ?)",
          [
            username,
            passwordHash,
            String(req.body?.full_name || "").trim() || null,
            Number(req.body?.permission_level || 1),
            req.body?.isAdmin ? 1 : 0,
          ]
        );
        res.status(201).json({ id: result.insertId, username });
      } catch (err: any) {
        if (err?.code === "ER_DUP_ENTRY") {
          return res.status(409).json({ message: "این نام کاربری قبلاً ثبت شده است." });
        }
        throw err;
      }
    })
  );

  const changePasswordHandler = asyncHandler(async (req, res) => {
    const session: SessionPayload = (req as any).session;
    const targetUsername = String(req.body?.username || session.username).trim();
    if (targetUsername !== session.username && !session.isAdmin && session.permissionLevel < 5) {
      return res.status(403).json({ message: "اجازه تغییر رمز سایر کاربران را ندارید." });
    }
    const rawPass = String(req.body?.password || req.body?.newPassword || req.body?.passwordHash || "");
    if (!rawPass) {
      return res.status(400).json({ message: "رمز عبور جدید ارسال نشده است." });
    }
    const passwordHash = /^[a-f0-9]{64}$/i.test(rawPass) ? rawPass.toLowerCase() : sha256Hex(rawPass);
    const db = getPool();
    await db.execute("UPDATE users_auth SET password = ?, last_update = NOW() WHERE username = ?", [
      passwordHash,
      targetUsername,
    ]);
    res.json({ success: true });
  });

  router.post("/auth/user/chng", requireAuth, changePasswordHandler);
  router.put("/auth/user/chng", requireAuth, changePasswordHandler);

  router.get(
    "/auth/userslist",
    requireAuth,
    asyncHandler(async (_req, res) => {
      const db = getPool();
      const [rows] = await db.query<RowDataPacket[]>(
        "SELECT id, username, full_name, permission_level, isAdmin, mobile, email, mbti, description, last_login, register_time, last_update, birth_date FROM users_auth ORDER BY id ASC"
      );
      res.json(rows);
    })
  );

  router.get(
    "/auth/user",
    requireAuth,
    asyncHandler(async (_req, res) => {
      const db = getPool();
      const [rows] = await db.query<RowDataPacket[]>(
        "SELECT id, username, full_name, permission_level, isAdmin, mobile, email, mbti, description, last_login, register_time, last_update, birth_date FROM users_auth ORDER BY id ASC"
      );
      res.json(rows);
    })
  );

  router.post(
    "/auth/user",
    requireAdmin,
    asyncHandler(async (req, res) => {
      const username = String(req.body?.username || "").trim();
      const rawPassword = String(req.body?.password || "");
      if (!username || !rawPassword) {
        return res.status(400).json({ message: "نام کاربری و رمز عبور الزامی است." });
      }
      const passwordHash = /^[a-f0-9]{64}$/i.test(rawPassword)
        ? rawPassword.toLowerCase()
        : sha256Hex(rawPassword);
      const db = getPool();
      try {
        const [result] = await db.execute<ResultSetHeader>(
          "INSERT INTO users_auth (username, password, full_name, permission_level, isAdmin, mobile, email) VALUES (?, ?, ?, ?, ?, ?, ?)",
          [
            username,
            passwordHash,
            String(req.body?.full_name || "").trim() || null,
            Number(req.body?.permission_level || 1),
            req.body?.isAdmin ? 1 : 0,
            String(req.body?.mobile || "").trim() || null,
            String(req.body?.email || "").trim() || null,
          ]
        );
        res.status(201).json({ id: result.insertId, username });
      } catch (err: any) {
        if (err?.code === "ER_DUP_ENTRY") {
          return res.status(409).json({ message: "این نام کاربری قبلاً ثبت شده است." });
        }
        throw err;
      }
    })
  );

  router.put(
    "/auth/user",
    requireAdmin,
    asyncHandler(async (req, res) => {
      const id = parseIdParam(req);
      if (!id) return res.status(400).json({ message: "شناسه کاربر الزامی است." });
      await updateRowById("users_auth", "id", id, COLS.usersAuthEditable, req.body, (req as any).session);
      res.json({ success: true, id });
    })
  );

  // Separated Endpoint 1: Edit personal profile ONLY (never touches password, isAdmin, permission_level, or permissions)
  const updateUserProfileOnlyHandler = asyncHandler(async (req, res) => {
    const id = parseIdParam(req) || Number(req.body?.id || 0);
    if (!id) return res.status(400).json({ message: "شناسه کاربر الزامی است." });
    const db = getPool();
    const usersTable = await resolveActualTableName(db, "users_auth");
    const [existing] = await db.execute<RowDataPacket[]>(
      `SELECT id, username FROM \`${usersTable}\` WHERE id = ? LIMIT 1`,
      [id]
    );
    if (existing.length === 0) {
      return res.status(404).json({ message: "کاربر یافت نشد." });
    }
    const cleanProfile: Record<string, any> = {};
    for (const col of COLS.usersAuthProfileOnly) {
      if (req.body && Object.prototype.hasOwnProperty.call(req.body, col)) {
        const val = req.body[col];
        cleanProfile[col] = typeof val === "string" ? val.trim() || null : val ?? null;
      }
    }
    if (Object.keys(cleanProfile).length === 0) {
      return res.status(400).json({ message: "هیچ فیلد مشخصات فردی برای بروزرسانی ارسال نشده است." });
    }
    await updateRowById(usersTable, "id", id, COLS.usersAuthProfileOnly, cleanProfile, (req as any).session);
    const [updated] = await db.execute<RowDataPacket[]>(
      `SELECT id, username, full_name, permission_level, isAdmin, mobile, email, mbti, description, birth_date, whatsapp_apikey, last_login, register_time, last_update FROM \`${usersTable}\` WHERE id = ? LIMIT 1`,
      [id]
    );
    res.json({ success: true, user: updated[0] || { id } });
  });
  router.put("/auth/user/profile", requireAdmin, updateUserProfileOnlyHandler);
  router.put("/auth/user/:id/profile", requireAdmin, updateUserProfileOnlyHandler);

  // Separated Endpoint 2: Edit role / level / module permissions ONLY (never touches password or profile contact fields)
  const updateUserPermissionsOnlyHandler = asyncHandler(async (req, res) => {
    const id = parseIdParam(req) || Number(req.body?.id || 0);
    if (!id) return res.status(400).json({ message: "شناسه کاربر الزامی است." });
    const db = getPool();
    const usersTable = await resolveActualTableName(db, "users_auth");
    const [userRows] = await db.execute<RowDataPacket[]>(
      `SELECT id, username FROM \`${usersTable}\` WHERE id = ? LIMIT 1`,
      [id]
    );
    if (userRows.length === 0) {
      return res.status(404).json({ message: "کاربر یافت نشد." });
    }
    const username = String(userRows[0].username || "").trim();
    const userLevel = Math.min(10, Math.max(1, Math.floor(Number(req.body?.userLevel ?? req.body?.level ?? 4))));
    const isAdminFlag = userLevel >= 10 || req.body?.role === "ADMIN" || Number(req.body?.isAdmin) === 1 ? 1 : 0;
    const permLevel = isAdminFlag ? 0 : 1;
    const roleId = String(req.body?.roleId || (isAdminFlag ? "management" : "sales-expert")).trim().slice(0, 80);
    const roleTitle = String(req.body?.roleTitle || (isAdminFlag ? "مدیریت (دسترسی کامل)" : "کارشناس فروش")).trim().slice(0, 120);
    const roleCode = String(
      req.body?.roleCode ||
        (userLevel >= 10
          ? roleId === "software-author"
            ? "SOFTWARE_AUTHOR"
            : "MANAGEMENT"
          : roleId.toUpperCase().replace(/-/g, "_"))
    ).trim().slice(0, 80);
    const rawPerms = Array.isArray(req.body?.permissions) ? req.body.permissions : [];
    const permJson = JSON.stringify(isAdminFlag ? [] : rawPerms);

    await db.execute(
      `UPDATE \`${usersTable}\` SET isAdmin = ?, permission_level = ?, last_update = NOW() WHERE id = ?`,
      [isAdminFlag, permLevel, id]
    );

    const permsTable = await resolveActualTableName(db, "permissions");
    const [existingPermRows] = await db.execute<RowDataPacket[]>(
      `SELECT id, isRoleDefinition, isPasswordResetRequest FROM \`${permsTable}\` WHERE LOWER(TRIM(username)) = LOWER(TRIM(?))`,
      [username]
    );
    const targetPermRow = existingPermRows.find(
      (p) => !p.isRoleDefinition && !p.isPasswordResetRequest
    );
    const permCols = await getTableColumns(permsTable);
    const permPayload: Record<string, any> = {
      username,
      roleId,
      roleTitle,
      roleCode,
      level: userLevel,
      isSystem: 0,
      isRoleDefinition: 0,
      permissions: permJson,
    };
    const allowedPermCols = Array.from(permCols).filter(
      (c) => c !== "id" && Object.prototype.hasOwnProperty.call(permPayload, c)
    );
    if (targetPermRow?.id) {
      await updateRowById(permsTable, "id", Number(targetPermRow.id), allowedPermCols, permPayload, (req as any).session);
    } else if (allowedPermCols.length > 0) {
      await insertRow(permsTable, allowedPermCols, permPayload, (req as any).session);
    }

    res.json({
      success: true,
      id,
      username,
      isAdmin: isAdminFlag,
      permission_level: permLevel,
      roleId,
      roleTitle,
      userLevel,
      permissions: isAdminFlag ? [] : rawPerms,
    });
  });
  router.put("/auth/user/permissions", requireAdmin, updateUserPermissionsOnlyHandler);
  router.put("/auth/user/:id/permissions", requireAdmin, updateUserPermissionsOnlyHandler);

  // Separated Endpoint 3: Change password ONLY by user id (never touches profile or permissions)
  const updateUserPasswordByIdHandler = asyncHandler(async (req, res) => {
    const id = parseIdParam(req) || Number(req.body?.id || 0);
    if (!id) return res.status(400).json({ message: "شناسه کاربر الزامی است." });
    const rawPass = String(req.body?.password || req.body?.newPassword || req.body?.passwordHash || "");
    if (!rawPass) {
      return res.status(400).json({ message: "رمز عبور جدید ارسال نشده است." });
    }
    const isHexSha = /^[a-f0-9]{64}$/i.test(rawPass);
    if (!isHexSha && rawPass.length < 6) {
      return res.status(400).json({ message: "رمز عبور باید حداقل ۶ کاراکتر باشد." });
    }
    const passwordHash = isHexSha ? rawPass.toLowerCase() : sha256Hex(rawPass);
    const db = getPool();
    const usersTable = await resolveActualTableName(db, "users_auth");
    const [result] = await db.execute<ResultSetHeader>(
      `UPDATE \`${usersTable}\` SET password = ?, last_update = NOW() WHERE id = ?`,
      [passwordHash, id]
    );
    if (result.affectedRows === 0) {
      return res.status(404).json({ message: "کاربر یافت نشد." });
    }
    res.json({ success: true, id });
  });
  router.put("/auth/user/:id/password", requireAdmin, updateUserPasswordByIdHandler);

  router.delete(
    "/auth/user",
    requireAdmin,
    asyncHandler(async (req, res) => {
      const id = parseIdParam(req);
      if (!id) return res.status(400).json({ message: "شناسه کاربر الزامی است." });
      await deleteRowById("users_auth", "id", id);
      res.json({ success: true });
    })
  );

  const isAdminOrGmSession = (session: SessionPayload): boolean =>
    Boolean(session.isAdmin || session.permissionLevel === 0 || session.permissionLevel >= 10);

  const loadMyProfileHandler = asyncHandler(async (req, res) => {
    const session: SessionPayload = (req as any).session;
    const rawId = req.body?.id ?? req.query?.id;
    let targetId = session.id;
    if (rawId !== undefined && rawId !== null && String(rawId).trim() !== "") {
      const parsedId = Number(rawId);
      if (!Number.isInteger(parsedId) || parsedId <= 0) {
        return res.status(400).json({ error: "شناسه کاربر نامعتبر است." });
      }
      if (parsedId !== session.id && !isAdminOrGmSession(session)) {
        return res.status(403).json({ error: "دسترسی به پروفایل سایر کاربران مجاز نیست." });
      }
      targetId = parsedId;
    }

    const db = getPool();
    const [rows] = await db.execute<RowDataPacket[]>(
      "SELECT id, username, full_name, permission_level, isAdmin, mobile, email, mbti, description, last_login, birth_date FROM users_auth WHERE id = ? LIMIT 1",
      [targetId]
    );
    const user = rows[0];
    if (!user) return res.json({});
    const permProfile = await loadUserPermissionProfile(
      String(user.username),
      isFullAccessUserRow(user),
      Number(user.permission_level ?? 1)
    );
    res.json({
      ...user,
      isAdmin: permProfile.isFullAccess ? 1 : Number(user.isAdmin || 0),
      roleId: permProfile.roleId,
      roleTitle: permProfile.roleTitle,
      userLevel: permProfile.userLevel,
      permissions: permProfile.permissions,
    });
  });

  const updateMyProfileHandler = asyncHandler(async (req, res) => {
    const session: SessionPayload = (req as any).session;
    const rawId = req.body?.id;
    let targetId = session.id;
    if (rawId !== undefined && rawId !== null && String(rawId).trim() !== "") {
      const parsedId = Number(rawId);
      if (!Number.isInteger(parsedId) || parsedId <= 0) {
        return res.status(400).json({ error: "شناسه کاربر نامعتبر است." });
      }
      if (parsedId !== session.id && !isAdminOrGmSession(session)) {
        return res.status(403).json({ error: "دسترسی برای ویرایش پروفایل سایر کاربران مجاز نیست." });
      }
      targetId = parsedId;
    }
    const safeCols = ["full_name", "mobile", "email", "mbti", "description", "birth_date"] as const;
    await updateRowById("users_auth", "id", targetId, safeCols, req.body, session);
    res.json({ success: true, id: targetId });
  });

  router.get("/MyProfile", requireAuth, loadMyProfileHandler);
  router.post("/MyProfile", requireAuth, loadMyProfileHandler);
  router.put("/MyProfile", requireAuth, updateMyProfileHandler);
  router.get("/myProfile", requireAuth, loadMyProfileHandler);
  router.post("/myProfile", requireAuth, loadMyProfileHandler);
  router.put("/myProfile", requireAuth, updateMyProfileHandler);

  // ---------------- Settings (Safe Public vs Authenticated Admin) ----------------

  router.get(
    "/settings",
    asyncHandler(async (req, res) => {
      const session = extractSession(req);
      const isAdminCaller = Boolean(
        session && (session.isAdmin || session.permissionLevel === 0 || session.permissionLevel >= 10)
      );
      const cacheKey = isAdminCaller ? "pub_settings_admin" : "pub_settings_public";
      const rows = await getCachedReport(cacheKey, 20_000, false, async () => {
        const db = getPool();
        await ensureSettingsSchema(db);
        const actualTable = await resolveActualTableName(db, "settings");
        const actualCols = await getTableColumns(actualTable);
        let fields = "*";
        if (!isAdminCaller) {
          const lowerMap = new Map<string, string>();
          for (const c of actualCols) lowerMap.set(c.toLowerCase(), c);
          const safeCols = PUBLIC_SETTINGS_FIELDS
            .map((f) => lowerMap.get(f.toLowerCase()))
            .filter((c): c is string => Boolean(c));
          fields = safeCols.length > 0 ? safeCols.map((f) => `\`${f}\``).join(", ") : "`id`";
        }
        const [r] = await db.query<RowDataPacket[]>(`SELECT ${fields} FROM \`${actualTable}\` ORDER BY id ASC LIMIT 1`);
        return r;
      });
      res.json(rows);
    })
  );

  router.put(
    "/settings",
    requireAdmin,
    asyncHandler(async (req, res) => {
      const session: SessionPayload = (req as any).session;
      const db = getPool();
      await ensureSettingsSchema(db);
      const actualTable = await resolveActualTableName(db, "settings");
      const actualCols = await getTableColumns(actualTable);
      const sanitized = sanitizeSettingsPayload(req.body, actualCols);
      if (!sanitized.ok) {
        return res.status(400).json({ message: sanitized.message });
      }
      const [existing] = await db.query<RowDataPacket[]>(`SELECT id FROM \`${actualTable}\` ORDER BY id ASC LIMIT 1`);
      if (existing.length === 0) {
        const { row } = await insertRow(actualTable, sanitized.allowedCols, sanitized.payload, session);
        return res.json({ success: true, row });
      }
      const id = parseIdParam(req) || existing[0].id;
      await updateRowById(actualTable, "id", id, sanitized.allowedCols, sanitized.payload, session);
      const [updatedRows] = await db.execute<RowDataPacket[]>(
        `SELECT * FROM \`${actualTable}\` WHERE id = ? LIMIT 1`,
        [id]
      );
      invalidateReportCachePrefix("pub_settings");
      res.json({ success: true, id, row: updatedRows[0] || null });
    })
  );

  router.post(
    "/settings",
    requireAdmin,
    asyncHandler(async (req, res) => {
      const session: SessionPayload = (req as any).session;
      const db = getPool();
      await ensureSettingsSchema(db);
      const actualTable = await resolveActualTableName(db, "settings");
      const actualCols = await getTableColumns(actualTable);
      const sanitized = sanitizeSettingsPayload(req.body, actualCols);
      if (!sanitized.ok) {
        return res.status(400).json({ message: sanitized.message });
      }
      const [existing] = await db.query<RowDataPacket[]>(`SELECT id FROM \`${actualTable}\` ORDER BY id ASC LIMIT 1`);
      if (existing.length === 0) {
        const { row } = await insertRow(actualTable, sanitized.allowedCols, sanitized.payload, session);
        return res.status(201).json({ success: true, row });
      }
      const id = existing[0].id;
      await updateRowById(actualTable, "id", id, sanitized.allowedCols, sanitized.payload, session);
      const [updatedRows] = await db.execute<RowDataPacket[]>(
        `SELECT * FROM \`${actualTable}\` WHERE id = ? LIMIT 1`,
        [id]
      );
      invalidateReportCachePrefix("pub_settings");
      res.json({ success: true, id, row: updatedRows[0] || null });
    })
  );

  // ---------------- Cars Catalog ----------------

  const normalizeCarKey = (value: unknown): string =>
    String(value || "")
      .toLowerCase()
      .replace(/ي/g, "ی")
      .replace(/ك/g, "ک")
      .replace(/\u200c/g, " ")
      .replace(/[\s\-_/]+/g, " ")
      .trim();

  const pickCarImages = (row: RowDataPacket): { primary: string; alt: string } => {
    const candidates = [
      row.main_image_url,
      row.front_image_url,
      row.side_image_url,
      row.rear_image_url,
    ]
      .map((u) => String(u || "").trim())
      .filter((u) => /^https?:\/\//i.test(u));
    return {
      primary: candidates[0] || "",
      alt: candidates[1] || "",
    };
  };

  const getCarImageLookup = async (): Promise<Array<{ norm: string; primary: string; alt: string }>> => {
    return getCachedReport("pub_car_images_lookup", 60_000, false, async () => {
      const db = getPool();
      const [rows] = await db.query<RowDataPacket[]>(
        "SELECT name, main_image_url, front_image_url, side_image_url, rear_image_url FROM cars ORDER BY id ASC"
      );
      return rows
        .map((r) => {
          const imgs = pickCarImages(r);
          return { norm: normalizeCarKey(r.name), primary: imgs.primary, alt: imgs.alt };
        })
        .filter((e) => e.norm && e.primary);
    });
  };

  const matchCarImage = (
    modelName: unknown,
    lookup: Array<{ norm: string; primary: string; alt: string }>
  ): { primary: string; alt: string } => {
    const target = normalizeCarKey(modelName);
    if (!target || lookup.length === 0) return { primary: "", alt: "" };
    const exact = lookup.find((e) => e.norm === target);
    if (exact) return { primary: exact.primary, alt: exact.alt };
    const partial = lookup.find((e) => e.norm.includes(target) || target.includes(e.norm));
    return partial ? { primary: partial.primary, alt: partial.alt } : { primary: "", alt: "" };
  };

  // Lightweight paginated catalog summary (avoids sending full descriptions & 7 image slots for 200+ cars)
  router.get(
    "/cars/summary",
    asyncHandler(async (req, res) => {
      const page = Math.max(1, Math.min(200, Number(req.query.page) || 1));
      const limit = Math.max(1, Math.min(48, Number(req.query.limit) || 16));
      const brand = String(req.query.brand || "").trim();
      const search = String(req.query.search || "").trim().slice(0, 100);

      const summaryRows = await getCachedReport("pub_cars_summary", 60_000, false, async () => {
        const db = getPool();
        const [r] = await db.query<RowDataPacket[]>(
          `SELECT id, name, brand, main_image_url, front_image_url,
                  LEFT(COALESCE(technical_specs, ''), 180) AS technical_specs
           FROM cars
           ORDER BY
             CASE
               WHEN LOWER(COALESCE(brand, '')) LIKE '%kmc%' OR LOWER(COALESCE(name, '')) LIKE '%kmc%' OR COALESCE(name, '') LIKE '%کی ام سی%' THEN 0
               WHEN LOWER(COALESCE(brand, '')) LIKE '%jac%' OR LOWER(COALESCE(name, '')) LIKE '%jac%' OR COALESCE(name, '') LIKE '%جک%' THEN 1
               WHEN COALESCE(brand, '') LIKE '%ایران خودرو%' OR LOWER(COALESCE(brand, '')) LIKE '%ikco%' THEN 2
               WHEN COALESCE(brand, '') LIKE '%سایپا%' OR LOWER(COALESCE(brand, '')) LIKE '%saipa%' THEN 3
               WHEN COALESCE(brand, '') LIKE '%هیوندای%' OR LOWER(COALESCE(brand, '')) LIKE '%hyundai%' THEN 4
               ELSE 5
             END ASC,
             id DESC`
        );
        return r;
      });

      const brandsSet = new Set<string>();
      for (const r of summaryRows) {
        const b = String(r.brand || "").trim();
        if (b) brandsSet.add(b);
      }
      const brands = Array.from(brandsSet).sort((a, b) => a.localeCompare(b, "fa"));

      const normQ = normalizeCarKey(search);
      const filtered = summaryRows.filter((r) => {
        if (brand && brand !== "all" && String(r.brand || "").trim() !== brand) return false;
        if (normQ) {
          const hay = normalizeCarKey(`${r.name || ""} ${r.brand || ""} ${r.technical_specs || ""}`);
          return hay.includes(normQ);
        }
        return true;
      });

      const total = filtered.length;
      const totalPages = Math.max(1, Math.ceil(total / limit));
      const safePage = Math.min(page, totalPages);
      const start = (safePage - 1) * limit;
      const items = filtered.slice(start, start + limit);

      res.json({
        items,
        total,
        page: safePage,
        limit,
        totalPages,
        brands,
      });
    })
  );

  // Full single car record fetched on-demand when opening the detail modal
  router.get(
    "/cars/:id",
    asyncHandler(async (req, res) => {
      const id = Number(req.params.id);
      if (!Number.isFinite(id) || id <= 0) {
        return res.status(400).json({ message: "شناسه خودرو نامعتبر است." });
      }
      const row = await getCachedReport(`pub_car_detail_${id}`, 60_000, false, async () => {
        const db = getPool();
        const [r] = await db.execute<RowDataPacket[]>("SELECT * FROM cars WHERE id = ? LIMIT 1", [id]);
        return r[0] || null;
      });
      if (!row) return res.status(404).json({ message: "خودرو یافت نشد." });
      res.json(row);
    })
  );

  router.get(
    "/cars",
    asyncHandler(async (_req, res) => {
      const rows = await getCachedReport("pub_cars", 20_000, false, async () => {
        const db = getPool();
        const [r] = await db.query<RowDataPacket[]>("SELECT * FROM cars ORDER BY id DESC");
        return r;
      });
      res.json(rows);
    })
  );

  router.post(
    "/cars",
    requireAuth,
    asyncHandler(async (req, res) => {
      const { row } = await insertRow("cars", COLS.cars, req.body, (req as any).session);
      invalidateReportCachePrefix("pub_cars");
      invalidateReportCachePrefix("pub_car_images");
      invalidateReportCachePrefix("pub_car_detail");
      invalidateReportCachePrefix("pub_conditions");
      res.status(201).json(row);
    })
  );

  router.put(
    "/cars",
    requireAuth,
    asyncHandler(async (req, res) => {
      const id = parseIdParam(req);
      if (!id) return res.status(400).json({ message: "شناسه خودرو الزامی است." });
      const session: SessionPayload = (req as any).session;
      await updateRowById("cars", "id", id, COLS.cars, req.body, session);
      invalidateReportCachePrefix("pub_cars");
      invalidateReportCachePrefix("pub_car_images");
      invalidateReportCachePrefix("pub_car_detail");
      invalidateReportCachePrefix("pub_conditions");
      res.json({ ...req.body, id, updated_by: session.username, updated_by_name: session.fullName });
    })
  );

  router.delete(
    "/cars",
    requireAuth,
    asyncHandler(async (req, res) => {
      const id = parseIdParam(req);
      if (!id) return res.status(400).json({ message: "شناسه خودرو الزامی است." });
      await deleteRowById("cars", "id", id);
      invalidateReportCachePrefix("pub_cars");
      invalidateReportCachePrefix("pub_car_images");
      invalidateReportCachePrefix("pub_car_detail");
      invalidateReportCachePrefix("pub_conditions");
      res.json({ success: true });
    })
  );

  // ---------------- Inventory / Conditions ----------------

  router.get(
    "/conditions",
    asyncHandler(async (req, res) => {
      const db = getPool();
      await ensureConditionsSchema(db);
      const session = extractSession(req);
      const scope = await resolveConditionAccessScope(session);
      const carModel = String(req.query.CarModel || "").trim();
      const cacheKey = `pub_conditions_${scope}_${carModel.toLowerCase()}`;
      const rows = await getCachedReport(cacheKey, 20_000, false, async () => {
        const params: any[] = [];
        let where = "WHERE 1=1";
        if (scope === "pub") {
          where += " AND (is_public = 1 OR is_public IS NULL)";
        }
        if (carModel) {
          where += " AND car_model LIKE ?";
          params.push(`%${carModel}%`);
        }
        const cols =
          scope === "pub"
            ? "id, status, car_model, model, sale_type, pay_type, colors, indeed_status, delivery_time, initial_deposit, descriptions, stock_quantity, is_public, updated_at, updatedAt, rowNumber"
            : "*";
        const [r] = await db.execute<RowDataPacket[]>(
          `SELECT ${cols} FROM conditions ${where} ORDER BY id DESC`,
          params
        );
        let imgLookup: Array<{ norm: string; primary: string; alt: string }> = [];
        try {
          imgLookup = await getCarImageLookup();
        } catch {
          imgLookup = [];
        }
        const enrichImg = (row: RowDataPacket) => {
          const matched = matchCarImage(row.car_model, imgLookup);
          return {
            ...row,
            image_url: matched.primary || null,
            alt_image_url: matched.alt || null,
          };
        };
        if (scope === "partner") {
          // Colleagues/partners can read partner_notes but NEVER owner or contract/attorney details
          return r.map((row) => {
            const copy = enrichImg(row);
            for (const f of CONDITION_OWNER_FIELDS) delete (copy as any)[f];
            return copy;
          });
        }
        if (scope === "pub") {
          return r.map((row) => {
            const copy = enrichImg(row);
            delete (copy as any).partner_notes;
            for (const f of CONDITION_OWNER_FIELDS) delete (copy as any)[f];
            return copy;
          });
        }
        return r.map(enrichImg);
      });
      res.json(rows);
    })
  );

  router.post(
    "/conditions",
    requireAuth,
    asyncHandler(async (req, res) => {
      const db = getPool();
      await ensureConditionsSchema(db);
      const session: SessionPayload = (req as any).session;
      const scope = await resolveConditionAccessScope(session);
      const body: Record<string, any> = { ...(req.body || {}) };
      if ("descriptions" in body) body.descriptions = sanitizeConditionRichText(body.descriptions);
      if ("partner_notes" in body) body.partner_notes = sanitizeConditionRichText(body.partner_notes);
      if ("owner_notes" in body) body.owner_notes = sanitizeConditionRichText(body.owner_notes);
      if (scope !== "sales") {
        for (const f of CONDITION_OWNER_FIELDS) delete body[f];
      }
      const { row } = await insertRow("conditions", COLS.conditions, body, session);
      invalidateReportCachePrefix("pub_conditions");
      res.status(201).json(row);
    })
  );

  router.put(
    "/conditions",
    requireAuth,
    asyncHandler(async (req, res) => {
      const id = parseIdParam(req);
      if (!id) return res.status(400).json({ message: "شناسه شرایط فروش الزامی است." });
      const db = getPool();
      await ensureConditionsSchema(db);
      const session: SessionPayload = (req as any).session;
      const scope = await resolveConditionAccessScope(session);
      const body: Record<string, any> = { ...(req.body || {}) };
      if ("descriptions" in body) body.descriptions = sanitizeConditionRichText(body.descriptions);
      if ("partner_notes" in body) body.partner_notes = sanitizeConditionRichText(body.partner_notes);
      if ("owner_notes" in body) body.owner_notes = sanitizeConditionRichText(body.owner_notes);
      if (scope !== "sales") {
        for (const f of CONDITION_OWNER_FIELDS) delete body[f];
      }
      await updateRowById("conditions", "id", id, COLS.conditions, body, session);
      invalidateReportCachePrefix("pub_conditions");
      res.json({ ...body, id, updated_by: session.username, updated_by_name: session.fullName });
    })
  );

  router.delete(
    "/conditions",
    requireAuth,
    asyncHandler(async (req, res) => {
      const id = parseIdParam(req);
      if (!id) return res.status(400).json({ message: "شناسه شرایط فروش الزامی است." });
      await deleteRowById("conditions", "id", id);
      invalidateReportCachePrefix("pub_conditions");
      res.json({ success: true });
    })
  );

  // ---------------- Car Prices & Quotes (211k rows optimized) ----------------

  const fetchLatestPriceQuotes = async (): Promise<RowDataPacket[]> => {
    return getCachedReport("pub_car_price_quotes", QUOTES_CACHE_TTL_MS, false, async () => {
      const db = getPool();
      // Fast PK range scan over recent quotes instead of full 211k-row scan
      const [maxRows] = await db.query<RowDataPacket[]>("SELECT MAX(id) AS max_id FROM price_quotes");
      const maxId = Number(maxRows[0]?.max_id || 0);
      const minScanId = Math.max(1, maxId - 45000);
      const [rows] = await db.execute<RowDataPacket[]>(`
        SELECT q.id, q.source_name, q.model_name, q.price_text, q.price_rial, q.status, q.captured_at
        FROM price_quotes q
        INNER JOIN (
          SELECT source_name, model_name, MAX(id) AS max_id
          FROM price_quotes
          WHERE id >= ?
          GROUP BY source_name, model_name
          LIMIT 3000
        ) latest ON q.id = latest.max_id
        ORDER BY q.captured_at DESC
      `, [minScanId]);
      cachedLatestQuotes = { ts: Date.now(), rows };
      return rows;
    });
  };

  const buildPriceStatsFromQuotes = async (): Promise<Array<{
    id: number;
    model_name: string;
    minimum: number;
    maximum: number;
    average: number;
    min_price: number;
    max_price: number;
    avg_price: number;
    computed_at: string;
  }>> => {
    const quotes = await fetchLatestPriceQuotes();
    const byModel = new Map<string, { vals: number[]; latestAt: string }>();
    for (const q of quotes) {
      const val = Number(q.price_rial || 0);
      const model = String(q.model_name || "").trim();
      if (!model || val <= 0) continue;
      const capAt = q.captured_at ? new Date(q.captured_at).toISOString() : new Date().toISOString();
      const entry = byModel.get(model);
      if (entry) {
        entry.vals.push(val);
        if (capAt > entry.latestAt) entry.latestAt = capAt;
      } else {
        byModel.set(model, { vals: [val], latestAt: capAt });
      }
    }
    let idx = 1;
    return Array.from(byModel.entries()).map(([model_name, { vals, latestAt }]) => {
      const minimum = Math.min(...vals);
      const maximum = Math.max(...vals);
      const average = Math.round(vals.reduce((a, b) => a + b, 0) / vals.length);
      return {
        id: idx++,
        model_name,
        minimum,
        maximum,
        average,
        min_price: minimum,
        max_price: maximum,
        avg_price: average,
        computed_at: latestAt,
      };
    });
  };

  router.get(
    "/car_price",
    asyncHandler(async (_req, res) => {
      const rows = await fetchLatestPriceQuotes();
      res.json(rows);
    })
  );

  router.get(
    "/prices",
    asyncHandler(async (_req, res) => {
      const result = await getCachedReport("pub_prices", 30_000, false, async () => {
        const db = getPool();
        const [rows] = await db.query<RowDataPacket[]>(
          "SELECT id, model_name AS car_model, minimum AS factory_price, average AS market_price, computed_at AS price_date FROM price_stats_snapshot ORDER BY id DESC LIMIT 500"
        );
        if (rows.length > 0) return rows;
        const stats = await buildPriceStatsFromQuotes();
        return stats.map((s) => ({
          id: s.id,
          car_model: s.model_name,
          factory_price: s.minimum,
          market_price: s.average,
          price_date: s.computed_at,
        }));
      });
      res.json(result);
    })
  );

  router.get(
    "/car_price_stats",
    asyncHandler(async (_req, res) => {
      const result = await getCachedReport("pub_car_price_stats", 30_000, false, async () => {
        const db = getPool();
        const [snap] = await db.query<RowDataPacket[]>(
          "SELECT id, model_name, minimum, maximum, average, computed_at FROM price_stats_snapshot ORDER BY id DESC LIMIT 500"
        );
        if (snap.length > 0) {
          return snap.map((r) => ({
            ...r,
            min_price: Number(r.minimum || 0),
            max_price: Number(r.maximum || 0),
            avg_price: Number(r.average || 0),
          }));
        }
        return await buildPriceStatsFromQuotes();
      });
      res.json(result);
    })
  );

  router.get(
    "/sources",
    asyncHandler(async (_req, res) => {
      const db = getPool();
      const [rows] = await db.query<RowDataPacket[]>(
        "SELECT DISTINCT source_name AS name FROM price_quotes ORDER BY source_name ASC"
      );
      res.json(rows);
    })
  );

  router.post(
    "/CustomPrice",
    requireAuth,
    asyncHandler(async (req, res) => {
      const db = getPool();
      const modelName = String(req.body?.model_name || "").trim();
      const priceRial = Number(req.body?.price_rial || 0);
      if (!modelName || !Number.isFinite(priceRial) || priceRial <= 0) {
        return res.status(400).json({ message: "نام خودرو و قیمت معتبر الزامی است." });
      }
      const priceText =
        String(req.body?.price_text || "").trim() ||
        `${Math.round(priceRial / 10).toLocaleString("fa-IR")} تومان`;
      const [result] = await db.execute<ResultSetHeader>(
        "INSERT INTO price_quotes (source_name, model_name, price_text, price_rial, status, captured_at) VALUES (?, ?, ?, ?, 'available', NOW())",
        ["custom", modelName, priceText, Math.round(priceRial)]
      );
      cachedLatestQuotes = null;
      res.status(201).json({ id: result.insertId, source_name: "custom", model_name: modelName, price_rial: priceRial, price_text: priceText });
    })
  );

  // ---------------- Stored Divar Prices (8.2k rows) ----------------

  router.get(
    "/divar-prices",
    asyncHandler(async (req, res) => {
      const db = getPool();
      const mode = String(req.query.mode || req.query.car || "").trim();
      const city = String(req.query.city || "").trim();
      const params: any[] = [];
      let where = "WHERE 1=1";
      if (mode) {
        where += " AND (car_name LIKE ? OR car LIKE ? OR title LIKE ?)";
        const like = `%${mode}%`;
        params.push(like, like, like);
      }
      if (city) {
        where += " AND city LIKE ?";
        params.push(`%${city}%`);
      }
      const [rows] = await db.execute<RowDataPacket[]>(
        `SELECT id, title, description, time, href, adv_id, city, car, price, km, car_name, last_fetch FROM \`divar-prices\` ${where} ORDER BY id DESC LIMIT 300`,
        params
      );
      res.json(rows);
    })
  );

  // ---------------- CRM / Contacts (20k rows) ----------------

  router.get(
    "/users",
    requireAuth,
    asyncHandler(async (req, res) => {
      const db = getPool();
      const params: any[] = [];
      let where = "WHERE 1=1";
      const eqFilters: Array<[string, string]> = [
        ["Province", "Province"],
        ["City", "City"],
        ["reference", "reference"],
        ["leadStatus", "leadStatus"],
        ["crmPerson", "crmPerson"],
        ["lastEditedBy", "lastEditedBy"],
      ];
      for (const [qp, col] of eqFilters) {
        const val = String(req.query[qp] || "").trim();
        if (val && val !== "all") {
          where += ` AND \`${col}\` = ?`;
          params.push(val);
        }
      }
      const search = String(req.query.search || "").trim();
      if (search) {
        where += " AND (FullName LIKE ? OR Number LIKE ? OR CarModel LIKE ?)";
        const like = `%${search}%`;
        params.push(like, like, like);
      }
      const isAll = String(req.query.items || "").trim().toLowerCase() === "all";
      const limit = isAll
        ? 50000
        : getPositiveLimit(req.query.items, 100, 10000);
      const isReportProjection = String(req.query.fields || "").trim().toLowerCase() === "report";
      const selectCols = isReportProjection
        ? "id, FullName, Number, CarModel, Province, City, RegisterTime, reference, leadStatus, crmPerson, crmIsSend, lastEditedBy, total_calls, successful_calls, updated_at, created_at"
        : "*";
      const [rows] = await db.execute<RowDataPacket[]>(
        `SELECT ${selectCols} FROM contacts ${where} ORDER BY id DESC LIMIT ${limit}`,
        params
      );
      res.json(rows);
    })
  );

  router.get(
    "/user",
    requireAuth,
    asyncHandler(async (req, res) => {
      const db = getPool();
      const num = String(req.query.number || "").replace(/\D/g, "");
      if (!num) return res.json([]);
      const suffix = num.length >= 10 ? num.slice(-10) : num;
      const [rows] = await db.execute<RowDataPacket[]>(
        "SELECT * FROM contacts WHERE Number LIKE ? ORDER BY id DESC LIMIT 5",
        [`%${suffix}`]
      );
      res.json(rows);
    })
  );

  router.get(
    "/users/refrences/",
    requireAuth,
    asyncHandler(async (_req, res) => {
      const db = getPool();
      const [rows] = await db.query<RowDataPacket[]>(
        "SELECT DISTINCT reference FROM contacts WHERE reference IS NOT NULL AND reference <> '' ORDER BY reference ASC LIMIT 200"
      );
      res.json(rows);
    })
  );

  router.get(
    "/users/cars",
    requireAuth,
    asyncHandler(async (req, res) => {
      const db = getPool();
      const carModel = String(req.query.CarModel || "").trim();
      if (!carModel) return res.json([]);
      const [rows] = await db.execute<RowDataPacket[]>(
        "SELECT * FROM contacts WHERE CarModel LIKE ? ORDER BY id DESC LIMIT 300",
        [`%${carModel}%`]
      );
      res.json(rows);
    })
  );

  router.get(
    "/users/history",
    requireAuth,
    asyncHandler(async (req, res) => {
      const db = getPool();
      const num = String(req.query.number || "").replace(/\D/g, "");
      if (!num) return res.json([]);
      const suffix = num.length >= 10 ? num.slice(-10) : num;
      const [rows] = await db.execute<RowDataPacket[]>(
        "SELECT * FROM `contacts-log` WHERE number LIKE ? ORDER BY id DESC LIMIT 200",
        [`%${suffix}`]
      );
      res.json(rows);
    })
  );

  router.post(
    "/users",
    requireAuth,
    asyncHandler(async (req, res) => {
      const session: SessionPayload = (req as any).session;
      const bodyWithEditor = { ...req.body, lastEditedBy: req.body?.lastEditedBy || session.fullName || session.username };
      const { row } = await insertRow("contacts", COLS.contacts, bodyWithEditor, session);
      res.status(201).json(row);
    })
  );

  router.put(
    "/users",
    requireAuth,
    asyncHandler(async (req, res) => {
      const id = parseIdParam(req);
      if (!id) return res.status(400).json({ message: "شناسه مخاطب الزامی است." });
      const session: SessionPayload = (req as any).session;
      const bodyWithEditor = { ...req.body, lastEditedBy: session.fullName || session.username };
      await updateRowById("contacts", "id", id, COLS.contacts, bodyWithEditor, session);
      // Record audit log in contacts-log safely without failing primary save
      try {
        const db = getPool();
        const logCols = await getTableColumns("contacts-log");
        const num = String(req.body?.Number || "").trim();
        const note = String(req.body?.LastAction || req.body?.leadStatus || "ویرایش اطلاعات مخاطب").trim();
        if (logCols.has("number") && logCols.has("note")) {
          await db.execute(
            "INSERT INTO `contacts-log` (number, note, operator) VALUES (?, ?, ?)",
            [num || String(id), note, session.fullName || session.username]
          );
        }
      } catch {
        // non-blocking audit log
      }
      res.json({
        ...req.body,
        id,
        lastEditedBy: session.fullName || session.username,
        updated_by: session.username,
        updated_by_name: session.fullName,
      });
    })
  );

  router.delete(
    "/users",
    requireAuth,
    asyncHandler(async (req, res) => {
      const id = parseIdParam(req);
      if (!id) return res.status(400).json({ message: "شناسه مخاطب الزامی است." });
      await deleteRowById("contacts", "id", id);
      res.json({ success: true });
    })
  );

  // ---------------- Call Logs (101k rows, index-accelerated) ----------------

  router.get(
    "/callLogs",
    requireAuth,
    asyncHandler(async (req, res) => {
      const db = getPool();
      const table = await resolveActualTableName(db, "crm_call_logs");
      const cols = await getTableColumns(table);
      const destCol = findColumnCI(cols, ["destination", "calleeNumber", "callee"]);
      const opCol = findColumnCI(cols, ["operator", "callerNumber", "caller"]);
      const cidCol = findColumnCI(cols, ["cid"]);
      const idCol = findColumnCI(cols, ["id"]);
      const orderSql = idCol ? `ORDER BY \`${idCol}\` DESC` : "";
      const limit = getPositiveLimit(req.query.limit, 500, 5000);

      const num = String(req.query.number || "").replace(/\D/g, "");
      const operator = String(req.query.operator || "").trim();
      if (num) {
        const conds: string[] = [];
        const params: SqlValue[] = [];
        if (num.length >= 10) {
          const variants = buildPhoneLookupVariants(num);
          const ph = variants.map(() => "?").join(", ");
          if (destCol) { conds.push(`\`${destCol}\` IN (${ph})`); params.push(...variants); }
          if (opCol) { conds.push(`\`${opCol}\` IN (${ph})`); params.push(...variants); }
          if (cidCol) { conds.push(`\`${cidCol}\` = ?`); params.push(num); }
        } else {
          const like = `%${num}`;
          if (destCol) { conds.push(`\`${destCol}\` LIKE ?`); params.push(like); }
          if (opCol) { conds.push(`\`${opCol}\` LIKE ?`); params.push(like); }
          if (cidCol) { conds.push(`\`${cidCol}\` LIKE ?`); params.push(like); }
        }
        if (conds.length === 0) return res.json([]);
        let whereSql = `(${conds.join(" OR ")})`;
        if (operator && operator.toUpperCase() !== "ALL" && opCol) {
          const opDigits = operator.replace(/\D/g, "");
          if (opDigits.length >= 10) {
            const opVars = buildPhoneLookupVariants(opDigits);
            const oph = opVars.map(() => "?").join(", ");
            const opFieldConds: string[] = [`\`${opCol}\` IN (${oph})`];
            params.push(...opVars);
            if (destCol) {
              opFieldConds.push(`\`${destCol}\` IN (${oph})`);
              params.push(...opVars);
            }
            whereSql += ` AND (${opFieldConds.join(" OR ")})`;
          } else {
            const opPattern = opDigits.length >= 3 ? `%${opDigits}%` : `%${operator}%`;
            whereSql += ` AND \`${opCol}\` LIKE ?`;
            params.push(opPattern);
          }
        }
        const [rows] = await db.execute<RowDataPacket[]>(
          `SELECT * FROM \`${table}\` WHERE ${whereSql} ${orderSql} LIMIT ${Math.min(limit, 500)}`,
          params
        );
        return res.json(rows);
      }
      if (operator && operator.toUpperCase() !== "ALL" && opCol) {
        const opDigits = operator.replace(/\D/g, "");
        if (opDigits.length >= 10) {
          const opVars = buildPhoneLookupVariants(opDigits);
          const oph = opVars.map(() => "?").join(", ");
          const [rows] = await db.execute<RowDataPacket[]>(
            `SELECT * FROM \`${table}\` WHERE \`${opCol}\` IN (${oph}) ${orderSql} LIMIT ${limit}`,
            opVars
          );
          return res.json(rows);
        }
        const opPattern = opDigits.length >= 7 ? `%${opDigits.slice(-10)}` : `%${operator}%`;
        const [rows] = await db.execute<RowDataPacket[]>(
          `SELECT * FROM \`${table}\` WHERE \`${opCol}\` LIKE ? ${orderSql} LIMIT ${limit}`,
          [opPattern]
        );
        return res.json(rows);
      }

      const [rows] = await db.query<RowDataPacket[]>(
        `SELECT * FROM \`${table}\` ${orderSql} LIMIT ${limit}`
      );
      res.json(rows);
    })
  );

  // Batch VoIP call logs lookup (uses indexed exact phone variants instead of full-table RIGHT() scans)
  router.post(
    "/callLogs/batch",
    requireAuth,
    asyncHandler(async (req, res) => {
      const rawNumbers = Array.isArray(req.body?.numbers) ? req.body.numbers : [];
      const uniqueSuffixes = Array.from(
        new Set<string>(
          rawNumbers
            .map((n: unknown) => String(n || "").replace(/\D/g, ""))
            .filter((d: string) => d.length >= 7)
            .map((d: string) => (d.length >= 10 ? d.slice(-10) : d))
        )
      ).slice(0, 150);

      const byPhone10: Record<string, RowDataPacket[]> = {};
      for (const s of uniqueSuffixes) byPhone10[s] = [];
      if (uniqueSuffixes.length === 0) {
        return res.json({ byPhone10 });
      }

      const db = getPool();
      const table = await resolveActualTableName(db, "crm_call_logs");
      const cols = await getTableColumns(table);
      const destCol = findColumnCI(cols, ["destination", "calleeNumber", "callee"]);
      const opCol = findColumnCI(cols, ["operator", "callerNumber", "caller"]);
      const idCol = findColumnCI(cols, ["id"]);
      const orderSql = idCol ? `ORDER BY \`${idCol}\` DESC` : "";
      if (!destCol && !opCol) {
        return res.json({ byPhone10 });
      }

      const suffixSet = new Set(uniqueSuffixes);
      const chunks: string[][] = [];
      for (let i = 0; i < uniqueSuffixes.length; i += 40) {
        chunks.push(uniqueSuffixes.slice(i, i + 40));
      }

      for (const chunk of chunks) {
        const allTenDigit = chunk.every((s) => s.length === 10);
        const conds: string[] = [];
        const params: SqlValue[] = [];
        if (allTenDigit) {
          const variantSet = new Set<string>();
          for (const p10 of chunk) {
            for (const v of buildPhoneLookupVariants(p10)) variantSet.add(v);
          }
          const variants = Array.from(variantSet);
          const ph = variants.map(() => "?").join(", ");
          if (destCol) {
            conds.push(`\`${destCol}\` IN (${ph})`);
            params.push(...variants);
          }
          if (opCol) {
            conds.push(`\`${opCol}\` IN (${ph})`);
            params.push(...variants);
          }
        } else {
          const placeholders = chunk.map(() => "?").join(", ");
          if (destCol) {
            conds.push(`RIGHT(\`${destCol}\`, 10) IN (${placeholders})`);
            params.push(...chunk);
          }
          if (opCol) {
            conds.push(`RIGHT(\`${opCol}\`, 10) IN (${placeholders})`);
            params.push(...chunk);
          }
        }
        const [rows] = await db.execute<RowDataPacket[]>(
          `SELECT * FROM \`${table}\` WHERE ${conds.join(" OR ")} ${orderSql} LIMIT 4000`,
          params
        );
        for (const row of rows) {
          const destStr = destCol ? String(row[destCol] || "").replace(/\D/g, "") : "";
          const opStr = opCol ? String(row[opCol] || "").replace(/\D/g, "") : "";
          const dest10 = destStr.length >= 10 ? destStr.slice(-10) : destStr;
          const op10 = opStr.length >= 10 ? opStr.slice(-10) : opStr;
          if (dest10 && suffixSet.has(dest10)) {
            byPhone10[dest10].push(row);
          } else if (op10 && suffixSet.has(op10)) {
            byPhone10[op10].push(row);
          }
        }
      }

      res.json({ byPhone10 });
    })
  );

  // ---------------- Customer Journals & CRM Meetings ----------------

  router.get(
    "/CustomerJournals",
    requireAuth,
    asyncHandler(async (req, res) => {
      const db = getPool();
      const journalTable = await resolveActualTableName(db, "customerjournal");
      const limit = getPositiveLimit(req.query.limit, 2000, 10000);
      const cappedLimit = Math.min(limit, 500);

      const hasIdParam =
        req.query.userId !== undefined ||
        req.query.id !== undefined ||
        req.query.customerId !== undefined ||
        req.query.customer_id !== undefined;
      const hasNumberParam = req.query.number !== undefined || req.query.customerNumber !== undefined;

      if (hasIdParam || hasNumberParam) {
        const rawId = String(
          req.query.userId ?? req.query.id ?? req.query.customerId ?? req.query.customer_id ?? ""
        ).trim();
        const rawNumber = String(req.query.number ?? req.query.customerNumber ?? "").trim();

        const targetIds = new Set<string>();
        const targetPhoneSuffixes = new Set<string>();

        if (rawId) {
          const digitsOnly = rawId
            .replace(/[۰-۹]/g, (d) => String("۰۱۲۳۴۵۶۷۸۹".indexOf(d)))
            .replace(/[٠-٩]/g, (d) => String("٠١٢٣٤٥٦٧٨٩".indexOf(d)))
            .replace(/\D/g, "");
          if (digitsOnly) {
            if (digitsOnly.length >= 10 && digitsOnly.startsWith("09")) {
              targetPhoneSuffixes.add(digitsOnly.slice(-10));
            } else {
              targetIds.add(String(Number(digitsOnly)));
            }
          }
        }

        if (rawNumber) {
          const digitsOnly = rawNumber
            .replace(/[۰-۹]/g, (d) => String("۰۱۲۳۴۵۶۷۸۹".indexOf(d)))
            .replace(/[٠-٩]/g, (d) => String("٠١٢٣٤٥٦٧٨٩".indexOf(d)))
            .replace(/\D/g, "");
          if (digitsOnly.length >= 7) {
            targetPhoneSuffixes.add(digitsOnly.length >= 10 ? digitsOnly.slice(-10) : digitsOnly);
          } else if (digitsOnly) {
            targetIds.add(String(Number(digitsOnly)));
          }
        }

        // Resolve matching contact IDs from phone number suffixes
        if (targetPhoneSuffixes.size > 0) {
          const contactsTable = await resolveActualTableName(db, "contacts");
          for (const suffix of targetPhoneSuffixes) {
            const [cRows] = await db.execute<RowDataPacket[]>(
              `SELECT id FROM \`${contactsTable}\` WHERE Number LIKE ? LIMIT 50`,
              [`%${suffix}`]
            );
            for (const c of cRows) {
              if (c?.id !== undefined && c?.id !== null) {
                targetIds.add(String(c.id));
              }
            }
          }
        }

        const jCols = await getTableColumns(journalTable);
        const conds: string[] = [];
        const params: SqlValue[] = [];

        if (targetIds.size > 0 && jCols.has("userId")) {
          const idsArr = Array.from(targetIds);
          conds.push(`userId IN (${idsArr.map(() => "?").join(", ")})`);
          params.push(...idsArr);
        }

        if (targetPhoneSuffixes.size > 0) {
          const phoneCol = Array.from(jCols).find((c) => /^(number|customerNumber|customer_phone|phone)$/i.test(c));
          if (phoneCol) {
            for (const suffix of targetPhoneSuffixes) {
              conds.push(`\`${phoneCol}\` LIKE ?`);
              params.push(`%${suffix}`);
            }
          }
        }

        // Strictly return empty when a customer filter was provided but matched nothing
        if (conds.length === 0) {
          return res.json([]);
        }

        const orderClause = jCols.has("createdAt")
          ? "ORDER BY createdAt DESC"
          : jCols.has("id")
            ? "ORDER BY id DESC"
            : "";
        const [rows] = await db.execute<RowDataPacket[]>(
          `SELECT * FROM \`${journalTable}\` WHERE ${conds.join(" OR ")} ${orderClause} LIMIT ${cappedLimit}`,
          params
        );
        return res.json(rows);
      }

      const [rows] = await db.query<RowDataPacket[]>(
        `SELECT * FROM \`${journalTable}\` ORDER BY createdAt DESC LIMIT ${limit}`
      );
      res.json(rows);
    })
  );

  router.post(
    "/CustomerJournals",
    requireAuth,
    asyncHandler(async (req, res) => {
      const session: SessionPayload = (req as any).session;
      const bodyWithAuthor = { ...req.body, author: req.body?.author || session.fullName || session.username };
      const { row } = await insertRow("customerjournal", COLS.customerJournal, bodyWithAuthor, session);
      res.status(201).json(row);
    })
  );

  const registerSimpleCrud = (
    pathName: string,
    table: string,
    pkCol: string,
    allowedCols: readonly string[],
    options?: {
      orderBy?: string;
      limit?: number;
      parseJsonFields?: string[];
      filterParam?: [string, string];
      adminOnlyMutate?: boolean;
    }
  ) => {
    const mutateGuard = options?.adminOnlyMutate ? requireAdmin : requireAuth;
    const orderBy = options?.orderBy || `${pkCol} DESC`;
    const limit = options?.limit || 500;

    router.get(
      pathName,
      requireAuth,
      asyncHandler(async (req, res) => {
        const db = getPool();
        const actualTable = await resolveActualTableName(db, table);
        const params: any[] = [];
        let where = "";
        if (options?.filterParam) {
          const [qp, col] = options.filterParam;
          const val = String(req.query[qp] || "").trim();
          if (val) {
            where = `WHERE \`${col}\` = ?`;
            params.push(val);
          }
        }
        let rows: RowDataPacket[];
        try {
          const [r] = params.length
            ? await db.execute<RowDataPacket[]>(
                `SELECT * FROM \`${actualTable}\` ${where} ORDER BY ${orderBy} LIMIT ${limit}`,
                params
              )
            : await db.query<RowDataPacket[]>(
                `SELECT * FROM \`${actualTable}\` ${where} ORDER BY ${orderBy} LIMIT ${limit}`
              );
          rows = r;
        } catch (err: any) {
          if (err?.code === "ER_BAD_FIELD_ERROR") {
            const [r] = params.length
              ? await db.execute<RowDataPacket[]>(
                  `SELECT * FROM \`${actualTable}\` ${where} LIMIT ${limit}`,
                  params
                )
              : await db.query<RowDataPacket[]>(
                  `SELECT * FROM \`${actualTable}\` ${where} LIMIT ${limit}`
                );
            rows = r;
          } else {
            throw err;
          }
        }
        if (options?.parseJsonFields?.length) {
          for (const row of rows) {
            for (const f of options.parseJsonFields) {
              row[f] = safeJsonParse(row[f], row[f]);
            }
          }
        }
        res.json(rows);
      })
    );

    router.post(
      pathName,
      mutateGuard,
      asyncHandler(async (req, res) => {
        const db = getPool();
        const actualTable = await resolveActualTableName(db, table);
        const session: SessionPayload = (req as any).session;
        const { row } = await insertRow(actualTable, allowedCols, req.body, session);
        res.status(201).json(row);
      })
    );

    const putHandler = asyncHandler(async (req, res) => {
      const id = parseIdParam(req);
      if (!id) return res.status(400).json({ message: "شناسه رکورد الزامی است." });
      const db = getPool();
      const actualTable = await resolveActualTableName(db, table);
      const session: SessionPayload = (req as any).session;
      await updateRowById(actualTable, pkCol, id, allowedCols, req.body, session);
      res.json({
        ...req.body,
        [pkCol]: id,
        updated_by: session.username,
        updated_by_name: session.fullName,
      });
    });

    const delHandler = asyncHandler(async (req, res) => {
      const id = parseIdParam(req);
      if (!id) return res.status(400).json({ message: "شناسه رکورد الزامی است." });
      const db = getPool();
      const actualTable = await resolveActualTableName(db, table);
      await deleteRowById(actualTable, pkCol, id);
      res.json({ success: true });
    });

    router.put(pathName, mutateGuard, putHandler);
    router.put(`${pathName}/:id`, mutateGuard, putHandler);
    router.delete(pathName, mutateGuard, delHandler);
    router.delete(`${pathName}/:id`, mutateGuard, delHandler);
  };

  registerSimpleCrud("/crmMeetings", "crm_meetings", "id", COLS.crmMeetings, {
    filterParam: ["customer_id", "customer_id"],
    limit: 5000,
  });
  registerSimpleCrud("/ZeroCarDelivery", "ZeroCarDelivery", "id", COLS.zeroCarDelivery, {
    limit: 5000,
  });
  // Dedicated RBAC-protected CarOrders CRUD (hides commission/profit fields from non-GM users)
  {
    const stripSensitiveOrderInput = (body: Record<string, any> | undefined, canViewAmounts: boolean) => {
      if (!body || typeof body !== "object" || canViewAmounts) return body || {};
      const copy: Record<string, any> = { ...body };
      for (const f of SENSITIVE_ORDER_FIELDS) {
        delete copy[f];
      }
      return copy;
    };

    const resolveOrderAccess = async (req: express.Request) => {
      const session = (req as any).session as SessionPayload | undefined;
      return resolveCommissionAccessForSession(
        { getPool, loadUserPermissionProfile },
        session
          ? {
              id: session.id,
              username: session.username,
              fullName: session.fullName,
              isAdmin: session.isAdmin,
              permissionLevel: session.permissionLevel,
            }
          : undefined
      );
    };

    router.get(
      "/CarOrders",
      requireAuth,
      asyncHandler(async (req, res) => {
        const db = getPool();
        const actualTable = await resolveActualTableName(db, "CarOrders");
        const access = await resolveOrderAccess(req);
        let rows: RowDataPacket[];
        try {
          const [r] = await db.query<RowDataPacket[]>(
            `SELECT * FROM \`${actualTable}\` ORDER BY id DESC LIMIT 5000`
          );
          rows = r;
        } catch (err: any) {
          if (err?.code === "ER_BAD_FIELD_ERROR") {
            const [r] = await db.query<RowDataPacket[]>(`SELECT * FROM \`${actualTable}\` LIMIT 5000`);
            rows = r;
          } else {
            throw err;
          }
        }
        const filtered = access.canViewAllDeals
          ? rows
          : rows.filter((row) =>
              actorMatchesOrder(row, access.username, access.fullName, access.linkedNames)
            );
        const safeRows = filtered.map((row) => redactOrderForAccess(row, access.canViewAmounts));
        res.json(safeRows);
      })
    );

    router.post(
      "/CarOrders",
      requireAuth,
      asyncHandler(async (req, res) => {
        const access = await resolveOrderAccess(req);
        const session: SessionPayload = (req as any).session;
        const db = getPool();
        const actualTable = await resolveActualTableName(db, "CarOrders");
        const cleanBody = stripSensitiveOrderInput(req.body, access.canViewAmounts);
        const { row } = await insertRow(actualTable, COLS.carOrders, cleanBody, session);
        void dispatchSystemEvent("car_order_created", {
          trackingCode: String(row?.trackingCode || row?.id || ""),
          customerName: String(row?.buyerName || cleanBody?.buyerName || "—"),
          carModel: String(row?.carName || cleanBody?.carName || "—"),
          actorName: session.fullName || session.username,
          actorUsername: session.username,
          ownerUsername: session.username,
          ownerName: session.fullName || session.username,
        }).catch(() => {});
        res.status(201).json(redactOrderForAccess(row, access.canViewAmounts));
      })
    );

    const putOrderHandler = asyncHandler(async (req, res) => {
      const id = parseIdParam(req);
      if (!id) return res.status(400).json({ message: "شناسه سفارش الزامی است." });
      const access = await resolveOrderAccess(req);
      const session: SessionPayload = (req as any).session;
      const db = getPool();
      const actualTable = await resolveActualTableName(db, "CarOrders");
      const [existingRows] = await db.execute<RowDataPacket[]>(
        `SELECT * FROM \`${actualTable}\` WHERE id = ? LIMIT 1`,
        [id]
      );
      const prevOrder = existingRows[0];
      if (!access.canViewAllDeals && prevOrder && !actorMatchesOrder(prevOrder, access.username, access.fullName, access.linkedNames)) {
        return res.status(403).json({ message: "شما مجاز به ویرایش سفارش سایر کاربران نیستید." });
      }
      const cleanBody = stripSensitiveOrderInput(req.body, access.canViewAmounts);
      await updateRowById(actualTable, "id", id, COLS.carOrders, cleanBody, session);
      if (
        prevOrder &&
        cleanBody?.status !== undefined &&
        String(cleanBody.status || "").trim() !== String(prevOrder.status || "").trim()
      ) {
        void dispatchSystemEvent("car_order_status_changed", {
          trackingCode: String(cleanBody?.trackingCode || prevOrder.trackingCode || id),
          customerName: String(cleanBody?.buyerName || prevOrder.buyerName || "—"),
          carModel: String(cleanBody?.carName || prevOrder.carName || "—"),
          status: String(cleanBody.status || ""),
          actorName: session.fullName || session.username,
          actorUsername: session.username,
          ownerUsername: String(prevOrder.created_by || prevOrder.createdBy || ""),
          ownerName: String(prevOrder.created_by_name || prevOrder.createdBy || ""),
        }).catch(() => {});
      }
      res.json(
        redactOrderForAccess(
          {
            ...cleanBody,
            id,
            updated_by: session.username,
            updated_by_name: session.fullName,
          },
          access.canViewAmounts
        )
      );
    });

    const delOrderHandler = asyncHandler(async (req, res) => {
      const id = parseIdParam(req);
      if (!id) return res.status(400).json({ message: "شناسه سفارش الزامی است." });
      const access = await resolveOrderAccess(req);
      const db = getPool();
      const actualTable = await resolveActualTableName(db, "CarOrders");
      if (!access.canViewAllDeals) {
        const [existing] = await db.execute<RowDataPacket[]>(
          `SELECT * FROM \`${actualTable}\` WHERE id = ? LIMIT 1`,
          [id]
        );
        if (existing.length > 0 && !actorMatchesOrder(existing[0], access.username, access.fullName, access.linkedNames)) {
          return res.status(403).json({ message: "شما مجاز به حذف سفارش سایر کاربران نیستید." });
        }
      }
      await deleteRowById(actualTable, "id", id);
      res.json({ success: true });
    });

    router.put("/CarOrders", requireAuth, putOrderHandler);
    router.put("/CarOrders/:id", requireAuth, putOrderHandler);
    router.delete("/CarOrders", requireAuth, delOrderHandler);
    router.delete("/CarOrders/:id", requireAuth, delOrderHandler);
  }
  // Internal Announcements with automatic Bale/SMS notification
  {
    const parseAnn = (row: RowDataPacket) => {
      for (const f of ["tags", "targetRoles", "emailMetadata"]) {
        row[f] = safeJsonParse(row[f], row[f]);
      }
      return row;
    };
    router.get(
      "/crm/anouncement",
      requireAuth,
      asyncHandler(async (_req, res) => {
        const db = getPool();
        const actualTable = await resolveActualTableName(db, "anouncement");
        const [rows] = await db.query<RowDataPacket[]>(`SELECT * FROM \`${actualTable}\` ORDER BY id DESC LIMIT 500`);
        res.json(rows.map(parseAnn));
      })
    );
    router.post(
      "/crm/anouncement",
      requireAuth,
      asyncHandler(async (req, res) => {
        const db = getPool();
        const actualTable = await resolveActualTableName(db, "anouncement");
        const session: SessionPayload = (req as any).session;
        const { row } = await insertRow(actualTable, COLS.anouncement, req.body, session);
        const targetRoles = Array.isArray(req.body?.targetRoles) ? req.body.targetRoles.map((r: any) => String(r || "")) : [];
        const plainContent = String(req.body?.content || "").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim().slice(0, 400);
        void dispatchSystemEvent("announcement_created", {
          title: String(req.body?.title || row?.title || "اطلاعیه جدید"),
          details: plainContent,
          actorName: session.fullName || session.username,
          actorUsername: session.username,
          targetRolesOverride: targetRoles.length > 0 ? targetRoles : undefined,
        }).catch(() => {});
        res.status(201).json(row);
      })
    );
    const putAnn = asyncHandler(async (req, res) => {
      const id = parseIdParam(req);
      if (!id) return res.status(400).json({ message: "شناسه اطلاعیه الزامی است." });
      const db = getPool();
      const actualTable = await resolveActualTableName(db, "anouncement");
      const session: SessionPayload = (req as any).session;
      await updateRowById(actualTable, "id", id, COLS.anouncement, req.body, session);
      res.json({ ...req.body, id, updated_by: session.username, updated_by_name: session.fullName });
    });
    const delAnn = asyncHandler(async (req, res) => {
      const id = parseIdParam(req);
      if (!id) return res.status(400).json({ message: "شناسه اطلاعیه الزامی است." });
      const db = getPool();
      const actualTable = await resolveActualTableName(db, "anouncement");
      await deleteRowById(actualTable, "id", id);
      res.json({ success: true });
    });
    router.put("/crm/anouncement", requireAuth, putAnn);
    router.put("/crm/anouncement/:id", requireAuth, putAnn);
    router.delete("/crm/anouncement", requireAuth, delAnn);
    router.delete("/crm/anouncement/:id", requireAuth, delAnn);
  }

  // Leave Requests with automatic Bale/SMS notifications on create, approve, and reject
  {
    router.get(
      "/LeaveReguests",
      requireAuth,
      asyncHandler(async (_req, res) => {
        const db = getPool();
        const actualTable = await resolveActualTableName(db, "requests");
        const [rows] = await db.query<RowDataPacket[]>(`SELECT * FROM \`${actualTable}\` ORDER BY id DESC LIMIT 500`);
        res.json(rows);
      })
    );
    router.post(
      "/LeaveReguests",
      requireAuth,
      asyncHandler(async (req, res) => {
        const db = getPool();
        const actualTable = await resolveActualTableName(db, "requests");
        const session: SessionPayload = (req as any).session;
        const { row } = await insertRow(actualTable, COLS.requests, req.body, session);
        const typeText = String(req.body?.type || row?.type || "مرخصی");
        const rangeText = [req.body?.startDate || req.body?.date, req.body?.endDate].filter(Boolean).join(" تا ");
        const details = [typeText, rangeText, req.body?.reason || req.body?.description].filter(Boolean).join(" | ").slice(0, 350);
        void dispatchSystemEvent("leave_created", {
          title: typeText,
          details,
          actorName: session.fullName || session.username,
          actorUsername: session.username,
          ownerUsername: String(req.body?.username || req.body?.createdBy || session.username),
          ownerName: String(req.body?.fullName || req.body?.employeeName || session.fullName || session.username),
        }).catch(() => {});
        res.status(201).json(row);
      })
    );
    const putLeave = asyncHandler(async (req, res) => {
      const id = parseIdParam(req);
      if (!id) return res.status(400).json({ message: "شناسه درخواست مرخصی الزامی است." });
      const db = getPool();
      const actualTable = await resolveActualTableName(db, "requests");
      const session: SessionPayload = (req as any).session;
      const [prevRows] = await db.execute<RowDataPacket[]>(
        `SELECT * FROM \`${actualTable}\` WHERE id = ? LIMIT 1`,
        [id]
      );
      const prev = prevRows[0];
      await updateRowById(actualTable, "id", id, COLS.requests, req.body, session);
      const nextStatus = String(req.body?.status ?? "").trim().toLowerCase();
      const prevStatus = String(prev?.status ?? "").trim().toLowerCase();
      if (prev && nextStatus && nextStatus !== prevStatus) {
        const isApproved =
          nextStatus === "approved" || nextStatus.includes("تایید") || nextStatus.includes("تأیید");
        const isRejected =
          nextStatus === "rejected" || nextStatus.includes("رد") || nextStatus.includes("مخالفت");
        if (isApproved || isRejected) {
          const ownerUsername = String(prev.created_by || prev.username || prev.user || prev.employeeUsername || "").trim();
          const ownerName = String(prev.fullName || prev.employeeName || prev.created_by_name || ownerUsername || "کاربر");
          const details = [prev.type || req.body?.type, prev.startDate || prev.date, req.body?.adminNote || req.body?.rejectReason || req.body?.description]
            .filter(Boolean)
            .join(" | ")
            .slice(0, 350);
          void dispatchSystemEvent(isApproved ? "leave_approved" : "leave_rejected", {
            details,
            actorName: session.fullName || session.username,
            actorUsername: session.username,
            ownerUsername,
            ownerName,
            ownerPhone: prev.mobile || prev.phone || req.body?.mobile || undefined,
          }).catch(() => {});
        }
      }
      res.json({ ...req.body, id, updated_by: session.username, updated_by_name: session.fullName });
    });
    const delLeave = asyncHandler(async (req, res) => {
      const id = parseIdParam(req);
      if (!id) return res.status(400).json({ message: "شناسه درخواست مرخصی الزامی است." });
      const db = getPool();
      const actualTable = await resolveActualTableName(db, "requests");
      await deleteRowById(actualTable, "id", id);
      res.json({ success: true });
    });
    router.put("/LeaveReguests", requireAuth, putLeave);
    router.put("/LeaveReguests/:id", requireAuth, putLeave);
    router.delete("/LeaveReguests", requireAuth, delLeave);
    router.delete("/LeaveReguests/:id", requireAuth, delLeave);
  }
  registerSimpleCrud("/CorrectiveActions", "CorrectiveActions", "id", COLS.correctiveActions);
  registerSimpleCrud("/overtime", "OverTime", "id", COLS.overtime);
  registerSimpleCrud("/SalaryAdvance", "SalaryAdvance", "id", COLS.salaryAdvance);
  // Custom MeetingMinutes Endpoints with Category, Visibility & External Attendees Controls
  const meetingsTable = "meetings";
  const meetingCols = COLS.meetings;

  const getMeetingMinutesHandler = asyncHandler(async (req, res) => {
    const db = getPool();
    await ensureMeetingsSchema(db);
    const actualTable = await resolveActualTableName(db, meetingsTable);
    const session: SessionPayload = (req as any).session;
    const [rows] = await db.query<RowDataPacket[]>(
      `SELECT * FROM \`${actualTable}\` ORDER BY id DESC LIMIT 1000`
    );
    const isAdminOrGm = Boolean(session.isAdmin) || session.permissionLevel === 0 || session.permissionLevel >= 10;

    const filtered = rows.filter((r) => {
      if (isAdminOrGm) return true;
      const isPrivate = Number(r.is_private || 0) === 1 || r.is_private === true || r.is_private === "1";
      if (!isPrivate) return true;
      const creator = String(r.created_by || "").trim();
      if (creator && creator === session.username) return true;
      const allowed = String(r.allowed_usernames || "").toLowerCase();
      if (allowed && allowed.includes(session.username.toLowerCase())) return true;
      return false;
    });

    res.json(
      filtered.map((r) => ({
        id: Number(r.id),
        title: String(r.title || ""),
        date: String(r.date || ""),
        attendees: String(r.attendees || ""),
        decisions: String(r.decisions || ""),
        category: String(r.category || "عمومی"),
        isPrivate: Boolean(Number(r.is_private || 0) === 1 || r.is_private === true),
        allowedUsernames: String(r.allowed_usernames || ""),
        externalAttendees: String(r.external_attendees || ""),
        createdBy: String(r.created_by || ""),
        createdByName: String(r.created_by_name || ""),
      }))
    );
  });

  const postMeetingMinutesHandler = asyncHandler(async (req, res) => {
    const db = getPool();
    await ensureMeetingsSchema(db);
    const actualTable = await resolveActualTableName(db, meetingsTable);
    const session: SessionPayload = (req as any).session;
    const body = {
      ...req.body,
      created_by: session.username,
      created_by_name: session.fullName || session.username,
      is_private: req.body?.isPrivate || req.body?.is_private ? 1 : 0,
      allowed_usernames: req.body?.allowedUsernames || req.body?.allowed_usernames || "",
      external_attendees: req.body?.externalAttendees || req.body?.external_attendees || "",
      category: req.body?.category || "عمومی",
    };
    const { row } = await insertRow(actualTable, meetingCols, body, session);
    res.status(201).json({
      id: Number(row.id),
      title: String(row.title || ""),
      date: String(row.date || ""),
      attendees: String(row.attendees || ""),
      decisions: String(row.decisions || ""),
      category: String(row.category || "عمومی"),
      isPrivate: Boolean(Number(row.is_private || 0) === 1),
      allowedUsernames: String(row.allowed_usernames || ""),
      externalAttendees: String(row.external_attendees || ""),
      createdBy: String(row.created_by || ""),
      createdByName: String(row.created_by_name || ""),
    });
  });

  const putMeetingMinutesHandler = asyncHandler(async (req, res) => {
    const id = parseIdParam(req);
    if (!id) return res.status(400).json({ message: "شناسه صورت‌جلسه الزامی است." });
    const db = getPool();
    await ensureMeetingsSchema(db);
    const actualTable = await resolveActualTableName(db, meetingsTable);
    const session: SessionPayload = (req as any).session;
    const isAdminOrGm = Boolean(session.isAdmin) || session.permissionLevel === 0 || session.permissionLevel >= 10;

    const [existing] = await db.execute<RowDataPacket[]>(
      `SELECT * FROM \`${actualTable}\` WHERE id = ? LIMIT 1`,
      [id]
    );
    if (!existing[0]) return res.status(404).json({ message: "صورت‌جلسه یافت نشد." });
    const r = existing[0];
    if (!isAdminOrGm && String(r.created_by || "").trim() !== session.username) {
      return res.status(403).json({ message: "شما اجازه ویرایش این صورت‌جلسه را ندارید." });
    }

    const body = {
      ...req.body,
      is_private: req.body?.isPrivate !== undefined ? (req.body.isPrivate ? 1 : 0) : r.is_private,
      allowed_usernames: req.body?.allowedUsernames !== undefined ? req.body.allowedUsernames : r.allowed_usernames,
      external_attendees: req.body?.externalAttendees !== undefined ? req.body.externalAttendees : (r.external_attendees || ""),
      category: req.body?.category || r.category || "عمومی",
    };
    await updateRowById(actualTable, "id", id, meetingCols, body, session);
    res.json({
      success: true,
      id,
      ...body,
      updated_by: session.username,
      updated_by_name: session.fullName,
    });
  });

  const deleteMeetingMinutesHandler = asyncHandler(async (req, res) => {
    const id = parseIdParam(req);
    if (!id) return res.status(400).json({ message: "شناسه صورت‌جلسه الزامی است." });
    const db = getPool();
    await ensureMeetingsSchema(db);
    const actualTable = await resolveActualTableName(db, meetingsTable);
    const session: SessionPayload = (req as any).session;
    const isAdminOrGm = Boolean(session.isAdmin) || session.permissionLevel === 0 || session.permissionLevel >= 10;

    const [existing] = await db.execute<RowDataPacket[]>(
      `SELECT * FROM \`${actualTable}\` WHERE id = ? LIMIT 1`,
      [id]
    );
    if (!existing[0]) return res.status(404).json({ message: "صورت‌جلسه یافت نشد." });
    const r = existing[0];
    if (!isAdminOrGm && String(r.created_by || "").trim() !== session.username) {
      return res.status(403).json({ message: "شما اجازه حذف این صورت‌جلسه را ندارید." });
    }

    await deleteRowById(actualTable, "id", id);
    res.json({ success: true, id });
  });

  router.get("/MeetingMinutes", requireAuth, getMeetingMinutesHandler);
  router.get("/meetingMinutes", requireAuth, getMeetingMinutesHandler);
  router.post("/MeetingMinutes", requireAuth, postMeetingMinutesHandler);
  router.post("/meetingMinutes", requireAuth, postMeetingMinutesHandler);
  router.put("/MeetingMinutes", requireAuth, putMeetingMinutesHandler);
  router.put("/MeetingMinutes/:id", requireAuth, putMeetingMinutesHandler);
  router.put("/meetingMinutes", requireAuth, putMeetingMinutesHandler);
  router.put("/meetingMinutes/:id", requireAuth, putMeetingMinutesHandler);
  router.delete("/MeetingMinutes", requireAuth, deleteMeetingMinutesHandler);
  router.delete("/MeetingMinutes/:id", requireAuth, deleteMeetingMinutesHandler);
  router.delete("/meetingMinutes", requireAuth, deleteMeetingMinutesHandler);
  router.delete("/meetingMinutes/:id", requireAuth, deleteMeetingMinutesHandler);


  registerSimpleCrud("/AnonymousSuggestions", "messages", "id", COLS.messages);
  registerSimpleCrud("/Permissions", "permissions", "id", COLS.permissions, {
    parseJsonFields: ["permissions"],
    orderBy: "id ASC",
    adminOnlyMutate: true,
  });
  registerSimpleCrud("/collabration", "collab_list", "id", COLS.collabList);
  registerSimpleCrud("/collabration-car-list", "collab_inventory_list", "id", COLS.collabInventory);
  registerSimpleCrud("/storage-center", "storage_center", "id", COLS.storageCenter, {
    orderBy: "updated_at DESC",
  });
  registerSimpleCrud("/storage-transactions", "storage_transactions", "id", COLS.storageTransactions, {
    orderBy: "date DESC",
    limit: 2000,
  });
  registerSimpleCrud("/AdCampaigns", "adCampaigns", "title", COLS.adCampaigns, {
    orderBy: "startDate DESC",
    limit: 2000,
  });
  registerSimpleCrud("/advertisment", "advertisements", "id", COLS.advertisements, {
    limit: 2000,
  });

  // Timesheets full CRUD (with summary JSON parsed)
  const timesheetCols = [
    "sheet_id",
    "organization",
    "title",
    "start_date",
    "end_date",
    "employee_name",
    "employee_code",
    "summary",
    "source",
    "last_updated",
  ] as const;

  router.get(
    "/timesheet",
    requireAuth,
    asyncHandler(async (_req, res) => {
      const db = getPool();
      const [sheets] = await db.query<RowDataPacket[]>(
        "SELECT * FROM employee_timesheets ORDER BY id DESC LIMIT 200"
      );
      for (const s of sheets) {
        s.summary = safeJsonParse(s.summary, s.summary);
      }
      res.json(sheets);
    })
  );

  router.post(
    "/timesheet",
    requireAuth,
    asyncHandler(async (req, res) => {
      const { row } = await insertRow("employee_timesheets", timesheetCols, req.body, (req as any).session);
      res.status(201).json(row);
    })
  );

  router.put(
    "/timesheet",
    requireAuth,
    asyncHandler(async (req, res) => {
      const id = parseIdParam(req);
      if (!id) return res.status(400).json({ message: "شناسه کارکرد الزامی است." });
      await updateRowById("employee_timesheets", "id", id, timesheetCols, req.body, (req as any).session);
      res.json({ ...req.body, id });
    })
  );

  router.delete(
    "/timesheet",
    requireAuth,
    asyncHandler(async (req, res) => {
      const id = parseIdParam(req);
      if (!id) return res.status(400).json({ message: "شناسه کارکرد الزامی است." });
      await deleteRowById("employee_timesheets", "id", id);
      res.json({ success: true });
    })
  );

  // Prices snapshot mutations
  const priceSnapshotCols = ["model_name", "minimum", "maximum", "average"] as const;
  router.post(
    "/prices",
    requireAuth,
    asyncHandler(async (req, res) => {
      const modelName = String(req.body?.car_model || req.body?.model_name || "").trim();
      const factoryPrice = Number(req.body?.factory_price ?? req.body?.minimum ?? 0);
      const marketPrice = Number(req.body?.market_price ?? req.body?.average ?? 0);
      const { row } = await insertRow("price_stats_snapshot", priceSnapshotCols, {
        model_name: modelName,
        minimum: factoryPrice,
        maximum: marketPrice,
        average: marketPrice,
      }, (req as any).session);
      invalidateReportCachePrefix("pub_prices");
      invalidateReportCachePrefix("pub_car_price_stats");
      res.status(201).json({ ...row, car_model: modelName, factory_price: factoryPrice, market_price: marketPrice });
    })
  );
  router.put(
    "/prices",
    requireAuth,
    asyncHandler(async (req, res) => {
      const id = parseIdParam(req);
      if (!id) return res.status(400).json({ message: "شناسه قیمت الزامی است." });
      const modelName = String(req.body?.car_model || req.body?.model_name || "").trim();
      const factoryPrice = Number(req.body?.factory_price ?? req.body?.minimum ?? 0);
      const marketPrice = Number(req.body?.market_price ?? req.body?.average ?? 0);
      await updateRowById("price_stats_snapshot", "id", id, priceSnapshotCols, {
        model_name: modelName,
        minimum: factoryPrice,
        maximum: marketPrice,
        average: marketPrice,
      }, (req as any).session);
      invalidateReportCachePrefix("pub_prices");
      invalidateReportCachePrefix("pub_car_price_stats");
      res.json({ ...req.body, id });
    })
  );
  router.delete(
    "/prices",
    requireAuth,
    asyncHandler(async (req, res) => {
      const id = parseIdParam(req);
      if (!id) return res.status(400).json({ message: "شناسه قیمت الزامی است." });
      await deleteRowById("price_stats_snapshot", "id", id);
      invalidateReportCachePrefix("pub_prices");
      invalidateReportCachePrefix("pub_car_price_stats");
      res.json({ success: true });
    })
  );

  // Customer journal updates & deletes
  router.put(
    "/CustomerJournals",
    requireAuth,
    asyncHandler(async (req, res) => {
      const id = parseIdParam(req);
      if (!id) return res.status(400).json({ message: "شناسه یادداشت الزامی است." });
      await updateRowById("customerjournal", "userId", id, COLS.customerJournal, req.body, (req as any).session);
      res.json({ ...req.body, id });
    })
  );

  // Call logs alias (indexed phone lookup)
  router.get(
    "/calllog",
    requireAuth,
    asyncHandler(async (req, res) => {
      const db = getPool();
      const table = await resolveActualTableName(db, "crm_call_logs");
      const cols = await getTableColumns(table);
      const destCol = findColumnCI(cols, ["destination", "calleeNumber", "callee"]);
      const opCol = findColumnCI(cols, ["operator", "callerNumber", "caller"]);
      const cidCol = findColumnCI(cols, ["cid"]);
      const idCol = findColumnCI(cols, ["id"]);
      const orderSql = idCol ? `ORDER BY \`${idCol}\` DESC` : "";
      const limit = getPositiveLimit(req.query.limit, 500, 5000);
      const num = String(req.query.number || "").replace(/\D/g, "");
      if (num) {
        const conds: string[] = [];
        const params: SqlValue[] = [];
        if (num.length >= 10) {
          const variants = buildPhoneLookupVariants(num);
          const ph = variants.map(() => "?").join(", ");
          if (destCol) { conds.push(`\`${destCol}\` IN (${ph})`); params.push(...variants); }
          if (opCol) { conds.push(`\`${opCol}\` IN (${ph})`); params.push(...variants); }
          if (cidCol) { conds.push(`\`${cidCol}\` = ?`); params.push(num); }
        } else {
          const like = `%${num}`;
          if (destCol) { conds.push(`\`${destCol}\` LIKE ?`); params.push(like); }
          if (opCol) { conds.push(`\`${opCol}\` LIKE ?`); params.push(like); }
          if (cidCol) { conds.push(`\`${cidCol}\` LIKE ?`); params.push(like); }
        }
        if (conds.length === 0) return res.json([]);
        const [rows] = await db.execute<RowDataPacket[]>(
          `SELECT * FROM \`${table}\` WHERE ${conds.join(" OR ")} ${orderSql} LIMIT ${Math.min(limit, 500)}`,
          params
        );
        return res.json(rows);
      }
      const [rows] = await db.query<RowDataPacket[]>(
        `SELECT * FROM \`${table}\` ${orderSql} LIMIT ${limit}`
      );
      res.json(rows);
    })
  );

  // Helper to resolve call log schema consistently across call_score, voip-summary, and unanswered-calls
  const getCallLogsSchema = async () => {
    const db = getPool();
    const table = await resolveActualTableName(db, "crm_call_logs");
    const cols = await getTableColumns(table);
    const colTypes = await getTableColumnTypes(table);
    const opCol = findColumnCI(cols, ["operator", "callerNumber", "caller", "src"]);
    const destCol = findColumnCI(cols, ["destination", "calleeNumber", "callee", "dst", "agent", "extension"]);
    const dirCol = findColumnCI(cols, ["direction", "callType", "call_type", "type"]);
    const timeCol = findColumnCI(cols, ["callTime", "call_time", "created_at", "createdAt", "timestamp", "date", "callDate"]);
    const fallbackTimeCol = timeCol !== "created_at" ? findColumnCI(cols, ["created_at", "createdAt"]) : undefined;
    const durCol = findColumnCI(cols, ["callDuration", "call_duration", "duration", "billsec", "talkTime", "talk_time"]);
    const waitCol = findColumnCI(cols, ["waitingTime", "waiting_time", "waitTime", "wait_time", "queueTime", "queue_time"]);
    const causeCol = findColumnCI(cols, ["disconnectionCause", "disconnection_cause", "disposition", "status"]);
    const cidCol = findColumnCI(cols, ["cid", "call_id", "uniqueid"]);
    const idCol = findColumnCI(cols, ["id"]);

    const timeExpr = timeCol
      ? fallbackTimeCol
        ? `COALESCE(${buildSqlTimestampExpr(timeCol, colTypes.get(timeCol))}, ${buildSqlTimestampExpr(fallbackTimeCol, colTypes.get(fallbackTimeCol))})`
        : buildSqlTimestampExpr(timeCol, colTypes.get(timeCol))
      : null;

    const durExpr = durCol ? buildSqlNumberExpr(durCol, colTypes.get(durCol)) : "0";
    const waitExpr = waitCol ? buildSqlNumberExpr(waitCol, colTypes.get(waitCol)) : "0";

    // Match utils/customerCallAnalytics.ts: answered if talk duration > 0 OR NORMAL_CLEARING
    const isAnsweredExpr = causeCol
      ? `(${durExpr} > 0 OR UPPER(COALESCE(\`${causeCol}\`, '')) = 'NORMAL_CLEARING')`
      : durCol
        ? `(${durExpr} > 0)`
        : "1 = 1";

    // Match extractResponderIdentifier: OUTBOUND -> operator (fallback dest), INBOUND/default -> destination (fallback operator)
    let agentExpr = "NULL";
    if (opCol && destCol && dirCol) {
      agentExpr = `CASE
        WHEN LOWER(COALESCE(\`${dirCol}\`, '')) LIKE '%out%' THEN COALESCE(NULLIF(TRIM(\`${opCol}\`), ''), NULLIF(TRIM(\`${destCol}\`), ''))
        ELSE COALESCE(NULLIF(TRIM(\`${destCol}\`), ''), NULLIF(TRIM(\`${opCol}\`), ''))
      END`;
    } else if (destCol && opCol) {
      agentExpr = `COALESCE(NULLIF(TRIM(\`${destCol}\`), ''), NULLIF(TRIM(\`${opCol}\`), ''))`;
    } else if (opCol) {
      agentExpr = `NULLIF(TRIM(\`${opCol}\`), '')`;
    } else if (destCol) {
      agentExpr = `NULLIF(TRIM(\`${destCol}\`), '')`;
    }

    const customerPhoneExpr =
      opCol && destCol && dirCol
        ? `CASE
            WHEN LOWER(COALESCE(\`${dirCol}\`, '')) LIKE '%out%' THEN COALESCE(NULLIF(TRIM(\`${destCol}\`), ''), NULLIF(TRIM(\`${opCol}\`), ''))
            ELSE COALESCE(NULLIF(TRIM(\`${opCol}\`), ''), NULLIF(TRIM(\`${destCol}\`), ''))
          END`
        : opCol
          ? `NULLIF(TRIM(\`${opCol}\`), '')`
          : destCol
            ? `NULLIF(TRIM(\`${destCol}\`), '')`
            : "NULL";

    const isOutboundExpr = dirCol ? `LOWER(COALESCE(\`${dirCol}\`, '')) LIKE '%out%'` : "0 = 1";
    const isNativeTime = Boolean(
      timeCol && ["datetime", "timestamp", "date"].includes(colTypes.get(timeCol) || "")
    );

    return {
      db,
      table,
      cols,
      colTypes,
      opCol,
      destCol,
      dirCol,
      timeCol,
      durCol,
      waitCol,
      causeCol,
      cidCol,
      idCol,
      timeExpr,
      durExpr,
      waitExpr,
      isAnsweredExpr,
      agentExpr,
      customerPhoneExpr,
      isOutboundExpr,
      isNativeTime,
    };
  };

  // Operator Call Scores — direction-aware, case-insensitive, resilient timestamps (cached 60s)
  router.get(
    "/call_score",
    requireAuth,
    asyncHandler(async (req, res) => {
      const bypass = String(req.query.refresh || "") === "1";
      const data = await getCachedReport("call_score", 60_000, bypass, async () => {
        const s = await getCallLogsSchema();
        if (s.agentExpr === "NULL") return [];

        const tsCheck = (cond: string) => (s.timeExpr ? `(${s.timeExpr} IS NOT NULL AND ${cond})` : "1 = 0");

        const [rows] = await s.db.query<RowDataPacket[]>(`
          SELECT
            agent_name,
            SUM(CASE WHEN is_answered = 1 AND ${tsCheck("call_ts >= CURDATE()")} THEN 1 ELSE 0 END) AS successful_calls_1_day,
            SUM(CASE WHEN is_answered = 1 AND ${tsCheck("call_ts >= DATE_SUB(CURDATE(), INTERVAL 1 DAY) AND call_ts < CURDATE()")} THEN 1 ELSE 0 END) AS successful_calls_yesterday,
            SUM(CASE WHEN is_answered = 1 AND ${tsCheck("call_ts >= DATE_SUB(CURDATE(), INTERVAL 7 DAY)")} THEN 1 ELSE 0 END) AS successful_calls_1_week,
            SUM(CASE WHEN is_answered = 1 AND ${tsCheck("call_ts >= DATE_SUB(CURDATE(), INTERVAL 28 DAY)")} THEN 1 ELSE 0 END) AS successful_calls_4_weeks,
            SUM(CASE WHEN is_answered = 1 AND ${tsCheck("call_ts >= DATE_SUB(CURDATE(), INTERVAL 56 DAY)")} THEN 1 ELSE 0 END) AS successful_calls_8_weeks,
            SUM(CASE WHEN is_answered = 1 AND ${tsCheck("call_ts >= DATE_SUB(CURDATE(), INTERVAL 84 DAY)")} THEN 1 ELSE 0 END) AS successful_calls_12_weeks,
            SUM(CASE WHEN is_answered = 1 AND ${tsCheck("call_ts >= DATE_SUB(CURDATE(), INTERVAL 168 DAY)")} THEN 1 ELSE 0 END) AS successful_calls_24_weeks,
            SUM(CASE WHEN is_answered = 1 THEN 1 ELSE 0 END) AS total_successful_all_time,
            COUNT(*) AS total_calls_all_time,
            SUM(CASE WHEN is_answered = 1 THEN talk_sec ELSE 0 END) AS total_talk_seconds,
            MAX(call_ts) AS last_call_at
          FROM (
            SELECT
              ${s.agentExpr} AS agent_name,
              ${s.isAnsweredExpr} AS is_answered,
              ${s.durExpr} AS talk_sec,
              ${s.timeExpr || "NULL"} AS call_ts
            FROM \`${s.table}\`
          ) AS t
          WHERE agent_name IS NOT NULL
            AND agent_name <> ''
            AND LOWER(agent_name) NOT IN ('unknown', 'anonymous', 'null', 'none')
          GROUP BY agent_name
          ORDER BY successful_calls_1_week DESC, successful_calls_4_weeks DESC, total_successful_all_time DESC
          LIMIT 100
        `);

        const agents = rows.map((r) => ({
          report_type: "agent" as const,
          agent_name: String(r.agent_name || "").trim(),
          successful_calls_1_day: Number(r.successful_calls_1_day || 0),
          successful_calls_yesterday: Number(r.successful_calls_yesterday || 0),
          successful_calls_1_week: Number(r.successful_calls_1_week || 0),
          successful_calls_4_weeks: Number(r.successful_calls_4_weeks || 0),
          successful_calls_8_weeks: Number(r.successful_calls_8_weeks || 0),
          successful_calls_12_weeks: Number(r.successful_calls_12_weeks || 0),
          successful_calls_24_weeks: Number(r.successful_calls_24_weeks || 0),
          total_successful_all_time: Number(r.total_successful_all_time || 0),
          total_calls_all_time: Number(r.total_calls_all_time || 0),
          total_talk_seconds: Math.round(Number(r.total_talk_seconds || 0)),
          last_call_at: r.last_call_at ? String(r.last_call_at) : null,
        }));

        const lastCallDates = agents
          .map((a) => a.last_call_at)
          .filter((v): v is string => Boolean(v))
          .sort();
        const latestCallAt = lastCallDates.length ? lastCallDates[lastCallDates.length - 1] : null;

        const totalRow = {
          report_type: "total" as const,
          agent_name: "ALL_AGENTS",
          successful_calls_1_day: agents.reduce((sum, a) => sum + a.successful_calls_1_day, 0),
          successful_calls_yesterday: agents.reduce((sum, a) => sum + a.successful_calls_yesterday, 0),
          successful_calls_1_week: agents.reduce((sum, a) => sum + a.successful_calls_1_week, 0),
          successful_calls_4_weeks: agents.reduce((sum, a) => sum + a.successful_calls_4_weeks, 0),
          successful_calls_8_weeks: agents.reduce((sum, a) => sum + a.successful_calls_8_weeks, 0),
          successful_calls_12_weeks: agents.reduce((sum, a) => sum + a.successful_calls_12_weeks, 0),
          successful_calls_24_weeks: agents.reduce((sum, a) => sum + a.successful_calls_24_weeks, 0),
          total_successful_all_time: agents.reduce((sum, a) => sum + a.total_successful_all_time, 0),
          total_calls_all_time: agents.reduce((sum, a) => sum + a.total_calls_all_time, 0),
          total_talk_seconds: agents.reduce((sum, a) => sum + a.total_talk_seconds, 0),
          last_call_at: latestCallAt,
        };

        return [totalRow, ...agents];
      });
      res.json(data);
    })
  );

  // Full-database fast survey query (scans ONLY survey rows across ENTIRE customerjournal + crm_survey_submissions)
  router.get(
    "/surveys/all",
    requireAuth,
    asyncHandler(async (req, res) => {
      const bypass = String(req.query.refresh || "") === "1";
      const limit = getPositiveLimit(req.query.limit, 10000, 25000);
      const cacheKey = `surveys_all_${limit}`;
      const payload = await getCachedReport(cacheKey, 45_000, bypass, async () => {
        const db = getPool();
        const journalTable = await resolveActualTableName(db, "customerjournal");
        const jCols = await getTableColumns(journalTable);
        const contentCol = findColumnCI(jCols, ["content", "note", "body", "description"]);
        const userIdCol = findColumnCI(jCols, ["userId", "user_id", "customer_id", "customerId"]);
        const authorCol = findColumnCI(jCols, ["author", "created_by_name", "created_by", "agent"]);
        const createdCol = findColumnCI(jCols, ["createdAt", "created_at", "date", "timestamp"]);
        const idCol = findColumnCI(jCols, ["id"]);

        const journalSurveys: Array<Record<string, any>> = [];
        let totalJournalSurveys = 0;

        if (contentCol) {
          const whereSql = SURVEY_SQL_WHERE(contentCol);
          const selectParts = [
            idCol ? `\`${idCol}\` AS id` : "NULL AS id",
            userIdCol ? `\`${userIdCol}\` AS userId` : "NULL AS userId",
            authorCol ? `\`${authorCol}\` AS author` : "'' AS author",
            `\`${contentCol}\` AS content`,
            createdCol ? `\`${createdCol}\` AS createdAt` : "NULL AS createdAt",
          ];
          const orderSql = createdCol
            ? `ORDER BY \`${createdCol}\` DESC`
            : idCol
              ? `ORDER BY \`${idCol}\` DESC`
              : "";

          const countRes = await db.query<RowDataPacket[]>(
            `SELECT COUNT(*) AS total FROM \`${journalTable}\` WHERE ${whereSql}`
          );
          const rowsRes = await db.query<RowDataPacket[]>(
            `SELECT ${selectParts.join(", ")} FROM \`${journalTable}\` WHERE ${whereSql} ${orderSql} LIMIT ${limit}`
          );
          totalJournalSurveys = Number(countRes[0][0]?.total || 0);
          for (const r of rowsRes[0]) {
            journalSurveys.push({
              id: r.id ?? undefined,
              userId: r.userId !== null && r.userId !== undefined ? Number(r.userId) : undefined,
              author: String(r.author || "کارشناس"),
              content: String(r.content || ""),
              createdAt: r.createdAt ? String(r.createdAt) : "",
              source: "customerjournal",
            });
          }
        }

        // Merge any structured records in crm_survey_submissions that are not already in journalSurveys
        let submissionSurveysCount = 0;
        try {
          const [subRows] = await db.query<RowDataPacket[]>(
            `SELECT id, customer_phone, template_kind, average_score, payload_json, updated_at FROM crm_survey_submissions ORDER BY updated_at DESC LIMIT 5000`
          );
          submissionSurveysCount = subRows.length;
          if (subRows.length > 0) {
            const contactsTable = await resolveActualTableName(db, "contacts");
            const phoneToUserId = new Map<string, number>();
            const phones = Array.from(
              new Set(
                subRows
                  .map((r) => String(r.customer_phone || "").replace(/\D/g, ""))
                  .filter((d) => d.length >= 10)
                  .map((d) => d.slice(-10))
              )
            );
            if (phones.length > 0) {
              const cCols = await getTableColumns(contactsTable);
              const cIdCol = findColumnCI(cCols, ["id"]);
              const cNumCol = findColumnCI(cCols, ["Number", "phone", "mobile"]);
              if (cIdCol && cNumCol) {
                for (let i = 0; i < phones.length; i += 80) {
                  const chunk = phones.slice(i, i + 80);
                  const vars = chunk.flatMap((p10) => buildPhoneLookupVariants(p10));
                  const ph = vars.map(() => "?").join(", ");
                  const [cRows] = await db.execute<RowDataPacket[]>(
                    `SELECT \`${cIdCol}\` AS id, \`${cNumCol}\` AS phone FROM \`${contactsTable}\` WHERE \`${cNumCol}\` IN (${ph})`,
                    vars
                  );
                  for (const c of cRows) {
                    const p = String(c.phone || "").replace(/\D/g, "");
                    const p10 = p.length >= 10 ? p.slice(-10) : p;
                    if (p10 && !phoneToUserId.has(p10)) {
                      phoneToUserId.set(p10, Number(c.id));
                    }
                  }
                }
              }
            }

            const existingSignatures = new Set(
              journalSurveys.map((j) => `${j.userId || ""}|${String(j.content || "").slice(0, 60)}`)
            );
            for (const sub of subRows) {
              const parsed: any = safeJsonParse(sub.payload_json, null);
              if (!parsed) continue;
              const pDigits = String(sub.customer_phone || parsed.customerPhone || "").replace(/\D/g, "");
              const p10 = pDigits.length >= 10 ? pDigits.slice(-10) : pDigits;
              const userId = parsed.userId ? Number(parsed.userId) : (p10 ? phoneToUserId.get(p10) : undefined);
              const summaryContent =
                typeof parsed.journalContent === "string" && parsed.journalContent.trim()
                  ? parsed.journalContent
                  : `📋 گزارش نظرسنجی ${sub.template_kind === "delivery" ? "🚗 نظرسنجی تحویل خودرو" : ""}\nمیانگین امتیاز: ${sub.average_score ?? parsed.averageScore ?? "-"}\nتوضیحات: ${parsed.comment || ""}`;
              const sig = `${userId || ""}|${summaryContent.slice(0, 60)}`;
              if (existingSignatures.has(sig)) continue;
              existingSignatures.add(sig);
              journalSurveys.push({
                id: `sub_${sub.id}`,
                userId,
                customerNumber: sub.customer_phone || undefined,
                author: String(parsed.author || parsed.submittedBy || "نظرسنجی آنلاین"),
                content: summaryContent,
                createdAt: String(parsed.submittedAt || parsed.createdAt || sub.updated_at || ""),
                source: "crm_survey_submissions",
              });
            }
          }
        } catch {
          // crm_survey_submissions may not exist yet — safe to ignore
        }

        return {
          generatedAt: new Date().toISOString(),
          totalSurveys: journalSurveys.length,
          totalJournalSurveys,
          submissionSurveysCount,
          surveys: journalSurveys,
        };
      });
      res.json(payload);
    })
  );

  // Server-side authoritative VoIP call analytics summary across ENTIRE crm_call_logs (cached 60s)
  router.get(
    "/reports/voip-summary",
    requireAuth,
    asyncHandler(async (req, res) => {
      const bypass = String(req.query.refresh || "") === "1";
      const fromBound = parseIsoDateBound(req.query.dateFrom, false);
      const toBound = parseIsoDateBound(req.query.dateTo, true);
      const cacheKey = `voip_summary_${fromBound || "all"}_${toBound || "all"}`;

      const summary = await getCachedReport(cacheKey, 60_000, bypass, async () => {
        const s = await getCallLogsSchema();
        const whereParts: string[] = [];
        const params: SqlValue[] = [];
        if (s.timeExpr && fromBound) {
          whereParts.push(`${s.timeExpr} >= ?`);
          params.push(fromBound);
        }
        if (s.timeExpr && toBound) {
          whereParts.push(`${s.timeExpr} <= ?`);
          params.push(toBound);
        }
        const whereSql = whereParts.length ? `WHERE ${whereParts.join(" AND ")}` : "";
        const callHourExpr = s.timeExpr ? `HOUR(${s.timeExpr})` : "NULL";
        const callMinExpr = s.timeExpr ? `MINUTE(${s.timeExpr})` : "0";
        const timeOfDayExpr = s.timeExpr ? `(${callHourExpr} * 60 + ${callMinExpr})` : "NULL";
        const workHoursExpr = s.timeExpr ? `(${timeOfDayExpr} >= 510 AND ${timeOfDayExpr} < 1200)` : "0 = 1";
        const dateExpr = s.timeExpr ? `DATE_FORMAT(${s.timeExpr}, '%Y-%m-%d')` : "NULL";

        const subQuery = `
          SELECT
            ${s.agentExpr} AS agent_name,
            ${s.customerPhoneExpr} AS customer_phone,
            ${s.isAnsweredExpr} AS is_answered,
            ${s.isOutboundExpr} AS is_outbound,
            ${s.durExpr} AS talk_sec,
            ${s.waitExpr} AS wait_sec,
            ${s.cidCol ? `\`${s.cidCol}\`` : "NULL"} AS cid,
            ${s.timeExpr || "NULL"} AS call_ts
          FROM \`${s.table}\`
          ${whereSql}
        `;

        const [totalsRes, respondersRes, hourlyRes, dailyRes, customersRes] = await runSettledSequential([
          () => s.db.execute<RowDataPacket[]>(`
            SELECT
              COUNT(*) AS total_legs,
              ${s.cidCol ? "COUNT(DISTINCT NULLIF(TRIM(cid), ''))" : "COUNT(*)"} AS total_calls,
              SUM(CASE WHEN is_answered = 1 THEN 1 ELSE 0 END) AS answered_calls,
              SUM(CASE WHEN is_answered = 0 THEN 1 ELSE 0 END) AS unanswered_calls,
              SUM(CASE WHEN is_outbound = 0 THEN 1 ELSE 0 END) AS inbound_calls,
              SUM(CASE WHEN is_outbound = 1 THEN 1 ELSE 0 END) AS outbound_calls,
              SUM(CASE WHEN is_answered = 1 THEN talk_sec ELSE 0 END) AS total_talk_seconds,
              AVG(CASE WHEN is_answered = 1 AND talk_sec > 0 THEN talk_sec ELSE NULL END) AS avg_talk_seconds,
              AVG(CASE WHEN wait_sec > 0 THEN wait_sec ELSE NULL END) AS avg_wait_seconds,
              SUM(CASE WHEN call_ts IS NOT NULL AND (HOUR(call_ts) * 60 + MINUTE(call_ts)) >= 510 AND (HOUR(call_ts) * 60 + MINUTE(call_ts)) < 1200 THEN 1 ELSE 0 END) AS working_hours_calls,
              SUM(CASE WHEN call_ts IS NOT NULL AND ((HOUR(call_ts) * 60 + MINUTE(call_ts)) < 510 OR (HOUR(call_ts) * 60 + MINUTE(call_ts)) >= 1200) THEN 1 ELSE 0 END) AS off_hours_calls,
              MAX(call_ts) AS latest_call_at
            FROM (${subQuery}) AS x
          `, params),
          () => s.db.execute<RowDataPacket[]>(`
            SELECT
              agent_name,
              COUNT(*) AS total_calls,
              SUM(CASE WHEN is_answered = 1 THEN 1 ELSE 0 END) AS answered_count,
              SUM(CASE WHEN is_answered = 0 THEN 1 ELSE 0 END) AS unanswered_count,
              SUM(CASE WHEN is_outbound = 0 THEN 1 ELSE 0 END) AS inbound_count,
              SUM(CASE WHEN is_outbound = 1 THEN 1 ELSE 0 END) AS outbound_count,
              SUM(CASE WHEN is_answered = 1 THEN talk_sec ELSE 0 END) AS total_talk_seconds,
              AVG(CASE WHEN is_answered = 1 AND talk_sec > 0 THEN talk_sec ELSE NULL END) AS avg_talk_seconds,
              AVG(CASE WHEN wait_sec > 0 THEN wait_sec ELSE NULL END) AS avg_wait_seconds,
              MAX(call_ts) AS last_call_at
            FROM (${subQuery}) AS x
            WHERE agent_name IS NOT NULL AND agent_name <> '' AND LOWER(agent_name) NOT IN ('unknown', 'anonymous', 'null', 'none')
            GROUP BY agent_name
            ORDER BY answered_count DESC, total_talk_seconds DESC
            LIMIT 60
          `, params),
          () => s.db.execute<RowDataPacket[]>(`
            SELECT
              HOUR(call_ts) AS hour_bucket,
              COUNT(*) AS total,
              SUM(CASE WHEN is_answered = 1 THEN 1 ELSE 0 END) AS answered,
              SUM(CASE WHEN is_answered = 0 THEN 1 ELSE 0 END) AS unanswered,
              SUM(CASE WHEN is_outbound = 0 THEN 1 ELSE 0 END) AS inbound,
              SUM(CASE WHEN is_outbound = 1 THEN 1 ELSE 0 END) AS outbound
            FROM (${subQuery}) AS x
            WHERE call_ts IS NOT NULL
            GROUP BY hour_bucket
            ORDER BY hour_bucket ASC
          `, params),
          () => s.db.execute<RowDataPacket[]>(`
            SELECT
              DATE_FORMAT(call_ts, '%Y-%m-%d') AS day_key,
              COUNT(*) AS total,
              SUM(CASE WHEN is_answered = 1 THEN 1 ELSE 0 END) AS answered,
              SUM(CASE WHEN is_answered = 0 THEN 1 ELSE 0 END) AS unanswered,
              SUM(CASE WHEN is_outbound = 0 THEN 1 ELSE 0 END) AS inbound,
              SUM(CASE WHEN is_outbound = 1 THEN 1 ELSE 0 END) AS outbound
            FROM (${subQuery}) AS x
            WHERE call_ts IS NOT NULL
            GROUP BY day_key
            ORDER BY day_key DESC
            LIMIT 30
          `, params),
          () => s.db.execute<RowDataPacket[]>(`
            SELECT
              customer_phone AS phone,
              COUNT(*) AS total_attempts,
              SUM(CASE WHEN is_answered = 1 THEN 1 ELSE 0 END) AS answered_count,
              SUM(CASE WHEN is_answered = 0 THEN 1 ELSE 0 END) AS unanswered_count,
              SUM(CASE WHEN is_answered = 1 THEN talk_sec ELSE 0 END) AS total_talk_seconds,
              MAX(call_ts) AS last_call_at
            FROM (${subQuery}) AS x
            WHERE customer_phone IS NOT NULL AND LENGTH(customer_phone) >= 7
            GROUP BY customer_phone
            ORDER BY total_attempts DESC
            LIMIT 30
          `, params),
        ]);

        const rowsOf = (r: PromiseSettledResult<[RowDataPacket[], any]>) =>
          r.status === "fulfilled" ? r.value[0] : [];

        const t: Record<string, any> = rowsOf(totalsRes)[0] || {};
        // Suppress unused-var lint warnings cleanly
        void workHoursExpr;
        void dateExpr;

        return {
          generatedAt: new Date().toISOString(),
          totals: {
            totalLegs: Number(t.total_legs || 0),
            totalCalls: Number(t.total_calls || 0),
            answeredCalls: Number(t.answered_calls || 0),
            unansweredCalls: Number(t.unanswered_calls || 0),
            inboundCalls: Number(t.inbound_calls || 0),
            outboundCalls: Number(t.outbound_calls || 0),
            totalTalkSeconds: Math.round(Number(t.total_talk_seconds || 0)),
            avgTalkSeconds: Math.round(Number(t.avg_talk_seconds || 0)),
            avgWaitSeconds: Math.round(Number(t.avg_wait_seconds || 0)),
            workingHoursCalls: Number(t.working_hours_calls || 0),
            offHoursCalls: Number(t.off_hours_calls || 0),
            latestCallAt: t.latest_call_at ? String(t.latest_call_at) : null,
          },
          byResponder: rowsOf(respondersRes).map((r) => ({
            agent: String(r.agent_name || ""),
            totalCalls: Number(r.total_calls || 0),
            answeredCount: Number(r.answered_count || 0),
            unansweredCount: Number(r.unanswered_count || 0),
            inboundCount: Number(r.inbound_count || 0),
            outboundCount: Number(r.outbound_count || 0),
            totalTalkSeconds: Math.round(Number(r.total_talk_seconds || 0)),
            avgTalkSeconds: Math.round(Number(r.avg_talk_seconds || 0)),
            avgWaitSeconds: Math.round(Number(r.avg_wait_seconds || 0)),
            lastCallAt: r.last_call_at ? String(r.last_call_at) : null,
          })),
          hourly: rowsOf(hourlyRes).map((r) => ({
            hour: Number(r.hour_bucket || 0),
            total: Number(r.total || 0),
            answered: Number(r.answered || 0),
            unanswered: Number(r.unanswered || 0),
            inbound: Number(r.inbound || 0),
            outbound: Number(r.outbound || 0),
          })),
          dailyTrend: rowsOf(dailyRes)
            .map((r) => ({
              date: String(r.day_key || ""),
              total: Number(r.total || 0),
              answered: Number(r.answered || 0),
              unanswered: Number(r.unanswered || 0),
              inbound: Number(r.inbound || 0),
              outbound: Number(r.outbound || 0),
            }))
            .reverse(),
          topCustomers: rowsOf(customersRes).map((r) => ({
            phone: String(r.phone || ""),
            totalAttempts: Number(r.total_attempts || 0),
            answeredCount: Number(r.answered_count || 0),
            unansweredCount: Number(r.unanswered_count || 0),
            totalTalkSeconds: Math.round(Number(r.total_talk_seconds || 0)),
            lastCallAt: r.last_call_at ? String(r.last_call_at) : null,
          })),
        };
      });
      res.json(summary);
    })
  );

  // Server-side authoritative unanswered/missed calls summary across ENTIRE crm_call_logs (cached 45s)
  router.get(
    "/reports/unanswered-calls",
    requireAuth,
    asyncHandler(async (req, res) => {
      const bypass = String(req.query.refresh || "") === "1";
      const fromBound = parseIsoDateBound(req.query.dateFrom, false);
      const toBound = parseIsoDateBound(req.query.dateTo, true);
      const limit = getPositiveLimit(req.query.limit, 250, 500);
      const cacheKey = `unanswered_${fromBound || "all"}_${toBound || "all"}_${limit}`;

      const result = await getCachedReport(cacheKey, 45_000, bypass, async () => {
        const s = await getCallLogsSchema();
        const whereParts: string[] = [];
        const params: SqlValue[] = [];
        if (s.timeExpr && fromBound) {
          whereParts.push(`${s.timeExpr} >= ?`);
          params.push(fromBound);
        }
        if (s.timeExpr && toBound) {
          whereParts.push(`${s.timeExpr} <= ?`);
          params.push(toBound);
        }
        const whereSql = whereParts.length ? `WHERE ${whereParts.join(" AND ")}` : "";
        const unansweredWhere = whereParts.length
          ? `WHERE ${whereParts.join(" AND ")} AND NOT (${s.isAnsweredExpr})`
          : `WHERE NOT (${s.isAnsweredExpr})`;
        const orderSql = s.idCol ? `ORDER BY \`${s.idCol}\` DESC` : "";

        const [totalsRes, hourlyRes, topPhonesRes, recentRes] = await runSettledSequential([
          () => s.db.execute<RowDataPacket[]>(`
            SELECT
              COUNT(*) AS total_calls,
              SUM(CASE WHEN is_answered = 1 THEN 1 ELSE 0 END) AS answered,
              SUM(CASE WHEN is_answered = 0 THEN 1 ELSE 0 END) AS unanswered,
              SUM(CASE WHEN is_answered = 0 AND is_outbound = 0 THEN 1 ELSE 0 END) AS inbound_unanswered,
              SUM(CASE WHEN is_answered = 0 AND is_outbound = 1 THEN 1 ELSE 0 END) AS outbound_unanswered,
              SUM(CASE WHEN is_answered = 0 AND call_ts IS NOT NULL AND (HOUR(call_ts) * 60 + MINUTE(call_ts)) >= 510 AND (HOUR(call_ts) * 60 + MINUTE(call_ts)) < 1200 THEN 1 ELSE 0 END) AS working_hours_unanswered,
              SUM(CASE WHEN is_answered = 0 AND call_ts IS NOT NULL AND (HOUR(call_ts) * 60 + MINUTE(call_ts)) < 510 THEN 1 ELSE 0 END) AS before_work_unanswered,
              SUM(CASE WHEN is_answered = 0 AND call_ts IS NOT NULL AND (HOUR(call_ts) * 60 + MINUTE(call_ts)) >= 1200 THEN 1 ELSE 0 END) AS after_work_unanswered,
              AVG(CASE WHEN is_answered = 0 AND wait_sec > 0 THEN wait_sec ELSE NULL END) AS avg_wait_sec
            FROM (
              SELECT
                ${s.isAnsweredExpr} AS is_answered,
                ${s.isOutboundExpr} AS is_outbound,
                ${s.waitExpr} AS wait_sec,
                ${s.timeExpr || "NULL"} AS call_ts
              FROM \`${s.table}\`
              ${whereSql}
            ) AS x
          `, params),
          () => s.db.execute<RowDataPacket[]>(`
            SELECT
              HOUR(call_ts) AS hour_bucket,
              COUNT(*) AS total,
              SUM(CASE WHEN is_outbound = 0 THEN 1 ELSE 0 END) AS inbound,
              SUM(CASE WHEN is_outbound = 1 THEN 1 ELSE 0 END) AS outbound
            FROM (
              SELECT
                ${s.isOutboundExpr} AS is_outbound,
                ${s.timeExpr || "NULL"} AS call_ts
              FROM \`${s.table}\`
              ${unansweredWhere}
            ) AS x
            WHERE call_ts IS NOT NULL
            GROUP BY hour_bucket
            ORDER BY hour_bucket ASC
          `, params),
          () => s.db.execute<RowDataPacket[]>(`
            SELECT
              customer_phone AS phone,
              COUNT(*) AS unanswered_count,
              AVG(CASE WHEN wait_sec > 0 THEN wait_sec ELSE NULL END) AS avg_wait_sec,
              MAX(call_ts) AS last_call_at
            FROM (
              SELECT
                ${s.customerPhoneExpr} AS customer_phone,
                ${s.waitExpr} AS wait_sec,
                ${s.timeExpr || "NULL"} AS call_ts
              FROM \`${s.table}\`
              ${unansweredWhere}
            ) AS x
            WHERE customer_phone IS NOT NULL AND LENGTH(customer_phone) >= 7
            GROUP BY customer_phone
            ORDER BY unanswered_count DESC
            LIMIT 30
          `, params),
          () => s.db.execute<RowDataPacket[]>(
            `SELECT * FROM \`${s.table}\` ${unansweredWhere} ${orderSql} LIMIT ${limit}`,
            params
          ),
        ]);

        const rowsOf = (r: PromiseSettledResult<[RowDataPacket[], any]>) =>
          r.status === "fulfilled" ? r.value[0] : [];

        const t: Record<string, any> = rowsOf(totalsRes)[0] || {};
        const beforeWork = Number(t.before_work_unanswered || 0);
        const afterWork = Number(t.after_work_unanswered || 0);

        return {
          generatedAt: new Date().toISOString(),
          totals: {
            totalCalls: Number(t.total_calls || 0),
            answered: Number(t.answered || 0),
            unanswered: Number(t.unanswered || 0),
            inboundUnanswered: Number(t.inbound_unanswered || 0),
            outboundUnanswered: Number(t.outbound_unanswered || 0),
            workingHoursUnanswered: Number(t.working_hours_unanswered || 0),
            offHoursUnanswered: beforeWork + afterWork,
            beforeWorkUnanswered: beforeWork,
            afterWorkUnanswered: afterWork,
            avgWaitSec: Math.round(Number(t.avg_wait_sec || 0)),
          },
          hourly: rowsOf(hourlyRes).map((r) => ({
            hour: Number(r.hour_bucket || 0),
            total: Number(r.total || 0),
            inbound: Number(r.inbound || 0),
            outbound: Number(r.outbound || 0),
          })),
          topPhones: rowsOf(topPhonesRes).map((r) => ({
            phone: String(r.phone || ""),
            unansweredCount: Number(r.unanswered_count || 0),
            avgWaitSec: Math.round(Number(r.avg_wait_sec || 0)),
            lastCallAt: r.last_call_at ? String(r.last_call_at) : null,
          })),
          recentCalls: rowsOf(recentRes),
        };
      });
      res.json(result);
    })
  );

  // Server-side authoritative meetings summary (cached 45s)
  router.get(
    "/reports/meetings-summary",
    requireAuth,
    asyncHandler(async (req, res) => {
      const bypass = String(req.query.refresh || "") === "1";
      const fromBound = parseIsoDateBound(req.query.dateFrom, false);
      const toBound = parseIsoDateBound(req.query.dateTo, true);
      const cacheKey = `meetings_summary_${fromBound || "all"}_${toBound || "all"}`;

      const summary = await getCachedReport(cacheKey, 45_000, bypass, async () => {
        const db = getPool();
        const table = await resolveActualTableName(db, "crm_meetings");
        const cols = await getTableColumns(table);
        const stageCol = findColumnCI(cols, ["meeting_stage", "stage", "status"]);
        const agentCol = findColumnCI(cols, ["agent_name", "agentName", "created_by_name"]);
        const dateCol = findColumnCI(cols, ["meeting_date", "meetingDate", "created_at", "createdAt"]);

        const whereParts: string[] = [];
        const params: SqlValue[] = [];
        if (dateCol && fromBound) {
          whereParts.push(`\`${dateCol}\` >= ?`);
          params.push(fromBound.slice(0, 10));
        }
        if (dateCol && toBound) {
          whereParts.push(`\`${dateCol}\` <= ?`);
          params.push(toBound.slice(0, 10));
        }
        const whereSql = whereParts.length ? `WHERE ${whereParts.join(" AND ")}` : "";

        const [totalRes, stageRes, agentRes] = await runSettledSequential([
          () => db.execute<RowDataPacket[]>(`SELECT COUNT(*) AS total FROM \`${table}\` ${whereSql}`, params),
          () => stageCol
            ? db.execute<RowDataPacket[]>(
                `SELECT COALESCE(NULLIF(TRIM(\`${stageCol}\`), ''), 'نامشخص') AS label, COUNT(*) AS count FROM \`${table}\` ${whereSql} GROUP BY label ORDER BY count DESC`,
                params
              )
            : Promise.resolve([[], null] as [RowDataPacket[], any]),
          () => agentCol
            ? db.execute<RowDataPacket[]>(
                `SELECT COALESCE(NULLIF(TRIM(\`${agentCol}\`), ''), 'نامشخص') AS label, COUNT(*) AS count FROM \`${table}\` ${whereSql} GROUP BY label ORDER BY count DESC LIMIT 30`,
                params
              )
            : Promise.resolve([[], null] as [RowDataPacket[], any]),
        ]);

        const rowsOf = (r: PromiseSettledResult<[RowDataPacket[], any]>) =>
          r.status === "fulfilled" ? r.value[0] : [];

        return {
          generatedAt: new Date().toISOString(),
          total: Number(rowsOf(totalRes)[0]?.total || 0),
          byStage: rowsOf(stageRes).map((r) => ({ label: String(r.label), count: Number(r.count || 0) })),
          byAgent: rowsOf(agentRes).map((r) => ({ label: String(r.label), count: Number(r.count || 0) })),
        };
      });
      res.json(summary);
    })
  );

  // Server-side authoritative aggregated overview for Reports & General Charts (cached 45s)
  router.get(
    "/reports/overview",
    requireAuth,
    asyncHandler(async (req, res) => {
      const bypass = String(req.query.refresh || "") === "1";
      const overview = await getCachedReport("reports_overview", 45_000, bypass, async () => {
        const db = getPool();
        const contactsTable = await resolveActualTableName(db, "contacts");
        const cCols = await getTableColumns(contactsTable);
        const cTypes = await getTableColumnTypes(contactsTable);
        const statusCol = findColumnCI(cCols, ["leadStatus", "lead_status", "status"]);
        const provCol = findColumnCI(cCols, ["Province", "province"]);
        const refCol = findColumnCI(cCols, ["reference", "source"]);
        const carCol = findColumnCI(cCols, ["CarModel", "car_model"]);
        const regCol = findColumnCI(cCols, ["RegisterTime", "register_time", "createdAt", "created_at"]);
        const regTsExpr = regCol ? buildSqlTimestampExpr(regCol, cTypes.get(regCol)) : null;

        const meetingsTable = await resolveActualTableName(db, "crm_meetings");
        const mCols = await getTableColumns(meetingsTable);
        const mStageCol = findColumnCI(mCols, ["meeting_stage", "stage", "status"]);

        const ordersTable = await resolveActualTableName(db, "CarOrders");
        const oCols = await getTableColumns(ordersTable);
        const oStatusCol = findColumnCI(oCols, ["status"]);

        const journalTable = await resolveActualTableName(db, "customerjournal");
        const jCols = await getTableColumns(journalTable);
        const jContentCol = findColumnCI(jCols, ["content", "note", "body"]);

        const callSchema = await getCallLogsSchema();

        const [
          contactsTotalRes,
          todayRegsRes,
          dailyRegsRes,
          contactsStatusRes,
          contactsProvinceRes,
          contactsReferenceRes,
          contactsCarRes,
          callStatsRes,
          meetingsStatsRes,
          meetingsByStageRes,
          ordersStatsRes,
          ordersByStatusRes,
          journalCountRes,
          journalSurveysCountRes,
          surveyStatsRes,
        ] = await runSettledSequential([
          () => db.query<RowDataPacket[]>(`SELECT COUNT(*) AS total FROM \`${contactsTable}\``),
          () => regTsExpr
            ? db.query<RowDataPacket[]>(`SELECT COUNT(*) AS total FROM \`${contactsTable}\` WHERE ${regTsExpr} >= CURDATE()`)
            : Promise.resolve([[], null] as [RowDataPacket[], any]),
          () => regTsExpr
            ? db.query<RowDataPacket[]>(`
                SELECT DATE_FORMAT(${regTsExpr}, '%Y-%m-%d') AS day_key, COUNT(*) AS count
                FROM \`${contactsTable}\`
                WHERE ${regTsExpr} IS NOT NULL
                GROUP BY day_key
                ORDER BY day_key DESC
                LIMIT 30
              `)
            : Promise.resolve([[], null] as [RowDataPacket[], any]),
          () => statusCol
            ? db.query<RowDataPacket[]>(`SELECT COALESCE(NULLIF(TRIM(\`${statusCol}\`), ''), 'نامشخص') AS label, COUNT(*) AS count FROM \`${contactsTable}\` GROUP BY label ORDER BY count DESC`)
            : Promise.resolve([[], null] as [RowDataPacket[], any]),
          () => provCol
            ? db.query<RowDataPacket[]>(`SELECT COALESCE(NULLIF(TRIM(\`${provCol}\`), ''), 'نامشخص') AS label, COUNT(*) AS count FROM \`${contactsTable}\` GROUP BY label ORDER BY count DESC LIMIT 20`)
            : Promise.resolve([[], null] as [RowDataPacket[], any]),
          () => refCol
            ? db.query<RowDataPacket[]>(`SELECT COALESCE(NULLIF(TRIM(\`${refCol}\`), ''), 'نامشخص') AS label, COUNT(*) AS count FROM \`${contactsTable}\` GROUP BY label ORDER BY count DESC LIMIT 20`)
            : Promise.resolve([[], null] as [RowDataPacket[], any]),
          () => carCol
            ? db.query<RowDataPacket[]>(`SELECT COALESCE(NULLIF(TRIM(\`${carCol}\`), ''), 'نامشخص') AS label, COUNT(*) AS count FROM \`${contactsTable}\` GROUP BY label ORDER BY count DESC LIMIT 20`)
            : Promise.resolve([[], null] as [RowDataPacket[], any]),
          () => db.query<RowDataPacket[]>(
            `SELECT COUNT(*) AS total, SUM(CASE WHEN ${callSchema.isAnsweredExpr} THEN 1 ELSE 0 END) AS answered, SUM(CASE WHEN NOT (${callSchema.isAnsweredExpr}) THEN 1 ELSE 0 END) AS unanswered FROM \`${callSchema.table}\``
          ),
          () => db.query<RowDataPacket[]>(`SELECT COUNT(*) AS total FROM \`${meetingsTable}\``),
          () => mStageCol
            ? db.query<RowDataPacket[]>(`SELECT COALESCE(NULLIF(TRIM(\`${mStageCol}\`), ''), 'نامشخص') AS label, COUNT(*) AS count FROM \`${meetingsTable}\` GROUP BY label ORDER BY count DESC`)
            : Promise.resolve([[], null] as [RowDataPacket[], any]),
          () => db.query<RowDataPacket[]>(`SELECT COUNT(*) AS total FROM \`${ordersTable}\``),
          () => oStatusCol
            ? db.query<RowDataPacket[]>(`SELECT COALESCE(NULLIF(TRIM(\`${oStatusCol}\`), ''), 'نامشخص') AS label, COUNT(*) AS count FROM \`${ordersTable}\` GROUP BY label ORDER BY count DESC`)
            : Promise.resolve([[], null] as [RowDataPacket[], any]),
          () => db.query<RowDataPacket[]>(`SELECT COUNT(*) AS total FROM \`${journalTable}\``),
          () => jContentCol
            ? db.query<RowDataPacket[]>(`SELECT COUNT(*) AS total FROM \`${journalTable}\` WHERE ${SURVEY_SQL_WHERE(jContentCol)}`)
            : Promise.resolve([[], null] as [RowDataPacket[], any]),
          () => db.query<RowDataPacket[]>(
            "SELECT COUNT(*) AS total, ROUND(AVG(average_score), 2) AS avg_score FROM crm_survey_submissions WHERE average_score IS NOT NULL"
          ),
        ]);

        const rowsOf = (r: PromiseSettledResult<[RowDataPacket[], any]>) =>
          r.status === "fulfilled" ? r.value[0] : [];

        return {
          generatedAt: new Date().toISOString(),
          totals: {
            contacts: Number(rowsOf(contactsTotalRes)[0]?.total || 0),
            todayRegistrations: Number(rowsOf(todayRegsRes)[0]?.total || 0),
            callLogs: Number(rowsOf(callStatsRes)[0]?.total || 0),
            answeredCalls: Number(rowsOf(callStatsRes)[0]?.answered || 0),
            unansweredCalls: Number(rowsOf(callStatsRes)[0]?.unanswered || 0),
            meetings: Number(rowsOf(meetingsStatsRes)[0]?.total || 0),
            orders: Number(rowsOf(ordersStatsRes)[0]?.total || 0),
            journals: Number(rowsOf(journalCountRes)[0]?.total || 0),
            surveyJournalCount: Number(rowsOf(journalSurveysCountRes)[0]?.total || 0),
            surveyResponses: Number(rowsOf(surveyStatsRes)[0]?.total || 0),
            surveyAvgScore: Number(rowsOf(surveyStatsRes)[0]?.avg_score || 0),
          },
          byStatus: rowsOf(contactsStatusRes).map((r) => ({ label: String(r.label), count: Number(r.count || 0) })),
          byProvince: rowsOf(contactsProvinceRes).map((r) => ({ label: String(r.label), count: Number(r.count || 0) })),
          byReference: rowsOf(contactsReferenceRes).map((r) => ({ label: String(r.label), count: Number(r.count || 0) })),
          byCarModel: rowsOf(contactsCarRes).map((r) => ({ label: String(r.label), count: Number(r.count || 0) })),
          meetingsByStage: rowsOf(meetingsByStageRes).map((r) => ({ label: String(r.label), count: Number(r.count || 0) })),
          ordersByStatus: rowsOf(ordersByStatusRes).map((r) => ({ label: String(r.label), count: Number(r.count || 0) })),
          dailyRegistrations: rowsOf(dailyRegsRes)
            .map((r) => ({ date: String(r.day_key || ""), count: Number(r.count || 0) }))
            .reverse(),
        };
      });
      res.json(overview);
    })
  );

  // Active users (from crm_active_views)
  router.get(
    "/users/active",
    requireAuth,
    asyncHandler(async (_req, res) => {
      const db = getPool();
      const [rows] = await db.query<RowDataPacket[]>(
        "SELECT lead_id, username, full_name, is_editing, last_active FROM crm_active_views ORDER BY last_active DESC LIMIT 200"
      );
      res.json(rows);
    })
  );

  // Deliveries alias mapped to ZeroCarDelivery
  registerSimpleCrud("/deliveries", "ZeroCarDelivery", "id", COLS.zeroCarDelivery, {
    limit: 5000,
  });
  router.get(
    "/deliveries/:id",
    requireAuth,
    asyncHandler(async (req, res) => {
      const db = getPool();
      const [rows] = await db.execute<RowDataPacket[]>(
        "SELECT * FROM ZeroCarDelivery WHERE id = ? LIMIT 1",
        [req.params.id]
      );
      if (!rows[0]) return res.status(404).json({ message: "پرونده تحویل یافت نشد." });
      res.json(rows[0]);
    })
  );

  // UsedCars mapped to collab_inventory_list
  router.get(
    "/UsedCars",
    asyncHandler(async (_req, res) => {
      const db = getPool();
      const [rows] = await db.query<RowDataPacket[]>(
        "SELECT * FROM collab_inventory_list ORDER BY id DESC LIMIT 500"
      );
      res.json(rows);
    })
  );

  // Divar arbitrage & single ad detail directly from stored divar-prices table
  router.get(
    "/divar-arbitrage",
    asyncHandler(async (req, res) => {
      const db = getPool();
      const title = String(req.query.title || req.query.mode || "").trim();
      const city = String(req.query.city || "").trim();
      const params: SqlValue[] = [];
      let where = "WHERE 1=1";
      if (title) {
        where += " AND (car_name LIKE ? OR car LIKE ? OR title LIKE ?)";
        const like = `%${title}%`;
        params.push(like, like, like);
      }
      if (city) {
        where += " AND city LIKE ?";
        params.push(`%${city}%`);
      }
      const [rows] = await db.execute<RowDataPacket[]>(
        `SELECT id, title, description, time, href, adv_id, city, car, price, km, car_name, last_fetch FROM \`divar-prices\` ${where} ORDER BY id DESC LIMIT 300`,
        params
      );
      res.json(rows);
    })
  );

  router.get(
    "/divar-adv",
    asyncHandler(async (req, res) => {
      const db = getPool();
      const url = String(req.query.url || req.query.href || "").trim();
      if (!url) return res.json([]);
      const [rows] = await db.execute<RowDataPacket[]>(
        "SELECT * FROM `divar-prices` WHERE href = ? OR adv_id = ? LIMIT 1",
        [url, url]
      );
      res.json(rows);
    })
  );

  // Poll averages computed directly from MySQL crm_survey_submissions
  router.get(
    "/poll/avg",
    requireAuth,
    asyncHandler(async (_req, res) => {
      await ensureAppTables(getPool);
      const db = getPool();
      const [rows] = await db.query<RowDataPacket[]>(`
        SELECT
          COALESCE(template_kind, 'all') AS template_kind,
          COUNT(*) AS total_responses,
          ROUND(AVG(average_score), 2) AS avg_score
        FROM crm_survey_submissions
        WHERE average_score IS NOT NULL
        GROUP BY template_kind
      `);
      res.json(rows);
    })
  );

  // CRM locks endpoint (tracks active editors on leads)
  router.get(
    "/crm/locks",
    requireAuth,
    asyncHandler(async (_req, res) => {
      const db = getPool();
      const [rows] = await db.query<RowDataPacket[]>("SELECT * FROM crm_locks LIMIT 200");
      res.json(rows);
    })
  );

  router.post(
    "/crm/locks",
    requireAuth,
    asyncHandler(async (req, res) => {
      const session: SessionPayload = (req as any).session;
      const db = getPool();
      const locksTable = await resolveActualTableName(db, "crm_locks");
      const cols = await getTableColumns(locksTable);
      const allowed = Array.from(cols);
      const payload = {
        ...req.body,
        username: req.body?.username || session.username,
        locked_by: req.body?.locked_by || session.username,
      };
      const { row } = await insertRow(locksTable, allowed, payload, session);
      res.status(201).json(row);
    })
  );

  // CRM activity & lock management directly on MySQL crm_locks table
  router.post(
    "/crm/activity",
    requireAuth,
    asyncHandler(async (req, res) => {
      const session: SessionPayload = (req as any).session;
      const db = getPool();
      const locksTable = await resolveActualTableName(db, "crm_locks");
      const cols = await getTableColumns(locksTable);
      const colList = Array.from(cols);
      const leadCol = colList.find((c) => /^(lead_?id|contact_?id|customer_?id)$/i.test(c));
      const userCol = colList.find((c) => /^(locked_?by|username|user_?name)$/i.test(c));
      const nameCol = colList.find((c) => /^(full_?name|locked_?by_?name)$/i.test(c));
      const rawLeadId = req.body?.leadId ?? req.body?.lead_id ?? req.body?.contact_id;
      const leadIdNum = Number(rawLeadId);
      if (!rawLeadId || !Number.isFinite(leadIdNum)) {
        return res.status(400).json({ message: "شناسه مشتری (leadId) نامعتبر است." });
      }
      if (leadCol) {
        await db.execute(`DELETE FROM \`${locksTable}\` WHERE \`${leadCol}\` = ?`, [Math.round(leadIdNum)]);
      }
      const payload: Record<string, any> = {};
      if (leadCol) payload[leadCol] = Math.round(leadIdNum);
      if (userCol) payload[userCol] = session.username;
      if (nameCol) payload[nameCol] = session.fullName || session.username;
      if (Object.keys(payload).length > 0) {
        await insertRow(locksTable, colList, payload, session);
      }
      res.json({ success: true });
    })
  );

  router.post(
    "/crm/clear-lock",
    requireAuth,
    asyncHandler(async (req, res) => {
      const session: SessionPayload = (req as any).session;
      const db = getPool();
      const locksTable = await resolveActualTableName(db, "crm_locks");
      const cols = await getTableColumns(locksTable);
      const colList = Array.from(cols);
      const leadCol = colList.find((c) => /^(lead_?id|contact_?id|customer_?id)$/i.test(c));
      const userCol = colList.find((c) => /^(locked_?by|username|user_?name)$/i.test(c));
      const rawLeadId = req.body?.leadId ?? req.body?.lead_id ?? req.body?.contact_id;
      const leadIdNum = Number(rawLeadId);
      if (!rawLeadId || !Number.isFinite(leadIdNum)) {
        return res.status(400).json({ message: "شناسه مشتری (leadId) نامعتبر است." });
      }
      const isAdmin =
        session.isAdmin || session.permissionLevel === 0 || session.permissionLevel >= 10;
      if (leadCol && userCol && !isAdmin) {
        await db.execute(
          `DELETE FROM \`${locksTable}\` WHERE \`${leadCol}\` = ? AND \`${userCol}\` = ?`,
          [Math.round(leadIdNum), session.username]
        );
      } else if (leadCol) {
        await db.execute(`DELETE FROM \`${locksTable}\` WHERE \`${leadCol}\` = ?`, [Math.round(leadIdNum)]);
      }
      res.json({ success: true });
    })
  );

  router.post(
    "/crm/clear-all-locks",
    requireAuth,
    asyncHandler(async (req, res) => {
      const session: SessionPayload = (req as any).session;
      const db = getPool();
      const locksTable = await resolveActualTableName(db, "crm_locks");
      const cols = await getTableColumns(locksTable);
      const colList = Array.from(cols);
      const userCol = colList.find((c) => /^(locked_?by|username|user_?name)$/i.test(c));
      const isAdmin =
        session.isAdmin || session.permissionLevel === 0 || session.permissionLevel >= 10;
      if (isAdmin) {
        await db.query(`DELETE FROM \`${locksTable}\``);
      } else if (userCol) {
        await db.execute(`DELETE FROM \`${locksTable}\` WHERE \`${userCol}\` = ?`, [session.username]);
      }
      res.json({ success: true });
    })
  );

  // Save new call log entry to MySQL crm_call_logs with creator tracking
  router.post(
    "/callLogs",
    requireAuth,
    asyncHandler(async (req, res) => {
      const session: SessionPayload = (req as any).session;
      const cols = await getTableColumns("crm_call_logs");
      const allowed = Array.from(cols).filter((c) => c !== "id");
      const { row } = await insertRow("crm_call_logs", allowed, req.body, session);
      void processCallLogNotification({
        id: row?.id,
        phone: row?.phone || row?.caller || req.body?.phone,
        cid: row?.cid || req.body?.cid,
        destination: row?.destination || req.body?.destination,
        direction: row?.direction || req.body?.direction,
        callDuration: row?.callDuration ?? req.body?.callDuration,
        status: row?.status || req.body?.status,
      }).catch(() => {});
      res.status(201).json(row);
    })
  );

  // Public survey submission endpoint (strictly validated & rate-limited; keeps general /CustomerJournals authenticated)
  const publicSurveyHits = new Map<string, { count: number; resetAt: number }>();
  router.post(
    "/public/survey",
    asyncHandler(async (req, res) => {
      const ip = String(req.headers["x-forwarded-for"] || req.socket.remoteAddress || "anon").split(",")[0].trim();
      const now = Date.now();
      const hit = publicSurveyHits.get(ip);
      if (hit && hit.resetAt > now) {
        if (hit.count >= 15) {
          return res.status(429).json({ message: "تعداد درخواست‌ها بیش از حد مجاز است. لطفاً کمی بعد تلاش کنید." });
        }
        hit.count += 1;
      } else {
        publicSurveyHits.set(ip, { count: 1, resetAt: now + 60_000 });
      }

      const tokenId = String(req.body?.surveyTokenId || "").trim().slice(0, 120);
      const content = String(req.body?.content || "").trim().slice(0, 4000);
      const author = String(req.body?.author || "نظرسنجی آنلاین مشتری").trim().slice(0, 100);
      const userIdRaw = Number(req.body?.userId);
      const userId = Number.isFinite(userIdRaw) && userIdRaw > 0 ? Math.round(userIdRaw) : null;
      const customerPhone = String(req.body?.customerNumber || req.body?.number || "").trim().slice(0, 32);

      if (!tokenId || !content) {
        return res.status(400).json({ message: "اطلاعات نظرسنجی ناقص است." });
      }

      const { row } = await insertRow("customerjournal", COLS.customerJournal, {
        userId,
        content,
        author,
      });

      // Also persist structured record in crm_survey_submissions
      const avgMatch = content.match(/میانگین امتیاز:\s*([\d.]+)/);
      const avgScore = avgMatch ? Number(avgMatch[1]) : null;
      const db = getPool();
      try {
        await db.execute(
          `INSERT INTO crm_survey_submissions (id, customer_phone, template_kind, average_score, payload_json, created_by, created_by_name, updated_by, updated_by_name)
           VALUES (?, ?, 'delivery', ?, ?, 'public_survey', ?, 'public_survey', ?)
           ON DUPLICATE KEY UPDATE average_score = VALUES(average_score), payload_json = VALUES(payload_json), updated_by = 'public_survey'`,
          [
            tokenId,
            customerPhone || null,
            avgScore !== null && Number.isFinite(avgScore) ? avgScore : null,
            JSON.stringify({ tid: tokenId, userId, customerPhone, content, averageScore: avgScore, submittedAtIso: new Date().toISOString() }),
            author,
            author,
          ]
        );
      } catch {
        // non-blocking secondary sync
      }

      res.status(201).json(row);
    })
  );

  // Forgot-password with Bale/SMS OTP token for users WITH registered phone,
  // and automatic Admin reset request + Bale alert for users WITHOUT registered phone.
  const forgotPasswordHits = new Map<string, { count: number; resetAt: number }>();
  const checkForgotRateLimit = (ip: string, max: number): boolean => {
    const now = Date.now();
    const hit = forgotPasswordHits.get(ip);
    if (hit && hit.resetAt > now) {
      if (hit.count >= max) return false;
      hit.count += 1;
      return true;
    }
    forgotPasswordHits.set(ip, { count: 1, resetAt: now + 10 * 60_000 });
    return true;
  };
  const maskPhoneForClient = (p: string): string => {
    const norm = normalizeLocalPhone(p);
    if (!norm) return "";
    return `${norm.slice(0, 4)}***${norm.slice(-2)}`;
  };
  const hashResetToken = (token: string, salt: string): string =>
    crypto.scryptSync(token, salt, 32).toString("hex");
  const verifyResetToken = (token: string, salt: string, expectedHex: string): boolean => {
    try {
      const actual = Buffer.from(hashResetToken(token, salt), "hex");
      const expected = Buffer.from(expectedHex, "hex");
      return actual.length === expected.length && crypto.timingSafeEqual(actual, expected);
    } catch {
      return false;
    }
  };

  router.post(
    "/auth/forgot-password",
    asyncHandler(async (req, res) => {
      const ip = String(req.headers["x-forwarded-for"] || req.socket.remoteAddress || "anon").split(",")[0].trim();
      if (!checkForgotRateLimit(`req:${ip}`, 10)) {
        return res.status(429).json({ message: "تعداد درخواست‌های بازیابی بیش از حد مجاز است. لطفاً چند دقیقه دیگر تلاش کنید." });
      }
      await ensureSystemNotificationTables(getPool);
      const db = getPool();
      const usersTable = await resolveActualTableName(db, "users_auth");
      const rawUsername = String(req.body?.username || "").trim();
      const fullNameInput = String(req.body?.fullName || "").trim().slice(0, 200);
      const contactInput = String(req.body?.contactInfo || "").trim().slice(0, 200);
      const reasonInput = String(req.body?.reason || "").trim().slice(0, 1000);
      const preferredChannelRaw = String(req.body?.channel || "bale").trim().toLowerCase();
      const channel: "bale" | "sms" | "both" =
        preferredChannelRaw === "sms" || preferredChannelRaw === "both" ? preferredChannelRaw : "bale";

      if (!rawUsername) {
        return res.status(400).json({ message: "نام کاربری الزامی است." });
      }

      const [userRows] = await db.execute<RowDataPacket[]>(
        `SELECT id, username, full_name, mobile FROM \`${usersTable}\` WHERE LOWER(TRIM(username)) = LOWER(TRIM(?)) LIMIT 1`,
        [rawUsername]
      );
      const user = userRows[0];

      // Always create a safe tracking code for admin escalation paths
      const trackingCode = `PR-${Date.now().toString().slice(-6)}`;
      const reqId = `pr-${Date.now()}-${crypto.randomBytes(4).toString("hex")}`;

      if (!user) {
        // Record nothing sensitive and avoid exposing account enumeration while keeping UX clear
        return res.json({
          success: true,
          mode: "REQUEST_ACCEPTED",
          trackingCode,
          message: "اگر نام کاربری در سامانه ثبت شده باشد، کد بازیابی ارسال یا درخواست به مدیر ارجاع می‌شود.",
        });
      }

      const registeredPhone = normalizeLocalPhone(user.mobile);
      if (registeredPhone) {
        const otp = String(crypto.randomInt(100000, 1000000));
        const salt = crypto.randomBytes(16).toString("hex");
        const tokenHash = hashResetToken(otp, salt);
        const tokenId = `prt-${Date.now()}-${crypto.randomBytes(4).toString("hex")}`;

        // Invalidate prior unused tokens for this user
        await db.execute(
          "UPDATE `password_reset_tokens` SET used_at = NOW() WHERE username = ? AND used_at IS NULL",
          [String(user.username)]
        );
        await db.execute(
          `INSERT INTO \`password_reset_tokens\`
            (id, user_id, username, phone_normalized, channel, token_hash, token_salt, attempts, max_attempts, expires_at, request_ip)
           VALUES (?, ?, ?, ?, ?, ?, ?, 0, 5, DATE_ADD(NOW(), INTERVAL 10 MINUTE), ?)`,
          [tokenId, Number(user.id), String(user.username), registeredPhone, channel, tokenHash, salt, ip.slice(0, 64)]
        );

        const sendRes = await sendPasswordResetTokenMessage({
          phone: registeredPhone,
          fullName: String(user.full_name || user.username),
          otp,
          channel,
        });

        if (!sendRes.ok) {
          // If sending OTP failed (e.g. gateway down), escalate gracefully to Admin on Bale/DB
          await db.execute(
            `INSERT INTO \`password_reset_requests\`
              (id, tracking_code, user_id, username, full_name, contact_info, reason, status, has_registered_phone, admin_notified_bale)
             VALUES (?, ?, ?, ?, ?, ?, ?, 'PENDING', 1, 0)`,
            [reqId, trackingCode, Number(user.id), String(user.username), String(user.full_name || fullNameInput || user.username), contactInput || maskPhoneForClient(registeredPhone), `${reasonInput ? reasonInput + " | " : ""}خطا در ارسال خودکار کد: ${sendRes.error || "نامشخص"}`]
          );
          const alerted = await notifyAdminsOfPasswordResetRequest({
            username: String(user.username),
            fullName: String(user.full_name || fullNameInput || user.username),
            trackingCode,
            contactInfo: contactInput || maskPhoneForClient(registeredPhone),
            reason: `ارسال خودکار کد بازیابی ناموفق بود: ${sendRes.error || ""}`,
          });
          if (alerted) {
            await db.execute("UPDATE `password_reset_requests` SET admin_notified_bale = 1 WHERE id = ?", [reqId]);
          }
          return res.status(502).json({
            success: false,
            mode: "ADMIN_NOTIFIED",
            trackingCode,
            adminNotifiedBale: alerted,
            message: sendRes.error || "ارسال کد بازیابی انجام نشد. درخواست برای مدیر ثبت شد.",
          });
        }

        return res.json({
          success: true,
          mode: "OTP_SENT",
          username: String(user.username),
          channel: sendRes.channelUsed,
          maskedPhone: maskPhoneForClient(registeredPhone),
          expiresInSeconds: 600,
          message: `کد بازیابی رمز عبور از طریق ${sendRes.channelUsed === "sms" ? "پیامک" : sendRes.channelUsed === "both" ? "بله و پیامک" : "پیام‌رسان بله"} به شماره ${maskPhoneForClient(registeredPhone)} ارسال شد.`,
        });
      }

      // No registered phone -> create Admin reset request AND notify Admin on Bale immediately!
      await db.execute(
        `INSERT INTO \`password_reset_requests\`
          (id, tracking_code, user_id, username, full_name, contact_info, reason, status, has_registered_phone, admin_notified_bale)
         VALUES (?, ?, ?, ?, ?, ?, ?, 'PENDING', 0, 0)`,
        [
          reqId,
          trackingCode,
          Number(user.id),
          String(user.username),
          String(user.full_name || fullNameInput || user.username),
          contactInput || null,
          reasonInput || "کاربر شماره موبایل ثبت‌شده در سامانه ندارد.",
        ]
      );
      const alerted = await notifyAdminsOfPasswordResetRequest({
        username: String(user.username),
        fullName: String(user.full_name || fullNameInput || user.username),
        trackingCode,
        contactInfo: contactInput || "ثبت نشده",
        reason: reasonInput || "کاربر شماره موبایل ثبت‌شده در سامانه ندارد.",
      });
      if (alerted) {
        await db.execute("UPDATE `password_reset_requests` SET admin_notified_bale = 1 WHERE id = ?", [reqId]);
      }

      return res.json({
        success: true,
        mode: "ADMIN_NOTIFIED",
        username: String(user.username),
        trackingCode,
        adminNotifiedBale: alerted,
        message: alerted
          ? "شماره موبایل ثبت‌شده‌ای برای این حساب یافت نشد؛ درخواست بازنشانی برای مدیر ثبت و در بله به اطلاع مدیر رسید."
          : "شماره موبایل ثبت‌شده‌ای برای این حساب یافت نشد؛ درخواست بازنشانی برای مدیر ثبت شد.",
      });
    })
  );

  // Verify forgot-password OTP token & set new password ONLY
  router.post(
    "/auth/forgot-password/verify",
    asyncHandler(async (req, res) => {
      const ip = String(req.headers["x-forwarded-for"] || req.socket.remoteAddress || "anon").split(",")[0].trim();
      if (!checkForgotRateLimit(`ver:${ip}`, 15)) {
        return res.status(429).json({ message: "تعداد تلاش‌های تایید کد بیش از حد مجاز است." });
      }
      await ensureSystemNotificationTables(getPool);
      const username = String(req.body?.username || "").trim();
      const otp = String(req.body?.otp || "").trim();
      const newPassword = String(req.body?.newPassword || "");

      if (!username || !/^\d{6}$/.test(otp)) {
        return res.status(400).json({ message: "نام کاربری و کد ۶ رقمی الزامی است." });
      }
      if (newPassword.length < 6) {
        return res.status(400).json({ message: "رمز عبور جدید باید حداقل ۶ کاراکتر باشد." });
      }

      const db = getPool();
      const [rows] = await db.execute<RowDataPacket[]>(
        `SELECT * FROM \`password_reset_tokens\`
         WHERE LOWER(TRIM(username)) = LOWER(TRIM(?)) AND used_at IS NULL AND expires_at > NOW()
         ORDER BY created_at DESC LIMIT 1`,
        [username]
      );
      const tok = rows[0];
      if (!tok) {
        return res.status(400).json({ message: "کد بازیابی منقضی شده یا معتبر نیست. لطفاً دوباره درخواست دهید." });
      }
      if (Number(tok.attempts) >= Number(tok.max_attempts || 5)) {
        await db.execute("UPDATE `password_reset_tokens` SET used_at = NOW() WHERE id = ?", [tok.id]);
        return res.status(400).json({ message: "تعداد تلاش‌های مجاز برای این کد به پایان رسیده است." });
      }

      const ok = verifyResetToken(otp, String(tok.token_salt), String(tok.token_hash));
      if (!ok) {
        await db.execute("UPDATE `password_reset_tokens` SET attempts = attempts + 1 WHERE id = ?", [tok.id]);
        return res.status(400).json({ message: "کد تایید وارد شده نادرست است." });
      }

      const usersTable = await resolveActualTableName(db, "users_auth");
      const passwordHash = sha256Hex(newPassword);
      await db.execute(`UPDATE \`${usersTable}\` SET password = ?, last_update = NOW() WHERE id = ?`, [
        passwordHash,
        Number(tok.user_id),
      ]);
      await db.execute("UPDATE `password_reset_tokens` SET used_at = NOW() WHERE id = ?", [tok.id]);

      res.json({ success: true, message: "رمز عبور شما با موفقیت تغییر یافت. اکنون می‌توانید وارد شوید." });
    })
  );

  // Admin management of password reset requests (DB-backed)
  router.get(
    "/auth/password-reset-requests",
    requireAdmin,
    asyncHandler(async (_req, res) => {
      await ensureSystemNotificationTables(getPool);
      const db = getPool();
      const [rows] = await db.query<RowDataPacket[]>(
        "SELECT id, tracking_code AS trackingCode, user_id AS userId, username, full_name AS fullName, contact_info AS contactInfo, reason, status, has_registered_phone AS hasRegisteredPhone, admin_notified_bale AS adminNotifiedBale, requested_at AS requestedAt, resolved_at AS resolvedAt, resolved_by AS resolvedBy, admin_note AS adminNote FROM `password_reset_requests` ORDER BY requested_at DESC LIMIT 200"
      );
      res.json(rows);
    })
  );

  router.patch(
    "/auth/password-reset-requests/:id",
    requireAdmin,
    asyncHandler(async (req, res) => {
      await ensureSystemNotificationTables(getPool);
      const id = String(req.params.id || "").trim();
      const session: SessionPayload = (req as any).session;
      const db = getPool();
      await db.execute(
        "UPDATE `password_reset_requests` SET status = ?, resolved_at = NOW(), resolved_by = ?, admin_note = ? WHERE id = ?",
        [
          req.body?.status === "PENDING" ? "PENDING" : "RESOLVED",
          String(req.body?.resolvedBy || session.fullName || session.username),
          String(req.body?.adminNote || "").slice(0, 500) || null,
          id,
        ]
      );
      res.json({ success: true, id });
    })
  );

  router.delete(
    "/auth/password-reset-requests/:id",
    requireAdmin,
    asyncHandler(async (req, res) => {
      await ensureSystemNotificationTables(getPool);
      const id = String(req.params.id || "").trim();
      const db = getPool();
      await db.execute("DELETE FROM `password_reset_requests` WHERE id = ?", [id]);
      res.json({ success: true, id });
    })
  );

  // Bulk import for ZeroCarDelivery
  router.post(
    "/ZeroCarDelivery/import",
    requireAuth,
    asyncHandler(async (req, res) => {
      const items = Array.isArray(req.body) ? req.body : req.body?.items;
      if (!Array.isArray(items) || items.length === 0) {
        return res.status(400).json({ message: "لیست رکوردها برای ورود دسته‌ای خالی است." });
      }
      let inserted = 0;
      for (const item of items.slice(0, 2000)) {
        if (!item || typeof item !== "object") continue;
        await insertRow("ZeroCarDelivery", COLS.zeroCarDelivery, item, (req as any).session);
        inserted++;
      }
      res.json({ success: true, inserted });
    })
  );

  // Mount dedicated MySQL tables for SMS, GSC, Marketing Strategy, Commission, Org Chart, Activities, Tickets, Prefs, Leasing, and Documents/Contracts
  mountAppStoreRoutes(router, {
    getPool,
    requireAuth,
    requireAdmin,
    asyncHandler,
    resolveCommissionAccess: async (session) =>
      resolveCommissionAccessForSession(
        { getPool, loadUserPermissionProfile },
        session
          ? {
              id: Number((session as any).id || 0),
              username: String(session.username || ""),
              fullName: String(session.fullName || ""),
              isAdmin: Boolean(session.isAdmin),
              permissionLevel: Number((session as any).permissionLevel ?? 4),
            }
          : undefined
      ),
    actorMatchesDeal,
    redactDealForAccess,
    onItemsSaved: (collection, items, actor) => {
      const actorName = actor?.fullName || actor?.username || "کاربر سامانه";
      for (const item of items.slice(0, 5)) {
        if (collection === "leasing_cases") {
          const customerName =
            item.customerName ||
            [item.buyer?.firstName, item.buyer?.lastName].filter(Boolean).join(" ") ||
            item.legalBuyer?.companyName ||
            "—";
          void dispatchSystemEvent("leasing_completed", {
            title: String(item.caseNumber || item.contractNumber || item.id || ""),
            customerName: String(customerName),
            carModel: String(item.vehicle?.model || item.carModel || "—"),
            actorName,
            actorUsername: actor?.username,
          }).catch(() => {});
        } else if (collection === "bank_letters") {
          void dispatchSystemEvent("bank_letter_saved", {
            title: String(item.letterNumber || item.id || ""),
            customerName: String(item.customerName || "—"),
            amount: item.amountRials ? `${Math.round(Number(item.amountRials) / 10).toLocaleString("fa-IR")} تومان` : "—",
            actorName,
            actorUsername: actor?.username,
          }).catch(() => {});
        } else if (
          collection === "car_peace_contracts" ||
          collection === "pre_contracts" ||
          collection === "free_bills" ||
          collection === "document_dossiers"
        ) {
          void dispatchSystemEvent("contract_saved", {
            title: String(item.contractNumber || item.formNumber || item.dossierNumber || item.id || ""),
            customerName: String(item.transfereeName || item.buyerName || item.customerName || "—"),
            carModel: String(item.carModel || "—"),
            actorName,
            actorUsername: actor?.username,
          }).catch(() => {});
        }
      }
    },
  });

  // Mount real Bale Safir v3, Bale Bot API, SMS panel, OTP auth, and conditional smart messaging rules
  mountMessagingAndOtpRoutes(router, {
    getPool,
    requireAuth,
    requireAdmin,
    asyncHandler,
    resolveActualTableName,
    getTableColumns,
    findColumnCI,
    signToken,
    isFullAccessUserRow,
    loadUserPermissionProfile,
  });

  // Mount centralized system-wide notification rules, daily digests, and telephony survey/apology automation
  mountSystemNotificationRoutes(router, {
    getPool,
    requireAuth,
    requireAdmin,
    asyncHandler,
    resolveActualTableName,
    loadUserPermissionProfile,
    isFullAccessUserRow,
  });

  // Mount commission RBAC, staff-user linking, safe formula studio, analytics, scorecard & CarOrders sync
  mountCommissionApiRoutes(router, {
    getPool,
    requireAuth,
    asyncHandler,
    resolveActualTableName,
    getTableColumns,
    findColumnCI,
    loadUserPermissionProfile,
  });

  // Mount Staff 360 Activity & Profitability Monitoring API
  mountStaffAnalyticsRoutes(router, {
    getPool,
    requireAuth,
    asyncHandler,
    resolveActualTableName,
    getTableColumns,
    getTableColumnTypes,
    findColumnCI,
    buildSqlTimestampExpr,
    buildSqlNumberExpr,
    loadUserPermissionProfile,
    getCachedReport,
  });

  // Mount Counter Station Rotation & Fair Lottery API
  mountCounterRotationRoutes(router, {
    getPool,
    requireAuth,
    asyncHandler,
    resolveActualTableName,
    loadUserPermissionProfile,
  });

  // Mount WordPress REST API management and inventory sync
  mountWordpressApiRoutes(router);

  // Mount intranet PWA browser notifications and inbox
  mountPwaNotificationRoutes(router);

  // Mount Omnichannel Smart Messenger (Telegram w/ proxy, Bale bot, Unified Inbox, AI & Rules)
  mountOmnichannelRoutes(router);

  // Mount Per-User Unofficial WhatsApp Web API (Baileys)
  mountWhatsappRoutes(router);

  // Fallback notice when MySQL mode is active for unsupported routes
  router.all("/{*splat}", (req, res) => {
    res.status(404).json({
      error: `مسیر دیتابیس پشتیبانی نمی‌شود: ${req.path}`,
    });
  });

  return router;
};
