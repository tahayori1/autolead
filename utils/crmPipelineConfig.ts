export type CrmCustomerRole = "buyer" | "seller" | "both";
export type CrmPipelinePhaseId = string;
export type CrmPipelineStageId = string;

export type CrmPhaseColor =
  | "sky"
  | "amber"
  | "emerald"
  | "indigo"
  | "rose"
  | "violet"
  | "teal"
  | "slate";

export type CrmStageFieldKey =
  | "car_model"
  | "budget_text"
  | "next_followup_at"
  | "meeting_at"
  | "contract_number"
  | "paid_amount"
  | "chassis_number"
  | "plate_number"
  | "delivery_date";

export interface CrmStageActionDef {
  id: string;
  label: string;
  description?: string;
  required: boolean;
  surveyNumber?: number;
  surveyKind?: "sent" | "recorded";
}

export interface CrmStageDef {
  id: CrmPipelineStageId;
  order: number;
  title: string;
  shortTitle: string;
  subtitle: string;
  phase: CrmPipelinePhaseId;
  surveyNumber?: number;
  requiresDelivery?: boolean;
  countsAsDelivery?: boolean;
  actions: CrmStageActionDef[];
  fields: CrmStageFieldKey[];
  isActive?: boolean;
}

export interface CrmPhaseDef {
  id: CrmPipelinePhaseId;
  order?: number;
  title: string;
  subtitle: string;
  color: CrmPhaseColor;
}

export const CRM_PHASE_COLOR_OPTIONS: Array<{
  id: CrmPhaseColor;
  label: string;
  swatch: string;
  activeCard: string;
  inactiveCard: string;
  badge: string;
  activeStage: string;
  stepDot: string;
  accentText: string;
}> = [
  {
    id: "sky",
    label: "آبی آسمانی",
    swatch: "bg-sky-500",
    activeCard: "bg-sky-50 dark:bg-sky-900/30 border-sky-500 ring-1 ring-sky-500",
    inactiveCard: "bg-white dark:bg-slate-800 border-slate-200 dark:border-slate-700 hover:border-sky-300",
    badge: "bg-sky-100 text-sky-800 dark:bg-sky-900/50 dark:text-sky-200",
    activeStage: "bg-sky-600 text-white border-sky-600 shadow-sm",
    stepDot: "bg-sky-500",
    accentText: "text-sky-700 dark:text-sky-300",
  },
  {
    id: "amber",
    label: "کهربایی",
    swatch: "bg-amber-500",
    activeCard: "bg-amber-50 dark:bg-amber-900/30 border-amber-500 ring-1 ring-amber-500",
    inactiveCard: "bg-white dark:bg-slate-800 border-slate-200 dark:border-slate-700 hover:border-amber-300",
    badge: "bg-amber-100 text-amber-800 dark:bg-amber-900/50 dark:text-amber-200",
    activeStage: "bg-amber-500 text-white border-amber-500 shadow-sm",
    stepDot: "bg-amber-500",
    accentText: "text-amber-700 dark:text-amber-300",
  },
  {
    id: "emerald",
    label: "سبز زمردی",
    swatch: "bg-emerald-500",
    activeCard: "bg-emerald-50 dark:bg-emerald-900/30 border-emerald-500 ring-1 ring-emerald-500",
    inactiveCard: "bg-white dark:bg-slate-800 border-slate-200 dark:border-slate-700 hover:border-emerald-300",
    badge: "bg-emerald-100 text-emerald-800 dark:bg-emerald-900/50 dark:text-emerald-200",
    activeStage: "bg-emerald-600 text-white border-emerald-600 shadow-sm",
    stepDot: "bg-emerald-500",
    accentText: "text-emerald-700 dark:text-emerald-300",
  },
  {
    id: "indigo",
    label: "نیلی",
    swatch: "bg-indigo-500",
    activeCard: "bg-indigo-50 dark:bg-indigo-900/30 border-indigo-500 ring-1 ring-indigo-500",
    inactiveCard: "bg-white dark:bg-slate-800 border-slate-200 dark:border-slate-700 hover:border-indigo-300",
    badge: "bg-indigo-100 text-indigo-800 dark:bg-indigo-900/50 dark:text-indigo-200",
    activeStage: "bg-indigo-600 text-white border-indigo-600 shadow-sm",
    stepDot: "bg-indigo-500",
    accentText: "text-indigo-700 dark:text-indigo-300",
  },
  {
    id: "violet",
    label: "بنفش",
    swatch: "bg-violet-500",
    activeCard: "bg-violet-50 dark:bg-violet-900/30 border-violet-500 ring-1 ring-violet-500",
    inactiveCard: "bg-white dark:bg-slate-800 border-slate-200 dark:border-slate-700 hover:border-violet-300",
    badge: "bg-violet-100 text-violet-800 dark:bg-violet-900/50 dark:text-violet-200",
    activeStage: "bg-violet-600 text-white border-violet-600 shadow-sm",
    stepDot: "bg-violet-500",
    accentText: "text-violet-700 dark:text-violet-300",
  },
  {
    id: "rose",
    label: "قرمز گلی",
    swatch: "bg-rose-500",
    activeCard: "bg-rose-50 dark:bg-rose-900/30 border-rose-500 ring-1 ring-rose-500",
    inactiveCard: "bg-white dark:bg-slate-800 border-slate-200 dark:border-slate-700 hover:border-rose-300",
    badge: "bg-rose-100 text-rose-800 dark:bg-rose-900/50 dark:text-rose-200",
    activeStage: "bg-rose-600 text-white border-rose-600 shadow-sm",
    stepDot: "bg-rose-500",
    accentText: "text-rose-700 dark:text-rose-300",
  },
  {
    id: "teal",
    label: "فیروزه‌ای",
    swatch: "bg-teal-500",
    activeCard: "bg-teal-50 dark:bg-teal-900/30 border-teal-500 ring-1 ring-teal-500",
    inactiveCard: "bg-white dark:bg-slate-800 border-slate-200 dark:border-slate-700 hover:border-teal-300",
    badge: "bg-teal-100 text-teal-800 dark:bg-teal-900/50 dark:text-teal-200",
    activeStage: "bg-teal-600 text-white border-teal-600 shadow-sm",
    stepDot: "bg-teal-500",
    accentText: "text-teal-700 dark:text-teal-300",
  },
  {
    id: "slate",
    label: "خاکستری",
    swatch: "bg-slate-500",
    activeCard: "bg-slate-100 dark:bg-slate-700/60 border-slate-500 ring-1 ring-slate-500",
    inactiveCard: "bg-white dark:bg-slate-800 border-slate-200 dark:border-slate-700 hover:border-slate-400",
    badge: "bg-slate-200 text-slate-800 dark:bg-slate-700 dark:text-slate-200",
    activeStage: "bg-slate-700 text-white border-slate-700 shadow-sm",
    stepDot: "bg-slate-500",
    accentText: "text-slate-700 dark:text-slate-300",
  },
];

export const getPhaseColorStyle = (color?: string) =>
  CRM_PHASE_COLOR_OPTIONS.find((c) => c.id === color) || CRM_PHASE_COLOR_OPTIONS[0];

export const CRM_STAGE_FIELD_OPTIONS: Array<{ key: CrmStageFieldKey; label: string }> = [
  { key: "car_model", label: "مدل خودرو" },
  { key: "budget_text", label: "بودجه / نحوه پرداخت" },
  { key: "next_followup_at", label: "زمان پیگیری بعدی" },
  { key: "meeting_at", label: "تاریخ و ساعت دیدار حضوری" },
  { key: "contract_number", label: "شماره قرارداد" },
  { key: "paid_amount", label: "مبلغ واریز / پیش‌پرداخت" },
  { key: "chassis_number", label: "شماره شاسی" },
  { key: "plate_number", label: "شماره پلاک" },
  { key: "delivery_date", label: "تاریخ تحویل" },
];

export const VALID_PHASE_COLORS = new Set<CrmPhaseColor>(
  CRM_PHASE_COLOR_OPTIONS.map((o) => o.id)
);

export const VALID_STAGE_FIELDS = new Set<CrmStageFieldKey>(
  CRM_STAGE_FIELD_OPTIONS.map((o) => o.key)
);

export const CRM_CUSTOMER_ROLES: Record<CrmCustomerRole, { label: string; short: string }> = {
  buyer: { label: "خریدار خودرو", short: "خریدار" },
  seller: { label: "فروشنده خودرو", short: "فروشنده" },
  both: { label: "خریدار و فروشنده", short: "خریدار/فروشنده" },
};

export const CRM_PIPELINE_PHASES: CrmPhaseDef[] = [
  {
    id: "leads",
    order: 1,
    title: "بخش ۱: لیدها",
    subtitle: "شماره‌هایی که روزانه تماس می‌گیرند تا عقد قرارداد",
    color: "sky",
  },
  {
    id: "club_1",
    order: 2,
    title: "بخش ۲: باشگاه مشتریان ۱",
    subtitle: "ویژه مشتریانی که منتظر دریافت خودرو هستند",
    color: "amber",
  },
  {
    id: "club_2",
    order: 3,
    title: "بخش ۳: تحویل و باشگاه مشتریان ۲",
    subtitle: "ویژه مشتریانی که حداقل یک خرید و تحویل موفق داشتند",
    color: "emerald",
  },
];

export const CRM_PIPELINE_STAGES: CrmStageDef[] = [
  {
    id: "new_lead",
    order: 1,
    title: "لید جدید",
    shortTitle: "لید جدید",
    subtitle: "شماره‌های دست‌نخورده",
    phase: "leads",
    fields: ["car_model", "next_followup_at"],
    actions: [
      { id: "contact_attempted", label: "ثبت اولین تماس یا پیام", required: true },
      { id: "role_defined", label: "تعیین نوع مشتری (خریدار / فروشنده خودرو)", required: true },
      { id: "initial_note", label: "ثبت یادداشت اولیه از نتیجه تماس", required: true },
    ],
  },
  {
    id: "follow_up",
    order: 2,
    title: "در حال پیگیری",
    shortTitle: "پیگیری",
    subtitle: "شماره‌هایی که مکالمه موفق دارند",
    phase: "leads",
    fields: ["car_model", "budget_text", "next_followup_at"],
    actions: [
      { id: "successful_call_logged", label: "تایید مکالمه موفق تلفنی", required: true },
      { id: "car_interest_recorded", label: "ثبت مدل خودروی مورد نظر", required: true },
      { id: "next_followup_set", label: "تعیین زمان پیگیری بعدی", required: true },
    ],
  },
  {
    id: "survey_1",
    order: 3,
    title: "نظرسنجی ۱",
    shortTitle: "نظرسنجی ۱",
    subtitle: "سنجش اولیه کیفیت پاسخگویی",
    phase: "leads",
    surveyNumber: 1,
    fields: ["next_followup_at"],
    actions: [
      {
        id: "survey_1_sent",
        label: "ارسال نظرسنجی ۱ برای مشتری",
        required: true,
        surveyNumber: 1,
        surveyKind: "sent",
      },
      {
        id: "survey_1_recorded",
        label: "ثبت امتیاز و نتیجه نظرسنجی ۱",
        required: true,
        surveyNumber: 1,
        surveyKind: "recorded",
      },
    ],
  },
  {
    id: "prospect",
    order: 4,
    title: "مشتری احتمالی",
    shortTitle: "مشتری احتمالی",
    subtitle: "دارای نیاز، بودجه و شرایط مشخص",
    phase: "leads",
    fields: ["car_model", "budget_text", "next_followup_at"],
    actions: [
      { id: "budget_qualified", label: "تایید بودجه و نحوه پرداخت (نقدی/اقساطی/معاوضه)", required: true },
      { id: "offer_presented", label: "ارائه قیمت، بخشنامه یا پیشنهاد معامله", required: true },
      { id: "decision_timeline_set", label: "مشخص شدن زمان تقریبی تصمیم مشتری", required: true },
    ],
  },
  {
    id: "survey_2",
    order: 5,
    title: "نظرسنجی ۲",
    shortTitle: "نظرسنجی ۲",
    subtitle: "سنجش رضایت از مشاوره و پیشنهاد",
    phase: "leads",
    surveyNumber: 2,
    fields: ["next_followup_at"],
    actions: [
      {
        id: "survey_2_sent",
        label: "ارسال نظرسنجی ۲ برای مشتری",
        required: true,
        surveyNumber: 2,
        surveyKind: "sent",
      },
      {
        id: "survey_2_recorded",
        label: "ثبت امتیاز و نتیجه نظرسنجی ۲",
        required: true,
        surveyNumber: 2,
        surveyKind: "recorded",
      },
    ],
  },
  {
    id: "in_person",
    order: 6,
    title: "دیدار حضوری",
    shortTitle: "دیدار حضوری",
    subtitle: "حضور در نمایشگاه و مذاکره نهایی",
    phase: "leads",
    fields: ["car_model", "meeting_at", "budget_text"],
    actions: [
      { id: "visit_scheduled_done", label: "ثبت تاریخ و انجام دیدار حضوری", required: true },
      { id: "vehicle_inspected", label: "بازدید یا کارشناسی خودرو و ارائه شرایط نهایی", required: true },
      { id: "visit_summary_logged", label: "ثبت جمع‌بندی جلسه حضوری", required: true },
    ],
  },
  {
    id: "survey_3",
    order: 7,
    title: "نظرسنجی ۳",
    shortTitle: "نظرسنجی ۳",
    subtitle: "سنجش تجربه حضور در نمایندگی",
    phase: "leads",
    surveyNumber: 3,
    fields: ["next_followup_at"],
    actions: [
      {
        id: "survey_3_sent",
        label: "ارسال نظرسنجی ۳ پس از دیدار حضوری",
        required: true,
        surveyNumber: 3,
        surveyKind: "sent",
      },
      {
        id: "survey_3_recorded",
        label: "ثبت امتیاز و نتیجه نظرسنجی ۳",
        required: true,
        surveyNumber: 3,
        surveyKind: "recorded",
      },
    ],
  },
  {
    id: "contract_payment",
    order: 8,
    title: "عقد قرارداد و واریز پول",
    shortTitle: "قرارداد و واریز",
    subtitle: "تکمیل پرونده و ورود به باشگاه مشتریان ۱",
    phase: "leads",
    fields: ["car_model", "contract_number", "paid_amount"],
    actions: [
      { id: "contract_signed", label: "ثبت شماره و تایید امضای قرارداد", required: true },
      { id: "payment_verified", label: "ثبت و تایید واریز وجه / پیش‌پرداخت", required: true },
      { id: "docs_collected", label: "تکمیل مدارک هویتی و پرونده مشتری", required: true },
    ],
  },
  {
    id: "awaiting_delivery",
    order: 9,
    title: "در انتظار تحویل خودرو",
    shortTitle: "انتظار تحویل",
    subtitle: "باشگاه مشتریان ۱ — پیگیری تخصیص و پلاک",
    phase: "club_1",
    fields: ["car_model", "chassis_number", "plate_number", "delivery_date"],
    actions: [
      { id: "allocation_tracked", label: "پیگیری تخصیص خودرو و ثبت شماره شاسی/نوبت", required: true },
      { id: "plate_docs_followed", label: "پیگیری صدور سند، بیمه و پلاک", required: true },
      { id: "customer_updated", label: "اطلاع‌رسانی منظم وضعیت تحویل به مشتری", required: true },
    ],
  },
  {
    id: "survey_4",
    order: 10,
    title: "نظرسنجی ۴",
    shortTitle: "نظرسنجی ۴",
    subtitle: "سنجش رضایت از فرآیند انتظار و پیگیری تحویل",
    phase: "club_1",
    surveyNumber: 4,
    fields: ["delivery_date"],
    actions: [
      {
        id: "survey_4_sent",
        label: "ارسال نظرسنجی ۴ برای مشتری",
        required: true,
        surveyNumber: 4,
        surveyKind: "sent",
      },
      {
        id: "survey_4_recorded",
        label: "ثبت امتیاز و نتیجه نظرسنجی ۴",
        required: true,
        surveyNumber: 4,
        surveyKind: "recorded",
      },
    ],
  },
  {
    id: "delivered",
    order: 11,
    title: "تحویل موفق",
    shortTitle: "تحویل موفق",
    subtitle: "تحویل نهایی خودرو و مدارک به مشتری",
    phase: "club_2",
    countsAsDelivery: true,
    fields: ["car_model", "chassis_number", "plate_number", "delivery_date"],
    actions: [
      { id: "delivery_completed", label: "تایید تحویل فیزیکی خودرو و مدارک", required: true },
      { id: "delivery_date_recorded", label: "ثبت تاریخ تحویل موفق", required: true },
      { id: "after_sales_intro", label: "معرفی خدمات پس از فروش و گارانتی", required: true },
    ],
  },
  {
    id: "survey_5",
    order: 12,
    title: "نظرسنجی ۵",
    shortTitle: "نظرسنجی ۵",
    subtitle: "نظرسنجی نهایی پس از تحویل موفق",
    phase: "club_2",
    surveyNumber: 5,
    fields: ["next_followup_at"],
    actions: [
      {
        id: "survey_5_sent",
        label: "ارسال نظرسنجی ۵ پس از تحویل",
        required: true,
        surveyNumber: 5,
        surveyKind: "sent",
      },
      {
        id: "survey_5_recorded",
        label: "ثبت امتیاز رضایت نهایی (نظرسنجی ۵)",
        required: true,
        surveyNumber: 5,
        surveyKind: "recorded",
      },
    ],
  },
  {
    id: "club_2",
    order: 13,
    title: "باشگاه مشتریان ۲",
    shortTitle: "باشگاه مشتریان ۲",
    subtitle: "مشتریان وفادار با حداقل یک خرید و تحویل موفق",
    phase: "club_2",
    requiresDelivery: true,
    fields: ["car_model", "next_followup_at"],
    actions: [
      { id: "vip_welcome_sent", label: "ارسال پیام عضویت در باشگاه مشتریان ۲", required: true },
      { id: "loyalty_profile_ready", label: "ثبت ترجیحات خرید بعدی / سرویس / معرفی", required: true },
    ],
  },
];

export const buildStageMap = (stages: CrmStageDef[] = CRM_PIPELINE_STAGES): Record<string, CrmStageDef> =>
  stages.reduce((acc, s) => {
    acc[s.id] = s;
    return acc;
  }, {} as Record<string, CrmStageDef>);

export const CRM_STAGE_MAP: Record<string, CrmStageDef> = buildStageMap(CRM_PIPELINE_STAGES);

export const CRM_STAGE_ORDER_IDS: string[] = CRM_PIPELINE_STAGES.map((s) => s.id);

export const isValidPipelineStage = (
  id: unknown,
  stages: CrmStageDef[] = CRM_PIPELINE_STAGES
): id is CrmPipelineStageId =>
  typeof id === "string" && stages.some((s) => s.id === id);

export const getNextPipelineStage = (
  stageId: CrmPipelineStageId,
  stages: CrmStageDef[] = CRM_PIPELINE_STAGES
): CrmStageDef | null => {
  const idx = stages.findIndex((s) => s.id === stageId);
  if (idx < 0 || idx >= stages.length - 1) return null;
  return stages[idx + 1];
};

export const getPrevPipelineStage = (
  stageId: CrmPipelineStageId,
  stages: CrmStageDef[] = CRM_PIPELINE_STAGES
): CrmStageDef | null => {
  const idx = stages.findIndex((s) => s.id === stageId);
  if (idx <= 0) return null;
  return stages[idx - 1];
};

export const sanitizeSlugId = (raw: string, prefix = "stage"): string => {
  const cleaned = String(raw || "")
    .toLowerCase()
    .replace(/[^a-z0-9_]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .slice(0, 40);
  if (cleaned && /^[a-z0-9]/.test(cleaned)) return cleaned;
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
};

/**
 * Canonical 10-digit Iranian phone key so every phone number maps to exactly ONE customer.
 * Always anchors leading country/trunk prefix (/^98/ and /^0/) so inner "98" digits are never corrupted.
 */
export const canonicalizePhone10 = (raw: unknown): string => {
  const persianFixed = String(raw ?? "")
    .replace(/[۰-۹]/g, (d) => String("۰۱۲۳۴۵۶۷۸۹".indexOf(d)))
    .replace(/[٠-٩]/g, (d) => String("٠١٢٣٤٥٦٧٨٩".indexOf(d)));
  const digits = persianFixed.replace(/[^\d]/g, "");
  if (!digits) return "";
  let s = digits;
  if (s.startsWith("0098")) s = s.slice(4);
  else if (s.startsWith("98") && s.length >= 12) s = s.slice(2);
  else if (s.startsWith("98") && s.length === 11) s = s.slice(2);
  if (s.startsWith("0")) s = s.slice(1);
  if (s.length > 10 && s.startsWith("98")) s = s.slice(2);
  return s.slice(0, 15);
};

export const getMissingRequiredActions = (
  stageId: CrmPipelineStageId,
  checklist: Record<string, boolean | undefined> | null | undefined,
  stages: CrmStageDef[] = CRM_PIPELINE_STAGES
): CrmStageActionDef[] => {
  const stage = stages.find((s) => s.id === stageId);
  if (!stage) return [];
  const map = checklist || {};
  return stage.actions.filter((a) => a.required && !map[a.id]);
};
