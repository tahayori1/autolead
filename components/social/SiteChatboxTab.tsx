import React, { useCallback, useEffect, useState } from 'react';
import { fetchOmniConfig, saveOmniConfig } from '../../services/omnichannelClient';
import { Check, Code2, Copy, Globe, Loader2, Save } from 'lucide-react';

interface SiteChatboxTabProps {
    isAdmin: boolean;
    showToast: (msg: string, type: 'success' | 'error') => void;
}

export const SiteChatboxTab: React.FC<SiteChatboxTabProps> = ({ isAdmin, showToast }) => {
    const [loading, setLoading] = useState(false);
    const [saving, setSaving] = useState(false);
    const [copied, setCopied] = useState(false);

    const [enabled, setEnabled] = useState(true);
    const [title, setTitle] = useState('پشتیبانی آنلاین');
    const [welcome, setWelcome] = useState('سلام! خوش آمدید. چطور می‌توانیم کمکتان کنیم؟');
    const [color, setColor] = useState('#0284c7');

    const load = useCallback(async () => {
        setLoading(true);
        try {
            const cfg = await fetchOmniConfig();
            setEnabled(cfg.chatboxEnabled);
            setTitle(cfg.chatboxTitle || 'پشتیبانی آنلاین');
            setWelcome(cfg.chatboxWelcome || '');
            setColor(cfg.chatboxPrimaryColor || '#0284c7');
        } catch (err) {
            showToast(err instanceof Error ? err.message : 'خطا در دریافت تنظیمات چت‌باکس', 'error');
        } finally {
            setLoading(false);
        }
    }, [showToast]);

    useEffect(() => {
        void load();
    }, [load]);

    const origin = typeof window !== 'undefined' ? window.location.origin : '';
    const embedSnippet = `<script src="${origin}/api/chatbox/widget.js" async></script>`;

    const handleSave = async (e: React.FormEvent) => {
        e.preventDefault();
        setSaving(true);
        try {
            await saveOmniConfig({
                chatboxEnabled: enabled,
                chatboxTitle: title,
                chatboxWelcome: welcome,
                chatboxPrimaryColor: color,
            });
            showToast('تنظیمات چت‌باکس سایت ذخیره شد.', 'success');
        } catch (err) {
            showToast(err instanceof Error ? err.message : 'خطا در ذخیره تنظیمات', 'error');
        } finally {
            setSaving(false);
        }
    };

    const handleCopy = async () => {
        try {
            await navigator.clipboard.writeText(embedSnippet);
            setCopied(true);
            setTimeout(() => setCopied(false), 2000);
            showToast('کد نصب چت‌باکس کپی شد.', 'success');
        } catch {
            showToast('امکان کپی خودکار نبود. کد را دستی انتخاب کنید.', 'error');
        }
    };

    if (loading) {
        return <div className="p-8 text-center text-xs text-slate-400">در حال بارگذاری...</div>;
    }

    return (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
            <form onSubmit={handleSave} className="lg:col-span-7 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl p-5 space-y-4">
                <div className="flex items-center justify-between">
                    <h3 className="text-sm font-bold text-slate-800 dark:text-white flex items-center gap-2">
                        <Globe className="w-4 h-4 text-sky-600" />
                        تنظیمات اسکریپت چت‌باکس وب‌سایت
                    </h3>
                    <label className="inline-flex items-center gap-2 text-xs font-semibold cursor-pointer">
                        <input
                            type="checkbox"
                            checked={enabled}
                            disabled={!isAdmin}
                            onChange={(e) => setEnabled(e.target.checked)}
                            className="rounded border-slate-300"
                        />
                        فعال روی سایت
                    </label>
                </div>

                <div>
                    <label className="block text-xs font-semibold mb-1.5 text-slate-700 dark:text-slate-300">عنوان پنجره چت</label>
                    <input
                        type="text"
                        value={title}
                        disabled={!isAdmin}
                        onChange={(e) => setTitle(e.target.value)}
                        className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900"
                    />
                </div>

                <div>
                    <label className="block text-xs font-semibold mb-1.5 text-slate-700 dark:text-slate-300">پیام خوش‌آمدگویی</label>
                    <textarea
                        rows={3}
                        value={welcome}
                        disabled={!isAdmin}
                        onChange={(e) => setWelcome(e.target.value)}
                        className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900"
                    />
                </div>

                <div>
                    <label className="block text-xs font-semibold mb-1.5 text-slate-700 dark:text-slate-300">رنگ اصلی ویجت</label>
                    <div className="flex items-center gap-3">
                        <input
                            type="color"
                            value={color}
                            disabled={!isAdmin}
                            onChange={(e) => setColor(e.target.value)}
                            className="w-10 h-9 rounded border border-slate-300 cursor-pointer"
                        />
                        <span className="text-xs font-mono text-slate-600 dark:text-slate-300">{color}</span>
                    </div>
                </div>

                {isAdmin && (
                    <button
                        type="submit"
                        disabled={saving}
                        className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg bg-sky-600 hover:bg-sky-700 text-white text-xs font-bold"
                    >
                        {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
                        ذخیره تنظیمات چت‌باکس
                    </button>
                )}

                <div className="pt-4 border-t border-slate-200 dark:border-slate-700 space-y-2">
                    <div className="flex items-center justify-between">
                        <span className="text-xs font-bold text-slate-700 dark:text-slate-200 flex items-center gap-1.5">
                            <Code2 className="w-4 h-4 text-sky-600" />
                            کد نصب روی سایت (قبل از تگ {'</body>'} قرار دهید)
                        </span>
                        <button
                            type="button"
                            onClick={handleCopy}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-semibold hover:bg-slate-50 dark:hover:bg-slate-700"
                        >
                            {copied ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
                            {copied ? 'کپی شد' : 'کپی کد'}
                        </button>
                    </div>
                    <pre dir="ltr" className="p-3 rounded-lg bg-slate-900 text-sky-300 text-xs font-mono overflow-x-auto">
                        {embedSnippet}
                    </pre>
                </div>
            </form>

            {/* Visual Preview */}
            <div className="lg:col-span-5 bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl p-5 flex flex-col items-center justify-center">
                <p className="text-xs text-slate-500 mb-4">پیش‌نمایش ظاهری ویجت روی وب‌سایت</p>
                <div className="w-full max-w-xs bg-white border border-slate-200 rounded-2xl overflow-hidden shadow-lg" dir="rtl">
                    <div className="px-4 py-3 text-white text-xs font-bold flex items-center justify-between" style={{ backgroundColor: color }}>
                        <span>{title || 'پشتیبانی آنلاین'}</span>
                        <span>×</span>
                    </div>
                    <div className="p-3 space-y-2.5 h-52 bg-slate-50">
                        <div className="bg-slate-200/80 text-slate-800 text-xs p-2.5 rounded-xl max-w-[85%] leading-6">
                            {welcome || 'سلام! چطور می‌توانیم کمکتان کنیم؟'}
                        </div>
                        <div className="mr-auto text-white text-xs p-2.5 rounded-xl max-w-[80%]" style={{ backgroundColor: color }}>
                            سلام، لیست موجودی خودروها چطوره؟
                        </div>
                    </div>
                    <div className="p-2 border-t border-slate-200 flex gap-1.5 bg-white">
                        <div className="flex-1 text-[11px] text-slate-400 border border-slate-200 rounded-lg px-2.5 py-1.5">
                            پیام خود را بنویسید...
                        </div>
                        <div className="text-white text-[11px] font-bold rounded-lg px-3 py-1.5" style={{ backgroundColor: color }}>
                            ارسال
                        </div>
                    </div>
                </div>
            </div>
        </div>
    );
};
