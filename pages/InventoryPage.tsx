import React, { useState, useEffect, useCallback, useMemo } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { 
    getConditions, 
    updateCondition, 
    getCars,
    getMyProfile
} from '../services/api';
import { ConditionStatus, SaleType, PayType } from '../types';
import type { CarSaleCondition, Car, MyProfile } from '../types';
import RichDescription from '../components/RichDescription';
import { canViewPartnerNotes, canViewSalesOwnerInfo } from '../utils/conditionAccess';
import { stripDescriptionToPlainText, getDescriptionPreview, descriptionHasTable } from '../utils/conditionDescription';
import Spinner from '../components/Spinner';
import Toast from '../components/Toast';
import PersianDatePicker from '../components/PersianDatePicker';
import { SalesManagerAssistantPanel } from '../components/SalesManagerAssistantPanel';
import { 
    Boxes, Search, Filter, RefreshCw, Copy, Download, 
    Plus, Minus, Check, AlertTriangle, AlertCircle, X, ChevronDown, ChevronUp, CheckCircle2,
    Calendar, Layers, Palette, DollarSign, Clock, HelpCircle, ArrowUpDown, Eye, Building2, Ticket,
    Flame, Zap, Sparkles, Target, RotateCcw, Car as CarIcon, ListTree, Table as TableIcon
} from 'lucide-react';

declare const moment: any;

type SortConfig = { key: keyof CarSaleCondition; direction: 'ascending' | 'descending' } | null;
type ActiveTab = 'radar' | 'warehouse' | 'transfer' | 'customer';
type ViewMode = 'grouped' | 'table';

export interface GroupedCarModel {
    carModel: string;
    totalStock: number;
    availableStock: number;
    totalConditions: number;
    conditions: CarSaleCondition[];
    allColors: string[];
    saleTypes: string[];
    payTypes: string[];
    modelYears: (number | string)[];
    hasSingleUnit: boolean;
    hasHighStock: boolean;
    isAllSoldOut: boolean;
    isAllCapacityFull: boolean;
}

const DEFAULT_DEALERSHIP_FOOTER = `☎️تماس بگیرید:
(پاسخگویی ۹ تا ۲۰)

07191690906

📌 آدرس نمایندگی ۲۶۰۶:
 شیراز، چهارراه بنفشه، نرسیده به فلکه هنگ، روبروی کوچه ۱۸`;

interface InventoryPageProps {
    loggedInUser?: MyProfile | null;
}

const InventoryPage: React.FC<InventoryPageProps> = ({ loggedInUser = null }) => {
    const [conditions, setConditions] = useState<CarSaleCondition[]>([]);
    const [cars, setCars] = useState<Car[]>([]);
    const [profile, setProfile] = useState<MyProfile | null>(loggedInUser);
    const [loading, setLoading] = useState<boolean>(true);
    const [error, setError] = useState<string | null>(null);
    const [toast, setToast] = useState<{ message: string; type: 'success' | 'error' } | null>(null);
    const [expandedDetailId, setExpandedDetailId] = useState<number | null>(null);

    useEffect(() => {
        if (loggedInUser) {
            setProfile(loggedInUser);
        } else {
            getMyProfile().then((p) => setProfile(p && 'username' in p ? (p as MyProfile) : null)).catch(() => {});
        }
    }, [loggedInUser]);

    const canSeeOwnerInfo = canViewSalesOwnerInfo(profile);
    const canSeePartnerNotes = canViewPartnerNotes(profile);

    // Tab state - Default to Warehouse and Showroom inventory
    const [activeTab, setActiveTab] = useState<ActiveTab>('warehouse');

    // View mode: Grouped by car model (default) or flat table
    const [viewMode, setViewMode] = useState<ViewMode>('grouped');
    const [expandedGroups, setExpandedGroups] = useState<Record<string, boolean>>({});

    // Filter and Sort states - Priority display by highest stock first (Default to available cars only)
    const [searchTerm, setSearchTerm] = useState<string>('');
    const [selectedStatus, setSelectedStatus] = useState<ConditionStatus | 'all'>(ConditionStatus.AVAILABLE);
    const [selectedSaleType, setSelectedSaleType] = useState<SaleType | 'all'>('all');
    const [stockFilter, setStockFilter] = useState<'high_stock' | 'single_unit' | 'out_of_stock' | 'all'>('all');
    const [sortConfig, setSortConfig] = useState<SortConfig>({ key: 'stock_quantity', direction: 'descending' });

    // Copy Modal State
    const [isCopyModalOpen, setIsCopyModalOpen] = useState<boolean>(false);

    // Load Data
    const fetchAllData = useCallback(async () => {
        setLoading(true);
        setError(null);
        try {
            const [conditionsData, carsData] = await Promise.all([
                getConditions(),
                getCars()
            ]);
            setConditions(conditionsData);
            setCars(carsData);
        } catch (err) {
            setError('خطا در دریافت اطلاعات موجودی و خودروها');
            showToast('خطا در دریافت اطلاعات', 'error');
        } finally {
            setLoading(false);
        }
    }, []);

    useEffect(() => {
        fetchAllData();
    }, [fetchAllData]);

    useEffect(() => {
        const handleRefresh = () => {
            fetchAllData();
        };
        window.addEventListener('app-refresh', handleRefresh);
        return () => window.removeEventListener('app-refresh', handleRefresh);
    }, [fetchAllData]);

    const showToast = (message: string, type: 'success' | 'error') => {
        setToast({ message, type });
    };

    // Incremental / Decremental Stock Update
    const handleStockChange = async (condition: CarSaleCondition, change: number) => {
        const newQty = Math.max(0, condition.stock_quantity + change);
        if (newQty === condition.stock_quantity) return;

        // Optimistic update
        setConditions(prev => prev.map(c => c.id === condition.id ? { ...c, stock_quantity: newQty } : c));

        try {
            let updatedStatus = condition.status;
            if (newQty === 0 && condition.status === ConditionStatus.AVAILABLE) {
                updatedStatus = ConditionStatus.SOLD_OUT;
            } else if (newQty > 0 && condition.status === ConditionStatus.SOLD_OUT) {
                updatedStatus = ConditionStatus.AVAILABLE;
            }

            const payload: CarSaleCondition = {
                ...condition,
                stock_quantity: newQty,
                status: updatedStatus
            };

            await updateCondition(condition.id, payload);
            setConditions(prev => prev.map(c => c.id === condition.id ? payload : c));
            showToast(`موجودی ${condition.car_model} با موفقیت بروز شد.`, 'success');
        } catch (err) {
            // Revert on failure
            setConditions(prev => prev.map(c => c.id === condition.id ? condition : c));
            showToast('خطا در بروزرسانی موجودی خودرو در سرور', 'error');
        }
    };

    // Direct input stock update
    const handleDirectStockChange = async (condition: CarSaleCondition, value: string) => {
        const parsedVal = parseInt(value, 10);
        if (isNaN(parsedVal) || parsedVal < 0) return;

        // Optimistic update
        setConditions(prev => prev.map(c => c.id === condition.id ? { ...c, stock_quantity: parsedVal } : c));

        try {
            let updatedStatus = condition.status;
            if (parsedVal === 0 && condition.status === ConditionStatus.AVAILABLE) {
                updatedStatus = ConditionStatus.SOLD_OUT;
            } else if (parsedVal > 0 && condition.status === ConditionStatus.SOLD_OUT) {
                updatedStatus = ConditionStatus.AVAILABLE;
            }

            const payload: CarSaleCondition = {
                ...condition,
                stock_quantity: parsedVal,
                status: updatedStatus
            };

            await updateCondition(condition.id, payload);
            setConditions(prev => prev.map(c => c.id === condition.id ? payload : c));
            showToast(`موجودی با موفقیت به ${parsedVal} تغییر یافت.`, 'success');
        } catch (err) {
            setConditions(prev => prev.map(c => c.id === condition.id ? condition : c));
            showToast('خطا در بروزرسانی تعداد موجودی', 'error');
        }
    };

    // Direct status change
    const handleStatusChange = async (condition: CarSaleCondition, newStatus: ConditionStatus) => {
        if (condition.status === newStatus) return;

        // Optimistic update
        setConditions(prev => prev.map(c => c.id === condition.id ? { ...c, status: newStatus } : c));

        try {
            let finalStock = condition.stock_quantity;
            if (newStatus === ConditionStatus.AVAILABLE && condition.stock_quantity === 0) {
                finalStock = 5; // Default some stock
            } else if (newStatus === ConditionStatus.SOLD_OUT) {
                finalStock = 0;
            }

            const payload: CarSaleCondition = {
                ...condition,
                status: newStatus,
                stock_quantity: finalStock
            };

            await updateCondition(condition.id, payload);
            setConditions(prev => prev.map(c => c.id === condition.id ? payload : c));
            showToast(`وضعیت به «${newStatus}» تغییر یافت.`, 'success');
        } catch (err) {
            setConditions(prev => prev.map(c => c.id === condition.id ? condition : c));
            showToast('خطا در بروزرسانی وضعیت فروش خودرو', 'error');
        }
    };

    // Sorting logic
    const handleSort = (key: keyof CarSaleCondition) => {
        let direction: 'ascending' | 'descending' = 'ascending';
        if (sortConfig && sortConfig.key === key && sortConfig.direction === 'ascending') {
            direction = 'descending';
        }
        setSortConfig({ key, direction });
    };

    // Filter & search conditions based on selected tab and options
    const filteredConditions = useMemo(() => {
        const term = (searchTerm || '').toLowerCase();
        const filtered = conditions.filter(c => {
            const matchesSearch = (c?.car_model || '').toLowerCase().includes(term) ||
                                 (c?.descriptions && stripDescriptionToPlainText(c.descriptions).toLowerCase().includes(term)) ||
                                 (activeTab !== 'customer' && canSeePartnerNotes && c?.partner_notes && stripDescriptionToPlainText(c.partner_notes).toLowerCase().includes(term));
            
            // Status condition (Strictly available by default)
            let matchesStatus = true;
            if (selectedStatus === ConditionStatus.AVAILABLE) {
                matchesStatus = ((c.status as string) === ConditionStatus.AVAILABLE || (c.status as string) === 'موجود') && 
                               (c.stock_quantity === undefined || c.stock_quantity === null || c.stock_quantity > 0);
            } else if (selectedStatus === ConditionStatus.CAPACITY_FULL) {
                matchesStatus = (c.status as string) === ConditionStatus.CAPACITY_FULL || (c.status as string) === 'تکمیل ظرفیت';
            } else if (selectedStatus === ConditionStatus.SOLD_OUT) {
                matchesStatus = (c.status as string) === ConditionStatus.SOLD_OUT || (c.status as string) === 'فروخته شد' || (c.stock_quantity !== undefined && c.stock_quantity !== null && c.stock_quantity <= 0);
            } else if (selectedStatus === 'all') {
                matchesStatus = true;
            } else {
                matchesStatus = c.status === selectedStatus;
            }
            
            // Tab condition
            let matchesTab = true;
            if (activeTab === 'warehouse') {
                // physical warehouse / showroom cars (new_market & used)
                matchesTab = c.sale_type === SaleType.NEW_MARKET || c.sale_type === SaleType.USED;
            } else if (activeTab === 'transfer') {
                // transfer drafts (حواله)
                matchesTab = c.sale_type === SaleType.TRANSFER;
            } else if (activeTab === 'customer') {
                // Customer Showcase: can see all or filter by selectedSaleType
                matchesTab = selectedSaleType === 'all' || c.sale_type === selectedSaleType;
            }

            // Stock filter from Sales Manager Assistant
            let matchesStock = true;
            if (stockFilter === 'high_stock') {
                matchesStock = (c.stock_quantity || 0) >= 2;
            } else if (stockFilter === 'single_unit') {
                matchesStock = (c.stock_quantity || 0) === 1;
            } else if (stockFilter === 'out_of_stock') {
                matchesStock = (c.stock_quantity || 0) === 0 || c.status === ConditionStatus.SOLD_OUT || c.status === ConditionStatus.CAPACITY_FULL;
            }

            return matchesSearch && matchesStatus && matchesTab && matchesStock;
        });

        if (sortConfig !== null) {
            return [...filtered].sort((a, b) => {
                const aValue = a[sortConfig.key];
                const bValue = b[sortConfig.key];
                
                if (typeof aValue === 'number' && typeof bValue === 'number') {
                    if (aValue < bValue) return sortConfig.direction === 'ascending' ? -1 : 1;
                    if (aValue > bValue) return sortConfig.direction === 'ascending' ? 1 : -1;
                    return 0;
                }
                
                const aStr = String(aValue ?? '');
                const bStr = String(bValue ?? '');

                const comparison = aStr.localeCompare(bStr, 'fa-IR');
                return sortConfig.direction === 'ascending' ? comparison : -comparison;
            });
        }
        return filtered;
    }, [conditions, searchTerm, selectedStatus, selectedSaleType, stockFilter, activeTab, sortConfig]);

    // Grouping logic: Aggregate conditions by car model / trim
    const groupedConditions = useMemo<GroupedCarModel[]>(() => {
        const groupsMap = new Map<string, CarSaleCondition[]>();

        filteredConditions.forEach(cond => {
            const modelName = (cond?.car_model || 'سایر').trim();
            if (!groupsMap.has(modelName)) {
                groupsMap.set(modelName, []);
            }
            groupsMap.get(modelName)!.push(cond);
        });

        const groups: GroupedCarModel[] = [];

        groupsMap.forEach((conds, carModel) => {
            const totalStock = conds.reduce((acc, c) => acc + (c.stock_quantity || 0), 0);
            const availableStock = conds
                .filter(c => c.status === ConditionStatus.AVAILABLE)
                .reduce((acc, c) => acc + (c.stock_quantity || 0), 0);

            const allColorsSet = new Set<string>();
            conds.forEach(c => {
                if (Array.isArray(c.colors)) {
                    c.colors.forEach(col => col && allColorsSet.add(col));
                }
            });

            const saleTypesSet = new Set<string>();
            conds.forEach(c => c.sale_type && saleTypesSet.add(c.sale_type));

            const payTypesSet = new Set<string>();
            conds.forEach(c => c.pay_type && payTypesSet.add(c.pay_type));

            const modelYearsSet = new Set<number | string>();
            conds.forEach(c => (c.model !== undefined && c.model !== null) && modelYearsSet.add(c.model));

            const hasSingleUnit = conds.some(c => c.stock_quantity === 1 && c.status === ConditionStatus.AVAILABLE);
            const hasHighStock = totalStock >= 3 && availableStock > 0;
            const isAllSoldOut = conds.every(c => c.status === ConditionStatus.SOLD_OUT || (c.stock_quantity || 0) === 0);
            const isAllCapacityFull = conds.every(c => c.status === ConditionStatus.CAPACITY_FULL);

            // Sort conditions inside group: highest year first, then available stock
            const sortedConds = [...conds].sort((a, b) => {
                const yearA = Number(a.model) || 0;
                const yearB = Number(b.model) || 0;
                if (yearB !== yearA) return yearB - yearA;
                return (b.stock_quantity || 0) - (a.stock_quantity || 0);
            });

            groups.push({
                carModel,
                totalStock,
                availableStock,
                totalConditions: conds.length,
                conditions: sortedConds,
                allColors: Array.from(allColorsSet),
                saleTypes: Array.from(saleTypesSet),
                payTypes: Array.from(payTypesSet),
                modelYears: Array.from(modelYearsSet).sort((a, b) => Number(b) - Number(a)),
                hasSingleUnit,
                hasHighStock,
                isAllSoldOut,
                isAllCapacityFull
            });
        });

        // Group-level sorting
        if (sortConfig !== null) {
            groups.sort((a, b) => {
                if (sortConfig.key === 'stock_quantity') {
                    return sortConfig.direction === 'ascending' 
                        ? a.totalStock - b.totalStock 
                        : b.totalStock - a.totalStock;
                }
                if (sortConfig.key === 'car_model') {
                    const comp = a.carModel.localeCompare(b.carModel, 'fa-IR');
                    return sortConfig.direction === 'ascending' ? comp : -comp;
                }
                return 0;
            });
        } else {
            groups.sort((a, b) => b.totalStock - a.totalStock);
        }

        return groups;
    }, [filteredConditions, sortConfig]);

    const toggleGroup = (modelName: string) => {
        setExpandedGroups(prev => {
            const isCurrentlyOpen = prev[modelName] !== undefined ? prev[modelName] : true;
            return {
                ...prev,
                [modelName]: !isCurrentlyOpen
            };
        });
    };

    const setAllExpanded = (expanded: boolean) => {
        const newState: Record<string, boolean> = {};
        groupedConditions.forEach(g => {
            newState[g.carModel] = expanded;
        });
        setExpandedGroups(newState);
    };

    // Summary Metrics per Tab
    const metrics = useMemo(() => {
        // Compute stats for current view's items
        const tabItems = conditions.filter(c => {
            if (activeTab === 'warehouse') {
                return c.sale_type === SaleType.NEW_MARKET || c.sale_type === SaleType.USED;
            } else if (activeTab === 'transfer') {
                return c.sale_type === SaleType.TRANSFER;
            }
            return true; // customer sees all
        });

        const totalModels = tabItems.length;
        const totalStock = tabItems.reduce((acc, c) => acc + (c.stock_quantity || 0), 0);
        const availableCount = tabItems.filter(c => c.status === ConditionStatus.AVAILABLE).length;
        const availableStock = tabItems.filter(c => c.status === ConditionStatus.AVAILABLE).reduce((acc, c) => acc + (c.stock_quantity || 0), 0);
        const capacityFullCount = tabItems.filter(c => c.status === ConditionStatus.CAPACITY_FULL).length;
        const soldOutCount = tabItems.filter(c => c.status === ConditionStatus.SOLD_OUT).length;

        return {
            totalModels,
            totalStock,
            availableCount,
            availableStock,
            capacityFullCount,
            soldOutCount
        };
    }, [conditions, activeTab]);

    // CSV Export
    const handleExportCSV = () => {
        if (filteredConditions.length === 0) {
            showToast('هیچ داده‌ای برای خروجی گرفتن وجود ندارد.', 'error');
            return;
        }

        // Customer view has no stock column to preserve privacy!
        const headers = activeTab === 'customer' 
            ? ["شناسه", "مدل خودرو", "سال ساخت", "نوع فروش", "نحوه پرداخت", "رنگ‌های موجود", "زمان تحویل", "قیمت / پیش‌پرداخت", "وضعیت"]
            : ["شناسه", "مدل خودرو", "سال ساخت", "نوع فروش", "نحوه پرداخت", "رنگ‌های موجود", "زمان تحویل", "قیمت / پیش‌پرداخت", "تعداد موجودی", "وضعیت"];

        const escapeCSV = (value: any): string => {
            const str = String(value ?? '');
            if (str.includes(',') || str.includes('"') || str.includes('\n')) {
                return `"${str.replace(/"/g, '""')}"`;
            }
            return str;
        };

        const csvRows = filteredConditions.map(c => {
            const basicFields = [
                c.id,
                c.car_model,
                c.model,
                c.sale_type,
                c.pay_type,
                c.colors.join(' - '),
                c.delivery_time,
                c.initial_deposit,
            ];

            if (activeTab === 'customer') {
                return [...basicFields, c.status].map(escapeCSV).join(',');
            } else {
                return [...basicFields, c.stock_quantity, c.status].map(escapeCSV).join(',');
            }
        });

        const csvContent = [headers.join(','), ...csvRows].join('\n');
        const bom = new Uint8Array([0xEF, 0xBB, 0xBF]); // UTF-8 BOM for Excel RTL support
        const blob = new Blob([bom, csvContent], { type: 'text/csv;charset=utf-8;' });
        
        const link = document.createElement("a");
        const url = URL.createObjectURL(blob);
        link.setAttribute("href", url);
        const date = new Date().toLocaleDateString('fa-IR').replace(/\//g, '-');
        
        let tabLabel = 'موجودی_انبار';
        if (activeTab === 'transfer') tabLabel = 'موجودی_حواله';
        if (activeTab === 'customer') tabLabel = 'موجودی_مشتریان_بدون_تعداد';

        link.setAttribute("download", `لیست_${tabLabel}_${date}.csv`);
        link.style.visibility = 'hidden';
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
        URL.revokeObjectURL(url);
        
        showToast('خروجی اکسل (CSV) با موفقیت دریافت شد.', 'success');
    };

    return (
        <div className="p-4 lg:p-8 space-y-6 text-right" dir="rtl">
            {/* Header section */}
            <div className="flex flex-col md:flex-row justify-between items-start md:items-center gap-4">
                <div className="space-y-1">
                    <div className="flex items-center gap-2.5">
                        <div className="p-2.5 bg-gradient-to-tr from-indigo-500 to-sky-500 rounded-2xl text-white shadow-md shadow-indigo-100 dark:shadow-none">
                            <Boxes className="w-6 h-6" />
                        </div>
                        <div>
                            <h2 className="text-xl lg:text-2xl font-black text-slate-800 dark:text-white">پنل مدیریت موجودی خودروها</h2>
                            <p className="text-[11px] lg:text-xs text-slate-400 dark:text-slate-500 font-bold">بخش‌بندی موجودی فیزیکی انبار، حواله‌ها و نمای ایمن مشتری بدون اعلام تعداد دقیق</p>
                        </div>
                    </div>
                </div>

                <div className="flex flex-wrap items-center gap-2 w-full md:w-auto">
                    <button
                        onClick={() => setIsCopyModalOpen(true)}
                        disabled={filteredConditions.length === 0}
                        className="flex-1 md:flex-initial bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 font-black px-4 py-2.5 rounded-xl text-xs flex items-center justify-center gap-2 transition-all shadow-sm disabled:opacity-50"
                    >
                        <Copy className="w-4 h-4 text-indigo-500" />
                        {activeTab === 'customer' ? 'کپی نسخه مشتریان (بدون تعداد) 📋' : 'کپی هوشمند آمار 📋'}
                    </button>
                    
                    <button
                        onClick={handleExportCSV}
                        disabled={filteredConditions.length === 0}
                        className="flex-1 md:flex-initial bg-emerald-600 hover:bg-emerald-700 text-white font-black px-4 py-2.5 rounded-xl text-xs flex items-center justify-center gap-2 transition-all shadow-md shadow-emerald-100 dark:shadow-none disabled:opacity-50"
                    >
                        <Download className="w-4 h-4" />
                        خروجی اکسل (CSV)
                    </button>

                    <button
                        onClick={fetchAllData}
                        className="p-2.5 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 rounded-xl transition-all border border-slate-200 dark:border-slate-700"
                        title="بروزرسانی داده‌ها"
                    >
                        <RefreshCw className="w-4 h-4 text-slate-500" />
                    </button>
                </div>
            </div>

            {/* Elegant Tab Selector */}
            <div className="flex flex-wrap p-1 bg-slate-100 dark:bg-slate-900/60 rounded-2xl max-w-4xl border border-slate-200/50 dark:border-slate-800/40 gap-1 md:gap-0">
                <button
                    onClick={() => {
                        setActiveTab('radar');
                        setSearchTerm('');
                    }}
                    className={`flex-1 min-w-[150px] flex items-center justify-center gap-2.5 py-3 px-4 rounded-xl text-xs font-black transition-all ${
                        activeTab === 'radar'
                            ? 'bg-gradient-to-r from-indigo-600 via-sky-600 to-indigo-700 text-white shadow-md shadow-indigo-200 dark:shadow-none'
                            : 'text-slate-500 dark:text-slate-400 hover:text-slate-700 dark:hover:text-slate-300'
                    }`}
                >
                    <Target className={`w-4 h-4 ${activeTab === 'radar' ? 'text-amber-300 animate-pulse' : 'text-indigo-500'}`} />
                    <span>رادار و دستیار هوشمند مدیر 🎯</span>
                </button>

                <button
                    onClick={() => {
                        setActiveTab('warehouse');
                        setSearchTerm('');
                    }}
                    className={`flex-1 min-w-[120px] flex items-center justify-center gap-2.5 py-3 px-4 rounded-xl text-xs font-black transition-all ${
                        activeTab === 'warehouse'
                            ? 'bg-white dark:bg-slate-800 text-indigo-600 dark:text-indigo-400 shadow-sm border border-slate-200/40 dark:border-slate-700/50'
                            : 'text-slate-500 dark:text-slate-400 hover:text-slate-700 dark:hover:text-slate-300'
                    }`}
                >
                    <Building2 className="w-4 h-4" />
                    <span>موجودی انبار و نمایشگاه 🏢</span>
                </button>
                
                <button
                    onClick={() => {
                        setActiveTab('transfer');
                        setSearchTerm('');
                    }}
                    className={`flex-1 min-w-[120px] flex items-center justify-center gap-2.5 py-3 px-4 rounded-xl text-xs font-black transition-all ${
                        activeTab === 'transfer'
                            ? 'bg-white dark:bg-slate-800 text-sky-600 dark:text-sky-400 shadow-sm border border-slate-200/40 dark:border-slate-700/50'
                            : 'text-slate-500 dark:text-slate-400 hover:text-slate-700 dark:hover:text-slate-300'
                    }`}
                >
                    <Ticket className="w-4 h-4" />
                    <span>موجودی حواله 🎫</span>
                </button>

                <button
                    onClick={() => {
                        setActiveTab('customer');
                        setSearchTerm('');
                    }}
                    className={`flex-1 min-w-[120px] flex items-center justify-center gap-2.5 py-3 px-4 rounded-xl text-xs font-black transition-all ${
                        activeTab === 'customer'
                            ? 'bg-white dark:bg-slate-800 text-emerald-600 dark:text-emerald-400 shadow-sm border border-slate-200/40 dark:border-slate-700/50'
                            : 'text-slate-500 dark:text-slate-400 hover:text-slate-700 dark:hover:text-slate-300'
                    }`}
                >
                    <Eye className="w-4 h-4" />
                    <span>لیست موجودی مشتریان 👥 (بدون تعداد)</span>
                </button>
            </div>

            {/* Conditional Rendering: If 'radar' tab is active, show the Dedicated Sales Manager Assistant & Strategic Radar.
               Otherwise, show the specific tab's KPI metrics, filters, and condition inventory table */}
            {activeTab === 'radar' ? (
                <SalesManagerAssistantPanel
                    conditions={conditions}
                    allCarsCatalog={cars}
                    onFilterByModel={(modelName) => setSearchTerm(modelName)}
                    onFilterByStockType={(type) => setStockFilter(type)}
                    currentStockFilter={stockFilter}
                    onStockChange={handleStockChange}
                    onDirectStockChange={handleDirectStockChange}
                    onStatusChange={handleStatusChange}
                    onSwitchTab={(tab) => setActiveTab(tab)}
                    showToast={showToast}
                />
            ) : (
                <>
                    {/* KPI Cards / Statistics dynamic per tab */}
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                        {/* Metric 1 */}
                        <motion.div 
                            layout
                            initial={{ opacity: 0, y: 10 }}
                            animate={{ opacity: 1, y: 0 }}
                            className="bg-white dark:bg-slate-800 p-5 rounded-2xl border border-slate-100 dark:border-slate-700/60 shadow-sm flex items-center justify-between"
                        >
                            <div className="space-y-1.5">
                                <span className="text-[11px] font-black text-slate-400 dark:text-slate-500 block">
                                    {activeTab === 'warehouse' ? 'تیپ‌های نمایشگاه و انبار' : activeTab === 'transfer' ? 'تعداد کل بخشنامه‌های حواله' : 'کل خودروهای قابل ارایه'}
                                </span>
                                <h4 className="text-2xl font-black text-slate-800 dark:text-white font-mono">
                                    {metrics.totalModels.toLocaleString('fa-IR')} <span className="text-xs font-bold text-slate-400">تیپ</span>
                                </h4>
                            </div>
                            <div className="p-3 bg-indigo-50 dark:bg-indigo-950/30 text-indigo-600 dark:text-indigo-400 rounded-2xl">
                                <Layers className="w-6 h-6" />
                            </div>
                        </motion.div>

                        {/* Metric 2 (Hidden or modified for customer tab to hide absolute count) */}
                        {activeTab !== 'customer' ? (
                            <motion.div 
                                layout
                                initial={{ opacity: 0, y: 10 }}
                                animate={{ opacity: 1, y: 0 }}
                                className="bg-white dark:bg-slate-800 p-5 rounded-2xl border border-slate-100 dark:border-slate-700/60 shadow-sm flex items-center justify-between"
                            >
                                <div className="space-y-1.5">
                                    <span className="text-[11px] font-black text-slate-400 dark:text-slate-500 block">
                                        {activeTab === 'warehouse' ? 'مجموع خودروهای انبار' : 'مجموع تعداد حواله قابل واگذاری'}
                                    </span>
                                    <h4 className="text-2xl font-black text-slate-800 dark:text-white font-mono">
                                        {metrics.totalStock.toLocaleString('fa-IR')} <span className="text-xs font-bold text-slate-400">{activeTab === 'warehouse' ? 'دستگاه' : 'فقره'}</span>
                                    </h4>
                                </div>
                                <div className="p-3 bg-emerald-50 dark:bg-emerald-950/30 text-emerald-600 dark:text-emerald-400 rounded-2xl">
                                    <Boxes className="w-6 h-6" />
                                </div>
                            </motion.div>
                        ) : (
                            <motion.div 
                                layout
                                initial={{ opacity: 0, y: 10 }}
                                animate={{ opacity: 1, y: 0 }}
                                className="bg-white dark:bg-slate-800 p-5 rounded-2xl border border-slate-100 dark:border-slate-700/60 shadow-sm flex items-center justify-between"
                            >
                                <div className="space-y-1.5">
                                    <span className="text-[11px] font-black text-slate-400 dark:text-slate-500 block">روش‌های فروش فعال برای مشتری</span>
                                    <h4 className="text-2xl font-black text-emerald-600 font-mono">
                                        {conditions.length.toLocaleString('fa-IR')} <span className="text-xs font-bold text-slate-400">کانال</span>
                                    </h4>
                                </div>
                                <div className="p-3 bg-emerald-50 dark:bg-emerald-950/30 text-emerald-600 dark:text-emerald-400 rounded-2xl">
                                    <CheckCircle2 className="w-6 h-6" />
                                </div>
                            </motion.div>
                        )}

                        {/* Metric 3 */}
                        <motion.div 
                            layout
                            initial={{ opacity: 0, y: 10 }}
                            animate={{ opacity: 1, y: 0 }}
                            className="bg-white dark:bg-slate-800 p-5 rounded-2xl border border-slate-100 dark:border-slate-700/60 shadow-sm flex items-center justify-between"
                        >
                            <div className="space-y-1.5">
                                <span className="text-[11px] font-black text-slate-400 dark:text-slate-500 block">آماده واگذاری / موجود</span>
                                <h4 className="text-2xl font-black text-emerald-600 font-mono font-bold">
                                    {metrics.availableCount.toLocaleString('fa-IR')} <span className="text-xs font-bold text-slate-400">تیپ فعال</span>
                                </h4>
                            </div>
                            <div className="p-3 bg-sky-50 dark:bg-sky-950/30 text-sky-600 dark:text-sky-400 rounded-2xl">
                                <CheckCircle2 className="w-6 h-6" />
                            </div>
                        </motion.div>

                        {/* Metric 4 */}
                        <motion.div 
                            layout
                            initial={{ opacity: 0, y: 10 }}
                            animate={{ opacity: 1, y: 0 }}
                            className="bg-white dark:bg-slate-800 p-5 rounded-2xl border border-slate-100 dark:border-slate-700/60 shadow-sm flex items-center justify-between"
                        >
                            <div className="space-y-1.5">
                                <span className="text-[11px] font-black text-slate-400 dark:text-slate-500 block">اتمام ظرفیت / فروخته شد</span>
                                <h4 className="text-2xl font-black text-rose-500 font-mono">
                                    {(metrics.soldOutCount + metrics.capacityFullCount).toLocaleString('fa-IR')} <span className="text-xs font-bold text-slate-400">مورد</span>
                                </h4>
                            </div>
                            <div className="p-3 bg-rose-50 dark:bg-rose-950/30 text-rose-600 dark:text-rose-400 rounded-2xl">
                                <AlertTriangle className="w-6 h-6" />
                            </div>
                        </motion.div>
                    </div>

                    {/* Filter and Search Panel */}
            <div className="bg-white dark:bg-slate-800 p-4 rounded-2xl border border-slate-100 dark:border-slate-700/60 shadow-sm space-y-4">
                <div className="flex flex-col lg:flex-row gap-3">
                    {/* Search Input */}
                    <div className="flex-1 relative">
                        <Search className="w-4 h-4 text-slate-400 absolute right-3.5 top-1/2 -translate-y-1/2" />
                        <input
                            type="text"
                            value={searchTerm}
                            onChange={(e) => setSearchTerm(e.target.value)}
                            placeholder="جستجو در نام خودرو، برند، جزئیات و ..."
                            className="w-full pr-10 pl-4 py-2 border border-slate-200 dark:border-slate-700 rounded-xl bg-slate-50 dark:bg-slate-900 text-slate-800 dark:text-slate-100 outline-none focus:border-indigo-500 text-xs font-bold"
                        />
                        {searchTerm && (
                            <button 
                                onClick={() => setSearchTerm('')}
                                className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
                            >
                                <X className="w-3.5 h-3.5" />
                            </button>
                        )}
                    </div>

                    {/* Filter Status */}
                    <div className="w-full lg:w-56 relative">
                        <Filter className="w-3.5 h-3.5 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                        <select
                            value={selectedStatus}
                            onChange={(e) => setSelectedStatus(e.target.value as any)}
                            className="w-full pr-9 pl-4 py-2 border border-slate-200 dark:border-slate-700 rounded-xl bg-slate-50 dark:bg-slate-900 text-slate-800 dark:text-slate-100 outline-none text-xs font-bold appearance-none cursor-pointer focus:border-indigo-500"
                        >
                            <option value={ConditionStatus.AVAILABLE}>🟢 فقط خودروهای موجود (پیش‌فرض)</option>
                            <option value="all">همه وضعیت‌ها (شامل تکمیل و ناموجود)</option>
                            <option value={ConditionStatus.CAPACITY_FULL}>🟡 تکمیل ظرفیت</option>
                            <option value={ConditionStatus.SOLD_OUT}>🔴 فروخته شد (عدم موجودی)</option>
                        </select>
                        <ChevronDown className="w-3 h-3 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                    </div>

                    {/* Filter Sale Type (Only useful for customer tab as others are strict) */}
                    {activeTab === 'customer' && (
                        <div className="w-full lg:w-48 relative">
                            <Layers className="w-3.5 h-3.5 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                            <select
                                value={selectedSaleType}
                                onChange={(e) => setSelectedSaleType(e.target.value as any)}
                                className="w-full pr-9 pl-4 py-2 border border-slate-200 dark:border-slate-700 rounded-xl bg-slate-50 dark:bg-slate-900 text-slate-800 dark:text-slate-100 outline-none text-xs font-bold appearance-none cursor-pointer"
                            >
                                <option value="all">همه روش‌های فروش</option>
                                <option value={SaleType.FACTORY_REGISTRATION}>ثبت‌نام کارخانه</option>
                                <option value={SaleType.TRANSFER}>حواله</option>
                                <option value={SaleType.LEASING}>لیزینگی</option>
                                <option value={SaleType.NEW_MARKET}>صفر بازار</option>
                                <option value={SaleType.USED}>کارکرده</option>
                            </select>
                            <ChevronDown className="w-3 h-3 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                        </div>
                    )}
                </div>

                {/* Active Filter Indicators */}
                {(stockFilter !== 'all' || searchTerm || selectedStatus !== ConditionStatus.AVAILABLE || selectedSaleType !== 'all') && (
                    <div className="flex items-center gap-2 pt-2 border-t border-slate-100 dark:border-slate-700/60 flex-wrap text-xs">
                        <span className="text-slate-400 text-[11px] font-bold">فیلترهای فعال:</span>
                        {selectedStatus !== ConditionStatus.AVAILABLE && (
                            <span className="px-2.5 py-1 rounded-lg bg-amber-50 dark:bg-amber-950/40 text-amber-700 dark:text-amber-300 border border-amber-200 dark:border-amber-800 flex items-center gap-1 font-bold">
                                <span>وضعیت: {selectedStatus === 'all' ? 'همه وضعیت‌ها' : selectedStatus}</span>
                                <button onClick={() => setSelectedStatus(ConditionStatus.AVAILABLE)} className="hover:text-rose-500 mr-1" title="بازگشت به فقط خودروهای موجود">
                                    <X className="w-3 h-3" />
                                </button>
                            </span>
                        )}
                        {stockFilter !== 'all' && (
                            <span className="px-2.5 py-1 rounded-lg bg-indigo-50 dark:bg-indigo-950/40 text-indigo-700 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-800 flex items-center gap-1 font-bold">
                                <span>
                                    {stockFilter === 'high_stock' && '🔥 فقط پرموجودی‌ها و اولویت‌های فروش'}
                                    {stockFilter === 'single_unit' && '⚡ فقط آخرین دستگاه‌ها (تک‌موجود)'}
                                    {stockFilter === 'out_of_stock' && '🚫 فقط اتمام موجودی و ناموجود'}
                                </span>
                                <button onClick={() => setStockFilter('all')} className="hover:text-rose-500 mr-1">
                                    <X className="w-3 h-3" />
                                </button>
                            </span>
                        )}
                        {searchTerm && (
                            <span className="px-2.5 py-1 rounded-lg bg-slate-100 dark:bg-slate-700 text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-600 flex items-center gap-1 font-bold">
                                <span>جستجو: {searchTerm}</span>
                                <button onClick={() => setSearchTerm('')} className="hover:text-rose-500 mr-1">
                                    <X className="w-3 h-3" />
                                </button>
                            </span>
                        )}
                        <button
                            onClick={() => {
                                setStockFilter('all');
                                setSearchTerm('');
                                setSelectedSaleType('all');
                                setSelectedStatus(ConditionStatus.AVAILABLE);
                            }}
                            className="text-[11px] font-bold text-rose-500 hover:underline flex items-center gap-1 mr-auto cursor-pointer"
                        >
                            <RotateCcw className="w-3 h-3" />
                            <span>بازنشانی فیلترها (فقط خودروهای موجود)</span>
                        </button>
                    </div>
                )}
            </div>

            {/* View Mode Toolbar & Quick Controls */}
            <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-3 bg-white dark:bg-slate-800 p-3.5 rounded-2xl border border-slate-100 dark:border-slate-700/60 shadow-sm">
                {/* View Mode Switcher */}
                <div className="flex items-center gap-1.5 bg-slate-100 dark:bg-slate-900/80 p-1 rounded-xl border border-slate-200/80 dark:border-slate-700/80">
                    <button
                        onClick={() => setViewMode('grouped')}
                        className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-black transition-all ${
                            viewMode === 'grouped'
                                ? 'bg-indigo-600 text-white shadow-sm'
                                : 'text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-800'
                        }`}
                        title="نمای تجمیعی و دسته‌بندی بر اساس مدل و تیپ خودرو"
                    >
                        <ListTree className="w-3.5 h-3.5" />
                        <span>نمای تجمیعی مدل‌ها (هوشمند)</span>
                    </button>
                    <button
                        onClick={() => setViewMode('table')}
                        className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-black transition-all ${
                            viewMode === 'table'
                                ? 'bg-indigo-600 text-white shadow-sm'
                                : 'text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-800'
                        }`}
                        title="نمای جدولی ساده کل بخشنامه‌ها"
                    >
                        <TableIcon className="w-3.5 h-3.5" />
                        <span>نمای جدولی ساده</span>
                    </button>
                </div>

                {/* Quick actions & stats */}
                <div className="flex items-center gap-3 w-full sm:w-auto justify-between sm:justify-end">
                    {viewMode === 'grouped' && (
                        <div className="flex items-center gap-2">
                            <button
                                onClick={() => setAllExpanded(true)}
                                className="px-2.5 py-1 rounded-lg text-[11px] font-bold bg-slate-100 dark:bg-slate-700/60 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 transition-colors"
                            >
                                باز کردن همه
                            </button>
                            <button
                                onClick={() => setAllExpanded(false)}
                                className="px-2.5 py-1 rounded-lg text-[11px] font-bold bg-slate-100 dark:bg-slate-700/60 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 transition-colors"
                            >
                                بستن همه
                            </button>
                        </div>
                    )}

                    <div className="text-[11px] font-bold text-slate-500 dark:text-slate-400 font-mono flex items-center gap-1.5">
                        <span className="text-indigo-600 dark:text-indigo-400 font-black">{groupedConditions.length.toLocaleString('fa-IR')}</span>
                        <span>مدل خودرو</span>
                        <span>|</span>
                        <span className="text-emerald-600 dark:text-emerald-400 font-black">{filteredConditions.length.toLocaleString('fa-IR')}</span>
                        <span>شرایط فروش</span>
                    </div>
                </div>
            </div>

            {/* GROUPED VIEW (تجمیع بر اساس مدل و تیپ خودرو) */}
            {viewMode === 'grouped' && (
                <div className="space-y-4">
                    {groupedConditions.map((group) => {
                        const isExpanded = expandedGroups[group.carModel] !== undefined ? expandedGroups[group.carModel] : true;

                        return (
                            <div 
                                key={group.carModel} 
                                className="bg-white dark:bg-slate-800 rounded-2xl border border-slate-200/80 dark:border-slate-700/60 shadow-sm overflow-hidden transition-all"
                            >
                                {/* Group Header Accordion Bar */}
                                <div
                                    onClick={() => toggleGroup(group.carModel)}
                                    className="p-4 bg-slate-50/75 dark:bg-slate-900/50 hover:bg-slate-100/80 dark:hover:bg-slate-900/80 cursor-pointer flex flex-col md:flex-row md:items-center justify-between gap-3 border-b border-slate-100 dark:border-slate-700/60 transition-colors select-none"
                                >
                                    {/* Left (RTL Right): Car Model Info and Badges */}
                                    <div className="flex items-center gap-3 flex-wrap">
                                        <div className={`w-9 h-9 rounded-xl flex items-center justify-center font-bold ${
                                            activeTab === 'warehouse' 
                                                ? 'bg-indigo-100 dark:bg-indigo-950/60 text-indigo-600 dark:text-indigo-400' 
                                                : activeTab === 'transfer'
                                                ? 'bg-sky-100 dark:bg-sky-950/60 text-sky-600 dark:text-sky-400'
                                                : 'bg-emerald-100 dark:bg-emerald-950/60 text-emerald-600 dark:text-emerald-400'
                                        }`}>
                                            <CarIcon className="w-5 h-5" />
                                        </div>

                                        <div>
                                            <div className="flex items-center gap-2 flex-wrap">
                                                <h3 className="font-black text-slate-900 dark:text-white text-base">
                                                    {group.carModel}
                                                </h3>

                                                {/* Variant Count Badge */}
                                                <span className="px-2 py-0.5 rounded-lg text-[10px] font-black bg-indigo-50 dark:bg-indigo-950/40 text-indigo-700 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-800 flex items-center gap-1">
                                                    <Layers className="w-3 h-3" />
                                                    <span>{group.totalConditions.toLocaleString('fa-IR')} بخشنامه / روش فروش</span>
                                                </span>

                                                {/* Model Years Badge */}
                                                {group.modelYears.length > 0 && (
                                                    <span className="px-2 py-0.5 rounded-lg text-[10px] font-bold bg-slate-100 dark:bg-slate-700/60 text-slate-600 dark:text-slate-300 font-mono">
                                                        سال {group.modelYears.map(y => y.toLocaleString('fa-IR', { useGrouping: false })).join('، ')}
                                                    </span>
                                                )}

                                                {/* Single Unit Alert */}
                                                {group.hasSingleUnit && (
                                                    <span className="px-2 py-0.5 rounded-lg text-[10px] font-black bg-gradient-to-r from-amber-500/20 via-orange-500/20 to-amber-500/20 text-amber-700 dark:text-amber-300 border border-amber-400/50 flex items-center gap-1 shadow-sm">
                                                        <Zap className="w-3 h-3 text-amber-500 fill-amber-500 animate-pulse" />
                                                        <span>تک‌موجود / آخرین دستگاه</span>
                                                    </span>
                                                )}

                                                {/* High Stock Alert */}
                                                {group.hasHighStock && (
                                                    <span className="px-2 py-0.5 rounded-lg text-[10px] font-black bg-rose-50 dark:bg-rose-950/40 text-rose-700 dark:text-rose-300 border border-rose-200 dark:border-rose-800 flex items-center gap-1">
                                                        <Flame className="w-3 h-3 text-rose-500" />
                                                        <span>اولویت فروش (انباشت موجودی)</span>
                                                    </span>
                                                )}

                                                {/* All Sold Out Badge */}
                                                {group.isAllSoldOut && (
                                                    <span className="px-2 py-0.5 rounded-lg text-[10px] font-black bg-rose-50 dark:bg-rose-950/40 text-rose-600 dark:text-rose-400 border border-rose-200 dark:border-rose-800">
                                                        اتمام موجودی
                                                    </span>
                                                )}
                                            </div>

                                            {/* Subtitle with Colors & Sale Types Summary */}
                                            <div className="flex items-center gap-2 mt-1 text-[11px] text-slate-500 dark:text-slate-400 flex-wrap">
                                                {group.saleTypes.length > 0 && (
                                                    <span className="font-bold">
                                                        روش‌های عرضه: {group.saleTypes.join(' | ')}
                                                    </span>
                                                )}
                                                {group.allColors.length > 0 && (
                                                    <>
                                                        <span>•</span>
                                                        <span className="flex items-center gap-1">
                                                            <span>🎨 رنگ‌ها:</span>
                                                            <span className="font-bold text-slate-700 dark:text-slate-300">{group.allColors.join('، ')}</span>
                                                        </span>
                                                    </>
                                                )}
                                            </div>
                                        </div>
                                    </div>

                                    {/* Right (RTL Left): Total Stock & Expand Chevron */}
                                    <div className="flex items-center gap-3 justify-between md:justify-end">
                                        {/* Total Stock Badge */}
                                        {activeTab !== 'customer' ? (
                                            <div className={`px-3.5 py-1.5 rounded-xl font-mono flex items-center gap-1.5 border shadow-sm ${
                                                group.totalStock > 0
                                                    ? 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-300'
                                                    : 'bg-slate-100 dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-500'
                                            }`}>
                                                <Boxes className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                                                <span className="text-xs font-bold">مجموع موجودی تیپ:</span>
                                                <span className="text-sm font-black">{group.totalStock.toLocaleString('fa-IR')}</span>
                                                <span className="text-xs">دستگاه</span>
                                            </div>
                                        ) : (
                                            <div className="px-3 py-1 rounded-xl bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-800 text-emerald-700 dark:text-emerald-300 text-xs font-bold flex items-center gap-1.5">
                                                <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500" />
                                                <span>{group.totalConditions.toLocaleString('fa-IR')} طرح فروش فعال</span>
                                            </div>
                                        )}

                                        {/* Expand/Collapse Toggle Button */}
                                        <div className="w-8 h-8 rounded-xl bg-slate-200/70 dark:bg-slate-800 flex items-center justify-center text-slate-600 dark:text-slate-300 transition-transform">
                                            {isExpanded ? (
                                                <ChevronUp className="w-4 h-4" />
                                            ) : (
                                                <ChevronDown className="w-4 h-4" />
                                            )}
                                        </div>
                                    </div>
                                </div>

                                {/* Group Body: Nested Conditions Table */}
                                <AnimatePresence initial={false}>
                                    {isExpanded && (
                                        <motion.div
                                            initial={{ height: 0, opacity: 0 }}
                                            animate={{ height: 'auto', opacity: 1 }}
                                            exit={{ height: 0, opacity: 0 }}
                                            transition={{ duration: 0.2 }}
                                            className="overflow-x-auto"
                                        >
                                            <table className="w-full text-right border-collapse min-w-[900px]">
                                                <thead>
                                                    <tr className="bg-slate-100/60 dark:bg-slate-900/60 border-b border-slate-200/80 dark:border-slate-700/60 text-slate-500 dark:text-slate-400 font-bold text-[10px] uppercase">
                                                        <th className="p-3">شناسه بخشنامه</th>
                                                        <th className="p-3">سال ساخت</th>
                                                        <th className="p-3">نوع عرضه / فروش</th>
                                                        <th className="p-3">نحوه پرداخت</th>
                                                        <th className="p-3">رنگ‌های عرضه شده</th>
                                                        <th className="p-3">زمان تحویل</th>
                                                        <th className="p-3">قیمت / پیش‌پرداخت</th>
                                                        {activeTab !== 'customer' && (
                                                            <th className="p-3 text-center min-w-[150px]">تعداد موجودی</th>
                                                        )}
                                                        <th className="p-3 min-w-[130px]">{activeTab === 'customer' ? 'وضعیت عرضه' : 'مدیریت وضعیت'}</th>
                                                    </tr>
                                                </thead>
                                                <tbody className="divide-y divide-slate-100 dark:divide-slate-700/40 text-xs text-slate-700 dark:text-slate-300 font-medium">
                                                    {group.conditions.map((condition) => {
                                                        const isAvailable = condition.status === ConditionStatus.AVAILABLE;
                                                        const isCapacityFull = condition.status === ConditionStatus.CAPACITY_FULL;
                                                        const isSoldOut = condition.status === ConditionStatus.SOLD_OUT;
                                                        const isSingle = condition.stock_quantity === 1 && isAvailable;
                                                        const isHigh = (condition.stock_quantity || 0) >= 3 && isAvailable;

                                                        return (
                                                            <React.Fragment key={condition.id}>
                                                            <tr 
                                                                className="hover:bg-slate-50/70 dark:hover:bg-slate-900/30 transition-colors"
                                                            >
                                                                {/* ID & Description */}
                                                                <td className="p-3">
                                                                    <div className="space-y-1">
                                                                        <div className="flex items-center gap-1.5 flex-wrap">
                                                                            <span className="font-mono font-bold text-slate-500 text-[11px]">
                                                                                #{condition.id}
                                                                            </span>
                                                                            {(condition.descriptions || (activeTab !== 'customer' && canSeePartnerNotes && condition.partner_notes) || (activeTab !== 'customer' && canSeeOwnerInfo && (condition.owner_name || condition.contract_status || condition.attorney_status || condition.owner_notes))) && (
                                                                                <button
                                                                                    type="button"
                                                                                    onClick={() => setExpandedDetailId(expandedDetailId === condition.id ? null : condition.id)}
                                                                                    className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-indigo-50 text-indigo-700 dark:bg-indigo-950/50 dark:text-indigo-300 hover:bg-indigo-100 transition cursor-pointer"
                                                                                >
                                                                                    {expandedDetailId === condition.id ? 'بستن جزئیات' : descriptionHasTable(condition.descriptions) || (activeTab !== 'customer' && canSeePartnerNotes && descriptionHasTable(condition.partner_notes)) ? 'مشاهده جدول' : 'جزئیات'}
                                                                                </button>
                                                                            )}
                                                                        </div>
                                                                        {condition.descriptions && (
                                                                            <div className="text-[10px] text-slate-400 line-clamp-1 max-w-[200px]">
                                                                                {getDescriptionPreview(condition.descriptions, 80)}
                                                                            </div>
                                                                        )}
                                                                        {activeTab !== 'customer' && canSeeOwnerInfo && condition.owner_name && (
                                                                            <div className="flex flex-wrap gap-1">
                                                                                <span className="text-[9px] px-1.5 py-0.5 rounded bg-sky-100 text-sky-800 dark:bg-sky-950/60 dark:text-sky-300 font-bold">
                                                                                    مالک: {condition.owner_name}
                                                                                </span>
                                                                                {condition.contract_status && (
                                                                                    <span className="text-[9px] px-1.5 py-0.5 rounded bg-slate-100 text-slate-700 dark:bg-slate-700 dark:text-slate-200 font-bold">
                                                                                        قولنامه: {condition.contract_status}
                                                                                    </span>
                                                                                )}
                                                                                {condition.attorney_status && (
                                                                                    <span className="text-[9px] px-1.5 py-0.5 rounded bg-slate-100 text-slate-700 dark:bg-slate-700 dark:text-slate-200 font-bold">
                                                                                        وکالت: {condition.attorney_status}
                                                                                    </span>
                                                                                )}
                                                                            </div>
                                                                        )}
                                                                    </div>
                                                                </td>

                                                                {/* Model Year */}
                                                                <td className="p-3 font-mono font-bold text-slate-700 dark:text-slate-200">
                                                                    {condition.model ? condition.model.toLocaleString('fa-IR', { useGrouping: false }) : '-'}
                                                                </td>

                                                                {/* Sale Type */}
                                                                <td className="p-3">
                                                                    <span className={`px-2 py-0.5 rounded-lg text-[10px] font-black ${
                                                                        condition.sale_type === SaleType.TRANSFER
                                                                            ? 'bg-amber-50 dark:bg-amber-950/40 text-amber-700 dark:text-amber-300 border border-amber-200 dark:border-amber-800'
                                                                            : condition.sale_type === SaleType.USED
                                                                            ? 'bg-purple-50 dark:bg-purple-950/40 text-purple-700 dark:text-purple-300 border border-purple-200 dark:border-purple-800'
                                                                            : 'bg-indigo-50 dark:bg-indigo-950/40 text-indigo-700 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-800'
                                                                    }`}>
                                                                        {condition.sale_type}
                                                                    </span>
                                                                </td>

                                                                {/* Pay Type */}
                                                                <td className="p-3">
                                                                    <span className={`px-2 py-0.5 rounded-lg text-[10px] font-black ${
                                                                        condition.pay_type === PayType.CASH 
                                                                            ? 'bg-emerald-50 dark:bg-emerald-950/20 text-emerald-600 dark:text-emerald-400' 
                                                                            : 'bg-amber-50 dark:bg-amber-950/20 text-amber-600 dark:text-amber-400'
                                                                    }`}>
                                                                        {condition.pay_type}
                                                                    </span>
                                                                </td>

                                                                {/* Colors */}
                                                                <td className="p-3">
                                                                    {condition.colors && condition.colors.length > 0 ? (
                                                                        <div className="flex flex-wrap gap-1 max-w-[160px]">
                                                                            {condition.colors.map((color, idx) => (
                                                                                <span key={idx} className="bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 px-1.5 py-0.5 rounded text-[9px] font-bold text-slate-600 dark:text-slate-300">
                                                                                    {color}
                                                                                </span>
                                                                            ))}
                                                                        </div>
                                                                    ) : (
                                                                        <span className="text-slate-400">-</span>
                                                                    )}
                                                                </td>

                                                                {/* Delivery Time */}
                                                                <td className="p-3 text-slate-600 dark:text-slate-300 font-bold text-[11px]">
                                                                    {condition.delivery_time || '-'}
                                                                </td>

                                                                {/* Price / Initial deposit */}
                                                                <td className="p-3 font-mono font-black text-slate-900 dark:text-white text-xs">
                                                                    {condition.initial_deposit 
                                                                        ? `${condition.initial_deposit.toLocaleString('fa-IR')} تومان`
                                                                        : 'نامشخص'
                                                                    }
                                                                </td>

                                                                {/* Stock Quantity Controls */}
                                                                {activeTab !== 'customer' && (
                                                                    <td className="p-3 text-center">
                                                                        <div className="inline-flex items-center gap-1 bg-slate-100 dark:bg-slate-900 p-1 rounded-xl border border-slate-200 dark:border-slate-700" dir="ltr">
                                                                            <button
                                                                                onClick={() => handleStockChange(condition, 1)}
                                                                                className="w-6 h-6 bg-white dark:bg-slate-800 hover:bg-emerald-500 hover:text-white border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 rounded-lg flex items-center justify-center transition-all cursor-pointer shadow-xs"
                                                                                title="افزایش ۱ دستگاه"
                                                                            >
                                                                                <Plus className="w-3 h-3" />
                                                                            </button>
                                                                            
                                                                            <input
                                                                                type="text"
                                                                                value={condition.stock_quantity === 0 ? '0' : condition.stock_quantity}
                                                                                onChange={(e) => handleDirectStockChange(condition, e.target.value)}
                                                                                className="w-10 py-0.5 border-none bg-transparent text-slate-900 dark:text-slate-100 outline-none text-center font-mono font-black text-xs"
                                                                            />

                                                                            <button
                                                                                onClick={() => handleStockChange(condition, -1)}
                                                                                disabled={condition.stock_quantity <= 0}
                                                                                className="w-6 h-6 bg-white dark:bg-slate-800 hover:bg-rose-500 hover:text-white border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 rounded-lg flex items-center justify-center transition-all cursor-pointer shadow-xs disabled:opacity-40 disabled:pointer-events-none"
                                                                                title="کاهش ۱ دستگاه"
                                                                            >
                                                                                <Minus className="w-3 h-3" />
                                                                            </button>
                                                                        </div>
                                                                    </td>
                                                                )}

                                                                {/* Status */}
                                                                <td className="p-3">
                                                                    {activeTab === 'customer' ? (
                                                                        <span className={`px-2.5 py-1 rounded-full text-[10px] font-black inline-flex items-center gap-1 ${
                                                                            isAvailable 
                                                                                ? 'bg-emerald-50 dark:bg-emerald-950/20 text-emerald-600 dark:text-emerald-400' 
                                                                                : isCapacityFull
                                                                                    ? 'bg-amber-50 dark:bg-amber-950/20 text-amber-600 dark:text-amber-400'
                                                                                    : 'bg-rose-50 dark:bg-rose-950/20 text-rose-600 dark:text-rose-400'
                                                                        }`}>
                                                                            <span className={`w-1.5 h-1.5 rounded-full ${
                                                                                isAvailable ? 'bg-emerald-500' : isCapacityFull ? 'bg-amber-500' : 'bg-rose-500'
                                                                            }`}></span>
                                                                            {condition.status}
                                                                        </span>
                                                                    ) : (
                                                                        <div className="relative">
                                                                            <select
                                                                                value={condition.status}
                                                                                onChange={(e) => handleStatusChange(condition, e.target.value as ConditionStatus)}
                                                                                className={`px-2 py-1 rounded-lg text-[10px] font-black border-none outline-none cursor-pointer appearance-none ${
                                                                                    isAvailable 
                                                                                        ? 'bg-emerald-100 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-400' 
                                                                                        : isCapacityFull
                                                                                            ? 'bg-amber-100 dark:bg-amber-950/40 text-amber-700 dark:text-amber-400'
                                                                                            : 'bg-rose-100 dark:bg-rose-950/40 text-rose-700 dark:text-rose-400'
                                                                                }`}
                                                                            >
                                                                                <option value={ConditionStatus.AVAILABLE}>🟢 موجود</option>
                                                                                <option value={ConditionStatus.CAPACITY_FULL}>🟡 تکمیل ظرفیت</option>
                                                                                <option value={ConditionStatus.SOLD_OUT}>🔴 فروخته شد</option>
                                                                            </select>
                                                                        </div>
                                                                    )}
                                                                </td>
                                                            </tr>
                                                            {expandedDetailId === condition.id && (
                                                                <tr key={`${condition.id}-detail`} className="bg-slate-50/90 dark:bg-slate-900/60">
                                                                    <td colSpan={activeTab === 'customer' ? 8 : 9} className="p-4 space-y-3">
                                                                        {activeTab !== 'customer' && canSeeOwnerInfo && (condition.owner_name || condition.contract_status || condition.attorney_status || condition.owner_notes) && (
                                                                            <div className="p-3 rounded-xl bg-sky-50/70 dark:bg-sky-950/25 border border-sky-200 dark:border-sky-800/50 space-y-1.5">
                                                                                <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px]">
                                                                                    {condition.owner_name && <span className="font-black text-sky-800 dark:text-sky-300">مالک: {condition.owner_name}</span>}
                                                                                    {condition.owner_phone && <span className="font-mono text-slate-700 dark:text-slate-200">{condition.owner_phone}</span>}
                                                                                    {condition.contract_status && <span className="font-bold text-slate-700 dark:text-slate-200">قولنامه: {condition.contract_status}</span>}
                                                                                    {condition.attorney_status && <span className="font-bold text-slate-700 dark:text-slate-200">وکالتنامه: {condition.attorney_status}</span>}
                                                                                    <span className="text-[9px] px-1.5 py-0.5 rounded bg-rose-100 text-rose-700 dark:bg-rose-950/60 dark:text-rose-300 font-bold">فقط پرسنل فروش</span>
                                                                                </div>
                                                                                {condition.owner_notes && <RichDescription content={condition.owner_notes} compact />}
                                                                            </div>
                                                                        )}
                                                                        {condition.descriptions && (
                                                                            <div>
                                                                                <div className="text-[11px] font-bold text-indigo-700 dark:text-indigo-300 mb-1">
                                                                                    توضیحات بخشنامه ({condition.car_model}):
                                                                                </div>
                                                                                <RichDescription content={condition.descriptions} compact />
                                                                            </div>
                                                                        )}
                                                                        {activeTab !== 'customer' && canSeePartnerNotes && condition.partner_notes && (
                                                                            <div className="p-3 rounded-xl bg-amber-50/70 dark:bg-amber-950/25 border border-amber-200 dark:border-amber-800/50">
                                                                                <div className="text-[11px] font-black text-amber-800 dark:text-amber-300 mb-1">
                                                                                    توضیحات ویژه همکار (فقط همکاران و پرسنل فروش):
                                                                                </div>
                                                                                <RichDescription content={condition.partner_notes} compact />
                                                                            </div>
                                                                        )}
                                                                    </td>
                                                                </tr>
                                                            )}
                                                            </React.Fragment>
                                                        );
                                                    })}
                                                </tbody>
                                            </table>
                                        </motion.div>
                                    )}
                                </AnimatePresence>
                            </div>
                        );
                    })}

                    {groupedConditions.length === 0 && (
                        <div className="bg-white dark:bg-slate-800 rounded-2xl border border-slate-100 dark:border-slate-700/60 p-12 text-center text-slate-400 dark:text-slate-500 font-bold">
                            <Boxes className="w-12 h-12 text-slate-300 dark:text-slate-700 mx-auto mb-3" />
                            هیچ خودرویی با فیلترهای کنونی در این بخش یافت نشد.
                        </div>
                    )}
                </div>
            )}

            {/* FLAT TABLE VIEW (نمای جدولی ساده) */}
            {viewMode === 'table' && (
                <div className="bg-white dark:bg-slate-800 rounded-2xl border border-slate-100 dark:border-slate-700/60 shadow-sm overflow-hidden">
                    <div className="overflow-x-auto">
                        <table className="w-full text-right border-collapse min-w-[1000px]">
                            <thead>
                                <tr className="bg-slate-50/75 dark:bg-slate-900/40 border-b border-slate-100 dark:border-slate-700 text-slate-400 dark:text-slate-500 font-bold text-[11px] uppercase tracking-wider">
                                    <th onClick={() => handleSort('car_model')} className="p-4 cursor-pointer hover:bg-slate-100 dark:hover:bg-slate-800/40 transition-colors">
                                        <div className="flex items-center gap-1.5 justify-start">
                                            <span>مدل و تیپ خودرو</span>
                                            <ArrowUpDown className="w-3 h-3" />
                                        </div>
                                    </th>
                                    <th onClick={() => handleSort('model')} className="p-4 cursor-pointer hover:bg-slate-100 dark:hover:bg-slate-800/40 transition-colors">
                                        <div className="flex items-center gap-1.5 justify-start">
                                            <span>سال ساخت</span>
                                            <ArrowUpDown className="w-3 h-3" />
                                        </div>
                                    </th>
                                    <th className="p-4">نوع عرضه / فروش</th>
                                    <th className="p-4">نحوه پرداخت</th>
                                    <th className="p-4">رنگ‌های عرضه شده</th>
                                    <th className="p-4">زمان تحویل</th>
                                    <th onClick={() => handleSort('initial_deposit')} className="p-4 cursor-pointer hover:bg-slate-100 dark:hover:bg-slate-800/40 transition-colors">
                                        <div className="flex items-center gap-1.5 justify-start">
                                            <span>قیمت / پیش‌پرداخت</span>
                                            <ArrowUpDown className="w-3 h-3" />
                                        </div>
                                    </th>
                                    
                                    {/* Omit Stock Column completely in Customer facing Tab */}
                                    {activeTab !== 'customer' && (
                                        <th onClick={() => handleSort('stock_quantity')} className="p-4 cursor-pointer hover:bg-slate-100 dark:hover:bg-slate-800/40 transition-colors min-w-[160px]">
                                            <div className="flex items-center gap-1.5 justify-start">
                                                <span>موجودی انبار</span>
                                                <ArrowUpDown className="w-3 h-3" />
                                            </div>
                                        </th>
                                    )}

                                    <th className="p-4 min-w-[140px]">{activeTab === 'customer' ? 'وضعیت عرضه' : 'مدیریت وضعیت'}</th>
                                </tr>
                            </thead>
                            <tbody className="divide-y divide-slate-100 dark:divide-slate-700/40 text-xs text-slate-700 dark:text-slate-300 font-medium">
                                {filteredConditions.map((condition) => {
                                    const isAvailable = condition.status === ConditionStatus.AVAILABLE;
                                    const isCapacityFull = condition.status === ConditionStatus.CAPACITY_FULL;
                                    const isSoldOut = condition.status === ConditionStatus.SOLD_OUT;
                                    const isSingleUnit = condition.stock_quantity === 1 && isAvailable;
                                    const isHighStock = (condition.stock_quantity || 0) >= 3 && isAvailable;

                                    return (
                                        <React.Fragment key={condition.id}>
                                        <tr className="hover:bg-slate-50/50 dark:hover:bg-slate-900/20 transition-colors">
                                            {/* Car Model with Smart Badges */}
                                            <td className="p-4">
                                                <div className="space-y-1">
                                                    <div className="font-black text-slate-900 dark:text-white flex items-center gap-2 flex-wrap">
                                                        <span className={`w-1.5 h-1.5 rounded-full ${
                                                            activeTab === 'warehouse' ? 'bg-indigo-500' : activeTab === 'transfer' ? 'bg-sky-500' : 'bg-emerald-500'
                                                        }`}></span>
                                                        <span>{condition.car_model}</span>

                                                        {/* Single Unit Alert (آخرین دستگاه) */}
                                                        {isSingleUnit && (
                                                            <span className="px-2 py-0.5 rounded-lg text-[10px] font-black bg-gradient-to-r from-amber-500/20 via-orange-500/20 to-amber-500/20 text-amber-700 dark:text-amber-300 border border-amber-400/50 flex items-center gap-1 shadow-sm">
                                                                <Zap className="w-3 h-3 text-amber-500 fill-amber-500 animate-pulse" />
                                                                <span>آخرین دستگاه (تک‌موجود)</span>
                                                            </span>
                                                        )}

                                                        {/* High Stock Alert (اولویت فروش مدیر) */}
                                                        {isHighStock && (
                                                            <span className="px-2 py-0.5 rounded-lg text-[10px] font-black bg-indigo-50 dark:bg-indigo-950/40 text-indigo-700 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-800 flex items-center gap-1">
                                                                <Flame className="w-3 h-3 text-rose-500" />
                                                                <span>اولویت فروش</span>
                                                            </span>
                                                        )}

                                                        {/* Sold Out Badge */}
                                                        {isSoldOut && (
                                                            <span className="px-2 py-0.5 rounded-lg text-[10px] font-black bg-rose-50 dark:bg-rose-950/40 text-rose-600 dark:text-rose-400 border border-rose-200 dark:border-rose-800">
                                                                اتمام موجودی
                                                            </span>
                                                        )}

                                                        {(condition.descriptions || (activeTab !== 'customer' && canSeePartnerNotes && condition.partner_notes) || (activeTab !== 'customer' && canSeeOwnerInfo && (condition.owner_name || condition.contract_status || condition.attorney_status || condition.owner_notes))) && (
                                                            <button
                                                                type="button"
                                                                onClick={() => setExpandedDetailId(expandedDetailId === condition.id ? null : condition.id)}
                                                                className="text-[10px] font-bold px-2 py-0.5 rounded-lg bg-indigo-50 text-indigo-700 dark:bg-indigo-950/50 dark:text-indigo-300 hover:bg-indigo-100 transition cursor-pointer"
                                                            >
                                                                {expandedDetailId === condition.id ? 'بستن جزئیات' : descriptionHasTable(condition.descriptions) ? 'مشاهده جدول' : 'جزئیات'}
                                                            </button>
                                                        )}
                                                    </div>
                                                    {activeTab !== 'customer' && canSeeOwnerInfo && (condition.owner_name || condition.contract_status || condition.attorney_status) && (
                                                        <div className="flex flex-wrap gap-1 pt-0.5">
                                                            {condition.owner_name && (
                                                                <span className="text-[9px] px-1.5 py-0.5 rounded bg-sky-100 text-sky-800 dark:bg-sky-950/60 dark:text-sky-300 font-bold">
                                                                    مالک: {condition.owner_name}
                                                                </span>
                                                            )}
                                                            {condition.contract_status && (
                                                                <span className="text-[9px] px-1.5 py-0.5 rounded bg-slate-100 text-slate-700 dark:bg-slate-700 dark:text-slate-200 font-bold">
                                                                    قولنامه: {condition.contract_status}
                                                                </span>
                                                            )}
                                                            {condition.attorney_status && (
                                                                <span className="text-[9px] px-1.5 py-0.5 rounded bg-slate-100 text-slate-700 dark:bg-slate-700 dark:text-slate-200 font-bold">
                                                                    وکالت: {condition.attorney_status}
                                                                </span>
                                                            )}
                                                        </div>
                                                    )}
                                                </div>
                                            </td>
                                            
                                            {/* Model Year */}
                                            <td className="p-4 font-mono font-bold text-slate-500">
                                                {condition.model ? condition.model.toLocaleString('fa-IR', { useGrouping: false }) : '-'}
                                            </td>

                                            {/* Sale Type */}
                                            <td className="p-4">
                                                <span className="px-2.5 py-1 bg-slate-100 dark:bg-slate-700/60 text-slate-600 dark:text-slate-300 rounded-lg text-[10px] font-black">
                                                    {condition.sale_type}
                                                </span>
                                            </td>

                                            {/* Pay Type */}
                                            <td className="p-4">
                                                <span className={`px-2.5 py-1 rounded-lg text-[10px] font-black ${
                                                    condition.pay_type === PayType.CASH 
                                                        ? 'bg-emerald-50 dark:bg-emerald-950/20 text-emerald-600 dark:text-emerald-400' 
                                                        : 'bg-amber-50 dark:bg-amber-950/20 text-amber-600 dark:text-amber-400'
                                                }`}>
                                                    {condition.pay_type}
                                                </span>
                                            </td>

                                            {/* Colors */}
                                            <td className="p-4">
                                                {condition.colors && condition.colors.length > 0 ? (
                                                    <div className="flex flex-wrap gap-1 max-w-xs">
                                                        {condition.colors.map((color, idx) => (
                                                            <span key={idx} className="bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 px-1.5 py-0.5 rounded text-[9px] font-bold text-slate-500 dark:text-slate-400">
                                                                {color}
                                                            </span>
                                                        ))}
                                                    </div>
                                                ) : (
                                                    <span className="text-slate-400">-</span>
                                                )}
                                            </td>

                                            {/* Delivery Time */}
                                            <td className="p-4 text-slate-500 font-bold">
                                                {condition.delivery_time || '-'}
                                            </td>

                                            {/* Initial Deposit / Price */}
                                            <td className="p-4 font-mono font-black text-slate-900 dark:text-white">
                                                {condition.initial_deposit 
                                                    ? `${condition.initial_deposit.toLocaleString('fa-IR')} تومان`
                                                    : 'نامشخص'
                                                }
                                            </td>

                                            {/* INTERACTIVE STOCK COUNTER (ONLY in admin/staff tabs, hidden in Customer view) */}
                                            {activeTab !== 'customer' && (
                                                <td className="p-4">
                                                    <div className="flex items-center gap-1.5" dir="ltr">
                                                        <button
                                                            onClick={() => handleStockChange(condition, 1)}
                                                            className="w-7 h-7 bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-600 dark:text-slate-300 rounded-lg flex items-center justify-center transition-all hover:scale-105 active:scale-95 cursor-pointer"
                                                        >
                                                            <Plus className="w-3.5 h-3.5" />
                                                        </button>
                                                        
                                                        <input
                                                            type="text"
                                                            value={condition.stock_quantity === 0 ? '0' : condition.stock_quantity}
                                                            onChange={(e) => handleDirectStockChange(condition, e.target.value)}
                                                            className="w-12 py-1 border border-slate-200 dark:border-slate-700 rounded-lg bg-slate-50 dark:bg-slate-900 text-slate-800 dark:text-slate-100 outline-none text-center font-mono font-black text-xs"
                                                        />

                                                        <button
                                                            onClick={() => handleStockChange(condition, -1)}
                                                            disabled={condition.stock_quantity <= 0}
                                                            className="w-7 h-7 bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-600 dark:text-slate-300 rounded-lg flex items-center justify-center transition-all hover:scale-105 active:scale-95 disabled:opacity-50 disabled:pointer-events-none cursor-pointer"
                                                        >
                                                            <Minus className="w-3.5 h-3.5" />
                                                        </button>
                                                    </div>
                                                </td>
                                            )}

                                            {/* STATUS BADGE (Interactive in admin tabs, clean static view-only in customer tab) */}
                                            <td className="p-4">
                                                {activeTab === 'customer' ? (
                                                    <span className={`px-3 py-1.5 rounded-full text-[10px] font-black inline-flex items-center gap-1 ${
                                                        isAvailable 
                                                            ? 'bg-emerald-50 dark:bg-emerald-950/20 text-emerald-600 dark:text-emerald-400' 
                                                            : isCapacityFull
                                                                ? 'bg-amber-50 dark:bg-amber-950/20 text-amber-600 dark:text-amber-400'
                                                                : 'bg-rose-50 dark:bg-rose-950/20 text-rose-600 dark:text-rose-400'
                                                    }`}>
                                                        <span className={`w-1.5 h-1.5 rounded-full ${
                                                            isAvailable ? 'bg-emerald-500' : isCapacityFull ? 'bg-amber-500' : 'bg-rose-500'
                                                        }`}></span>
                                                        {condition.status}
                                                    </span>
                                                ) : (
                                                    <div className="relative">
                                                        <select
                                                            value={condition.status}
                                                            onChange={(e) => handleStatusChange(condition, e.target.value as ConditionStatus)}
                                                            className={`px-2 py-1 rounded-lg text-[10px] font-black border-none outline-none cursor-pointer appearance-none ${
                                                                isAvailable 
                                                                    ? 'bg-emerald-100 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-400' 
                                                                : isCapacityFull
                                                                    ? 'bg-amber-100 dark:bg-amber-950/40 text-amber-700 dark:text-amber-400'
                                                                    : 'bg-rose-100 dark:bg-rose-950/40 text-rose-700 dark:text-rose-400'
                                                            }`}
                                                        >
                                                            <option value={ConditionStatus.AVAILABLE}>🟢 موجود</option>
                                                            <option value={ConditionStatus.CAPACITY_FULL}>🟡 تکمیل ظرفیت</option>
                                                            <option value={ConditionStatus.SOLD_OUT}>🔴 فروخته شد</option>
                                                        </select>
                                                    </div>
                                                )}
                                            </td>
                                        </tr>
                                        {expandedDetailId === condition.id && (
                                            <tr className="bg-slate-50/90 dark:bg-slate-900/60">
                                                <td colSpan={activeTab === 'customer' ? 8 : 9} className="p-4 space-y-3">
                                                    {activeTab !== 'customer' && canSeeOwnerInfo && (condition.owner_name || condition.contract_status || condition.attorney_status || condition.owner_notes) && (
                                                        <div className="p-3 rounded-xl bg-sky-50/70 dark:bg-sky-950/25 border border-sky-200 dark:border-sky-800/50 space-y-1.5">
                                                            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px]">
                                                                {condition.owner_name && <span className="font-black text-sky-800 dark:text-sky-300">مالک: {condition.owner_name}</span>}
                                                                {condition.owner_phone && <span className="font-mono text-slate-700 dark:text-slate-200">{condition.owner_phone}</span>}
                                                                {condition.contract_status && <span className="font-bold text-slate-700 dark:text-slate-200">قولنامه: {condition.contract_status}</span>}
                                                                {condition.attorney_status && <span className="font-bold text-slate-700 dark:text-slate-200">وکالتنامه: {condition.attorney_status}</span>}
                                                                <span className="text-[9px] px-1.5 py-0.5 rounded bg-rose-100 text-rose-700 dark:bg-rose-950/60 dark:text-rose-300 font-bold">فقط پرسنل فروش</span>
                                                            </div>
                                                            {condition.owner_notes && <RichDescription content={condition.owner_notes} compact />}
                                                        </div>
                                                    )}
                                                    {condition.descriptions && (
                                                        <div>
                                                            <div className="text-[11px] font-bold text-indigo-700 dark:text-indigo-300 mb-1">
                                                                توضیحات بخشنامه ({condition.car_model}):
                                                            </div>
                                                            <RichDescription content={condition.descriptions} compact />
                                                        </div>
                                                    )}
                                                    {activeTab !== 'customer' && canSeePartnerNotes && condition.partner_notes && (
                                                        <div className="p-3 rounded-xl bg-amber-50/70 dark:bg-amber-950/25 border border-amber-200 dark:border-amber-800/50">
                                                            <div className="text-[11px] font-black text-amber-800 dark:text-amber-300 mb-1">
                                                                توضیحات ویژه همکار (فقط همکاران و پرسنل فروش):
                                                            </div>
                                                            <RichDescription content={condition.partner_notes} compact />
                                                        </div>
                                                    )}
                                                </td>
                                            </tr>
                                        )}
                                        </React.Fragment>
                                    );
                                })}
                                
                                {filteredConditions.length === 0 && (
                                    <tr>
                                        <td colSpan={activeTab === 'customer' ? 8 : 9} className="p-12 text-center text-slate-400 dark:text-slate-500 font-bold">
                                            <Boxes className="w-12 h-12 text-slate-300 dark:text-slate-700 mx-auto mb-3" />
                                            هیچ خودرویی با فیلترهای کنونی در این بخش یافت نشد.
                                        </td>
                                    </tr>
                                )}
                            </tbody>
                        </table>
                    </div>
                </div>
            )}
            </>
            )}

            {/* COPY SETTINGS MODAL */}
            <CopyInventorySettingsModal 
                isOpen={isCopyModalOpen} 
                onClose={() => setIsCopyModalOpen(false)} 
                conditions={filteredConditions} 
                activeTab={activeTab}
                onCopySuccess={() => showToast('لیست موجودی با موفقیت در حافظه موقت کپی شد! 📋', 'success')}
            />

            {/* Toast Alerts */}
            {toast && (
                <Toast 
                    message={toast.message} 
                    type={toast.type} 
                    onClose={() => setToast(null)} 
                />
            )}
        </div>
    );
};

// --- CUSTOM MODAL FOR COPYING INVENTORY ---
interface CopyInventorySettingsModalProps {
    isOpen: boolean;
    onClose: () => void;
    conditions: CarSaleCondition[];
    activeTab: ActiveTab;
    onCopySuccess: () => void;
}

const CopyInventorySettingsModal: React.FC<CopyInventorySettingsModalProps> = ({ isOpen, onClose, conditions, activeTab, onCopySuccess }) => {
    const [headerText, setHeaderText] = useState('');
    const [headerTitle, setHeaderTitle] = useState('');
    const [showDateInHeader, setShowDateInHeader] = useState(true);
    const [useCustomDate, setUseCustomDate] = useState(false);
    const [customDate, setCustomDate] = useState('');
    const [footerText, setFooterText] = useState(DEFAULT_DEALERSHIP_FOOTER);
    
    // Toggleable fields to include in copied text
    const [includeModelYear, setIncludeModelYear] = useState(true);
    const [includeSaleType, setIncludeSaleType] = useState(true);
    const [includePayType, setIncludePayType] = useState(true);
    const [includeColors, setIncludeColors] = useState(true);
    const [includeDeliveryTime, setIncludeDeliveryTime] = useState(true);
    const [includePrice, setIncludePrice] = useState(true);
    const [includeStockQty, setIncludeStockQty] = useState(true);
    const [includeStatus, setIncludeStatus] = useState(false);
    const [includeSingleUnitBadge, setIncludeSingleUnitBadge] = useState(true);
    const [sortByHighestStock, setSortByHighestStock] = useState(true);
    const [groupByCarModel, setGroupByCarModel] = useState(true);

    // Compact mode state
    const [isCompact, setIsCompact] = useState<boolean>(() => {
        const saved = localStorage.getItem('inventoryCopyCompact');
        return saved !== null ? saved === 'true' : true;
    });

    const handleSetIsCompact = (val: boolean) => {
        setIsCompact(val);
        localStorage.setItem('inventoryCopyCompact', val.toString());
    };

    // Selected conditions selection state
    const [selectedIds, setSelectedIds] = useState<Set<number>>(new Set());

    const toPersianDigits = (str: string) => {
        const p = ['۰', '۱', '۲', '۳', '۴', '۵', '۶', '۷', '۸', '۹'];
        return str.replace(/[0-9]/g, w => p[parseInt(w)]);
    };

    // Sync header title and date configurations to headerText
    useEffect(() => {
        let dateString = '';
        if (showDateInHeader) {
            if (useCustomDate && customDate) {
                const parts = customDate.split(' ');
                const jalaliDate = parts[0] || '';
                const jalaliTime = parts[1] || '';
                dateString = `\n📅 تاریخ: ${toPersianDigits(jalaliDate)}${jalaliTime ? ` - ساعت: ${toPersianDigits(jalaliTime)}` : ''}`;
            } else {
                const now = new Date();
                const d = now.toLocaleDateString('fa-IR');
                const t = now.toLocaleTimeString('fa-IR', { hour: '2-digit', minute: '2-digit' });
                dateString = `\n📅 تاریخ: ${d} - ساعت: ${t}`;
            }
        }
        setHeaderText(`${headerTitle}${dateString}`);
    }, [headerTitle, showDateInHeader, useCustomDate, customDate]);

    // Initialize defaults when modal opens or tab changes
    useEffect(() => {
        if (isOpen) {
            let defaultTitle = '📋 لیست موجودی خودروها و شرایط فروش فعال';
            if (activeTab === 'warehouse') {
                defaultTitle = '🏢 لیست موجودی خودروهای نمایشگاه و انبار شرکت';
            } else if (activeTab === 'transfer') {
                defaultTitle = '🎫 لیست حواله‌های ثبت‌نامی و آماده واگذاری';
            } else if (activeTab === 'customer') {
                defaultTitle = '📣 لیست شرایط فروش و خودروهای آماده ثبت‌نام (مشتریان)';
            }

            setHeaderTitle(defaultTitle);
            
            // Set customDate to now
            const nowJalali = typeof moment !== 'undefined' ? moment().locale('fa').format('jYYYY/jMM/jDD HH:mm') : '';
            setCustomDate(nowJalali);
            setUseCustomDate(false);
            setShowDateInHeader(true);
            
            // By default select all conditions passed to modal
            setSelectedIds(new Set(conditions.map(c => c.id)));
            
            // For customer facing, strictly hide and disable stock qty
            if (activeTab === 'customer') {
                setIncludeStockQty(false);
            } else {
                setIncludeStockQty(true);
            }
        }
    }, [isOpen, conditions, activeTab]);

    const handleToggleCondition = (id: number) => {
        setSelectedIds(prev => {
            const next = new Set(prev);
            if (next.has(id)) next.delete(id);
            else next.add(id);
            return next;
        });
    };

    const handleSelectAll = (select: boolean) => {
        if (select) {
            setSelectedIds(new Set(conditions.map(c => c.id)));
        } else {
            setSelectedIds(new Set());
        }
    };

    const generatedText = useMemo(() => {
        let selectedConditions = conditions.filter(c => selectedIds.has(c.id));
        
        if (sortByHighestStock) {
            selectedConditions = [...selectedConditions].sort((a, b) => (b.stock_quantity || 0) - (a.stock_quantity || 0));
        }

        if (groupByCarModel) {
            // Group conditions by car_model
            const groupsMap = new Map<string, CarSaleCondition[]>();
            selectedConditions.forEach(c => {
                const model = (c.car_model || 'سایر').trim();
                if (!groupsMap.has(model)) groupsMap.set(model, []);
                groupsMap.get(model)!.push(c);
            });

            const groupBlocks: string[] = [];
            groupsMap.forEach((conds, modelName) => {
                const totalStock = conds.reduce((acc, c) => acc + (c.stock_quantity || 0), 0);
                const hasSingle = conds.some(c => c.stock_quantity === 1 && c.status === ConditionStatus.AVAILABLE);

                let headerLine = `🚘 ${modelName}`;
                if (hasSingle && includeSingleUnitBadge) {
                    headerLine += ' ⚡[تک‌موجود]';
                }
                if (activeTab !== 'customer' && includeStockQty && totalStock > 0) {
                    headerLine += ` (مجموع موجودی: ${totalStock.toLocaleString('fa-IR')} دستگاه)`;
                }

                const condLines = conds.map((c, idx) => {
                    const parts: string[] = [];
                    if (includeModelYear && c.model) parts.push(`مدل ${c.model.toLocaleString('fa-IR', { useGrouping: false })}`);
                    if (includeSaleType && c.sale_type) parts.push(c.sale_type);
                    if (includePayType && c.pay_type) parts.push(c.pay_type);
                    if (includeColors && c.colors && c.colors.length > 0) parts.push(`رنگ: ${c.colors.join('/')}`);
                    if (includeDeliveryTime && c.delivery_time) parts.push(`تحویل: ${c.delivery_time}`);
                    if (includePrice && c.initial_deposit) {
                        const label = c.pay_type === 'نقدی' ? 'قیمت' : 'پیش‌پرداخت';
                        parts.push(`${label}: ${c.initial_deposit.toLocaleString('fa-IR')} تومان`);
                    }
                    if (activeTab !== 'customer' && includeStockQty) {
                        parts.push(`موجودی: ${c.stock_quantity ? c.stock_quantity.toLocaleString('fa-IR') : '۰'}`);
                    }
                    if (includeStatus && c.status) {
                        parts.push(`وضعیت: ${c.status}`);
                    }

                    return `  ▫️ گزینه ${toPersianDigits(String(idx + 1))}: ${parts.join(' | ')}`;
                });

                groupBlocks.push(`${headerLine}\n${condLines.join('\n')}`);
            });

            const divider = isCompact ? '\n\n' : '\n\n───────────────────\n\n';
            return `${headerText}\n\n${groupBlocks.join(divider)}\n\n${footerText}`;
        }

        const rows = selectedConditions.map((c) => {
            let statusEmoji = '🟢';
            if (c.status === ConditionStatus.CAPACITY_FULL) statusEmoji = '🟡';
            if (c.status === ConditionStatus.SOLD_OUT) statusEmoji = '🔴';

            let title = includeStatus ? `${statusEmoji} ${c.car_model}` : c.car_model;
            if (includeModelYear && c.model) {
                title += ` (مدل ${c.model.toLocaleString('fa-IR', { useGrouping: false })})`;
            }

            // Single unit badge
            if (includeSingleUnitBadge && c.stock_quantity === 1 && c.status === ConditionStatus.AVAILABLE) {
                title += ' ⚡[تک‌موجود/آخرین دستگاه]';
            }

            if (isCompact) {
                let lines = [title];
                
                // Combine sale type and pay type
                let salePayInfo = '';
                if (includeSaleType && c.sale_type) {
                    salePayInfo += `${c.sale_type}`;
                }
                if (includePayType && c.pay_type) {
                    salePayInfo += salePayInfo ? ` - ${c.pay_type}` : `${c.pay_type}`;
                }
                if (salePayInfo) {
                    lines.push(`🔹 ${salePayInfo}`);
                }

                // Combine colors and delivery time
                let detailsInfo = '';
                if (includeColors && c.colors && c.colors.length > 0) {
                    detailsInfo += `رنگ: ${c.colors.join('، ')}`;
                }
                if (includeDeliveryTime && c.delivery_time) {
                    detailsInfo += detailsInfo ? ` | تحویل: ${c.delivery_time}` : `تحویل: ${c.delivery_time}`;
                }
                if (detailsInfo) {
                    lines.push(`🎨 ${detailsInfo}`);
                }

                // Combine price and status/quantity
                let priceInfo = '';
                if (includePrice && c.initial_deposit) {
                    const label = c.pay_type === 'نقدی' ? 'قیمت' : 'پیش‌پرداخت';
                    priceInfo += `${label}: ${c.initial_deposit.toLocaleString('fa-IR')} تومان`;
                }

                let statusInfo = '';
                if (includeStatus) {
                    if (activeTab !== 'customer' && includeStockQty) {
                        if (c.status === ConditionStatus.SOLD_OUT) {
                            statusInfo = '🔴 اتمام';
                        } else if (c.status === ConditionStatus.CAPACITY_FULL) {
                            statusInfo = '🟡 تکمیل';
                        } else {
                            const qtyLabel = activeTab === 'transfer' ? 'حواله' : 'موجود';
                            statusInfo = `📦 ${qtyLabel}: ${c.stock_quantity ? c.stock_quantity.toLocaleString('fa-IR') : '۰'}`;
                        }
                    } else if (activeTab === 'customer') {
                        if (c.status === ConditionStatus.SOLD_OUT) {
                            statusInfo = '🔴 اتمام ظرفیت';
                        } else if (c.status === ConditionStatus.CAPACITY_FULL) {
                            statusInfo = '🟡 تکمیل ظرفیت';
                        } else {
                            statusInfo = '🟢 فعال';
                        }
                    }
                } else if (activeTab !== 'customer' && includeStockQty) {
                    const qtyLabel = activeTab === 'transfer' ? 'حواله' : 'موجود';
                    statusInfo = `📦 ${qtyLabel}: ${c.stock_quantity ? c.stock_quantity.toLocaleString('fa-IR') : '۰'}`;
                }

                if (priceInfo || statusInfo) {
                    let lastLine = '';
                    if (priceInfo) lastLine += `💰 ${priceInfo}`;
                    if (statusInfo) {
                        lastLine += lastLine ? ` (${statusInfo})` : statusInfo;
                    }
                    lines.push(lastLine);
                }

                return lines.join('\n');
            } else {
                let lines = [title];

                if (includeSaleType && c.sale_type) {
                    lines.push(`🔹 روش واگذاری: ${c.sale_type}`);
                }
                if (includePayType && c.pay_type) {
                    lines.push(`💳 نحوه پرداخت: ${c.pay_type}`);
                }
                if (includeColors && c.colors && c.colors.length > 0) {
                    lines.push(`🎨 رنگ‌های موجود: ${c.colors.join(' - ')}`);
                }
                if (includeDeliveryTime && c.delivery_time) {
                    lines.push(`⏱ زمان تحویل: ${c.delivery_time}`);
                }
                if (includePrice && c.initial_deposit) {
                    const label = c.pay_type === 'نقدی' ? 'قیمت' : 'پیش‌پرداخت';
                    lines.push(`💰 ${label}: ${c.initial_deposit.toLocaleString('fa-IR')} تومان`);
                }

                // Absolutely no quantity details for customer facing mode!
                if (includeStatus) {
                    if (activeTab !== 'customer' && includeStockQty) {
                        if (c.status === ConditionStatus.SOLD_OUT) {
                            lines.push(`📦 وضعیت موجودی: 🔴 اتمام موجودی انبار`);
                        } else if (c.status === ConditionStatus.CAPACITY_FULL) {
                            lines.push(`📦 وضعیت موجودی: 🟡 تکمیل ظرفیت ثبت‌نام`);
                        } else {
                            const label = activeTab === 'transfer' ? 'حواله موجود' : 'دستگاه موجود در انبار';
                            lines.push(`📦 ${label}: ${c.stock_quantity ? c.stock_quantity.toLocaleString('fa-IR') : '۰'}`);
                        }
                    } else if (activeTab === 'customer') {
                        // For customer, only mention status text safely without any numbers!
                        if (c.status === ConditionStatus.SOLD_OUT) {
                            lines.push(`📦 وضعیت: 🔴 اتمام ظرفیت فروش`);
                        } else if (c.status === ConditionStatus.CAPACITY_FULL) {
                            lines.push(`📦 وضعیت: 🟡 تکمیل ظرفیت موقت`);
                        } else {
                            lines.push(`📦 وضعیت: 🟢 فعال و آماده ثبت‌نام`);
                        }
                    }
                } else if (activeTab !== 'customer' && includeStockQty) {
                    const label = activeTab === 'transfer' ? 'حواله موجود' : 'دستگاه موجود در انبار';
                    lines.push(`📦 ${label}: ${c.stock_quantity ? c.stock_quantity.toLocaleString('fa-IR') : '۰'}`);
                }

                return lines.join('\n');
            }
        });

        const divider = isCompact ? '\n\n' : '\n\n───────────────────\n\n';
        return `${headerText}\n\n${rows.join(divider)}\n\n${footerText}`;
    }, [
        conditions, selectedIds, headerText, footerText, activeTab,
        includeModelYear, includeSaleType, includePayType,
        includeColors, includeDeliveryTime, includePrice, includeStockQty, isCompact, includeStatus,
        includeSingleUnitBadge, sortByHighestStock, groupByCarModel
    ]);

    const handleCopy = () => {
        navigator.clipboard.writeText(generatedText).then(() => {
            onCopySuccess();
            onClose();
        });
    };

    if (!isOpen) return null;

    return (
        <div className="fixed inset-0 bg-black/60 flex justify-center items-center z-[60] p-4 backdrop-blur-sm" onClick={onClose}>
            <div className="bg-white dark:bg-slate-800 rounded-3xl shadow-2xl w-full max-w-5xl h-[90vh] flex flex-col overflow-hidden text-right" dir="rtl" onClick={e => e.stopPropagation()}>
                {/* Modal Header */}
                <div className="flex justify-between items-center p-6 border-b border-slate-100 dark:border-slate-700">
                    <div>
                        <h3 className="text-lg lg:text-xl font-black text-slate-800 dark:text-white">شخصی‌سازی و کپی هوشمند لیست {activeTab === 'customer' ? 'مشتریان (بدون تعداد)' : 'موجودی انبار'} 📊📋</h3>
                        <p className="text-[10px] text-slate-400 dark:text-slate-500 font-bold">تنظیم و استخراج فرمت استاندارد برای کانال تلگرام، واتساپ و شبکه‌های اجتماعی</p>
                    </div>
                    <button onClick={onClose} className="p-2 hover:bg-slate-100 dark:hover:bg-slate-700 rounded-xl transition-colors">
                        <X className="text-slate-500 w-5 h-5" />
                    </button>
                </div>

                <div className="flex-1 overflow-hidden flex flex-col md:flex-row">
                    {/* Settings Side Panel */}
                    <div className="w-full md:w-5/12 bg-slate-50 dark:bg-slate-900/50 p-6 overflow-y-auto border-l border-slate-100 dark:border-slate-700 space-y-6">
                        {/* Header Text Input */}
                        <div className="space-y-1.5">
                            <label className="block text-[11px] font-black text-slate-500">متن سرتیتر پیام (بدون تاریخ):</label>
                            <textarea 
                                value={headerTitle}
                                onChange={e => setHeaderTitle(e.target.value)}
                                rows={2}
                                className="w-full px-3 py-2 border border-slate-200 dark:border-slate-700 rounded-xl dark:bg-slate-800 text-slate-800 dark:text-slate-100 text-xs font-bold outline-none focus:border-indigo-500"
                            />
                        </div>

                        {/* Custom Date Configuration */}
                        <div className="space-y-3 bg-white dark:bg-slate-800 p-4 rounded-2xl border border-slate-100 dark:border-slate-700/60 shadow-sm">
                            <label className="block text-[11px] font-black text-slate-500">تنظیمات تاریخ و زمان پیام:</label>
                            
                            <div className="flex flex-col gap-2.5">
                                <label className="flex items-center gap-2.5 cursor-pointer">
                                    <input 
                                        type="checkbox" 
                                        checked={showDateInHeader} 
                                        onChange={e => setShowDateInHeader(e.target.checked)} 
                                        className="rounded text-indigo-600 focus:ring-indigo-500 w-4 h-4" 
                                    />
                                    <span className="text-xs font-bold text-slate-600 dark:text-slate-300">درج تاریخ و زمان در سربرگ</span>
                                </label>

                                {showDateInHeader && (
                                    <>
                                        <div className="flex gap-4 mt-1 border-t border-slate-100 dark:border-slate-700 pt-2.5">
                                            <label className="flex items-center gap-1.5 cursor-pointer text-xs font-bold text-slate-600 dark:text-slate-300">
                                                <input 
                                                    type="radio" 
                                                    name="dateType" 
                                                    checked={!useCustomDate} 
                                                    onChange={() => setUseCustomDate(false)} 
                                                    className="text-indigo-600 focus:ring-indigo-500"
                                                />
                                                <span>تاریخ امروز و هم‌اکنون</span>
                                            </label>
                                            <label className="flex items-center gap-1.5 cursor-pointer text-xs font-bold text-slate-600 dark:text-slate-300">
                                                <input 
                                                    type="radio" 
                                                    name="dateType" 
                                                    checked={useCustomDate} 
                                                    onChange={() => setUseCustomDate(true)} 
                                                    className="text-indigo-600 focus:ring-indigo-500"
                                                />
                                                <span>تاریخ دلخواه شمسی 📅</span>
                                            </label>
                                        </div>

                                        {useCustomDate && (
                                            <div className="space-y-1.5 mt-2" dir="rtl">
                                                <label className="block text-[10px] font-bold text-slate-400">انتخاب تاریخ و زمان دلخواه:</label>
                                                <PersianDatePicker 
                                                    value={customDate} 
                                                    onChange={setCustomDate} 
                                                    enableTime={true} 
                                                    placeholder="تاریخ و زمان را انتخاب کنید" 
                                                />
                                            </div>
                                        )}
                                    </>
                                )}
                            </div>
                        </div>

                        {/* Layout & Ordering Options */}
                        <div className="space-y-2 bg-indigo-50/50 dark:bg-indigo-950/20 p-4 rounded-2xl border border-indigo-100 dark:border-indigo-900/30">
                            <label className="block text-[11px] font-black text-indigo-900 dark:text-indigo-200">تنظیمات اولویت و ظاهر:</label>
                            
                            <label className="flex items-center gap-2.5 cursor-pointer">
                                <input 
                                    type="checkbox" 
                                    checked={groupByCarModel} 
                                    onChange={e => setGroupByCarModel(e.target.checked)} 
                                    className="rounded text-indigo-600 focus:ring-indigo-500 w-4 h-4" 
                                />
                                <span className="text-xs font-black text-indigo-900 dark:text-indigo-200">تجمیع و دسته‌بندی گزینه‌ها زیر عنوان هر مدل خودرو 🚘</span>
                            </label>

                            <label className="flex items-center gap-2.5 cursor-pointer">
                                <input 
                                    type="checkbox" 
                                    checked={sortByHighestStock} 
                                    onChange={e => setSortByHighestStock(e.target.checked)} 
                                    className="rounded text-indigo-600 focus:ring-indigo-500 w-4 h-4" 
                                />
                                <span className="text-xs font-black text-indigo-900 dark:text-indigo-200">مرتب‌سازی هوشمند بر اساس بیشترین موجودی</span>
                            </label>

                            <label className="flex items-center gap-2.5 cursor-pointer">
                                <input 
                                    type="checkbox" 
                                    checked={includeSingleUnitBadge} 
                                    onChange={e => setIncludeSingleUnitBadge(e.target.checked)} 
                                    className="rounded text-indigo-600 focus:ring-indigo-500 w-4 h-4" 
                                />
                                <span className="text-xs font-black text-amber-800 dark:text-amber-300">درج برچسب ⚡ آخرین دستگاه (تک‌موجود)</span>
                            </label>

                            <label className="flex items-center gap-2.5 cursor-pointer pt-1">
                                <input 
                                    type="checkbox" 
                                    checked={isCompact} 
                                    onChange={e => handleSetIsCompact(e.target.checked)} 
                                    className="rounded text-indigo-600 focus:ring-indigo-500 w-4 h-4" 
                                />
                                <span className="text-xs font-black text-slate-800 dark:text-slate-200">قالب فشرده و تلگرامی (۲ الی ۳ خط به ازای هر خودرو)</span>
                            </label>
                        </div>

                        {/* Toggle Switches */}
                        <div className="space-y-3">
                            <label className="block text-[11px] font-black text-slate-500">فیلدهای موجود در متن کپی:</label>
                            <div className="grid grid-cols-2 gap-2.5">
                                <label className="flex items-center gap-2.5 cursor-pointer bg-white dark:bg-slate-800 p-2.5 rounded-xl border border-slate-100 dark:border-slate-700/60 shadow-sm">
                                    <input type="checkbox" checked={includeModelYear} onChange={e => setIncludeModelYear(e.target.checked)} className="rounded text-indigo-600 focus:ring-indigo-500 w-4 h-4" />
                                    <span className="text-xs font-bold text-slate-600 dark:text-slate-300">سال ساخت مدل</span>
                                </label>
                                <label className="flex items-center gap-2.5 cursor-pointer bg-white dark:bg-slate-800 p-2.5 rounded-xl border border-slate-100 dark:border-slate-700/60 shadow-sm">
                                    <input type="checkbox" checked={includeSaleType} onChange={e => setIncludeSaleType(e.target.checked)} className="rounded text-indigo-600 focus:ring-indigo-500 w-4 h-4" />
                                    <span className="text-xs font-bold text-slate-600 dark:text-slate-300">کانال و روش فروش</span>
                                </label>
                                <label className="flex items-center gap-2.5 cursor-pointer bg-white dark:bg-slate-800 p-2.5 rounded-xl border border-slate-100 dark:border-slate-700/60 shadow-sm">
                                    <input type="checkbox" checked={includePayType} onChange={e => setIncludePayType(e.target.checked)} className="rounded text-indigo-600 focus:ring-indigo-500 w-4 h-4" />
                                    <span className="text-xs font-bold text-slate-600 dark:text-slate-300">نحوه پرداخت</span>
                                </label>
                                <label className="flex items-center gap-2.5 cursor-pointer bg-white dark:bg-slate-800 p-2.5 rounded-xl border border-slate-100 dark:border-slate-700/60 shadow-sm">
                                    <input type="checkbox" checked={includeColors} onChange={e => setIncludeColors(e.target.checked)} className="rounded text-indigo-600 focus:ring-indigo-500 w-4 h-4" />
                                    <span className="text-xs font-bold text-slate-600 dark:text-slate-300">رنگ‌های عرضه شده</span>
                                </label>
                                <label className="flex items-center gap-2.5 cursor-pointer bg-white dark:bg-slate-800 p-2.5 rounded-xl border border-slate-100 dark:border-slate-700/60 shadow-sm">
                                    <input type="checkbox" checked={includeDeliveryTime} onChange={e => setIncludeDeliveryTime(e.target.checked)} className="rounded text-indigo-600 focus:ring-indigo-500 w-4 h-4" />
                                    <span className="text-xs font-bold text-slate-600 dark:text-slate-300">زمان تحویل خودرو</span>
                                </label>
                                <label className="flex items-center gap-2.5 cursor-pointer bg-white dark:bg-slate-800 p-2.5 rounded-xl border border-slate-100 dark:border-slate-700/60 shadow-sm">
                                    <input type="checkbox" checked={includePrice} onChange={e => setIncludePrice(e.target.checked)} className="rounded text-indigo-600 focus:ring-indigo-500 w-4 h-4" />
                                    <span className="text-xs font-bold text-slate-600 dark:text-slate-300">قیمت نهایی / پیش‌پرداخت</span>
                                </label>
                                
                                <label className="flex items-center gap-2.5 cursor-pointer bg-white dark:bg-slate-800 p-2.5 rounded-xl border border-slate-100 dark:border-slate-700/60 shadow-sm col-span-2">
                                    <input type="checkbox" checked={includeStatus} onChange={e => setIncludeStatus(e.target.checked)} className="rounded text-indigo-600 focus:ring-indigo-500 w-4 h-4" />
                                    <span className="text-xs font-bold text-slate-600 dark:text-slate-300">نمایش وضعیت عرضه (فعال / تکمیل ظرفیت / اتمام)</span>
                                </label>
                                
                                {activeTab !== 'customer' ? (
                                    <label className="flex items-center gap-2.5 cursor-pointer bg-white dark:bg-slate-800 p-2.5 rounded-xl border border-slate-100 dark:border-slate-700/60 shadow-sm col-span-2">
                                        <input type="checkbox" checked={includeStockQty} onChange={e => setIncludeStockQty(e.target.checked)} className="rounded text-indigo-600 focus:ring-indigo-500 w-4 h-4" />
                                        <span className="text-xs font-bold text-slate-600 dark:text-slate-300">نمایش تعداد دقیق موجودی</span>
                                    </label>
                                ) : (
                                    <div className="col-span-2 bg-emerald-50 dark:bg-emerald-950/20 text-emerald-700 dark:text-emerald-400 p-3 rounded-xl border border-emerald-100 dark:border-emerald-900/30 text-xs font-bold flex items-center gap-2">
                                        <AlertCircle className="w-4 h-4 flex-shrink-0" />
                                        <span>تعداد دقیق موجودی به دلیل نمای ایمن مشتری به طور خودکار فیلتر و حذف شده است.</span>
                                    </div>
                                )}
                            </div>
                        </div>

                        {/* Selection list */}
                        <div className="space-y-2">
                            <div className="flex justify-between items-center mb-1">
                                <label className="block text-[11px] font-black text-slate-500">انتخاب خودروهای موجود ({conditions.length.toLocaleString('fa-IR')} مورد)</label>
                                <div className="flex gap-3">
                                    <button onClick={() => handleSelectAll(true)} className="text-[10px] text-indigo-500 hover:underline font-bold">همه</button>
                                    <button onClick={() => handleSelectAll(false)} className="text-[10px] text-rose-500 hover:underline font-bold">هیچکدام</button>
                                </div>
                            </div>
                            <div className="space-y-1.5 max-h-48 overflow-y-auto bg-white dark:bg-slate-800 border border-slate-100 dark:border-slate-700 p-3 rounded-xl shadow-inner">
                                {conditions.map(c => (
                                    <label key={c.id} className="flex items-center gap-2.5 cursor-pointer py-1 hover:bg-slate-50 dark:hover:bg-slate-700/30 px-1 rounded transition-colors">
                                        <input 
                                            type="checkbox" 
                                            checked={selectedIds.has(c.id)} 
                                            onChange={() => handleToggleCondition(c.id)} 
                                            className="rounded text-indigo-600 focus:ring-indigo-500 w-4 h-4" 
                                        />
                                        <span className="text-xs font-bold text-slate-600 dark:text-slate-300 truncate">
                                            {c.car_model} {c.stock_quantity === 1 ? '⚡[تک]' : ''} ({c.sale_type})
                                        </span>
                                    </label>
                                ))}
                            </div>
                        </div>

                        {/* Multi-line Footer Text Input */}
                        <div className="space-y-1.5">
                            <label className="block text-[11px] font-black text-slate-500">متن پاورقی و اطلاعات تماس نمایندگی:</label>
                            <textarea 
                                value={footerText}
                                onChange={e => setFooterText(e.target.value)}
                                rows={6}
                                className="w-full px-3 py-2 border border-slate-200 dark:border-slate-700 rounded-xl dark:bg-slate-800 text-slate-800 dark:text-slate-100 text-xs font-mono font-medium outline-none focus:border-indigo-500 leading-relaxed"
                                dir="rtl"
                            />
                        </div>
                    </div>

                    {/* Preview Panel (Telegram/Social Media Style Simulator) */}
                    <div className="flex-1 p-6 overflow-y-auto bg-slate-100 dark:bg-slate-900/60 flex flex-col justify-between">
                        <div className="space-y-2">
                            <span className="text-[11px] font-black text-slate-400 block">پیش‌نمایش نهایی متن کپی شده:</span>
                            
                            <div className="bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-800 p-6 rounded-2xl shadow-inner whitespace-pre-wrap text-xs leading-relaxed dark:text-slate-200 font-mono select-all selection:bg-indigo-100">
                                {generatedText}
                            </div>
                        </div>

                        <div className="pt-4 border-t border-slate-200 dark:border-slate-800 flex justify-end gap-3 mt-4">
                            <button onClick={onClose} className="px-5 py-2.5 text-slate-600 dark:text-slate-300 font-bold hover:bg-slate-200/50 dark:hover:bg-slate-800 rounded-xl transition-colors text-xs">
                                انصراف
                            </button>
                            <button onClick={handleCopy} className="px-8 py-2.5 bg-indigo-600 text-white font-black rounded-xl hover:bg-indigo-700 shadow-lg shadow-indigo-100 dark:shadow-none transition-all flex items-center gap-2 text-xs">
                                <Copy className="w-4 h-4" />
                                کپی در حافظه موقت (Clipboard)
                            </button>
                        </div>
                    </div>
                </div>
            </div>
        </div>
    );
};

export default InventoryPage;
