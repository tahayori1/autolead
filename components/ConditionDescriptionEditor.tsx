import React, { useRef, useState } from 'react';
import { ClipboardPaste, Eye, Code2, Trash2, Eraser, Table as TableIcon, CheckCircle2, Info } from 'lucide-react';
import {
    cleanPastedEmailHtml,
    descriptionHasTable,
    stripDescriptionToPlainText,
} from '../utils/conditionDescription';
import RichDescription from './RichDescription';

interface ConditionDescriptionEditorProps {
    label: string;
    value: string;
    onChange: (nextValue: string) => void;
    placeholder?: string;
    rows?: number;
    helperText?: string;
    accent?: 'indigo' | 'amber' | 'sky';
    badgeText?: string;
}

const ConditionDescriptionEditor: React.FC<ConditionDescriptionEditorProps> = ({
    label,
    value,
    onChange,
    placeholder = 'متن یا جدول را مستقیم از ایمیل، اکسل یا کلیپبورد اینجا Paste (Ctrl+V) کنید...',
    rows = 4,
    helperText,
    accent = 'indigo',
    badgeText,
}) => {
    const textareaRef = useRef<HTMLTextAreaElement | null>(null);
    const hasTable = descriptionHasTable(value);
    const [mode, setMode] = useState<'edit' | 'preview'>(() => (hasTable ? 'preview' : 'edit'));
    const [notice, setNotice] = useState<{ text: string; isError?: boolean } | null>(null);

    const flashNotice = (text: string, isError = false) => {
        setNotice({ text, isError });
        window.setTimeout(() => setNotice(null), 4000);
    };

    const applyCleanedPaste = (html: string, plainText: string, append = false) => {
        const cleaned = cleanPastedEmailHtml(html, plainText);
        if (!cleaned) {
            flashNotice('محتوای قابل چسباندن در کلیپبورد یافت نشد.', true);
            return;
        }
        const nextHasTable = descriptionHasTable(cleaned);
        if (append && value.trim()) {
            onChange(`${value.trim()}\n${cleaned}`);
        } else {
            onChange(cleaned);
        }
        if (nextHasTable) {
            setMode('preview');
            flashNotice('جدول با موفقیت حفظ شد و فونت‌ها، رنگ‌ها و استایل‌های اضافه حذف شدند.');
        } else {
            flashNotice('متن با موفقیت و بدون فونت/استایل اضافه چسبانده شد.');
        }
    };

    const handlePasteEvent = (e: React.ClipboardEvent<HTMLTextAreaElement | HTMLDivElement>) => {
        const clipboard = e.clipboardData;
        if (!clipboard) return;
        const html = clipboard.getData('text/html') || '';
        const plain = clipboard.getData('text/plain') || '';
        if (!html && !plain) return;

        // Only intercept when HTML contains formatting/tables OR plain text looks like a TSV/pipe table
        const plainLooksLikeTable =
            (plain.includes('\t') && plain.split('\n').filter((l) => l.includes('\t')).length >= 2) ||
            (plain.includes('|') && plain.split('\n').filter((l) => l.split('|').length >= 3).length >= 2);
        const htmlHasTableOrMarkup = /<table\b|<div\b|<p\b|<span\b|<font\b|<style\b/i.test(html);

        if (htmlHasTableOrMarkup || plainLooksLikeTable) {
            e.preventDefault();
            const cleaned = cleanPastedEmailHtml(html, plain);
            const cleanedHasTable = descriptionHasTable(cleaned);

            if (e.currentTarget instanceof HTMLTextAreaElement) {
                const el = e.currentTarget;
                const start = el.selectionStart ?? value.length;
                const end = el.selectionEnd ?? value.length;
                const prefix = value.slice(0, start);
                const suffix = value.slice(end);
                const spacerBefore = prefix && !prefix.endsWith('\n') && cleanedHasTable ? '\n' : '';
                const spacerAfter = suffix && !suffix.startsWith('\n') && cleanedHasTable ? '\n' : '';
                onChange(`${prefix}${spacerBefore}${cleaned}${spacerAfter}${suffix}`);
            } else {
                applyCleanedPaste(html, plain, Boolean(value.trim()));
                return;
            }

            if (cleanedHasTable) {
                setMode('preview');
                flashNotice('جدول ایمیل/اکسل حفظ شد و فونت و استایل‌های اضافه پاکسازی شدند.');
            } else {
                flashNotice('متن ایمیل بدون فونت و قالب‌بندی اضافه درج شد.');
            }
        }
    };

    const handleClipboardButtonClick = async () => {
        if (typeof navigator === 'undefined' || !navigator.clipboard) {
            textareaRef.current?.focus();
            flashNotice('مرورگر دسترسی مستقیم به کلیپبورد را نداد؛ داخل کادر کلیک کرده و Ctrl+V بزنید.', true);
            return;
        }

        // 1. Prefer rich clipboard.read() so HTML tables from Gmail/Outlook/Excel are preserved
        if (typeof navigator.clipboard.read === 'function') {
            try {
                const items = await navigator.clipboard.read();
                let html = '';
                let plain = '';
                for (const item of items) {
                    if (item.types.includes('text/html') && !html) {
                        const blob = await item.getType('text/html');
                        html = await blob.text();
                    }
                    if (item.types.includes('text/plain') && !plain) {
                        const blob = await item.getType('text/plain');
                        plain = await blob.text();
                    }
                }
                if (html || plain) {
                    applyCleanedPaste(html, plain, false);
                    return;
                }
            } catch {
                // Fall back to readText()
            }
        }

        // 2. Fallback to plain text clipboard read
        if (typeof navigator.clipboard.readText === 'function') {
            try {
                const text = await navigator.clipboard.readText();
                if (text) {
                    applyCleanedPaste('', text, false);
                    return;
                }
            } catch {
                setMode('edit');
                textareaRef.current?.focus();
                flashNotice('برای چسباندن از ایمیل، داخل کادر کلیک کرده و کلیدهای Ctrl+V (یا Command+V) را بزنید.', true);
                return;
            }
        }

        setMode('edit');
        textareaRef.current?.focus();
        flashNotice('داخل کادر کلیک کرده و Ctrl+V را بزنید.', true);
    };

    const handleStripToPlain = () => {
        if (!value.trim()) return;
        const plain = stripDescriptionToPlainText(value);
        onChange(plain);
        setMode('edit');
        flashNotice('تمامی تگ‌های جدول و قالب‌بندی حذف و به متن ساده تبدیل شدند.');
    };

    const accentBorder =
        accent === 'amber'
            ? 'border-amber-200 dark:border-amber-800/60 bg-amber-50/40 dark:bg-amber-950/20'
            : accent === 'sky'
            ? 'border-sky-200 dark:border-sky-800/60 bg-sky-50/40 dark:bg-sky-950/20'
            : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800/60';

    const accentBtn =
        accent === 'amber'
            ? 'bg-amber-600 hover:bg-amber-700 text-white'
            : accent === 'sky'
            ? 'bg-sky-600 hover:bg-sky-700 text-white'
            : 'bg-indigo-600 hover:bg-indigo-700 text-white';

    return (
        <div className="space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2">
                    <label className="text-xs font-bold text-slate-700 dark:text-slate-200">
                        {label}
                    </label>
                    {badgeText && (
                        <span className="text-[10px] font-black px-2 py-0.5 rounded-full bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300 border border-amber-200 dark:border-amber-800">
                            {badgeText}
                        </span>
                    )}
                    {hasTable && (
                        <span className="inline-flex items-center gap-1 text-[10px] font-bold px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800">
                            <TableIcon className="w-3 h-3" />
                            حاوی جدول
                        </span>
                    )}
                </div>

                {/* Toolbar */}
                <div className="flex flex-wrap items-center gap-1.5">
                    <button
                        type="button"
                        onClick={handleClipboardButtonClick}
                        className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-[11px] font-bold transition shadow-2xs ${accentBtn}`}
                        title="چسباندن مستقیم از ایمیل یا اکسل (حفظ جدول و حذف فونت و رنگ)"
                    >
                        <ClipboardPaste className="w-3.5 h-3.5" />
                        <span>چسباندن از ایمیل / کلیپبورد</span>
                    </button>

                    {value.trim() && (
                        <>
                            <button
                                type="button"
                                onClick={() => setMode((m) => (m === 'preview' ? 'edit' : 'preview'))}
                                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-[11px] font-bold bg-slate-100 hover:bg-slate-200 dark:bg-slate-700 dark:hover:bg-slate-600 text-slate-700 dark:text-slate-200 transition"
                            >
                                {mode === 'preview' ? (
                                    <>
                                        <Code2 className="w-3.5 h-3.5" />
                                        <span>ویرایش متن</span>
                                    </>
                                ) : (
                                    <>
                                        <Eye className="w-3.5 h-3.5" />
                                        <span>پیش‌نمایش جدول</span>
                                    </>
                                )}
                            </button>

                            {hasTable && (
                                <button
                                    type="button"
                                    onClick={handleStripToPlain}
                                    className="inline-flex items-center gap-1 px-2 py-1.5 rounded-lg text-[11px] font-bold bg-slate-100 hover:bg-slate-200 dark:bg-slate-700 dark:hover:bg-slate-600 text-slate-600 dark:text-slate-300 transition"
                                    title="حذف ساختار جدول و تبدیل به متن ساده"
                                >
                                    <Eraser className="w-3.5 h-3.5" />
                                    <span>متن ساده</span>
                                </button>
                            )}

                            <button
                                type="button"
                                onClick={() => {
                                    onChange('');
                                    setMode('edit');
                                }}
                                className="inline-flex items-center gap-1 p-1.5 rounded-lg text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 transition"
                                title="پاک کردن توضیحات"
                            >
                                <Trash2 className="w-3.5 h-3.5" />
                            </button>
                        </>
                    )}
                </div>
            </div>

            {notice && (
                <div
                    className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-[11px] font-bold border ${
                        notice.isError
                            ? 'bg-amber-50 dark:bg-amber-950/40 text-amber-800 dark:text-amber-200 border-amber-200 dark:border-amber-800'
                            : 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800'
                    }`}
                >
                    {notice.isError ? <Info className="w-3.5 h-3.5 shrink-0" /> : <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />}
                    <span>{notice.text}</span>
                </div>
            )}

            <div className={`rounded-xl border p-2.5 transition ${accentBorder}`}>
                {mode === 'preview' && value.trim() ? (
                    <div
                        tabIndex={0}
                        onPaste={handlePasteEvent}
                        className="min-h-[96px] max-h-72 overflow-y-auto p-1 focus:outline-none focus:ring-2 focus:ring-sky-400 rounded-lg"
                    >
                        <RichDescription content={value} compact />
                        <p className="text-[10px] text-slate-400 mt-2">
                            برای جایگزینی با محتوای جدید ایمیل می‌توانید همین‌جا Ctrl+V بزنید یا روی «ویرایش متن» کلیک کنید.
                        </p>
                    </div>
                ) : (
                    <textarea
                        ref={textareaRef}
                        rows={rows}
                        value={value}
                        onChange={(e) => onChange(e.target.value)}
                        onPaste={handlePasteEvent}
                        placeholder={placeholder}
                        className="w-full px-2 py-1.5 text-xs bg-transparent text-slate-800 dark:text-white leading-relaxed focus:outline-none resize-y"
                    />
                )}
            </div>

            {helperText && (
                <p className="text-[10px] text-slate-400 leading-relaxed">
                    {helperText}
                </p>
            )}
        </div>
    );
};

export default ConditionDescriptionEditor;
