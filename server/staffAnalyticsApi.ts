import express from "express";
import type { Pool, RowDataPacket } from "mysql2/promise";
import { resolveCommissionAccessForSession, normalizeFaName, type CommissionActor } from "./commissionApi";

export interface StaffAnalyticsDeps {
  getPool: () => Pool;
  requireAuth: express.RequestHandler;
  asyncHandler: (
    fn: (req: express.Request, res: express.Response) => Promise<any>
  ) => express.RequestHandler;
  resolveActualTableName: (db: Pool, requested: string) => Promise<string>;
  getTableColumns: (table: string) => Promise<Set<string>>;
  getTableColumnTypes: (table: string) => Promise<Map<string, string>>;
  findColumnCI: (cols: Set<string>, candidates: readonly string[]) => string | undefined;
  buildSqlTimestampExpr: (colName: string, dataType?: string) => string;
  buildSqlNumberExpr: (colName: string, dataType?: string) => string;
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
  getCachedReport: <T>(
    key: string,
    ttlMs: number,
    bypass: boolean,
    loader: () => Promise<T>
  ) => Promise<T>;
}

// =====================================================================
// Pure Date / Jalali-Gregorian Conversion Helpers (Asia/Tehran safe)
// =====================================================================

const PERSIAN_DIGITS = "۰۱۲۳۴۵۶۷۸۹";
const ARABIC_DIGITS = "٠١٢٣٤٥٦٧٨٩";

const toAsciiDigits = (input: unknown): string => {
  const s = String(input ?? "");
  let out = "";
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    const pIdx = PERSIAN_DIGITS.indexOf(ch);
    if (pIdx >= 0) {
      out += String(pIdx);
      continue;
    }
    const aIdx = ARABIC_DIGITS.indexOf(ch);
    if (aIdx >= 0) {
      out += String(aIdx);
      continue;
    }
    out += ch;
  }
  return out;
};

const pad2 = (n: number): string => String(n).padStart(2, "0");

// Standard Borkowski/jalaali-js conversion
const div = (a: number, b: number) => Math.trunc(a / b);
const mod = (a: number, b: number) => a - Math.trunc(a / b) * b;

const JALALI_BREAKS = [
  -61, 9, 38, 199, 426, 686, 756, 818, 1111, 1181, 1210, 1635, 2060, 2097,
  2192, 2262, 2324, 2394, 2456, 3178,
];

function jalCal(jy: number) {
  const bl = JALALI_BREAKS.length;
  const gy = jy + 621;
  let leapJ = -14;
  let jp = JALALI_BREAKS[0];
  let jump = 0;
  for (let i = 1; i < bl; i++) {
    const jm = JALALI_BREAKS[i];
    jump = jm - jp;
    if (jy < jm) break;
    leapJ = leapJ + div(jump, 33) * 8 + div(mod(jump, 33), 4);
    jp = jm;
  }
  let n = jy - jp;
  leapJ = leapJ + div(n, 33) * 8 + div(mod(n, 33) + 3, 4);
  if (mod(jump, 33) === 4 && jump - n === 4) leapJ += 1;
  const leapG = div(gy, 4) - div((div(gy, 100) + 1) * 3, 4) - 150;
  const march = 20 + leapJ - leapG;
  return { gy, march };
}

function g2d(gy: number, gm: number, gd: number): number {
  let d =
    div((gy + div(gm - 8, 6) + 100100) * 1461, 4) +
    div(153 * mod(gm + 9, 12) + 2, 5) +
    gd -
    34840408;
  d = d - div(div(gy + 100100 + div(gm - 8, 6), 100) * 3, 4) + 752;
  return d;
}

function d2g(jdn: number): { gy: number; gm: number; gd: number } {
  let j = 4 * jdn + 139361631;
  j = j + div(div(4 * jdn + 183187720, 146097) * 3, 4) * 4 - 3908;
  const i = div(mod(j, 1461), 4) * 5 + 308;
  const gd = div(mod(i, 153), 5) + 1;
  const gm = mod(div(i, 153), 12) + 1;
  const gy = div(j, 1461) - 100100 + div(8 - gm, 6);
  return { gy, gm, gd };
}

function j2d(jy: number, jm: number, jd: number): number {
  const r = jalCal(jy);
  return g2d(r.gy, 3, r.march) + (jm - 1) * 31 - div(jm, 7) * (jm - 7) + jd - 1;
}

function jalaliToGregorianIso(jy: number, jm: number, jd: number): string | null {
  if (jy < 1300 || jy > 1550 || jm < 1 || jm > 12 || jd < 1 || jd > 31) return null;
  const { gy, gm, gd } = d2g(j2d(jy, jm, jd));
  return `${gy}-${pad2(gm)}-${pad2(gd)}`;
}

function gregorianToJalaliIso(gy: number, gm: number, gd: number): string | null {
  if (gy < 1900 || gy > 2200 || gm < 1 || gm > 12 || gd < 1 || gd > 31) return null;
  const jdn = g2d(gy, gm, gd);
  let jy = gy - 621;
  let r = jalCal(jy);
  let jdn1f = g2d(r.gy, 3, r.march);
  let k = jdn - jdn1f;
  if (k >= 0) {
    if (k <= 185) {
      const jm = 1 + div(k, 31);
      const jd = mod(k, 31) + 1;
      return `${jy}-${pad2(jm)}-${pad2(jd)}`;
    }
    k -= 186;
  } else {
    jy -= 1;
    k += 179;
    if (r.march === 21) {
      // approx fallback via leap check
      const rPrev = jalCal(jy);
      const nextDiff = jdn - g2d(rPrev.gy, 3, rPrev.march);
      if (nextDiff >= 0) {
        k = nextDiff;
        if (k <= 185) {
          return `${jy}-${pad2(1 + div(k, 31))}-${pad2(mod(k, 31) + 1)}`;
        }
        k -= 186;
      }
    }
  }
  // Exact recompute with corrected year
  const exactStart = g2d(jalCal(jy).gy, 3, jalCal(jy).march);
  const diff = jdn - exactStart;
  if (diff < 0) {
    jy -= 1;
    const prevStart = g2d(jalCal(jy).gy, 3, jalCal(jy).march);
    const d2 = jdn - prevStart;
    if (d2 <= 185) return `${jy}-${pad2(1 + div(d2, 31))}-${pad2(mod(d2, 31) + 1)}`;
    const rem = d2 - 186;
    return `${jy}-${pad2(7 + div(rem, 30))}-${pad2(mod(rem, 30) + 1)}`;
  }
  if (diff <= 185) return `${jy}-${pad2(1 + div(diff, 31))}-${pad2(mod(diff, 31) + 1)}`;
  const rem = diff - 186;
  return `${jy}-${pad2(7 + div(rem, 30))}-${pad2(mod(rem, 30) + 1)}`;
}

/**
 * Normalizes any Jalali or Gregorian date string into a canonical Gregorian YYYY-MM-DD key
 * and also Jalali YYYY-MM-DD key for accurate range filtering across mixed MySQL columns.
 */
function parseFlexibleDateKey(raw: unknown): { gregorian: string; jalali: string } | null {
  if (raw === null || raw === undefined) return null;
  if (raw instanceof Date && !Number.isNaN(raw.getTime())) {
    const parts = new Intl.DateTimeFormat("en-CA", {
      timeZone: "Asia/Tehran",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).formatToParts(raw);
    const gy = Number(parts.find((p) => p.type === "year")?.value || 0);
    const gm = Number(parts.find((p) => p.type === "month")?.value || 0);
    const gd = Number(parts.find((p) => p.type === "day")?.value || 0);
    if (!gy || !gm || !gd) return null;
    const g = `${gy}-${pad2(gm)}-${pad2(gd)}`;
    const j = gregorianToJalaliIso(gy, gm, gd) || g;
    return { gregorian: g, jalali: j };
  }

  const s = toAsciiDigits(raw).trim();
  if (!s) return null;

  const match = s.match(/(\d{4})[\/\-](\d{1,2})[\/\-](\d{1,2})/);
  if (match) {
    const y = Number(match[1]);
    const m = Number(match[2]);
    const d = Number(match[3]);
    if (y >= 1300 && y <= 1550) {
      const g = jalaliToGregorianIso(y, m, d);
      if (!g) return null;
      return { gregorian: g, jalali: `${y}-${pad2(m)}-${pad2(d)}` };
    }
    if (y >= 1900 && y <= 2200) {
      // If string contains Z or timezone offset, convert accurately via Asia/Tehran
      if (/[T ]\d{2}:\d{2}.*(Z|[+\-]\d{2}:?\d{2})$/i.test(s)) {
        const dt = new Date(s);
        if (!Number.isNaN(dt.getTime())) return parseFlexibleDateKey(dt);
      }
      const g = `${y}-${pad2(m)}-${pad2(d)}`;
      const j = gregorianToJalaliIso(y, m, d) || g;
      return { gregorian: g, jalali: j };
    }
  }

  // Fallback for ISO/RFC timestamps
  const dt = new Date(s);
  if (!Number.isNaN(dt.getTime())) {
    return parseFlexibleDateKey(dt);
  }
  return null;
}

function normalizeQueryDateBound(raw: unknown): { gregorian: string; jalali: string } | null {
  const s = toAsciiDigits(raw).trim();
  if (!s) return null;
  return parseFlexibleDateKey(s);
}

function inDateRange(
  parsed: { gregorian: string; jalali: string } | null,
  fromG: string | null,
  toG: string | null
): boolean {
  if (!fromG && !toG) return true;
  if (!parsed) return false;
  if (fromG && parsed.gregorian < fromG) return false;
  if (toG && parsed.gregorian > toG) return false;
  return true;
}

function parseMinutesFromTimeStr(raw: unknown): number {
  const s = toAsciiDigits(raw).trim();
  if (!s) return 0;
  const neg = s.startsWith("-");
  const clean = s.replace(/^[+\-\s]+/, "");
  const hm = clean.match(/^(\d{1,3}):(\d{1,2})(?::(\d{1,2}))?$/);
  if (hm) {
    const mins = Number(hm[1]) * 60 + Number(hm[2]) + (hm[3] ? Number(hm[3]) / 60 : 0);
    return neg ? -mins : mins;
  }
  const num = Number(clean);
  if (Number.isFinite(num)) return neg ? -num : num;
  return 0;
}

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

const CATEGORY_FA: Record<string, string> = {
  ANBAR: "فروش انبار",
  AZAD: "فروش آزاد",
  HAVALEH: "حواله",
  LEASING: "لیزینگ",
  REGISTRATION: "ثبت‌نام",
};

const detectOrderCategory = (order: Record<string, any>): string => {
  const summary = `${order.conditionSummary || ""} ${order.userNotes || ""} ${order.saleType || ""}`.toLowerCase();
  if (summary.includes("لیزینگ") || summary.includes("leasing")) return "LEASING";
  if (summary.includes("حواله")) return "HAVALEH";
  if (summary.includes("ثبت‌نام") || summary.includes("ثبت نام")) return "REGISTRATION";
  if (order.sellerType === "COMPANY_WAREHOUSE" || summary.includes("انبار")) return "ANBAR";
  return "AZAD";
};

const classifyRequestStatus = (raw: unknown): "approved" | "rejected" | "pending" => {
  const s = String(raw ?? "").toLowerCase().trim();
  if (
    s.includes("تایید") ||
    s.includes("تأیید") ||
    s.includes("approved") ||
    s.includes("accepted") ||
    s.includes("پرداخت")
  ) {
    return "approved";
  }
  if (s.includes("رد") || s.includes("rejected") || s.includes("لغو") || s.includes("cancel")) {
    return "rejected";
  }
  return "pending";
};

interface ResolvedStaffIdentity {
  id: number;
  username: string;
  fullName: string;
  department: string;
  positionTitle: string;
  mobile: string;
  isAdmin: boolean;
  permissionLevel: number;
  aliases: Set<string>;
}

const cleanToken = (v: unknown): string => normalizeFaName(String(v ?? ""));

function buildStaffMatcher(staff: ResolvedStaffIdentity[]) {
  const aliasToUsername = new Map<string, string>();
  const staffByUsername = new Map<string, ResolvedStaffIdentity>();

  for (const s of staff) {
    staffByUsername.set(s.username.toLowerCase(), s);
    for (const a of s.aliases) {
      if (a && a.length >= 2) {
        if (!aliasToUsername.has(a)) aliasToUsername.set(a, s.username);
      }
    }
  }

  const resolve = (raw: unknown): string | null => {
    const key = cleanToken(raw);
    if (!key || key === "null" || key === "undefined" || key === "unknown" || key === "anonymous" || key === "نامشخص") {
      return null;
    }
    const exact = aliasToUsername.get(key);
    if (exact) return exact;

    // Numeric / partial extension matching (e.g. "201 - علی" or "ext 201")
    const numMatch = key.match(/\b(\d{2,5})\b/);
    if (numMatch) {
      const extHit = aliasToUsername.get(numMatch[1]);
      if (extHit) return extHit;
    }

    // Safe substring check for full Persian names (>= 4 chars)
    if (key.length >= 4) {
      for (const s of staff) {
        const fn = cleanToken(s.fullName);
        if (fn && fn.length >= 4 && (key === fn || key.includes(fn) || (fn.includes(key) && key.length >= 5))) {
          return s.username;
        }
      }
    }
    return null;
  };

  return { resolve, staffByUsername };
}

// Safely check if table exists before querying so missing optional tables never crash the report
async function safeLoadRows(
  db: Pool,
  resolveActualTableName: (db: Pool, name: string) => Promise<string>,
  requestedTable: string,
  queryBuilder: (actualTable: string) => { sql: string; params?: any[] }
): Promise<{ rows: RowDataPacket[]; actualTable: string | null }> {
  try {
    const actualTable = await resolveActualTableName(db, requestedTable);
    if (!actualTable) return { rows: [], actualTable: null };
    const { sql, params } = queryBuilder(actualTable);
    const [rows] = await db.execute<RowDataPacket[]>(sql, params || []);
    return { rows: Array.isArray(rows) ? rows : [], actualTable };
  } catch {
    return { rows: [], actualTable: null };
  }
}

export interface StaffOverviewRow {
  username: string;
  fullName: string;
  department: string;
  positionTitle: string;
  mobile: string;
  calls: {
    total: number;
    answered: number;
    unanswered: number;
    inbound: number;
    outbound: number;
    talkSeconds: number;
    talkMinutes: number;
    avgTalkSeconds: number;
    lastCallAt: string | null;
  };
  meetings: {
    total: number;
    byStage: Record<string, number>;
  };
  crm: {
    journalsCount: number;
    leadsAssigned: number;
    leadsEdited: number;
  };
  activity: {
    logsCount: number;
    totalMinutes: number;
    totalHours: number;
    tasksCount: number;
    completedTasksCount: number;
    sections: Array<{ name: string; minutes: number; count: number }>;
  };
  attendance: {
    hasTimesheet: boolean;
    workDaysCount: number;
    leaveDaysCount: number;
    workMinutes: number;
    dutyMinutes: number;
    overtimeMinutes: number;
    deficitMinutes: number;
    morningDelayMinutes: number;
    unauthorizedDelayMinutes: number;
  };
  requests: {
    leaveCount: number;
    leaveApproved: number;
    leavePending: number;
    leaveRejected: number;
    leaveHours: number;
    overtimeCount: number;
    overtimeHours: number;
    overtimeApproved: number;
    overtimePending: number;
    advanceCount: number;
    advanceAmount: number;
    advanceApproved: number;
    advancePending: number;
  };
  sales: {
    dealsCount: number;
    ordersCount: number;
    salesVolume: number;
    byCategory: Record<string, { label: string; count: number; volume: number; grossProfit?: number; commission?: number }>;
    grossProfit?: number;
    dailyProfitLoss?: number;
    commissionTotal?: number;
    avgProfitPerDeal?: number;
  };
  lastActiveAt: string | null;
}

export const mountStaffAnalyticsRoutes = (
  router: express.Router,
  deps: StaffAnalyticsDeps
): void => {
  const {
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
  } = deps;

  /**
   * Resolves caller permissions for Staff Analytics.
   * Only GENERAL_MANAGER sees profitability, gross profit, and commission numbers.
   * Team overview requires full access, management/sales-manager/hr/accounting role, or `reports:view`.
   */
  const resolveMonitoringAccess = async (req: express.Request) => {
    const session = (req as any).session as CommissionActor | undefined;
    if (!session) {
      return { allowed: false, isGeneralManager: false, canViewAll: false, username: "", tier: "STAFF" as const };
    }

    const [profile, commAccess] = await Promise.all([
      loadUserPermissionProfile(
        session.username,
        Boolean(session.isAdmin),
        Number(session.permissionLevel || 4)
      ),
      resolveCommissionAccessForSession(
        { getPool, loadUserPermissionProfile },
        session
      ),
    ]);

    const roleId = String(profile.roleId || "").toLowerCase();
    const roleTitle = String(profile.roleTitle || "").toLowerCase();
    const perms = profile.permissions || {};
    const hasReportsView = Boolean(
      (Array.isArray(perms.reports) && perms.reports.includes("view")) ||
        perms?.reports?.view === true ||
        (Array.isArray(perms["activity-management"]) && perms["activity-management"].includes("view"))
    );
    const isHrOrManager =
      commAccess.tier === "GENERAL_MANAGER" ||
      commAccess.tier === "SALES_MANAGER" ||
      commAccess.tier === "ACCOUNTING" ||
      profile.userLevel >= 6 ||
      roleId.includes("hr") ||
      roleTitle.includes("منابع انسانی") ||
      roleTitle.includes("مدیر") ||
      roleTitle.includes("سرپرست");

    return {
      allowed: Boolean(commAccess.canViewAmounts || isHrOrManager || hasReportsView),
      isGeneralManager: Boolean(commAccess.canViewAmounts),
      canViewAll: Boolean(commAccess.canViewAmounts || isHrOrManager || hasReportsView),
      username: session.username,
      tier: commAccess.tier,
    };
  };

  /** Loads canonical staff identities with cross-table aliases (org chart, responder aliases, commission links). */
  const loadStaffIdentities = async (db: Pool): Promise<ResolvedStaffIdentity[]> => {
    const [usersRes, orgRes, aliasRes, commLinkRes] = await Promise.all([
      safeLoadRows(db, resolveActualTableName, "users_auth", (t) => ({
        sql: `SELECT id, username, full_name, isAdmin, permission_level, mobile FROM \`${t}\` ORDER BY id ASC LIMIT 500`,
      })),
      safeLoadRows(db, resolveActualTableName, "org_chart_nodes", (t) => ({
        sql: `SELECT username, department, position_title, payload_json FROM \`${t}\` LIMIT 500`,
      })),
      safeLoadRows(db, resolveActualTableName, "crm_responder_aliases", (t) => ({
        sql: `SELECT alias_key, display_name, payload_json FROM \`${t}\` LIMIT 500`,
      })),
      safeLoadRows(db, resolveActualTableName, "commission_staff_links", (t) => ({
        sql: `SELECT user_id, username, personnel_name FROM \`${t}\` LIMIT 500`,
      })),
    ]);

    const byUsername = new Map<string, ResolvedStaffIdentity>();
    const orgByUser = new Map<string, { department: string; positionTitle: string }>();

    for (const o of orgRes.rows) {
      const u = String(o.username || "").trim().toLowerCase();
      if (!u) continue;
      const p = safeJsonParse(o.payload_json, {});
      orgByUser.set(u, {
        department: String(o.department || p?.department || "").trim(),
        positionTitle: String(o.position_title || p?.positionTitle || "").trim(),
      });
    }

    for (const u of usersRes.rows) {
      const username = String(u.username || "").trim();
      if (!username) continue;
      const lower = username.toLowerCase();
      const fullName = String(u.full_name || username).trim();
      const org = orgByUser.get(lower);
      const aliases = new Set<string>();
      aliases.add(cleanToken(username));
      aliases.add(cleanToken(fullName));
      if (u.mobile) {
        const mDigits = toAsciiDigits(u.mobile).replace(/\D/g, "");
        if (mDigits.length >= 10) aliases.add(mDigits.slice(-10));
      }
      byUsername.set(lower, {
        id: Number(u.id || 0),
        username,
        fullName,
        department: org?.department || "عمومی",
        positionTitle: org?.positionTitle || (Number(u.isAdmin) === 1 ? "مدیریت" : "پرسنل"),
        mobile: String(u.mobile || ""),
        isAdmin: Number(u.isAdmin || 0) === 1,
        permissionLevel: Number(u.permission_level ?? 4),
        aliases,
      });
    }

    // Link VoIP responder aliases (alias_key -> display_name) to matching staff members
    for (const a of aliasRes.rows) {
      const aliasKey = cleanToken(a.alias_key);
      const displayName = cleanToken(a.display_name);
      const payload = safeJsonParse(a.payload_json, {});
      const linkedUser = String(payload?.username || "").trim().toLowerCase();

      if (linkedUser && byUsername.has(linkedUser)) {
        if (aliasKey) byUsername.get(linkedUser)!.aliases.add(aliasKey);
        if (displayName) byUsername.get(linkedUser)!.aliases.add(displayName);
        continue;
      }
      if (!displayName && !aliasKey) continue;
      for (const s of byUsername.values()) {
        if (
          (displayName && (s.aliases.has(displayName) || cleanToken(s.fullName).includes(displayName) || displayName.includes(cleanToken(s.fullName)))) ||
          (aliasKey && s.aliases.has(aliasKey))
        ) {
          if (aliasKey) s.aliases.add(aliasKey);
          if (displayName) s.aliases.add(displayName);
        }
      }
    }

    // Link commission_staff_links (personnel_name -> username)
    for (const cl of commLinkRes.rows) {
      const uLower = String(cl.username || "").trim().toLowerCase();
      const pName = cleanToken(cl.personnel_name);
      if (uLower && byUsername.has(uLower) && pName) {
        byUsername.get(uLower)!.aliases.add(pName);
      } else if (cl.user_id && pName) {
        for (const s of byUsername.values()) {
          if (s.id === Number(cl.user_id)) s.aliases.add(pName);
        }
      }
    }

    return Array.from(byUsername.values());
  };

  /** Computes team-wide staff analytics dataset with optional date range filtering. */
  const computeTeamDataset = async (
    dateFromRaw: string,
    dateToRaw: string,
    includeProfit: boolean,
    bypassCache: boolean
  ) => {
    const fromBound = normalizeQueryDateBound(dateFromRaw);
    const toBound = normalizeQueryDateBound(dateToRaw);
    const fromG = fromBound?.gregorian || null;
    const toG = toBound?.gregorian || null;

    const cacheKey = `staff_analytics_${fromG || "all"}_${toG || "all"}_${includeProfit ? "gm" : "std"}`;

    return getCachedReport(cacheKey, 30_000, bypassCache, async () => {
      const db = getPool();
      const staffList = await loadStaffIdentities(db);
      const { resolve: resolveStaff } = buildStaffMatcher(staffList);

      const rowsMap = new Map<string, StaffOverviewRow>();
      for (const s of staffList) {
        rowsMap.set(s.username, {
          username: s.username,
          fullName: s.fullName,
          department: s.department,
          positionTitle: s.positionTitle,
          mobile: s.mobile,
          calls: {
            total: 0,
            answered: 0,
            unanswered: 0,
            inbound: 0,
            outbound: 0,
            talkSeconds: 0,
            talkMinutes: 0,
            avgTalkSeconds: 0,
            lastCallAt: null,
          },
          meetings: { total: 0, byStage: {} },
          crm: { journalsCount: 0, leadsAssigned: 0, leadsEdited: 0 },
          activity: {
            logsCount: 0,
            totalMinutes: 0,
            totalHours: 0,
            tasksCount: 0,
            completedTasksCount: 0,
            sections: [],
          },
          attendance: {
            hasTimesheet: false,
            workDaysCount: 0,
            leaveDaysCount: 0,
            workMinutes: 0,
            dutyMinutes: 0,
            overtimeMinutes: 0,
            deficitMinutes: 0,
            morningDelayMinutes: 0,
            unauthorizedDelayMinutes: 0,
          },
          requests: {
            leaveCount: 0,
            leaveApproved: 0,
            leavePending: 0,
            leaveRejected: 0,
            leaveHours: 0,
            overtimeCount: 0,
            overtimeHours: 0,
            overtimeApproved: 0,
            overtimePending: 0,
            advanceCount: 0,
            advanceAmount: 0,
            advanceApproved: 0,
            advancePending: 0,
          },
          sales: {
            dealsCount: 0,
            ordersCount: 0,
            salesVolume: 0,
            byCategory: {},
            ...(includeProfit
              ? { grossProfit: 0, dailyProfitLoss: 0, commissionTotal: 0, avgProfitPerDeal: 0 }
              : {}),
          },
          lastActiveAt: null,
        });
      }

      const sectionMinutesMap = new Map<string, Map<string, { minutes: number; count: number }>>();
      const touchLastActive = (row: StaffOverviewRow, candidateDate: string | null) => {
        if (!candidateDate) return;
        if (!row.lastActiveAt || candidateDate > row.lastActiveAt) {
          row.lastActiveAt = candidateDate;
        }
      };

      const ensureSectionEntry = (username: string, sectionName: string, minutes: number) => {
        const cleanSec = String(sectionName || "سایر").trim().slice(0, 80) || "سایر";
        if (!sectionMinutesMap.has(username)) sectionMinutesMap.set(username, new Map());
        const m = sectionMinutesMap.get(username)!;
        const cur = m.get(cleanSec) || { minutes: 0, count: 0 };
        cur.minutes += Math.max(0, Math.round(minutes));
        cur.count += 1;
        m.set(cleanSec, cur);
      };

      // ---- 1. VoIP Calls (crm_call_logs) ----
      try {
        const callTable = await resolveActualTableName(db, "crm_call_logs");
        const cols = await getTableColumns(callTable);
        const colTypes = await getTableColumnTypes(callTable);
        const opCol = findColumnCI(cols, ["operator", "callerNumber", "caller", "src"]);
        const destCol = findColumnCI(cols, ["destination", "calleeNumber", "callee", "dst", "agent", "extension"]);
        const dirCol = findColumnCI(cols, ["direction", "callType", "call_type", "type"]);
        const timeCol = findColumnCI(cols, ["callTime", "call_time", "created_at", "createdAt", "timestamp", "date", "callDate"]);
        const durCol = findColumnCI(cols, ["callDuration", "call_duration", "duration", "billsec", "talkTime", "talk_time"]);
        const causeCol = findColumnCI(cols, ["disconnectionCause", "disconnection_cause", "disposition", "status"]);

        const timeExpr = timeCol ? buildSqlTimestampExpr(timeCol, colTypes.get(timeCol)) : null;
        const durExpr = durCol ? buildSqlNumberExpr(durCol, colTypes.get(durCol)) : "0";
        const isAnsweredExpr = causeCol
          ? `(${durExpr} > 0 OR UPPER(COALESCE(\`${causeCol}\`, '')) = 'NORMAL_CLEARING')`
          : durCol
            ? `(${durExpr} > 0)`
            : "1 = 1";
        const isOutboundExpr = dirCol ? `LOWER(COALESCE(\`${dirCol}\`, '')) LIKE '%out%'` : "0 = 1";
        const agentExpr =
          opCol && destCol && dirCol
            ? `CASE WHEN LOWER(COALESCE(\`${dirCol}\`, '')) LIKE '%out%' THEN COALESCE(NULLIF(TRIM(\`${opCol}\`), ''), NULLIF(TRIM(\`${destCol}\`), '')) ELSE COALESCE(NULLIF(TRIM(\`${destCol}\`), ''), NULLIF(TRIM(\`${opCol}\`), '')) END`
            : destCol
              ? `NULLIF(TRIM(\`${destCol}\`), '')`
              : opCol
                ? `NULLIF(TRIM(\`${opCol}\`), '')`
                : "NULL";

        const whereParts: string[] = [];
        const params: any[] = [];
        if (timeExpr && fromG) {
          whereParts.push(`${timeExpr} >= ?`);
          params.push(`${fromG} 00:00:00`);
        }
        if (timeExpr && toG) {
          whereParts.push(`${timeExpr} <= ?`);
          params.push(`${toG} 23:59:59`);
        }
        const whereSql = whereParts.length ? `WHERE ${whereParts.join(" AND ")}` : "";

        const [callAgg] = await db.execute<RowDataPacket[]>(
          `SELECT
            ${agentExpr} AS agent_name,
            COUNT(*) AS total_calls,
            SUM(CASE WHEN ${isAnsweredExpr} THEN 1 ELSE 0 END) AS answered_count,
            SUM(CASE WHEN NOT (${isAnsweredExpr}) THEN 1 ELSE 0 END) AS unanswered_count,
            SUM(CASE WHEN NOT (${isOutboundExpr}) THEN 1 ELSE 0 END) AS inbound_count,
            SUM(CASE WHEN ${isOutboundExpr} THEN 1 ELSE 0 END) AS outbound_count,
            SUM(CASE WHEN ${isAnsweredExpr} THEN ${durExpr} ELSE 0 END) AS total_talk_sec,
            MAX(${timeExpr || "NULL"}) AS last_call_at
          FROM \`${callTable}\`
          ${whereSql}
          GROUP BY agent_name
          LIMIT 250`,
          params
        );

        for (const r of callAgg) {
          const matchedUser = resolveStaff(r.agent_name);
          if (!matchedUser) continue;
          const row = rowsMap.get(matchedUser);
          if (!row) continue;
          row.calls.total += Number(r.total_calls || 0);
          row.calls.answered += Number(r.answered_count || 0);
          row.calls.unanswered += Number(r.unanswered_count || 0);
          row.calls.inbound += Number(r.inbound_count || 0);
          row.calls.outbound += Number(r.outbound_count || 0);
          row.calls.talkSeconds += Math.max(0, Math.round(Number(r.total_talk_sec || 0)));
          const lastAt = r.last_call_at ? String(r.last_call_at) : null;
          if (lastAt && (!row.calls.lastCallAt || lastAt > row.calls.lastCallAt)) {
            row.calls.lastCallAt = lastAt;
          }
          const parsedLast = parseFlexibleDateKey(lastAt);
          if (parsedLast) touchLastActive(row, parsedLast.gregorian);
          if (Number(r.answered_count || 0) > 0) {
            ensureSectionEntry(
              matchedUser,
              "پاسخگویی تلفنی (VoIP)",
              Math.round(Number(r.total_talk_sec || 0) / 60)
            );
          }
        }
      } catch {
        // Call logs optional
      }

      // ---- 2. In-Person Meetings (crm_meetings) ----
      const meetingsRes = await safeLoadRows(db, resolveActualTableName, "crm_meetings", (t) => ({
        sql: `SELECT * FROM \`${t}\` ORDER BY id DESC LIMIT 5000`,
      }));
      for (const m of meetingsRes.rows) {
        const dt = parseFlexibleDateKey(m.meeting_date || m.meetingDate || m.created_at || m.createdAt);
        if (!inDateRange(dt, fromG, toG)) continue;
        const matchedUser =
          resolveStaff(m.agent_name) ||
          resolveStaff(m.created_by) ||
          resolveStaff(m.created_by_name);
        if (!matchedUser) continue;
        const row = rowsMap.get(matchedUser);
        if (!row) continue;
        row.meetings.total += 1;
        const stage = String(m.meeting_stage || m.stage || m.status || "برنامه‌ریزی شده").trim() || "سایر";
        row.meetings.byStage[stage] = (row.meetings.byStage[stage] || 0) + 1;
        if (dt) touchLastActive(row, dt.gregorian);
        ensureSectionEntry(matchedUser, "ملاقات حضوری CRM", 30);
      }

      // ---- 3. CRM Reports / Journals (customerjournal) ----
      const journalsRes = await safeLoadRows(db, resolveActualTableName, "customerjournal", (t) => ({
        sql: `SELECT * FROM \`${t}\` ORDER BY id DESC LIMIT 10000`,
      }));
      for (const j of journalsRes.rows) {
        const dt = parseFlexibleDateKey(j.createdAt || j.created_at);
        if (!inDateRange(dt, fromG, toG)) continue;
        const matchedUser =
          resolveStaff(j.author) ||
          resolveStaff(j.created_by) ||
          resolveStaff(j.created_by_name);
        if (!matchedUser) continue;
        const row = rowsMap.get(matchedUser);
        if (!row) continue;
        row.crm.journalsCount += 1;
        if (dt) touchLastActive(row, dt.gregorian);
        ensureSectionEntry(matchedUser, "گزارش و پیگیری CRM", 10);
      }

      // ---- 4. CRM Leads Assigned / Edited (contacts) ----
      try {
        const contactsTable = await resolveActualTableName(db, "contacts");
        const cCols = await getTableColumns(contactsTable);
        const crmPersonCol = findColumnCI(cCols, ["crmPerson", "crm_person"]);
        const lastEditedCol = findColumnCI(cCols, ["lastEditedBy", "last_edited_by", "updated_by_name"]);
        const dateCol = findColumnCI(cCols, ["crmDate", "updatedAt", "updated_at", "RegisterTime", "createdAt"]);
        if (crmPersonCol || lastEditedCol) {
          const selectCols = [
            crmPersonCol ? `\`${crmPersonCol}\` AS crm_person` : "NULL AS crm_person",
            lastEditedCol ? `\`${lastEditedCol}\` AS last_edited` : "NULL AS last_edited",
            dateCol ? `\`${dateCol}\` AS lead_date` : "NULL AS lead_date",
          ].join(", ");
          const [leadRows] = await db.execute<RowDataPacket[]>(
            `SELECT ${selectCols} FROM \`${contactsTable}\` ORDER BY id DESC LIMIT 10000`
          );
          for (const l of leadRows) {
            const dt = parseFlexibleDateKey(l.lead_date);
            if (!inDateRange(dt, fromG, toG)) continue;
            const assignedUser = resolveStaff(l.crm_person);
            if (assignedUser && rowsMap.has(assignedUser)) {
              rowsMap.get(assignedUser)!.crm.leadsAssigned += 1;
              if (dt) touchLastActive(rowsMap.get(assignedUser)!, dt.gregorian);
            }
            const editedUser = resolveStaff(l.last_edited);
            if (editedUser && rowsMap.has(editedUser)) {
              rowsMap.get(editedUser)!.crm.leadsEdited += 1;
              if (dt) touchLastActive(rowsMap.get(editedUser)!, dt.gregorian);
            }
          }
        }
      } catch {
        // contacts optional
      }

      // ---- 5. Activity Management Logs & Tasks ----
      const [actLogsRes, actTasksRes] = await Promise.all([
        safeLoadRows(db, resolveActualTableName, "activity_logs", (t) => ({
          sql: `SELECT username, date_jalali, duration_minutes, payload_json FROM \`${t}\` LIMIT 10000`,
        })),
        safeLoadRows(db, resolveActualTableName, "activity_tasks", (t) => ({
          sql: `SELECT assignee_username, status, payload_json FROM \`${t}\` LIMIT 5000`,
        })),
      ]);

      for (const l of actLogsRes.rows) {
        const p = safeJsonParse(l.payload_json, {});
        const dt = parseFlexibleDateKey(l.date_jalali || p?.dateJalali || p?.date || p?.createdAt);
        if (!inDateRange(dt, fromG, toG)) continue;
        const matchedUser =
          resolveStaff(l.username) ||
          resolveStaff(p?.username) ||
          resolveStaff(p?.fullName);
        if (!matchedUser || !rowsMap.has(matchedUser)) continue;
        const row = rowsMap.get(matchedUser)!;
        const mins = Math.max(0, Number(l.duration_minutes ?? p?.durationMinutes ?? 0));
        row.activity.logsCount += 1;
        row.activity.totalMinutes += mins;
        const sectionLabel = String(
          p?.categoryTitle || p?.department || p?.activityType || p?.title || "فعالیت عمومی"
        ).trim();
        ensureSectionEntry(matchedUser, sectionLabel, mins);
        if (dt) touchLastActive(row, dt.gregorian);
      }

      for (const t of actTasksRes.rows) {
        const p = safeJsonParse(t.payload_json, {});
        const dt = parseFlexibleDateKey(p?.dueDate || p?.createdAt || p?.dateJalali);
        if (fromG && toG && dt && !inDateRange(dt, fromG, toG)) continue;
        const matchedUser = resolveStaff(t.assignee_username) || resolveStaff(p?.assigneeName);
        if (!matchedUser || !rowsMap.has(matchedUser)) continue;
        const row = rowsMap.get(matchedUser)!;
        row.activity.tasksCount += 1;
        const status = String(t.status || p?.status || "").toUpperCase();
        if (status === "DONE" || status === "COMPLETED" || status.includes("انجام")) {
          row.activity.completedTasksCount += 1;
        }
      }

      // ---- 6. Attendance / Timesheets (employee_timesheets) ----
      const sheetsRes = await safeLoadRows(db, resolveActualTableName, "employee_timesheets", (t) => ({
        sql: `SELECT employee_name, employee_code, start_date, end_date, summary FROM \`${t}\` ORDER BY id DESC LIMIT 1000`,
      }));
      for (const sh of sheetsRes.rows) {
        const startDt = parseFlexibleDateKey(sh.start_date);
        const endDt = parseFlexibleDateKey(sh.end_date);
        // Include sheet if it overlaps requested range
        if (fromG && endDt && endDt.gregorian < fromG) continue;
        if (toG && startDt && startDt.gregorian > toG) continue;

        const matchedUser = resolveStaff(sh.employee_name) || resolveStaff(sh.employee_code);
        if (!matchedUser || !rowsMap.has(matchedUser)) continue;
        const row = rowsMap.get(matchedUser)!;
        const sum = safeJsonParse(sh.summary, {});
        if (!sum || typeof sum !== "object") continue;

        row.attendance.hasTimesheet = true;
        row.attendance.workDaysCount += Number(sum.workDaysCount || 0);
        row.attendance.leaveDaysCount += Number(sum.leaveDaysCount || 0);
        row.attendance.workMinutes += Math.round(parseMinutesFromTimeStr(sum.totalFinalWorkTime));
        row.attendance.dutyMinutes += Math.round(parseMinutesFromTimeStr(sum.totalDuty));
        row.attendance.overtimeMinutes += Math.round(parseMinutesFromTimeStr(sum.totalOvertime));
        row.attendance.deficitMinutes += Math.round(parseMinutesFromTimeStr(sum.totalDeficit));
        row.attendance.morningDelayMinutes += Math.round(parseMinutesFromTimeStr(sum.totalMorningDelay));
        row.attendance.unauthorizedDelayMinutes += Math.round(parseMinutesFromTimeStr(sum.totalUnauthorizedDelay));
      }

      // ---- 7. HR Requests: Leave, Overtime, Salary Advance ----
      const [leavesRes, overtimeRes, advanceRes] = await Promise.all([
        safeLoadRows(db, resolveActualTableName, "requests", (t) => ({
          sql: `SELECT * FROM \`${t}\` ORDER BY id DESC LIMIT 5000`,
        })),
        safeLoadRows(db, resolveActualTableName, "OverTime", (t) => ({
          sql: `SELECT * FROM \`${t}\` ORDER BY id DESC LIMIT 5000`,
        })),
        safeLoadRows(db, resolveActualTableName, "SalaryAdvance", (t) => ({
          sql: `SELECT * FROM \`${t}\` ORDER BY id DESC LIMIT 5000`,
        })),
      ]);

      for (const lv of leavesRes.rows) {
        const dt = parseFlexibleDateKey(lv.startDate || lv.created_at || lv.createdAt);
        if (!inDateRange(dt, fromG, toG)) continue;
        const matchedUser =
          resolveStaff(lv.requesterName) ||
          resolveStaff(lv.created_by) ||
          resolveStaff(lv.created_by_name);
        if (!matchedUser || !rowsMap.has(matchedUser)) continue;
        const row = rowsMap.get(matchedUser)!;
        row.requests.leaveCount += 1;
        row.requests.leaveHours += Math.max(0, Number(lv.hours || 0));
        const st = classifyRequestStatus(lv.status);
        if (st === "approved") row.requests.leaveApproved += 1;
        else if (st === "rejected") row.requests.leaveRejected += 1;
        else row.requests.leavePending += 1;
      }

      for (const ot of overtimeRes.rows) {
        const dt = parseFlexibleDateKey(ot.date || ot.created_at || ot.createdAt);
        if (!inDateRange(dt, fromG, toG)) continue;
        const matchedUser =
          resolveStaff(ot.requesterName) ||
          resolveStaff(ot.created_by) ||
          resolveStaff(ot.created_by_name);
        if (!matchedUser || !rowsMap.has(matchedUser)) continue;
        const row = rowsMap.get(matchedUser)!;
        row.requests.overtimeCount += 1;
        row.requests.overtimeHours += Math.max(0, Number(ot.hours || 0));
        const st = classifyRequestStatus(ot.status);
        if (st === "approved") row.requests.overtimeApproved += 1;
        else if (st === "pending") row.requests.overtimePending += 1;
      }

      for (const adv of advanceRes.rows) {
        const dt = parseFlexibleDateKey(adv.targetDate || adv.created_at || adv.createdAt);
        if (!inDateRange(dt, fromG, toG)) continue;
        const matchedUser =
          resolveStaff(adv.requesterName) ||
          resolveStaff(adv.created_by) ||
          resolveStaff(adv.created_by_name);
        if (!matchedUser || !rowsMap.has(matchedUser)) continue;
        const row = rowsMap.get(matchedUser)!;
        row.requests.advanceCount += 1;
        row.requests.advanceAmount += Math.max(0, Number(adv.amount || 0));
        const st = classifyRequestStatus(adv.status);
        if (st === "approved") row.requests.advanceApproved += 1;
        else if (st === "pending") row.requests.advancePending += 1;
      }

      // ---- 8. Sales & Profitability (commission_deals + CarOrders) ----
      const [dealsRes, ordersRes] = await Promise.all([
        safeLoadRows(db, resolveActualTableName, "commission_deals", (t) => ({
          sql: `SELECT id, period_id, car_model, payload_json, updated_at FROM \`${t}\` ORDER BY updated_at DESC LIMIT 5000`,
        })),
        safeLoadRows(db, resolveActualTableName, "CarOrders", (t) => ({
          sql: `SELECT * FROM \`${t}\` ORDER BY id DESC LIMIT 5000`,
        })),
      ]);

      for (const r of dealsRes.rows) {
        const d = safeJsonParse(r.payload_json, null);
        if (!d || typeof d !== "object") continue;
        const statusStr = String(d.paymentStatus || "").toLowerCase();
        if (statusStr.includes("لغو") || statusStr.includes("ابطال") || statusStr === "cancelled") {
          continue;
        }
        const dt = parseFlexibleDateKey(d.dealDate || d.saleDate || d.contractDate || d.date || r.updated_at);
        if (!inDateRange(dt, fromG, toG)) continue;

        const cat = String(d.category || "AZAD").toUpperCase();
        const catLabel = CATEGORY_FA[cat] || cat;
        const salePrice = Math.max(0, Number(d.salePrice ?? d.downPayment ?? 0));
        const grossProfit = Number(
          d.grossProfit !== undefined && d.grossProfit !== null
            ? d.grossProfit
            : d.dailyProfitLoss || 0
        );
        const dailyPL = Number(d.dailyProfitLoss || 0);
        const comm = Math.max(0, Number(d.commissionAmount || 0));

        const rawParticipants = Array.from(
          new Set([
            ...splitSalesPersons(d.salesPerson),
            ...splitSalesPersons(d.secondSalesPerson),
            ...splitSalesPersons(d.thirdSalesPerson),
            ...(Array.isArray(d.sharedPersons)
              ? d.sharedPersons.flatMap((x: any) => splitSalesPersons(String(x || "")))
              : []),
          ])
        );

        const matchedUsers: string[] = [];
        for (const pName of rawParticipants) {
          const u = resolveStaff(pName);
          if (u && !matchedUsers.includes(u)) matchedUsers.push(u);
        }
        if (matchedUsers.length === 0) {
          const creator = resolveStaff(d.created_by || d.createdBy || d.linkedUsername);
          if (creator) matchedUsers.push(creator);
        }
        if (matchedUsers.length === 0) continue;

        const share = 1 / matchedUsers.length;
        for (const u of matchedUsers) {
          const row = rowsMap.get(u);
          if (!row) continue;
          row.sales.dealsCount += share;
          row.sales.salesVolume += Math.round(salePrice * share);
          if (!row.sales.byCategory[cat]) {
            row.sales.byCategory[cat] = includeProfit
              ? { label: catLabel, count: 0, volume: 0, grossProfit: 0, commission: 0 }
              : { label: catLabel, count: 0, volume: 0 };
          }
          row.sales.byCategory[cat].count += share;
          row.sales.byCategory[cat].volume += Math.round(salePrice * share);

          if (includeProfit) {
            row.sales.grossProfit = (row.sales.grossProfit || 0) + Math.round(grossProfit * share);
            row.sales.dailyProfitLoss = (row.sales.dailyProfitLoss || 0) + Math.round(dailyPL * share);
            row.sales.commissionTotal = (row.sales.commissionTotal || 0) + Math.round(comm * share);
            row.sales.byCategory[cat].grossProfit =
              (row.sales.byCategory[cat].grossProfit || 0) + Math.round(grossProfit * share);
            row.sales.byCategory[cat].commission =
              (row.sales.byCategory[cat].commission || 0) + Math.round(comm * share);
          }

          if (dt) touchLastActive(row, dt.gregorian);
          ensureSectionEntry(u, `فروش (${catLabel})`, 60);
        }
      }

      for (const ord of ordersRes.rows) {
        const dt = parseFlexibleDateKey(ord.created_at || ord.createdAt || ord.deliveryDeadline);
        if (!inDateRange(dt, fromG, toG)) continue;
        const statusStr = String(ord.status || "").toLowerCase();
        if (statusStr.includes("لغو") || statusStr.includes("cancel")) continue;

        const experts = safeJsonParse(ord.carExperts, []);
        const matchedUsers: string[] = [];
        if (Array.isArray(experts)) {
          for (const e of experts) {
            const u = resolveStaff(e);
            if (u && !matchedUsers.includes(u)) matchedUsers.push(u);
          }
        }
        if (matchedUsers.length === 0) {
          const creator = resolveStaff(ord.createdBy || ord.created_by);
          if (creator) matchedUsers.push(creator);
        }
        for (const u of matchedUsers) {
          const row = rowsMap.get(u);
          if (!row) continue;
          row.sales.ordersCount += 1;
          if (dt) touchLastActive(row, dt.gregorian);
        }
      }

      // ---- Finalize averages & sorted sections ----
      const staffRows: StaffOverviewRow[] = Array.from(rowsMap.values()).map((row) => {
        row.calls.talkMinutes = Number((row.calls.talkSeconds / 60).toFixed(1));
        row.calls.avgTalkSeconds =
          row.calls.answered > 0 ? Math.round(row.calls.talkSeconds / row.calls.answered) : 0;
        row.activity.totalHours = Number((row.activity.totalMinutes / 60).toFixed(1));
        row.sales.dealsCount = Number(row.sales.dealsCount.toFixed(1));
        for (const catKey of Object.keys(row.sales.byCategory)) {
          row.sales.byCategory[catKey].count = Number(row.sales.byCategory[catKey].count.toFixed(1));
        }
        if (includeProfit) {
          row.sales.avgProfitPerDeal =
            row.sales.dealsCount > 0
              ? Math.round((row.sales.grossProfit || 0) / row.sales.dealsCount)
              : 0;
        }
        const secMap = sectionMinutesMap.get(row.username);
        row.activity.sections = secMap
          ? Array.from(secMap.entries())
              .map(([name, val]) => ({ name, minutes: val.minutes, count: val.count }))
              .sort((a, b) => b.minutes - a.minutes || b.count - a.count)
              .slice(0, 8)
          : [];
        return row;
      });

      // Totals across team
      const totals = {
        staffCount: staffRows.length,
        activeStaffCount: staffRows.filter(
          (r) =>
            r.calls.total > 0 ||
            r.meetings.total > 0 ||
            r.crm.journalsCount > 0 ||
            r.activity.logsCount > 0 ||
            r.sales.dealsCount > 0 ||
            r.sales.ordersCount > 0
        ).length,
        totalCalls: staffRows.reduce((s, r) => s + r.calls.total, 0),
        answeredCalls: staffRows.reduce((s, r) => s + r.calls.answered, 0),
        talkMinutes: Number(staffRows.reduce((s, r) => s + r.calls.talkMinutes, 0).toFixed(1)),
        totalMeetings: staffRows.reduce((s, r) => s + r.meetings.total, 0),
        totalJournals: staffRows.reduce((s, r) => s + r.crm.journalsCount, 0),
        totalActivityHours: Number(staffRows.reduce((s, r) => s + r.activity.totalHours, 0).toFixed(1)),
        totalDeals: Number(staffRows.reduce((s, r) => s + r.sales.dealsCount, 0).toFixed(1)),
        totalOrders: staffRows.reduce((s, r) => s + r.sales.ordersCount, 0),
        totalSalesVolume: staffRows.reduce((s, r) => s + r.sales.salesVolume, 0),
        totalLeaveCount: staffRows.reduce((s, r) => s + r.requests.leaveCount, 0),
        ...(includeProfit
          ? {
              totalGrossProfit: staffRows.reduce((s, r) => s + (r.sales.grossProfit || 0), 0),
              totalCommission: staffRows.reduce((s, r) => s + (r.sales.commissionTotal || 0), 0),
            }
          : {}),
      };

      // Rankings: most profitable & least profitable (only GM receives profit amounts)
      const rankPool = staffRows.filter((r) => r.sales.dealsCount > 0 || (includeProfit && (r.sales.grossProfit || 0) !== 0));
      const sortedByRank = [...rankPool].sort((a, b) =>
        includeProfit
          ? (b.sales.grossProfit || 0) - (a.sales.grossProfit || 0)
          : b.sales.dealsCount - a.sales.dealsCount
      );

      const rankingItem = (r: StaffOverviewRow) => ({
        username: r.username,
        fullName: r.fullName,
        department: r.department,
        dealsCount: r.sales.dealsCount,
        salesVolume: r.sales.salesVolume,
        ...(includeProfit
          ? {
              grossProfit: r.sales.grossProfit || 0,
              commissionTotal: r.sales.commissionTotal || 0,
              avgProfitPerDeal: r.sales.avgProfitPerDeal || 0,
            }
          : {}),
      });

      const topPerformers = sortedByRank.slice(0, 5).map(rankingItem);
      const lowestPerformers =
        sortedByRank.length > 0
          ? [...sortedByRank].reverse().slice(0, 5).map(rankingItem)
          : [];

      // Also sort main table by most active / profitable
      staffRows.sort((a, b) => {
        if (includeProfit && (b.sales.grossProfit || 0) !== (a.sales.grossProfit || 0)) {
          return (b.sales.grossProfit || 0) - (a.sales.grossProfit || 0);
        }
        if (b.sales.dealsCount !== a.sales.dealsCount) return b.sales.dealsCount - a.sales.dealsCount;
        return b.calls.answered + b.crm.journalsCount + b.meetings.total - (a.calls.answered + a.crm.journalsCount + a.meetings.total);
      });

      return {
        generatedAt: new Date().toISOString(),
        dateFrom: fromG,
        dateTo: toG,
        canViewProfit: includeProfit,
        totals,
        topPerformers,
        lowestPerformers,
        staff: staffRows,
      };
    });
  };

  // ===================================================================
  // GET /reports/staff-analytics (Team overview + rankings)
  // ===================================================================
  router.get(
    "/reports/staff-analytics",
    requireAuth,
    asyncHandler(async (req, res) => {
      const access = await resolveMonitoringAccess(req);
      if (!access.allowed) {
        return res.status(403).json({
          message: "شما مجوز مشاهده گزارش رصد عملکرد پرسنل را ندارید.",
        });
      }
      const dateFrom = String(req.query.dateFrom || "").trim();
      const dateTo = String(req.query.dateTo || "").trim();
      const bypass = String(req.query.refresh || "") === "1";

      const data = await computeTeamDataset(dateFrom, dateTo, access.isGeneralManager, bypass);
      res.json(data);
    })
  );

  // ===================================================================
  // GET /reports/staff-analytics/:username (360° individual drilldown)
  // ===================================================================
  router.get(
    "/reports/staff-analytics/:username",
    requireAuth,
    asyncHandler(async (req, res) => {
      const access = await resolveMonitoringAccess(req);
      const targetUsername = String(req.params.username || "").trim();
      if (!targetUsername || targetUsername.length > 128) {
        return res.status(400).json({ message: "نام کاربری نامعتبر است." });
      }
      const isSelf = targetUsername.toLowerCase() === access.username.toLowerCase();
      if (!access.allowed && !isSelf) {
        return res.status(403).json({
          message: "دسترسی به جزئیات عملکرد این پرسنل مجاز نیست.",
        });
      }

      const dateFromRaw = String(req.query.dateFrom || "").trim();
      const dateToRaw = String(req.query.dateTo || "").trim();
      const fromBound = normalizeQueryDateBound(dateFromRaw);
      const toBound = normalizeQueryDateBound(dateToRaw);
      const fromG = fromBound?.gregorian || null;
      const toG = toBound?.gregorian || null;
      const includeProfit = access.isGeneralManager;

      const db = getPool();
      const staffList = await loadStaffIdentities(db);
      const { resolve: resolveStaff } = buildStaffMatcher(staffList);
      const targetStaff = staffList.find(
        (s) => s.username.toLowerCase() === targetUsername.toLowerCase()
      );
      if (!targetStaff) {
        return res.status(404).json({ message: "کاربر مورد نظر یافت نشد." });
      }

      const matchesTarget = (val: unknown): boolean => {
        const hit = resolveStaff(val);
        return Boolean(hit && hit.toLowerCase() === targetStaff.username.toLowerCase());
      };

      const timeline: Array<{
        id: string;
        type: "call" | "meeting" | "journal" | "activity" | "sale" | "order" | "leave" | "overtime" | "advance";
        date: string;
        title: string;
        subtitle: string;
        status?: string;
        meta?: string;
      }> = [];

      // 1. Detailed Calls
      const recentCalls: Array<{
        id: string;
        time: string;
        direction: "inbound" | "outbound";
        customerPhone: string;
        durationSec: number;
        answered: boolean;
        cause: string;
      }> = [];
      try {
        const callTable = await resolveActualTableName(db, "crm_call_logs");
        const cols = await getTableColumns(callTable);
        const colTypes = await getTableColumnTypes(callTable);
        const opCol = findColumnCI(cols, ["operator", "callerNumber", "caller", "src"]);
        const destCol = findColumnCI(cols, ["destination", "calleeNumber", "callee", "dst", "agent", "extension"]);
        const dirCol = findColumnCI(cols, ["direction", "callType", "call_type", "type"]);
        const timeCol = findColumnCI(cols, ["callTime", "call_time", "created_at", "createdAt", "timestamp", "date", "callDate"]);
        const durCol = findColumnCI(cols, ["callDuration", "call_duration", "duration", "billsec", "talkTime", "talk_time"]);
        const causeCol = findColumnCI(cols, ["disconnectionCause", "disconnection_cause", "disposition", "status"]);
        const idCol = findColumnCI(cols, ["id"]);
        const timeExpr = timeCol ? buildSqlTimestampExpr(timeCol, colTypes.get(timeCol)) : null;

        const whereParts: string[] = [];
        const params: any[] = [];
        if (timeExpr && fromG) {
          whereParts.push(`${timeExpr} >= ?`);
          params.push(`${fromG} 00:00:00`);
        }
        if (timeExpr && toG) {
          whereParts.push(`${timeExpr} <= ?`);
          params.push(`${toG} 23:59:59`);
        }
        const whereSql = whereParts.length ? `WHERE ${whereParts.join(" AND ")}` : "";
        const orderSql = idCol ? `ORDER BY \`${idCol}\` DESC` : "";

        const [callRows] = await db.execute<RowDataPacket[]>(
          `SELECT * FROM \`${callTable}\` ${whereSql} ${orderSql} LIMIT 2500`,
          params
        );
        for (const c of callRows) {
          const dirStr = dirCol ? String(c[dirCol] || "").toLowerCase() : "";
          const isOut = dirStr.includes("out");
          const opVal = opCol ? c[opCol] : null;
          const destVal = destCol ? c[destCol] : null;
          const agentVal = isOut ? opVal || destVal : destVal || opVal;
          if (!matchesTarget(agentVal)) continue;
          const dur = durCol ? Math.max(0, Number(c[durCol] || 0)) : 0;
          const cause = causeCol ? String(c[causeCol] || "") : "";
          const answered = dur > 0 || cause.toUpperCase() === "NORMAL_CLEARING";
          const rawTime = timeCol ? String(c[timeCol] || "") : String(c.created_at || "");
          const customerPhone = String(isOut ? destVal || opVal || "" : opVal || destVal || "");
          const item = {
            id: String(c[idCol || "id"] ?? `${rawTime}-${customerPhone}`),
            time: rawTime,
            direction: (isOut ? "outbound" : "inbound") as "inbound" | "outbound",
            customerPhone,
            durationSec: Math.round(dur),
            answered,
            cause,
          };
          recentCalls.push(item);
          if (recentCalls.length <= 200) {
            const dt = parseFlexibleDateKey(rawTime);
            timeline.push({
              id: `call-${item.id}`,
              type: "call",
              date: dt?.gregorian || rawTime.slice(0, 10),
              title: `${isOut ? "تماس خروجی" : "تماس ورودی"} ${answered ? "پاسخ‌داده‌شده" : "بی‌پاسخ"} با ${customerPhone || "نامشخص"}`,
              subtitle: rawTime,
              status: answered ? "پاسخ داده شده" : "بی‌پاسخ",
              meta: dur > 0 ? `${Math.round(dur)} ثانیه` : "۰ ثانیه",
            });
          }
          if (recentCalls.length >= 200) break;
        }
      } catch {
        // optional
      }

      // 2. Meetings
      const meetingsRes = await safeLoadRows(db, resolveActualTableName, "crm_meetings", (t) => ({
        sql: `SELECT * FROM \`${t}\` ORDER BY id DESC LIMIT 2000`,
      }));
      const meetings = meetingsRes.rows
        .filter((m) => {
          const dt = parseFlexibleDateKey(m.meeting_date || m.meetingDate || m.created_at || m.createdAt);
          if (!inDateRange(dt, fromG, toG)) return false;
          return matchesTarget(m.agent_name) || matchesTarget(m.created_by) || matchesTarget(m.created_by_name);
        })
        .slice(0, 100)
        .map((m) => {
          const item = {
            id: String(m.id ?? ""),
            date: String(m.meeting_date || m.meetingDate || m.created_at || ""),
            time: String(m.meeting_time || m.meetingTime || ""),
            stage: String(m.meeting_stage || m.stage || m.status || "ثبت شده"),
            location: String(m.location || ""),
            customerId: m.customer_id ?? null,
            notes: String(m.result_notes || ""),
          };
          const dt = parseFlexibleDateKey(item.date);
          timeline.push({
            id: `meet-${item.id}`,
            type: "meeting",
            date: dt?.gregorian || item.date.slice(0, 10),
            title: `ملاقات حضوری (${item.stage})`,
            subtitle: item.notes || item.location || "بدون یادداشت",
            status: item.stage,
            meta: item.time,
          });
          return item;
        });

      // 3. CRM Journals
      const journalsRes = await safeLoadRows(db, resolveActualTableName, "customerjournal", (t) => ({
        sql: `SELECT * FROM \`${t}\` ORDER BY id DESC LIMIT 3000`,
      }));
      const journals = journalsRes.rows
        .filter((j) => {
          const dt = parseFlexibleDateKey(j.createdAt || j.created_at);
          if (!inDateRange(dt, fromG, toG)) return false;
          return matchesTarget(j.author) || matchesTarget(j.created_by) || matchesTarget(j.created_by_name);
        })
        .slice(0, 100)
        .map((j) => {
          const createdAt = String(j.createdAt || j.created_at || "");
          const content = String(j.content || "").trim();
          const dt = parseFlexibleDateKey(createdAt);
          timeline.push({
            id: `jrn-${j.id}`,
            type: "journal",
            date: dt?.gregorian || createdAt.slice(0, 10),
            title: "ثبت گزارش در پرونده CRM",
            subtitle: content.slice(0, 180),
            meta: j.userId ? `مشتری #${j.userId}` : undefined,
          });
          return {
            id: String(j.id ?? ""),
            customerId: j.userId ?? null,
            content,
            createdAt,
          };
        });

      // 4. Activity Logs
      const actLogsRes = await safeLoadRows(db, resolveActualTableName, "activity_logs", (t) => ({
        sql: `SELECT id, username, date_jalali, duration_minutes, payload_json FROM \`${t}\` LIMIT 5000`,
      }));
      const activities = actLogsRes.rows
        .filter((l) => {
          const p = safeJsonParse(l.payload_json, {});
          const dt = parseFlexibleDateKey(l.date_jalali || p?.dateJalali || p?.date || p?.createdAt);
          if (!inDateRange(dt, fromG, toG)) return false;
          return matchesTarget(l.username) || matchesTarget(p?.username) || matchesTarget(p?.fullName);
        })
        .slice(0, 120)
        .map((l) => {
          const p = safeJsonParse(l.payload_json, {});
          const date = String(l.date_jalali || p?.dateJalali || p?.date || "");
          const title = String(p?.title || p?.categoryTitle || "فعالیت ثبت‌شده");
          const section = String(p?.categoryTitle || p?.department || "عمومی");
          const minutes = Math.max(0, Number(l.duration_minutes ?? p?.durationMinutes ?? 0));
          const dt = parseFlexibleDateKey(date);
          timeline.push({
            id: `act-${l.id}`,
            type: "activity",
            date: dt?.gregorian || date.slice(0, 10),
            title,
            subtitle: `${section}${p?.description ? ` · ${String(p.description).slice(0, 120)}` : ""}`,
            status: String(p?.approvalStatus || ""),
            meta: `${minutes} دقیقه`,
          });
          return {
            id: String(l.id),
            date,
            title,
            section,
            minutes,
            status: String(p?.approvalStatus || ""),
            description: String(p?.description || ""),
          };
        });

      // 5. Sales Deals & Car Orders
      const [dealsRes, ordersRes] = await Promise.all([
        safeLoadRows(db, resolveActualTableName, "commission_deals", (t) => ({
          sql: `SELECT id, period_id, car_model, payload_json, updated_at FROM \`${t}\` ORDER BY updated_at DESC LIMIT 3000`,
        })),
        safeLoadRows(db, resolveActualTableName, "CarOrders", (t) => ({
          sql: `SELECT * FROM \`${t}\` ORDER BY id DESC LIMIT 2000`,
        })),
      ]);

      const deals: any[] = [];
      for (const r of dealsRes.rows) {
        const d = safeJsonParse(r.payload_json, null);
        if (!d || typeof d !== "object") continue;
        const dt = parseFlexibleDateKey(d.dealDate || d.saleDate || d.contractDate || d.date || r.updated_at);
        if (!inDateRange(dt, fromG, toG)) continue;

        const rawParticipants = Array.from(
          new Set([
            ...splitSalesPersons(d.salesPerson),
            ...splitSalesPersons(d.secondSalesPerson),
            ...splitSalesPersons(d.thirdSalesPerson),
            ...(Array.isArray(d.sharedPersons)
              ? d.sharedPersons.flatMap((x: any) => splitSalesPersons(String(x || "")))
              : []),
          ])
        );
        const matched = rawParticipants.some((p) => matchesTarget(p)) ||
          matchesTarget(d.created_by || d.createdBy || d.linkedUsername);
        if (!matched) continue;

        const cat = String(d.category || "AZAD").toUpperCase();
        const catLabel = CATEGORY_FA[cat] || cat;
        const dealItem: Record<string, any> = {
          id: String(d.id || r.id),
          carModel: String(d.carModel || r.car_model || "نامشخص"),
          category: cat,
          categoryLabel: catLabel,
          buyerName: String(d.buyerName || d.customerName || ""),
          dealDate: String(d.dealDate || d.saleDate || d.contractDate || dt?.jalali || ""),
          salePrice: Math.max(0, Number(d.salePrice ?? d.downPayment ?? 0)),
          paymentStatus: String(d.paymentStatus || "نامشخص"),
          isShared: rawParticipants.length > 1,
        };
        if (includeProfit) {
          dealItem.grossProfit = Number(d.grossProfit !== undefined ? d.grossProfit : (d.dailyProfitLoss || 0));
          dealItem.dailyProfitLoss = Number(d.dailyProfitLoss || 0);
          dealItem.commissionAmount = Math.max(0, Number(d.commissionAmount || 0));
        }
        deals.push(dealItem);
        timeline.push({
          id: `deal-${dealItem.id}`,
          type: "sale",
          date: dt?.gregorian || dealItem.dealDate.slice(0, 10),
          title: `فروش ${dealItem.carModel} (${catLabel})`,
          subtitle: dealItem.buyerName ? `خریدار: ${dealItem.buyerName}` : "قرارداد فروش",
          status: dealItem.paymentStatus,
          meta: dealItem.salePrice > 0 ? `${Math.round(dealItem.salePrice).toLocaleString("fa-IR")} ریال` : undefined,
        });
      }

      const orders = ordersRes.rows
        .filter((o) => {
          const dt = parseFlexibleDateKey(o.created_at || o.createdAt);
          if (!inDateRange(dt, fromG, toG)) return false;
          const experts = safeJsonParse(o.carExperts, []);
          const expertHit = Array.isArray(experts) && experts.some((e) => matchesTarget(e));
          return expertHit || matchesTarget(o.createdBy || o.created_by);
        })
        .slice(0, 80)
        .map((o) => {
          const cat = detectOrderCategory(o);
          return {
            id: String(o.id),
            carName: String(o.carName || ""),
            buyerName: String(o.buyerName || ""),
            status: String(o.status || ""),
            categoryLabel: CATEGORY_FA[cat] || cat,
            finalPrice: Number(o.finalPrice || o.proposedPrice || 0),
            createdAt: String(o.created_at || o.createdAt || ""),
          };
        });

      // 6. Leaves / Overtime / Salary Advances / Timesheets
      const [leavesRes, overtimeRes, advanceRes, sheetsRes] = await Promise.all([
        safeLoadRows(db, resolveActualTableName, "requests", (t) => ({
          sql: `SELECT * FROM \`${t}\` ORDER BY id DESC LIMIT 2000`,
        })),
        safeLoadRows(db, resolveActualTableName, "OverTime", (t) => ({
          sql: `SELECT * FROM \`${t}\` ORDER BY id DESC LIMIT 2000`,
        })),
        safeLoadRows(db, resolveActualTableName, "SalaryAdvance", (t) => ({
          sql: `SELECT * FROM \`${t}\` ORDER BY id DESC LIMIT 2000`,
        })),
        safeLoadRows(db, resolveActualTableName, "employee_timesheets", (t) => ({
          sql: `SELECT * FROM \`${t}\` ORDER BY id DESC LIMIT 200`,
        })),
      ]);

      const requests: Array<{
        id: string;
        kind: "leave" | "overtime" | "advance";
        kindLabel: string;
        date: string;
        endDate?: string;
        hours?: number;
        amount?: number;
        status: string;
        statusKey: "approved" | "rejected" | "pending";
        reason: string;
      }> = [];

      for (const lv of leavesRes.rows) {
        const dt = parseFlexibleDateKey(lv.startDate || lv.created_at || lv.createdAt);
        if (!inDateRange(dt, fromG, toG)) continue;
        if (!matchesTarget(lv.requesterName) && !matchesTarget(lv.created_by) && !matchesTarget(lv.created_by_name)) continue;
        const stKey = classifyRequestStatus(lv.status);
        requests.push({
          id: `lv-${lv.id}`,
          kind: "leave",
          kindLabel: String(lv.type || "مرخصی"),
          date: String(lv.startDate || ""),
          endDate: String(lv.endDate || ""),
          hours: Number(lv.hours || 0),
          status: String(lv.status || "در انتظار"),
          statusKey: stKey,
          reason: String(lv.reason || ""),
        });
        timeline.push({
          id: `lv-${lv.id}`,
          type: "leave",
          date: dt?.gregorian || String(lv.startDate || "").slice(0, 10),
          title: `درخواست ${lv.type || "مرخصی"}`,
          subtitle: String(lv.reason || "بدون توضیح"),
          status: String(lv.status || "در انتظار"),
        });
      }

      for (const ot of overtimeRes.rows) {
        const dt = parseFlexibleDateKey(ot.date || ot.created_at || ot.createdAt);
        if (!inDateRange(dt, fromG, toG)) continue;
        if (!matchesTarget(ot.requesterName) && !matchesTarget(ot.created_by) && !matchesTarget(ot.created_by_name)) continue;
        requests.push({
          id: `ot-${ot.id}`,
          kind: "overtime",
          kindLabel: "اضافه‌کاری",
          date: String(ot.date || ""),
          hours: Number(ot.hours || 0),
          status: String(ot.status || "در انتظار"),
          statusKey: classifyRequestStatus(ot.status),
          reason: String(ot.reason || ""),
        });
      }

      for (const adv of advanceRes.rows) {
        const dt = parseFlexibleDateKey(adv.targetDate || adv.created_at || adv.createdAt);
        if (!inDateRange(dt, fromG, toG)) continue;
        if (!matchesTarget(adv.requesterName) && !matchesTarget(adv.created_by) && !matchesTarget(adv.created_by_name)) continue;
        requests.push({
          id: `adv-${adv.id}`,
          kind: "advance",
          kindLabel: "مساعده حقوق",
          date: String(adv.targetDate || ""),
          amount: Number(adv.amount || 0),
          status: String(adv.status || "در انتظار"),
          statusKey: classifyRequestStatus(adv.status),
          reason: String(adv.reason || adv.notes || ""),
        });
      }

      const timesheets = sheetsRes.rows
        .filter((sh) => {
          if (!matchesTarget(sh.employee_name) && !matchesTarget(sh.employee_code)) return false;
          const startDt = parseFlexibleDateKey(sh.start_date);
          const endDt = parseFlexibleDateKey(sh.end_date);
          if (fromG && endDt && endDt.gregorian < fromG) return false;
          if (toG && startDt && startDt.gregorian > toG) return false;
          return true;
        })
        .slice(0, 12)
        .map((sh) => ({
          id: String(sh.id),
          title: String(sh.title || ""),
          startDate: String(sh.start_date || ""),
          endDate: String(sh.end_date || ""),
          summary: safeJsonParse(sh.summary, {}),
        }));

      timeline.sort((a, b) => (b.date || "").localeCompare(a.date || ""));

      res.json({
        generatedAt: new Date().toISOString(),
        dateFrom: fromG,
        dateTo: toG,
        canViewProfit: includeProfit,
        profile: {
          username: targetStaff.username,
          fullName: targetStaff.fullName,
          department: targetStaff.department,
          positionTitle: targetStaff.positionTitle,
          mobile: targetStaff.mobile,
        },
        calls: recentCalls,
        meetings,
        journals,
        activities,
        deals,
        orders,
        requests,
        timesheets,
        timeline: timeline.slice(0, 150),
      });
    })
  );
};
