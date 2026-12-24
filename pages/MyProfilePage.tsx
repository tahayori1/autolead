import React, { useState, useEffect } from 'react';
import { 
    updateUserCredentials, 
    hashPassword, 
    getMyProfile, 
    updateMyProfile, 
    formatJalaliDateTime, 
    getRelativeTimeAgo, 
    getUserPresenceStatus,
    recordUserActivity,
    submitPasswordResetRequest
} from '../services/api';
import type { MyProfile } from '../types';
import Toast from '../components/Toast';
import { UserIcon } from '../components/icons/UserIcon';
import Spinner from '../components/Spinner';
import { SecurityIcon } from '../components/icons/SecurityIcon';
import { CalendarIcon } from '../components/icons/CalendarIcon';
import { BoltIcon } from '../components/icons/BoltIcon';
import { evaluatePasswordStrength } from '../components/AdminResetPasswordModal';
import { Eye, EyeOff, CheckCircle2, KeyRound, AlertCircle } from 'lucide-react';

const ProfileField: React.FC<{ 
    label: string; 
    value: string; 
    onChange: (val: string) => void; 
    type?: string; 
    placeholder?: string;
    dir?: 'rtl' | 'ltr';
}> = ({ label, value, onChange, type = 'text', placeholder, dir = 'rtl' }) => (
    <div className="mb-4">
        <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1.5">{label}</label>
        <input
            type={type}
            value={value}
            onChange={(e) => onChange(e.target.value)}
            placeholder={placeholder}
            className="w-full px-3.5 py-2.5 border rounded-xl dark:bg-slate-700 dark:border-slate-600 dark:text-white border-slate-300 focus:ring-2 focus:ring-sky-500 outline-none text-sm transition-all"
            dir={dir}
        />
    </div>
);

const CredFormField: React.FC<{ 
    label: string; 
    name: string; 
    type: string; 
    value: string; 
    onChange: (e: React.ChangeEvent<HTMLInputElement>) => void; 
    error?: string; 
    disabled?: boolean; 
    placeholder?: string;
    showToggle?: boolean;
    onToggleVisibility?: () => void;
    isVisible?: boolean;
    readOnly?: boolean;
}> = ({
    label,
    name,
    type,
    value,
    onChange,
    error,
    disabled = false,
    placeholder,
    showToggle = false,
    onToggleVisibility,
    isVisible = false,
    readOnly = false
}) => (
    <div>
        <label htmlFor={name} className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1.5">{label}</label>
        <div className="relative">
            <input
                id={name}
                name={name}
                type={showToggle ? (isVisible ? 'text' : 'password') : type}
                value={value}
                onChange={onChange}
                disabled={disabled}
                readOnly={readOnly}
                placeholder={placeholder}
                className={`w-full ${showToggle ? 'pl-10 pr-3.5' : 'px-3.5'} py-2.5 border rounded-xl dark:bg-slate-700 dark:text-white ${
                    error ? 'border-red-500' : 'border-slate-300 dark:border-slate-600'
                } ${readOnly ? 'bg-slate-50 dark:bg-slate-800 opacity-80' : ''} focus:ring-2 focus:ring-sky-500 outline-none text-sm transition-all font-mono`}
                dir="ltr"
            />
            {showToggle && onToggleVisibility && (
                <button
                    type="button"
                    onClick={onToggleVisibility}
                    className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200"
                    aria-label={isVisible ? 'مخفی کردن رمز' : 'نمایش رمز'}
                >
                    {isVisible ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
            )}
        </div>
        {error && <p className="text-xs text-red-500 mt-1 font-medium">{error}</p>}
    </div>
);

const MyProfilePage: React.FC = () => {
    const [profileData, setProfileData] = useState<Partial<MyProfile>>({});
    const [profileLoading, setProfileLoading] = useState(true);
    const [profileSaving, setProfileSaving] = useState(false);

    const [credForm, setCredForm] = useState({
        username: '',
        currentPassword: '',
        newPassword: '',
        confirmNewPassword: ''
    });
    const [showCurrentPwd, setShowCurrentPwd] = useState(false);
    const [showNewPwd, setShowNewPwd] = useState(false);
    const [credSaving, setCredSaving] = useState(false);
    const [credErrors, setCredErrors] = useState<Record<string, string>>({});
    const [credSuccess, setCredSuccess] = useState<string | null>(null);
    const [resetRequesting, setResetRequesting] = useState(false);
    
    const [toast, setToast] = useState<{ message: string; type: 'success' | 'error' } | null>(null);

    useEffect(() => {
        recordUserActivity('مشاهده پروفایل من');
        fetchProfile();

        const handleActivityUpdate = () => {
            fetchProfile();
        };
        window.addEventListener('user-activity-updated', handleActivityUpdate);
        return () => {
            window.removeEventListener('user-activity-updated', handleActivityUpdate);
        };
    }, []);

    const fetchProfile = async () => {
        setProfileLoading(true);
        try {
            const data = await getMyProfile();
            if (data && 'id' in data) {
                setProfileData(data as MyProfile);
                setCredForm(prev => ({ ...prev, username: (data as MyProfile).username || '' }));
            }
        } catch (err) {
            showToast('خطا در بارگذاری پروفایل', 'error');
        } finally {
            setProfileLoading(false);
        }
    };

    const showToast = (message: string, type: 'success' | 'error') => {
        setToast({ message, type });
    };

    const handleProfileChange = (field: keyof MyProfile, value: string) => {
        setProfileData(prev => ({ ...prev, [field]: value }));
    };

    const handleSaveProfile = async () => {
        setProfileSaving(true);
        try {
            const payload: Partial<MyProfile> = {
                full_name: profileData.full_name,
                mobile: profileData.mobile,
                email: profileData.email,
                birth_date: profileData.birth_date,
                mbti: profileData.mbti,
                description: profileData.description,
                whatsapp_apikey: profileData.whatsapp_apikey,
            };
            await updateMyProfile(payload);
            recordUserActivity('ویرایش مشخصات پروفایل');
            showToast('اطلاعات پروفایل با موفقیت ذخیره شد.', 'success');
        } catch (err) {
            showToast('خطا در ذخیره پروفایل', 'error');
        } finally {
            setProfileSaving(false);
        }
    };

    const handleCredFormChange = (e: React.ChangeEvent<HTMLInputElement>) => {
        const { name, value } = e.target;
        setCredForm(prev => ({ ...prev, [name]: value }));
        setCredSuccess(null);
        if (credErrors[name] || credErrors.general) {
            setCredErrors(prevErrors => {
                const newErrors = { ...prevErrors };
                delete newErrors[name];
                delete newErrors.general;
                return newErrors;
            });
        }
    };

    const validateCredentials = (): boolean => {
        const newErrors: Record<string, string> = {};
        if (!credForm.currentPassword) {
            newErrors.currentPassword = 'رمز عبور فعلی الزامی است.';
        }
        const usernameChanged = Boolean(credForm.username.trim() && credForm.username.trim() !== (profileData.username || ''));
        if (!credForm.newPassword && !usernameChanged) {
            newErrors.general = 'حداقل رمز عبور جدید یا نام کاربری جدید باید وارد شود.';
        }
        if (credForm.newPassword) {
            if (credForm.newPassword.length < 6) {
                newErrors.newPassword = 'رمز عبور جدید باید حداقل ۶ کاراکتر باشد.';
            } else if (credForm.newPassword === credForm.currentPassword) {
                newErrors.newPassword = 'رمز عبور جدید نمی‌تواند با رمز عبور فعلی یکسان باشد.';
            }
            if (credForm.newPassword !== credForm.confirmNewPassword) {
                newErrors.confirmNewPassword = 'رمزهای عبور جدید مطابقت ندارند.';
            }
        }
        setCredErrors(newErrors);
        return Object.keys(newErrors).length === 0;
    };

    const handleChangeCredentialsSubmit = async (e: React.FormEvent) => {
        e.preventDefault();
        setCredSuccess(null);
        if (!validateCredentials()) return;
        
        setCredSaving(true);
        try {
            const currentPasswordHash = await hashPassword(credForm.currentPassword);
            const newPasswordHash = credForm.newPassword ? await hashPassword(credForm.newPassword) : undefined;
            const trimmedUsername = credForm.username.trim();
            const newUsername = trimmedUsername && trimmedUsername !== profileData.username ? trimmedUsername : '';

            await updateUserCredentials(
                currentPasswordHash,
                newUsername,
                newPasswordHash,
                profileData?.username || '',
                typeof profileData?.id === 'number' ? profileData.id : undefined
            );
            recordUserActivity('تغییر اطلاعات ورود و رمز عبور');
            setCredSuccess('رمز عبور و اطلاعات ورود شما با موفقیت روی سرور به‌روزرسانی شد.');
            showToast('رمز عبور با موفقیت تغییر یافت.', 'success');
            setCredForm(prev => ({
                ...prev,
                username: newUsername || prev.username,
                currentPassword: '',
                newPassword: '',
                confirmNewPassword: ''
            }));
            if (newUsername) {
                setProfileData(prev => ({ ...prev, username: newUsername }));
            }
        } catch (err) {
            const errorMessage = err instanceof Error ? err.message : 'خطا در به‌روزرسانی اطلاعات';
            setCredErrors({ general: errorMessage });
            showToast(errorMessage, 'error');
        } finally {
            setCredSaving(false);
        }
    };

    const handleRequestResetToAdmin = async () => {
        const uname = profileData.username || credForm.username;
        if (!uname) {
            showToast('نام کاربری یافت نشد.', 'error');
            return;
        }
        setResetRequesting(true);
        try {
            const req = await submitPasswordResetRequest({
                username: uname,
                fullName: profileData.full_name || undefined,
                contactInfo: profileData.mobile || profileData.email || undefined,
                reason: 'درخواست ریست رمز عبور از صفحه پروفایل (فراموشی رمز فعلی)'
            });
            showToast(`درخواست بازیابی با کد پیگیری ${req.trackingCode} برای مدیر سیستم ارسال شد.`, 'success');
        } catch {
            showToast('خطا در ارسال درخواست بازیابی به مدیر.', 'error');
        } finally {
            setResetRequesting(false);
        }
    };

    const strength = evaluatePasswordStrength(credForm.newPassword);
    const presence = getUserPresenceStatus(profileData.last_activity);
    const isAdmin = profileData.isAdmin === 1;

    return (
        <div className="container mx-auto px-4 sm:px-6 lg:px-8 py-8 space-y-8">
            {/* Page Header */}
            <div className="bg-white dark:bg-slate-800 p-6 rounded-2xl shadow-sm border border-slate-200 dark:border-slate-700 flex flex-col md:flex-row justify-between items-start md:items-center gap-4">
                <div className="flex items-center gap-4">
                    <div className="w-14 h-14 bg-sky-100 dark:bg-sky-900/50 rounded-2xl text-sky-600 dark:text-sky-300 flex items-center justify-center font-black text-xl shadow-xs">
                        {profileData.full_name ? profileData.full_name.charAt(0) : (profileData.username ? profileData.username.charAt(0).toUpperCase() : <UserIcon className="w-7 h-7" />)}
                    </div>
                    <div>
                        <div className="flex items-center gap-2">
                            <h2 className="text-2xl font-black text-slate-800 dark:text-white">
                                {profileData.full_name || profileData.username || 'پروفایل کاربر'}
                            </h2>
                            <span className={`px-2.5 py-0.5 rounded-lg text-xs font-black ${isAdmin ? 'bg-rose-100 text-rose-700 dark:bg-rose-950/50 dark:text-rose-300' : 'bg-blue-100 text-blue-700 dark:bg-blue-950/50 dark:text-blue-300'}`}>
                                {isAdmin ? 'مدیر کل' : 'کارمند'}
                            </span>
                        </div>
                        <p className="text-xs text-slate-400 font-mono mt-0.5" dir="ltr">
                            @{profileData.username || 'user'}
                        </p>
                    </div>
                </div>

                <div className="flex items-center gap-2">
                    <span className={`inline-flex items-center gap-2 px-3 py-1.5 rounded-xl text-xs font-bold ${presence.colorClass}`}>
                        <span className={`w-2.5 h-2.5 rounded-full ${presence.dotClass}`}></span>
                        {presence.label}
                    </span>
                </div>
            </div>

            {/* Account Activity Summary Cards */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div className="bg-white dark:bg-slate-800 p-5 rounded-2xl border border-slate-200 dark:border-slate-700 shadow-sm flex items-start justify-between">
                    <div className="space-y-1">
                        <span className="text-xs font-bold text-slate-500 dark:text-slate-400 flex items-center gap-1.5">
                            <CalendarIcon className="w-4 h-4 text-emerald-500" />
                            تاریخ عضویت و ثبت‌نام
                        </span>
                        <p className="text-base font-black text-slate-800 dark:text-white font-mono mt-2">
                            {formatJalaliDateTime(profileData.register_time)}
                        </p>
                        <p className="text-xs text-slate-400">
                            {getRelativeTimeAgo(profileData.register_time)}
                        </p>
                    </div>
                    <div className="w-10 h-10 rounded-xl bg-emerald-50 dark:bg-emerald-950/30 flex items-center justify-center text-emerald-600">
                        <CalendarIcon className="w-5 h-5" />
                    </div>
                </div>

                <div className="bg-white dark:bg-slate-800 p-5 rounded-2xl border border-slate-200 dark:border-slate-700 shadow-sm flex items-start justify-between">
                    <div className="space-y-1">
                        <span className="text-xs font-bold text-slate-500 dark:text-slate-400 flex items-center gap-1.5">
                            <SecurityIcon className="w-4 h-4 text-sky-500" />
                            آخرین ورود به حساب
                        </span>
                        <p className="text-base font-black text-slate-800 dark:text-white font-mono mt-2">
                            {formatJalaliDateTime(profileData.last_login)}
                        </p>
                        <p className="text-xs text-slate-400">
                            {getRelativeTimeAgo(profileData.last_login)}
                        </p>
                    </div>
                    <div className="w-10 h-10 rounded-xl bg-sky-50 dark:bg-sky-950/30 flex items-center justify-center text-sky-600">
                        <SecurityIcon className="w-5 h-5" />
                    </div>
                </div>

                <div className="bg-white dark:bg-slate-800 p-5 rounded-2xl border border-slate-200 dark:border-slate-700 shadow-sm flex items-start justify-between">
                    <div className="space-y-1">
                        <span className="text-xs font-bold text-slate-500 dark:text-slate-400 flex items-center gap-1.5">
                            <BoltIcon className="w-4 h-4 text-amber-500" />
                            آخرین فعالیت و حضور
                        </span>
                        <p className="text-base font-black text-slate-800 dark:text-white font-mono mt-2">
                            {getRelativeTimeAgo(profileData.last_activity)}
                        </p>
                        <p className="text-xs text-slate-400 truncate max-w-[200px]" title={profileData.last_activity_action || 'فعالیت در سامانه'}>
                            {profileData.last_activity_action || 'حضور در سامانه'}
                        </p>
                    </div>
                    <div className="w-10 h-10 rounded-xl bg-amber-50 dark:bg-amber-950/30 flex items-center justify-center text-amber-600">
                        <BoltIcon className="w-5 h-5" />
                    </div>
                </div>
            </div>

            {/* Forms Grid: Personal Information + Security */}
            <div className="grid grid-cols-1 xl:grid-cols-2 gap-8">
                {/* Personal & Professional Info */}
                <div className="bg-white dark:bg-slate-800 p-6 rounded-2xl shadow-sm border border-slate-200 dark:border-slate-700 h-fit space-y-6">
                    <h3 className="text-lg font-black text-slate-800 dark:text-white flex items-center gap-2 pb-4 border-b border-slate-100 dark:border-slate-700">
                        <span className="w-2 h-6 bg-sky-500 rounded-full"></span>
                        مشخصات فردی و شغلی
                    </h3>
                    
                    {profileLoading ? (
                        <div className="flex justify-center p-12"><Spinner /></div>
                    ) : (
                        <div className="space-y-4">
                            <div className="grid grid-cols-1 md:grid-cols-2 gap-x-4">
                                <ProfileField label="نام و نام خانوادگی" value={profileData.full_name || ''} onChange={v => handleProfileChange('full_name', v)} placeholder="نام کامل" />
                                <ProfileField label="شماره تماس (موبایل)" value={profileData.mobile || ''} onChange={v => handleProfileChange('mobile', v)} dir="ltr" placeholder="0912..." />
                                <ProfileField label="پست الکترونیکی (ایمیل)" value={profileData.email || ''} onChange={v => handleProfileChange('email', v)} dir="ltr" type="email" placeholder="user@domain.com" />
                                <ProfileField label="تاریخ تولد" value={profileData.birth_date || ''} onChange={v => handleProfileChange('birth_date', v)} placeholder="مثال: 1370/01/01" dir="ltr" />
                                <ProfileField label="تیپ شخصیتی (MBTI)" value={profileData.mbti || ''} onChange={v => handleProfileChange('mbti', v)} placeholder="مثال: ISTJ" />
                                <div className="md:col-span-2">
                                    <ProfileField label="API Key واتساپ" value={profileData.whatsapp_apikey || ''} onChange={v => handleProfileChange('whatsapp_apikey', v)} dir="ltr" placeholder="کلید پیام‌رسان" />
                                </div>
                                <div className="md:col-span-2">
                                    <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1.5">توضیحات و بیوگرافی</label>
                                    <textarea
                                        value={profileData.description || ''}
                                        onChange={(e) => handleProfileChange('description', e.target.value)}
                                        rows={3}
                                        placeholder="توضیحات تکمیلی یا یادداشت شخصی..."
                                        className="w-full px-3.5 py-2.5 border rounded-xl dark:bg-slate-700 dark:border-slate-600 dark:text-white border-slate-300 focus:ring-2 focus:ring-sky-500 outline-none text-sm transition-all"
                                    />
                                </div>
                            </div>
                            <div className="flex justify-end pt-4 border-t border-slate-100 dark:border-slate-700">
                                <button 
                                    onClick={handleSaveProfile}
                                    disabled={profileSaving}
                                    className="px-8 py-2.5 bg-sky-600 text-white rounded-xl hover:bg-sky-700 disabled:bg-sky-400 flex items-center justify-center min-w-[140px] shadow-md shadow-sky-600/20 font-bold transition-all active:scale-95 text-sm"
                                >
                                    {profileSaving ? <Spinner /> : 'ذخیره مشخصات'}
                                </button>
                            </div>
                        </div>
                    )}
                </div>

                {/* Security & Credentials */}
                <div className="bg-white dark:bg-slate-800 p-6 rounded-2xl shadow-sm border border-slate-200 dark:border-slate-700 h-fit space-y-6">
                    <h3 className="text-lg font-black text-slate-800 dark:text-white flex items-center gap-2 pb-4 border-b border-slate-100 dark:border-slate-700">
                        <SecurityIcon className="w-6 h-6 text-rose-500" />
                        امنیت و تغییر رمز عبور
                    </h3>

                    <form onSubmit={handleChangeCredentialsSubmit} className="space-y-4">
                        <CredFormField
                            label="نام کاربری حساب"
                            name="username"
                            type="text"
                            value={credForm.username}
                            onChange={handleCredFormChange}
                            disabled={credSaving}
                            readOnly
                            placeholder="username"
                        />

                        <div>
                            <CredFormField 
                                label="رمز عبور فعلی (جهت تایید هویت)" 
                                name="currentPassword" 
                                type="password" 
                                value={credForm.currentPassword} 
                                onChange={handleCredFormChange} 
                                error={credErrors.currentPassword} 
                                disabled={credSaving} 
                                placeholder="رمز فعلی خود را وارد کنید"
                                showToggle
                                isVisible={showCurrentPwd}
                                onToggleVisibility={() => setShowCurrentPwd(p => !p)}
                            />
                            <div className="mt-1.5 text-left">
                                <button
                                    type="button"
                                    onClick={handleRequestResetToAdmin}
                                    disabled={resetRequesting}
                                    className="inline-flex items-center gap-1 text-[11px] font-bold text-sky-600 dark:text-sky-400 hover:underline disabled:opacity-50"
                                >
                                    <KeyRound className="w-3.5 h-3.5" />
                                    <span>{resetRequesting ? 'در حال ارسال درخواست...' : 'رمز فعلی را فراموش کرده‌ام (ارسال درخواست به مدیر)'}</span>
                                </button>
                            </div>
                        </div>

                        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                            <CredFormField 
                                label="رمز عبور جدید" 
                                name="newPassword" 
                                type="password" 
                                value={credForm.newPassword} 
                                onChange={handleCredFormChange} 
                                error={credErrors.newPassword} 
                                disabled={credSaving} 
                                placeholder="حداقل ۶ کاراکتر"
                                showToggle
                                isVisible={showNewPwd}
                                onToggleVisibility={() => setShowNewPwd(p => !p)}
                            />
                            <CredFormField 
                                label="تکرار رمز عبور جدید" 
                                name="confirmNewPassword" 
                                type="password" 
                                value={credForm.confirmNewPassword} 
                                onChange={handleCredFormChange} 
                                error={credErrors.confirmNewPassword} 
                                disabled={credSaving} 
                                placeholder="تکرار رمز جدید"
                                showToggle
                                isVisible={showNewPwd}
                                onToggleVisibility={() => setShowNewPwd(p => !p)}
                            />
                        </div>

                        {credForm.newPassword && (
                            <div className="space-y-1">
                                <div className="flex items-center justify-between text-[11px]">
                                    <span className="text-slate-500">قدرت رمز عبور جدید:</span>
                                    <span className={`font-bold ${strength.colorClass}`}>{strength.label}</span>
                                </div>
                                <div className="grid grid-cols-4 gap-1 h-1.5">
                                    {[1, 2, 3, 4].map((step) => (
                                        <div
                                            key={step}
                                            className={`rounded-full transition-colors ${
                                                step <= strength.score ? strength.barClass : 'bg-slate-200 dark:bg-slate-700'
                                            }`}
                                        />
                                    ))}
                                </div>
                            </div>
                        )}
                        
                        {credErrors.general && (
                            <div className="bg-red-50 dark:bg-red-900/20 text-red-600 dark:text-red-400 p-3 rounded-xl text-xs font-bold flex items-center gap-2 border border-red-200 dark:border-red-800">
                                <AlertCircle className="w-4 h-4 shrink-0" />
                                <span>{credErrors.general}</span>
                            </div>
                        )}

                        {credSuccess && (
                            <div className="bg-emerald-50 dark:bg-emerald-950/30 text-emerald-700 dark:text-emerald-300 p-3 rounded-xl text-xs font-bold flex items-center gap-2 border border-emerald-200 dark:border-emerald-800">
                                <CheckCircle2 className="w-4 h-4 shrink-0" />
                                <span>{credSuccess}</span>
                            </div>
                        )}

                        <div className="flex justify-end pt-4 border-t border-slate-100 dark:border-slate-700">
                            <button 
                                type="submit" 
                                disabled={credSaving} 
                                className="px-8 py-2.5 bg-rose-600 text-white rounded-xl hover:bg-rose-700 disabled:bg-rose-400 flex items-center justify-center min-w-[160px] shadow-md shadow-rose-600/20 transition-all active:scale-95 font-bold text-sm"
                            >
                                {credSaving ? <Spinner /> : 'به‌روزرسانی رمز عبور'}
                            </button>
                        </div>
                    </form>
                </div>
            </div>
            
            {toast && <Toast message={toast.message} type={toast.type} onClose={() => setToast(null)} />}
        </div>
    );
};

export default MyProfilePage;
