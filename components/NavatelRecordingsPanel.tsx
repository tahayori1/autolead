import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AudioLines,
  Bot,
  Car,
  CheckCircle2,
  Clock,
  Copy,
  Download,
  FileText,
  Headphones,
  Loader2,
  MapPin,
  MessageSquareText,
  Mic,
  MicOff,
  PhoneIncoming,
  PhoneOutgoing,
  RefreshCw,
  Save,
  Search,
  Sparkles,
  Tag,
  User,
  AlertCircle,
  Wrench,
  Truck,
  Flame,
  Cpu,
} from "lucide-react";
import PersianDatePicker from "./PersianDatePicker";
import { jalaliToGregorianDate, toEnglishDigits } from "../utils/customerCallAnalytics";
import {
  analyzeRecordingTranscript,
  fetchNavatelRecordings,
  fetchRecordingAudioBlob,
  fetchSttStatus,
  saveTranscriptToDb,
  transcribeRecordingServerSide,
  type CallAnalysisResult,
  type NavatelLightAccount,
  type NavatelRecording,
  type SttStatus,
} from "../services/navatelRecordingsClient";
import {
  startLocalMicDictation,
  transcribeAudioBlobLocally,
  type LiveDictationController,
} from "../services/tinyasrClient";

interface NavatelRecordingsPanelProps {
  onNotify?: (message: string, type: "success" | "error") => void;
}

const pad2 = (n: number): string => String(n).padStart(2, "0");

const toGregorianSqlDateTime = (raw: string, isEndOfRange: boolean): string | undefined => {
  const cleaned = toEnglishDigits(raw).trim();
  if (!cleaned) return undefined;

  const gregMatch = cleaned.match(/^(\d{4})-(\d{1,2})-(\d{1,2})(?:[ T](\d{1,2}):(\d{1,2})(?::(\d{1,2}))?)?$/);
  if (gregMatch) {
    const [, y, m, d, hh, mm, ss] = gregMatch;
    const H = hh !== undefined ? pad2(Number(hh)) : isEndOfRange ? "23" : "00";
    const M = mm !== undefined ? pad2(Number(mm)) : isEndOfRange ? "59" : "00";
    const S = ss !== undefined ? pad2(Number(ss)) : isEndOfRange ? "59" : "00";
    return `${y}-${pad2(Number(m))}-${pad2(Number(d))} ${H}:${M}:${S}`;
  }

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

const formatDuration = (sec: number): string => {
  const total = Math.max(0, Math.round(Number(sec) || 0));
  const m = Math.floor(total / 60);
  const s = total % 60;
  return `${m}:${pad2(s)}`;
};

const toneLabelMap: Record<string, { label: string; cls: string }> = {
  positive: { label: "مثبت و حرفه‌ای", cls: "bg-emerald-100 text-emerald-800 dark:bg-emerald-900/40 dark:text-emerald-300" },
  neutral: { label: "خنثی", cls: "bg-slate-100 text-slate-700 dark:bg-slate-700 dark:text-slate-200" },
  mixed: { label: "ترکیبی", cls: "bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-300" },
  negative: { label: "منفی / نیازمند توجه", cls: "bg-rose-100 text-rose-800 dark:bg-rose-900/40 dark:text-rose-300" },
};

const intentLabelMap: Record<string, { label: string; cls: string }> = {
  high: { label: "بالا", cls: "bg-emerald-600 text-white" },
  medium: { label: "متوسط", cls: "bg-amber-500 text-white" },
  low: { label: "پایین", cls: "bg-slate-500 text-white" },
  none: { label: "ندارد", cls: "bg-slate-200 text-slate-700 dark:bg-slate-700 dark:text-slate-300" },
};

type EngineChoice = "tinyasr" | "gemini" | "custom";
type QuickFilter = "all" | "transcribed" | "analyzed" | "followup" | "intent";

const NavatelRecordingsPanel: React.FC<NavatelRecordingsPanelProps> = ({ onNotify }) => {
  const [accounts, setAccounts] = useState<NavatelLightAccount[]>([]);
  const [selectedAccountId, setSelectedAccountId] = useState<number | null>(null);
  const [sttStatus, setSttStatus] = useState<SttStatus | null>(null);

  const [fromDate, setFromDate] = useState("");
  const [toDate, setToDate] = useState("");
  const [searchQuery, setSearchQuery] = useState("");
  const [quickFilter, setQuickFilter] = useState<QuickFilter>("all");

  const [recordings, setRecordings] = useState<NavatelRecording[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [audioBlob, setAudioBlob] = useState<Blob | null>(null);
  const [audioUrl, setAudioUrl] = useState<string | null>(null);
  const [audioLoading, setAudioLoading] = useState(false);
  const [audioError, setAudioError] = useState<string | null>(null);
  const currentBlobUrlRef = useRef<string | null>(null);

  const [engine, setEngine] = useState<EngineChoice>("tinyasr");
  const [languageHint, setLanguageHint] = useState<"auto" | "fa" | "en">("fa");
  const [analysisLang, setAnalysisLang] = useState<"fa" | "en">("fa");

  const [transcriptDraft, setTranscriptDraft] = useState("");
  const [transcribing, setTranscribing] = useState(false);
  const [sttProgressText, setSttProgressText] = useState<string | null>(null);
  const [sttProgressRatio, setSttProgressRatio] = useState<number | null>(null);
  const [savingTranscript, setSavingTranscript] = useState(false);
  const [analyzing, setAnalyzing] = useState(false);

  const [micActive, setMicActive] = useState(false);
  const micControllerRef = useRef<LiveDictationController | null>(null);

  const notify = useCallback(
    (msg: string, type: "success" | "error") => {
      if (onNotify) onNotify(msg, type);
    },
    [onNotify]
  );

  const revokeAudioUrl = useCallback(() => {
    if (currentBlobUrlRef.current) {
      URL.revokeObjectURL(currentBlobUrlRef.current);
      currentBlobUrlRef.current = null;
    }
    setAudioUrl(null);
    setAudioBlob(null);
  }, []);

  useEffect(() => {
    return () => {
      if (currentBlobUrlRef.current) URL.revokeObjectURL(currentBlobUrlRef.current);
      if (micControllerRef.current) {
        void micControllerRef.current.stop();
      }
    };
  }, []);

  const loadRecordings = useCallback(
    async (acctId?: number | null) => {
      setLoading(true);
      setLoadError(null);
      try {
        const [st, data] = await Promise.all([
          fetchSttStatus().catch(() => null),
          fetchNavatelRecordings({
            accountId: acctId ?? selectedAccountId ?? undefined,
            fromDate: toGregorianSqlDateTime(fromDate, false),
            toDate: toGregorianSqlDateTime(toDate, true),
            limit: 80,
          }),
        ]);
        if (st) {
          setSttStatus(st);
          // Keep default as local tinyasr if no server API key configured
          if (st.geminiConfigured && engine === "tinyasr") {
            // keep user's choice untouched
          }
        }
        setAccounts(data.accounts || []);
        if (!selectedAccountId && data.account?.id) {
          setSelectedAccountId(data.account.id);
        }
        setRecordings(data.recordings || []);
        if (data.recordings?.length && !selectedId) {
          setSelectedId(data.recordings[0].recordingId);
        }
      } catch (err: any) {
        setLoadError(String(err?.message || "خطا در دریافت لیست مکالمات ضبط‌شده"));
      } finally {
        setLoading(false);
      }
    },
    [fromDate, toDate, selectedAccountId, selectedId, engine]
  );

  useEffect(() => {
    void loadRecordings();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const selectedRecording = useMemo(
    () => recordings.find((r) => r.recordingId === selectedId) || null,
    [recordings, selectedId]
  );

  useEffect(() => {
    setTranscriptDraft(selectedRecording?.transcript || "");
    setAudioError(null);
    setSttProgressText(null);
    setSttProgressRatio(null);
    revokeAudioUrl();

    if (!selectedRecording) return;

    let cancelled = false;
    setAudioLoading(true);
    fetchRecordingAudioBlob(selectedRecording.recordingId, selectedRecording.accountId)
      .then((blob) => {
        if (cancelled) return;
        const url = URL.createObjectURL(blob);
        currentBlobUrlRef.current = url;
        setAudioBlob(blob);
        setAudioUrl(url);
      })
      .catch((err: any) => {
        if (cancelled) return;
        setAudioError(String(err?.message || "خطا در بارگذاری فایل صوتی"));
      })
      .finally(() => {
        if (!cancelled) setAudioLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [selectedRecording?.recordingId, selectedRecording?.accountId, revokeAudioUrl]);

  const filteredRecordings = useMemo(() => {
    const q = toEnglishDigits(searchQuery).trim().toLowerCase();
    return recordings.filter((r) => {
      if (quickFilter === "transcribed" && !r.transcript) return false;
      if (quickFilter === "analyzed" && !r.analysis) return false;
      if (quickFilter === "followup" && !r.analysis?.needsFollowUp) return false;
      if (quickFilter === "intent" && !r.analysis?.hasPurchaseIntent) return false;
      if (q) {
        const hay = [
          r.caller,
          r.callerNormalized,
          r.destination,
          r.queueName,
          r.didNumber,
          r.transcript || "",
          r.analysis?.summary || "",
          ...(r.analysis?.tags || []),
          ...(r.analysis?.vehiclesDiscussed || []),
        ]
          .join(" ")
          .toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [recordings, quickFilter, searchQuery]);

  const patchRecordingLocal = useCallback(
    (recordingId: string, patch: Partial<NavatelRecording>) => {
      setRecordings((prev) =>
        prev.map((r) => (r.recordingId === recordingId ? { ...r, ...patch } : r))
      );
    },
    []
  );

  const handleTranscribe = async () => {
    if (!selectedRecording) return;
    setTranscribing(true);
    setSttProgressRatio(null);
    setSttProgressText(
      engine === "tinyasr"
        ? "در حال آماده‌سازی موتور محلی tinyasr..."
        : "در حال ارسال فایل صوتی به سرور و تبدیل به متن..."
    );

    try {
      if (engine === "tinyasr") {
        let blob = audioBlob;
        if (!blob) {
          blob = await fetchRecordingAudioBlob(selectedRecording.recordingId, selectedRecording.accountId);
          const url = URL.createObjectURL(blob);
          currentBlobUrlRef.current = url;
          setAudioBlob(blob);
          setAudioUrl(url);
        }

        const localRes = await transcribeAudioBlobLocally(blob, languageHint, {
          onStatus: (msg) => setSttProgressText(msg),
          onDownloadProgress: ({ file, ratio }) => {
            setSttProgressRatio(ratio);
            setSttProgressText(`در حال دریافت ${file} (${Math.round(ratio * 100)}%)`);
          },
          onProgress: (ratio) => setSttProgressRatio(ratio),
          onChunk: (text) => setTranscriptDraft(text),
        });

        setTranscriptDraft(localRes.text);
        if (localRes.text.trim()) {
          const saved = await saveTranscriptToDb({
            recordingId: selectedRecording.recordingId,
            accountId: selectedRecording.accountId,
            caller: selectedRecording.caller,
            destination: selectedRecording.destination,
            didNumber: selectedRecording.didNumber,
            queueName: selectedRecording.queueName,
            callType: selectedRecording.callType,
            setupTime: selectedRecording.setupTime,
            durationSec: selectedRecording.durationSec,
            transcript: localRes.text,
            provider: "tinyasr",
            model: `${localRes.model} (${localRes.wasm}, beam=4)`,
            languageHint,
          });
          patchRecordingLocal(selectedRecording.recordingId, {
            transcript: saved.transcript,
            transcriptProvider: saved.provider,
            transcriptModel: saved.model,
            languageHint: saved.languageHint,
            transcribedAt: saved.generatedAt,
          });
          notify("متن مکالمه به‌صورت محلی استخراج و در دیتابیس ذخیره شد.", "success");
        } else {
          notify("گفتار قابل تشخیصی در فایل صوتی یافت نشد.", "error");
        }
      } else {
        const res = await transcribeRecordingServerSide({
          recordingId: selectedRecording.recordingId,
          accountId: selectedRecording.accountId,
          caller: selectedRecording.caller,
          destination: selectedRecording.destination,
          didNumber: selectedRecording.didNumber,
          queueName: selectedRecording.queueName,
          callType: selectedRecording.callType,
          setupTime: selectedRecording.setupTime,
          durationSec: selectedRecording.durationSec,
          provider: engine,
          languageHint,
        });
        setTranscriptDraft(res.transcript);
        patchRecordingLocal(selectedRecording.recordingId, {
          transcript: res.transcript,
          transcriptProvider: res.provider,
          transcriptModel: res.model,
          languageHint: res.languageHint,
          transcribedAt: res.generatedAt,
        });
        notify("متن مکالمه استخراج و در دیتابیس ذخیره شد.", "success");
      }
    } catch (err: any) {
      notify(String(err?.message || "خطا در تبدیل صدا به متن"), "error");
    } finally {
      setTranscribing(false);
      setSttProgressText(null);
      setSttProgressRatio(null);
    }
  };

  const handleSaveDraft = async () => {
    if (!selectedRecording) return;
    if (!transcriptDraft.trim()) {
      notify("متن مکالمه خالی است.", "error");
      return;
    }
    setSavingTranscript(true);
    try {
      const saved = await saveTranscriptToDb({
        recordingId: selectedRecording.recordingId,
        accountId: selectedRecording.accountId,
        caller: selectedRecording.caller,
        destination: selectedRecording.destination,
        didNumber: selectedRecording.didNumber,
        queueName: selectedRecording.queueName,
        callType: selectedRecording.callType,
        setupTime: selectedRecording.setupTime,
        durationSec: selectedRecording.durationSec,
        transcript: transcriptDraft.trim(),
        provider: selectedRecording.transcriptProvider || "manual",
        model: selectedRecording.transcriptModel || "edited",
        languageHint,
      });
      patchRecordingLocal(selectedRecording.recordingId, {
        transcript: saved.transcript,
        transcriptProvider: saved.provider,
        transcriptModel: saved.model,
        transcribedAt: saved.generatedAt,
      });
      notify("متن مکالمه در دیتابیس ذخیره شد.", "success");
    } catch (err: any) {
      notify(String(err?.message || "خطا در ذخیره متن"), "error");
    } finally {
      setSavingTranscript(false);
    }
  };

  const handleAnalyze = async () => {
    if (!selectedRecording) return;
    const text = transcriptDraft.trim();
    if (!text) {
      notify("ابتدا متن مکالمه را استخراج یا وارد کنید.", "error");
      return;
    }
    setAnalyzing(true);
    try {
      const res: CallAnalysisResult = await analyzeRecordingTranscript({
        recordingId: selectedRecording.recordingId,
        accountId: selectedRecording.accountId,
        caller: selectedRecording.caller,
        destination: selectedRecording.destination,
        didNumber: selectedRecording.didNumber,
        queueName: selectedRecording.queueName,
        callType: selectedRecording.callType,
        setupTime: selectedRecording.setupTime,
        durationSec: selectedRecording.durationSec,
        transcript: text,
        language: analysisLang,
      });
      patchRecordingLocal(selectedRecording.recordingId, {
        transcript: text,
        analysis: res,
        analysisModel: res.model || "gemini-helium",
        analyzedAt: res.analyzedAt || new Date().toISOString(),
      });
      notify("تحلیل هوشمند مکالمه با موفقیت در دیتابیس ذخیره شد.", "success");
    } catch (err: any) {
      notify(String(err?.message || "خطا در تحلیل مکالمه"), "error");
    } finally {
      setAnalyzing(false);
    }
  };

  const handleToggleMic = async () => {
    if (micActive && micControllerRef.current) {
      await micControllerRef.current.stop();
      micControllerRef.current = null;
      setMicActive(false);
      setSttProgressText(null);
      return;
    }
    try {
      setSttProgressText("در حال آماده‌سازی دیکته زنده میکروفون (tinyasr)...");
      const baseText = transcriptDraft.trim();
      const ctrl = await startLocalMicDictation(languageHint, {
        onStatus: (m) => setSttProgressText(m),
        onTranscriptUpdate: (liveText) => {
          setTranscriptDraft(baseText ? `${baseText}\n${liveText}` : liveText);
        },
        onError: (err) => {
          notify(err, "error");
          setMicActive(false);
          setSttProgressText(null);
        },
      });
      micControllerRef.current = ctrl;
      setMicActive(true);
    } catch (err: any) {
      notify(String(err?.message || "خطا در راه‌اندازی میکروفون"), "error");
      setMicActive(false);
      setSttProgressText(null);
    }
  };

  const handleDownloadAudio = () => {
    if (!audioUrl || !selectedRecording) return;
    const a = document.createElement("a");
    a.href = audioUrl;
    a.download = `navatel-${selectedRecording.callerNormalized || selectedRecording.recordingId}.mp3`;
    a.click();
  };

  const handleCopySms = async (text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      notify("متن پیامک پیگیری کپی شد.", "success");
    } catch {
      notify("امکان کپی خودکار وجود نداشت.", "error");
    }
  };

  const analysis = selectedRecording?.analysis || null;

  return (
    <div className="space-y-4">
      {/* Toolbar & Filters */}
      <div className="bg-white dark:bg-slate-800 rounded-xl shadow-sm border border-slate-200 dark:border-slate-700 p-4 space-y-3">
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="p-2 rounded-lg bg-sky-50 dark:bg-sky-900/30 text-sky-600 dark:text-sky-400">
              <Headphones className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-lg font-bold text-slate-800 dark:text-slate-100">
                صداهای ضبط‌شده، پیاده‌سازی متن و تحلیل هوشمند مکالمات نواتل
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                پخش امن MP3، تبدیل صدا به متن (محلی در مرورگر بدون API یا سرویس سرور) و ذخیره متن و تحلیل CRM در دیتابیس
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 text-[11px]">
            <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-emerald-50 text-emerald-700 dark:bg-emerald-900/30 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800">
              <Cpu className="w-3.5 h-3.5" />
              موتور محلی tinyasr: آماده
            </span>
            <span
              className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md border ${
                sttStatus?.geminiConfigured
                  ? "bg-sky-50 text-sky-700 border-sky-200 dark:bg-sky-900/30 dark:text-sky-300 dark:border-sky-800"
                  : "bg-slate-100 text-slate-500 border-slate-200 dark:bg-slate-800 dark:text-slate-400 dark:border-slate-700"
              }`}
            >
              <Sparkles className="w-3.5 h-3.5" />
              Gemini: {sttStatus?.geminiConfigured ? "فعال" : "کلید تنظیم نشده"}
            </span>
            <span
              className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md border ${
                sttStatus?.customConfigured && sttStatus?.customUrlValid
                  ? "bg-indigo-50 text-indigo-700 border-indigo-200 dark:bg-indigo-900/30 dark:text-indigo-300 dark:border-indigo-800"
                  : "bg-slate-100 text-slate-500 border-slate-200 dark:bg-slate-800 dark:text-slate-400 dark:border-slate-700"
              }`}
            >
              <Bot className="w-3.5 h-3.5" />
              API سفارشی: {sttStatus?.customConfigured ? "فعال" : "تنظیم نشده"}
            </span>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-5 gap-3 items-end">
          <div>
            <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
              حساب نواتل
            </label>
            <select
              value={selectedAccountId ?? ""}
              onChange={(e) => {
                const nextId = e.target.value ? Number(e.target.value) : null;
                setSelectedAccountId(nextId);
                void loadRecordings(nextId);
              }}
              className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-700 text-slate-800 dark:text-slate-100"
            >
              {accounts.length === 0 && <option value="">حساب فعال پیش‌فرض</option>}
              {accounts.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.label || a.username} {a.didNumber ? `(${a.didNumber})` : ""}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
              از تاریخ و ساعت
            </label>
            <PersianDatePicker
              value={fromDate}
              onChange={setFromDate}
              enableTime
              placeholder="پیش‌فرض: ۷ روز اخیر"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
              تا تاریخ و ساعت
            </label>
            <PersianDatePicker
              value={toDate}
              onChange={setToDate}
              enableTime
              placeholder="تا الان"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
              جستجو در تماس‌ها و متن
            </label>
            <div className="relative">
              <Search className="w-4 h-4 text-slate-400 absolute right-3 top-2.5" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="شماره، صف، خودرو، تگ..."
                className="w-full pr-9 pl-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-700 text-slate-800 dark:text-slate-100"
              />
            </div>
          </div>
          <div>
            <button
              type="button"
              onClick={() => void loadRecordings()}
              disabled={loading}
              className="w-full inline-flex items-center justify-center gap-1.5 px-4 py-2 text-sm font-medium rounded-lg bg-sky-600 text-white hover:bg-sky-700 disabled:opacity-50"
            >
              <RefreshCw className={`w-4 h-4 ${loading ? "animate-spin" : ""}`} />
              <span>دریافت لیست ضبط‌ها</span>
            </button>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 pt-1">
          {(
            [
              { id: "all", label: `همه (${recordings.length})` },
              { id: "transcribed", label: `دارای متن (${recordings.filter((r) => r.transcript).length})` },
              { id: "analyzed", label: `تحلیل‌شده (${recordings.filter((r) => r.analysis).length})` },
              { id: "followup", label: `نیازمند پیگیری (${recordings.filter((r) => r.analysis?.needsFollowUp).length})` },
              { id: "intent", label: `دارای قصد خرید (${recordings.filter((r) => r.analysis?.hasPurchaseIntent).length})` },
            ] as Array<{ id: QuickFilter; label: string }>
          ).map((f) => (
            <button
              key={f.id}
              type="button"
              onClick={() => setQuickFilter(f.id)}
              className={`px-3 py-1 text-xs rounded-lg border transition-colors ${
                quickFilter === f.id
                  ? "bg-sky-600 text-white border-sky-600"
                  : "bg-slate-50 dark:bg-slate-900/50 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:bg-slate-100"
              }`}
            >
              {f.label}
            </button>
          ))}
        </div>
      </div>

      {/* Main Content */}
      {loadError ? (
        <div className="p-4 rounded-xl bg-rose-50 dark:bg-rose-900/20 border border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-300 text-sm flex items-center gap-2">
          <AlertCircle className="w-5 h-5 shrink-0" />
          <span>{loadError}</span>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
          {/* Left/Right List */}
          <div className="lg:col-span-4 bg-white dark:bg-slate-800 rounded-xl shadow-sm border border-slate-200 dark:border-slate-700 overflow-hidden flex flex-col max-h-[760px]">
            <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-700 text-sm font-bold text-slate-700 dark:text-slate-200 flex items-center justify-between">
              <span>مکالمات ضبط‌شده</span>
              <span className="text-xs font-normal text-slate-500">
                {filteredRecordings.length.toLocaleString("fa-IR")} مورد
              </span>
            </div>

            <div className="divide-y divide-slate-100 dark:divide-slate-700/70 overflow-y-auto flex-1">
              {loading ? (
                <div className="p-8 text-center text-sm text-slate-500 flex items-center justify-center gap-2">
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>در حال دریافت از نواتل...</span>
                </div>
              ) : filteredRecordings.length === 0 ? (
                <div className="p-8 text-center text-sm text-slate-500">
                  مکالمه ضبط‌شده‌ای با این فیلتر یافت نشد.
                </div>
              ) : (
                filteredRecordings.map((r) => {
                  const isActive = r.recordingId === selectedId;
                  const isOut = r.callType.toLowerCase().includes("out");
                  return (
                    <button
                      key={r.recordingId}
                      type="button"
                      onClick={() => setSelectedId(r.recordingId)}
                      className={`w-full text-right p-3.5 transition-colors space-y-1.5 ${
                        isActive
                          ? "bg-sky-50 dark:bg-sky-900/30 border-r-4 border-sky-600"
                          : "hover:bg-slate-50 dark:hover:bg-slate-700/40"
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-1.5 font-mono text-sm font-bold text-slate-800 dark:text-slate-100 dir-ltr">
                          {isOut ? (
                            <PhoneOutgoing className="w-3.5 h-3.5 text-indigo-500" />
                          ) : (
                            <PhoneIncoming className="w-3.5 h-3.5 text-emerald-500" />
                          )}
                          <span>{r.callerNormalized || r.caller || "ناشناس"}</span>
                        </div>
                        <span className="inline-flex items-center gap-1 text-[11px] text-slate-500 font-mono">
                          <Clock className="w-3 h-3" />
                          {formatDuration(r.durationSec)}
                        </span>
                      </div>
                      <div className="flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400">
                        <span className="truncate">{r.queueName || r.destination || "—"}</span>
                        <span className="dir-ltr font-mono">{r.setupTime}</span>
                      </div>
                      <div className="flex flex-wrap items-center gap-1.5">
                        {r.transcript && (
                          <span className="inline-flex items-center gap-1 text-[10px] px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-700 dark:bg-emerald-900/40 dark:text-emerald-300">
                            <FileText className="w-3 h-3" />
                            متن
                          </span>
                        )}
                        {r.analysis && (
                          <span className="inline-flex items-center gap-1 text-[10px] px-1.5 py-0.5 rounded bg-sky-100 text-sky-700 dark:bg-sky-900/40 dark:text-sky-300">
                            <Sparkles className="w-3 h-3" />
                            تحلیل
                          </span>
                        )}
                        {r.analysis?.needsFollowUp && (
                          <span className="text-[10px] px-1.5 py-0.5 rounded bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-300">
                            پیگیری
                          </span>
                        )}
                        {r.analysis?.hasPurchaseIntent && (
                          <span className="text-[10px] px-1.5 py-0.5 rounded bg-rose-100 text-rose-700 dark:bg-rose-900/40 dark:text-rose-300">
                            قصد خرید
                          </span>
                        )}
                      </div>
                    </button>
                  );
                })
              )}
            </div>
          </div>

          {/* Detail Studio */}
          <div className="lg:col-span-8 space-y-4">
            {!selectedRecording ? (
              <div className="bg-white dark:bg-slate-800 rounded-xl shadow-sm border border-slate-200 dark:border-slate-700 p-12 text-center text-slate-500">
                برای پخش صدا، استخراج متن و تحلیل هوش مصنوعی، یکی از مکالمات را انتخاب کنید.
              </div>
            ) : (
              <>
                {/* Audio Player Card */}
                <div className="bg-white dark:bg-slate-800 rounded-xl shadow-sm border border-slate-200 dark:border-slate-700 p-4 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="font-mono font-bold text-base text-slate-800 dark:text-slate-100 dir-ltr">
                          {selectedRecording.callerNormalized || selectedRecording.caller}
                        </span>
                        <span className="text-xs text-slate-400">←</span>
                        <span className="text-sm text-slate-600 dark:text-slate-300">
                          {selectedRecording.queueName || selectedRecording.destination || "نامشخص"}
                        </span>
                      </div>
                      <div className="text-xs text-slate-500 mt-0.5 flex flex-wrap gap-3">
                        <span>زمان: <span className="dir-ltr inline-block font-mono">{selectedRecording.setupTime}</span></span>
                        <span>مدت: {formatDuration(selectedRecording.durationSec)}</span>
                        <span>DID: <span className="dir-ltr inline-block font-mono">{selectedRecording.didNumber || "—"}</span></span>
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={handleDownloadAudio}
                      disabled={!audioUrl}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs rounded-lg border border-slate-300 dark:border-slate-600 hover:bg-slate-100 dark:hover:bg-slate-700 disabled:opacity-50"
                    >
                      <Download className="w-3.5 h-3.5" />
                      <span>دانلود MP3</span>
                    </button>
                  </div>

                  {audioLoading ? (
                    <div className="py-3 text-sm text-slate-500 flex items-center gap-2">
                      <Loader2 className="w-4 h-4 animate-spin" />
                      <span>در حال دریافت امن فایل صوتی...</span>
                    </div>
                  ) : audioError ? (
                    <div className="p-3 rounded-lg bg-rose-50 dark:bg-rose-900/20 text-rose-700 dark:text-rose-300 text-xs flex items-center gap-2">
                      <AlertCircle className="w-4 h-4 shrink-0" />
                      <span>{audioError}</span>
                    </div>
                  ) : audioUrl ? (
                    <audio controls src={audioUrl} className="w-full h-10" />
                  ) : null}
                </div>

                {/* Transcription Studio Card */}
                <div className="bg-white dark:bg-slate-800 rounded-xl shadow-sm border border-slate-200 dark:border-slate-700 p-4 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h3 className="font-bold text-slate-800 dark:text-slate-100 flex items-center gap-2">
                      <AudioLines className="w-4 h-4 text-sky-600" />
                      <span>متن مکالمه (Speech-to-Text)</span>
                    </h3>
                    {selectedRecording.transcribedAt && (
                      <span className="text-[11px] text-slate-500">
                        منبع: {selectedRecording.transcriptProvider} | مدل: {selectedRecording.transcriptModel}
                      </span>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <select
                      value={engine}
                      onChange={(e) => setEngine(e.target.value as EngineChoice)}
                      className="px-3 py-1.5 text-xs rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-700 text-slate-800 dark:text-slate-100"
                    >
                      <option value="tinyasr">محلی در مرورگر (tinyasr · بدون نیاز به API)</option>
                      <option value="gemini" disabled={!sttStatus?.geminiConfigured}>
                        Gemini 3.5 Transcribe {!sttStatus?.geminiConfigured ? "(کلید سرور تنظیم نشده)" : ""}
                      </option>
                      <option value="custom" disabled={!sttStatus?.customConfigured || !sttStatus?.customUrlValid}>
                        API سفارشی ({sttStatus?.customModel || "microsoft/mai-transcribe-2.5"}) {!sttStatus?.customConfigured ? "(تنظیم نشده)" : ""}
                      </option>
                    </select>

                    <select
                      value={languageHint}
                      onChange={(e) => setLanguageHint(e.target.value as "auto" | "fa" | "en")}
                      className="px-3 py-1.5 text-xs rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-700 text-slate-800 dark:text-slate-100"
                    >
                      <option value="fa">زبان: فارسی</option>
                      <option value="auto">تشخیص خودکار زبان</option>
                      <option value="en">زبان: انگلیسی</option>
                    </select>

                    <button
                      type="button"
                      onClick={handleTranscribe}
                      disabled={transcribing || audioLoading}
                      className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium rounded-lg bg-sky-600 text-white hover:bg-sky-700 disabled:opacity-50"
                    >
                      {transcribing ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <AudioLines className="w-3.5 h-3.5" />}
                      <span>{transcribing ? "در حال تبدیل..." : "تبدیل صدا به متن"}</span>
                    </button>

                    <button
                      type="button"
                      onClick={handleToggleMic}
                      className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs rounded-lg border ${
                        micActive
                          ? "bg-rose-600 text-white border-rose-600"
                          : "border-slate-300 dark:border-slate-600 hover:bg-slate-100 dark:hover:bg-slate-700"
                      }`}
                    >
                      {micActive ? <MicOff className="w-3.5 h-3.5" /> : <Mic className="w-3.5 h-3.5" />}
                      <span>{micActive ? "توقف دیکته زنده" : "دیکته زنده محلی"}</span>
                    </button>
                  </div>

                  {(sttProgressText || sttProgressRatio !== null) && (
                    <div className="p-2.5 rounded-lg bg-sky-50 dark:bg-sky-900/20 border border-sky-200 dark:border-sky-800 space-y-1.5">
                      <div className="flex items-center justify-between text-xs text-sky-800 dark:text-sky-200">
                        <span>{sttProgressText}</span>
                        {sttProgressRatio !== null && <span>{Math.round(sttProgressRatio * 100)}%</span>}
                      </div>
                      {sttProgressRatio !== null && (
                        <div className="w-full h-1.5 bg-sky-200 dark:bg-sky-950 rounded-full overflow-hidden">
                          <div
                            className="h-full bg-sky-600 transition-all duration-200"
                            style={{ width: `${Math.min(100, Math.round(sttProgressRatio * 100))}%` }}
                          />
                        </div>
                      )}
                    </div>
                  )}

                  <textarea
                    rows={6}
                    dir="rtl"
                    value={transcriptDraft}
                    onChange={(e) => setTranscriptDraft(e.target.value)}
                    placeholder="متن پیاده‌سازی‌شده مکالمه اینجا نمایش داده می‌شود و قابل ویرایش و ذخیره در دیتابیس است..."
                    className="w-full p-3 text-sm leading-7 rounded-lg border border-slate-300 dark:border-slate-600 bg-slate-50 dark:bg-slate-900/50 text-slate-800 dark:text-slate-100 focus:ring-2 focus:ring-sky-500 outline-none"
                  />

                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <button
                      type="button"
                      onClick={handleSaveDraft}
                      disabled={savingTranscript || !transcriptDraft.trim()}
                      className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium rounded-lg bg-emerald-600 text-white hover:bg-emerald-700 disabled:opacity-50"
                    >
                      <Save className="w-3.5 h-3.5" />
                      <span>{savingTranscript ? "در حال ذخیره..." : "ذخیره متن در دیتابیس"}</span>
                    </button>

                    <div className="flex items-center gap-2">
                      <select
                        value={analysisLang}
                        onChange={(e) => setAnalysisLang(e.target.value as "fa" | "en")}
                        className="px-2.5 py-1.5 text-xs rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-700 text-slate-800 dark:text-slate-100"
                      >
                        <option value="fa">خروجی تحلیل: فارسی</option>
                        <option value="en">خروجی تحلیل: انگلیسی</option>
                      </select>
                      <button
                        type="button"
                        onClick={handleAnalyze}
                        disabled={analyzing || !transcriptDraft.trim()}
                        className="inline-flex items-center gap-1.5 px-4 py-1.5 text-xs font-medium rounded-lg bg-indigo-600 text-white hover:bg-indigo-700 disabled:opacity-50"
                      >
                        {analyzing ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Sparkles className="w-3.5 h-3.5" />}
                        <span>{analyzing ? "در حال تحلیل..." : "تحلیل هوشمند مکالمه"}</span>
                      </button>
                    </div>
                  </div>
                </div>

                {/* Analysis Results */}
                {analysis && (
                  <div className="bg-white dark:bg-slate-800 rounded-xl shadow-sm border border-slate-200 dark:border-slate-700 p-4 space-y-4">
                    <div className="flex flex-wrap items-center justify-between gap-2 border-b pb-3 dark:border-slate-700">
                      <h3 className="font-bold text-slate-800 dark:text-slate-100 flex items-center gap-2">
                        <Sparkles className="w-4 h-4 text-indigo-600" />
                        <span>نتیجه تحلیل هوشمند مکالمه (ذخیره‌شده در دیتابیس)</span>
                      </h3>
                      <div className="flex flex-wrap items-center gap-2">
                        {toneLabelMap[analysis.toneRating] && (
                          <span className={`text-xs px-2.5 py-0.5 rounded font-medium ${toneLabelMap[analysis.toneRating].cls}`}>
                            لحن: {toneLabelMap[analysis.toneRating].label}
                          </span>
                        )}
                        {intentLabelMap[analysis.purchaseIntentLevel] && (
                          <span className={`inline-flex items-center gap-1 text-xs px-2.5 py-0.5 rounded font-medium ${intentLabelMap[analysis.purchaseIntentLevel].cls}`}>
                            <Flame className="w-3 h-3" />
                            قصد خرید: {intentLabelMap[analysis.purchaseIntentLevel].label}
                          </span>
                        )}
                      </div>
                    </div>

                    <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-sm">
                      <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-900/50 border border-slate-200 dark:border-slate-700 md:col-span-2">
                        <div className="text-xs font-semibold text-slate-500 mb-1">خلاصه مکالمه</div>
                        <p className="text-slate-800 dark:text-slate-100 leading-6">{analysis.summary}</p>
                      </div>

                      <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-900/50 border border-slate-200 dark:border-slate-700">
                        <div className="text-xs font-semibold text-slate-500 mb-1">درخواست اصلی مشتری</div>
                        <p className="text-slate-800 dark:text-slate-100">{analysis.customerRequest || "—"}</p>
                      </div>

                      <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-900/50 border border-slate-200 dark:border-slate-700 space-y-1">
                        <div className="text-xs font-semibold text-slate-500 flex items-center gap-1">
                          <User className="w-3.5 h-3.5" />
                          <span>افراد شناسایی‌شده</span>
                        </div>
                        <div className="text-xs text-slate-700 dark:text-slate-200">
                          کارشناس: <strong>{analysis.agentName || "ذکر نشده"}</strong> | مشتری: <strong>{analysis.customerName || "ذکر نشده"}</strong>
                        </div>
                        <div className="text-xs text-slate-600 dark:text-slate-300">
                          توضیح لحن: {analysis.responseTone || "—"}
                        </div>
                      </div>

                      {analysis.needsFollowUp && (
                        <div className="p-3 rounded-lg bg-amber-50 dark:bg-amber-900/20 border border-amber-200 dark:border-amber-800">
                          <div className="text-xs font-bold text-amber-800 dark:text-amber-300 flex items-center gap-1 mb-1">
                            <CheckCircle2 className="w-3.5 h-3.5" />
                            <span>نیازمند پیگیری</span>
                          </div>
                          <p className="text-xs text-amber-900 dark:text-amber-200">{analysis.followUpReason || "نیاز به تماس مجدد با مشتری"}</p>
                        </div>
                      )}

                      {analysis.hasPurchaseIntent && (
                        <div className="p-3 rounded-lg bg-emerald-50 dark:bg-emerald-900/20 border border-emerald-200 dark:border-emerald-800">
                          <div className="text-xs font-bold text-emerald-800 dark:text-emerald-300 flex items-center gap-1 mb-1">
                            <Flame className="w-3.5 h-3.5" />
                            <span>جزئیات قصد خرید</span>
                          </div>
                          <p className="text-xs text-emerald-900 dark:text-emerald-200">{analysis.purchaseIntentNote || "—"}</p>
                        </div>
                      )}

                      {analysis.hasAfterSalesMention && (
                        <div className="p-3 rounded-lg bg-sky-50 dark:bg-sky-900/20 border border-sky-200 dark:border-sky-800">
                          <div className="text-xs font-bold text-sky-800 dark:text-sky-300 flex items-center gap-1 mb-1">
                            <Wrench className="w-3.5 h-3.5" />
                            <span>اشاره به خدمات پس از فروش</span>
                          </div>
                          <p className="text-xs text-sky-900 dark:text-sky-200">{analysis.afterSalesDetails || "—"}</p>
                        </div>
                      )}

                      {analysis.isAwaitingDelivery && (
                        <div className="p-3 rounded-lg bg-indigo-50 dark:bg-indigo-900/20 border border-indigo-200 dark:border-indigo-800">
                          <div className="text-xs font-bold text-indigo-800 dark:text-indigo-300 flex items-center gap-1 mb-1">
                            <Truck className="w-3.5 h-3.5" />
                            <span>در انتظار تحویل خودرو</span>
                          </div>
                          <p className="text-xs text-indigo-900 dark:text-indigo-200">{analysis.deliveryStatusDetails || "—"}</p>
                        </div>
                      )}

                      {analysis.vehiclesDiscussed.length > 0 && (
                        <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-900/50 border border-slate-200 dark:border-slate-700">
                          <div className="text-xs font-semibold text-slate-500 flex items-center gap-1 mb-1.5">
                            <Car className="w-3.5 h-3.5" />
                            <span>خودروهای مطرح‌شده</span>
                          </div>
                          <div className="flex flex-wrap gap-1.5">
                            {analysis.vehiclesDiscussed.map((v, i) => (
                              <span key={i} className="text-xs px-2 py-0.5 rounded bg-slate-200 dark:bg-slate-700 text-slate-800 dark:text-slate-100">
                                {v}
                              </span>
                            ))}
                          </div>
                        </div>
                      )}

                      {analysis.locationsMentioned.length > 0 && (
                        <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-900/50 border border-slate-200 dark:border-slate-700">
                          <div className="text-xs font-semibold text-slate-500 flex items-center gap-1 mb-1.5">
                            <MapPin className="w-3.5 h-3.5" />
                            <span>مکان‌های اشاره‌شده</span>
                          </div>
                          <div className="flex flex-wrap gap-1.5">
                            {analysis.locationsMentioned.map((l, i) => (
                              <span key={i} className="text-xs px-2 py-0.5 rounded bg-slate-200 dark:bg-slate-700 text-slate-800 dark:text-slate-100">
                                {l}
                              </span>
                            ))}
                          </div>
                        </div>
                      )}

                      {analysis.followUpSms && (
                        <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-900/50 border border-slate-200 dark:border-slate-700 md:col-span-2">
                          <div className="flex items-center justify-between mb-1">
                            <span className="text-xs font-semibold text-slate-500 flex items-center gap-1">
                              <MessageSquareText className="w-3.5 h-3.5" />
                              <span>پیش‌نویس پیامک پیگیری</span>
                            </span>
                            <button
                              type="button"
                              onClick={() => handleCopySms(analysis.followUpSms)}
                              className="inline-flex items-center gap-1 text-[11px] text-sky-600 hover:underline"
                            >
                              <Copy className="w-3 h-3" />
                              کپی متن
                            </button>
                          </div>
                          <p className="text-xs leading-6 text-slate-800 dark:text-slate-100">{analysis.followUpSms}</p>
                        </div>
                      )}

                      <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-900/50 border border-slate-200 dark:border-slate-700 md:col-span-2 flex flex-wrap items-center justify-between gap-2">
                        <div className="text-xs text-slate-600 dark:text-slate-300">
                          <strong>موضوع پیشنهادی نظرسنجی:</strong> {analysis.surveyTopic || "—"}
                        </div>
                        {analysis.tags.length > 0 && (
                          <div className="flex flex-wrap items-center gap-1.5">
                            <Tag className="w-3.5 h-3.5 text-slate-400" />
                            {analysis.tags.map((tag, i) => (
                              <span key={i} className="text-[11px] px-2 py-0.5 rounded bg-indigo-50 dark:bg-indigo-900/30 text-indigo-700 dark:text-indigo-300">
                                {tag}
                              </span>
                            ))}
                          </div>
                        )}
                      </div>
                    </div>
                  </div>
                )}
              </>
            )}
          </div>
        </div>
      )}
    </div>
  );
};

export default NavatelRecordingsPanel;
