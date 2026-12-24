import React, { useMemo, useState } from 'react';
import type { OrgChartNode, StaffUser, UserRoleDefinition } from '../types';
import { getUserPresenceStatus } from '../services/api';
import { buildRoleHierarchyTree, normalizeRoleId, resolveUserRole } from '../utils/roleDefinitions';
import { isOrgNodeOutOfSync } from '../utils/orgAndActivityStore';
import {
    AlertTriangle,
    Building2,
    ChevronDown,
    ChevronUp,
    Edit,
    ExternalLink,
    GitBranch,
    KeyRound,
    Layers,
    Network,
    RefreshCw,
    RotateCcw,
    ShieldCheck,
    Sparkles,
    Users,
    ZoomIn,
    ZoomOut,
    CheckCircle2,
} from 'lucide-react';

interface AccessHierarchyViewProps {
    users: StaffUser[];
    roles: UserRoleDefinition[];
    orgNodes: OrgChartNode[];
    onEditUser: (user: StaffUser) => void;
    onResetPassword: (user: StaffUser) => void;
    onEditRole: (role: UserRoleDefinition) => void;
    onFilterByRole: (roleId: string) => void;
    onSyncWithOrgChart: () => Promise<void>;
    onRebuildFromRoles: () => Promise<void>;
    isSyncing: boolean;
    onNavigateToOrgChart?: () => void;
}

const COLOR_STYLES: Record<string, { bar: string; border: string; badge: string; softBg: string; dot: string }> = {
    rose: {
        bar: 'bg-rose-500',
        border: 'border-rose-200 dark:border-rose-800/80',
        badge: 'bg-rose-50 text-rose-700 border-rose-200 dark:bg-rose-950/60 dark:text-rose-300 dark:border-rose-800',
        softBg: 'bg-rose-50/40 dark:bg-rose-950/20',
        dot: 'bg-rose-500',
    },
    purple: {
        bar: 'bg-purple-500',
        border: 'border-purple-200 dark:border-purple-800/80',
        badge: 'bg-purple-50 text-purple-700 border-purple-200 dark:bg-purple-950/60 dark:text-purple-300 dark:border-purple-800',
        softBg: 'bg-purple-50/40 dark:bg-purple-950/20',
        dot: 'bg-purple-500',
    },
    indigo: {
        bar: 'bg-indigo-500',
        border: 'border-indigo-200 dark:border-indigo-800/80',
        badge: 'bg-indigo-50 text-indigo-700 border-indigo-200 dark:bg-indigo-950/60 dark:text-indigo-300 dark:border-indigo-800',
        softBg: 'bg-indigo-50/40 dark:bg-indigo-950/20',
        dot: 'bg-indigo-500',
    },
    sky: {
        bar: 'bg-sky-500',
        border: 'border-sky-200 dark:border-sky-800/80',
        badge: 'bg-sky-50 text-sky-700 border-sky-200 dark:bg-sky-950/60 dark:text-sky-300 dark:border-sky-800',
        softBg: 'bg-sky-50/40 dark:bg-sky-950/20',
        dot: 'bg-sky-500',
    },
    emerald: {
        bar: 'bg-emerald-500',
        border: 'border-emerald-200 dark:border-emerald-800/80',
        badge: 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/60 dark:text-emerald-300 dark:border-emerald-800',
        softBg: 'bg-emerald-50/40 dark:bg-emerald-950/20',
        dot: 'bg-emerald-500',
    },
    amber: {
        bar: 'bg-amber-500',
        border: 'border-amber-200 dark:border-amber-800/80',
        badge: 'bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-950/60 dark:text-amber-300 dark:border-amber-800',
        softBg: 'bg-amber-50/40 dark:bg-amber-950/20',
        dot: 'bg-amber-500',
    },
    teal: {
        bar: 'bg-teal-500',
        border: 'border-teal-200 dark:border-teal-800/80',
        badge: 'bg-teal-50 text-teal-700 border-teal-200 dark:bg-teal-950/60 dark:text-teal-300 dark:border-teal-800',
        softBg: 'bg-teal-50/40 dark:bg-teal-950/20',
        dot: 'bg-teal-500',
    },
    cyan: {
        bar: 'bg-cyan-500',
        border: 'border-cyan-200 dark:border-cyan-800/80',
        badge: 'bg-cyan-50 text-cyan-700 border-cyan-200 dark:bg-cyan-950/60 dark:text-cyan-300 dark:border-cyan-800',
        softBg: 'bg-cyan-50/40 dark:bg-cyan-950/20',
        dot: 'bg-cyan-500',
    },
    orange: {
        bar: 'bg-orange-500',
        border: 'border-orange-200 dark:border-orange-800/80',
        badge: 'bg-orange-50 text-orange-700 border-orange-200 dark:bg-orange-950/60 dark:text-orange-300 dark:border-orange-800',
        softBg: 'bg-orange-50/40 dark:bg-orange-950/20',
        dot: 'bg-orange-500',
    },
    pink: {
        bar: 'bg-pink-500',
        border: 'border-pink-200 dark:border-pink-800/80',
        badge: 'bg-pink-50 text-pink-700 border-pink-200 dark:bg-pink-950/60 dark:text-pink-300 dark:border-pink-800',
        softBg: 'bg-pink-50/40 dark:bg-pink-950/20',
        dot: 'bg-pink-500',
    },
    slate: {
        bar: 'bg-slate-500',
        border: 'border-slate-200 dark:border-slate-700',
        badge: 'bg-slate-100 text-slate-700 border-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700',
        softBg: 'bg-slate-50/40 dark:bg-slate-800/20',
        dot: 'bg-slate-500',
    },
};

const AccessHierarchyView: React.FC<AccessHierarchyViewProps> = ({
    users,
    roles,
    orgNodes,
    onEditUser,
    onResetPassword,
    onEditRole,
    onFilterByRole,
    onSyncWithOrgChart,
    onRebuildFromRoles,
    isSyncing,
    onNavigateToOrgChart,
}) => {
    const [treeMode, setTreeMode] = useState<'ROLES' | 'ORG_USERS'>('ORG_USERS');
    const [zoom, setZoom] = useState<number>(0.95);
    const [collapsedRoleIds, setCollapsedRoleIds] = useState<Set<string>>(new Set());
    const [collapsedNodeIds, setCollapsedNodeIds] = useState<Set<string>>(new Set());

    const staffById = useMemo(() => {
        const m = new Map<string, StaffUser>();
        users.forEach((u) => m.set(String(u.id), u));
        return m;
    }, [users]);

    const staffByUsername = useMemo(() => {
        const m = new Map<string, StaffUser>();
        users.forEach((u) => {
            if (u.username) m.set(u.username.trim().toLowerCase(), u);
        });
        return m;
    }, [users]);

    const usersByRoleId = useMemo(() => {
        const m = new Map<string, StaffUser[]>();
        users.forEach((u) => {
            const resolved = resolveUserRole(
                u.username,
                u.role,
                u.permission_level,
                { roleId: u.roleId, roleTitle: u.roleTitle, level: u.userLevel },
                roles
            );
            const key = normalizeRoleId(resolved.roleId) || resolved.roleId;
            const list = m.get(key) || [];
            list.push(u);
            m.set(key, list);
        });
        return m;
    }, [users, roles]);

    const roleTree = useMemo(() => buildRoleHierarchyTree(roles), [roles]);

    const orgTree = useMemo(() => {
        const ids = new Set(orgNodes.map((n) => n.id));
        const childrenByParent = new Map<string | null, OrgChartNode[]>();
        orgNodes.forEach((n) => {
            const pKey = n.parentId && n.parentId !== n.id && ids.has(n.parentId) ? n.parentId : null;
            const list = childrenByParent.get(pKey) || [];
            list.push(n);
            childrenByParent.set(pKey, list);
        });
        childrenByParent.forEach((list) => {
            list.sort((a, b) => b.level - a.level || a.positionTitle.localeCompare(b.positionTitle, 'fa'));
        });
        return {
            roots: childrenByParent.get(null) || [],
            childrenByParent,
        };
    }, [orgNodes]);

    const findLinkedStaff = (node: OrgChartNode): StaffUser | undefined => {
        if (node.staffUserId !== undefined && node.staffUserId !== null) {
            const byId = staffById.get(String(node.staffUserId));
            if (byId) return byId;
        }
        if (node.username) {
            return staffByUsername.get(node.username.trim().toLowerCase());
        }
        return undefined;
    };

    const syncStats = useMemo(() => {
        const linkedUsernames = new Set<string>();
        let outOfSyncCount = 0;
        let vacantCount = 0;
        orgNodes.forEach((node) => {
            const staff = findLinkedStaff(node);
            if (staff) {
                if (staff.username) linkedUsernames.add(staff.username.trim().toLowerCase());
                if (isOrgNodeOutOfSync(node, staff, roles)) outOfSyncCount++;
            } else if (!node.username) {
                vacantCount++;
            }
        });
        const unlinkedUsers = users.filter(
            (u) => u.username && !linkedUsernames.has(u.username.trim().toLowerCase())
        );
        return {
            linkedCount: linkedUsernames.size,
            unlinkedUsers,
            outOfSyncCount,
            vacantCount,
        };
    }, [orgNodes, users, roles, staffById, staffByUsername]);

    const toggleRoleCollapse = (id: string) => {
        setCollapsedRoleIds((prev) => {
            const next = new Set(prev);
            if (next.has(id)) next.delete(id);
            else next.add(id);
            return next;
        });
    };

    const toggleNodeCollapse = (id: string) => {
        setCollapsedNodeIds((prev) => {
            const next = new Set(prev);
            if (next.has(id)) next.delete(id);
            else next.add(id);
            return next;
        });
    };

    const renderRoleBranch = (role: UserRoleDefinition) => {
        const children = roleTree.childrenByParent.get(role.id) || [];
        const isCollapsed = collapsedRoleIds.has(role.id);
        const style = COLOR_STYLES[role.color] || COLOR_STYLES.slate;
        const roleUsers = usersByRoleId.get(role.id) || [];

        return (
            <div key={role.id} className="flex flex-col items-center">
                <div className={`w-64 rounded-2xl bg-white dark:bg-slate-850 border-2 shadow-sm hover:shadow-lg transition-all overflow-hidden ${style.border}`}>
                    <div className={`h-1.5 w-full ${style.bar}`} />
                    <div className="p-3.5 space-y-2.5 text-right">
                        <div className="flex items-center justify-between gap-1.5">
                            <span className={`text-[10px] font-black px-2 py-0.5 rounded-md border ${style.badge}`}>
                                سطح {role.level}
                            </span>
                            {role.department && (
                                <span className="text-[10px] text-slate-500 dark:text-slate-400 flex items-center gap-1 truncate max-w-[140px]">
                                    <Building2 className="w-3 h-3 shrink-0" />
                                    <span className="truncate">{role.department}</span>
                                </span>
                            )}
                        </div>

                        <div>
                            <h4 className="text-sm font-black text-slate-800 dark:text-white leading-snug">
                                {role.name}
                            </h4>
                            <p className="text-[10px] font-mono text-slate-400 mt-0.5" dir="ltr">
                                {role.code}
                            </p>
                        </div>

                        <div className={`rounded-xl p-2.5 border border-slate-100 dark:border-slate-800 ${style.softBg} space-y-1.5`}>
                            <div className="flex items-center justify-between text-[11px]">
                                <span className="text-slate-600 dark:text-slate-300 font-bold flex items-center gap-1">
                                    <Users className="w-3.5 h-3.5" />
                                    اعضای دارای نقش:
                                </span>
                                <span className="font-black text-slate-800 dark:text-white">
                                    {roleUsers.length.toLocaleString('fa-IR')} نفر
                                </span>
                            </div>
                            {roleUsers.length > 0 ? (
                                <div className="flex flex-wrap gap-1">
                                    {roleUsers.slice(0, 3).map((u) => (
                                        <span
                                            key={u.id}
                                            className="text-[10px] font-bold bg-white/90 dark:bg-slate-800 text-slate-700 dark:text-slate-200 px-1.5 py-0.5 rounded-md border border-slate-200/70 dark:border-slate-700 truncate max-w-[110px]"
                                            title={`${u.fullName || u.username} (@${u.username})`}
                                        >
                                            {u.fullName || u.username}
                                        </span>
                                    ))}
                                    {roleUsers.length > 3 && (
                                        <span className="text-[10px] font-bold text-slate-500 px-1 py-0.5">
                                            +{(roleUsers.length - 3).toLocaleString('fa-IR')}
                                        </span>
                                    )}
                                </div>
                            ) : (
                                <p className="text-[10px] text-slate-400">هنوز کاربری منتسب نشده است</p>
                            )}
                        </div>

                        <div className="flex items-center justify-between text-[10px] text-slate-500">
                            <span>ماژول‌های مجاز:</span>
                            <span className="font-bold text-slate-700 dark:text-slate-200">
                                {role.level >= 10 ? 'کامل (۱۰۰٪)' : `${(role.permissions || []).length.toLocaleString('fa-IR')} بخش`}
                            </span>
                        </div>

                        <div className="flex items-center justify-between gap-1.5 pt-2 border-t border-slate-100 dark:border-slate-800">
                            <button
                                type="button"
                                onClick={() => onFilterByRole(role.id)}
                                className="flex-1 py-1.5 px-2 rounded-lg text-[11px] font-bold bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 transition-colors"
                            >
                                نمایش کاربران
                            </button>
                            <button
                                type="button"
                                onClick={() => onEditRole(role)}
                                className="py-1.5 px-2.5 rounded-lg text-[11px] font-bold text-indigo-600 dark:text-indigo-400 hover:bg-indigo-50 dark:hover:bg-indigo-950/40 flex items-center gap-1 transition-colors"
                            >
                                <Edit className="w-3 h-3" />
                                ویرایش
                            </button>
                        </div>
                    </div>
                </div>

                {children.length > 0 && (
                    <button
                        type="button"
                        onClick={() => toggleRoleCollapse(role.id)}
                        className="mt-1.5 z-10 inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-600 text-slate-600 dark:text-slate-300 shadow-sm hover:border-indigo-400 hover:text-indigo-600 transition-colors"
                    >
                        {isCollapsed ? (
                            <>
                                <ChevronDown className="w-3 h-3" />
                                {children.length.toLocaleString('fa-IR')} نقش زیرمجموعه
                            </>
                        ) : (
                            <>
                                <ChevronUp className="w-3 h-3" />
                                بستن
                            </>
                        )}
                    </button>
                )}

                {children.length > 0 && !isCollapsed && (
                    <div className="flex flex-col items-center">
                        <div className="w-0.5 h-5 bg-slate-300 dark:bg-slate-600" />
                        <div className="flex items-start justify-center gap-6 relative">
                            {children.map((child, idx) => {
                                const isOnly = children.length === 1;
                                const isFirst = idx === 0;
                                const isLast = idx === children.length - 1;
                                return (
                                    <div key={child.id} className="flex flex-col items-center relative pt-5">
                                        {!isOnly && (
                                            <div
                                                className={`absolute top-0 h-0.5 bg-slate-300 dark:bg-slate-600 ${
                                                    isFirst
                                                        ? 'left-0 right-1/2'
                                                        : isLast
                                                        ? 'right-0 left-1/2'
                                                        : 'left-0 right-0'
                                                }`}
                                            />
                                        )}
                                        <div className="absolute top-0 w-0.5 h-5 bg-slate-300 dark:bg-slate-600" />
                                        {renderRoleBranch(child)}
                                    </div>
                                );
                            })}
                        </div>
                    </div>
                )}
            </div>
        );
    };

    const renderOrgNodeBranch = (node: OrgChartNode) => {
        const children = orgTree.childrenByParent.get(node.id) || [];
        const isCollapsed = collapsedNodeIds.has(node.id);
        const linkedStaff = findLinkedStaff(node);
        const resolved = linkedStaff
            ? resolveUserRole(
                  linkedStaff.username,
                  linkedStaff.role,
                  linkedStaff.permission_level,
                  { roleId: linkedStaff.roleId, roleTitle: linkedStaff.roleTitle, level: linkedStaff.userLevel },
                  roles
              )
            : null;
        const effectiveColor = resolved?.color || node.color || 'slate';
        const style = COLOR_STYLES[effectiveColor] || COLOR_STYLES.slate;
        const outOfSync = linkedStaff ? isOrgNodeOutOfSync(node, linkedStaff, roles) : false;
        const presence = linkedStaff
            ? getUserPresenceStatus(linkedStaff.lastActivity || linkedStaff.last_activity)
            : null;

        return (
            <div key={node.id} className="flex flex-col items-center">
                <div
                    className={`w-64 rounded-2xl bg-white dark:bg-slate-850 border-2 shadow-sm hover:shadow-lg transition-all overflow-hidden ${
                        outOfSync ? 'border-amber-400 ring-2 ring-amber-200/70 dark:ring-amber-900/40' : style.border
                    }`}
                >
                    <div className={`h-1.5 w-full ${style.bar}`} />
                    <div className="p-3.5 space-y-2.5 text-right">
                        <div className="flex items-center justify-between gap-1.5">
                            <span className={`text-[10px] font-bold px-2 py-0.5 rounded-md border truncate max-w-[140px] ${style.badge}`}>
                                {node.department}
                            </span>
                            <span className={`text-[10px] font-black px-2 py-0.5 rounded-md border shrink-0 ${style.badge}`}>
                                سطح {resolved ? resolved.userLevel : node.level}
                            </span>
                        </div>

                        <div>
                            <h4 className="text-sm font-black text-slate-800 dark:text-white leading-snug">
                                {node.positionTitle}
                            </h4>
                            {resolved && resolved.roleTitle !== node.positionTitle && (
                                <p className="text-[10px] text-slate-500 dark:text-slate-400 mt-0.5 flex items-center gap-1 truncate">
                                    <ShieldCheck className="w-3 h-3 shrink-0 text-emerald-500" />
                                    <span className="truncate">نقش: {resolved.roleTitle}</span>
                                </p>
                            )}
                        </div>

                        {linkedStaff ? (
                            <div className={`flex items-center gap-2.5 p-2 rounded-xl border border-slate-100 dark:border-slate-700 ${style.softBg}`}>
                                <div className={`w-9 h-9 rounded-full ${style.bar} text-white flex items-center justify-center font-black text-xs shrink-0 relative`}>
                                    {(linkedStaff.fullName || linkedStaff.username).slice(0, 2)}
                                    {presence && (
                                        <span
                                            className={`absolute -bottom-0.5 -left-0.5 w-3 h-3 rounded-full border-2 border-white dark:border-slate-800 ${presence.dotClass}`}
                                            title={presence.label}
                                        />
                                    )}
                                </div>
                                <div className="min-w-0 flex-1">
                                    <div className="text-xs font-extrabold text-slate-800 dark:text-slate-100 truncate">
                                        {linkedStaff.fullName || linkedStaff.username}
                                    </div>
                                    <div className="text-[10px] font-mono text-sky-700 dark:text-sky-300 truncate" dir="ltr">
                                        @{linkedStaff.username}
                                    </div>
                                </div>
                            </div>
                        ) : node.fullName || node.username ? (
                            <div className="p-2 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs">
                                <p className="font-bold text-slate-700 dark:text-slate-200 truncate">{node.fullName || node.username}</p>
                                {node.username && <p className="text-[10px] font-mono text-slate-400" dir="ltr">@{node.username}</p>}
                            </div>
                        ) : (
                            <div className="p-2 rounded-xl border border-dashed border-amber-300 dark:border-amber-700 bg-amber-50/60 dark:bg-amber-950/20 text-[11px] font-bold text-amber-700 dark:text-amber-300 text-center">
                                جایگاه بلاتصدی
                            </div>
                        )}

                        {outOfSync && (
                            <div className="flex items-center gap-1.5 text-[10px] font-bold text-amber-700 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800 px-2 py-1 rounded-lg">
                                <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                                <span>ناهمگام با سطح دسترسی فعلی</span>
                            </div>
                        )}

                        {linkedStaff && (
                            <div className="flex items-center justify-between gap-1.5 pt-2 border-t border-slate-100 dark:border-slate-800">
                                <button
                                    type="button"
                                    onClick={() => onResetPassword(linkedStaff)}
                                    className="px-2.5 py-1 rounded-lg text-[10px] font-bold text-amber-700 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/40 hover:bg-amber-100 border border-amber-200 dark:border-amber-800 flex items-center gap-1"
                                >
                                    <KeyRound className="w-3 h-3" />
                                    رمز
                                </button>
                                <button
                                    type="button"
                                    onClick={() => onEditUser(linkedStaff)}
                                    className="flex-1 px-2.5 py-1 rounded-lg text-[11px] font-bold text-sky-700 dark:text-sky-300 bg-sky-50 dark:bg-sky-950/40 hover:bg-sky-100 border border-sky-200 dark:border-sky-800 flex items-center justify-center gap-1"
                                >
                                    <Edit className="w-3 h-3" />
                                    ویرایش دسترسی
                                </button>
                            </div>
                        )}
                    </div>
                </div>

                {children.length > 0 && (
                    <button
                        type="button"
                        onClick={() => toggleNodeCollapse(node.id)}
                        className="mt-1.5 z-10 inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-600 text-slate-600 dark:text-slate-300 shadow-sm hover:border-sky-400 hover:text-sky-600 transition-colors"
                    >
                        {isCollapsed ? (
                            <>
                                <ChevronDown className="w-3 h-3" />
                                {children.length.toLocaleString('fa-IR')} زیرمجموعه
                            </>
                        ) : (
                            <>
                                <ChevronUp className="w-3 h-3" />
                                بستن
                            </>
                        )}
                    </button>
                )}

                {children.length > 0 && !isCollapsed && (
                    <div className="flex flex-col items-center">
                        <div className="w-0.5 h-5 bg-slate-300 dark:bg-slate-600" />
                        <div className="flex items-start justify-center gap-6 relative">
                            {children.map((child, idx) => {
                                const isOnly = children.length === 1;
                                const isFirst = idx === 0;
                                const isLast = idx === children.length - 1;
                                return (
                                    <div key={child.id} className="flex flex-col items-center relative pt-5">
                                        {!isOnly && (
                                            <div
                                                className={`absolute top-0 h-0.5 bg-slate-300 dark:bg-slate-600 ${
                                                    isFirst
                                                        ? 'left-0 right-1/2'
                                                        : isLast
                                                        ? 'right-0 left-1/2'
                                                        : 'left-0 right-0'
                                                }`}
                                            />
                                        )}
                                        <div className="absolute top-0 w-0.5 h-5 bg-slate-300 dark:bg-slate-600" />
                                        {renderOrgNodeBranch(child)}
                                    </div>
                                );
                            })}
                        </div>
                    </div>
                )}
            </div>
        );
    };

    const allInSync = syncStats.outOfSyncCount === 0 && syncStats.unlinkedUsers.length === 0 && orgNodes.length > 0;

    return (
        <div className="space-y-5">
            {/* Sync Status & Actions Card */}
            <div className="bg-white dark:bg-slate-850 rounded-3xl border border-slate-200/80 dark:border-slate-800 p-5 shadow-xs space-y-4">
                <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
                    <div className="space-y-1">
                        <h3 className="text-base font-black text-slate-800 dark:text-white flex items-center gap-2">
                            <Network className="w-5 h-5 text-sky-600" />
                            سلسله‌مراتب یکپارچه دسترسی‌ها و چارت سازمانی
                        </h3>
                        <p className="text-xs text-slate-500 dark:text-slate-400">
                            ساختار درختی نقش‌ها، کاربران، مدیران مستقیم و همگام‌سازی زنده بین «مدیریت دسترسی» و «چارت سازمانی»
                        </p>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                        <button
                            type="button"
                            disabled={isSyncing}
                            onClick={onSyncWithOrgChart}
                            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-bold bg-emerald-600 hover:bg-emerald-700 text-white shadow-sm disabled:opacity-60 transition-colors"
                        >
                            <RefreshCw className={`w-3.5 h-3.5 ${isSyncing ? 'animate-spin' : ''}`} />
                            همگام‌سازی هوشمند با چارت
                        </button>
                        <button
                            type="button"
                            disabled={isSyncing}
                            onClick={onRebuildFromRoles}
                            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-bold bg-indigo-50 dark:bg-indigo-950/50 text-indigo-700 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-800 hover:bg-indigo-100 disabled:opacity-60 transition-colors"
                        >
                            <Sparkles className="w-3.5 h-3.5" />
                            چیدمان مجدد از سطوح دسترسی
                        </button>
                        {onNavigateToOrgChart && (
                            <button
                                type="button"
                                onClick={onNavigateToOrgChart}
                                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-bold bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 transition-colors"
                            >
                                <ExternalLink className="w-3.5 h-3.5 text-sky-600" />
                                باز کردن طراح چارت
                            </button>
                        )}
                    </div>
                </div>

                {/* KPI Pills + Mode Toggle */}
                <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 pt-3 border-t border-slate-100 dark:border-slate-800">
                    <div className="flex flex-wrap items-center gap-2 text-xs">
                        <span className="px-3 py-1.5 rounded-xl bg-emerald-50 dark:bg-emerald-950/30 text-emerald-700 dark:text-emerald-300 font-bold border border-emerald-200/70 dark:border-emerald-800">
                            متصل در چارت: {syncStats.linkedCount.toLocaleString('fa-IR')} / {users.length.toLocaleString('fa-IR')}
                        </span>
                        {syncStats.outOfSyncCount > 0 ? (
                            <span className="px-3 py-1.5 rounded-xl bg-amber-50 dark:bg-amber-950/30 text-amber-700 dark:text-amber-300 font-bold border border-amber-200 dark:border-amber-800 flex items-center gap-1">
                                <AlertTriangle className="w-3.5 h-3.5" />
                                ناهمگام: {syncStats.outOfSyncCount.toLocaleString('fa-IR')} مورد
                            </span>
                        ) : allInSync ? (
                            <span className="px-3 py-1.5 rounded-xl bg-sky-50 dark:bg-sky-950/30 text-sky-700 dark:text-sky-300 font-bold border border-sky-200 dark:border-sky-800 flex items-center gap-1">
                                <CheckCircle2 className="w-3.5 h-3.5" />
                                کاملاً همگام با چارت
                            </span>
                        ) : null}
                        {syncStats.unlinkedUsers.length > 0 && (
                            <span className="px-3 py-1.5 rounded-xl bg-rose-50 dark:bg-rose-950/30 text-rose-700 dark:text-rose-300 font-bold border border-rose-200 dark:border-rose-800">
                                خارج از چارت: {syncStats.unlinkedUsers.length.toLocaleString('fa-IR')} کاربر
                            </span>
                        )}
                    </div>

                    <div className="inline-flex bg-slate-100 dark:bg-slate-800 p-1 rounded-xl border border-slate-200 dark:border-slate-700">
                        <button
                            type="button"
                            onClick={() => setTreeMode('ORG_USERS')}
                            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold transition-colors ${
                                treeMode === 'ORG_USERS'
                                    ? 'bg-white dark:bg-slate-700 text-sky-600 dark:text-sky-300 shadow-xs'
                                    : 'text-slate-500 hover:text-slate-700'
                            }`}
                        >
                            <GitBranch className="w-3.5 h-3.5" />
                            سلسله‌مراتب کاربران (چارت)
                        </button>
                        <button
                            type="button"
                            onClick={() => setTreeMode('ROLES')}
                            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold transition-colors ${
                                treeMode === 'ROLES'
                                    ? 'bg-white dark:bg-slate-700 text-indigo-600 dark:text-indigo-300 shadow-xs'
                                    : 'text-slate-500 hover:text-slate-700'
                            }`}
                        >
                            <Layers className="w-3.5 h-3.5" />
                            سلسله‌مراتب نقش‌ها ({roles.length.toLocaleString('fa-IR')})
                        </button>
                    </div>
                </div>
            </div>

            {/* Graphical Tree Canvas */}
            <div className="bg-slate-50 dark:bg-slate-900/60 rounded-3xl border border-slate-200 dark:border-slate-700 overflow-hidden shadow-inner">
                <div className="bg-white/90 dark:bg-slate-800/90 backdrop-blur border-b border-slate-200 dark:border-slate-700 px-4 py-2.5 flex flex-wrap items-center justify-between gap-2">
                    <span className="text-[11px] text-slate-500 dark:text-slate-400 font-medium">
                        {treeMode === 'ORG_USERS'
                            ? 'نمایش درختی سمت‌های چارت سازمانی همراه با سطح دسترسی، وضعیت آنلاین و هشدار عدم همگامی'
                            : 'نمایش سلسله‌مراتب رسمی ۱۰ نقش سیستمی و نقش‌های سفارشی همراه با تعداد کاربران هر سطح'}
                    </span>
                    <div className="flex items-center gap-1.5">
                        <button
                            type="button"
                            onClick={() => setZoom((z) => Math.max(0.55, Number((z - 0.1).toFixed(2))))}
                            className="p-1.5 rounded-lg bg-slate-100 dark:bg-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-200"
                            title="کوچک‌نمایی"
                        >
                            <ZoomOut className="w-4 h-4" />
                        </button>
                        <span className="text-xs font-bold text-slate-700 dark:text-slate-200 min-w-[46px] text-center">
                            {Math.round(zoom * 100).toLocaleString('fa-IR')}٪
                        </span>
                        <button
                            type="button"
                            onClick={() => setZoom((z) => Math.min(1.25, Number((z + 0.1).toFixed(2))))}
                            className="p-1.5 rounded-lg bg-slate-100 dark:bg-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-200"
                            title="بزرگ‌نمایی"
                        >
                            <ZoomIn className="w-4 h-4" />
                        </button>
                        <button
                            type="button"
                            onClick={() => {
                                setZoom(0.95);
                                setCollapsedRoleIds(new Set());
                                setCollapsedNodeIds(new Set());
                            }}
                            className="p-1.5 rounded-lg bg-slate-100 dark:bg-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-200"
                            title="بازنشانی نما"
                        >
                            <RotateCcw className="w-4 h-4" />
                        </button>
                    </div>
                </div>

                <div
                    className="overflow-auto p-8 min-h-[480px]"
                    style={{
                        backgroundImage: 'radial-gradient(circle, rgba(148,163,184,0.22) 1px, transparent 1px)',
                        backgroundSize: '20px 20px',
                    }}
                >
                    {treeMode === 'ROLES' ? (
                        <div
                            className="inline-flex min-w-full justify-center gap-10 origin-top transition-transform duration-150"
                            style={{ transform: `scale(${zoom})` }}
                        >
                            {roleTree.roots.map((r) => renderRoleBranch(r))}
                        </div>
                    ) : orgTree.roots.length === 0 ? (
                        <div className="flex flex-col items-center justify-center py-16 text-center space-y-3">
                            <Network className="w-12 h-12 text-slate-300" />
                            <p className="text-sm font-bold text-slate-600 dark:text-slate-300">
                                هنوز ساختاری در چارت سازمانی ایجاد نشده است.
                            </p>
                            <button
                                type="button"
                                onClick={onRebuildFromRoles}
                                className="px-4 py-2 rounded-xl bg-sky-600 hover:bg-sky-700 text-white text-xs font-bold flex items-center gap-1.5"
                            >
                                <Sparkles className="w-4 h-4" />
                                ساخت خودکار سلسله‌مراتب از کاربران و سطوح دسترسی
                            </button>
                        </div>
                    ) : (
                        <div
                            className="inline-flex min-w-full justify-center gap-10 origin-top transition-transform duration-150"
                            style={{ transform: `scale(${zoom})` }}
                        >
                            {orgTree.roots.map((root) => renderOrgNodeBranch(root))}
                        </div>
                    )}
                </div>
            </div>

            {/* Unlinked Users Strip */}
            {syncStats.unlinkedUsers.length > 0 && (
                <div className="bg-amber-50/70 dark:bg-amber-950/20 rounded-3xl border border-amber-200 dark:border-amber-800/70 p-5 space-y-3">
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                        <div className="flex items-center gap-2 text-amber-800 dark:text-amber-300">
                            <AlertTriangle className="w-5 h-5 shrink-0" />
                            <div>
                                <h4 className="font-black text-sm">
                                    {syncStats.unlinkedUsers.length.toLocaleString('fa-IR')} کاربر هنوز به چارت سازمانی متصل نشده‌اند
                                </h4>
                                <p className="text-[11px] opacity-80">
                                    با زدن دکمه «همگام‌سازی هوشمند با چارت» همه این کاربران بر اساس نقش دسترسی خود در جایگاه مناسب سلسله‌مراتب قرار می‌گیرند.
                                </p>
                            </div>
                        </div>
                        <button
                            type="button"
                            disabled={isSyncing}
                            onClick={onSyncWithOrgChart}
                            className="px-3.5 py-2 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-xs font-bold shrink-0"
                        >
                            اتصال خودکار همه به چارت
                        </button>
                    </div>
                    <div className="flex flex-wrap gap-2">
                        {syncStats.unlinkedUsers.map((u) => {
                            const resolved = resolveUserRole(
                                u.username,
                                u.role,
                                u.permission_level,
                                { roleId: u.roleId, roleTitle: u.roleTitle, level: u.userLevel },
                                roles
                            );
                            return (
                                <button
                                    key={u.id}
                                    type="button"
                                    onClick={() => onEditUser(u)}
                                    className="inline-flex items-center gap-2 px-3 py-1.5 rounded-xl bg-white dark:bg-slate-800 border border-amber-200 dark:border-amber-800 text-xs hover:border-amber-400 transition-colors"
                                >
                                    <span className="font-bold text-slate-800 dark:text-white">{u.fullName || u.username}</span>
                                    <span className="font-mono text-[10px] text-slate-400" dir="ltr">@{u.username}</span>
                                    <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-700 text-slate-600 dark:text-slate-300">
                                        {resolved.roleTitle}
                                    </span>
                                </button>
                            );
                        })}
                    </div>
                </div>
            )}
        </div>
    );
};

export default AccessHierarchyView;
