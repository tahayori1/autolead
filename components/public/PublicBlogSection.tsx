import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import DOMPurify from 'dompurify';
import {
    fetchPublicBlogPost,
    fetchPublicBlogPosts,
    fetchPublicBlogTaxonomies,
    type PublicBlogPostDetail,
    type PublicBlogPostSummary,
    type PublicBlogTerm,
} from '../../services/wordpressClient';
import {
    ArrowRight,
    BookOpen,
    ChevronLeft,
    ChevronRight,
    ExternalLink,
    FolderOpen,
    Loader2,
    RefreshCw,
    Search,
    Tag,
    X,
} from 'lucide-react';

const isSafeHttpUrl = (raw?: string | null): boolean => {
    if (!raw) return false;
    try {
        const u = new URL(raw.trim());
        return u.protocol === 'http:' || u.protocol === 'https:';
    } catch {
        return false;
    }
};

const formatPersianDate = (raw?: string | null): string => {
    if (!raw) return '';
    try {
        const d = new Date(raw);
        if (Number.isNaN(d.getTime())) return '';
        return d.toLocaleDateString('fa-IR', {
            year: 'numeric',
            month: 'long',
            day: 'numeric',
        });
    } catch {
        return '';
    }
};

const ALLOWED_TAGS = new Set([
    'p',
    'br',
    'strong',
    'b',
    'em',
    'i',
    'u',
    's',
    'mark',
    'small',
    'h1',
    'h2',
    'h3',
    'h4',
    'h5',
    'h6',
    'ul',
    'ol',
    'li',
    'blockquote',
    'pre',
    'code',
    'hr',
    'a',
    'img',
    'figure',
    'figcaption',
    'table',
    'thead',
    'tbody',
    'tfoot',
    'tr',
    'th',
    'td',
    'div',
    'span',
]);

const VOID_TAGS = new Set(['br', 'hr', 'img']);

/**
 * Sanitizes WordPress article HTML with DOMPurify and converts the resulting DOM
 * into pure React nodes so raw HTML injection (dangerouslySetInnerHTML) is never used.
 */
const renderSafeArticleNodes = (html: string): React.ReactNode[] => {
    if (typeof window === 'undefined' || !html.trim()) return [];

    const cleaned = DOMPurify.sanitize(html, {
        USE_PROFILES: { html: true },
        FORBID_TAGS: ['script', 'style', 'iframe', 'object', 'embed', 'form', 'input', 'button', 'textarea', 'select'],
        FORBID_ATTR: ['style', 'onerror', 'onload', 'onclick', 'onmouseover', 'onfocus', 'onblur'],
    });

    const parser = new DOMParser();
    const doc = parser.parseFromString(cleaned, 'text/html');

    const convertNode = (node: ChildNode, key: string): React.ReactNode => {
        if (node.nodeType === Node.TEXT_NODE) {
            return node.textContent;
        }
        if (node.nodeType !== Node.ELEMENT_NODE) {
            return null;
        }
        const el = node as HTMLElement;
        const tag = el.tagName.toLowerCase();

        if (!ALLOWED_TAGS.has(tag)) {
            const inner = Array.from(el.childNodes).map((child, i) => convertNode(child, `${key}-${i}`));
            return <React.Fragment key={key}>{inner}</React.Fragment>;
        }

        const props: Record<string, any> = { key };

        if (tag === 'a') {
            const href = el.getAttribute('href') || '';
            if (isSafeHttpUrl(href)) {
                props.href = href;
                props.target = '_blank';
                props.rel = 'noopener noreferrer';
            }
            props.className = 'text-sky-600 dark:text-sky-400 underline underline-offset-2 hover:text-sky-700';
        } else if (tag === 'img') {
            const src = el.getAttribute('src') || '';
            if (!isSafeHttpUrl(src)) return null;
            props.src = src;
            props.alt = el.getAttribute('alt') || 'تصویر مقاله';
            props.loading = 'lazy';
            props.referrerPolicy = 'no-referrer';
            props.className = 'rounded-xl border border-slate-200 dark:border-slate-800 max-w-full h-auto my-5 mx-auto';
            return React.createElement('img', props);
        } else if (tag === 'table') {
            const children = Array.from(el.childNodes).map((child, i) => convertNode(child, `${key}-${i}`));
            return (
                <div key={key} className="overflow-x-auto my-5 rounded-xl border border-slate-200 dark:border-slate-800">
                    <table className="w-full text-right text-sm border-collapse">{children}</table>
                </div>
            );
        } else if (tag === 'th') {
            props.className = 'bg-slate-100 dark:bg-slate-800 px-3 py-2 font-bold border-b border-slate-200 dark:border-slate-700';
        } else if (tag === 'td') {
            props.className = 'px-3 py-2 border-b border-slate-100 dark:border-slate-800';
        } else if (tag === 'blockquote') {
            props.className = 'my-5 px-4 py-3 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300';
        } else if (tag === 'h1' || tag === 'h2') {
            props.className = 'text-lg sm:text-xl font-bold text-slate-900 dark:text-white mt-7 mb-3 leading-snug';
        } else if (tag === 'h3' || tag === 'h4') {
            props.className = 'text-base sm:text-lg font-bold text-slate-900 dark:text-white mt-6 mb-2 leading-snug';
        } else if (tag === 'p') {
            props.className = 'my-3 text-[15px] leading-8 text-slate-700 dark:text-slate-300';
        } else if (tag === 'ul') {
            props.className = 'list-disc pr-6 my-3 space-y-1.5 text-[15px] leading-8 text-slate-700 dark:text-slate-300';
        } else if (tag === 'ol') {
            props.className = 'list-decimal pr-6 my-3 space-y-1.5 text-[15px] leading-8 text-slate-700 dark:text-slate-300';
        } else if (tag === 'pre') {
            props.className = 'my-4 p-4 rounded-xl bg-slate-900 text-slate-100 text-xs overflow-x-auto dir-ltr text-left';
        } else if (tag === 'code') {
            props.className = 'px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-xs font-mono';
        } else if (tag === 'hr') {
            props.className = 'my-6 border-slate-200 dark:border-slate-800';
        } else if (tag === 'figure') {
            props.className = 'my-5';
        } else if (tag === 'figcaption') {
            props.className = 'mt-2 text-center text-xs text-slate-500 dark:text-slate-400';
        }

        if (VOID_TAGS.has(tag)) {
            return React.createElement(tag, props);
        }

        const children = Array.from(el.childNodes).map((child, i) => convertNode(child, `${key}-${i}`));
        return React.createElement(tag, props, children);
    };

    return Array.from(doc.body.childNodes).map((node, i) => convertNode(node, `n-${i}`));
};

interface PublicBlogSectionProps {
    initialPostSlugOrId?: string | null;
}

const PAGE_LIMIT = 12;

export const PublicBlogSection: React.FC<PublicBlogSectionProps> = ({ initialPostSlugOrId }) => {
    const [categories, setCategories] = useState<PublicBlogTerm[]>([]);
    const [tags, setTags] = useState<PublicBlogTerm[]>([]);
    const [posts, setPosts] = useState<PublicBlogPostSummary[]>([]);
    const [total, setTotal] = useState(0);
    const [page, setPage] = useState(1);
    const [totalPages, setTotalPages] = useState(1);

    const [selectedCategory, setSelectedCategory] = useState<number>(0);
    const [selectedTag, setSelectedTag] = useState<number>(0);
    const [searchInput, setSearchInput] = useState('');
    const [debouncedSearch, setDebouncedSearch] = useState('');

    const [loadingList, setLoadingList] = useState(false);
    const [listError, setListError] = useState<string | null>(null);

    const [activePost, setActivePost] = useState<PublicBlogPostDetail | null>(null);
    const [loadingPost, setLoadingPost] = useState(false);
    const [postError, setPostError] = useState<string | null>(null);

    const [failedImages, setFailedImages] = useState<Record<string, boolean>>({});
    const deepLinkHandledRef = useRef(false);

    // Debounce search input
    useEffect(() => {
        const t = setTimeout(() => {
            setDebouncedSearch(searchInput.trim());
            setPage(1);
        }, 300);
        return () => clearTimeout(t);
    }, [searchInput]);

    const loadTaxonomies = useCallback(async () => {
        try {
            const data = await fetchPublicBlogTaxonomies();
            setCategories(Array.isArray(data.categories) ? data.categories : []);
            setTags(Array.isArray(data.tags) ? data.tags : []);
        } catch {
            // Keep UI usable even if taxonomy cache is empty
        }
    }, []);

    const loadPosts = useCallback(async () => {
        setLoadingList(true);
        setListError(null);
        try {
            const data = await fetchPublicBlogPosts({
                page,
                limit: PAGE_LIMIT,
                category: selectedCategory || undefined,
                tag: selectedTag || undefined,
                search: debouncedSearch || undefined,
            });
            setPosts(Array.isArray(data.posts) ? data.posts : []);
            setTotal(Number(data.total) || 0);
            setTotalPages(Math.max(1, Number(data.totalPages) || 1));
        } catch (err) {
            setListError(err instanceof Error ? err.message : 'خطا در دریافت مقالات وبلاگ.');
        } finally {
            setLoadingList(false);
        }
    }, [page, selectedCategory, selectedTag, debouncedSearch]);

    useEffect(() => {
        void loadTaxonomies();
    }, [loadTaxonomies]);

    useEffect(() => {
        void loadPosts();
    }, [loadPosts]);

    const categoryMap = useMemo(() => {
        const m = new Map<number, PublicBlogTerm>();
        categories.forEach((c) => m.set(c.wp_id, c));
        return m;
    }, [categories]);

    const tagMap = useMemo(() => {
        const m = new Map<number, PublicBlogTerm>();
        tags.forEach((t) => m.set(t.wp_id, t));
        return m;
    }, [tags]);

    const openArticle = useCallback(async (idOrSlug: number | string) => {
        setLoadingPost(true);
        setPostError(null);
        window.scrollTo({ top: 0, behavior: 'smooth' });
        try {
            const detail = await fetchPublicBlogPost(idOrSlug);
            setActivePost(detail);
            try {
                const url = new URL(window.location.href);
                url.searchParams.set('blog', String(detail.slug || detail.wp_id));
                window.history.replaceState({}, '', url.toString());
            } catch {}
        } catch (err) {
            setPostError(err instanceof Error ? err.message : 'خطا در بارگذاری متن مقاله.');
        } finally {
            setLoadingPost(false);
        }
    }, []);

    const closeArticle = () => {
        setActivePost(null);
        setPostError(null);
        try {
            const url = new URL(window.location.href);
            url.searchParams.delete('blog');
            window.history.replaceState({}, '', url.toString());
        } catch {}
    };

    useEffect(() => {
        if (deepLinkHandledRef.current) return;
        const target = initialPostSlugOrId?.trim();
        if (target) {
            deepLinkHandledRef.current = true;
            void openArticle(target);
        }
    }, [initialPostSlugOrId, openArticle]);

    const renderedArticleContent = useMemo(
        () => (activePost?.content_html ? renderSafeArticleNodes(activePost.content_html) : []),
        [activePost?.content_html]
    );

    const handleSelectCategory = (catId: number) => {
        setSelectedCategory(catId);
        setPage(1);
        setActivePost(null);
    };

    const handleSelectTag = (tagId: number) => {
        setSelectedTag((prev) => (prev === tagId ? 0 : tagId));
        setPage(1);
        setActivePost(null);
    };

    const clearFilters = () => {
        setSelectedCategory(0);
        setSelectedTag(0);
        setSearchInput('');
        setDebouncedSearch('');
        setPage(1);
    };

    const hasActiveFilter = selectedCategory > 0 || selectedTag > 0 || Boolean(debouncedSearch);

    // Article reader view
    if (loadingPost || activePost || postError) {
        return (
            <div className="space-y-6 max-w-4xl mx-auto min-w-0">
                <div className="flex flex-wrap items-center justify-between gap-3">
                    <button
                        type="button"
                        onClick={closeArticle}
                        className="inline-flex items-center gap-2 px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 text-xs font-bold text-slate-700 dark:text-slate-200 transition whitespace-nowrap shrink-0"
                    >
                        <ArrowRight className="w-4 h-4" />
                        بازگشت به لیست مقالات
                    </button>
                    {activePost?.link && isSafeHttpUrl(activePost.link) && (
                        <a
                            href={activePost.link}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1.5 text-xs font-semibold text-sky-600 dark:text-sky-400 hover:underline whitespace-nowrap shrink-0"
                        >
                            مشاهده در سایت اصلی
                            <ExternalLink className="w-3.5 h-3.5" />
                        </a>
                    )}
                </div>

                {loadingPost ? (
                    <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-14 flex flex-col items-center justify-center gap-3 text-slate-500">
                        <Loader2 className="w-6 h-6 animate-spin text-sky-600" />
                        <p className="text-xs font-semibold">در حال بارگذاری مقاله...</p>
                    </div>
                ) : postError ? (
                    <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-10 text-center space-y-3">
                        <p className="text-sm font-semibold text-rose-600 dark:text-rose-400">{postError}</p>
                        <button
                            type="button"
                            onClick={closeArticle}
                            className="px-4 py-2 rounded-xl bg-sky-600 hover:bg-sky-700 text-white text-xs font-bold"
                        >
                            بازگشت به وبلاگ
                        </button>
                    </div>
                ) : activePost ? (
                    <article className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl overflow-hidden">
                        {activePost.featured_media_url &&
                            isSafeHttpUrl(activePost.featured_media_url) &&
                            !failedImages[activePost.featured_media_url] && (
                                <div className="aspect-[16/9] w-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                                    <img
                                        src={activePost.featured_media_url}
                                        alt={activePost.title}
                                        referrerPolicy="no-referrer"
                                        className="w-full h-full object-cover"
                                        onError={() =>
                                            setFailedImages((prev) => ({
                                                ...prev,
                                                [activePost.featured_media_url!]: true,
                                            }))
                                        }
                                    />
                                </div>
                            )}

                        <div className="p-6 sm:p-8 lg:p-10 space-y-6">
                            {/* Unboxed editorial metadata */}
                            <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                                {activePost.categoryIds.map((cid) => {
                                    const term = categoryMap.get(cid);
                                    if (!term) return null;
                                    return (
                                        <button
                                            key={cid}
                                            type="button"
                                            onClick={() => handleSelectCategory(cid)}
                                            className="font-semibold text-sky-600 dark:text-sky-400 hover:underline"
                                        >
                                            {term.name}
                                        </button>
                                    );
                                })}
                                {activePost.categoryIds.length > 0 && activePost.post_date && <span aria-hidden="true">·</span>}
                                {activePost.post_date && (
                                    <time className="tabular-nums">{formatPersianDate(activePost.post_date)}</time>
                                )}
                            </div>

                            <h1 className="text-2xl sm:text-3xl font-bold text-slate-900 dark:text-white leading-snug">
                                {activePost.title}
                            </h1>

                            <div className="border-t border-slate-100 dark:border-slate-800 pt-6 max-w-none">
                                {renderedArticleContent.length > 0 ? (
                                    renderedArticleContent
                                ) : (
                                    <p className="text-sm text-slate-500 dark:text-slate-400 leading-8">
                                        {activePost.excerpt || 'متن کامل این مقاله هنوز همگام‌سازی نشده است.'}
                                    </p>
                                )}
                            </div>

                            {/* Article Tags */}
                            {activePost.tagIds.length > 0 && (
                                <div className="pt-6 border-t border-slate-100 dark:border-slate-800 flex flex-wrap items-center gap-2">
                                    <span className="inline-flex items-center gap-1 text-xs font-semibold text-slate-500 dark:text-slate-400 ml-1">
                                        <Tag className="w-3.5 h-3.5" />
                                        برچسب‌ها:
                                    </span>
                                    {activePost.tagIds.map((tid) => {
                                        const t = tagMap.get(tid);
                                        if (!t) return null;
                                        return (
                                            <button
                                                key={tid}
                                                type="button"
                                                onClick={() => handleSelectTag(tid)}
                                                className="px-3 py-1 rounded-lg text-xs font-medium bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 hover:bg-sky-50 hover:text-sky-700 dark:hover:bg-sky-950/40 dark:hover:text-sky-300 transition"
                                            >
                                                {t.name}
                                            </button>
                                        );
                                    })}
                                </div>
                            )}
                        </div>
                    </article>
                ) : null}
            </div>
        );
    }

    // Blog Listing View
    return (
        <div className="space-y-6 min-w-0">
            {/* Editorial Header & Search */}
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 sm:p-6 space-y-5">
                <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
                    <div className="min-w-0">
                        <h1 className="text-xl sm:text-2xl font-bold text-slate-900 dark:text-white flex items-center gap-2">
                            <BookOpen className="w-6 h-6 text-sky-600 dark:text-sky-400 shrink-0" />
                            وبلاگ و مقالات تخصصی خودرو
                        </h1>
                        <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 mt-1.5 leading-relaxed">
                            مقالات منتشرشده و بررسی‌های خودرویی ·{' '}
                            <span className="tabular-nums font-semibold text-slate-700 dark:text-slate-300">
                                {total.toLocaleString('fa-IR')} مقاله
                            </span>
                        </p>
                    </div>

                    <div className="flex items-center gap-2 w-full md:w-auto min-w-0">
                        <div className="relative flex-1 md:w-72 min-w-0">
                            <Search className="w-4 h-4 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                            <input
                                type="text"
                                value={searchInput}
                                onChange={(e) => setSearchInput(e.target.value)}
                                placeholder="جستجو در عنوان و خلاصه مقالات..."
                                className="w-full min-w-0 min-h-[40px] pr-9 pl-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs sm:text-sm leading-normal text-slate-800 dark:text-white placeholder:text-slate-400 outline-none focus:ring-2 focus:ring-sky-500"
                            />
                        </div>
                        <button
                            type="button"
                            onClick={() => void loadPosts()}
                            disabled={loadingList}
                            className="shrink-0 inline-flex items-center justify-center w-10 h-10 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 text-slate-600 dark:text-slate-300 transition"
                            aria-label="بروزرسانی مقالات"
                        >
                            <RefreshCw className={`w-4 h-4 ${loadingList ? 'animate-spin' : ''}`} />
                        </button>
                    </div>
                </div>

                {/* Categories interactive filter bar */}
                {categories.length > 0 && (
                    <div className="space-y-2 pt-4 border-t border-slate-100 dark:border-slate-800">
                        <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-500 dark:text-slate-400">
                            <FolderOpen className="w-3.5 h-3.5" />
                            <span>دسته‌بندی‌ها</span>
                        </div>
                        <div className="flex flex-wrap gap-1.5">
                            <button
                                type="button"
                                onClick={() => handleSelectCategory(0)}
                                className={`px-3 py-1.5 rounded-lg text-xs font-semibold border transition whitespace-nowrap shrink-0 ${
                                    selectedCategory === 0
                                        ? 'bg-sky-600 text-white border-sky-600'
                                        : 'bg-slate-50 dark:bg-slate-800 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-700'
                                }`}
                            >
                                همه دسته‌ها
                            </button>
                            {categories.map((cat) => (
                                <button
                                    key={cat.wp_id}
                                    type="button"
                                    onClick={() => handleSelectCategory(cat.wp_id)}
                                    className={`px-3 py-1.5 rounded-lg text-xs font-semibold border transition whitespace-nowrap shrink-0 ${
                                        selectedCategory === cat.wp_id
                                            ? 'bg-sky-600 text-white border-sky-600'
                                            : 'bg-slate-50 dark:bg-slate-800 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-700'
                                    }`}
                                >
                                    {cat.name}
                                    {cat.count > 0 && (
                                        <span className="mr-1.5 opacity-75 tabular-nums">({cat.count.toLocaleString('fa-IR')})</span>
                                    )}
                                </button>
                            ))}
                        </div>
                    </div>
                )}

                {/* Tags interactive filter bar */}
                {tags.length > 0 && (
                    <div className="space-y-2 pt-3 border-t border-slate-100 dark:border-slate-800">
                        <div className="flex items-center justify-between gap-2">
                            <span className="flex items-center gap-1.5 text-xs font-semibold text-slate-500 dark:text-slate-400">
                                <Tag className="w-3.5 h-3.5" />
                                برچسب‌ها
                            </span>
                            {hasActiveFilter && (
                                <button
                                    type="button"
                                    onClick={clearFilters}
                                    className="inline-flex items-center gap-1 text-xs font-semibold text-rose-600 dark:text-rose-400 hover:underline whitespace-nowrap shrink-0"
                                >
                                    <X className="w-3.5 h-3.5" />
                                    پاک کردن فیلترها
                                </button>
                            )}
                        </div>
                        <div className="flex flex-wrap gap-1.5">
                            {tags.slice(0, 24).map((t) => (
                                <button
                                    key={t.wp_id}
                                    type="button"
                                    onClick={() => handleSelectTag(t.wp_id)}
                                    className={`px-2.5 py-1 rounded-lg text-[11px] font-medium border transition whitespace-nowrap shrink-0 ${
                                        selectedTag === t.wp_id
                                            ? 'bg-slate-900 dark:bg-sky-500 text-white border-slate-900 dark:border-sky-500'
                                            : 'bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:border-slate-400 dark:hover:border-slate-500'
                                    }`}
                                >
                                    {t.name}
                                </button>
                            ))}
                        </div>
                    </div>
                )}
            </div>

            {/* Loading / Error / Empty / Grid */}
            {loadingList && posts.length === 0 ? (
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5">
                    {Array.from({ length: 6 }).map((_, idx) => (
                        <div
                            key={idx}
                            className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl overflow-hidden animate-pulse"
                        >
                            <div className="aspect-[16/9] bg-slate-200 dark:bg-slate-800" />
                            <div className="p-4 space-y-3">
                                <div className="h-3 w-28 bg-slate-200 dark:bg-slate-800 rounded" />
                                <div className="h-4 w-full bg-slate-200 dark:bg-slate-800 rounded" />
                                <div className="h-3 w-3/4 bg-slate-200 dark:bg-slate-800 rounded" />
                            </div>
                        </div>
                    ))}
                </div>
            ) : listError ? (
                <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-10 text-center space-y-3">
                    <p className="text-sm font-semibold text-rose-600 dark:text-rose-400">{listError}</p>
                    <button
                        type="button"
                        onClick={() => void loadPosts()}
                        className="px-4 py-2 rounded-xl bg-sky-600 hover:bg-sky-700 text-white text-xs font-bold"
                    >
                        تلاش مجدد
                    </button>
                </div>
            ) : posts.length === 0 ? (
                <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-12 text-center space-y-2">
                    <BookOpen className="w-10 h-10 text-slate-300 dark:text-slate-600 mx-auto stroke-[1.5]" />
                    <p className="text-sm font-bold text-slate-700 dark:text-slate-200">
                        {hasActiveFilter ? 'مقاله‌ای مطابق فیلتر انتخابی یافت نشد.' : 'هنوز مقاله‌ای در وبلاگ همگام‌سازی نشده است.'}
                    </p>
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                        {hasActiveFilter
                            ? 'دسته‌بندی، برچسب یا عبارت جستجو را تغییر دهید.'
                            : 'پس از همگام‌سازی نوشته‌ها از بخش مدیریت وردپرس، همه مقالات اینجا نمایش داده می‌شوند.'}
                    </p>
                    {hasActiveFilter && (
                        <button
                            type="button"
                            onClick={clearFilters}
                            className="mt-2 px-4 py-2 rounded-xl bg-sky-600 hover:bg-sky-700 text-white text-xs font-bold"
                        >
                            نمایش همه مقالات
                        </button>
                    )}
                </div>
            ) : (
                <>
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5">
                        {posts.map((post) => {
                            const hasImg = Boolean(
                                post.featured_media_url &&
                                    isSafeHttpUrl(post.featured_media_url) &&
                                    !failedImages[post.featured_media_url]
                            );
                            const primaryCat = post.categoryIds
                                .map((cid) => categoryMap.get(cid)?.name)
                                .filter(Boolean)[0];
                            const postTagNames = post.tagIds
                                .map((tid) => tagMap.get(tid)?.name)
                                .filter(Boolean)
                                .slice(0, 2) as string[];

                            return (
                                <button
                                    key={post.wp_id}
                                    type="button"
                                    onClick={() => void openArticle(post.slug || post.wp_id)}
                                    className="group text-right bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 hover:border-sky-300 dark:hover:border-sky-700 rounded-2xl overflow-hidden flex flex-col transition-colors min-w-0"
                                >
                                    <div className="relative aspect-[16/9] w-full bg-gradient-to-br from-slate-100 to-slate-200 dark:from-slate-800 dark:to-slate-900 overflow-hidden flex items-center justify-center">
                                        {hasImg ? (
                                            <img
                                                src={post.featured_media_url!}
                                                alt={post.title}
                                                loading="lazy"
                                                referrerPolicy="no-referrer"
                                                className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                                                onError={() =>
                                                    setFailedImages((prev) => ({
                                                        ...prev,
                                                        [post.featured_media_url!]: true,
                                                    }))
                                                }
                                            />
                                        ) : (
                                            <BookOpen className="w-10 h-10 text-slate-300 dark:text-slate-600 stroke-[1.5]" />
                                        )}
                                    </div>

                                    <div className="p-4 sm:p-5 flex-1 flex flex-col gap-2.5 w-full min-w-0">
                                        {/* Clean unboxed metadata */}
                                        <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-slate-500 dark:text-slate-400">
                                            {primaryCat && (
                                                <span className="font-semibold text-sky-600 dark:text-sky-400">
                                                    {primaryCat}
                                                </span>
                                            )}
                                            {primaryCat && post.post_date && <span aria-hidden="true">·</span>}
                                            {post.post_date && (
                                                <span className="tabular-nums">{formatPersianDate(post.post_date)}</span>
                                            )}
                                        </div>

                                        <h2 className="text-sm sm:text-base font-bold text-slate-900 dark:text-white leading-snug line-clamp-2 group-hover:text-sky-600 dark:group-hover:text-sky-400 transition-colors">
                                            {post.title}
                                        </h2>

                                        {post.excerpt && (
                                            <p className="text-xs text-slate-500 dark:text-slate-400 leading-6 line-clamp-3">
                                                {post.excerpt}
                                            </p>
                                        )}

                                        <div className="mt-auto pt-3 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between gap-2 text-[11px] min-w-0">
                                            <span className="text-slate-400 truncate min-w-0">
                                                {postTagNames.length > 0 ? postTagNames.join(' · ') : 'مطالعه مقاله'}
                                            </span>
                                            <span className="font-semibold text-sky-600 dark:text-sky-400 shrink-0 whitespace-nowrap">
                                                ادامه مطلب ←
                                            </span>
                                        </div>
                                    </div>
                                </button>
                            );
                        })}
                    </div>

                    {/* Pagination */}
                    {totalPages > 1 && (
                        <div className="flex flex-wrap items-center justify-center gap-2 pt-2">
                            <button
                                type="button"
                                disabled={page <= 1 || loadingList}
                                onClick={() => {
                                    setPage((p) => Math.max(1, p - 1));
                                    window.scrollTo({ top: 0, behavior: 'smooth' });
                                }}
                                className="inline-flex items-center gap-1 px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-semibold text-slate-700 dark:text-slate-200 disabled:opacity-40"
                            >
                                <ChevronRight className="w-4 h-4" />
                                صفحه قبل
                            </button>
                            <span className="px-3 text-xs font-semibold text-slate-600 dark:text-slate-300 tabular-nums">
                                صفحه {page.toLocaleString('fa-IR')} از {totalPages.toLocaleString('fa-IR')}
                            </span>
                            <button
                                type="button"
                                disabled={page >= totalPages || loadingList}
                                onClick={() => {
                                    setPage((p) => Math.min(totalPages, p + 1));
                                    window.scrollTo({ top: 0, behavior: 'smooth' });
                                }}
                                className="inline-flex items-center gap-1 px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-semibold text-slate-700 dark:text-slate-200 disabled:opacity-40"
                            >
                                صفحه بعد
                                <ChevronLeft className="w-4 h-4" />
                            </button>
                        </div>
                    )}
                </>
            )}
        </div>
    );
};

export default PublicBlogSection;
