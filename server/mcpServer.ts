import crypto from "node:crypto";
import type express from "express";
import type { Pool, RowDataPacket } from "mysql2/promise";
import {
  extractSession,
  getPool,
  getTableColumns,
  insertRow,
  isFullAccessUserRow,
  loadUserPermissionProfile,
  resolveActualTableName,
  updateRowById,
  type SessionPayload,
} from "./mysqlApi";
import { ensureAppTables } from "./mysqlAppStore";
import {
  loadMessagingConfig,
  normalizeLocalPhone,
  recordDeliveryLog,
  sendViaBaleSafir,
  sendViaSmsPanel,
} from "./messagingService";
import {
  buildInventoryListDigest,
  buildPriceListDigest,
  dispatchSystemEvent,
  ensureSystemNotificationTables,
  processCallLogNotification,
  type NotificationChannelMode,
} from "./systemNotifications";
import {
  redactDealForAccess,
  redactOrderForAccess,
  resolveCommissionAccessForSession,
  SENSITIVE_ORDER_FIELDS,
} from "./commissionApi";
import { getDivarCities, searchDivarListings } from "./divarService";
import { buildExtendedMcpTools } from "./mcpExtendedTools";
import { ensureCounterTables, formatTehranDateIso, mapDrawRow, mapStationRow } from "./counterRotationApi";
import { ensureWordpressTables } from "./wordpressApi";

export const MCP_PROTOCOL_VERSION = "2025-03-26";
export const MCP_SERVER_NAME = "autolead-mcp";
export const MCP_SERVER_VERSION = "1.2.0";

export const ALL_MCP_SCOPES = [
  { id: "inventory:read", label: "خواندن موجودی و بخشنامه فروش" },
  { id: "inventory:write", label: "ثبت و ویرایش موجودی و بخشنامه" },
  { id: "prices:read", label: "خواندن قیمت روز خودروها و آمار قیمت" },
  { id: "catalog:read", label: "جستجو در کاتالوگ خودروها" },
  { id: "crm:read", label: "خواندن مشتریان، جلسات، ژورنال و تماس‌ها" },
  { id: "crm:write", label: "ثبت و ویرایش مشتریان، جلسات و تماس‌ها" },
  { id: "orders:read", label: "خواندن سفارشات فروش خودرو" },
  { id: "orders:write", label: "ثبت سفارش و تغییر وضعیت سفارش" },
  { id: "deliveries:read", label: "خواندن ورود و خروج خودروهای صفر" },
  { id: "contracts:read", label: "خواندن قراردادها، نامه بانکی و لیزینگ" },
  { id: "hr:read", label: "خواندن مرخصی‌ها، کارکرد، اضافه‌کار، مساعده، صورتجلسات و چارت سازمانی" },
  { id: "hr:write", label: "ثبت مرخصی، اضافه‌کار، مساعده، صورتجلسه، اقدام اصلاحی و اطلاعیه" },
  { id: "counter:read", label: "خواندن برنامه نوبت‌دهی و قرعه‌کشی کانتر حضوری" },
  { id: "counter:write", label: "مدیریت محل‌ها، اجرای قرعه‌کشی و جابجایی نوبت کانتر" },
  { id: "wordpress:read", label: "خواندن مقالات وبلاگ، صفحات، محصولات، سفارشات و دیدگاه‌های وردپرس" },
  { id: "wordpress:write", label: "مدیریت دیدگاه‌های وردپرس (فقط مدیر کل)" },
  { id: "omnichannel:read", label: "خواندن مرکز پیام یکپارچه، کانال‌ها و قوانین پاسخگویی" },
  { id: "omnichannel:write", label: "ارسال پاسخ در تلگرام، بله، واتساپ و چت سایت" },
  { id: "operations:read", label: "خواندن انبار، همکاران، تیکت‌ها و نظرسنجی‌ها" },
  { id: "operations:write", label: "ثبت تراکنش انبار و تغییر وضعیت تیکت" },
  { id: "marketing:read", label: "خواندن کمپین‌های تبلیغاتی، پیامک، سرچ کنسول و بررسی باما" },
  { id: "messaging:send", label: "ارسال پیام بله، پیامک، لیست قیمت/موجودی و نظرسنجی" },
  { id: "analytics:read", label: "خواندن آمار، گزارشات خلاصه و عملکرد ۳۶۰ درجه پرسنل" },
  { id: "market:read", label: "جستجو در بازار دیوار" },
  { id: "admin:read", label: "خواندن کاربران، درخواست‌های ریست رمز، بازخورد ناشناس و قوانین اعلان" },
  { id: "admin:write", label: "مدیریت قوانین اطلاع‌رسانی و بستن درخواست ریست رمز" },
  { id: "commission:read", label: "خواندن کمیسیون و دوره‌ها (فقط مدیر کل)" },
] as const;

export type McpScope = (typeof ALL_MCP_SCOPES)[number]["id"];
const VALID_SCOPE_SET = new Set<string>(ALL_MCP_SCOPES.map((s) => s.id));

const NON_GM_FORBIDDEN_SCOPES = new Set<string>(["commission:read", "admin:read", "admin:write", "wordpress:write"]);

interface McpAuthContext {
  authType: "api_key" | "session" | "master_token" | "executive_ai";
  keyId: string | null;
  keyName: string;
  username: string;
  fullName: string;
  isAdmin: boolean;
  permissionLevel: number;
  scopes: Set<string>;
  rateLimitPerMin: number;
}

interface McpToolDef {
  name: string;
  title: string;
  description: string;
  scope: McpScope;
  inputSchema: Record<string, any>;
  execute: (args: Record<string, any>, auth: McpAuthContext) => Promise<any>;
}

// =====================================================================
// Schema Setup (idempotent)
// =====================================================================

let mcpTablesReady = false;
let mcpTablesPromise: Promise<void> | null = null;

export const ensureMcpTables = async (): Promise<void> => {
  if (mcpTablesReady) return;
  if (mcpTablesPromise) return mcpTablesPromise;
  mcpTablesPromise = (async () => {
    const db = getPool();
    await db.query(`
      CREATE TABLE IF NOT EXISTS \`mcp_api_keys\` (
        \`id\` VARCHAR(96) NOT NULL,
        \`name\` VARCHAR(160) NOT NULL,
        \`description\` VARCHAR(500) NULL,
        \`key_prefix\` VARCHAR(32) NOT NULL,
        \`key_hash\` VARCHAR(128) NOT NULL,
        \`key_salt\` VARCHAR(64) NOT NULL,
        \`scopes_json\` TEXT NOT NULL,
        \`owner_username\` VARCHAR(128) NOT NULL,
        \`owner_is_admin\` TINYINT(1) NOT NULL DEFAULT 0,
        \`enabled\` TINYINT(1) NOT NULL DEFAULT 1,
        \`rate_limit_per_min\` INT NOT NULL DEFAULT 60,
        \`expires_at\` TIMESTAMP NULL,
        \`last_used_at\` TIMESTAMP NULL,
        \`last_used_ip\` VARCHAR(64) NULL,
        \`total_calls\` BIGINT NOT NULL DEFAULT 0,
        \`created_at\` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
        \`updated_at\` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        PRIMARY KEY (\`id\`),
        UNIQUE KEY \`uq_mcp_key_prefix\` (\`key_prefix\`),
        KEY \`idx_mcp_keys_enabled\` (\`enabled\`)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `);

    await db.query(`
      CREATE TABLE IF NOT EXISTS \`mcp_audit_logs\` (
        \`id\` VARCHAR(96) NOT NULL,
        \`key_id\` VARCHAR(96) NULL,
        \`actor_name\` VARCHAR(160) NOT NULL,
        \`auth_type\` VARCHAR(32) NOT NULL,
        \`method\` VARCHAR(64) NOT NULL,
        \`tool_name\` VARCHAR(96) NULL,
        \`args_summary\` VARCHAR(500) NULL,
        \`status\` VARCHAR(24) NOT NULL,
        \`error_message\` VARCHAR(500) NULL,
        \`duration_ms\` INT NOT NULL DEFAULT 0,
        \`request_ip\` VARCHAR(64) NULL,
        \`created_at\` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
        PRIMARY KEY (\`id\`),
        KEY \`idx_mcp_audit_created\` (\`created_at\`),
        KEY \`idx_mcp_audit_tool\` (\`tool_name\`),
        KEY \`idx_mcp_audit_key\` (\`key_id\`)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `);
    mcpTablesReady = true;
  })().finally(() => {
    mcpTablesPromise = null;
  });
  return mcpTablesPromise;
};

// =====================================================================
// Crypto, Rate Limit & Sanitization Helpers
// =====================================================================

const hashApiKey = (secret: string, salt: string): string =>
  crypto.scryptSync(secret, salt, 32).toString("hex");

const verifyApiKeyHash = (secret: string, salt: string, expectedHex: string): boolean => {
  try {
    const actual = Buffer.from(hashApiKey(secret, salt), "hex");
    const expected = Buffer.from(expectedHex, "hex");
    return actual.length === expected.length && crypto.timingSafeEqual(actual, expected);
  } catch {
    return false;
  }
};

const safeTimingEqual = (a: string, b: string): boolean => {
  const bufA = Buffer.from(a, "utf8");
  const bufB = Buffer.from(b, "utf8");
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
};

const rateBuckets = new Map<string, { count: number; resetAt: number }>();
const checkRateLimit = (bucketKey: string, maxPerMin: number): boolean => {
  const now = Date.now();
  const limit = Math.max(5, Math.min(600, Math.floor(maxPerMin || 60)));
  const hit = rateBuckets.get(bucketKey);
  if (hit && hit.resetAt > now) {
    if (hit.count >= limit) return false;
    hit.count += 1;
    return true;
  }
  rateBuckets.set(bucketKey, { count: 1, resetAt: now + 60_000 });
  if (rateBuckets.size > 5000) {
    for (const [k, v] of rateBuckets.entries()) {
      if (v.resetAt <= now) rateBuckets.delete(k);
    }
  }
  return true;
};

const clampLimit = (v: unknown, fallback = 25, max = 100): number => {
  const n = Math.floor(Number(v));
  if (!Number.isFinite(n) || n <= 0) return fallback;
  return Math.min(max, n);
};

const sanitizeArgsSummary = (args: unknown): string => {
  if (!args || typeof args !== "object") return "";
  const copy: Record<string, any> = {};
  for (const [k, v] of Object.entries(args as Record<string, any>)) {
    if (/pass|secret|token|key|otp|authorization/i.test(k)) {
      copy[k] = "[REDACTED]";
    } else if (typeof v === "string") {
      copy[k] = v.length > 80 ? `${v.slice(0, 80)}...` : v;
    } else {
      copy[k] = v;
    }
  }
  try {
    return JSON.stringify(copy).slice(0, 480);
  } catch {
    return "";
  }
};

const parseScopesArray = (raw: unknown): McpScope[] => {
  let list: unknown[] = [];
  if (Array.isArray(raw)) list = raw;
  else if (typeof raw === "string" && raw.trim()) {
    try {
      const p = JSON.parse(raw);
      if (Array.isArray(p)) list = p;
    } catch {
      list = raw.split(",").map((x) => x.trim());
    }
  }
  const unique = new Set<McpScope>();
  for (const item of list) {
    const s = String(item || "").trim();
    if (s === "*") {
      for (const def of ALL_MCP_SCOPES) unique.add(def.id);
    } else if (VALID_SCOPE_SET.has(s)) {
      unique.add(s as McpScope);
    }
  }
  return Array.from(unique);
};

const hasScope = (auth: McpAuthContext, scope: McpScope): boolean => {
  if (!auth.scopes.has(scope)) return false;
  if (NON_GM_FORBIDDEN_SCOPES.has(scope) && !auth.isAdmin) return false;
  return true;
};

const getSessionActor = (auth: McpAuthContext): SessionPayload => ({
  id: 0,
  username: auth.username,
  fullName: auth.fullName,
  isAdmin: auth.isAdmin,
  permissionLevel: auth.permissionLevel,
  exp: Date.now() + 60_000,
});

const getRequestIp = (req: express.Request): string =>
  String(req.headers["x-forwarded-for"] || req.socket.remoteAddress || "unknown")
    .split(",")[0]
    .trim()
    .slice(0, 64);

const recordMcpAudit = async (entry: {
  keyId: string | null;
  actorName: string;
  authType: string;
  method: string;
  toolName?: string | null;
  argsSummary?: string;
  status: "OK" | "ERROR" | "DENIED" | "RATE_LIMITED";
  errorMessage?: string | null;
  durationMs: number;
  ip: string;
}) => {
  try {
    const db = getPool();
    await db.execute(
      `INSERT INTO \`mcp_audit_logs\`
        (id, key_id, actor_name, auth_type, method, tool_name, args_summary, status, error_message, duration_ms, request_ip)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        `ma-${Date.now()}-${crypto.randomBytes(4).toString("hex")}`,
        entry.keyId,
        entry.actorName.slice(0, 160),
        entry.authType.slice(0, 32),
        entry.method.slice(0, 64),
        entry.toolName ? entry.toolName.slice(0, 96) : null,
        entry.argsSummary ? entry.argsSummary.slice(0, 500) : null,
        entry.status,
        entry.errorMessage ? entry.errorMessage.slice(0, 500) : null,
        Math.max(0, Math.round(entry.durationMs)),
        entry.ip.slice(0, 64),
      ]
    );
  } catch (err: any) {
    console.warn("mcp_audit_logs write skipped:", err?.code || err?.message);
  }
};

// =====================================================================
// Authentication Resolver for MCP Clients (API Key | Session JWT | Env Master Token)
// =====================================================================

const extractRawMcpToken = (req: express.Request): string => {
  const apiKeyHeader = String(req.headers["x-mcp-api-key"] || "").trim();
  if (apiKeyHeader) return apiKeyHeader;
  const authHeader = String(req.headers.authorization || "").trim();
  if (authHeader.toLowerCase().startsWith("bearer ")) {
    return authHeader.slice(7).trim();
  }
  return "";
};

const authenticateMcpRequest = async (req: express.Request): Promise<McpAuthContext | null> => {
  const token = extractRawMcpToken(req);
  if (!token) return null;

  // 1. Optional server-side env master token (constant-time compare)
  const masterToken = String(process.env.MCP_MASTER_TOKEN || "").trim();
  if (masterToken && masterToken.length >= 16 && safeTimingEqual(token, masterToken)) {
    return {
      authType: "master_token",
      keyId: null,
      keyName: "MCP_MASTER_TOKEN",
      username: "mcp-master",
      fullName: "AutoLead Master Agent",
      isAdmin: true,
      permissionLevel: 10,
      scopes: new Set(ALL_MCP_SCOPES.map((s) => s.id)),
      rateLimitPerMin: 180,
    };
  }

  // 2. Scoped DB-backed MCP API key format: al_mcp_<prefix>_<secret>
  if (token.startsWith("al_mcp_")) {
    const parts = token.split("_");
    if (parts.length >= 4) {
      const prefix = parts[2];
      const secret = parts.slice(3).join("_");
      if (/^[a-f0-9]{8,24}$/i.test(prefix) && secret.length >= 24) {
        await ensureMcpTables();
        const db = getPool();
        const [rows] = await db.execute<RowDataPacket[]>(
          "SELECT * FROM `mcp_api_keys` WHERE key_prefix = ? LIMIT 1",
          [prefix]
        );
        const keyRow = rows[0];
        if (!keyRow || !keyRow.enabled) return null;
        if (keyRow.expires_at && new Date(keyRow.expires_at).getTime() < Date.now()) {
          return null;
        }
        if (!verifyApiKeyHash(secret, String(keyRow.key_salt), String(keyRow.key_hash))) {
          return null;
        }
        const isAdmin = Boolean(keyRow.owner_is_admin);
        const rawScopes = parseScopesArray(keyRow.scopes_json);
        const effectiveScopes = new Set(
          rawScopes.filter((s) => isAdmin || !NON_GM_FORBIDDEN_SCOPES.has(s))
        );
        // Best-effort usage telemetry update
        const ip = getRequestIp(req);
        void db
          .execute(
            "UPDATE `mcp_api_keys` SET last_used_at = NOW(), last_used_ip = ?, total_calls = total_calls + 1 WHERE id = ?",
            [ip, String(keyRow.id)]
          )
          .catch(() => {});

        return {
          authType: "api_key",
          keyId: String(keyRow.id),
          keyName: String(keyRow.name),
          username: String(keyRow.owner_username || "mcp-agent"),
          fullName: `Agent: ${String(keyRow.name)}`,
          isAdmin,
          permissionLevel: isAdmin ? 10 : 4,
          scopes: effectiveScopes,
          rateLimitPerMin: Math.max(5, Number(keyRow.rate_limit_per_min || 60)),
        };
      }
    }
    return null;
  }

  // 3. Existing AutoLead user session JWT Bearer token (enforces real user permission profile)
  const session = extractSession(req);
  if (session) {
    const profile = await loadUserPermissionProfile(
      session.username,
      Boolean(session.isAdmin),
      Number(session.permissionLevel)
    );
    const isAdmin = Boolean(profile.isFullAccess);
    const scopes = new Set<string>();
    if (isAdmin) {
      for (const def of ALL_MCP_SCOPES) scopes.add(def.id);
    } else if (profile.permissions.length > 0) {
      const can = (modules: string[], action: string) =>
        profile.permissions.some(
          (p) =>
            modules.includes(String(p?.module || "")) &&
            Array.isArray(p?.actions) &&
            p.actions.includes(action)
        );
      if (can(["conditions", "inventory"], "view")) scopes.add("inventory:read");
      if (can(["conditions", "inventory"], "create") || can(["conditions", "inventory"], "edit"))
        scopes.add("inventory:write");
      if (can(["prices"], "view")) scopes.add("prices:read");
      if (can(["cars"], "view")) scopes.add("catalog:read");
      if (can(["users"], "view")) scopes.add("crm:read");
      if (can(["users"], "create") || can(["users"], "edit")) scopes.add("crm:write");
      if (can(["orders"], "view")) scopes.add("orders:read");
      if (can(["orders"], "create") || can(["orders"], "edit")) scopes.add("orders:write");
      if (can(["zero-car-delivery"], "view")) scopes.add("deliveries:read");
      if (can(["bank-letter"], "view")) scopes.add("contracts:read");
      if (can(["leave-requests", "announcements"], "view")) scopes.add("hr:read");
      if (
        can(["leave-requests", "announcements"], "create") ||
        can(["leave-requests", "announcements"], "edit")
      )
        scopes.add("hr:write");
      if (can(["notification-center"], "create") || can(["notification-center"], "edit"))
        scopes.add("messaging:send");
      if (can(["reports"], "view")) scopes.add("analytics:read");
      if (can(["prices", "used-cars", "cars"], "view")) scopes.add("market:read");
      // Universal read access to Counter Rotation schedule & published blog
      scopes.add("counter:read");
      scopes.add("wordpress:read");
      if (profile.userLevel >= 6 || can(["counter-rotation"], "edit")) {
        scopes.add("counter:write");
      }
      if (can(["omnichannel", "whatsapp", "smart-messenger", "notification-center"], "view")) {
        scopes.add("omnichannel:read");
      }
      if (can(["omnichannel", "whatsapp", "smart-messenger"], "create") || can(["omnichannel", "whatsapp", "smart-messenger"], "edit")) {
        scopes.add("omnichannel:write");
      }
      if (can(["storage-center", "collabration", "requests-hub", "survey"], "view")) {
        scopes.add("operations:read");
      }
      if (can(["storage-center", "requests-hub"], "create") || can(["storage-center", "requests-hub"], "edit")) {
        scopes.add("operations:write");
      }
      if (can(["advertising", "sms-campaigns", "marketing-strategy", "gsc-reports"], "view")) {
        scopes.add("marketing:read");
      }
    } else {
      // Safe read-only baseline for authenticated users without explicit permission rows
      scopes.add("inventory:read");
      scopes.add("prices:read");
      scopes.add("catalog:read");
      scopes.add("counter:read");
      scopes.add("wordpress:read");
    }
    return {
      authType: "session",
      keyId: null,
      keyName: session.username,
      username: session.username,
      fullName: session.fullName || session.username,
      isAdmin,
      permissionLevel: profile.userLevel,
      scopes,
      rateLimitPerMin: 90,
    };
  }

  return null;
};

// =====================================================================
// Safe Condition Visibility Filter
// =====================================================================

const redactConditionRow = (row: Record<string, any>, isAdmin: boolean) => {
  const copy: Record<string, any> = { ...row };
  if (!isAdmin) {
    delete copy.owner_name;
    delete copy.ownerName;
    delete copy.owner_phone;
    delete copy.ownerPhone;
    delete copy.owner_notes;
    delete copy.contract_status;
    delete copy.attorney_status;
  }
  return copy;
};

const stripSensitiveOrderInput = (body: Record<string, any>, canViewAmounts: boolean) => {
  const copy: Record<string, any> = { ...body };
  if (!canViewAmounts) {
    for (const f of SENSITIVE_ORDER_FIELDS) delete copy[f];
  }
  return copy;
};

// =====================================================================
// Tool Definitions (Covering All AutoLead Features)
// =====================================================================

const buildTools = (): McpToolDef[] => [
  // ---- Inventory / Sales Circulars ----
  {
    name: "inventory_list",
    title: "List Inventory & Sales Circulars",
    description: "لیست موجودی و بخشنامه‌های فروش خودرو را با امکان جستجو و فیلتر وضعیت برمی‌گرداند.",
    scope: "inventory:read",
    inputSchema: {
      type: "object",
      properties: {
        search: { type: "string", description: "عبارت جستجو در نام خودرو یا شرکت" },
        status: { type: "string", description: "فیلتر وضعیت (اختیاری)" },
        limit: { type: "integer", minimum: 1, maximum: 100, default: 25 },
      },
    },
    execute: async (args, auth) => {
      const db = getPool();
      const table = await resolveActualTableName(db, "conditions");
      const limit = clampLimit(args.limit, 25, 100);
      const search = String(args.search || "").trim();
      const status = String(args.status || "").trim();
      const where: string[] = [];
      const params: any[] = [];
      if (search) {
        where.push("(COALESCE(carName,'') LIKE ? OR COALESCE(name,'') LIKE ? OR COALESCE(company,'') LIKE ?)");
        const pat = `%${search}%`;
        params.push(pat, pat, pat);
      }
      if (status) {
        where.push("COALESCE(status,'') LIKE ?");
        params.push(`%${status}%`);
      }
      const sql = `SELECT * FROM \`${table}\` ${where.length ? `WHERE ${where.join(" AND ")}` : ""} ORDER BY id DESC LIMIT ?`;
      const [rows] = await db.execute<RowDataPacket[]>(sql, [...params, limit]);
      return {
        count: rows.length,
        items: rows.map((r) => redactConditionRow(r, auth.isAdmin)),
      };
    },
  },
  {
    name: "inventory_get",
    title: "Get Inventory Item",
    description: "جزئیات یک بخشنامه فروش / موجودی را با شناسه (id) برمی‌گرداند.",
    scope: "inventory:read",
    inputSchema: {
      type: "object",
      required: ["id"],
      properties: {
        id: { type: "integer", minimum: 1 },
      },
    },
    execute: async (args, auth) => {
      const id = Number(args.id);
      if (!Number.isInteger(id) || id <= 0) throw new Error("شناسه موجودی نامعتبر است.");
      const db = getPool();
      const table = await resolveActualTableName(db, "conditions");
      const [rows] = await db.execute<RowDataPacket[]>(
        `SELECT * FROM \`${table}\` WHERE id = ? LIMIT 1`,
        [id]
      );
      if (!rows[0]) throw new Error("رکورد موجودی یافت نشد.");
      return redactConditionRow(rows[0], auth.isAdmin);
    },
  },
  {
    name: "inventory_create",
    title: "Create Inventory / Circular Entry",
    description: "ثبت یک موجودی یا بخشنامه فروش جدید در سامانه.",
    scope: "inventory:write",
    inputSchema: {
      type: "object",
      required: ["carName"],
      properties: {
        carName: { type: "string" },
        company: { type: "string" },
        price: { type: "number" },
        color: { type: "string" },
        delivery: { type: "string" },
        status: { type: "string" },
        description: { type: "string" },
        partner_notes: { type: "string" },
      },
    },
    execute: async (args, auth) => {
      const db = getPool();
      const table = await resolveActualTableName(db, "conditions");
      const cols = await getTableColumns(table);
      const allowed = Array.from(cols).filter((c) => c !== "id");
      const payload = {
        ...args,
        name: args.carName,
        carName: args.carName,
      };
      const { row } = await insertRow(table, allowed, payload, getSessionActor(auth));
      return { success: true, item: redactConditionRow(row, auth.isAdmin) };
    },
  },
  {
    name: "inventory_update",
    title: "Update Inventory Item",
    description: "ویرایش قیمت، وضعیت، رنگ یا توضیحات یک رکورد موجودی.",
    scope: "inventory:write",
    inputSchema: {
      type: "object",
      required: ["id"],
      properties: {
        id: { type: "integer", minimum: 1 },
        carName: { type: "string" },
        price: { type: "number" },
        color: { type: "string" },
        delivery: { type: "string" },
        status: { type: "string" },
        description: { type: "string" },
        partner_notes: { type: "string" },
      },
    },
    execute: async (args, auth) => {
      const id = Number(args.id);
      if (!Number.isInteger(id) || id <= 0) throw new Error("شناسه موجودی نامعتبر است.");
      const db = getPool();
      const table = await resolveActualTableName(db, "conditions");
      const cols = await getTableColumns(table);
      const allowed = Array.from(cols).filter((c) => c !== "id");
      const { id: _ignore, ...patch } = args;
      await updateRowById(table, "id", id, allowed, patch, getSessionActor(auth));
      return { success: true, id };
    },
  },

  // ---- Prices & Catalog ----
  {
    name: "prices_list",
    title: "List Car Prices",
    description: "دریافت آخرین لیست قیمت بازار و کارخانه خودروها با قابلیت جستجو.",
    scope: "prices:read",
    inputSchema: {
      type: "object",
      properties: {
        search: { type: "string" },
        limit: { type: "integer", minimum: 1, maximum: 100, default: 25 },
      },
    },
    execute: async (args) => {
      const db = getPool();
      const table = await resolveActualTableName(db, "prices");
      const limit = clampLimit(args.limit, 25, 100);
      const search = String(args.search || "").trim();
      const [rows] = search
        ? await db.execute<RowDataPacket[]>(
            `SELECT * FROM \`${table}\` WHERE COALESCE(car,'') LIKE ? OR COALESCE(company,'') LIKE ? ORDER BY id DESC LIMIT ?`,
            [`%${search}%`, `%${search}%`, limit]
          )
        : await db.execute<RowDataPacket[]>(
            `SELECT * FROM \`${table}\` ORDER BY id DESC LIMIT ?`,
            [limit]
          );
      return { count: rows.length, items: rows };
    },
  },
  {
    name: "prices_stats",
    title: "Get Car Price Stats",
    description: "دریافت آمار تغییرات قیمت خودروها (car_price_stats).",
    scope: "prices:read",
    inputSchema: {
      type: "object",
      properties: {
        search: { type: "string" },
        limit: { type: "integer", minimum: 1, maximum: 100, default: 25 },
      },
    },
    execute: async (args) => {
      const db = getPool();
      const table = await resolveActualTableName(db, "car_price_stats");
      const limit = clampLimit(args.limit, 25, 100);
      const search = String(args.search || "").trim();
      try {
        const [rows] = search
          ? await db.execute<RowDataPacket[]>(
              `SELECT * FROM \`${table}\` WHERE COALESCE(car,'') LIKE ? OR COALESCE(name,'') LIKE ? ORDER BY id DESC LIMIT ?`,
              [`%${search}%`, `%${search}%`, limit]
            )
          : await db.execute<RowDataPacket[]>(
              `SELECT * FROM \`${table}\` ORDER BY id DESC LIMIT ?`,
              [limit]
            );
        return { count: rows.length, items: rows };
      } catch {
        const [rows] = await db.execute<RowDataPacket[]>(
          `SELECT * FROM \`${table}\` LIMIT ?`,
          [limit]
        );
        return { count: rows.length, items: rows };
      }
    },
  },
  {
    name: "catalog_cars_search",
    title: "Search Car Catalog",
    description: "جستجو در کاتالوگ مشخصات فنی و امکانات خودروهای AutoLead.",
    scope: "catalog:read",
    inputSchema: {
      type: "object",
      properties: {
        query: { type: "string" },
        limit: { type: "integer", minimum: 1, maximum: 100, default: 20 },
      },
    },
    execute: async (args) => {
      const db = getPool();
      const table = await resolveActualTableName(db, "cars");
      const limit = clampLimit(args.limit, 20, 100);
      const q = String(args.query || "").trim();
      try {
        const [rows] = q
          ? await db.execute<RowDataPacket[]>(
              `SELECT * FROM \`${table}\` WHERE COALESCE(name,'') LIKE ? OR COALESCE(brand,'') LIKE ? OR COALESCE(company,'') LIKE ? ORDER BY id DESC LIMIT ?`,
              [`%${q}%`, `%${q}%`, `%${q}%`, limit]
            )
          : await db.execute<RowDataPacket[]>(
              `SELECT * FROM \`${table}\` ORDER BY id DESC LIMIT ?`,
              [limit]
            );
        return { count: rows.length, items: rows };
      } catch {
        const [rows] = await db.execute<RowDataPacket[]>(
          `SELECT * FROM \`${table}\` LIMIT ?`,
          [limit]
        );
        return { count: rows.length, items: rows };
      }
    },
  },

  // ---- CRM (Leads, Meetings, Journals, Call Logs) ----
  {
    name: "crm_leads_list",
    title: "List CRM Leads & Customers",
    description: "لیست مشتریان و سرنخ‌های فروش (CRM) با امکان جستجو بر اساس نام، موبایل یا خودرو.",
    scope: "crm:read",
    inputSchema: {
      type: "object",
      properties: {
        search: { type: "string" },
        status: { type: "string" },
        limit: { type: "integer", minimum: 1, maximum: 100, default: 25 },
      },
    },
    execute: async (args) => {
      const db = getPool();
      const table = await resolveActualTableName(db, "contacts");
      const limit = clampLimit(args.limit, 25, 100);
      const search = String(args.search || "").trim();
      const status = String(args.status || "").trim();
      const where: string[] = [];
      const params: any[] = [];
      if (search) {
        where.push("(COALESCE(FullName,'') LIKE ? OR COALESCE(Number,'') LIKE ? OR COALESCE(Car,'') LIKE ? OR COALESCE(description,'') LIKE ?)");
        const pat = `%${search}%`;
        params.push(pat, pat, pat, pat);
      }
      if (status) {
        where.push("COALESCE(leadStatus,'') LIKE ?");
        params.push(`%${status}%`);
      }
      const sql = `SELECT * FROM \`${table}\` ${where.length ? `WHERE ${where.join(" AND ")}` : ""} ORDER BY id DESC LIMIT ?`;
      const [rows] = await db.execute<RowDataPacket[]>(sql, [...params, limit]);
      return { count: rows.length, items: rows };
    },
  },
  {
    name: "crm_leads_get",
    title: "Get CRM Lead Details",
    description: "دریافت جزئیات یک مشتری به همراه جلسات و یادداشت‌های اخیر او.",
    scope: "crm:read",
    inputSchema: {
      type: "object",
      required: ["id"],
      properties: { id: { type: "integer", minimum: 1 } },
    },
    execute: async (args) => {
      const id = Number(args.id);
      if (!Number.isInteger(id) || id <= 0) throw new Error("شناسه مشتری نامعتبر است.");
      const db = getPool();
      const contactsTable = await resolveActualTableName(db, "contacts");
      const [leads] = await db.execute<RowDataPacket[]>(
        `SELECT * FROM \`${contactsTable}\` WHERE id = ? LIMIT 1`,
        [id]
      );
      if (!leads[0]) throw new Error("مشتری یافت نشد.");
      let meetings: RowDataPacket[] = [];
      try {
        const mt = await resolveActualTableName(db, "crm_meetings");
        const [mRows] = await db.execute<RowDataPacket[]>(
          `SELECT * FROM \`${mt}\` WHERE customer_id = ? ORDER BY id DESC LIMIT 10`,
          [id]
        );
        meetings = mRows;
      } catch {
        meetings = [];
      }
      return { lead: leads[0], recentMeetings: meetings };
    },
  },
  {
    name: "crm_lead_create",
    title: "Create CRM Lead",
    description: "ثبت یک سرنخ/مشتری جدید در بخش CRM.",
    scope: "crm:write",
    inputSchema: {
      type: "object",
      required: ["FullName", "Number"],
      properties: {
        FullName: { type: "string" },
        Number: { type: "string" },
        Car: { type: "string" },
        leadStatus: { type: "string" },
        reference: { type: "string" },
        description: { type: "string" },
      },
    },
    execute: async (args, auth) => {
      const db = getPool();
      const table = await resolveActualTableName(db, "contacts");
      const cols = await getTableColumns(table);
      const allowed = Array.from(cols).filter((c) => c !== "id");
      const { row } = await insertRow(table, allowed, args, getSessionActor(auth));
      return { success: true, lead: row };
    },
  },
  {
    name: "crm_lead_update",
    title: "Update CRM Lead",
    description: "بروزرسانی وضعیت، توضیحات، کارشناس پیگیری یا خودروی درخواستی مشتری.",
    scope: "crm:write",
    inputSchema: {
      type: "object",
      required: ["id"],
      properties: {
        id: { type: "integer", minimum: 1 },
        FullName: { type: "string" },
        Car: { type: "string" },
        leadStatus: { type: "string" },
        LastAction: { type: "string" },
        crmPerson: { type: "string" },
        description: { type: "string" },
      },
    },
    execute: async (args, auth) => {
      const id = Number(args.id);
      if (!Number.isInteger(id) || id <= 0) throw new Error("شناسه مشتری نامعتبر است.");
      const db = getPool();
      const table = await resolveActualTableName(db, "contacts");
      const cols = await getTableColumns(table);
      const allowed = Array.from(cols).filter((c) => c !== "id");
      const { id: _ignore, ...patch } = args;
      await updateRowById(table, "id", id, allowed, patch, getSessionActor(auth));
      return { success: true, id };
    },
  },
  {
    name: "crm_meetings_list",
    title: "List CRM Meetings",
    description: "دریافت لیست جلسات و پیگیری‌های ثبت‌شده مشتریان.",
    scope: "crm:read",
    inputSchema: {
      type: "object",
      properties: {
        customer_id: { type: "integer" },
        limit: { type: "integer", minimum: 1, maximum: 100, default: 25 },
      },
    },
    execute: async (args) => {
      const db = getPool();
      const table = await resolveActualTableName(db, "crm_meetings");
      const limit = clampLimit(args.limit, 25, 100);
      const [rows] = args.customer_id
        ? await db.execute<RowDataPacket[]>(
            `SELECT * FROM \`${table}\` WHERE customer_id = ? ORDER BY id DESC LIMIT ?`,
            [Number(args.customer_id), limit]
          )
        : await db.execute<RowDataPacket[]>(
            `SELECT * FROM \`${table}\` ORDER BY id DESC LIMIT ?`,
            [limit]
          );
      return { count: rows.length, items: rows };
    },
  },
  {
    name: "crm_call_logs_list",
    title: "List VoIP Call Logs",
    description: "دریافت گزارش تماس‌های تلفنی ثبت‌شده در مرکز تماس.",
    scope: "crm:read",
    inputSchema: {
      type: "object",
      properties: {
        phone: { type: "string" },
        limit: { type: "integer", minimum: 1, maximum: 100, default: 25 },
      },
    },
    execute: async (args) => {
      const db = getPool();
      const table = await resolveActualTableName(db, "crm_call_logs");
      const limit = clampLimit(args.limit, 25, 100);
      const phone = String(args.phone || "").trim();
      const [rows] = phone
        ? await db.execute<RowDataPacket[]>(
            `SELECT * FROM \`${table}\` WHERE COALESCE(cid,'') LIKE ? OR COALESCE(destination,'') LIKE ? ORDER BY id DESC LIMIT ?`,
            [`%${phone}%`, `%${phone}%`, limit]
          )
        : await db.execute<RowDataPacket[]>(
            `SELECT * FROM \`${table}\` ORDER BY id DESC LIMIT ?`,
            [limit]
          );
      return { count: rows.length, items: rows };
    },
  },
  {
    name: "crm_call_log_create",
    title: "Log Telephony Call",
    description: "ثبت تماس جدید و ارزیابی خودکار ارسال فرم نظرسنجی یا عذرخواهی تماس بی‌پاسخ.",
    scope: "crm:write",
    inputSchema: {
      type: "object",
      required: ["direction"],
      properties: {
        cid: { type: "string" },
        destination: { type: "string" },
        direction: { type: "string", enum: ["inbound", "outbound"] },
        callDuration: { type: "number", minimum: 0 },
        operator: { type: "string" },
        status: { type: "string" },
      },
    },
    execute: async (args, auth) => {
      const db = getPool();
      const table = await resolveActualTableName(db, "crm_call_logs");
      const cols = await getTableColumns(table);
      const allowed = Array.from(cols).filter((c) => c !== "id");
      const { row } = await insertRow(table, allowed, args, getSessionActor(auth));
      const notif = await processCallLogNotification({
        id: row?.id,
        cid: row?.cid || args.cid,
        destination: row?.destination || args.destination,
        direction: row?.direction || args.direction,
        callDuration: row?.callDuration ?? args.callDuration,
        status: row?.status || args.status,
      }).catch(() => ({ ok: false, action: "error" }));
      return { success: true, callLog: row, autoNotification: notif };
    },
  },

  // ---- Sales Orders ----
  {
    name: "orders_list",
    title: "List Car Sales Orders",
    description: "دریافت لیست سفارشات فروش خودرو (مبالغ کمیسیون و سود برای غیر مدیر کل مخفی می‌ماند).",
    scope: "orders:read",
    inputSchema: {
      type: "object",
      properties: {
        status: { type: "string" },
        search: { type: "string" },
        limit: { type: "integer", minimum: 1, maximum: 100, default: 25 },
      },
    },
    execute: async (args, auth) => {
      const db = getPool();
      const table = await resolveActualTableName(db, "CarOrders");
      const access = await resolveCommissionAccessForSession(
        { getPool, loadUserPermissionProfile },
        {
          id: 0,
          username: auth.username,
          fullName: auth.fullName,
          isAdmin: auth.isAdmin,
          permissionLevel: auth.permissionLevel,
        }
      );
      const limit = clampLimit(args.limit, 25, 100);
      const where: string[] = [];
      const params: any[] = [];
      if (args.status) {
        where.push("COALESCE(status,'') LIKE ?");
        params.push(`%${String(args.status).trim()}%`);
      }
      if (args.search) {
        const pat = `%${String(args.search).trim()}%`;
        where.push("(COALESCE(buyerName,'') LIKE ? OR COALESCE(carName,'') LIKE ? OR COALESCE(trackingCode,'') LIKE ?)");
        params.push(pat, pat, pat);
      }
      const sql = `SELECT * FROM \`${table}\` ${where.length ? `WHERE ${where.join(" AND ")}` : ""} ORDER BY id DESC LIMIT ?`;
      const [rows] = await db.execute<RowDataPacket[]>(sql, [...params, limit]);
      return {
        count: rows.length,
        items: rows.map((r) => redactOrderForAccess(r, access.canViewAmounts)),
      };
    },
  },
  {
    name: "orders_create",
    title: "Create Car Sales Order",
    description: "ثبت سفارش فروش خودرو جدید و ارسال خودکار اطلاع‌رسانی بله/پیامک به مدیران.",
    scope: "orders:write",
    inputSchema: {
      type: "object",
      required: ["buyerName", "carName"],
      properties: {
        buyerName: { type: "string" },
        buyerPhone: { type: "string" },
        buyerCity: { type: "string" },
        carName: { type: "string" },
        selectedColor: { type: "string" },
        proposedPrice: { type: "number" },
        userNotes: { type: "string" },
      },
    },
    execute: async (args, auth) => {
      const db = getPool();
      const table = await resolveActualTableName(db, "CarOrders");
      const cols = await getTableColumns(table);
      const allowed = Array.from(cols).filter((c) => c !== "id");
      const clean = stripSensitiveOrderInput(args, auth.isAdmin);
      const trackingCode = `ORD-${Date.now().toString().slice(-6)}`;
      const { row } = await insertRow(
        table,
        allowed,
        { ...clean, trackingCode, status: "PENDING" },
        getSessionActor(auth)
      );
      void dispatchSystemEvent("car_order_created", {
        trackingCode: String(row?.trackingCode || trackingCode),
        customerName: String(args.buyerName),
        carModel: String(args.carName),
        actorName: auth.fullName,
        actorUsername: auth.username,
      }).catch(() => {});
      return { success: true, order: redactOrderForAccess(row, auth.isAdmin) };
    },
  },
  {
    name: "orders_update_status",
    title: "Update Order Status",
    description: "تغییر وضعیت یک سفارش فروش خودرو و ارسال اطلاع‌رسانی به ثبت‌کننده سفارش.",
    scope: "orders:write",
    inputSchema: {
      type: "object",
      required: ["id", "status"],
      properties: {
        id: { type: "integer", minimum: 1 },
        status: { type: "string" },
        adminNotes: { type: "string" },
      },
    },
    execute: async (args, auth) => {
      const id = Number(args.id);
      if (!Number.isInteger(id) || id <= 0) throw new Error("شناسه سفارش نامعتبر است.");
      const db = getPool();
      const table = await resolveActualTableName(db, "CarOrders");
      const [prevRows] = await db.execute<RowDataPacket[]>(
        `SELECT * FROM \`${table}\` WHERE id = ? LIMIT 1`,
        [id]
      );
      const prev = prevRows[0];
      if (!prev) throw new Error("سفارش یافت نشد.");
      const patch: Record<string, any> = { status: String(args.status).trim() };
      if (args.adminNotes !== undefined) patch.adminNotes = String(args.adminNotes).trim();
      await updateRowById(table, "id", id, ["status", "adminNotes"], patch, getSessionActor(auth));
      void dispatchSystemEvent("car_order_status_changed", {
        trackingCode: String(prev.trackingCode || id),
        customerName: String(prev.buyerName || "—"),
        carModel: String(prev.carName || "—"),
        status: patch.status,
        actorName: auth.fullName,
        actorUsername: auth.username,
        ownerUsername: String(prev.created_by || prev.createdBy || ""),
      }).catch(() => {});
      return { success: true, id, status: patch.status };
    },
  },

  // ---- Deliveries & Contracts ----
  {
    name: "deliveries_list",
    title: "List Zero-Km Car Deliveries",
    description: "دریافت لیست ورود و خروج و تحویل خودروهای صفر کیلومتر.",
    scope: "deliveries:read",
    inputSchema: {
      type: "object",
      properties: { limit: { type: "integer", minimum: 1, maximum: 100, default: 25 } },
    },
    execute: async (args) => {
      const db = getPool();
      const table = await resolveActualTableName(db, "ZeroCarDelivery");
      const limit = clampLimit(args.limit, 25, 100);
      const [rows] = await db.execute<RowDataPacket[]>(
        `SELECT * FROM \`${table}\` ORDER BY id DESC LIMIT ?`,
        [limit]
      );
      return { count: rows.length, items: rows };
    },
  },
  {
    name: "contracts_list",
    title: "List Contracts, Bank Letters & Leasing",
    description: "دریافت لیست پرونده‌های لیزینگ، نامه‌های بانکی، مبایعه‌نامه‌ها و پیش‌قراردادها.",
    scope: "contracts:read",
    inputSchema: {
      type: "object",
      required: ["collection"],
      properties: {
        collection: {
          type: "string",
          enum: [
            "leasing_cases",
            "bank_letters",
            "car_peace_contracts",
            "pre_contracts",
            "free_bills",
            "document_dossiers",
          ],
        },
        limit: { type: "integer", minimum: 1, maximum: 100, default: 20 },
      },
    },
    execute: async (args) => {
      await ensureAppTables(getPool);
      const db = getPool();
      const limit = clampLimit(args.limit, 20, 100);
      const col = String(args.collection);
      const map: Record<string, { table: string; kind?: string }> = {
        leasing_cases: { table: "leasing_cases" },
        bank_letters: { table: "bank_letters" },
        car_peace_contracts: { table: "car_peace_contracts" },
        document_dossiers: { table: "document_dossiers" },
        pre_contracts: { table: "additional_document_forms", kind: "pre_contract" },
        free_bills: { table: "additional_document_forms", kind: "free_bill" },
      };
      const spec = map[col];
      if (!spec) throw new Error("نام کالکشن نامعتبر است.");
      const [rows] = spec.kind
        ? await db.execute<RowDataPacket[]>(
            `SELECT id, payload_json, updated_at, created_by_name FROM \`${spec.table}\` WHERE form_kind = ? ORDER BY updated_at DESC LIMIT ?`,
            [spec.kind, limit]
          )
        : await db.execute<RowDataPacket[]>(
            `SELECT id, payload_json, updated_at, created_by_name FROM \`${spec.table}\` ORDER BY updated_at DESC LIMIT ?`,
            [limit]
          );
      const items = rows.map((r) => {
        try {
          return JSON.parse(String(r.payload_json || "{}"));
        } catch {
          return { id: r.id, updated_at: r.updated_at };
        }
      });
      return { collection: col, count: items.length, items };
    },
  },

  // ---- HR (Leave Requests & Announcements) ----
  {
    name: "hr_leave_requests_list",
    title: "List Leave Requests",
    description: "دریافت لیست درخواست‌های مرخصی پرسنل.",
    scope: "hr:read",
    inputSchema: {
      type: "object",
      properties: { limit: { type: "integer", minimum: 1, maximum: 100, default: 25 } },
    },
    execute: async (args) => {
      const db = getPool();
      const table = await resolveActualTableName(db, "requests");
      const [rows] = await db.execute<RowDataPacket[]>(
        `SELECT * FROM \`${table}\` ORDER BY id DESC LIMIT ?`,
        [clampLimit(args.limit, 25, 100)]
      );
      return { count: rows.length, items: rows };
    },
  },
  {
    name: "hr_leave_request_create",
    title: "Submit Leave Request",
    description: "ثبت درخواست مرخصی جدید و ارسال خودکار اعلان به مدیران.",
    scope: "hr:write",
    inputSchema: {
      type: "object",
      required: ["type", "reason"],
      properties: {
        type: { type: "string" },
        startDate: { type: "string" },
        endDate: { type: "string" },
        reason: { type: "string" },
      },
    },
    execute: async (args, auth) => {
      const db = getPool();
      const table = await resolveActualTableName(db, "requests");
      const cols = await getTableColumns(table);
      const allowed = Array.from(cols).filter((c) => c !== "id");
      const { row } = await insertRow(
        table,
        allowed,
        { ...args, status: "PENDING" },
        getSessionActor(auth)
      );
      void dispatchSystemEvent("leave_created", {
        title: String(args.type),
        details: [args.type, args.startDate, args.endDate, args.reason].filter(Boolean).join(" | "),
        actorName: auth.fullName,
        actorUsername: auth.username,
        ownerUsername: auth.username,
      }).catch(() => {});
      return { success: true, leaveRequest: row };
    },
  },
  {
    name: "hr_leave_request_decide",
    title: "Approve or Reject Leave Request",
    description: "تایید یا رد یک درخواست مرخصی و ارسال خودکار اعلان بله/پیامک به متقاضی.",
    scope: "hr:write",
    inputSchema: {
      type: "object",
      required: ["id", "decision"],
      properties: {
        id: { type: "integer", minimum: 1 },
        decision: { type: "string", enum: ["APPROVED", "REJECTED"] },
        note: { type: "string" },
      },
    },
    execute: async (args, auth) => {
      const id = Number(args.id);
      if (!Number.isInteger(id) || id <= 0) throw new Error("شناسه درخواست نامعتبر است.");
      const decision = args.decision === "APPROVED" ? "APPROVED" : "REJECTED";
      const db = getPool();
      const table = await resolveActualTableName(db, "requests");
      const [prevRows] = await db.execute<RowDataPacket[]>(
        `SELECT * FROM \`${table}\` WHERE id = ? LIMIT 1`,
        [id]
      );
      const prev = prevRows[0];
      if (!prev) throw new Error("درخواست مرخصی یافت نشد.");
      const cols = await getTableColumns(table);
      const allowed = Array.from(cols).filter((c) => c !== "id");
      await updateRowById(
        table,
        "id",
        id,
        allowed,
        { status: decision, ...(args.note ? { description: String(args.note) } : {}) },
        getSessionActor(auth)
      );
      void dispatchSystemEvent(decision === "APPROVED" ? "leave_approved" : "leave_rejected", {
        details: [prev.type, prev.startDate, args.note].filter(Boolean).join(" | "),
        actorName: auth.fullName,
        actorUsername: auth.username,
        ownerUsername: String(prev.created_by || prev.username || ""),
        ownerName: String(prev.created_by_name || prev.fullName || ""),
      }).catch(() => {});
      return { success: true, id, status: decision };
    },
  },
  {
    name: "hr_announcements_list",
    title: "List Internal Announcements",
    description: "دریافت لیست اطلاعیه‌های داخلی سازمان.",
    scope: "hr:read",
    inputSchema: {
      type: "object",
      properties: { limit: { type: "integer", minimum: 1, maximum: 100, default: 20 } },
    },
    execute: async (args) => {
      const db = getPool();
      const table = await resolveActualTableName(db, "anouncement");
      const [rows] = await db.execute<RowDataPacket[]>(
        `SELECT * FROM \`${table}\` ORDER BY id DESC LIMIT ?`,
        [clampLimit(args.limit, 20, 100)]
      );
      return { count: rows.length, items: rows };
    },
  },
  {
    name: "hr_announcement_create",
    title: "Publish Internal Announcement",
    description: "ثبت اطلاعیه داخلی جدید و اطلاع‌رسانی خودکار به کاربران از طریق بله/پیامک.",
    scope: "hr:write",
    inputSchema: {
      type: "object",
      required: ["title", "content"],
      properties: {
        title: { type: "string" },
        content: { type: "string" },
        category: { type: "string" },
        isUrgent: { type: "boolean" },
      },
    },
    execute: async (args, auth) => {
      const db = getPool();
      const table = await resolveActualTableName(db, "anouncement");
      const cols = await getTableColumns(table);
      const allowed = Array.from(cols).filter((c) => c !== "id");
      const { row } = await insertRow(
        table,
        allowed,
        {
          title: String(args.title),
          content: String(args.content),
          category: String(args.category || "عمومی"),
          isUrgent: args.isUrgent ? 1 : 0,
          author: auth.fullName,
          createdBy: auth.username,
        },
        getSessionActor(auth)
      );
      void dispatchSystemEvent("announcement_created", {
        title: String(args.title),
        details: String(args.content).slice(0, 400),
        actorName: auth.fullName,
        actorUsername: auth.username,
      }).catch(() => {});
      return { success: true, announcement: row };
    },
  },

  // ---- Messaging (Bale & SMS) ----
  {
    name: "messaging_send_bale",
    title: "Send Bale Safir Message",
    description: "ارسال پیام متنی از طریق سرویس سفیر بله به شماره موبایل معتبر ایران.",
    scope: "messaging:send",
    inputSchema: {
      type: "object",
      required: ["phone", "text"],
      properties: {
        phone: { type: "string" },
        text: { type: "string" },
        recipientName: { type: "string" },
      },
    },
    execute: async (args, auth) => {
      const db = getPool();
      const cfg = await loadMessagingConfig(db, resolveActualTableName);
      const res = await sendViaBaleSafir(cfg, {
        phone: String(args.phone),
        text: String(args.text),
      });
      await recordDeliveryLog(db, {
        channel: "BALE",
        kind: "SINGLE",
        recipientName: args.recipientName ? String(args.recipientName) : null,
        recipientPhone: res.phoneNormalized || String(args.phone),
        messagePreview: String(args.text).slice(0, 500),
        botId: cfg.safirBotId,
        providerMessageId: res.messageId || null,
        status: res.ok ? "SENT" : "FAILED",
        errorMessage: res.error || null,
        sentBy: auth.username,
        sentByName: auth.fullName,
      });
      return res;
    },
  },
  {
    name: "messaging_send_sms",
    title: "Send SMS Message",
    description: "ارسال پیامک از طریق پنل پیامکی تنظیم‌شده (مانند ملی‌پیامک).",
    scope: "messaging:send",
    inputSchema: {
      type: "object",
      required: ["phone", "message"],
      properties: {
        phone: { type: "string" },
        message: { type: "string" },
        recipientName: { type: "string" },
      },
    },
    execute: async (args, auth) => {
      const db = getPool();
      const cfg = await loadMessagingConfig(db, resolveActualTableName);
      const res = await sendViaSmsPanel(cfg, {
        phone: String(args.phone),
        message: String(args.message),
      });
      await recordDeliveryLog(db, {
        channel: "SMS",
        kind: "SINGLE",
        recipientName: args.recipientName ? String(args.recipientName) : null,
        recipientPhone: res.phoneNormalized || String(args.phone),
        messagePreview: String(args.message).slice(0, 500),
        providerMessageId: res.messageId || null,
        status: res.ok ? "SENT" : "FAILED",
        errorMessage: res.error || null,
        sentBy: auth.username,
        sentByName: auth.fullName,
      });
      return res;
    },
  },
  {
    name: "messaging_send_price_list",
    title: "Send Personalized Price List",
    description: "ارسال لیست قیمت روز خودروها به کاربران انتخاب‌شده از طریق بله/پیامک.",
    scope: "messaging:send",
    inputSchema: {
      type: "object",
      required: ["usernames"],
      properties: {
        usernames: { type: "array", items: { type: "string" }, minItems: 1 },
        channels: { type: "string", enum: ["bale", "sms", "both"], default: "bale" },
        customNote: { type: "string" },
      },
    },
    execute: async (args, auth) => {
      const db = getPool();
      const cfg = await loadMessagingConfig(db, resolveActualTableName);
      const usernames = Array.isArray(args.usernames)
        ? args.usernames.map((u: any) => String(u || "").trim()).filter(Boolean).slice(0, 50)
        : [];
      if (!usernames.length) throw new Error("حداقل یک نام کاربری الزامی است.");
      const channels: NotificationChannelMode =
        args.channels === "sms" || args.channels === "both" ? args.channels : "bale";
      const listBody = await buildPriceListDigest(db, resolveActualTableName);
      const usersTable = await resolveActualTableName(db, "users_auth");
      const placeholders = usernames.map(() => "?").join(", ");
      const [users] = await db.execute<RowDataPacket[]>(
        `SELECT username, full_name, mobile FROM \`${usersTable}\` WHERE username IN (${placeholders})`,
        usernames
      );
      let sent = 0;
      let failed = 0;
      for (const u of users) {
        const phone = normalizeLocalPhone(u.mobile);
        if (!phone) continue;
        const text = `${String(u.full_name || u.username)} گرامی، لیست قیمت خودروها:${args.customNote ? `\n${String(args.customNote)}` : ""}\n\n${listBody}`;
        if (channels === "bale" || channels === "both") {
          const r = await sendViaBaleSafir(cfg, { phone, text });
          if (r.ok) sent++;
          else failed++;
        }
        if (channels === "sms" || channels === "both") {
          const r = await sendViaSmsPanel(cfg, { phone, message: text });
          if (r.ok) sent++;
          else failed++;
        }
      }
      void auth;
      return { success: true, matchedUsers: users.length, sent, failed };
    },
  },
  {
    name: "messaging_send_inventory_list",
    title: "Send Inventory List Digest",
    description: "ارسال لیست موجودی و بخشنامه‌های فروش به کاربران انتخاب‌شده.",
    scope: "messaging:send",
    inputSchema: {
      type: "object",
      required: ["usernames"],
      properties: {
        usernames: { type: "array", items: { type: "string" }, minItems: 1 },
        channels: { type: "string", enum: ["bale", "sms", "both"], default: "bale" },
        customNote: { type: "string" },
      },
    },
    execute: async (args) => {
      const db = getPool();
      const cfg = await loadMessagingConfig(db, resolveActualTableName);
      const usernames = Array.isArray(args.usernames)
        ? args.usernames.map((u: any) => String(u || "").trim()).filter(Boolean).slice(0, 50)
        : [];
      if (!usernames.length) throw new Error("حداقل یک نام کاربری الزامی است.");
      const channels: NotificationChannelMode =
        args.channels === "sms" || args.channels === "both" ? args.channels : "bale";
      const listBody = await buildInventoryListDigest(db, resolveActualTableName);
      const usersTable = await resolveActualTableName(db, "users_auth");
      const placeholders = usernames.map(() => "?").join(", ");
      const [users] = await db.execute<RowDataPacket[]>(
        `SELECT username, full_name, mobile FROM \`${usersTable}\` WHERE username IN (${placeholders})`,
        usernames
      );
      let sent = 0;
      let failed = 0;
      for (const u of users) {
        const phone = normalizeLocalPhone(u.mobile);
        if (!phone) continue;
        const text = `${String(u.full_name || u.username)} گرامی، لیست موجودی و بخشنامه فروش:${args.customNote ? `\n${String(args.customNote)}` : ""}\n\n${listBody}`;
        if (channels === "bale" || channels === "both") {
          const r = await sendViaBaleSafir(cfg, { phone, text });
          if (r.ok) sent++;
          else failed++;
        }
        if (channels === "sms" || channels === "both") {
          const r = await sendViaSmsPanel(cfg, { phone, message: text });
          if (r.ok) sent++;
          else failed++;
        }
      }
      return { success: true, matchedUsers: users.length, sent, failed };
    },
  },
  {
    name: "messaging_process_call_event",
    title: "Process Telephony Call Notification",
    description: "ارزیابی یک تماس پاسخ‌داده‌شده یا بی‌پاسخ برای ارسال خودکار نظرسنجی یا عذرخواهی (با جلوگیری از ارسال تکراری).",
    scope: "messaging:send",
    inputSchema: {
      type: "object",
      required: ["phone"],
      properties: {
        id: { type: "string" },
        phone: { type: "string" },
        direction: { type: "string" },
        callDuration: { type: "number" },
        status: { type: "string" },
      },
    },
    execute: async (args) => {
      return processCallLogNotification({
        id: args.id ?? null,
        phone: String(args.phone),
        direction: args.direction ? String(args.direction) : "inbound",
        callDuration: Number(args.callDuration || 0),
        status: args.status ? String(args.status) : null,
      });
    },
  },

  // ---- Analytics ----
  {
    name: "analytics_overview",
    title: "AutoLead Analytics Overview",
    description: "دریافت خلاصه آماری کل سیستم (تعداد موجودی، مشتریان CRM، سفارشات، تحویل‌ها و تماس‌ها).",
    scope: "analytics:read",
    inputSchema: { type: "object", properties: {} },
    execute: async () => {
      const db = getPool();
      const countOf = async (name: string): Promise<number> => {
        try {
          const t = await resolveActualTableName(db, name);
          const [r] = await db.query<RowDataPacket[]>(`SELECT COUNT(*) AS cnt FROM \`${t}\``);
          return Number(r[0]?.cnt || 0);
        } catch {
          return 0;
        }
      };
      const [inventory, leads, orders, deliveries, calls, announcements] = await Promise.all([
        countOf("conditions"),
        countOf("contacts"),
        countOf("CarOrders"),
        countOf("ZeroCarDelivery"),
        countOf("crm_call_logs"),
        countOf("anouncement"),
      ]);
      return {
        inventoryCount: inventory,
        crmLeadsCount: leads,
        carOrdersCount: orders,
        deliveriesCount: deliveries,
        callLogsCount: calls,
        announcementsCount: announcements,
        timestamp: new Date().toISOString(),
      };
    },
  },
  {
    name: "analytics_calls_summary",
    title: "VoIP Calls Summary",
    description: "خلاصه تعداد تماس‌های کل، پاسخ‌داده‌شده و بی‌پاسخ.",
    scope: "analytics:read",
    inputSchema: { type: "object", properties: {} },
    execute: async () => {
      const db = getPool();
      const table = await resolveActualTableName(db, "crm_call_logs");
      const [rows] = await db.query<RowDataPacket[]>(
        `SELECT COUNT(*) AS total,
                SUM(CASE WHEN COALESCE(callDuration, 0) > 0 THEN 1 ELSE 0 END) AS answered,
                SUM(CASE WHEN COALESCE(callDuration, 0) <= 0 THEN 1 ELSE 0 END) AS unanswered
         FROM \`${table}\``
      );
      return rows[0] || { total: 0, answered: 0, unanswered: 0 };
    },
  },

  // ---- Divar Market ----
  {
    name: "market_divar_cities",
    title: "Search Divar Cities",
    description: "جستجوی شهرهای دیوار برای استعلام قیمت بازار.",
    scope: "market:read",
    inputSchema: {
      type: "object",
      properties: { query: { type: "string" } },
    },
    execute: async (args) => {
      const res = await getDivarCities(String(args.query || ""));
      return res.body;
    },
  },
  {
    name: "market_divar_search",
    title: "Search Divar Car Listings",
    description: "جستجوی آگهی‌های خودرو در دیوار برای مقایسه قیمت بازار.",
    scope: "market:read",
    inputSchema: {
      type: "object",
      properties: {
        q: { type: "string", description: "نام خودرو یا عبارت جستجو" },
        city: { type: "string", description: "کد یا نام شهر (پیش‌فرض: tehran)" },
      },
    },
    execute: async (args) => {
      const params = new URLSearchParams();
      if (args.q) params.set("q", String(args.q));
      if (args.city) params.set("city", String(args.city));
      const res = await searchDivarListings(params);
      return res.body;
    },
  },

  // ---- Admin Tools ----
  {
    name: "admin_users_list",
    title: "List System Users",
    description: "دریافت لیست کاربران سامانه (هرگز رمز عبور یا هش رمز را برنمی‌گرداند).",
    scope: "admin:read",
    inputSchema: { type: "object", properties: {} },
    execute: async () => {
      const db = getPool();
      const table = await resolveActualTableName(db, "users_auth");
      const [rows] = await db.query<RowDataPacket[]>(
        `SELECT id, username, full_name, permission_level, isAdmin, mobile, email, last_login, register_time FROM \`${table}\` ORDER BY id ASC LIMIT 500`
      );
      return { count: rows.length, users: rows };
    },
  },
  {
    name: "admin_password_reset_requests",
    title: "List Pending Password Reset Requests",
    description: "لیست درخواست‌های بازنشانی رمز عبور ارجاع‌شده به مدیر.",
    scope: "admin:read",
    inputSchema: { type: "object", properties: {} },
    execute: async () => {
      await ensureSystemNotificationTables(getPool);
      const db = getPool();
      const [rows] = await db.query<RowDataPacket[]>(
        "SELECT id, tracking_code AS trackingCode, username, full_name AS fullName, contact_info AS contactInfo, reason, status, has_registered_phone AS hasRegisteredPhone, admin_notified_bale AS adminNotifiedBale, requested_at AS requestedAt FROM `password_reset_requests` ORDER BY requested_at DESC LIMIT 100"
      );
      return { count: rows.length, requests: rows };
    },
  },
  {
    name: "admin_notification_rules_list",
    title: "List System Notification Rules",
    description: "دریافت قوانین اطلاع‌رسانی خودکار سیستم (بله/پیامک/زمان‌بند/نظرسنجی).",
    scope: "admin:read",
    inputSchema: { type: "object", properties: {} },
    execute: async () => {
      await ensureSystemNotificationTables(getPool);
      const db = getPool();
      const [rows] = await db.query<RowDataPacket[]>(
        "SELECT * FROM `system_notification_rules` ORDER BY category ASC, event_key ASC"
      );
      return { count: rows.length, rules: rows };
    },
  },
  {
    name: "admin_notification_logs_list",
    title: "List System Notification Logs",
    description: "دریافت لاگ ارسال‌های اطلاع‌رسانی خودکار سیستم.",
    scope: "admin:read",
    inputSchema: {
      type: "object",
      properties: { limit: { type: "integer", minimum: 1, maximum: 100, default: 30 } },
    },
    execute: async (args) => {
      await ensureSystemNotificationTables(getPool);
      const db = getPool();
      const [rows] = await db.execute<RowDataPacket[]>(
        "SELECT id, event_key, channel, recipient_name, recipient_phone, status, error_message, created_at FROM `system_notification_log` ORDER BY created_at DESC LIMIT ?",
        [clampLimit(args.limit, 30, 100)]
      );
      return { count: rows.length, logs: rows };
    },
  },
  {
    name: "admin_password_reset_resolve",
    title: "Resolve Password Reset Request",
    description: "بستن و تایید رسیدگی به یک درخواست بازنشانی رمز عبور.",
    scope: "admin:write",
    inputSchema: {
      type: "object",
      required: ["id"],
      properties: {
        id: { type: "string" },
        note: { type: "string" },
      },
    },
    execute: async (args, auth) => {
      await ensureSystemNotificationTables(getPool);
      const db = getPool();
      await db.execute(
        "UPDATE `password_reset_requests` SET status = 'RESOLVED', resolved_at = NOW(), resolved_by = ?, admin_note = ? WHERE id = ?",
        [auth.fullName, String(args.note || "رسیدگی شد").slice(0, 500), String(args.id)]
      );
      return { success: true, id: args.id };
    },
  },

  // ---- Commission (GM-Only Strict RBAC) ----
  {
    name: "commission_deals_list",
    title: "List Commission Deals (GM Only)",
    description: "لیست معاملات کمیسیون و پاداش (فقط برای مدیر کل مجاز است).",
    scope: "commission:read",
    inputSchema: {
      type: "object",
      properties: { limit: { type: "integer", minimum: 1, maximum: 100, default: 25 } },
    },
    execute: async (args, auth) => {
      if (!auth.isAdmin) throw new Error("فقط مدیر کل مجاز به مشاهده اطلاعات کمیسیون است.");
      await ensureAppTables(getPool);
      const db = getPool();
      const [rows] = await db.execute<RowDataPacket[]>(
        "SELECT payload_json FROM `commission_deals` ORDER BY updated_at DESC LIMIT ?",
        [clampLimit(args.limit, 25, 100)]
      );
      const items = rows.map((r) => {
        try {
          return redactDealForAccess(JSON.parse(String(r.payload_json || "{}")), {
            tier: "GENERAL_MANAGER",
            roleId: "management",
            roleTitle: "مدیر کل",
            canViewAmounts: true,
            canEditFormulas: true,
            canViewAllDeals: true,
            canManageLinks: true,
            canSyncOrders: true,
            linkedNames: [],
            username: auth.username,
            fullName: auth.fullName,
          });
        } catch {
          return {};
        }
      });
      return { count: items.length, deals: items };
    },
  },
  {
    name: "commission_periods_list",
    title: "List Commission Periods (GM Only)",
    description: "لیست دوره‌های کمیسیون و پاداش (فقط برای مدیر کل مجاز است).",
    scope: "commission:read",
    inputSchema: {
      type: "object",
      properties: { limit: { type: "integer", minimum: 1, maximum: 50, default: 12 } },
    },
    execute: async (args, auth) => {
      if (!auth.isAdmin) throw new Error("فقط مدیر کل مجاز به مشاهده دوره‌های کمیسیون است.");
      await ensureAppTables(getPool);
      const db = getPool();
      const [rows] = await db.execute<RowDataPacket[]>(
        "SELECT payload_json FROM `commission_periods` ORDER BY updated_at DESC LIMIT ?",
        [clampLimit(args.limit, 12, 50)]
      );
      const items = rows.map((r) => {
        try {
          return JSON.parse(String(r.payload_json || "{}"));
        } catch {
          return {};
        }
      });
      return { count: items.length, periods: items };
    },
  },
];

const MCP_TOOLS: McpToolDef[] = [
  ...buildTools(),
  ...(buildExtendedMcpTools() as McpToolDef[]),
];
const MCP_TOOL_MAP = new Map<string, McpToolDef>(MCP_TOOLS.map((t) => [t.name, t]));

// =====================================================================
// MCP Resources & Prompts
// =====================================================================

const MCP_RESOURCES = [
  {
    uri: "autolead://inventory/latest",
    name: "Latest Inventory Digest",
    description: "خلاصه متنی آخرین موجودی و بخشنامه‌های فروش فعال",
    mimeType: "text/plain",
    scope: "inventory:read" as McpScope,
  },
  {
    uri: "autolead://prices/latest",
    name: "Latest Car Prices Digest",
    description: "خلاصه متنی آخرین قیمت روز خودروها",
    mimeType: "text/plain",
    scope: "prices:read" as McpScope,
  },
  {
    uri: "autolead://counter/today",
    name: "Today's Counter Rotation",
    description: "جایگاه و افراد حاضر در کانتر حضوری امروز",
    mimeType: "application/json",
    scope: "counter:read" as McpScope,
  },
  {
    uri: "autolead://blog/latest",
    name: "Latest Published Blog Posts",
    description: "آخرین مقالات منتشرشده وبلاگ وردپرس",
    mimeType: "application/json",
    scope: "wordpress:read" as McpScope,
  },
  {
    uri: "autolead://system/capabilities",
    name: "AutoLead MCP Capabilities",
    description: "فهرست ابزارها و دسترسی‌های فعال این کلید یا نشست",
    mimeType: "application/json",
    scope: null,
  },
];

const MCP_PROMPTS = [
  {
    name: "daily_sales_briefing",
    description: "گزارش خلاصه روزانه موجودی، قیمت‌ها، سفارشات و تماس‌های بی‌پاسخ",
    arguments: [],
  },
  {
    name: "lead_followup_plan",
    description: "پیشنهاد برنامه پیگیری برای یک مشتری بر اساس شماره یا نام",
    arguments: [{ name: "customer", description: "نام یا شماره مشتری", required: true }],
  },
  {
    name: "staff_performance_review",
    description: "تحلیل عملکرد ۳۶۰ درجه پرسنل شامل تماس‌ها، ملاقات‌ها، گزارش‌های CRM، فروش و سودآوری",
    arguments: [
      { name: "startDate", description: "تاریخ شروع YYYY-MM-DD", required: false },
      { name: "endDate", description: "تاریخ پایان YYYY-MM-DD", required: false },
    ],
  },
  {
    name: "counter_schedule_today",
    description: "نمایش برنامه نوبت‌دهی و عدالت چرخش کانتر حضوری برای امروز",
    arguments: [],
  },
];

// =====================================================================
// JSON-RPC 2.0 MCP Handler
// =====================================================================

const jsonRpcOk = (id: any, result: any) => ({ jsonrpc: "2.0", id: id ?? null, result });
const jsonRpcErr = (id: any, code: number, message: string, data?: any) => ({
  jsonrpc: "2.0",
  id: id ?? null,
  error: { code, message, ...(data !== undefined ? { data } : {}) },
});

const handleSingleRpc = async (
  msg: any,
  auth: McpAuthContext,
  ip: string
): Promise<Record<string, any> | null> => {
  if (!msg || typeof msg !== "object" || msg.jsonrpc !== "2.0" || typeof msg.method !== "string") {
    return jsonRpcErr(msg?.id ?? null, -32600, "Invalid JSON-RPC 2.0 Request");
  }

  const method = msg.method;
  const id = msg.id;
  const params = msg.params && typeof msg.params === "object" ? msg.params : {};
  const isNotification = id === undefined;

  if (method === "notifications/initialized" || method === "notifications/cancelled") {
    return null;
  }

  if (method === "initialize") {
    return jsonRpcOk(id, {
      protocolVersion: MCP_PROTOCOL_VERSION,
      capabilities: {
        tools: { listChanged: false },
        resources: { listChanged: false },
        prompts: { listChanged: false },
      },
      serverInfo: {
        name: MCP_SERVER_NAME,
        version: MCP_SERVER_VERSION,
      },
      instructions:
        "AutoLead MCP server exposing ALL AutoLead capabilities: inventory, prices, catalog, CRM (leads/meetings/journals/calls/tickets/surveys), orders, deliveries, contracts & leasing, HR (leave/overtime/advances/timesheets/minutes/corrective/activities/org chart), counter rotation & fair lottery, staff 360° analytics, WordPress/WooCommerce/blog, omnichannel smart messenger (Telegram/Bale/WhatsApp/chatbox), warehouse & partner showrooms, marketing/SMS/SEO, Divar market, admin, and GM-only commission.",
    });
  }

  if (method === "ping") {
    return jsonRpcOk(id, {});
  }

  if (method === "tools/list") {
    const allowedTools = MCP_TOOLS.filter((t) => hasScope(auth, t.scope)).map((t) => ({
      name: t.name,
      description: `${t.description} [scope: ${t.scope}]`,
      inputSchema: t.inputSchema,
    }));
    return jsonRpcOk(id, { tools: allowedTools });
  }

  if (method === "tools/call") {
    const start = Date.now();
    const toolName = String(params.name || "").trim();
    const args = params.arguments && typeof params.arguments === "object" ? params.arguments : {};
    const argsSummary = sanitizeArgsSummary(args);
    const tool = MCP_TOOL_MAP.get(toolName);
    if (!tool) {
      await recordMcpAudit({
        keyId: auth.keyId,
        actorName: auth.fullName,
        authType: auth.authType,
        method,
        toolName,
        argsSummary,
        status: "ERROR",
        errorMessage: "Tool not found",
        durationMs: Date.now() - start,
        ip,
      });
      return jsonRpcErr(id, -32601, `Unknown tool: ${toolName}`);
    }

    if (!hasScope(auth, tool.scope)) {
      await recordMcpAudit({
        keyId: auth.keyId,
        actorName: auth.fullName,
        authType: auth.authType,
        method,
        toolName,
        argsSummary,
        status: "DENIED",
        errorMessage: `Missing scope ${tool.scope}`,
        durationMs: Date.now() - start,
        ip,
      });
      return jsonRpcErr(id, -32003, `Forbidden: missing required scope '${tool.scope}'`);
    }

    try {
      const result = await tool.execute(args, auth);
      await recordMcpAudit({
        keyId: auth.keyId,
        actorName: auth.fullName,
        authType: auth.authType,
        method,
        toolName,
        argsSummary,
        status: "OK",
        durationMs: Date.now() - start,
        ip,
      });
      return jsonRpcOk(id, {
        content: [
          {
            type: "text",
            text: JSON.stringify(result, null, 2),
          },
        ],
        isError: false,
      });
    } catch (err: any) {
      const errMsg = String(err?.message || "Tool execution failed").slice(0, 400);
      await recordMcpAudit({
        keyId: auth.keyId,
        actorName: auth.fullName,
        authType: auth.authType,
        method,
        toolName,
        argsSummary,
        status: "ERROR",
        errorMessage: errMsg,
        durationMs: Date.now() - start,
        ip,
      });
      return jsonRpcOk(id, {
        content: [{ type: "text", text: JSON.stringify({ error: errMsg }) }],
        isError: true,
      });
    }
  }

  if (method === "resources/list") {
    const allowed = MCP_RESOURCES.filter((r) => !r.scope || hasScope(auth, r.scope)).map(
      ({ scope: _s, ...rest }) => rest
    );
    return jsonRpcOk(id, { resources: allowed });
  }

  if (method === "resources/read") {
    const uri = String(params.uri || "").trim();
    const resDef = MCP_RESOURCES.find((r) => r.uri === uri);
    if (!resDef) return jsonRpcErr(id, -32002, `Resource not found: ${uri}`);
    if (resDef.scope && !hasScope(auth, resDef.scope)) {
      return jsonRpcErr(id, -32003, `Forbidden: missing scope '${resDef.scope}'`);
    }
    const db = getPool();
    let text = "";
    if (uri === "autolead://inventory/latest") {
      text = await buildInventoryListDigest(db, resolveActualTableName);
    } else if (uri === "autolead://prices/latest") {
      text = await buildPriceListDigest(db, resolveActualTableName);
    } else if (uri === "autolead://counter/today") {
      await ensureCounterTables(getPool);
      const todayIso = formatTehranDateIso(new Date());
      const [[stRows], [drawRows]] = await Promise.all([
        db.query<RowDataPacket[]>("SELECT * FROM `counter_stations` ORDER BY sort_order ASC"),
        db.query<RowDataPacket[]>("SELECT * FROM `counter_draws` ORDER BY start_date DESC, created_at DESC LIMIT 10"),
      ]);
      const draws = drawRows.map(mapDrawRow);
      const activeDraw = draws.find((d) => d.startDate <= todayIso && d.endDate >= todayIso) || draws[0] || null;
      text = JSON.stringify(
        {
          todayIso,
          stations: stRows.map(mapStationRow),
          todayAssignment: activeDraw?.assignments.find((a) => a.date === todayIso) || null,
          fairnessScore: activeDraw?.fairnessScore ?? null,
        },
        null,
        2
      );
    } else if (uri === "autolead://blog/latest") {
      await ensureWordpressTables();
      const [rows] = await db.query<RowDataPacket[]>(
        "SELECT wp_id, title, slug, post_date, link, excerpt_html FROM `wp_posts_cache` WHERE status = 'publish' ORDER BY post_date DESC LIMIT 20"
      );
      text = JSON.stringify(rows, null, 2);
    } else {
      text = JSON.stringify(
        {
          server: MCP_SERVER_NAME,
          version: MCP_SERVER_VERSION,
          actor: auth.fullName,
          scopes: Array.from(auth.scopes),
          toolsCount: MCP_TOOLS.filter((t) => hasScope(auth, t.scope)).length,
        },
        null,
        2
      );
    }
    return jsonRpcOk(id, {
      contents: [{ uri, mimeType: resDef.mimeType, text }],
    });
  }

  if (method === "prompts/list") {
    return jsonRpcOk(id, { prompts: MCP_PROMPTS });
  }

  if (method === "prompts/get") {
    const name = String(params.name || "").trim();
    if (name === "daily_sales_briefing") {
      return jsonRpcOk(id, {
        description: "گزارش خلاصه روزانه فروش AutoLead",
        messages: [
          {
            role: "user",
            content: {
              type: "text",
              text: "با استفاده از ابزارهای analytics_overview، inventory_list، prices_list، orders_list و analytics_calls_summary یک گزارش خلاصه مدیریتی فارسی برای امروز تهیه کن.",
            },
          },
        ],
      });
    }
    if (name === "lead_followup_plan") {
      const customer = String(params.arguments?.customer || "").trim();
      return jsonRpcOk(id, {
        description: "برنامه پیگیری مشتری",
        messages: [
          {
            role: "user",
            content: {
              type: "text",
              text: `اطلاعات مشتری «${customer}» را با ابزار crm_leads_list پیدا کن، موجودی و قیمت مناسب را با inventory_list و prices_list بررسی کن و یک پیام پیگیری حرفه‌ای فارسی آماده کن.`,
            },
          },
        ],
      });
    }
    if (name === "staff_performance_review") {
      const s = String(params.arguments?.startDate || "").trim();
      const e = String(params.arguments?.endDate || "").trim();
      return jsonRpcOk(id, {
        description: "تحلیل عملکرد ۳۶۰ درجه پرسنل",
        messages: [
          {
            role: "user",
            content: {
              type: "text",
              text: `با ابزار staff_analytics_overview عملکرد پرسنل${s || e ? ` در بازه ${s || "..."} تا ${e || "..."}` : ""} را بررسی کن و گزارش فارسی شامل تماس‌ها، ملاقات‌ها، گزارش‌های CRM، مرخصی، فروش و بهترین/ضعیف‌ترین عملکردها ارائه بده.`,
            },
          },
        ],
      });
    }
    if (name === "counter_schedule_today") {
      return jsonRpcOk(id, {
        description: "برنامه امروز نوبت‌دهی کانتر حضوری",
        messages: [
          {
            role: "user",
            content: {
              type: "text",
              text: "با ابزار counter_overview جایگاه امروز هر یک از پرسنل در محل‌های ورودی، برند وال، اتاق مدیر فروش و بالا را همراه با شاخص عدالت چرخش نمایش بده.",
            },
          },
        ],
      });
    }
    return jsonRpcErr(id, -32601, `Unknown prompt: ${name}`);
  }

  if (isNotification) return null;
  return jsonRpcErr(id, -32601, `Method not found: ${method}`);
};

// =====================================================================
// Admin Express Middleware & Mount
// =====================================================================

const requireAdminSession: express.RequestHandler = (req, res, next) => {
  const session = extractSession(req);
  if (!session) {
    return res.status(401).json({ message: "لطفاً ابتدا وارد حساب کاربری خود شوید." });
  }
  const isFull = session.isAdmin || session.permissionLevel === 0 || session.permissionLevel >= 10;
  if (!isFull) {
    return res.status(403).json({ message: "دسترسی مدیر کل برای مدیریت سرور MCP الزامی است." });
  }
  (req as any).session = session;
  next();
};

export const mountMcpServerRoutes = (app: express.Express): void => {
  // Streamable HTTP MCP Endpoint (POST /api/mcp)
  app.post("/api/mcp", async (req, res) => {
    const ip = getRequestIp(req);
    res.setHeader("Cache-Control", "no-store");

    try {
      const auth = await authenticateMcpRequest(req);
      if (!auth) {
        await recordMcpAudit({
          keyId: null,
          actorName: "anonymous",
          authType: "none",
          method: "http/post",
          status: "DENIED",
          errorMessage: "Missing or invalid MCP credentials",
          durationMs: 0,
          ip,
        });
        return res.status(401).json({
          jsonrpc: "2.0",
          id: null,
          error: {
            code: -32001,
            message: "Unauthorized: provide a valid Bearer token or X-MCP-API-Key header.",
          },
        });
      }

      const rateKey = auth.keyId ? `key:${auth.keyId}` : `user:${auth.username}:${ip}`;
      if (!checkRateLimit(rateKey, auth.rateLimitPerMin)) {
        await recordMcpAudit({
          keyId: auth.keyId,
          actorName: auth.fullName,
          authType: auth.authType,
          method: "http/post",
          status: "RATE_LIMITED",
          errorMessage: "Rate limit exceeded",
          durationMs: 0,
          ip,
        });
        return res.status(429).json({
          jsonrpc: "2.0",
          id: null,
          error: { code: -32029, message: "Rate limit exceeded. Try again shortly." },
        });
      }

      const body = req.body;
      if (Array.isArray(body)) {
        const responses = (
          await Promise.all(body.slice(0, 20).map((m) => handleSingleRpc(m, auth, ip)))
        ).filter(Boolean);
        if (responses.length === 0) return res.status(202).end();
        return res.json(responses);
      }

      const resp = await handleSingleRpc(body, auth, ip);
      if (resp === null) return res.status(202).end();
      return res.json(resp);
    } catch (err: any) {
      console.error("MCP request error:", err?.message || err);
      return res.status(500).json({
        jsonrpc: "2.0",
        id: null,
        error: { code: -32603, message: "Internal MCP server error." },
      });
    }
  });

  app.get("/api/mcp", (_req, res) => {
    res.status(405).json({
      error: "Use POST /api/mcp with JSON-RPC 2.0 and Authorization: Bearer <MCP_API_KEY>.",
    });
  });

  // Admin: Catalog of scopes & tools
  app.get("/api/mcp/tools", requireAdminSession, (_req, res) => {
    res.json({
      server: {
        name: MCP_SERVER_NAME,
        version: MCP_SERVER_VERSION,
        protocolVersion: MCP_PROTOCOL_VERSION,
        endpoint: "/api/mcp",
      },
      scopes: ALL_MCP_SCOPES,
      tools: MCP_TOOLS.map((t) => ({
        name: t.name,
        title: t.title,
        description: t.description,
        scope: t.scope,
      })),
    });
  });

  // Admin: List API Keys (never returns hashes or salts)
  app.get("/api/mcp/keys", requireAdminSession, async (_req, res) => {
    try {
      await ensureMcpTables();
      const db = getPool();
      const [rows] = await db.query<RowDataPacket[]>(
        "SELECT id, name, description, key_prefix, scopes_json, owner_username, owner_is_admin, enabled, rate_limit_per_min, expires_at, last_used_at, last_used_ip, total_calls, created_at FROM `mcp_api_keys` ORDER BY created_at DESC LIMIT 200"
      );
      res.json(
        rows.map((r) => ({
          id: String(r.id),
          name: String(r.name),
          description: r.description ? String(r.description) : "",
          keyPrefix: String(r.key_prefix),
          scopes: parseScopesArray(r.scopes_json),
          ownerUsername: String(r.owner_username),
          ownerIsAdmin: Boolean(r.owner_is_admin),
          enabled: Boolean(r.enabled),
          rateLimitPerMin: Number(r.rate_limit_per_min || 60),
          expiresAt: r.expires_at ? new Date(r.expires_at).toISOString() : null,
          lastUsedAt: r.last_used_at ? new Date(r.last_used_at).toISOString() : null,
          lastUsedIp: r.last_used_ip ? String(r.last_used_ip) : null,
          totalCalls: Number(r.total_calls || 0),
          createdAt: r.created_at ? new Date(r.created_at).toISOString() : null,
        }))
      );
    } catch (err: any) {
      res.status(500).json({ message: err?.message || "خطا در دریافت کلیدهای MCP." });
    }
  });

  // Admin: Create new scoped MCP API key (plain secret returned ONCE)
  app.post("/api/mcp/keys", requireAdminSession, async (req, res) => {
    try {
      await ensureMcpTables();
      const session: SessionPayload = (req as any).session;
      const name = String(req.body?.name || "").trim().slice(0, 140);
      if (!name) return res.status(400).json({ message: "نام کلید / ایجنت الزامی است." });
      const description = String(req.body?.description || "").trim().slice(0, 500) || null;
      const scopes = parseScopesArray(req.body?.scopes);
      if (scopes.length === 0) {
        return res.status(400).json({ message: "لطفاً حداقل یک سطح دسترسی (scope) انتخاب کنید." });
      }
      const ownerIsAdmin = req.body?.ownerIsAdmin ? 1 : 0;
      const rateLimitPerMin = Math.max(5, Math.min(600, Math.floor(Number(req.body?.rateLimitPerMin || 60))));
      const expiresInDays = Number(req.body?.expiresInDays || 0);
      const expiresAt =
        expiresInDays > 0 && expiresInDays <= 3650
          ? new Date(Date.now() + expiresInDays * 86_400_000)
          : null;

      const id = `mk-${Date.now()}-${crypto.randomBytes(4).toString("hex")}`;
      const prefix = crypto.randomBytes(6).toString("hex");
      const secret = crypto.randomBytes(24).toString("base64url");
      const salt = crypto.randomBytes(16).toString("hex");
      const hash = hashApiKey(secret, salt);
      const fullKey = `al_mcp_${prefix}_${secret}`;

      const db = getPool();
      await db.execute(
        `INSERT INTO \`mcp_api_keys\`
          (id, name, description, key_prefix, key_hash, key_salt, scopes_json, owner_username, owner_is_admin, enabled, rate_limit_per_min, expires_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)`,
        [
          id,
          name,
          description,
          prefix,
          hash,
          salt,
          JSON.stringify(scopes),
          session.username,
          ownerIsAdmin,
          rateLimitPerMin,
          expiresAt,
        ]
      );

      res.status(201).json({
        id,
        name,
        keyPrefix: prefix,
        apiKey: fullKey, // shown ONLY once
        scopes,
        ownerIsAdmin: Boolean(ownerIsAdmin),
        rateLimitPerMin,
        expiresAt: expiresAt ? expiresAt.toISOString() : null,
      });
    } catch (err: any) {
      res.status(500).json({ message: err?.message || "خطا در ایجاد کلید MCP." });
    }
  });

  // Admin: Enable/Disable or update key metadata/scopes
  app.patch("/api/mcp/keys/:id", requireAdminSession, async (req, res) => {
    try {
      await ensureMcpTables();
      const id = String(req.params.id || "").trim();
      const db = getPool();
      const updates: string[] = [];
      const params: any[] = [];
      if (typeof req.body?.enabled === "boolean") {
        updates.push("enabled = ?");
        params.push(req.body.enabled ? 1 : 0);
      }
      if (Array.isArray(req.body?.scopes)) {
        const scopes = parseScopesArray(req.body.scopes);
        if (scopes.length === 0) return res.status(400).json({ message: "حداقل یک دسترسی الزامی است." });
        updates.push("scopes_json = ?");
        params.push(JSON.stringify(scopes));
      }
      if (req.body?.rateLimitPerMin !== undefined) {
        updates.push("rate_limit_per_min = ?");
        params.push(Math.max(5, Math.min(600, Math.floor(Number(req.body.rateLimitPerMin || 60)))));
      }
      if (updates.length === 0) return res.status(400).json({ message: "تغییری ارسال نشده است." });
      params.push(id);
      const [result] = await db.execute<any>(
        `UPDATE \`mcp_api_keys\` SET ${updates.join(", ")} WHERE id = ?`,
        params
      );
      if (!result?.affectedRows) {
        return res.status(404).json({ message: "کلید مورد نظر یافت نشد." });
      }
      res.json({ success: true, id });
    } catch (err: any) {
      res.status(500).json({ message: err?.message || "خطا در بروزرسانی کلید MCP." });
    }
  });

  // Admin: Revoke/Delete key
  app.delete("/api/mcp/keys/:id", requireAdminSession, async (req, res) => {
    try {
      await ensureMcpTables();
      const id = String(req.params.id || "").trim();
      const db = getPool();
      const [result] = await db.execute<any>("DELETE FROM `mcp_api_keys` WHERE id = ?", [id]);
      if (!result?.affectedRows) {
        return res.status(404).json({ message: "کلید مورد نظر یافت نشد." });
      }
      res.json({ success: true, id });
    } catch (err: any) {
      res.status(500).json({ message: err?.message || "خطا در حذف کلید MCP." });
    }
  });

  // Admin: Audit Logs
  app.get("/api/mcp/logs", requireAdminSession, async (_req, res) => {
    try {
      await ensureMcpTables();
      const db = getPool();
      const [rows] = await db.query<RowDataPacket[]>(
        "SELECT id, key_id, actor_name, auth_type, method, tool_name, args_summary, status, error_message, duration_ms, request_ip, created_at FROM `mcp_audit_logs` ORDER BY created_at DESC LIMIT 200"
      );
      res.json(rows);
    } catch (err: any) {
      res.status(500).json({ message: err?.message || "خطا در دریافت لاگ MCP." });
    }
  });
};

// =====================================================================
// Internal Bridge for GM-Only Executive AI Command Center
// Reuses all registered MCP tools + mcp_audit_logs with zero duplication.
// =====================================================================

const WRITE_NAME_REGEX =
  /(_create|_update|_delete|_remove|_approve|_reject|_draw|_swap|_send|_resolve|_reply|_toggle|_save|_set|_moderate|_adjust|_assign|_run|_execute|_publish|_sync)/i;

export const isWriteMcpTool = (tool: { name: string; scope: string }): boolean => {
  if (tool.scope.endsWith(":write") || tool.scope === "messaging:send") return true;
  if (WRITE_NAME_REGEX.test(tool.name)) return true;
  return false;
};

export interface ExecutiveMcpToolCatalogItem {
  name: string;
  title: string;
  description: string;
  scope: McpScope;
  inputSchema: Record<string, any>;
  isWrite: boolean;
}

export const getExecutiveMcpToolsCatalog = (options?: {
  readOnly?: boolean;
}): ExecutiveMcpToolCatalogItem[] => {
  const readOnly = Boolean(options?.readOnly);
  return MCP_TOOLS.filter((t) => !readOnly || !isWriteMcpTool(t)).map((t) => ({
    name: t.name,
    title: t.title,
    description: t.description,
    scope: t.scope,
    inputSchema: t.inputSchema,
    isWrite: isWriteMcpTool(t),
  }));
};

const truncateToolOutputForModel = (value: unknown, maxChars = 14000): unknown => {
  let raw = "";
  try {
    raw = JSON.stringify(value);
  } catch {
    return { result: String(value || "").slice(0, 2000) };
  }
  if (raw.length <= maxChars) return value;
  if (Array.isArray(value)) {
    return {
      truncated: true,
      originalCount: value.length,
      note: "داده طولانی بود و بخشی از آن برای سرعت پاسخ‌گویی خلاصه شد.",
      preview: raw.slice(0, maxChars - 400),
    };
  }
  return {
    truncated: true,
    originalLength: raw.length,
    note: "خروجی ابزار طولانی بود و بخشی از آن برای سرعت پاسخ‌گویی خلاصه شد.",
    preview: raw.slice(0, maxChars - 400),
  };
};

export const executeExecutiveMcpTool = async (
  toolName: string,
  args: Record<string, any>,
  actor: { username: string; fullName: string; ip: string; readOnly?: boolean }
): Promise<{
  ok: boolean;
  title: string;
  scope: string;
  isWrite: boolean;
  status: "OK" | "ERROR" | "DENIED";
  durationMs: number;
  summary: string;
  data?: unknown;
  error?: string;
}> => {
  const start = Date.now();
  const cleanName = String(toolName || "").trim();
  const tool = MCP_TOOL_MAP.get(cleanName);
  const argsSummary = sanitizeArgsSummary(args);

  if (!tool) {
    const durationMs = Date.now() - start;
    await recordMcpAudit({
      keyId: null,
      actorName: actor.fullName || actor.username,
      authType: "executive_ai",
      method: "executive_ai/chat",
      toolName: cleanName,
      argsSummary,
      status: "ERROR",
      errorMessage: "Tool not found",
      durationMs,
      ip: actor.ip,
    });
    return {
      ok: false,
      title: cleanName,
      scope: "unknown",
      isWrite: false,
      status: "ERROR",
      durationMs,
      summary: `ابزار «${cleanName}» یافت نشد.`,
      error: `Unknown tool: ${cleanName}`,
    };
  }

  const writeTool = isWriteMcpTool(tool);
  if (actor.readOnly && writeTool) {
    const durationMs = Date.now() - start;
    await recordMcpAudit({
      keyId: null,
      actorName: actor.fullName || actor.username,
      authType: "executive_ai",
      method: "executive_ai/chat",
      toolName: tool.name,
      argsSummary,
      status: "DENIED",
      errorMessage: "Blocked by read-only mode",
      durationMs,
      ip: actor.ip,
    });
    return {
      ok: false,
      title: tool.title,
      scope: tool.scope,
      isWrite: writeTool,
      status: "DENIED",
      durationMs,
      summary: "در حالت «فقط گزارش‌گیری» اجرای تغییرات مجاز نیست.",
      error: "حالت فقط گزارش‌گیری فعال است؛ برای اجرای این تغییر حالت «اجرای کامل دستورات» را فعال کنید.",
    };
  }

  const auth: McpAuthContext = {
    authType: "executive_ai",
    keyId: null,
    keyName: "Executive AI Command Center",
    username: actor.username,
    fullName: actor.fullName || actor.username,
    isAdmin: true,
    permissionLevel: 10,
    scopes: new Set<string>(ALL_MCP_SCOPES.map((s) => s.id)),
    rateLimitPerMin: 240,
  };

  try {
    const rawResult = await tool.execute(args && typeof args === "object" ? args : {}, auth);
    const durationMs = Date.now() - start;
    await recordMcpAudit({
      keyId: null,
      actorName: auth.fullName,
      authType: "executive_ai",
      method: "executive_ai/chat",
      toolName: tool.name,
      argsSummary,
      status: "OK",
      durationMs,
      ip: actor.ip,
    });
    let summary = "اجرا شد";
    if (rawResult && typeof rawResult === "object") {
      if (typeof (rawResult as any).count === "number") {
        summary = `${(rawResult as any).count} رکورد بازیابی شد`;
      } else if ((rawResult as any).success === true) {
        summary = "تغییر با موفقیت ثبت شد";
      } else if ((rawResult as any).message) {
        summary = String((rawResult as any).message).slice(0, 120);
      }
    }
    return {
      ok: true,
      title: tool.title,
      scope: tool.scope,
      isWrite: writeTool,
      status: "OK",
      durationMs,
      summary,
      data: truncateToolOutputForModel(rawResult),
    };
  } catch (err: any) {
    const durationMs = Date.now() - start;
    const errMsg = String(err?.message || "خطا در اجرای ابزار").slice(0, 400);
    await recordMcpAudit({
      keyId: null,
      actorName: auth.fullName,
      authType: "executive_ai",
      method: "executive_ai/chat",
      toolName: tool.name,
      argsSummary,
      status: "ERROR",
      errorMessage: errMsg,
      durationMs,
      ip: actor.ip,
    });
    return {
      ok: false,
      title: tool.title,
      scope: tool.scope,
      isWrite: writeTool,
      status: "ERROR",
      durationMs,
      summary: errMsg.slice(0, 120),
      error: errMsg,
    };
  }
};
