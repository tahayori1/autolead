import React, { useState, useEffect, useMemo } from 'react';
import type { MeetingMinute, StaffUser } from '../types';
import { meetingMinutesService, getStaffUsers } from '../services/api';
import { CalendarIcon } from '../components/icons/CalendarIcon';
import { PlusIcon } from '../components/icons/PlusIcon';
import { TrashIcon } from '../components/icons/TrashIcon';
import { EditIcon } from '../components/icons/EditIcon';
import { CloseIcon } from '../components/icons/CloseIcon';
import Toast from '../components/Toast';
import Spinner from '../components/Spinner';
import PersianDatePicker from '../components/PersianDatePicker';
import {
    Shield,
    Lock,
    Unlock,
    Tag,
    Search,
    Users,
    UserCheck,
    UserPlus,
    Phone,
    X,
    UserX,
    Building2,
    Check,
} from 'lucide-react';

declare const moment: any;

const CATEGORIES = ['همه', 'مدیریتی', 'مالی', 'فروش', 'فنی', 'عمومی'];

export interface ExternalGuest {
    name: string;
    phone: string;
    note?: string;
}

const parseExternalGuests = (raw?: string): ExternalGuest[] => {
    if (!raw) return [];
    try {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) return parsed;
    } catch {
        if (typeof raw === 'string' && raw.trim()) {
            return [{ name: raw.trim(), phone: '' }];
        }
    }
    return [];
};

const toGregorian = (dateStr?: string): string => {
    if (!dateStr) return '';
    try {
        const normalized = dateStr
            .replace(/[۰-۹]/g, (d) => '۰۱۲۳۴۵۶۷۸۹'.indexOf(d).toString())
            .replace(/[٠-٩]/g, (d) => '٠١٢٣٤٥٦٧۸۹'.indexOf(d).toString());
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
        console.error('Error converting Jalali to Gregorian:', e);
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
        console.error('Error converting Gregorian to Jalali:', e);
    }
    return gregorianStr || '';
};

const MeetingMinutesPage: React.FC = () => {
    const [minutes, setMinutes] = useState<MeetingMinute[]>([]);
    const [staffUsers, setStaffUsers] = useState<StaffUser[]>([]);
    const [loading, setLoading] = useState(true);
    const [isModalOpen, setIsModalOpen] = useState(false);
    const [currentMinute, setCurrentMinute] = useState<Partial<MeetingMinute>>({
        category: 'عمومی',
        isPrivate: false,
    });

    // Form states for attendees & external guests & allowed staff
    const [selectedAttendees, setSelectedAttendees] = useState<string[]>([]);
    const [externalGuests, setExternalGuests] = useState<ExternalGuest[]>([]);
    const [guestName, setGuestName] = useState('');
    const [guestPhone, setGuestPhone] = useState('');
    const [guestNote, setGuestNote] = useState('');
    const [selectedAllowedUsers, setSelectedAllowedUsers] = useState<string[]>([]);
    const [attendeeSearch, setAttendeeSearch] = useState('');
    const [allowedSearch, setAllowedSearch] = useState('');

    const [selectedCategory, setSelectedCategory] = useState('همه');
    const [searchQuery, setSearchQuery] = useState('');
    const [toast, setToast] = useState<{ message: string; type: 'success' | 'error' } | null>(null);

    const fetchMinutes = async () => {
        setLoading(true);
        try {
            const data = await meetingMinutesService.getAll();
            setMinutes(Array.isArray(data) ? data : []);
        } catch (error: any) {
            console.error('Failed to load meeting minutes:', error);
            setToast({ message: 'خطا در دریافت لیست صورت‌جلسات', type: 'error' });
        } finally {
            setLoading(false);
        }
    };

    const fetchStaff = async () => {
        try {
            const users = await getStaffUsers();
            if (Array.isArray(users)) {
                setStaffUsers(users);
            }
        } catch (err) {
            console.warn('Could not load staff users:', err);
        }
    };

    useEffect(() => {
        fetchMinutes();
        fetchStaff();
    }, []);

    useEffect(() => {
        const handleRefresh = () => {
            fetchMinutes();
        };
        window.addEventListener('app-refresh', handleRefresh);
        return () => window.removeEventListener('app-refresh', handleRefresh);
    }, []);

    const openCreateModal = () => {
        setCurrentMinute({
            category: 'عمومی',
            isPrivate: false,
            date: toJalali(new Date().toISOString().slice(0, 10)),
        });
        setSelectedAttendees([]);
        setExternalGuests([]);
        setGuestName('');
        setGuestPhone('');
        setGuestNote('');
        setSelectedAllowedUsers([]);
        setAttendeeSearch('');
        setAllowedSearch('');
        setIsModalOpen(true);
    };

    const openEditModal = (minute: MeetingMinute) => {
        setCurrentMinute(minute);

        // Parse attendees
        const attList = (minute.attendees || '')
            .split('،')
            .flatMap((s) => s.split(','))
            .map((s) => s.trim())
            .filter(Boolean);
        setSelectedAttendees(attList);

        // Parse external attendees
        setExternalGuests(parseExternalGuests(minute.externalAttendees));
        setGuestName('');
        setGuestPhone('');
        setGuestNote('');

        // Parse allowed usernames
        const allowedList = (minute.allowedUsernames || '')
            .split(',')
            .map((s) => s.trim().toLowerCase())
            .filter(Boolean);
        setSelectedAllowedUsers(allowedList);

        setAttendeeSearch('');
        setAllowedSearch('');
        setIsModalOpen(true);
    };

    const handleAddGuest = () => {
        const trimmedName = guestName.trim();
        const trimmedPhone = guestPhone.trim();
        if (!trimmedName) {
            setToast({ message: 'نام فرد خارج از سازمان الزامی است', type: 'error' });
            return;
        }
        setExternalGuests((prev) => [
            ...prev,
            { name: trimmedName, phone: trimmedPhone, note: guestNote.trim() },
        ]);
        setGuestName('');
        setGuestPhone('');
        setGuestNote('');
    };

    const handleRemoveGuest = (index: number) => {
        setExternalGuests((prev) => prev.filter((_, i) => i !== index));
    };

    const toggleAttendee = (staffName: string) => {
        setSelectedAttendees((prev) =>
            prev.includes(staffName) ? prev.filter((n) => n !== staffName) : [...prev, staffName]
        );
    };

    const toggleAllowedUser = (username: string) => {
        const norm = username.toLowerCase().trim();
        setSelectedAllowedUsers((prev) =>
            prev.includes(norm) ? prev.filter((u) => u !== norm) : [...prev, norm]
        );
    };

    const handleSave = async () => {
        if (!currentMinute.title || !currentMinute.date) {
            setToast({ message: 'عنوان و تاریخ جلسه الزامی است', type: 'error' });
            return;
        }

        try {
            const finalAttendees = selectedAttendees.join('، ');
            const finalAllowed = selectedAllowedUsers.join(', ');
            const finalExternal = externalGuests.length > 0 ? JSON.stringify(externalGuests) : '';

            const apiPayload = {
                ...currentMinute,
                date: toGregorian(currentMinute.date),
                attendees: finalAttendees,
                category: currentMinute.category || 'عمومی',
                isPrivate: Boolean(currentMinute.isPrivate),
                allowedUsernames: finalAllowed,
                externalAttendees: finalExternal,
            };

            if (currentMinute.id) {
                await meetingMinutesService.update(apiPayload as MeetingMinute & { id: number });
                setToast({ message: 'صورت‌جلسه با موفقیت ویرایش شد', type: 'success' });
            } else {
                await meetingMinutesService.create(apiPayload);
                setToast({ message: 'صورت‌جلسه جدید با موفقیت ثبت شد', type: 'success' });
            }
            setIsModalOpen(false);
            fetchMinutes();
        } catch (error: any) {
            console.error('Error saving meeting minute:', error);
            setToast({
                message: error?.message || 'خطا در ثبت یا بروزرسانی صورت‌جلسه',
                type: 'error',
            });
        }
    };

    const handleDelete = async (id: number) => {
        if (window.confirm('آیا از حذف این صورت‌جلسه اطمینان دارید؟')) {
            try {
                await meetingMinutesService.delete(id);
                setToast({ message: 'صورت‌جلسه حذف شد', type: 'success' });
                fetchMinutes();
            } catch (error: any) {
                console.error('Error deleting meeting minute:', error);
                setToast({
                    message: error?.message || 'خطا در حذف صورت‌جلسه',
                    type: 'error',
                });
            }
        }
    };

    const filteredMinutes = minutes.filter((m) => {
        const matchesCategory = selectedCategory === 'همه' || m.category === selectedCategory;
        const q = searchQuery.toLowerCase();
        const externalText = (m.externalAttendees || '').toLowerCase();
        const matchesQuery =
            !q ||
            m.title.toLowerCase().includes(q) ||
            (m.attendees && m.attendees.toLowerCase().includes(q)) ||
            (m.decisions && m.decisions.toLowerCase().includes(q)) ||
            externalText.includes(q);
        return matchesCategory && matchesQuery;
    });

    const filteredStaffForAttendees = useMemo(() => {
        if (!attendeeSearch.trim()) return staffUsers;
        const q = attendeeSearch.toLowerCase().trim();
        return staffUsers.filter(
            (u) =>
                (u.fullName || u.full_name || '').toLowerCase().includes(q) ||
                u.username.toLowerCase().includes(q) ||
                (u.roleTitle || u.role || '').toLowerCase().includes(q)
        );
    }, [staffUsers, attendeeSearch]);

    const filteredStaffForAllowed = useMemo(() => {
        if (!allowedSearch.trim()) return staffUsers;
        const q = allowedSearch.toLowerCase().trim();
        return staffUsers.filter(
            (u) =>
                (u.fullName || u.full_name || '').toLowerCase().includes(q) ||
                u.username.toLowerCase().includes(q) ||
                (u.roleTitle || u.role || '').toLowerCase().includes(q)
        );
    }, [staffUsers, allowedSearch]);

    return (
        <div className="container mx-auto px-4 sm:px-6 lg:px-8 py-8">
            {/* Header Banner */}
            <div className="bg-white dark:bg-slate-800 p-6 rounded-2xl shadow-sm border border-slate-200 dark:border-slate-700 mb-6 flex flex-col md:flex-row justify-between items-center gap-4">
                <div className="flex items-center gap-3">
                    <div className="p-3 bg-emerald-100 dark:bg-emerald-900/50 rounded-xl text-emerald-600 dark:text-emerald-400">
                        <CalendarIcon className="w-6 h-6" />
                    </div>
                    <div>
                        <h2 className="text-xl font-bold text-slate-800 dark:text-white">
                            مدیریت و آرشیو صورت‌جلسات
                        </h2>
                        <p className="text-sm text-slate-500 dark:text-slate-400">
                            طبقه‌بندی موضوعی جلسات، انتخاب حاضرین درون‌سازمانی، ثبت مهمانان خارج از سازمان و کنترل سطوح دسترسی
                        </p>
                    </div>
                </div>
                <div className="flex items-center gap-3 w-full md:w-auto">
                    <div className="relative flex-1 md:w-64">
                        <Search className="absolute right-3 top-2.5 w-4 h-4 text-slate-400" />
                        <input
                            type="text"
                            placeholder="جستجو در عنوان، حاضرین، مهمانان..."
                            value={searchQuery}
                            onChange={(e) => setSearchQuery(e.target.value)}
                            className="w-full pr-9 pl-4 py-2 text-sm bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl text-slate-800 dark:text-white focus:outline-none focus:ring-2 focus:ring-emerald-500"
                        />
                    </div>
                    <button
                        onClick={openCreateModal}
                        className="bg-emerald-600 text-white px-4 py-2 rounded-xl hover:bg-emerald-700 flex items-center gap-2 shadow-sm font-medium whitespace-nowrap transition-colors"
                    >
                        <PlusIcon /> <span>ثبت جلسه</span>
                    </button>
                </div>
            </div>

            {/* Category Filter Tabs */}
            <div className="flex gap-2 overflow-x-auto pb-2 mb-6">
                {CATEGORIES.map((cat) => (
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
                <div className="flex justify-center p-12">
                    <Spinner />
                </div>
            ) : (
                <div className="space-y-4">
                    {filteredMinutes.map((minute) => {
                        const parsedGuests = parseExternalGuests(minute.externalAttendees);
                        return (
                            <div
                                key={minute.id}
                                className="bg-white dark:bg-slate-800 p-6 rounded-2xl border border-slate-200 dark:border-slate-700 shadow-sm hover:shadow-md transition-shadow"
                            >
                                <div className="flex flex-col sm:flex-row justify-between items-start gap-4 mb-4">
                                    <div className="space-y-1">
                                        <div className="flex flex-wrap items-center gap-2">
                                            <h3 className="text-lg font-bold text-slate-800 dark:text-white">
                                                {minute.title}
                                            </h3>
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
                                            <span className="bg-slate-100 dark:bg-slate-700 px-2.5 py-0.5 rounded-lg text-xs font-mono">
                                                {toJalali(minute.date)}
                                            </span>
                                            {minute.createdByName && (
                                                <span>ثبت‌کننده: {minute.createdByName}</span>
                                            )}
                                        </p>
                                    </div>
                                    <div className="flex gap-2">
                                        <button
                                            onClick={() => openEditModal(minute)}
                                            className="p-2 text-sky-600 hover:bg-sky-50 dark:hover:bg-sky-900/30 rounded-xl transition-colors"
                                            title="ویرایش"
                                        >
                                            <EditIcon />
                                        </button>
                                        <button
                                            onClick={() => handleDelete(minute.id)}
                                            className="p-2 text-red-600 hover:bg-red-50 dark:hover:bg-red-900/30 rounded-xl transition-colors"
                                            title="حذف"
                                        >
                                            <TrashIcon />
                                        </button>
                                    </div>
                                </div>

                                {/* Attendees Section (Internal + External) */}
                                <div className="mb-4 flex flex-col gap-2">
                                    {minute.attendees && (
                                        <div className="flex flex-wrap items-center gap-2">
                                            <span className="text-xs font-medium text-slate-500 dark:text-slate-400 flex items-center gap-1">
                                                <Users className="w-3.5 h-3.5 text-emerald-600" /> حاضرین پرسنل:
                                            </span>
                                            {minute.attendees.split('،').map((att, i) => {
                                                const cleanAtt = att.trim();
                                                if (!cleanAtt) return null;
                                                return (
                                                    <span
                                                        key={i}
                                                        className="bg-emerald-50 dark:bg-emerald-950/40 text-emerald-800 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800/60 px-2 py-0.5 rounded-lg text-xs font-medium"
                                                    >
                                                        {cleanAtt}
                                                    </span>
                                                );
                                            })}
                                        </div>
                                    )}

                                    {parsedGuests.length > 0 && (
                                        <div className="flex flex-wrap items-center gap-2">
                                            <span className="text-xs font-medium text-amber-600 dark:text-amber-400 flex items-center gap-1">
                                                <Building2 className="w-3.5 h-3.5" /> مهمانان خارج از سازمان:
                                            </span>
                                            {parsedGuests.map((guest, idx) => (
                                                <span
                                                    key={idx}
                                                    className="inline-flex items-center gap-1.5 bg-amber-50 dark:bg-amber-950/40 text-amber-900 dark:text-amber-200 border border-amber-200 dark:border-amber-800/60 px-2.5 py-0.5 rounded-lg text-xs"
                                                >
                                                    <span className="font-semibold">{guest.name}</span>
                                                    {guest.phone && (
                                                        <span className="font-mono text-slate-500 dark:text-slate-400 flex items-center gap-0.5" dir="ltr">
                                                            <Phone className="w-2.5 h-2.5" />
                                                            {guest.phone}
                                                        </span>
                                                    )}
                                                    {guest.note && (
                                                        <span className="text-[10px] text-slate-400">({guest.note})</span>
                                                    )}
                                                </span>
                                            ))}
                                        </div>
                                    )}
                                </div>

                                <div className="bg-slate-50 dark:bg-slate-900/50 p-4 rounded-xl border border-slate-100 dark:border-slate-800">
                                    <h4 className="text-xs font-bold text-slate-500 dark:text-slate-400 mb-2">
                                        شرح مذاکرات، مصوبات و تصمیمات کلیدی:
                                    </h4>
                                    <p className="text-sm text-slate-700 dark:text-slate-300 whitespace-pre-wrap leading-relaxed">
                                        {minute.decisions}
                                    </p>
                                </div>

                                {minute.isPrivate && minute.allowedUsernames && (
                                    <div className="mt-3 text-xs text-slate-500 dark:text-slate-400 flex items-center gap-1.5 bg-slate-100 dark:bg-slate-800/70 p-2 rounded-lg">
                                        <Shield className="w-3.5 h-3.5 text-amber-500 flex-shrink-0" />
                                        <span>کاربران دارای مجوز دسترسی:</span>
                                        <span className="font-mono font-semibold text-slate-700 dark:text-slate-300">
                                            {minute.allowedUsernames}
                                        </span>
                                    </div>
                                )}
                            </div>
                        );
                    })}
                    {filteredMinutes.length === 0 && (
                        <div className="text-center text-slate-400 py-12 bg-white dark:bg-slate-800 rounded-2xl border border-slate-200 dark:border-slate-700">
                            هیچ صورت‌جلسه‌ای با این مشخصات یافت نشد.
                        </div>
                    )}
                </div>
            )}

            {/* Modal for Create/Edit */}
            {isModalOpen && (
                <div
                    className="fixed inset-0 bg-black/60 backdrop-blur-sm flex justify-center items-center z-50 p-4 overflow-y-auto"
                    onClick={() => setIsModalOpen(false)}
                >
                    <div
                        className="bg-white dark:bg-slate-800 rounded-2xl w-full max-w-3xl p-6 shadow-2xl border border-slate-200 dark:border-slate-700 max-h-[92vh] flex flex-col"
                        onClick={(e) => e.stopPropagation()}
                    >
                        <div className="flex justify-between items-center mb-4 border-b pb-3 dark:border-slate-700 flex-shrink-0">
                            <h3 className="font-bold text-lg text-slate-800 dark:text-white flex items-center gap-2">
                                <CalendarIcon className="w-5 h-5 text-emerald-600" />
                                {currentMinute.id ? 'ویرایش صورت‌جلسه' : 'ثبت صورت‌جلسه جدید'}
                            </h3>
                            <button
                                onClick={() => setIsModalOpen(false)}
                                className="p-1.5 hover:bg-slate-100 dark:hover:bg-slate-700 rounded-lg text-slate-500"
                            >
                                <CloseIcon />
                            </button>
                        </div>

                        <div className="space-y-5 overflow-y-auto pr-1 flex-1">
                            {/* Title & Date */}
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                                <div>
                                    <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                                        موضوع جلسه *
                                    </label>
                                    <input
                                        type="text"
                                        placeholder="مثلاً: جلسه هماهنگی فروش و قیمت‌گذاری خودرو"
                                        className="w-full px-4 py-2 border rounded-xl dark:bg-slate-700 dark:border-slate-600 dark:text-white focus:outline-none focus:ring-2 focus:ring-emerald-500 text-sm"
                                        value={currentMinute.title || ''}
                                        onChange={(e) =>
                                            setCurrentMinute({ ...currentMinute, title: e.target.value })
                                        }
                                    />
                                </div>
                                <div>
                                    <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                                        تاریخ جلسه *
                                    </label>
                                    <PersianDatePicker
                                        value={currentMinute.date || ''}
                                        onChange={(val) =>
                                            setCurrentMinute({ ...currentMinute, date: val })
                                        }
                                        placeholder="انتخاب تاریخ جلسه"
                                    />
                                </div>
                            </div>

                            {/* Category & Privacy */}
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                                <div>
                                    <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                                        دسته‌بندی موضوعی
                                    </label>
                                    <select
                                        className="w-full px-4 py-2 border rounded-xl dark:bg-slate-700 dark:border-slate-600 dark:text-white focus:outline-none focus:ring-2 focus:ring-emerald-500 text-sm"
                                        value={currentMinute.category || 'عمومی'}
                                        onChange={(e) =>
                                            setCurrentMinute({ ...currentMinute, category: e.target.value })
                                        }
                                    >
                                        <option value="مدیریتی">مدیریتی</option>
                                        <option value="مالی">مالی</option>
                                        <option value="فروش">فروش</option>
                                        <option value="فنی">فنی</option>
                                        <option value="عمومی">عمومی</option>
                                    </select>
                                </div>
                                <div className="flex items-center pt-5">
                                    <label className="flex items-center gap-2.5 cursor-pointer select-none bg-slate-50 dark:bg-slate-900/60 p-2.5 rounded-xl border border-slate-200 dark:border-slate-700 w-full">
                                        <input
                                            type="checkbox"
                                            checked={Boolean(currentMinute.isPrivate)}
                                            onChange={(e) =>
                                                setCurrentMinute({
                                                    ...currentMinute,
                                                    isPrivate: e.target.checked,
                                                })
                                            }
                                            className="w-4 h-4 text-emerald-600 rounded focus:ring-emerald-500 border-slate-300"
                                        />
                                        <div>
                                            <span className="text-sm font-semibold text-slate-700 dark:text-slate-200 block">
                                                جلسه محرمانه / محدود
                                            </span>
                                            <span className="text-[11px] text-slate-400 block">
                                                فقط افراد مجاز انتخابی قادر به مشاهده خواهند بود
                                            </span>
                                        </div>
                                    </label>
                                </div>
                            </div>

                            {/* 1. Attendee Picker from Staff (لیست حاضرین از بین پرسنل) */}
                            <div className="bg-slate-50 dark:bg-slate-900/40 p-4 rounded-xl border border-slate-200 dark:border-slate-700 space-y-3">
                                <div className="flex items-center justify-between">
                                    <label className="text-xs font-bold text-slate-700 dark:text-slate-300 flex items-center gap-1.5">
                                        <UserCheck className="w-4 h-4 text-emerald-600" />
                                        انتخاب حاضرین جلسه از بین پرسنل سازمان:
                                    </label>
                                    <span className="text-xs text-slate-500">
                                        {selectedAttendees.length} نفر انتخاب شده
                                    </span>
                                </div>

                                <input
                                    type="text"
                                    placeholder="جستجوی پرسنل (نام یا سمت)..."
                                    value={attendeeSearch}
                                    onChange={(e) => setAttendeeSearch(e.target.value)}
                                    className="w-full px-3 py-1.5 text-xs bg-white dark:bg-slate-800 border rounded-lg dark:border-slate-600 dark:text-white focus:outline-none focus:ring-1 focus:ring-emerald-500"
                                />

                                <div className="max-h-36 overflow-y-auto flex flex-wrap gap-1.5 p-2 bg-white dark:bg-slate-800 rounded-lg border border-slate-200 dark:border-slate-700">
                                    {filteredStaffForAttendees.map((staff) => {
                                        const name = staff.fullName || staff.full_name || staff.username;
                                        const isSelected = selectedAttendees.includes(name);
                                        return (
                                            <button
                                                type="button"
                                                key={staff.id || staff.username}
                                                onClick={() => toggleAttendee(name)}
                                                className={`text-xs px-2.5 py-1 rounded-lg border transition-all flex items-center gap-1.5 ${
                                                    isSelected
                                                        ? 'bg-emerald-600 text-white border-emerald-600 shadow-sm'
                                                        : 'bg-slate-50 dark:bg-slate-700/60 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-600 hover:bg-slate-100'
                                                }`}
                                            >
                                                {isSelected && <Check className="w-3 h-3" />}
                                                <span>{name}</span>
                                                {staff.roleTitle && (
                                                    <span
                                                        className={`text-[10px] ${
                                                            isSelected ? 'text-emerald-100' : 'text-slate-400'
                                                        }`}
                                                    >
                                                        ({staff.roleTitle})
                                                    </span>
                                                )}
                                            </button>
                                        );
                                    })}
                                    {filteredStaffForAttendees.length === 0 && (
                                        <span className="text-xs text-slate-400 p-2">پرسنلی یافت نشد.</span>
                                    )}
                                </div>
                            </div>

                            {/* 2. External Attendees (حاضرین خارج از سازمان: نام و شماره تماس) */}
                            <div className="bg-amber-50/50 dark:bg-amber-950/20 p-4 rounded-xl border border-amber-200/80 dark:border-amber-800/50 space-y-3">
                                <label className="text-xs font-bold text-amber-900 dark:text-amber-300 flex items-center gap-1.5">
                                    <Building2 className="w-4 h-4 text-amber-600" />
                                    مهمانان و حاضرین خارج از سازمان (نام و شماره تماس):
                                </label>

                                <div className="grid grid-cols-1 sm:grid-cols-12 gap-2">
                                    <div className="sm:col-span-4">
                                        <input
                                            type="text"
                                            placeholder="نام و نام خانوادگی مهمان *"
                                            value={guestName}
                                            onChange={(e) => setGuestName(e.target.value)}
                                            className="w-full px-3 py-1.5 text-xs border rounded-lg bg-white dark:bg-slate-800 dark:border-slate-600 dark:text-white"
                                        />
                                    </div>
                                    <div className="sm:col-span-4">
                                        <input
                                            type="text"
                                            placeholder="شماره تماس (مثال: 09121234567)"
                                            dir="ltr"
                                            value={guestPhone}
                                            onChange={(e) => setGuestPhone(e.target.value)}
                                            className="w-full px-3 py-1.5 text-xs border rounded-lg bg-white dark:bg-slate-800 dark:border-slate-600 dark:text-white font-mono"
                                        />
                                    </div>
                                    <div className="sm:col-span-3">
                                        <input
                                            type="text"
                                            placeholder="شرکت / سمت (اختیاری)"
                                            value={guestNote}
                                            onChange={(e) => setGuestNote(e.target.value)}
                                            className="w-full px-3 py-1.5 text-xs border rounded-lg bg-white dark:bg-slate-800 dark:border-slate-600 dark:text-white"
                                        />
                                    </div>
                                    <div className="sm:col-span-1">
                                        <button
                                            type="button"
                                            onClick={handleAddGuest}
                                            className="w-full h-full min-h-[32px] bg-amber-600 text-white rounded-lg hover:bg-amber-700 flex items-center justify-center transition-colors shadow-sm"
                                            title="افزودن مهمان"
                                        >
                                            <PlusIcon />
                                        </button>
                                    </div>
                                </div>

                                {externalGuests.length > 0 && (
                                    <div className="flex flex-wrap gap-2 pt-1">
                                        {externalGuests.map((g, idx) => (
                                            <span
                                                key={idx}
                                                className="inline-flex items-center gap-2 bg-white dark:bg-slate-800 border border-amber-300 dark:border-amber-700/80 px-2.5 py-1 rounded-lg text-xs shadow-sm text-slate-800 dark:text-slate-200"
                                            >
                                                <span className="font-semibold">{g.name}</span>
                                                {g.phone && (
                                                    <span className="font-mono text-slate-500 text-[11px]" dir="ltr">
                                                        {g.phone}
                                                    </span>
                                                )}
                                                {g.note && (
                                                    <span className="text-slate-400 text-[10px]">({g.note})</span>
                                                )}
                                                <button
                                                    type="button"
                                                    onClick={() => handleRemoveGuest(idx)}
                                                    className="text-red-500 hover:text-red-700 p-0.5"
                                                >
                                                    <X className="w-3.5 h-3.5" />
                                                </button>
                                            </span>
                                        ))}
                                    </div>
                                )}
                            </div>

                            {/* 3. Allowed Personnel for Private Session (انتخاب افراد مجاز از بین پرسنل) */}
                            {currentMinute.isPrivate && (
                                <div className="bg-rose-50/50 dark:bg-rose-950/20 p-4 rounded-xl border border-rose-200 dark:border-rose-800/60 space-y-3">
                                    <div className="flex items-center justify-between">
                                        <label className="text-xs font-bold text-rose-900 dark:text-rose-300 flex items-center gap-1.5">
                                            <Shield className="w-4 h-4 text-rose-600" />
                                            انتخاب پرسنل مجاز به مشاهده صورت‌جلسه:
                                        </label>
                                        <span className="text-xs text-rose-700 dark:text-rose-400">
                                            {selectedAllowedUsers.length} کاربر مجاز
                                        </span>
                                    </div>

                                    <input
                                        type="text"
                                        placeholder="جستجوی پرسنل بر اساس نام، نام کاربری یا سمت..."
                                        value={allowedSearch}
                                        onChange={(e) => setAllowedSearch(e.target.value)}
                                        className="w-full px-3 py-1.5 text-xs bg-white dark:bg-slate-800 border rounded-lg dark:border-slate-600 dark:text-white focus:outline-none focus:ring-1 focus:ring-rose-500"
                                    />

                                    <div className="max-h-36 overflow-y-auto flex flex-wrap gap-1.5 p-2 bg-white dark:bg-slate-800 rounded-lg border border-rose-200 dark:border-rose-700">
                                        {filteredStaffForAllowed.map((staff) => {
                                            const uname = staff.username.toLowerCase();
                                            const isSelected = selectedAllowedUsers.includes(uname);
                                            const name = staff.fullName || staff.full_name || staff.username;
                                            return (
                                                <button
                                                    type="button"
                                                    key={staff.id || staff.username}
                                                    onClick={() => toggleAllowedUser(uname)}
                                                    className={`text-xs px-2.5 py-1 rounded-lg border transition-all flex items-center gap-1.5 ${
                                                        isSelected
                                                            ? 'bg-rose-600 text-white border-rose-600 shadow-sm'
                                                            : 'bg-slate-50 dark:bg-slate-700/60 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-600 hover:bg-slate-100'
                                                    }`}
                                                >
                                                    {isSelected && <Check className="w-3 h-3" />}
                                                    <span>{name}</span>
                                                    <span className="text-[10px] opacity-75 font-mono">
                                                        ({uname})
                                                    </span>
                                                </button>
                                            );
                                        })}
                                        {filteredStaffForAllowed.length === 0 && (
                                            <span className="text-xs text-slate-400 p-2">کاربری یافت نشد.</span>
                                        )}
                                    </div>
                                    <p className="text-[11px] text-slate-500 dark:text-slate-400">
                                        نکته: مدیران ارشد و ثبت‌کننده جلسه همیشه به این صورت‌جلسه دسترسی دارند.
                                    </p>
                                </div>
                            )}

                            {/* Decisions & Notes */}
                            <div>
                                <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                                    شرح مذاکرات، مصوبات و تصمیمات جلسه *
                                </label>
                                <textarea
                                    rows={5}
                                    placeholder="شرح کامل تصمیمات اتخاذ شده، وظایف محوله، مسئولین پیگیری و مصوبات جلسه..."
                                    className="w-full px-4 py-2 border rounded-xl dark:bg-slate-700 dark:border-slate-600 dark:text-white focus:outline-none focus:ring-2 focus:ring-emerald-500 text-sm leading-relaxed"
                                    value={currentMinute.decisions || ''}
                                    onChange={(e) =>
                                        setCurrentMinute({ ...currentMinute, decisions: e.target.value })
                                    }
                                ></textarea>
                            </div>
                        </div>

                        <div className="flex justify-end gap-3 mt-4 pt-3 border-t dark:border-slate-700 flex-shrink-0">
                            <button
                                type="button"
                                onClick={() => setIsModalOpen(false)}
                                className="px-4 py-2 text-slate-500 hover:bg-slate-100 rounded-xl dark:text-slate-300 dark:hover:bg-slate-700 font-medium transition-colors"
                            >
                                انصراف
                            </button>
                            <button
                                type="button"
                                onClick={handleSave}
                                className="px-6 py-2 bg-emerald-600 text-white rounded-xl hover:bg-emerald-700 font-medium shadow-sm transition-colors"
                            >
                                ذخیره صورت‌جلسه
                            </button>
                        </div>
                    </div>
                </div>
            )}
            {toast && <Toast message={toast.message} type={toast.type} onClose={() => setToast(null)} />}
        </div>
    );
};

export default MeetingMinutesPage;
