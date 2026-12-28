import { db } from '../services/db';
import { syncCollectionToMysql } from '../services/mysqlAppStoreClient';
import type {
    ActivityLogEntry,
    ActivityProject,
    ActivityTask,
    OrgChartNode,
    StaffUser,
    UserRoleDefinition,
} from '../types';
import {
    DEFAULT_SYSTEM_ROLES,
    findRoleById,
    normalizeRoleId,
    resolveUserRole,
} from './roleDefinitions';

declare const moment: any;

export const ORG_CHART_UPDATED_EVENT = 'autolead_org_chart_updated';
export const ACCESS_CONTROL_UPDATED_EVENT = 'autolead_access_control_updated';
export const ACTIVITY_DATA_UPDATED_EVENT = 'autolead_activity_data_updated';

export const emitAccessControlUpdated = () => {
    try {
        window.dispatchEvent(new CustomEvent(ACCESS_CONTROL_UPDATED_EVENT));
    } catch {
        // ignore
    }
};

// Iranian Labor Law (قانون کار جمهوری اسلامی ایران - ماده ۵۱) & International PMI/ISO Standards
export const IRAN_STANDARD_WEEKLY_HOURS = 44; // سقف ساعت کار عادی هفتگی
export const IRAN_STANDARD_WEEKLY_MINUTES = 44 * 60; // 2640 دقیقه
export const IRAN_STANDARD_DAILY_6DAY_MINUTES = 7 * 60 + 20; // ۷ ساعت و ۲۰ دقیقه (شنبه تا پنجشنبه)
export const IRAN_STANDARD_DAILY_5DAY_MINUTES = 8 * 60; // ۸ ساعت (شنبه تا چهارشنبه)

const LS_KEYS = {
    ORG_NODES: 'autolead_org_chart_nodes_v1',
    PROJECTS: 'autolead_activity_projects_v1',
    TASKS: 'autolead_activity_tasks_v1',
    LOGS: 'autolead_activity_logs_v1',
    ACTIVE_TIMER: 'autolead_activity_active_timer_v1',
};

export interface ActiveWorkTimer {
    startedAtMs: number;
    taskId?: string;
    taskCode?: string;
    taskTitle: string;
    projectId: string;
    department: string;
    activityType: ActivityLogEntry['activityType'];
    workLocation: ActivityLogEntry['workLocation'];
    username: string;
}

export interface ActivityPresetItem {
    title: string;
    activityType: ActivityLogEntry['activityType'];
    workLocation: ActivityLogEntry['workLocation'];
    defaultProjectId: string;
    isUserProvided?: boolean;
}

export interface ActivityPresetCategory {
    id: string;
    title: string;
    subtitle: string;
    color: string;
    department: string;
    items: ActivityPresetItem[];
}

/**
 * دسته‌بندی استاندارد فعالیت‌ها و مأموریت‌های پرسنل نمایشگاه و مجموعه خودرویی
 * شامل تمام موارد اعلام‌شده + موارد تکمیلی مرتبط با اتصال خودکار به پروژه و نوع مأموریت
 */
export const ACTIVITY_PRESET_CATEGORIES: ActivityPresetCategory[] = [
    {
        id: 'cat_sales_sourcing',
        title: 'تأمین، مذاکره و فروش خودرو',
        subtitle: 'یافتن خودرو، مذاکره خرید/فروش/کارخانه و تحقیق بازار',
        color: 'sky',
        department: 'فروش و ارتباط با مشتری',
        items: [
            { title: 'یافتن خودرو', activityType: 'TASK', workLocation: 'ONSITE', defaultProjectId: 'prj_sales_crm', isUserProvided: true },
            { title: 'مذاکره با خریدار', activityType: 'TASK', workLocation: 'ONSITE', defaultProjectId: 'prj_sales_crm', isUserProvided: true },
            { title: 'مذاکره با فروشنده', activityType: 'TASK', workLocation: 'ONSITE', defaultProjectId: 'prj_sales_crm', isUserProvided: true },
            { title: 'مذاکره با کارخانه', activityType: 'FOLLOW_UP', workLocation: 'ONSITE', defaultProjectId: 'prj_sales_crm', isUserProvided: true },
            { title: 'تحقیق میدانی', activityType: 'MISSION', workLocation: 'FIELD_MISSION', defaultProjectId: 'prj_sales_crm', isUserProvided: true },
            { title: 'پیگیری سرنخ‌ها و تماس با مشتریان (CRM)', activityType: 'FOLLOW_UP', workLocation: 'ONSITE', defaultProjectId: 'prj_sales_crm' },
            { title: 'استعلام قیمت روز و ارزیابی بازار خودرو', activityType: 'TASK', workLocation: 'ONSITE', defaultProjectId: 'prj_sales_crm' },
        ],
    },
    {
        id: 'cat_docs_leasing',
        title: 'اسناد، قراردادها و پرونده‌های لیزینگ',
        subtitle: 'قرارداد، حواله، قولنامه، لیزینگ، سیگما و امور دفتری اسناد',
        color: 'indigo',
        department: 'مالی، اسناد و لیزینگ',
        items: [
            { title: 'تنظیم قرارداد / حواله / قولنامه', activityType: 'TASK', workLocation: 'ONSITE', defaultProjectId: 'prj_finance_leasing', isUserProvided: true },
            { title: 'تنظیم سند لیزینگ', activityType: 'TASK', workLocation: 'ONSITE', defaultProjectId: 'prj_finance_leasing', isUserProvided: true },
            { title: 'تنظیم سند سیگما', activityType: 'TASK', workLocation: 'ONSITE', defaultProjectId: 'prj_finance_leasing', isUserProvided: true },
            { title: 'تنظیم سند و امور دفتری', activityType: 'TASK', workLocation: 'ONSITE', defaultProjectId: 'prj_finance_leasing', isUserProvided: true },
            { title: 'بررسی و تکمیل مدارک احراز هویت و پرونده', activityType: 'TASK', workLocation: 'ONSITE', defaultProjectId: 'prj_finance_leasing' },
            { title: 'تنظیم نامه بانک و پیگیری تسهیلات', activityType: 'FOLLOW_UP', workLocation: 'ONSITE', defaultProjectId: 'prj_finance_leasing' },
        ],
    },
    {
        id: 'cat_admin_gov_bank',
        title: 'امور بانکی و مراجعات اداری و قانونی',
        subtitle: 'بانک، دفترخانه اسناد رسمی، پیشخوان، بیمه، دارایی و سایر ادارات',
        color: 'purple',
        department: 'امور اداری و منابع انسانی',
        items: [
            { title: 'انجام فعالیت بانکی', activityType: 'MISSION', workLocation: 'FIELD_MISSION', defaultProjectId: 'prj_finance_leasing', isUserProvided: true },
            { title: 'مراجعه به دفتر ثبت اسناد رسمی', activityType: 'MISSION', workLocation: 'FIELD_MISSION', defaultProjectId: 'prj_finance_leasing', isUserProvided: true },
            { title: 'مراجعه به مرکز پیشخوان', activityType: 'MISSION', workLocation: 'FIELD_MISSION', defaultProjectId: 'prj_hr_admin', isUserProvided: true },
            { title: 'مراجعه به بیمه', activityType: 'MISSION', workLocation: 'FIELD_MISSION', defaultProjectId: 'prj_finance_leasing', isUserProvided: true },
            { title: 'مراجعه به دارایی', activityType: 'MISSION', workLocation: 'FIELD_MISSION', defaultProjectId: 'prj_finance_leasing', isUserProvided: true },
            { title: 'مراجعه به ادارات', activityType: 'MISSION', workLocation: 'FIELD_MISSION', defaultProjectId: 'prj_hr_admin', isUserProvided: true },
            { title: 'پرداخت مالیات نقل‌وانتقال، عوارض و مفاصاحساب', activityType: 'MISSION', workLocation: 'FIELD_MISSION', defaultProjectId: 'prj_finance_leasing' },
            { title: 'کنترل واریزی‌ها، چک و تسویه‌حساب مالی', activityType: 'TASK', workLocation: 'ONSITE', defaultProjectId: 'prj_finance_leasing' },
        ],
    },
    {
        id: 'cat_vehicle_ops',
        title: 'کارشناسی، لجستیک، خدمات و تحویل خودرو',
        subtitle: 'کارشناسی، تعویض پلاک، تعمیرگاه، کارواش، انتقال و تحویل خودرو',
        color: 'emerald',
        department: 'تحویل، انبار و کارشناسی',
        items: [
            { title: 'کارشناسی خودرو', activityType: 'TASK', workLocation: 'ONSITE', defaultProjectId: 'prj_delivery_ops', isUserProvided: true },
            { title: 'تعویض پلاک', activityType: 'MISSION', workLocation: 'FIELD_MISSION', defaultProjectId: 'prj_delivery_ops', isUserProvided: true },
            { title: 'انتقال خودرو از انبار به نمایشگاه', activityType: 'MISSION', workLocation: 'FIELD_MISSION', defaultProjectId: 'prj_delivery_ops', isUserProvided: true },
            { title: 'رفتن به تعمیرگاه و مرکز خدمات', activityType: 'MISSION', workLocation: 'FIELD_MISSION', defaultProjectId: 'prj_delivery_ops', isUserProvided: true },
            { title: 'کارواش خودرو', activityType: 'MISSION', workLocation: 'FIELD_MISSION', defaultProjectId: 'prj_delivery_ops', isUserProvided: true },
            { title: 'تحویل خودرو', activityType: 'TASK', workLocation: 'ONSITE', defaultProjectId: 'prj_delivery_ops', isUserProvided: true },
            { title: 'ثبت ورود و خروج خودرو در انبار و پارکینگ', activityType: 'TASK', workLocation: 'ONSITE', defaultProjectId: 'prj_delivery_ops' },
            { title: 'بررسی اصالت، برگ سبز و مدارک خروج نهایی', activityType: 'TASK', workLocation: 'ONSITE', defaultProjectId: 'prj_delivery_ops' },
            { title: 'تأمین قطعات، لوازم و ملزومات خودرو', activityType: 'MISSION', workLocation: 'FIELD_MISSION', defaultProjectId: 'prj_delivery_ops' },
        ],
    },
    {
        id: 'cat_internal_support',
        title: 'امور داخلی، پشتیبانی همکاران و تدارکات',
        subtitle: 'امور محوله مدیرعامل، همکاری تیمی، بایگانی، خرید تجهیزات و خوراکی',
        color: 'amber',
        department: 'امور اداری و منابع انسانی',
        items: [
            { title: 'انجام کار برای مدیرعامل', activityType: 'TASK', workLocation: 'ONSITE', defaultProjectId: 'prj_mgmt_improvement', isUserProvided: true },
            { title: 'کمک به همکار', activityType: 'SUPPORT', workLocation: 'ONSITE', defaultProjectId: 'prj_hr_admin', isUserProvided: true },
            { title: 'مرتب‌سازی بایگانی', activityType: 'TASK', workLocation: 'ONSITE', defaultProjectId: 'prj_hr_admin', isUserProvided: true },
            { title: 'ماموریت خرید تجهیزات', activityType: 'MISSION', workLocation: 'FIELD_MISSION', defaultProjectId: 'prj_hr_admin', isUserProvided: true },
            { title: 'خرید خوراکی', activityType: 'MISSION', workLocation: 'FIELD_MISSION', defaultProjectId: 'prj_hr_admin', isUserProvided: true },
            { title: 'نظافت، چیدمان و آماده‌سازی نمایشگاه', activityType: 'TASK', workLocation: 'ONSITE', defaultProjectId: 'prj_hr_admin' },
            { title: 'تأمین ملزومات مصرفی و اداری مجموعه', activityType: 'SUPPORT', workLocation: 'ONSITE', defaultProjectId: 'prj_hr_admin' },
        ],
    },
    {
        id: 'cat_mgmt_marketing',
        title: 'مدیریت، هماهنگی و تبلیغات / محتوا',
        subtitle: 'جلسات، محتوای خودرو، کمپین‌ها و بهبود مستمر فرآیندها',
        color: 'rose',
        department: 'مدیریت ارشد',
        items: [
            { title: 'عکاسی، فیلم‌برداری و تولید محتوای خودرو', activityType: 'TASK', workLocation: 'ONSITE', defaultProjectId: 'prj_marketing' },
            { title: 'مدیریت کمپین‌ها و پاسخگویی شبکه‌های اجتماعی', activityType: 'TASK', workLocation: 'ONSITE', defaultProjectId: 'prj_marketing' },
            { title: 'جلسه هماهنگی و بررسی عملکرد واحدها', activityType: 'MEETING', workLocation: 'ONSITE', defaultProjectId: 'prj_mgmt_improvement' },
            { title: 'رسیدگی به شکایات و اقدامات اصلاحی (ISO)', activityType: 'FOLLOW_UP', workLocation: 'ONSITE', defaultProjectId: 'prj_mgmt_improvement' },
            { title: 'پشتیبانی سیستم‌های نرم‌افزاری و شبکه', activityType: 'SUPPORT', workLocation: 'ONSITE', defaultProjectId: 'prj_mgmt_improvement' },
        ],
    },
];

export const ALL_PRESET_ITEMS: ActivityPresetItem[] = ACTIVITY_PRESET_CATEGORIES.flatMap((c) => c.items);

export const findPresetMetaByTitle = (title: string): ActivityPresetItem | undefined => {
    const clean = title.trim().toLowerCase();
    return ALL_PRESET_ITEMS.find((p) => p.title.toLowerCase() === clean);
};

export const getCategoryTitleForActivityTitle = (title: string, fallbackDept?: string): string => {
    const clean = title.trim().toLowerCase();
    for (const cat of ACTIVITY_PRESET_CATEGORIES) {
        if (cat.items.some((item) => item.title.toLowerCase() === clean || clean.includes(item.title.toLowerCase()))) {
            return cat.title;
        }
    }
    if (clean.includes('دارایی') || clean.includes('بیمه') || clean.includes('بانک') || clean.includes('اسناد') || clean.includes('پیشخوان') || clean.includes('اداره') || clean.includes('ادارات')) {
        return 'امور بانکی و مراجعات اداری و قانونی';
    }
    if (clean.includes('پلاک') || clean.includes('تعمیر') || clean.includes('کارواش') || clean.includes('کارشناسی') || clean.includes('تحویل') || clean.includes('انبار')) {
        return 'کارشناسی، لجستیک، خدمات و تحویل خودرو';
    }
    if (clean.includes('لیزینگ') || clean.includes('سیگما') || clean.includes('قرارداد') || clean.includes('قولنامه') || clean.includes('حواله') || clean.includes('سند')) {
        return 'اسناد، قراردادها و پرونده‌های لیزینگ';
    }
    if (clean.includes('مذاکره') || clean.includes('خریدار') || clean.includes('فروشنده') || clean.includes('کارخانه') || clean.includes('یافتن') || clean.includes('میدانی') || clean.includes('تلفن') || clean.includes('voip')) {
        return 'تأمین، مذاکره و فروش خودرو';
    }
    if (clean.includes('مدیرعامل') || clean.includes('همکار') || clean.includes('بایگانی') || clean.includes('تجهیزات') || clean.includes('خوراکی')) {
        return 'امور داخلی، پشتیبانی همکاران و تدارکات';
    }
    const deptMatch = ACTIVITY_PRESET_CATEGORIES.find((c) => c.department === fallbackDept);
    return deptMatch ? deptMatch.title : 'مدیریت، هماهنگی و تبلیغات / محتوا';
};

export const ORG_DEPARTMENTS: {
    name: string;
    color: string;
    defaultPresets: string[];
    defaultProjectCode: string;
}[] = [
    {
        name: 'مدیریت ارشد',
        color: 'rose',
        defaultPresets: ['مذاکره با کارخانه', 'جلسه هماهنگی و بررسی عملکرد واحدها', 'انجام کار برای مدیرعامل', 'رسیدگی به شکایات و اقدامات اصلاحی (ISO)'],
        defaultProjectCode: 'PRJ-MGMT',
    },
    {
        name: 'فروش و ارتباط با مشتری',
        color: 'sky',
        defaultPresets: ['یافتن خودرو', 'مذاکره با خریدار', 'مذاکره با فروشنده', 'مذاکره با کارخانه', 'تحقیق میدانی', 'پیگیری سرنخ‌ها و تماس با مشتریان (CRM)'],
        defaultProjectCode: 'PRJ-SALES',
    },
    {
        name: 'بازاریابی و تبلیغات',
        color: 'purple',
        defaultPresets: ['عکاسی، فیلم‌برداری و تولید محتوای خودرو', 'مدیریت کمپین‌ها و پاسخگویی شبکه‌های اجتماعی', 'تحقیق میدانی', 'استعلام قیمت روز و ارزیابی بازار خودرو'],
        defaultProjectCode: 'PRJ-MKT',
    },
    {
        name: 'مالی، اسناد و لیزینگ',
        color: 'indigo',
        defaultPresets: ['تنظیم قرارداد / حواله / قولنامه', 'تنظیم سند لیزینگ', 'تنظیم سند سیگما', 'تنظیم سند و امور دفتری', 'انجام فعالیت بانکی', 'مراجعه به دفتر ثبت اسناد رسمی', 'مراجعه به دارایی'],
        defaultProjectCode: 'PRJ-FIN',
    },
    {
        name: 'تحویل، انبار و کارشناسی',
        color: 'emerald',
        defaultPresets: ['کارشناسی خودرو', 'تعویض پلاک', 'انتقال خودرو از انبار به نمایشگاه', 'رفتن به تعمیرگاه و مرکز خدمات', 'کارواش خودرو', 'تحویل خودرو'],
        defaultProjectCode: 'PRJ-OPS',
    },
    {
        name: 'امور اداری و منابع انسانی',
        color: 'amber',
        defaultPresets: ['مراجعه به ادارات', 'مراجعه به مرکز پیشخوان', 'مراجعه به بیمه', 'مرتب‌سازی بایگانی', 'ماموریت خرید تجهیزات', 'خرید خوراکی', 'کمک به همکار', 'انجام کار برای مدیرعامل'],
        defaultProjectCode: 'PRJ-HR',
    },
    {
        name: 'فناوری و پشتیبانی',
        color: 'teal',
        defaultPresets: ['پشتیبانی سیستم‌های نرم‌افزاری و شبکه', 'کمک به همکار', 'انجام کار برای مدیرعامل', 'ماموریت خرید تجهیزات'],
        defaultProjectCode: 'PRJ-IT',
    },
];

export const DEFAULT_ACTIVITY_PROJECTS: ActivityProject[] = [
    {
        id: 'prj_sales_crm',
        code: 'PRJ-SALES-01',
        name: 'عملیات فروش، پیگیری سرنخ‌ها و قرارداد',
        department: 'فروش و ارتباط با مشتری',
        category: 'OPERATIONAL',
        budgetHours: 320,
        status: 'ACTIVE',
        color: 'sky',
        description: 'پیگیری سرنخ‌های CRM، مشاوره تلفنی/حضوری، ثبت سفارش و پیگیری تا عقد قرارداد',
        createdAt: '2026-01-01T00:00:00.000Z',
        updatedAt: '2026-01-01T00:00:00.000Z',
    },
    {
        id: 'prj_marketing',
        code: 'PRJ-MKT-02',
        name: 'بازاریابی دیجیتال، کمپین‌ها و تولید محتوا',
        department: 'بازاریابی و تبلیغات',
        category: 'CAMPAIGN',
        budgetHours: 180,
        status: 'ACTIVE',
        color: 'purple',
        description: 'اجرای کمپین‌های تبلیغاتی، سئو و سرچ کنسول، تولید محتوای شبکه‌های اجتماعی',
        createdAt: '2026-01-01T00:00:00.000Z',
        updatedAt: '2026-01-01T00:00:00.000Z',
    },
    {
        id: 'prj_finance_leasing',
        code: 'PRJ-FIN-03',
        name: 'اسناد مالی، قراردادها و پرونده‌های لیزینگ',
        department: 'مالی، اسناد و لیزینگ',
        category: 'OPERATIONAL',
        budgetHours: 200,
        status: 'ACTIVE',
        color: 'indigo',
        description: 'امور بانکی، واسپاری، کنترل مدارک، صدور اسناد و تسویه‌حساب مشتریان',
        createdAt: '2026-01-01T00:00:00.000Z',
        updatedAt: '2026-01-01T00:00:00.000Z',
    },
    {
        id: 'prj_delivery_ops',
        code: 'PRJ-OPS-04',
        name: 'تحویل خودرو، کارشناسی و مأموریت‌های پلاک',
        department: 'تحویل، انبار و کارشناسی',
        category: 'MISSION',
        budgetHours: 240,
        status: 'ACTIVE',
        color: 'emerald',
        description: 'ورود و خروج خودروهای صفر و کارکرده، کارشناسی فنی و مأموریت‌های شماره‌گذاری',
        createdAt: '2026-01-01T00:00:00.000Z',
        updatedAt: '2026-01-01T00:00:00.000Z',
    },
    {
        id: 'prj_hr_admin',
        code: 'PRJ-HR-05',
        name: 'امور اداری، منابع انسانی و جلسات هماهنگی',
        department: 'امور اداری و منابع انسانی',
        category: 'OPERATIONAL',
        budgetHours: 160,
        status: 'ACTIVE',
        color: 'amber',
        description: 'امور پرسنلی، مکاتبات، جلسات هفتگی، اقدامات اصلاحی و مأموریت‌های اداری',
        createdAt: '2026-01-01T00:00:00.000Z',
        updatedAt: '2026-01-01T00:00:00.000Z',
    },
    {
        id: 'prj_mgmt_improvement',
        code: 'PRJ-MGMT-06',
        name: 'پروژه‌های بهبود فرآیند، مدیریت و فناوری',
        department: 'مدیریت ارشد',
        category: 'IMPROVEMENT',
        budgetHours: 120,
        status: 'ACTIVE',
        color: 'rose',
        description: 'پروژه‌های بهبود مستمر (ISO)، پایش شاخص‌ها و پشتیبانی سیستم‌های نرم‌افزاری',
        createdAt: '2026-01-01T00:00:00.000Z',
        updatedAt: '2026-01-01T00:00:00.000Z',
    },
];

// --- Jalali Date & Digit Helpers ---

export const toEnDigits = (input: string): string =>
    String(input || '')
        .replace(/[۰-۹]/g, (d) => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d)))
        .replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)));

export const normalizeJalaliDate = (val: string): string => {
    const clean = toEnDigits(val).trim();
    if (!clean) return getTodayJalali();
    if (clean.includes('/')) {
        const parts = clean.split('/');
        if (parts.length === 3) {
            return `${parts[0].padStart(4, '0')}/${parts[1].padStart(2, '0')}/${parts[2].slice(0, 2).padStart(2, '0')}`;
        }
    }
    try {
        if (typeof moment !== 'undefined') {
            const m = moment(clean);
            if (m.isValid()) return toEnDigits(m.locale('fa').format('jYYYY/jMM/jDD'));
        }
    } catch {
        // ignore
    }
    return clean;
};

export const getTodayJalali = (): string => {
    try {
        if (typeof moment !== 'undefined') {
            return toEnDigits(moment().locale('fa').format('jYYYY/jMM/jDD'));
        }
    } catch {
        // ignore
    }
    return '1405/09/27';
};

export const getOffsetJalali = (daysDelta: number, fromJalali?: string): string => {
    try {
        if (typeof moment !== 'undefined') {
            const base = fromJalali
                ? moment(toEnDigits(fromJalali), 'jYYYY/jMM/jDD')
                : moment();
            if (base.isValid()) {
                return toEnDigits(base.add(daysDelta, 'days').locale('fa').format('jYYYY/jMM/jDD'));
            }
        }
    } catch {
        // ignore
    }
    return getTodayJalali();
};

export interface JalaliWeekDay {
    dateJalali: string;
    weekdayFa: string;
    shortLabel: string;
    isFriday: boolean;
    isToday: boolean;
}

const JALALI_WEEKDAYS_FA = ['شنبه', 'یکشنبه', 'دوشنبه', 'سه‌شنبه', 'چهارشنبه', 'پنج‌شنبه', 'جمعه'];

/**
 * Returns the 7 days of the Iranian standard week (Saturday -> Friday) containing anchorJalali
 */
export const getIranWeekDays = (anchorJalali?: string): JalaliWeekDay[] => {
    const today = getTodayJalali();
    try {
        if (typeof moment !== 'undefined') {
            const m = anchorJalali
                ? moment(toEnDigits(anchorJalali), 'jYYYY/jMM/jDD')
                : moment();
            const safeM = m.isValid() ? m.clone() : moment();
            // JS day(): 0=Sun, 1=Mon, ..., 5=Fri, 6=Sat.
            // Days since Saturday: (day() + 1) % 7 -> Sat=0, Sun=1, ..., Fri=6
            const daysSinceSaturday = (safeM.day() + 1) % 7;
            const saturday = safeM.clone().subtract(daysSinceSaturday, 'days');

            return Array.from({ length: 7 }, (_, idx) => {
                const d = saturday.clone().add(idx, 'days');
                const dateJalali = toEnDigits(d.locale('fa').format('jYYYY/jMM/jDD'));
                return {
                    dateJalali,
                    weekdayFa: JALALI_WEEKDAYS_FA[idx],
                    shortLabel: d.locale('fa').format('jMM/jDD'),
                    isFriday: idx === 6,
                    isToday: dateJalali === today,
                };
            });
        }
    } catch {
        // fallback below
    }
    return [
        {
            dateJalali: today,
            weekdayFa: 'امروز',
            shortLabel: today.slice(5),
            isFriday: false,
            isToday: true,
        },
    ];
};

export const formatMinutesToPersonHoursFa = (totalMinutes: number): string => {
    const mins = Math.max(0, Math.round(totalMinutes));
    const hrs = Math.floor(mins / 60);
    const rem = mins % 60;
    if (hrs === 0) return `${rem.toLocaleString('fa-IR')} دقیقه`;
    if (rem === 0) return `${hrs.toLocaleString('fa-IR')} ساعت`;
    return `${hrs.toLocaleString('fa-IR')} ساعت و ${rem.toLocaleString('fa-IR')} دقیقه`;
};

export const formatMinutesCompact = (totalMinutes: number): string => {
    const hours = totalMinutes / 60;
    return hours.toLocaleString('fa-IR', { maximumFractionDigits: 1 });
};

// --- Sync Storage (localStorage immediate + IndexedDB durable) ---

const readLs = <T>(key: string, fallback: T): T => {
    try {
        const raw = localStorage.getItem(key);
        if (!raw) return fallback;
        const parsed = JSON.parse(raw);
        return parsed ?? fallback;
    } catch {
        return fallback;
    }
};

const writeLs = <T>(key: string, data: T): void => {
    try {
        localStorage.setItem(key, JSON.stringify(data));
    } catch (e) {
        console.warn('localStorage write failed:', e);
    }
};

const emitEvent = (eventName: string) => {
    try {
        window.dispatchEvent(new Event(eventName));
    } catch {
        // ignore
    }
};

// --- Org Chart Operations ---

export const getOrgNodesSync = (): OrgChartNode[] => {
    return readLs<OrgChartNode[]>(LS_KEYS.ORG_NODES, []);
};

export const loadOrgNodes = async (): Promise<OrgChartNode[]> => {
    try {
        const dbRows = await db.orgNodes.toArray();
        if (dbRows.length > 0) {
            writeLs(LS_KEYS.ORG_NODES, dbRows);
            return dbRows;
        }
    } catch (e) {
        console.warn('IndexedDB orgNodes read failed:', e);
    }
    const lsRows = getOrgNodesSync();
    if (lsRows.length > 0) {
        db.orgNodes.bulkPut(lsRows).catch(() => {});
    }
    return lsRows;
};

export const saveAllOrgNodes = async (nodes: OrgChartNode[]): Promise<void> => {
    writeLs(LS_KEYS.ORG_NODES, nodes);
    syncCollectionToMysql('org_chart_nodes', nodes);
    try {
        await db.orgNodes.clear();
        if (nodes.length > 0) {
            await db.orgNodes.bulkPut(nodes);
        }
    } catch (e) {
        console.warn('IndexedDB orgNodes write failed:', e);
    }
    emitEvent(ORG_CHART_UPDATED_EVENT);
};

export const inferDepartmentFromRole = (roleName: string, username: string): { department: string; color: string } => {
    const text = `${roleName} ${username}`.toLowerCase();
    if (text.includes('نویسنده نرم') || text.includes('software_author') || text.includes('فناوری') || text.includes('it') || text.includes('برنامه‌نویس')) {
        return { department: 'فناوری و پشتیبانی', color: 'purple' };
    }
    if (text.includes('مدیرعامل') || text.includes('ارشد') || text.includes('admin') || text.includes('مدیریت')) {
        return { department: 'مدیریت ارشد', color: 'rose' };
    }
    if (text.includes('تبلیغ') || text.includes('بازاریاب') || text.includes('محتوا') || text.includes('market') || text.includes('advertis')) {
        return { department: 'بازاریابی و تبلیغات', color: 'amber' };
    }
    if (text.includes('سرپرست حسابدار')) {
        return { department: 'مالی، اسناد و لیزینگ', color: 'teal' };
    }
    if (text.includes('حسابدار') || text.includes('مالی') || text.includes('لیزینگ') || text.includes('قرارداد')) {
        return { department: 'مالی، اسناد و لیزینگ', color: 'cyan' };
    }
    if (text.includes('تدارکات') || text.includes('تحویل') || text.includes('انبار') || text.includes('کارشناس خودرو') || text.includes('لجستیک') || text.includes('procure')) {
        return { department: 'تحویل، انبار و کارشناسی', color: 'orange' };
    }
    if (text.includes('منابع انسانی') || text.includes('hr') || text.includes('اداری')) {
        return { department: 'امور اداری و منابع انسانی', color: 'pink' };
    }
    if (text.includes('مدیر فروش')) {
        return { department: 'فروش و ارتباط با مشتری', color: 'indigo' };
    }
    if (text.includes('امور مشتریان') || text.includes('crm')) {
        return { department: 'فروش و ارتباط با مشتری', color: 'sky' };
    }
    if (text.includes('فروش') || text.includes('پذیرش') || text.includes('اپراتور')) {
        return { department: 'فروش و ارتباط با مشتری', color: 'emerald' };
    }
    return { department: 'امور اداری و منابع انسانی', color: 'slate' };
};

export const getPresetsForDepartment = (department: string): string[] => {
    const found = ORG_DEPARTMENTS.find((d) => d.name === department);
    return found ? found.defaultPresets : ORG_DEPARTMENTS[5].defaultPresets;
};

export const resolveStaffRoleInfo = (s: StaffUser, availableRoles?: UserRoleDefinition[]) =>
    resolveUserRole(
        s.username,
        s.role,
        s.permission_level,
        {
            roleId: s.roleId,
            roleTitle: s.roleTitle,
            level: s.userLevel,
        },
        availableRoles
    );

/**
 * Checks whether an OrgChartNode's linked role/level/name differs from its StaffUser in Access Control.
 */
export const isOrgNodeOutOfSync = (
    node: OrgChartNode,
    staff: StaffUser | undefined,
    availableRoles: UserRoleDefinition[] = DEFAULT_SYSTEM_ROLES
): boolean => {
    if (!staff) return false;
    const roleInfo = resolveStaffRoleInfo(staff, availableRoles);
    const staffLevel = staff.userLevel ?? roleInfo.userLevel;
    const nodeRoleNorm = normalizeRoleId(node.roleId);
    const staffRoleNorm = normalizeRoleId(roleInfo.roleId);
    const staffFullName = (staff.fullName || staff.full_name || staff.username).trim();
    return (
        nodeRoleNorm !== staffRoleNorm ||
        node.level !== staffLevel ||
        (node.fullName || '').trim() !== staffFullName ||
        node.color !== roleInfo.color
    );
};

const pickBestParentNodeId = (
    roleId: string,
    nodes: OrgChartNode[],
    availableRoles: UserRoleDefinition[],
    excludeNodeId?: string
): string | null => {
    const roleDef = findRoleById(roleId, availableRoles);
    const visited = new Set<string>();
    let candidateRoleId = normalizeRoleId(roleDef?.parentRoleId || undefined);

    while (candidateRoleId && !visited.has(candidateRoleId)) {
        visited.add(candidateRoleId);
        const parentNode = nodes.find(
            (n) => n.id !== excludeNodeId && normalizeRoleId(n.roleId) === candidateRoleId
        );
        if (parentNode) return parentNode.id;
        const parentDef = findRoleById(candidateRoleId, availableRoles);
        candidateRoleId = normalizeRoleId(parentDef?.parentRoleId || undefined);
    }

    // Fallback to management root or highest-level non-excluded node
    const mgmtNode = nodes.find(
        (n) => n.id !== excludeNodeId && normalizeRoleId(n.roleId) === 'management'
    );
    if (mgmtNode) return mgmtNode.id;

    const rootNode = nodes
        .filter((n) => n.id !== excludeNodeId && !n.parentId)
        .sort((a, b) => b.level - a.level)[0];
    return rootNode ? rootNode.id : null;
};

/**
 * Generates an initial graphical hierarchy directly from real system StaffUsers,
 * synchronized with the 10-role Access Control hierarchy (parentRoleId + department + color).
 */
export const buildStarterOrgChartFromStaff = (
    staffList: StaffUser[],
    availableRoles: UserRoleDefinition[] = DEFAULT_SYSTEM_ROLES
): OrgChartNode[] => {
    const now = new Date().toISOString();
    if (!Array.isArray(staffList) || staffList.length === 0) {
        return [
            {
                id: 'org_root_default',
                parentId: null,
                positionTitle: 'مدیریت (دسترسی کامل)',
                positionCode: 'ORG-001',
                department: 'مدیریت ارشد',
                level: 10,
                staffUserId: null,
                username: '',
                fullName: '',
                roleId: 'management',
                roleTitle: 'مدیریت (دسترسی کامل)',
                color: 'rose',
                employmentType: 'FULL_TIME',
                weeklyCapacityHours: IRAN_STANDARD_WEEKLY_HOURS,
                quickTaskPresets: getPresetsForDepartment('مدیریت ارشد'),
                isVacant: true,
                createdAt: now,
                updatedAt: now,
            },
        ];
    }

    const enriched = staffList
        .map((s) => {
            const roleInfo = resolveStaffRoleInfo(s, availableRoles);
            const fullName = (s.fullName || s.full_name || s.username).trim();
            const level = s.userLevel ?? roleInfo.userLevel ?? (s.role === 'ADMIN' ? 10 : 4);
            const roleTitle = roleInfo.roleTitle || s.roleTitle || 'کارشناس فروش';
            const inferred = inferDepartmentFromRole(roleTitle, s.username);
            const department = roleInfo.department || inferred.department;
            const color = roleInfo.color || inferred.color;
            return {
                s,
                fullName,
                level,
                roleTitle,
                roleId: roleInfo.roleId,
                parentRoleId: roleInfo.parentRoleId ?? null,
                department,
                color,
            };
        })
        .sort((a, b) => {
            if (b.level !== a.level) return b.level - a.level;
            // Put management first at level 10
            if (a.roleId === 'management' && b.roleId !== 'management') return -1;
            if (b.roleId === 'management' && a.roleId !== 'management') return 1;
            return a.fullName.localeCompare(b.fullName, 'fa');
        });

    // First pass: create nodes without parentId
    const nodes: OrgChartNode[] = enriched.map((m, idx) => ({
        id: `org_${m.s.id}`,
        parentId: null,
        positionTitle: m.roleTitle,
        positionCode: `ORG-${String(idx + 1).padStart(3, '0')}`,
        department: m.department,
        level: m.level,
        staffUserId: m.s.id,
        username: m.s.username,
        fullName: m.fullName,
        roleTitle: m.roleTitle,
        roleId: m.roleId,
        mobile: m.s.mobile || undefined,
        color: m.color,
        employmentType: 'FULL_TIME',
        weeklyCapacityHours: IRAN_STANDARD_WEEKLY_HOURS,
        quickTaskPresets: getPresetsForDepartment(m.department),
        isVacant: false,
        createdAt: now,
        updatedAt: now,
    }));

    // Second pass: wire parentId strictly according to role hierarchy (keeping software-author & management as roots)
    nodes.forEach((node) => {
        const roleId = normalizeRoleId(node.roleId) || 'sales-expert';
        if (roleId === 'management' || roleId === 'software-author') {
            node.parentId = null;
            return;
        }
        node.parentId = pickBestParentNodeId(roleId, nodes, availableRoles, node.id);
    });

    // Ensure at least one root exists and avoid accidental cycles
    if (!nodes.some((n) => !n.parentId) && nodes.length > 0) {
        nodes[0].parentId = null;
    }

    return nodes;
};

/**
 * Non-destructive sync: updates existing Org Chart nodes linked to StaffUsers
 * and appends any unassigned StaffUser under their role's parent node.
 */
export const syncOrgChartWithStaffAndRoles = (
    existingNodes: OrgChartNode[],
    staffList: StaffUser[],
    availableRoles: UserRoleDefinition[] = DEFAULT_SYSTEM_ROLES
): { nodes: OrgChartNode[]; updatedCount: number; addedCount: number; unchangedCount: number } => {
    const now = new Date().toISOString();
    let updatedCount = 0;
    let addedCount = 0;
    let unchangedCount = 0;

    const staffById = new Map<string, StaffUser>();
    const staffByUsername = new Map<string, StaffUser>();
    staffList.forEach((s) => {
        staffById.set(String(s.id), s);
        if (s.username) staffByUsername.set(s.username.trim().toLowerCase(), s);
    });

    const linkedUsernames = new Set<string>();
    const nextNodes: OrgChartNode[] = existingNodes.map((node) => {
        const matchedStaff =
            (node.staffUserId !== undefined && node.staffUserId !== null
                ? staffById.get(String(node.staffUserId))
                : undefined) ||
            (node.username ? staffByUsername.get(node.username.trim().toLowerCase()) : undefined);

        if (!matchedStaff) {
            unchangedCount++;
            return node;
        }

        if (matchedStaff.username) {
            linkedUsernames.add(matchedStaff.username.trim().toLowerCase());
        }

        const roleInfo = resolveStaffRoleInfo(matchedStaff, availableRoles);
        const fullName = (matchedStaff.fullName || matchedStaff.full_name || matchedStaff.username).trim();
        const level = matchedStaff.userLevel ?? roleInfo.userLevel;
        const shouldUpdateTitle =
            !node.positionTitle ||
            node.positionTitle === node.roleTitle ||
            node.positionTitle === 'مدیرعامل / مدیر ارشد سیستم';
        const nextRoleTitle = roleInfo.roleTitle;
        const nextDepartment = node.department || roleInfo.department || inferDepartmentFromRole(nextRoleTitle, matchedStaff.username).department;
        const nextColor = roleInfo.color || node.color;
        const changed =
            normalizeRoleId(node.roleId) !== normalizeRoleId(roleInfo.roleId) ||
            node.roleTitle !== nextRoleTitle ||
            node.level !== level ||
            (node.fullName || '').trim() !== fullName ||
            node.color !== nextColor ||
            node.mobile !== (matchedStaff.mobile || undefined) ||
            Boolean(node.isVacant);

        if (!changed) {
            unchangedCount++;
            return node;
        }

        updatedCount++;
        return {
            ...node,
            staffUserId: matchedStaff.id,
            username: matchedStaff.username,
            fullName,
            roleId: roleInfo.roleId,
            roleTitle: nextRoleTitle,
            positionTitle: shouldUpdateTitle ? nextRoleTitle : node.positionTitle,
            department: nextDepartment,
            level,
            color: nextColor,
            mobile: matchedStaff.mobile || undefined,
            isVacant: false,
            updatedAt: now,
        };
    });

    // Add missing staff members under their role's parent node
    const missingStaff = staffList
        .filter((s) => s.username && !linkedUsernames.has(s.username.trim().toLowerCase()))
        .sort((a, b) => {
            const ra = resolveStaffRoleInfo(a, availableRoles);
            const rb = resolveStaffRoleInfo(b, availableRoles);
            return rb.userLevel - ra.userLevel;
        });

    missingStaff.forEach((s) => {
        const roleInfo = resolveStaffRoleInfo(s, availableRoles);
        const fullName = (s.fullName || s.full_name || s.username).trim();
        const level = s.userLevel ?? roleInfo.userLevel;
        const inferred = inferDepartmentFromRole(roleInfo.roleTitle, s.username);
        const department = roleInfo.department || inferred.department;
        const parentId =
            roleInfo.roleId === 'management' || roleInfo.roleId === 'software-author'
                ? null
                : pickBestParentNodeId(roleInfo.roleId, nextNodes, availableRoles);

        nextNodes.push({
            id: `org_${s.id}_${Date.now().toString(36).slice(-3)}`,
            parentId,
            positionTitle: roleInfo.roleTitle,
            positionCode: `ORG-${String(nextNodes.length + 1).padStart(3, '0')}`,
            department,
            level,
            staffUserId: s.id,
            username: s.username,
            fullName,
            roleTitle: roleInfo.roleTitle,
            roleId: roleInfo.roleId,
            mobile: s.mobile || undefined,
            color: roleInfo.color || inferred.color,
            employmentType: 'FULL_TIME',
            weeklyCapacityHours: IRAN_STANDARD_WEEKLY_HOURS,
            quickTaskPresets: getPresetsForDepartment(department),
            isVacant: false,
            createdAt: now,
            updatedAt: now,
        });
        addedCount++;
    });

    return { nodes: nextNodes, updatedCount, addedCount, unchangedCount };
};

/**
 * Propagates a single StaffUser edit from Access Control into the linked Org Chart node(s).
 */
export const syncOrgNodeFromStaffChange = async (
    staff: {
        id?: number | string;
        username?: string;
        fullName?: string;
        full_name?: string;
        role?: string;
        roleId?: string;
        roleTitle?: string;
        userLevel?: number;
        permission_level?: number;
        mobile?: string | null;
    },
    availableRoles: UserRoleDefinition[] = DEFAULT_SYSTEM_ROLES
): Promise<boolean> => {
    if (!staff.username && staff.id === undefined) return false;
    const nodes = await loadOrgNodes();
    if (nodes.length === 0) return false;

    const uname = (staff.username || '').trim().toLowerCase();
    const roleInfo = resolveUserRole(
        staff.username,
        staff.role,
        staff.permission_level,
        {
            roleId: staff.roleId,
            roleTitle: staff.roleTitle,
            level: staff.userLevel,
        },
        availableRoles
    );
    const fullName = (staff.fullName || staff.full_name || staff.username || '').trim();
    const nextLevel = staff.userLevel ?? roleInfo.userLevel;
    const now = new Date().toISOString();

    let updated = false;
    const nextNodes = nodes.map((n) => {
        const matchesId = staff.id !== undefined && n.staffUserId !== undefined && n.staffUserId !== null && String(n.staffUserId) === String(staff.id);
        const matchesUsername = Boolean(uname) && (n.username || '').trim().toLowerCase() === uname;
        if (!matchesId && !matchesUsername) return n;

        updated = true;
        const shouldUpdateTitle = !n.positionTitle || n.positionTitle === n.roleTitle;
        return {
            ...n,
            staffUserId: staff.id ?? n.staffUserId,
            username: staff.username || n.username,
            fullName: fullName || n.fullName,
            roleId: roleInfo.roleId,
            roleTitle: roleInfo.roleTitle,
            positionTitle: shouldUpdateTitle ? roleInfo.roleTitle : n.positionTitle,
            level: nextLevel,
            color: roleInfo.color || n.color,
            mobile: staff.mobile ?? n.mobile,
            isVacant: false,
            updatedAt: now,
        };
    });

    if (updated) {
        await saveAllOrgNodes(nextNodes);
    }
    return updated;
};

export const getSubordinateUsernames = (nodes: OrgChartNode[], managerUsername: string): Set<string> => {
    const result = new Set<string>();
    if (!managerUsername) return result;
    const managerNodes = nodes.filter(
        (n) => (n.username || '').toLowerCase() === managerUsername.toLowerCase()
    );
    if (managerNodes.length === 0) return result;

    const queue = managerNodes.map((n) => n.id);
    const visited = new Set<string>(queue);

    while (queue.length > 0) {
        const currId = queue.shift()!;
        nodes.forEach((child) => {
            if (child.parentId === currId && !visited.has(child.id)) {
                visited.add(child.id);
                queue.push(child.id);
                if (child.username) result.add(child.username);
            }
        });
    }
    return result;
};

export const wouldCreateOrgCycle = (nodes: OrgChartNode[], nodeId: string, candidateParentId: string | null): boolean => {
    if (!candidateParentId) return false;
    if (nodeId === candidateParentId) return true;
    const byId = new Map(nodes.map((n) => [n.id, n]));
    let curr: string | null = candidateParentId;
    const seen = new Set<string>();
    while (curr) {
        if (curr === nodeId) return true;
        if (seen.has(curr)) break;
        seen.add(curr);
        curr = byId.get(curr)?.parentId || null;
    }
    return false;
};

// --- Activity Projects, Tasks & Logs Operations ---

export const loadActivityProjects = async (): Promise<ActivityProject[]> => {
    try {
        const rows = await db.activityProjects.toArray();
        if (rows.length > 0) {
            writeLs(LS_KEYS.PROJECTS, rows);
            return rows;
        }
    } catch (e) {
        console.warn('IndexedDB activityProjects read failed:', e);
    }
    const lsRows = readLs<ActivityProject[]>(LS_KEYS.PROJECTS, []);
    if (lsRows.length > 0) {
        db.activityProjects.bulkPut(lsRows).catch(() => {});
        return lsRows;
    }
    await saveAllActivityProjects(DEFAULT_ACTIVITY_PROJECTS);
    return DEFAULT_ACTIVITY_PROJECTS;
};

export const saveAllActivityProjects = async (projects: ActivityProject[]): Promise<void> => {
    writeLs(LS_KEYS.PROJECTS, projects);
    syncCollectionToMysql('activity_projects', projects);
    try {
        await db.activityProjects.clear();
        if (projects.length > 0) await db.activityProjects.bulkPut(projects);
    } catch (e) {
        console.warn('IndexedDB activityProjects write failed:', e);
    }
    emitEvent(ACTIVITY_DATA_UPDATED_EVENT);
};

export const loadActivityTasks = async (): Promise<ActivityTask[]> => {
    try {
        const rows = await db.activityTasks.toArray();
        if (rows.length > 0) {
            writeLs(LS_KEYS.TASKS, rows);
            return rows;
        }
    } catch (e) {
        console.warn('IndexedDB activityTasks read failed:', e);
    }
    const lsRows = readLs<ActivityTask[]>(LS_KEYS.TASKS, []);
    if (lsRows.length > 0) {
        db.activityTasks.bulkPut(lsRows).catch(() => {});
    }
    return lsRows;
};

export const saveAllActivityTasks = async (tasks: ActivityTask[]): Promise<void> => {
    writeLs(LS_KEYS.TASKS, tasks);
    syncCollectionToMysql('activity_tasks', tasks);
    try {
        await db.activityTasks.clear();
        if (tasks.length > 0) await db.activityTasks.bulkPut(tasks);
    } catch (e) {
        console.warn('IndexedDB activityTasks write failed:', e);
    }
    emitEvent(ACTIVITY_DATA_UPDATED_EVENT);
};

export const loadActivityLogs = async (): Promise<ActivityLogEntry[]> => {
    try {
        const rows = await db.activityLogs.toArray();
        if (rows.length > 0) {
            writeLs(LS_KEYS.LOGS, rows);
            return rows;
        }
    } catch (e) {
        console.warn('IndexedDB activityLogs read failed:', e);
    }
    const lsRows = readLs<ActivityLogEntry[]>(LS_KEYS.LOGS, []);
    if (lsRows.length > 0) {
        db.activityLogs.bulkPut(lsRows).catch(() => {});
    }
    return lsRows;
};

export const saveAllActivityLogs = async (logs: ActivityLogEntry[]): Promise<void> => {
    writeLs(LS_KEYS.LOGS, logs);
    syncCollectionToMysql('activity_logs', logs);
    try {
        await db.activityLogs.clear();
        if (logs.length > 0) await db.activityLogs.bulkPut(logs);
    } catch (e) {
        console.warn('IndexedDB activityLogs write failed:', e);
    }
    emitEvent(ACTIVITY_DATA_UPDATED_EVENT);
};

export const getActiveWorkTimer = (): ActiveWorkTimer | null => {
    return readLs<ActiveWorkTimer | null>(LS_KEYS.ACTIVE_TIMER, null);
};

export const saveActiveWorkTimer = (timer: ActiveWorkTimer | null): void => {
    if (!timer) {
        try {
            localStorage.removeItem(LS_KEYS.ACTIVE_TIMER);
        } catch {
            // ignore
        }
        return;
    }
    writeLs(LS_KEYS.ACTIVE_TIMER, timer);
};
