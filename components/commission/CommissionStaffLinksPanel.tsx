import React, { useEffect, useMemo, useState } from 'react';
import {
    Link2,
    Trash2,
    Plus,
    Search,
    UserCheck,
    AlertCircle,
    CheckCircle2,
    Users,
} from 'lucide-react';
import {
    CommissionStaffLink,
    LinkableUser,
    deleteStaffLink,
    getLinkableUsers,
    getStaffLinks,
    saveStaffLink,
} from '../../services/commissionServerClient';

interface Props {
    knownPersonnelNames: string[];
}

export const CommissionStaffLinksPanel: React.FC<Props> = ({ knownPersonnelNames }) => {
    const [links, setLinks] = useState<CommissionStaffLink[]>([]);
    const [users, setUsers] = useState<LinkableUser[]>([]);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState<string | null>(null);
    const [notice, setNotice] = useState<string | null>(null);
    const [personnelName, setPersonnelName] = useState('');
    const [selectedUsername, setSelectedUsername] = useState('');
    const [search, setSearch] = useState('');
    const [saving, setSaving] = useState(false);

    const loadAll = async () => {
        setLoading(true);
        setError(null);
        try {
            const [l, u] = await Promise.all([getStaffLinks(), getLinkableUsers()]);
            setLinks(l);
            setUsers(u);
        } catch (err: any) {
            setError(err?.message || 'خطا در بارگذاری اطلاعات اتصال کاربران');
        } finally {
            setLoading(false);
        }
    };

    useEffect(() => {
        loadAll();
    }, []);

    const linkedNormalizedSet = useMemo(
        () => new Set(links.map((l) => l.personnelName.trim().toLowerCase())),
        [links]
    );

    const unlinkedSuggestions = useMemo(
        () =>
            Array.from(new Set(knownPersonnelNames.map((n) => n.trim()).filter(Boolean)))
                .filter((n) => !linkedNormalizedSet.has(n.toLowerCase()))
                .slice(0, 30),
        [knownPersonnelNames, linkedNormalizedSet]
    );

    const filteredLinks = useMemo(() => {
        const q = search.trim().toLowerCase();
        if (!q) return links;
        return links.filter(
            (l) =>
                l.personnelName.toLowerCase().includes(q) ||
                l.username.toLowerCase().includes(q) ||
                l.userFullName.toLowerCase().includes(q)
        );
    }, [links, search]);

    const handleSave = async (e: React.FormEvent) => {
        e.preventDefault();
        const name = personnelName.trim();
        const user = users.find((u) => u.username === selectedUsername);
        if (!name || !user) {
            setError('لطفاً نام کارشناس فروش و حساب کاربری متناظر را انتخاب کنید.');
            return;
        }
        setSaving(true);
        setError(null);
        setNotice(null);
        try {
            await saveStaffLink({
                personnelName: name,
                userId: user.id,
                username: user.username,
                userFullName: user.fullName || user.username,
            });
            setPersonnelName('');
            setSelectedUsername('');
            setNotice(`«${name}» با موفقیت به حساب «${user.fullName || user.username}» متصل شد.`);
            await loadAll();
        } catch (err: any) {
            setError(err?.message || 'خطا در ذخیره اتصال');
        } finally {
            setSaving(false);
        }
    };

    const handleDelete = async (link: CommissionStaffLink) => {
        setError(null);
        setNotice(null);
        try {
            await deleteStaffLink(link.id);
            setNotice(`اتصال «${link.personnelName}» حذف شد.`);
            await loadAll();
        } catch (err: any) {
            setError(err?.message || 'خطا در حذف اتصال');
        }
    };

    return (
        <div className="space-y-6" dir="rtl">
            <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-sm">
                <h2 className="text-lg font-extrabold text-slate-900 flex items-center gap-2">
                    <Link2 className="w-5 h-5 text-indigo-600" />
                    اتصال نام کارشناسان فروش به کاربران سیستم
                </h2>
                <p className="text-xs text-slate-500 mt-1">
                    با اتصال نام پرسنل ثبت‌شده در معاملات به نام کاربری آن‌ها، هر کارشناس دقیقاً معاملات و کارنامه خودش را می‌بیند.
                </p>

                {error && (
                    <div className="mt-4 bg-rose-50 border border-rose-200 text-rose-700 rounded-xl p-3 text-xs flex items-center gap-2">
                        <AlertCircle className="w-4 h-4 shrink-0" />
                        {error}
                    </div>
                )}
                {notice && (
                    <div className="mt-4 bg-emerald-50 border border-emerald-200 text-emerald-700 rounded-xl p-3 text-xs flex items-center gap-2">
                        <CheckCircle2 className="w-4 h-4 shrink-0" />
                        {notice}
                    </div>
                )}

                <form onSubmit={handleSave} className="mt-5 grid grid-cols-1 md:grid-cols-3 gap-3 items-end">
                    <div>
                        <label className="block text-xs font-bold text-slate-700 mb-1">
                            نام کارشناس در شیت کمیسیون / سفارش
                        </label>
                        <input
                            type="text"
                            value={personnelName}
                            onChange={(e) => setPersonnelName(e.target.value)}
                            placeholder="مثلاً: علی محمدی"
                            className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
                        />
                    </div>

                    <div>
                        <label className="block text-xs font-bold text-slate-700 mb-1">
                            حساب کاربری سیستم
                        </label>
                        <select
                            value={selectedUsername}
                            onChange={(e) => setSelectedUsername(e.target.value)}
                            className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500 bg-white"
                        >
                            <option value="">انتخاب کاربر...</option>
                            {users.map((u) => (
                                <option key={u.id} value={u.username}>
                                    {u.fullName || u.username} ({u.username})
                                </option>
                            ))}
                        </select>
                    </div>

                    <button
                        type="submit"
                        disabled={saving}
                        className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 disabled:bg-indigo-300 text-white text-sm font-bold transition shadow-sm"
                    >
                        <Plus className="w-4 h-4" />
                        {saving ? 'در حال ثبت...' : 'ایجاد / بروزرسانی اتصال'}
                    </button>
                </form>

                {unlinkedSuggestions.length > 0 && (
                    <div className="mt-4 pt-4 border-t border-slate-100">
                        <div className="text-[11px] font-bold text-slate-500 mb-2">
                            نام‌های یافت‌شده در معاملات که هنوز به کاربر متصل نشده‌اند (کلیک کنید):
                        </div>
                        <div className="flex flex-wrap gap-1.5">
                            {unlinkedSuggestions.map((n) => (
                                <button
                                    key={n}
                                    type="button"
                                    onClick={() => setPersonnelName(n)}
                                    className="px-2.5 py-1 rounded-lg bg-amber-50 hover:bg-amber-100 text-amber-800 border border-amber-200 text-xs font-semibold transition"
                                >
                                    {n}
                                </button>
                            ))}
                        </div>
                    </div>
                )}
            </div>

            {/* Active Links Table */}
            <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-sm">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-4">
                    <h3 className="text-sm font-extrabold text-slate-800 flex items-center gap-2">
                        <Users className="w-4 h-4 text-emerald-600" />
                        اتصالات فعال ({links.length})
                    </h3>
                    <div className="relative">
                        <Search className="w-3.5 h-3.5 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2" />
                        <input
                            type="text"
                            value={search}
                            onChange={(e) => setSearch(e.target.value)}
                            placeholder="جستجو..."
                            className="pr-8 pl-3 py-1.5 rounded-xl border border-slate-200 text-xs focus:outline-none focus:ring-2 focus:ring-indigo-500"
                        />
                    </div>
                </div>

                {loading ? (
                    <div className="py-8 text-center text-slate-400 text-xs">در حال بارگذاری...</div>
                ) : (
                    <div className="overflow-x-auto">
                        <table className="w-full text-xs text-right">
                            <thead>
                                <tr className="bg-slate-50 border-b border-slate-200 text-slate-600">
                                    <th className="py-2.5 px-3 font-bold">نام کارشناس فروش</th>
                                    <th className="py-2.5 px-3 font-bold">کاربر متصل</th>
                                    <th className="py-2.5 px-3 font-bold">نام کاربری</th>
                                    <th className="py-2.5 px-3 font-bold">ثبت‌شده توسط</th>
                                    <th className="py-2.5 px-3 font-bold text-center">عملیات</th>
                                </tr>
                            </thead>
                            <tbody className="divide-y divide-slate-100">
                                {filteredLinks.length === 0 ? (
                                    <tr>
                                        <td colSpan={5} className="py-8 text-center text-slate-400">
                                            هنوز اتصالی ثبت نشده است.
                                        </td>
                                    </tr>
                                ) : (
                                    filteredLinks.map((link) => (
                                        <tr key={link.id} className="hover:bg-slate-50">
                                            <td className="py-2.5 px-3 font-extrabold text-slate-800">
                                                {link.personnelName}
                                            </td>
                                            <td className="py-2.5 px-3 text-emerald-700 font-bold flex items-center gap-1.5">
                                                <UserCheck className="w-3.5 h-3.5" />
                                                {link.userFullName}
                                            </td>
                                            <td className="py-2.5 px-3 font-mono text-slate-500">{link.username}</td>
                                            <td className="py-2.5 px-3 text-slate-400">{link.linkedBy || '—'}</td>
                                            <td className="py-2.5 px-3 text-center">
                                                <button
                                                    onClick={() => handleDelete(link)}
                                                    className="p-1.5 rounded-lg text-rose-600 hover:bg-rose-50 transition"
                                                    title="حذف اتصال"
                                                >
                                                    <Trash2 className="w-4 h-4" />
                                                </button>
                                            </td>
                                        </tr>
                                    ))
                                )}
                            </tbody>
                        </table>
                    </div>
                )}
            </div>
        </div>
    );
};
