import type {
    CustomerRequestComplaint,
    CustomerTicketStatus,
    CustomerTicketType,
    StaffUser,
} from '../types';
import { parseFlexibleDateMs, toEnglishDigits } from './customerCallAnalytics';
import { deleteSingleItemFromMysql, syncSingleItemToMysql } from '../services/mysqlAppStoreClient';

const TICKETS_STORAGE_KEY = 'autolead_crm_requests_complaints_v1';
export const CRM_TICKETS_UPDATED_EVENT = 'autolead_crm_tickets_updated';

const emitTicketsUpdated = () => {
    try {
        window.dispatchEvent(new Event(CRM_TICKETS_UPDATED_EVENT));
    } catch {
        // ignore
    }
};

export const CUSTOMER_TICKET_CATEGORIES = [
    'فروش و ثبت‌نام',
    'تحویل خودرو و مدارک',
    'خدمات پس از فروش و گارانتی',
    'مالی و واریزی',
    'برخورد پرسنل و پاسخگویی',
    'اطلاع‌رسانی و بخشنامه‌ها',
    'درخواست مشاوره / پیگیری ویژه',
    'سایر موارد',
];

export const getCustomerTickets = (): CustomerRequestComplaint[] => {
    try {
        const raw = localStorage.getItem(TICKETS_STORAGE_KEY);
        if (!raw) return [];
        const parsed = JSON.parse(raw);
        if (!Array.isArray(parsed)) return [];
        return parsed.sort((a, b) => (b.createdAtMs || 0) - (a.createdAtMs || 0));
    } catch {
        return [];
    }
};

export const saveCustomerTicket = (ticket: CustomerRequestComplaint): CustomerRequestComplaint[] => {
    const list = getCustomerTickets();
    const idx = list.findIndex((t) => t.id === ticket.id);
    const next = idx >= 0 ? list.map((t) => (t.id === ticket.id ? ticket : t)) : [ticket, ...list];
    try {
        localStorage.setItem(TICKETS_STORAGE_KEY, JSON.stringify(next));
        syncSingleItemToMysql('customer_requests_tickets', ticket);
        emitTicketsUpdated();
    } catch (e) {
        console.error('Failed saving customer ticket:', e);
    }
    return next;
};

export const deleteCustomerTicket = (id: string): CustomerRequestComplaint[] => {
    const next = getCustomerTickets().filter((t) => t.id !== id);
    try {
        localStorage.setItem(TICKETS_STORAGE_KEY, JSON.stringify(next));
        deleteSingleItemFromMysql('customer_requests_tickets', id);
        emitTicketsUpdated();
    } catch (e) {
        console.error('Failed deleting customer ticket:', e);
    }
    return next;
};

export const generateTicketCode = (type: CustomerTicketType): string => {
    const prefix = type === 'COMPLAINT' ? 'CMP' : 'REQ';
    const ts = String(Date.now()).slice(-5);
    const rand = Math.floor(10 + Math.random() * 89);
    return `${prefix}-${ts}${rand}`;
};

export const computeDeadlineMs = (dateStr?: string, timeStr?: string): number | null => {
    if (!dateStr || !dateStr.trim()) return null;
    const cleanDate = toEnglishDigits(dateStr).trim();
    const cleanTime = toEnglishDigits(timeStr || '20:00').trim() || '20:00';
    const combined = `${cleanDate} ${cleanTime}`;
    const parsed = parseFlexibleDateMs(combined);
    if (parsed !== null) return parsed;
    const baseDate = parseFlexibleDateMs(cleanDate);
    if (baseDate === null) return null;
    const parts = cleanTime.split(':');
    const hh = Number(parts[0]);
    const mm = Number(parts[1] || 0);
    if (Number.isFinite(hh) && Number.isFinite(mm)) {
        const d = new Date(baseDate);
        d.setHours(hh, mm, 0, 0);
        return d.getTime();
    }
    return baseDate;
};

export const isTicketOpen = (status: CustomerTicketStatus): boolean =>
    status === 'OPEN' || status === 'IN_PROGRESS' || status === 'WAITING_CUSTOMER';

export interface TicketSlaEvaluation {
    isOpen: boolean;
    isOverdue: boolean;
    delayMs: number;
    remainingMs: number;
    resolutionTimeMs: number | null;
    wasResolvedLate: boolean;
    label: string;
}

export const formatDurationFa = (ms: number): string => {
    const absMs = Math.max(0, Math.abs(ms));
    const totalMinutes = Math.floor(absMs / 60000);
    const days = Math.floor(totalMinutes / (60 * 24));
    const hours = Math.floor((totalMinutes % (60 * 24)) / 60);
    const mins = totalMinutes % 60;
    if (days > 0) {
        return `${days.toLocaleString('fa-IR')} روز${hours > 0 ? ` و ${hours.toLocaleString('fa-IR')} ساعت` : ''}`;
    }
    if (hours > 0) {
        return `${hours.toLocaleString('fa-IR')} ساعت${mins > 0 ? ` و ${mins.toLocaleString('fa-IR')} دقیقه` : ''}`;
    }
    return `${Math.max(1, mins).toLocaleString('fa-IR')} دقیقه`;
};

export const evaluateTicketSla = (
    ticket: CustomerRequestComplaint,
    nowMs: number = Date.now()
): TicketSlaEvaluation => {
    const open = isTicketOpen(ticket.status);
    const deadlineMs = ticket.responseDeadlineMs ?? computeDeadlineMs(ticket.responseDeadlineDate, ticket.responseDeadlineTime);
    const resolvedMs = ticket.resolvedAtMs ?? (ticket.resolvedAt ? parseFlexibleDateMs(ticket.resolvedAt) : null);
    const resolutionTimeMs =
        !open && resolvedMs !== null && ticket.createdAtMs
            ? Math.max(0, resolvedMs - ticket.createdAtMs)
            : null;

    if (open) {
        if (deadlineMs === null) {
            return {
                isOpen: true,
                isOverdue: false,
                delayMs: 0,
                remainingMs: 0,
                resolutionTimeMs: null,
                wasResolvedLate: false,
                label: 'مهلت ثبت نشده',
            };
        }
        const diff = deadlineMs - nowMs;
        if (diff < 0) {
            const delay = Math.abs(diff);
            return {
                isOpen: true,
                isOverdue: true,
                delayMs: delay,
                remainingMs: 0,
                resolutionTimeMs: null,
                wasResolvedLate: false,
                label: `${formatDurationFa(delay)} تأخیر از مهلت پاسخ`,
            };
        }
        return {
            isOpen: true,
            isOverdue: false,
            delayMs: 0,
            remainingMs: diff,
            resolutionTimeMs: null,
            wasResolvedLate: false,
            label: `${formatDurationFa(diff)} مانده تا مهلت`,
        };
    }

    // Resolved / Closed
    const wasLate = Boolean(deadlineMs !== null && resolvedMs !== null && resolvedMs > deadlineMs);
    const lateDuration = wasLate && deadlineMs !== null && resolvedMs !== null ? resolvedMs - deadlineMs : 0;
    return {
        isOpen: false,
        isOverdue: false,
        delayMs: lateDuration,
        remainingMs: 0,
        resolutionTimeMs,
        wasResolvedLate: wasLate,
        label: wasLate ? `رسیدگی با ${formatDurationFa(lateDuration)} تأخیر` : 'رسیدگی در مهلت مقرر',
    };
};

export interface ComplaintsSlaSummary {
    totalTickets: number;
    complaintsCount: number;
    requestsCount: number;
    openCount: number;
    openComplaintsCount: number;
    openRequestsCount: number;
    overdueOpenCount: number;
    overdueComplaintsCount: number;
    slaCompliantResolvedCount: number;
    lateResolvedCount: number;
    slaCompliancePercent: number;
    avgResolutionHours: number | null;
    avgSatisfactionScore: number | null;
    ratedTicketsCount: number;
    assigneeStats: Array<{
        assigneeName: string;
        total: number;
        open: number;
        overdue: number;
        resolved: number;
        avgSatisfaction: number | null;
    }>;
    categoryStats: Array<{
        category: string;
        total: number;
        open: number;
        overdue: number;
    }>;
}

export const analyzeTicketsSla = (
    tickets: CustomerRequestComplaint[],
    nowMs: number = Date.now()
): ComplaintsSlaSummary => {
    let complaintsCount = 0;
    let requestsCount = 0;
    let openCount = 0;
    let openComplaintsCount = 0;
    let openRequestsCount = 0;
    let overdueOpenCount = 0;
    let overdueComplaintsCount = 0;
    let slaCompliantResolvedCount = 0;
    let lateResolvedCount = 0;
    let resolutionSumMs = 0;
    let resolutionCount = 0;
    let satisfactionSum = 0;
    let ratedTicketsCount = 0;

    const assigneeMap = new Map<
        string,
        {
            total: number;
            open: number;
            overdue: number;
            resolved: number;
            satSum: number;
            satCount: number;
        }
    >();
    const categoryMap = new Map<string, { total: number; open: number; overdue: number }>();

    tickets.forEach((t) => {
        if (t.type === 'COMPLAINT') complaintsCount += 1;
        else requestsCount += 1;

        const sla = evaluateTicketSla(t, nowMs);
        if (sla.isOpen) {
            openCount += 1;
            if (t.type === 'COMPLAINT') openComplaintsCount += 1;
            else openRequestsCount += 1;
            if (sla.isOverdue) {
                overdueOpenCount += 1;
                if (t.type === 'COMPLAINT') overdueComplaintsCount += 1;
            }
        } else {
            if (sla.wasResolvedLate) lateResolvedCount += 1;
            else slaCompliantResolvedCount += 1;
            if (sla.resolutionTimeMs !== null) {
                resolutionSumMs += sla.resolutionTimeMs;
                resolutionCount += 1;
            }
        }

        if (typeof t.satisfactionScore === 'number' && Number.isFinite(t.satisfactionScore)) {
            satisfactionSum += t.satisfactionScore;
            ratedTicketsCount += 1;
        }

        const owner = (t.assigneeName || '').trim() || 'تعیین نشده';
        const oAcc = assigneeMap.get(owner) || {
            total: 0,
            open: 0,
            overdue: 0,
            resolved: 0,
            satSum: 0,
            satCount: 0,
        };
        oAcc.total += 1;
        if (sla.isOpen) {
            oAcc.open += 1;
            if (sla.isOverdue) oAcc.overdue += 1;
        } else {
            oAcc.resolved += 1;
        }
        if (typeof t.satisfactionScore === 'number' && Number.isFinite(t.satisfactionScore)) {
            oAcc.satSum += t.satisfactionScore;
            oAcc.satCount += 1;
        }
        assigneeMap.set(owner, oAcc);

        const cat = (t.category || '').trim() || 'سایر موارد';
        const cAcc = categoryMap.get(cat) || { total: 0, open: 0, overdue: 0 };
        cAcc.total += 1;
        if (sla.isOpen) {
            cAcc.open += 1;
            if (sla.isOverdue) cAcc.overdue += 1;
        }
        categoryMap.set(cat, cAcc);
    });

    const totalDecided = slaCompliantResolvedCount + lateResolvedCount + overdueOpenCount;
    const slaCompliancePercent =
        totalDecided > 0 ? Math.round((slaCompliantResolvedCount / totalDecided) * 100) : 100;

    return {
        totalTickets: tickets.length,
        complaintsCount,
        requestsCount,
        openCount,
        openComplaintsCount,
        openRequestsCount,
        overdueOpenCount,
        overdueComplaintsCount,
        slaCompliantResolvedCount,
        lateResolvedCount,
        slaCompliancePercent,
        avgResolutionHours:
            resolutionCount > 0 ? Number((resolutionSumMs / resolutionCount / 3600000).toFixed(1)) : null,
        avgSatisfactionScore:
            ratedTicketsCount > 0 ? Number((satisfactionSum / ratedTicketsCount).toFixed(1)) : null,
        ratedTicketsCount,
        assigneeStats: Array.from(assigneeMap.entries())
            .map(([assigneeName, a]) => ({
                assigneeName,
                total: a.total,
                open: a.open,
                overdue: a.overdue,
                resolved: a.resolved,
                avgSatisfaction: a.satCount > 0 ? Number((a.satSum / a.satCount).toFixed(1)) : null,
            }))
            .sort((a, b) => b.overdue - a.overdue || b.open - a.open || b.total - a.total),
        categoryStats: Array.from(categoryMap.entries())
            .map(([category, c]) => ({ category, ...c }))
            .sort((a, b) => b.total - a.total),
    };
};

export const getStaffDisplayNames = (staffUsers: StaffUser[], currentUser?: any): string[] => {
    const names = new Set<string>();
    const curName = currentUser?.full_name || currentUser?.FullName || currentUser?.username;
    if (curName && curName !== 'کاربر سیستم') names.add(curName);
    staffUsers.forEach((s) => {
        const n = (s.fullName || s.username || '').trim();
        if (n) names.add(n);
    });
    return Array.from(names).sort((a, b) => a.localeCompare(b, 'fa'));
};
