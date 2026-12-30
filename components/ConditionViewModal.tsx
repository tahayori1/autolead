import React from 'react';
import type { CarSaleCondition } from '../types';
import { CloseIcon } from './icons/CloseIcon';
import { User, ClipboardCheck, Info, Sparkles, Clock, UserCheck, ShieldCheck } from 'lucide-react';
import { formatConditionDateTime, getConditionDateInfo, resolveUserFullName } from '../services/api';
import RichDescription from './RichDescription';

interface ConditionViewModalProps {
    isOpen: boolean;
    onClose: () => void;
    condition: CarSaleCondition | null;
    canSeeOwnerInfo?: boolean;
    canSeePartnerNotes?: boolean;
}

const DetailItem: React.FC<{ label: string; value: React.ReactNode; className?: string }> = ({ label, value, className = '' }) => (
    <div className={`flex flex-col p-3 rounded-lg bg-slate-50 dark:bg-slate-700/40 border border-slate-100 dark:border-slate-700/30 ${className}`}>
        <span className="text-xs text-slate-500 dark:text-slate-400">{label}</span>
        <span className="text-sm font-bold text-slate-800 dark:text-slate-100">{value}</span>
    </div>
);

const ConditionViewModal: React.FC<ConditionViewModalProps> = ({
    isOpen,
    onClose,
    condition,
    canSeeOwnerInfo = false,
    canSeePartnerNotes = false,
}) => {
    if (!isOpen || !condition) return null;

    const handlePrint = () => {
        window.print();
    };

    const creatorIdentifier = condition.created_by_name || condition.created_by || condition.createdBy;
    const creator = resolveUserFullName(creatorIdentifier) || 'کاربر سیستم';
    const editorIdentifier = condition.updated_by_name || condition.updated_by || condition.updatedBy;
    const editor = editorIdentifier ? resolveUserFullName(editorIdentifier) : null;
    const dateInfo = getConditionDateInfo(condition);

    return (
        <div className="fixed inset-0 bg-black bg-opacity-50 flex justify-center items-center z-50 p-4 print:bg-transparent print:p-0" onClick={onClose}>
            <div className="bg-white dark:bg-slate-800 rounded-lg shadow-xl w-full max-w-2xl max-h-[90vh] flex flex-col print:shadow-none print:max-h-full print:rounded-none" onClick={(e) => e.stopPropagation()}>
                <header className="p-4 border-b dark:border-slate-700 flex justify-between items-center print:hidden">
                    <h2 className="text-lg font-bold text-slate-800 dark:text-white">نمایش جزئیات شرایط فروش</h2>
                    <button onClick={onClose} className="text-slate-500 hover:text-slate-800 dark:text-slate-400">
                        <CloseIcon />
                    </button>
                </header>

                <main id="printable-area" className="p-6 overflow-y-auto space-y-4">
                    <div className="p-4 border border-sky-200 dark:border-sky-800 bg-sky-50 dark:bg-sky-950/20 rounded-lg text-center relative">
                        <h3 className="text-xl font-black text-sky-800 dark:text-sky-300">{condition.car_model} - {condition.model}</h3>
                        <div className="absolute top-2 left-2">
                            <span className={`text-[10px] px-2 py-0.5 rounded-full font-bold ${condition.is_public ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-400' : 'bg-slate-200 text-slate-600 dark:bg-slate-700 dark:text-slate-400'}`}>
                                {condition.is_public ? 'نمایش عمومی' : 'عدم نمایش'}
                            </span>
                        </div>
                    </div>

                    {/* Audit Trail: Creator & Editor Full Names (نام و نام خانوادگی) */}
                    {(creator || editor) && (
                        <div className="p-3.5 rounded-xl border border-slate-200/80 dark:border-slate-700/60 bg-slate-50/80 dark:bg-slate-900/40 grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                            <div className="flex items-center gap-2.5 p-2.5 rounded-xl bg-white dark:bg-slate-800/80 border border-slate-100 dark:border-slate-700/50">
                                <div className="w-8 h-8 rounded-xl bg-emerald-100 dark:bg-emerald-950/50 text-emerald-600 dark:text-emerald-400 flex items-center justify-center shrink-0">
                                    <User className="w-4 h-4" />
                                </div>
                                <div>
                                    <span className="text-[10px] text-slate-400 dark:text-slate-400 block font-medium">کاربر ثبت‌کننده (نام و نام خانوادگی):</span>
                                    <span className="font-bold text-slate-800 dark:text-slate-200 text-xs sm:text-sm">{creator}</span>
                                </div>
                            </div>
                            
                            <div className="flex items-center gap-2.5 p-2.5 rounded-xl bg-white dark:bg-slate-800/80 border border-slate-100 dark:border-slate-700/50">
                                <div className="w-8 h-8 rounded-xl bg-indigo-100 dark:bg-indigo-950/50 text-indigo-600 dark:text-indigo-400 flex items-center justify-center shrink-0">
                                    <UserCheck className="w-4 h-4" />
                                </div>
                                <div>
                                    <span className="text-[10px] text-indigo-500/80 block font-medium">کاربر ویرایش‌کننده (نام و نام خانوادگی):</span>
                                    <span className="font-bold text-indigo-700 dark:text-indigo-300 text-xs sm:text-sm">
                                        {editor || 'بدون ویرایش ثانویه'}
                                    </span>
                                </div>
                            </div>
                        </div>
                    )}

                    {/* Integrated Used Car Appraisal Section */}
                    {condition.expert_report_id && (
                        <div className="p-4 rounded-xl border border-indigo-150 dark:border-indigo-900/40 bg-indigo-50/40 dark:bg-indigo-950/15 flex items-start gap-3">
                            <ClipboardCheck className="w-5 h-5 text-indigo-500 shrink-0 mt-0.5" />
                            <div>
                                <h4 className="text-xs font-black text-indigo-700 dark:text-indigo-400 uppercase tracking-wider">گزارش کارشناسی خودرو متصل شده</h4>
                                <p className="text-xs text-slate-700 dark:text-slate-300 font-bold mt-1">
                                    {condition.expert_report_title || `گزارش کارشناسی کد ${condition.expert_report_id}`}
                                </p>
                            </div>
                        </div>
                    )}

                    {/* Integrated Owner Information & Free-Sale Legal Status Section (Sales Staff Only) */}
                    {canSeeOwnerInfo && (condition.owner_name || condition.contract_status || condition.attorney_status || condition.owner_notes) && (
                        <div className="p-4 rounded-xl border border-sky-200 dark:border-sky-900/50 bg-sky-50/50 dark:bg-sky-950/20 space-y-2.5">
                            <div className="flex flex-wrap items-center justify-between gap-2">
                                <div className="flex items-center gap-2">
                                    <User className="w-5 h-5 text-sky-600 dark:text-sky-400 shrink-0" />
                                    <h4 className="text-xs font-black text-sky-800 dark:text-sky-300">
                                        اطلاعات مالک و وضعیت حقوقی فروش آزاد
                                    </h4>
                                </div>
                                <span className="text-[10px] font-black px-2 py-0.5 rounded-full bg-rose-100 text-rose-700 dark:bg-rose-950/60 dark:text-rose-300 border border-rose-200 dark:border-rose-800">
                                    فقط پرسنل فروش
                                </span>
                            </div>
                            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs">
                                {condition.owner_name && (
                                    <p className="text-slate-700 dark:text-slate-300 font-bold">
                                        نام کامل مالک: <span className="text-slate-900 dark:text-white">{condition.owner_name}</span>
                                    </p>
                                )}
                                {condition.owner_phone && (
                                    <p className="text-slate-700 dark:text-slate-300 font-bold">
                                        تلفن همراه: <span className="text-slate-900 dark:text-white font-mono">{condition.owner_phone}</span>
                                    </p>
                                )}
                                {condition.owner_id && (
                                    <span className="text-[9px] bg-sky-100 dark:bg-sky-950 text-sky-700 dark:text-sky-300 font-bold px-1.5 py-0.5 rounded-full">
                                        شناسه CRM: {condition.owner_id}
                                    </span>
                                )}
                            </div>
                            {(condition.contract_status || condition.attorney_status) && (
                                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-1">
                                    {condition.contract_status && (
                                        <div className="p-2.5 rounded-lg bg-white dark:bg-slate-800/80 border border-sky-100 dark:border-sky-900/40 text-xs">
                                            <span className="text-[10px] text-slate-400 block">وضعیت قولنامه</span>
                                            <span className="font-bold text-slate-800 dark:text-slate-100">{condition.contract_status}</span>
                                        </div>
                                    )}
                                    {condition.attorney_status && (
                                        <div className="p-2.5 rounded-lg bg-white dark:bg-slate-800/80 border border-sky-100 dark:border-sky-900/40 text-xs">
                                            <span className="text-[10px] text-slate-400 block">وضعیت وکالتنامه</span>
                                            <span className="font-bold text-slate-800 dark:text-slate-100">{condition.attorney_status}</span>
                                        </div>
                                    )}
                                </div>
                            )}
                            {condition.owner_notes && (
                                <div className="p-2.5 rounded-lg bg-white dark:bg-slate-800/80 border border-sky-100 dark:border-sky-900/40 text-xs">
                                    <span className="text-[10px] text-slate-400 block mb-1">توضیحات مالک</span>
                                    <RichDescription content={condition.owner_notes} compact />
                                </div>
                            )}
                        </div>
                    )}

                    <div className="grid grid-cols-2 md:grid-cols-3 gap-3">
                        <DetailItem label="وضعیت" value={condition.status} />
                        <DetailItem label="موجودی انبار" value={`${condition.stock_quantity.toLocaleString('fa-IR')} عدد`} />
                        <DetailItem label="نوع فروش" value={condition.sale_type} className="text-indigo-600 dark:text-indigo-400" />
                        <DetailItem label="نحوه پرداخت" value={condition.pay_type} />
                        <DetailItem label="وضعیت سند" value={condition.document_status} />
                        <DetailItem label="زمان تحویل" value={condition.delivery_time} />
                    </div>
                    
                    <DetailItem label="رنگ‌های مجاز" value={condition.colors.join('، ')} className="bg-sky-50/50 dark:bg-sky-950/10" />

                    <div className="flex flex-col items-center justify-center p-3 rounded-lg bg-green-50 dark:bg-green-950/20 border border-green-200 dark:border-green-900/30 text-center">
                        <span className="text-xs text-slate-500 dark:text-slate-400">{condition.pay_type === 'نقدی' ? 'قیمت خودرو' : 'مبلغ پیش‌پرداخت'}</span>
                        <div className="my-1">
                            <span className="font-mono text-2xl font-black text-emerald-700 dark:text-emerald-400">{condition.initial_deposit.toLocaleString('fa-IR')}</span>
                            <span className="text-sm font-sans mr-1 text-slate-600 dark:text-slate-300">تومان</span>
                        </div>
                        <div className="flex flex-col items-center justify-center gap-1.5 mt-1 pt-2 border-t border-green-200/60 dark:border-green-900/40 text-xs text-slate-500 dark:text-slate-400 w-full">
                            <div className="flex flex-wrap items-center justify-center gap-x-4 gap-y-1">
                                <div className="flex items-center gap-1.5">
                                    <Clock className={`w-3.5 h-3.5 ${dateInfo.isUpdateDate ? 'text-amber-500 dark:text-amber-400' : 'text-emerald-500 dark:text-emerald-400'} shrink-0`} />
                                    <span className="text-[11px] text-slate-500 dark:text-slate-400">{dateInfo.longLabel}</span>
                                    <span className="font-mono font-bold text-slate-700 dark:text-slate-200 dir-ltr">{dateInfo.formattedDate}</span>
                                </div>
                                {dateInfo.isUpdateDate && dateInfo.createdDateFormatted && (
                                    <div className="flex items-center gap-1 text-[11px] text-slate-500 dark:text-slate-400">
                                        <Clock className="w-3 h-3 text-slate-400 shrink-0" />
                                        <span>تاریخ ثبت اولیه:</span>
                                        <span className="font-mono font-medium text-slate-600 dark:text-slate-300 dir-ltr">{dateInfo.createdDateFormatted}</span>
                                    </div>
                                )}
                            </div>
                            
                            {/* Creator and Editor audit info */}
                            {(condition.created_by_name || condition.created_by || condition.createdBy || condition.updated_by_name || condition.updated_by) && (
                                <div className="flex flex-wrap items-center justify-center gap-x-4 gap-y-1 pt-1.5 border-t border-green-200/40 dark:border-green-900/30 text-[11px]">
                                    {(condition.created_by_name || condition.created_by || condition.createdBy) && (
                                        <div className="flex items-center gap-1">
                                            <User className="w-3.5 h-3.5 text-slate-400" />
                                            <span className="text-slate-500 dark:text-slate-400">کاربر ثبت‌کننده:</span>
                                            <span className="font-bold text-slate-700 dark:text-slate-200">{condition.created_by_name || condition.created_by || condition.createdBy}</span>
                                        </div>
                                    )}
                                    {(condition.updated_by_name || condition.updated_by) && (
                                        <div className="flex items-center gap-1">
                                            <UserCheck className="w-3.5 h-3.5 text-indigo-500" />
                                            <span className="text-slate-500 dark:text-slate-400">کاربر ویرایش‌کننده:</span>
                                            <span className="font-bold text-indigo-600 dark:text-indigo-300">{condition.updated_by_name || condition.updated_by}</span>
                                        </div>
                                    )}
                                </div>
                            )}
                        </div>
                    </div>
                    
                    {condition.descriptions && (
                        <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-700/30 border border-slate-200/80 dark:border-slate-700/50 space-y-1.5">
                            <span className="text-xs font-bold text-slate-600 dark:text-slate-300 block">توضیحات بخشنامه</span>
                            <RichDescription content={condition.descriptions} />
                        </div>
                    )}

                    {canSeePartnerNotes && condition.partner_notes && (
                        <div className="p-3.5 rounded-xl bg-amber-50/70 dark:bg-amber-950/25 border border-amber-200 dark:border-amber-800/60 space-y-1.5">
                            <div className="flex items-center justify-between gap-2">
                                <span className="text-xs font-black text-amber-800 dark:text-amber-300">توضیحات ویژه همکار</span>
                                <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-amber-100 text-amber-800 dark:bg-amber-900/60 dark:text-amber-200">
                                    فقط همکاران و پرسنل فروش
                                </span>
                            </div>
                            <RichDescription content={condition.partner_notes} />
                        </div>
                    )}
                </main>
                
                <footer className="p-4 border-t dark:border-slate-700 flex justify-end gap-3 bg-slate-50 dark:bg-slate-900/20 print:hidden">
                    <button type="button" onClick={onClose} className="px-5 py-2 bg-slate-200 dark:bg-slate-700 text-slate-800 dark:text-slate-200 rounded-lg hover:bg-slate-300 dark:hover:bg-slate-600 font-bold">بستن</button>
                    <button type="button" onClick={handlePrint} className="px-5 py-2 bg-sky-600 hover:bg-sky-700 text-white rounded-lg font-bold shadow-lg shadow-sky-200 dark:shadow-none">پرینت بخشنامه</button>
                </footer>
            </div>
            <style>
                {`
                    @media print {
                        body > *:not(.fixed) {
                            display: none;
                        }
                        .fixed {
                            position: static;
                        }
                        #printable-area {
                            display: block;
                        }
                    }
                `}
            </style>
        </div>
    );
};

export default ConditionViewModal;
