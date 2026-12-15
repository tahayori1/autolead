import React, { useState, useEffect, useMemo, useRef } from 'react';
import { 
    MessageSquare, 
    Plus, 
    Upload, 
    Download, 
    Search, 
    Trash, 
    Edit, 
    FileSpreadsheet, 
    CheckCircle2, 
    XCircle, 
    Clock, 
    Smartphone, 
    Calendar, 
    Send, 
    HelpCircle,
    Check,
    X
} from 'lucide-react';
import { SmsCampaignReport } from '../../types';
import { 
    getSmsCampaignReports, 
    saveSmsCampaignReports, 
    addSmsCampaignReport, 
    updateSmsCampaignReport, 
    deleteSmsCampaignReport, 
    parseCsvToSmsCampaigns, 
    exportSmsCampaignsToCsv,
    SMS_CAMPAIGNS_UPDATED_EVENT 
} from '../../utils/smsCampaignReportsStore';
import Spinner from '../Spinner';

export const SmsCampaignReportsPanel: React.FC = () => {
    const [reports, setReports] = useState<SmsCampaignReport[]>(() => getSmsCampaignReports());
    const [searchQuery, setSearchQuery] = useState('');
    const [isModalOpen, setIsModalOpen] = useState(false);
    const [editingReport, setEditingReport] = useState<SmsCampaignReport | null>(null);
    const [toastMessage, setToastMessage] = useState<string | null>(null);
    const fileInputRef = useRef<HTMLInputElement>(null);

    // Form state
    const [formData, setFormData] = useState({
        code: '',
        title: '',
        messageText: '',
        partCount: 1,
        requestedTime: '',
        sentTime: '',
        requestedCount: 0,
        sentCount: 0,
        unsentCount: 0,
        notes: '',
        senderNumber: '2170002104'
    });

    useEffect(() => {
        const handleUpdate = () => setReports(getSmsCampaignReports());
        window.addEventListener(SMS_CAMPAIGNS_UPDATED_EVENT, handleUpdate);
        return () => window.removeEventListener(SMS_CAMPAIGNS_UPDATED_EVENT, handleUpdate);
    }, []);

    const filteredReports = useMemo(() => {
        if (!searchQuery.trim()) return reports;
        const q = searchQuery.toLowerCase();
        return reports.filter(r => 
            (r.title && r.title.toLowerCase().includes(q)) ||
            (r.code && r.code.toLowerCase().includes(q)) ||
            (r.messageText && r.messageText.toLowerCase().includes(q)) ||
            (r.senderNumber && r.senderNumber.toLowerCase().includes(q))
        );
    }, [reports, searchQuery]);

    const stats = useMemo(() => {
        const totalCampaigns = reports.length;
        const totalRequested = reports.reduce((acc, r) => acc + (Number(r.requestedCount) || 0), 0);
        const totalSent = reports.reduce((acc, r) => acc + (Number(r.sentCount) || 0), 0);
        const totalUnsent = reports.reduce((acc, r) => acc + (Number(r.unsentCount) || 0), 0);
        return { totalCampaigns, totalRequested, totalSent, totalUnsent };
    }, [reports]);

    const showToast = (msg: string) => {
        setToastMessage(msg);
        setTimeout(() => setToastMessage(null), 3500);
    };

    const handleOpenCreate = () => {
        setEditingReport(null);
        setFormData({
            code: String(Date.now().toString().slice(-7)),
            title: '',
            messageText: '',
            partCount: 1,
            requestedTime: new Date().toLocaleDateString('fa-IR'),
            sentTime: new Date().toLocaleDateString('fa-IR'),
            requestedCount: 1000,
            sentCount: 1000,
            unsentCount: 0,
            notes: '',
            senderNumber: '2170002104'
        });
        setIsModalOpen(true);
    };

    const handleOpenEdit = (report: SmsCampaignReport) => {
        setEditingReport(report);
        setFormData({
            code: report.code,
            title: report.title,
            messageText: report.messageText,
            partCount: report.partCount,
            requestedTime: report.requestedTime,
            sentTime: report.sentTime,
            requestedCount: report.requestedCount,
            sentCount: report.sentCount,
            unsentCount: report.unsentCount,
            notes: report.notes || '',
            senderNumber: report.senderNumber
        });
        setIsModalOpen(true);
    };

    const handleSave = (e: React.FormEvent) => {
        e.preventDefault();
        if (!formData.title.trim()) {
            showToast('لطفاً عنوان ارسال را وارد کنید');
            return;
        }

        if (editingReport) {
            updateSmsCampaignReport(editingReport.id, formData);
            showToast('گزارش کمپین پیامکی با موفقیت ویرایش شد.');
        } else {
            addSmsCampaignReport(formData);
            showToast('گزارش کمپین پیامکی جدید با موفقیت ثبت شد.');
        }
        setIsModalOpen(false);
        setReports(getSmsCampaignReports());
    };

    const handleDelete = (id: number | string) => {
        if (confirm('آیا از حذف این گزارش کمپین پیامکی اطمینان دارید؟')) {
            deleteSmsCampaignReport(id);
            setReports(getSmsCampaignReports());
            showToast('گزارش کمپین حذف شد.');
        }
    };

    const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
        const file = e.target.files?.[0];
        if (!file) return;

        const reader = new FileReader();
        reader.onload = (event) => {
            try {
                const text = event.target?.result as string;
                const imported = parseCsvToSmsCampaigns(text);
                if (imported.length > 0) {
                    const existing = getSmsCampaignReports();
                    // Merge avoiding duplicate codes
                    const existingCodes = new Set(existing.map(r => r.code));
                    const newItems = imported.filter(r => !existingCodes.has(r.code));
                    const merged = [...newItems, ...existing];
                    saveSmsCampaignReports(merged);
                    setReports(merged);
                    showToast(`${imported.length} گزارش کمپین پیامکی با موفقیت از فایل بارگذاری شد.`);
                } else {
                    showToast('هیچ داده معتبری در فایل یافت نشد.');
                }
            } catch (err) {
                console.error(err);
                showToast('خطا در خواندن فایل CSV/Excel.');
            }
            if (fileInputRef.current) fileInputRef.current.value = '';
        };
        reader.readAsText(file, 'UTF-8');
    };

    return (
        <div className="space-y-6">
            {toastMessage && (
                <div className="fixed top-6 left-1/2 -translate-x-1/2 z-50 bg-slate-900 text-white px-4 py-2.5 rounded-2xl shadow-xl flex items-center gap-2 text-xs font-bold border border-slate-700 animate-bounce">
                    <Check className="w-4 h-4 text-emerald-400" />
                    <span>{toastMessage}</span>
                </div>
            )}

            {/* Header & Actions */}
            <div className="flex flex-wrap items-center justify-between gap-4 bg-white dark:bg-slate-900 p-5 rounded-3xl border border-slate-200/80 dark:border-slate-800 shadow-sm">
                <div>
                    <h2 className="text-base font-black text-slate-800 dark:text-white flex items-center gap-2">
                        <MessageSquare className="w-5 h-5 text-indigo-500" />
                        <span>مدیریت و گزارش کمپین‌های پیامکی</span>
                    </h2>
                    <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                        ثبت، پیگیری، تحلیل و درون‌ریزی/برون‌ریزی گزارش ارسال‌های پیامکی انبوه و پنل پیامک.
                    </p>
                </div>
                <div className="flex items-center gap-2.5 flex-wrap">
                    <input
                        type="file"
                        ref={fileInputRef}
                        onChange={handleFileUpload}
                        accept=".csv,.txt,.xls"
                        className="hidden"
                    />
                    <button
                        type="button"
                        onClick={() => fileInputRef.current?.click()}
                        className="px-3.5 py-2 rounded-xl bg-sky-50 dark:bg-sky-950/40 text-sky-700 dark:text-sky-300 border border-sky-200 dark:border-sky-800 text-xs font-bold hover:bg-sky-100 transition flex items-center gap-1.5 shadow-2xs"
                    >
                        <Upload className="w-4 h-4" />
                        <span>درون‌ریزی از اکسل / CSV</span>
                    </button>
                    <button
                        type="button"
                        onClick={() => exportSmsCampaignsToCsv(reports)}
                        className="px-3.5 py-2 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800 text-xs font-bold hover:bg-emerald-100 transition flex items-center gap-1.5 shadow-2xs"
                    >
                        <Download className="w-4 h-4" />
                        <span>خروجی CSV</span>
                    </button>
                    <button
                        type="button"
                        onClick={handleOpenCreate}
                        className="px-4 py-2 rounded-xl bg-indigo-600 text-white text-xs font-bold hover:bg-indigo-700 transition flex items-center gap-1.5 shadow-md shadow-indigo-500/20"
                    >
                        <Plus className="w-4 h-4" />
                        <span>ثبت گزارش کمپین جدید</span>
                    </button>
                </div>
            </div>

            {/* Stats Cards */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                <div className="bg-white dark:bg-slate-900 p-4 rounded-2xl border border-slate-200/80 dark:border-slate-800 shadow-sm flex items-center gap-3">
                    <div className="p-3 bg-indigo-50 dark:bg-indigo-950/60 rounded-xl text-indigo-600 dark:text-indigo-400">
                        <MessageSquare className="w-6 h-6" />
                    </div>
                    <div>
                        <span className="text-[11px] text-slate-400 dark:text-slate-500 block font-bold">تعداد کل کمپین‌ها</span>
                        <span className="text-lg font-black text-slate-800 dark:text-white font-mono">{stats.totalCampaigns.toLocaleString('fa-IR')}</span>
                    </div>
                </div>
                <div className="bg-white dark:bg-slate-900 p-4 rounded-2xl border border-slate-200/80 dark:border-slate-800 shadow-sm flex items-center gap-3">
                    <div className="p-3 bg-sky-50 dark:bg-sky-950/60 rounded-xl text-sky-600 dark:text-sky-400">
                        <Smartphone className="w-6 h-6" />
                    </div>
                    <div>
                        <span className="text-[11px] text-slate-400 dark:text-slate-500 block font-bold">مجموع درخواستی</span>
                        <span className="text-lg font-black text-slate-800 dark:text-white font-mono">{stats.totalRequested.toLocaleString('fa-IR')}</span>
                    </div>
                </div>
                <div className="bg-white dark:bg-slate-900 p-4 rounded-2xl border border-slate-200/80 dark:border-slate-800 shadow-sm flex items-center gap-3">
                    <div className="p-3 bg-emerald-50 dark:bg-emerald-950/60 rounded-xl text-emerald-600 dark:text-emerald-400">
                        <CheckCircle2 className="w-6 h-6" />
                    </div>
                    <div>
                        <span className="text-[11px] text-slate-400 dark:text-slate-500 block font-bold">ارسال شده موفق</span>
                        <span className="text-lg font-black text-emerald-600 dark:text-emerald-400 font-mono">{stats.totalSent.toLocaleString('fa-IR')}</span>
                    </div>
                </div>
                <div className="bg-white dark:bg-slate-900 p-4 rounded-2xl border border-slate-200/80 dark:border-slate-800 shadow-sm flex items-center gap-3">
                    <div className="p-3 bg-rose-50 dark:bg-rose-950/60 rounded-xl text-rose-600 dark:text-rose-400">
                        <XCircle className="w-6 h-6" />
                    </div>
                    <div>
                        <span className="text-[11px] text-slate-400 dark:text-slate-500 block font-bold">ارسال نشده (خطا/بلک‌لیست)</span>
                        <span className="text-lg font-black text-rose-600 dark:text-rose-400 font-mono">{stats.totalUnsent.toLocaleString('fa-IR')}</span>
                    </div>
                </div>
            </div>

            {/* Search Bar */}
            <div className="relative">
                <Search className="absolute right-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" />
                <input
                    type="text"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="جستجو در عنوان کمپین، کد ارسال، متن پیامک یا شماره فرستنده..."
                    className="w-full pl-4 pr-10 py-3 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-xs text-slate-800 dark:text-white outline-none focus:ring-2 focus:ring-indigo-500 shadow-sm font-medium"
                />
            </div>

            {/* Table */}
            <div className="bg-white dark:bg-slate-900 rounded-3xl border border-slate-200/80 dark:border-slate-800 shadow-sm overflow-hidden">
                <div className="overflow-x-auto">
                    <table className="w-full text-right text-xs">
                        <thead className="bg-slate-50 dark:bg-slate-850 text-slate-500 dark:text-slate-400 font-bold border-b border-slate-200 dark:border-slate-800">
                            <tr>
                                <th className="p-3.5">کد ارسال</th>
                                <th className="p-3.5">عنوان کمپین</th>
                                <th className="p-3.5 max-w-xs">متن پیامک</th>
                                <th className="p-3.5">بخش</th>
                                <th className="p-3.5">زمان ارسال</th>
                                <th className="p-3.5">درخواستی</th>
                                <th className="p-3.5">ارسال شده</th>
                                <th className="p-3.5">ارسال نشده</th>
                                <th className="p-3.5">فرستنده</th>
                                <th className="p-3.5 text-center">عملیات</th>
                            </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-slate-700 dark:text-slate-300">
                            {filteredReports.length > 0 ? (
                                filteredReports.map((item) => (
                                    <tr key={item.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-850/50 transition">
                                        <td className="p-3.5 font-mono font-bold text-indigo-600 dark:text-indigo-400">{item.code}</td>
                                        <td className="p-3.5 font-black text-slate-900 dark:text-white">{item.title}</td>
                                        <td className="p-3.5 max-w-xs truncate font-normal text-slate-600 dark:text-slate-400" title={item.messageText}>
                                            {item.messageText}
                                        </td>
                                        <td className="p-3.5 font-mono">{item.partCount}</td>
                                        <td className="p-3.5 font-mono text-[11px] text-slate-500">{item.sentTime || item.requestedTime}</td>
                                        <td className="p-3.5 font-mono font-bold">{Number(item.requestedCount).toLocaleString('fa-IR')}</td>
                                        <td className="p-3.5 font-mono font-bold text-emerald-600 dark:text-emerald-400">{Number(item.sentCount).toLocaleString('fa-IR')}</td>
                                        <td className="p-3.5 font-mono font-bold text-rose-600 dark:text-rose-400">{Number(item.unsentCount).toLocaleString('fa-IR')}</td>
                                        <td className="p-3.5 font-mono text-[11px]">{item.senderNumber}</td>
                                        <td className="p-3.5 text-center">
                                            <div className="flex items-center justify-center gap-1.5">
                                                <button
                                                    type="button"
                                                    onClick={() => handleOpenEdit(item)}
                                                    className="p-1.5 rounded-lg bg-sky-50 dark:bg-sky-950/60 text-sky-600 hover:bg-sky-100 transition"
                                                    title="ویرایش"
                                                >
                                                    <Edit className="w-3.5 h-3.5" />
                                                </button>
                                                <button
                                                    type="button"
                                                    onClick={() => handleDelete(item.id)}
                                                    className="p-1.5 rounded-lg bg-rose-50 dark:bg-rose-950/60 text-rose-600 hover:bg-rose-100 transition"
                                                    title="حذف"
                                                >
                                                    <Trash className="w-3.5 h-3.5" />
                                                </button>
                                            </div>
                                        </td>
                                    </tr>
                                ))
                            ) : (
                                <tr>
                                    <td colSpan={10} className="p-8 text-center text-slate-400">
                                        گزارشی یافت نشد.
                                    </td>
                                </tr>
                            )}
                        </tbody>
                    </table>
                </div>
            </div>

            {/* Modal */}
            {isModalOpen && (
                <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4">
                    <div className="bg-white dark:bg-slate-900 w-full max-w-xl rounded-3xl border border-slate-200 dark:border-slate-800 shadow-2xl overflow-hidden flex flex-col max-h-[90vh]">
                        <div className="px-6 py-4 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between">
                            <h3 className="text-sm font-black text-slate-800 dark:text-white flex items-center gap-2">
                                <MessageSquare className="w-4.5 h-4.5 text-indigo-500" />
                                <span>{editingReport ? 'ویرایش گزارش کمپین پیامکی' : 'ثبت گزارش کمپین پیامکی جدید'}</span>
                            </h3>
                            <button
                                type="button"
                                onClick={() => setIsModalOpen(false)}
                                className="p-1.5 rounded-xl hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-400 hover:text-slate-600 transition"
                            >
                                <X className="w-4 h-4" />
                            </button>
                        </div>
                        
                        <form onSubmit={handleSave} className="p-6 space-y-4 overflow-y-auto flex-1 text-xs">
                            <div className="grid grid-cols-2 gap-3">
                                <div>
                                    <label className="block font-bold text-slate-600 dark:text-slate-400 mb-1">کد ارسال</label>
                                    <input
                                        type="text"
                                        value={formData.code}
                                        onChange={e => setFormData({ ...formData, code: e.target.value })}
                                        className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-800 dark:text-white font-mono font-bold outline-none"
                                    />
                                </div>
                                <div>
                                    <label className="block font-bold text-slate-600 dark:text-slate-400 mb-1">عنوان ارسال <span className="text-rose-500">*</span></label>
                                    <input
                                        type="text"
                                        required
                                        value={formData.title}
                                        onChange={e => setFormData({ ...formData, title: e.target.value })}
                                        placeholder="مثال: حواله ایگل"
                                        className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-800 dark:text-white font-bold outline-none"
                                    />
                                </div>
                            </div>

                            <div>
                                <label className="block font-bold text-slate-600 dark:text-slate-400 mb-1">متن پیامک</label>
                                <textarea
                                    rows={3}
                                    value={formData.messageText}
                                    onChange={e => setFormData({ ...formData, messageText: e.target.value })}
                                    placeholder="متن پیامک ارسالی..."
                                    className="w-full p-3 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-800 dark:text-white outline-none resize-none"
                                />
                            </div>

                            <div className="grid grid-cols-3 gap-3">
                                <div>
                                    <label className="block font-bold text-slate-600 dark:text-slate-400 mb-1">تعداد بخش</label>
                                    <input
                                        type="number"
                                        min="1"
                                        value={formData.partCount}
                                        onChange={e => setFormData({ ...formData, partCount: Number(e.target.value) || 1 })}
                                        className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-800 dark:text-white font-mono outline-none"
                                    />
                                </div>
                                <div>
                                    <label className="block font-bold text-slate-600 dark:text-slate-400 mb-1">زمان درخواستی</label>
                                    <input
                                        type="text"
                                        value={formData.requestedTime}
                                        onChange={e => setFormData({ ...formData, requestedTime: e.target.value })}
                                        placeholder="۱۴۰۵/۰۹/۲۱ ۱۴:۰۸"
                                        className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-800 dark:text-white font-mono outline-none"
                                    />
                                </div>
                                <div>
                                    <label className="block font-bold text-slate-600 dark:text-slate-400 mb-1">زمان ارسال</label>
                                    <input
                                        type="text"
                                        value={formData.sentTime}
                                        onChange={e => setFormData({ ...formData, sentTime: e.target.value })}
                                        placeholder="۱۴۰۵/۰۹/۲۱ ۱۴:۰۹"
                                        className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-800 dark:text-white font-mono outline-none"
                                    />
                                </div>
                            </div>

                            <div className="grid grid-cols-3 gap-3">
                                <div>
                                    <label className="block font-bold text-slate-600 dark:text-slate-400 mb-1">تعداد درخواستی</label>
                                    <input
                                        type="number"
                                        min="0"
                                        value={formData.requestedCount}
                                        onChange={e => setFormData({ ...formData, requestedCount: Number(e.target.value) || 0 })}
                                        className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-800 dark:text-white font-mono outline-none"
                                    />
                                </div>
                                <div>
                                    <label className="block font-bold text-slate-600 dark:text-slate-400 mb-1">ارسال شده</label>
                                    <input
                                        type="number"
                                        min="0"
                                        value={formData.sentCount}
                                        onChange={e => setFormData({ ...formData, sentCount: Number(e.target.value) || 0 })}
                                        className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-emerald-600 dark:text-emerald-400 font-mono font-bold outline-none"
                                    />
                                </div>
                                <div>
                                    <label className="block font-bold text-slate-600 dark:text-slate-400 mb-1">ارسال نشده</label>
                                    <input
                                        type="number"
                                        min="0"
                                        value={formData.unsentCount}
                                        onChange={e => setFormData({ ...formData, unsentCount: Number(e.target.value) || 0 })}
                                        className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-rose-600 dark:text-rose-400 font-mono font-bold outline-none"
                                    />
                                </div>
                            </div>

                            <div>
                                <label className="block font-bold text-slate-600 dark:text-slate-400 mb-1">شماره فرستنده / لاگ</label>
                                <input
                                    type="text"
                                    value={formData.senderNumber}
                                    onChange={e => setFormData({ ...formData, senderNumber: e.target.value })}
                                    placeholder="2170002104"
                                    className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-800 dark:text-white font-mono outline-none"
                                />
                            </div>

                            <div className="pt-3 border-t border-slate-100 dark:border-slate-800 flex items-center justify-end gap-2.5">
                                <button
                                    type="button"
                                    onClick={() => setIsModalOpen(false)}
                                    className="px-4 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 font-bold hover:bg-slate-200 transition"
                                >
                                    انصراف
                                </button>
                                <button
                                    type="submit"
                                    className="px-5 py-2 rounded-xl bg-indigo-600 text-white font-bold hover:bg-indigo-700 transition shadow-md shadow-indigo-500/20"
                                >
                                    {editingReport ? 'ذخیره تغییرات' : 'ثبت گزارش'}
                                </button>
                            </div>
                        </form>
                    </div>
                </div>
            )}
        </div>
    );
};
