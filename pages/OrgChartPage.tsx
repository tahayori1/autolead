import React, { useState, useEffect, useMemo, useCallback } from 'react';
import { getCustomRolesFromApi, getStaffUsers } from '../services/api';
import type { ActivityLogEntry, MyProfile, OrgChartNode, OrgEmploymentType, StaffUser, UserRoleDefinition } from '../types';
import { DEFAULT_SYSTEM_ROLES, mergeRoles } from '../utils/roleDefinitions';
import {
    ACCESS_CONTROL_UPDATED_EVENT,
    ACTIVITY_DATA_UPDATED_EVENT,
    IRAN_STANDARD_WEEKLY_HOURS,
    ORG_CHART_UPDATED_EVENT,
    ORG_DEPARTMENTS,
    buildStarterOrgChartFromStaff,
    getIranWeekDays,
    getPresetsForDepartment,
    getTodayJalali,
    isOrgNodeOutOfSync,
    loadActivityLogs,
    loadOrgNodes,
    resolveStaffRoleInfo,
    saveAllOrgNodes,
    syncOrgChartWithStaffAndRoles,
    wouldCreateOrgCycle,
} from '../utils/orgAndActivityStore';
import Spinner from '../components/Spinner';
import Toast from '../components/Toast';
import {
    Network,
    Plus,
    Users,
    UserPlus,
    Search,
    ZoomIn,
    ZoomOut,
    RotateCcw,
    Sparkles,
    Edit3,
    Trash2,
    ChevronDown,
    ChevronUp,
    Building2,
    AtSign,
    Shield,
    Clock,
    Download,
    Check,
    X,
    LayoutGrid,
    Table as TableIcon,
    GitBranch,
    GripVertical,
    ArrowUpRight,
    Briefcase,
    RefreshCw,
    AlertTriangle,
} from 'lucide-react';

interface OrgChartPageProps {
    loggedInUser: MyProfile | null;
    onNavigateToActivity?: () => void;
    onNavigateToAccessControl?: () => void;
}

const COLOR_STYLES: Record<string, { bar: string; border: string; badge: string; softBg: string }> = {
    rose: {
        bar: 'bg-rose-500',
        border: 'border-rose-200 dark:border-rose-800/80',
        badge: 'bg-rose-50 text-rose-700 border-rose-200 dark:bg-rose-950/50 dark:text-rose-300 dark:border-rose-800',
        softBg: 'bg-rose-50/40 dark:bg-rose-950/20',
    },
    sky: {
        bar: 'bg-sky-500',
        border: 'border-sky-200 dark:border-sky-800/80',
        badge: 'bg-sky-50 text-sky-700 border-sky-200 dark:bg-sky-950/50 dark:text-sky-300 dark:border-sky-800',
        softBg: 'bg-sky-50/40 dark:bg-sky-950/20',
    },
    purple: {
        bar: 'bg-purple-500',
        border: 'border-purple-200 dark:border-purple-800/80',
        badge: 'bg-purple-50 text-purple-700 border-purple-200 dark:bg-purple-950/50 dark:text-purple-300 dark:border-purple-800',
        softBg: 'bg-purple-50/40 dark:bg-purple-950/20',
    },
    indigo: {
        bar: 'bg-indigo-500',
        border: 'border-indigo-200 dark:border-indigo-800/80',
        badge: 'bg-indigo-50 text-indigo-700 border-indigo-200 dark:bg-indigo-950/50 dark:text-indigo-300 dark:border-indigo-800',
        softBg: 'bg-indigo-50/40 dark:bg-indigo-950/20',
    },
    emerald: {
        bar: 'bg-emerald-500',
        border: 'border-emerald-200 dark:border-emerald-800/80',
        badge: 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/50 dark:text-emerald-300 dark:border-emerald-800',
        softBg: 'bg-emerald-50/40 dark:bg-emerald-950/20',
    },
    amber: {
        bar: 'bg-amber-500',
        border: 'border-amber-200 dark:border-amber-800/80',
        badge: 'bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-950/50 dark:text-amber-300 dark:border-amber-800',
        softBg: 'bg-amber-50/40 dark:bg-amber-950/20',
    },
    teal: {
        bar: 'bg-teal-500',
        border: 'border-teal-200 dark:border-teal-800/80',
        badge: 'bg-teal-50 text-teal-700 border-teal-200 dark:bg-teal-950/50 dark:text-teal-300 dark:border-teal-800',
        softBg: 'bg-teal-50/40 dark:bg-teal-950/20',
    },
    cyan: {
        bar: 'bg-cyan-500',
        border: 'border-cyan-200 dark:border-cyan-800/80',
        badge: 'bg-cyan-50 text-cyan-700 border-cyan-200 dark:bg-cyan-950/50 dark:text-cyan-300 dark:border-cyan-800',
        softBg: 'bg-cyan-50/40 dark:bg-cyan-950/20',
    },
    orange: {
        bar: 'bg-orange-500',
        border: 'border-orange-200 dark:border-orange-800/80',
        badge: 'bg-orange-50 text-orange-700 border-orange-200 dark:bg-orange-950/50 dark:text-orange-300 dark:border-orange-800',
        softBg: 'bg-orange-50/40 dark:bg-orange-950/20',
    },
    pink: {
        bar: 'bg-pink-500',
        border: 'border-pink-200 dark:border-pink-800/80',
        badge: 'bg-pink-50 text-pink-700 border-pink-200 dark:bg-pink-950/50 dark:text-pink-300 dark:border-pink-800',
        softBg: 'bg-pink-50/40 dark:bg-pink-950/20',
    },
    slate: {
        bar: 'bg-slate-500',
        border: 'border-slate-200 dark:border-slate-700',
        badge: 'bg-slate-100 text-slate-700 border-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700',
        softBg: 'bg-slate-50/40 dark:bg-slate-800/20',
    },
};

const EMPLOYMENT_LABELS: Record<OrgEmploymentType, string> = {
    FULL_TIME: 'تمام‌وقت (۴۴ ساعت/هفته)',
    PART_TIME: 'پاره‌وقت',
    CONTRACT: 'پروژه‌ای / قراردادی',
    INTERN: 'کارآموز',
};

const OrgChartPage: React.FC<OrgChartPageProps> = ({ loggedInUser, onNavigateToActivity, onNavigateToAccessControl }) => {
    const [nodes, setNodes] = useState<OrgChartNode[]>([]);
    const [staffUsers, setStaffUsers] = useState<StaffUser[]>([]);
    const [roles, setRoles] = useState<UserRoleDefinition[]>(DEFAULT_SYSTEM_ROLES);
    const [activityLogs, setActivityLogs] = useState<ActivityLogEntry[]>([]);
    const [loading, setLoading] = useState<boolean>(true);
    const [isSyncing, setIsSyncing] = useState<boolean>(false);

    const [viewMode, setViewMode] = useState<'tree' | 'departments' | 'table'>('tree');
    const [zoom, setZoom] = useState<number>(1);
    const [searchQuery, setSearchQuery] = useState<string>('');
    const [departmentFilter, setDepartmentFilter] = useState<string>('ALL');
    const [collapsedIds, setCollapsedIds] = useState<Set<string>>(new Set());
    const [showStaffDrawer, setShowStaffDrawer] = useState<boolean>(true);

    // Drag-and-drop state
    const [draggedNodeId, setDraggedNodeId] = useState<string | null>(null);
    const [draggedStaffId, setDraggedStaffId] = useState<string | null>(null);
    const [dropTargetNodeId, setDropTargetNodeId] = useState<string | null>(null);

    // Node Editor Modal
    const [isEditorOpen, setIsEditorOpen] = useState<boolean>(false);
    const [editingNode, setEditingNode] = useState<OrgChartNode | null>(null);
    const [formParentId, setFormParentId] = useState<string>('');
    const [formPositionTitle, setFormPositionTitle] = useState<string>('');
    const [formPositionCode, setFormPositionCode] = useState<string>('');
    const [formDepartment, setFormDepartment] = useState<string>(ORG_DEPARTMENTS[1].name);
    const [formColor, setFormColor] = useState<string>('sky');
    const [formLevel, setFormLevel] = useState<number>(4);
    const [formStaffId, setFormStaffId] = useState<string>('');
    const [formEmploymentType, setFormEmploymentType] = useState<OrgEmploymentType>('FULL_TIME');
    const [formWeeklyCapacity, setFormWeeklyCapacity] = useState<number>(IRAN_STANDARD_WEEKLY_HOURS);
    const [formPresetsText, setFormPresetsText] = useState<string>('');
    const [formNotes, setFormNotes] = useState<string>('');
    const [staffPickerSearch, setStaffPickerSearch] = useState<string>('');

    const [toast, setToast] = useState<{ message: string; type: 'success' | 'error' } | null>(null);

    const showToast = (message: string, type: 'success' | 'error') => {
        setToast({ message, type });
        setTimeout(() => setToast(null), 3200);
    };

    const loadAllData = useCallback(async () => {
        setLoading(true);
        try {
            const [savedNodes, fetchedStaff, logs, customRoles] = await Promise.all([
                loadOrgNodes(),
                getStaffUsers().catch(() => [] as StaffUser[]),
                loadActivityLogs().catch(() => [] as ActivityLogEntry[]),
                getCustomRolesFromApi().catch(() => [] as UserRoleDefinition[]),
            ]);
            const mergedRoles = mergeRoles(customRoles);
            setRoles(mergedRoles);
            setStaffUsers(fetchedStaff);
            setActivityLogs(logs);

            if (savedNodes.length === 0 && fetchedStaff.length > 0) {
                const starter = buildStarterOrgChartFromStaff(fetchedStaff, mergedRoles);
                await saveAllOrgNodes(starter);
                setNodes(starter);
            } else {
                setNodes(savedNodes);
            }
        } finally {
            setLoading(false);
        }
    }, []);

    useEffect(() => {
        loadAllData();
        const onOrgUpdated = () => {
            loadOrgNodes().then(setNodes);
        };
        const onActivityUpdated = () => {
            loadActivityLogs().then(setActivityLogs);
        };
        const onAccessUpdated = () => {
            Promise.all([
                getStaffUsers().catch(() => [] as StaffUser[]),
                getCustomRolesFromApi().catch(() => [] as UserRoleDefinition[]),
                loadOrgNodes(),
            ]).then(([fetchedStaff, customRoles, savedNodes]) => {
                if (fetchedStaff.length > 0) setStaffUsers(fetchedStaff);
                setRoles(mergeRoles(customRoles));
                setNodes(savedNodes);
            });
        };
        window.addEventListener(ORG_CHART_UPDATED_EVENT, onOrgUpdated);
        window.addEventListener(ACTIVITY_DATA_UPDATED_EVENT, onActivityUpdated);
        window.addEventListener(ACCESS_CONTROL_UPDATED_EVENT, onAccessUpdated);
        return () => {
            window.removeEventListener(ORG_CHART_UPDATED_EVENT, onOrgUpdated);
            window.removeEventListener(ACTIVITY_DATA_UPDATED_EVENT, onActivityUpdated);
            window.removeEventListener(ACCESS_CONTROL_UPDATED_EVENT, onAccessUpdated);
        };
    }, [loadAllData]);

    // Current Iran week dates for showing live logged hours per person on org nodes
    const currentWeekDateSet = useMemo(() => {
        const days = getIranWeekDays(getTodayJalali());
        return new Set(days.map((d) => d.dateJalali));
    }, []);

    const weeklyMinutesByUsername = useMemo(() => {
        const map: Record<string, number> = {};
        activityLogs.forEach((log) => {
            if (!log.username || !currentWeekDateSet.has(log.dateJalali)) return;
            const key = log.username.toLowerCase();
            map[key] = (map[key] || 0) + (log.durationMinutes || 0);
        });
        return map;
    }, [activityLogs, currentWeekDateSet]);

    const assignedUsernameSet = useMemo(() => {
        const set = new Set<string>();
        nodes.forEach((n) => {
            if (n.username) set.add(n.username.toLowerCase());
        });
        return set;
    }, [nodes]);

    const staffById = useMemo(() => new Map(staffUsers.map((s) => [String(s.id), s])), [staffUsers]);
    const staffByUsername = useMemo(() => {
        const m = new Map<string, StaffUser>();
        staffUsers.forEach((s) => {
            if (s.username) m.set(s.username.trim().toLowerCase(), s);
        });
        return m;
    }, [staffUsers]);

    const getLinkedStaff = useCallback(
        (n: OrgChartNode): StaffUser | undefined => {
            if (n.staffUserId !== undefined && n.staffUserId !== null) {
                const found = staffById.get(String(n.staffUserId));
                if (found) return found;
            }
            if (n.username) return staffByUsername.get(n.username.trim().toLowerCase());
            return undefined;
        },
        [staffById, staffByUsername]
    );

    const outOfSyncCount = useMemo(() => {
        return nodes.filter((n) => {
            const st = getLinkedStaff(n);
            return st ? isOrgNodeOutOfSync(n, st, roles) : false;
        }).length;
    }, [nodes, getLinkedStaff, roles]);

    const staffUsersFilteredForTray = useMemo(() => {
        const q = searchQuery.trim().toLowerCase();
        return staffUsers.filter((s) => {
            const fullName = (s.fullName || s.full_name || '').toLowerCase();
            const username = (s.username || '').toLowerCase();
            const roleTitle = (s.roleTitle || resolveStaffRoleInfo(s, roles).roleTitle || '').toLowerCase();
            return !q || fullName.includes(q) || username.includes(q) || roleTitle.includes(q);
        });
    }, [staffUsers, searchQuery, roles]);

    const unassignedStaffCount = useMemo(() => {
        return staffUsers.filter((s) => !assignedUsernameSet.has((s.username || '').toLowerCase())).length;
    }, [staffUsers, assignedUsernameSet]);

    const childrenByParentId = useMemo(() => {
        const map = new Map<string | null, OrgChartNode[]>();
        nodes.forEach((node) => {
            const pKey = node.parentId && nodes.some((x) => x.id === node.parentId) ? node.parentId : null;
            const list = map.get(pKey) || [];
            list.push(node);
            map.set(pKey, list);
        });
        map.forEach((list) => list.sort((a, b) => b.level - a.level || a.positionTitle.localeCompare(b.positionTitle, 'fa')));
        return map;
    }, [nodes]);

    const matchesSearchOrFilter = useCallback(
        (n: OrgChartNode): boolean => {
            const deptOk = departmentFilter === 'ALL' || n.department === departmentFilter;
            const q = searchQuery.trim().toLowerCase();
            if (!q) return deptOk;
            const hit =
                n.positionTitle.toLowerCase().includes(q) ||
                (n.positionCode || '').toLowerCase().includes(q) ||
                (n.fullName || '').toLowerCase().includes(q) ||
                (n.username || '').toLowerCase().includes(q) ||
                (n.department || '').toLowerCase().includes(q) ||
                (n.roleTitle || '').toLowerCase().includes(q);
            return deptOk && hit;
        },
        [departmentFilter, searchQuery]
    );

    const openCreateModal = (parentNode?: OrgChartNode | null) => {
        const dept = parentNode?.department || ORG_DEPARTMENTS[1].name;
        const deptMeta = ORG_DEPARTMENTS.find((d) => d.name === dept) || ORG_DEPARTMENTS[1];
        const nextNum = nodes.length + 1;

        setEditingNode(null);
        setFormParentId(parentNode ? parentNode.id : nodes[0]?.id || '');
        setFormPositionTitle('');
        setFormPositionCode(`ORG-${String(nextNum).padStart(3, '0')}`);
        setFormDepartment(dept);
        setFormColor(deptMeta.color);
        setFormLevel(parentNode ? Math.max(1, parentNode.level - 2) : 6);
        setFormStaffId('');
        setFormEmploymentType('FULL_TIME');
        setFormWeeklyCapacity(IRAN_STANDARD_WEEKLY_HOURS);
        setFormPresetsText(deptMeta.defaultPresets.join('، '));
        setFormNotes('');
        setStaffPickerSearch('');
        setIsEditorOpen(true);
    };

    const openEditModal = (node: OrgChartNode) => {
        setEditingNode(node);
        setFormParentId(node.parentId || '');
        setFormPositionTitle(node.positionTitle);
        setFormPositionCode(node.positionCode || '');
        setFormDepartment(node.department);
        setFormColor(node.color || 'sky');
        setFormLevel(node.level);
        setFormStaffId(node.staffUserId ? String(node.staffUserId) : '');
        setFormEmploymentType(node.employmentType || 'FULL_TIME');
        setFormWeeklyCapacity(node.weeklyCapacityHours || IRAN_STANDARD_WEEKLY_HOURS);
        setFormPresetsText((node.quickTaskPresets || []).join('، '));
        setFormNotes(node.notes || '');
        setStaffPickerSearch('');
        setIsEditorOpen(true);
    };

    const handleSelectStaffInModal = (staffIdStr: string) => {
        setFormStaffId(staffIdStr);
        if (!staffIdStr) return;
        const staff = staffUsers.find((s) => String(s.id) === staffIdStr);
        if (!staff) return;
        const roleInfo = resolveStaffRoleInfo(staff, roles);
        if (!formPositionTitle.trim()) {
            setFormPositionTitle(roleInfo.roleTitle || staff.roleTitle || '');
        }
        setFormLevel(staff.userLevel ?? roleInfo.userLevel ?? formLevel);
        if (roleInfo.color) setFormColor(roleInfo.color);
        if (roleInfo.department) setFormDepartment(roleInfo.department);
    };

    const handleSaveNode = async (e: React.FormEvent) => {
        e.preventDefault();
        if (!formPositionTitle.trim()) {
            showToast('عنوان سمت سازمانی الزامی است', 'error');
            return;
        }
        const candidateParent = formParentId || null;
        if (editingNode && wouldCreateOrgCycle(nodes, editingNode.id, candidateParent)) {
            showToast('امکان انتخاب زیرمجموعه به‌عنوان مدیر مستقیم وجود ندارد', 'error');
            return;
        }

        const linkedStaff = formStaffId ? staffUsers.find((s) => String(s.id) === formStaffId) : undefined;
        const roleInfo = linkedStaff ? resolveStaffRoleInfo(linkedStaff, roles) : null;
        const presets = formPresetsText
            .split(/[،,\n]+/)
            .map((s) => s.trim())
            .filter(Boolean);
        const now = new Date().toISOString();

        const payload: OrgChartNode = {
            id: editingNode ? editingNode.id : `org_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
            parentId: candidateParent,
            positionTitle: formPositionTitle.trim(),
            positionCode: formPositionCode.trim() || undefined,
            department: formDepartment,
            level: Number(formLevel) || 4,
            staffUserId: linkedStaff ? linkedStaff.id : null,
            username: linkedStaff ? linkedStaff.username : undefined,
            fullName: linkedStaff ? (linkedStaff.fullName || linkedStaff.full_name || linkedStaff.username).trim() : undefined,
            roleTitle: linkedStaff ? (roleInfo?.roleTitle || linkedStaff.roleTitle) : undefined,
            roleId: roleInfo?.roleId,
            mobile: linkedStaff?.mobile || undefined,
            color: formColor,
            employmentType: formEmploymentType,
            weeklyCapacityHours: Math.max(1, Number(formWeeklyCapacity) || IRAN_STANDARD_WEEKLY_HOURS),
            quickTaskPresets: presets.length > 0 ? presets : getPresetsForDepartment(formDepartment),
            isVacant: !linkedStaff,
            notes: formNotes.trim() || undefined,
            createdAt: editingNode ? editingNode.createdAt : now,
            updatedAt: now,
        };

        const nextNodes = editingNode
            ? nodes.map((n) => (n.id === editingNode.id ? payload : n))
            : [...nodes, payload];

        await saveAllOrgNodes(nextNodes);
        setNodes(nextNodes);
        setIsEditorOpen(false);
        showToast(editingNode ? 'سمت سازمانی بروزرسانی شد' : 'سمت جدید به چارت اضافه شد', 'success');
    };

    const handleDeleteNode = async (node: OrgChartNode) => {
        // Re-attach direct children of deleted node to its parent so hierarchy never orphans silently
        const nextNodes = nodes
            .filter((n) => n.id !== node.id)
            .map((n) => (n.parentId === node.id ? { ...n, parentId: node.parentId, updatedAt: new Date().toISOString() } : n));
        await saveAllOrgNodes(nextNodes);
        setNodes(nextNodes);
        showToast('سمت حذف شد و زیرمجموعه‌ها به مدیر بالادست منتقل شدند', 'success');
    };

    const handleAutoGenerateFromStaff = async () => {
        if (staffUsers.length === 0) {
            showToast('هیچ کاربری در لیست پرسنل یافت نشد', 'error');
            return;
        }
        const generated = buildStarterOrgChartFromStaff(staffUsers, roles);
        await saveAllOrgNodes(generated);
        setNodes(generated);
        setCollapsedIds(new Set());
        showToast(`چارت مطابق ۱۰ سطح دسترسی با ${generated.length.toLocaleString('fa-IR')} سمت ساخته شد`, 'success');
    };

    const handleSyncWithAccessControl = async () => {
        if (staffUsers.length === 0) {
            showToast('هیچ کاربری برای همگام‌سازی یافت نشد', 'error');
            return;
        }
        setIsSyncing(true);
        try {
            const result = syncOrgChartWithStaffAndRoles(nodes, staffUsers, roles);
            await saveAllOrgNodes(result.nodes);
            setNodes(result.nodes);
            showToast(
                `همگام‌سازی با سطوح دسترسی انجام شد: ${result.updatedCount.toLocaleString('fa-IR')} بروزرسانی، ${result.addedCount.toLocaleString('fa-IR')} کاربر جدید`,
                'success'
            );
        } finally {
            setIsSyncing(false);
        }
    };

    // Drag-and-Drop handlers for both re-parenting nodes & assigning staff onto nodes
    const handleDropOnNode = async (targetNode: OrgChartNode) => {
        setDropTargetNodeId(null);

        // Case 1: Dropped a staff user chip onto a position box -> link person to this position
        if (draggedStaffId) {
            const staff = staffUsers.find((s) => String(s.id) === draggedStaffId);
            setDraggedStaffId(null);
            if (!staff) return;
            const roleInfo = resolveStaffRoleInfo(staff, roles);
            const nextNodes = nodes.map((n) =>
                n.id === targetNode.id
                    ? {
                          ...n,
                          staffUserId: staff.id,
                          username: staff.username,
                          fullName: (staff.fullName || staff.full_name || staff.username).trim(),
                          roleTitle: roleInfo.roleTitle,
                          roleId: roleInfo.roleId,
                          level: staff.userLevel ?? roleInfo.userLevel,
                          color: roleInfo.color || n.color,
                          mobile: staff.mobile || undefined,
                          isVacant: false,
                          updatedAt: new Date().toISOString(),
                      }
                    : n
            );
            await saveAllOrgNodes(nextNodes);
            setNodes(nextNodes);
            showToast(
                `${staff.fullName || staff.username} (@${staff.username}) با سطح ${staff.userLevel ?? roleInfo.userLevel} به سمت «${targetNode.positionTitle}» متصل شد`,
                'success'
            );
            return;
        }

        // Case 2: Dropped another OrgNode onto targetNode -> change reporting line (re-parent)
        if (draggedNodeId && draggedNodeId !== targetNode.id) {
            const sourceId = draggedNodeId;
            setDraggedNodeId(null);
            if (wouldCreateOrgCycle(nodes, sourceId, targetNode.id)) {
                showToast('جابه‌جایی مجاز نیست (حلقه در سلسله‌مراتب)', 'error');
                return;
            }
            const nextNodes = nodes.map((n) =>
                n.id === sourceId ? { ...n, parentId: targetNode.id, updatedAt: new Date().toISOString() } : n
            );
            await saveAllOrgNodes(nextNodes);
            setNodes(nextNodes);
            showToast(`گزارش‌دهی مستقیم به «${targetNode.positionTitle}» تغییر یافت`, 'success');
        }
    };

    const toggleCollapse = (nodeId: string) => {
        setCollapsedIds((prev) => {
            const next = new Set(prev);
            if (next.has(nodeId)) next.delete(nodeId);
            else next.add(nodeId);
            return next;
        });
    };

    const handleExportOrgCsv = () => {
        const headers = [
            'کد سمت',
            'عنوان سمت سازمانی',
            'دپارتمان / واحد',
            'نام و نام خانوادگی',
            'نام کاربری',
            'نقش سیستمی',
            'سطح سازمانی',
            'گزارش مستقیم به',
            'ظرفیت هفتگی (ساعت)',
            'ساعت ثبت‌شده هفته جاری',
        ];
        const byId = new Map<string, OrgChartNode>(nodes.map((n) => [n.id, n]));
        const escape = (v: any) => `"${String(v ?? '').replace(/"/g, '""')}"`;

        const rows = nodes.map((n) => {
            const parent = n.parentId ? byId.get(n.parentId) : null;
            const mins = n.username ? weeklyMinutesByUsername[n.username.toLowerCase()] || 0 : 0;
            return [
                n.positionCode || '-',
                n.positionTitle,
                n.department,
                n.fullName || 'بلاتصدی',
                n.username ? `@${n.username}` : '-',
                n.roleTitle || '-',
                n.level,
                parent ? `${parent.positionTitle}${parent.fullName ? ` (${parent.fullName})` : ''}` : 'راس سازمان',
                n.weeklyCapacityHours || IRAN_STANDARD_WEEKLY_HOURS,
                (mins / 60).toFixed(1),
            ]
                .map(escape)
                .join(',');
        });

        const csv = '\uFEFF' + [headers.map(escape).join(','), ...rows].join('\n');
        const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `org_chart_${getTodayJalali().replace(/\//g, '-')}.csv`;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        URL.revokeObjectURL(url);
    };

    // Recursive graphical tree renderer with orthogonal connectors
    const renderOrgTreeBranch = (node: OrgChartNode) => {
        const children = childrenByParentId.get(node.id) || [];
        const isCollapsed = collapsedIds.has(node.id);
        const linkedStaff = getLinkedStaff(node);
        const isOutOfSync = linkedStaff ? isOrgNodeOutOfSync(node, linkedStaff, roles) : false;
        const style = COLOR_STYLES[node.color] || COLOR_STYLES.sky;
        const isHighlighted = matchesSearchOrFilter(node);
        const isDimmed = (searchQuery.trim() !== '' || departmentFilter !== 'ALL') && !isHighlighted;
        const weekMins = node.username ? weeklyMinutesByUsername[node.username.toLowerCase()] || 0 : 0;
        const weekHours = weekMins / 60;
        const cap = node.weeklyCapacityHours || IRAN_STANDARD_WEEKLY_HOURS;
        const utilPct = Math.min(100, Math.round((weekHours / cap) * 100));

        return (
            <div key={node.id} className="flex flex-col items-center">
                {/* Node Card */}
                <div
                    draggable
                    onDragStart={(e) => {
                        e.stopPropagation();
                        setDraggedNodeId(node.id);
                        setDraggedStaffId(null);
                    }}
                    onDragEnd={() => {
                        setDraggedNodeId(null);
                        setDropTargetNodeId(null);
                    }}
                    onDragOver={(e) => {
                        e.preventDefault();
                        if (draggedNodeId !== node.id) {
                            setDropTargetNodeId(node.id);
                        }
                    }}
                    onDragLeave={() => {
                        if (dropTargetNodeId === node.id) setDropTargetNodeId(null);
                    }}
                    onDrop={(e) => {
                        e.preventDefault();
                        e.stopPropagation();
                        handleDropOnNode(node);
                    }}
                    className={`group relative w-64 rounded-2xl bg-white dark:bg-slate-800 border-2 shadow-sm hover:shadow-xl transition-all duration-200 overflow-hidden cursor-grab active:cursor-grabbing ${
                        dropTargetNodeId === node.id
                            ? 'border-sky-500 ring-4 ring-sky-300/50 scale-[1.03]'
                            : isOutOfSync
                            ? 'border-amber-400 ring-2 ring-amber-200/70 dark:ring-amber-900/40'
                            : style.border
                    } ${isDimmed ? 'opacity-35' : 'opacity-100'}`}
                >
                    <div className={`h-1.5 w-full ${style.bar}`} />

                    <div className="p-3.5 space-y-2.5 text-right">
                        {/* Header: Department + Level + Code + Drag handle */}
                        <div className="flex items-center justify-between gap-1.5">
                            <span className={`text-[10px] font-bold px-2 py-0.5 rounded-md border truncate max-w-[140px] ${style.badge}`}>
                                {node.department}
                            </span>
                            <div className="flex items-center gap-1 text-slate-400">
                                <span className={`text-[10px] font-black px-1.5 py-0.5 rounded border ${style.badge}`}>
                                    سطح {node.level}
                                </span>
                                <GripVertical className="w-3.5 h-3.5 opacity-60" />
                            </div>
                        </div>

                        {/* Position Title */}
                        <div>
                            <h4 className="text-sm font-black text-slate-800 dark:text-white leading-snug">
                                {node.positionTitle}
                            </h4>
                            <div className="flex flex-wrap items-center gap-1.5 mt-0.5">
                                {node.roleTitle && node.roleTitle !== node.positionTitle && (
                                    <p className="text-[10px] text-slate-400 truncate">نقش دسترسی: {node.roleTitle}</p>
                                )}
                                {isOutOfSync && (
                                    <span className="inline-flex items-center gap-0.5 text-[10px] font-bold text-amber-700 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/40 px-1.5 py-0.5 rounded border border-amber-200 dark:border-amber-800">
                                        <AlertTriangle className="w-3 h-3" />
                                        ناهمگام
                                    </span>
                                )}
                            </div>
                        </div>

                        {/* Linked Person + Username */}
                        {node.fullName || node.username ? (
                            <div className={`flex items-center gap-2.5 p-2 rounded-xl border border-slate-100 dark:border-slate-700 ${style.softBg}`}>
                                <div className={`w-9 h-9 rounded-full ${style.bar} text-white flex items-center justify-center font-black text-xs shrink-0 shadow-sm`}>
                                    {(node.fullName || node.username || '؟').slice(0, 2)}
                                </div>
                                <div className="min-w-0 flex-1">
                                    <div className="text-xs font-extrabold text-slate-800 dark:text-slate-100 truncate">
                                        {node.fullName || node.username}
                                    </div>
                                    <div className="flex items-center gap-1 text-[11px] font-mono text-sky-700 dark:text-sky-300 truncate" dir="ltr">
                                        <span className="truncate">@{node.username}</span>
                                    </div>
                                </div>
                            </div>
                        ) : (
                            <button
                                type="button"
                                onClick={() => openEditModal(node)}
                                className="w-full py-2 px-3 rounded-xl border border-dashed border-amber-300 dark:border-amber-700 bg-amber-50/60 dark:bg-amber-950/20 text-amber-700 dark:text-amber-300 text-xs font-bold flex items-center justify-center gap-1.5 hover:bg-amber-100/70 transition-colors"
                            >
                                <UserPlus className="w-3.5 h-3.5" />
                                سمت بلاتصدی — انتساب پرسنل
                            </button>
                        )}

                        {/* Weekly Hours Progress (Connected to Activity Module) */}
                        {node.username && (
                            <div className="pt-0.5">
                                <div className="flex items-center justify-between text-[10px] text-slate-500 dark:text-slate-400 mb-1">
                                    <span className="flex items-center gap-1 font-semibold">
                                        <Clock className="w-3 h-3 text-emerald-500" />
                                        کارکرد این هفته:
                                    </span>
                                    <span className="font-bold text-slate-700 dark:text-slate-200">
                                        {weekHours.toLocaleString('fa-IR', { maximumFractionDigits: 1 })} / {cap.toLocaleString('fa-IR')} ساعت
                                    </span>
                                </div>
                                <div className="h-1.5 w-full bg-slate-100 dark:bg-slate-700 rounded-full overflow-hidden">
                                    <div
                                        className={`h-full rounded-full transition-all ${
                                            weekHours > cap ? 'bg-amber-500' : 'bg-emerald-500'
                                        }`}
                                        style={{ width: `${utilPct}%` }}
                                    />
                                </div>
                            </div>
                        )}

                        {/* Action Bar */}
                        <div className="flex items-center justify-between pt-1.5 border-t border-slate-100 dark:border-slate-700/80">
                            <button
                                type="button"
                                onClick={() => openCreateModal(node)}
                                className="inline-flex items-center gap-1 text-[11px] font-bold text-sky-600 dark:text-sky-400 hover:bg-sky-50 dark:hover:bg-sky-900/30 px-2 py-1 rounded-lg transition-colors"
                                title="افزودن سمت زیرمجموعه"
                            >
                                <Plus className="w-3.5 h-3.5" />
                                زیرمجموعه
                            </button>

                            <div className="flex items-center gap-1">
                                <button
                                    type="button"
                                    onClick={() => openEditModal(node)}
                                    className="p-1.5 text-slate-500 hover:text-indigo-600 hover:bg-indigo-50 dark:hover:bg-indigo-900/30 rounded-lg transition-colors"
                                    title="ویرایش سمت و کاربر"
                                >
                                    <Edit3 className="w-3.5 h-3.5" />
                                </button>
                                <button
                                    type="button"
                                    onClick={() => handleDeleteNode(node)}
                                    className="p-1.5 text-slate-400 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-900/30 rounded-lg transition-colors"
                                    title="حذف سمت"
                                >
                                    <Trash2 className="w-3.5 h-3.5" />
                                </button>
                            </div>
                        </div>
                    </div>
                </div>

                {/* Expand/Collapse pill if node has children */}
                {children.length > 0 && (
                    <button
                        type="button"
                        onClick={() => toggleCollapse(node.id)}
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

                {/* Orthogonal Connectors & Children Row */}
                {children.length > 0 && !isCollapsed && (
                    <div className="flex flex-col items-center">
                        {/* Vertical line down from parent */}
                        <div className="w-0.5 h-5 bg-slate-300 dark:bg-slate-600" />
                        <div className="flex items-start justify-center gap-6 relative">
                            {children.map((child, idx) => {
                                const isOnly = children.length === 1;
                                const isFirst = idx === 0;
                                const isLast = idx === children.length - 1;
                                return (
                                    <div key={child.id} className="flex flex-col items-center relative pt-5">
                                        {/* Top horizontal connector rail across siblings (RTL-safe) */}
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
                                        {/* Vertical drop line into child card */}
                                        <div className="absolute top-0 w-0.5 h-5 bg-slate-300 dark:bg-slate-600" />
                                        {renderOrgTreeBranch(child)}
                                    </div>
                                );
                            })}
                        </div>
                    </div>
                )}
            </div>
        );
    };

    const rootNodes = childrenByParentId.get(null) || [];

    return (
        <div className="container mx-auto px-4 sm:px-6 lg:px-8 py-6 space-y-6">
            {/* Top Header Card */}
            <div className="bg-white dark:bg-slate-800 rounded-2xl shadow-sm border border-slate-200 dark:border-slate-700 p-5 space-y-4">
                <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
                    <div className="flex items-start gap-3">
                        <div className="w-12 h-12 rounded-2xl bg-gradient-to-tr from-sky-600 to-indigo-600 text-white flex items-center justify-center shadow-lg shadow-sky-500/20 shrink-0">
                            <Network className="w-6 h-6" />
                        </div>
                        <div>
                            <h1 className="text-xl font-black text-slate-800 dark:text-white">
                                طراح گرافیکی چارت سازمانی و پیوند پرسنل
                            </h1>
                            <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                                اتصال یکپارچه سمت سازمانی، نام پرسنل، نام کاربری، سطح دسترسی و ظرفیت کار استاندارد (۴۴ ساعت هفتگی) — قابل اتصال به ماژول فعالیت‌ها
                            </p>
                        </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                        {onNavigateToAccessControl && (
                            <button
                                type="button"
                                onClick={onNavigateToAccessControl}
                                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-bold bg-rose-50 dark:bg-rose-950/40 text-rose-700 dark:text-rose-300 border border-rose-200 dark:border-rose-800 hover:bg-rose-100 transition-colors"
                            >
                                <Shield className="w-4 h-4" />
                                مدیریت سطوح دسترسی
                                <ArrowUpRight className="w-3.5 h-3.5" />
                            </button>
                        )}
                        {onNavigateToActivity && (
                            <button
                                type="button"
                                onClick={onNavigateToActivity}
                                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-bold bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800 hover:bg-emerald-100 transition-colors"
                            >
                                <Clock className="w-4 h-4" />
                                ثبت فعالیت و نفر-ساعت
                                <ArrowUpRight className="w-3.5 h-3.5" />
                            </button>
                        )}
                        <button
                            type="button"
                            disabled={isSyncing}
                            onClick={handleSyncWithAccessControl}
                            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-bold bg-teal-600 hover:bg-teal-700 text-white shadow-sm disabled:opacity-60 transition-colors"
                        >
                            <RefreshCw className={`w-4 h-4 ${isSyncing ? 'animate-spin' : ''}`} />
                            همگام‌سازی با دسترسی‌ها
                        </button>
                        <button
                            type="button"
                            onClick={handleAutoGenerateFromStaff}
                            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-bold bg-indigo-50 dark:bg-indigo-950/50 text-indigo-700 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-800 hover:bg-indigo-100 transition-colors"
                        >
                            <Sparkles className="w-4 h-4" />
                            ساخت خودکار از سطوح دسترسی
                        </button>
                        <button
                            type="button"
                            onClick={handleExportOrgCsv}
                            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-bold bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-600 text-slate-700 dark:text-slate-200 hover:bg-slate-50 transition-colors"
                        >
                            <Download className="w-4 h-4" />
                            خروجی اکسل
                        </button>
                        <button
                            type="button"
                            onClick={() => openCreateModal(rootNodes[0] || null)}
                            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-bold bg-sky-600 hover:bg-sky-700 text-white shadow-sm transition-colors"
                        >
                            <Plus className="w-4 h-4" />
                            افزودن سمت جدید
                        </button>
                    </div>
                </div>

                {/* KPI Strip + View Switcher + Filters */}
                <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-3 pt-3 border-t border-slate-100 dark:border-slate-700/80">
                    <div className="flex flex-wrap items-center gap-2 text-xs">
                        <span className="px-3 py-1.5 rounded-xl bg-slate-100 dark:bg-slate-700/60 font-bold text-slate-700 dark:text-slate-200">
                            کل سمت‌ها: {nodes.length.toLocaleString('fa-IR')}
                        </span>
                        <span className="px-3 py-1.5 rounded-xl bg-emerald-50 dark:bg-emerald-950/30 font-bold text-emerald-700 dark:text-emerald-300 border border-emerald-200/70 dark:border-emerald-800">
                            سمت‌های دارای پرسنل: {nodes.filter((n) => Boolean(n.username)).length.toLocaleString('fa-IR')}
                        </span>
                        <span className="px-3 py-1.5 rounded-xl bg-amber-50 dark:bg-amber-950/30 font-bold text-amber-700 dark:text-amber-300 border border-amber-200/70 dark:border-amber-800">
                            کاربران منتسب‌نشده: {unassignedStaffCount.toLocaleString('fa-IR')}
                        </span>
                        {outOfSyncCount > 0 && (
                            <span className="px-3 py-1.5 rounded-xl bg-rose-50 dark:bg-rose-950/30 font-bold text-rose-700 dark:text-rose-300 border border-rose-200 dark:border-rose-800 flex items-center gap-1">
                                <AlertTriangle className="w-3.5 h-3.5" />
                                ناهمگام با دسترسی: {outOfSyncCount.toLocaleString('fa-IR')}
                            </span>
                        )}
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                        {/* Search */}
                        <div className="relative">
                            <Search className="w-4 h-4 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2" />
                            <input
                                type="text"
                                value={searchQuery}
                                onChange={(e) => setSearchQuery(e.target.value)}
                                placeholder="جستجوی نام، @نام‌کاربری یا سمت..."
                                className="pr-9 pl-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-xs text-slate-800 dark:text-slate-100 w-56 focus:outline-none focus:ring-2 focus:ring-sky-500"
                            />
                        </div>

                        {/* Department Filter */}
                        <select
                            value={departmentFilter}
                            onChange={(e) => setDepartmentFilter(e.target.value)}
                            className="px-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-xs font-semibold text-slate-700 dark:text-slate-200"
                        >
                            <option value="ALL">همه واحدها و دپارتمان‌ها</option>
                            {ORG_DEPARTMENTS.map((d) => (
                                <option key={d.name} value={d.name}>
                                    {d.name}
                                </option>
                            ))}
                        </select>

                        {/* View Switcher */}
                        <div className="inline-flex bg-slate-100 dark:bg-slate-900 p-1 rounded-xl border border-slate-200 dark:border-slate-700">
                            <button
                                type="button"
                                onClick={() => setViewMode('tree')}
                                className={`inline-flex items-center gap-1 px-3 py-1 rounded-lg text-xs font-bold transition-colors ${
                                    viewMode === 'tree'
                                        ? 'bg-white dark:bg-slate-800 text-sky-600 dark:text-sky-400 shadow-sm'
                                        : 'text-slate-500 hover:text-slate-700'
                                }`}
                            >
                                <GitBranch className="w-3.5 h-3.5" />
                                چارت گرافیکی
                            </button>
                            <button
                                type="button"
                                onClick={() => setViewMode('departments')}
                                className={`inline-flex items-center gap-1 px-3 py-1 rounded-lg text-xs font-bold transition-colors ${
                                    viewMode === 'departments'
                                        ? 'bg-white dark:bg-slate-800 text-sky-600 dark:text-sky-400 shadow-sm'
                                        : 'text-slate-500 hover:text-slate-700'
                                }`}
                            >
                                <LayoutGrid className="w-3.5 h-3.5" />
                                واحدها
                            </button>
                            <button
                                type="button"
                                onClick={() => setViewMode('table')}
                                className={`inline-flex items-center gap-1 px-3 py-1 rounded-lg text-xs font-bold transition-colors ${
                                    viewMode === 'table'
                                        ? 'bg-white dark:bg-slate-800 text-sky-600 dark:text-sky-400 shadow-sm'
                                        : 'text-slate-500 hover:text-slate-700'
                                }`}
                            >
                                <TableIcon className="w-3.5 h-3.5" />
                                جدول یکپارچه
                            </button>
                        </div>
                    </div>
                </div>
            </div>

            {loading ? (
                <div className="flex justify-center py-20">
                    <Spinner />
                </div>
            ) : (
                <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
                    {/* Right Staff Directory Drawer for Drag-and-Drop Linking */}
                    {showStaffDrawer && (
                        <div className="xl:col-span-3 bg-white dark:bg-slate-800 rounded-2xl border border-slate-200 dark:border-slate-700 p-4 space-y-3 shadow-sm">
                            <div className="flex items-center justify-between">
                                <div className="flex items-center gap-2">
                                    <Users className="w-4 h-4 text-sky-600" />
                                    <h3 className="text-sm font-black text-slate-800 dark:text-white">
                                        پرسنل و نام‌های کاربری
                                    </h3>
                                </div>
                                <button
                                    type="button"
                                    onClick={() => setShowStaffDrawer(false)}
                                    className="text-xs text-slate-400 hover:text-slate-600"
                                >
                                    مخفی
                                </button>
                            </div>
                            <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed">
                                هر کاربر را بکشید و روی باکس سمت دلخواه در چارت رها کنید تا <span className="font-bold text-slate-700 dark:text-slate-200">نام، نام کاربری و نقش</span> فوراً متصل شوند.
                            </p>

                            <div className="max-h-[540px] overflow-y-auto space-y-2 pl-1">
                                {staffUsersFilteredForTray.map((s) => {
                                    const roleInfo = resolveStaffRoleInfo(s, roles);
                                    const fullName = (s.fullName || s.full_name || s.username).trim();
                                    const isLinked = assignedUsernameSet.has((s.username || '').toLowerCase());
                                    return (
                                        <div
                                            key={s.id}
                                            draggable
                                            onDragStart={() => {
                                                setDraggedStaffId(String(s.id));
                                                setDraggedNodeId(null);
                                            }}
                                            onDragEnd={() => {
                                                setDraggedStaffId(null);
                                                setDropTargetNodeId(null);
                                            }}
                                            className={`p-2.5 rounded-xl border transition-all cursor-grab active:cursor-grabbing flex items-center justify-between gap-2 ${
                                                isLinked
                                                    ? 'bg-slate-50 dark:bg-slate-900/50 border-slate-200 dark:border-slate-700'
                                                    : 'bg-amber-50/70 dark:bg-amber-950/20 border-amber-200 dark:border-amber-800'
                                            }`}
                                        >
                                            <div className="min-w-0">
                                                <div className="text-xs font-extrabold text-slate-800 dark:text-slate-100 truncate">
                                                    {fullName}
                                                </div>
                                                <div className="flex items-center gap-1.5 text-[10px] text-slate-500 mt-0.5">
                                                    <span className="font-mono text-sky-600 dark:text-sky-400" dir="ltr">
                                                        @{s.username}
                                                    </span>
                                                    <span>•</span>
                                                    <span className="truncate">{s.roleTitle || roleInfo.roleTitle}</span>
                                                </div>
                                            </div>
                                            <span
                                                className={`shrink-0 text-[10px] font-bold px-2 py-0.5 rounded-md ${
                                                    isLinked
                                                        ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-900/40 dark:text-emerald-300'
                                                        : 'bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-300'
                                                }`}
                                            >
                                                {isLinked ? 'متصل' : 'آزاد'}
                                            </span>
                                        </div>
                                    );
                                })}
                            </div>
                        </div>
                    )}

                    {/* Main Graphical / Departments / Table Area */}
                    <div className={showStaffDrawer ? 'xl:col-span-9' : 'xl:col-span-12'}>
                        {!showStaffDrawer && (
                            <div className="mb-3">
                                <button
                                    type="button"
                                    onClick={() => setShowStaffDrawer(true)}
                                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 shadow-sm"
                                >
                                    <Users className="w-3.5 h-3.5 text-sky-600" />
                                    نمایش لیست پرسنل برای Drag & Drop
                                </button>
                            </div>
                        )}

                        {viewMode === 'tree' && (
                            <div className="bg-slate-50 dark:bg-slate-900/60 rounded-2xl border border-slate-200 dark:border-slate-700 overflow-hidden shadow-inner">
                                {/* Canvas Toolbar */}
                                <div className="bg-white/90 dark:bg-slate-800/90 backdrop-blur border-b border-slate-200 dark:border-slate-700 px-4 py-2.5 flex flex-wrap items-center justify-between gap-2">
                                    <span className="text-[11px] text-slate-500 dark:text-slate-400 font-medium">
                                        راهنما: برای تغییر مدیر مستقیم، باکس هر سمت را بکشید و روی باکس مدیر رها کنید.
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
                                            onClick={() => setZoom((z) => Math.min(1.3, Number((z + 0.1).toFixed(2))))}
                                            className="p-1.5 rounded-lg bg-slate-100 dark:bg-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-200"
                                            title="بزرگ‌نمایی"
                                        >
                                            <ZoomIn className="w-4 h-4" />
                                        </button>
                                        <button
                                            type="button"
                                            onClick={() => {
                                                setZoom(1);
                                                setCollapsedIds(new Set());
                                            }}
                                            className="p-1.5 rounded-lg bg-slate-100 dark:bg-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-200"
                                            title="بازنشانی نما"
                                        >
                                            <RotateCcw className="w-4 h-4" />
                                        </button>
                                    </div>
                                </div>

                                {/* Scrollable Zoomable Tree */}
                                <div
                                    className="overflow-auto p-8 min-h-[540px]"
                                    style={{
                                        backgroundImage:
                                            'radial-gradient(circle, rgba(148,163,184,0.22) 1px, transparent 1px)',
                                        backgroundSize: '20px 20px',
                                    }}
                                >
                                    {rootNodes.length === 0 ? (
                                        <div className="flex flex-col items-center justify-center py-20 text-center space-y-3">
                                            <Network className="w-12 h-12 text-slate-300" />
                                            <p className="text-sm font-bold text-slate-600 dark:text-slate-300">
                                                هنوز هیچ سمتی در چارت ثبت نشده است.
                                            </p>
                                            <div className="flex gap-2">
                                                <button
                                                    type="button"
                                                    onClick={handleAutoGenerateFromStaff}
                                                    className="px-4 py-2 rounded-xl bg-indigo-600 text-white text-xs font-bold"
                                                >
                                                    ساخت خودکار از کاربران سیستم
                                                </button>
                                                <button
                                                    type="button"
                                                    onClick={() => openCreateModal(null)}
                                                    className="px-4 py-2 rounded-xl bg-sky-600 text-white text-xs font-bold"
                                                >
                                                    افزودن ریشه سازمان
                                                </button>
                                            </div>
                                        </div>
                                    ) : (
                                        <div
                                            className="inline-flex min-w-full justify-center gap-10 origin-top transition-transform duration-150"
                                            style={{ transform: `scale(${zoom})` }}
                                        >
                                            {rootNodes.map((root) => renderOrgTreeBranch(root))}
                                        </div>
                                    )}
                                </div>
                            </div>
                        )}

                        {viewMode === 'departments' && (
                            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                                {ORG_DEPARTMENTS.map((dept) => {
                                    const deptNodes = nodes.filter(
                                        (n) => n.department === dept.name && matchesSearchOrFilter(n)
                                    );
                                    if (departmentFilter !== 'ALL' && departmentFilter !== dept.name) return null;
                                    const style = COLOR_STYLES[dept.color] || COLOR_STYLES.sky;
                                    const totalDeptHours =
                                        deptNodes.reduce(
                                            (sum, n) =>
                                                sum + (n.username ? weeklyMinutesByUsername[n.username.toLowerCase()] || 0 : 0),
                                            0
                                        ) / 60;

                                    return (
                                        <div
                                            key={dept.name}
                                            className="bg-white dark:bg-slate-800 rounded-2xl border border-slate-200 dark:border-slate-700 overflow-hidden shadow-sm"
                                        >
                                            <div className={`h-1.5 ${style.bar}`} />
                                            <div className="p-4 space-y-3">
                                                <div className="flex items-center justify-between">
                                                    <div className="flex items-center gap-2">
                                                        <Building2 className="w-4 h-4 text-slate-500" />
                                                        <h3 className="text-sm font-black text-slate-800 dark:text-white">
                                                            {dept.name}
                                                        </h3>
                                                    </div>
                                                    <div className="flex items-center gap-2 text-[11px]">
                                                        <span className={`px-2 py-0.5 rounded-md border font-bold ${style.badge}`}>
                                                            {deptNodes.length.toLocaleString('fa-IR')} جایگاه
                                                        </span>
                                                        <span className="font-bold text-emerald-600 dark:text-emerald-400">
                                                            {totalDeptHours.toLocaleString('fa-IR', { maximumFractionDigits: 1 })} ساعت/هفته
                                                        </span>
                                                    </div>
                                                </div>

                                                {deptNodes.length === 0 ? (
                                                    <p className="text-xs text-slate-400 py-4 text-center">
                                                        جایگاهی در این واحد تعریف نشده است.
                                                    </p>
                                                ) : (
                                                    <div className="space-y-2">
                                                        {deptNodes.map((n) => (
                                                            <div
                                                                key={n.id}
                                                                className="flex items-center justify-between gap-2 p-2.5 rounded-xl bg-slate-50 dark:bg-slate-900/60 border border-slate-100 dark:border-slate-700"
                                                            >
                                                                <div className="min-w-0">
                                                                    <div className="text-xs font-extrabold text-slate-800 dark:text-slate-100 truncate">
                                                                        {n.positionTitle}
                                                                    </div>
                                                                    <div className="text-[11px] text-slate-500 flex items-center gap-2 mt-0.5">
                                                                        <span>{n.fullName || 'بلاتصدی'}</span>
                                                                        {n.username && (
                                                                            <span className="font-mono text-sky-600 dark:text-sky-400" dir="ltr">
                                                                                @{n.username}
                                                                            </span>
                                                                        )}
                                                                    </div>
                                                                </div>
                                                                <button
                                                                    type="button"
                                                                    onClick={() => openEditModal(n)}
                                                                    className="p-1.5 rounded-lg text-slate-500 hover:text-sky-600 hover:bg-sky-50"
                                                                >
                                                                    <Edit3 className="w-3.5 h-3.5" />
                                                                </button>
                                                            </div>
                                                        ))}
                                                    </div>
                                                )}
                                            </div>
                                        </div>
                                    );
                                })}
                            </div>
                        )}

                        {viewMode === 'table' && (
                            <div className="bg-white dark:bg-slate-800 rounded-2xl border border-slate-200 dark:border-slate-700 overflow-x-auto shadow-sm">
                                <table className="w-full text-right text-xs">
                                    <thead className="bg-slate-50 dark:bg-slate-900/70 text-slate-600 dark:text-slate-300 border-b border-slate-200 dark:border-slate-700">
                                        <tr>
                                            <th className="py-3 px-4 font-bold">کد / سمت سازمانی</th>
                                            <th className="py-3 px-4 font-bold">واحد سازمانی</th>
                                            <th className="py-3 px-4 font-bold">نام و نام خانوادگی</th>
                                            <th className="py-3 px-4 font-bold">نام کاربری</th>
                                            <th className="py-3 px-4 font-bold">گزارش مستقیم به</th>
                                            <th className="py-3 px-4 font-bold">کارکرد هفته / ظرفیت</th>
                                            <th className="py-3 px-4 font-bold text-center">عملیات</th>
                                        </tr>
                                    </thead>
                                    <tbody className="divide-y divide-slate-100 dark:divide-slate-700">
                                        {nodes.filter(matchesSearchOrFilter).map((n) => {
                                            const parent = n.parentId ? nodes.find((p) => p.id === n.parentId) : null;
                                            const hrs = (n.username ? weeklyMinutesByUsername[n.username.toLowerCase()] || 0 : 0) / 60;
                                            return (
                                                <tr key={n.id} className="hover:bg-slate-50 dark:hover:bg-slate-700/30">
                                                    <td className="py-3 px-4">
                                                        <div className="font-extrabold text-slate-800 dark:text-white">{n.positionTitle}</div>
                                                        {n.positionCode && <div className="text-[10px] font-mono text-slate-400">{n.positionCode}</div>}
                                                    </td>
                                                    <td className="py-3 px-4 text-slate-600 dark:text-slate-300">{n.department}</td>
                                                    <td className="py-3 px-4 font-bold text-slate-800 dark:text-slate-100">
                                                        {n.fullName || <span className="text-amber-600">بلاتصدی</span>}
                                                    </td>
                                                    <td className="py-3 px-4 font-mono text-sky-600 dark:text-sky-400" dir="ltr">
                                                        {n.username ? `@${n.username}` : '-'}
                                                    </td>
                                                    <td className="py-3 px-4 text-slate-600 dark:text-slate-300">
                                                        {parent ? `${parent.positionTitle}${parent.fullName ? ` (${parent.fullName})` : ''}` : 'راس سازمان'}
                                                    </td>
                                                    <td className="py-3 px-4 font-bold">
                                                        {hrs.toLocaleString('fa-IR', { maximumFractionDigits: 1 })} / {(n.weeklyCapacityHours || 44).toLocaleString('fa-IR')} ساعت
                                                    </td>
                                                    <td className="py-3 px-4">
                                                        <div className="flex items-center justify-center gap-1">
                                                            <button
                                                                type="button"
                                                                onClick={() => openCreateModal(n)}
                                                                className="p-1.5 text-sky-600 hover:bg-sky-50 rounded-lg"
                                                                title="افزودن زیرمجموعه"
                                                            >
                                                                <Plus className="w-4 h-4" />
                                                            </button>
                                                            <button
                                                                type="button"
                                                                onClick={() => openEditModal(n)}
                                                                className="p-1.5 text-indigo-600 hover:bg-indigo-50 rounded-lg"
                                                                title="ویرایش"
                                                            >
                                                                <Edit3 className="w-4 h-4" />
                                                            </button>
                                                            <button
                                                                type="button"
                                                                onClick={() => handleDeleteNode(n)}
                                                                className="p-1.5 text-rose-600 hover:bg-rose-50 rounded-lg"
                                                                title="حذف"
                                                            >
                                                                <Trash2 className="w-4 h-4" />
                                                            </button>
                                                        </div>
                                                    </td>
                                                </tr>
                                            );
                                        })}
                                    </tbody>
                                </table>
                            </div>
                        )}
                    </div>
                </div>
            )}

            {/* Create / Edit Position Modal */}
            {isEditorOpen && (
                <div
                    className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-sm"
                    onClick={() => setIsEditorOpen(false)}
                >
                    <div
                        className="bg-white dark:bg-slate-800 rounded-2xl shadow-2xl border border-slate-200 dark:border-slate-700 w-full max-w-2xl max-h-[90vh] overflow-y-auto p-6 space-y-5"
                        onClick={(e) => e.stopPropagation()}
                    >
                        <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-700 pb-3">
                            <div className="flex items-center gap-2.5">
                                <Briefcase className="w-5 h-5 text-sky-600" />
                                <h3 className="text-base font-black text-slate-800 dark:text-white">
                                    {editingNode ? 'ویرایش جایگاه و اتصال کاربر' : 'افزودن جایگاه سازمانی جدید'}
                                </h3>
                            </div>
                            <button
                                type="button"
                                onClick={() => setIsEditorOpen(false)}
                                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-600 hover:bg-slate-100"
                            >
                                <X className="w-5 h-5" />
                            </button>
                        </div>

                        <form onSubmit={handleSaveNode} className="space-y-4 text-xs">
                            {/* Link Staff User */}
                            <div className="bg-sky-50/70 dark:bg-sky-950/30 border border-sky-200 dark:border-sky-800 rounded-xl p-3.5 space-y-2">
                                <label className="font-black text-sky-900 dark:text-sky-200 flex items-center gap-1.5">
                                    <AtSign className="w-4 h-4 text-sky-600" />
                                    اتصال یکپارچه به پرسنل (نام + نام کاربری + نقش دسترسی)
                                </label>
                                <input
                                    type="text"
                                    value={staffPickerSearch}
                                    onChange={(e) => setStaffPickerSearch(e.target.value)}
                                    placeholder="جستجو در لیست پرسنل..."
                                    className="w-full px-3 py-1.5 rounded-lg border border-sky-200 dark:border-sky-800 bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-100"
                                />
                                <select
                                    value={formStaffId}
                                    onChange={(e) => handleSelectStaffInModal(e.target.value)}
                                    className="w-full px-3 py-2 rounded-lg border border-sky-200 dark:border-sky-800 bg-white dark:bg-slate-900 font-bold text-slate-800 dark:text-slate-100"
                                >
                                    <option value="">— سمت بلاتصدی (بدون پرسنل متصل) —</option>
                                    {staffUsers
                                        .filter((s) => {
                                            const q = staffPickerSearch.trim().toLowerCase();
                                            if (!q) return true;
                                            return (
                                                (s.fullName || s.full_name || '').toLowerCase().includes(q) ||
                                                (s.username || '').toLowerCase().includes(q)
                                            );
                                        })
                                        .map((s) => {
                                            const role = resolveStaffRoleInfo(s, roles);
                                            return (
                                                <option key={s.id} value={String(s.id)}>
                                                    {(s.fullName || s.full_name || s.username).trim()} (@{s.username}) — {s.roleTitle || role.roleTitle}
                                                </option>
                                            );
                                        })}
                                </select>
                            </div>

                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                                <div>
                                    <label className="block font-bold text-slate-700 dark:text-slate-200 mb-1">
                                        عنوان سمت سازمانی *
                                    </label>
                                    <input
                                        type="text"
                                        required
                                        value={formPositionTitle}
                                        onChange={(e) => setFormPositionTitle(e.target.value)}
                                        placeholder="مثلاً: سرپرست فروش و قراردادها"
                                        className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900"
                                    />
                                </div>
                                <div>
                                    <label className="block font-bold text-slate-700 dark:text-slate-200 mb-1">
                                        کد سمت (استاندارد طبقه‌بندی مشاغل)
                                    </label>
                                    <input
                                        type="text"
                                        value={formPositionCode}
                                        onChange={(e) => setFormPositionCode(e.target.value)}
                                        placeholder="ORG-001"
                                        className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 font-mono"
                                    />
                                </div>
                            </div>

                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                                <div>
                                    <label className="block font-bold text-slate-700 dark:text-slate-200 mb-1">
                                        گزارش مستقیم به (مدیر بالادست)
                                    </label>
                                    <select
                                        value={formParentId}
                                        onChange={(e) => setFormParentId(e.target.value)}
                                        className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900"
                                    >
                                        <option value="">راس سازمان (بدون مدیر بالادست)</option>
                                        {nodes
                                            .filter((n) => !editingNode || n.id !== editingNode.id)
                                            .map((n) => (
                                                <option key={n.id} value={n.id}>
                                                    {n.positionTitle} {n.fullName ? `(${n.fullName})` : ''}
                                                </option>
                                            ))}
                                    </select>
                                </div>
                                <div>
                                    <label className="block font-bold text-slate-700 dark:text-slate-200 mb-1">
                                        واحد / دپارتمان سازمانی
                                    </label>
                                    <select
                                        value={formDepartment}
                                        onChange={(e) => {
                                            const deptName = e.target.value;
                                            setFormDepartment(deptName);
                                            const meta = ORG_DEPARTMENTS.find((d) => d.name === deptName);
                                            if (meta) {
                                                setFormColor(meta.color);
                                                if (!editingNode) {
                                                    setFormPresetsText(meta.defaultPresets.join('، '));
                                                }
                                            }
                                        }}
                                        className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900"
                                    >
                                        {ORG_DEPARTMENTS.map((d) => (
                                            <option key={d.name} value={d.name}>
                                                {d.name}
                                            </option>
                                        ))}
                                    </select>
                                </div>
                            </div>

                            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                                <div>
                                    <label className="block font-bold text-slate-700 dark:text-slate-200 mb-1">
                                        نوع همکاری
                                    </label>
                                    <select
                                        value={formEmploymentType}
                                        onChange={(e) => {
                                            const t = e.target.value as OrgEmploymentType;
                                            setFormEmploymentType(t);
                                            if (t === 'FULL_TIME') setFormWeeklyCapacity(IRAN_STANDARD_WEEKLY_HOURS);
                                            else if (t === 'PART_TIME') setFormWeeklyCapacity(22);
                                        }}
                                        className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900"
                                    >
                                        {Object.entries(EMPLOYMENT_LABELS).map(([k, lbl]) => (
                                            <option key={k} value={k}>
                                                {lbl}
                                            </option>
                                        ))}
                                    </select>
                                </div>
                                <div>
                                    <label className="block font-bold text-slate-700 dark:text-slate-200 mb-1">
                                        ظرفیت کار هفتگی (ساعت)
                                    </label>
                                    <input
                                        type="number"
                                        min={1}
                                        max={80}
                                        value={formWeeklyCapacity}
                                        onChange={(e) => setFormWeeklyCapacity(Number(e.target.value))}
                                        className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900"
                                    />
                                </div>
                                <div>
                                    <label className="block font-bold text-slate-700 dark:text-slate-200 mb-1">
                                        سطح سلسله‌مراتبی (۱ تا ۱۰)
                                    </label>
                                    <input
                                        type="number"
                                        min={1}
                                        max={10}
                                        value={formLevel}
                                        onChange={(e) => setFormLevel(Number(e.target.value))}
                                        className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900"
                                    />
                                </div>
                            </div>

                            <div>
                                <label className="block font-bold text-slate-700 dark:text-slate-200 mb-1">
                                    برچسب‌های فعالیت سریع این سمت (با ویرگول جدا کنید — در ثبت تک‌کلیک فعالیت‌ها نمایش داده می‌شوند)
                                </label>
                                <textarea
                                    rows={2}
                                    value={formPresetsText}
                                    onChange={(e) => setFormPresetsText(e.target.value)}
                                    placeholder="مثلاً: پیگیری سرنخ CRM، تماس فروش، تنظیم پیش‌قرارداد"
                                    className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900"
                                />
                            </div>

                            <div className="flex justify-end gap-2 pt-3 border-t border-slate-100 dark:border-slate-700">
                                <button
                                    type="button"
                                    onClick={() => setIsEditorOpen(false)}
                                    className="px-4 py-2 rounded-xl bg-slate-100 dark:bg-slate-700 text-slate-700 dark:text-slate-200 font-bold"
                                >
                                    انصراف
                                </button>
                                <button
                                    type="submit"
                                    className="inline-flex items-center gap-1.5 px-5 py-2 rounded-xl bg-sky-600 hover:bg-sky-700 text-white font-bold shadow-sm"
                                >
                                    <Check className="w-4 h-4" />
                                    ذخیره در چارت سازمانی
                                </button>
                            </div>
                        </form>
                    </div>
                </div>
            )}

            {toast && <Toast message={toast.message} type={toast.type} onClose={() => setToast(null)} />}
        </div>
    );
};

export default OrgChartPage;
