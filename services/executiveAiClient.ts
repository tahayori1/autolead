import { getApiBaseUrl } from '../utils/runtimeConfig';

const getExecutiveAiBaseUrl = (): string => {
    const apiBase = getApiBaseUrl().replace(/\/+$/, '');
    if (apiBase.endsWith('/api/proxy')) {
        return `${apiBase.slice(0, -'/api/proxy'.length)}/api/ai-executive`;
    }
    if (apiBase.endsWith('/proxy')) {
        return `${apiBase.slice(0, -'/proxy'.length)}/ai-executive`;
    }
    return '/api/ai-executive';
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
        const message = data?.message || data?.error || fallback;
        const err: any = new Error(message);
        err.status = res.status;
        throw err;
    }
    return data as T;
};

export interface ExecutiveAiStatus {
    configured: boolean;
    model: string;
    totalTools: number;
    readTools: number;
    writeTools: number;
}

export interface ExecutiveAiToolInfo {
    name: string;
    title: string;
    description: string;
    scope: string;
    isWrite: boolean;
}

export interface ExecutiveAiToolsResponse {
    total: number;
    tools: ExecutiveAiToolInfo[];
}

export interface ExecutiveAiToolExecution {
    name: string;
    title: string;
    scope: string;
    isWrite: boolean;
    status: 'OK' | 'ERROR' | 'DENIED';
    durationMs: number;
    summary: string;
}

export interface ExecutiveAiHistoryItem {
    role: 'user' | 'assistant';
    text: string;
}

export interface ExecutiveAiChatResponse {
    reply: string;
    toolsUsed: ExecutiveAiToolExecution[];
    model: string;
    elapsedMs: number;
    readOnly: boolean;
}

export const getExecutiveAiStatus = async (): Promise<ExecutiveAiStatus> => {
    const res = await fetch(`${getExecutiveAiBaseUrl()}/status`, {
        method: 'GET',
        headers: authHeaders(),
    });
    return parseJsonOrThrow<ExecutiveAiStatus>(res, 'خطا در دریافت وضعیت دستیار هوشمند مدیر ارشد');
};

export const getExecutiveAiTools = async (): Promise<ExecutiveAiToolsResponse> => {
    const res = await fetch(`${getExecutiveAiBaseUrl()}/tools`, {
        method: 'GET',
        headers: authHeaders(),
    });
    return parseJsonOrThrow<ExecutiveAiToolsResponse>(res, 'خطا در دریافت فهرست ابزارهای دستیار مدیر ارشد');
};

export const sendExecutiveAiChat = async (payload: {
    message: string;
    history?: ExecutiveAiHistoryItem[];
    readOnly?: boolean;
}): Promise<ExecutiveAiChatResponse> => {
    const res = await fetch(`${getExecutiveAiBaseUrl()}/chat`, {
        method: 'POST',
        headers: authHeaders(),
        body: JSON.stringify(payload),
    });
    return parseJsonOrThrow<ExecutiveAiChatResponse>(res, 'خطا در ارتباط با دستیار هوشمند مدیر ارشد');
};
