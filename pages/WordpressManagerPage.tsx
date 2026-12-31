import React, { useEffect, useMemo, useState } from 'react';
import type { MyProfile } from '../types';
import {
    fetchWpConfig,
    fetchWpPages,
    fetchWpPosts,
    fetchWpProducts,
    fetchWpCachedData,
    saveWpConfig,
    syncAllWpData,
    syncInventoryToWpPage,
    testWpConnection,
    type WpPageItem,
    type WpPostItem,
    type WpProductItem,
    type WpSyncHistoryItem,
} from '../services/wordpressClient';
import {
    AlertCircle,
    BookOpen,
    Calendar,
    CheckCircle2,
    Database,
    ExternalLink,
    Globe,
    KeyRound,
    Layers,
    Loader2,
    RefreshCw,
    Save,
    Search,
    Send,
    ShoppingBag,
    Tag,
    X,
    XCircle,
    MessageSquareText,
    Sparkles,
} from 'lucide-react';
import { WpCommentsTab } from '../components/social/WpCommentsTab';
import { WpSeoContentSuiteTab } from '../components/social/WpSeoContentSuiteTab';

interface WordpressManagerPageProps {
    loggedInUser?: MyProfile | null;
}

type TabId = 'config' | 'pages' | 'posts' | 'products' | 'sync' | 'comments' | 'seo_suite' | 'db_cache';

const getTitleString = (title: any): string => {
    if (!title) return '';
    if (typeof title === 'string') return title;
    return title.rendered || '';
};

const formatCurrency = (val: any): string => {
    const num = Number(val);
    if (!Number.isFinite(num) || num <= 0) return 'تماس بگیرید';
    return `${Math.round(num).toLocaleString('fa-IR')} تومان`;
};

const WordpressManagerPage: React.FC<WordpressManagerPageProps> = ({ loggedInUser: _loggedInUser }) => {
    const [activeTab, setActiveTab] = useState<TabId>('pages');
    const [loading, setLoading] = useState<boolean>(true);
    const [error, setError] = useState<string | null>(null);
    const [toast, setToast] = useState<string | null>(null);

    // Config State
    const [configured, setConfigured] = useState<boolean>(false);
    const [siteUrl, setSiteUrl] = useState<string>('');
    const [wpUsername, setWpUsername] = useState<string>('');
    const [wpAppPassword, setWpAppPassword] = useState<string>('');
    const [hasPassword, setHasPassword] = useState<boolean>(false);
    const [saving, setSaving] = useState<boolean>(false);
    const [testing, setTesting] = useState<boolean>(false);
    const [testResult, setTestResult] = useState<{ name: string; slug: string; email: string } | null>(null);

    // Data lists
    const [pages, setPages] = useState<WpPageItem[]>([]);
    const [posts, setPosts] = useState<WpPostItem[]>([]);
    const [products, setProducts] = useState<WpProductItem[]>([]);
    const [history, setHistory] = useState<WpSyncHistoryItem[]>([]);
    const [counts, setCounts] = useState<{ pages: number; posts: number; products: number }>({
        pages: 0,
        posts: 0,
        products: 0,
    });
    const [lastSyncedAt, setLastSyncedAt] = useState<string | null>(null);

    // Search and loading states
    const [searchTerm, setSearchTerm] = useState<string>('');
    const [loadingData, setLoadingData] = useState<boolean>(false);
    const [syncingAll, setSyncingAll] = useState<boolean>(false);

    // Page Inventory Sync state
    const [selectedPageId, setSelectedPageId] = useState<number | ''>('');
    const [syncTitle, setSyncTitle] = useState<string>('بخشنامه فروش و لیست موجودی روز خودروها');
    const [syncNote, setSyncNote] = useState<string>('آخرین قیمت و شرایط فروش نقدی و اقساطی خودروهای صفر و کارکرده');
    const [syncingPage, setSyncingPage] = useState<boolean>(false);

    const showNotice = (msg: string) => {
        setToast(msg);
        window.setTimeout(() => setToast((prev) => (prev === msg ? null : prev)), 3500);
    };

    const loadConfig = async () => {
        setLoading(true);
        setError(null);
        try {
            const cfg = await fetchWpConfig();
            setConfigured(cfg.configured);
            setSiteUrl(cfg.siteUrl || '');
            setWpUsername(cfg.wpUsername || '');
            setHasPassword(cfg.hasPassword);
        } catch (err: any) {
            setError(err?.message || 'خطا در دریافت تنظیمات وردپرس.');
        } finally {
            setLoading(false);
        }
    };

    const loadCachedDatabaseData = async () => {
        try {
            const data = await fetchWpCachedData();
            setPages(data.pages || []);
            setPosts(data.posts || []);
            setProducts(data.products || []);
            setHistory(data.history || []);
            setCounts(data.counts || { pages: 0, posts: 0, products: 0 });
            setLastSyncedAt(data.lastSyncedAt || null);
        } catch {
            // ignore initial cache fetch error
        }
    };

    const loadAllRemoteData = async () => {
        setLoadingData(true);
        setError(null);
        try {
            const [pgList, pList, prList] = await Promise.all([
                fetchWpPages().catch(() => []),
                fetchWpPosts().catch(() => []),
                fetchWpProducts().catch(() => []),
            ]);
            if (pgList.length > 0) setPages(pgList);
            if (pList.length > 0) setPosts(pList);
            if (prList.length > 0) setProducts(prList);
            setCounts({
                pages: pgList.length || pages.length,
                posts: pList.length || posts.length,
                products: prList.length || products.length,
            });
        } catch (err: any) {
            setError(err?.message || 'خطا در دریافت داده‌ها از وردپرس.');
        } finally {
            setLoadingData(false);
        }
    };

    useEffect(() => {
        void loadConfig();
        void loadCachedDatabaseData();
    }, []);

    // Full Sync to AutoLead MySQL Database
    const handleSyncAllToDatabase = async () => {
        setSyncingAll(true);
        setError(null);
        try {
            const res = await syncAllWpData();
            showNotice(`همگام‌سازی موفق: ${res.counts.pages} صفحه، ${res.counts.posts} نوشته و ${res.counts.products} محصول در دیتابیس اتولید ذخیره شدند.`);
            void loadCachedDatabaseData();
        } catch (err: any) {
            setError(err?.message || 'خطا در همگام‌سازی اطلاعات با دیتابیس اتولید.');
        } finally {
            setSyncingAll(false);
        }
    };

    const handleSaveConfig = async (e: React.FormEvent) => {
        e.preventDefault();
        setError(null);
        setSaving(true);
        try {
            await saveWpConfig({
                siteUrl,
                wpUsername,
                wpAppPassword: wpAppPassword.trim() ? wpAppPassword.trim() : undefined,
            });
            setConfigured(true);
            setHasPassword(true);
            setWpAppPassword('');
            showNotice('تنظیمات وردپرس با موفقیت در دیتابیس ذخیره شد.');
        } catch (err: any) {
            setError(err?.message || 'خطا در ذخیره تنظیمات وردپرس.');
        } finally {
            setSaving(false);
        }
    };

    const handleTest = async () => {
        setTesting(true);
        setError(null);
        setTestResult(null);
        try {
            const res = await testWpConnection();
            setTestResult(res.user);
            showNotice(`اتصال موفق! حساب: ${res.user.name}`);
        } catch (err: any) {
            setError(err?.message || 'تست اتصال ناموفق بود.');
        } finally {
            setTesting(false);
        }
    };

    const handleSyncInventory = async (e: React.FormEvent) => {
        e.preventDefault();
        if (!selectedPageId) {
            setError('لطفاً یک صفحه وردپرس را برای همگام‌سازی انتخاب کنید.');
            return;
        }
        setError(null);
        setSyncingPage(true);
        try {
            const res = await syncInventoryToWpPage(Number(selectedPageId), {
                pageTitle: syncTitle.trim() || undefined,
                prependNote: syncNote.trim() || undefined,
            });
            showNotice(res.message || 'لیست موجودی با موفقیت روی صفحه وردپرس همگام‌سازی و در دیتابیس ثبت شد!');
            void loadCachedDatabaseData();
        } catch (err: any) {
            setError(err?.message || 'خطا در همگام‌سازی موجودی با وردپرس.');
        } finally {
            setSyncingPage(false);
        }
    };

    // Filtered lists
    const filteredPages = useMemo(() => {
        const q = searchTerm.trim().toLowerCase();
        if (!q) return pages;
        return pages.filter(
            (p) =>
                getTitleString(p.title).toLowerCase().includes(q) ||
                (p.slug || '').toLowerCase().includes(q) ||
                String(p.id).includes(q)
        );
    }, [pages, searchTerm]);

    const filteredPosts = useMemo(() => {
        const q = searchTerm.trim().toLowerCase();
        if (!q) return posts;
        return posts.filter(
            (p) =>
                getTitleString(p.title).toLowerCase().includes(q) ||
                (p.slug || '').toLowerCase().includes(q) ||
                String(p.id).includes(q)
        );
    }, [posts, searchTerm]);

    const filteredProducts = useMemo(() => {
        const q = searchTerm.trim().toLowerCase();
        if (!q) return products;
        return products.filter(
            (pr) =>
                (pr.name || '').toLowerCase().includes(q) ||
                (pr.slug || '').toLowerCase().includes(q) ||
                (pr.sku || '').toLowerCase().includes(q) ||
                String(pr.id).includes(q)
        );
    }, [products, searchTerm]);

    return (
        <div className="space-y-6 pb-12" dir="rtl">
            {/* Header & Quick Action Banner */}
            <div className="bg-white dark:bg-slate-800 rounded-2xl border border-slate-200 dark:border-slate-700 p-6 shadow-sm">
                <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
                    <div className="flex items-start gap-3">
                        <div className="p-3 rounded-xl bg-sky-100 dark:bg-sky-900/40 text-sky-600 dark:text-sky-300 shrink-0">
                            <Globe className="w-6 h-6" />
                        </div>
                        <div>
                            <div className="flex items-center gap-2 flex-wrap">
                                <h1 className="text-xl font-bold text-slate-900 dark:text-white">
                                    مدیریت یکپارچه وردپرس و ووکامرس (WordPress &amp; WooCommerce)
                                </h1>
                                <span
                                    className={`px-3 py-1 rounded-xl text-xs font-bold ${
                                        configured
                                            ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-300'
                                            : 'bg-amber-100 text-amber-800 dark:bg-amber-950/40 dark:text-amber-300'
                                    }`}
                                >
                                    {configured ? 'اتصال برقرار است ✅' : 'تنظیم نشده ⚠️'}
                                </span>
                            </div>
                            <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                                ذخیره دائمی ساختار صفحات، نوشته‌ها و محصولات ووکامرس در دیتابیس اتولید و انتشار خودکار بخشنامه و لیست موجودی خودروها
                            </p>
                        </div>
                    </div>

                    {/* Database Sync Actions */}
                    <div className="flex items-center gap-2 flex-wrap">
                        <button
                            onClick={() => void handleSyncAllToDatabase()}
                            disabled={syncingAll || !configured}
                            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white text-xs font-bold shadow-sm transition-all"
                            title="دریافت همه صفحات، نوشته‌ها و محصولات از وردپرس و ذخیره در دیتابیس اتولید"
                        >
                            {syncingAll ? <Loader2 className="w-4 h-4 animate-spin" /> : <Database className="w-4 h-4" />}
                            <span>ذخیره کل داده‌ها در دیتابیس اتولید</span>
                        </button>
                        <button
                            onClick={() => void loadAllRemoteData()}
                            disabled={loadingData || !configured}
                            className="p-2.5 rounded-xl border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-700 text-slate-600 dark:text-slate-300"
                            title="بروزرسانی داده‌ها از سایت"
                        >
                            <RefreshCw className={`w-4 h-4 ${loadingData ? 'animate-spin' : ''}`} />
                        </button>
                    </div>
                </div>

                {/* Database Storage Stats Ribbon */}
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 mt-6 pt-5 border-t border-slate-100 dark:border-slate-700">
                    <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-900/40 border border-slate-200/60 dark:border-slate-700/60">
                        <div className="flex items-center gap-1.5 text-xs text-slate-500 dark:text-slate-400">
                            <Layers className="w-3.5 h-3.5 text-sky-500" />
                            <span>صفحات وردپرس و ووکامرس</span>
                        </div>
                        <div className="text-lg font-bold text-slate-800 dark:text-white mt-1">
                            {counts.pages.toLocaleString('fa-IR')} <span className="text-xs font-normal text-slate-400">صفحه</span>
                        </div>
                    </div>

                    <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-900/40 border border-slate-200/60 dark:border-slate-700/60">
                        <div className="flex items-center gap-1.5 text-xs text-slate-500 dark:text-slate-400">
                            <BookOpen className="w-3.5 h-3.5 text-amber-500" />
                            <span>نوشته‌های وبلاگ</span>
                        </div>
                        <div className="text-lg font-bold text-slate-800 dark:text-white mt-1">
                            {counts.posts.toLocaleString('fa-IR')} <span className="text-xs font-normal text-slate-400">مطلب</span>
                        </div>
                    </div>

                    <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-900/40 border border-slate-200/60 dark:border-slate-700/60">
                        <div className="flex items-center gap-1.5 text-xs text-slate-500 dark:text-slate-400">
                            <ShoppingBag className="w-3.5 h-3.5 text-emerald-500" />
                            <span>محصولات ووکامرس</span>
                        </div>
                        <div className="text-lg font-bold text-slate-800 dark:text-white mt-1">
                            {counts.products.toLocaleString('fa-IR')} <span className="text-xs font-normal text-slate-400">محصول</span>
                        </div>
                    </div>

                    <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-900/40 border border-slate-200/60 dark:border-slate-700/60">
                        <div className="flex items-center gap-1.5 text-xs text-slate-500 dark:text-slate-400">
                            <Calendar className="w-3.5 h-3.5 text-purple-500" />
                            <span>آخرین ذخیره‌سازی در دیتابیس</span>
                        </div>
                        <div className="text-xs font-bold text-slate-700 dark:text-slate-300 mt-2 truncate">
                            {lastSyncedAt
                                ? new Date(lastSyncedAt).toLocaleString('fa-IR', { timeZone: 'Asia/Tehran' })
                                : 'هنوز انجام نشده'}
                        </div>
                    </div>
                </div>

                {/* Tabs */}
                <div className="flex flex-wrap gap-2 mt-6 pt-4 border-t border-slate-100 dark:border-slate-700">
                    {[
                        { id: 'pages' as TabId, label: 'صفحات و ساختار ووکامرس', icon: <Layers className="w-4 h-4" />, count: counts.pages },
                        { id: 'posts' as TabId, label: 'نوشته‌ها', icon: <BookOpen className="w-4 h-4" />, count: counts.posts },
                        { id: 'products' as TabId, label: 'محصولات ووکامرس', icon: <ShoppingBag className="w-4 h-4" />, count: counts.products },
                        { id: 'sync' as TabId, label: 'همگام‌سازی موجودی با صفحه', icon: <Send className="w-4 h-4" /> },
                        { id: 'comments' as TabId, label: 'دیدگاه‌ها', icon: <MessageSquareText className="w-4 h-4" /> },
                        { id: 'seo_suite' as TabId, label: 'سئو، سفارشات و محتوا', icon: <Sparkles className="w-4 h-4" /> },
                        { id: 'db_cache' as TabId, label: 'لاگ و ذخایر دیتابیس', icon: <Database className="w-4 h-4" /> },
                        { id: 'config' as TabId, label: 'تنظیمات اتصال', icon: <KeyRound className="w-4 h-4" /> },
                    ].map((tab) => (
                        <button
                            key={tab.id}
                            onClick={() => {
                                setActiveTab(tab.id);
                                setSearchTerm('');
                            }}
                            className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-xl text-xs font-bold transition-colors ${
                                activeTab === tab.id
                                    ? 'bg-sky-600 text-white shadow-sm'
                                    : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-700/60'
                            }`}
                        >
                            {tab.icon}
                            <span>{tab.label}</span>
                            {tab.count !== undefined && tab.count > 0 && (
                                <span
                                    className={`px-1.5 py-0.5 rounded-md text-[11px] ${
                                        activeTab === tab.id
                                            ? 'bg-white/20 text-white'
                                            : 'bg-slate-200 dark:bg-slate-700 text-slate-700 dark:text-slate-200'
                                    }`}
                                >
                                    {tab.count}
                                </span>
                            )}
                        </button>
                    ))}
                </div>
            </div>

            {/* Toasts & Errors */}
            {toast && (
                <div className="p-3.5 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-200 text-xs flex items-center gap-2 shadow-sm">
                    <CheckCircle2 className="w-4 h-4 shrink-0" />
                    <span className="font-medium">{toast}</span>
                </div>
            )}
            {error && (
                <div className="p-3.5 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 text-rose-800 dark:text-rose-200 text-xs flex items-center justify-between gap-2 shadow-sm">
                    <div className="flex items-center gap-2">
                        <XCircle className="w-4 h-4 shrink-0" />
                        <span className="font-medium">{error}</span>
                    </div>
                    <button
                        onClick={() => setError(null)}
                        className="p-1 hover:bg-rose-100 dark:hover:bg-rose-900/50 rounded-lg text-rose-600 dark:text-rose-400"
                    >
                        <X className="w-4 h-4" />
                    </button>
                </div>
            )}

            {loading ? (
                <div className="bg-white dark:bg-slate-800 rounded-2xl border border-slate-200 dark:border-slate-700 p-12 flex items-center justify-center gap-2 text-slate-500">
                    <Loader2 className="w-5 h-5 animate-spin" />
                    <span>در حال بارگذاری اطلاعات وردپرس...</span>
                </div>
            ) : (
                <>
                    {/* TAB: PAGES STRUCTURE */}
                    {activeTab === 'pages' && (
                        <div className="bg-white dark:bg-slate-800 rounded-2xl border border-slate-200 dark:border-slate-700 p-6 space-y-4 shadow-sm">
                            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                                <div>
                                    <h2 className="text-base font-bold text-slate-900 dark:text-white">
                                        ساختار صفحات وردپرس و ووکامرس ({filteredPages.length})
                                    </h2>
                                    <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                                        صفحات اصلی، صفحات اختصاصی ووکامرس (فروشگاه، سبد خرید، حساب کاربری) ذخیره‌شده در دیتابیس اتولید
                                    </p>
                                </div>
                                <div className="relative min-w-[220px]">
                                    <Search className="w-4 h-4 text-slate-400 absolute right-3 top-2.5" />
                                    <input
                                        type="text"
                                        placeholder="جستجو در صفحات..."
                                        value={searchTerm}
                                        onChange={(e) => setSearchTerm(e.target.value)}
                                        className="w-full pr-9 pl-3 py-1.5 text-xs rounded-xl border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 text-slate-800 dark:text-white"
                                    />
                                </div>
                            </div>

                            <div className="space-y-2 max-h-[580px] overflow-y-auto pr-1">
                                {filteredPages.map((pg) => {
                                    const title = getTitleString(pg.title);
                                    const isWc =
                                        Boolean(pg.is_woocommerce_page) ||
                                        ['shop', 'cart', 'checkout', 'my-account'].includes(pg.slug);
                                    return (
                                        <div
                                            key={pg.id}
                                            className="p-3.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900/50 flex flex-col sm:flex-row sm:items-center justify-between gap-3 hover:border-sky-300 transition-colors"
                                        >
                                            <div className="space-y-1 min-w-0">
                                                <div className="flex items-center gap-2 flex-wrap">
                                                    <span className="font-bold text-sm text-slate-900 dark:text-white">
                                                        {title || '(بدون عنوان)'}
                                                    </span>
                                                    {isWc && (
                                                        <span className="px-2 py-0.5 rounded-md bg-purple-100 text-purple-700 dark:bg-purple-950/50 dark:text-purple-300 text-[10px] font-bold">
                                                            صفحه ووکامرس 🛍️
                                                        </span>
                                                    )}
                                                    <span className="px-2 py-0.5 rounded-md bg-slate-200 dark:bg-slate-700 text-slate-700 dark:text-slate-300 text-[10px]">
                                                        {pg.status === 'publish' ? 'منتشر شده' : pg.status}
                                                    </span>
                                                </div>
                                                <div className="text-slate-400 font-mono text-[11px] flex items-center gap-3" dir="ltr">
                                                    <span>/slug: {pg.slug}</span>
                                                    <span>ID: {pg.wp_id || pg.id}</span>
                                                    {pg.parent ? <span>والد: {pg.parent}</span> : null}
                                                    <span>ترتیب: {pg.menu_order || 0}</span>
                                                </div>
                                            </div>

                                            <div className="flex items-center gap-2 shrink-0">
                                                <button
                                                    onClick={() => {
                                                        setSelectedPageId(pg.wp_id || pg.id);
                                                        setSyncTitle(title);
                                                        setActiveTab('sync');
                                                    }}
                                                    className="px-3 py-1.5 rounded-lg bg-sky-50 dark:bg-sky-950/40 text-sky-700 dark:text-sky-300 hover:bg-sky-100 text-xs font-bold"
                                                >
                                                    همگام‌سازی موجودی با این صفحه
                                                </button>
                                                {pg.link && (
                                                    <a
                                                        href={pg.link}
                                                        target="_blank"
                                                        rel="noreferrer"
                                                        className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-500 hover:text-sky-600 hover:bg-white"
                                                        title="مشاهده صفحه در سایت"
                                                    >
                                                        <ExternalLink className="w-4 h-4" />
                                                    </a>
                                                )}
                                            </div>
                                        </div>
                                    );
                                })}
                                {filteredPages.length === 0 && (
                                    <div className="py-12 text-center text-xs text-slate-400">
                                        صفحه‌ای مطابق جستجو یافت نشد. برای دریافت از سایت، روی «ذخیره کل داده‌ها در دیتابیس اتولید» کلیک کنید.
                                    </div>
                                )}
                            </div>
                        </div>
                    )}

                    {/* TAB: POSTS */}
                    {activeTab === 'posts' && (
                        <div className="bg-white dark:bg-slate-800 rounded-2xl border border-slate-200 dark:border-slate-700 p-6 space-y-4 shadow-sm">
                            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                                <div>
                                    <h2 className="text-base font-bold text-slate-900 dark:text-white">
                                        نوشته‌ها و مقالات وبلاگ ({filteredPosts.length})
                                    </h2>
                                    <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                                        تمام نوشته‌های سایت وردپرس ذخیره‌شده و متصل به دیتابیس اتولید
                                    </p>
                                </div>
                                <div className="relative min-w-[220px]">
                                    <Search className="w-4 h-4 text-slate-400 absolute right-3 top-2.5" />
                                    <input
                                        type="text"
                                        placeholder="جستجو در نوشته‌ها..."
                                        value={searchTerm}
                                        onChange={(e) => setSearchTerm(e.target.value)}
                                        className="w-full pr-9 pl-3 py-1.5 text-xs rounded-xl border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 text-slate-800 dark:text-white"
                                    />
                                </div>
                            </div>

                            <div className="space-y-2 max-h-[580px] overflow-y-auto pr-1">
                                {filteredPosts.map((pst) => {
                                    const title = getTitleString(pst.title);
                                    const dateVal = pst.post_date || pst.date;
                                    return (
                                        <div
                                            key={pst.id}
                                            className="p-3.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900/50 flex flex-col sm:flex-row sm:items-center justify-between gap-3 hover:border-amber-300 transition-colors"
                                        >
                                            <div className="space-y-1 min-w-0">
                                                <div className="flex items-center gap-2 flex-wrap">
                                                    <span className="font-bold text-sm text-slate-900 dark:text-white">
                                                        {title || '(بدون عنوان)'}
                                                    </span>
                                                    <span className="px-2 py-0.5 rounded-md bg-amber-100 text-amber-800 dark:bg-amber-950/40 dark:text-amber-300 text-[10px] font-bold">
                                                        {pst.status === 'publish' ? 'منتشر شده' : pst.status}
                                                    </span>
                                                </div>
                                                <div className="text-slate-400 font-mono text-[11px] flex items-center gap-3" dir="ltr">
                                                    <span>/slug: {pst.slug}</span>
                                                    <span>ID: {pst.wp_id || pst.id}</span>
                                                    {dateVal && (
                                                        <span>
                                                            تاریخ: {new Date(dateVal).toLocaleDateString('fa-IR')}
                                                        </span>
                                                    )}
                                                </div>
                                            </div>

                                            {pst.link && (
                                                <a
                                                    href={pst.link}
                                                    target="_blank"
                                                    rel="noreferrer"
                                                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:text-sky-600 text-xs font-bold shrink-0"
                                                >
                                                    <span>مشاهده نوشته</span>
                                                    <ExternalLink className="w-3.5 h-3.5" />
                                                </a>
                                            )}
                                        </div>
                                    );
                                })}
                                {filteredPosts.length === 0 && (
                                    <div className="py-12 text-center text-xs text-slate-400">
                                        نوشته‌ای یافت نشد.
                                    </div>
                                )}
                            </div>
                        </div>
                    )}

                    {/* TAB: WOOCOMMERCE PRODUCTS */}
                    {activeTab === 'products' && (
                        <div className="bg-white dark:bg-slate-800 rounded-2xl border border-slate-200 dark:border-slate-700 p-6 space-y-4 shadow-sm">
                            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                                <div>
                                    <h2 className="text-base font-bold text-slate-900 dark:text-white">
                                        محصولات فروشگاه ووکامرس ({filteredProducts.length})
                                    </h2>
                                    <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                                        لوازم جانبی، خودروها و قطعات ثبت‌شده در ووکامرس ذخیره شده در دیتابیس اتولید
                                    </p>
                                </div>
                                <div className="relative min-w-[220px]">
                                    <Search className="w-4 h-4 text-slate-400 absolute right-3 top-2.5" />
                                    <input
                                        type="text"
                                        placeholder="جستجو در محصولات..."
                                        value={searchTerm}
                                        onChange={(e) => setSearchTerm(e.target.value)}
                                        className="w-full pr-9 pl-3 py-1.5 text-xs rounded-xl border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 text-slate-800 dark:text-white"
                                    />
                                </div>
                            </div>

                            <div className="space-y-2 max-h-[580px] overflow-y-auto pr-1">
                                {filteredProducts.map((pr) => {
                                    const inStock = pr.stock_status === 'instock';
                                    return (
                                        <div
                                            key={pr.id}
                                            className="p-3.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900/50 flex flex-col sm:flex-row sm:items-center justify-between gap-3 hover:border-emerald-300 transition-colors"
                                        >
                                            <div className="space-y-1 min-w-0">
                                                <div className="flex items-center gap-2 flex-wrap">
                                                    <span className="font-bold text-sm text-slate-900 dark:text-white">
                                                        {pr.name}
                                                    </span>
                                                    <span
                                                        className={`px-2 py-0.5 rounded-md text-[10px] font-bold ${
                                                            inStock
                                                                ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-300'
                                                                : 'bg-rose-100 text-rose-800 dark:bg-rose-950/40 dark:text-rose-300'
                                                        }`}
                                                    >
                                                        {inStock ? 'موجود در انبار' : 'ناموجود'}
                                                    </span>
                                                    {pr.sku && (
                                                        <span className="px-1.5 py-0.5 rounded bg-slate-200 dark:bg-slate-700 text-slate-700 dark:text-slate-300 text-[10px] font-mono">
                                                            کد: {pr.sku}
                                                        </span>
                                                    )}
                                                </div>
                                                <div className="text-slate-400 font-mono text-[11px] flex items-center gap-3" dir="ltr">
                                                    <span>/slug: {pr.slug}</span>
                                                    <span>ID: {pr.wp_id || pr.id}</span>
                                                    {pr.stock_quantity !== null && pr.stock_quantity !== undefined && (
                                                        <span>تعداد موجود: {pr.stock_quantity}</span>
                                                    )}
                                                </div>
                                            </div>

                                            <div className="flex items-center gap-3 shrink-0">
                                                <div className="text-left font-bold text-emerald-600 dark:text-emerald-400 text-sm">
                                                    {formatCurrency(pr.price)}
                                                </div>
                                                {pr.permalink && (
                                                    <a
                                                        href={pr.permalink}
                                                        target="_blank"
                                                        rel="noreferrer"
                                                        className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-500 hover:text-emerald-600 hover:bg-white"
                                                        title="مشاهده محصول در ووکامرس"
                                                    >
                                                        <ExternalLink className="w-4 h-4" />
                                                    </a>
                                                )}
                                            </div>
                                        </div>
                                    );
                                })}
                                {filteredProducts.length === 0 && (
                                    <div className="py-12 text-center text-xs text-slate-400">
                                        محصولی یافت نشد. روی «ذخیره کل داده‌ها در دیتابیس اتولید» کلیک کنید تا محصولات ووکامرس واکشی شوند.
                                    </div>
                                )}
                            </div>
                        </div>
                    )}

                    {/* TAB: INVENTORY PAGE SYNC */}
                    {activeTab === 'sync' && (
                        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
                            <form
                                onSubmit={handleSyncInventory}
                                className="lg:col-span-7 bg-white dark:bg-slate-800 rounded-2xl border border-slate-200 dark:border-slate-700 p-6 space-y-4 shadow-sm"
                            >
                                <div>
                                    <h2 className="text-base font-bold text-slate-900 dark:text-white">
                                        همگام‌سازی لیست موجودی و بخشنامه‌ها با صفحه وردپرس
                                    </h2>
                                    <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                                        با انتخاب صفحه، سیستم جامع‌ترین جدول بخشنامه فروش و موجودی را به همراه جزئیات کامل اقساط، قیمت و رنگ‌ها مستقیماً روی سایت وردپرس منتشر کرده و در دیتابیس اتولید نیز ذخیره می‌کند.
                                    </p>
                                </div>

                                <div>
                                    <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1.5">
                                        صفحه مقصد در وردپرس *
                                    </label>
                                    <select
                                        value={selectedPageId}
                                        onChange={(e) => setSelectedPageId(e.target.value ? Number(e.target.value) : '')}
                                        className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 text-sm text-slate-900 dark:text-white"
                                        required
                                    >
                                        <option value="">-- لطفاً یک صفحه را انتخاب کنید --</option>
                                        {pages.map((pg) => {
                                            const id = pg.wp_id || pg.id;
                                            return (
                                                <option key={id} value={id}>
                                                    {getTitleString(pg.title) || `صفحه #${id}`} (slug: {pg.slug} | ID: {id})
                                                </option>
                                            );
                                        })}
                                    </select>
                                </div>

                                <div>
                                    <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1.5">
                                        عنوان صفحه (اختیاری - در صورت نیاز به تغییر عنوان صفحه وردپرس)
                                    </label>
                                    <input
                                        type="text"
                                        value={syncTitle}
                                        onChange={(e) => setSyncTitle(e.target.value)}
                                        placeholder="بخشنامه فروش و لیست موجودی روز خودروها"
                                        className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 text-sm text-slate-900 dark:text-white"
                                    />
                                </div>

                                <div>
                                    <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1.5">
                                        متن پیام یا اطلاعیه بالای جدول (اختیاری)
                                    </label>
                                    <textarea
                                        rows={3}
                                        value={syncNote}
                                        onChange={(e) => setSyncNote(e.target.value)}
                                        placeholder="مثال: آخرین قیمت و شرایط فروش نقدی و اقساطی خودروهای صفر و کارکرده"
                                        className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 text-sm text-slate-900 dark:text-white"
                                    />
                                </div>

                                <div className="pt-2">
                                    <button
                                        type="submit"
                                        disabled={syncingPage || !selectedPageId}
                                        className="w-full py-3 rounded-xl bg-sky-600 hover:bg-sky-700 disabled:opacity-50 text-white text-sm font-bold flex items-center justify-center gap-2 shadow-sm transition-all"
                                    >
                                        {syncingPage ? (
                                            <>
                                                <Loader2 className="w-5 h-5 animate-spin" />
                                                <span>در حال استخراج و انتشار جدول موجودی روی سایت...</span>
                                            </>
                                        ) : (
                                            <>
                                                <Send className="w-4 h-4" />
                                                <span>انتشار و همگام‌سازی مستقیم موجودی روی وردپرس</span>
                                            </>
                                        )}
                                    </button>
                                </div>
                            </form>

                            {/* Features preview sidebar */}
                            <div className="lg:col-span-5 space-y-4">
                                <div className="bg-sky-50 dark:bg-sky-950/30 rounded-2xl border border-sky-200 dark:border-sky-800 p-5 space-y-3 text-xs text-sky-900 dark:text-sky-200">
                                    <h3 className="font-bold text-sm flex items-center gap-2">
                                        <CheckCircle2 className="w-4 h-4 text-sky-600 shrink-0" />
                                        <span>ویژگی‌های همگام‌سازی پیشرفته موجودی:</span>
                                    </h3>
                                    <ul className="space-y-2 text-sky-800 dark:text-sky-300 list-disc list-inside">
                                        <li>استخراج مستقیم از جدول <strong>conditions</strong> بر اساس خودروهای فعال</li>
                                        <li>طراحی کاملاً واکنش‌گرا (Responsive) با استایل‌های سازگار با قالب‌های وردپرس</li>
                                        <li>تبدیل خودکار جدول اقساط و جداول درون توضیحات به جدول‌های شکیل</li>
                                        <li>نمایش وضعیت تحویل فوری، موعد تحویل و رنگ‌های موجود خودروها</li>
                                        <li>ثبت زمان بروزرسانی رسمی بر اساس تایم‌زون تهران (Asia/Tehran)</li>
                                        <li>ذخیره فوری نسخه جدید صفحه در دیتابیس اتولید</li>
                                    </ul>
                                </div>

                                <div className="bg-white dark:bg-slate-800 rounded-2xl border border-slate-200 dark:border-slate-700 p-5 space-y-2 shadow-sm">
                                    <h4 className="font-bold text-xs text-slate-800 dark:text-white">صفحه انتخاب‌شده:</h4>
                                    {selectedPageId ? (
                                        <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-900/60 border border-slate-200 dark:border-slate-700 text-xs text-slate-700 dark:text-slate-300 space-y-1">
                                            <div>شناسه صفحه: <strong>{selectedPageId}</strong></div>
                                            {pages.find((p) => (p.wp_id || p.id) === Number(selectedPageId)) && (
                                                <div>
                                                    عنوان: <strong>{getTitleString(pages.find((p) => (p.wp_id || p.id) === Number(selectedPageId))?.title)}</strong>
                                                </div>
                                            )}
                                        </div>
                                    ) : (
                                        <p className="text-xs text-slate-400">صفحه‌ای انتخاب نشده است.</p>
                                    )}
                                </div>
                            </div>
                        </div>
                    )}

                    {/* TAB: DATABASE CACHE & LOGS */}
                    {activeTab === 'db_cache' && (
                        <div className="bg-white dark:bg-slate-800 rounded-2xl border border-slate-200 dark:border-slate-700 p-6 space-y-5 shadow-sm">
                            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                                <div>
                                    <h2 className="text-base font-bold text-slate-900 dark:text-white">
                                        داده‌های ذخیره شده در دیتابیس اتولید (MySQL)
                                    </h2>
                                    <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                                        جداول wp_pages_cache، wp_posts_cache و wp_products_cache و تاریخچه همگام‌سازی‌ها
                                    </p>
                                </div>
                                <button
                                    onClick={() => void handleSyncAllToDatabase()}
                                    disabled={syncingAll}
                                    className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-sky-600 hover:bg-sky-700 disabled:opacity-50 text-white text-xs font-bold shadow-sm"
                                >
                                    {syncingAll && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                                    <span>همگام‌سازی مجدد با دیتابیس</span>
                                </button>
                            </div>

                            {/* Tables Summary */}
                            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                                <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900/40">
                                    <div className="text-xs font-bold text-slate-500 dark:text-slate-400">جدول wp_pages_cache</div>
                                    <div className="text-xl font-extrabold text-sky-600 dark:text-sky-400 mt-1">
                                        {counts.pages.toLocaleString('fa-IR')} رکورد
                                    </div>
                                    <div className="text-[11px] text-slate-400 mt-1">ساختار کامل صفحات و منوهای وردپرس</div>
                                </div>

                                <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900/40">
                                    <div className="text-xs font-bold text-slate-500 dark:text-slate-400">جدول wp_posts_cache</div>
                                    <div className="text-xl font-extrabold text-amber-600 dark:text-amber-400 mt-1">
                                        {counts.posts.toLocaleString('fa-IR')} رکورد
                                    </div>
                                    <div className="text-[11px] text-slate-400 mt-1">نوشته‌ها، مقالات و تاریخ‌های انتشار</div>
                                </div>

                                <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900/40">
                                    <div className="text-xs font-bold text-slate-500 dark:text-slate-400">جدول wp_products_cache</div>
                                    <div className="text-xl font-extrabold text-emerald-600 dark:text-emerald-400 mt-1">
                                        {counts.products.toLocaleString('fa-IR')} رکورد
                                    </div>
                                    <div className="text-[11px] text-slate-400 mt-1">محصولات ووکامرس، قیمت‌ها و موجودی انبار</div>
                                </div>
                            </div>

                            {/* Sync History Table */}
                            <div className="space-y-3 pt-3">
                                <h3 className="text-sm font-bold text-slate-800 dark:text-white">
                                    تاریخچه آخرین همگام‌سازی‌ها (wp_sync_history):
                                </h3>
                                <div className="overflow-x-auto rounded-xl border border-slate-200 dark:border-slate-700">
                                    <table className="w-full text-xs text-right">
                                        <thead className="bg-slate-100 dark:bg-slate-900/80 text-slate-700 dark:text-slate-300 font-bold">
                                            <tr>
                                                <th className="p-3">#</th>
                                                <th className="p-3">نوع عملیات</th>
                                                <th className="p-3">تعداد رکوردهای همگام</th>
                                                <th className="p-3">توسط کاربر</th>
                                                <th className="p-3">تاریخ و ساعت (تهران)</th>
                                            </tr>
                                        </thead>
                                        <tbody className="divide-y divide-slate-200 dark:divide-slate-700">
                                            {history.map((h, i) => (
                                                <tr key={h.id} className="hover:bg-slate-50 dark:hover:bg-slate-900/30">
                                                    <td className="p-3 font-bold text-slate-400">{i + 1}</td>
                                                    <td className="p-3 font-semibold text-slate-800 dark:text-white">
                                                        {h.sync_type === 'all_structures_and_products'
                                                            ? 'همگام‌سازی کل داده‌ها (صفحات، نوشته‌ها و محصولات)'
                                                            : h.sync_type === 'page_inventory_sync'
                                                            ? 'انتشار موجودی روی صفحه وردپرس'
                                                            : h.sync_type}
                                                    </td>
                                                    <td className="p-3 font-bold text-emerald-600 dark:text-emerald-400">
                                                        {h.items_synced.toLocaleString('fa-IR')} مورد
                                                    </td>
                                                    <td className="p-3 text-slate-600 dark:text-slate-300">
                                                        {h.synced_by || 'سیستم'}
                                                    </td>
                                                    <td className="p-3 text-slate-500 font-mono text-[11px]" dir="ltr">
                                                        {new Date(h.created_at).toLocaleString('fa-IR', { timeZone: 'Asia/Tehran' })}
                                                    </td>
                                                </tr>
                                            ))}
                                            {history.length === 0 && (
                                                <tr>
                                                    <td colSpan={5} className="p-6 text-center text-slate-400">
                                                        هنوز تاریخچه‌ای ثبت نشده است.
                                                    </td>
                                                </tr>
                                            )}
                                        </tbody>
                                    </table>
                                </div>
                            </div>
                        </div>
                    )}

                    {/* TAB: CONFIG */}
                    {activeTab === 'config' && (
                        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
                            <form
                                onSubmit={handleSaveConfig}
                                className="lg:col-span-7 bg-white dark:bg-slate-800 rounded-2xl border border-slate-200 dark:border-slate-700 p-6 space-y-4 shadow-sm"
                            >
                                <h2 className="text-base font-bold text-slate-900 dark:text-white">
                                    مشخصات اتصال به وردپرس (WordPress REST API)
                                </h2>
                                <p className="text-xs text-slate-500 dark:text-slate-400">
                                    برای اتصال به وردپرس، یک Application Password از بخش کاربران پیشخوان بسازید.
                                </p>

                                <div>
                                    <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1.5">
                                        آدرس سایت وردپرس (URL) *
                                    </label>
                                    <input
                                        type="url"
                                        value={siteUrl}
                                        onChange={(e) => setSiteUrl(e.target.value)}
                                        placeholder="https://hoseinikhodro.com"
                                        className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 text-sm text-slate-900 dark:text-white"
                                        required
                                        dir="ltr"
                                    />
                                </div>

                                <div>
                                    <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1.5">
                                        نام کاربری مدیر وردپرس *
                                    </label>
                                    <input
                                        type="text"
                                        value={wpUsername}
                                        onChange={(e) => setWpUsername(e.target.value)}
                                        placeholder="admin"
                                        className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 text-sm text-slate-900 dark:text-white"
                                        required
                                        dir="ltr"
                                    />
                                </div>

                                <div>
                                    <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1.5">
                                        رمز عبور اپلیکیشن (Application Password) {hasPassword && '(ثبت‌شده - برای تغییر وارد کنید)'}
                                    </label>
                                    <input
                                        type="password"
                                        value={wpAppPassword}
                                        onChange={(e) => setWpAppPassword(e.target.value)}
                                        placeholder="xxxx xxxx xxxx xxxx"
                                        className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 text-sm text-slate-900 dark:text-white font-mono"
                                        dir="ltr"
                                    />
                                </div>

                                <div className="flex items-center justify-end gap-3 pt-2">
                                    <button
                                        type="button"
                                        disabled={!configured || testing}
                                        onClick={() => void handleTest()}
                                        className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl border border-slate-200 dark:border-slate-600 text-xs font-bold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700 disabled:opacity-50"
                                    >
                                        {testing && <Loader2 className="w-4 h-4 animate-spin" />}
                                        <span>تست اتصال</span>
                                    </button>
                                    <button
                                        type="submit"
                                        disabled={saving}
                                        className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-sky-600 hover:bg-sky-700 disabled:opacity-50 text-white text-xs font-bold shadow-sm"
                                    >
                                        {saving && <Loader2 className="w-4 h-4 animate-spin" />}
                                        <Save className="w-4 h-4" />
                                        <span>ذخیره تنظیمات</span>
                                    </button>
                                </div>
                            </form>

                            <div className="lg:col-span-5 space-y-4">
                                <div className="bg-white dark:bg-slate-800 rounded-2xl border border-slate-200 dark:border-slate-700 p-6 space-y-3 shadow-sm">
                                    <h3 className="text-sm font-bold text-slate-800 dark:text-white">وضعیت اتصال به وردپرس</h3>
                                    {testResult ? (
                                        <div className="p-4 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 text-xs text-emerald-900 dark:text-emerald-200 space-y-1">
                                            <div className="font-bold">اتصال با موفقیت برقرار شد! ✅</div>
                                            <div>نام حساب کاربری: {testResult.name}</div>
                                            <div>نام کاربری: {testResult.slug}</div>
                                            {testResult.email && <div>ایمیل: {testResult.email}</div>}
                                        </div>
                                    ) : (
                                        <p className="text-xs text-slate-500 dark:text-slate-400">
                                            روی دکمه «تست اتصال» کلیک کنید تا از صحت دسترسی به وردپرس و ووکامرس مطمئن شوید.
                                        </p>
                                    )}
                                </div>

                                <div className="bg-sky-50 dark:bg-sky-950/30 rounded-2xl border border-sky-200 dark:border-sky-800 p-6 space-y-2 text-xs text-sky-900 dark:text-sky-200">
                                    <h3 className="font-bold">راهنمای ساخت Application Password در وردپرس:</h3>
                                    <ol className="list-decimal list-inside space-y-1.5 text-sky-800 dark:text-sky-300">
                                        <li>به پیشخوان وردپرس &gt; کاربران &gt; شناسنامه من بروید.</li>
                                        <li>به بخش «رمزهای عبور برنامه (Application Passwords)» بروید.</li>
                                        <li>یک نام دلخواه (مثلاً AutoLead) وارد کرده و روی افزودن کلیک کنید.</li>
                                        <li>رمز عبور تولیدشده را کپی کرده و در فیلد بالا قرار دهید.</li>
                                    </ol>
                                </div>
                            </div>
                        </div>
                    )}
                    {activeTab === 'comments' && (
                        <WpCommentsTab showToast={(msg, _type) => showNotice(msg)} />
                    )}
                    {activeTab === 'seo_suite' && (
                        <WpSeoContentSuiteTab showToast={(msg, _type) => showNotice(msg)} />
                    )}
                </>
            )}
        </div>
    );
};

export default WordpressManagerPage;
