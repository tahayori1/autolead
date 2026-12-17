import { db, type CachedCrmWorkspaceSnapshot } from '../services/db';
import {
    getAllCustomerJournals,
    getCallLogs,
    getCars,
    getConditions,
    getCrmMeetings,
    getReferences,
    getStaffUsers,
    getUsers,
    type Reference,
} from '../services/api';
import type {
    Car,
    CarSaleCondition,
    CrmCallLog,
    CrmMeeting,
    CustomerJournal,
    StaffUser,
    TelephonyCallLog,
    User,
} from '../types';
import {
    diffBySerializedId,
    loadVoipLogsFromCache,
    mergeCallLogsIncremental,
    mergeUsersIncremental,
    type VoipCacheMeta,
} from './reportsCacheStore';

const CRM_WORKSPACE_KEY = 'crm_main';
export const CRM_AUTO_FRESH_MS = 3 * 60 * 1000; // 3 minutes zero-request cache window on revisit
export const CRM_STATIC_TTL_MS = 6 * 60 * 60 * 1000; // 6 hours for cars/conditions/references/staff

export interface CrmWorkspaceCacheLoadResult {
    snapshot: CachedCrmWorkspaceSnapshot | null;
    telephonyByPhone10: Record<string, TelephonyCallLog[]>;
    voipMetaByPhone10: Record<string, VoipCacheMeta>;
}

export interface CrmWorkspaceDeltaSummary {
    mode: 'full' | 'incremental';
    usersAdded: number;
    usersUpdated: number;
    callLogsAdded: number;
    journalsChanged: number;
    meetingsChanged: number;
    skippedStaticRequests: boolean;
    usedLightweightUsersFetch: boolean;
}

export interface CrmIncrementalSyncOptions {
    itemsLimit: number | 'all';
    forceFull?: boolean;
    includeFilterOptions?: boolean;
    includeActivity?: boolean;
    includeMeetings?: boolean;
    includeSurveys?: boolean;
    includeCarsAndConditions?: boolean;
}

export const saveCrmWorkspaceSnapshot = async (snapshot: CachedCrmWorkspaceSnapshot): Promise<void> => {
    try {
        await db.crmSnapshots.put(snapshot);
    } catch (e) {
        console.warn('IndexedDB CRM workspace write failed:', e);
    }
};

export const loadCrmWorkspaceCache = async (): Promise<CrmWorkspaceCacheLoadResult> => {
    try {
        const [crmSnap, reportsSnap, voip] = await Promise.all([
            db.crmSnapshots.get(CRM_WORKSPACE_KEY),
            db.reportSnapshots.get('crm_bundle'),
            loadVoipLogsFromCache(),
        ]);

        let snapshot: CachedCrmWorkspaceSnapshot | null = crmSnap || null;

        // Cross-module warm start: if Reports was already cached and CRM hasn't cached yet,
        // seed CRM workspace immediately from Reports' IndexedDB bundle!
        if (!snapshot && reportsSnap && reportsSnap.users.length > 0) {
            snapshot = {
                key: CRM_WORKSPACE_KEY,
                users: reportsSnap.users,
                cars: reportsSnap.cars || [],
                conditions: reportsSnap.conditions || [],
                references: [],
                staffUsers: reportsSnap.staffUsers || [],
                callLogs: reportsSnap.callLogs || [],
                customerJournals: reportsSnap.customerJournals || [],
                crmMeetings: reportsSnap.meetings || [],
                cachedItemsLimit: 'all',
                hasAllUsers: true,
                updatedAtMs: reportsSnap.updatedAtMs || Date.now(),
                staticSyncedAtMs: reportsSnap.staticSyncedAtMs || 0,
                auxSyncedAtMs: reportsSnap.updatedAtMs || Date.now(),
            };
        }

        return {
            snapshot,
            telephonyByPhone10: voip.telephonyByPhone10,
            voipMetaByPhone10: voip.voipMetaByPhone10,
        };
    } catch (e) {
        console.warn('IndexedDB CRM workspace read failed:', e);
        return {
            snapshot: null,
            telephonyByPhone10: {},
            voipMetaByPhone10: {},
        };
    }
};

export const isCacheCoveringItemsLimit = (
    snapshot: CachedCrmWorkspaceSnapshot | null,
    itemsLimit: number | 'all'
): boolean => {
    if (!snapshot || snapshot.users.length === 0) return false;
    if (snapshot.hasAllUsers) return true;
    if (itemsLimit === 'all') return false;
    return snapshot.users.length >= itemsLimit;
};

export const upsertUsersIntoCrmCache = async (
    existing: CachedCrmWorkspaceSnapshot | null,
    incomingUsers: User[],
    options?: { itemsLimit?: number | 'all'; replaceUsers?: boolean }
): Promise<CachedCrmWorkspaceSnapshot | null> => {
    if (!existing && incomingUsers.length === 0) return null;

    const now = Date.now();
    const base: CachedCrmWorkspaceSnapshot = existing || {
        key: CRM_WORKSPACE_KEY,
        users: [],
        cars: [],
        conditions: [],
        references: [],
        staffUsers: [],
        callLogs: [],
        customerJournals: [],
        crmMeetings: [],
        cachedItemsLimit: options?.itemsLimit ?? 200,
        hasAllUsers: options?.itemsLimit === 'all',
        updatedAtMs: now,
        staticSyncedAtMs: 0,
        auxSyncedAtMs: 0,
    };

    const mergeRes = mergeUsersIncremental(base.users, incomingUsers, Boolean(options?.replaceUsers));
    const nextLimit = options?.itemsLimit ?? base.cachedItemsLimit;
    const nextHasAll = base.hasAllUsers || options?.itemsLimit === 'all';

    const nextSnap: CachedCrmWorkspaceSnapshot = {
        ...base,
        users: mergeRes.merged,
        cachedItemsLimit: nextHasAll ? 'all' : nextLimit,
        hasAllUsers: nextHasAll,
        updatedAtMs: now,
    };

    await saveCrmWorkspaceSnapshot(nextSnap);
    return nextSnap;
};

export const removeUserFromCrmCache = async (
    existing: CachedCrmWorkspaceSnapshot | null,
    userId: number
): Promise<CachedCrmWorkspaceSnapshot | null> => {
    if (!existing) return null;
    const nextSnap: CachedCrmWorkspaceSnapshot = {
        ...existing,
        users: existing.users.filter((u) => Number(u.id) !== Number(userId)),
        updatedAtMs: Date.now(),
    };
    await saveCrmWorkspaceSnapshot(nextSnap);
    return nextSnap;
};

export const patchCrmAuxCache = async (
    existing: CachedCrmWorkspaceSnapshot | null,
    patch: Partial<
        Pick<
            CachedCrmWorkspaceSnapshot,
            'cars' | 'conditions' | 'references' | 'staffUsers' | 'callLogs' | 'customerJournals' | 'crmMeetings'
        >
    >,
    markStaticSynced = false
): Promise<CachedCrmWorkspaceSnapshot | null> => {
    const now = Date.now();
    const base: CachedCrmWorkspaceSnapshot = existing || {
        key: CRM_WORKSPACE_KEY,
        users: [],
        cars: [],
        conditions: [],
        references: [],
        staffUsers: [],
        callLogs: [],
        customerJournals: [],
        crmMeetings: [],
        cachedItemsLimit: 200,
        hasAllUsers: false,
        updatedAtMs: 0,
        staticSyncedAtMs: 0,
        auxSyncedAtMs: now,
    };

    const nextSnap: CachedCrmWorkspaceSnapshot = {
        ...base,
        ...patch,
        staticSyncedAtMs: markStaticSynced ? now : base.staticSyncedAtMs,
        auxSyncedAtMs: now,
    };

    await saveCrmWorkspaceSnapshot(nextSnap);
    return nextSnap;
};

export const syncCrmWorkspaceIncremental = async (
    existing: CachedCrmWorkspaceSnapshot | null,
    options: CrmIncrementalSyncOptions
): Promise<{ snapshot: CachedCrmWorkspaceSnapshot; delta: CrmWorkspaceDeltaSummary }> => {
    const now = Date.now();
    const forceFull = Boolean(options.forceFull);
    const isColdStart = !existing || existing.users.length === 0;
    const coveredLimit = isCacheCoveringItemsLimit(existing, options.itemsLimit);
    const needFullScopeUsers = forceFull || isColdStart || !coveredLimit;

    const isStaticExpired = !existing || now - (existing.staticSyncedAtMs || 0) > CRM_STATIC_TTL_MS;
    const fetchStatic = forceFull || isStaticExpired;

    const needRefs = Boolean(options.includeFilterOptions && (fetchStatic || existing!.references.length === 0));
    const needStaff = Boolean(options.includeFilterOptions && (fetchStatic || existing!.staffUsers.length === 0));
    const needCars = Boolean(options.includeCarsAndConditions && (fetchStatic || existing!.cars.length === 0));
    const needConditions = Boolean(options.includeCarsAndConditions && (fetchStatic || existing!.conditions.length === 0));

    const needCalls = Boolean(options.includeActivity || (existing && existing.callLogs.length > 0));
    const needJournals = Boolean(
        options.includeSurveys || options.includeActivity || options.includeMeetings || !existing || existing.customerJournals.length > 0
    );
    const needMeetings = Boolean(options.includeMeetings || (existing && existing.crmMeetings.length > 0));

    const [
        usersRes,
        refsRes,
        staffRes,
        carsRes,
        conditionsRes,
        callsRes,
        journalsRes,
        meetingsRes,
    ] = await Promise.all([
        needFullScopeUsers
            ? getUsers({ items: options.itemsLimit })
            : getUsers({ items: 50 }), // Lightweight delta fetch: latest 50 leads instead of 200-2000/all!
        needRefs ? getReferences().catch(() => existing?.references || []) : Promise.resolve(existing?.references || []),
        needStaff ? getStaffUsers().catch(() => existing?.staffUsers || []) : Promise.resolve(existing?.staffUsers || []),
        needCars ? getCars().catch(() => existing?.cars || []) : Promise.resolve(existing?.cars || []),
        needConditions ? getConditions().catch(() => existing?.conditions || []) : Promise.resolve(existing?.conditions || []),
        needCalls ? getCallLogs().catch(() => existing?.callLogs || []) : Promise.resolve(existing?.callLogs || []),
        needJournals ? getAllCustomerJournals().catch(() => existing?.customerJournals || []) : Promise.resolve(existing?.customerJournals || []),
        needMeetings ? getCrmMeetings().catch(() => existing?.crmMeetings || []) : Promise.resolve(existing?.crmMeetings || []),
    ]);

    let finalUsersRes = usersRes;
    let replaceMissing = forceFull && options.itemsLimit === 'all';

    // Safety net: if lightweight 50-row fetch shows ALL 50 leads are new/modified,
    // reconcile full requested limit once so no gap is left.
    if (!needFullScopeUsers && existing && usersRes.length >= 50) {
        const probe = mergeUsersIncremental(existing.users, usersRes, false);
        if (probe.added + probe.updated >= 50) {
            finalUsersRes = await getUsers({ items: options.itemsLimit });
        }
    }

    if (forceFull && !coveredLimit) {
        replaceMissing = true;
    }

    const usersMerge = mergeUsersIncremental(existing?.users || [], finalUsersRes, replaceMissing);
    const callLogsMerge = needCalls
        ? mergeCallLogsIncremental(existing?.callLogs || [], callsRes as CrmCallLog[])
        : { merged: existing?.callLogs || [], added: 0 };
    const journalsDiff = needJournals
        ? diffBySerializedId<CustomerJournal>(existing?.customerJournals || [], journalsRes as CustomerJournal[])
        : { merged: existing?.customerJournals || [], changedCount: 0 };
    const meetingsDiff = needMeetings
        ? diffBySerializedId<CrmMeeting>(existing?.crmMeetings || [], meetingsRes as CrmMeeting[])
        : { merged: existing?.crmMeetings || [], changedCount: 0 };

    const didFetchAnyStatic = needRefs || needStaff || needCars || needConditions;
    const hasAll = Boolean(existing?.hasAllUsers || options.itemsLimit === 'all');

    const snapshot: CachedCrmWorkspaceSnapshot = {
        key: CRM_WORKSPACE_KEY,
        users: usersMerge.merged,
        cars: carsRes as Car[],
        conditions: conditionsRes as CarSaleCondition[],
        references: refsRes as Reference[],
        staffUsers: staffRes as StaffUser[],
        callLogs: callLogsMerge.merged,
        customerJournals: journalsDiff.merged,
        crmMeetings: meetingsDiff.merged,
        cachedItemsLimit: hasAll ? 'all' : options.itemsLimit,
        hasAllUsers: hasAll,
        updatedAtMs: now,
        staticSyncedAtMs: didFetchAnyStatic ? now : existing?.staticSyncedAtMs || 0,
        auxSyncedAtMs: needCalls || needJournals || needMeetings ? now : existing?.auxSyncedAtMs || now,
    };

    await saveCrmWorkspaceSnapshot(snapshot);

    return {
        snapshot,
        delta: {
            mode: needFullScopeUsers ? 'full' : 'incremental',
            usersAdded: usersMerge.added,
            usersUpdated: usersMerge.updated,
            callLogsAdded: callLogsMerge.added,
            journalsChanged: journalsDiff.changedCount,
            meetingsChanged: meetingsDiff.changedCount,
            skippedStaticRequests: !didFetchAnyStatic,
            usedLightweightUsersFetch: !needFullScopeUsers,
        },
    };
};

export const clearCrmWorkspaceCache = async (): Promise<void> => {
    try {
        await Promise.all([db.crmSnapshots.clear(), db.voipPhoneLogs.clear()]);
    } catch (e) {
        console.warn('IndexedDB CRM cache clear failed:', e);
    }
};
