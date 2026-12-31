import crypto from "node:crypto";
import type { RowDataPacket } from "mysql2/promise";
import { getPool } from "./mysqlApi";

let chatHistoryTableReady = false;
let chatHistoryTablePromise: Promise<void> | null = null;

export const ensureExecutiveChatHistoryTable = async (): Promise<void> => {
  if (chatHistoryTableReady) return;
  if (chatHistoryTablePromise) return chatHistoryTablePromise;
  chatHistoryTablePromise = (async () => {
    const db = getPool();
    await db.query(`
      CREATE TABLE IF NOT EXISTS \`executive_ai_chat_history\` (
        \`id\` VARCHAR(96) NOT NULL,
        \`username\` VARCHAR(120) NOT NULL,
        \`session_title\` VARCHAR(200) NOT NULL,
        \`messages_json\` LONGTEXT NOT NULL,
        \`tools_summary_json\` TEXT NULL,
        \`created_at\` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
        \`updated_at\` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        PRIMARY KEY (\`id\`),
        KEY \`idx_exec_chat_user\` (\`username\`),
        KEY \`idx_exec_chat_updated\` (\`updated_at\`)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `);
    chatHistoryTableReady = true;
  })().finally(() => {
    chatHistoryTablePromise = null;
  });
  return chatHistoryTablePromise;
};

export interface ExecutiveChatSessionItem {
  id: string;
  username: string;
  sessionTitle: string;
  messages: Array<{ role: string; text: string; createdAt?: string }>;
  toolsCount: number;
  createdAt: string;
  updatedAt: string;
}

export const saveExecutiveChatSession = async (
  username: string,
  sessionTitle: string,
  messages: Array<{ role: string; text: string; createdAt?: string }>,
  toolsCount = 0,
  sessionId?: string
): Promise<ExecutiveChatSessionItem> => {
  await ensureExecutiveChatHistoryTable();
  const db = getPool();
  const title = String(sessionTitle || "گفتگوی جدید با ایجنت").trim().slice(0, 190);
  const cleanMsgs = Array.isArray(messages) ? messages : [];
  const msgsJson = JSON.stringify(cleanMsgs);
  const toolsJson = JSON.stringify({ toolsCount });

  let targetId = sessionId || "";
  if (targetId) {
    await db.execute(
      "UPDATE `executive_ai_chat_history` SET session_title = ?, messages_json = ?, tools_summary_json = ? WHERE id = ? AND username = ?",
      [title, msgsJson, toolsJson, targetId, username]
    );
  } else {
    targetId = `ses-${Date.now()}-${crypto.randomBytes(4).toString("hex")}`;
    await db.execute(
      "INSERT INTO `executive_ai_chat_history` (id, username, session_title, messages_json, tools_summary_json) VALUES (?, ?, ?, ?, ?)",
      [targetId, username, title, msgsJson, toolsJson]
    );
  }

  const [rows] = await db.execute<RowDataPacket[]>(
    "SELECT * FROM `executive_ai_chat_history` WHERE id = ? LIMIT 1",
    [targetId]
  );
  const r: Record<string, any> = rows[0] || {};
  return {
    id: String(r.id || targetId),
    username: String(r.username || username),
    sessionTitle: String(r.session_title || title),
    messages: cleanMsgs,
    toolsCount,
    createdAt: r.created_at ? new Date(r.created_at).toISOString() : new Date().toISOString(),
    updatedAt: r.updated_at ? new Date(r.updated_at).toISOString() : new Date().toISOString(),
  };
};

export const loadExecutiveChatSessions = async (username: string): Promise<ExecutiveChatSessionItem[]> => {
  await ensureExecutiveChatHistoryTable();
  const db = getPool();
  const [rows] = await db.execute<RowDataPacket[]>(
    "SELECT id, username, session_title, messages_json, tools_summary_json, created_at, updated_at FROM `executive_ai_chat_history` WHERE username = ? ORDER BY updated_at DESC LIMIT 50",
    [username]
  );
  return rows.map((r) => {
    let msgs: any[] = [];
    let tCount = 0;
    try {
      msgs = JSON.parse(String(r.messages_json || "[]"));
    } catch {
      msgs = [];
    }
    try {
      const summary = JSON.parse(String(r.tools_summary_json || "{}"));
      tCount = Number(summary.toolsCount || 0);
    } catch {
      tCount = 0;
    }
    return {
      id: String(r.id),
      username: String(r.username),
      sessionTitle: String(r.session_title || "گفتگو"),
      messages: msgs,
      toolsCount: tCount,
      createdAt: r.created_at ? new Date(r.created_at).toISOString() : new Date().toISOString(),
      updatedAt: r.updated_at ? new Date(r.updated_at).toISOString() : new Date().toISOString(),
    };
  });
};

export const deleteExecutiveChatSession = async (username: string, id: string): Promise<void> => {
  await ensureExecutiveChatHistoryTable();
  const db = getPool();
  await db.execute("DELETE FROM `executive_ai_chat_history` WHERE id = ? AND username = ?", [id, username]);
};
