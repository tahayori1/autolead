import crypto from "node:crypto";
import type { Pool, RowDataPacket } from "mysql2/promise";
import {
  deleteRowById,
  ensureMeetingsSchema,
  getPool,
  insertRow,
  loadUserPermissionProfile,
  resolveActualTableName,
  updateRowById,
  type SessionPayload,
} from "./mysqlApi";
import { ensureAppTables } from "./mysqlAppStore";
import {
  ALLOWED_COLOR_KEYS,
  ALLOWED_MODES,
  DEFAULT_SETTINGS,
  addDaysIso,
  computeFairnessScore,
  ensureCounterTables,
  formatTehranDateIso,
  generateRotationSchedule,
  mapDrawRow,
  mapStationRow,
  type CounterSettings,
  type CounterStation,
  type DayStationAssignment,
  type MemberStatRow,
  type RotationMode,
} from "./counterRotationApi";
import { ensureWordpressTables } from "./wordpressApi";
import {
  ensureOmnichannelTables,
  sendOutboundToConversation,
  type OmniMediaType,
} from "./omnichannelService";
import { ensureWhatsappTables } from "./whatsappService";

export interface ExtendedMcpAuthContext {
  authType: "api_key" | "session" | "master_token";
  keyId: string | null;
  keyName: string;
  username: string;
  fullName: string;
  isAdmin: boolean;
  permissionLevel: number;
  scopes: Set<string>;
  rateLimitPerMin: number;
}

export interface ExtendedMcpToolDef {
  name: string;
  title: string;
  description: string;
  scope: string;
  inputSchema: Record<string, any>;
  execute: (args: Record<string, any>, auth: ExtendedMcpAuthContext) => Promise<any>;
}

const clampLimit = (v: unknown, fallback = 25, max = 100): number => {
  const n = Math.floor(Number(v));
  if (!Number.isFinite(n) || n <= 0) return fallback;
  return Math.min(max, n);
};

const safeJsonParse = <T,>(raw: unknown, fallback: T): T => {
  if (raw === null || raw === undefined) return fallback;
  if (typeof raw === "object") return raw as T;
  try {
    return JSON.parse(String(raw)) as T;
  } catch {
    return fallback;
  }
};

const toSession = (auth: ExtendedMcpAuthContext): SessionPayload => ({
  id: 0,
  username: auth.username,
  fullName: auth.fullName,
  isAdmin: auth.isAdmin,
  permissionLevel: auth.permissionLevel,
  exp: Date.now() + 60_000,
});

const safeQueryTable = async (
  db: Pool,
  requested: string,
  buildSql: (table: string) => { sql: string; params?: any[] }
): Promise<RowDataPacket[]> => {
  try {
    const table = await resolveActualTableName(db, requested);
    const { sql, params = [] } = buildSql(table);
    const [rows] = params.length
      ? await db.execute<RowDataPacket[]>(sql, params)
      : await db.query<RowDataPacket[]>(sql);
    return rows || [];
  } catch {
    return [];
  }
};

const canManageCounter = async (auth: ExtendedMcpAuthContext): Promise<boolean> => {
  if (auth.isAdmin || auth.permissionLevel === 0 || auth.permissionLevel >= 6) return true;
  if (auth.authType === "api_key" && auth.scopes.has("counter:write")) return true;
  try {
    const profile = await loadUserPermissionProfile(auth.username, auth.isAdmin, auth.permissionLevel);
    if (profile.isFullAccess || profile.userLevel >= 6) return true;
    const roleId = String(profile.roleId || "").toLowerCase();
    const roleTitle = String(profile.roleTitle || "").toLowerCase();
    return (
      roleId === "sales-manager" ||
      roleId === "sales-supervisor" ||
      roleId.includes("hr") ||
      roleTitle.includes("مدیر فروش") ||
      roleTitle.includes("منابع انسانی") ||
      roleTitle.includes("سرپرست")
    );
  } catch {
    return false;
  }
};

const loadCounterStaff = async (db: Pool) => {
  const rows = await safeQueryTable(db, "users_auth", (t) => ({
    sql: `SELECT username, full_name, isAdmin FROM \`${t}\` ORDER BY id ASC LIMIT 300`,
  }));
  return rows
    .map((r) => ({
      username: String(r.username || "").trim(),
      fullName: String(r.full_name || r.username || "").trim(),
      isAdmin: Number(r.isAdmin || 0) === 1,
    }))
    .filter((r) => r.username);
};

const loadCounterStations = async (db: Pool): Promise<CounterStation[]> => {
  const [rows] = await db.query<RowDataPacket[]>(
    `SELECT * FROM \`counter_stations\` ORDER BY sort_order ASC, priority_weight DESC`
  );
  return rows.map(mapStationRow);
};

const loadCounterSettings = async (db: Pool): Promise<CounterSettings> => {
  const [rows] = await db.query<RowDataPacket[]>(
    `SELECT * FROM \`counter_rotation_settings\` WHERE id = 'default' LIMIT 1`
  );
  if (!rows[0]) return { ...DEFAULT_SETTINGS };
  const r = rows[0];
  const mode = ALLOWED_MODES.has(r.mode) ? (r.mode as RotationMode) : "FAIR_WEIGHTED_LOTTERY";
  const activeDays = safeJsonParse<number[]>(r.active_days_json, DEFAULT_SETTINGS.activeDays).filter(
    (d) => Number.isInteger(d) && d >= 0 && d <= 6
  );
  const participants = safeJsonParse<string[]>(r.participants_json, []).filter(
    (p) => typeof p === "string" && p.trim().length > 0
  );
  return {
    mode,
    activeDays: activeDays.length > 0 ? activeDays : DEFAULT_SETTINGS.activeDays,
    participants,
    noConsecutiveRepeat: Number(r.no_consecutive_repeat) === 1,
    useHistoricalBalance: Number(r.use_historical_balance) === 1,
  };
};

// Lightweight normalized string matching for Staff 360 MCP queries
const normFa = (v: unknown): string =>
  String(v ?? "")
    .replace(/ي/g, "ی")
    .replace(/ك/g, "ک")
    .replace(/\u200c/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();

const parseIsoFilter = (raw: unknown): string | null => {
  const s = String(raw || "").trim();
  return /^\d{4}-\d{2}-\d{2}$/.test(s) ? s : null;
};

const inDateRange = (val: unknown, startIso: string | null, endIso: string | null): boolean => {
  if (!startIso && !endIso) return true;
  if (!val) return false;
  const dt = new Date(String(val));
  if (Number.isNaN(dt.getTime())) {
    const m = String(val).match(/\d{4}-\d{2}-\d{2}/);
    if (!m) return true;
    const dStr = m[0];
    if (startIso && dStr < startIso) return false;
    if (endIso && dStr > endIso) return false;
    return true;
  }
  const iso = dt.toISOString().slice(0, 10);
  if (startIso && iso < startIso) return false;
  if (endIso && iso > endIso) return false;
  return true;
};

const computeStaffAnalytics = async (
  db: Pool,
  opts: { startDate?: string | null; endDate?: string | null; includeProfit: boolean; targetQuery?: string | null }
) => {
  await ensureAppTables(getPool);
  const startIso = opts.startDate || null;
  const endIso = opts.endDate || null;

  const [users, orgs, calls, meetings, journals, actLogs, leaves, overtimes, advances, orders, deals] =
    await Promise.all([
      safeQueryTable(db, "users_auth", (t) => ({
        sql: `SELECT id, username, full_name, isAdmin, permission_level FROM \`${t}\` ORDER BY id ASC LIMIT 300`,
      })),
      safeQueryTable(db, "org_chart_nodes", (t) => ({
        sql: `SELECT username, department, position_title FROM \`${t}\` LIMIT 300`,
      })),
      safeQueryTable(db, "crm_call_logs", (t) => ({
        sql: `SELECT * FROM \`${t}\` ORDER BY id DESC LIMIT 3000`,
      })),
      safeQueryTable(db, "crm_meetings", (t) => ({
        sql: `SELECT * FROM \`${t}\` ORDER BY id DESC LIMIT 2000`,
      })),
      safeQueryTable(db, "customerjournal", (t) => ({
        sql: `SELECT * FROM \`${t}\` ORDER BY 1 DESC LIMIT 2000`,
      })),
      safeQueryTable(db, "activity_logs", (t) => ({
        sql: `SELECT * FROM \`${t}\` ORDER BY updated_at DESC LIMIT 2000`,
      })),
      safeQueryTable(db, "requests", (t) => ({
        sql: `SELECT * FROM \`${t}\` ORDER BY id DESC LIMIT 1000`,
      })),
      safeQueryTable(db, "OverTime", (t) => ({
        sql: `SELECT * FROM \`${t}\` ORDER BY id DESC LIMIT 1000`,
      })),
      safeQueryTable(db, "SalaryAdvance", (t) => ({
        sql: `SELECT * FROM \`${t}\` ORDER BY id DESC LIMIT 1000`,
      })),
      safeQueryTable(db, "CarOrders", (t) => ({
        sql: `SELECT * FROM \`${t}\` ORDER BY id DESC LIMIT 1500`,
      })),
      opts.includeProfit
        ? safeQueryTable(db, "commission_deals", (t) => ({
            sql: `SELECT payload_json, updated_at FROM \`${t}\` ORDER BY updated_at DESC LIMIT 1500`,
          }))
        : Promise.resolve([] as RowDataPacket[]),
    ]);

  const orgMap = new Map<string, { department: string; positionTitle: string }>();
  for (const o of orgs) {
    const u = normFa(o.username);
    if (u) {
      orgMap.set(u, {
        department: String(o.department || ""),
        positionTitle: String(o.position_title || ""),
      });
    }
  }

  const staffMap = new Map<
    string,
    {
      username: string;
      fullName: string;
      department: string;
      positionTitle: string;
      keys: Set<string>;
      callsCount: number;
      talkMinutes: number;
      meetingsCount: number;
      journalsCount: number;
      activityHours: number;
      leaveRequestsCount: number;
      overtimeHours: number;
      salaryAdvancesCount: number;
      salesCount: number;
      salesByType: Record<string, number>;
      totalGrossProfit?: number;
      totalCommission?: number;
    }
  >();

  for (const u of users) {
    const username = String(u.username || "").trim();
    if (!username) continue;
    const fullName = String(u.full_name || username).trim();
    const org = orgMap.get(normFa(username));
    const keys = new Set([normFa(username), normFa(fullName)].filter(Boolean));
    staffMap.set(normFa(username), {
      username,
      fullName,
      department: org?.department || "عمومی",
      positionTitle: org?.positionTitle || (Number(u.isAdmin) === 1 ? "مدیریت" : "پرسنل"),
      keys,
      callsCount: 0,
      talkMinutes: 0,
      meetingsCount: 0,
      journalsCount: 0,
      activityHours: 0,
      leaveRequestsCount: 0,
      overtimeHours: 0,
      salaryAdvancesCount: 0,
      salesCount: 0,
      salesByType: {},
      ...(opts.includeProfit ? { totalGrossProfit: 0, totalCommission: 0 } : {}),
    });
  }

  const findStaff = (...candidates: unknown[]) => {
    for (const c of candidates) {
      const k = normFa(c);
      if (!k) continue;
      if (staffMap.has(k)) return staffMap.get(k)!;
      for (const s of staffMap.values()) {
        if (s.keys.has(k)) return s;
      }
      for (const s of staffMap.values()) {
        if (k.length >= 4 && (normFa(s.fullName).includes(k) || k.includes(normFa(s.fullName)))) {
          return s;
        }
      }
    }
    return null;
  };

  for (const r of calls) {
    if (!inDateRange(r.call_date || r.created_at || r.date, startIso, endIso)) continue;
    const st = findStaff(r.agent_name, r.agent, r.responder, r.answered_by, r.operator, r.username);
    if (!st) continue;
    st.callsCount += 1;
    const durSec = Number(r.duration || r.talk_duration || r.billsec || 0);
    if (Number.isFinite(durSec) && durSec > 0) st.talkMinutes += durSec / 60;
  }

  for (const r of meetings) {
    if (!inDateRange(r.meeting_date || r.created_at, startIso, endIso)) continue;
    const st = findStaff(r.agent_name, r.agent_id, r.createdBy);
    if (!st) continue;
    st.meetingsCount += 1;
  }

  for (const r of journals) {
    if (!inDateRange(r.createdAt || r.created_at || r.date, startIso, endIso)) continue;
    const st = findStaff(r.author, r.createdBy, r.username);
    if (!st) continue;
    st.journalsCount += 1;
  }

  for (const r of actLogs) {
    if (!inDateRange(r.updated_at || r.date_jalali, startIso, endIso)) continue;
    const st = findStaff(r.username);
    if (!st) continue;
    st.activityHours += Number(r.duration_minutes || 0) / 60;
  }

  for (const r of leaves) {
    if (!inDateRange(r.startDate || r.created_at, startIso, endIso)) continue;
    const st = findStaff(r.requesterName, r.username);
    if (!st) continue;
    st.leaveRequestsCount += 1;
  }

  for (const r of overtimes) {
    if (!inDateRange(r.date || r.created_at, startIso, endIso)) continue;
    const st = findStaff(r.requesterName, r.username);
    if (!st) continue;
    st.overtimeHours += Number(r.hours || 0);
  }

  for (const r of advances) {
    if (!inDateRange(r.targetDate || r.created_at, startIso, endIso)) continue;
    const st = findStaff(r.requesterName, r.username);
    if (!st) continue;
    st.salaryAdvancesCount += 1;
  }

  for (const r of orders) {
    if (!inDateRange(r.order_date || r.created_at || r.date, startIso, endIso)) continue;
    const st = findStaff(r.seller_name, r.sales_expert, r.agent_name, r.createdBy, r.username);
    if (!st) continue;
    st.salesCount += 1;
    const sType = String(r.sale_type || r.order_type || r.status || "نامشخص").trim();
    st.salesByType[sType] = (st.salesByType[sType] || 0) + 1;
  }

  if (opts.includeProfit) {
    for (const r of deals) {
      if (!inDateRange(r.updated_at, startIso, endIso)) continue;
      const p = safeJsonParse<Record<string, any>>(r.payload_json, {});
      const st = findStaff(p.sellerName, p.salesExpert, p.username, p.agentName);
      if (!st) continue;
      const gp = Number(p.grossProfit ?? p.profit ?? 0);
      const cm = Number(p.commissionAmount ?? p.totalCommission ?? 0);
      if (Number.isFinite(gp)) st.totalGrossProfit = (st.totalGrossProfit || 0) + gp;
      if (Number.isFinite(cm)) st.totalCommission = (st.totalCommission || 0) + cm;
    }
  }

  let rows = Array.from(staffMap.values()).map(({ keys: _k, ...rest }) => ({
    ...rest,
    talkMinutes: Math.round(rest.talkMinutes * 10) / 10,
    activityHours: Math.round(rest.activityHours * 10) / 10,
    overtimeHours: Math.round(rest.overtimeHours * 10) / 10,
    ...(opts.includeProfit
      ? {
          totalGrossProfit: Math.round(rest.totalGrossProfit || 0),
          totalCommission: Math.round(rest.totalCommission || 0),
        }
      : {}),
  }));

  if (opts.targetQuery) {
    const q = normFa(opts.targetQuery);
    rows = rows.filter(
      (r) => normFa(r.username) === q || normFa(r.fullName).includes(q) || normFa(r.username).includes(q)
    );
  }

  rows.sort((a, b) =>
    opts.includeProfit
      ? (b.totalGrossProfit || 0) - (a.totalGrossProfit || 0) || b.salesCount - a.salesCount
      : b.salesCount - a.salesCount || b.callsCount - a.callsCount
  );

  return {
    dateRange: { startDate: startIso, endDate: endIso },
    profitabilityIncluded: opts.includeProfit,
    count: rows.length,
    topPerformers: rows.slice(0, 5).map((r) => ({
      username: r.username,
      fullName: r.fullName,
      salesCount: r.salesCount,
      callsCount: r.callsCount,
      ...(opts.includeProfit ? { totalGrossProfit: r.totalGrossProfit } : {}),
    })),
    bottomPerformers:
      rows.length > 5
        ? [...rows]
            .reverse()
            .slice(0, 5)
            .map((r) => ({
              username: r.username,
              fullName: r.fullName,
              salesCount: r.salesCount,
              callsCount: r.callsCount,
              ...(opts.includeProfit ? { totalGrossProfit: r.totalGrossProfit } : {}),
            }))
        : [],
    staff: rows,
  };
};

// =====================================================================
// Extended MCP Tool Registry
// =====================================================================

export const buildExtendedMcpTools = (): ExtendedMcpToolDef[] => [
  // ===================================================================
  // 1. Counter Rotation & Fair Lottery (نوبت‌دهی و قرعه‌کشی کانتر حضوری)
  // ===================================================================
  {
    name: "counter_overview",
    title: "Counter Rotation Overview & Today Schedule",
    description:
      "مشاهده وضعیت کامل نوبت‌دهی کانتر حضوری شامل محل‌ها (ورودی، برند وال، اتاق مدیر فروش، بالا)، تنظیمات چرخش، جایگاه امروز، برنامه فعال، تاریخچه قرعه‌کشی و امتیاز عدالت هر نفر.",
    scope: "counter:read",
    inputSchema: {
      type: "object",
      properties: {
        limitDraws: { type: "integer", minimum: 1, maximum: 30, default: 10 },
      },
    },
    execute: async (args) => {
      await ensureCounterTables(getPool);
      const db = getPool();
      const limitDraws = clampLimit(args.limitDraws, 10, 30);
      const [stations, settings, staff, drawRows] = await Promise.all([
        loadCounterStations(db),
        loadCounterSettings(db),
        loadCounterStaff(db),
        db
          .execute<RowDataPacket[]>(
            `SELECT * FROM \`counter_draws\` ORDER BY start_date DESC, created_at DESC LIMIT ?`,
            [limitDraws]
          )
          .then(([r]) => r),
      ]);
      const draws = drawRows.map(mapDrawRow);
      const nameByUser = new Map(staff.map((s) => [s.username, s.fullName]));
      const cumulative = new Map<string, MemberStatRow>();
      for (const s of staff) {
        cumulative.set(s.username, {
          username: s.username,
          fullName: s.fullName,
          totalShifts: 0,
          weightedScore: 0,
          byStation: {},
        });
      }
      for (const dr of draws) {
        for (const st of dr.stats || []) {
          if (!cumulative.has(st.username)) {
            cumulative.set(st.username, {
              username: st.username,
              fullName: st.fullName || nameByUser.get(st.username) || st.username,
              totalShifts: 0,
              weightedScore: 0,
              byStation: {},
            });
          }
          const cur = cumulative.get(st.username)!;
          cur.totalShifts += Number(st.totalShifts || 0);
          cur.weightedScore += Number(st.weightedScore || 0);
          for (const [sid, cnt] of Object.entries(st.byStation || {})) {
            cur.byStation[sid] = (cur.byStation[sid] || 0) + Number(cnt || 0);
          }
        }
      }
      const activeStats = Array.from(cumulative.values())
        .filter(
          (m) =>
            m.totalShifts > 0 ||
            settings.participants.length === 0 ||
            settings.participants.includes(m.username)
        )
        .sort((a, b) => b.weightedScore - a.weightedScore || a.fullName.localeCompare(b.fullName, "fa"));
      const todayIso = formatTehranDateIso(new Date());
      const activeDraw =
        draws.find((d) => d.startDate <= todayIso && d.endDate >= todayIso) || draws[0] || null;
      const todayAssignment = activeDraw?.assignments.find((a) => a.date === todayIso) || null;
      return {
        todayIso,
        stations,
        settings,
        todayAssignment,
        activeDraw,
        cumulativeFairnessScore: computeFairnessScore(activeStats.filter((m) => m.totalShifts > 0)),
        cumulativeStats: activeStats,
        recentDraws: draws.map((d) => ({
          id: d.id,
          drawCode: d.drawCode,
          title: d.title,
          startDate: d.startDate,
          endDate: d.endDate,
          mode: d.mode,
          fairnessScore: d.fairnessScore,
          createdByName: d.createdByName,
        })),
      };
    },
  },
  {
    name: "counter_stations_save",
    title: "Save Counter Stations Config",
    description: "ایجاد یا ویرایش محل‌های قرارگیری کانتر حضوری، ظرفیت پیش‌فرض، وزن اهمیت، و ظرفیت اختصاصی هر روز هفته.",
    scope: "counter:write",
    inputSchema: {
      type: "object",
      required: ["stations"],
      properties: {
        stations: {
          type: "array",
          minItems: 1,
          maxItems: 20,
          items: {
            type: "object",
            required: ["title", "capacity", "priorityWeight"],
            properties: {
              id: { type: "string" },
              title: { type: "string" },
              customerLevel: { type: "string" },
              description: { type: "string" },
              capacity: { type: "integer", minimum: 0, maximum: 30 },
              priorityWeight: { type: "integer", minimum: 1, maximum: 10 },
              dailyCapacity: { type: "object" },
              isActive: { type: "boolean" },
              colorKey: { type: "string" },
            },
          },
        },
      },
    },
    execute: async (args, auth) => {
      if (!(await canManageCounter(auth))) {
        throw new Error("فقط مدیریت یا مدیر فروش مجاز به ویرایش محل‌های کانتر است.");
      }
      await ensureCounterTables(getPool);
      const db = getPool();
      const rawStations = Array.isArray(args.stations) ? args.stations : [];
      if (rawStations.length === 0 || rawStations.length > 20) {
        throw new Error("لیست محل‌ها نامعتبر است.");
      }
      const cleaned: CounterStation[] = [];
      for (let i = 0; i < rawStations.length; i++) {
        const s = rawStations[i];
        const title = String(s?.title || "").trim().slice(0, 128);
        if (!title) continue;
        const idRaw = String(s?.id || "")
          .trim()
          .toLowerCase()
          .replace(/[^a-z0-9_-]/g, "");
        const id = idRaw || `station-${crypto.randomBytes(4).toString("hex")}`;
        const dailyCap: Record<string, number> = {};
        if (s?.dailyCapacity && typeof s.dailyCapacity === "object") {
          for (const [k, v] of Object.entries(s.dailyCapacity)) {
            const idx = Number(k);
            const num = Number(v);
            if (Number.isInteger(idx) && idx >= 0 && idx <= 6 && Number.isFinite(num) && num >= 0 && num <= 30) {
              dailyCap[String(idx)] = Math.round(num);
            }
          }
        }
        cleaned.push({
          id,
          title,
          customerLevel: String(s?.customerLevel || "").trim().slice(0, 128),
          description: String(s?.description || "").trim().slice(0, 255),
          capacity: Math.max(0, Math.min(30, Math.round(Number(s?.capacity ?? 1)))),
          priorityWeight: Math.max(1, Math.min(10, Math.round(Number(s?.priorityWeight ?? 1)))),
          dailyCapacity: dailyCap,
          sortOrder: i + 1,
          isActive: s?.isActive !== false,
          colorKey: ALLOWED_COLOR_KEYS.has(String(s?.colorKey)) ? String(s.colorKey) : "slate",
        });
      }
      if (cleaned.length === 0) throw new Error("حداقل یک محل معتبر الزامی است.");
      const keepIds = new Set(cleaned.map((c) => c.id));
      const existing = await loadCounterStations(db);
      for (const old of existing) {
        if (!keepIds.has(old.id)) {
          await db.execute(`DELETE FROM \`counter_stations\` WHERE id = ?`, [old.id]);
        }
      }
      for (const st of cleaned) {
        await db.execute(
          `INSERT INTO \`counter_stations\`
            (id, title, customer_level, description, capacity, priority_weight, daily_capacity_json, sort_order, is_active, color_key)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
           ON DUPLICATE KEY UPDATE
             title = VALUES(title), customer_level = VALUES(customer_level), description = VALUES(description),
             capacity = VALUES(capacity), priority_weight = VALUES(priority_weight),
             daily_capacity_json = VALUES(daily_capacity_json), sort_order = VALUES(sort_order),
             is_active = VALUES(is_active), color_key = VALUES(color_key)`,
          [
            st.id,
            st.title,
            st.customerLevel,
            st.description,
            st.capacity,
            st.priorityWeight,
            JSON.stringify(st.dailyCapacity),
            st.sortOrder,
            st.isActive ? 1 : 0,
            st.colorKey,
          ]
        );
      }
      return { success: true, stations: await loadCounterStations(db) };
    },
  },
  {
    name: "counter_settings_save",
    title: "Save Counter Rotation Settings",
    description: "به‌روزرسانی حالت چرخش/قرعه‌کشی، روزهای فعال هفته، اعضای شرکت‌کننده و قانون جلوگیری از تکرار متوالی.",
    scope: "counter:write",
    inputSchema: {
      type: "object",
      properties: {
        mode: { type: "string", enum: ["FAIR_WEIGHTED_LOTTERY", "STRICT_ROUND_ROBIN", "PURE_LOTTERY"] },
        activeDays: { type: "array", items: { type: "integer", minimum: 0, maximum: 6 } },
        participants: { type: "array", items: { type: "string" } },
        noConsecutiveRepeat: { type: "boolean" },
        useHistoricalBalance: { type: "boolean" },
      },
    },
    execute: async (args, auth) => {
      if (!(await canManageCounter(auth))) {
        throw new Error("فقط مدیریت یا مدیر فروش مجاز به تغییر تنظیمات چرخش است.");
      }
      await ensureCounterTables(getPool);
      const db = getPool();
      const prev = await loadCounterSettings(db);
      const mode: RotationMode = ALLOWED_MODES.has(args.mode) ? args.mode : prev.mode;
      const activeDays = Array.isArray(args.activeDays)
        ? Array.from(
            new Set(
              args.activeDays
                .map((d: any) => Number(d))
                .filter((d: number) => Number.isInteger(d) && d >= 0 && d <= 6)
            )
          )
        : prev.activeDays;
      const participants = Array.isArray(args.participants)
        ? Array.from(
            new Set(
              args.participants.map((u: any) => String(u || "").trim()).filter(Boolean)
            )
          )
        : prev.participants;
      const noConsecutiveRepeat =
        typeof args.noConsecutiveRepeat === "boolean" ? args.noConsecutiveRepeat : prev.noConsecutiveRepeat;
      const useHistoricalBalance =
        typeof args.useHistoricalBalance === "boolean" ? args.useHistoricalBalance : prev.useHistoricalBalance;

      await db.execute(
        `INSERT INTO \`counter_rotation_settings\`
          (id, mode, active_days_json, participants_json, no_consecutive_repeat, use_historical_balance, updated_by)
         VALUES ('default', ?, ?, ?, ?, ?, ?)
         ON DUPLICATE KEY UPDATE
           mode = VALUES(mode), active_days_json = VALUES(active_days_json),
           participants_json = VALUES(participants_json), no_consecutive_repeat = VALUES(no_consecutive_repeat),
           use_historical_balance = VALUES(use_historical_balance), updated_by = VALUES(updated_by)`,
        [
          mode,
          JSON.stringify(activeDays.length ? activeDays : DEFAULT_SETTINGS.activeDays),
          JSON.stringify(participants),
          noConsecutiveRepeat ? 1 : 0,
          useHistoricalBalance ? 1 : 0,
          auth.username,
        ]
      );
      return { success: true, settings: await loadCounterSettings(db) };
    },
  },
  {
    name: "counter_draw_run",
    title: "Run Fair Counter Lottery Draw",
    description: "اجرای قرعه‌کشی جدید عادلانه با الگوریتم تصادفی امن (CSPRNG) برای بازه تاریخی مشخص و ثبت در دیتابیس.",
    scope: "counter:write",
    inputSchema: {
      type: "object",
      properties: {
        title: { type: "string" },
        startDate: { type: "string", description: "YYYY-MM-DD (اختیاری؛ پیش‌فرض امروز)" },
        daysCount: { type: "integer", minimum: 1, maximum: 60, default: 7 },
      },
    },
    execute: async (args, auth) => {
      if (!(await canManageCounter(auth))) {
        throw new Error("فقط مدیریت یا مدیر فروش مجاز به اجرای قرعه‌کشی است.");
      }
      await ensureCounterTables(getPool);
      const db = getPool();
      const [stations, settings, staff] = await Promise.all([
        loadCounterStations(db),
        loadCounterSettings(db),
        loadCounterStaff(db),
      ]);
      const startDate = parseIsoFilter(args.startDate) || formatTehranDateIso(new Date());
      const daysCount = Math.max(1, Math.min(60, Math.round(Number(args.daysCount || 7))));
      const endDate = addDaysIso(startDate, daysCount - 1);
      const members =
        settings.participants.length > 0
          ? staff.filter((s) => settings.participants.includes(s.username))
          : staff;
      if (members.length === 0) throw new Error("هیچ عضوی برای قرعه‌کشی انتخاب نشده است.");

      const [histRows] = await db.query<RowDataPacket[]>(
        `SELECT stats_json, assignments_json FROM \`counter_draws\` ORDER BY end_date DESC, created_at DESC LIMIT 20`
      );
      const histWeighted = new Map<string, number>();
      const histByStation = new Map<string, Map<string, number>>();
      const lastDayStation = new Map<string, string>();
      if (settings.useHistoricalBalance) {
        for (const hr of histRows) {
          const stList = safeJsonParse<MemberStatRow[]>(hr.stats_json, []);
          for (const st of stList) {
            histWeighted.set(st.username, (histWeighted.get(st.username) || 0) + Number(st.weightedScore || 0));
            const sm = histByStation.get(st.username) || new Map<string, number>();
            for (const [sid, cnt] of Object.entries(st.byStation || {})) {
              sm.set(sid, (sm.get(sid) || 0) + Number(cnt || 0));
            }
            histByStation.set(st.username, sm);
          }
        }
      }
      if (histRows[0]) {
        const prevAssign = safeJsonParse<DayStationAssignment[]>(histRows[0].assignments_json, []);
        const lastDay = prevAssign[prevAssign.length - 1];
        if (lastDay?.slots) {
          for (const [sid, users] of Object.entries(lastDay.slots)) {
            for (const u of users) lastDayStation.set(u, sid);
          }
        }
      }

      const dates: string[] = [];
      for (let i = 0; i < daysCount; i++) dates.push(addDaysIso(startDate, i));

      const result = generateRotationSchedule({
        dates,
        stations,
        members,
        settings,
        historicalWeightedByUser: histWeighted,
        historicalByStation: histByStation,
        lastDayStationByUser: lastDayStation,
      });

      const id = `draw-${Date.now()}-${crypto.randomBytes(3).toString("hex")}`;
      const drawCode = `CT-${crypto.randomBytes(3).toString("hex").toUpperCase()}`;
      const title =
        String(args.title || "").trim().slice(0, 200) || `برنامه چرخشی ${startDate} تا ${endDate}`;

      await db.execute(
        `INSERT INTO \`counter_draws\`
          (id, title, start_date, end_date, mode, settings_snapshot_json, stations_snapshot_json, assignments_json, stats_json, fairness_score, draw_code, status, created_by, created_by_name)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'PUBLISHED', ?, ?)`,
        [
          id,
          title,
          startDate,
          endDate,
          settings.mode,
          JSON.stringify(settings),
          JSON.stringify(stations),
          JSON.stringify(result.assignments),
          JSON.stringify(result.memberStats),
          result.fairnessScore,
          drawCode,
          auth.username,
          auth.fullName,
        ]
      );
      const [created] = await db.execute<RowDataPacket[]>(
        `SELECT * FROM \`counter_draws\` WHERE id = ? LIMIT 1`,
        [id]
      );
      return { success: true, draw: mapDrawRow(created[0]) };
    },
  },
  {
    name: "counter_slot_swap",
    title: "Swap Counter Rotation Slot",
    description: "جابجایی یک نفر با محل یا نفر دیگر در یک تاریخ مشخص و بازمحاسبه امتیاز عدالت برنامه.",
    scope: "counter:write",
    inputSchema: {
      type: "object",
      required: ["drawId", "date", "fromStationId", "toStationId", "username"],
      properties: {
        drawId: { type: "string" },
        date: { type: "string" },
        fromStationId: { type: "string" },
        toStationId: { type: "string" },
        username: { type: "string" },
        swapWithUsername: { type: "string" },
      },
    },
    execute: async (args, auth) => {
      if (!(await canManageCounter(auth))) {
        throw new Error("فقط مدیریت یا مدیر فروش مجاز به جابجایی نوبت‌ها است.");
      }
      await ensureCounterTables(getPool);
      const db = getPool();
      const id = String(args.drawId || "").trim();
      const [rows] = await db.execute<RowDataPacket[]>(
        `SELECT * FROM \`counter_draws\` WHERE id = ? LIMIT 1`,
        [id]
      );
      if (!rows[0]) throw new Error("قرعه‌کشی مورد نظر یافت نشد.");
      const draw = mapDrawRow(rows[0]);
      const day = draw.assignments.find((a) => a.date === String(args.date || "").trim());
      if (!day) throw new Error("تاریخ مورد نظر در این برنامه وجود ندارد.");
      const fromSid = String(args.fromStationId || "").trim();
      const toSid = String(args.toStationId || "").trim();
      const username = String(args.username || "").trim();
      const swapWith = String(args.swapWithUsername || "").trim();

      const fromList = [...(day.slots[fromSid] || [])];
      const toList = fromSid === toSid ? fromList : [...(day.slots[toSid] || [])];
      const fromIdx = fromList.indexOf(username);
      if (fromIdx === -1) throw new Error("کاربر مبدا در محل مشخص‌شده یافت نشد.");

      if (swapWith && swapWith !== username) {
        const toIdx = toList.indexOf(swapWith);
        if (toIdx === -1) throw new Error("کاربر مقصد در محل انتخاب‌شده یافت نشد.");
        fromList[fromIdx] = swapWith;
        toList[toIdx] = username;
      } else {
        fromList.splice(fromIdx, 1);
        toList.push(username);
      }
      day.slots[fromSid] = fromList;
      day.slots[toSid] = toList;

      const weightByStation = new Map(draw.stationsSnapshot.map((s) => [s.id, s.priorityWeight]));
      const staff = await loadCounterStaff(db);
      const nameByUser = new Map(staff.map((s) => [s.username, s.fullName]));
      const statMap = new Map<string, MemberStatRow>();
      for (const old of draw.stats) {
        statMap.set(old.username, {
          username: old.username,
          fullName: old.fullName || nameByUser.get(old.username) || old.username,
          totalShifts: 0,
          weightedScore: 0,
          byStation: {},
        });
      }
      for (const d of draw.assignments) {
        for (const [sid, users] of Object.entries(d.slots || {})) {
          const w = weightByStation.get(sid) || 1;
          for (const u of users) {
            if (!statMap.has(u)) {
              statMap.set(u, {
                username: u,
                fullName: nameByUser.get(u) || u,
                totalShifts: 0,
                weightedScore: 0,
                byStation: {},
              });
            }
            const cur = statMap.get(u)!;
            cur.totalShifts += 1;
            cur.weightedScore += w;
            cur.byStation[sid] = (cur.byStation[sid] || 0) + 1;
          }
        }
      }
      const nextStats = Array.from(statMap.values()).sort(
        (a, b) => b.weightedScore - a.weightedScore || a.fullName.localeCompare(b.fullName, "fa")
      );
      const nextFairness = computeFairnessScore(nextStats);
      await db.execute(
        `UPDATE \`counter_draws\` SET assignments_json = ?, stats_json = ?, fairness_score = ? WHERE id = ?`,
        [JSON.stringify(draw.assignments), JSON.stringify(nextStats), nextFairness, id]
      );
      return { success: true, id, fairnessScore: nextFairness, stats: nextStats };
    },
  },
  {
    name: "counter_draw_delete",
    title: "Delete Counter Rotation Draw",
    description: "حذف یک برنامه قرعه‌کشی کانتر بر اساس شناسه.",
    scope: "counter:write",
    inputSchema: {
      type: "object",
      required: ["drawId"],
      properties: { drawId: { type: "string" } },
    },
    execute: async (args, auth) => {
      if (!(await canManageCounter(auth))) {
        throw new Error("فقط مدیریت یا مدیر فروش مجاز به حذف برنامه است.");
      }
      await ensureCounterTables(getPool);
      const db = getPool();
      await db.execute(`DELETE FROM \`counter_draws\` WHERE id = ?`, [String(args.drawId)]);
      return { success: true, deletedId: args.drawId };
    },
  },

  // ===================================================================
  // 2. Staff 360° Activity & Profitability Analytics
  // ===================================================================
  {
    name: "staff_analytics_overview",
    title: "Staff 360° Activity & Rankings",
    description:
      "گزارش عملکرد ۳۶۰ درجه همه پرسنل در بازه زمانی دلخواه: تعداد تماس و دقیقه مکالمه، ملاقات‌های حضوری، گزارش‌های CRM، ساعات فعالیت، مرخصی/اضافه‌کار/مساعده، تعداد و نوع فروش‌ها و رتبه‌بندی سودآورترین‌ها (ارقام سود و کمیسیون فقط برای مدیر کل).",
    scope: "analytics:read",
    inputSchema: {
      type: "object",
      properties: {
        startDate: { type: "string", description: "YYYY-MM-DD (اختیاری)" },
        endDate: { type: "string", description: "YYYY-MM-DD (اختیاری)" },
      },
    },
    execute: async (args, auth) => {
      const db = getPool();
      return computeStaffAnalytics(db, {
        startDate: parseIsoFilter(args.startDate),
        endDate: parseIsoFilter(args.endDate),
        includeProfit: auth.isAdmin,
      });
    },
  },
  {
    name: "staff_analytics_detail",
    title: "Single Staff Member 360° Drilldown",
    description:
      "جزئیات کامل عملکرد یک کارمند مشخص بر اساس نام کاربری یا نام کامل در بازه زمانی دلخواه (ارقام سود و کمیسیون فقط برای مدیر کل).",
    scope: "analytics:read",
    inputSchema: {
      type: "object",
      required: ["staff"],
      properties: {
        staff: { type: "string", description: "نام کاربری یا نام کامل پرسنل" },
        startDate: { type: "string" },
        endDate: { type: "string" },
      },
    },
    execute: async (args, auth) => {
      const db = getPool();
      return computeStaffAnalytics(db, {
        startDate: parseIsoFilter(args.startDate),
        endDate: parseIsoFilter(args.endDate),
        includeProfit: auth.isAdmin,
        targetQuery: String(args.staff || "").trim(),
      });
    },
  },

  // ===================================================================
  // 3. WordPress, WooCommerce & Blog
  // ===================================================================
  {
    name: "wp_posts_list",
    title: "List WordPress Blog Posts",
    description: "لیست مقالات وردپرس ذخیره‌شده در دیتابیس اتولید با فیلتر جستجو، دسته‌بندی یا برچسب.",
    scope: "wordpress:read",
    inputSchema: {
      type: "object",
      properties: {
        search: { type: "string" },
        status: { type: "string", description: "فقط مدیر کل می‌تواند پیش‌نویس‌ها را ببیند" },
        limit: { type: "integer", minimum: 1, maximum: 100, default: 25 },
      },
    },
    execute: async (args, auth) => {
      await ensureWordpressTables();
      const db = getPool();
      const limit = clampLimit(args.limit, 25, 100);
      const search = String(args.search || "").trim();
      const status = auth.isAdmin ? String(args.status || "").trim() : "publish";
      const where: string[] = [];
      const params: any[] = [];
      if (status) {
        where.push("status = ?");
        params.push(status);
      }
      if (search) {
        where.push("(title LIKE ? OR slug LIKE ? OR excerpt_html LIKE ?)");
        const like = `%${search}%`;
        params.push(like, like, like);
      }
      const sql = `SELECT wp_id, title, slug, status, post_date, link, categories_json, tags_json, featured_media_url, excerpt_html
        FROM \`wp_posts_cache\` ${where.length ? `WHERE ${where.join(" AND ")}` : ""}
        ORDER BY post_date DESC, wp_id DESC LIMIT ?`;
      params.push(limit);
      const [rows] = await db.execute<RowDataPacket[]>(sql, params);
      return {
        count: rows.length,
        posts: rows.map((r) => ({
          wpId: Number(r.wp_id),
          title: String(r.title || ""),
          slug: String(r.slug || ""),
          status: String(r.status || ""),
          postDate: r.post_date,
          link: r.link,
          featuredMediaUrl: r.featured_media_url,
          categories: safeJsonParse(r.categories_json, []),
          tags: safeJsonParse(r.tags_json, []),
          excerpt: String(r.excerpt_html || "").replace(/<[^>]+>/g, "").trim().slice(0, 260),
        })),
      };
    },
  },
  {
    name: "wp_post_get",
    title: "Get WordPress Post Details",
    description: "خواندن متن و امتیاز سئو یک مقاله وردپرس بر اساس wpId یا slug.",
    scope: "wordpress:read",
    inputSchema: {
      type: "object",
      properties: {
        wpId: { type: "integer" },
        slug: { type: "string" },
      },
    },
    execute: async (args, auth) => {
      await ensureWordpressTables();
      const db = getPool();
      const wpId = Number(args.wpId || 0);
      const slug = String(args.slug || "").trim();
      if (!wpId && !slug) throw new Error("ارسال wpId یا slug الزامی است.");
      const [rows] = wpId
        ? await db.execute<RowDataPacket[]>(`SELECT * FROM \`wp_posts_cache\` WHERE wp_id = ? LIMIT 1`, [wpId])
        : await db.execute<RowDataPacket[]>(`SELECT * FROM \`wp_posts_cache\` WHERE slug = ? LIMIT 1`, [slug]);
      const post = rows[0];
      if (!post) throw new Error("مقاله یافت نشد.");
      if (!auth.isAdmin && String(post.status) !== "publish") {
        throw new Error("دسترسی به مقالات منتشرنشده مجاز نیست.");
      }
      const [seoRows] = await db.execute<RowDataPacket[]>(
        `SELECT score, summary_json, analyzed_at FROM \`wp_seo_scores\` WHERE post_wp_id = ? LIMIT 1`,
        [Number(post.wp_id)]
      );
      return {
        wpId: Number(post.wp_id),
        title: post.title,
        slug: post.slug,
        status: post.status,
        postDate: post.post_date,
        link: post.link,
        featuredMediaUrl: post.featured_media_url,
        categories: safeJsonParse(post.categories_json, []),
        tags: safeJsonParse(post.tags_json, []),
        excerpt: post.excerpt_html,
        contentHtml: post.content_html,
        seo: seoRows[0]
          ? {
              score: Number(seoRows[0].score || 0),
              summary: safeJsonParse(seoRows[0].summary_json, {}),
              analyzedAt: seoRows[0].analyzed_at,
            }
          : null,
      };
    },
  },
  {
    name: "wp_taxonomies_list",
    title: "List WordPress Categories & Tags",
    description: "فهرست دسته‌بندی‌ها و برچسب‌های همگام‌سازی‌شده از وردپرس.",
    scope: "wordpress:read",
    inputSchema: { type: "object", properties: {} },
    execute: async () => {
      await ensureWordpressTables();
      const db = getPool();
      const [[categories], [tags]] = await Promise.all([
        db.query<RowDataPacket[]>(
          `SELECT wp_id, name, slug, parent, count, description FROM \`wp_categories_cache\` ORDER BY count DESC, name ASC LIMIT 200`
        ),
        db.query<RowDataPacket[]>(
          `SELECT wp_id, name, slug, count, description FROM \`wp_tags_cache\` ORDER BY count DESC, name ASC LIMIT 200`
        ),
      ]);
      return { categories, tags };
    },
  },
  {
    name: "wp_pages_list",
    title: "List WordPress & WooCommerce Pages",
    description: "لیست برگه‌ها و ساختار صفحات وردپرس و ووکامرس ذخیره‌شده در دیتابیس.",
    scope: "wordpress:read",
    inputSchema: {
      type: "object",
      properties: { limit: { type: "integer", minimum: 1, maximum: 100, default: 50 } },
    },
    execute: async (args, auth) => {
      await ensureWordpressTables();
      const db = getPool();
      const limit = clampLimit(args.limit, 50, 100);
      const [rows] = auth.isAdmin
        ? await db.execute<RowDataPacket[]>(
            `SELECT wp_id, parent, menu_order, title, slug, status, link, is_woocommerce_page FROM \`wp_pages_cache\` ORDER BY menu_order ASC, wp_id ASC LIMIT ?`,
            [limit]
          )
        : await db.execute<RowDataPacket[]>(
            `SELECT wp_id, parent, menu_order, title, slug, status, link, is_woocommerce_page FROM \`wp_pages_cache\` WHERE status = 'publish' ORDER BY menu_order ASC, wp_id ASC LIMIT ?`,
            [limit]
          );
      return { count: rows.length, pages: rows };
    },
  },
  {
    name: "wp_products_list",
    title: "List WooCommerce Products",
    description: "لیست محصولات فروشگاه ووکامرس همگام‌سازی‌شده در دیتابیس.",
    scope: "wordpress:read",
    inputSchema: {
      type: "object",
      properties: {
        search: { type: "string" },
        limit: { type: "integer", minimum: 1, maximum: 100, default: 30 },
      },
    },
    execute: async (args) => {
      await ensureWordpressTables();
      const db = getPool();
      const limit = clampLimit(args.limit, 30, 100);
      const search = String(args.search || "").trim();
      const [rows] = search
        ? await db.execute<RowDataPacket[]>(
            `SELECT wp_id, name, slug, status, type, price, regular_price, sale_price, stock_status, stock_quantity, sku, permalink FROM \`wp_products_cache\` WHERE name LIKE ? OR sku LIKE ? ORDER BY wp_id DESC LIMIT ?`,
            [`%${search}%`, `%${search}%`, limit]
          )
        : await db.execute<RowDataPacket[]>(
            `SELECT wp_id, name, slug, status, type, price, regular_price, sale_price, stock_status, stock_quantity, sku, permalink FROM \`wp_products_cache\` ORDER BY wp_id DESC LIMIT ?`,
            [limit]
          );
      return { count: rows.length, products: rows };
    },
  },
  {
    name: "wp_orders_list",
    title: "List WooCommerce Site Orders",
    description: "مشاهده سفارشات فروشگاه سایت (ووکامرس) ذخیره‌شده در اتولید.",
    scope: "wordpress:read",
    inputSchema: {
      type: "object",
      properties: {
        status: { type: "string" },
        limit: { type: "integer", minimum: 1, maximum: 100, default: 30 },
      },
    },
    execute: async (args, auth) => {
      if (!auth.isAdmin && !auth.scopes.has("orders:read")) {
        throw new Error("برای مشاهده سفارشات سایت نیاز به دسترسی مدیر یا orders:read است.");
      }
      await ensureWordpressTables();
      const db = getPool();
      const limit = clampLimit(args.limit, 30, 100);
      const status = String(args.status || "").trim();
      const [rows] = status
        ? await db.execute<RowDataPacket[]>(
            `SELECT * FROM \`wp_orders_cache\` WHERE status = ? ORDER BY date_created DESC, wp_id DESC LIMIT ?`,
            [status, limit]
          )
        : await db.execute<RowDataPacket[]>(
            `SELECT * FROM \`wp_orders_cache\` ORDER BY date_created DESC, wp_id DESC LIMIT ?`,
            [limit]
          );
      return { count: rows.length, orders: rows };
    },
  },
  {
    name: "wp_comments_list",
    title: "List WordPress Site Comments",
    description: "مشاهده دیدگاه‌ها و کامنت‌های مقالات سایت وردپرس.",
    scope: "wordpress:read",
    inputSchema: {
      type: "object",
      properties: {
        status: { type: "string" },
        limit: { type: "integer", minimum: 1, maximum: 100, default: 30 },
      },
    },
    execute: async (args) => {
      await ensureWordpressTables();
      const db = getPool();
      const limit = clampLimit(args.limit, 30, 100);
      const status = String(args.status || "").trim();
      const [rows] = status
        ? await db.execute<RowDataPacket[]>(
            `SELECT wp_id, post_id, parent, author_name, content_text, status, link, date_created FROM \`wp_comments_cache\` WHERE status = ? ORDER BY date_created DESC, wp_id DESC LIMIT ?`,
            [status, limit]
          )
        : await db.execute<RowDataPacket[]>(
            `SELECT wp_id, post_id, parent, author_name, content_text, status, link, date_created FROM \`wp_comments_cache\` ORDER BY date_created DESC, wp_id DESC LIMIT ?`,
            [limit]
          );
      return { count: rows.length, comments: rows };
    },
  },
  {
    name: "wp_content_ideas_list",
    title: "List SEO Content Gaps & Ideas",
    description: "مشاهده ایده‌های محتوا، تحلیل رقبا و گپ‌های محتوایی ذخیره‌شده در مرکز وردپرس.",
    scope: "wordpress:read",
    inputSchema: {
      type: "object",
      properties: {
        ideaType: { type: "string" },
        limit: { type: "integer", minimum: 1, maximum: 60, default: 25 },
      },
    },
    execute: async (args) => {
      await ensureWordpressTables();
      const db = getPool();
      const limit = clampLimit(args.limit, 25, 60);
      const ideaType = String(args.ideaType || "").trim();
      const [rows] = ideaType
        ? await db.execute<RowDataPacket[]>(
            `SELECT * FROM \`wp_content_ideas\` WHERE idea_type = ? ORDER BY id DESC LIMIT ?`,
            [ideaType, limit]
          )
        : await db.execute<RowDataPacket[]>(
            `SELECT * FROM \`wp_content_ideas\` ORDER BY id DESC LIMIT ?`,
            [limit]
          );
      return { count: rows.length, ideas: rows };
    },
  },
  {
    name: "wp_comment_moderate",
    title: "Moderate WordPress Comment (Admin Only)",
    description: "تغییر وضعیت یک دیدگاه در کش وردپرس (approve / hold / spam / trash — فقط مدیر کل).",
    scope: "wordpress:write",
    inputSchema: {
      type: "object",
      required: ["wpId", "status"],
      properties: {
        wpId: { type: "integer" },
        status: { type: "string", enum: ["approve", "approved", "hold", "spam", "trash"] },
      },
    },
    execute: async (args, auth) => {
      if (!auth.isAdmin) throw new Error("فقط مدیر کل مجاز به مدیریت دیدگاه‌های وردپرس است.");
      await ensureWordpressTables();
      const db = getPool();
      const wpId = Math.floor(Number(args.wpId || 0));
      const status = String(args.status || "").trim();
      if (!wpId) throw new Error("شناسه دیدگاه نامعتبر است.");
      if (status === "trash") {
        await db.execute(`DELETE FROM \`wp_comments_cache\` WHERE wp_id = ?`, [wpId]);
      } else {
        await db.execute(`UPDATE \`wp_comments_cache\` SET status = ? WHERE wp_id = ?`, [status, wpId]);
      }
      return { success: true, wpId, status };
    },
  },

  // ===================================================================
  // 4. Omnichannel Smart Messenger & WhatsApp
  // ===================================================================
  {
    name: "omnichannel_status",
    title: "Omnichannel Channels & Smart Bot Status",
    description:
      "وضعیت اتصال کانال‌های تلگرام، بله، واتساپ، چت سایت و تنظیمات پاسخگویی خودکار/هوش مصنوعی (بدون افشای هیچ توکن یا رمز عبور).",
    scope: "omnichannel:read",
    inputSchema: { type: "object", properties: {} },
    execute: async (_args, auth) => {
      await ensureOmnichannelTables();
      await ensureWhatsappTables();
      const db = getPool();
      const [[cfgRows], [channels], [waRows]] = await Promise.all([
        db.query<RowDataPacket[]>(`SELECT * FROM \`omni_bot_config\` WHERE id = 1 LIMIT 1`),
        db.query<RowDataPacket[]>(
          `SELECT id, platform, chat_id, title, username, chat_type, is_active FROM \`omni_channels\` ORDER BY platform, title LIMIT 200`
        ),
        auth.isAdmin
          ? db.query<RowDataPacket[]>(
              `SELECT username, status, phone, push_name, updated_at FROM \`wa_sessions\` ORDER BY updated_at DESC LIMIT 100`
            )
          : db.execute<RowDataPacket[]>(
              `SELECT username, status, phone, push_name, updated_at FROM \`wa_sessions\` WHERE username = ? LIMIT 1`,
              [auth.username]
            ),
      ]);
      const cfg: Record<string, any> = cfgRows[0] || {};
      return {
        bots: {
          telegramConfigured: Boolean(cfg.telegram_bot_token),
          telegramProxyEnabled: Boolean(cfg.telegram_proxy_enabled),
          telegramPollingEnabled: Boolean(cfg.telegram_polling_enabled),
          baleConfigured: Boolean(cfg.bale_bot_token),
          balePollingEnabled: Boolean(cfg.bale_polling_enabled),
          autoReplyEnabled: Boolean(cfg.auto_reply_enabled),
          aiEnabled: Boolean(cfg.ai_enabled),
          aiIncludeInventory: Boolean(cfg.ai_include_inventory),
          aiIncludePrices: Boolean(cfg.ai_include_prices),
          globalOverrideEnabled: Boolean(cfg.global_override_enabled),
          chatboxEnabled: Boolean(cfg.chatbox_enabled),
          chatboxTitle: String(cfg.chatbox_title || "پشتیبانی آنلاین"),
        },
        channels,
        whatsappSessions: waRows,
      };
    },
  },
  {
    name: "omnichannel_conversations_list",
    title: "List Unified Inbox Conversations",
    description: "فهرست چت‌های مرکز پیام یکپارچه (تلگرام، بله، واتساپ، چت سایت).",
    scope: "omnichannel:read",
    inputSchema: {
      type: "object",
      properties: {
        channel: { type: "string", enum: ["telegram", "bale", "whatsapp", "chatbox"] },
        search: { type: "string" },
        limit: { type: "integer", minimum: 1, maximum: 100, default: 30 },
      },
    },
    execute: async (args, auth) => {
      await ensureOmnichannelTables();
      const db = getPool();
      const limit = clampLimit(args.limit, 30, 100);
      const where: string[] = [];
      const params: any[] = [];
      if (args.channel) {
        where.push("channel = ?");
        params.push(String(args.channel));
      }
      if (!auth.isAdmin) {
        where.push("(channel <> 'whatsapp' OR owner_username = ?)");
        params.push(auth.username);
      }
      const search = String(args.search || "").trim();
      if (search) {
        where.push("(display_name LIKE ? OR phone LIKE ? OR last_message_text LIKE ?)");
        const like = `%${search}%`;
        params.push(like, like, like);
      }
      const [rows] = await db.execute<RowDataPacket[]>(
        `SELECT id, channel, external_chat_id, owner_username, display_name, username_handle, phone, crm_contact_id, last_message_text, last_message_at, unread_count, ai_paused, status
         FROM \`omni_conversations\`
         ${where.length ? `WHERE ${where.join(" AND ")}` : ""}
         ORDER BY last_message_at DESC, id DESC LIMIT ?`,
        [...params, limit]
      );
      return { count: rows.length, conversations: rows };
    },
  },
  {
    name: "omnichannel_messages_list",
    title: "List Conversation Messages",
    description: "خواندن پیام‌های یک گفتگوی خاص در مرکز پیام یکپارچه.",
    scope: "omnichannel:read",
    inputSchema: {
      type: "object",
      required: ["conversationId"],
      properties: {
        conversationId: { type: "integer" },
        limit: { type: "integer", minimum: 1, maximum: 100, default: 40 },
      },
    },
    execute: async (args, auth) => {
      await ensureOmnichannelTables();
      const db = getPool();
      const convId = Math.floor(Number(args.conversationId || 0));
      const [convRows] = await db.execute<RowDataPacket[]>(
        `SELECT id, channel, owner_username, display_name FROM \`omni_conversations\` WHERE id = ? LIMIT 1`,
        [convId]
      );
      const conv = convRows[0];
      if (!conv) throw new Error("گفتگو یافت نشد.");
      if (conv.channel === "whatsapp" && !auth.isAdmin && conv.owner_username && conv.owner_username !== auth.username) {
        throw new Error("دسترسی به این گفتگوی واتساپ مجاز نیست.");
      }
      const [rows] = await db.execute<RowDataPacket[]>(
        `SELECT id, direction, sender_type, sender_name, message_type, text_content, media_url, media_mime, media_filename, status, created_at
         FROM \`omni_messages\` WHERE conversation_id = ? ORDER BY id DESC LIMIT ?`,
        [convId, clampLimit(args.limit, 40, 100)]
      );
      return { conversation: conv, count: rows.length, messages: rows.reverse() };
    },
  },
  {
    name: "omnichannel_rules_list",
    title: "List Smart Auto-Reply Rules",
    description: "مشاهده قوانین پاسخگویی خودکار کلیدواژه‌ای در مرکز پیام.",
    scope: "omnichannel:read",
    inputSchema: { type: "object", properties: {} },
    execute: async () => {
      await ensureOmnichannelTables();
      const db = getPool();
      const [rows] = await db.query<RowDataPacket[]>(
        `SELECT id, name, enabled, priority, channel, match_type, trigger_keyword, reply_text, include_inventory, include_prices, updated_at
         FROM \`omni_auto_reply_rules\` ORDER BY priority DESC, id ASC LIMIT 200`
      );
      return { count: rows.length, rules: rows };
    },
  },
  {
    name: "omnichannel_broadcast_logs_list",
    title: "List Channel Broadcast Logs",
    description: "تاریخچه ارسال پست و محتوا به کانال‌ها و گروه‌های تلگرام و بله.",
    scope: "omnichannel:read",
    inputSchema: {
      type: "object",
      properties: { limit: { type: "integer", minimum: 1, maximum: 60, default: 20 } },
    },
    execute: async (args) => {
      await ensureOmnichannelTables();
      const db = getPool();
      const [rows] = await db.execute<RowDataPacket[]>(
        `SELECT id, platform, target_chat_ids_json, media_type, text_content, media_url, sent_by, created_at
         FROM \`omni_broadcast_logs\` ORDER BY id DESC LIMIT ?`,
        [clampLimit(args.limit, 20, 60)]
      );
      return { count: rows.length, logs: rows };
    },
  },
  {
    name: "omnichannel_send_reply",
    title: "Send Reply in Unified Inbox",
    description: "ارسال پیام متنی یا رسانه‌ای به یک گفتگوی تلگرام، بله، واتساپ یا چت سایت از طریق مرکز پیام یکپارچه.",
    scope: "omnichannel:write",
    inputSchema: {
      type: "object",
      required: ["conversationId", "text"],
      properties: {
        conversationId: { type: "integer" },
        text: { type: "string" },
        mediaType: { type: "string", enum: ["text", "photo", "video", "voice", "audio", "document"] },
        mediaUrl: { type: "string" },
      },
    },
    execute: async (args, auth) => {
      const convId = Math.floor(Number(args.conversationId || 0));
      if (!convId) throw new Error("شناسه گفتگو الزامی است.");
      const result = await sendOutboundToConversation(convId, {
        text: String(args.text || "").trim(),
        mediaType: (args.mediaType as OmniMediaType) || "text",
        mediaUrl: args.mediaUrl ? String(args.mediaUrl).trim() : undefined,
        senderType: "agent",
        senderName: auth.fullName,
        ownerUsername: auth.username,
        isAdmin: auth.isAdmin,
      });
      return { success: true, ...result };
    },
  },

  // ===================================================================
  // 5. HR Extended (Timesheets, Overtime, Salary Advance, Minutes, Corrective, Activities, Org Chart)
  // ===================================================================
  {
    name: "hr_timesheets_list",
    title: "List Employee Timesheets & Attendance",
    description: "مشاهده کارکرد و حضور و غیاب پرسنل.",
    scope: "hr:read",
    inputSchema: {
      type: "object",
      properties: { limit: { type: "integer", minimum: 1, maximum: 100, default: 30 } },
    },
    execute: async (args) => {
      const db = getPool();
      const rows = await safeQueryTable(db, "employee_timesheets", (t) => ({
        sql: `SELECT * FROM \`${t}\` ORDER BY id DESC LIMIT ?`,
        params: [clampLimit(args.limit, 30, 100)],
      }));
      return { count: rows.length, timesheets: rows };
    },
  },
  {
    name: "hr_overtime_list",
    title: "List Overtime Requests",
    description: "فهرست درخواست‌های اضافه‌کاری پرسنل.",
    scope: "hr:read",
    inputSchema: {
      type: "object",
      properties: { limit: { type: "integer", minimum: 1, maximum: 100, default: 30 } },
    },
    execute: async (args) => {
      const db = getPool();
      const rows = await safeQueryTable(db, "OverTime", (t) => ({
        sql: `SELECT * FROM \`${t}\` ORDER BY id DESC LIMIT ?`,
        params: [clampLimit(args.limit, 30, 100)],
      }));
      return { count: rows.length, overtime: rows };
    },
  },
  {
    name: "hr_overtime_create",
    title: "Create Overtime Request",
    description: "ثبت درخواست اضافه‌کاری جدید برای یک کارمند.",
    scope: "hr:write",
    inputSchema: {
      type: "object",
      required: ["requesterName", "hours", "date"],
      properties: {
        requesterName: { type: "string" },
        hours: { type: "number" },
        date: { type: "string" },
        reason: { type: "string" },
      },
    },
    execute: async (args, auth) => {
      const { row } = await insertRow(
        "OverTime",
        ["hours", "status", "requesterName", "date", "reason"],
        {
          requesterName: String(args.requesterName).trim(),
          hours: Number(args.hours || 0),
          date: String(args.date).trim(),
          reason: String(args.reason || "").trim(),
          status: "PENDING",
        },
        toSession(auth)
      );
      return { success: true, overtime: row };
    },
  },
  {
    name: "hr_salary_advances_list",
    title: "List Salary Advance Requests",
    description: "فهرست درخواست‌های مساعده حقوق پرسنل.",
    scope: "hr:read",
    inputSchema: {
      type: "object",
      properties: { limit: { type: "integer", minimum: 1, maximum: 100, default: 30 } },
    },
    execute: async (args, auth) => {
      const db = getPool();
      const rows = await safeQueryTable(db, "SalaryAdvance", (t) => ({
        sql: `SELECT * FROM \`${t}\` ORDER BY id DESC LIMIT ?`,
        params: [clampLimit(args.limit, 30, 100)],
      }));
      const filtered = auth.isAdmin
        ? rows
        : rows.filter((r) => normFa(r.requesterName).includes(normFa(auth.fullName)));
      return { count: filtered.length, advances: filtered };
    },
  },
  {
    name: "hr_salary_advance_create",
    title: "Create Salary Advance Request",
    description: "ثبت درخواست مساعده حقوق جدید.",
    scope: "hr:write",
    inputSchema: {
      type: "object",
      required: ["requesterName", "amount"],
      properties: {
        requesterName: { type: "string" },
        amount: { type: "number" },
        targetDate: { type: "string" },
        reason: { type: "string" },
        notes: { type: "string" },
      },
    },
    execute: async (args, auth) => {
      const { row } = await insertRow(
        "SalaryAdvance",
        ["amount", "status", "requesterName", "reason", "notes", "targetDate"],
        {
          requesterName: String(args.requesterName).trim(),
          amount: Number(args.amount || 0),
          targetDate: String(args.targetDate || "").trim(),
          reason: String(args.reason || "").trim(),
          notes: String(args.notes || "").trim(),
          status: "PENDING",
        },
        toSession(auth)
      );
      return { success: true, salaryAdvance: row };
    },
  },
  {
    name: "hr_meeting_minutes_list",
    title: "List Meeting Minutes",
    description: "لیست و جستجوی صورتجلسات سازمانی با قابلیت فیلتر موضوعی (مدیریتی، مالی، فروش، فنی، عمومی)، فیلتر محرمانه و جستجو در متن.",
    scope: "hr:read",
    inputSchema: {
      type: "object",
      properties: {
        limit: { type: "integer", minimum: 1, maximum: 200, default: 50 },
        category: { type: "string", description: "دسته‌بندی موضوعی (مدیریتی، مالی، فروش، فنی، عمومی)" },
        search: { type: "string", description: "جستجو در عنوان، حاضرین، مهمانان خارج سازمان یا مصوبات" },
        isPrivate: { type: "boolean", description: "فیلتر بر اساس محرمانه بودن جلسه" },
      },
    },
    execute: async (args, auth) => {
      const db = getPool();
      await ensureMeetingsSchema(db);
      const actualTable = await resolveActualTableName(db, "meetings");
      const [rows] = await db.query<RowDataPacket[]>(
        `SELECT * FROM \`${actualTable}\` ORDER BY id DESC LIMIT 500`
      );

      const isAdminOrGm =
        Boolean(auth.isAdmin) || auth.permissionLevel === 0 || auth.permissionLevel >= 10;
      const userLower = (auth.username || "").toLowerCase();

      // Enforce access control for private meetings
      let visible = rows.filter((r) => {
        if (isAdminOrGm) return true;
        const isPriv = Number(r.is_private || 0) === 1 || r.is_private === true;
        if (!isPriv) return true;
        const creator = String(r.created_by || "").trim().toLowerCase();
        if (creator && creator === userLower) return true;
        const allowed = String(r.allowed_usernames || "").toLowerCase();
        return allowed.includes(userLower);
      });

      if (args.category && typeof args.category === "string" && args.category.trim() !== "همه") {
        const cat = args.category.trim();
        visible = visible.filter((r) => String(r.category || "عمومی").trim() === cat);
      }

      if (args.isPrivate !== undefined) {
        const targetPriv = Boolean(args.isPrivate);
        visible = visible.filter(
          (r) => Boolean(Number(r.is_private || 0) === 1 || r.is_private === true) === targetPriv
        );
      }

      if (args.search && typeof args.search === "string" && args.search.trim()) {
        const q = args.search.trim().toLowerCase();
        visible = visible.filter(
          (r) =>
            String(r.title || "").toLowerCase().includes(q) ||
            String(r.attendees || "").toLowerCase().includes(q) ||
            String(r.decisions || "").toLowerCase().includes(q) ||
            String(r.external_attendees || "").toLowerCase().includes(q)
        );
      }

      const limit = clampLimit(args.limit, 50, 200);
      const sliced = visible.slice(0, limit);

      const mapped = sliced.map((r) => {
        let parsedExt: any = [];
        try {
          parsedExt = r.external_attendees ? JSON.parse(r.external_attendees) : [];
        } catch {
          parsedExt = r.external_attendees ? [{ name: String(r.external_attendees), phone: "" }] : [];
        }
        return {
          id: Number(r.id),
          title: String(r.title || ""),
          date: String(r.date || ""),
          attendees: String(r.attendees || ""),
          externalAttendees: parsedExt,
          decisions: String(r.decisions || ""),
          category: String(r.category || "عمومی"),
          isPrivate: Boolean(Number(r.is_private || 0) === 1 || r.is_private === true),
          allowedUsernames: String(r.allowed_usernames || ""),
          createdBy: String(r.created_by || ""),
          createdByName: String(r.created_by_name || ""),
          createdAt: r.created_at || null,
          updatedAt: r.updated_at || null,
        };
      });

      return {
        count: mapped.length,
        totalAccessible: visible.length,
        meetings: mapped,
      };
    },
  },
  {
    name: "hr_meeting_minutes_get",
    title: "Get Meeting Minute Details",
    description: "دریافت اطلاعات و مصوبات کامل یک صورتجلسه با شناسه (ID).",
    scope: "hr:read",
    inputSchema: {
      type: "object",
      required: ["id"],
      properties: {
        id: { type: "integer", description: "شناسه عددی صورتجلسه" },
      },
    },
    execute: async (args, auth) => {
      const db = getPool();
      await ensureMeetingsSchema(db);
      const actualTable = await resolveActualTableName(db, "meetings");
      const [rows] = await db.execute<RowDataPacket[]>(
        `SELECT * FROM \`${actualTable}\` WHERE id = ? LIMIT 1`,
        [args.id]
      );
      if (!rows.length) {
        return { error: "صورتجلسه مورد نظر یافت نشد." };
      }
      const r = rows[0];
      const isAdminOrGm =
        Boolean(auth.isAdmin) || auth.permissionLevel === 0 || auth.permissionLevel >= 10;
      const userLower = (auth.username || "").toLowerCase();
      const isPriv = Number(r.is_private || 0) === 1 || r.is_private === true;

      if (isPriv && !isAdminOrGm) {
        const creator = String(r.created_by || "").trim().toLowerCase();
        const allowed = String(r.allowed_usernames || "").toLowerCase();
        if (creator !== userLower && !allowed.includes(userLower)) {
          return { error: "شما اجازه دسترسی به این صورتجلسه محرمانه را ندارید." };
        }
      }

      let parsedExt: any = [];
      try {
        parsedExt = r.external_attendees ? JSON.parse(r.external_attendees) : [];
      } catch {
        parsedExt = r.external_attendees ? [{ name: String(r.external_attendees), phone: "" }] : [];
      }

      return {
        meeting: {
          id: Number(r.id),
          title: String(r.title || ""),
          date: String(r.date || ""),
          attendees: String(r.attendees || ""),
          externalAttendees: parsedExt,
          decisions: String(r.decisions || ""),
          category: String(r.category || "عمومی"),
          isPrivate: isPriv,
          allowedUsernames: String(r.allowed_usernames || ""),
          createdBy: String(r.created_by || ""),
          createdByName: String(r.created_by_name || ""),
          createdAt: r.created_at || null,
          updatedAt: r.updated_at || null,
        },
      };
    },
  },
  {
    name: "hr_meeting_minutes_create",
    title: "Create Meeting Minutes",
    description: "ثبت صورتجلسه جدید سازمانی با عنوان، تاریخ، حاضرین پرسنل، مهمانان خارج سازمان (نام و شماره تماس)، مصوبات، دسته‌بندی موضوعی و تعیین سطح محرمانگی.",
    scope: "hr:write",
    inputSchema: {
      type: "object",
      required: ["title", "date", "decisions"],
      properties: {
        title: { type: "string", description: "موضوع جلسه" },
        date: { type: "string", description: "تاریخ جلسه (شمسی مانند 1405/04/12 یا میلادی)" },
        decisions: { type: "string", description: "شرح کامل مذاکرات، تصمیمات و مصوبات" },
        category: {
          type: "string",
          description: "دسته‌بندی موضوعی (مدیریتی، مالی، فروش، فنی، عمومی)",
          enum: ["مدیریتی", "مالی", "فروش", "فنی", "عمومی"],
          default: "عمومی",
        },
        attendees: {
          description: "لیست نام حاضرین پرسنل (رشته متنی یا آرایه‌ای از اسامی پرسنل)",
        },
        externalAttendees: {
          description: "حاضرین و مهمانان خارج از سازمان. می‌تواند آرایه‌ای از آبجکت‌ها [{ name, phone, note }] یا متن باشد.",
        },
        isPrivate: { type: "boolean", description: "جلسه محرمانه / محدود", default: false },
        allowedUsernames: {
          description: "نام کاربری پرسنل مجاز به مشاهده جلسه محرمانه (متن با کاما یا آرایه)",
        },
      },
    },
    execute: async (args, auth) => {
      const db = getPool();
      await ensureMeetingsSchema(db);
      const actualTable = await resolveActualTableName(db, "meetings");

      const formatAttendees = (val: any): string => {
        if (!val) return "";
        if (Array.isArray(val)) return val.map((v) => String(v).trim()).filter(Boolean).join("، ");
        return String(val).trim();
      };

      const formatAllowed = (val: any): string => {
        if (!val) return "";
        if (Array.isArray(val))
          return val.map((v) => String(v).trim().toLowerCase()).filter(Boolean).join(", ");
        return String(val).trim();
      };

      const formatExternal = (val: any): string => {
        if (!val) return "";
        if (Array.isArray(val)) {
          const list = val
            .map((item) => {
              if (typeof item === "string") return { name: item.trim(), phone: "" };
              return {
                name: String(item?.name || "").trim(),
                phone: String(item?.phone || "").trim(),
                note: item?.note ? String(item.note).trim() : undefined,
              };
            })
            .filter((item) => item.name);
          return list.length ? JSON.stringify(list) : "";
        }
        if (typeof val === "object") return JSON.stringify([val]);
        return String(val).trim();
      };

      const attendeesStr = formatAttendees(args.attendees);
      const allowedStr = formatAllowed(args.allowedUsernames);
      const externalStr = formatExternal(args.externalAttendees);
      const isPriv = Boolean(args.isPrivate);

      const { row } = await insertRow(
        actualTable,
        [
          "title",
          "date",
          "attendees",
          "decisions",
          "category",
          "is_private",
          "allowed_usernames",
          "external_attendees",
          "created_by",
          "created_by_name",
        ],
        {
          title: String(args.title).trim(),
          date: String(args.date).trim(),
          attendees: attendeesStr,
          decisions: String(args.decisions).trim(),
          category: String(args.category || "عمومی").trim(),
          is_private: isPriv ? 1 : 0,
          allowed_usernames: allowedStr,
          external_attendees: externalStr,
          created_by: auth.username,
          created_by_name: auth.fullName || auth.username,
        },
        toSession(auth)
      );

      return {
        success: true,
        meeting: {
          id: Number(row.id),
          title: row.title,
          date: row.date,
          attendees: row.attendees,
          externalAttendees: externalStr,
          decisions: row.decisions,
          category: row.category,
          isPrivate: isPriv,
          allowedUsernames: allowedStr,
          createdBy: auth.username,
          createdByName: auth.fullName || auth.username,
        },
      };
    },
  },
  {
    name: "hr_meeting_minutes_update",
    title: "Update Meeting Minutes",
    description: "ویرایش و بروزرسانی اطلاعات یک صورتجلسه موجود با شناسه (ID).",
    scope: "hr:write",
    inputSchema: {
      type: "object",
      required: ["id"],
      properties: {
        id: { type: "integer", description: "شناسه صورتجلسه" },
        title: { type: "string" },
        date: { type: "string" },
        decisions: { type: "string" },
        category: { type: "string", enum: ["مدیریتی", "مالی", "فروش", "فنی", "عمومی"] },
        attendees: { description: "لیست حاضرین پرسنل (متن یا آرایه)" },
        externalAttendees: { description: "مهمانان خارج از سازمان" },
        isPrivate: { type: "boolean" },
        allowedUsernames: { description: "پرسنل مجاز به مشاهده" },
      },
    },
    execute: async (args, auth) => {
      const db = getPool();
      await ensureMeetingsSchema(db);
      const actualTable = await resolveActualTableName(db, "meetings");
      const [existing] = await db.execute<RowDataPacket[]>(
        `SELECT * FROM \`${actualTable}\` WHERE id = ? LIMIT 1`,
        [args.id]
      );
      if (!existing.length) {
        return { error: "صورتجلسه مورد نظر یافت نشد." };
      }
      const r = existing[0];
      const isAdminOrGm =
        Boolean(auth.isAdmin) || auth.permissionLevel === 0 || auth.permissionLevel >= 10;
      if (!isAdminOrGm && String(r.created_by || "").trim() !== auth.username) {
        return { error: "شما اجازه ویرایش این صورتجلسه را ندارید." };
      }

      const formatAttendees = (val: any): string => {
        if (val === undefined) return r.attendees;
        if (!val) return "";
        if (Array.isArray(val)) return val.map((v) => String(v).trim()).filter(Boolean).join("، ");
        return String(val).trim();
      };

      const formatAllowed = (val: any): string => {
        if (val === undefined) return r.allowed_usernames;
        if (!val) return "";
        if (Array.isArray(val))
          return val.map((v) => String(v).trim().toLowerCase()).filter(Boolean).join(", ");
        return String(val).trim();
      };

      const formatExternal = (val: any): string => {
        if (val === undefined) return r.external_attendees;
        if (!val) return "";
        if (Array.isArray(val)) {
          const list = val
            .map((item) => {
              if (typeof item === "string") return { name: item.trim(), phone: "" };
              return {
                name: String(item?.name || "").trim(),
                phone: String(item?.phone || "").trim(),
                note: item?.note ? String(item.note).trim() : undefined,
              };
            })
            .filter((item) => item.name);
          return list.length ? JSON.stringify(list) : "";
        }
        if (typeof val === "object") return JSON.stringify([val]);
        return String(val).trim();
      };

      const updatePayload: Record<string, any> = {};
      if (args.title !== undefined) updatePayload.title = String(args.title).trim();
      if (args.date !== undefined) updatePayload.date = String(args.date).trim();
      if (args.decisions !== undefined) updatePayload.decisions = String(args.decisions).trim();
      if (args.category !== undefined) updatePayload.category = String(args.category).trim();
      if (args.attendees !== undefined) updatePayload.attendees = formatAttendees(args.attendees);
      if (args.isPrivate !== undefined) updatePayload.is_private = args.isPrivate ? 1 : 0;
      if (args.allowedUsernames !== undefined)
        updatePayload.allowed_usernames = formatAllowed(args.allowedUsernames);
      if (args.externalAttendees !== undefined)
        updatePayload.external_attendees = formatExternal(args.externalAttendees);

      await updateRowById(
        actualTable,
        "id",
        args.id,
        [
          "title",
          "date",
          "attendees",
          "decisions",
          "category",
          "is_private",
          "allowed_usernames",
          "external_attendees",
        ],
        updatePayload,
        toSession(auth)
      );

      return { success: true, updatedId: args.id, updatedFields: Object.keys(updatePayload) };
    },
  },
  {
    name: "hr_meeting_minutes_delete",
    title: "Delete Meeting Minutes",
    description: "حذف یک صورتجلسه با شناسه (ID). فقط ایجادکننده یا مدیر کل مجاز به حذف است.",
    scope: "hr:write",
    inputSchema: {
      type: "object",
      required: ["id"],
      properties: {
        id: { type: "integer", description: "شناسه صورتجلسه برای حذف" },
      },
    },
    execute: async (args, auth) => {
      const db = getPool();
      await ensureMeetingsSchema(db);
      const actualTable = await resolveActualTableName(db, "meetings");
      const [existing] = await db.execute<RowDataPacket[]>(
        `SELECT * FROM \`${actualTable}\` WHERE id = ? LIMIT 1`,
        [args.id]
      );
      if (!existing.length) {
        return { error: "صورتجلسه مورد نظر یافت نشد." };
      }
      const r = existing[0];
      const isAdminOrGm =
        Boolean(auth.isAdmin) || auth.permissionLevel === 0 || auth.permissionLevel >= 10;
      if (!isAdminOrGm && String(r.created_by || "").trim() !== auth.username) {
        return { error: "شما اجازه حذف این صورتجلسه را ندارید." };
      }

      await deleteRowById(actualTable, "id", args.id);
      return { success: true, deletedId: args.id };
    },
  },
  {
    name: "hr_corrective_actions_list",
    title: "List Corrective Actions",
    description: "لیست اقدامات اصلاحی و پیشگیرانه ثبت‌شده.",
    scope: "hr:read",
    inputSchema: {
      type: "object",
      properties: { limit: { type: "integer", minimum: 1, maximum: 100, default: 25 } },
    },
    execute: async (args) => {
      const db = getPool();
      const rows = await safeQueryTable(db, "CorrectiveActions", (t) => ({
        sql: `SELECT * FROM \`${t}\` ORDER BY id DESC LIMIT ?`,
        params: [clampLimit(args.limit, 25, 100)],
      }));
      return { count: rows.length, actions: rows };
    },
  },
  {
    name: "hr_corrective_actions_create",
    title: "Create Corrective Action",
    description: "ثبت اقدام اصلاحی جدید.",
    scope: "hr:write",
    inputSchema: {
      type: "object",
      required: ["title", "responsiblePerson"],
      properties: {
        title: { type: "string" },
        description: { type: "string" },
        responsiblePerson: { type: "string" },
        dueDate: { type: "string" },
        priority: { type: "string" },
        department: { type: "string" },
        actionPlan: { type: "string" },
      },
    },
    execute: async (args, auth) => {
      const { row } = await insertRow(
        "CorrectiveActions",
        ["title", "description", "responsiblePerson", "dueDate", "priority", "department", "status", "registeredBy", "actionPlan"],
        {
          title: String(args.title).trim(),
          description: String(args.description || "").trim(),
          responsiblePerson: String(args.responsiblePerson).trim(),
          dueDate: String(args.dueDate || "").trim(),
          priority: String(args.priority || "MEDIUM").trim(),
          department: String(args.department || "").trim(),
          status: "OPEN",
          registeredBy: auth.fullName,
          actionPlan: String(args.actionPlan || "").trim(),
        },
        toSession(auth)
      );
      return { success: true, action: row };
    },
  },
  {
    name: "hr_activities_list",
    title: "List Staff Tasks & Activity Logs",
    description: "مشاهده پروژه‌ها، تسک‌ها و گزارش ساعات فعالیت ثبت‌شده پرسنل.",
    scope: "hr:read",
    inputSchema: {
      type: "object",
      properties: {
        username: { type: "string" },
        limit: { type: "integer", minimum: 1, maximum: 100, default: 30 },
      },
    },
    execute: async (args) => {
      await ensureAppTables(getPool);
      const db = getPool();
      const limit = clampLimit(args.limit, 30, 100);
      const username = String(args.username || "").trim();
      const [tasks, logs] = await Promise.all([
        username
          ? safeQueryTable(db, "activity_tasks", (t) => ({
              sql: `SELECT id, project_id, title, assignee_username, status, updated_at FROM \`${t}\` WHERE assignee_username = ? ORDER BY updated_at DESC LIMIT ?`,
              params: [username, limit],
            }))
          : safeQueryTable(db, "activity_tasks", (t) => ({
              sql: `SELECT id, project_id, title, assignee_username, status, updated_at FROM \`${t}\` ORDER BY updated_at DESC LIMIT ?`,
              params: [limit],
            })),
        username
          ? safeQueryTable(db, "activity_logs", (t) => ({
              sql: `SELECT id, project_id, task_id, username, date_jalali, duration_minutes, payload_json, updated_at FROM \`${t}\` WHERE username = ? ORDER BY updated_at DESC LIMIT ?`,
              params: [username, limit],
            }))
          : safeQueryTable(db, "activity_logs", (t) => ({
              sql: `SELECT id, project_id, task_id, username, date_jalali, duration_minutes, payload_json, updated_at FROM \`${t}\` ORDER BY updated_at DESC LIMIT ?`,
              params: [limit],
            })),
      ]);
      return { tasksCount: tasks.length, logsCount: logs.length, tasks, logs };
    },
  },
  {
    name: "hr_org_chart_list",
    title: "List Organization Chart",
    description: "مشاهده ساختار و چارت سازمانی پرسنل و دپارتمان‌ها.",
    scope: "hr:read",
    inputSchema: { type: "object", properties: {} },
    execute: async () => {
      await ensureAppTables(getPool);
      const db = getPool();
      const rows = await safeQueryTable(db, "org_chart_nodes", (t) => ({
        sql: `SELECT id, parent_id, department, username, position_title, level FROM \`${t}\` ORDER BY level ASC, department ASC LIMIT 300`,
      }));
      return { count: rows.length, nodes: rows };
    },
  },
  {
    name: "hr_anonymous_feedback_list",
    title: "List Anonymous Staff Suggestions (Admin Only)",
    description: "خواندن پیشنهادات و پیام‌های ناشناس پرسنل (فقط مدیر کل).",
    scope: "admin:read",
    inputSchema: {
      type: "object",
      properties: { limit: { type: "integer", minimum: 1, maximum: 100, default: 25 } },
    },
    execute: async (args, auth) => {
      if (!auth.isAdmin) throw new Error("فقط مدیر کل مجاز به مشاهده پیشنهادات ناشناس است.");
      const db = getPool();
      const rows = await safeQueryTable(db, "messages", (t) => ({
        sql: `SELECT * FROM \`${t}\` ORDER BY id DESC LIMIT ?`,
        params: [clampLimit(args.limit, 25, 100)],
      }));
      return { count: rows.length, suggestions: rows };
    },
  },

  // ===================================================================
  // 6. CRM, Support Tickets & Surveys Extended
  // ===================================================================
  {
    name: "crm_journals_list",
    title: "List CRM Customer Journals",
    description: "مشاهده یادداشت‌ها و گزارش‌های پیگیری مشتریان (ژورنال CRM).",
    scope: "crm:read",
    inputSchema: {
      type: "object",
      properties: {
        userId: { type: "string" },
        limit: { type: "integer", minimum: 1, maximum: 100, default: 30 },
      },
    },
    execute: async (args) => {
      const db = getPool();
      const limit = clampLimit(args.limit, 30, 100);
      const userId = String(args.userId || "").trim();
      const rows = userId
        ? await safeQueryTable(db, "customerjournal", (t) => ({
            sql: `SELECT * FROM \`${t}\` WHERE userId = ? ORDER BY 1 DESC LIMIT ?`,
            params: [userId, limit],
          }))
        : await safeQueryTable(db, "customerjournal", (t) => ({
            sql: `SELECT * FROM \`${t}\` ORDER BY 1 DESC LIMIT ?`,
            params: [limit],
          }));
      return { count: rows.length, journals: rows };
    },
  },
  {
    name: "crm_journal_create",
    title: "Create CRM Customer Journal Entry",
    description: "ثبت یادداشت پیگیری یا گزارش جدید در ژورنال CRM مشتری.",
    scope: "crm:write",
    inputSchema: {
      type: "object",
      required: ["userId", "content"],
      properties: {
        userId: { type: "string" },
        content: { type: "string" },
      },
    },
    execute: async (args, auth) => {
      const { row } = await insertRow(
        "customerjournal",
        ["userId", "content", "author"],
        {
          userId: String(args.userId).trim(),
          content: String(args.content).trim(),
          author: auth.fullName,
        },
        toSession(auth)
      );
      return { success: true, journal: row };
    },
  },
  {
    name: "crm_meeting_create",
    title: "Schedule CRM Customer Meeting",
    description: "ثبت جلسه یا ملاقات حضوری جدید با مشتری در CRM.",
    scope: "crm:write",
    inputSchema: {
      type: "object",
      required: ["customerId", "meetingDate"],
      properties: {
        customerId: { type: "string" },
        meetingDate: { type: "string" },
        meetingTime: { type: "string" },
        location: { type: "string" },
        meetingStage: { type: "string" },
        resultNotes: { type: "string" },
      },
    },
    execute: async (args, auth) => {
      const { row } = await insertRow(
        "crm_meetings",
        ["customer_id", "agent_name", "meeting_stage", "meeting_date", "meeting_time", "location", "result_notes"],
        {
          customer_id: String(args.customerId).trim(),
          agent_name: auth.fullName,
          meeting_stage: String(args.meetingStage || "SCHEDULED").trim(),
          meeting_date: String(args.meetingDate).trim(),
          meeting_time: String(args.meetingTime || "").trim(),
          location: String(args.location || "نمایشگاه").trim(),
          result_notes: String(args.resultNotes || "").trim(),
        },
        toSession(auth)
      );
      return { success: true, meeting: row };
    },
  },
  {
    name: "crm_tickets_list",
    title: "List Customer Request & Complaint Tickets",
    description: "مشاهده درخواست‌ها و شکایات مشتریان ثبت‌شده در مرکز تیکت.",
    scope: "operations:read",
    inputSchema: {
      type: "object",
      properties: {
        status: { type: "string" },
        limit: { type: "integer", minimum: 1, maximum: 100, default: 30 },
      },
    },
    execute: async (args) => {
      await ensureAppTables(getPool);
      const db = getPool();
      const limit = clampLimit(args.limit, 30, 100);
      const status = String(args.status || "").trim();
      const rows = status
        ? await safeQueryTable(db, "customer_requests_tickets", (t) => ({
            sql: `SELECT id, ticket_code, type, status, category, assignee_name, customer_phone, updated_at FROM \`${t}\` WHERE status = ? ORDER BY updated_at DESC LIMIT ?`,
            params: [status, limit],
          }))
        : await safeQueryTable(db, "customer_requests_tickets", (t) => ({
            sql: `SELECT id, ticket_code, type, status, category, assignee_name, customer_phone, updated_at FROM \`${t}\` ORDER BY updated_at DESC LIMIT ?`,
            params: [limit],
          }));
      return { count: rows.length, tickets: rows };
    },
  },
  {
    name: "crm_surveys_list",
    title: "List Customer Survey Submissions",
    description: "مشاهده نتایج و میانگین امتیازات نظرسنجی‌های مشتریان.",
    scope: "operations:read",
    inputSchema: {
      type: "object",
      properties: { limit: { type: "integer", minimum: 1, maximum: 100, default: 30 } },
    },
    execute: async (args) => {
      await ensureAppTables(getPool);
      const db = getPool();
      const rows = await safeQueryTable(db, "crm_survey_submissions", (t) => ({
        sql: `SELECT id, customer_phone, template_kind, average_score, updated_at FROM \`${t}\` ORDER BY updated_at DESC LIMIT ?`,
        params: [clampLimit(args.limit, 30, 100)],
      }));
      const validScores = rows.map((r) => Number(r.average_score)).filter((n) => Number.isFinite(n));
      const avg = validScores.length
        ? Math.round((validScores.reduce((a, b) => a + b, 0) / validScores.length) * 100) / 100
        : null;
      return { count: rows.length, overallAverageScore: avg, submissions: rows };
    },
  },

  // ===================================================================
  // 7. Operations, Warehouse, Collaboration Showrooms, Leasing & Marketing
  // ===================================================================
  {
    name: "storage_items_list",
    title: "List Warehouse / Storage Inventory",
    description: "لیست اقلام و موجودی انبار مرکزی.",
    scope: "operations:read",
    inputSchema: {
      type: "object",
      properties: { limit: { type: "integer", minimum: 1, maximum: 100, default: 40 } },
    },
    execute: async (args) => {
      const db = getPool();
      const rows = await safeQueryTable(db, "storage_center", (t) => ({
        sql: `SELECT * FROM \`${t}\` ORDER BY id DESC LIMIT ?`,
        params: [clampLimit(args.limit, 40, 100)],
      }));
      return { count: rows.length, items: rows };
    },
  },
  {
    name: "storage_transactions_list",
    title: "List Warehouse Transactions",
    description: "مشاهده تراکنش‌های ورود و خروج انبار مرکزی.",
    scope: "operations:read",
    inputSchema: {
      type: "object",
      properties: { limit: { type: "integer", minimum: 1, maximum: 100, default: 30 } },
    },
    execute: async (args) => {
      const db = getPool();
      const rows = await safeQueryTable(db, "storage_transactions", (t) => ({
        sql: `SELECT * FROM \`${t}\` ORDER BY id DESC LIMIT ?`,
        params: [clampLimit(args.limit, 30, 100)],
      }));
      return { count: rows.length, transactions: rows };
    },
  },
  {
    name: "storage_transaction_create",
    title: "Record Warehouse Transaction",
    description: "ثبت تراکنش ورود یا خروج کالا در انبار مرکزی.",
    scope: "operations:write",
    inputSchema: {
      type: "object",
      required: ["itemName", "type", "quantity"],
      properties: {
        itemId: { type: "string" },
        itemName: { type: "string" },
        type: { type: "string", enum: ["IN", "OUT"] },
        quantity: { type: "number" },
        reason: { type: "string" },
        receiverOrSource: { type: "string" },
        notes: { type: "string" },
      },
    },
    execute: async (args, auth) => {
      const { row } = await insertRow(
        "storage_transactions",
        ["itemId", "itemName", "type", "quantity", "date", "receiverOrSource", "reason", "operator", "notes"],
        {
          itemId: String(args.itemId || "").trim(),
          itemName: String(args.itemName).trim(),
          type: String(args.type || "IN"),
          quantity: Number(args.quantity || 0),
          date: formatTehranDateIso(new Date()),
          receiverOrSource: String(args.receiverOrSource || "").trim(),
          reason: String(args.reason || "").trim(),
          operator: auth.fullName,
          notes: String(args.notes || "").trim(),
        },
        toSession(auth)
      );
      return { success: true, transaction: row };
    },
  },
  {
    name: "collab_showrooms_list",
    title: "List Partner Showrooms",
    description: "فهرست نمایشگاه‌ها و همکاران ثبت‌شده.",
    scope: "operations:read",
    inputSchema: {
      type: "object",
      properties: { limit: { type: "integer", minimum: 1, maximum: 100, default: 40 } },
    },
    execute: async (args) => {
      const db = getPool();
      const rows = await safeQueryTable(db, "collab_list", (t) => ({
        sql: `SELECT * FROM \`${t}\` ORDER BY id DESC LIMIT ?`,
        params: [clampLimit(args.limit, 40, 100)],
      }));
      return { count: rows.length, showrooms: rows };
    },
  },
  {
    name: "collab_inventory_list",
    title: "List Partner Showroom Cars",
    description: "لیست خودروهای کارکرده و موجود نزد نمایشگاه‌های همکار.",
    scope: "operations:read",
    inputSchema: {
      type: "object",
      properties: {
        search: { type: "string" },
        limit: { type: "integer", minimum: 1, maximum: 100, default: 40 },
      },
    },
    execute: async (args) => {
      const db = getPool();
      const limit = clampLimit(args.limit, 40, 100);
      const search = String(args.search || "").trim();
      const rows = search
        ? await safeQueryTable(db, "collab_inventory_list", (t) => ({
            sql: `SELECT * FROM \`${t}\` WHERE car_name LIKE ? OR showroom_name LIKE ? ORDER BY id DESC LIMIT ?`,
            params: [`%${search}%`, `%${search}%`, limit],
          }))
        : await safeQueryTable(db, "collab_inventory_list", (t) => ({
            sql: `SELECT * FROM \`${t}\` ORDER BY id DESC LIMIT ?`,
            params: [limit],
          }));
      return { count: rows.length, cars: rows };
    },
  },
  {
    name: "leasing_cases_list",
    title: "List Leasing Cases",
    description: "مشاهده پرونده‌های لیزینگ خودرو.",
    scope: "contracts:read",
    inputSchema: {
      type: "object",
      properties: { limit: { type: "integer", minimum: 1, maximum: 100, default: 30 } },
    },
    execute: async (args) => {
      await ensureAppTables(getPool);
      const db = getPool();
      const rows = await safeQueryTable(db, "leasing_cases", (t) => ({
        sql: `SELECT id, case_number, customer_name, car_model, status, updated_at FROM \`${t}\` ORDER BY updated_at DESC LIMIT ?`,
        params: [clampLimit(args.limit, 30, 100)],
      }));
      return { count: rows.length, cases: rows };
    },
  },
  {
    name: "marketing_campaigns_list",
    title: "List Marketing, SMS & SEO Reports",
    description: "خلاصه کمپین‌های تبلیغاتی، گزارش‌های تبلیغات شبکه‌های اجتماعی، کمپین‌های پیامک انبوه و گزارش‌های سرچ کنسول.",
    scope: "marketing:read",
    inputSchema: {
      type: "object",
      properties: { limit: { type: "integer", minimum: 1, maximum: 50, default: 15 } },
    },
    execute: async (args) => {
      await ensureAppTables(getPool);
      const db = getPool();
      const limit = clampLimit(args.limit, 15, 50);
      const [adCampaigns, advertisements, smsCampaigns, gscReports] = await Promise.all([
        safeQueryTable(db, "adCampaigns", (t) => ({
          sql: `SELECT * FROM \`${t}\` ORDER BY 1 DESC LIMIT ?`,
          params: [limit],
        })),
        safeQueryTable(db, "advertisements", (t) => ({
          sql: `SELECT * FROM \`${t}\` ORDER BY id DESC LIMIT ?`,
          params: [limit],
        })),
        safeQueryTable(db, "sms_campaign_reports", (t) => ({
          sql: `SELECT id, code, title, sent_time, requested_count, sent_count, updated_at FROM \`${t}\` ORDER BY updated_at DESC LIMIT ?`,
          params: [limit],
        })),
        safeQueryTable(db, "gsc_reports", (t) => ({
          sql: `SELECT id, title, site_url, date_range_label, clicks, impressions, updated_at FROM \`${t}\` ORDER BY updated_at DESC LIMIT ?`,
          params: [limit],
        })),
      ]);
      return { adCampaigns, advertisements, smsCampaigns, gscReports };
    },
  },
  {
    name: "bama_reviews_list",
    title: "List Bama Car Reviews",
    description: "لیست بررسی‌ها و مشخصات فنی خودروها (منبع باما) ذخیره‌شده در کاتالوگ.",
    scope: "marketing:read",
    inputSchema: {
      type: "object",
      properties: { limit: { type: "integer", minimum: 1, maximum: 100, default: 30 } },
    },
    execute: async (args) => {
      await ensureAppTables(getPool);
      const db = getPool();
      const rows = await safeQueryTable(db, "car_bama_reviews", (t) => ({
        sql: `SELECT slug, title, category, updated_at FROM \`${t}\` ORDER BY updated_at DESC LIMIT ?`,
        params: [clampLimit(args.limit, 30, 100)],
      }));
      return { count: rows.length, reviews: rows };
    },
  },
  {
    name: "crm_ticket_update_status",
    title: "Update Customer Ticket Status",
    description: "تغییر وضعیت یک تیکت درخواست یا شکایت مشتری.",
    scope: "operations:write",
    inputSchema: {
      type: "object",
      required: ["id", "status"],
      properties: {
        id: { type: "string" },
        status: { type: "string" },
      },
    },
    execute: async (args, auth) => {
      await ensureAppTables(getPool);
      await updateRowById(
        "customer_requests_tickets",
        "id",
        String(args.id).trim(),
        ["status"],
        { status: String(args.status).trim() },
        toSession(auth)
      );
      return { success: true, id: args.id, status: args.status };
    },
  },
];
