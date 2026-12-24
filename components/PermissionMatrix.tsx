import React, { useState, useMemo } from 'react';
import type { Permission, AppModule, ActionType } from '../types';
import { 
    Users, 
    FileText, 
    Car, 
    TrendingUp, 
    ShoppingBag, 
    LogOut, 
    Truck, 
    Warehouse, 
    Bell, 
    Clock,
    BarChart3, 
    Settings, 
    Check,
    Landmark,
    Network,
    ClipboardCheck,
    Handshake,
    Banknote,
    MessageSquareWarning,
    ClipboardList,
    Shield,
    Megaphone,
    Calculator,
    Timer,
    CalendarDays,
    Award,
    Package,
    CarFront,
    Search,
    CheckSquare
} from 'lucide-react';

interface PermissionMatrixProps {
    permissions: Permission[];
    onChange: (updatedPermissions: Permission[]) => void;
}

type CategoryKey = 'ALL' | 'crm' | 'sales' | 'inventory' | 'hr' | 'system';

interface ModuleMeta {
    key: AppModule;
    label: string;
    description: string;
    icon: React.ReactNode;
    category: Exclude<CategoryKey, 'ALL'>;
}

export const ALL_MODULES_META: ModuleMeta[] = [
    // CRM
    { key: 'users', label: 'مشتریان و لیدها', description: 'ثبت، ویرایش و پیگیری مخاطبان CRM', icon: <Users className="w-4 h-4" />, category: 'crm' },
    { key: 'customer-club', label: 'باشگاه مشتریان', description: 'بخش‌بندی و وفادارسازی مشتریان ویژه', icon: <Award className="w-4 h-4" />, category: 'crm' },
    { key: 'notification-center', label: 'مرکز اعلان‌ها و پیام‌ها', description: 'پیامک، بله و ارسال اعلان به مشتریان', icon: <Bell className="w-4 h-4" />, category: 'crm' },
    { key: 'poll', label: 'نظرسنجی مشتریان', description: 'مدیریت سوالات و نتایج نظرسنجی', icon: <ClipboardList className="w-4 h-4" />, category: 'crm' },
    // Sales
    { key: 'conditions', label: 'شرایط فروش', description: 'مدیریت طرح‌های اقساطی و نقدی', icon: <FileText className="w-4 h-4" />, category: 'sales' },
    { key: 'cars', label: 'کاتالوگ خودروها', description: 'مشخصات فنی و گالری محصولات', icon: <Car className="w-4 h-4" />, category: 'sales' },
    { key: 'used-cars', label: 'خودروهای کارکرده', description: 'ثبت و فروش خودروهای کارکرده', icon: <CarFront className="w-4 h-4" />, category: 'sales' },
    { key: 'prices', label: 'قیمت روز بازار', description: 'استعلام و به‌روزرسانی نرخ‌های روزانه', icon: <TrendingUp className="w-4 h-4" />, category: 'sales' },
    { key: 'orders', label: 'سفارشات فروش', description: 'قراردادها و پیش‌فاکتورهای تحویل', icon: <ShoppingBag className="w-4 h-4" />, category: 'sales' },
    { key: 'bank-letter', label: 'اسناد و قراردادها', description: 'قرارداد صلح، نامه بانک، لیزینگ و قولنامه', icon: <Landmark className="w-4 h-4" />, category: 'sales' },
    { key: 'commission', label: 'پورسانت و کمیسیون', description: 'محاسبه و گزارش کمیسیون فروش', icon: <Calculator className="w-4 h-4" />, category: 'sales' },
    { key: 'announcements', label: 'اطلاعیه‌ها و بخشنامه‌ها', description: 'ابلاغیه‌ها و بخشنامه‌های داخلی و فروش', icon: <Bell className="w-4 h-4" />, category: 'sales' },
    { key: 'advertising-report', label: 'تبلیغات و کمپین‌ها', description: 'گزارش کمپین‌های تبلیغاتی و بازاریابی', icon: <Megaphone className="w-4 h-4" />, category: 'sales' },
    { key: 'collaboration', label: 'نمایشگاه‌های همکار', description: 'مدیریت شبکه همکاران و واسطه‌ها', icon: <Handshake className="w-4 h-4" />, category: 'sales' },
    { key: 'collaboration-cars', label: 'خودروهای همکاران', description: 'لیست موجودی خودروی همکاران', icon: <Car className="w-4 h-4" />, category: 'sales' },
    // Inventory
    { key: 'vehicle-exit', label: 'فرم خروج خودرو', description: 'مجوز ترخیص و خروج از نمایندگی', icon: <LogOut className="w-4 h-4" />, category: 'inventory' },
    { key: 'zero-car-delivery', label: 'ورود و خروج خودروها', description: 'ثبت ورود، خروج و تحویل خودروهای صفر', icon: <Truck className="w-4 h-4" />, category: 'inventory' },
    { key: 'inventory', label: 'موجودی و پارکینگ', description: 'رهگیری خودروهای موجود در نمایشگاه', icon: <Warehouse className="w-4 h-4" />, category: 'inventory' },
    { key: 'storage-center', label: 'انبار مرکزی و گردش کالا', description: 'مدیریت کالاها، تجهیزات و تراکنش‌های انبار', icon: <Package className="w-4 h-4" />, category: 'inventory' },
    // HR & Admin
    { key: 'attendance', label: 'حضور و غیاب', description: 'تردد و کارکرد روزانه و ماهانه پرسنل', icon: <Clock className="w-4 h-4" />, category: 'hr' },
    { key: 'leave-requests', label: 'درخواست مرخصی', description: 'ثبت، بررسی و تایید مرخصی‌ها', icon: <CalendarDays className="w-4 h-4" />, category: 'hr' },
    { key: 'overtime', label: 'اضافه‌کاری', description: 'ثبت و تایید ساعات اضافه‌کاری', icon: <Timer className="w-4 h-4" />, category: 'hr' },
    { key: 'salary-advance', label: 'مساعده حقوق', description: 'درخواست و پیگیری مساعده پرسنل', icon: <Banknote className="w-4 h-4" />, category: 'hr' },
    { key: 'org-chart', label: 'چارت سازمانی', description: 'ساختار گرافیکی سمت‌ها و اتصال پرسنل', icon: <Network className="w-4 h-4" />, category: 'hr' },
    { key: 'activity-management', label: 'مدیریت و ثبت فعالیت‌ها', description: 'ثبت کارها، مأموریت‌ها و نفر-ساعت پروژه‌ها', icon: <ClipboardCheck className="w-4 h-4" />, category: 'hr' },
    { key: 'corrective-actions', label: 'اقدامات اصلاحی', description: 'ثبت عدم انطباق‌ها و پیگیری اصلاحات', icon: <CheckSquare className="w-4 h-4" />, category: 'hr' },
    { key: 'meeting-minutes', label: 'صورتجلسات', description: 'ثبت مصوبات جلسات و پیگیری اقدامات', icon: <FileText className="w-4 h-4" />, category: 'hr' },
    { key: 'anonymous-feedback', label: 'صدای همکار (ناشناس)', description: 'پیشنهادات و انتقادات محرمانه پرسنل', icon: <MessageSquareWarning className="w-4 h-4" />, category: 'hr' },
    // System
    { key: 'reports', label: 'گزارشات و آمار', description: 'داشبوردهای مدیریتی و تحلیلی', icon: <BarChart3 className="w-4 h-4" />, category: 'system' },
    { key: 'access-control', label: 'مدیریت دسترسی کاربران', description: 'تعریف نقش‌ها، دسترسی‌ها و ریست رمز', icon: <Shield className="w-4 h-4" />, category: 'system' },
    { key: 'settings', label: 'تنظیمات سامانه', description: 'پیکربندی عمومی و اتصال سرور', icon: <Settings className="w-4 h-4" />, category: 'system' },
];

const CATEGORY_TABS: { key: CategoryKey; label: string }[] = [
    { key: 'ALL', label: 'همه' },
    { key: 'crm', label: 'CRM' },
    { key: 'sales', label: 'فروش' },
    { key: 'inventory', label: 'انبار' },
    { key: 'hr', label: 'اداری و منابع انسانی' },
    { key: 'system', label: 'سیستم' },
];

const ACTIONS: { key: ActionType; label: string }[] = [
    { key: 'view', label: 'مشاهده' },
    { key: 'add', label: 'افزودن' },
    { key: 'edit', label: 'ویرایش' },
    { key: 'delete', label: 'حذف' },
];

const PermissionMatrix: React.FC<PermissionMatrixProps> = ({ permissions, onChange }) => {
    const [filterCategory, setFilterCategory] = useState<CategoryKey>('ALL');
    const [searchQuery, setSearchQuery] = useState('');

    const hasPermission = (module: AppModule, action: ActionType) => {
        const perm = permissions.find(p => p.module === module);
        return perm?.actions.includes(action) || false;
    };

    const handleToggle = (module: AppModule, action: ActionType) => {
        const updatedPermissions: Permission[] = JSON.parse(JSON.stringify(permissions));
        let modulePerm = updatedPermissions.find((p) => p.module === module);

        if (!modulePerm) {
            modulePerm = { module, actions: [] };
            updatedPermissions.push(modulePerm);
        }

        const actionIndex = modulePerm.actions.indexOf(action);
        if (actionIndex > -1) {
            modulePerm.actions.splice(actionIndex, 1);
        } else {
            modulePerm.actions.push(action);
        }
        
        onChange(updatedPermissions.filter((p) => p.actions.length > 0));
    };

    const handleToggleAllRow = (module: AppModule, enable: boolean) => {
        const updatedPermissions: Permission[] = JSON.parse(JSON.stringify(permissions));
        let modulePerm = updatedPermissions.find((p) => p.module === module);

        if (enable) {
            const allActions: ActionType[] = ['view', 'add', 'edit', 'delete'];
            if (modulePerm) {
                modulePerm.actions = allActions;
            } else {
                updatedPermissions.push({ module, actions: allActions });
            }
        } else {
            if (modulePerm) {
                modulePerm.actions = [];
            }
        }
        onChange(updatedPermissions.filter((p) => p.actions.length > 0));
    };

    const handleGrantAll = () => {
        const all: Permission[] = ALL_MODULES_META.map(m => ({
            module: m.key,
            actions: ['view', 'add', 'edit', 'delete']
        }));
        onChange(all);
    };

    const handleGrantViewOnly = () => {
        const viewOnly: Permission[] = ALL_MODULES_META.map(m => ({
            module: m.key,
            actions: ['view']
        }));
        onChange(viewOnly);
    };

    const handleClearAll = () => {
        onChange([]);
    };

    const displayedModules = useMemo(() => {
        const q = searchQuery.trim().toLowerCase();
        return ALL_MODULES_META.filter(m => {
            if (filterCategory !== 'ALL' && m.category !== filterCategory) return false;
            if (!q) return true;
            return (
                m.label.toLowerCase().includes(q) ||
                m.description.toLowerCase().includes(q) ||
                m.key.toLowerCase().includes(q)
            );
        });
    }, [filterCategory, searchQuery]);

    const activeModuleCount = permissions.filter(p => p.actions.length > 0).length;

    return (
        <div className="space-y-3">
            {/* Search & Quick Action Bar */}
            <div className="p-3 bg-slate-50 dark:bg-slate-900/60 rounded-xl border border-slate-200 dark:border-slate-700 space-y-2.5 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5 flex-wrap">
                        <button
                            type="button"
                            onClick={handleGrantAll}
                            className="px-2.5 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white font-bold rounded-lg transition-colors flex items-center gap-1"
                        >
                            <Check className="w-3.5 h-3.5" />
                            <span>انتخاب همه</span>
                        </button>
                        <button
                            type="button"
                            onClick={handleGrantViewOnly}
                            className="px-2.5 py-1.5 bg-sky-600 hover:bg-sky-700 text-white font-bold rounded-lg transition-colors"
                        >
                            فقط مشاهده
                        </button>
                        <button
                            type="button"
                            onClick={handleClearAll}
                            className="px-2.5 py-1.5 bg-slate-200 hover:bg-slate-300 dark:bg-slate-700 dark:hover:bg-slate-600 text-slate-700 dark:text-slate-200 font-bold rounded-lg transition-colors"
                        >
                            لغو همه
                        </button>
                        <span className="text-[11px] text-slate-500 dark:text-slate-400 mr-1">
                            ({activeModuleCount} از {ALL_MODULES_META.length} ماژول فعال)
                        </span>
                    </div>

                    <div className="relative w-full sm:w-52">
                        <Search className="w-3.5 h-3.5 text-slate-400 absolute right-2.5 top-1/2 -translate-y-1/2" />
                        <input
                            type="text"
                            value={searchQuery}
                            onChange={(e) => setSearchQuery(e.target.value)}
                            placeholder="جستجو در ماژول‌ها..."
                            className="w-full pr-8 pl-3 py-1.5 text-[11px] rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-800 dark:text-white outline-none focus:ring-2 focus:ring-indigo-500"
                        />
                    </div>
                </div>

                <div className="flex flex-wrap items-center gap-1">
                    {CATEGORY_TABS.map(cat => (
                        <button
                            key={cat.key}
                            type="button"
                            onClick={() => setFilterCategory(cat.key)}
                            className={`px-2.5 py-1 rounded-md font-bold text-[11px] transition-colors ${
                                filterCategory === cat.key
                                    ? 'bg-indigo-600 text-white shadow-xs'
                                    : 'text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200 bg-white/70 dark:bg-slate-800/70'
                            }`}
                        >
                            {cat.label}
                        </button>
                    ))}
                </div>
            </div>

            {/* Table */}
            <div className="border border-slate-200 dark:border-slate-700 rounded-xl overflow-hidden max-h-96 overflow-y-auto">
                <table className="w-full text-sm text-right">
                    <thead className="bg-slate-50 dark:bg-slate-800 border-b border-slate-200 dark:border-slate-700 sticky top-0 z-10">
                        <tr>
                            <th className="px-4 py-3 text-slate-700 dark:text-slate-300 font-bold w-2/5">بخش / ماژول</th>
                            {ACTIONS.map(action => (
                                <th key={action.key} className="px-2 py-3 text-center text-slate-600 dark:text-slate-400 font-medium text-xs">
                                    {action.label}
                                </th>
                            ))}
                            <th className="px-2 py-3 text-center text-slate-600 dark:text-slate-400 font-medium text-xs w-12">کل</th>
                        </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-700 bg-white dark:bg-slate-900">
                        {displayedModules.map(module => {
                            const modulePerms = permissions.find(p => p.module === module.key);
                            const allChecked = modulePerms ? modulePerms.actions.length === 4 : false;
                            return (
                                <tr key={module.key} className="hover:bg-slate-50 dark:hover:bg-slate-800/50 transition-colors">
                                    <td className="px-4 py-2.5">
                                        <div className="flex items-center gap-2.5 text-slate-800 dark:text-slate-200">
                                            <span className="p-1.5 rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400 shrink-0">
                                                {module.icon}
                                            </span>
                                            <div>
                                                <span className="font-bold text-xs block leading-tight">{module.label}</span>
                                                <span className="text-[11px] text-slate-400 hidden sm:block leading-tight mt-0.5">{module.description}</span>
                                            </div>
                                        </div>
                                    </td>
                                    {ACTIONS.map(action => (
                                        <td key={action.key} className="px-2 py-2 text-center">
                                            <input
                                                type="checkbox"
                                                checked={hasPermission(module.key, action.key)}
                                                onChange={() => handleToggle(module.key, action.key)}
                                                className="w-4 h-4 text-emerald-600 rounded border-slate-300 dark:border-slate-600 focus:ring-emerald-500 cursor-pointer"
                                            />
                                        </td>
                                    ))}
                                    <td className="px-2 py-2 text-center">
                                        <input 
                                            type="checkbox"
                                            checked={allChecked}
                                            onChange={(e) => handleToggleAllRow(module.key, e.target.checked)}
                                            className="w-4 h-4 text-indigo-600 rounded border-slate-300 dark:border-slate-600 focus:ring-indigo-500 cursor-pointer"
                                        />
                                    </td>
                                </tr>
                            );
                        })}
                        {displayedModules.length === 0 && (
                            <tr>
                                <td colSpan={6} className="text-center py-8 text-xs text-slate-400">
                                    ماژولی مطابق جستجو یافت نشد.
                                </td>
                            </tr>
                        )}
                    </tbody>
                </table>
            </div>
        </div>
    );
};

export default PermissionMatrix;
