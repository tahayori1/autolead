import React, { useState } from 'react';
import { Clock, Headphones, FileText, Edit3, PhoneCall, Trophy, Hourglass, ChevronDown, ChevronUp, Loader2, Users, ArrowUpDown, ArrowDown, ArrowUp, Flame, ClipboardCheck, MessageSquareWarning, Send } from 'lucide-react';
import { LeadStatus } from '../types';
import type { User, MyProfile, StaffUser } from '../types';
import { EditIcon } from './icons/EditIcon';
import { TrashIcon } from './icons/TrashIcon';
import { SortIcon } from './icons/SortIcon';
import { ChatIcon } from './icons/ChatIcon';
import { PhoneIcon } from './icons/PhoneIcon';
import { UsersIcon } from './icons/UsersIcon';
import { CustomerCallAnalyticsCard } from './CustomerCallAnalyticsCard';
import { CustomerCallAnalyticsSummary, HotCustomerNumberItem, formatPercentFa, normalizePhone10 } from '../utils/customerCallAnalytics';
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
}

const UserTable: React.FC<UserTableProps> = ({ 
    users, onEdit, onDelete, onViewDetails, onSort, sortConfig, 
    selectedUserIds, onSelectionChange, onSelectAllChange,
    onRegisterOrder, loggedInUser, crmStatus,
    callAnalyticsByPhone10, hotNumbersByPhone10, loadingCallAnalyticsPhone10, onLoadCallAnalytics,
    staffUsers = [], onAliasesChanged, surveyByUserId, onOpenCustomerSurvey, onSendSurveyLink,
    ticketStatsByUserId, onOpenCustomerTickets
}) => {
    const [expandedCallRowIds, setExpandedCallRowIds] = useState<Set<number>>(new Set());

    const toggleCallRowExpanded = (userId: number) => {
        setExpandedCallRowIds((prev) => {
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
        setExpandedCallRowIds((prev) => {
            const next = new Set(prev);
            next.add(user.id);
            return next;
        });
    };
    const getStatusBadge = (status?: LeadStatus) => {
        const value = status || LeadStatus.NEW;
        switch (value) {
            case LeadStatus.NEW:
                return (
                    <span className="inline-flex items-center px-2.5 py-1 rounded-full text-xs font-bold bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-700">
                        جدید
                    </span>
                );
            case LeadStatus.CONTACTED:
                return (
                    <span className="inline-flex items-center px-2.5 py-1 rounded-full text-xs font-bold bg-sky-50 dark:bg-sky-950/40 text-sky-600 dark:text-sky-400 border border-sky-100 dark:border-slate-800">
                        تماس گرفته شده
                    </span>
                );
            case LeadStatus.MEETING:
                return (
                    <span className="inline-flex items-center px-2.5 py-1 rounded-full text-xs font-bold bg-purple-50 dark:bg-purple-950/40 text-purple-600 dark:text-purple-400 border border-purple-100 dark:border-slate-800">
                        جلسه حضوری
                    </span>
                );
            case LeadStatus.NEGOTIATION:
                return (
                    <span className="inline-flex items-center px-2.5 py-1 rounded-full text-xs font-bold bg-amber-50 dark:bg-amber-950/40 text-amber-600 dark:text-amber-400 border border-amber-100 dark:border-slate-800">
                        در حال مذاکره
                    </span>
                );
            case LeadStatus.WON:
                return (
                    <span className="inline-flex items-center px-2.5 py-1 rounded-full text-xs font-bold bg-emerald-100 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-400 border border-emerald-200 dark:border-slate-800">
                        موفق
                    </span>
                );
            case LeadStatus.LOST:
                return (
                    <span className="inline-flex items-center px-2.5 py-1 rounded-full text-xs font-bold bg-rose-100 dark:bg-rose-950/40 text-rose-700 dark:text-rose-400 border border-rose-200 dark:border-slate-800">
                        ناموفق
                    </span>
                );
            case LeadStatus.NO_ANSWER:
                return (
                    <span className="inline-flex items-center px-2.5 py-1 rounded-full text-xs font-bold bg-orange-50 dark:bg-orange-950/40 text-orange-600 dark:text-orange-400 border border-orange-100 dark:border-slate-800">
                        پاسخ نداد
                    </span>
                );
            default:
                return (
                    <span className="inline-flex items-center px-2.5 py-1 rounded-full text-xs font-bold bg-slate-100 text-slate-600">
                        {value}
                    </span>
                );
        }
    };

    if (users.length === 0) {
        return (
            <div className="flex flex-col items-center justify-center py-20 text-slate-400 dark:text-slate-600 bg-white dark:bg-slate-800 rounded-3xl border border-slate-100 dark:border-slate-700 border-dashed mx-4">
                <UsersIcon className="w-16 h-16 mb-4 opacity-30" />
                <p className="font-medium">هیچ سرنخی یافت نشد.</p>
            </div>
        );
    }

    const formatDate = (dateString?: string) => {
        if (!dateString) return '-';
        try {
            const parsableDateString = dateString.replace(' ', 'T');
            const dateObj = new Date(parsableDateString);
            if (isNaN(dateObj.getTime())) return dateString;

            const datePart = new Intl.DateTimeFormat('fa-IR', {
                month: 'short',
                day: 'numeric',
            }).format(dateObj);

            const timePart = new Intl.DateTimeFormat('fa-IR', {
                hour: '2-digit',
                minute: '2-digit',
                hour12: false
            }).format(dateObj);

            return `${timePart} - ${datePart}`;
        } catch (e) {
            return dateString;
        }
    };
    
    const formatDateTimeParts = (dateString?: string) => {
        if (!dateString) return { date: '-', time: '', full: '-' };
        try {
            const parsableDateString = dateString.replace(' ', 'T');
            const dateObj = new Date(parsableDateString);
            if (isNaN(dateObj.getTime())) return { date: dateString, time: '', full: dateString };

            const datePart = new Intl.DateTimeFormat('fa-IR', {
                month: 'short',
                day: 'numeric',
            }).format(dateObj);

            const timePart = new Intl.DateTimeFormat('fa-IR', {
                hour: '2-digit',
                minute: '2-digit',
                hour12: false
            }).format(dateObj);

            return {
                date: datePart,
                time: timePart,
                full: `${timePart} - ${datePart}`
            };
        } catch (e) {
            return { date: dateString, time: '', full: dateString };
        }
    };
    
    const formatDateForTooltip = (dateString?: string) => {
        if (!dateString) return '';
        try {
            return new Date(dateString.replace(' ', 'T')).toLocaleString('fa-IR', { dateStyle: 'short', timeStyle: 'short' });
        } catch {
            return dateString;
        }
    };

    const SortableHeader: React.FC<{ title: string; sortKey: keyof User; className?: string }> = ({ title, sortKey, className = '' }) => {
        const isSorted = sortConfig?.key === sortKey;
        const direction = isSorted ? sortConfig.direction : 'none';

        return (
            <th scope="col" className={`px-6 py-4 whitespace-nowrap ${className}`}>
                <button
                    className="flex items-center gap-1 uppercase font-bold text-xs text-slate-700 dark:text-slate-300 group hover:text-sky-600 dark:hover:text-sky-400 transition-colors"
                    onClick={() => onSort(sortKey)}
                >
                    {title}
                    <SortIcon direction={direction} />
                </button>
            </th>
        );
    };

    const getInitials = (name?: string | null) => {
        return name ? name.split(' ').map(n => n[0]).join('').slice(0, 2) : '??';
    };

    const quickSortOptions: { key: UserSortKey; label: string }[] = [
        { key: 'updatedAt', label: 'آخرین بروزرسانی' },
        { key: 'voipTotalTalkSeconds', label: 'بیشترین زمان مکالمه' },
        { key: 'voipRespondersCount', label: 'بیشترین افراد پاسخ‌دهنده' },
        { key: 'voipAnsweredCallsCount', label: 'بیشترین تعداد تماس' },
        { key: 'voipQueueWaitSeconds', label: 'بیشترین انتظار در صف' },
    ];

    return (
        <div className="bg-transparent md:bg-white md:dark:bg-slate-800 md:rounded-[24px] md:shadow-sm md:border md:border-slate-200 md:dark:border-slate-700 overflow-hidden">
            {/* Quick Sort Bar (Desktop + Mobile) */}
            <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 bg-slate-50/80 dark:bg-slate-900/60 border border-slate-200/80 md:border-0 md:border-b border-slate-200/80 dark:border-slate-700/80 rounded-2xl md:rounded-none mb-3 md:mb-0">
                <div className="flex flex-wrap items-center gap-1.5">
                    <span className="inline-flex items-center gap-1 text-[11px] font-black text-slate-600 dark:text-slate-300 ml-1">
                        <ArrowUpDown className="w-3.5 h-3.5 text-sky-500" />
                        <span>مرتب‌سازی:</span>
                    </span>
                    {quickSortOptions.map((opt) => {
                        const isActive = sortConfig?.key === opt.key;
                        return (
                            <button
                                key={String(opt.key)}
                                type="button"
                                onClick={() => onSort(opt.key)}
                                className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-xl text-[11px] font-bold border transition cursor-pointer ${
                                    isActive
                                        ? 'bg-sky-600 text-white border-sky-600 shadow-xs'
                                        : 'bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-700'
                                }`}
                            >
                                <span>{opt.label}</span>
                                {isActive && (
                                    sortConfig?.direction === 'descending' ? (
                                        <ArrowDown className="w-3 h-3" />
                                    ) : (
                                        <ArrowUp className="w-3 h-3" />
                                    )
                                )}
                            </button>
                        );
                    })}
                </div>
                {(sortConfig?.key === 'voipTotalTalkSeconds' ||
                    sortConfig?.key === 'voipRespondersCount' ||
                    sortConfig?.key === 'voipAnsweredCallsCount' ||
                    sortConfig?.key === 'voipQueueWaitSeconds') && (
                    <span className="text-[10px] font-bold text-indigo-600 dark:text-indigo-400">
                        مشتریان با آمار مکالمه در صدر نمایش داده می‌شوند
                    </span>
                )}
            </div>

            {/* Desktop Table */}
            <div className="hidden md:block overflow-x-auto custom-scrollbar">
                <table className="w-full text-sm text-right text-slate-600 dark:text-slate-300 whitespace-nowrap">
                    <thead className="text-xs text-slate-700 dark:text-slate-300 bg-slate-50/50 dark:bg-slate-700/50 border-b border-slate-100 dark:border-slate-700">
                        <tr>
                            <th scope="col" className="p-4 w-4">
                                <div className="flex items-center">
                                    <input
                                        id="checkbox-all-desktop"
                                        type="checkbox"
                                        className="w-4 h-4 text-sky-600 bg-white dark:bg-slate-700 border-gray-300 dark:border-slate-600 rounded focus:ring-sky-500 dark:focus:ring-sky-600 transition-all cursor-pointer"
                                        checked={users.length > 0 && users.every(u => selectedUserIds.has(u.id))}
                                        onChange={(e) => onSelectAllChange(e.target.checked)}
                                    />
                                </div>
                            </th>
                            <SortableHeader title="کاربر" sortKey="FullName" />
                            <SortableHeader title="تماس" sortKey="Number" />
                            <SortableHeader title="خودرو" sortKey="CarModel" />
                            <SortableHeader title="وضعیت سرنخ" sortKey="leadStatus" />
                            <SortableHeader title="موقعیت" sortKey="Province" className="max-w-[200px]" />
                            <SortableHeader title="آخرین بروزرسانی" sortKey="updatedAt" />
                            <th scope="col" className="px-6 py-3 whitespace-nowrap"></th>
                        </tr>
                    </thead>
                    <tbody>
                        {users.map((user) => (
                            <React.Fragment key={user.id}>
                                {/* Line 1: Primary User & Contact Details */}
                                <tr className={`border-t border-slate-100/90 dark:border-slate-700/90 transition-colors hover:bg-slate-50/80 dark:hover:bg-slate-700/50 
                                    ${selectedUserIds.has(user.id) ? 'bg-sky-50/70 dark:bg-sky-900/25' : 'bg-white dark:bg-slate-800'}
                                `}>
                                    <td className="p-4 align-middle">
                                        <div className="flex items-center">
                                            <input
                                                id={`checkbox-desktop-${user.id}`}
                                                type="checkbox"
                                                className="w-4 h-4 text-sky-600 bg-white dark:bg-slate-700 border-gray-300 dark:border-slate-600 rounded focus:ring-sky-500 dark:focus:ring-sky-600 transition-all cursor-pointer"
                                                checked={selectedUserIds.has(user.id)}
                                                onChange={() => onSelectionChange(user.id)}
                                            />
                                        </div>
                                    </td>
                                    <td className="px-6 py-3.5">
                                        <div className="flex items-center gap-3">
                                            <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-sky-100 to-blue-100 dark:from-sky-900 dark:to-blue-900 text-sky-700 dark:text-sky-300 flex items-center justify-center text-xs font-bold shadow-sm relative">
                                                {getInitials(user.FullName)}
                                                {/* Viewing Eye indicator */}
                                                {(() => {
                                                    const viewers = (crmStatus?.activeViews || []).filter((v: any) => v.leadId === Number(user.id));
                                                    if (viewers.length > 0) {
                                                        const isEditing = viewers.some((v: any) => v.isEditing);
                                                        return (
                                                            <span 
                                                                className={`absolute -top-1 -right-1 w-4 h-4 rounded-full flex items-center justify-center text-[8px] text-white shadow-sm font-bold ${isEditing ? 'bg-amber-500 animate-pulse' : 'bg-sky-500'}`}
                                                                title={isEditing ? `در حال ویرایش توسط: ${viewers.map((v: any) => v.fullName).join(', ')}` : `در حال مشاهده توسط: ${viewers.map((v: any) => v.fullName).join(', ')}`}
                                                            >
                                                                {isEditing ? '✏️' : '👁️'}
                                                            </span>
                                                        );
                                                    }
                                                    return null;
                                                })()}
                                            </div>
                                            <div className="flex flex-col">
                                                <span className="font-bold text-slate-800 dark:text-slate-100 flex items-center gap-1.5 flex-wrap">
                                                    {user.FullName || 'بدون نام'}
                                                    {(() => {
                                                        const p10 = normalizePhone10(user.Number);
                                                        const hotItem = p10 && hotNumbersByPhone10 ? hotNumbersByPhone10[p10] : undefined;
                                                        if (!hotItem || !hotItem.isHotNumber) return null;
                                                        return (
                                                            <span
                                                                className={`inline-flex items-center gap-1 text-[10px] font-black px-1.5 py-0.5 rounded-full border ${
                                                                    hotItem.hotLevel === 'blazing'
                                                                        ? 'bg-rose-100 dark:bg-rose-950/60 text-rose-700 dark:text-rose-300 border-rose-300 dark:border-rose-700'
                                                                        : 'bg-orange-100 dark:bg-orange-950/60 text-orange-700 dark:text-orange-300 border-orange-300 dark:border-orange-700'
                                                                }`}
                                                                title={`شماره داغ (رتبه ${hotItem.rank}) • ${hotItem.summary.answeredCallsCount} تماس • ${hotItem.summary.totalTalkFormatted}`}
                                                            >
                                                                <Flame className="w-3 h-3 fill-current" />
                                                                <span>{hotItem.hotLevel === 'blazing' ? 'داغ ویژه' : 'شماره داغ'}</span>
                                                            </span>
                                                        );
                                                    })()}
                                                    {/* Lock icon next to customer's name */}
                                                    {(() => {
                                                        const lock = (crmStatus?.locks || []).find((l: any) => l.leadId === Number(user.id));
                                                        if (lock) {
                                                            return (
                                                                <span 
                                                                    className="inline-flex items-center gap-0.5 text-[10px] font-bold text-rose-600 bg-rose-50 dark:bg-rose-950/40 border border-rose-100 dark:border-rose-900/40 px-1.5 py-0.5 rounded"
                                                                    title={`قفل شده توسط: ${lock.fullName}`}
                                                                >
                                                                    <svg className="w-3 h-3" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                                                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2.5" d="M12 15v2m-6 4h12a2 2 0 002-2v-6a2 2 0 00-2-2H6a2 2 0 00-2 2v6a2 2 0 002 2zm10-10V7a4 4 0 00-8 0v4h8z" />
                                                                    </svg>
                                                                    {lock.fullName}
                                                                </span>
                                                            );
                                                        }
                                                        return null;
                                                    })()}
                                                </span>
                                            </div>
                                        </div>
                                    </td>
                                    <td className="px-6 py-3.5 font-mono font-medium text-slate-600 dark:text-slate-400" dir="ltr">{user.Number}</td>
                                    <td className="px-6 py-3.5">
                                        <span className="bg-slate-100 dark:bg-slate-700 text-slate-600 dark:text-slate-300 px-2.5 py-1 rounded-lg text-xs font-medium border border-slate-200 dark:border-slate-600">{user.CarModel || '-'}</span>
                                    </td>
                                    <td className="px-6 py-3.5">
                                        {getStatusBadge(user.leadStatus)}
                                    </td>
                                    <td 
                                        className="px-6 py-3.5 text-slate-500 dark:text-slate-400 max-w-[200px] overflow-hidden" 
                                        style={{ maxWidth: '200px', overflow: 'hidden' }}
                                    >
                                        <div 
                                            className="max-w-[200px] truncate overflow-hidden whitespace-nowrap block"
                                            style={{ maxWidth: '200px', overflow: 'hidden', textOverflow: 'ellipsis' }}
                                            title={(() => {
                                                const parts = [user.Province, user.City].filter(Boolean);
                                                return parts.length > 0 ? parts.join(' - ') : (user.City || user.Province || '-');
                                            })()}
                                        >
                                            {user.Province && user.City && user.Province !== user.City 
                                                ? `${user.Province} - ${user.City}` 
                                                : (user.City || user.Province || '-')}
                                        </div>
                                    </td>
                                    <td className="px-6 py-3.5 whitespace-nowrap" title={formatDateForTooltip(user.updatedAt)}>
                                        {(() => {
                                            const dt = formatDateTimeParts(user.updatedAt);
                                            if (!dt.time) {
                                                return <span className="text-xs text-slate-400 dark:text-slate-500">{dt.date}</span>;
                                            }
                                            return (
                                                <div className="flex flex-col text-[11px] leading-tight font-mono" dir="rtl">
                                                    <div className="flex items-center gap-1 font-bold text-slate-800 dark:text-slate-200">
                                                        <Clock className="w-3 h-3 text-sky-500 shrink-0" />
                                                        <span>{dt.time}</span>
                                                    </div>
                                                    <span className="text-[10px] text-slate-400 dark:text-slate-500 pr-4">{dt.date}</span>
                                                </div>
                                            );
                                        })()}
                                    </td>
                                    <td className="px-6 py-3.5">
                                        <div className="flex items-center justify-end gap-1">
                                            <button 
                                                onClick={() => onViewDetails(user)} 
                                                className="p-2 rounded-xl transition-colors text-slate-400 dark:text-slate-500 hover:text-sky-600 dark:hover:text-sky-400 hover:bg-sky-50 dark:hover:bg-sky-900/30"
                                                title="گفتگو و گزارشات"
                                            >
                                                <ChatIcon />
                                            </button>
                                            <button 
                                                onClick={() => onEdit(user)} 
                                                className="p-2 rounded-xl transition-colors text-slate-400 dark:text-slate-500 hover:text-sky-600 dark:hover:text-sky-400 hover:bg-sky-50 dark:hover:bg-sky-900/30"
                                                title="ویرایش"
                                            >
                                                <EditIcon />
                                            </button>
                                            <button 
                                                onClick={() => onDelete(user.id)} 
                                                className="p-2 rounded-xl transition-colors text-slate-400 dark:text-slate-500 hover:text-red-600 dark:hover:text-red-400 hover:bg-red-50 dark:hover:bg-red-900/30"
                                                title="حذف"
                                            >
                                                <TrashIcon />
                                            </button>
                                        </div>
                                    </td>
                                </tr>

                                {/* Line 2: Responder (crmPerson), Call Stats & Call Description Sub-Row */}
                                {(() => {
                                    const phone10 = normalizePhone10(user.Number);
                                    const callSummary = phone10 && callAnalyticsByPhone10 ? callAnalyticsByPhone10[phone10] : undefined;
                                    const isCallLoading = Boolean(phone10 && loadingCallAnalyticsPhone10?.has(phone10));
                                    const isExpanded = expandedCallRowIds.has(user.id);

                                    return (
                                        <>
                                            <tr className={`${isExpanded ? '' : 'border-b border-slate-200/80 dark:border-slate-700/80'} transition-colors hover:bg-slate-50/80 dark:hover:bg-slate-700/50 
                                                ${selectedUserIds.has(user.id) ? 'bg-sky-50/70 dark:bg-sky-900/25' : 'bg-slate-50/40 dark:bg-slate-800/40'}
                                            `}>
                                                <td className="p-0"></td>
                                                <td colSpan={7} className="px-6 pb-3 pt-0">
                                                    <div className="flex items-center gap-2.5 flex-wrap">
                                                        {/* 👤 پاسخگوی تماس (crmPerson) */}
                                                        <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-bold bg-sky-50 dark:bg-sky-950/50 text-sky-700 dark:text-sky-300 border border-sky-200/80 dark:border-sky-800/80 shrink-0">
                                                            <Headphones className="w-3.5 h-3.5 text-sky-600 dark:text-sky-400 shrink-0" />
                                                            <span className="text-slate-500 dark:text-slate-400 text-[11px] font-normal">پاسخگوی تماس:</span>
                                                            <span>{user.crmPerson || 'ثبت نشده'}</span>
                                                        </div>

                                                        {/* 📝 توضیحات تماس */}
                                                        <div className="flex-1 min-w-[200px] flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs bg-white dark:bg-slate-700/60 border border-slate-200/80 dark:border-slate-600/80 text-slate-700 dark:text-slate-200 shadow-2xs">
                                                            <FileText className="w-3.5 h-3.5 text-indigo-500 shrink-0" />
                                                            <span className="text-slate-400 dark:text-slate-400 text-[11px] font-medium shrink-0">توضیحات تماس:</span>
                                                            <span className="truncate max-w-[420px] font-sans text-[11px]" title={user.Decription || 'توضیحی ثبت نشده است'}>
                                                                {user.Decription ? user.Decription : <span className="text-slate-400 italic font-normal">توضیحی ثبت نشده است</span>}
                                                            </span>
                                                        </div>

                                                        {/* ✏️ آخرین ویرایش */}
                                                        {user.lastEditedBy && (
                                                            <div className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-medium text-slate-500 dark:text-slate-400 bg-slate-100/80 dark:bg-slate-800/80 border border-slate-200/60 dark:border-slate-700/60 shrink-0" title={`آخرین ویرایش توسط: ${user.lastEditedBy}`}>
                                                                <Edit3 className="w-3 h-3 text-slate-400 shrink-0" />
                                                                <span>ویرایش: {user.lastEditedBy}</span>
                                                            </div>
                                                        )}

                                                        {/* 📋 وضعیت نظرسنجی مشتری */}
                                                        {(() => {
                                                            const survey = surveyByUserId ? surveyByUserId[Number(user.id)] : undefined;
                                                            if (survey?.hasSurvey) {
                                                                const isAttention = (survey.latestDeliveryCsi !== undefined && survey.latestDeliveryCsi < 60) || survey.latestRegSatisfied === 'no';
                                                                return (
                                                                    <button
                                                                        type="button"
                                                                        onClick={() => onOpenCustomerSurvey ? onOpenCustomerSurvey(user) : onViewDetails(user)}
                                                                        className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-[10px] font-black border transition cursor-pointer shrink-0 ${
                                                                            isAttention
                                                                                ? 'bg-rose-50 hover:bg-rose-100 dark:bg-rose-950/50 text-rose-700 dark:text-rose-300 border-rose-200 dark:border-rose-800'
                                                                                : 'bg-teal-50 hover:bg-teal-100 dark:bg-teal-950/50 text-teal-700 dark:text-teal-300 border-teal-200 dark:border-teal-800'
                                                                        }`}
                                                                        title="مشاهده یا ثبت نظرسنجی مشتری"
                                                                    >
                                                                        <ClipboardCheck className="w-3 h-3 shrink-0" />
                                                                        <span>
                                                                            {survey.latestDeliveryCsi !== undefined
                                                                                ? `نظرسنجی تحویل (${Math.round(survey.latestDeliveryCsi).toLocaleString('fa-IR')}٪)`
                                                                                : survey.hasRegistrationSurvey
                                                                                ? `نظرسنجی خرید (${survey.latestRegSatisfied === 'no' ? 'ناراضی' : 'راضی'})`
                                                                                : `دارای نظرسنجی (${survey.totalSurveys.toLocaleString('fa-IR')})`}
                                                                        </span>
                                                                    </button>
                                                                );
                                                            }
                                                            if (onOpenCustomerSurvey) {
                                                                return (
                                                                    <button
                                                                        type="button"
                                                                        onClick={() => onOpenCustomerSurvey(user)}
                                                                        className="inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[10px] font-bold bg-slate-100 hover:bg-teal-50 dark:bg-slate-700/70 dark:hover:bg-teal-950/40 text-slate-600 hover:text-teal-700 dark:text-slate-300 dark:hover:text-teal-300 border border-slate-200 dark:border-slate-600 transition cursor-pointer shrink-0"
                                                                        title="باز کردن بخش نظرسنجی برای ثبت فرم"
                                                                    >
                                                                        <ClipboardCheck className="w-3 h-3 shrink-0" />
                                                                        <span>نظرسنجی</span>
                                                                    </button>
                                                                );
                                                            }
                                                            return null;
                                                        })()}

                                                        {onSendSurveyLink && (
                                                            <button
                                                                type="button"
                                                                onClick={() => onSendSurveyLink(user)}
                                                                className="inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[10px] font-bold bg-teal-50 hover:bg-teal-100 dark:bg-teal-950/50 dark:hover:bg-teal-900/50 text-teal-700 dark:text-teal-300 border border-teal-200 dark:border-teal-800 transition cursor-pointer shrink-0"
                                                                title="ساخت و ارسال لینک یکتای نظرسنجی برای مشتری"
                                                            >
                                                                <Send className="w-3 h-3 shrink-0" />
                                                                <span>لینک نظرسنجی</span>
                                                            </button>
                                                        )}

                                                        {/* ⚠️ درخواست‌ها و شکایات مشتری */}
                                                        {(() => {
                                                            const tStat = ticketStatsByUserId ? ticketStatsByUserId[Number(user.id)] : undefined;
                                                            if (tStat && tStat.openCount > 0) {
                                                                return (
                                                                    <button
                                                                        type="button"
                                                                        onClick={() => onOpenCustomerTickets ? onOpenCustomerTickets(user) : onViewDetails(user)}
                                                                        className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[10px] font-black border transition cursor-pointer shrink-0 ${
                                                                            tStat.overdueCount > 0
                                                                                ? 'bg-rose-50 hover:bg-rose-100 dark:bg-rose-950/50 text-rose-700 dark:text-rose-300 border-rose-300 dark:border-rose-800 animate-pulse'
                                                                                : 'bg-amber-50 hover:bg-amber-100 dark:bg-amber-950/50 text-amber-700 dark:text-amber-300 border-amber-200 dark:border-amber-800'
                                                                        }`}
                                                                        title="مشاهده یا پیگیری درخواست‌ها و شکایات مشتری"
                                                                    >
                                                                        <MessageSquareWarning className="w-3 h-3 shrink-0" />
                                                                        <span>
                                                                            {tStat.overdueCount > 0
                                                                                ? `${tStat.overdueCount.toLocaleString('fa-IR')} مورد تاخیر پاسخ`
                                                                                : `${tStat.openCount.toLocaleString('fa-IR')} پیگیری باز`}
                                                                        </span>
                                                                    </button>
                                                                );
                                                            }
                                                            if (onOpenCustomerTickets) {
                                                                return (
                                                                    <button
                                                                        type="button"
                                                                        onClick={() => onOpenCustomerTickets(user)}
                                                                        className="inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[10px] font-bold bg-slate-100 hover:bg-amber-50 dark:bg-slate-700/70 dark:hover:bg-amber-950/40 text-slate-600 hover:text-amber-700 dark:text-slate-300 dark:hover:text-amber-300 border border-slate-200 dark:border-slate-600 transition cursor-pointer shrink-0"
                                                                        title="ثبت درخواست یا شکایت جدید"
                                                                    >
                                                                        <MessageSquareWarning className="w-3 h-3 shrink-0" />
                                                                        <span>درخواست/شکایت</span>
                                                                    </button>
                                                                );
                                                            }
                                                            return null;
                                                        })()}

                                                        {/* 📞 VoIP Call Analytics Action / Inline Summary */}
                                                        {callSummary ? (
                                                            <div className="flex items-center gap-1.5 flex-wrap">
                                                                <span className="inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[10px] font-bold bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 border border-emerald-200/70 dark:border-emerald-800/60">
                                                                    <Clock className="w-3 h-3 shrink-0" />
                                                                    مکالمه: {callSummary.totalTalkFormatted}
                                                                </span>
                                                                <span className="inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[10px] font-bold bg-amber-50 dark:bg-amber-950/40 text-amber-700 dark:text-amber-300 border border-amber-200/70 dark:border-amber-800/60">
                                                                    <Hourglass className="w-3 h-3 shrink-0" />
                                                                    انتظار صف: {callSummary.totalQueueWaitFormatted}
                                                                </span>
                                                                {callSummary.longestCall && (
                                                                    <span className="inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[10px] font-bold bg-indigo-50 dark:bg-indigo-950/40 text-indigo-700 dark:text-indigo-300 border border-indigo-200/70 dark:border-indigo-800/60">
                                                                        <Trophy className="w-3 h-3 shrink-0" />
                                                                        طولانی‌ترین: {callSummary.longestCall.responderName} ({callSummary.longestCall.durationFormatted})
                                                                    </span>
                                                                )}
                                                                {callSummary.responders.length > 0 && (
                                                                    <span className="inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[10px] font-bold bg-sky-50 dark:bg-sky-950/40 text-sky-700 dark:text-sky-300 border border-sky-200/70 dark:border-sky-800/60">
                                                                        <Users className="w-3 h-3 shrink-0" />
                                                                        <span className="font-black text-indigo-700 dark:text-indigo-300">
                                                                            {callSummary.responders.length.toLocaleString('fa-IR')} پاسخ‌دهنده:
                                                                        </span>
                                                                        {callSummary.responders
                                                                            .slice(0, 2)
                                                                            .map((r) => `${r.name} ${formatPercentFa(r.callSharePercent)}`)
                                                                            .join(' • ')}
                                                                        {callSummary.responders.length > 2 ? ` (+${(callSummary.responders.length - 2).toLocaleString('fa-IR')})` : ''}
                                                                    </span>
                                                                )}
                                                                <button
                                                                    type="button"
                                                                    onClick={() => toggleCallRowExpanded(user.id)}
                                                                    className="inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[10px] font-black bg-slate-100 hover:bg-sky-100 dark:bg-slate-700 dark:hover:bg-sky-900/50 text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-600 transition"
                                                                >
                                                                    {isExpanded ? <ChevronUp className="w-3 h-3" /> : <ChevronDown className="w-3 h-3" />}
                                                                    <span>{isExpanded ? 'بستن آمار' : 'جزئیات مکالمه'}</span>
                                                                </button>
                                                            </div>
                                                        ) : onLoadCallAnalytics && user.Number ? (
                                                            <button
                                                                type="button"
                                                                onClick={() => handleTriggerCallAnalytics(user)}
                                                                disabled={isCallLoading}
                                                                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[10px] font-bold bg-sky-50 hover:bg-sky-100 dark:bg-sky-950/50 dark:hover:bg-sky-900/60 text-sky-700 dark:text-sky-300 border border-sky-200/80 dark:border-sky-800/80 transition disabled:opacity-60 shrink-0"
                                                                title="دریافت آمار مکالمات سانترال، پاسخگویان، سهم درصدی و زمان انتظار صف"
                                                            >
                                                                {isCallLoading ? (
                                                                    <Loader2 className="w-3 h-3 animate-spin" />
                                                                ) : (
                                                                    <PhoneCall className="w-3 h-3" />
                                                                )}
                                                                <span>{isCallLoading ? 'در حال دریافت...' : 'تحلیل مکالمات (VoIP)'}</span>
                                                            </button>
                                                        ) : null}
                                                    </div>
                                                </td>
                                            </tr>

                                            {/* Line 3 (Expandable): Full Customer VoIP Call Analytics Card */}
                                            {isExpanded && (callSummary || isCallLoading) && (
                                                <tr className="border-b border-slate-200/80 dark:border-slate-700/80 bg-slate-50/70 dark:bg-slate-900/30">
                                                    <td className="p-0"></td>
                                                    <td colSpan={7} className="px-6 pb-4 pt-1 whitespace-normal">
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
                                                            <div className="py-4 px-4 rounded-xl bg-white dark:bg-slate-900 border border-sky-200/70 dark:border-sky-900/50 flex items-center gap-2 text-xs text-slate-500">
                                                                <Loader2 className="w-4 h-4 animate-spin text-sky-500" />
                                                                <span>در حال دریافت و تحلیل آمار مکالمات شماره {user.Number}...</span>
                                                            </div>
                                                        )}
                                                    </td>
                                                </tr>
                                            )}
                                        </>
                                    );
                                })()}
                            </React.Fragment>
                        ))}
                    </tbody>
                </table>
            </div>

            {/* Mobile List View */}
            <div className="md:hidden flex flex-col gap-3 pb-20">
                {users.map((user) => (
                    <div 
                        key={user.id} 
                        className={`relative bg-white dark:bg-slate-800 rounded-2xl p-4 shadow-sm border transition-all 
                        ${selectedUserIds.has(user.id) ? 'border-sky-500 ring-1 ring-sky-500 bg-sky-50 dark:bg-sky-900/20' : 'border-slate-100 dark:border-slate-700'}
                        `}
                    >
                        <div className="flex items-start gap-3">
                            <div 
                                onClick={(e) => { e.stopPropagation(); onSelectionChange(user.id); }}
                                className={`w-6 h-6 rounded-full border-2 flex items-center justify-center flex-shrink-0 transition-colors mt-1 ${selectedUserIds.has(user.id) ? 'bg-sky-500 border-sky-500' : 'border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-700'}`}
                            >
                                {selectedUserIds.has(user.id) && <svg className="w-3 h-3 text-white" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="3" d="M5 13l4 4L19 7"></path></svg>}
                            </div>

                            <div className="flex-1 min-w-0" onClick={() => onViewDetails(user)}>
                                <div className="flex justify-between items-start">
                                    <h3 className="font-bold text-slate-900 dark:text-white text-base truncate flex items-center gap-1.5 flex-wrap">
                                        {user.FullName || 'بدون نام'}
                                        {(() => {
                                            const p10 = normalizePhone10(user.Number);
                                            const hotItem = p10 && hotNumbersByPhone10 ? hotNumbersByPhone10[p10] : undefined;
                                            if (!hotItem || !hotItem.isHotNumber) return null;
                                            return (
                                                <span className="inline-flex items-center gap-0.5 text-[10px] font-black text-rose-700 bg-rose-100 dark:bg-rose-950/60 dark:text-rose-300 px-1.5 py-0.5 rounded-full border border-rose-300 dark:border-rose-700">
                                                    <Flame className="w-2.5 h-2.5 fill-current" />
                                                    <span>{hotItem.hotLevel === 'blazing' ? 'داغ ویژه' : 'شماره داغ'}</span>
                                                </span>
                                            );
                                        })()}
                                        {/* Mobile eye */}
                                        {(() => {
                                            const viewers = (crmStatus?.activeViews || []).filter((v: any) => v.leadId === Number(user.id));
                                            if (viewers.length > 0) {
                                                const isEditing = viewers.some((v: any) => v.isEditing);
                                                return (
                                                    <span className={`w-2.5 h-2.5 rounded-full flex-shrink-0 ${isEditing ? 'bg-amber-500 animate-pulse' : 'bg-sky-500'}`} title="کاربر فعال" />
                                                );
                                            }
                                            return null;
                                        })()}
                                        {/* Mobile Lock */}
                                        {(() => {
                                            const lock = (crmStatus?.locks || []).find((l: any) => l.leadId === Number(user.id));
                                            if (lock) {
                                                return (
                                                    <span className="text-[9px] font-bold text-rose-600 bg-rose-50 px-1.5 rounded flex items-center gap-0.5">
                                                        🔒 {lock.fullName}
                                                    </span>
                                                );
                                            }
                                            return null;
                                        })()}
                                    </h3>
                                    <span className="inline-flex items-center gap-1 text-[10px] text-slate-500 dark:text-slate-400 bg-slate-100 dark:bg-slate-700/80 px-2 py-0.5 rounded-full flex-shrink-0 font-mono font-bold" dir="rtl">
                                        <Clock className="w-2.5 h-2.5 text-sky-500 shrink-0" />
                                        <span>{formatDate(user.updatedAt)}</span>
                                    </span>
                                </div>
                                
                                <div className="flex items-center gap-2 mt-1">
                                    <span className="bg-slate-100 dark:bg-slate-700 text-slate-600 dark:text-slate-300 px-2 py-0.5 rounded-md text-[10px] font-bold truncate max-w-[100px]">
                                        {user.CarModel || 'بدون خودرو'}
                                    </span>
                                    <div className="flex items-center text-xs text-slate-400 dark:text-slate-500 font-mono" dir="ltr">
                                        <PhoneIcon className="w-3 h-3 mr-1" />
                                        {user.Number}
                                    </div>
                                </div>
                                <div className="mt-2">
                                    {getStatusBadge(user.leadStatus)}
                                </div>

                                {/* Responder & Stats Badges on Mobile */}
                                <div className="flex items-center gap-1.5 mt-2 flex-wrap">
                                    <span className="inline-flex items-center gap-1 text-[11px] font-bold px-2 py-0.5 rounded-md bg-sky-50 dark:bg-sky-950/40 text-sky-700 dark:text-sky-300 border border-sky-200 dark:border-sky-800">
                                        <Headphones className="w-3 h-3 text-sky-500" />
                                        <span>پاسخگو: {user.crmPerson || 'ثبت نشده'}</span>
                                    </span>
                                    {(() => {
                                        const survey = surveyByUserId ? surveyByUserId[Number(user.id)] : undefined;
                                        if (survey?.hasSurvey) {
                                            const isAttention = (survey.latestDeliveryCsi !== undefined && survey.latestDeliveryCsi < 60) || survey.latestRegSatisfied === 'no';
                                            return (
                                                <button
                                                    type="button"
                                                    onClick={(e) => {
                                                        e.stopPropagation();
                                                        if (onOpenCustomerSurvey) onOpenCustomerSurvey(user);
                                                        else onViewDetails(user);
                                                    }}
                                                    className={`inline-flex items-center gap-1 text-[10px] font-black px-2 py-0.5 rounded-md border ${
                                                        isAttention
                                                            ? 'bg-rose-50 dark:bg-rose-950/50 text-rose-700 dark:text-rose-300 border-rose-200 dark:border-rose-800'
                                                            : 'bg-teal-50 dark:bg-teal-950/50 text-teal-700 dark:text-teal-300 border-teal-200 dark:border-teal-800'
                                                    }`}
                                                >
                                                    <ClipboardCheck className="w-3 h-3" />
                                                    <span>
                                                        {survey.latestDeliveryCsi !== undefined
                                                            ? `نظرسنجی (${Math.round(survey.latestDeliveryCsi).toLocaleString('fa-IR')}٪)`
                                                            : survey.hasRegistrationSurvey
                                                            ? `نظرسنجی (${survey.latestRegSatisfied === 'no' ? 'ناراضی' : 'راضی'})`
                                                            : 'دارای نظرسنجی'}
                                                    </span>
                                                </button>
                                            );
                                        }
                                        if (onOpenCustomerSurvey) {
                                            return (
                                                <button
                                                    type="button"
                                                    onClick={(e) => {
                                                        e.stopPropagation();
                                                        onOpenCustomerSurvey(user);
                                                    }}
                                                    className="inline-flex items-center gap-1 text-[10px] font-bold px-2 py-0.5 rounded-md bg-slate-100 dark:bg-slate-700 text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-600"
                                                >
                                                    <ClipboardCheck className="w-3 h-3" />
                                                    <span>ثبت نظرسنجی</span>
                                                </button>
                                            );
                                        }
                                        return null;
                                    })()}
                                    {onSendSurveyLink && (
                                        <button
                                            type="button"
                                            onClick={(e) => {
                                                e.stopPropagation();
                                                onSendSurveyLink(user);
                                            }}
                                            className="inline-flex items-center gap-1 text-[10px] font-bold px-2 py-0.5 rounded-md bg-teal-50 dark:bg-teal-950/50 text-teal-700 dark:text-teal-300 border border-teal-200 dark:border-teal-800"
                                        >
                                            <Send className="w-3 h-3" />
                                            <span>ارسال لینک نظرسنجی</span>
                                        </button>
                                    )}
                                    {(() => {
                                        const tStat = ticketStatsByUserId ? ticketStatsByUserId[Number(user.id)] : undefined;
                                        if (tStat && tStat.openCount > 0) {
                                            return (
                                                <button
                                                    type="button"
                                                    onClick={(e) => {
                                                        e.stopPropagation();
                                                        if (onOpenCustomerTickets) onOpenCustomerTickets(user);
                                                        else onViewDetails(user);
                                                    }}
                                                    className={`inline-flex items-center gap-1 text-[10px] font-black px-2 py-0.5 rounded-md border ${
                                                        tStat.overdueCount > 0
                                                            ? 'bg-rose-50 dark:bg-rose-950/50 text-rose-700 dark:text-rose-300 border-rose-300 dark:border-rose-800'
                                                            : 'bg-amber-50 dark:bg-amber-950/50 text-amber-700 dark:text-amber-300 border-amber-200 dark:border-amber-800'
                                                    }`}
                                                >
                                                    <MessageSquareWarning className="w-3 h-3" />
                                                    <span>
                                                        {tStat.overdueCount > 0
                                                            ? `${tStat.overdueCount.toLocaleString('fa-IR')} تاخیر پاسخ`
                                                            : `${tStat.openCount.toLocaleString('fa-IR')} پیگیری باز`}
                                                    </span>
                                                </button>
                                            );
                                        }
                                        return null;
                                    })()}
                                    {user.lastEditedBy && (
                                        <span className="text-[10px] text-slate-400 dark:text-slate-500">
                                            (ویرایش: {user.lastEditedBy})
                                        </span>
                                    )}
                                </div>

                                {/* Call Description bubble on Mobile */}
                                {user.Decription && (
                                    <div className="mt-2 p-2 rounded-lg bg-slate-50 dark:bg-slate-750 border border-slate-100 dark:border-slate-700 text-xs text-slate-600 dark:text-slate-300 flex items-start gap-1.5">
                                        <FileText className="w-3.5 h-3.5 text-indigo-500 shrink-0 mt-0.5" />
                                        <p className="line-clamp-2 leading-relaxed text-[11px]">{user.Decription}</p>
                                    </div>
                                )}

                                {/* Mobile VoIP Call Analytics */}
                                {(() => {
                                    const phone10 = normalizePhone10(user.Number);
                                    const callSummary = phone10 && callAnalyticsByPhone10 ? callAnalyticsByPhone10[phone10] : undefined;
                                    const isCallLoading = Boolean(phone10 && loadingCallAnalyticsPhone10?.has(phone10));
                                    const isExpanded = expandedCallRowIds.has(user.id);

                                    return (
                                        <div className="mt-2 space-y-2" onClick={(e) => e.stopPropagation()}>
                                            {callSummary ? (
                                                <div className="flex flex-wrap items-center gap-1.5">
                                                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-bold bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 border border-emerald-200/70">
                                                        <Clock className="w-3 h-3" />
                                                        {callSummary.totalTalkFormatted}
                                                    </span>
                                                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-bold bg-amber-50 dark:bg-amber-950/40 text-amber-700 dark:text-amber-300 border border-amber-200/70">
                                                        <Hourglass className="w-3 h-3" />
                                                        انتظار: {callSummary.totalQueueWaitFormatted}
                                                    </span>
                                                    <button
                                                        type="button"
                                                        onClick={() => toggleCallRowExpanded(user.id)}
                                                        className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-black bg-sky-50 dark:bg-sky-950/50 text-sky-700 dark:text-sky-300 border border-sky-200"
                                                    >
                                                        {isExpanded ? <ChevronUp className="w-3 h-3" /> : <ChevronDown className="w-3 h-3" />}
                                                        <span>{isExpanded ? 'بستن جزئیات مکالمه' : 'جزئیات کامل مکالمه'}</span>
                                                    </button>
                                                </div>
                                            ) : onLoadCallAnalytics && user.Number ? (
                                                <button
                                                    type="button"
                                                    onClick={() => handleTriggerCallAnalytics(user)}
                                                    disabled={isCallLoading}
                                                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[10px] font-bold bg-sky-50 dark:bg-sky-950/50 text-sky-700 dark:text-sky-300 border border-sky-200/80"
                                                >
                                                    {isCallLoading ? <Loader2 className="w-3 h-3 animate-spin" /> : <PhoneCall className="w-3 h-3" />}
                                                    <span>{isCallLoading ? 'در حال دریافت...' : 'تحلیل مکالمات (VoIP)'}</span>
                                                </button>
                                            ) : null}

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
                                    );
                                })()}
                            </div>
                            
                            <div className="flex flex-col gap-2">
                                <button 
                                    onClick={(e) => { e.stopPropagation(); onViewDetails(user); }} 
                                    className="p-2 rounded-xl text-sky-600 bg-sky-50 dark:bg-sky-900/30"
                                >
                                    <ChatIcon className="w-5 h-5" />
                                </button>
                            </div>
                        </div>
                    </div>
                ))}
            </div>
        </div>
    );
};

export default UserTable;
