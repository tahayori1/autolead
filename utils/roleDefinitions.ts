import type { UserRoleDefinition } from '../types';

export const SYSTEM_ROLE_LEVELS: { level: number; title: string; description: string; color: string }[] = [
    { level: 10, title: 'سطح ۱۰ - دسترسی کامل (نویسنده نرم افزار / مدیریت)', description: 'دسترسی کامل و نامحدود به تمامی ماژول‌ها، تنظیمات و کاربران', color: 'rose' },
    { level: 8, title: 'سطح ۸ - مدیر فروش', description: 'مدیریت کامل فروش، سفارشات، گزارشات و کارشناسان فروش', color: 'indigo' },
    { level: 7, title: 'سطح ۷ - سرپرست حسابداری', description: 'مدیریت اسناد مالی، کمیسیون، مساعده و گزارشات مالی', color: 'teal' },
    { level: 6, title: 'سطح ۶ - منابع انسانی', description: 'مدیریت تردد، مرخصی، اضافه‌کاری، چارت و فعالیت‌های پرسنل', color: 'pink' },
    { level: 5, title: 'سطح ۵ - تبلیغات و امور مشتریان', description: 'مدیریت کمپین‌ها، باشگاه مشتریان، نظرسنجی و ارتباط با مشتری', color: 'sky' },
    { level: 4, title: 'سطح ۴ - کارشناسان و تدارکات', description: 'عملیات روزمره فروش، حسابداری، انبار و تدارکات', color: 'emerald' },
];

export const DEFAULT_SYSTEM_ROLES: UserRoleDefinition[] = [
    {
        id: 'software-author',
        name: 'نویسنده نرم افزار (دسترسی کامل)',
        code: 'SOFTWARE_AUTHOR',
        description: 'دسترسی کامل و نامحدود فنی و مدیریتی به تمامی ماژول‌ها، تنظیمات سرور، کاربران و داده‌ها',
        level: 10,
        color: 'purple',
        isSystem: true,
        permissions: [] // Level 10 has implicit full access
    },
    {
        id: 'management',
        name: 'مدیریت (دسترسی کامل)',
        code: 'MANAGEMENT',
        description: 'دسترسی کامل و نامحدود مدیریت ارشد به کلیه ماژول‌ها، گزارشات، کاربران و تنظیمات سامانه',
        level: 10,
        color: 'rose',
        isSystem: true,
        permissions: [] // Level 10 has implicit full access
    },
    {
        id: 'sales-manager',
        name: 'مدیر فروش',
        code: 'SALES_MANAGER',
        description: 'مدیریت و نظارت کامل بر فرآیند فروش، شرایط واگذاری، سفارشات، قراردادها و گزارشات فروش',
        level: 8,
        color: 'indigo',
        isSystem: true,
        permissions: [
            { module: 'users', actions: ['view', 'add', 'edit', 'delete'] },
            { module: 'conditions', actions: ['view', 'add', 'edit', 'delete'] },
            { module: 'cars', actions: ['view', 'add', 'edit', 'delete'] },
            { module: 'used-cars', actions: ['view', 'add', 'edit', 'delete'] },
            { module: 'prices', actions: ['view', 'add', 'edit', 'delete'] },
            { module: 'orders', actions: ['view', 'add', 'edit', 'delete'] },
            { module: 'bank-letter', actions: ['view', 'add', 'edit', 'delete'] },
            { module: 'vehicle-exit', actions: ['view', 'add', 'edit', 'delete'] },
            { module: 'zero-car-delivery', actions: ['view', 'add', 'edit', 'delete'] },
            { module: 'inventory', actions: ['view', 'add', 'edit', 'delete'] },
            { module: 'announcements', actions: ['view', 'add', 'edit', 'delete'] },
            { module: 'commission', actions: ['view', 'add', 'edit', 'delete'] },
            { module: 'collaboration', actions: ['view', 'add', 'edit', 'delete'] },
            { module: 'collaboration-cars', actions: ['view', 'add', 'edit', 'delete'] },
            { module: 'reports', actions: ['view', 'add', 'edit', 'delete'] },
            { module: 'activity-management', actions: ['view', 'add', 'edit', 'delete'] },
            { module: 'customer-club', actions: ['view', 'add', 'edit'] },
            { module: 'notification-center', actions: ['view', 'add', 'edit'] },
            { module: 'advertising-report', actions: ['view', 'add', 'edit'] },
            { module: 'meeting-minutes', actions: ['view', 'add', 'edit'] },
            { module: 'corrective-actions', actions: ['view', 'add', 'edit'] },
            { module: 'poll', actions: ['view', 'add', 'edit'] },
            { module: 'leave-requests', actions: ['view', 'add'] },
            { module: 'overtime', actions: ['view', 'add'] },
            { module: 'salary-advance', actions: ['view', 'add'] },
            { module: 'anonymous-feedback', actions: ['view', 'add'] },
            { module: 'org-chart', actions: ['view'] },
            { module: 'attendance', actions: ['view'] }
        ]
    },
    {
        id: 'sales-expert',
        name: 'کارشناس فروش',
        code: 'SALES_EXPERT',
        description: 'ثبت و پیگیری مشتریان، سفارشات فروش، فرم‌های خروج و مشاهده قیمت و موجودی خودروها',
        level: 4,
        color: 'emerald',
        isSystem: true,
        permissions: [
            { module: 'users', actions: ['view', 'add', 'edit'] },
            { module: 'orders', actions: ['view', 'add', 'edit'] },
            { module: 'bank-letter', actions: ['view', 'add', 'edit'] },
            { module: 'activity-management', actions: ['view', 'add', 'edit'] },
            { module: 'vehicle-exit', actions: ['view', 'add'] },
            { module: 'zero-car-delivery', actions: ['view', 'add'] },
            { module: 'leave-requests', actions: ['view', 'add'] },
            { module: 'overtime', actions: ['view', 'add'] },
            { module: 'salary-advance', actions: ['view', 'add'] },
            { module: 'anonymous-feedback', actions: ['view', 'add'] },
            { module: 'conditions', actions: ['view'] },
            { module: 'cars', actions: ['view'] },
            { module: 'used-cars', actions: ['view'] },
            { module: 'prices', actions: ['view'] },
            { module: 'inventory', actions: ['view'] },
            { module: 'announcements', actions: ['view'] },
            { module: 'collaboration', actions: ['view'] },
            { module: 'collaboration-cars', actions: ['view'] },
            { module: 'commission', actions: ['view'] },
            { module: 'customer-club', actions: ['view'] },
            { module: 'org-chart', actions: ['view'] }
        ]
    },
    {
        id: 'advertising',
        name: 'تبلیغات',
        code: 'ADVERTISING',
        description: 'مدیریت کمپین‌های تبلیغاتی، بازاریابی، اطلاعیه‌ها، نظرسنجی و مشاهده اطلاعات محصولات',
        level: 5,
        color: 'amber',
        isSystem: true,
        permissions: [
            { module: 'advertising-report', actions: ['view', 'add', 'edit', 'delete'] },
            { module: 'announcements', actions: ['view', 'add', 'edit', 'delete'] },
            { module: 'activity-management', actions: ['view', 'add', 'edit'] },
            { module: 'poll', actions: ['view', 'add', 'edit'] },
            { module: 'notification-center', actions: ['view', 'add'] },
            { module: 'leave-requests', actions: ['view', 'add'] },
            { module: 'overtime', actions: ['view', 'add'] },
            { module: 'salary-advance', actions: ['view', 'add'] },
            { module: 'anonymous-feedback', actions: ['view', 'add'] },
            { module: 'cars', actions: ['view'] },
            { module: 'used-cars', actions: ['view'] },
            { module: 'conditions', actions: ['view'] },
            { module: 'prices', actions: ['view'] },
            { module: 'inventory', actions: ['view'] },
            { module: 'reports', actions: ['view'] },
            { module: 'org-chart', actions: ['view'] }
        ]
    },
    {
        id: 'customer-affairs',
        name: 'امور مشتریان',
        code: 'CUSTOMER_AFFAIRS',
        description: 'مدیریت CRM، باشگاه مشتریان، نظرسنجی، اعلان‌ها، رسیدگی به شکایات و اقدامات اصلاحی',
        level: 5,
        color: 'sky',
        isSystem: true,
        permissions: [
            { module: 'users', actions: ['view', 'add', 'edit', 'delete'] },
            { module: 'customer-club', actions: ['view', 'add', 'edit', 'delete'] },
            { module: 'poll', actions: ['view', 'add', 'edit', 'delete'] },
            { module: 'notification-center', actions: ['view', 'add', 'edit', 'delete'] },
            { module: 'activity-management', actions: ['view', 'add', 'edit'] },
            { module: 'corrective-actions', actions: ['view', 'add', 'edit'] },
            { module: 'leave-requests', actions: ['view', 'add'] },
            { module: 'overtime', actions: ['view', 'add'] },
            { module: 'salary-advance', actions: ['view', 'add'] },
            { module: 'anonymous-feedback', actions: ['view', 'add'] },
            { module: 'conditions', actions: ['view'] },
            { module: 'cars', actions: ['view'] },
            { module: 'used-cars', actions: ['view'] },
            { module: 'prices', actions: ['view'] },
            { module: 'orders', actions: ['view'] },
            { module: 'announcements', actions: ['view'] },
            { module: 'reports', actions: ['view'] },
            { module: 'org-chart', actions: ['view'] }
        ]
    },
    {
        id: 'accounting-supervisor',
        name: 'سرپرست حسابداری',
        code: 'ACCOUNTING_SUPERVISOR',
        description: 'نظارت و مدیریت کامل اسناد مالی، کمیسیون‌ها، مساعده، اضافه‌کاری، قراردادها و گزارشات مالی',
        level: 7,
        color: 'teal',
        isSystem: true,
        permissions: [
            { module: 'commission', actions: ['view', 'add', 'edit', 'delete'] },
            { module: 'salary-advance', actions: ['view', 'add', 'edit', 'delete'] },
            { module: 'bank-letter', actions: ['view', 'add', 'edit', 'delete'] },
            { module: 'overtime', actions: ['view', 'add', 'edit', 'delete'] },
            { module: 'orders', actions: ['view', 'add', 'edit'] },
            { module: 'vehicle-exit', actions: ['view', 'add', 'edit'] },
            { module: 'reports', actions: ['view', 'add', 'edit'] },
            { module: 'activity-management', actions: ['view', 'add', 'edit'] },
            { module: 'meeting-minutes', actions: ['view', 'add', 'edit'] },
            { module: 'corrective-actions', actions: ['view', 'add', 'edit'] },
            { module: 'leave-requests', actions: ['view', 'add'] },
            { module: 'anonymous-feedback', actions: ['view', 'add'] },
            { module: 'users', actions: ['view'] },
            { module: 'conditions', actions: ['view'] },
            { module: 'cars', actions: ['view'] },
            { module: 'used-cars', actions: ['view'] },
            { module: 'prices', actions: ['view'] },
            { module: 'inventory', actions: ['view'] },
            { module: 'zero-car-delivery', actions: ['view'] },
            { module: 'storage-center', actions: ['view'] },
            { module: 'attendance', actions: ['view'] },
            { module: 'announcements', actions: ['view'] },
            { module: 'org-chart', actions: ['view'] }
        ]
    },
    {
        id: 'accounting-expert',
        name: 'کارشناس حسابداری',
        code: 'ACCOUNTING_EXPERT',
        description: 'ثبت و بررسی اسناد مالی، محاسبه کمیسیون، امور بانکی و مشاهده گزارشات مالی',
        level: 4,
        color: 'cyan',
        isSystem: true,
        permissions: [
            { module: 'commission', actions: ['view', 'add', 'edit'] },
            { module: 'bank-letter', actions: ['view', 'add', 'edit'] },
            { module: 'activity-management', actions: ['view', 'add', 'edit'] },
            { module: 'salary-advance', actions: ['view', 'add'] },
            { module: 'leave-requests', actions: ['view', 'add'] },
            { module: 'overtime', actions: ['view', 'add'] },
            { module: 'anonymous-feedback', actions: ['view', 'add'] },
            { module: 'orders', actions: ['view'] },
            { module: 'vehicle-exit', actions: ['view'] },
            { module: 'users', actions: ['view'] },
            { module: 'conditions', actions: ['view'] },
            { module: 'prices', actions: ['view'] },
            { module: 'zero-car-delivery', actions: ['view'] },
            { module: 'inventory', actions: ['view'] },
            { module: 'reports', actions: ['view'] },
            { module: 'announcements', actions: ['view'] },
            { module: 'org-chart', actions: ['view'] }
        ]
    },
    {
        id: 'procurement',
        name: 'تدارکات',
        code: 'PROCUREMENT',
        description: 'مدیریت انبار مرکزی، موجودی خودرو، ورود و خروج خودروها، تحویل و همکاری با نمایشگاه‌های همکار',
        level: 4,
        color: 'orange',
        isSystem: true,
        permissions: [
            { module: 'storage-center', actions: ['view', 'add', 'edit', 'delete'] },
            { module: 'inventory', actions: ['view', 'add', 'edit', 'delete'] },
            { module: 'zero-car-delivery', actions: ['view', 'add', 'edit', 'delete'] },
            { module: 'vehicle-exit', actions: ['view', 'add', 'edit', 'delete'] },
            { module: 'used-cars', actions: ['view', 'add', 'edit'] },
            { module: 'collaboration', actions: ['view', 'add', 'edit'] },
            { module: 'collaboration-cars', actions: ['view', 'add', 'edit'] },
            { module: 'activity-management', actions: ['view', 'add', 'edit'] },
            { module: 'leave-requests', actions: ['view', 'add'] },
            { module: 'overtime', actions: ['view', 'add'] },
            { module: 'salary-advance', actions: ['view', 'add'] },
            { module: 'anonymous-feedback', actions: ['view', 'add'] },
            { module: 'cars', actions: ['view'] },
            { module: 'conditions', actions: ['view'] },
            { module: 'prices', actions: ['view'] },
            { module: 'orders', actions: ['view'] },
            { module: 'announcements', actions: ['view'] },
            { module: 'org-chart', actions: ['view'] }
        ]
    },
    {
        id: 'human-resources',
        name: 'منابع انسانی',
        code: 'HUMAN_RESOURCES',
        description: 'مدیریت حضور و غیاب، مرخصی‌ها، اضافه‌کاری، مساعده، چارت سازمانی، فعالیت‌های پرسنل و صورتجلسات',
        level: 6,
        color: 'pink',
        isSystem: true,
        permissions: [
            { module: 'attendance', actions: ['view', 'add', 'edit', 'delete'] },
            { module: 'leave-requests', actions: ['view', 'add', 'edit', 'delete'] },
            { module: 'overtime', actions: ['view', 'add', 'edit', 'delete'] },
            { module: 'salary-advance', actions: ['view', 'add', 'edit', 'delete'] },
            { module: 'org-chart', actions: ['view', 'add', 'edit', 'delete'] },
            { module: 'activity-management', actions: ['view', 'add', 'edit', 'delete'] },
            { module: 'anonymous-feedback', actions: ['view', 'add', 'edit', 'delete'] },
            { module: 'meeting-minutes', actions: ['view', 'add', 'edit', 'delete'] },
            { module: 'corrective-actions', actions: ['view', 'add', 'edit', 'delete'] },
            { module: 'announcements', actions: ['view', 'add', 'edit'] },
            { module: 'poll', actions: ['view', 'add', 'edit'] },
            { module: 'reports', actions: ['view', 'add', 'edit'] },
            { module: 'access-control', actions: ['view'] }
        ]
    }
];

const LEGACY_ROLE_ID_MAP: Record<string, string> = {
    'super-admin': 'management',
    'sales-supervisor': 'sales-manager',
    'staff-office': 'sales-expert',
    'viewer': 'sales-expert'
};

/**
 * Merge base system roles with custom roles retrieved from the Permissions API endpoint.
 */
export const mergeRoles = (customRolesFromApi: UserRoleDefinition[] = []): UserRoleDefinition[] => {
    const customList = Array.isArray(customRolesFromApi) ? customRolesFromApi : [];
    const customFiltered = customList.filter(c => !DEFAULT_SYSTEM_ROLES.some(s => s.id === c.id));
    return [...DEFAULT_SYSTEM_ROLES, ...customFiltered];
};

/**
 * Checks whether a roleId grants full unrestricted admin access.
 */
export const isFullAccessRoleId = (roleId?: string): boolean => {
    if (!roleId) return false;
    return roleId === 'software-author' || roleId === 'management' || roleId === 'super-admin';
};

/**
 * Resolve the user's role, level, color and metadata using API data and available roles list.
 */
export const resolveUserRole = (
    username?: string, 
    currentRole?: string, 
    permLevel?: number,
    permRecord?: { roleId?: string; roleTitle?: string; level?: number; roleCode?: string },
    availableRoles?: UserRoleDefinition[]
): { roleId: string; roleTitle: string; userLevel: number; color: string; code: string; isSystem: boolean } => {
    const allRoles = availableRoles && availableRoles.length > 0 ? availableRoles : DEFAULT_SYSTEM_ROLES;

    // 1. Explicit roleId from Permissions API record (supporting legacy IDs seamlessly)
    if (permRecord && permRecord.roleId) {
        const mappedId = LEGACY_ROLE_ID_MAP[permRecord.roleId] || permRecord.roleId;
        const found = allRoles.find(r => r.id === mappedId) || allRoles.find(r => r.id === permRecord.roleId);
        if (found) {
            return {
                roleId: found.id,
                roleTitle: found.isSystem ? found.name : (permRecord.roleTitle || found.name),
                userLevel: permRecord.level !== undefined ? permRecord.level : found.level,
                color: found.color,
                code: found.code,
                isSystem: found.isSystem
            };
        }
    }

    // 2. Admin role or level 10 -> default to management (full access)
    if (currentRole === 'ADMIN' || permLevel === 0 || (permRecord && permRecord.level !== undefined && permRecord.level >= 10)) {
        const mgmtRole = DEFAULT_SYSTEM_ROLES.find(r => r.id === 'management') || DEFAULT_SYSTEM_ROLES[0];
        return {
            roleId: mgmtRole.id,
            roleTitle: permRecord?.roleTitle || mgmtRole.name,
            userLevel: 10,
            color: mgmtRole.color,
            code: mgmtRole.code,
            isSystem: true
        };
    }

    // 3. Match by numeric level
    const targetLevel = permRecord?.level !== undefined ? permRecord.level : permLevel;
    if (targetLevel !== undefined && targetLevel > 0) {
        const matched = allRoles.find(r => r.level === targetLevel);
        if (matched) {
            return {
                roleId: matched.id,
                roleTitle: matched.name,
                userLevel: matched.level,
                color: matched.color,
                code: matched.code,
                isSystem: matched.isSystem
            };
        }
    }

    // 4. Default to sales-expert
    const defaultRole = DEFAULT_SYSTEM_ROLES.find(r => r.id === 'sales-expert') || DEFAULT_SYSTEM_ROLES[3];
    return {
        roleId: defaultRole.id,
        roleTitle: defaultRole.name,
        userLevel: defaultRole.level,
        color: defaultRole.color,
        code: defaultRole.code,
        isSystem: true
    };
};
