import React, { useEffect, useMemo, useState } from 'react';
import {
    X,
    Route,
    Plus,
    Trash2,
    CheckCircle2,
    AlertCircle,
    Loader2,
    Sparkles,
    Globe,
    RefreshCw,
    SlidersHorizontal,
    ChevronDown,
    ChevronUp,
    Edit3,
    Zap,
    KeyRound,
} from 'lucide-react';
import {
    createAiProvider,
    deleteAiProvider,
    fetchAiProviderModels,
    getAiProvidersState,
    setActiveAiProviderMode,
    testAiProviderConnection,
    updateAiProvider,
    type AiProviderProfile,
    type AiProviderState,
    type TestAiProviderResponse,
} from '../services/executiveAiClient';

interface AiProviderRoutingDrawerProps {
    isOpen: boolean;
    onClose: () => void;
    onStateChanged?: (state: AiProviderState) => void;
}

const PRESETS = [
    {
        id: 'liara',
        label: 'Liara AI',
        name: 'Liara AI',
        baseUrl: 'https://ai.liara.ir/api/683580a8fe913a5ae3e52a34/v1',
        chatRoute: '/chat/completions',
        modelsRoute: '/models',
        model: 'qwen/qwen3.7-flash',
        authHeaderName: 'Authorization',
        authPrefix: 'Bearer ',
    },
    {
        id: 'openrouter',
        label: 'OpenRouter',
        name: 'OpenRouter',
        baseUrl: 'https://openrouter.ai/api/v1',
        chatRoute: '/chat/completions',
        modelsRoute: '/models',
        model: 'openai/gpt-4o-mini',
        authHeaderName: 'Authorization',
        authPrefix: 'Bearer ',
    },
    {
        id: 'deepseek',
        label: 'DeepSeek',
        name: 'DeepSeek',
        baseUrl: 'https://api.deepseek.com/v1',
        chatRoute: '/chat/completions',
        modelsRoute: '/models',
        model: 'deepseek-chat',
        authHeaderName: 'Authorization',
        authPrefix: 'Bearer ',
    },
    {
        id: 'openai',
        label: 'OpenAI',
        name: 'OpenAI',
        baseUrl: 'https://api.openai.com/v1',
        chatRoute: '/chat/completions',
        modelsRoute: '/models',
        model: 'gpt-4o-mini',
        authHeaderName: 'Authorization',
        authPrefix: 'Bearer ',
    },
    {
        id: 'ollama',
        label: 'Ollama محلی',
        name: 'Ollama Local',
        baseUrl: 'http://localhost:11434/v1',
        chatRoute: '/chat/completions',
        modelsRoute: '/models',
        model: 'qwen2.5:7b',
        authHeaderName: 'Authorization',
        authPrefix: 'Bearer ',
    },
];

const emptyForm = {
    name: '',
    baseUrl: '',
    chatRoute: '/chat/completions',
    modelsRoute: '/models',
    model: '',
    apiKey: '',
    clearApiKey: false,
    authHeaderName: 'Authorization',
    authPrefix: 'Bearer ',
    customHeadersText: '',
    supportsTools: true,
    temperature: '',
    timeoutSec: '60',
    setAsActive: true,
};

const previewResolvedUrl = (baseUrl: string, route: string): string => {
    const b = baseUrl.trim().replace(/\/+$/, '');
    if (!b) return '';
    const r = route.trim();
    if (!r) return b;
    const normR = r.startsWith('/') ? r : `/${r}`;
    if (b.toLowerCase().endsWith(normR.toLowerCase())) return b;
    return `${b}${normR}`;
};

const AiProviderRoutingDrawer: React.FC<AiProviderRoutingDrawerProps> = ({
    isOpen,
    onClose,
    onStateChanged,
}) => {
    const [state, setState] = useState<AiProviderState | null>(null);
    const [loading, setLoading] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const [notice, setNotice] = useState<string | null>(null);

    const [showForm, setShowForm] = useState(false);
    const [editingId, setEditingId] = useState<string | null>(null);
    const [editingHint, setEditingHint] = useState<string>('');
    const [editingSource, setEditingSource] = useState<'db' | 'env' | 'none'>('none');
    const [form, setForm] = useState(emptyForm);
    const [showAdvanced, setShowAdvanced] = useState(false);

    const [isSaving, setIsSaving] = useState(false);
    const [isTesting, setIsTesting] = useState(false);
    const [testResult, setTestResult] = useState<TestAiProviderResponse | null>(null);
    const [fetchingModels, setFetchingModels] = useState(false);
    const [fetchedModels, setFetchedModels] = useState<string[]>([]);
    const [modelsError, setModelsError] = useState<string | null>(null);
    const [switchingId, setSwitchingId] = useState<string | null>(null);

    const resolvedPreview = useMemo(
        () => previewResolvedUrl(form.baseUrl, form.chatRoute),
        [form.baseUrl, form.chatRoute]
    );

    const loadState = async () => {
        setLoading(true);
        setError(null);
        try {
            const s = await getAiProvidersState();
            setState(s);
            onStateChanged?.(s);
        } catch (err: any) {
            setError(err?.message || 'خطا در دریافت تنظیمات سرویس‌های هوش مصنوعی');
        } finally {
            setLoading(false);
        }
    };

    useEffect(() => {
        if (isOpen) {
            loadState();
            setNotice(null);
            setTestResult(null);
            setModelsError(null);
        }
    }, [isOpen]);

    if (!isOpen) return null;

    const resetForm = () => {
        setEditingId(null);
        setEditingHint('');
        setEditingSource('none');
        setForm(emptyForm);
        setTestResult(null);
        setFetchedModels([]);
        setModelsError(null);
        setShowAdvanced(false);
    };

    const handleOpenNew = () => {
        resetForm();
        setShowForm(true);
    };

    const handleEdit = (p: AiProviderProfile) => {
        setEditingId(p.id);
        setEditingHint(p.apiKeyHint);
        setEditingSource(p.apiKeySource);
        setForm({
            name: p.name,
            baseUrl: p.baseUrl,
            chatRoute: p.chatRoute,
            modelsRoute: p.modelsRoute,
            model: p.model,
            apiKey: '',
            clearApiKey: false,
            authHeaderName: p.authHeaderName,
            authPrefix: p.authPrefix,
            customHeadersText:
                p.customHeaders && Object.keys(p.customHeaders).length
                    ? JSON.stringify(p.customHeaders, null, 2)
                    : '',
            supportsTools: p.supportsTools,
            temperature: p.temperature === null ? '' : String(p.temperature),
            timeoutSec: String(Math.round((p.timeoutMs || 60000) / 1000)),
            setAsActive: state?.activeMode === 'custom' && state?.activeProfileId === p.id,
        });
        setTestResult(null);
        setFetchedModels([]);
        setModelsError(null);
        setShowForm(true);
    };

    const applyPreset = (preset: (typeof PRESETS)[number]) => {
        setForm((prev) => ({
            ...prev,
            name: preset.name,
            baseUrl: preset.baseUrl,
            chatRoute: preset.chatRoute,
            modelsRoute: preset.modelsRoute,
            model: preset.model,
            authHeaderName: preset.authHeaderName,
            authPrefix: preset.authPrefix,
        }));
        setTestResult(null);
        setFetchedModels([]);
        setModelsError(null);
    };

    const handleSwitchActive = async (mode: 'gemini' | 'custom', profileId?: string | null) => {
        const key = mode === 'gemini' ? 'gemini' : profileId || 'custom';
        setSwitchingId(key);
        setError(null);
        setNotice(null);
        try {
            const updated = await setActiveAiProviderMode({
                activeMode: mode,
                activeProfileId: mode === 'custom' ? profileId || null : null,
            });
            setState(updated);
            onStateChanged?.(updated);
            setNotice(
                mode === 'gemini'
                    ? 'سرویس فعال روی Gemini (پیش‌فرض) قرار گرفت.'
                    : 'سرویس هوش مصنوعی سفارشی فعال شد.'
            );
        } catch (err: any) {
            setError(err?.message || 'خطا در تغییر سرویس فعال');
        } finally {
            setSwitchingId(null);
        }
    };

    const buildPayload = (activateFlag?: boolean) => {
        let customHeaders: Record<string, string> | string | undefined = undefined;
        if (form.customHeadersText.trim()) {
            try {
                customHeaders = JSON.parse(form.customHeadersText.trim());
            } catch {
                throw new Error('فیلد هدرهای سفارشی JSON معتبر نیست.');
            }
        } else {
            customHeaders = {};
        }
        return {
            name: form.name.trim(),
            baseUrl: form.baseUrl.trim(),
            chatRoute: form.chatRoute.trim() || '/chat/completions',
            modelsRoute: form.modelsRoute.trim(),
            model: form.model.trim(),
            ...(form.apiKey.trim() ? { apiKey: form.apiKey.trim() } : {}),
            ...(form.clearApiKey ? { clearApiKey: true } : {}),
            authHeaderName: form.authHeaderName.trim() || 'Authorization',
            authPrefix: form.authPrefix,
            customHeaders,
            supportsTools: form.supportsTools,
            temperature: form.temperature.trim() === '' ? null : Number(form.temperature),
            timeoutMs: Math.max(5, Math.min(180, Number(form.timeoutSec) || 60)) * 1000,
            setAsActive: activateFlag ?? form.setAsActive,
        };
    };

    const handleSave = async (activateFlag?: boolean) => {
        setError(null);
        setNotice(null);
        let payload;
        try {
            payload = buildPayload(activateFlag);
        } catch (e: any) {
            setError(e.message);
            return;
        }
        if (!payload.name || !payload.baseUrl || !payload.model) {
            setError('نام پروفایل، Base URL و نام مدل الزامی هستند.');
            return;
        }
        setIsSaving(true);
        try {
            let nextState: AiProviderState;
            if (editingId) {
                const res = await updateAiProvider(editingId, payload);
                nextState = res.state;
                if (activateFlag) {
                    nextState = await setActiveAiProviderMode({
                        activeMode: 'custom',
                        activeProfileId: res.profile.id,
                    });
                }
                setNotice('پروفایل بروزرسانی شد.');
            } else {
                const res = await createAiProvider(payload);
                nextState = res.state;
                setNotice(
                    payload.setAsActive
                        ? 'پروفایل جدید ذخیره و فعال شد.'
                        : 'پروفایل جدید ذخیره شد.'
                );
            }
            setState(nextState);
            onStateChanged?.(nextState);
            setShowForm(false);
            resetForm();
        } catch (err: any) {
            setError(err?.message || 'خطا در ذخیره پروفایل');
        } finally {
            setIsSaving(false);
        }
    };

    const handleDelete = async (id: string) => {
        setError(null);
        setNotice(null);
        try {
            const res = await deleteAiProvider(id);
            setState(res.state);
            onStateChanged?.(res.state);
            setNotice('پروفایل حذف شد.');
            if (editingId === id) {
                setShowForm(false);
                resetForm();
            }
        } catch (err: any) {
            setError(err?.message || 'خطا در حذف پروفایل');
        }
    };

    const handleTestDraft = async () => {
        setError(null);
        setTestResult(null);
        setIsTesting(true);
        try {
            const res = await testAiProviderConnection({
                profileId: editingId || undefined,
                baseUrl: form.baseUrl.trim(),
                chatRoute: form.chatRoute.trim() || '/chat/completions',
                modelsRoute: form.modelsRoute.trim(),
                model: form.model.trim(),
                ...(form.apiKey.trim() ? { apiKey: form.apiKey.trim() } : {}),
                authHeaderName: form.authHeaderName.trim() || 'Authorization',
                authPrefix: form.authPrefix,
                customHeaders: form.customHeadersText.trim() || undefined,
                timeoutMs: Math.max(5, Math.min(60, Number(form.timeoutSec) || 25)) * 1000,
            });
            setTestResult(res);
        } catch (err: any) {
            setTestResult({
                ok: false,
                latencyMs: 0,
                endpointUrl: resolvedPreview,
                model: form.model,
                error: err?.message || 'خطا در تست اتصال',
            });
        } finally {
            setIsTesting(false);
        }
    };

    const handleTestSaved = async (p: AiProviderProfile) => {
        setError(null);
        setNotice(null);
        setSwitchingId(`test-${p.id}`);
        try {
            const res = await testAiProviderConnection({ profileId: p.id });
            if (res.ok) {
                setNotice(`اتصال به «${p.name}» موفق بود (${res.latencyMs}ms): ${res.sampleReply || 'OK'}`);
            } else {
                setError(`تست اتصال «${p.name}» ناموفق بود: ${res.error || 'خطای نامشخص'}`);
            }
        } catch (err: any) {
            setError(err?.message || 'خطا در تست اتصال');
        } finally {
            setSwitchingId(null);
        }
    };

    const handleFetchModels = async () => {
        setModelsError(null);
        setFetchedModels([]);
        if (!form.baseUrl.trim()) {
            setModelsError('ابتدا Base URL را وارد کنید.');
            return;
        }
        setFetchingModels(true);
        try {
            const res = await fetchAiProviderModels({
                profileId: editingId || undefined,
                baseUrl: form.baseUrl.trim(),
                modelsRoute: form.modelsRoute.trim() || '/models',
                ...(form.apiKey.trim() ? { apiKey: form.apiKey.trim() } : {}),
                authHeaderName: form.authHeaderName.trim() || 'Authorization',
                authPrefix: form.authPrefix,
                customHeaders: form.customHeadersText.trim() || undefined,
            });
            if (res.ok && res.models.length > 0) {
                setFetchedModels(res.models);
            } else if (res.ok) {
                setModelsError('مدلی از این مسیر برگردانده نشد؛ نام مدل را دستی وارد کنید.');
            } else {
                setModelsError(res.error || 'خطا در دریافت لیست مدل‌ها');
            }
        } catch (err: any) {
            setModelsError(err?.message || 'خطا در دریافت لیست مدل‌ها');
        } finally {
            setFetchingModels(false);
        }
    };

    return (
        <div
            className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex justify-start"
            onClick={onClose}
        >
            <div
                className="w-full max-w-xl bg-white dark:bg-slate-900 h-full shadow-2xl border-l border-slate-200 dark:border-slate-800 flex flex-col"
                onClick={(e) => e.stopPropagation()}
            >
                {/* Header */}
                <div className="shrink-0 p-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2.5">
                        <div className="w-9 h-9 rounded-xl bg-sky-50 dark:bg-sky-950/60 text-sky-600 dark:text-sky-400 flex items-center justify-center">
                            <Route className="w-4 h-4" />
                        </div>
                        <div>
                            <h3 className="text-sm font-black text-slate-900 dark:text-white">
                                مسیریابی و Custom URL / Routes هوش مصنوعی
                            </h3>
                            <p className="text-[11px] text-slate-500 dark:text-slate-400">
                                انتخاب بین Gemini یا هر API سازگار با OpenAI (Liara, OpenRouter, DeepSeek, Ollama)
                            </p>
                        </div>
                    </div>
                    <button
                        type="button"
                        onClick={onClose}
                        className="p-2 rounded-xl text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
                    >
                        <X className="w-4 h-4" />
                    </button>
                </div>

                {/* Body */}
                <div className="flex-1 overflow-y-auto p-4 space-y-4">
                    {error && (
                        <div className="p-3 rounded-xl bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-800/70 text-red-700 dark:text-red-200 text-xs flex items-start gap-2">
                            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                            <span className="leading-relaxed">{error}</span>
                        </div>
                    )}
                    {notice && (
                        <div className="p-3 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800/70 text-emerald-700 dark:text-emerald-200 text-xs flex items-start gap-2">
                            <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
                            <span className="leading-relaxed">{notice}</span>
                        </div>
                    )}

                    {loading && !state ? (
                        <div className="flex items-center justify-center py-12 text-xs text-slate-500 gap-2">
                            <Loader2 className="w-4 h-4 animate-spin" />
                            <span>در حال دریافت تنظیمات...</span>
                        </div>
                    ) : !showForm ? (
                        <>
                            {/* Default Gemini Option */}
                            <div className="space-y-2">
                                <div className="text-[11px] font-black text-slate-500 dark:text-slate-400">
                                    سرویس فعال
                                </div>
                                <div
                                    className={`p-3.5 rounded-2xl border transition-colors ${
                                        state?.activeMode === 'gemini'
                                            ? 'bg-sky-50/70 dark:bg-sky-950/30 border-sky-300 dark:border-sky-700'
                                            : 'bg-slate-50/70 dark:bg-slate-800/50 border-slate-200 dark:border-slate-700'
                                    }`}
                                >
                                    <div className="flex items-center justify-between gap-2">
                                        <div className="flex items-center gap-2.5 min-w-0">
                                            <Sparkles className="w-4 h-4 text-sky-600 dark:text-sky-400 shrink-0" />
                                            <div className="min-w-0">
                                                <div className="text-xs font-black text-slate-900 dark:text-white">
                                                    Gemini (پیش‌فرض سیستم)
                                                </div>
                                                <div className="text-[11px] text-slate-500 dark:text-slate-400 font-mono truncate">
                                                    {state?.geminiModel || 'gemini-helium'} ·{' '}
                                                    {state?.geminiConfigured ? 'متصل (GEMINI_API_KEY)' : 'کلید در Secrets تنظیم نشده'}
                                                </div>
                                            </div>
                                        </div>
                                        {state?.activeMode === 'gemini' ? (
                                            <span className="text-[10px] font-black text-sky-700 dark:text-sky-300 shrink-0">
                                                فعال
                                            </span>
                                        ) : (
                                            <button
                                                type="button"
                                                disabled={switchingId === 'gemini'}
                                                onClick={() => handleSwitchActive('gemini')}
                                                className="px-3 py-1.5 rounded-xl bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-600 hover:border-sky-400 text-[11px] font-bold text-slate-700 dark:text-slate-200 shrink-0"
                                            >
                                                {switchingId === 'gemini' ? '...' : 'فعال‌سازی'}
                                            </button>
                                        )}
                                    </div>
                                </div>
                            </div>

                            {/* Custom URL/Route Profiles */}
                            <div className="space-y-2">
                                <div className="flex items-center justify-between">
                                    <span className="text-[11px] font-black text-slate-500 dark:text-slate-400">
                                        پروفایل‌های Custom URL & Routes ({state?.profiles.length || 0})
                                    </span>
                                    <button
                                        type="button"
                                        onClick={handleOpenNew}
                                        className="flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-slate-900 dark:bg-sky-600 text-white text-[11px] font-bold hover:bg-slate-800 dark:hover:bg-sky-700"
                                    >
                                        <Plus className="w-3.5 h-3.5" />
                                        <span>افزودن مسیر سفارشی</span>
                                    </button>
                                </div>

                                {state?.envFallbackAvailable && (
                                    <div
                                        className={`p-3 rounded-2xl border ${
                                            state.activeMode === 'custom' && state.activeProfileId === 'env-custom'
                                                ? 'bg-sky-50/70 dark:bg-sky-950/30 border-sky-300 dark:border-sky-700'
                                                : 'bg-slate-50/70 dark:bg-slate-800/50 border-slate-200 dark:border-slate-700'
                                        } flex items-center justify-between gap-2`}
                                    >
                                        <div className="text-xs font-bold text-slate-800 dark:text-slate-100">
                                            سرویس سفارشی تعریف‌شده در ENV سرور
                                        </div>
                                        {state.activeMode === 'custom' && state.activeProfileId === 'env-custom' ? (
                                            <span className="text-[10px] font-black text-sky-700 dark:text-sky-300">
                                                فعال
                                            </span>
                                        ) : (
                                            <button
                                                type="button"
                                                onClick={() => handleSwitchActive('custom', 'env-custom')}
                                                className="px-3 py-1 rounded-xl bg-white dark:bg-slate-800 border border-slate-200 text-[11px] font-bold"
                                            >
                                                فعال‌سازی
                                            </button>
                                        )}
                                    </div>
                                )}

                                {(!state?.profiles || state.profiles.length === 0) ? (
                                    <div className="p-6 rounded-2xl border border-dashed border-slate-300 dark:border-slate-700 text-center space-y-2">
                                        <Globe className="w-6 h-6 text-slate-400 mx-auto" />
                                        <div className="text-xs font-bold text-slate-700 dark:text-slate-200">
                                            هنوز مسیر سفارشی ثبت نشده است
                                        </div>
                                        <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed max-w-xs mx-auto">
                                            می‌توانید سرویس‌هایی مثل Liara AI، OpenRouter، DeepSeek یا Ollama را با Base URL، Route و مدل دلخواه اضافه کنید.
                                        </p>
                                    </div>
                                ) : (
                                    <div className="space-y-2.5">
                                        {state.profiles.map((p) => {
                                            const isActive =
                                                state.activeMode === 'custom' && state.activeProfileId === p.id;
                                            return (
                                                <div
                                                    key={p.id}
                                                    className={`p-3.5 rounded-2xl border space-y-2.5 transition-colors ${
                                                        isActive
                                                            ? 'bg-sky-50/70 dark:bg-sky-950/30 border-sky-300 dark:border-sky-700'
                                                            : 'bg-white dark:bg-slate-800/40 border-slate-200 dark:border-slate-700'
                                                    }`}
                                                >
                                                    <div className="flex items-start justify-between gap-2">
                                                        <div className="min-w-0">
                                                            <div className="flex items-center gap-2">
                                                                <span className="text-xs font-black text-slate-900 dark:text-white truncate">
                                                                    {p.name}
                                                                </span>
                                                                {isActive && (
                                                                    <span className="text-[10px] font-black text-sky-700 dark:text-sky-300">
                                                                        فعال
                                                                    </span>
                                                                )}
                                                            </div>
                                                            <div className="text-[11px] font-mono text-slate-600 dark:text-slate-300 mt-0.5 truncate" dir="ltr">
                                                                {p.model}
                                                            </div>
                                                            <div className="text-[10px] font-mono text-slate-400 truncate mt-0.5" dir="ltr">
                                                                {p.resolvedChatUrl}
                                                            </div>
                                                        </div>
                                                        <div className="flex items-center gap-1 shrink-0">
                                                            <button
                                                                type="button"
                                                                onClick={() => handleEdit(p)}
                                                                className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-700"
                                                                title="ویرایش"
                                                            >
                                                                <Edit3 className="w-3.5 h-3.5" />
                                                            </button>
                                                            <button
                                                                type="button"
                                                                onClick={() => handleDelete(p.id)}
                                                                className="p-1.5 rounded-lg text-slate-500 hover:text-red-600 hover:bg-red-50 dark:hover:bg-red-900/20"
                                                                title="حذف"
                                                            >
                                                                <Trash2 className="w-3.5 h-3.5" />
                                                            </button>
                                                        </div>
                                                    </div>

                                                    <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-100 dark:border-slate-700/60">
                                                        <div className="flex items-center gap-2 text-[10px] text-slate-500 dark:text-slate-400">
                                                            <span className="inline-flex items-center gap-1">
                                                                <KeyRound className="w-3 h-3" />
                                                                {p.hasApiKey
                                                                    ? `${p.apiKeyHint}${p.apiKeySource === 'env' ? ' (ENV)' : ''}`
                                                                    : 'بدون کلید'}
                                                            </span>
                                                            <span>·</span>
                                                            <span>
                                                                {p.supportsTools ? 'ابزارهای MCP فعال' : 'فقط متنی'}
                                                            </span>
                                                        </div>
                                                        <div className="flex items-center gap-1.5">
                                                            <button
                                                                type="button"
                                                                disabled={switchingId === `test-${p.id}`}
                                                                onClick={() => handleTestSaved(p)}
                                                                className="px-2.5 py-1 rounded-lg border border-slate-200 dark:border-slate-600 text-[11px] font-bold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700"
                                                            >
                                                                {switchingId === `test-${p.id}` ? 'در حال تست...' : 'تست'}
                                                            </button>
                                                            {!isActive && (
                                                                <button
                                                                    type="button"
                                                                    disabled={switchingId === p.id}
                                                                    onClick={() => handleSwitchActive('custom', p.id)}
                                                                    className="px-2.5 py-1 rounded-lg bg-slate-900 dark:bg-sky-600 text-white text-[11px] font-bold hover:bg-slate-800 dark:hover:bg-sky-700"
                                                                >
                                                                    {switchingId === p.id ? '...' : 'فعال‌سازی'}
                                                                </button>
                                                            )}
                                                        </div>
                                                    </div>
                                                </div>
                                            );
                                        })}
                                    </div>
                                )}
                            </div>
                        </>
                    ) : (
                        /* Add / Edit Profile Form */
                        <div className="space-y-4">
                            <div className="flex items-center justify-between">
                                <h4 className="text-xs font-black text-slate-800 dark:text-slate-100">
                                    {editingId ? 'ویرایش پروفایل Custom URL / Route' : 'افزودن پروفایل Custom URL / Route'}
                                </h4>
                                <button
                                    type="button"
                                    onClick={() => {
                                        setShowForm(false);
                                        resetForm();
                                    }}
                                    className="text-[11px] font-bold text-slate-500 hover:text-slate-800 dark:hover:text-white"
                                >
                                    بازگشت به لیست
                                </button>
                            </div>

                            {/* Quick Presets */}
                            <div className="space-y-1.5">
                                <div className="text-[10px] font-bold text-slate-500 dark:text-slate-400">
                                    الگوهای آماده (بدون کلید API):
                                </div>
                                <div className="flex flex-wrap gap-1.5">
                                    {PRESETS.map((preset) => (
                                        <button
                                            key={preset.id}
                                            type="button"
                                            onClick={() => applyPreset(preset)}
                                            className="px-2.5 py-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 hover:border-sky-400 text-[11px] font-bold text-slate-700 dark:text-slate-200 transition-colors"
                                        >
                                            {preset.label}
                                        </button>
                                    ))}
                                </div>
                            </div>

                            <div className="space-y-3 text-xs">
                                <div>
                                    <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-300 mb-1">
                                        نام پروفایل
                                    </label>
                                    <input
                                        type="text"
                                        value={form.name}
                                        onChange={(e) => setForm({ ...form, name: e.target.value })}
                                        placeholder="مثال: Liara AI - Qwen 3.7"
                                        className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 focus:border-sky-500 focus:outline-none"
                                    />
                                </div>

                                <div>
                                    <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-300 mb-1">
                                        آدرس پایه (Base URL)
                                    </label>
                                    <input
                                        type="text"
                                        dir="ltr"
                                        value={form.baseUrl}
                                        onChange={(e) => setForm({ ...form, baseUrl: e.target.value })}
                                        placeholder="https://ai.liara.ir/api/683580a8fe913a5ae3e52a34/v1"
                                        className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 focus:border-sky-500 focus:outline-none font-mono text-[11px]"
                                    />
                                </div>

                                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                                    <div>
                                        <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-300 mb-1">
                                            مسیر چت (Chat Route)
                                        </label>
                                        <input
                                            type="text"
                                            dir="ltr"
                                            value={form.chatRoute}
                                            onChange={(e) => setForm({ ...form, chatRoute: e.target.value })}
                                            placeholder="/chat/completions"
                                            className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 focus:border-sky-500 focus:outline-none font-mono text-[11px]"
                                        />
                                    </div>
                                    <div>
                                        <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-300 mb-1">
                                            مسیر مدل‌ها (Models Route)
                                        </label>
                                        <input
                                            type="text"
                                            dir="ltr"
                                            value={form.modelsRoute}
                                            onChange={(e) => setForm({ ...form, modelsRoute: e.target.value })}
                                            placeholder="/models"
                                            className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 focus:border-sky-500 focus:outline-none font-mono text-[11px]"
                                        />
                                    </div>
                                </div>

                                {resolvedPreview && (
                                    <div className="px-3 py-2 rounded-xl bg-slate-100/80 dark:bg-slate-800/80 text-[10px] font-mono text-slate-600 dark:text-slate-300 break-all" dir="ltr">
                                        <span className="text-slate-400">POST </span>
                                        {resolvedPreview}
                                    </div>
                                )}

                                <div>
                                    <div className="flex items-center justify-between mb-1">
                                        <label className="text-[11px] font-bold text-slate-600 dark:text-slate-300">
                                            نام مدل (Model)
                                        </label>
                                        <button
                                            type="button"
                                            disabled={fetchingModels}
                                            onClick={handleFetchModels}
                                            className="inline-flex items-center gap-1 text-[10px] font-bold text-sky-600 dark:text-sky-400 hover:underline disabled:opacity-50"
                                        >
                                            <RefreshCw className={`w-3 h-3 ${fetchingModels ? 'animate-spin' : ''}`} />
                                            <span>دریافت لیست مدل‌ها</span>
                                        </button>
                                    </div>
                                    <input
                                        type="text"
                                        dir="ltr"
                                        value={form.model}
                                        onChange={(e) => setForm({ ...form, model: e.target.value })}
                                        placeholder="qwen/qwen3.7-flash"
                                        className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 focus:border-sky-500 focus:outline-none font-mono text-[11px]"
                                    />
                                    {modelsError && (
                                        <p className="text-[10px] text-amber-600 dark:text-amber-400 mt-1">{modelsError}</p>
                                    )}
                                    {fetchedModels.length > 0 && (
                                        <div className="flex flex-wrap gap-1 mt-2 max-h-28 overflow-y-auto p-1">
                                            {fetchedModels.map((m) => (
                                                <button
                                                    key={m}
                                                    type="button"
                                                    onClick={() => setForm({ ...form, model: m })}
                                                    className={`px-2 py-1 rounded-lg text-[10px] font-mono border transition-colors ${
                                                        form.model === m
                                                            ? 'bg-slate-900 dark:bg-sky-600 text-white border-transparent'
                                                            : 'bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-700 hover:border-sky-400'
                                                    }`}
                                                >
                                                    {m}
                                                </button>
                                            ))}
                                        </div>
                                    )}
                                </div>

                                <div>
                                    <div className="flex items-center justify-between mb-1">
                                        <label className="text-[11px] font-bold text-slate-600 dark:text-slate-300">
                                            کلید API (ذخیره رمزنگاری‌شده فقط روی سرور)
                                        </label>
                                        {editingId && editingHint && !form.clearApiKey && (
                                            <span className="text-[10px] font-mono text-emerald-600 dark:text-emerald-400">
                                                ذخیره‌شده: {editingHint}
                                                {editingSource === 'env' ? ' (ENV)' : ''}
                                            </span>
                                        )}
                                    </div>
                                    <input
                                        type="password"
                                        dir="ltr"
                                        value={form.apiKey}
                                        disabled={form.clearApiKey}
                                        onChange={(e) => setForm({ ...form, apiKey: e.target.value })}
                                        placeholder={
                                            editingId
                                                ? 'برای حفظ کلید فعلی، خالی بگذارید'
                                                : 'یا خالی بگذارید تا از ENV سرور (مثل LIARA_API_KEY) خوانده شود'
                                        }
                                        className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 focus:border-sky-500 focus:outline-none font-mono text-[11px] disabled:opacity-50"
                                    />
                                    {editingId && editingSource === 'db' && (
                                        <label className="inline-flex items-center gap-1.5 mt-1.5 text-[10px] text-slate-500 cursor-pointer">
                                            <input
                                                type="checkbox"
                                                checked={form.clearApiKey}
                                                onChange={(e) =>
                                                    setForm({ ...form, clearApiKey: e.target.checked, apiKey: '' })
                                                }
                                            />
                                            <span>پاک کردن کلید ذخیره‌شده</span>
                                        </label>
                                    )}
                                </div>

                                <label className="flex items-center justify-between gap-2 p-2.5 rounded-xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 cursor-pointer">
                                    <div>
                                        <div className="text-[11px] font-bold text-slate-800 dark:text-slate-100">
                                            پشتیبانی از اجرای ابزارهای MCP (Tool Calling)
                                        </div>
                                        <div className="text-[10px] text-slate-500 dark:text-slate-400">
                                            برای مدل‌هایی که از tools پشتیبانی نمی‌کنند خاموش کنید
                                        </div>
                                    </div>
                                    <input
                                        type="checkbox"
                                        checked={form.supportsTools}
                                        onChange={(e) => setForm({ ...form, supportsTools: e.target.checked })}
                                        className="w-4 h-4 accent-sky-600"
                                    />
                                </label>

                                {/* Advanced Header & Params */}
                                <button
                                    type="button"
                                    onClick={() => setShowAdvanced(!showAdvanced)}
                                    className="flex items-center gap-1.5 text-[11px] font-bold text-slate-500 hover:text-slate-800 dark:hover:text-slate-200"
                                >
                                    <SlidersHorizontal className="w-3.5 h-3.5" />
                                    <span>تنظیمات پیشرفته هدر، دما و تایم‌اوت</span>
                                    {showAdvanced ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
                                </button>

                                {showAdvanced && (
                                    <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 space-y-2.5">
                                        <div className="grid grid-cols-2 gap-2">
                                            <div>
                                                <label className="block text-[10px] font-bold text-slate-500 mb-1">
                                                    هدر احراز هویت
                                                </label>
                                                <input
                                                    type="text"
                                                    dir="ltr"
                                                    value={form.authHeaderName}
                                                    onChange={(e) => setForm({ ...form, authHeaderName: e.target.value })}
                                                    className="w-full px-2.5 py-1.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 font-mono text-[11px]"
                                                />
                                            </div>
                                            <div>
                                                <label className="block text-[10px] font-bold text-slate-500 mb-1">
                                                    پیشوند کلید
                                                </label>
                                                <input
                                                    type="text"
                                                    dir="ltr"
                                                    value={form.authPrefix}
                                                    onChange={(e) => setForm({ ...form, authPrefix: e.target.value })}
                                                    placeholder="Bearer "
                                                    className="w-full px-2.5 py-1.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 font-mono text-[11px]"
                                                />
                                            </div>
                                        </div>
                                        <div className="grid grid-cols-2 gap-2">
                                            <div>
                                                <label className="block text-[10px] font-bold text-slate-500 mb-1">
                                                    Temperature (اختیاری)
                                                </label>
                                                <input
                                                    type="number"
                                                    step="0.1"
                                                    min="0"
                                                    max="2"
                                                    value={form.temperature}
                                                    onChange={(e) => setForm({ ...form, temperature: e.target.value })}
                                                    placeholder="پیش‌فرض مدل"
                                                    className="w-full px-2.5 py-1.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-[11px]"
                                                />
                                            </div>
                                            <div>
                                                <label className="block text-[10px] font-bold text-slate-500 mb-1">
                                                    Timeout (ثانیه)
                                                </label>
                                                <input
                                                    type="number"
                                                    min="5"
                                                    max="180"
                                                    value={form.timeoutSec}
                                                    onChange={(e) => setForm({ ...form, timeoutSec: e.target.value })}
                                                    className="w-full px-2.5 py-1.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-[11px]"
                                                />
                                            </div>
                                        </div>
                                        <div>
                                            <label className="block text-[10px] font-bold text-slate-500 mb-1">
                                                هدرهای سفارشی (JSON اختیاری)
                                            </label>
                                            <textarea
                                                rows={2}
                                                dir="ltr"
                                                value={form.customHeadersText}
                                                onChange={(e) => setForm({ ...form, customHeadersText: e.target.value })}
                                                placeholder='{"HTTP-Referer": "https://hoseinikhodro.com"}'
                                                className="w-full px-2.5 py-1.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 font-mono text-[10px]"
                                            />
                                        </div>
                                    </div>
                                )}

                                {/* Test Result Banner */}
                                {testResult && (
                                    <div
                                        className={`p-3 rounded-xl border text-[11px] leading-relaxed ${
                                            testResult.ok
                                                ? 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-800/60 text-emerald-800 dark:text-emerald-200'
                                                : 'bg-red-50 dark:bg-red-950/40 border-red-200 dark:border-red-800/60 text-red-700 dark:text-red-200'
                                        }`}
                                    >
                                        <div className="font-bold flex items-center justify-between gap-2 mb-0.5">
                                            <span>{testResult.ok ? 'اتصال موفق بود' : 'تست اتصال ناموفق بود'}</span>
                                            {testResult.latencyMs > 0 && (
                                                <span className="font-mono text-[10px]">{testResult.latencyMs}ms</span>
                                            )}
                                        </div>
                                        <div>{testResult.ok ? testResult.sampleReply : testResult.error}</div>
                                    </div>
                                )}
                            </div>
                        </div>
                    )}
                </div>

                {/* Footer Actions inside Form Mode */}
                {showForm && (
                    <div className="shrink-0 p-3.5 border-t border-slate-200 dark:border-slate-800 bg-slate-50/80 dark:bg-slate-900 flex flex-wrap items-center justify-between gap-2">
                        <button
                            type="button"
                            disabled={isTesting || !form.baseUrl.trim() || !form.model.trim()}
                            onClick={handleTestDraft}
                            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-50 text-xs font-bold text-slate-700 dark:text-slate-200 disabled:opacity-50"
                        >
                            {isTesting ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Zap className="w-3.5 h-3.5 text-amber-500" />}
                            <span>تست اتصال زنده</span>
                        </button>
                        <div className="flex items-center gap-2">
                            <button
                                type="button"
                                disabled={isSaving}
                                onClick={() => handleSave(false)}
                                className="px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs font-bold text-slate-700 dark:text-slate-200 disabled:opacity-50"
                            >
                                فقط ذخیره
                            </button>
                            <button
                                type="button"
                                disabled={isSaving}
                                onClick={() => handleSave(true)}
                                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-slate-900 dark:bg-sky-600 hover:bg-slate-800 dark:hover:bg-sky-700 text-white text-xs font-bold disabled:opacity-50"
                            >
                                {isSaving && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                                <span>ذخیره و فعال‌سازی</span>
                            </button>
                        </div>
                    </div>
                )}
            </div>
        </div>
    );
};

export default AiProviderRoutingDrawer;
