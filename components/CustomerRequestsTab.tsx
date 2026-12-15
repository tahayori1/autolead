import React, { useEffect, useMemo, useState } from 'react';
import {
    AlertTriangle,
    CheckCircle2,
    Clock,
    Edit2,
    MessageSquareWarning,
    Plus,
    Save,
    Smile,
    Trash2,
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
import PersianDatePicker from './PersianDatePicker';
import {
    CRM_TICKETS_UPDATED_EVENT,
    CUSTOMER_TICKET_CATEGORIES,
    computeDeadlineMs,
    deleteCustomerTicket,
    evaluateTicketSla,
    generateTicketCode,
    getCustomerTickets,
    getStaffDisplayNames,
    saveCustomerTicket,
} from '../utils/crmRequestsStore';
import { createCustomerJournal } from '../services/api';
import { normalizePhone10 } from '../utils/customerCallAnalytics';

interface CustomerRequestsTabProps {
    user: User;
    staffUsers: StaffUser[];
    currentUser: any;
    onJournalLogged?: () => void;
    onToast?: (msg: string, type?: 'success' | 'error' | 'info') => void;
}

const STATUS_LABELS: Record<CustomerTicketStatus, string> = {
    OPEN: 'باز',
    IN_PROGRESS: 'در حال بررسی',
    WAITING_CUSTOMER: 'منتظر مشتری',
    RESOLVED: 'رسیدگی و حل‌شده',
    CLOSED: 'بسته‌شده',
};

const PRIORITY_LABELS: Record<CustomerTicketPriority, string> = {
    LOW: 'کم',
    MEDIUM: 'متوسط',
    HIGH: 'بالا',
    CRITICAL: 'بحرانی / فوری',
};

export const CustomerRequestsTab: React.FC<CustomerRequestsTabProps> = ({
    user,
    staffUsers,
    currentUser,
    onJournalLogged,
    onToast,
}) => {
    const [allTickets, setAllTickets] = useState<CustomerRequestComplaint[]>(() => getCustomerTickets());
    const [formOpen, setFormOpen] = useState(false);
    const [editingId, setEditingId] = useState<string | null>(null);

    const [type, setType] = useState<CustomerTicketType>('COMPLAINT');
    const [category, setCategory] = useState(CUSTOMER_TICKET_CATEGORIES[0]);
    const [priority, setPriority] = useState<CustomerTicketPriority>('HIGH');
    const [status, setStatus] = useState<CustomerTicketStatus>('OPEN');
    const [subject, setSubject] = useState('');
    const [description, setDescription] = useState('');
    const [assigneeName, setAssigneeName] = useState('');
    const [deadlineDate, setDeadlineDate] = useState('');
    const [deadlineTime, setDeadlineTime] = useState('18:00');
    const [resolutionOutcome, setResolutionOutcome] = useState('');
    const [satisfactionScore, setSatisfactionScore] = useState<number | null>(null);
    const [satisfactionNote, setSatisfactionNote] = useState('');
    const [saving, setSaving] = useState(false);

    useEffect(() => {
        const reload = () => setAllTickets(getCustomerTickets());
        window.addEventListener(CRM_TICKETS_UPDATED_EVENT, reload);
        return () => window.removeEventListener(CRM_TICKETS_UPDATED_EVENT, reload);
    }, []);

    const staffNames = useMemo(() => getStaffDisplayNames(staffUsers, currentUser), [staffUsers, currentUser]);
    const authorName = currentUser?.full_name || currentUser?.FullName || currentUser?.username || 'کاربر سیستم';

    const userTickets = useMemo(() => {
        const p10 = normalizePhone10(user.Number);
        return allTickets.filter((t) => {
            if (user.id && t.userId && Number(t.userId) === Number(user.id)) return true;
            if (p10 && normalizePhone10(t.customerNumber) === p10) return true;
            return false;
        });
    }, [allTickets, user.id, user.Number]);

    const applyDeadlinePresetHours = (hours: number) => {
        const target = moment(Date.now() + hours * 3600 * 1000).locale('fa');
        setDeadlineDate(target.format('YYYY/MM/DD'));
        setDeadlineTime(target.format('HH:mm'));
    };

    const resetForm = () => {
        setEditingId(null);
        setFormOpen(false);
        setType('COMPLAINT');
        setCategory(CUSTOMER_TICKET_CATEGORIES[0]);
        setPriority('HIGH');
        setStatus('OPEN');
        setSubject('');
        setDescription('');
        setAssigneeName(user.crmPerson || authorName || '');
        const def = moment(Date.now() + 24 * 3600 * 1000).locale('fa');
        setDeadlineDate(def.format('YYYY/MM/DD'));
        setDeadlineTime('18:00');
        setResolutionOutcome('');
        setSatisfactionScore(null);
        setSatisfactionNote('');
    };

    const openNewForm = (presetType: CustomerTicketType) => {
        resetForm();
        setType(presetType);
        setPriority(presetType === 'COMPLAINT' ? 'HIGH' : 'MEDIUM');
        setFormOpen(true);
    };

    const openEditForm = (t: CustomerRequestComplaint) => {
        setEditingId(t.id);
        setType(t.type);
        setCategory(t.category);
        setPriority(t.priority);
        setStatus(t.status);
        setSubject(t.subject);
        setDescription(t.description);
        setAssigneeName(t.assigneeName);
        setDeadlineDate(t.responseDeadlineDate || '');
        setDeadlineTime(t.responseDeadlineTime || '18:00');
        setResolutionOutcome(t.resolutionOutcome || '');
        setSatisfactionScore(typeof t.satisfactionScore === 'number' ? t.satisfactionScore : null);
        setSatisfactionNote(t.satisfactionNote || '');
        setFormOpen(true);
    };

    const handleSubmit = async (e: React.FormEvent) => {
        e.preventDefault();
        if (!subject.trim() || !assigneeName.trim()) {
            onToast?.('لطفاً موضوع و مسئول پیگیری را مشخص کنید.', 'error');
            return;
        }
        setSaving(true);
        try {
            const nowIso = new Date().toISOString();
            const nowMs = Date.now();
            const existing = editingId ? allTickets.find((t) => t.id === editingId) : null;
            const isClosing = status === 'RESOLVED' || status === 'CLOSED';
            const wasOpen = !existing || (existing.status !== 'RESOLVED' && existing.status !== 'CLOSED');
            const deadlineMs = computeDeadlineMs(deadlineDate, deadlineTime);

            const payload: CustomerRequestComplaint = {
                id: editingId || `tkt_${nowMs}_${Math.floor(Math.random() * 1000)}`,
                ticketCode: existing?.ticketCode || generateTicketCode(type),
                type,
                category,
                priority,
                status,
                userId: user.id,
                customerName: user.FullName || 'مشتری',
                customerNumber: user.Number,
                carModel: user.CarModel || undefined,
                subject: subject.trim(),
                description: description.trim(),
                assigneeName: assigneeName.trim(),
                responseDeadlineDate: deadlineDate.trim(),
                responseDeadlineTime: deadlineTime.trim() || undefined,
                responseDeadlineMs: deadlineMs,
                resolutionOutcome: resolutionOutcome.trim() || undefined,
                resolvedAt: isClosing ? (existing?.resolvedAt || nowIso) : undefined,
                resolvedAtMs: isClosing ? (existing?.resolvedAtMs || nowMs) : null,
                resolvedBy: isClosing ? (existing?.resolvedBy || authorName) : undefined,
                satisfactionScore: satisfactionScore,
                satisfactionNote: satisfactionNote.trim() || undefined,
                createdBy: existing?.createdBy || authorName,
                createdAt: existing?.createdAt || nowIso,
                createdAtMs: existing?.createdAtMs || nowMs,
                updatedAt: nowIso,
            };

            saveCustomerTicket(payload);
            setAllTickets(getCustomerTickets());

            // Log timeline note in CRM
            const typeTitle = type === 'COMPLAINT' ? 'شکایت مشتری' : 'درخواست مشتری';
            const actionLabel = existing ? (isClosing && wasOpen ? 'بسته/رسیدگی شد' : 'بروزرسانی شد') : 'ثبت شد';
            const journalText = `📌 ${typeTitle} (${payload.ticketCode}) ${actionLabel}:
- موضوع: ${payload.subject} (${payload.category})
- وضعیت: ${STATUS_LABELS[payload.status]} | مسئول پیگیری: ${payload.assigneeName}
- مهلت پاسخ: ${payload.responseDeadlineDate || 'تعیین‌نشده'} ${payload.responseDeadlineTime || ''}
${payload.resolutionOutcome ? `- نتیجه رسیدگی: ${payload.resolutionOutcome}` : ''}
${payload.satisfactionScore !== null && payload.satisfactionScore !== undefined ? `- رضایت مشتری از رسیدگی: ${payload.satisfactionScore} از ۱۰` : ''}`;

            await createCustomerJournal({
                userId: user.id,
                customerId: user.id,
                number: user.Number,
                customerNumber: user.Number,
                author: authorName,
                content: journalText,
            }).catch(() => {});

            onJournalLogged?.();
            onToast?.(`${typeTitle} با کد ${payload.ticketCode} ذخیره شد.`, 'success');
            resetForm();
        } finally {
            setSaving(false);
        }
    };

    const handleDelete = (id: string) => {
        deleteCustomerTicket(id);
        setAllTickets(getCustomerTickets());
        onToast?.('مورد حذف شد.', 'info');
    };

    return (
        <div className="space-y-4">
            {/* Top Action Bar */}
            <div className="bg-white dark:bg-slate-900 p-4 rounded-2xl border border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
                <div>
                    <h4 className="text-sm font-black text-slate-800 dark:text-white flex items-center gap-2">
                        <MessageSquareWarning className="w-5 h-5 text-rose-500" />
                        <span>پرونده درخواست‌ها، شکایات و پایش مهلت پاسخ (SLA)</span>
                    </h4>
                    <p className="text-[11px] text-slate-400 mt-0.5">
                        ثبت درخواست یا شکایت، تعیین مسئول پیگیری و مهلت پاسخ، ثبت نتیجه رسیدگی و امتیاز رضایت ۰ تا ۱۰
                    </p>
                </div>
                <div className="flex flex-wrap gap-2">
                    <button
                        type="button"
                        onClick={() => openNewForm('REQUEST')}
                        className="px-3 py-1.5 rounded-xl text-xs font-bold bg-sky-600 hover:bg-sky-700 text-white flex items-center gap-1 cursor-pointer"
                    >
                        <Plus className="w-3.5 h-3.5" />
                        <span>ثبت درخواست جدید</span>
                    </button>
                    <button
                        type="button"
                        onClick={() => openNewForm('COMPLAINT')}
                        className="px-3 py-1.5 rounded-xl text-xs font-bold bg-rose-600 hover:bg-rose-700 text-white flex items-center gap-1 cursor-pointer"
                    >
                        <Plus className="w-3.5 h-3.5" />
                        <span>ثبت شکایت جدید</span>
                    </button>
                </div>
            </div>

            {/* Form */}
            {formOpen && (
                <form onSubmit={handleSubmit} className="bg-white dark:bg-slate-900 p-4 rounded-2xl border border-indigo-200 dark:border-indigo-800 space-y-3 shadow-sm">
                    <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-800 pb-2">
                        <h5 className="text-xs font-black text-slate-800 dark:text-white">
                            {editingId ? 'ویرایش و ثبت نتیجه رسیدگی' : type === 'COMPLAINT' ? 'ثبت شکایت جدید مشتری' : 'ثبت درخواست جدید مشتری'}
                        </h5>
                        <button type="button" onClick={resetForm} className="text-slate-400 hover:text-slate-600">
                            <X className="w-4 h-4" />
                        </button>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
                        <div>
                            <label className="block font-bold text-slate-600 dark:text-slate-300 mb-1">نوع ثبت</label>
                            <select value={type} onChange={(e) => setType(e.target.value as CustomerTicketType)} className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 dark:text-white">
                                <option value="COMPLAINT">شکایت</option>
                                <option value="REQUEST">درخواست</option>
                            </select>
                        </div>
                        <div>
                            <label className="block font-bold text-slate-600 dark:text-slate-300 mb-1">دسته‌بندی موضوع</label>
                            <select value={category} onChange={(e) => setCategory(e.target.value)} className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 dark:text-white">
                                {CUSTOMER_TICKET_CATEGORIES.map((c) => <option key={c} value={c}>{c}</option>)}
                            </select>
                        </div>
                        <div>
                            <label className="block font-bold text-slate-600 dark:text-slate-300 mb-1">اولویت</label>
                            <select value={priority} onChange={(e) => setPriority(e.target.value as CustomerTicketPriority)} className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 dark:text-white">
                                <option value="LOW">کم</option>
                                <option value="MEDIUM">متوسط</option>
                                <option value="HIGH">بالا</option>
                                <option value="CRITICAL">بحرانی / فوری</option>
                            </select>
                        </div>
                        <div>
                            <label className="block font-bold text-slate-600 dark:text-slate-300 mb-1">وضعیت رسیدگی</label>
                            <select value={status} onChange={(e) => setStatus(e.target.value as CustomerTicketStatus)} className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 dark:text-white">
                                {Object.entries(STATUS_LABELS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                            </select>
                        </div>

                        <div className="sm:col-span-2">
                            <label className="block font-bold text-slate-600 dark:text-slate-300 mb-1">عنوان / موضوع *</label>
                            <input value={subject} onChange={(e) => setSubject(e.target.value)} placeholder="خلاصه درخواست یا شکایت مشتری..." className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 dark:text-white" required />
                        </div>
                        <div className="sm:col-span-2">
                            <label className="block font-bold text-slate-600 dark:text-slate-300 mb-1">مسئول پیگیری *</label>
                            <input list="ticket-staff-names" value={assigneeName} onChange={(e) => setAssigneeName(e.target.value)} placeholder="نام کارشناس مسئول پیگیری..." className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 dark:text-white" required />
                            <datalist id="ticket-staff-names">
                                {staffNames.map((n) => <option key={n} value={n} />)}
                            </datalist>
                        </div>

                        <div className="sm:col-span-2">
                            <label className="block font-bold text-slate-600 dark:text-slate-300 mb-1">مهلت پاسخگویی (تاریخ)</label>
                            <PersianDatePicker value={deadlineDate} onChange={setDeadlineDate} placeholder="انتخاب تاریخ مهلت..." />
                            <div className="flex flex-wrap gap-1.5 mt-1.5">
                                {[
                                    { label: '+۲ ساعت', h: 2 },
                                    { label: '+۲۴ ساعت', h: 24 },
                                    { label: '+۴۸ ساعت', h: 48 },
                                    { label: '+۷۲ ساعت', h: 72 },
                                ].map((p) => (
                                    <button
                                        key={p.h}
                                        type="button"
                                        onClick={() => applyDeadlinePresetHours(p.h)}
                                        className="px-2 py-0.5 rounded-md text-[10px] font-bold bg-indigo-50 text-indigo-700 hover:bg-indigo-100"
                                    >
                                        {p.label}
                                    </button>
                                ))}
                            </div>
                        </div>
                        <div>
                            <label className="block font-bold text-slate-600 dark:text-slate-300 mb-1">ساعت مهلت</label>
                            <input type="time" value={deadlineTime} onChange={(e) => setDeadlineTime(e.target.value)} className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 dark:text-white" />
                        </div>
                    </div>

                    <div className="text-xs">
                        <label className="block font-bold text-slate-600 dark:text-slate-300 mb-1">شرح کامل درخواست / شکایت</label>
                        <textarea rows={2} value={description} onChange={(e) => setDescription(e.target.value)} placeholder="جزئیات اظهارات مشتری..." className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 dark:text-white" />
                    </div>

                    <div className="p-3 rounded-xl bg-emerald-50/60 dark:bg-emerald-950/20 border border-emerald-200/70 dark:border-emerald-900 space-y-3 text-xs">
                        <div>
                            <label className="block font-bold text-emerald-800 dark:text-emerald-300 mb-1">نتیجه رسیدگی و اقدام انجام‌شده</label>
                            <textarea rows={2} value={resolutionOutcome} onChange={(e) => setResolutionOutcome(e.target.value)} placeholder="نتیجه پیگیری، پاسخ ارائه‌شده به مشتری یا اقدام اصلاحی..." className="w-full px-3 py-2 rounded-xl border border-emerald-200 dark:border-emerald-800 bg-white dark:bg-slate-800 dark:text-white" />
                        </div>
                        <div>
                            <div className="flex items-center justify-between mb-1.5">
                                <span className="font-bold text-emerald-800 dark:text-emerald-300 flex items-center gap-1">
                                    <Smile className="w-4 h-4" />
                                    ثبت رضایت مشتری از نتیجه رسیدگی (مقیاس ۰ تا ۱۰)
                                </span>
                                {satisfactionScore !== null && (
                                    <button type="button" onClick={() => setSatisfactionScore(null)} className="text-[11px] text-slate-500 underline">
                                        پاک کردن امتیاز
                                    </button>
                                )}
                            </div>
                            <div className="flex flex-wrap gap-1">
                                {Array.from({ length: 11 }, (_, i) => i).map((score) => (
                                    <button
                                        key={score}
                                        type="button"
                                        onClick={() => setSatisfactionScore(score)}
                                        className={`w-8 h-8 rounded-lg font-bold border transition ${
                                            satisfactionScore === score
                                                ? 'bg-emerald-600 border-emerald-600 text-white shadow-sm'
                                                : 'bg-white dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-emerald-50'
                                        }`}
                                    >
                                        {score.toLocaleString('fa-IR')}
                                    </button>
                                ))}
                            </div>
                            {satisfactionScore !== null && (
                                <input
                                    value={satisfactionNote}
                                    onChange={(e) => setSatisfactionNote(e.target.value)}
                                    placeholder="یادداشت رضایت مشتری (اختیاری)..."
                                    className="w-full mt-2 px-3 py-1.5 rounded-xl border border-emerald-200 dark:border-emerald-800 bg-white dark:bg-slate-800 dark:text-white"
                                />
                            )}
                        </div>
                    </div>

                    <div className="flex justify-end gap-2">
                        <button type="button" onClick={resetForm} className="px-4 py-2 rounded-xl text-xs font-bold bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300">انصراف</button>
                        <button type="submit" disabled={saving} className="px-5 py-2 rounded-xl text-xs font-black bg-indigo-600 hover:bg-indigo-700 text-white flex items-center gap-1.5">
                            <Save className="w-4 h-4" />
                            <span>{saving ? 'در حال ذخیره...' : 'ذخیره پرونده'}</span>
                        </button>
                    </div>
                </form>
            )}

            {/* List */}
            {userTickets.length === 0 ? (
                <div className="bg-white dark:bg-slate-900 p-8 rounded-2xl border border-dashed border-slate-300 dark:border-slate-700 text-center text-xs text-slate-400">
                    هیچ درخواست یا شکایتی برای این مشتری ثبت نشده است.
                </div>
            ) : (
                <div className="space-y-3">
                    {userTickets.map((t) => {
                        const sla = evaluateTicketSla(t);
                        return (
                            <div key={t.id} className={`bg-white dark:bg-slate-900 p-4 rounded-2xl border space-y-2.5 shadow-2xs ${
                                sla.isOverdue
                                    ? 'border-rose-300 dark:border-rose-800 bg-rose-50/20'
                                    : 'border-slate-200 dark:border-slate-800'
                            }`}>
                                <div className="flex flex-wrap items-start justify-between gap-2">
                                    <div>
                                        <div className="flex flex-wrap items-center gap-1.5">
                                            <span className="font-mono text-[10px] px-2 py-0.5 rounded-md bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 font-bold">
                                                {t.ticketCode}
                                            </span>
                                            <span className={`text-[10px] px-2 py-0.5 rounded-full font-black ${
                                                t.type === 'COMPLAINT' ? 'bg-rose-100 text-rose-700' : 'bg-sky-100 text-sky-700'
                                            }`}>
                                                {t.type === 'COMPLAINT' ? 'شکایت' : 'درخواست'}
                                            </span>
                                            <span className="text-[10px] px-2 py-0.5 rounded-full font-bold bg-indigo-50 text-indigo-700">
                                                {STATUS_LABELS[t.status]}
                                            </span>
                                            <span className="text-[10px] px-2 py-0.5 rounded-full font-bold bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300">
                                                اولویت: {PRIORITY_LABELS[t.priority]}
                                            </span>
                                        </div>
                                        <h5 className="font-black text-sm text-slate-800 dark:text-white mt-1.5">{t.subject}</h5>
                                    </div>
                                    <div className="flex items-center gap-1">
                                        <button type="button" onClick={() => openEditForm(t)} className="p-1.5 rounded-lg text-slate-400 hover:text-indigo-600 hover:bg-indigo-50" title="ویرایش / رسیدگی">
                                            <Edit2 className="w-4 h-4" />
                                        </button>
                                        <button type="button" onClick={() => handleDelete(t.id)} className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50" title="حذف">
                                            <Trash2 className="w-4 h-4" />
                                        </button>
                                    </div>
                                </div>

                                {t.description && (
                                    <p className="text-xs text-slate-600 dark:text-slate-300">{t.description}</p>
                                )}

                                <div className="flex flex-wrap items-center gap-3 text-[11px] text-slate-500">
                                    <span className="flex items-center gap-1 font-bold text-slate-700 dark:text-slate-200">
                                        <UserCheck className="w-3.5 h-3.5 text-indigo-500" />
                                        مسئول: {t.assigneeName}
                                    </span>
                                    {t.responseDeadlineDate && (
                                        <span className="flex items-center gap-1">
                                            <Clock className="w-3.5 h-3.5 text-slate-400" />
                                            مهلت پاسخ: {t.responseDeadlineDate} {t.responseDeadlineTime || ''}
                                        </span>
                                    )}
                                    <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-lg font-bold ${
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
                                </div>

                                {t.resolutionOutcome && (
                                    <div className="p-2.5 rounded-xl bg-emerald-50/70 dark:bg-emerald-950/30 border border-emerald-200/60 text-xs text-emerald-900 dark:text-emerald-200">
                                        <span className="font-black">نتیجه رسیدگی: </span>
                                        {t.resolutionOutcome}
                                    </div>
                                )}

                                {typeof t.satisfactionScore === 'number' && (
                                    <div className="text-xs font-bold text-indigo-700 dark:text-indigo-300 flex items-center gap-1.5">
                                        <Smile className="w-4 h-4" />
                                        <span>امتیاز رضایت مشتری: {t.satisfactionScore.toLocaleString('fa-IR')} از ۱۰</span>
                                        {t.satisfactionNote && <span className="text-slate-500 font-normal">({t.satisfactionNote})</span>}
                                    </div>
                                )}
                            </div>
                        );
                    })}
                </div>
            )}
        </div>
    );
};
