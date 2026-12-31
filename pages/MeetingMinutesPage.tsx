import React, { useState, useEffect } from 'react';
import type { MeetingMinute } from '../types';
import { meetingMinutesService } from '../services/api';
import { CalendarIcon } from '../components/icons/CalendarIcon';
import { PlusIcon } from '../components/icons/PlusIcon';
import { TrashIcon } from '../components/icons/TrashIcon';
import { EditIcon } from '../components/icons/EditIcon';
import { CloseIcon } from '../components/icons/CloseIcon';
import Toast from '../components/Toast';
import Spinner from '../components/Spinner';
import PersianDatePicker from '../components/PersianDatePicker';
import { Shield, Lock, Unlock, Tag, Search } from 'lucide-react';

declare const moment: any;

const CATEGORIES = ['همه', 'مدیریتی', 'مالی', 'فروش', 'فنی', 'عمومی'];

const toGregorian = (dateStr?: string): string => {
    if (!dateStr) return '';
    try {
        const normalized = dateStr.replace(/[۰-۹]/g, d => '۰۱۲۳۴۵۶۷۸۹'.indexOf(d).toString())
                                  .replace(/[٠-٩]/g, d => '٠١٢٣٤٥٦٧۸۹'.indexOf(d).toString());
        if (!normalized.includes('/') && normalized.includes('-')) {
            const m = moment(normalized);
            if (m.isValid()) {
                return m.format('YYYY-MM-DD');
            }
        }
        const m = moment(normalized, 'jYYYY/jMM/jDD');
        if (m.isValid()) {
            return m.format('YYYY-MM-DD');
        }
    } catch (e) {
        console.error("Error converting Jalali to Gregorian:", e);
    }
    return dateStr || '';
};

const toJalali = (gregorianStr?: string): string => {
    if (!gregorianStr) return '';
    try {
        const m = moment(gregorianStr);
        if (m.isValid()) {
            return m.locale('fa').format('jYYYY/jMM/jDD');
        }
    } catch (e) {
        console.error("Error converting Gregorian to Jalali:", e);
    }
    return gregorianStr || '';
};

const MeetingMinutesPage: React.FC = () => {
    const [minutes, setMinutes] = useState<MeetingMinute[]>([]);
    const [loading, setLoading] = useState(true);
    const [isModalOpen, setIsModalOpen] = useState(false);
    const [currentMinute, setCurrentMinute] = useState<Partial<MeetingMinute>>({
        category: 'عمومی',
        isPrivate: false,
    });
    const [selectedCategory, setSelectedCategory] = useState('همه');
    const [searchQuery, setSearchQuery] = useState('');
    const [toast, setToast] = useState<{ message: string; type: 'success' | 'error' } | null>(null);

    const fetchMinutes = async () => {
        setLoading(true);
        try {
            const data = await meetingMinutesService.getAll();
            setMinutes(Array.isArray(data) ? data : []);
        } catch (error) {
            setToast({ message: 'خطا در دریافت اطلاعات صورت‌جلسات', type: 'error' });
        } finally {
            setLoading(false);
        }
    };

    useEffect(() => {
        fetchMinutes();
    }, []);

    useEffect(() => {
        const handleRefresh = () => {
            fetchMinutes();
        };
        window.addEventListener('app-refresh', handleRefresh);
        return () => window.removeEventListener('app-refresh', handleRefresh);
    }, []);

    const handleSave = async () => {
        if (!currentMinute.title || !currentMinute.date) {
            setToast({ message: 'عنوان و تاریخ جلسه الزامی است', type: 'error' });
            return;
        }

        try {
            const apiPayload = {
                ...currentMinute,
                date: toGregorian(currentMinute.date),
                category: currentMinute.category || 'عمومی',
                isPrivate: Boolean(currentMinute.isPrivate),
                allowedUsernames: currentMinute.allowedUsernames || '',
            };
            if (currentMinute.id) {
                await meetingMinutesService.update(apiPayload as MeetingMinute);
                setToast({ message: 'صورت‌جلسه ویرایش شد', type: 'success' });
            } else {
                await meetingMinutesService.create(apiPayload);
                setToast({ message: 'صورت‌جلسه جدید با موفقیت ثبت شد', type: 'success' });
            }
            setIsModalOpen(false);
            fetchMinutes();
        } catch (error: any) {
            setToast({ message: error?.message || 'خطا در ذخیره اطلاعات', type: 'error' });
        }
    };

    const handleDelete = async (id: number) => {
        if (window.confirm('آیا از حذف این صورت‌جلسه اطمینان دارید؟')) {
            try {
                await meetingMinutesService.delete(id);
                setToast({ message: 'صورت‌جلسه حذف شد', type: 'success' });
                fetchMinutes();
            } catch (error: any) {
                setToast({ message: error?.message || 'خطا در حذف صورت‌جلسه', type: 'error' });
            }
        }
    };

    const filteredMinutes = minutes.filter(m => {
        const matchesCategory = selectedCategory === 'همه' || m.category === selectedCategory;
        const q = searchQuery.toLowerCase();
        const matchesQuery = !q || m.title.toLowerCase().includes(q) || (m.attendees && m.attendees.toLowerCase().includes(q)) || (m.decisions && m.decisions.toLowerCase().includes(q));
        return matchesCategory && matchesQuery;
    });

    return (
        <div className="container mx-auto px-4 sm:px-6 lg:px-8 py-8">
            {/* Header Banner */}
            <div className="bg-white dark:bg-slate-800 p-6 rounded-2xl shadow-sm border border-slate-200 dark:border-slate-700 mb-6 flex flex-col md:flex-row justify-between items-center gap-4">
                <div className="flex items-center gap-3">
                    <div className="p-3 bg-emerald-100 dark:bg-emerald-900/50 rounded-xl text-emerald-600 dark:text-emerald-400">
                        <CalendarIcon className="w-6 h-6" />
                    </div>
                    <div>
                        <h2 className="text-xl font-bold text-slate-800 dark:text-white">مدیریت و آرشیو صورت‌جلسات</h2>
                        <p className="text-sm text-slate-500 dark:text-slate-400">طبقه‌بندی تصمیمات اداری با کنترل سطح دسترسی محرمانه</p>
                    </div>
                </div>
                <div className="flex items-center gap-3 w-full md:w-auto">
                    <div className="relative flex-1 md:w-64">
                        <Search className="absolute right-3 top-2.5 w-4 h-4 text-slate-400" />
                        <input
                            type="text"
                            placeholder="جستجو در عنوان، حاضرین..."
                            value={searchQuery}
                            onChange={e => setSearchQuery(e.target.value)}
                            className="w-full pr-9 pl-4 py-2 text-sm bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl text-slate-800 dark:text-white focus:outline-none focus:ring-2 focus:ring-emerald-500"
                        />
                    </div>
                    <button
                        onClick={() => { setCurrentMinute({ category: 'عمومی', isPrivate: false }); setIsModalOpen(true); }}
                        className="bg-emerald-600 text-white px-4 py-2 rounded-xl hover:bg-emerald-700 flex items-center gap-2 shadow-sm font-medium whitespace-nowrap"
                    >
                        <PlusIcon /> <span>ثبت جلسه</span>
                    </button>
                </div>
            </div>

            {/* Category Filter Tabs */}
            <div className="flex gap-2 overflow-x-auto pb-2 mb-6">
                {CATEGORIES.map(cat => (
                    <button
                        key={cat}
                        onClick={() => setSelectedCategory(cat)}
                        className={`px-4 py-2 rounded-xl text-sm font-medium transition-colors whitespace-nowrap ${
                            selectedCategory === cat
                                ? 'bg-emerald-600 text-white shadow-sm'
                                : 'bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-700'
                        }`}
                    >
                        {cat}
                    </button>
                ))}
            </div>

            {/* Meetings List */}
            {loading ? (
                <div className="flex justify-center p-12"><Spinner /></div>
            ) : (
                <div className="space-y-4">
                    {filteredMinutes.map(minute => (
                        <div key={minute.id} className="bg-white dark:bg-slate-800 p-6 rounded-2xl border border-slate-200 dark:border-slate-700 shadow-sm hover:shadow-md transition-shadow">
                            <div className="flex flex-col sm:flex-row justify-between items-start gap-4 mb-4">
                                <div className="space-y-1">
                                    <div className="flex flex-wrap items-center gap-2">
                                        <h3 className="text-lg font-bold text-slate-800 dark:text-white">{minute.title}</h3>
                                        <span className="bg-emerald-50 dark:bg-emerald-900/40 text-emerald-700 dark:text-emerald-300 px-2.5 py-0.5 rounded-full text-xs font-semibold flex items-center gap-1">
                                            <Tag className="w-3 h-3" /> {minute.category || 'عمومی'}
                                        </span>
                                        {minute.isPrivate ? (
                                            <span className="bg-rose-50 dark:bg-rose-900/40 text-rose-700 dark:text-rose-300 px-2.5 py-0.5 rounded-full text-xs font-semibold flex items-center gap-1">
                                                <Lock className="w-3 h-3" /> محرمانه / محدود
                                            </span>
                                        ) : (
                                            <span className="bg-sky-50 dark:bg-sky-900/40 text-sky-700 dark:text-sky-300 px-2.5 py-0.5 rounded-full text-xs font-semibold flex items-center gap-1">
                                                <Unlock className="w-3 h-3" /> عمومی سازمان
                                            </span>
                                        )}
                                    </div>
                                    <p className="text-sm text-slate-500 dark:text-slate-400 flex flex-wrap items-center gap-3">
                                        <span className="bg-slate-100 dark:bg-slate-700 px-2.5 py-0.5 rounded-lg text-xs font-mono">{toJalali(minute.date)}</span>
                                        <span>حاضرین: {minute.attendees}</span>
                                        {minute.createdByName && <span>| ثبت‌کننده: {minute.createdByName}</span>}
                                    </p>
                                </div>
                                <div className="flex gap-2">
                                    <button onClick={() => { setCurrentMinute(minute); setIsModalOpen(true); }} className="p-2 text-sky-600 hover:bg-sky-50 dark:hover:bg-sky-900/30 rounded-xl transition-colors" title="ویرایش">
                                        <EditIcon />
                                    </button>
                                    <button onClick={() => handleDelete(minute.id)} className="p-2 text-red-600 hover:bg-red-50 dark:hover:bg-red-900/30 rounded-xl transition-colors" title="حذف">
                                        <TrashIcon />
                                    </button>
                                </div>
                            </div>
                            <div className="bg-slate-50 dark:bg-slate-900/50 p-4 rounded-xl border border-slate-100 dark:border-slate-800">
                                <h4 className="text-xs font-bold text-slate-500 dark:text-slate-400 mb-2">مصوبات و تصمیمات کلیدی:</h4>
                                <p className="text-sm text-slate-700 dark:text-slate-300 whitespace-pre-wrap leading-relaxed">{minute.decisions}</p>
                            </div>
                            {minute.isPrivate && minute.allowedUsernames && (
                                <div className="mt-3 text-xs text-slate-400 dark:text-slate-500 flex items-center gap-1">
                                    <Shield className="w-3.5 h-3.5 text-amber-500" /> دسترسی مجاز: {minute.allowedUsernames}
                                </div>
                            )}
                        </div>
                    ))}
                    {filteredMinutes.length === 0 && (
                        <div className="text-center text-slate-400 py-12 bg-white dark:bg-slate-800 rounded-2xl border border-slate-200 dark:border-slate-700">
                            هیچ صورت‌جلسه‌ای با این مشخصات یافت نشد.
                        </div>
                    )}
                </div>
            )}

            {/* Modal for Create/Edit */}
            {isModalOpen && (
                <div className="fixed inset-0 bg-black/50 backdrop-blur-sm flex justify-center items-center z-50 p-4" onClick={() => setIsModalOpen(false)}>
                    <div className="bg-white dark:bg-slate-800 rounded-2xl w-full max-w-2xl p-6 shadow-2xl border border-slate-200 dark:border-slate-700" onClick={e => e.stopPropagation()}>
                        <div className="flex justify-between items-center mb-6 border-b pb-3 dark:border-slate-700">
                            <h3 className="font-bold text-lg text-slate-800 dark:text-white flex items-center gap-2">
                                <CalendarIcon className="w-5 h-5 text-emerald-600" />
                                {currentMinute.id ? 'ویرایش صورت‌جلسه' : 'ثبت صورت‌جلسه جدید'}
                            </h3>
                            <button onClick={() => setIsModalOpen(false)} className="p-1.5 hover:bg-slate-100 dark:hover:bg-slate-700 rounded-lg text-slate-500">
                                <CloseIcon />
                            </button>
                        </div>
                        <div className="space-y-4">
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                                <div>
                                    <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">موضوع جلسه *</label>
                                    <input
                                        type="text"
                                        placeholder="مثلاً: جلسه هماهنگی فروش و قیمت‌گذاری"
                                        className="w-full px-4 py-2 border rounded-xl dark:bg-slate-700 dark:border-slate-600 dark:text-white focus:outline-none focus:ring-2 focus:ring-emerald-500"
                                        value={currentMinute.title || ''}
                                        onChange={e => setCurrentMinute({...currentMinute, title: e.target.value})}
                                    />
                                </div>
                                <div>
                                    <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">تاریخ جلسه *</label>
                                    <PersianDatePicker
                                        value={currentMinute.date || ''}
                                        onChange={val => setCurrentMinute({ ...currentMinute, date: val })}
                                        placeholder="انتخاب تاریخ"
                                    />
                                </div>
                            </div>
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                                <div>
                                    <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">دسته‌بندی موضوعی</label>
                                    <select
                                        className="w-full px-4 py-2 border rounded-xl dark:bg-slate-700 dark:border-slate-600 dark:text-white focus:outline-none focus:ring-2 focus:ring-emerald-500"
                                        value={currentMinute.category || 'عمومی'}
                                        onChange={e => setCurrentMinute({...currentMinute, category: e.target.value})}
                                    >
                                        <option value="مدیریتی">مدیریتی</option>
                                        <option value="مالی">مالی</option>
                                        <option value="فروش">فروش</option>
                                        <option value="فنی">فنی</option>
                                        <option value="عمومی">عمومی</option>
                                    </select>
                                </div>
                                <div className="flex items-center pt-6">
                                    <label className="flex items-center gap-2 cursor-pointer">
                                        <input
                                            type="checkbox"
                                            checked={Boolean(currentMinute.isPrivate)}
                                            onChange={e => setCurrentMinute({...currentMinute, isPrivate: e.target.checked})}
                                            className="w-4 h-4 text-emerald-600 rounded focus:ring-emerald-500 border-slate-300"
                                        />
                                        <span className="text-sm font-medium text-slate-700 dark:text-slate-200">صورت‌جلسه محرمانه / محدود</span>
                                    </label>
                                </div>
                            </div>

                            {currentMinute.isPrivate && (
                                <div>
                                    <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">نام کاربری افراد مجاز (با کاما جدا کنید)</label>
                                    <input
                                        type="text"
                                        placeholder="admin, m_akbari, a_mahmoudi"
                                        className="w-full px-4 py-2 border rounded-xl dark:bg-slate-700 dark:border-slate-600 dark:text-white focus:outline-none focus:ring-2 focus:ring-emerald-500 text-sm font-mono"
                                        value={currentMinute.allowedUsernames || ''}
                                        onChange={e => setCurrentMinute({...currentMinute, allowedUsernames: e.target.value})}
                                    />
                                    <p className="text-xs text-slate-400 mt-1">مدیران ارشد و ایجادکننده جلسه همیشه دسترسی دارند.</p>
                                </div>
                            )}

                            <div>
                                <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">لیست حاضرین</label>
                                <input
                                    type="text"
                                    placeholder="مدیرعامل، مدیر فروش، معاونت اجرایی..."
                                    className="w-full px-4 py-2 border rounded-xl dark:bg-slate-700 dark:border-slate-600 dark:text-white focus:outline-none focus:ring-2 focus:ring-emerald-500"
                                    value={currentMinute.attendees || ''}
                                    onChange={e => setCurrentMinute({...currentMinute, attendees: e.target.value})}
                                />
                            </div>

                            <div>
                                <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">شرح مذاکرات و مصوبات *</label>
                                <textarea
                                    rows={5}
                                    placeholder="شرح کامل تصمیمات اتخاذ شده، وظایف محوله و مهلت‌های انجام..."
                                    className="w-full px-4 py-2 border rounded-xl dark:bg-slate-700 dark:border-slate-600 dark:text-white focus:outline-none focus:ring-2 focus:ring-emerald-500"
                                    value={currentMinute.decisions || ''}
                                    onChange={e => setCurrentMinute({...currentMinute, decisions: e.target.value})}
                                ></textarea>
                            </div>
                        </div>
                        <div className="flex justify-end gap-3 mt-6 pt-4 border-t dark:border-slate-700">
                            <button onClick={() => setIsModalOpen(false)} className="px-4 py-2 text-slate-500 hover:bg-slate-100 rounded-xl dark:text-slate-300 dark:hover:bg-slate-700 font-medium">انصراف</button>
                            <button onClick={handleSave} className="px-6 py-2 bg-emerald-600 text-white rounded-xl hover:bg-emerald-700 font-medium shadow-sm">ذخیره صورت‌جلسه</button>
                        </div>
                    </div>
                </div>
            )}
            {toast && <Toast message={toast.message} type={toast.type} onClose={() => setToast(null)} />}
        </div>
    );
};

export default MeetingMinutesPage;
