import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
    addOmniChannel,
    deleteOmniChannel,
    detectMediaTypeFromMime,
    fetchBroadcastLogs,
    fetchOmniChannels,
    fileToDataUrl,
    publishToChannels,
    type OmniBroadcastLog,
    type OmniChannelTarget,
    type OmniMediaType,
} from '../../services/omnichannelClient';
import { formatTehranDateTime } from '../../utils/tehranTime';
import { CheckSquare, Loader2, Paperclip, Plus, Radio, Send, Square, Trash2, X } from 'lucide-react';

interface ChannelsBroadcastTabProps {
    showToast: (msg: string, type: 'success' | 'error') => void;
}

export const ChannelsBroadcastTab: React.FC<ChannelsBroadcastTabProps> = ({ showToast }) => {
    const [platform, setPlatform] = useState<'telegram' | 'bale'>('telegram');
    const [channels, setChannels] = useState<OmniChannelTarget[]>([]);
    const [logs, setLogs] = useState<OmniBroadcastLog[]>([]);
    const [loading, setLoading] = useState(false);

    const [newChatId, setNewChatId] = useState('');
    const [newTitle, setNewTitle] = useState('');
    const [newType, setNewType] = useState<'channel' | 'group' | 'supergroup'>('channel');
    const [adding, setAdding] = useState(false);

    const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
    const [mediaType, setMediaType] = useState<OmniMediaType>('text');
    const [postText, setPostText] = useState('');
    const [mediaUrl, setMediaUrl] = useState('');
    const [attachment, setAttachment] = useState<{ dataUrl: string; filename: string } | null>(null);
    const [publishing, setPublishing] = useState(false);
    const fileInputRef = useRef<HTMLInputElement | null>(null);

    const loadAll = useCallback(async () => {
        setLoading(true);
        try {
            const [chs, bl] = await Promise.all([fetchOmniChannels(platform), fetchBroadcastLogs()]);
            setChannels(Array.isArray(chs) ? chs : []);
            setLogs(Array.isArray(bl) ? bl : []);
            setSelectedIds(new Set());
        } catch (err) {
            showToast(err instanceof Error ? err.message : 'خطا در بارگذاری کانال‌ها', 'error');
        } finally {
            setLoading(false);
        }
    }, [platform, showToast]);

    useEffect(() => {
        void loadAll();
    }, [loadAll]);

    const handleAddChannel = async (e: React.FormEvent) => {
        e.preventDefault();
        if (!newChatId.trim()) return;
        setAdding(true);
        try {
            await addOmniChannel({
                platform,
                chatId: newChatId.trim(),
                title: newTitle.trim() || undefined,
                chatType: newType,
            });
            setNewChatId('');
            setNewTitle('');
            await loadAll();
            showToast('کانال/گروه با موفقیت اضافه شد.', 'success');
        } catch (err) {
            showToast(err instanceof Error ? err.message : 'خطا در ثبت کانال', 'error');
        } finally {
            setAdding(false);
        }
    };

    const handleDeleteChannel = async (id: number) => {
        try {
            await deleteOmniChannel(id);
            await loadAll();
            showToast('کانال حذف شد.', 'success');
        } catch (err) {
            showToast(err instanceof Error ? err.message : 'خطا در حذف کانال', 'error');
        }
    };

    const toggleSelect = (chatId: string) => {
        setSelectedIds((prev) => {
            const next = new Set(prev);
            if (next.has(chatId)) next.delete(chatId);
            else next.add(chatId);
            return next;
        });
    };

    const handleFilePick = async (e: React.ChangeEvent<HTMLInputElement>) => {
        const f = e.target.files?.[0];
        if (!f) return;
        try {
            const dataUrl = await fileToDataUrl(f);
            setAttachment({ dataUrl, filename: f.name });
            setMediaType(detectMediaTypeFromMime(f.type || ''));
        } catch (err) {
            showToast(err instanceof Error ? err.message : 'خطا در خواندن فایل', 'error');
        } finally {
            e.target.value = '';
        }
    };

    const handlePublish = async (e: React.FormEvent) => {
        e.preventDefault();
        if (selectedIds.size === 0) {
            showToast('حداقل یک کانال یا گروه مقصد را انتخاب کنید.', 'error');
            return;
        }
        if (!postText.trim() && !mediaUrl.trim() && !attachment) {
            showToast('متن پست یا فایل چندرسانه‌ای الزامی است.', 'error');
            return;
        }
        setPublishing(true);
        try {
            const res = await publishToChannels({
                platform,
                targetChatIds: Array.from(selectedIds),
                text: postText.trim(),
                mediaType,
                mediaUrl: mediaUrl.trim() || undefined,
                mediaDataUrl: attachment?.dataUrl,
                mediaFilename: attachment?.filename,
            });
            if (res.sent > 0) {
                showToast(`محتوا در ${res.sent} کانال/گروه منتشر شد${res.failed ? ` (${res.failed} ناموفق)` : ''}.`, 'success');
                setPostText('');
                setMediaUrl('');
                setAttachment(null);
                setMediaType('text');
            } else {
                const firstErr = res.results.find((r) => !r.ok)?.error;
                showToast(firstErr || 'انتشار ناموفق بود. تنظیمات ربات و دسترسی ادمین در کانال را بررسی کنید.', 'error');
            }
            const bl = await fetchBroadcastLogs();
            setLogs(Array.isArray(bl) ? bl : []);
        } catch (err) {
            showToast(err instanceof Error ? err.message : 'خطا در انتشار پست', 'error');
        } finally {
            setPublishing(false);
        }
    };

    return (
        <div className="space-y-5">
            {/* Platform Switch */}
            <div className="flex items-center gap-2 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl p-2 w-fit">
                <button
                    type="button"
                    onClick={() => setPlatform('telegram')}
                    className={`px-4 py-2 rounded-lg text-xs font-bold transition ${
                        platform === 'telegram' ? 'bg-sky-600 text-white' : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-700'
                    }`}
                >
                    کانال‌ها و گروه‌های تلگرام
                </button>
                <button
                    type="button"
                    onClick={() => setPlatform('bale')}
                    className={`px-4 py-2 rounded-lg text-xs font-bold transition ${
                        platform === 'bale' ? 'bg-emerald-600 text-white' : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-700'
                    }`}
                >
                    کانال‌ها و گروه‌های بله
                </button>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
                {/* Channels List & Add Form */}
                <div className="lg:col-span-5 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl p-4 space-y-4">
                    <h3 className="text-sm font-bold text-slate-800 dark:text-white flex items-center gap-2">
                        <Radio className="w-4 h-4 text-sky-600" />
                        مدیریت کانال‌ها و گروه‌ها ({platform === 'telegram' ? 'تلگرام' : 'بله'})
                    </h3>

                    <form onSubmit={handleAddChannel} className="space-y-2.5 p-3 rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700">
                        <input
                            type="text"
                            dir="ltr"
                            required
                            value={newChatId}
                            onChange={(e) => setNewChatId(e.target.value)}
                            placeholder="@mychannel یا -1001234567890"
                            className="w-full px-3 py-2 text-xs font-mono rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-800"
                        />
                        <div className="grid grid-cols-2 gap-2">
                            <input
                                type="text"
                                value={newTitle}
                                onChange={(e) => setNewTitle(e.target.value)}
                                placeholder="نام نمایشی (اختیاری)"
                                className="px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-800"
                            />
                            <select
                                value={newType}
                                onChange={(e) => setNewType(e.target.value as any)}
                                className="px-2 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-800"
                            >
                                <option value="channel">کانال</option>
                                <option value="group">گروه</option>
                                <option value="supergroup">سوپرگروه</option>
                            </select>
                        </div>
                        <button
                            type="submit"
                            disabled={adding}
                            className="w-full inline-flex items-center justify-center gap-1.5 py-2 rounded-lg bg-slate-800 hover:bg-slate-900 text-white text-xs font-bold"
                        >
                            {adding ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Plus className="w-3.5 h-3.5" />}
                            افزودن کانال / گروه
                        </button>
                    </form>

                    <div className="divide-y divide-slate-100 dark:divide-slate-700 max-h-80 overflow-y-auto">
                        {loading ? (
                            <div className="p-6 text-center text-xs text-slate-400">در حال بارگذاری...</div>
                        ) : channels.length === 0 ? (
                            <div className="p-6 text-center text-xs text-slate-400">
                                هنوز کانال یا گروهی ثبت نشده است. ربات را ادمین کانال کرده و شناسه آن را وارد کنید.
                            </div>
                        ) : (
                            channels.map((ch) => {
                                const checked = selectedIds.has(ch.chat_id);
                                return (
                                    <div key={ch.id} className="flex items-center justify-between py-2.5 gap-2">
                                        <button
                                            type="button"
                                            onClick={() => toggleSelect(ch.chat_id)}
                                            className="flex items-center gap-2.5 text-right flex-1 min-w-0"
                                        >
                                            {checked ? (
                                                <CheckSquare className="w-4 h-4 text-sky-600 shrink-0" />
                                            ) : (
                                                <Square className="w-4 h-4 text-slate-400 shrink-0" />
                                            )}
                                            <div className="min-w-0">
                                                <div className="text-xs font-bold text-slate-800 dark:text-slate-100 truncate">{ch.title}</div>
                                                <div className="text-[11px] text-slate-500 font-mono truncate">{ch.chat_id}</div>
                                            </div>
                                        </button>
                                        <button
                                            type="button"
                                            onClick={() => handleDeleteChannel(ch.id)}
                                            className="p-1.5 text-slate-400 hover:text-rose-600"
                                            title="حذف"
                                        >
                                            <Trash2 className="w-4 h-4" />
                                        </button>
                                    </div>
                                );
                            })
                        )}
                    </div>
                </div>

                {/* Multimedia Composer */}
                <form onSubmit={handlePublish} className="lg:col-span-7 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl p-4 space-y-4">
                    <div className="flex items-center justify-between">
                        <h3 className="text-sm font-bold text-slate-800 dark:text-white">
                            ارسال پست و محتوای چندرسانه‌ای
                        </h3>
                        <span className="text-xs text-slate-500 tabular-nums">
                            {selectedIds.size} مقصد انتخاب‌شده
                        </span>
                    </div>

                    <div className="grid grid-cols-3 sm:grid-cols-6 gap-1.5">
                        {(
                            [
                                { id: 'text', label: 'متن' },
                                { id: 'photo', label: 'تصویر' },
                                { id: 'video', label: 'ویدئو' },
                                { id: 'voice', label: 'ویس' },
                                { id: 'audio', label: 'صوت' },
                                { id: 'document', label: 'فایل' },
                            ] as const
                        ).map((t) => (
                            <button
                                key={t.id}
                                type="button"
                                onClick={() => setMediaType(t.id)}
                                className={`py-2 rounded-lg text-xs font-semibold border transition ${
                                    mediaType === t.id
                                        ? 'bg-sky-600 text-white border-sky-600'
                                        : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'
                                }`}
                            >
                                {t.label}
                            </button>
                        ))}
                    </div>

                    {mediaType !== 'text' && (
                        <div className="space-y-2 p-3 rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700">
                            <div className="flex flex-wrap items-center gap-2">
                                <input
                                    ref={fileInputRef}
                                    type="file"
                                    className="hidden"
                                    onChange={handleFilePick}
                                />
                                <button
                                    type="button"
                                    onClick={() => fileInputRef.current?.click()}
                                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-800 text-xs font-semibold"
                                >
                                    <Paperclip className="w-3.5 h-3.5" />
                                    آپلود فایل از دستگاه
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
                            <input
                                type="url"
                                dir="ltr"
                                value={mediaUrl}
                                onChange={(e) => setMediaUrl(e.target.value)}
                                placeholder="یا آدرس مستقیم فایل (https://...)"
                                className="w-full px-3 py-2 text-xs font-mono rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-800"
                            />
                        </div>
                    )}

                    <textarea
                        rows={6}
                        value={postText}
                        onChange={(e) => setPostText(e.target.value)}
                        placeholder={mediaType === 'text' ? 'متن پست را بنویسید...' : 'کپشن / توضیحات زیر محتوا...'}
                        className="w-full px-3.5 py-3 text-sm rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 text-slate-800 dark:text-white outline-none focus:ring-2 focus:ring-sky-500"
                    />

                    <button
                        type="submit"
                        disabled={publishing}
                        className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg bg-sky-600 hover:bg-sky-700 disabled:opacity-50 text-white text-xs font-bold"
                    >
                        {publishing ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
                        انتشار در کانال‌های انتخاب‌شده
                    </button>
                </form>
            </div>

            {/* Broadcast History */}
            <div className="bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl overflow-hidden">
                <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-700 text-sm font-bold text-slate-800 dark:text-white">
                    سوابق انتشار در کانال‌ها و گروه‌ها
                </div>
                <div className="overflow-x-auto">
                    <table className="w-full text-xs text-right">
                        <thead className="bg-slate-50 dark:bg-slate-900 text-slate-500 dark:text-slate-400">
                            <tr>
                                <th className="p-3 font-semibold">پلتفرم</th>
                                <th className="p-3 font-semibold">نوع محتوا</th>
                                <th className="p-3 font-semibold">متن / کپشن</th>
                                <th className="p-3 font-semibold">تعداد مقصد</th>
                                <th className="p-3 font-semibold">ارسال‌کننده</th>
                                <th className="p-3 font-semibold">زمان</th>
                            </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100 dark:divide-slate-700">
                            {logs.length === 0 ? (
                                <tr>
                                    <td colSpan={6} className="p-6 text-center text-slate-400">هنوز پستی منتشر نشده است.</td>
                                </tr>
                            ) : (
                                logs.map((l) => {
                                    let count = 0;
                                    try {
                                        count = JSON.parse(l.target_chat_ids_json).length;
                                    } catch {}
                                    return (
                                        <tr key={l.id}>
                                            <td className="p-3 font-semibold">{l.platform === 'telegram' ? 'تلگرام' : 'بله'}</td>
                                            <td className="p-3">{l.media_type}</td>
                                            <td className="p-3 max-w-xs truncate">{l.text_content || '—'}</td>
                                            <td className="p-3 tabular-nums">{count}</td>
                                            <td className="p-3">{l.sent_by || '—'}</td>
                                            <td className="p-3 tabular-nums text-slate-500">{formatTehranDateTime(l.created_at)}</td>
                                        </tr>
                                    );
                                })
                            )}
                        </tbody>
                    </table>
                </div>
            </div>
        </div>
    );
};
