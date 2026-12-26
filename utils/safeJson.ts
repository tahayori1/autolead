/**
 * Safely parses a fetch Response as JSON, preventing raw browser errors such as:
 * - Chrome: "Unexpected token '<', \"<!DOCTYPE \"... is not valid JSON"
 * - Safari: "The string did not match the expected pattern."
 */
export const isHtmlLikeText = (text: string): boolean => {
    const t = text.trimStart().slice(0, 120).toLowerCase();
    return (
        t.startsWith('<!doctype') ||
        t.startsWith('<html') ||
        t.startsWith('<head') ||
        t.startsWith('<body') ||
        t.startsWith('<?xml')
    );
};

export interface ParseJsonOptions {
    /** Return null instead of throwing when a 2xx response has an empty body. */
    allowEmpty?: boolean;
    /** Optional fallback Persian message on HTTP error without JSON error body. */
    fallbackError?: string;
}

export async function parseJsonResponse<T = any>(
    res: Response,
    contextLabel = 'دریافت اطلاعات',
    options: ParseJsonOptions = {}
): Promise<T> {
    const contentType = (res.headers.get('content-type') || '').toLowerCase();
    const rawText = await res.text();
    const text = rawText.replace(/^\uFEFF/, '').trim();

    const looksHtml = contentType.includes('text/html') || isHtmlLikeText(text);

    if (!res.ok) {
        if (text && !looksHtml) {
            try {
                const errObj = JSON.parse(text);
                const msg = errObj?.error || errObj?.message;
                if (typeof msg === 'string' && msg.trim()) {
                    throw new Error(msg.trim());
                }
            } catch (err) {
                // Re-throw our extracted server message; ignore JSON syntax errors below
                if (err instanceof Error && !(err instanceof SyntaxError)) {
                    throw err;
                }
            }
        }
        if (looksHtml) {
            throw new Error(
                `سرویس ${contextLabel} موقتاً پاسخ نامعتبر (HTML) برگرداند (کد ${res.status}). لطفاً صفحه را رفرش کنید یا چند لحظه بعد دوباره تلاش کنید.`
            );
        }
        throw new Error(
            options.fallbackError || `خطا در ${contextLabel} (کد ${res.status}).`
        );
    }

    if (!text) {
        if (options.allowEmpty) return null as T;
        throw new Error(`پاسخ خالی از سرور در ${contextLabel} دریافت شد.`);
    }

    if (looksHtml) {
        throw new Error(
            `سرویس ${contextLabel} در این آدرس در دسترس نیست (صفحه HTML به‌جای داده دریافت شد). لطفاً صفحه را یک‌بار رفرش کنید یا سرور داخلی برنامه را بررسی نمایید.`
        );
    }

    try {
        return JSON.parse(text) as T;
    } catch {
        throw new Error(
            `فرمت پاسخ سرور در ${contextLabel} نامعتبر است. لطفاً چند لحظه بعد دوباره تلاش کنید.`
        );
    }
}
