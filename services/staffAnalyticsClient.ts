import { getApiBaseUrl } from '../utils/runtimeConfig';

export interface StaffCategorySale {
    label: string;
    count: number;
    volume: number;
    grossProfit?: number;
    commission?: number;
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
        byCategory: Record<string, StaffCategorySale>;
        grossProfit?: number;
        dailyProfitLoss?: number;
        commissionTotal?: number;
        avgProfitPerDeal?: number;
    };
    lastActiveAt: string | null;
}

export interface StaffRankingItem {
    username: string;
    fullName: string;
    department: string;
    dealsCount: number;
    salesVolume: number;
    grossProfit?: number;
    commissionTotal?: number;
    avgProfitPerDeal?: number;
}

export interface StaffAnalyticsOverviewResponse {
    generatedAt: string;
    dateFrom: string | null;
    dateTo: string | null;
    canViewProfit: boolean;
    totals: {
        staffCount: number;
        activeStaffCount: number;
        totalCalls: number;
        answeredCalls: number;
        talkMinutes: number;
        totalMeetings: number;
        totalJournals: number;
        totalActivityHours: number;
        totalDeals: number;
        totalOrders: number;
        totalSalesVolume: number;
        totalLeaveCount: number;
        totalGrossProfit?: number;
        totalCommission?: number;
    };
    topPerformers: StaffRankingItem[];
    lowestPerformers: StaffRankingItem[];
    staff: StaffOverviewRow[];
}

export interface StaffTimelineEvent {
    id: string;
    type: 'call' | 'meeting' | 'journal' | 'activity' | 'sale' | 'order' | 'leave' | 'overtime' | 'advance';
    date: string;
    title: string;
    subtitle: string;
    status?: string;
    meta?: string;
}

export interface StaffDetailResponse {
    generatedAt: string;
    dateFrom: string | null;
    dateTo: string | null;
    canViewProfit: boolean;
    profile: {
        username: string;
        fullName: string;
        department: string;
        positionTitle: string;
        mobile: string;
    };
    calls: Array<{
        id: string;
        time: string;
        direction: 'inbound' | 'outbound';
        customerPhone: string;
        durationSec: number;
        answered: boolean;
        cause: string;
    }>;
    meetings: Array<{
        id: string;
        date: string;
        time: string;
        stage: string;
        location: string;
        customerId: number | string | null;
        notes: string;
    }>;
    journals: Array<{
        id: string;
        customerId: number | string | null;
        content: string;
        createdAt: string;
    }>;
    activities: Array<{
        id: string;
        date: string;
        title: string;
        section: string;
        minutes: number;
        status: string;
        description: string;
    }>;
    deals: Array<{
        id: string;
        carModel: string;
        category: string;
        categoryLabel: string;
        buyerName: string;
        dealDate: string;
        salePrice: number;
        paymentStatus: string;
        isShared: boolean;
        grossProfit?: number;
        dailyProfitLoss?: number;
        commissionAmount?: number;
    }>;
    orders: Array<{
        id: string;
        carName: string;
        buyerName: string;
        status: string;
        categoryLabel: string;
        finalPrice: number;
        createdAt: string;
    }>;
    requests: Array<{
        id: string;
        kind: 'leave' | 'overtime' | 'advance';
        kindLabel: string;
        date: string;
        endDate?: string;
        hours?: number;
        amount?: number;
        status: string;
        statusKey: 'approved' | 'rejected' | 'pending';
        reason: string;
    }>;
    timesheets: Array<{
        id: string;
        title: string;
        startDate: string;
        endDate: string;
        summary: Record<string, any>;
    }>;
    timeline: StaffTimelineEvent[];
}

const getAuthHeaders = (): HeadersInit => {
    const token =
        (typeof localStorage !== 'undefined' && localStorage.getItem('authToken')) ||
        (typeof sessionStorage !== 'undefined' && sessionStorage.getItem('authToken')) ||
        '';
    return {
        'Content-Type': 'application/json',
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
    };
};

const parseResponse = async <T,>(res: Response, fallback: string): Promise<T> => {
    const text = await res.text();
    let json: any = {};
    try {
        json = text ? JSON.parse(text) : {};
    } catch {
        json = {};
    }
    if (!res.ok) {
        throw new Error(json?.message || json?.error || fallback);
    }
    return json as T;
};

export async function fetchStaffAnalyticsOverview(params: {
    dateFrom?: string;
    dateTo?: string;
    refresh?: boolean;
}): Promise<StaffAnalyticsOverviewResponse> {
    const base = getApiBaseUrl();
    const qs = new URLSearchParams();
    if (params.dateFrom) qs.set('dateFrom', params.dateFrom);
    if (params.dateTo) qs.set('dateTo', params.dateTo);
    if (params.refresh) qs.set('refresh', '1');
    const url = `${base}/reports/staff-analytics${qs.toString() ? `?${qs.toString()}` : ''}`;
    const res = await fetch(url, { headers: getAuthHeaders() });
    return parseResponse<StaffAnalyticsOverviewResponse>(res, 'خطا در دریافت گزارش عملکرد پرسنل');
}

export async function fetchStaffAnalyticsDetail(
    username: string,
    params: { dateFrom?: string; dateTo?: string }
): Promise<StaffDetailResponse> {
    const base = getApiBaseUrl();
    const qs = new URLSearchParams();
    if (params.dateFrom) qs.set('dateFrom', params.dateFrom);
    if (params.dateTo) qs.set('dateTo', params.dateTo);
    const url = `${base}/reports/staff-analytics/${encodeURIComponent(username)}${
        qs.toString() ? `?${qs.toString()}` : ''
    }`;
    const res = await fetch(url, { headers: getAuthHeaders() });
    return parseResponse<StaffDetailResponse>(res, 'خطا در دریافت جزئیات عملکرد کارمند');
}
