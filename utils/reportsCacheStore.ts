import { db, type CachedReportsCrmSnapshot, type CachedVoipPhoneEntry } from '../services/db';
import {
    adCampaignsService,
    carOrdersService,
    getAllSurveyJournals,
    getCallLogs,
    getCars,
    getConditions,
    getCrmMeetings,
    getStaffUsers,
    getUsers,
} from '../services/api';
import type {
    AdCampaign,
    Car,
    CarOrder,
    CarSaleCondition,
    CrmCallLog,
    CrmMeeting,
    CustomerJournal,
    StaffUser,
    TelephonyCallLog,
    User,
} from '../types';
import { normalizePhone10, parseFlexibleDateMs } from './customerCallAnalytics';

const CRM_SNAPSHOT_KEY = 'crm_bundle';
const STATIC_CACHE_TTL_MS = 6 * 60 * 60 * 1000; // 6 hours for cars/conditions/staff/campaigns
const FULL_USERS_TTL_MS = 24 * 60 * 60 * 1000; // 24 hours between full users reconciliations
export const REPORT_AUTO_FRESH_MS = 15 * 60 * 1000; // 15 minutes zero-request cache window on revisit

export interface VoipCacheMeta {
    latestCallMs: number;
    updatedAtMs: number;
}

export interface ReportsCacheLoadResult {
    crmSnapshot: CachedReportsCrmSnapshot | null;
    telephonyByPhone10: Record<string, TelephonyCallLog[]>;
    voipMetaByPhone10: Record<string, VoipCacheMeta>;
}

export interface CrmSyncDeltaSummary {
    mode: 'full' | 'incremental';
    usersAdded: number;
    usersUpdated: number;
    callLogsAdded: number;
    ordersChanged: number;
    meetingsChanged: number;
    journalsChanged: number;
    skippedStaticRequests: boolean;
    usedLightweightUsersFetch: boolean;
}

// --- Deterministic Fingerprints & Incremental Merge Helpers ---

export const getUserFingerprint = (u: User): string =>
    [
        u.id,
        u.FullName || '',
        u.Number || '',
        u.CarModel || '',
        u.leadStatus || '',
        u.crmPerson || '',
        u.crmIsSend ?? '',
        u.lastEditedBy || '',
        u.updatedAt || '',
        u.RegisterTime || '',
        u.Decription || '',
        u.LastAction || '',
        u.reference || '',
        u.total_calls ?? '',
        u.successful_calls ?? '',
    ].join('|');

const getCallLogKey = (c: CrmCallLog): string => {
    if (c.id) return String(c.id);
    return `${normalizePhone10(c.customerNumber)}_${c.timestamp || ''}_${c.callType || ''}_${c.agentName || ''}_${c.duration ?? 0}`;
};

const getTelephonyLegKey = (l: TelephonyCallLog): string => {
    if (l.id) return `id:${l.id}`;
    if (l.cid) return `cid:${l.cid}_${l.direction || ''}_${l.destination || ''}`;
    return `sig:${l.callTime || l.created_at || ''}_${l.operator || ''}_${l.destination || ''}_${l.callDuration ?? 0}_${l.direction || ''}`;
};

const getVoipLatestMs = (logs: TelephonyCallLog[]): number => {
    let maxMs = 0;
    for (const leg of logs) {
        const ms = parseFlexibleDateMs(leg.callTime || leg.created_at) ?? 0;
        if (ms > maxMs) maxMs = ms;
    }
    return maxMs;
};

export const mergeUsersIncremental = (
    existing: User[],
    incoming: User[],
    replaceMissing: boolean
): { merged: User[]; added: number; updated: number } => {
    if (replaceMissing || existing.length === 0) {
        const prevMap = new Map<string, string>();
        existing.forEach((u) => prevMap.set(String(u.id), getUserFingerprint(u)));
        let added = 0;
        let updated = 0;
        incoming.forEach((u) => {
            const key = String(u.id);
            const prevFp = prevMap.get(key);
            if (!prevFp) added++;
            else if (prevFp !== getUserFingerprint(u)) updated++;
        });
        return { merged: incoming, added, updated };
    }

    const map = new Map<string, { item: User; fp: string }>();
    existing.forEach((u) => map.set(String(u.id), { item: u, fp: getUserFingerprint(u) }));

    let added = 0;
    let updated = 0;
    incoming.forEach((u) => {
        const key = String(u.id);
        const fp = getUserFingerprint(u);
        const prev = map.get(key);
        if (!prev) {
            added++;
            map.set(key, { item: u, fp });
        } else if (prev.fp !== fp) {
            updated++;
            map.set(key, { item: u, fp });
        }
    });

    return {
        merged: Array.from(map.values()).map((v) => v.item),
        added,
        updated,
    };
};

export const mergeCallLogsIncremental = (
    existing: CrmCallLog[],
    incoming: CrmCallLog[]
): { merged: CrmCallLog[]; added: number } => {
    if (existing.length === 0) {
        return { merged: incoming, added: incoming.length };
    }
    const map = new Map<string, CrmCallLog>();
    existing.forEach((c) => map.set(getCallLogKey(c), c));

    let added = 0;
    incoming.forEach((c) => {
        const key = getCallLogKey(c);
        if (!map.has(key)) added++;
        map.set(key, c);
    });

    return { merged: Array.from(map.values()), added };
};

export const diffBySerializedId = <T extends { id?: string | number }>(
    prev: T[],
    next: T[]
): { merged: T[]; changedCount: number } => {
    if (prev.length === 0) return { merged: next, changedCount: next.length };
    const prevMap = new Map<string, string>();
    prev.forEach((item, idx) => {
        const key = item.id !== undefined ? String(item.id) : `idx_${idx}`;
        prevMap.set(key, JSON.stringify(item));
    });

    let changedCount = 0;
    next.forEach((item, idx) => {
        const key = item.id !== undefined ? String(item.id) : `idx_${idx}`;
        const prevJson = prevMap.get(key);
        if (!prevJson || prevJson !== JSON.stringify(item)) {
            changedCount++;
        }
    });

    return { merged: next, changedCount };
};

export const loadVoipLogsFromCache = async (): Promise<{
    telephonyByPhone10: Record<string, TelephonyCallLog[]>;
    voipMetaByPhone10: Record<string, VoipCacheMeta>;
}> => {
    try {
        const voipRows = await db.voipPhoneLogs.toArray();
        const telephonyByPhone10: Record<string, TelephonyCallLog[]> = {};
        const voipMetaByPhone10: Record<string, VoipCacheMeta> = {};

        for (const row of voipRows) {
            if (!row.phone10) continue;
            telephonyByPhone10[row.phone10] = Array.isArray(row.logs) ? row.logs : [];
            voipMetaByPhone10[row.phone10] = {
                latestCallMs: row.latestCallMs || 0,
                updatedAtMs: row.updatedAtMs || 0,
            };
        }
        return { telephonyByPhone10, voipMetaByPhone10 };
    } catch (e) {
        console.warn('IndexedDB VoIP cache read failed:', e);
        return { telephonyByPhone10: {}, voipMetaByPhone10: {} };
    }
};

// --- IndexedDB Persistence Operations ---

export const loadReportsCache = async (): Promise<ReportsCacheLoadResult> => {
    try {
        const [snapshot, voipRows] = await Promise.all([
            db.reportSnapshots.get(CRM_SNAPSHOT_KEY),
            db.voipPhoneLogs.toArray(),
        ]);

        const telephonyByPhone10: Record<string, TelephonyCallLog[]> = {};
        const voipMetaByPhone10: Record<string, VoipCacheMeta> = {};

        for (const row of voipRows) {
            if (!row.phone10) continue;
            telephonyByPhone10[row.phone10] = Array.isArray(row.logs) ? row.logs : [];
            voipMetaByPhone10[row.phone10] = {
                latestCallMs: row.latestCallMs || 0,
                updatedAtMs: row.updatedAtMs || 0,
            };
        }

        return {
            crmSnapshot: snapshot || null,
            telephonyByPhone10,
            voipMetaByPhone10,
        };
    } catch (e) {
        console.warn('IndexedDB reports cache read failed:', e);
        return {
            crmSnapshot: null,
            telephonyByPhone10: {},
            voipMetaByPhone10: {},
        };
    }
};

export const saveReportsCrmSnapshot = async (snapshot: CachedReportsCrmSnapshot): Promise<void> => {
    try {
        await db.reportSnapshots.put(snapshot);
    } catch (e) {
        console.warn('IndexedDB CRM snapshot write failed:', e);
    }
};

export const mergeAndSaveVoipBatch = async (
    currentMap: Record<string, TelephonyCallLog[]>,
    incomingEntries: Array<{ phone10: string; rawPhone: string; logs: TelephonyCallLog[] }>
): Promise<{
    updatedMap: Record<string, TelephonyCallLog[]>;
    updatedMeta: Record<string, VoipCacheMeta>;
    newLegsAdded: number;
}> => {
    const now = Date.now();
    const dbRowsToPut: CachedVoipPhoneEntry[] = [];
    const updatedMap: Record<string, TelephonyCallLog[]> = {};
    const updatedMeta: Record<string, VoipCacheMeta> = {};
    let newLegsAdded = 0;

    for (const entry of incomingEntries) {
        const { phone10, rawPhone, logs } = entry;
        if (!phone10) continue;

        const existingLogs = currentMap[phone10] || [];
        const legMap = new Map<string, TelephonyCallLog>();

        existingLogs.forEach((leg) => legMap.set(getTelephonyLegKey(leg), leg));
        logs.forEach((leg) => {
            const k = getTelephonyLegKey(leg);
            if (!legMap.has(k)) {
                newLegsAdded++;
            }
            legMap.set(k, leg);
        });

        const mergedLogs = Array.from(legMap.values());
        const latestCallMs = getVoipLatestMs(mergedLogs);

        updatedMap[phone10] = mergedLogs;
        updatedMeta[phone10] = { latestCallMs, updatedAtMs: now };

        dbRowsToPut.push({
            phone10,
            rawPhone,
            logs: mergedLogs,
            latestCallMs,
            updatedAtMs: now,
        });
    }

    if (dbRowsToPut.length > 0) {
        try {
            await db.voipPhoneLogs.bulkPut(dbRowsToPut);
        } catch (e) {
            console.warn('IndexedDB VoIP batch write failed:', e);
        }
    }

    return { updatedMap, updatedMeta, newLegsAdded };
};

export const selectDeltaVoipUsers = (
    voipScopeUsers: User[],
    voipMetaByPhone10: Record<string, VoipCacheMeta>,
    options: {
        mode: 'delta' | 'next_batch' | 'all_missing';
        batchSize?: number;
        staleMs?: number;
    }
): User[] => {
    const batchSize = options.batchSize ?? 50;
    const staleMs = options.staleMs ?? 2 * 60 * 60 * 1000;
    const now = Date.now();

    if (options.mode === 'all_missing') {
        return voipScopeUsers.filter((u) => {
            const p10 = normalizePhone10(u.Number);
            return Boolean(p10 && !voipMetaByPhone10[p10]);
        });
    }

    // 1. Prioritize customers with CRM activity newer than their VoIP cache timestamp
    const changedSinceVoipSync: User[] = [];
    const unloaded: User[] = [];
    const staleLoaded: Array<{ user: User; updatedAtMs: number }> = [];

    for (const u of voipScopeUsers) {
        const p10 = normalizePhone10(u.Number);
        if (!p10) continue;
        const meta = voipMetaByPhone10[p10];
        if (!meta) {
            unloaded.push(u);
            continue;
        }
        const crmActivityMs = parseFlexibleDateMs(u.updatedAt || u.RegisterTime || u.createdAt) ?? 0;
        if (crmActivityMs > meta.updatedAtMs) {
            changedSinceVoipSync.push(u);
        } else if (now - meta.updatedAtMs > staleMs) {
            staleLoaded.push({ user: u, updatedAtMs: meta.updatedAtMs });
        }
    }

    if (options.mode === 'next_batch') {
        if (unloaded.length > 0) return unloaded.slice(0, batchSize);
        if (changedSinceVoipSync.length > 0) return changedSinceVoipSync.slice(0, batchSize);
        staleLoaded.sort((a, b) => a.updatedAtMs - b.updatedAtMs);
        return staleLoaded.slice(0, batchSize).map((x) => x.user);
    }

    // mode === 'delta' (Incremental Sync): ONLY re-fetch customers whose CRM record changed,
    // plus optionally up to 15 newest unloaded/stale customers without touching unchanged cache!
    const combined = [
        ...changedSinceVoipSync,
        ...unloaded.slice(0, Math.max(0, 15 - changedSinceVoipSync.length)),
    ];
    if (combined.length > 0) {
        return combined.slice(0, batchSize);
    }
    staleLoaded.sort((a, b) => a.updatedAtMs - b.updatedAtMs);
    return staleLoaded.slice(0, 15).map((x) => x.user);
};

export const syncReportsCrmIncremental = async (
    existing: CachedReportsCrmSnapshot | null,
    forceFull: boolean = false
): Promise<{ snapshot: CachedReportsCrmSnapshot; delta: CrmSyncDeltaSummary }> => {
    const now = Date.now();
    const isColdStart = !existing || existing.users.length === 0;
    const isFullUsersExpired = !existing || now - (existing.fullUsersSyncedAtMs || 0) > FULL_USERS_TTL_MS;
    const needFullUsers = forceFull || isColdStart || isFullUsersExpired;
    const needStaticTables =
        forceFull || !existing || now - (existing.staticSyncedAtMs || 0) > STATIC_CACHE_TTL_MS;

    // Fetch dynamic endpoints + optionally lightweight recent-50 users instead of items=all
    const [
        usersRes,
        ordersRes,
        logsRes,
        meetingsRes,
        journalsRes,
        carsRes,
        conditionsRes,
        staffRes,
        campaignsRes,
    ] = await Promise.all([
        needFullUsers ? getUsers({ items: 'all' }) : getUsers(), // Default returns latest 50!
        carOrdersService.getAll(),
        getCallLogs().catch(() => [] as CrmCallLog[]),
        getCrmMeetings().catch(() => [] as CrmMeeting[]),
        getAllSurveyJournals(forceFull).then((r) => r.surveys).catch(() => [] as CustomerJournal[]),
        needStaticTables ? getCars() : Promise.resolve(existing!.cars),
        needStaticTables ? getConditions().catch(() => []) : Promise.resolve(existing!.conditions),
        needStaticTables ? getStaffUsers().catch(() => []) : Promise.resolve(existing!.staffUsers),
        needStaticTables ? adCampaignsService.getAll().catch(() => [] as AdCampaign[]) : Promise.resolve(existing!.campaigns),
    ]);

    let finalUsersRes = usersRes;
    let usedFullUsers = needFullUsers;

    // Safety net: if lightweight 50-row fetch shows ALL 50 leads are new/modified,
    // >50 leads may have changed since last sync — reconcile with items=all once.
    if (!needFullUsers && existing && usersRes.length >= 50) {
        const probe = mergeUsersIncremental(existing.users, usersRes, false);
        if (probe.added + probe.updated >= 50) {
            finalUsersRes = await getUsers({ items: 'all' });
            usedFullUsers = true;
        }
    }

    const usersMerge = mergeUsersIncremental(existing?.users || [], finalUsersRes, usedFullUsers);
    const callLogsMerge = mergeCallLogsIncremental(existing?.callLogs || [], logsRes);
    const ordersDiff = diffBySerializedId<CarOrder>(existing?.orders || [], ordersRes);
    const meetingsDiff = diffBySerializedId<CrmMeeting>(existing?.meetings || [], meetingsRes);
    const journalsDiff = diffBySerializedId<CustomerJournal>(existing?.customerJournals || [], journalsRes);

    const snapshot: CachedReportsCrmSnapshot = {
        key: CRM_SNAPSHOT_KEY,
        users: usersMerge.merged,
        cars: carsRes as Car[],
        conditions: conditionsRes as CarSaleCondition[],
        orders: ordersDiff.merged,
        callLogs: callLogsMerge.merged,
        meetings: meetingsDiff.merged,
        staffUsers: staffRes as StaffUser[],
        customerJournals: journalsDiff.merged,
        campaigns: Array.isArray(campaignsRes) ? (campaignsRes as AdCampaign[]) : [],
        updatedAtMs: now,
        staticSyncedAtMs: needStaticTables ? now : existing!.staticSyncedAtMs,
        fullUsersSyncedAtMs: usedFullUsers ? now : existing!.fullUsersSyncedAtMs,
    };

    await saveReportsCrmSnapshot(snapshot);

    return {
        snapshot,
        delta: {
            mode: usedFullUsers && needStaticTables ? 'full' : 'incremental',
            usersAdded: usersMerge.added,
            usersUpdated: usersMerge.updated,
            callLogsAdded: callLogsMerge.added,
            ordersChanged: ordersDiff.changedCount,
            meetingsChanged: meetingsDiff.changedCount,
            journalsChanged: journalsDiff.changedCount,
            skippedStaticRequests: !needStaticTables,
            usedLightweightUsersFetch: !usedFullUsers,
        },
    };
};

export const clearReportsCache = async (): Promise<void> => {
    try {
        await Promise.all([db.reportSnapshots.clear(), db.voipPhoneLogs.clear()]);
    } catch (e) {
        console.warn('Failed to clear IndexedDB reports cache:', e);
    }
};
