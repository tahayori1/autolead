import React, { useMemo, useState } from 'react';
import {
    Calendar,
    FileText,
    Globe,
    Plus,
    Edit2,
    Trash2,
    ExternalLink,
    Save,
    X,
    CheckSquare,
    Clock,
    Share2,
    Eye,
    Users,
} from 'lucide-react';
import type {
    AdCampaign,
    AdChannel,
    PublishedContent,
    WeeklyDigitalReport,
} from '../../types';
import PersianDatePicker from '../PersianDatePicker';
import {
    deletePublishedContent,
    deleteWeeklyDigitalReport,
    savePublishedContent,
    saveWeeklyDigitalReport,
} from '../../utils/marketingStrategyStore';

interface ContentCalendarSectionProps {
    contents: PublishedContent[];
    weeklyReports: WeeklyDigitalReport[];
    channels: AdChannel[];
    campaigns: AdCampaign[];
    carModels: string[];
    authorName: string;
    onDataChanged: () => void;
    showToast: (msg: string, type?: 'success' | 'error' | 'info') => void;
}

const CONTENT_TYPE_LABELS: Record<PublishedContent['contentType'], string> = {
    INSTAGRAM_POST: 'پست اینستاگرام',
    INSTAGRAM_REEL: 'ریلز اینستاگرام',
    INSTAGRAM_STORY: 'استوری اینستاگرام',
    TELEGRAM: 'پست تلگرام',
    BALE: 'پیام‌رسان بله',
    WHATSAPP: 'واتساپ',
    WEBSITE_ARTICLE: 'صفحه / مقاله وب‌سایت',
    DIVAR_AD: 'آگهی دیوار',
    SMS: 'پیامک تبلیغاتی',
    VIDEO: 'ویدیو معرفی خودرو',
    OTHER: 'سایر',
};

const WEEKLY_CHECKLIST_OPTIONS = [
    'به‌روزرسانی قیمت روز خودروها در سایت',
    'انتشار بخشنامه‌ها و شرایط فروش جدید',
    'بروزرسانی موجودی و تصاویر خودروهای نمایشگاه',
    'تغییر بنر و اسلایدر صفحه اصلی وب‌سایت',
    'انتشار پست / ریلز معرفی خودرو در اینستاگرام',
    'بروزرسانی استوری‌های روزانه و پاسخ دایرکت‌ها',
    'بروزرسانی کانال تلگرام و پیام‌رسان بله',
    'بررسی و اصلاح آگهی‌های دیوار و پلتفرم‌ها',
];

export const ContentCalendarSection: React.FC<ContentCalendarSectionProps> = ({
    contents,
    weeklyReports,
    channels,
    campaigns,
    carModels,
    authorName,
    onDataChanged,
    showToast,
}) => {
    const [activeSubTab, setActiveSubTab] = useState<'content' | 'weekly'>('content');

    // Published Content Form
    const [contentFormOpen, setContentFormOpen] = useState(false);
    const [editingContentId, setEditingContentId] = useState<string | null>(null);
    const [contentTitle, setContentTitle] = useState('');
    const [contentType, setContentType] = useState<PublishedContent['contentType']>('INSTAGRAM_REEL');
    const [contentChannelId, setContentChannelId] = useState('');
    const [contentCampaignId, setContentCampaignId] = useState('');
    const [contentCarModel, setContentCarModel] = useState('');
    const [contentPublishDate, setContentPublishDate] = useState('');
    const [contentPublishTime, setContentPublishTime] = useState('12:00');
    const [contentStatus, setContentStatus] = useState<PublishedContent['status']>('PUBLISHED');
    const [contentUrl, setContentUrl] = useState('');
    const [contentSummary, setContentSummary] = useState('');
    const [contentViews, setContentViews] = useState('');
    const [contentLeads, setContentLeads] = useState('');
    const [filterStatus, setFilterStatus] = useState<'ALL' | PublishedContent['status']>('ALL');
    const [filterChannel, setFilterChannel] = useState('ALL');

    // Weekly Digital Report Form
    const [weeklyFormOpen, setWeeklyFormOpen] = useState(false);
    const [editingWeeklyId, setEditingWeeklyId] = useState<string | null>(null);
    const [weekTitle, setWeekTitle] = useState('');
    const [weekStartDate, setWeekStartDate] = useState('');
    const [weekEndDate, setWeekEndDate] = useState('');
    const [websiteUpdated, setWebsiteUpdated] = useState(true);
    const [socialUpdated, setSocialUpdated] = useState(true);
    const [updatedChannels, setUpdatedChannels] = useState<string[]>(['وب‌سایت نمایندگی', 'اینستاگرام']);
    const [updatesChecklist, setUpdatesChecklist] = useState<string[]>([]);
    const [weeklySummary, setWeeklySummary] = useState('');
    const [weeklyLinks, setWeeklyLinks] = useState('');
    const [weeklyDelta, setWeeklyDelta] = useState('');
    const [weeklyNextPlan, setWeeklyNextPlan] = useState('');
    const [weeklyStatus, setWeeklyStatus] = useState<WeeklyDigitalReport['status']>('SUBMITTED');

    const filteredContents = useMemo(() => {
        return contents.filter((c) => {
            if (filterStatus !== 'ALL' && c.status !== filterStatus) return false;
            if (filterChannel !== 'ALL' && c.channelName !== filterChannel) return false;
            return true;
        });
    }, [contents, filterStatus, filterChannel]);

    const resetContentForm = () => {
        setEditingContentId(null);
        setContentFormOpen(false);
        setContentTitle('');
        setContentType('INSTAGRAM_REEL');
        setContentChannelId('');
        setContentCampaignId('');
        setContentCarModel('');
        setContentPublishDate('');
        setContentPublishTime('12:00');
        setContentStatus('PUBLISHED');
        setContentUrl('');
        setContentSummary('');
        setContentViews('');
        setContentLeads('');
    };

    const handleSaveContent = (e: React.FormEvent) => {
        e.preventDefault();
        if (!contentTitle.trim() || !contentPublishDate.trim()) {
            showToast('لطفاً عنوان محتوا و تاریخ انتشار را وارد کنید.', 'error');
            return;
        }
        const selectedChannel = channels.find((c) => c.id === contentChannelId) || channels[0];
        const selectedCamp = campaigns.find((c) => String(c.id) === contentCampaignId);
        const now = new Date().toISOString();
        const existing = editingContentId ? contents.find((c) => c.id === editingContentId) : null;
        const payload: PublishedContent = {
            id: editingContentId || `cnt_${Date.now()}`,
            title: contentTitle.trim(),
            contentType,
            channelId: selectedChannel?.id,
            channelName: selectedChannel?.name || 'سایر',
            campaignId: selectedCamp?.id,
            campaignTitle: selectedCamp?.title,
            carModel: contentCarModel.trim() || undefined,
            publishDate: contentPublishDate.trim(),
            publishTime: contentPublishTime.trim() || undefined,
            status: contentStatus,
            contentUrl: contentUrl.trim() || undefined,
            summary: contentSummary.trim() || undefined,
            viewsCount: contentViews ? Number(contentViews) : undefined,
            leadsCount: contentLeads ? Number(contentLeads) : undefined,
            author: existing?.author || authorName,
            createdAt: existing?.createdAt || now,
            updatedAt: now,
        };
        savePublishedContent(payload);
        onDataChanged();
        resetContentForm();
        showToast('محتوای منتشرشده با تاریخ انتشار ثبت شد.', 'success');
    };

    const openEditContent = (c: PublishedContent) => {
        setEditingContentId(c.id);
        setContentTitle(c.title);
        setContentType(c.contentType);
        setContentChannelId(c.channelId || '');
        setContentCampaignId(c.campaignId ? String(c.campaignId) : '');
        setContentCarModel(c.carModel || '');
        setContentPublishDate(c.publishDate);
        setContentPublishTime(c.publishTime || '12:00');
        setContentStatus(c.status);
        setContentUrl(c.contentUrl || '');
        setContentSummary(c.summary || '');
        setContentViews(c.viewsCount !== undefined ? String(c.viewsCount) : '');
        setContentLeads(c.leadsCount !== undefined ? String(c.leadsCount) : '');
        setContentFormOpen(true);
    };

    const resetWeeklyForm = () => {
        setEditingWeeklyId(null);
        setWeeklyFormOpen(false);
        setWeekTitle('');
        setWeekStartDate('');
        setWeekEndDate('');
        setWebsiteUpdated(true);
        setSocialUpdated(true);
        setUpdatedChannels(['وب‌سایت نمایندگی', 'اینستاگرام']);
        setUpdatesChecklist([]);
        setWeeklySummary('');
        setWeeklyLinks('');
        setWeeklyDelta('');
        setWeeklyNextPlan('');
        setWeeklyStatus('SUBMITTED');
    };

    const handleSaveWeekly = (e: React.FormEvent) => {
        e.preventDefault();
        if (!weekTitle.trim() || !weeklySummary.trim()) {
            showToast('لطفاً عنوان هفته و شرح اقدامات انجام‌شده را وارد کنید.', 'error');
            return;
        }
        const now = new Date().toISOString();
        const existing = editingWeeklyId ? weeklyReports.find((r) => r.id === editingWeeklyId) : null;
        const payload: WeeklyDigitalReport = {
            id: editingWeeklyId || `wk_${Date.now()}`,
            weekTitle: weekTitle.trim(),
            weekStartDate: weekStartDate.trim(),
            weekEndDate: weekEndDate.trim(),
            updatedChannels,
            websiteUpdated,
            socialUpdated,
            updatesChecklist,
            summary: weeklySummary.trim(),
            publishedLinks: weeklyLinks.trim() || undefined,
            trafficOrFollowerDelta: weeklyDelta.trim() || undefined,
            nextWeekPlan: weeklyNextPlan.trim() || undefined,
            status: weeklyStatus,
            author: existing?.author || authorName,
            createdAt: existing?.createdAt || now,
            updatedAt: now,
        };
        saveWeeklyDigitalReport(payload);
        onDataChanged();
        resetWeeklyForm();
        showToast('گزارش به‌روزرسانی هفتگی با موفقیت ثبت شد.', 'success');
    };

    const openEditWeekly = (r: WeeklyDigitalReport) => {
        setEditingWeeklyId(r.id);
        setWeekTitle(r.weekTitle);
        setWeekStartDate(r.weekStartDate);
        setWeekEndDate(r.weekEndDate);
        setWebsiteUpdated(r.websiteUpdated);
        setSocialUpdated(r.socialUpdated);
        setUpdatedChannels(r.updatedChannels || []);
        setUpdatesChecklist(r.updatesChecklist || []);
        setWeeklySummary(r.summary);
        setWeeklyLinks(r.publishedLinks || '');
        setWeeklyDelta(r.trafficOrFollowerDelta || '');
        setWeeklyNextPlan(r.nextWeekPlan || '');
        setWeeklyStatus(r.status);
        setWeeklyFormOpen(true);
    };

    return (
        <div className="space-y-6">
            <div className="flex flex-wrap items-center justify-between gap-3 bg-white dark:bg-slate-800 p-3 rounded-2xl border border-slate-200 dark:border-slate-700">
                <div className="flex flex-wrap gap-2">
                    <button
                        type="button"
                        onClick={() => setActiveSubTab('content')}
                        className={`px-4 py-2 rounded-xl text-xs font-bold flex items-center gap-2 transition cursor-pointer ${
                            activeSubTab === 'content'
                                ? 'bg-sky-600 text-white shadow-sm'
                                : 'bg-slate-100 dark:bg-slate-700 text-slate-600 dark:text-slate-300'
                        }`}
                    >
                        <Share2 className="w-4 h-4" />
                        <span>محتوای منتشرشده و تاریخ انتشار ({contents.length.toLocaleString('fa-IR')})</span>
                    </button>
                    <button
                        type="button"
                        onClick={() => setActiveSubTab('weekly')}
                        className={`px-4 py-2 rounded-xl text-xs font-bold flex items-center gap-2 transition cursor-pointer ${
                            activeSubTab === 'weekly'
                                ? 'bg-teal-600 text-white shadow-sm'
                                : 'bg-slate-100 dark:bg-slate-700 text-slate-600 dark:text-slate-300'
                        }`}
                    >
                        <Globe className="w-4 h-4" />
                        <span>گزارش هفتگی وب‌سایت و شبکه اجتماعی ({weeklyReports.length.toLocaleString('fa-IR')})</span>
                    </button>
                </div>

                <button
                    type="button"
                    onClick={() => {
                        if (activeSubTab === 'content') {
                            resetContentForm();
                            setContentFormOpen(true);
                        } else {
                            resetWeeklyForm();
                            setWeeklyFormOpen(true);
                        }
                    }}
                    className="px-4 py-2 rounded-xl text-xs font-black bg-sky-600 hover:bg-sky-700 text-white flex items-center gap-1.5 shadow-sm transition cursor-pointer"
                >
                    <Plus className="w-4 h-4" />
                    <span>
                        {activeSubTab === 'content'
                            ? 'ثبت محتوای جدید'
                            : 'ثبت گزارش به‌روزرسانی هفتگی'}
                    </span>
                </button>
            </div>

            {activeSubTab === 'content' && (
                <div className="space-y-4">
                    {contentFormOpen && (
                        <form onSubmit={handleSaveContent} className="bg-white dark:bg-slate-800 p-5 rounded-2xl border border-sky-200 dark:border-sky-800 space-y-4 shadow-sm">
                            <div className="flex items-center justify-between">
                                <h4 className="font-black text-slate-800 dark:text-white text-sm">
                                    {editingContentId ? 'ویرایش محتوای منتشرشده' : 'ثبت محتوای منتشرشده و تاریخ انتشار'}
                                </h4>
                                <button type="button" onClick={resetContentForm} className="text-slate-400 hover:text-slate-600"><X className="w-5 h-5" /></button>
                            </div>
                            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                                <div className="sm:col-span-2">
                                    <label className="block text-xs font-bold text-slate-600 dark:text-slate-300 mb-1">عنوان محتوا / پست *</label>
                                    <input value={contentTitle} onChange={(e) => setContentTitle(e.target.value)} placeholder="مثلاً ریلز معرفی امکانات ایمنی اکستریم VX" className="w-full px-3 py-2 text-xs rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 dark:text-white" required />
                                </div>
                                <div>
                                    <label className="block text-xs font-bold text-slate-600 dark:text-slate-300 mb-1">نوع محتوا</label>
                                    <select value={contentType} onChange={(e) => setContentType(e.target.value as any)} className="w-full px-3 py-2 text-xs rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 dark:text-white">
                                        {Object.entries(CONTENT_TYPE_LABELS).map(([k, v]) => (
                                            <option key={k} value={k}>{v}</option>
                                        ))}
                                    </select>
                                </div>
                                <div>
                                    <label className="block text-xs font-bold text-slate-600 dark:text-slate-300 mb-1">کانال انتشار</label>
                                    <select value={contentChannelId} onChange={(e) => setContentChannelId(e.target.value)} className="w-full px-3 py-2 text-xs rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 dark:text-white">
                                        <option value="">انتخاب کانال...</option>
                                        {channels.map((ch) => (
                                            <option key={ch.id} value={ch.id}>{ch.name}</option>
                                        ))}
                                    </select>
                                </div>
                                <div>
                                    <label className="block text-xs font-bold text-slate-600 dark:text-slate-300 mb-1">تاریخ انتشار *</label>
                                    <PersianDatePicker
                                        value={contentPublishDate}
                                        onChange={(d) => setContentPublishDate(d)}
                                        placeholder="انتخاب تاریخ انتشار..."
                                    />
                                </div>
                                <div>
                                    <label className="block text-xs font-bold text-slate-600 dark:text-slate-300 mb-1">ساعت انتشار</label>
                                    <input type="time" value={contentPublishTime} onChange={(e) => setContentPublishTime(e.target.value)} className="w-full px-3 py-2 text-xs rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 dark:text-white" />
                                </div>
                                <div>
                                    <label className="block text-xs font-bold text-slate-600 dark:text-slate-300 mb-1">وضعیت انتشار</label>
                                    <select value={contentStatus} onChange={(e) => setContentStatus(e.target.value as any)} className="w-full px-3 py-2 text-xs rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 dark:text-white">
                                        <option value="PUBLISHED">منتشرشده</option>
                                        <option value="SCHEDULED">زمان‌بندی‌شده</option>
                                        <option value="ARCHIVED">بایگانی</option>
                                    </select>
                                </div>
                                <div>
                                    <label className="block text-xs font-bold text-slate-600 dark:text-slate-300 mb-1">خودرو معرفی‌شده</label>
                                    <input list="content-car-models" value={contentCarModel} onChange={(e) => setContentCarModel(e.target.value)} placeholder="اختیاری" className="w-full px-3 py-2 text-xs rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 dark:text-white" />
                                    <datalist id="content-car-models">{carModels.map((m) => <option key={m} value={m} />)}</datalist>
                                </div>
                                <div>
                                    <label className="block text-xs font-bold text-slate-600 dark:text-slate-300 mb-1">کمپین مرتبط (اختیاری)</label>
                                    <select value={contentCampaignId} onChange={(e) => setContentCampaignId(e.target.value)} className="w-full px-3 py-2 text-xs rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 dark:text-white">
                                        <option value="">بدون اتصال</option>
                                        {campaigns.map((camp) => (
                                            <option key={camp.id} value={String(camp.id)}>{camp.title}</option>
                                        ))}
                                    </select>
                                </div>
                                <div>
                                    <label className="block text-xs font-bold text-slate-600 dark:text-slate-300 mb-1">لینک محتوا (URL)</label>
                                    <input value={contentUrl} onChange={(e) => setContentUrl(e.target.value)} placeholder="https://..." className="w-full px-3 py-2 text-xs rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 dark:text-white" dir="ltr" />
                                </div>
                                <div>
                                    <label className="block text-xs font-bold text-slate-600 dark:text-slate-300 mb-1">تعداد بازدید (اختیاری)</label>
                                    <input type="number" value={contentViews} onChange={(e) => setContentViews(e.target.value)} className="w-full px-3 py-2 text-xs rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 dark:text-white" />
                                </div>
                                <div>
                                    <label className="block text-xs font-bold text-slate-600 dark:text-slate-300 mb-1">سرنخ ثبت‌شده از این محتوا</label>
                                    <input type="number" value={contentLeads} onChange={(e) => setContentLeads(e.target.value)} className="w-full px-3 py-2 text-xs rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 dark:text-white" />
                                </div>
                            </div>
                            <div>
                                <label className="block text-xs font-bold text-slate-600 dark:text-slate-300 mb-1">خلاصه / کپشن محتوا</label>
                                <textarea rows={2} value={contentSummary} onChange={(e) => setContentSummary(e.target.value)} placeholder="محور پیام و نکات کلیدی محتوا..." className="w-full px-3 py-2 text-xs rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 dark:text-white" />
                            </div>
                            <div className="flex justify-end gap-2">
                                <button type="button" onClick={resetContentForm} className="px-4 py-2 rounded-xl text-xs font-bold bg-slate-100 dark:bg-slate-700 text-slate-600 dark:text-slate-200">انصراف</button>
                                <button type="submit" className="px-5 py-2 rounded-xl text-xs font-black bg-sky-600 hover:bg-sky-700 text-white flex items-center gap-1.5">
                                    <Save className="w-4 h-4" />
                                    <span>ذخیره محتوا</span>
                                </button>
                            </div>
                        </form>
                    )}

                    {/* Filters */}
                    <div className="flex flex-wrap items-center gap-2">
                        <select value={filterStatus} onChange={(e) => setFilterStatus(e.target.value as any)} className="px-3 py-1.5 rounded-xl text-xs font-bold border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 dark:text-white">
                            <option value="ALL">همه وضعیت‌ها</option>
                            <option value="PUBLISHED">منتشرشده</option>
                            <option value="SCHEDULED">زمان‌بندی‌شده</option>
                            <option value="ARCHIVED">بایگانی</option>
                        </select>
                        <select value={filterChannel} onChange={(e) => setFilterChannel(e.target.value)} className="px-3 py-1.5 rounded-xl text-xs font-bold border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 dark:text-white">
                            <option value="ALL">همه کانال‌ها</option>
                            {channels.map((ch) => <option key={ch.id} value={ch.name}>{ch.name}</option>)}
                        </select>
                    </div>

                    {filteredContents.length === 0 ? (
                        <div className="bg-white dark:bg-slate-800 p-10 rounded-2xl border border-dashed border-slate-300 dark:border-slate-700 text-center">
                            <FileText className="w-10 h-10 text-slate-300 mx-auto mb-2" />
                            <p className="text-sm font-bold text-slate-600 dark:text-slate-300">هنوز محتوای منتشرشده‌ای ثبت نشده است.</p>
                            <p className="text-xs text-slate-400 mt-1">پست‌ها، ریلزها، مقالات سایت و پیامک‌های معرفی محصول را همراه با تاریخ انتشار ثبت کنید.</p>
                        </div>
                    ) : (
                        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                            {filteredContents.map((c) => (
                                <div key={c.id} className="bg-white dark:bg-slate-800 p-4 rounded-2xl border border-slate-200 dark:border-slate-700 space-y-2.5 shadow-xs">
                                    <div className="flex items-start justify-between gap-2">
                                        <div>
                                            <div className="flex flex-wrap gap-1.5">
                                                <span className="px-2 py-0.5 rounded-lg text-[10px] font-bold bg-sky-50 text-sky-700 border border-sky-200">
                                                    {CONTENT_TYPE_LABELS[c.contentType]}
                                                </span>
                                                <span className={`px-2 py-0.5 rounded-lg text-[10px] font-bold ${
                                                    c.status === 'PUBLISHED'
                                                        ? 'bg-emerald-50 text-emerald-700'
                                                        : c.status === 'SCHEDULED'
                                                        ? 'bg-amber-50 text-amber-700'
                                                        : 'bg-slate-100 text-slate-600'
                                                }`}>
                                                    {c.status === 'PUBLISHED' ? 'منتشرشده' : c.status === 'SCHEDULED' ? 'زمان‌بندی' : 'بایگانی'}
                                                </span>
                                            </div>
                                            <h5 className="font-black text-slate-800 dark:text-white text-sm mt-1.5">{c.title}</h5>
                                        </div>
                                        <div className="flex items-center gap-1">
                                            <button type="button" onClick={() => openEditContent(c)} className="p-1 text-slate-400 hover:text-sky-600"><Edit2 className="w-3.5 h-3.5" /></button>
                                            <button type="button" onClick={() => { deletePublishedContent(c.id); onDataChanged(); showToast('محتوا حذف شد.', 'info'); }} className="p-1 text-slate-400 hover:text-rose-600"><Trash2 className="w-3.5 h-3.5" /></button>
                                        </div>
                                    </div>
                                    <div className="flex flex-wrap items-center gap-3 text-[11px] text-slate-500 dark:text-slate-400">
                                        <span className="flex items-center gap-1 font-bold text-slate-700 dark:text-slate-200">
                                            <Calendar className="w-3.5 h-3.5 text-sky-600" />
                                            {c.publishDate}
                                        </span>
                                        {c.publishTime && (
                                            <span className="flex items-center gap-1">
                                                <Clock className="w-3.5 h-3.5" />
                                                {c.publishTime}
                                            </span>
                                        )}
                                        <span className="px-2 py-0.5 rounded-md bg-slate-100 dark:bg-slate-700 text-slate-700 dark:text-slate-200 font-bold">
                                            {c.channelName}
                                        </span>
                                    </div>
                                    {(c.carModel || c.campaignTitle) && (
                                        <div className="text-[11px] text-slate-500 flex flex-wrap gap-2">
                                            {c.carModel && <span>خودرو: <b className="text-slate-700 dark:text-slate-200">{c.carModel}</b></span>}
                                            {c.campaignTitle && <span>کمپین: <b className="text-indigo-600">{c.campaignTitle}</b></span>}
                                        </div>
                                    )}
                                    {c.summary && <p className="text-xs text-slate-600 dark:text-slate-400 line-clamp-2">{c.summary}</p>}
                                    <div className="flex items-center justify-between pt-2 border-t border-slate-100 dark:border-slate-700 text-[11px]">
                                        <div className="flex items-center gap-3 text-slate-500">
                                            {c.viewsCount !== undefined && (
                                                <span className="flex items-center gap-1"><Eye className="w-3.5 h-3.5" />{c.viewsCount.toLocaleString('fa-IR')}</span>
                                            )}
                                            {c.leadsCount !== undefined && (
                                                <span className="flex items-center gap-1 text-emerald-600 font-bold"><Users className="w-3.5 h-3.5" />{c.leadsCount.toLocaleString('fa-IR')} سرنخ</span>
                                            )}
                                        </div>
                                        {c.contentUrl && (
                                            <a href={c.contentUrl} target="_blank" rel="noreferrer" className="text-sky-600 hover:underline flex items-center gap-1 font-bold">
                                                <span>مشاهده</span>
                                                <ExternalLink className="w-3 h-3" />
                                            </a>
                                        )}
                                    </div>
                                </div>
                            ))}
                        </div>
                    )}
                </div>
            )}

            {activeSubTab === 'weekly' && (
                <div className="space-y-4">
                    {weeklyFormOpen && (
                        <form onSubmit={handleSaveWeekly} className="bg-white dark:bg-slate-800 p-5 rounded-2xl border border-teal-200 dark:border-teal-800 space-y-4 shadow-sm">
                            <div className="flex items-center justify-between">
                                <h4 className="font-black text-slate-800 dark:text-white text-sm">
                                    {editingWeeklyId ? 'ویرایش گزارش به‌روزرسانی هفتگی' : 'ثبت گزارش به‌روزرسانی هفتگی وب‌سایت و شبکه اجتماعی'}
                                </h4>
                                <button type="button" onClick={resetWeeklyForm} className="text-slate-400 hover:text-slate-600"><X className="w-5 h-5" /></button>
                            </div>
                            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                                <div className="sm:col-span-2">
                                    <label className="block text-xs font-bold text-slate-600 dark:text-slate-300 mb-1">عنوان هفته گزارش *</label>
                                    <input value={weekTitle} onChange={(e) => setWeekTitle(e.target.value)} placeholder="مثلاً گزارش هفته چهارم مهر ۱۴۰۵" className="w-full px-3 py-2 text-xs rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 dark:text-white" required />
                                </div>
                                <div>
                                    <label className="block text-xs font-bold text-slate-600 dark:text-slate-300 mb-1">از تاریخ</label>
                                    <PersianDatePicker value={weekStartDate} onChange={setWeekStartDate} placeholder="شروع هفته..." />
                                </div>
                                <div>
                                    <label className="block text-xs font-bold text-slate-600 dark:text-slate-300 mb-1">تا تاریخ</label>
                                    <PersianDatePicker value={weekEndDate} onChange={setWeekEndDate} placeholder="پایان هفته..." />
                                </div>
                            </div>

                            <div className="flex flex-wrap gap-4">
                                <label className="flex items-center gap-2 text-xs font-bold text-slate-700 dark:text-slate-200 cursor-pointer">
                                    <input type="checkbox" checked={websiteUpdated} onChange={(e) => setWebsiteUpdated(e.target.checked)} className="rounded text-teal-600" />
                                    <span>وب‌سایت نمایندگی در این هفته به‌روزرسانی شد</span>
                                </label>
                                <label className="flex items-center gap-2 text-xs font-bold text-slate-700 dark:text-slate-200 cursor-pointer">
                                    <input type="checkbox" checked={socialUpdated} onChange={(e) => setSocialUpdated(e.target.checked)} className="rounded text-teal-600" />
                                    <span>شبکه‌های اجتماعی نمایندگی در این هفته به‌روزرسانی شد</span>
                                </label>
                            </div>

                            <div>
                                <label className="block text-xs font-bold text-slate-600 dark:text-slate-300 mb-1.5">چک‌لیست اقدامات انجام‌شده</label>
                                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                                    {WEEKLY_CHECKLIST_OPTIONS.map((item) => {
                                        const checked = updatesChecklist.includes(item);
                                        return (
                                            <label key={item} className={`flex items-center gap-2 p-2 rounded-xl border text-xs cursor-pointer transition ${
                                                checked
                                                    ? 'bg-teal-50 dark:bg-teal-950/40 border-teal-300 text-teal-800 dark:text-teal-200 font-bold'
                                                    : 'bg-slate-50 dark:bg-slate-900/50 border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'
                                            }`}>
                                                <input
                                                    type="checkbox"
                                                    checked={checked}
                                                    onChange={() =>
                                                        setUpdatesChecklist((prev) =>
                                                            checked ? prev.filter((x) => x !== item) : [...prev, item]
                                                        )
                                                    }
                                                />
                                                <span>{item}</span>
                                            </label>
                                        );
                                    })}
                                </div>
                            </div>

                            <div>
                                <label className="block text-xs font-bold text-slate-600 dark:text-slate-300 mb-1">کانال‌های به‌روزرسانی‌شده</label>
                                <div className="flex flex-wrap gap-2">
                                    {Array.from(new Set(['وب‌سایت نمایندگی', ...channels.map((c) => c.name)])).map((chName) => {
                                        const selected = updatedChannels.includes(chName);
                                        return (
                                            <button
                                                key={chName}
                                                type="button"
                                                onClick={() =>
                                                    setUpdatedChannels((prev) =>
                                                        selected ? prev.filter((x) => x !== chName) : [...prev, chName]
                                                    )
                                                }
                                                className={`px-3 py-1 rounded-full text-xs font-bold border ${
                                                    selected
                                                        ? 'bg-teal-600 text-white border-teal-600'
                                                        : 'bg-slate-50 dark:bg-slate-900 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700'
                                                }`}
                                            >
                                                {chName}
                                            </button>
                                        );
                                    })}
                                </div>
                            </div>

                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                                <div className="sm:col-span-2">
                                    <label className="block text-xs font-bold text-slate-600 dark:text-slate-300 mb-1">شرح جزئیات به‌روزرسانی‌های انجام‌شده *</label>
                                    <textarea rows={3} value={weeklySummary} onChange={(e) => setWeeklySummary(e.target.value)} placeholder="تغییرات قیمت‌ها، بخشنامه‌های جدید، صفحات خودروهای اضافه شده و پست‌های منتشرشده..." className="w-full px-3 py-2 text-xs rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 dark:text-white" required />
                                </div>
                                <div>
                                    <label className="block text-xs font-bold text-slate-600 dark:text-slate-300 mb-1">لینک صفحات / پست‌های شاخص</label>
                                    <input value={weeklyLinks} onChange={(e) => setWeeklyLinks(e.target.value)} placeholder="https://..." className="w-full px-3 py-2 text-xs rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 dark:text-white" dir="ltr" />
                                </div>
                                <div>
                                    <label className="block text-xs font-bold text-slate-600 dark:text-slate-300 mb-1">تغییر بازدید / فالوور / تعامل</label>
                                    <input value={weeklyDelta} onChange={(e) => setWeeklyDelta(e.target.value)} placeholder="مثلاً +۴۲۰ بازدید سایت و +۱۸۰ فالوور" className="w-full px-3 py-2 text-xs rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 dark:text-white" />
                                </div>
                                <div>
                                    <label className="block text-xs font-bold text-slate-600 dark:text-slate-300 mb-1">برنامه هفته آینده</label>
                                    <input value={weeklyNextPlan} onChange={(e) => setWeeklyNextPlan(e.target.value)} placeholder="محتواها یا به‌روزرسانی‌های پیش رو..." className="w-full px-3 py-2 text-xs rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 dark:text-white" />
                                </div>
                                <div>
                                    <label className="block text-xs font-bold text-slate-600 dark:text-slate-300 mb-1">وضعیت تایید گزارش</label>
                                    <select value={weeklyStatus} onChange={(e) => setWeeklyStatus(e.target.value as any)} className="w-full px-3 py-2 text-xs rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 dark:text-white">
                                        <option value="SUBMITTED">ارسال‌شده جهت بررسی</option>
                                        <option value="DRAFT">پیش‌نویس</option>
                                        <option value="REVIEWED">تایید مدیریت</option>
                                    </select>
                                </div>
                            </div>

                            <div className="flex justify-end gap-2">
                                <button type="button" onClick={resetWeeklyForm} className="px-4 py-2 rounded-xl text-xs font-bold bg-slate-100 dark:bg-slate-700 text-slate-600 dark:text-slate-200">انصراف</button>
                                <button type="submit" className="px-5 py-2 rounded-xl text-xs font-black bg-teal-600 hover:bg-teal-700 text-white flex items-center gap-1.5">
                                    <Save className="w-4 h-4" />
                                    <span>ثبت گزارش هفتگی</span>
                                </button>
                            </div>
                        </form>
                    )}

                    {weeklyReports.length === 0 ? (
                        <div className="bg-white dark:bg-slate-800 p-10 rounded-2xl border border-dashed border-slate-300 dark:border-slate-700 text-center">
                            <Globe className="w-10 h-10 text-slate-300 mx-auto mb-2" />
                            <p className="text-sm font-bold text-slate-600 dark:text-slate-300">هنوز گزارش به‌روزرسانی هفتگی ثبت نشده است.</p>
                            <p className="text-xs text-slate-400 mt-1">گزارش‌های هفتگی بروزرسانی وب‌سایت، قیمت‌ها، بخشنامه‌ها و شبکه‌های اجتماعی را در این بخش ثبت کنید.</p>
                        </div>
                    ) : (
                        <div className="space-y-3">
                            {weeklyReports.map((r) => (
                                <div key={r.id} className="bg-white dark:bg-slate-800 p-5 rounded-2xl border border-slate-200 dark:border-slate-700 space-y-3 shadow-xs">
                                    <div className="flex flex-wrap items-start justify-between gap-2">
                                        <div>
                                            <div className="flex flex-wrap items-center gap-2">
                                                <span className={`px-2.5 py-0.5 rounded-full text-[10px] font-black ${
                                                    r.status === 'REVIEWED'
                                                        ? 'bg-emerald-100 text-emerald-700'
                                                        : r.status === 'SUBMITTED'
                                                        ? 'bg-sky-100 text-sky-700'
                                                        : 'bg-amber-100 text-amber-700'
                                                }`}>
                                                    {r.status === 'REVIEWED' ? 'تاییدشده' : r.status === 'SUBMITTED' ? 'ثبت‌شده' : 'پیش‌نویس'}
                                                </span>
                                                {(r.weekStartDate || r.weekEndDate) && (
                                                    <span className="text-xs font-bold text-slate-500">
                                                        {r.weekStartDate || '—'} تا {r.weekEndDate || '—'}
                                                    </span>
                                                )}
                                                <span className="text-[11px] text-slate-400">ثبت‌کننده: {r.author}</span>
                                            </div>
                                            <h5 className="font-black text-slate-800 dark:text-white text-sm mt-1">{r.weekTitle}</h5>
                                        </div>
                                        <div className="flex items-center gap-1">
                                            <button type="button" onClick={() => openEditWeekly(r)} className="p-1.5 rounded-lg text-slate-400 hover:text-teal-600"><Edit2 className="w-4 h-4" /></button>
                                            <button type="button" onClick={() => { deleteWeeklyDigitalReport(r.id); onDataChanged(); showToast('گزارش هفتگی حذف شد.', 'info'); }} className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600"><Trash2 className="w-4 h-4" /></button>
                                        </div>
                                    </div>

                                    <div className="flex flex-wrap gap-2">
                                        {r.websiteUpdated && (
                                            <span className="px-2.5 py-1 rounded-xl text-[11px] font-bold bg-teal-50 text-teal-700 border border-teal-200">✓ وب‌سایت بروزرسانی شد</span>
                                        )}
                                        {r.socialUpdated && (
                                            <span className="px-2.5 py-1 rounded-xl text-[11px] font-bold bg-indigo-50 text-indigo-700 border border-indigo-200">✓ شبکه اجتماعی بروزرسانی شد</span>
                                        )}
                                        {r.updatedChannels.map((ch) => (
                                            <span key={ch} className="px-2 py-1 rounded-xl text-[11px] font-bold bg-slate-100 dark:bg-slate-700 text-slate-700 dark:text-slate-200">{ch}</span>
                                        ))}
                                    </div>

                                    {r.updatesChecklist.length > 0 && (
                                        <div className="flex flex-wrap gap-1.5">
                                            {r.updatesChecklist.map((chk) => (
                                                <span key={chk} className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg text-[11px] bg-emerald-50/70 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 border border-emerald-200/70">
                                                    <CheckSquare className="w-3 h-3" />
                                                    {chk}
                                                </span>
                                            ))}
                                        </div>
                                    )}

                                    <p className="text-xs text-slate-700 dark:text-slate-300 leading-relaxed bg-slate-50 dark:bg-slate-900/50 p-3 rounded-xl">
                                        {r.summary}
                                    </p>

                                    {(r.trafficOrFollowerDelta || r.nextWeekPlan || r.publishedLinks) && (
                                        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 text-xs pt-1">
                                            {r.trafficOrFollowerDelta && (
                                                <div className="p-2 rounded-xl bg-sky-50/60 dark:bg-sky-950/30">
                                                    <span className="text-[10px] font-bold text-slate-400 block">رشد تعامل و بازدید</span>
                                                    <span className="font-bold text-slate-700 dark:text-slate-200">{r.trafficOrFollowerDelta}</span>
                                                </div>
                                            )}
                                            {r.nextWeekPlan && (
                                                <div className="p-2 rounded-xl bg-amber-50/60 dark:bg-amber-950/30">
                                                    <span className="text-[10px] font-bold text-slate-400 block">برنامه هفته آینده</span>
                                                    <span className="font-bold text-slate-700 dark:text-slate-200">{r.nextWeekPlan}</span>
                                                </div>
                                            )}
                                            {r.publishedLinks && (
                                                <div className="p-2 rounded-xl bg-slate-50 dark:bg-slate-900/50 truncate">
                                                    <span className="text-[10px] font-bold text-slate-400 block">لینک‌های شاخص</span>
                                                    <span className="font-mono text-sky-600" dir="ltr">{r.publishedLinks}</span>
                                                </div>
                                            )}
                                        </div>
                                    )}
                                </div>
                            ))}
                        </div>
                    )}
                </div>
            )}
        </div>
    );
};
