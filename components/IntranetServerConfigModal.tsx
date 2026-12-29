import React, { useState, useEffect, forwardRef, useImperativeHandle } from 'react';
import {
    DEFAULT_AI_CHAT_WEBHOOK_URL,
    DEFAULT_API_BASE_URL,
    RUNTIME_CONFIG_UPDATED_EVENT,
    getRuntimeConfig,
    loadRuntimeConfigFromDb,
    resetRuntimeConfig,
    resetRuntimeConfigInDb,
    saveRuntimeConfig,
    saveRuntimeConfigToDb,
    testApiConnection,
    type ConnectionTestResult,
} from '../utils/runtimeConfig';
import { Server, Wifi, CheckCircle2, XCircle, RotateCcw, RefreshCw, X } from 'lucide-react';

export interface IntranetServerConfigPanelHandle {
    saveToDb: () => Promise<void>;
}

interface IntranetServerConfigPanelProps {
    /** Called after config is saved and user wants to reload/apply */
    onSaved?: () => void;
    /** When true, saves to DB and updates state inline without reloading the page */
    disableReloadOnSave?: boolean;
    /** Optional toast notification callback */
    onNotify?: (message: string, type: 'success' | 'error') => void;
    compact?: boolean;
}

const hasAuthSession = (): boolean => {
    if (typeof window === 'undefined') return false;
    try {
        return Boolean(localStorage.getItem('authToken') || sessionStorage.getItem('authToken'));
    } catch {
        return false;
    }
};

export const IntranetServerConfigPanel = forwardRef<IntranetServerConfigPanelHandle, IntranetServerConfigPanelProps>(({
    onSaved,
    disableReloadOnSave = false,
    onNotify,
    compact = false,
}, ref) => {
    const [apiBaseUrl, setApiBaseUrl] = useState(DEFAULT_API_BASE_URL);
    const [aiChatWebhookUrl, setAiChatWebhookUrl] = useState(DEFAULT_AI_CHAT_WEBHOOK_URL);
    const [useServerProxy, setUseServerProxy] = useState(true);
    const [intranetMode, setIntranetMode] = useState(false);
    const [testing, setTesting] = useState(false);
    const [saving, setSaving] = useState(false);
    const [resetting, setResetting] = useState(false);
    const [testResult, setTestResult] = useState<ConnectionTestResult | null>(null);
    const [saveFeedback, setSaveFeedback] = useState<{ ok: boolean; message: string } | null>(null);

    const applyConfigToForm = (cfg: ReturnType<typeof getRuntimeConfig>) => {
        setApiBaseUrl(cfg.apiBaseUrl);
        setAiChatWebhookUrl(cfg.aiChatWebhookUrl);
        setUseServerProxy(cfg.useServerProxy);
        setIntranetMode(cfg.intranetMode);
    };

    useEffect(() => {
        applyConfigToForm(getRuntimeConfig());

        let active = true;
        if (hasAuthSession()) {
            loadRuntimeConfigFromDb()
                .then((cfg) => {
                    if (active) applyConfigToForm(cfg);
                })
                .catch(() => {
                    // keep local/server default silently if DB read fails
                });
        }

        const handleUpdated = () => {
            if (active) applyConfigToForm(getRuntimeConfig());
        };
        window.addEventListener(RUNTIME_CONFIG_UPDATED_EVENT, handleUpdated);
        return () => {
            active = false;
            window.removeEventListener(RUNTIME_CONFIG_UPDATED_EVENT, handleUpdated);
        };
    }, []);

    const performSave = async (notifyReload = true): Promise<void> => {
        setSaving(true);
        setSaveFeedback(null);
        try {
            const payload = {
                apiBaseUrl,
                aiChatWebhookUrl,
                useServerProxy,
                intranetMode,
            };
            if (hasAuthSession()) {
                const applied = await saveRuntimeConfigToDb(payload);
                applyConfigToForm(applied);
                const msg = 'تنظیمات اتصال سرور در دیتابیس ذخیره شد.';
                setSaveFeedback({ ok: true, message: msg });
                onNotify?.(msg, 'success');
            } else {
                const applied = saveRuntimeConfig(payload);
                applyConfigToForm(applied);
                const msg = 'تنظیمات اتصال سرور در مرورگر ذخیره شد.';
                setSaveFeedback({ ok: true, message: msg });
                onNotify?.(msg, 'success');
            }
            if (notifyReload) {
                if (onSaved) {
                    onSaved();
                } else if (!disableReloadOnSave) {
                    window.location.reload();
                }
            }
        } catch (err: any) {
            const msg = err?.message || 'خطا در ذخیره تنظیمات اتصال سرور در دیتابیس.';
            setSaveFeedback({ ok: false, message: msg });
            onNotify?.(msg, 'error');
            throw err;
        } finally {
            setSaving(false);
        }
    };

    useImperativeHandle(ref, () => ({
        saveToDb: async () => {
            await performSave(false);
        },
    }));

    const handleTest = async () => {
        setTesting(true);
        setTestResult(null);
        const res = await testApiConnection(apiBaseUrl, useServerProxy);
        setTestResult(res);
        setTesting(false);
    };

    const handleSave = async () => {
        try {
            await performSave(true);
        } catch {
            // error already shown in inline feedback and optional toast
        }
    };

    const handleReset = async () => {
        setResetting(true);
        setSaveFeedback(null);
        setTestResult(null);
        try {
            if (hasAuthSession()) {
                const cfg = await resetRuntimeConfigInDb();
                applyConfigToForm(cfg);
                const msg = 'تنظیمات اتصال سرور در دیتابیس به حالت پیش‌فرض بازنشانی شد.';
                setSaveFeedback({ ok: true, message: msg });
                onNotify?.(msg, 'success');
            } else {
                const cfg = resetRuntimeConfig();
                applyConfigToForm(cfg);
                setSaveFeedback({ ok: true, message: 'تنظیمات اتصال سرور به حالت پیش‌فرض بازنشانی شد.' });
            }
        } catch (err: any) {
            const msg = err?.message || 'خطا در بازنشانی تنظیمات اتصال سرور.';
            setSaveFeedback({ ok: false, message: msg });
            onNotify?.(msg, 'error');
        } finally {
            setResetting(false);
        }
    };

    return (
        <div className={compact ? 'space-y-4 text-xs' : 'space-y-4 text-sm'}>
            <div className="flex items-start gap-3 p-3 rounded-xl bg-sky-50 dark:bg-sky-950/30 border border-sky-200 dark:border-sky-800/60">
                <Server className="w-5 h-5 text-sky-600 dark:text-sky-400 shrink-0 mt-0.5" />
                <p className="text-xs text-sky-900 dark:text-sky-200 leading-relaxed">
                    به‌صورت پیش‌فرض همه درخواست‌ها از طریق پراکسی امن سرور داخلی (<span dir="ltr">/api/proxy</span>) ارسال می‌شوند تا آدرس سرور مرکزی در مرورگر نمایش داده نشود و خطای CORS وجود نداشته باشد.
                </p>
            </div>

            <div className="space-y-3">
                <div>
                    <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">
                        آدرس پایه سرور API (در حالت پراکسی روی <span dir="ltr">/api/proxy</span> بماند)
                    </label>
                    <input
                        type="text"
                        dir="ltr"
                        value={apiBaseUrl}
                        onChange={(e) => setApiBaseUrl(e.target.value)}
                        placeholder="/api/proxy"
                        className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 text-slate-900 dark:text-white font-mono text-xs"
                    />
                </div>

                <div>
                    <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">
                        آدرس وب‌هوک چت هوشمند (در حالت پراکسی روی <span dir="ltr">/api/proxy-ai-chat</span> بماند)
                    </label>
                    <input
                        type="text"
                        dir="ltr"
                        value={aiChatWebhookUrl}
                        onChange={(e) => setAiChatWebhookUrl(e.target.value)}
                        placeholder="/api/proxy-ai-chat"
                        className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 text-slate-900 dark:text-white font-mono text-xs"
                    />
                </div>

                <label className="flex items-center justify-between gap-3 p-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900/50 cursor-pointer">
                    <div>
                        <div className="text-xs font-bold text-slate-800 dark:text-slate-100">
                            حالت اینترانت مستقل (Intranet / LAN Mode)
                        </div>
                        <div className="text-[11px] text-slate-500">
                            اجازه ارسال درخواست حتی زمانی که مرورگر وضعیت آفلاین اینترنتی گزارش می‌دهد
                        </div>
                    </div>
                    <input
                        type="checkbox"
                        checked={intranetMode}
                        onChange={(e) => setIntranetMode(e.target.checked)}
                        className="w-4 h-4 rounded text-sky-600"
                    />
                </label>

                <label className="flex items-center justify-between gap-3 p-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900/50 cursor-pointer">
                    <div>
                        <div className="text-xs font-bold text-slate-800 dark:text-slate-100">
                            عبور درخواست‌ها از پروکسی سرور داخلی (<span dir="ltr">/api/proxy</span>)
                        </div>
                        <div className="text-[11px] text-slate-500">
                            مناسب زمانی که فقط سرور برنامه به API دسترسی دارد یا خطای CORS وجود دارد
                        </div>
                    </div>
                    <input
                        type="checkbox"
                        checked={useServerProxy}
                        onChange={(e) => setUseServerProxy(e.target.checked)}
                        className="w-4 h-4 rounded text-emerald-600"
                    />
                </label>
            </div>

            {testResult && (
                <div
                    className={`flex items-center gap-2 p-2.5 rounded-xl text-xs font-bold border ${
                        testResult.ok
                            ? 'bg-emerald-50 dark:bg-emerald-950/30 border-emerald-200 dark:border-emerald-800 text-emerald-700 dark:text-emerald-300'
                            : 'bg-rose-50 dark:bg-rose-950/30 border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-300'
                    }`}
                >
                    {testResult.ok ? <CheckCircle2 className="w-4 h-4 shrink-0" /> : <XCircle className="w-4 h-4 shrink-0" />}
                    <span>{testResult.message}</span>
                </div>
            )}

            {saveFeedback && (
                <div
                    className={`flex items-center gap-2 p-2.5 rounded-xl text-xs font-bold border ${
                        saveFeedback.ok
                            ? 'bg-emerald-50 dark:bg-emerald-950/30 border-emerald-200 dark:border-emerald-800 text-emerald-700 dark:text-emerald-300'
                            : 'bg-rose-50 dark:bg-rose-950/30 border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-300'
                    }`}
                >
                    {saveFeedback.ok ? <CheckCircle2 className="w-4 h-4 shrink-0" /> : <XCircle className="w-4 h-4 shrink-0" />}
                    <span>{saveFeedback.message}</span>
                </div>
            )}

            <div className="flex flex-wrap items-center justify-between gap-2 pt-2">
                <div className="flex items-center gap-2">
                    <button
                        type="button"
                        onClick={handleTest}
                        disabled={testing || saving || resetting}
                        className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-bold bg-slate-100 dark:bg-slate-700 hover:bg-slate-200 dark:hover:bg-slate-600 text-slate-800 dark:text-slate-100 disabled:opacity-60"
                    >
                        {testing ? <RefreshCw className="w-3.5 h-3.5 animate-spin" /> : <Wifi className="w-3.5 h-3.5" />}
                        تست اتصال
                    </button>
                    <button
                        type="button"
                        onClick={handleReset}
                        disabled={saving || resetting}
                        className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-bold text-slate-500 hover:text-slate-700 dark:hover:text-slate-200 disabled:opacity-60"
                    >
                        <RotateCcw className={`w-3.5 h-3.5 ${resetting ? 'animate-spin' : ''}`} />
                        پیش‌فرض
                    </button>
                </div>

                <button
                    type="button"
                    onClick={handleSave}
                    disabled={saving || resetting}
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-bold bg-sky-600 hover:bg-sky-700 text-white shadow-sm disabled:opacity-60"
                >
                    {saving && <RefreshCw className="w-3.5 h-3.5 animate-spin" />}
                    ذخیره و اعمال
                </button>
            </div>
        </div>
    );
});

IntranetServerConfigPanel.displayName = 'IntranetServerConfigPanel';

interface IntranetServerConfigModalProps {
    isOpen: boolean;
    onClose: () => void;
}

const IntranetServerConfigModal: React.FC<IntranetServerConfigModalProps> = ({ isOpen, onClose }) => {
    if (!isOpen) return null;
    return (
        <div
            className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-sm"
            onClick={onClose}
        >
            <div
                className="bg-white dark:bg-slate-800 rounded-2xl border border-slate-200 dark:border-slate-700 shadow-2xl w-full max-w-lg p-5 space-y-4"
                onClick={(e) => e.stopPropagation()}
            >
                <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-700 pb-3">
                    <h3 className="text-sm font-black text-slate-800 dark:text-white flex items-center gap-2">
                        <Server className="w-4 h-4 text-sky-600" />
                        تنظیمات اتصال سرور و حالت اینترانت مستقل
                    </h3>
                    <button
                        type="button"
                        onClick={onClose}
                        className="p-1.5 rounded-lg text-slate-400 hover:text-slate-600 hover:bg-slate-100 dark:hover:bg-slate-700"
                        aria-label="بستن"
                    >
                        <X className="w-4 h-4" />
                    </button>
                </div>
                <IntranetServerConfigPanel compact onSaved={() => window.location.reload()} />
            </div>
        </div>
    );
};

export default IntranetServerConfigModal;
