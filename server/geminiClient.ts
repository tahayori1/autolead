import { GoogleGenAI } from "@google/genai";
import {
  callOpenAiCompatibleChat,
  getActiveCustomAiProfile,
} from "./aiProviderService";

const MODEL_NAME = "gemini-helium";

let cachedClient: GoogleGenAI | null = null;
let cachedApiKey = "";

export const isGeminiConfigured = (): boolean => {
  return Boolean(String(process.env.GEMINI_API_KEY || "").trim());
};

export const getGeminiClient = (): GoogleGenAI => {
  const apiKey = String(process.env.GEMINI_API_KEY || "").trim();
  if (!apiKey) {
    throw new Error(
      "کلید سرویس هوش مصنوعی (GEMINI_API_KEY) در تنظیمات سرور (Secrets) تعریف نشده است."
    );
  }
  if (!cachedClient || cachedApiKey !== apiKey) {
    cachedClient = new GoogleGenAI({
      apiKey,
      httpOptions: {
        headers: {
          "User-Agent": "aistudio-build",
        },
      },
    });
    cachedApiKey = apiKey;
  }
  return cachedClient;
};

const extractJson = <T>(raw: string | undefined): T => {
  const text = String(raw || "").trim();
  if (!text) {
    throw new Error("پاسخ خالی از سرویس هوش مصنوعی دریافت شد.");
  }
  const cleaned = text
    .replace(/^```json\s*/i, "")
    .replace(/^```\s*/i, "")
    .replace(/\s*```$/i, "")
    .trim();
  return JSON.parse(cleaned) as T;
};

export interface SmartReplyInput {
  userMessage: string;
  channel: string;
  senderName?: string;
  systemPrompt?: string;
  inventoryContext?: string;
  pricesContext?: string;
  recentHistory?: Array<{ direction: "in" | "out"; text: string }>;
}

export const generateSmartAutoReply = async (
  input: SmartReplyInput
): Promise<string> => {
  const customProfile = await getActiveCustomAiProfile().catch(() => null);
  if (customProfile && customProfile.baseUrl && customProfile.model) {
    const sysParts: string[] = [
      input.systemPrompt?.trim() ||
        "شما دستیار فروش هوشمند و محترمانه سامانه AutoLead (نمایندگی فروش خودرو) هستید. به زبان فارسی روان، دقیق، کوتاه و حرفه‌ای پاسخ دهید. فقط بر اساس اطلاعات موجودی و قیمت‌های ارائه‌شده صحبت کنید و اگر قیمتی موجود نیست از مشتری بخواهید شماره تماس خود را بگذارد یا با کارشناس فروش هماهنگ شود.",
    ];
    if (input.inventoryContext?.trim()) {
      sysParts.push(`\n--- لیست موجودی و شرایط فروش فعلی ---\n${input.inventoryContext.trim()}`);
    }
    if (input.pricesContext?.trim()) {
      sysParts.push(`\n--- آخرین قیمت‌های بازار خودرو ---\n${input.pricesContext.trim()}`);
    }
    const histText = (input.recentHistory || [])
      .slice(-8)
      .map((m) => `${m.direction === "in" ? "مشتری" : "پاسخگویی"}: ${m.text}`)
      .join("\n");
    const usrPrompt = [
      `کانال ارتباطی: ${input.channel}`,
      input.senderName ? `نام مخاطب: ${input.senderName}` : "",
      histText ? `سابقه اخیر گفتگو:\n${histText}` : "",
      `پیام جدید مشتری: ${input.userMessage}`,
      "پاسخ مناسب و کوتاه فارسی بنویسید (بدون مارک‌داون سنگین):",
    ]
      .filter(Boolean)
      .join("\n\n");
    const res = await callOpenAiCompatibleChat(
      { ...customProfile, supportsTools: false },
      {
        messages: [
          { role: "system", content: sysParts.join("\n") },
          { role: "user", content: usrPrompt },
        ],
      }
    );
    if (!res.content) throw new Error("پاسخ هوش مصنوعی سفارشی خالی بود.");
    return res.content;
  }

  const ai = getGeminiClient();

  const systemParts: string[] = [
    input.systemPrompt?.trim() ||
      "شما دستیار فروش هوشمند و محترمانه سامانه AutoLead (نمایندگی فروش خودرو) هستید. به زبان فارسی روان، دقیق، کوتاه و حرفه‌ای پاسخ دهید. فقط بر اساس اطلاعات موجودی و قیمت‌های ارائه‌شده صحبت کنید و اگر قیمتی موجود نیست از مشتری بخواهید شماره تماس خود را بگذارد یا با کارشناس فروش هماهنگ شود.",
  ];

  if (input.inventoryContext?.trim()) {
    systemParts.push(`\n--- لیست موجودی و شرایط فروش فعلی ---\n${input.inventoryContext.trim()}`);
  }
  if (input.pricesContext?.trim()) {
    systemParts.push(`\n--- آخرین قیمت‌های بازار خودرو ---\n${input.pricesContext.trim()}`);
  }

  const historyText = (input.recentHistory || [])
    .slice(-8)
    .map((m) => `${m.direction === "in" ? "مشتری" : "پاسخگویی"}: ${m.text}`)
    .join("\n");

  const prompt = [
    `کانال ارتباطی: ${input.channel}`,
    input.senderName ? `نام مخاطب: ${input.senderName}` : "",
    historyText ? `سابقه اخیر گفتگو:\n${historyText}` : "",
    `پیام جدید مشتری: ${input.userMessage}`,
    "پاسخ مناسب و کوتاه فارسی بنویسید (بدون مارک‌داون سنگین):",
  ]
    .filter(Boolean)
    .join("\n\n");

  const interaction = await ai.interactions.create({
    model: MODEL_NAME,
    system_instruction: systemParts.join("\n"),
    input: prompt,
    store: false,
  });

  const text = String(interaction.output_text || "").trim();
  if (!text) {
    throw new Error("پاسخ هوش مصنوعی خالی بود.");
  }
  return text;
};

export interface SeoAiFeedback {
  aiScoreAdjustment: number;
  strengths: string[];
  issues: string[];
  recommendations: string[];
  suggestedMetaDescription: string;
  suggestedTitle: string;
  focusKeywords: string[];
}

export const analyzePostSeoWithAi = async (input: {
  title: string;
  slug: string;
  excerpt: string;
  contentText: string;
  ruleScore: number;
  ruleFindings: string[];
}): Promise<SeoAiFeedback> => {
  const ai = getGeminiClient();

  const interaction = await ai.interactions.create({
    model: MODEL_NAME,
    system_instruction:
      "شما متخصص ارشد سئو محتوای فارسی در حوزه خودرو هستید. خروجی را دقیقاً مطابق اسکیمای JSON برگردانید.",
    input: [
      `عنوان مقاله: ${input.title}`,
      `نامک (Slug): ${input.slug}`,
      `چکیده فعلی: ${input.excerpt || "ندارد"}`,
      `نمره فنی فعلی (۰ تا ۱۰۰): ${input.ruleScore}`,
      `یافته‌های فنی:\n- ${input.ruleFindings.join("\n- ")}`,
      `متن مقاله (خلاصه‌شده تا ۶۰۰۰ کاراکتر):\n${input.contentText.slice(0, 6000)}`,
    ].join("\n\n"),
    response_format: {
      type: "text",
      mime_type: "application/json",
      schema: {
        type: "object",
        properties: {
          aiScoreAdjustment: {
            type: "integer",
            description: "تعدیل نمره سئو بین -10 تا +10 بر اساس کیفیت معنایی، عمق محتوا و نیت جستجو",
          },
          strengths: { type: "array", items: { type: "string" } },
          issues: { type: "array", items: { type: "string" } },
          recommendations: { type: "array", items: { type: "string" } },
          suggestedMetaDescription: { type: "string" },
          suggestedTitle: { type: "string" },
          focusKeywords: { type: "array", items: { type: "string" } },
        },
        required: [
          "aiScoreAdjustment",
          "strengths",
          "issues",
          "recommendations",
          "suggestedMetaDescription",
          "suggestedTitle",
          "focusKeywords",
        ],
      },
    },
    store: false,
  });

  return extractJson<SeoAiFeedback>(interaction.output_text);
};

export interface GeneratedCatalogArticle {
  title: string;
  slug: string;
  metaDescription: string;
  focusKeyword: string;
  contentHtml: string;
  summary: string;
  suggestedTags: string[];
  faqItems: Array<{ question: string; answer: string }>;
}

export const generateCarCatalogContent = async (input: {
  carName: string;
  brand?: string;
  category?: string;
  technicalSpecs?: string;
  comfortFeatures?: string;
  description?: string;
  priceInfo?: string;
  articleType: string;
  targetKeyword?: string;
  tone?: string;
}): Promise<GeneratedCatalogArticle> => {
  const ai = getGeminiClient();

  const interaction = await ai.interactions.create({
    model: MODEL_NAME,
    system_instruction:
      "شما سردبیر و متخصص تولید محتوای سئو شده خودرو به زبان فارسی هستید. محتوای جامع، خوانا، ساختاریافته با تگ‌های HTML امن (h2, h3, p, ul, li, strong, table) بدون تگ script یا style مخرب بنویسید و خروجی را فقط به صورت JSON برگردانید.",
    input: [
      `خودرو: ${input.carName}`,
      input.brand ? `برند: ${input.brand}` : "",
      input.category ? `کلاس / دسته‌بندی: ${input.category}` : "",
      `نوع مقاله درخواستی: ${input.articleType}`,
      input.targetKeyword ? `کلمه کلیدی هدف: ${input.targetKeyword}` : "",
      input.tone ? `لحن نوشتار: ${input.tone}` : "لحن: تخصصی، قابل اعتماد و فروش‌محور ملایم",
      input.priceInfo ? `اطلاعات قیمت/شرایط فروش فعلی:\n${input.priceInfo}` : "",
      input.technicalSpecs ? `مشخصات فنی واقعی کاتالوگ:\n${input.technicalSpecs.slice(0, 3500)}` : "",
      input.comfortFeatures ? `امکانات رفاهی واقعی کاتالوگ:\n${input.comfortFeatures.slice(0, 2500)}` : "",
      input.description ? `توضیحات کاتالوگ:\n${input.description.slice(0, 1500)}` : "",
      "مقاله‌ای بنویسید که واقعاً برای خریدار خودروی ایرانی کاربردی باشد، بخش مزایا/معایب، مشخصات کلیدی، سوالات متداول و دعوت به اقدام محترمانه در انتها داشته باشد.",
    ]
      .filter(Boolean)
      .join("\n\n"),
    response_format: {
      type: "text",
      mime_type: "application/json",
      schema: {
        type: "object",
        properties: {
          title: { type: "string" },
          slug: { type: "string" },
          metaDescription: { type: "string" },
          focusKeyword: { type: "string" },
          summary: { type: "string" },
          contentHtml: { type: "string" },
          suggestedTags: { type: "array", items: { type: "string" } },
          faqItems: {
            type: "array",
            items: {
              type: "object",
              properties: {
                question: { type: "string" },
                answer: { type: "string" },
              },
              required: ["question", "answer"],
            },
          },
        },
        required: [
          "title",
          "slug",
          "metaDescription",
          "focusKeyword",
          "summary",
          "contentHtml",
          "suggestedTags",
          "faqItems",
        ],
      },
    },
    store: false,
  });

  return extractJson<GeneratedCatalogArticle>(interaction.output_text);
};

export interface CompetitorAnalysisResult {
  summary: string;
  positioningComparison: Array<{
    aspect: string;
    competitorStrength: string;
    ourOpportunity: string;
  }>;
  contentFormatsToAdopt: string[];
  keywordOpportunities: string[];
  quickWins: string[];
  recommendedCampaignIdeas: string[];
}

export const analyzeCompetitorsWithAi = async (input: {
  ourSiteUrl: string;
  ourTopicsSummary: string;
  competitors: string[];
  marketFocus?: string;
}): Promise<CompetitorAnalysisResult> => {
  const ai = getGeminiClient();

  const interaction = await ai.interactions.create({
    model: MODEL_NAME,
    system_instruction:
      "شما استراتژیست ارشد بازاریابی دیجیتال و سئو در بازار خودرو ایران هستید. تحلیل دقیق، عملیاتی و مبتنی بر اطلاعات ارائه‌شده درباره رقبا ارائه دهید و فقط JSON برگردانید. اگر به محتوای زنده سایت رقیب دسترسی مستقیم ندارید، بر اساس شناخت بازار و تمرکز موضوعی تحلیل را با شفافیت ارائه دهید.",
    input: [
      `وب‌سایت ما: ${input.ourSiteUrl}`,
      `تمرکز بازار/هدف: ${input.marketFocus || "فروش نقدی و اقساطی خودروهای صفر و مونتاژی/وارداتی در ایران"}`,
      `رقبای معرفی‌شده:\n- ${input.competitors.join("\n- ")}`,
      `خلاصه محتوا و موضوعات فعلی سایت ما:\n${input.ourTopicsSummary.slice(0, 4000)}`,
    ].join("\n\n"),
    response_format: {
      type: "text",
      mime_type: "application/json",
      schema: {
        type: "object",
        properties: {
          summary: { type: "string" },
          positioningComparison: {
            type: "array",
            items: {
              type: "object",
              properties: {
                aspect: { type: "string" },
                competitorStrength: { type: "string" },
                ourOpportunity: { type: "string" },
              },
              required: ["aspect", "competitorStrength", "ourOpportunity"],
            },
          },
          contentFormatsToAdopt: { type: "array", items: { type: "string" } },
          keywordOpportunities: { type: "array", items: { type: "string" } },
          quickWins: { type: "array", items: { type: "string" } },
          recommendedCampaignIdeas: { type: "array", items: { type: "string" } },
        },
        required: [
          "summary",
          "positioningComparison",
          "contentFormatsToAdopt",
          "keywordOpportunities",
          "quickWins",
          "recommendedCampaignIdeas",
        ],
      },
    },
    store: false,
  });

  return extractJson<CompetitorAnalysisResult>(interaction.output_text);
};

export interface ContentGapResult {
  overview: string;
  coverageScore: number;
  missingCarTopics: Array<{
    carOrTopic: string;
    priority: "high" | "medium" | "low";
    reason: string;
    suggestedTitle: string;
    targetKeyword: string;
    contentType: string;
  }>;
  missingCategories: string[];
  refreshCandidates: Array<{
    existingTitle: string;
    suggestion: string;
  }>;
  editorialPlan30Days: string[];
}

export const findContentGapsWithAi = async (input: {
  catalogCars: string[];
  existingPostTitles: string[];
  existingCategories: string[];
  marketNotes?: string;
}): Promise<ContentGapResult> => {
  const ai = getGeminiClient();

  const interaction = await ai.interactions.create({
    model: MODEL_NAME,
    system_instruction:
      "شما مدیر محتوای سئو در حوزه خودرو هستید. فهرست خودروهای کاتالوگ را با مقالات و دسته‌بندی‌های فعلی سایت مقایسه کنید و شکاف‌های محتوایی (Content Gaps) اولویت‌بندی‌شده را دقیقاً مطابق اسکیمای JSON برگردانید.",
    input: [
      `خودروهای موجود در کاتالوگ اتولید (${input.catalogCars.length} مورد):\n${input.catalogCars.slice(0, 120).join("، ")}`,
      `دسته‌بندی‌های فعلی سایت:\n${input.existingCategories.slice(0, 80).join("، ") || "ثبت نشده"}`,
      `عناوین مقالات منتشرشده فعلی سایت (${input.existingPostTitles.length} مورد):\n- ${input.existingPostTitles.slice(0, 150).join("\n- ")}`,
      input.marketNotes ? `نکات یا اولویت‌های اضافی تیم:\n${input.marketNotes}` : "",
    ]
      .filter(Boolean)
      .join("\n\n"),
    response_format: {
      type: "text",
      mime_type: "application/json",
      schema: {
        type: "object",
        properties: {
          overview: { type: "string" },
          coverageScore: { type: "integer" },
          missingCarTopics: {
            type: "array",
            items: {
              type: "object",
              properties: {
                carOrTopic: { type: "string" },
                priority: { type: "string", enum: ["high", "medium", "low"] },
                reason: { type: "string" },
                suggestedTitle: { type: "string" },
                targetKeyword: { type: "string" },
                contentType: { type: "string" },
              },
              required: [
                "carOrTopic",
                "priority",
                "reason",
                "suggestedTitle",
                "targetKeyword",
                "contentType",
              ],
            },
          },
          missingCategories: { type: "array", items: { type: "string" } },
          refreshCandidates: {
            type: "array",
            items: {
              type: "object",
              properties: {
                existingTitle: { type: "string" },
                suggestion: { type: "string" },
              },
              required: ["existingTitle", "suggestion"],
            },
          },
          editorialPlan30Days: { type: "array", items: { type: "string" } },
        },
        required: [
          "overview",
          "coverageScore",
          "missingCarTopics",
          "missingCategories",
          "refreshCandidates",
          "editorialPlan30Days",
        ],
      },
    },
    store: false,
  });

  return extractJson<ContentGapResult>(interaction.output_text);
};
