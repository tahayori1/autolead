import React, { useMemo, useState } from 'react';
import type {
    ActivityApprovalStatus,
    ActivityLogEntry,
    ActivityLogType,
    ActivityProject,
    ActivityWorkLocation,
} from '../types';
import {
    IRAN_STANDARD_WEEKLY_HOURS,
    ORG_DEPARTMENTS,
    formatMinutesCompact,
    formatMinutesToPersonHoursFa,
    getCategoryTitleForActivityTitle,
    normalizeJalaliDate,
} from '../utils/orgAndActivityStore';
import type { StaffVoipSummary } from '../utils/voipActivitySync';
import PersianDatePicker from './PersianDatePicker';
import {
    Users,
    Clock,
    PhoneCall,
    ShieldCheck,
    Search,
    Download,
    Check,
    AlertTriangle,
    Trash2,
    ArrowUpRight,
    Layers,
    Filter,
} from 'lucide-react';

export interface PersonnelSummaryItem {
    username: string;
    fullName: string;
    positionTitle: string;
    department: string;
    weeklyCapacityHours: number;
}

interface TeamActivityMonitorTabProps {
    logs: ActivityLogEntry[];
    projectsById: Map<string, ActivityProject>;
    personnelList: PersonnelSummaryItem[];
    voipSummaryByUsername: Record<string, StaffVoipSummary>;
    loggedInUsername: string;
    isAdmin: boolean;
    todayJalali: string;
    yesterdayJalali: string;
    currentWeekDates: Set<string>;
    activityTypeMeta: Record<ActivityLogType, { label: string; badge: string }>;
    workLocationMeta: Record<ActivityWorkLocation, { label: string; icon: React.ReactNode }>;
    onApproveLog: (logId: string, status: ActivityApprovalStatus) => Promise<void>;
    onBulkApproveLogs: (logIds: string[]) => Promise<void>;
    onDeleteLog: (logId: string) => Promise<void>;
    onSwitchToPersonQuickLog: (username: string) => void;
    onExportCsv: (filteredLogs: ActivityLogEntry[]) => void;
}

type DateScope = 'all' | 'today' | 'yesterday' | 'week' | 'month' | 'custom';
type SourceScope = 'ALL' | 'MANUAL' | 'VOIP';

const TeamActivityMonitorTab: React.FC<TeamActivityMonitorTabProps> = ({
    logs,
    projectsById,
    personnelList,
    voipSummaryByUsername,
    loggedInUsername,
    isAdmin,
    todayJalali,
    yesterdayJalali,
    currentWeekDates,
    activityTypeMeta,
    workLocationMeta,
    onApproveLog,
    onBulkApproveLogs,
    onDeleteLog,
    onSwitchToPersonQuickLog,
    onExportCsv,
}) => {
    const selfLower = loggedInUsername.toLowerCase();

    // Staff filter: 'OTHERS' (all other employees), 'ALL' (all including self), or specific username
    const [staffFilter, setStaffFilter] = useState<string>('ALL');
    const [deptFilter, setDeptFilter] = useState<string>('ALL');
    const [dateScope, setDateScope] = useState<DateScope>('all');
    const [customDate, setCustomDate] = useState<string>(todayJalali);
    const [sourceFilter, setSourceFilter] = useState<SourceScope>('ALL');
    const [approvalFilter, setApprovalFilter] = useState<string>('ALL');
    const [searchText, setSearchText] = useState<string>('');
    const [onlyOthersInGrid, setOnlyOthersInGrid] = useState<boolean>(false);

    const personnelMapByLower = useMemo(() => {
        const m = new Map<string, PersonnelSummaryItem>();
        personnelList.forEach((p) => m.set(p.username.toLowerCase(), p));
        return m;
    }, [personnelList]);

    // Ensure every user who has logs is also visible even if removed from StaffUsers
    const fullStaffCardsData = useMemo(() => {
        const seen = new Set<string>();
        const allPeople: PersonnelSummaryItem[] = [...personnelList];
        personnelList.forEach((p) => seen.add(p.username.toLowerCase()));

        logs.forEach((l) => {
            const uLower = (l.username || '').toLowerCase();
            if (!uLower || seen.has(uLower)) return;
            seen.add(uLower);
            allPeople.push({
                username: l.username,
                fullName: l.fullName || l.username,
                positionTitle: l.positionTitle || 'پرسنل',
                department: l.department || 'سایر',
                weeklyCapacityHours: IRAN_STANDARD_WEEKLY_HOURS,
            });
        });

        const monthPrefix = todayJalali.slice(0, 7);

        return allPeople
            .filter((p) => {
                if (onlyOthersInGrid && p.username.toLowerCase() === selfLower) return false;
                if (deptFilter !== 'ALL' && p.department !== deptFilter) return false;
                return true;
            })
            .map((p) => {
                const uLower = p.username.toLowerCase();
                const userLogs = logs.filter((l) => (l.username || '').toLowerCase() === uLower);
                const todayMins = userLogs
                    .filter((l) => l.dateJalali === todayJalali)
                    .reduce((s, l) => s + l.durationMinutes, 0);
                const weekMins = userLogs
                    .filter((l) => currentWeekDates.has(l.dateJalali))
                    .reduce((s, l) => s + l.durationMinutes, 0);
                const monthMins = userLogs
                    .filter((l) => l.dateJalali.startsWith(monthPrefix))
                    .reduce((s, l) => s + l.durationMinutes, 0);
                const pendingCount = userLogs.filter((l) => l.approvalStatus === 'PENDING').length;
                const voipStat = voipSummaryByUsername[uLower];
                const voipTodayCalls = voipStat?.todayCalls || 0;
                const voipWeekCalls = Math.max(voipStat?.weekCalls || 0, voipStat?.scoreWeekCalls || 0);
                const latestLog = userLogs[0] || null;

                return {
                    person: p,
                    isSelf: uLower === selfLower,
                    todayMins,
                    weekMins,
                    monthMins,
                    totalCount: userLogs.length,
                    pendingCount,
                    voipTodayCalls,
                    voipWeekCalls,
                    latestLog,
                };
            })
            .sort((a, b) => {
                // Prioritize employees with activity today/this week, then alphabetically
                if (b.weekMins !== a.weekMins) return b.weekMins - a.weekMins;
                if (b.totalCount !== a.totalCount) return b.totalCount - a.totalCount;
                return a.person.fullName.localeCompare(b.person.fullName, 'fa');
            });
    }, [
        personnelList,
        logs,
        onlyOthersInGrid,
        selfLower,
        deptFilter,
        todayJalali,
        currentWeekDates,
        voipSummaryByUsername,
    ]);

    const filteredLogs = useMemo(() => {
        const q = searchText.trim().toLowerCase();
        const monthPrefix = todayJalali.slice(0, 7);
        const normCustom = normalizeJalaliDate(customDate);

        return logs.filter((l) => {
            const uLower = (l.username || '').toLowerCase();
            if (staffFilter === 'OTHERS' && uLower === selfLower) return false;
            if (staffFilter !== 'ALL' && staffFilter !== 'OTHERS' && uLower !== staffFilter.toLowerCase()) {
                return false;
            }

            if (deptFilter !== 'ALL') {
                const pMeta = personnelMapByLower.get(uLower);
                const effDept = pMeta?.department || l.department;
                if (effDept !== deptFilter) return false;
            }

            if (dateScope === 'today' && l.dateJalali !== todayJalali) return false;
            if (dateScope === 'yesterday' && l.dateJalali !== yesterdayJalali) return false;
            if (dateScope === 'week' && !currentWeekDates.has(l.dateJalali)) return false;
            if (dateScope === 'month' && !l.dateJalali.startsWith(monthPrefix)) return false;
            if (dateScope === 'custom' && l.dateJalali !== normCustom) return false;

            const isVoip = l.source === 'VOIP_AUTO' || l.id.startsWith('voip_auto_');
            if (sourceFilter === 'VOIP' && !isVoip) return false;
            if (sourceFilter === 'MANUAL' && isVoip) return false;

            if (approvalFilter !== 'ALL' && l.approvalStatus !== approvalFilter) return false;

            if (q) {
                const hay = `${l.taskTitle} ${l.fullName} ${l.username} ${l.department} ${l.note || ''}`.toLowerCase();
                if (!hay.includes(q)) return false;
            }

            return true;
        });
    }, [
        logs,
        staffFilter,
        selfLower,
        deptFilter,
        personnelMapByLower,
        dateScope,
        todayJalali,
        yesterdayJalali,
        currentWeekDates,
        customDate,
        sourceFilter,
        approvalFilter,
        searchText,
    ]);

    const summaryStats = useMemo(() => {
        const otherLogs = logs.filter((l) => (l.username || '').toLowerCase() !== selfLower);
        const activeTodaySet = new Set(
            logs.filter((l) => l.dateJalali === todayJalali).map((l) => (l.username || '').toLowerCase())
        );
        const othersTodayMins = otherLogs
            .filter((l) => l.dateJalali === todayJalali)
            .reduce((s, l) => s + l.durationMinutes, 0);
        const othersWeekMins = otherLogs
            .filter((l) => currentWeekDates.has(l.dateJalali))
            .reduce((s, l) => s + l.durationMinutes, 0);
        const pendingAllCount = logs.filter((l) => l.approvalStatus === 'PENDING').length;
        const filteredTotalMins = filteredLogs.reduce((s, l) => s + l.durationMinutes, 0);
        const filteredPendingIds = filteredLogs.filter((l) => l.approvalStatus === 'PENDING').map((l) => l.id);

        return {
            activeTodayCount: activeTodaySet.size,
            othersTodayMins,
            othersWeekMins,
            pendingAllCount,
            filteredTotalMins,
            filteredPendingIds,
        };
    }, [logs, selfLower, todayJalali, currentWeekDates, filteredLogs]);

    return (
        <div className="space-y-5">
            {/* Top Team Monitoring KPIs */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                <div className="bg-white dark:bg-slate-800 rounded-2xl border border-slate-200 dark:border-slate-700 p-4 shadow-xs">
                    <div className="text-[11px] font-bold text-slate-500">پرسنل فعال امروز</div>
                    <div className="text-xl font-black text-sky-600 dark:text-sky-400 mt-1">
                        {summaryStats.activeTodayCount.toLocaleString('fa-IR')} نفر از {personnelList.length.toLocaleString('fa-IR')}
                    </div>
                    <div className="text-[10px] text-slate-400 mt-0.5">شامل ثبت دستی و تماس‌های VOIP</div>
                </div>
                <div className="bg-white dark:bg-slate-800 rounded-2xl border border-slate-200 dark:border-slate-700 p-4 shadow-xs">
                    <div className="text-[11px] font-bold text-slate-500">کارکرد سایر کارمندان (امروز)</div>
                    <div className="text-xl font-black text-emerald-600 dark:text-emerald-400 mt-1">
                        {formatMinutesToPersonHoursFa(summaryStats.othersTodayMins)}
                    </div>
                    <div className="text-[10px] text-slate-400 mt-0.5">تاریخ {todayJalali}</div>
                </div>
                <div className="bg-white dark:bg-slate-800 rounded-2xl border border-slate-200 dark:border-slate-700 p-4 shadow-xs">
                    <div className="text-[11px] font-bold text-slate-500">کارکرد سایر کارمندان (هفته جاری)</div>
                    <div className="text-xl font-black text-indigo-600 dark:text-indigo-400 mt-1">
                        {formatMinutesToPersonHoursFa(summaryStats.othersWeekMins)}
                    </div>
                    <div className="text-[10px] text-slate-400 mt-0.5">نفر-ساعت کل همکاران در هفته</div>
                </div>
                <div className="bg-white dark:bg-slate-800 rounded-2xl border border-slate-200 dark:border-slate-700 p-4 shadow-xs">
                    <div className="text-[11px] font-bold text-slate-500">فعالیت‌های در انتظار تایید</div>
                    <div className="text-xl font-black text-amber-600 dark:text-amber-400 mt-1">
                        {summaryStats.pendingAllCount.toLocaleString('fa-IR')} مورد
                    </div>
                    <div className="text-[10px] text-slate-400 mt-0.5">
                        {isAdmin ? 'دسترسی کامل ادمین به همه کارمندان' : 'دسترسی مدیر به زیرمجموعه چارت'}
                    </div>
                </div>
            </div>

            {/* Employee Live Status Cards */}
            <div className="bg-white dark:bg-slate-800 rounded-2xl border border-slate-200 dark:border-slate-700 p-5 space-y-4 shadow-sm">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div>
                        <h2 className="text-sm font-black text-slate-800 dark:text-white flex items-center gap-2">
                            <Users className="w-4 h-4 text-sky-600" />
                            نمای کلی کارکرد تک‌تک کارمندان (کلیک برای فیلتر فعالیت‌های هر کارمند)
                        </h2>
                        <p className="text-[11px] text-slate-500 mt-0.5">
                            با کلیک روی کارت هر کارمند، لیست فعالیت‌ها، مأموریت‌ها و تماس‌های VOIP او در پایین نمایش داده می‌شود.
                        </p>
                    </div>
                    <div className="flex flex-wrap items-center gap-2 text-xs">
                        <button
                            type="button"
                            onClick={() => {
                                setOnlyOthersInGrid(false);
                                setStaffFilter('ALL');
                            }}
                            className={`px-3 py-1.5 rounded-xl font-bold transition-colors ${
                                !onlyOthersInGrid && staffFilter === 'ALL'
                                    ? 'bg-sky-600 text-white'
                                    : 'bg-slate-100 dark:bg-slate-900 text-slate-600 dark:text-slate-300'
                            }`}
                        >
                            همه پرسنل
                        </button>
                        <button
                            type="button"
                            onClick={() => {
                                setOnlyOthersInGrid(true);
                                setStaffFilter('OTHERS');
                            }}
                            className={`px-3 py-1.5 rounded-xl font-bold transition-colors ${
                                onlyOthersInGrid || staffFilter === 'OTHERS'
                                    ? 'bg-indigo-600 text-white'
                                    : 'bg-slate-100 dark:bg-slate-900 text-slate-600 dark:text-slate-300'
                            }`}
                        >
                            فقط سایر کارمندان (به‌جز من)
                        </button>
                    </div>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3">
                    {fullStaffCardsData.map((card) => {
                        const isSelected =
                            staffFilter.toLowerCase() === card.person.username.toLowerCase();
                        const weekCapMins = (card.person.weeklyCapacityHours || IRAN_STANDARD_WEEKLY_HOURS) * 60;
                        const weekPct = Math.min(100, Math.round((card.weekMins / Math.max(1, weekCapMins)) * 100));

                        return (
                            <div
                                key={card.person.username}
                                onClick={() =>
                                    setStaffFilter(isSelected ? 'ALL' : card.person.username)
                                }
                                className={`cursor-pointer rounded-xl border p-3.5 transition-all space-y-2.5 ${
                                    isSelected
                                        ? 'border-sky-500 bg-sky-50/70 dark:bg-sky-950/30 ring-2 ring-sky-500/30'
                                        : 'border-slate-200 dark:border-slate-700 bg-slate-50/60 dark:bg-slate-900/40 hover:border-sky-300'
                                }`}
                            >
                                <div className="flex items-start justify-between gap-2">
                                    <div className="min-w-0">
                                        <div className="flex items-center gap-1.5 flex-wrap">
                                            <span className="font-black text-xs text-slate-800 dark:text-white truncate">
                                                {card.person.fullName}
                                            </span>
                                            {card.isSelf && (
                                                <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-slate-200 dark:bg-slate-700 text-slate-600 dark:text-slate-300">
                                                    شما
                                                </span>
                                            )}
                                            {card.pendingCount > 0 && (
                                                <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-amber-100 text-amber-800">
                                                    {card.pendingCount.toLocaleString('fa-IR')} در انتظار تایید
                                                </span>
                                            )}
                                        </div>
                                        <div className="text-[10px] text-slate-500 truncate mt-0.5">
                                            {card.person.positionTitle} • {card.person.department}
                                        </div>
                                    </div>
                                    <span className="text-[10px] font-mono text-sky-600 dark:text-sky-400 shrink-0" dir="ltr">
                                        @{card.person.username}
                                    </span>
                                </div>

                                <div className="grid grid-cols-3 gap-2 text-[11px] bg-white dark:bg-slate-800 rounded-lg p-2 border border-slate-100 dark:border-slate-700">
                                    <div>
                                        <div className="text-[10px] text-slate-400">امروز</div>
                                        <div className="font-black text-emerald-600 dark:text-emerald-400">
                                            {card.todayMins > 0 ? `${formatMinutesCompact(card.todayMins)} س` : '—'}
                                        </div>
                                    </div>
                                    <div>
                                        <div className="text-[10px] text-slate-400">هفته جاری</div>
                                        <div className="font-black text-sky-600 dark:text-sky-400">
                                            {formatMinutesCompact(card.weekMins)} / {card.person.weeklyCapacityHours.toLocaleString('fa-IR')} س
                                        </div>
                                    </div>
                                    <div>
                                        <div className="text-[10px] text-slate-400">تماس VOIP</div>
                                        <div className="font-black text-cyan-600 dark:text-cyan-400">
                                            {card.voipWeekCalls > 0
                                                ? `${card.voipWeekCalls.toLocaleString('fa-IR')} هفته`
                                                : '۰'}
                                        </div>
                                    </div>
                                </div>

                                <div className="h-1.5 w-full bg-slate-200 dark:bg-slate-700 rounded-full overflow-hidden">
                                    <div
                                        className={`h-full rounded-full ${
                                            card.weekMins > weekCapMins ? 'bg-amber-500' : 'bg-emerald-500'
                                        }`}
                                        style={{ width: `${weekPct}%` }}
                                    />
                                </div>

                                <div className="flex items-center justify-between gap-2 pt-0.5 text-[10px]">
                                    <span className="text-slate-500 truncate">
                                        {card.latestLog
                                            ? `آخرین: ${card.latestLog.taskTitle} (${card.latestLog.dateJalali})`
                                            : 'هنوز فعالیتی ثبت نشده'}
                                    </span>
                                    <button
                                        type="button"
                                        onClick={(e) => {
                                            e.stopPropagation();
                                            onSwitchToPersonQuickLog(card.person.username);
                                        }}
                                        className="inline-flex items-center gap-0.5 font-bold text-indigo-600 hover:underline shrink-0"
                                    >
                                        ثبت / مدیریت
                                        <ArrowUpRight className="w-3 h-3" />
                                    </button>
                                </div>
                            </div>
                        );
                    })}
                </div>
            </div>

            {/* Detailed Cross-Staff Activity Filter & Log Table */}
            <div className="bg-white dark:bg-slate-800 rounded-2xl border border-slate-200 dark:border-slate-700 p-5 space-y-4 shadow-sm">
                <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
                    <div>
                        <h3 className="text-sm font-black text-slate-800 dark:text-white flex items-center gap-2">
                            <Filter className="w-4 h-4 text-emerald-600" />
                            فهرست کامل فعالیت‌های پرسنل ({filteredLogs.length.toLocaleString('fa-IR')} مورد • مجموع{' '}
                            {formatMinutesToPersonHoursFa(summaryStats.filteredTotalMins)})
                        </h3>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                        {summaryStats.filteredPendingIds.length > 0 && (
                            <button
                                type="button"
                                onClick={() => onBulkApproveLogs(summaryStats.filteredPendingIds)}
                                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold shadow-xs"
                            >
                                <ShieldCheck className="w-4 h-4" />
                                تایید همه موارد در انتظار ({summaryStats.filteredPendingIds.length.toLocaleString('fa-IR')})
                            </button>
                        )}
                        <button
                            type="button"
                            onClick={() => onExportCsv(filteredLogs)}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-600 text-slate-700 dark:text-slate-200 text-xs font-bold hover:bg-slate-50"
                        >
                            <Download className="w-4 h-4" />
                            خروجی اکسل این لیست
                        </button>
                    </div>
                </div>

                {/* Filters Bar */}
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-2.5 text-xs bg-slate-50 dark:bg-slate-900/50 p-3 rounded-xl border border-slate-200/80 dark:border-slate-700">
                    <div className="relative lg:col-span-2">
                        <Search className="w-3.5 h-3.5 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2" />
                        <input
                            type="text"
                            value={searchText}
                            onChange={(e) => setSearchText(e.target.value)}
                            placeholder="جستجو در نام کارمند، عنوان فعالیت، توضیحات..."
                            className="w-full pr-8 pl-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800"
                        />
                    </div>

                    <select
                        value={staffFilter}
                        onChange={(e) => setStaffFilter(e.target.value)}
                        className="px-2.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 font-bold"
                    >
                        <option value="ALL">همه کارمندان (شامل من)</option>
                        <option value="OTHERS">فقط سایر کارمندان (به‌جز من)</option>
                        {personnelList.map((p) => (
                            <option key={p.username} value={p.username}>
                                {p.fullName} (@{p.username})
                            </option>
                        ))}
                    </select>

                    <select
                        value={deptFilter}
                        onChange={(e) => setDeptFilter(e.target.value)}
                        className="px-2.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 font-bold"
                    >
                        <option value="ALL">همه واحدها</option>
                        {ORG_DEPARTMENTS.map((d) => (
                            <option key={d.name} value={d.name}>
                                {d.name}
                            </option>
                        ))}
                    </select>

                    <select
                        value={sourceFilter}
                        onChange={(e) => setSourceFilter(e.target.value as SourceScope)}
                        className="px-2.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 font-bold"
                    >
                        <option value="ALL">همه منابع ثبت</option>
                        <option value="MANUAL">ثبت دستی / تایمر</option>
                        <option value="VOIP">فقط خودکار VOIP</option>
                    </select>

                    <select
                        value={approvalFilter}
                        onChange={(e) => setApprovalFilter(e.target.value)}
                        className="px-2.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 font-bold"
                    >
                        <option value="ALL">همه وضعیت‌های تایید</option>
                        <option value="PENDING">در انتظار تایید</option>
                        <option value="APPROVED">تایید شده</option>
                        <option value="REVISION_NEEDED">نیازمند اصلاح</option>
                    </select>
                </div>

                {/* Date Scope Pills */}
                <div className="flex flex-wrap items-center gap-1.5 text-xs">
                    <span className="text-slate-500 font-bold ml-1">بازه تاریخ:</span>
                    {(
                        [
                            { id: 'all', label: 'همه تاریخ‌ها' },
                            { id: 'today', label: `امروز (${todayJalali})` },
                            { id: 'yesterday', label: `دیروز (${yesterdayJalali})` },
                            { id: 'week', label: 'هفته جاری' },
                            { id: 'month', label: 'ماه جاری' },
                            { id: 'custom', label: 'تاریخ دلخواه' },
                        ] as { id: DateScope; label: string }[]
                    ).map((d) => (
                        <button
                            key={d.id}
                            type="button"
                            onClick={() => setDateScope(d.id)}
                            className={`px-3 py-1.5 rounded-xl font-bold transition-colors ${
                                dateScope === d.id
                                    ? 'bg-emerald-600 text-white'
                                    : 'bg-slate-100 dark:bg-slate-900 text-slate-600 dark:text-slate-300 hover:bg-slate-200'
                            }`}
                        >
                            {d.label}
                        </button>
                    ))}
                    {dateScope === 'custom' && (
                        <div className="w-40">
                            <PersianDatePicker
                                value={customDate}
                                onChange={(val) => setCustomDate(normalizeJalaliDate(val))}
                            />
                        </div>
                    )}
                </div>

                {/* Logs Table */}
                {filteredLogs.length === 0 ? (
                    <div className="py-14 text-center space-y-2">
                        <Clock className="w-10 h-10 text-slate-300 mx-auto" />
                        <p className="text-xs font-bold text-slate-500">
                            فعالیتی مطابق فیلترهای انتخاب‌شده یافت نشد.
                        </p>
                    </div>
                ) : (
                    <div className="overflow-x-auto">
                        <table className="w-full text-right text-xs">
                            <thead className="bg-slate-50 dark:bg-slate-900/70 text-slate-600 dark:text-slate-300 border-b border-slate-200 dark:border-slate-700">
                                <tr>
                                    <th className="py-3 px-3 font-bold">تاریخ</th>
                                    <th className="py-3 px-3 font-bold">کارمند / سمت</th>
                                    <th className="py-3 px-3 font-bold">عنوان فعالیت و دسته‌بندی</th>
                                    <th className="py-3 px-3 font-bold">پروژه / محل</th>
                                    <th className="py-3 px-3 font-bold">مدت (نفر-ساعت)</th>
                                    <th className="py-3 px-3 font-bold">وضعیت / تایید ادمین</th>
                                </tr>
                            </thead>
                            <tbody className="divide-y divide-slate-100 dark:divide-slate-700">
                                {filteredLogs.map((l) => {
                                    const prj = projectsById.get(l.projectId);
                                    const isVoip = l.source === 'VOIP_AUTO' || l.id.startsWith('voip_auto_');
                                    const catTitle = getCategoryTitleForActivityTitle(l.taskTitle, l.department);
                                    const typeMeta = activityTypeMeta[l.activityType] || activityTypeMeta.TASK;
                                    const locMeta = workLocationMeta[l.workLocation] || workLocationMeta.ONSITE;

                                    return (
                                        <tr key={l.id} className="hover:bg-slate-50/80 dark:hover:bg-slate-700/20">
                                            <td className="py-3 px-3 font-mono font-bold text-slate-600 dark:text-slate-300 whitespace-nowrap">
                                                {l.dateJalali}
                                            </td>
                                            <td className="py-3 px-3">
                                                <div className="font-black text-slate-800 dark:text-white">
                                                    {l.fullName}
                                                </div>
                                                <div className="text-[10px] text-slate-500">
                                                    {l.positionTitle || l.department} •{' '}
                                                    <span className="font-mono text-sky-600" dir="ltr">
                                                        @{l.username}
                                                    </span>
                                                </div>
                                            </td>
                                            <td className="py-3 px-3 max-w-sm">
                                                <div className="flex flex-wrap items-center gap-1.5 mb-1">
                                                    {isVoip && (
                                                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-cyan-100 text-cyan-800 dark:bg-cyan-900/50 dark:text-cyan-200 font-extrabold text-[10px]">
                                                            <PhoneCall className="w-3 h-3" />
                                                            خودکار VOIP
                                                        </span>
                                                    )}
                                                    <span className={`px-2 py-0.5 rounded border text-[10px] ${typeMeta.badge}`}>
                                                        {typeMeta.label}
                                                    </span>
                                                    <span className="inline-flex items-center gap-0.5 text-[10px] text-slate-400">
                                                        <Layers className="w-3 h-3" />
                                                        {catTitle}
                                                    </span>
                                                </div>
                                                <div className="font-extrabold text-slate-800 dark:text-slate-100">
                                                    {l.taskTitle}
                                                </div>
                                                {l.note && (
                                                    <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                                                        {l.note}
                                                    </div>
                                                )}
                                            </td>
                                            <td className="py-3 px-3">
                                                <div className="font-bold text-slate-700 dark:text-slate-200">
                                                    {prj?.name || l.department}
                                                </div>
                                                <div className="inline-flex items-center gap-1 text-[10px] text-slate-500 mt-0.5">
                                                    {locMeta.icon}
                                                    {locMeta.label}
                                                </div>
                                            </td>
                                            <td className="py-3 px-3 whitespace-nowrap">
                                                <div className="font-black text-emerald-600 dark:text-emerald-400">
                                                    {formatMinutesToPersonHoursFa(l.durationMinutes)}
                                                </div>
                                                {l.isOvertime && (
                                                    <span className="inline-flex items-center gap-0.5 text-[10px] font-bold text-amber-700 bg-amber-100 px-1.5 py-0.5 rounded mt-0.5">
                                                        <AlertTriangle className="w-3 h-3" />
                                                        اضافه‌کار
                                                    </span>
                                                )}
                                            </td>
                                            <td className="py-3 px-3">
                                                <div className="flex flex-wrap items-center gap-1">
                                                    <span
                                                        className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                                                            l.approvalStatus === 'APPROVED'
                                                                ? 'bg-emerald-100 text-emerald-700'
                                                                : l.approvalStatus === 'REVISION_NEEDED'
                                                                ? 'bg-rose-100 text-rose-700'
                                                                : 'bg-slate-200 text-slate-700'
                                                        }`}
                                                    >
                                                        {l.approvalStatus === 'APPROVED'
                                                            ? 'تایید شده'
                                                            : l.approvalStatus === 'REVISION_NEEDED'
                                                            ? 'نیازمند اصلاح'
                                                            : 'در انتظار تایید'}
                                                    </span>
                                                    {l.approvalStatus !== 'APPROVED' && (
                                                        <button
                                                            type="button"
                                                            onClick={() => onApproveLog(l.id, 'APPROVED')}
                                                            className="p-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white"
                                                            title="تایید فعالیت"
                                                        >
                                                            <Check className="w-3.5 h-3.5" />
                                                        </button>
                                                    )}
                                                    {l.approvalStatus !== 'REVISION_NEEDED' && (
                                                        <button
                                                            type="button"
                                                            onClick={() => onApproveLog(l.id, 'REVISION_NEEDED')}
                                                            className="px-2 py-1 rounded-lg bg-amber-100 hover:bg-amber-200 text-amber-800 text-[10px] font-bold"
                                                        >
                                                            اصلاح
                                                        </button>
                                                    )}
                                                    <button
                                                        type="button"
                                                        onClick={() => onDeleteLog(l.id)}
                                                        className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50"
                                                        title="حذف رکورد"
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
        </div>
    );
};

export default TeamActivityMonitorTab;
