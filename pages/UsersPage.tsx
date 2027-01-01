
import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { 
    getUsers, createUser, updateUser, deleteUser, getLeadHistory, 
    sendMessage, sendSMS, getUserByNumber, getCars, getConditions, 
    getReferences, carOrdersService, sendBulkSMS, getStaffUsers,
    getCachedStaffUsers, getTelephonyCallLogs,
    sendBaleMessage, createCustomerJournal, createCallLog,
    getCallLogs, getAllCustomerJournals, getCrmMeetings
} from '../services/api';
import type { Reference, GetUsersParams } from '../services/api';
import type { CachedCrmWorkspaceSnapshot } from '../services/db';
import type { User, LeadMessage, Car, CarSaleCondition, MyProfile, StaffUser, CrmMeeting, TelephonyCallLog, CrmCallLog, CustomerJournal } from '../types';
import { OrderStatus, LeadStatus } from '../types';
import UserTable, { type UserSortKey } from '../components/UserTable';
import UserModal from '../components/UserModal';
import DeleteConfirmModal from '../components/DeleteConfirmModal';
import Toast from '../components/Toast';
import Spinner from '../components/Spinner';
import Pagination from '../components/Pagination';
import LeadDetailHistoryModal from '../components/LeadHistoryModal';
import BroadcastModal from '../components/BroadcastModal';
import CarOrderModal from '../components/CarOrderModal';
import { BroadcastIcon } from '../components/icons/BroadcastIcon';
import { CloseIcon } from '../components/icons/CloseIcon';
import UserFilterPanel, { type UserFilters, type ItemsLimitType, type StaffCoverageStats } from '../components/UserFilterPanel';
import { PlusIcon } from '../components/icons/PlusIcon';
import { ExportIcon } from '../components/icons/ExportIcon';
import { CopyIcon } from '../components/icons/CopyIcon';
import { FileSpreadsheet, Database, RefreshCw, Trash2, Zap, Loader2, GitBranch, List, ShieldCheck, Users, Sparkles, Clock, PhoneOff, CheckCircle2, XCircle, FileX2, FileCheck2, CalendarCheck } from 'lucide-react';
import { ExcelImportModal } from '../components/ExcelImportModal';
import FailReasonModal from '../components/FailReasonModal';
import SendSurveyModal from '../components/SendSurveyModal';
import CrmPipelineBoard from '../components/CrmPipelineBoard';
import {
    CustomerCallAnalyticsSummary,
    DateRangeMs,
    analyzeCustomerCalls,
    analyzeHotCustomerNumbers,
    getResponderAliases,
    isTimestampInDateRange,
    normalizePhone10,
    parseFlexibleDateMs,
    resolveCrmDateRange,
} from '../utils/customerCallAnalytics';
import { buildCustomerSurveyIndex } from '../utils/customerSurveyAnalytics';
import {
    CRM_TICKETS_UPDATED_EVENT,
    evaluateTicketSla,
    getCustomerTickets,
} from '../utils/crmRequestsStore';
import {
    CRM_AUTO_FRESH_MS,
    CRM_STATIC_TTL_MS,
    clearCrmWorkspaceCache,
    isCacheCoveringItemsLimit,
    loadCrmWorkspaceCache,
    patchCrmAuxCache,
    removeUserFromCrmCache,
    syncCrmWorkspaceIncremental,
    upsertUsersIntoCrmCache,
} from '../utils/crmCacheStore';
import {
    mergeAndSaveVoipBatch,
    selectDeltaVoipUsers,
    type VoipCacheMeta,
} from '../utils/reportsCacheStore';

// Declare moment from global scope (loaded via CDN in index.html)
declare const moment: any;

const ITEMS_PER_PAGE = 50;

const VOIP_SORT_KEYS: ReadonlySet<UserSortKey> = new Set([
    'voipTotalTalkSeconds',
    'voipRespondersCount',
    'voipAnsweredCallsCount',
    'voipQueueWaitSeconds',
]);

type SortConfig = { key: UserSortKey; direction: 'ascending' | 'descending' } | null;

// Module-level in-memory cache to prevent re-requesting across navigation
let cachedReferences: Reference[] | null = null;
let cachedStaffUsers: StaffUser[] | null = null;
let cachedCars: Car[] | null = null;
let cachedConditions: CarSaleCondition[] | null = null;
let cachedCallLogs: any[] | null = null;
let cachedCustomerJournals: any[] | null = null;
let cachedCrmMeetings: CrmMeeting[] | null = null;
let cachedTelephonyLogsByPhone10: Record<string, TelephonyCallLog[]> = {};

const hasActiveServerFilters = (f: UserFilters): boolean =>
    Boolean(
        (f.query && f.query.trim() !== '') ||
        (f.province && f.province !== 'all') ||
        (f.city && f.city !== 'all') ||
        (f.reference && f.reference !== 'all') ||
        (f.status && f.status !== 'all' && (f.status as string) !== 'in_progress') ||
        (f.crmPerson && f.crmPerson !== 'all') ||
        (f.lastEditedBy && f.lastEditedBy !== 'all')
    );

const sliceUsersForLimit = (list: User[], itemsLimit: ItemsLimitType): User[] => {
    if (itemsLimit === 'all' || list.length <= itemsLimit) return list;
    return [...list]
        .sort((a, b) => {
            const tA = parseFlexibleDateMs(a.updatedAt || a.RegisterTime || a.createdAt) ?? 0;
            const tB = parseFlexibleDateMs(b.updatedAt || b.RegisterTime || b.createdAt) ?? 0;
            if (tA !== tB) return tB - tA;
            return Number(b.id) - Number(a.id);
        })
        .slice(0, itemsLimit);
};

interface UsersPageProps {
    initialFilters: { carModel?: string };
    onFiltersCleared: () => void;
    loggedInUser: MyProfile | null;
}

const UsersPage: React.FC<UsersPageProps> = ({ initialFilters, onFiltersCleared, loggedInUser }) => {
    const [users, setUsers] = useState<User[]>([]);
    const [cars, setCars] = useState<Car[]>(cachedCars || []);
    const [conditions, setConditions] = useState<CarSaleCondition[]>(cachedConditions || []);
    const [references, setReferences] = useState<Reference[]>(cachedReferences || []);
    const [staffUsers, setStaffUsers] = useState<StaffUser[]>(cachedStaffUsers || []);
    const [loading, setLoading] = useState<boolean>(true);
    const [error, setError] = useState<string | null>(null);

    const [isModalOpen, setIsModalOpen] = useState<boolean>(false);
    const [isImportModalOpen, setIsImportModalOpen] = useState<boolean>(false);
    const [currentUser, setCurrentUser] = useState<User | null>(null);
    
    const [isDetailModalOpen, setIsDetailModalOpen] = useState<boolean>(false);
    const [selectedLead, setSelectedLead] = useState<User | null>(null);
    const [modalMessages, setModalMessages] = useState<LeadMessage[]>([]);
    const [modalFullUser, setModalFullUser] = useState<User | null>(null);
    const [modalLoading, setModalLoading] = useState<boolean>(false);
    const [modalError, setModalError] = useState<string | null>(null);
    const [modalInitialTab, setModalInitialTab] = useState<'COMBINED_HISTORY' | 'EDIT_LEAD' | 'BEHAVIOR_RATING' | 'SURVEYS' | 'REQUESTS_COMPLAINTS'>('COMBINED_HISTORY');

    const [ticketsRevision, setTicketsRevision] = useState<number>(0);

    const [isDeleteModalOpen, setIsDeleteModalOpen] = useState<boolean>(false);
    const [userToDelete, setUserToDelete] = useState<number | null>(null);

    const [isOrderModalOpen, setIsOrderModalOpen] = useState(false);
    const [selectedUserForOrder, setSelectedUserForOrder] = useState<User | null>(null);

    const [toast, setToast] = useState<{ message: string; type: 'success' | 'error' } | null>(null);
    
    const [currentPage, setCurrentPage] = useState(1);
    const [sortConfig, setSortConfig] = useState<SortConfig>({ key: 'updatedAt', direction: 'descending' });
    const [filters, setFilters] = useState<UserFilters>({ 
        query: '', 
        carModel: 'all', 
        reference: 'all', 
        status: 'all', 
        myLeadsOnly: false, 
        hideUnanswered: false,
        reportCoverageFilter: 'all',
        staffUserId: 'all',
        activityFilter: 'all',
        meetingFilter: 'all',
        surveyFilter: 'all',
        ticketFilter: 'all',
        province: '',
        city: '',
        crmPerson: 'all',
        lastEditedBy: 'all',
        datePreset: 'all',
        dateFrom: '',
        dateTo: '',
        itemsLimit: 200
    });

    const isFirstMount = useRef(true);
    const [isFetchingUsers, setIsFetchingUsers] = useState(false);

    const [selectedUserIds, setSelectedUserIds] = useState<Set<number>>(new Set());
    const [isBroadcastModalOpen, setIsBroadcastModalOpen] = useState(false);
    const [surveyLinkUser, setSurveyLinkUser] = useState<User | null>(null);
    const [crmViewMode, setCrmViewMode] = useState<'unified' | 'pipeline'>('unified');
    const [isSyncPanelOpen, setIsSyncPanelOpen] = useState<boolean>(false);
    const isCrmAdmin = Boolean(
        loggedInUser?.permission_level === 0 ||
        Number(loggedInUser?.permission_level ?? 0) >= 10 ||
        (loggedInUser as any)?.isAdmin
    );
    const [showAllTeamLeads, setShowAllTeamLeads] = useState<boolean>(false);
    const enforceCallVisibility = !isCrmAdmin || !showAllTeamLeads;
    
    // CRM live status and polling states
    const [crmStatus, setCrmStatus] = useState<any>({ activeViews: [], locks: [] });
    const [callLogs, setCallLogs] = useState<any[]>(cachedCallLogs || []);
    const [customerJournals, setCustomerJournals] = useState<any[]>(cachedCustomerJournals || []);
    const [crmMeetings, setCrmMeetings] = useState<CrmMeeting[]>(cachedCrmMeetings || []);

    // Lazy loading state flags for on-demand filter items and activity logs
    const [isLoadingFilterOptions, setIsLoadingFilterOptions] = useState<boolean>(false);
    const hasRequestedFilterOptions = useRef<boolean>(Boolean(cachedReferences && cachedStaffUsers));
    const [isLoadingActivityData, setIsLoadingActivityData] = useState<boolean>(false);
    const hasRequestedActivityData = useRef<boolean>(Boolean(cachedCallLogs && cachedCustomerJournals));
    const [isLoadingMeetingData, setIsLoadingMeetingData] = useState<boolean>(false);
    const hasRequestedMeetingData = useRef<boolean>(Boolean(cachedCrmMeetings));
    const [isLoadingSurveyData, setIsLoadingSurveyData] = useState<boolean>(false);
    const hasRequestedSurveyData = useRef<boolean>(Boolean(cachedCustomerJournals));

    // Auto-refresh states
    const [refreshMode, setRefreshMode] = useState<'off' | '5s' | '30s' | '1m' | 'custom'>('off');
    const [customRefreshSeconds, setCustomRefreshSeconds] = useState<number>(10);
    const [nextRefreshCountdown, setNextRefreshCountdown] = useState<number | null>(null);
    const [isRefreshing, setIsRefreshing] = useState<boolean>(false);

    // Fail Reason states
    const [isFailReasonModalOpen, setIsFailReasonModalOpen] = useState(false);
    const [failReasonTargetUserId, setFailReasonTargetUserId] = useState<number | null>(null);
    const failReasonResolveRef = useRef<((data: { reason: string; explanation: string } | null) => void) | null>(null);

    // VoIP Customer Call Analytics states
    const [telephonyLogsByPhone10, setTelephonyLogsByPhone10] = useState<Record<string, TelephonyCallLog[]>>(() => ({
        ...cachedTelephonyLogsByPhone10,
    }));
    const [voipMetaByPhone10, setVoipMetaByPhone10] = useState<Record<string, VoipCacheMeta>>({});
    const [loadingPhone10Set, setLoadingPhone10Set] = useState<Set<string>>(new Set());
    const [isBatchAnalyticsLoading, setIsBatchAnalyticsLoading] = useState<boolean>(false);
    const [batchAnalyticsProgress, setBatchAnalyticsProgress] = useState<{ done: number; total: number }>({ done: 0, total: 0 });
    const [aliasRevision, setAliasRevision] = useState<number>(0);

    // IndexedDB Browser Cache & Incremental Sync states
    const crmSnapshotRef = useRef<CachedCrmWorkspaceSnapshot | null>(null);
    const isIncrementalSyncingRef = useRef<boolean>(false);
    const filtersRef = useRef<UserFilters>(filters);
    filtersRef.current = filters;
    const [loadedFromCache, setLoadedFromCache] = useState<boolean>(false);
    const [isCacheHydrated, setIsCacheHydrated] = useState<boolean>(false);
    const [isIncrementalSyncing, setIsIncrementalSyncing] = useState<boolean>(false);
    const [lastSyncedMs, setLastSyncedMs] = useState<number | null>(null);
    const [lastDeltaInfo, setLastDeltaInfo] = useState<string>('');

    useEffect(() => {
        const handleAliasUpdate = () => setAliasRevision((v) => v + 1);
        window.addEventListener('voip_responder_aliases_updated', handleAliasUpdate);
        return () => window.removeEventListener('voip_responder_aliases_updated', handleAliasUpdate);
    }, []);

    useEffect(() => {
        setFilters(prev => ({ ...prev, carModel: initialFilters.carModel || 'all' }));
    }, [initialFilters]);

    const applyCrmSnapshotToState = useCallback((snapshot: CachedCrmWorkspaceSnapshot, itemsLimit: ItemsLimitType, updateUsersView: boolean) => {
        crmSnapshotRef.current = snapshot;
        setLastSyncedMs(snapshot.updatedAtMs);

        if (updateUsersView && !hasActiveServerFilters(filtersRef.current)) {
            setUsers(sliceUsersForLimit(snapshot.users, itemsLimit));
        }

        if (snapshot.cars.length > 0) {
            cachedCars = snapshot.cars;
            setCars(snapshot.cars);
        }
        if (snapshot.conditions.length > 0) {
            cachedConditions = snapshot.conditions;
            setConditions(snapshot.conditions);
        }
        if (snapshot.references.length > 0) {
            cachedReferences = snapshot.references;
            setReferences(snapshot.references);
        }
        if (snapshot.staffUsers.length > 0) {
            cachedStaffUsers = snapshot.staffUsers;
            setStaffUsers(snapshot.staffUsers);
        }
        if (snapshot.references.length > 0 && snapshot.staffUsers.length > 0) {
            hasRequestedFilterOptions.current = true;
        }
        if (snapshot.callLogs.length > 0) {
            cachedCallLogs = snapshot.callLogs;
            setCallLogs(snapshot.callLogs);
        }
        if (snapshot.customerJournals.length > 0) {
            cachedCustomerJournals = snapshot.customerJournals;
            setCustomerJournals(snapshot.customerJournals);
            hasRequestedSurveyData.current = true;
        }
        if (snapshot.callLogs.length > 0 && snapshot.customerJournals.length > 0) {
            hasRequestedActivityData.current = true;
        }
        if (snapshot.crmMeetings.length > 0) {
            cachedCrmMeetings = snapshot.crmMeetings;
            setCrmMeetings(snapshot.crmMeetings);
            hasRequestedMeetingData.current = true;
        }
    }, []);

    const formatCrmDeltaSummaryFa = useCallback((parts: {
        usersAdded: number;
        usersUpdated: number;
        callLogsAdded: number;
        journalsChanged: number;
        meetingsChanged: number;
        voipLegsAdded?: number;
        skippedStatic?: boolean;
    }): string => {
        const items: string[] = [];
        const totalLeadChanges = parts.usersAdded + parts.usersUpdated;
        if (totalLeadChanges > 0) items.push(`${totalLeadChanges.toLocaleString('fa-IR')} سرنخ جدید/ویرایش`);
        if (parts.callLogsAdded > 0) items.push(`${parts.callLogsAdded.toLocaleString('fa-IR')} تماس CRM جدید`);
        if (parts.journalsChanged > 0) items.push(`${parts.journalsChanged.toLocaleString('fa-IR')} یادداشت/نظرسنجی`);
        if (parts.meetingsChanged > 0) items.push(`${parts.meetingsChanged.toLocaleString('fa-IR')} جلسه`);
        if ((parts.voipLegsAdded || 0) > 0) items.push(`${(parts.voipLegsAdded || 0).toLocaleString('fa-IR')} رکورد جدید VoIP`);

        if (items.length === 0) {
            return parts.skippedStatic
                ? 'اطلاعات به‌روز است (بدون تغییر جدید؛ درخواست تکراری ارسال نشد)'
                : 'کش با سرور همگام‌سازی شد (بدون تغییر جدید)';
        }
        return `تغییرات اعمال‌شده: ${items.join(' • ')}`;
    }, []);

    const runCrmIncrementalSync = useCallback(async (options?: { forceFull?: boolean; silent?: boolean; itemsLimit?: ItemsLimitType }) => {
        if (isIncrementalSyncingRef.current) return null;
        isIncrementalSyncingRef.current = true;
        setIsIncrementalSyncing(true);
        setError(null);

        const targetLimit = options?.itemsLimit ?? filtersRef.current.itemsLimit;
        const forceFull = Boolean(options?.forceFull);
        const silent = Boolean(options?.silent);

        try {
            const { snapshot, delta } = await syncCrmWorkspaceIncremental(crmSnapshotRef.current, {
                itemsLimit: targetLimit,
                forceFull,
                includeFilterOptions: hasRequestedFilterOptions.current,
                includeActivity: hasRequestedActivityData.current,
                includeMeetings: hasRequestedMeetingData.current,
                includeSurveys: hasRequestedSurveyData.current,
                includeCarsAndConditions: cars.length > 0 || conditions.length > 0,
            });
            applyCrmSnapshotToState(snapshot, targetLimit, !hasActiveServerFilters(filtersRef.current));
            setCrmStatus({ activeViews: [], locks: [] });
            setLoadedFromCache(false);

            const summaryText = formatCrmDeltaSummaryFa({
                usersAdded: delta.usersAdded,
                usersUpdated: delta.usersUpdated,
                callLogsAdded: delta.callLogsAdded,
                journalsChanged: delta.journalsChanged,
                meetingsChanged: delta.meetingsChanged,
                skippedStatic: delta.skippedStaticRequests,
            });
            setLastDeltaInfo(summaryText);
            if (!silent) {
                showToast(forceFull ? 'بازسازی کامل کش CRM با موفقیت انجام شد' : summaryText, 'success');
            }
            return { snapshot, delta };
        } catch (err) {
            if (!crmSnapshotRef.current) {
                setError('خطا در دریافت اطلاعات');
            }
            if (!silent) {
                showToast(crmSnapshotRef.current ? 'خطا در بروزرسانی از سرور؛ نمایش آخرین نسخه کش' : 'خطا در دریافت اطلاعات', 'error');
            }
            return null;
        } finally {
            isIncrementalSyncingRef.current = false;
            setIsIncrementalSyncing(false);
        }
    }, [applyCrmSnapshotToState, formatCrmDeltaSummaryFa, cars.length, conditions.length]);

    const fetchInitialData = useCallback(async () => {
        await runCrmIncrementalSync({ forceFull: false, silent: true });
    }, [runCrmIncrementalSync]);

    // 2. On-demand loader for items in "فیلترهای بیشتر" (references & staffUsers)
    // Only triggered when user clicks/focuses on "فیلترهای بیشتر"
    const loadAdvancedFilterOptions = useCallback(async () => {
        if (hasRequestedFilterOptions.current && references.length > 0 && staffUsers.length > 0) {
            return;
        }
        hasRequestedFilterOptions.current = true;

        if (cachedReferences && cachedStaffUsers) {
            setReferences(cachedReferences);
            setStaffUsers(cachedStaffUsers);
            return;
        }

        setIsLoadingFilterOptions(true);
        try {
            const needRefs = !cachedReferences;
            const needStaff = !cachedStaffUsers;
            const promises: Promise<any>[] = [];
            if (needRefs) promises.push(getReferences().catch(() => []));
            if (needStaff) promises.push(getStaffUsers().catch(() => []));

            const results = await Promise.all(promises);
            let idx = 0;
            if (needRefs) {
                const refsData = results[idx++];
                cachedReferences = refsData;
                setReferences(refsData);
            } else if (cachedReferences) {
                setReferences(cachedReferences);
            }
            if (needStaff) {
                const staffData = results[idx++];
                cachedStaffUsers = staffData;
                setStaffUsers(staffData);
            } else if (cachedStaffUsers) {
                setStaffUsers(cachedStaffUsers);
            }
            patchCrmAuxCache(
                crmSnapshotRef.current,
                {
                    references: cachedReferences || [],
                    staffUsers: cachedStaffUsers || [],
                },
                true
            ).then((snap) => {
                if (snap) crmSnapshotRef.current = snap;
            });
        } catch (err) {
            console.error('Error loading filter options:', err);
        } finally {
            setIsLoadingFilterOptions(false);
        }
    }, [references.length, staffUsers.length]);

    // 3. On-demand loader for Activity Data (callLogs & journals)
    // Only triggered if user activates an activity filter
    const loadActivityData = useCallback(async () => {
        if (hasRequestedActivityData.current) return;
        hasRequestedActivityData.current = true;

        if (cachedCallLogs && cachedCustomerJournals) {
            setCallLogs(cachedCallLogs);
            setCustomerJournals(cachedCustomerJournals);
            return;
        }

        setIsLoadingActivityData(true);
        try {
            const [calls, journals] = await Promise.all([
                getCallLogs().catch(() => []),
                cachedCustomerJournals ? Promise.resolve(cachedCustomerJournals) : getAllCustomerJournals().catch(() => [])
            ]);
            cachedCallLogs = calls;
            cachedCustomerJournals = journals;
            setCallLogs(calls);
            setCustomerJournals(journals);
            patchCrmAuxCache(crmSnapshotRef.current, { callLogs: calls as CrmCallLog[], customerJournals: journals as CustomerJournal[] }).then((snap) => {
                if (snap) crmSnapshotRef.current = snap;
            });
        } catch (err) {
            console.error('Error loading activity logs:', err);
        } finally {
            setIsLoadingActivityData(false);
        }
    }, []);

    // 4. On-demand loader for Meeting Data
    // Only triggered if user activates a meeting filter
    const loadMeetingData = useCallback(async () => {
        if (hasRequestedMeetingData.current) return;
        hasRequestedMeetingData.current = true;

        if (cachedCrmMeetings && cachedCustomerJournals) {
            setCrmMeetings(cachedCrmMeetings);
            setCustomerJournals(cachedCustomerJournals);
            return;
        }

        setIsLoadingMeetingData(true);
        try {
            const [meetings, journals] = await Promise.all([
                getCrmMeetings().catch(() => []),
                cachedCustomerJournals ? Promise.resolve(cachedCustomerJournals) : getAllCustomerJournals().catch(() => [])
            ]);
            cachedCrmMeetings = meetings;
            cachedCustomerJournals = journals;
            setCrmMeetings(meetings);
            setCustomerJournals(journals);
            patchCrmAuxCache(crmSnapshotRef.current, { crmMeetings: meetings as CrmMeeting[], customerJournals: journals as CustomerJournal[] }).then((snap) => {
                if (snap) crmSnapshotRef.current = snap;
            });
        } catch (err) {
            console.error('Error loading meeting logs:', err);
        } finally {
            setIsLoadingMeetingData(false);
        }
    }, []);

    // 4b. Background & on-demand loader for Survey / Customer Journals
    const loadSurveyData = useCallback(async (force = false) => {
        if (!force && hasRequestedSurveyData.current) {
            if (cachedCustomerJournals) {
                setCustomerJournals(cachedCustomerJournals);
            }
            return;
        }
        hasRequestedSurveyData.current = true;

        if (!force && cachedCustomerJournals) {
            setCustomerJournals(cachedCustomerJournals);
            return;
        }

        setIsLoadingSurveyData(true);
        try {
            const journals = await getAllCustomerJournals().catch(() => []);
            cachedCustomerJournals = journals;
            setCustomerJournals(journals);
            patchCrmAuxCache(crmSnapshotRef.current, { customerJournals: journals as CustomerJournal[] }).then((snap) => {
                if (snap) crmSnapshotRef.current = snap;
            });
        } catch (err) {
            console.error('Error loading customer journals for surveys:', err);
        } finally {
            setIsLoadingSurveyData(false);
        }
    }, []);

    // Refresh customer journals only when notified of journal mutations (initial load comes from IndexedDB hydration)
    useEffect(() => {
        const handleJournalsUpdated = () => {
            cachedCustomerJournals = null;
            loadSurveyData(true);
        };
        window.addEventListener('crm_customer_journals_updated', handleJournalsUpdated);
        return () => window.removeEventListener('crm_customer_journals_updated', handleJournalsUpdated);
    }, [loadSurveyData]);

    // 5. Lazy-load cars & conditions ONLY when a modal needing them opens (respecting IndexedDB cache)
    const loadCarsAndConditions = useCallback(async () => {
        if (cars.length > 0 && conditions.length > 0) return;
        if (cachedCars && cachedConditions) {
            setCars(cachedCars);
            setConditions(cachedConditions);
            return;
        }

        try {
            const [carsData, conditionsData] = await Promise.all([
                getCars().catch(() => []),
                getConditions().catch(() => [])
            ]);
            cachedCars = carsData;
            cachedConditions = conditionsData;
            setCars(carsData);
            setConditions(conditionsData);
            patchCrmAuxCache(crmSnapshotRef.current, { cars: carsData, conditions: conditionsData }, true).then((snap) => {
                if (snap) crmSnapshotRef.current = snap;
            });
        } catch (err) {
            console.error('Error loading cars & conditions:', err);
        }
    }, [cars.length, conditions.length]);

    useEffect(() => {
        if (isDetailModalOpen || isBroadcastModalOpen) {
            loadCarsAndConditions();
        }
    }, [isDetailModalOpen, isBroadcastModalOpen, loadCarsAndConditions]);

    // Check if initial advanced or activity filters were already set
    useEffect(() => {
        if (filters.activityFilter && filters.activityFilter !== 'all') {
            loadActivityData();
        }
        if (filters.meetingFilter && filters.meetingFilter !== 'all') {
            loadMeetingData();
        }
        if (filters.surveyFilter && filters.surveyFilter !== 'all') {
            loadSurveyData(false);
        }
        if (filters.myLeadsOnly) {
            loadActivityData();
            loadMeetingData();
            loadSurveyData(false);
        }
        if (filters.reportCoverageFilter && filters.reportCoverageFilter !== 'all') {
            loadActivityData();
        }
        if (filters.staffUserId && filters.staffUserId !== 'all') {
            loadActivityData();
            loadMeetingData();
            loadSurveyData(false);
            loadAdvancedFilterOptions();
        }
        if (filters.reference && filters.reference !== 'all') {
            loadAdvancedFilterOptions();
        }
        if (filters.datePreset && filters.datePreset !== 'all') {
            loadActivityData();
            loadMeetingData();
        }
    }, [filters.activityFilter, filters.meetingFilter, filters.surveyFilter, filters.myLeadsOnly, filters.reportCoverageFilter, filters.staffUserId, filters.reference, filters.datePreset, loadActivityData, loadMeetingData, loadSurveyData, loadAdvancedFilterOptions]);

    // Auto-refresh timer mappings
    const getIntervalSeconds = useCallback(() => {
        switch (refreshMode) {
            case '5s': return 5;
            case '30s': return 30;
            case '1m': return 60;
            case 'custom': return customRefreshSeconds > 0 ? customRefreshSeconds : 10;
            default: return null;
        }
    }, [refreshMode, customRefreshSeconds]);

    // Set countdown when mode or settings change
    useEffect(() => {
        const secs = getIntervalSeconds();
        if (secs !== null) {
            setNextRefreshCountdown(secs);
        } else {
            setNextRefreshCountdown(null);
        }
    }, [refreshMode, customRefreshSeconds, getIntervalSeconds]);

    // Tick countdown and trigger silent data fetch
    useEffect(() => {
        if (nextRefreshCountdown === null) return;

        const timer = setInterval(() => {
            setNextRefreshCountdown(prev => {
                if (prev === null) return null;
                if (prev <= 1) {
                    setIsRefreshing(true);
                    const isFiltered = hasActiveServerFilters(filters);
                    const usersParams: GetUsersParams = {
                        search: filters.query || undefined,
                        items: isFiltered ? filters.itemsLimit : 50, // Lightweight 50-row delta sync when unfiltered!
                        Province: filters.province && filters.province !== 'all' ? filters.province : undefined,
                        City: filters.city && filters.city !== 'all' ? filters.city : undefined,
                        reference: filters.reference && filters.reference !== 'all' ? filters.reference : undefined,
                        leadStatus: filters.status && filters.status !== 'all' && (filters.status as string) !== 'in_progress' ? filters.status : undefined,
                        crmPerson: filters.crmPerson && filters.crmPerson !== 'all' ? filters.crmPerson : undefined,
                        lastEditedBy: filters.lastEditedBy && filters.lastEditedBy !== 'all' ? filters.lastEditedBy : undefined,
                    };

                    const refreshPromises: Promise<any>[] = [
                        getUsers(usersParams)
                    ];
                    if (hasRequestedActivityData.current) {
                        refreshPromises.push(getCallLogs().catch(() => []));
                        refreshPromises.push(getAllCustomerJournals().catch(() => []));
                    }
                    if (hasRequestedMeetingData.current) {
                        refreshPromises.push(getCrmMeetings().catch(() => []));
                    }

                    Promise.all(refreshPromises).then(async ([usersData, callsData, journalsData, meetingsData]) => {
                        setCrmStatus({ activeViews: [], locks: [] });
                        const updatedSnap = await upsertUsersIntoCrmCache(crmSnapshotRef.current, usersData);
                        if (updatedSnap) {
                            crmSnapshotRef.current = updatedSnap;
                            setLastSyncedMs(updatedSnap.updatedAtMs);
                        }
                        if (isFiltered) {
                            setUsers(usersData);
                        } else if (updatedSnap) {
                            setUsers(sliceUsersForLimit(updatedSnap.users, filters.itemsLimit));
                        } else {
                            setUsers(usersData);
                        }
                        if (callsData) {
                            cachedCallLogs = callsData;
                            setCallLogs(callsData);
                        }
                        if (journalsData) {
                            cachedCustomerJournals = journalsData;
                            setCustomerJournals(journalsData);
                        }
                        if (meetingsData) {
                            cachedCrmMeetings = meetingsData;
                            setCrmMeetings(meetingsData);
                        }
                        if (callsData || journalsData || meetingsData) {
                            const auxSnap = await patchCrmAuxCache(crmSnapshotRef.current, {
                                ...(callsData ? { callLogs: callsData } : {}),
                                ...(journalsData ? { customerJournals: journalsData } : {}),
                                ...(meetingsData ? { crmMeetings: meetingsData } : {}),
                            });
                            if (auxSnap) crmSnapshotRef.current = auxSnap;
                        }
                    }).catch(err => {
                        console.error("Auto refresh failed", err);
                    }).finally(() => {
                        setIsRefreshing(false);
                    });

                    return getIntervalSeconds() || 10;
                }
                return prev - 1;
            });
        }, 1000);

        return () => clearInterval(timer);
    }, [nextRefreshCountdown, getIntervalSeconds, filters]);

    // Manual Refresh handler (uses incremental delta sync when unfiltered)
    const handleManualRefresh = useCallback(async () => {
        setIsRefreshing(true);
        try {
            if (!hasActiveServerFilters(filters)) {
                await runCrmIncrementalSync({ forceFull: false, silent: false, itemsLimit: filters.itemsLimit });
                return;
            }

            const usersParams: GetUsersParams = {
                search: filters.query || undefined,
                items: filters.itemsLimit,
                Province: filters.province && filters.province !== 'all' ? filters.province : undefined,
                City: filters.city && filters.city !== 'all' ? filters.city : undefined,
                reference: filters.reference && filters.reference !== 'all' ? filters.reference : undefined,
                leadStatus: filters.status && filters.status !== 'all' && (filters.status as string) !== 'in_progress' ? filters.status : undefined,
                crmPerson: filters.crmPerson && filters.crmPerson !== 'all' ? filters.crmPerson : undefined,
                lastEditedBy: filters.lastEditedBy && filters.lastEditedBy !== 'all' ? filters.lastEditedBy : undefined,
            };

            const now = Date.now();
            const isStaticFresh = Boolean(crmSnapshotRef.current && now - (crmSnapshotRef.current.staticSyncedAtMs || 0) <= CRM_STATIC_TTL_MS);

            const promises: Promise<any>[] = [getUsers(usersParams)];

            if (hasRequestedFilterOptions.current && !isStaticFresh) {
                promises.push(getReferences().catch(() => []));
                promises.push(getStaffUsers().catch(() => []));
            }
            if (hasRequestedActivityData.current) {
                promises.push(getCallLogs().catch(() => []));
                promises.push(getAllCustomerJournals().catch(() => []));
            } else if (hasRequestedSurveyData.current) {
                promises.push(getAllCustomerJournals().catch(() => []));
            }
            if (hasRequestedMeetingData.current) {
                promises.push(getCrmMeetings().catch(() => []));
            }

            const results = await Promise.all(promises);
            setUsers(results[0]);
            setCrmStatus({ activeViews: [], locks: [] });
            const mergedSnap = await upsertUsersIntoCrmCache(crmSnapshotRef.current, results[0]);
            if (mergedSnap) {
                crmSnapshotRef.current = mergedSnap;
                setLastSyncedMs(mergedSnap.updatedAtMs);
            }

            let curIdx = 1;
            if (hasRequestedFilterOptions.current && !isStaticFresh) {
                const refs = results[curIdx++];
                const staff = results[curIdx++];
                cachedReferences = refs;
                cachedStaffUsers = staff;
                setReferences(refs);
                setStaffUsers(staff);
            }
            if (hasRequestedActivityData.current) {
                const calls = results[curIdx++];
                const journals = results[curIdx++];
                cachedCallLogs = calls;
                cachedCustomerJournals = journals;
                setCallLogs(calls);
                setCustomerJournals(journals);
            } else if (hasRequestedSurveyData.current) {
                const journals = results[curIdx++];
                cachedCustomerJournals = journals;
                setCustomerJournals(journals);
            }
            if (hasRequestedMeetingData.current) {
                const meetings = results[curIdx++];
                cachedCrmMeetings = meetings;
                setCrmMeetings(meetings);
            }

            showToast('اطلاعات با موفقیت بروزرسانی شد', 'success');
        } catch (err) {
            showToast('خطا در بروزرسانی اطلاعات', 'error');
        } finally {
            setIsRefreshing(false);
            const secs = getIntervalSeconds();
            if (secs !== null) {
                setNextRefreshCountdown(secs);
            }
        }
    }, [filters, getIntervalSeconds, runCrmIncrementalSync]);

    // Refetch or serve from IndexedDB cache when search, itemsLimit, or server filters change
    useEffect(() => {
        if (isFirstMount.current) {
            isFirstMount.current = false;
            return;
        }
        if (!isCacheHydrated) return;

        // If unfiltered & cached snapshot already covers requested itemsLimit, serve immediately without hitting server!
        if (!hasActiveServerFilters(filters) && isCacheCoveringItemsLimit(crmSnapshotRef.current, filters.itemsLimit)) {
            setUsers(sliceUsersForLimit(crmSnapshotRef.current!.users, filters.itemsLimit));
            return;
        }

        const timer = setTimeout(async () => {
            setIsFetchingUsers(true);
            try {
                const usersParams: GetUsersParams = {
                    search: filters.query || undefined,
                    items: filters.itemsLimit,
                    Province: filters.province && filters.province !== 'all' ? filters.province : undefined,
                    City: filters.city && filters.city !== 'all' ? filters.city : undefined,
                    reference: filters.reference && filters.reference !== 'all' ? filters.reference : undefined,
                    leadStatus: filters.status && filters.status !== 'all' && (filters.status as string) !== 'in_progress' ? filters.status : undefined,
                    crmPerson: filters.crmPerson && filters.crmPerson !== 'all' ? filters.crmPerson : undefined,
                    lastEditedBy: filters.lastEditedBy && filters.lastEditedBy !== 'all' ? filters.lastEditedBy : undefined,
                };
                const usersData = await getUsers(usersParams);
                setUsers(usersData);
                const updatedSnap = await upsertUsersIntoCrmCache(crmSnapshotRef.current, usersData, {
                    itemsLimit: hasActiveServerFilters(filters) ? undefined : filters.itemsLimit,
                });
                if (updatedSnap) {
                    crmSnapshotRef.current = updatedSnap;
                    setLastSyncedMs(updatedSnap.updatedAtMs);
                }
            } catch (err) {
                console.error("Failed to fetch filtered users from server", err);
            } finally {
                setIsFetchingUsers(false);
            }
        }, 120);

        return () => clearTimeout(timer);
    }, [
        isCacheHydrated,
        filters.query,
        filters.itemsLimit,
        filters.province,
        filters.city,
        filters.reference,
        filters.status,
        filters.crmPerson,
        filters.lastEditedBy
    ]);

    // Initial mount: hydrate instantly from IndexedDB cache; only query server incrementally if stale or empty
    useEffect(() => {
        let cancelled = false;
        const initCrmCache = async () => {
            try {
                const cached = await loadCrmWorkspaceCache();
                if (cancelled) return;

                if (Object.keys(cached.telephonyByPhone10).length > 0) {
                    cachedTelephonyLogsByPhone10 = {
                        ...cachedTelephonyLogsByPhone10,
                        ...cached.telephonyByPhone10,
                    };
                    setTelephonyLogsByPhone10(cachedTelephonyLogsByPhone10);
                    setVoipMetaByPhone10(cached.voipMetaByPhone10);
                }

                if (cached.snapshot && cached.snapshot.users.length > 0 && isCacheCoveringItemsLimit(cached.snapshot, filtersRef.current.itemsLimit)) {
                    applyCrmSnapshotToState(cached.snapshot, filtersRef.current.itemsLimit, true);
                    setLoadedFromCache(true);
                    setLoading(false);
                    setIsCacheHydrated(true);

                    const ageMs = Date.now() - (cached.snapshot.updatedAtMs || 0);
                    if (ageMs < CRM_AUTO_FRESH_MS) {
                        setLastDeltaInfo('بارگذاری فوری از کش مرورگر (بدون ارسال درخواست به سرور)');
                        return;
                    }

                    // Background lightweight delta sync when cache is older than 3 minutes
                    await runCrmIncrementalSync({ forceFull: false, silent: true });
                    return;
                }

                setIsCacheHydrated(true);
                setLoading(true);
                await runCrmIncrementalSync({ forceFull: true, silent: true });
            } finally {
                if (!cancelled) {
                    setLoading(false);
                    setIsCacheHydrated(true);
                }
            }
        };

        initCrmCache();
        return () => {
            cancelled = true;
        };
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);

    useEffect(() => {
        const handleRefresh = () => {
            handleManualRefresh();
        };
        const handleTicketsUpdated = () => setTicketsRevision((v) => v + 1);
        window.addEventListener('app-refresh', handleRefresh);
        window.addEventListener(CRM_TICKETS_UPDATED_EVENT, handleTicketsUpdated);
        return () => {
            window.removeEventListener('app-refresh', handleRefresh);
            window.removeEventListener(CRM_TICKETS_UPDATED_EVENT, handleTicketsUpdated);
        };
    }, [handleManualRefresh]);

    useEffect(() => {
        setCurrentPage(1);
        setSelectedUserIds(new Set());
    }, [sortConfig, filters]);

    // Available options dynamically derived from loaded data & staff
    const availableProvinces = useMemo(() => {
        const set = new Set<string>();
        users.forEach(u => {
            if (u.Province && u.Province.trim()) set.add(u.Province.trim());
        });
        return Array.from(set).sort();
    }, [users]);

    const availableCities = useMemo(() => {
        const set = new Set<string>();
        users.forEach(u => {
            if (u.City && u.City.trim()) set.add(u.City.trim());
        });
        return Array.from(set).sort();
    }, [users]);

    const availableCrmPersons = useMemo(() => {
        const set = new Set<string>();
        staffUsers.forEach(s => {
            if (s.fullName) set.add(s.fullName.trim());
            if (s.username) set.add(s.username.trim());
        });
        users.forEach(u => {
            if (u.crmPerson && u.crmPerson.trim()) set.add(u.crmPerson.trim());
        });
        return Array.from(set).sort();
    }, [users, staffUsers]);

    const availableLastEditedBys = useMemo(() => {
        const set = new Set<string>();
        staffUsers.forEach(s => {
            if (s.fullName) set.add(s.fullName.trim());
            if (s.username) set.add(s.username.trim());
        });
        users.forEach(u => {
            if (u.lastEditedBy && u.lastEditedBy.trim()) set.add(u.lastEditedBy.trim());
        });
        return Array.from(set).sort();
    }, [users, staffUsers]);

    const statusCounts = useMemo(() => {
        let newCount = 0;
        let inProgressCount = 0;
        let noAnswerCount = 0;
        let wonCount = 0;
        let lostCount = 0;

        users.forEach(u => {
            const s = u.leadStatus || LeadStatus.NEW;
            if (s === LeadStatus.NEW) newCount++;
            else if (s === LeadStatus.CONTACTED || s === LeadStatus.MEETING || s === LeadStatus.NEGOTIATION) inProgressCount++;
            else if (s === LeadStatus.NO_ANSWER) noAnswerCount++;
            else if (s === LeadStatus.WON) wonCount++;
            else if (s === LeadStatus.LOST) lostCount++;
        });

        return {
            all: users.length,
            new: newCount,
            inProgress: inProgressCount,
            noAnswer: noAnswerCount,
            won: wonCount,
            lost: lostCount
        };
    }, [users]);
    
    const activeDateRange = useMemo<DateRangeMs | null>(() => {
        return resolveCrmDateRange(filters.datePreset || 'all', filters.dateFrom, filters.dateTo);
    }, [filters.datePreset, filters.dateFrom, filters.dateTo]);

    const surveyIndex = useMemo(() => {
        return buildCustomerSurveyIndex(users, customerJournals, activeDateRange);
    }, [users, customerJournals, activeDateRange]);

    const { ticketStatsByUserId, ticketCounts } = useMemo(() => {
        const tickets = getCustomerTickets();
        const byUserId: Record<number, { openCount: number; overdueCount: number; totalCount: number }> = {};
        let totalOpen = 0;
        let overdue = 0;
        tickets.forEach((t) => {
            const sla = evaluateTicketSla(t);
            const uid = Number(t.userId);
            if (!byUserId[uid]) {
                byUserId[uid] = { openCount: 0, overdueCount: 0, totalCount: 0 };
            }
            byUserId[uid].totalCount += 1;
            if (sla.isOpen) {
                byUserId[uid].openCount += 1;
                totalOpen += 1;
                if (sla.isOverdue) {
                    byUserId[uid].overdueCount += 1;
                    overdue += 1;
                }
            }
        });
        return { ticketStatsByUserId: byUserId, ticketCounts: { totalOpen, overdue } };
    }, [ticketsRevision]);

    const callAnalyticsByPhone10 = useMemo<Record<string, CustomerCallAnalyticsSummary>>(() => {
        const aliases = getResponderAliases();
        const result: Record<string, CustomerCallAnalyticsSummary> = {};
        Object.entries(telephonyLogsByPhone10).forEach(([phone10, logs]) => {
            result[phone10] = analyzeCustomerCalls(phone10, logs, staffUsers, aliases, callLogs, activeDateRange);
        });
        return result;
    }, [telephonyLogsByPhone10, staffUsers, aliasRevision, callLogs, activeDateRange]);

    const { filteredUsers, sectionCounts, visibilitySummary, staffCoverageStats } = useMemo<{
        filteredUsers: User[];
        sectionCounts: {
            all: number;
            new: number;
            inProgress: number;
            noAnswer: number;
            won: number;
            lost: number;
            noActivity: number;
            hasActivity: number;
            hasMeeting: number;
        };
        visibilitySummary: {
            mine: number;
            unclaimed: number;
            hiddenOther: number;
        };
        staffCoverageStats: StaffCoverageStats | undefined;
    }>(() => {
        const lowercasedQuery = filters.query.toLowerCase();
        const normToken = (v: unknown): string =>
            String(v ?? '')
                .replace(/ي/g, 'ی')
                .replace(/ك/g, 'ک')
                .replace(/\u200c/g, ' ')
                .replace(/\s+/g, ' ')
                .trim()
                .toLowerCase();

        const aliases = getResponderAliases();
        const buildTargetTokens = (opts: { id?: string | number | null; username?: string | null; fullName?: string | null; mobile?: string | null }) => {
            const tokens = new Set<string>();
            if (opts.username) tokens.add(normToken(opts.username));
            if (opts.fullName) tokens.add(normToken(opts.fullName));
            if (opts.mobile) {
                const p10 = normalizePhone10(opts.mobile);
                if (p10) tokens.add(p10);
            }
            // Add VoIP responder alias keys & display names mapped to this staff member
            if (aliases && typeof aliases === 'object') {
                Object.entries(aliases).forEach(([aliasKey, displayVal]) => {
                    const ak = normToken(aliasKey);
                    const dv = normToken(displayVal);
                    if (dv && (tokens.has(dv) || (opts.fullName && dv.includes(normToken(opts.fullName))) || (opts.username && ak === normToken(opts.username)))) {
                        if (ak) tokens.add(ak);
                        if (dv) tokens.add(dv);
                    }
                });
            }
            tokens.delete('');
            return tokens;
        };

        const matchesTokens = (tokens: Set<string>, ...candidates: unknown[]): boolean => {
            if (tokens.size === 0) return false;
            for (const cand of candidates) {
                const k = normToken(cand);
                if (!k) continue;
                if (tokens.has(k)) return true;
                for (const tk of tokens) {
                    if (tk.length >= 4 && k.length >= 4 && (k.includes(tk) || tk.includes(k))) {
                        return true;
                    }
                }
            }
            return false;
        };

        // 1. Global Activity sets (Call logs & Journals)
        const userIdsWithActivity = new Set<number>();
        const userNumbersWithActivity = new Set<string>();
        const userPhone10WithActivity = new Set<string>();
        const userIdsWithAnyCallLog = new Set<number>();
        const userPhone10WithAnyCallLog = new Set<string>();

        customerJournals.forEach(j => {
            if (j.userId) userIdsWithActivity.add(Number(j.userId));
            const p10 = normalizePhone10(j.customerNumber || j.number);
            if (p10) userPhone10WithActivity.add(p10);
        });

        callLogs.forEach(c => {
            if (c.userId) {
                userIdsWithActivity.add(Number(c.userId));
                userIdsWithAnyCallLog.add(Number(c.userId));
            }
            if (c.customerNumber) {
                userNumbersWithActivity.add(String(c.customerNumber).trim());
                const p10 = normalizePhone10(c.customerNumber);
                if (p10) {
                    userPhone10WithActivity.add(p10);
                    userPhone10WithAnyCallLog.add(p10);
                }
            }
        });

        // 2. Sets for In-Person Meetings
        const userIdsWithMeeting = new Set<number>();
        const userNumbersWithMeeting = new Set<string>();

        crmMeetings.forEach(m => {
            if (m.userId) userIdsWithMeeting.add(Number(m.userId));
            if (m.customerNumber) userNumbersWithMeeting.add(String(m.customerNumber).trim());
        });

        customerJournals.forEach(j => {
            if (j.content && (j.content.includes('ملاقات حضوری') || j.content.includes('جلسه حضوری'))) {
                if (j.userId) userIdsWithMeeting.add(Number(j.userId));
            }
        });

        // Helper: collect all leads a staff member interacted with AND which ones they logged a report/activity on
        const collectStaffScope = (target: { id?: string | number | null; username?: string | null; fullName?: string | null; mobile?: string | null }) => {
            const tokens = buildTargetTokens(target);
            const interactedIds = new Set<number>();
            const interactedPhone10 = new Set<string>();
            const reportedIds = new Set<number>();
            const reportedPhone10 = new Set<string>();
            const callLogIds = new Set<number>();
            const callLogPhone10 = new Set<string>();
            const answeredCallsByPhone10 = new Map<string, number>();

            // Journals authored by staff (counts as both interacted AND reported)
            customerJournals.forEach(j => {
                if (!matchesTokens(tokens, j.author, (j as any).createdBy, (j as any).username)) return;
                if (j.userId) {
                    const uid = Number(j.userId);
                    interactedIds.add(uid);
                    reportedIds.add(uid);
                }
                const p10 = normalizePhone10(j.customerNumber || j.number);
                if (p10) {
                    interactedPhone10.add(p10);
                    reportedPhone10.add(p10);
                }
            });

            // CRM Call Logs logged by staff (counts as both interacted AND reported)
            callLogs.forEach(c => {
                if (!matchesTokens(tokens, c.agentName, (c as any).operator, (c as any).username)) return;
                if (c.userId) {
                    const uid = Number(c.userId);
                    interactedIds.add(uid);
                    reportedIds.add(uid);
                    callLogIds.add(uid);
                }
                const p10 = normalizePhone10(c.customerNumber);
                if (p10) {
                    interactedPhone10.add(p10);
                    reportedPhone10.add(p10);
                    callLogPhone10.add(p10);
                }
            });

            // In-Person Meetings handled by staff (counts as both interacted AND reported)
            crmMeetings.forEach(m => {
                if (!matchesTokens(tokens, (m as any).agentName, (m as any).agent_name, (m as any).createdBy)) return;
                if (m.userId) {
                    const uid = Number(m.userId);
                    interactedIds.add(uid);
                    reportedIds.add(uid);
                }
                const p10 = normalizePhone10(m.customerNumber);
                if (p10) {
                    interactedPhone10.add(p10);
                    reportedPhone10.add(p10);
                }
            });

            // Surveys where staff participated (author or documentStaffName)
            Object.entries(surveyIndex.byUserId).forEach(([uidStr, prof]) => {
                const hit = (prof?.records || []).some((rec) =>
                    matchesTokens(tokens, rec.author, rec.registration?.documentStaffName)
                );
                if (hit) {
                    interactedIds.add(Number(uidStr));
                }
            });

            // Answered VoIP calls ONLY (strictly excludes unanswered attempts!)
            Object.entries(callAnalyticsByPhone10).forEach(([p10, summary]) => {
                if (!summary || !summary.responders) return;
                let answeredForStaff = 0;
                for (const resp of summary.responders) {
                    if (resp.answeredCallsCount > 0 && matchesTokens(tokens, resp.name, resp.rawIdentifier, resp.key)) {
                        answeredForStaff += resp.answeredCallsCount;
                    }
                }
                if (answeredForStaff > 0) {
                    interactedPhone10.add(p10);
                    answeredCallsByPhone10.set(p10, answeredForStaff);
                }
            });

            const isOwnerOrEditor = (user: User): boolean => {
                if (target.id !== undefined && target.id !== null && user.reservedByUserId && String(user.reservedByUserId) === String(target.id)) {
                    return true;
                }
                return matchesTokens(tokens, user.reservedByUserName, user.crmPerson, user.lastEditedBy);
            };

            return {
                tokens,
                interactedIds,
                interactedPhone10,
                reportedIds,
                reportedPhone10,
                callLogIds,
                callLogPhone10,
                answeredCallsByPhone10,
                isOwnerOrEditor,
            };
        };

        const currentScope = loggedInUser
            ? collectStaffScope({
                  id: loggedInUser.id,
                  username: loggedInUser.username,
                  fullName: loggedInUser.full_name || (loggedInUser as any)?.FullName || '',
                  mobile: loggedInUser.mobile,
              })
            : null;

        let selectedStaff: any = null;
        let selectedStaffScope: ReturnType<typeof collectStaffScope> | null = null;
        if (filters.staffUserId && filters.staffUserId !== 'all') {
            selectedStaff = staffUsers.find(su => String(su.id) === String(filters.staffUserId));
            if (selectedStaff) {
                selectedStaffScope = collectStaffScope({
                    id: selectedStaff.id,
                    username: selectedStaff.username,
                    fullName: selectedStaff.fullName || selectedStaff.full_name || '',
                    mobile: (selectedStaff as any).mobile,
                });
            }
        }

        // Determine active target scope for report-coverage tracking
        const activeTargetScope = selectedStaffScope || (filters.myLeadsOnly ? currentScope : null);
        const activeTargetLabel = selectedStaff
            ? selectedStaff.fullName || selectedStaff.username
            : filters.myLeadsOnly
            ? loggedInUser?.full_name || loggedInUser?.username || 'من'
            : 'کل تیم';

        // 3. Sets for Date Range filter from CRM Call Logs, Journals, and Meetings
        const userIdsInDateRange = new Set<number>();
        const userNumbersInDateRange = new Set<string>();
        if (activeDateRange) {
            callLogs.forEach(c => {
                if (isTimestampInDateRange(c.timestamp, activeDateRange)) {
                    if (c.userId) userIdsInDateRange.add(Number(c.userId));
                    const p10 = normalizePhone10(c.customerNumber);
                    if (p10) userNumbersInDateRange.add(p10);
                }
            });
            customerJournals.forEach(j => {
                if (isTimestampInDateRange(j.createdAt, activeDateRange)) {
                    if (j.userId) userIdsInDateRange.add(Number(j.userId));
                    const p10 = normalizePhone10(j.customerNumber || j.number);
                    if (p10) userNumbersInDateRange.add(p10);
                }
            });
            crmMeetings.forEach(m => {
                if (isTimestampInDateRange(m.createdAt || m.meetingDate, activeDateRange)) {
                    if (m.userId) userIdsInDateRange.add(Number(m.userId));
                    const p10 = normalizePhone10(m.customerNumber);
                    if (p10) userNumbersInDateRange.add(p10);
                }
            });
        }

        // Visibility Rule: In EVERY section, logged-in user sees ONLY leads that:
        // (a) had a successful conversation WITH them, OR (b) nobody has had a successful conversation with yet.
        const evaluateVisibility = (user: User, uid: number, p10: string): 'mine' | 'unclaimed' | 'other' => {
            const voipAnsweredTotal = p10 ? (callAnalyticsByPhone10[p10]?.answeredCallsCount || 0) : 0;
            const hasAnyCallLog = userIdsWithAnyCallLog.has(uid) || (p10 ? userPhone10WithAnyCallLog.has(p10) : false);
            const hasLastSuccess = Boolean(user.last_successful_call && String(user.last_successful_call).trim());
            const hasAnyConversation = voipAnsweredTotal > 0 || hasAnyCallLog || hasLastSuccess;

            if (!hasAnyConversation) return 'unclaimed';

            if (currentScope) {
                const answeredWithMe = p10 ? (currentScope.answeredCallsByPhone10.get(p10) || 0) > 0 : false;
                const loggedByMe = currentScope.callLogIds.has(uid) || (p10 ? currentScope.callLogPhone10.has(p10) : false);
                const ownerWithDbSuccess = hasLastSuccess && voipAnsweredTotal === 0 && !hasAnyCallLog && currentScope.isOwnerOrEditor(user);
                if (answeredWithMe || loggedByMe || ownerWithDbSuccess) return 'mine';
            }
            return 'other';
        };

        // Compute visibility & exact 9-section counts BEFORE applying status/activity/meeting tab filter
        let visMineCount = 0;
        let visUnclaimedCount = 0;
        let visHiddenOtherCount = 0;
        const secCounts = {
            all: 0,
            new: 0,
            inProgress: 0,
            noAnswer: 0,
            won: 0,
            lost: 0,
            noActivity: 0,
            hasActivity: 0,
            hasMeeting: 0,
        };

        // Track stats before applying reportCoverageFilter so buttons always show accurate counts
        let statsTotalNumbers = 0;
        let statsReportedCount = 0;
        let statsUnreportedCount = 0;
        let statsTotalAnsweredCalls = 0;
        let statsReportedAnsweredCalls = 0;
        let statsHiddenUnansweredCount = 0;

        const hasUserReport = (user: User, p10: string): boolean => {
            if (activeTargetScope) {
                return activeTargetScope.reportedIds.has(Number(user.id)) || (p10 ? activeTargetScope.reportedPhone10.has(p10) : false);
            }
            const userNum = user.Number ? String(user.Number).trim() : '';
            return (
                userIdsWithActivity.has(Number(user.id)) ||
                (userNum ? userNumbersWithActivity.has(userNum) : false) ||
                (p10 ? userPhone10WithActivity.has(p10) : false)
            );
        };

        const isUnansweredLead = (user: User, p10: string): boolean => {
            if (user.leadStatus === LeadStatus.NO_ANSWER) return true;
            if (p10) {
                const sum = callAnalyticsByPhone10[p10];
                if (sum && sum.totalCallAttempts > 0 && sum.answeredCallsCount === 0) {
                    return true;
                }
            }
            return false;
        };

        const result = users.filter(user => {
            const uid = Number(user.id);
            const p10 = normalizePhone10(user.Number);

            const vis = evaluateVisibility(user, uid, p10);
            if (vis === 'mine') visMineCount += 1;
            else if (vis === 'unclaimed') visUnclaimedCount += 1;
            else visHiddenOtherCount += 1;

            if (enforceCallVisibility && currentScope && vis === 'other') {
                return false;
            }

            // Activity & Meeting flags (needed for section counters too)
            const userNum = user.Number ? String(user.Number).trim() : '';
            const hasActivity =
                userIdsWithActivity.has(uid) ||
                (userNum ? userNumbersWithActivity.has(userNum) : false) ||
                (p10 ? userPhone10WithActivity.has(p10) : false);

            const hasMeeting = (user.leadStatus === LeadStatus.MEETING) || 
                               userIdsWithMeeting.has(uid) || 
                               (userNum ? userNumbersWithMeeting.has(userNum) : false);

            // Count exact 9 sections on the visibility-allowed set
            secCounts.all += 1;
            const leadSt = user.leadStatus || LeadStatus.NEW;
            if (leadSt === LeadStatus.NEW) secCounts.new += 1;
            else if (leadSt === LeadStatus.CONTACTED || leadSt === LeadStatus.MEETING || leadSt === LeadStatus.NEGOTIATION) secCounts.inProgress += 1;
            else if (leadSt === LeadStatus.NO_ANSWER) secCounts.noAnswer += 1;
            else if (leadSt === LeadStatus.WON) secCounts.won += 1;
            else if (leadSt === LeadStatus.LOST) secCounts.lost += 1;
            if (hasActivity) secCounts.hasActivity += 1;
            else secCounts.noActivity += 1;
            if (hasMeeting) secCounts.hasMeeting += 1;

            const queryMatch = !lowercasedQuery ||
                (user.FullName?.toLowerCase() || '').includes(lowercasedQuery) ||
                (user.Number || '').includes(lowercasedQuery) ||
                (user.CarModel?.toLowerCase() || '').includes(lowercasedQuery) ||
                (user.Province?.toLowerCase() || '').includes(lowercasedQuery) ||
                (user.City?.toLowerCase() || '').includes(lowercasedQuery) ||
                (user.Decription?.toLowerCase() || '').includes(lowercasedQuery);

            const carModelMatch = filters.carModel === 'all' || user.CarModel === filters.carModel;
            const referenceMatch = filters.reference === 'all' || user.reference === filters.reference;
            let statusMatch = true;
            if (filters.status === 'all') {
                statusMatch = true;
            } else if ((filters.status as string) === 'in_progress') {
                const s = user.leadStatus;
                statusMatch = s === LeadStatus.CONTACTED || s === LeadStatus.MEETING || s === LeadStatus.NEGOTIATION;
            } else {
                statusMatch = (user.leadStatus || LeadStatus.NEW) === filters.status;
            }

            const provinceMatch = !filters.province || filters.province === 'all' || 
                (user.Province?.toLowerCase() || '').includes(filters.province.toLowerCase().trim());

            const cityMatch = !filters.city || filters.city === 'all' || 
                (user.City?.toLowerCase() || '').includes(filters.city.toLowerCase().trim());

            const crmPersonMatch = !filters.crmPerson || filters.crmPerson === 'all' || 
                user.crmPerson === filters.crmPerson;

            const lastEditedByMatch = !filters.lastEditedBy || filters.lastEditedBy === 'all' || 
                user.lastEditedBy === filters.lastEditedBy;

            const myLeadsMatch = !filters.myLeadsOnly || (
                currentScope
                    ? currentScope.interactedIds.has(uid) ||
                      (p10 ? currentScope.interactedPhone10.has(p10) : false) ||
                      currentScope.isOwnerOrEditor(user)
                    : false
            );

            let staffMatch = true;
            if (selectedStaffScope) {
                staffMatch =
                    selectedStaffScope.interactedIds.has(uid) ||
                    (p10 ? selectedStaffScope.interactedPhone10.has(p10) : false) ||
                    selectedStaffScope.isOwnerOrEditor(user);
            }

            let activityMatch = true;
            if (filters.activityFilter === 'no_activity') {
                activityMatch = !hasActivity;
            } else if (filters.activityFilter === 'has_activity') {
                activityMatch = hasActivity;
            }

            let meetingMatch = true;
            if (filters.meetingFilter === 'has_meeting') {
                meetingMatch = hasMeeting;
            } else if (filters.meetingFilter === 'no_meeting') {
                meetingMatch = !hasMeeting;
            }

            // Date Filter logic (synced with VoIP telephony logs when loaded, plus CRM records & user timestamps)
            let dateMatch = true;
            if (activeDateRange) {
                const hasCrmRecordInRange =
                    userIdsInDateRange.has(uid) ||
                    (p10 ? userNumbersInDateRange.has(p10) : false);
                const rawVoip = p10 ? telephonyLogsByPhone10[p10] : undefined;
                if (rawVoip && rawVoip.length > 0) {
                    const summaryInRange = callAnalyticsByPhone10[p10];
                    dateMatch = Boolean(summaryInRange && summaryInRange.totalCallAttempts > 0) || hasCrmRecordInRange;
                } else {
                    const userTimeMatch = [
                        user.last_successful_call,
                        user.LastAction,
                        user.updatedAt,
                        user.RegisterTime,
                        user.createdAt,
                    ].some((ts) => isTimestampInDateRange(ts, activeDateRange));
                    dateMatch = userTimeMatch || hasCrmRecordInRange;
                }
            }

            // Survey Filter logic
            const surveyProfile = surveyIndex.byUserId[uid];
            let surveyMatch = true;
            if (filters.surveyFilter === 'has_survey') {
                surveyMatch = Boolean(surveyProfile?.hasSurvey);
            } else if (filters.surveyFilter === 'no_survey') {
                surveyMatch = !surveyProfile?.hasSurvey;
            } else if (filters.surveyFilter === 'delivery_survey') {
                surveyMatch = Boolean(surveyProfile?.hasDeliverySurvey);
            } else if (filters.surveyFilter === 'reg_survey') {
                surveyMatch = Boolean(surveyProfile?.hasRegistrationSurvey);
            }

            // Ticket / Complaint Filter logic
            const ticketStat = ticketStatsByUserId[uid];
            let ticketMatch = true;
            if (filters.ticketFilter === 'has_open_ticket') {
                ticketMatch = Boolean(ticketStat && ticketStat.openCount > 0);
            } else if (filters.ticketFilter === 'overdue_ticket') {
                ticketMatch = Boolean(ticketStat && ticketStat.overdueCount > 0);
            }

            const baseMatch =
                queryMatch &&
                carModelMatch &&
                referenceMatch &&
                statusMatch &&
                provinceMatch &&
                cityMatch &&
                crmPersonMatch &&
                lastEditedByMatch &&
                myLeadsMatch &&
                staffMatch &&
                activityMatch &&
                meetingMatch &&
                dateMatch &&
                surveyMatch &&
                ticketMatch;

            if (!baseMatch) return false;

            // Hide unanswered calls when enabled
            if (filters.hideUnanswered && isUnansweredLead(user, p10)) {
                statsHiddenUnansweredCount += 1;
                return false;
            }

            // Count exact report coverage on matched non-unanswered numbers
            const reported = hasUserReport(user, p10);
            statsTotalNumbers += 1;
            if (reported) statsReportedCount += 1;
            else statsUnreportedCount += 1;

            const answeredCount = activeTargetScope
                ? (p10 ? activeTargetScope.answeredCallsByPhone10.get(p10) || 0 : 0)
                : (p10 ? callAnalyticsByPhone10[p10]?.answeredCallsCount || 0 : 0);
            if (answeredCount > 0) {
                statsTotalAnsweredCalls += answeredCount;
                if (reported) statsReportedAnsweredCalls += answeredCount;
            }

            // Report Coverage Filter
            if (filters.reportCoverageFilter === 'reported' && !reported) return false;
            if (filters.reportCoverageFilter === 'unreported' && reported) return false;

            return true;
        });

        const coveragePercent =
            statsTotalNumbers > 0 ? Math.round((statsReportedCount / statsTotalNumbers) * 100) : 0;

        return {
            filteredUsers: result,
            sectionCounts: secCounts,
            visibilitySummary: {
                mine: visMineCount,
                unclaimed: visUnclaimedCount,
                hiddenOther: visHiddenOtherCount,
            },
            staffCoverageStats: {
                targetLabel: activeTargetLabel,
                totalNumbers: statsTotalNumbers,
                reportedCount: statsReportedCount,
                unreportedCount: statsUnreportedCount,
                totalAnsweredCalls: statsTotalAnsweredCalls,
                reportedAnsweredCalls: statsReportedAnsweredCalls,
                coveragePercent,
                hiddenUnansweredCount: statsHiddenUnansweredCount,
            },
        };
    }, [users, filters, customerJournals, callLogs, crmMeetings, loggedInUser, staffUsers, activeDateRange, telephonyLogsByPhone10, callAnalyticsByPhone10, surveyIndex, ticketStatsByUserId, aliasRevision, enforceCallVisibility]);

    const sortedUsers = useMemo(() => {
        let usersCopy = [...filteredUsers];

        if (sortConfig !== null) {
            usersCopy.sort((a, b) => {
                if (VOIP_SORT_KEYS.has(sortConfig.key)) {
                    const pA = normalizePhone10(a.Number);
                    const pB = normalizePhone10(b.Number);
                    const sumA = pA ? callAnalyticsByPhone10[pA] : undefined;
                    const sumB = pB ? callAnalyticsByPhone10[pB] : undefined;

                    if (Boolean(sumA) !== Boolean(sumB)) {
                        return sumA ? -1 : 1;
                    }

                    if (sumA && sumB) {
                        const getMetric = (s: CustomerCallAnalyticsSummary): number => {
                            switch (sortConfig.key) {
                                case 'voipTotalTalkSeconds':
                                    return s.totalTalkSeconds;
                                case 'voipRespondersCount':
                                    return s.responders.length;
                                case 'voipAnsweredCallsCount':
                                    return s.answeredCallsCount;
                                case 'voipQueueWaitSeconds':
                                    return s.totalQueueWaitSeconds;
                                default:
                                    return 0;
                            }
                        };
                        const valA = getMetric(sumA);
                        const valB = getMetric(sumB);
                        if (valA !== valB) {
                            return sortConfig.direction === 'ascending' ? valA - valB : valB - valA;
                        }
                        if (sumA.totalTalkSeconds !== sumB.totalTalkSeconds) {
                            return sumB.totalTalkSeconds - sumA.totalTalkSeconds;
                        }
                    }

                    const tA = new Date((a.updatedAt || '').replace(' ', 'T')).getTime() || 0;
                    const tB = new Date((b.updatedAt || '').replace(' ', 'T')).getTime() || 0;
                    return tB - tA;
                }

                const userKey = sortConfig.key as keyof User;
                if (userKey === 'crmIsSend') {
                    const valA = a.crmIsSend ?? 0;
                    const valB = b.crmIsSend ?? 0;
                    if (valA < valB) return sortConfig.direction === 'ascending' ? -1 : 1;
                    if (valA > valB) return sortConfig.direction === 'ascending' ? 1 : -1;
                    return 0;
                }

                const aValue = a[userKey];
                const bValue = b[userKey];
                
                if (['RegisterTime', 'LastAction', 'createdAt', 'updatedAt'].includes(userKey as string)) {
                    const dateA = new Date((aValue as string || '').replace(' ', 'T')).getTime() || 0;
                    const dateB = new Date((bValue as string || '').replace(' ', 'T')).getTime() || 0;
                    if (dateA !== dateB) {
                        return sortConfig.direction === 'ascending' ? dateA - dateB : dateB - dateA;
                    }
                    return 0;
                }

                const aStr = String(aValue ?? '');
                const bStr = String(bValue ?? '');
                const comparison = aStr.localeCompare(bStr, 'fa-IR');
                return sortConfig.direction === 'ascending' ? comparison : -comparison;
            });
        }
        
        return usersCopy;
    }, [filteredUsers, sortConfig, callAnalyticsByPhone10]);

    const paginatedUsers = useMemo(() => {
        const startIndex = (currentPage - 1) * ITEMS_PER_PAGE;
        return sortedUsers.slice(startIndex, startIndex + ITEMS_PER_PAGE);
    }, [sortedUsers, currentPage]);

    const hotNumbersSummary = useMemo(() => {
        return analyzeHotCustomerNumbers(filteredUsers, callAnalyticsByPhone10, activeDateRange);
    }, [filteredUsers, callAnalyticsByPhone10, activeDateRange]);

    const ensureStaffUsersLoaded = useCallback(async (): Promise<StaffUser[]> => {
        if (staffUsers && staffUsers.length > 0) return staffUsers;
        if (cachedStaffUsers && cachedStaffUsers.length > 0) {
            setStaffUsers(cachedStaffUsers);
            return cachedStaffUsers;
        }
        const apiCached = getCachedStaffUsers();
        if (apiCached && apiCached.length > 0) {
            cachedStaffUsers = apiCached;
            setStaffUsers(apiCached);
            return apiCached;
        }
        try {
            const fetched = await getStaffUsers();
            if (Array.isArray(fetched) && fetched.length > 0) {
                cachedStaffUsers = fetched;
                setStaffUsers(fetched);
                return fetched;
            }
        } catch (err) {
            console.warn('Failed to load staffUsers for VoIP responder names:', err);
        }
        return [];
    }, [staffUsers]);

    const handleTelephonyLogsLoadedFromModal = useCallback((phoneNumber: string, logs: TelephonyCallLog[]) => {
        const phone10 = normalizePhone10(phoneNumber);
        if (!phone10) return;
        const safeLogs = Array.isArray(logs) ? logs : [];
        mergeAndSaveVoipBatch(cachedTelephonyLogsByPhone10, [
            { phone10, rawPhone: phoneNumber, logs: safeLogs },
        ]).then(({ updatedMap, updatedMeta }) => {
            cachedTelephonyLogsByPhone10 = { ...cachedTelephonyLogsByPhone10, ...updatedMap };
            setTelephonyLogsByPhone10((prev) => ({ ...prev, ...updatedMap }));
            setVoipMetaByPhone10((prev) => ({ ...prev, ...updatedMeta }));
        });
    }, []);

    const loadSinglePhoneAnalytics = useCallback(async (phone: string) => {
        const phone10 = normalizePhone10(phone);
        if (!phone10) return;

        setLoadingPhone10Set((prev) => {
            const next = new Set(prev);
            next.add(phone10);
            return next;
        });

        try {
            const [logs] = await Promise.all([
                getTelephonyCallLogs(phone).catch(() => [] as TelephonyCallLog[]),
                ensureStaffUsersLoaded(),
            ]);
            const safeLogs = Array.isArray(logs) ? logs : [];
            const { updatedMap, updatedMeta } = await mergeAndSaveVoipBatch(cachedTelephonyLogsByPhone10, [
                { phone10, rawPhone: phone, logs: safeLogs },
            ]);
            cachedTelephonyLogsByPhone10 = { ...cachedTelephonyLogsByPhone10, ...updatedMap };
            setTelephonyLogsByPhone10((prev) => ({ ...prev, ...updatedMap }));
            setVoipMetaByPhone10((prev) => ({ ...prev, ...updatedMeta }));
        } finally {
            setLoadingPhone10Set((prev) => {
                const next = new Set(prev);
                next.delete(phone10);
                return next;
            });
        }
    }, [ensureStaffUsersLoaded]);

    const loadUsersPhoneAnalytics = useCallback(async (targetUsers: User[], onlyMissing = false): Promise<number> => {
        if (isBatchAnalyticsLoading) return 0;
        const distinctPhones = new Map<string, string>();
        targetUsers.forEach((u) => {
            const p10 = normalizePhone10(u.Number);
            if (!p10 || distinctPhones.has(p10)) return;
            if (onlyMissing && cachedTelephonyLogsByPhone10[p10]) return;
            distinctPhones.set(p10, u.Number);
        });

        const queue = Array.from(distinctPhones.entries());
        if (queue.length === 0) return 0;

        setIsBatchAnalyticsLoading(true);
        setBatchAnalyticsProgress({ done: 0, total: queue.length });
        let totalNewLegs = 0;

        try {
            await ensureStaffUsersLoaded();
            const BATCH_SIZE = 5;
            let completed = 0;

            for (let i = 0; i < queue.length; i += BATCH_SIZE) {
                const chunk = queue.slice(i, i + BATCH_SIZE);
                setLoadingPhone10Set((prev) => {
                    const next = new Set(prev);
                    chunk.forEach(([p10]) => next.add(p10));
                    return next;
                });

                const results = await Promise.allSettled(
                    chunk.map(async ([p10, rawNum]) => {
                        const logs = await getTelephonyCallLogs(rawNum).catch(() => [] as TelephonyCallLog[]);
                        return { p10, rawNum, logs: Array.isArray(logs) ? logs : [] };
                    })
                );

                const incomingEntries: Array<{ phone10: string; rawPhone: string; logs: TelephonyCallLog[] }> = [];
                results.forEach((res, idx) => {
                    const [p10, rawNum] = chunk[idx];
                    if (res.status === 'fulfilled') {
                        incomingEntries.push({ phone10: res.value.p10, rawPhone: res.value.rawNum, logs: res.value.logs });
                    } else if (!cachedTelephonyLogsByPhone10[p10]) {
                        incomingEntries.push({ phone10: p10, rawPhone: rawNum, logs: [] });
                    }
                });

                if (incomingEntries.length > 0) {
                    const { updatedMap, updatedMeta, newLegsAdded } = await mergeAndSaveVoipBatch(
                        cachedTelephonyLogsByPhone10,
                        incomingEntries
                    );
                    totalNewLegs += newLegsAdded;
                    cachedTelephonyLogsByPhone10 = { ...cachedTelephonyLogsByPhone10, ...updatedMap };
                    setTelephonyLogsByPhone10((prev) => ({ ...prev, ...updatedMap }));
                    setVoipMetaByPhone10((prev) => ({ ...prev, ...updatedMeta }));
                }

                setLoadingPhone10Set((prev) => {
                    const next = new Set(prev);
                    chunk.forEach(([p10]) => next.delete(p10));
                    return next;
                });

                completed += chunk.length;
                setBatchAnalyticsProgress({ done: completed, total: queue.length });
            }
        } finally {
            setIsBatchAnalyticsLoading(false);
        }
        return totalNewLegs;
    }, [isBatchAnalyticsLoading, ensureStaffUsersLoaded]);

    const handleCombinedIncrementalUpdate = useCallback(async () => {
        const crmRes = await runCrmIncrementalSync({ forceFull: false, silent: true });
        let voipNewLegs = 0;
        if (Object.keys(voipMetaByPhone10).length > 0 && users.length > 0) {
            const deltaVoipTargets = selectDeltaVoipUsers(users, voipMetaByPhone10, {
                mode: 'delta',
                batchSize: 20,
            });
            if (deltaVoipTargets.length > 0) {
                voipNewLegs = await loadUsersPhoneAnalytics(deltaVoipTargets, false);
            }
        }
        if (crmRes) {
            const text = formatCrmDeltaSummaryFa({
                usersAdded: crmRes.delta.usersAdded,
                usersUpdated: crmRes.delta.usersUpdated,
                callLogsAdded: crmRes.delta.callLogsAdded,
                journalsChanged: crmRes.delta.journalsChanged,
                meetingsChanged: crmRes.delta.meetingsChanged,
                voipLegsAdded: voipNewLegs,
                skippedStatic: crmRes.delta.skippedStaticRequests,
            });
            setLastDeltaInfo(text);
            showToast(text, 'success');
        }
    }, [runCrmIncrementalSync, voipMetaByPhone10, users, loadUsersPhoneAnalytics, formatCrmDeltaSummaryFa]);

    const handleClearCrmCache = useCallback(async () => {
        await clearCrmWorkspaceCache();
        cachedReferences = null;
        cachedStaffUsers = null;
        cachedCars = null;
        cachedConditions = null;
        cachedCallLogs = null;
        cachedCustomerJournals = null;
        cachedCrmMeetings = null;
        cachedTelephonyLogsByPhone10 = {};
        setTelephonyLogsByPhone10({});
        setVoipMetaByPhone10({});
        crmSnapshotRef.current = null;
        setLoadedFromCache(false);
        setLastSyncedMs(null);
        setLastDeltaInfo('کش مرورگر پاک شد — در حال دریافت نسخه تازه...');
        await runCrmIncrementalSync({ forceFull: true, silent: true });
        showToast('کش مرورگر CRM پاک شد و اطلاعات تازه دریافت گردید.', 'success');
    }, [runCrmIncrementalSync]);

    const showToast = (message: string, type: 'success' | 'error') => {
        setToast({ message, type });
        setTimeout(() => setToast(null), 3000);
    };
    
    const handleAddNew = useCallback(() => {
        setCurrentUser(null);
        setIsModalOpen(true);
    }, []);

    const handleEdit = (user: User) => {
        handleViewDetails(user, 'EDIT_LEAD');
    };

    const handleDelete = (id: number) => {
        setUserToDelete(id);
        setIsDeleteModalOpen(true);
    };

    const handleViewDetails = async (
        lead: User,
        initialTab: 'COMBINED_HISTORY' | 'EDIT_LEAD' | 'BEHAVIOR_RATING' | 'SURVEYS' | 'REQUESTS_COMPLAINTS' = 'COMBINED_HISTORY'
    ) => {
        setModalInitialTab(initialTab);
        setIsDetailModalOpen(true);
        setSelectedLead(lead);
        setModalLoading(true);
        setModalError(null);
        setModalMessages([]);
        setModalFullUser(lead);
        
        try {
            ensureStaffUsersLoaded();
            const historyPromise = getLeadHistory(lead.Number).catch(e => {
                console.error("Failed to load history", e);
                return []; 
            });

            const userPromise = getUserByNumber(lead.Number).catch(e => {
                console.error("Failed to load user details", e);
                return null;
            });
            
            const [historyData, userData] = await Promise.all([historyPromise, userPromise]);
            
            if (Array.isArray(historyData)) {
                const parseDate = (dateString: string) => new Date(dateString.replace(' ', 'T'));
                setModalMessages(historyData.sort((a, b) => parseDate(a.createdAt).getTime() - parseDate(b.createdAt).getTime()));
            }
            
            // Check if userData is a valid real user object and not webhook echo metadata
            const isValidUserData = Boolean(
                userData && 
                (userData.id || userData.Number || userData.FullName) && 
                !(userData as any).webhookUrl && 
                !(userData as any).headers
            );

            if (isValidUserData) {
                setModalFullUser({ ...lead, ...userData });
            } else {
                setModalFullUser(lead);
            }

        } catch (err) {
            console.error("Unexpected error in view details", err);
        } finally {
            setModalLoading(false);
        }
    };

    const handleCloseDetailModal = () => {
        setIsDetailModalOpen(false);
        setSelectedLead(null);
        setModalMessages([]);
        setModalFullUser(null);
        setModalInitialTab('COMBINED_HISTORY');
    };

    const handleNavigateLead = async (direction: 'prev' | 'next') => {
        if (!selectedLead) return;
        const currentIndex = sortedUsers.findIndex(u => u.id === selectedLead.id);
        if (currentIndex === -1) return;
        
        let nextIndex = direction === 'next' ? currentIndex + 1 : currentIndex - 1;
        if (nextIndex >= 0 && nextIndex < sortedUsers.length) {
            const nextLead = sortedUsers[nextIndex];
            await handleViewDetails(nextLead);
        }
    };
    
    const handleSave = async (userData: Omit<User, 'id'>) => {
        try {
            let savedUser: User;
            const authorName = loggedInUser?.full_name || (loggedInUser as any)?.FullName || loggedInUser?.username || 'کاربر سیستم';
            const nowFa = new Date().toLocaleString('fa-IR');

            if (currentUser) {
                savedUser = await updateUser(currentUser.id, { ...userData, id: currentUser.id });
                showToast('کاربر با موفقیت ویرایش شد', 'success');

                try {
                    // Diff-based change detection
                    const changesList: string[] = [];

                    // 1. Phone number change
                    if ((currentUser.Number || '').trim() !== (userData.Number || '').trim()) {
                        changesList.push(`📞 تغییر شماره تماس: "${currentUser.Number || '-'}" ← "${userData.Number || '-'}" (ثبت شماره جدید توسط: ${authorName})`);
                    }

                    // 2. Description change or addition
                    const oldDesc = (currentUser.Decription || '').trim();
                    const newDesc = (userData.Decription || '').trim();
                    if (oldDesc !== newDesc) {
                        if (!oldDesc && newDesc) {
                            changesList.push(`📝 افزودن توضیحات سرنخ توسط [${authorName}]:\n${newDesc}`);
                        } else if (oldDesc && !newDesc) {
                            changesList.push(`📝 حذف توضیحات سرنخ توسط [${authorName}] (متن قبلی: "${oldDesc}")`);
                        } else {
                            changesList.push(`📝 ویرایش/به‌روزرسانی توضیحات سرنخ توسط [${authorName}]:\n${newDesc}`);
                        }
                    }

                    // 3. Name change
                    if ((currentUser.FullName || '').trim() !== (userData.FullName || '').trim()) {
                        changesList.push(`👤 تغییر نام مشتری: "${currentUser.FullName || '-'}" ← "${userData.FullName || '-'}" (توسط ${authorName})`);
                    }

                    // 4. Car model change
                    if ((currentUser.CarModel || '').trim() !== (userData.CarModel || '').trim()) {
                        changesList.push(`🚘 تغییر خودروی درخواستی: "${currentUser.CarModel || '-'}" ← "${userData.CarModel || '-'}"`);
                    }

                    // 5. Status change
                    if (currentUser.leadStatus !== userData.leadStatus) {
                        changesList.push(`📊 تغییر وضعیت سرنخ: "${currentUser.leadStatus || 'نامشخص'}" ← "${userData.leadStatus || 'نامشخص'}"`);
                    }

                    // 6. Province & City
                    if ((currentUser.Province || '').trim() !== (userData.Province || '').trim() || (currentUser.City || '').trim() !== (userData.City || '').trim()) {
                        changesList.push(`📍 تغییر استان و شهر: "${currentUser.Province || ''} / ${currentUser.City || ''}" ← "${userData.Province || ''} / ${userData.City || ''}"`);
                    }

                    // 7. Reference
                    if ((currentUser.reference || '').trim() !== (userData.reference || '').trim()) {
                        changesList.push(`🏷️ تغییر مرجع جذب: "${currentUser.reference || '-'}" ← "${userData.reference || '-'}"`);
                    }

                    // 8. Fail reason
                    if (userData.leadStatus === LeadStatus.LOST && userData.failReason && (currentUser.leadStatus !== LeadStatus.LOST || currentUser.failReason !== userData.failReason)) {
                        changesList.push(`❌ ثبت علت شکست معامله: "${userData.failReason}"${userData.failExplanation ? ` (${userData.failExplanation})` : ''}`);
                    }

                    // Log activity & call report if changes were made
                    if (changesList.length > 0) {
                        await createCustomerJournal({
                            userId: Number(savedUser.id),
                            content: `✏️ به‌روزرسانی مشخصات سرنخ (ثبت در فعالیت‌های CRM):
👤 کاربر ویرایش‌کننده: ${authorName}
${changesList.join('\n')}`,
                            author: authorName
                        });

                        await createCallLog({
                            userId: Number(savedUser.id),
                            customerName: savedUser.FullName || '',
                            customerNumber: savedUser.Number || '',
                            callType: 'OUTBOUND',
                            callStatus: savedUser.leadStatus === LeadStatus.LOST ? 'REJECTED' : 'SUCCESSFUL',
                            duration: 0,
                            agentName: authorName,
                            notes: `✏️ ثبت گزارش فعالیت و تغییر اطلاعات سرنخ (CRM) توسط ${authorName}:
${changesList.join('\n')}`,
                            timestamp: nowFa
                        });

                        window.dispatchEvent(new Event('crm_call_logs_updated'));
                    }
                } catch (actErr) {
                    console.warn("Failed to log lead update activity:", actErr);
                }
            } else {
                savedUser = await createUser(userData);
                showToast('سرنخ جدید با موفقیت اضافه شد', 'success');

                // 1. Create activity and call log for new lead creation with clear user attribution
                try {
                    const initialStatus = savedUser.leadStatus || 'ثبت اولیه';

                    await createCustomerJournal({
                        userId: Number(savedUser.id),
                        content: `✨ ایجاد و ثبت سرنخ جدید در سیستم CRM:
👤 کاربر ثبت‌کننده شماره و سرنخ: ${authorName}
📞 شماره تماس ثبت‌شده: ${savedUser.Number || '-'} (ثبت توسط: ${authorName})
🚘 خودروی درخواستی: ${savedUser.CarModel || 'تعیین نشده'}
📊 وضعیت سرنخ: ${initialStatus}
${savedUser.Decription ? `📝 توضیحات (نوشته‌شده توسط ${authorName}):\n${savedUser.Decription}\n` : '📝 توضیحات: فاقد توضیحات اولیه\n'}${savedUser.reference ? `🏷️ منبع/مرجع: ${savedUser.reference}\n` : ''}${savedUser.Province || savedUser.City ? `📍 استان و شهر: ${savedUser.Province || ''} - ${savedUser.City || ''}` : ''}`,
                        author: authorName
                    });

                    await createCallLog({
                        userId: Number(savedUser.id),
                        customerName: savedUser.FullName || '',
                        customerNumber: savedUser.Number || '',
                        callType: 'INBOUND',
                        callStatus: 'SUCCESSFUL',
                        duration: 0,
                        agentName: authorName,
                        notes: `📌 ثبت گزارش تماس و فعالیت جدید (CRM) - ایجاد سرنخ جدید:
👤 کاربر ثبت‌کننده شماره و سرنخ: ${authorName}
📞 شماره تماس ثبت‌شده: ${savedUser.Number || '-'} (ثبت توسط: ${authorName})
🚘 خودروی درخواستی: ${savedUser.CarModel || 'تعیین نشده'}
📊 وضعیت اولیه: ${initialStatus}
${savedUser.Decription ? `📝 توضیحات اولیه ثبت‌شده توسط [${authorName}]:\n${savedUser.Decription}\n` : '📝 فاقد توضیحات اولیه'}${savedUser.reference ? `🏷️ مرجع: ${savedUser.reference}` : ''}`,
                        timestamp: nowFa
                    });

                    // 2. If new lead was created directly with status LOST and failReason
                    if (savedUser.leadStatus === LeadStatus.LOST && savedUser.failReason) {
                        await createCustomerJournal({
                            userId: Number(savedUser.id),
                            content: `❌ ثبت علت شکست و ناموفق شدن معامله
علت شکست: ${savedUser.failReason}
${savedUser.failExplanation ? `توضیحات تکمیلی: ${savedUser.failExplanation}` : ''}`,
                            author: authorName
                        });

                        await createCallLog({
                            userId: Number(savedUser.id),
                            customerName: savedUser.FullName || '',
                            customerNumber: savedUser.Number || '',
                            callType: 'OUTBOUND',
                            callStatus: 'REJECTED',
                            duration: 0,
                            agentName: authorName,
                            notes: `❌ ثبت علت شکست و ناموفق شدن معامله: ${savedUser.failReason}${savedUser.failExplanation ? ` (${savedUser.failExplanation})` : ''}`,
                            timestamp: nowFa
                        });
                    }

                    window.dispatchEvent(new Event('crm_call_logs_updated'));
                } catch (actErr) {
                    console.warn("Failed to register lead creation activity:", actErr);
                }
            }
            
            setIsModalOpen(false);
            setCurrentUser(null);
            setUsers((prev) => {
                const exists = prev.some((u) => Number(u.id) === Number(savedUser.id));
                return exists
                    ? prev.map((u) => (Number(u.id) === Number(savedUser.id) ? savedUser : u))
                    : [savedUser, ...prev];
            });
            upsertUsersIntoCrmCache(crmSnapshotRef.current, [savedUser]).then((snap) => {
                if (snap) {
                    crmSnapshotRef.current = snap;
                    setLastSyncedMs(snap.updatedAtMs);
                }
            });
        } catch (err) {
            showToast('عملیات با خطا مواجه شد', 'error');
        }
    };
    
    const handleStatusChange = async (userId: number, newStatus: LeadStatus, failReason?: string, failExplanation?: string): Promise<User | undefined> => {
        const targetId = Number(userId);
        const user = users.find(u => Number(u.id) === targetId) 
            || (selectedLead && Number(selectedLead.id) === targetId ? selectedLead : null) 
            || (modalFullUser && Number(modalFullUser.id) === targetId ? modalFullUser : null);

        if (!user) {
            console.warn("User not found for status change:", userId);
            return undefined;
        }

        if (newStatus === LeadStatus.LOST && !failReason) {
            return new Promise<User | undefined>((resolve) => {
                setFailReasonTargetUserId(targetId);
                setIsFailReasonModalOpen(true);
                failReasonResolveRef.current = (data: { reason: string; explanation: string } | null) => {
                    if (data) {
                        handleStatusChange(targetId, LeadStatus.LOST, data.reason, data.explanation)
                            .then((updated) => resolve(updated));
                    } else {
                        resolve(undefined);
                    }
                };
            });
        }

        const updatedUser: User = { 
            ...user, 
            leadStatus: newStatus,
            failReason: newStatus === LeadStatus.LOST ? (failReason || user.failReason || undefined) : undefined,
            failExplanation: newStatus === LeadStatus.LOST ? (failExplanation || user.failExplanation || undefined) : undefined
        };

        // Optimistic Update
        const originalUsers = [...users];
        setUsers(prev => prev.map(u => Number(u.id) === targetId ? updatedUser : u));
        if (selectedLead && Number(selectedLead.id) === targetId) {
            setSelectedLead(updatedUser);
        }
        if (modalFullUser && Number(modalFullUser.id) === targetId) {
            setModalFullUser(updatedUser);
        }
        
        try {
            // Update via API
            const resultUser = await updateUser(targetId, updatedUser);
            const finalUser = resultUser ? { ...updatedUser, ...resultUser } : updatedUser;

            setUsers(prev => prev.map(u => Number(u.id) === targetId ? finalUser : u));
            if (selectedLead && Number(selectedLead.id) === targetId) {
                setSelectedLead(finalUser);
            }
            if (modalFullUser && Number(modalFullUser.id) === targetId) {
                setModalFullUser(finalUser);
            }
            upsertUsersIntoCrmCache(crmSnapshotRef.current, [finalUser]).then((snap) => {
                if (snap) crmSnapshotRef.current = snap;
            });

            // If it is a LOST deal, also register a customer journal/report and call log for the timeline
            if (newStatus === LeadStatus.LOST && failReason) {
                const authorName = loggedInUser?.full_name || loggedInUser?.username || 'کاربر سیستم';
                await createCustomerJournal({
                    userId: targetId,
                    content: `❌ ثبت علت شکست و ناموفق شدن معامله
علت شکست: ${failReason}
${failExplanation ? `توضیحات تکمیلی: ${failExplanation}` : ''}`,
                    author: authorName
                });

                await createCallLog({
                    userId: targetId,
                    customerName: user.FullName || '',
                    customerNumber: user.Number || '',
                    callType: 'OUTBOUND',
                    callStatus: 'REJECTED',
                    duration: 0,
                    agentName: authorName,
                    notes: `❌ ثبت علت شکست و ناموفق شدن معامله: ${failReason}${failExplanation ? ` (${failExplanation})` : ''}`,
                    timestamp: new Date().toLocaleString('fa-IR')
                });
            }
            showToast('وضعیت معامله با موفقیت به روزرسانی شد', 'success');
            return finalUser;
        } catch (e) {
            // Revert on error
            setUsers(originalUsers);
            showToast('خطا در تغییر وضعیت سرنخ', 'error');
            return undefined;
        }
    };

    const confirmDelete = async () => {
        if (userToDelete !== null) {
            const deletedId = userToDelete;
            try {
                await deleteUser(deletedId);
                showToast('کاربر با موفقیت حذف شد', 'success');
                setIsDeleteModalOpen(false);
                setUserToDelete(null);
                setUsers((prev) => prev.filter((u) => Number(u.id) !== Number(deletedId)));
                removeUserFromCrmCache(crmSnapshotRef.current, deletedId).then((snap) => {
                    if (snap) crmSnapshotRef.current = snap;
                });
            } catch (err) {
                showToast('حذف کاربر با خطا مواجه شد', 'error');
            }
        }
    };
    
    const handleSort = (key: UserSortKey) => {
        const defaultDirection: 'ascending' | 'descending' =
            VOIP_SORT_KEYS.has(key) || ['RegisterTime', 'LastAction', 'createdAt', 'updatedAt'].includes(key as string)
                ? 'descending'
                : 'ascending';

        let direction: 'ascending' | 'descending' = defaultDirection;
        if (sortConfig && sortConfig.key === key) {
            direction = sortConfig.direction === 'ascending' ? 'descending' : 'ascending';
        }
        setSortConfig({ key, direction });

        if (VOIP_SORT_KEYS.has(key) && !isBatchAnalyticsLoading) {
            const firstPageSlice = filteredUsers.slice(0, ITEMS_PER_PAGE);
            const hasMissing = firstPageSlice.some((u) => {
                const p10 = normalizePhone10(u.Number);
                return Boolean(p10 && !telephonyLogsByPhone10[p10]);
            });
            if (hasMissing) {
                loadUsersPhoneAnalytics(firstPageSlice, true);
            }
        }
    };

    const handleSendMessage = async (message: string, type: 'SMS' | 'WHATSAPP' | 'BALE', botId?: number) => {
        if (!selectedLead) {
            throw new Error("No active lead selected for sending message.");
        }
        
        const number = selectedLead.Number;

        try {
            if (type === 'SMS') {
                await sendSMS(number, message);
                await createCustomerJournal({
                    userId: selectedLead.id,
                    author: loggedInUser?.full_name || (loggedInUser as any)?.FullName || 'سیستم',
                    content: `💬 پیامک ارسال شد:\n${message}`,
                });
                showToast('پیامک با موفقیت ارسال شد', 'success');
            } else if (type === 'WHATSAPP') {
                await sendMessage(number, message);
                await createCustomerJournal({
                    userId: selectedLead.id,
                    author: loggedInUser?.full_name || (loggedInUser as any)?.FullName || 'سیستم',
                    content: `💬 پیام واتساپ ارسال شد:\n${message}`,
                });
                showToast('پیام واتساپ با موفقیت ارسال شد', 'success');
            } else if (type === 'BALE') {
                await sendBaleMessage(number, message, botId || 1941315571);
                await createCustomerJournal({
                    userId: selectedLead.id,
                    author: loggedInUser?.full_name || (loggedInUser as any)?.FullName || 'سیستم',
                    content: `💬 پیام بله ارسال شد:\n${message}`,
                });
                showToast('پیام بله با موفقیت ارسال شد', 'success');
            }
            
            const data = await getLeadHistory(number);
            const parseDate = (dateString: string) => new Date(dateString.replace(' ', 'T'));
            setModalMessages(data.sort((a, b) => parseDate(a.createdAt).getTime() - parseDate(b.createdAt).getTime()));
        } catch (err: any) {
            showToast(err.message || 'ارسال پیام با خطا مواجه شد', 'error');
            throw err;
        }
    };
    
    const handleOpenOrderModal = (user: User) => {
        setSelectedUserForOrder(user);
        setIsOrderModalOpen(true);
    };

    const handleSaveOrder = async (orderData: any) => {
        const now = moment().format('YYYY-MM-DD HH:mm:ss');
        try {
            await carOrdersService.create({
                ...orderData,
                status: OrderStatus.PENDING_ADMIN,
                createdBy: loggedInUser?.username || 'ناشناس',
                createdAt: now,
                updatedAt: now,
            });
            showToast('سفارش فروش برای مشتری با موفقیت ثبت شد', 'success');
            setIsOrderModalOpen(false);
            setSelectedUserForOrder(null);
        } catch (err) {
            showToast('خطا در ثبت سفارش فروش', 'error');
        }
    };

    const handleSelectionChange = (userId: number) => {
        setSelectedUserIds(prev => {
            const newSelection = new Set(prev);
            if (newSelection.has(userId)) {
                newSelection.delete(userId);
            } else {
                newSelection.add(userId);
            }
            return newSelection;
        });
    };

    const handleSelectAllChange = (selectAll: boolean) => {
        if (selectAll) {
            const allUserIdsOnPage = paginatedUsers.map(u => u.id);
            setSelectedUserIds(prev => {
                const next = new Set(prev);
                allUserIdsOnPage.forEach(id => next.add(id));
                return next;
            });
        } else {
            const allUserIdsOnPage = paginatedUsers.map(u => u.id);
            setSelectedUserIds(prev => {
                const next = new Set(prev);
                allUserIdsOnPage.forEach(id => next.delete(id));
                return next;
            });
        }
    };

    const handleSelectAllFiltered = () => {
        const allIds = filteredUsers.map(u => u.id);
        setSelectedUserIds(new Set(allIds));
        showToast(`${filteredUsers.length.toLocaleString('fa-IR')} کاربر انتخاب شدند`, 'success');
    };
    
    const handleSendBroadcast = async (
        message: string,
        type: 'SMS' | 'WHATSAPP' | 'BALE',
        onProgress: (progress: { sent: number; errors: number }) => void,
        botId?: number
    ): Promise<{finalSuccess: number, finalErrors: number}> => {
        const selectedUsers = users.filter(u => selectedUserIds.has(u.id));
        if (selectedUsers.length === 0 || !message.trim()) {
            return {finalSuccess: 0, finalErrors: 0};
        }

        let successCount = 0;
        let errorCount = 0;

        if (type === 'SMS') {
            const numbers = selectedUsers.map(u => u.Number).filter(n => n && n.trim().length > 0);
            if (numbers.length === 0) return { finalSuccess: 0, finalErrors: 0 };
            
            try {
                await sendBulkSMS(numbers, message);
                for (const user of selectedUsers) {
                    try {
                        await createCustomerJournal({
                            userId: user.id,
                            author: loggedInUser?.full_name || (loggedInUser as any)?.FullName || 'سیستم',
                            content: `💬 پیامک گروهی ارسال شد:\n${message}`,
                        });
                    } catch (err) {
                        console.error(`Failed to log timeline journal for SMS user ${user.id}`, err);
                    }
                }
                successCount = numbers.length;
                onProgress({ sent: successCount, errors: 0 });
            } catch (err) {
                console.error("Bulk SMS failed", err);
                errorCount = numbers.length;
                onProgress({ sent: 0, errors: errorCount });
                showToast('ارسال پیامک گروهی با خطا مواجه شد', 'error');
            }
            return { finalSuccess: successCount, finalErrors: errorCount };
        }

        for (const user of selectedUsers) {
            try {
                if (type === 'WHATSAPP') {
                    await sendMessage(user.Number, message);
                    await createCustomerJournal({
                        userId: user.id,
                        author: loggedInUser?.full_name || (loggedInUser as any)?.FullName || 'سیستم',
                        content: `💬 پیام واتساپ گروهی ارسال شد:\n${message}`,
                    });
                } else if (type === 'BALE') {
                    await sendBaleMessage(user.Number, message, botId || 1941315571);
                    await createCustomerJournal({
                        userId: user.id,
                        author: loggedInUser?.full_name || (loggedInUser as any)?.FullName || 'سیستم',
                        content: `💬 پیام بله گروهی ارسال شد:\n${message}`,
                    });
                }
                successCount++;
            } catch (err) {
                console.error(`Failed to send message to ${user.Number}:`, err);
                errorCount++;
            }
            onProgress({ sent: successCount, errors: errorCount });
        }
        
        return {finalSuccess: successCount, finalErrors: errorCount};
    };

    const handleCopySelected = () => {
        const selectedUsers = users.filter(u => selectedUserIds.has(u.id));
        if (selectedUsers.length === 0) {
            showToast('هیچ کاربری انتخاب نشده است.', 'error');
            return;
        }

        const textToCopy = selectedUsers.map(u => 
            `👤 ${u.FullName}\n🚗 ${u.CarModel || 'نامشخص'}\n📱 ${u.Number}`
        ).join('\n\n-------------------\n\n');

        navigator.clipboard.writeText(textToCopy)
            .then(() => showToast('اطلاعات مشتریان با موفقیت کپی شد', 'success'))
            .catch(() => showToast('کپی کردن با خطا مواجه شد', 'error'));
    };

    const handleExportSelectedToExcel = () => {
        const selectedUsers = users.filter(u => selectedUserIds.has(u.id));
        if (selectedUsers.length === 0) {
            showToast('هیچ کاربری انتخاب نشده است.', 'error');
            return;
        }

        const escapeCsv = (str: any) => {
            if (str === null || str === undefined) return '';
            const stringValue = String(str);
            if (stringValue.includes(',') || stringValue.includes('"') || stringValue.includes('\n')) {
                return `"${stringValue.replace(/"/g, '""')}"`;
            }
            return stringValue;
        };

        const headers = ['نام و نام خانوادگی', 'شماره تماس', 'خودرو', 'استان', 'شهر', 'وضعیت', 'توضیحات', 'تاریخ ثبت'];
        
        const csvContent = [
            headers.join(','),
            ...selectedUsers.map(u => [
                u.FullName,
                u.Number,
                u.CarModel,
                u.Province,
                u.City,
                u.leadStatus || LeadStatus.NEW,
                u.Decription,
                u.RegisterTime
            ].map(escapeCsv).join(','))
        ].join('\n');

        const blob = new Blob(["\uFEFF"+csvContent], { type: 'text/csv;charset=utf-8;' });
        const url = URL.createObjectURL(blob);
        const link = document.createElement("a");
        link.setAttribute("href", url);
        const dateStr = new Date().toLocaleDateString('fa-IR').replace(/\//g, '-');
        link.setAttribute("download", `crm_export_${dateStr}.csv`);
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
        showToast('فایل اکسل با موفقیت دانلود شد', 'success');
    };

    const totalPages = Math.ceil(sortedUsers.length / ITEMS_PER_PAGE);

    return (
        <>
            <main className="container mx-auto px-3 sm:px-5 lg:px-6 py-4 w-full flex flex-col min-h-full gap-4">
                <div className="bg-white dark:bg-slate-900 px-4 py-3.5 sm:px-5 sm:py-4 rounded-2xl border border-slate-200 dark:border-slate-800 space-y-3 flex-shrink-0">
                    {/* Row 1: Title, Mode Switcher, and Primary Actions */}
                    <div className="flex flex-col lg:flex-row justify-between items-start lg:items-center gap-3">
                        <div className="flex flex-wrap items-center gap-3">
                            <h2 className="text-lg font-bold text-slate-900 dark:text-slate-100 whitespace-nowrap">
                                مدیریت مشتریان (CRM)
                            </h2>
                            <div className="inline-flex rounded-lg bg-slate-100 dark:bg-slate-800 p-1">
                                <button
                                    type="button"
                                    onClick={() => setCrmViewMode('unified')}
                                    className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-semibold transition-colors whitespace-nowrap ${
                                        crmViewMode === 'unified'
                                            ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-xs'
                                            : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                                    }`}
                                >
                                    <List className="w-3.5 h-3.5" />
                                    لیست یکپارچه
                                </button>
                                <button
                                    type="button"
                                    onClick={() => setCrmViewMode('pipeline')}
                                    className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-semibold transition-colors whitespace-nowrap ${
                                        crmViewMode === 'pipeline'
                                            ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-xs'
                                            : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                                    }`}
                                >
                                    <GitBranch className="w-3.5 h-3.5" />
                                    پایپ‌لاین سفارشی
                                </button>
                            </div>
                        </div>

                        {crmViewMode === 'unified' && (
                            <div className="flex flex-wrap items-center gap-2 w-full lg:w-auto justify-end">
                                <button
                                    type="button"
                                    onClick={() => setIsSyncPanelOpen(v => !v)}
                                    className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border text-xs font-semibold transition-colors whitespace-nowrap ${
                                        isSyncPanelOpen
                                            ? 'bg-slate-100 dark:bg-slate-800 border-slate-300 dark:border-slate-600 text-slate-900 dark:text-white'
                                            : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800'
                                    }`}
                                    title="مشاهده وضعیت کش مرورگر و بروزرسانی داده‌ها"
                                >
                                    {(isIncrementalSyncing || isBatchAnalyticsLoading) ? (
                                        <Loader2 className="w-3.5 h-3.5 animate-spin text-sky-600" />
                                    ) : (
                                        <RefreshCw className="w-3.5 h-3.5 text-slate-500" />
                                    )}
                                    <span>بروزرسانی و کش</span>
                                    {lastSyncedMs && (
                                        <span className="text-[11px] font-normal text-slate-400 tabular-nums hidden sm:inline">
                                            ({new Date(lastSyncedMs).toLocaleTimeString('fa-IR', { hour: '2-digit', minute: '2-digit' })})
                                        </span>
                                    )}
                                </button>
                                <button
                                    type="button"
                                    onClick={() => setIsImportModalOpen(true)}
                                    className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 text-xs font-semibold transition-colors whitespace-nowrap"
                                >
                                    <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-600" />
                                    درون‌ریزی اکسل
                                </button>
                                <button
                                    type="button"
                                    onClick={handleAddNew}
                                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-sky-600 hover:bg-sky-700 text-white text-xs font-bold transition-colors whitespace-nowrap shadow-xs"
                                >
                                    <PlusIcon />
                                    مشتری جدید
                                </button>
                            </div>
                        )}
                    </div>

                    {/* Collapsible Browser Cache & Delta Sync Controls (hidden by default for clean workspace) */}
                    {crmViewMode === 'unified' && isSyncPanelOpen && (
                        <div className="bg-slate-50 dark:bg-slate-950/50 border border-slate-200 dark:border-slate-800 rounded-xl px-3.5 py-2.5 flex flex-col lg:flex-row lg:items-center justify-between gap-2.5 text-xs">
                            <div className="flex flex-wrap items-center gap-2 text-slate-600 dark:text-slate-300">
                                <span className="inline-flex items-center gap-1.5 font-bold text-slate-800 dark:text-slate-100">
                                    <Database className="w-3.5 h-3.5 text-teal-600 dark:text-teal-400" />
                                    کش محلی CRM
                                </span>
                                <span aria-hidden="true" className="text-slate-300 dark:text-slate-700">·</span>
                                <span className="tabular-nums">
                                    {(crmSnapshotRef.current?.users.length ?? users.length).toLocaleString('fa-IR')} سرنخ
                                    {Object.keys(telephonyLogsByPhone10).length > 0 && ` · ${Object.keys(telephonyLogsByPhone10).length.toLocaleString('fa-IR')} شماره VoIP`}
                                </span>
                                {loadedFromCache && (
                                    <>
                                        <span aria-hidden="true" className="text-slate-300 dark:text-slate-700">·</span>
                                        <span className="text-emerald-700 dark:text-emerald-400 font-semibold">بارگذاری سریع از کش</span>
                                    </>
                                )}
                                {lastDeltaInfo && (
                                    <>
                                        <span aria-hidden="true" className="text-slate-300 dark:text-slate-700">·</span>
                                        <span className="text-sky-700 dark:text-sky-400">{lastDeltaInfo}</span>
                                    </>
                                )}
                            </div>
                            <div className="flex flex-wrap items-center gap-2">
                                <button
                                    type="button"
                                    onClick={handleCombinedIncrementalUpdate}
                                    disabled={isIncrementalSyncing || isBatchAnalyticsLoading}
                                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-sky-600 hover:bg-sky-700 text-white disabled:opacity-50 transition-colors"
                                >
                                    {(isIncrementalSyncing || isBatchAnalyticsLoading) ? (
                                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                    ) : (
                                        <RefreshCw className="w-3.5 h-3.5" />
                                    )}
                                    دریافت تغییرات جدید
                                </button>
                                <button
                                    type="button"
                                    onClick={() => runCrmIncrementalSync({ forceFull: true, silent: false })}
                                    disabled={isIncrementalSyncing}
                                    className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-semibold bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700 disabled:opacity-50 transition-colors"
                                >
                                    بازسازی کامل کش
                                </button>
                                <button
                                    type="button"
                                    onClick={handleClearCrmCache}
                                    disabled={isIncrementalSyncing}
                                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-semibold text-rose-700 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 disabled:opacity-50 transition-colors"
                                >
                                    <Trash2 className="w-3.5 h-3.5" />
                                    پاک کردن کش
                                </button>
                            </div>
                        </div>
                    )}

                    {/* Row 2: Slim Visibility Rule Metadata Line */}
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs text-slate-600 dark:text-slate-400 pt-2 border-t border-slate-100 dark:border-slate-800">
                        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                            <span className="inline-flex items-center gap-1.5 font-semibold text-slate-800 dark:text-slate-200">
                                <ShieldCheck className="w-3.5 h-3.5 text-sky-600 dark:text-sky-400 shrink-0" />
                                {enforceCallVisibility ? 'نمایش سرنخ‌های مجاز شما' : 'حالت مدیر (همه سرنخ‌های تیم)'}
                            </span>
                            <span aria-hidden="true" className="text-slate-300 dark:text-slate-700">·</span>
                            <span className="tabular-nums">
                                تماس موفق با من: <strong className="text-emerald-700 dark:text-emerald-400">{visibilitySummary.mine.toLocaleString('fa-IR')}</strong>
                            </span>
                            <span aria-hidden="true" className="text-slate-300 dark:text-slate-700">·</span>
                            <span className="tabular-nums">
                                آزاد (بدون مکالمه): <strong className="text-slate-800 dark:text-slate-200">{visibilitySummary.unclaimed.toLocaleString('fa-IR')}</strong>
                            </span>
                            {enforceCallVisibility && visibilitySummary.hiddenOther > 0 && (
                                <>
                                    <span aria-hidden="true" className="text-slate-300 dark:text-slate-700">·</span>
                                    <span className="tabular-nums">
                                        مربوط به سایر همکاران: <strong className="text-amber-700 dark:text-amber-400">{visibilitySummary.hiddenOther.toLocaleString('fa-IR')}</strong>
                                    </span>
                                </>
                            )}
                        </div>
                        {isCrmAdmin && (
                            <button
                                type="button"
                                onClick={() => setShowAllTeamLeads(v => !v)}
                                className={`shrink-0 px-2.5 py-1 rounded-md text-[11px] font-semibold border transition-colors whitespace-nowrap ${
                                    showAllTeamLeads
                                        ? 'bg-amber-600 text-white border-amber-600 hover:bg-amber-700'
                                        : 'bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800'
                                }`}
                            >
                                {showAllTeamLeads ? 'بازگشت به سرنخ‌های من' : 'نمایش همه سرنخ‌های تیم'}
                            </button>
                        )}
                    </div>

                    {crmViewMode === 'unified' && (
                        <>
                            {/* Row 3: Compact 9-Section Horizontal Interactive Tab Strip */}
                            <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5 -mx-1 px-1">
                                {[
                                    {
                                        id: 'all',
                                        label: 'همه سرنخ‌ها',
                                        count: sectionCounts.all,
                                        active: filters.status === 'all' && (!filters.activityFilter || filters.activityFilter === 'all') && (!filters.meetingFilter || filters.meetingFilter === 'all'),
                                        activeCls: 'bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900',
                                        onClick: () => setFilters(prev => ({ ...prev, status: 'all', activityFilter: 'all', meetingFilter: 'all' })),
                                    },
                                    {
                                        id: 'new',
                                        label: 'جدید (دست‌نخورده)',
                                        count: sectionCounts.new,
                                        active: filters.status === LeadStatus.NEW && (!filters.activityFilter || filters.activityFilter === 'all') && (!filters.meetingFilter || filters.meetingFilter === 'all'),
                                        activeCls: 'bg-sky-600 text-white',
                                        onClick: () => setFilters(prev => ({ ...prev, status: LeadStatus.NEW, activityFilter: 'all', meetingFilter: 'all' })),
                                    },
                                    {
                                        id: 'in_progress',
                                        label: 'در جریان پیگیری',
                                        count: sectionCounts.inProgress,
                                        active: (filters.status as string) === 'in_progress' && (!filters.activityFilter || filters.activityFilter === 'all') && (!filters.meetingFilter || filters.meetingFilter === 'all'),
                                        activeCls: 'bg-amber-600 text-white',
                                        onClick: () => setFilters(prev => ({ ...prev, status: 'in_progress', activityFilter: 'all', meetingFilter: 'all' })),
                                    },
                                    {
                                        id: 'no_answer',
                                        label: 'پاسخ نداد',
                                        count: sectionCounts.noAnswer,
                                        active: filters.status === LeadStatus.NO_ANSWER && (!filters.activityFilter || filters.activityFilter === 'all') && (!filters.meetingFilter || filters.meetingFilter === 'all'),
                                        activeCls: 'bg-orange-600 text-white',
                                        onClick: () => setFilters(prev => ({ ...prev, status: LeadStatus.NO_ANSWER, activityFilter: 'all', meetingFilter: 'all' })),
                                    },
                                    {
                                        id: 'won',
                                        label: 'خرید موفق',
                                        count: sectionCounts.won,
                                        active: filters.status === LeadStatus.WON && (!filters.activityFilter || filters.activityFilter === 'all') && (!filters.meetingFilter || filters.meetingFilter === 'all'),
                                        activeCls: 'bg-emerald-600 text-white',
                                        onClick: () => setFilters(prev => ({ ...prev, status: LeadStatus.WON, activityFilter: 'all', meetingFilter: 'all' })),
                                    },
                                    {
                                        id: 'lost',
                                        label: 'ناموفق',
                                        count: sectionCounts.lost,
                                        active: filters.status === LeadStatus.LOST && (!filters.activityFilter || filters.activityFilter === 'all') && (!filters.meetingFilter || filters.meetingFilter === 'all'),
                                        activeCls: 'bg-rose-600 text-white',
                                        onClick: () => setFilters(prev => ({ ...prev, status: LeadStatus.LOST, activityFilter: 'all', meetingFilter: 'all' })),
                                    },
                                    {
                                        id: 'no_activity',
                                        label: 'بدون گزارش تماس',
                                        count: sectionCounts.noActivity,
                                        active: filters.activityFilter === 'no_activity',
                                        activeCls: 'bg-indigo-600 text-white',
                                        onClick: () => {
                                            loadActivityData();
                                            setFilters(prev => ({ ...prev, status: 'all', activityFilter: 'no_activity', meetingFilter: 'all' }));
                                        },
                                    },
                                    {
                                        id: 'has_activity',
                                        label: 'دارای گزارش تماس',
                                        count: sectionCounts.hasActivity,
                                        active: filters.activityFilter === 'has_activity',
                                        activeCls: 'bg-teal-600 text-white',
                                        onClick: () => {
                                            loadActivityData();
                                            setFilters(prev => ({ ...prev, status: 'all', activityFilter: 'has_activity', meetingFilter: 'all' }));
                                        },
                                    },
                                    {
                                        id: 'has_meeting',
                                        label: 'دارای ملاقات حضوری',
                                        count: sectionCounts.hasMeeting,
                                        active: filters.meetingFilter === 'has_meeting',
                                        activeCls: 'bg-violet-600 text-white',
                                        onClick: () => {
                                            loadMeetingData();
                                            setFilters(prev => ({ ...prev, status: 'all', activityFilter: 'all', meetingFilter: 'has_meeting' }));
                                        },
                                    },
                                ].map((sec, idx) => (
                                    <React.Fragment key={sec.id}>
                                        {idx === 6 && (
                                            <span aria-hidden="true" className="w-px h-5 bg-slate-200 dark:bg-slate-700 mx-0.5 shrink-0" />
                                        )}
                                        <button
                                            type="button"
                                            onClick={sec.onClick}
                                            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap shrink-0 tabular-nums ${
                                                sec.active
                                                    ? `${sec.activeCls} shadow-xs`
                                                    : 'bg-slate-100/80 dark:bg-slate-800/70 text-slate-700 dark:text-slate-300 hover:bg-slate-200/80 dark:hover:bg-slate-800'
                                            }`}
                                        >
                                            <span>{sec.label}</span>
                                            <span className={sec.active ? 'opacity-90' : 'text-slate-500 dark:text-slate-400'}>
                                                ({sec.count.toLocaleString('fa-IR')})
                                            </span>
                                        </button>
                                    </React.Fragment>
                                ))}
                            </div>
                    <UserFilterPanel
                        filters={filters}
                        onFilterChange={(newFilters: any) => setFilters(prev => ({...prev, ...newFilters}))}
                        references={references}
                        staffUsers={staffUsers}
                        availableProvinces={availableProvinces}
                        availableCities={availableCities}
                        availableCrmPersons={availableCrmPersons}
                        availableLastEditedBys={availableLastEditedBys}
                        isFetching={isFetchingUsers || isRefreshing}
                        totalLoadedCount={sectionCounts.all}
                        statusCounts={{
                            all: sectionCounts.all,
                            new: sectionCounts.new,
                            inProgress: sectionCounts.inProgress,
                            noAnswer: sectionCounts.noAnswer,
                            won: sectionCounts.won,
                            lost: sectionCounts.lost,
                        }}
                        surveyCounts={surveyIndex.counts}
                        ticketCounts={ticketCounts}
                        staffCoverageStats={staffCoverageStats}
                        isLoadingSurveyData={isLoadingSurveyData}
                        isLoadingActivityData={isLoadingActivityData}
                        onOpenAdvanced={loadAdvancedFilterOptions}
                        isLoadingFilterOptions={isLoadingFilterOptions}
                        onNeedActivityData={loadActivityData}
                        onNeedMeetingData={loadMeetingData}
                        onNeedSurveyData={() => loadSurveyData(false)}
                        onClear={() => {
                            setFilters({ 
                                query: '', 
                                carModel: 'all', 
                                reference: 'all', 
                                status: 'all', 
                                myLeadsOnly: false, 
                                hideUnanswered: false,
                                reportCoverageFilter: 'all',
                                staffUserId: 'all', 
                                activityFilter: 'all', 
                                meetingFilter: 'all',
                                surveyFilter: 'all',
                                ticketFilter: 'all',
                                province: '',
                                city: '',
                                crmPerson: 'all',
                                lastEditedBy: 'all',
                                datePreset: 'all',
                                dateFrom: '',
                                dateTo: '',
                                itemsLimit: 200
                            });
                            onFiltersCleared();
                        }}
                        refreshMode={refreshMode}
                        onRefreshModeChange={setRefreshMode}
                        customRefreshSeconds={customRefreshSeconds}
                        onCustomRefreshSecondsChange={setCustomRefreshSeconds}
                        nextRefreshCountdown={nextRefreshCountdown}
                        onManualRefresh={handleManualRefresh}
                        isRefreshing={isRefreshing}
                    />
                    </>
                    )}
                </div>

                {crmViewMode === 'pipeline' ? (
                    <CrmPipelineBoard
                        loggedInUser={loggedInUser}
                        staffUsers={staffUsers}
                        enforceVisibility={enforceCallVisibility}
                        onNotify={(msg, type) => showToast(msg, type)}
                        onOpenSurveyModal={(phone, fullName, carModel) => {
                            const matched = users.find((u) => normalizePhone10(u.Number) === normalizePhone10(phone));
                            if (matched) {
                                setSurveyLinkUser(matched);
                            } else {
                                setSurveyLinkUser({
                                    id: 0,
                                    Number: phone,
                                    FullName: fullName,
                                    CarModel: carModel,
                                } as User);
                            }
                        }}
                    />
                ) : loading ? (
                    <div className="flex justify-center items-center flex-grow">
                        <Spinner />
                    </div>
                ) : error ? (
                    <p className="text-center text-red-500 flex-grow">{error}</p>
                ) : (
                    <>
                        <UserTable 
                            users={paginatedUsers} 
                            onEdit={handleEdit} 
                            onDelete={handleDelete}
                            onViewDetails={(u) => handleViewDetails(u, 'COMBINED_HISTORY')}
                            onSort={handleSort}
                            sortConfig={sortConfig}
                            selectedUserIds={selectedUserIds}
                            onSelectionChange={handleSelectionChange}
                            onSelectAllChange={handleSelectAllChange}
                            onRegisterOrder={handleOpenOrderModal}
                            loggedInUser={loggedInUser}
                            crmStatus={crmStatus}
                            callAnalyticsByPhone10={callAnalyticsByPhone10}
                            hotNumbersByPhone10={hotNumbersSummary.hotNumbersByPhone10}
                            loadingCallAnalyticsPhone10={loadingPhone10Set}
                            onLoadCallAnalytics={loadSinglePhoneAnalytics}
                            staffUsers={staffUsers}
                            onAliasesChanged={() => setAliasRevision((v) => v + 1)}
                            surveyByUserId={surveyIndex.byUserId}
                            onOpenCustomerSurvey={(u) => handleViewDetails(u, 'SURVEYS')}
                            onSendSurveyLink={(u) => setSurveyLinkUser(u)}
                            ticketStatsByUserId={ticketStatsByUserId}
                            onOpenCustomerTickets={(u) => handleViewDetails(u, 'REQUESTS_COMPLAINTS')}
                            onStatusChange={(userId, newStatus) => {
                                void handleStatusChange(userId, newStatus);
                            }}
                        />
                        {totalPages > 1 && (
                            <Pagination
                                currentPage={currentPage}
                                totalPages={totalPages}
                                onPageChange={setCurrentPage}
                                totalItems={sortedUsers.length}
                                itemsPerPage={ITEMS_PER_PAGE}
                            />
                        )}
                    </>
                )}
            </main>

            {isModalOpen && (
                <UserModal 
                    isOpen={isModalOpen}
                    onClose={() => setIsModalOpen(false)}
                    onSave={handleSave}
                    user={currentUser}
                    loggedInUser={loggedInUser}
                />
            )}

            {isImportModalOpen && (
                <ExcelImportModal
                    isOpen={isImportModalOpen}
                    onClose={() => setIsImportModalOpen(false)}
                    existingUsers={users}
                    onImportSuccess={() => {
                        runCrmIncrementalSync({ forceFull: true, silent: true });
                    }}
                />
            )}

            {isDetailModalOpen && (
                <LeadDetailHistoryModal
                    isOpen={isDetailModalOpen}
                    onClose={handleCloseDetailModal}
                    lead={selectedLead}
                    fullUserDetails={modalFullUser}
                    messages={modalMessages}
                    isLoading={modalLoading}
                    error={modalError}
                    onSendMessage={handleSendMessage}
                    onRegisterOrder={handleOpenOrderModal}
                    onEdit={(user) => {
                        setModalInitialTab('EDIT_LEAD');
                    }}
                    initialTab={modalInitialTab}
                    hasPrevious={selectedLead ? sortedUsers.findIndex(u => u.id === selectedLead.id) > 0 : false}
                    hasNext={selectedLead ? (sortedUsers.findIndex(u => u.id === selectedLead.id) > -1 && sortedUsers.findIndex(u => u.id === selectedLead.id) < sortedUsers.length - 1) : false}
                    onNavigate={handleNavigateLead}
                    cars={cars}
                    conditions={conditions}
                    loggedInUser={loggedInUser}
                    staffUsers={staffUsers}
                    onTelephonyLogsLoaded={handleTelephonyLogsLoadedFromModal}
                    dateRange={activeDateRange}
                    onStatusChange={async (userId, newStatus) => {
                        const updated = await handleStatusChange(userId, newStatus);
                        if (updated) {
                            setModalFullUser(prev => prev && prev.id === userId ? { ...prev, ...updated } : prev);
                            setSelectedLead(prev => prev && prev.id === userId ? { ...prev, ...updated } : prev);
                        }
                    }}
                    onUserUpdate={(updatedUser) => {
                        setUsers(prev => prev.map(u => u.id === updatedUser.id ? updatedUser : u));
                        if (modalFullUser && modalFullUser.id === updatedUser.id) {
                            setModalFullUser(updatedUser);
                        }
                        if (selectedLead && selectedLead.id === updatedUser.id) {
                            setSelectedLead(updatedUser);
                        }
                        upsertUsersIntoCrmCache(crmSnapshotRef.current, [updatedUser]).then((snap) => {
                            if (snap) crmSnapshotRef.current = snap;
                        });
                    }}
                />
            )}
            
            {isBroadcastModalOpen && (
                 <BroadcastModal
                    isOpen={isBroadcastModalOpen}
                    onClose={() => {
                        setIsBroadcastModalOpen(false);
                        setSelectedUserIds(new Set());
                    }}
                    onSend={handleSendBroadcast}
                    recipientCount={selectedUserIds.size}
                    cars={cars}
                    conditions={conditions}
                />
            )}

            {isOrderModalOpen && (
                <CarOrderModal
                    isOpen={isOrderModalOpen}
                    onClose={() => {
                        setIsOrderModalOpen(false);
                        setSelectedUserForOrder(null);
                    }}
                    onSave={handleSaveOrder}
                    username={loggedInUser?.username || ''}
                    initialBuyerData={selectedUserForOrder ? {
                        name: selectedUserForOrder.FullName,
                        phone: selectedUserForOrder.Number,
                        city: selectedUserForOrder.City,
                        address: selectedUserForOrder.Province,
                        postalCode: ''
                    } : undefined}
                />
            )}

            {isDeleteModalOpen && (
                <DeleteConfirmModal
                    isOpen={isDeleteModalOpen}
                    onClose={() => setIsDeleteModalOpen(false)}
                    onConfirm={confirmDelete}
                    title="حذف مشتری"
                    message="آیا از حذف این مشتری اطمینان دارید؟ این عملیات قابل بازگشت نیست."
                />
            )}

            <FailReasonModal
                isOpen={isFailReasonModalOpen}
                onClose={() => {
                    setIsFailReasonModalOpen(false);
                    if (failReasonResolveRef.current) {
                        failReasonResolveRef.current(null);
                        failReasonResolveRef.current = null;
                    }
                }}
                onSubmit={(reason, explanation) => {
                    setIsFailReasonModalOpen(false);
                    if (failReasonResolveRef.current) {
                        failReasonResolveRef.current({ reason, explanation });
                        failReasonResolveRef.current = null;
                    }
                }}
            />
            
            {toast && <Toast message={toast.message} type={toast.type} onClose={() => setToast(null)} />}

            <SendSurveyModal
                isOpen={Boolean(surveyLinkUser)}
                initialCustomer={surveyLinkUser}
                onClose={() => setSurveyLinkUser(null)}
                onSent={(msg) => showToast(msg, 'success')}
            />

            {selectedUserIds.size > 0 && (
                <div className="fixed bottom-0 left-0 right-0 bg-sky-700 text-white p-3 sm:p-4 shadow-lg z-30 flex flex-col sm:flex-row justify-between items-center gap-3 animate-slide-up">
                    <div className="flex items-center gap-4">
                        <p className="text-sm sm:text-base font-bold">{selectedUserIds.size.toLocaleString('fa-IR')} کاربر انتخاب شده</p>
                        {selectedUserIds.size < filteredUsers.length && (
                             <button 
                                onClick={handleSelectAllFiltered}
                                className="text-xs bg-white/20 hover:bg-white/30 text-white px-3 py-1.5 rounded-lg transition-colors border border-white/30"
                             >
                                انتخاب کل {filteredUsers.length.toLocaleString('fa-IR')} نتیجه
                             </button>
                        )}
                    </div>
                    <div className="flex items-center gap-2 sm:gap-4">
                        <button
                            onClick={handleCopySelected}
                            className="bg-amber-500 text-white font-semibold px-3 sm:px-4 py-2 rounded-lg hover:bg-amber-600 transition-colors flex items-center gap-2 text-sm sm:text-base"
                            title="کپی کردن اطلاعات"
                        >
                            <CopyIcon className="w-5 h-5" /> کپی
                        </button>
                        <button
                            onClick={handleExportSelectedToExcel}
                            className="bg-emerald-600 text-white font-semibold px-3 sm:px-4 py-2 rounded-lg hover:bg-emerald-700 transition-colors flex items-center gap-2 text-sm sm:text-base"
                            title="دانلود اکسل"
                        >
                            <ExportIcon className="w-5 h-5" /> اکسل
                        </button>
                        <button
                            onClick={() => setIsBroadcastModalOpen(true)}
                            className="bg-white text-sky-700 font-semibold px-3 sm:px-4 py-2 rounded-lg hover:bg-sky-100 transition-colors flex items-center gap-2 text-sm sm:text-base"
                        >
                            <BroadcastIcon /> ارسال پیام گروهی
                        </button>
                        <button
                            onClick={() => setSelectedUserIds(new Set())}
                            className="text-white hover:bg-sky-600 p-2 rounded-full"
                            title="لغو انتخاب"
                        >
                            <CloseIcon className="h-5 w-5" />
                        </button>
                    </div>
                </div>
            )}
            <style>{`
                @keyframes slide-up {
                    from { transform: translateY(100%); }
                    to { transform: translateY(0); }
                }
                .animate-slide-up {
                    animation: slide-up 0.3s ease-out forwards;
                }
            `}</style>
        </>
    );
};

export default UsersPage;
