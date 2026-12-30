import { getApiBaseUrl } from '../utils/runtimeConfig';

export interface PwaNotificationItem {
    id: string;
    channel: string;
    title: string;
    body: string;
    isRead: boolean;
    createdAt: string;
}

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

export const fetchPwaInbox = async (username: string): Promise<PwaNotificationItem[]> => {
    if (!username) return [];
    const base = getApiBaseUrl();
    const res = await fetch(`${base}/pwa/notifications?username=${encodeURIComponent(username)}`, {
        headers: authHeaders(),
    });
    if (!res.ok) return [];
    const data = await res.json();
    return Array.isArray(data) ? data : [];
};

export const markPwaNotificationRead = async (username: string, id?: string, markAll?: boolean): Promise<void> => {
    const base = getApiBaseUrl();
    await fetch(`${base}/pwa/notifications/mark-read`, {
        method: 'POST',
        headers: authHeaders(),
        body: JSON.stringify({ username, id, markAll }),
    });
};

export const requestBrowserNotificationPermission = async (): Promise<boolean> => {
    if (typeof window === 'undefined' || !('Notification' in window)) {
        return false;
    }
    if (Notification.permission === 'granted') {
        return true;
    }
    if (Notification.permission !== 'denied') {
        const perm = await Notification.requestPermission();
        return perm === 'granted';
    }
    return false;
};

export const showDesktopNotification = (title: string, body: string, icon = '/favicon.ico') => {
    if (typeof window === 'undefined' || !('Notification' in window)) return;
    if (Notification.permission === 'granted') {
        try {
            if ('serviceWorker' in navigator && navigator.serviceWorker.controller) {
                navigator.serviceWorker.ready.then((reg) => {
                    reg.showNotification(title, {
                        body,
                        icon,
                        badge: icon,
                        dir: 'rtl',
                        lang: 'fa',
                    } as any);
                }).catch(() => {
                    new Notification(title, { body, icon, dir: 'rtl' });
                });
            } else {
                new Notification(title, { body, icon, dir: 'rtl' });
            }
        } catch {
            // fallback
        }
    }
};
