import React, { useCallback, useEffect, useState } from "react";
import {
  PhoneCall,
  Plus,
  Trash2,
  Edit3,
  RefreshCw,
  CheckCircle2,
  AlertCircle,
  Zap,
  Save,
  X,
  Database,
  Eraser,
} from "lucide-react";
import {
  cleanupNavatelSamples,
  createNavatelAccount,
  deleteNavatelAccount,
  fetchNavatelAccounts,
  fetchNavatelStats,
  syncAllNavatelAccounts,
  syncNavatelAccountById,
  testNavatelAccount,
  testNavatelDraftConnection,
  updateNavatelAccount,
  type NavatelAccount,
  type NavatelStats,
} from "../services/navatelClient";
import PersianDatePicker from "./PersianDatePicker";
import { jalaliToGregorianDate, toEnglishDigits } from "../utils/customerCallAnalytics";

const pad2 = (n: number): string => String(n).padStart(2, "0");

const toGregorianSqlDateTime = (raw: string, isEndOfRange: boolean): string | undefined => {
  const cleaned = toEnglishDigits(raw).trim();
  if (!cleaned) return undefined;

  // Already Gregorian YYYY-MM-DD[ HH:mm[:ss]]
  const gregMatch = cleaned.match(/^(\d{4})-(\d{1,2})-(\d{1,2})(?:[ T](\d{1,2}):(\d{1,2})(?::(\d{1,2}))?)?$/);
  if (gregMatch) {
    const [, y, m, d, hh, mm, ss] = gregMatch;
    const H = hh !== undefined ? pad2(Number(hh)) : isEndOfRange ? "23" : "00";
    const M = mm !== undefined ? pad2(Number(mm)) : isEndOfRange ? "59" : "00";
    const S = ss !== undefined ? pad2(Number(ss)) : isEndOfRange ? "59" : "00";
    return `${y}-${pad2(Number(m))}-${pad2(Number(d))} ${H}:${M}:${S}`;
  }

  // Jalali jYYYY/jMM/jDD[ HH:mm[:ss]] emitted by PersianDatePicker
  const jalaliMatch = cleaned.match(/^(\d{4})\/(\d{1,2})\/(\d{1,2})(?:\s+(\d{1,2}):(\d{1,2})(?::(\d{1,2}))?)?$/);
  if (jalaliMatch) {
    const [, jy, jm, jd, hh, mm, ss] = jalaliMatch;
    const [gy, gm, gd] = jalaliToGregorianDate(Number(jy), Number(jm), Number(jd));
    const H = hh !== undefined ? pad2(Number(hh)) : isEndOfRange ? "23" : "00";
    const M = mm !== undefined ? pad2(Number(mm)) : isEndOfRange ? "59" : "00";
    const S = ss !== undefined ? pad2(Number(ss)) : isEndOfRange ? "59" : "00";
    return `${gy}-${pad2(gm)}-${pad2(gd)} ${H}:${M}:${S}`;
  }

  return cleaned;
};

interface NavatelAccountsPanelProps {
  onNotify?: (message: string, type: "success" | "error") => void;
}

interface FormState {
  label: string;
  username: string;
  password: string;
  didNumber: string;
  enabled: boolean;
  syncMissedToContacts: boolean;
}

const emptyForm: FormState = {
  label: "",
  username: "",
  password: "",
  didNumber: "",
  enabled: true,
  syncMissedToContacts: true,
};

const NavatelAccountsPanel: React.FC<NavatelAccountsPanelProps> = ({ onNotify }) => {
  const [accounts, setAccounts] = useState<NavatelAccount[]>([]);
  const [stats, setStats] = useState<NavatelStats | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [showForm, setShowForm] = useState(false);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [form, setForm] = useState<FormState>(emptyForm);
  const [saving, setSaving] = useState(false);
  const [testingDraft, setTestingDraft] = useState(false);

  const [busyAccountId, setBusyAccountId] = useState<number | null>(null);
  const [busyAction, setBusyAction] = useState<"test" | "sync" | "delete" | null>(null);
  const [syncingAll, setSyncingAll] = useState(false);
  const [cleaningSamples, setCleaningSamples] = useState(false);

  const [fromDate, setFromDate] = useState("");
  const [toDate, setToDate] = useState("");
  const [fullSync, setFullSync] = useState(false);

  const notify = useCallback(
    (msg: string, type: "success" | "error") => {
      if (onNotify) onNotify(msg, type);
    },
    [onNotify]
  );

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [acctResult, statsResult] = await Promise.allSettled([
        fetchNavatelAccounts(),
        fetchNavatelStats(),
      ]);
      if (acctResult.status === "fulfilled") {
        setAccounts(acctResult.value);
      } else {
        setError(String(acctResult.reason?.message || "خطا در بارگذاری حساب‌های نواتل"));
      }
      if (statsResult.status === "fulfilled") {
        setStats(statsResult.value);
      } else if (acctResult.status === "fulfilled") {
        notify(String(statsResult.reason?.message || "خطا در بارگذاری آمار تماس‌ها"), "error");
      }
    } finally {
      setLoading(false);
    }
  }, [notify]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const openAddForm = () => {
    setEditingId(null);
    setForm(emptyForm);
    setShowForm(true);
  };

  const openEditForm = (acct: NavatelAccount) => {
    setEditingId(acct.id);
    setForm({
      label: acct.label,
      username: acct.username,
      password: "",
      didNumber: acct.didNumber,
      enabled: acct.enabled,
      syncMissedToContacts: acct.syncMissedToContacts,
    });
    setShowForm(true);
  };

  const closeForm = () => {
    setShowForm(false);
    setEditingId(null);
    setForm(emptyForm);
  };

  const handleSave = async () => {
    if (!form.username.trim()) {
      notify("نام کاربری (شماره موبایل ادمین نواتل) الزامی است.", "error");
      return;
    }
    if (editingId === null && !form.password.trim()) {
      notify("رمز عبور نواتل الزامی است.", "error");
      return;
    }

    setSaving(true);
    try {
      if (editingId === null) {
        await createNavatelAccount(form);
        notify("حساب نواتل با موفقیت اضافه شد.", "success");
      } else {
        const payload: Parameters<typeof updateNavatelAccount>[1] = {
          label: form.label,
          username: form.username,
          didNumber: form.didNumber,
          enabled: form.enabled,
          syncMissedToContacts: form.syncMissedToContacts,
        };
        if (form.password.trim()) payload.password = form.password;
        await updateNavatelAccount(editingId, payload);
        notify("حساب نواتل به‌روزرسانی شد.", "success");
      }
      closeForm();
      await loadData();
    } catch (err: any) {
      notify(String(err?.message || "خطا در ذخیره حساب نواتل"), "error");
    } finally {
      setSaving(false);
    }
  };

  const handleTestDraft = async () => {
    if (!form.username.trim() || !form.password.trim()) {
      notify("برای تست اتصال، نام کاربری و رمز عبور را وارد کنید.", "error");
      return;
    }
    setTestingDraft(true);
    try {
      const res = await testNavatelDraftConnection({
        username: form.username,
        password: form.password,
        didNumber: form.didNumber,
      });
      notify(
        `اتصال موفق بود. نمونه گزارش: ${res.sampleCdrsCount ?? 0} تماس | کل تماس‌های ناموفق ۷ روز اخیر: ${res.missedTotalCount ?? 0}`,
        "success"
      );
    } catch (err: any) {
      notify(String(err?.message || "تست اتصال ناموفق بود."), "error");
    } finally {
      setTestingDraft(false);
    }
  };

  const handleTestAccount = async (acct: NavatelAccount) => {
    setBusyAccountId(acct.id);
    setBusyAction("test");
    try {
      const res = await testNavatelAccount(acct.id);
      notify(
        `اتصال «${acct.label || acct.username}» موفق بود. نمونه تماس: ${res.sampleCdrsCount ?? 0} | ناموفق: ${res.missedTotalCount ?? 0}`,
        "success"
      );
    } catch (err: any) {
      notify(String(err?.message || "تست اتصال ناموفق بود."), "error");
    } finally {
      setBusyAccountId(null);
      setBusyAction(null);
    }
  };

  const handleSyncAccount = async (acct: NavatelAccount) => {
    setBusyAccountId(acct.id);
    setBusyAction("sync");
    try {
      const res = await syncNavatelAccountById(acct.id, {
        fromDate: toGregorianSqlDateTime(fromDate, false),
        toDate: toGregorianSqlDateTime(toDate, true),
        fullSync,
      });
      notify(
        `همگام‌سازی موفق: ${res.cdrsUpserted} تماس ذخیره شد | ${res.contactsInserted} مخاطب از تماس ناموفق اضافه شد.`,
        "success"
      );
      await loadData();
    } catch (err: any) {
      notify(String(err?.message || "خطا در همگام‌سازی تماس‌ها"), "error");
      await loadData();
    } finally {
      setBusyAccountId(null);
      setBusyAction(null);
    }
  };

  const handleDeleteAccount = async (acct: NavatelAccount) => {
    setBusyAccountId(acct.id);
    setBusyAction("delete");
    try {
      await deleteNavatelAccount(acct.id);
      notify(`حساب «${acct.label || acct.username}» حذف شد.`, "success");
      await loadData();
    } catch (err: any) {
      notify(String(err?.message || "خطا در حذف حساب نواتل"), "error");
    } finally {
      setBusyAccountId(null);
      setBusyAction(null);
    }
  };

  const handleSyncAll = async () => {
    setSyncingAll(true);
    try {
      const res = await syncAllNavatelAccounts({
        fromDate: toGregorianSqlDateTime(fromDate, false),
        toDate: toGregorianSqlDateTime(toDate, true),
        fullSync,
      });
      const okCount = res.results.filter((r) => r.ok).length;
      const failCount = res.results.length - okCount;
      const totalCdrs = res.results.reduce((s, r) => s + Number(r.cdrsUpserted || 0), 0);
      notify(
        `همگام‌سازی گروهی انجام شد: ${okCount} موفق، ${failCount} ناموفق | مجموع تماس‌های ثبت‌شده: ${totalCdrs}`,
        failCount > 0 && okCount === 0 ? "error" : "success"
      );
      await loadData();
    } catch (err: any) {
      notify(String(err?.message || "خطا در همگام‌سازی گروهی"), "error");
    } finally {
      setSyncingAll(false);
    }
  };

  const handleCleanupSamples = async () => {
    setCleaningSamples(true);
    try {
      const res = await cleanupNavatelSamples();
      notify(`پاکسازی انجام شد: ${res.deletedCount} رکورد نمونه حذف گردید.`, "success");
      await loadData();
    } catch (err: any) {
      notify(String(err?.message || "خطا در پاکسازی رکوردهای نمونه"), "error");
    } finally {
      setCleaningSamples(false);
    }
  };

  return (
    <div className="bg-white dark:bg-slate-800 p-6 rounded-lg shadow-md space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 border-b pb-3 dark:border-slate-700">
        <div className="flex items-center gap-2.5">
          <div className="p-2 rounded-lg bg-sky-50 dark:bg-sky-900/30 text-sky-600 dark:text-sky-400">
            <PhoneCall className="w-5 h-5" />
          </div>
          <div>
            <h3 className="text-xl font-bold text-slate-700 dark:text-slate-200">
              اتصال چندحسابی مرکز تماس نواتل (VoIP)
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              امکان ثبت چندین نام کاربری، رمز عبور و شماره DID برای دریافت خودکار و دستی لاگ تماس‌ها و تماس‌های ناموفق از نواتل
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={handleSyncAll}
            disabled={syncingAll || accounts.filter((a) => a.enabled).length === 0}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-sm rounded-lg bg-emerald-600 text-white hover:bg-emerald-700 disabled:opacity-50"
          >
            <RefreshCw className={`w-4 h-4 ${syncingAll ? "animate-spin" : ""}`} />
            <span>همگام‌سازی همه</span>
          </button>
          <button
            type="button"
            onClick={openAddForm}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-sm rounded-lg bg-sky-600 text-white hover:bg-sky-700"
          >
            <Plus className="w-4 h-4" />
            <span>افزودن حساب</span>
          </button>
        </div>
      </div>

      {/* Live DB stats */}
      {stats && (
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-900/50 border border-slate-200 dark:border-slate-700">
            <div className="flex items-center gap-1.5 text-xs text-slate-500 dark:text-slate-400">
              <Database className="w-3.5 h-3.5" />
              <span>مجموع لاگ تماس‌های دیتابیس</span>
            </div>
            <div className="text-lg font-bold text-slate-800 dark:text-slate-100 mt-1">
              {stats.totalCallLogs.toLocaleString("fa-IR")}
            </div>
          </div>
          <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-900/50 border border-slate-200 dark:border-slate-700">
            <div className="text-xs text-slate-500 dark:text-slate-400">آخرین تماس ثبت‌شده</div>
            <div className="text-sm font-semibold text-slate-800 dark:text-slate-100 mt-1 dir-ltr text-right">
              {stats.latestCallTime || "ثبت نشده"}
            </div>
          </div>
          <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-900/50 border border-slate-200 dark:border-slate-700 flex items-center justify-between gap-2">
            <div>
              <div className="text-xs text-slate-500 dark:text-slate-400">رکوردهای مشکوک به نمونه</div>
              <div className="text-lg font-bold text-slate-800 dark:text-slate-100 mt-1">
                {stats.suspectedSampleCount.toLocaleString("fa-IR")}
              </div>
            </div>
            {stats.suspectedSampleCount > 0 && (
              <button
                type="button"
                onClick={handleCleanupSamples}
                disabled={cleaningSamples}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs rounded-md bg-rose-600 text-white hover:bg-rose-700 disabled:opacity-50"
              >
                <Eraser className="w-3.5 h-3.5" />
                <span>پاکسازی</span>
              </button>
            )}
          </div>
        </div>
      )}

      {/* Optional manual date range */}
      <div className="p-3.5 rounded-lg bg-slate-50 dark:bg-slate-900/40 border border-slate-200 dark:border-slate-700 grid grid-cols-1 md:grid-cols-4 gap-3 items-end">
        <div>
          <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
            از تاریخ و ساعت (اختیاری)
          </label>
          <PersianDatePicker
            value={fromDate}
            onChange={setFromDate}
            enableTime
            placeholder="انتخاب تاریخ و ساعت شروع"
          />
        </div>
        <div>
          <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
            تا تاریخ و ساعت (اختیاری)
          </label>
          <PersianDatePicker
            value={toDate}
            onChange={setToDate}
            enableTime
            placeholder="انتخاب تاریخ و ساعت پایان"
          />
        </div>
        <label className="flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300 pb-2 cursor-pointer">
          <input
            type="checkbox"
            checked={fullSync}
            onChange={(e) => setFullSync(e.target.checked)}
            className="rounded border-slate-300"
          />
          <span>دریافت کامل ۳۰ روز اخیر (نادیده گرفتن همگام‌سازی افزایشی)</span>
        </label>
        <div className="text-[11px] text-slate-500 dark:text-slate-400 pb-2">
          در حالت پیش‌فرض، همگام‌سازی از آخرین تماس ثبت‌شده با ۵ دقیقه همپوشانی انجام می‌شود.
        </div>
      </div>

      {/* Add/Edit Form */}
      {showForm && (
        <div className="p-4 rounded-lg border border-sky-200 dark:border-sky-800 bg-sky-50/40 dark:bg-sky-950/20 space-y-4">
          <div className="flex items-center justify-between">
            <h4 className="font-semibold text-slate-800 dark:text-slate-100 text-sm">
              {editingId === null ? "افزودن حساب جدید نواتل" : "ویرایش حساب نواتل"}
            </h4>
            <button
              type="button"
              onClick={closeForm}
              className="p-1 rounded hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-500"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                عنوان خط (دلخواه)
              </label>
              <input
                type="text"
                value={form.label}
                onChange={(e) => setForm((p) => ({ ...p, label: e.target.value }))}
                placeholder="مثال: شعبه مرکزی"
                className="w-full px-3 py-2 text-sm rounded-md border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-800 text-slate-800 dark:text-slate-100"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                نام کاربری (شماره ادمین با 98)
              </label>
              <input
                type="text"
                dir="ltr"
                value={form.username}
                onChange={(e) => setForm((p) => ({ ...p, username: e.target.value }))}
                placeholder="989120000000"
                className="w-full px-3 py-2 text-sm rounded-md border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-800 text-slate-800 dark:text-slate-100"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                {editingId === null ? "رمز عبور" : "رمز عبور جدید (خالی = بدون تغییر)"}
              </label>
              <input
                type="password"
                dir="ltr"
                value={form.password}
                onChange={(e) => setForm((p) => ({ ...p, password: e.target.value }))}
                placeholder={editingId === null ? "رمز عبور پنل نواتل" : "••••••••"}
                autoComplete="new-password"
                className="w-full px-3 py-2 text-sm rounded-md border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-800 text-slate-800 dark:text-slate-100"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                شماره خط (DID Number)
              </label>
              <input
                type="text"
                dir="ltr"
                value={form.didNumber}
                onChange={(e) => setForm((p) => ({ ...p, didNumber: e.target.value }))}
                placeholder="982191000000"
                className="w-full px-3 py-2 text-sm rounded-md border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-800 text-slate-800 dark:text-slate-100"
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-4 text-xs text-slate-700 dark:text-slate-300">
              <label className="flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={form.enabled}
                  onChange={(e) => setForm((p) => ({ ...p, enabled: e.target.checked }))}
                />
                <span>حساب فعال باشد</span>
              </label>
              <label className="flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={form.syncMissedToContacts}
                  onChange={(e) =>
                    setForm((p) => ({ ...p, syncMissedToContacts: e.target.checked }))
                  }
                />
                <span>افزودن خودکار تماس‌های ناموفق به مخاطبین (contacts)</span>
              </label>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={handleTestDraft}
                disabled={testingDraft}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-sm rounded-md border border-sky-500 text-sky-700 dark:text-sky-300 hover:bg-sky-100 dark:hover:bg-sky-900/40 disabled:opacity-50"
              >
                <Zap className="w-4 h-4" />
                <span>{testingDraft ? "در حال تست..." : "تست اتصال"}</span>
              </button>
              <button
                type="button"
                onClick={handleSave}
                disabled={saving}
                className="inline-flex items-center gap-1.5 px-4 py-1.5 text-sm rounded-md bg-sky-600 text-white hover:bg-sky-700 disabled:opacity-50"
              >
                <Save className="w-4 h-4" />
                <span>{saving ? "در حال ذخیره..." : "ذخیره حساب"}</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Accounts List */}
      {loading ? (
        <div className="py-8 text-center text-sm text-slate-500 dark:text-slate-400">
          در حال دریافت لیست حساب‌های نواتل...
        </div>
      ) : error ? (
        <div className="p-4 rounded-lg bg-rose-50 dark:bg-rose-900/20 text-rose-700 dark:text-rose-300 text-sm flex items-center gap-2">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{error}</span>
        </div>
      ) : accounts.length === 0 ? (
        <div className="py-8 text-center text-sm text-slate-500 dark:text-slate-400 border border-dashed border-slate-300 dark:border-slate-700 rounded-lg">
          هنوز حسابی برای نواتل ثبت نشده است. با دکمه «افزودن حساب» یک یا چند حساب و شماره DID اضافه کنید.
        </div>
      ) : (
        <div className="space-y-3">
          {accounts.map((acct) => {
            const isBusy = busyAccountId === acct.id;
            return (
              <div
                key={acct.id}
                className="p-4 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50/60 dark:bg-slate-900/40 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4"
              >
                <div className="space-y-1.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-bold text-slate-800 dark:text-slate-100">
                      {acct.label || `حساب ${acct.id}`}
                    </span>
                    <span
                      className={`text-[11px] px-2 py-0.5 rounded font-medium ${
                        acct.enabled
                          ? "bg-emerald-100 text-emerald-700 dark:bg-emerald-900/40 dark:text-emerald-300"
                          : "bg-slate-200 text-slate-600 dark:bg-slate-700 dark:text-slate-300"
                      }`}
                    >
                      {acct.enabled ? "فعال" : "غیرفعال"}
                    </span>
                    {acct.lastSyncStatus === "success" && (
                      <span className="inline-flex items-center gap-1 text-[11px] text-emerald-700 dark:text-emerald-300">
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        موفق
                      </span>
                    )}
                    {acct.lastSyncStatus === "error" && (
                      <span className="inline-flex items-center gap-1 text-[11px] text-rose-600 dark:text-rose-400">
                        <AlertCircle className="w-3.5 h-3.5" />
                        خطا
                      </span>
                    )}
                  </div>
                  <div className="flex flex-wrap items-center gap-4 text-xs text-slate-600 dark:text-slate-300">
                    <span>
                      نام کاربری: <span className="font-mono dir-ltr inline-block">{acct.username}</span>
                    </span>
                    <span>
                      DID: <span className="font-mono dir-ltr inline-block">{acct.didNumber || "—"}</span>
                    </span>
                    <span>رمز عبور: {acct.hasPassword ? "ذخیره و رمزنگاری‌شده" : "تنظیم نشده"}</span>
                    <span>
                      ثبت تماس ناموفق در مخاطبین: {acct.syncMissedToContacts ? "بله" : "خیر"}
                    </span>
                  </div>
                  {acct.lastSyncAt && (
                    <div className="text-[11px] text-slate-500 dark:text-slate-400">
                      آخرین همگام‌سازی: <span className="dir-ltr inline-block">{acct.lastSyncAt}</span>
                      {acct.lastSyncSummary && (
                        <>
                          {" "}
                          | تماس‌های ذخیره‌شده: {acct.lastSyncSummary.cdrsUpserted ?? 0} | مخاطب جدید:{" "}
                          {acct.lastSyncSummary.contactsInserted ?? 0}
                        </>
                      )}
                    </div>
                  )}
                  {acct.lastError && (
                    <div className="text-xs text-rose-600 dark:text-rose-400">{acct.lastError}</div>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => handleTestAccount(acct)}
                    disabled={isBusy}
                    className="inline-flex items-center gap-1 px-3 py-1.5 text-xs rounded-md border border-slate-300 dark:border-slate-600 hover:bg-slate-100 dark:hover:bg-slate-700 disabled:opacity-50"
                  >
                    <Zap className="w-3.5 h-3.5" />
                    <span>{isBusy && busyAction === "test" ? "تست..." : "تست"}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => handleSyncAccount(acct)}
                    disabled={isBusy}
                    className="inline-flex items-center gap-1 px-3 py-1.5 text-xs rounded-md bg-emerald-600 text-white hover:bg-emerald-700 disabled:opacity-50"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${isBusy && busyAction === "sync" ? "animate-spin" : ""}`} />
                    <span>{isBusy && busyAction === "sync" ? "در حال دریافت..." : "همگام‌سازی"}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => openEditForm(acct)}
                    disabled={isBusy}
                    className="inline-flex items-center gap-1 px-3 py-1.5 text-xs rounded-md border border-sky-400 text-sky-700 dark:text-sky-300 hover:bg-sky-50 dark:hover:bg-sky-900/30 disabled:opacity-50"
                  >
                    <Edit3 className="w-3.5 h-3.5" />
                    <span>ویرایش</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => handleDeleteAccount(acct)}
                    disabled={isBusy}
                    className="inline-flex items-center gap-1 px-3 py-1.5 text-xs rounded-md border border-rose-300 text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-900/30 disabled:opacity-50"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>حذف</span>
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Last 3 Successful Sync Runs */}
      {stats && (
        <div className="pt-4 border-t border-slate-200 dark:border-slate-700 space-y-2.5">
          <div className="flex items-center gap-2 text-sm font-bold text-slate-700 dark:text-slate-200">
            <CheckCircle2 className="w-4 h-4 text-emerald-600" />
            <span>۳ همگام‌سازی موفق اخیر</span>
          </div>
          {!stats.lastThreeSuccessRuns || stats.lastThreeSuccessRuns.length === 0 ? (
            <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-900/40 border border-dashed border-slate-300 dark:border-slate-700 text-xs text-slate-500 dark:text-slate-400">
              هنوز همگام‌سازی موفقی ثبت نشده است.
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              {stats.lastThreeSuccessRuns.slice(0, 3).map((run) => (
                <div
                  key={run.id}
                  className="p-3 rounded-lg bg-emerald-50/50 dark:bg-emerald-950/20 border border-emerald-200 dark:border-emerald-800/70 space-y-1.5 text-xs"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-bold text-slate-800 dark:text-slate-100 truncate">
                      {run.account_label || run.account_username || `حساب ${run.account_id}`}
                    </span>
                    <span className="text-[10px] px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-700 dark:bg-emerald-900/50 dark:text-emerald-300 font-medium">
                      موفق
                    </span>
                  </div>
                  {(run.account_did || run.account_username) && (
                    <div className="text-[11px] text-slate-500 dark:text-slate-400 font-mono dir-ltr text-right">
                      {run.account_did || run.account_username}
                    </div>
                  )}
                  <div className="text-[11px] text-slate-600 dark:text-slate-300">
                    زمان انجام:{" "}
                    <span className="font-mono dir-ltr inline-block">
                      {run.finished_at || run.started_at}
                    </span>
                  </div>
                  {(run.from_date || run.to_date) && (
                    <div className="text-[11px] text-slate-500 dark:text-slate-400">
                      بازه:{" "}
                      <span className="font-mono dir-ltr inline-block">
                        {run.from_date || "—"} → {run.to_date || "—"}
                      </span>
                    </div>
                  )}
                  <div className="pt-1 border-t border-emerald-200/70 dark:border-emerald-900/50 flex flex-wrap gap-x-3 gap-y-1 text-[11px] text-slate-700 dark:text-slate-200">
                    <span>دریافتی: {Number(run.cdrs_fetched || 0).toLocaleString("fa-IR")}</span>
                    <span>ذخیره‌شده: <strong>{Number(run.cdrs_upserted || 0).toLocaleString("fa-IR")}</strong></span>
                    <span>ناموفق: {Number(run.missed_fetched || 0).toLocaleString("fa-IR")}</span>
                    <span>مخاطب جدید: {Number(run.contacts_inserted || 0).toLocaleString("fa-IR")}</span>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
};

export default NavatelAccountsPanel;
