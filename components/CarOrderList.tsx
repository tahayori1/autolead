import React from 'react';
import {
    CheckCircle2,
    Clock,
    Car,
    User,
    Phone,
    CreditCard,
    Trash2,
    Edit3,
    Send,
    ShieldCheck,
    XCircle,
    ArrowLeftRight,
    FileText,
    Truck,
} from 'lucide-react';
import type { CarOrder } from '../types';
import { OrderStatus } from '../types';

export type OrderViewMode = 'cards' | 'table';

interface CarOrderListProps {
    orders: CarOrder[];
    isAdmin: boolean;
    canViewCommissionAmounts: boolean;
    canSyncToCommission: boolean;
    viewMode: OrderViewMode;
    syncingOrderId?: number | null;
    onEdit: (order: CarOrder) => void;
    onDelete: (id: number) => void;
    onReview: (order: CarOrder) => void;
    onPayment: (order: CarOrder) => void;
    onExit: (order: CarOrder) => void;
    onCancel: (order: CarOrder) => void;
    onAction: (order: CarOrder, nextStatus: OrderStatus) => void;
    onSyncOrder?: (order: CarOrder) => void;
    loading: boolean;
}

const STATUS_CONFIG: Record<string, { label: string; color: string; dot: string; step: number }> = {
    [OrderStatus.DRAFT]: {
        label: 'پیش‌نویس',
        color: 'bg-slate-100 text-slate-700 border-slate-200',
        dot: 'bg-slate-400',
        step: 1,
    },
    [OrderStatus.PENDING_ADMIN]: {
        label: 'در انتظار تایید مدیر',
        color: 'bg-amber-50 text-amber-800 border-amber-200',
        dot: 'bg-amber-500',
        step: 2,
    },
    [OrderStatus.REJECTED]: {
        label: 'رد شده / ابطال',
        color: 'bg-rose-50 text-rose-700 border-rose-200',
        dot: 'bg-rose-500',
        step: 0,
    },
    [OrderStatus.PENDING_PAYMENT]: {
        label: 'منتظر پرداخت',
        color: 'bg-sky-50 text-sky-700 border-sky-200',
        dot: 'bg-sky-500',
        step: 3,
    },
    [OrderStatus.PENDING_FINANCE]: {
        label: 'بررسی مالی',
        color: 'bg-indigo-50 text-indigo-700 border-indigo-200',
        dot: 'bg-indigo-500',
        step: 3,
    },
    [OrderStatus.READY_FOR_DELIVERY]: {
        label: 'آماده تحویل',
        color: 'bg-emerald-50 text-emerald-700 border-emerald-200',
        dot: 'bg-emerald-500',
        step: 4,
    },
    [OrderStatus.EXIT_PROCESS]: {
        label: 'در حال خروج',
        color: 'bg-purple-50 text-purple-700 border-purple-200',
        dot: 'bg-purple-500',
        step: 4,
    },
    [OrderStatus.COMPLETED]: {
        label: 'تکمیل شده',
        color: 'bg-emerald-100 text-emerald-800 border-emerald-300',
        dot: 'bg-emerald-600',
        step: 4,
    },
};

const APPROVED_SET = new Set<string>([
    OrderStatus.PENDING_PAYMENT,
    OrderStatus.PENDING_FINANCE,
    OrderStatus.READY_FOR_DELIVERY,
    OrderStatus.EXIT_PROCESS,
    OrderStatus.COMPLETED,
]);

const STEPS = [
    { id: 1, label: 'ثبت سفارش' },
    { id: 2, label: 'تایید مدیر' },
    { id: 3, label: 'پرداخت و مالی' },
    { id: 4, label: 'تحویل / کمیسیون' },
];

const isOrderFromCommission = (order: CarOrder) =>
    Boolean(
        String(order.trackingCode || '').startsWith('COM-') ||
            String(order.userNotes || '').includes('[COMM_DEAL:')
    );

const fmtPrice = (val?: number) => {
    const n = Number(val || 0);
    return n > 0 ? `${n.toLocaleString('fa-IR')} ت` : '—';
};

const CarOrderList: React.FC<CarOrderListProps> = ({
    orders,
    isAdmin,
    canViewCommissionAmounts,
    canSyncToCommission,
    viewMode,
    syncingOrderId,
    onEdit,
    onDelete,
    onReview,
    onPayment,
    onExit,
    onCancel,
    onAction,
    onSyncOrder,
    loading,
}) => {
    if (loading) return null;

    if (orders.length === 0) {
        return (
            <div className="bg-white dark:bg-slate-800 text-center py-16 px-6 rounded-3xl border-2 border-dashed border-slate-200 dark:border-slate-700">
                <div className="w-16 h-16 rounded-2xl bg-slate-100 dark:bg-slate-700 mx-auto flex items-center justify-center mb-4">
                    <FileText className="w-8 h-8 text-slate-400" />
                </div>
                <p className="text-base font-bold text-slate-700 dark:text-slate-200">سفارشی با این فیلتر یافت نشد</p>
                <p className="text-xs text-slate-400 mt-1">فیلترها را تغییر دهید یا یک سفارش فروش جدید ثبت کنید.</p>
            </div>
        );
    }

    const orderedList = [...orders].reverse();

    if (viewMode === 'table') {
        return (
            <div className="bg-white dark:bg-slate-800 rounded-3xl border border-slate-200 dark:border-slate-700 shadow-sm overflow-hidden">
                <div className="overflow-x-auto">
                    <table className="w-full text-xs text-right">
                        <thead>
                            <tr className="bg-slate-50 dark:bg-slate-900/60 border-b border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300">
                                <th className="py-3 px-3 font-bold">خودرو / رنگ</th>
                                <th className="py-3 px-3 font-bold">خریدار</th>
                                <th className="py-3 px-3 font-bold">کد رهگیری</th>
                                <th className="py-3 px-3 font-bold">مبلغ نهایی</th>
                                <th className="py-3 px-3 font-bold">وضعیت</th>
                                <th className="py-3 px-3 font-bold">کمیسیون</th>
                                <th className="py-3 px-3 font-bold">ثبت‌کننده</th>
                                <th className="py-3 px-3 font-bold text-center">عملیات</th>
                            </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100 dark:divide-slate-700/70">
                            {orderedList.map((order) => {
                                const cfg = STATUS_CONFIG[order.status] || {
                                    label: 'نامشخص',
                                    color: 'bg-slate-100 text-slate-600 border-slate-200',
                                    dot: 'bg-slate-400',
                                    step: 1,
                                };
                                const approved = APPROVED_SET.has(order.status);
                                const linkedComm = approved || isOrderFromCommission(order);

                                return (
                                    <tr key={order.id} className="hover:bg-slate-50/80 dark:hover:bg-slate-700/30 transition">
                                        <td className="py-3 px-3">
                                            <div className="font-extrabold text-slate-800 dark:text-white">
                                                {order.carName}
                                            </div>
                                            <div className="text-[11px] text-slate-400">{order.selectedColor || 'بدون رنگ'}</div>
                                        </td>
                                        <td className="py-3 px-3">
                                            <div className="font-bold text-slate-700 dark:text-slate-200">{order.buyerName}</div>
                                            <div className="text-[10px] text-slate-400 font-mono" dir="ltr">
                                                {order.buyerPhone}
                                            </div>
                                        </td>
                                        <td className="py-3 px-3 font-mono text-[11px] text-sky-700 dark:text-sky-400">
                                            {order.trackingCode || '—'}
                                        </td>
                                        <td className="py-3 px-3 font-mono font-bold text-emerald-700 dark:text-emerald-400">
                                            {fmtPrice(order.finalPrice || order.proposedPrice)}
                                        </td>
                                        <td className="py-3 px-3">
                                            <span className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[10px] font-bold border ${cfg.color}`}>
                                                <span className={`w-1.5 h-1.5 rounded-full ${cfg.dot}`} />
                                                {cfg.label}
                                            </span>
                                        </td>
                                        <td className="py-3 px-3">
                                            {linkedComm ? (
                                                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-indigo-50 text-indigo-700 border border-indigo-200">
                                                    <CheckCircle2 className="w-3 h-3" />
                                                    متصل
                                                </span>
                                            ) : (
                                                <span className="text-slate-300 text-[10px]">پس از تایید</span>
                                            )}
                                        </td>
                                        <td className="py-3 px-3 text-slate-500">@{order.createdBy}</td>
                                        <td className="py-3 px-3">
                                            <div className="flex items-center justify-center gap-1.5">
                                                {isAdmin && order.status === OrderStatus.PENDING_ADMIN && (
                                                    <button
                                                        onClick={() => onReview(order)}
                                                        className="px-2.5 py-1 rounded-lg bg-sky-600 text-white text-[10px] font-bold hover:bg-sky-700"
                                                    >
                                                        بررسی
                                                    </button>
                                                )}
                                                {order.status === OrderStatus.PENDING_PAYMENT && (
                                                    <button
                                                        onClick={() => onPayment(order)}
                                                        className="px-2.5 py-1 rounded-lg bg-amber-500 text-white text-[10px] font-bold hover:bg-amber-600"
                                                    >
                                                        ثبت فیش
                                                    </button>
                                                )}
                                                {isAdmin && order.status === OrderStatus.PENDING_FINANCE && (
                                                    <button
                                                        onClick={() => onAction(order, OrderStatus.READY_FOR_DELIVERY)}
                                                        className="px-2.5 py-1 rounded-lg bg-emerald-600 text-white text-[10px] font-bold hover:bg-emerald-700"
                                                    >
                                                        تایید مالی
                                                    </button>
                                                )}
                                                {order.status === OrderStatus.READY_FOR_DELIVERY && (
                                                    <button
                                                        onClick={() => onExit(order)}
                                                        className="px-2.5 py-1 rounded-lg bg-indigo-600 text-white text-[10px] font-bold hover:bg-indigo-700"
                                                    >
                                                        خروج
                                                    </button>
                                                )}
                                                {canSyncToCommission && approved && onSyncOrder && (
                                                    <button
                                                        onClick={() => onSyncOrder(order)}
                                                        disabled={syncingOrderId === order.id}
                                                        className="p-1.5 rounded-lg bg-indigo-50 text-indigo-700 hover:bg-indigo-100 border border-indigo-200 disabled:opacity-50"
                                                        title="ارسال / همگام‌سازی با کمیسیون"
                                                    >
                                                        <ArrowLeftRight className={`w-3.5 h-3.5 ${syncingOrderId === order.id ? 'animate-spin' : ''}`} />
                                                    </button>
                                                )}
                                                {(order.status === OrderStatus.DRAFT || order.status === OrderStatus.REJECTED) && (
                                                    <button
                                                        onClick={() => onEdit(order)}
                                                        className="p-1.5 rounded-lg text-slate-600 hover:bg-slate-100"
                                                        title="ویرایش"
                                                    >
                                                        <Edit3 className="w-3.5 h-3.5" />
                                                    </button>
                                                )}
                                                {[OrderStatus.DRAFT, OrderStatus.PENDING_ADMIN, OrderStatus.REJECTED].includes(order.status) ? (
                                                    <button
                                                        onClick={() => onDelete(order.id)}
                                                        className="p-1.5 rounded-lg text-rose-500 hover:bg-rose-50"
                                                        title="حذف"
                                                    >
                                                        <Trash2 className="w-3.5 h-3.5" />
                                                    </button>
                                                ) : (
                                                    <button
                                                        onClick={() => onCancel(order)}
                                                        className="p-1.5 rounded-lg text-rose-500 hover:bg-rose-50"
                                                        title="ابطال معامله"
                                                    >
                                                        <XCircle className="w-3.5 h-3.5" />
                                                    </button>
                                                )}
                                            </div>
                                        </td>
                                    </tr>
                                );
                            })}
                        </tbody>
                    </table>
                </div>
            </div>
        );
    }

    return (
        <div className="grid grid-cols-1 gap-4">
            {orderedList.map((order) => {
                const cfg = STATUS_CONFIG[order.status] || {
                    label: 'نامشخص',
                    color: 'bg-slate-100 text-slate-600 border-slate-200',
                    dot: 'bg-slate-400',
                    step: 1,
                };
                const approved = APPROVED_SET.has(order.status);
                const fromCommission = isOrderFromCommission(order);

                return (
                    <div
                        key={order.id}
                        className="group bg-white dark:bg-slate-800 rounded-3xl border border-slate-200/90 dark:border-slate-700 shadow-xs hover:shadow-md hover:border-sky-300/70 transition-all overflow-hidden"
                    >
                        <div className="p-5 sm:p-6 space-y-4">
                            {/* Top Row */}
                            <div className="flex flex-wrap items-start justify-between gap-3">
                                <div className="flex items-start gap-3">
                                    <div className="w-11 h-11 rounded-2xl bg-sky-50 dark:bg-sky-900/30 border border-sky-100 dark:border-sky-800 flex items-center justify-center shrink-0 text-sky-600">
                                        <Car className="w-5 h-5" />
                                    </div>
                                    <div>
                                        <div className="flex flex-wrap items-center gap-2">
                                            <h3 className="text-base sm:text-lg font-black text-slate-900 dark:text-white">
                                                {order.carName}
                                            </h3>
                                            {order.selectedColor && (
                                                <span className="text-xs font-bold text-slate-500 bg-slate-100 dark:bg-slate-700 px-2 py-0.5 rounded-lg">
                                                    {order.selectedColor}
                                                </span>
                                            )}
                                            <span className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-bold border ${cfg.color}`}>
                                                <span className={`w-1.5 h-1.5 rounded-full ${cfg.dot}`} />
                                                {cfg.label}
                                            </span>
                                            {(approved || fromCommission) && (
                                                <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-indigo-50 text-indigo-700 border border-indigo-200">
                                                    <ArrowLeftRight className="w-3 h-3" />
                                                    {fromCommission ? 'منتقل‌شده از کمیسیون' : 'متصل به کمیسیون و پاداش'}
                                                </span>
                                            )}
                                        </div>
                                        {order.conditionSummary && (
                                            <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 line-clamp-1">
                                                {order.conditionSummary}
                                            </p>
                                        )}
                                    </div>
                                </div>

                                <div className="text-left flex flex-col items-end gap-1">
                                    {order.trackingCode && (
                                        <span className="font-mono text-[11px] font-bold text-sky-700 bg-sky-50 dark:bg-sky-900/30 border border-sky-200 dark:border-sky-800 px-2.5 py-1 rounded-xl">
                                            {order.trackingCode}
                                        </span>
                                    )}
                                    <span className="font-mono text-[11px] text-slate-400 flex items-center gap-1">
                                        <Clock className="w-3 h-3" />
                                        {order.createdAt}
                                    </span>
                                </div>
                            </div>

                            {/* 4-Step Visual Progress Tracker */}
                            {cfg.step > 0 && (
                                <div className="grid grid-cols-4 gap-2 bg-slate-50/80 dark:bg-slate-900/40 p-2.5 rounded-2xl border border-slate-100 dark:border-slate-800">
                                    {STEPS.map((st) => {
                                        const done = cfg.step >= st.id;
                                        return (
                                            <div key={st.id} className="flex flex-col gap-1.5">
                                                <div
                                                    className={`h-1.5 rounded-full transition-all ${
                                                        done ? 'bg-emerald-500' : 'bg-slate-200 dark:bg-slate-700'
                                                    }`}
                                                />
                                                <div
                                                    className={`text-[10px] font-bold flex items-center gap-1 ${
                                                        done ? 'text-emerald-700 dark:text-emerald-400' : 'text-slate-400'
                                                    }`}
                                                >
                                                    {done && <CheckCircle2 className="w-3 h-3 shrink-0" />}
                                                    <span className="truncate">{st.label}</span>
                                                </div>
                                            </div>
                                        );
                                    })}
                                </div>
                            )}

                            {/* Info Grid */}
                            <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 text-xs bg-slate-50 dark:bg-slate-900/50 p-4 rounded-2xl border border-slate-100 dark:border-slate-800">
                                <div>
                                    <div className="text-[11px] text-slate-400 mb-1 flex items-center gap-1">
                                        <User className="w-3.5 h-3.5" /> خریدار
                                    </div>
                                    <div className="font-extrabold text-slate-800 dark:text-white">{order.buyerName}</div>
                                    <div className="text-[11px] text-slate-500 font-mono mt-0.5 flex items-center gap-1" dir="ltr">
                                        <Phone className="w-3 h-3" /> {order.buyerPhone}
                                    </div>
                                </div>
                                <div>
                                    <div className="text-[11px] text-slate-400 mb-1">منبع / فروشنده</div>
                                    <div className="font-bold text-slate-700 dark:text-slate-200">
                                        {order.sellerType === 'COMPANY_WAREHOUSE'
                                            ? 'انبار شرکت'
                                            : order.sellerName || 'سایر / همکار'}
                                    </div>
                                </div>
                                <div>
                                    <div className="text-[11px] text-slate-400 mb-1">قیمت پیشنهادی</div>
                                    <div className="font-mono font-bold text-slate-700 dark:text-slate-200">
                                        {fmtPrice(order.proposedPrice)}
                                    </div>
                                </div>
                                <div>
                                    <div className="text-[11px] text-slate-400 mb-1">قیمت نهایی مصوب</div>
                                    <div className="font-mono font-black text-emerald-600 dark:text-emerald-400">
                                        {order.finalPrice ? fmtPrice(order.finalPrice) : 'در انتظار تایید'}
                                    </div>
                                </div>
                            </div>

                            {/* STRICT GM-ONLY Commission & Profit Breakdown */}
                            {canViewCommissionAmounts &&
                                ((order.purchasePrice && order.purchasePrice > 0) ||
                                    (order.shippingCost && order.shippingCost > 0) ||
                                    (order.netCommission !== undefined && order.netCommission !== 0)) && (
                                    <div className="p-3.5 bg-gradient-to-l from-emerald-50/70 to-indigo-50/60 dark:from-emerald-950/20 dark:to-indigo-950/20 rounded-2xl border border-emerald-200/70 dark:border-emerald-900/40 flex flex-wrap items-center justify-between gap-3 text-xs">
                                        <span className="inline-flex items-center gap-1 text-[10px] font-black text-emerald-800 bg-white/80 px-2 py-0.5 rounded-lg border border-emerald-200">
                                            <ShieldCheck className="w-3 h-3" /> محرمانه — فقط مدیر کل
                                        </span>
                                        <div className="flex flex-wrap items-center gap-4 text-[11px]">
                                            <span>
                                                خرید: <b className="font-mono">{fmtPrice(order.purchasePrice)}</b>
                                            </span>
                                            <span>
                                                حمل: <b className="font-mono text-amber-700">{fmtPrice(order.shippingCost)}</b>
                                            </span>
                                            <span>
                                                کمیسیون خالص:{' '}
                                                <b className={`font-mono ${(order.netCommission || 0) >= 0 ? 'text-emerald-700' : 'text-rose-600'}`}>
                                                    {fmtPrice(order.netCommission)}
                                                </b>
                                            </span>
                                            <span className="bg-amber-50 px-2.5 py-1 rounded-lg border border-amber-200 font-bold text-amber-900">
                                                پورسانت کل ({order.commissionRatePercent || 10}%):{' '}
                                                <span className="font-mono">{fmtPrice(order.totalCommissionBonus)}</span>
                                            </span>
                                        </div>
                                    </div>
                                )}

                            {/* Participating Experts (Commission Share strictly GM-only!) */}
                            {((order.partners && order.partners.length > 0) ||
                                (order.carExperts && order.carExperts.length > 0)) && (
                                <div className="flex flex-wrap items-center gap-2 text-xs">
                                    <span className="text-[11px] font-bold text-slate-500">کارشناسان مشارکت‌کننده:</span>
                                    {order.partners && order.partners.length > 0
                                        ? order.partners.map((partner, idx) => (
                                              <span
                                                  key={idx}
                                                  className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-xl bg-violet-50 text-violet-800 border border-violet-200 text-[11px] font-bold"
                                              >
                                                  {partner.name}
                                                  <span className="text-[9px] bg-white px-1.5 py-0.5 rounded-md text-violet-700">
                                                      {partner.side}
                                                  </span>
                                                  {canViewCommissionAmounts && order.partnerCommissionShare ? (
                                                      <span className="text-[10px] font-mono opacity-80">
                                                          ({order.partnerCommissionShare.toLocaleString('fa-IR')} ت)
                                                      </span>
                                                  ) : null}
                                              </span>
                                          ))
                                        : order.carExperts!.map((exp, idx) => (
                                              <span
                                                  key={idx}
                                                  className="px-2.5 py-1 rounded-xl bg-slate-100 text-slate-700 border border-slate-200 text-[11px] font-bold"
                                              >
                                                  {exp}
                                              </span>
                                          ))}
                                </div>
                            )}

                            {/* Action Footer */}
                            <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-slate-100 dark:border-slate-700">
                                <span className="text-[11px] text-slate-400">
                                    ثبت توسط: <b className="text-slate-600 dark:text-slate-300">@{order.createdBy}</b>
                                </span>

                                <div className="flex flex-wrap items-center gap-2">
                                    {[OrderStatus.DRAFT, OrderStatus.PENDING_ADMIN, OrderStatus.REJECTED].includes(order.status) ? (
                                        <button
                                            onClick={() => onDelete(order.id)}
                                            className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl text-xs font-bold text-rose-600 hover:bg-rose-50 transition"
                                        >
                                            <Trash2 className="w-3.5 h-3.5" /> حذف
                                        </button>
                                    ) : (
                                        <button
                                            onClick={() => onCancel(order)}
                                            className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl text-xs font-bold text-rose-600 border border-rose-200 hover:bg-rose-50 transition"
                                        >
                                            <XCircle className="w-3.5 h-3.5" /> ابطال
                                        </button>
                                    )}

                                    {canSyncToCommission && approved && onSyncOrder && (
                                        <button
                                            onClick={() => onSyncOrder(order)}
                                            disabled={syncingOrderId === order.id}
                                            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold bg-indigo-50 text-indigo-700 border border-indigo-200 hover:bg-indigo-100 transition disabled:opacity-60"
                                        >
                                            <ArrowLeftRight className={`w-3.5 h-3.5 ${syncingOrderId === order.id ? 'animate-spin' : ''}`} />
                                            همگام‌سازی کمیسیون
                                        </button>
                                    )}

                                    {(order.status === OrderStatus.DRAFT || order.status === OrderStatus.REJECTED) && (
                                        <button
                                            onClick={() => onEdit(order)}
                                            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-bold bg-sky-600 hover:bg-sky-700 text-white shadow-xs transition"
                                        >
                                            {order.status === OrderStatus.DRAFT ? <Send className="w-3.5 h-3.5" /> : <Edit3 className="w-3.5 h-3.5" />}
                                            {order.status === OrderStatus.DRAFT ? 'ویرایش و ارسال' : 'اصلاح و ارسال مجدد'}
                                        </button>
                                    )}

                                    {isAdmin && order.status === OrderStatus.PENDING_ADMIN && (
                                        <button
                                            onClick={() => onReview(order)}
                                            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-bold bg-emerald-600 hover:bg-emerald-700 text-white shadow-sm transition"
                                        >
                                            <ShieldCheck className="w-3.5 h-3.5" /> بررسی و تایید نهایی
                                        </button>
                                    )}

                                    {order.status === OrderStatus.PENDING_PAYMENT && (
                                        <button
                                            onClick={() => onPayment(order)}
                                            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-bold bg-amber-500 hover:bg-amber-600 text-white shadow-xs transition"
                                        >
                                            <CreditCard className="w-3.5 h-3.5" /> ثبت فیش واریزی
                                        </button>
                                    )}

                                    {isAdmin && order.status === OrderStatus.PENDING_FINANCE && (
                                        <button
                                            onClick={() => onAction(order, OrderStatus.READY_FOR_DELIVERY)}
                                            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-bold bg-emerald-600 hover:bg-emerald-700 text-white shadow-xs transition"
                                        >
                                            <CheckCircle2 className="w-3.5 h-3.5" /> تایید مالی نهایی
                                        </button>
                                    )}

                                    {order.status === OrderStatus.READY_FOR_DELIVERY && (
                                        <button
                                            onClick={() => onExit(order)}
                                            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-bold bg-indigo-600 hover:bg-indigo-700 text-white shadow-xs transition"
                                        >
                                            <Truck className="w-3.5 h-3.5" /> ارسال به واحد خروج
                                        </button>
                                    )}
                                </div>
                            </div>
                        </div>
                    </div>
                );
            })}
        </div>
    );
};

export default CarOrderList;
