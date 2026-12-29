import { db } from "./db";

const API_PREFIX = "/api/proxy/app-store";

const getToken = (): string | null => {
  if (typeof window === "undefined") return null;
  try {
    return localStorage.getItem("authToken") || sessionStorage.getItem("authToken");
  } catch {
    return null;
  }
};

const getHeaders = (): HeadersInit => {
  const token = getToken();
  return {
    "Content-Type": "application/json",
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
  };
};

let hydrating = false;
const debounceTimers = new Map<string, ReturnType<typeof setTimeout>>();

/**
 * Syncs a full collection array to its dedicated MySQL table (debounced to coalesce rapid edits).
 */
export function syncCollectionToMysql<T>(collection: string, items: T[], immediate = false): void {
  if (hydrating || typeof window === "undefined" || !getToken()) return;

  const existing = debounceTimers.get(collection);
  if (existing) clearTimeout(existing);

  const send = () => {
    debounceTimers.delete(collection);
    if (!getToken()) return;
    void fetch(`${API_PREFIX}/${encodeURIComponent(collection)}?replace=1`, {
      method: "PUT",
      headers: getHeaders(),
      body: JSON.stringify(items),
    }).catch((err) => {
      console.warn(`MySQL sync failed (${collection}):`, err?.message || err);
    });
  };

  if (immediate) {
    send();
  } else {
    debounceTimers.set(collection, setTimeout(send, 350));
  }
}

export async function syncSingleItemToMysql<T extends Record<string, any>>(
  collection: string,
  item: T
): Promise<T | null> {
  if (hydrating || typeof window === "undefined" || !getToken()) return null;
  try {
    const res = await fetch(`${API_PREFIX}/${encodeURIComponent(collection)}`, {
      method: "POST",
      headers: getHeaders(),
      body: JSON.stringify(item),
    });
    if (!res.ok) {
      const msg = await extractApiErrorMessage(res, "خطا در ذخیره پرونده در دیتابیس");
      console.warn(`MySQL upsert failed (${collection}):`, msg);
      throw new Error(msg);
    }
    const data = await res.json();
    if (Array.isArray(data?.items) && data.items[0]) {
      return data.items[0] as T;
    }
    return null;
  } catch (err: any) {
    console.warn(`MySQL upsert failed (${collection}):`, err?.message || err);
    throw err;
  }
}

export async function deleteSingleItemFromMysql(collection: string, id: string | number): Promise<boolean> {
  if (hydrating || typeof window === "undefined" || !getToken()) return false;
  const res = await fetch(`${API_PREFIX}/${encodeURIComponent(collection)}/${encodeURIComponent(String(id))}`, {
    method: "DELETE",
    headers: getHeaders(),
  });
  if (!res.ok) {
    const msg = await extractApiErrorMessage(res, "خطا در حذف پرونده از دیتابیس");
    console.warn(`MySQL delete failed (${collection}):`, msg);
    throw new Error(msg);
  }
  return true;
}

export async function fetchCollectionFromMysql<T = any>(
  collection: string,
  lsKey?: string,
  eventName?: string
): Promise<T[]> {
  if (typeof window === "undefined" || !getToken()) return [];
  const res = await fetch(`${API_PREFIX}/${encodeURIComponent(collection)}`, {
    method: "GET",
    headers: getHeaders(),
  });
  if (!res.ok) {
    throw new Error(await extractApiErrorMessage(res, "خطا در دریافت اطلاعات از دیتابیس"));
  }
  const rows = (await res.json()) as T[];
  const list = Array.isArray(rows) ? rows : [];
  if (lsKey) {
    try {
      localStorage.setItem(lsKey, JSON.stringify(list));
    } catch {
      // ignore storage quota errors
    }
  }
  if (eventName) {
    window.dispatchEvent(new CustomEvent(eventName, { detail: list }));
  }
  return list;
}

const extractApiErrorMessage = async (res: Response, fallback: string): Promise<string> => {
  try {
    const data = await res.json();
    if (data && typeof data === "object") {
      return String(data.message || data.error || fallback);
    }
  } catch {
    // ignore non-JSON body
  }
  return fallback;
};

export async function fetchAppSystemPrefFromMysql<T = any>(prefKey: string): Promise<T | null> {
  if (typeof window === "undefined" || !getToken()) return null;
  const res = await fetch(`${API_PREFIX}/app_system_prefs`, {
    method: "GET",
    headers: getHeaders(),
  });
  if (!res.ok) {
    throw new Error(await extractApiErrorMessage(res, "خطا در دریافت تنظیمات از دیتابیس"));
  }
  const rows = (await res.json()) as any[];
  if (!Array.isArray(rows)) return null;
  const match = rows.find((item) => (item?.pref_key ?? item?.key) === prefKey);
  return match && match.value !== undefined ? (match.value as T) : null;
}

export async function saveAppSystemPrefToMysql<T = any>(prefKey: string, value: T): Promise<void> {
  if (typeof window === "undefined" || !getToken()) {
    throw new Error("برای ذخیره تنظیمات در دیتابیس ابتدا وارد حساب کاربری شوید.");
  }
  const res = await fetch(`${API_PREFIX}/app_system_prefs`, {
    method: "POST",
    headers: getHeaders(),
    body: JSON.stringify({ pref_key: prefKey, value }),
  });
  if (!res.ok) {
    throw new Error(await extractApiErrorMessage(res, "خطا در ذخیره تنظیمات در دیتابیس"));
  }
}

export async function deleteAppSystemPrefFromMysql(prefKey: string): Promise<void> {
  if (typeof window === "undefined" || !getToken()) {
    throw new Error("برای بازنشانی تنظیمات در دیتابیس ابتدا وارد حساب کاربری شوید.");
  }
  const res = await fetch(`${API_PREFIX}/app_system_prefs/${encodeURIComponent(prefKey)}`, {
    method: "DELETE",
    headers: getHeaders(),
  });
  if (!res.ok) {
    throw new Error(await extractApiErrorMessage(res, "خطا در بازنشانی تنظیمات در دیتابیس"));
  }
}

interface SyncBinding {
  collection: string;
  lsKey: string;
  /** Event name to dispatch after hydrating from MySQL */
  eventName?: string;
  /** For single-object stores stored directly in localStorage (like commission_settings or print_design_settings) */
  isSingleton?: boolean;
  /** If true, afterPull handles writing to localStorage directly (useful for object-map stores) */
  skipDefaultWrite?: boolean;
  /** Custom read/write hooks for special stores (like IndexedDB or multi-key print design) */
  afterPull?: (items: any[]) => Promise<void> | void;
  beforeSeed?: () => any[] | null;
}

const BINDINGS: SyncBinding[] = [
  // SMS Campaign Reports
  {
    collection: "sms_campaigns",
    lsKey: "autolead_sms_campaign_reports_v1",
    eventName: "sms_campaigns_updated_event",
  },
  {
    collection: "sms_recipients",
    lsKey: "autolead_sms_recipient_reports_v1",
    eventName: "sms_recipients_updated_event",
  },
  // Google Search Console Reports
  {
    collection: "gsc_reports",
    lsKey: "autolead_gsc_reports_v1",
    eventName: "gsc_reports_updated_event",
  },
  // Marketing Strategy & Campaign Analysis
  {
    collection: "marketing_annual_plans",
    lsKey: "autolead_marketing_annual_plans_v1",
    eventName: "autolead_marketing_strategy_updated",
  },
  {
    collection: "marketing_sales_targets",
    lsKey: "autolead_marketing_sales_targets_v1",
    eventName: "autolead_marketing_strategy_updated",
  },
  {
    collection: "marketing_target_markets",
    lsKey: "autolead_marketing_target_markets_v1",
    eventName: "autolead_marketing_strategy_updated",
  },
  {
    collection: "marketing_ad_channels",
    lsKey: "autolead_marketing_ad_channels_v1",
    eventName: "autolead_marketing_strategy_updated",
  },
  {
    collection: "marketing_published_content",
    lsKey: "autolead_marketing_published_content_v1",
    eventName: "autolead_marketing_strategy_updated",
  },
  {
    collection: "marketing_weekly_reports",
    lsKey: "autolead_marketing_weekly_digital_reports_v1",
    eventName: "autolead_marketing_strategy_updated",
  },
  // Commission & Bonus
  {
    collection: "commission_settings",
    lsKey: "autolead_commission_settings_v1",
    isSingleton: true,
  },
  {
    collection: "commission_periods",
    lsKey: "autolead_commission_periods_v2",
  },
  {
    collection: "commission_deals",
    lsKey: "autolead_commission_deals_v2",
  },
  {
    collection: "commission_car_yard",
    lsKey: "autolead_car_yard_v2",
  },
  // Org Chart
  {
    collection: "org_chart_nodes",
    lsKey: "autolead_org_chart_nodes_v1",
    eventName: "autolead_org_chart_updated",
    afterPull: async (items) => {
      try {
        await db.orgNodes.clear();
        if (items.length > 0) await db.orgNodes.bulkPut(items);
      } catch {
        // ignore IndexedDB errors
      }
    },
  },
  // Activity Management
  {
    collection: "activity_projects",
    lsKey: "autolead_activity_projects_v1",
    eventName: "autolead_activity_data_updated",
    afterPull: async (items) => {
      try {
        await db.activityProjects.clear();
        if (items.length > 0) await db.activityProjects.bulkPut(items);
      } catch {
        // ignore
      }
    },
  },
  {
    collection: "activity_tasks",
    lsKey: "autolead_activity_tasks_v1",
    eventName: "autolead_activity_data_updated",
    afterPull: async (items) => {
      try {
        await db.activityTasks.clear();
        if (items.length > 0) await db.activityTasks.bulkPut(items);
      } catch {
        // ignore
      }
    },
  },
  {
    collection: "activity_logs",
    lsKey: "autolead_activity_logs_v1",
    eventName: "autolead_activity_data_updated",
    afterPull: async (items) => {
      try {
        await db.activityLogs.clear();
        if (items.length > 0) await db.activityLogs.bulkPut(items);
      } catch {
        // ignore
      }
    },
  },
  // Customer Requests & Complaints Tickets
  {
    collection: "customer_requests_tickets",
    lsKey: "autolead_crm_requests_complaints_v1",
    eventName: "autolead_crm_tickets_updated",
  },
  // Leasing Cases
  {
    collection: "leasing_cases",
    lsKey: "autolead_leasing_cases_v1",
    eventName: "autolead_leasing_cases_updated",
  },
  // Documents & Contracts
  {
    collection: "document_dossiers",
    lsKey: "autolead_document_dossiers_v1",
    eventName: "autolead_document_dossiers_updated",
  },
  {
    collection: "bank_letters",
    lsKey: "autolead_bank_letters_v1",
    eventName: "autolead_legacy_docs_updated",
  },
  {
    collection: "saved_bank_accounts",
    lsKey: "autolead_saved_bank_accounts_v1",
    eventName: "autolead_saved_bank_accounts_updated",
  },
  {
    collection: "car_peace_contracts",
    lsKey: "autolead_car_peace_contracts_v1",
    eventName: "autolead_legacy_docs_updated",
  },
  {
    collection: "pre_contracts",
    lsKey: "autolead_pre_contracts_v1",
    eventName: "autolead_legacy_docs_updated",
  },
  {
    collection: "remittance_approvals",
    lsKey: "autolead_remittance_approvals_v1",
    eventName: "autolead_legacy_docs_updated",
  },
  {
    collection: "free_bills",
    lsKey: "autolead_free_bills_v1",
    eventName: "autolead_legacy_docs_updated",
  },
  // General System Preferences (hidden menu items)
  {
    collection: "app_system_prefs",
    lsKey: "hiddenMenuItems",
    beforeSeed: () => {
      try {
        const raw = localStorage.getItem("hiddenMenuItems");
        if (!raw) return null;
        const parsed = JSON.parse(raw);
        if (!Array.isArray(parsed)) return null;
        return [{ pref_key: "hiddenMenuItems", value: parsed }];
      } catch {
        return null;
      }
    },
    afterPull: (items) => {
      const menuEntry = items.find((i) => (i?.pref_key ?? i?.key) === "hiddenMenuItems");
      if (menuEntry && Array.isArray(menuEntry.value)) {
        try {
          localStorage.setItem("hiddenMenuItems", JSON.stringify(menuEntry.value));
          window.dispatchEvent(new CustomEvent("menu-visibility-changed", { detail: menuEntry.value }));
        } catch {
          // ignore
        }
      }
      const connEntry = items.find((i) => (i?.pref_key ?? i?.key) === "serverConnectionConfig");
      if (connEntry && connEntry.value && typeof connEntry.value === "object" && !Array.isArray(connEntry.value)) {
        try {
          const val = connEntry.value as Record<string, any>;
          const safeOverride: Record<string, any> = {
            useServerProxy: typeof val.useServerProxy === "boolean" ? val.useServerProxy : true,
            intranetMode: typeof val.intranetMode === "boolean" ? val.intranetMode : false,
          };
          if (typeof val.apiBaseUrl === "string" && val.apiBaseUrl.trim() && val.apiBaseUrl.trim() !== "/api/proxy") {
            safeOverride.apiBaseUrl = val.apiBaseUrl.trim().replace(/\/+$/, "");
          }
          if (typeof val.aiChatWebhookUrl === "string" && val.aiChatWebhookUrl.trim() && val.aiChatWebhookUrl.trim() !== "/api/proxy-ai-chat") {
            safeOverride.aiChatWebhookUrl = val.aiChatWebhookUrl.trim().replace(/\/+$/, "");
          }
          if (typeof val.instanceName === "string" && val.instanceName.trim()) {
            safeOverride.instanceName = val.instanceName.trim();
          }
          localStorage.setItem("autolead_runtime_config_v1", JSON.stringify(safeOverride));
          window.dispatchEvent(new CustomEvent("runtime-config-changed", { detail: safeOverride }));
        } catch {
          // ignore
        }
      }
    },
  },
  // CRM Surveys, VoIP Aliases & Sync Settings
  {
    collection: "crm_survey_templates",
    lsKey: "autolead_survey_templates_v1",
    eventName: "autolead_survey_templates_updated",
  },
  {
    collection: "crm_survey_submissions",
    lsKey: "autolead_submitted_surveys_v1",
    skipDefaultWrite: true,
    beforeSeed: () => {
      try {
        const raw = localStorage.getItem("autolead_submitted_surveys_v1");
        if (!raw) return null;
        const parsed = JSON.parse(raw);
        if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return null;
        const list = Object.values(parsed).filter((v: any) => v && typeof v === "object" && v.tid);
        return list.length > 0 ? list : null;
      } catch {
        return null;
      }
    },
    afterPull: (items) => {
      const map: Record<string, any> = {};
      for (const item of items) {
        const tid = item?.tid || item?.id;
        if (tid) map[String(tid)] = { ...item, tid: String(tid) };
      }
      if (Object.keys(map).length > 0) {
        try {
          localStorage.setItem("autolead_submitted_surveys_v1", JSON.stringify(map));
        } catch {
          // ignore
        }
      }
    },
  },
  {
    collection: "crm_responder_aliases",
    lsKey: "voip_responder_aliases_v1",
    skipDefaultWrite: true,
    eventName: "voip_responder_aliases_updated",
    beforeSeed: () => {
      try {
        const raw = localStorage.getItem("voip_responder_aliases_v1");
        if (!raw) return null;
        const parsed = JSON.parse(raw);
        if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return null;
        const list = Object.entries(parsed)
          .filter(([k, v]) => k && typeof v === "string" && v.trim())
          .map(([alias_key, display_name]) => ({ alias_key, display_name }));
        return list.length > 0 ? list : null;
      } catch {
        return null;
      }
    },
    afterPull: (items) => {
      const map: Record<string, string> = {};
      for (const item of items) {
        const key = item?.alias_key ?? item?.key;
        const name = item?.display_name ?? item?.displayName;
        if (key && typeof name === "string" && name.trim()) {
          map[String(key)] = name.trim();
        }
      }
      try {
        localStorage.setItem("voip_responder_aliases_v1", JSON.stringify(map));
        window.dispatchEvent(new Event("voip_responder_aliases_updated"));
      } catch {
        // ignore
      }
    },
  },
  {
    collection: "crm_voip_sync_settings",
    lsKey: "autolead_voip_activity_sync_settings_v1",
    isSingleton: true,
  },
  // Car Catalog Reviews & Live Market Price Buckets
  {
    collection: "car_bama_reviews",
    lsKey: "autolead_bama_live_overrides_v1",
    skipDefaultWrite: true,
    beforeSeed: () => {
      try {
        const raw = localStorage.getItem("autolead_bama_live_overrides_v1");
        if (!raw) return null;
        const parsed = JSON.parse(raw);
        if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return null;
        const list = Object.values(parsed).filter((v: any) => v && typeof v === "object" && v.slug);
        return list.length > 0 ? list : null;
      } catch {
        return null;
      }
    },
    afterPull: (items) => {
      const map: Record<string, any> = {};
      for (const item of items) {
        if (item?.slug) map[String(item.slug)] = item;
      }
      if (Object.keys(map).length > 0) {
        try {
          localStorage.setItem("autolead_bama_live_overrides_v1", JSON.stringify(map));
        } catch {
          // ignore
        }
      }
    },
  },
  {
    collection: "car_live_price_buckets",
    lsKey: "autolead_live_price_sources_v1",
    skipDefaultWrite: true,
    beforeSeed: () => {
      try {
        const raw = localStorage.getItem("autolead_live_price_sources_v1");
        if (!raw) return null;
        const parsed = JSON.parse(raw);
        if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return null;
        const list = Object.entries(parsed)
          .filter(([k, v]) => k && v && typeof v === "object")
          .map(([source_key, bucket]) => ({ source_key, ...(bucket as Record<string, any>) }));
        return list.length > 0 ? list : null;
      } catch {
        return null;
      }
    },
    afterPull: (items) => {
      const map: Record<string, any> = {};
      for (const item of items) {
        const key = item?.source_key ?? item?.source;
        if (key && Array.isArray(item.items)) {
          map[String(key)] = { syncedAt: item.syncedAt || "", items: item.items };
        }
      }
      if (Object.keys(map).length > 0) {
        try {
          localStorage.setItem("autolead_live_price_sources_v1", JSON.stringify(map));
        } catch {
          // ignore
        }
      }
    },
  },
];

async function hydrateBinding(binding: SyncBinding): Promise<void> {
  const res = await fetch(`${API_PREFIX}/${encodeURIComponent(binding.collection)}`, {
    method: "GET",
    headers: getHeaders(),
  });
  if (!res.ok) return;
  const serverItems = (await res.json()) as any[];
  if (!Array.isArray(serverItems)) return;

  if (serverItems.length > 0) {
    if (binding.afterPull && (binding.skipDefaultWrite || binding.collection === "app_system_prefs")) {
      await binding.afterPull(serverItems);
      return;
    }
    if (binding.isSingleton) {
      localStorage.setItem(binding.lsKey, JSON.stringify(serverItems[0]));
    } else {
      localStorage.setItem(binding.lsKey, JSON.stringify(serverItems));
    }
    if (binding.afterPull) await binding.afterPull(serverItems);
    if (binding.eventName) {
      window.dispatchEvent(new Event(binding.eventName));
    }
    return;
  }

  // Server table is empty: push existing localStorage data up to MySQL so no data is lost
  let localPayload: any[] | null = null;
  if (binding.beforeSeed) {
    localPayload = binding.beforeSeed();
  } else {
    try {
      const raw = localStorage.getItem(binding.lsKey);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (binding.isSingleton && parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
          localPayload = [{ ...parsed, id: "default" }];
        } else if (Array.isArray(parsed) && parsed.length > 0) {
          localPayload = parsed;
        }
      }
    } catch {
      localPayload = null;
    }
  }

  if (localPayload && localPayload.length > 0) {
    await fetch(`${API_PREFIX}/${encodeURIComponent(binding.collection)}?replace=1`, {
      method: "PUT",
      headers: getHeaders(),
      body: JSON.stringify(localPayload),
    }).catch(() => {});
  }
}

let hasHydratedOnce = false;

/**
 * Hydrates all section stores from MySQL after login.
 * Runs silently in small batches so it never blocks UI rendering.
 */
export async function hydrateAllAppStoresFromMysql(force = false): Promise<void> {
  if (typeof window === "undefined" || !getToken()) return;
  if (hasHydratedOnce && !force) return;
  hasHydratedOnce = true;

  hydrating = true;
  try {
    // Also pull print_design_settings (multi-key prefix)
    const printPromise = (async () => {
      try {
        const res = await fetch(`${API_PREFIX}/print_design_settings`, {
          method: "GET",
          headers: getHeaders(),
        });
        if (!res.ok) return;
        const rows = (await res.json()) as any[];
        if (Array.isArray(rows) && rows.length > 0) {
          rows.forEach((item) => {
            if (item?.variant) {
              localStorage.setItem(`hk_print_design_settings_v2_${item.variant}`, JSON.stringify(item));
            }
          });
        } else {
          const localVariants: any[] = [];
          for (let i = 0; i < localStorage.length; i++) {
            const k = localStorage.key(i);
            if (k && k.startsWith("hk_print_design_settings_v2_")) {
              const raw = localStorage.getItem(k);
              if (raw) {
                const parsed = JSON.parse(raw);
                if (parsed && typeof parsed === "object") {
                  localVariants.push({ ...parsed, variant: k.replace("hk_print_design_settings_v2_", "") });
                }
              }
            }
          }
          if (localVariants.length > 0) {
            await fetch(`${API_PREFIX}/print_design_settings?replace=1`, {
              method: "PUT",
              headers: getHeaders(),
              body: JSON.stringify(localVariants),
            });
          }
        }
      } catch {
        // ignore
      }
    })();

    // Hydrate in batches of 5 to be gentle on connections
    const BATCH = 5;
    for (let i = 0; i < BINDINGS.length; i += BATCH) {
      await Promise.allSettled(BINDINGS.slice(i, i + BATCH).map(hydrateBinding));
    }
    await printPromise;
  } finally {
    hydrating = false;
  }
}

export function resetMysqlHydrationState(): void {
  hasHydratedOnce = false;
}
