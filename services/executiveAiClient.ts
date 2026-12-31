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

export type AiProviderMode = 'gemini' | 'custom';

export interface ExecutiveAiStatus {
    configured: boolean;
    model: string;
    providerMode: AiProviderMode;
    providerName: string;
    activeProfileId: string | null;
    resolvedChatUrl: string;
    supportsTools: boolean;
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
    status: 'OK' | 'ERROR' | 'DENIED' | 'PENDING_APPROVAL';
    durationMs: number;
    summary: string;
    args?: Record<string, any>;
}

export interface ExecutiveAiHistoryItem {
    role: 'user' | 'assistant';
    text: string;
}

export interface ExecutiveAiChatResponse {
    reply: string;
    toolsUsed: ExecutiveAiToolExecution[];
    model: string;
    providerMode: AiProviderMode;
    providerName: string;
    endpointUrl?: string;
    requiresApproval?: {
        toolName: string;
        title: string;
        args: Record<string, any>;
    } | null;
    elapsedMs: number;
    readOnly: boolean;
}

export interface ExecutiveMemoryItem {
    id: string;
    memoryKey: string;
    category: string;
    content: string;
    importance: number;
    updatedAt: string;
}

export interface ExecutiveSkillItem {
    id: string;
    skillKey: string;
    title: string;
    description: string;
    instructions: string;
    category: string;
    isSystem: boolean;
    enabled: boolean;
    updatedAt: string;
}

export interface AiProviderProfile {
    id: string;
    name: string;
    baseUrl: string;
    chatRoute: string;
    modelsRoute: string;
    resolvedChatUrl: string;
    resolvedModelsUrl: string;
    model: string;
    hasApiKey: boolean;
    apiKeyHint: string;
    apiKeySource: 'db' | 'env' | 'none';
    authHeaderName: string;
    authPrefix: string;
    customHeaders: Record<string, string>;
    supportsTools: boolean;
    temperature: number | null;
    timeoutMs: number;
    updatedAt: string | null;
}

export interface AiProviderState {
    activeMode: AiProviderMode;
    activeProfileId: string | null;
    geminiConfigured: boolean;
    geminiModel: string;
    profiles: AiProviderProfile[];
    envFallbackAvailable: boolean;
}

export interface SaveAiProviderPayload {
    name: string;
    baseUrl: string;
    chatRoute?: string;
    modelsRoute?: string;
    model: string;
    apiKey?: string;
    clearApiKey?: boolean;
    authHeaderName?: string;
    authPrefix?: string;
    customHeaders?: Record<string, string> | string;
    supportsTools?: boolean;
    temperature?: number | null;
    timeoutMs?: number;
    setAsActive?: boolean;
}

export interface TestAiProviderResponse {
    ok: boolean;
    latencyMs: number;
    endpointUrl: string;
    model: string;
    sampleReply?: string;
    error?: string;
}

export interface FetchAiModelsResponse {
    ok: boolean;
    endpointUrl: string;
    models: string[];
    error?: string;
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
    message?: string;
    history?: ExecutiveAiHistoryItem[];
    readOnly?: boolean;
    providerMode?: AiProviderMode;
    profileId?: string | null;
    pendingApproval?: {
        toolName: string;
        args: Record<string, any>;
    } | null;
}): Promise<ExecutiveAiChatResponse> => {
    const res = await fetch(`${getExecutiveAiBaseUrl()}/chat`, {
        method: 'POST',
        headers: authHeaders(),
        body: JSON.stringify(payload),
    });
    return parseJsonOrThrow<ExecutiveAiChatResponse>(res, 'خطا در ارتباط با ایجنت هوشمند مدیر ارشد');
};

export const getExecutiveMemories = async (): Promise<{ count: number; memories: ExecutiveMemoryItem[] }> => {
    const res = await fetch(`${getExecutiveAiBaseUrl()}/memories`, {
        method: 'GET',
        headers: authHeaders(),
    });
    return parseJsonOrThrow(res, 'خطا در دریافت حافظه ایجنت');
};

export const saveExecutiveMemoryItem = async (payload: {
    memoryKey: string;
    content: string;
    category?: string;
    importance?: number;
}): Promise<ExecutiveMemoryItem> => {
    const res = await fetch(`${getExecutiveAiBaseUrl()}/memories`, {
        method: 'POST',
        headers: authHeaders(),
        body: JSON.stringify(payload),
    });
    return parseJsonOrThrow(res, 'خطا در ذخیره حافظه ایجنت');
};

export const deleteExecutiveMemoryItem = async (id: string): Promise<{ success: boolean }> => {
    const res = await fetch(`${getExecutiveAiBaseUrl()}/memories/${encodeURIComponent(id)}`, {
        method: 'DELETE',
        headers: authHeaders(),
    });
    return parseJsonOrThrow(res, 'خطا در حذف حافظه ایجنت');
};

export const getExecutiveSkills = async (): Promise<{ count: number; skills: ExecutiveSkillItem[] }> => {
    const res = await fetch(`${getExecutiveAiBaseUrl()}/skills`, {
        method: 'GET',
        headers: authHeaders(),
    });
    return parseJsonOrThrow(res, 'خطا در دریافت مهارت‌های ایجنت');
};

export const saveExecutiveSkillItem = async (payload: {
    skillKey?: string;
    title: string;
    description: string;
    instructions: string;
    category?: string;
    enabled?: boolean;
}, id?: string): Promise<ExecutiveSkillItem> => {
    const url = id
        ? `${getExecutiveAiBaseUrl()}/skills/${encodeURIComponent(id)}`
        : `${getExecutiveAiBaseUrl()}/skills`;
    const res = await fetch(url, {
        method: id ? 'PUT' : 'POST',
        headers: authHeaders(),
        body: JSON.stringify(payload),
    });
    return parseJsonOrThrow(res, 'خطا در ثبت مهارت ایجنت');
};

export const deleteExecutiveSkillItem = async (id: string): Promise<{ success: boolean }> => {
    const res = await fetch(`${getExecutiveAiBaseUrl()}/skills/${encodeURIComponent(id)}`, {
        method: 'DELETE',
        headers: authHeaders(),
    });
    return parseJsonOrThrow(res, 'خطا در حذف مهارت');
};

export const getAiProvidersState = async (): Promise<AiProviderState> => {
    const res = await fetch(`${getExecutiveAiBaseUrl()}/providers`, {
        method: 'GET',
        headers: authHeaders(),
    });
    return parseJsonOrThrow<AiProviderState>(res, 'خطا در دریافت تنظیمات سرویس‌های هوش مصنوعی');
};

export const setActiveAiProviderMode = async (payload: {
    activeMode: AiProviderMode;
    activeProfileId?: string | null;
}): Promise<AiProviderState> => {
    const res = await fetch(`${getExecutiveAiBaseUrl()}/providers/active`, {
        method: 'PUT',
        headers: authHeaders(),
        body: JSON.stringify(payload),
    });
    return parseJsonOrThrow<AiProviderState>(res, 'خطا در تغییر سرویس هوش مصنوعی فعال');
};

export const createAiProvider = async (
    payload: SaveAiProviderPayload
): Promise<{ profile: AiProviderProfile; state: AiProviderState }> => {
    const res = await fetch(`${getExecutiveAiBaseUrl()}/providers`, {
        method: 'POST',
        headers: authHeaders(),
        body: JSON.stringify(payload),
    });
    return parseJsonOrThrow(res, 'خطا در ذخیره پروفایل هوش مصنوعی');
};

export const updateAiProvider = async (
    id: string,
    payload: SaveAiProviderPayload
): Promise<{ profile: AiProviderProfile; state: AiProviderState }> => {
    const res = await fetch(`${getExecutiveAiBaseUrl()}/providers/${encodeURIComponent(id)}`, {
        method: 'PUT',
        headers: authHeaders(),
        body: JSON.stringify(payload),
    });
    return parseJsonOrThrow(res, 'خطا در بروزرسانی پروفایل هوش مصنوعی');
};

export const deleteAiProvider = async (id: string): Promise<{ success: boolean; state: AiProviderState }> => {
    const res = await fetch(`${getExecutiveAiBaseUrl()}/providers/${encodeURIComponent(id)}`, {
        method: 'DELETE',
        headers: authHeaders(),
    });
    return parseJsonOrThrow(res, 'خطا در حذف پروفایل هوش مصنوعی');
};

export const testAiProviderConnection = async (
    payload: Partial<SaveAiProviderPayload> & { profileId?: string }
): Promise<TestAiProviderResponse> => {
    const res = await fetch(`${getExecutiveAiBaseUrl()}/providers/test`, {
        method: 'POST',
        headers: authHeaders(),
        body: JSON.stringify(payload),
    });
    return parseJsonOrThrow<TestAiProviderResponse>(res, 'خطا در تست اتصال سرویس هوش مصنوعی');
};

export const fetchAiProviderModels = async (
    payload: Partial<SaveAiProviderPayload> & { profileId?: string }
): Promise<FetchAiModelsResponse> => {
    const res = await fetch(`${getExecutiveAiBaseUrl()}/providers/models`, {
        method: 'POST',
        headers: authHeaders(),
        body: JSON.stringify(payload),
    });
    return parseJsonOrThrow<FetchAiModelsResponse>(res, 'خطا در دریافت لیست مدل‌ها');
};

export interface ExecutiveChatSessionSummary {
    id: string;
    username: string;
    sessionTitle: string;
    messages: Array<{ role: string; text: string; createdAt?: string }>;
    toolsCount: number;
    createdAt: string;
    updatedAt: string;
}

export const getExecutiveChatHistory = async (): Promise<{ count: number; sessions: ExecutiveChatSessionSummary[] }> => {
    const res = await fetch(`${getExecutiveAiBaseUrl()}/history`, {
        method: 'GET',
        headers: authHeaders(),
    });
    return parseJsonOrThrow(res, 'خطا در دریافت تاریخچه چت‌های ایجنت');
};

export const saveExecutiveChatHistorySession = async (payload: {
    sessionTitle: string;
    messages: Array<{ role: string; text: string }>;
    toolsCount?: number;
    sessionId?: string;
}): Promise<ExecutiveChatSessionSummary> => {
    const res = await fetch(`${getExecutiveAiBaseUrl()}/history`, {
        method: 'POST',
        headers: authHeaders(),
        body: JSON.stringify(payload),
    });
    return parseJsonOrThrow(res, 'خطا در ذخیره سابقه چت ایجنت');
};

export const deleteExecutiveChatHistorySession = async (id: string): Promise<{ success: boolean }> => {
    const res = await fetch(`${getExecutiveAiBaseUrl()}/history/${encodeURIComponent(id)}`, {
        method: 'DELETE',
        headers: authHeaders(),
    });
    return parseJsonOrThrow(res, 'خطا در حذف سابقه چت ایجنت');
};
