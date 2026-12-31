import React, { useCallback, useEffect, useState } from 'react';
import DOMPurify from 'dompurify';
import {
    createWpCategory,
    createWpTag,
    fetchWpOrders,
    fetchWpSeoScores,
    fetchWpTaxonomies,
    generateCatalogContent,
    runCompetitorAnalysis,
    runContentGapFinder,
    saveWpPost,
    scoreWpPostSeo,
    syncWpOrders,
    syncWpTaxonomies,
    type WpOrderItem,
    type WpSeoRow,
    type WpTermItem,
} from '../../services/wordpressClient';
import { getApiBaseUrl } from '../../utils/runtimeConfig';
import { formatTehranDateTime } from '../../utils/tehranTime';
import {
    BarChart3,
    FileEdit,
    FolderTree,
    Loader2,
    Plus,
    RefreshCw,
    Search,
    ShoppingBag,
    Sparkles,
    Target,
} from 'lucide-react';

interface WpSeoContentSuiteTabProps {
    showToast: (msg: string, type: 'success' | 'error') => void;
    initialSubTab?: 'seo' | 'taxonomies' | 'orders' | 'catalog_ai' | 'competitors' | 'gaps';
}

export const WpSeoContentSuiteTab: React.FC<WpSeoContentSuiteTabProps> = ({
    showToast,
    initialSubTab = 'seo',
}) => {
    const [subTab, setSubTab] = useState(initialSubTab);

    // Taxonomies
    const [categories, setCategories] = useState<WpTermItem[]>([]);
    const [tags, setTags] = useState<WpTermItem[]>([]);
    const [syncingTax, setSyncingTax] = useState(false);
    const [newCatName, setNewCatName] = useState('');
    const [newTagName, setNewTagName] = useState('');

    // Orders
    const [orders, setOrders] = useState<WpOrderItem[]>([]);
    const [orderStatus, setOrderStatus] = useState('all');
    const [syncingOrders, setSyncingOrders] = useState(false);

    // SEO
    const [seoRows, setSeoRows] = useState<WpSeoRow[]>([]);
    const [scoringId, setScoringId] = useState<number | null>(null);
    const [selectedSeo, setSelectedSeo] = useState<any | null>(null);
    const [selectedSeoTitle, setSelectedSeoTitle] = useState('');

    // Car Catalog -> AI Writer
    const [cars, setCars] = useState<any[]>([]);
    const [selectedCarId, setSelectedCarId] = useState('');
    const [articleType, setArticleType] = useState('بررسی تخصصی و راهنمای خرید');
    const [targetKeyword, setTargetKeyword] = useState('');
    const [generatingArticle, setGeneratingArticle] = useState(false);
    const [generatedArticle, setGeneratedArticle] = useState<any | null>(null);
    const [publishingDraft, setPublishingDraft] = useState(false);

    // Competitors
    const [competitorsText, setCompetitorsText] = useState('');
    const [marketFocus, setMarketFocus] = useState('');
    const [analyzingComp, setAnalyzingComp] = useState(false);
    const [compResult, setCompResult] = useState<any | null>(null);

    // Content Gaps
    const [gapNotes, setGapNotes] = useState('');
    const [findingGaps, setFindingGaps] = useState(false);
    const [gapResult, setGapResult] = useState<any | null>(null);

    const loadTaxonomies = useCallback(async () => {
        try {
            const d = await fetchWpTaxonomies();
            setCategories(d.categories || []);
            setTags(d.tags || []);
        } catch {}
    }, []);

    const loadOrders = useCallback(async () => {
        try {
            const d = await fetchWpOrders(orderStatus);
            setOrders(Array.isArray(d) ? d : []);
        } catch {}
    }, [orderStatus]);

    const loadSeo = useCallback(async () => {
        try {
            const d = await fetchWpSeoScores();
            setSeoRows(Array.isArray(d) ? d : []);
        } catch {}
    }, []);

    const loadCars = useCallback(async () => {
        try {
            const token = localStorage.getItem('authToken') || sessionStorage.getItem('authToken');
            const res = await fetch(`${getApiBaseUrl()}/cars`, {
                headers: token ? { Authorization: `Bearer ${token}` } : {},
            });
            if (res.ok) {
                const d = await res.json();
                const list = Array.isArray(d) ? d : Array.isArray(d?.data) ? d.data : [];
                setCars(list);
            }
        } catch {}
    }, []);

    useEffect(() => {
        if (subTab === 'taxonomies') void loadTaxonomies();
        if (subTab === 'orders') void loadOrders();
        if (subTab === 'seo') void loadSeo();
        if (subTab === 'catalog_ai') void loadCars();
    }, [subTab, loadTaxonomies, loadOrders, loadSeo, loadCars]);

    const handleSyncTax = async () => {
        setSyncingTax(true);
        try {
            const res = await syncWpTaxonomies();
            await loadTaxonomies();
            showToast(`${res.categoriesCount} دسته‌بندی و ${res.tagsCount} برچسب همگام‌سازی شد.`, 'success');
        } catch (err) {
            showToast(err instanceof Error ? err.message : 'خطا در همگام‌سازی', 'error');
        } finally {
            setSyncingTax(false);
        }
    };

    const handleCreateCat = async (e: React.FormEvent) => {
        e.preventDefault();
        if (!newCatName.trim()) return;
        try {
            await createWpCategory({ name: newCatName.trim() });
            setNewCatName('');
            await loadTaxonomies();
            showToast('دسته‌بندی جدید در وردپرس ساخته شد.', 'success');
        } catch (err) {
            showToast(err instanceof Error ? err.message : 'خطا در ایجاد دسته‌بندی', 'error');
        }
    };

    const handleCreateTag = async (e: React.FormEvent) => {
        e.preventDefault();
        if (!newTagName.trim()) return;
        try {
            await createWpTag({ name: newTagName.trim() });
            setNewTagName('');
            await loadTaxonomies();
            showToast('برچسب جدید در وردپرس ساخته شد.', 'success');
        } catch (err) {
            showToast(err instanceof Error ? err.message : 'خطا در ایجاد برچسب', 'error');
        }
    };

    const handleSyncOrders = async () => {
        setSyncingOrders(true);
        try {
            const res = await syncWpOrders();
            await loadOrders();
            showToast(`${res.count} سفارش از ووکامرس دریافت شد.`, 'success');
        } catch (err) {
            showToast(err instanceof Error ? err.message : 'خطا در دریافت سفارشات', 'error');
        } finally {
            setSyncingOrders(false);
        }
    };

    const handleScorePost = async (row: WpSeoRow, useAi: boolean) => {
        setScoringId(row.wp_id);
        try {
            const res = await scoreWpPostSeo(row.wp_id, useAi);
            setSelectedSeo(res.summary);
            setSelectedSeoTitle(row.title);
            await loadSeo();
            showToast(`نمره سئو ثبت شد: ${res.score} از ۱۰۰`, 'success');
        } catch (err) {
            showToast(err instanceof Error ? err.message : 'خطا در تحلیل سئو', 'error');
        } finally {
            setScoringId(null);
        }
    };

    const handleGenerateArticle = async (e: React.FormEvent) => {
        e.preventDefault();
        if (!selectedCarId) {
            showToast('لطفاً یک خودرو از کاتالوگ انتخاب کنید.', 'error');
            return;
        }
        setGeneratingArticle(true);
        try {
            const res = await generateCatalogContent({
                carId: Number(selectedCarId),
                articleType,
                targetKeyword: targetKeyword.trim() || undefined,
            });
            setGeneratedArticle(res.article);
            showToast('مقاله تخصصی سئوشده از روی کاتالوگ تولید شد.', 'success');
        } catch (err) {
            showToast(err instanceof Error ? err.message : 'خطا در تولید مقاله', 'error');
        } finally {
            setGeneratingArticle(false);
        }
    };

    const handlePublishToWp = async (status: 'draft' | 'publish') => {
        if (!generatedArticle) return;
        setPublishingDraft(true);
        try {
            await saveWpPost({
                title: generatedArticle.title,
                content: generatedArticle.contentHtml,
                status,
            });
            showToast(
                status === 'draft' ? 'مقاله به عنوان پیش‌نویس در وردپرس ذخیره شد.' : 'مقاله در وردپرس منتشر شد.',
                'success'
            );
        } catch (err) {
            showToast(err instanceof Error ? err.message : 'خطا در ارسال به وردپرس', 'error');
        } finally {
            setPublishingDraft(false);
        }
    };

    const handleAnalyzeCompetitors = async (e: React.FormEvent) => {
        e.preventDefault();
        if (!competitorsText.trim()) return;
        setAnalyzingComp(true);
        try {
            const res = await runCompetitorAnalysis({
                competitorsText: competitorsText.trim(),
                marketFocus: marketFocus.trim() || undefined,
            });
            setCompResult(res.analysis);
            showToast('تحلیل رقبا آماده شد.', 'success');
        } catch (err) {
            showToast(err instanceof Error ? err.message : 'خطا در تحلیل رقبا', 'error');
        } finally {
            setAnalyzingComp(false);
        }
    };

    const handleFindGaps = async () => {
        setFindingGaps(true);
        try {
            const res = await runContentGapFinder({ marketNotes: gapNotes.trim() || undefined });
            setGapResult(res.gapAnalysis);
            showToast('گزارش شکاف محتوایی آماده شد.', 'success');
        } catch (err) {
            showToast(err instanceof Error ? err.message : 'خطا در یافتن گپ محتوا', 'error');
        } finally {
            setFindingGaps(false);
        }
    };

    return (
        <div className="space-y-5">
            {/* Sub-tabs */}
            <div className="flex flex-wrap gap-2 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl p-2">
                {[
                    { id: 'seo', label: 'امتیازدهی سئو نوشته‌ها', icon: <BarChart3 className="w-3.5 h-3.5" /> },
                    { id: 'catalog_ai', label: 'تولید محتوا از کاتالوگ', icon: <FileEdit className="w-3.5 h-3.5" /> },
                    { id: 'gaps', label: 'گپ محتوا', icon: <Search className="w-3.5 h-3.5" /> },
                    { id: 'competitors', label: 'تحلیل رقبا', icon: <Target className="w-3.5 h-3.5" /> },
                    { id: 'taxonomies', label: 'دسته‌بندی و برچسب‌ها', icon: <FolderTree className="w-3.5 h-3.5" /> },
                    { id: 'orders', label: 'سفارشات سایت', icon: <ShoppingBag className="w-3.5 h-3.5" /> },
                ].map((t) => (
                    <button
                        key={t.id}
                        type="button"
                        onClick={() => setSubTab(t.id as any)}
                        className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-semibold transition ${
                            subTab === t.id
                                ? 'bg-sky-600 text-white'
                                : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-700'
                        }`}
                    >
                        {t.icon}
                        {t.label}
                    </button>
                ))}
            </div>

            {/* SEO Scoring */}
            {subTab === 'seo' && (
                <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
                    <div className="lg:col-span-7 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl overflow-hidden">
                        <div className="p-4 border-b border-slate-200 dark:border-slate-700 flex items-center justify-between">
                            <h3 className="text-sm font-bold text-slate-800 dark:text-white">بررسی سئو نوشته‌های ذخیره‌شده</h3>
                            <button type="button" onClick={loadSeo} className="text-xs text-sky-600 font-semibold">بروزرسانی</button>
                        </div>
                        <div className="overflow-x-auto max-h-[520px] overflow-y-auto">
                            <table className="w-full text-xs text-right">
                                <thead className="bg-slate-50 dark:bg-slate-900 text-slate-500">
                                    <tr>
                                        <th className="p-3 font-semibold">عنوان نوشته</th>
                                        <th className="p-3 font-semibold">نمره</th>
                                        <th className="p-3 font-semibold">عملیات</th>
                                    </tr>
                                </thead>
                                <tbody className="divide-y divide-slate-100 dark:divide-slate-700">
                                    {seoRows.length === 0 ? (
                                        <tr><td colSpan={3} className="p-6 text-center text-slate-400">ابتدا از بخش مدیریت وردپرس نوشته‌ها را همگام‌سازی کنید.</td></tr>
                                    ) : (
                                        seoRows.map((row) => (
                                            <tr key={row.wp_id}>
                                                <td className="p-3">
                                                    <div className="font-semibold text-slate-800 dark:text-slate-100">{row.title}</div>
                                                    <div className="text-[11px] text-slate-400 font-mono">{row.slug}</div>
                                                </td>
                                                <td className="p-3 tabular-nums font-bold">
                                                    {row.score !== null && row.score !== undefined ? `${row.score}/100` : '—'}
                                                </td>
                                                <td className="p-3">
                                                    <div className="flex gap-1.5">
                                                        <button
                                                            type="button"
                                                            disabled={scoringId === row.wp_id}
                                                            onClick={() => handleScorePost(row, false)}
                                                            className="px-2.5 py-1 rounded border border-slate-200 dark:border-slate-700 font-semibold hover:bg-slate-50 dark:hover:bg-slate-700"
                                                        >
                                                            {scoringId === row.wp_id ? '...' : 'تحلیل فنی'}
                                                        </button>
                                                        <button
                                                            type="button"
                                                            disabled={scoringId === row.wp_id}
                                                            onClick={() => handleScorePost(row, true)}
                                                            className="px-2.5 py-1 rounded bg-sky-600 text-white font-semibold"
                                                        >
                                                            تحلیل + AI
                                                        </button>
                                                    </div>
                                                </td>
                                            </tr>
                                        ))
                                    )}
                                </tbody>
                            </table>
                        </div>
                    </div>

                    <div className="lg:col-span-5 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl p-4 space-y-4">
                        <h3 className="text-sm font-bold text-slate-800 dark:text-white">جزئیات نمره سئو</h3>
                        {!selectedSeo ? (
                            <p className="text-xs text-slate-400">یکی از نوشته‌ها را برای امتیازدهی و مشاهده چک‌لیست سئو انتخاب کنید.</p>
                        ) : (
                            <div className="space-y-4 text-xs">
                                <div className="flex items-center justify-between p-3 rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700">
                                    <span className="font-bold truncate">{selectedSeoTitle}</span>
                                    <span className="text-lg font-extrabold tabular-nums text-sky-600">{selectedSeo.finalScore}/100</span>
                                </div>
                                <div className="space-y-2">
                                    {(selectedSeo.checks || []).map((ck: any) => (
                                        <div key={ck.key} className="flex items-center justify-between border-b border-slate-100 dark:border-slate-700 pb-1.5">
                                            <span className={ck.passed ? 'text-emerald-700 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'}>
                                                {ck.label}
                                            </span>
                                            <span className="text-slate-500 tabular-nums">{ck.detail}</span>
                                        </div>
                                    ))}
                                </div>
                                {selectedSeo.aiFeedback && (
                                    <div className="space-y-2 pt-2 border-t border-slate-200 dark:border-slate-700">
                                        <p className="font-bold text-slate-800 dark:text-white">پیشنهادهای هوش مصنوعی</p>
                                        <p className="text-slate-600 dark:text-slate-300"><strong>عنوان پیشنهادی:</strong> {selectedSeo.aiFeedback.suggestedTitle}</p>
                                        <p className="text-slate-600 dark:text-slate-300"><strong>متای پیشنهادی:</strong> {selectedSeo.aiFeedback.suggestedMetaDescription}</p>
                                        <ul className="list-disc pr-5 space-y-1 text-slate-600 dark:text-slate-300">
                                            {(selectedSeo.aiFeedback.recommendations || []).map((rec: string, i: number) => (
                                                <li key={i}>{rec}</li>
                                            ))}
                                        </ul>
                                    </div>
                                )}
                            </div>
                        )}
                    </div>
                </div>
            )}

            {/* Car Catalog -> AI Article Generator */}
            {subTab === 'catalog_ai' && (
                <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
                    <form onSubmit={handleGenerateArticle} className="lg:col-span-4 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl p-5 space-y-4">
                        <h3 className="text-sm font-bold text-slate-800 dark:text-white flex items-center gap-2">
                            <Sparkles className="w-4 h-4 text-sky-600" />
                            تولید مقاله از کاتالوگ خودروها
                        </h3>
                        <div>
                            <label className="block text-xs font-semibold mb-1 text-slate-700 dark:text-slate-300">انتخاب خودرو از کاتالوگ</label>
                            <select
                                required
                                value={selectedCarId}
                                onChange={(e) => setSelectedCarId(e.target.value)}
                                className="w-full px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900"
                            >
                                <option value="">انتخاب کنید...</option>
                                {cars.map((c) => (
                                    <option key={c.id} value={c.id}>
                                        {c.name || c.model_name || c.title || `خودرو #${c.id}`}
                                    </option>
                                ))}
                            </select>
                        </div>
                        <div>
                            <label className="block text-xs font-semibold mb-1 text-slate-700 dark:text-slate-300">نوع مقاله</label>
                            <input
                                type="text"
                                value={articleType}
                                onChange={(e) => setArticleType(e.target.value)}
                                className="w-full px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900"
                            />
                        </div>
                        <div>
                            <label className="block text-xs font-semibold mb-1 text-slate-700 dark:text-slate-300">کلمه کلیدی هدف (اختیاری)</label>
                            <input
                                type="text"
                                value={targetKeyword}
                                onChange={(e) => setTargetKeyword(e.target.value)}
                                placeholder="مثال: خرید اقساطی کی ام سی T9"
                                className="w-full px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900"
                            />
                        </div>
                        <button
                            type="submit"
                            disabled={generatingArticle}
                            className="w-full inline-flex items-center justify-center gap-2 py-2.5 rounded-lg bg-sky-600 hover:bg-sky-700 text-white text-xs font-bold disabled:opacity-50"
                        >
                            {generatingArticle ? <Loader2 className="w-4 h-4 animate-spin" /> : <Sparkles className="w-4 h-4" />}
                            تولید مقاله سئوشده
                        </button>
                    </form>

                    <div className="lg:col-span-8 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl p-5 space-y-4">
                        {!generatedArticle ? (
                            <p className="text-xs text-slate-400 py-10 text-center">
                                با انتخاب خودرو از کاتالوگ اتولید، مقاله کامل با مشخصات فنی واقعی، قیمت روز، سوالات متداول و ساختار سئو تولید می‌شود.
                            </p>
                        ) : (
                            <div className="space-y-4">
                                <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-slate-200 dark:border-slate-700">
                                    <h4 className="text-sm font-bold text-slate-800 dark:text-white">{generatedArticle.title}</h4>
                                    <div className="flex gap-2">
                                        <button
                                            type="button"
                                            disabled={publishingDraft}
                                            onClick={() => handlePublishToWp('draft')}
                                            className="px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-600 text-xs font-bold"
                                        >
                                            ذخیره پیش‌نویس در وردپرس
                                        </button>
                                        <button
                                            type="button"
                                            disabled={publishingDraft}
                                            onClick={() => handlePublishToWp('publish')}
                                            className="px-3 py-1.5 rounded-lg bg-emerald-600 text-white text-xs font-bold"
                                        >
                                            انتشار مستقیم در سایت
                                        </button>
                                    </div>
                                </div>
                                <div className="text-xs text-slate-500">
                                    <strong>متای پیشنهادی:</strong> {generatedArticle.metaDescription}
                                </div>
                                <div
                                    className="prose prose-sm max-w-none dark:prose-invert text-xs leading-7 border border-slate-100 dark:border-slate-700 rounded-lg p-4 max-h-96 overflow-y-auto"
                                    dangerouslySetInnerHTML={{
                                        __html: DOMPurify.sanitize(String(generatedArticle.contentHtml || '')),
                                    }}
                                />
                            </div>
                        )}
                    </div>
                </div>
            )}

            {/* Content Gaps */}
            {subTab === 'gaps' && (
                <div className="space-y-4">
                    <div className="bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl p-5 flex flex-col sm:flex-row gap-3 min-w-0">
                        <input
                            type="text"
                            value={gapNotes}
                            onChange={(e) => setGapNotes(e.target.value)}
                            placeholder="اولویت یا نکته اضافی (مثلاً تمرکز روی خودروهای مونتاژی و وارداتی ۱۴۰۴)"
                            className="min-w-0 flex-1 w-full min-h-[40px] px-3 py-2 text-xs leading-normal rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 text-slate-800 dark:text-white"
                        />
                        <button
                            type="button"
                            onClick={handleFindGaps}
                            disabled={findingGaps}
                            className="shrink-0 whitespace-nowrap inline-flex items-center justify-center gap-2 px-5 min-h-[40px] py-2 rounded-lg bg-sky-600 text-white text-xs font-bold disabled:opacity-50"
                        >
                            {findingGaps ? <Loader2 className="w-4 h-4 animate-spin" /> : <Search className="w-4 h-4" />}
                            شناسایی گپ محتوا
                        </button>
                    </div>
                    {gapResult && (
                        <div className="bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl p-5 space-y-4 text-xs">
                            <div className="flex items-center justify-between">
                                <p className="font-bold text-sm text-slate-800 dark:text-white">{gapResult.overview}</p>
                                <span className="text-lg font-extrabold tabular-nums text-sky-600">{gapResult.coverageScore}/100</span>
                            </div>
                            <div className="overflow-x-auto">
                                <table className="w-full text-right">
                                    <thead className="bg-slate-50 dark:bg-slate-900 text-slate-500">
                                        <tr>
                                            <th className="p-2.5">موضوع / خودروی غایب</th>
                                            <th className="p-2.5">اولویت</th>
                                            <th className="p-2.5">عنوان پیشنهادی</th>
                                            <th className="p-2.5">کلمه کلیدی</th>
                                        </tr>
                                    </thead>
                                    <tbody className="divide-y divide-slate-100 dark:divide-slate-700">
                                        {(gapResult.missingCarTopics || []).map((g: any, i: number) => (
                                            <tr key={i}>
                                                <td className="p-2.5 font-bold">{g.carOrTopic}</td>
                                                <td className="p-2.5">{g.priority}</td>
                                                <td className="p-2.5">{g.suggestedTitle}</td>
                                                <td className="p-2.5 text-slate-500">{g.targetKeyword}</td>
                                            </tr>
                                        ))}
                                    </tbody>
                                </table>
                            </div>
                        </div>
                    )}
                </div>
            )}

            {/* Competitor Analysis */}
            {subTab === 'competitors' && (
                <div className="space-y-4">
                    <form onSubmit={handleAnalyzeCompetitors} className="bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl p-5 space-y-3">
                        <textarea
                            rows={3}
                            required
                            value={competitorsText}
                            onChange={(e) => setCompetitorsText(e.target.value)}
                            placeholder="نام یا آدرس رقبا را در هر خط بنویسید (مثال: khodro45.com , hamrah-mechanic.com , bama.ir)"
                            className="w-full px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900"
                        />
                        <div className="flex flex-col sm:flex-row gap-3 min-w-0">
                            <input
                                type="text"
                                value={marketFocus}
                                onChange={(e) => setMarketFocus(e.target.value)}
                                placeholder="تمرکز بازار (اختیاری)"
                                className="min-w-0 flex-1 w-full min-h-[40px] px-3 py-2 text-xs leading-normal rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 text-slate-800 dark:text-white"
                            />
                            <button type="submit" disabled={analyzingComp} className="shrink-0 whitespace-nowrap min-h-[40px] px-5 py-2 rounded-lg bg-sky-600 text-white text-xs font-bold disabled:opacity-50">
                                {analyzingComp ? 'در حال تحلیل...' : 'شروع تحلیل رقبا'}
                            </button>
                        </div>
                    </form>
                    {compResult && (
                        <div className="bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl p-5 space-y-4 text-xs">
                            <p className="leading-6 text-slate-700 dark:text-slate-200">{compResult.summary}</p>
                            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                                <div>
                                    <h4 className="font-bold mb-2">فرصت‌های کلیدواژه</h4>
                                    <ul className="list-disc pr-5 space-y-1">
                                        {(compResult.keywordOpportunities || []).map((k: string, i: number) => <li key={i}>{k}</li>)}
                                    </ul>
                                </div>
                                <div>
                                    <h4 className="font-bold mb-2">اقدامات سریع پیشنهادی</h4>
                                    <ul className="list-disc pr-5 space-y-1">
                                        {(compResult.quickWins || []).map((k: string, i: number) => <li key={i}>{k}</li>)}
                                    </ul>
                                </div>
                            </div>
                        </div>
                    )}
                </div>
            )}

            {/* Taxonomies */}
            {subTab === 'taxonomies' && (
                <div className="space-y-4">
                    <div className="flex justify-end">
                        <button
                            type="button"
                            onClick={handleSyncTax}
                            disabled={syncingTax}
                            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-sky-600 text-white text-xs font-bold"
                        >
                            <RefreshCw className={`w-3.5 h-3.5 ${syncingTax ? 'animate-spin' : ''}`} />
                            همگام‌سازی دسته‌بندی‌ها و برچسب‌ها
                        </button>
                    </div>
                    <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
                        <div className="bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl p-4 space-y-3">
                            <h3 className="text-sm font-bold">دسته‌بندی‌ها ({categories.length})</h3>
                            <form onSubmit={handleCreateCat} className="flex gap-2 min-w-0">
                                <input value={newCatName} onChange={(e) => setNewCatName(e.target.value)} placeholder="نام دسته‌بندی جدید" className="min-w-0 flex-1 w-full min-h-[40px] px-3 py-2 text-xs leading-normal rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 text-slate-800 dark:text-white" />
                                <button type="submit" className="shrink-0 whitespace-nowrap inline-flex items-center gap-1 min-h-[40px] px-3 py-2 rounded-lg bg-slate-800 text-white text-xs font-bold"><Plus className="w-3.5 h-3.5" />افزودن</button>
                            </form>
                            <div className="divide-y divide-slate-100 dark:divide-slate-700 max-h-72 overflow-y-auto text-xs">
                                {categories.map((c) => (
                                    <div key={c.wp_id} className="py-2 flex justify-between">
                                        <span className="font-semibold">{c.name}</span>
                                        <span className="text-slate-400 tabular-nums">{c.count} نوشته</span>
                                    </div>
                                ))}
                            </div>
                        </div>
                        <div className="bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl p-4 space-y-3 min-w-0">
                            <h3 className="text-sm font-bold">برچسب‌ها ({tags.length})</h3>
                            <form onSubmit={handleCreateTag} className="flex gap-2 min-w-0">
                                <input value={newTagName} onChange={(e) => setNewTagName(e.target.value)} placeholder="نام برچسب جدید" className="min-w-0 flex-1 w-full min-h-[40px] px-3 py-2 text-xs leading-normal rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 text-slate-800 dark:text-white" />
                                <button type="submit" className="shrink-0 whitespace-nowrap inline-flex items-center gap-1 min-h-[40px] px-3 py-2 rounded-lg bg-slate-800 text-white text-xs font-bold"><Plus className="w-3.5 h-3.5" />افزودن</button>
                            </form>
                            <div className="divide-y divide-slate-100 dark:divide-slate-700 max-h-72 overflow-y-auto text-xs">
                                {tags.map((t) => (
                                    <div key={t.wp_id} className="py-2 flex justify-between">
                                        <span className="font-semibold">{t.name}</span>
                                        <span className="text-slate-400 tabular-nums">{t.count} نوشته</span>
                                    </div>
                                ))}
                            </div>
                        </div>
                    </div>
                </div>
            )}

            {/* WooCommerce Orders */}
            {subTab === 'orders' && (
                <div className="bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl overflow-hidden">
                    <div className="p-4 border-b border-slate-200 dark:border-slate-700 flex flex-wrap items-center justify-between gap-3">
                        <select value={orderStatus} onChange={(e) => setOrderStatus(e.target.value)} className="px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900">
                            <option value="all">همه وضعیت‌ها</option>
                            <option value="pending">در انتظار پرداخت</option>
                            <option value="processing">در حال پردازش</option>
                            <option value="completed">تکمیل‌شده</option>
                            <option value="cancelled">لغو‌شده</option>
                        </select>
                        <button
                            type="button"
                            onClick={handleSyncOrders}
                            disabled={syncingOrders}
                            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-sky-600 text-white text-xs font-bold"
                        >
                            <RefreshCw className={`w-3.5 h-3.5 ${syncingOrders ? 'animate-spin' : ''}`} />
                            همگام‌سازی سفارشات سایت
                        </button>
                    </div>
                    <div className="overflow-x-auto">
                        <table className="w-full text-xs text-right">
                            <thead className="bg-slate-50 dark:bg-slate-900 text-slate-500">
                                <tr>
                                    <th className="p-3">شماره سفارش</th>
                                    <th className="p-3">مشتری</th>
                                    <th className="p-3">تلفن</th>
                                    <th className="p-3">مبلغ</th>
                                    <th className="p-3">وضعیت</th>
                                    <th className="p-3">تاریخ</th>
                                </tr>
                            </thead>
                            <tbody className="divide-y divide-slate-100 dark:divide-slate-700">
                                {orders.length === 0 ? (
                                    <tr><td colSpan={6} className="p-8 text-center text-slate-400">سفارشی ذخیره نشده است. روی همگام‌سازی سفارشات سایت کلیک کنید.</td></tr>
                                ) : (
                                    orders.map((ord) => (
                                        <tr key={ord.wp_id}>
                                            <td className="p-3 font-mono font-bold">#{ord.order_number}</td>
                                            <td className="p-3">{ord.customer_name}</td>
                                            <td className="p-3 font-mono">{ord.customer_phone || '—'}</td>
                                            <td className="p-3 tabular-nums font-semibold">
                                                {Number(ord.total || 0).toLocaleString('fa-IR')} {ord.currency}
                                            </td>
                                            <td className="p-3">{ord.status}</td>
                                            <td className="p-3 tabular-nums text-slate-500">{ord.date_created ? formatTehranDateTime(ord.date_created) : ''}</td>
                                        </tr>
                                    ))
                                )}
                            </tbody>
                        </table>
                    </div>
                </div>
            )}
        </div>
    );
};
