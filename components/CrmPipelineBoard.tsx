import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  Award,
  CheckCircle2,
  ClipboardCheck,
  Clock,
  Loader2,
  MessageSquare,
  Phone,
  Plus,
  RefreshCw,
  Search,
  Send,
  Settings2,
  ShieldAlert,
  Star,
  UserCheck,
  Users,
  X,
  Car,
  Sparkles,
} from "lucide-react";
import type { MyProfile, StaffUser } from "../types";
import {
  CRM_CUSTOMER_ROLES,
  getMissingRequiredActions,
  getNextPipelineStage,
  getPhaseColorStyle,
  getPrevPipelineStage,
  type CrmCustomerRole,
  type CrmPhaseDef,
  type CrmStageDef,
} from "../utils/crmPipelineConfig";
import {
  createPipelineCustomer,
  fetchPipelineCustomerDetail,
  fetchPipelineCustomers,
  fetchPipelineSummary,
  recordPipelineSurveyAction,
  syncPipelineFromCrm,
  transitionPipelineCustomer,
  updatePipelineCustomer,
  type PipelineCustomer,
  type PipelineLogItem,
  type PipelineTranscriptSummary,
} from "../services/crmPipelineClient";
import PersianDatePicker from "./PersianDatePicker";
import CrmStageDesignerModal from "./CrmStageDesignerModal";

interface CrmPipelineBoardProps {
  loggedInUser?: MyProfile | null;
  staffUsers?: StaffUser[];
  enforceVisibility?: boolean;
  onNotify?: (msg: string, type: "success" | "error") => void;
  onOpenSurveyModal?: (phone: string, fullName: string, carModel: string) => void;
}

const ROLE_BADGES: Record<CrmCustomerRole, string> = {
  buyer: "bg-sky-100 text-sky-800 dark:bg-sky-900/40 dark:text-sky-200",
  seller: "bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-200",
  both: "bg-violet-100 text-violet-800 dark:bg-violet-900/40 dark:text-violet-200",
};

const ACTION_TYPE_LABELS: Record<string, string> = {
  created: "ایجاد پرونده",
  updated: "ویرایش اطلاعات و چک‌لیست",
  stage_advance: "انتقال به مرحله بعد",
  stage_back: "بازگشت به مرحله قبل",
  stage_override: "عبور مدیریتی از مرحله",
};

const CrmPipelineBoard: React.FC<CrmPipelineBoardProps> = ({
  loggedInUser,
  staffUsers = [],
  enforceVisibility = true,
  onNotify,
  onOpenSurveyModal,
}) => {
  const visibilityScope: "mine" | "all" = enforceVisibility ? "mine" : "all";
  const [phases, setPhases] = useState<CrmPhaseDef[]>([]);
  const [stages, setStages] = useState<CrmStageDef[]>([]);
  const [canEditConfig, setCanEditConfig] = useState(false);

  const [totalCustomers, setTotalCustomers] = useState(0);
  const [pendingActionsCount, setPendingActionsCount] = useState(0);
  const [phaseCounts, setPhaseCounts] = useState<Record<string, number>>({});
  const [stageCounts, setStageCounts] = useState<Record<string, number>>({});
  const [roleCounts, setRoleCounts] = useState<Record<CrmCustomerRole, number>>({
    buyer: 0,
    seller: 0,
    both: 0,
  });

  const [activePhase, setActivePhase] = useState<string>("all");
  const [activeStage, setActiveStage] = useState<string>("all");
  const [roleFilter, setRoleFilter] = useState<string>("all");
  const [assignedFilter, setAssignedFilter] = useState<string>("all");
  const [onlyMissing, setOnlyMissing] = useState(false);
  const [searchText, setSearchText] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");

  const [customers, setCustomers] = useState<PipelineCustomer[]>([]);
  const [listTotal, setListTotal] = useState(0);
  const [loadingSummary, setLoadingSummary] = useState(true);
  const [loadingList, setLoadingList] = useState(true);
  const [syncing, setSyncing] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Designer modal
  const [designerOpen, setDesignerOpen] = useState(false);

  // Add Customer modal
  const [addOpen, setAddOpen] = useState(false);
  const [addForm, setAddForm] = useState({
    phone: "",
    fullName: "",
    customerRole: "buyer" as CrmCustomerRole,
    carModel: "",
    assignedTo: "",
    initialStage: "",
    note: "",
  });
  const [addSubmitting, setAddSubmitting] = useState(false);

  // Customer Detail Drawer
  const [selectedPhone, setSelectedPhone] = useState<string | null>(null);
  const [detailCustomer, setDetailCustomer] = useState<PipelineCustomer | null>(null);
  const [detailLogs, setDetailLogs] = useState<PipelineLogItem[]>([]);
  const [detailTranscripts, setDetailTranscripts] = useState<PipelineTranscriptSummary[]>([]);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailSaving, setDetailSaving] = useState(false);
  const [detailFields, setDetailFields] = useState({
    fullName: "",
    customerRole: "buyer" as CrmCustomerRole,
    assignedTo: "",
    carModel: "",
    budgetText: "",
    contractNumber: "",
    paidAmount: "",
    chassisNumber: "",
    plateNumber: "",
    meetingAt: "",
    nextFollowupAt: "",
    deliveryDate: "",
    lastNote: "",
  });

  // Survey action state inside drawer
  const [surveyScore, setSurveyScore] = useState<number>(5);
  const [surveyComment, setSurveyComment] = useState("");
  const [surveySaving, setSurveySaving] = useState(false);

  // Transition state inside drawer
  const [transitionNote, setTransitionNote] = useState("");
  const [adminOverride, setAdminOverride] = useState(false);
  const [transitioning, setTransitioning] = useState(false);
  const [transitionError, setTransitionError] = useState<string | null>(null);

  const isAdmin = Boolean(
    canEditConfig ||
      loggedInUser?.permission_level === 0 ||
      Number(loggedInUser?.permission_level ?? 0) >= 10 ||
      (loggedInUser as any)?.isAdmin
  );

  useEffect(() => {
    const t = setTimeout(() => setDebouncedSearch(searchText.trim()), 300);
    return () => clearTimeout(t);
  }, [searchText]);

  const stageMap = useMemo(() => {
    const m: Record<string, CrmStageDef> = {};
    for (const s of stages) m[s.id] = s;
    return m;
  }, [stages]);

  const phaseMap = useMemo(() => {
    const m: Record<string, CrmPhaseDef> = {};
    for (const p of phases) m[p.id] = p;
    return m;
  }, [phases]);

  const visibleStages = useMemo(() => {
    if (activePhase === "all") return stages;
    return stages.filter((s) => s.phase === activePhase);
  }, [stages, activePhase]);

  const loadSummary = useCallback(async () => {
    setLoadingSummary(true);
    try {
      const s = await fetchPipelineSummary(visibilityScope);
      setPhases(s.phases);
      setStages(s.stages);
      setCanEditConfig(Boolean(s.canEditConfig));
      setTotalCustomers(s.total);
      setPendingActionsCount(s.pendingActionsCount);
      setPhaseCounts(s.phaseCounts || {});
      setStageCounts(s.stageCounts || {});
      setRoleCounts(s.roleCounts || { buyer: 0, seller: 0, both: 0 });
      setErrorMsg(null);
    } catch (err: any) {
      setErrorMsg(err?.message || "خطا در دریافت آمار پایپ‌لاین CRM");
    } finally {
      setLoadingSummary(false);
    }
  }, [visibilityScope]);

  const loadCustomers = useCallback(async () => {
    setLoadingList(true);
    try {
      const res = await fetchPipelineCustomers({
        phase: activePhase,
        stage: activeStage,
        role: roleFilter,
        assignedTo: assignedFilter,
        search: debouncedSearch,
        onlyMissingActions: onlyMissing,
        visibilityScope,
        limit: 80,
        offset: 0,
      });
      setCustomers(res.customers);
      setListTotal(res.total);
      setErrorMsg(null);
    } catch (err: any) {
      setErrorMsg(err?.message || "خطا در دریافت مشتریان پایپ‌لاین");
    } finally {
      setLoadingList(false);
    }
  }, [activePhase, activeStage, roleFilter, assignedFilter, debouncedSearch, onlyMissing, visibilityScope]);

  useEffect(() => {
    loadSummary();
  }, [loadSummary]);

  useEffect(() => {
    loadCustomers();
  }, [loadCustomers]);

  const hydrateDetailFields = (c: PipelineCustomer) => {
    setDetailFields({
      fullName: c.fullName || "",
      customerRole: c.customerRole,
      assignedTo: c.assignedTo || "",
      carModel: c.carModel || "",
      budgetText: c.budgetText || "",
      contractNumber: c.contractNumber || "",
      paidAmount: c.paidAmount || "",
      chassisNumber: c.chassisNumber || "",
      plateNumber: c.plateNumber || "",
      meetingAt: c.meetingAt || "",
      nextFollowupAt: c.nextFollowupAt || "",
      deliveryDate: c.deliveryDate || "",
      lastNote: c.lastNote || "",
    });
  };

  const openCustomerDrawer = async (phone: string) => {
    setSelectedPhone(phone);
    setDetailLoading(true);
    setTransitionError(null);
    setTransitionNote("");
    setAdminOverride(false);
    setSurveyComment("");
    try {
      const res = await fetchPipelineCustomerDetail(phone);
      setDetailCustomer(res.customer);
      setDetailLogs(res.logs || []);
      setDetailTranscripts(res.transcripts || []);
      hydrateDetailFields(res.customer);
    } catch (err: any) {
      onNotify?.(err?.message || "خطا در بارگذاری پرونده مشتری", "error");
      setSelectedPhone(null);
    } finally {
      setDetailLoading(false);
    }
  };

  const refreshDetailAndLists = async (phone: string, updated?: PipelineCustomer) => {
    if (updated) {
      setDetailCustomer(updated);
      hydrateDetailFields(updated);
    }
    try {
      const det = await fetchPipelineCustomerDetail(phone);
      setDetailCustomer(det.customer);
      setDetailLogs(det.logs || []);
      setDetailTranscripts(det.transcripts || []);
      hydrateDetailFields(det.customer);
    } catch {
      // ignore
    }
    loadSummary();
    loadCustomers();
  };

  const handleSync = async () => {
    setSyncing(true);
    try {
      const r = await syncPipelineFromCrm({ autoPromoteAnswered: true });
      onNotify?.(
        `همگام‌سازی انجام شد: ${r.importedContacts.toLocaleString("fa-IR")} مشتری جدید، ${r.updatedCalls.toLocaleString("fa-IR")} به‌روزرسانی تماس و ${r.promotedToFollowUp.toLocaleString("fa-IR")} انتقال خودکار به مرحله پیگیری.`,
        "success"
      );
      await Promise.all([loadSummary(), loadCustomers()]);
    } catch (err: any) {
      onNotify?.(err?.message || "خطا در همگام‌سازی از سرنخ‌ها و تماس‌ها", "error");
    } finally {
      setSyncing(false);
    }
  };

  const handleCreateCustomer = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!addForm.phone.trim()) {
      onNotify?.("شماره تماس مشتری الزامی است.", "error");
      return;
    }
    setAddSubmitting(true);
    try {
      const res = await createPipelineCustomer({
        phone: addForm.phone.trim(),
        fullName: addForm.fullName.trim(),
        customerRole: addForm.customerRole,
        carModel: addForm.carModel.trim(),
        assignedTo: addForm.assignedTo || undefined,
        initialStage: addForm.initialStage || undefined,
        note: addForm.note.trim(),
      });
      onNotify?.("مشتری جدید با موفقیت در پایپ‌لاین ثبت شد.", "success");
      setAddOpen(false);
      setAddForm({
        phone: "",
        fullName: "",
        customerRole: "buyer",
        carModel: "",
        assignedTo: "",
        initialStage: "",
        note: "",
      });
      await Promise.all([loadSummary(), loadCustomers()]);
      openCustomerDrawer(res.customer.phoneNorm);
    } catch (err: any) {
      onNotify?.(err?.message || "خطا در ثبت مشتری جدید", "error");
    } finally {
      setAddSubmitting(false);
    }
  };

  const handleToggleChecklist = async (actionId: string, checked: boolean) => {
    if (!detailCustomer) return;
    setDetailSaving(true);
    setTransitionError(null);
    try {
      const res = await updatePipelineCustomer(detailCustomer.phoneNorm, {
        checklist: { [actionId]: checked },
        logNote: checked ? "تکمیل اقدام مرحله" : "برداشتن تیک اقدام مرحله",
      });
      await refreshDetailAndLists(detailCustomer.phoneNorm, res.customer);
    } catch (err: any) {
      onNotify?.(err?.message || "خطا در ذخیره وضعیت اقدام", "error");
    } finally {
      setDetailSaving(false);
    }
  };

  const handleSaveDetailFields = async () => {
    if (!detailCustomer) return;
    setDetailSaving(true);
    setTransitionError(null);
    try {
      const res = await updatePipelineCustomer(detailCustomer.phoneNorm, {
        ...detailFields,
        logNote: "ذخیره اطلاعات پرونده و فیلدهای مرحله",
      });
      onNotify?.("اطلاعات پرونده مشتری ذخیره شد.", "success");
      await refreshDetailAndLists(detailCustomer.phoneNorm, res.customer);
    } catch (err: any) {
      onNotify?.(err?.message || "خطا در ذخیره اطلاعات پرونده", "error");
    } finally {
      setDetailSaving(false);
    }
  };

  const handleSurveyAction = async (surveyNumber: number, kind: "sent" | "recorded") => {
    if (!detailCustomer) return;
    setSurveySaving(true);
    setTransitionError(null);
    try {
      const res = await recordPipelineSurveyAction(detailCustomer.phoneNorm, {
        surveyNumber,
        kind,
        ...(kind === "recorded" ? { score: surveyScore, comment: surveyComment } : {}),
      });
      onNotify?.(
        kind === "sent"
          ? `ارسال نظرسنجی ${surveyNumber.toLocaleString("fa-IR")} ثبت شد.`
          : `امتیاز نظرسنجی ${surveyNumber.toLocaleString("fa-IR")} ذخیره شد.`,
        "success"
      );
      setSurveyComment("");
      await refreshDetailAndLists(detailCustomer.phoneNorm, res.customer);
    } catch (err: any) {
      onNotify?.(err?.message || "خطا در ثبت نظرسنجی", "error");
    } finally {
      setSurveySaving(false);
    }
  };

  const handleTransition = async (targetStage: string) => {
    if (!detailCustomer) return;
    setTransitioning(true);
    setTransitionError(null);
    try {
      const res = await transitionPipelineCustomer(detailCustomer.phoneNorm, {
        targetStage,
        note: transitionNote.trim(),
        adminOverride: isAdmin && adminOverride,
      });
      const targetTitle = stageMap[targetStage]?.title || targetStage;
      onNotify?.(`مشتری با موفقیت به مرحله «${targetTitle}» منتقل شد.`, "success");
      setTransitionNote("");
      setAdminOverride(false);
      await refreshDetailAndLists(detailCustomer.phoneNorm, res.customer);
    } catch (err: any) {
      setTransitionError(err?.message || "انتقال به مرحله مقصد مجاز نیست.");
    } finally {
      setTransitioning(false);
    }
  };

  const getStageLabel = (id: string | null) => (id && stageMap[id]?.title) || id || "-";

  const currentStageDef = detailCustomer ? stageMap[detailCustomer.stage] : null;
  const nextStageDef = detailCustomer ? getNextPipelineStage(detailCustomer.stage, stages) : null;
  const prevStageDef = detailCustomer ? getPrevPipelineStage(detailCustomer.stage, stages) : null;
  const missingActions = detailCustomer
    ? getMissingRequiredActions(detailCustomer.stage, detailCustomer.checklist, stages)
    : [];

  const getAssigneeName = (username: string) => {
    if (!username) return "تعیین‌نشده";
    const found = staffUsers.find((s) => s.username === username);
    return found ? (found as any).full_name || found.fullName || found.username : username;
  };

  return (
    <div className="space-y-4" dir="rtl">
      {/* Top KPI & Actions Bar */}
      <div className="bg-white dark:bg-slate-800 rounded-2xl border border-slate-200 dark:border-slate-700 p-4 shadow-sm space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div>
            <h3 className="text-base sm:text-lg font-extrabold text-slate-800 dark:text-slate-100 flex items-center gap-2">
              <Sparkles className="w-5 h-5 text-sky-600" />
              فرایند گام‌بندی‌شده استاندارد CRM (قابل طراحی و تغییر)
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              هر شماره تماس یک مشتری یکتا (خریدار / فروشنده خودرو) است و عبور از هر مرحله نیازمند تکمیل اقدامات الزامی همان مرحله است.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {isAdmin && (
              <button
                type="button"
                onClick={() => setDesignerOpen(true)}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-bold bg-indigo-600 hover:bg-indigo-700 text-white shadow-sm transition-colors"
              >
                <Settings2 className="w-4 h-4" />
                طراحی و ویرایش مراحل CRM
              </button>
            )}
            <button
              type="button"
              onClick={handleSync}
              disabled={syncing}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-bold bg-emerald-600 hover:bg-emerald-700 text-white shadow-sm disabled:opacity-60 transition-colors"
            >
              {syncing ? <Loader2 className="w-4 h-4 animate-spin" /> : <RefreshCw className="w-4 h-4" />}
              همگام‌سازی از سرنخ‌ها و تماس‌ها
            </button>
            <button
              type="button"
              onClick={() => {
                setAddForm((f) => ({
                  ...f,
                  assignedTo: loggedInUser?.username || "",
                  initialStage: activeStage !== "all" ? activeStage : stages[0]?.id || "",
                }));
                setAddOpen(true);
              }}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-bold bg-sky-600 hover:bg-sky-700 text-white shadow-sm transition-colors"
            >
              <Plus className="w-4 h-4" />
              افزودن مشتری یکتا
            </button>
          </div>
        </div>

        {/* Quick KPIs */}
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5">
          <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-900/50 border border-slate-200 dark:border-slate-700">
            <div className="text-[11px] font-semibold text-slate-500">کل مشتریان یکتا</div>
            <div className="text-lg font-extrabold text-slate-800 dark:text-slate-100 mt-0.5">
              {totalCustomers.toLocaleString("fa-IR")}
            </div>
          </div>
          <div className="p-3 rounded-xl bg-amber-50 dark:bg-amber-900/20 border border-amber-200 dark:border-amber-800">
            <div className="text-[11px] font-semibold text-amber-700 dark:text-amber-300">دارای اقدام ناقص</div>
            <div className="text-lg font-extrabold text-amber-800 dark:text-amber-200 mt-0.5">
              {pendingActionsCount.toLocaleString("fa-IR")}
            </div>
          </div>
          <div className="p-3 rounded-xl bg-sky-50 dark:bg-sky-900/20 border border-sky-200 dark:border-sky-800">
            <div className="text-[11px] font-semibold text-sky-700 dark:text-sky-300">خریدار خودرو</div>
            <div className="text-lg font-extrabold text-sky-800 dark:text-sky-200 mt-0.5">
              {(roleCounts.buyer || 0).toLocaleString("fa-IR")}
            </div>
          </div>
          <div className="p-3 rounded-xl bg-orange-50 dark:bg-orange-900/20 border border-orange-200 dark:border-orange-800">
            <div className="text-[11px] font-semibold text-orange-700 dark:text-orange-300">فروشنده خودرو</div>
            <div className="text-lg font-extrabold text-orange-800 dark:text-orange-200 mt-0.5">
              {(roleCounts.seller || 0).toLocaleString("fa-IR")}
            </div>
          </div>
          <div className="p-3 rounded-xl bg-violet-50 dark:bg-violet-900/20 border border-violet-200 dark:border-violet-800">
            <div className="text-[11px] font-semibold text-violet-700 dark:text-violet-300">خریدار و فروشنده</div>
            <div className="text-lg font-extrabold text-violet-800 dark:text-violet-200 mt-0.5">
              {(roleCounts.both || 0).toLocaleString("fa-IR")}
            </div>
          </div>
          <div className="p-3 rounded-xl bg-emerald-50 dark:bg-emerald-900/20 border border-emerald-200 dark:border-emerald-800">
            <div className="text-[11px] font-semibold text-emerald-700 dark:text-emerald-300">تعداد مراحل فعال</div>
            <div className="text-lg font-extrabold text-emerald-800 dark:text-emerald-200 mt-0.5">
              {stages.length.toLocaleString("fa-IR")} مرحله
            </div>
          </div>
        </div>
      </div>

      {/* Phase Selector Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
        <button
          type="button"
          onClick={() => {
            setActivePhase("all");
            setActiveStage("all");
          }}
          className={`text-right p-3.5 rounded-2xl border transition-all ${
            activePhase === "all"
              ? "bg-slate-800 text-white border-slate-800 shadow-sm dark:bg-sky-700 dark:border-sky-600"
              : "bg-white dark:bg-slate-800 border-slate-200 dark:border-slate-700 hover:border-slate-400"
          }`}
        >
          <div className="flex items-center justify-between">
            <span className="text-sm font-extrabold">همه بخش‌ها</span>
            <span className={`px-2 py-0.5 rounded-full text-xs font-extrabold ${activePhase === "all" ? "bg-white/20 text-white" : "bg-slate-100 dark:bg-slate-700 text-slate-700 dark:text-slate-200"}`}>
              {totalCustomers.toLocaleString("fa-IR")}
            </span>
          </div>
          <p className={`text-[11px] mt-1 ${activePhase === "all" ? "text-slate-200" : "text-slate-500 dark:text-slate-400"}`}>
            نمایش تمامی {stages.length.toLocaleString("fa-IR")} مرحله پایپ‌لاین
          </p>
        </button>

        {phases.map((p) => {
          const style = getPhaseColorStyle(p.color);
          const isSelected = activePhase === p.id;
          return (
            <button
              key={p.id}
              type="button"
              onClick={() => {
                setActivePhase(p.id);
                setActiveStage("all");
              }}
              className={`text-right p-3.5 rounded-2xl border transition-all ${
                isSelected ? style.activeCard : style.inactiveCard
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-sm font-extrabold text-slate-800 dark:text-slate-100 truncate">
                  {p.title}
                </span>
                <span className={`px-2 py-0.5 rounded-full text-xs font-extrabold shrink-0 ${style.badge}`}>
                  {(phaseCounts[p.id] || 0).toLocaleString("fa-IR")}
                </span>
              </div>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1 line-clamp-1">
                {p.subtitle || `${stages.filter((s) => s.phase === p.id).length.toLocaleString("fa-IR")} مرحله`}
              </p>
            </button>
          );
        })}
      </div>

      {/* Horizontal Scrollable Dynamic Stage Stepper */}
      <div className="bg-white dark:bg-slate-800 rounded-2xl border border-slate-200 dark:border-slate-700 p-3 shadow-sm">
        <div className="flex items-center gap-2 overflow-x-auto pb-1">
          <button
            type="button"
            onClick={() => setActiveStage("all")}
            className={`shrink-0 px-3 py-2 rounded-xl border text-xs font-bold transition-all ${
              activeStage === "all"
                ? "bg-slate-800 text-white border-slate-800 dark:bg-slate-100 dark:text-slate-900"
                : "bg-slate-50 dark:bg-slate-900/50 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:border-slate-400"
            }`}
          >
            همه مراحل
          </button>

          {visibleStages.map((st) => {
            const ph = phaseMap[st.phase];
            const style = getPhaseColorStyle(ph?.color);
            const isActive = activeStage === st.id;
            const cnt = stageCounts[st.id] || 0;
            return (
              <button
                key={st.id}
                type="button"
                onClick={() => setActiveStage(st.id)}
                title={st.subtitle || st.title}
                className={`shrink-0 px-3 py-2 rounded-xl border text-xs font-bold transition-all flex items-center gap-2 ${
                  isActive
                    ? style.activeStage
                    : "bg-white dark:bg-slate-900/40 text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-700 hover:border-slate-400"
                }`}
              >
                <span
                  className={`w-5 h-5 rounded-full text-[10px] font-extrabold flex items-center justify-center ${
                    isActive ? "bg-white/25 text-white" : `${style.stepDot} text-white`
                  }`}
                >
                  {st.order.toLocaleString("fa-IR")}
                </span>
                <span className="whitespace-nowrap">{st.shortTitle || st.title}</span>
                <span
                  className={`px-1.5 py-0.5 rounded-full text-[10px] font-extrabold ${
                    isActive ? "bg-white/25 text-white" : "bg-slate-100 dark:bg-slate-700 text-slate-600 dark:text-slate-200"
                  }`}
                >
                  {cnt.toLocaleString("fa-IR")}
                </span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Filters */}
      <div className="bg-white dark:bg-slate-800 rounded-2xl border border-slate-200 dark:border-slate-700 p-3.5 shadow-sm flex flex-col lg:flex-row lg:items-center gap-3">
        <div className="relative flex-1 min-w-[220px]">
          <Search className="w-4 h-4 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={searchText}
            onChange={(e) => setSearchText(e.target.value)}
            placeholder="جستجو با شماره تماس، نام مشتری، مدل خودرو، شماره قرارداد یا پلاک..."
            className="w-full pr-9 pl-3 py-2 text-sm rounded-xl border border-slate-300 dark:border-slate-600 bg-slate-50 dark:bg-slate-900 text-slate-800 dark:text-slate-100 outline-none focus:ring-2 focus:ring-sky-500"
          />
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <select
            value={roleFilter}
            onChange={(e) => setRoleFilter(e.target.value)}
            className="px-3 py-2 text-xs font-semibold rounded-xl border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200"
          >
            <option value="all">همه نقش‌ها</option>
            <option value="buyer">خریدار خودرو</option>
            <option value="seller">فروشنده خودرو</option>
            <option value="both">خریدار و فروشنده</option>
          </select>

          <select
            value={assignedFilter}
            onChange={(e) => setAssignedFilter(e.target.value)}
            className="px-3 py-2 text-xs font-semibold rounded-xl border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200"
          >
            <option value="all">همه کارشناسان</option>
            {staffUsers.map((su) => (
              <option key={su.username} value={su.username}>
                {(su as any).full_name || su.fullName || su.username}
              </option>
            ))}
          </select>

          <label className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-amber-300 dark:border-amber-700 bg-amber-50 dark:bg-amber-900/20 text-xs font-bold text-amber-800 dark:text-amber-200 cursor-pointer">
            <input
              type="checkbox"
              checked={onlyMissing}
              onChange={(e) => setOnlyMissing(e.target.checked)}
              className="rounded border-amber-400 text-amber-600"
            />
            فقط دارای اقدام ناقص
          </label>
        </div>
      </div>

      {errorMsg && (
        <div className="p-3.5 rounded-xl bg-rose-50 dark:bg-rose-900/30 border border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-200 text-sm flex items-center gap-2">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{errorMsg}</span>
        </div>
      )}

      {/* Customers Table */}
      <div className="bg-white dark:bg-slate-800 rounded-2xl border border-slate-200 dark:border-slate-700 shadow-sm overflow-hidden">
        {loadingList || loadingSummary ? (
          <div className="py-16 flex flex-col items-center justify-center text-slate-500 gap-2">
            <Loader2 className="w-6 h-6 animate-spin text-sky-600" />
            <span className="text-sm font-semibold">در حال بارگذاری پایپ‌لاین مشتریان...</span>
          </div>
        ) : customers.length === 0 ? (
          <div className="py-16 px-4 text-center space-y-3">
            <Users className="w-10 h-10 text-slate-300 mx-auto" />
            <div className="text-sm font-bold text-slate-600 dark:text-slate-300">
              مشتری‌ای در این فیلتر یافت نشد.
            </div>
            <p className="text-xs text-slate-500">
              می‌توانید از دکمه «همگام‌سازی از سرنخ‌ها و تماس‌ها» برای انتقال شماره‌های یکتا یا «افزودن مشتری یکتا» استفاده کنید.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-right text-sm">
              <thead className="bg-slate-50 dark:bg-slate-900/60 border-b border-slate-200 dark:border-slate-700 text-xs text-slate-500 dark:text-slate-400">
                <tr>
                  <th className="py-3 px-4 font-bold">مشتری / شماره یکتا</th>
                  <th className="py-3 px-3 font-bold">نقش</th>
                  <th className="py-3 px-3 font-bold">مرحله فعلی</th>
                  <th className="py-3 px-3 font-bold">خودرو</th>
                  <th className="py-3 px-3 font-bold">تماس‌ها</th>
                  <th className="py-3 px-3 font-bold">کارشناس</th>
                  <th className="py-3 px-3 font-bold">وضعیت اقدامات الزامی</th>
                  <th className="py-3 px-4 font-bold text-left">اقدام</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-700/70">
                {customers.map((c) => {
                  const st = stageMap[c.stage];
                  const ph = st ? phaseMap[st.phase] : undefined;
                  const phStyle = getPhaseColorStyle(ph?.color);
                  const pct =
                    c.requiredActionsCount > 0
                      ? Math.round((c.completedActionsCount / c.requiredActionsCount) * 100)
                      : 100;

                  return (
                    <tr
                      key={c.phoneNorm}
                      className="hover:bg-slate-50/80 dark:hover:bg-slate-700/30 transition-colors cursor-pointer"
                      onClick={() => openCustomerDrawer(c.phoneNorm)}
                    >
                      <td className="py-3 px-4">
                        <div className="font-bold text-slate-800 dark:text-slate-100">
                          {c.fullName || "مشتری بی‌نام"}
                        </div>
                        <div className="text-xs text-slate-500 font-mono mt-0.5" dir="ltr">
                          0{c.phoneNorm}
                        </div>
                      </td>
                      <td className="py-3 px-3">
                        <span className={`px-2 py-0.5 rounded-full text-[11px] font-bold ${ROLE_BADGES[c.customerRole]}`}>
                          {CRM_CUSTOMER_ROLES[c.customerRole].short}
                        </span>
                      </td>
                      <td className="py-3 px-3">
                        <span className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-bold ${phStyle.badge}`}>
                          <span className={`w-2 h-2 rounded-full ${phStyle.stepDot}`} />
                          {st ? `${st.order}. ${st.title}` : c.stage}
                        </span>
                      </td>
                      <td className="py-3 px-3 text-xs text-slate-700 dark:text-slate-200">
                        {c.carModel || <span className="text-slate-400">—</span>}
                      </td>
                      <td className="py-3 px-3 text-xs">
                        <span className="inline-flex items-center gap-1 font-semibold text-slate-700 dark:text-slate-200">
                          <Phone className="w-3.5 h-3.5 text-emerald-600" />
                          {c.answeredCalls.toLocaleString("fa-IR")} / {c.totalCalls.toLocaleString("fa-IR")}
                        </span>
                      </td>
                      <td className="py-3 px-3 text-xs text-slate-600 dark:text-slate-300">
                        {getAssigneeName(c.assignedTo)}
                      </td>
                      <td className="py-3 px-3 min-w-[160px]">
                        <div className="flex items-center justify-between text-[11px] font-bold mb-1">
                          <span className={c.canAdvance ? "text-emerald-600 dark:text-emerald-400" : "text-amber-600 dark:text-amber-400"}>
                            {c.canAdvance ? "آماده انتقال" : `${c.completedActionsCount} از ${c.requiredActionsCount} تکمیل`}
                          </span>
                          <span className="text-slate-400">{pct}%</span>
                        </div>
                        <div className="w-full h-1.5 rounded-full bg-slate-200 dark:bg-slate-700 overflow-hidden">
                          <div
                            className={`h-full rounded-full transition-all ${c.canAdvance ? "bg-emerald-500" : "bg-amber-500"}`}
                            style={{ width: `${pct}%` }}
                          />
                        </div>
                      </td>
                      <td className="py-3 px-4 text-left">
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            openCustomerDrawer(c.phoneNorm);
                          }}
                          className="px-3 py-1.5 rounded-lg bg-sky-50 hover:bg-sky-100 text-sky-700 dark:bg-sky-900/40 dark:text-sky-200 text-xs font-bold transition-colors"
                        >
                          باز کردن پرونده
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            <div className="px-4 py-2.5 border-t border-slate-100 dark:border-slate-700 text-xs text-slate-500 flex items-center justify-between">
              <span>
                نمایش {customers.length.toLocaleString("fa-IR")} از {listTotal.toLocaleString("fa-IR")} مشتری
              </span>
            </div>
          </div>
        )}
      </div>

      {/* Add Customer Modal */}
      {addOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 backdrop-blur-xs p-4" dir="rtl">
          <form
            onSubmit={handleCreateCustomer}
            className="bg-white dark:bg-slate-900 rounded-2xl shadow-2xl border border-slate-200 dark:border-slate-700 w-full max-w-lg overflow-hidden"
          >
            <div className="flex items-center justify-between px-5 py-4 border-b border-slate-200 dark:border-slate-700">
              <h4 className="font-extrabold text-slate-800 dark:text-slate-100">افزودن مشتری یکتا به پایپ‌لاین</h4>
              <button type="button" onClick={() => setAddOpen(false)} className="p-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800">
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="p-5 space-y-3.5 text-sm">
              <div>
                <label className="block text-xs font-bold text-slate-600 dark:text-slate-300 mb-1">شماره تماس یکتا *</label>
                <input
                  type="text"
                  required
                  dir="ltr"
                  value={addForm.phone}
                  onChange={(e) => setAddForm({ ...addForm, phone: e.target.value })}
                  placeholder="09123456789"
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-800 text-slate-800 dark:text-slate-100"
                />
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-slate-600 dark:text-slate-300 mb-1">نام و نام خانوادگی</label>
                  <input
                    type="text"
                    value={addForm.fullName}
                    onChange={(e) => setAddForm({ ...addForm, fullName: e.target.value })}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-800 text-slate-800 dark:text-slate-100"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-600 dark:text-slate-300 mb-1">نقش مشتری</label>
                  <select
                    value={addForm.customerRole}
                    onChange={(e) => setAddForm({ ...addForm, customerRole: e.target.value as CrmCustomerRole })}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-800 text-slate-800 dark:text-slate-100"
                  >
                    <option value="buyer">خریدار خودرو</option>
                    <option value="seller">فروشنده خودرو</option>
                    <option value="both">خریدار و فروشنده</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-600 dark:text-slate-300 mb-1">مدل خودرو</label>
                  <input
                    type="text"
                    value={addForm.carModel}
                    onChange={(e) => setAddForm({ ...addForm, carModel: e.target.value })}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-800 text-slate-800 dark:text-slate-100"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-600 dark:text-slate-300 mb-1">مرحله شروع</label>
                  <select
                    value={addForm.initialStage}
                    onChange={(e) => setAddForm({ ...addForm, initialStage: e.target.value })}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-800 text-slate-800 dark:text-slate-100"
                  >
                    {stages.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.order}. {s.title}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
              <div>
                <label className="block text-xs font-bold text-slate-600 dark:text-slate-300 mb-1">کارشناس مسئول</label>
                <select
                  value={addForm.assignedTo}
                  onChange={(e) => setAddForm({ ...addForm, assignedTo: e.target.value })}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-800 text-slate-800 dark:text-slate-100"
                >
                  <option value="">تعیین‌نشده</option>
                  {staffUsers.map((su) => (
                    <option key={su.username} value={su.username}>
                      {(su as any).full_name || su.fullName || su.username}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-bold text-slate-600 dark:text-slate-300 mb-1">یادداشت اولیه</label>
                <textarea
                  rows={2}
                  value={addForm.note}
                  onChange={(e) => setAddForm({ ...addForm, note: e.target.value })}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-800 text-slate-800 dark:text-slate-100"
                />
              </div>
            </div>
            <div className="px-5 py-3.5 bg-slate-50 dark:bg-slate-800/70 border-t border-slate-200 dark:border-slate-700 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setAddOpen(false)}
                className="px-4 py-2 rounded-xl border border-slate-300 dark:border-slate-600 text-xs font-bold"
              >
                انصراف
              </button>
              <button
                type="submit"
                disabled={addSubmitting}
                className="px-4 py-2 rounded-xl bg-sky-600 hover:bg-sky-700 text-white text-xs font-bold flex items-center gap-1.5 disabled:opacity-60"
              >
                {addSubmitting && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                ثبت مشتری در پایپ‌لاین
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Customer Detail Drawer / Modal */}
      {selectedPhone && (
        <div className="fixed inset-0 z-50 flex justify-end bg-slate-900/60 backdrop-blur-xs" dir="rtl">
          <div className="bg-white dark:bg-slate-900 w-full max-w-3xl h-full shadow-2xl border-r border-slate-200 dark:border-slate-700 flex flex-col overflow-hidden">
            {/* Drawer Header */}
            <div className="flex items-center justify-between px-5 py-4 border-b border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/80">
              <div>
                <div className="flex items-center gap-2 flex-wrap">
                  <h3 className="text-base sm:text-lg font-extrabold text-slate-800 dark:text-slate-100">
                    {detailCustomer?.fullName || "پرونده مشتری"}
                  </h3>
                  <span className="font-mono text-xs px-2 py-0.5 rounded-lg bg-slate-200 dark:bg-slate-700 text-slate-700 dark:text-slate-200" dir="ltr">
                    0{selectedPhone}
                  </span>
                  {detailCustomer && (
                    <span className={`px-2 py-0.5 rounded-full text-[11px] font-bold ${ROLE_BADGES[detailCustomer.customerRole]}`}>
                      {CRM_CUSTOMER_ROLES[detailCustomer.customerRole].label}
                    </span>
                  )}
                </div>
                {currentStageDef && (
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                    مرحله فعلی: <strong className="text-slate-700 dark:text-slate-200">{currentStageDef.order}. {currentStageDef.title}</strong>
                    {currentStageDef.subtitle ? ` — ${currentStageDef.subtitle}` : ""}
                  </p>
                )}
              </div>
              <button
                type="button"
                onClick={() => setSelectedPhone(null)}
                className="p-2 rounded-xl hover:bg-slate-200 dark:hover:bg-slate-700"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {detailLoading || !detailCustomer ? (
              <div className="flex-1 flex items-center justify-center">
                <Loader2 className="w-7 h-7 animate-spin text-sky-600" />
              </div>
            ) : (
              <div className="flex-1 overflow-y-auto p-5 space-y-5">
                {/* Visual Stage Progress */}
                <div className="flex items-center gap-1 overflow-x-auto pb-1">
                  {stages.map((st) => {
                    const ph = phaseMap[st.phase];
                    const style = getPhaseColorStyle(ph?.color);
                    const isCurrent = st.id === detailCustomer.stage;
                    const isPassed = currentStageDef ? st.order < currentStageDef.order : false;
                    return (
                      <div
                        key={st.id}
                        title={`${st.order}. ${st.title}`}
                        className={`shrink-0 px-2 py-1 rounded-lg text-[10px] font-bold border transition-all ${
                          isCurrent
                            ? style.activeStage
                            : isPassed
                              ? "bg-emerald-50 text-emerald-700 border-emerald-300 dark:bg-emerald-900/30 dark:text-emerald-300 dark:border-emerald-700"
                              : "bg-slate-50 text-slate-400 border-slate-200 dark:bg-slate-800 dark:border-slate-700"
                        }`}
                      >
                        {st.order}. {st.shortTitle || st.title}
                      </div>
                    );
                  })}
                </div>

                {/* Mandatory Actions Checklist */}
                <div className="p-4 rounded-2xl border border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-800/40 space-y-3">
                  <div className="flex items-center justify-between">
                    <h4 className="text-sm font-extrabold text-slate-800 dark:text-slate-100 flex items-center gap-2">
                      <ClipboardCheck className="w-4 h-4 text-sky-600" />
                      اقدامات مرحله «{currentStageDef?.title}»
                    </h4>
                    <span
                      className={`px-2.5 py-0.5 rounded-full text-[11px] font-extrabold ${
                        missingActions.length === 0
                          ? "bg-emerald-100 text-emerald-800 dark:bg-emerald-900/40 dark:text-emerald-200"
                          : "bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-200"
                      }`}
                    >
                      {missingActions.length === 0
                        ? "تمامی اقدامات الزامی تکمیل شده"
                        : `${missingActions.length.toLocaleString("fa-IR")} اقدام الزامی باقی مانده`}
                    </span>
                  </div>

                  {currentStageDef && currentStageDef.actions.length > 0 ? (
                    <div className="space-y-2">
                      {currentStageDef.actions.map((act) => {
                        const checked = Boolean(detailCustomer.checklist?.[act.id]);
                        return (
                          <label
                            key={act.id}
                            className={`flex items-start gap-2.5 p-2.5 rounded-xl border cursor-pointer transition-colors ${
                              checked
                                ? "bg-emerald-50/80 border-emerald-200 dark:bg-emerald-900/20 dark:border-emerald-800"
                                : "bg-white border-slate-200 dark:bg-slate-900 dark:border-slate-700 hover:border-sky-300"
                            }`}
                          >
                            <input
                              type="checkbox"
                              checked={checked}
                              disabled={detailSaving}
                              onChange={(e) => handleToggleChecklist(act.id, e.target.checked)}
                              className="mt-0.5 rounded border-slate-300 text-emerald-600 focus:ring-emerald-500"
                            />
                            <div className="flex-1 text-xs">
                              <span className={`font-bold ${checked ? "text-emerald-800 dark:text-emerald-200 line-through" : "text-slate-800 dark:text-slate-100"}`}>
                                {act.label}
                              </span>
                              {act.required ? (
                                <span className="mr-2 px-1.5 py-0.5 rounded bg-rose-100 text-rose-700 dark:bg-rose-900/40 dark:text-rose-200 text-[10px] font-bold">
                                  الزامی
                                </span>
                              ) : (
                                <span className="mr-2 px-1.5 py-0.5 rounded bg-slate-100 text-slate-600 dark:bg-slate-700 dark:text-slate-300 text-[10px] font-bold">
                                  اختیاری
                                </span>
                              )}
                            </div>
                          </label>
                        );
                      })}
                    </div>
                  ) : (
                    <div className="text-xs text-slate-500">هیچ اقدامی برای این مرحله تعریف نشده است.</div>
                  )}
                </div>

                {/* Survey Action Panel (when current stage has surveyNumber) */}
                {currentStageDef?.surveyNumber && (
                  <div className="p-4 rounded-2xl border border-indigo-200 dark:border-indigo-800 bg-indigo-50/50 dark:bg-indigo-900/20 space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <h4 className="text-sm font-extrabold text-indigo-800 dark:text-indigo-200 flex items-center gap-2">
                        <Star className="w-4 h-4 text-amber-500" />
                        پنل نظرسنجی {currentStageDef.surveyNumber.toLocaleString("fa-IR")}
                      </h4>
                      <div className="flex items-center gap-2">
                        {onOpenSurveyModal && (
                          <button
                            type="button"
                            onClick={() =>
                              onOpenSurveyModal(
                                detailCustomer.phoneRaw || `0${detailCustomer.phoneNorm}`,
                                detailCustomer.fullName,
                                detailCustomer.carModel
                              )
                            }
                            className="px-2.5 py-1.5 rounded-lg bg-white dark:bg-slate-800 border border-indigo-300 dark:border-indigo-700 text-indigo-700 dark:text-indigo-200 text-xs font-bold flex items-center gap-1"
                          >
                            <Send className="w-3.5 h-3.5" />
                            ارسال پیامک لینک نظرسنجی
                          </button>
                        )}
                        <button
                          type="button"
                          disabled={surveySaving}
                          onClick={() => handleSurveyAction(currentStageDef.surveyNumber!, "sent")}
                          className="px-2.5 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold disabled:opacity-60"
                        >
                          ثبت ارسال نظرسنجی
                        </button>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-xs font-bold text-slate-600 dark:text-slate-300">امتیاز مشتری:</span>
                      {[1, 2, 3, 4, 5].map((n) => (
                        <button
                          key={n}
                          type="button"
                          onClick={() => setSurveyScore(n)}
                          className={`w-8 h-8 rounded-lg text-xs font-extrabold border transition-all ${
                            surveyScore === n
                              ? "bg-amber-500 text-white border-amber-500"
                              : "bg-white dark:bg-slate-800 border-slate-300 dark:border-slate-600 text-slate-700 dark:text-slate-200"
                          }`}
                        >
                          {n.toLocaleString("fa-IR")}
                        </button>
                      ))}
                    </div>
                    <div className="flex flex-col sm:flex-row gap-2">
                      <input
                        type="text"
                        value={surveyComment}
                        onChange={(e) => setSurveyComment(e.target.value)}
                        placeholder="نظر یا بازخورد مشتری..."
                        className="flex-1 px-3 py-2 text-xs rounded-xl border border-indigo-200 dark:border-indigo-700 bg-white dark:bg-slate-900"
                      />
                      <button
                        type="button"
                        disabled={surveySaving}
                        onClick={() => handleSurveyAction(currentStageDef.surveyNumber!, "recorded")}
                        className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold disabled:opacity-60"
                      >
                        ثبت نتیجه نظرسنجی
                      </button>
                    </div>
                  </div>
                )}

                {/* Customer Core & Stage-Specific Fields */}
                <div className="p-4 rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800/40 space-y-3">
                  <div className="flex items-center justify-between">
                    <h4 className="text-sm font-extrabold text-slate-800 dark:text-slate-100 flex items-center gap-2">
                      <Car className="w-4 h-4 text-sky-600" />
                      اطلاعات پرونده و فیلدهای مرحله
                    </h4>
                    <button
                      type="button"
                      disabled={detailSaving}
                      onClick={handleSaveDetailFields}
                      className="px-3 py-1.5 rounded-lg bg-sky-600 hover:bg-sky-700 text-white text-xs font-bold flex items-center gap-1 disabled:opacity-60"
                    >
                      {detailSaving && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                      ذخیره اطلاعات
                    </button>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                    <div>
                      <label className="block font-bold text-slate-500 mb-1">نام مشتری</label>
                      <input
                        type="text"
                        value={detailFields.fullName}
                        onChange={(e) => setDetailFields({ ...detailFields, fullName: e.target.value })}
                        className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900"
                      />
                    </div>
                    <div>
                      <label className="block font-bold text-slate-500 mb-1">نقش مشتری (خریدار / فروشنده)</label>
                      <select
                        value={detailFields.customerRole}
                        onChange={(e) => setDetailFields({ ...detailFields, customerRole: e.target.value as CrmCustomerRole })}
                        className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900"
                      >
                        <option value="buyer">خریدار خودرو</option>
                        <option value="seller">فروشنده خودرو</option>
                        <option value="both">خریدار و فروشنده</option>
                      </select>
                    </div>
                    <div>
                      <label className="block font-bold text-slate-500 mb-1">کارشناس مسئول</label>
                      <select
                        value={detailFields.assignedTo}
                        onChange={(e) => setDetailFields({ ...detailFields, assignedTo: e.target.value })}
                        className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900"
                      >
                        <option value="">تعیین‌نشده</option>
                        {staffUsers.map((su) => (
                          <option key={su.username} value={su.username}>
                            {(su as any).full_name || su.fullName || su.username}
                          </option>
                        ))}
                      </select>
                    </div>

                    {currentStageDef?.fields.includes("car_model") && (
                      <div>
                        <label className="block font-bold text-slate-500 mb-1">مدل خودرو</label>
                        <input
                          type="text"
                          value={detailFields.carModel}
                          onChange={(e) => setDetailFields({ ...detailFields, carModel: e.target.value })}
                          className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900"
                        />
                      </div>
                    )}
                    {currentStageDef?.fields.includes("budget_text") && (
                      <div>
                        <label className="block font-bold text-slate-500 mb-1">بودجه / نحوه پرداخت</label>
                        <input
                          type="text"
                          value={detailFields.budgetText}
                          onChange={(e) => setDetailFields({ ...detailFields, budgetText: e.target.value })}
                          className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900"
                        />
                      </div>
                    )}
                    {currentStageDef?.fields.includes("contract_number") && (
                      <div>
                        <label className="block font-bold text-slate-500 mb-1">شماره قرارداد</label>
                        <input
                          type="text"
                          value={detailFields.contractNumber}
                          onChange={(e) => setDetailFields({ ...detailFields, contractNumber: e.target.value })}
                          className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900"
                        />
                      </div>
                    )}
                    {currentStageDef?.fields.includes("paid_amount") && (
                      <div>
                        <label className="block font-bold text-slate-500 mb-1">مبلغ واریز / پیش‌پرداخت</label>
                        <input
                          type="text"
                          value={detailFields.paidAmount}
                          onChange={(e) => setDetailFields({ ...detailFields, paidAmount: e.target.value })}
                          className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900"
                        />
                      </div>
                    )}
                    {currentStageDef?.fields.includes("chassis_number") && (
                      <div>
                        <label className="block font-bold text-slate-500 mb-1">شماره شاسی</label>
                        <input
                          type="text"
                          value={detailFields.chassisNumber}
                          onChange={(e) => setDetailFields({ ...detailFields, chassisNumber: e.target.value })}
                          className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900"
                        />
                      </div>
                    )}
                    {currentStageDef?.fields.includes("plate_number") && (
                      <div>
                        <label className="block font-bold text-slate-500 mb-1">شماره پلاک</label>
                        <input
                          type="text"
                          value={detailFields.plateNumber}
                          onChange={(e) => setDetailFields({ ...detailFields, plateNumber: e.target.value })}
                          className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900"
                        />
                      </div>
                    )}
                    {currentStageDef?.fields.includes("next_followup_at") && (
                      <div>
                        <label className="block font-bold text-slate-500 mb-1">زمان پیگیری بعدی</label>
                        <PersianDatePicker
                          value={detailFields.nextFollowupAt}
                          onChange={(d) => setDetailFields({ ...detailFields, nextFollowupAt: d })}
                          enableTime={true}
                          placeholder="انتخاب تاریخ و ساعت"
                        />
                      </div>
                    )}
                    {currentStageDef?.fields.includes("meeting_at") && (
                      <div>
                        <label className="block font-bold text-slate-500 mb-1">تاریخ و ساعت دیدار حضوری</label>
                        <PersianDatePicker
                          value={detailFields.meetingAt}
                          onChange={(d) => setDetailFields({ ...detailFields, meetingAt: d })}
                          enableTime={true}
                          placeholder="انتخاب تاریخ و ساعت"
                        />
                      </div>
                    )}
                    {currentStageDef?.fields.includes("delivery_date") && (
                      <div>
                        <label className="block font-bold text-slate-500 mb-1">تاریخ تحویل</label>
                        <PersianDatePicker
                          value={detailFields.deliveryDate}
                          onChange={(d) => setDetailFields({ ...detailFields, deliveryDate: d })}
                          enableTime={false}
                          placeholder="انتخاب تاریخ تحویل"
                        />
                      </div>
                    )}
                    <div className="sm:col-span-2">
                      <label className="block font-bold text-slate-500 mb-1">آخرین یادداشت کارشناس</label>
                      <textarea
                        rows={2}
                        value={detailFields.lastNote}
                        onChange={(e) => setDetailFields({ ...detailFields, lastNote: e.target.value })}
                        className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900"
                      />
                    </div>
                  </div>
                </div>

                {/* Stage Gate Transition Box */}
                <div className="p-4 rounded-2xl border-2 border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/60 space-y-3">
                  <div className="flex items-center justify-between">
                    <h4 className="text-sm font-extrabold text-slate-800 dark:text-slate-100 flex items-center gap-2">
                      <UserCheck className="w-4 h-4 text-emerald-600" />
                      انتقال مرحله (Stage Gate)
                    </h4>
                    {detailCustomer.successfulDeliveriesCount > 0 && (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800 dark:bg-emerald-900/40 dark:text-emerald-200 text-[11px] font-bold">
                        <Award className="w-3.5 h-3.5" />
                        {detailCustomer.successfulDeliveriesCount.toLocaleString("fa-IR")} تحویل موفق
                      </span>
                    )}
                  </div>

                  {nextStageDef?.requiresDelivery && detailCustomer.successfulDeliveriesCount < 1 && (
                    <div className="text-xs font-semibold text-amber-800 dark:text-amber-200 bg-amber-50 dark:bg-amber-900/20 border border-amber-200 dark:border-amber-800 rounded-xl px-3 py-2">
                      توجه: ورود به «{nextStageDef.title}» نیازمند ثبت حداقل یک خرید و تحویل موفق است.
                    </div>
                  )}

                  <textarea
                    rows={2}
                    value={transitionNote}
                    onChange={(e) => setTransitionNote(e.target.value)}
                    placeholder="یادداشت انتقال (برای بازگشت به مرحله قبل یا عبور مدیریتی، نوشتن دلیل الزامی است)..."
                    className="w-full px-3 py-2 text-xs rounded-xl border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900"
                  />

                  {isAdmin && missingActions.length > 0 && (
                    <label className="inline-flex items-center gap-2 text-xs font-bold text-rose-700 dark:text-rose-300 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={adminOverride}
                        onChange={(e) => setAdminOverride(e.target.checked)}
                        className="rounded border-rose-300 text-rose-600"
                      />
                      <ShieldAlert className="w-3.5 h-3.5" />
                      عبور مدیریتی از مرحله (با ذکر دلیل در کادر بالا)
                    </label>
                  )}

                  {transitionError && (
                    <div className="text-xs font-semibold text-rose-700 dark:text-rose-300 bg-rose-50 dark:bg-rose-900/30 border border-rose-200 dark:border-rose-800 rounded-xl px-3 py-2">
                      {transitionError}
                    </div>
                  )}

                  <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                    {prevStageDef ? (
                      <button
                        type="button"
                        disabled={transitioning}
                        onClick={() => handleTransition(prevStageDef.id)}
                        className="px-3.5 py-2 rounded-xl border border-slate-300 dark:border-slate-600 text-xs font-bold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700 flex items-center gap-1.5"
                      >
                        <ArrowRight className="w-4 h-4" />
                        بازگشت به: {prevStageDef.shortTitle || prevStageDef.title}
                      </button>
                    ) : <span />}

                    {nextStageDef && (
                      <button
                        type="button"
                        disabled={transitioning || (missingActions.length > 0 && !(isAdmin && adminOverride))}
                        onClick={() => handleTransition(nextStageDef.id)}
                        className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-extrabold shadow-sm flex items-center gap-1.5 disabled:opacity-50"
                      >
                        {transitioning ? <Loader2 className="w-4 h-4 animate-spin" /> : <CheckCircle2 className="w-4 h-4" />}
                        انتقال به: {nextStageDef.shortTitle || nextStageDef.title}
                        <ArrowLeft className="w-4 h-4" />
                      </button>
                    )}
                  </div>
                </div>

                {/* Linked Call Transcripts */}
                {detailTranscripts.length > 0 && (
                  <div className="space-y-2">
                    <h4 className="text-xs font-extrabold text-slate-600 dark:text-slate-300 flex items-center gap-1.5">
                      <MessageSquare className="w-3.5 h-3.5 text-sky-600" />
                      خلاصه مکالمات تحلیل‌شده مرتبط ({detailTranscripts.length.toLocaleString("fa-IR")})
                    </h4>
                    <div className="space-y-2">
                      {detailTranscripts.map((t) => (
                        <div key={t.recording_id} className="p-3 rounded-xl border border-sky-200 dark:border-sky-800 bg-sky-50/40 dark:bg-sky-900/20 text-xs space-y-1">
                          <div className="flex items-center justify-between text-[11px] text-slate-500">
                            <span>{t.setup_time || "زمان نامشخص"}</span>
                            {t.purchase_intent_level && (
                              <span className="font-bold text-sky-700 dark:text-sky-300">قصد خرید: {t.purchase_intent_level}</span>
                            )}
                          </div>
                          <p className="text-slate-700 dark:text-slate-200 leading-relaxed">{t.summary || "خلاصه ثبت نشده"}</p>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {/* Immutable Audit Timeline */}
                <div className="space-y-2">
                  <h4 className="text-xs font-extrabold text-slate-600 dark:text-slate-300 flex items-center gap-1.5">
                    <Clock className="w-3.5 h-3.5 text-slate-500" />
                    تاریخچه اقدامات و تغییرات مرحله
                  </h4>
                  {detailLogs.length === 0 ? (
                    <div className="text-xs text-slate-400 py-3">هنوز لاگی ثبت نشده است.</div>
                  ) : (
                    <div className="space-y-1.5 max-h-60 overflow-y-auto pl-1">
                      {detailLogs.map((l) => (
                        <div key={l.id} className="p-2.5 rounded-xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-700 text-xs">
                          <div className="flex items-center justify-between gap-2 text-[11px]">
                            <span className="font-bold text-slate-700 dark:text-slate-200">
                              {ACTION_TYPE_LABELS[l.action_type] || l.action_type}
                              {l.from_stage && l.to_stage && l.from_stage !== l.to_stage && (
                                <span className="text-slate-500 font-normal">
                                  {" "}({getStageLabel(l.from_stage)} ← {getStageLabel(l.to_stage)})
                                </span>
                              )}
                            </span>
                            <span className="text-slate-400">{l.actor_name || l.actor_username || ""} • {l.created_at}</span>
                          </div>
                          {l.note && <p className="text-slate-600 dark:text-slate-300 mt-1">{l.note}</p>}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Customizable Stage & Phase Designer Modal */}
      <CrmStageDesignerModal
        isOpen={designerOpen}
        onClose={() => setDesignerOpen(false)}
        initialPhases={phases}
        initialStages={stages}
        stageCounts={stageCounts}
        onSaved={(newPhases, newStages) => {
          setPhases(newPhases);
          setStages(newStages);
          if (activePhase !== "all" && !newPhases.some((p) => p.id === activePhase)) {
            setActivePhase("all");
          }
          if (activeStage !== "all" && !newStages.some((s) => s.id === activeStage)) {
            setActiveStage("all");
          }
          loadSummary();
          loadCustomers();
        }}
        onNotify={onNotify}
      />
    </div>
  );
};

export default CrmPipelineBoard;
