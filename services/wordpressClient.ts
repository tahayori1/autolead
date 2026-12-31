import { getApiBaseUrl } from '../utils/runtimeConfig';

const getToken = (): string | null => {
    try {
        return localStorage.getItem('authToken') || sessionStorage.getItem('authToken');
    } catch {
        return null;
    }
};

const authHeaders = (): HeadersInit => {
    const token = getToken();
    return {
        'Content-Type': 'application/json',
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
    };
};

const parseJsonOrThrow = async <T = any>(res: Response, fallback: string): Promise<T> => {
    const text = await res.text();
    let data: any = {};
    try {
        data = text ? JSON.parse(text) : {};
    } catch {
        data = {};
    }
    if (!res.ok) {
        throw new Error(data?.message || data?.error || fallback);
    }
    return data as T;
};

export interface WpConfigResponse {
    configured: boolean;
    siteUrl: string;
    wpUsername: string;
    hasPassword: boolean;
    updatedAt?: string;
}

export interface WpPostItem {
    id: number;
    wp_id?: number;
    date?: string;
    post_date?: string;
    slug: string;
    status: string;
    title: { rendered?: string } | string;
    content?: { rendered?: string } | string;
    link?: string;
    featured_media_url?: string | null;
    synced_at?: string;
}

export interface WpPageItem {
    id: number;
    wp_id?: number;
    parent: number;
    menu_order: number;
    date?: string;
    slug: string;
    status: string;
    title: { rendered?: string } | string;
    content?: { rendered?: string } | string;
    link?: string;
    is_woocommerce_page?: boolean | number;
    synced_at?: string;
}

export interface WpProductItem {
    id: number;
    wp_id?: number;
    name: string;
    slug: string;
    status: string;
    type?: string;
    price: number | string;
    regular_price?: number | string;
    sale_price?: number | string;
    stock_status: string;
    stock_quantity?: number | null;
    sku?: string | null;
    permalink?: string;
    synced_at?: string;
}

export interface WpSyncHistoryItem {
    id: number;
    sync_type: string;
    items_synced: number;
    details_json?: string;
    synced_by?: string;
    created_at: string;
}

export interface WpCachedDataResponse {
    counts: {
        pages: number;
        posts: number;
        products: number;
    };
    lastSyncedAt: string | null;
    pages: WpPageItem[];
    posts: WpPostItem[];
    products: WpProductItem[];
    history: WpSyncHistoryItem[];
}

export const fetchWpConfig = async (): Promise<WpConfigResponse> => {
    const res = await fetch(`${getApiBaseUrl()}/wordpress/config`, {
        headers: authHeaders(),
    });
    return parseJsonOrThrow<WpConfigResponse>(res, 'خطا در دریافت تنظیمات وردپرس');
};

export const saveWpConfig = async (payload: {
    siteUrl: string;
    wpUsername: string;
    wpAppPassword?: string;
}): Promise<{ success: boolean; siteUrl: string; wpUsername: string }> => {
    const res = await fetch(`${getApiBaseUrl()}/wordpress/config`, {
        method: 'POST',
        headers: authHeaders(),
        body: JSON.stringify(payload),
    });
    return parseJsonOrThrow(res, 'خطا در ذخیره تنظیمات وردپرس');
};

export const testWpConnection = async (): Promise<{ success: boolean; user: { name: string; slug: string; email: string } }> => {
    const res = await fetch(`${getApiBaseUrl()}/wordpress/test`, {
        method: 'POST',
        headers: authHeaders(),
    });
    return parseJsonOrThrow(res, 'تست اتصال وردپرس ناموفق بود');
};

export const fetchWpPosts = async (source: 'live' | 'cache' = 'live'): Promise<WpPostItem[]> => {
    const res = await fetch(`${getApiBaseUrl()}/wordpress/posts?source=${source}`, {
        headers: authHeaders(),
    });
    return parseJsonOrThrow<WpPostItem[]>(res, 'خطا در دریافت نوشته‌های وردپرس');
};

export const fetchWpPages = async (source: 'live' | 'cache' = 'live'): Promise<WpPageItem[]> => {
    const res = await fetch(`${getApiBaseUrl()}/wordpress/pages?source=${source}`, {
        headers: authHeaders(),
    });
    return parseJsonOrThrow<WpPageItem[]>(res, 'خطا در دریافت صفحات وردپرس');
};

export const fetchWpProducts = async (source: 'live' | 'cache' = 'live'): Promise<WpProductItem[]> => {
    const res = await fetch(`${getApiBaseUrl()}/wordpress/products?source=${source}`, {
        headers: authHeaders(),
    });
    return parseJsonOrThrow<WpProductItem[]>(res, 'خطا در دریافت محصولات ووکامرس');
};

export const fetchWpCachedData = async (): Promise<WpCachedDataResponse> => {
    const res = await fetch(`${getApiBaseUrl()}/wordpress/cached-data`, {
        headers: authHeaders(),
    });
    return parseJsonOrThrow<WpCachedDataResponse>(res, 'خطا در دریافت اطلاعات کش‌شده دیتابیس اتولید');
};

export const syncAllWpData = async (): Promise<{
    success: boolean;
    message: string;
    counts: { pages: number; posts: number; products: number; total: number };
    syncedAt: string;
}> => {
    const res = await fetch(`${getApiBaseUrl()}/wordpress/sync-all`, {
        method: 'POST',
        headers: authHeaders(),
    });
    return parseJsonOrThrow(res, 'خطا در همگام‌سازی و ذخیره کل داده‌ها در دیتابیس اتولید');
};

export const syncInventoryToWpPage = async (
    pageId: number,
    payload: { pageTitle?: string; prependNote?: string }
): Promise<{ success: boolean; page: WpPageItem; itemsCount: number; message: string }> => {
    const res = await fetch(`${getApiBaseUrl()}/wordpress/pages/${pageId}/sync-inventory`, {
        method: 'POST',
        headers: authHeaders(),
        body: JSON.stringify(payload),
    });
    return parseJsonOrThrow(res, 'خطا در همگام‌سازی لیست موجودی با صفحه وردپرس');
};

export interface WpTermItem {
    wp_id: number;
    name: string;
    slug: string;
    parent?: number;
    count: number;
    description?: string;
}

export interface WpOrderItem {
    wp_id: number;
    order_number: string;
    status: string;
    total: number | string;
    currency: string;
    customer_name: string;
    customer_phone: string;
    customer_email: string;
    line_items_json?: string;
    date_created?: string;
}

export interface WpCommentItem {
    wp_id: number;
    post_id: number;
    parent: number;
    author_name: string;
    author_email?: string;
    content_text: string;
    status: string;
    link?: string;
    date_created?: string;
}

export interface WpSeoRow {
    wp_id: number;
    title: string;
    slug: string;
    status: string;
    link?: string;
    post_date?: string;
    score?: number | null;
    summary_json?: string | null;
    analyzed_at?: string | null;
}

export const saveWpPost = async (payload: {
    id?: number;
    title: string;
    content: string;
    status?: 'draft' | 'publish';
}): Promise<{ success: boolean; post: any }> => {
    const res = await fetch(`${getApiBaseUrl()}/wordpress/posts`, {
        method: 'POST',
        headers: authHeaders(),
        body: JSON.stringify(payload),
    });
    return parseJsonOrThrow(res, 'خطا در ثبت نوشته در وردپرس');
};

export const fetchWpTaxonomies = async (): Promise<{ categories: WpTermItem[]; tags: WpTermItem[] }> =>
    parseJsonOrThrow(await fetch(`${getApiBaseUrl()}/wordpress/taxonomies`, { headers: authHeaders() }), 'خطا در دریافت دسته‌بندی‌ها');

export const syncWpTaxonomies = async (): Promise<{ success: boolean; categoriesCount: number; tagsCount: number }> =>
    parseJsonOrThrow(
        await fetch(`${getApiBaseUrl()}/wordpress/taxonomies/sync`, { method: 'POST', headers: authHeaders() }),
        'خطا در همگام‌سازی دسته‌بندی‌ها و برچسب‌ها'
    );

export const createWpCategory = async (payload: { name: string; slug?: string; description?: string; parent?: number }) =>
    parseJsonOrThrow(
        await fetch(`${getApiBaseUrl()}/wordpress/taxonomies/categories`, {
            method: 'POST',
            headers: authHeaders(),
            body: JSON.stringify(payload),
        }),
        'خطا در ایجاد دسته‌بندی'
    );

export const createWpTag = async (payload: { name: string; slug?: string; description?: string }) =>
    parseJsonOrThrow(
        await fetch(`${getApiBaseUrl()}/wordpress/taxonomies/tags`, {
            method: 'POST',
            headers: authHeaders(),
            body: JSON.stringify(payload),
        }),
        'خطا در ایجاد برچسب'
    );

export const fetchWpOrders = async (status?: string): Promise<WpOrderItem[]> =>
    parseJsonOrThrow(
        await fetch(`${getApiBaseUrl()}/wordpress/orders${status ? `?status=${encodeURIComponent(status)}` : ''}`, {
            headers: authHeaders(),
        }),
        'خطا در دریافت سفارشات سایت'
    );

export const syncWpOrders = async (): Promise<{ success: boolean; count: number }> =>
    parseJsonOrThrow(
        await fetch(`${getApiBaseUrl()}/wordpress/orders/sync`, { method: 'POST', headers: authHeaders() }),
        'خطا در همگام‌سازی سفارشات سایت'
    );

export const fetchWpComments = async (status?: string): Promise<WpCommentItem[]> =>
    parseJsonOrThrow(
        await fetch(`${getApiBaseUrl()}/wordpress/comments${status ? `?status=${encodeURIComponent(status)}` : ''}`, {
            headers: authHeaders(),
        }),
        'خطا در دریافت دیدگاه‌های سایت'
    );

export const syncWpComments = async (): Promise<{ success: boolean; count: number }> =>
    parseJsonOrThrow(
        await fetch(`${getApiBaseUrl()}/wordpress/comments/sync`, { method: 'POST', headers: authHeaders() }),
        'خطا در همگام‌سازی دیدگاه‌ها'
    );

export const moderateWpComment = async (id: number, status: 'approve' | 'hold' | 'spam' | 'trash'): Promise<void> => {
    await parseJsonOrThrow(
        await fetch(`${getApiBaseUrl()}/wordpress/comments/${id}/moderate`, {
            method: 'POST',
            headers: authHeaders(),
            body: JSON.stringify({ status }),
        }),
        'خطا در تغییر وضعیت دیدگاه'
    );
};

export const replyWpComment = async (id: number, payload: { content: string; postId?: number }): Promise<void> => {
    await parseJsonOrThrow(
        await fetch(`${getApiBaseUrl()}/wordpress/comments/${id}/reply`, {
            method: 'POST',
            headers: authHeaders(),
            body: JSON.stringify(payload),
        }),
        'خطا در ارسال پاسخ دیدگاه'
    );
};

export const fetchWpSeoScores = async (): Promise<WpSeoRow[]> =>
    parseJsonOrThrow(await fetch(`${getApiBaseUrl()}/wordpress/seo-scores`, { headers: authHeaders() }), 'خطا در دریافت امتیازهای سئو');

export const scoreWpPostSeo = async (
    wpId: number,
    useAi: boolean
): Promise<{ success: boolean; postWpId: number; score: number; summary: any }> =>
    parseJsonOrThrow(
        await fetch(`${getApiBaseUrl()}/wordpress/posts/${wpId}/seo-score`, {
            method: 'POST',
            headers: authHeaders(),
            body: JSON.stringify({ useAi }),
        }),
        'خطا در امتیازدهی سئو'
    );

export const fetchWpContentIdeas = async (type?: string): Promise<any[]> =>
    parseJsonOrThrow(
        await fetch(`${getApiBaseUrl()}/wordpress/content-ideas${type ? `?type=${encodeURIComponent(type)}` : ''}`, {
            headers: authHeaders(),
        }),
        'خطا در دریافت سوابق تحلیل محتوا'
    );

export const generateCatalogContent = async (payload: {
    carId?: number;
    carName?: string;
    articleType: string;
    targetKeyword?: string;
    tone?: string;
}): Promise<{ success: boolean; article: any }> =>
    parseJsonOrThrow(
        await fetch(`${getApiBaseUrl()}/wordpress/content/generate-from-catalog`, {
            method: 'POST',
            headers: authHeaders(),
            body: JSON.stringify(payload),
        }),
        'خطا در تولید مقاله از کاتالوگ'
    );

export const runCompetitorAnalysis = async (payload: {
    competitorsText: string;
    marketFocus?: string;
}): Promise<{ success: boolean; analysis: any }> =>
    parseJsonOrThrow(
        await fetch(`${getApiBaseUrl()}/wordpress/analytics/competitors`, {
            method: 'POST',
            headers: authHeaders(),
            body: JSON.stringify(payload),
        }),
        'خطا در تحلیل رقبا'
    );

export const runContentGapFinder = async (payload: {
    marketNotes?: string;
}): Promise<{ success: boolean; gapAnalysis: any }> =>
    parseJsonOrThrow(
        await fetch(`${getApiBaseUrl()}/wordpress/analytics/content-gaps`, {
            method: 'POST',
            headers: authHeaders(),
            body: JSON.stringify(payload),
        }),
        'خطا در تحلیل گپ محتوا'
    );

// =====================================================================
// Public Unauthenticated Blog Client Helpers
// =====================================================================

export interface PublicBlogTerm {
    wp_id: number;
    name: string;
    slug: string;
    parent?: number;
    count: number;
    description?: string | null;
}

export interface PublicBlogPostSummary {
    wp_id: number;
    title: string;
    slug: string;
    post_date: string | null;
    link: string | null;
    categoryIds: number[];
    tagIds: number[];
    featured_media_url: string | null;
    excerpt: string;
}

export interface PublicBlogPostDetail extends PublicBlogPostSummary {
    content_html: string;
}

export interface PublicBlogListResponse {
    posts: PublicBlogPostSummary[];
    total: number;
    page: number;
    limit: number;
    totalPages: number;
}

export const fetchPublicBlogTaxonomies = async (): Promise<{
    categories: PublicBlogTerm[];
    tags: PublicBlogTerm[];
}> =>
    parseJsonOrThrow(
        await fetch(`${getApiBaseUrl()}/wordpress/public/taxonomies`),
        'خطا در دریافت دسته‌بندی‌ها و برچسب‌های وبلاگ'
    );

export const fetchPublicBlogPosts = async (params?: {
    page?: number;
    limit?: number;
    category?: number;
    tag?: number;
    search?: string;
}): Promise<PublicBlogListResponse> => {
    const qs = new URLSearchParams();
    if (params?.page) qs.set('page', String(params.page));
    if (params?.limit) qs.set('limit', String(params.limit));
    if (params?.category && params.category > 0) qs.set('category', String(params.category));
    if (params?.tag && params.tag > 0) qs.set('tag', String(params.tag));
    if (params?.search && params.search.trim()) qs.set('search', params.search.trim());
    return parseJsonOrThrow(
        await fetch(`${getApiBaseUrl()}/wordpress/public/posts?${qs.toString()}`),
        'خطا در دریافت مقالات وبلاگ'
    );
};

export const fetchPublicBlogPost = async (idOrSlug: number | string): Promise<PublicBlogPostDetail> =>
    parseJsonOrThrow(
        await fetch(`${getApiBaseUrl()}/wordpress/public/posts/${encodeURIComponent(String(idOrSlug))}`),
        'خطا در دریافت متن مقاله'
    );


