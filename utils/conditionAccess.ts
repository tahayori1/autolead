import type { MyProfile } from '../types';

/**
 * Determines whether a logged-in user is part of Sales Staff or Management.
 * External partner/colleague roles can view partner_notes but MUST NOT see owner info,
 * contract status, attorney status, or owner notes.
 */
export const isSalesOrManagementProfile = (profile?: MyProfile | any | null): boolean => {
    if (!profile) return false;

    const isAdmin =
        profile.isAdmin === 1 ||
        profile.isAdmin === true ||
        profile.permission_level === 0 ||
        (typeof profile.userLevel === 'number' && profile.userLevel >= 10) ||
        (typeof profile.level === 'number' && profile.level >= 10);

    if (isAdmin) return true;

    const roleId = String(profile.roleId || profile.role_id || '').trim().toLowerCase();
    const roleTitle = String(profile.roleTitle || profile.role_title || profile.role || '').trim().toLowerCase();

    const isExternalPartner =
        roleId.includes('partner') ||
        roleId.includes('colleague') ||
        roleId.includes('dealer') ||
        roleId.includes('showroom') ||
        roleTitle.includes('همکار') ||
        roleTitle.includes('نمایشگاه همکار') ||
        roleTitle.includes('واسطه');

    if (isExternalPartner) return false;

    const salesRoleIds = new Set([
        'software-author',
        'management',
        'sales-manager',
        'sales-supervisor',
        'sales-expert',
        'customer-affairs',
    ]);

    if (salesRoleIds.has(roleId)) return true;

    if (
        roleTitle.includes('مدیر کل') ||
        roleTitle.includes('مدیریت') ||
        roleTitle.includes('مدیر فروش') ||
        roleTitle.includes('سرپرست فروش') ||
        roleTitle.includes('کارشناس فروش') ||
        roleTitle.includes('پرسنل فروش') ||
        roleTitle.includes('فروش') ||
        roleTitle.includes('امور مشتریان')
    ) {
        return true;
    }

    return false;
};

/**
 * Both partners/colleagues and sales staff can see partner_notes when authenticated.
 * Public visitors never receive or see partner_notes.
 */
export const canViewPartnerNotes = (profile?: MyProfile | any | null): boolean => {
    if (!profile) return false;
    return true;
};

/**
 * Owner name/phone, contract status (قولنامه), attorney status (وکالتنامه),
 * and owner notes are strictly restricted to sales staff & management.
 */
export const canViewSalesOwnerInfo = (profile?: MyProfile | any | null): boolean => {
    return isSalesOrManagementProfile(profile);
};

export const CONTRACT_STATUS_PRESETS = [
    'قولنامه ندارد',
    'پیش‌قولنامه',
    'قولنامه تنظیم شده',
    'در حال انتقال سند',
    'تسویه و تکمیل شده',
] as const;

export const ATTORNEY_STATUS_PRESETS = [
    'وکالتنامه ندارد',
    'وکالت کاری',
    'وکالت تعویض پلاک',
    'وکالت فروش بلاعزل',
    'وکالت مدت‌دار / نیازمند تمدید',
] as const;
