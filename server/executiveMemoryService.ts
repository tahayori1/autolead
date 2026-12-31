import crypto from "node:crypto";
import type { RowDataPacket } from "mysql2/promise";
import { getPool } from "./mysqlApi";

let memoryTableReady = false;
let memoryTablePromise: Promise<void> | null = null;

export const ensureExecutiveMemoryTable = async (): Promise<void> => {
  if (memoryTableReady) return;
  if (memoryTablePromise) return memoryTablePromise;
  memoryTablePromise = (async () => {
    const db = getPool();
    await db.query(`
      CREATE TABLE IF NOT EXISTS \`executive_ai_memories\` (
        \`id\` VARCHAR(96) NOT NULL,
        \`username\` VARCHAR(120) NOT NULL,
        \`memory_key\` VARCHAR(160) NOT NULL,
        \`category\` VARCHAR(60) NOT NULL DEFAULT 'general',
        \`content\` TEXT NOT NULL,
        \`importance\` INT NOT NULL DEFAULT 3,
        \`created_at\` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
        \`updated_at\` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        PRIMARY KEY (\`id\`),
        KEY \`idx_exec_mem_user\` (\`username\`),
        KEY \`idx_exec_mem_key\` (\`memory_key\`)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `);
    memoryTableReady = true;
  })().finally(() => {
    memoryTablePromise = null;
  });
  return memoryTablePromise;
};

export interface ExecutiveMemoryItem {
  id: string;
  memoryKey: string;
  category: string;
  content: string;
  importance: number;
  updatedAt: string;
}

export const loadExecutiveMemories = async (username: string): Promise<ExecutiveMemoryItem[]> => {
  await ensureExecutiveMemoryTable();
  const db = getPool();
  const [rows] = await db.execute<RowDataPacket[]>(
    "SELECT id, memory_key, category, content, importance, updated_at FROM `executive_ai_memories` WHERE username = ? ORDER BY importance DESC, updated_at DESC LIMIT 50",
    [username]
  );
  return rows.map((r) => ({
    id: String(r.id),
    memoryKey: String(r.memory_key),
    category: String(r.category || "general"),
    content: String(r.content || ""),
    importance: Number(r.importance || 3),
    updatedAt: r.updated_at ? new Date(r.updated_at).toISOString() : new Date().toISOString(),
  }));
};

export const saveExecutiveMemory = async (
  username: string,
  memoryKey: string,
  content: string,
  category = "general",
  importance = 3
): Promise<ExecutiveMemoryItem> => {
  await ensureExecutiveMemoryTable();
  const db = getPool();
  const cleanKey = String(memoryKey || "").trim().slice(0, 150);
  const cleanContent = String(content || "").trim();
  if (!cleanKey || !cleanContent) {
    throw new Error("کلید حافظه و محتوا الزامی است.");
  }

  // Check if key exists for user
  const [existing] = await db.execute<RowDataPacket[]>(
    "SELECT id FROM `executive_ai_memories` WHERE username = ? AND memory_key = ? LIMIT 1",
    [username, cleanKey]
  );

  let id = "";
  if (existing[0]) {
    id = String(existing[0].id);
    await db.execute(
      "UPDATE `executive_ai_memories` SET content = ?, category = ?, importance = ? WHERE id = ?",
      [cleanContent, category.slice(0, 50), Math.max(1, Math.min(5, Number(importance || 3))), id]
    );
  } else {
    id = `mem-${Date.now()}-${crypto.randomBytes(4).toString("hex")}`;
    await db.execute(
      "INSERT INTO `executive_ai_memories` (id, username, memory_key, category, content, importance) VALUES (?, ?, ?, ?, ?, ?)",
      [id, username, cleanKey, category.slice(0, 50), cleanContent, Math.max(1, Math.min(5, Number(importance || 3)))]
    );
  }

  return {
    id,
    memoryKey: cleanKey,
    category,
    content: cleanContent,
    importance,
    updatedAt: new Date().toISOString(),
  };
};

export const deleteExecutiveMemory = async (username: string, id: string): Promise<void> => {
  await ensureExecutiveMemoryTable();
  const db = getPool();
  await db.execute("DELETE FROM `executive_ai_memories` WHERE id = ? AND username = ?", [id, username]);
};
