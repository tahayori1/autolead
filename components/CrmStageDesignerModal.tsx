import React, { useEffect, useState } from "react";
import {
  ArrowDown,
  ArrowUp,
  CheckSquare,
  Layers,
  Loader2,
  Plus,
  RotateCcw,
  Save,
  Settings2,
  Trash2,
  X,
  AlertTriangle,
  Award,
  ClipboardCheck,
} from "lucide-react";
import {
  CRM_PHASE_COLOR_OPTIONS,
  CRM_STAGE_FIELD_OPTIONS,
  getPhaseColorStyle,
  sanitizeSlugId,
  type CrmPhaseColor,
  type CrmPhaseDef,
  type CrmStageActionDef,
  type CrmStageDef,
  type CrmStageFieldKey,
} from "../utils/crmPipelineConfig";
import { resetPipelineConfig, savePipelineConfig } from "../services/crmPipelineClient";

interface CrmStageDesignerModalProps {
  isOpen: boolean;
  onClose: () => void;
  initialPhases: CrmPhaseDef[];
  initialStages: CrmStageDef[];
  stageCounts: Record<string, number>;
  onSaved: (phases: CrmPhaseDef[], stages: CrmStageDef[]) => void;
  onNotify?: (msg: string, type: "success" | "error") => void;
}

const clone = <T,>(v: T): T => JSON.parse(JSON.stringify(v));

const CrmStageDesignerModal: React.FC<CrmStageDesignerModalProps> = ({
  isOpen,
  onClose,
  initialPhases,
  initialStages,
  stageCounts,
  onSaved,
  onNotify,
}) => {
  const [activeTab, setActiveTab] = useState<"stages" | "phases">("stages");
  const [phases, setPhases] = useState<CrmPhaseDef[]>([]);
  const [stages, setStages] = useState<CrmStageDef[]>([]);
  const [selectedStageId, setSelectedStageId] = useState<string>("");
  const [stageMigrations, setStageMigrations] = useState<Record<string, string>>({});
  const [blockedStages, setBlockedStages] = useState<Array<{ stageId: string; count: number }>>([]);
  const [saving, setSaving] = useState(false);
  const [resetting, setResetting] = useState(false);
  const [confirmReset, setConfirmReset] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    const nextPhases = clone(initialPhases);
    const nextStages = clone(initialStages);
    setPhases(nextPhases);
    setStages(nextStages);
    setSelectedStageId(nextStages[0]?.id || "");
    setStageMigrations({});
    setBlockedStages([]);
    setConfirmReset(false);
    setErrorMsg(null);
    setActiveTab("stages");
  }, [isOpen, initialPhases, initialStages]);

  if (!isOpen) return null;

  const selectedStageIndex = stages.findIndex((s) => s.id === selectedStageId);
  const selectedStage = selectedStageIndex >= 0 ? stages[selectedStageIndex] : null;

  const moveStage = (index: number, delta: -1 | 1) => {
    const target = index + delta;
    if (target < 0 || target >= stages.length) return;
    setStages((prev) => {
      const next = [...prev];
      const [item] = next.splice(index, 1);
      next.splice(target, 0, item);
      return next.map((s, i) => ({ ...s, order: i + 1 }));
    });
  };

  const addStage = () => {
    const id = sanitizeSlugId(`stage_${Date.now().toString(36)}`, "stage");
    const defaultPhase = selectedStage?.phase || phases[0]?.id || "leads";
    const newStage: CrmStageDef = {
      id,
      order: stages.length + 1,
      title: `مرحله جدید ${stages.length + 1}`,
      shortTitle: `مرحله ${stages.length + 1}`,
      subtitle: "",
      phase: defaultPhase,
      fields: ["next_followup_at"],
      actions: [
        {
          id: sanitizeSlugId(`act_${Date.now().toString(36)}`, "act"),
          label: "تکمیل اقدام اصلی این مرحله",
          required: true,
        },
      ],
    };
    setStages((prev) => [...prev, newStage]);
    setSelectedStageId(id);
    setActiveTab("stages");
  };

  const removeStage = (id: string) => {
    if (stages.length <= 1) {
      setErrorMsg("حداقل یک مرحله باید در پایپ‌لاین باقی بماند.");
      return;
    }
    const next = stages.filter((s) => s.id !== id).map((s, i) => ({ ...s, order: i + 1 }));
    setStages(next);
    if ((stageCounts[id] || 0) > 0) {
      setStageMigrations((prev) => ({ ...prev, [id]: next[0].id }));
    }
    if (selectedStageId === id) {
      setSelectedStageId(next[0]?.id || "");
    }
  };

  const updateSelectedStage = (patch: Partial<CrmStageDef>) => {
    if (!selectedStage) return;
    setStages((prev) =>
      prev.map((s) => (s.id === selectedStage.id ? { ...s, ...patch } : s))
    );
  };

  const toggleStageField = (field: CrmStageFieldKey) => {
    if (!selectedStage) return;
    const exists = selectedStage.fields.includes(field);
    updateSelectedStage({
      fields: exists
        ? selectedStage.fields.filter((f) => f !== field)
        : [...selectedStage.fields, field],
    });
  };

  const addActionToSelected = () => {
    if (!selectedStage) return;
    const act: CrmStageActionDef = {
      id: sanitizeSlugId(`act_${Date.now().toString(36)}_${selectedStage.actions.length + 1}`, "act"),
      label: "",
      required: true,
      ...(selectedStage.surveyNumber ? { surveyNumber: selectedStage.surveyNumber } : {}),
    };
    updateSelectedStage({ actions: [...selectedStage.actions, act] });
  };

  const updateAction = (actIdx: number, patch: Partial<CrmStageActionDef>) => {
    if (!selectedStage) return;
    const next = selectedStage.actions.map((a, i) => (i === actIdx ? { ...a, ...patch } : a));
    updateSelectedStage({ actions: next });
  };

  const moveAction = (actIdx: number, delta: -1 | 1) => {
    if (!selectedStage) return;
    const target = actIdx + delta;
    if (target < 0 || target >= selectedStage.actions.length) return;
    const next = [...selectedStage.actions];
    const [item] = next.splice(actIdx, 1);
    next.splice(target, 0, item);
    updateSelectedStage({ actions: next });
  };

  const removeAction = (actIdx: number) => {
    if (!selectedStage) return;
    updateSelectedStage({ actions: selectedStage.actions.filter((_, i) => i !== actIdx) });
  };

  // Phase helpers
  const movePhase = (idx: number, delta: -1 | 1) => {
    const target = idx + delta;
    if (target < 0 || target >= phases.length) return;
    setPhases((prev) => {
      const next = [...prev];
      const [item] = next.splice(idx, 1);
      next.splice(target, 0, item);
      return next.map((p, i) => ({ ...p, order: i + 1 }));
    });
  };

  const addPhase = () => {
    const id = sanitizeSlugId(`phase_${Date.now().toString(36)}`, "phase");
    const colorIdx = phases.length % CRM_PHASE_COLOR_OPTIONS.length;
    setPhases((prev) => [
      ...prev,
      {
        id,
        order: prev.length + 1,
        title: `بخش ${prev.length + 1}`,
        subtitle: "",
        color: CRM_PHASE_COLOR_OPTIONS[colorIdx].id,
      },
    ]);
  };

  const updatePhase = (id: string, patch: Partial<CrmPhaseDef>) => {
    setPhases((prev) => prev.map((p) => (p.id === id ? { ...p, ...patch } : p)));
  };

  const removePhase = (id: string) => {
    if (phases.length <= 1) {
      setErrorMsg("حداقل یک بخش باید وجود داشته باشد.");
      return;
    }
    const usedByStages = stages.some((s) => s.phase === id);
    if (usedByStages) {
      setErrorMsg("ابتدا مراحل مربوط به این بخش را به بخش دیگری منتقل کنید یا حذف نمایید.");
      return;
    }
    setPhases((prev) => prev.filter((p) => p.id !== id));
  };

  const removedStagesWithCustomers = initialStages
    .filter((orig) => (stageCounts[orig.id] || 0) > 0 && !stages.some((s) => s.id === orig.id))
    .map((orig) => ({ stageId: orig.id, title: orig.title, count: stageCounts[orig.id] || 0 }));

  const handleSave = async () => {
    setErrorMsg(null);
    setBlockedStages([]);
    if (phases.some((p) => !p.title.trim())) {
      setErrorMsg("عنوان همه بخش‌ها باید تکمیل شود.");
      setActiveTab("phases");
      return;
    }
    if (stages.some((s) => !s.title.trim())) {
      setErrorMsg("عنوان همه مراحل باید تکمیل شود.");
      setActiveTab("stages");
      return;
    }
    for (const st of stages) {
      if (st.actions.some((a) => !a.label.trim())) {
        setErrorMsg(`در مرحله «${st.title}» یک اقدام بدون عنوان وجود دارد.`);
        setSelectedStageId(st.id);
        setActiveTab("stages");
        return;
      }
    }

    setSaving(true);
    try {
      const res = await savePipelineConfig({ phases, stages, stageMigrations });
      onSaved(res.phases, res.stages);
      onNotify?.("طراحی مراحل و بخش‌های CRM با موفقیت ذخیره شد.", "success");
      onClose();
    } catch (err: any) {
      setErrorMsg(err?.message || "خطا در ذخیره طراحی مراحل CRM");
      if (Array.isArray(err?.data?.blockedStages)) {
        setBlockedStages(err.data.blockedStages);
      }
    } finally {
      setSaving(false);
    }
  };

  const handleReset = async () => {
    setResetting(true);
    setErrorMsg(null);
    try {
      const res = await resetPipelineConfig();
      onSaved(res.phases, res.stages);
      onNotify?.("پایپ‌لاین به روال استاندارد ۳ بخش / ۱۳ مرحله بازنشانی شد.", "success");
      onClose();
    } catch (err: any) {
      setErrorMsg(err?.message || "خطا در بازنشانی مراحل CRM");
    } finally {
      setResetting(false);
      setConfirmReset(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 backdrop-blur-xs p-3 sm:p-5" dir="rtl">
      <div className="bg-white dark:bg-slate-900 rounded-2xl shadow-2xl border border-slate-200 dark:border-slate-700 w-full max-w-6xl max-h-[92vh] flex flex-col overflow-hidden">
        {/* Header */}
        <div className="flex items-center justify-between px-5 py-4 border-b border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/70">
          <div className="flex items-center gap-3">
            <div className="p-2 rounded-xl bg-sky-100 text-sky-700 dark:bg-sky-900/40 dark:text-sky-300">
              <Settings2 className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-base sm:text-lg font-extrabold text-slate-800 dark:text-slate-100">
                طراحی و ویرایش بخش‌ها و مراحل CRM
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                افزودن، حذف، تغییر ترتیب، تنظیم چک‌لیست اقدامات الزامی و فیلدهای اختصاصی هر مرحله
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-lg text-slate-500 hover:bg-slate-200 dark:hover:bg-slate-700 transition-colors"
            aria-label="بستن"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Tabs */}
        <div className="flex items-center gap-2 px-5 pt-3 border-b border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900">
          <button
            type="button"
            onClick={() => setActiveTab("stages")}
            className={`px-4 py-2.5 text-sm font-bold border-b-2 transition-colors flex items-center gap-2 ${
              activeTab === "stages"
                ? "border-sky-600 text-sky-700 dark:text-sky-300"
                : "border-transparent text-slate-500 hover:text-slate-700 dark:text-slate-400"
            }`}
          >
            <CheckSquare className="w-4 h-4" />
            طراحی مراحل ({stages.length.toLocaleString("fa-IR")})
          </button>
          <button
            type="button"
            onClick={() => setActiveTab("phases")}
            className={`px-4 py-2.5 text-sm font-bold border-b-2 transition-colors flex items-center gap-2 ${
              activeTab === "phases"
                ? "border-sky-600 text-sky-700 dark:text-sky-300"
                : "border-transparent text-slate-500 hover:text-slate-700 dark:text-slate-400"
            }`}
          >
            <Layers className="w-4 h-4" />
            طراحی بخش‌ها ({phases.length.toLocaleString("fa-IR")})
          </button>
        </div>

        {/* Error & Migration alerts */}
        {(errorMsg || removedStagesWithCustomers.length > 0 || blockedStages.length > 0) && (
          <div className="px-5 pt-3 space-y-2">
            {errorMsg && (
              <div className="flex items-center gap-2 px-3.5 py-2.5 rounded-xl bg-rose-50 dark:bg-rose-900/30 border border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-200 text-xs font-semibold">
                <AlertTriangle className="w-4 h-4 shrink-0" />
                <span>{errorMsg}</span>
              </div>
            )}
            {removedStagesWithCustomers.length > 0 && (
              <div className="p-3 rounded-xl bg-amber-50 dark:bg-amber-900/20 border border-amber-200 dark:border-amber-800 text-xs space-y-2">
                <div className="font-bold text-amber-800 dark:text-amber-200">
                  مراحل زیر حذف شده‌اند اما دارای مشتری هستند — مقصد انتقال مشتریان را مشخص کنید:
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {removedStagesWithCustomers.map((rm) => (
                    <div key={rm.stageId} className="flex items-center gap-2">
                      <span className="text-slate-700 dark:text-slate-200 font-semibold shrink-0">
                        «{rm.title}» ({rm.count.toLocaleString("fa-IR")}):
                      </span>
                      <select
                        value={stageMigrations[rm.stageId] || stages[0]?.id || ""}
                        onChange={(e) =>
                          setStageMigrations((prev) => ({ ...prev, [rm.stageId]: e.target.value }))
                        }
                        className="flex-1 px-2 py-1 rounded-lg border border-amber-300 dark:border-amber-700 bg-white dark:bg-slate-800 text-slate-800 dark:text-slate-100"
                      >
                        {stages.map((st) => (
                          <option key={st.id} value={st.id}>
                            انتقال به: {st.title}
                          </option>
                        ))}
                      </select>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-5">
          {activeTab === "stages" ? (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 min-h-[420px]">
              {/* Left list: ordered stages */}
              <div className="lg:col-span-4 space-y-2">
                <div className="flex items-center justify-between mb-2">
                  <span className="text-xs font-bold text-slate-500 dark:text-slate-400">
                    ترتیب مراحل فرایند
                  </span>
                  <button
                    type="button"
                    onClick={addStage}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-bold bg-sky-600 hover:bg-sky-700 text-white transition-colors"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    افزودن مرحله
                  </button>
                </div>

                <div className="space-y-1.5 max-h-[54vh] overflow-y-auto pl-1">
                  {stages.map((st, idx) => {
                    const ph = phases.find((p) => p.id === st.phase);
                    const style = getPhaseColorStyle(ph?.color);
                    const isSelected = st.id === selectedStageId;
                    const count = stageCounts[st.id] || 0;
                    return (
                      <div
                        key={st.id}
                        onClick={() => setSelectedStageId(st.id)}
                        className={`p-2.5 rounded-xl border cursor-pointer transition-all flex items-center justify-between gap-2 ${
                          isSelected
                            ? "bg-sky-50 dark:bg-sky-900/30 border-sky-500 ring-1 ring-sky-500"
                            : "bg-white dark:bg-slate-800 border-slate-200 dark:border-slate-700 hover:border-slate-300"
                        }`}
                      >
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-1.5">
                            <span
                              className={`w-5 h-5 rounded-full text-[11px] font-extrabold text-white flex items-center justify-center shrink-0 ${style.stepDot}`}
                            >
                              {(idx + 1).toLocaleString("fa-IR")}
                            </span>
                            <span className="text-xs font-extrabold text-slate-800 dark:text-slate-100 truncate">
                              {st.title || "(بدون عنوان)"}
                            </span>
                          </div>
                          <div className="flex items-center gap-1.5 mt-1 pr-6 text-[10px] text-slate-500 dark:text-slate-400">
                            <span className="truncate">{ph?.title || st.phase}</span>
                            <span>•</span>
                            <span>{st.actions.filter((a) => a.required).length.toLocaleString("fa-IR")} الزامی</span>
                            {count > 0 && (
                              <>
                                <span>•</span>
                                <span className="font-bold text-slate-700 dark:text-slate-200">
                                  {count.toLocaleString("fa-IR")} مشتری
                                </span>
                              </>
                            )}
                          </div>
                        </div>

                        <div className="flex items-center gap-0.5 shrink-0" onClick={(e) => e.stopPropagation()}>
                          <button
                            type="button"
                            onClick={() => moveStage(idx, -1)}
                            disabled={idx === 0}
                            className="p-1 rounded hover:bg-slate-200 dark:hover:bg-slate-700 disabled:opacity-30"
                            title="جابه‌جایی به بالا"
                          >
                            <ArrowUp className="w-3.5 h-3.5 text-slate-600 dark:text-slate-300" />
                          </button>
                          <button
                            type="button"
                            onClick={() => moveStage(idx, 1)}
                            disabled={idx === stages.length - 1}
                            className="p-1 rounded hover:bg-slate-200 dark:hover:bg-slate-700 disabled:opacity-30"
                            title="جابه‌جایی به پایین"
                          >
                            <ArrowDown className="w-3.5 h-3.5 text-slate-600 dark:text-slate-300" />
                          </button>
                          <button
                            type="button"
                            onClick={() => removeStage(st.id)}
                            className="p-1 rounded hover:bg-rose-100 dark:hover:bg-rose-900/40 text-rose-500"
                            title="حذف مرحله"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* Right editor: selected stage details */}
              <div className="lg:col-span-8 bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-700 rounded-2xl p-4 space-y-5">
                {!selectedStage ? (
                  <div className="text-center text-sm text-slate-500 py-16">
                    یک مرحله را از لیست سمت راست برای ویرایش انتخاب کنید.
                  </div>
                ) : (
                  <>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div>
                        <label className="block text-xs font-bold text-slate-600 dark:text-slate-300 mb-1">
                          عنوان کامل مرحله *
                        </label>
                        <input
                          type="text"
                          value={selectedStage.title}
                          onChange={(e) => updateSelectedStage({ title: e.target.value })}
                          className="w-full px-3 py-2 text-sm rounded-xl border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-100 focus:ring-2 focus:ring-sky-500 outline-none"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-bold text-slate-600 dark:text-slate-300 mb-1">
                          عنوان کوتاه (در نوار مراحل)
                        </label>
                        <input
                          type="text"
                          value={selectedStage.shortTitle}
                          onChange={(e) => updateSelectedStage({ shortTitle: e.target.value })}
                          className="w-full px-3 py-2 text-sm rounded-xl border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-100 focus:ring-2 focus:ring-sky-500 outline-none"
                        />
                      </div>
                      <div className="sm:col-span-2">
                        <label className="block text-xs font-bold text-slate-600 dark:text-slate-300 mb-1">
                          توضیح راهنما برای کارشناس
                        </label>
                        <input
                          type="text"
                          value={selectedStage.subtitle}
                          onChange={(e) => updateSelectedStage({ subtitle: e.target.value })}
                          placeholder="مثلاً: مشتریانی که پیش‌پرداخت را واریز کرده‌اند و منتظر پلاک هستند"
                          className="w-full px-3 py-2 text-sm rounded-xl border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-100 focus:ring-2 focus:ring-sky-500 outline-none"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-bold text-slate-600 dark:text-slate-300 mb-1">
                          بخش (Phase)
                        </label>
                        <select
                          value={selectedStage.phase}
                          onChange={(e) => updateSelectedStage({ phase: e.target.value })}
                          className="w-full px-3 py-2 text-sm rounded-xl border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-100 focus:ring-2 focus:ring-sky-500 outline-none"
                        >
                          {phases.map((p) => (
                            <option key={p.id} value={p.id}>
                              {p.title}
                            </option>
                          ))}
                        </select>
                      </div>
                      <div>
                        <label className="block text-xs font-bold text-slate-600 dark:text-slate-300 mb-1">
                          نظرسنجی مرتبط (اختیاری)
                        </label>
                        <select
                          value={selectedStage.surveyNumber || ""}
                          onChange={(e) =>
                            updateSelectedStage({
                              surveyNumber: e.target.value ? Number(e.target.value) : undefined,
                            })
                          }
                          className="w-full px-3 py-2 text-sm rounded-xl border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-100 focus:ring-2 focus:ring-sky-500 outline-none"
                        >
                          <option value="">بدون نظرسنجی</option>
                          {[1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((n) => (
                            <option key={n} value={n}>
                              نظرسنجی {n.toLocaleString("fa-IR")}
                            </option>
                          ))}
                        </select>
                      </div>
                    </div>

                    {/* Stage business rules */}
                    <div className="flex flex-wrap gap-3 pt-1">
                      <label className="inline-flex items-center gap-2 px-3 py-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs font-bold text-slate-700 dark:text-slate-200 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={Boolean(selectedStage.countsAsDelivery)}
                          onChange={(e) =>
                            updateSelectedStage({ countsAsDelivery: e.target.checked })
                          }
                          className="rounded border-slate-300 text-emerald-600 focus:ring-emerald-500"
                        />
                        <Award className="w-3.5 h-3.5 text-emerald-600" />
                        رسیدن به این مرحله = ثبت تحویل موفق
                      </label>
                      <label className="inline-flex items-center gap-2 px-3 py-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs font-bold text-slate-700 dark:text-slate-200 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={Boolean(selectedStage.requiresDelivery)}
                          onChange={(e) =>
                            updateSelectedStage({ requiresDelivery: e.target.checked })
                          }
                          className="rounded border-slate-300 text-amber-600 focus:ring-amber-500"
                        />
                        <ClipboardCheck className="w-3.5 h-3.5 text-amber-600" />
                        ورود به این مرحله نیازمند حداقل یک تحویل موفق است
                      </label>
                    </div>

                    {/* Active fields */}
                    <div>
                      <div className="text-xs font-bold text-slate-600 dark:text-slate-300 mb-2">
                        فیلدهای فعال و قابل ویرایش در این مرحله
                      </div>
                      <div className="flex flex-wrap gap-2">
                        {CRM_STAGE_FIELD_OPTIONS.map((f) => {
                          const checked = selectedStage.fields.includes(f.key);
                          return (
                            <button
                              key={f.key}
                              type="button"
                              onClick={() => toggleStageField(f.key)}
                              className={`px-2.5 py-1.5 rounded-lg text-xs font-semibold border transition-colors ${
                                checked
                                  ? "bg-sky-600 text-white border-sky-600"
                                  : "bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 border-slate-300 dark:border-slate-600 hover:border-sky-400"
                              }`}
                            >
                              {f.label}
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    {/* Actions Checklist Builder */}
                    <div className="space-y-2.5">
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-bold text-slate-600 dark:text-slate-300">
                          چک‌لیست اقدامات این مرحله ({selectedStage.actions.length.toLocaleString("fa-IR")})
                        </span>
                        <button
                          type="button"
                          onClick={addActionToSelected}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-bold bg-emerald-600 hover:bg-emerald-700 text-white"
                        >
                          <Plus className="w-3.5 h-3.5" />
                          افزودن اقدام
                        </button>
                      </div>

                      {selectedStage.actions.length === 0 ? (
                        <div className="p-3 rounded-xl bg-white dark:bg-slate-900 border border-dashed border-slate-300 dark:border-slate-600 text-xs text-slate-500 text-center">
                          هیچ اقدامی برای این مرحله ثبت نشده است (عبور از این مرحله آزاد خواهد بود).
                        </div>
                      ) : (
                        <div className="space-y-2">
                          {selectedStage.actions.map((act, ai) => (
                            <div
                              key={act.id}
                              className="p-2.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 flex flex-col sm:flex-row sm:items-center gap-2"
                            >
                              <input
                                type="text"
                                value={act.label}
                                onChange={(e) => updateAction(ai, { label: e.target.value })}
                                placeholder="شرح اقدام (مثلاً: ارسال پیش‌فاکتور رسمی)"
                                className="flex-1 px-2.5 py-1.5 text-xs rounded-lg border border-slate-300 dark:border-slate-600 bg-slate-50 dark:bg-slate-800 text-slate-800 dark:text-slate-100 outline-none focus:ring-2 focus:ring-sky-500"
                              />
                              <div className="flex items-center gap-2 shrink-0">
                                {selectedStage.surveyNumber ? (
                                  <select
                                    value={act.surveyKind || ""}
                                    onChange={(e) => {
                                      const val = e.target.value as "" | "sent" | "recorded";
                                      updateAction(ai, {
                                        surveyNumber: val ? selectedStage.surveyNumber : undefined,
                                        surveyKind: val || undefined,
                                      });
                                    }}
                                    className="px-2 py-1 text-[11px] rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200"
                                  >
                                    <option value="">اقدام عادی</option>
                                    <option value="sent">ارسال نظرسنجی</option>
                                    <option value="recorded">ثبت امتیاز نظرسنجی</option>
                                  </select>
                                ) : null}
                                <label className="inline-flex items-center gap-1 text-[11px] font-bold text-slate-600 dark:text-slate-300 cursor-pointer">
                                  <input
                                    type="checkbox"
                                    checked={act.required}
                                    onChange={(e) => updateAction(ai, { required: e.target.checked })}
                                    className="rounded border-slate-300 text-sky-600"
                                  />
                                  الزامی
                                </label>
                                <button
                                  type="button"
                                  onClick={() => moveAction(ai, -1)}
                                  disabled={ai === 0}
                                  className="p-1 rounded hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-30"
                                >
                                  <ArrowUp className="w-3.5 h-3.5" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => moveAction(ai, 1)}
                                  disabled={ai === selectedStage.actions.length - 1}
                                  className="p-1 rounded hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-30"
                                >
                                  <ArrowDown className="w-3.5 h-3.5" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => removeAction(ai)}
                                  className="p-1 rounded hover:bg-rose-100 dark:hover:bg-rose-900/40 text-rose-500"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              </div>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  </>
                )}
              </div>
            </div>
          ) : (
            <div className="space-y-4">
              <div className="flex items-center justify-between">
                <p className="text-xs text-slate-600 dark:text-slate-300">
                  بخش‌ها گروه‌های اصلی مراحل پایپ‌لاین هستند (مثل لیدها، باشگاه مشتریان ۱، باشگاه مشتریان ۲).
                </p>
                <button
                  type="button"
                  onClick={addPhase}
                  className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs font-bold bg-sky-600 hover:bg-sky-700 text-white"
                >
                  <Plus className="w-3.5 h-3.5" />
                  افزودن بخش جدید
                </button>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {phases.map((p, idx) => {
                  const style = getPhaseColorStyle(p.color);
                  const phaseStagesCount = stages.filter((s) => s.phase === p.id).length;
                  return (
                    <div
                      key={p.id}
                      className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 space-y-3"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className={`px-2.5 py-0.5 rounded-full text-[11px] font-bold ${style.badge}`}>
                          بخش {(idx + 1).toLocaleString("fa-IR")} • {phaseStagesCount.toLocaleString("fa-IR")} مرحله
                        </span>
                        <div className="flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => movePhase(idx, -1)}
                            disabled={idx === 0}
                            className="p-1 rounded hover:bg-slate-200 dark:hover:bg-slate-700 disabled:opacity-30"
                          >
                            <ArrowUp className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => movePhase(idx, 1)}
                            disabled={idx === phases.length - 1}
                            className="p-1 rounded hover:bg-slate-200 dark:hover:bg-slate-700 disabled:opacity-30"
                          >
                            <ArrowDown className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => removePhase(p.id)}
                            className="p-1 rounded hover:bg-rose-100 dark:hover:bg-rose-900/40 text-rose-500"
                            title="حذف بخش"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>

                      <div>
                        <label className="block text-[11px] font-bold text-slate-500 mb-1">عنوان بخش</label>
                        <input
                          type="text"
                          value={p.title}
                          onChange={(e) => updatePhase(p.id, { title: e.target.value })}
                          className="w-full px-3 py-2 text-sm rounded-xl border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-100 outline-none focus:ring-2 focus:ring-sky-500"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] font-bold text-slate-500 mb-1">توضیح کوتاه</label>
                        <input
                          type="text"
                          value={p.subtitle}
                          onChange={(e) => updatePhase(p.id, { subtitle: e.target.value })}
                          className="w-full px-3 py-2 text-xs rounded-xl border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-100 outline-none focus:ring-2 focus:ring-sky-500"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] font-bold text-slate-500 mb-1.5">رنگ بخش</label>
                        <div className="flex flex-wrap gap-2">
                          {CRM_PHASE_COLOR_OPTIONS.map((c) => (
                            <button
                              key={c.id}
                              type="button"
                              onClick={() => updatePhase(p.id, { color: c.id as CrmPhaseColor })}
                              className={`w-6 h-6 rounded-full transition-transform ${c.swatch} ${
                                p.color === c.id ? "ring-2 ring-offset-2 ring-slate-700 dark:ring-white scale-110" : "opacity-75 hover:opacity-100"
                              }`}
                              title={c.label}
                            />
                          ))}
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 px-5 py-3.5 border-t border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/70">
          <div>
            {confirmReset ? (
              <div className="flex items-center gap-2 text-xs">
                <span className="font-bold text-rose-600 dark:text-rose-400">
                  بازنشانی به ۳ بخش و ۱۳ مرحله استاندارد؟
                </span>
                <button
                  type="button"
                  onClick={handleReset}
                  disabled={resetting}
                  className="px-2.5 py-1 rounded-lg bg-rose-600 hover:bg-rose-700 text-white font-bold flex items-center gap-1"
                >
                  {resetting && <Loader2 className="w-3 h-3 animate-spin" />}
                  تایید بازنشانی
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmReset(false)}
                  className="px-2 py-1 rounded-lg border border-slate-300 dark:border-slate-600 text-slate-600 dark:text-slate-300 font-semibold"
                >
                  انصراف
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => setConfirmReset(true)}
                className="inline-flex items-center gap-1.5 text-xs font-bold text-slate-600 dark:text-slate-300 hover:text-rose-600 dark:hover:text-rose-400 transition-colors"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                بازنشانی به روال استاندارد (۱۳ مرحله)
              </button>
            )}
          </div>

          <div className="flex items-center gap-2 justify-end">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-xl border border-slate-300 dark:border-slate-600 text-sm font-bold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700"
            >
              انصراف
            </button>
            <button
              type="button"
              onClick={handleSave}
              disabled={saving}
              className="px-5 py-2 rounded-xl bg-sky-600 hover:bg-sky-700 text-white text-sm font-extrabold shadow-sm flex items-center gap-2 disabled:opacity-60"
            >
              {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
              ذخیره طراحی پایپ‌لاین
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};

export default CrmStageDesignerModal;
