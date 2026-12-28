import crypto from "node:crypto";
import express from "express";
import mysql, { type Pool, type RowDataPacket, type ResultSetHeader } from "mysql2/promise";
import {
  type AuditActor,
  ensureAppTables,
  ensureAuditColumnsOnTable,
  mountAppStoreRoutes,
} from "./mysqlAppStore";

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

const getTableColumns = async (table: string): Promise<Set<string>> => {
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

const REPORT_INDEX_SPECS: ReadonlyArray<{ table: string; indexName: string; column: string }> = [
  { table: "contacts", indexName: "idx_contacts_leadstatus", column: "leadStatus" },
  { table: "contacts", indexName: "idx_contacts_province", column: "Province" },
  { table: "contacts", indexName: "idx_contacts_reference", column: "reference" },
  { table: "contacts", indexName: "idx_contacts_crmperson", column: "crmPerson" },
  { table: "contacts", indexName: "idx_contacts_regtime", column: "RegisterTime" },
  { table: "contacts", indexName: "idx_contacts_number", column: "Number" },
  { table: "crm_call_logs", indexName: "idx_calllogs_dest", column: "destination" },
  { table: "crm_call_logs", indexName: "idx_calllogs_operator", column: "operator" },
  { table: "crm_call_logs", indexName: "idx_calllogs_calltime", column: "callTime" },
  { table: "crm_call_logs", indexName: "idx_calllogs_created", column: "created_at" },
  { table: "customerjournal", indexName: "idx_journal_userid", column: "userId" },
  { table: "customerjournal", indexName: "idx_journal_created", column: "createdAt" },
  { table: "crm_meetings", indexName: "idx_meetings_cust", column: "customer_id" },
  { table: "crm_meetings", indexName: "idx_meetings_date", column: "meeting_date" },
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

// Lightweight short-TTL in-memory cache for expensive aggregate reports
const reportMemoryCache = new Map<string, { expiresAt: number; value: any }>();
const getCachedReport = async <T>(
  key: string,
  ttlMs: number,
  bypass: boolean,
  loader: () => Promise<T>
): Promise<T> => {
  const now = Date.now();
  if (!bypass) {
    const hit = reportMemoryCache.get(key);
    if (hit && hit.expiresAt > now) {
      return hit.value as T;
    }
  }
  const value = await loader();
  reportMemoryCache.set(key, { expiresAt: now + ttlMs, value });
  return value;
};

let legacyAuditEnsured = false;
export const ensureAllMysqlTables = async () => {
  const res = await ensureAppTables(getPool);
  if (!legacyAuditEnsured) {
    const db = getPool();
    for (const t of LEGACY_AUDIT_TABLES) {
      try {
        await ensureAuditColumnsOnTable(db, t);
        tableColumnsCache.delete(t);
      } catch (err: any) {
        console.warn(`Audit column skip (${t}):`, err?.code || err?.message);
      }
    }
    await ensureReportIndexes(db);
    legacyAuditEnsured = true;
  }
  return res;
};

// Ephemeral fallback signing key when SESSION_SECRET is unset (never hardcoded)
const SESSION_SECRET =
  process.env.SESSION_SECRET?.trim() || crypto.randomBytes(32).toString("hex");
const TOKEN_TTL_MS = 7 * 24 * 60 * 60 * 1000;

let pool: Pool | null = null;
let poolKey = "";

const getDbUri = (): string =>
  String(process.env.DATABASE_URL || process.env.MYSQL_URL || "").trim();

export const isMysqlConfigured = (): boolean => Boolean(getDbUri());

export const getPool = (): Pool => {
  const uri = getDbUri();
  if (!uri) {
    throw new Error("DATABASE_URL is not configured");
  }
  if (!pool || poolKey !== uri) {
    pool = mysql.createPool({
      uri,
      connectionLimit: 15,
      maxIdle: 10,
      idleTimeout: 60000,
      queueLimit: 0,
      waitForConnections: true,
      connectTimeout: 10000,
      charset: "utf8mb4",
      timezone: "Z",
      enableKeepAlive: true,
      keepAliveInitialDelay: 10000,
    });
    poolKey = uri;
  }
  return pool;
};

export const checkMysqlHealth = async (): Promise<{
  configured: boolean;
  connected: boolean;
  tablesCount?: number;
}> => {
  if (!isMysqlConfigured()) {
    return { configured: false, connected: false };
  }
  try {
    const db = getPool();
    const [rows] = await db.query<RowDataPacket[]>("SHOW TABLES");
    return { configured: true, connected: true, tablesCount: rows.length };
  } catch {
    return { configured: true, connected: false };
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
  const sig = b64url(crypto.createHmac("sha256", SESSION_SECRET).update(body).digest());
  return `${body}.${sig}`;
};

const verifyToken = (token: string): SessionPayload | null => {
  if (!token || !token.includes(".")) return null;
  const parts = token.split(".");
  if (parts.length !== 2) return null;
  const [body, sig] = parts;
  const expected = b64url(crypto.createHmac("sha256", SESSION_SECRET).update(body).digest());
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

const extractSession = (req: express.Request): SessionPayload | null => {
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

const isFullAccessUserRow = (user: Record<string, any>): boolean => {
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

const loadUserPermissionProfile = async (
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
  const [rows] = await db.execute<RowDataPacket[]>(
    "SELECT username, roleId, roleTitle, level, isRoleDefinition, permissions FROM permissions WHERE LOWER(username) = LOWER(?) LIMIT 10",
    [username]
  );
  const record = rows.find((r) => !isRoleOrResetPermRow(r));
  const parsedLevel = record && record.level !== null && record.level !== undefined && record.level !== ""
    ? Number(record.level)
    : undefined;
  const fullByLegacy = isAdminFlag || legacyPermLevel === 0 || legacyPermLevel >= 10;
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
const insertRow = async (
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

const updateRowById = async (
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

const deleteRowById = async (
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
    "rowNumber",
    "stock_quantity",
    "is_public",
    "owner_id",
    "owner_name",
    "owner_phone",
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
  meetings: ["title", "date", "attendees", "decisions"],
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

  const asyncHandler =
    (fn: (req: express.Request, res: express.Response) => Promise<any>) =>
    (req: express.Request, res: express.Response) => {
      Promise.resolve(fn(req, res)).catch((err: any) => {
        console.error("MySQL API error:", err?.code || err?.message || "unknown");
        if (!res.headersSent) {
          res.status(500).json({ error: "خطا در پردازش درخواست دیتابیس." });
        }
      });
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
      const [rows] = await db.execute<RowDataPacket[]>(
        "SELECT id, username, password, full_name, isAdmin, permission_level FROM users_auth WHERE username = ? LIMIT 1",
        [username]
      );
      const user = rows[0];
      if (!user || !verifySha256Match(password, String(user.password || ""))) {
        return res.status(401).json({ message: "نام کاربری یا رمز عبور اشتباه است." });
      }
      await db.execute("UPDATE users_auth SET last_login = NOW() WHERE id = ?", [user.id]);
      const permProfile = await loadUserPermissionProfile(
        String(user.username),
        Boolean(user.isAdmin),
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

  router.get(
    "/MyProfile",
    requireAuth,
    asyncHandler(async (req, res) => {
      const session: SessionPayload = (req as any).session;
      const db = getPool();
      const [rows] = await db.execute<RowDataPacket[]>(
        "SELECT id, username, full_name, permission_level, isAdmin, mobile, email, mbti, description, last_login, birth_date FROM users_auth WHERE id = ? LIMIT 1",
        [session.id]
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
    })
  );

  router.put(
    "/MyProfile",
    requireAuth,
    asyncHandler(async (req, res) => {
      const session: SessionPayload = (req as any).session;
      const safeCols = ["full_name", "mobile", "email", "mbti", "description", "birth_date"] as const;
      await updateRowById("users_auth", "id", session.id, safeCols, req.body, session);
      res.json({ success: true });
    })
  );

  // ---------------- Settings (Safe Public vs Authenticated Admin) ----------------

  router.get(
    "/settings",
    asyncHandler(async (req, res) => {
      const session = extractSession(req);
      const db = getPool();
      const fields =
        session && (session.isAdmin || session.permissionLevel === 0 || session.permissionLevel >= 5)
          ? "*"
          : PUBLIC_SETTINGS_FIELDS.map((f) => `\`${f}\``).join(", ");
      const [rows] = await db.query<RowDataPacket[]>(`SELECT ${fields} FROM settings ORDER BY id ASC LIMIT 1`);
      res.json(rows);
    })
  );

  router.put(
    "/settings",
    requireAdmin,
    asyncHandler(async (req, res) => {
      const session: SessionPayload = (req as any).session;
      const db = getPool();
      const [existing] = await db.query<RowDataPacket[]>("SELECT id FROM settings ORDER BY id ASC LIMIT 1");
      if (existing.length === 0) {
        const { row } = await insertRow("settings", COLS.settings, req.body, session);
        return res.json({ success: true, row });
      }
      const id = parseIdParam(req) || existing[0].id;
      await updateRowById("settings", "id", id, COLS.settings, req.body, session);
      res.json({ success: true, id });
    })
  );

  router.post(
    "/settings",
    requireAdmin,
    asyncHandler(async (req, res) => {
      const session: SessionPayload = (req as any).session;
      const db = getPool();
      const [existing] = await db.query<RowDataPacket[]>("SELECT id FROM settings ORDER BY id ASC LIMIT 1");
      if (existing.length === 0) {
        const { row } = await insertRow("settings", COLS.settings, req.body, session);
        return res.status(201).json({ success: true, row });
      }
      await updateRowById("settings", "id", existing[0].id, COLS.settings, req.body, session);
      res.json({ success: true, id: existing[0].id });
    })
  );

  // ---------------- Cars Catalog ----------------

  router.get(
    "/cars",
    asyncHandler(async (_req, res) => {
      const db = getPool();
      const [rows] = await db.query<RowDataPacket[]>("SELECT * FROM cars ORDER BY id DESC");
      res.json(rows);
    })
  );

  router.post(
    "/cars",
    requireAuth,
    asyncHandler(async (req, res) => {
      const { row } = await insertRow("cars", COLS.cars, req.body, (req as any).session);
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
      res.json({ success: true });
    })
  );

  // ---------------- Inventory / Conditions ----------------

  router.get(
    "/conditions",
    asyncHandler(async (req, res) => {
      const session = extractSession(req);
      const db = getPool();
      const carModel = String(req.query.CarModel || "").trim();
      const params: any[] = [];
      let where = "WHERE 1=1";
      if (!session) {
        where += " AND (is_public = 1 OR is_public IS NULL)";
      }
      if (carModel) {
        where += " AND car_model LIKE ?";
        params.push(`%${carModel}%`);
      }
      const cols = session
        ? "*"
        : "id, status, car_model, model, sale_type, pay_type, colors, indeed_status, delivery_time, initial_deposit, descriptions, stock_quantity, is_public, updated_at, updatedAt, rowNumber";
      const [rows] = await db.execute<RowDataPacket[]>(
        `SELECT ${cols} FROM conditions ${where} ORDER BY id DESC`,
        params
      );
      res.json(rows);
    })
  );

  router.post(
    "/conditions",
    requireAuth,
    asyncHandler(async (req, res) => {
      const { row } = await insertRow("conditions", COLS.conditions, req.body, (req as any).session);
      res.status(201).json(row);
    })
  );

  router.put(
    "/conditions",
    requireAuth,
    asyncHandler(async (req, res) => {
      const id = parseIdParam(req);
      if (!id) return res.status(400).json({ message: "شناسه شرایط فروش الزامی است." });
      const session: SessionPayload = (req as any).session;
      await updateRowById("conditions", "id", id, COLS.conditions, req.body, session);
      res.json({ ...req.body, id, updated_by: session.username, updated_by_name: session.fullName });
    })
  );

  router.delete(
    "/conditions",
    requireAuth,
    asyncHandler(async (req, res) => {
      const id = parseIdParam(req);
      if (!id) return res.status(400).json({ message: "شناسه شرایط فروش الزامی است." });
      await deleteRowById("conditions", "id", id);
      res.json({ success: true });
    })
  );

  // ---------------- Car Prices & Quotes (211k rows optimized) ----------------

  const fetchLatestPriceQuotes = async (): Promise<RowDataPacket[]> => {
    if (cachedLatestQuotes && Date.now() - cachedLatestQuotes.ts < QUOTES_CACHE_TTL_MS) {
      return cachedLatestQuotes.rows;
    }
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
      const db = getPool();
      const [rows] = await db.query<RowDataPacket[]>(
        "SELECT id, model_name AS car_model, minimum AS factory_price, average AS market_price, computed_at AS price_date FROM price_stats_snapshot ORDER BY id DESC LIMIT 500"
      );
      if (rows.length > 0) return res.json(rows);
      // Fallback: synthesize official/market board rows from latest live MySQL quotes
      const stats = await buildPriceStatsFromQuotes();
      res.json(
        stats.map((s) => ({
          id: s.id,
          car_model: s.model_name,
          factory_price: s.minimum,
          market_price: s.average,
          price_date: s.computed_at,
        }))
      );
    })
  );

  router.get(
    "/car_price_stats",
    asyncHandler(async (_req, res) => {
      const db = getPool();
      const [snap] = await db.query<RowDataPacket[]>(
        "SELECT id, model_name, minimum, maximum, average, computed_at FROM price_stats_snapshot ORDER BY id DESC LIMIT 500"
      );
      if (snap.length > 0) {
        return res.json(
          snap.map((r) => ({
            ...r,
            min_price: Number(r.minimum || 0),
            max_price: Number(r.maximum || 0),
            avg_price: Number(r.average || 0),
          }))
        );
      }
      const computed = await buildPriceStatsFromQuotes();
      res.json(computed);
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

  // ---------------- Call Logs (101k rows) ----------------

  router.get(
    "/callLogs",
    requireAuth,
    asyncHandler(async (req, res) => {
      const db = getPool();
      const cols = await getTableColumns("crm_call_logs");
      const hasDest = cols.has("destination");
      const hasOp = cols.has("operator");
      const hasCid = cols.has("cid");
      const limit = getPositiveLimit(req.query.limit, 500, 5000);

      const num = String(req.query.number || "").replace(/\D/g, "");
      if (num) {
        const suffix = num.length >= 10 ? num.slice(-10) : num;
        const like = `%${suffix}`;
        const conds: string[] = [];
        const params: SqlValue[] = [];
        if (hasDest) { conds.push("destination LIKE ?"); params.push(like); }
        if (hasOp) { conds.push("operator LIKE ?"); params.push(like); }
        if (hasCid) { conds.push("cid LIKE ?"); params.push(like); }
        if (conds.length === 0) return res.json([]);
        const [rows] = await db.execute<RowDataPacket[]>(
          `SELECT * FROM crm_call_logs WHERE ${conds.join(" OR ")} ORDER BY id DESC LIMIT ${Math.min(limit, 500)}`,
          params
        );
        return res.json(rows);
      }

      const operator = String(req.query.operator || "").trim();
      if (operator && hasOp) {
        const opDigits = operator.replace(/\D/g, "");
        const opPattern = opDigits.length >= 7 ? `%${opDigits.slice(-10)}` : `%${operator}%`;
        const [rows] = await db.execute<RowDataPacket[]>(
          `SELECT * FROM crm_call_logs WHERE operator LIKE ? ORDER BY id DESC LIMIT ${limit}`,
          [opPattern]
        );
        return res.json(rows);
      }

      const [rows] = await db.query<RowDataPacket[]>(
        `SELECT * FROM crm_call_logs ORDER BY id DESC LIMIT ${limit}`
      );
      res.json(rows);
    })
  );

  // Batch VoIP call logs lookup (reduces 50-100 full table scans to 1 parameterized query)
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
      const cols = await getTableColumns("crm_call_logs");
      const hasDest = cols.has("destination");
      const hasOp = cols.has("operator");
      if (!hasDest && !hasOp) {
        return res.json({ byPhone10 });
      }

      const suffixSet = new Set(uniqueSuffixes);
      const chunks: string[][] = [];
      for (let i = 0; i < uniqueSuffixes.length; i += 40) {
        chunks.push(uniqueSuffixes.slice(i, i + 40));
      }

      for (const chunk of chunks) {
        const placeholders = chunk.map(() => "?").join(", ");
        const conds: string[] = [];
        const params: SqlValue[] = [];
        if (hasDest) {
          conds.push(`RIGHT(destination, 10) IN (${placeholders})`);
          params.push(...chunk);
        }
        if (hasOp) {
          conds.push(`RIGHT(operator, 10) IN (${placeholders})`);
          params.push(...chunk);
        }
        const [rows] = await db.execute<RowDataPacket[]>(
          `SELECT * FROM crm_call_logs WHERE ${conds.join(" OR ")} ORDER BY id DESC LIMIT 4000`,
          params
        );
        for (const row of rows) {
          const destStr = hasDest ? String(row.destination || "").replace(/\D/g, "") : "";
          const opStr = hasOp ? String(row.operator || "").replace(/\D/g, "") : "";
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
      const userId = String(req.query.userId || req.query.number || "").trim();
      const limit = getPositiveLimit(req.query.limit, 2000, 10000);
      if (userId) {
        const [rows] = await db.execute<RowDataPacket[]>(
          `SELECT * FROM customerjournal WHERE userId = ? ORDER BY createdAt DESC LIMIT ${Math.min(limit, 500)}`,
          [userId]
        );
        return res.json(rows);
      }
      const [rows] = await db.query<RowDataPacket[]>(
        `SELECT * FROM customerjournal ORDER BY createdAt DESC LIMIT ${limit}`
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
        const [rows] = await db.execute<RowDataPacket[]>(
          `SELECT * FROM \`${table}\` ${where} ORDER BY ${orderBy} LIMIT ${limit}`,
          params
        );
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
        const session: SessionPayload = (req as any).session;
        const { row } = await insertRow(table, allowedCols, req.body, session);
        res.status(201).json(row);
      })
    );

    const putHandler = asyncHandler(async (req, res) => {
      const id = parseIdParam(req);
      if (!id) return res.status(400).json({ message: "شناسه رکورد الزامی است." });
      const session: SessionPayload = (req as any).session;
      await updateRowById(table, pkCol, id, allowedCols, req.body, session);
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
      await deleteRowById(table, pkCol, id);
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
  registerSimpleCrud("/CarOrders", "CarOrders", "id", COLS.carOrders, {
    limit: 5000,
  });
  registerSimpleCrud("/crm/anouncement", "anouncement", "id", COLS.anouncement, {
    parseJsonFields: ["tags", "targetRoles", "emailMetadata"],
  });
  registerSimpleCrud("/CorrectiveActions", "CorrectiveActions", "id", COLS.correctiveActions);
  registerSimpleCrud("/LeaveReguests", "requests", "id", COLS.requests);
  registerSimpleCrud("/overtime", "OverTime", "id", COLS.overtime);
  registerSimpleCrud("/SalaryAdvance", "SalaryAdvance", "id", COLS.salaryAdvance);
  registerSimpleCrud("/MeetingMinutes", "meetings", "id", COLS.meetings);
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

  // Call logs alias + operator call scores matching exact CallScoreItem[] schema (cached 60s)
  router.get(
    "/calllog",
    requireAuth,
    asyncHandler(async (req, res) => {
      const db = getPool();
      const limit = getPositiveLimit(req.query.limit, 500, 5000);
      const num = String(req.query.number || "").replace(/\D/g, "");
      if (num) {
        const suffix = num.length >= 10 ? num.slice(-10) : num;
        const [rows] = await db.execute<RowDataPacket[]>(
          `SELECT * FROM crm_call_logs WHERE destination LIKE ? OR operator LIKE ? OR cid LIKE ? ORDER BY id DESC LIMIT ${Math.min(limit, 500)}`,
          [`%${suffix}`, `%${suffix}`, `%${suffix}`]
        );
        return res.json(rows);
      }
      const [rows] = await db.query<RowDataPacket[]>(
        `SELECT * FROM crm_call_logs ORDER BY id DESC LIMIT ${limit}`
      );
      res.json(rows);
    })
  );

  router.get(
    "/call_score",
    requireAuth,
    asyncHandler(async (req, res) => {
      const bypass = String(req.query.refresh || "") === "1";
      const data = await getCachedReport("call_score", 60_000, bypass, async () => {
        const db = getPool();
        const cols = await getTableColumns("crm_call_logs");
        const timeCol = ["callTime", "call_time", "created_at", "timestamp"].find((c) => cols.has(c));
        const durCol = ["callDuration", "call_duration", "duration"].find((c) => cols.has(c));
        const opCol = cols.has("operator") ? "operator" : cols.has("destination") ? "destination" : null;
        if (!opCol) return [];

        const isSuccessExpr = durCol ? `COALESCE(\`${durCol}\`, 0) > 5` : "1 = 1";
        const tsExpr = timeCol ? `STR_TO_DATE(SUBSTRING(REPLACE(\`${timeCol}\`, 'T', ' '), 1, 19), '%Y-%m-%d %H:%i:%s')` : "NULL";

        const [rows] = await db.query<RowDataPacket[]>(`
          SELECT
            \`${opCol}\` AS agent_name,
            SUM(CASE WHEN ${isSuccessExpr} AND ${timeCol ? `${tsExpr} >= CURDATE()` : "1=0"} THEN 1 ELSE 0 END) AS successful_calls_1_day,
            SUM(CASE WHEN ${isSuccessExpr} AND ${timeCol ? `${tsExpr} >= DATE_SUB(CURDATE(), INTERVAL 1 DAY) AND ${tsExpr} < CURDATE()` : "1=0"} THEN 1 ELSE 0 END) AS successful_calls_yesterday,
            SUM(CASE WHEN ${isSuccessExpr} AND ${timeCol ? `${tsExpr} >= DATE_SUB(CURDATE(), INTERVAL 7 DAY)` : "1=0"} THEN 1 ELSE 0 END) AS successful_calls_1_week,
            SUM(CASE WHEN ${isSuccessExpr} AND ${timeCol ? `${tsExpr} >= DATE_SUB(CURDATE(), INTERVAL 28 DAY)` : "1=0"} THEN 1 ELSE 0 END) AS successful_calls_4_weeks,
            SUM(CASE WHEN ${isSuccessExpr} AND ${timeCol ? `${tsExpr} >= DATE_SUB(CURDATE(), INTERVAL 56 DAY)` : "1=0"} THEN 1 ELSE 0 END) AS successful_calls_8_weeks,
            SUM(CASE WHEN ${isSuccessExpr} AND ${timeCol ? `${tsExpr} >= DATE_SUB(CURDATE(), INTERVAL 84 DAY)` : "1=0"} THEN 1 ELSE 0 END) AS successful_calls_12_weeks,
            SUM(CASE WHEN ${isSuccessExpr} AND ${timeCol ? `${tsExpr} >= DATE_SUB(CURDATE(), INTERVAL 168 DAY)` : "1=0"} THEN 1 ELSE 0 END) AS successful_calls_24_weeks,
            SUM(CASE WHEN ${isSuccessExpr} THEN 1 ELSE 0 END) AS total_successful_all_time,
            COUNT(*) AS total_calls_all_time
          FROM crm_call_logs
          WHERE \`${opCol}\` IS NOT NULL AND \`${opCol}\` <> ''
          GROUP BY \`${opCol}\`
          ORDER BY successful_calls_1_week DESC, successful_calls_4_weeks DESC, total_successful_all_time DESC
          LIMIT 80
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
        }));

        const totalRow = {
          report_type: "total" as const,
          agent_name: "ALL_AGENTS",
          successful_calls_1_day: agents.reduce((s, a) => s + a.successful_calls_1_day, 0),
          successful_calls_yesterday: agents.reduce((s, a) => s + a.successful_calls_yesterday, 0),
          successful_calls_1_week: agents.reduce((s, a) => s + a.successful_calls_1_week, 0),
          successful_calls_4_weeks: agents.reduce((s, a) => s + a.successful_calls_4_weeks, 0),
          successful_calls_8_weeks: agents.reduce((s, a) => s + a.successful_calls_8_weeks, 0),
          successful_calls_12_weeks: agents.reduce((s, a) => s + a.successful_calls_12_weeks, 0),
          successful_calls_24_weeks: agents.reduce((s, a) => s + a.successful_calls_24_weeks, 0),
        };

        return [totalRow, ...agents];
      });
      res.json(data);
    })
  );

  // Server-side authoritative aggregated overview for Reports & Charts (cached 45s)
  router.get(
    "/reports/overview",
    requireAuth,
    asyncHandler(async (req, res) => {
      const bypass = String(req.query.refresh || "") === "1";
      const overview = await getCachedReport("reports_overview", 45_000, bypass, async () => {
        const db = getPool();
        const [
          contactsTotalRes,
          contactsStatusRes,
          contactsProvinceRes,
          contactsReferenceRes,
          contactsCarRes,
          callStatsRes,
          meetingsStatsRes,
          ordersStatsRes,
          journalCountRes,
          surveyStatsRes,
        ] = await Promise.allSettled([
          db.query<RowDataPacket[]>("SELECT COUNT(*) AS total FROM contacts"),
          db.query<RowDataPacket[]>(
            "SELECT COALESCE(NULLIF(TRIM(leadStatus), ''), 'نامشخص') AS label, COUNT(*) AS count FROM contacts GROUP BY label ORDER BY count DESC"
          ),
          db.query<RowDataPacket[]>(
            "SELECT COALESCE(NULLIF(TRIM(Province), ''), 'نامشخص') AS label, COUNT(*) AS count FROM contacts GROUP BY label ORDER BY count DESC LIMIT 20"
          ),
          db.query<RowDataPacket[]>(
            "SELECT COALESCE(NULLIF(TRIM(reference), ''), 'نامشخص') AS label, COUNT(*) AS count FROM contacts GROUP BY label ORDER BY count DESC LIMIT 20"
          ),
          db.query<RowDataPacket[]>(
            "SELECT COALESCE(NULLIF(TRIM(CarModel), ''), 'نامشخص') AS label, COUNT(*) AS count FROM contacts GROUP BY label ORDER BY count DESC LIMIT 20"
          ),
          db.query<RowDataPacket[]>(
            "SELECT COUNT(*) AS total, SUM(CASE WHEN COALESCE(callDuration, 0) > 5 THEN 1 ELSE 0 END) AS answered, SUM(CASE WHEN COALESCE(callDuration, 0) <= 5 THEN 1 ELSE 0 END) AS unanswered FROM crm_call_logs"
          ),
          db.query<RowDataPacket[]>(
            "SELECT COUNT(*) AS total FROM crm_meetings"
          ),
          db.query<RowDataPacket[]>(
            "SELECT COUNT(*) AS total FROM CarOrders"
          ),
          db.query<RowDataPacket[]>(
            "SELECT COUNT(*) AS total FROM customerjournal"
          ),
          db.query<RowDataPacket[]>(
            "SELECT COUNT(*) AS total, ROUND(AVG(average_score), 2) AS avg_score FROM crm_survey_submissions WHERE average_score IS NOT NULL"
          ),
        ]);

        const rowsOf = (r: PromiseSettledResult<[RowDataPacket[], any]>) =>
          r.status === "fulfilled" ? r.value[0] : [];

        return {
          generatedAt: new Date().toISOString(),
          totals: {
            contacts: Number(rowsOf(contactsTotalRes)[0]?.total || 0),
            callLogs: Number(rowsOf(callStatsRes)[0]?.total || 0),
            answeredCalls: Number(rowsOf(callStatsRes)[0]?.answered || 0),
            unansweredCalls: Number(rowsOf(callStatsRes)[0]?.unanswered || 0),
            meetings: Number(rowsOf(meetingsStatsRes)[0]?.total || 0),
            orders: Number(rowsOf(ordersStatsRes)[0]?.total || 0),
            journals: Number(rowsOf(journalCountRes)[0]?.total || 0),
            surveyResponses: Number(rowsOf(surveyStatsRes)[0]?.total || 0),
            surveyAvgScore: Number(rowsOf(surveyStatsRes)[0]?.avg_score || 0),
          },
          byStatus: rowsOf(contactsStatusRes).map((r) => ({ label: String(r.label), count: Number(r.count || 0) })),
          byProvince: rowsOf(contactsProvinceRes).map((r) => ({ label: String(r.label), count: Number(r.count || 0) })),
          byReference: rowsOf(contactsReferenceRes).map((r) => ({ label: String(r.label), count: Number(r.count || 0) })),
          byCarModel: rowsOf(contactsCarRes).map((r) => ({ label: String(r.label), count: Number(r.count || 0) })),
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
      const cols = await getTableColumns("crm_locks");
      const allowed = Array.from(cols);
      const payload = {
        ...req.body,
        username: req.body?.username || session.username,
        locked_by: req.body?.locked_by || session.username,
      };
      const { row } = await insertRow("crm_locks", allowed, payload, session);
      res.status(201).json(row);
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

  // Forgot-password notice (never leaks whether an account exists)
  router.post(
    "/auth/forgot-password",
    asyncHandler(async (_req, res) => {
      res.json({ success: true });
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
  });

  // Fallback notice when MySQL mode is active for unmigrated external messaging routes
  router.all("/{*splat}", (req, res) => {
    res.status(404).json({
      error: `مسیر دیتابیس پشتیبانی نمی‌شود: ${req.path}`,
    });
  });

  return router;
};
