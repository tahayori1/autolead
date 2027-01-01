export interface NavatelAccount {
  id: number;
  label: string;
  username: string;
  didNumber: string;
  enabled: boolean;
  syncMissedToContacts: boolean;
  hasPassword: boolean;
  lastSyncAt: string | null;
  lastSyncStatus: string | null;
  lastSyncSummary: {
    fromDate?: string;
    toDate?: string;
    cdrsFetched?: number;
    cdrsUpserted?: number;
    missedFetched?: number;
    missedTotalCount?: number;
    contactsInserted?: number;
  } | null;
  lastError: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface NavatelSyncRun {
  id: number;
  account_id: number;
  account_label?: string | null;
  account_username?: string | null;
  account_did?: string | null;
  status: string;
  from_date: string | null;
  to_date: string | null;
  cdrs_fetched: number;
  cdrs_upserted: number;
  missed_fetched: number;
  contacts_inserted: number;
  error_message?: string | null;
  started_at: string;
  finished_at: string | null;
}

export interface NavatelStats {
  totalCallLogs: number;
  earliestCallTime: string | null;
  latestCallTime: string | null;
  suspectedSampleCount: number;
  accountsCount: number;
  enabledAccountsCount: number;
  recentRuns: NavatelSyncRun[];
  lastThreeSuccessRuns: NavatelSyncRun[];
}

export interface NavatelSyncResult {
  success: boolean;
  accountId: number;
  username: string;
  didNumber: string;
  fromDate: string;
  toDate: string;
  cdrsFetched: number;
  cdrsUpserted: number;
  missedFetched: number;
  missedTotalCount: number;
  contactsInserted: number;
}

export interface NavatelTestResult {
  ok: boolean;
  loginOk?: boolean;
  sampleCdrsCount?: number;
  missedTotalCount?: number;
  sampleCdrPreview?: any[];
  sampleMissedPreview?: any[];
  testedRange?: { fromDate: string; toDate: string };
  error?: string;
}

const getAuthHeaders = (): Record<string, string> => {
  const token =
    localStorage.getItem("authToken") ||
    sessionStorage.getItem("authToken") ||
    localStorage.getItem("token") ||
    sessionStorage.getItem("token") ||
    "";
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    Accept: "application/json",
  };
  if (token) headers["Authorization"] = `Bearer ${token}`;
  return headers;
};

const parseJsonOrThrow = async <T>(res: Response): Promise<T> => {
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data?.error || data?.message || `خطای سرور (کد ${res.status})`);
  }
  return data as T;
};

export const fetchNavatelAccounts = async (): Promise<NavatelAccount[]> => {
  const res = await fetch("/api/navatel/accounts", { headers: getAuthHeaders() });
  const data = await parseJsonOrThrow<{ accounts: NavatelAccount[] }>(res);
  return Array.isArray(data.accounts) ? data.accounts : [];
};

export const fetchNavatelStats = async (): Promise<NavatelStats> => {
  const res = await fetch("/api/navatel/stats", { headers: getAuthHeaders() });
  return parseJsonOrThrow<NavatelStats>(res);
};

export const createNavatelAccount = async (payload: {
  label: string;
  username: string;
  password: string;
  didNumber: string;
  enabled: boolean;
  syncMissedToContacts: boolean;
}): Promise<NavatelAccount> => {
  const res = await fetch("/api/navatel/accounts", {
    method: "POST",
    headers: getAuthHeaders(),
    body: JSON.stringify(payload),
  });
  const data = await parseJsonOrThrow<{ account: NavatelAccount }>(res);
  return data.account;
};

export const updateNavatelAccount = async (
  id: number,
  payload: {
    label?: string;
    username?: string;
    password?: string;
    didNumber?: string;
    enabled?: boolean;
    syncMissedToContacts?: boolean;
  }
): Promise<NavatelAccount> => {
  const res = await fetch(`/api/navatel/accounts/${id}`, {
    method: "PUT",
    headers: getAuthHeaders(),
    body: JSON.stringify(payload),
  });
  const data = await parseJsonOrThrow<{ account: NavatelAccount }>(res);
  return data.account;
};

export const deleteNavatelAccount = async (id: number): Promise<void> => {
  const res = await fetch(`/api/navatel/accounts/${id}`, {
    method: "DELETE",
    headers: getAuthHeaders(),
  });
  await parseJsonOrThrow(res);
};

export const testNavatelAccount = async (id: number): Promise<NavatelTestResult> => {
  const res = await fetch(`/api/navatel/accounts/${id}/test`, {
    method: "POST",
    headers: getAuthHeaders(),
  });
  return parseJsonOrThrow<NavatelTestResult>(res);
};

export const testNavatelDraftConnection = async (payload: {
  username: string;
  password: string;
  didNumber: string;
}): Promise<NavatelTestResult> => {
  const res = await fetch("/api/navatel/test-connection", {
    method: "POST",
    headers: getAuthHeaders(),
    body: JSON.stringify(payload),
  });
  return parseJsonOrThrow<NavatelTestResult>(res);
};

export const syncNavatelAccountById = async (
  id: number,
  opts?: { fromDate?: string; toDate?: string; fullSync?: boolean }
): Promise<NavatelSyncResult> => {
  const res = await fetch(`/api/navatel/accounts/${id}/sync`, {
    method: "POST",
    headers: getAuthHeaders(),
    body: JSON.stringify(opts || {}),
  });
  return parseJsonOrThrow<NavatelSyncResult>(res);
};

export const syncAllNavatelAccounts = async (opts?: {
  fromDate?: string;
  toDate?: string;
  fullSync?: boolean;
}): Promise<{ success: boolean; results: Array<any> }> => {
  const res = await fetch("/api/navatel/sync-all", {
    method: "POST",
    headers: getAuthHeaders(),
    body: JSON.stringify(opts || {}),
  });
  return parseJsonOrThrow(res);
};

export const cleanupNavatelSamples = async (): Promise<{ success: boolean; deletedCount: number }> => {
  const res = await fetch("/api/navatel/cleanup-samples", {
    method: "POST",
    headers: getAuthHeaders(),
  });
  return parseJsonOrThrow(res);
};
