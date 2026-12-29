import React from 'react';
import { Clock, Edit3, History, UserCheck, UserPlus, X } from 'lucide-react';
import { toPersianDigits } from '../../services/bankLetterValidation';

export interface AuditHistoryEntry {
    username: string;
    fullName: string;
    action: 'create' | 'edit';
    at: string;
}

export interface AuditRecordFields {
    created_by?: string | null;
    created_by_name?: string | null;
    updated_by?: string | null;
    updated_by_name?: string | null;
    created_at?: string | null;
    updated_at?: string | null;
    createdAt?: string | null;
    updatedAt?: string | null;
    edit_history?: AuditHistoryEntry[];
}

export type AuditScopeFilter = 'all' | 'mine' | 'created_by_me' | 'edited_by_me';

export interface UniqueAuditUser {
    username: string;
    fullName: string;
}

export function normalizeAuditUsername(value?: string | null): string {
    return String(value || '').trim().toLowerCase();
}

export function getCreatorLabel(record: AuditRecordFields): string {
    return (
        String(record.created_by_name || '').trim() ||
        String(record.created_by || '').trim() ||
        'نامشخص'
    );
}

export function getEditorLabel(record: AuditRecordFields): string {
    return (
        String(record.updated_by_name || '').trim() ||
        String(record.updated_by || '').trim() ||
        getCreatorLabel(record)
    );
}

export function getCreatedTimestamp(record: AuditRecordFields): number {
    const raw = record.created_at || record.createdAt;
    if (!raw) return 0;
    const ms = new Date(raw).getTime();
    return Number.isFinite(ms) ? ms : 0;
}

export function getUpdatedTimestamp(record: AuditRecordFields): number {
    const raw = record.updated_at || record.updatedAt || record.created_at || record.createdAt;
    if (!raw) return 0;
    const ms = new Date(raw).getTime();
    return Number.isFinite(ms) ? ms : 0;
}

export function formatAuditDateTimeFa(raw?: string | null): string {
    if (!raw) return '—';
    const d = new Date(raw);
    if (!Number.isFinite(d.getTime())) return '—';
    try {
        return new Intl.DateTimeFormat('fa-IR', {
            year: 'numeric',
            month: '2-digit',
            day: '2-digit',
            hour: '2-digit',
            minute: '2-digit'
        }).format(d);
    } catch {
        return toPersianDigits(String(raw).slice(0, 16).replace('T', ' '));
    }
}

export function didUserCreateRecord(record: AuditRecordFields, username?: string | null): boolean {
    const target = normalizeAuditUsername(username);
    if (!target) return false;
    return normalizeAuditUsername(record.created_by) === target;
}

export function didUserEditRecord(record: AuditRecordFields, username?: string | null): boolean {
    const target = normalizeAuditUsername(username);
    if (!target) return false;
    if (normalizeAuditUsername(record.updated_by) === target && !didUserCreateRecord(record, target)) {
        return true;
    }
    if (Array.isArray(record.edit_history)) {
        return record.edit_history.some(
            (e) => e.action === 'edit' && normalizeAuditUsername(e.username) === target
        );
    }
    return false;
}

export function isUserInvolvedInRecord(record: AuditRecordFields, username?: string | null): boolean {
    const target = normalizeAuditUsername(username);
    if (!target) return false;
    if (normalizeAuditUsername(record.created_by) === target) return true;
    if (normalizeAuditUsername(record.updated_by) === target) return true;
    if (Array.isArray(record.edit_history)) {
        return record.edit_history.some((e) => normalizeAuditUsername(e.username) === target);
    }
    return false;
}

export function canUserDeleteRecord(
    record: AuditRecordFields,
    username?: string | null,
    isAdmin?: boolean
): boolean {
    if (isAdmin) return true;
    return didUserCreateRecord(record, username);
}

export function collectUniqueAuditUsers(records: AuditRecordFields[]): UniqueAuditUser[] {
    const map = new Map<string, string>();
    const add = (u?: string | null, name?: string | null) => {
        const key = normalizeAuditUsername(u);
        if (!key) return;
        const label = String(name || u || '').trim();
        if (!map.has(key) || (label && map.get(key) === key)) {
            map.set(key, label || key);
        }
    };
    for (const r of records) {
        add(r.created_by, r.created_by_name);
        add(r.updated_by, r.updated_by_name);
        if (Array.isArray(r.edit_history)) {
            for (const entry of r.edit_history) {
                add(entry.username, entry.fullName);
            }
        }
    }
    return Array.from(map.entries())
        .map(([username, fullName]) => ({ username, fullName }))
        .sort((a, b) => a.fullName.localeCompare(b.fullName, 'fa'));
}

export function getNormalizedHistory(record: AuditRecordFields): AuditHistoryEntry[] {
    if (Array.isArray(record.edit_history) && record.edit_history.length > 0) {
        return [...record.edit_history].sort(
            (a, b) => new Date(b.at).getTime() - new Date(a.at).getTime()
        );
    }
    const fallback: AuditHistoryEntry[] = [];
    const updatedRaw = record.updated_at || record.updatedAt;
    const createdRaw = record.created_at || record.createdAt;
    if (record.updated_by && normalizeAuditUsername(record.updated_by) !== normalizeAuditUsername(record.created_by)) {
        fallback.push({
            username: record.updated_by,
            fullName: record.updated_by_name || record.updated_by,
            action: 'edit',
            at: updatedRaw || createdRaw || ''
        });
    }
    if (record.created_by) {
        fallback.push({
            username: record.created_by,
            fullName: record.created_by_name || record.created_by,
            action: 'create',
            at: createdRaw || updatedRaw || ''
        });
    }
    return fallback;
}

interface AuditWorkspaceStripProps {
    record: AuditRecordFields;
    onOpenHistory: () => void;
    statusBadge?: React.ReactNode;
}

export const AuditWorkspaceStrip: React.FC<AuditWorkspaceStripProps> = ({
    record,
    onOpenHistory,
    statusBadge
}) => {
    const hasMeta = Boolean(record.created_by || record.updated_by || (record.edit_history && record.edit_history.length > 0));
    if (!hasMeta) return null;

    const historyCount = getNormalizedHistory(record).length;

    return (
        <div className="no-print bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 rounded-2xl px-4 py-2.5 flex flex-wrap items-center justify-between gap-3 text-xs">
            <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
                {statusBadge}
                <div className="flex items-center gap-1.5 text-slate-700 dark:text-slate-200">
                    <UserPlus className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                    <span className="text-slate-500 dark:text-slate-400">ایجادکننده:</span>
                    <span className="font-bold">{getCreatorLabel(record)}</span>
                    <span className="text-[11px] text-slate-400 font-mono">
                        ({formatAuditDateTimeFa(record.created_at || record.createdAt)})
                    </span>
                </div>
                <div className="flex items-center gap-1.5 text-slate-700 dark:text-slate-200">
                    <Edit3 className="w-3.5 h-3.5 text-sky-600 shrink-0" />
                    <span className="text-slate-500 dark:text-slate-400">آخرین ویرایش:</span>
                    <span className="font-bold">{getEditorLabel(record)}</span>
                    <span className="text-[11px] text-slate-400 font-mono">
                        ({formatAuditDateTimeFa(record.updated_at || record.updatedAt)})
                    </span>
                </div>
            </div>
            <button
                type="button"
                onClick={onOpenHistory}
                className="inline-flex items-center gap-1.5 px-3 py-1 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 hover:border-sky-400 text-sky-700 dark:text-sky-300 font-bold text-[11px] cursor-pointer transition-colors"
            >
                <History className="w-3.5 h-3.5" />
                <span>تاریخچه ثبت و ویرایش ({toPersianDigits(historyCount)})</span>
            </button>
        </div>
    );
};

interface AuditHistoryModalProps {
    isOpen: boolean;
    onClose: () => void;
    title: string;
    subtitle?: string;
    record: AuditRecordFields | null;
}

export const AuditHistoryModal: React.FC<AuditHistoryModalProps> = ({
    isOpen,
    onClose,
    title,
    subtitle,
    record
}) => {
    if (!isOpen || !record) return null;

    const history = getNormalizedHistory(record);
    const uniqueEditors = collectUniqueAuditUsers([record]);

    return (
        <div
            className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4 font-vazir"
            dir="rtl"
            onClick={onClose}
        >
            <div
                className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl w-full max-w-xl shadow-2xl overflow-hidden"
                onClick={(e) => e.stopPropagation()}
            >
                <div className="px-5 py-4 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between gap-3 bg-slate-50/70 dark:bg-slate-800/40">
                    <div className="flex items-center gap-2.5 min-w-0">
                        <div className="w-10 h-10 rounded-2xl bg-sky-100 dark:bg-sky-900/40 text-sky-700 dark:text-sky-300 flex items-center justify-center shrink-0">
                            <History className="w-5 h-5" />
                        </div>
                        <div className="min-w-0">
                            <h3 className="text-sm font-black text-slate-900 dark:text-white truncate">{title}</h3>
                            {subtitle && <p className="text-xs text-slate-500 dark:text-slate-400 truncate">{subtitle}</p>}
                        </div>
                    </div>
                    <button
                        type="button"
                        onClick={onClose}
                        className="p-2 rounded-xl text-slate-500 hover:bg-slate-200/70 dark:hover:bg-slate-800 cursor-pointer"
                    >
                        <X className="w-4 h-4" />
                    </button>
                </div>

                <div className="p-5 space-y-4 max-h-[70vh] overflow-y-auto">
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                        <div className="p-3 rounded-2xl bg-emerald-50/70 dark:bg-emerald-950/30 border border-emerald-200/70 dark:border-emerald-900/60 space-y-1">
                            <div className="flex items-center gap-1.5 text-emerald-700 dark:text-emerald-300 font-bold">
                                <UserPlus className="w-3.5 h-3.5" />
                                <span>کاربر ایجادکننده (ثبت اولیه)</span>
                            </div>
                            <div className="font-black text-slate-900 dark:text-white">{getCreatorLabel(record)}</div>
                            {record.created_by && (
                                <div className="text-[11px] text-slate-500 font-mono">{record.created_by}</div>
                            )}
                            <div className="text-[11px] text-slate-500 font-mono">
                                {formatAuditDateTimeFa(record.created_at || record.createdAt)}
                            </div>
                        </div>
                        <div className="p-3 rounded-2xl bg-sky-50/70 dark:bg-sky-950/30 border border-sky-200/70 dark:border-sky-900/60 space-y-1">
                            <div className="flex items-center gap-1.5 text-sky-700 dark:text-sky-300 font-bold">
                                <Edit3 className="w-3.5 h-3.5" />
                                <span>آخرین ویرایش‌کننده</span>
                            </div>
                            <div className="font-black text-slate-900 dark:text-white">{getEditorLabel(record)}</div>
                            {record.updated_by && (
                                <div className="text-[11px] text-slate-500 font-mono">{record.updated_by}</div>
                            )}
                            <div className="text-[11px] text-slate-500 font-mono">
                                {formatAuditDateTimeFa(record.updated_at || record.updatedAt)}
                            </div>
                        </div>
                    </div>

                    {uniqueEditors.length > 0 && (
                        <div className="space-y-1.5">
                            <div className="text-[11px] font-bold text-slate-500 flex items-center gap-1.5">
                                <UserCheck className="w-3.5 h-3.5" />
                                <span>کاربران دارای سابقه ثبت یا ویرایش در این پرونده</span>
                            </div>
                            <div className="flex flex-wrap gap-1.5">
                                {uniqueEditors.map((u) => (
                                    <span
                                        key={u.username}
                                        className="px-2.5 py-1 rounded-xl text-[11px] font-bold bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-700"
                                    >
                                        {u.fullName}
                                    </span>
                                ))}
                            </div>
                        </div>
                    )}

                    <div className="space-y-2">
                        <div className="text-xs font-black text-slate-800 dark:text-white flex items-center gap-1.5">
                            <Clock className="w-3.5 h-3.5 text-slate-500" />
                            <span>خط زمانی تغییرات ({toPersianDigits(history.length)} رویداد)</span>
                        </div>
                        {history.length === 0 ? (
                            <div className="text-xs text-slate-400 text-center py-6 bg-slate-50 dark:bg-slate-800/40 rounded-2xl">
                                هنوز سابقه‌ای برای این پرونده ثبت نشده است.
                            </div>
                        ) : (
                            <div className="space-y-2">
                                {history.map((entry, idx) => (
                                    <div
                                        key={`${entry.username}-${entry.at}-${idx}`}
                                        className="flex items-center justify-between gap-3 p-3 rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-800/30 text-xs"
                                    >
                                        <div className="flex items-center gap-2.5 min-w-0">
                                            <span
                                                className={`px-2 py-0.5 rounded-lg text-[10px] font-black shrink-0 ${
                                                    entry.action === 'create'
                                                        ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-900/40 dark:text-emerald-300'
                                                        : 'bg-sky-100 text-sky-800 dark:bg-sky-900/40 dark:text-sky-300'
                                                }`}
                                            >
                                                {entry.action === 'create' ? 'ثبت اولیه' : 'ویرایش'}
                                            </span>
                                            <div className="min-w-0">
                                                <div className="font-bold text-slate-900 dark:text-white truncate">
                                                    {entry.fullName || entry.username}
                                                </div>
                                                <div className="text-[10.5px] text-slate-400 font-mono truncate">
                                                    {entry.username}
                                                </div>
                                            </div>
                                        </div>
                                        <span className="text-[11px] text-slate-500 font-mono whitespace-nowrap">
                                            {formatAuditDateTimeFa(entry.at)}
                                        </span>
                                    </div>
                                ))}
                            </div>
                        )}
                    </div>
                </div>
            </div>
        </div>
    );
};
