import { getApiBaseUrl } from '../utils/runtimeConfig';

const getMcpBaseUrl = (): string => {
    const apiBase = getApiBaseUrl().replace(/\/+$/, '');
    if (apiBase.endsWith('/api/proxy')) {
        return `${apiBase.slice(0, -'/api/proxy'.length)}/api/mcp`;
    }
    if (apiBase.endsWith('/proxy')) {
        return `${apiBase.slice(0, -'/proxy'.length)}/mcp`;
    }
    return '/api/mcp';
};

export const getMcpHttpEndpointUrl = (): string => {
    const base = getMcpBaseUrl();
    if (/^https?:\/\//i.test(base)) return base;
    if (typeof window !== 'undefined' && window.location?.origin) {
        return `${window.location.origin}${base.startsWith('/') ? '' : '/'}${base}`;
    }
    return base;
};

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

export interface McpScopeDef {
    id: string;
    label: string;
}

export interface McpToolSummary {
    name: string;
    title: string;
    description: string;
    scope: string;
}

export interface McpServerMeta {
    name: string;
    version: string;
    protocolVersion: string;
    endpoint: string;
}

export interface McpToolsCatalogResponse {
    server: McpServerMeta;
    scopes: McpScopeDef[];
    tools: McpToolSummary[];
}

export interface McpApiKeyItem {
    id: string;
    name: string;
    description: string;
    keyPrefix: string;
    scopes: string[];
    ownerUsername: string;
    ownerIsAdmin: boolean;
    enabled: boolean;
    rateLimitPerMin: number;
    expiresAt: string | null;
    lastUsedAt: string | null;
    lastUsedIp: string | null;
    totalCalls: number;
    createdAt: string | null;
}

export interface CreateMcpKeyPayload {
    name: string;
    description?: string;
    scopes: string[];
    ownerIsAdmin?: boolean;
    rateLimitPerMin?: number;
    expiresInDays?: number;
}

export interface CreateMcpKeyResponse {
    id: string;
    name: string;
    keyPrefix: string;
    apiKey: string;
    scopes: string[];
    ownerIsAdmin: boolean;
    rateLimitPerMin: number;
    expiresAt: string | null;
}

export interface McpAuditLogItem {
    id: string;
    key_id: string | null;
    actor_name: string;
    auth_type: string;
    method: string;
    tool_name: string | null;
    args_summary: string | null;
    status: string;
    error_message: string | null;
    duration_ms: number;
    request_ip: string | null;
    created_at: string;
}

export const getMcpToolsCatalog = async (): Promise<McpToolsCatalogResponse> => {
    const res = await fetch(`${getMcpBaseUrl()}/tools`, {
        method: 'GET',
        headers: authHeaders(),
    });
    return parseJsonOrThrow<McpToolsCatalogResponse>(res, 'خطا در دریافت لیست ابزارهای MCP');
};

export const getMcpKeys = async (): Promise<McpApiKeyItem[]> => {
    const res = await fetch(`${getMcpBaseUrl()}/keys`, {
        method: 'GET',
        headers: authHeaders(),
    });
    return parseJsonOrThrow<McpApiKeyItem[]>(res, 'خطا در دریافت کلیدهای MCP');
};

export const createMcpKey = async (payload: CreateMcpKeyPayload): Promise<CreateMcpKeyResponse> => {
    const res = await fetch(`${getMcpBaseUrl()}/keys`, {
        method: 'POST',
        headers: authHeaders(),
        body: JSON.stringify(payload),
    });
    return parseJsonOrThrow<CreateMcpKeyResponse>(res, 'خطا در ایجاد کلید MCP');
};

export const updateMcpKey = async (
    id: string,
    payload: { enabled?: boolean; scopes?: string[]; rateLimitPerMin?: number }
): Promise<{ success: boolean; id: string }> => {
    const res = await fetch(`${getMcpBaseUrl()}/keys/${encodeURIComponent(id)}`, {
        method: 'PATCH',
        headers: authHeaders(),
        body: JSON.stringify(payload),
    });
    return parseJsonOrThrow(res, 'خطا در بروزرسانی کلید MCP');
};

export const deleteMcpKey = async (id: string): Promise<{ success: boolean; id: string }> => {
    const res = await fetch(`${getMcpBaseUrl()}/keys/${encodeURIComponent(id)}`, {
        method: 'DELETE',
        headers: authHeaders(),
    });
    return parseJsonOrThrow(res, 'خطا در حذف کلید MCP');
};

export const getMcpAuditLogs = async (): Promise<McpAuditLogItem[]> => {
    const res = await fetch(`${getMcpBaseUrl()}/logs`, {
        method: 'GET',
        headers: authHeaders(),
    });
    return parseJsonOrThrow<McpAuditLogItem[]>(res, 'خطا در دریافت گزارش فراخوانی‌های MCP');
};
