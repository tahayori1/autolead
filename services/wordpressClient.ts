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
