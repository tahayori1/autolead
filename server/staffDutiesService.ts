import type express from "express";
import type { Pool, ResultSetHeader, RowDataPacket } from "mysql2/promise";
import {
  extractSession,
  getPool,
  getTableColumns,
  resolveActualTableName,
  type SessionPayload,
} from "./mysqlApi";
import {
  loadMessagingConfig,
  sendViaBaleSafir,
  sendViaSmsPanel,
} from "./messagingService";
import { broadcastPwaNotification } from "./pwaNotifications";

export type DutyCategory =
  | "etiquette"
  | "phone"
  | "reception"
  | "appearance"
  | "team"
  | "sales"
  | "general";

export type DutyPriority = "normal" | "important" | "critical";
export type ScheduleType = "daily" | "weekly" | "interval_days" | "once";
export type DispatchChannel = "in_app" | "bale" | "sms";

export interface StaffTargetInfo {
  username: string;
  fullName: string;
  mobile: string;
}

const DEFAULT_DUTIES: Array<{
  title: string;
  description: string;
  category: DutyCategory;
  priority: DutyPriority;
}> = [
  {
    title: "رعایت اتیکت رفتاری",
    description:
      "همواره با ادب، آرامش، احترام و لحن حرفه‌ای با مشتریان و همکاران برخورد نمایید و شأن و اعتبار مجموعه را در تمامی تعاملات حفظ کنید.",
    category: "etiquette",
    priority: "critical",
  },
  {
    title: "دقت در پاسخگویی به تماس‌های تلفنی",
    description:
      "تماس‌های ورودی را حداکثر تا زنگ سوم با سلام و معرفی کامل مجموعه پاسخ دهید، گوش شنوا داشته باشید و اطلاعات دقیق و پیگیری به‌موقع ثبت نمایید.",
    category: "phone",
    priority: "critical",
  },
  {
    title: "استقبال از مشتری",
    description:
      "به محض ورود مشتری به مجموعه، با روی گشاده و احترام از او استقبال کنید، راهنمایی لازم را ارائه دهید و زمان انتظار را به حداقل برسانید.",
    category: "reception",
    priority: "important",
  },
  {
    title: "صحبت آهسته در حضور مشتریان",
    description:
      "در فضای سالن فروش و حضور مشتریان با تن صدای آرام، شمرده و محترمانه صحبت کنید و از مکالمات بلند و غیرضروری خودداری فرمایید.",
    category: "etiquette",
    priority: "important",
  },
  {
    title: "پرهیز از تجمع و بحث در فضای غیر از محل استراحت",
    description:
      "برای حفظ نظم، آرامش و تصویر حرفه‌ای نمایندگی، از تجمع و گفتگوهای غیرکاری در سالن فروش و خارج از فضای استراحت پرهیز کنید.",
    category: "team",
    priority: "important",
  },
  {
    title: "پوشش صحیح لباس مطابق استاندارد",
    description:
      "استفاده از لباس فرم یا پوشش رسمی، مرتب و مطابق استانداردهای سازمانی به همراه آراستگی ظاهری در تمامی ساعات کاری الزامی است.",
    category: "appearance",
    priority: "important",
  },
  {
    title: "لبخند هنگام ورود مشتریان محترم به نمایندگی",
    description:
      "هنگام ورود مشتریان محترم به نمایندگی حتماً ارتباط چشمی محترمانه برقرار کرده و با لبخند صمیمی احساس خوشامدگویی منتقل نمایید.",
    category: "reception",
    priority: "critical",
  },
];

const safeJsonParse = <T>(raw: unknown, fallback: T): T => {
  if (!raw || typeof raw !== "string") return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
};

const isAdminSession = (session: SessionPayload): boolean =>
  Boolean(session.isAdmin || session.permissionLevel === 0 || session.permissionLevel >= 10);

const requireAuth = (req: express.Request, res: express.Response): SessionPayload | null => {
  const session = extractSession(req);
  if (!session) {
    res.status(401).json({ error: "برای دسترسی به بخش شرح وظایف و یادآوری‌ها باید وارد حساب شوید." });
    return null;
  }
  return session;
};

const requireAdmin = (req: express.Request, res: express.Response): SessionPayload | null => {
  const session = requireAuth(req, res);
  if (!session) return null;
  if (!isAdminSession(session)) {
    res.status(403).json({ error: "فقط مدیران سیستم مجاز به مدیریت شرح وظایف و زمان‌بندی ارسال هستند." });
    return null;
  }
  return session;
};

const getTehranClock = (now = new Date()) => {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Tehran",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    weekday: "short",
    hour12: false,
  }).formatToParts(now);

  const get = (t: string) => parts.find((p) => p.type === t)?.value || "";
  const yyyy = get("year");
  const mm = get("month");
  const dd = get("day");
  const hh = get("hour") === "24" ? "00" : get("hour");
  const mi = get("minute");
  const wkMap: Record<string, number> = {
    Sun: 0,
    Mon: 1,
    Tue: 2,
    Wed: 3,
    Thu: 4,
    Fri: 5,
    Sat: 6,
  };
  return {
    dateKey: `${yyyy}-${mm}-${dd}`,
    timeKey: `${hh}:${mi}`,
    minuteKey: `${yyyy}-${mm}-${dd} ${hh}:${mi}`,
    weekday: wkMap[get("weekday")] ?? now.getDay(),
  };
};

let schemaReady = false;
let schedulerStarted = false;

export const ensureStaffDutiesTables = async (db?: Pool): Promise<void> => {
  if (schemaReady) return;
  const pool = db || getPool();

  await pool.query(`
    CREATE TABLE IF NOT EXISTS \`staff_duty_items\` (
      \`id\` INT AUTO_INCREMENT PRIMARY KEY,
      \`title\` VARCHAR(191) NOT NULL,
      \`description\` TEXT NOT NULL,
      \`category\` VARCHAR(64) NOT NULL DEFAULT 'general',
      \`priority\` ENUM('normal','important','critical') NOT NULL DEFAULT 'important',
      \`target_mode\` ENUM('all','selected') NOT NULL DEFAULT 'all',
      \`target_usernames_json\` TEXT NULL,
      \`is_active\` TINYINT(1) NOT NULL DEFAULT 1,
      \`created_by\` VARCHAR(120) NULL,
      \`created_at\` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      \`updated_at\` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
      INDEX \`idx_staff_duty_active\` (\`is_active\`),
      INDEX \`idx_staff_duty_cat\` (\`category\`)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  `);

  await pool.query(`
    CREATE TABLE IF NOT EXISTS \`staff_duty_schedules\` (
      \`id\` INT AUTO_INCREMENT PRIMARY KEY,
      \`title\` VARCHAR(191) NOT NULL,
      \`duty_ids_json\` TEXT NOT NULL,
      \`custom_intro\` TEXT NULL,
      \`schedule_type\` ENUM('daily','weekly','interval_days','once') NOT NULL DEFAULT 'weekly',
      \`send_time\` VARCHAR(16) NOT NULL DEFAULT '09:00',
      \`weekdays_json\` TEXT NULL,
      \`interval_days\` INT NULL,
      \`once_date\` VARCHAR(16) NULL,
      \`target_mode\` ENUM('all','selected') NOT NULL DEFAULT 'all',
      \`target_usernames_json\` TEXT NULL,
      \`channels_json\` TEXT NOT NULL,
      \`is_active\` TINYINT(1) NOT NULL DEFAULT 1,
      \`last_run_at\` DATETIME NULL,
      \`last_run_date_key\` VARCHAR(32) NULL,
      \`created_by\` VARCHAR(120) NULL,
      \`created_at\` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      \`updated_at\` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
      INDEX \`idx_staff_sched_active\` (\`is_active\`),
      INDEX \`idx_staff_sched_time\` (\`send_time\`)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  `);

  await pool.query(`
    CREATE TABLE IF NOT EXISTS \`staff_duty_logs\` (
      \`id\` INT AUTO_INCREMENT PRIMARY KEY,
      \`schedule_id\` INT NULL,
      \`duty_id\` INT NULL,
      \`recipient_username\` VARCHAR(120) NOT NULL,
      \`recipient_name\` VARCHAR(191) NOT NULL DEFAULT '',
      \`recipient_phone\` VARCHAR(32) NOT NULL DEFAULT '',
      \`channel\` VARCHAR(32) NOT NULL,
      \`title\` VARCHAR(191) NOT NULL,
      \`message_text\` TEXT NOT NULL,
      \`status\` VARCHAR(24) NOT NULL,
      \`error_message\` TEXT NULL,
      \`trigger_type\` VARCHAR(24) NOT NULL DEFAULT 'manual',
      \`sent_at\` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      INDEX \`idx_staff_duty_log_sent\` (\`sent_at\`),
      INDEX \`idx_staff_duty_log_user\` (\`recipient_username\`)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  `);

  await pool.query(`
    CREATE TABLE IF NOT EXISTS \`staff_duty_acknowledgments\` (
      \`id\` INT AUTO_INCREMENT PRIMARY KEY,
      \`duty_id\` INT NOT NULL,
      \`username\` VARCHAR(120) NOT NULL,
      \`ack_date\` VARCHAR(16) NOT NULL,
      \`acknowledged_at\` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      UNIQUE KEY \`uq_staff_duty_ack\` (\`duty_id\`, \`username\`, \`ack_date\`),
      INDEX \`idx_staff_ack_date\` (\`ack_date\`)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  `);

  // Seed default dealership standards once when empty
  const [cntRows] = await pool.query<RowDataPacket[]>(
    "SELECT COUNT(*) AS cnt FROM `staff_duty_items`"
  );
  if (Number(cntRows[0]?.cnt || 0) === 0) {
    const insertedIds: number[] = [];
    for (const d of DEFAULT_DUTIES) {
      const [res] = await pool.execute<ResultSetHeader>(
        `INSERT INTO \`staff_duty_items\`
         (\`title\`, \`description\`, \`category\`, \`priority\`, \`target_mode\`, \`target_usernames_json\`, \`is_active\`, \`created_by\`)
         VALUES (?, ?, ?, ?, 'all', '[]', 1, 'system')`,
        [d.title, d.description, d.category, d.priority]
      );
      insertedIds.push(Number(res.insertId));
    }

    const [schedCnt] = await pool.query<RowDataPacket[]>(
      "SELECT COUNT(*) AS cnt FROM `staff_duty_schedules`"
    );
    if (Number(schedCnt[0]?.cnt || 0) === 0 && insertedIds.length > 0) {
      // Default Sat-Thu 09:00 Tehran morning reminder via in-app notification
      await pool.execute(
        `INSERT INTO \`staff_duty_schedules\`
         (\`title\`, \`duty_ids_json\`, \`custom_intro\`, \`schedule_type\`, \`send_time\`, \`weekdays_json\`,
          \`target_mode\`, \`target_usernames_json\`, \`channels_json\`, \`is_active\`, \`created_by\`)
         VALUES (?, ?, ?, 'weekly', '09:00', ?, 'all', '[]', ?, 1, 'system')`,
        [
          "یادآوری شروع شیفت صبح و اصول حرفه‌ای",
          JSON.stringify(insertedIds),
          "همکار گرامی، صبح بخیر! لطفاً پیش از آغاز کار امروز به نکات استاندارد زیر توجه فرمایید:",
          JSON.stringify([6, 0, 1, 2, 3, 4]), // Sat..Thu
          JSON.stringify(["in_app"]),
        ]
      );
    }
  }

  schemaReady = true;
};

const findColCI = (cols: Set<string>, candidates: string[]): string | undefined => {
  const m = new Map<string, string>();
  for (const c of cols) m.set(c.toLowerCase(), c);
  for (const cand of candidates) {
    const found = m.get(cand.toLowerCase());
    if (found) return found;
  }
  return undefined;
};

const loadAllStaff = async (db: Pool): Promise<StaffTargetInfo[]> => {
  const candidates = ["users", "staff", "employees", "admins"];
  for (const t of candidates) {
    try {
      const actual = await resolveActualTableName(db, t);
      const cols = await getTableColumns(actual);
      const userCol = findColCI(cols, ["username", "user_name"]);
      if (!userCol) continue;
      const nameCol = findColCI(cols, ["full_name", "fullName", "FullName", "name"]);
      const mobileCol = findColCI(cols, ["mobile", "phone", "phoneNumber", "cellphone"]);
      const activeCol = findColCI(cols, ["is_active", "isActive", "active", "enabled"]);

      const selectParts = [
        `\`${userCol}\` AS username`,
        nameCol ? `\`${nameCol}\` AS full_name` : `\`${userCol}\` AS full_name`,
        mobileCol ? `\`${mobileCol}\` AS mobile` : "'' AS mobile",
      ];
      const whereClause = activeCol ? `WHERE COALESCE(\`${activeCol}\`, 1) <> 0` : "";
      const [rows] = await db.query<RowDataPacket[]>(
        `SELECT ${selectParts.join(", ")} FROM \`${actual}\` ${whereClause} ORDER BY \`${userCol}\` ASC LIMIT 300`
      );
      const seen = new Set<string>();
      const list: StaffTargetInfo[] = [];
      for (const r of rows) {
        const u = String(r.username || "").trim();
        if (!u || seen.has(u.toLowerCase())) continue;
        seen.add(u.toLowerCase());
        list.push({
          username: u,
          fullName: String(r.full_name || u).trim(),
          mobile: String(r.mobile || "").trim(),
        });
      }
      if (list.length > 0) return list;
    } catch {
      // try next table name
    }
  }
  return [];
};

const mapDutyRow = (r: RowDataPacket) => ({
  id: Number(r.id),
  title: String(r.title || ""),
  description: String(r.description || ""),
  category: String(r.category || "general") as DutyCategory,
  priority: (["normal", "important", "critical"].includes(r.priority)
    ? r.priority
    : "important") as DutyPriority,
  targetMode: r.target_mode === "selected" ? "selected" : "all",
  targetUsernames: safeJsonParse<string[]>(r.target_usernames_json, []),
  isActive: Boolean(r.is_active),
  createdBy: String(r.created_by || ""),
  createdAt: r.created_at ? String(r.created_at) : "",
  updatedAt: r.updated_at ? String(r.updated_at) : "",
});

const mapScheduleRow = (r: RowDataPacket) => ({
  id: Number(r.id),
  title: String(r.title || ""),
  dutyIds: safeJsonParse<number[]>(r.duty_ids_json, []).map(Number).filter(Number.isFinite),
  customIntro: String(r.custom_intro || ""),
  scheduleType: (["daily", "weekly", "interval_days", "once"].includes(r.schedule_type)
    ? r.schedule_type
    : "weekly") as ScheduleType,
  sendTime: String(r.send_time || "09:00"),
  weekdays: safeJsonParse<number[]>(r.weekdays_json, [6, 0, 1, 2, 3, 4]),
  intervalDays: r.interval_days ? Number(r.interval_days) : 1,
  onceDate: r.once_date ? String(r.once_date) : "",
  targetMode: r.target_mode === "selected" ? "selected" : "all",
  targetUsernames: safeJsonParse<string[]>(r.target_usernames_json, []),
  channels: safeJsonParse<DispatchChannel[]>(r.channels_json, ["in_app"]).filter((c) =>
    ["in_app", "bale", "sms"].includes(c)
  ),
  isActive: Boolean(r.is_active),
  lastRunAt: r.last_run_at ? String(r.last_run_at) : null,
  lastRunDateKey: r.last_run_date_key ? String(r.last_run_date_key) : null,
  createdBy: String(r.created_by || ""),
  createdAt: r.created_at ? String(r.created_at) : "",
  updatedAt: r.updated_at ? String(r.updated_at) : "",
});

const resolveRecipients = (
  allStaff: StaffTargetInfo[],
  targetMode: "all" | "selected",
  selectedUsernames: string[]
): StaffTargetInfo[] => {
  if (targetMode === "all") return allStaff;
  const allow = new Set(selectedUsernames.map((u) => String(u).trim().toLowerCase()).filter(Boolean));
  return allStaff.filter((s) => allow.has(s.username.toLowerCase()));
};

const buildReminderText = (
  title: string,
  intro: string,
  duties: Array<{ title: string; description: string }>
): string => {
  const lines: string[] = [];
  if (intro.trim()) {
    lines.push(intro.trim());
    lines.push("");
  }
  if (duties.length === 1) {
    lines.push(`• ${duties[0].title}`);
    if (duties[0].description.trim()) lines.push(duties[0].description.trim());
  } else {
    duties.forEach((d, idx) => {
      lines.push(`${idx + 1}. ${d.title}`);
      if (d.description.trim()) lines.push(`   ${d.description.trim()}`);
    });
  }
  return lines.join("\n").trim() || title;
};

const dispatchToRecipients = async (
  db: Pool,
  opts: {
    scheduleId?: number | null;
    dutyId?: number | null;
    title: string;
    messageText: string;
    recipients: StaffTargetInfo[];
    channels: DispatchChannel[];
    triggerType: "scheduled" | "manual";
  }
) => {
  const activeChannels: DispatchChannel[] = opts.channels.length
    ? Array.from(new Set(opts.channels))
    : ["in_app"];
  const needsExternal = activeChannels.includes("bale") || activeChannels.includes("sms");
  let msgCfg: Awaited<ReturnType<typeof loadMessagingConfig>> | null = null;
  if (needsExternal) {
    try {
      msgCfg = await loadMessagingConfig(db, resolveActualTableName);
    } catch (err) {
      console.warn("staffDuties loadMessagingConfig warning:", err);
    }
  }

  let sentCount = 0;
  let failedCount = 0;

  for (const person of opts.recipients) {
    for (const ch of activeChannels) {
      let status: "sent" | "failed" = "sent";
      let errorMsg: string | null = null;

      try {
        if (ch === "in_app") {
          await broadcastPwaNotification(person.username, {
            id: `duty_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
            channel: "DUTY",
            title: opts.title,
            body: opts.messageText,
            createdAt: new Date().toISOString(),
          });
        } else if (ch === "bale") {
          if (!person.mobile) throw new Error("شماره موبایل برای این کاربر ثبت نشده است.");
          if (!msgCfg) throw new Error("تنظیمات پیام‌رسان بله در دسترس نیست.");
          const res = await sendViaBaleSafir(msgCfg, {
            phone: person.mobile,
            text: `${opts.title}\n\n${opts.messageText}`,
          });
          if (!res.ok) throw new Error(res.error || "خطا در ارسال پیام بله");
        } else if (ch === "sms") {
          if (!person.mobile) throw new Error("شماره موبایل برای این کاربر ثبت نشده است.");
          if (!msgCfg) throw new Error("تنظیمات پنل پیامک در دسترس نیست.");
          const res = await sendViaSmsPanel(msgCfg, {
            phone: person.mobile,
            message: `${opts.title}\n${opts.messageText}`,
          });
          if (!res.ok) throw new Error(res.error || "خطا در ارسال پیامک");
        }
      } catch (err: any) {
        status = "failed";
        errorMsg = String(err?.message || "خطا در ارسال").slice(0, 500);
      }

      if (status === "sent") sentCount += 1;
      else failedCount += 1;

      await db.execute(
        `INSERT INTO \`staff_duty_logs\`
         (\`schedule_id\`, \`duty_id\`, \`recipient_username\`, \`recipient_name\`, \`recipient_phone\`,
          \`channel\`, \`title\`, \`message_text\`, \`status\`, \`error_message\`, \`trigger_type\`)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          opts.scheduleId ?? null,
          opts.dutyId ?? null,
          person.username,
          person.fullName,
          person.mobile,
          ch,
          opts.title.slice(0, 190),
          opts.messageText,
          status,
          errorMsg,
          opts.triggerType,
        ]
      );
    }
  }

  return { sentCount, failedCount, recipientCount: opts.recipients.length };
};

const runSchedule = async (
  db: Pool,
  scheduleRow: RowDataPacket,
  triggerType: "scheduled" | "manual"
) => {
  const sched = mapScheduleRow(scheduleRow);
  const [dutyRows] = await db.query<RowDataPacket[]>(
    "SELECT * FROM `staff_duty_items` WHERE `is_active` = 1 ORDER BY `id` ASC"
  );
  const activeDuties = dutyRows.map(mapDutyRow);
  const selectedDuties = sched.dutyIds.length
    ? activeDuties.filter((d) => sched.dutyIds.includes(d.id))
    : activeDuties;

  if (selectedDuties.length === 0) {
    return { sentCount: 0, failedCount: 0, recipientCount: 0 };
  }

  const allStaff = await loadAllStaff(db);
  const recipients = resolveRecipients(
    allStaff,
    sched.targetMode as "all" | "selected",
    sched.targetUsernames
  );
  const messageText = buildReminderText(sched.title, sched.customIntro, selectedDuties);

  return dispatchToRecipients(db, {
    scheduleId: sched.id,
    dutyId: selectedDuties.length === 1 ? selectedDuties[0].id : null,
    title: sched.title,
    messageText,
    recipients,
    channels: sched.channels,
    triggerType,
  });
};

const checkDueSchedules = async () => {
  try {
    const db = getPool();
    await ensureStaffDutiesTables(db);
    const clock = getTehranClock();
    const [rows] = await db.query<RowDataPacket[]>(
      "SELECT * FROM `staff_duty_schedules` WHERE `is_active` = 1 AND `send_time` = ?",
      [clock.timeKey]
    );
    if (!rows.length) return;

    for (const row of rows) {
      const sched = mapScheduleRow(row);
      if (sched.lastRunDateKey === clock.minuteKey) continue;

      let isDue = false;
      if (sched.scheduleType === "daily") {
        isDue = true;
      } else if (sched.scheduleType === "weekly") {
        isDue = sched.weekdays.includes(clock.weekday);
      } else if (sched.scheduleType === "once") {
        isDue = Boolean(sched.onceDate && sched.onceDate === clock.dateKey);
      } else if (sched.scheduleType === "interval_days") {
        const every = Math.max(1, Number(sched.intervalDays || 1));
        if (!sched.lastRunAt) {
          isDue = true;
        } else {
          const lastMs = new Date(sched.lastRunAt.replace(" ", "T")).getTime();
          const diffDays = Number.isFinite(lastMs)
            ? (Date.now() - lastMs) / (24 * 60 * 60 * 1000)
            : every;
          isDue = diffDays >= every - 0.05;
        }
      }

      if (!isDue) continue;

      // Atomically claim this minute so duplicate timers never double-send
      const [claim] = await db.execute<ResultSetHeader>(
        "UPDATE `staff_duty_schedules` SET `last_run_at` = NOW(), `last_run_date_key` = ? WHERE `id` = ? AND (COALESCE(`last_run_date_key`, '') <> ?)",
        [clock.minuteKey, sched.id, clock.minuteKey]
      );
      if (Number(claim.affectedRows || 0) === 0) continue;

      await runSchedule(db, row, "scheduled");

      if (sched.scheduleType === "once") {
        await db.execute("UPDATE `staff_duty_schedules` SET `is_active` = 0 WHERE `id` = ?", [
          sched.id,
        ]);
      }
    }
  } catch (err) {
    console.warn("staffDuties scheduler tick warning:", (err as any)?.message || err);
  }
};

export const startStaffDutiesScheduler = (): void => {
  if (schedulerStarted) return;
  schedulerStarted = true;
  const timer = setInterval(() => {
    void checkDueSchedules();
  }, 60_000);
  if (typeof (timer as any).unref === "function") {
    (timer as any).unref();
  }
};

// ---------- Express Routes ----------

export const mountStaffDutiesRoutes = (app: express.Application): void => {
  // Logged-in staff member's personal duties for today + acknowledgments + recent reminders
  app.get("/api/staff-duties/my-today", async (req, res) => {
    const session = requireAuth(req, res);
    if (!session) return;
    try {
      const db = getPool();
      await ensureStaffDutiesTables(db);
      const clock = getTehranClock();

      const [dutyRows] = await db.query<RowDataPacket[]>(
        "SELECT * FROM `staff_duty_items` WHERE `is_active` = 1 ORDER BY FIELD(`priority`, 'critical', 'important', 'normal'), `id` ASC"
      );
      const [ackRows] = await db.execute<RowDataPacket[]>(
        "SELECT duty_id, acknowledged_at FROM `staff_duty_acknowledgments` WHERE `username` = ? AND `ack_date` = ?",
        [session.username, clock.dateKey]
      );
      const ackMap = new Map<number, string>();
      for (const a of ackRows) ackMap.set(Number(a.duty_id), String(a.acknowledged_at || ""));

      const meLower = session.username.toLowerCase();
      const myDuties = dutyRows
        .map(mapDutyRow)
        .filter(
          (d) =>
            d.targetMode === "all" ||
            d.targetUsernames.some((u) => String(u).trim().toLowerCase() === meLower)
        )
        .map((d) => ({
          ...d,
          acknowledgedToday: ackMap.has(d.id),
          acknowledgedAt: ackMap.get(d.id) || null,
        }));

      const [recentLogs] = await db.execute<RowDataPacket[]>(
        "SELECT id, title, message_text, channel, sent_at FROM `staff_duty_logs` WHERE LOWER(`recipient_username`) = ? ORDER BY `id` DESC LIMIT 15",
        [meLower]
      );

      res.json({
        dateKey: clock.dateKey,
        canManage: isAdminSession(session),
        duties: myDuties,
        recentReminders: recentLogs,
      });
    } catch (err: any) {
      res.status(500).json({ error: String(err?.message || "خطا در دریافت وظایف امروز") });
    }
  });

  // Acknowledge a duty for today (by logged-in staff member)
  app.post("/api/staff-duties/duties/:id/ack", async (req, res) => {
    const session = requireAuth(req, res);
    if (!session) return;
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      return res.status(400).json({ error: "شناسه وظیفه نامعتبر است." });
    }
    try {
      const db = getPool();
      await ensureStaffDutiesTables(db);
      const clock = getTehranClock();
      await db.execute(
        `INSERT INTO \`staff_duty_acknowledgments\` (\`duty_id\`, \`username\`, \`ack_date\`)
         VALUES (?, ?, ?)
         ON DUPLICATE KEY UPDATE \`acknowledged_at\` = NOW()`,
        [id, session.username, clock.dateKey]
      );
      res.json({ success: true, dutyId: id, ackDate: clock.dateKey });
    } catch (err: any) {
      res.status(500).json({ error: String(err?.message || "خطا در ثبت تایید مطالعه وظیفه") });
    }
  });

  // Admin overview: duties, schedules, staff list, today's ack counts, and recent logs
  app.get("/api/staff-duties/overview", async (req, res) => {
    if (!requireAdmin(req, res)) return;
    try {
      const db = getPool();
      await ensureStaffDutiesTables(db);
      const clock = getTehranClock();

      const [dutyRows] = await db.query<RowDataPacket[]>(
        "SELECT * FROM `staff_duty_items` ORDER BY `is_active` DESC, FIELD(`priority`, 'critical', 'important', 'normal'), `id` ASC"
      );
      const [schedRows] = await db.query<RowDataPacket[]>(
        "SELECT * FROM `staff_duty_schedules` ORDER BY `is_active` DESC, `send_time` ASC, `id` ASC"
      );
      const [logRows] = await db.query<RowDataPacket[]>(
        "SELECT * FROM `staff_duty_logs` ORDER BY `id` DESC LIMIT 120"
      );
      const [ackRows] = await db.execute<RowDataPacket[]>(
        "SELECT duty_id, COUNT(*) AS cnt FROM `staff_duty_acknowledgments` WHERE `ack_date` = ? GROUP BY duty_id",
        [clock.dateKey]
      );
      const ackByDuty: Record<number, number> = {};
      for (const a of ackRows) ackByDuty[Number(a.duty_id)] = Number(a.cnt || 0);

      const staff = await loadAllStaff(db);
      const duties = dutyRows.map((r) => {
        const mapped = mapDutyRow(r);
        return {
          ...mapped,
          ackedTodayCount: ackByDuty[mapped.id] || 0,
        };
      });

      res.json({
        dateKey: clock.dateKey,
        serverTimeTehran: clock.timeKey,
        duties,
        schedules: schedRows.map(mapScheduleRow),
        logs: logRows,
        staff,
      });
    } catch (err: any) {
      res.status(500).json({ error: String(err?.message || "خطا در دریافت اطلاعات مدیریت وظایف") });
    }
  });

  // Create duty
  app.post("/api/staff-duties/duties", async (req, res) => {
    const session = requireAdmin(req, res);
    if (!session) return;
    const title = String(req.body?.title || "").trim().slice(0, 190);
    const description = String(req.body?.description || "").trim().slice(0, 2000);
    if (!title) return res.status(400).json({ error: "عنوان شرح وظیفه الزامی است." });
    const category = String(req.body?.category || "general").slice(0, 64);
    const priority: DutyPriority = ["normal", "important", "critical"].includes(req.body?.priority)
      ? req.body.priority
      : "important";
    const targetMode = req.body?.targetMode === "selected" ? "selected" : "all";
    const targetUsernames = Array.isArray(req.body?.targetUsernames)
      ? req.body.targetUsernames.map((u: any) => String(u).trim()).filter(Boolean)
      : [];
    const isActive = req.body?.isActive === false ? 0 : 1;

    try {
      const db = getPool();
      await ensureStaffDutiesTables(db);
      const [ins] = await db.execute<ResultSetHeader>(
        `INSERT INTO \`staff_duty_items\`
         (\`title\`, \`description\`, \`category\`, \`priority\`, \`target_mode\`, \`target_usernames_json\`, \`is_active\`, \`created_by\`)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        [title, description, category, priority, targetMode, JSON.stringify(targetUsernames), isActive, session.username]
      );
      const [rows] = await db.execute<RowDataPacket[]>(
        "SELECT * FROM `staff_duty_items` WHERE `id` = ? LIMIT 1",
        [ins.insertId]
      );
      res.status(201).json({ success: true, duty: mapDutyRow(rows[0]) });
    } catch (err: any) {
      res.status(500).json({ error: String(err?.message || "خطا در ثبت شرح وظیفه") });
    }
  });

  // Update duty
  app.put("/api/staff-duties/duties/:id", async (req, res) => {
    if (!requireAdmin(req, res)) return;
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      return res.status(400).json({ error: "شناسه نامعتبر است." });
    }
    try {
      const db = getPool();
      await ensureStaffDutiesTables(db);
      const [existing] = await db.execute<RowDataPacket[]>(
        "SELECT * FROM `staff_duty_items` WHERE `id` = ? LIMIT 1",
        [id]
      );
      if (!existing[0]) return res.status(404).json({ error: "شرح وظیفه یافت نشد." });
      const cur = mapDutyRow(existing[0]);

      const title = req.body?.title !== undefined ? String(req.body.title).trim().slice(0, 190) : cur.title;
      if (!title) return res.status(400).json({ error: "عنوان الزامی است." });
      const description =
        req.body?.description !== undefined ? String(req.body.description).trim().slice(0, 2000) : cur.description;
      const category = req.body?.category !== undefined ? String(req.body.category).slice(0, 64) : cur.category;
      const priority: DutyPriority = ["normal", "important", "critical"].includes(req.body?.priority)
        ? req.body.priority
        : cur.priority;
      const targetMode = req.body?.targetMode !== undefined
        ? req.body.targetMode === "selected" ? "selected" : "all"
        : cur.targetMode;
      const targetUsernames = Array.isArray(req.body?.targetUsernames)
        ? req.body.targetUsernames.map((u: any) => String(u).trim()).filter(Boolean)
        : cur.targetUsernames;
      const isActive = req.body?.isActive !== undefined ? (req.body.isActive ? 1 : 0) : cur.isActive ? 1 : 0;

      await db.execute(
        `UPDATE \`staff_duty_items\`
         SET \`title\` = ?, \`description\` = ?, \`category\` = ?, \`priority\` = ?,
             \`target_mode\` = ?, \`target_usernames_json\` = ?, \`is_active\` = ?
         WHERE \`id\` = ?`,
        [title, description, category, priority, targetMode, JSON.stringify(targetUsernames), isActive, id]
      );
      const [updated] = await db.execute<RowDataPacket[]>(
        "SELECT * FROM `staff_duty_items` WHERE `id` = ? LIMIT 1",
        [id]
      );
      res.json({ success: true, duty: mapDutyRow(updated[0]) });
    } catch (err: any) {
      res.status(500).json({ error: String(err?.message || "خطا در ویرایش شرح وظیفه") });
    }
  });

  // Delete duty
  app.delete("/api/staff-duties/duties/:id", async (req, res) => {
    if (!requireAdmin(req, res)) return;
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      return res.status(400).json({ error: "شناسه نامعتبر است." });
    }
    try {
      const db = getPool();
      await ensureStaffDutiesTables(db);
      await db.execute("DELETE FROM `staff_duty_items` WHERE `id` = ?", [id]);
      res.json({ success: true });
    } catch (err: any) {
      res.status(500).json({ error: String(err?.message || "خطا در حذف شرح وظیفه") });
    }
  });

  // Manual immediate dispatch of a single duty
  app.post("/api/staff-duties/duties/:id/send-now", async (req, res) => {
    if (!requireAdmin(req, res)) return;
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      return res.status(400).json({ error: "شناسه نامعتبر است." });
    }
    const channels: DispatchChannel[] = Array.isArray(req.body?.channels)
      ? req.body.channels.filter((c: any) => ["in_app", "bale", "sms"].includes(c))
      : ["in_app"];

    try {
      const db = getPool();
      await ensureStaffDutiesTables(db);
      const [rows] = await db.execute<RowDataPacket[]>(
        "SELECT * FROM `staff_duty_items` WHERE `id` = ? LIMIT 1",
        [id]
      );
      if (!rows[0]) return res.status(404).json({ error: "شرح وظیفه یافت نشد." });
      const duty = mapDutyRow(rows[0]);
      const allStaff = await loadAllStaff(db);
      const recipients = resolveRecipients(
        allStaff,
        duty.targetMode as "all" | "selected",
        duty.targetUsernames
      );
      const intro = String(req.body?.intro || "یادآوری مهم شرح وظایف روزانه:").trim();
      const text = buildReminderText(duty.title, intro, [duty]);
      const stats = await dispatchToRecipients(db, {
        dutyId: duty.id,
        title: `یادآوری: ${duty.title}`,
        messageText: text,
        recipients,
        channels: channels.length ? channels : ["in_app"],
        triggerType: "manual",
      });
      res.json({ success: true, ...stats });
    } catch (err: any) {
      res.status(500).json({ error: String(err?.message || "خطا در ارسال یادآوری") });
    }
  });

  // Create schedule
  app.post("/api/staff-duties/schedules", async (req, res) => {
    const session = requireAdmin(req, res);
    if (!session) return;
    const title = String(req.body?.title || "").trim().slice(0, 190);
    if (!title) return res.status(400).json({ error: "عنوان برنامه زمانی الزامی است." });
    const sendTime = String(req.body?.sendTime || "09:00").trim();
    if (!/^\d{2}:\d{2}$/.test(sendTime)) {
      return res.status(400).json({ error: "ساعت ارسال باید با فرمت HH:mm باشد (مثال: 09:00)." });
    }
    const scheduleType: ScheduleType = ["daily", "weekly", "interval_days", "once"].includes(req.body?.scheduleType)
      ? req.body.scheduleType
      : "weekly";
    const dutyIds = Array.isArray(req.body?.dutyIds)
      ? req.body.dutyIds.map(Number).filter((n: number) => Number.isInteger(n) && n > 0)
      : [];
    const weekdays = Array.isArray(req.body?.weekdays)
      ? req.body.weekdays.map(Number).filter((n: number) => Number.isInteger(n) && n >= 0 && n <= 6)
      : [6, 0, 1, 2, 3, 4];
    const intervalDays = req.body?.intervalDays ? Math.max(1, Number(req.body.intervalDays)) : 1;
    const onceDate = req.body?.onceDate ? String(req.body.onceDate).trim().slice(0, 16) : null;
    const targetMode = req.body?.targetMode === "selected" ? "selected" : "all";
    const targetUsernames = Array.isArray(req.body?.targetUsernames)
      ? req.body.targetUsernames.map((u: any) => String(u).trim()).filter(Boolean)
      : [];
    const channels: DispatchChannel[] = Array.isArray(req.body?.channels)
      ? req.body.channels.filter((c: any) => ["in_app", "bale", "sms"].includes(c))
      : ["in_app"];
    const customIntro = String(req.body?.customIntro || "").trim().slice(0, 1000);
    const isActive = req.body?.isActive === false ? 0 : 1;

    try {
      const db = getPool();
      await ensureStaffDutiesTables(db);
      const [ins] = await db.execute<ResultSetHeader>(
        `INSERT INTO \`staff_duty_schedules\`
         (\`title\`, \`duty_ids_json\`, \`custom_intro\`, \`schedule_type\`, \`send_time\`, \`weekdays_json\`,
          \`interval_days\`, \`once_date\`, \`target_mode\`, \`target_usernames_json\`, \`channels_json\`, \`is_active\`, \`created_by\`)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          title,
          JSON.stringify(dutyIds),
          customIntro,
          scheduleType,
          sendTime,
          JSON.stringify(weekdays),
          intervalDays,
          onceDate,
          targetMode,
          JSON.stringify(targetUsernames),
          JSON.stringify(channels.length ? channels : ["in_app"]),
          isActive,
          session.username,
        ]
      );
      const [rows] = await db.execute<RowDataPacket[]>(
        "SELECT * FROM `staff_duty_schedules` WHERE `id` = ? LIMIT 1",
        [ins.insertId]
      );
      res.status(201).json({ success: true, schedule: mapScheduleRow(rows[0]) });
    } catch (err: any) {
      res.status(500).json({ error: String(err?.message || "خطا در ثبت برنامه زمانی") });
    }
  });

  // Update schedule
  app.put("/api/staff-duties/schedules/:id", async (req, res) => {
    if (!requireAdmin(req, res)) return;
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      return res.status(400).json({ error: "شناسه نامعتبر است." });
    }
    try {
      const db = getPool();
      await ensureStaffDutiesTables(db);
      const [existing] = await db.execute<RowDataPacket[]>(
        "SELECT * FROM `staff_duty_schedules` WHERE `id` = ? LIMIT 1",
        [id]
      );
      if (!existing[0]) return res.status(404).json({ error: "برنامه زمانی یافت نشد." });
      const cur = mapScheduleRow(existing[0]);

      const title = req.body?.title !== undefined ? String(req.body.title).trim().slice(0, 190) : cur.title;
      const sendTime = req.body?.sendTime !== undefined ? String(req.body.sendTime).trim() : cur.sendTime;
      if (!/^\d{2}:\d{2}$/.test(sendTime)) {
        return res.status(400).json({ error: "فرمت ساعت نامعتبر است (HH:mm)." });
      }
      const scheduleType: ScheduleType = ["daily", "weekly", "interval_days", "once"].includes(req.body?.scheduleType)
        ? req.body.scheduleType
        : cur.scheduleType;
      const dutyIds = Array.isArray(req.body?.dutyIds)
        ? req.body.dutyIds.map(Number).filter((n: number) => Number.isInteger(n) && n > 0)
        : cur.dutyIds;
      const weekdays = Array.isArray(req.body?.weekdays)
        ? req.body.weekdays.map(Number).filter((n: number) => Number.isInteger(n) && n >= 0 && n <= 6)
        : cur.weekdays;
      const intervalDays = req.body?.intervalDays !== undefined
        ? Math.max(1, Number(req.body.intervalDays || 1))
        : cur.intervalDays;
      const onceDate = req.body?.onceDate !== undefined ? String(req.body.onceDate).trim().slice(0, 16) || null : cur.onceDate || null;
      const targetMode = req.body?.targetMode !== undefined
        ? req.body.targetMode === "selected" ? "selected" : "all"
        : cur.targetMode;
      const targetUsernames = Array.isArray(req.body?.targetUsernames)
        ? req.body.targetUsernames.map((u: any) => String(u).trim()).filter(Boolean)
        : cur.targetUsernames;
      const channels: DispatchChannel[] = Array.isArray(req.body?.channels)
        ? req.body.channels.filter((c: any) => ["in_app", "bale", "sms"].includes(c))
        : cur.channels;
      const customIntro = req.body?.customIntro !== undefined ? String(req.body.customIntro).trim().slice(0, 1000) : cur.customIntro;
      const isActive = req.body?.isActive !== undefined ? (req.body.isActive ? 1 : 0) : cur.isActive ? 1 : 0;

      await db.execute(
        `UPDATE \`staff_duty_schedules\`
         SET \`title\` = ?, \`duty_ids_json\` = ?, \`custom_intro\` = ?, \`schedule_type\` = ?,
             \`send_time\` = ?, \`weekdays_json\` = ?, \`interval_days\` = ?, \`once_date\` = ?,
             \`target_mode\` = ?, \`target_usernames_json\` = ?, \`channels_json\` = ?, \`is_active\` = ?
         WHERE \`id\` = ?`,
        [
          title,
          JSON.stringify(dutyIds),
          customIntro,
          scheduleType,
          sendTime,
          JSON.stringify(weekdays),
          intervalDays,
          onceDate,
          targetMode,
          JSON.stringify(targetUsernames),
          JSON.stringify(channels.length ? channels : ["in_app"]),
          isActive,
          id,
        ]
      );
      const [updated] = await db.execute<RowDataPacket[]>(
        "SELECT * FROM `staff_duty_schedules` WHERE `id` = ? LIMIT 1",
        [id]
      );
      res.json({ success: true, schedule: mapScheduleRow(updated[0]) });
    } catch (err: any) {
      res.status(500).json({ error: String(err?.message || "خطا در ویرایش برنامه زمانی") });
    }
  });

  // Delete schedule
  app.delete("/api/staff-duties/schedules/:id", async (req, res) => {
    if (!requireAdmin(req, res)) return;
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      return res.status(400).json({ error: "شناسه نامعتبر است." });
    }
    try {
      const db = getPool();
      await ensureStaffDutiesTables(db);
      await db.execute("DELETE FROM `staff_duty_schedules` WHERE `id` = ?", [id]);
      res.json({ success: true });
    } catch (err: any) {
      res.status(500).json({ error: String(err?.message || "خطا در حذف برنامه زمانی") });
    }
  });

  // Run any schedule immediately
  app.post("/api/staff-duties/schedules/:id/run-now", async (req, res) => {
    if (!requireAdmin(req, res)) return;
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      return res.status(400).json({ error: "شناسه نامعتبر است." });
    }
    try {
      const db = getPool();
      await ensureStaffDutiesTables(db);
      const [rows] = await db.execute<RowDataPacket[]>(
        "SELECT * FROM `staff_duty_schedules` WHERE `id` = ? LIMIT 1",
        [id]
      );
      if (!rows[0]) return res.status(404).json({ error: "برنامه زمانی یافت نشد." });
      const stats = await runSchedule(db, rows[0], "manual");
      res.json({ success: true, ...stats });
    } catch (err: any) {
      res.status(500).json({ error: String(err?.message || "خطا در اجرای فوری برنامه زمانی") });
    }
  });
};
