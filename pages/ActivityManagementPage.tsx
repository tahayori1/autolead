import React, { useState, useEffect, useMemo, useCallback } from 'react';
import { getStaffUsers } from '../services/api';
import type {
    ActivityApprovalStatus,
    ActivityLogEntry,
    ActivityLogType,
    ActivityProject,
    ActivityProjectCategory,
    ActivityTask,
    ActivityTaskPriority,
    ActivityTaskStatus,
    ActivityTaskType,
    ActivityWorkLocation,
    MyProfile,
    OrgChartNode,
    StaffUser,
} from '../types';
import {
    ACTIVITY_DATA_UPDATED_EVENT,
    ACTIVITY_PRESET_CATEGORIES,
    ActiveWorkTimer,
    ActivityPresetItem,
    IRAN_STANDARD_DAILY_6DAY_MINUTES,
    IRAN_STANDARD_WEEKLY_HOURS,
    IRAN_STANDARD_WEEKLY_MINUTES,
    ORG_CHART_UPDATED_EVENT,
    ORG_DEPARTMENTS,
    findPresetMetaByTitle,
    formatMinutesCompact,
    formatMinutesToPersonHoursFa,
    getActiveWorkTimer,
    getCategoryTitleForActivityTitle,
    getIranWeekDays,
    getOffsetJalali,
    getPresetsForDepartment,
    getSubordinateUsernames,
    getTodayJalali,
    loadActivityLogs,
    loadActivityProjects,
    loadActivityTasks,
    loadOrgNodes,
    normalizeJalaliDate,
    saveActiveWorkTimer,
    saveAllActivityLogs,
    saveAllActivityProjects,
    saveAllActivityTasks,
} from '../utils/orgAndActivityStore';
import {
    StaffVoipSummary,
    VoipActivitySyncSettings,
    getVoipSyncSettings,
    saveVoipSyncSettings,
    syncVoipActivitiesIntoLogs,
} from '../utils/voipActivitySync';
import PersianDatePicker from '../components/PersianDatePicker';
import Spinner from '../components/Spinner';
import Toast from '../components/Toast';
import TeamActivityMonitorTab from '../components/TeamActivityMonitorTab';
import {
    BarChart,
    Bar,
    XAxis,
    YAxis,
    CartesianGrid,
    Tooltip,
    ResponsiveContainer,
    Legend,
    PieChart,
    Pie,
    Cell,
    ReferenceLine,
} from 'recharts';
import {
    ClipboardCheck,
    Zap,
    Clock,
    Play,
    Square,
    Plus,
    Calendar,
    CheckCircle2,
    Briefcase,
    Users,
    FolderKanban,
    BarChart3,
    Download,
    Check,
    X,
    Trash2,
    MapPin,
    Laptop,
    Building2,
    Network,
    ShieldCheck,
    AlertTriangle,
    ChevronRight,
    ChevronLeft,
    ListTodo,
    Filter,
    Award,
    ArrowUpRight,
    Search,
    Layers,
    PhoneCall,
    RefreshCw,
} from 'lucide-react';

interface ActivityManagementPageProps {
    loggedInUser: MyProfile | null;
    onNavigateToOrgChart?: () => void;
}

const DURATION_PRESETS = [
    { minutes: 15, label: '۱۵ د' },
    { minutes: 30, label: '۳۰ د' },
    { minutes: 45, label: '۴۵ د' },
    { minutes: 60, label: '۱ ساعت' },
    { minutes: 120, label: '۲ ساعت' },
    { minutes: 180, label: '۳ ساعت' },
    { minutes: 240, label: '۴ ساعت' },
    { minutes: 440, label: '۱ روز کامل (۷:۲۰)' },
];

const ACTIVITY_TYPE_META: Record<ActivityLogType, { label: string; badge: string }> = {
    TASK: { label: 'وظیفه / کار', badge: 'bg-sky-50 text-sky-700 border-sky-200 dark:bg-sky-950/40 dark:text-sky-300 dark:border-sky-800' },
    MISSION: { label: 'مأموریت', badge: 'bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-950/40 dark:text-amber-300 dark:border-amber-800' },
    MEETING: { label: 'جلسه', badge: 'bg-purple-50 text-purple-700 border-purple-200 dark:bg-purple-950/40 dark:text-purple-300 dark:border-purple-800' },
    SUPPORT: { label: 'پشتیبانی', badge: 'bg-teal-50 text-teal-700 border-teal-200 dark:bg-teal-950/40 dark:text-teal-300 dark:border-teal-800' },
    FOLLOW_UP: { label: 'پیگیری', badge: 'bg-indigo-50 text-indigo-700 border-indigo-200 dark:bg-indigo-950/40 dark:text-indigo-300 dark:border-indigo-800' },
};

const WORK_LOCATION_META: Record<ActivityWorkLocation, { label: string; icon: React.ReactNode }> = {
    ONSITE: { label: 'حضوری (محل کار)', icon: <Building2 className="w-3.5 h-3.5" /> },
    FIELD_MISSION: { label: 'مأموریت برون‌سازمانی', icon: <MapPin className="w-3.5 h-3.5" /> },
    REMOTE: { label: 'دورکاری', icon: <Laptop className="w-3.5 h-3.5" /> },
};

const TASK_STATUS_META: Record<ActivityTaskStatus, { label: string; badge: string }> = {
    TODO: { label: 'در انتظار شروع', badge: 'bg-slate-100 text-slate-700 border-slate-200 dark:bg-slate-700 dark:text-slate-200' },
    IN_PROGRESS: { label: 'در حال انجام', badge: 'bg-sky-100 text-sky-700 border-sky-200 dark:bg-sky-900/50 dark:text-sky-300' },
    REVIEW: { label: 'در انتظار تایید', badge: 'bg-amber-100 text-amber-700 border-amber-200 dark:bg-amber-900/50 dark:text-amber-300' },
    DONE: { label: 'تکمیل‌شده', badge: 'bg-emerald-100 text-emerald-700 border-emerald-200 dark:bg-emerald-900/50 dark:text-emerald-300' },
    BLOCKED: { label: 'متوقف / دارای مانع', badge: 'bg-rose-100 text-rose-700 border-rose-200 dark:bg-rose-900/50 dark:text-rose-300' },
};

const PRIORITY_META: Record<ActivityTaskPriority, { label: string; badge: string }> = {
    LOW: { label: 'کم', badge: 'bg-slate-100 text-slate-600' },
    MEDIUM: { label: 'عادی', badge: 'bg-sky-50 text-sky-700' },
    HIGH: { label: 'مهم', badge: 'bg-amber-50 text-amber-700' },
    URGENT: { label: 'فوری', badge: 'bg-rose-100 text-rose-700 font-black' },
};

const CHART_COLORS = ['#0ea5e9', '#10b981', '#8b5cf6', '#f59e0b', '#ec4899', '#14b8a6', '#f43f5e', '#6366f1'];

const ActivityManagementPage: React.FC<ActivityManagementPageProps> = ({ loggedInUser, onNavigateToOrgChart }) => {
    const [activeTab, setActiveTab] = useState<'quick' | 'team' | 'tasks' | 'timesheet' | 'analytics'>('quick');
    const [loading, setLoading] = useState<boolean>(true);
    const [dailyFeedScope, setDailyFeedScope] = useState<'ALL' | 'PERSON'>('ALL');
    const [timesheetStaffFilter, setTimesheetStaffFilter] = useState<string>('ALL');

    const [orgNodes, setOrgNodes] = useState<OrgChartNode[]>([]);
    const [staffUsers, setStaffUsers] = useState<StaffUser[]>([]);
    const [projects, setProjects] = useState<ActivityProject[]>([]);
    const [tasks, setTasks] = useState<ActivityTask[]>([]);
    const [logs, setLogs] = useState<ActivityLogEntry[]>([]);

    // Active User Context (defaults to loggedInUser; admins/managers can switch or log for subordinates)
    const [selectedUsername, setSelectedUsername] = useState<string>(loggedInUser?.username || '');
    const [selectedDateJalali, setSelectedDateJalali] = useState<string>(() => getTodayJalali());
    const [quickDurationMinutes, setQuickDurationMinutes] = useState<number>(60);
    const [quickActivityType, setQuickActivityType] = useState<ActivityLogType>('TASK');
    const [quickWorkLocation, setQuickWorkLocation] = useState<ActivityWorkLocation>('ONSITE');
    const [quickProjectId, setQuickProjectId] = useState<string>('prj_sales_crm');
    const [customQuickTitle, setCustomQuickTitle] = useState<string>('');
    const [customQuickNote, setCustomQuickNote] = useState<string>('');
    const [selectedPresetCatId, setSelectedPresetCatId] = useState<string>('ALL');
    const [presetSearch, setPresetSearch] = useState<string>('');
    const [autoApplyPresetMeta, setAutoApplyPresetMeta] = useState<boolean>(true);

    // Live Work Timer
    const [activeTimer, setActiveTimer] = useState<ActiveWorkTimer | null>(() => getActiveWorkTimer());
    const [timerTick, setTimerTick] = useState<number>(Date.now());

    // Timesheet Week Navigation
    const [weekAnchorJalali, setWeekAnchorJalali] = useState<string>(() => getTodayJalali());
    const [selectedTimesheetCell, setSelectedTimesheetCell] = useState<{ username: string; dateJalali: string } | null>(null);

    // Task Board Filters
    const [taskDeptFilter, setTaskDeptFilter] = useState<string>('ALL');
    const [taskStatusFilter, setTaskStatusFilter] = useState<string>('ALL');
    const [taskAssigneeFilter, setTaskAssigneeFilter] = useState<string>('ALL');

    // Analytics Scope
    const [analyticsRange, setAnalyticsRange] = useState<'week' | 'month' | 'all'>('week');

    // Modals
    const [isTaskModalOpen, setIsTaskModalOpen] = useState<boolean>(false);
    const [newTaskTitle, setNewTaskTitle] = useState<string>('');
    const [newTaskDesc, setNewTaskDesc] = useState<string>('');
    const [newTaskProjectId, setNewTaskProjectId] = useState<string>('prj_sales_crm');
    const [newTaskAssignee, setNewTaskAssignee] = useState<string>('');
    const [newTaskType, setNewTaskType] = useState<ActivityTaskType>('ASSIGNED_TASK');
    const [newTaskPriority, setNewTaskPriority] = useState<ActivityTaskPriority>('MEDIUM');
    const [newTaskDueDate, setNewTaskDueDate] = useState<string>(() => getTodayJalali());
    const [newTaskEstMinutes, setNewTaskEstMinutes] = useState<number>(60);

    const [isProjectModalOpen, setIsProjectModalOpen] = useState<boolean>(false);
    const [newProjectName, setNewProjectName] = useState<string>('');
    const [newProjectCode, setNewProjectCode] = useState<string>('');
    const [newProjectDept, setNewProjectDept] = useState<string>(ORG_DEPARTMENTS[1].name);
    const [newProjectCategory, setNewProjectCategory] = useState<ActivityProjectCategory>('PROJECT');
    const [newProjectBudgetHours, setNewProjectBudgetHours] = useState<number>(100);

    const [voipSettings, setVoipSettings] = useState<VoipActivitySyncSettings>(() => getVoipSyncSettings());
    const [voipSyncing, setVoipSyncing] = useState<boolean>(false);
    const [voipSummaryByUsername, setVoipSummaryByUsername] = useState<Record<string, StaffVoipSummary>>({});
    const [voipLastSyncedAt, setVoipLastSyncedAt] = useState<string | null>(null);

    const [toast, setToast] = useState<{ message: string; type: 'success' | 'error' } | null>(null);

    const showToast = (message: string, type: 'success' | 'error') => {
        setToast({ message, type });
        setTimeout(() => setToast(null), 3000);
    };

    const mergePersonnelSnapshot = useCallback(
        (orgRes: OrgChartNode[], staffRes: StaffUser[]) => {
            const byUsername = new Map<
                string,
                {
                    username: string;
                    fullName: string;
                    positionTitle: string;
                    department: string;
                    weeklyCapacityHours: number;
                    quickPresets: string[];
                }
            >();
            staffRes.forEach((s) => {
                if (!s.username) return;
                byUsername.set(s.username.toLowerCase(), {
                    username: s.username,
                    fullName: (s.fullName || s.full_name || s.username).trim(),
                    positionTitle: s.roleTitle || 'کارمند',
                    department: ORG_DEPARTMENTS[1].name,
                    weeklyCapacityHours: 44,
                    quickPresets: getPresetsForDepartment(ORG_DEPARTMENTS[1].name),
                });
            });
            orgRes.forEach((n) => {
                if (!n.username) return;
                const key = n.username.toLowerCase();
                const existing = byUsername.get(key);
                byUsername.set(key, {
                    username: n.username,
                    fullName: n.fullName || existing?.fullName || n.username,
                    positionTitle: n.positionTitle,
                    department: n.department,
                    weeklyCapacityHours: n.weeklyCapacityHours || 44,
                    quickPresets:
                        n.quickTaskPresets && n.quickTaskPresets.length > 0
                            ? n.quickTaskPresets
                            : getPresetsForDepartment(n.department),
                });
            });
            return Array.from(byUsername.values());
        },
        []
    );

    const runVoipExtraction = useCallback(
        async (
            baseLogs: ActivityLogEntry[],
            orgRes: OrgChartNode[],
            staffRes: StaffUser[],
            prjRes: ActivityProject[],
            settingsToUse: VoipActivitySyncSettings,
            forceFetchLive: boolean
        ) => {
            setVoipSyncing(true);
            try {
                const personnelSnapshot = mergePersonnelSnapshot(orgRes, staffRes);
                const res = await syncVoipActivitiesIntoLogs({
                    existingLogs: baseLogs,
                    staffUsers: staffRes,
                    orgNodes: orgRes,
                    personnel: personnelSnapshot,
                    projects: prjRes,
                    settings: settingsToUse,
                    forceFetchLive,
                });
                setVoipSummaryByUsername(res.summaryByUsername);
                setVoipLastSyncedAt(res.syncedAtIso);

                const serializedPrev = JSON.stringify(baseLogs.map((l) => [l.id, l.durationMinutes, l.voipCallCount]));
                const serializedNext = JSON.stringify(res.nextLogs.map((l) => [l.id, l.durationMinutes, l.voipCallCount]));
                if (serializedPrev !== serializedNext) {
                    await saveAllActivityLogs(res.nextLogs);
                    setLogs(res.nextLogs);
                }
                return res;
            } catch (e) {
                console.warn('VOIP activity auto-sync failed:', e);
                return null;
            } finally {
                setVoipSyncing(false);
            }
        },
        [mergePersonnelSnapshot]
    );

    const loadAll = useCallback(async () => {
        setLoading(true);
        try {
            const [orgRes, staffRes, prjRes, taskRes, logRes] = await Promise.all([
                loadOrgNodes(),
                getStaffUsers().catch(() => [] as StaffUser[]),
                loadActivityProjects(),
                loadActivityTasks(),
                loadActivityLogs(),
            ]);
            setOrgNodes(orgRes);
            setStaffUsers(staffRes);
            setProjects(prjRes);
            setTasks(taskRes);
            setLogs(logRes);
            // Automatically extract VOIP call answering telemetry without manual entry
            runVoipExtraction(logRes, orgRes, staffRes, prjRes, getVoipSyncSettings(), false);
        } finally {
            setLoading(false);
        }
    }, [runVoipExtraction]);

    useEffect(() => {
        loadAll();
        const onOrg = () => loadOrgNodes().then(setOrgNodes);
        const onAct = () => {
            loadActivityProjects().then(setProjects);
            loadActivityTasks().then(setTasks);
            loadActivityLogs().then(setLogs);
        };
        window.addEventListener(ORG_CHART_UPDATED_EVENT, onOrg);
        window.addEventListener(ACTIVITY_DATA_UPDATED_EVENT, onAct);
        window.addEventListener('storage', onAct);
        return () => {
            window.removeEventListener(ORG_CHART_UPDATED_EVENT, onOrg);
            window.removeEventListener(ACTIVITY_DATA_UPDATED_EVENT, onAct);
            window.removeEventListener('storage', onAct);
        };
    }, [loadAll]);

    useEffect(() => {
        if (loggedInUser?.username && !selectedUsername) {
            setSelectedUsername(loggedInUser.username);
        }
    }, [loggedInUser?.username, selectedUsername]);

    useEffect(() => {
        if (!activeTimer) return;
        const t = setInterval(() => setTimerTick(Date.now()), 1000);
        return () => clearInterval(t);
    }, [activeTimer]);

    // Unified Staff Directory merged from Org Chart + StaffUsers
    const personnelList = useMemo(() => {
        const byUsername = new Map<
            string,
            {
                username: string;
                fullName: string;
                positionTitle: string;
                department: string;
                weeklyCapacityHours: number;
                quickPresets: string[];
            }
        >();

        staffUsers.forEach((s) => {
            if (!s.username) return;
            byUsername.set(s.username.toLowerCase(), {
                username: s.username,
                fullName: (s.fullName || s.full_name || s.username).trim(),
                positionTitle: s.roleTitle || 'کارمند',
                department: ORG_DEPARTMENTS[1].name,
                weeklyCapacityHours: IRAN_STANDARD_WEEKLY_HOURS,
                quickPresets: getPresetsForDepartment(ORG_DEPARTMENTS[1].name),
            });
        });

        orgNodes.forEach((n) => {
            if (!n.username) return;
            const key = n.username.toLowerCase();
            const existing = byUsername.get(key);
            byUsername.set(key, {
                username: n.username,
                fullName: n.fullName || existing?.fullName || n.username,
                positionTitle: n.positionTitle,
                department: n.department,
                weeklyCapacityHours: n.weeklyCapacityHours || IRAN_STANDARD_WEEKLY_HOURS,
                quickPresets:
                    n.quickTaskPresets && n.quickTaskPresets.length > 0
                        ? n.quickTaskPresets
                        : getPresetsForDepartment(n.department),
            });
        });

        if (loggedInUser?.username && !byUsername.has(loggedInUser.username.toLowerCase())) {
            byUsername.set(loggedInUser.username.toLowerCase(), {
                username: loggedInUser.username,
                fullName: (loggedInUser.full_name || loggedInUser.username).trim(),
                positionTitle: loggedInUser.isAdmin === 1 ? 'مدیر سیستم' : 'پرسنل',
                department: ORG_DEPARTMENTS[1].name,
                weeklyCapacityHours: IRAN_STANDARD_WEEKLY_HOURS,
                quickPresets: getPresetsForDepartment(ORG_DEPARTMENTS[1].name),
            });
        }

        return Array.from(byUsername.values()).sort((a, b) => a.fullName.localeCompare(b.fullName, 'fa'));
    }, [orgNodes, staffUsers, loggedInUser]);

    const isAdmin = useMemo(() => {
        if (loggedInUser?.isAdmin === 1 || loggedInUser?.permission_level === 0) return true;
        const uLower = (loggedInUser?.username || '').toLowerCase();
        if (!uLower) return false;
        const matchedStaff = staffUsers.find((s) => (s.username || '').toLowerCase() === uLower);
        if (
            matchedStaff?.role === 'ADMIN' ||
            (matchedStaff?.userLevel ?? 0) >= 8 ||
            matchedStaff?.roleId === 'software-author' ||
            matchedStaff?.roleId === 'management' ||
            matchedStaff?.roleId === 'super-admin'
        ) {
            return true;
        }
        const matchedNode = orgNodes.find((n) => (n.username || '').toLowerCase() === uLower);
        return (matchedNode?.level ?? 0) >= 9;
    }, [loggedInUser, staffUsers, orgNodes]);

    const subordinateUsernames = useMemo(() => {
        if (!loggedInUser?.username) return new Set<string>();
        return getSubordinateUsernames(orgNodes, loggedInUser.username);
    }, [loggedInUser?.username, orgNodes]);

    const isAdminOrManager = useMemo(() => {
        return isAdmin || subordinateUsernames.size > 0;
    }, [isAdmin, subordinateUsernames]);

    const accessiblePersonnelList = useMemo(() => {
        if (isAdmin) return personnelList;
        const selfLower = (loggedInUser?.username || '').toLowerCase();
        const subLowers = new Set(Array.from(subordinateUsernames).map((u) => u.toLowerCase()));
        const filtered = personnelList.filter((p) => {
            const u = p.username.toLowerCase();
            return u === selfLower || subLowers.has(u);
        });
        return filtered.length > 0 ? filtered : personnelList;
    }, [isAdmin, personnelList, loggedInUser?.username, subordinateUsernames]);

    const activePerson = useMemo(() => {
        const list = accessiblePersonnelList.length > 0 ? accessiblePersonnelList : personnelList;
        const key = (selectedUsername || loggedInUser?.username || '').toLowerCase();
        return (
            list.find((p) => p.username.toLowerCase() === key) ||
            list[0] || {
                username: loggedInUser?.username || 'staff',
                fullName: loggedInUser?.full_name || loggedInUser?.username || 'کاربر',
                positionTitle: 'کارمند',
                department: ORG_DEPARTMENTS[1].name,
                weeklyCapacityHours: IRAN_STANDARD_WEEKLY_HOURS,
                quickPresets: getPresetsForDepartment(ORG_DEPARTMENTS[1].name),
            }
        );
    }, [accessiblePersonnelList, personnelList, selectedUsername, loggedInUser]);

    const visibleLogs = useMemo(() => {
        if (isAdmin) return logs;
        const selfLower = (loggedInUser?.username || '').toLowerCase();
        const subLowers = new Set(Array.from(subordinateUsernames).map((u) => u.toLowerCase()));
        return logs.filter((l) => {
            const u = (l.username || '').toLowerCase();
            return u === selfLower || subLowers.has(u);
        });
    }, [isAdmin, logs, loggedInUser?.username, subordinateUsernames]);

    const visibleTasks = useMemo(() => {
        if (isAdmin) return tasks;
        const selfLower = (loggedInUser?.username || '').toLowerCase();
        const subLowers = new Set(Array.from(subordinateUsernames).map((u) => u.toLowerCase()));
        return tasks.filter((t) => {
            const assignee = (t.assigneeUsername || '').toLowerCase();
            const assigner = (t.assignedByUsername || '').toLowerCase();
            return assignee === selfLower || assigner === selfLower || subLowers.has(assignee);
        });
    }, [isAdmin, tasks, loggedInUser?.username, subordinateUsernames]);

    // Auto-select default project matching active person's department when switching person
    useEffect(() => {
        const deptProject = projects.find((p) => p.department === activePerson.department && p.status === 'ACTIVE');
        if (deptProject) {
            setQuickProjectId(deptProject.id);
            setNewTaskProjectId(deptProject.id);
        }
    }, [activePerson.department, projects]);

    const projectsById = useMemo(() => new Map(projects.map((p) => [p.id, p])), [projects]);

    // --- Quick Instant 1-Click Logging Engine ---

    const logQuickActivity = async (params: {
        title: string;
        durationMinutes?: number;
        projectId?: string;
        taskId?: string;
        taskCode?: string;
        activityType?: ActivityLogType;
        workLocation?: ActivityWorkLocation;
        dateJalali?: string;
        note?: string;
        markTaskDone?: boolean;
    }) => {
        const mins = Math.max(5, params.durationMinutes ?? quickDurationMinutes);
        const targetDate = normalizeJalaliDate(params.dateJalali || selectedDateJalali);
        const prj = projectsById.get(params.projectId || quickProjectId) || projects[0];

        // Calculate already logged minutes on this date for Iran daily standard overtime detection
        const existingDayMinutes = logs
            .filter(
                (l) =>
                    l.username.toLowerCase() === activePerson.username.toLowerCase() &&
                    l.dateJalali === targetDate
            )
            .reduce((s, l) => s + l.durationMinutes, 0);

        const isOvertime = existingDayMinutes + mins > IRAN_STANDARD_DAILY_6DAY_MINUTES;
        const nowIso = new Date().toISOString();

        const newEntry: ActivityLogEntry = {
            id: `act_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
            taskId: params.taskId,
            taskCode: params.taskCode,
            taskTitle: params.title.trim(),
            projectId: prj?.id || 'prj_sales_crm',
            department: prj?.department || activePerson.department,
            activityType: params.activityType || quickActivityType,
            username: activePerson.username,
            fullName: activePerson.fullName,
            positionTitle: activePerson.positionTitle,
            dateJalali: targetDate,
            durationMinutes: mins,
            workLocation: params.workLocation || quickWorkLocation,
            isOvertime,
            status: 'COMPLETED',
            approvalStatus: isAdminOrManager && activePerson.username === loggedInUser?.username ? 'APPROVED' : 'PENDING',
            note: params.note?.trim() || undefined,
            createdAt: nowIso,
            updatedAt: nowIso,
        };

        const nextLogs = [newEntry, ...logs];
        await saveAllActivityLogs(nextLogs);
        setLogs(nextLogs);

        // If tied to an ActivityTask, auto-advance its status!
        if (params.taskId) {
            const nextTasks = tasks.map((t) => {
                if (t.id !== params.taskId) return t;
                const nextStatus: ActivityTaskStatus = params.markTaskDone
                    ? 'DONE'
                    : t.status === 'TODO'
                    ? 'IN_PROGRESS'
                    : t.status;
                return { ...t, status: nextStatus, updatedAt: nowIso };
            });
            await saveAllActivityTasks(nextTasks);
            setTasks(nextTasks);
        }

        showToast(
            `«${params.title}» (${formatMinutesToPersonHoursFa(mins)}) در تاریخ ${targetDate} ثبت شد`,
            'success'
        );
    };

    const handleCustomQuickSubmit = async (e: React.FormEvent) => {
        e.preventDefault();
        if (!customQuickTitle.trim()) return;
        await logQuickActivity({
            title: customQuickTitle,
            note: customQuickNote,
        });
        setCustomQuickTitle('');
        setCustomQuickNote('');
    };

    // --- Live Timer Controls ---
    const handleStartTimer = (params: {
        taskId?: string;
        taskCode?: string;
        title: string;
        projectId?: string;
        activityType?: ActivityLogType;
    }) => {
        const prj = projectsById.get(params.projectId || quickProjectId) || projects[0];
        const nextTimer: ActiveWorkTimer = {
            startedAtMs: Date.now(),
            taskId: params.taskId,
            taskCode: params.taskCode,
            taskTitle: params.title,
            projectId: prj?.id || 'prj_sales_crm',
            department: prj?.department || activePerson.department,
            activityType: params.activityType || quickActivityType,
            workLocation: quickWorkLocation,
            username: activePerson.username,
        };
        saveActiveWorkTimer(nextTimer);
        setActiveTimer(nextTimer);
        setTimerTick(Date.now());
        showToast(`تایمر کار «${params.title}» روشن شد`, 'success');
    };

    const handleStopAndLogTimer = async () => {
        if (!activeTimer) return;
        const elapsedMins = Math.max(5, Math.round((Date.now() - activeTimer.startedAtMs) / 60000));
        await logQuickActivity({
            title: activeTimer.taskTitle,
            durationMinutes: elapsedMins,
            projectId: activeTimer.projectId,
            taskId: activeTimer.taskId,
            taskCode: activeTimer.taskCode,
            activityType: activeTimer.activityType,
            workLocation: activeTimer.workLocation,
            dateJalali: getTodayJalali(),
        });
        saveActiveWorkTimer(null);
        setActiveTimer(null);
    };

    // --- Task Creation & Status Changes ---
    const openNewTaskModal = () => {
        setNewTaskTitle('');
        setNewTaskDesc('');
        setNewTaskAssignee(activePerson.username);
        setNewTaskType('ASSIGNED_TASK');
        setNewTaskPriority('MEDIUM');
        setNewTaskDueDate(selectedDateJalali);
        setNewTaskEstMinutes(60);
        setIsTaskModalOpen(true);
    };

    const handleCreateTask = async (e: React.FormEvent) => {
        e.preventDefault();
        if (!newTaskTitle.trim()) return;
        const assignee = personnelList.find((p) => p.username === newTaskAssignee) || activePerson;
        const prj = projectsById.get(newTaskProjectId) || projects[0];
        const nowIso = new Date().toISOString();
        const code = `TSK-${1001 + tasks.length}`;

        const task: ActivityTask = {
            id: `tsk_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
            code,
            title: newTaskTitle.trim(),
            description: newTaskDesc.trim() || undefined,
            projectId: prj?.id || 'prj_sales_crm',
            department: prj?.department || assignee.department,
            taskType: newTaskType,
            priority: newTaskPriority,
            status: 'TODO',
            assigneeUsername: assignee.username,
            assigneeFullName: assignee.fullName,
            assigneePosition: assignee.positionTitle,
            assignedByUsername: loggedInUser?.username || assignee.username,
            assignedByFullName: loggedInUser?.full_name || loggedInUser?.username || assignee.fullName,
            assignedDateJalali: getTodayJalali(),
            dueDateJalali: normalizeJalaliDate(newTaskDueDate),
            estimatedMinutes: Math.max(15, Number(newTaskEstMinutes) || 60),
            createdAt: nowIso,
            updatedAt: nowIso,
        };

        const nextTasks = [task, ...tasks];
        await saveAllActivityTasks(nextTasks);
        setTasks(nextTasks);
        setIsTaskModalOpen(false);
        showToast(`وظیفه ${code} به ${assignee.fullName} تخصیص داده شد`, 'success');
    };

    const handleUpdateTaskStatus = async (taskId: string, status: ActivityTaskStatus) => {
        const nextTasks = tasks.map((t) =>
            t.id === taskId ? { ...t, status, updatedAt: new Date().toISOString() } : t
        );
        await saveAllActivityTasks(nextTasks);
        setTasks(nextTasks);
    };

    const handleDeleteTask = async (taskId: string) => {
        const nextTasks = tasks.filter((t) => t.id !== taskId);
        await saveAllActivityTasks(nextTasks);
        setTasks(nextTasks);
        showToast('وظیفه حذف شد', 'success');
    };

    // --- Project Creation ---
    const handleCreateProject = async (e: React.FormEvent) => {
        e.preventDefault();
        if (!newProjectName.trim()) return;
        const deptMeta = ORG_DEPARTMENTS.find((d) => d.name === newProjectDept) || ORG_DEPARTMENTS[0];
        const nowIso = new Date().toISOString();
        const prj: ActivityProject = {
            id: `prj_${Date.now()}`,
            code: newProjectCode.trim() || `PRJ-${String(projects.length + 1).padStart(2, '0')}`,
            name: newProjectName.trim(),
            department: newProjectDept,
            category: newProjectCategory,
            budgetHours: Math.max(1, Number(newProjectBudgetHours) || 100),
            status: 'ACTIVE',
            color: deptMeta.color,
            ownerUsername: loggedInUser?.username,
            createdAt: nowIso,
            updatedAt: nowIso,
        };
        const nextProjects = [...projects, prj];
        await saveAllActivityProjects(nextProjects);
        setProjects(nextProjects);
        setQuickProjectId(prj.id);
        setIsProjectModalOpen(false);
        setNewProjectName('');
        setNewProjectCode('');
        showToast(`پروژه «${prj.name}» ایجاد شد`, 'success');
    };

    // --- Log Approval & Deletion ---
    const handleApproveLog = async (logId: string, approvalStatus: ActivityApprovalStatus) => {
        const nowIso = new Date().toISOString();
        const nextLogs = logs.map((l) =>
            l.id === logId
                ? {
                      ...l,
                      approvalStatus,
                      approvedByUsername: loggedInUser?.username,
                      approvedAt: nowIso,
                      updatedAt: nowIso,
                  }
                : l
        );
        await saveAllActivityLogs(nextLogs);
        setLogs(nextLogs);
    };

    const handleApproveAllPendingInWeek = async () => {
        const weekSet = new Set(weekDays.map((d) => d.dateJalali));
        const nowIso = new Date().toISOString();
        let count = 0;
        const nextLogs = logs.map((l) => {
            const canApprove = isAdmin || subordinateUsernames.has(l.username);
            if (canApprove && l.approvalStatus === 'PENDING' && weekSet.has(l.dateJalali)) {
                count++;
                return {
                    ...l,
                    approvalStatus: 'APPROVED' as ActivityApprovalStatus,
                    approvedByUsername: loggedInUser?.username,
                    approvedAt: nowIso,
                    updatedAt: nowIso,
                };
            }
            return l;
        });
        if (count === 0) {
            showToast('مورد در انتظار تایید در این هفته وجود ندارد', 'error');
            return;
        }
        await saveAllActivityLogs(nextLogs);
        setLogs(nextLogs);
        showToast(`${count.toLocaleString('fa-IR')} گزارش فعالیت تایید شد`, 'success');
    };

    const handleBulkApproveIds = async (logIds: string[]) => {
        if (logIds.length === 0) return;
        const idSet = new Set(logIds);
        const nowIso = new Date().toISOString();
        let count = 0;
        const nextLogs = logs.map((l) => {
            if (idSet.has(l.id) && l.approvalStatus !== 'APPROVED') {
                count++;
                return {
                    ...l,
                    approvalStatus: 'APPROVED' as ActivityApprovalStatus,
                    approvedByUsername: loggedInUser?.username,
                    approvedAt: nowIso,
                    updatedAt: nowIso,
                };
            }
            return l;
        });
        if (count === 0) return;
        await saveAllActivityLogs(nextLogs);
        setLogs(nextLogs);
        showToast(`${count.toLocaleString('fa-IR')} فعالیت همکاران تایید شد`, 'success');
    };

    const handleDeleteLog = async (logId: string) => {
        const nextLogs = logs.filter((l) => l.id !== logId);
        await saveAllActivityLogs(nextLogs);
        setLogs(nextLogs);
        showToast('رکورد فعالیت حذف شد', 'success');
    };

    // --- Derived Computations & Analytics ---

    const todayJalali = getTodayJalali();
    const yesterdayJalali = useMemo(() => getOffsetJalali(-1), []);
    const weekDays = useMemo(() => getIranWeekDays(weekAnchorJalali), [weekAnchorJalali]);
    const currentWeekDays = useMemo(() => getIranWeekDays(todayJalali), [todayJalali]);

    const actualMinutesByTaskId = useMemo(() => {
        const map: Record<string, number> = {};
        logs.forEach((l) => {
            if (!l.taskId) return;
            map[l.taskId] = (map[l.taskId] || 0) + l.durationMinutes;
        });
        return map;
    }, [logs]);

    const activePersonOpenTasks = useMemo(() => {
        return visibleTasks.filter(
            (t) =>
                t.assigneeUsername.toLowerCase() === activePerson.username.toLowerCase() &&
                t.status !== 'DONE'
        );
    }, [visibleTasks, activePerson.username]);

    const activePersonSelectedDateLogs = useMemo(() => {
        const normDate = normalizeJalaliDate(selectedDateJalali);
        return visibleLogs.filter(
            (l) =>
                l.username.toLowerCase() === activePerson.username.toLowerCase() &&
                l.dateJalali === normDate
        );
    }, [visibleLogs, activePerson.username, selectedDateJalali]);

    const allVisibleSelectedDateLogs = useMemo(() => {
        const normDate = normalizeJalaliDate(selectedDateJalali);
        return visibleLogs.filter((l) => l.dateJalali === normDate);
    }, [visibleLogs, selectedDateJalali]);

    const otherStaffLogsCount = useMemo(() => {
        const selfLower = (loggedInUser?.username || '').toLowerCase();
        return visibleLogs.filter((l) => (l.username || '').toLowerCase() !== selfLower).length;
    }, [visibleLogs, loggedInUser?.username]);

    const activePersonSelectedDateMinutes = useMemo(
        () => activePersonSelectedDateLogs.reduce((s, l) => s + l.durationMinutes, 0),
        [activePersonSelectedDateLogs]
    );

    const activePersonWeekMinutes = useMemo(() => {
        const weekSet = new Set(currentWeekDays.map((d) => d.dateJalali));
        return visibleLogs
            .filter(
                (l) =>
                    l.username.toLowerCase() === activePerson.username.toLowerCase() &&
                    weekSet.has(l.dateJalali)
            )
            .reduce((s, l) => s + l.durationMinutes, 0);
    }, [visibleLogs, activePerson.username, currentWeekDays]);

    const filteredTasks = useMemo(() => {
        return visibleTasks.filter((t) => {
            if (taskDeptFilter !== 'ALL' && t.department !== taskDeptFilter) return false;
            if (taskStatusFilter !== 'ALL' && t.status !== taskStatusFilter) return false;
            if (taskAssigneeFilter !== 'ALL' && t.assigneeUsername !== taskAssigneeFilter) return false;
            return true;
        });
    }, [visibleTasks, taskDeptFilter, taskStatusFilter, taskAssigneeFilter]);

    // Analytics Scope Filtering
    const analyticsScopedLogs = useMemo(() => {
        if (analyticsRange === 'all') return visibleLogs;
        if (analyticsRange === 'week') {
            const weekSet = new Set(weekDays.map((d) => d.dateJalali));
            return visibleLogs.filter((l) => weekSet.has(l.dateJalali));
        }
        // 'month' -> same Jalali year/month prefix as todayJalali
        const ymPrefix = todayJalali.slice(0, 7); // jYYYY/jMM
        return visibleLogs.filter((l) => l.dateJalali.startsWith(ymPrefix));
    }, [visibleLogs, analyticsRange, weekDays, todayJalali]);

    const projectManHoursStats = useMemo(() => {
        const byProject = new Map<
            string,
            {
                project: ActivityProject;
                totalMinutes: number;
                missionMinutes: number;
                logsCount: number;
                contributors: Set<string>;
            }
        >();

        projects.forEach((p) => {
            byProject.set(p.id, {
                project: p,
                totalMinutes: 0,
                missionMinutes: 0,
                logsCount: 0,
                contributors: new Set<string>(),
            });
        });

        analyticsScopedLogs.forEach((l) => {
            const existing = byProject.get(l.projectId);
            if (existing) {
                existing.totalMinutes += l.durationMinutes;
                if (l.workLocation === 'FIELD_MISSION' || l.activityType === 'MISSION') {
                    existing.missionMinutes += l.durationMinutes;
                }
                existing.logsCount += 1;
                existing.contributors.add(l.username);
            }
        });

        return Array.from(byProject.values())
            .map((row) => {
                const hours = Number((row.totalMinutes / 60).toFixed(2));
                const missionHours = Number((row.missionMinutes / 60).toFixed(2));
                const budgetHours = row.project.budgetHours || 100;
                const budgetUsedPct = Math.round((hours / budgetHours) * 100);
                return {
                    ...row,
                    name: row.project.name,
                    shortName: row.project.code,
                    hours,
                    missionHours,
                    budgetHours,
                    budgetUsedPct,
                    contributorsCount: row.contributors.size,
                };
            })
            .sort((a, b) => b.totalMinutes - a.totalMinutes);
    }, [projects, analyticsScopedLogs]);

    const staffManHoursStats = useMemo(() => {
        return accessiblePersonnelList
            .map((p) => {
                const pLogs = analyticsScopedLogs.filter(
                    (l) => l.username.toLowerCase() === p.username.toLowerCase()
                );
                const totalMinutes = pLogs.reduce((s, l) => s + l.durationMinutes, 0);
                const missionMinutes = pLogs
                    .filter((l) => l.workLocation === 'FIELD_MISSION' || l.activityType === 'MISSION')
                    .reduce((s, l) => s + l.durationMinutes, 0);
                const meetingMinutes = pLogs
                    .filter((l) => l.activityType === 'MEETING')
                    .reduce((s, l) => s + l.durationMinutes, 0);
                const overtimeMinutes = pLogs
                    .filter((l) => l.isOvertime)
                    .reduce((s, l) => s + l.durationMinutes, 0);
                const totalHours = Number((totalMinutes / 60).toFixed(1));
                const capacityHours =
                    analyticsRange === 'month'
                        ? p.weeklyCapacityHours * 4
                        : p.weeklyCapacityHours;
                const utilizationPct = Math.round((totalHours / Math.max(1, capacityHours)) * 100);

                return {
                    ...p,
                    totalMinutes,
                    totalHours,
                    missionHours: Number((missionMinutes / 60).toFixed(1)),
                    meetingHours: Number((meetingMinutes / 60).toFixed(1)),
                    overtimeHours: Number((overtimeMinutes / 60).toFixed(1)),
                    logsCount: pLogs.length,
                    capacityHours,
                    utilizationPct,
                };
            })
            .sort((a, b) => b.totalMinutes - a.totalMinutes);
    }, [accessiblePersonnelList, analyticsScopedLogs, analyticsRange]);

    const departmentBreakdown = useMemo(() => {
        const map: Record<string, number> = {};
        analyticsScopedLogs.forEach((l) => {
            const dept = l.department || 'سایر';
            map[dept] = (map[dept] || 0) + l.durationMinutes;
        });
        return Object.entries(map)
            .map(([name, mins]) => ({ name, hours: Number((mins / 60).toFixed(1)) }))
            .sort((a, b) => b.hours - a.hours);
    }, [analyticsScopedLogs]);

    const categoryManHoursStats = useMemo(() => {
        const map: Record<string, { minutes: number; count: number; missionMinutes: number }> = {};
        ACTIVITY_PRESET_CATEGORIES.forEach((c) => {
            map[c.title] = { minutes: 0, count: 0, missionMinutes: 0 };
        });
        analyticsScopedLogs.forEach((l) => {
            const cat = getCategoryTitleForActivityTitle(l.taskTitle, l.department);
            if (!map[cat]) map[cat] = { minutes: 0, count: 0, missionMinutes: 0 };
            map[cat].minutes += l.durationMinutes;
            map[cat].count += 1;
            if (l.workLocation === 'FIELD_MISSION' || l.activityType === 'MISSION') {
                map[cat].missionMinutes += l.durationMinutes;
            }
        });
        const total = Object.values(map).reduce((s, r) => s + r.minutes, 0) || 1;
        return Object.entries(map)
            .map(([title, stat]) => ({
                title,
                hours: Number((stat.minutes / 60).toFixed(1)),
                missionHours: Number((stat.missionMinutes / 60).toFixed(1)),
                count: stat.count,
                sharePct: stat.minutes > 0 ? Math.round((stat.minutes / total) * 100) : 0,
            }))
            .sort((a, b) => b.hours - a.hours);
    }, [analyticsScopedLogs]);

    const overallAnalyticsKpis = useMemo(() => {
        const totalMinutes = analyticsScopedLogs.reduce((s, l) => s + l.durationMinutes, 0);
        const missionMinutes = analyticsScopedLogs
            .filter((l) => l.workLocation === 'FIELD_MISSION' || l.activityType === 'MISSION')
            .reduce((s, l) => s + l.durationMinutes, 0);
        const overtimeMinutes = analyticsScopedLogs
            .filter((l) => l.isOvertime)
            .reduce((s, l) => s + l.durationMinutes, 0);
        const completedTasks = visibleTasks.filter((t) => t.status === 'DONE').length;
        const completionRate = visibleTasks.length > 0 ? Math.round((completedTasks / visibleTasks.length) * 100) : 0;
        return {
            totalHours: Number((totalMinutes / 60).toFixed(1)),
            missionHours: Number((missionMinutes / 60).toFixed(1)),
            overtimeHours: Number((overtimeMinutes / 60).toFixed(1)),
            logsCount: analyticsScopedLogs.length,
            completionRate,
        };
    }, [analyticsScopedLogs, visibleTasks]);

    const handleExportTimesheetCsv = (customLogs?: ActivityLogEntry[]) => {
        const headers = [
            'تاریخ شمسی',
            'نام پرسنل',
            'نام کاربری',
            'سمت سازمانی',
            'واحد',
            'پروژه',
            'عنوان فعالیت / وظیفه',
            'نوع',
            'محل انجام',
            'منبع ثبت',
            'تعداد تماس VOIP',
            'مدت (دقیقه)',
            'نفر-ساعت',
            'اضافه‌کار',
            'وضعیت تایید',
            'توضیحات',
        ];
        const escape = (v: any) => `"${String(v ?? '').replace(/"/g, '""')}"`;

        const sourceRows = customLogs ?? analyticsScopedLogs;
        const rows = sourceRows.map((l) => {
            const prj = projectsById.get(l.projectId);
            const isVoip = l.source === 'VOIP_AUTO' || l.id.startsWith('voip_auto_');
            return [
                l.dateJalali,
                l.fullName,
                `@${l.username}`,
                l.positionTitle || '-',
                l.department,
                prj?.name || l.projectId,
                l.taskTitle,
                ACTIVITY_TYPE_META[l.activityType]?.label || l.activityType,
                WORK_LOCATION_META[l.workLocation]?.label || l.workLocation,
                isVoip ? 'خودکار از VOIP' : 'ثبت دستی / تایمر',
                l.voipCallCount ?? (isVoip ? 1 : 0),
                l.durationMinutes,
                (l.durationMinutes / 60).toFixed(2),
                l.isOvertime ? 'بله' : 'خیر',
                l.approvalStatus === 'APPROVED' ? 'تایید شده' : l.approvalStatus === 'REVISION_NEEDED' ? 'نیازمند اصلاح' : 'در انتظار',
                l.note || '',
            ]
                .map(escape)
                .join(',');
        });

        const csv = '\uFEFF' + [headers.map(escape).join(','), ...rows].join('\n');
        const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `activities_manhours_${todayJalali.replace(/\//g, '-')}.csv`;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        URL.revokeObjectURL(url);
        showToast('گزارش اکسل نفر-ساعت دانلود شد', 'success');
    };

    const elapsedTimerSeconds = activeTimer ? Math.max(0, Math.floor((timerTick - activeTimer.startedAtMs) / 1000)) : 0;
    const formatTimerClock = (sec: number) => {
        const h = Math.floor(sec / 3600);
        const m = Math.floor((sec % 3600) / 60);
        const s = sec % 60;
        return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
    };

    return (
        <div className="container mx-auto px-4 sm:px-6 lg:px-8 py-6 space-y-6">
            {/* Header & Standards Banner */}
            <div className="bg-white dark:bg-slate-800 rounded-2xl border border-slate-200 dark:border-slate-700 p-5 shadow-sm space-y-4">
                <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
                    <div className="flex items-start gap-3">
                        <div className="w-12 h-12 rounded-2xl bg-gradient-to-tr from-emerald-600 to-teal-500 text-white flex items-center justify-center shadow-lg shadow-emerald-500/20 shrink-0">
                            <ClipboardCheck className="w-6 h-6" />
                        </div>
                        <div>
                            <h1 className="text-xl font-black text-slate-800 dark:text-white">
                                مدیریت فعالیت‌ها، مأموریت‌ها و سنجش نفر-ساعت
                            </h1>
                            <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                                ثبت فوق‌سریع با کمترین کلیک • منطبق بر استاندارد کار ایران (۴۴ ساعت/هفته، تقویم شمسی و مأموریت) و استاندارد جهانی مدیریت پروژه (PMI / ISO Man-Hours)
                            </p>
                        </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                        <button
                            type="button"
                            disabled={voipSyncing}
                            onClick={async () => {
                                const res = await runVoipExtraction(logs, orgNodes, staffUsers, projects, voipSettings, true);
                                if (res) {
                                    showToast(
                                        `استخراج VOIP انجام شد (${res.totalCallsToday.toLocaleString('fa-IR')} تماس امروز • ${res.totalCallsWeek.toLocaleString('fa-IR')} تماس هفته)`,
                                        'success'
                                    );
                                }
                            }}
                            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-bold bg-cyan-50 dark:bg-cyan-950/40 text-cyan-700 dark:text-cyan-300 border border-cyan-200 dark:border-cyan-800 hover:bg-cyan-100 transition-colors disabled:opacity-60"
                        >
                            <RefreshCw className={`w-4 h-4 ${voipSyncing ? 'animate-spin' : ''}`} />
                            همگام‌سازی خودکار VOIP
                        </button>
                        {onNavigateToOrgChart && (
                            <button
                                type="button"
                                onClick={onNavigateToOrgChart}
                                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-bold bg-sky-50 dark:bg-sky-950/40 text-sky-700 dark:text-sky-300 border border-sky-200 dark:border-sky-800 hover:bg-sky-100 transition-colors"
                            >
                                <Network className="w-4 h-4" />
                                چارت سازمانی
                                <ArrowUpRight className="w-3.5 h-3.5" />
                            </button>
                        )}
                        <button
                            type="button"
                            onClick={openNewTaskModal}
                            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-bold bg-indigo-600 hover:bg-indigo-700 text-white shadow-sm transition-colors"
                        >
                            <Plus className="w-4 h-4" />
                            تعریف / تخصیص وظیفه
                        </button>
                        <button
                            type="button"
                            onClick={() => handleExportTimesheetCsv()}
                            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-bold bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-600 text-slate-700 dark:text-slate-200 hover:bg-slate-50 transition-colors"
                        >
                            <Download className="w-4 h-4" />
                            خروجی اکسل
                        </button>
                    </div>
                </div>

                {/* Live Timer Bar if Running */}
                {activeTimer && (
                    <div className="bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-300 dark:border-emerald-800 rounded-xl px-4 py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                        <div className="flex items-center gap-2.5 text-xs">
                            <span className="w-2.5 h-2.5 rounded-full bg-emerald-500 animate-ping" />
                            <span className="font-black text-emerald-800 dark:text-emerald-200">
                                در حال انجام کار: «{activeTimer.taskTitle}»
                            </span>
                            <span className="font-mono text-sm font-black text-emerald-700 dark:text-emerald-300 bg-white dark:bg-slate-900 px-2.5 py-0.5 rounded-lg border border-emerald-200" dir="ltr">
                                {formatTimerClock(elapsedTimerSeconds)}
                            </span>
                        </div>
                        <button
                            type="button"
                            onClick={handleStopAndLogTimer}
                            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-xs font-bold bg-rose-600 hover:bg-rose-700 text-white shadow-sm"
                        >
                            <Square className="w-3.5 h-3.5 fill-current" />
                            توقف و ثبت خودکار زمان
                        </button>
                    </div>
                )}

                {/* Navigation Tabs + Active Staff Selector */}
                <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 pt-2 border-t border-slate-100 dark:border-slate-700">
                    <div className="flex flex-wrap gap-1.5 bg-slate-100 dark:bg-slate-900 p-1 rounded-xl">
                        {[
                            { id: 'quick', label: 'ثبت سریع (۱ کلیکی)', icon: <Zap className="w-4 h-4" /> },
                            ...(isAdminOrManager
                                ? [
                                      {
                                          id: 'team',
                                          label: `فعالیت سایر کارمندان (${otherStaffLogsCount.toLocaleString('fa-IR')})`,
                                          icon: <Users className="w-4 h-4" />,
                                      },
                                  ]
                                : []),
                            { id: 'tasks', label: `کارتابل وظایف (${visibleTasks.filter((t) => t.status !== 'DONE').length.toLocaleString('fa-IR')})`, icon: <ListTodo className="w-4 h-4" /> },
                            { id: 'timesheet', label: 'تایم‌شیت هفتگی و تایید', icon: <Calendar className="w-4 h-4" /> },
                            { id: 'analytics', label: 'نفر-ساعت پروژه‌ها و پرسنل', icon: <BarChart3 className="w-4 h-4" /> },
                        ].map((tab) => (
                            <button
                                key={tab.id}
                                type="button"
                                onClick={() => setActiveTab(tab.id as any)}
                                className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-bold transition-all ${
                                    activeTab === tab.id
                                        ? 'bg-white dark:bg-slate-800 text-emerald-700 dark:text-emerald-300 shadow-sm'
                                        : 'text-slate-600 dark:text-slate-400 hover:text-slate-900'
                                }`}
                            >
                                {tab.icon}
                                {tab.label}
                            </button>
                        ))}
                    </div>

                    {/* Person Switcher linked to Org Chart */}
                    <div className="flex flex-wrap items-center gap-2 text-xs">
                        {isAdminOrManager && (
                            <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 font-extrabold text-[11px] border border-emerald-200/70 dark:border-emerald-800">
                                <ShieldCheck className="w-3.5 h-3.5" />
                                {isAdmin ? 'دسترسی ادمین (مشاهده همه کارمندان)' : 'سرپرست واحد'}
                            </span>
                        )}
                        <span className="text-slate-500 dark:text-slate-400 font-bold">پرسنل فعال:</span>
                        <select
                            value={activePerson.username}
                            onChange={(e) => setSelectedUsername(e.target.value)}
                            className="px-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 font-bold text-slate-800 dark:text-slate-100"
                        >
                            {accessiblePersonnelList.map((p) => (
                                <option key={p.username} value={p.username}>
                                    {p.fullName} — {p.positionTitle} (@{p.username})
                                </option>
                            ))}
                        </select>
                    </div>
                </div>
            </div>

            {loading ? (
                <div className="flex justify-center py-20">
                    <Spinner />
                </div>
            ) : (
                <>
                    {/* ==================== TAB 1: ZERO-TYPING QUICK LOGGER ==================== */}
                    {activeTab === 'quick' && (
                        <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
                            {/* Left/Main Quick Action Panel */}
                            <div className="xl:col-span-8 space-y-5">
                                {/* Person Progress Strip */}
                                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                                    <div className="bg-white dark:bg-slate-800 rounded-2xl border border-slate-200 dark:border-slate-700 p-4">
                                        <div className="text-[11px] text-slate-500 font-bold">ثبت‌شده در تاریخ انتخابی ({selectedDateJalali})</div>
                                        <div className="text-lg font-black text-sky-600 dark:text-sky-400 mt-1">
                                            {formatMinutesToPersonHoursFa(activePersonSelectedDateMinutes)}
                                        </div>
                                        <div className="text-[10px] text-slate-400 mt-1">
                                            استاندارد روزانه ایران: ۷ ساعت و ۲۰ دقیقه
                                        </div>
                                    </div>
                                    <div className="bg-white dark:bg-slate-800 rounded-2xl border border-slate-200 dark:border-slate-700 p-4">
                                        <div className="text-[11px] text-slate-500 font-bold">کارکرد هفته جاری ({activePerson.fullName})</div>
                                        <div className="text-lg font-black text-emerald-600 dark:text-emerald-400 mt-1">
                                            {formatMinutesCompact(activePersonWeekMinutes)} / {activePerson.weeklyCapacityHours.toLocaleString('fa-IR')} ساعت
                                        </div>
                                        <div className="h-1.5 w-full bg-slate-100 dark:bg-slate-700 rounded-full mt-2 overflow-hidden">
                                            <div
                                                className="h-full bg-emerald-500 rounded-full"
                                                style={{
                                                    width: `${Math.min(
                                                        100,
                                                        Math.round((activePersonWeekMinutes / 60 / activePerson.weeklyCapacityHours) * 100)
                                                    )}%`,
                                                }}
                                            />
                                        </div>
                                    </div>
                                    <div className="bg-white dark:bg-slate-800 rounded-2xl border border-slate-200 dark:border-slate-700 p-4">
                                        <div className="text-[11px] text-slate-500 font-bold">واحد و سمت از چارت سازمانی</div>
                                        <div className="text-sm font-black text-slate-800 dark:text-white mt-1 truncate">
                                            {activePerson.positionTitle}
                                        </div>
                                        <div className="text-[11px] text-indigo-600 dark:text-indigo-400 font-bold mt-0.5 truncate">
                                            {activePerson.department}
                                        </div>
                                    </div>
                                </div>

                                {/* Automatic VOIP Phone Answering Sync Banner */}
                                {(() => {
                                    const voipStat = voipSummaryByUsername[activePerson.username.toLowerCase()];
                                    const todayCalls = voipStat?.todayCalls || 0;
                                    const weekCalls = Math.max(voipStat?.weekCalls || 0, voipStat?.scoreWeekCalls || 0);
                                    const weekMins = voipStat?.weekMinutes || 0;
                                    return (
                                        <div className="bg-gradient-to-l from-cyan-50 to-sky-50/70 dark:from-cyan-950/30 dark:to-slate-800 rounded-2xl border border-cyan-200 dark:border-cyan-800/80 p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
                                            <div className="flex items-start gap-3">
                                                <div className="w-10 h-10 rounded-xl bg-cyan-600 text-white flex items-center justify-center shrink-0 shadow-sm">
                                                    <PhoneCall className="w-5 h-5" />
                                                </div>
                                                <div className="space-y-1">
                                                    <div className="flex flex-wrap items-center gap-2">
                                                        <h3 className="text-xs font-black text-slate-800 dark:text-white">
                                                            استخراج خودکار پاسخگویی تلفن از VOIP (بدون نیاز به ثبت دستی)
                                                        </h3>
                                                        <span
                                                            className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${
                                                                voipSettings.enabled
                                                                    ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-900/50 dark:text-emerald-300'
                                                                    : 'bg-slate-200 text-slate-600'
                                                            }`}
                                                        >
                                                            {voipSettings.enabled ? 'پایش خودکار فعال' : 'متوقف'}
                                                        </span>
                                                    </div>
                                                    <p className="text-[11px] text-slate-600 dark:text-slate-300">
                                                        تماس‌های موفق {activePerson.fullName}:{' '}
                                                        <span className="font-black text-cyan-700 dark:text-cyan-300">
                                                            امروز {todayCalls.toLocaleString('fa-IR')} تماس
                                                        </span>{' '}
                                                        • هفته جاری:{' '}
                                                        <span className="font-black text-emerald-700 dark:text-emerald-300">
                                                            {weekCalls.toLocaleString('fa-IR')} تماس ({formatMinutesToPersonHoursFa(weekMins)} محاسبه‌شده در نفر-ساعت)
                                                        </span>
                                                    </p>
                                                    {voipLastSyncedAt && (
                                                        <p className="text-[10px] text-slate-400">
                                                            داده‌های مکالمات به‌صورت خودکار از لاگ VOIP و رتبه‌بندی پاسخگویی در کارکرد روزانه درج می‌شوند.
                                                        </p>
                                                    )}
                                                </div>
                                            </div>

                                            <div className="flex flex-wrap items-center gap-2 text-[11px] shrink-0">
                                                <label className="inline-flex items-center gap-1.5 bg-white dark:bg-slate-900 border border-cyan-200 dark:border-slate-700 px-2.5 py-1.5 rounded-xl font-bold text-slate-700 dark:text-slate-200 cursor-pointer">
                                                    <input
                                                        type="checkbox"
                                                        checked={voipSettings.enabled}
                                                        onChange={async (e) => {
                                                            const nextSet = { ...voipSettings, enabled: e.target.checked };
                                                            setVoipSettings(nextSet);
                                                            saveVoipSyncSettings(nextSet);
                                                            await runVoipExtraction(logs, orgNodes, staffUsers, projects, nextSet, false);
                                                        }}
                                                        className="rounded text-cyan-600"
                                                    />
                                                    درج خودکار در تایم‌شیت
                                                </label>
                                                <select
                                                    value={voipSettings.wrapUpSecondsPerCall}
                                                    onChange={async (e) => {
                                                        const nextSet = { ...voipSettings, wrapUpSecondsPerCall: Number(e.target.value) };
                                                        setVoipSettings(nextSet);
                                                        saveVoipSyncSettings(nextSet);
                                                        await runVoipExtraction(logs, orgNodes, staffUsers, projects, nextSet, false);
                                                    }}
                                                    className="px-2.5 py-1.5 rounded-xl border border-cyan-200 dark:border-slate-700 bg-white dark:bg-slate-900 font-bold text-slate-700 dark:text-slate-200"
                                                    title="زمان ثبت یادداشت و پیگیری پس از هر تماس تلفنی"
                                                >
                                                    <option value={0}>زمان خالص مکالمه (۰ ثانیه پیگیری)</option>
                                                    <option value={30}>مکالمه + ۳۰ ثانیه ثبت CRM</option>
                                                    <option value={60}>مکالمه + ۱ دقیقه ثبت CRM</option>
                                                </select>
                                            </div>
                                        </div>
                                    );
                                })()}

                                {/* Step 1 + Step 2: 1-Click Quick Recorder */}
                                <div className="bg-white dark:bg-slate-800 rounded-2xl border border-slate-200 dark:border-slate-700 p-5 space-y-5 shadow-sm">
                                    <div className="flex flex-wrap items-center justify-between gap-2">
                                        <h2 className="text-sm font-black text-slate-800 dark:text-white flex items-center gap-2">
                                            <Zap className="w-4 h-4 text-amber-500" />
                                            ثبت فوق‌سریع فعالیت (انتخاب مدت + ۱ کلیک روی عنوان کار = ثبت فوری)
                                        </h2>
                                        <span className="text-[11px] text-emerald-700 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/40 px-2.5 py-1 rounded-lg font-bold">
                                            بدون نیاز به تایپ
                                        </span>
                                    </div>

                                    {/* Quick Context Controls: Date + Location + Type + Project */}
                                    <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-3 text-xs bg-slate-50 dark:bg-slate-900/50 p-3.5 rounded-xl border border-slate-200/80 dark:border-slate-700">
                                        <div className="space-y-1.5">
                                            <label className="font-bold text-slate-600 dark:text-slate-300 block">تاریخ انجام:</label>
                                            <div className="flex items-center gap-1">
                                                <button
                                                    type="button"
                                                    onClick={() => setSelectedDateJalali(todayJalali)}
                                                    className={`px-2.5 py-1.5 rounded-lg font-bold transition-colors ${
                                                        selectedDateJalali === todayJalali
                                                            ? 'bg-sky-600 text-white'
                                                            : 'bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-600'
                                                    }`}
                                                >
                                                    امروز
                                                </button>
                                                <button
                                                    type="button"
                                                    onClick={() => setSelectedDateJalali(yesterdayJalali)}
                                                    className={`px-2.5 py-1.5 rounded-lg font-bold transition-colors ${
                                                        selectedDateJalali === yesterdayJalali
                                                            ? 'bg-sky-600 text-white'
                                                            : 'bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-600'
                                                    }`}
                                                >
                                                    دیروز
                                                </button>
                                                <div className="flex-1 min-w-[110px]">
                                                    <PersianDatePicker
                                                        value={selectedDateJalali}
                                                        onChange={(d) => setSelectedDateJalali(normalizeJalaliDate(d))}
                                                    />
                                                </div>
                                            </div>
                                        </div>

                                        <div className="space-y-1.5">
                                            <label className="font-bold text-slate-600 dark:text-slate-300 block">پروژه / سرفصل:</label>
                                            <select
                                                value={quickProjectId}
                                                onChange={(e) => setQuickProjectId(e.target.value)}
                                                className="w-full px-2.5 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 font-bold text-slate-700 dark:text-slate-200"
                                            >
                                                {projects.map((p) => (
                                                    <option key={p.id} value={p.id}>
                                                        {p.name}
                                                    </option>
                                                ))}
                                            </select>
                                        </div>

                                        <div className="space-y-1.5">
                                            <label className="font-bold text-slate-600 dark:text-slate-300 block">نوع فعالیت:</label>
                                            <div className="flex flex-wrap gap-1">
                                                {(Object.keys(ACTIVITY_TYPE_META) as ActivityLogType[]).map((t) => (
                                                    <button
                                                        key={t}
                                                        type="button"
                                                        onClick={() => setQuickActivityType(t)}
                                                        className={`px-2 py-1 rounded-lg font-bold text-[11px] transition-colors ${
                                                            quickActivityType === t
                                                                ? 'bg-indigo-600 text-white'
                                                                : 'bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-600'
                                                        }`}
                                                    >
                                                        {ACTIVITY_TYPE_META[t].label}
                                                    </button>
                                                ))}
                                            </div>
                                        </div>

                                        <div className="space-y-1.5">
                                            <label className="font-bold text-slate-600 dark:text-slate-300 block">محل انجام:</label>
                                            <div className="flex flex-wrap gap-1">
                                                {(Object.keys(WORK_LOCATION_META) as ActivityWorkLocation[]).map((loc) => (
                                                    <button
                                                        key={loc}
                                                        type="button"
                                                        onClick={() => setQuickWorkLocation(loc)}
                                                        className={`inline-flex items-center gap-1 px-2 py-1 rounded-lg font-bold text-[11px] transition-colors ${
                                                            quickWorkLocation === loc
                                                                ? 'bg-emerald-600 text-white'
                                                                : 'bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-600'
                                                        }`}
                                                    >
                                                        {WORK_LOCATION_META[loc].icon}
                                                        {loc === 'ONSITE' ? 'حضوری' : loc === 'FIELD_MISSION' ? 'مأموریت بیرونی' : 'دورکاری'}
                                                    </button>
                                                ))}
                                            </div>
                                        </div>
                                    </div>

                                    {/* Duration Selector Pills */}
                                    <div className="space-y-2">
                                        <div className="text-xs font-bold text-slate-600 dark:text-slate-300">
                                            ۱. مدت زمان پیش‌فرض را انتخاب کنید (هم‌اکنون: <span className="text-sky-600 font-black">{formatMinutesToPersonHoursFa(quickDurationMinutes)}</span>):
                                        </div>
                                        <div className="flex flex-wrap gap-2">
                                            {DURATION_PRESETS.map((d) => (
                                                <button
                                                    key={d.minutes}
                                                    type="button"
                                                    onClick={() => setQuickDurationMinutes(d.minutes)}
                                                    className={`px-3.5 py-2 rounded-xl text-xs font-extrabold border transition-all ${
                                                        quickDurationMinutes === d.minutes
                                                            ? 'bg-sky-600 text-white border-sky-600 shadow-md shadow-sky-500/20 scale-[1.03]'
                                                            : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:border-sky-400'
                                                    }`}
                                                >
                                                    {d.label}
                                                </button>
                                            ))}
                                        </div>
                                    </div>

                                    {/* One-Tap Quick Activity Chips categorized for Automotive Dealership & Offices */}
                                    <div className="space-y-3">
                                        <div className="flex flex-col md:flex-row md:items-center justify-between gap-2">
                                            <div className="text-xs font-bold text-slate-600 dark:text-slate-300 flex items-center gap-1.5">
                                                <Layers className="w-4 h-4 text-emerald-600" />
                                                ۲. روی فعالیت انجام‌شده کلیک کنید تا فوری ثبت شود:
                                            </div>
                                            <div className="flex flex-wrap items-center gap-2">
                                                <label className="inline-flex items-center gap-1.5 text-[11px] font-bold text-slate-600 dark:text-slate-300 cursor-pointer select-none bg-slate-100 dark:bg-slate-900 px-2.5 py-1 rounded-lg">
                                                    <input
                                                        type="checkbox"
                                                        checked={autoApplyPresetMeta}
                                                        onChange={(e) => setAutoApplyPresetMeta(e.target.checked)}
                                                        className="rounded text-emerald-600"
                                                    />
                                                    تشخیص خودکار نوع مأموریت و پروژه
                                                </label>
                                                <div className="relative">
                                                    <Search className="w-3.5 h-3.5 text-slate-400 absolute right-2.5 top-1/2 -translate-y-1/2" />
                                                    <input
                                                        type="text"
                                                        value={presetSearch}
                                                        onChange={(e) => setPresetSearch(e.target.value)}
                                                        placeholder="فیلتر سریع عنوان..."
                                                        className="pr-8 pl-2.5 py-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-xs w-40"
                                                    />
                                                </div>
                                            </div>
                                        </div>

                                        {/* Category Selector Tabs */}
                                        <div className="flex flex-wrap gap-1.5">
                                            <button
                                                type="button"
                                                onClick={() => setSelectedPresetCatId('ALL')}
                                                className={`px-3 py-1.5 rounded-xl text-[11px] font-extrabold transition-all ${
                                                    selectedPresetCatId === 'ALL'
                                                        ? 'bg-slate-800 text-white dark:bg-white dark:text-slate-900 shadow-sm'
                                                        : 'bg-slate-100 dark:bg-slate-900 text-slate-600 dark:text-slate-300 hover:bg-slate-200'
                                                }`}
                                            >
                                                همه دسته‌بندی‌ها
                                            </button>
                                            <button
                                                type="button"
                                                onClick={() => setSelectedPresetCatId('SUGGESTED')}
                                                className={`px-3 py-1.5 rounded-xl text-[11px] font-extrabold transition-all ${
                                                    selectedPresetCatId === 'SUGGESTED'
                                                        ? 'bg-emerald-600 text-white shadow-sm'
                                                        : 'bg-emerald-50 dark:bg-emerald-950/30 text-emerald-700 dark:text-emerald-300 border border-emerald-200/70 dark:border-emerald-800'
                                                }`}
                                            >
                                                پیشنهادی سمت من ({activePerson.quickPresets.length.toLocaleString('fa-IR')})
                                            </button>
                                            {ACTIVITY_PRESET_CATEGORIES.map((cat) => (
                                                <button
                                                    key={cat.id}
                                                    type="button"
                                                    onClick={() => setSelectedPresetCatId(cat.id)}
                                                    className={`px-3 py-1.5 rounded-xl text-[11px] font-bold transition-all ${
                                                        selectedPresetCatId === cat.id
                                                            ? 'bg-sky-600 text-white shadow-sm'
                                                            : 'bg-slate-100 dark:bg-slate-900 text-slate-600 dark:text-slate-300 hover:bg-slate-200'
                                                    }`}
                                                >
                                                    {cat.title}
                                                </button>
                                            ))}
                                        </div>

                                        {/* Suggested Role Presets Strip when viewing SUGGESTED */}
                                        {selectedPresetCatId === 'SUGGESTED' ? (
                                            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
                                                {activePerson.quickPresets
                                                    .filter((title) => !presetSearch.trim() || title.toLowerCase().includes(presetSearch.trim().toLowerCase()))
                                                    .map((preset) => {
                                                        const meta = findPresetMetaByTitle(preset);
                                                        const isFieldMission = meta?.workLocation === 'FIELD_MISSION' || meta?.activityType === 'MISSION';
                                                        return (
                                                            <div
                                                                key={preset}
                                                                className="flex items-center justify-between gap-2 p-2.5 rounded-xl bg-gradient-to-l from-emerald-50/60 to-white dark:from-slate-900 dark:to-slate-800 border border-emerald-200/80 dark:border-slate-700 hover:border-emerald-500 transition-all group"
                                                            >
                                                                <button
                                                                    type="button"
                                                                    onClick={() =>
                                                                        logQuickActivity({
                                                                            title: preset,
                                                                            activityType: autoApplyPresetMeta && meta ? meta.activityType : undefined,
                                                                            workLocation: autoApplyPresetMeta && meta ? meta.workLocation : undefined,
                                                                            projectId: autoApplyPresetMeta && meta ? meta.defaultProjectId : undefined,
                                                                        })
                                                                    }
                                                                    className="flex-1 text-right flex items-center gap-2 font-extrabold text-xs text-slate-800 dark:text-slate-100 group-hover:text-emerald-700 dark:group-hover:text-emerald-300 min-w-0"
                                                                >
                                                                    <span className="w-7 h-7 rounded-lg bg-emerald-100 dark:bg-emerald-900/40 text-emerald-700 dark:text-emerald-300 flex items-center justify-center shrink-0">
                                                                        <Plus className="w-4 h-4" />
                                                                    </span>
                                                                    <div className="min-w-0">
                                                                        <div className="truncate">{preset}</div>
                                                                        {isFieldMission && (
                                                                            <span className="text-[10px] font-bold text-amber-600 dark:text-amber-400">
                                                                                مأموریت بیرونی
                                                                            </span>
                                                                        )}
                                                                    </div>
                                                                </button>
                                                                <button
                                                                    type="button"
                                                                    onClick={() =>
                                                                        handleStartTimer({
                                                                            title: preset,
                                                                            activityType: autoApplyPresetMeta && meta ? meta.activityType : undefined,
                                                                            projectId: autoApplyPresetMeta && meta ? meta.defaultProjectId : undefined,
                                                                        })
                                                                    }
                                                                    className="p-2 rounded-lg text-slate-400 hover:text-sky-600 hover:bg-sky-50 dark:hover:bg-sky-900/30 transition-colors shrink-0"
                                                                    title="شروع تایمر زنده"
                                                                >
                                                                    <Play className="w-3.5 h-3.5 fill-current" />
                                                                </button>
                                                            </div>
                                                        );
                                                    })}
                                            </div>
                                        ) : (
                                            /* Categorized Activity Catalog */
                                            <div className="space-y-3">
                                                {ACTIVITY_PRESET_CATEGORIES.filter(
                                                    (cat) => selectedPresetCatId === 'ALL' || cat.id === selectedPresetCatId
                                                ).map((cat) => {
                                                    const filteredItems: ActivityPresetItem[] = cat.items.filter(
                                                        (item) =>
                                                            !presetSearch.trim() ||
                                                            item.title.toLowerCase().includes(presetSearch.trim().toLowerCase())
                                                    );
                                                    if (filteredItems.length === 0) return null;
                                                    return (
                                                        <div
                                                            key={cat.id}
                                                            className="rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-900/40 p-3 space-y-2.5"
                                                        >
                                                            <div className="flex flex-wrap items-center justify-between gap-2">
                                                                <div>
                                                                    <h3 className="text-xs font-black text-slate-800 dark:text-white">
                                                                        {cat.title}
                                                                    </h3>
                                                                    <p className="text-[10px] text-slate-500 dark:text-slate-400">
                                                                        {cat.subtitle}
                                                                    </p>
                                                                </div>
                                                                <span className="text-[10px] font-bold px-2 py-0.5 rounded-md bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-500">
                                                                    {filteredItems.length.toLocaleString('fa-IR')} مورد
                                                                </span>
                                                            </div>
                                                            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
                                                                {filteredItems.map((item) => {
                                                                    const isMission =
                                                                        item.workLocation === 'FIELD_MISSION' ||
                                                                        item.activityType === 'MISSION';
                                                                    return (
                                                                        <div
                                                                            key={item.title}
                                                                            className="flex items-center justify-between gap-1.5 p-2 rounded-xl bg-white dark:bg-slate-800 border border-slate-200/90 dark:border-slate-700 hover:border-emerald-400 hover:shadow-xs transition-all group"
                                                                        >
                                                                            <button
                                                                                type="button"
                                                                                onClick={() =>
                                                                                    logQuickActivity({
                                                                                        title: item.title,
                                                                                        activityType: autoApplyPresetMeta ? item.activityType : undefined,
                                                                                        workLocation: autoApplyPresetMeta ? item.workLocation : undefined,
                                                                                        projectId: autoApplyPresetMeta ? item.defaultProjectId : undefined,
                                                                                    })
                                                                                }
                                                                                className="flex-1 text-right flex items-center gap-2 font-extrabold text-xs text-slate-800 dark:text-slate-100 group-hover:text-emerald-700 dark:group-hover:text-emerald-300 min-w-0"
                                                                            >
                                                                                <span
                                                                                    className={`w-6 h-6 rounded-lg flex items-center justify-center shrink-0 ${
                                                                                        isMission
                                                                                            ? 'bg-amber-100 text-amber-700 dark:bg-amber-900/40 dark:text-amber-300'
                                                                                            : 'bg-emerald-100 text-emerald-700 dark:bg-emerald-900/40 dark:text-emerald-300'
                                                                                    }`}
                                                                                >
                                                                                    <Plus className="w-3.5 h-3.5" />
                                                                                </span>
                                                                                <div className="min-w-0">
                                                                                    <div className="truncate">{item.title}</div>
                                                                                    <div className="flex items-center gap-1.5 text-[9px] font-bold text-slate-400">
                                                                                        {isMission ? (
                                                                                            <span className="text-amber-600 dark:text-amber-400">مأموریت بیرونی</span>
                                                                                        ) : (
                                                                                            <span>{ACTIVITY_TYPE_META[item.activityType]?.label}</span>
                                                                                        )}
                                                                                    </div>
                                                                                </div>
                                                                            </button>
                                                                            <button
                                                                                type="button"
                                                                                onClick={() =>
                                                                                    handleStartTimer({
                                                                                        title: item.title,
                                                                                        activityType: autoApplyPresetMeta ? item.activityType : undefined,
                                                                                        projectId: autoApplyPresetMeta ? item.defaultProjectId : undefined,
                                                                                    })
                                                                                }
                                                                                className="p-1.5 rounded-lg text-slate-400 hover:text-sky-600 hover:bg-sky-50 dark:hover:bg-sky-900/30 transition-colors shrink-0"
                                                                                title="شروع تایمر زنده برای این فعالیت"
                                                                            >
                                                                                <Play className="w-3.5 h-3.5 fill-current" />
                                                                            </button>
                                                                        </div>
                                                                    );
                                                                })}
                                                            </div>
                                                        </div>
                                                    );
                                                })}
                                            </div>
                                        )}
                                    </div>

                                    {/* Optional Manual Title Input */}
                                    <form onSubmit={handleCustomQuickSubmit} className="pt-3 border-t border-slate-100 dark:border-slate-700 flex flex-col sm:flex-row gap-2">
                                        <input
                                            type="text"
                                            value={customQuickTitle}
                                            onChange={(e) => setCustomQuickTitle(e.target.value)}
                                            placeholder="یا عنوان دلخواه دیگری بنویسید و Enter بزنید (اختیاری)..."
                                            className="flex-1 px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-xs"
                                        />
                                        <input
                                            type="text"
                                            value={customQuickNote}
                                            onChange={(e) => setCustomQuickNote(e.target.value)}
                                            placeholder="توضیح/شماره پرونده (اختیاری)"
                                            className="sm:w-48 px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-xs"
                                        />
                                        <button
                                            type="submit"
                                            disabled={!customQuickTitle.trim()}
                                            className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-40 text-white text-xs font-bold shrink-0"
                                        >
                                            ثبت فوری
                                        </button>
                                    </form>
                                </div>

                                {/* Assigned Open Tasks with 1-Click Time Logging */}
                                <div className="bg-white dark:bg-slate-800 rounded-2xl border border-slate-200 dark:border-slate-700 p-5 space-y-3 shadow-sm">
                                    <div className="flex items-center justify-between">
                                        <h3 className="text-sm font-black text-slate-800 dark:text-white flex items-center gap-2">
                                            <ListTodo className="w-4 h-4 text-indigo-600" />
                                            کارها و مأموریت‌های محوله به {activePerson.fullName} ({activePersonOpenTasks.length.toLocaleString('fa-IR')})
                                        </h3>
                                        <button
                                            type="button"
                                            onClick={openNewTaskModal}
                                            className="text-xs font-bold text-indigo-600 hover:underline flex items-center gap-1"
                                        >
                                            <Plus className="w-3.5 h-3.5" />
                                            کار جدید
                                        </button>
                                    </div>

                                    {activePersonOpenTasks.length === 0 ? (
                                        <p className="text-xs text-slate-400 py-6 text-center">
                                            در حال حاضر وظیفه باز دیگری برای این شخص ثبت نشده است. می‌توانید از بالا کار جدید تعریف کنید یا مستقیم با دکمه‌های سریع زمان ثبت کنید.
                                        </p>
                                    ) : (
                                        <div className="space-y-2.5">
                                            {activePersonOpenTasks.map((t) => {
                                                const loggedMins = actualMinutesByTaskId[t.id] || 0;
                                                const prj = projectsById.get(t.projectId);
                                                return (
                                                    <div
                                                        key={t.id}
                                                        className="p-3.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-900/40 flex flex-col lg:flex-row lg:items-center justify-between gap-3"
                                                    >
                                                        <div className="space-y-1 min-w-0">
                                                            <div className="flex flex-wrap items-center gap-1.5">
                                                                <span className="text-[10px] font-mono font-bold px-2 py-0.5 rounded bg-slate-200 dark:bg-slate-700 text-slate-700 dark:text-slate-200">
                                                                    {t.code}
                                                                </span>
                                                                <span className={`text-[10px] px-2 py-0.5 rounded ${PRIORITY_META[t.priority].badge}`}>
                                                                    اولویت: {PRIORITY_META[t.priority].label}
                                                                </span>
                                                                <span className={`text-[10px] px-2 py-0.5 rounded border ${TASK_STATUS_META[t.status].badge}`}>
                                                                    {TASK_STATUS_META[t.status].label}
                                                                </span>
                                                                {prj && (
                                                                    <span className="text-[10px] text-slate-500 font-semibold">
                                                                        {prj.name}
                                                                    </span>
                                                                )}
                                                            </div>
                                                            <div className="text-xs font-black text-slate-800 dark:text-white">
                                                                {t.title}
                                                            </div>
                                                            <div className="text-[11px] text-slate-500 flex flex-wrap gap-3">
                                                                <span>تخصیص‌دهنده: {t.assignedByFullName || '-'}</span>
                                                                <span>سررسید: {t.dueDateJalali || '-'}</span>
                                                                <span className="font-bold text-emerald-600 dark:text-emerald-400">
                                                                    زمان ثبت‌شده: {formatMinutesToPersonHoursFa(loggedMins)} / تخمین {formatMinutesToPersonHoursFa(t.estimatedMinutes)}
                                                                </span>
                                                            </div>
                                                        </div>

                                                        {/* 1-Click Task Time Buttons */}
                                                        <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                                                            {[30, 60, 120].map((m) => (
                                                                <button
                                                                    key={m}
                                                                    type="button"
                                                                    onClick={() =>
                                                                        logQuickActivity({
                                                                            title: t.title,
                                                                            durationMinutes: m,
                                                                            projectId: t.projectId,
                                                                            taskId: t.id,
                                                                            taskCode: t.code,
                                                                            activityType: t.taskType === 'MISSION' ? 'MISSION' : t.taskType === 'MEETING' ? 'MEETING' : 'TASK',
                                                                            workLocation: t.taskType === 'MISSION' ? 'FIELD_MISSION' : 'ONSITE',
                                                                        })
                                                                    }
                                                                    className="px-2.5 py-1.5 rounded-lg text-[11px] font-bold bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 hover:border-sky-500 hover:text-sky-600 transition-colors"
                                                                >
                                                                    + {m >= 60 ? `${(m / 60).toLocaleString('fa-IR')}س` : `${m.toLocaleString('fa-IR')}د`}
                                                                </button>
                                                            ))}
                                                            <button
                                                                type="button"
                                                                onClick={() =>
                                                                    handleStartTimer({
                                                                        taskId: t.id,
                                                                        taskCode: t.code,
                                                                        title: t.title,
                                                                        projectId: t.projectId,
                                                                        activityType: t.taskType === 'MISSION' ? 'MISSION' : 'TASK',
                                                                    })
                                                                }
                                                                className="p-1.5 rounded-lg bg-sky-50 text-sky-600 hover:bg-sky-100"
                                                                title="شروع تایمر"
                                                            >
                                                                <Play className="w-3.5 h-3.5 fill-current" />
                                                            </button>
                                                            <button
                                                                type="button"
                                                                onClick={() => handleUpdateTaskStatus(t.id, 'DONE')}
                                                                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-[11px] font-bold bg-emerald-600 hover:bg-emerald-700 text-white"
                                                                title="اتمام وظیفه"
                                                            >
                                                                <Check className="w-3.5 h-3.5" />
                                                                تکمیل شد
                                                            </button>
                                                        </div>
                                                    </div>
                                                );
                                            })}
                                        </div>
                                    )}
                                </div>
                            </div>

                            {/* Right Log Feed for Selected Date */}
                            {(() => {
                                const feedLogs =
                                    isAdminOrManager && dailyFeedScope === 'ALL'
                                        ? allVisibleSelectedDateLogs
                                        : activePersonSelectedDateLogs;
                                return (
                                    <div className="xl:col-span-4 bg-white dark:bg-slate-800 rounded-2xl border border-slate-200 dark:border-slate-700 p-5 space-y-4 shadow-sm">
                                        <div className="space-y-2.5">
                                            <div className="flex items-center justify-between">
                                                <h3 className="text-sm font-black text-slate-800 dark:text-white">
                                                    گزارش فعالیت‌های {selectedDateJalali}
                                                </h3>
                                                <span className="text-xs font-black text-sky-600 dark:text-sky-400">
                                                    {feedLogs.length.toLocaleString('fa-IR')} مورد
                                                </span>
                                            </div>
                                            {isAdminOrManager && (
                                                <div className="flex items-center gap-1.5 bg-slate-100 dark:bg-slate-900 p-1 rounded-xl text-[11px]">
                                                    <button
                                                        type="button"
                                                        onClick={() => setDailyFeedScope('ALL')}
                                                        className={`flex-1 py-1.5 px-2 rounded-lg font-bold transition-colors ${
                                                            dailyFeedScope === 'ALL'
                                                                ? 'bg-white dark:bg-slate-800 text-sky-700 dark:text-sky-300 shadow-xs'
                                                                : 'text-slate-500'
                                                        }`}
                                                    >
                                                        همه کارمندان ({allVisibleSelectedDateLogs.length.toLocaleString('fa-IR')})
                                                    </button>
                                                    <button
                                                        type="button"
                                                        onClick={() => setDailyFeedScope('PERSON')}
                                                        className={`flex-1 py-1.5 px-2 rounded-lg font-bold transition-colors truncate ${
                                                            dailyFeedScope === 'PERSON'
                                                                ? 'bg-white dark:bg-slate-800 text-emerald-700 dark:text-emerald-300 shadow-xs'
                                                                : 'text-slate-500'
                                                        }`}
                                                    >
                                                        فقط {activePerson.fullName} ({activePersonSelectedDateLogs.length.toLocaleString('fa-IR')})
                                                    </button>
                                                </div>
                                            )}
                                        </div>

                                        {feedLogs.length === 0 ? (
                                            <div className="py-12 text-center space-y-2">
                                                <Clock className="w-10 h-10 text-slate-300 mx-auto" />
                                                <p className="text-xs text-slate-400">
                                                    هنوز فعالیتی برای این تاریخ ثبت نشده است.
                                                </p>
                                            </div>
                                        ) : (
                                            <div className="space-y-2.5 max-h-[600px] overflow-y-auto pl-1">
                                                {feedLogs.map((l) => {
                                                    const prj = projectsById.get(l.projectId);
                                                    const showStaffHeader = isAdminOrManager && dailyFeedScope === 'ALL';
                                                    return (
                                                        <div
                                                            key={l.id}
                                                            className="p-3 rounded-xl bg-slate-50 dark:bg-slate-900/50 border border-slate-200/80 dark:border-slate-700 space-y-1.5"
                                                        >
                                                            {showStaffHeader && (
                                                                <div className="flex items-center justify-between gap-2 pb-1 border-b border-slate-200/60 dark:border-slate-700/60 text-[10px]">
                                                                    <span className="font-black text-indigo-700 dark:text-indigo-300">
                                                                        {l.fullName}
                                                                    </span>
                                                                    <span className="text-slate-400 truncate">
                                                                        {l.positionTitle || l.department}
                                                                    </span>
                                                                </div>
                                                            )}
                                                            <div className="flex items-start justify-between gap-2">
                                                                <div className="font-extrabold text-xs text-slate-800 dark:text-slate-100">
                                                                    {l.taskTitle}
                                                                </div>
                                                                <button
                                                                    type="button"
                                                                    onClick={() => handleDeleteLog(l.id)}
                                                                    className="text-slate-400 hover:text-rose-600 p-0.5"
                                                                    title="حذف"
                                                                >
                                                                    <Trash2 className="w-3.5 h-3.5" />
                                                                </button>
                                                            </div>
                                                            <div className="flex flex-wrap items-center gap-1.5 text-[10px]">
                                                                {(l.source === 'VOIP_AUTO' || l.id.startsWith('voip_auto_')) && (
                                                                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-cyan-100 text-cyan-800 dark:bg-cyan-900/50 dark:text-cyan-200 font-extrabold border border-cyan-200 dark:border-cyan-800">
                                                                        <PhoneCall className="w-3 h-3" />
                                                                        خودکار VOIP
                                                                    </span>
                                                                )}
                                                                <span className="font-black text-emerald-700 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/40 px-2 py-0.5 rounded">
                                                                    {formatMinutesToPersonHoursFa(l.durationMinutes)}
                                                                </span>
                                                                <span className={`px-2 py-0.5 rounded border ${ACTIVITY_TYPE_META[l.activityType].badge}`}>
                                                                    {ACTIVITY_TYPE_META[l.activityType].label}
                                                                </span>
                                                                {l.isOvertime && (
                                                                    <span className="px-2 py-0.5 rounded bg-amber-100 text-amber-800 font-bold">
                                                                        اضافه‌کار
                                                                    </span>
                                                                )}
                                                                <span
                                                                    className={`px-2 py-0.5 rounded font-bold ${
                                                                        l.approvalStatus === 'APPROVED'
                                                                            ? 'bg-emerald-100 text-emerald-700'
                                                                            : l.approvalStatus === 'REVISION_NEEDED'
                                                                            ? 'bg-rose-100 text-rose-700'
                                                                            : 'bg-slate-200 text-slate-600'
                                                                    }`}
                                                                >
                                                                    {l.approvalStatus === 'APPROVED'
                                                                        ? 'تایید شده'
                                                                        : l.approvalStatus === 'REVISION_NEEDED'
                                                                        ? 'نیازمند اصلاح'
                                                                        : 'در انتظار تایید'}
                                                                </span>
                                                                {isAdminOrManager && l.approvalStatus !== 'APPROVED' && (
                                                                    <button
                                                                        type="button"
                                                                        onClick={() => handleApproveLog(l.id, 'APPROVED')}
                                                                        className="px-2 py-0.5 rounded bg-emerald-600 text-white font-bold hover:bg-emerald-700"
                                                                    >
                                                                        تایید
                                                                    </button>
                                                                )}
                                                            </div>
                                                            {prj && (
                                                                <div className="text-[10px] text-slate-500 truncate">
                                                                    پروژه: {prj.name}
                                                                </div>
                                                            )}
                                                            {l.note && (
                                                                <div className="text-[11px] text-slate-600 dark:text-slate-300 bg-white dark:bg-slate-800 p-2 rounded-lg border border-slate-100 dark:border-slate-700">
                                                                    {l.note}
                                                                </div>
                                                            )}
                                                        </div>
                                                    );
                                                })}
                                            </div>
                                        )}
                                    </div>
                                );
                            })()}
                        </div>
                    )}

                    {/* ==================== TAB: ADMIN / MANAGER TEAM ACTIVITY MONITOR ==================== */}
                    {activeTab === 'team' && isAdminOrManager && (
                        <TeamActivityMonitorTab
                            logs={visibleLogs}
                            projectsById={projectsById}
                            personnelList={accessiblePersonnelList}
                            voipSummaryByUsername={voipSummaryByUsername}
                            loggedInUsername={loggedInUser?.username || ''}
                            isAdmin={isAdmin}
                            todayJalali={todayJalali}
                            yesterdayJalali={yesterdayJalali}
                            currentWeekDates={new Set(currentWeekDays.map((d) => d.dateJalali))}
                            activityTypeMeta={ACTIVITY_TYPE_META}
                            workLocationMeta={WORK_LOCATION_META}
                            onApproveLog={handleApproveLog}
                            onBulkApproveLogs={handleBulkApproveIds}
                            onDeleteLog={handleDeleteLog}
                            onSwitchToPersonQuickLog={(uname) => {
                                setSelectedUsername(uname);
                                setDailyFeedScope('PERSON');
                                setActiveTab('quick');
                            }}
                            onExportCsv={(filtered) => handleExportTimesheetCsv(filtered)}
                        />
                    )}

                    {/* ==================== TAB 2: TASKS & MISSION ASSIGNMENT ==================== */}
                    {activeTab === 'tasks' && (
                        <div className="bg-white dark:bg-slate-800 rounded-2xl border border-slate-200 dark:border-slate-700 p-5 space-y-4 shadow-sm">
                            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
                                <div>
                                    <h2 className="text-base font-black text-slate-800 dark:text-white">
                                        کارتابل جامع وظایف و مأموریت‌های پرسنل (ردیابی و نفر-ساعت واقعی)
                                    </h2>
                                    <p className="text-xs text-slate-500 mt-0.5">
                                        تخصیص کار به پرسنل واحدهای چارت سازمانی، پیگیری وضعیت و ثبت نفر-ساعت مستقیم روی هر وظیفه
                                    </p>
                                </div>
                                <div className="flex flex-wrap items-center gap-2 text-xs">
                                    <select
                                        value={taskDeptFilter}
                                        onChange={(e) => setTaskDeptFilter(e.target.value)}
                                        className="px-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900"
                                    >
                                        <option value="ALL">همه واحدها</option>
                                        {ORG_DEPARTMENTS.map((d) => (
                                            <option key={d.name} value={d.name}>
                                                {d.name}
                                            </option>
                                        ))}
                                    </select>
                                    <select
                                        value={taskAssigneeFilter}
                                        onChange={(e) => setTaskAssigneeFilter(e.target.value)}
                                        className="px-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900"
                                    >
                                        <option value="ALL">همه پرسنل</option>
                                        {personnelList.map((p) => (
                                            <option key={p.username} value={p.username}>
                                                {p.fullName}
                                            </option>
                                        ))}
                                    </select>
                                    <select
                                        value={taskStatusFilter}
                                        onChange={(e) => setTaskStatusFilter(e.target.value)}
                                        className="px-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900"
                                    >
                                        <option value="ALL">همه وضعیت‌ها</option>
                                        {(Object.keys(TASK_STATUS_META) as ActivityTaskStatus[]).map((st) => (
                                            <option key={st} value={st}>
                                                {TASK_STATUS_META[st].label}
                                            </option>
                                        ))}
                                    </select>
                                    <button
                                        type="button"
                                        onClick={openNewTaskModal}
                                        className="inline-flex items-center gap-1 px-3.5 py-1.5 rounded-xl bg-indigo-600 text-white font-bold"
                                    >
                                        <Plus className="w-3.5 h-3.5" />
                                        تخصیص کار / مأموریت
                                    </button>
                                </div>
                            </div>

                            {filteredTasks.length === 0 ? (
                                <div className="py-16 text-center space-y-3">
                                    <ListTodo className="w-12 h-12 text-slate-300 mx-auto" />
                                    <p className="text-sm font-bold text-slate-500">هیچ وظیفه یا مأموریتی با این فیلتر یافت نشد.</p>
                                    <button
                                        type="button"
                                        onClick={openNewTaskModal}
                                        className="px-4 py-2 rounded-xl bg-indigo-600 text-white text-xs font-bold"
                                    >
                                        تعریف اولین وظیفه یا مأموریت
                                    </button>
                                </div>
                            ) : (
                                <div className="overflow-x-auto">
                                    <table className="w-full text-right text-xs">
                                        <thead className="bg-slate-50 dark:bg-slate-900/70 text-slate-600 dark:text-slate-300 border-b border-slate-200 dark:border-slate-700">
                                            <tr>
                                                <th className="py-3 px-3 font-bold">کد / عنوان وظیفه یا مأموریت</th>
                                                <th className="py-3 px-3 font-bold">پروژه / واحد</th>
                                                <th className="py-3 px-3 font-bold">مسئول انجام (از چارت)</th>
                                                <th className="py-3 px-3 font-bold">سررسید</th>
                                                <th className="py-3 px-3 font-bold">نفر-ساعت واقعی / تخمینی</th>
                                                <th className="py-3 px-3 font-bold">وضعیت</th>
                                                <th className="py-3 px-3 font-bold text-center">ثبت زمان سریع</th>
                                            </tr>
                                        </thead>
                                        <tbody className="divide-y divide-slate-100 dark:divide-slate-700">
                                            {filteredTasks.map((t) => {
                                                const prj = projectsById.get(t.projectId);
                                                const actualMins = actualMinutesByTaskId[t.id] || 0;
                                                return (
                                                    <tr key={t.id} className="hover:bg-slate-50 dark:hover:bg-slate-700/30">
                                                        <td className="py-3 px-3 max-w-xs">
                                                            <div className="flex items-center gap-1.5 mb-0.5">
                                                                <span className="font-mono text-[10px] font-bold bg-slate-100 dark:bg-slate-700 px-1.5 py-0.5 rounded">
                                                                    {t.code}
                                                                </span>
                                                                <span className={`text-[10px] px-1.5 py-0.5 rounded ${PRIORITY_META[t.priority].badge}`}>
                                                                    {PRIORITY_META[t.priority].label}
                                                                </span>
                                                            </div>
                                                            <div className="font-extrabold text-slate-800 dark:text-white">{t.title}</div>
                                                            {t.description && (
                                                                <div className="text-[11px] text-slate-400 truncate">{t.description}</div>
                                                            )}
                                                        </td>
                                                        <td className="py-3 px-3">
                                                            <div className="font-bold text-slate-700 dark:text-slate-200">{prj?.name || '-'}</div>
                                                            <div className="text-[10px] text-slate-400">{t.department}</div>
                                                        </td>
                                                        <td className="py-3 px-3">
                                                            <div className="font-bold text-slate-800 dark:text-slate-100">{t.assigneeFullName}</div>
                                                            <div className="text-[10px] text-sky-600 font-mono" dir="ltr">
                                                                @{t.assigneeUsername}
                                                            </div>
                                                        </td>
                                                        <td className="py-3 px-3 font-mono text-slate-600 dark:text-slate-300">
                                                            {t.dueDateJalali || '-'}
                                                        </td>
                                                        <td className="py-3 px-3">
                                                            <div className="font-bold text-emerald-600 dark:text-emerald-400">
                                                                {formatMinutesCompact(actualMins)} / {formatMinutesCompact(t.estimatedMinutes)} ساعت
                                                            </div>
                                                        </td>
                                                        <td className="py-3 px-3">
                                                            <select
                                                                value={t.status}
                                                                onChange={(e) => handleUpdateTaskStatus(t.id, e.target.value as ActivityTaskStatus)}
                                                                className={`px-2 py-1 rounded-lg text-[11px] font-bold border ${TASK_STATUS_META[t.status].badge}`}
                                                            >
                                                                {(Object.keys(TASK_STATUS_META) as ActivityTaskStatus[]).map((st) => (
                                                                    <option key={st} value={st}>
                                                                        {TASK_STATUS_META[st].label}
                                                                    </option>
                                                                ))}
                                                            </select>
                                                        </td>
                                                        <td className="py-3 px-3">
                                                            <div className="flex items-center justify-center gap-1">
                                                                <button
                                                                    type="button"
                                                                    onClick={() =>
                                                                        logQuickActivity({
                                                                            title: t.title,
                                                                            durationMinutes: 60,
                                                                            projectId: t.projectId,
                                                                            taskId: t.id,
                                                                            taskCode: t.code,
                                                                        })
                                                                    }
                                                                    className="px-2 py-1 rounded-lg bg-sky-50 text-sky-700 font-bold hover:bg-sky-100"
                                                                >
                                                                    + ۱س
                                                                </button>
                                                                <button
                                                                    type="button"
                                                                    onClick={() => handleDeleteTask(t.id)}
                                                                    className="p-1.5 text-slate-400 hover:text-rose-600"
                                                                >
                                                                    <Trash2 className="w-3.5 h-3.5" />
                                                                </button>
                                                            </div>
                                                        </td>
                                                    </tr>
                                                );
                                            })}
                                        </tbody>
                                    </table>
                                </div>
                            )}
                        </div>
                    )}

                    {/* ==================== TAB 3: IRAN WEEKLY TIMESHEET & APPROVALS ==================== */}
                    {activeTab === 'timesheet' && (
                        <div className="space-y-5">
                            <div className="bg-white dark:bg-slate-800 rounded-2xl border border-slate-200 dark:border-slate-700 p-5 space-y-4 shadow-sm">
                                <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
                                    <div>
                                        <h2 className="text-base font-black text-slate-800 dark:text-white">
                                            جدول تایم‌شیت هفتگی پرسنل (شنبه تا جمعه — استاندارد ۴۴ ساعت قانون کار ایران)
                                        </h2>
                                        <p className="text-xs text-slate-500 mt-0.5">
                                            روی هر روز از جدول کلیک کنید تا فعالیت‌های ثبت‌شده آن روز را ببینید یا تایید کنید.
                                        </p>
                                    </div>

                                    <div className="flex flex-wrap items-center gap-2 text-xs">
                                        <button
                                            type="button"
                                            onClick={() => setWeekAnchorJalali(getOffsetJalali(-7, weekAnchorJalali))}
                                            className="p-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 hover:bg-slate-100"
                                            title="هفته قبل"
                                        >
                                            <ChevronRight className="w-4 h-4" />
                                        </button>
                                        <button
                                            type="button"
                                            onClick={() => setWeekAnchorJalali(todayJalali)}
                                            className="px-3 py-1.5 rounded-xl bg-sky-50 dark:bg-sky-950/40 text-sky-700 dark:text-sky-300 font-bold border border-sky-200 dark:border-sky-800"
                                        >
                                            هفته جاری ({weekDays[0]?.shortLabel} تا {weekDays[weekDays.length - 1]?.shortLabel})
                                        </button>
                                        <button
                                            type="button"
                                            onClick={() => setWeekAnchorJalali(getOffsetJalali(7, weekAnchorJalali))}
                                            className="p-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 hover:bg-slate-100"
                                            title="هفته بعد"
                                        >
                                            <ChevronLeft className="w-4 h-4" />
                                        </button>

                                        {isAdminOrManager && (
                                            <button
                                                type="button"
                                                onClick={handleApproveAllPendingInWeek}
                                                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold shadow-sm"
                                            >
                                                <ShieldCheck className="w-4 h-4" />
                                                تایید همه گزارش‌های این هفته
                                            </button>
                                        )}
                                    </div>
                                </div>

                                <div className="overflow-x-auto">
                                    <table className="w-full text-right text-xs border-collapse">
                                        <thead>
                                            <tr className="bg-slate-50 dark:bg-slate-900/70 border-b border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300">
                                                <th className="py-3 px-3 font-bold min-w-[180px]">پرسنل / سمت سازمانی</th>
                                                {weekDays.map((wd) => (
                                                    <th
                                                        key={wd.dateJalali}
                                                        className={`py-2.5 px-2 text-center font-bold min-w-[82px] ${
                                                            wd.isToday
                                                                ? 'bg-sky-50 dark:bg-sky-950/40 text-sky-700 dark:text-sky-300'
                                                                : wd.isFriday
                                                                ? 'bg-rose-50/50 dark:bg-rose-950/20 text-rose-600'
                                                                : ''
                                                        }`}
                                                    >
                                                        <div>{wd.weekdayFa}</div>
                                                        <div className="text-[10px] font-mono opacity-75">{wd.shortLabel}</div>
                                                    </th>
                                                ))}
                                                <th className="py-3 px-3 text-center font-bold min-w-[120px]">جمع هفته / استاندارد</th>
                                            </tr>
                                        </thead>
                                        <tbody className="divide-y divide-slate-100 dark:divide-slate-700">
                                            {accessiblePersonnelList.map((p) => {
                                                let weekTotalMins = 0;
                                                return (
                                                    <tr key={p.username} className="hover:bg-slate-50/70 dark:hover:bg-slate-700/20">
                                                        <td className="py-2.5 px-3">
                                                            <button
                                                                type="button"
                                                                onClick={() => {
                                                                    setSelectedTimesheetCell(null);
                                                                    setTimesheetStaffFilter(p.username);
                                                                }}
                                                                className="text-right group"
                                                                title="فیلتر گزارش‌های هفته این کارمند در پایین"
                                                            >
                                                                <div className="font-extrabold text-slate-800 dark:text-white group-hover:text-sky-600 transition-colors">
                                                                    {p.fullName}
                                                                </div>
                                                                <div className="text-[10px] text-slate-500">{p.positionTitle}</div>
                                                            </button>
                                                        </td>
                                                        {weekDays.map((wd) => {
                                                            const dayMins = visibleLogs
                                                                .filter(
                                                                    (l) =>
                                                                        l.username.toLowerCase() === p.username.toLowerCase() &&
                                                                        l.dateJalali === wd.dateJalali
                                                                )
                                                                .reduce((s, l) => s + l.durationMinutes, 0);
                                                            weekTotalMins += dayMins;
                                                            const isSelected =
                                                                selectedTimesheetCell?.username === p.username &&
                                                                selectedTimesheetCell?.dateJalali === wd.dateJalali;
                                                            return (
                                                                <td key={wd.dateJalali} className="py-2 px-1.5 text-center">
                                                                    <button
                                                                        type="button"
                                                                        onClick={() =>
                                                                            setSelectedTimesheetCell({
                                                                                username: p.username,
                                                                                dateJalali: wd.dateJalali,
                                                                            })
                                                                        }
                                                                        className={`w-full py-1.5 px-2 rounded-lg font-bold transition-all ${
                                                                            isSelected
                                                                                ? 'ring-2 ring-sky-500 bg-sky-100 text-sky-800'
                                                                                : dayMins > 0
                                                                                ? 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 border border-emerald-200/70'
                                                                                : 'text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-700/50'
                                                                        }`}
                                                                    >
                                                                        {dayMins > 0 ? `${formatMinutesCompact(dayMins)} س` : '—'}
                                                                    </button>
                                                                </td>
                                                            );
                                                        })}
                                                        <td className="py-2.5 px-3 text-center">
                                                            <div className="font-black text-slate-800 dark:text-white">
                                                                {formatMinutesCompact(weekTotalMins)} / {p.weeklyCapacityHours.toLocaleString('fa-IR')} س
                                                            </div>
                                                            <div className="text-[10px] font-bold">
                                                                {weekTotalMins > p.weeklyCapacityHours * 60 ? (
                                                                    <span className="text-amber-600">
                                                                        +{formatMinutesCompact(weekTotalMins - p.weeklyCapacityHours * 60)}س اضافه‌کار
                                                                    </span>
                                                                ) : (
                                                                    <span className="text-slate-400">
                                                                        {Math.round((weekTotalMins / (p.weeklyCapacityHours * 60)) * 100).toLocaleString('fa-IR')}٪ تکمیل
                                                                    </span>
                                                                )}
                                                            </div>
                                                        </td>
                                                    </tr>
                                                );
                                            })}
                                        </tbody>
                                    </table>
                                </div>
                            </div>

                            {/* Approval & Cell Inspection Drawer */}
                            <div className="bg-white dark:bg-slate-800 rounded-2xl border border-slate-200 dark:border-slate-700 p-5 space-y-3 shadow-sm">
                                <div className="flex flex-wrap items-center justify-between gap-2">
                                    <h3 className="text-sm font-black text-slate-800 dark:text-white">
                                        {selectedTimesheetCell
                                            ? `جزئیات فعالیت‌های ${selectedTimesheetCell.dateJalali} (${
                                                  personnelList.find((p) => p.username === selectedTimesheetCell.username)?.fullName ||
                                                  selectedTimesheetCell.username
                                              })`
                                            : 'گزارش‌های هفته جاری برای بررسی و تایید مدیر'}
                                    </h3>
                                    <div className="flex flex-wrap items-center gap-2 text-xs">
                                        {!selectedTimesheetCell && isAdminOrManager && (
                                            <select
                                                value={timesheetStaffFilter}
                                                onChange={(e) => setTimesheetStaffFilter(e.target.value)}
                                                className="px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 font-bold"
                                            >
                                                <option value="ALL">همه پرسنل</option>
                                                {accessiblePersonnelList.map((p) => (
                                                    <option key={p.username} value={p.username}>
                                                        {p.fullName}
                                                    </option>
                                                ))}
                                            </select>
                                        )}
                                        {selectedTimesheetCell && (
                                            <>
                                                <button
                                                    type="button"
                                                    onClick={() => {
                                                        setSelectedUsername(selectedTimesheetCell.username);
                                                        setSelectedDateJalali(selectedTimesheetCell.dateJalali);
                                                        setActiveTab('quick');
                                                    }}
                                                    className="px-3 py-1.5 rounded-lg bg-sky-600 text-white text-xs font-bold"
                                                >
                                                    ثبت فعالیت جدید در این روز
                                                </button>
                                                <button
                                                    type="button"
                                                    onClick={() => setSelectedTimesheetCell(null)}
                                                    className="px-2.5 py-1.5 rounded-lg bg-slate-100 dark:bg-slate-700 text-xs font-bold"
                                                >
                                                    نمایش کل هفته
                                                </button>
                                            </>
                                        )}
                                    </div>
                                </div>

                                <div className="space-y-2">
                                    {visibleLogs
                                        .filter((l) => {
                                            if (selectedTimesheetCell) {
                                                return (
                                                    l.username.toLowerCase() === selectedTimesheetCell.username.toLowerCase() &&
                                                    l.dateJalali === selectedTimesheetCell.dateJalali
                                                );
                                            }
                                            if (
                                                timesheetStaffFilter !== 'ALL' &&
                                                l.username.toLowerCase() !== timesheetStaffFilter.toLowerCase()
                                            ) {
                                                return false;
                                            }
                                            return weekDays.some((wd) => wd.dateJalali === l.dateJalali);
                                        })
                                        .map((l) => {
                                            const canApprove =
                                                isAdmin ||
                                                subordinateUsernames.has(l.username);
                                            return (
                                                <div
                                                    key={l.id}
                                                    className="p-3 rounded-xl bg-slate-50 dark:bg-slate-900/50 border border-slate-200 dark:border-slate-700 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs"
                                                >
                                                    <div className="space-y-1">
                                                        <div className="flex flex-wrap items-center gap-2">
                                                            <span className="font-black text-slate-800 dark:text-white">{l.fullName}</span>
                                                            <span className="font-mono text-slate-500">{l.dateJalali}</span>
                                                            <span className="font-extrabold text-emerald-600">
                                                                {formatMinutesToPersonHoursFa(l.durationMinutes)}
                                                            </span>
                                                            {(l.source === 'VOIP_AUTO' || l.id.startsWith('voip_auto_')) && (
                                                                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-cyan-100 text-cyan-800 dark:bg-cyan-900/50 dark:text-cyan-200 font-bold text-[10px]">
                                                                    <PhoneCall className="w-3 h-3" />
                                                                    خودکار VOIP
                                                                </span>
                                                            )}
                                                            <span className={`px-2 py-0.5 rounded border text-[10px] ${ACTIVITY_TYPE_META[l.activityType].badge}`}>
                                                                {ACTIVITY_TYPE_META[l.activityType].label}
                                                            </span>
                                                        </div>
                                                        <div className="font-bold text-slate-700 dark:text-slate-200">{l.taskTitle}</div>
                                                    </div>

                                                    <div className="flex items-center gap-1.5 shrink-0">
                                                        {canApprove && l.approvalStatus !== 'APPROVED' && (
                                                            <button
                                                                type="button"
                                                                onClick={() => handleApproveLog(l.id, 'APPROVED')}
                                                                className="px-2.5 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-[11px]"
                                                            >
                                                                تایید
                                                            </button>
                                                        )}
                                                        {canApprove && l.approvalStatus !== 'REVISION_NEEDED' && (
                                                            <button
                                                                type="button"
                                                                onClick={() => handleApproveLog(l.id, 'REVISION_NEEDED')}
                                                                className="px-2.5 py-1 rounded-lg bg-amber-100 hover:bg-amber-200 text-amber-800 font-bold text-[11px]"
                                                            >
                                                                نیازمند اصلاح
                                                            </button>
                                                        )}
                                                        <span
                                                            className={`px-2 py-1 rounded-lg text-[10px] font-bold ${
                                                                l.approvalStatus === 'APPROVED'
                                                                    ? 'bg-emerald-50 text-emerald-700'
                                                                    : l.approvalStatus === 'REVISION_NEEDED'
                                                                    ? 'bg-rose-50 text-rose-700'
                                                                    : 'bg-slate-200 text-slate-600'
                                                            }`}
                                                        >
                                                            {l.approvalStatus === 'APPROVED'
                                                                ? 'تایید شده'
                                                                : l.approvalStatus === 'REVISION_NEEDED'
                                                                ? 'نیازمند اصلاح'
                                                                : 'در انتظار'}
                                                        </span>
                                                    </div>
                                                </div>
                                            );
                                        })}
                                </div>
                            </div>
                        </div>
                    )}

                    {/* ==================== TAB 4: MAN-HOURS & PRODUCTIVITY ANALYTICS ==================== */}
                    {activeTab === 'analytics' && (
                        <div className="space-y-6">
                            {/* Scope Switcher + New Project */}
                            <div className="bg-white dark:bg-slate-800 rounded-2xl border border-slate-200 dark:border-slate-700 p-4 flex flex-wrap items-center justify-between gap-3">
                                <div className="flex items-center gap-2 text-xs">
                                    <span className="font-bold text-slate-600 dark:text-slate-300">بازه گزارش نفر-ساعت:</span>
                                    {[
                                        { id: 'week', label: 'هفته جاری' },
                                        { id: 'month', label: 'ماه جاری شمسی' },
                                        { id: 'all', label: 'کل سوابق' },
                                    ].map((r) => (
                                        <button
                                            key={r.id}
                                            type="button"
                                            onClick={() => setAnalyticsRange(r.id as any)}
                                            className={`px-3 py-1.5 rounded-xl font-bold transition-colors ${
                                                analyticsRange === r.id
                                                    ? 'bg-sky-600 text-white'
                                                    : 'bg-slate-100 dark:bg-slate-900 text-slate-600 dark:text-slate-300'
                                            }`}
                                        >
                                            {r.label}
                                        </button>
                                    ))}
                                </div>

                                <button
                                    type="button"
                                    onClick={() => setIsProjectModalOpen(true)}
                                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold shadow-sm"
                                >
                                    <Plus className="w-4 h-4" />
                                    تعریف پروژه جدید (با بودجه نفر-ساعت)
                                </button>
                            </div>

                            {/* KPI Cards */}
                            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                                <div className="bg-white dark:bg-slate-800 rounded-2xl border border-slate-200 dark:border-slate-700 p-4 shadow-sm">
                                    <div className="text-xs text-slate-500 font-bold">مجموع نفر-ساعت کل سازمان</div>
                                    <div className="text-2xl font-black text-sky-600 dark:text-sky-400 mt-1">
                                        {overallAnalyticsKpis.totalHours.toLocaleString('fa-IR')} نفر-ساعت
                                    </div>
                                    <div className="text-[11px] text-slate-400 mt-1">
                                        از {overallAnalyticsKpis.logsCount.toLocaleString('fa-IR')} فعالیت ثبت‌شده
                                    </div>
                                </div>
                                <div className="bg-white dark:bg-slate-800 rounded-2xl border border-slate-200 dark:border-slate-700 p-4 shadow-sm">
                                    <div className="text-xs text-slate-500 font-bold">نفر-ساعت مأموریت‌های برون‌سازمانی</div>
                                    <div className="text-2xl font-black text-amber-600 dark:text-amber-400 mt-1">
                                        {overallAnalyticsKpis.missionHours.toLocaleString('fa-IR')} نفر-ساعت
                                    </div>
                                    <div className="text-[11px] text-slate-400 mt-1">مأموریت‌های میدانی، پلاک و اداری</div>
                                </div>
                                <div className="bg-white dark:bg-slate-800 rounded-2xl border border-slate-200 dark:border-slate-700 p-4 shadow-sm">
                                    <div className="text-xs text-slate-500 font-bold">اضافه‌کار / مازاد بر استاندارد روزانه</div>
                                    <div className="text-2xl font-black text-rose-600 dark:text-rose-400 mt-1">
                                        {overallAnalyticsKpis.overtimeHours.toLocaleString('fa-IR')} نفر-ساعت
                                    </div>
                                    <div className="text-[11px] text-slate-400 mt-1">مبنا: قانون کار ایران (۴۴ ساعت/هفته)</div>
                                </div>
                                <div className="bg-white dark:bg-slate-800 rounded-2xl border border-slate-200 dark:border-slate-700 p-4 shadow-sm">
                                    <div className="text-xs text-slate-500 font-bold">نرخ تکمیل وظایف محوله</div>
                                    <div className="text-2xl font-black text-emerald-600 dark:text-emerald-400 mt-1">
                                        {overallAnalyticsKpis.completionRate.toLocaleString('fa-IR')}٪
                                    </div>
                                    <div className="text-[11px] text-slate-400 mt-1">
                                        استاندارد PMI / ردیابی وظایف
                                    </div>
                                </div>
                            </div>

                            {/* Charts Row */}
                            <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
                                {/* Project Man-Hours Chart */}
                                <div className="bg-white dark:bg-slate-800 rounded-2xl border border-slate-200 dark:border-slate-700 p-5 shadow-sm">
                                    <h3 className="text-sm font-black text-slate-800 dark:text-white mb-4">
                                        نفر-ساعت صرف‌شده به تفکیک پروژه (در برابر بودجه)
                                    </h3>
                                    <div className="h-72" dir="ltr">
                                        <ResponsiveContainer width="100%" height="100%">
                                            <BarChart data={projectManHoursStats}>
                                                <CartesianGrid strokeDasharray="3 3" opacity={0.25} />
                                                <XAxis dataKey="shortName" tick={{ fontSize: 11 }} />
                                                <YAxis tick={{ fontSize: 11 }} />
                                                <Tooltip />
                                                <Legend />
                                                <Bar dataKey="hours" name="نفر-ساعت واقعی" fill="#0ea5e9" radius={[6, 6, 0, 0]} />
                                                <Bar dataKey="budgetHours" name="بودجه (ساعت)" fill="#cbd5e1" radius={[6, 6, 0, 0]} />
                                            </BarChart>
                                        </ResponsiveContainer>
                                    </div>
                                </div>

                                {/* Staff Hours Chart vs Iran 44h Standard */}
                                <div className="bg-white dark:bg-slate-800 rounded-2xl border border-slate-200 dark:border-slate-700 p-5 shadow-sm">
                                    <h3 className="text-sm font-black text-slate-800 dark:text-white mb-4">
                                        ساعات کارکرد پرسنل (مقایسه با استاندارد ۴۴ ساعته ایران)
                                    </h3>
                                    <div className="h-72" dir="ltr">
                                        <ResponsiveContainer width="100%" height="100%">
                                            <BarChart data={staffManHoursStats.slice(0, 10)}>
                                                <CartesianGrid strokeDasharray="3 3" opacity={0.25} />
                                                <XAxis dataKey="fullName" tick={{ fontSize: 10 }} />
                                                <YAxis tick={{ fontSize: 11 }} />
                                                <Tooltip />
                                                <Legend />
                                                {analyticsRange === 'week' && (
                                                    <ReferenceLine
                                                        y={IRAN_STANDARD_WEEKLY_HOURS}
                                                        stroke="#ef4444"
                                                        strokeDasharray="4 4"
                                                        label="استاندارد ۴۴س"
                                                    />
                                                )}
                                                <Bar dataKey="totalHours" name="ساعت کل" fill="#10b981" radius={[6, 6, 0, 0]} />
                                                <Bar dataKey="missionHours" name="مأموریت" fill="#f59e0b" radius={[6, 6, 0, 0]} />
                                            </BarChart>
                                        </ResponsiveContainer>
                                    </div>
                                </div>

                                {/* Department Distribution Donut Chart */}
                                <div className="bg-white dark:bg-slate-800 rounded-2xl border border-slate-200 dark:border-slate-700 p-5 shadow-sm">
                                    <h3 className="text-sm font-black text-slate-800 dark:text-white mb-4">
                                        سهم نفر-ساعت بر اساس واحدهای چارت سازمانی
                                    </h3>
                                    {departmentBreakdown.length === 0 ? (
                                        <div className="h-72 flex items-center justify-center text-xs text-slate-400">
                                            هنوز فعالیتی در این بازه ثبت نشده است
                                        </div>
                                    ) : (
                                        <div className="h-72" dir="ltr">
                                            <ResponsiveContainer width="100%" height="100%">
                                                <PieChart>
                                                    <Pie
                                                        data={departmentBreakdown}
                                                        dataKey="hours"
                                                        nameKey="name"
                                                        cx="50%"
                                                        cy="45%"
                                                        innerRadius={48}
                                                        outerRadius={78}
                                                        paddingAngle={3}
                                                    >
                                                        {departmentBreakdown.map((entry, idx) => (
                                                            <Cell key={entry.name} fill={CHART_COLORS[idx % CHART_COLORS.length]} />
                                                        ))}
                                                    </Pie>
                                                    <Tooltip />
                                                    <Legend />
                                                </PieChart>
                                            </ResponsiveContainer>
                                        </div>
                                    )}
                                </div>
                            </div>

                            {/* Category Man-Hours Breakdown */}
                            <div className="bg-white dark:bg-slate-800 rounded-2xl border border-slate-200 dark:border-slate-700 p-5 space-y-3 shadow-sm">
                                <h3 className="text-sm font-black text-slate-800 dark:text-white">
                                    نفر-ساعت صرف‌شده به تفکیک دسته‌بندی فعالیت‌ها و مراجعات
                                </h3>
                                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
                                    {categoryManHoursStats.map((c) => (
                                        <div
                                            key={c.title}
                                            className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-900/50 border border-slate-200 dark:border-slate-700 space-y-2"
                                        >
                                            <div className="flex items-center justify-between gap-2">
                                                <span className="text-xs font-extrabold text-slate-800 dark:text-slate-100 truncate">
                                                    {c.title}
                                                </span>
                                                <span className="text-xs font-black text-sky-600 dark:text-sky-400 shrink-0">
                                                    {c.hours.toLocaleString('fa-IR')} نفر-ساعت
                                                </span>
                                            </div>
                                            <div className="h-1.5 w-full bg-slate-200 dark:bg-slate-700 rounded-full overflow-hidden">
                                                <div
                                                    className="h-full bg-sky-500 rounded-full"
                                                    style={{ width: `${Math.min(100, c.sharePct)}%` }}
                                                />
                                            </div>
                                            <div className="flex items-center justify-between text-[10px] text-slate-500">
                                                <span>{c.count.toLocaleString('fa-IR')} فعالیت • مأموریت: {c.missionHours.toLocaleString('fa-IR')} س</span>
                                                <span className="font-bold">{c.sharePct.toLocaleString('fa-IR')}٪</span>
                                            </div>
                                        </div>
                                    ))}
                                </div>
                            </div>

                            {/* Project Budget & Man-Hours Table */}
                            <div className="bg-white dark:bg-slate-800 rounded-2xl border border-slate-200 dark:border-slate-700 p-5 space-y-3 shadow-sm">
                                <h3 className="text-sm font-black text-slate-800 dark:text-white">
                                    جدول نفر-ساعت پروژه‌ها و واحدها
                                </h3>
                                <div className="overflow-x-auto">
                                    <table className="w-full text-right text-xs">
                                        <thead className="bg-slate-50 dark:bg-slate-900/70 border-b border-slate-200 dark:border-slate-700">
                                            <tr>
                                                <th className="py-2.5 px-3 font-bold">کد / نام پروژه</th>
                                                <th className="py-2.5 px-3 font-bold">واحد متولی</th>
                                                <th className="py-2.5 px-3 font-bold">تعداد پرسنل درگیر</th>
                                                <th className="py-2.5 px-3 font-bold">نفر-ساعت واقعی</th>
                                                <th className="py-2.5 px-3 font-bold">بودجه پیش‌بینی</th>
                                                <th className="py-2.5 px-3 font-bold">درصد مصرف بودجه</th>
                                            </tr>
                                        </thead>
                                        <tbody className="divide-y divide-slate-100 dark:divide-slate-700">
                                            {projectManHoursStats.map((row) => (
                                                <tr key={row.project.id}>
                                                    <td className="py-2.5 px-3">
                                                        <div className="font-extrabold text-slate-800 dark:text-white">{row.project.name}</div>
                                                        <div className="text-[10px] font-mono text-slate-400">{row.project.code}</div>
                                                    </td>
                                                    <td className="py-2.5 px-3 text-slate-600 dark:text-slate-300">{row.project.department}</td>
                                                    <td className="py-2.5 px-3 font-bold">{row.contributorsCount.toLocaleString('fa-IR')} نفر</td>
                                                    <td className="py-2.5 px-3 font-black text-sky-600">{row.hours.toLocaleString('fa-IR')} نفر-ساعت</td>
                                                    <td className="py-2.5 px-3 text-slate-600">{row.budgetHours.toLocaleString('fa-IR')} ساعت</td>
                                                    <td className="py-2.5 px-3">
                                                        <div className="flex items-center gap-2">
                                                            <div className="w-24 h-2 bg-slate-100 dark:bg-slate-700 rounded-full overflow-hidden">
                                                                <div
                                                                    className={`h-full rounded-full ${
                                                                        row.budgetUsedPct > 100 ? 'bg-rose-500' : 'bg-emerald-500'
                                                                    }`}
                                                                    style={{ width: `${Math.min(100, row.budgetUsedPct)}%` }}
                                                                />
                                                            </div>
                                                            <span className="font-bold">{row.budgetUsedPct.toLocaleString('fa-IR')}٪</span>
                                                        </div>
                                                    </td>
                                                </tr>
                                            ))}
                                        </tbody>
                                    </table>
                                </div>
                            </div>

                            {/* Staff Individual Productivity Table */}
                            <div className="bg-white dark:bg-slate-800 rounded-2xl border border-slate-200 dark:border-slate-700 p-5 space-y-3 shadow-sm">
                                <h3 className="text-sm font-black text-slate-800 dark:text-white">
                                    کارکرد تفکیکی پرسنل و انطباق با استاندارد کار ایران
                                </h3>
                                <div className="overflow-x-auto">
                                    <table className="w-full text-right text-xs">
                                        <thead className="bg-slate-50 dark:bg-slate-900/70 border-b border-slate-200 dark:border-slate-700">
                                            <tr>
                                                <th className="py-2.5 px-3 font-bold">نام / نام کاربری</th>
                                                <th className="py-2.5 px-3 font-bold">سمت و واحد (از چارت)</th>
                                                <th className="py-2.5 px-3 font-bold">کل کارکرد</th>
                                                <th className="py-2.5 px-3 font-bold">مأموریت</th>
                                                <th className="py-2.5 px-3 font-bold">جلسات</th>
                                                <th className="py-2.5 px-3 font-bold">اضافه‌کار</th>
                                                <th className="py-2.5 px-3 font-bold">نسبت به ظرفیت استاندارد</th>
                                            </tr>
                                        </thead>
                                        <tbody className="divide-y divide-slate-100 dark:divide-slate-700">
                                            {staffManHoursStats.map((s) => (
                                                <tr key={s.username}>
                                                    <td className="py-2.5 px-3">
                                                        <div className="font-extrabold text-slate-800 dark:text-white">{s.fullName}</div>
                                                        <div className="text-[10px] font-mono text-sky-600" dir="ltr">@{s.username}</div>
                                                    </td>
                                                    <td className="py-2.5 px-3">
                                                        <div className="font-bold text-slate-700 dark:text-slate-200">{s.positionTitle}</div>
                                                        <div className="text-[10px] text-slate-400">{s.department}</div>
                                                    </td>
                                                    <td className="py-2.5 px-3 font-black text-emerald-600">{s.totalHours.toLocaleString('fa-IR')} ساعت</td>
                                                    <td className="py-2.5 px-3 text-amber-600 font-bold">{s.missionHours.toLocaleString('fa-IR')} س</td>
                                                    <td className="py-2.5 px-3 text-purple-600 font-bold">{s.meetingHours.toLocaleString('fa-IR')} س</td>
                                                    <td className="py-2.5 px-3 text-rose-600 font-bold">{s.overtimeHours.toLocaleString('fa-IR')} س</td>
                                                    <td className="py-2.5 px-3 font-bold">
                                                        {s.utilizationPct.toLocaleString('fa-IR')}٪ ({s.totalHours.toLocaleString('fa-IR')} / {s.capacityHours.toLocaleString('fa-IR')} س)
                                                    </td>
                                                </tr>
                                            ))}
                                        </tbody>
                                    </table>
                                </div>
                            </div>
                        </div>
                    )}
                </>
            )}

            {/* New Task / Mission Assignment Modal */}
            {isTaskModalOpen && (
                <div
                    className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-sm"
                    onClick={() => setIsTaskModalOpen(false)}
                >
                    <div
                        className="bg-white dark:bg-slate-800 rounded-2xl shadow-2xl border border-slate-200 dark:border-slate-700 w-full max-w-lg p-6 space-y-4"
                        onClick={(e) => e.stopPropagation()}
                    >
                        <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-700 pb-3">
                            <h3 className="text-base font-black text-slate-800 dark:text-white">
                                تعریف و تخصیص وظیفه / مأموریت جدید
                            </h3>
                            <button type="button" onClick={() => setIsTaskModalOpen(false)} className="text-slate-400 hover:text-slate-600">
                                <X className="w-5 h-5" />
                            </button>
                        </div>

                        <form onSubmit={handleCreateTask} className="space-y-3 text-xs">
                            {/* 1-Click Categorized Task Preset Picker */}
                            <div className="p-2.5 rounded-xl bg-slate-50 dark:bg-slate-900/60 border border-slate-200 dark:border-slate-700 space-y-1.5">
                                <div className="text-[11px] font-bold text-slate-600 dark:text-slate-300">
                                    انتخاب سریع از دسته‌بندی فعالیت‌ها (بدون نیاز به تایپ):
                                </div>
                                <select
                                    value=""
                                    onChange={(e) => {
                                        const pickedTitle = e.target.value;
                                        if (!pickedTitle) return;
                                        setNewTaskTitle(pickedTitle);
                                        const meta = findPresetMetaByTitle(pickedTitle);
                                        if (meta) {
                                            setNewTaskProjectId(meta.defaultProjectId);
                                            setNewTaskType(
                                                meta.activityType === 'MISSION'
                                                    ? 'MISSION'
                                                    : meta.activityType === 'MEETING'
                                                    ? 'MEETING'
                                                    : 'ASSIGNED_TASK'
                                            );
                                        }
                                    }}
                                    className="w-full px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 font-bold text-slate-700 dark:text-slate-200"
                                >
                                    <option value="">— انتخاب عنوان آماده از دسته‌بندی فعالیت‌ها —</option>
                                    {ACTIVITY_PRESET_CATEGORIES.map((cat) => (
                                        <optgroup key={cat.id} label={cat.title}>
                                            {cat.items.map((item) => (
                                                <option key={item.title} value={item.title}>
                                                    {item.title} {item.workLocation === 'FIELD_MISSION' ? '(مأموریت)' : ''}
                                                </option>
                                            ))}
                                        </optgroup>
                                    ))}
                                </select>
                            </div>

                            <div>
                                <label className="block font-bold mb-1">عنوان وظیفه یا مأموریت *</label>
                                <input
                                    type="text"
                                    required
                                    value={newTaskTitle}
                                    onChange={(e) => setNewTaskTitle(e.target.value)}
                                    placeholder="مثلاً: پیگیری مدارک لیزینگ ۵ پرونده جدید"
                                    className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900"
                                />
                            </div>
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                                <div>
                                    <label className="block font-bold mb-1">مسئول انجام (از چارت سازمانی)</label>
                                    <select
                                        value={newTaskAssignee}
                                        onChange={(e) => setNewTaskAssignee(e.target.value)}
                                        className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 font-bold"
                                    >
                                        {personnelList.map((p) => (
                                            <option key={p.username} value={p.username}>
                                                {p.fullName} ({p.positionTitle})
                                            </option>
                                        ))}
                                    </select>
                                </div>
                                <div>
                                    <label className="block font-bold mb-1">پروژه / سرفصل نفر-ساعت</label>
                                    <select
                                        value={newTaskProjectId}
                                        onChange={(e) => setNewTaskProjectId(e.target.value)}
                                        className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900"
                                    >
                                        {projects.map((p) => (
                                            <option key={p.id} value={p.id}>
                                                {p.name}
                                            </option>
                                        ))}
                                    </select>
                                </div>
                            </div>
                            <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                                <div>
                                    <label className="block font-bold mb-1">نوع کار</label>
                                    <select
                                        value={newTaskType}
                                        onChange={(e) => setNewTaskType(e.target.value as ActivityTaskType)}
                                        className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900"
                                    >
                                        <option value="ASSIGNED_TASK">وظیفه محوله</option>
                                        <option value="MISSION">مأموریت</option>
                                        <option value="DAILY_DUTY">کار روزانه</option>
                                        <option value="PROJECT_MILESTONE">کار پروژه‌ای</option>
                                        <option value="MEETING">جلسه</option>
                                    </select>
                                </div>
                                <div>
                                    <label className="block font-bold mb-1">اولویت</label>
                                    <select
                                        value={newTaskPriority}
                                        onChange={(e) => setNewTaskPriority(e.target.value as ActivityTaskPriority)}
                                        className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900"
                                    >
                                        <option value="LOW">کم</option>
                                        <option value="MEDIUM">عادی</option>
                                        <option value="HIGH">مهم</option>
                                        <option value="URGENT">فوری</option>
                                    </select>
                                </div>
                                <div>
                                    <label className="block font-bold mb-1">تخمین زمان (دقیقه)</label>
                                    <input
                                        type="number"
                                        min={15}
                                        step={15}
                                        value={newTaskEstMinutes}
                                        onChange={(e) => setNewTaskEstMinutes(Number(e.target.value))}
                                        className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900"
                                    />
                                </div>
                            </div>
                            <div>
                                <label className="block font-bold mb-1">تاریخ سررسید (شمسی)</label>
                                <PersianDatePicker value={newTaskDueDate} onChange={setNewTaskDueDate} />
                            </div>
                            <div>
                                <label className="block font-bold mb-1">توضیحات تکمیلی (اختیاری)</label>
                                <textarea
                                    rows={2}
                                    value={newTaskDesc}
                                    onChange={(e) => setNewTaskDesc(e.target.value)}
                                    className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900"
                                />
                            </div>
                            <div className="flex justify-end gap-2 pt-3 border-t border-slate-100 dark:border-slate-700">
                                <button
                                    type="button"
                                    onClick={() => setIsTaskModalOpen(false)}
                                    className="px-4 py-2 rounded-xl bg-slate-100 dark:bg-slate-700 font-bold"
                                >
                                    انصراف
                                </button>
                                <button
                                    type="submit"
                                    className="px-5 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white font-bold"
                                >
                                    ثبت و تخصیص کار
                                </button>
                            </div>
                        </form>
                    </div>
                </div>
            )}

            {/* New Project Modal */}
            {isProjectModalOpen && (
                <div
                    className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-sm"
                    onClick={() => setIsProjectModalOpen(false)}
                >
                    <div
                        className="bg-white dark:bg-slate-800 rounded-2xl shadow-2xl border border-slate-200 dark:border-slate-700 w-full max-w-md p-6 space-y-4"
                        onClick={(e) => e.stopPropagation()}
                    >
                        <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-700 pb-3">
                            <h3 className="text-base font-black text-slate-800 dark:text-white">
                                تعریف پروژه جدید برای سنجش نفر-ساعت
                            </h3>
                            <button type="button" onClick={() => setIsProjectModalOpen(false)} className="text-slate-400">
                                <X className="w-5 h-5" />
                            </button>
                        </div>

                        <form onSubmit={handleCreateProject} className="space-y-3 text-xs">
                            <div>
                                <label className="block font-bold mb-1">نام پروژه *</label>
                                <input
                                    type="text"
                                    required
                                    value={newProjectName}
                                    onChange={(e) => setNewProjectName(e.target.value)}
                                    placeholder="مثلاً: کمپین فروش زمستانه خودروها"
                                    className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900"
                                />
                            </div>
                            <div className="grid grid-cols-2 gap-3">
                                <div>
                                    <label className="block font-bold mb-1">کد پروژه</label>
                                    <input
                                        type="text"
                                        value={newProjectCode}
                                        onChange={(e) => setNewProjectCode(e.target.value)}
                                        placeholder="PRJ-07"
                                        className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 font-mono"
                                    />
                                </div>
                                <div>
                                    <label className="block font-bold mb-1">بودجه (نفر-ساعت)</label>
                                    <input
                                        type="number"
                                        min={1}
                                        value={newProjectBudgetHours}
                                        onChange={(e) => setNewProjectBudgetHours(Number(e.target.value))}
                                        className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900"
                                    />
                                </div>
                            </div>
                            <div className="grid grid-cols-2 gap-3">
                                <div>
                                    <label className="block font-bold mb-1">واحد متولی</label>
                                    <select
                                        value={newProjectDept}
                                        onChange={(e) => setNewProjectDept(e.target.value)}
                                        className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900"
                                    >
                                        {ORG_DEPARTMENTS.map((d) => (
                                            <option key={d.name} value={d.name}>
                                                {d.name}
                                            </option>
                                        ))}
                                    </select>
                                </div>
                                <div>
                                    <label className="block font-bold mb-1">دسته‌بندی (PMI)</label>
                                    <select
                                        value={newProjectCategory}
                                        onChange={(e) => setNewProjectCategory(e.target.value as ActivityProjectCategory)}
                                        className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900"
                                    >
                                        <option value="PROJECT">پروژه مستقل</option>
                                        <option value="OPERATIONAL">عملیات مستمر</option>
                                        <option value="CAMPAIGN">کمپین</option>
                                        <option value="MISSION">مأموریت ویژه</option>
                                        <option value="IMPROVEMENT">بهبود فرآیند (ISO)</option>
                                        <option value="SUPPORT">پشتیبانی</option>
                                    </select>
                                </div>
                            </div>
                            <div className="flex justify-end gap-2 pt-3 border-t border-slate-100 dark:border-slate-700">
                                <button
                                    type="button"
                                    onClick={() => setIsProjectModalOpen(false)}
                                    className="px-4 py-2 rounded-xl bg-slate-100 dark:bg-slate-700 font-bold"
                                >
                                    انصراف
                                </button>
                                <button
                                    type="submit"
                                    className="px-5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold"
                                >
                                    ایجاد پروژه
                                </button>
                            </div>
                        </form>
                    </div>
                </div>
            )}

            {toast && <Toast message={toast.message} type={toast.type} onClose={() => setToast(null)} />}
        </div>
    );
};

export default ActivityManagementPage;
