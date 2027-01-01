import React, { useCallback, useEffect, useState } from "react";
import {
  Bell,
  CalendarClock,
  CheckCircle2,
  ClipboardCheck,
  Clock,
  Edit3,
  History,
  Loader2,
  Play,
  Plus,
  Send,
  ShieldCheck,
  Sparkles,
  Trash2,
  Users,
  X,
  AlertCircle,
} from "lucide-react";
import type { MyProfile } from "../types";
import {
  acknowledgeDutyToday,
  createDutySchedule,
  createStaffDuty,
  deleteDutySchedule,
  deleteStaffDuty,
  fetchMyTodayDuties,
  fetchStaffDutiesOverview,
  runDutyScheduleNow,
  sendStaffDutyNow,
  updateDutySchedule,
  updateStaffDuty,
  type DispatchChannel,
  type DutyCategory,
  type DutyPriority,
  type ScheduleType,
  type StaffDutyItem,
  type StaffDutyLog,
  type StaffDutySchedule,
  type StaffTargetInfo,
} from "../services/staffDutiesClient";
import Toast from "../components/Toast";

interface StaffDutiesPageProps {
  loggedInUser: MyProfile | null;
}

const CATEGORY_LABELS: Record<DutyCategory, string> = {
  etiquette: "اتیکت رفتاری",
  phone: "پاسخگویی تلفنی",
  reception: "استقبال و میزبانی",
  appearance: "پوشش و آراستگی",
  team: "نظم محیط کار",
  sales: "فروش و پیگیری",
  general: "عمومی",
};

const PRIORITY_STYLES: Record<DutyPriority, { label: string; badge: string }> = {
  critical: {
    label: "بسیار مهم",
    badge: "bg-rose-100 text-rose-800 dark:bg-rose-900/40 dark:text-rose-200",
  },
  important: {
    label: "مهم",
    badge: "bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-200",
  },
  normal: {
    label: "عادی",
    badge: "bg-slate-100 text-slate-700 dark:bg-slate-700 dark:text-slate-200",
  },
};

const CHANNEL_LABELS: Record<DispatchChannel, string> = {
  in_app: "اعلان داخل برنامه",
  bale: "پیام‌رسان بله",
  sms: "پیامک (SMS)",
};

const SCHEDULE_TYPE_LABELS: Record<ScheduleType, string> = {
  daily: "هر روز",
  weekly: "روزهای منتخب هفته",
  interval_days: "هر چند روز یکبار",
  once: "یکباره در تاریخ مشخص",
};

const WEEKDAYS_FA: Array<{ id: number; short: string; label: string }> = [
  { id: 6, short: "ش", label: "شنبه" },
  { id: 0, short: "ی", label: "یکشنبه" },
  { id: 1, short: "د", label: "دوشنبه" },
  { id: 2, short: "س", label: "سه‌شنبه" },
  { id: 3, short: "چ", label: "چهارشنبه" },
  { id: 4, short: "پ", label: "پنج‌شنبه" },
  { id: 5, short: "ج", label: "جمعه" },
];

const StaffDutiesPage: React.FC<StaffDutiesPageProps> = ({ loggedInUser }) => {
  const [activeTab, setActiveTab] = useState<"my_today" | "duties" | "schedules" | "logs">("my_today");
  const [loading, setLoading] = useState(true);
  const [toast, setToast] = useState<{ message: string; type: "success" | "error" } | null>(null);

  const [canManage, setCanManage] = useState(Boolean(
    loggedInUser?.permission_level === 0 ||
    Number(loggedInUser?.permission_level ?? 0) >= 10 ||
    (loggedInUser as any)?.isAdmin
  ));
  const [serverTimeTehran, setServerTimeTehran] = useState("");
  const [dateKey, setDateKey] = useState("");

  // Personal tab data
  const [myDuties, setMyDuties] = useState<StaffDutyItem[]>([]);
  const [recentReminders, setRecentReminders] = useState<any[]>([]);
  const [ackingId, setAckingId] = useState<number | null>(null);

  // Admin tab data
  const [duties, setDuties] = useState<StaffDutyItem[]>([]);
  const [schedules, setSchedules] = useState<StaffDutySchedule[]>([]);
  const [logs, setLogs] = useState<StaffDutyLog[]>([]);
  const [staff, setStaff] = useState<StaffTargetInfo[]>([]);

  // Duty form modal
  const [dutyModalOpen, setDutyModalOpen] = useState(false);
  const [editingDuty, setEditingDuty] = useState<StaffDutyItem | null>(null);
  const [dutyForm, setDutyForm] = useState({
    title: "",
    description: "",
    category: "etiquette" as DutyCategory,
    priority: "important" as DutyPriority,
    targetMode: "all" as "all" | "selected",
    targetUsernames: [] as string[],
    isActive: true,
  });
  const [savingDuty, setSavingDuty] = useState(false);

  // Instant send modal
  const [sendModalDuty, setSendModalDuty] = useState<StaffDutyItem | null>(null);
  const [sendChannels, setSendChannels] = useState<DispatchChannel[]>(["in_app"]);
  const [sendIntro, setSendIntro] = useState("همکار گرامی، لطفاً به نکته استاندارد زیر توجه فرمایید:");
  const [sendingNow, setSendingNow] = useState(false);

  // Schedule form modal
  const [schedModalOpen, setSchedModalOpen] = useState(false);
  const [editingSched, setEditingSched] = useState<StaffDutySchedule | null>(null);
  const [schedForm, setSchedForm] = useState({
    title: "",
    dutyIds: [] as number[],
    customIntro: "همکار گرامی، لطفاً پیش از آغاز فعالیت امروز موارد زیر را مرور فرمایید:",
    scheduleType: "weekly" as ScheduleType,
    sendTime: "09:00",
    weekdays: [6, 0, 1, 2, 3, 4],
    intervalDays: 1,
    onceDate: "",
    targetMode: "all" as "all" | "selected",
    targetUsernames: [] as string[],
    channels: ["in_app"] as DispatchChannel[],
    isActive: true,
  });
  const [savingSched, setSavingSched] = useState(false);
  const [runningSchedId, setRunningSchedId] = useState<number | null>(null);
  const [confirmDeleteDutyId, setConfirmDeleteDutyId] = useState<number | null>(null);
  const [confirmDeleteSchedId, setConfirmDeleteSchedId] = useState<number | null>(null);

  const showToast = (message: string, type: "success" | "error") => setToast({ message, type });

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const mine = await fetchMyTodayDuties();
      setMyDuties(mine.duties || []);
      setRecentReminders(mine.recentReminders || []);
      setDateKey(mine.dateKey || "");
      setCanManage(Boolean(mine.canManage));

      if (mine.canManage) {
        const ov = await fetchStaffDutiesOverview();
        setDuties(ov.duties || []);
        setSchedules(ov.schedules || []);
        setLogs(ov.logs || []);
        setStaff(ov.staff || []);
        setServerTimeTehran(ov.serverTimeTehran || "");
      }
    } catch (err: any) {
      showToast(err?.message || "خطا در بارگذاری شرح وظایف و یادآوری‌ها", "error");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  const handleAck = async (dutyId: number) => {
    setAckingId(dutyId);
    try {
      await acknowledgeDutyToday(dutyId);
      setMyDuties((prev) =>
        prev.map((d) =>
          d.id === dutyId ? { ...d, acknowledgedToday: true, acknowledgedAt: new Date().toISOString() } : d
        )
      );
      showToast("مطالعه و تعهد به رعایت این مورد برای امروز ثبت شد.", "success");
      if (canManage) {
        fetchStaffDutiesOverview().then((ov) => setDuties(ov.duties || [])).catch(() => {});
      }
    } catch (err: any) {
      showToast(err?.message || "خطا در ثبت تایید", "error");
    } finally {
      setAckingId(null);
    }
  };

  // Duty CRUD
  const openAddDuty = () => {
    setEditingDuty(null);
    setDutyForm({
      title: "",
      description: "",
      category: "etiquette",
      priority: "important",
      targetMode: "all",
      targetUsernames: [],
      isActive: true,
    });
    setDutyModalOpen(true);
  };

  const openEditDuty = (d: StaffDutyItem) => {
    setEditingDuty(d);
    setDutyForm({
      title: d.title,
      description: d.description,
      category: d.category,
      priority: d.priority,
      targetMode: d.targetMode,
      targetUsernames: d.targetUsernames || [],
      isActive: d.isActive,
    });
    setDutyModalOpen(true);
  };

  const handleSaveDuty = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!dutyForm.title.trim()) {
      showToast("عنوان شرح وظیفه الزامی است.", "error");
      return;
    }
    setSavingDuty(true);
    try {
      if (editingDuty) {
        await updateStaffDuty(editingDuty.id, dutyForm);
        showToast("شرح وظیفه با موفقیت ویرایش شد.", "success");
      } else {
        await createStaffDuty(dutyForm);
        showToast("شرح وظیفه جدید با موفقیت ثبت شد.", "success");
      }
      setDutyModalOpen(false);
      await loadAll();
    } catch (err: any) {
      showToast(err?.message || "خطا در ذخیره شرح وظیفه", "error");
    } finally {
      setSavingDuty(false);
    }
  };

  const handleDeleteDuty = async (id: number) => {
    try {
      await deleteStaffDuty(id);
      setConfirmDeleteDutyId(null);
      showToast("شرح وظیفه حذف شد.", "success");
      await loadAll();
    } catch (err: any) {
      showToast(err?.message || "خطا در حذف", "error");
    }
  };

  const handleSendDutyNow = async () => {
    if (!sendModalDuty) return;
    if (sendChannels.length === 0) {
      showToast("حداقل یک کانال ارسال انتخاب کنید.", "error");
      return;
    }
    setSendingNow(true);
    try {
      const res = await sendStaffDutyNow(sendModalDuty.id, {
        channels: sendChannels,
        intro: sendIntro,
      });
      showToast(
        `ارسال انجام شد: ${res.sentCount.toLocaleString("fa-IR")} موفق، ${res.failedCount.toLocaleString("fa-IR")} ناموفق برای ${res.recipientCount.toLocaleString("fa-IR")} نفر.`,
        res.failedCount > 0 && res.sentCount === 0 ? "error" : "success"
      );
      setSendModalDuty(null);
      await loadAll();
    } catch (err: any) {
      showToast(err?.message || "خطا در ارسال یادآوری", "error");
    } finally {
      setSendingNow(false);
    }
  };

  // Schedule CRUD
  const openAddSchedule = () => {
    setEditingSched(null);
    setSchedForm({
      title: "",
      dutyIds: duties.filter((d) => d.isActive).map((d) => d.id),
      customIntro: "همکار گرامی، لطفاً پیش از آغاز فعالیت امروز به موارد استاندارد زیر توجه فرمایید:",
      scheduleType: "weekly",
      sendTime: "09:00",
      weekdays: [6, 0, 1, 2, 3, 4],
      intervalDays: 1,
      onceDate: dateKey || "",
      targetMode: "all",
      targetUsernames: [],
      channels: ["in_app"],
      isActive: true,
    });
    setSchedModalOpen(true);
  };

  const openEditSchedule = (s: StaffDutySchedule) => {
    setEditingSched(s);
    setSchedForm({
      title: s.title,
      dutyIds: s.dutyIds || [],
      customIntro: s.customIntro || "",
      scheduleType: s.scheduleType,
      sendTime: s.sendTime,
      weekdays: s.weekdays || [6, 0, 1, 2, 3, 4],
      intervalDays: s.intervalDays || 1,
      onceDate: s.onceDate || "",
      targetMode: s.targetMode,
      targetUsernames: s.targetUsernames || [],
      channels: s.channels?.length ? s.channels : ["in_app"],
      isActive: s.isActive,
    });
    setSchedModalOpen(true);
  };

  const handleSaveSchedule = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!schedForm.title.trim()) {
      showToast("عنوان برنامه زمانی الزامی است.", "error");
      return;
    }
    if (schedForm.channels.length === 0) {
      showToast("حداقل یک کانال ارسال انتخاب کنید.", "error");
      return;
    }
    setSavingSched(true);
    try {
      if (editingSched) {
        await updateDutySchedule(editingSched.id, schedForm);
        showToast("برنامه زمانی با موفقیت ویرایش شد.", "success");
      } else {
        await createDutySchedule(schedForm);
        showToast("برنامه زمانی جدید ثبت شد.", "success");
      }
      setSchedModalOpen(false);
      await loadAll();
    } catch (err: any) {
      showToast(err?.message || "خطا در ذخیره برنامه زمانی", "error");
    } finally {
      setSavingSched(false);
    }
  };

  const handleToggleScheduleActive = async (s: StaffDutySchedule) => {
    try {
      await updateDutySchedule(s.id, { isActive: !s.isActive });
      showToast(s.isActive ? "برنامه زمانی غیرفعال شد." : "برنامه زمانی فعال شد.", "success");
      await loadAll();
    } catch (err: any) {
      showToast(err?.message || "خطا در تغییر وضعیت", "error");
    }
  };

  const handleRunScheduleNow = async (id: number) => {
    setRunningSchedId(id);
    try {
      const res = await runDutyScheduleNow(id);
      showToast(
        `اجرای فوری انجام شد: ${res.sentCount.toLocaleString("fa-IR")} ارسال موفق و ${res.failedCount.toLocaleString("fa-IR")} ناموفق.`,
        res.failedCount > 0 && res.sentCount === 0 ? "error" : "success"
      );
      await loadAll();
    } catch (err: any) {
      showToast(err?.message || "خطا در اجرای برنامه زمانی", "error");
    } finally {
      setRunningSchedId(null);
    }
  };

  const handleDeleteSchedule = async (id: number) => {
    try {
      await deleteDutySchedule(id);
      setConfirmDeleteSchedId(null);
      showToast("برنامه زمانی حذف شد.", "success");
      await loadAll();
    } catch (err: any) {
      showToast(err?.message || "خطا در حذف برنامه زمانی", "error");
    }
  };

  const toggleArr = <T,>(arr: T[], val: T): T[] =>
    arr.includes(val) ? arr.filter((x) => x !== val) : [...arr, val];

  const myCompletedCount = myDuties.filter((d) => d.acknowledgedToday).length;
  const myPct = myDuties.length ? Math.round((myCompletedCount / myDuties.length) * 100) : 0;

  return (
    <main className="container mx-auto px-4 sm:px-6 lg:px-8 py-6 space-y-5" dir="rtl">
      {/* Header */}
      <div className="bg-white dark:bg-slate-800 rounded-2xl border border-slate-200 dark:border-slate-700 p-5 shadow-sm flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="flex items-start gap-3">
          <div className="p-2.5 rounded-2xl bg-emerald-100 text-emerald-700 dark:bg-emerald-900/40 dark:text-emerald-300">
            <ClipboardCheck className="w-6 h-6" />
          </div>
          <div>
            <h1 className="text-lg sm:text-xl font-extrabold text-slate-800 dark:text-slate-100">
              شرح وظایف و یادآوری روزانه پرسنل
            </h1>
            <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 mt-0.5">
              تعریف استانداردهای رفتاری و شغلی، ارسال زمان‌بندی‌شده توضیحات و یادآوری (اعلان برنامه / بله / پیامک) و ثبت تایید روزانه
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-xs">
          {serverTimeTehran && (
            <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-slate-100 dark:bg-slate-900 text-slate-600 dark:text-slate-300 font-bold">
              <Clock className="w-3.5 h-3.5 text-sky-600" />
              ساعت تهران: {serverTimeTehran}
            </span>
          )}
          <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-emerald-50 dark:bg-emerald-900/30 text-emerald-700 dark:text-emerald-300 font-bold border border-emerald-200 dark:border-emerald-800">
            پیشرفت امروز من: {myCompletedCount.toLocaleString("fa-IR")} از {myDuties.length.toLocaleString("fa-IR")} ({myPct}%)
          </span>
        </div>
      </div>

      {/* Tabs */}
      <div className="bg-white dark:bg-slate-800 rounded-2xl border border-slate-200 dark:border-slate-700 p-1.5 shadow-sm flex flex-wrap gap-1">
        <button
          type="button"
          onClick={() => setActiveTab("my_today")}
          className={`flex-1 min-w-[140px] px-4 py-2.5 rounded-xl text-xs sm:text-sm font-bold flex items-center justify-center gap-2 transition-colors ${
            activeTab === "my_today"
              ? "bg-emerald-600 text-white shadow-sm"
              : "text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-700"
          }`}
        >
          <Sparkles className="w-4 h-4" />
          وظایف امروز من
        </button>

        {canManage && (
          <>
            <button
              type="button"
              onClick={() => setActiveTab("duties")}
              className={`flex-1 min-w-[140px] px-4 py-2.5 rounded-xl text-xs sm:text-sm font-bold flex items-center justify-center gap-2 transition-colors ${
                activeTab === "duties"
                  ? "bg-sky-600 text-white shadow-sm"
                  : "text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-700"
              }`}
            >
              <ShieldCheck className="w-4 h-4" />
              کتابخانه شرح وظایف ({duties.length.toLocaleString("fa-IR")})
            </button>
            <button
              type="button"
              onClick={() => setActiveTab("schedules")}
              className={`flex-1 min-w-[140px] px-4 py-2.5 rounded-xl text-xs sm:text-sm font-bold flex items-center justify-center gap-2 transition-colors ${
                activeTab === "schedules"
                  ? "bg-indigo-600 text-white shadow-sm"
                  : "text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-700"
              }`}
            >
              <CalendarClock className="w-4 h-4" />
              برنامه‌های زمانی ({schedules.length.toLocaleString("fa-IR")})
            </button>
            <button
              type="button"
              onClick={() => setActiveTab("logs")}
              className={`flex-1 min-w-[140px] px-4 py-2.5 rounded-xl text-xs sm:text-sm font-bold flex items-center justify-center gap-2 transition-colors ${
                activeTab === "logs"
                  ? "bg-slate-800 dark:bg-slate-100 text-white dark:text-slate-900 shadow-sm"
                  : "text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-700"
              }`}
            >
              <History className="w-4 h-4" />
              گزارش ارسال‌ها ({logs.length.toLocaleString("fa-IR")})
            </button>
          </>
        )}
      </div>

      {loading ? (
        <div className="py-16 flex flex-col items-center justify-center gap-2 text-slate-500">
          <Loader2 className="w-7 h-7 animate-spin text-emerald-600" />
          <span className="text-sm font-bold">در حال بارگذاری...</span>
        </div>
      ) : activeTab === "my_today" ? (
        <div className="space-y-5">
          {/* Progress Bar */}
          <div className="bg-white dark:bg-slate-800 rounded-2xl border border-slate-200 dark:border-slate-700 p-4 shadow-sm space-y-2">
            <div className="flex items-center justify-between text-xs font-bold">
              <span className="text-slate-700 dark:text-slate-200">
                چک‌لیست روزانه استانداردها و وظایف ({dateKey})
              </span>
              <span className={myPct === 100 ? "text-emerald-600" : "text-amber-600"}>
                {myPct === 100 ? "همه موارد امروز تایید شد" : `${myPct}% تکمیل‌شده`}
              </span>
            </div>
            <div className="w-full h-2.5 rounded-full bg-slate-200 dark:bg-slate-700 overflow-hidden">
              <div
                className="h-full bg-emerald-500 rounded-full transition-all duration-300"
                style={{ width: `${myPct}%` }}
              />
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
            {myDuties.map((d) => {
              const pr = PRIORITY_STYLES[d.priority] || PRIORITY_STYLES.important;
              return (
                <div
                  key={d.id}
                  className={`p-4 rounded-2xl border transition-all flex flex-col justify-between gap-3 ${
                    d.acknowledgedToday
                      ? "bg-emerald-50/70 dark:bg-emerald-900/15 border-emerald-300 dark:border-emerald-800"
                      : "bg-white dark:bg-slate-800 border-slate-200 dark:border-slate-700 shadow-sm"
                  }`}
                >
                  <div className="space-y-2">
                    <div className="flex items-center justify-between gap-2 flex-wrap">
                      <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${pr.badge}`}>
                        {pr.label}
                      </span>
                      <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-slate-100 dark:bg-slate-700 text-slate-600 dark:text-slate-300">
                        {CATEGORY_LABELS[d.category] || d.category}
                      </span>
                    </div>
                    <h3 className="text-sm sm:text-base font-extrabold text-slate-800 dark:text-slate-100">
                      {d.title}
                    </h3>
                    <p className="text-xs leading-relaxed text-slate-600 dark:text-slate-300">
                      {d.description}
                    </p>
                  </div>

                  <div className="pt-1 flex justify-end">
                    {d.acknowledgedToday ? (
                      <span className="inline-flex items-center gap-1.5 text-xs font-extrabold text-emerald-700 dark:text-emerald-300">
                        <CheckCircle2 className="w-4 h-4" />
                        امروز مشاهده و تایید شد
                      </span>
                    ) : (
                      <button
                        type="button"
                        disabled={ackingId === d.id}
                        onClick={() => handleAck(d.id)}
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold transition-colors disabled:opacity-60"
                      >
                        {ackingId === d.id ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                          <CheckCircle2 className="w-3.5 h-3.5" />
                        )}
                        مشاهده و تایید رعایت امروز
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>

          {recentReminders.length > 0 && (
            <div className="bg-white dark:bg-slate-800 rounded-2xl border border-slate-200 dark:border-slate-700 p-4 space-y-3">
              <h3 className="text-sm font-extrabold text-slate-800 dark:text-slate-100 flex items-center gap-2">
                <Bell className="w-4 h-4 text-sky-600" />
                آخرین یادآوری‌های ارسال‌شده برای من
              </h3>
              <div className="space-y-2">
                {recentReminders.map((r) => (
                  <div
                    key={r.id}
                    className="p-3 rounded-xl bg-slate-50 dark:bg-slate-900/50 border border-slate-200 dark:border-slate-700 text-xs space-y-1"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-bold text-slate-800 dark:text-slate-100">{r.title}</span>
                      <span className="text-[11px] text-slate-400">
                        {CHANNEL_LABELS[r.channel as DispatchChannel] || r.channel} • {r.sent_at}
                      </span>
                    </div>
                    <p className="text-slate-600 dark:text-slate-300 whitespace-pre-line">{r.message_text}</p>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      ) : activeTab === "duties" && canManage ? (
        <div className="space-y-4">
          <div className="flex items-center justify-between">
            <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-300">
              موارد تعریف‌شده در این بخش هم در چک‌لیست روزانه پرسنل نمایش داده می‌شوند و هم قابل ارسال دستی یا زمان‌بندی‌شده هستند.
            </p>
            <button
              type="button"
              onClick={openAddDuty}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-sky-600 hover:bg-sky-700 text-white text-xs sm:text-sm font-bold shadow-sm"
            >
              <Plus className="w-4 h-4" />
              افزودن شرح وظیفه جدید
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
            {duties.map((d) => {
              const pr = PRIORITY_STYLES[d.priority] || PRIORITY_STYLES.important;
              return (
                <div
                  key={d.id}
                  className={`p-4 rounded-2xl border bg-white dark:bg-slate-800 shadow-sm flex flex-col justify-between gap-3 ${
                    d.isActive
                      ? "border-slate-200 dark:border-slate-700"
                      : "border-dashed border-slate-300 dark:border-slate-600 opacity-70"
                  }`}
                >
                  <div className="space-y-2">
                    <div className="flex items-center justify-between gap-2 flex-wrap">
                      <div className="flex items-center gap-1.5">
                        <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${pr.badge}`}>
                          {pr.label}
                        </span>
                        <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-slate-100 dark:bg-slate-700 text-slate-600 dark:text-slate-300">
                          {CATEGORY_LABELS[d.category] || d.category}
                        </span>
                        {!d.isActive && (
                          <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-slate-200 text-slate-600">
                            غیرفعال
                          </span>
                        )}
                      </div>
                      <span className="text-[11px] font-bold text-emerald-700 dark:text-emerald-300">
                        تایید امروز: {(d.ackedTodayCount || 0).toLocaleString("fa-IR")} نفر
                      </span>
                    </div>
                    <h3 className="text-sm sm:text-base font-extrabold text-slate-800 dark:text-slate-100">
                      {d.title}
                    </h3>
                    <p className="text-xs leading-relaxed text-slate-600 dark:text-slate-300">
                      {d.description}
                    </p>
                    <div className="text-[11px] text-slate-500 flex items-center gap-1.5">
                      <Users className="w-3.5 h-3.5" />
                      مخاطبان:{" "}
                      {d.targetMode === "all"
                        ? "همه پرسنل"
                        : `${d.targetUsernames.length.toLocaleString("fa-IR")} کاربر انتخاب‌شده`}
                    </div>
                  </div>

                  <div className="pt-2 border-t border-slate-100 dark:border-slate-700 flex flex-wrap items-center justify-between gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        setSendModalDuty(d);
                        setSendChannels(["in_app"]);
                      }}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold"
                    >
                      <Send className="w-3.5 h-3.5" />
                      ارسال فوری یادآوری
                    </button>

                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => openEditDuty(d)}
                        className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-600 hover:bg-slate-100 dark:hover:bg-slate-700 text-slate-600 dark:text-slate-300"
                        title="ویرایش"
                      >
                        <Edit3 className="w-4 h-4" />
                      </button>
                      {confirmDeleteDutyId === d.id ? (
                        <div className="flex items-center gap-1 text-[11px]">
                          <button
                            type="button"
                            onClick={() => handleDeleteDuty(d.id)}
                            className="px-2 py-1 rounded bg-rose-600 text-white font-bold"
                          >
                            تایید حذف
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteDutyId(null)}
                            className="px-2 py-1 rounded border border-slate-300 text-slate-600"
                          >
                            لغو
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteDutyId(d.id)}
                          className="p-1.5 rounded-lg border border-rose-200 dark:border-rose-800 hover:bg-rose-50 dark:hover:bg-rose-900/30 text-rose-500"
                          title="حذف"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      ) : activeTab === "schedules" && canManage ? (
        <div className="space-y-4">
          <div className="flex items-center justify-between flex-wrap gap-2">
            <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-300">
              برنامه‌های زمانی به‌صورت خودکار بر اساس ساعت تهران اجرا می‌شوند و توضیحات را از طریق کانال‌های انتخابی ارسال می‌کنند.
            </p>
            <button
              type="button"
              onClick={openAddSchedule}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs sm:text-sm font-bold shadow-sm"
            >
              <Plus className="w-4 h-4" />
              افزودن برنامه زمانی جدید
            </button>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            {schedules.map((s) => (
              <div
                key={s.id}
                className={`p-4 rounded-2xl border bg-white dark:bg-slate-800 shadow-sm space-y-3 ${
                  s.isActive
                    ? "border-indigo-200 dark:border-indigo-800"
                    : "border-dashed border-slate-300 dark:border-slate-600 opacity-75"
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="flex items-center gap-2 flex-wrap">
                      <h3 className="text-sm sm:text-base font-extrabold text-slate-800 dark:text-slate-100">
                        {s.title}
                      </h3>
                      <span
                        className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                          s.isActive
                            ? "bg-emerald-100 text-emerald-800 dark:bg-emerald-900/40 dark:text-emerald-200"
                            : "bg-slate-200 text-slate-600"
                        }`}
                      >
                        {s.isActive ? "فعال" : "متوقف"}
                      </span>
                    </div>
                    <div className="flex flex-wrap items-center gap-2 mt-1.5 text-xs text-slate-600 dark:text-slate-300">
                      <span className="inline-flex items-center gap-1 font-bold text-indigo-700 dark:text-indigo-300">
                        <Clock className="w-3.5 h-3.5" />
                        ساعت {s.sendTime}
                      </span>
                      <span>•</span>
                      <span>{SCHEDULE_TYPE_LABELS[s.scheduleType]}</span>
                      {s.scheduleType === "weekly" && (
                        <span className="text-[11px] text-slate-500">
                          ({s.weekdays.map((w) => WEEKDAYS_FA.find((d) => d.id === w)?.short).filter(Boolean).join("، ")})
                        </span>
                      )}
                      {s.scheduleType === "interval_days" && (
                        <span className="text-[11px] text-slate-500">هر {s.intervalDays} روز</span>
                      )}
                      {s.scheduleType === "once" && s.onceDate && (
                        <span className="text-[11px] text-slate-500">تاریخ {s.onceDate}</span>
                      )}
                    </div>
                  </div>
                </div>

                <div className="flex flex-wrap gap-1.5">
                  {s.channels.map((ch) => (
                    <span
                      key={ch}
                      className="px-2 py-0.5 rounded-lg bg-sky-50 dark:bg-sky-900/30 border border-sky-200 dark:border-sky-800 text-sky-700 dark:text-sky-300 text-[11px] font-bold"
                    >
                      {CHANNEL_LABELS[ch] || ch}
                    </span>
                  ))}
                  <span className="px-2 py-0.5 rounded-lg bg-slate-100 dark:bg-slate-700 text-slate-600 dark:text-slate-200 text-[11px] font-semibold">
                    {s.dutyIds.length ? `${s.dutyIds.length} وظیفه منتخب` : "همه وظایف فعال"}
                  </span>
                  <span className="px-2 py-0.5 rounded-lg bg-slate-100 dark:bg-slate-700 text-slate-600 dark:text-slate-200 text-[11px] font-semibold">
                    {s.targetMode === "all" ? "همه پرسنل" : `${s.targetUsernames.length} نفر`}
                  </span>
                </div>

                {s.lastRunAt && (
                  <div className="text-[11px] text-slate-400">آخرین اجرا: {s.lastRunAt}</div>
                )}

                <div className="pt-2 border-t border-slate-100 dark:border-slate-700 flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      disabled={runningSchedId === s.id}
                      onClick={() => handleRunScheduleNow(s.id)}
                      className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold disabled:opacity-60"
                    >
                      {runningSchedId === s.id ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <Play className="w-3.5 h-3.5" />
                      )}
                      اجرای فوری
                    </button>
                    <button
                      type="button"
                      onClick={() => handleToggleScheduleActive(s)}
                      className="px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-600 text-xs font-bold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700"
                    >
                      {s.isActive ? "توقف موقت" : "فعال‌سازی"}
                    </button>
                  </div>

                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => openEditSchedule(s)}
                      className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-600 hover:bg-slate-100 dark:hover:bg-slate-700"
                    >
                      <Edit3 className="w-4 h-4 text-slate-600 dark:text-slate-300" />
                    </button>
                    {confirmDeleteSchedId === s.id ? (
                      <div className="flex items-center gap-1 text-[11px]">
                        <button
                          type="button"
                          onClick={() => handleDeleteSchedule(s.id)}
                          className="px-2 py-1 rounded bg-rose-600 text-white font-bold"
                        >
                          حذف
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteSchedId(null)}
                          className="px-2 py-1 rounded border border-slate-300"
                        >
                          لغو
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteSchedId(s.id)}
                        className="p-1.5 rounded-lg border border-rose-200 dark:border-rose-800 hover:bg-rose-50 dark:hover:bg-rose-900/30 text-rose-500"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    )}
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>
      ) : (
        <div className="bg-white dark:bg-slate-800 rounded-2xl border border-slate-200 dark:border-slate-700 shadow-sm overflow-hidden">
          {logs.length === 0 ? (
            <div className="py-16 text-center text-sm text-slate-500">
              هنوز هیچ یادآوری ارسال نشده است.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-right text-xs">
                <thead className="bg-slate-50 dark:bg-slate-900/60 border-b border-slate-200 dark:border-slate-700 text-slate-500">
                  <tr>
                    <th className="py-3 px-4 font-bold">گیرنده</th>
                    <th className="py-3 px-3 font-bold">عنوان</th>
                    <th className="py-3 px-3 font-bold">کانال</th>
                    <th className="py-3 px-3 font-bold">نوع ارسال</th>
                    <th className="py-3 px-3 font-bold">وضعیت</th>
                    <th className="py-3 px-4 font-bold">زمان</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-700/70">
                  {logs.map((l) => (
                    <tr key={l.id}>
                      <td className="py-2.5 px-4">
                        <div className="font-bold text-slate-800 dark:text-slate-100">{l.recipient_name || l.recipient_username}</div>
                        <div className="text-[11px] text-slate-400">{l.recipient_phone || l.recipient_username}</div>
                      </td>
                      <td className="py-2.5 px-3 font-semibold text-slate-700 dark:text-slate-200">{l.title}</td>
                      <td className="py-2.5 px-3">{CHANNEL_LABELS[l.channel as DispatchChannel] || l.channel}</td>
                      <td className="py-2.5 px-3">{l.trigger_type === "scheduled" ? "زمان‌بندی‌شده" : "دستی"}</td>
                      <td className="py-2.5 px-3">
                        {l.status === "sent" ? (
                          <span className="px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800 font-bold">موفق</span>
                        ) : (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-rose-100 text-rose-800 font-bold" title={l.error_message || ""}>
                            <AlertCircle className="w-3 h-3" />
                            ناموفق
                          </span>
                        )}
                      </td>
                      <td className="py-2.5 px-4 text-slate-500">{l.sent_at}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* Duty Add/Edit Modal */}
      {dutyModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 backdrop-blur-xs p-4" dir="rtl">
          <form
            onSubmit={handleSaveDuty}
            className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-700 w-full max-w-xl max-h-[90vh] flex flex-col overflow-hidden shadow-2xl"
          >
            <div className="flex items-center justify-between px-5 py-4 border-b border-slate-200 dark:border-slate-700">
              <h3 className="font-extrabold text-slate-800 dark:text-slate-100">
                {editingDuty ? "ویرایش شرح وظیفه" : "افزودن شرح وظیفه جدید"}
              </h3>
              <button type="button" onClick={() => setDutyModalOpen(false)} className="p-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800">
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="p-5 overflow-y-auto space-y-3.5 text-sm">
              <div>
                <label className="block text-xs font-bold text-slate-600 dark:text-slate-300 mb-1">عنوان *</label>
                <input
                  type="text"
                  required
                  value={dutyForm.title}
                  onChange={(e) => setDutyForm({ ...dutyForm, title: e.target.value })}
                  placeholder="مثلاً: رعایت اتیکت رفتاری"
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-800"
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-slate-600 dark:text-slate-300 mb-1">توضیحات کامل و راهنمای اجرا</label>
                <textarea
                  rows={3}
                  value={dutyForm.description}
                  onChange={(e) => setDutyForm({ ...dutyForm, description: e.target.value })}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-800"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-slate-600 dark:text-slate-300 mb-1">دسته‌بندی</label>
                  <select
                    value={dutyForm.category}
                    onChange={(e) => setDutyForm({ ...dutyForm, category: e.target.value as DutyCategory })}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-800 text-xs"
                  >
                    {Object.entries(CATEGORY_LABELS).map(([k, v]) => (
                      <option key={k} value={k}>{v}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-600 dark:text-slate-300 mb-1">اولویت</label>
                  <select
                    value={dutyForm.priority}
                    onChange={(e) => setDutyForm({ ...dutyForm, priority: e.target.value as DutyPriority })}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-800 text-xs"
                  >
                    <option value="critical">بسیار مهم</option>
                    <option value="important">مهم</option>
                    <option value="normal">عادی</option>
                  </select>
                </div>
              </div>
              <div>
                <label className="block text-xs font-bold text-slate-600 dark:text-slate-300 mb-1">مخاطبان</label>
                <div className="flex gap-3 text-xs mb-2">
                  <label className="inline-flex items-center gap-1.5 cursor-pointer">
                    <input type="radio" checked={dutyForm.targetMode === "all"} onChange={() => setDutyForm({ ...dutyForm, targetMode: "all" })} />
                    همه پرسنل
                  </label>
                  <label className="inline-flex items-center gap-1.5 cursor-pointer">
                    <input type="radio" checked={dutyForm.targetMode === "selected"} onChange={() => setDutyForm({ ...dutyForm, targetMode: "selected" })} />
                    پرسنل انتخابی
                  </label>
                </div>
                {dutyForm.targetMode === "selected" && (
                  <div className="max-h-36 overflow-y-auto grid grid-cols-2 gap-1.5 p-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/50 text-xs">
                    {staff.map((st) => (
                      <label key={st.username} className="inline-flex items-center gap-1.5 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={dutyForm.targetUsernames.includes(st.username)}
                          onChange={() =>
                            setDutyForm({ ...dutyForm, targetUsernames: toggleArr(dutyForm.targetUsernames, st.username) })
                          }
                        />
                        <span className="truncate">{st.fullName}</span>
                      </label>
                    ))}
                  </div>
                )}
              </div>
              <label className="inline-flex items-center gap-2 text-xs font-bold cursor-pointer">
                <input
                  type="checkbox"
                  checked={dutyForm.isActive}
                  onChange={(e) => setDutyForm({ ...dutyForm, isActive: e.target.checked })}
                />
                این شرح وظیفه فعال باشد
              </label>
            </div>
            <div className="px-5 py-3.5 bg-slate-50 dark:bg-slate-800/70 border-t border-slate-200 dark:border-slate-700 flex justify-end gap-2">
              <button type="button" onClick={() => setDutyModalOpen(false)} className="px-4 py-2 rounded-xl border border-slate-300 dark:border-slate-600 text-xs font-bold">انصراف</button>
              <button type="submit" disabled={savingDuty} className="px-5 py-2 rounded-xl bg-sky-600 hover:bg-sky-700 text-white text-xs font-bold flex items-center gap-1.5">
                {savingDuty && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                ذخیره
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Instant Send Modal */}
      {sendModalDuty && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 backdrop-blur-xs p-4" dir="rtl">
          <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-700 w-full max-w-md overflow-hidden shadow-2xl">
            <div className="flex items-center justify-between px-5 py-4 border-b border-slate-200 dark:border-slate-700">
              <h3 className="font-extrabold text-sm text-slate-800 dark:text-slate-100">ارسال فوری یادآوری</h3>
              <button type="button" onClick={() => setSendModalDuty(null)} className="p-1 rounded hover:bg-slate-100 dark:hover:bg-slate-800">
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-5 space-y-3 text-xs">
              <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 font-bold text-slate-800 dark:text-slate-100">
                {sendModalDuty.title}
              </div>
              <div>
                <label className="block font-bold text-slate-600 dark:text-slate-300 mb-1">متن مقدمه</label>
                <textarea
                  rows={2}
                  value={sendIntro}
                  onChange={(e) => setSendIntro(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-800"
                />
              </div>
              <div>
                <label className="block font-bold text-slate-600 dark:text-slate-300 mb-1.5">کانال‌های ارسال</label>
                <div className="flex flex-wrap gap-2">
                  {(["in_app", "bale", "sms"] as DispatchChannel[]).map((ch) => (
                    <label key={ch} className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-600 cursor-pointer font-bold">
                      <input
                        type="checkbox"
                        checked={sendChannels.includes(ch)}
                        onChange={() => setSendChannels(toggleArr(sendChannels, ch))}
                      />
                      {CHANNEL_LABELS[ch]}
                    </label>
                  ))}
                </div>
              </div>
            </div>
            <div className="px-5 py-3 bg-slate-50 dark:bg-slate-800/70 border-t border-slate-200 dark:border-slate-700 flex justify-end gap-2">
              <button type="button" onClick={() => setSendModalDuty(null)} className="px-3.5 py-2 rounded-xl border border-slate-300 dark:border-slate-600 text-xs font-bold">انصراف</button>
              <button
                type="button"
                disabled={sendingNow}
                onClick={handleSendDutyNow}
                className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold flex items-center gap-1.5"
              >
                {sendingNow && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                ارسال یادآوری
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Schedule Add/Edit Modal */}
      {schedModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 backdrop-blur-xs p-4" dir="rtl">
          <form
            onSubmit={handleSaveSchedule}
            className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-700 w-full max-w-2xl max-h-[90vh] flex flex-col overflow-hidden shadow-2xl"
          >
            <div className="flex items-center justify-between px-5 py-4 border-b border-slate-200 dark:border-slate-700">
              <h3 className="font-extrabold text-slate-800 dark:text-slate-100">
                {editingSched ? "ویرایش برنامه زمانی ارسال" : "تعریف برنامه زمانی جدید"}
              </h3>
              <button type="button" onClick={() => setSchedModalOpen(false)} className="p-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800">
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="p-5 overflow-y-auto space-y-4 text-xs">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="sm:col-span-2">
                  <label className="block font-bold text-slate-600 dark:text-slate-300 mb-1">عنوان برنامه *</label>
                  <input
                    type="text"
                    required
                    value={schedForm.title}
                    onChange={(e) => setSchedForm({ ...schedForm, title: e.target.value })}
                    placeholder="مثلاً: یادآوری شروع شیفت صبح"
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-800 text-sm"
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-600 dark:text-slate-300 mb-1">الگوی تکرار</label>
                  <select
                    value={schedForm.scheduleType}
                    onChange={(e) => setSchedForm({ ...schedForm, scheduleType: e.target.value as ScheduleType })}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-800"
                  >
                    <option value="daily">هر روز</option>
                    <option value="weekly">روزهای منتخب هفته</option>
                    <option value="interval_days">هر چند روز یکبار</option>
                    <option value="once">یکباره در تاریخ مشخص</option>
                  </select>
                </div>
                <div>
                  <label className="block font-bold text-slate-600 dark:text-slate-300 mb-1">ساعت ارسال (به وقت تهران)</label>
                  <input
                    type="time"
                    dir="ltr"
                    value={schedForm.sendTime}
                    onChange={(e) => setSchedForm({ ...schedForm, sendTime: e.target.value })}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-800"
                  />
                </div>
              </div>

              {schedForm.scheduleType === "weekly" && (
                <div>
                  <label className="block font-bold text-slate-600 dark:text-slate-300 mb-1.5">روزهای هفته</label>
                  <div className="flex flex-wrap gap-1.5">
                    {WEEKDAYS_FA.map((w) => (
                      <button
                        key={w.id}
                        type="button"
                        onClick={() => setSchedForm({ ...schedForm, weekdays: toggleArr(schedForm.weekdays, w.id) })}
                        className={`px-3 py-1.5 rounded-lg font-bold border transition-colors ${
                          schedForm.weekdays.includes(w.id)
                            ? "bg-indigo-600 text-white border-indigo-600"
                            : "bg-white dark:bg-slate-800 border-slate-300 dark:border-slate-600 text-slate-600 dark:text-slate-300"
                        }`}
                      >
                        {w.label}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {schedForm.scheduleType === "interval_days" && (
                <div>
                  <label className="block font-bold text-slate-600 dark:text-slate-300 mb-1">فاصله تکرار (روز)</label>
                  <input
                    type="number"
                    min={1}
                    max={90}
                    value={schedForm.intervalDays}
                    onChange={(e) => setSchedForm({ ...schedForm, intervalDays: Math.max(1, Number(e.target.value) || 1) })}
                    className="w-32 px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-800"
                  />
                </div>
              )}

              {schedForm.scheduleType === "once" && (
                <div>
                  <label className="block font-bold text-slate-600 dark:text-slate-300 mb-1">تاریخ میلادی اجرا (YYYY-MM-DD)</label>
                  <input
                    type="date"
                    dir="ltr"
                    value={schedForm.onceDate}
                    onChange={(e) => setSchedForm({ ...schedForm, onceDate: e.target.value })}
                    className="px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-800"
                  />
                </div>
              )}

              <div>
                <label className="block font-bold text-slate-600 dark:text-slate-300 mb-1">متن مقدمه پیام</label>
                <textarea
                  rows={2}
                  value={schedForm.customIntro}
                  onChange={(e) => setSchedForm({ ...schedForm, customIntro: e.target.value })}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-800"
                />
              </div>

              <div>
                <label className="block font-bold text-slate-600 dark:text-slate-300 mb-1.5">
                  موارد شرح وظیفه جهت ارسال ({schedForm.dutyIds.length} مورد انتخاب شده)
                </label>
                <div className="max-h-36 overflow-y-auto grid grid-cols-1 sm:grid-cols-2 gap-1.5 p-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/50">
                  {duties.filter((d) => d.isActive).map((d) => (
                    <label key={d.id} className="inline-flex items-center gap-2 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={schedForm.dutyIds.includes(d.id)}
                        onChange={() => setSchedForm({ ...schedForm, dutyIds: toggleArr(schedForm.dutyIds, d.id) })}
                      />
                      <span className="truncate font-semibold">{d.title}</span>
                    </label>
                  ))}
                </div>
              </div>

              <div>
                <label className="block font-bold text-slate-600 dark:text-slate-300 mb-1.5">کانال‌های ارسال</label>
                <div className="flex flex-wrap gap-2">
                  {(["in_app", "bale", "sms"] as DispatchChannel[]).map((ch) => (
                    <label key={ch} className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-600 cursor-pointer font-bold">
                      <input
                        type="checkbox"
                        checked={schedForm.channels.includes(ch)}
                        onChange={() => setSchedForm({ ...schedForm, channels: toggleArr(schedForm.channels, ch) })}
                      />
                      {CHANNEL_LABELS[ch]}
                    </label>
                  ))}
                </div>
              </div>

              <div>
                <label className="block font-bold text-slate-600 dark:text-slate-300 mb-1">گیرندگان</label>
                <div className="flex gap-3 mb-2">
                  <label className="inline-flex items-center gap-1.5 cursor-pointer">
                    <input type="radio" checked={schedForm.targetMode === "all"} onChange={() => setSchedForm({ ...schedForm, targetMode: "all" })} />
                    همه پرسنل
                  </label>
                  <label className="inline-flex items-center gap-1.5 cursor-pointer">
                    <input type="radio" checked={schedForm.targetMode === "selected"} onChange={() => setSchedForm({ ...schedForm, targetMode: "selected" })} />
                    پرسنل انتخابی
                  </label>
                </div>
                {schedForm.targetMode === "selected" && (
                  <div className="max-h-32 overflow-y-auto grid grid-cols-2 gap-1.5 p-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/50">
                    {staff.map((st) => (
                      <label key={st.username} className="inline-flex items-center gap-1.5 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={schedForm.targetUsernames.includes(st.username)}
                          onChange={() =>
                            setSchedForm({ ...schedForm, targetUsernames: toggleArr(schedForm.targetUsernames, st.username) })
                          }
                        />
                        <span className="truncate">{st.fullName}</span>
                      </label>
                    ))}
                  </div>
                )}
              </div>
            </div>
            <div className="px-5 py-3.5 bg-slate-50 dark:bg-slate-800/70 border-t border-slate-200 dark:border-slate-700 flex justify-end gap-2">
              <button type="button" onClick={() => setSchedModalOpen(false)} className="px-4 py-2 rounded-xl border border-slate-300 dark:border-slate-600 text-xs font-bold">انصراف</button>
              <button type="submit" disabled={savingSched} className="px-5 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold flex items-center gap-1.5">
                {savingSched && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                ذخیره برنامه زمانی
              </button>
            </div>
          </form>
        </div>
      )}

      {toast && <Toast message={toast.message} type={toast.type} onClose={() => setToast(null)} />}
    </main>
  );
};

export default StaffDutiesPage;
