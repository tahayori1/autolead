import React, { useEffect, useMemo, useState } from 'react';
import {
    AlertTriangle,
    CheckCircle2,
    Clock,
    Download,
    ExternalLink,
    MessageSquareWarning,
    Plus,
    Search,
    Smile,
    UserCheck,
    X,
} from 'lucide-react';
declare const moment: any;
import type {
    CustomerRequestComplaint,
    CustomerTicketPriority,
    CustomerTicketStatus,
    CustomerTicketType,
    StaffUser,
    User,
} from '../types';
import {
    CRM_TICKETS_UPDATED_EVENT,
    CUSTOMER_TICKET_CATEGORIES,
    analyzeTicketsSla,
    computeDeadlineMs,
    evaluateTicketSla,
    generateTicketCode,
    getCustomerTickets,
    getStaffDisplayNames,
    saveCustomerTicket,
} from '../utils/crmRequestsStore';
import { normalizePhone10 } from '../utils/customerCallAnalytics';
import PersianDatePicker from './PersianDatePicker';

interface ComplaintsSlaReportPanelProps {
    users: User[];
    staffUsers: StaffUser[];
    currentUser?: any;
    onOpenCustomerComplaints?: (user: User) => void;
}

const STATUS_LABELS: Record<CustomerTicketStatus, string> = {
    OPEN: 'باز',
    IN_PROGRESS: 'در حال بررسی',
    WAITING_CUSTOMER: 'منتظر مشتری',
    RESOLVED: 'رسیدگی‌شده',
    CLOSED: 'بسته‌شده',
};

const PRIORITY_LABELS: Record<CustomerTicketPriority, string> = {
    LOW: 'کم',
    MEDIUM: 'متوسط',
    HIGH: 'بالا',
    CRITICAL: 'فوری',
};

export const ComplaintsSlaReportPanel: React.FC<ComplaintsSlaReportPanelProps> = ({
    users,
    staffUsers,
    currentUser,
    onOpenCustomerComplaints,
}) => {
    const [tickets, setTickets] = useState<CustomerRequestComplaint[]>(() => getCustomerTickets());
    const [typeFilter, setTypeFilter] = useState<'ALL' | CustomerTicketType>('ALL');
    const [statusFilter, setStatusFilter] = useState<'ALL' | 'OPEN_ONLY' | 'OVERDUE_ONLY' | 'RESOLVED_ONLY'>('OPEN_ONLY');
    const [assigneeFilter, setAssigneeFilter] = useState<string>('ALL');
    const [searchQuery, setSearchQuery] = useState('');

    // Quick create ticket modal for any customer
    const [createModalOpen, setCreateModalOpen] = useState(false);
    const [selectedCustomerId, setSelectedCustomerId] = useState<string>('');
    const [newType, setNewType] = useState<CustomerTicketType>('COMPLAINT');
    const [newCategory, setNewCategory] = useState(CUSTOMER_TICKET_CATEGORIES[0]);
    const [newPriority, setNewPriority] = useState<CustomerTicketPriority>('HIGH');
    const [newSubject, setNewSubject] = useState('');
    const [newDescription, setNewDescription] = useState('');
    const [newAssignee, setNewAssignee] = useState('');
    const [newDeadlineDate, setNewDeadlineDate] = useState(() => {
        try {
            if (typeof moment !== 'undefined') {
                return moment(Date.now() + 24 * 3600 * 1000).locale('fa').format('YYYY/MM/DD');
            }
        } catch {
            // ignore
        }
        return '';
    });
    const [newDeadlineTime, setNewDeadlineTime] = useState('18:00');

    useEffect(() => {
        const reload = () => setTickets(getCustomerTickets());
        window.addEventListener(CRM_TICKETS_UPDATED_EVENT, reload);
        return () => window.removeEventListener(CRM_TICKETS_UPDATED_EVENT, reload);
    }, []);

    const summary = useMemo(() => analyzeTicketsSla(tickets), [tickets]);
    const staffNames = useMemo(() => getStaffDisplayNames(staffUsers, currentUser), [staffUsers, currentUser]);

    const userById = useMemo(() => {
        const map = new Map<number, User>();
        users.forEach((u) => map.set(Number(u.id), u));
        return map;
    }, [users]);

    const userByPhone10 = useMemo(() => {
        const map = new Map<string, User>();
        users.forEach((u) => {
            const p = normalizePhone10(u.Number);
            if (p && !map.has(p)) map.set(p, u);
        });
        return map;
    }, [users]);

    const findMatchingUser = (ticket: CustomerRequestComplaint): User | undefined => {
        if (ticket.userId && userById.has(Number(ticket.userId))) {
            return userById.get(Number(ticket.userId));
        }
        const p = normalizePhone10(ticket.customerNumber);
        return p ? userByPhone10.get(p) : undefined;
    };

    const filteredTickets = useMemo(() => {
        const q = searchQuery.trim().toLowerCase();
        return tickets
            .map((t) => ({ ticket: t, sla: evaluateTicketSla(t) }))
            .filter(({ ticket, sla }) => {
                if (typeFilter !== 'ALL' && ticket.type !== typeFilter) return false;
                if (statusFilter === 'OPEN_ONLY' && !sla.isOpen) return false;
                if (statusFilter === 'OVERDUE_ONLY' && !sla.isOverdue) return false;
                if (statusFilter === 'RESOLVED_ONLY' && sla.isOpen) return false;
                if (assigneeFilter !== 'ALL' && ticket.assigneeName !== assigneeFilter) return false;
                if (q) {
                    const hay = `${ticket.ticketCode} ${ticket.customerName} ${ticket.customerNumber} ${ticket.subject} ${ticket.category} ${ticket.assigneeName}`.toLowerCase();
                    if (!hay.includes(q)) return false;
                }
                return true;
            })
            .sort((a, b) => {
                if (a.sla.isOverdue !== b.sla.isOverdue) return a.sla.isOverdue ? -1 : 1;
                if (a.sla.isOpen !== b.sla.isOpen) return a.sla.isOpen ? -1 : 1;
                return b.sla.delayMs - a.sla.delayMs || b.ticket.createdAtMs - a.ticket.createdAtMs;
            });
    }, [tickets, typeFilter, statusFilter, assigneeFilter, searchQuery]);

    const handleCreateTicket = (e: React.FormEvent) => {
        e.preventDefault();
        const customer = users.find((u) => String(u.id) === selectedCustomerId);
        if (!customer || !newSubject.trim() || !newAssignee.trim()) return;
        const nowIso = new Date().toISOString();
        const nowMs = Date.now();
        const author = currentUser?.full_name || currentUser?.FullName || currentUser?.username || 'کاربر سیستم';
        const payload: CustomerRequestComplaint = {
            id: `tkt_${nowMs}_${Math.floor(Math.random() * 1000)}`,
            ticketCode: generateTicketCode(newType),
            type: newType,
            category: newCategory,
            priority: newPriority,
            status: 'OPEN',
            userId: customer.id,
            customerName: customer.FullName || 'مشتری',
            customerNumber: customer.Number,
            carModel: customer.CarModel || undefined,
            subject: newSubject.trim(),
            description: newDescription.trim(),
            assigneeName: newAssignee.trim(),
            responseDeadlineDate: newDeadlineDate.trim(),
            responseDeadlineTime: newDeadlineTime.trim() || undefined,
            responseDeadlineMs: computeDeadlineMs(newDeadlineDate, newDeadlineTime),
            createdBy: author,
            createdAt: nowIso,
            createdAtMs: nowMs,
            updatedAt: nowIso,
        };
        saveCustomerTicket(payload);
        setTickets(getCustomerTickets());
        setCreateModalOpen(false);
        setNewSubject('');
        setNewDescription('');
    };

    const handleExportCsv = () => {
        const headers = ['کد پیگیری', 'نوع', 'وضعیت', 'نام مشتری', 'موبایل', 'موضوع', 'دسته', 'مسئول پیگیری', 'مهلت پاسخ', 'وضعیت SLA', 'نتیجه رسیدگی', 'امتیاز رضایت (۰-۱۰)'];
        const rows = filteredTickets.map(({ ticket, sla }) => [
            ticket.ticketCode,
            ticket.type === 'COMPLAINT' ? 'شکایت' : 'درخواست',
            STATUS_LABELS[ticket.status],
            ticket.customerName,
            ticket.customerNumber,
            ticket.subject,
            ticket.category,
            ticket.assigneeName,
            `${ticket.responseDeadlineDate} ${ticket.responseDeadlineTime || ''}`.trim(),
            sla.label,
            ticket.resolutionOutcome || '',
            ticket.satisfactionScore ?? '',
        ]);
        const csv = '\uFEFF' + [headers, ...rows].map((r) => r.map((v) => `"${String(v).replace(/"/g, '""')}"`).join(',')).join('\n');
        const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = 'complaints-sla-report.csv';
        a.click();
        URL.revokeObjectURL(url);
    };

    return (
        <div className="space-y-5 animate-fadeIn">
            {/* Header */}
            <div className="bg-white dark:bg-slate-800 p-5 rounded-2xl border border-rose-200/80 dark:border-rose-900/50 flex flex-wrap items-center justify-between gap-3">
                <div>
                    <h3 className="text-base font-black text-slate-800 dark:text-white flex items-center gap-2">
                        <MessageSquareWarning className="w-5 h-5 text-rose-600" />
                        <span>گزارش شکایات باز، درخواست‌ها و تأخیر در رسیدگی (SLA)</span>
                    </h3>
                    <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                        پایش پرونده‌های باز، موارد دارای تأخیر از مهلت پاسخگویی، عملکرد مسئولان پیگیری و رضایت پس از رسیدگی
                    </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                    <button
                        type="button"
                        onClick={() => setCreateModalOpen(true)}
                        className="px-3.5 py-2 rounded-xl text-xs font-black bg-rose-600 hover:bg-rose-700 text-white flex items-center gap-1.5 cursor-pointer"
                    >
                        <Plus className="w-4 h-4" />
                        <span>ثبت شکایت / درخواست جدید</span>
                    </button>
                    <button
                        type="button"
                        onClick={handleExportCsv}
                        disabled={filteredTickets.length === 0}
                        className="px-3.5 py-2 rounded-xl text-xs font-bold bg-slate-800 hover:bg-slate-900 text-white flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                    >
                        <Download className="w-3.5 h-3.5" />
                        <span>خروجی اکسل</span>
                    </button>
                </div>
            </div>

            {/* KPI Summary Cards */}
            <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-3">
                <div className="bg-white dark:bg-slate-800 p-4 rounded-2xl border border-slate-200 dark:border-slate-700">
                    <span className="text-[11px] font-bold text-slate-500">کل درخواست و شکایت</span>
                    <div className="text-2xl font-black font-mono text-slate-800 dark:text-white mt-1">
                        {summary.totalTickets.toLocaleString('fa-IR')}
                    </div>
                    <span className="text-[10px] text-slate-400">
                        شکایت: {summary.complaintsCount.toLocaleString('fa-IR')} • درخواست: {summary.requestsCount.toLocaleString('fa-IR')}
                    </span>
                </div>
                <div className="bg-white dark:bg-slate-800 p-4 rounded-2xl border border-amber-200 dark:border-amber-800">
                    <span className="text-[11px] font-bold text-amber-700">موارد باز در جریان</span>
                    <div className="text-2xl font-black font-mono text-amber-600 mt-1">
                        {summary.openCount.toLocaleString('fa-IR')}
                    </div>
                    <span className="text-[10px] text-amber-700/80">
                        شکایت باز: {summary.openComplaintsCount.toLocaleString('fa-IR')}
                    </span>
                </div>
                <div className="bg-rose-50/70 dark:bg-rose-950/30 p-4 rounded-2xl border border-rose-200 dark:border-rose-800">
                    <span className="text-[11px] font-bold text-rose-700 flex items-center gap-1">
                        <AlertTriangle className="w-3.5 h-3.5" />
                        تأخیر در رسیدگی
                    </span>
                    <div className="text-2xl font-black font-mono text-rose-600 mt-1">
                        {summary.overdueOpenCount.toLocaleString('fa-IR')}
                    </div>
                    <span className="text-[10px] text-rose-700/80">
                        شکایت تأخیردار: {summary.overdueComplaintsCount.toLocaleString('fa-IR')}
                    </span>
                </div>
                <div className="bg-white dark:bg-slate-800 p-4 rounded-2xl border border-emerald-200 dark:border-emerald-800">
                    <span className="text-[11px] font-bold text-emerald-700">پایبندی به مهلت (SLA)</span>
                    <div className="text-2xl font-black font-mono text-emerald-600 mt-1">
                        {summary.slaCompliancePercent.toLocaleString('fa-IR')}٪
                    </div>
                    <span className="text-[10px] text-slate-400">
                        در مهلت: {summary.slaCompliantResolvedCount.toLocaleString('fa-IR')} مورد
                    </span>
                </div>
                <div className="bg-white dark:bg-slate-800 p-4 rounded-2xl border border-slate-200 dark:border-slate-700">
                    <span className="text-[11px] font-bold text-slate-500">میانگین زمان حل</span>
                    <div className="text-2xl font-black font-mono text-sky-600 mt-1">
                        {summary.avgResolutionHours !== null ? `${summary.avgResolutionHours.toLocaleString('fa-IR')} ساعت` : '—'}
                    </div>
                    <span className="text-[10px] text-slate-400">پرونده‌های بسته‌شده</span>
                </div>
                <div className="bg-white dark:bg-slate-800 p-4 rounded-2xl border border-indigo-200 dark:border-indigo-800">
                    <span className="text-[11px] font-bold text-indigo-700 flex items-center gap-1">
                        <Smile className="w-3.5 h-3.5" />
                        رضایت از رسیدگی
                    </span>
                    <div className="text-2xl font-black font-mono text-indigo-600 mt-1">
                        {summary.avgSatisfactionScore !== null ? `${summary.avgSatisfactionScore.toLocaleString('fa-IR')} / ۱۰` : '—'}
                    </div>
                    <span className="text-[10px] text-slate-400">
                        {summary.ratedTicketsCount.toLocaleString('fa-IR')} مورد امتیازدهی
                    </span>
                </div>
            </div>

            {/* Assignee Workload & Delays Breakdown */}
            {summary.assigneeStats.length > 0 && (
                <div className="bg-white dark:bg-slate-800 p-4 rounded-2xl border border-slate-200 dark:border-slate-700 space-y-3">
                    <h4 className="text-xs font-black text-slate-800 dark:text-white flex items-center gap-1.5">
                        <UserCheck className="w-4 h-4 text-indigo-600" />
                        <span>عملکرد مسئولان پیگیری</span>
                    </h4>
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
                        {summary.assigneeStats.map((a) => (
                            <div key={a.assigneeName} className="p-3 rounded-xl bg-slate-50 dark:bg-slate-900/60 border border-slate-200/70 dark:border-slate-700 text-xs">
                                <div className="font-black text-slate-800 dark:text-white truncate">{a.assigneeName}</div>
                                <div className="flex flex-wrap gap-2 mt-1.5 text-[11px]">
                                    <span>کل: <b>{a.total.toLocaleString('fa-IR')}</b></span>
                                    <span className="text-amber-600">باز: <b>{a.open.toLocaleString('fa-IR')}</b></span>
                                    <span className="text-rose-600">تأخیر: <b>{a.overdue.toLocaleString('fa-IR')}</b></span>
                                    <span className="text-emerald-600">حل‌شده: <b>{a.resolved.toLocaleString('fa-IR')}</b></span>
                                </div>
                            </div>
                        ))}
                    </div>
                </div>
            )}

            {/* Filter Bar */}
            <div className="bg-white dark:bg-slate-800 p-3 rounded-2xl border border-slate-200 dark:border-slate-700 flex flex-wrap items-center gap-2">
                <div className="relative flex-1 min-w-[200px]">
                    <Search className="w-4 h-4 text-slate-400 absolute right-3 top-2.5" />
                    <input
                        value={searchQuery}
                        onChange={(e) => setSearchQuery(e.target.value)}
                        placeholder="جستجو کد، نام مشتری، موضوع یا مسئول..."
                        className="w-full pr-9 pl-3 py-2 text-xs rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 dark:text-white"
                    />
                </div>
                <select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value as any)} className="px-3 py-2 rounded-xl text-xs font-bold border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 dark:text-white">
                    <option value="OPEN_ONLY">موارد باز (در جریان)</option>
                    <option value="OVERDUE_ONLY">فقط موارد دارای تأخیر</option>
                    <option value="RESOLVED_ONLY">موارد رسیدگی‌شده</option>
                    <option value="ALL">همه موارد</option>
                </select>
                <select value={typeFilter} onChange={(e) => setTypeFilter(e.target.value as any)} className="px-3 py-2 rounded-xl text-xs font-bold border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 dark:text-white">
                    <option value="ALL">شکایت + درخواست</option>
                    <option value="COMPLAINT">فقط شکایات</option>
                    <option value="REQUEST">فقط درخواست‌ها</option>
                </select>
                <select value={assigneeFilter} onChange={(e) => setAssigneeFilter(e.target.value)} className="px-3 py-2 rounded-xl text-xs font-bold border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 dark:text-white">
                    <option value="ALL">همه مسئولان</option>
                    {summary.assigneeStats.map((a) => (
                        <option key={a.assigneeName} value={a.assigneeName}>{a.assigneeName}</option>
                    ))}
                </select>
            </div>

            {/* Tickets Table */}
            {filteredTickets.length === 0 ? (
                <div className="bg-white dark:bg-slate-800 p-10 rounded-2xl border border-dashed border-slate-300 dark:border-slate-700 text-center text-xs text-slate-400">
                    هیچ پرونده‌ای مطابق فیلتر انتخابی یافت نشد.
                </div>
            ) : (
                <div className="bg-white dark:bg-slate-800 rounded-2xl border border-slate-200 dark:border-slate-700 overflow-x-auto">
                    <table className="w-full text-right text-xs">
                        <thead className="bg-slate-50 dark:bg-slate-900/70 text-slate-600 dark:text-slate-300 font-black border-b border-slate-200 dark:border-slate-700">
                            <tr>
                                <th className="p-3">کد / نوع</th>
                                <th className="p-3">مشتری</th>
                                <th className="p-3">موضوع و دسته</th>
                                <th className="p-3">مسئول پیگیری</th>
                                <th className="p-3">مهلت پاسخ و وضعیت تأخیر</th>
                                <th className="p-3">وضعیت / نتیجه</th>
                                <th className="p-3">عملیات</th>
                            </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100 dark:divide-slate-700">
                            {filteredTickets.map(({ ticket, sla }) => {
                                const matchedUser = findMatchingUser(ticket);
                                return (
                                    <tr key={ticket.id} className={sla.isOverdue ? 'bg-rose-50/40 dark:bg-rose-950/10' : ''}>
                                        <td className="p-3">
                                            <span className="font-mono font-bold text-[11px] text-slate-700 dark:text-slate-200 block">{ticket.ticketCode}</span>
                                            <span className={`inline-block mt-1 px-2 py-0.5 rounded-md text-[10px] font-black ${
                                                ticket.type === 'COMPLAINT' ? 'bg-rose-100 text-rose-700' : 'bg-sky-100 text-sky-700'
                                            }`}>
                                                {ticket.type === 'COMPLAINT' ? 'شکایت' : 'درخواست'} • {PRIORITY_LABELS[ticket.priority]}
                                            </span>
                                        </td>
                                        <td className="p-3">
                                            <div className="font-black text-slate-800 dark:text-white">{ticket.customerName}</div>
                                            <div className="font-mono text-[11px] text-slate-500">{ticket.customerNumber}</div>
                                        </td>
                                        <td className="p-3 max-w-[240px]">
                                            <div className="font-bold text-slate-800 dark:text-white truncate">{ticket.subject}</div>
                                            <div className="text-[11px] text-slate-400">{ticket.category}</div>
                                        </td>
                                        <td className="p-3 font-bold text-slate-700 dark:text-slate-200">{ticket.assigneeName}</td>
                                        <td className="p-3">
                                            <div className="text-[11px] text-slate-500 flex items-center gap-1">
                                                <Clock className="w-3 h-3" />
                                                {ticket.responseDeadlineDate || '—'} {ticket.responseDeadlineTime || ''}
                                            </div>
                                            <span className={`inline-flex items-center gap-1 mt-1 px-2 py-0.5 rounded-lg text-[10px] font-bold ${
                                                sla.isOverdue
                                                    ? 'bg-rose-100 text-rose-700'
                                                    : sla.isOpen
                                                    ? 'bg-amber-50 text-amber-700'
                                                    : sla.wasResolvedLate
                                                    ? 'bg-amber-100 text-amber-800'
                                                    : 'bg-emerald-50 text-emerald-700'
                                            }`}>
                                                {sla.isOverdue ? <AlertTriangle className="w-3 h-3" /> : <CheckCircle2 className="w-3 h-3" />}
                                                {sla.label}
                                            </span>
                                        </td>
                                        <td className="p-3 max-w-[200px]">
                                            <span className="px-2 py-0.5 rounded-md bg-indigo-50 text-indigo-700 text-[10px] font-bold">
                                                {STATUS_LABELS[ticket.status]}
                                            </span>
                                            {ticket.resolutionOutcome && (
                                                <p className="text-[11px] text-slate-500 truncate mt-1">{ticket.resolutionOutcome}</p>
                                            )}
                                            {typeof ticket.satisfactionScore === 'number' && (
                                                <div className="text-[10px] font-bold text-emerald-600 mt-0.5">
                                                    رضایت: {ticket.satisfactionScore.toLocaleString('fa-IR')} از ۱۰
                                                </div>
                                            )}
                                        </td>
                                        <td className="p-3">
                                            {matchedUser && onOpenCustomerComplaints ? (
                                                <button
                                                    type="button"
                                                    onClick={() => onOpenCustomerComplaints(matchedUser)}
                                                    className="px-2.5 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-[11px] font-bold flex items-center gap-1 cursor-pointer"
                                                >
                                                    <span>پرونده و رسیدگی</span>
                                                    <ExternalLink className="w-3 h-3" />
                                                </button>
                                            ) : (
                                                <span className="text-[10px] text-slate-400">مشتری خارج از لیست</span>
                                            )}
                                        </td>
                                    </tr>
                                );
                            })}
                        </tbody>
                    </table>
                </div>
            )}

            {/* Quick Create Modal */}
            {createModalOpen && (
                <div className="fixed inset-0 z-[70] bg-black/60 backdrop-blur-sm flex items-center justify-center p-4" onClick={() => setCreateModalOpen(false)}>
                    <form
                        onSubmit={handleCreateTicket}
                        onClick={(e) => e.stopPropagation()}
                        className="bg-white dark:bg-slate-900 rounded-3xl shadow-2xl w-full max-w-xl p-5 space-y-4 border border-slate-200 dark:border-slate-700 text-xs"
                    >
                        <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-800 pb-3">
                            <h4 className="font-black text-sm text-slate-800 dark:text-white">ثبت شکایت یا درخواست جدید</h4>
                            <button type="button" onClick={() => setCreateModalOpen(false)} className="text-slate-400 hover:text-slate-600"><X className="w-5 h-5" /></button>
                        </div>
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                            <div className="sm:col-span-2">
                                <label className="block font-bold text-slate-600 dark:text-slate-300 mb-1">انتخاب مشتری *</label>
                                <select value={selectedCustomerId} onChange={(e) => setSelectedCustomerId(e.target.value)} className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 dark:text-white" required>
                                    <option value="">انتخاب مشتری از لیست CRM...</option>
                                    {users.slice(0, 250).map((u) => (
                                        <option key={u.id} value={String(u.id)}>
                                            {u.FullName || 'بدون نام'} ({u.Number}) {u.CarModel ? `- ${u.CarModel}` : ''}
                                        </option>
                                    ))}
                                </select>
                            </div>
                            <div>
                                <label className="block font-bold text-slate-600 dark:text-slate-300 mb-1">نوع</label>
                                <select value={newType} onChange={(e) => setNewType(e.target.value as CustomerTicketType)} className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 dark:text-white">
                                    <option value="COMPLAINT">شکایت</option>
                                    <option value="REQUEST">درخواست</option>
                                </select>
                            </div>
                            <div>
                                <label className="block font-bold text-slate-600 dark:text-slate-300 mb-1">دسته موضوع</label>
                                <select value={newCategory} onChange={(e) => setNewCategory(e.target.value)} className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 dark:text-white">
                                    {CUSTOMER_TICKET_CATEGORIES.map((c) => <option key={c} value={c}>{c}</option>)}
                                </select>
                            </div>
                            <div>
                                <label className="block font-bold text-slate-600 dark:text-slate-300 mb-1">اولویت</label>
                                <select value={newPriority} onChange={(e) => setNewPriority(e.target.value as CustomerTicketPriority)} className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 dark:text-white">
                                    <option value="LOW">کم</option>
                                    <option value="MEDIUM">متوسط</option>
                                    <option value="HIGH">بالا</option>
                                    <option value="CRITICAL">فوری</option>
                                </select>
                            </div>
                            <div>
                                <label className="block font-bold text-slate-600 dark:text-slate-300 mb-1">مسئول پیگیری *</label>
                                <input list="report-staff-list" value={newAssignee} onChange={(e) => setNewAssignee(e.target.value)} placeholder="نام کارشناس..." className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 dark:text-white" required />
                                <datalist id="report-staff-list">
                                    {staffNames.map((n) => <option key={n} value={n} />)}
                                </datalist>
                            </div>
                            <div className="sm:col-span-2">
                                <label className="block font-bold text-slate-600 dark:text-slate-300 mb-1">موضوع *</label>
                                <input value={newSubject} onChange={(e) => setNewSubject(e.target.value)} placeholder="عنوان شکایت یا درخواست..." className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 dark:text-white" required />
                            </div>
                            <div>
                                <label className="block font-bold text-slate-600 dark:text-slate-300 mb-1">مهلت پاسخ (تاریخ)</label>
                                <PersianDatePicker value={newDeadlineDate} onChange={setNewDeadlineDate} />
                            </div>
                            <div>
                                <label className="block font-bold text-slate-600 dark:text-slate-300 mb-1">ساعت مهلت</label>
                                <input type="time" value={newDeadlineTime} onChange={(e) => setNewDeadlineTime(e.target.value)} className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 dark:text-white" />
                            </div>
                            <div className="sm:col-span-2">
                                <label className="block font-bold text-slate-600 dark:text-slate-300 mb-1">شرح کامل</label>
                                <textarea rows={2} value={newDescription} onChange={(e) => setNewDescription(e.target.value)} className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 dark:text-white" />
                            </div>
                        </div>
                        <div className="flex justify-end gap-2">
                            <button type="button" onClick={() => setCreateModalOpen(false)} className="px-4 py-2 rounded-xl font-bold bg-slate-100 dark:bg-slate-800 text-slate-600">انصراف</button>
                            <button type="submit" className="px-5 py-2 rounded-xl font-black bg-rose-600 hover:bg-rose-700 text-white">ثبت پرونده</button>
                        </div>
                    </form>
                </div>
            )}
        </div>
    );
};

export default ComplaintsSlaReportPanel;
