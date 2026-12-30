import express from "express";
import type { Pool, RowDataPacket } from "mysql2/promise";

type SqlValue = string | number | null;

export interface AuditActor {
  username: string;
  fullName: string;
  isAdmin?: boolean;
  permissionLevel?: number;
}

export interface AuditHistoryEntry {
  username: string;
  fullName: string;
  action: "create" | "edit";
  at: string;
}

const isFullAccessActor = (actor?: AuditActor): boolean =>
  Boolean(
    actor?.isAdmin ||
      actor?.permissionLevel === 0 ||
      (typeof actor?.permissionLevel === "number" && actor.permissionLevel >= 10)
  );

const normUser = (v: unknown): string => String(v ?? "").trim().toLowerCase();

const actorMatchesRecord = (
  username: string,
  meta: {
    created_by?: string | null;
    updated_by?: string | null;
    edit_history?: AuditHistoryEntry[];
  }
): boolean => {
  const target = normUser(username);
  if (!target) return false;
  if (normUser(meta.created_by) === target) return true;
  if (normUser(meta.updated_by) === target) return true;
  if (Array.isArray(meta.edit_history)) {
    return meta.edit_history.some((e) => normUser(e?.username) === target);
  }
  return false;
};

interface CollectionSpec {
  table: string;
  pk: string;
  columns: readonly string[];
  createSql: string;
  adminOnlyMutate?: boolean;
  /** Keep chronological server-authoritative edit_history array in payload_json */
  auditHistory?: boolean;
  /** Restrict GET/edit/DELETE to creator/editor for non-admin users */
  userScopedRead?: boolean;
  /** Optional static filter value injected into a column (e.g. kind/form_kind) */
  fixedColumn?: [string, string];
  extractRow: (item: Record<string, any>) => SqlValue[] | null;
}

const s = (v: unknown, max = 255): string | null => {
  if (v === undefined || v === null) return null;
  const str = String(v).trim();
  if (!str) return null;
  return str.slice(0, max);
};

const n = (v: unknown): number | null => {
  if (v === undefined || v === null || v === "") return null;
  const num = Number(v);
  return Number.isFinite(num) ? Math.round(num) : null;
};

const safeJson = (v: unknown): string => {
  try {
    return JSON.stringify(v ?? {});
  } catch {
    return "{}";
  }
};

const parsePayload = (raw: unknown): any => {
  if (raw === null || raw === undefined) return null;
  if (typeof raw === "object") return raw;
  try {
    return JSON.parse(String(raw));
  } catch {
    return null;
  }
};

const MANDATORY_MENU_IDS = new Set(["settings"]);

const isSafeRuntimeEndpoint = (value: string): boolean => {
  const trimmed = value.trim();
  if (!trimmed) return true;
  if (trimmed.startsWith("/")) {
    return !trimmed.startsWith("//") && !trimmed.includes("..");
  }
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === "http:" || parsed.protocol === "https:";
  } catch {
    return false;
  }
};

const sanitizeSystemPrefItem = (item: Record<string, any>): { ok: boolean; item?: Record<string, any>; message?: string } => {
  const key = s(item.pref_key ?? item.key ?? item.id, 128);
  if (!key) {
    return { ok: false, message: "کلید تنظیمات سیستمی (pref_key) الزامی است." };
  }
  if (key === "hiddenMenuItems") {
    if (!Array.isArray(item.value)) {
      return { ok: false, message: "مقدار hiddenMenuItems باید آرایه‌ای از شناسه‌های منو باشد." };
    }
    const clean = Array.from(
      new Set(
        item.value
          .filter((v: unknown) => typeof v === "string")
          .map((v: string) => v.trim())
          .filter((v: string) => v.length > 0 && v.length <= 128 && !MANDATORY_MENU_IDS.has(v))
      )
    );
    return { ok: true, item: { pref_key: "hiddenMenuItems", value: clean } };
  }
  if (key === "serverConnectionConfig") {
    const rawVal = item.value && typeof item.value === "object" && !Array.isArray(item.value) ? item.value : null;
    if (!rawVal) {
      return { ok: false, message: "ساختار تنظیمات اتصال سرور نامعتبر است." };
    }
    const apiBaseUrl = typeof rawVal.apiBaseUrl === "string" ? rawVal.apiBaseUrl.trim().replace(/\/+$/, "").slice(0, 512) : "";
    const aiChatWebhookUrl = typeof rawVal.aiChatWebhookUrl === "string" ? rawVal.aiChatWebhookUrl.trim().replace(/\/+$/, "").slice(0, 512) : "";
    if (!isSafeRuntimeEndpoint(apiBaseUrl)) {
      return { ok: false, message: "آدرس پایه سرور API نامعتبر است (فقط مسیر نسبی / یا http/https مجاز است)." };
    }
    if (!isSafeRuntimeEndpoint(aiChatWebhookUrl)) {
      return { ok: false, message: "آدرس وب‌هوک چت هوشمند نامعتبر است (فقط مسیر نسبی / یا http/https مجاز است)." };
    }
    const safeConfig: Record<string, any> = {
      apiBaseUrl: apiBaseUrl || "/api/proxy",
      aiChatWebhookUrl: aiChatWebhookUrl || "/api/proxy-ai-chat",
      useServerProxy: typeof rawVal.useServerProxy === "boolean" ? rawVal.useServerProxy : true,
      intranetMode: typeof rawVal.intranetMode === "boolean" ? rawVal.intranetMode : false,
    };
    if (typeof rawVal.instanceName === "string" && rawVal.instanceName.trim()) {
      safeConfig.instanceName = rawVal.instanceName.trim().slice(0, 128);
    }
    return { ok: true, item: { pref_key: "serverConnectionConfig", value: safeConfig } };
  }
  return { ok: true, item };
};

export const APP_STORE_SPECS: Record<string, CollectionSpec> = {
  // ---- 3. SMS Campaign Reports ----
  sms_campaigns: {
    table: "sms_campaign_reports",
    pk: "id",
    columns: ["id", "code", "title", "message_text", "sent_time", "requested_count", "sent_count", "payload_json"],
    createSql: `
      CREATE TABLE IF NOT EXISTS \`sms_campaign_reports\` (
        \`id\` VARCHAR(64) NOT NULL,
        \`code\` VARCHAR(64) NULL,
        \`title\` VARCHAR(255) NULL,
        \`message_text\` TEXT NULL,
        \`sent_time\` VARCHAR(64) NULL,
        \`requested_count\` INT NULL DEFAULT 0,
        \`sent_count\` INT NULL DEFAULT 0,
        \`payload_json\` LONGTEXT NOT NULL,
        \`updated_at\` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        PRIMARY KEY (\`id\`),
        KEY \`idx_sms_camp_code\` (\`code\`)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `,
    extractRow: (item) => {
      const id = s(item.id ?? item.code, 64);
      if (!id) return null;
      return [
        id,
        s(item.code ?? id, 64),
        s(item.title, 255),
        s(item.messageText, 4000),
        s(item.sentTime, 64),
        n(item.requestedCount) ?? 0,
        n(item.sentCount) ?? 0,
        safeJson({ ...item, id: item.id ?? id }),
      ];
    },
  },
  sms_recipients: {
    table: "sms_campaign_recipients",
    pk: "id",
    columns: ["id", "campaign_code", "recipient_number", "delivery_status", "tracking_code", "payload_json"],
    createSql: `
      CREATE TABLE IF NOT EXISTS \`sms_campaign_recipients\` (
        \`id\` VARCHAR(96) NOT NULL,
        \`campaign_code\` VARCHAR(64) NULL,
        \`recipient_number\` VARCHAR(32) NULL,
        \`delivery_status\` VARCHAR(64) NULL,
        \`tracking_code\` VARCHAR(64) NULL,
        \`payload_json\` LONGTEXT NOT NULL,
        \`updated_at\` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        PRIMARY KEY (\`id\`),
        KEY \`idx_sms_rcp_camp\` (\`campaign_code\`),
        KEY \`idx_sms_rcp_phone\` (\`recipient_number\`)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `,
    extractRow: (item) => {
      const id = s(item.id, 96);
      if (!id) return null;
      return [
        id,
        s(item.campaignCode, 64),
        s(item.recipientNumber, 32),
        s(item.deliveryStatus, 64),
        s(item.trackingCode, 64),
        safeJson(item),
      ];
    },
  },

  // ---- 4. Google Search Console Reports ----
  gsc_reports: {
    table: "gsc_reports",
    pk: "id",
    columns: ["id", "title", "site_url", "date_range_label", "clicks", "impressions", "payload_json"],
    createSql: `
      CREATE TABLE IF NOT EXISTS \`gsc_reports\` (
        \`id\` VARCHAR(96) NOT NULL,
        \`title\` VARCHAR(255) NULL,
        \`site_url\` VARCHAR(255) NULL,
        \`date_range_label\` VARCHAR(128) NULL,
        \`clicks\` INT NULL DEFAULT 0,
        \`impressions\` INT NULL DEFAULT 0,
        \`payload_json\` LONGTEXT NOT NULL,
        \`updated_at\` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        PRIMARY KEY (\`id\`)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `,
    extractRow: (item) => {
      const id = s(item.id, 96);
      if (!id) return null;
      return [
        id,
        s(item.title, 255),
        s(item.siteUrl, 255),
        s(item.dateRangeLabel, 128),
        n(item.totals?.clicks) ?? 0,
        n(item.totals?.impressions) ?? 0,
        safeJson(item),
      ];
    },
  },

  // ---- 2. Marketing Strategy / Campaign Analysis ----
  marketing_annual_plans: {
    table: "marketing_strategy_items",
    pk: "id",
    fixedColumn: ["kind", "annual_plans"],
    columns: ["id", "kind", "title", "period_label", "payload_json"],
    createSql: `
      CREATE TABLE IF NOT EXISTS \`marketing_strategy_items\` (
        \`id\` VARCHAR(128) NOT NULL,
        \`kind\` VARCHAR(64) NOT NULL,
        \`title\` VARCHAR(255) NULL,
        \`period_label\` VARCHAR(128) NULL,
        \`payload_json\` LONGTEXT NOT NULL,
        \`updated_at\` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        PRIMARY KEY (\`id\`),
        KEY \`idx_mkt_kind\` (\`kind\`)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `,
    extractRow: (item) => {
      const id = s(item.id, 128);
      if (!id) return null;
      return [id, "annual_plans", s(item.title ?? item.year, 255), s(item.year ?? item.periodLabel, 128), safeJson(item)];
    },
  },
  marketing_sales_targets: {
    table: "marketing_strategy_items",
    pk: "id",
    fixedColumn: ["kind", "sales_targets"],
    columns: ["id", "kind", "title", "period_label", "payload_json"],
    createSql: "",
    extractRow: (item) => {
      const id = s(item.id, 128);
      if (!id) return null;
      return [id, "sales_targets", s(item.title, 255), s(item.periodLabel, 128), safeJson(item)];
    },
  },
  marketing_target_markets: {
    table: "marketing_strategy_items",
    pk: "id",
    fixedColumn: ["kind", "target_markets"],
    columns: ["id", "kind", "title", "period_label", "payload_json"],
    createSql: "",
    extractRow: (item) => {
      const id = s(item.id, 128);
      if (!id) return null;
      return [id, "target_markets", s(item.name ?? item.title, 255), s(item.segment, 128), safeJson(item)];
    },
  },
  marketing_ad_channels: {
    table: "marketing_strategy_items",
    pk: "id",
    fixedColumn: ["kind", "ad_channels"],
    columns: ["id", "kind", "title", "period_label", "payload_json"],
    createSql: "",
    extractRow: (item) => {
      const id = s(item.id, 128);
      if (!id) return null;
      return [id, "ad_channels", s(item.name ?? item.title, 255), s(item.platformCategory, 128), safeJson(item)];
    },
  },
  marketing_published_content: {
    table: "marketing_strategy_items",
    pk: "id",
    fixedColumn: ["kind", "published_content"],
    columns: ["id", "kind", "title", "period_label", "payload_json"],
    createSql: "",
    extractRow: (item) => {
      const id = s(item.id, 128);
      if (!id) return null;
      return [id, "published_content", s(item.title, 255), s(item.publishDate ?? item.platform, 128), safeJson(item)];
    },
  },
  marketing_weekly_reports: {
    table: "marketing_strategy_items",
    pk: "id",
    fixedColumn: ["kind", "weekly_digital_reports"],
    columns: ["id", "kind", "title", "period_label", "payload_json"],
    createSql: "",
    extractRow: (item) => {
      const id = s(item.id, 128);
      if (!id) return null;
      return [id, "weekly_digital_reports", s(item.title ?? item.weekLabel, 255), s(item.weekLabel ?? item.startDate, 128), safeJson(item)];
    },
  },

  // ---- 5. Commission & Bonus ----
  commission_settings: {
    table: "commission_settings",
    pk: "id",
    columns: ["id", "payload_json"],
    createSql: `
      CREATE TABLE IF NOT EXISTS \`commission_settings\` (
        \`id\` VARCHAR(64) NOT NULL,
        \`payload_json\` LONGTEXT NOT NULL,
        \`updated_at\` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        PRIMARY KEY (\`id\`)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `,
    extractRow: (item) => {
      const id = s(item.id ?? "default", 64) || "default";
      return [id, safeJson(item)];
    },
  },
  commission_periods: {
    table: "commission_periods",
    pk: "id",
    columns: ["id", "title", "status", "payload_json"],
    createSql: `
      CREATE TABLE IF NOT EXISTS \`commission_periods\` (
        \`id\` VARCHAR(64) NOT NULL,
        \`title\` VARCHAR(255) NULL,
        \`status\` VARCHAR(32) NULL,
        \`payload_json\` LONGTEXT NOT NULL,
        \`updated_at\` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        PRIMARY KEY (\`id\`)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `,
    extractRow: (item) => {
      const id = s(item.id, 64);
      if (!id) return null;
      return [id, s(item.title, 255), s(item.status, 32), safeJson(item)];
    },
  },
  commission_deals: {
    table: "commission_deals",
    pk: "id",
    columns: ["id", "period_id", "car_model", "payload_json"],
    createSql: `
      CREATE TABLE IF NOT EXISTS \`commission_deals\` (
        \`id\` VARCHAR(96) NOT NULL,
        \`period_id\` VARCHAR(64) NULL,
        \`car_model\` VARCHAR(255) NULL,
        \`payload_json\` LONGTEXT NOT NULL,
        \`updated_at\` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        PRIMARY KEY (\`id\`),
        KEY \`idx_comm_deal_period\` (\`period_id\`)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `,
    extractRow: (item) => {
      const id = s(item.id, 96);
      if (!id) return null;
      return [id, s(item.periodId, 64), s(item.carModel, 255), safeJson(item)];
    },
  },
  commission_car_yard: {
    table: "commission_car_yard",
    pk: "id",
    columns: ["id", "period_id", "car_model", "status", "payload_json"],
    createSql: `
      CREATE TABLE IF NOT EXISTS \`commission_car_yard\` (
        \`id\` VARCHAR(96) NOT NULL,
        \`period_id\` VARCHAR(64) NULL,
        \`car_model\` VARCHAR(255) NULL,
        \`status\` VARCHAR(64) NULL,
        \`payload_json\` LONGTEXT NOT NULL,
        \`updated_at\` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        PRIMARY KEY (\`id\`),
        KEY \`idx_comm_yard_period\` (\`period_id\`)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `,
    extractRow: (item) => {
      const id = s(item.id, 96);
      if (!id) return null;
      return [id, s(item.periodId, 64), s(item.carModel, 255), s(item.status, 64), safeJson(item)];
    },
  },

  // ---- 6. Organizational Chart ----
  org_chart_nodes: {
    table: "org_chart_nodes",
    pk: "id",
    columns: ["id", "parent_id", "department", "username", "position_title", "level", "payload_json"],
    createSql: `
      CREATE TABLE IF NOT EXISTS \`org_chart_nodes\` (
        \`id\` VARCHAR(96) NOT NULL,
        \`parent_id\` VARCHAR(96) NULL,
        \`department\` VARCHAR(128) NULL,
        \`username\` VARCHAR(128) NULL,
        \`position_title\` VARCHAR(255) NULL,
        \`level\` INT NULL DEFAULT 1,
        \`payload_json\` LONGTEXT NOT NULL,
        \`updated_at\` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        PRIMARY KEY (\`id\`),
        KEY \`idx_org_parent\` (\`parent_id\`),
        KEY \`idx_org_username\` (\`username\`)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `,
    extractRow: (item) => {
      const id = s(item.id, 96);
      if (!id) return null;
      return [
        id,
        s(item.parentId, 96),
        s(item.department, 128),
        s(item.username, 128),
        s(item.positionTitle, 255),
        n(item.level) ?? 1,
        safeJson(item),
      ];
    },
  },

  // ---- 7. Activity Management ----
  activity_projects: {
    table: "activity_projects",
    pk: "id",
    columns: ["id", "code", "name", "department", "status", "payload_json"],
    createSql: `
      CREATE TABLE IF NOT EXISTS \`activity_projects\` (
        \`id\` VARCHAR(96) NOT NULL,
        \`code\` VARCHAR(64) NULL,
        \`name\` VARCHAR(255) NULL,
        \`department\` VARCHAR(128) NULL,
        \`status\` VARCHAR(32) NULL,
        \`payload_json\` LONGTEXT NOT NULL,
        \`updated_at\` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        PRIMARY KEY (\`id\`)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `,
    extractRow: (item) => {
      const id = s(item.id, 96);
      if (!id) return null;
      return [id, s(item.code, 64), s(item.name, 255), s(item.department, 128), s(item.status, 32), safeJson(item)];
    },
  },
  activity_tasks: {
    table: "activity_tasks",
    pk: "id",
    columns: ["id", "project_id", "title", "assignee_username", "status", "payload_json"],
    createSql: `
      CREATE TABLE IF NOT EXISTS \`activity_tasks\` (
        \`id\` VARCHAR(96) NOT NULL,
        \`project_id\` VARCHAR(96) NULL,
        \`title\` VARCHAR(255) NULL,
        \`assignee_username\` VARCHAR(128) NULL,
        \`status\` VARCHAR(32) NULL,
        \`payload_json\` LONGTEXT NOT NULL,
        \`updated_at\` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        PRIMARY KEY (\`id\`),
        KEY \`idx_act_task_proj\` (\`project_id\`)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `,
    extractRow: (item) => {
      const id = s(item.id, 96);
      if (!id) return null;
      return [
        id,
        s(item.projectId, 96),
        s(item.title, 255),
        s(item.assigneeUsername ?? item.assignee, 128),
        s(item.status, 32),
        safeJson(item),
      ];
    },
  },
  activity_logs: {
    table: "activity_logs",
    pk: "id",
    columns: ["id", "project_id", "task_id", "username", "date_jalali", "duration_minutes", "payload_json"],
    createSql: `
      CREATE TABLE IF NOT EXISTS \`activity_logs\` (
        \`id\` VARCHAR(96) NOT NULL,
        \`project_id\` VARCHAR(96) NULL,
        \`task_id\` VARCHAR(96) NULL,
        \`username\` VARCHAR(128) NULL,
        \`date_jalali\` VARCHAR(32) NULL,
        \`duration_minutes\` INT NULL DEFAULT 0,
        \`payload_json\` LONGTEXT NOT NULL,
        \`updated_at\` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        PRIMARY KEY (\`id\`),
        KEY \`idx_act_log_user_date\` (\`username\`, \`date_jalali\`)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `,
    extractRow: (item) => {
      const id = s(item.id, 96);
      if (!id) return null;
      return [
        id,
        s(item.projectId, 96),
        s(item.taskId, 96),
        s(item.username, 128),
        s(item.dateJalali ?? item.date, 32),
        n(item.durationMinutes) ?? 0,
        safeJson(item),
      ];
    },
  },

  // ---- 8. Customer Requests & Complaints (Requests Hub) ----
  customer_requests_tickets: {
    table: "customer_requests_tickets",
    pk: "id",
    columns: ["id", "ticket_code", "type", "status", "category", "assignee_name", "customer_phone", "payload_json"],
    createSql: `
      CREATE TABLE IF NOT EXISTS \`customer_requests_tickets\` (
        \`id\` VARCHAR(96) NOT NULL,
        \`ticket_code\` VARCHAR(64) NULL,
        \`type\` VARCHAR(32) NULL,
        \`status\` VARCHAR(32) NULL,
        \`category\` VARCHAR(128) NULL,
        \`assignee_name\` VARCHAR(128) NULL,
        \`customer_phone\` VARCHAR(32) NULL,
        \`payload_json\` LONGTEXT NOT NULL,
        \`updated_at\` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        PRIMARY KEY (\`id\`),
        KEY \`idx_ticket_status\` (\`status\`),
        KEY \`idx_ticket_phone\` (\`customer_phone\`)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `,
    extractRow: (item) => {
      const id = s(item.id, 96);
      if (!id) return null;
      return [
        id,
        s(item.ticketCode ?? item.code, 64),
        s(item.type, 32),
        s(item.status, 32),
        s(item.category, 128),
        s(item.assigneeName, 128),
        s(item.customerPhone ?? item.phone, 32),
        safeJson(item),
      ];
    },
  },

  // ---- 10. General System Preferences ----
  app_system_prefs: {
    table: "app_system_prefs",
    pk: "pref_key",
    columns: ["pref_key", "payload_json"],
    adminOnlyMutate: true,
    createSql: `
      CREATE TABLE IF NOT EXISTS \`app_system_prefs\` (
        \`pref_key\` VARCHAR(128) NOT NULL,
        \`payload_json\` LONGTEXT NOT NULL,
        \`updated_at\` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        PRIMARY KEY (\`pref_key\`)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `,
    extractRow: (item) => {
      const key = s(item.pref_key ?? item.key ?? item.id, 128);
      if (!key) return null;
      return [key, safeJson(item.value !== undefined ? item : item)];
    },
  },

  // ---- 11. Leasing Cases ----
  leasing_cases: {
    table: "leasing_cases",
    pk: "id",
    auditHistory: true,
    userScopedRead: true,
    columns: ["id", "case_number", "customer_name", "car_model", "status", "payload_json"],
    createSql: `
      CREATE TABLE IF NOT EXISTS \`leasing_cases\` (
        \`id\` VARCHAR(96) NOT NULL,
        \`case_number\` VARCHAR(64) NULL,
        \`customer_name\` VARCHAR(255) NULL,
        \`car_model\` VARCHAR(255) NULL,
        \`status\` VARCHAR(64) NULL,
        \`payload_json\` LONGTEXT NOT NULL,
        \`updated_at\` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        PRIMARY KEY (\`id\`),
        KEY \`idx_leasing_status\` (\`status\`)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `,
    extractRow: (item) => {
      const id = s(item.id, 96);
      if (!id) return null;
      const buyerName =
        item.buyer?.firstName || item.buyer?.lastName
          ? `${item.buyer?.firstName || ""} ${item.buyer?.lastName || ""}`.trim()
          : null;
      const legalName = item.legalBuyer?.isActive ? s(item.legalBuyer?.companyName, 255) : null;
      const customerName =
        buyerName ||
        legalName ||
        (item.customer?.firstName || item.customer?.lastName
          ? `${item.customer?.firstName || ""} ${item.customer?.lastName || ""}`.trim()
          : item.customerName);
      return [
        id,
        s(item.caseNumber ?? item.contractNumber, 64),
        s(customerName, 255),
        s(item.vehicle?.model ?? item.carModel, 255),
        s(item.status || "ACTIVE", 64),
        safeJson(item),
      ];
    },
  },

  // ---- 12. Documents & Contracts ----
  document_dossiers: {
    table: "document_dossiers",
    pk: "id",
    auditHistory: true,
    userScopedRead: true,
    columns: ["id", "dossier_number", "customer_name", "car_model", "status", "payload_json"],
    createSql: `
      CREATE TABLE IF NOT EXISTS \`document_dossiers\` (
        \`id\` VARCHAR(96) NOT NULL,
        \`dossier_number\` VARCHAR(64) NULL,
        \`customer_name\` VARCHAR(255) NULL,
        \`car_model\` VARCHAR(255) NULL,
        \`status\` VARCHAR(64) NULL,
        \`payload_json\` LONGTEXT NOT NULL,
        \`updated_at\` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        PRIMARY KEY (\`id\`),
        KEY \`idx_doc_dossier_status\` (\`status\`)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `,
    extractRow: (item) => {
      const id = s(item.id, 96);
      if (!id) return null;
      return [
        id,
        s(item.dossierNumber, 64),
        s(item.customerName, 255),
        s(item.carModel, 255),
        s(item.status, 64),
        safeJson(item),
      ];
    },
  },
  bank_letters: {
    table: "bank_letters",
    pk: "id",
    auditHistory: true,
    userScopedRead: true,
    columns: ["id", "letter_number", "customer_name", "amount_rials", "payload_json"],
    createSql: `
      CREATE TABLE IF NOT EXISTS \`bank_letters\` (
        \`id\` VARCHAR(96) NOT NULL,
        \`letter_number\` VARCHAR(64) NULL,
        \`customer_name\` VARCHAR(255) NULL,
        \`amount_rials\` BIGINT NULL DEFAULT 0,
        \`payload_json\` LONGTEXT NOT NULL,
        \`updated_at\` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        PRIMARY KEY (\`id\`)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `,
    extractRow: (item) => {
      const id = s(item.id, 96);
      if (!id) return null;
      return [id, s(item.letterNumber, 64), s(item.customerName, 255), n(item.amountRials) ?? 0, safeJson(item)];
    },
  },
  saved_bank_accounts: {
    table: "saved_bank_accounts",
    pk: "id",
    columns: ["id", "bank_name", "account_holder_name", "sheba_number", "payload_json"],
    createSql: `
      CREATE TABLE IF NOT EXISTS \`saved_bank_accounts\` (
        \`id\` VARCHAR(96) NOT NULL,
        \`bank_name\` VARCHAR(128) NULL,
        \`account_holder_name\` VARCHAR(255) NULL,
        \`sheba_number\` VARCHAR(64) NULL,
        \`payload_json\` LONGTEXT NOT NULL,
        \`updated_at\` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        PRIMARY KEY (\`id\`)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `,
    extractRow: (item) => {
      const id = s(item.id, 96);
      if (!id) return null;
      return [id, s(item.bankName, 128), s(item.accountHolderName, 255), s(item.shebaNumber, 64), safeJson(item)];
    },
  },
  car_peace_contracts: {
    table: "car_peace_contracts",
    pk: "id",
    auditHistory: true,
    userScopedRead: true,
    columns: ["id", "contract_number", "buyer_name", "car_model", "payload_json"],
    createSql: `
      CREATE TABLE IF NOT EXISTS \`car_peace_contracts\` (
        \`id\` VARCHAR(96) NOT NULL,
        \`contract_number\` VARCHAR(64) NULL,
        \`buyer_name\` VARCHAR(255) NULL,
        \`car_model\` VARCHAR(255) NULL,
        \`payload_json\` LONGTEXT NOT NULL,
        \`updated_at\` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        PRIMARY KEY (\`id\`)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `,
    extractRow: (item) => {
      const id = s(item.id, 96);
      if (!id) return null;
      return [
        id,
        s(item.contractNumber, 64),
        s(item.transfereeName ?? item.buyerName, 255),
        s(item.carModel, 255),
        safeJson(item),
      ];
    },
  },
  pre_contracts: {
    table: "additional_document_forms",
    pk: "id",
    auditHistory: true,
    userScopedRead: true,
    fixedColumn: ["form_kind", "pre_contract"],
    columns: ["id", "form_kind", "form_number", "customer_name", "payload_json"],
    createSql: `
      CREATE TABLE IF NOT EXISTS \`additional_document_forms\` (
        \`id\` VARCHAR(96) NOT NULL,
        \`form_kind\` VARCHAR(64) NOT NULL,
        \`form_number\` VARCHAR(64) NULL,
        \`customer_name\` VARCHAR(255) NULL,
        \`payload_json\` LONGTEXT NOT NULL,
        \`updated_at\` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        PRIMARY KEY (\`id\`),
        KEY \`idx_doc_form_kind\` (\`form_kind\`)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `,
    extractRow: (item) => {
      const id = s(item.id, 96);
      if (!id) return null;
      return [id, "pre_contract", s(item.formNumber ?? item.contractNumber, 64), s(item.customerName, 255), safeJson(item)];
    },
  },
  remittance_approvals: {
    table: "additional_document_forms",
    pk: "id",
    auditHistory: true,
    userScopedRead: true,
    fixedColumn: ["form_kind", "remittance_approval"],
    columns: ["id", "form_kind", "form_number", "customer_name", "payload_json"],
    createSql: "",
    extractRow: (item) => {
      const id = s(item.id, 96);
      if (!id) return null;
      return [id, "remittance_approval", s(item.formNumber, 64), s(item.customerName, 255), safeJson(item)];
    },
  },
  free_bills: {
    table: "additional_document_forms",
    pk: "id",
    auditHistory: true,
    userScopedRead: true,
    fixedColumn: ["form_kind", "free_bill"],
    columns: ["id", "form_kind", "form_number", "customer_name", "payload_json"],
    createSql: "",
    extractRow: (item) => {
      const id = s(item.id, 96);
      if (!id) return null;
      return [id, "free_bill", s(item.formNumber ?? item.contractNumber, 64), s(item.buyerName ?? item.customerName, 255), safeJson(item)];
    },
  },
  print_design_settings: {
    table: "print_design_settings",
    pk: "variant",
    columns: ["variant", "payload_json"],
    createSql: `
      CREATE TABLE IF NOT EXISTS \`print_design_settings\` (
        \`variant\` VARCHAR(64) NOT NULL,
        \`payload_json\` LONGTEXT NOT NULL,
        \`updated_at\` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        PRIMARY KEY (\`variant\`)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `,
    extractRow: (item) => {
      const variant = s(item.variant ?? item.id, 64);
      if (!variant) return null;
      return [variant, safeJson(item)];
    },
  },

  // ---- 13. CRM Surveys, VoIP Aliases & Sync Settings ----
  crm_survey_templates: {
    table: "crm_survey_templates",
    pk: "id",
    columns: ["id", "title", "kind", "payload_json"],
    createSql: `
      CREATE TABLE IF NOT EXISTS \`crm_survey_templates\` (
        \`id\` VARCHAR(96) NOT NULL,
        \`title\` VARCHAR(255) NULL,
        \`kind\` VARCHAR(64) NULL,
        \`payload_json\` LONGTEXT NOT NULL,
        \`updated_at\` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        PRIMARY KEY (\`id\`)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `,
    extractRow: (item) => {
      const id = s(item.id, 96);
      if (!id) return null;
      return [id, s(item.title, 255), s(item.kind, 64), safeJson(item)];
    },
  },
  crm_survey_submissions: {
    table: "crm_survey_submissions",
    pk: "id",
    columns: ["id", "customer_phone", "template_kind", "average_score", "payload_json"],
    createSql: `
      CREATE TABLE IF NOT EXISTS \`crm_survey_submissions\` (
        \`id\` VARCHAR(128) NOT NULL,
        \`customer_phone\` VARCHAR(32) NULL,
        \`template_kind\` VARCHAR(64) NULL,
        \`average_score\` DECIMAL(5,2) NULL,
        \`payload_json\` LONGTEXT NOT NULL,
        \`updated_at\` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        PRIMARY KEY (\`id\`),
        KEY \`idx_survey_phone\` (\`customer_phone\`)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `,
    extractRow: (item) => {
      const id = s(item.tid ?? item.id, 128);
      if (!id) return null;
      const avg = Number(item.averageScore);
      return [
        id,
        s(item.customerPhone ?? item.phone, 32),
        s(item.kind ?? item.templateKind, 64),
        Number.isFinite(avg) ? Math.round(avg * 100) / 100 : null,
        safeJson({ ...item, tid: item.tid ?? id }),
      ];
    },
  },
  crm_responder_aliases: {
    table: "crm_responder_aliases",
    pk: "alias_key",
    columns: ["alias_key", "display_name", "payload_json"],
    createSql: `
      CREATE TABLE IF NOT EXISTS \`crm_responder_aliases\` (
        \`alias_key\` VARCHAR(96) NOT NULL,
        \`display_name\` VARCHAR(255) NULL,
        \`payload_json\` LONGTEXT NOT NULL,
        \`updated_at\` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        PRIMARY KEY (\`alias_key\`)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `,
    extractRow: (item) => {
      const key = s(item.alias_key ?? item.key ?? item.id, 96);
      if (!key) return null;
      return [key, s(item.display_name ?? item.displayName, 255), safeJson(item)];
    },
  },
  crm_voip_sync_settings: {
    table: "crm_voip_sync_settings",
    pk: "id",
    columns: ["id", "payload_json"],
    createSql: `
      CREATE TABLE IF NOT EXISTS \`crm_voip_sync_settings\` (
        \`id\` VARCHAR(64) NOT NULL,
        \`payload_json\` LONGTEXT NOT NULL,
        \`updated_at\` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        PRIMARY KEY (\`id\`)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `,
    extractRow: (item) => {
      const id = s(item.id ?? "default", 64) || "default";
      return [id, safeJson(item)];
    },
  },

  // ---- 14. Car Catalog Reviews & Live Market Price Snapshots ----
  car_bama_reviews: {
    table: "car_bama_reviews",
    pk: "slug",
    columns: ["slug", "title", "category", "payload_json"],
    createSql: `
      CREATE TABLE IF NOT EXISTS \`car_bama_reviews\` (
        \`slug\` VARCHAR(128) NOT NULL,
        \`title\` VARCHAR(255) NULL,
        \`category\` VARCHAR(64) NULL,
        \`payload_json\` LONGTEXT NOT NULL,
        \`updated_at\` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        PRIMARY KEY (\`slug\`)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `,
    extractRow: (item) => {
      const slug = s(item.slug ?? item.id, 128);
      if (!slug) return null;
      return [slug, s(item.fullName ?? item.title ?? item.name, 255), s(item.category, 64), safeJson(item)];
    },
  },
  car_live_price_buckets: {
    table: "car_live_price_buckets",
    pk: "source_key",
    columns: ["source_key", "synced_at", "payload_json"],
    createSql: `
      CREATE TABLE IF NOT EXISTS \`car_live_price_buckets\` (
        \`source_key\` VARCHAR(64) NOT NULL,
        \`synced_at\` VARCHAR(64) NULL,
        \`payload_json\` LONGTEXT NOT NULL,
        \`updated_at\` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        PRIMARY KEY (\`source_key\`)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `,
    extractRow: (item) => {
      const key = s(item.source_key ?? item.source ?? item.id, 64);
      if (!key) return null;
      return [key, s(item.syncedAt, 64), safeJson(item)];
    },
  },
};

export const UNIQUE_APP_STORE_TABLES: readonly string[] = Array.from(
  new Set(Object.values(APP_STORE_SPECS).map((spec) => spec.table))
);

let tablesEnsured = false;
let ensurePromise: Promise<{ created: string[]; total: number }> | null = null;

const AUDIT_COLS_SQL: Array<[string, string]> = [
  ["created_by", "VARCHAR(128) NULL"],
  ["created_by_name", "VARCHAR(255) NULL"],
  ["updated_by", "VARCHAR(128) NULL"],
  ["updated_by_name", "VARCHAR(255) NULL"],
  ["created_at", "TIMESTAMP NULL DEFAULT CURRENT_TIMESTAMP"],
];

export const ensureAuditColumnsOnTable = async (
  db: Pool,
  table: string
): Promise<string[]> => {
  try {
    const [cols] = await db.execute<RowDataPacket[]>(
      `SELECT COLUMN_NAME FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ?`,
      [table]
    );
    if (cols.length === 0) return [];
    const existing = new Set(cols.map((c) => String(c.COLUMN_NAME).toLowerCase()));
    const added: string[] = [];
    for (const [colName, colDef] of AUDIT_COLS_SQL) {
      if (!existing.has(colName.toLowerCase())) {
        try {
          await db.query(`ALTER TABLE \`${table}\` ADD COLUMN \`${colName}\` ${colDef}`);
          added.push(colName);
        } catch (err: any) {
          if (err?.code !== "ER_DUP_FIELDNAME") {
            console.warn(`Audit column skip (${table}.${colName}):`, err?.code || err?.message);
          }
        }
      }
    }
    return added;
  } catch (err: any) {
    console.warn(`Audit inspection skip (${table}):`, err?.code || err?.message);
    return [];
  }
};

export const ensureAppTables = async (
  getPool: () => Pool
): Promise<{ created: string[]; total: number }> => {
  if (tablesEnsured) {
    return { created: [], total: UNIQUE_APP_STORE_TABLES.length };
  }
  if (ensurePromise) return ensurePromise;

  ensurePromise = (async () => {
    const db = getPool();
    const created: string[] = [];
    let hadError = false;
    for (const spec of Object.values(APP_STORE_SPECS)) {
      if (!spec.createSql) continue;
      try {
        await db.query(spec.createSql);
        created.push(spec.table);
      } catch (err: any) {
        hadError = true;
        console.warn(`App table ensure skip (${spec.table}):`, err?.code || err?.message);
      }
    }
    // Ensure creator/editor tracking columns exist on every app-store table
    for (const tableName of UNIQUE_APP_STORE_TABLES) {
      await ensureAuditColumnsOnTable(db, tableName);
    }
    if (!hadError) {
      tablesEnsured = true;
    }
    return { created, total: UNIQUE_APP_STORE_TABLES.length };
  })().finally(() => {
    ensurePromise = null;
  });

  return ensurePromise;
};

const upsertItems = async (
  db: Pool,
  spec: CollectionSpec,
  items: Record<string, any>[],
  replaceAll: boolean,
  actor?: AuditActor
): Promise<{ count: number; savedItems: Record<string, any>[] }> => {
  const actorUser = s(actor?.username, 128);
  const actorName = s(actor?.fullName || actor?.username, 255);
  const pkColIdx = spec.columns.indexOf(spec.pk);
  const fullAccess = isFullAccessActor(actor);
  const nowIso = new Date().toISOString();

  const conn = await db.getConnection();
  try {
    await conn.beginTransaction();

    // Preserve original creator metadata & edit_history from DB (never trust client-supplied audit fields)
    const existingMap = new Map<
      string,
      {
        created_by: string | null;
        created_by_name: string | null;
        updated_by: string | null;
        updated_by_name: string | null;
        created_at: string | null;
        edit_history: AuditHistoryEntry[];
        content_sig: string;
      }
    >();

    const stripAuditForSig = (obj: Record<string, any> | null): string => {
      if (!obj || typeof obj !== "object") return "";
      const copy: Record<string, any> = { ...obj };
      delete copy.created_by;
      delete copy.created_by_name;
      delete copy.updated_by;
      delete copy.updated_by_name;
      delete copy.created_at;
      delete copy.updated_at;
      delete copy.updatedAt;
      delete copy.edit_history;
      return safeJson(copy);
    };

    if (pkColIdx >= 0) {
      const selectCols = spec.auditHistory
        ? `\`${spec.pk}\` AS pk_val, created_by, created_by_name, updated_by, updated_by_name, created_at, payload_json`
        : `\`${spec.pk}\` AS pk_val, created_by, created_by_name, updated_by, updated_by_name, created_at`;
      const [existingRows] = spec.fixedColumn
        ? await conn.execute<RowDataPacket[]>(
            `SELECT ${selectCols} FROM \`${spec.table}\` WHERE \`${spec.fixedColumn[0]}\` = ?`,
            [spec.fixedColumn[1]]
          )
        : await conn.query<RowDataPacket[]>(
            `SELECT ${selectCols} FROM \`${spec.table}\``
          );
      for (const r of existingRows) {
        if (r.pk_val !== null && r.pk_val !== undefined) {
          const parsed = spec.auditHistory ? parsePayload(r.payload_json) : null;
          const prevHist = Array.isArray(parsed?.edit_history) ? parsed.edit_history : [];
          existingMap.set(String(r.pk_val), {
            created_by: r.created_by ? String(r.created_by) : null,
            created_by_name: r.created_by_name ? String(r.created_by_name) : null,
            updated_by: r.updated_by ? String(r.updated_by) : null,
            updated_by_name: r.updated_by_name ? String(r.updated_by_name) : null,
            created_at: r.created_at ? new Date(r.created_at).toISOString() : null,
            edit_history: prevHist,
            content_sig: spec.auditHistory ? stripAuditForSig(parsed) : "",
          });
        }
      }
    }

    const validRows: SqlValue[][] = [];
    const savedItems: Record<string, any>[] = [];
    for (const rawItem of items.slice(0, 5000)) {
      if (!rawItem || typeof rawItem !== "object") continue;
      // Strip client-supplied audit fields before computing server-authoritative values
      const item: Record<string, any> = { ...rawItem };
      delete item.created_by;
      delete item.created_by_name;
      delete item.updated_by;
      delete item.updated_by_name;
      delete item.edit_history;

      const probeRow = spec.extractRow(item);
      if (!probeRow) continue;
      const pkVal =
        pkColIdx >= 0 && probeRow[pkColIdx] !== null && probeRow[pkColIdx] !== undefined
          ? String(probeRow[pkColIdx])
          : "";
      const prev = pkVal ? existingMap.get(pkVal) : undefined;

      // Enforce ownership check on user-scoped collections for non-admins when modifying an existing record
      if (spec.userScopedRead && prev && !fullAccess) {
        const hasAccess = actorMatchesRecord(actorUser || "", prev);
        if (!hasAccess) {
          if (replaceAll) {
            // Skip silently during collection replace sync (non-admins should not overwrite others)
            continue;
          }
          const err: any = new Error("شما فقط مجاز به ویرایش پرونده‌هایی هستید که خودتان ایجاد یا قبلاً ویرایش کرده‌اید.");
          err.statusCode = 403;
          throw err;
        }
      }

      const finalCreator = prev?.created_by || actorUser;
      const finalCreatorName = prev?.created_by_name || actorName;
      const isUnchanged =
        Boolean(spec.auditHistory && prev && prev.content_sig && stripAuditForSig(item) === prev.content_sig);
      const finalUpdater = isUnchanged ? prev!.updated_by || finalCreator : actorUser;
      const finalUpdaterName = isUnchanged ? prev!.updated_by_name || finalCreatorName : actorName;

      let nextHistory: AuditHistoryEntry[] | undefined;
      if (spec.auditHistory) {
        const baseHist = prev ? [...prev.edit_history] : [];
        if (prev && baseHist.length === 0 && prev.created_by) {
          baseHist.push({
            username: prev.created_by,
            fullName: prev.created_by_name || prev.created_by,
            action: "create",
            at: prev.created_at || String(item.createdAt || nowIso),
          });
        }
        if (actorUser && !isUnchanged) {
          const action: "create" | "edit" = prev ? "edit" : "create";
          baseHist.push({
            username: actorUser,
            fullName: actorName || actorUser,
            action,
            at: nowIso,
          });
        }
        nextHistory = baseHist.slice(-50);
        item.edit_history = nextHistory;
        item.created_by = finalCreator;
        item.created_by_name = finalCreatorName;
        item.updated_by = finalUpdater;
        item.updated_by_name = finalUpdaterName;
        if (!isUnchanged) item.updatedAt = nowIso;
        if (!item.createdAt) item.createdAt = prev?.created_at || nowIso;
      }

      const row = spec.extractRow(item);
      if (!row) continue;

      validRows.push([
        ...row,
        finalCreator,
        finalCreatorName,
        finalUpdater,
        finalUpdaterName,
      ]);

      savedItems.push({
        ...item,
        created_by: finalCreator,
        created_by_name: finalCreatorName,
        updated_by: finalUpdater,
        updated_by_name: finalUpdaterName,
        created_at: prev?.created_at || nowIso,
        updated_at: nowIso,
        ...(nextHistory ? { edit_history: nextHistory } : {}),
      });
    }

    const effectiveReplaceAll = replaceAll && !(spec.userScopedRead && !fullAccess);
    if (effectiveReplaceAll) {
      if (spec.fixedColumn) {
        await conn.execute(
          `DELETE FROM \`${spec.table}\` WHERE \`${spec.fixedColumn[0]}\` = ?`,
          [spec.fixedColumn[1]]
        );
      } else {
        await conn.query(`DELETE FROM \`${spec.table}\``);
      }
    }

    if (validRows.length > 0) {
      const fullCols = [...spec.columns, "created_by", "created_by_name", "updated_by", "updated_by_name"];
      const colList = fullCols.map((c) => `\`${c}\``).join(", ");
      const singlePlace = `(${fullCols.map(() => "?").join(", ")})`;
      const updateCols = fullCols
        .filter((c) => c !== spec.pk)
        .map((c) => {
          if (c === "created_by" || c === "created_by_name") {
            return `\`${c}\` = COALESCE(\`${c}\`, VALUES(\`${c}\`))`;
          }
          return `\`${c}\` = VALUES(\`${c}\`)`;
        })
        .join(", ");

      const BATCH = 100;
      for (let i = 0; i < validRows.length; i += BATCH) {
        const chunk = validRows.slice(i, i + BATCH);
        const placeholders = chunk.map(() => singlePlace).join(", ");
        const values = chunk.flat();
        await conn.execute(
          `INSERT INTO \`${spec.table}\` (${colList}) VALUES ${placeholders} ON DUPLICATE KEY UPDATE ${updateCols}`,
          values
        );
      }
    }

    await conn.commit();
    return { count: validRows.length, savedItems };
  } catch (err) {
    await conn.rollback();
    throw err;
  } finally {
    conn.release();
  }
};

export const mountAppStoreRoutes = (
  router: express.Router,
  deps: {
    getPool: () => Pool;
    requireAuth: express.RequestHandler;
    requireAdmin: express.RequestHandler;
    asyncHandler: (
      fn: (req: express.Request, res: express.Response) => Promise<any>
    ) => express.RequestHandler;
    resolveCommissionAccess?: (session: AuditActor | undefined) => Promise<{
      tier: string;
      canViewAmounts: boolean;
      canEditFormulas: boolean;
      canViewAllDeals: boolean;
      linkedNames: string[];
      username: string;
      fullName: string;
    }>;
    actorMatchesDeal?: (
      deal: Record<string, any>,
      username: string,
      fullName: string,
      linkedNames: string[]
    ) => boolean;
    redactDealForAccess?: (deal: Record<string, any>, access: any) => Record<string, any>;
    onItemsSaved?: (collection: string, items: Record<string, any>[], actor?: AuditActor) => void;
  }
): void => {
  const { getPool, requireAuth, requireAdmin, asyncHandler } = deps;
  const COMMISSION_COLLECTIONS = new Set([
    "commission_settings",
    "commission_periods",
    "commission_deals",
    "commission_car_yard",
  ]);
  const redactPeriodForNonGm = (p: Record<string, any>): Record<string, any> => {
    const copy: Record<string, any> = { ...p };
    delete copy.karanehShares;
    delete copy.karanehAmount;
    delete copy.totalCommission;
    delete copy.totalBonus;
    delete copy.commissionRate;
    delete copy.commissionRules;
    delete copy.formulaConfig;
    delete copy.bonusConfig;
    copy._amountsHidden = true;
    return copy;
  };
  const requireCommissionGm: express.RequestHandler = (req, res, next) => {
    const name = String(req.params.collection || "").trim();
    if (!COMMISSION_COLLECTIONS.has(name)) {
      return next();
    }
    if (!deps.resolveCommissionAccess) {
      return requireAdmin(req, res, next);
    }
    const session = (req as any).session as AuditActor | undefined;
    deps
      .resolveCommissionAccess(session)
      .then((access) => {
        if (!access.canViewAmounts) {
          res.status(403).json({
            message: "فقط مدیر کل مجاز به ویرایش تنظیمات، دوره‌ها یا مبالغ کمیسیون و پاداش است.",
          });
          return;
        }
        next();
      })
      .catch(next);
  };

  // Summary of all persisted section tables and row counts
  router.get(
    "/app-store/collections",
    requireAuth,
    asyncHandler(async (_req, res) => {
      await ensureAppTables(getPool);
      const db = getPool();
      const summary: Record<string, number> = {};
      for (const [key, spec] of Object.entries(APP_STORE_SPECS)) {
        if (spec.fixedColumn) {
          const [rows] = await db.execute<RowDataPacket[]>(
            `SELECT COUNT(*) AS cnt FROM \`${spec.table}\` WHERE \`${spec.fixedColumn[0]}\` = ?`,
            [spec.fixedColumn[1]]
          );
          summary[key] = Number(rows[0]?.cnt || 0);
        } else {
          const [rows] = await db.query<RowDataPacket[]>(
            `SELECT COUNT(*) AS cnt FROM \`${spec.table}\``
          );
          summary[key] = Number(rows[0]?.cnt || 0);
        }
      }
      res.json({ tables: UNIQUE_APP_STORE_TABLES, counts: summary });
    })
  );

  // Read full collection
  router.get(
    "/app-store/:collection",
    requireAuth,
    asyncHandler(async (req, res) => {
      const name = String(req.params.collection || "").trim();
      const spec = APP_STORE_SPECS[name];
      if (!spec) {
        return res.status(404).json({ error: `کالکشن یافت نشد: ${name}` });
      }
      await ensureAppTables(getPool);
      const session = (req as any).session as AuditActor | undefined;
      let commAccess: {
        tier: string;
        canViewAmounts: boolean;
        canEditFormulas: boolean;
        canViewAllDeals: boolean;
        linkedNames: string[];
        username: string;
        fullName: string;
      } | null = null;
      if (COMMISSION_COLLECTIONS.has(name) && deps.resolveCommissionAccess) {
        commAccess = await deps.resolveCommissionAccess(session);
        // Strictly hide commission formulas & global commission settings from non-GM users
        if (name === "commission_settings" && !commAccess.canViewAmounts) {
          return res.json([]);
        }
      }
      const db = getPool();
      let rows: RowDataPacket[];
      if (spec.fixedColumn) {
        const [r] = await db.execute<RowDataPacket[]>(
          `SELECT \`${spec.pk}\` AS _pk, payload_json, created_by, created_by_name, updated_by, updated_by_name, created_at, updated_at FROM \`${spec.table}\` WHERE \`${spec.fixedColumn[0]}\` = ? ORDER BY updated_at DESC LIMIT 5000`,
          [spec.fixedColumn[1]]
        );
        rows = r;
      } else {
        const [r] = await db.query<RowDataPacket[]>(
          `SELECT \`${spec.pk}\` AS _pk, payload_json, created_by, created_by_name, updated_by, updated_by_name, created_at, updated_at FROM \`${spec.table}\` ORDER BY updated_at DESC LIMIT 5000`
        );
        rows = r;
      }
      const isFull = isFullAccessActor(session);
      const items = rows
        .map((r) => {
          const parsed = parsePayload(r.payload_json);
          if (!parsed || typeof parsed !== "object") return null;
          return {
            ...parsed,
            created_by: r.created_by ?? parsed.created_by ?? null,
            created_by_name: r.created_by_name ?? parsed.created_by_name ?? null,
            updated_by: r.updated_by ?? parsed.updated_by ?? null,
            updated_by_name: r.updated_by_name ?? parsed.updated_by_name ?? null,
            created_at: r.created_at ?? parsed.created_at ?? null,
            updated_at: r.updated_at ?? parsed.updated_at ?? null,
          };
        })
        .filter((x) => {
          if (x === null || x === undefined) return false;
          if (name === "commission_deals" && commAccess && !commAccess.canViewAllDeals) {
            return deps.actorMatchesDeal
              ? deps.actorMatchesDeal(x, commAccess.username, commAccess.fullName, commAccess.linkedNames)
              : false;
          }
          if (spec.userScopedRead && !isFull) {
            return actorMatchesRecord(session?.username || "", x);
          }
          return true;
        })
        .map((x) => {
          if (!x) return x;
          if (name === "commission_deals" && commAccess && !commAccess.canViewAmounts) {
            return deps.redactDealForAccess ? deps.redactDealForAccess(x, commAccess) : x;
          }
          if (name === "commission_periods" && commAccess && !commAccess.canViewAmounts) {
            return redactPeriodForNonGm(x);
          }
          return x;
        });
      res.json(items);
    })
  );

  // Replace entire collection atomically (non-admins cannot delete other users' rows on user-scoped collections)
  router.put(
    "/app-store/:collection",
    (req, res, next) => {
      const spec = APP_STORE_SPECS[String(req.params.collection || "").trim()];
      if (spec?.adminOnlyMutate) return requireAdmin(req, res, next);
      return requireAuth(req, res, next);
    },
    requireCommissionGm,
    asyncHandler(async (req, res) => {
      const name = String(req.params.collection || "").trim();
      const spec = APP_STORE_SPECS[name];
      if (!spec) {
        return res.status(404).json({ error: `کالکشن یافت نشد: ${name}` });
      }
      await ensureAppTables(getPool);
      const rawBody = req.body;
      const rawItems = Array.isArray(rawBody)
        ? rawBody
        : Array.isArray(rawBody?.items)
          ? rawBody.items
          : rawBody && typeof rawBody === "object"
            ? [rawBody]
            : null;
      if (!rawItems) {
        return res.status(400).json({ message: "ساختار داده‌های ارسالی نامعتبر است." });
      }
      let items = rawItems;
      if (name === "app_system_prefs") {
        const sanitized: Record<string, any>[] = [];
        for (const entry of rawItems) {
          if (!entry || typeof entry !== "object") continue;
          const result = sanitizeSystemPrefItem(entry);
          if (!result.ok) {
            return res.status(400).json({ message: result.message });
          }
          sanitized.push(result.item);
        }
        items = sanitized;
      }
      const session = (req as any).session as AuditActor | undefined;
      const replaceAll = String(req.query.replace ?? "1") !== "0";
      try {
        const { count, savedItems } = await upsertItems(getPool(), spec, items, replaceAll, session);
        if (deps.onItemsSaved && savedItems.length > 0 && savedItems.length <= 20) {
          try { deps.onItemsSaved(name, savedItems, session); } catch { /* non-blocking */ }
        }
        res.json({ success: true, collection: name, saved: count, items: savedItems });
      } catch (err: any) {
        if (err?.statusCode === 403) {
          return res.status(403).json({ message: err.message });
        }
        throw err;
      }
    })
  );

  // Upsert one or more items without clearing existing rows
  router.post(
    "/app-store/:collection",
    (req, res, next) => {
      const spec = APP_STORE_SPECS[String(req.params.collection || "").trim()];
      if (spec?.adminOnlyMutate) return requireAdmin(req, res, next);
      return requireAuth(req, res, next);
    },
    requireCommissionGm,
    asyncHandler(async (req, res) => {
      const name = String(req.params.collection || "").trim();
      const spec = APP_STORE_SPECS[name];
      if (!spec) {
        return res.status(404).json({ error: `کالکشن یافت نشد: ${name}` });
      }
      await ensureAppTables(getPool);
      const rawBody = req.body;
      const rawItems = Array.isArray(rawBody)
        ? rawBody
        : rawBody && typeof rawBody === "object"
          ? [rawBody]
          : null;
      if (!rawItems) {
        return res.status(400).json({ message: "داده معتبر ارسال نشده است." });
      }
      let items = rawItems;
      if (name === "app_system_prefs") {
        const sanitized: Record<string, any>[] = [];
        for (const entry of rawItems) {
          if (!entry || typeof entry !== "object") continue;
          const result = sanitizeSystemPrefItem(entry);
          if (!result.ok) {
            return res.status(400).json({ message: result.message });
          }
          sanitized.push(result.item);
        }
        items = sanitized;
      }
      const session = (req as any).session as AuditActor | undefined;
      try {
        const { count, savedItems } = await upsertItems(getPool(), spec, items, false, session);
        if (deps.onItemsSaved && savedItems.length > 0 && savedItems.length <= 20) {
          try { deps.onItemsSaved(name, savedItems, session); } catch { /* non-blocking */ }
        }
        res.status(201).json({ success: true, collection: name, saved: count, items: savedItems });
      } catch (err: any) {
        if (err?.statusCode === 403) {
          return res.status(403).json({ message: err.message });
        }
        throw err;
      }
    })
  );

  // Delete single record by primary key
  router.delete(
    "/app-store/:collection/:id",
    (req, res, next) => {
      const spec = APP_STORE_SPECS[String(req.params.collection || "").trim()];
      if (spec?.adminOnlyMutate) return requireAdmin(req, res, next);
      return requireAuth(req, res, next);
    },
    requireCommissionGm,
    asyncHandler(async (req, res) => {
      const name = String(req.params.collection || "").trim();
      const id = String(req.params.id || "").trim();
      const spec = APP_STORE_SPECS[name];
      if (!spec) {
        return res.status(404).json({ error: `کالکشن یافت نشد: ${name}` });
      }
      if (!id) {
        return res.status(400).json({ message: "شناسه رکورد الزامی است." });
      }
      await ensureAppTables(getPool);
      const db = getPool();
      const session = (req as any).session as AuditActor | undefined;

      if (spec.userScopedRead && !isFullAccessActor(session)) {
        const [existing] = spec.fixedColumn
          ? await db.execute<RowDataPacket[]>(
              `SELECT created_by FROM \`${spec.table}\` WHERE \`${spec.pk}\` = ? AND \`${spec.fixedColumn[0]}\` = ? LIMIT 1`,
              [id, spec.fixedColumn[1]]
            )
          : await db.execute<RowDataPacket[]>(
              `SELECT created_by FROM \`${spec.table}\` WHERE \`${spec.pk}\` = ? LIMIT 1`,
              [id]
            );
        if (existing.length === 0) {
          return res.status(404).json({ message: "پرونده یافت نشد." });
        }
        if (normUser(existing[0]?.created_by) !== normUser(session?.username)) {
          return res.status(403).json({ message: "شما فقط مجاز به حذف پرونده‌هایی هستید که خودتان ایجاد کرده‌اید." });
        }
      }

      if (spec.fixedColumn) {
        await db.execute(
          `DELETE FROM \`${spec.table}\` WHERE \`${spec.pk}\` = ? AND \`${spec.fixedColumn[0]}\` = ?`,
          [id, spec.fixedColumn[1]]
        );
      } else {
        await db.execute(`DELETE FROM \`${spec.table}\` WHERE \`${spec.pk}\` = ?`, [id]);
      }
      res.json({ success: true, id });
    })
  );
};
