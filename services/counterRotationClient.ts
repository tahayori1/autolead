import { getApiBaseUrl } from '../utils/runtimeConfig';

export type RotationMode = 'FAIR_WEIGHTED_LOTTERY' | 'STRICT_ROUND_ROBIN' | 'PURE_LOTTERY';

export interface CounterStation {
    id: string;
    title: string;
    customerLevel: string;
    description: string;
    capacity: number;
    priorityWeight: number;
    dailyCapacity: Record<string, number>;
    sortOrder: number;
    isActive: boolean;
    colorKey: string;
}

export interface CounterSettings {
    mode: RotationMode;
    activeDays: number[];
    participants: string[];
    noConsecutiveRepeat: boolean;
    useHistoricalBalance: boolean;
}

export interface DayStationAssignment {
    date: string;
    dayIndex: number;
    dayLabel: string;
    slots: Record<string, string[]>;
}

export interface MemberStatRow {
    username: string;
    fullName: string;
    totalShifts: number;
    weightedScore: number;
    byStation: Record<string, number>;
}

export interface CounterDraw {
    id: string;
    title: string;
    startDate: string;
    endDate: string;
    mode: RotationMode;
    settingsSnapshot: CounterSettings;
    stationsSnapshot: CounterStation[];
    assignments: DayStationAssignment[];
    stats: MemberStatRow[];
    fairnessScore: number;
    drawCode: string;
    status: string;
    createdBy: string;
    createdByName: string;
    createdAt: string;
}

export interface CounterStaffMember {
    username: string;
    fullName: string;
    isAdmin: boolean;
}

export interface CounterOverviewResponse {
    todayIso: string;
    canManage: boolean;
    stations: CounterStation[];
    settings: CounterSettings;
    staff: CounterStaffMember[];
    activeDraw: CounterDraw | null;
    todayAssignment: DayStationAssignment | null;
    draws: CounterDraw[];
    cumulativeStats: MemberStatRow[];
    cumulativeFairnessScore: number;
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

export async function fetchCounterOverview(): Promise<CounterOverviewResponse> {
    const res = await fetch(`${getApiBaseUrl()}/counter-rotation/overview`, {
        headers: getAuthHeaders(),
    });
    return parseResponse<CounterOverviewResponse>(res, 'خطا در دریافت اطلاعات نوبت‌دهی کانتر');
}

export async function saveCounterStations(
    stations: CounterStation[]
): Promise<{ success: boolean; stations: CounterStation[] }> {
    const res = await fetch(`${getApiBaseUrl()}/counter-rotation/stations`, {
        method: 'PUT',
        headers: getAuthHeaders(),
        body: JSON.stringify({ stations }),
    });
    return parseResponse(res, 'خطا در ذخیره محل‌های کانتر');
}

export async function saveCounterSettings(
    settings: CounterSettings
): Promise<{ success: boolean; settings: CounterSettings }> {
    const res = await fetch(`${getApiBaseUrl()}/counter-rotation/settings`, {
        method: 'PUT',
        headers: getAuthHeaders(),
        body: JSON.stringify(settings),
    });
    return parseResponse(res, 'خطا در ذخیره تنظیمات چرخش');
}

export async function runCounterDraw(payload: {
    title?: string;
    startDate: string;
    daysCount: number;
    mode?: RotationMode;
    activeDays?: number[];
    participants?: string[];
    noConsecutiveRepeat?: boolean;
    useHistoricalBalance?: boolean;
}): Promise<{ success: boolean; draw: CounterDraw }> {
    const res = await fetch(`${getApiBaseUrl()}/counter-rotation/draw`, {
        method: 'POST',
        headers: getAuthHeaders(),
        body: JSON.stringify(payload),
    });
    return parseResponse(res, 'خطا در اجرای قرعه‌کشی');
}

export async function swapCounterSlot(
    drawId: string,
    payload: {
        date: string;
        fromStationId: string;
        toStationId: string;
        username: string;
        swapWithUsername?: string;
    }
): Promise<{ success: boolean; draw: CounterDraw }> {
    const res = await fetch(
        `${getApiBaseUrl()}/counter-rotation/draws/${encodeURIComponent(drawId)}/swap`,
        {
            method: 'PUT',
            headers: getAuthHeaders(),
            body: JSON.stringify(payload),
        }
    );
    return parseResponse(res, 'خطا در جابجایی نوبت');
}

export async function deleteCounterDraw(drawId: string): Promise<{ success: boolean }> {
    const res = await fetch(
        `${getApiBaseUrl()}/counter-rotation/draws/${encodeURIComponent(drawId)}`,
        {
            method: 'DELETE',
            headers: getAuthHeaders(),
        }
    );
    return parseResponse(res, 'خطا در حذف برنامه');
}
