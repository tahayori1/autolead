import crypto from "node:crypto";
import express from "express";
import type { Pool, RowDataPacket } from "mysql2/promise";
import type { CommissionActor } from "./commissionApi";

export interface CounterRotationDeps {
  getPool: () => Pool;
  requireAuth: express.RequestHandler;
  asyncHandler: (
    fn: (req: express.Request, res: express.Response) => Promise<any>
  ) => express.RequestHandler;
  resolveActualTableName: (db: Pool, requested: string) => Promise<string>;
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

export type RotationMode = "FAIR_WEIGHTED_LOTTERY" | "STRICT_ROUND_ROBIN" | "PURE_LOTTERY";

export interface CounterStation {
  id: string;
  title: string;
  customerLevel: string;
  description: string;
  capacity: number;
  priorityWeight: number;
  dailyCapacity: Record<string, number>; // weekday index '0'(شنبه)..'6'(جمعه) -> override capacity
  sortOrder: number;
  isActive: boolean;
  colorKey: string;
}

export interface CounterSettings {
  mode: RotationMode;
  activeDays: number[]; // 0=شنبه, 1=یکشنبه, 2=دوشنبه, 3=سه‌شنبه, 4=چهارشنبه, 5=پنج‌شنبه, 6=جمعه
  participants: string[]; // usernames; empty = all active staff
  noConsecutiveRepeat: boolean;
  useHistoricalBalance: boolean;
}

export interface DayStationAssignment {
  date: string; // Gregorian YYYY-MM-DD
  dayIndex: number; // 0=شنبه .. 6=جمعه
  dayLabel: string;
  slots: Record<string, string[]>; // stationId -> usernames[]
}

export interface MemberStatRow {
  username: string;
  fullName: string;
  totalShifts: number;
  weightedScore: number;
  byStation: Record<string, number>;
}

const WEEKDAY_LABELS_FA = [
  "شنبه",
  "یکشنبه",
  "دوشنبه",
  "سه‌شنبه",
  "چهارشنبه",
  "پنج‌شنبه",
  "جمعه",
];

// Convert JS getDay() (0=Sun..6=Sat) to Persian week index (0=Sat..6=Fri)
const jsDayToPersianIndex = (jsDay: number): number => (jsDay + 1) % 7;

const pad2 = (n: number): string => String(n).padStart(2, "0");

export const formatTehranDateIso = (date: Date): string => {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Tehran",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(date);
  const y = parts.find((p) => p.type === "year")?.value || "2026";
  const m = parts.find((p) => p.type === "month")?.value || "01";
  const d = parts.find((p) => p.type === "day")?.value || "01";
  return `${y}-${m}-${d}`;
};

export const addDaysIso = (isoDate: string, days: number): string => {
  const [y, m, d] = isoDate.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d, 12, 0, 0));
  dt.setUTCDate(dt.getUTCDate() + days);
  return `${dt.getUTCFullYear()}-${pad2(dt.getUTCMonth() + 1)}-${pad2(dt.getUTCDate())}`;
};

const getPersianWeekdayFromIso = (isoDate: string): number => {
  const [y, m, d] = isoDate.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d, 12, 0, 0));
  return jsDayToPersianIndex(dt.getUTCDay());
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

export const ALLOWED_COLOR_KEYS = new Set(["emerald", "sky", "indigo", "amber", "rose", "slate"]);
export const ALLOWED_MODES = new Set<RotationMode>([
  "FAIR_WEIGHTED_LOTTERY",
  "STRICT_ROUND_ROBIN",
  "PURE_LOTTERY",
]);

const DEFAULT_STATIONS: CounterStation[] = [
  {
    id: "entrance",
    title: "ورودی",
    customerLevel: "مشتری حضوری عادی",
    description: "بیشترین مراجعه مستقیم مشتریان حضوری",
    capacity: 2,
    priorityWeight: 4,
    dailyCapacity: {},
    sortOrder: 1,
    isActive: true,
    colorKey: "emerald",
  },
  {
    id: "brand-wall",
    title: "برند وال",
    customerLevel: "مشتری حضوری کمتر",
    description: "مراجعه حضوری متوسط و معرفی برند",
    capacity: 3,
    priorityWeight: 3,
    dailyCapacity: {},
    sortOrder: 2,
    isActive: true,
    colorKey: "sky",
  },
  {
    id: "sales-manager-room",
    title: "اتاق مدیر فروش",
    customerLevel: "مشتری حضوری خیلی کم",
    description: "پشتیبانی جلسات و پیگیری‌های خاص",
    capacity: 1,
    priorityWeight: 2,
    dailyCapacity: {},
    sortOrder: 3,
    isActive: true,
    colorKey: "indigo",
  },
  {
    id: "upstairs",
    title: "بالا",
    customerLevel: "بدون مشتری حضوری",
    description: "تماس تلفنی، CRM و پیگیری غیرحضوری",
    capacity: 4,
    priorityWeight: 1,
    dailyCapacity: {},
    sortOrder: 4,
    isActive: true,
    colorKey: "slate",
  },
];

export const DEFAULT_SETTINGS: CounterSettings = {
  mode: "FAIR_WEIGHTED_LOTTERY",
  activeDays: [0, 1, 2, 3, 4, 5], // شنبه تا پنج‌شنبه
  participants: [],
  noConsecutiveRepeat: true,
  useHistoricalBalance: true,
};

let tablesEnsurePromise: Promise<void> | null = null;

export async function ensureCounterTables(getPool: () => Pool): Promise<void> {
  if (tablesEnsurePromise) return tablesEnsurePromise;
  tablesEnsurePromise = (async () => {
    const db = getPool();
    await db.execute(`
      CREATE TABLE IF NOT EXISTS \`counter_stations\` (
        \`id\` VARCHAR(64) NOT NULL,
        \`title\` VARCHAR(128) NOT NULL,
        \`customer_level\` VARCHAR(128) NOT NULL DEFAULT '',
        \`description\` VARCHAR(255) NOT NULL DEFAULT '',
        \`capacity\` INT NOT NULL DEFAULT 1,
        \`priority_weight\` INT NOT NULL DEFAULT 1,
        \`daily_capacity_json\` TEXT NOT NULL,
        \`sort_order\` INT NOT NULL DEFAULT 1,
        \`is_active\` TINYINT(1) NOT NULL DEFAULT 1,
        \`color_key\` VARCHAR(32) NOT NULL DEFAULT 'slate',
        \`updated_at\` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        PRIMARY KEY (\`id\`)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `);

    await db.execute(`
      CREATE TABLE IF NOT EXISTS \`counter_rotation_settings\` (
        \`id\` VARCHAR(32) NOT NULL,
        \`mode\` VARCHAR(48) NOT NULL DEFAULT 'FAIR_WEIGHTED_LOTTERY',
        \`active_days_json\` TEXT NOT NULL,
        \`participants_json\` LONGTEXT NOT NULL,
        \`no_consecutive_repeat\` TINYINT(1) NOT NULL DEFAULT 1,
        \`use_historical_balance\` TINYINT(1) NOT NULL DEFAULT 1,
        \`updated_by\` VARCHAR(128) NULL,
        \`updated_at\` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        PRIMARY KEY (\`id\`)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `);

    await db.execute(`
      CREATE TABLE IF NOT EXISTS \`counter_draws\` (
        \`id\` VARCHAR(64) NOT NULL,
        \`title\` VARCHAR(200) NOT NULL,
        \`start_date\` VARCHAR(16) NOT NULL,
        \`end_date\` VARCHAR(16) NOT NULL,
        \`mode\` VARCHAR(48) NOT NULL,
        \`settings_snapshot_json\` LONGTEXT NOT NULL,
        \`stations_snapshot_json\` LONGTEXT NOT NULL,
        \`assignments_json\` LONGTEXT NOT NULL,
        \`stats_json\` LONGTEXT NOT NULL,
        \`fairness_score\` INT NOT NULL DEFAULT 100,
        \`draw_code\` VARCHAR(32) NOT NULL,
        \`status\` VARCHAR(24) NOT NULL DEFAULT 'PUBLISHED',
        \`created_by\` VARCHAR(128) NULL,
        \`created_by_name\` VARCHAR(128) NULL,
        \`created_at\` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
        PRIMARY KEY (\`id\`),
        KEY \`idx_counter_draws_dates\` (\`start_date\`, \`end_date\`)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `);

    // Seed default 4 stations only when empty
    const [countRows] = await db.query<RowDataPacket[]>(
      `SELECT COUNT(*) AS cnt FROM \`counter_stations\``
    );
    if (Number(countRows[0]?.cnt || 0) === 0) {
      for (const st of DEFAULT_STATIONS) {
        await db.execute(
          `INSERT IGNORE INTO \`counter_stations\`
            (id, title, customer_level, description, capacity, priority_weight, daily_capacity_json, sort_order, is_active, color_key)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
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
    }

    // Seed default settings row if absent
    await db.execute(
      `INSERT IGNORE INTO \`counter_rotation_settings\`
        (id, mode, active_days_json, participants_json, no_consecutive_repeat, use_historical_balance)
       VALUES ('default', ?, ?, ?, ?, ?)`,
      [
        DEFAULT_SETTINGS.mode,
        JSON.stringify(DEFAULT_SETTINGS.activeDays),
        JSON.stringify(DEFAULT_SETTINGS.participants),
        DEFAULT_SETTINGS.noConsecutiveRepeat ? 1 : 0,
        DEFAULT_SETTINGS.useHistoricalBalance ? 1 : 0,
      ]
    );
  })().catch((err) => {
    tablesEnsurePromise = null;
    throw err;
  });

  return tablesEnsurePromise;
}

// Cryptographically random shuffle (Fisher-Yates using crypto.randomInt)
function cryptoShuffle<T>(arr: T[]): T[] {
  const copy = [...arr];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = crypto.randomInt(0, i + 1);
    const tmp = copy[i];
    copy[i] = copy[j];
    copy[j] = tmp;
  }
  return copy;
}

function getEffectiveCapacity(station: CounterStation, dayIndex: number): number {
  const override = station.dailyCapacity?.[String(dayIndex)];
  if (override !== undefined && Number.isFinite(Number(override))) {
    return Math.max(0, Math.min(30, Math.round(Number(override))));
  }
  return Math.max(0, Math.min(30, Math.round(station.capacity || 0)));
}

export function computeFairnessScore(stats: MemberStatRow[]): number {
  if (stats.length <= 1) return 100;
  const scores = stats.map((s) => s.weightedScore);
  const mean = scores.reduce((a, b) => a + b, 0) / scores.length;
  if (mean <= 0) return 100;
  const variance =
    scores.reduce((acc, v) => acc + Math.pow(v - mean, 2), 0) / scores.length;
  const stdDev = Math.sqrt(variance);
  // Coefficient of variation -> fairness %
  const cv = stdDev / mean;
  return Math.max(0, Math.min(100, Math.round((1 - Math.min(cv, 1)) * 100)));
}

/**
 * Generates a balanced rotation schedule for the given dates using the selected mode.
 */
export function generateRotationSchedule(params: {
  dates: string[];
  stations: CounterStation[];
  members: Array<{ username: string; fullName: string }>;
  settings: CounterSettings;
  historicalWeightedByUser: Map<string, number>;
  historicalByStation: Map<string, Map<string, number>>; // username -> (stationId -> count)
  lastDayStationByUser: Map<string, string>;
}): {
  assignments: DayStationAssignment[];
  memberStats: MemberStatRow[];
  fairnessScore: number;
} {
  const {
    dates,
    stations,
    members,
    settings,
    historicalWeightedByUser,
    historicalByStation,
    lastDayStationByUser,
  } = params;

  const activeStations = [...stations]
    .filter((s) => s.isActive && s.capacity >= 0)
    .sort((a, b) => b.priorityWeight - a.priorityWeight || a.sortOrder - b.sortOrder);

  // Track running counts (optionally seeded with historical totals for cumulative fairness)
  const runWeighted = new Map<string, number>();
  const runStationCounts = new Map<string, Map<string, number>>();
  const drawWeighted = new Map<string, number>();
  const drawStationCounts = new Map<string, Map<string, number>>();
  const drawTotalShifts = new Map<string, number>();
  const prevDayStation = new Map<string, string>();

  for (const m of members) {
    const u = m.username;
    runWeighted.set(u, settings.useHistoricalBalance ? historicalWeightedByUser.get(u) || 0 : 0);
    const histMap = historicalByStation.get(u);
    const copy = new Map<string, number>();
    if (settings.useHistoricalBalance && histMap) {
      histMap.forEach((v, k) => copy.set(k, v));
    }
    runStationCounts.set(u, copy);
    drawWeighted.set(u, 0);
    drawStationCounts.set(u, new Map());
    drawTotalShifts.set(u, 0);
    if (lastDayStationByUser.has(u)) {
      prevDayStation.set(u, lastDayStationByUser.get(u)!);
    }
  }

  const assignments: DayStationAssignment[] = [];
  let rrOffset = members.length > 0 ? crypto.randomInt(0, members.length) : 0;

  for (const date of dates) {
    const dayIndex = getPersianWeekdayFromIso(date);
    const slots: Record<string, string[]> = {};
    for (const st of activeStations) slots[st.id] = [];

    if (!settings.activeDays.includes(dayIndex) || members.length === 0) {
      continue;
    }

    const assignedToday = new Set<string>();

    if (settings.mode === "STRICT_ROUND_ROBIN") {
      // Deterministic cyclic ordering shifted by 1 each active day
      const ordered = [...members];
      for (let i = 0; i < ordered.length; i++) {
        const member = ordered[(i + rrOffset) % ordered.length];
        // Find highest-priority station with room where they weren't yesterday (if enabled)
        let placed = false;
        for (const st of activeStations) {
          const cap = getEffectiveCapacity(st, dayIndex);
          if (slots[st.id].length >= cap) continue;
          if (
            settings.noConsecutiveRepeat &&
            st.priorityWeight > 1 &&
            prevDayStation.get(member.username) === st.id
          ) {
            continue;
          }
          slots[st.id].push(member.username);
          assignedToday.add(member.username);
          placed = true;
          break;
        }
        if (!placed) {
          for (const st of activeStations) {
            const cap = getEffectiveCapacity(st, dayIndex);
            if (slots[st.id].length < cap) {
              slots[st.id].push(member.username);
              assignedToday.add(member.username);
              break;
            }
          }
        }
      }
      rrOffset = (rrOffset + 1) % Math.max(1, members.length);
    } else if (settings.mode === "PURE_LOTTERY") {
      // Pure uniform random draw respecting daily station capacities
      const shuffled = cryptoShuffle(members);
      let cursor = 0;
      for (const st of activeStations) {
        const cap = getEffectiveCapacity(st, dayIndex);
        for (let k = 0; k < cap && cursor < shuffled.length; k++) {
          const m = shuffled[cursor++];
          slots[st.id].push(m.username);
          assignedToday.add(m.username);
        }
      }
    } else {
      // FAIR_WEIGHTED_LOTTERY: Assign highest-priority stations first using weighted fairness + random tie-breaking
      for (const st of activeStations) {
        const cap = getEffectiveCapacity(st, dayIndex);
        if (cap <= 0) continue;

        for (let slotIdx = 0; slotIdx < cap; slotIdx++) {
          const available = members.filter((m) => !assignedToday.has(m.username));
          if (available.length === 0) break;

          // Prefer members who weren't at this station yesterday (if noConsecutiveRepeat is enabled)
          const nonRepeating = settings.noConsecutiveRepeat && st.priorityWeight > 1
            ? available.filter((m) => prevDayStation.get(m.username) !== st.id)
            : available;
          const pool = nonRepeating.length > 0 ? nonRepeating : available;

          // Compute fairness priority: lower station count & lower weighted score first, crypto-random tie-break
          const ranked = cryptoShuffle(pool).sort((a, b) => {
            const aStCnt = runStationCounts.get(a.username)?.get(st.id) || 0;
            const bStCnt = runStationCounts.get(b.username)?.get(st.id) || 0;
            if (aStCnt !== bStCnt) return aStCnt - bStCnt;
            const aW = runWeighted.get(a.username) || 0;
            const bW = runWeighted.get(b.username) || 0;
            return aW - bW;
          });

          // Pick randomly from top tied tier (or slight randomness within top 2 when close)
          const chosen = ranked[0];
          slots[st.id].push(chosen.username);
          assignedToday.add(chosen.username);
        }
      }
    }

    // Update running & draw statistics after day assignment
    prevDayStation.clear();
    for (const st of activeStations) {
      for (const u of slots[st.id]) {
        prevDayStation.set(u, st.id);
        runWeighted.set(u, (runWeighted.get(u) || 0) + st.priorityWeight);
        drawWeighted.set(u, (drawWeighted.get(u) || 0) + st.priorityWeight);
        drawTotalShifts.set(u, (drawTotalShifts.get(u) || 0) + 1);

        const rMap = runStationCounts.get(u) || new Map<string, number>();
        rMap.set(st.id, (rMap.get(st.id) || 0) + 1);
        runStationCounts.set(u, rMap);

        const dMap = drawStationCounts.get(u) || new Map<string, number>();
        dMap.set(st.id, (dMap.get(st.id) || 0) + 1);
        drawStationCounts.set(u, dMap);
      }
    }

    assignments.push({
      date,
      dayIndex,
      dayLabel: WEEKDAY_LABELS_FA[dayIndex] || "",
      slots,
    });
  }

  const memberStats: MemberStatRow[] = members
    .map((m) => {
      const byStation: Record<string, number> = {};
      const stMap = drawStationCounts.get(m.username);
      for (const st of activeStations) {
        byStation[st.id] = stMap?.get(st.id) || 0;
      }
      return {
        username: m.username,
        fullName: m.fullName,
        totalShifts: drawTotalShifts.get(m.username) || 0,
        weightedScore: drawWeighted.get(m.username) || 0,
        byStation,
      };
    })
    .sort((a, b) => b.weightedScore - a.weightedScore || a.fullName.localeCompare(b.fullName, "fa"));

  const fairnessScore = computeFairnessScore(memberStats);
  return { assignments, memberStats, fairnessScore };
}

export function mapStationRow(r: RowDataPacket): CounterStation {
  return {
    id: String(r.id),
    title: String(r.title || ""),
    customerLevel: String(r.customer_level || ""),
    description: String(r.description || ""),
    capacity: Math.max(0, Number(r.capacity || 0)),
    priorityWeight: Math.max(1, Math.min(10, Number(r.priority_weight || 1))),
    dailyCapacity: safeJsonParse<Record<string, number>>(r.daily_capacity_json, {}),
    sortOrder: Number(r.sort_order || 1),
    isActive: Number(r.is_active) === 1,
    colorKey: ALLOWED_COLOR_KEYS.has(String(r.color_key)) ? String(r.color_key) : "slate",
  };
}

export function mapDrawRow(r: RowDataPacket) {
  return {
    id: String(r.id),
    title: String(r.title || ""),
    startDate: String(r.start_date || ""),
    endDate: String(r.end_date || ""),
    mode: String(r.mode || "FAIR_WEIGHTED_LOTTERY") as RotationMode,
    settingsSnapshot: safeJsonParse<CounterSettings>(r.settings_snapshot_json, DEFAULT_SETTINGS),
    stationsSnapshot: safeJsonParse<CounterStation[]>(r.stations_snapshot_json, []),
    assignments: safeJsonParse<DayStationAssignment[]>(r.assignments_json, []),
    stats: safeJsonParse<MemberStatRow[]>(r.stats_json, []),
    fairnessScore: Number(r.fairness_score || 100),
    drawCode: String(r.draw_code || ""),
    status: String(r.status || "PUBLISHED"),
    createdBy: String(r.created_by || ""),
    createdByName: String(r.created_by_name || ""),
    createdAt: r.created_at ? String(r.created_at) : "",
  };
}

export const mountCounterRotationRoutes = (
  router: express.Router,
  deps: CounterRotationDeps
): void => {
  const { getPool, requireAuth, asyncHandler, resolveActualTableName, loadUserPermissionProfile } = deps;

  const canManageRotation = async (req: express.Request): Promise<boolean> => {
    const session = (req as any).session as CommissionActor | undefined;
    if (!session) return false;
    if (session.isAdmin || session.permissionLevel === 0 || session.permissionLevel >= 10) {
      return true;
    }
    const profile = await loadUserPermissionProfile(
      session.username,
      Boolean(session.isAdmin),
      Number(session.permissionLevel || 4)
    );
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
  };

  const loadAllStaff = async (db: Pool): Promise<Array<{ username: string; fullName: string; isAdmin: boolean }>> => {
    try {
      const table = await resolveActualTableName(db, "users_auth");
      const [rows] = await db.query<RowDataPacket[]>(
        `SELECT username, full_name, isAdmin FROM \`${table}\` ORDER BY id ASC LIMIT 300`
      );
      return rows
        .map((r) => ({
          username: String(r.username || "").trim(),
          fullName: String(r.full_name || r.username || "").trim(),
          isAdmin: Number(r.isAdmin || 0) === 1,
        }))
        .filter((r) => r.username);
    } catch {
      return [];
    }
  };

  const loadStations = async (db: Pool): Promise<CounterStation[]> => {
    const [rows] = await db.query<RowDataPacket[]>(
      `SELECT * FROM \`counter_stations\` ORDER BY sort_order ASC, priority_weight DESC`
    );
    return rows.map(mapStationRow);
  };

  const loadSettings = async (db: Pool): Promise<CounterSettings> => {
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

  // =====================================================================
  // 1. GET /counter-rotation/overview (Readable by ALL authenticated users)
  // =====================================================================
  router.get(
    "/counter-rotation/overview",
    requireAuth,
    asyncHandler(async (req, res) => {
      await ensureCounterTables(getPool);
      const db = getPool();
      const [stations, settings, staff, canManage, drawRows] = await Promise.all([
        loadStations(db),
        loadSettings(db),
        loadAllStaff(db),
        canManageRotation(req),
        db.query<RowDataPacket[]>(
          `SELECT * FROM \`counter_draws\` ORDER BY start_date DESC, created_at DESC LIMIT 30`
        ).then(([rows]) => rows),
      ]);

      const draws = drawRows.map(mapDrawRow);
      const staffNameMap = new Map(staff.map((s) => [s.username, s.fullName]));

      // Compute cumulative historical fairness stats across published draws
      const cumulativeByUser = new Map<string, MemberStatRow>();
      for (const s of staff) {
        cumulativeByUser.set(s.username, {
          username: s.username,
          fullName: s.fullName,
          totalShifts: 0,
          weightedScore: 0,
          byStation: {},
        });
      }

      for (const dr of draws) {
        for (const st of dr.stats || []) {
          if (!cumulativeByUser.has(st.username)) {
            cumulativeByUser.set(st.username, {
              username: st.username,
              fullName: st.fullName || staffNameMap.get(st.username) || st.username,
              totalShifts: 0,
              weightedScore: 0,
              byStation: {},
            });
          }
          const cur = cumulativeByUser.get(st.username)!;
          cur.totalShifts += Number(st.totalShifts || 0);
          cur.weightedScore += Number(st.weightedScore || 0);
          for (const [sid, cnt] of Object.entries(st.byStation || {})) {
            cur.byStation[sid] = (cur.byStation[sid] || 0) + Number(cnt || 0);
          }
        }
      }

      const activeCumulative = Array.from(cumulativeByUser.values()).filter(
        (m) => m.totalShifts > 0 || (settings.participants.length === 0 || settings.participants.includes(m.username))
      );
      activeCumulative.sort((a, b) => b.weightedScore - a.weightedScore || a.fullName.localeCompare(b.fullName, "fa"));

      const todayIso = formatTehranDateIso(new Date());
      // Find active draw covering today (fallback to latest draw)
      const activeDraw =
        draws.find((d) => d.startDate <= todayIso && d.endDate >= todayIso) || draws[0] || null;
      const todayAssignment =
        activeDraw?.assignments.find((a) => a.date === todayIso) || null;

      res.json({
        todayIso,
        canManage,
        stations,
        settings,
        staff,
        activeDraw,
        todayAssignment,
        draws,
        cumulativeStats: activeCumulative,
        cumulativeFairnessScore: computeFairnessScore(activeCumulative.filter((m) => m.totalShifts > 0)),
      });
    })
  );

  // =====================================================================
  // 2. PUT /counter-rotation/stations (Manager/Admin only — save stations)
  // =====================================================================
  router.put(
    "/counter-rotation/stations",
    requireAuth,
    asyncHandler(async (req, res) => {
      if (!(await canManageRotation(req))) {
        return res.status(403).json({ message: "فقط مدیریت یا مدیر فروش مجاز به ویرایش محل‌های کانتر است." });
      }
      await ensureCounterTables(getPool);
      const db = getPool();
      const rawStations = Array.isArray(req.body?.stations) ? req.body.stations : null;
      if (!rawStations || rawStations.length === 0 || rawStations.length > 20) {
        return res.status(400).json({ message: "لیست محل‌ها نامعتبر است (حداقل ۱ و حداکثر ۲۰ محل)." });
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

      if (cleaned.length === 0) {
        return res.status(400).json({ message: "حداقل یک محل معتبر با عنوان الزامی است." });
      }

      const keepIds = new Set(cleaned.map((c) => c.id));
      const existing = await loadStations(db);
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
             title = VALUES(title),
             customer_level = VALUES(customer_level),
             description = VALUES(description),
             capacity = VALUES(capacity),
             priority_weight = VALUES(priority_weight),
             daily_capacity_json = VALUES(daily_capacity_json),
             sort_order = VALUES(sort_order),
             is_active = VALUES(is_active),
             color_key = VALUES(color_key)`,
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

      res.json({ success: true, stations: await loadStations(db) });
    })
  );

  // =====================================================================
  // 3. PUT /counter-rotation/settings (Manager/Admin only)
  // =====================================================================
  router.put(
    "/counter-rotation/settings",
    requireAuth,
    asyncHandler(async (req, res) => {
      if (!(await canManageRotation(req))) {
        return res.status(403).json({ message: "فقط مدیریت یا مدیر فروش مجاز به تغییر تنظیمات چرخش است." });
      }
      await ensureCounterTables(getPool);
      const db = getPool();
      const session = (req as any).session as CommissionActor | undefined;

      const mode: RotationMode = ALLOWED_MODES.has(req.body?.mode)
        ? req.body.mode
        : "FAIR_WEIGHTED_LOTTERY";
      const activeDays = Array.isArray(req.body?.activeDays)
        ? Array.from(
            new Set(
              req.body.activeDays
                .map((d: any) => Number(d))
                .filter((d: number) => Number.isInteger(d) && d >= 0 && d <= 6)
            )
          ).sort((a: number, b: number) => a - b)
        : DEFAULT_SETTINGS.activeDays;
      const participants = Array.isArray(req.body?.participants)
        ? Array.from(
            new Set(
              req.body.participants
                .map((p: any) => String(p || "").trim())
                .filter((p: string) => p.length > 0 && p.length <= 128)
            )
          )
        : [];

      const noConsecutiveRepeat = req.body?.noConsecutiveRepeat !== false;
      const useHistoricalBalance = req.body?.useHistoricalBalance !== false;

      await db.execute(
        `INSERT INTO \`counter_rotation_settings\`
          (id, mode, active_days_json, participants_json, no_consecutive_repeat, use_historical_balance, updated_by)
         VALUES ('default', ?, ?, ?, ?, ?, ?)
         ON DUPLICATE KEY UPDATE
           mode = VALUES(mode),
           active_days_json = VALUES(active_days_json),
           participants_json = VALUES(participants_json),
           no_consecutive_repeat = VALUES(no_consecutive_repeat),
           use_historical_balance = VALUES(use_historical_balance),
           updated_by = VALUES(updated_by)`,
        [
          mode,
          JSON.stringify(activeDays.length > 0 ? activeDays : DEFAULT_SETTINGS.activeDays),
          JSON.stringify(participants),
          noConsecutiveRepeat ? 1 : 0,
          useHistoricalBalance ? 1 : 0,
          session?.username || null,
        ]
      );

      res.json({ success: true, settings: await loadSettings(db) });
    })
  );

  // =====================================================================
  // 4. POST /counter-rotation/draw (Run a new fair lottery / rotation)
  // =====================================================================
  router.post(
    "/counter-rotation/draw",
    requireAuth,
    asyncHandler(async (req, res) => {
      if (!(await canManageRotation(req))) {
        return res.status(403).json({ message: "فقط مدیریت یا مدیر فروش مجاز به اجرای قرعه‌کشی جدید است." });
      }
      await ensureCounterTables(getPool);
      const db = getPool();
      const session = (req as any).session as CommissionActor | undefined;

      const [stations, storedSettings, allStaff] = await Promise.all([
        loadStations(db),
        loadSettings(db),
        loadAllStaff(db),
      ]);

      const settings: CounterSettings = {
        mode: ALLOWED_MODES.has(req.body?.mode) ? req.body.mode : storedSettings.mode,
        activeDays:
          Array.isArray(req.body?.activeDays) && req.body.activeDays.length > 0
            ? req.body.activeDays
                .map((d: any) => Number(d))
                .filter((d: number) => Number.isInteger(d) && d >= 0 && d <= 6)
            : storedSettings.activeDays,
        participants: Array.isArray(req.body?.participants)
          ? req.body.participants.map((p: any) => String(p || "").trim()).filter(Boolean)
          : storedSettings.participants,
        noConsecutiveRepeat:
          req.body?.noConsecutiveRepeat !== undefined
            ? Boolean(req.body.noConsecutiveRepeat)
            : storedSettings.noConsecutiveRepeat,
        useHistoricalBalance:
          req.body?.useHistoricalBalance !== undefined
            ? Boolean(req.body.useHistoricalBalance)
            : storedSettings.useHistoricalBalance,
      };

      const startRaw = String(req.body?.startDate || "").trim();
      const startDate = /^\d{4}-\d{2}-\d{2}$/.test(startRaw)
        ? startRaw
        : formatTehranDateIso(new Date());
      const daysCount = Math.max(1, Math.min(31, Math.round(Number(req.body?.daysCount || 7))));
      const endDate = addDaysIso(startDate, daysCount - 1);

      const selectedSet = new Set(settings.participants);
      const members =
        selectedSet.size > 0
          ? allStaff.filter((s) => selectedSet.has(s.username))
          : allStaff;

      if (members.length === 0) {
        return res.status(400).json({ message: "حداقل یک نفر از پرسنل باید برای شرکت در قرعه‌کشی انتخاب شود." });
      }
      if (stations.filter((s) => s.isActive).length === 0) {
        return res.status(400).json({ message: "حداقل یک محل فعال برای نوبت‌دهی لازم است." });
      }

      // Load historical stats for fair cumulative balancing
      const [histRows] = await db.query<RowDataPacket[]>(
        `SELECT stats_json, assignments_json FROM \`counter_draws\` ORDER BY end_date DESC, created_at DESC LIMIT 20`
      );
      const histWeighted = new Map<string, number>();
      const histByStation = new Map<string, Map<string, number>>();
      const lastDayStation = new Map<string, string>();

      for (const hr of histRows) {
        const stats = safeJsonParse<MemberStatRow[]>(hr.stats_json, []);
        for (const st of stats) {
          histWeighted.set(st.username, (histWeighted.get(st.username) || 0) + Number(st.weightedScore || 0));
          const sm = histByStation.get(st.username) || new Map<string, number>();
          for (const [sid, cnt] of Object.entries(st.byStation || {})) {
            sm.set(sid, (sm.get(sid) || 0) + Number(cnt || 0));
          }
          histByStation.set(st.username, sm);
        }
      }

      // Track last active day assignment from most recent draw for anti-consecutive rule
      if (histRows[0]) {
        const prevAssignments = safeJsonParse<DayStationAssignment[]>(histRows[0].assignments_json, []);
        const lastDay = prevAssignments[prevAssignments.length - 1];
        if (lastDay?.slots) {
          for (const [sid, users] of Object.entries(lastDay.slots)) {
            for (const u of users) lastDayStation.set(u, sid);
          }
        }
      }

      const dates: string[] = [];
      for (let i = 0; i < daysCount; i++) {
        dates.push(addDaysIso(startDate, i));
      }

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
        String(req.body?.title || "").trim().slice(0, 200) ||
        `برنامه چرخشی ${startDate} تا ${endDate}`;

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
          session?.username || null,
          session?.fullName || session?.username || null,
        ]
      );

      const [created] = await db.execute<RowDataPacket[]>(
        `SELECT * FROM \`counter_draws\` WHERE id = ? LIMIT 1`,
        [id]
      );
      res.status(201).json({ success: true, draw: mapDrawRow(created[0]) });
    })
  );

  // =====================================================================
  // 5. PUT /counter-rotation/draws/:id/swap (Manual slot swap by manager)
  // =====================================================================
  router.put(
    "/counter-rotation/draws/:id/swap",
    requireAuth,
    asyncHandler(async (req, res) => {
      if (!(await canManageRotation(req))) {
        return res.status(403).json({ message: "فقط مدیریت یا مدیر فروش مجاز به جابجایی نوبت‌ها است." });
      }
      await ensureCounterTables(getPool);
      const db = getPool();
      const id = String(req.params.id || "").trim();
      const date = String(req.body?.date || "").trim();
      const fromStationId = String(req.body?.fromStationId || "").trim();
      const toStationId = String(req.body?.toStationId || "").trim();
      const username = String(req.body?.username || "").trim();
      const swapWithUsername = String(req.body?.swapWithUsername || "").trim();

      if (!id || !date || !fromStationId || !toStationId || !username) {
        return res.status(400).json({ message: "اطلاعات جابجایی ناقص است." });
      }

      const [rows] = await db.execute<RowDataPacket[]>(
        `SELECT * FROM \`counter_draws\` WHERE id = ? LIMIT 1`,
        [id]
      );
      if (!rows[0]) return res.status(404).json({ message: "قرعه‌کشی مورد نظر یافت نشد." });

      const draw = mapDrawRow(rows[0]);
      const day = draw.assignments.find((a) => a.date === date);
      if (!day) return res.status(404).json({ message: "تاریخ مورد نظر در این برنامه وجود ندارد." });

      const fromList = [...(day.slots[fromStationId] || [])];
      const toList = fromStationId === toStationId ? fromList : [...(day.slots[toStationId] || [])];
      const fromIdx = fromList.indexOf(username);
      if (fromIdx === -1) {
        return res.status(400).json({ message: "این کاربر در محل مبدا یافت نشد." });
      }

      if (swapWithUsername && swapWithUsername !== username) {
        const toIdx = toList.indexOf(swapWithUsername);
        if (toIdx === -1) {
          return res.status(400).json({ message: "کاربر مقصد در محل انتخاب‌شده یافت نشد." });
        }
        fromList[fromIdx] = swapWithUsername;
        toList[toIdx] = username;
      } else {
        fromList.splice(fromIdx, 1);
        toList.push(username);
      }

      day.slots[fromStationId] = fromList;
      day.slots[toStationId] = toList;

      // Recompute stats & fairness score after manual adjustment
      const stations = draw.stationsSnapshot;
      const weightByStation = new Map(stations.map((s) => [s.id, s.priorityWeight]));
      const staff = await loadAllStaff(db);
      const nameByUser = new Map(staff.map((s) => [s.username, s.fullName]));
      const statMap = new Map<string, MemberStatRow>();

      for (const oldSt of draw.stats) {
        statMap.set(oldSt.username, {
          username: oldSt.username,
          fullName: oldSt.fullName || nameByUser.get(oldSt.username) || oldSt.username,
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

      const [updated] = await db.execute<RowDataPacket[]>(
        `SELECT * FROM \`counter_draws\` WHERE id = ? LIMIT 1`,
        [id]
      );
      res.json({ success: true, draw: mapDrawRow(updated[0]) });
    })
  );

  // =====================================================================
  // 6. DELETE /counter-rotation/draws/:id (Manager/Admin only)
  // =====================================================================
  router.delete(
    "/counter-rotation/draws/:id",
    requireAuth,
    asyncHandler(async (req, res) => {
      if (!(await canManageRotation(req))) {
        return res.status(403).json({ message: "فقط مدیریت یا مدیر فروش مجاز به حذف برنامه است." });
      }
      await ensureCounterTables(getPool);
      const db = getPool();
      const id = String(req.params.id || "").trim();
      if (!id) return res.status(400).json({ message: "شناسه برنامه الزامی است." });
      await db.execute(`DELETE FROM \`counter_draws\` WHERE id = ?`, [id]);
      res.json({ success: true });
    })
  );
};
