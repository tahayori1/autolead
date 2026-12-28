import { db } from '../services/db';
import { getCallLogs, getCallScores } from '../services/api';
import { syncSingleItemToMysql } from '../services/mysqlAppStoreClient';
import type {
    ActivityLogEntry,
    ActivityProject,
    CallScoreItem,
    CrmCallLog,
    OrgChartNode,
    StaffUser,
    TelephonyCallLog,
} from '../types';
import {
    extractResponderIdentifier,
    groupTelephonyCallsByCid,
    normalizePhoneDigits,
    parseFlexibleDateMs,
    resolveTelephonyResponderName,
} from './customerCallAnalytics';
import {
    IRAN_STANDARD_DAILY_6DAY_MINUTES,
    getIranWeekDays,
    getOffsetJalali,
    getTodayJalali,
    toEnDigits,
} from './orgAndActivityStore';

declare const moment: any;

const VOIP_SYNC_SETTINGS_KEY = 'autolead_voip_activity_sync_settings_v1';

export interface VoipActivitySyncSettings {
    enabled: boolean;
    wrapUpSecondsPerCall: number;
    fallbackMinutesPerScoredCall: number;
}

export const DEFAULT_VOIP_SYNC_SETTINGS: VoipActivitySyncSettings = {
    enabled: true,
    wrapUpSecondsPerCall: 30,
    fallbackMinutesPerScoredCall: 3,
};

export const getVoipSyncSettings = (): VoipActivitySyncSettings => {
    try {
        const raw = localStorage.getItem(VOIP_SYNC_SETTINGS_KEY);
        if (!raw) return DEFAULT_VOIP_SYNC_SETTINGS;
        const parsed = JSON.parse(raw);
        return {
            enabled: parsed.enabled !== false,
            wrapUpSecondsPerCall: Math.max(0, Number(parsed.wrapUpSecondsPerCall ?? 30)),
            fallbackMinutesPerScoredCall: Math.max(1, Number(parsed.fallbackMinutesPerScoredCall ?? 3)),
        };
    } catch {
        return DEFAULT_VOIP_SYNC_SETTINGS;
    }
};

export const saveVoipSyncSettings = (settings: VoipActivitySyncSettings): void => {
    try {
        localStorage.setItem(VOIP_SYNC_SETTINGS_KEY, JSON.stringify(settings));
        syncSingleItemToMysql('crm_voip_sync_settings', { id: 'default', ...settings });
    } catch {
        // ignore storage errors
    }
};

export interface VoipDayBucket {
    username: string;
    dateJalali: string;
    detailedCallCount: number;
    detailedTalkSeconds: number;
    scoredCallCount: number;
    effectiveCallCount: number;
    effectiveMinutes: number;
    hasDetailedLogs: boolean;
}

export interface StaffVoipSummary {
    username: string;
    todayCalls: number;
    todayMinutes: number;
    todayTalkSeconds: number;
    yesterdayCalls: number;
    weekCalls: number;
    weekMinutes: number;
    scoreWeekCalls: number;
}

export interface VoipSyncResult {
    nextLogs: ActivityLogEntry[];
    summaryByUsername: Record<string, StaffVoipSummary>;
    totalCallsToday: number;
    totalCallsWeek: number;
    totalMinutesWeek: number;
    syncedDaysCount: number;
    usedLiveScores: boolean;
    usedDetailedCache: boolean;
    syncedAtIso: string;
}

const formatMsToJalaliDate = (ms: number | null): string | null => {
    if (!ms || !Number.isFinite(ms)) return null;
    try {
        if (typeof moment !== 'undefined') {
            return toEnDigits(moment(ms).locale('fa').format('jYYYY/jMM/jDD'));
        }
    } catch {
        // fallback below
    }
    const d = new Date(ms);
    if (Number.isNaN(d.getTime())) return null;
    return `${d.getFullYear()}/${String(d.getMonth() + 1).padStart(2, '0')}/${String(d.getDate()).padStart(2, '0')}`;
};

/**
 * Matches any raw VOIP responder identifier (phone number, extension, agent_name, fullName, username)
 * cleanly to a canonical StaffUser / OrgChartNode username.
 */
const createStaffMatcher = (staffUsers: StaffUser[], orgNodes: OrgChartNode[]) => {
    const byUsernameLower = new Map<string, string>();
    const byFullNameClean = new Map<string, string>();
    const byMobile10 = new Map<string, string>();

    const register = (username?: string, fullName?: string | null, mobile?: string | null) => {
        if (!username) return;
        const uname = username.trim();
        byUsernameLower.set(uname.toLowerCase(), uname);
        if (fullName && fullName.trim()) {
            byFullNameClean.set(fullName.trim().replace(/\s+/g, ' ').toLowerCase(), uname);
        }
        const digits = normalizePhoneDigits(mobile);
        if (digits.length >= 7) {
            const last10 = digits.length >= 10 ? digits.slice(-10) : digits;
            byMobile10.set(last10, uname);
            byMobile10.set(digits, uname);
        }
    };

    orgNodes.forEach((n) => register(n.username, n.fullName, n.mobile));
    staffUsers.forEach((s) => register(s.username, s.fullName || s.full_name, s.mobile));

    return (rawIdentifier?: string | null): string | null => {
        const raw = (rawIdentifier || '').toString().trim();
        if (!raw || raw === '-' || raw === 'ALL_AGENTS') return null;

        const lowerRaw = toEnDigits(raw).toLowerCase().trim();
        if (byUsernameLower.has(lowerRaw)) {
            return byUsernameLower.get(lowerRaw)!;
        }

        const cleanFull = lowerRaw.replace(/\s+/g, ' ');
        if (byFullNameClean.has(cleanFull)) {
            return byFullNameClean.get(cleanFull)!;
        }

        const digits = normalizePhoneDigits(raw);
        if (digits.length >= 7) {
            const last10 = digits.length >= 10 ? digits.slice(-10) : digits;
            if (byMobile10.has(last10)) return byMobile10.get(last10)!;
            if (byMobile10.has(digits)) return byMobile10.get(digits)!;
        }

        // Resolve via aliases + static PBX dictionary + StaffUser matching
        const resolved = resolveTelephonyResponderName(raw, staffUsers);
        if (resolved.isNameResolved && resolved.name) {
            const resolvedClean = resolved.name.trim().replace(/\s+/g, ' ').toLowerCase();
            if (byFullNameClean.has(resolvedClean)) {
                return byFullNameClean.get(resolvedClean)!;
            }
            if (byUsernameLower.has(resolvedClean)) {
                return byUsernameLower.get(resolvedClean)!;
            }
            // Fuzzy prefix/contains match if full name matches partial alias
            for (const [fName, uName] of byFullNameClean.entries()) {
                if (fName.includes(resolvedClean) || resolvedClean.includes(fName)) {
                    return uName;
                }
            }
        }

        return null;
    };
};

export interface SyncVoipParams {
    existingLogs: ActivityLogEntry[];
    staffUsers: StaffUser[];
    orgNodes: OrgChartNode[];
    personnel: {
        username: string;
        fullName: string;
        positionTitle: string;
        department: string;
    }[];
    projects: ActivityProject[];
    settings: VoipActivitySyncSettings;
    forceFetchLive?: boolean;
}

export const syncVoipActivitiesIntoLogs = async (params: SyncVoipParams): Promise<VoipSyncResult> => {
    const {
        existingLogs,
        staffUsers,
        orgNodes,
        personnel,
        projects,
        settings,
        forceFetchLive = false,
    } = params;

    const todayJalali = getTodayJalali();
    const yesterdayJalali = getOffsetJalali(-1);
    const currentWeekSet = new Set(getIranWeekDays(todayJalali).map((d) => d.dateJalali));
    const matchUsername = createStaffMatcher(staffUsers, orgNodes);

    // Load all VOIP sources in parallel (IndexedDB cached telephony logs + CRM call logs + live Call Scores)
    const [cachedPhoneEntriesRes, crmSnapRes, reportSnapRes, callScoresRes, liveCallLogsRes] = await Promise.allSettled([
        db.voipPhoneLogs.toArray(),
        db.crmSnapshots.get('crm_main'),
        db.reportSnapshots.get('crm_bundle'),
        getCallScores(),
        forceFetchLive ? getCallLogs() : Promise.resolve([] as CrmCallLog[]),
    ]);

    const phoneEntries = cachedPhoneEntriesRes.status === 'fulfilled' ? cachedPhoneEntriesRes.value : [];
    const crmCallLogsA = crmSnapRes.status === 'fulfilled' && crmSnapRes.value?.callLogs ? crmSnapRes.value.callLogs : [];
    const crmCallLogsB = reportSnapRes.status === 'fulfilled' && reportSnapRes.value?.callLogs ? reportSnapRes.value.callLogs : [];
    const crmCallLogsLive = liveCallLogsRes.status === 'fulfilled' ? liveCallLogsRes.value : [];
    const callScores: CallScoreItem[] = callScoresRes.status === 'fulfilled' && Array.isArray(callScoresRes.value) ? callScoresRes.value : [];

    // Aggregate detailed calls per (usernameLower|dateJalali)
    const buckets = new Map<string, VoipDayBucket>();
    const detailedSignatures = new Set<string>();

    const getBucket = (username: string, dateJalali: string): VoipDayBucket => {
        const key = `${username.toLowerCase()}|${dateJalali}`;
        let b = buckets.get(key);
        if (!b) {
            b = {
                username,
                dateJalali,
                detailedCallCount: 0,
                detailedTalkSeconds: 0,
                scoredCallCount: 0,
                effectiveCallCount: 0,
                effectiveMinutes: 0,
                hasDetailedLogs: false,
            };
            buckets.set(key, b);
        }
        return b;
    };

    // 1. Detailed PBX / Telephony Logs (per-call talk time & CID deduplicated)
    let usedDetailedCache = false;
    if (phoneEntries.length > 0) {
        usedDetailedCache = true;
        const allLegs: { leg: TelephonyCallLog; phone10: string }[] = [];
        phoneEntries.forEach((entry) => {
            if (Array.isArray(entry.logs)) {
                entry.logs.forEach((leg) => allLegs.push({ leg, phone10: entry.phone10 }));
            }
        });

        const grouped = groupTelephonyCallsByCid(allLegs.map((x) => x.leg));
        const cidToPhone = new Map<string, string>();
        allLegs.forEach((x) => {
            if (x.leg.cid) cidToPhone.set(`cid:${String(x.leg.cid).trim()}`, x.phone10);
        });

        grouped.forEach((group) => {
            if (!group.isAnswered || group.talkSeconds <= 0) return;
            const hintPhone = cidToPhone.get(group.cidKey);
            const responderRaw = extractResponderIdentifier(group.primary, hintPhone);
            const matchedUser = matchUsername(responderRaw);
            if (!matchedUser) return;

            const ms = parseFlexibleDateMs(group.primary.callTime || group.primary.created_at);
            const dateJalali = formatMsToJalaliDate(ms);
            if (!dateJalali) return;

            const bucket = getBucket(matchedUser, dateJalali);
            bucket.detailedCallCount += 1;
            bucket.detailedTalkSeconds += group.talkSeconds;
            bucket.hasDetailedLogs = true;

            if (ms) {
                const minBucket = Math.floor(ms / 60000);
                detailedSignatures.add(`${matchedUser.toLowerCase()}|${minBucket}`);
            }
        });
    }

    // 2. CRM Call Logs (deduplicated against detailed telephony logs)
    const allCrmCallsMap = new Map<string, CrmCallLog>();
    [...crmCallLogsB, ...crmCallLogsA, ...crmCallLogsLive].forEach((c, idx) => {
        if (!c || typeof c !== 'object') return;
        const key = c.id ? `id:${c.id}` : `sig:${c.timestamp || idx}_${c.customerNumber || ''}_${c.agentName || ''}_${c.duration || 0}`;
        allCrmCallsMap.set(key, c);
    });

    if (allCrmCallsMap.size > 0) {
        usedDetailedCache = true;
        allCrmCallsMap.forEach((c) => {
            const rawDur = Number(c.duration) || 0;
            const isAnswered = rawDur > 5 || c.callStatus === 'SUCCESSFUL';
            if (!isAnswered) return;

            const matchedUser = matchUsername(c.agentName || c.followUpPhone);
            if (!matchedUser) return;

            const ms = parseFlexibleDateMs(c.timestamp);
            const dateJalali = formatMsToJalaliDate(ms);
            if (!dateJalali) return;

            if (ms) {
                const minBucket = Math.floor(ms / 60000);
                if (detailedSignatures.has(`${matchedUser.toLowerCase()}|${minBucket}`)) {
                    return; // Already counted from detailed VOIP leg
                }
                detailedSignatures.add(`${matchedUser.toLowerCase()}|${minBucket}`);
            }

            const bucket = getBucket(matchedUser, dateJalali);
            bucket.detailedCallCount += 1;
            bucket.detailedTalkSeconds += Math.max(60, rawDur);
            bucket.hasDetailedLogs = true;
        });
    }

    // 3. Live Call Scoreboard API (call_score: Today, Yesterday & 1-Week totals per operator)
    const scoreWeekByUser: Record<string, number> = {};
    let usedLiveScores = false;
    if (callScores.length > 0) {
        usedLiveScores = true;
        callScores
            .filter((item) => item.report_type === 'agent')
            .forEach((item) => {
                const matchedUser = matchUsername(item.agent_name);
                if (!matchedUser) return;

                const uKey = matchedUser.toLowerCase();
                scoreWeekByUser[uKey] = Math.max(scoreWeekByUser[uKey] || 0, Number(item.successful_calls_1_week) || 0);

                const todayCount = Number(item.successful_calls_1_day) || 0;
                if (todayCount > 0) {
                    const b = getBucket(matchedUser, todayJalali);
                    b.scoredCallCount = Math.max(b.scoredCallCount, todayCount);
                }

                const yestCount = Number(item.successful_calls_yesterday) || 0;
                if (yestCount > 0) {
                    const b = getBucket(matchedUser, yesterdayJalali);
                    b.scoredCallCount = Math.max(b.scoredCallCount, yestCount);
                }
            });
    }

    // Compute final effective duration & call count per bucket
    buckets.forEach((b) => {
        const effectiveCalls = Math.max(b.detailedCallCount, b.scoredCallCount);
        b.effectiveCallCount = effectiveCalls;

        const unaccountedScoredCalls = Math.max(0, b.scoredCallCount - b.detailedCallCount);
        const talkAndWrapSec = b.detailedTalkSeconds + b.detailedCallCount * settings.wrapUpSecondsPerCall;
        const estimatedExtraSec = unaccountedScoredCalls * settings.fallbackMinutesPerScoredCall * 60;
        const totalSec = talkAndWrapSec + estimatedExtraSec;

        b.effectiveMinutes = effectiveCalls > 0 ? Math.max(effectiveCalls, Math.round(totalSec / 60)) : 0;
    });

    // Build per-staff VOIP summary map
    const summaryByUsername: Record<string, StaffVoipSummary> = {};
    personnel.forEach((p) => {
        const uKey = p.username.toLowerCase();
        summaryByUsername[uKey] = {
            username: p.username,
            todayCalls: 0,
            todayMinutes: 0,
            todayTalkSeconds: 0,
            yesterdayCalls: 0,
            weekCalls: 0,
            weekMinutes: 0,
            scoreWeekCalls: scoreWeekByUser[uKey] || 0,
        };
    });

    buckets.forEach((b) => {
        const uKey = b.username.toLowerCase();
        if (!summaryByUsername[uKey]) {
            summaryByUsername[uKey] = {
                username: b.username,
                todayCalls: 0,
                todayMinutes: 0,
                todayTalkSeconds: 0,
                yesterdayCalls: 0,
                weekCalls: 0,
                weekMinutes: 0,
                scoreWeekCalls: scoreWeekByUser[uKey] || 0,
            };
        }
        const sum = summaryByUsername[uKey];
        if (b.dateJalali === todayJalali) {
            sum.todayCalls += b.effectiveCallCount;
            sum.todayMinutes += b.effectiveMinutes;
            sum.todayTalkSeconds += b.detailedTalkSeconds;
        }
        if (b.dateJalali === yesterdayJalali) {
            sum.yesterdayCalls += b.effectiveCallCount;
        }
        if (currentWeekSet.has(b.dateJalali)) {
            sum.weekCalls += b.effectiveCallCount;
            sum.weekMinutes += b.effectiveMinutes;
        }
    });

    // Merge into ActivityLogEntry[] deterministically without duplicating manual entries
    const manualLogs = existingLogs.filter((l) => l.source !== 'VOIP_AUTO' && !l.id.startsWith('voip_auto_'));
    const existingVoipById = new Map(
        existingLogs
            .filter((l) => l.source === 'VOIP_AUTO' || l.id.startsWith('voip_auto_'))
            .map((l) => [l.id, l])
    );

    const salesProject = projects.find((p) => p.id === 'prj_sales_crm') || projects[0];
    const personnelByLower = new Map(personnel.map((p) => [p.username.toLowerCase(), p]));
    const nowIso = new Date().toISOString();

    const generatedVoipLogs: ActivityLogEntry[] = [];
    if (settings.enabled) {
        buckets.forEach((b) => {
            if (b.effectiveCallCount <= 0 || b.effectiveMinutes <= 0) return;
            const uLower = b.username.toLowerCase();
            const person = personnelByLower.get(uLower);
            const id = `voip_auto_${uLower}_${b.dateJalali.replace(/\//g, '')}`;
            const prev = existingVoipById.get(id);

            const talkMinsText =
                b.detailedTalkSeconds > 0
                    ? `(${Math.max(1, Math.round(b.detailedTalkSeconds / 60)).toLocaleString('fa-IR')} دقیقه مکالمه واقعی)`
                    : `(برآورد از آمار زنده پاسخگویی)`;

            generatedVoipLogs.push({
                id,
                taskTitle: 'پاسخگویی و مکالمه تلفنی مشتریان (استخراج خودکار از VOIP)',
                projectId: salesProject?.id || 'prj_sales_crm',
                department: person?.department || salesProject?.department || 'فروش و ارتباط با مشتری',
                activityType: 'FOLLOW_UP',
                username: person?.username || b.username,
                fullName: person?.fullName || b.username,
                positionTitle: person?.positionTitle,
                dateJalali: b.dateJalali,
                durationMinutes: b.effectiveMinutes,
                workLocation: 'ONSITE',
                isOvertime: false,
                status: 'COMPLETED',
                approvalStatus: 'APPROVED',
                approvedByUsername: 'VOIP_SYSTEM',
                approvedAt: nowIso,
                source: 'VOIP_AUTO',
                voipCallCount: b.effectiveCallCount,
                voipTalkSeconds: b.detailedTalkSeconds,
                note: `${b.effectiveCallCount.toLocaleString('fa-IR')} تماس موفق ${talkMinsText}`,
                createdAt: prev?.createdAt || nowIso,
                updatedAt: nowIso,
            });
        });

        // Retain historical VOIP auto-entries from older dates that aren't in current buckets unless settings disabled
        existingVoipById.forEach((oldEntry, id) => {
            if (!generatedVoipLogs.some((g) => g.id === id)) {
                generatedVoipLogs.push(oldEntry);
            }
        });
    }

    // Recalculate daily overtime threshold across combined manual + VOIP logs
    const dayTotalsByUser = new Map<string, number>();
    const combined = [...manualLogs, ...generatedVoipLogs];
    combined.forEach((l) => {
        const k = `${l.username.toLowerCase()}|${l.dateJalali}`;
        dayTotalsByUser.set(k, (dayTotalsByUser.get(k) || 0) + l.durationMinutes);
    });

    const nextLogs = combined
        .map((l) => {
            const k = `${l.username.toLowerCase()}|${l.dateJalali}`;
            const isOvertime = (dayTotalsByUser.get(k) || 0) > IRAN_STANDARD_DAILY_6DAY_MINUTES;
            return l.isOvertime === isOvertime ? l : { ...l, isOvertime };
        })
        .sort((a, b) => b.dateJalali.localeCompare(a.dateJalali) || (b.updatedAt || '').localeCompare(a.updatedAt || ''));

    const allSummaries = Object.values(summaryByUsername);
    return {
        nextLogs,
        summaryByUsername,
        totalCallsToday: allSummaries.reduce((s, x) => s + x.todayCalls, 0),
        totalCallsWeek: allSummaries.reduce((s, x) => s + Math.max(x.weekCalls, x.scoreWeekCalls), 0),
        totalMinutesWeek: allSummaries.reduce((s, x) => s + x.weekMinutes, 0),
        syncedDaysCount: generatedVoipLogs.length,
        usedLiveScores,
        usedDetailedCache,
        syncedAtIso: nowIso,
    };
};
