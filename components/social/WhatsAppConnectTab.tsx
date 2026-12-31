import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
    connectWhatsApp,
    detectMediaTypeFromMime,
    fetchWhatsAppStatus,
    fileToDataUrl,
    logoutWhatsApp,
    sendWhatsAppMessage,
    type OmniMediaType,
    type WhatsAppStatus,
} from '../../services/omnichannelClient';
import { Loader2, LogOut, Paperclip, QrCode, RefreshCw, Send, Smartphone, X } from 'lucide-react';

interface WhatsAppConnectTabProps {
    showToast: (msg: string, type: 'success' | 'error') => void;
}

export const WhatsAppConnectTab: React.FC<WhatsAppConnectTabProps> = ({ showToast }) => {
    const [status, setStatus] = useState<WhatsAppStatus | null>(null);
    const [loading, setLoading] = useState(false);
    const [connecting, setConnecting] = useState(false);

    const [toPhone, setToPhone] = useState('');
    const [msgText, setMsgText] = useState('');
    const [attachment, setAttachment] = useState<{ dataUrl: string; filename: string; mediaType: OmniMediaType } | null>(null);
    const [sending, setSending] = useState(false);
    const fileRef = useRef<HTMLInputElement | null>(null);

    const loadStatus = useCallback(async (silent = false) => {
        if (!silent) setLoading(true);
        try {
            const st = await fetchWhatsAppStatus();
            setStatus(st);
        } catch (err) {
            if (!silent) showToast(err instanceof Error ? err.message : 'خطا در دریافت وضعیت واتساپ', 'error');
        } finally {
            if (!silent) setLoading(false);
        }
    }, [showToast]);

    useEffect(() => {
        void loadStatus();
    }, [loadStatus]);

    useEffect(() => {
        if (!status || (status.status !== 'connecting' && status.status !== 'qr')) return;
        const timer = setInterval(() => {
            void loadStatus(true);
        }, 3000);
        return () => clearInterval(timer);
    }, [status, loadStatus]);

    const handleConnect = async () => {
        setConnecting(true);
        try {
            await connectWhatsApp();
            setTimeout(() => void loadStatus(true), 1200);
            showToast('در حال تولید کد QR برای اتصال واتساپ...', 'success');
        } catch (err) {
            showToast(err instanceof Error ? err.message : 'خطا در راه‌اندازی واتساپ', 'error');
        } finally {
            setConnecting(false);
        }
    };

    const handleLogout = async () => {
        try {
            await logoutWhatsApp();
            await loadStatus(true);
            showToast('اتصال واتساپ قطع و نشست پاک شد.', 'success');
        } catch (err) {
            showToast(err instanceof Error ? err.message : 'خطا در خروج از واتساپ', 'error');
        }
    };

    const handleFilePick = async (e: React.ChangeEvent<HTMLInputElement>) => {
        const f = e.target.files?.[0];
        if (!f) return;
        try {
            const dataUrl = await fileToDataUrl(f);
            setAttachment({ dataUrl, filename: f.name, mediaType: detectMediaTypeFromMime(f.type || '') });
        } catch (err) {
            showToast(err instanceof Error ? err.message : 'خطا در خواندن فایل', 'error');
        } finally {
            e.target.value = '';
        }
    };

    const handleSendTest = async (e: React.FormEvent) => {
        e.preventDefault();
        if (!toPhone.trim() || (!msgText.trim() && !attachment)) return;
        setSending(true);
        try {
            await sendWhatsAppMessage({
                to: toPhone.trim(),
                text: msgText.trim(),
                mediaType: attachment?.mediaType || 'text',
                mediaDataUrl: attachment?.dataUrl,
                mediaFilename: attachment?.filename,
            });
            showToast('پیام واتساپ ارسال و در صندوق یکپارچه ذخیره شد.', 'success');
            setMsgText('');
            setAttachment(null);
            void loadStatus(true);
        } catch (err) {
            showToast(err instanceof Error ? err.message : 'خطا در ارسال پیام واتساپ', 'error');
        } finally {
            setSending(false);
        }
    };

    const stateLabel =
        status?.status === 'connected'
            ? 'متصل'
            : status?.status === 'qr'
            ? 'در انتظار اسکن QR'
            : status?.status === 'connecting'
            ? 'در حال اتصال'
            : 'قطع';

    return (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
            {/* Connection & QR Panel */}
            <div className="lg:col-span-6 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl p-5 space-y-5">
                <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2.5">
                        <Smartphone className="w-5 h-5 text-emerald-600" />
                        <div>
                            <h3 className="text-sm font-bold text-slate-800 dark:text-white">
                                اتصال واتساپ اختصاصی کاربر ({status?.username || '—'})
                            </h3>
                            <p className="text-xs text-slate-500">
                                هر کاربر به صورت مستقل واتساپ خود را متصل می‌کند و تمام گفتگوها در دیتابیس ذخیره می‌شوند.
                            </p>
                        </div>
                    </div>
                    <button
                        type="button"
                        onClick={() => loadStatus(false)}
                        disabled={loading}
                        className="p-2 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-700"
                    >
                        <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
                    </button>
                </div>

                <div className="grid grid-cols-3 gap-3 text-center">
                    <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700">
                        <div className="text-[11px] text-slate-500">وضعیت نشست</div>
                        <div className="text-sm font-bold mt-1 text-slate-800 dark:text-white">{stateLabel}</div>
                    </div>
                    <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700">
                        <div className="text-[11px] text-slate-500">شماره متصل</div>
                        <div className="text-xs font-mono font-bold mt-1.5 text-slate-800 dark:text-white">{status?.phoneNumber || '—'}</div>
                    </div>
                    <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700">
                        <div className="text-[11px] text-slate-500">چت‌های همگام‌شده</div>
                        <div className="text-sm font-bold tabular-nums mt-1 text-slate-800 dark:text-white">{status?.syncedChatsCount ?? 0}</div>
                    </div>
                </div>

                {status?.lastError && (
                    <div className="p-3 rounded-lg bg-rose-50 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-800 text-xs text-rose-700 dark:text-rose-300">
                        {status.lastError}
                    </div>
                )}

                {status?.status === 'qr' && status.qrDataUrl ? (
                    <div className="flex flex-col items-center gap-3 p-4 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700">
                        <img src={status.qrDataUrl} alt="WhatsApp QR Code" className="w-60 h-60 rounded-lg bg-white p-2 border border-slate-200" />
                        <p className="text-xs text-slate-600 dark:text-slate-300 text-center">
                            در واتساپ گوشی خود به بخش Linked Devices بروید و این کد QR را اسکن کنید.
                        </p>
                    </div>
                ) : status?.status === 'connected' ? (
                    <div className="p-4 rounded-xl bg-emerald-50 dark:bg-emerald-950/20 border border-emerald-200 dark:border-emerald-800 flex items-center justify-between">
                        <div className="text-xs text-emerald-800 dark:text-emerald-300 font-semibold">
                            واتساپ شما متصل است ({status.pushName || status.phoneNumber}). تمام پیام‌های صوتی، تصویری، ویدئویی و متنی در صندوق یکپارچه همگام می‌شوند.
                        </div>
                        <button
                            type="button"
                            onClick={handleLogout}
                            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-rose-600 text-white text-xs font-bold shrink-0"
                        >
                            <LogOut className="w-3.5 h-3.5" />
                            خروج
                        </button>
                    </div>
                ) : (
                    <button
                        type="button"
                        onClick={handleConnect}
                        disabled={connecting}
                        className="w-full inline-flex items-center justify-center gap-2 py-3 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white text-sm font-bold"
                    >
                        {connecting ? <Loader2 className="w-4 h-4 animate-spin" /> : <QrCode className="w-4 h-4" />}
                        دریافت کد QR و اتصال واتساپ من
                    </button>
                )}
            </div>

            {/* Quick Send Multimedia */}
            <form onSubmit={handleSendTest} className="lg:col-span-6 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl p-5 space-y-4">
                <h3 className="text-sm font-bold text-slate-800 dark:text-white">
                    ارسال سریع پیام و رسانه در واتساپ
                </h3>
                <div>
                    <label className="block text-xs font-semibold mb-1.5 text-slate-700 dark:text-slate-300">شماره موبایل گیرنده</label>
                    <input
                        type="tel"
                        dir="ltr"
                        required
                        value={toPhone}
                        onChange={(e) => setToPhone(e.target.value)}
                        placeholder="09123456789"
                        className="w-full px-3 py-2.5 text-sm font-mono rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900"
                    />
                </div>
                <div>
                    <label className="block text-xs font-semibold mb-1.5 text-slate-700 dark:text-slate-300">متن پیام / کپشن</label>
                    <textarea
                        rows={4}
                        value={msgText}
                        onChange={(e) => setMsgText(e.target.value)}
                        placeholder="متن پیام..."
                        className="w-full px-3 py-2.5 text-sm rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900"
                    />
                </div>
                <div className="flex flex-wrap items-center gap-2">
                    <input ref={fileRef} type="file" accept="image/*,video/*,audio/*,.pdf,.docx,.xlsx" className="hidden" onChange={handleFilePick} />
                    <button
                        type="button"
                        onClick={() => fileRef.current?.click()}
                        className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-600 text-xs font-semibold"
                    >
                        <Paperclip className="w-3.5 h-3.5" />
                        پیوست تصویر / ویدئو / ویس / فایل
                    </button>
                    {attachment && (
                        <span className="inline-flex items-center gap-1 text-xs text-emerald-700 dark:text-emerald-300">
                            {attachment.filename}
                            <button type="button" onClick={() => setAttachment(null)}>
                                <X className="w-3.5 h-3.5 text-rose-500" />
                            </button>
                        </span>
                    )}
                </div>
                <button
                    type="submit"
                    disabled={sending || status?.status !== 'connected'}
                    className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white text-xs font-bold"
                >
                    {sending ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
                    ارسال پیام واتساپ
                </button>
            </form>
        </div>
    );
};
