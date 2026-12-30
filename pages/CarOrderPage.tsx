import React, { useState, useEffect, useCallback, useMemo } from 'react';
import {
    LayoutGrid,
    List,
    ArrowLeftRight,
    CheckCircle2,
    Clock,
    CreditCard,
    Truck,
    ClipboardList,
    Plus,
    RefreshCw,
    AlertTriangle,
    ShieldCheck,
    Lock,
} from 'lucide-react';
import type { CarOrder, MyProfile, CarSaleCondition, CarPriceStats } from '../types';
import { OrderStatus } from '../types';
import { carOrdersService, getMyProfile, getConditions, updateCondition, getCarPriceStats } from '../services/api';
import {
    CommissionAccessInfo,
    DEFAULT_ACCESS_DENIED,
    getCommissionAccess,
    syncCommissionToOrders,
    syncOrderToCommission,
} from '../services/commissionServerClient';
import Spinner from '../components/Spinner';
import Toast from '../components/Toast';
import CarOrderModal from '../components/CarOrderModal';
import CarOrderList, { OrderViewMode } from '../components/CarOrderList';
import CarOrderReviewModal from '../components/CarOrderReviewModal';
import CarOrderPaymentModal from '../components/CarOrderPaymentModal';
import CarOrderFilterPanel from '../components/CarOrderFilterPanel';
import { CarOrderApproveModal, CarOrderRejectModal, CarOrderExitModal } from '../components/CarOrderAdminModals';

declare const moment: any;

type TabType = 'ALL' | 'DRAFT' | 'PENDING' | 'PAYMENT' | 'EXIT_PERM' | 'REJECTED';

interface ConfirmDialogState {
    title: string;
    message: string;
    confirmLabel: string;
    tone: 'danger' | 'primary';
    onConfirm: () => void | Promise<void>;
}

const APPROVED_STATUSES = new Set<OrderStatus>([
    OrderStatus.PENDING_PAYMENT,
    OrderStatus.PENDING_FINANCE,
    OrderStatus.READY_FOR_DELIVERY,
    OrderStatus.EXIT_PROCESS,
    OrderStatus.COMPLETED,
]);

const CarOrderPage: React.FC<{ isAdmin: boolean; loggedInUser?: any }> = ({ isAdmin, loggedInUser }) => {
    const [orders, setOrders] = useState<CarOrder[]>([]);
    const [conditions, setConditions] = useState<CarSaleCondition[]>([]);
    const [priceStats, setPriceStats] = useState<CarPriceStats[]>([]);
    const [loading, setLoading] = useState(true);
    const [viewMode, setViewMode] = useState<OrderViewMode>('cards');
    const [access, setAccess] = useState<CommissionAccessInfo>(DEFAULT_ACCESS_DENIED);
    const [importingFromComm, setImportingFromComm] = useState(false);
    const [syncingOrderId, setSyncingOrderId] = useState<number | null>(null);
    const [confirmDialog, setConfirmDialog] = useState<ConfirmDialogState | null>(null);

    const [filters, setFilters] = useState({
        search: '',
        carName: 'all',
        saleType: 'all',
        creator: 'all',
        status: 'all',
    });

    const [isCreateModalOpen, setIsCreateModalOpen] = useState(false);
    const [isReviewModalOpen, setIsReviewModalOpen] = useState(false);
    const [isRejectReasonModalOpen, setIsRejectReasonModalOpen] = useState(false);
    const [isApproveConfirmModalOpen, setIsApproveConfirmModalOpen] = useState(false);
    const [isPaymentModalOpen, setIsPaymentModalOpen] = useState(false);
    const [isExitModalOpen, setIsExitModalOpen] = useState(false);

    const [selectedOrder, setSelectedOrder] = useState<CarOrder | null>(null);
    const [currentUser, setCurrentUser] = useState<MyProfile | null>(null);
    const [toast, setToast] = useState<{ message: string; type: 'success' | 'error' } | null>(null);
    const [activeTab, setActiveTab] = useState<TabType>('ALL');

    const [reviewData, setReviewData] = useState({
        finalPrice: 0,
        adminNotes: '',
        deliveryDeadline: '',
        deductFromStock: true,
    });

    const fetchData = useCallback(async (isAutoRefresh = false) => {
        if (!isAutoRefresh) setLoading(true);
        try {
            const [ordersData, profileData, conditionsData, statsData, accessData] = await Promise.all([
                carOrdersService.getAll(),
                getMyProfile(),
                getConditions(),
                getCarPriceStats(),
                getCommissionAccess().catch(() => DEFAULT_ACCESS_DENIED),
            ]);
            const validOrders = Array.isArray(ordersData) ? ordersData.filter((o) => o && (o.id || o.status)) : [];
            setOrders(validOrders);
            setConditions(conditionsData);
            setPriceStats(statsData);
            setAccess(accessData);
            if (profileData && 'id' in profileData) setCurrentUser(profileData as MyProfile);
        } catch {
            if (!isAutoRefresh) setToast({ message: 'خطا در دریافت اطلاعات سفارشات', type: 'error' });
        } finally {
            if (!isAutoRefresh) setLoading(false);
        }
    }, []);

    useEffect(() => {
        fetchData();
    }, [fetchData, loggedInUser?.username]);

    useEffect(() => {
        const handleRefresh = () => fetchData();
        window.addEventListener('app-refresh', handleRefresh);
        return () => window.removeEventListener('app-refresh', handleRefresh);
    }, [fetchData]);

    const canViewAll = isAdmin || access.canViewAllDeals;
    const canViewCommissionAmounts = access.canViewAmounts;

    const visibleOrders = useMemo(() => {
        if (canViewAll) return orders;
        const uname = String(currentUser?.username || loggedInUser?.username || '').toLowerCase();
        if (!uname) return orders;
        return orders.filter((o) => String(o.createdBy || '').toLowerCase() === uname);
    }, [orders, canViewAll, currentUser, loggedInUser]);

    const carNames = useMemo(() => Array.from(new Set(visibleOrders.map((o) => o.carName).filter(Boolean))).sort(), [visibleOrders]);
    const creators = useMemo(() => Array.from(new Set(visibleOrders.map((o) => o.createdBy).filter(Boolean))).sort(), [visibleOrders]);

    const filteredOrders = useMemo(() => {
        return visibleOrders.filter((order) => {
            if (activeTab === 'DRAFT' && order.status !== OrderStatus.DRAFT) return false;
            if (activeTab === 'PENDING' && order.status !== OrderStatus.PENDING_ADMIN) return false;
            if (
                activeTab === 'PAYMENT' &&
                ![OrderStatus.PENDING_PAYMENT, OrderStatus.PENDING_FINANCE, OrderStatus.READY_FOR_DELIVERY].includes(order.status)
            )
                return false;
            if (activeTab === 'EXIT_PERM' && ![OrderStatus.EXIT_PROCESS, OrderStatus.COMPLETED].includes(order.status))
                return false;
            if (activeTab === 'REJECTED' && order.status !== OrderStatus.REJECTED) return false;

            if (filters.search) {
                const q = filters.search.toLowerCase();
                const hit =
                    (order?.buyerName?.toLowerCase() || '').includes(q) ||
                    (order?.buyerPhone || '').includes(q) ||
                    (order?.buyerNationalId || '').includes(q) ||
                    (order?.buyerAddress?.toLowerCase() || '').includes(q) ||
                    (order?.buyerCity?.toLowerCase() || '').includes(q) ||
                    (order?.carName?.toLowerCase() || '').includes(q) ||
                    (order?.userNotes?.toLowerCase() || '').includes(q) ||
                    (order?.trackingCode?.toLowerCase() || '').includes(q);
                if (!hit) return false;
            }
            if (filters.carName !== 'all' && order.carName !== filters.carName) return false;
            if (filters.saleType !== 'all') {
                const cond = conditions.find((c) => c.id === order.conditionId);
                const summaryHit = order.conditionSummary?.includes(filters.saleType);
                if (cond ? cond.sale_type !== filters.saleType : !summaryHit) return false;
            }
            if (filters.creator !== 'all' && order.createdBy !== filters.creator) return false;
            if (filters.status !== 'all' && order.status !== filters.status) return false;
            return true;
        });
    }, [visibleOrders, activeTab, filters, conditions]);

    const counts = useMemo(
        () => ({
            all: visibleOrders.length,
            draft: visibleOrders.filter((o) => o.status === OrderStatus.DRAFT).length,
            pending: visibleOrders.filter((o) => o.status === OrderStatus.PENDING_ADMIN).length,
            payment: visibleOrders.filter((o) =>
                [OrderStatus.PENDING_PAYMENT, OrderStatus.PENDING_FINANCE, OrderStatus.READY_FOR_DELIVERY].includes(o.status)
            ).length,
            exit: visibleOrders.filter((o) => [OrderStatus.EXIT_PROCESS, OrderStatus.COMPLETED].includes(o.status)).length,
            rejected: visibleOrders.filter((o) => o.status === OrderStatus.REJECTED).length,
            synced: visibleOrders.filter(
                (o) =>
                    APPROVED_STATUSES.has(o.status) ||
                    String(o.trackingCode || '').startsWith('COM-') ||
                    String(o.userNotes || '').includes('[COMM_DEAL:')
            ).length,
        }),
        [visibleOrders]
    );

    const returnStockIfNecessary = async (order: CarOrder) => {
        if (APPROVED_STATUSES.has(order.status) && order.deductFromStock !== false) {
            try {
                const allConditions = await getConditions();
                const cond = allConditions.find((c) => c.id === order.conditionId);
                if (cond) {
                    await updateCondition(cond.id, { ...cond, stock_quantity: cond.stock_quantity + 1 });
                }
            } catch (err) {
                console.error('Failed to return stock:', err);
            }
        }
    };

    const handleImportFromCommission = async () => {
        setImportingFromComm(true);
        try {
            const res = await syncCommissionToOrders();
            setToast({
                message: `دریافت انجام شد: ${res.imported} معامله جدید از کمیسیون وارد شد (${res.skipped} مورد تکراری بود).`,
                type: 'success',
            });
            await fetchData(true);
        } catch (err: any) {
            setToast({ message: err?.message || 'خطا در دریافت سفارشات از کمیسیون', type: 'error' });
        } finally {
            setImportingFromComm(false);
        }
    };

    const handleManualSyncOrder = async (order: CarOrder) => {
        setSyncingOrderId(order.id);
        try {
            const res = await syncOrderToCommission(order.id);
            setToast({ message: res.message, type: 'success' });
        } catch (err: any) {
            setToast({ message: err?.message || 'خطا در همگام‌سازی سفارش با کمیسیون', type: 'error' });
        } finally {
            setSyncingOrderId(null);
        }
    };

    const handleCreateOrUpdateOrder = async (data: any, status: OrderStatus) => {
        const now = moment().format('YYYY-MM-DD HH:mm:ss');
        try {
            if (selectedOrder) {
                await carOrdersService.update({ ...selectedOrder, ...data, status, updatedAt: now });
                setToast({ message: 'سفارش با موفقیت بروزرسانی شد', type: 'success' });
            } else {
                await carOrdersService.create({
                    ...data,
                    status,
                    createdBy: currentUser?.username || loggedInUser?.username || 'ناشناس',
                    createdAt: now,
                    updatedAt: now,
                });
                setToast({
                    message: status === OrderStatus.DRAFT ? 'سفارش در پیش‌نویس ذخیره شد' : 'سفارش با موفقیت ثبت شد',
                    type: 'success',
                });
            }
            setIsCreateModalOpen(false);
            setSelectedOrder(null);
            fetchData();
            setActiveTab(status === OrderStatus.DRAFT ? 'DRAFT' : 'PENDING');
        } catch {
            setToast({ message: 'خطا در ثبت سفارش', type: 'error' });
        }
    };

    const handleReviewApproveClick = (data: typeof reviewData) => {
        setReviewData(data);
        setIsApproveConfirmModalOpen(true);
    };

    const handleReviewRejectClick = (data: { adminNotes: string }) => {
        setReviewData((prev) => ({ ...prev, adminNotes: data.adminNotes }));
        if (!data.adminNotes.trim()) {
            setIsRejectReasonModalOpen(true);
        } else {
            setConfirmDialog({
                title: 'رد سفارش فروش',
                message: 'آیا از رد این سفارش اطمینان دارید؟',
                confirmLabel: 'بله، سفارش رد شود',
                tone: 'danger',
                onConfirm: async () => {
                    setConfirmDialog(null);
                    await executeReject(data.adminNotes);
                },
            });
        }
    };

    const executeApprove = async (deductStockOverride?: boolean) => {
        if (!selectedOrder) return;
        const now = moment().format('YYYY-MM-DD HH:mm:ss');
        const shouldDeduct = deductStockOverride !== undefined ? deductStockOverride : reviewData.deductFromStock;

        try {
            if (shouldDeduct && selectedOrder.conditionId) {
                try {
                    const allConditions = await getConditions();
                    const cond = allConditions.find((c) => Number(c.id) === Number(selectedOrder.conditionId));
                    if (cond && cond.stock_quantity > 0) {
                        await updateCondition(cond.id, {
                            ...cond,
                            stock_quantity: Math.max(0, cond.stock_quantity - 1),
                        });
                    }
                } catch (stockErr) {
                    console.warn('Stock deduction warning:', stockErr);
                }
            }

            const trackingCode = selectedOrder.trackingCode || `ACL-${Math.floor(100000 + Math.random() * 900000)}`;
            const finalPriceVal =
                Number(reviewData.finalPrice) > 0
                    ? Number(reviewData.finalPrice)
                    : Number(selectedOrder.finalPrice) > 0
                        ? Number(selectedOrder.finalPrice)
                        : Number(selectedOrder.proposedPrice) || 0;

            const updatedOrder: CarOrder = {
                ...selectedOrder,
                adminNotes: reviewData.adminNotes !== undefined ? reviewData.adminNotes : selectedOrder.adminNotes || '',
                finalPrice: finalPriceVal,
                deliveryDeadline:
                    reviewData.deliveryDeadline !== undefined ? reviewData.deliveryDeadline : selectedOrder.deliveryDeadline || '',
                deductFromStock: shouldDeduct,
                trackingCode,
                status: OrderStatus.PENDING_PAYMENT,
                updatedAt: now,
            };

            await carOrdersService.update(updatedOrder);

            // Auto-transfer approved sales order to Commission & Bonus module
            let syncMsg = '';
            try {
                await syncOrderToCommission(selectedOrder.id);
                syncMsg = ' و به‌صورت خودکار به بخش کمیسیون و پاداش منتقل شد';
            } catch {
                syncMsg = ' (انتقال خودکار به کمیسیون انجام نشد؛ می‌توانید از دکمه همگام‌سازی استفاده کنید)';
            }

            setToast({
                message: `سفارش تایید و کد رهگیری ${trackingCode} صادر شد${syncMsg}.`,
                type: 'success',
            });
            setIsReviewModalOpen(false);
            setIsApproveConfirmModalOpen(false);
            setSelectedOrder(null);
            fetchData();
            setActiveTab('PAYMENT');
        } catch (error: any) {
            setToast({ message: error?.message || 'خطا در فرآیند تایید', type: 'error' });
        }
    };

    const executeReject = async (notes: string) => {
        if (!selectedOrder) return;
        const now = moment().format('YYYY-MM-DD HH:mm:ss');
        try {
            await returnStockIfNecessary(selectedOrder);
            await carOrdersService.update({
                ...selectedOrder,
                adminNotes: notes,
                status: OrderStatus.REJECTED,
                updatedAt: now,
            });
            setToast({ message: 'سفارش رد شد.', type: 'success' });
            setIsReviewModalOpen(false);
            setIsRejectReasonModalOpen(false);
            fetchData();
            setActiveTab('REJECTED');
        } catch {
            setToast({ message: 'خطا در رد سفارش', type: 'error' });
        }
    };

    const handleRegisterPayment = async (data: { amount: string; chassis: string; plate: string; description: string }) => {
        if (!selectedOrder) return;
        const now = moment().format('YYYY-MM-DD HH:mm:ss');
        try {
            const paymentNote = `\n[ثبت فیش واریزی]\nمبلغ: ${Number(data.amount).toLocaleString('fa-IR')}\nشاسی: ${data.chassis}\nپلاک: ${data.plate}\nتوضیحات: ${data.description}`;
            await carOrdersService.update({
                ...selectedOrder,
                userNotes: (selectedOrder.userNotes || '') + paymentNote,
                status: OrderStatus.PENDING_FINANCE,
                updatedAt: now,
            });
            setToast({ message: 'فیش واریزی ثبت شد.', type: 'success' });
            setIsPaymentModalOpen(false);
            fetchData();
        } catch {
            setToast({ message: 'خطا در ثبت فیش', type: 'error' });
        }
    };

    const handleAction = async (order: CarOrder, nextStatus: OrderStatus) => {
        const now = moment().format('YYYY-MM-DD HH:mm:ss');
        try {
            await carOrdersService.update({ ...order, status: nextStatus, updatedAt: now });
            if (APPROVED_STATUSES.has(nextStatus)) {
                syncOrderToCommission(order.id).catch(() => {});
            }
            setToast({ message: 'وضعیت سفارش بروزرسانی شد و با کمیسیون همگام گردید.', type: 'success' });
            fetchData();
        } catch {
            setToast({ message: 'خطا در عملیات', type: 'error' });
        }
    };

    const handleCancelAndReturn = (order: CarOrder) => {
        setConfirmDialog({
            title: 'ابطال معامله و بازگشت به انبار',
            message: `آیا از ابطال سفارش خودرو «${order.carName}» به نام «${order.buyerName}» اطمینان دارید؟`,
            confirmLabel: 'بله، ابطال شود',
            tone: 'danger',
            onConfirm: async () => {
                setConfirmDialog(null);
                const now = moment().format('YYYY-MM-DD HH:mm:ss');
                try {
                    await returnStockIfNecessary(order);
                    await carOrdersService.update({ ...order, status: OrderStatus.REJECTED, updatedAt: now });
                    setToast({ message: 'معامله ابطال شد.', type: 'success' });
                    fetchData();
                } catch {
                    setToast({ message: 'خطا در ابطال معامله', type: 'error' });
                }
            },
        });
    };

    const handleDeleteOrder = (id: number) => {
        const order = orders.find((o) => o.id === id);
        if (!order) return;
        setConfirmDialog({
            title: 'حذف سفارش فروش',
            message: `آیا از حذف قطعی سفارش «${order.carName}» اطمینان دارید؟`,
            confirmLabel: 'بله، حذف شود',
            tone: 'danger',
            onConfirm: async () => {
                setConfirmDialog(null);
                try {
                    await returnStockIfNecessary(order);
                    await carOrdersService.delete(id);
                    setToast({ message: 'سفارش حذف شد.', type: 'success' });
                    fetchData();
                } catch {
                    setToast({ message: 'خطا در حذف سفارش', type: 'error' });
                }
            },
        });
    };

    const handleConfirmExit = async () => {
        if (!selectedOrder) return;
        await handleAction(selectedOrder, OrderStatus.EXIT_PROCESS);
        setIsExitModalOpen(false);
        setActiveTab('EXIT_PERM');
    };

    const tabs: Array<{ id: TabType; label: string; count: number; color: string }> = [
        { id: 'ALL', label: 'همه سفارشات', count: counts.all, color: 'text-slate-700' },
        { id: 'DRAFT', label: 'پیش‌نویس', count: counts.draft, color: 'text-slate-600' },
        { id: 'PENDING', label: 'در انتظار تایید', count: counts.pending, color: 'text-amber-700' },
        { id: 'PAYMENT', label: 'پرداخت و مالی', count: counts.payment, color: 'text-sky-700' },
        { id: 'EXIT_PERM', label: 'خروج / تکمیل', count: counts.exit, color: 'text-emerald-700' },
        { id: 'REJECTED', label: 'رد شده', count: counts.rejected, color: 'text-rose-700' },
    ];

    return (
        <div className="container mx-auto px-4 sm:px-6 lg:px-8 py-6 animate-fade-in pb-24 space-y-5" dir="rtl">
            {/* Hero Header */}
            <div className="bg-gradient-to-l from-slate-900 via-sky-950 to-slate-900 text-white p-5 sm:p-6 rounded-3xl shadow-md flex flex-col lg:flex-row justify-between items-start lg:items-center gap-4">
                <div className="flex items-center gap-4">
                    <div className="w-14 h-14 bg-sky-500/20 border border-sky-400/30 rounded-2xl flex items-center justify-center shrink-0">
                        <ClipboardList className="w-7 h-7 text-sky-300" />
                    </div>
                    <div>
                        <div className="flex flex-wrap items-center gap-2">
                            <h2 className="text-xl sm:text-2xl font-black">ثبت و مدیریت سفارشات فروش</h2>
                            <span
                                className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-bold border ${
                                    canViewCommissionAmounts
                                        ? 'bg-emerald-500/20 text-emerald-200 border-emerald-400/30'
                                        : 'bg-amber-500/20 text-amber-200 border-amber-400/30'
                                }`}
                            >
                                {canViewCommissionAmounts ? <ShieldCheck className="w-3 h-3" /> : <Lock className="w-3 h-3" />}
                                {canViewCommissionAmounts ? 'دسترسی کامل مدیر کل' : 'مبالغ کمیسیون مخفی'}
                            </span>
                        </div>
                        <p className="text-xs sm:text-sm text-slate-300 mt-1">
                            هر سفارش پس از تایید، به‌صورت خودکار به بخش کمیسیون و پاداش منتقل می‌شود.
                        </p>
                    </div>
                </div>

                <div className="flex flex-wrap items-center gap-2.5 w-full lg:w-auto justify-end">
                    {canViewCommissionAmounts && (
                        <button
                            onClick={handleImportFromCommission}
                            disabled={importingFromComm}
                            className="px-3.5 py-2.5 rounded-2xl bg-indigo-500/25 hover:bg-indigo-500/40 text-indigo-100 border border-indigo-400/30 text-xs font-bold flex items-center gap-1.5 transition disabled:opacity-60"
                            title="ورود یکجای معاملات موجود در کمیسیون به ثبت سفارش فروش"
                        >
                            <ArrowLeftRight className={`w-4 h-4 ${importingFromComm ? 'animate-spin' : ''}`} />
                            {importingFromComm ? 'در حال دریافت...' : 'دریافت از کمیسیون'}
                        </button>
                    )}

                    <button
                        onClick={() => fetchData(false)}
                        className="p-2.5 rounded-2xl bg-white/10 hover:bg-white/20 text-white border border-white/15 transition"
                        title="بروزرسانی"
                    >
                        <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
                    </button>

                    <button
                        onClick={() => {
                            setSelectedOrder(null);
                            setIsCreateModalOpen(true);
                        }}
                        className="px-5 py-2.5 rounded-2xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-xs sm:text-sm font-black flex items-center gap-2 shadow-lg transition active:scale-95"
                    >
                        <Plus className="w-4 h-4" />
                        ثبت سفارش فروش جدید
                    </button>
                </div>
            </div>

            {/* KPI Strip */}
            <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
                <div className="bg-white dark:bg-slate-800 rounded-2xl border border-slate-200 dark:border-slate-700 p-4 flex items-center gap-3">
                    <div className="w-10 h-10 rounded-xl bg-slate-100 text-slate-700 flex items-center justify-center shrink-0">
                        <ClipboardList className="w-5 h-5" />
                    </div>
                    <div>
                        <div className="text-[11px] font-bold text-slate-500">کل سفارشات</div>
                        <div className="text-xl font-black text-slate-900 dark:text-white">{counts.all}</div>
                    </div>
                </div>
                <div className="bg-white dark:bg-slate-800 rounded-2xl border border-amber-200/80 p-4 flex items-center gap-3">
                    <div className="w-10 h-10 rounded-xl bg-amber-50 text-amber-600 flex items-center justify-center shrink-0">
                        <Clock className="w-5 h-5" />
                    </div>
                    <div>
                        <div className="text-[11px] font-bold text-amber-700">در انتظار تایید</div>
                        <div className="text-xl font-black text-amber-700">{counts.pending}</div>
                    </div>
                </div>
                <div className="bg-white dark:bg-slate-800 rounded-2xl border border-sky-200/80 p-4 flex items-center gap-3">
                    <div className="w-10 h-10 rounded-xl bg-sky-50 text-sky-600 flex items-center justify-center shrink-0">
                        <CreditCard className="w-5 h-5" />
                    </div>
                    <div>
                        <div className="text-[11px] font-bold text-sky-700">پرداخت و مالی</div>
                        <div className="text-xl font-black text-sky-700">{counts.payment}</div>
                    </div>
                </div>
                <div className="bg-white dark:bg-slate-800 rounded-2xl border border-emerald-200/80 p-4 flex items-center gap-3">
                    <div className="w-10 h-10 rounded-xl bg-emerald-50 text-emerald-600 flex items-center justify-center shrink-0">
                        <Truck className="w-5 h-5" />
                    </div>
                    <div>
                        <div className="text-[11px] font-bold text-emerald-700">خروج و تحویل</div>
                        <div className="text-xl font-black text-emerald-700">{counts.exit}</div>
                    </div>
                </div>
                <div className="bg-white dark:bg-slate-800 rounded-2xl border border-indigo-200/80 p-4 flex items-center gap-3 col-span-2 lg:col-span-1">
                    <div className="w-10 h-10 rounded-xl bg-indigo-50 text-indigo-600 flex items-center justify-center shrink-0">
                        <CheckCircle2 className="w-5 h-5" />
                    </div>
                    <div>
                        <div className="text-[11px] font-bold text-indigo-700">متصل به کمیسیون</div>
                        <div className="text-xl font-black text-indigo-700">{counts.synced}</div>
                    </div>
                </div>
            </div>

            {/* Filter Panel */}
            <CarOrderFilterPanel
                filters={filters}
                onChange={(key, value) => setFilters((prev) => ({ ...prev, [key]: value }))}
                onClear={() => setFilters({ search: '', carName: 'all', saleType: 'all', creator: 'all', status: 'all' })}
                carNames={carNames}
                creators={creators}
            />

            {/* Pipeline Tabs + View Mode Toggle */}
            <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
                <div className="bg-white dark:bg-slate-800 p-1.5 rounded-2xl border border-slate-200 dark:border-slate-700 flex gap-1 overflow-x-auto no-scrollbar">
                    {tabs.map((t) => (
                        <button
                            key={t.id}
                            onClick={() => setActiveTab(t.id)}
                            className={`px-3.5 py-2 rounded-xl text-xs font-extrabold transition-all whitespace-nowrap flex items-center gap-1.5 ${
                                activeTab === t.id
                                    ? 'bg-sky-600 text-white shadow-sm'
                                    : `${t.color} hover:bg-slate-100 dark:hover:bg-slate-700`
                            }`}
                        >
                            {t.label}
                            <span
                                className={`text-[10px] px-1.5 py-0.5 rounded-full ${
                                    activeTab === t.id ? 'bg-white/20 text-white' : 'bg-slate-100 text-slate-600'
                                }`}
                            >
                                {t.count}
                            </span>
                        </button>
                    ))}
                </div>

                <div className="flex items-center gap-1 bg-white dark:bg-slate-800 p-1 rounded-2xl border border-slate-200 dark:border-slate-700 self-end">
                    <button
                        onClick={() => setViewMode('cards')}
                        className={`inline-flex items-center gap-1 px-3 py-1.5 rounded-xl text-xs font-bold transition ${
                            viewMode === 'cards' ? 'bg-slate-900 text-white' : 'text-slate-600 hover:bg-slate-100'
                        }`}
                    >
                        <LayoutGrid className="w-3.5 h-3.5" />
                        کارتی
                    </button>
                    <button
                        onClick={() => setViewMode('table')}
                        className={`inline-flex items-center gap-1 px-3 py-1.5 rounded-xl text-xs font-bold transition ${
                            viewMode === 'table' ? 'bg-slate-900 text-white' : 'text-slate-600 hover:bg-slate-100'
                        }`}
                    >
                        <List className="w-3.5 h-3.5" />
                        جدولی
                    </button>
                </div>
            </div>

            {loading ? (
                <div className="flex justify-center p-20">
                    <Spinner />
                </div>
            ) : (
                <CarOrderList
                    orders={filteredOrders}
                    loading={loading}
                    isAdmin={isAdmin}
                    canViewCommissionAmounts={canViewCommissionAmounts}
                    canSyncToCommission={isAdmin || access.canSyncOrders}
                    viewMode={viewMode}
                    syncingOrderId={syncingOrderId}
                    onEdit={(o) => {
                        setSelectedOrder(o);
                        setIsCreateModalOpen(true);
                    }}
                    onDelete={handleDeleteOrder}
                    onReview={(o) => {
                        setSelectedOrder(o);
                        setIsReviewModalOpen(true);
                    }}
                    onPayment={(o) => {
                        setSelectedOrder(o);
                        setIsPaymentModalOpen(true);
                    }}
                    onExit={(o) => {
                        setSelectedOrder(o);
                        setIsExitModalOpen(true);
                    }}
                    onCancel={handleCancelAndReturn}
                    onAction={handleAction}
                    onSyncOrder={handleManualSyncOrder}
                />
            )}

            {/* Inline Confirmation Modal (no window.confirm) */}
            {confirmDialog && (
                <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4">
                    <div className="bg-white dark:bg-slate-800 rounded-3xl border border-slate-200 dark:border-slate-700 shadow-2xl max-w-md w-full p-6 space-y-4">
                        <div className="flex items-center gap-3">
                            <div
                                className={`w-11 h-11 rounded-2xl flex items-center justify-center shrink-0 ${
                                    confirmDialog.tone === 'danger' ? 'bg-rose-50 text-rose-600' : 'bg-sky-50 text-sky-600'
                                }`}
                            >
                                <AlertTriangle className="w-5 h-5" />
                            </div>
                            <h3 className="text-base font-black text-slate-900 dark:text-white">{confirmDialog.title}</h3>
                        </div>
                        <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">{confirmDialog.message}</p>
                        <div className="flex items-center justify-end gap-2 pt-2">
                            <button
                                onClick={() => setConfirmDialog(null)}
                                className="px-4 py-2 rounded-xl text-xs font-bold text-slate-600 hover:bg-slate-100"
                            >
                                انصراف
                            </button>
                            <button
                                onClick={confirmDialog.onConfirm}
                                className={`px-4 py-2 rounded-xl text-xs font-bold text-white shadow-sm ${
                                    confirmDialog.tone === 'danger'
                                        ? 'bg-rose-600 hover:bg-rose-700'
                                        : 'bg-sky-600 hover:bg-sky-700'
                                }`}
                            >
                                {confirmDialog.confirmLabel}
                            </button>
                        </div>
                    </div>
                </div>
            )}

            {/* Existing Workflow Modals */}
            <CarOrderModal
                isOpen={isCreateModalOpen}
                onClose={() => {
                    setIsCreateModalOpen(false);
                    setSelectedOrder(null);
                }}
                onSave={handleCreateOrUpdateOrder}
                username={currentUser?.username || ''}
                editOrder={selectedOrder}
            />

            <CarOrderReviewModal
                isOpen={isReviewModalOpen}
                onClose={() => setIsReviewModalOpen(false)}
                order={selectedOrder}
                conditions={conditions}
                priceStats={priceStats}
                onApproveClick={handleReviewApproveClick}
                onRejectClick={handleReviewRejectClick}
            />

            <CarOrderPaymentModal
                isOpen={isPaymentModalOpen}
                onClose={() => setIsPaymentModalOpen(false)}
                order={selectedOrder}
                onRegister={handleRegisterPayment}
            />

            <CarOrderApproveModal
                isOpen={isApproveConfirmModalOpen}
                onClose={() => setIsApproveConfirmModalOpen(false)}
                order={selectedOrder}
                finalPrice={reviewData.finalPrice}
                deliveryDeadline={reviewData.deliveryDeadline}
                deductFromStockDefault={reviewData.deductFromStock}
                onConfirm={executeApprove}
            />

            <CarOrderRejectModal
                isOpen={isRejectReasonModalOpen}
                onClose={() => setIsRejectReasonModalOpen(false)}
                initialNotes={reviewData.adminNotes}
                onConfirm={executeReject}
            />

            <CarOrderExitModal
                isOpen={isExitModalOpen}
                onClose={() => setIsExitModalOpen(false)}
                order={selectedOrder}
                onConfirm={handleConfirmExit}
            />

            {toast && <Toast message={toast.message} type={toast.type} onClose={() => setToast(null)} />}
        </div>
    );
};

export default CarOrderPage;
