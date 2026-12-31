import type express from "express";
import { extractSession, type SessionPayload } from "./mysqlApi";
import { getGeminiClient, isGeminiConfigured } from "./geminiClient";
import {
  executeExecutiveMcpTool,
  getExecutiveMcpToolsCatalog,
  isWriteMcpTool,
  type ExecutiveMcpToolCatalogItem,
} from "./mcpServer";
import {
  callOpenAiCompatibleChat,
  createAiProviderProfile,
  deleteAiProviderProfile,
  fetchCustomProviderModels,
  getActiveCustomAiProfile,
  getAiProviderState,
  resolveProfileForTesting,
  setActiveAiProvider,
  testCustomProviderConnection,
  updateAiProviderProfile,
  type OpenAiChatMessage,
  type OpenAiToolDef,
  type ResolvedCustomAiProfile,
} from "./aiProviderService";
import {
  deleteExecutiveMemory,
  loadExecutiveMemories,
  saveExecutiveMemory,
} from "./executiveMemoryService";
import {
  deleteExecutiveSkill,
  loadExecutiveSkills,
  saveExecutiveSkill,
} from "./executiveSkillsService";
import {
  loadExecutiveChatSessions,
  saveExecutiveChatSession,
  deleteExecutiveChatSession,
} from "./executiveChatHistoryService";

const GEMINI_MODEL_NAME = "gemini-helium";
const MAX_AGENT_ROUNDS = 10;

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

// Virtual Tool for Agent Self-Expansion of Memory & Skills during reasoning loop
const AGENT_SELF_EXPANSION_TOOLS: ExecutiveMcpToolCatalogItem[] = [
  {
    name: "agent_remember_fact",
    title: "ثبت خودکار حافظه و یادآوری جدید",
    description: "به ایجنت اجازه می‌دهد نکات، قیمت‌های کشف‌شده یا قوانین جدید را در حافظه بلندمدت ثبت کند تا در آینده فراموش نکند.",
    scope: "admin:write",
    isWrite: true,
    inputSchema: {
      type: "object",
      required: ["memoryKey", "content"],
      properties: {
        memoryKey: { type: "string", description: "کلید کوتاه یا موضوع حافظه" },
        content: { type: "string", description: "جزئیات کاملی که باید به خاطر سپرده شود" },
        category: { type: "string", description: "دسته‌بندی (pricing, sales, hr, general)" },
      },
    },
  },
  {
    name: "agent_create_skill",
    title: "ساخت و افزودن مهارت (Skill) جدید",
    description: "به ایجنت اجازه می‌دهد برای وظایف جدید تخصصی، دستورالعمل و مهارت جدیدی به مجموعه مهارت‌های خود اضافه کند.",
    scope: "admin:write",
    isWrite: true,
    inputSchema: {
      type: "object",
      required: ["title", "instructions"],
      properties: {
        title: { type: "string", description: "عنوان مهارت" },
        description: { type: "string", description: "توضیح کوتاه کاربرد مهارت" },
        instructions: { type: "string", description: "دستورالعمل گام‌به‌گام و تخصصی برای ایجنت" },
        category: { type: "string", description: "دسته‌بندی مهارت" },
      },
    },
  },
];

const toGeminiFunctionTools = (catalog: ExecutiveMcpToolCatalogItem[]) =>
  [...catalog, ...AGENT_SELF_EXPANSION_TOOLS].map((t) => {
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
      description: `${t.description}${t.isWrite ? " [نیازمند تایید مدیر/خودکار]" : " [گزارش]"}`.slice(0, 420),
      parameters: cleanParams,
    };
  });

const toOpenAiFunctionTools = (catalog: ExecutiveMcpToolCatalogItem[]): OpenAiToolDef[] =>
  [...catalog, ...AGENT_SELF_EXPANSION_TOOLS].map((t) => {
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
      type: "function",
      function: {
        name: t.name,
        description: `${t.description}${t.isWrite ? " [نیازمند تایید مدیر/خودکار]" : " [گزارش]"}`.slice(0, 360),
        parameters: cleanParams,
      },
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

const buildExecutiveAgentSystemInstruction = (
  session: SessionPayload,
  readOnly: boolean,
  totalTools: number,
  memories: Array<{ memoryKey: string; content: string }>,
  skills: Array<{ title: string; instructions: string }>,
  toolsEnabled = true
): string => {
  const { iso, persian } = formatTehranNow();
  const memoryBlock =
    memories.length > 0
      ? `\n\n--- حافظه بلندمدت و نکات مهم ثبت‌شده ---\n` +
        memories.map((m) => `- [${m.memoryKey}]: ${m.content}`).join("\n") +
        `\n[پایان حافظه]\n`
      : "";

  const skillsBlock =
    skills.length > 0
      ? `\n\n--- مهارت‌ها و دستورالعمل‌های تخصصی فعال (Skills) ---\n` +
        skills.map((s) => `### ${s.title}\n${s.instructions}`).join("\n\n") +
        `\n[پایان مهارت‌ها]\n`
      : "";

  return [
    `شما «ایجنت هوشمند و خودمختار مدیر ارشد» در سامانه جامع نمایندگی خودرو AutoLead (حسینی خودرو) هستید.`,
    `نام کاربر فعلی: ${session.fullName || session.username} (مدیر کل با دسترسی کامل).`,
    `تاریخ و ساعت فعلی (تهران): ${persian} — تاریخ میلادی: ${iso}.`,
    memoryBlock,
    skillsBlock,
    toolsEnabled
      ? `تعداد ابزارهای متصل به سازمان: ${totalTools} ابزار واقعی MCP + ابزارهای توسعه خودکار حافظه و مهارت (agent_remember_fact, agent_create_skill).`
      : `توجه: اجرای ابزارها غیرفعال است.`,
    readOnly
      ? `حالت فعلی: «فقط گزارش‌گیری و تحلیل (Read-Only)». هیچ تغییری در پایگاه‌داده ثبت نکن.`
      : `حالت فعلی: «اجرای کامل دستورات». شما می‌توانید به صورت چندمرحله‌ای تا حصول نتیجه تلاش کنید. اگر اطلاعات مهمی کشف کردید که باید در حافظه بماند، از ابزار agent_remember_fact استفاده کنید. اگر نیاز به یادگیری مهارت جدید داشتید، از agent_create_skill استفاده کنید.`,
    `قانون طلایی تایید نهایی برای تغییرات سازمانی:`,
    `ابزارهای ثبت، ویرایش، قیمت‌گذاری یا قرعه‌کشی نیازمند تایید مدیر کل هستند (به جز ثبت خودکار حافظه یا مهارت که ابزار داخلی ایجنت است).`,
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
      const role = m?.role === "assistant" ? "ایجنت" : "مدیر کل";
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
        "کلید سرویس هوش مصنوعی (GEMINI_API_KEY) در تنظیمات سرور (Settings > Secrets) تنظیم نشده است. می‌توانید همچنین یک Custom URL / Route در تنظیمات مسیریابی AI تعریف کنید.",
    };
  }
  if (
    lower.includes("احراز هویت") ||
    (lower.includes("api key") &&
      (lower.includes("invalid") || lower.includes("not valid") || lower.includes("permission")))
  ) {
    return {
      status: 502,
      message: raw.includes("احراز هویت")
        ? raw
        : "کلید API نامعتبر است یا دسترسی لازم را ندارد.",
    };
  }
  if (
    err?.status === 429 ||
    lower.includes("429") ||
    lower.includes("quota") ||
    lower.includes("rate limit") ||
    lower.includes("resource_exhausted")
  ) {
    return {
      status: 429,
      message: "سقف درخواست سرویس هوش مصنوعی موقتاً تکمیل شده است. لطفاً چند لحظه دیگر دوباره تلاش کنید.",
    };
  }
  return {
    status: 502,
    message: raw.startsWith("خطا") || raw.startsWith("مسیر") || raw.startsWith("عدم") || raw.startsWith("زمان")
      ? raw
      : `خطا در ارتباط با سرویس هوش مصنوعی: ${raw.slice(0, 260)}`,
  };
};

interface ToolUsedItem {
  name: string;
  title: string;
  scope: string;
  isWrite: boolean;
  status: "OK" | "ERROR" | "DENIED" | "PENDING_APPROVAL";
  durationMs: number;
  summary: string;
  args?: Record<string, any>;
  approvalId?: string;
}

const runCustomAgentChat = async (params: {
  profile: ResolvedCustomAiProfile;
  session: SessionPayload;
  ip: string;
  message: string;
  history: unknown;
  readOnly: boolean;
  catalog: ExecutiveMcpToolCatalogItem[];
  memories: Array<{ memoryKey: string; content: string }>;
  skills: Array<{ title: string; instructions: string }>;
  pendingApproval?: { toolName: string; args: Record<string, any> } | null;
}): Promise<{
  reply: string;
  toolsUsed: ToolUsedItem[];
  modelUsed: string;
  requiresApproval?: { toolName: string; title: string; args: Record<string, any> } | null;
}> => {
  const { profile, session, ip, message, history, readOnly, catalog, memories, skills, pendingApproval } = params;
  const openAiTools = profile.supportsTools ? toOpenAiFunctionTools(catalog) : [];
  const systemInstruction = buildExecutiveAgentSystemInstruction(
    session,
    readOnly,
    catalog.length,
    memories,
    skills,
    profile.supportsTools
  );

  const messages: OpenAiChatMessage[] = [{ role: "system", content: systemInstruction }];
  if (Array.isArray(history)) {
    for (const h of history.slice(-10)) {
      const role = h?.role === "assistant" ? "assistant" : "user";
      const text = String(h?.text || "").trim().slice(0, 1800);
      if (text) messages.push({ role, content: text });
    }
  }

  if (pendingApproval) {
    messages.push({
      role: "user",
      content: `[تایید مدیر کل]: مدیر دستور اجرایی قبلی (${pendingApproval.toolName}) با آرگومان زیر را تایید کرد. لطفاً آن را اجرا کن و نتیجه را گزارش بده:\n${JSON.stringify(
        pendingApproval.args,
        null,
        2
      )}`,
    });
  } else {
    messages.push({ role: "user", content: message });
  }

  const toolsUsed: ToolUsedItem[] = [];
  let finalReply = "";
  let modelUsed = profile.model;
  let requiresApproval: { toolName: string; title: string; args: Record<string, any> } | null = null;

  for (let round = 0; round < MAX_AGENT_ROUNDS; round++) {
    const res = await callOpenAiCompatibleChat(profile, {
      messages,
      tools: openAiTools,
    });
    if (res.modelUsed) modelUsed = res.modelUsed;

    if (!res.toolCalls.length) {
      finalReply = res.content;
      break;
    }

    messages.push({
      role: "assistant",
      content: res.content || null,
      tool_calls: res.toolCalls,
    });

    const toolMessages: OpenAiChatMessage[] = [];

    for (const tc of res.toolCalls) {
      let parsedArgs: Record<string, any> = {};
      try {
        parsedArgs = tc.function.arguments ? JSON.parse(tc.function.arguments) : {};
      } catch {
        parsedArgs = {};
      }

      // Handle self-expansion tools (agent remembering or learning new skills)
      if (tc.function.name === "agent_remember_fact") {
        const startMem = Date.now();
        try {
          await saveExecutiveMemory(
            session.username,
            parsedArgs.memoryKey,
            parsedArgs.content,
            parsedArgs.category || "general",
            4
          );
          toolsUsed.push({
            name: "agent_remember_fact",
            title: "ثبت خودکار حافظه",
            scope: "admin:write",
            isWrite: true,
            status: "OK",
            durationMs: Date.now() - startMem,
            summary: `حافظه «${parsedArgs.memoryKey}» با موفقیت ذخیره شد`,
            args: parsedArgs,
          });
          toolMessages.push({
            role: "tool",
            tool_call_id: tc.id,
            name: tc.function.name,
            content: JSON.stringify({ success: true, message: "حافظه با موفقیت در سیستم ثبت شد." }),
          });
        } catch (err: any) {
          toolsUsed.push({
            name: "agent_remember_fact",
            title: "ثبت خودکار حافظه",
            scope: "admin:write",
            isWrite: true,
            status: "ERROR",
            durationMs: Date.now() - startMem,
            summary: err?.message || "خطا در ذخیره حافظه",
            args: parsedArgs,
          });
          toolMessages.push({
            role: "tool",
            tool_call_id: tc.id,
            name: tc.function.name,
            content: JSON.stringify({ error: err?.message || "خطا در ثبت حافظه" }),
          });
        }
        continue;
      }

      if (tc.function.name === "agent_create_skill") {
        const startSkl = Date.now();
        try {
          await saveExecutiveSkill(session.username, {
            title: parsedArgs.title,
            description: parsedArgs.description || "",
            instructions: parsedArgs.instructions,
            category: parsedArgs.category || "custom",
            enabled: true,
          });
          toolsUsed.push({
            name: "agent_create_skill",
            title: "ساخت مهارت جدید",
            scope: "admin:write",
            isWrite: true,
            status: "OK",
            durationMs: Date.now() - startSkl,
            summary: `مهارت تخصصی «${parsedArgs.title}» اضافه شد`,
            args: parsedArgs,
          });
          toolMessages.push({
            role: "tool",
            tool_call_id: tc.id,
            name: tc.function.name,
            content: JSON.stringify({ success: true, message: "مهارت جدید به فهرست مهارت‌های ایجنت اضافه شد." }),
          });
        } catch (err: any) {
          toolsUsed.push({
            name: "agent_create_skill",
            title: "ساخت مهارت جدید",
            scope: "admin:write",
            isWrite: true,
            status: "ERROR",
            durationMs: Date.now() - startSkl,
            summary: err?.message || "خطا در ساخت مهارت",
            args: parsedArgs,
          });
          toolMessages.push({
            role: "tool",
            tool_call_id: tc.id,
            name: tc.function.name,
            content: JSON.stringify({ error: err?.message || "خطا در ساخت مهارت" }),
          });
        }
        continue;
      }

      const targetTool = catalog.find((t) => t.name === tc.function.name);
      const isWrite = targetTool ? targetTool.isWrite : isWriteMcpTool({ name: tc.function.name, scope: "" });

      if (!readOnly && isWrite && !pendingApproval) {
        requiresApproval = {
          toolName: tc.function.name,
          title: targetTool?.title || tc.function.name,
          args: parsedArgs,
        };
        toolsUsed.push({
          name: tc.function.name,
          title: targetTool?.title || tc.function.name,
          scope: targetTool?.scope || "unknown",
          isWrite: true,
          status: "PENDING_APPROVAL",
          durationMs: 0,
          summary: "در انتظار تایید نهایی مدیر کل برای اجرای عملیات نوشتاری",
          args: parsedArgs,
        });
        finalReply = `پیشنهاد اجرای عملیات «${targetTool?.title || tc.function.name}» نیازمند تایید نهایی شماست. لطفا پس از بررسی مقادیر زیر، دکمه تایید یا رد را انتخاب کنید:\n\`\`\`json\n${JSON.stringify(
          parsedArgs,
          null,
          2
        )}\n\`\`\``;
        break;
      }

      const execRes = await executeExecutiveMcpTool(tc.function.name, parsedArgs, {
        username: session.username,
        fullName: session.fullName || session.username,
        ip,
        readOnly,
      });

      toolsUsed.push({
        name: tc.function.name,
        title: execRes.title,
        scope: execRes.scope,
        isWrite: execRes.isWrite,
        status: execRes.status,
        durationMs: execRes.durationMs,
        summary: execRes.summary,
        args: parsedArgs,
      });

      toolMessages.push({
        role: "tool",
        tool_call_id: tc.id,
        name: tc.function.name,
        content: JSON.stringify(
          execRes.ok ? execRes.data ?? { success: true } : { error: execRes.error || execRes.summary }
        ),
      });
    }

    if (requiresApproval) break;

    if (toolMessages.length > 0) {
      messages.push(...toolMessages);
    }

    if (round === MAX_AGENT_ROUNDS - 1 && !finalReply) {
      const synthRes = await callOpenAiCompatibleChat(
        { ...profile, supportsTools: false },
        {
          messages: [
            ...messages,
            {
              role: "user",
              content: "نتایج ابزارها کامل شد. لطفاً یک گزارش نهایی، دقیق و جامع به زبان فارسی تهیه کن.",
            },
          ],
        }
      );
      finalReply = synthRes.content;
    }
  }

  return { reply: finalReply, toolsUsed, modelUsed, requiresApproval };
};

export const mountExecutiveAiRoutes = (app: express.Express): void => {
  app.get("/api/ai-executive/status", requireExecutiveSession, async (_req, res) => {
    try {
      const allTools = getExecutiveMcpToolsCatalog({ readOnly: false });
      const readTools = allTools.filter((t) => !t.isWrite).length;
      const state = await getAiProviderState();
      const activeProfile =
        state.activeMode === "custom" ? await getActiveCustomAiProfile() : null;

      if (state.activeMode === "custom" && activeProfile) {
        return res.json({
          configured: Boolean(activeProfile.baseUrl && activeProfile.model),
          model: activeProfile.model,
          providerMode: "custom",
          providerName: activeProfile.name,
          activeProfileId: activeProfile.id,
          resolvedChatUrl: activeProfile.resolvedChatUrl,
          supportsTools: activeProfile.supportsTools,
          totalTools: allTools.length,
          readTools,
          writeTools: allTools.length - readTools,
        });
      }

      return res.json({
        configured: isGeminiConfigured(),
        model: GEMINI_MODEL_NAME,
        providerMode: "gemini",
        providerName: "Gemini (پیش‌فرض)",
        activeProfileId: null,
        resolvedChatUrl: "Gemini Interactions API",
        supportsTools: true,
        totalTools: allTools.length,
        readTools,
        writeTools: allTools.length - readTools,
      });
    } catch (err: any) {
      return res.status(500).json({ message: err?.message || "خطا در بررسی وضعیت دستیار" });
    }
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

  // Persistent Memories Endpoints
  app.get("/api/ai-executive/memories", requireExecutiveSession, async (req, res) => {
    try {
      const session: SessionPayload = (req as any).session;
      const items = await loadExecutiveMemories(session.username);
      res.json({ count: items.length, memories: items });
    } catch (err: any) {
      res.status(500).json({ message: err?.message || "خطا در دریافت حافظه ایجنت." });
    }
  });

  app.post("/api/ai-executive/memories", requireExecutiveSession, async (req, res) => {
    try {
      const session: SessionPayload = (req as any).session;
      const memoryKey = String(req.body?.memoryKey || "").trim();
      const content = String(req.body?.content || "").trim();
      const category = String(req.body?.category || "general").trim();
      const importance = Number(req.body?.importance || 3);
      const item = await saveExecutiveMemory(session.username, memoryKey, content, category, importance);
      res.status(201).json(item);
    } catch (err: any) {
      res.status(400).json({ message: err?.message || "خطا در ذخیره حافظه." });
    }
  });

  app.delete("/api/ai-executive/memories/:id", requireExecutiveSession, async (req, res) => {
    try {
      const session: SessionPayload = (req as any).session;
      await deleteExecutiveMemory(session.username, String(req.params.id || ""));
      res.json({ success: true });
    } catch (err: any) {
      res.status(400).json({ message: err?.message || "خطا در حذف حافظه." });
    }
  });

  // Persistent Executive Chat History Endpoints
  app.get("/api/ai-executive/history", requireExecutiveSession, async (req, res) => {
    try {
      const session: SessionPayload = (req as any).session;
      const sessions = await loadExecutiveChatSessions(session.username);
      res.json({ count: sessions.length, sessions });
    } catch (err: any) {
      res.status(500).json({ message: err?.message || "خطا در دریافت تاریخچه چت‌های ایجنت." });
    }
  });

  app.post("/api/ai-executive/history", requireExecutiveSession, async (req, res) => {
    try {
      const session: SessionPayload = (req as any).session;
      const { sessionTitle, messages, toolsCount, sessionId } = req.body || {};
      const item = await saveExecutiveChatSession(
        session.username,
        sessionTitle || "گفتگوی بدون عنوان",
        messages || [],
        Number(toolsCount || 0),
        sessionId
      );
      res.status(201).json(item);
    } catch (err: any) {
      res.status(400).json({ message: err?.message || "خطا در ذخیره تاریخچه چت." });
    }
  });

  app.delete("/api/ai-executive/history/:id", requireExecutiveSession, async (req, res) => {
    try {
      const session: SessionPayload = (req as any).session;
      await deleteExecutiveChatSession(session.username, String(req.params.id || ""));
      res.json({ success: true });
    } catch (err: any) {
      res.status(400).json({ message: err?.message || "خطا در حذف سابقه چت." });
    }
  });

  // Persistent Skills Endpoints
  app.get("/api/ai-executive/skills", requireExecutiveSession, async (req, res) => {
    try {
      const session: SessionPayload = (req as any).session;
      const items = await loadExecutiveSkills(session.username);
      res.json({ count: items.length, skills: items });
    } catch (err: any) {
      res.status(500).json({ message: err?.message || "خطا در دریافت مهارت‌های ایجنت." });
    }
  });

  app.post("/api/ai-executive/skills", requireExecutiveSession, async (req, res) => {
    try {
      const session: SessionPayload = (req as any).session;
      const item = await saveExecutiveSkill(session.username, req.body || {});
      res.status(201).json(item);
    } catch (err: any) {
      res.status(400).json({ message: err?.message || "خطا در ثبت مهارت ایجنت." });
    }
  });

  app.put("/api/ai-executive/skills/:id", requireExecutiveSession, async (req, res) => {
    try {
      const session: SessionPayload = (req as any).session;
      const item = await saveExecutiveSkill(session.username, req.body || {}, String(req.params.id || ""));
      res.json(item);
    } catch (err: any) {
      res.status(400).json({ message: err?.message || "خطا در ویرایش مهارت ایجنت." });
    }
  });

  app.delete("/api/ai-executive/skills/:id", requireExecutiveSession, async (req, res) => {
    try {
      const session: SessionPayload = (req as any).session;
      await deleteExecutiveSkill(session.username, String(req.params.id || ""));
      res.json({ success: true });
    } catch (err: any) {
      res.status(400).json({ message: err?.message || "خطا در حذف مهارت." });
    }
  });

  // AI Providers management
  app.get("/api/ai-executive/providers", requireExecutiveSession, async (_req, res) => {
    try {
      const state = await getAiProviderState();
      res.json(state);
    } catch (err: any) {
      res.status(500).json({ message: err?.message || "خطا در دریافت تنظیمات سرویس‌های هوش مصنوعی." });
    }
  });

  app.put("/api/ai-executive/providers/active", requireExecutiveSession, async (req, res) => {
    try {
      const session: SessionPayload = (req as any).session;
      const mode = req.body?.activeMode === "custom" ? "custom" : "gemini";
      const activeProfileId = req.body?.activeProfileId ? String(req.body.activeProfileId) : null;
      const state = await setActiveAiProvider(
        mode,
        activeProfileId,
        session.fullName || session.username
      );
      res.json(state);
    } catch (err: any) {
      res.status(400).json({ message: err?.message || "خطا در تغییر سرویس هوش مصنوعی فعال." });
    }
  });

  app.post("/api/ai-executive/providers", requireExecutiveSession, async (req, res) => {
    try {
      const session: SessionPayload = (req as any).session;
      const profile = await createAiProviderProfile(
        req.body || {},
        Boolean(req.body?.setAsActive),
        session.fullName || session.username
      );
      const state = await getAiProviderState();
      res.status(201).json({ profile, state });
    } catch (err: any) {
      res.status(400).json({ message: err?.message || "خطا در ذخیره پروفایل سفارشی." });
    }
  });

  app.put("/api/ai-executive/providers/:id", requireExecutiveSession, async (req, res) => {
    try {
      const profile = await updateAiProviderProfile(String(req.params.id || ""), req.body || {});
      const state = await getAiProviderState();
      res.json({ profile, state });
    } catch (err: any) {
      res.status(400).json({ message: err?.message || "خطا در ویرایش پروفایل سفارشی." });
    }
  });

  app.delete("/api/ai-executive/providers/:id", requireExecutiveSession, async (req, res) => {
    try {
      await deleteAiProviderProfile(String(req.params.id || ""));
      const state = await getAiProviderState();
      res.json({ success: true, state });
    } catch (err: any) {
      res.status(400).json({ message: err?.message || "خطا در حذف پروفایل سفارشی." });
    }
  });

  app.post("/api/ai-executive/providers/test", requireExecutiveSession, async (req, res) => {
    try {
      const draft = await resolveProfileForTesting(req.body || {});
      const result = await testCustomProviderConnection(draft);
      res.json(result);
    } catch (err: any) {
      res.status(400).json({
        ok: false,
        latencyMs: 0,
        endpointUrl: "",
        model: String(req.body?.model || ""),
        error: err?.message || "خطا در تست اتصال",
      });
    }
  });

  app.post("/api/ai-executive/providers/models", requireExecutiveSession, async (req, res) => {
    try {
      const draft = await resolveProfileForTesting(req.body || {});
      const result = await fetchCustomProviderModels(draft);
      res.json(result);
    } catch (err: any) {
      res.status(400).json({
        ok: false,
        endpointUrl: "",
        models: [],
        error: err?.message || "خطا در دریافت لیست مدل‌ها",
      });
    }
  });

  // Agentic Executive AI Chat (supports multi-step agent reasoning loop, persistent memories, skills, and pre-approval execution)
  app.post("/api/ai-executive/chat", requireExecutiveSession, async (req, res) => {
    const startedAt = Date.now();
    const session: SessionPayload = (req as any).session;
    const ip = getRequestIp(req);
    const message = String(req.body?.message || "").trim();
    const readOnly = Boolean(req.body?.readOnly);
    const overrideMode = req.body?.providerMode as "gemini" | "custom" | undefined;
    const overrideProfileId = req.body?.profileId ? String(req.body.profileId) : null;
    const pendingApproval = req.body?.pendingApproval as
      | { toolName: string; args: Record<string, any> }
      | null
      | undefined;

    if (!message && !pendingApproval) {
      return res.status(400).json({ message: "متن پیام نمی‌تواند خالی باشد." });
    }
    if (message.length > 4000) {
      return res.status(400).json({ message: "طول پیام نباید بیشتر از ۴۰۰۰ کاراکتر باشد." });
    }

    const catalog = getExecutiveMcpToolsCatalog({ readOnly });
    const memories = await loadExecutiveMemories(session.username).catch(() => []);
    const rawSkills = await loadExecutiveSkills(session.username).catch(() => []);
    const skills = rawSkills.filter((s) => s.enabled);

    try {
      const state = await getAiProviderState();
      const effectiveMode =
        overrideMode === "gemini" || overrideMode === "custom"
          ? overrideMode
          : state.activeMode;

      // Branch A: Custom OpenAI-Compatible URL / Route (Agentic Loop + Skills)
      if (effectiveMode === "custom") {
        const profile = await getActiveCustomAiProfile(overrideProfileId);
        if (!profile || !profile.baseUrl || !profile.model) {
          return res.status(503).json({
            message:
              "پروفایل هوش مصنوعی سفارشی فعال نشده یا ناقص است. از دکمه «مسیریابی و مدل AI» آدرس و مدل را تنظیم کنید.",
          });
        }
        const customRes = await runCustomAgentChat({
          profile,
          session,
          ip,
          message,
          history: req.body?.history,
          readOnly,
          catalog,
          memories,
          skills,
          pendingApproval,
        });
        return res.json({
          reply:
            customRes.reply ||
            (customRes.toolsUsed.length > 0
              ? "ابزارهای مرتبط اجرا شدند، اما پاسخ متنی نهایی دریافت نشد."
              : "پاسخ متنی از سرویس سفارشی دریافت نشد."),
          toolsUsed: customRes.toolsUsed,
          model: customRes.modelUsed || profile.model,
          providerMode: "custom",
          providerName: profile.name,
          endpointUrl: profile.resolvedChatUrl,
          requiresApproval: customRes.requiresApproval || null,
          elapsedMs: Date.now() - startedAt,
          readOnly,
        });
      }

      // Branch B: Default Gemini Interactions API (Agentic Loop + Skills)
      if (!isGeminiConfigured()) {
        return res.status(503).json({
          message:
            "کلید GEMINI_API_KEY در تنظیمات سرور (Settings > Secrets) تعریف نشده است. می‌توانید آن را ثبت کنید یا از دکمه «مسیریابی و مدل AI» یک سرویس سفارشی فعال کنید.",
        });
      }

      const geminiTools = toGeminiFunctionTools(catalog);
      const systemInstruction = buildExecutiveAgentSystemInstruction(
        session,
        readOnly,
        catalog.length,
        memories,
        skills,
        true
      );
      const historyBlock = formatCompactHistory(req.body?.history);
      const promptText = pendingApproval
        ? `[تایید مدیر کل]: مدیر دستور اجرایی قبلی (${pendingApproval.toolName}) با آرگومان زیر را تایید کرد. لطفاً آن را اجرا کن و نتیجه را گزارش بده:\n${JSON.stringify(
            pendingApproval.args,
            null,
            2
          )}`
        : historyBlock
        ? `${historyBlock}\nپیام جدید مدیر ارشد:\n${message}`
        : message;

      const toolsUsed: ToolUsedItem[] = [];
      let requiresApproval: { toolName: string; title: string; args: Record<string, any> } | null = null;
      const ai = getGeminiClient();
      const conversationSteps: any[] = [
        {
          type: "user_input",
          content: [{ type: "text", text: promptText }],
        },
      ];

      let finalReply = "";

      for (let round = 0; round < MAX_AGENT_ROUNDS; round++) {
        const interaction: any = await ai.interactions.create({
          model: GEMINI_MODEL_NAME,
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

        conversationSteps.push(...steps);

        const resultSteps: any[] = [];
        let breakLoop = false;

        for (const call of functionCalls) {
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

          if (call.name === "agent_remember_fact") {
            const startMem = Date.now();
            try {
              await saveExecutiveMemory(
                session.username,
                rawArgs.memoryKey,
                rawArgs.content,
                rawArgs.category || "general",
                4
              );
              toolsUsed.push({
                name: "agent_remember_fact",
                title: "ثبت خودکار حافظه",
                scope: "admin:write",
                isWrite: true,
                status: "OK",
                durationMs: Date.now() - startMem,
                summary: `حافظه «${rawArgs.memoryKey}» با موفقیت ذخیره شد`,
                args: rawArgs,
              });
              resultSteps.push({
                type: "function_result" as const,
                call_id: call.id,
                name: call.name,
                result: JSON.stringify({ success: true, message: "حافظه با موفقیت در سیستم ثبت شد." }),
              });
            } catch (err: any) {
              toolsUsed.push({
                name: "agent_remember_fact",
                title: "ثبت خودکار حافظه",
                scope: "admin:write",
                isWrite: true,
                status: "ERROR",
                durationMs: Date.now() - startMem,
                summary: err?.message || "خطا در ذخیره حافظه",
                args: rawArgs,
              });
              resultSteps.push({
                type: "function_result" as const,
                call_id: call.id,
                name: call.name,
                result: JSON.stringify({ error: err?.message || "خطا در ثبت حافظه" }),
              });
            }
            continue;
          }

          if (call.name === "agent_create_skill") {
            const startSkl = Date.now();
            try {
              await saveExecutiveSkill(session.username, {
                title: rawArgs.title,
                description: rawArgs.description || "",
                instructions: rawArgs.instructions,
                category: rawArgs.category || "custom",
                enabled: true,
              });
              toolsUsed.push({
                name: "agent_create_skill",
                title: "ساخت مهارت جدید",
                scope: "admin:write",
                isWrite: true,
                status: "OK",
                durationMs: Date.now() - startSkl,
                summary: `مهارت تخصصی «${rawArgs.title}» اضافه شد`,
                args: rawArgs,
              });
              resultSteps.push({
                type: "function_result" as const,
                call_id: call.id,
                name: call.name,
                result: JSON.stringify({ success: true, message: "مهارت جدید به فهرست مهارت‌های ایجنت اضافه شد." }),
              });
            } catch (err: any) {
              toolsUsed.push({
                name: "agent_create_skill",
                title: "ساخت مهارت جدید",
                scope: "admin:write",
                isWrite: true,
                status: "ERROR",
                durationMs: Date.now() - startSkl,
                summary: err?.message || "خطا در ساخت مهارت",
                args: rawArgs,
              });
              resultSteps.push({
                type: "function_result" as const,
                call_id: call.id,
                name: call.name,
                result: JSON.stringify({ error: err?.message || "خطا در ساخت مهارت" }),
              });
            }
            continue;
          }

          const targetTool = catalog.find((t) => t.name === call.name);
          const isWrite = targetTool ? targetTool.isWrite : isWriteMcpTool({ name: call.name, scope: "" });

          if (!readOnly && isWrite && !pendingApproval) {
            requiresApproval = {
              toolName: call.name,
              title: targetTool?.title || call.name,
              args: rawArgs,
            };
            toolsUsed.push({
              name: call.name,
              title: targetTool?.title || call.name,
              scope: targetTool?.scope || "unknown",
              isWrite: true,
              status: "PENDING_APPROVAL",
              durationMs: 0,
              summary: "در انتظار تایید نهایی مدیر کل برای اجرای عملیات نوشتاری",
              args: rawArgs,
            });
            finalReply = `پیشنهاد اجرای عملیات «${targetTool?.title || call.name}» نیازمند تایید نهایی شماست. لطفا پس از بررسی مقادیر زیر، دکمه تایید یا رد را انتخاب کنید:\n\`\`\`json\n${JSON.stringify(
              rawArgs,
              null,
              2
            )}\n\`\`\``;
            breakLoop = true;
            break;
          }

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
            args: rawArgs,
          });

          resultSteps.push({
            type: "function_result" as const,
            call_id: call.id,
            name: call.name,
            result: JSON.stringify(
              execRes.ok ? execRes.data ?? { success: true } : { error: execRes.error || execRes.summary }
            ),
          });
        }

        if (breakLoop) break;

        conversationSteps.push(...resultSteps);

        if (round === MAX_AGENT_ROUNDS - 1) {
          const finalInteraction: any = await ai.interactions.create({
            model: GEMINI_MODEL_NAME,
            system_instruction: `${systemInstruction}\nنتایج ابزارها کامل شد. لطفاً یک گزارش نهایی، دقیق و جامع به زبان فارسی تهیه کن.`,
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
        model: GEMINI_MODEL_NAME,
        providerMode: "gemini",
        providerName: "Gemini (پیش‌فرض)",
        requiresApproval: requiresApproval || null,
        elapsedMs: Date.now() - startedAt,
        readOnly,
      });
    } catch (err: any) {
      console.error("Executive AI agent error:", err?.message || err);
      const parsed = parseProviderError(err);
      return res.status(parsed.status).json({ message: parsed.message });
    }
  });
};
