import type express from "express";
import type { Pool, RowDataPacket } from "mysql2/promise";
import { getPool, resolveActualTableName, extractSession } from "./mysqlApi";

let pwaTablesReady = false;
let pwaTablesPromise: Promise<void> | null = null;

export const ensurePwaNotificationTables = async (): Promise<void> => {
  if (pwaTablesReady) return;
  if (pwaTablesPromise) return pwaTablesPromise;
  pwaTablesPromise = (async () => {
    const db = getPool();
    await db.query(`
      CREATE TABLE IF NOT EXISTS \`pwa_notification_inbox\` (
        \`id\` VARCHAR(96) NOT NULL,
        \`username\` VARCHAR(128) NOT NULL,
        \`channel\` VARCHAR(32) NOT NULL DEFAULT 'SYSTEM',
        \`title\` VARCHAR(255) NOT NULL,
        \`body\` TEXT NOT NULL,
        \`is_read\` TINYINT(1) NOT NULL DEFAULT 0,
        \`created_at\` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
        PRIMARY KEY (\`id\`),
        KEY \`idx_pwa_user_read\` (\`username\`, \`is_read\`),
        KEY \`idx_pwa_created\` (\`created_at\`)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `);
    pwaTablesReady = true;
  })().finally(() => {
    pwaTablesPromise = null;
  });
  return pwaTablesPromise;
};

// SSE Client streams registry: username -> Set of Express Response objects
const sseClients = new Map<string, Set<express.Response>>();

export const broadcastPwaNotification = async (
  username: string,
  notification: { id: string; channel: string; title: string; body: string; createdAt: string }
) => {
  const normUser = String(username || "").trim().toLowerCase();
  if (!normUser) return;
  try {
    const db = getPool();
    await ensurePwaNotificationTables();
    await db.execute(
      `INSERT INTO \`pwa_notification_inbox\` (id, username, channel, title, body, is_read) VALUES (?, ?, ?, ?, ?, 0)`,
      [notification.id, normUser, notification.channel, notification.title, notification.body]
    );
  } catch (err: any) {
    console.warn("pwa_notification_inbox insert error:", err?.message || err);
  }

  const clients = sseClients.get(normUser);
  if (clients && clients.size > 0) {
    const payload = `data: ${JSON.stringify(notification)}\n\n`;
    for (const res of clients) {
      try {
        res.write(payload);
      } catch {
        // drop dead socket
      }
    }
  }
};

export const mountPwaNotificationRoutes = (app: express.Express | express.Router): void => {
  const register = (
    method: "get" | "post" | "put" | "patch" | "delete",
    path: string,
    ...handlers: express.RequestHandler[]
  ) => {
    (app as any)[method](`/api/pwa${path}`, ...handlers);
    (app as any)[method](`/pwa${path}`, ...handlers);
  };

  // SSE Real-time browser notification stream (intranet-friendly, zero external services)
  register("get", "/notifications/stream", async (req, res) => {
    res.setHeader("Content-Type", "text/event-stream; charset=utf-8");
    res.setHeader("Cache-Control", "no-cache, no-transform");
    res.setHeader("Connection", "keep-alive");
    res.setHeader("X-Accel-Buffering", "no");
    res.flushHeaders?.();

    const username = String(req.query.username || "").trim().toLowerCase();
    if (!username) {
      res.write(`data: ${JSON.stringify({ error: "username required" })}\n\n`);
      return res.end();
    }

    await ensurePwaNotificationTables();

    if (!sseClients.has(username)) {
      sseClients.set(username, new Set());
    }
    sseClients.get(username)!.add(res);

    // Send keep-alive ping immediately
    res.write(`data: ${JSON.stringify({ type: "ping", time: new Date().toISOString() })}\n\n`);

    const heartbeat = setInterval(() => {
      try {
        res.write(`data: ${JSON.stringify({ type: "heartbeat" })}\n\n`);
      } catch {
        clearInterval(heartbeat);
      }
    }, 25000);

    req.on("close", () => {
      clearInterval(heartbeat);
      const set = sseClients.get(username);
      if (set) {
        set.delete(res);
        if (set.size === 0) sseClients.delete(username);
      }
      res.end();
    });
  });

  // Fetch inbox notifications
  register("get", "/notifications", async (req, res) => {
    try {
      const session = extractSession(req);
      const username = String(req.query.username || session?.username || "").trim().toLowerCase();
      if (!username) {
        return res.status(401).json({ error: "لطفاً ابتدا وارد حساب کاربری خود شوید." });
      }
      await ensurePwaNotificationTables();
      const db = getPool();
      const [rows] = await db.execute<RowDataPacket[]>(
        `SELECT id, channel, title, body, is_read AS isRead, created_at AS createdAt FROM \`pwa_notification_inbox\` WHERE username = ? ORDER BY created_at DESC LIMIT 100`,
        [username]
      );
      res.json(rows);
    } catch (err: any) {
      res.status(500).json({ error: err?.message || "خطا در دریافت اعلان‌ها." });
    }
  });

  // Mark notification as read
  register("post", "/notifications/mark-read", async (req, res) => {
    try {
      const session = extractSession(req);
      const username = String(req.body?.username || session?.username || "").trim().toLowerCase();
      const id = String(req.body?.id || "").trim();
      const markAll = Boolean(req.body?.markAll);

      await ensurePwaNotificationTables();
      const db = getPool();
      if (markAll && username) {
        await db.execute(`UPDATE \`pwa_notification_inbox\` SET is_read = 1 WHERE username = ?`, [username]);
      } else if (id) {
        await db.execute(`UPDATE \`pwa_notification_inbox\` SET is_read = 1 WHERE id = ?`, [id]);
      }
      res.json({ success: true });
    } catch (err: any) {
      res.status(500).json({ error: err?.message || "خطا در بروزرسانی اعلان‌ها." });
    }
  });
};
