import crypto from "node:crypto";
import type { RowDataPacket } from "mysql2/promise";
import { getPool } from "./mysqlApi";

let skillsTableReady = false;
let skillsTablePromise: Promise<void> | null = null;

export const ensureExecutiveSkillsTable = async (): Promise<void> => {
  if (skillsTableReady) return;
  if (skillsTablePromise) return skillsTablePromise;
  skillsTablePromise = (async () => {
    const db = getPool();
    await db.query(`
      CREATE TABLE IF NOT EXISTS \`executive_ai_skills\` (
        \`id\` VARCHAR(96) NOT NULL,
        \`username\` VARCHAR(120) NOT NULL,
        \`skill_key\` VARCHAR(160) NOT NULL,
        \`title\` VARCHAR(200) NOT NULL,
        \`description\` TEXT NOT NULL,
        \`instructions\` TEXT NOT NULL,
        \`category\` VARCHAR(60) NOT NULL DEFAULT 'custom',
        \`is_system\` TINYINT(1) NOT NULL DEFAULT 0,
        \`enabled\` TINYINT(1) NOT NULL DEFAULT 1,
        \`created_at\` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
        \`updated_at\` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        PRIMARY KEY (\`id\`),
        UNIQUE KEY \`uq_user_skill_key\` (\`username\`, \`skill_key\`),
        KEY \`idx_exec_skills_user\` (\`username\`)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `);

    // Seed default helpful built-in executive skills
    const seedSkills = [
      {
        key: "market_pricing_expert",
        title: "متخصص تحلیل قیمت بازار خودرو",
        desc: "مهارت تحلیل قیمت خودروهای صفر و کارکرده با مقایسه موجودی، بخشنامه‌های فروش و آگهی‌های بازار.",
        inst: "هنگام پاسخ به قیمت خودروها، همیشه ابتدا موجودی داخلی و قیمت روز را بررسی کنید، سپس بازه قیمتی را بر اساس شرایط بازار و سال ساخت تحلیلی و مستند ارائه دهید.",
        cat: "pricing",
      },
      {
        key: "staff_performance_evaluator",
        title: "ارزیاب عملکرد و سودآوری پرسنل",
        desc: "مهارت تحلیل ۳۶۰ درجه فعالیت کارمندان شامل تماس‌های VoIP، جلسات، گزارش‌های CRM و سودآوری فروش.",
        inst: "هنگام بررسی عملکرد پرسنل، تمامی ابعاد شامل تماس‌های پاسخ‌داده‌شده، تعداد گزارش‌های ثبت‌شده در CRM، نوع فروش و میزان سودآوری را به صورت مقایسه‌ای و رتبه‌بندی‌شده گزارش کنید.",
        cat: "hr",
      },
      {
        key: "counter_rotation_fairness_expert",
        title: "متخصص نوبت‌دهی و عدالت چرخش کانتر",
        desc: "مهارت مدیریت و تحلیل قرعه‌کشی چرخشی محل‌های کانتر حضوری (ورودی، برند وال، مدیر فروش، بالا).",
        inst: "در برنامه‌ریزی یا تحلیل کانتر حضوری، به ظرفیت محدود محل‌ها (ورودی ۲ نفر، برند وال ۳ نفر، مدیر فروش ۱ نفر، بالا ۴ نفر) و چرخش عادلانه هفتگی توجه ویژه داشته باشید.",
        cat: "operations",
      },
    ];

    for (const s of seedSkills) {
      await db.execute(
        `INSERT IGNORE INTO \`executive_ai_skills\` (id, username, skill_key, title, description, instructions, category, is_system, enabled)
         VALUES (?, 'system_global', ?, ?, ?, ?, ?, 1, 1)`,
        [`skl-seed-${s.key}`, s.key, s.title, s.desc, s.inst, s.cat]
      );
    }

    skillsTableReady = true;
  })().finally(() => {
    skillsTablePromise = null;
  });
  return skillsTablePromise;
};

export interface ExecutiveSkillItem {
  id: string;
  skillKey: string;
  title: string;
  description: string;
  instructions: string;
  category: string;
  isSystem: boolean;
  enabled: boolean;
  updatedAt: string;
}

export const loadExecutiveSkills = async (username: string): Promise<ExecutiveSkillItem[]> => {
  await ensureExecutiveSkillsTable();
  const db = getPool();
  const [rows] = await db.execute<RowDataPacket[]>(
    "SELECT id, skill_key, title, description, instructions, category, is_system, enabled, updated_at FROM `executive_ai_skills` WHERE username = ? OR username = 'system_global' ORDER BY is_system DESC, updated_at DESC",
    [username]
  );
  return rows.map((r) => ({
    id: String(r.id),
    skillKey: String(r.skill_key),
    title: String(r.title),
    description: String(r.description || ""),
    instructions: String(r.instructions || ""),
    category: String(r.category || "custom"),
    isSystem: Boolean(r.is_system),
    enabled: Boolean(r.enabled),
    updatedAt: r.updated_at ? new Date(r.updated_at).toISOString() : new Date().toISOString(),
  }));
};

export const saveExecutiveSkill = async (
  username: string,
  input: {
    skillKey?: string;
    title: string;
    description: string;
    instructions: string;
    category?: string;
    enabled?: boolean;
  },
  id?: string
): Promise<ExecutiveSkillItem> => {
  await ensureExecutiveSkillsTable();
  const db = getPool();
  const title = String(input.title || "").trim().slice(0, 200);
  const description = String(input.description || "").trim();
  const instructions = String(input.instructions || "").trim();
  const category = String(input.category || "custom").trim().slice(0, 60);
  const enabled = input.enabled === undefined ? true : Boolean(input.enabled);
  if (!title || !instructions) {
    throw new Error("عنوان و دستورالعمل مهارت (Skill) الزامی است.");
  }
  const skillKey =
    String(input.skillKey || "").trim().toLowerCase().replace(/[^a-z0-9_]/g, "_") ||
    `skill_${Date.now()}_${crypto.randomBytes(3).toString("hex")}`;

  let targetId = id || "";
  if (targetId) {
    await db.execute(
      "UPDATE `executive_ai_skills` SET title = ?, description = ?, instructions = ?, category = ?, enabled = ? WHERE id = ? AND username = ?",
      [title, description, instructions, category, enabled ? 1 : 0, targetId, username]
    );
  } else {
    targetId = `skl-${Date.now()}-${crypto.randomBytes(4).toString("hex")}`;
    await db.execute(
      "INSERT INTO `executive_ai_skills` (id, username, skill_key, title, description, instructions, category, is_system, enabled) VALUES (?, ?, ?, ?, ?, ?, ?, 0, ?)",
      [targetId, username, skillKey, title, description, instructions, category, enabled ? 1 : 0]
    );
  }

  const [rows] = await db.execute<RowDataPacket[]>(
    "SELECT * FROM `executive_ai_skills` WHERE id = ? LIMIT 1",
    [targetId]
  );
  const r: Record<string, any> = rows[0] || {};
  return {
    id: String(r.id || targetId),
    skillKey: String(r.skill_key || skillKey),
    title: String(r.title || title),
    description: String(r.description || description),
    instructions: String(r.instructions || instructions),
    category: String(r.category || category),
    isSystem: Boolean(r.is_system),
    enabled: Boolean(r.enabled),
    updatedAt: r.updated_at ? new Date(r.updated_at).toISOString() : new Date().toISOString(),
  };
};

export const deleteExecutiveSkill = async (username: string, id: string): Promise<void> => {
  await ensureExecutiveSkillsTable();
  const db = getPool();
  await db.execute("DELETE FROM `executive_ai_skills` WHERE id = ? AND username = ? AND is_system = 0", [
    id,
    username,
  ]);
};
