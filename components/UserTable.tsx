import React, { useState } from 'react';
import {
    Clock,
    ChevronDown,
    ChevronUp,
    Loader2,
    ArrowUpDown,
    ArrowDown,
    ArrowUp,
    Flame,
    ClipboardCheck,
    MessageSquareWarning,
    Send,
    Phone,
    PhoneCall,
    Copy,
    Check,
    Lock,
    Eye,
} from 'lucide-react';
import { LeadStatus } from '../types';
import type { User, MyProfile, StaffUser } from '../types';
import { EditIcon } from './icons/EditIcon';
import { TrashIcon } from './icons/TrashIcon';
import { SortIcon } from './icons/SortIcon';
import { ChatIcon } from './icons/ChatIcon';
import { UsersIcon } from './icons/UsersIcon';
import { CustomerCallAnalyticsCard } from './CustomerCallAnalyticsCard';
import {
    CustomerCallAnalyticsSummary,
    HotCustomerNumberItem,
    formatPercentFa,
    normalizePhone10,
} from '../utils/customerCallAnalytics';
import { CustomerSurveyProfile } from '../utils/customerSurveyAnalytics';

export type UserSortKey =
    | keyof User
    | 'voipTotalTalkSeconds'
    | 'voipRespondersCount'
    | 'voipAnsweredCallsCount'
    | 'voipQueueWaitSeconds';

interface UserTableProps {
    users: User[];
    onEdit: (user: User) => void;
    onDelete: (id: number) => void;
    onViewDetails: (user: User) => void;
    onSort: (key: UserSortKey) => void;
    sortConfig: { key: UserSortKey; direction: 'ascending' | 'descending' } | null;
    selectedUserIds: Set<number>;
    onSelectionChange: (userId: number) => void;
    onSelectAllChange: (selectAll: boolean) => void;
    onRegisterOrder: (user: User) => void;
    loggedInUser: MyProfile | null;
    crmStatus?: { activeViews: any[]; locks: any[] };
    callAnalyticsByPhone10?: Record<string, CustomerCallAnalyticsSummary>;
    hotNumbersByPhone10?: Record<string, HotCustomerNumberItem>;
    loadingCallAnalyticsPhone10?: Set<string>;
    onLoadCallAnalytics?: (phone: string) => void;
    staffUsers?: StaffUser[];
    onAliasesChanged?: () => void;
    surveyByUserId?: Record<number, CustomerSurveyProfile>;
    onOpenCustomerSurvey?: (user: User) => void;
    onSendSurveyLink?: (user: User) => void;
    ticketStatsByUserId?: Record<number, { openCount: number; overdueCount: number; totalCount: number }>;
    onOpenCustomerTickets?: (user: User) => void;
    onStatusChange?: (userId: number, newStatus: LeadStatus) => void;
}

const getStatusTextClass = (status?: LeadStatus): string => {
    const value = status || LeadStatus.NEW;
    switch (value) {
        case LeadStatus.NEW:
            return 'text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800';
        case LeadStatus.CONTACTED:
            return 'text-sky-700 dark:text-sky-300 border-sky-200 dark:border-sky-800 bg-sky-50/70 dark:bg-sky-950/40';
        case LeadStatus.MEETING:
            return 'text-indigo-700 dark:text-indigo-300 border-indigo-200 dark:border-indigo-800 bg-indigo-50/70 dark:bg-indigo-950/40';
        case LeadStatus.NEGOTIATION:
            return 'text-amber-800 dark:text-amber-300 border-amber-200 dark:border-amber-800 bg-amber-50/70 dark:bg-amber-950/40';
        case LeadStatus.WON:
            return 'text-emerald-800 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800 bg-emerald-50/70 dark:bg-emerald-950/40';
        case LeadStatus.LOST:
            return 'text-rose-700 dark:text-rose-300 border-rose-200 dark:border-rose-800 bg-rose-50/70 dark:bg-rose-950/40';
        case LeadStatus.NO_ANSWER:
            return 'text-orange-700 dark:text-orange-300 border-orange-200 dark:border-orange-800 bg-orange-50/70 dark:bg-orange-950/40';
        default:
            return 'text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800';
    }
};

const getStatusLabel = (status?: LeadStatus): string => {
    const value = status || LeadStatus.NEW;
    switch (value) {
        case LeadStatus.WON:
            return 'موفق (خرید)';
        default:
            return value;
    }
};

const UserTable: React.FC<UserTableProps> = ({
    users,
    onEdit,
    onDelete,
    onViewDetails,
    onSort,
    sortConfig,
    selectedUserIds,
    onSelectionChange,
    onSelectAllChange,
    crmStatus,
    callAnalyticsByPhone10,
    hotNumbersByPhone10,
    loadingCallAnalyticsPhone10,
    onLoadCallAnalytics,
    staffUsers = [],
    onAliasesChanged,
    surveyByUserId,
    onOpenCustomerSurvey,
    onSendSurveyLink,
    ticketStatsByUserId,
    onOpenCustomerTickets,
    onStatusChange,
}) => {
    const [expandedCallRowIds, setExpandedCallRowIds] = useState<Set<number>>(new Set());
    const [copiedUserId, setCopiedUserId] = useState<number | null>(null);

    const toggleCallRowExpanded = (userId: number) => {
        setExpandedCallRowIds(prev => {
            const next = new Set(prev);
            if (next.has(userId)) next.delete(userId);
            else next.add(userId);
            return next;
        });
    };

    const handleTriggerCallAnalytics = (user: User) => {
        if (onLoadCallAnalytics && user.Number) {
            onLoadCallAnalytics(user.Number);
        }
        setExpandedCallRowIds(prev => {
            const next = new Set(prev);
            next.add(user.id);
            return next;
        });
    };

    const handleCopyPhone = async (e: React.MouseEvent, user: User) => {
        e.stopPropagation();
        const phone = (user.Number || '').trim();
        if (!phone) return;
        try {
            await navigator.clipboard.writeText(phone);
            setCopiedUserId(user.id);
            setTimeout(() => setCopiedUserId(prev => (prev === user.id ? null : prev)), 1600);
        } catch {
            // Clipboard unavailable
        }
    };

    const renderStatusControl = (user: User, compact = false) => {
        const value = user.leadStatus || LeadStatus.NEW;
        const colorCls = getStatusTextClass(value);
        if (onStatusChange) {
            return (
                <select
                    aria-label="تغییر سریع وضعیت سرنخ"
                    value={value}
                    onClick={e => e.stopPropagation()}
                    onChange={e => {
                        e.stopPropagation();
                        onStatusChange(user.id, e.target.value as LeadStatus);
                    }}
                    className={`rounded-lg border font-semibold transition-colors cursor-pointer focus:outline-none focus:ring-2 focus:ring-sky-500 ${
                        compact ? 'text-[11px] px-2 py-1' : 'text-xs px-2.5 py-1.5'
                    } ${colorCls}`}
                >
                    {Object.values(LeadStatus).map(status => (
                        <option key={status} value={status} className="bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100">
                            {status}
                        </option>
                    ))}
                </select>
            );
        }
        return (
            <span className={`inline-flex items-center px-2 py-1 rounded-md border text-xs font-semibold ${colorCls}`}>
                {getStatusLabel(value)}
            </span>
        );
    };

    if (users.length === 0) {
        return (
            <div className="flex flex-col items-center justify-center py-16 text-slate-500 dark:text-slate-400 bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 border-dashed">
                <UsersIcon className="w-12 h-12 mb-3 opacity-30" />
                <p className="text-sm font-semibold">هیچ سرنخی با فیلترهای فعلی یافت نشد.</p>
                <p className="text-xs text-slate-400 dark:text-slate-500 mt-1">بخش انتخابی یا عبارت جستجو را تغییر دهید.</p>
            </div>
        );
    }

    const formatDateTimeParts = (dateString?: string) => {
        if (!dateString) return { date: '-', time: '', full: '-' };
        try {
            const dateObj = new Date(dateString.replace(' ', 'T'));
            if (isNaN(dateObj.getTime())) return { date: dateString, time: '', full: dateString };

            const datePart = new Intl.DateTimeFormat('fa-IR', {
                month: 'short',
                day: 'numeric',
            }).format(dateObj);

            const timePart = new Intl.DateTimeFormat('fa-IR', {
                hour: '2-digit',
                minute: '2-digit',
                hour12: false,
            }).format(dateObj);

            return { date: datePart, time: timePart, full: `${timePart} · ${datePart}` };
        } catch {
            return { date: dateString, time: '', full: dateString };
        }
    };

    const formatDateForTooltip = (dateString?: string) => {
        if (!dateString) return '';
        try {
            return new Date(dateString.replace(' ', 'T')).toLocaleString('fa-IR', {
                dateStyle: 'short',
                timeStyle: 'short',
            });
        } catch {
            return dateString;
        }
    };

    const SortableHeader: React.FC<{ title: string; sortKey: keyof User; className?: string }> = ({
        title,
        sortKey,
        className = '',
    }) => {
        const isSorted = sortConfig?.key === sortKey;
        const direction = isSorted ? sortConfig.direction : 'none';

        return (
            <th scope="col" className={`px-4 py-3 whitespace-nowrap ${className}`}>
                <button
                    type="button"
                    className="flex items-center gap-1 font-bold text-xs text-slate-600 dark:text-slate-300 hover:text-sky-600 dark:hover:text-sky-400 transition-colors"
                    onClick={() => onSort(sortKey)}
                >
                    <span>{title}</span>
                    <SortIcon direction={direction} />
                </button>
            </th>
        );
    };

    const quickSortOptions: { key: UserSortKey; label: string }[] = [
        { key: 'updatedAt', label: 'آخرین بروزرسانی' },
        { key: 'voipTotalTalkSeconds', label: 'بیشترین مکالمه' },
        { key: 'voipRespondersCount', label: 'بیشترین پاسخ‌دهنده' },
        { key: 'voipAnsweredCallsCount', label: 'بیشترین تماس' },
        { key: 'voipQueueWaitSeconds', label: 'بیشترین انتظار' },
    ];

    return (
        <div className="bg-transparent md:bg-white md:dark:bg-slate-900 md:rounded-2xl md:border md:border-slate-200 md:dark:border-slate-800 overflow-hidden">
            {/* Compact Sort Bar */}
            <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 bg-slate-50/80 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 md:border-0 md:border-b rounded-xl md:rounded-none mb-3 md:mb-0">
                <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar">
                    <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-slate-500 dark:text-slate-400 ml-1 shrink-0">
                        <ArrowUpDown className="w-3.5 h-3.5" />
                        <span>مرتب‌سازی:</span>
                    </span>
                    {quickSortOptions.map(opt => {
                        const isActive = sortConfig?.key === opt.key;
                        return (
                            <button
                                key={String(opt.key)}
                                type="button"
                                onClick={() => onSort(opt.key)}
                                className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-[11px] font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                                    isActive
                                        ? 'bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900'
                                        : 'text-slate-600 dark:text-slate-300 hover:bg-slate-200/70 dark:hover:bg-slate-800'
                                }`}
                            >
                                <span>{opt.label}</span>
                                {isActive &&
                                    (sortConfig?.direction === 'descending' ? (
                                        <ArrowDown className="w-3 h-3" />
                                    ) : (
                                        <ArrowUp className="w-3 h-3" />
                                    ))}
                            </button>
                        );
                    })}
                </div>
                <span className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums whitespace-nowrap">
                    {users.length.toLocaleString('fa-IR')} ردیف در این صفحه
                </span>
            </div>

            {/* Desktop Table */}
            <div className="hidden md:block overflow-x-auto custom-scrollbar">
                <table className="w-full text-sm text-right text-slate-700 dark:text-slate-200">
                    <thead className="text-xs text-slate-600 dark:text-slate-300 bg-slate-50/60 dark:bg-slate-900/60 border-b border-slate-200 dark:border-slate-800">
                        <tr>
                            <th scope="col" className="pr-4 pl-2 py-3 w-10">
                                <input
                                    id="checkbox-all-desktop"
                                    type="checkbox"
                                    aria-label="انتخاب همه"
                                    className="w-4 h-4 text-sky-600 bg-white dark:bg-slate-800 border-slate-300 dark:border-slate-600 rounded focus:ring-sky-500 cursor-pointer"
                                    checked={users.length > 0 && users.every(u => selectedUserIds.has(u.id))}
                                    onChange={e => onSelectAllChange(e.target.checked)}
                                />
                            </th>
                            <SortableHeader title="مشتری" sortKey="FullName" />
                            <SortableHeader title="شماره تماس" sortKey="Number" />
                            <SortableHeader title="خودرو" sortKey="CarModel" />
                            <SortableHeader title="وضعیت" sortKey="leadStatus" />
                            <SortableHeader title="بروزرسانی" sortKey="updatedAt" />
                            <th scope="col" className="px-4 py-3 text-left whitespace-nowrap font-bold text-xs text-slate-600 dark:text-slate-300">
                                اقدامات
                            </th>
                        </tr>
                    </thead>
                    <tbody>
                        {users.map(user => {
                            const phone10 = normalizePhone10(user.Number);
                            const cleanPhone = (user.Number || '').replace(/[^\d+]/g, '');
                            const callSummary =
                                phone10 && callAnalyticsByPhone10 ? callAnalyticsByPhone10[phone10] : undefined;
                            const isCallLoading = Boolean(phone10 && loadingCallAnalyticsPhone10?.has(phone10));
                            const isExpanded = expandedCallRowIds.has(user.id);
                            const hotItem = phone10 && hotNumbersByPhone10 ? hotNumbersByPhone10[phone10] : undefined;
                            const lock = (crmStatus?.locks || []).find((l: any) => l.leadId === Number(user.id));
                            const viewers = (crmStatus?.activeViews || []).filter(
                                (v: any) => v.leadId === Number(user.id)
                            );
                            const survey = surveyByUserId ? surveyByUserId[Number(user.id)] : undefined;
                            const tStat = ticketStatsByUserId ? ticketStatsByUserId[Number(user.id)] : undefined;
                            const dt = formatDateTimeParts(user.updatedAt);
                            const locationText =
                                user.Province && user.City && user.Province !== user.City
                                    ? `${user.Province} / ${user.City}`
                                    : user.City || user.Province || '';

                            return (
                                <React.Fragment key={user.id}>
                                    {/* Primary Row */}
                                    <tr
                                        className={`border-t border-slate-200 dark:border-slate-800 transition-colors hover:bg-slate-50/90 dark:hover:bg-slate-800/50 ${
                                            selectedUserIds.has(user.id)
                                                ? 'bg-sky-50/60 dark:bg-sky-950/25'
                                                : 'bg-white dark:bg-slate-900'
                                        }`}
                                    >
                                        <td className="pr-4 pl-2 py-3 align-middle">
                                            <input
                                                id={`checkbox-desktop-${user.id}`}
                                                type="checkbox"
                                                aria-label={`انتخاب ${user.FullName || 'مشتری'}`}
                                                className="w-4 h-4 text-sky-600 bg-white dark:bg-slate-800 border-slate-300 dark:border-slate-600 rounded focus:ring-sky-500 cursor-pointer"
                                                checked={selectedUserIds.has(user.id)}
                                                onChange={() => onSelectionChange(user.id)}
                                            />
                                        </td>

                                        {/* Customer Name + quiet context */}
                                        <td className="px-4 py-3 align-middle">
                                            <div className="min-w-[170px] max-w-[260px]">
                                                <button
                                                    type="button"
                                                    onClick={() => onViewDetails(user)}
                                                    className="text-right font-bold text-slate-900 dark:text-slate-100 hover:text-sky-600 dark:hover:text-sky-400 transition-colors flex items-center gap-1.5 flex-wrap"
                                                >
                                                    <span className="truncate">{user.FullName || 'بدون نام'}</span>
                                                    {hotItem?.isHotNumber && (
                                                        <span
                                                            className="inline-flex items-center gap-0.5 text-[11px] font-semibold text-rose-600 dark:text-rose-400"
                                                            title={`شماره داغ (رتبه ${hotItem.rank}) · ${hotItem.summary.answeredCallsCount} تماس · ${hotItem.summary.totalTalkFormatted}`}
                                                        >
                                                            <Flame className="w-3.5 h-3.5" />
                                                            <span>{hotItem.hotLevel === 'blazing' ? 'داغ ویژه' : 'داغ'}</span>
                                                        </span>
                                                    )}
                                                </button>
                                                <div className="flex items-center gap-1.5 text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 flex-wrap">
                                                    <span>پاسخگو: {user.crmPerson || 'ثبت نشده'}</span>
                                                    {locationText && (
                                                        <>
                                                            <span aria-hidden="true">·</span>
                                                            <span className="truncate max-w-[120px]" title={locationText}>
                                                                {locationText}
                                                            </span>
                                                        </>
                                                    )}
                                                    {lock && (
                                                        <>
                                                            <span aria-hidden="true">·</span>
                                                            <span className="inline-flex items-center gap-0.5 text-rose-600 dark:text-rose-400 font-semibold">
                                                                <Lock className="w-3 h-3" />
                                                                {lock.fullName}
                                                            </span>
                                                        </>
                                                    )}
                                                    {viewers.length > 0 && !lock && (
                                                        <>
                                                            <span aria-hidden="true">·</span>
                                                            <span
                                                                className="inline-flex items-center gap-0.5 text-sky-600 dark:text-sky-400"
                                                                title={`در حال مشاهده: ${viewers.map((v: any) => v.fullName).join(', ')}`}
                                                            >
                                                                <Eye className="w-3 h-3" />
                                                                {viewers.length.toLocaleString('fa-IR')}
                                                            </span>
                                                        </>
                                                    )}
                                                </div>
                                            </div>
                                        </td>

                                        {/* Phone with direct Call & Copy actions */}
                                        <td className="px-4 py-3 align-middle whitespace-nowrap">
                                            <div className="inline-flex items-center gap-1.5">
                                                <a
                                                    href={`tel:${cleanPhone}`}
                                                    dir="ltr"
                                                    className="font-mono tabular-nums font-semibold text-xs text-slate-800 dark:text-slate-200 hover:text-emerald-600 dark:hover:text-emerald-400 transition-colors"
                                                    title="تماس مستقیم"
                                                >
                                                    {user.Number || '—'}
                                                </a>
                                                {cleanPhone && (
                                                    <>
                                                        <a
                                                            href={`tel:${cleanPhone}`}
                                                            className="p-1 rounded-md text-slate-400 hover:text-emerald-600 hover:bg-emerald-50 dark:hover:bg-emerald-950/50 transition-colors"
                                                            title="شماره‌گیری مستقیم"
                                                            aria-label="شماره‌گیری مستقیم"
                                                        >
                                                            <Phone className="w-3.5 h-3.5" />
                                                        </a>
                                                        <button
                                                            type="button"
                                                            onClick={e => handleCopyPhone(e, user)}
                                                            className="p-1 rounded-md text-slate-400 hover:text-sky-600 hover:bg-sky-50 dark:hover:bg-sky-950/50 transition-colors"
                                                            title="کپی شماره"
                                                            aria-label="کپی شماره"
                                                        >
                                                            {copiedUserId === user.id ? (
                                                                <Check className="w-3.5 h-3.5 text-emerald-600" />
                                                            ) : (
                                                                <Copy className="w-3.5 h-3.5" />
                                                            )}
                                                        </button>
                                                    </>
                                                )}
                                            </div>
                                        </td>

                                        {/* Car Model */}
                                        <td className="px-4 py-3 align-middle whitespace-nowrap text-xs font-semibold text-slate-700 dark:text-slate-300">
                                            {user.CarModel || '—'}
                                        </td>

                                        {/* 1-Click Inline Lead Status */}
                                        <td className="px-4 py-3 align-middle whitespace-nowrap">
                                            {renderStatusControl(user)}
                                        </td>

                                        {/* Last Updated */}
                                        <td
                                            className="px-4 py-3 align-middle whitespace-nowrap text-[11px] text-slate-500 dark:text-slate-400 tabular-nums"
                                            title={formatDateForTooltip(user.updatedAt)}
                                        >
                                            <div className="font-semibold text-slate-700 dark:text-slate-200">{dt.time || '—'}</div>
                                            <div>{dt.date}</div>
                                        </td>

                                        {/* Primary Row Actions */}
                                        <td className="px-4 py-3 align-middle whitespace-nowrap">
                                            <div className="flex items-center justify-end gap-1">
                                                <button
                                                    type="button"
                                                    onClick={() => onViewDetails(user)}
                                                    className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-semibold text-sky-700 dark:text-sky-300 bg-sky-50 hover:bg-sky-100 dark:bg-sky-950/50 dark:hover:bg-sky-900/60 transition-colors"
                                                    title="مشاهده پرونده، گفتگو و گزارش تماس"
                                                >
                                                    <ChatIcon className="w-3.5 h-3.5" />
                                                    <span>پرونده</span>
                                                </button>
                                                <button
                                                    type="button"
                                                    onClick={() => onEdit(user)}
                                                    className="p-1.5 rounded-lg text-slate-500 hover:text-sky-600 hover:bg-slate-100 dark:text-slate-400 dark:hover:text-sky-400 dark:hover:bg-slate-800 transition-colors"
                                                    title="ویرایش اطلاعات و یادداشت"
                                                    aria-label="ویرایش"
                                                >
                                                    <EditIcon />
                                                </button>
                                                <button
                                                    type="button"
                                                    onClick={() => onDelete(user.id)}
                                                    className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 dark:hover:text-rose-400 dark:hover:bg-rose-950/40 transition-colors"
                                                    title="حذف سرنخ"
                                                    aria-label="حذف"
                                                >
                                                    <TrashIcon />
                                                </button>
                                            </div>
                                        </td>
                                    </tr>

                                    {/* Clean Secondary Metadata Line (Unboxed, Typographic Separators) */}
                                    <tr
                                        className={`${
                                            isExpanded ? '' : 'border-b border-slate-100 dark:border-slate-800/80'
                                        } ${
                                            selectedUserIds.has(user.id)
                                                ? 'bg-sky-50/40 dark:bg-sky-950/15'
                                                : 'bg-slate-50/40 dark:bg-slate-900/60'
                                        }`}
                                    >
                                        <td className="p-0" />
                                        <td colSpan={6} className="px-4 py-2 text-[11px] text-slate-600 dark:text-slate-400">
                                            <div className="flex items-center justify-between gap-3 flex-wrap">
                                                {/* Latest Note Snippet */}
                                                <div className="flex items-center gap-2 min-w-0 flex-1">
                                                    <span className="truncate max-w-[460px]" title={user.Decription || 'یادداشتی ثبت نشده'}>
                                                        <strong className="font-semibold text-slate-700 dark:text-slate-300">یادداشت:</strong>{' '}
                                                        {user.Decription || 'ثبت نشده'}
                                                    </span>
                                                    {user.lastEditedBy && (
                                                        <span className="hidden lg:inline text-slate-400 dark:text-slate-500 shrink-0">
                                                            · ویرایش: {user.lastEditedBy}
                                                        </span>
                                                    )}
                                                </div>

                                                {/* Quiet Inline Action Links */}
                                                <div className="flex items-center gap-2.5 shrink-0 flex-wrap">
                                                    {/* Survey */}
                                                    {(survey?.hasSurvey || onOpenCustomerSurvey) && (
                                                        <button
                                                            type="button"
                                                            onClick={() =>
                                                                onOpenCustomerSurvey
                                                                    ? onOpenCustomerSurvey(user)
                                                                    : onViewDetails(user)
                                                            }
                                                            className={`inline-flex items-center gap-1 font-semibold hover:underline transition-colors ${
                                                                survey?.hasSurvey
                                                                    ? (survey.latestDeliveryCsi !== undefined && survey.latestDeliveryCsi < 60) ||
                                                                      survey.latestRegSatisfied === 'no'
                                                                        ? 'text-rose-600 dark:text-rose-400'
                                                                        : 'text-teal-700 dark:text-teal-400'
                                                                    : 'text-slate-500 dark:text-slate-400 hover:text-teal-700 dark:hover:text-teal-300'
                                                            }`}
                                                        >
                                                            <ClipboardCheck className="w-3 h-3" />
                                                            <span>
                                                                {survey?.hasSurvey
                                                                    ? survey.latestDeliveryCsi !== undefined
                                                                        ? `نظرسنجی ${Math.round(survey.latestDeliveryCsi).toLocaleString('fa-IR')}٪`
                                                                        : survey.hasRegistrationSurvey
                                                                        ? `نظرسنجی (${survey.latestRegSatisfied === 'no' ? 'ناراضی' : 'راضی'})`
                                                                        : `نظرسنجی (${survey.totalSurveys.toLocaleString('fa-IR')})`
                                                                    : 'نظرسنجی'}
                                                            </span>
                                                        </button>
                                                    )}

                                                    {onSendSurveyLink && (
                                                        <button
                                                            type="button"
                                                            onClick={() => onSendSurveyLink(user)}
                                                            className="inline-flex items-center gap-1 font-semibold text-teal-700 dark:text-teal-400 hover:underline"
                                                        >
                                                            <Send className="w-3 h-3" />
                                                            <span>لینک نظرسنجی</span>
                                                        </button>
                                                    )}

                                                    {/* Tickets / Complaints */}
                                                    {onOpenCustomerTickets && (
                                                        <button
                                                            type="button"
                                                            onClick={() => onOpenCustomerTickets(user)}
                                                            className={`inline-flex items-center gap-1 font-semibold hover:underline ${
                                                                tStat && tStat.overdueCount > 0
                                                                    ? 'text-rose-600 dark:text-rose-400'
                                                                    : tStat && tStat.openCount > 0
                                                                    ? 'text-amber-700 dark:text-amber-400'
                                                                    : 'text-slate-500 dark:text-slate-400 hover:text-amber-700 dark:hover:text-amber-300'
                                                            }`}
                                                        >
                                                            <MessageSquareWarning className="w-3 h-3" />
                                                            <span>
                                                                {tStat && tStat.overdueCount > 0
                                                                    ? `${tStat.overdueCount.toLocaleString('fa-IR')} تاخیر پاسخ`
                                                                    : tStat && tStat.openCount > 0
                                                                    ? `${tStat.openCount.toLocaleString('fa-IR')} پیگیری باز`
                                                                    : 'درخواست/شکایت'}
                                                            </span>
                                                        </button>
                                                    )}

                                                    {/* VoIP Analytics Summary / Trigger */}
                                                    {callSummary ? (
                                                        <button
                                                            type="button"
                                                            onClick={() => toggleCallRowExpanded(user.id)}
                                                            className="inline-flex items-center gap-1 font-semibold text-sky-700 dark:text-sky-400 hover:underline tabular-nums"
                                                            title={
                                                                callSummary.responders.length > 0
                                                                    ? callSummary.responders
                                                                          .slice(0, 3)
                                                                          .map(r => `${r.name} ${formatPercentFa(r.callSharePercent)}`)
                                                                          .join(' · ')
                                                                    : undefined
                                                            }
                                                        >
                                                            <Clock className="w-3 h-3" />
                                                            <span>
                                                                مکالمه {callSummary.totalTalkFormatted}
                                                                {callSummary.responders.length > 0
                                                                    ? ` · ${callSummary.responders.length.toLocaleString('fa-IR')} پاسخ‌دهنده`
                                                                    : ''}
                                                            </span>
                                                            {isExpanded ? <ChevronUp className="w-3 h-3" /> : <ChevronDown className="w-3 h-3" />}
                                                        </button>
                                                    ) : onLoadCallAnalytics && user.Number ? (
                                                        <button
                                                            type="button"
                                                            onClick={() => handleTriggerCallAnalytics(user)}
                                                            disabled={isCallLoading}
                                                            className="inline-flex items-center gap-1 font-semibold text-sky-700 dark:text-sky-400 hover:underline disabled:opacity-60"
                                                        >
                                                            {isCallLoading ? (
                                                                <Loader2 className="w-3 h-3 animate-spin" />
                                                            ) : (
                                                                <PhoneCall className="w-3 h-3" />
                                                            )}
                                                            <span>{isCallLoading ? 'در حال دریافت...' : 'تحلیل VoIP'}</span>
                                                        </button>
                                                    ) : null}
                                                </div>
                                            </div>
                                        </td>
                                    </tr>

                                    {/* Expandable VoIP Call Analytics Card */}
                                    {isExpanded && (callSummary || isCallLoading) && (
                                        <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50/80 dark:bg-slate-950/40">
                                            <td className="p-0" />
                                            <td colSpan={6} className="px-4 py-3 whitespace-normal">
                                                {callSummary ? (
                                                    <CustomerCallAnalyticsCard
                                                        summary={callSummary}
                                                        customerName={user.FullName}
                                                        isLoading={isCallLoading}
                                                        onRefresh={onLoadCallAnalytics ? () => onLoadCallAnalytics(user.Number) : undefined}
                                                        staffUsers={staffUsers}
                                                        onAliasesChanged={onAliasesChanged}
                                                        compact
                                                    />
                                                ) : (
                                                    <div className="py-3 px-4 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 flex items-center gap-2 text-xs text-slate-500">
                                                        <Loader2 className="w-4 h-4 animate-spin text-sky-500" />
                                                        <span>در حال دریافت آمار مکالمات شماره {user.Number}...</span>
                                                    </div>
                                                )}
                                            </td>
                                        </tr>
                                    )}
                                </React.Fragment>
                            );
                        })}
                    </tbody>
                </table>
            </div>

            {/* Mobile Card List (Fast Thumb Actions) */}
            <div className="md:hidden flex flex-col gap-3 pb-20">
                {users.map(user => {
                    const phone10 = normalizePhone10(user.Number);
                    const cleanPhone = (user.Number || '').replace(/[^\d+]/g, '');
                    const callSummary = phone10 && callAnalyticsByPhone10 ? callAnalyticsByPhone10[phone10] : undefined;
                    const isCallLoading = Boolean(phone10 && loadingCallAnalyticsPhone10?.has(phone10));
                    const isExpanded = expandedCallRowIds.has(user.id);
                    const hotItem = phone10 && hotNumbersByPhone10 ? hotNumbersByPhone10[phone10] : undefined;
                    const dt = formatDateTimeParts(user.updatedAt);
                    const survey = surveyByUserId ? surveyByUserId[Number(user.id)] : undefined;
                    const tStat = ticketStatsByUserId ? ticketStatsByUserId[Number(user.id)] : undefined;

                    return (
                        <div
                            key={user.id}
                            className={`bg-white dark:bg-slate-900 rounded-2xl p-4 border transition-colors ${
                                selectedUserIds.has(user.id)
                                    ? 'border-sky-500 ring-1 ring-sky-500'
                                    : 'border-slate-200 dark:border-slate-800'
                            }`}
                        >
                            {/* Header Row */}
                            <div className="flex items-start justify-between gap-2">
                                <div className="flex items-start gap-2.5 min-w-0">
                                    <button
                                        type="button"
                                        onClick={() => onSelectionChange(user.id)}
                                        aria-label="انتخاب سرنخ"
                                        className={`mt-0.5 w-5 h-5 rounded-md border flex items-center justify-center shrink-0 ${
                                            selectedUserIds.has(user.id)
                                                ? 'bg-sky-600 border-sky-600 text-white'
                                                : 'border-slate-300 dark:border-slate-600'
                                        }`}
                                    >
                                        {selectedUserIds.has(user.id) && <Check className="w-3.5 h-3.5" />}
                                    </button>
                                    <div className="min-w-0">
                                        <button
                                            type="button"
                                            onClick={() => onViewDetails(user)}
                                            className="font-bold text-slate-900 dark:text-white text-sm truncate flex items-center gap-1.5"
                                        >
                                            <span className="truncate">{user.FullName || 'بدون نام'}</span>
                                            {hotItem?.isHotNumber && <Flame className="w-3.5 h-3.5 text-rose-500 shrink-0" />}
                                        </button>
                                        <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 flex items-center gap-1.5 flex-wrap">
                                            <span>{user.CarModel || 'بدون خودرو'}</span>
                                            <span aria-hidden="true">·</span>
                                            <span>{user.crmPerson || 'بدون پاسخگو'}</span>
                                            <span aria-hidden="true">·</span>
                                            <span className="tabular-nums">{dt.full}</span>
                                        </div>
                                    </div>
                                </div>

                                {renderStatusControl(user, true)}
                            </div>

                            {/* Phone & Note */}
                            <div className="mt-3 space-y-2">
                                <div className="flex items-center justify-between gap-2 text-xs">
                                    <a
                                        href={`tel:${cleanPhone}`}
                                        dir="ltr"
                                        className="font-mono tabular-nums font-bold text-slate-800 dark:text-slate-200"
                                    >
                                        {user.Number || '—'}
                                    </a>
                                    {cleanPhone && (
                                        <button
                                            type="button"
                                            onClick={e => handleCopyPhone(e, user)}
                                            className="inline-flex items-center gap-1 text-[11px] font-semibold text-slate-500 hover:text-sky-600"
                                        >
                                            {copiedUserId === user.id ? (
                                                <Check className="w-3 h-3 text-emerald-600" />
                                            ) : (
                                                <Copy className="w-3 h-3" />
                                            )}
                                            <span>{copiedUserId === user.id ? 'کپی شد' : 'کپی'}</span>
                                        </button>
                                    )}
                                </div>

                                {user.Decription && (
                                    <p className="text-xs text-slate-600 dark:text-slate-300 line-clamp-2 leading-relaxed">
                                        {user.Decription}
                                    </p>
                                )}

                                {/* Compact status links */}
                                {(survey?.hasSurvey || (tStat && tStat.openCount > 0) || callSummary) && (
                                    <div className="flex items-center gap-2.5 flex-wrap text-[11px] text-slate-500 dark:text-slate-400">
                                        {survey?.hasSurvey && (
                                            <button
                                                type="button"
                                                onClick={() => (onOpenCustomerSurvey ? onOpenCustomerSurvey(user) : onViewDetails(user))}
                                                className="font-semibold text-teal-700 dark:text-teal-400"
                                            >
                                                نظرسنجی ثبت‌شده
                                            </button>
                                        )}
                                        {tStat && tStat.openCount > 0 && (
                                            <button
                                                type="button"
                                                onClick={() => (onOpenCustomerTickets ? onOpenCustomerTickets(user) : onViewDetails(user))}
                                                className={`font-semibold ${
                                                    tStat.overdueCount > 0 ? 'text-rose-600 dark:text-rose-400' : 'text-amber-700 dark:text-amber-400'
                                                }`}
                                            >
                                                {tStat.overdueCount > 0
                                                    ? `${tStat.overdueCount.toLocaleString('fa-IR')} تاخیر پاسخ`
                                                    : `${tStat.openCount.toLocaleString('fa-IR')} پیگیری باز`}
                                            </button>
                                        )}
                                        {callSummary && (
                                            <button
                                                type="button"
                                                onClick={() => toggleCallRowExpanded(user.id)}
                                                className="font-semibold text-sky-700 dark:text-sky-400 tabular-nums inline-flex items-center gap-0.5"
                                            >
                                                <span>مکالمه {callSummary.totalTalkFormatted}</span>
                                                {isExpanded ? <ChevronUp className="w-3 h-3" /> : <ChevronDown className="w-3 h-3" />}
                                            </button>
                                        )}
                                    </div>
                                )}

                                {isExpanded && callSummary && (
                                    <CustomerCallAnalyticsCard
                                        summary={callSummary}
                                        customerName={user.FullName}
                                        isLoading={isCallLoading}
                                        onRefresh={onLoadCallAnalytics ? () => onLoadCallAnalytics(user.Number) : undefined}
                                        staffUsers={staffUsers}
                                        onAliasesChanged={onAliasesChanged}
                                        compact
                                    />
                                )}
                            </div>

                            {/* Bottom Quick Action Bar */}
                            <div className="mt-3 pt-2.5 border-t border-slate-100 dark:border-slate-800 grid grid-cols-3 gap-2">
                                <a
                                    href={`tel:${cleanPhone}`}
                                    className="flex items-center justify-center gap-1.5 py-2 rounded-lg bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 text-xs font-bold"
                                >
                                    <Phone className="w-3.5 h-3.5" />
                                    <span>تماس</span>
                                </a>
                                <button
                                    type="button"
                                    onClick={() => onEdit(user)}
                                    className="flex items-center justify-center gap-1.5 py-2 rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 text-xs font-bold"
                                >
                                    <EditIcon className="w-3.5 h-3.5" />
                                    <span>ویرایش</span>
                                </button>
                                <button
                                    type="button"
                                    onClick={() => onViewDetails(user)}
                                    className="flex items-center justify-center gap-1.5 py-2 rounded-lg bg-sky-600 text-white text-xs font-bold"
                                >
                                    <ChatIcon className="w-3.5 h-3.5" />
                                    <span>پرونده</span>
                                </button>
                            </div>
                        </div>
                    );
                })}
            </div>
        </div>
    );
};

export default UserTable;
