import React, { useEffect, useMemo, useState } from 'react';
import {
    Activity,
    AlertTriangle,
    Check,
    Copy,
    KeyRound,
    Loader2,
    Plus,
    RefreshCw,
    Search,
    Shield,
    ShieldCheck,
    Terminal,
    Trash2,
    ToggleLeft,
    ToggleRight,
    Wrench,
    X,
} from 'lucide-react';
import {
    createMcpKey,
    deleteMcpKey,
    getMcpAuditLogs,
    getMcpHttpEndpointUrl,
    getMcpKeys,
    getMcpToolsCatalog,
    updateMcpKey,
    type CreateMcpKeyResponse,
    type McpApiKeyItem,
    type McpAuditLogItem,
    type McpScopeDef,
    type McpServerMeta,
    type McpToolSummary,
} from '../services/mcpClient';

type TabId = 'keys' | 'tools' | 'connect' | 'logs';

const SCOPE_PRESETS: Array<{ id: string; label: string; scopes: string[]; admin?: boolean }> = [
    {
        id: 'readonly',
        label: 'فقط خواندن',
        scopes: [
            'inventory:read',
            'prices:read',
            'catalog:read',
            'crm:read',
            'orders:read',
            'deliveries:read',
            'contracts:read',
            'hr:read',
            'counter:read',
            'wordpress:read',
            'omnichannel:read',
            'operations:read',
            'marketing:read',
            'analytics:read',
            'market:read',
        ],
    },
    {
        id: 'sales-crm',
        label: 'فروش و CRM',
        scopes: [
            'inventory:read',
            'inventory:write',
            'prices:read',
            'catalog:read',
            'crm:read',
            'crm:write',
            'orders:read',
            'orders:write',
            'deliveries:read',
            'contracts:read',
            'counter:read',
            'omnichannel:read',
            'omnichannel:write',
            'operations:read',
            'market:read',
        ],
    },
    {
        id: 'ops-hr',
        label: 'کانتر، منابع انسانی و عملیات',
        scopes: [
            'hr:read',
            'hr:write',
            'counter:read',
            'counter:write',
            'operations:read',
            'operations:write',
            'analytics:read',
        ],
    },
    {
        id: 'messaging',
        label: 'پیام‌رسان و اطلاع‌رسانی',
        scopes: [
            'inventory:read',
            'prices:read',
            'crm:read',
            'hr:read',
            'wordpress:read',
            'omnichannel:read',
            'omnichannel:write',
            'marketing:read',
            'messaging:send',
        ],
    },
    {
        id: 'full',
        label: 'دسترسی کامل (مدیر کل)',
        scopes: ['*'],
        admin: true,
    },
];

import { formatTehranDateTime } from '../utils/tehranTime';

const formatDateTime = (iso: string | null | undefined): string => {
    return formatTehranDateTime(iso);
};

const McpCenterPage: React.FC = () => {
    const [activeTab, setActiveTab] = useState<TabId>('keys');
    const [loading, setLoading] = useState<boolean>(true);
    const [error, setError] = useState<string | null>(null);
    const [toast, setToast] = useState<string | null>(null);

    const [serverMeta, setServerMeta] = useState<McpServerMeta | null>(null);
    const [scopes, setScopes] = useState<McpScopeDef[]>([]);
    const [tools, setTools] = useState<McpToolSummary[]>([]);
    const [keys, setKeys] = useState<McpApiKeyItem[]>([]);
    const [logs, setLogs] = useState<McpAuditLogItem[]>([]);

    // Create key form
    const [showCreateForm, setShowCreateForm] = useState<boolean>(false);
    const [newName, setNewName] = useState<string>('');
    const [newDesc, setNewDesc] = useState<string>('');
    const [newRateLimit, setNewRateLimit] = useState<number>(60);
    const [newExpiryDays, setNewExpiryDays] = useState<number>(90);
    const [newOwnerIsAdmin, setNewOwnerIsAdmin] = useState<boolean>(false);
    const [selectedScopes, setSelectedScopes] = useState<string[]>([
        'inventory:read',
        'prices:read',
        'catalog:read',
        'crm:read',
        'orders:read',
    ]);
    const [creating, setCreating] = useState<boolean>(false);
    const [createdSecret, setCreatedSecret] = useState<CreateMcpKeyResponse | null>(null);

    // Confirm delete inline
    const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
    const [busyKeyId, setBusyKeyId] = useState<string | null>(null);

    // Filters & copy states
    const [toolSearch, setToolSearch] = useState<string>('');
    const [toolScopeFilter, setToolScopeFilter] = useState<string>('ALL');
    const [copiedId, setCopiedId] = useState<string | null>(null);

    const endpointUrl = useMemo(() => getMcpHttpEndpointUrl(), []);

    const showNotice = (msg: string) => {
        setToast(msg);
        window.setTimeout(() => setToast((prev) => (prev === msg ? null : prev)), 3000);
    };

    const copyText = async (id: string, text: string) => {
        try {
            await navigator.clipboard.writeText(text);
            setCopiedId(id);
            showNotice('در حافظه کپی شد.');
            window.setTimeout(() => setCopiedId((prev) => (prev === id ? null : prev)), 2000);
        } catch {
            setError('کپی خودکار در مرورگر مجاز نبود. لطفاً متن را به‌صورت دستی کپی کنید.');
        }
    };

    const loadAll = async () => {
        setLoading(true);
        setError(null);
        try {
            const [catalog, keyRows, logRows] = await Promise.all([
                getMcpToolsCatalog(),
                getMcpKeys(),
                getMcpAuditLogs(),
            ]);
            setServerMeta(catalog.server);
            setScopes(catalog.scopes || []);
            setTools(catalog.tools || []);
            setKeys(Array.isArray(keyRows) ? keyRows : []);
            setLogs(Array.isArray(logRows) ? logRows : []);
        } catch (err: any) {
            setError(err?.message || 'خطا در بارگذاری اطلاعات سرور MCP.');
        } finally {
            setLoading(false);
        }
    };

    useEffect(() => {
        void loadAll();
    }, []);

    const activeKeysCount = useMemo(() => keys.filter((k) => k.enabled).length, [keys]);
    const totalCallsCount = useMemo(
        () => keys.reduce((acc, k) => acc + Number(k.totalCalls || 0), 0),
        [keys]
    );

    const filteredTools = useMemo(() => {
        const q = toolSearch.trim().toLowerCase();
        return tools.filter((t) => {
            if (toolScopeFilter !== 'ALL' && t.scope !== toolScopeFilter) return false;
            if (!q) return true;
            return (
                t.name.toLowerCase().includes(q) ||
                t.title.toLowerCase().includes(q) ||
                t.description.toLowerCase().includes(q) ||
                t.scope.toLowerCase().includes(q)
            );
        });
    }, [tools, toolSearch, toolScopeFilter]);

    const applyPreset = (presetId: string) => {
        const preset = SCOPE_PRESETS.find((p) => p.id === presetId);
        if (!preset) return;
        if (preset.scopes.includes('*')) {
            setSelectedScopes(scopes.map((s) => s.id));
            setNewOwnerIsAdmin(true);
        } else {
            setSelectedScopes([...preset.scopes]);
            setNewOwnerIsAdmin(Boolean(preset.admin));
        }
    };

    const toggleScope = (scopeId: string) => {
        setSelectedScopes((prev) =>
            prev.includes(scopeId) ? prev.filter((x) => x !== scopeId) : [...prev, scopeId]
        );
    };

    const handleCreateKey = async (e: React.FormEvent) => {
        e.preventDefault();
        setError(null);
        if (!newName.trim()) {
            setError('نام کلید یا ایجنت را وارد کنید.');
            return;
        }
        if (selectedScopes.length === 0) {
            setError('حداقل یک سطح دسترسی انتخاب کنید.');
            return;
        }
        setCreating(true);
        try {
            const created = await createMcpKey({
                name: newName.trim(),
                description: newDesc.trim() || undefined,
                scopes: selectedScopes,
                ownerIsAdmin: newOwnerIsAdmin,
                rateLimitPerMin: Math.max(5, Math.min(600, Number(newRateLimit) || 60)),
                expiresInDays: Math.max(0, Math.min(3650, Number(newExpiryDays) || 0)),
            });
            setCreatedSecret(created);
            setShowCreateForm(false);
            setNewName('');
            setNewDesc('');
            setNewOwnerIsAdmin(false);
            showNotice('کلید MCP با موفقیت ساخته شد.');
            await loadAll();
        } catch (err: any) {
            setError(err?.message || 'خطا در ساخت کلید MCP.');
        } finally {
            setCreating(false);
        }
    };

    const handleToggleEnabled = async (item: McpApiKeyItem) => {
        setBusyKeyId(item.id);
        setError(null);
        try {
            await updateMcpKey(item.id, { enabled: !item.enabled });
            setKeys((prev) =>
                prev.map((k) => (k.id === item.id ? { ...k, enabled: !item.enabled } : k))
            );
            showNotice(item.enabled ? 'کلید غیرفعال شد.' : 'کلید فعال شد.');
        } catch (err: any) {
            setError(err?.message || 'خطا در تغییر وضعیت کلید.');
        } finally {
            setBusyKeyId(null);
        }
    };

    const handleDeleteKey = async (id: string) => {
        setBusyKeyId(id);
        setError(null);
        try {
            await deleteMcpKey(id);
            setKeys((prev) => prev.filter((k) => k.id !== id));
            setConfirmDeleteId(null);
            showNotice('کلید دسترسی لغو و حذف شد.');
        } catch (err: any) {
            setError(err?.message || 'خطا در حذف کلید.');
        } finally {
            setBusyKeyId(null);
        }
    };

    const httpConfigSnippet = useMemo(
        () =>
            JSON.stringify(
                {
                    mcpServers: {
                        autolead: {
                            type: 'http',
                            url: endpointUrl,
                            headers: {
                                Authorization: 'Bearer <YOUR_MCP_API_KEY>',
                            },
                        },
                    },
                },
                null,
                2
            ),
        [endpointUrl]
    );

    const stdioConfigSnippet = useMemo(
        () =>
            JSON.stringify(
                {
                    mcpServers: {
                        autolead: {
                            command: 'npm',
                            args: ['run', 'mcp:stdio'],
                            env: {
                                AUTOLEAD_MCP_URL: endpointUrl,
                                AUTOLEAD_MCP_TOKEN: '<YOUR_MCP_API_KEY>',
                            },
                        },
                    },
                },
                null,
                2
            ),
        [endpointUrl]
    );

    const curlSnippet = useMemo(
        () =>
            `curl -X POST "${endpointUrl}" \\\n  -H "Content-Type: application/json" \\\n  -H "Authorization: Bearer <YOUR_MCP_API_KEY>" \\\n  -d '{"jsonrpc":"2.0","id":1,"method":"tools/list"}'`,
        [endpointUrl]
    );

    const statusBadgeClass = (status: string) => {
        switch (status) {
            case 'OK':
                return 'bg-emerald-100 text-emerald-800 dark:bg-emerald-900/40 dark:text-emerald-300';
            case 'DENIED':
                return 'bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-300';
            case 'RATE_LIMITED':
                return 'bg-orange-100 text-orange-800 dark:bg-orange-900/40 dark:text-orange-300';
            default:
                return 'bg-rose-100 text-rose-800 dark:bg-rose-900/40 dark:text-rose-300';
        }
    };

    return (
        <div className="space-y-6 pb-10">
            {/* Header */}
            <div className="bg-white dark:bg-slate-800 rounded-2xl border border-slate-200 dark:border-slate-700 p-6 shadow-sm">
                <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4">
                    <div className="flex items-start gap-3">
                        <div className="p-3 rounded-xl bg-sky-100 dark:bg-sky-900/40 text-sky-600 dark:text-sky-300">
                            <ShieldCheck className="w-6 h-6" />
                        </div>
                        <div>
                            <h1 className="text-xl font-bold text-slate-900 dark:text-white">
                                سرور MCP (اتصال ایجنت‌های هوش مصنوعی)
                            </h1>
                            <p className="text-sm text-slate-500 dark:text-slate-400 mt-1">
                                مدیریت کلیدهای دسترسی محدود، کاتالوگ ابزارها، راهنمای اتصال (HTTP / Stdio) و گزارش فراخوانی‌ها
                            </p>
                        </div>
                    </div>
                    <div className="flex items-center gap-2">
                        <button
                            onClick={() => void loadAll()}
                            className="inline-flex items-center gap-2 px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-sm text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700/60"
                        >
                            <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
                            <span>بروزرسانی</span>
                        </button>
                        <button
                            onClick={() => {
                                setActiveTab('keys');
                                setShowCreateForm(true);
                            }}
                            className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-sky-600 hover:bg-sky-700 text-white text-sm font-bold shadow-sm"
                        >
                            <Plus className="w-4 h-4" />
                            <span>ساخت کلید جدید</span>
                        </button>
                    </div>
                </div>

                {/* Stats */}
                <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 mt-6">
                    <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-900/50 border border-slate-200/70 dark:border-slate-700/70">
                        <div className="text-xs text-slate-500 dark:text-slate-400">کلیدهای فعال</div>
                        <div className="text-2xl font-bold text-slate-900 dark:text-white mt-1">
                            {activeKeysCount}
                            <span className="text-xs font-normal text-slate-400 mr-1">از {keys.length}</span>
                        </div>
                    </div>
                    <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-900/50 border border-slate-200/70 dark:border-slate-700/70">
                        <div className="text-xs text-slate-500 dark:text-slate-400">ابزارهای در دسترس</div>
                        <div className="text-2xl font-bold text-sky-600 dark:text-sky-400 mt-1">{tools.length}</div>
                    </div>
                    <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-900/50 border border-slate-200/70 dark:border-slate-700/70">
                        <div className="text-xs text-slate-500 dark:text-slate-400">مجموع فراخوانی کلیدها</div>
                        <div className="text-2xl font-bold text-emerald-600 dark:text-emerald-400 mt-1">
                            {totalCallsCount}
                        </div>
                    </div>
                    <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-900/50 border border-slate-200/70 dark:border-slate-700/70">
                        <div className="text-xs text-slate-500 dark:text-slate-400">نسخه پروتکل</div>
                        <div className="text-sm font-mono font-bold text-slate-800 dark:text-slate-100 mt-2" dir="ltr">
                            {serverMeta?.protocolVersion || '2025-03-26'}
                        </div>
                    </div>
                </div>

                {/* Endpoint Quick Copy */}
                <div className="mt-4 flex flex-col sm:flex-row sm:items-center gap-2 p-3 rounded-xl bg-slate-900 text-slate-100">
                    <span className="text-xs text-slate-400 shrink-0">آدرس HTTP سرور MCP:</span>
                    <code className="text-xs sm:text-sm font-mono text-sky-300 break-all flex-1 text-left" dir="ltr">
                        POST {endpointUrl}
                    </code>
                    <button
                        onClick={() => void copyText('endpoint', endpointUrl)}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-700 hover:bg-slate-600 text-xs shrink-0 self-start sm:self-auto"
                    >
                        {copiedId === 'endpoint' ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
                        <span>کپی</span>
                    </button>
                </div>
            </div>

            {/* Alerts */}
            {toast && (
                <div className="p-3 rounded-xl bg-emerald-50 dark:bg-emerald-900/30 border border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-200 text-sm flex items-center gap-2">
                    <Check className="w-4 h-4 shrink-0" />
                    <span>{toast}</span>
                </div>
            )}
            {error && (
                <div className="p-3 rounded-xl bg-rose-50 dark:bg-rose-900/30 border border-rose-200 dark:border-rose-800 text-rose-800 dark:text-rose-200 text-sm flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                        <AlertTriangle className="w-4 h-4 shrink-0" />
                        <span>{error}</span>
                    </div>
                    <button onClick={() => setError(null)} className="p-1 hover:bg-rose-100 dark:hover:bg-rose-900/50 rounded-lg">
                        <X className="w-4 h-4" />
                    </button>
                </div>
            )}

            {/* One-time Created Key Reveal */}
            {createdSecret && (
                <div className="p-5 rounded-2xl bg-amber-50 dark:bg-amber-900/25 border-2 border-amber-400 dark:border-amber-600 space-y-3">
                    <div className="flex items-start justify-between gap-3">
                        <div className="flex items-start gap-2.5">
                            <KeyRound className="w-5 h-5 text-amber-600 dark:text-amber-400 mt-0.5 shrink-0" />
                            <div>
                                <h3 className="font-bold text-amber-900 dark:text-amber-100">
                                    کلید جدید «{createdSecret.name}» ساخته شد — همین الان کپی کنید
                                </h3>
                                <p className="text-xs text-amber-800 dark:text-amber-300 mt-0.5">
                                    این کلید به صورت هش‌شده در دیتابیس ذخیره می‌شود و دیگر هیچ‌گاه نمایش داده نخواهد شد.
                                </p>
                            </div>
                        </div>
                        <button
                            onClick={() => setCreatedSecret(null)}
                            className="p-1 rounded-lg text-amber-700 hover:bg-amber-100 dark:hover:bg-amber-800/50"
                        >
                            <X className="w-4 h-4" />
                        </button>
                    </div>
                    <div className="flex flex-col sm:flex-row sm:items-center gap-2 p-3 rounded-xl bg-white dark:bg-slate-900 border border-amber-300 dark:border-amber-700">
                        <code className="font-mono text-xs sm:text-sm text-slate-900 dark:text-slate-100 break-all flex-1 text-left" dir="ltr">
                            {createdSecret.apiKey}
                        </code>
                        <button
                            onClick={() => void copyText('new-key', createdSecret.apiKey)}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-700 text-white text-xs font-bold shrink-0"
                        >
                            {copiedId === 'new-key' ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                            <span>کپی کلید</span>
                        </button>
                    </div>
                </div>
            )}

            {/* Tabs */}
            <div className="flex flex-wrap gap-2 bg-white dark:bg-slate-800 p-2 rounded-2xl border border-slate-200 dark:border-slate-700">
                {[
                    { id: 'keys' as TabId, label: 'کلیدهای دسترسی', icon: <KeyRound className="w-4 h-4" />, count: keys.length },
                    { id: 'tools' as TabId, label: 'ابزارها و اسکوپ‌ها', icon: <Wrench className="w-4 h-4" />, count: tools.length },
                    { id: 'connect' as TabId, label: 'راهنمای اتصال ایجنت‌ها', icon: <Terminal className="w-4 h-4" /> },
                    { id: 'logs' as TabId, label: 'گزارش فراخوانی‌ها', icon: <Activity className="w-4 h-4" />, count: logs.length },
                ].map((tab) => (
                    <button
                        key={tab.id}
                        onClick={() => setActiveTab(tab.id)}
                        className={`inline-flex items-center gap-2 px-4 py-2 rounded-xl text-sm font-medium transition-colors ${
                            activeTab === tab.id
                                ? 'bg-sky-600 text-white shadow-sm'
                                : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-700/60'
                        }`}
                    >
                        {tab.icon}
                        <span>{tab.label}</span>
                        {tab.count !== undefined && (
                            <span
                                className={`px-1.5 py-0.5 rounded-md text-xs ${
                                    activeTab === tab.id ? 'bg-white/20 text-white' : 'bg-slate-200 dark:bg-slate-700 text-slate-700 dark:text-slate-300'
                                }`}
                            >
                                {tab.count}
                            </span>
                        )}
                    </button>
                ))}
            </div>

            {loading ? (
                <div className="bg-white dark:bg-slate-800 rounded-2xl border border-slate-200 dark:border-slate-700 p-12 flex items-center justify-center gap-2 text-slate-500">
                    <Loader2 className="w-5 h-5 animate-spin" />
                    <span>در حال دریافت اطلاعات سرور MCP...</span>
                </div>
            ) : (
                <>
                    {/* KEYS TAB */}
                    {activeTab === 'keys' && (
                        <div className="space-y-4">
                            {showCreateForm && (
                                <form
                                    onSubmit={handleCreateKey}
                                    className="bg-white dark:bg-slate-800 rounded-2xl border border-sky-200 dark:border-sky-800 p-6 space-y-5 shadow-sm"
                                >
                                    <div className="flex items-center justify-between">
                                        <h2 className="text-base font-bold text-slate-900 dark:text-white">
                                            ایجاد کلید دسترسی جدید برای ایجنت
                                        </h2>
                                        <button
                                            type="button"
                                            onClick={() => setShowCreateForm(false)}
                                            className="p-1.5 rounded-lg text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-700"
                                        >
                                            <X className="w-4 h-4" />
                                        </button>
                                    </div>

                                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                                        <div>
                                            <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1.5">
                                                نام ایجنت / کلید *
                                            </label>
                                            <input
                                                type="text"
                                                value={newName}
                                                onChange={(e) => setNewName(e.target.value)}
                                                placeholder="مثال: n8n-sales-agent یا claude-desktop"
                                                className="w-full px-3.5 py-2 rounded-xl border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 text-sm text-slate-900 dark:text-white"
                                                required
                                            />
                                        </div>
                                        <div>
                                            <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1.5">
                                                توضیحات (اختیاری)
                                            </label>
                                            <input
                                                type="text"
                                                value={newDesc}
                                                onChange={(e) => setNewDesc(e.target.value)}
                                                placeholder="مثال: پاسخگویی خودکار فروش و ارسال لیست قیمت"
                                                className="w-full px-3.5 py-2 rounded-xl border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 text-sm text-slate-900 dark:text-white"
                                            />
                                        </div>
                                        <div>
                                            <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1.5">
                                                محدودیت نرخ (درخواست در دقیقه)
                                            </label>
                                            <input
                                                type="number"
                                                min={5}
                                                max={600}
                                                value={newRateLimit}
                                                onChange={(e) => setNewRateLimit(Number(e.target.value))}
                                                className="w-full px-3.5 py-2 rounded-xl border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 text-sm text-slate-900 dark:text-white"
                                            />
                                        </div>
                                        <div>
                                            <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1.5">
                                                اعتبار کلید (روز — صفر یعنی بدون انقضا)
                                            </label>
                                            <input
                                                type="number"
                                                min={0}
                                                max={3650}
                                                value={newExpiryDays}
                                                onChange={(e) => setNewExpiryDays(Number(e.target.value))}
                                                className="w-full px-3.5 py-2 rounded-xl border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 text-sm text-slate-900 dark:text-white"
                                            />
                                        </div>
                                    </div>

                                    <div>
                                        <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
                                            <span className="text-xs font-bold text-slate-700 dark:text-slate-200">
                                                سطوح دسترسی (Scopes)
                                            </span>
                                            <div className="flex flex-wrap gap-1.5">
                                                {SCOPE_PRESETS.map((p) => (
                                                    <button
                                                        key={p.id}
                                                        type="button"
                                                        onClick={() => applyPreset(p.id)}
                                                        className="px-2.5 py-1 rounded-lg text-xs border border-slate-200 dark:border-slate-600 bg-slate-50 dark:bg-slate-700/60 hover:bg-sky-50 dark:hover:bg-sky-900/30 text-slate-700 dark:text-slate-200"
                                                    >
                                                        {p.label}
                                                    </button>
                                                ))}
                                            </div>
                                        </div>
                                        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
                                            {scopes.map((s) => {
                                                const checked = selectedScopes.includes(s.id);
                                                return (
                                                    <label
                                                        key={s.id}
                                                        className={`flex items-start gap-2.5 p-2.5 rounded-xl border cursor-pointer transition-colors ${
                                                            checked
                                                                ? 'border-sky-400 bg-sky-50/70 dark:bg-sky-900/20 dark:border-sky-600'
                                                                : 'border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-700/40'
                                                        }`}
                                                    >
                                                        <input
                                                            type="checkbox"
                                                            checked={checked}
                                                            onChange={() => toggleScope(s.id)}
                                                            className="mt-1 accent-sky-600"
                                                        />
                                                        <div className="min-w-0">
                                                            <div className="text-xs font-mono text-slate-800 dark:text-slate-100" dir="ltr">
                                                                {s.id}
                                                            </div>
                                                            <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                                                                {s.label}
                                                            </div>
                                                        </div>
                                                    </label>
                                                );
                                            })}
                                        </div>
                                    </div>

                                    <label className="flex items-start gap-2.5 p-3 rounded-xl bg-amber-50/70 dark:bg-amber-900/20 border border-amber-200 dark:border-amber-800 cursor-pointer">
                                        <input
                                            type="checkbox"
                                            checked={newOwnerIsAdmin}
                                            onChange={(e) => setNewOwnerIsAdmin(e.target.checked)}
                                            className="mt-1 accent-amber-600"
                                        />
                                        <div className="text-xs">
                                            <span className="font-bold text-amber-900 dark:text-amber-200">
                                                مجوز مدیر کل (GM) برای این کلید
                                            </span>
                                            <p className="text-amber-800/80 dark:text-amber-300/80 mt-0.5">
                                                فقط برای ایجنت‌های مورد اعتماد مدیر کل فعال کنید. دسترسی به کمیسیون، مدیریت کاربران و فیلدهای محرمانه مالک را باز می‌کند.
                                            </p>
                                        </div>
                                    </label>

                                    <div className="flex items-center justify-end gap-2">
                                        <button
                                            type="button"
                                            onClick={() => setShowCreateForm(false)}
                                            className="px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-sm text-slate-700 dark:text-slate-200"
                                        >
                                            انصراف
                                        </button>
                                        <button
                                            type="submit"
                                            disabled={creating}
                                            className="inline-flex items-center gap-2 px-5 py-2 rounded-xl bg-sky-600 hover:bg-sky-700 disabled:opacity-60 text-white text-sm font-bold"
                                        >
                                            {creating && <Loader2 className="w-4 h-4 animate-spin" />}
                                            <span>ایجاد کلید دسترسی</span>
                                        </button>
                                    </div>
                                </form>
                            )}

                            {keys.length === 0 ? (
                                <div className="bg-white dark:bg-slate-800 rounded-2xl border border-slate-200 dark:border-slate-700 p-10 text-center space-y-3">
                                    <KeyRound className="w-10 h-10 text-slate-300 dark:text-slate-600 mx-auto" />
                                    <p className="text-sm text-slate-600 dark:text-slate-300">
                                        هنوز هیچ کلید MCP ساخته نشده است.
                                    </p>
                                    <button
                                        onClick={() => setShowCreateForm(true)}
                                        className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-sky-600 hover:bg-sky-700 text-white text-sm font-bold"
                                    >
                                        <Plus className="w-4 h-4" />
                                        <span>ساخت اولین کلید</span>
                                    </button>
                                </div>
                            ) : (
                                <div className="grid grid-cols-1 gap-3">
                                    {keys.map((k) => (
                                        <div
                                            key={k.id}
                                            className="bg-white dark:bg-slate-800 rounded-2xl border border-slate-200 dark:border-slate-700 p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-4"
                                        >
                                            <div className="space-y-2 min-w-0">
                                                <div className="flex flex-wrap items-center gap-2">
                                                    <span className="font-bold text-slate-900 dark:text-white">
                                                        {k.name}
                                                    </span>
                                                    <code className="px-2 py-0.5 rounded-md bg-slate-100 dark:bg-slate-900 text-xs font-mono text-slate-600 dark:text-slate-300" dir="ltr">
                                                        al_mcp_{k.keyPrefix}_••••
                                                    </code>
                                                    <span
                                                        className={`px-2 py-0.5 rounded-md text-xs font-medium ${
                                                            k.enabled
                                                                ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-900/40 dark:text-emerald-300'
                                                                : 'bg-slate-200 text-slate-600 dark:bg-slate-700 dark:text-slate-300'
                                                        }`}
                                                    >
                                                        {k.enabled ? 'فعال' : 'غیرفعال'}
                                                    </span>
                                                    {k.ownerIsAdmin && (
                                                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-300 text-xs font-medium">
                                                            <Shield className="w-3 h-3" />
                                                            مدیر کل (GM)
                                                        </span>
                                                    )}
                                                </div>
                                                {k.description && (
                                                    <p className="text-xs text-slate-500 dark:text-slate-400">
                                                        {k.description}
                                                    </p>
                                                )}
                                                <div className="flex flex-wrap gap-1">
                                                    {k.scopes.map((sc) => (
                                                        <span
                                                            key={sc}
                                                            className="px-2 py-0.5 rounded-md bg-sky-50 dark:bg-sky-900/30 text-sky-700 dark:text-sky-300 text-[11px] font-mono"
                                                            dir="ltr"
                                                        >
                                                            {sc}
                                                        </span>
                                                    ))}
                                                </div>
                                                <div className="flex flex-wrap items-center gap-4 text-[11px] text-slate-500 dark:text-slate-400">
                                                    <span>فراخوانی‌ها: <strong className="text-slate-700 dark:text-slate-200">{k.totalCalls}</strong></span>
                                                    <span>محدودیت: {k.rateLimitPerMin}/دقیقه</span>
                                                    <span>آخرین استفاده: {formatDateTime(k.lastUsedAt)}</span>
                                                    <span>انقضا: {k.expiresAt ? formatDateTime(k.expiresAt) : 'بدون انقضا'}</span>
                                                </div>
                                            </div>
                                            <div className="flex items-center gap-2 shrink-0">
                                                <button
                                                    disabled={busyKeyId === k.id}
                                                    onClick={() => void handleToggleEnabled(k)}
                                                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-600 text-xs text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700"
                                                >
                                                    {k.enabled ? (
                                                        <>
                                                            <ToggleRight className="w-4 h-4 text-emerald-600" />
                                                            <span>غیرفعال کردن</span>
                                                        </>
                                                    ) : (
                                                        <>
                                                            <ToggleLeft className="w-4 h-4 text-slate-400" />
                                                            <span>فعال کردن</span>
                                                        </>
                                                    )}
                                                </button>
                                                {confirmDeleteId === k.id ? (
                                                    <div className="inline-flex items-center gap-1.5">
                                                        <button
                                                            disabled={busyKeyId === k.id}
                                                            onClick={() => void handleDeleteKey(k.id)}
                                                            className="px-3 py-1.5 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold"
                                                        >
                                                            تایید حذف
                                                        </button>
                                                        <button
                                                            onClick={() => setConfirmDeleteId(null)}
                                                            className="px-2.5 py-1.5 rounded-xl border border-slate-200 dark:border-slate-600 text-xs"
                                                        >
                                                            لغو
                                                        </button>
                                                    </div>
                                                ) : (
                                                    <button
                                                        onClick={() => setConfirmDeleteId(k.id)}
                                                        className="p-2 rounded-xl border border-rose-200 dark:border-rose-800/70 text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-900/30"
                                                        title="لغو و حذف کلید"
                                                    >
                                                        <Trash2 className="w-4 h-4" />
                                                    </button>
                                                )}
                                            </div>
                                        </div>
                                    ))}
                                </div>
                            )}
                        </div>
                    )}

                    {/* TOOLS TAB */}
                    {activeTab === 'tools' && (
                        <div className="bg-white dark:bg-slate-800 rounded-2xl border border-slate-200 dark:border-slate-700 p-5 space-y-4">
                            <div className="flex flex-col sm:flex-row gap-3">
                                <div className="relative flex-1">
                                    <Search className="w-4 h-4 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2" />
                                    <input
                                        type="text"
                                        value={toolSearch}
                                        onChange={(e) => setToolSearch(e.target.value)}
                                        placeholder="جستجو در نام ابزار، توضیحات یا اسکوپ..."
                                        className="w-full pr-9 pl-3 py-2 rounded-xl border border-slate-200 dark:border-slate-600 bg-slate-50 dark:bg-slate-900 text-sm text-slate-900 dark:text-white"
                                    />
                                </div>
                                <select
                                    value={toolScopeFilter}
                                    onChange={(e) => setToolScopeFilter(e.target.value)}
                                    className="px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-600 bg-slate-50 dark:bg-slate-900 text-sm text-slate-900 dark:text-white"
                                >
                                    <option value="ALL">همه اسکوپ‌ها ({tools.length})</option>
                                    {scopes.map((s) => (
                                        <option key={s.id} value={s.id}>
                                            {s.id} — {s.label}
                                        </option>
                                    ))}
                                </select>
                            </div>
                            <div className="overflow-x-auto">
                                <table className="w-full text-sm text-right">
                                    <thead>
                                        <tr className="border-b border-slate-200 dark:border-slate-700 text-xs text-slate-500 dark:text-slate-400">
                                            <th className="py-2.5 px-3">نام ابزار</th>
                                            <th className="py-2.5 px-3">توضیحات</th>
                                            <th className="py-2.5 px-3">اسکوپ لازم</th>
                                        </tr>
                                    </thead>
                                    <tbody className="divide-y divide-slate-100 dark:divide-slate-700/60">
                                        {filteredTools.map((t) => (
                                            <tr key={t.name} className="hover:bg-slate-50/70 dark:hover:bg-slate-700/30">
                                                <td className="py-2.5 px-3 font-mono text-xs text-sky-700 dark:text-sky-300 text-left whitespace-nowrap" dir="ltr">
                                                    {t.name}
                                                </td>
                                                <td className="py-2.5 px-3 text-slate-700 dark:text-slate-200 text-xs">
                                                    <div className="font-semibold">{t.title}</div>
                                                    <div className="text-slate-500 dark:text-slate-400 mt-0.5">{t.description}</div>
                                                </td>
                                                <td className="py-2.5 px-3 whitespace-nowrap">
                                                    <span className="px-2 py-0.5 rounded-md bg-slate-100 dark:bg-slate-900 font-mono text-[11px] text-slate-700 dark:text-slate-300" dir="ltr">
                                                        {t.scope}
                                                    </span>
                                                </td>
                                            </tr>
                                        ))}
                                        {filteredTools.length === 0 && (
                                            <tr>
                                                <td colSpan={3} className="py-8 text-center text-slate-400 text-sm">
                                                    ابزاری با این فیلتر یافت نشد.
                                                </td>
                                            </tr>
                                        )}
                                    </tbody>
                                </table>
                            </div>
                        </div>
                    )}

                    {/* CONNECT TAB */}
                    {activeTab === 'connect' && (
                        <div className="space-y-4">
                            <div className="bg-white dark:bg-slate-800 rounded-2xl border border-slate-200 dark:border-slate-700 p-5 space-y-3">
                                <div className="flex items-center justify-between gap-2">
                                    <div>
                                        <h3 className="font-bold text-slate-900 dark:text-white text-sm">
                                            اتصال مستقیم HTTP (Cursor / Windsurf / n8n / کلاینت‌های MCP)
                                        </h3>
                                        <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                                            همچنین می‌توانید کلید را در هدر <code dir="ltr">X-MCP-API-Key</code> ارسال کنید.
                                        </p>
                                    </div>
                                    <button
                                        onClick={() => void copyText('http-snippet', httpConfigSnippet)}
                                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-100 dark:bg-slate-700 text-xs text-slate-800 dark:text-slate-100"
                                    >
                                        {copiedId === 'http-snippet' ? <Check className="w-3.5 h-3.5 text-emerald-500" /> : <Copy className="w-3.5 h-3.5" />}
                                        <span>کپی JSON</span>
                                    </button>
                                </div>
                                <pre className="p-4 rounded-xl bg-slate-900 text-sky-200 text-xs font-mono overflow-x-auto text-left" dir="ltr">
                                    {httpConfigSnippet}
                                </pre>
                            </div>

                            <div className="bg-white dark:bg-slate-800 rounded-2xl border border-slate-200 dark:border-slate-700 p-5 space-y-3">
                                <div className="flex items-center justify-between gap-2">
                                    <div>
                                        <h3 className="font-bold text-slate-900 dark:text-white text-sm">
                                            اتصال Stdio (Claude Desktop و ابزارهای محلی)
                                        </h3>
                                        <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                                            از پل محلی پروژه (<code dir="ltr">npm run mcp:stdio</code>) برای اتصال ایمن با همان کلید API استفاده می‌کند.
                                        </p>
                                    </div>
                                    <button
                                        onClick={() => void copyText('stdio-snippet', stdioConfigSnippet)}
                                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-100 dark:bg-slate-700 text-xs text-slate-800 dark:text-slate-100"
                                    >
                                        {copiedId === 'stdio-snippet' ? <Check className="w-3.5 h-3.5 text-emerald-500" /> : <Copy className="w-3.5 h-3.5" />}
                                        <span>کپی JSON</span>
                                    </button>
                                </div>
                                <pre className="p-4 rounded-xl bg-slate-900 text-emerald-200 text-xs font-mono overflow-x-auto text-left" dir="ltr">
                                    {stdioConfigSnippet}
                                </pre>
                            </div>

                            <div className="bg-white dark:bg-slate-800 rounded-2xl border border-slate-200 dark:border-slate-700 p-5 space-y-3">
                                <div className="flex items-center justify-between gap-2">
                                    <h3 className="font-bold text-slate-900 dark:text-white text-sm">
                                        تست سریع با cURL
                                    </h3>
                                    <button
                                        onClick={() => void copyText('curl-snippet', curlSnippet)}
                                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-100 dark:bg-slate-700 text-xs text-slate-800 dark:text-slate-100"
                                    >
                                        {copiedId === 'curl-snippet' ? <Check className="w-3.5 h-3.5 text-emerald-500" /> : <Copy className="w-3.5 h-3.5" />}
                                        <span>کپی دستور</span>
                                    </button>
                                </div>
                                <pre className="p-4 rounded-xl bg-slate-900 text-slate-200 text-xs font-mono overflow-x-auto text-left" dir="ltr">
                                    {curlSnippet}
                                </pre>
                            </div>
                        </div>
                    )}

                    {/* LOGS TAB */}
                    {activeTab === 'logs' && (
                        <div className="bg-white dark:bg-slate-800 rounded-2xl border border-slate-200 dark:border-slate-700 p-5 overflow-x-auto">
                            {logs.length === 0 ? (
                                <p className="py-8 text-center text-sm text-slate-400">
                                    هنوز هیچ فراخوانی در گزارش ثبت نشده است.
                                </p>
                            ) : (
                                <table className="w-full text-xs text-right">
                                    <thead>
                                        <tr className="border-b border-slate-200 dark:border-slate-700 text-slate-500 dark:text-slate-400">
                                            <th className="py-2.5 px-2">زمان</th>
                                            <th className="py-2.5 px-2">وضعیت</th>
                                            <th className="py-2.5 px-2">عامل / ایجنت</th>
                                            <th className="py-2.5 px-2">متد / ابزار</th>
                                            <th className="py-2.5 px-2">مدت (ms)</th>
                                            <th className="py-2.5 px-2">IP</th>
                                            <th className="py-2.5 px-2">جزئیات / خطا</th>
                                        </tr>
                                    </thead>
                                    <tbody className="divide-y divide-slate-100 dark:divide-slate-700/60">
                                        {logs.map((row) => (
                                            <tr key={row.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-700/30">
                                                <td className="py-2 px-2 whitespace-nowrap text-slate-500">
                                                    {formatDateTime(row.created_at)}
                                                </td>
                                                <td className="py-2 px-2 whitespace-nowrap">
                                                    <span className={`px-2 py-0.5 rounded-md font-semibold ${statusBadgeClass(row.status)}`}>
                                                        {row.status}
                                                    </span>
                                                </td>
                                                <td className="py-2 px-2 text-slate-800 dark:text-slate-200">
                                                    <div>{row.actor_name}</div>
                                                    <div className="text-[10px] text-slate-400">{row.auth_type}</div>
                                                </td>
                                                <td className="py-2 px-2 font-mono text-sky-700 dark:text-sky-300 text-left whitespace-nowrap" dir="ltr">
                                                    {row.tool_name || row.method}
                                                </td>
                                                <td className="py-2 px-2 whitespace-nowrap text-slate-600 dark:text-slate-300">
                                                    {row.duration_ms}
                                                </td>
                                                <td className="py-2 px-2 font-mono text-[11px] text-slate-500 whitespace-nowrap" dir="ltr">
                                                    {row.request_ip || '—'}
                                                </td>
                                                <td className="py-2 px-2 max-w-xs truncate text-slate-600 dark:text-slate-400" title={row.error_message || row.args_summary || ''}>
                                                    {row.error_message ? (
                                                        <span className="text-rose-600 dark:text-rose-400">{row.error_message}</span>
                                                    ) : (
                                                        <span className="font-mono text-[11px]" dir="ltr">{row.args_summary || '—'}</span>
                                                    )}
                                                </td>
                                            </tr>
                                        ))}
                                    </tbody>
                                </table>
                            )}
                        </div>
                    )}
                </>
            )}
        </div>
    );
};

export default McpCenterPage;
