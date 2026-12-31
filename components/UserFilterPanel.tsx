import React, { useState, useEffect, useMemo, useCallback } from 'react';
import type { Reference } from '../services/api';
import { LeadStatus, StaffUser } from '../types';
import PersianDatePicker from './PersianDatePicker';
import { CrmDatePreset, resolveCrmDateRange } from '../utils/customerCallAnalytics';
import { SurveyFilterMode } from '../utils/customerSurveyAnalytics';
import { 
    Search, 
    RotateCcw, 
    X, 
    ChevronDown, 
    ChevronUp, 
    Car, 
    UserCheck, 
    MapPin, 
    SlidersHorizontal, 
    Layers, 
    Sparkles, 
    AlertTriangle, 
    CalendarCheck, 
    CalendarX2,
    Calendar,
    Building2,
    Loader2,
    Check,
    User as UserIcon,
    FileText,
    Globe,
    PenLine,
    ClipboardCheck,
    MessageSquareWarning,
    PhoneOff,
    PhoneCall
} from 'lucide-react';

export type ItemsLimitType = 200 | 500 | 1000 | 2000 | 'all';
export type TicketFilterMode = 'all' | 'has_open_ticket' | 'overdue_ticket';
export type ReportCoverageFilterMode = 'all' | 'reported' | 'unreported';

export interface StaffCoverageStats {
    targetLabel: string;
    totalNumbers: number;
    reportedCount: number;
    unreportedCount: number;
    totalAnsweredCalls: number;
    reportedAnsweredCalls: number;
    coveragePercent: number;
    hiddenUnansweredCount: number;
}

export interface UserFilters { 
    query: string; 
    carModel: string; 
    reference: string; 
    status: LeadStatus | 'all' | 'in_progress'; 
    myLeadsOnly?: boolean; 
    hideUnanswered?: boolean;
    reportCoverageFilter?: ReportCoverageFilterMode;
    staffUserId?: string; 
    activityFilter?: 'all' | 'no_activity' | 'has_activity';
    meetingFilter?: 'all' | 'has_meeting' | 'no_meeting';
    surveyFilter?: SurveyFilterMode;
    ticketFilter?: TicketFilterMode;
    province?: string;
    city?: string;
    crmPerson?: string;
    lastEditedBy?: string;
    datePreset?: CrmDatePreset;
    dateFrom?: string;
    dateTo?: string;
    itemsLimit: ItemsLimitType;
}

interface UserFilterPanelProps {
    filters: UserFilters;
    onFilterChange: (filters: UserFilters) => void;
    onClear: () => void;
    references: Reference[];
    staffUsers: StaffUser[];
    availableProvinces?: string[];
    availableCities?: string[];
    availableCrmPersons?: string[];
    availableLastEditedBys?: string[];
    isFetching?: boolean;
    totalLoadedCount?: number;
    statusCounts?: {
        all: number;
        new: number;
        inProgress: number;
        noAnswer: number;
        won: number;
        lost: number;
    };
    surveyCounts?: {
        totalUsers: number;
        withSurvey: number;
        withoutSurvey: number;
        withDeliverySurvey: number;
        withRegistrationSurvey: number;
    };
    ticketCounts?: {
        totalOpen: number;
        overdue: number;
    };
    staffCoverageStats?: StaffCoverageStats;
    isLoadingSurveyData?: boolean;
    isLoadingActivityData?: boolean;

    // On-demand lazy loading callbacks to minimize initial CRM API calls
    onOpenAdvanced?: () => void;
    isLoadingFilterOptions?: boolean;
    onNeedActivityData?: () => void;
    onNeedMeetingData?: () => void;
    onNeedSurveyData?: () => void;

    // Optional legacy props to maintain backwards compatibility
    refreshMode?: 'off' | '5s' | '30s' | '1m' | 'custom';
    onRefreshModeChange?: (mode: 'off' | '5s' | '30s' | '1m' | 'custom') => void;
    customRefreshSeconds?: number;
    onCustomRefreshSecondsChange?: (seconds: number) => void;
    nextRefreshCountdown?: number | null;
    onManualRefresh?: () => void;
    isRefreshing?: boolean;
}

const CAR_MODELS = [
    'JAC J4', 'JAC S3', 'JAC S5', 'BAC X3PRO', 'KMC T8', 'KMC T9', 'KMC A5',
    'KMC J7', 'KMC X5', 'KMC SR3', 'KMC EAGLE', 'KMC SHADOW', 'KMC SR6'
];

const ITEMS_OPTIONS: { label: string; value: ItemsLimitType }[] = [
    { label: '۲۰۰', value: 200 },
    { label: '۵۰۰', value: 500 },
    { label: '۱,۰۰۰', value: 1000 },
    { label: '۲,۰۰۰', value: 2000 },
    { label: 'همه', value: 'all' },
];

const UserFilterPanel: React.FC<UserFilterPanelProps> = ({ 
    filters, 
    onFilterChange, 
    onClear, 
    references, 
    staffUsers,
    availableProvinces = [],
    availableCities = [],
    availableCrmPersons = [],
    availableLastEditedBys = [],
    isFetching = false,
    totalLoadedCount,
    statusCounts,
    surveyCounts,
    ticketCounts,
    staffCoverageStats,
    isLoadingSurveyData = false,
    isLoadingActivityData = false,
    onOpenAdvanced,
    isLoadingFilterOptions = false,
    onNeedActivityData,
    onNeedMeetingData,
    onNeedSurveyData,
}) => {
    // Local draft filters: changes will not send requests until "جستجو و اعمال فیلتر" or Enter is pressed
    const [draftFilters, setDraftFilters] = useState<UserFilters>(filters);
    // Both Quick Filters and Advanced Filters are collapsed by default for a clean, airy CRM workspace
    const [isQuickFiltersOpen, setIsQuickFiltersOpen] = useState<boolean>(false);
    const [isAdvancedOpen, setIsAdvancedOpen] = useState<boolean>(false);

    // Sync draft filters if parent filters change externally (e.g. on clear or initial load)
    useEffect(() => {
        setDraftFilters(filters);
    }, [filters]);

    // Handle draft field updates
    const handleDraftChange = (field: keyof UserFilters, value: any) => {
        setDraftFilters(prev => ({ ...prev, [field]: value }));
    };

    // Apply filters to trigger parent query
    const handleApply = useCallback(() => {
        onFilterChange(draftFilters);
    }, [draftFilters, onFilterChange]);

    // Enter key submits the search
    const handleKeyDown = (e: React.KeyboardEvent) => {
        if (e.key === 'Enter') {
            e.preventDefault();
            handleApply();
        }
    };

    // Fast toggle for items limit
    const handleItemsLimitChange = (val: ItemsLimitType) => {
        const updated = { ...draftFilters, itemsLimit: val };
        setDraftFilters(updated);
        onFilterChange(updated);
    };

    // Toggle advanced filters and request filter options on demand
    const handleToggleAdvanced = () => {
        setIsAdvancedOpen(prev => {
            const next = !prev;
            if (next && onOpenAdvanced) {
                onOpenAdvanced();
            }
            return next;
        });
    };

    // Activity pill filter toggle
    const toggleActivityFilter = (type: 'no_activity' | 'has_activity') => {
        if (onNeedActivityData) {
            onNeedActivityData();
        }
        const newval: 'all' | 'no_activity' | 'has_activity' = draftFilters.activityFilter === type ? 'all' : type;
        const updated: UserFilters = { ...draftFilters, activityFilter: newval };
        setDraftFilters(updated);
        onFilterChange(updated);
    };

    // Meeting pill filter toggle
    const toggleMeetingFilter = (type: 'has_meeting' | 'no_meeting') => {
        if (onNeedMeetingData) {
            onNeedMeetingData();
        }
        const newval: 'all' | 'has_meeting' | 'no_meeting' = draftFilters.meetingFilter === type ? 'all' : type;
        const updated: UserFilters = { ...draftFilters, meetingFilter: newval };
        setDraftFilters(updated);
        onFilterChange(updated);
    };

    // Survey pill filter toggle
    const toggleSurveyFilter = (mode: SurveyFilterMode) => {
        if (onNeedSurveyData) {
            onNeedSurveyData();
        }
        const nextMode: SurveyFilterMode = draftFilters.surveyFilter === mode && mode !== 'all' ? 'all' : mode;
        const updated: UserFilters = { ...draftFilters, surveyFilter: nextMode };
        setDraftFilters(updated);
        onFilterChange(updated);
    };

    const toggleTicketFilter = (mode: TicketFilterMode) => {
        const nextMode: TicketFilterMode = draftFilters.ticketFilter === mode && mode !== 'all' ? 'all' : mode;
        const updated: UserFilters = { ...draftFilters, ticketFilter: nextMode };
        setDraftFilters(updated);
        onFilterChange(updated);
    };

    const toggleMyLeadsOnly = () => {
        const nextVal = !draftFilters.myLeadsOnly;
        if (nextVal) {
            onNeedActivityData?.();
            onNeedMeetingData?.();
            onNeedSurveyData?.();
        }
        const updated: UserFilters = {
            ...draftFilters,
            myLeadsOnly: nextVal,
            // Automatically hide unanswered calls when switching into "شماره‌های من"
            hideUnanswered: nextVal ? true : draftFilters.hideUnanswered,
            reportCoverageFilter: nextVal ? (draftFilters.reportCoverageFilter || 'all') : 'all',
        };
        setDraftFilters(updated);
        onFilterChange(updated);
    };

    const toggleHideUnanswered = () => {
        const nextVal = !draftFilters.hideUnanswered;
        const updated: UserFilters = { ...draftFilters, hideUnanswered: nextVal };
        setDraftFilters(updated);
        onFilterChange(updated);
    };

    const setReportCoverageFilter = (mode: ReportCoverageFilterMode) => {
        onNeedActivityData?.();
        const nextMode: ReportCoverageFilterMode =
            draftFilters.reportCoverageFilter === mode && mode !== 'all' ? 'all' : mode;
        const updated: UserFilters = { ...draftFilters, reportCoverageFilter: nextMode };
        setDraftFilters(updated);
        onFilterChange(updated);
    };

    // Check if there are unapplied changes in draft
    const hasPendingChanges = useMemo(() => {
        return (
            (draftFilters.query || '') !== (filters.query || '') ||
            draftFilters.carModel !== filters.carModel ||
            draftFilters.reference !== filters.reference ||
            draftFilters.status !== filters.status ||
            Boolean(draftFilters.myLeadsOnly) !== Boolean(filters.myLeadsOnly) ||
            Boolean(draftFilters.hideUnanswered) !== Boolean(filters.hideUnanswered) ||
            (draftFilters.reportCoverageFilter || 'all') !== (filters.reportCoverageFilter || 'all') ||
            (draftFilters.province || '') !== (filters.province || '') ||
            (draftFilters.city || '') !== (filters.city || '') ||
            draftFilters.crmPerson !== filters.crmPerson ||
            draftFilters.lastEditedBy !== filters.lastEditedBy ||
            draftFilters.staffUserId !== filters.staffUserId ||
            draftFilters.activityFilter !== filters.activityFilter ||
            draftFilters.meetingFilter !== filters.meetingFilter ||
            (draftFilters.surveyFilter || 'all') !== (filters.surveyFilter || 'all') ||
            (draftFilters.ticketFilter || 'all') !== (filters.ticketFilter || 'all') ||
            (draftFilters.datePreset || 'all') !== (filters.datePreset || 'all') ||
            (draftFilters.dateFrom || '') !== (filters.dateFrom || '') ||
            (draftFilters.dateTo || '') !== (filters.dateTo || '') ||
            draftFilters.itemsLimit !== filters.itemsLimit
        );
    }, [draftFilters, filters]);

    const activeDateRange = useMemo(
        () => resolveCrmDateRange(filters.datePreset || 'all', filters.dateFrom, filters.dateTo),
        [filters.datePreset, filters.dateFrom, filters.dateTo]
    );

    // Count currently applied filters
    const activeFilterCount = useMemo(() => {
        let count = 0;
        if (filters.query?.trim()) count++;
        if (filters.carModel && filters.carModel !== 'all') count++;
        if (filters.reference && filters.reference !== 'all') count++;
        if (filters.status && filters.status !== 'all') count++;
        if (filters.province && filters.province !== 'all' && filters.province.trim() !== '') count++;
        if (filters.city && filters.city !== 'all' && filters.city.trim() !== '') count++;
        if (filters.crmPerson && filters.crmPerson !== 'all' && filters.crmPerson.trim() !== '') count++;
        if (filters.lastEditedBy && filters.lastEditedBy !== 'all' && filters.lastEditedBy.trim() !== '') count++;
        if (filters.myLeadsOnly) count++;
        if (filters.hideUnanswered) count++;
        if (filters.reportCoverageFilter && filters.reportCoverageFilter !== 'all') count++;
        if (filters.staffUserId && filters.staffUserId !== 'all') count++;
        if (filters.activityFilter && filters.activityFilter !== 'all') count++;
        if (filters.meetingFilter && filters.meetingFilter !== 'all') count++;
        if (filters.surveyFilter && filters.surveyFilter !== 'all') count++;
        if (filters.ticketFilter && filters.ticketFilter !== 'all') count++;
        if (filters.datePreset && filters.datePreset !== 'all') count++;
        return count;
    }, [filters]);

    // Count active filters inside Quick Filters drawer (status, activity, meeting, survey, ticket, date)
    const activeQuickFilterCount = useMemo(() => {
        let count = 0;
        if (filters.status && filters.status !== 'all') count++;
        if (filters.activityFilter && filters.activityFilter !== 'all') count++;
        if (filters.meetingFilter && filters.meetingFilter !== 'all') count++;
        if (filters.surveyFilter && filters.surveyFilter !== 'all') count++;
        if (filters.ticketFilter && filters.ticketFilter !== 'all') count++;
        if (filters.datePreset && filters.datePreset !== 'all') count++;
        return count;
    }, [filters]);

    // Count active filters inside Advanced Filters drawer
    const activeAdvancedFilterCount = useMemo(() => {
        let count = 0;
        if (filters.carModel && filters.carModel !== 'all') count++;
        if (filters.reference && filters.reference !== 'all') count++;
        if (filters.province && filters.province !== 'all' && filters.province.trim() !== '') count++;
        if (filters.city && filters.city !== 'all' && filters.city.trim() !== '') count++;
        if (filters.crmPerson && filters.crmPerson !== 'all' && filters.crmPerson.trim() !== '') count++;
        if (filters.lastEditedBy && filters.lastEditedBy !== 'all' && filters.lastEditedBy.trim() !== '') count++;
        if (filters.staffUserId && filters.staffUserId !== 'all') count++;
        return count;
    }, [filters]);

    const isFiltered = activeFilterCount > 0;

    // Reset all filters
    const handleResetAll = () => {
        const defaultState: UserFilters = {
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
            itemsLimit: filters.itemsLimit || 200
        };
        setDraftFilters(defaultState);
        onClear();
    };

    // Remove single filter tag
    const handleRemoveSingleFilter = (key: keyof UserFilters, defaultValue: any) => {
        const updated = { ...filters, [key]: defaultValue };
        setDraftFilters(updated);
        onFilterChange(updated);
    };

    const handleDatePresetSelect = (preset: CrmDatePreset) => {
        const updated: UserFilters = {
            ...draftFilters,
            datePreset: preset,
            dateFrom: preset === 'custom' ? (draftFilters.dateFrom || '') : '',
            dateTo: preset === 'custom' ? (draftFilters.dateTo || '') : '',
        };
        setDraftFilters(updated);
        onFilterChange(updated);
    };

    const handleCustomDateChange = (field: 'dateFrom' | 'dateTo', val: string) => {
        const updated: UserFilters = {
            ...draftFilters,
            datePreset: 'custom',
            [field]: val,
        };
        setDraftFilters(updated);
        onFilterChange(updated);
    };

    const getStatusChipLabel = (status: UserFilters['status']) => {
        if (status === 'in_progress') return 'در جریان پیگیری';
        return status;
    };

    const selectedStaffName = useMemo(() => {
        if (!filters.staffUserId || filters.staffUserId === 'all') return '';
        const found = staffUsers.find(u => String(u.id) === String(filters.staffUserId));
        return found ? (found.fullName || found.username) : filters.staffUserId;
    }, [filters.staffUserId, staffUsers]);

    return (
        <div className="w-full bg-white dark:bg-slate-800/95 rounded-2xl border border-slate-200/80 dark:border-slate-700/80 shadow-xs p-3 sm:p-4 space-y-3 transition-all">
            
            {/* Row 1: Primary Search Bar, Apply Button & Items Limit */}
            <div className="flex flex-col lg:flex-row gap-2.5 items-stretch lg:items-center justify-between">
                
                {/* Search Input Box */}
                <div className="flex-1 relative">
                    <div className="relative flex items-center">
                        <div className="absolute right-3.5 top-1/2 -translate-y-1/2 pointer-events-none text-slate-400">
                            <Search className="w-4 h-4" />
                        </div>
                        <input
                            id="user-search"
                            name="query"
                            type="text"
                            placeholder="جستجو بر اساس نام، شماره تماس، خودرو، استان، شهر..."
                            className="w-full pr-10 pl-20 h-[42px] text-sm font-medium border border-slate-200 dark:border-slate-600/80 rounded-xl focus:ring-2 focus:ring-sky-500/20 focus:border-sky-500 outline-none transition bg-slate-50/60 focus:bg-white dark:bg-slate-900/50 dark:focus:bg-slate-900 text-slate-800 dark:text-slate-100 placeholder:text-slate-400"
                            value={draftFilters.query || ''}
                            onChange={(e) => handleDraftChange('query', e.target.value)}
                            onKeyDown={handleKeyDown}
                        />

                        {/* Clear & Enter hint */}
                        <div className="absolute left-2.5 top-1/2 -translate-y-1/2 flex items-center gap-1.5">
                            {draftFilters.query ? (
                                <button
                                    type="button"
                                    onClick={() => handleDraftChange('query', '')}
                                    className="text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 p-1 rounded-md transition-colors cursor-pointer"
                                    title="پاک کردن متن"
                                >
                                    <X className="w-3.5 h-3.5" />
                                </button>
                            ) : null}
                            <span className="hidden sm:inline-block px-1.5 py-0.5 text-[10px] font-sans text-slate-400 bg-white dark:bg-slate-700 rounded border border-slate-200 dark:border-slate-600">
                                ↵
                            </span>
                        </div>
                    </div>
                </div>

                {/* Explicit Search & Filter Button */}
                <button
                    type="button"
                    onClick={handleApply}
                    disabled={isFetching}
                    className={`h-[42px] px-4.5 rounded-xl text-xs font-bold transition-all duration-150 flex items-center justify-center gap-2 cursor-pointer select-none shrink-0 ${
                        hasPendingChanges
                            ? 'bg-sky-600 hover:bg-sky-700 text-white shadow-sm shadow-sky-500/20 active:scale-[0.98]'
                            : 'bg-slate-800 hover:bg-slate-900 dark:bg-sky-600 dark:hover:bg-sky-500 text-white active:scale-[0.98]'
                    } ${isFetching ? 'opacity-75 cursor-not-allowed' : ''}`}
                    title="اعمال فیلترها و استعلام از سرور"
                >
                    {isFetching ? (
                        <>
                            <Loader2 className="w-4 h-4 animate-spin text-white" />
                            <span>در حال استعلام...</span>
                        </>
                    ) : (
                        <>
                            <Search className="w-3.5 h-3.5" />
                            <span>جستجو و اعمال</span>
                            {hasPendingChanges && (
                                <span className="w-2 h-2 rounded-full bg-amber-300 animate-ping" />
                            )}
                        </>
                    )}
                </button>

                {/* Items Limit Segmented Selector */}
                <div className="flex items-center justify-between lg:justify-start gap-1.5 bg-slate-100/80 dark:bg-slate-900/60 p-1 rounded-xl border border-slate-200/80 dark:border-slate-700/80 shrink-0">
                    <span className="text-[11px] font-bold text-slate-500 dark:text-slate-400 px-2 flex items-center gap-1">
                        <Layers className="w-3.5 h-3.5 text-slate-400" />
                        <span className="hidden sm:inline">تعداد:</span>
                    </span>
                    <div className="inline-flex rounded-lg bg-white dark:bg-slate-800 p-0.5 border border-slate-200/60 dark:border-slate-700">
                        {ITEMS_OPTIONS.map(opt => (
                            <button
                                key={String(opt.value)}
                                type="button"
                                onClick={() => handleItemsLimitChange(opt.value)}
                                className={`px-2.5 py-1 text-[11px] font-bold rounded-md transition-all cursor-pointer ${
                                    draftFilters.itemsLimit === opt.value
                                        ? 'bg-slate-800 dark:bg-sky-600 text-white shadow-2xs'
                                        : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-700'
                                }`}
                                title={`بارگذاری تا ${opt.label} ردیف`}
                            >
                                {opt.label}
                            </button>
                        ))}
                    </div>
                </div>
            </div>

            {/* Row 2: Clean Filter Controls Strip (Collapsed drawers by default) */}
            <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
                <div className="flex flex-wrap items-center gap-2">
                    {/* Quick Filters Toggle Pill */}
                    <button
                        type="button"
                        onClick={() => setIsQuickFiltersOpen(prev => !prev)}
                        aria-expanded={isQuickFiltersOpen}
                        className={`px-3 py-1.5 rounded-xl text-xs font-bold border transition-all flex items-center gap-2 cursor-pointer ${
                            isQuickFiltersOpen
                                ? 'bg-sky-50 dark:bg-sky-950/50 border-sky-300 dark:border-sky-700 text-sky-700 dark:text-sky-300'
                                : activeQuickFilterCount > 0
                                ? 'bg-sky-50/70 dark:bg-sky-950/30 border-sky-200 dark:border-sky-800 text-sky-700 dark:text-sky-300 hover:bg-sky-100/70'
                                : 'bg-slate-50 dark:bg-slate-800 border-slate-200/90 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700/80'
                        }`}
                    >
                        <Sparkles className={`w-3.5 h-3.5 ${isQuickFiltersOpen || activeQuickFilterCount > 0 ? 'text-sky-600 dark:text-sky-400' : 'text-amber-500'}`} />
                        <span>فیلترهای سریع</span>
                        {activeQuickFilterCount > 0 && (
                            <span className="min-w-[18px] h-[18px] px-1 rounded-full text-[10px] font-black bg-sky-600 text-white flex items-center justify-center tabular-nums">
                                {activeQuickFilterCount.toLocaleString('fa-IR')}
                            </span>
                        )}
                        {isQuickFiltersOpen ? (
                            <ChevronUp className="w-3.5 h-3.5 opacity-70" />
                        ) : (
                            <ChevronDown className="w-3.5 h-3.5 opacity-70" />
                        )}
                    </button>

                    {/* Advanced Filters Toggle Pill */}
                    <button
                        type="button"
                        onClick={handleToggleAdvanced}
                        aria-expanded={isAdvancedOpen}
                        onMouseEnter={() => {
                            if (!isAdvancedOpen && onOpenAdvanced) {
                                onOpenAdvanced();
                            }
                        }}
                        className={`px-3 py-1.5 rounded-xl text-xs font-bold border transition-all flex items-center gap-2 cursor-pointer ${
                            isAdvancedOpen
                                ? 'bg-indigo-50 dark:bg-indigo-950/50 border-indigo-300 dark:border-indigo-700 text-indigo-700 dark:text-indigo-300'
                                : activeAdvancedFilterCount > 0
                                ? 'bg-indigo-50/70 dark:bg-indigo-950/30 border-indigo-200 dark:border-indigo-800 text-indigo-700 dark:text-indigo-300 hover:bg-indigo-100/70'
                                : 'bg-slate-50 dark:bg-slate-800 border-slate-200/90 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700/80'
                        }`}
                        title={isAdvancedOpen ? 'بستن فیلترهای پیشرفته' : 'نمایش فیلترهای پیشرفته'}
                    >
                        <SlidersHorizontal className="w-3.5 h-3.5 opacity-80" />
                        <span>فیلترهای پیشرفته</span>
                        {isLoadingFilterOptions && (
                            <Loader2 className="w-3 h-3 animate-spin text-indigo-500" />
                        )}
                        {activeAdvancedFilterCount > 0 && (
                            <span className="min-w-[18px] h-[18px] px-1 rounded-full text-[10px] font-black bg-indigo-600 text-white flex items-center justify-center tabular-nums">
                                {activeAdvancedFilterCount.toLocaleString('fa-IR')}
                            </span>
                        )}
                        {isAdvancedOpen ? (
                            <ChevronUp className="w-3.5 h-3.5 opacity-70" />
                        ) : (
                            <ChevronDown className="w-3.5 h-3.5 opacity-70" />
                        )}
                    </button>

                    {/* Always-visible 1-Click Surveyed Customers Filter Pill */}
                    <button
                        type="button"
                        onClick={() => toggleSurveyFilter('has_survey')}
                        className={`px-3 py-1.5 rounded-xl text-xs font-bold border transition-all flex items-center gap-2 cursor-pointer ${
                            filters.surveyFilter && filters.surveyFilter !== 'all' && filters.surveyFilter !== 'no_survey'
                                ? 'bg-teal-600 border-teal-600 text-white shadow-xs'
                                : 'bg-teal-50/70 dark:bg-teal-950/30 border-teal-200/90 dark:border-teal-800/80 text-teal-800 dark:text-teal-200 hover:bg-teal-100/80 dark:hover:bg-teal-900/40'
                        }`}
                        title="نمایش سریع مشتریانی که نظرسنجی برایشان ثبت شده است"
                    >
                        {isLoadingSurveyData ? (
                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                            <ClipboardCheck className="w-3.5 h-3.5" />
                        )}
                        <span>دارای نظرسنجی</span>
                        {surveyCounts && (
                            <span className={`min-w-[20px] h-[18px] px-1.5 rounded-full text-[10px] font-mono font-black flex items-center justify-center tabular-nums ${
                                filters.surveyFilter && filters.surveyFilter !== 'all' && filters.surveyFilter !== 'no_survey'
                                    ? 'bg-white/25 text-white'
                                    : 'bg-teal-600/15 dark:bg-teal-400/20 text-teal-800 dark:text-teal-200'
                            }`}>
                                {surveyCounts.withSurvey.toLocaleString('fa-IR')}
                            </span>
                        )}
                        {filters.surveyFilter === 'has_survey' && <Check className="w-3 h-3" />}
                    </button>

                    {/* 1-Click My Personal Numbers Filter */}
                    <button
                        type="button"
                        onClick={toggleMyLeadsOnly}
                        className={`px-3 py-1.5 rounded-xl text-xs font-bold border transition-all flex items-center gap-2 cursor-pointer ${
                            filters.myLeadsOnly
                                ? 'bg-sky-600 border-sky-600 text-white shadow-xs'
                                : 'bg-sky-50/70 dark:bg-sky-950/30 border-sky-200/90 dark:border-sky-800/80 text-sky-800 dark:text-sky-200 hover:bg-sky-100/80 dark:hover:bg-sky-900/40'
                        }`}
                        title="فقط شماره‌هایی که روی آن‌ها فعالیت داشته‌اید، پاسخ داده‌اید، گزارش ثبت کرده‌اید یا در نظرسنجی نقش داشته‌اید"
                    >
                        {isLoadingActivityData && filters.myLeadsOnly ? (
                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                            <UserCheck className="w-3.5 h-3.5" />
                        )}
                        <span>شماره‌های من</span>
                        {filters.myLeadsOnly && staffCoverageStats && (
                            <span className="min-w-[20px] h-[18px] px-1.5 rounded-full text-[10px] font-mono font-black flex items-center justify-center tabular-nums bg-white/25 text-white">
                                {staffCoverageStats.totalNumbers.toLocaleString('fa-IR')}
                            </span>
                        )}
                        {filters.myLeadsOnly && <Check className="w-3 h-3" />}
                    </button>

                    {/* 1-Click Hide Unanswered Calls Filter */}
                    <button
                        type="button"
                        onClick={toggleHideUnanswered}
                        className={`px-3 py-1.5 rounded-xl text-xs font-bold border transition-all flex items-center gap-2 cursor-pointer ${
                            filters.hideUnanswered
                                ? 'bg-slate-800 dark:bg-slate-200 border-slate-800 dark:border-slate-200 text-white dark:text-slate-900 shadow-xs'
                                : 'bg-white dark:bg-slate-800 border-slate-200/90 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100/80 dark:hover:bg-slate-700/80'
                        }`}
                        title="مخفی‌سازی شماره‌ها و تماس‌های بی‌پاسخ"
                    >
                        <PhoneOff className="w-3.5 h-3.5" />
                        <span>حذف بی‌پاسخ‌ها</span>
                        {filters.hideUnanswered && <Check className="w-3 h-3" />}
                    </button>

                    {hasPendingChanges && (
                        <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-xl text-[11px] font-bold bg-amber-50 text-amber-700 dark:bg-amber-950/50 dark:text-amber-300 border border-amber-200/80 dark:border-amber-800/60">
                            <span className="w-1.5 h-1.5 rounded-full bg-amber-500 animate-pulse" />
                            تغییرات آماده اعمال
                        </span>
                    )}
                </div>

                {/* Right-end metadata & clear action */}
                <div className="flex items-center gap-2">
                    {totalLoadedCount !== undefined && (
                        <div className="hidden sm:flex items-center gap-1.5 px-2.5 py-1 rounded-xl bg-slate-50 dark:bg-slate-900/50 text-slate-500 dark:text-slate-400 text-[11px] font-semibold border border-slate-200/70 dark:border-slate-700/70">
                            <span>نمایش</span>
                            <span className="font-mono font-bold text-slate-800 dark:text-slate-200 tabular-nums">
                                {totalLoadedCount.toLocaleString('fa-IR')}
                            </span>
                            <span>ردیف</span>
                        </div>
                    )}

                    {isFiltered && (
                        <button
                            type="button"
                            onClick={handleResetAll}
                            className="px-2.5 py-1.5 rounded-xl text-xs font-bold text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 transition-colors flex items-center gap-1.5 cursor-pointer"
                            title="پاکسازی تمام فیلترها و بازنشانی"
                        >
                            <RotateCcw className="w-3.5 h-3.5" />
                            <span>پاکسازی</span>
                        </button>
                    )}
                </div>
            </div>

            {/* Staff Personal Activity & Call Report Coverage Bar */}
            {staffCoverageStats && (filters.myLeadsOnly || (filters.staffUserId && filters.staffUserId !== 'all') || (filters.reportCoverageFilter && filters.reportCoverageFilter !== 'all')) && (
                <div className="rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50/80 dark:bg-slate-900/50 px-3.5 py-2.5 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
                    <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-xs">
                        <div className="flex items-center gap-1.5 font-extrabold text-slate-800 dark:text-slate-100">
                            <PhoneCall className="w-4 h-4 text-sky-600 dark:text-sky-400" />
                            <span>پوشش گزارش تماس: {staffCoverageStats.targetLabel}</span>
                        </div>
                        <div className="flex items-center gap-1.5 text-slate-600 dark:text-slate-300">
                            <span>شماره‌ها:</span>
                            <span className="font-mono font-bold text-slate-900 dark:text-white tabular-nums">
                                {staffCoverageStats.totalNumbers.toLocaleString('fa-IR')}
                            </span>
                        </div>
                        <div className="flex items-center gap-1.5 text-emerald-700 dark:text-emerald-300">
                            <span>دارای گزارش:</span>
                            <span className="font-mono font-bold tabular-nums">
                                {staffCoverageStats.reportedCount.toLocaleString('fa-IR')}
                            </span>
                        </div>
                        <div className="flex items-center gap-1.5 text-amber-700 dark:text-amber-300">
                            <span>بدون گزارش:</span>
                            <span className="font-mono font-bold tabular-nums">
                                {staffCoverageStats.unreportedCount.toLocaleString('fa-IR')}
                            </span>
                        </div>
                        {staffCoverageStats.totalAnsweredCalls > 0 && (
                            <div className="flex items-center gap-1.5 text-sky-700 dark:text-sky-300">
                                <span>تماس‌های پاسخ‌داده‌شده:</span>
                                <span className="font-mono font-bold tabular-nums">
                                    {staffCoverageStats.reportedAnsweredCalls.toLocaleString('fa-IR')} از {staffCoverageStats.totalAnsweredCalls.toLocaleString('fa-IR')}
                                </span>
                            </div>
                        )}
                        <div className="flex items-center gap-2">
                            <div className="w-20 h-1.5 rounded-full bg-slate-200 dark:bg-slate-700 overflow-hidden">
                                <div
                                    className="h-full bg-emerald-500 rounded-full transition-all duration-300"
                                    style={{ width: `${Math.min(100, Math.max(0, staffCoverageStats.coveragePercent))}%` }}
                                />
                            </div>
                            <span className="font-mono font-bold text-slate-800 dark:text-slate-100 tabular-nums">
                                {staffCoverageStats.coveragePercent.toLocaleString('fa-IR')}%
                            </span>
                        </div>
                        {filters.hideUnanswered && staffCoverageStats.hiddenUnansweredCount > 0 && (
                            <span className="text-[11px] text-slate-500 dark:text-slate-400">
                                ({staffCoverageStats.hiddenUnansweredCount.toLocaleString('fa-IR')} بی‌پاسخ مخفی شد)
                            </span>
                        )}
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                        {([
                            { id: 'all' as ReportCoverageFilterMode, label: 'همه شماره‌ها', count: staffCoverageStats.totalNumbers, activeCls: 'bg-slate-800 dark:bg-sky-600 text-white border-slate-800 dark:border-sky-600' },
                            { id: 'reported' as ReportCoverageFilterMode, label: 'گزارش ثبت‌شده', count: staffCoverageStats.reportedCount, activeCls: 'bg-emerald-600 text-white border-emerald-600' },
                            { id: 'unreported' as ReportCoverageFilterMode, label: 'بدون گزارش', count: staffCoverageStats.unreportedCount, activeCls: 'bg-amber-600 text-white border-amber-600' },
                        ]).map((item) => {
                            const isActive = (filters.reportCoverageFilter || 'all') === item.id;
                            return (
                                <button
                                    key={item.id}
                                    type="button"
                                    onClick={() => setReportCoverageFilter(item.id)}
                                    className={`px-2.5 py-1 rounded-lg text-[11px] font-bold border transition-all flex items-center gap-1.5 cursor-pointer ${
                                        isActive
                                            ? item.activeCls
                                            : 'bg-white dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700'
                                    }`}
                                >
                                    <span>{item.label}</span>
                                    <span className={`font-mono text-[10px] tabular-nums ${isActive ? 'text-white/90' : 'text-slate-500 dark:text-slate-400'}`}>
                                        {item.count.toLocaleString('fa-IR')}
                                    </span>
                                </button>
                            );
                        })}
                    </div>
                </div>
            )}

            {/* Collapsible Quick Filters Drawer (Closed by Default, Clean & Calm Grouping) */}
            {isQuickFiltersOpen && (
                <div className="rounded-2xl bg-slate-50/75 dark:bg-slate-900/45 border border-slate-200/80 dark:border-slate-700/70 p-3.5 sm:p-4 space-y-4 animate-fadeIn">
                    
                    {/* Group 1: Lead Status */}
                    <div className="space-y-2">
                        <div className="flex items-center justify-between">
                            <span className="text-[11px] font-bold text-slate-500 dark:text-slate-400">
                                وضعیت سرنخ
                            </span>
                        </div>
                        <div className="flex flex-wrap items-center gap-1.5">
                            {[
                                {
                                    id: 'all',
                                    label: 'همه سرنخ‌ها',
                                    count: statusCounts?.all,
                                    dotClass: 'bg-slate-400',
                                    activeClass: 'bg-slate-900 dark:bg-sky-600 text-white border-slate-900 dark:border-sky-600 shadow-xs',
                                },
                                {
                                    id: LeadStatus.NEW,
                                    label: 'جدید (دست‌نخورده)',
                                    count: statusCounts?.new,
                                    dotClass: 'bg-blue-500',
                                    activeClass: 'bg-blue-600 text-white border-blue-600 shadow-xs',
                                },
                                {
                                    id: 'in_progress',
                                    label: 'در جریان پیگیری',
                                    count: statusCounts?.inProgress,
                                    dotClass: 'bg-indigo-500',
                                    activeClass: 'bg-indigo-600 text-white border-indigo-600 shadow-xs',
                                },
                                {
                                    id: LeadStatus.NO_ANSWER,
                                    label: 'پاسخ نداد',
                                    count: statusCounts?.noAnswer,
                                    dotClass: 'bg-amber-500',
                                    activeClass: 'bg-amber-500 text-white border-amber-500 shadow-xs',
                                },
                                {
                                    id: LeadStatus.WON,
                                    label: 'خرید موفق',
                                    count: statusCounts?.won,
                                    dotClass: 'bg-emerald-500',
                                    activeClass: 'bg-emerald-600 text-white border-emerald-600 shadow-xs',
                                },
                                {
                                    id: LeadStatus.LOST,
                                    label: 'ناموفق',
                                    count: statusCounts?.lost,
                                    dotClass: 'bg-rose-500',
                                    activeClass: 'bg-rose-600 text-white border-rose-600 shadow-xs',
                                },
                            ].map(item => {
                                const isActive = draftFilters.status === item.id;
                                return (
                                    <button
                                        key={item.id}
                                        type="button"
                                        onClick={() => {
                                            const updated = { ...draftFilters, status: item.id as any };
                                            setDraftFilters(updated);
                                            onFilterChange(updated);
                                        }}
                                        className={`px-3 py-1.5 rounded-xl text-xs font-bold border transition-all duration-150 flex items-center gap-2 cursor-pointer active:scale-[0.98] ${
                                            isActive
                                                ? item.activeClass
                                                : 'bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 border-slate-200/90 dark:border-slate-700 hover:bg-slate-100/70 dark:hover:bg-slate-700/80'
                                        }`}
                                    >
                                        <span className={`w-2 h-2 rounded-full shrink-0 ${isActive ? 'bg-white/90' : item.dotClass}`} />
                                        <span>{item.label}</span>
                                        {item.count !== undefined && (
                                            <span className={`px-1.5 py-0.5 rounded-md text-[10px] font-mono font-bold tabular-nums ${
                                                isActive
                                                    ? 'bg-white/20 text-white'
                                                    : 'bg-slate-100 dark:bg-slate-700 text-slate-600 dark:text-slate-300'
                                            }`}>
                                                {item.count.toLocaleString('fa-IR')}
                                            </span>
                                        )}
                                    </button>
                                );
                            })}
                        </div>
                    </div>

                    {/* Group 2 & 3: Activity/Meetings + Date Range in a balanced layout */}
                    <div className="grid grid-cols-1 xl:grid-cols-2 gap-4 pt-3 border-t border-slate-200/75 dark:border-slate-700/75">
                        
                        {/* Activity & Meeting Filters */}
                        <div className="space-y-2">
                            <span className="block text-[11px] font-bold text-slate-500 dark:text-slate-400">
                                گزارش تماس و ملاقات حضوری
                            </span>
                            <div className="flex flex-wrap items-center gap-1.5">
                                <button
                                    type="button"
                                    onClick={() => toggleActivityFilter('no_activity')}
                                    className={`px-3 py-1.5 rounded-xl text-xs font-bold border transition-all flex items-center gap-1.5 cursor-pointer ${
                                        draftFilters.activityFilter === 'no_activity'
                                            ? 'bg-amber-500 border-amber-500 text-white shadow-xs'
                                            : 'bg-white dark:bg-slate-800 border-slate-200/90 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100/70 dark:hover:bg-slate-700/80'
                                    }`}
                                    title="نمایش سرنخ‌های بدون ثبت گزارش تماس یا فعالیت"
                                >
                                    <AlertTriangle className={`w-3.5 h-3.5 ${draftFilters.activityFilter === 'no_activity' ? 'text-white' : 'text-amber-500'}`} />
                                    <span>بدون گزارش تماس</span>
                                    {draftFilters.activityFilter === 'no_activity' && <Check className="w-3 h-3" />}
                                </button>

                                <button
                                    type="button"
                                    onClick={() => toggleActivityFilter('has_activity')}
                                    className={`px-3 py-1.5 rounded-xl text-xs font-bold border transition-all flex items-center gap-1.5 cursor-pointer ${
                                        draftFilters.activityFilter === 'has_activity'
                                            ? 'bg-emerald-600 border-emerald-600 text-white shadow-xs'
                                            : 'bg-white dark:bg-slate-800 border-slate-200/90 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100/70 dark:hover:bg-slate-700/80'
                                    }`}
                                    title="نمایش سرنخ‌های دارای گزارش فعالیت"
                                >
                                    <FileText className={`w-3.5 h-3.5 ${draftFilters.activityFilter === 'has_activity' ? 'text-white' : 'text-emerald-500'}`} />
                                    <span>دارای گزارش تماس</span>
                                    {draftFilters.activityFilter === 'has_activity' && <Check className="w-3 h-3" />}
                                </button>

                                <button
                                    type="button"
                                    onClick={() => toggleMeetingFilter('has_meeting')}
                                    className={`px-3 py-1.5 rounded-xl text-xs font-bold border transition-all flex items-center gap-1.5 cursor-pointer ${
                                        draftFilters.meetingFilter === 'has_meeting'
                                            ? 'bg-purple-600 border-purple-600 text-white shadow-xs'
                                            : 'bg-white dark:bg-slate-800 border-slate-200/90 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100/70 dark:hover:bg-slate-700/80'
                                    }`}
                                    title="نمایش سرنخ‌های دارای جلسه یا ملاقات حضوری"
                                >
                                    <CalendarCheck className={`w-3.5 h-3.5 ${draftFilters.meetingFilter === 'has_meeting' ? 'text-white' : 'text-purple-500'}`} />
                                    <span>دارای ملاقات حضوری</span>
                                    {draftFilters.meetingFilter === 'has_meeting' && <Check className="w-3 h-3" />}
                                </button>

                                <button
                                    type="button"
                                    onClick={() => toggleMeetingFilter('no_meeting')}
                                    className={`px-3 py-1.5 rounded-xl text-xs font-bold border transition-all flex items-center gap-1.5 cursor-pointer ${
                                        draftFilters.meetingFilter === 'no_meeting'
                                            ? 'bg-rose-600 border-rose-600 text-white shadow-xs'
                                            : 'bg-white dark:bg-slate-800 border-slate-200/90 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100/70 dark:hover:bg-slate-700/80'
                                    }`}
                                    title="نمایش سرنخ‌های بدون ملاقات حضوری"
                                >
                                    <CalendarX2 className={`w-3.5 h-3.5 ${draftFilters.meetingFilter === 'no_meeting' ? 'text-white' : 'text-rose-500'}`} />
                                    <span>بدون ملاقات حضوری</span>
                                    {draftFilters.meetingFilter === 'no_meeting' && <Check className="w-3 h-3" />}
                                </button>
                            </div>

                            {/* Customer Survey Filter Group */}
                            <div className="pt-2 border-t border-slate-200/60 dark:border-slate-700/60 space-y-1.5">
                                <span className="flex items-center gap-1.5 text-[11px] font-bold text-slate-500 dark:text-slate-400">
                                    <ClipboardCheck className="w-3.5 h-3.5 text-teal-600" />
                                    <span>وضعیت نظرسنجی مشتریان</span>
                                    {isLoadingSurveyData && <Loader2 className="w-3 h-3 animate-spin text-teal-500" />}
                                </span>
                                <div className="flex flex-wrap items-center gap-1.5">
                                    {[
                                        { id: 'all' as SurveyFilterMode, label: 'همه', count: surveyCounts?.totalUsers, activeCls: 'bg-slate-800 text-white border-slate-800' },
                                        { id: 'has_survey' as SurveyFilterMode, label: 'دارای نظرسنجی', count: surveyCounts?.withSurvey, activeCls: 'bg-teal-600 text-white border-teal-600' },
                                        { id: 'delivery_survey' as SurveyFilterMode, label: 'نظرسنجی تحویل (CSI)', count: surveyCounts?.withDeliverySurvey, activeCls: 'bg-emerald-600 text-white border-emerald-600' },
                                        { id: 'reg_survey' as SurveyFilterMode, label: 'نظرسنجی خرید / ثبت‌نام', count: surveyCounts?.withRegistrationSurvey, activeCls: 'bg-indigo-600 text-white border-indigo-600' },
                                        { id: 'no_survey' as SurveyFilterMode, label: 'بدون نظرسنجی', count: surveyCounts?.withoutSurvey, activeCls: 'bg-slate-600 text-white border-slate-600' },
                                    ].map(item => {
                                        const isActive = (draftFilters.surveyFilter || 'all') === item.id;
                                        return (
                                            <button
                                                key={item.id}
                                                type="button"
                                                onClick={() => toggleSurveyFilter(item.id)}
                                                className={`px-2.5 py-1.5 rounded-xl text-xs font-bold border transition-all flex items-center gap-1.5 cursor-pointer ${
                                                    isActive
                                                        ? `${item.activeCls} shadow-xs`
                                                        : 'bg-white dark:bg-slate-800 border-slate-200/90 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100/70 dark:hover:bg-slate-700/80'
                                                }`}
                                            >
                                                <span>{item.label}</span>
                                                {item.count !== undefined && (
                                                    <span className={`px-1.5 py-0.5 rounded-md text-[10px] font-mono font-bold tabular-nums ${
                                                        isActive
                                                            ? 'bg-white/20 text-white'
                                                            : 'bg-slate-100 dark:bg-slate-700 text-slate-600 dark:text-slate-300'
                                                    }`}>
                                                        {item.count.toLocaleString('fa-IR')}
                                                    </span>
                                                )}
                                            </button>
                                        );
                                    })}
                                </div>
                            </div>

                            {/* Requests, Complaints & SLA Filter Group */}
                            <div className="pt-2 border-t border-slate-200/60 dark:border-slate-700/60 space-y-1.5">
                                <span className="flex items-center gap-1.5 text-[11px] font-bold text-slate-500 dark:text-slate-400">
                                    <MessageSquareWarning className="w-3.5 h-3.5 text-amber-600" />
                                    <span>درخواست‌ها و شکایات مشتری (SLA)</span>
                                </span>
                                <div className="flex flex-wrap items-center gap-1.5">
                                    {[
                                        { id: 'all' as TicketFilterMode, label: 'همه', count: undefined, activeCls: 'bg-slate-800 text-white border-slate-800' },
                                        { id: 'has_open_ticket' as TicketFilterMode, label: 'دارای درخواست/شکایت باز', count: ticketCounts?.totalOpen, activeCls: 'bg-amber-600 text-white border-amber-600' },
                                        { id: 'overdue_ticket' as TicketFilterMode, label: 'تأخیر در مهلت پاسخ', count: ticketCounts?.overdue, activeCls: 'bg-rose-600 text-white border-rose-600' },
                                    ].map(item => {
                                        const isActive = (draftFilters.ticketFilter || 'all') === item.id;
                                        return (
                                            <button
                                                key={item.id}
                                                type="button"
                                                onClick={() => toggleTicketFilter(item.id)}
                                                className={`px-2.5 py-1.5 rounded-xl text-xs font-bold border transition-all flex items-center gap-1.5 cursor-pointer ${
                                                    isActive
                                                        ? `${item.activeCls} shadow-xs`
                                                        : 'bg-white dark:bg-slate-800 border-slate-200/90 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100/70 dark:hover:bg-slate-700/80'
                                                }`}
                                            >
                                                <span>{item.label}</span>
                                                {item.count !== undefined && item.count > 0 && (
                                                    <span className={`px-1.5 py-0.5 rounded-md text-[10px] font-mono font-bold tabular-nums ${
                                                        isActive
                                                            ? 'bg-white/20 text-white'
                                                            : 'bg-slate-100 dark:bg-slate-700 text-slate-600 dark:text-slate-300'
                                                    }`}>
                                                        {item.count.toLocaleString('fa-IR')}
                                                    </span>
                                                )}
                                            </button>
                                        );
                                    })}
                                </div>
                            </div>
                        </div>

                        {/* Date & Call Time Range Filter */}
                        <div className="space-y-2">
                            <div className="flex flex-wrap items-center justify-between gap-2">
                                <span className="inline-flex items-center gap-1.5 text-[11px] font-bold text-slate-500 dark:text-slate-400">
                                    <Calendar className="w-3.5 h-3.5 text-sky-500" />
                                    <span>بازه زمانی (سرنخ‌ها و VoIP)</span>
                                </span>
                                {activeDateRange?.label && (
                                    <span className="inline-flex items-center px-2 py-0.5 rounded-lg bg-sky-50 dark:bg-sky-950/60 text-sky-700 dark:text-sky-300 border border-sky-200/80 dark:border-sky-800 text-[10px] font-bold">
                                        {activeDateRange.label}
                                    </span>
                                )}
                            </div>

                            <div className="flex flex-wrap items-center gap-1.5">
                                {([
                                    { id: 'all', label: 'همه زمان‌ها' },
                                    { id: 'today', label: 'امروز' },
                                    { id: 'yesterday', label: 'دیروز' },
                                    { id: 'last_7_days', label: 'هفته اخیر' },
                                    { id: 'last_30_days', label: 'ماه اخیر' },
                                    { id: 'custom', label: 'بازه دلخواه' },
                                ] as { id: CrmDatePreset; label: string }[]).map((preset) => {
                                    const isActive = (draftFilters.datePreset || 'all') === preset.id;
                                    return (
                                        <button
                                            key={preset.id}
                                            type="button"
                                            onClick={() => handleDatePresetSelect(preset.id)}
                                            className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-all border cursor-pointer ${
                                                isActive
                                                    ? 'bg-sky-600 text-white border-sky-600 shadow-xs'
                                                    : 'bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 border-slate-200/90 dark:border-slate-700 hover:bg-slate-100/70 dark:hover:bg-slate-700/80'
                                            }`}
                                        >
                                            {preset.label}
                                        </button>
                                    );
                                })}
                            </div>
                        </div>
                    </div>

                    {/* Custom Jalali Date Picker Row (shown only when custom preset is active) */}
                    {draftFilters.datePreset === 'custom' && (
                        <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-2.5 pt-3 border-t border-slate-200/75 dark:border-slate-700/75 items-end">
                            <div>
                                <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-300 mb-1">
                                    از تاریخ:
                                </label>
                                <PersianDatePicker
                                    value={draftFilters.dateFrom || ''}
                                    onChange={(val) => handleCustomDateChange('dateFrom', val)}
                                    placeholder="انتخاب تاریخ شروع"
                                />
                            </div>
                            <div>
                                <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-300 mb-1">
                                    تا تاریخ:
                                </label>
                                <PersianDatePicker
                                    value={draftFilters.dateTo || ''}
                                    onChange={(val) => handleCustomDateChange('dateTo', val)}
                                    placeholder="انتخاب تاریخ پایان"
                                />
                            </div>
                            {(draftFilters.dateFrom || draftFilters.dateTo) && (
                                <button
                                    type="button"
                                    onClick={() => handleDatePresetSelect('all')}
                                    className="px-3 py-2 rounded-xl text-xs font-bold bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 transition w-fit cursor-pointer"
                                >
                                    پاک کردن بازه تاریخ
                                </button>
                            )}
                        </div>
                    )}
                </div>
            )}

            {/* Collapsible Advanced Filters Drawer (Closed by default) */}
            {isAdvancedOpen && (
                <div className="rounded-2xl bg-slate-50/75 dark:bg-slate-900/45 border border-slate-200/80 dark:border-slate-700/70 p-3.5 space-y-2.5 animate-fadeIn">
                    <span className="block text-[11px] font-bold text-slate-500 dark:text-slate-400">
                        فیلترهای تخصصی و جغرافیایی
                    </span>
                    <div className="flex flex-wrap items-center gap-2">
                        
                        {/* 1. Car Model Pill Filter */}
                        <div className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold border transition-all ${
                            draftFilters.carModel && draftFilters.carModel !== 'all'
                                ? 'bg-sky-50 dark:bg-sky-950/40 border-sky-300 text-sky-800 dark:text-sky-200'
                                : 'bg-white dark:bg-slate-800 border-slate-200/90 dark:border-slate-700 text-slate-700 dark:text-slate-200'
                        }`}>
                            <Car className="w-3.5 h-3.5 text-sky-500 shrink-0" />
                            <span className="text-[11px] text-slate-400 font-normal">خودرو:</span>
                            <select
                                id="car-model-filter"
                                name="carModel"
                                className="bg-transparent text-xs font-bold text-slate-800 dark:text-slate-100 outline-none cursor-pointer pr-1"
                                value={draftFilters.carModel}
                                onChange={(e) => handleDraftChange('carModel', e.target.value)}
                                onKeyDown={handleKeyDown}
                            >
                                <option value="all" className="dark:bg-slate-800">همه مدل‌ها</option>
                                {CAR_MODELS.map(model => (
                                    <option key={model} value={model} className="dark:bg-slate-800">{model}</option>
                                ))}
                            </select>
                            {draftFilters.carModel && draftFilters.carModel !== 'all' && (
                                <button
                                    type="button"
                                    onClick={() => handleDraftChange('carModel', 'all')}
                                    className="p-0.5 text-slate-400 hover:text-rose-500 cursor-pointer"
                                >
                                    <X className="w-3 h-3" />
                                </button>
                            )}
                        </div>

                        {/* 2. Lead Status Pill Filter (Full Enum) */}
                        <div className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold border transition-all ${
                            draftFilters.status && draftFilters.status !== 'all'
                                ? 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-300 text-emerald-800 dark:text-emerald-200'
                                : 'bg-white dark:bg-slate-800 border-slate-200/90 dark:border-slate-700 text-slate-700 dark:text-slate-200'
                        }`}>
                            <span className="w-2 h-2 rounded-full bg-emerald-500 shrink-0" />
                            <span className="text-[11px] text-slate-400 font-normal">وضعیت دقیق:</span>
                            <select
                                id="status-filter"
                                name="status"
                                className="bg-transparent text-xs font-bold text-slate-800 dark:text-slate-100 outline-none cursor-pointer pr-1"
                                value={draftFilters.status}
                                onChange={(e) => handleDraftChange('status', e.target.value)}
                                onKeyDown={handleKeyDown}
                            >
                                <option value="all" className="dark:bg-slate-800">همه وضعیت‌ها</option>
                                {Object.values(LeadStatus).map(status => (
                                    <option key={status} value={status} className="dark:bg-slate-800">{status}</option>
                                ))}
                            </select>
                            {draftFilters.status && draftFilters.status !== 'all' && (
                                <button
                                    type="button"
                                    onClick={() => handleDraftChange('status', 'all')}
                                    className="p-0.5 text-slate-400 hover:text-rose-500 cursor-pointer"
                                >
                                    <X className="w-3 h-3" />
                                </button>
                            )}
                        </div>

                        {/* 3. Reference Pill Filter */}
                        <div className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold border transition-all ${
                            draftFilters.reference && draftFilters.reference !== 'all'
                                ? 'bg-indigo-50 dark:bg-indigo-950/40 border-indigo-300 text-indigo-800 dark:text-indigo-200'
                                : 'bg-white dark:bg-slate-800 border-slate-200/90 dark:border-slate-700 text-slate-700 dark:text-slate-200'
                        }`}>
                            <Globe className="w-3.5 h-3.5 text-indigo-500 shrink-0" />
                            <span className="text-[11px] text-slate-400 font-normal">مرجع:</span>
                            <select
                                id="reference-filter"
                                name="reference"
                                onFocus={() => onOpenAdvanced?.()}
                                className="bg-transparent text-xs font-bold text-slate-800 dark:text-slate-100 outline-none cursor-pointer pr-1 max-w-[130px] truncate"
                                value={draftFilters.reference}
                                onChange={(e) => handleDraftChange('reference', e.target.value)}
                                onKeyDown={handleKeyDown}
                            >
                                <option value="all" className="dark:bg-slate-800">همه مراجع</option>
                                {isLoadingFilterOptions && references.length === 0 && (
                                    <option disabled value="" className="dark:bg-slate-800">در حال بارگذاری...</option>
                                )}
                                {references.map(ref => (
                                    <option key={ref.reference} value={ref.reference} className="dark:bg-slate-800">{ref.reference}</option>
                                ))}
                            </select>
                            {draftFilters.reference && draftFilters.reference !== 'all' && (
                                <button
                                    type="button"
                                    onClick={() => handleDraftChange('reference', 'all')}
                                    className="p-0.5 text-slate-400 hover:text-rose-500 cursor-pointer"
                                >
                                    <X className="w-3 h-3" />
                                </button>
                            )}
                        </div>

                        {/* 4. CRM Person Pill Filter */}
                        <div className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold border transition-all ${
                            draftFilters.crmPerson && draftFilters.crmPerson !== 'all'
                                ? 'bg-purple-50 dark:bg-purple-950/40 border-purple-300 text-purple-800 dark:text-purple-200'
                                : 'bg-white dark:bg-slate-800 border-slate-200/90 dark:border-slate-700 text-slate-700 dark:text-slate-200'
                        }`}>
                            <UserCheck className="w-3.5 h-3.5 text-purple-500 shrink-0" />
                            <span className="text-[11px] text-slate-400 font-normal">مسئول CRM:</span>
                            <select
                                id="crm-person-filter"
                                name="crmPerson"
                                className="bg-transparent text-xs font-bold text-slate-800 dark:text-slate-100 outline-none cursor-pointer pr-1 max-w-[120px] truncate"
                                value={draftFilters.crmPerson || 'all'}
                                onChange={(e) => handleDraftChange('crmPerson', e.target.value)}
                                onKeyDown={handleKeyDown}
                            >
                                <option value="all" className="dark:bg-slate-800">همه مسئولان</option>
                                {availableCrmPersons.map(person => (
                                    <option key={person} value={person} className="dark:bg-slate-800">{person}</option>
                                ))}
                            </select>
                            {draftFilters.crmPerson && draftFilters.crmPerson !== 'all' && (
                                <button
                                    type="button"
                                    onClick={() => handleDraftChange('crmPerson', 'all')}
                                    className="p-0.5 text-slate-400 hover:text-rose-500 cursor-pointer"
                                >
                                    <X className="w-3 h-3" />
                                </button>
                            )}
                        </div>

                        {/* 5. Last Edited By Pill Filter */}
                        <div className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold border transition-all ${
                            draftFilters.lastEditedBy && draftFilters.lastEditedBy !== 'all'
                                ? 'bg-amber-50 dark:bg-amber-950/40 border-amber-300 text-amber-800 dark:text-amber-200'
                                : 'bg-white dark:bg-slate-800 border-slate-200/90 dark:border-slate-700 text-slate-700 dark:text-slate-200'
                        }`}>
                            <PenLine className="w-3.5 h-3.5 text-amber-500 shrink-0" />
                            <span className="text-[11px] text-slate-400 font-normal">آخرین ویرایش:</span>
                            <select
                                id="last-edited-by-filter"
                                name="lastEditedBy"
                                className="bg-transparent text-xs font-bold text-slate-800 dark:text-slate-100 outline-none cursor-pointer pr-1 max-w-[120px] truncate"
                                value={draftFilters.lastEditedBy || 'all'}
                                onChange={(e) => handleDraftChange('lastEditedBy', e.target.value)}
                                onKeyDown={handleKeyDown}
                            >
                                <option value="all" className="dark:bg-slate-800">همه ویرایش‌کنندگان</option>
                                {availableLastEditedBys.map(editor => (
                                    <option key={editor} value={editor} className="dark:bg-slate-800">{editor}</option>
                                ))}
                            </select>
                            {draftFilters.lastEditedBy && draftFilters.lastEditedBy !== 'all' && (
                                <button
                                    type="button"
                                    onClick={() => handleDraftChange('lastEditedBy', 'all')}
                                    className="p-0.5 text-slate-400 hover:text-rose-500 cursor-pointer"
                                >
                                    <X className="w-3 h-3" />
                                </button>
                            )}
                        </div>

                        {/* 6. Staff User Pill Filter */}
                        <div className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold border transition-all ${
                            draftFilters.staffUserId && draftFilters.staffUserId !== 'all'
                                ? 'bg-cyan-50 dark:bg-cyan-950/40 border-cyan-300 text-cyan-800 dark:text-cyan-200'
                                : 'bg-white dark:bg-slate-800 border-slate-200/90 dark:border-slate-700 text-slate-700 dark:text-slate-200'
                        }`}>
                            <UserIcon className="w-3.5 h-3.5 text-cyan-500 shrink-0" />
                            <span className="text-[11px] text-slate-400 font-normal">کارشناس:</span>
                            <select
                                id="staff-user-filter"
                                name="staffUserId"
                                onFocus={() => onOpenAdvanced?.()}
                                className="bg-transparent text-xs font-bold text-slate-800 dark:text-slate-100 outline-none cursor-pointer pr-1 max-w-[120px] truncate"
                                value={draftFilters.staffUserId || 'all'}
                                onChange={(e) => {
                                    if (e.target.value !== 'all' && onNeedActivityData) {
                                        onNeedActivityData();
                                    }
                                    handleDraftChange('staffUserId', e.target.value);
                                }}
                                onKeyDown={handleKeyDown}
                            >
                                <option value="all" className="dark:bg-slate-800">همه کارشناسان</option>
                                {isLoadingFilterOptions && staffUsers.length === 0 && (
                                    <option disabled value="" className="dark:bg-slate-800">در حال بارگذاری...</option>
                                )}
                                {staffUsers.map(user => (
                                    <option key={user.id} value={user.id} className="dark:bg-slate-800">{user.fullName || user.username}</option>
                                ))}
                            </select>
                            {draftFilters.staffUserId && draftFilters.staffUserId !== 'all' && (
                                <button
                                    type="button"
                                    onClick={() => handleDraftChange('staffUserId', 'all')}
                                    className="p-0.5 text-slate-400 hover:text-rose-500 cursor-pointer"
                                >
                                    <X className="w-3 h-3" />
                                </button>
                            )}
                        </div>

                        {/* 7. Province Pill Filter */}
                        <div className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold border transition-all ${
                            draftFilters.province && draftFilters.province.trim() !== ''
                                ? 'bg-rose-50 dark:bg-rose-950/40 border-rose-300 text-rose-800 dark:text-rose-200'
                                : 'bg-white dark:bg-slate-800 border-slate-200/90 dark:border-slate-700 text-slate-700 dark:text-slate-200'
                        }`}>
                            <MapPin className="w-3.5 h-3.5 text-rose-500 shrink-0" />
                            <span className="text-[11px] text-slate-400 font-normal">استان:</span>
                            <input
                                id="province-filter"
                                name="province"
                                type="text"
                                list="provinces-datalist"
                                placeholder="فارس، تهران..."
                                className="bg-transparent text-xs font-bold text-slate-800 dark:text-slate-100 outline-none w-24 pr-1 placeholder:text-slate-400"
                                value={draftFilters.province || ''}
                                onChange={(e) => handleDraftChange('province', e.target.value)}
                                onKeyDown={handleKeyDown}
                            />
                            {draftFilters.province && (
                                <button
                                    type="button"
                                    onClick={() => handleDraftChange('province', '')}
                                    className="p-0.5 text-slate-400 hover:text-rose-500 cursor-pointer"
                                >
                                    <X className="w-3 h-3" />
                                </button>
                            )}
                            <datalist id="provinces-datalist">
                                {availableProvinces.map(p => (
                                    <option key={p} value={p} />
                                ))}
                            </datalist>
                        </div>

                        {/* 8. City Pill Filter */}
                        <div className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold border transition-all ${
                            draftFilters.city && draftFilters.city.trim() !== ''
                                ? 'bg-blue-50 dark:bg-blue-950/40 border-blue-300 text-blue-800 dark:text-blue-200'
                                : 'bg-white dark:bg-slate-800 border-slate-200/90 dark:border-slate-700 text-slate-700 dark:text-slate-200'
                        }`}>
                            <Building2 className="w-3.5 h-3.5 text-blue-500 shrink-0" />
                            <span className="text-[11px] text-slate-400 font-normal">شهر:</span>
                            <input
                                id="city-filter"
                                name="city"
                                type="text"
                                list="cities-datalist"
                                placeholder="شیراز، کرج..."
                                className="bg-transparent text-xs font-bold text-slate-800 dark:text-slate-100 outline-none w-24 pr-1 placeholder:text-slate-400"
                                value={draftFilters.city || ''}
                                onChange={(e) => handleDraftChange('city', e.target.value)}
                                onKeyDown={handleKeyDown}
                            />
                            {draftFilters.city && (
                                <button
                                    type="button"
                                    onClick={() => handleDraftChange('city', '')}
                                    className="p-0.5 text-slate-400 hover:text-rose-500 cursor-pointer"
                                >
                                    <X className="w-3 h-3" />
                                </button>
                            )}
                            <datalist id="cities-datalist">
                                {availableCities.map(c => (
                                    <option key={c} value={c} />
                                ))}
                            </datalist>
                        </div>
                    </div>
                </div>
            )}

            {/* Active Filters Chips Bar (visible whenever any filter is applied) */}
            {isFiltered && (
                <div className="flex flex-wrap items-center gap-1.5 pt-2.5 border-t border-slate-200/70 dark:border-slate-700/70 text-xs">
                    <span className="text-[11px] font-bold text-slate-400 dark:text-slate-500 ml-1">
                        فیلترهای فعال:
                    </span>

                    {filters.query && (
                        <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-sky-50 dark:bg-sky-950/60 text-sky-700 dark:text-sky-300 border border-sky-200 dark:border-sky-800 text-[11px] font-bold">
                            <span>جستجو: {filters.query}</span>
                            <button
                                type="button"
                                onClick={() => handleRemoveSingleFilter('query', '')}
                                className="hover:text-rose-600 p-0.5 rounded cursor-pointer"
                            >
                                <X className="w-3 h-3" />
                            </button>
                        </span>
                    )}

                    {filters.carModel && filters.carModel !== 'all' && (
                        <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-slate-100 dark:bg-slate-700 text-slate-700 dark:text-slate-300 border border-slate-200 dark:border-slate-600 text-[11px] font-bold">
                            <span>خودرو: {filters.carModel}</span>
                            <button
                                type="button"
                                onClick={() => handleRemoveSingleFilter('carModel', 'all')}
                                className="hover:text-rose-600 p-0.5 rounded cursor-pointer"
                            >
                                <X className="w-3 h-3" />
                            </button>
                        </span>
                    )}

                    {filters.status && filters.status !== 'all' && (
                        <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800 text-[11px] font-bold">
                            <span>وضعیت: {getStatusChipLabel(filters.status)}</span>
                            <button
                                type="button"
                                onClick={() => handleRemoveSingleFilter('status', 'all')}
                                className="hover:text-rose-600 p-0.5 rounded cursor-pointer"
                            >
                                <X className="w-3 h-3" />
                            </button>
                        </span>
                    )}

                    {filters.province && filters.province !== 'all' && (
                        <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-rose-50 dark:bg-rose-950/60 text-rose-700 dark:text-rose-300 border border-rose-200 dark:border-rose-800 text-[11px] font-bold">
                            <span>استان: {filters.province}</span>
                            <button
                                type="button"
                                onClick={() => handleRemoveSingleFilter('province', '')}
                                className="hover:text-rose-600 p-0.5 rounded cursor-pointer"
                            >
                                <X className="w-3 h-3" />
                            </button>
                        </span>
                    )}

                    {filters.city && filters.city !== 'all' && (
                        <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300 border border-blue-200 dark:border-blue-800 text-[11px] font-bold">
                            <span>شهر: {filters.city}</span>
                            <button
                                type="button"
                                onClick={() => handleRemoveSingleFilter('city', '')}
                                className="hover:text-rose-600 p-0.5 rounded cursor-pointer"
                            >
                                <X className="w-3 h-3" />
                            </button>
                        </span>
                    )}

                    {filters.reference && filters.reference !== 'all' && (
                        <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-800 text-[11px] font-bold">
                            <span>مرجع: {filters.reference}</span>
                            <button
                                type="button"
                                onClick={() => handleRemoveSingleFilter('reference', 'all')}
                                className="hover:text-rose-600 p-0.5 rounded cursor-pointer"
                            >
                                <X className="w-3 h-3" />
                            </button>
                        </span>
                    )}

                    {filters.crmPerson && filters.crmPerson !== 'all' && (
                        <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-purple-50 dark:bg-purple-950/60 text-purple-700 dark:text-purple-300 border border-purple-200 dark:border-purple-800 text-[11px] font-bold">
                            <span>مسئول CRM: {filters.crmPerson}</span>
                            <button
                                type="button"
                                onClick={() => handleRemoveSingleFilter('crmPerson', 'all')}
                                className="hover:text-rose-600 p-0.5 rounded cursor-pointer"
                            >
                                <X className="w-3 h-3" />
                            </button>
                        </span>
                    )}

                    {filters.lastEditedBy && filters.lastEditedBy !== 'all' && (
                        <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-amber-50 dark:bg-amber-950/60 text-amber-700 dark:text-amber-300 border border-amber-200 dark:border-amber-800 text-[11px] font-bold">
                            <span>ویرایش‌کننده: {filters.lastEditedBy}</span>
                            <button
                                type="button"
                                onClick={() => handleRemoveSingleFilter('lastEditedBy', 'all')}
                                className="hover:text-rose-600 p-0.5 rounded cursor-pointer"
                            >
                                <X className="w-3 h-3" />
                            </button>
                        </span>
                    )}

                    {filters.myLeadsOnly && (
                        <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-sky-50 dark:bg-sky-950/60 text-sky-700 dark:text-sky-300 border border-sky-200 dark:border-sky-800 text-[11px] font-bold">
                            <span>شماره‌های من</span>
                            <button
                                type="button"
                                onClick={() => handleRemoveSingleFilter('myLeadsOnly', false)}
                                className="hover:text-rose-600 p-0.5 rounded cursor-pointer"
                            >
                                <X className="w-3 h-3" />
                            </button>
                        </span>
                    )}

                    {filters.hideUnanswered && (
                        <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 border border-slate-300 dark:border-slate-600 text-[11px] font-bold">
                            <span>بدون بی‌پاسخ</span>
                            <button
                                type="button"
                                onClick={() => handleRemoveSingleFilter('hideUnanswered', false)}
                                className="hover:text-rose-600 p-0.5 rounded cursor-pointer"
                            >
                                <X className="w-3 h-3" />
                            </button>
                        </span>
                    )}

                    {filters.reportCoverageFilter && filters.reportCoverageFilter !== 'all' && (
                        <span className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border text-[11px] font-bold ${
                            filters.reportCoverageFilter === 'reported'
                                ? 'bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800'
                                : 'bg-amber-50 dark:bg-amber-950/60 text-amber-700 dark:text-amber-300 border-amber-200 dark:border-amber-800'
                        }`}>
                            <span>{filters.reportCoverageFilter === 'reported' ? 'دارای گزارش ثبت‌شده' : 'بدون گزارش ثبت‌شده'}</span>
                            <button
                                type="button"
                                onClick={() => handleRemoveSingleFilter('reportCoverageFilter', 'all')}
                                className="hover:text-rose-600 p-0.5 rounded cursor-pointer"
                            >
                                <X className="w-3 h-3" />
                            </button>
                        </span>
                    )}

                    {filters.staffUserId && filters.staffUserId !== 'all' && (
                        <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-cyan-50 dark:bg-cyan-950/60 text-cyan-700 dark:text-cyan-300 border border-cyan-200 dark:border-cyan-800 text-[11px] font-bold">
                            <span>کارشناس: {selectedStaffName}</span>
                            <button
                                type="button"
                                onClick={() => handleRemoveSingleFilter('staffUserId', 'all')}
                                className="hover:text-rose-600 p-0.5 rounded cursor-pointer"
                            >
                                <X className="w-3 h-3" />
                            </button>
                        </span>
                    )}

                    {filters.activityFilter && filters.activityFilter !== 'all' && (
                        <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-amber-50 dark:bg-amber-950/60 text-amber-700 dark:text-amber-300 border border-amber-200 dark:border-amber-800 text-[11px] font-bold">
                            <span>{filters.activityFilter === 'no_activity' ? 'بدون گزارش تماس' : 'دارای گزارش تماس'}</span>
                            <button
                                type="button"
                                onClick={() => handleRemoveSingleFilter('activityFilter', 'all')}
                                className="hover:text-rose-600 p-0.5 rounded cursor-pointer"
                            >
                                <X className="w-3 h-3" />
                            </button>
                        </span>
                    )}

                    {filters.meetingFilter && filters.meetingFilter !== 'all' && (
                        <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-purple-50 dark:bg-purple-950/60 text-purple-700 dark:text-purple-300 border border-purple-200 dark:border-purple-800 text-[11px] font-bold">
                            <span>{filters.meetingFilter === 'has_meeting' ? 'دارای ملاقات حضوری' : 'بدون ملاقات حضوری'}</span>
                            <button
                                type="button"
                                onClick={() => handleRemoveSingleFilter('meetingFilter', 'all')}
                                className="hover:text-rose-600 p-0.5 rounded cursor-pointer"
                            >
                                <X className="w-3 h-3" />
                            </button>
                        </span>
                    )}

                    {filters.surveyFilter && filters.surveyFilter !== 'all' && (
                        <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-teal-50 dark:bg-teal-950/60 text-teal-700 dark:text-teal-300 border border-teal-200 dark:border-teal-800 text-[11px] font-bold">
                            <span>
                                {filters.surveyFilter === 'has_survey'
                                    ? 'نظرسنجی: دارای نظرسنجی'
                                    : filters.surveyFilter === 'delivery_survey'
                                    ? 'نظرسنجی: تحویل خودرو (CSI)'
                                    : filters.surveyFilter === 'reg_survey'
                                    ? 'نظرسنجی: خرید / ثبت‌نام'
                                    : 'نظرسنجی: بدون نظرسنجی'}
                            </span>
                            <button
                                type="button"
                                onClick={() => handleRemoveSingleFilter('surveyFilter', 'all')}
                                className="hover:text-rose-600 p-0.5 rounded cursor-pointer"
                            >
                                <X className="w-3 h-3" />
                            </button>
                        </span>
                    )}

                    {filters.ticketFilter && filters.ticketFilter !== 'all' && (
                        <span className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border text-[11px] font-bold ${
                            filters.ticketFilter === 'overdue_ticket'
                                ? 'bg-rose-50 dark:bg-rose-950/60 text-rose-700 dark:text-rose-300 border-rose-200 dark:border-rose-800'
                                : 'bg-amber-50 dark:bg-amber-950/60 text-amber-700 dark:text-amber-300 border-amber-200 dark:border-amber-800'
                        }`}>
                            <span>
                                {filters.ticketFilter === 'overdue_ticket'
                                    ? 'شکایت/درخواست: تأخیر در مهلت پاسخ'
                                    : 'شکایت/درخواست: دارای مورد باز'}
                            </span>
                            <button
                                type="button"
                                onClick={() => handleRemoveSingleFilter('ticketFilter', 'all')}
                                className="hover:text-rose-600 p-0.5 rounded cursor-pointer"
                            >
                                <X className="w-3 h-3" />
                            </button>
                        </span>
                    )}

                    {filters.datePreset && filters.datePreset !== 'all' && (
                        <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-sky-50 dark:bg-sky-950/60 text-sky-700 dark:text-sky-300 border border-sky-200 dark:border-sky-800 text-[11px] font-bold">
                            <span>تاریخ: {activeDateRange?.label || 'بازه دلخواه'}</span>
                            <button
                                type="button"
                                onClick={() => handleDatePresetSelect('all')}
                                className="hover:text-rose-600 p-0.5 rounded cursor-pointer"
                            >
                                <X className="w-3 h-3" />
                            </button>
                        </span>
                    )}

                    <button
                        type="button"
                        onClick={handleResetAll}
                        className="text-[11px] text-rose-600 dark:text-rose-400 hover:underline font-bold px-1 py-0.5 cursor-pointer"
                    >
                        حذف همه
                    </button>
                </div>
            )}
        </div>
    );
};

export default UserFilterPanel;
