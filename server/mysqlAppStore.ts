import express from "express";
import type { Pool, RowDataPacket } from "mysql2/promise";

type SqlValue = string | number | null;

interface CollectionSpec {
  table: string;
  pk: string;
  columns: readonly string[];
  createSql: string;
  adminOnlyMutate?: boolean;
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
      const customerName =
        item.customer?.firstName || item.customer?.lastName
          ? `${item.customer?.firstName || ""} ${item.customer?.lastName || ""}`.trim()
          : item.customerName;
      return [
        id,
        s(item.caseNumber ?? item.contractNumber, 64),
        s(customerName, 255),
        s(item.vehicle?.model ?? item.carModel, 255),
        s(item.status, 64),
        safeJson(item),
      ];
    },
  },

  // ---- 12. Documents & Contracts ----
  document_dossiers: {
    table: "document_dossiers",
    pk: "id",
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
};

export const UNIQUE_APP_STORE_TABLES: readonly string[] = Array.from(
  new Set(Object.values(APP_STORE_SPECS).map((spec) => spec.table))
);

let tablesEnsured = false;
let ensurePromise: Promise<{ created: string[]; total: number }> | null = null;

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
    for (const spec of Object.values(APP_STORE_SPECS)) {
      if (!spec.createSql) continue;
      await db.query(spec.createSql);
      created.push(spec.table);
    }
    tablesEnsured = true;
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
  replaceAll: boolean
): Promise<number> => {
  const validRows: SqlValue[][] = [];
  const keepIds: string[] = [];
  for (const item of items.slice(0, 5000)) {
    if (!item || typeof item !== "object") continue;
    const row = spec.extractRow(item);
    if (!row) continue;
    validRows.push(row);
    keepIds.push(String(row[0]));
  }

  const conn = await db.getConnection();
  try {
    await conn.beginTransaction();

    if (replaceAll) {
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
      const colList = spec.columns.map((c) => `\`${c}\``).join(", ");
      const singlePlace = `(${spec.columns.map(() => "?").join(", ")})`;
      const updateCols = spec.columns
        .filter((c) => c !== spec.pk)
        .map((c) => `\`${c}\` = VALUES(\`${c}\`)`)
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
    return validRows.length;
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
  }
): void => {
  const { getPool, requireAuth, requireAdmin, asyncHandler } = deps;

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
      const db = getPool();
      let rows: RowDataPacket[];
      if (spec.fixedColumn) {
        const [r] = await db.execute<RowDataPacket[]>(
          `SELECT \`${spec.pk}\` AS _pk, payload_json FROM \`${spec.table}\` WHERE \`${spec.fixedColumn[0]}\` = ? ORDER BY updated_at DESC LIMIT 5000`,
          [spec.fixedColumn[1]]
        );
        rows = r;
      } else {
        const [r] = await db.query<RowDataPacket[]>(
          `SELECT \`${spec.pk}\` AS _pk, payload_json FROM \`${spec.table}\` ORDER BY updated_at DESC LIMIT 5000`
        );
        rows = r;
      }
      const items = rows
        .map((r) => parsePayload(r.payload_json))
        .filter((x) => x !== null && x !== undefined);
      res.json(items);
    })
  );

  // Replace entire collection atomically
  router.put(
    "/app-store/:collection",
    (req, res, next) => {
      const spec = APP_STORE_SPECS[String(req.params.collection || "").trim()];
      if (spec?.adminOnlyMutate) return requireAdmin(req, res, next);
      return requireAuth(req, res, next);
    },
    asyncHandler(async (req, res) => {
      const name = String(req.params.collection || "").trim();
      const spec = APP_STORE_SPECS[name];
      if (!spec) {
        return res.status(404).json({ error: `کالکشن یافت نشد: ${name}` });
      }
      await ensureAppTables(getPool);
      const rawBody = req.body;
      const items = Array.isArray(rawBody)
        ? rawBody
        : Array.isArray(rawBody?.items)
          ? rawBody.items
          : rawBody && typeof rawBody === "object"
            ? [rawBody]
            : null;
      if (!items) {
        return res.status(400).json({ message: "ساختار داده‌های ارسالی نامعتبر است." });
      }
      const replaceAll = String(req.query.replace ?? "1") !== "0";
      const count = await upsertItems(getPool(), spec, items, replaceAll);
      res.json({ success: true, collection: name, saved: count });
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
    asyncHandler(async (req, res) => {
      const name = String(req.params.collection || "").trim();
      const spec = APP_STORE_SPECS[name];
      if (!spec) {
        return res.status(404).json({ error: `کالکشن یافت نشد: ${name}` });
      }
      await ensureAppTables(getPool);
      const rawBody = req.body;
      const items = Array.isArray(rawBody)
        ? rawBody
        : rawBody && typeof rawBody === "object"
          ? [rawBody]
          : null;
      if (!items) {
        return res.status(400).json({ message: "داده معتبر ارسال نشده است." });
      }
      const count = await upsertItems(getPool(), spec, items, false);
      res.status(201).json({ success: true, collection: name, saved: count });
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
