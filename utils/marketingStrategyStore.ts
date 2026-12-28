import type {
    AnnualSalesPlan,
    SalesTarget,
    TargetMarket,
    AdChannel,
    PublishedContent,
    WeeklyDigitalReport,
} from '../types';
import { syncCollectionToMysql } from '../services/mysqlAppStoreClient';

const KEYS = {
    PLANS: 'autolead_marketing_annual_plans_v1',
    TARGETS: 'autolead_marketing_sales_targets_v1',
    MARKETS: 'autolead_marketing_target_markets_v1',
    CHANNELS: 'autolead_marketing_ad_channels_v1',
    CONTENT: 'autolead_marketing_published_content_v1',
    WEEKLY: 'autolead_marketing_weekly_digital_reports_v1',
};

const KEY_TO_MYSQL_COLLECTION: Record<string, string> = {
    [KEYS.PLANS]: 'marketing_annual_plans',
    [KEYS.TARGETS]: 'marketing_sales_targets',
    [KEYS.MARKETS]: 'marketing_target_markets',
    [KEYS.CHANNELS]: 'marketing_ad_channels',
    [KEYS.CONTENT]: 'marketing_published_content',
    [KEYS.WEEKLY]: 'marketing_weekly_reports',
};

export const MARKETING_STRATEGY_EVENT = 'autolead_marketing_strategy_updated';

const emitUpdate = () => {
    try {
        window.dispatchEvent(new Event(MARKETING_STRATEGY_EVENT));
    } catch {
        // ignore in non-DOM contexts
    }
};

const readJson = <T>(key: string, fallback: T): T => {
    try {
        const raw = localStorage.getItem(key);
        if (!raw) return fallback;
        const parsed = JSON.parse(raw);
        return parsed ?? fallback;
    } catch {
        return fallback;
    }
};

const writeJson = <T>(key: string, val: T): void => {
    try {
        localStorage.setItem(key, JSON.stringify(val));
        const col = KEY_TO_MYSQL_COLLECTION[key];
        if (col && Array.isArray(val)) {
            syncCollectionToMysql(col, val);
        }
        emitUpdate();
    } catch (e) {
        console.error('Failed saving marketing strategy data:', e);
    }
};

// Default official dealership channels connected to CRM User.reference aliases (no fake metrics)
export const DEFAULT_AD_CHANNELS: AdChannel[] = [
    {
        id: 'ch_instagram',
        name: 'اینستاگرام',
        platformCategory: 'SOCIAL',
        sourceKeywords: ['اینستاگرام', 'instagram', 'اینستا', 'پیج', 'ریلز', 'استوری'],
        monthlyBudget: 0,
        costModel: 'FIXED',
        isActive: true,
        notes: 'کانال رسمی اینستاگرام نمایندگی',
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
    },
    {
        id: 'ch_divar',
        name: 'دیوار',
        platformCategory: 'CLASSIFIEDS',
        sourceKeywords: ['دیوار', 'divar', 'شیپور'],
        monthlyBudget: 0,
        costModel: 'CPC',
        isActive: true,
        notes: 'آگهی‌های ثبت‌نام و فروش خودرو در دیوار و پلتفرم‌های نیازمندی',
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
    },
    {
        id: 'ch_website',
        name: 'وب‌سایت نمایندگی',
        platformCategory: 'WEBSITE',
        sourceKeywords: ['سایت', 'وب‌سایت', 'وبسایت', 'website', 'گوگل', 'google', 'فرم سایت'],
        monthlyBudget: 0,
        costModel: 'ORGANIC',
        isActive: true,
        notes: 'لیدهای ثبت‌شده از طریق وب‌سایت رسمی و موتورهای جستجو',
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
    },
    {
        id: 'ch_telegram',
        name: 'تلگرام',
        platformCategory: 'MESSENGER',
        sourceKeywords: ['تلگرام', 'telegram'],
        monthlyBudget: 0,
        costModel: 'ORGANIC',
        isActive: true,
        notes: 'کانال و ربات تلگرام نمایندگی',
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
    },
    {
        id: 'ch_bale_whatsapp',
        name: 'بله و واتساپ',
        platformCategory: 'MESSENGER',
        sourceKeywords: ['بله', 'واتساپ', 'bale', 'whatsapp', 'ایتا', 'روبیکا'],
        monthlyBudget: 0,
        costModel: 'ORGANIC',
        isActive: true,
        notes: 'پیام‌رسان‌های اطلاع‌رسانی و ارتباط مستقیم مشتریان',
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
    },
    {
        id: 'ch_sms',
        name: 'پیامک انبوه',
        platformCategory: 'SMS',
        sourceKeywords: ['پیامک', 'sms', 'اس‌ام‌اس', 'پنل پیامکی'],
        monthlyBudget: 0,
        costModel: 'CPL',
        isActive: true,
        notes: 'کمپین‌های پیامکی بخشنامه‌ها و دعوت به ثبت‌نام',
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
    },
    {
        id: 'ch_showroom_referral',
        name: 'مراجعه حضوری و معرفی مشتریان',
        platformCategory: 'SHOWROOM',
        sourceKeywords: ['حضوری', 'مراجعه', 'نمایشگاه', 'معرفی', 'تلفن', 'تماس مستقیم', 'سانترال'],
        monthlyBudget: 0,
        costModel: 'ORGANIC',
        isActive: true,
        notes: 'مراجعین حضوری، تماس مستقیم تلفنی و معرفی مشتریان قبلی',
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
    },
];

// Annual Sales Plans
export const getAnnualSalesPlans = (): AnnualSalesPlan[] => readJson<AnnualSalesPlan[]>(KEYS.PLANS, []);
export const saveAnnualSalesPlan = (plan: AnnualSalesPlan): AnnualSalesPlan[] => {
    const list = getAnnualSalesPlans();
    const idx = list.findIndex((p) => p.id === plan.id);
    const next = idx >= 0 ? list.map((p) => (p.id === plan.id ? plan : p)) : [plan, ...list];
    writeJson(KEYS.PLANS, next);
    return next;
};
export const deleteAnnualSalesPlan = (id: string): AnnualSalesPlan[] => {
    const next = getAnnualSalesPlans().filter((p) => p.id !== id);
    writeJson(KEYS.PLANS, next);
    return next;
};

// Sales Targets
export const DEFAULT_SALES_TARGETS: SalesTarget[] = [
    {
        id: 'target_tir_1405',
        title: 'تارگت فروش تیر ماه ۱۴۰۵ (تنوع مدل و قیمت روز)',
        periodType: 'MONTHLY',
        periodLabel: 'تیر ۱۴۰۵',
        targetUnits: 8,
        targetRevenue: 0,
        notes: 'فروش خودروهای شرکت مدل ۱۴۰۴ تا ۱۵ تیر به قیمت روز: ۴ دستگاه ایگل مشکی، ۲ دستگاه جی۴ مشکی، ۱ دستگاه تی۹ سفید، ۱ دستگاه sr6 سفید، ۱ دستگاه sr3 سفید. (اولویت اول با ایگل و قیمت بالاتر؛ کمیسیون ۳ دستگاه ذکر شده آنی واریز می‌شود)',
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
    },
    {
        id: 'target_mordad_1405',
        title: 'تارگت فروش مرداد ماه ۱۴۰۵',
        periodType: 'MONTHLY',
        periodLabel: 'مرداد ۱۴۰۵',
        targetUnits: 8, // 2 leasing + 3 warehouse + 3 eagle حواله
        targetRevenue: 0,
        notes: '۱. دو ثبت نام لیزینگ. ۲. فروش سه دستگاه خودروهای موجود انبار (مدل ۱۴۰۴ و ۱۴۰۵). ۳. فروش سه دستگاه حواله ایگل. (کمیسیون دو جی۴ مشکی ۱۴۰۴ و یک ایگل مشکی ۱۴۰۴ آنی واریز می‌شود)',
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
    },
    {
        id: 'target_shahrivar_1405',
        title: 'تارگت فروش شهریور ۱۴۰۵ (بازنگری بازار)',
        periodType: 'MONTHLY',
        periodLabel: 'شهریور ۱۴۰۵',
        targetUnits: 12, // 5 warehouse + 4 open + 3 leasing + 3 factory
        targetRevenue: 0,
        notes: 'با توجه به کاهش ارزش ریال و استقبال بازار: ۱- فروش ۵ خودرو انبار، ۲- حداقل ۴ فروش آزاد، ۳- حداقل ۳ ثبت نام لیزینگ، ۴- حداقل ۳ ثبت نام کارخانه. (اولویت با ایگل و قیمت بالاتر)',
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
    },
    {
        id: 'target_mehr_1405',
        title: 'تارگت فروش مهر ماه ۱۴۰۵',
        periodType: 'MONTHLY',
        periodLabel: 'مهر ۱۴۰۵',
        targetUnits: 16, // 10 open + 2 warehouse + 3 leasing + 1 factory
        targetRevenue: 0,
        notes: '۱۰ دستگاه آزاد، ۲ دستگاه انبار، ۳ ثبت نام لیزینگ، ۱ ثبت نام کارخانه. (فروش برقی جایزه دارد: ۱۵ درصد پورسانت روی کمیسیون)',
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
    },
    {
        id: 'target_aban_1405',
        title: 'تارگت فروش آبان ماه ۱۴۰۵',
        periodType: 'MONTHLY',
        periodLabel: 'آبان ۱۴۰۵',
        targetUnits: 25,
        targetRevenue: 0,
        notes: 'تارگت آبان: ۲۵ خودرو در مجموع برای کل تیم فروش.',
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
    },
    {
        id: 'target_azar_1405',
        title: 'تارگت فروش آذر ماه ۱۴۰۵',
        periodType: 'MONTHLY',
        periodLabel: 'آذر ۱۴۰۵',
        targetUnits: 3, // 3 حواله کل تیم
        targetRevenue: 0,
        notes: 'تارگت آذر: ۳ حواله تا آخر ماه برای کل تیم فروش.',
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
    },
];

export const getSalesTargets = (): SalesTarget[] => {
    const list = readJson<SalesTarget[]>(KEYS.TARGETS, []);
    if (list.length === 0) {
        writeJson(KEYS.TARGETS, DEFAULT_SALES_TARGETS);
        return DEFAULT_SALES_TARGETS;
    }
    return list;
};
export const saveSalesTarget = (target: SalesTarget): SalesTarget[] => {
    const list = getSalesTargets();
    const idx = list.findIndex((t) => t.id === target.id);
    const next = idx >= 0 ? list.map((t) => (t.id === target.id ? target : t)) : [target, ...list];
    writeJson(KEYS.TARGETS, next);
    return next;
};
export const deleteSalesTarget = (id: string): SalesTarget[] => {
    const next = getSalesTargets().filter((t) => t.id !== id);
    writeJson(KEYS.TARGETS, next);
    return next;
};

// Target Markets
export const getTargetMarkets = (): TargetMarket[] => readJson<TargetMarket[]>(KEYS.MARKETS, []);
export const saveTargetMarket = (market: TargetMarket): TargetMarket[] => {
    const list = getTargetMarkets();
    const idx = list.findIndex((m) => m.id === market.id);
    const next = idx >= 0 ? list.map((m) => (m.id === market.id ? market : m)) : [market, ...list];
    writeJson(KEYS.MARKETS, next);
    return next;
};
export const deleteTargetMarket = (id: string): TargetMarket[] => {
    const next = getTargetMarkets().filter((m) => m.id !== id);
    writeJson(KEYS.MARKETS, next);
    return next;
};

// Ad Channels
export const getAdChannels = (): AdChannel[] => {
    const existing = readJson<AdChannel[] | null>(KEYS.CHANNELS, null);
    if (existing === null) {
        return DEFAULT_AD_CHANNELS;
    }
    return Array.isArray(existing) ? existing : DEFAULT_AD_CHANNELS;
};
export const saveAdChannel = (channel: AdChannel): AdChannel[] => {
    const list = getAdChannels();
    const idx = list.findIndex((c) => c.id === channel.id);
    const next = idx >= 0 ? list.map((c) => (c.id === channel.id ? channel : c)) : [channel, ...list];
    writeJson(KEYS.CHANNELS, next);
    return next;
};
export const deleteAdChannel = (id: string): AdChannel[] => {
    const next = getAdChannels().filter((c) => c.id !== id);
    writeJson(KEYS.CHANNELS, next);
    return next;
};

// Published Content
export const getPublishedContentList = (): PublishedContent[] => readJson<PublishedContent[]>(KEYS.CONTENT, []);
export const savePublishedContent = (item: PublishedContent): PublishedContent[] => {
    const list = getPublishedContentList();
    const idx = list.findIndex((c) => c.id === item.id);
    const next = idx >= 0 ? list.map((c) => (c.id === item.id ? item : c)) : [item, ...list];
    writeJson(KEYS.CONTENT, next);
    return next;
};
export const deletePublishedContent = (id: string): PublishedContent[] => {
    const next = getPublishedContentList().filter((c) => c.id !== id);
    writeJson(KEYS.CONTENT, next);
    return next;
};

// Weekly Digital Reports (Website & Social Media)
export const getWeeklyDigitalReports = (): WeeklyDigitalReport[] => readJson<WeeklyDigitalReport[]>(KEYS.WEEKLY, []);
export const saveWeeklyDigitalReport = (report: WeeklyDigitalReport): WeeklyDigitalReport[] => {
    const list = getWeeklyDigitalReports();
    const idx = list.findIndex((r) => r.id === report.id);
    const next = idx >= 0 ? list.map((r) => (r.id === report.id ? report : r)) : [report, ...list];
    writeJson(KEYS.WEEKLY, next);
    return next;
};
export const deleteWeeklyDigitalReport = (id: string): WeeklyDigitalReport[] => {
    const next = getWeeklyDigitalReports().filter((r) => r.id !== id);
    writeJson(KEYS.WEEKLY, next);
    return next;
};
