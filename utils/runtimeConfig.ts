/**
 * Centralized Runtime Configuration & Intranet Standalone Utilities.
 *
 * Allows the exact same compiled build (`dist/`) to run in:
 * 1. Cloud / Internet mode (default API endpoint)
 * 2. Standalone Intranet mode (custom LAN API endpoint injected via server or edited in UI)
 * 3. Server Reverse-Proxy mode (`/api/proxy/...` — avoids CORS & keeps clients off the internet)
 */

import {
    deleteAppSystemPrefFromMysql,
    fetchAppSystemPrefFromMysql,
    saveAppSystemPrefToMysql,
} from '../services/mysqlAppStoreClient';

export const DEFAULT_API_BASE_URL = '/api/proxy';

export const DEFAULT_AI_CHAT_WEBHOOK_URL = '/api/proxy-ai-chat';

export const RUNTIME_CONFIG_UPDATED_EVENT = 'runtime-config-changed';

const RUNTIME_CONFIG_STORAGE_KEY = 'autolead_runtime_config_v1';

export interface RuntimeConfig {
    /** Base URL of the backend API (defaults to same-origin server proxy `/api/proxy`) */
    apiBaseUrl: string;
    /** URL of the AI customer chat endpoint (defaults to same-origin `/api/proxy-ai-chat`) */
    aiChatWebhookUrl: string;
    /** Route API calls through the local server proxy (`/api/proxy`) so upstream URL stays hidden */
    useServerProxy: boolean;
    /** True when operating in standalone intranet / LAN mode */
    intranetMode: boolean;
    /** Optional display name injected by server */
    instanceName?: string;
}

declare global {
    interface Window {
        __AUTOLEAD_CONFIG__?: Partial<RuntimeConfig>;
    }
}

const stripTrailingSlash = (url: string): string => String(url || '').trim().replace(/\/+$/, '');

const isLegacyExposedEndpoint = (url?: string): boolean => {
    if (!url) return false;
    const trimmed = String(url).trim();
    if (!/^https?:\/\//i.test(trimmed)) return false;
    try {
        const parsed = new URL(trimmed);
        if (typeof window !== 'undefined' && parsed.hostname === window.location.hostname) {
            return false;
        }
        return parsed.pathname.toLowerCase().includes('/webhook/');
    } catch {
        return false;
    }
};

export const isPrivateOrLocalHost = (hostname?: string): boolean => {
    const h = (hostname ?? (typeof window !== 'undefined' ? window.location.hostname : '')).toLowerCase();
    if (!h) return true;
    if (
        h === 'localhost' ||
        h === '127.0.0.1' ||
        h === '0.0.0.0' ||
        h === '::1' ||
        h.endsWith('.local') ||
        h.endsWith('.lan') ||
        h.endsWith('.internal') ||
        !h.includes('.')
    ) {
        return true;
    }
    const ipv4 = h.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
    if (ipv4) {
        const a = Number(ipv4[1]);
        const b = Number(ipv4[2]);
        if (a === 10) return true;
        if (a === 127) return true;
        if (a === 192 && b === 168) return true;
        if (a === 172 && b >= 16 && b <= 31) return true;
        if (a === 169 && b === 254) return true;
    }
    return false;
};

export const getServerInjectedConfig = (): Partial<RuntimeConfig> => {
    if (typeof window === 'undefined') return {};
    return window.__AUTOLEAD_CONFIG__ && typeof window.__AUTOLEAD_CONFIG__ === 'object'
        ? window.__AUTOLEAD_CONFIG__
        : {};
};

export const getStoredRuntimeOverride = (): Partial<RuntimeConfig> => {
    if (typeof window === 'undefined') return {};
    try {
        const raw = localStorage.getItem(RUNTIME_CONFIG_STORAGE_KEY);
        if (!raw) return {};
        const parsed = JSON.parse(raw);
        if (!parsed || typeof parsed !== 'object') return {};
        const cleaned: Partial<RuntimeConfig> = { ...parsed };
        // Drop any legacy cached direct upstream URLs so traffic stays routed through /api/proxy
        if (isLegacyExposedEndpoint(cleaned.apiBaseUrl)) {
            delete cleaned.apiBaseUrl;
            cleaned.useServerProxy = true;
        }
        if (isLegacyExposedEndpoint(cleaned.aiChatWebhookUrl)) {
            delete cleaned.aiChatWebhookUrl;
        }
        return cleaned;
    } catch {
        return {};
    }
};

export const getRuntimeConfig = (): RuntimeConfig => {
    const envObj = (typeof import.meta !== 'undefined' ? (import.meta as any).env : {}) || {};
    const serverCfg = getServerInjectedConfig();
    const userOverride = getStoredRuntimeOverride();

    const envApi = isLegacyExposedEndpoint(envObj.VITE_API_BASE_URL)
        ? ''
        : envObj.VITE_API_BASE_URL;
    const envAi = isLegacyExposedEndpoint(envObj.VITE_AI_CHAT_WEBHOOK_URL)
        ? ''
        : envObj.VITE_AI_CHAT_WEBHOOK_URL;

    const apiBaseUrl = stripTrailingSlash(
        userOverride.apiBaseUrl ||
            serverCfg.apiBaseUrl ||
            envApi ||
            DEFAULT_API_BASE_URL
    );

    const aiChatWebhookUrl = stripTrailingSlash(
        userOverride.aiChatWebhookUrl ||
            serverCfg.aiChatWebhookUrl ||
            envAi ||
            DEFAULT_AI_CHAT_WEBHOOK_URL
    );

    const useServerProxy =
        typeof userOverride.useServerProxy === 'boolean' && userOverride.apiBaseUrl
            ? userOverride.useServerProxy
            : typeof serverCfg.useServerProxy === 'boolean'
            ? serverCfg.useServerProxy
            : String(envObj.VITE_USE_SERVER_PROXY || 'true').toLowerCase() !== 'false';

    const intranetMode =
        typeof userOverride.intranetMode === 'boolean'
            ? userOverride.intranetMode
            : typeof serverCfg.intranetMode === 'boolean'
            ? serverCfg.intranetMode
            : String(envObj.VITE_INTRANET_MODE || '').toLowerCase() === 'true' ||
              isPrivateOrLocalHost();

    return {
        apiBaseUrl,
        aiChatWebhookUrl,
        useServerProxy,
        intranetMode,
        instanceName: userOverride.instanceName || serverCfg.instanceName || undefined,
    };
};

export const saveRuntimeConfig = (partial: Partial<RuntimeConfig>): RuntimeConfig => {
    const current = getStoredRuntimeOverride();
    const next: Partial<RuntimeConfig> = { ...current };
    if (partial.apiBaseUrl !== undefined) {
        const val = stripTrailingSlash(partial.apiBaseUrl);
        if (!val || val === DEFAULT_API_BASE_URL || isLegacyExposedEndpoint(val)) {
            delete next.apiBaseUrl;
        } else {
            next.apiBaseUrl = val;
        }
    }
    if (partial.aiChatWebhookUrl !== undefined) {
        const val = stripTrailingSlash(partial.aiChatWebhookUrl);
        if (!val || val === DEFAULT_AI_CHAT_WEBHOOK_URL || isLegacyExposedEndpoint(val)) {
            delete next.aiChatWebhookUrl;
        } else {
            next.aiChatWebhookUrl = val;
        }
    }
    if (typeof partial.useServerProxy === 'boolean') next.useServerProxy = partial.useServerProxy;
    if (typeof partial.intranetMode === 'boolean') next.intranetMode = partial.intranetMode;
    if (partial.instanceName !== undefined) next.instanceName = partial.instanceName;

    try {
        localStorage.setItem(RUNTIME_CONFIG_STORAGE_KEY, JSON.stringify(next));
    } catch {
        // ignore storage quota errors
    }
    return getRuntimeConfig();
};

export const resetRuntimeConfig = (): RuntimeConfig => {
    try {
        localStorage.removeItem(RUNTIME_CONFIG_STORAGE_KEY);
    } catch {
        // ignore
    }
    const cfg = getRuntimeConfig();
    if (typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent(RUNTIME_CONFIG_UPDATED_EVENT, { detail: cfg }));
    }
    return cfg;
};

const normalizeDbRuntimePayload = (partial: Partial<RuntimeConfig>): RuntimeConfig => {
    const cleanApi = stripTrailingSlash(partial.apiBaseUrl || DEFAULT_API_BASE_URL);
    const cleanAi = stripTrailingSlash(partial.aiChatWebhookUrl || DEFAULT_AI_CHAT_WEBHOOK_URL);
    const safeApi = !cleanApi || isLegacyExposedEndpoint(cleanApi) ? DEFAULT_API_BASE_URL : cleanApi;
    const safeAi = !cleanAi || isLegacyExposedEndpoint(cleanAi) ? DEFAULT_AI_CHAT_WEBHOOK_URL : cleanAi;
    const payload: RuntimeConfig = {
        apiBaseUrl: safeApi,
        aiChatWebhookUrl: safeAi,
        useServerProxy: typeof partial.useServerProxy === 'boolean' ? partial.useServerProxy : true,
        intranetMode: typeof partial.intranetMode === 'boolean' ? partial.intranetMode : false,
    };
    if (typeof partial.instanceName === 'string' && partial.instanceName.trim()) {
        payload.instanceName = partial.instanceName.trim();
    }
    return payload;
};

export const loadRuntimeConfigFromDb = async (): Promise<RuntimeConfig> => {
    const remote = await fetchAppSystemPrefFromMysql<Partial<RuntimeConfig>>('serverConnectionConfig');
    if (remote && typeof remote === 'object' && !Array.isArray(remote)) {
        const applied = saveRuntimeConfig(remote);
        if (typeof window !== 'undefined') {
            window.dispatchEvent(new CustomEvent(RUNTIME_CONFIG_UPDATED_EVENT, { detail: applied }));
        }
        return applied;
    }
    return getRuntimeConfig();
};

export const saveRuntimeConfigToDb = async (partial: Partial<RuntimeConfig>): Promise<RuntimeConfig> => {
    const payload = normalizeDbRuntimePayload(partial);
    await saveAppSystemPrefToMysql('serverConnectionConfig', payload);
    const applied = saveRuntimeConfig(payload);
    if (typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent(RUNTIME_CONFIG_UPDATED_EVENT, { detail: applied }));
    }
    return applied;
};

export const resetRuntimeConfigInDb = async (): Promise<RuntimeConfig> => {
    await deleteAppSystemPrefFromMysql('serverConnectionConfig');
    return resetRuntimeConfig();
};

/**
 * Returns the active API base URL.
 * Always defaults to same-origin server proxy (`/api/proxy`) so the upstream endpoint
 * is never exposed in the browser Network tab or client bundle.
 */
export const getApiBaseUrl = (): string => {
    const cfg = getRuntimeConfig();
    if (
        cfg.useServerProxy ||
        !cfg.apiBaseUrl ||
        cfg.apiBaseUrl.startsWith('/') ||
        isLegacyExposedEndpoint(cfg.apiBaseUrl)
    ) {
        return typeof window !== 'undefined'
            ? `${window.location.origin}/api/proxy`
            : DEFAULT_API_BASE_URL;
    }
    return cfg.apiBaseUrl;
};

/**
 * Resolves a sub-path (e.g. `/users` or `bank-letters`) against the active API base URL.
 */
export const buildApiUrl = (subPath: string): string => {
    const base = getApiBaseUrl();
    const cleanPath = subPath.startsWith('/') ? subPath : `/${subPath}`;
    return `${base}${cleanPath}`;
};

export const getAiChatWebhookUrl = (): string => {
    const cfg = getRuntimeConfig();
    if (
        cfg.useServerProxy ||
        !cfg.aiChatWebhookUrl ||
        cfg.aiChatWebhookUrl.startsWith('/') ||
        isLegacyExposedEndpoint(cfg.aiChatWebhookUrl)
    ) {
        return typeof window !== 'undefined'
            ? `${window.location.origin}/api/proxy-ai-chat`
            : DEFAULT_AI_CHAT_WEBHOOK_URL;
    }
    return cfg.aiChatWebhookUrl;
};

export const isStandaloneIntranetMode = (): boolean => getRuntimeConfig().intranetMode;

/**
 * Allows network requests to proceed in intranet/LAN mode even if the browser
 * reports `navigator.onLine === false` (common on air-gapped networks).
 */
export const shouldBlockOffline = (): boolean => {
    if (typeof navigator === 'undefined') return false;
    if (navigator.onLine) return false;
    const cfg = getRuntimeConfig();
    if (cfg.intranetMode || cfg.useServerProxy) return false;
    try {
        const parsed = new URL(cfg.apiBaseUrl);
        if (isPrivateOrLocalHost(parsed.hostname)) return false;
    } catch {
        return false;
    }
    return true;
};

export interface ConnectionTestResult {
    ok: boolean;
    status: number;
    latencyMs: number;
    message: string;
}

export const testApiConnection = async (targetBaseUrl: string, useProxy = true): Promise<ConnectionTestResult> => {
    const started = performance.now();
    const cleaned = stripTrailingSlash(targetBaseUrl);
    const url =
        useProxy || !cleaned || cleaned.startsWith('/') || isLegacyExposedEndpoint(cleaned)
            ? `${window.location.origin}/api/proxy/settings`
            : `${cleaned}/settings`;

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 8000);
    try {
        const resp = await fetch(url, {
            method: 'GET',
            headers: { Accept: 'application/json' },
            signal: controller.signal,
        });
        const latencyMs = Math.round(performance.now() - started);
        if (resp.ok || resp.status === 204 || resp.status === 401 || resp.status === 403) {
            return {
                ok: true,
                status: resp.status,
                latencyMs,
                message: `اتصال برقرار شد (${latencyMs.toLocaleString('fa-IR')} میلی‌ثانیه — کد ${resp.status})`,
            };
        }
        return {
            ok: false,
            status: resp.status,
            latencyMs,
            message: `سرور پاسخ داد اما با کد خطای ${resp.status}`,
        };
    } catch (e: any) {
        const latencyMs = Math.round(performance.now() - started);
        if (e?.name === 'AbortError') {
            return { ok: false, status: 0, latencyMs, message: 'پاسخی از سرور دریافت نشد (تایم‌اوت ۸ ثانیه)' };
        }
        return {
            ok: false,
            status: 0,
            latencyMs,
            message: 'امکان برقراری ارتباط با آدرس سرور وجود ندارد (آدرس یا CORS را بررسی کنید)',
        };
    } finally {
        clearTimeout(timer);
    }
};

// ---------------- Pure-JS SHA-256 Fallback for Plain HTTP Intranet ----------------

const SHA256_K = new Uint32Array([
    0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
    0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
    0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
    0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
    0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
    0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
    0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
    0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
]);

const rrot = (x: number, n: number) => (x >>> n) | (x << (32 - n));

function sha256PureJs(bytes: Uint8Array): string {
    const bitLen = bytes.length * 8;
    const paddedLen = Math.ceil((bytes.length + 9) / 64) * 64;
    const padded = new Uint8Array(paddedLen);
    padded.set(bytes);
    padded[bytes.length] = 0x80;
    const view = new DataView(padded.buffer);
    view.setUint32(paddedLen - 8, Math.floor(bitLen / 0x100000000), false);
    view.setUint32(paddedLen - 4, bitLen >>> 0, false);

    let h0 = 0x6a09e667;
    let h1 = 0xbb67ae85;
    let h2 = 0x3c6ef372;
    let h3 = 0xa54ff53a;
    let h4 = 0x510e527f;
    let h5 = 0x9b05688c;
    let h6 = 0x1f83d9ab;
    let h7 = 0x5be0cd19;

    const w = new Uint32Array(64);
    for (let offset = 0; offset < paddedLen; offset += 64) {
        for (let i = 0; i < 16; i++) {
            w[i] = view.getUint32(offset + i * 4, false);
        }
        for (let i = 16; i < 64; i++) {
            const s0 = rrot(w[i - 15], 7) ^ rrot(w[i - 15], 18) ^ (w[i - 15] >>> 3);
            const s1 = rrot(w[i - 2], 17) ^ rrot(w[i - 2], 19) ^ (w[i - 2] >>> 10);
            w[i] = (w[i - 16] + s0 + w[i - 7] + s1) >>> 0;
        }

        let a = h0;
        let b = h1;
        let c = h2;
        let d = h3;
        let e = h4;
        let f = h5;
        let g = h6;
        let h = h7;

        for (let i = 0; i < 64; i++) {
            const S1 = rrot(e, 6) ^ rrot(e, 11) ^ rrot(e, 25);
            const ch = (e & f) ^ (~e & g);
            const temp1 = (h + S1 + ch + SHA256_K[i] + w[i]) >>> 0;
            const S0 = rrot(a, 2) ^ rrot(a, 13) ^ rrot(a, 22);
            const maj = (a & b) ^ (a & c) ^ (b & c);
            const temp2 = (S0 + maj) >>> 0;

            h = g;
            g = f;
            f = e;
            e = (d + temp1) >>> 0;
            d = c;
            c = b;
            b = a;
            a = (temp1 + temp2) >>> 0;
        }

        h0 = (h0 + a) >>> 0;
        h1 = (h1 + b) >>> 0;
        h2 = (h2 + c) >>> 0;
        h3 = (h3 + d) >>> 0;
        h4 = (h4 + e) >>> 0;
        h5 = (h5 + f) >>> 0;
        h6 = (h6 + g) >>> 0;
        h7 = (h7 + h) >>> 0;
    }

    return [h0, h1, h2, h3, h4, h5, h6, h7]
        .map((n) => n.toString(16).padStart(8, '0'))
        .join('');
}

/**
 * SHA-256 hex digest that works in BOTH secure contexts (HTTPS/localhost via Web Crypto)
 * AND plain HTTP intranet IP addresses (e.g. `http://192.168.1.50:3000`).
 */
export const sha256Hex = async (input: string): Promise<string> => {
    const data = new TextEncoder().encode(input);
    if (typeof crypto !== 'undefined' && crypto.subtle && typeof crypto.subtle.digest === 'function') {
        const hashBuffer = await crypto.subtle.digest('SHA-256', data);
        return Array.from(new Uint8Array(hashBuffer))
            .map((b) => b.toString(16).padStart(2, '0'))
            .join('');
    }
    return sha256PureJs(data);
};
