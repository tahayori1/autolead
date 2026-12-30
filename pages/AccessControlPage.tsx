import React, { useState, useEffect, useMemo } from 'react';
import { 
    getStaffUsers, 
    saveStaffUser, 
    deleteStaffUser, 
    hashPassword, 
    getUserProfileById, 
    formatJalaliDateTime, 
    getRelativeTimeAgo, 
    getUserPresenceStatus,
    recordUserActivity,
    getCustomRolesFromApi,
    saveCustomRoleToApi,
    deleteCustomRoleFromApi,
    getPasswordResetRequests,
    resolvePasswordResetRequest,
    deletePasswordResetRequest,
    updateUserProfileOnly,
    updateUserPermissionsOnly,
    updateUserPasswordOnly
} from '../services/api';
import type { PasswordResetRequest } from '../services/api';
import type { OrgChartNode, StaffUser, MyProfile, UserRoleDefinition } from '../types';
import { 
    SYSTEM_ROLE_LEVELS, 
    DEFAULT_SYSTEM_ROLES, 
    mergeRoles, 
    resolveUserRole,
    findRoleById,
    normalizeRoleId
} from '../utils/roleDefinitions';
import {
    ORG_CHART_UPDATED_EVENT,
    ORG_DEPARTMENTS,
    buildStarterOrgChartFromStaff,
    emitAccessControlUpdated,
    isOrgNodeOutOfSync,
    loadOrgNodes,
    saveAllOrgNodes,
    syncOrgChartWithStaffAndRoles,
    syncOrgNodeFromStaffChange
} from '../utils/orgAndActivityStore';
import Spinner from '../components/Spinner';
import Toast from '../components/Toast';
import DeleteConfirmModal from '../components/DeleteConfirmModal';
import PermissionMatrix, { ALL_MODULES_META } from '../components/PermissionMatrix';
import AccessHierarchyView from '../components/AccessHierarchyView';
import AdminResetPasswordModal, {
    evaluatePasswordStrength,
    generateStrongPassword
} from '../components/AdminResetPasswordModal';
import type { AdminResetPasswordTarget } from '../components/AdminResetPasswordModal';
import { 
    Users, 
    Shield, 
    ShieldCheck, 
    Plus, 
    Trash2, 
    Edit, 
    X, 
    Calendar, 
    Activity, 
    User, 
    Layers, 
    Search,
    KeyRound,
    CheckCircle2,
    LayoutGrid,
    List,
    RefreshCw,
    Eye,
    EyeOff,
    Clock,
    Copy,
    Check,
    GitBranch,
    Network,
    Building2,
    AlertTriangle
} from 'lucide-react';

type ModalUser = Omit<Partial<StaffUser & MyProfile>, 'id'> & { id?: number | string };

const MODULE_LABELS: Record<string, string> = ALL_MODULES_META.reduce<Record<string, string>>((acc, m) => {
    acc[m.key] = m.label;
    return acc;
}, {
    'settings': 'تنظیمات',
    'access-control': 'دسترسی‌ها'
});

const getRoleColorBadge = (color?: string) => {
    switch (color) {
        case 'rose':
            return 'bg-rose-100 text-rose-800 dark:bg-rose-950/60 dark:text-rose-300 border-rose-200 dark:border-rose-800';
        case 'indigo':
            return 'bg-indigo-100 text-indigo-800 dark:bg-indigo-950/60 dark:text-indigo-300 border-indigo-200 dark:border-indigo-800';
        case 'sky':
            return 'bg-sky-100 text-sky-800 dark:bg-sky-950/60 dark:text-sky-300 border-sky-200 dark:border-sky-800';
        case 'emerald':
            return 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800';
        case 'amber':
            return 'bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300 border-amber-200 dark:border-amber-800';
        case 'purple':
            return 'bg-purple-100 text-purple-800 dark:bg-purple-950/60 dark:text-purple-300 border-purple-200 dark:border-purple-800';
        case 'teal':
            return 'bg-teal-100 text-teal-800 dark:bg-teal-950/60 dark:text-teal-300 border-teal-200 dark:border-teal-800';
        case 'cyan':
            return 'bg-cyan-100 text-cyan-800 dark:bg-cyan-950/60 dark:text-cyan-300 border-cyan-200 dark:border-cyan-800';
        case 'orange':
            return 'bg-orange-100 text-orange-800 dark:bg-orange-950/60 dark:text-orange-300 border-orange-200 dark:border-orange-800';
        case 'pink':
            return 'bg-pink-100 text-pink-800 dark:bg-pink-950/60 dark:text-pink-300 border-pink-200 dark:border-pink-800';
        default:
            return 'bg-slate-100 text-slate-800 dark:bg-slate-800 dark:text-slate-300 border-slate-200 dark:border-slate-700';
    }
};

interface AccessControlPageProps {
    onNavigateToOrgChart?: () => void;
}

const AccessControlPage: React.FC<AccessControlPageProps> = ({ onNavigateToOrgChart }) => {
    const [activeTab, setActiveTab] = useState<'USERS' | 'HIERARCHY' | 'ROLES' | 'RESET_REQUESTS'>('USERS');
    const [users, setUsers] = useState<StaffUser[]>([]);
    const [roles, setRoles] = useState<UserRoleDefinition[]>(DEFAULT_SYSTEM_ROLES);
    const [orgNodes, setOrgNodes] = useState<OrgChartNode[]>([]);
    const [isSyncingOrg, setIsSyncingOrg] = useState(false);
    const [resetRequests, setResetRequests] = useState<PasswordResetRequest[]>([]);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState<string | null>(null);
    const [toast, setToast] = useState<{ message: string; type: 'success' | 'error' } | null>(null);
    const [searchQuery, setSearchQuery] = useState('');
    const [levelFilter, setLevelFilter] = useState<'ALL' | '10' | '8' | '6' | '4' | '2'>('ALL');
    const [roleFilter, setRoleFilter] = useState<string>('ALL');
    const [departmentFilter, setDepartmentFilter] = useState<string>('ALL');
    const [autoSyncOrgOnSave, setAutoSyncOrgOnSave] = useState<boolean>(true);
    const [viewMode, setViewMode] = useState<'cards' | 'table'>('cards');
    const [sortBy, setSortBy] = useState<'level' | 'name' | 'activity' | 'newest'>('level');

    // Dedicated Admin Password Reset Modal State
    const [isResetModalOpen, setIsResetModalOpen] = useState(false);
    const [resetTargetUser, setResetTargetUser] = useState<AdminResetPasswordTarget | null>(null);
    const [activeResetRequest, setActiveResetRequest] = useState<PasswordResetRequest | null>(null);

    // User Edit Modal State
    const [isModalOpen, setIsModalOpen] = useState(false);
    const [currentUser, setCurrentUser] = useState<ModalUser>({});
    const [selectedRoleId, setSelectedRoleId] = useState<string>('sales-expert');
    const [customLevel, setCustomLevel] = useState<number>(4);
    const [newPassword, setNewPassword] = useState('');
    const [confirmNewPassword, setConfirmNewPassword] = useState('');
    const [showModalPassword, setShowModalPassword] = useState(false);
    const [copiedModalCred, setCopiedModalCred] = useState(false);
    const [modalLoading, setModalLoading] = useState(false);
    const [isSaving, setIsSaving] = useState(false);
    const [modalTab, setModalTab] = useState<'profile' | 'access' | 'security' | 'activity'>('profile');
    
    // User Delete Modal State
    const [isDeleteModalOpen, setIsDeleteModalOpen] = useState(false);
    const [userToDelete, setUserToDelete] = useState<{id: number, username: string} | null>(null);

    // Custom Role Creation / Edit Modal State
    const [isRoleModalOpen, setIsRoleModalOpen] = useState(false);
    const [isSavingRole, setIsSavingRole] = useState(false);
    const [editingRole, setEditingRole] = useState<Partial<UserRoleDefinition>>({
        name: '',
        code: '',
        description: '',
        level: 4,
        color: 'indigo',
        department: ORG_DEPARTMENTS[1].name,
        parentRoleId: 'management',
        permissions: []
    });

    const fetchData = async () => {
        setLoading(true);
        setError(null);
        try {
            const [usersData, customRolesData, resetReqData, savedOrgNodes] = await Promise.all([
                getStaffUsers(),
                getCustomRolesFromApi(),
                getPasswordResetRequests().catch(() => []),
                loadOrgNodes().catch(() => [] as OrgChartNode[])
            ]);
            setUsers(usersData);
            const merged = mergeRoles(customRolesData);
            setRoles(merged);
            setResetRequests(resetReqData);
            setOrgNodes(savedOrgNodes);
        } catch (err) {
            setError('خطا در بارگذاری اطلاعات دسترسی و کاربران از سرور');
        } finally {
            setLoading(false);
        }
    };

    useEffect(() => {
        recordUserActivity('مشاهده مدیریت دسترسی و نقش‌های کاربران');
        fetchData();
    }, []);

    useEffect(() => {
        const handleRefresh = () => {
            fetchData();
        };
        const handleOrgUpdated = () => {
            loadOrgNodes().then(setOrgNodes).catch(() => {});
        };
        window.addEventListener('app-refresh', handleRefresh);
        window.addEventListener('user-activity-updated', handleRefresh);
        window.addEventListener(ORG_CHART_UPDATED_EVENT, handleOrgUpdated);
        return () => {
            window.removeEventListener('app-refresh', handleRefresh);
            window.removeEventListener('user-activity-updated', handleRefresh);
            window.removeEventListener(ORG_CHART_UPDATED_EVENT, handleOrgUpdated);
        };
    }, []);

    const showToast = (message: string, type: 'success' | 'error') => {
        setToast({ message, type });
    };

    const handleAddUser = () => {
        const nowIso = new Date().toISOString();
        const defaultRole = roles.find(r => r.id === 'sales-expert') || roles[0];
        
        setCurrentUser({ 
            id: `new-${Date.now()}`,
            username: '',
            fullName: '',
            full_name: '',
            role: 'STAFF', 
            roleTitle: defaultRole?.name || 'کارشناس فروش',
            roleId: defaultRole?.id || 'sales-expert',
            userLevel: defaultRole?.level || 4,
            permissions: defaultRole?.permissions || [],
            register_time: nowIso,
            registerTime: nowIso,
            last_login: undefined,
            lastLogin: undefined,
            last_activity: undefined,
            lastActivity: undefined,
            isActive: true 
        });
        setSelectedRoleId(defaultRole?.id || 'sales-expert');
        setCustomLevel(defaultRole?.level || 4);
        setNewPassword('');
        setConfirmNewPassword('');
        setModalTab('profile');
        setIsModalOpen(true);
    };

    const handleEditUser = async (user: StaffUser, initialTab: 'profile' | 'access' | 'security' = 'profile') => {
        if (typeof user.id !== 'number') {
            showToast('شناسه کاربر برای ویرایش نامعتبر است.', 'error');
            return;
        }
        setIsModalOpen(true);
        setModalLoading(true);
        setNewPassword('');
        setConfirmNewPassword('');
        setModalTab(initialTab);

        const resolved = resolveUserRole(user.username, user.role, user.permission_level, {
            roleId: user.roleId,
            roleTitle: user.roleTitle,
            level: user.userLevel
        }, roles);
        setSelectedRoleId(resolved.roleId);
        setCustomLevel(resolved.userLevel);

        const initialUserData: ModalUser = {
            ...user,
            fullName: user.fullName || user.username || '',
            full_name: user.fullName || user.username || '',
            role: user.role || 'STAFF',
            roleTitle: resolved.roleTitle,
            roleId: resolved.roleId,
            userLevel: resolved.userLevel,
            permissions: user.permissions || [],
            register_time: user.registerTime || user.register_time,
            last_login: user.lastLogin || user.last_login,
            last_activity: user.lastActivity || user.last_activity,
            last_activity_action: user.lastActivityAction,
            password: ''
        };
        setCurrentUser(initialUserData);

        try {
            const fullProfile = await getUserProfileById(user.id);
            if (fullProfile) {
                setCurrentUser(prev => ({
                    ...prev,
                    ...fullProfile,
                    fullName: fullProfile.full_name || prev.fullName || prev.full_name || user.fullName || user.username || '',
                    full_name: fullProfile.full_name || prev.full_name || prev.fullName || user.fullName || user.username || '',
                    role: (fullProfile.isAdmin === 1 || user.role === 'ADMIN') ? 'ADMIN' : 'STAFF',
                    roleTitle: resolved.roleTitle,
                    roleId: resolved.roleId,
                    userLevel: resolved.userLevel,
                    permissions: user.permissions || prev.permissions || [],
                    register_time: fullProfile.register_time || prev.register_time || user.registerTime,
                    last_login: fullProfile.last_login || prev.last_login || user.lastLogin,
                    last_activity: fullProfile.last_activity || prev.last_activity || user.lastActivity,
                    last_activity_action: fullProfile.last_activity_action || prev.last_activity_action || user.lastActivityAction,
                    password: '' 
                }));
            }
        } catch (e) {
            console.warn('Error fetching full profile, using basic info:', e);
        } finally {
            setModalLoading(false);
        }
    };

    const handleSelectRoleForUser = (role: UserRoleDefinition) => {
        setSelectedRoleId(role.id);
        setCustomLevel(role.level);
        setCurrentUser(prev => ({
            ...prev,
            role: role.level >= 10 ? 'ADMIN' : 'STAFF',
            roleId: role.id,
            roleTitle: role.name,
            userLevel: role.level,
            permissions: role.permissions && role.permissions.length > 0 ? role.permissions : prev.permissions
        }));
    };

    const handleResetToRolePermissions = () => {
        const targetRole = roles.find(r => r.id === selectedRoleId);
        if (targetRole && targetRole.permissions) {
            setCurrentUser(prev => ({
                ...prev,
                permissions: JSON.parse(JSON.stringify(targetRole.permissions))
            }));
            showToast(`دسترسی‌های پیش‌فرض نقش "${targetRole.name}" اعمال شد`, 'success');
        }
    };

    const handleDeleteClick = (user: StaffUser) => {
        if (typeof user.id === 'number') {
            setUserToDelete({ id: user.id, username: user.username });
            setIsDeleteModalOpen(true);
        }
    };

    const handleConfirmDelete = async () => {
        if (userToDelete) {
            try {
                await deleteStaffUser(userToDelete.id, userToDelete.username);
                recordUserActivity(`حذف کاربر ${userToDelete.username}`);
                showToast('کاربر با موفقیت حذف شد', 'success');
                fetchData();
            } catch (err) {
                showToast('خطا در حذف کاربر', 'error');
            } finally {
                setIsDeleteModalOpen(false);
                setUserToDelete(null);
            }
        }
    };

    const handleSaveUser = async () => {
        const username = currentUser.username?.trim();
        const fullName = (currentUser.fullName || currentUser.full_name)?.trim();
        const isNewUser = typeof currentUser.id === 'string' && currentUser.id.startsWith('new-');

        if (!isNewUser && typeof currentUser.id === 'number') {
            // Strictly separated save operations: ONLY save the active tab!
            setIsSaving(true);
            try {
                if (modalTab === 'profile') {
                    if (!fullName) {
                        showToast('نام و نام خانوادگی الزامی است', 'error');
                        return;
                    }
                    await updateUserProfileOnly(currentUser.id, {
                        full_name: fullName,
                        mobile: currentUser.mobile?.trim() || null,
                        email: currentUser.email?.trim() || null,
                        birth_date: currentUser.birth_date?.trim() || null,
                        mbti: currentUser.mbti?.trim() || null,
                        description: currentUser.description?.trim() || null,
                        whatsapp_apikey: currentUser.whatsapp_apikey?.trim() || null
                    });
                    recordUserActivity(`ویرایش مشخصات فردی کاربر ${username || currentUser.id}`);
                    showToast('مشخصات فردی کاربر با موفقیت بروزرسانی شد (بدون تغییر سطح دسترسی و رمز عبور).', 'success');
                } else if (modalTab === 'access') {
                    const targetRole = roles.find(r => r.id === selectedRoleId);
                    const roleTitle = targetRole?.name || currentUser.roleTitle || 'کاربر سیستم';
                    const roleCode = customLevel >= 10
                        ? (selectedRoleId === 'software-author' ? 'SOFTWARE_AUTHOR' : 'MANAGEMENT')
                        : selectedRoleId.toUpperCase().replace(/-/g, '_');
                    await updateUserPermissionsOnly(currentUser.id, {
                        roleId: selectedRoleId,
                        roleTitle,
                        roleCode,
                        userLevel: customLevel,
                        permissions: customLevel >= 10 ? [] : (currentUser.permissions || [])
                    });
                    if (autoSyncOrgOnSave && orgNodes.length > 0 && username) {
                        await syncOrgNodeFromStaffChange({
                            ...currentUser,
                            username,
                            fullName: fullName || username,
                            role: customLevel >= 10 ? 'ADMIN' : 'STAFF',
                            roleId: selectedRoleId,
                            roleTitle,
                            userLevel: customLevel
                        }, roles).catch(() => false);
                    }
                    emitAccessControlUpdated();
                    recordUserActivity(`ویرایش سطح دسترسی کاربر ${username || currentUser.id}`);
                    showToast('سطح دسترسی و نقش کاربر با موفقیت بروزرسانی شد (بدون تغییر مشخصات فردی و رمز عبور).', 'success');
                } else if (modalTab === 'security') {
                    if (!newPassword) {
                        showToast('لطفاً رمز عبور جدید را وارد کنید.', 'error');
                        return;
                    }
                    if (newPassword.length < 6) {
                        showToast('رمز عبور جدید باید حداقل ۶ کاراکتر باشد.', 'error');
                        return;
                    }
                    if (newPassword !== confirmNewPassword) {
                        showToast('رمزهای عبور جدید مطابقت ندارند.', 'error');
                        return;
                    }
                    const passwordHash = await hashPassword(newPassword);
                    await updateUserPasswordOnly(currentUser.id, passwordHash);
                    setNewPassword('');
                    setConfirmNewPassword('');
                    recordUserActivity(`تغییر رمز عبور کاربر ${username || currentUser.id}`);
                    showToast('رمز عبور کاربر با موفقیت تغییر یافت (بدون تغییر مشخصات و سطح دسترسی).', 'success');
                }
                fetchData();
            } catch (err) {
                const msg = err instanceof Error ? err.message : 'خطا در ذخیره اطلاعات';
                showToast(msg, 'error');
            } finally {
                setIsSaving(false);
            }
            return;
        }

        // Creating a NEW user requires username, full name, and initial password
        if (!username) {
            showToast('نام کاربری الزامی است', 'error');
            setModalTab('security');
            return;
        }
        if (!fullName) {
            showToast('نام و نام خانوادگی الزامی است', 'error');
            setModalTab('profile');
            return;
        }
        if (!newPassword) {
            showToast('رمز عبور برای کاربر جدید الزامی است', 'error');
            setModalTab('security');
            return;
        }
        if (newPassword.length < 6) {
            showToast('رمز عبور جدید باید حداقل ۶ کاراکتر باشد.', 'error');
            setModalTab('security');
            return;
        }
        if (newPassword !== confirmNewPassword) {
            showToast('رمزهای عبور جدید مطابقت ندارند.', 'error');
            setModalTab('security');
            return;
        }

        setIsSaving(true);
        try {
            const targetRole = roles.find(r => r.id === selectedRoleId);
            const userToSave: ModalUser = {
                ...currentUser,
                username,
                fullName,
                full_name: fullName,
                role: customLevel >= 10 ? 'ADMIN' : 'STAFF',
                roleTitle: targetRole?.name || currentUser.roleTitle || 'کاربر سیستم',
                roleId: selectedRoleId,
                userLevel: customLevel,
                permission_level: customLevel >= 10 ? 0 : 1,
                password: await hashPassword(newPassword)
            };

            await saveStaffUser(userToSave);

            if (autoSyncOrgOnSave && orgNodes.length > 0) {
                await syncOrgNodeFromStaffChange(userToSave, roles).catch(() => false);
            }
            emitAccessControlUpdated();
            recordUserActivity(`ایجاد کاربر جدید ${username}`);
            showToast('کاربر جدید با موفقیت ایجاد شد.', 'success');
            setIsModalOpen(false);
            fetchData();
        } catch (err) {
            const msg = err instanceof Error ? err.message : 'خطا در ذخیره اطلاعات';
            showToast(msg, 'error');
        } finally {
            setIsSaving(false);
        }
    };

    const handleSyncWithOrgChart = async () => {
        setIsSyncingOrg(true);
        try {
            const result = syncOrgChartWithStaffAndRoles(orgNodes, users, roles);
            await saveAllOrgNodes(result.nodes);
            setOrgNodes(result.nodes);
            emitAccessControlUpdated();
            showToast(
                `همگام‌سازی انجام شد: ${result.updatedCount.toLocaleString('fa-IR')} بروزرسانی و ${result.addedCount.toLocaleString('fa-IR')} کاربر جدید به چارت متصل شدند.`,
                'success'
            );
        } catch {
            showToast('خطا در همگام‌سازی با چارت سازمانی', 'error');
        } finally {
            setIsSyncingOrg(false);
        }
    };

    const handleRebuildOrgFromRoles = async () => {
        if (orgNodes.length > 0 && !window.confirm('آیا چارت سازمانی بر اساس ۱۰ سطح دسترسی فعلی و سلسله‌مراتب نقش‌ها مجدداً چیدمان شود؟')) {
            return;
        }
        setIsSyncingOrg(true);
        try {
            const rebuilt = buildStarterOrgChartFromStaff(users, roles);
            await saveAllOrgNodes(rebuilt);
            setOrgNodes(rebuilt);
            emitAccessControlUpdated();
            showToast(`چارت سازمانی با ${rebuilt.length.toLocaleString('fa-IR')} جایگاه مطابق سطوح دسترسی بازسازی شد.`, 'success');
        } catch {
            showToast('خطا در بازسازی چارت سازمانی', 'error');
        } finally {
            setIsSyncingOrg(false);
        }
    };

    // Role Manager Actions
    const handleOpenCreateRole = () => {
        setEditingRole({
            id: `custom-role-${Date.now()}`,
            name: '',
            code: '',
            description: '',
            level: 4,
            color: 'indigo',
            department: ORG_DEPARTMENTS[1].name,
            parentRoleId: 'management',
            isSystem: false,
            isRoleDefinition: true,
            permissions: []
        });
        setIsRoleModalOpen(true);
    };

    const handleEditRole = (role: UserRoleDefinition) => {
        setEditingRole({
            ...role,
            department: role.department || ORG_DEPARTMENTS[1].name,
            parentRoleId: role.parentRoleId ?? null,
            permissions: JSON.parse(JSON.stringify(role.permissions || []))
        });
        setIsRoleModalOpen(true);
    };

    const handleDeleteRole = async (role: UserRoleDefinition) => {
        if (window.confirm(`آیا از حذف نقش سفارشی "${role.name}" اطمینان دارید؟`)) {
            try {
                await deleteCustomRoleFromApi(role.id, role.apiId);
                emitAccessControlUpdated();
                showToast('نقش کاربری با موفقیت از سرور حذف شد', 'success');
                fetchData();
            } catch (err) {
                showToast('خطا در حذف نقش از سرور', 'error');
            }
        }
    };

    const handleSaveRole = async () => {
        if (!editingRole.name?.trim()) {
            showToast('نام نقش کاربری الزامی است', 'error');
            return;
        }
        setIsSavingRole(true);
        try {
            const roleData: UserRoleDefinition = {
                id: editingRole.id || `custom-role-${Date.now()}`,
                apiId: editingRole.apiId,
                name: editingRole.name.trim(),
                code: editingRole.code?.trim().toUpperCase() || 'CUSTOM_ROLE',
                description: editingRole.description || '',
                level: Number(editingRole.level) || 4,
                color: editingRole.color || 'indigo',
                department: editingRole.department || ORG_DEPARTMENTS[1].name,
                parentRoleId: editingRole.parentRoleId || null,
                isSystem: false,
                isRoleDefinition: true,
                permissions: editingRole.permissions || []
            };
            await saveCustomRoleToApi(roleData);
            emitAccessControlUpdated();
            setIsRoleModalOpen(false);
            showToast('نقش کاربری با موفقیت در سرور ذخیره شد', 'success');
            fetchData();
        } catch (err) {
            showToast('خطا در ذخیره نقش در سرور', 'error');
        } finally {
            setIsSavingRole(false);
        }
    };

    const handleOpenResetPassword = (user: StaffUser, linkedRequest?: PasswordResetRequest) => {
        const resolved = resolveUserRole(user.username, user.role, user.permission_level, {
            roleId: user.roleId,
            roleTitle: user.roleTitle,
            level: user.userLevel
        }, roles);
        setResetTargetUser({
            id: user.id,
            username: user.username,
            fullName: user.fullName || user.username,
            roleTitle: resolved.roleTitle,
            mobile: user.mobile,
            email: user.email
        });
        setActiveResetRequest(linkedRequest || null);
        setIsResetModalOpen(true);
    };

    const handleOpenResetFromRequest = (req: PasswordResetRequest) => {
        const matchedUser = users.find(
            (u) => u.username.trim().toLowerCase() === req.username.trim().toLowerCase()
        );
        if (matchedUser) {
            handleOpenResetPassword(matchedUser, req);
            return;
        }
        setResetTargetUser({
            username: req.username,
            fullName: req.fullName || req.username
        });
        setActiveResetRequest(req);
        setIsResetModalOpen(true);
    };

    const handleMarkRequestResolved = async (req: PasswordResetRequest) => {
        try {
            const adminName = localStorage.getItem('currentUsername') || 'مدیر سیستم';
            await resolvePasswordResetRequest(req.id, adminName, 'بررسی و بسته شد', req.apiId);
            showToast('درخواست به‌عنوان انجام‌شده علامت‌گذاری شد.', 'success');
            fetchData();
        } catch {
            showToast('خطا در به‌روزرسانی وضعیت درخواست.', 'error');
        }
    };

    const handleDeleteResetRequest = async (req: PasswordResetRequest) => {
        try {
            await deletePasswordResetRequest(req.id, req.apiId);
            showToast('درخواست حذف شد.', 'success');
            fetchData();
        } catch {
            showToast('خطا در حذف درخواست.', 'error');
        }
    };

    const orgNodeById = useMemo(() => new Map(orgNodes.map(n => [n.id, n])), [orgNodes]);

    const getUserOrgContext = (user: Pick<StaffUser, 'id' | 'username' | 'fullName' | 'full_name' | 'role' | 'roleId' | 'roleTitle' | 'userLevel' | 'permission_level' | 'mobile'>) => {
        const node = orgNodes.find(
            n =>
                (user.id !== undefined && n.staffUserId !== undefined && n.staffUserId !== null && String(n.staffUserId) === String(user.id)) ||
                (Boolean(user.username) && (n.username || '').trim().toLowerCase() === user.username.trim().toLowerCase())
        );
        const parentNode = node?.parentId ? orgNodeById.get(node.parentId) || null : null;
        const resolvedRole = resolveUserRole(user.username, user.role, user.permission_level, {
            roleId: user.roleId,
            roleTitle: user.roleTitle,
            level: user.userLevel
        }, roles);
        const department = node?.department || resolvedRole.department || '';
        const outOfSync = node ? isOrgNodeOutOfSync(node, user as StaffUser, roles) : false;
        return { node: node || null, parentNode, department, outOfSync };
    };

    const orgAttentionCount = useMemo(() => {
        if (orgNodes.length === 0) return users.length;
        return users.filter(u => {
            const ctx = getUserOrgContext(u);
            return !ctx.node || ctx.outOfSync;
        }).length;
    }, [users, orgNodes, roles, orgNodeById]);

    const userCountByRoleId = useMemo(() => {
        const map = new Map<string, number>();
        users.forEach(u => {
            const resolved = resolveUserRole(u.username, u.role, u.permission_level, {
                roleId: u.roleId,
                roleTitle: u.roleTitle,
                level: u.userLevel
            }, roles);
            const key = normalizeRoleId(resolved.roleId) || resolved.roleId;
            map.set(key, (map.get(key) || 0) + 1);
        });
        return map;
    }, [users, roles]);

    // Filter and sort users
    const filteredUsers = useMemo(() => {
        const list = users.filter(user => {
            const q = searchQuery.toLowerCase();
            const ctx = getUserOrgContext(user);
            const matchesSearch = 
                (user.fullName && user.fullName.toLowerCase().includes(q)) ||
                (user.username && user.username.toLowerCase().includes(q)) ||
                (user.mobile && user.mobile.includes(searchQuery)) ||
                (user.email && user.email.toLowerCase().includes(q)) ||
                (ctx.node?.positionTitle && ctx.node.positionTitle.toLowerCase().includes(q)) ||
                (ctx.department && ctx.department.toLowerCase().includes(q));
            
            if (!matchesSearch) return false;

            if (departmentFilter !== 'ALL' && ctx.department !== departmentFilter) return false;

            if (levelFilter === 'ALL' && roleFilter === 'ALL') return true;

            const resolved = resolveUserRole(user.username, user.role, user.permission_level, {
                roleId: user.roleId,
                roleTitle: user.roleTitle,
                level: user.userLevel
            }, roles);

            if (roleFilter !== 'ALL' && resolved.roleId !== roleFilter) return false;

            if (levelFilter === '10') return resolved.userLevel >= 10;
            if (levelFilter === '8') return resolved.userLevel >= 7 && resolved.userLevel <= 8;
            if (levelFilter === '6') return resolved.userLevel >= 5 && resolved.userLevel <= 6;
            if (levelFilter === '4') return resolved.userLevel === 4;
            if (levelFilter === '2') return resolved.userLevel <= 3;

            return true;
        });

        return [...list].sort((a, b) => {
            if (sortBy === 'name') {
                return (a.fullName || a.username).localeCompare(b.fullName || b.username, 'fa');
            }
            if (sortBy === 'activity') {
                const ta = new Date(a.lastActivity || a.last_activity || 0).getTime();
                const tb = new Date(b.lastActivity || b.last_activity || 0).getTime();
                return tb - ta;
            }
            if (sortBy === 'newest') {
                const ta = new Date(a.registerTime || a.register_time || 0).getTime();
                const tb = new Date(b.registerTime || b.register_time || 0).getTime();
                return tb - ta;
            }
            const ra = resolveUserRole(a.username, a.role, a.permission_level, { roleId: a.roleId, roleTitle: a.roleTitle, level: a.userLevel }, roles);
            const rb = resolveUserRole(b.username, b.role, b.permission_level, { roleId: b.roleId, roleTitle: b.roleTitle, level: b.userLevel }, roles);
            return rb.userLevel - ra.userLevel;
        });
    }, [users, searchQuery, levelFilter, roleFilter, departmentFilter, roles, orgNodes, orgNodeById, sortBy]);

    const pendingResetCount = resetRequests.filter((r) => r.status === 'PENDING').length;

    const onlineCount = users.filter(u => {
        const presence = getUserPresenceStatus(u.lastActivity || u.last_activity);
        return presence.status === 'online';
    }).length;

    const adminCount = users.filter(u => {
        const resolved = resolveUserRole(u.username, u.role, u.permission_level, {
            roleId: u.roleId,
            roleTitle: u.roleTitle,
            level: u.userLevel
        }, roles);
        return resolved.userLevel >= 10;
    }).length;
    const staffCount = users.length - adminCount;

    return (
        <div className="container mx-auto px-4 sm:px-6 lg:px-8 py-8 space-y-6">
            {/* Header & Mode Switcher */}
            <div className="bg-white dark:bg-slate-850 p-6 rounded-3xl shadow-xs border border-slate-200/80 dark:border-slate-800">
                <div className="flex flex-col md:flex-row justify-between items-start md:items-center gap-4 mb-6 pb-6 border-b border-slate-100 dark:border-slate-800">
                    <div className="flex items-center gap-4">
                        <div className="bg-gradient-to-tr from-emerald-600 to-teal-500 p-3.5 rounded-2xl text-white shadow-md shadow-emerald-600/20">
                            <Shield className="w-7 h-7" />
                        </div>
                        <div>
                            <h2 className="text-2xl font-black text-slate-800 dark:text-white">مدیریت دسترسی و سطوح کاربری</h2>
                            <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                                هماهنگ با چارت سازمانی — پیکربندی سلسله‌مراتب، نقش‌ها، سطوح دسترسی (۱ تا ۱۰) و نظارت بر پرسنل
                            </p>
                        </div>
                    </div>

                    {/* View Switcher Tabs */}
                    <div className="flex flex-wrap items-center gap-1.5 bg-slate-100 dark:bg-slate-800 p-1.5 rounded-2xl w-full sm:w-auto">
                        <button
                            onClick={() => setActiveTab('USERS')}
                            className={`flex-1 sm:flex-initial px-3.5 py-2.5 rounded-xl font-bold text-xs flex items-center justify-center gap-1.5 transition-all ${
                                activeTab === 'USERS'
                                    ? 'bg-white dark:bg-slate-700 text-emerald-700 dark:text-emerald-300 shadow-xs'
                                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                            }`}
                        >
                            <Users className="w-4 h-4" />
                            <span>کاربران ({users.length})</span>
                        </button>
                        <button
                            onClick={() => setActiveTab('HIERARCHY')}
                            className={`flex-1 sm:flex-initial px-3.5 py-2.5 rounded-xl font-bold text-xs flex items-center justify-center gap-1.5 transition-all ${
                                activeTab === 'HIERARCHY'
                                    ? 'bg-white dark:bg-slate-700 text-sky-700 dark:text-sky-300 shadow-xs'
                                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                            }`}
                        >
                            <GitBranch className="w-4 h-4" />
                            <span>سلسله‌مراتب</span>
                            {orgAttentionCount > 0 && (
                                <span className="px-1.5 py-0.5 rounded-full bg-amber-500 text-white text-[10px] font-black leading-none">
                                    {orgAttentionCount}
                                </span>
                            )}
                        </button>
                        <button
                            onClick={() => setActiveTab('ROLES')}
                            className={`flex-1 sm:flex-initial px-3.5 py-2.5 rounded-xl font-bold text-xs flex items-center justify-center gap-1.5 transition-all ${
                                activeTab === 'ROLES'
                                    ? 'bg-white dark:bg-slate-700 text-indigo-700 dark:text-indigo-300 shadow-xs'
                                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                            }`}
                        >
                            <Layers className="w-4 h-4" />
                            <span>نقش‌ها ({roles.length})</span>
                        </button>
                        <button
                            onClick={() => setActiveTab('RESET_REQUESTS')}
                            className={`flex-1 sm:flex-initial px-3.5 py-2.5 rounded-xl font-bold text-xs flex items-center justify-center gap-1.5 transition-all ${
                                activeTab === 'RESET_REQUESTS'
                                    ? 'bg-white dark:bg-slate-700 text-amber-700 dark:text-amber-300 shadow-xs'
                                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                            }`}
                        >
                            <KeyRound className="w-4 h-4" />
                            <span>درخواست‌های رمز</span>
                            {pendingResetCount > 0 && (
                                <span className="px-1.5 py-0.5 rounded-full bg-rose-600 text-white text-[10px] font-black leading-none">
                                    {pendingResetCount}
                                </span>
                            )}
                        </button>
                    </div>
                </div>

                {/* TAB 1: USERS METRICS */}
                {activeTab === 'USERS' && (
                    <div className="space-y-6">
                        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                            <div className="bg-slate-50 dark:bg-slate-900/60 p-4 rounded-2xl border border-slate-200/70 dark:border-slate-800 flex items-center justify-between">
                                <div>
                                    <p className="text-[11px] text-slate-500 dark:text-slate-400 font-bold">کل کاربران</p>
                                    <p className="text-xl font-black text-slate-800 dark:text-white mt-1">{users.length.toLocaleString('fa-IR')}</p>
                                </div>
                                <div className="w-10 h-10 rounded-xl bg-slate-200/60 dark:bg-slate-800 flex items-center justify-center text-slate-600 dark:text-slate-300">
                                    <User className="w-5 h-5" />
                                </div>
                            </div>

                            <div className="bg-emerald-50/70 dark:bg-emerald-950/20 p-4 rounded-2xl border border-emerald-200/70 dark:border-emerald-800/40 flex items-center justify-between">
                                <div>
                                    <p className="text-[11px] text-emerald-700 dark:text-emerald-300 font-bold">هم‌اکنون آنلاین</p>
                                    <p className="text-xl font-black text-emerald-700 dark:text-emerald-400 mt-1">{onlineCount.toLocaleString('fa-IR')}</p>
                                </div>
                                <div className="w-10 h-10 rounded-xl bg-emerald-100 dark:bg-emerald-900/50 flex items-center justify-center text-emerald-600 dark:text-emerald-300">
                                    <span className="w-3 h-3 rounded-full bg-emerald-500 animate-pulse"></span>
                                </div>
                            </div>

                            <div className="bg-rose-50/70 dark:bg-rose-950/20 p-4 rounded-2xl border border-rose-200/70 dark:border-rose-800/40 flex items-center justify-between">
                                <div>
                                    <p className="text-[11px] text-rose-700 dark:text-rose-300 font-bold">مدیران ارشد (سطح ۱۰)</p>
                                    <p className="text-xl font-black text-rose-700 dark:text-rose-400 mt-1">{adminCount.toLocaleString('fa-IR')}</p>
                                </div>
                                <div className="w-10 h-10 rounded-xl bg-rose-100 dark:bg-rose-900/50 flex items-center justify-center text-rose-600 dark:text-rose-300">
                                    <ShieldCheck className="w-5 h-5" />
                                </div>
                            </div>

                            <div className="bg-blue-50/70 dark:bg-blue-950/20 p-4 rounded-2xl border border-blue-200/70 dark:border-blue-800/40 flex items-center justify-between">
                                <div>
                                    <p className="text-[11px] text-blue-700 dark:text-blue-300 font-bold">پرسنل و کارشناسان</p>
                                    <p className="text-xl font-black text-blue-700 dark:text-blue-400 mt-1">{staffCount.toLocaleString('fa-IR')}</p>
                                </div>
                                <div className="w-10 h-10 rounded-xl bg-blue-100 dark:bg-blue-900/50 flex items-center justify-center text-blue-600 dark:text-blue-300">
                                    <Users className="w-5 h-5" />
                                </div>
                            </div>
                        </div>

                        {/* Search & Level Filter Bar */}
                        <div className="flex flex-col sm:flex-row items-center justify-between gap-4 pt-4 border-t border-slate-100 dark:border-slate-800">
                            <div className="relative w-full sm:w-80">
                                <Search className="w-4 h-4 text-slate-400 absolute right-3.5 top-1/2 -translate-y-1/2" />
                                <input
                                    type="text"
                                    value={searchQuery}
                                    onChange={(e) => setSearchQuery(e.target.value)}
                                    placeholder="جستجو در نام، نام کاربری یا موبایل..."
                                    className="w-full pr-10 pl-4 py-2 text-xs rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-slate-800 dark:text-white placeholder:text-slate-400 focus:ring-2 focus:ring-emerald-500 outline-none transition-all"
                                />
                            </div>

                            <div className="flex flex-wrap items-center gap-1.5 w-full sm:w-auto">
                                <button
                                    onClick={() => setLevelFilter('ALL')}
                                    className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-all ${levelFilter === 'ALL' ? 'bg-slate-800 text-white dark:bg-white dark:text-slate-900 shadow-xs' : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300'}`}
                                >
                                    همه سطوح
                                </button>
                                <button
                                    onClick={() => setLevelFilter('10')}
                                    className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-all ${levelFilter === '10' ? 'bg-rose-600 text-white shadow-xs' : 'bg-rose-50 text-rose-700 dark:bg-rose-950/40 dark:text-rose-300'}`}
                                >
                                    دسترسی کامل (۱۰)
                                </button>
                                <button
                                    onClick={() => setLevelFilter('8')}
                                    className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-all ${levelFilter === '8' ? 'bg-indigo-600 text-white shadow-xs' : 'bg-indigo-50 text-indigo-700 dark:bg-indigo-950/40 dark:text-indigo-300'}`}
                                >
                                    مدیر / سرپرست (۷-۸)
                                </button>
                                <button
                                    onClick={() => setLevelFilter('6')}
                                    className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-all ${levelFilter === '6' ? 'bg-sky-600 text-white shadow-xs' : 'bg-sky-50 text-sky-700 dark:bg-sky-950/40 dark:text-sky-300'}`}
                                >
                                    منابع / تبلیغات / CRM (۵-۶)
                                </button>
                                <button
                                    onClick={() => setLevelFilter('4')}
                                    className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-all ${levelFilter === '4' ? 'bg-emerald-600 text-white shadow-xs' : 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300'}`}
                                >
                                    کارشناس / تدارکات (۴)
                                </button>

                                <select
                                    value={roleFilter}
                                    onChange={(e) => setRoleFilter(e.target.value)}
                                    className="px-2.5 py-1.5 rounded-xl text-xs font-bold border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-slate-700 dark:text-slate-200 outline-none"
                                    title="فیلتر بر اساس نقش سازمانی"
                                >
                                    <option value="ALL">همه نقش‌ها ({roles.length})</option>
                                    {roles.map(r => (
                                        <option key={r.id} value={r.id}>{r.name}</option>
                                    ))}
                                </select>

                                <select
                                    value={departmentFilter}
                                    onChange={(e) => setDepartmentFilter(e.target.value)}
                                    className="px-2.5 py-1.5 rounded-xl text-xs font-bold border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-slate-700 dark:text-slate-200 outline-none"
                                    title="فیلتر بر اساس واحد چارت سازمانی"
                                >
                                    <option value="ALL">همه واحدها</option>
                                    {ORG_DEPARTMENTS.map(d => (
                                        <option key={d.name} value={d.name}>{d.name}</option>
                                    ))}
                                </select>

                                <div className="flex items-center gap-1.5 mr-auto sm:mr-2">
                                    <select
                                        value={sortBy}
                                        onChange={(e) => setSortBy(e.target.value as any)}
                                        className="px-2.5 py-2 rounded-xl text-xs font-bold border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-slate-700 dark:text-slate-200 outline-none"
                                        title="مرتب‌سازی"
                                    >
                                        <option value="level">مرتب: سطح دسترسی</option>
                                        <option value="name">مرتب: نام</option>
                                        <option value="activity">مرتب: آخرین فعالیت</option>
                                        <option value="newest">مرتب: جدیدترین</option>
                                    </select>

                                    <div className="flex items-center bg-slate-100 dark:bg-slate-800 p-1 rounded-xl">
                                        <button
                                            type="button"
                                            onClick={() => setViewMode('cards')}
                                            className={`p-1.5 rounded-lg transition-colors ${viewMode === 'cards' ? 'bg-white dark:bg-slate-700 text-slate-800 dark:text-white shadow-xs' : 'text-slate-500'}`}
                                            title="نمایش کارتی"
                                        >
                                            <LayoutGrid className="w-4 h-4" />
                                        </button>
                                        <button
                                            type="button"
                                            onClick={() => setViewMode('table')}
                                            className={`p-1.5 rounded-lg transition-colors ${viewMode === 'table' ? 'bg-white dark:bg-slate-700 text-slate-800 dark:text-white shadow-xs' : 'text-slate-500'}`}
                                            title="نمایش جدولی"
                                        >
                                            <List className="w-4 h-4" />
                                        </button>
                                    </div>

                                    <button
                                        type="button"
                                        onClick={fetchData}
                                        className="p-2 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-600 dark:text-slate-300 transition-colors"
                                        title="بروزرسانی لیست"
                                    >
                                        <RefreshCw className="w-4 h-4" />
                                    </button>

                                    <button
                                        onClick={handleAddUser}
                                        className="bg-emerald-600 hover:bg-emerald-700 text-white font-bold px-4 py-2 rounded-xl text-xs flex items-center gap-1.5 shadow-md shadow-emerald-600/20 active:scale-95 transition-all"
                                    >
                                        <Plus className="w-4 h-4" />
                                        <span>افزودن کاربر</span>
                                    </button>
                                </div>
                            </div>
                        </div>
                    </div>
                )}

                {/* TAB 2: ROLES MANAGEMENT HEADER BANNER */}
                {activeTab === 'ROLES' && (
                    <div className="space-y-6">
                        <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
                            <div>
                                <h3 className="font-black text-slate-800 dark:text-white text-base">
                                    تعاریف سطوح و نقش‌های سیستمی و سفارشی
                                </h3>
                                <p className="text-xs text-slate-400 mt-0.5">
                                    در این بخش می‌توانید نقش‌های سازمانی جدید تعریف کرده و سطح دسترسی (۱ تا ۱۰) و ماتریس دسترسی پیش‌فرض آنها را مشخص نمایید.
                                </p>
                            </div>

                            <button
                                onClick={handleOpenCreateRole}
                                className="bg-indigo-600 hover:bg-indigo-700 text-white font-bold px-4 py-2.5 rounded-xl text-xs flex items-center gap-2 shadow-md shadow-indigo-600/20 active:scale-95 transition-all"
                            >
                                <Plus className="w-4 h-4" />
                                <span>تعریف نقش کاربری جدید</span>
                            </button>
                        </div>

                        {/* Levels Hierarchy Summary */}
                        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5">
                            {SYSTEM_ROLE_LEVELS.map(lvl => (
                                <div key={lvl.level} className="bg-slate-50 dark:bg-slate-900/60 p-3 rounded-2xl border border-slate-200/70 dark:border-slate-800 space-y-1">
                                    <div className="flex items-center justify-between">
                                        <span className={`text-[10px] font-black px-2 py-0.5 rounded-md border ${getRoleColorBadge(lvl.color)}`}>
                                            سطح {lvl.level}
                                        </span>
                                    </div>
                                    <h4 className="font-bold text-slate-800 dark:text-white text-xs truncate" title={lvl.title}>
                                        {lvl.title.split('-')[1]?.trim() || lvl.title}
                                    </h4>
                                    <p className="text-[10px] text-slate-400 line-clamp-2 leading-tight">
                                        {lvl.description}
                                    </p>
                                </div>
                            ))}
                        </div>
                    </div>
                )}
            </div>

            {/* TAB 1 CONTENT: USERS LIST */}
            {activeTab === 'USERS' && (
                loading ? (
                    <div className="flex justify-center p-16"><Spinner /></div>
                ) : error ? (
                    <div className="p-8 text-center bg-rose-50 dark:bg-rose-950/30 rounded-2xl border border-rose-200 dark:border-rose-900 text-rose-600 dark:text-rose-300 font-bold">
                        {error}
                    </div>
                ) : (
                viewMode === 'table' ? (
                    <div className="bg-white dark:bg-slate-850 rounded-3xl border border-slate-200/80 dark:border-slate-800 shadow-xs overflow-hidden">
                        <div className="overflow-x-auto">
                            <table className="w-full text-right text-xs">
                                <thead className="bg-slate-50 dark:bg-slate-900/70 border-b border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-400">
                                    <tr>
                                        <th className="px-4 py-3 font-bold">کاربر</th>
                                        <th className="px-4 py-3 font-bold">نام کاربری</th>
                                        <th className="px-4 py-3 font-bold">نقش و سطح</th>
                                        <th className="px-4 py-3 font-bold">جایگاه در چارت سازمانی</th>
                                        <th className="px-4 py-3 font-bold">وضعیت</th>
                                        <th className="px-4 py-3 font-bold">ماژول‌های مجاز</th>
                                        <th className="px-4 py-3 font-bold">آخرین فعالیت</th>
                                        <th className="px-4 py-3 font-bold text-center">عملیات</th>
                                    </tr>
                                </thead>
                                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                                    {filteredUsers.map(user => {
                                        const presence = getUserPresenceStatus(user.lastActivity || user.last_activity);
                                        const activityStr = user.lastActivity || user.last_activity;
                                        const resolved = resolveUserRole(user.username, user.role, user.permission_level, {
                                            roleId: user.roleId,
                                            roleTitle: user.roleTitle,
                                            level: user.userLevel
                                        }, roles);
                                        const orgCtx = getUserOrgContext(user);
                                        return (
                                            <tr key={user.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40 transition-colors">
                                                <td className="px-4 py-3">
                                                    <div className="flex items-center gap-2.5">
                                                        <div className={`w-8 h-8 rounded-xl flex items-center justify-center font-black text-xs text-white ${resolved.userLevel >= 10 ? 'bg-rose-600' : 'bg-indigo-600'}`}>
                                                            {user.fullName ? user.fullName.charAt(0) : user.username.charAt(0).toUpperCase()}
                                                        </div>
                                                        <div>
                                                            <p className="font-bold text-slate-800 dark:text-white">{user.fullName || user.username}</p>
                                                            {user.mobile && <p className="text-[10px] text-slate-400 font-mono" dir="ltr">{user.mobile}</p>}
                                                        </div>
                                                    </div>
                                                </td>
                                                <td className="px-4 py-3 font-mono text-slate-600 dark:text-slate-300" dir="ltr">@{user.username}</td>
                                                <td className="px-4 py-3">
                                                    <span className={`px-2 py-0.5 rounded-lg text-[10px] font-black border ${getRoleColorBadge(resolved.color)}`}>
                                                        {resolved.roleTitle} (سطح {resolved.userLevel})
                                                    </span>
                                                </td>
                                                <td className="px-4 py-3">
                                                    {orgCtx.node ? (
                                                        <div className="space-y-0.5">
                                                            <div className="flex items-center gap-1 font-bold text-slate-700 dark:text-slate-200 text-[11px]">
                                                                <span>{orgCtx.node.positionTitle}</span>
                                                                {orgCtx.outOfSync && (
                                                                    <span title="ناهمگام با سطح دسترسی" className="inline-flex">
                                                                        <AlertTriangle className="w-3.5 h-3.5 text-amber-500 shrink-0" />
                                                                    </span>
                                                                )}
                                                            </div>
                                                            <p className="text-[10px] text-slate-400">
                                                                {orgCtx.department}
                                                                {orgCtx.parentNode ? ` • گزارش به: ${orgCtx.parentNode.positionTitle}` : ' • راس سازمان'}
                                                            </p>
                                                        </div>
                                                    ) : (
                                                        <span className="text-[10px] text-amber-600 dark:text-amber-400 font-bold">متصل نشده به چارت</span>
                                                    )}
                                                </td>
                                                <td className="px-4 py-3">
                                                    <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-bold ${presence.colorClass}`}>
                                                        <span className={`w-1.5 h-1.5 rounded-full ${presence.dotClass}`}></span>
                                                        {presence.label}
                                                    </span>
                                                </td>
                                                <td className="px-4 py-3">
                                                    {resolved.userLevel >= 10 ? (
                                                        <span className="text-rose-600 dark:text-rose-400 font-bold">دسترسی کامل</span>
                                                    ) : (
                                                        <span className="font-bold text-slate-700 dark:text-slate-300">{(user.permissions || []).length} بخش</span>
                                                    )}
                                                </td>
                                                <td className="px-4 py-3 text-slate-500">{getRelativeTimeAgo(activityStr)}</td>
                                                <td className="px-4 py-3">
                                                    <div className="flex items-center justify-center gap-1">
                                                        <button
                                                            onClick={() => handleEditUser(user, 'profile')}
                                                            className="px-2 py-1.5 text-[11px] font-bold text-emerald-700 dark:text-emerald-300 hover:bg-emerald-50 dark:hover:bg-emerald-950/40 rounded-lg border border-emerald-200 dark:border-emerald-800/60 flex items-center gap-1"
                                                            title="ویرایش مشخصات فردی (جدا از دسترسی و رمز)"
                                                        >
                                                            <User className="w-3.5 h-3.5" />
                                                            <span>مشخصات</span>
                                                        </button>
                                                        <button
                                                            onClick={() => handleEditUser(user, 'access')}
                                                            className="px-2 py-1.5 text-[11px] font-bold text-sky-600 dark:text-sky-400 hover:bg-sky-50 dark:hover:bg-sky-950/40 rounded-lg border border-sky-200 dark:border-sky-800/60 flex items-center gap-1"
                                                            title="ویرایش سطح دسترسی و نقش (جدا از مشخصات و رمز)"
                                                        >
                                                            <Layers className="w-3.5 h-3.5" />
                                                            <span>دسترسی</span>
                                                        </button>
                                                        <button
                                                            onClick={() => handleOpenResetPassword(user)}
                                                            className="px-2 py-1.5 text-[11px] font-bold text-amber-700 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/40 hover:bg-amber-100 rounded-lg border border-amber-200 dark:border-amber-800 flex items-center gap-1"
                                                            title="تغییر / ریست رمز عبور (جدا از مشخصات و دسترسی)"
                                                        >
                                                            <KeyRound className="w-3.5 h-3.5" />
                                                            <span>رمز</span>
                                                        </button>
                                                        {user.role !== 'ADMIN' && (
                                                            <button
                                                                onClick={() => handleDeleteClick(user)}
                                                                className="p-1.5 text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 rounded-lg border border-rose-200 dark:border-rose-800/60"
                                                                title="حذف کاربر"
                                                            >
                                                                <Trash2 className="w-3.5 h-3.5" />
                                                            </button>
                                                        )}
                                                    </div>
                                                </td>
                                            </tr>
                                        );
                                    })}
                                    {filteredUsers.length === 0 && (
                                        <tr>
                                            <td colSpan={8} className="text-center py-12 text-slate-400 font-bold">
                                                کاربری با این مشخصات یافت نشد.
                                            </td>
                                        </tr>
                                    )}
                                </tbody>
                            </table>
                        </div>
                    </div>
                ) : (
                    <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-6">
                        {filteredUsers.map(user => {
                            const presence = getUserPresenceStatus(user.lastActivity || user.last_activity);
                            const registerStr = user.registerTime || user.register_time || user.createdAt;
                            const loginStr = user.lastLogin || user.last_login;
                            const activityStr = user.lastActivity || user.last_activity;
                            const resolved = resolveUserRole(user.username, user.role, user.permission_level, {
                                roleId: user.roleId,
                                roleTitle: user.roleTitle,
                                level: user.userLevel
                            }, roles);
                            const orgCtx = getUserOrgContext(user);

                            return (
                                <div 
                                    key={user.id} 
                                    className="bg-white dark:bg-slate-850 rounded-3xl border border-slate-200/80 dark:border-slate-800 shadow-xs hover:shadow-md transition-all flex flex-col justify-between overflow-hidden"
                                >
                                    <div className="p-5 space-y-4">
                                        {/* Top User Card Header */}
                                        <div className="flex items-start justify-between gap-3">
                                            <div className="flex items-center gap-3">
                                                <div className={`w-12 h-12 rounded-2xl flex items-center justify-center font-black text-lg text-white ${resolved.userLevel >= 10 ? 'bg-gradient-to-br from-rose-500 to-rose-700' : 'bg-gradient-to-br from-indigo-500 to-blue-600'} shadow-sm`}>
                                                    {user.fullName ? user.fullName.charAt(0) : user.username.charAt(0).toUpperCase()}
                                                </div>
                                                <div>
                                                    <h3 className="font-black text-slate-800 dark:text-white text-base leading-tight">
                                                        {user.fullName || user.username}
                                                    </h3>
                                                    <p className="text-xs text-slate-400 font-mono mt-0.5" dir="ltr">
                                                        @{user.username}
                                                    </p>
                                                </div>
                                            </div>
                                            <div className="flex flex-col items-end gap-1.5">
                                                <span className={`px-2.5 py-1 rounded-xl text-[11px] font-black border ${getRoleColorBadge(resolved.color)}`}>
                                                    {resolved.roleTitle} (سطح {resolved.userLevel})
                                                </span>
                                                <span className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md text-[10px] font-bold ${presence.colorClass}`}>
                                                    <span className={`w-2 h-2 rounded-full ${presence.dotClass}`}></span>
                                                    {presence.label}
                                                </span>
                                            </div>
                                        </div>

                                        {/* Org Chart Linkage Strip */}
                                        <div className={`px-3 py-2 rounded-2xl border text-[11px] flex items-center justify-between gap-2 ${
                                            orgCtx.outOfSync
                                                ? 'bg-amber-50/70 dark:bg-amber-950/20 border-amber-200 dark:border-amber-800 text-amber-800 dark:text-amber-300'
                                                : orgCtx.node
                                                ? 'bg-sky-50/60 dark:bg-sky-950/20 border-sky-200/70 dark:border-sky-800/60 text-sky-800 dark:text-sky-300'
                                                : 'bg-slate-50 dark:bg-slate-900/40 border-dashed border-slate-300 dark:border-slate-700 text-slate-500'
                                        }`}>
                                            {orgCtx.node ? (
                                                <div className="min-w-0 flex items-center gap-1.5">
                                                    <Network className="w-3.5 h-3.5 shrink-0" />
                                                    <div className="min-w-0 truncate">
                                                        <span className="font-bold">{orgCtx.node.positionTitle}</span>
                                                        <span className="opacity-75">
                                                            {orgCtx.parentNode ? ` • گزارش به: ${orgCtx.parentNode.positionTitle}` : ' • راس سازمان'}
                                                        </span>
                                                    </div>
                                                </div>
                                            ) : (
                                                <span className="font-bold">خارج از چارت سازمانی</span>
                                            )}
                                            {orgCtx.outOfSync && (
                                                <span className="shrink-0 text-[10px] font-black flex items-center gap-0.5 text-amber-700 dark:text-amber-300">
                                                    <AlertTriangle className="w-3 h-3" />
                                                    ناهمگام
                                                </span>
                                            )}
                                        </div>

                                        {/* Timestamps Section */}
                                        <div className="bg-slate-50 dark:bg-slate-900/50 rounded-2xl p-3 space-y-2 border border-slate-100 dark:border-slate-800 text-xs">
                                            <div className="flex items-center justify-between">
                                                <span className="text-slate-400 flex items-center gap-1.5">
                                                    <Calendar className="w-3.5 h-3.5" />
                                                    ثبت‌نام:
                                                </span>
                                                <span className="font-mono text-slate-700 dark:text-slate-300 font-medium">
                                                    {formatJalaliDateTime(registerStr)}
                                                </span>
                                            </div>

                                            <div className="flex items-center justify-between">
                                                <span className="text-slate-400 flex items-center gap-1.5">
                                                    <Shield className="w-3.5 h-3.5" />
                                                    آخرین ورود:
                                                </span>
                                                <div className="flex items-center gap-1 font-mono">
                                                    <span className="text-slate-700 dark:text-slate-300 font-medium">
                                                        {formatJalaliDateTime(loginStr)}
                                                    </span>
                                                    {loginStr && (
                                                        <span className="text-[10px] bg-slate-200/70 dark:bg-slate-700 px-1 py-0.2 rounded text-slate-600 dark:text-slate-300 font-sans">
                                                            {getRelativeTimeAgo(loginStr)}
                                                        </span>
                                                    )}
                                                </div>
                                            </div>

                                            <div className="flex items-center justify-between">
                                                <span className="text-slate-400 flex items-center gap-1.5">
                                                    <Activity className="w-3.5 h-3.5 text-amber-500" />
                                                    فعالیت:
                                                </span>
                                                <span className="font-mono text-slate-700 dark:text-slate-300 font-medium">
                                                    {getRelativeTimeAgo(activityStr)}
                                                </span>
                                            </div>
                                        </div>

                                        {/* Features & Permissions Section */}
                                        <div className="space-y-1.5">
                                            <div className="flex items-center justify-between">
                                                <p className="text-xs font-bold text-slate-700 dark:text-slate-300">
                                                    {resolved.userLevel >= 10 ? 'سطح اختیارات:' : `ماژول‌های مجاز (${(user.permissions || []).length.toLocaleString('fa-IR')} بخش):`}
                                                </p>
                                            </div>
                                            {resolved.userLevel >= 10 ? (
                                                <div className="flex items-center gap-2 p-2 rounded-xl bg-rose-50/60 dark:bg-rose-950/20 border border-rose-200/50 dark:border-rose-900/30 text-rose-700 dark:text-rose-300 text-xs font-medium">
                                                    <ShieldCheck className="w-4 h-4 text-rose-500 shrink-0" />
                                                    <span>دسترسی تام و نامحدود مدیریت به تمام داده‌ها</span>
                                                </div>
                                            ) : (
                                                <div className="flex flex-wrap gap-1 max-h-20 overflow-y-auto p-1">
                                                    {(!user.permissions || user.permissions.length === 0) ? (
                                                        <span className="text-xs text-slate-400 italic">فاقد دسترسی فعال</span>
                                                    ) : (
                                                        user.permissions.map(p => (
                                                            <span 
                                                                key={p.module} 
                                                                className="bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 px-2 py-0.5 rounded-lg text-[11px] font-medium border border-slate-200/60 dark:border-slate-700"
                                                            >
                                                                {MODULE_LABELS[p.module] || p.module}
                                                            </span>
                                                        ))
                                                    )}
                                                </div>
                                            )}
                                        </div>
                                    </div>

                                    {/* Bottom Actions Bar */}
                                    <div className="flex justify-between items-center px-4 py-3 bg-slate-50/80 dark:bg-slate-900/40 border-t border-slate-100 dark:border-slate-800 gap-2">
                                        <span className="text-[11px] text-slate-400 font-mono">
                                            ID: {user.id}
                                        </span>
                                        <div className="flex items-center gap-1">
                                            <button 
                                                onClick={() => handleEditUser(user, 'profile')} 
                                                className="px-2 py-1.5 text-[11px] font-bold text-emerald-700 dark:text-emerald-300 hover:bg-emerald-50 dark:hover:bg-emerald-950/40 rounded-xl transition-colors flex items-center gap-1 border border-emerald-200 dark:border-emerald-800/60"
                                                title="ویرایش مشخصات فردی"
                                            >
                                                <User className="w-3.5 h-3.5" />
                                                <span>مشخصات</span>
                                            </button>
                                            <button 
                                                onClick={() => handleEditUser(user, 'access')} 
                                                className="px-2 py-1.5 text-[11px] font-bold text-sky-600 dark:text-sky-400 hover:bg-sky-50 dark:hover:bg-sky-950/40 rounded-xl transition-colors flex items-center gap-1 border border-sky-200 dark:border-sky-800/60"
                                                title="ویرایش سطح دسترسی"
                                            >
                                                <Layers className="w-3.5 h-3.5" />
                                                <span>دسترسی</span>
                                            </button>
                                            <button 
                                                onClick={() => handleOpenResetPassword(user)} 
                                                className="px-2 py-1.5 text-[11px] font-bold text-amber-700 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/40 hover:bg-amber-100 rounded-xl transition-colors flex items-center gap-1 border border-amber-200 dark:border-amber-800"
                                                title="تغییر / ریست رمز عبور"
                                            >
                                                <KeyRound className="w-3.5 h-3.5" />
                                                <span>رمز</span>
                                            </button>
                                            {user.role !== 'ADMIN' && (
                                                <button 
                                                    onClick={() => handleDeleteClick(user)} 
                                                    className="p-1.5 text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 rounded-xl transition-colors border border-rose-200 dark:border-rose-800/60" 
                                                    title="حذف کاربر"
                                                >
                                                    <Trash2 className="w-3.5 h-3.5" />
                                                </button>
                                            )}
                                        </div>
                                    </div>
                                </div>
                            );
                        })}

                        {filteredUsers.length === 0 && (
                            <div className="col-span-full text-center py-16 bg-white dark:bg-slate-850 rounded-3xl border border-dashed border-slate-300 dark:border-slate-700 p-8">
                                <User className="w-12 h-12 text-slate-300 mx-auto mb-3" />
                                <p className="text-slate-600 dark:text-slate-400 font-bold">کاربری با این مشخصات یافت نشد.</p>
                            </div>
                        )}
                    </div>
                ))
            )}

            {/* TAB 2 CONTENT: HIERARCHY & ORG CHART SYNC */}
            {activeTab === 'HIERARCHY' && (
                loading ? (
                    <div className="flex justify-center p-16"><Spinner /></div>
                ) : (
                    <AccessHierarchyView
                        users={users}
                        roles={roles}
                        orgNodes={orgNodes}
                        onEditUser={handleEditUser}
                        onResetPassword={(u) => handleOpenResetPassword(u)}
                        onEditRole={handleEditRole}
                        onFilterByRole={(rId) => {
                            setRoleFilter(rId);
                            setLevelFilter('ALL');
                            setDepartmentFilter('ALL');
                            setActiveTab('USERS');
                        }}
                        onSyncWithOrgChart={handleSyncWithOrgChart}
                        onRebuildFromRoles={handleRebuildOrgFromRoles}
                        isSyncing={isSyncingOrg}
                        onNavigateToOrgChart={onNavigateToOrgChart}
                    />
                )
            )}

            {/* TAB 3 CONTENT: ROLES & PERMISSION DEFINITIONS LIST */}
            {activeTab === 'ROLES' && (
                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
                    {roles.map(role => {
                        const parentRole = role.parentRoleId ? findRoleById(role.parentRoleId, roles) : undefined;
                        const roleUserCount = userCountByRoleId.get(normalizeRoleId(role.id) || role.id) || 0;
                        return (
                        <div 
                            key={role.id}
                            className="bg-white dark:bg-slate-850 rounded-3xl border border-slate-200/80 dark:border-slate-800 shadow-xs hover:shadow-md transition-all p-5 flex flex-col justify-between"
                        >
                            <div className="space-y-3">
                                <div className="flex items-start justify-between gap-2">
                                    <div>
                                        <div className="flex items-center gap-2">
                                            <h4 className="font-black text-slate-900 dark:text-white text-base">
                                                {role.name}
                                            </h4>
                                            {role.isSystem ? (
                                                <span className="text-[10px] bg-slate-100 dark:bg-slate-800 text-slate-500 px-1.5 py-0.5 rounded font-bold">
                                                    سیستمی
                                                </span>
                                            ) : (
                                                <span className="text-[10px] bg-indigo-100 dark:bg-indigo-950 text-indigo-700 dark:text-indigo-300 px-1.5 py-0.5 rounded font-bold">
                                                    سفارشی
                                                </span>
                                            )}
                                        </div>
                                        <p className="text-xs text-slate-400 font-mono mt-0.5" dir="ltr">
                                            {role.code}
                                        </p>
                                    </div>

                                    <span className={`px-2.5 py-1 rounded-xl text-xs font-black border shrink-0 ${getRoleColorBadge(role.color)}`}>
                                        سطح {role.level}
                                    </span>
                                </div>

                                <div className="flex flex-wrap items-center gap-1.5 text-[10px]">
                                    {role.department && (
                                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 font-bold">
                                            <Building2 className="w-3 h-3" />
                                            {role.department}
                                        </span>
                                    )}
                                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-sky-50 dark:bg-sky-950/40 text-sky-700 dark:text-sky-300 font-bold">
                                        <GitBranch className="w-3 h-3" />
                                        {parentRole ? `زیرمجموعه: ${parentRole.name}` : 'راس سلسله‌مراتب'}
                                    </span>
                                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 font-bold">
                                        <Users className="w-3 h-3" />
                                        {roleUserCount.toLocaleString('fa-IR')} کاربر
                                    </span>
                                </div>

                                <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
                                    {role.description || 'بدون توضیحات ثبت شده'}
                                </p>

                                {/* Permissions count preview */}
                                <div className="p-3 bg-slate-50 dark:bg-slate-900/60 rounded-2xl border border-slate-100 dark:border-slate-800 text-xs">
                                    <div className="flex items-center justify-between text-slate-500 mb-1">
                                        <span>تعداد ماژول‌های مجاز پیش‌فرض:</span>
                                        <b className="text-slate-800 dark:text-white">
                                            {role.level >= 10 ? 'دسترسی کامل (۱۰۰٪)' : `${(role.permissions || []).length} ماژول`}
                                        </b>
                                    </div>
                                    {role.permissions && role.permissions.length > 0 && (
                                        <div className="flex flex-wrap gap-1 mt-2">
                                            {role.permissions.slice(0, 5).map(p => (
                                                <span key={p.module} className="text-[10px] bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-400 px-1.5 py-0.5 rounded border border-slate-200 dark:border-slate-700">
                                                    {MODULE_LABELS[p.module] || p.module}
                                                </span>
                                            ))}
                                            {role.permissions.length > 5 && (
                                                <span className="text-[10px] text-slate-400">
                                                    +{role.permissions.length - 5} مورد دیگر
                                                </span>
                                            )}
                                        </div>
                                    )}
                                </div>
                            </div>

                            {/* Actions for custom roles */}
                            <div className="mt-4 pt-3 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between text-xs">
                                <span className="text-slate-400 text-[11px]">
                                    {role.isSystem ? 'نقش استاندارد سیستم' : 'نقش اختصاصی سازمان'}
                                </span>
                                <div className="flex items-center gap-1.5">
                                    <button
                                        onClick={() => handleEditRole(role)}
                                        className="px-2.5 py-1 text-indigo-600 dark:text-indigo-400 hover:bg-indigo-50 dark:hover:bg-indigo-950/40 rounded-lg font-bold flex items-center gap-1"
                                    >
                                        <Edit className="w-3.5 h-3.5" />
                                        <span>ویرایش</span>
                                    </button>
                                    {!role.isSystem && (
                                        <button
                                            onClick={() => handleDeleteRole(role)}
                                            className="p-1 text-rose-500 hover:bg-rose-50 rounded-lg"
                                            title="حذف نقش"
                                        >
                                            <Trash2 className="w-3.5 h-3.5" />
                                        </button>
                                    )}
                                </div>
                            </div>
                        </div>
                        );
                    })}
                </div>
            )}

            {/* TAB 3 CONTENT: PASSWORD RESET REQUESTS */}
            {activeTab === 'RESET_REQUESTS' && (
                <div className="space-y-4">
                    <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-3 bg-white dark:bg-slate-850 p-5 rounded-3xl border border-slate-200/80 dark:border-slate-800">
                        <div>
                            <h3 className="font-black text-slate-800 dark:text-white text-base flex items-center gap-2">
                                <KeyRound className="w-5 h-5 text-amber-500" />
                                درخواست‌های فراموشی و ریست رمز عبور
                            </h3>
                            <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                                درخواست‌های ارسال‌شده از صفحه ورود یا پروفایل کاربران در اینجا نمایش داده می‌شوند. با یک کلیک می‌توانید رمز جدید تعیین کنید.
                            </p>
                        </div>
                        <button
                            onClick={fetchData}
                            className="px-4 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 text-slate-700 dark:text-slate-200 text-xs font-bold flex items-center gap-1.5"
                        >
                            <RefreshCw className="w-4 h-4" />
                            <span>بروزرسانی</span>
                        </button>
                    </div>

                    {resetRequests.length === 0 ? (
                        <div className="bg-white dark:bg-slate-850 rounded-3xl border border-dashed border-slate-300 dark:border-slate-700 p-12 text-center space-y-2">
                            <CheckCircle2 className="w-12 h-12 text-emerald-400 mx-auto" />
                            <p className="font-bold text-slate-700 dark:text-slate-300">درخواستی برای بازیابی رمز عبور ثبت نشده است.</p>
                        </div>
                    ) : (
                        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                            {resetRequests.map((req) => {
                                const isPending = req.status === 'PENDING';
                                return (
                                    <div
                                        key={req.id}
                                        className={`bg-white dark:bg-slate-850 rounded-3xl border p-5 space-y-3 shadow-xs ${
                                            isPending
                                                ? 'border-amber-300 dark:border-amber-700/70'
                                                : 'border-slate-200/80 dark:border-slate-800 opacity-80'
                                        }`}
                                    >
                                        <div className="flex items-start justify-between gap-2">
                                            <div>
                                                <div className="flex items-center gap-2">
                                                    <h4 className="font-black text-slate-800 dark:text-white text-sm">
                                                        {req.fullName || req.username}
                                                    </h4>
                                                    <span className={`text-[10px] font-black px-2 py-0.5 rounded-full ${
                                                        isPending
                                                            ? 'bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300'
                                                            : 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300'
                                                    }`}>
                                                        {isPending ? 'در انتظار رسیدگی' : 'انجام شده'}
                                                    </span>
                                                    {Boolean(req.adminNotifiedBale) && (
                                                        <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-sky-100 text-sky-700 dark:bg-sky-950/60 dark:text-sky-300">
                                                            اطلاع به مدیر در بله
                                                        </span>
                                                    )}
                                                </div>
                                                <p className="text-xs font-mono text-slate-500 mt-0.5" dir="ltr">
                                                    @{req.username} • {req.trackingCode}
                                                </p>
                                            </div>
                                            <span className="text-[11px] text-slate-400 flex items-center gap-1 shrink-0">
                                                <Clock className="w-3.5 h-3.5" />
                                                {getRelativeTimeAgo(req.requestedAt)}
                                            </span>
                                        </div>

                                        {(req.contactInfo || req.reason) && (
                                            <div className="p-3 bg-slate-50 dark:bg-slate-900/60 rounded-2xl text-xs space-y-1 text-slate-600 dark:text-slate-300">
                                                {req.contactInfo && (
                                                    <p>تماس: <span className="font-mono font-bold" dir="ltr">{req.contactInfo}</span></p>
                                                )}
                                                {req.reason && <p>توضیح: {req.reason}</p>}
                                            </div>
                                        )}

                                        {req.resolvedBy && (
                                            <p className="text-[11px] text-emerald-700 dark:text-emerald-400 font-medium">
                                                رسیدگی توسط {req.resolvedBy} • {formatJalaliDateTime(req.resolvedAt)}
                                            </p>
                                        )}

                                        <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
                                            <button
                                                onClick={() => handleOpenResetFromRequest(req)}
                                                className="px-3.5 py-1.5 bg-amber-500 hover:bg-amber-600 text-white rounded-xl text-xs font-bold flex items-center gap-1.5 shadow-xs"
                                            >
                                                <KeyRound className="w-3.5 h-3.5" />
                                                <span>ریست و تعیین رمز جدید</span>
                                            </button>
                                            {isPending && (
                                                <button
                                                    onClick={() => handleMarkRequestResolved(req)}
                                                    className="px-3 py-1.5 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-100 rounded-xl text-xs font-bold"
                                                >
                                                    بستن درخواست
                                                </button>
                                            )}
                                            <button
                                                onClick={() => handleDeleteResetRequest(req)}
                                                className="p-1.5 text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-950/40 rounded-xl"
                                                title="حذف درخواست"
                                            >
                                                <Trash2 className="w-4 h-4" />
                                            </button>
                                        </div>
                                    </div>
                                );
                            })}
                        </div>
                    )}
                </div>
            )}

            {/* USER EDIT / ADD MODAL */}
            {isModalOpen && (
                <div className="fixed inset-0 bg-black/60 backdrop-blur-xs flex justify-center items-center z-50 p-4" onClick={() => setIsModalOpen(false)}>
                    <div className="bg-white dark:bg-slate-850 rounded-3xl w-full max-w-2xl max-h-[90vh] shadow-2xl border border-slate-200 dark:border-slate-800 flex flex-col overflow-hidden animate-in fade-in zoom-in-95 duration-200" onClick={e => e.stopPropagation()}>
                        
                        {/* Modal Header */}
                        <header className="p-5 border-b border-slate-100 dark:border-slate-800 flex justify-between items-center">
                            <div className="flex items-center gap-3">
                                <div className="p-2.5 bg-emerald-100 dark:bg-emerald-950 text-emerald-600 dark:text-emerald-400 rounded-2xl">
                                    <User className="w-5 h-5" />
                                </div>
                                <div>
                                    <h3 className="font-black text-base text-slate-800 dark:text-white">
                                        {typeof currentUser.id === 'number' ? `ویرایش کاربر: ${currentUser.fullName || currentUser.username}` : 'افزودن کاربر جدید'}
                                    </h3>
                                    <p className="text-[11px] text-slate-400">تنظیم مشخصات هویتی، سطح دسترسی و تعیین نقش سازمانی</p>
                                </div>
                            </div>
                            <button onClick={() => setIsModalOpen(false)} className="p-1.5 text-slate-400 hover:text-slate-600 rounded-lg">
                                <X className="w-5 h-5" />
                            </button>
                        </header>

                        {modalLoading ? (
                            <div className="p-16 flex justify-center"><Spinner /></div>
                        ) : (
                            <form onSubmit={(e) => { e.preventDefault(); handleSaveUser(); }} className="flex flex-col flex-1 overflow-hidden">
                                {/* Modal Navigation Tabs */}
                                <div className="flex border-b border-slate-100 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-900/30 px-5">
                                    <button 
                                        type="button" 
                                        onClick={() => setModalTab('profile')} 
                                        className={`py-3 px-4 text-xs font-bold border-b-2 transition-all ${modalTab === 'profile' ? 'border-emerald-500 text-emerald-600 dark:text-emerald-400' : 'border-transparent text-slate-500'}`}
                                    >
                                        مشخصات پرسنلی
                                    </button>
                                    <button 
                                        type="button" 
                                        onClick={() => setModalTab('access')} 
                                        className={`py-3 px-4 text-xs font-bold border-b-2 transition-all flex items-center gap-1.5 ${modalTab === 'access' ? 'border-emerald-500 text-emerald-600 dark:text-emerald-400' : 'border-transparent text-slate-500'}`}
                                    >
                                        <Layers className="w-3.5 h-3.5" />
                                        <span>تعریف سطح و نقش کاربری</span>
                                    </button>
                                    <button 
                                        type="button" 
                                        onClick={() => setModalTab('security')} 
                                        className={`py-3 px-4 text-xs font-bold border-b-2 transition-all ${modalTab === 'security' ? 'border-emerald-500 text-emerald-600 dark:text-emerald-400' : 'border-transparent text-slate-500'}`}
                                    >
                                        امنیت و رمز عبور
                                    </button>
                                </div>

                                <div className="p-6 overflow-y-auto flex-1 space-y-6">
                                    {/* TAB: PROFILE */}
                                    {modalTab === 'profile' && (
                                        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                                            <ProfileField label="نام و نام خانوادگی (الزامی)" value={currentUser.full_name || currentUser.fullName || ''} onChange={v => setCurrentUser(p => ({...p, fullName: v, full_name: v}))} placeholder="مثال: محمد امینی" />
                                            <ProfileField label="شماره موبایل" value={currentUser.mobile || ''} onChange={v => setCurrentUser(p => ({...p, mobile: v}))} dir="ltr" placeholder="0912..." />
                                            <ProfileField label="پست الکترونیکی (ایمیل)" value={currentUser.email || ''} onChange={v => setCurrentUser(p => ({...p, email: v}))} type="email" dir="ltr" placeholder="user@hoseinikhodro.com" />
                                            <ProfileField label="تاریخ تولد" value={currentUser.birth_date || ''} onChange={v => setCurrentUser(p => ({...p, birth_date: v}))} placeholder="1370/01/01" dir="ltr" />
                                            <ProfileField label="تیپ شخصیتی (MBTI)" value={currentUser.mbti || ''} onChange={v => setCurrentUser(p => ({...p, mbti: v}))} placeholder="مثال: ESTJ" />
                                            <ProfileField label="شناسه / کلید پیام‌رسان" value={currentUser.whatsapp_apikey || ''} onChange={v => setCurrentUser(p => ({...p, whatsapp_apikey: v}))} dir="ltr" placeholder="ApiKey" />
                                            <div className="md:col-span-2">
                                                <label className="block text-xs font-bold text-slate-600 dark:text-slate-400 mb-1">توضیحات و سمت سازمانی</label>
                                                <textarea 
                                                    value={currentUser.description || ''} 
                                                    onChange={e => setCurrentUser(p => ({...p, description: e.target.value}))} 
                                                    rows={3} 
                                                    className="w-full px-3.5 py-2.5 border rounded-2xl dark:bg-slate-800 dark:border-slate-700 dark:text-white border-slate-200 text-xs focus:ring-2 focus:ring-emerald-500 outline-none"
                                                    placeholder="شرح سمت، واحد، مسئولیت‌ها یا دسترسی‌های خاص..."
                                                />
                                            </div>
                                        </div>
                                    )}

                                    {/* TAB: ACCESS & ROLE & LEVEL DEFINITIONS */}
                                    {modalTab === 'access' && (
                                        <div className="space-y-6">
                                            {/* Role Selector Cards */}
                                            <div>
                                                <label className="block text-xs font-black text-slate-800 dark:text-white mb-2">
                                                    ۱. انتخاب نقش سازمانی کاربر:
                                                </label>
                                                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
                                                    {roles.map(r => {
                                                        const isSelected = selectedRoleId === r.id;
                                                        return (
                                                            <div
                                                                key={r.id}
                                                                onClick={() => handleSelectRoleForUser(r)}
                                                                className={`p-3 rounded-2xl border cursor-pointer transition-all ${
                                                                    isSelected
                                                                        ? 'border-indigo-600 bg-indigo-50/50 dark:bg-indigo-950/40 shadow-xs'
                                                                        : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-800 hover:border-indigo-300'
                                                                }`}
                                                            >
                                                                <div className="flex items-center justify-between mb-1">
                                                                    <span className={`text-[10px] font-black px-1.5 py-0.2 rounded border ${getRoleColorBadge(r.color)}`}>
                                                                        سطح {r.level}
                                                                    </span>
                                                                    {isSelected && <CheckCircle2 className="w-4 h-4 text-indigo-600" />}
                                                                </div>
                                                                <p className="font-bold text-xs text-slate-800 dark:text-white truncate">
                                                                    {r.name}
                                                                </p>
                                                            </div>
                                                        );
                                                    })}
                                                </div>
                                            </div>

                                            {/* Level Slider / Direct Fine-tuning */}
                                            <div className="p-4 bg-slate-50 dark:bg-slate-900/60 rounded-2xl border border-slate-200 dark:border-slate-800 space-y-3">
                                                <div className="flex items-center justify-between">
                                                    <div>
                                                        <h4 className="font-bold text-xs text-slate-800 dark:text-white">
                                                            ۲. تنظیم دقیق سطح دسترسی کاربر (Level 1 to 10):
                                                        </h4>
                                                        <p className="text-[11px] text-slate-400 mt-0.5">
                                                            سطح دسترسی رتبه و عمق نفوذ کاربر در سلسله‌مراتب و تاییدات را تعیین می‌کند.
                                                        </p>
                                                    </div>
                                                    <span className="px-3 py-1 bg-indigo-600 text-white rounded-xl font-black text-xs">
                                                        سطح {customLevel}
                                                    </span>
                                                </div>

                                                <div className="flex items-center gap-3">
                                                    <span className="text-[10px] text-slate-400">سطح ۱ (حداقل)</span>
                                                    <input 
                                                        type="range" 
                                                        min={1} 
                                                        max={10} 
                                                        value={customLevel} 
                                                        onChange={(e) => setCustomLevel(Number(e.target.value))}
                                                        className="flex-1 accent-indigo-600 cursor-pointer"
                                                    />
                                                    <span className="text-[10px] text-rose-500 font-bold">سطح ۱۰ (Super Admin)</span>
                                                </div>

                                                <div className="flex flex-col sm:flex-row sm:justify-between sm:items-center gap-2 pt-2 border-t border-slate-200/60 dark:border-slate-800">
                                                    <label className="inline-flex items-center gap-2 text-xs font-bold text-slate-700 dark:text-slate-300 cursor-pointer">
                                                        <input
                                                            type="checkbox"
                                                            checked={autoSyncOrgOnSave}
                                                            onChange={(e) => setAutoSyncOrgOnSave(e.target.checked)}
                                                            className="w-4 h-4 rounded accent-emerald-600"
                                                        />
                                                        <span>همگام‌سازی خودکار نقش و سطح با چارت سازمانی</span>
                                                    </label>
                                                    <button
                                                        type="button"
                                                        onClick={handleResetToRolePermissions}
                                                        className="text-xs text-indigo-600 dark:text-indigo-400 hover:underline font-bold"
                                                    >
                                                        اعمال دسترسی‌های پیش‌فرض
                                                    </button>
                                                </div>
                                                {currentUser.username && (() => {
                                                    const modalOrgCtx = getUserOrgContext(currentUser as StaffUser);
                                                    return (
                                                        <div className="px-3 py-2 rounded-xl bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-[11px] flex items-center gap-2 text-slate-600 dark:text-slate-300">
                                                            <Network className="w-3.5 h-3.5 text-sky-500 shrink-0" />
                                                            {modalOrgCtx.node ? (
                                                                <span>
                                                                    جایگاه در چارت: <b>{modalOrgCtx.node.positionTitle}</b> ({modalOrgCtx.department})
                                                                    {modalOrgCtx.parentNode ? ` • گزارش مستقیم به: ${modalOrgCtx.parentNode.positionTitle}` : ' • راس سازمان'}
                                                                </span>
                                                            ) : (
                                                                <span>این کاربر هنوز در چارت سازمانی جایگاهی ندارد (از تب «سلسله‌مراتب» قابل اتصال است).</span>
                                                            )}
                                                        </div>
                                                    );
                                                })()}
                                            </div>

                                            {/* Detailed Permission Matrix */}
                                            {customLevel < 10 ? (
                                                <div className="space-y-2">
                                                    <h4 className="text-xs font-black text-slate-800 dark:text-white">
                                                        ۳. شخصی‌سازی ماتریس دسترسی ماژول‌ها برای این کاربر:
                                                    </h4>
                                                    <PermissionMatrix 
                                                        permissions={currentUser.permissions || []} 
                                                        onChange={(updated) => setCurrentUser({...currentUser, permissions: updated})} 
                                                    />
                                                </div>
                                            ) : (
                                                <div className="p-6 rounded-2xl bg-rose-50 dark:bg-rose-950/20 border border-rose-200 dark:border-rose-900 text-center space-y-2">
                                                    <ShieldCheck className="w-8 h-8 text-rose-500 mx-auto" />
                                                    <p className="text-sm font-black text-rose-800 dark:text-rose-300">سطح ۱۰ - مدیر ارشد سیستم فعال است</p>
                                                    <p className="text-xs text-rose-600 dark:text-rose-400">کاربر با سطح ۱۰ به صورت نامحدود و بدون نیاز به ماتریس جزئی به تمام داده‌ها و ماژول‌ها دسترسی دارد.</p>
                                                </div>
                                            )}
                                        </div>
                                    )}

                                    {/* TAB: SECURITY */}
                                    {modalTab === 'security' && (
                                        <div className="space-y-4 max-w-md">
                                            <div>
                                                <label className="block text-xs font-bold text-slate-600 dark:text-slate-400 mb-1">نام کاربری (شناسه ورود)</label>
                                                <input 
                                                    type="text" 
                                                    value={currentUser.username || ''} 
                                                    onChange={e => setCurrentUser({...currentUser, username: e.target.value})} 
                                                    disabled={typeof currentUser.id === 'number'} 
                                                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 dark:text-white disabled:opacity-60 text-xs font-mono" 
                                                    dir="ltr" 
                                                    placeholder="username"
                                                />
                                            </div>
                                            <div>
                                                <div className="flex items-center justify-between mb-1">
                                                    <label className="block text-xs font-bold text-slate-600 dark:text-slate-400">
                                                        {typeof currentUser.id === 'number' ? 'رمز عبور جدید (اختیاری - خالی = بدون تغییر)' : 'رمز عبور اولیه (الزامی - حداقل ۶ کاراکتر)'}
                                                    </label>
                                                    <button
                                                        type="button"
                                                        onClick={() => {
                                                            const pwd = generateStrongPassword(10);
                                                            setNewPassword(pwd);
                                                            setConfirmNewPassword(pwd);
                                                            setShowModalPassword(true);
                                                        }}
                                                        className="inline-flex items-center gap-1 text-[11px] font-bold text-indigo-600 dark:text-indigo-400 hover:underline"
                                                    >
                                                        <RefreshCw className="w-3 h-3" />
                                                        <span>تولید رمز تصادفی</span>
                                                    </button>
                                                </div>
                                                <div className="relative">
                                                    <input 
                                                        type={showModalPassword ? 'text' : 'password'} 
                                                        value={newPassword} 
                                                        onChange={e => setNewPassword(e.target.value)} 
                                                        className="w-full pl-10 pr-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 dark:text-white text-xs font-mono" 
                                                        dir="ltr" 
                                                        placeholder="••••••••"
                                                    />
                                                    <button
                                                        type="button"
                                                        onClick={() => setShowModalPassword(p => !p)}
                                                        className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
                                                        aria-label="نمایش رمز"
                                                    >
                                                        {showModalPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                                                    </button>
                                                </div>
                                                {newPassword && (() => {
                                                    const st = evaluatePasswordStrength(newPassword);
                                                    return (
                                                        <div className="mt-2 space-y-1">
                                                            <div className="flex items-center justify-between text-[11px]">
                                                                <span className="text-slate-400">قدرت رمز عبور:</span>
                                                                <span className={`font-bold ${st.colorClass}`}>{st.label}</span>
                                                            </div>
                                                            <div className="grid grid-cols-4 gap-1 h-1.5">
                                                                {[1, 2, 3, 4].map(step => (
                                                                    <div key={step} className={`rounded-full ${step <= st.score ? st.barClass : 'bg-slate-200 dark:bg-slate-700'}`} />
                                                                ))}
                                                            </div>
                                                        </div>
                                                    );
                                                })()}
                                            </div>
                                            <div>
                                                <label className="block text-xs font-bold text-slate-600 dark:text-slate-400 mb-1">تکرار رمز عبور جدید</label>
                                                <input 
                                                    type={showModalPassword ? 'text' : 'password'} 
                                                    value={confirmNewPassword} 
                                                    onChange={e => setConfirmNewPassword(e.target.value)} 
                                                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 dark:text-white text-xs font-mono" 
                                                    dir="ltr" 
                                                    placeholder="••••••••"
                                                />
                                            </div>
                                            {newPassword && currentUser.username && (
                                                <button
                                                    type="button"
                                                    onClick={async () => {
                                                        const text = `نام کاربری: ${currentUser.username}\nرمز عبور: ${newPassword}`;
                                                        try {
                                                            await navigator.clipboard?.writeText(text);
                                                            setCopiedModalCred(true);
                                                            setTimeout(() => setCopiedModalCred(false), 2000);
                                                        } catch {
                                                            // ignore
                                                        }
                                                    }}
                                                    className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-sky-50 dark:bg-sky-950/40 text-sky-700 dark:text-sky-300 border border-sky-200 dark:border-sky-800 rounded-xl text-xs font-bold"
                                                >
                                                    {copiedModalCred ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                                                    <span>{copiedModalCred ? 'کپی شد!' : 'کپی نام کاربری و رمز عبور'}</span>
                                                </button>
                                            )}
                                        </div>
                                    )}
                                </div>

                                {/* Modal Footer */}
                                <footer className="p-4 sm:p-5 border-t border-slate-100 dark:border-slate-800 flex justify-end gap-2.5 bg-slate-50/80 dark:bg-slate-900/50">
                                    <button 
                                        type="button" 
                                        onClick={() => setIsModalOpen(false)} 
                                        className="px-5 py-2.5 text-slate-500 hover:bg-slate-100 rounded-xl text-xs font-bold transition-colors"
                                    >
                                        انصراف
                                    </button>
                                    <button 
                                        type="submit" 
                                        disabled={isSaving} 
                                        className="px-7 py-2.5 bg-emerald-600 hover:bg-emerald-700 text-white font-bold rounded-xl shadow-md shadow-emerald-600/20 text-xs flex items-center justify-center min-w-[160px]"
                                    >
                                        {isSaving ? <Spinner /> : (
                                            typeof currentUser.id === 'number'
                                                ? modalTab === 'profile'
                                                    ? 'ذخیره مشخصات فردی'
                                                    : modalTab === 'access'
                                                    ? 'ذخیره سطح دسترسی'
                                                    : 'ثبت رمز عبور جدید'
                                                : 'ایجاد کاربر جدید'
                                        )}
                                    </button>
                                </footer>
                            </form>
                        )}
                    </div>
                </div>
            )}

            {/* CREATE / EDIT CUSTOM ROLE MODAL */}
            {isRoleModalOpen && (
                <div className="fixed inset-0 bg-black/60 backdrop-blur-xs flex justify-center items-center z-50 p-4" onClick={() => setIsRoleModalOpen(false)}>
                    <div className="bg-white dark:bg-slate-850 rounded-3xl w-full max-w-xl max-h-[90vh] shadow-2xl border border-slate-200 dark:border-slate-800 flex flex-col overflow-hidden animate-in fade-in zoom-in-95 duration-200" onClick={e => e.stopPropagation()}>
                        
                        <header className="p-5 border-b border-slate-100 dark:border-slate-800 flex justify-between items-center">
                            <div className="flex items-center gap-3">
                                <div className="p-2.5 bg-indigo-100 dark:bg-indigo-950 text-indigo-600 dark:text-indigo-400 rounded-2xl">
                                    <Layers className="w-5 h-5" />
                                </div>
                                <div>
                                    <h3 className="font-black text-base text-slate-800 dark:text-white">
                                        تعریف نقش و سطح کاربری
                                    </h3>
                                    <p className="text-[11px] text-slate-400">ثبت عنوان نقش، سطح دسترسی (۱ تا ۱۰) و ماتریس دسترسی پیش‌فرض</p>
                                </div>
                            </div>
                            <button onClick={() => setIsRoleModalOpen(false)} className="p-1.5 text-slate-400 hover:text-slate-600 rounded-lg">
                                <X className="w-5 h-5" />
                            </button>
                        </header>

                        <div className="p-6 overflow-y-auto flex-1 space-y-5">
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                                <div>
                                    <label className="block text-xs font-bold text-slate-600 dark:text-slate-400 mb-1">نام نقش (فارسی - الزامی)</label>
                                    <input
                                        type="text"
                                        value={editingRole.name || ''}
                                        onChange={e => setEditingRole({ ...editingRole, name: e.target.value })}
                                        placeholder="مثال: سرپرست امور قراردادها"
                                        className="w-full px-3.5 py-2.5 border rounded-xl dark:bg-slate-800 dark:border-slate-700 dark:text-white text-xs font-bold"
                                    />
                                </div>
                                <div>
                                    <label className="block text-xs font-bold text-slate-600 dark:text-slate-400 mb-1">شناسه یا کد نقش (انگلیسی)</label>
                                    <input
                                        type="text"
                                        value={editingRole.code || ''}
                                        onChange={e => setEditingRole({ ...editingRole, code: e.target.value })}
                                        placeholder="CONTRACT_SUPERVISOR"
                                        dir="ltr"
                                        className="w-full px-3.5 py-2.5 border rounded-xl dark:bg-slate-800 dark:border-slate-700 dark:text-white text-xs font-mono"
                                    />
                                </div>
                            </div>

                            {/* Level and Color Picker */}
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 p-4 bg-slate-50 dark:bg-slate-900/60 rounded-2xl border border-slate-100 dark:border-slate-800">
                                <div>
                                    <label className="block text-xs font-bold text-slate-600 dark:text-slate-400 mb-1">
                                        سطح دسترسی نقش: ({editingRole.level || 4})
                                    </label>
                                    <select
                                        value={editingRole.level || 4}
                                        onChange={e => setEditingRole({ ...editingRole, level: Number(e.target.value) })}
                                        className="w-full px-3 py-2 border rounded-xl dark:bg-slate-800 dark:border-slate-700 dark:text-white text-xs font-bold"
                                    >
                                        <option value={10}>سطح ۱۰ - دسترسی کامل (نویسنده نرم افزار / مدیریت)</option>
                                        <option value={8}>سطح ۸ - مدیر فروش</option>
                                        <option value={7}>سطح ۷ - سرپرست حسابداری</option>
                                        <option value={6}>سطح ۶ - منابع انسانی</option>
                                        <option value={5}>سطح ۵ - تبلیغات / امور مشتریان</option>
                                        <option value={4}>سطح ۴ - کارشناس فروش / حسابداری / تدارکات</option>
                                        <option value={2}>سطح ۲ - کارمند اجرایی</option>
                                        <option value={1}>سطح ۱ - مشاهده‌گر فقط‌خواندنی</option>
                                    </select>
                                </div>

                                <div>
                                    <label className="block text-xs font-bold text-slate-600 dark:text-slate-400 mb-1">رنگ تم نشان نقش</label>
                                    <select
                                        value={editingRole.color || 'indigo'}
                                        onChange={e => setEditingRole({ ...editingRole, color: e.target.value })}
                                        className="w-full px-3 py-2 border rounded-xl dark:bg-slate-800 dark:border-slate-700 dark:text-white text-xs font-bold"
                                    >
                                        <option value="indigo">نیلی (Indigo)</option>
                                        <option value="sky">آبی روشن (Sky)</option>
                                        <option value="emerald">زمردی (Emerald)</option>
                                        <option value="teal">سبزآبی (Teal)</option>
                                        <option value="cyan">فیروزه‌ای (Cyan)</option>
                                        <option value="amber">کهربایی (Amber)</option>
                                        <option value="orange">نارنجی (Orange)</option>
                                        <option value="pink">صورتی (Pink)</option>
                                        <option value="rose">سرخ (Rose)</option>
                                        <option value="purple">بنفش (Purple)</option>
                                        <option value="slate">خاکستری (Slate)</option>
                                    </select>
                                </div>

                                <div>
                                    <label className="block text-xs font-bold text-slate-600 dark:text-slate-400 mb-1">واحد / دپارتمان در چارت سازمانی</label>
                                    <select
                                        value={editingRole.department || ORG_DEPARTMENTS[1].name}
                                        onChange={e => setEditingRole({ ...editingRole, department: e.target.value })}
                                        className="w-full px-3 py-2 border rounded-xl dark:bg-slate-800 dark:border-slate-700 dark:text-white text-xs font-bold"
                                    >
                                        {ORG_DEPARTMENTS.map(d => (
                                            <option key={d.name} value={d.name}>{d.name}</option>
                                        ))}
                                    </select>
                                </div>

                                <div>
                                    <label className="block text-xs font-bold text-slate-600 dark:text-slate-400 mb-1">نقش بالادست (گزارش‌دهی در سلسله‌مراتب)</label>
                                    <select
                                        value={editingRole.parentRoleId || ''}
                                        onChange={e => setEditingRole({ ...editingRole, parentRoleId: e.target.value || null })}
                                        className="w-full px-3 py-2 border rounded-xl dark:bg-slate-800 dark:border-slate-700 dark:text-white text-xs font-bold"
                                    >
                                        <option value="">راس سلسله‌مراتب (بدون بالادست)</option>
                                        {roles
                                            .filter(r => r.id !== editingRole.id)
                                            .map(r => (
                                                <option key={r.id} value={r.id}>{r.name} (سطح {r.level})</option>
                                            ))}
                                    </select>
                                </div>
                            </div>

                            <div>
                                <label className="block text-xs font-bold text-slate-600 dark:text-slate-400 mb-1">شرح وظایف و اختیارات نقش</label>
                                <textarea
                                    value={editingRole.description || ''}
                                    onChange={e => setEditingRole({ ...editingRole, description: e.target.value })}
                                    rows={2}
                                    placeholder="شرح اختیارات و حیطه وظایف این نقش را وارد کنید..."
                                    className="w-full px-3.5 py-2 border rounded-xl dark:bg-slate-800 dark:border-slate-700 dark:text-white text-xs"
                                />
                            </div>

                            {/* Permission Matrix for this Role */}
                            <div>
                                <label className="block text-xs font-black text-slate-800 dark:text-white mb-2">
                                    ماتریس دسترسی پیش‌فرض برای این نقش:
                                </label>
                                <PermissionMatrix 
                                    permissions={editingRole.permissions || []} 
                                    onChange={(updated) => setEditingRole({ ...editingRole, permissions: updated })} 
                                />
                            </div>
                        </div>

                        <footer className="p-4 sm:p-5 border-t border-slate-100 dark:border-slate-800 flex justify-end gap-2.5 bg-slate-50/80 dark:bg-slate-900/50">
                            <button
                                type="button"
                                onClick={() => setIsRoleModalOpen(false)}
                                className="px-5 py-2 text-slate-500 hover:bg-slate-100 rounded-xl text-xs font-bold"
                            >
                                انصراف
                            </button>
                            <button
                                type="button"
                                onClick={handleSaveRole}
                                className="px-6 py-2.5 bg-indigo-600 hover:bg-indigo-700 text-white font-bold rounded-xl text-xs shadow-md shadow-indigo-600/20"
                            >
                                ذخیره نقش کاربری
                            </button>
                        </footer>
                    </div>
                </div>
            )}

            {/* User Delete Confirm Modal */}
            <DeleteConfirmModal 
                isOpen={isDeleteModalOpen}
                onClose={() => setIsDeleteModalOpen(false)}
                onConfirm={handleConfirmDelete}
                title="حذف کاربر"
                message={`آیا از حذف کاربر "${userToDelete?.username}" اطمینان دارید؟ این عملیات قابل بازگشت نیست.`}
            />

            {/* Admin Reset Password Modal */}
            <AdminResetPasswordModal
                isOpen={isResetModalOpen}
                onClose={() => {
                    setIsResetModalOpen(false);
                    setActiveResetRequest(null);
                }}
                user={resetTargetUser}
                resetRequest={activeResetRequest}
                onSuccess={(msg) => {
                    showToast(msg, 'success');
                    fetchData();
                }}
                onError={(msg) => showToast(msg, 'error')}
            />

            {toast && <Toast message={toast.message} type={toast.type} onClose={() => setToast(null)} />}
        </div>
    );
};

const ProfileField: React.FC<{ 
    label: string; 
    value: string; 
    onChange: (v: string) => void; 
    type?: string; 
    placeholder?: string; 
    dir?: 'rtl' | 'ltr'; 
}> = ({ label, value, onChange, type = 'text', placeholder, dir = 'rtl' }) => (
    <div>
        <label className="block text-xs font-bold text-slate-600 dark:text-slate-400 mb-1">{label}</label>
        <input
            type={type}
            value={value}
            onChange={(e) => onChange(e.target.value)}
            placeholder={placeholder}
            className="w-full px-3.5 py-2.5 border rounded-xl dark:bg-slate-800 dark:border-slate-700 dark:text-white border-slate-200 outline-none text-xs transition-all"
            dir={dir}
        />
    </div>
);

export default AccessControlPage;
