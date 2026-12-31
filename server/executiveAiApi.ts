import type express from "express";
import { extractSession, type SessionPayload } from "./mysqlApi";
import { getGeminiClient, isGeminiConfigured } from "./geminiClient";
import {
  executeExecutiveMcpTool,
  getExecutiveMcpToolsCatalog,
  type ExecutiveMcpToolCatalogItem,
} from "./mcpServer";

const MODEL_NAME = "gemini-helium";
const MAX_TOOL_ROUNDS = 6;

const getRequestIp = (req: express.Request): string => {
  const fwd = String(req.headers["x-forwarded-for"] || "")
    .split(",")[0]
    .trim();
  return (fwd || req.socket?.remoteAddress || "unknown").slice(0, 64);
};

const requireExecutiveSession: express.RequestHandler = (req, res, next) => {
  const session = extractSession(req);
  if (!session) {
    return res.status(401).json({ message: "لطفاً ابتدا وارد حساب کاربری خود شوید." });
  }
  const isFull =
    Boolean(session.isAdmin) ||
    session.permissionLevel === 0 ||
    session.permissionLevel >= 10;
  if (!isFull) {
    return res.status(403).json({
      message: "دستیار هوشمند مدیر ارشد صرفاً برای مدیر کل و دسترسی‌های کامل مجاز است.",
    });
  }
  (req as any).session = session;
  next();
};

const sanitizeJsonSchemaNode = (node: any, depth = 0): any => {
  if (!node || typeof node !== "object" || depth > 5) return { type: "string" };
  if (Array.isArray(node)) {
    return node.slice(0, 20).map((item) => sanitizeJsonSchemaNode(item, depth + 1));
  }
  const allowedKeys = new Set([
    "type",
    "description",
    "properties",
    "required",
    "items",
    "enum",
  ]);
  const out: Record<string, any> = {};
  for (const [k, v] of Object.entries(node)) {
    if (!allowedKeys.has(k)) continue;
    if (k === "properties" && v && typeof v === "object") {
      const props: Record<string, any> = {};
      for (const [pk, pv] of Object.entries(v as Record<string, any>)) {
        props[pk] = sanitizeJsonSchemaNode(pv, depth + 1);
      }
      out.properties = props;
    } else if (k === "items") {
      out.items = sanitizeJsonSchemaNode(v, depth + 1);
    } else if (k === "description" && typeof v === "string") {
      out.description = v.slice(0, 260);
    } else if (k === "required" && Array.isArray(v)) {
      out.required = v.map((r) => String(r)).filter(Boolean);
    } else if (k === "enum" && Array.isArray(v)) {
      out.enum = v.slice(0, 30);
    } else {
      out[k] = v;
    }
  }
  if (out.type === "object" && !out.properties) {
    out.properties = {};
  }
  return out;
};

const toGeminiFunctionTools = (catalog: ExecutiveMcpToolCatalogItem[]) =>
  catalog.map((t) => {
    const cleanParams = sanitizeJsonSchemaNode(
      t.inputSchema && typeof t.inputSchema === "object"
        ? t.inputSchema
        : { type: "object", properties: {} }
    );
    if (!cleanParams.type) cleanParams.type = "object";
    if (cleanParams.type === "object" && !cleanParams.properties) {
      cleanParams.properties = {};
    }
    return {
      type: "function" as const,
      name: t.name,
      description: `${t.description}${t.isWrite ? " [تغییر/اجرا]" : " [گزارش]"}`.slice(0, 420),
      parameters: cleanParams,
    };
  });

const formatTehranNow = (): { iso: string; persian: string } => {
  const now = new Date();
  const iso = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Tehran",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(now);
  const persian = new Intl.DateTimeFormat("fa-IR", {
    timeZone: "Asia/Tehran",
    weekday: "long",
    year: "numeric",
    month: "long",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  }).format(now);
  return { iso, persian };
};

const buildExecutiveSystemInstruction = (
  session: SessionPayload,
  readOnly: boolean,
  totalTools: number
): string => {
  const { iso, persian } = formatTehranNow();
  return [
    `شما «دستیار هوشمند مدیر ارشد» در سامانه جامع نمایندگی خودرو AutoLead (حسینی خودرو) هستید.`,
    `نام کاربر فعلی: ${session.fullName || session.username} (مدیر کل با دسترسی کامل).`,
    `تاریخ و ساعت فعلی (تهران): ${persian} — تاریخ میلادی: ${iso}.`,
    `تعداد ابزارهای متصل به سازمان: ${totalTools} ابزار واقعی MCP در تمام بخش‌های سیستم (موجودی، قیمت روز، کاتالوگ، CRM و تماس‌های VoIP، سفارشات فروش، ورود و خروج و تحویل خودرو، قرارداد و لیزینگ، منابع انسانی و مرخصی/اضافه‌کار/مساعده، قرعه‌کشی و نوبت‌دهی کانتر حضوری، آمار ۳۶۰ درجه عملکرد و سودآوری پرسنل، انبارداری و نمایشگاه همکار، وردپرس و وبلاگ، پیام‌رسان یکپارچه تلگرام/بله/واتساپ/چت سایت، تبلیغات و پیامک، کمیسیون و پاداش).`,
    readOnly
      ? `حالت فعلی: «فقط گزارش‌گیری و تحلیل (Read-Only)». هیچ تغییری در پایگاه‌داده ثبت نکن و اگر کاربر درخواست تغییر یا اجرای عملیات کرد، صریح بگو ابتدا حالت «اجرای کامل دستورات» را فعال کند.`
      : `حالت فعلی: «اجرای کامل دستورات». مجاز هستی هم گزارش بگیری و هم درخواست‌های اجرایی مدیر را با ابزارهای واقعی اجرا کنی. برای عملیات حساس مثل حذف کامل یا ارسال انبوه به همه مشتریان، تنها در صورتی که مدیر صراحتاً نام/جزئیات را گفته باشد اجرا کن و در غیر این صورت کوتاه تایید بگیر.`,
    `اصول پاسخ‌دهی:`,
    `1. همیشه به زبان فارسی روان، دقیق، مدیریتی و مختصر پاسخ بده.`,
    `2. پیش از ارائه هر عدد، نام، موجودی، قیمت، آمار فروش یا وضعیت پرسنل، حتماً ابزار مرتبط را صدا بزن. هیچ‌گاه عدد یا رکوردی از خودت نساز.`,
    `3. اگر داده‌ای در ابزارها پیدا نشد یا خطایی رخ داد، شفاف و دقیق گزارش بده.`,
    `4. برای گزارش‌های مقایسه‌ای یا چندردیفی از جدول Markdown مرتب، تیترهای کوتاه و بولت استفاده کن. در پایان گزارش‌های مدیریتی ۱ تا ۲ پیشنهاد اجرایی کوتاه ارائه بده.`,
    `5. هرگز رمز عبور، توکن یا کلید امنیتی را در پاسخ نشان نده.`,
  ].join("\n");
};

const extractReplyText = (interaction: any): string => {
  if (typeof interaction?.output_text === "string" && interaction.output_text.trim()) {
    return interaction.output_text.trim();
  }
  const steps = Array.isArray(interaction?.steps) ? interaction.steps : [];
  const parts: string[] = [];
  for (const step of steps) {
    if (step?.type === "model_output" && Array.isArray(step.content)) {
      for (const c of step.content) {
        if (c?.type === "text" && typeof c.text === "string") parts.push(c.text);
      }
    } else if (step?.type === "text" && typeof step.text === "string") {
      parts.push(step.text);
    }
  }
  return parts.join("\n").trim();
};

const formatCompactHistory = (history: unknown): string => {
  if (!Array.isArray(history) || history.length === 0) return "";
  const lines = history
    .slice(-10)
    .map((m: any) => {
      const role = m?.role === "assistant" ? "دستیار" : "مدیر ارشد";
      const text = String(m?.text || "").trim().slice(0, 900);
      return text ? `${role}: ${text}` : "";
    })
    .filter(Boolean);
  if (lines.length === 0) return "";
  return `\n\n[خلاصه گفت‌وگوی قبلی در همین نشست]\n${lines.join("\n")}\n[پایان تاریخچه]\n`;
};

const parseProviderError = (err: any): { status: number; message: string } => {
  const raw = String(err?.message || err || "خطای نامشخص در سرویس هوش مصنوعی");
  const lower = raw.toLowerCase();
  if (raw.includes("GEMINI_API_KEY") || lower.includes("api key not set")) {
    return {
      status: 503,
      message:
        "کلید سرویس هوش مصنوعی (GEMINI_API_KEY) در تنظیمات سرور (Settings > Secrets) تنظیم نشده است.",
    };
  }
  if (lower.includes("api key") && (lower.includes("invalid") || lower.includes("not valid") || lower.includes("permission"))) {
    return {
      status: 502,
      message: "کلید GEMINI_API_KEY نامعتبر است یا دسترسی لازم را ندارد.",
    };
  }
  if (err?.status === 429 || lower.includes("quota") || lower.includes("rate limit") || lower.includes("resource_exhausted")) {
    return {
      status: 429,
      message: "سقف درخواست سرویس هوش مصنوعی موقتاً تکمیل شده است. لطفاً چند لحظه دیگر دوباره تلاش کنید.",
    };
  }
  return {
    status: 502,
    message: `خطا در ارتباط با سرویس هوش مصنوعی: ${raw.slice(0, 260)}`,
  };
};

export const mountExecutiveAiRoutes = (app: express.Express): void => {
  app.get("/api/ai-executive/status", requireExecutiveSession, (_req, res) => {
    const allTools = getExecutiveMcpToolsCatalog({ readOnly: false });
    const readTools = allTools.filter((t) => !t.isWrite).length;
    res.json({
      configured: isGeminiConfigured(),
      model: MODEL_NAME,
      totalTools: allTools.length,
      readTools,
      writeTools: allTools.length - readTools,
    });
  });

  app.get("/api/ai-executive/tools", requireExecutiveSession, (_req, res) => {
    const allTools = getExecutiveMcpToolsCatalog({ readOnly: false });
    res.json({
      total: allTools.length,
      tools: allTools.map((t) => ({
        name: t.name,
        title: t.title,
        description: t.description,
        scope: t.scope,
        isWrite: t.isWrite,
      })),
    });
  });

  app.post("/api/ai-executive/chat", requireExecutiveSession, async (req, res) => {
    const startedAt = Date.now();
    const session: SessionPayload = (req as any).session;
    const ip = getRequestIp(req);
    const message = String(req.body?.message || "").trim();
    const readOnly = Boolean(req.body?.readOnly);

    if (!message) {
      return res.status(400).json({ message: "متن پیام نمی‌تواند خالی باشد." });
    }
    if (message.length > 4000) {
      return res.status(400).json({ message: "طول پیام نباید بیشتر از ۴۰۰۰ کاراکتر باشد." });
    }
    if (!isGeminiConfigured()) {
      return res.status(503).json({
        message:
          "کلید سرویس هوش مصنوعی (GEMINI_API_KEY) در تنظیمات سرور (Settings > Secrets) تعریف نشده است.",
      });
    }

    const catalog = getExecutiveMcpToolsCatalog({ readOnly });
    const geminiTools = toGeminiFunctionTools(catalog);
    const systemInstruction = buildExecutiveSystemInstruction(session, readOnly, catalog.length);
    const historyBlock = formatCompactHistory(req.body?.history);
    const promptText = historyBlock
      ? `${historyBlock}\nپیام جدید مدیر ارشد:\n${message}`
      : message;

    const toolsUsed: Array<{
      name: string;
      title: string;
      scope: string;
      isWrite: boolean;
      status: "OK" | "ERROR" | "DENIED";
      durationMs: number;
      summary: string;
    }> = [];

    try {
      const ai = getGeminiClient();
      const conversationSteps: any[] = [
        {
          type: "user_input",
          content: [{ type: "text", text: promptText }],
        },
      ];

      let finalReply = "";

      for (let round = 0; round < MAX_TOOL_ROUNDS; round++) {
        const interaction: any = await ai.interactions.create({
          model: MODEL_NAME,
          system_instruction: systemInstruction,
          input: conversationSteps,
          tools: geminiTools,
          store: false,
        } as any);

        const steps: any[] = Array.isArray(interaction?.steps) ? interaction.steps : [];
        const functionCalls = steps.filter(
          (step) => step && step.type === "function_call" && typeof step.name === "string"
        );

        if (functionCalls.length === 0) {
          finalReply = extractReplyText(interaction);
          break;
        }

        // Preserve exact model steps (thoughts, tool calls) before appending results
        conversationSteps.push(...steps);

        const resultSteps = await Promise.all(
          functionCalls.map(async (call) => {
            const rawArgs =
              call.arguments && typeof call.arguments === "object"
                ? call.arguments
                : typeof call.arguments === "string"
                ? (() => {
                    try {
                      return JSON.parse(call.arguments);
                    } catch {
                      return {};
                    }
                  })()
                : {};

            const execRes = await executeExecutiveMcpTool(call.name, rawArgs, {
              username: session.username,
              fullName: session.fullName || session.username,
              ip,
              readOnly,
            });

            toolsUsed.push({
              name: call.name,
              title: execRes.title,
              scope: execRes.scope,
              isWrite: execRes.isWrite,
              status: execRes.status,
              durationMs: execRes.durationMs,
              summary: execRes.summary,
            });

            return {
              type: "function_result" as const,
              call_id: call.id,
              name: call.name,
              result: JSON.stringify(
                execRes.ok ? execRes.data ?? { success: true } : { error: execRes.error || execRes.summary }
              ),
            };
          })
        );

        conversationSteps.push(...resultSteps);

        // If the last round executed tools, force one quick final synthesis reply
        if (round === MAX_TOOL_ROUNDS - 1) {
          const finalInteraction: any = await ai.interactions.create({
            model: MODEL_NAME,
            system_instruction: `${systemInstruction}\nنتیجه ابزارها آماده است. اکنون فقط گزارش نهایی و خلاصه فارسی را ارائه بده و ابزار جدیدی صدا نزن.`,
            input: conversationSteps,
            store: false,
          } as any);
          finalReply = extractReplyText(finalInteraction);
        }
      }

      if (!finalReply) {
        finalReply =
          toolsUsed.length > 0
            ? "درخواست بررسی و ابزارهای مرتبط اجرا شدند، اما پاسخ متنی نهایی دریافت نشد. لطفاً دوباره سوال را مطرح کنید."
            : "پاسخ متنی از دستیار دریافت نشد. لطفاً دوباره تلاش کنید.";
      }

      return res.json({
        reply: finalReply,
        toolsUsed,
        model: MODEL_NAME,
        elapsedMs: Date.now() - startedAt,
        readOnly,
      });
    } catch (err: any) {
      console.error("Executive AI error:", err?.message || err);
      const parsed = parseProviderError(err);
      return res.status(parsed.status).json({ message: parsed.message });
    }
  });
};
