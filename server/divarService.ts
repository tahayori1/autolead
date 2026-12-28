import type { IncomingMessage, ServerResponse } from "node:http";

export interface DivarApiResponse {
  status: number;
  body: Record<string, any>;
}

const MAJOR_CITY_ORDER = [
  "تهران", "شیراز", "مشهد", "اصفهان", "کرج", "تبریز", "قم", "اهواز",
  "کرمانشاه", "ارومیه", "رشت", "زاهدان", "همدان", "کرمان", "یزد", "اردبیل",
  "بندرعباس", "اراک", "اسلام‌شهر", "زنجان", "سنندج", "قزوین", "خرم‌آباد",
  "گرگان", "ساری", "کاشان", "بابل", "نیشابور", "دزفول", "بوشهر", "بیرجند",
  "بجنورد", "آمل", "آبادان", "قائم‌شهر", "سمنان", "شهرکرد", "ایلام", "یاسوج",
];

const FALLBACK_CITIES = [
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
];

const USER_AGENT =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36";

let cachedDivarCities: Array<{ id: string; name: string; slug: string }> | null = null;
let cachedDivarCitiesAt = 0;
const divarSearchCache = new Map<string, { at: number; payload: any }>();
const divarPostDetailCache = new Map<string, { at: number; payload: any }>();

const divarFaToEn = (s: unknown): string =>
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

export async function getDivarCities(rawQuery = ""): Promise<DivarApiResponse> {
  try {
    const now = Date.now();
    if (!cachedDivarCities || now - cachedDivarCitiesAt > 12 * 60 * 60 * 1000) {
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), 12000);
      const r = await fetch("https://api.divar.ir/v8/places/cities", {
        headers: { "User-Agent": USER_AGENT },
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

    const q = String(rawQuery || "").trim().toLowerCase();
    const filtered = q
      ? cachedDivarCities.filter(
          (c) => c.name.toLowerCase().includes(q) || c.slug.toLowerCase().includes(q)
        )
      : cachedDivarCities;

    return {
      status: 200,
      body: {
        cities: filtered.slice(0, q ? 80 : 1200),
        total: cachedDivarCities.length,
      },
    };
  } catch (err: any) {
    console.error("Divar cities error:", err?.message || err);
    return {
      status: 502,
      body: {
        error: "خطا در دریافت فهرست شهرهای دیوار",
        cities: FALLBACK_CITIES,
      },
    };
  }
}

export async function searchDivarListings(params: URLSearchParams): Promise<DivarApiResponse> {
  try {
    const q = String(params.get("q") || "").trim().slice(0, 120);
    const cityId = String(params.get("cityId") || "all").trim();
    const condition = String(params.get("condition") || "all").trim();
    const sellerType = String(params.get("sellerType") || "all").trim();

    const parseIntOpt = (val: string | null, min: number, max: number): number | null => {
      const s = divarFaToEn(val).replace(/[^\d]/g, "");
      if (!s) return null;
      const n = Number(s);
      if (!Number.isFinite(n) || n < min || n > max) return null;
      return Math.round(n);
    };

    const yearMin = parseIntOpt(params.get("yearMin"), 1360, 1407);
    const yearMax = parseIntOpt(params.get("yearMax"), 1360, 1407);
    const mileageMin = parseIntOpt(params.get("mileageMin"), 0, 2_000_000);
    const mileageMax = parseIntOpt(params.get("mileageMax"), 0, 2_000_000);
    const pagesToFetch = Math.min(Math.max(parseIntOpt(params.get("pages"), 1, 3) || 2, 1), 3);
    const startPage = Math.min(Math.max(parseIntOpt(params.get("page"), 1, 10) || 1, 1), 10);

    if (cityId !== "all" && !/^\d{1,6}$/.test(cityId)) {
      return { status: 400, body: { error: "شناسه شهر نامعتبر است." } };
    }
    if (!["all", "zero", "used"].includes(condition)) {
      return { status: 400, body: { error: "وضعیت کارکرد نامعتبر است." } };
    }
    if (!["all", "personal", "showroom"].includes(sellerType)) {
      return { status: 400, body: { error: "نوع فروشنده نامعتبر است." } };
    }

    const cacheKey = JSON.stringify({
      q, cityId, condition, sellerType, yearMin, yearMax, mileageMin, mileageMax, startPage, pagesToFetch,
    });
    const cached = divarSearchCache.get(cacheKey);
    if (cached && Date.now() - cached.at < 45_000) {
      return { status: 200, body: cached.payload };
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
          "User-Agent": USER_AGENT,
          "Accept-Language": "fa-IR,fa;q=0.9,en;q=0.8",
        },
        body: JSON.stringify(body),
        signal: ctrl.signal,
      });
      clearTimeout(timer);

      if (!upstream.ok) {
        if (i === 0) {
          return {
            status: upstream.status,
            body: { error: `دیوار پاسخ ناموفق برگرداند (HTTP ${upstream.status}).` },
          };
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

    if (divarSearchCache.size > 120) {
      const oldestKey = divarSearchCache.keys().next().value;
      if (oldestKey) divarSearchCache.delete(oldestKey);
    }
    divarSearchCache.set(cacheKey, { at: Date.now(), payload });

    return { status: 200, body: payload };
  } catch (err: any) {
    console.error("Divar search error:", err?.message || err);
    return {
      status: 502,
      body: {
        error: "خطا در استعلام زنده از سایت دیوار. لطفاً چند لحظه بعد دوباره تلاش کنید.",
      },
    };
  }
}

export async function getDivarPostDetail(rawToken: string): Promise<DivarApiResponse> {
  try {
    const token = String(rawToken || "").trim();
    if (!/^[a-zA-Z0-9_-]{4,24}$/.test(token)) {
      return { status: 400, body: { error: "شناسه آگهی دیوار نامعتبر است." } };
    }

    const cached = divarPostDetailCache.get(token);
    if (cached && Date.now() - cached.at < 5 * 60 * 1000) {
      return { status: 200, body: cached.payload };
    }

    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 14000);
    const upstream = await fetch(`https://api.divar.ir/v8/posts-v2/web/${token}`, {
      headers: {
        "User-Agent": USER_AGENT,
        "Accept-Language": "fa-IR,fa;q=0.9,en;q=0.8",
      },
      signal: ctrl.signal,
    });
    clearTimeout(timer);

    if (upstream.status === 404) {
      return { status: 404, body: { error: "این آگهی در دیوار حذف شده یا منقضی شده است." } };
    }
    if (!upstream.ok) {
      return {
        status: upstream.status,
        body: { error: `دیوار پاسخ ناموفق برگرداند (HTTP ${upstream.status}).` },
      };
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
    const socialRegex =
      /(?:https?:\/\/)?(?:t\.me|telegram\.me|instagram\.com|wa\.me|whatsapp\.com)\/[a-zA-Z0-9_.-]+|@[a-zA-Z][a-zA-Z0-9_.]{3,28}/gi;
    for (const m of descNormalized.matchAll(socialRegex)) {
      const handle = m[0].trim();
      if (handle) socialSet.add(handle);
    }

    const descLines = description
      .split(/\n+/)
      .map((l) => l.trim())
      .filter(Boolean);
    const showroomLine =
      descLines.find(
        (l) =>
          /(اتو\s*گالری|نمایشگاه\s*اتومبیل|نمایشگاه\s*خودرو|گالری\s*اتومبیل|نمایشگاه)/.test(l) &&
          l.length <= 90
      ) || "";
    const addressLine =
      descLines.find(
        (l) =>
          /(آدرس|نشانی|محل\s*بازدید|بازدید\s*در|خیابان|بلوار|میدان|چهارراه)/.test(l) &&
          l.length <= 140
      ) || "";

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

    return { status: 200, body: payload };
  } catch (err: any) {
    console.error("Divar post detail error:", err?.message || err);
    return {
      status: 502,
      body: { error: "خطا در دریافت مشخصات کامل آگهی از دیوار." },
    };
  }
}

const sendJson = (res: ServerResponse, status: number, body: Record<string, any>): void => {
  res.statusCode = status;
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.setHeader("Cache-Control", "no-store");
  res.end(JSON.stringify(body));
};

/**
 * Pure Node HTTP middleware handler (no Express dependency).
 * Used by Vite's configureServer / configurePreviewServer so `npx vite` and `npm run preview`
 * also serve live JSON for /api/divar/* instead of falling back to index.html.
 */
export async function handleDivarNodeRequest(
  req: IncomingMessage,
  res: ServerResponse
): Promise<boolean> {
  if (!req.url || !req.url.startsWith("/api/divar/")) return false;
  if (req.method !== "GET" && req.method !== "HEAD") {
    sendJson(res, 405, { error: "متد درخواست مجاز نیست." });
    return true;
  }

  let parsedUrl: URL;
  try {
    parsedUrl = new URL(req.url, "http://localhost");
  } catch {
    sendJson(res, 400, { error: "آدرس درخواست نامعتبر است." });
    return true;
  }

  const pathname = parsedUrl.pathname;

  if (pathname === "/api/divar/cities") {
    const result = await getDivarCities(parsedUrl.searchParams.get("q") || "");
    sendJson(res, result.status, result.body);
    return true;
  }

  if (pathname === "/api/divar/search") {
    const result = await searchDivarListings(parsedUrl.searchParams);
    sendJson(res, result.status, result.body);
    return true;
  }

  const postMatch = pathname.match(/^\/api\/divar\/post\/([^/]+)$/);
  if (postMatch) {
    let token = postMatch[1];
    try {
      token = decodeURIComponent(token);
    } catch {
      sendJson(res, 400, { error: "شناسه آگهی دیوار نامعتبر است." });
      return true;
    }
    const result = await getDivarPostDetail(token);
    sendJson(res, result.status, result.body);
    return true;
  }

  sendJson(res, 404, { error: `مسیر API دیوار یافت نشد: ${pathname}` });
  return true;
}
