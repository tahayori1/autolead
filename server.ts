import express from "express";
import path from "path";
import fs from "fs";
import os from "os";

const DEFAULT_API_BASE_URL =
  "https://api.hoseinikhodro.com/webhook/54f76090-189b-47d7-964e-f871c4d6513b/api/v1";
const DEFAULT_AI_CHAT_WEBHOOK_URL =
  "https://api.hoseinikhodro.com/webhook/chatbot-customer";

interface ServerCallLog {
  id: string;
  userId?: number;
  customerName: string;
  customerNumber: string;
  callType: "INBOUND" | "OUTBOUND";
  callStatus: "SUCCESSFUL" | "MISSED" | "NO_ANSWER" | "BUSY" | "REJECTED";
  duration: number;
  agentName: string;
  followUpPhone?: string;
  notes: string;
  timestamp: string;
}

interface ServerSalaryAdvanceRequest {
  id: number;
  requesterName: string;
  amount: number;
  targetDate: string;
  reason: string;
  status: "PENDING" | "APPROVED" | "REJECTED";
  createdAt: string;
  notes?: string;
}

interface ServerLeaveRequest {
  id: number;
  requesterName: string;
  type: "HOURLY" | "DAILY";
  startDate: string;
  endDate?: string;
  hours?: number;
  reason: string;
  status: "PENDING" | "APPROVED" | "REJECTED";
  createdAt: string;
}

interface ServerPasswordResetRequest {
  id: string;
  username: string;
  fullName?: string;
  contactInfo?: string;
  reason?: string;
  status: "PENDING" | "RESOLVED" | "REJECTED";
  requestedAt: string;
  resolvedAt?: string;
  resolvedBy?: string;
  adminNote?: string;
  trackingCode: string;
}

interface PersistedState {
  callLogs: ServerCallLog[];
  salaryAdvances: ServerSalaryAdvanceRequest[];
  leaveRequests: ServerLeaveRequest[];
  passwordResetRequests: ServerPasswordResetRequest[];
}

const DEFAULT_SALARY_ADVANCES: ServerSalaryAdvanceRequest[] = [
  {
    id: 1,
    requesterName: "امیررضا محمودی",
    amount: 8000000,
    targetDate: "2026-07-20",
    reason: "پرداخت قسط بیمه بدنه خودرو شخصی و هزینه‌های درمانی خانواده",
    status: "PENDING",
    createdAt: "1405/03/25",
  },
  {
    id: 2,
    requesterName: "مریم اکبری",
    amount: 5000000,
    targetDate: "2026-07-18",
    reason: "پیش‌پرداخت اجاره‌بهای منزل مسکونی و تمدید قرارداد سالانه",
    status: "APPROVED",
    createdAt: "1405/03/20",
    notes: "مورد تایید است. از محل منابع تنخواه‌گردان دفتر مرکزی پرداخت شود.",
  },
  {
    id: 3,
    requesterName: "سید رضا علوی",
    amount: 12000000,
    targetDate: "2026-07-16",
    reason: "خرید قطعات سخت‌افزاری کامپیوتر شخصی مورد استفاده در پروژه‌های شرکت",
    status: "REJECTED",
    createdAt: "1405/03/18",
    notes: "با عرض معذرت، به دلیل نداشتن سقف کارکرد ماهیانه کافی در این دوره امکان پذیر نیست.",
  },
  {
    id: 4,
    requesterName: "محمد رضایی",
    amount: 6000000,
    targetDate: "2026-07-14",
    reason: "هزینه‌های ثبت‌نام فرزند در کلاس‌های تابستانی و تهیه تجهیزات ورزشی",
    status: "APPROVED",
    createdAt: "1405/03/15",
    notes: "توسط مدیریت عامل تایید شد.",
  },
];

const DEFAULT_LEAVE_REQUESTS: ServerLeaveRequest[] = [
  {
    id: 1,
    requesterName: "امیررضا محمودی",
    type: "DAILY",
    startDate: "2026-07-15",
    endDate: "2026-07-17",
    reason: "شرکت در مراسم سالگرد فوت پدربزرگ و سفر به شهرستان",
    status: "PENDING",
    createdAt: "1405/04/10",
  },
  {
    id: 2,
    requesterName: "مریم اکبری",
    type: "HOURLY",
    startDate: "2026-07-11",
    hours: 3,
    reason: "مراجعه به پزشک متخصص جهت پیگیری آزمایشات درمانی",
    status: "APPROVED",
    createdAt: "1405/04/05",
  },
  {
    id: 3,
    requesterName: "سید رضا علوی",
    type: "DAILY",
    startDate: "2026-07-01",
    endDate: "2026-07-02",
    reason: "امور اداری ثبت سند ملک مسکونی و حضور در دفترخانه",
    status: "REJECTED",
    createdAt: "1405/03/28",
  },
];

const getLanAddresses = (port: number): string[] => {
  const urls: string[] = [];
  const nets = os.networkInterfaces();
  for (const name of Object.keys(nets)) {
    for (const net of nets[name] || []) {
      if (net.family === "IPv4" && !net.internal) {
        urls.push(`http://${net.address}:${port}`);
      }
    }
  }
  return urls;
};

const stripTrailingSlash = (url: string): string =>
  String(url || "").trim().replace(/\/+$/, "");

async function startServer() {
  const app = express();
  const isProd =
    process.env.NODE_ENV === "production" ||
    process.argv.includes("--production");
  const PORT = Number(process.env.PORT) || 3000;
  const HOST = process.env.HOST || "0.0.0.0";

  const apiBaseUrl = stripTrailingSlash(
    process.env.API_BASE_URL || DEFAULT_API_BASE_URL
  );
  const aiChatWebhookUrl = stripTrailingSlash(
    process.env.AI_CHAT_WEBHOOK_URL || DEFAULT_AI_CHAT_WEBHOOK_URL
  );
  const enableProxy =
    String(process.env.ENABLE_API_PROXY || "").toLowerCase() === "true";
  const intranetMode =
    String(process.env.INTRANET_MODE || "").toLowerCase() === "true";

  // Persistent JSON file storage for standalone intranet runs
  const dataDir = path.resolve(process.env.DATA_DIR || path.join(process.cwd(), "data"));
  const stateFilePath = path.join(dataDir, "intranet-state.json");

  const loadPersistedState = (): PersistedState => {
    try {
      if (fs.existsSync(stateFilePath)) {
        const raw = fs.readFileSync(stateFilePath, "utf-8");
        const parsed = JSON.parse(raw);
        return {
          callLogs: Array.isArray(parsed.callLogs) ? parsed.callLogs : [],
          salaryAdvances: Array.isArray(parsed.salaryAdvances)
            ? parsed.salaryAdvances
            : DEFAULT_SALARY_ADVANCES,
          leaveRequests: Array.isArray(parsed.leaveRequests)
            ? parsed.leaveRequests
            : DEFAULT_LEAVE_REQUESTS,
          passwordResetRequests: Array.isArray(parsed.passwordResetRequests)
            ? parsed.passwordResetRequests
            : [],
        };
      }
    } catch (e) {
      console.warn("Could not read persisted intranet state, using defaults:", e);
    }
    return {
      callLogs: [],
      salaryAdvances: [...DEFAULT_SALARY_ADVANCES],
      leaveRequests: [...DEFAULT_LEAVE_REQUESTS],
      passwordResetRequests: [],
    };
  };

  let saveTimer: ReturnType<typeof setTimeout> | null = null;
  const flushStateNow = () => {
    try {
      if (!fs.existsSync(dataDir)) {
        fs.mkdirSync(dataDir, { recursive: true });
      }
      const payload: PersistedState = {
        callLogs: inMemoryCallLogs,
        salaryAdvances: inMemorySalaryAdvances,
        leaveRequests: inMemoryLeaveRequests,
        passwordResetRequests: inMemoryPasswordResetRequests,
      };
      fs.writeFileSync(stateFilePath, JSON.stringify(payload, null, 2), "utf-8");
    } catch (e) {
      console.warn("Could not persist intranet state:", e);
    }
  };

  const schedulePersist = () => {
    if (saveTimer) clearTimeout(saveTimer);
    saveTimer = setTimeout(flushStateNow, 300);
  };

  const initialState = loadPersistedState();
  let inMemoryCallLogs: ServerCallLog[] = initialState.callLogs;
  let inMemorySalaryAdvances: ServerSalaryAdvanceRequest[] = initialState.salaryAdvances;
  let inMemoryLeaveRequests: ServerLeaveRequest[] = initialState.leaveRequests;
  let inMemoryPasswordResetRequests: ServerPasswordResetRequest[] =
    initialState.passwordResetRequests;

  // Allow generous JSON payloads for document/excel imports in LAN mode
  app.use(express.json({ limit: "25mb" }));

  // Intranet-friendly CORS headers for multi-port / multi-hostname LAN setups
  app.use((req, res, next) => {
    res.setHeader("Access-Control-Allow-Origin", req.headers.origin || "*");
    res.setHeader("Access-Control-Allow-Methods", "GET,POST,PUT,PATCH,DELETE,OPTIONS");
    res.setHeader(
      "Access-Control-Allow-Headers",
      "Content-Type, Authorization, Accept, X-Requested-With"
    );
    if (req.method === "OPTIONS") {
      return res.sendStatus(204);
    }
    next();
  });

  // Dynamic Runtime Config (so the exact same dist/ works on any intranet without rebuild)
  const runtimeConfigPayload = () => ({
    apiBaseUrl,
    aiChatWebhookUrl,
    useServerProxy: enableProxy,
    intranetMode,
    instanceName: process.env.INSTANCE_NAME || "AutoLead",
  });

  app.get("/runtime-config.js", (_req, res) => {
    res.setHeader("Content-Type", "application/javascript; charset=utf-8");
    res.setHeader("Cache-Control", "no-store");
    res.send(`window.__AUTOLEAD_CONFIG__ = ${JSON.stringify(runtimeConfigPayload())};\n`);
  });

  app.get("/api/runtime-config", (_req, res) => {
    res.json(runtimeConfigPayload());
  });

  // Health check for Docker / systemd / LAN monitoring
  app.get("/api/health", (_req, res) => {
    res.json({
      status: "ok",
      mode: isProd ? "production" : "development",
      intranetMode,
      proxyEnabled: enableProxy,
      apiBaseUrl,
      uptimeSeconds: Math.round(process.uptime()),
      timestamp: new Date().toISOString(),
    });
  });

  // Built-in Reverse Proxy for Intranet Workstations (solves CORS & isolates client machines)
  const forwardToUpstream = async (targetUrl: string, req: express.Request, res: express.Response) => {
    try {
      const headers: Record<string, string> = {};
      if (req.headers.authorization) headers["Authorization"] = String(req.headers.authorization);
      if (req.headers.accept) headers["Accept"] = String(req.headers.accept);
      if (req.headers["content-type"]) headers["Content-Type"] = String(req.headers["content-type"]);

      const hasBody = !["GET", "HEAD"].includes(req.method.toUpperCase());
      const contentType = String(req.headers["content-type"] || "");
      let body: any = undefined;
      if (hasBody) {
        if (contentType.includes("application/json")) {
          body = JSON.stringify(req.body ?? {});
        } else if (Buffer.isBuffer(req.body) || typeof req.body === "string") {
          body = req.body;
        }
      }

      const upstreamResp = await fetch(targetUrl, {
        method: req.method,
        headers,
        body,
      });

      res.status(upstreamResp.status);
      const respType = upstreamResp.headers.get("content-type");
      if (respType) res.setHeader("Content-Type", respType);
      const buffer = Buffer.from(await upstreamResp.arrayBuffer());
      res.send(buffer);
    } catch (err: any) {
      console.error("Proxy error:", targetUrl, err?.message || err);
      res.status(502).json({
        error: "خطا در ارتباط سرور داخلی با سرور API مقصد",
        details: err?.message || String(err),
      });
    }
  };

  app.use("/api/proxy", (req, res) => {
    const suffix = req.originalUrl.replace(/^\/api\/proxy/, "");
    const targetUrl = `${apiBaseUrl}${suffix}`;
    forwardToUpstream(targetUrl, req, res);
  });

  app.use("/api/proxy-ai-chat", (req, res) => {
    forwardToUpstream(aiChatWebhookUrl, req, res);
  });

  // Live Bama Car Review Scraper Proxy (SSRF-safe: strictly restricted to https://bama.ir/car-reviews/...)
  app.get("/api/bama/refresh-review", async (req, res) => {
    try {
      const rawUrl = String(req.query.url || "").trim();
      let parsed: URL;
      try {
        parsed = new URL(rawUrl);
      } catch {
        return res.status(400).json({ error: "آدرس باما نامعتبر است." });
      }
      if (
        parsed.protocol !== "https:" ||
        (parsed.hostname !== "bama.ir" && parsed.hostname !== "www.bama.ir") ||
        !parsed.pathname.startsWith("/car-reviews/")
      ) {
        return res.status(400).json({ error: "فقط آدرس‌های معتبر بخش بررسی خودروی باما مجاز هستند." });
      }

      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 15000);
      const upstream = await fetch(parsed.toString(), {
        headers: {
          "User-Agent":
            "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36",
          "Accept-Language": "fa-IR,fa;q=0.9,en;q=0.8",
        },
        signal: controller.signal,
      });
      clearTimeout(timeout);

      if (!upstream.ok) {
        return res.status(upstream.status).json({
          error: `باما پاسخ ناموفق برگرداند (HTTP ${upstream.status}).`,
        });
      }

      const html = await upstream.text();
      const nuxtMatch = html.match(/<script>window\.__NUXT__=(.*?);?\s*<\/script>/s);
      if (!nuxtMatch?.[1]) {
        return res.status(502).json({ error: "ساختار صفحه باما تغییر کرده و قابل خواندن نبود." });
      }

      const vm = await import("node:vm");
      const nuxt = vm.runInNewContext(nuxtMatch[1], Object.create(null), { timeout: 1000 });
      const rm = nuxt?.state?.Reviews?.ReviewsModel;
      const md = rm?.modelDetailData;
      if (!md) {
        return res.status(502).json({ error: "اطلاعات بررسی خودرو در صفحه باما یافت نشد." });
      }

      const techSections = new Set([
        "وضعیت در بازار ایران",
        "مشخصات فنی",
        "عملکرد فنی",
        "ابعاد و اندازه ها",
      ]);
      const specs: string[] = [];
      const features: string[] = [];
      for (const sec of rm.specsData || []) {
        const isTech = techSections.has(String(sec?.title || "").trim());
        for (const item of sec?.items || []) {
          const key = String(item?.key || "").trim();
          const val = String(item?.value ?? "").trim();
          if (!key || !val || val === "null" || val === "undefined" || val === "-") continue;
          if (isTech) {
            if (item.type === "Boolean") {
              if (val === "true") specs.push(key);
            } else {
              specs.push(`${key}: ${val}`);
            }
          } else {
            if (item.type === "Boolean") {
              if (val === "true") features.push(key);
            } else if (val !== "false" && val !== "ندارد" && val !== "0") {
              features.push(`${key}: ${val}`);
            }
          }
        }
      }

      const sanitize = (s: unknown) =>
        String(s || "").replace(/\r\n/g, "\n").replace(/\s+/g, " ").trim();
      const cleanImg = (u: unknown) => {
        const s = String(u || "").trim();
        return /^https:\/\//i.test(s) ? s.split("?")[0] : "";
      };

      const images = Array.from(
        new Set(
          (Array.isArray(md.images) ? md.images : [])
            .map((im: any) => cleanImg(im?.image_url_desktop || im?.image_url_mobile))
            .filter(Boolean)
        )
      ).slice(0, 10);

      const rawComments = nuxt?.state?.Comments?.NwsComments?.comments || [];
      const userReviews = (Array.isArray(rawComments) ? rawComments : [])
        .filter((c: any) => c && sanitize(c.comment_body).length >= 12)
        .slice(0, 6)
        .map((c: any) => ({
          id: Number(c.comment_id || 0),
          author: sanitize(c.user_name) || "کاربر باما",
          date: sanitize(c.comment_date_string),
          comment: sanitize(c.comment_body).slice(0, 500),
          likes: Number(c.total_likes || 0),
          dislikes: Number(c.total_dis_likes || 0),
          repliesCount: Array.isArray(c.replies) ? c.replies.length : 0,
        }));

      const stats = md.stats || {};
      const brandFa = sanitize(md.brand_name_fa);
      const modelFa = sanitize(md.model_name_fa);
      const trimFa = sanitize(md.trim_name_fa);
      const fullName = sanitize(
        [
          md.vehicle_full_name || `${brandFa} ${modelFa}`,
          trimFa && !String(md.vehicle_full_name || "").includes(trimFa) ? trimFa : "",
        ]
          .filter(Boolean)
          .join(" ")
      );

      res.json({
        researchId: Number(md.research_id || 0),
        brandName: String(md.brand_name || ""),
        modelName: String(md.model_name || ""),
        brandFa,
        modelFa,
        trimFa,
        fullName,
        yearRange:
          md.year && md.to_year ? `${md.year} تا ${md.to_year}` : md.year ? String(md.year) : "",
        reviewUrl: parsed.toString(),
        priceUrl: md.price_url ? `https://bama.ir${md.price_url}` : "",
        description: sanitize(md.description).slice(0, 650),
        rating: Number(stats.rating || 0),
        finalScore: Number(stats.final_score || 0),
        scores: {
          afterSales: Number(stats.after_sales_percent || 0),
          bodyDesign: Number(stats.body_design_percent || 0),
          efficiency: Number(stats.efficiency_percent || 0),
          capabilities: Number(stats.capabilities_percent || 0),
          interiorDesign: Number(stats.interior_design_percent || 0),
        },
        pros: Array.isArray(stats.pros_list) ? stats.pros_list.map(sanitize).filter(Boolean) : [],
        cons: Array.isArray(stats.cons_list) ? stats.cons_list.map(sanitize).filter(Boolean) : [],
        images,
        technical_specs: Array.from(new Set(specs)).join("\n"),
        comfort_features: Array.from(new Set(features)).join("\n"),
        videos: Array.isArray(md.videos)
          ? md.videos
              .map((v: any) => ({
                title: sanitize(v?.title || v?.name || "ویدئوی بررسی"),
                url: String(v?.url || v?.link || "").trim(),
              }))
              .filter((v: any) => /^https?:\/\//i.test(v.url))
          : [],
        commentsCount: Number(md.comments_count || userReviews.length),
        userReviews,
      });
    } catch (err: any) {
      console.error("Bama live refresh error:", err?.message || err);
      res.status(502).json({
        error: "خطا در ارتباط زنده با باما. از نسخه همگام‌سازی‌شده محلی استفاده کنید.",
      });
    }
  });

  // Live Multi-Source Iranian Car Price Aggregator
  // Supports: all | khodro45 | hamrah | iranjib | karnameh | carir | z4car | pedal | bama
  app.get("/api/prices/sync-sources", async (req, res) => {
    const requested = String(req.query.source || "all").toLowerCase().trim();
    const UA =
      "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36";

    const faToEn = (s: string) =>
      String(s || "")
        .replace(/[۰-۹]/g, (d) => String("۰۱۲۳۴۵۶۷۸۹".indexOf(d)))
        .replace(/[٠-٩]/g, (d) => String("٠١٢٣٤٥٦٧٨٩".indexOf(d)))
        .replace(/٫/g, ".")
        .replace(/٬/g, ",");

    const stripTags = (s: string) =>
      String(s || "")
        .replace(/<[^>]+>/g, " ")
        .replace(/&nbsp;/g, " ")
        .replace(/&lrm;|&rlm;|&zwnj;/g, "")
        .replace(/&amp;/g, "&")
        .replace(/&#x27;/g, "'")
        .replace(/\u200c/g, " ")
        .replace(/\s+/g, " ")
        .trim();

    const parseToman = (raw: string) => {
      const cleaned = faToEn(raw).replace(/[^\d.]/g, "");
      if (!cleaned) return 0;
      const num = Number(cleaned.replace(/\.(?=\d{3})/g, ""));
      return Number.isFinite(num) ? Math.round(num) : 0;
    };

    const isValidCarToman = (t: number) => t >= 200_000_000 && t <= 200_000_000_000;
    const capturedAt = new Date().toISOString().replace("T", " ").slice(0, 19);

    const fetchWithTimeout = async (url: string, timeoutMs = 14000) => {
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), timeoutMs);
      try {
        const r = await fetch(url, {
          headers: { "User-Agent": UA, "Accept-Language": "fa-IR,fa;q=0.9,en;q=0.8" },
          signal: ctrl.signal,
        });
        if (!r.ok) throw new Error(`HTTP ${r.status}`);
        return r;
      } finally {
        clearTimeout(timer);
      }
    };

    type RawRow = { source_name: string; model_name: string; toman: number; status: string };

    const scrapers: Record<string, { label: string; run: () => Promise<RawRow[]> }> = {
      khodro45: {
        label: "خودرو۴۵",
        run: async () => {
          const r = await fetchWithTimeout("https://khodro45.com/api/v1/pricing/dailycars/?limit=500");
          const data: any = await r.json();
          const out: RawRow[] = [];
          for (const brandObj of data?.results || []) {
            const brandTitle = String(brandObj?.brand?.title || "").trim();
            for (const m of brandObj?.models || []) {
              const modelTitle = String(m?.model?.title || "").trim();
              for (const item of m?.items || []) {
                const ty = item?.trimyear || {};
                const market = Number(item?.prices?.market?.price || 0);
                const factory = Number(
                  item?.prices?.factory?.price || item?.prices?.representation?.price || 0
                );
                const chosen = isValidCarToman(market)
                  ? market
                  : isValidCarToman(factory)
                  ? factory
                  : 0;
                if (!chosen) continue;
                const name = [
                  brandTitle,
                  modelTitle,
                  String(ty?.trim?.title || "").trim(),
                  String(ty?.option?.title || "").trim(),
                  ty?.year?.title ? `مدل ${String(ty.year.title).trim()}` : "",
                ]
                  .filter(Boolean)
                  .join(" ")
                  .replace(/\s+/g, " ")
                  .trim();
                out.push({
                  source_name: "خودرو۴۵",
                  model_name: name,
                  toman: chosen,
                  status: isValidCarToman(market) ? "بازار" : "کارخانه",
                });
              }
            }
          }
          return out;
        },
      },
      hamrah: {
        label: "همراه مکانیک",
        run: async () => {
          const r = await fetchWithTimeout("https://www.hamrah-mechanic.com/carprice/");
          const html = await r.text();
          const m = html.match(/<script id="__NEXT_DATA__"[^>]*>(.*?)<\/script>/s);
          if (!m) return [];
          const data: any = JSON.parse(m[1]);
          const out: RawRow[] = [];
          for (const brand of data?.props?.pageProps?.brandPricesList || []) {
            for (const item of brand?.carPriceOnBrandDetails || []) {
              const market = Number(item?.marketPrice || item?.price || 0);
              const factory = Number(item?.factoryPrice || item?.companyPrice || 0);
              const chosen = isValidCarToman(market)
                ? market
                : isValidCarToman(factory)
                ? factory
                : 0;
              if (!chosen) continue;
              const name = [
                String(item?.brandName || "").trim(),
                String(item?.modelName || "").trim(),
                String(item?.type || item?.trimName || "").trim(),
                item?.year ? `مدل ${String(item.year).trim()}` : "",
              ]
                .filter(Boolean)
                .join(" ")
                .replace(/\s+/g, " ")
                .trim();
              out.push({
                source_name: "همراه مکانیک",
                model_name: name,
                toman: chosen,
                status: isValidCarToman(market) ? "بازار" : "کارخانه",
              });
            }
          }
          return out;
        },
      },
      iranjib: {
        label: "ایران جیب",
        run: async () => {
          const r = await fetchWithTimeout(
            "https://www.iranjib.ir/showgroup/45/%D9%82%DB%8C%D9%85%D8%AA-%D8%AE%D9%88%D8%AF%D8%B1%D9%88/"
          );
          const html = await r.text();
          const out: RawRow[] = [];
          for (const tr of html.match(/<tr[^>]*>.*?<\/tr>/gs) || []) {
            const tds = Array.from(tr.matchAll(/<td[^>]*>(.*?)<\/td>/gs)).map((x) =>
              stripTags(x[1])
            );
            if (tds.length < 2) continue;
            const rawName = tds[0];
            if (!rawName || rawName.includes("نام خودرو") || rawName.length < 3) continue;
            const market = parseToman(tds[1]);
            const factory = tds[2] ? parseToman(tds[2]) : 0;
            const chosen = isValidCarToman(market)
              ? market
              : isValidCarToman(factory)
              ? factory
              : 0;
            if (!chosen) continue;
            out.push({
              source_name: "ایران جیب",
              model_name: rawName,
              toman: chosen,
              status: isValidCarToman(market) ? "بازار" : "کارخانه",
            });
          }
          return out;
        },
      },
      karnameh: {
        label: "کارنامه",
        run: async () => {
          const brandMap: Array<[string, string]> = [
            ["kmc", "کی ام سی"],
            ["jac", "جک"],
            ["shahin", "شاهین"],
            ["tara", "تارا"],
            ["dena", "دنا"],
            ["quick", "کوییک"],
            ["saina", "ساینا"],
            ["atlas", "اطلس"],
            ["sahand", "سهند"],
            ["peugeot", "پژو"],
            ["runna", "رانا"],
            ["reera", "ری را"],
            ["changan", "چانگان"],
            ["dignity", "دیگنیتی"],
            ["fidelity", "فیدلیتی"],
            ["respect", "ریسپکت"],
            ["fownix", "فونیکس"],
            ["mvm", "ام وی ام"],
            ["lamari", "لاماری"],
            ["xtrim", "اکستریم"],
            ["haima", "هایما"],
            ["toyota", "تویوتا"],
            ["hyundai", "هیوندای"],
            ["kia", "کیا"],
            ["byd", "بی وای دی"],
          ];
          const out: RawRow[] = [];
          for (let i = 0; i < brandMap.length; i += 6) {
            const batch = brandMap.slice(i, i + 6);
            const settled = await Promise.allSettled(
              batch.map(async ([slug, brandFa]) => {
                const r = await fetchWithTimeout(`https://karnameh.com/car-price/${slug}`, 12000);
                const html = await r.text();
                const rows: RawRow[] = [];
                const re = new RegExp(
                  `href="/car-price/${slug}/[^"]+"[^>]*>([^<]{1,80})</a>.*?karkit-typo-body-xsmall[^>]*>.*?<span class="shrink-0">([^<]{2,10})</span>.*?karkit-typo-label-medium[^>]*>([\\d,]{7,18})</span>`,
                  "gs"
                );
                let match: RegExpExecArray | null;
                while ((match = re.exec(html))) {
                  const model = stripTags(match[1]);
                  const yr = faToEn(stripTags(match[2])).trim();
                  const toman = parseToman(match[3]);
                  if (!model || !isValidCarToman(toman)) continue;
                  const fullName = [
                    model.startsWith(brandFa) ? model : `${brandFa} ${model}`,
                    /^\d{4}$/.test(yr) ? `مدل ${yr}` : "",
                  ]
                    .filter(Boolean)
                    .join(" ")
                    .replace(/\s+/g, " ")
                    .trim();
                  rows.push({
                    source_name: "کارنامه",
                    model_name: fullName,
                    toman,
                    status: "بازار",
                  });
                }
                return rows;
              })
            );
            for (const s of settled) {
              if (s.status === "fulfilled") out.push(...s.value);
            }
          }
          return out;
        },
      },
      carir: {
        label: "car.ir",
        run: async () => {
          const r = await fetchWithTimeout("https://car.ir/prices");
          const html = await r.text();
          const out: RawRow[] = [];
          for (const tr of html.match(/<tr[^>]*>.*?<\/tr>/gs) || []) {
            const tds = Array.from(tr.matchAll(/<td[^>]*>(.*?)<\/td>/gs)).map((x) =>
              stripTags(x[1])
            );
            if (tds.length < 3) continue;
            const rawName = tds[0];
            if (!rawName || rawName.includes("نام خودرو") || rawName.length < 3) continue;
            const factory = parseToman((tds[1].match(/[\d۰-۹,٬]+/) || [""])[0]);
            const market = parseToman((tds[2].match(/[\d۰-۹,٬]+/) || [""])[0]);
            const chosen = isValidCarToman(market)
              ? market
              : isValidCarToman(factory)
              ? factory
              : 0;
            if (!chosen) continue;
            out.push({
              source_name: "car.ir",
              model_name: rawName,
              toman: chosen,
              status: isValidCarToman(market) ? "بازار" : "کارخانه",
            });
          }
          return out;
        },
      },
      z4car: {
        label: "z4car",
        run: async () => {
          const r = await fetchWithTimeout("https://z4car.com/price");
          const html = await r.text();
          const out: RawRow[] = [];
          for (const art of html.match(/<article[^>]*>.*?<\/article>/gs) || []) {
            const titleM = art.match(/<h3[^>]*>(.*?)<\/h3>/s);
            const priceM = art.match(/details-5[^>]*>.*?<div[^>]*>(.*?)<\/div>/s);
            if (!titleM || !priceM) continue;
            const name = stripTags(titleM[1]).replace(/^قیمت\s+/, "").trim();
            const toman = parseToman(stripTags(priceM[1]));
            if (!name || !isValidCarToman(toman)) continue;
            out.push({ source_name: "z4car", model_name: name, toman, status: "بازار" });
          }
          return out;
        },
      },
      pedal: {
        label: "پدال",
        run: async () => {
          const urls = [
            "https://www.pedal.ir/price/742507-iran-car-daily-prices/",
            "https://www.pedal.ir/price/742508-imported-car-daily-prices-iran/",
          ];
          const out: RawRow[] = [];
          const settled = await Promise.allSettled(
            urls.map(async (u) => {
              const r = await fetchWithTimeout(u);
              const html = await r.text();
              const rows: RawRow[] = [];
              for (const tr of html.match(/<tr[^>]*>.*?<\/tr>/gs) || []) {
                const cells = Array.from(tr.matchAll(/<t[hd][^>]*>(.*?)<\/t[hd]>/gs)).map((x) =>
                  stripTags(x[1])
                );
                if (cells.length < 3) continue;
                const rawName = cells[0];
                if (!rawName || rawName === "خودرو" || rawName.length < 3 || /^\d+$/.test(faToEn(rawName))) {
                  continue;
                }
                const parseMillion = (s: string) => {
                  const cleaned = faToEn(s).replace(/[^\d.]/g, "");
                  const num = Number(cleaned);
                  if (!Number.isFinite(num) || num <= 0) return 0;
                  // Skip model-year numbers (e.g. 2024, 2025, 1404) placed in the first numeric column
                  if (Number.isInteger(num) && ((num >= 1995 && num <= 2028) || (num >= 1375 && num <= 1407))) {
                    return 0;
                  }
                  return num < 500_000 ? Math.round(num * 1_000_000) : Math.round(num);
                };
                const factory = parseMillion(cells[1]);
                const market = parseMillion(cells[2]);
                const chosen = isValidCarToman(market)
                  ? market
                  : isValidCarToman(factory)
                  ? factory
                  : 0;
                if (!chosen) continue;
                rows.push({
                  source_name: "پدال",
                  model_name: rawName,
                  toman: chosen,
                  status: isValidCarToman(market) ? "بازار" : "کارخانه",
                });
              }
              return rows;
            })
          );
          for (const s of settled) {
            if (s.status === "fulfilled") out.push(...s.value);
          }
          return out;
        },
      },
      bama: {
        label: "باما",
        run: async () => {
          const r = await fetchWithTimeout("https://bama.ir/price");
          const html = await r.text();
          const out: RawRow[] = [];
          for (const blk of html.split('href="/price/detail_').slice(1)) {
            const spans = Array.from(
              blk.matchAll(/<span class="direction-rtl tracking-normal">(.*?)<\/span>/gs)
            )
              .map((x) => stripTags(x[1]).replace(/,\s*$/, "").trim())
              .filter(Boolean);
            const priceM = blk.match(/text-title-medium[^>]*>([\d,]{7,18})<\/span>/);
            const yrM = blk.match(/text-body-medium tracking-normal"><span>(\d{4})<\/span>/);
            if (spans.length === 0 || !priceM) continue;
            const toman = parseToman(priceM[1]);
            if (!isValidCarToman(toman)) continue;
            const name = [...spans, yrM ? `مدل ${yrM[1]}` : ""]
              .filter(Boolean)
              .join(" ")
              .replace(/\s+/g, " ")
              .trim();
            const isFactory = blk.includes("قیمت کارخانه") || blk.includes("قیمت نمایندگی");
            out.push({
              source_name: "باما",
              model_name: name,
              toman,
              status: isFactory ? "کارخانه" : "بازار",
            });
          }
          return out;
        },
      },
    };

    const keys =
      requested === "all"
        ? Object.keys(scrapers)
        : scrapers[requested]
        ? [requested]
        : [];

    if (keys.length === 0) {
      return res.status(400).json({ error: "نام مرجع قیمت نامعتبر است." });
    }

    const settled = await Promise.allSettled(keys.map((k) => scrapers[k].run()));
    const prices: Array<{
      id: number;
      source_name: string;
      model_name: string;
      price_text: string;
      price_rial: number;
      status: string;
      captured_at: string;
    }> = [];
    const counts: Record<string, number> = {};
    const errors: Record<string, string> = {};
    let idCounter = -Date.now();

    settled.forEach((result, i) => {
      const k = keys[i];
      const label = scrapers[k].label;
      if (result.status === "fulfilled") {
        const seen = new Set<string>();
        let added = 0;
        for (const item of result.value) {
          const normKey = item.model_name.replace(/\s+/g, "").toLowerCase();
          if (seen.has(normKey)) continue;
          seen.add(normKey);
          prices.push({
            id: idCounter--,
            source_name: item.source_name,
            model_name: item.model_name,
            price_text: `${item.toman.toLocaleString("fa-IR")} تومان`,
            price_rial: item.toman * 10,
            status: item.status,
            captured_at: capturedAt,
          });
          added++;
        }
        counts[label] = added;
      } else {
        counts[label] = 0;
        errors[label] = result.reason?.message || "خطا در دریافت";
      }
    });

    res.json({ syncedAt: capturedAt, counts, errors, prices });
  });

  // ---------------------------------------------------------------------------
  // Live Divar Iranian Car Listing & Price Inquiry Proxy
  // Fixed upstream host: https://api.divar.ir (strict parameter & URL validation)
  // ---------------------------------------------------------------------------
  const MAJOR_CITY_ORDER = [
    "تهران", "شیراز", "مشهد", "اصفهان", "کرج", "تبریز", "قم", "اهواز",
    "کرمانشاه", "ارومیه", "رشت", "زاهدان", "همدان", "کرمان", "یزد", "اردبیل",
    "بندرعباس", "اراک", "اسلام‌شهر", "زنجان", "سنندج", "قزوین", "خرم‌آباد",
    "گرگان", "ساری", "کاشان", "بابل", "نیشابور", "دزفول", "بوشهر", "بیرجند",
    "بجنورد", "آمل", "آبادان", "قائم‌شهر", "سمنان", "شهرکرد", "ایلام", "یاسوج",
  ];

  let cachedDivarCities: Array<{ id: string; name: string; slug: string }> | null = null;
  let cachedDivarCitiesAt = 0;

  const divarFaToEn = (s: unknown) =>
    String(s || "")
      .replace(/[۰-۹]/g, (d) => String("۰۱۲۳۴۵۶۷۸۹".indexOf(d)))
      .replace(/[٠-٩]/g, (d) => String("٠١٢٣٤٥٦٧٨٩".indexOf(d)));

  const parseDivarToman = (text: string): number | null => {
    if (!text || !text.includes("تومان")) return null;
    const cleaned = divarFaToEn(text).replace(/[٬,\s]/g, "");
    const m = cleaned.match(/(\d{7,13})/);
    if (!m) return null;
    const n = Number(m[1]);
    return Number.isFinite(n) && n >= 10_000_000 && n <= 300_000_000_000 ? Math.round(n) : null;
  };

  const parseDivarMileage = (text: string): { km: number | null; isZero: boolean } => {
    const t = String(text || "");
    const norm = divarFaToEn(t).replace(/[٬,\s]/g, "");
    if (/صفر|خشک/.test(t) || /0کیلومتر/.test(norm) || norm === "0") {
      return { km: 0, isZero: true };
    }
    const m = norm.match(/(\d{1,7})کیلومتر/);
    if (m) {
      const km = Number(m[1]);
      if (Number.isFinite(km) && km >= 0 && km <= 3_000_000) {
        return { km, isZero: km === 0 };
      }
    }
    return { km: null, isZero: false };
  };

  const extractDivarYear = (title: string): string | null => {
    const norm = divarFaToEn(title);
    const fullMatch = norm.match(/(?:^|[^\d])(13[789]\d|140[0-6]|20[012]\d)(?:[^\d]|$)/);
    if (fullMatch) return fullMatch[1];
    const shortMatch = norm.match(/(?:مدل|م)\s*(9\d|0\d|40[0-6])(?:[^\d]|$)/);
    if (shortMatch) {
      const v = shortMatch[1];
      if (v.length === 3 && v.startsWith("40")) return `1${v}`;
      if (v.length === 2) return v.startsWith("9") ? `13${v}` : `14${v}`;
    }
    return null;
  };

  const safeDivarImageUrl = (raw: unknown): string => {
    const s = String(raw || "").trim();
    if (!s) return "";
    try {
      const u = new URL(s);
      if (u.protocol !== "https:") return "";
      if (!u.hostname.endsWith("divarcdn.com") && !u.hostname.endsWith("divar.ir")) return "";
      return u.toString();
    } catch {
      return "";
    }
  };

  const safeReadUpstreamJson = async (resp: globalThis.Response, label: string): Promise<any> => {
    const raw = (await resp.text()).replace(/^\uFEFF/, "").trim();
    const ct = (resp.headers.get("content-type") || "").toLowerCase();
    const looksHtml = ct.includes("text/html") || /^\s*(<!doctype|<html|<head|<body)/i.test(raw);
    if (!raw || looksHtml) {
      throw new Error(`پاسخ نامعتبر (غیر JSON) از ${label} دریافت شد.`);
    }
    try {
      return JSON.parse(raw);
    } catch {
      throw new Error(`ساختار JSON دریافتی از ${label} نامعتبر است.`);
    }
  };

  app.get("/api/divar/cities", async (req, res) => {
    try {
      const now = Date.now();
      if (!cachedDivarCities || now - cachedDivarCitiesAt > 12 * 60 * 60 * 1000) {
        const ctrl = new AbortController();
        const timer = setTimeout(() => ctrl.abort(), 12000);
        const r = await fetch("https://api.divar.ir/v8/places/cities", {
          headers: {
            "User-Agent":
              "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36",
          },
          signal: ctrl.signal,
        });
        clearTimeout(timer);
        if (!r.ok) throw new Error(`HTTP ${r.status}`);
        const data: any = await safeReadUpstreamJson(r, "شهرهای دیوار");
        const rankMap = new Map(MAJOR_CITY_ORDER.map((n, i) => [n, i]));
        const list = (Array.isArray(data?.cities) ? data.cities : [])
          .filter((c: any) => c && c.id && c.name)
          .map((c: any) => ({
            id: String(c.id),
            name: String(c.name).trim(),
            slug: String(c.slug || "").trim(),
          }));
        list.sort((a: any, b: any) => {
          const ra = rankMap.has(a.name) ? (rankMap.get(a.name) as number) : 9999;
          const rb = rankMap.has(b.name) ? (rankMap.get(b.name) as number) : 9999;
          if (ra !== rb) return ra - rb;
          return a.name.localeCompare(b.name, "fa-IR");
        });
        cachedDivarCities = list;
        cachedDivarCitiesAt = now;
      }

      const q = String(req.query.q || "").trim().toLowerCase();
      const filtered = q
        ? cachedDivarCities.filter(
            (c) => c.name.toLowerCase().includes(q) || c.slug.toLowerCase().includes(q)
          )
        : cachedDivarCities;

      res.json({
        cities: filtered.slice(0, q ? 80 : 1200),
        total: cachedDivarCities.length,
      });
    } catch (err: any) {
      console.error("Divar cities error:", err?.message || err);
      // Fallback major city list when upstream is briefly unreachable
      res.status(502).json({
        error: "خطا در دریافت فهرست شهرهای دیوار",
        cities: [
          { id: "1", name: "تهران", slug: "tehran" },
          { id: "6", name: "شیراز", slug: "shiraz" },
          { id: "3", name: "مشهد", slug: "mashhad" },
          { id: "4", name: "اصفهان", slug: "isfahan" },
          { id: "2", name: "کرج", slug: "karaj" },
          { id: "5", name: "تبریز", slug: "tabriz" },
          { id: "15", name: "قم", slug: "qom" },
          { id: "7", name: "اهواز", slug: "ahvaz" },
          { id: "9", name: "کرمانشاه", slug: "kermanshah" },
          { id: "10", name: "ارومیه", slug: "urmia" },
          { id: "11", name: "رشت", slug: "rasht" },
        ],
      });
    }
  });

  const divarSearchCache = new Map<string, { at: number; payload: any }>();

  app.get("/api/divar/search", async (req, res) => {
    try {
      const q = String(req.query.q || "").trim().slice(0, 120);
      const cityId = String(req.query.cityId || "all").trim();
      const condition = String(req.query.condition || "all").trim(); // all | zero | used
      const sellerType = String(req.query.sellerType || "all").trim(); // all | personal | showroom
      const parseIntOpt = (val: unknown, min: number, max: number): number | null => {
        const s = divarFaToEn(val).replace(/[^\d]/g, "");
        if (!s) return null;
        const n = Number(s);
        if (!Number.isFinite(n) || n < min || n > max) return null;
        return Math.round(n);
      };
      const yearMin = parseIntOpt(req.query.yearMin, 1360, 1407);
      const yearMax = parseIntOpt(req.query.yearMax, 1360, 1407);
      const mileageMin = parseIntOpt(req.query.mileageMin, 0, 2_000_000);
      const mileageMax = parseIntOpt(req.query.mileageMax, 0, 2_000_000);
      const pagesToFetch = Math.min(Math.max(parseIntOpt(req.query.pages, 1, 3) || 2, 1), 3);
      const startPage = Math.min(Math.max(parseIntOpt(req.query.page, 1, 10) || 1, 1), 10);

      if (cityId !== "all" && !/^\d{1,6}$/.test(cityId)) {
        return res.status(400).json({ error: "شناسه شهر نامعتبر است." });
      }
      if (!["all", "zero", "used"].includes(condition)) {
        return res.status(400).json({ error: "وضعیت کارکرد نامعتبر است." });
      }
      if (!["all", "personal", "showroom"].includes(sellerType)) {
        return res.status(400).json({ error: "نوع فروشنده نامعتبر است." });
      }

      const cacheKey = JSON.stringify({
        q, cityId, condition, sellerType, yearMin, yearMax, mileageMin, mileageMax, startPage, pagesToFetch,
      });
      const cached = divarSearchCache.get(cacheKey);
      if (cached && Date.now() - cached.at < 45_000) {
        return res.json(cached.payload);
      }

      const formData: Record<string, any> = {
        category: { str: { value: "light" } },
      };

      if (sellerType === "personal") {
        formData["business-type"] = { str: { value: "personal" } };
      } else if (sellerType === "showroom") {
        formData["business-type"] = { str: { value: "car-business" } };
      }

      if (condition === "zero") {
        formData.usage = { number_range: { maximum: 0 } };
      } else if (condition === "used") {
        const range: Record<string, number> = { minimum: Math.max(1, mileageMin ?? 1) };
        if (mileageMax !== null && mileageMax >= range.minimum) range.maximum = mileageMax;
        formData.usage = { number_range: range };
      } else if (mileageMin !== null || mileageMax !== null) {
        const range: Record<string, number> = {};
        if (mileageMin !== null) range.minimum = mileageMin;
        if (mileageMax !== null) range.maximum = mileageMax;
        formData.usage = { number_range: range };
      }

      if (yearMin !== null || yearMax !== null) {
        const yrRange: Record<string, number> = {};
        if (yearMin !== null) yrRange.minimum = yearMin;
        if (yearMax !== null) yrRange.maximum = yearMax;
        formData.production_year = { number_range: yrRange };
      }

      const listings: Array<{
        token: string;
        title: string;
        url: string;
        imageUrl: string;
        imageCount: number;
        priceText: string;
        priceToman: number | null;
        mileageText: string;
        mileageKm: number | null;
        isZero: boolean;
        year: string | null;
        city: string;
        district: string;
        sellerInfo: string;
        isShowroom: boolean;
        badge: string;
      }> = [];

      const seenTokens = new Set<string>();
      let paginationData: any = {
        "@type": "type.googleapis.com/post_list.PaginationData",
        page: startPage,
      };
      let hasNextPage = false;

      for (let i = 0; i < pagesToFetch; i++) {
        const ctrl = new AbortController();
        const timer = setTimeout(() => ctrl.abort(), 14000);
        const body = {
          city_ids: cityId === "all" ? [] : [cityId],
          pagination_data: paginationData,
          search_data: {
            form_data: { data: formData },
            ...(q ? { query: q } : {}),
          },
        };
        const upstream = await fetch("https://api.divar.ir/v8/postlist/w/search", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "User-Agent":
              "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36",
            "Accept-Language": "fa-IR,fa;q=0.9,en;q=0.8",
          },
          body: JSON.stringify(body),
          signal: ctrl.signal,
        });
        clearTimeout(timer);

        if (!upstream.ok) {
          if (i === 0) {
            return res.status(upstream.status).json({
              error: `دیوار پاسخ ناموفق برگرداند (HTTP ${upstream.status}).`,
            });
          }
          break;
        }

        const data: any = await safeReadUpstreamJson(upstream, "جستجوی دیوار");
        const widgets = Array.isArray(data?.list_widgets) ? data.list_widgets : [];

        for (const w of widgets) {
          if (w?.widget_type !== "POST_ROW" || !w?.data) continue;
          const d = w.data;
          const token = String(d?.action?.payload?.token || "").trim();
          if (!token || !/^[a-zA-Z0-9_-]{4,24}$/.test(token) || seenTokens.has(token)) continue;
          seenTokens.add(token);

          const title = String(d.title || "").trim();
          const priceText = String(d.middle_description_text || "توافقی").trim();
          const mileageText = String(d.top_description_text || "").trim();
          const sellerInfo = String(d.bottom_description_text || "").trim();
          const webInfo = d?.action?.payload?.web_info || {};
          const { km, isZero } = parseDivarMileage(mileageText);
          const isShowroom =
            sellerType === "showroom"
              ? true
              : sellerType === "personal"
              ? false
              : sellerInfo.includes("نمایشگاه");

          listings.push({
            token,
            title,
            url: `https://divar.ir/v/${token}`,
            imageUrl: safeDivarImageUrl(d.image_url),
            imageCount: Number(d.image_count || (d.image_url ? 1 : 0)),
            priceText,
            priceToman: parseDivarToman(priceText),
            mileageText,
            mileageKm: km,
            isZero,
            year: extractDivarYear(title),
            city: String(webInfo.city_persian || "").trim(),
            district: String(webInfo.district_persian || "").trim(),
            sellerInfo,
            isShowroom,
            badge: String(d.red_text || "").trim(),
          });
        }

        hasNextPage = Boolean(data?.pagination?.has_next_page && data?.pagination?.data);
        if (!hasNextPage) break;
        paginationData = data.pagination.data;
      }

      // Compute robust stats (reject installment/down-payment outliers < 150M or far from median)
      const numericPrices = listings
        .map((l) => l.priceToman)
        .filter((v): v is number => typeof v === "number" && v >= 150_000_000)
        .sort((a, b) => a - b);

      const calcMed = (arr: number[]) => {
        if (arr.length === 0) return 0;
        const mid = Math.floor(arr.length / 2);
        return arr.length % 2 === 0 ? Math.round((arr[mid - 1] + arr[mid]) / 2) : arr[mid];
      };

      const rawMedian = calcMed(numericPrices);
      const cleanPrices =
        numericPrices.length >= 5 && rawMedian > 0
          ? numericPrices.filter((v) => v >= rawMedian * 0.4 && v <= rawMedian * 2.5)
          : numericPrices;
      const finalPrices = cleanPrices.length > 0 ? cleanPrices : numericPrices;

      const personalPrices = listings
        .filter((l) => !l.isShowroom && typeof l.priceToman === "number" && l.priceToman >= 150_000_000)
        .map((l) => l.priceToman as number);
      const showroomPrices = listings
        .filter((l) => l.isShowroom && typeof l.priceToman === "number" && l.priceToman >= 150_000_000)
        .map((l) => l.priceToman as number);

      const payload = {
        query: q,
        cityId,
        condition,
        sellerType,
        yearMin,
        yearMax,
        mileageMin,
        mileageMax,
        fetchedAt: new Date().toISOString().replace("T", " ").slice(0, 19),
        hasNextPage,
        nextPage: startPage + pagesToFetch,
        stats: {
          totalListings: listings.length,
          pricedListings: numericPrices.length,
          cleanListings: finalPrices.length,
          personalCount: listings.filter((l) => !l.isShowroom).length,
          showroomCount: listings.filter((l) => l.isShowroom).length,
          personalMedianToman: calcMed(personalPrices),
          showroomMedianToman: calcMed(showroomPrices),
          minToman: finalPrices.length ? finalPrices[0] : 0,
          maxToman: finalPrices.length ? finalPrices[finalPrices.length - 1] : 0,
          avgToman: finalPrices.length
            ? Math.round(finalPrices.reduce((s, v) => s + v, 0) / finalPrices.length)
            : 0,
          medianToman: calcMed(finalPrices),
          p25Toman: finalPrices.length ? finalPrices[Math.floor(finalPrices.length * 0.25)] : 0,
          p75Toman: finalPrices.length ? finalPrices[Math.floor(finalPrices.length * 0.75)] : 0,
        },
        listings,
      };

      // Bound cache size
      if (divarSearchCache.size > 120) {
        const oldestKey = divarSearchCache.keys().next().value;
        if (oldestKey) divarSearchCache.delete(oldestKey);
      }
      divarSearchCache.set(cacheKey, { at: Date.now(), payload });

      res.json(payload);
    } catch (err: any) {
      console.error("Divar search error:", err?.message || err);
      res.status(502).json({
        error: "خطا در استعلام زنده از سایت دیوار. لطفاً چند لحظه بعد دوباره تلاش کنید.",
      });
    }
  });

  const divarPostDetailCache = new Map<string, { at: number; payload: any }>();

  app.get("/api/divar/post/:token", async (req, res) => {
    try {
      const token = String(req.params.token || "").trim();
      if (!/^[a-zA-Z0-9_-]{4,24}$/.test(token)) {
        return res.status(400).json({ error: "شناسه آگهی دیوار نامعتبر است." });
      }

      const cached = divarPostDetailCache.get(token);
      if (cached && Date.now() - cached.at < 5 * 60 * 1000) {
        return res.json(cached.payload);
      }

      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), 14000);
      const upstream = await fetch(`https://api.divar.ir/v8/posts-v2/web/${token}`, {
        headers: {
          "User-Agent":
            "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36",
          "Accept-Language": "fa-IR,fa;q=0.9,en;q=0.8",
        },
        signal: ctrl.signal,
      });
      clearTimeout(timer);

      if (upstream.status === 404) {
        return res.status(404).json({ error: "این آگهی در دیوار حذف شده یا منقضی شده است." });
      }
      if (!upstream.ok) {
        return res.status(upstream.status).json({
          error: `دیوار پاسخ ناموفق برگرداند (HTTP ${upstream.status}).`,
        });
      }

      const data: any = await safeReadUpstreamJson(upstream, "جزئیات آگهی دیوار");
      const sections: any[] = Array.isArray(data?.sections) ? data.sections : [];

      let title = String(data?.seo?.title || "").trim();
      let subtitle = "";
      let description = "";
      const images: string[] = [];
      const seenImgs = new Set<string>();
      const highlights: Array<{ title: string; value: string }> = [];
      const specs: Array<{ title: string; value: string }> = [];
      const scores: Array<{ title: string; value: string; percent?: number }> = [];
      const tags: string[] = [];
      let isShowroom = false;
      let location: { lat: number; lng: number } | null = null;

      for (const sec of sections) {
        if (sec?.section_name === "BUSINESS_SECTION") {
          const secWidgets: any[] = Array.isArray(sec?.widgets) ? sec.widgets : [];
          for (const sw of secWidgets) {
            const pbt = String(sw?.data?.request_data?.post_business_type || "");
            if (pbt && pbt !== "personal") isShowroom = true;
          }
        }
        const widgets: any[] = Array.isArray(sec?.widgets) ? sec.widgets : [];
        for (const w of widgets) {
          const wt = w?.widget_type;
          const d = w?.data || {};

          if (wt === "LEGEND_TITLE_ROW") {
            if (d.title) title = String(d.title).trim();
            if (d.subtitle) subtitle = String(d.subtitle).trim();
          } else if (wt === "DESCRIPTION_ROW" && d.text) {
            description = description
              ? `${description}\n${String(d.text).trim()}`
              : String(d.text).trim();
          } else if (wt === "IMAGE_CAROUSEL" && Array.isArray(d.items)) {
            for (const item of d.items) {
              const safeUrl = safeDivarImageUrl(
                item?.image?.url || item?.image?.thumbnail_url || ""
              );
              if (safeUrl && !seenImgs.has(safeUrl)) {
                seenImgs.add(safeUrl);
                images.push(safeUrl);
              }
            }
          } else if (wt === "GROUP_INFO_ROW" && Array.isArray(d.items)) {
            for (const it of d.items) {
              const k = String(it?.title || "").trim();
              const v = String(it?.value || "").trim();
              if (k && v) highlights.push({ title: k, value: v });
            }
          } else if (wt === "UNEXPANDABLE_ROW") {
            const k = String(d?.title || "").trim();
            const v = String(d?.value || "").trim();
            if (k && v) specs.push({ title: k, value: v });
          } else if (wt === "SCORE_ROW") {
            const k = String(d?.title || "").trim();
            const v = String(d?.score_text || d?.value || "").trim();
            if (k && (v || typeof d?.percentage_score === "number")) {
              scores.push({
                title: k,
                value: v || `${d.percentage_score}٪`,
                percent:
                  typeof d?.percentage_score === "number" ? d.percentage_score : undefined,
              });
            }
          } else if (wt === "WRAPPER_ROW" && Array.isArray(d?.chip_list?.chips)) {
            for (const chip of d.chip_list.chips) {
              const txt = String(chip?.text || "").trim();
              if (txt && !tags.includes(txt)) tags.push(txt);
            }
          } else if (wt === "MAP_ROW") {
            const pt = d?.location?.exact_data?.point;
            const lat = Number(pt?.latitude);
            const lng = Number(pt?.longitude);
            if (Number.isFinite(lat) && Number.isFinite(lng) && lat > 20 && lat < 42 && lng > 43 && lng < 65) {
              location = { lat, lng };
            }
          }
        }
      }

      // Extract separated contact info from public description & metadata
      const descNormalized = divarFaToEn(description);
      const phoneSet = new Set<string>();
      const mobileRegex = /(?:\+98|0098|98|0)[\s\-_.]*9\d{2}[\s\-_.]*\d{3}[\s\-_.]*\d{4}/g;
      for (const m of descNormalized.matchAll(mobileRegex)) {
        const digits = m[0].replace(/\D/g, "");
        const normalized = digits.startsWith("0098")
          ? `0${digits.slice(4)}`
          : digits.startsWith("98")
          ? `0${digits.slice(2)}`
          : digits;
        if (/^09\d{9}$/.test(normalized)) phoneSet.add(normalized);
      }
      const landlineRegex = /\b0[1-8]\d[\s\-_.]?\d{3,4}[\s\-_.]?\d{4}\b/g;
      for (const m of descNormalized.matchAll(landlineRegex)) {
        const digits = m[0].replace(/\D/g, "");
        if (/^0[1-8]\d{8,9}$/.test(digits)) phoneSet.add(digits);
      }

      const socialSet = new Set<string>();
      const socialRegex = /(?:https?:\/\/)?(?:t\.me|telegram\.me|instagram\.com|wa\.me|whatsapp\.com)\/[a-zA-Z0-9_.-]+|@[a-zA-Z][a-zA-Z0-9_.]{3,28}/gi;
      for (const m of descNormalized.matchAll(socialRegex)) {
        const handle = m[0].trim();
        if (handle) socialSet.add(handle);
      }

      const descLines = description
        .split(/\n+/)
        .map((l) => l.trim())
        .filter(Boolean);
      const showroomLine =
        descLines.find((l) => /(اتو\s*گالری|نمایشگاه\s*اتومبیل|نمایشگاه\s*خودرو|گالری\s*اتومبیل|نمایشگاه)/.test(l) && l.length <= 90) ||
        "";
      const addressLine =
        descLines.find((l) => /(آدرس|نشانی|محل\s*بازدید|بازدید\s*در|خیابان|بلوار|میدان|چهارراه)/.test(l) && l.length <= 140) ||
        "";

      if (!isShowroom && showroomLine) {
        isShowroom = true;
      }

      const priceRow = specs.find((s) => s.title.includes("قیمت"));
      const priceText = priceRow?.value || "";
      const priceToman = parseDivarToman(priceText);

      const payload = {
        token,
        url: `https://divar.ir/v/${token}`,
        title,
        subtitle,
        city: String(data?.city?.persian || data?.city?.name || "").trim(),
        sellerType: isShowroom ? "showroom" : "personal",
        description,
        images,
        highlights,
        specs,
        scores,
        tags: tags.slice(0, 12),
        contact: {
          phones: Array.from(phoneSet),
          socialHandles: Array.from(socialSet).slice(0, 6),
          showroomName: showroomLine,
          addressHint: addressLine,
          chatEnabled: Boolean(data?.contact?.chat_enabled),
          phoneAvailable: Boolean(data?.contact?.action_log?.enabled),
          location,
        },
        priceText,
        priceToman,
        fetchedAt: new Date().toISOString().replace("T", " ").slice(0, 19),
      };

      if (divarPostDetailCache.size > 200) {
        const oldest = divarPostDetailCache.keys().next().value;
        if (oldest) divarPostDetailCache.delete(oldest);
      }
      divarPostDetailCache.set(token, { at: Date.now(), payload });

      res.json(payload);
    } catch (err: any) {
      console.error("Divar post detail error:", err?.message || err);
      res.status(502).json({
        error: "خطا در دریافت مشخصات کامل آگهی از دیوار.",
      });
    }
  });

  // CRM Active Views & Locks Storage
  interface CrmActiveView {
    leadId: number;
    username: string;
    fullName: string;
    isEditing: boolean;
    lastActive: number;
  }

  interface CrmLock {
    leadId: number;
    username: string;
    fullName: string;
    timestamp: number;
  }

  let crmActiveViews: CrmActiveView[] = [];
  let crmLocks: CrmLock[] = [];

  const cleanExpiredActiveViews = () => {
    const now = Date.now();
    crmActiveViews = crmActiveViews.filter((v) => now - v.lastActive < 8000);
  };

  app.post("/api/crm/heartbeat", (req, res) => {
    const { leadId, username, fullName, isEditing } = req.body;
    if (!leadId || !username) {
      return res.status(400).json({ error: "Missing leadId or username" });
    }
    cleanExpiredActiveViews();
    const existingIndex = crmActiveViews.findIndex(
      (v) => v.leadId === Number(leadId) && v.username === username
    );
    if (existingIndex !== -1) {
      crmActiveViews[existingIndex].lastActive = Date.now();
      crmActiveViews[existingIndex].isEditing = !!isEditing;
      crmActiveViews[existingIndex].fullName = fullName || username;
    } else {
      crmActiveViews.push({
        leadId: Number(leadId),
        username,
        fullName: fullName || username,
        isEditing: !!isEditing,
        lastActive: Date.now(),
      });
    }
    res.json({ success: true });
  });

  app.post("/api/crm/activity", (req, res) => {
    const { leadId, username, fullName } = req.body;
    if (!leadId || !username) {
      return res.status(400).json({ error: "Missing leadId or username" });
    }
    const existingIndex = crmLocks.findIndex((l) => l.leadId === Number(leadId));
    if (existingIndex !== -1) {
      crmLocks[existingIndex] = {
        leadId: Number(leadId),
        username,
        fullName: fullName || username,
        timestamp: Date.now(),
      };
    } else {
      crmLocks.push({
        leadId: Number(leadId),
        username,
        fullName: fullName || username,
        timestamp: Date.now(),
      });
    }
    res.json({ success: true });
  });

  app.get("/api/crm/status", (_req, res) => {
    cleanExpiredActiveViews();
    res.json({ activeViews: crmActiveViews, locks: crmLocks });
  });

  app.post("/api/crm/clear-lock", (req, res) => {
    const { leadId } = req.body;
    if (!leadId) {
      return res.status(400).json({ error: "Missing leadId" });
    }
    crmLocks = crmLocks.filter((l) => l.leadId !== Number(leadId));
    res.json({ success: true, locks: crmLocks });
  });

  app.post("/api/crm/clear-all-locks", (_req, res) => {
    crmLocks = [];
    res.json({ success: true });
  });

  // AI Ad Copy endpoint (gracefully returns clear message on air-gapped intranet)
  app.post("/api/generate-ad", async (req, res) => {
    try {
      const apiKey = process.env.LIARA_API_KEY || "";
      if (!apiKey) {
        return res.status(503).json({
          error:
            "سرویس هوش مصنوعی در حالت اینترانت مستقل پیکربندی نشده است. برای فعال‌سازی، متغیر محیطی LIARA_API_KEY را تنظیم کنید.",
        });
      }

      const aiEndpoint =
        process.env.LIARA_AI_URL ||
        "https://ai.liara.ir/api/683580a8fe913a5ae3e52a34/v1/chat/completions";
      const { model_name, targetType, customKeywords, companyDetails } = req.body;

      const systemInstruction =
        "شما یک کارشناس ارشد بازاریابی دیجیتال، نویسنده تبلیغات خلاق و متخصص فروش خودرو (به‌ویژه برندهای کرمان موتور، مدیران خودرو، بهمن موتور، فردا موتور و غیره) هستید که به بازار ایران، اصطلاحات خودرویی و نحوه نگارش جذاب مسلط است. زبان پاسخ حتما روان، جذاب و فارسی باشد.";

      const prompt = `یک متن جذاب و خلاقانه برای ${targetType === "divar" ? "آگهی سایت دیوار" : targetType === "instagram" ? "کپشن پست اینستاگرام" : "پیامک تبلیغاتی (SMS)"} بنویس.
مدل خودرو: ${model_name}
${customKeywords ? `کلیدواژه‌ها یا نکات خاص: ${customKeywords}` : ""}
${companyDetails ? `اطلاعات تماس یا شرکت: ${companyDetails}` : ""}

قوانین نگارش:
۱. برای دیوار: دارای یک عنوان بسیار جذاب و مهیج در اول متن، لیست مشخصات کلیدی به همراه وضعیت سند، حواله یا تحویل، و بخش دعوت به تماس با لحن حرفه‌ای و رسمی متمایز.
۲. برای اینستاگرام: دارای یک شروع طوفانی و جذاب برای قلاب کردن مخاطب (Hook)، توضیح کوتاه امکانات و جذابیت‌های خودرو، استفاده از ایموجی‌های مرتبط و پر انرژی، و هشتگ‌های پربازدید خودرویی ایرانی در انتهای متن.
۳. برای پیامک: متنی بسیار کوتاه، تاثیرگذار، خلاصه و همراه با دعوت به اقدام صریح (مثلا تماس با شماره یا مراجعه حضوری) که در قالب یک پیامک قرار بگیرد.

تمامی پاسخ‌ها کاملا خلاقانه، حرفه‌ای، دارای فضابندی مناسب و به شکل تمیز و خوانا مرتب شده باشند.`;

      const response = await fetch(aiEndpoint, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${apiKey}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          model: process.env.LIARA_AI_MODEL || "google/gemini-2.0-flash-lite-001",
          messages: [
            { role: "system", content: systemInstruction },
            { role: "user", content: prompt },
          ],
        }),
      });

      if (!response.ok) {
        const errText = await response.text();
        throw new Error(`خطای سرور هوش مصنوعی: ${errText}`);
      }

      const responseData = await response.json();
      const text = responseData.choices?.[0]?.message?.content || "";
      res.json({ result: text });
    } catch (error: any) {
      console.error("AI API Error:", error);
      res.status(500).json({
        error:
          error.message || "خطایی در پردازش درخواست توسط هوش مصنوعی رخ داد.",
      });
    }
  });

  // --- Call Logs (Persisted to DATA_DIR) ---
  const isDuplicateLog = (log1: any, log2: any) => {
    if (!log1 || !log2) return false;
    const num1 = String(log1.customerNumber || "").trim().replace(/[\s\-+]/g, "");
    const num2 = String(log2.customerNumber || "").trim().replace(/[\s\-+]/g, "");
    const last10_1 = num1.length >= 10 ? num1.substring(num1.length - 10) : num1;
    const last10_2 = num2.length >= 10 ? num2.substring(num2.length - 10) : num2;
    const ts1 = String(log1.timestamp || "").trim().replace("T", " ").substring(0, 16);
    const ts2 = String(log2.timestamp || "").trim().replace("T", " ").substring(0, 16);
    const type1 = String(log1.callType || "").toUpperCase();
    const type2 = String(log2.callType || "").toUpperCase();
    return last10_1 === last10_2 && ts1 === ts2 && type1 === type2;
  };

  const getCallLogsHandler = (_req: express.Request, res: express.Response) => {
    res.json(inMemoryCallLogs);
  };
  const createCallLogHandler = (req: express.Request, res: express.Response) => {
    const log = req.body;
    const existing = inMemoryCallLogs.find((item) => isDuplicateLog(item, log));
    if (existing) return res.status(200).json(existing);
    if (!log.id) {
      log.id = `call-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`;
    }
    inMemoryCallLogs.unshift(log);
    schedulePersist();
    res.status(201).json(log);
  };
  const updateCallLogHandler = (req: express.Request, res: express.Response) => {
    const log = req.body;
    const index = inMemoryCallLogs.findIndex((item) => item.id === log.id);
    if (index !== -1) {
      inMemoryCallLogs[index] = { ...inMemoryCallLogs[index], ...log };
      schedulePersist();
      res.json(inMemoryCallLogs[index]);
    } else {
      res.status(404).json({ error: "گزارش تماس یافت نشد" });
    }
  };

  app.get("/calllog", getCallLogsHandler);
  app.post("/calllog", createCallLogHandler);
  app.put("/calllog", updateCallLogHandler);
  app.get("/api/calllog", getCallLogsHandler);
  app.post("/api/calllog", createCallLogHandler);
  app.put("/api/calllog", updateCallLogHandler);

  // --- Salary Advance Requests (Persisted to DATA_DIR) ---
  const getSalaryAdvances = (_req: express.Request, res: express.Response) => {
    res.json(inMemorySalaryAdvances);
  };
  const createSalaryAdvance = (req: express.Request, res: express.Response) => {
    const item = req.body;
    if (!item.id) item.id = Date.now();
    inMemorySalaryAdvances.unshift(item);
    schedulePersist();
    res.status(201).json(item);
  };
  const updateSalaryAdvance = (req: express.Request, res: express.Response) => {
    const item = req.body;
    const index = inMemorySalaryAdvances.findIndex((x) => x.id === Number(item.id));
    if (index !== -1) {
      inMemorySalaryAdvances[index] = { ...inMemorySalaryAdvances[index], ...item };
      schedulePersist();
      res.json(inMemorySalaryAdvances[index]);
    } else {
      res.status(404).json({ error: "درخواست مساعده یافت نشد" });
    }
  };
  const deleteSalaryAdvance = (req: express.Request, res: express.Response) => {
    const { id } = req.body;
    const initialLength = inMemorySalaryAdvances.length;
    inMemorySalaryAdvances = inMemorySalaryAdvances.filter((x) => x.id !== Number(id));
    if (inMemorySalaryAdvances.length < initialLength) {
      schedulePersist();
      res.json({ success: true });
    } else {
      res.status(404).json({ error: "درخواست مساعده یافت نشد" });
    }
  };

  app.get("/SalaryAdvance", getSalaryAdvances);
  app.post("/SalaryAdvance", createSalaryAdvance);
  app.put("/SalaryAdvance", updateSalaryAdvance);
  app.delete("/SalaryAdvance", deleteSalaryAdvance);
  app.get("/api/SalaryAdvance", getSalaryAdvances);
  app.post("/api/SalaryAdvance", createSalaryAdvance);
  app.put("/api/SalaryAdvance", updateSalaryAdvance);
  app.delete("/api/SalaryAdvance", deleteSalaryAdvance);

  // --- Leave Requests (Persisted to DATA_DIR) ---
  const getLeaveRequests = (_req: express.Request, res: express.Response) => {
    res.json(inMemoryLeaveRequests);
  };
  const createLeaveRequest = (req: express.Request, res: express.Response) => {
    const item = req.body;
    if (!item.id) item.id = Date.now();
    inMemoryLeaveRequests.unshift(item as ServerLeaveRequest);
    schedulePersist();
    res.status(201).json(item);
  };
  const updateLeaveRequest = (req: express.Request, res: express.Response) => {
    const item = req.body;
    const index = inMemoryLeaveRequests.findIndex((x) => x.id === Number(item.id));
    if (index !== -1) {
      inMemoryLeaveRequests[index] = { ...inMemoryLeaveRequests[index], ...item };
      schedulePersist();
      res.json(inMemoryLeaveRequests[index]);
    } else {
      res.status(404).json({ error: "درخواست مرخصی یافت نشد" });
    }
  };
  const deleteLeaveRequest = (req: express.Request, res: express.Response) => {
    const { id } = req.body;
    const initialLength = inMemoryLeaveRequests.length;
    inMemoryLeaveRequests = inMemoryLeaveRequests.filter((x) => x.id !== Number(id));
    if (inMemoryLeaveRequests.length < initialLength) {
      schedulePersist();
      res.json({ success: true });
    } else {
      res.status(404).json({ error: "درخواست مرخصی یافت نشد" });
    }
  };

  app.get("/LeaveReguests", getLeaveRequests);
  app.post("/LeaveReguests", createLeaveRequest);
  app.put("/LeaveReguests", updateLeaveRequest);
  app.delete("/LeaveReguests", deleteLeaveRequest);
  app.get("/api/LeaveReguests", getLeaveRequests);
  app.post("/api/LeaveReguests", createLeaveRequest);
  app.put("/api/LeaveReguests", updateLeaveRequest);
  app.delete("/api/LeaveReguests", deleteLeaveRequest);

  // --- Password Reset Requests (Persisted to DATA_DIR, works before login) ---
  app.get("/api/password-reset-requests", (_req, res) => {
    res.json(inMemoryPasswordResetRequests);
  });

  app.post("/api/password-reset-requests", (req, res) => {
    const body = req.body || {};
    const username = String(body.username || "").trim();
    if (!username) {
      return res.status(400).json({ error: "نام کاربری الزامی است." });
    }
    const id = String(body.id || `pwd_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`);
    const trackingCode = String(
      body.trackingCode || `PR-${String(Date.now()).slice(-6)}`
    );
    const newReq: ServerPasswordResetRequest = {
      id,
      username,
      fullName: body.fullName ? String(body.fullName).trim() : undefined,
      contactInfo: body.contactInfo ? String(body.contactInfo).trim() : undefined,
      reason: body.reason ? String(body.reason).trim() : undefined,
      status: "PENDING",
      requestedAt: body.requestedAt || new Date().toISOString(),
      trackingCode,
    };
    inMemoryPasswordResetRequests = [
      newReq,
      ...inMemoryPasswordResetRequests.filter((x) => x.id !== id),
    ];
    schedulePersist();
    res.status(201).json(newReq);
  });

  app.patch("/api/password-reset-requests/:id", (req, res) => {
    const { id } = req.params;
    const idx = inMemoryPasswordResetRequests.findIndex((x) => x.id === id);
    if (idx === -1) {
      return res.status(404).json({ error: "درخواست یافت نشد." });
    }
    const body = req.body || {};
    inMemoryPasswordResetRequests[idx] = {
      ...inMemoryPasswordResetRequests[idx],
      status: body.status || inMemoryPasswordResetRequests[idx].status,
      resolvedAt: body.resolvedAt || new Date().toISOString(),
      resolvedBy: body.resolvedBy || inMemoryPasswordResetRequests[idx].resolvedBy,
      adminNote: body.adminNote !== undefined ? body.adminNote : inMemoryPasswordResetRequests[idx].adminNote,
    };
    schedulePersist();
    res.json(inMemoryPasswordResetRequests[idx]);
  });

  app.delete("/api/password-reset-requests/:id", (req, res) => {
    const { id } = req.params;
    const before = inMemoryPasswordResetRequests.length;
    inMemoryPasswordResetRequests = inMemoryPasswordResetRequests.filter((x) => x.id !== id);
    if (inMemoryPasswordResetRequests.length < before) {
      schedulePersist();
      res.json({ success: true });
    } else {
      res.status(404).json({ error: "درخواست یافت نشد." });
    }
  });

  // Never let unmatched /api/* routes fall through to Vite/SPA index.html
  app.use("/api", (req, res) => {
    res.status(404).json({
      error: `مسیر API یافت نشد: ${req.originalUrl}`,
    });
  });

  // Ensure errors on /api/* (e.g. malformed JSON body) always return JSON, never HTML
  app.use((err: any, req: express.Request, res: express.Response, next: express.NextFunction) => {
    if (req.path.startsWith("/api/") || req.path === "/api") {
      const status = Number(err?.status || err?.statusCode || 500);
      return res.status(status).json({
        error: err?.message || "خطای داخلی سرور در پردازش درخواست",
      });
    }
    next(err);
  });

  // Vite middleware (development only — dynamically imported so production needs zero devDependencies!)
  if (!isProd) {
    const { createServer: createViteServer } = await import("vite");
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa",
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.join(process.cwd(), "dist");
    app.use(
      express.static(distPath, {
        maxAge: "7d",
        setHeaders: (res, filePath) => {
          if (filePath.endsWith("index.html") || filePath.endsWith("service-worker.js") || filePath.endsWith("runtime-config.js")) {
            res.setHeader("Cache-Control", "no-store");
          }
        },
      })
    );
    // Express 5 compatible SPA fallback (avoids path-to-regexp v8 "*" crash)
    app.use((req, res, next) => {
      if (req.method !== "GET" && req.method !== "HEAD") return next();
      if (req.path.startsWith("/api/")) return next();
      res.setHeader("Cache-Control", "no-store");
      res.sendFile(path.join(distPath, "index.html"));
    });
  }

  const server = app.listen(PORT, HOST, () => {
    const lanUrls = getLanAddresses(PORT);
    console.log("=====================================================");
    console.log(`AutoLead Server (${isProd ? "PRODUCTION / STANDALONE" : "DEV"})`);
    console.log(`Local:    http://localhost:${PORT}`);
    if (lanUrls.length > 0) {
      lanUrls.forEach((u) => console.log(`Intranet: ${u}`));
    }
    console.log(`API:      ${apiBaseUrl}${enableProxy ? " (via /api/proxy)" : ""}`);
    console.log(`Data Dir: ${dataDir}`);
    console.log("=====================================================");
  });

  const handleShutdown = () => {
    if (saveTimer) clearTimeout(saveTimer);
    flushStateNow();
    server.close(() => process.exit(0));
  };
  process.on("SIGINT", handleShutdown);
  process.on("SIGTERM", handleShutdown);
}

startServer();
