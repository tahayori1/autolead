import { getApiBaseUrl } from '../utils/runtimeConfig';

const BASE = () => getApiBaseUrl();

const getToken = (): string | null => {
    try {
        return localStorage.getItem('authToken') || sessionStorage.getItem('authToken');
    } catch {
        return null;
    }
};

const authHeaders = (): HeadersInit => {
    const token = getToken();
    return {
        'Content-Type': 'application/json',
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
    };
};

const parseJsonOrThrow = async <T = any>(res: Response, fallback: string): Promise<T> => {
    const text = await res.text();
    let data: any = {};
    try {
        data = text ? JSON.parse(text) : {};
    } catch {
        data = {};
    }
    if (!res.ok) {
        throw new Error(data?.message || data?.error || fallback);
    }
    return data as T;
};

export type CommissionAccessTier = 'GENERAL_MANAGER' | 'SALES_MANAGER' | 'ACCOUNTING' | 'STAFF';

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

export interface CommissionStaffLink {
    id: string;
    personnelName: string;
    normalizedName: string;
    userId: number;
    username: string;
    userFullName: string;
    linkedBy?: string;
    updatedAt?: string;
}

export interface LinkableUser {
    id: number;
    username: string;
    fullName: string;
    permissionLevel: number;
}

export interface PeriodFormulaRecord {
    id: string;
    periodId: string;
    category: string;
    expression: string;
    description?: string;
    clawbackReservePct: number;
    acceleratorThresholdPct: number;
    acceleratorMultiplier: number;
    enabled: number | boolean;
    updatedBy?: string;
    updatedAt?: string;
}

export interface FormulaAuditEntry {
    id: string;
    periodId: string;
    category: string;
    oldExpression: string | null;
    newExpression: string;
    note?: string;
    changedBy?: string;
    changedAt?: string;
}

export interface AllowedFormulaVariable {
    name: string;
    label: string;
    example: number;
}

export interface CommissionAnalyticsPeriod {
    periodId: string;
    periodName: string;
    dealCount: number;
    salesVolume: number;
    commissionTotal?: number;
    clawbackReserve?: number;
    paidTotal?: number;
    pendingTotal?: number;
}

export interface CommissionAnalyticsCategory {
    category: string;
    label: string;
    dealCount: number;
    salesVolume: number;
    commissionTotal?: number;
}

export interface CommissionAnalyticsPerson {
    name: string;
    dealCount: number;
    salesVolume: number;
    paidDeals: number;
    pendingDeals: number;
    commissionTotal?: number;
    paidCommission?: number;
    pendingCommission?: number;
    byPeriod: Record<string, { count: number; salesVolume: number; commission?: number }>;
}

export interface CommissionAnalyticsResponse {
    accessTier: CommissionAccessTier;
    canViewAmounts: boolean;
    availablePeriods: Array<{ id: string; title: string; status?: string }>;
    summary: {
        totalDeals: number;
        paidCount: number;
        pendingCount: number;
        cancelledCount: number;
        totalSalesVolume: number;
        periodsCount: number;
        totalCommission?: number;
        totalPaidCommission?: number;
        totalPendingCommission?: number;
        totalClawbackReserve?: number;
        avgCommissionPerDeal?: number;
        effectivePayoutRatioPct?: number;
    };
    byPeriod: CommissionAnalyticsPeriod[];
    byCategory: CommissionAnalyticsCategory[];
    bySalesPerson: CommissionAnalyticsPerson[];
}

export interface MyScorecardResponse {
    user: {
        username: string;
        fullName: string;
        roleTitle: string;
        linkedNames: string[];
    };
    canViewAmounts: boolean;
    summary: {
        totalDeals: number;
        paidDeals: number;
        pendingDeals: number;
        totalSalesVolume: number;
        totalCommission?: number;
    };
    byPeriod: Array<{
        periodId: string;
        periodName: string;
        deals: number;
        salesVolume: number;
        commission?: number;
    }>;
    byCategory: Array<{ category: string; label: string; deals: number }>;
    recentDeals: Array<Record<string, any>>;
}

export const getCommissionAccess = async (): Promise<CommissionAccessInfo> => {
    const res = await fetch(`${BASE()}/commission/access`, { headers: authHeaders() });
    return parseJsonOrThrow<CommissionAccessInfo>(res, 'خطا در دریافت سطح دسترسی کمیسیون');
};

export const getStaffLinks = async (): Promise<CommissionStaffLink[]> => {
    const res = await fetch(`${BASE()}/commission/staff-links`, { headers: authHeaders() });
    return parseJsonOrThrow<CommissionStaffLink[]>(res, 'خطا در دریافت اتصالات پرسنل');
};

export const getLinkableUsers = async (): Promise<LinkableUser[]> => {
    const res = await fetch(`${BASE()}/commission/staff-users`, { headers: authHeaders() });
    return parseJsonOrThrow<LinkableUser[]>(res, 'خطا در دریافت لیست کاربران سیستم');
};

export const saveStaffLink = async (payload: {
    personnelName: string;
    userId: number;
    username: string;
    userFullName: string;
}): Promise<{ success: boolean }> => {
    const res = await fetch(`${BASE()}/commission/staff-links`, {
        method: 'POST',
        headers: authHeaders(),
        body: JSON.stringify(payload),
    });
    return parseJsonOrThrow(res, 'خطا در ثبت اتصال کارشناس به کاربر');
};

export const deleteStaffLink = async (id: string): Promise<{ success: boolean }> => {
    const res = await fetch(`${BASE()}/commission/staff-links/${encodeURIComponent(id)}`, {
        method: 'DELETE',
        headers: authHeaders(),
    });
    return parseJsonOrThrow(res, 'خطا در حذف اتصال');
};

export const getPeriodFormulas = async (periodId?: string): Promise<{
    formulas: PeriodFormulaRecord[];
    audit: FormulaAuditEntry[];
    allowedVariables: AllowedFormulaVariable[];
}> => {
    const qs = periodId ? `?periodId=${encodeURIComponent(periodId)}` : '';
    const res = await fetch(`${BASE()}/commission/formulas${qs}`, { headers: authHeaders() });
    return parseJsonOrThrow(res, 'خطا در دریافت فرمول‌های دوره');
};

export const testPeriodFormula = async (
    expression: string,
    variables: Record<string, number>
): Promise<{ ok: boolean; result: number }> => {
    const res = await fetch(`${BASE()}/commission/formulas/test`, {
        method: 'POST',
        headers: authHeaders(),
        body: JSON.stringify({ expression, variables }),
    });
    return parseJsonOrThrow(res, 'فرمول نامعتبر است');
};

export const savePeriodFormula = async (payload: {
    periodId: string;
    category: string;
    expression: string;
    description?: string;
    note?: string;
    clawbackReservePct: number;
    acceleratorThresholdPct: number;
    acceleratorMultiplier: number;
    enabled: boolean;
}): Promise<{ success: boolean; id: string }> => {
    const res = await fetch(`${BASE()}/commission/formulas`, {
        method: 'PUT',
        headers: authHeaders(),
        body: JSON.stringify(payload),
    });
    return parseJsonOrThrow(res, 'خطا در ذخیره فرمول دوره');
};

export const getCommissionAnalytics = async (
    periodIds: string[] | 'all' = 'all'
): Promise<CommissionAnalyticsResponse> => {
    const param = periodIds === 'all' || periodIds.length === 0 ? 'all' : periodIds.join(',');
    const res = await fetch(`${BASE()}/commission/analytics?periodIds=${encodeURIComponent(param)}`, {
        headers: authHeaders(),
    });
    return parseJsonOrThrow<CommissionAnalyticsResponse>(res, 'خطا در دریافت گزارش چنددوره‌ای');
};

export const getMyScorecard = async (): Promise<MyScorecardResponse> => {
    const res = await fetch(`${BASE()}/commission/my-scorecard`, { headers: authHeaders() });
    return parseJsonOrThrow<MyScorecardResponse>(res, 'خطا در دریافت کارنامه شخصی');
};

export const syncCommissionToOrders = async (): Promise<{
    success: boolean;
    total: number;
    imported: number;
    skipped: number;
}> => {
    const res = await fetch(`${BASE()}/commission/sync-to-orders`, {
        method: 'POST',
        headers: authHeaders(),
    });
    return parseJsonOrThrow(res, 'خطا در انتقال معاملات به ثبت سفارش فروش');
};

export const syncOrderToCommission = async (
    orderId: number,
    options?: { periodId?: string; periodName?: string }
): Promise<{
    success: boolean;
    dealId: string;
    periodId: string;
    alreadyExisted: boolean;
    message: string;
}> => {
    const res = await fetch(`${BASE()}/commission/sync-from-order/${encodeURIComponent(String(orderId))}`, {
        method: 'POST',
        headers: authHeaders(),
        body: JSON.stringify(options || {}),
    });
    return parseJsonOrThrow(res, 'خطا در انتقال سفارش تاییدشده به کمیسیون');
};

export const DEFAULT_ACCESS_DENIED: CommissionAccessInfo = {
    tier: 'STAFF',
    roleId: null,
    roleTitle: '',
    canViewAmounts: false,
    canEditFormulas: false,
    canViewAllDeals: false,
    canManageLinks: false,
    canSyncOrders: false,
    linkedNames: [],
    username: '',
    fullName: '',
};
