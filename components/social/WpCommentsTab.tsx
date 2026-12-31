import React, { useCallback, useEffect, useState } from 'react';
import {
    fetchWpComments,
    moderateWpComment,
    replyWpComment,
    syncWpComments,
    type WpCommentItem,
} from '../../services/wordpressClient';
import { formatTehranDateTime } from '../../utils/tehranTime';
import { Check, Loader2, MessageSquare, RefreshCw, Reply, ShieldAlert, Trash2 } from 'lucide-react';

interface WpCommentsTabProps {
    showToast: (msg: string, type: 'success' | 'error') => void;
}

export const WpCommentsTab: React.FC<WpCommentsTabProps> = ({ showToast }) => {
    const [comments, setComments] = useState<WpCommentItem[]>([]);
    const [statusFilter, setStatusFilter] = useState('all');
    const [loading, setLoading] = useState(false);
    const [syncing, setSyncing] = useState(false);
    const [replyingId, setReplyingId] = useState<number | null>(null);
    const [replyText, setReplyText] = useState('');
    const [sendingReply, setSendingReply] = useState(false);

    const load = useCallback(async () => {
        setLoading(true);
        try {
            const list = await fetchWpComments(statusFilter);
            setComments(Array.isArray(list) ? list : []);
        } catch (err) {
            showToast(err instanceof Error ? err.message : 'خطا در دریافت دیدگاه‌ها', 'error');
        } finally {
            setLoading(false);
        }
    }, [statusFilter, showToast]);

    useEffect(() => {
        void load();
    }, [load]);

    const handleSync = async () => {
        setSyncing(true);
        try {
            const res = await syncWpComments();
            showToast(`${res.count} دیدگاه از سایت همگام‌سازی شد.`, 'success');
            await load();
        } catch (err) {
            showToast(err instanceof Error ? err.message : 'خطا در همگام‌سازی دیدگاه‌ها', 'error');
        } finally {
            setSyncing(false);
        }
    };

    const handleModerate = async (id: number, status: 'approve' | 'hold' | 'spam' | 'trash') => {
        try {
            await moderateWpComment(id, status);
            await load();
            showToast('وضعیت دیدگاه در سایت بروزرسانی شد.', 'success');
        } catch (err) {
            showToast(err instanceof Error ? err.message : 'خطا در تغییر وضعیت دیدگاه', 'error');
        }
    };

    const handleReply = async (c: WpCommentItem) => {
        if (!replyText.trim()) return;
        setSendingReply(true);
        try {
            await replyWpComment(c.wp_id, { content: replyText.trim(), postId: c.post_id });
            setReplyingId(null);
            setReplyText('');
            await load();
            showToast('پاسخ شما روی سایت منتشر شد.', 'success');
        } catch (err) {
            showToast(err instanceof Error ? err.message : 'خطا در ارسال پاسخ', 'error');
        } finally {
            setSendingReply(false);
        }
    };

    const statusText = (s: string) => {
        if (s === 'approved' || s === 'approve') return 'تاییدشده';
        if (s === 'spam') return 'اسپم';
        return 'در انتظار بررسی';
    };

    return (
        <div className="bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl overflow-hidden">
            <div className="p-4 border-b border-slate-200 dark:border-slate-700 flex flex-wrap items-center justify-between gap-3">
                <div className="flex flex-wrap items-center gap-2">
                    {[
                        { id: 'all', label: 'همه' },
                        { id: 'hold', label: 'در انتظار' },
                        { id: 'approved', label: 'تاییدشده' },
                        { id: 'spam', label: 'اسپم' },
                    ].map((opt) => (
                        <button
                            key={opt.id}
                            type="button"
                            onClick={() => setStatusFilter(opt.id)}
                            className={`px-3 py-1.5 rounded-lg text-xs font-semibold border ${
                                statusFilter === opt.id
                                    ? 'bg-sky-600 text-white border-sky-600'
                                    : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'
                            }`}
                        >
                            {opt.label}
                        </button>
                    ))}
                </div>
                <button
                    type="button"
                    onClick={handleSync}
                    disabled={syncing}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-sky-600 hover:bg-sky-700 text-white text-xs font-bold"
                >
                    <RefreshCw className={`w-3.5 h-3.5 ${syncing ? 'animate-spin' : ''}`} />
                    همگام‌سازی دیدگاه‌های سایت
                </button>
            </div>

            {loading ? (
                <div className="p-10 text-center text-xs text-slate-400 flex items-center justify-center gap-2">
                    <Loader2 className="w-4 h-4 animate-spin" />
                    در حال بارگذاری...
                </div>
            ) : comments.length === 0 ? (
                <div className="p-10 text-center text-slate-400 text-xs space-y-2">
                    <MessageSquare className="w-8 h-8 mx-auto stroke-[1.5]" />
                    <p>دیدگاهی یافت نشد. روی «همگام‌سازی دیدگاه‌های سایت» کلیک کنید.</p>
                </div>
            ) : (
                <div className="divide-y divide-slate-100 dark:divide-slate-700">
                    {comments.map((c) => (
                        <div key={c.wp_id} className="p-4 space-y-2.5">
                            <div className="flex flex-wrap items-center justify-between gap-2">
                                <div className="flex items-center gap-3 text-xs">
                                    <span className="font-bold text-slate-800 dark:text-white">{c.author_name}</span>
                                    <span className="text-slate-500">{statusText(c.status)}</span>
                                    <span className="text-slate-400 tabular-nums">پست #{c.post_id}</span>
                                </div>
                                <span className="text-[11px] text-slate-400 tabular-nums">
                                    {c.date_created ? formatTehranDateTime(c.date_created) : ''}
                                </span>
                            </div>
                            <p className="text-xs text-slate-700 dark:text-slate-200 leading-6 whitespace-pre-wrap">
                                {c.content_text}
                            </p>
                            <div className="flex flex-wrap items-center gap-2 pt-1">
                                <button
                                    type="button"
                                    onClick={() => handleModerate(c.wp_id, 'approve')}
                                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-emerald-200 dark:border-emerald-800 text-emerald-700 dark:text-emerald-300 text-xs font-semibold hover:bg-emerald-50 dark:hover:bg-emerald-950/30"
                                >
                                    <Check className="w-3.5 h-3.5" /> تایید
                                </button>
                                <button
                                    type="button"
                                    onClick={() => {
                                        setReplyingId(replyingId === c.wp_id ? null : c.wp_id);
                                        setReplyText('');
                                    }}
                                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 text-xs font-semibold hover:bg-slate-50 dark:hover:bg-slate-700"
                                >
                                    <Reply className="w-3.5 h-3.5" /> پاسخ
                                </button>
                                <button
                                    type="button"
                                    onClick={() => handleModerate(c.wp_id, 'spam')}
                                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-amber-200 dark:border-amber-800 text-amber-700 dark:text-amber-300 text-xs font-semibold hover:bg-amber-50 dark:hover:bg-amber-950/30"
                                >
                                    <ShieldAlert className="w-3.5 h-3.5" /> اسپم
                                </button>
                                <button
                                    type="button"
                                    onClick={() => handleModerate(c.wp_id, 'trash')}
                                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-rose-200 dark:border-rose-800 text-rose-600 dark:text-rose-400 text-xs font-semibold hover:bg-rose-50 dark:hover:bg-rose-950/30"
                                >
                                    <Trash2 className="w-3.5 h-3.5" /> حذف
                                </button>
                            </div>
                            {replyingId === c.wp_id && (
                                <div className="flex flex-col sm:flex-row gap-2 pt-2 min-w-0">
                                    <input
                                        type="text"
                                        value={replyText}
                                        onChange={(e) => setReplyText(e.target.value)}
                                        placeholder="پاسخ رسمی به این دیدگاه..."
                                        className="min-w-0 flex-1 w-full min-h-[40px] px-3 py-2 text-xs leading-normal rounded-lg border border-slate-300 dark:border-slate-600 bg-slate-50 dark:bg-slate-900 text-slate-800 dark:text-white"
                                    />
                                    <button
                                        type="button"
                                        disabled={sendingReply}
                                        onClick={() => handleReply(c)}
                                        className="shrink-0 whitespace-nowrap min-h-[40px] px-4 py-2 rounded-lg bg-sky-600 text-white text-xs font-bold disabled:opacity-50"
                                    >
                                        {sendingReply ? 'در حال ارسال...' : 'ارسال پاسخ'}
                                    </button>
                                </div>
                            )}
                        </div>
                    ))}
                </div>
            )}
        </div>
    );
};
