import crypto from "node:crypto";
import express from "express";
import type { Pool, RowDataPacket } from "mysql2/promise";

export interface CommissionActor {
  id: number;
  username: string;
  fullName: string;
  isAdmin: boolean;
  permissionLevel: number;
}

export type CommissionAccessTier = "GENERAL_MANAGER" | "SALES_MANAGER" | "ACCOUNTING" | "STAFF";

export interface CommissionAccessInfo {
  tier: CommissionAccessTier;
  roleId: string | null;
  roleTitle: string;
  canViewAmounts: boolean;
  canEditFormulas: boolean;
  canViewAllDeals: boolean;
  canManageLinks: boolean;
  canSyncOrders: boolean;
  linkedNames: string[];
  username: string;
  fullName: string;
}

export interface CommissionApiDeps {
  getPool: () => Pool;
  requireAuth: express.RequestHandler;
  asyncHandler: (
    fn: (req: express.Request, res: express.Response) => Promise<any>
  ) => express.RequestHandler;
  resolveActualTableName: (db: Pool, requested: string) => Promise<string>;
  getTableColumns: (table: string) => Promise<Set<string>>;
  findColumnCI: (cols: Set<string>, candidates: readonly string[]) => string | undefined;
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

// =====================================================================
// Text Normalization & Security Helpers
// =====================================================================

export const normalizeFaName = (raw?: string | null): string => {
  if (!raw) return "";
  return String(raw)
    .replace(/ي/g, "ی")
    .replace(/ك/g, "ک")
    .replace(/\u200c+/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();
};

const safeJsonParse = (raw: unknown, fallback: any = null): any => {
  if (raw === null || raw === undefined) return fallback;
  if (typeof raw === "object") return raw;
  try {
    return JSON.parse(String(raw));
  } catch {
    return fallback;
  }
};

const splitSalesPersons = (raw?: string | null): string[] => {
  if (!raw) return [];
  return String(raw)
    .split(/[/،+&,]|\s+و\s+/)
    .map((s) => normalizeFaName(s))
    .filter(Boolean);
};

// Sensitive commission/bonus fields that ONLY GENERAL_MANAGER may receive
export const SENSITIVE_DEAL_FIELDS = [
  "commissionAmount",
  "perPersonCommission",
  "tenPercentCommission",
  "oldCommissionAmount",
  "incentiveBonusAmount",
  "paidCommissionShare",
  "customPersonCommissions",
  "commissionRate",
  "manualCommissionReason",
  "isManualCommission",
  "grossProfit",
  "dailyProfitLoss",
] as const;

export const SENSITIVE_ORDER_FIELDS = [
  "netCommission",
  "commissionRatePercent",
  "totalCommissionBonus",
  "partnerCommissionShare",
  "net_commission",
  "commission_rate_percent",
  "total_commission_bonus",
  "partner_commission_share",
] as const;

export const redactDealForAccess = (deal: Record<string, any>, access: CommissionAccessInfo): Record<string, any> => {
  if (access.canViewAmounts) return deal;
  const copy: Record<string, any> = { ...deal };
  for (const field of SENSITIVE_DEAL_FIELDS) {
    delete copy[field];
  }
  copy._amountsHidden = true;
  return copy;
};

export const redactOrderForAccess = (order: Record<string, any>, canViewAmounts: boolean): Record<string, any> => {
  if (canViewAmounts) return order;
  const copy: Record<string, any> = { ...order };
  for (const field of SENSITIVE_ORDER_FIELDS) {
    delete copy[field];
  }
  return copy;
};

export const actorMatchesDeal = (
  deal: Record<string, any>,
  username: string,
  fullName: string,
  linkedNames: string[]
): boolean => {
  const candidates = new Set<string>();
  const normUser = normalizeFaName(username);
  const normFull = normalizeFaName(fullName);
  if (normUser) candidates.add(normUser);
  if (normFull) candidates.add(normFull);
  for (const ln of linkedNames) {
    const n = normalizeFaName(ln);
    if (n) candidates.add(n);
  }
  if (candidates.size === 0) return false;

  // Match creator / linked username fields directly
  if (normUser) {
    if (normalizeFaName(deal.created_by) === normUser) return true;
    if (normalizeFaName(deal.createdBy) === normUser) return true;
    if (normalizeFaName(deal.linkedUsername) === normUser) return true;
    if (Array.isArray(deal.linkedUsernames) && deal.linkedUsernames.some((u: any) => normalizeFaName(u) === normUser)) {
      return true;
    }
  }

  // Match sales personnel names (exact normalized token match or strong substring match >= 4 chars)
  const dealNames: string[] = [];
  dealNames.push(...splitSalesPersons(deal.salesPerson));
  dealNames.push(...splitSalesPersons(deal.secondSalesPerson));
  dealNames.push(...splitSalesPersons(deal.thirdSalesPerson));
  if (Array.isArray(deal.sharedPersons)) {
    for (const p of deal.sharedPersons) dealNames.push(...splitSalesPersons(String(p || "")));
  }
  if (Array.isArray(deal.participants)) {
    for (const p of deal.participants) dealNames.push(...splitSalesPersons(String(p || "")));
  }

  for (const dn of dealNames) {
    if (candidates.has(dn)) return true;
  }
  return false;
};

export const actorMatchesOrder = (
  order: Record<string, any>,
  username: string,
  fullName: string,
  linkedNames: string[]
): boolean => {
  const normUser = normalizeFaName(username);
  if (normUser && normalizeFaName(order.createdBy || order.created_by) === normUser) return true;

  const names = new Set<string>();
  if (normUser) names.add(normUser);
  const normFull = normalizeFaName(fullName);
  if (normFull) names.add(normFull);
  for (const ln of linkedNames) {
    const n = normalizeFaName(ln);
    if (n) names.add(n);
  }
  if (names.size === 0) return false;

  const experts = safeJsonParse(order.carExperts, []);
  if (Array.isArray(experts)) {
    for (const e of experts) {
      if (names.has(normalizeFaName(String(e || "")))) return true;
    }
  }
  const partners = safeJsonParse(order.partners, []);
  if (Array.isArray(partners)) {
    for (const p of partners) {
      if (names.has(normalizeFaName(String(p?.name || "")))) return true;
    }
  }
  if (order.salesPerson && splitSalesPersons(order.salesPerson).some((n) => names.has(n))) {
    return true;
  }
  return false;
};

// =====================================================================
// Safe Recursive-Descent Formula Evaluator (ZERO eval / new Function)
// =====================================================================

export const ALLOWED_FORMULA_VARIABLES = [
  "salePrice",
  "purchasePrice",
  "dailyPrice",
  "grossProfit",
  "dailyProfitLoss",
  "downPayment",
  "nextBasketAmount",
  "participantCount",
  "baseRate",
  "fixedBonus",
  "incentiveBonus",
  "targetAttainmentPct",
  "isHardDeal",
] as const;

type TokenType = "NUM" | "IDENT" | "OP" | "PAREN" | "COMMA" | "EOF";
interface Token {
  type: TokenType;
  value: string;
}

const tokenizeFormula = (expr: string): Token[] => {
  const tokens: Token[] = [];
  let i = 0;
  const s = String(expr || "");
  if (s.length > 600) {
    throw new Error("طول فرمول بیش از حد مجاز (۶۰۰ کاراکتر) است.");
  }
  while (i < s.length) {
    const ch = s[i];
    if (/\s/.test(ch)) {
      i++;
      continue;
    }
    if (/[0-9.]/.test(ch)) {
      let num = "";
      while (i < s.length && /[0-9.]/.test(s[i])) num += s[i++];
      if (!/^\d*\.?\d+$/.test(num) || isNaN(Number(num))) {
        throw new Error(`عدد نامعتبر در فرمول: ${num}`);
      }
      tokens.push({ type: "NUM", value: num });
      continue;
    }
    if (/[A-Za-z_]/.test(ch)) {
      let id = "";
      while (i < s.length && /[A-Za-z0-9_]/.test(s[i])) id += s[i++];
      tokens.push({ type: "IDENT", value: id });
      continue;
    }
    const two = s.slice(i, i + 2);
    if (["<=", ">=", "==", "!="].includes(two)) {
      tokens.push({ type: "OP", value: two });
      i += 2;
      continue;
    }
    if (["+", "-", "*", "/", "<", ">"].includes(ch)) {
      tokens.push({ type: "OP", value: ch });
      i++;
      continue;
    }
    if (ch === "(" || ch === ")") {
      tokens.push({ type: "PAREN", value: ch });
      i++;
      continue;
    }
    if (ch === ",") {
      tokens.push({ type: "COMMA", value: "," });
      i++;
      continue;
    }
    throw new Error(`کاراکتر غیرمجاز در فرمول: "${ch}"`);
  }
  tokens.push({ type: "EOF", value: "" });
  return tokens;
};

const ALLOWED_VARS_SET = new Set<string>(ALLOWED_FORMULA_VARIABLES);
const ALLOWED_FUNCS = new Set(["min", "max", "round", "floor", "ceil", "abs", "clamp", "if"]);

export function safeEvaluateFormula(
  expression: string,
  variables: Record<string, number>
): number {
  const clean = String(expression || "").trim();
  if (!clean) throw new Error("فرمول نمی‌تواند خالی باشد.");
  const tokens = tokenizeFormula(clean);
  let pos = 0;

  const peek = () => tokens[pos];
  const consume = () => tokens[pos++];

  const parseComparison = (): number => {
    let left = parseAdditive();
    while (peek().type === "OP" && ["<", "<=", ">", ">=", "==", "!="].includes(peek().value)) {
      const op = consume().value;
      const right = parseAdditive();
      if (op === "<") left = left < right ? 1 : 0;
      else if (op === "<=") left = left <= right ? 1 : 0;
      else if (op === ">") left = left > right ? 1 : 0;
      else if (op === ">=") left = left >= right ? 1 : 0;
      else if (op === "==") left = left === right ? 1 : 0;
      else if (op === "!=") left = left !== right ? 1 : 0;
    }
    return left;
  };

  const parseAdditive = (): number => {
    let left = parseMultiplicative();
    while (peek().type === "OP" && (peek().value === "+" || peek().value === "-")) {
      const op = consume().value;
      const right = parseMultiplicative();
      left = op === "+" ? left + right : left - right;
    }
    return left;
  };

  const parseMultiplicative = (): number => {
    let left = parseUnary();
    while (peek().type === "OP" && (peek().value === "*" || peek().value === "/")) {
      const op = consume().value;
      const right = parseUnary();
      if (op === "/") {
        left = right === 0 ? 0 : left / right;
      } else {
        left = left * right;
      }
    }
    return left;
  };

  const parseUnary = (): number => {
    if (peek().type === "OP" && peek().value === "-") {
      consume();
      return -parseUnary();
    }
    if (peek().type === "OP" && peek().value === "+") {
      consume();
      return parseUnary();
    }
    return parsePrimary();
  };

  const parsePrimary = (): number => {
    const tok = peek();
    if (tok.type === "NUM") {
      consume();
      return Number(tok.value);
    }
    if (tok.type === "PAREN" && tok.value === "(") {
      consume();
      const val = parseComparison();
      if (peek().type !== "PAREN" || peek().value !== ")") {
        throw new Error("پرانتز بسته ')' یافت نشد.");
      }
      consume();
      return val;
    }
    if (tok.type === "IDENT") {
      const name = consume().value;
      if (peek().type === "PAREN" && peek().value === "(") {
        if (!ALLOWED_FUNCS.has(name)) {
          throw new Error(`تابع غیرمجاز در فرمول: ${name}`);
        }
        consume(); // '('
        const args: number[] = [];
        if (!(peek().type === "PAREN" && peek().value === ")")) {
          args.push(parseComparison());
          while (peek().type === "COMMA") {
            consume();
            args.push(parseComparison());
          }
        }
        if (peek().type !== "PAREN" || peek().value !== ")") {
          throw new Error(`پرانتز بسته برای تابع ${name} یافت نشد.`);
        }
        consume();
        switch (name) {
          case "min": return args.length ? Math.min(...args) : 0;
          case "max": return args.length ? Math.max(...args) : 0;
          case "round": return Math.round(args[0] ?? 0);
          case "floor": return Math.floor(args[0] ?? 0);
          case "ceil": return Math.ceil(args[0] ?? 0);
          case "abs": return Math.abs(args[0] ?? 0);
          case "clamp": {
            const v = args[0] ?? 0;
            const lo = args[1] ?? 0;
            const hi = args[2] ?? v;
            return Math.min(Math.max(v, lo), hi);
          }
          case "if": {
            if (args.length < 3) throw new Error("تابع if نیاز به ۳ آرگومان دارد: if(شرط, درست, نادرست)");
            return args[0] ? args[1] : args[2];
          }
        }
      }
      if (!ALLOWED_VARS_SET.has(name)) {
        throw new Error(`متغیر ناشناخته در فرمول: ${name}`);
      }
      const val = Number(variables[name] ?? 0);
      return Number.isFinite(val) ? val : 0;
    }
    throw new Error(`خطای نحوی در فرمول نزدیک "${tok.value || "انتهای عبارت"}"`);
  };

  const result = parseComparison();
  if (peek().type !== "EOF") {
    throw new Error(`عبارت اضافی در فرمول نزدیک "${peek().value}"`);
  }
  if (!Number.isFinite(result)) return 0;
  return Math.round(result);
}

// =====================================================================
// Database Schema Bootstrap
// =====================================================================

let tablesReady = false;
let ensurePromise: Promise<void> | null = null;

export const ensureCommissionExtensionTables = async (getPool: () => Pool): Promise<void> => {
  if (tablesReady) return;
  if (ensurePromise) return ensurePromise;

  ensurePromise = (async () => {
    const db = getPool();
    await db.query(`
      CREATE TABLE IF NOT EXISTS \`commission_staff_links\` (
        \`id\` VARCHAR(64) NOT NULL,
        \`personnel_name\` VARCHAR(191) NOT NULL,
        \`normalized_name\` VARCHAR(191) NOT NULL,
        \`user_id\` INT NOT NULL,
        \`username\` VARCHAR(128) NOT NULL,
        \`user_full_name\` VARCHAR(191) NULL,
        \`linked_by\` VARCHAR(128) NULL,
        \`updated_at\` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        PRIMARY KEY (\`id\`),
        UNIQUE KEY \`uniq_comm_staff_norm\` (\`normalized_name\`),
        KEY \`idx_comm_staff_user\` (\`username\`)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `);

    await db.query(`
      CREATE TABLE IF NOT EXISTS \`commission_period_formulas\` (
        \`id\` VARCHAR(96) NOT NULL,
        \`period_id\` VARCHAR(64) NOT NULL,
        \`category\` VARCHAR(32) NOT NULL,
        \`expression\` TEXT NOT NULL,
        \`description\` VARCHAR(500) NULL,
        \`clawback_reserve_pct\` DECIMAL(6,2) NOT NULL DEFAULT 0,
        \`accelerator_threshold_pct\` DECIMAL(6,2) NOT NULL DEFAULT 100,
        \`accelerator_multiplier\` DECIMAL(6,3) NOT NULL DEFAULT 1,
        \`enabled\` TINYINT(1) NOT NULL DEFAULT 1,
        \`updated_by\` VARCHAR(128) NULL,
        \`updated_at\` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        PRIMARY KEY (\`id\`),
        UNIQUE KEY \`uniq_period_cat_formula\` (\`period_id\`, \`category\`)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `);

    await db.query(`
      CREATE TABLE IF NOT EXISTS \`commission_formula_audit\` (
        \`id\` VARCHAR(64) NOT NULL,
        \`period_id\` VARCHAR(64) NOT NULL,
        \`category\` VARCHAR(32) NOT NULL,
        \`old_expression\` TEXT NULL,
        \`new_expression\` TEXT NOT NULL,
        \`note\` VARCHAR(500) NULL,
        \`changed_by\` VARCHAR(128) NULL,
        \`changed_at\` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
        PRIMARY KEY (\`id\`),
        KEY \`idx_formula_audit_period\` (\`period_id\`)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `);

    tablesReady = true;
  })().finally(() => {
    ensurePromise = null;
  });

  return ensurePromise;
};

// =====================================================================
// Role Resolution Helper (Shared with mysqlAppStore & CarOrders)
// =====================================================================

export async function resolveCommissionAccessForSession(
  deps: {
    getPool: () => Pool;
    loadUserPermissionProfile: CommissionApiDeps["loadUserPermissionProfile"];
  },
  session: CommissionActor | null | undefined
): Promise<CommissionAccessInfo> {
  if (!session) {
    return {
      tier: "STAFF",
      roleId: null,
      roleTitle: "",
      canViewAmounts: false,
      canEditFormulas: false,
      canViewAllDeals: false,
      canManageLinks: false,
      canSyncOrders: false,
      linkedNames: [],
      username: "",
      fullName: "",
    };
  }

  let linkedNames: string[] = [];
  try {
    await ensureCommissionExtensionTables(deps.getPool);
    const db = deps.getPool();
    const [links] = await db.execute<RowDataPacket[]>(
      `SELECT personnel_name FROM \`commission_staff_links\` WHERE LOWER(username) = LOWER(?) OR user_id = ?`,
      [session.username, session.id]
    );
    linkedNames = links.map((l) => String(l.personnel_name || "")).filter(Boolean);
  } catch {
    linkedNames = [];
  }

  const profile = await deps.loadUserPermissionProfile(
    session.username,
    Boolean(session.isAdmin),
    Number(session.permissionLevel || 4)
  );

  const roleId = String(profile.roleId || "").toLowerCase();
  const roleTitle = String(profile.roleTitle || "");
  const titleLower = roleTitle.toLowerCase();

  // STRICT: Only GENERAL_MANAGER (full access admin / level >= 10 / level === 0) can view amounts & edit formulas
  const isGeneralManager = Boolean(
    profile.isFullAccess ||
      session.isAdmin ||
      session.permissionLevel === 0 ||
      profile.userLevel >= 10 ||
      roleId === "management" ||
      roleId === "software-author" ||
      roleId === "super-admin"
  );

  if (isGeneralManager) {
    return {
      tier: "GENERAL_MANAGER",
      roleId: profile.roleId,
      roleTitle: roleTitle || "مدیر کل",
      canViewAmounts: true,
      canEditFormulas: true,
      canViewAllDeals: true,
      canManageLinks: true,
      canSyncOrders: true,
      linkedNames,
      username: session.username,
      fullName: session.fullName || session.username,
    };
  }

  const isAccounting =
    roleId === "accounting-supervisor" ||
    roleId === "accounting-expert" ||
    titleLower.includes("حسابدار") ||
    titleLower.includes("مالی");

  if (isAccounting) {
    return {
      tier: "ACCOUNTING",
      roleId: profile.roleId,
      roleTitle: roleTitle || "حسابداری",
      canViewAmounts: false, // Explicit requirement: accounting supervisor & expert must NOT see commission/bonus amounts
      canEditFormulas: false,
      canViewAllDeals: true,
      canManageLinks: false,
      canSyncOrders: false,
      linkedNames,
      username: session.username,
      fullName: session.fullName || session.username,
    };
  }

  const isSalesManager =
    roleId === "sales-manager" ||
    roleId === "sales-supervisor" ||
    profile.userLevel === 8 ||
    titleLower.includes("مدیر فروش") ||
    titleLower.includes("سرپرست فروش");

  if (isSalesManager) {
    return {
      tier: "SALES_MANAGER",
      roleId: profile.roleId,
      roleTitle: roleTitle || "مدیر فروش",
      canViewAmounts: false, // Only General Manager can see commission & bonus amounts
      canEditFormulas: false,
      canViewAllDeals: true,
      canManageLinks: false,
      canSyncOrders: true,
      linkedNames,
      username: session.username,
      fullName: session.fullName || session.username,
    };
  }

  return {
    tier: "STAFF",
    roleId: profile.roleId,
    roleTitle: roleTitle || "کارشناس فروش",
    canViewAmounts: false,
    canEditFormulas: false,
    canViewAllDeals: false, // Strictly own deals only
    canManageLinks: false,
    canSyncOrders: false,
    linkedNames,
    username: session.username,
    fullName: session.fullName || session.username,
  };
}

// =====================================================================
// Helpers to load deals / periods / formulas safely
// =====================================================================

const loadAllDealsFromDb = async (db: Pool): Promise<Record<string, any>[]> => {
  try {
    const [rows] = await db.query<RowDataPacket[]>(
      `SELECT id, period_id, car_model, payload_json, created_by, created_by_name, updated_by, updated_by_name, created_at, updated_at
       FROM \`commission_deals\` ORDER BY updated_at DESC LIMIT 5000`
    );
    return rows
      .map((r) => {
        const parsed = safeJsonParse(r.payload_json, null);
        if (!parsed || typeof parsed !== "object") return null;
        return {
          ...parsed,
          id: parsed.id || r.id,
          created_by: r.created_by ?? parsed.created_by ?? null,
          created_by_name: r.created_by_name ?? parsed.created_by_name ?? null,
          updated_by: r.updated_by ?? parsed.updated_by ?? null,
          updated_by_name: r.updated_by_name ?? parsed.updated_by_name ?? null,
        };
      })
      .filter(Boolean) as Record<string, any>[];
  } catch {
    return [];
  }
};

const loadAllPeriodsFromDb = async (db: Pool): Promise<Record<string, any>[]> => {
  try {
    const [rows] = await db.query<RowDataPacket[]>(
      `SELECT id, title, status, payload_json FROM \`commission_periods\` ORDER BY id DESC LIMIT 200`
    );
    return rows
      .map((r) => {
        const parsed = safeJsonParse(r.payload_json, null);
        if (!parsed || typeof parsed !== "object") return null;
        return { ...parsed, id: parsed.id || r.id, title: parsed.title || r.title };
      })
      .filter(Boolean) as Record<string, any>[];
  } catch {
    return [];
  }
};

const CATEGORY_MAP_TO_FA: Record<string, string> = {
  ANBAR: "فروش انبار",
  AZAD: "فروش آزاد",
  HAVALEH: "حواله",
  LEASING: "لیزینگ",
  REGISTRATION: "ثبت‌نام",
};

const detectCategoryFromOrder = (order: Record<string, any>): string => {
  const summary = String(order.conditionSummary || order.userNotes || "").toLowerCase();
  if (summary.includes("لیزینگ") || summary.includes("leasing")) return "LEASING";
  if (summary.includes("حواله")) return "HAVALEH";
  if (summary.includes("ثبت‌نام") || summary.includes("ثبت نام")) return "REGISTRATION";
  if (order.sellerType === "COMPANY_WAREHOUSE" || summary.includes("انبار")) return "ANBAR";
  return "AZAD";
};

const currentPersianPeriodId = (): { id: string; title: string } => {
  try {
    const parts = new Intl.DateTimeFormat("fa-IR-u-nu-latn", {
      year: "numeric",
      month: "2-digit",
    }).formatToParts(new Date());
    const y = parts.find((p) => p.type === "year")?.value || "1405";
    const m = parts.find((p) => p.type === "month")?.value || "01";
    const monthName = new Intl.DateTimeFormat("fa-IR", { month: "long", year: "numeric" }).format(new Date());
    return { id: `${y}-${m}`, title: monthName };
  } catch {
    return { id: "1405-01", title: "دوره جاری" };
  }
};

// =====================================================================
// Mount Express Routes
// =====================================================================

export const mountCommissionApiRoutes = (
  router: express.Router,
  deps: CommissionApiDeps
): void => {
  const { getPool, requireAuth, asyncHandler } = deps;

  const getAccess = async (req: express.Request): Promise<CommissionAccessInfo> => {
    const session = (req as any).session as CommissionActor | undefined;
    return resolveCommissionAccessForSession(deps, session);
  };

  // 1. Caller's exact commission access & linked names
  router.get(
    "/commission/access",
    requireAuth,
    asyncHandler(async (req, res) => {
      const access = await getAccess(req);
      res.json(access);
    })
  );

  // 2. Staff-to-user links (connecting sales personnel names to users_auth)
  router.get(
    "/commission/staff-links",
    requireAuth,
    asyncHandler(async (req, res) => {
      await ensureCommissionExtensionTables(getPool);
      const access = await getAccess(req);
      const db = getPool();
      const [rows] = access.canManageLinks
        ? await db.query<RowDataPacket[]>(
            `SELECT id, personnel_name AS personnelName, normalized_name AS normalizedName, user_id AS userId, username, user_full_name AS userFullName, linked_by AS linkedBy, updated_at AS updatedAt FROM \`commission_staff_links\` ORDER BY personnel_name ASC`
          )
        : await db.execute<RowDataPacket[]>(
            `SELECT id, personnel_name AS personnelName, normalized_name AS normalizedName, user_id AS userId, username, user_full_name AS userFullName, linked_by AS linkedBy, updated_at AS updatedAt FROM \`commission_staff_links\` WHERE LOWER(username) = LOWER(?) ORDER BY personnel_name ASC`,
            [access.username]
          );
      res.json(rows);
    })
  );

  router.get(
    "/commission/staff-users",
    requireAuth,
    asyncHandler(async (req, res) => {
      const access = await getAccess(req);
      if (!access.canManageLinks) {
        return res.status(403).json({ message: "فقط مدیر کل به لیست اتصال کاربران دسترسی دارد." });
      }
      const db = getPool();
      const tbl = await deps.resolveActualTableName(db, "users_auth");
      const cols = await deps.getTableColumns(tbl);
      const idCol = deps.findColumnCI(cols, ["id"]) || "id";
      const userCol = deps.findColumnCI(cols, ["username"]) || "username";
      const nameCol = deps.findColumnCI(cols, ["full_name", "fullName", "name"]);
      const levelCol = deps.findColumnCI(cols, ["permission_level", "permissionLevel"]);
      const selectCols = [
        `\`${idCol}\` AS id`,
        `\`${userCol}\` AS username`,
        nameCol ? `\`${nameCol}\` AS fullName` : `\`${userCol}\` AS fullName`,
        levelCol ? `\`${levelCol}\` AS permissionLevel` : `4 AS permissionLevel`,
      ].join(", ");
      const [rows] = await db.query<RowDataPacket[]>(
        `SELECT ${selectCols} FROM \`${tbl}\` ORDER BY \`${userCol}\` ASC LIMIT 500`
      );
      res.json(rows);
    })
  );

  router.post(
    "/commission/staff-links",
    requireAuth,
    asyncHandler(async (req, res) => {
      await ensureCommissionExtensionTables(getPool);
      const access = await getAccess(req);
      if (!access.canManageLinks) {
        return res.status(403).json({ message: "فقط مدیر کل مجاز به اتصال کارشناسان فروش به کاربران است." });
      }
      const personnelName = String(req.body?.personnelName || "").trim();
      const userId = Number(req.body?.userId || 0);
      const username = String(req.body?.username || "").trim();
      const userFullName = String(req.body?.userFullName || username).trim();
      const norm = normalizeFaName(personnelName);
      if (!norm || !username) {
        return res.status(400).json({ message: "نام پرسنل فروش و حساب کاربری الزامی است." });
      }
      const db = getPool();
      const id = `link-${crypto.randomBytes(6).toString("hex")}`;
      await db.execute(
        `INSERT INTO \`commission_staff_links\` (id, personnel_name, normalized_name, user_id, username, user_full_name, linked_by)
         VALUES (?, ?, ?, ?, ?, ?, ?)
         ON DUPLICATE KEY UPDATE
           personnel_name = VALUES(personnel_name),
           user_id = VALUES(user_id),
           username = VALUES(username),
           user_full_name = VALUES(user_full_name),
           linked_by = VALUES(linked_by)`,
        [id, personnelName, norm, userId || 0, username, userFullName, access.username]
      );
      res.status(201).json({ success: true, personnelName, username, userFullName });
    })
  );

  router.delete(
    "/commission/staff-links/:id",
    requireAuth,
    asyncHandler(async (req, res) => {
      await ensureCommissionExtensionTables(getPool);
      const access = await getAccess(req);
      if (!access.canManageLinks) {
        return res.status(403).json({ message: "فقط مدیر کل مجاز به حذف اتصال است." });
      }
      const db = getPool();
      await db.execute(`DELETE FROM \`commission_staff_links\` WHERE id = ?`, [String(req.params.id)]);
      res.json({ success: true });
    })
  );

  // 3. Period Formulas Studio (STRICTLY GENERAL_MANAGER ONLY)
  router.get(
    "/commission/formulas",
    requireAuth,
    asyncHandler(async (req, res) => {
      await ensureCommissionExtensionTables(getPool);
      const access = await getAccess(req);
      if (!access.canEditFormulas) {
        return res.status(403).json({ message: "مشاهده و ویرایش فرمول‌های کمیسیون فقط در اختیار مدیر کل است." });
      }
      const periodId = String(req.query.periodId || "").trim();
      const db = getPool();
      const [formulas] = periodId
        ? await db.execute<RowDataPacket[]>(
            `SELECT id, period_id AS periodId, category, expression, description,
                    clawback_reserve_pct AS clawbackReservePct,
                    accelerator_threshold_pct AS acceleratorThresholdPct,
                    accelerator_multiplier AS acceleratorMultiplier,
                    enabled, updated_by AS updatedBy, updated_at AS updatedAt
             FROM \`commission_period_formulas\` WHERE period_id = ? ORDER BY category ASC`,
            [periodId]
          )
        : await db.query<RowDataPacket[]>(
            `SELECT id, period_id AS periodId, category, expression, description,
                    clawback_reserve_pct AS clawbackReservePct,
                    accelerator_threshold_pct AS acceleratorThresholdPct,
                    accelerator_multiplier AS acceleratorMultiplier,
                    enabled, updated_by AS updatedBy, updated_at AS updatedAt
             FROM \`commission_period_formulas\` ORDER BY period_id DESC, category ASC LIMIT 200`
          );

      const [audit] = periodId
        ? await db.execute<RowDataPacket[]>(
            `SELECT id, period_id AS periodId, category, old_expression AS oldExpression,
                    new_expression AS newExpression, note, changed_by AS changedBy, changed_at AS changedAt
             FROM \`commission_formula_audit\` WHERE period_id = ? ORDER BY changed_at DESC LIMIT 50`,
            [periodId]
          )
        : await db.query<RowDataPacket[]>(
            `SELECT id, period_id AS periodId, category, old_expression AS oldExpression,
                    new_expression AS newExpression, note, changed_by AS changedBy, changed_at AS changedAt
             FROM \`commission_formula_audit\` ORDER BY changed_at DESC LIMIT 50`
          );

      res.json({ formulas, audit, allowedVariables: ALLOWED_FORMULA_VARIABLES });
    })
  );

  router.post(
    "/commission/formulas/test",
    requireAuth,
    asyncHandler(async (req, res) => {
      const access = await getAccess(req);
      if (!access.canEditFormulas) {
        return res.status(403).json({ message: "دسترسی به ابزار فرمول‌نویسی محدود به مدیر کل است." });
      }
      const expression = String(req.body?.expression || "");
      const variables = (req.body?.variables && typeof req.body.variables === "object")
        ? req.body.variables
        : {};
      try {
        const result = safeEvaluateFormula(expression, variables);
        res.json({ ok: true, result });
      } catch (err: any) {
        res.status(400).json({ ok: false, message: err?.message || "فرمول نامعتبر است." });
      }
    })
  );

  router.put(
    "/commission/formulas",
    requireAuth,
    asyncHandler(async (req, res) => {
      await ensureCommissionExtensionTables(getPool);
      const access = await getAccess(req);
      if (!access.canEditFormulas) {
        return res.status(403).json({ message: "فقط مدیر کل مجاز به تغییر فرمول‌های محاسبه کمیسیون است." });
      }
      const periodId = String(req.body?.periodId || "").trim();
      const category = String(req.body?.category || "").trim().toUpperCase();
      const expression = String(req.body?.expression || "").trim();
      const description = String(req.body?.description || "").trim().slice(0, 500);
      const note = String(req.body?.note || "").trim().slice(0, 500);
      const clawbackReservePct = Math.min(50, Math.max(0, Number(req.body?.clawbackReservePct || 0)));
      const acceleratorThresholdPct = Math.min(300, Math.max(10, Number(req.body?.acceleratorThresholdPct || 100)));
      const acceleratorMultiplier = Math.min(5, Math.max(0.5, Number(req.body?.acceleratorMultiplier || 1)));
      const enabled = req.body?.enabled !== false ? 1 : 0;

      if (!periodId || !["ANBAR", "AZAD", "HAVALEH", "LEASING", "REGISTRATION"].includes(category)) {
        return res.status(400).json({ message: "دوره و دسته معامله معتبر الزامی است." });
      }

      // Validate expression safely before persisting
      try {
        safeEvaluateFormula(expression, {
          salePrice: 10000000000,
          purchasePrice: 9000000000,
          dailyPrice: 9500000000,
          grossProfit: 1000000000,
          dailyProfitLoss: 500000000,
          downPayment: 3000000000,
          nextBasketAmount: 0,
          participantCount: 1,
          baseRate: 0.1,
          fixedBonus: 0,
          incentiveBonus: 50000000,
          targetAttainmentPct: 100,
          isHardDeal: 0,
        });
      } catch (err: any) {
        return res.status(400).json({ message: err?.message || "خطای نحوی در فرمول." });
      }

      const db = getPool();
      const id = `${periodId}__${category}`;
      const [existing] = await db.execute<RowDataPacket[]>(
        `SELECT expression FROM \`commission_period_formulas\` WHERE period_id = ? AND category = ? LIMIT 1`,
        [periodId, category]
      );
      const oldExpression = existing[0]?.expression ? String(existing[0].expression) : null;

      await db.execute(
        `INSERT INTO \`commission_period_formulas\`
          (id, period_id, category, expression, description, clawback_reserve_pct, accelerator_threshold_pct, accelerator_multiplier, enabled, updated_by)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON DUPLICATE KEY UPDATE
          expression = VALUES(expression),
          description = VALUES(description),
          clawback_reserve_pct = VALUES(clawback_reserve_pct),
          accelerator_threshold_pct = VALUES(accelerator_threshold_pct),
          accelerator_multiplier = VALUES(accelerator_multiplier),
          enabled = VALUES(enabled),
          updated_by = VALUES(updated_by)`,
        [id, periodId, category, expression, description, clawbackReservePct, acceleratorThresholdPct, acceleratorMultiplier, enabled, access.username]
      );

      await db.execute(
        `INSERT INTO \`commission_formula_audit\` (id, period_id, category, old_expression, new_expression, note, changed_by)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
        [`aud-${crypto.randomBytes(6).toString("hex")}`, periodId, category, oldExpression, expression, note || "بروزرسانی فرمول", access.username]
      );

      res.json({ success: true, id, periodId, category });
    })
  );

  // 4. Cross-Period Analytics & Reports (strictly redacted for non-GM!)
  router.get(
    "/commission/analytics",
    requireAuth,
    asyncHandler(async (req, res) => {
      await ensureCommissionExtensionTables(getPool);
      const access = await getAccess(req);
      const db = getPool();
      const rawPeriodIds = String(req.query.periodIds || "all").trim();
      const selectedPeriodSet =
        rawPeriodIds && rawPeriodIds !== "all"
          ? new Set(rawPeriodIds.split(",").map((s) => s.trim()).filter(Boolean))
          : null;

      const [allDeals, allPeriods] = await Promise.all([
        loadAllDealsFromDb(db),
        loadAllPeriodsFromDb(db),
      ]);

      // Apply RBAC row filter
      const visibleDeals = access.canViewAllDeals
        ? allDeals
        : allDeals.filter((d) => actorMatchesDeal(d, access.username, access.fullName, access.linkedNames));

      const filtered = selectedPeriodSet
        ? visibleDeals.filter((d) => selectedPeriodSet.has(String(d.periodId || "")))
        : visibleDeals;

      // Clawback reserve rates per period/category (only used for GM totals)
      const reserveByPeriodCat = new Map<string, number>();
      if (access.canViewAmounts) {
        const [fRows] = await db.query<RowDataPacket[]>(
          `SELECT period_id, category, clawback_reserve_pct FROM \`commission_period_formulas\` WHERE enabled = 1`
        );
        for (const f of fRows) {
          reserveByPeriodCat.set(`${f.period_id}__${f.category}`, Number(f.clawback_reserve_pct || 0));
        }
      }

      const periodMap = new Map<string, {
        periodId: string;
        periodName: string;
        dealCount: number;
        salesVolume: number;
        commissionTotal: number;
        paidTotal: number;
        pendingTotal: number;
        clawbackReserve: number;
      }>();

      const categoryMap = new Map<string, {
        category: string;
        label: string;
        dealCount: number;
        salesVolume: number;
        commissionTotal: number;
      }>();

      const personMap = new Map<string, {
        name: string;
        dealCount: number;
        salesVolume: number;
        paidDeals: number;
        pendingDeals: number;
        commissionTotal: number;
        paidCommission: number;
        pendingCommission: number;
        byPeriod: Record<string, { count: number; salesVolume: number; commission?: number }>;
      }>();

      let totalSalesVolume = 0;
      let totalCommission = 0;
      let totalPaidCommission = 0;
      let totalPendingCommission = 0;
      let totalClawbackReserve = 0;
      let paidCount = 0;
      let pendingCount = 0;
      let cancelledCount = 0;

      for (const d of filtered) {
        const pid = String(d.periodId || "unknown");
        const pName = String(d.periodName || allPeriods.find((p) => p.id === pid)?.title || pid);
        const cat = String(d.category || "AZAD").toUpperCase();
        const sale = Math.max(0, Number(d.salePrice || 0));
        const comm = Math.max(0, Number(d.commissionAmount || 0));
        const status = String(d.paymentStatus || "");
        const isPaid = status.includes("پرداخت") || status === "PAID";
        const isCancelled = status.includes("لغو") || status.includes("ابطال") || status === "CANCELLED";

        totalSalesVolume += sale;
        if (isPaid) paidCount++;
        else if (isCancelled) cancelledCount++;
        else pendingCount++;

        const reservePct = reserveByPeriodCat.get(`${pid}__${cat}`) || 0;
        const reserveVal = Math.round((comm * reservePct) / 100);

        if (access.canViewAmounts) {
          totalCommission += comm;
          totalClawbackReserve += reserveVal;
          if (isPaid) totalPaidCommission += comm;
          else if (!isCancelled) totalPendingCommission += comm;
        }

        // Period aggregation
        if (!periodMap.has(pid)) {
          periodMap.set(pid, {
            periodId: pid,
            periodName: pName,
            dealCount: 0,
            salesVolume: 0,
            commissionTotal: 0,
            paidTotal: 0,
            pendingTotal: 0,
            clawbackReserve: 0,
          });
        }
        const pEntry = periodMap.get(pid)!;
        pEntry.dealCount++;
        pEntry.salesVolume += sale;
        if (access.canViewAmounts) {
          pEntry.commissionTotal += comm;
          pEntry.clawbackReserve += reserveVal;
          if (isPaid) pEntry.paidTotal += comm;
          else if (!isCancelled) pEntry.pendingTotal += comm;
        }

        // Category aggregation
        if (!categoryMap.has(cat)) {
          categoryMap.set(cat, {
            category: cat,
            label: CATEGORY_MAP_TO_FA[cat] || cat,
            dealCount: 0,
            salesVolume: 0,
            commissionTotal: 0,
          });
        }
        const cEntry = categoryMap.get(cat)!;
        cEntry.dealCount++;
        cEntry.salesVolume += sale;
        if (access.canViewAmounts) cEntry.commissionTotal += comm;

        // Per-salesperson split credit attribution
        const participants = Array.from(
          new Set([
            ...splitSalesPersons(d.salesPerson),
            ...splitSalesPersons(d.secondSalesPerson),
            ...splitSalesPersons(d.thirdSalesPerson),
            ...(Array.isArray(d.sharedPersons) ? d.sharedPersons.flatMap((p: any) => splitSalesPersons(String(p || ""))) : []),
          ])
        );
        const displayNames = participants.length > 0 ? participants : ["نامشخص"];
        const shareFactor = 1 / displayNames.length;
        const customShares: Record<string, number> =
          d.customPersonCommissions && typeof d.customPersonCommissions === "object"
            ? d.customPersonCommissions
            : {};

        for (const name of displayNames) {
          if (!personMap.has(name)) {
            personMap.set(name, {
              name,
              dealCount: 0,
              salesVolume: 0,
              paidDeals: 0,
              pendingDeals: 0,
              commissionTotal: 0,
              paidCommission: 0,
              pendingCommission: 0,
              byPeriod: {},
            });
          }
          const st = personMap.get(name)!;
          st.dealCount += shareFactor;
          st.salesVolume += Math.round(sale * shareFactor);
          if (isPaid) st.paidDeals++;
          else if (!isCancelled) st.pendingDeals++;

          if (!st.byPeriod[pid]) {
            st.byPeriod[pid] = access.canViewAmounts
              ? { count: 0, salesVolume: 0, commission: 0 }
              : { count: 0, salesVolume: 0 };
          }
          st.byPeriod[pid].count += shareFactor;
          st.byPeriod[pid].salesVolume += Math.round(sale * shareFactor);

          if (access.canViewAmounts) {
            const matchedCustomKey = Object.keys(customShares).find((k) => normalizeFaName(k) === name);
            const personComm =
              matchedCustomKey !== undefined
                ? Number(customShares[matchedCustomKey] || 0)
                : Math.round(comm * shareFactor);
            st.commissionTotal += personComm;
            st.byPeriod[pid].commission = (st.byPeriod[pid].commission || 0) + personComm;
            if (isPaid) st.paidCommission += personComm;
            else if (!isCancelled) st.pendingCommission += personComm;
          }
        }
      }

      const byPeriod = Array.from(periodMap.values())
        .sort((a, b) => a.periodId.localeCompare(b.periodId))
        .map((p) => {
          if (access.canViewAmounts) return p;
          return { periodId: p.periodId, periodName: p.periodName, dealCount: p.dealCount, salesVolume: p.salesVolume };
        });

      const byCategory = Array.from(categoryMap.values())
        .sort((a, b) => b.dealCount - a.dealCount)
        .map((c) => {
          if (access.canViewAmounts) return c;
          return { category: c.category, label: c.label, dealCount: c.dealCount, salesVolume: c.salesVolume };
        });

      const bySalesPerson = Array.from(personMap.values())
        .map((s) => {
          const base = {
            name: s.name,
            dealCount: Number(s.dealCount.toFixed(1)),
            salesVolume: s.salesVolume,
            paidDeals: s.paidDeals,
            pendingDeals: s.pendingDeals,
            byPeriod: s.byPeriod,
          };
          if (!access.canViewAmounts) return base;
          return {
            ...base,
            commissionTotal: s.commissionTotal,
            paidCommission: s.paidCommission,
            pendingCommission: s.pendingCommission,
          };
        })
        .sort((a: any, b: any) =>
          access.canViewAmounts
            ? (b.commissionTotal || 0) - (a.commissionTotal || 0)
            : b.dealCount - a.dealCount
        );

      const summary: Record<string, any> = {
        totalDeals: filtered.length,
        paidCount,
        pendingCount,
        cancelledCount,
        totalSalesVolume,
        periodsCount: byPeriod.length,
      };
      if (access.canViewAmounts) {
        summary.totalCommission = totalCommission;
        summary.totalPaidCommission = totalPaidCommission;
        summary.totalPendingCommission = totalPendingCommission;
        summary.totalClawbackReserve = totalClawbackReserve;
        summary.avgCommissionPerDeal = filtered.length > 0 ? Math.round(totalCommission / filtered.length) : 0;
        summary.effectivePayoutRatioPct =
          totalSalesVolume > 0 ? Number(((totalCommission / totalSalesVolume) * 100).toFixed(2)) : 0;
      }

      res.json({
        accessTier: access.tier,
        canViewAmounts: access.canViewAmounts,
        availablePeriods: allPeriods.map((p) => ({ id: p.id, title: p.title, status: p.status })),
        summary,
        byPeriod,
        byCategory,
        bySalesPerson,
      });
    })
  );

  // 5. Personal Scorecard ("کارنامه من") for every user
  router.get(
    "/commission/my-scorecard",
    requireAuth,
    asyncHandler(async (req, res) => {
      await ensureCommissionExtensionTables(getPool);
      const access = await getAccess(req);
      const db = getPool();
      const allDeals = await loadAllDealsFromDb(db);
      const myDeals = allDeals.filter((d) =>
        actorMatchesDeal(d, access.username, access.fullName, access.linkedNames)
      );

      let totalSalesVolume = 0;
      let totalCommission = 0;
      let paidDeals = 0;
      let pendingDeals = 0;
      const byPeriodMap = new Map<string, { periodId: string; periodName: string; deals: number; salesVolume: number; commission?: number }>();
      const byCategoryMap = new Map<string, { category: string; label: string; deals: number }>();

      for (const d of myDeals) {
        const pid = String(d.periodId || "unknown");
        const pName = String(d.periodName || pid);
        const cat = String(d.category || "AZAD").toUpperCase();
        const sale = Math.max(0, Number(d.salePrice || 0));
        const comm = Math.max(0, Number(d.commissionAmount || 0));
        const status = String(d.paymentStatus || "");
        if (status.includes("پرداخت") || status === "PAID") paidDeals++;
        else pendingDeals++;
        totalSalesVolume += sale;
        if (access.canViewAmounts) totalCommission += comm;

        if (!byPeriodMap.has(pid)) {
          byPeriodMap.set(pid, access.canViewAmounts
            ? { periodId: pid, periodName: pName, deals: 0, salesVolume: 0, commission: 0 }
            : { periodId: pid, periodName: pName, deals: 0, salesVolume: 0 }
          );
        }
        const pe = byPeriodMap.get(pid)!;
        pe.deals++;
        pe.salesVolume += sale;
        if (access.canViewAmounts) pe.commission = (pe.commission || 0) + comm;

        if (!byCategoryMap.has(cat)) {
          byCategoryMap.set(cat, { category: cat, label: CATEGORY_MAP_TO_FA[cat] || cat, deals: 0 });
        }
        byCategoryMap.get(cat)!.deals++;
      }

      res.json({
        user: {
          username: access.username,
          fullName: access.fullName,
          roleTitle: access.roleTitle,
          linkedNames: access.linkedNames,
        },
        canViewAmounts: access.canViewAmounts,
        summary: {
          totalDeals: myDeals.length,
          paidDeals,
          pendingDeals,
          totalSalesVolume,
          ...(access.canViewAmounts ? { totalCommission } : {}),
        },
        byPeriod: Array.from(byPeriodMap.values()).sort((a, b) => a.periodId.localeCompare(b.periodId)),
        byCategory: Array.from(byCategoryMap.values()),
        recentDeals: myDeals.slice(0, 30).map((d) => redactDealForAccess(d, access)),
      });
    })
  );

  // 6. Bidirectional Sync: Import existing commission_deals -> CarOrders (GM only, idempotent)
  router.post(
    "/commission/sync-to-orders",
    requireAuth,
    asyncHandler(async (req, res) => {
      await ensureCommissionExtensionTables(getPool);
      const access = await getAccess(req);
      if (!access.canSyncOrders || !access.canViewAmounts) {
        return res.status(403).json({ message: "فقط مدیر کل مجاز به انتقال یکجای معاملات کمیسیون به سفارشات فروش است." });
      }
      const db = getPool();
      const deals = await loadAllDealsFromDb(db);
      const [existingOrders] = await db.query<RowDataPacket[]>(
        `SELECT id, trackingCode, userNotes FROM \`CarOrders\` LIMIT 5000`
      );
      const existingTrackingCodes = new Set(
        existingOrders.map((o) => String(o.trackingCode || "").trim()).filter(Boolean)
      );
      const existingDealTags = new Set<string>();
      for (const o of existingOrders) {
        const m = String(o.userNotes || "").match(/\[COMM_DEAL:([^\]]+)\]/);
        if (m) existingDealTags.add(m[1].trim());
      }

      const carOrderCols = await deps.getTableColumns("CarOrders");
      let imported = 0;
      let skipped = 0;

      for (const d of deals) {
        const dealId = String(d.id || "").trim();
        if (!dealId) {
          skipped++;
          continue;
        }
        const trackingCode = `COM-${dealId.slice(-8).toUpperCase()}`;
        if (
          d.sourceOrderId ||
          existingDealTags.has(dealId) ||
          existingTrackingCodes.has(trackingCode)
        ) {
          skipped++;
          continue;
        }

        const catLabel = CATEGORY_MAP_TO_FA[String(d.category || "AZAD").toUpperCase()] || String(d.category || "فروش");
        const status =
          String(d.paymentStatus || "").includes("پرداخت") || d.paymentStatus === "PAID"
            ? "COMPLETED"
            : "READY_FOR_DELIVERY";
        const notes = `[COMM_DEAL:${dealId}] منتقل‌شده از کمیسیون دوره ${d.periodName || d.periodId || ""} (${catLabel}) | کارشناس فروش: ${d.salesPerson || "نامشخص"}`;
        const rowData: Record<string, any> = {
          buyerName: d.customerName || d.buyerName || "مشتری ثبت‌شده",
          buyerNationalId: "",
          buyerPhone: d.customerPhone || "",
          buyerCity: "",
          buyerAddress: "",
          buyerPostalCode: "",
          carName: d.carModel || "خودرو",
          conditionId: 0,
          conditionSummary: `${catLabel} | دوره ${d.periodName || d.periodId || ""}`,
          selectedColor: "",
          proposedPrice: Math.round(Number(d.salePrice || 0) / 10), // Rial -> Toman display safety
          finalPrice: Math.round(Number(d.salePrice || 0) / 10),
          userNotes: notes,
          adminNotes: `انتقال خودکار از بخش کمیسیون و پاداش`,
          deliveryDeadline: d.deliveryDate || "",
          trackingCode,
          status,
          createdBy: d.created_by || access.username,
          carExperts: JSON.stringify(
            Array.from(
              new Set([
                ...(d.salesPerson ? [d.salesPerson] : []),
                ...(d.secondSalesPerson ? [d.secondSalesPerson] : []),
                ...(d.thirdSalesPerson ? [d.thirdSalesPerson] : []),
              ])
            )
          ),
        };

        const insertCols: string[] = [];
        const insertVals: any[] = [];
        for (const [k, v] of Object.entries(rowData)) {
          if (carOrderCols.has(k)) {
            insertCols.push(`\`${k}\``);
            insertVals.push(v);
          }
        }
        if (insertCols.length > 0) {
          const placeholders = insertCols.map(() => "?").join(", ");
          const [result] = await db.execute<any>(
            `INSERT INTO \`CarOrders\` (${insertCols.join(", ")}) VALUES (${placeholders})`,
            insertVals
          );
          existingDealTags.add(dealId);
          existingTrackingCodes.add(trackingCode);
          // Tag the commission deal with sourceOrderId so linkage is bidirectional
          if (result?.insertId) {
            const updatedDeal = { ...d, sourceOrderId: result.insertId, orderTrackingCode: trackingCode };
            await db.execute(
              `UPDATE \`commission_deals\` SET payload_json = ? WHERE id = ?`,
              [JSON.stringify(updatedDeal), dealId]
            );
          }
          imported++;
        }
      }

      res.json({ success: true, total: deals.length, imported, skipped });
    })
  );

  // 7. Forward Sync: Push an approved CarOrder -> commission_deals (idempotent)
  router.post(
    "/commission/sync-from-order/:orderId",
    requireAuth,
    asyncHandler(async (req, res) => {
      await ensureCommissionExtensionTables(getPool);
      const access = await getAccess(req);
      const orderId = Number(req.params.orderId || 0);
      if (!orderId) return res.status(400).json({ message: "شناسه سفارش نامعتبر است." });

      const db = getPool();
      const [orderRows] = await db.execute<RowDataPacket[]>(
        `SELECT * FROM \`CarOrders\` WHERE id = ? LIMIT 1`,
        [orderId]
      );
      if (orderRows.length === 0) {
        return res.status(404).json({ message: "سفارش موردنظر یافت نشد." });
      }
      const order = orderRows[0];

      // Prevent unauthorized staff from syncing someone else's order
      if (!access.canViewAllDeals && !actorMatchesOrder(order, access.username, access.fullName, access.linkedNames)) {
        return res.status(403).json({ message: "شما مجاز به انتقال این سفارش نیستید." });
      }

      // Only approved / active / completed orders move to commission
      const approvedStatuses = new Set([
        "PENDING_PAYMENT",
        "PENDING_FINANCE",
        "READY_FOR_DELIVERY",
        "EXIT_PROCESS",
        "COMPLETED",
      ]);
      if (!approvedStatuses.has(String(order.status || ""))) {
        return res.status(400).json({ message: "فقط سفارشات تایید شده به بخش کمیسیون و پاداش منتقل می‌شوند." });
      }

      // Resolve period
      const activePeriod = currentPersianPeriodId();
      const periodId = String(req.body?.periodId || activePeriod.id).trim();
      const periodName = String(req.body?.periodName || activePeriod.title).trim();
      const category = detectCategoryFromOrder(order);

      // Check if a deal already exists for this order
      const dealId = `ord-${orderId}`;
      const [existingDeals] = await db.execute<RowDataPacket[]>(
        `SELECT id, payload_json FROM \`commission_deals\` WHERE id = ? LIMIT 1`,
        [dealId]
      );
      const existingDeal = existingDeals[0] ? safeJsonParse(existingDeals[0].payload_json, null) : null;

      // Ensure period exists
      await db.execute(
        `INSERT IGNORE INTO \`commission_periods\` (id, title, status, payload_json) VALUES (?, ?, 'OPEN', ?)`,
        [periodId, periodName, JSON.stringify({ id: periodId, title: periodName, status: "OPEN", createdAt: new Date().toISOString() })]
      );

      const expertsRaw = safeJsonParse(order.carExperts, []);
      const experts: string[] = Array.isArray(expertsRaw) ? expertsRaw.map(String).filter(Boolean) : [];
      const primarySales = experts[0] || order.createdBy || access.fullName || access.username;
      const salePriceToman = Number(order.finalPrice || order.proposedPrice || 0);
      const salePriceRial = salePriceToman > 0 ? salePriceToman * 10 : 0; // Store consistent Rials in commission_deals

      // Compute initial commission safely using period custom formula if defined
      const [fRows] = await db.execute<RowDataPacket[]>(
        `SELECT expression, clawback_reserve_pct FROM \`commission_period_formulas\` WHERE period_id = ? AND category = ? AND enabled = 1 LIMIT 1`,
        [periodId, category]
      );
      let computedComm = existingDeal?.commissionAmount || 0;
      if (!existingDeal) {
        const grossProfit = Math.max(0, Number(order.netCommission || 0) * 10);
        const defaultRate = category === "ANBAR" ? 0.05 : category === "REGISTRATION" ? 0.09 : 0.10;
        if (fRows[0]?.expression) {
          try {
            computedComm = safeEvaluateFormula(String(fRows[0].expression), {
              salePrice: salePriceRial,
              purchasePrice: Math.max(0, Number(order.purchasePrice || 0) * 10),
              dailyPrice: salePriceRial,
              grossProfit,
              dailyProfitLoss: grossProfit,
              downPayment: 0,
              nextBasketAmount: 0,
              participantCount: Math.max(1, experts.length || 1),
              baseRate: defaultRate,
              fixedBonus: 0,
              incentiveBonus: category === "ANBAR" ? 50000000 : 0,
              targetAttainmentPct: 100,
              isHardDeal: 0,
            });
          } catch {
            computedComm = Math.round(grossProfit * defaultRate);
          }
        } else {
          computedComm = Math.round(grossProfit * defaultRate);
        }
      }

      const dealPayload: Record<string, any> = {
        ...(existingDeal || {}),
        id: dealId,
        sourceOrderId: orderId,
        orderTrackingCode: order.trackingCode || `ORD-${orderId}`,
        periodId: existingDeal?.periodId || periodId,
        periodName: existingDeal?.periodName || periodName,
        category: existingDeal?.category || category,
        saleDate: existingDeal?.saleDate || new Date().toISOString().slice(0, 10),
        salesPerson: existingDeal?.salesPerson || primarySales,
        secondSalesPerson: existingDeal?.secondSalesPerson || experts[1] || "",
        thirdSalesPerson: existingDeal?.thirdSalesPerson || experts[2] || "",
        sharedPersons: existingDeal?.sharedPersons || (experts.length > 0 ? experts : [primarySales]),
        customerName: order.buyerName || "مشتری",
        buyerName: order.buyerName || "مشتری",
        customerPhone: order.buyerPhone || "",
        carModel: order.carName || "خودرو",
        salePrice: salePriceRial,
        commissionAmount: computedComm,
        perPersonCommission: Math.round(computedComm / Math.max(1, experts.length || 1)),
        paymentStatus: existingDeal?.paymentStatus || (order.status === "COMPLETED" ? "تایید شده" : "در انتظار تایید"),
        paymentNotes: existingDeal?.paymentNotes || `منتقل‌شده خودکار از سفارش تایید شده ${order.trackingCode || `#${orderId}`}`,
        createdAt: existingDeal?.createdAt || new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      };

      await db.execute(
        `INSERT INTO \`commission_deals\` (id, period_id, car_model, payload_json, created_by, created_by_name, updated_by, updated_by_name)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)
         ON DUPLICATE KEY UPDATE
           car_model = VALUES(car_model),
           payload_json = VALUES(payload_json),
           updated_by = VALUES(updated_by),
           updated_by_name = VALUES(updated_by_name)`,
        [
          dealId,
          dealPayload.periodId,
          dealPayload.carModel,
          JSON.stringify(dealPayload),
          order.createdBy || access.username,
          access.fullName,
          access.username,
          access.fullName,
        ]
      );

      // Never return commission amounts to non-GM callers
      res.json({
        success: true,
        dealId,
        periodId: dealPayload.periodId,
        alreadyExisted: Boolean(existingDeal),
        message: existingDeal
          ? "معامله مرتبط در بخش کمیسیون و پاداش بروزرسانی شد."
          : "سفارش تاییدشده با موفقیت به بخش کمیسیون و پاداش منتقل شد.",
      });
    })
  );
};
