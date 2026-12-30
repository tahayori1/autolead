import crypto from "crypto";
import type express from "express";
import type { Pool, RowDataPacket } from "mysql2/promise";
import {
  ensureMessagingTables,
  loadMessagingConfig,
  normalizeBalePhone,
  normalizeLocalPhone,
  recordDeliveryLog,
  sendViaBaleSafir,
  sendViaSmsPanel,
} from "./messagingService";
import { broadcastPwaNotification } from "./pwaNotifications";

export type NotificationChannelMode = "bale" | "sms" | "both";
export type NotificationTargetMode =
  | "admins"
  | "role"
  | "users"
  | "event_owner"
  | "customer"
  | "all_staff"
  | "mixed";

export type SystemEventKey =
  | "leave_created"
  | "leave_approved"
  | "leave_rejected"
  | "contract_saved"
  | "bank_letter_saved"
  | "leasing_completed"
  | "announcement_created"
  | "car_order_created"
  | "car_order_status_changed"
  | "password_reset_admin_alert"
  | "call_answered_survey"
  | "call_missed_apology"
  | "daily_price_list"
  | "daily_inventory_list";

export interface SystemNotificationRule {
  event_key: SystemEventKey;
  label: string;
  category: string;
  enabled: boolean;
  channels: NotificationChannelMode;
  target_mode: NotificationTargetMode;
  target_roles: string[];
  target_usernames: string[];
  template: string;
  schedule_time: string | null;
  survey_url: string | null;
  survey_cooldown_days: number;
  updated_by?: string | null;
  updated_at?: string | null;
}

export interface SystemNotificationDeps {
  getPool: () => Pool;
  requireAuth: express.RequestHandler;
  requireAdmin: express.RequestHandler;
  asyncHandler: (
    fn: (req: express.Request, res: express.Response) => Promise<any>
  ) => express.RequestHandler;
  resolveActualTableName: (db: Pool, name: string) => Promise<string>;
  loadUserPermissionProfile: (
    username: string,
    isBaseAdmin: boolean,
    permissionLevel: number
  ) => Promise<{
    roleId: string;
    roleTitle: string;
    userLevel: number;
    isFullAccess: boolean;
    permissions: any[];
  }>;
  isFullAccessUserRow: (row: Record<string, any>) => boolean;
}

const DEFAULT_SYSTEM_RULES: Omit<SystemNotificationRule, "updated_by" | "updated_at">[] = [
  {
    event_key: "leave_created",
    label: "ثبت درخواست مرخصی جدید",
    category: "hr",
    enabled: true,
    channels: "bale",
    target_mode: "admins",
    target_roles: ["management"],
    target_usernames: [],
    template:
      "درخواست مرخصی جدید ثبت شد.\nکاربر: {actorName}\nنوع/بازه: {details}\nتاریخ: {date}",
    schedule_time: null,
    survey_url: null,
    survey_cooldown_days: 0,
  },
  {
    event_key: "leave_approved",
    label: "تایید درخواست مرخصی",
    category: "hr",
    enabled: true,
    channels: "bale",
    target_mode: "event_owner",
    target_roles: [],
    target_usernames: [],
    template:
      "{ownerName} گرامی، درخواست مرخصی شما توسط {actorName} تایید شد.\nجزئیات: {details}\nتاریخ: {date}",
    schedule_time: null,
    survey_url: null,
    survey_cooldown_days: 0,
  },
  {
    event_key: "leave_rejected",
    label: "رد درخواست مرخصی",
    category: "hr",
    enabled: true,
    channels: "bale",
    target_mode: "event_owner",
    target_roles: [],
    target_usernames: [],
    template:
      "{ownerName} گرامی، درخواست مرخصی شما توسط {actorName} رد شد.\nجزئیات/توضیح: {details}\nتاریخ: {date}",
    schedule_time: null,
    survey_url: null,
    survey_cooldown_days: 0,
  },
  {
    event_key: "contract_saved",
    label: "ثبت قرارداد یا مبایعه‌نامه",
    category: "contracts",
    enabled: true,
    channels: "bale",
    target_mode: "admins",
    target_roles: ["management"],
    target_usernames: [],
    template:
      "قرارداد جدید در سامانه ثبت شد.\nعنوان: {title}\nمشتری/خریدار: {customerName}\nخودرو: {carModel}\nثبت‌کننده: {actorName}\nتاریخ: {date}",
    schedule_time: null,
    survey_url: null,
    survey_cooldown_days: 0,
  },
  {
    event_key: "bank_letter_saved",
    label: "ثبت نامه بانکی",
    category: "contracts",
    enabled: true,
    channels: "bale",
    target_mode: "admins",
    target_roles: ["management"],
    target_usernames: [],
    template:
      "نامه بانکی جدید ثبت شد.\nشماره نامه: {title}\nمشتری: {customerName}\nمبلغ: {amount}\nثبت‌کننده: {actorName}\nتاریخ: {date}",
    schedule_time: null,
    survey_url: null,
    survey_cooldown_days: 0,
  },
  {
    event_key: "leasing_completed",
    label: "تکمیل فرم لیزینگ",
    category: "contracts",
    enabled: true,
    channels: "bale",
    target_mode: "admins",
    target_roles: ["management"],
    target_usernames: [],
    template:
      "فرم لیزینگ ثبت/تکمیل شد.\nپرونده: {title}\nمتقاضی: {customerName}\nخودرو: {carModel}\nثبت‌کننده: {actorName}\nتاریخ: {date}",
    schedule_time: null,
    survey_url: null,
    survey_cooldown_days: 0,
  },
  {
    event_key: "announcement_created",
    label: "ثبت اطلاعیه داخلی جدید",
    category: "announcements",
    enabled: true,
    channels: "bale",
    target_mode: "all_staff",
    target_roles: [],
    target_usernames: [],
    template:
      "اطلاعیه داخلی جدید:\n{title}\n{details}\nثبت‌شده توسط: {actorName}\nتاریخ: {date}",
    schedule_time: null,
    survey_url: null,
    survey_cooldown_days: 0,
  },
  {
    event_key: "car_order_created",
    label: "ثبت سفارش فروش خودرو",
    category: "sales",
    enabled: true,
    channels: "bale",
    target_mode: "admins",
    target_roles: ["management"],
    target_usernames: [],
    template:
      "سفارش فروش جدید ثبت شد.\nکد پیگیری: {trackingCode}\nمشتری: {customerName}\nخودرو: {carModel}\nثبت‌کننده: {actorName}\nتاریخ: {date}",
    schedule_time: null,
    survey_url: null,
    survey_cooldown_days: 0,
  },
  {
    event_key: "car_order_status_changed",
    label: "تغییر وضعیت سفارش فروش",
    category: "sales",
    enabled: true,
    channels: "bale",
    target_mode: "event_owner",
    target_roles: [],
    target_usernames: [],
    template:
      "وضعیت سفارش فروش ({trackingCode}) برای خودرو {carModel} به «{status}» تغییر یافت.\nمشتری: {customerName}\nتغییردهنده: {actorName}",
    schedule_time: null,
    survey_url: null,
    survey_cooldown_days: 0,
  },
  {
    event_key: "password_reset_admin_alert",
    label: "هشدار بازیابی رمز بدون شماره تماس به مدیر",
    category: "security",
    enabled: true,
    channels: "bale",
    target_mode: "admins",
    target_roles: ["management"],
    target_usernames: [],
    template:
      "درخواست بازنشانی رمز عبور برای کاربری بدون شماره موبایل ثبت شد.\nنام کاربری: {username}\nنام: {ownerName}\nکد پیگیری: {trackingCode}\nتماس اعلام‌شده: {contactInfo}\nتوضیح: {details}",
    schedule_time: null,
    survey_url: null,
    survey_cooldown_days: 0,
  },
  {
    event_key: "call_answered_survey",
    label: "ارسال خودکار فرم نظرسنجی پس از تماس پاسخ‌داده‌شده",
    category: "telephony",
    enabled: false,
    channels: "both",
    target_mode: "customer",
    target_roles: [],
    target_usernames: [],
    template:
      "مشتری گرامی، از تماس شما با مجموعه حسینی خودرو سپاسگزاریم. لطفاً با تکمیل فرم نظرسنجی کوتاه زیر ما را در ارتقای کیفیت خدمات یاری فرمایید:\n{surveyUrl}",
    schedule_time: null,
    survey_url: "",
    survey_cooldown_days: 7,
  },
  {
    event_key: "call_missed_apology",
    label: "ارسال خودکار پیام عذرخواهی برای تماس بی‌پاسخ",
    category: "telephony",
    enabled: false,
    channels: "bale",
    target_mode: "customer",
    target_roles: [],
    target_usernames: [],
    template:
      "مشتری گرامی، پوزش می‌طلبیم که در زمان تماس شما موفق به پاسخگویی نشدیم. همکاران ما در حسینی خودرو در اولین فرصت با شما تماس خواهند گرفت.",
    schedule_time: null,
    survey_url: null,
    survey_cooldown_days: 1,
  },
  {
    event_key: "daily_price_list",
    label: "ارسال روزانه لیست قیمت خودروها",
    category: "daily",
    enabled: false,
    channels: "bale",
    target_mode: "users",
    target_roles: [],
    target_usernames: [],
    template: "لیست قیمت روز خودروها ({date}):\n{listBody}",
    schedule_time: "10:00",
    survey_url: null,
    survey_cooldown_days: 0,
  },
  {
    event_key: "daily_inventory_list",
    label: "ارسال روزانه لیست موجودی (بخشنامه فروش)",
    category: "daily",
    enabled: false,
    channels: "bale",
    target_mode: "users",
    target_roles: [],
    target_usernames: [],
    template: "لیست موجودی و بخشنامه‌های فروش ({date}):\n{listBody}",
    schedule_time: "09:30",
    survey_url: null,
    survey_cooldown_days: 0,
  },
];

let schemaReady = false;
let schemaPromise: Promise<void> | null = null;
let storedDeps: SystemNotificationDeps | null = null;
let schedulerTimer: NodeJS.Timeout | null = null;

const safeJsonArray = (raw: unknown): string[] => {
  if (Array.isArray(raw)) {
    return raw.map((x) => String(x || "").trim()).filter(Boolean);
  }
  if (typeof raw === "string" && raw.trim()) {
    try {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        return parsed.map((x) => String(x || "").trim()).filter(Boolean);
      }
    } catch {
      // ignore
    }
  }
  return [];
};

const todayJalali = (): string => {
  try {
    return new Intl.DateTimeFormat("fa-IR", {
      timeZone: "Asia/Tehran",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).format(new Date());
  } catch {
    return new Date().toISOString().slice(0, 10);
  }
};

const getTehranClock = (): { dateKey: string; hhmm: string } => {
  try {
    const parts = new Intl.DateTimeFormat("en-CA", {
      timeZone: "Asia/Tehran",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      hour12: false,
    }).formatToParts(new Date());
    const pick = (t: string) => parts.find((p) => p.type === t)?.value || "00";
    const h = pick("hour") === "24" ? "00" : pick("hour");
    return {
      dateKey: `${pick("year")}-${pick("month")}-${pick("day")}`,
      hhmm: `${h}:${pick("minute")}`,
    };
  } catch {
    const iso = new Date().toISOString();
    return { dateKey: iso.slice(0, 10), hhmm: iso.slice(11, 16) };
  }
};

const renderTemplate = (tpl: string, vars: Record<string, string>): string => {
  return String(tpl || "")
    .replace(/\{([a-zA-Z0-9_]+)\}/g, (_, key) => {
      if (key === "date" && !vars.date) return todayJalali();
      return vars[key] !== undefined && vars[key] !== null ? String(vars[key]) : "";
    })
    .replace(/\n{3,}/g, "\n\n")
    .trim();
};

const isValidChannelMode = (v: unknown): NotificationChannelMode => {
  const s = String(v || "").trim().toLowerCase();
  if (s === "sms" || s === "both" || s === "bale") return s;
  return "bale";
};

const isValidTargetMode = (v: unknown): NotificationTargetMode => {
  const s = String(v || "").trim().toLowerCase();
  if (
    s === "admins" ||
    s === "role" ||
    s === "users" ||
    s === "event_owner" ||
    s === "customer" ||
    s === "all_staff" ||
    s === "mixed"
  ) {
    return s;
  }
  return "admins";
};

const formatPriceToman = (val: unknown): string => {
  const num = Number(val);
  if (!Number.isFinite(num) || num <= 0) return "تماس بگیرید";
  return `${Math.round(num).toLocaleString("fa-IR")} تومان`;
};

const maskPhone = (phone: string): string => {
  const local = normalizeLocalPhone(phone);
  if (!local || local.length < 7) return "***";
  return `${local.slice(0, 4)}***${local.slice(-2)}`;
};

export const ensureSystemNotificationTables = async (getPool: () => Pool): Promise<void> => {
  if (schemaReady) return;
  if (schemaPromise) return schemaPromise;
  schemaPromise = (async () => {
    await ensureMessagingTables(getPool);
    const db = getPool();
    await db.query(`
      CREATE TABLE IF NOT EXISTS \`system_notification_rules\` (
        \`event_key\` VARCHAR(80) NOT NULL,
        \`label\` VARCHAR(255) NOT NULL,
        \`category\` VARCHAR(64) NOT NULL DEFAULT 'general',
        \`enabled\` TINYINT(1) NOT NULL DEFAULT 1,
        \`channels\` VARCHAR(16) NOT NULL DEFAULT 'bale',
        \`target_mode\` VARCHAR(24) NOT NULL DEFAULT 'admins',
        \`target_roles_json\` TEXT NULL,
        \`target_usernames_json\` TEXT NULL,
        \`template\` TEXT NOT NULL,
        \`schedule_time\` VARCHAR(8) NULL,
        \`survey_url\` VARCHAR(500) NULL,
        \`survey_cooldown_days\` INT NOT NULL DEFAULT 7,
        \`updated_by\` VARCHAR(128) NULL,
        \`updated_at\` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        PRIMARY KEY (\`event_key\`)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `);

    await db.query(`
      CREATE TABLE IF NOT EXISTS \`system_notification_log\` (
        \`id\` VARCHAR(96) NOT NULL,
        \`dedup_key\` VARCHAR(190) NULL,
        \`event_key\` VARCHAR(80) NOT NULL,
        \`channel\` VARCHAR(16) NOT NULL,
        \`recipient_name\` VARCHAR(255) NULL,
        \`recipient_phone\` VARCHAR(64) NULL,
        \`message_preview\` TEXT NULL,
        \`status\` VARCHAR(32) NOT NULL,
        \`error_message\` VARCHAR(500) NULL,
        \`created_at\` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
        PRIMARY KEY (\`id\`),
        UNIQUE KEY \`uq_sys_notif_dedup\` (\`dedup_key\`),
        KEY \`idx_sys_notif_event\` (\`event_key\`),
        KEY \`idx_sys_notif_created\` (\`created_at\`)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `);

    await db.query(`
      CREATE TABLE IF NOT EXISTS \`survey_dispatch_log\` (
        \`id\` VARCHAR(96) NOT NULL,
        \`phone_normalized\` VARCHAR(32) NOT NULL,
        \`dispatch_type\` VARCHAR(24) NOT NULL,
        \`call_id\` VARCHAR(128) NULL,
        \`channel\` VARCHAR(16) NOT NULL,
        \`sent_at\` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
        PRIMARY KEY (\`id\`),
        KEY \`idx_survey_phone_type\` (\`phone_normalized\`, \`dispatch_type\`, \`sent_at\`),
        KEY \`idx_survey_call_type\` (\`call_id\`, \`dispatch_type\`)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `);

    await db.query(`
      CREATE TABLE IF NOT EXISTS \`password_reset_tokens\` (
        \`id\` VARCHAR(96) NOT NULL,
        \`user_id\` INT NOT NULL,
        \`username\` VARCHAR(128) NOT NULL,
        \`phone_normalized\` VARCHAR(32) NOT NULL,
        \`channel\` VARCHAR(16) NOT NULL,
        \`token_hash\` VARCHAR(128) NOT NULL,
        \`token_salt\` VARCHAR(64) NOT NULL,
        \`attempts\` INT NOT NULL DEFAULT 0,
        \`max_attempts\` INT NOT NULL DEFAULT 5,
        \`used_at\` TIMESTAMP NULL,
        \`expires_at\` TIMESTAMP NOT NULL,
        \`request_ip\` VARCHAR(64) NULL,
        \`created_at\` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
        PRIMARY KEY (\`id\`),
        KEY \`idx_pwd_reset_tok_user\` (\`username\`),
        KEY \`idx_pwd_reset_tok_exp\` (\`expires_at\`)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `);

    await db.query(`
      CREATE TABLE IF NOT EXISTS \`password_reset_requests\` (
        \`id\` VARCHAR(96) NOT NULL,
        \`tracking_code\` VARCHAR(32) NOT NULL,
        \`user_id\` INT NULL,
        \`username\` VARCHAR(128) NOT NULL,
        \`full_name\` VARCHAR(255) NULL,
        \`contact_info\` VARCHAR(255) NULL,
        \`reason\` TEXT NULL,
        \`status\` VARCHAR(24) NOT NULL DEFAULT 'PENDING',
        \`has_registered_phone\` TINYINT(1) NOT NULL DEFAULT 0,
        \`admin_notified_bale\` TINYINT(1) NOT NULL DEFAULT 0,
        \`requested_at\` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
        \`resolved_at\` TIMESTAMP NULL,
        \`resolved_by\` VARCHAR(128) NULL,
        \`admin_note\` TEXT NULL,
        PRIMARY KEY (\`id\`),
        KEY \`idx_pwd_req_status\` (\`status\`),
        KEY \`idx_pwd_req_user\` (\`username\`)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `);

    for (const def of DEFAULT_SYSTEM_RULES) {
      await db.execute(
        `INSERT IGNORE INTO \`system_notification_rules\`
          (event_key, label, category, enabled, channels, target_mode, target_roles_json, target_usernames_json, template, schedule_time, survey_url, survey_cooldown_days)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          def.event_key,
          def.label,
          def.category,
          def.enabled ? 1 : 0,
          def.channels,
          def.target_mode,
          JSON.stringify(def.target_roles),
          JSON.stringify(def.target_usernames),
          def.template,
          def.schedule_time,
          def.survey_url,
          def.survey_cooldown_days,
        ]
      );
    }

    schemaReady = true;
  })().finally(() => {
    schemaPromise = null;
  });
  return schemaPromise;
};

const rowToRule = (r: RowDataPacket): SystemNotificationRule => ({
  event_key: String(r.event_key) as SystemEventKey,
  label: String(r.label || r.event_key),
  category: String(r.category || "general"),
  enabled: Boolean(r.enabled),
  channels: isValidChannelMode(r.channels),
  target_mode: isValidTargetMode(r.target_mode),
  target_roles: safeJsonArray(r.target_roles_json),
  target_usernames: safeJsonArray(r.target_usernames_json),
  template: String(r.template || ""),
  schedule_time: r.schedule_time ? String(r.schedule_time).slice(0, 5) : null,
  survey_url: r.survey_url ? String(r.survey_url) : null,
  survey_cooldown_days: Math.max(0, Number(r.survey_cooldown_days || 0)),
  updated_by: r.updated_by ? String(r.updated_by) : null,
  updated_at: r.updated_at ? new Date(r.updated_at).toISOString() : null,
});

const getRuleByKey = async (db: Pool, eventKey: SystemEventKey): Promise<SystemNotificationRule | null> => {
  const [rows] = await db.execute<RowDataPacket[]>(
    "SELECT * FROM `system_notification_rules` WHERE event_key = ? LIMIT 1",
    [eventKey]
  );
  return rows[0] ? rowToRule(rows[0]) : null;
};

const recordSysLog = async (
  db: Pool,
  entry: {
    dedupKey?: string | null;
    eventKey: string;
    channel: string;
    recipientName?: string | null;
    recipientPhone?: string | null;
    messagePreview: string;
    status: "SENT" | "FAILED" | "SKIPPED_DUPLICATE" | "SKIPPED_NO_PHONE";
    errorMessage?: string | null;
  }
) => {
  try {
    const id = `sn-${Date.now()}-${crypto.randomBytes(4).toString("hex")}`;
    await db.execute(
      `INSERT IGNORE INTO \`system_notification_log\`
        (id, dedup_key, event_key, channel, recipient_name, recipient_phone, message_preview, status, error_message)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        id,
        entry.dedupKey ? String(entry.dedupKey).slice(0, 190) : null,
        entry.eventKey.slice(0, 80),
        entry.channel.slice(0, 16),
        entry.recipientName ? String(entry.recipientName).slice(0, 255) : null,
        entry.recipientPhone ? String(entry.recipientPhone).slice(0, 64) : null,
        String(entry.messagePreview || "").slice(0, 1500),
        entry.status,
        entry.errorMessage ? String(entry.errorMessage).slice(0, 500) : null,
      ]
    );
  } catch (err: any) {
    console.warn("system_notification_log write skipped:", err?.code || err?.message);
  }
};

const sendToPhoneMultiChannel = async (
  deps: SystemNotificationDeps,
  params: {
    phone: string;
    recipientName?: string;
    text: string;
    channels: NotificationChannelMode;
    eventKey: string;
    dedupKey?: string | null;
    sentBy?: string | null;
    sentByName?: string | null;
  }
): Promise<{ sentCount: number; failedCount: number; details: Array<{ channel: string; ok: boolean; error?: string }> }> => {
  const db = deps.getPool();
  const cfg = await loadMessagingConfig(db, deps.resolveActualTableName);
  const details: Array<{ channel: string; ok: boolean; error?: string }> = [];
  let sentCount = 0;
  let failedCount = 0;

  if (params.channels === "bale" || params.channels === "both") {
    const r = await sendViaBaleSafir(cfg, { phone: params.phone, text: params.text });
    await recordDeliveryLog(db, {
      channel: "BALE",
      kind: "RULE",
      ruleId: params.eventKey,
      recipientName: params.recipientName || null,
      recipientPhone: r.phoneNormalized || params.phone,
      messagePreview: params.text,
      botId: cfg.safirBotId,
      providerMessageId: r.messageId || null,
      status: r.ok ? "SENT" : "FAILED",
      errorMessage: r.error || null,
      sentBy: params.sentBy || "system",
      sentByName: params.sentByName || "اطلاع‌رسانی خودکار",
    });
    await recordSysLog(db, {
      dedupKey: params.dedupKey ? `${params.dedupKey}:bale` : null,
      eventKey: params.eventKey,
      channel: "BALE",
      recipientName: params.recipientName,
      recipientPhone: maskPhone(r.phoneNormalized || params.phone),
      messagePreview: params.text,
      status: r.ok ? "SENT" : "FAILED",
      errorMessage: r.error,
    });
    if (r.ok) sentCount++;
    else failedCount++;
    details.push({ channel: "BALE", ok: r.ok, error: r.error });
  }

  if (params.channels === "sms" || params.channels === "both") {
    const r = await sendViaSmsPanel(cfg, { phone: params.phone, message: params.text });
    await recordDeliveryLog(db, {
      channel: "SMS",
      kind: "RULE",
      ruleId: params.eventKey,
      recipientName: params.recipientName || null,
      recipientPhone: r.phoneNormalized || params.phone,
      messagePreview: params.text,
      providerMessageId: r.messageId || null,
      status: r.ok ? "SENT" : "FAILED",
      errorMessage: r.error || null,
      sentBy: params.sentBy || "system",
      sentByName: params.sentByName || "اطلاع‌رسانی خودکار",
    });
    await recordSysLog(db, {
      dedupKey: params.dedupKey ? `${params.dedupKey}:sms` : null,
      eventKey: params.eventKey,
      channel: "SMS",
      recipientName: params.recipientName,
      recipientPhone: maskPhone(r.phoneNormalized || params.phone),
      messagePreview: params.text,
      status: r.ok ? "SENT" : "FAILED",
      errorMessage: r.error,
    });
    if (r.ok) sentCount++;
    else failedCount++;
    details.push({ channel: "SMS", ok: r.ok, error: r.error });
  }

  return { sentCount, failedCount, details };
};

interface ResolvedRecipient {
  username?: string;
  name: string;
  phone: string;
}

const resolveRuleRecipients = async (
  deps: SystemNotificationDeps,
  rule: SystemNotificationRule,
  payload: {
    ownerUsername?: string;
    ownerName?: string;
    ownerPhone?: string;
    customerPhone?: string;
    customerName?: string;
    targetRolesOverride?: string[];
  }
): Promise<ResolvedRecipient[]> => {
  const db = deps.getPool();
  const usersTable = await deps.resolveActualTableName(db, "users_auth");
  const out = new Map<string, ResolvedRecipient>();

  const add = (phone: unknown, name: string, username?: string) => {
    const local = normalizeLocalPhone(phone);
    if (!local) return;
    if (!out.has(local)) {
      out.set(local, { phone: local, name: name || username || local, username });
    }
  };

  if (rule.target_mode === "customer") {
    add(payload.customerPhone, payload.customerName || "مشتری گرامی");
    return Array.from(out.values());
  }

  if (rule.target_mode === "event_owner") {
    if (payload.ownerPhone) {
      add(payload.ownerPhone, payload.ownerName || payload.ownerUsername || "کاربر", payload.ownerUsername);
    }
    if (payload.ownerUsername) {
      const [rows] = await db.execute<RowDataPacket[]>(
        `SELECT username, full_name, mobile FROM \`${usersTable}\` WHERE username = ? LIMIT 1`,
        [payload.ownerUsername]
      );
      if (rows[0]?.mobile) {
        add(rows[0].mobile, String(rows[0].full_name || rows[0].username), String(rows[0].username));
      }
    }
    return Array.from(out.values());
  }

  const [allUsers] = await db.query<RowDataPacket[]>(
    `SELECT id, username, full_name, isAdmin, permission_level, mobile FROM \`${usersTable}\` WHERE mobile IS NOT NULL AND TRIM(mobile) != ''`
  );

  const wantUsernames = new Set(rule.target_usernames.map((u) => u.trim().toLowerCase()));
  const wantRoles = new Set(
    [...rule.target_roles, ...(payload.targetRolesOverride || [])].map((r) => r.trim().toLowerCase())
  );

  for (const u of allUsers) {
    const uname = String(u.username || "").trim();
    const unameLower = uname.toLowerCase();
    const fullName = String(u.full_name || uname);
    const mobile = String(u.mobile || "").trim();
    if (!normalizeLocalPhone(mobile)) continue;

    if (rule.target_mode === "all_staff") {
      add(mobile, fullName, uname);
      continue;
    }

    if (rule.target_mode === "users" && wantUsernames.has(unameLower)) {
      add(mobile, fullName, uname);
      continue;
    }

    if (rule.target_mode === "admins") {
      if (deps.isFullAccessUserRow(u)) {
        add(mobile, fullName, uname);
      }
      continue;
    }

    if (rule.target_mode === "role" || rule.target_mode === "mixed") {
      if (wantUsernames.has(unameLower)) {
        add(mobile, fullName, uname);
        continue;
      }
      if (wantRoles.size > 0) {
        try {
          const prof = await deps.loadUserPermissionProfile(
            uname,
            deps.isFullAccessUserRow(u),
            Number(u.permission_level ?? 1)
          );
          const matchRole =
            wantRoles.has(prof.roleId.toLowerCase()) ||
            wantRoles.has(`level:${prof.userLevel}`) ||
            (wantRoles.has("admins") && prof.isFullAccess) ||
            (wantRoles.has("management") && prof.isFullAccess);
          if (matchRole) {
            add(mobile, fullName, uname);
          }
        } catch {
          // skip
        }
      }
    }
  }

  // Fallback for admins if no admin user matched via mobile
  if (rule.target_mode === "admins" && out.size === 0 && wantUsernames.size > 0) {
    for (const u of allUsers) {
      if (wantUsernames.has(String(u.username || "").toLowerCase())) {
        add(u.mobile, String(u.full_name || u.username), String(u.username));
      }
    }
  }

  return Array.from(out.values());
};

export const buildPriceListDigest = async (db: Pool, resolveActualTableName: (db: Pool, n: string) => Promise<string>): Promise<string> => {
  try {
    const pricesTable = await resolveActualTableName(db, "prices");
    const [rows] = await db.query<RowDataPacket[]>(
      `SELECT car, company, price, marketPrice, color, last_update FROM \`${pricesTable}\` ORDER BY id DESC LIMIT 15`
    );
    if (!rows.length) return "در حال حاضر قیمتی ثبت نشده است.";
    const lines = rows.map((r) => {
      const name = String(r.car || r.company || "خودرو").trim();
      const rawPrice = Number(r.marketPrice || r.price || 0);
      const priceText = rawPrice > 0 ? formatPriceToman(rawPrice) : "تماس بگیرید";
      return `• ${name}: ${priceText}`;
    });
    return lines.join("\n");
  } catch {
    return "در حال حاضر امکان تهیه لیست قیمت وجود ندارد.";
  }
};

export interface ParsedInventoryItem {
  id: number;
  carName: string;
  modelYear: string;
  saleType: string;
  payType: string;
  colors: string;
  deliveryTime: string;
  initialDeposit: number;
  priceFormatted: string;
  status: string;
  stockQuantity: number;
  descriptions: string;
}

export const getInventoryItems = async (
  db: Pool,
  resolveActualTableName: (db: Pool, n: string) => Promise<string>,
  limit = 25
): Promise<ParsedInventoryItem[]> => {
  const condTable = await resolveActualTableName(db, "conditions");
  let [rows] = await db.query<RowDataPacket[]>(
    `SELECT * FROM \`${condTable}\` WHERE (status IS NULL OR status = '' OR status LIKE '%فعال%' OR status LIKE '%موجود%' OR LOWER(status) = 'available' OR LOWER(status) = 'active') AND (is_public = 1 OR is_public IS NULL) ORDER BY id DESC LIMIT ?`,
    [limit]
  );
  if (!rows || rows.length === 0) {
    const [allRows] = await db.query<RowDataPacket[]>(
      `SELECT * FROM \`${condTable}\` WHERE (is_public = 1 OR is_public IS NULL) ORDER BY id DESC LIMIT ?`,
      [limit]
    );
    rows = allRows;
  }
  if (!rows || rows.length === 0) {
    const [fallbackRows] = await db.query<RowDataPacket[]>(
      `SELECT * FROM \`${condTable}\` ORDER BY id DESC LIMIT ?`,
      [limit]
    );
    rows = fallbackRows;
  }

  return rows.map((r) => {
    const carName = String(r.car_model || r.carName || r.name || r.car || "خودرو").trim();
    const modelYear = r.model ? String(r.model).trim() : "";
    const saleType = String(r.sale_type || "").trim();
    const payType = String(r.pay_type || "").trim();
    let colors = "";
    if (Array.isArray(r.colors)) {
      colors = r.colors.join("، ");
    } else if (typeof r.colors === "string") {
      colors = r.colors.replace(/[\[\]"']/g, "").trim();
    }
    const deliveryTime = String(r.delivery_time || r.delivery || "").trim();
    const initialDeposit = Number(r.initial_deposit || r.price || r.marketPrice || 0);
    const priceFormatted =
      initialDeposit > 0
        ? formatPriceToman(initialDeposit)
        : r.initial_deposit
          ? `${r.initial_deposit} تومان`
          : "تماس بگیرید";
    const status = String(r.status || "موجود").trim();
    const stockQuantity = Number(r.stock_quantity || 0);
    const descriptions = String(r.descriptions || r.description || "").trim();

    return {
      id: Number(r.id),
      carName,
      modelYear,
      saleType,
      payType,
      colors,
      deliveryTime,
      initialDeposit,
      priceFormatted,
      status,
      stockQuantity,
      descriptions,
    };
  });
};

export const buildInventoryListDigest = async (
  db: Pool,
  resolveActualTableName: (db: Pool, n: string) => Promise<string>
): Promise<string> => {
  try {
    const items = await getInventoryItems(db, resolveActualTableName, 25);
    if (!items.length) {
      return "در حال حاضر بخشنامه فروش یا موجودی فعالی ثبت نشده است.";
    }

    const lines = items.map((item, idx) => {
      const num = (idx + 1).toLocaleString("fa-IR");
      const year = item.modelYear ? ` (مدل ${item.modelYear})` : "";
      const sale = item.saleType ? ` [${item.saleType}]` : "";
      const delivery = item.deliveryTime ? ` | تحویل: ${item.deliveryTime}` : "";
      const color = item.colors ? ` | رنگ: ${item.colors}` : "";
      return `${num}. ${item.carName}${year}${sale}: ${item.priceFormatted}${delivery}${color}`;
    });
    return lines.join("\n");
  } catch (err: any) {
    console.error("buildInventoryListDigest error:", err?.message || err);
    return "در حال حاضر امکان تهیه لیست موجودی وجود ندارد.";
  }
};

export const dispatchSystemEvent = async (
  eventKey: SystemEventKey,
  payload: {
    title?: string;
    details?: string;
    actorName?: string;
    actorUsername?: string;
    ownerUsername?: string;
    ownerName?: string;
    ownerPhone?: string;
    customerName?: string;
    customerPhone?: string;
    carModel?: string;
    trackingCode?: string;
    status?: string;
    amount?: string;
    username?: string;
    contactInfo?: string;
    listBody?: string;
    targetRolesOverride?: string[];
  },
  dedupPrefix?: string
): Promise<{ sent: number; failed: number; skipped: boolean }> => {
  if (!storedDeps) return { sent: 0, failed: 0, skipped: true };
  const deps = storedDeps;
  try {
    await ensureSystemNotificationTables(deps.getPool);
    const db = deps.getPool();
    const rule = await getRuleByKey(db, eventKey);
    if (!rule || !rule.enabled) {
      return { sent: 0, failed: 0, skipped: true };
    }
    const recipients = await resolveRuleRecipients(deps, rule, payload);
    if (recipients.length === 0) {
      await recordSysLog(db, {
        dedupKey: dedupPrefix ? `${dedupPrefix}:nophone` : null,
        eventKey,
        channel: rule.channels.toUpperCase(),
        recipientName: payload.ownerName || payload.customerName || "گیرنده",
        recipientPhone: "",
        messagePreview: `${eventKey} — شماره موبایل معتبری یافت نشد`,
        status: "SKIPPED_NO_PHONE",
        errorMessage: "شماره موبایل معتبری برای گیرنده ثبت نشده است.",
      });
      return { sent: 0, failed: 0, skipped: true };
    }

    const message = renderTemplate(rule.template, {
      title: payload.title || "",
      details: payload.details || "",
      actorName: payload.actorName || payload.actorUsername || "کاربر سامانه",
      ownerName: payload.ownerName || payload.ownerUsername || "",
      customerName: payload.customerName || "",
      carModel: payload.carModel || "",
      trackingCode: payload.trackingCode || "",
      status: payload.status || "",
      amount: payload.amount || "",
      username: payload.username || "",
      contactInfo: payload.contactInfo || "",
      surveyUrl: rule.survey_url || "",
      listBody: payload.listBody || "",
      date: todayJalali(),
    });

    if (!message) return { sent: 0, failed: 0, skipped: true };

    let sent = 0;
    let failed = 0;
    for (const rec of recipients.slice(0, 100)) {
      const dedupKey = dedupPrefix ? `${dedupPrefix}:${rec.phone}` : null;
      const res = await sendToPhoneMultiChannel(deps, {
        phone: rec.phone,
        recipientName: rec.name,
        text: message,
        channels: rule.channels,
        eventKey,
        dedupKey,
        sentBy: payload.actorUsername || "system",
        sentByName: payload.actorName || "اطلاع‌رسانی خودکار",
      });
      sent += res.sentCount;
      failed += res.failedCount;

      if (rec.username) {
        void broadcastPwaNotification(rec.username, {
          id: `pwan-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
          channel: rule.channels.toUpperCase(),
          title: rule.label,
          body: message,
          createdAt: new Date().toISOString(),
        }).catch(() => {});
      }
    }
    return { sent, failed, skipped: false };
  } catch (err: any) {
    console.warn(`dispatchSystemEvent(${eventKey}) error:`, err?.message || err);
    return { sent: 0, failed: 1, skipped: false };
  }
};

export const processCallLogNotification = async (callRow: {
  id?: string | number | null;
  phone?: string | null;
  cid?: string | null;
  destination?: string | null;
  direction?: string | null;
  callDuration?: number | string | null;
  status?: string | null;
}): Promise<{ ok: boolean; action: string; reason?: string; sent?: number }> => {
  if (!storedDeps) return { ok: false, action: "skipped", reason: "سرویس اطلاع‌رسانی آماده نیست." };
  const deps = storedDeps;
  await ensureSystemNotificationTables(deps.getPool);
  const db = deps.getPool();

  const direction = String(callRow.direction || "").toLowerCase();
  const rawPhone =
    direction.includes("out") || direction.includes("خروجی")
      ? callRow.destination || callRow.cid || callRow.phone
      : callRow.phone || callRow.cid || callRow.destination;

  const phone = normalizeLocalPhone(rawPhone);
  if (!phone) {
    return { ok: false, action: "skipped", reason: "شماره موبایل معتبر ایران در تماس یافت نشد." };
  }

  const duration = Number(callRow.callDuration || 0);
  const statusStr = String(callRow.status || "").toLowerCase();
  const isAnswered =
    duration > 0 ||
    (statusStr.includes("answer") && !statusStr.includes("no")) ||
    statusStr.includes("پاسخ داده");

  const eventKey: SystemEventKey = isAnswered ? "call_answered_survey" : "call_missed_apology";
  const dispatchType = isAnswered ? "SURVEY" : "MISSED_APOLOGY";
  const rule = await getRuleByKey(db, eventKey);
  if (!rule || !rule.enabled) {
    return { ok: true, action: "disabled", reason: "این قانون غیرفعال است." };
  }

  const callIdStr = callRow.id ? String(callRow.id).slice(0, 120) : null;
  if (callIdStr) {
    const [existingCall] = await db.execute<RowDataPacket[]>(
      "SELECT id FROM `survey_dispatch_log` WHERE call_id = ? AND dispatch_type = ? LIMIT 1",
      [callIdStr, dispatchType]
    );
    if (existingCall.length > 0) {
      await recordSysLog(db, {
        eventKey,
        channel: rule.channels.toUpperCase(),
        recipientName: "مشتری تماس",
        recipientPhone: maskPhone(phone),
        messagePreview: `جلوگیری از ارسال تکراری برای تماس ${callIdStr}`,
        status: "SKIPPED_DUPLICATE",
      });
      return { ok: true, action: "skipped_duplicate_call" };
    }
  }

  const cooldownDays = Math.max(isAnswered ? 1 : 0, Number(rule.survey_cooldown_days || 0));
  if (cooldownDays > 0) {
    const [recent] = await db.execute<RowDataPacket[]>(
      "SELECT id FROM `survey_dispatch_log` WHERE phone_normalized = ? AND dispatch_type = ? AND sent_at >= DATE_SUB(NOW(), INTERVAL ? DAY) LIMIT 1",
      [phone, dispatchType, cooldownDays]
    );
    if (recent.length > 0) {
      await recordSysLog(db, {
        eventKey,
        channel: rule.channels.toUpperCase(),
        recipientName: "مشتری تماس",
        recipientPhone: maskPhone(phone),
        messagePreview: `جلوگیری از ارسال تکراری (دوره ${cooldownDays} روزه)`,
        status: "SKIPPED_DUPLICATE",
      });
      return { ok: true, action: "skipped_duplicate_cooldown" };
    }
  }

  const text = renderTemplate(rule.template, {
    surveyUrl: rule.survey_url || "",
    date: todayJalali(),
  });
  if (!text) return { ok: false, action: "empty_template" };

  const res = await sendToPhoneMultiChannel(deps, {
    phone,
    recipientName: "مشتری تماس تلفنی",
    text,
    channels: rule.channels,
    eventKey,
    sentBy: "telephony-auto",
    sentByName: "اتوماسیون تماس تلفنی",
  });

  if (res.sentCount > 0) {
    await db.execute(
      `INSERT INTO \`survey_dispatch_log\` (id, phone_normalized, dispatch_type, call_id, channel)
       VALUES (?, ?, ?, ?, ?)`,
      [`sd-${Date.now()}-${crypto.randomBytes(4).toString("hex")}`, phone, dispatchType, callIdStr, rule.channels.toUpperCase()]
    );
  }

  return {
    ok: res.sentCount > 0,
    action: isAnswered ? "survey_dispatched" : "apology_dispatched",
    sent: res.sentCount,
  };
};

const runDailyScheduleTick = async () => {
  if (!storedDeps) return;
  const deps = storedDeps;
  try {
    await ensureSystemNotificationTables(deps.getPool);
    const db = deps.getPool();
    const { dateKey, hhmm } = getTehranClock();

    for (const key of ["daily_price_list", "daily_inventory_list"] as SystemEventKey[]) {
      const rule = await getRuleByKey(db, key);
      if (!rule || !rule.enabled || !rule.schedule_time) continue;
      if (rule.schedule_time !== hhmm) continue;

      const dedupKey = `daily:${key}:${dateKey}`;
      const [already] = await db.execute<RowDataPacket[]>(
        "SELECT id FROM `system_notification_log` WHERE dedup_key LIKE ? LIMIT 1",
        [`${dedupKey}%`]
      );
      if (already.length > 0) continue;

      const listBody =
        key === "daily_price_list"
          ? await buildPriceListDigest(db, deps.resolveActualTableName)
          : await buildInventoryListDigest(db, deps.resolveActualTableName);

      await dispatchSystemEvent(key, { listBody, actorName: "زمان‌بند روزانه" }, dedupKey);
    }
  } catch (err: any) {
    console.warn("dailyNotificationScheduler tick skipped:", err?.message || err);
  }
};

export const startDailyNotificationScheduler = () => {
  if (schedulerTimer) return;
  schedulerTimer = setInterval(() => {
    void runDailyScheduleTick();
  }, 60_000);
  if (typeof schedulerTimer.unref === "function") {
    schedulerTimer.unref();
  }
};

// =====================================================================
// Direct Helpers for Forgot-Password Escalation to Admin (Bale)
// =====================================================================

export const notifyAdminsOfPasswordResetRequest = async (params: {
  username: string;
  fullName?: string;
  trackingCode: string;
  contactInfo?: string;
  reason?: string;
}): Promise<boolean> => {
  const result = await dispatchSystemEvent("password_reset_admin_alert", {
    username: params.username,
    ownerName: params.fullName || params.username,
    trackingCode: params.trackingCode,
    contactInfo: params.contactInfo || "ثبت نشده",
    details: params.reason || "کاربر شماره موبایل ثبت‌شده ندارد.",
    actorName: "سیستم بازیابی رمز عبور",
  });
  return result.sent > 0;
};

export const sendPasswordResetTokenMessage = async (params: {
  phone: string;
  fullName: string;
  otp: string;
  channel: NotificationChannelMode;
}): Promise<{ ok: boolean; channelUsed: string; error?: string; phoneNormalized: string }> => {
  if (!storedDeps) {
    return { ok: false, channelUsed: params.channel, error: "سرویس پیام‌رسانی آماده نیست.", phoneNormalized: "" };
  }
  const deps = storedDeps;
  const db = deps.getPool();
  const cfg = await loadMessagingConfig(db, deps.resolveActualTableName);
  const text = `${params.fullName} گرامی، کد تایید بازیابی رمز عبور شما: ${params.otp}\nاین کد تا ۱۰ دقیقه معتبر است. اگر این درخواست از سوی شما نبوده، آن را نادیده بگیرید.`;

  let baleOk = false;
  let smsOk = false;
  let lastError = "";
  let phoneNorm = normalizeLocalPhone(params.phone) || "";

  if (params.channel === "bale" || params.channel === "both") {
    const baleRes = await sendViaBaleSafir(cfg, { phone: params.phone, otp: params.otp });
    phoneNorm = normalizeBalePhone(params.phone) || phoneNorm;
    await recordDeliveryLog(db, {
      channel: "BALE",
      kind: "OTP",
      recipientName: params.fullName,
      recipientPhone: baleRes.phoneNormalized || params.phone,
      messagePreview: "کد بازیابی رمز عبور (OTP)",
      botId: cfg.safirBotId,
      providerMessageId: baleRes.messageId || null,
      status: baleRes.ok ? "SENT" : "FAILED",
      errorMessage: baleRes.error || null,
      sentBy: "forgot-password",
      sentByName: "بازیابی رمز عبور",
    });
    if (baleRes.ok) baleOk = true;
    else lastError = baleRes.error || "خطا در ارسال از طریق بله";
  }

  if (params.channel === "sms" || params.channel === "both" || (!baleOk && params.channel === "bale")) {
    // Only auto-fallback to SMS when user explicitly picked bale+both OR bale failed AND SMS is configured
    const shouldTrySms =
      params.channel === "sms" ||
      params.channel === "both" ||
      (params.channel === "bale" && !baleOk && Boolean(cfg.smsApiKey));
    if (shouldTrySms) {
      const smsRes = await sendViaSmsPanel(cfg, { phone: params.phone, message: text, otp: params.otp });
      phoneNorm = smsRes.phoneNormalized || phoneNorm;
      await recordDeliveryLog(db, {
        channel: "SMS",
        kind: "OTP",
        recipientName: params.fullName,
        recipientPhone: smsRes.phoneNormalized || params.phone,
        messagePreview: "کد بازیابی رمز عبور (OTP)",
        providerMessageId: smsRes.messageId || null,
        status: smsRes.ok ? "SENT" : "FAILED",
        errorMessage: smsRes.error || null,
        sentBy: "forgot-password",
        sentByName: "بازیابی رمز عبور",
      });
      if (smsRes.ok) smsOk = true;
      else lastError = lastError || smsRes.error || "خطا در ارسال پیامک";
    }
  }

  if (baleOk && smsOk) return { ok: true, channelUsed: "both", phoneNormalized: phoneNorm };
  if (baleOk) return { ok: true, channelUsed: "bale", phoneNormalized: phoneNorm };
  if (smsOk) return { ok: true, channelUsed: "sms", phoneNormalized: phoneNorm };
  return { ok: false, channelUsed: params.channel, error: lastError || "ارسال کد تایید ناموفق بود.", phoneNormalized: phoneNorm };
};

// =====================================================================
// Mount Express Routes
// =====================================================================

export const mountSystemNotificationRoutes = (
  router: express.Router,
  deps: SystemNotificationDeps
): void => {
  storedDeps = deps;
  const { getPool, requireAuth, requireAdmin, asyncHandler } = deps;

  startDailyNotificationScheduler();

  router.get(
    "/system-notifications/rules",
    requireAdmin,
    asyncHandler(async (_req, res) => {
      await ensureSystemNotificationTables(getPool);
      const db = getPool();
      const [rows] = await db.query<RowDataPacket[]>(
        "SELECT * FROM `system_notification_rules` ORDER BY category ASC, event_key ASC"
      );
      res.json(rows.map(rowToRule));
    })
  );

  router.put(
    "/system-notifications/rules/:eventKey",
    requireAdmin,
    asyncHandler(async (req, res) => {
      await ensureSystemNotificationTables(getPool);
      const eventKey = String(req.params.eventKey || "").trim();
      const db = getPool();
      const [exists] = await db.execute<RowDataPacket[]>(
        "SELECT event_key FROM `system_notification_rules` WHERE event_key = ? LIMIT 1",
        [eventKey]
      );
      if (exists.length === 0) {
        return res.status(404).json({ message: "قانون اطلاع‌رسانی یافت نشد." });
      }
      const session = (req as any).session;
      const enabled = req.body?.enabled ? 1 : 0;
      const channels = isValidChannelMode(req.body?.channels);
      const targetMode = isValidTargetMode(req.body?.target_mode);
      const targetRoles = safeJsonArray(req.body?.target_roles).slice(0, 50);
      const targetUsernames = safeJsonArray(req.body?.target_usernames).slice(0, 200);
      const template = String(req.body?.template || "").trim().slice(0, 2000);
      const rawTime = String(req.body?.schedule_time || "").trim();
      const scheduleTime = /^([01]\d|2[0-3]):[0-5]\d$/.test(rawTime) ? rawTime : null;
      const rawUrl = String(req.body?.survey_url || "").trim();
      const surveyUrl = /^https?:\/\//i.test(rawUrl) ? rawUrl.slice(0, 500) : rawUrl === "" ? null : null;
      const cooldownDays = Math.min(365, Math.max(0, Math.floor(Number(req.body?.survey_cooldown_days || 0))));

      await db.execute(
        `UPDATE \`system_notification_rules\`
         SET enabled = ?, channels = ?, target_mode = ?, target_roles_json = ?, target_usernames_json = ?,
             template = ?, schedule_time = ?, survey_url = ?, survey_cooldown_days = ?, updated_by = ?
         WHERE event_key = ?`,
        [
          enabled,
          channels,
          targetMode,
          JSON.stringify(targetRoles),
          JSON.stringify(targetUsernames),
          template,
          scheduleTime,
          surveyUrl,
          cooldownDays,
          String(session?.username || "admin"),
          eventKey,
        ]
      );

      const updated = await getRuleByKey(db, eventKey as SystemEventKey);
      res.json(updated);
    })
  );

  router.get(
    "/system-notifications/logs",
    requireAdmin,
    asyncHandler(async (_req, res) => {
      await ensureSystemNotificationTables(getPool);
      const db = getPool();
      const [rows] = await db.query<RowDataPacket[]>(
        "SELECT id, event_key, channel, recipient_name, recipient_phone, message_preview, status, error_message, created_at FROM `system_notification_log` ORDER BY created_at DESC LIMIT 200"
      );
      res.json(rows);
    })
  );

  // Personalized Price List send to selected user(s)
  router.post(
    "/system-notifications/send-price-list",
    requireAdmin,
    asyncHandler(async (req, res) => {
      await ensureSystemNotificationTables(getPool);
      const db = getPool();
      const session = (req as any).session;
      const usernames = safeJsonArray(req.body?.usernames);
      const customNote = String(req.body?.customNote || "").trim().slice(0, 500);
      const channels = isValidChannelMode(req.body?.channels);
      const carsFilter = safeJsonArray(req.body?.carNames);

      if (usernames.length === 0) {
        return res.status(400).json({ message: "لطفاً حداقل یک کاربر برای ارسال انتخاب کنید." });
      }

      const pricesTable = await deps.resolveActualTableName(db, "prices");
      const [priceRows] = await db.query<RowDataPacket[]>(
        `SELECT car, company, price, marketPrice, color FROM \`${pricesTable}\` ORDER BY id DESC LIMIT 60`
      );
      const filteredPrices =
        carsFilter.length > 0
          ? priceRows.filter((r) =>
              carsFilter.some((f) => String(r.car || "").toLowerCase().includes(f.toLowerCase()))
            )
          : priceRows.slice(0, 20);

      const listBody =
        filteredPrices.length > 0
          ? filteredPrices
              .slice(0, 25)
              .map((r) => `• ${String(r.car || r.company || "خودرو").trim()}: ${formatPriceToman(r.marketPrice || r.price)}`)
              .join("\n")
          : "موردی مطابق فیلتر یافت نشد.";

      const usersTable = await deps.resolveActualTableName(db, "users_auth");
      const placeholders = usernames.map(() => "?").join(", ");
      const [users] = await db.execute<RowDataPacket[]>(
        `SELECT username, full_name, mobile FROM \`${usersTable}\` WHERE username IN (${placeholders})`,
        usernames
      );

      let sent = 0;
      let failed = 0;
      let noPhone = 0;
      for (const u of users) {
        const phone = normalizeLocalPhone(u.mobile);
        if (!phone) {
          noPhone++;
          continue;
        }
        const name = String(u.full_name || u.username);
        const text = `${name} گرامی، لیست قیمت اختصاصی (${todayJalali()}):${customNote ? `\n${customNote}` : ""}\n\n${listBody}`;
        const r = await sendToPhoneMultiChannel(deps, {
          phone,
          recipientName: name,
          text,
          channels,
          eventKey: "personalized_price_list",
          sentBy: session?.username,
          sentByName: session?.fullName,
        });
        sent += r.sentCount;
        failed += r.failedCount;
      }

      res.json({ success: true, sent, failed, noPhone, count: users.length });
    })
  );

  // Personalized / Instant Inventory List send
  router.post(
    "/system-notifications/send-inventory-list",
    requireAdmin,
    asyncHandler(async (req, res) => {
      await ensureSystemNotificationTables(getPool);
      const db = getPool();
      const session = (req as any).session;
      const usernames = safeJsonArray(req.body?.usernames);
      const customNote = String(req.body?.customNote || "").trim().slice(0, 500);
      const channels = isValidChannelMode(req.body?.channels);

      if (usernames.length === 0) {
        return res.status(400).json({ message: "لطفاً حداقل یک کاربر برای ارسال انتخاب کنید." });
      }

      const listBody = await buildInventoryListDigest(db, deps.resolveActualTableName);
      const usersTable = await deps.resolveActualTableName(db, "users_auth");
      const placeholders = usernames.map(() => "?").join(", ");
      const [users] = await db.execute<RowDataPacket[]>(
        `SELECT username, full_name, mobile FROM \`${usersTable}\` WHERE username IN (${placeholders})`,
        usernames
      );

      let sent = 0;
      let failed = 0;
      let noPhone = 0;
      for (const u of users) {
        const phone = normalizeLocalPhone(u.mobile);
        if (!phone) {
          noPhone++;
          continue;
        }
        const name = String(u.full_name || u.username);
        const text = `${name} گرامی، لیست موجودی و بخشنامه فروش (${todayJalali()}):${customNote ? `\n${customNote}` : ""}\n\n${listBody}`;
        const r = await sendToPhoneMultiChannel(deps, {
          phone,
          recipientName: name,
          text,
          channels,
          eventKey: "personalized_inventory_list",
          sentBy: session?.username,
          sentByName: session?.fullName,
        });
        sent += r.sentCount;
        failed += r.failedCount;
      }

      res.json({ success: true, sent, failed, noPhone, count: users.length });
    })
  );

  // Manual/API trigger to evaluate a telephony call event (answered -> survey, missed -> apology)
  router.post(
    "/system-notifications/process-call-event",
    requireAdmin,
    asyncHandler(async (req, res) => {
      const result = await processCallLogNotification({
        id: req.body?.id ?? null,
        phone: req.body?.phone ?? null,
        cid: req.body?.cid ?? null,
        destination: req.body?.destination ?? null,
        direction: req.body?.direction ?? null,
        callDuration: req.body?.callDuration ?? 0,
        status: req.body?.status ?? null,
      });
      res.json(result);
    })
  );
};
