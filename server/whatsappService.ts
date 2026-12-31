import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import type express from "express";
import type { Pool, RowDataPacket } from "mysql2/promise";
import QRCode from "qrcode";
import pino from "pino";
import makeWASocket, {
  BufferJSON,
  DisconnectReason,
  downloadMediaMessage,
  fetchLatestBaileysVersion,
  initAuthCreds,
  type AuthenticationCreds,
  type AuthenticationState,
  type SignalDataTypeMap,
  type WASocket,
} from "@whiskeysockets/baileys";
import { getPool, extractSession } from "./mysqlApi";
import {
  ensureOmnichannelTables,
  ingestIncomingMessage,
  registerWhatsAppSender,
  saveBase64MediaFile,
  type OmniMediaType,
} from "./omnichannelService";

const WA_MEDIA_ROOT = path.resolve(process.cwd(), "uploads", "wa_media");
const ensureWaMediaDir = () => {
  if (!fs.existsSync(WA_MEDIA_ROOT)) {
    fs.mkdirSync(WA_MEDIA_ROOT, { recursive: true });
  }
};

const mimeToExt = (mime: string): string => {
  const m = mime.toLowerCase().split(";")[0].trim();
  if (m === "image/jpeg") return ".jpg";
  if (m === "image/png") return ".png";
  if (m === "image/webp") return ".webp";
  if (m === "video/mp4") return ".mp4";
  if (m === "audio/ogg") return ".ogg";
  if (m === "audio/mpeg") return ".mp3";
  if (m === "audio/mp4") return ".m4a";
  if (m === "application/pdf") return ".pdf";
  return ".bin";
};

// =====================================================================
// Database Schema for Per-User WhatsApp Sessions & Auth Keys
// =====================================================================

let waTablesReady = false;
let waTablesPromise: Promise<void> | null = null;

export const ensureWhatsappTables = async (): Promise<void> => {
  if (waTablesReady) return;
  if (waTablesPromise) return waTablesPromise;
  waTablesPromise = (async () => {
    const db = getPool();
    await db.query(`
      CREATE TABLE IF NOT EXISTS \`wa_sessions\` (
        \`username\` VARCHAR(128) NOT NULL,
        \`status\` VARCHAR(32) NOT NULL DEFAULT 'disconnected',
        \`phone_number\` VARCHAR(40) NULL,
        \`push_name\` VARCHAR(160) NULL,
        \`last_error\` TEXT NULL,
        \`updated_at\` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        PRIMARY KEY (\`username\`)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `);

    await db.query(`
      CREATE TABLE IF NOT EXISTS \`wa_auth_keys\` (
        \`username\` VARCHAR(128) NOT NULL,
        \`key_id\` VARCHAR(255) NOT NULL,
        \`key_value\` LONGTEXT NOT NULL,
        \`updated_at\` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        PRIMARY KEY (\`username\`, \`key_id\`)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `);

    waTablesReady = true;
  })().finally(() => {
    waTablesPromise = null;
  });
  return waTablesPromise;
};

// =====================================================================
// MySQL-Backed Baileys Auth State (per AutoLead user)
// =====================================================================

const useMySQLAuthState = async (
  db: Pool,
  username: string
): Promise<{ state: AuthenticationState; saveCreds: () => Promise<void>; clearAll: () => Promise<void> }> => {
  await ensureWhatsappTables();

  const readData = async (keyId: string): Promise<any | null> => {
    const [rows] = await db.query<RowDataPacket[]>(
      "SELECT key_value FROM `wa_auth_keys` WHERE username = ? AND key_id = ? LIMIT 1",
      [username, keyId]
    );
    if (!rows[0]?.key_value) return null;
    return JSON.parse(String(rows[0].key_value), BufferJSON.reviver);
  };

  const writeData = async (keyId: string, data: any): Promise<void> => {
    const serialized = JSON.stringify(data, BufferJSON.replacer);
    await db.execute(
      `INSERT INTO \`wa_auth_keys\` (username, key_id, key_value)
       VALUES (?, ?, ?)
       ON DUPLICATE KEY UPDATE key_value = VALUES(key_value)`,
      [username, keyId, serialized]
    );
  };

  const removeData = async (keyId: string): Promise<void> => {
    await db.execute("DELETE FROM `wa_auth_keys` WHERE username = ? AND key_id = ?", [
      username,
      keyId,
    ]);
  };

  const creds: AuthenticationCreds = (await readData("creds")) || initAuthCreds();

  return {
    state: {
      creds,
      keys: {
        get: async <T extends keyof SignalDataTypeMap>(type: T, ids: string[]) => {
          const data: { [id: string]: SignalDataTypeMap[T] } = {};
          await Promise.all(
            ids.map(async (id) => {
              const value = await readData(`${type}-${id}`);
              if (value) data[id] = value;
            })
          );
          return data;
        },
        set: async (data: any) => {
          const tasks: Promise<void>[] = [];
          for (const category of Object.keys(data || {})) {
            for (const id of Object.keys(data[category] || {})) {
              const value = data[category][id];
              const keyId = `${category}-${id}`;
              tasks.push(value ? writeData(keyId, value) : removeData(keyId));
            }
          }
          await Promise.all(tasks);
        },
      },
    },
    saveCreds: async () => {
      await writeData("creds", creds);
    },
    clearAll: async () => {
      await db.execute("DELETE FROM `wa_auth_keys` WHERE username = ?", [username]);
    },
  };
};

// =====================================================================
// In-Memory Active Socket Manager
// =====================================================================

interface RuntimeWaSession {
  socket: WASocket | null;
  status: "disconnected" | "connecting" | "qr" | "connected";
  qrDataUrl: string | null;
  phoneNumber: string | null;
  pushName: string | null;
  lastError: string | null;
  clearAllAuth?: () => Promise<void>;
}

const sessions = new Map<string, RuntimeWaSession>();
const silentLogger = pino({ level: "silent" });

const persistSessionStatus = async (username: string, rt: RuntimeWaSession) => {
  try {
    const db = getPool();
    await ensureWhatsappTables();
    await db.execute(
      `INSERT INTO \`wa_sessions\` (username, status, phone_number, push_name, last_error)
       VALUES (?, ?, ?, ?, ?)
       ON DUPLICATE KEY UPDATE status = VALUES(status), phone_number = VALUES(phone_number), push_name = VALUES(push_name), last_error = VALUES(last_error)`,
      [username, rt.status, rt.phoneNumber, rt.pushName, rt.lastError]
    );
  } catch {}
};

const normalizeToJid = (raw: string): string => {
  const s = String(raw || "").trim();
  if (s.includes("@")) return s;
  let digits = s
    .replace(/[۰-۹]/g, (d) => String("۰۱۲۳۴۵۶۷۸۹".indexOf(d)))
    .replace(/\D/g, "");
  if (digits.startsWith("0098")) digits = digits.slice(4);
  if (digits.startsWith("09") && digits.length === 11) digits = `98${digits.slice(1)}`;
  if (digits.startsWith("9") && digits.length === 10) digits = `98${digits}`;
  return `${digits}@s.whatsapp.net`;
};

const extractPhoneFromJid = (jid: string): string => {
  const part = String(jid || "").split("@")[0].split(":")[0];
  return /^\d{7,15}$/.test(part) ? part : "";
};

const startUserWhatsAppSession = async (username: string): Promise<RuntimeWaSession> => {
  const existing = sessions.get(username);
  if (existing?.socket && (existing.status === "connected" || existing.status === "connecting" || existing.status === "qr")) {
    return existing;
  }

  const db = getPool();
  await ensureWhatsappTables();
  await ensureOmnichannelTables();

  const auth = await useMySQLAuthState(db, username);
  const rt: RuntimeWaSession = {
    socket: null,
    status: "connecting",
    qrDataUrl: null,
    phoneNumber: null,
    pushName: null,
    lastError: null,
    clearAllAuth: auth.clearAll,
  };
  sessions.set(username, rt);
  await persistSessionStatus(username, rt);

  let version: [number, number, number] | undefined;
  try {
    const v = await fetchLatestBaileysVersion();
    version = v.version;
  } catch {
    // Fallback to default bundled version
  }

  const sock = makeWASocket({
    version,
    auth: auth.state,
    logger: silentLogger,
    printQRInTerminal: false,
    browser: ["AutoLead CRM", "Chrome", "124.0"],
    syncFullHistory: false,
    markOnlineOnConnect: false,
  });

  rt.socket = sock;

  sock.ev.on("creds.update", () => {
    void auth.saveCreds();
  });

  sock.ev.on("connection.update", async (update) => {
    const { connection, lastDisconnect, qr } = update;
    if (qr) {
      try {
        rt.qrDataUrl = await QRCode.toDataURL(qr, { width: 280, margin: 1 });
        rt.status = "qr";
        rt.lastError = null;
        await persistSessionStatus(username, rt);
      } catch (err: any) {
        rt.lastError = err?.message || "خطا در تولید کد QR";
      }
    }

    if (connection === "open") {
      rt.status = "connected";
      rt.qrDataUrl = null;
      rt.lastError = null;
      const userId = sock.user?.id || "";
      rt.phoneNumber = extractPhoneFromJid(userId) || null;
      rt.pushName = sock.user?.name || null;
      await persistSessionStatus(username, rt);
    }

    if (connection === "close") {
      const code = (lastDisconnect?.error as any)?.output?.statusCode;
      const loggedOut = code === DisconnectReason.loggedOut;
      rt.socket = null;
      rt.qrDataUrl = null;
      if (loggedOut) {
        rt.status = "disconnected";
        rt.phoneNumber = null;
        rt.pushName = null;
        rt.lastError = "نشست واتساپ خارج شده است. لطفاً دوباره QR را اسکن کنید.";
        await auth.clearAll().catch(() => {});
        await persistSessionStatus(username, rt);
      } else {
        rt.status = "disconnected";
        rt.lastError = (lastDisconnect?.error as any)?.message || "اتصال واتساپ قطع شد.";
        await persistSessionStatus(username, rt);
      }
    }
  });

  sock.ev.on("messages.upsert", async ({ messages, type }) => {
    if (type !== "notify" && type !== "append") return;
    for (const msg of messages) {
      try {
        if (!msg.message || !msg.key?.remoteJid) continue;
        const jid = msg.key.remoteJid;
        if (jid === "status@broadcast" || jid.endsWith("@newsletter")) continue;
        if (msg.key.fromMe) continue;

        const m = msg.message;
        let msgType: OmniMediaType = "text";
        let text = "";
        let mediaUrl: string | undefined;
        let mediaMime: string | undefined;
        let mediaFilename: string | undefined;

        if (m.conversation) {
          text = m.conversation;
        } else if (m.extendedTextMessage?.text) {
          text = m.extendedTextMessage.text;
        } else if (m.imageMessage) {
          msgType = "photo";
          text = m.imageMessage.caption || "";
          mediaMime = m.imageMessage.mimetype || "image/jpeg";
        } else if (m.videoMessage) {
          msgType = "video";
          text = m.videoMessage.caption || "";
          mediaMime = m.videoMessage.mimetype || "video/mp4";
        } else if (m.audioMessage) {
          msgType = m.audioMessage.ptt ? "voice" : "audio";
          mediaMime = m.audioMessage.mimetype || "audio/ogg";
        } else if (m.documentMessage) {
          msgType = "document";
          text = m.documentMessage.caption || "";
          mediaMime = m.documentMessage.mimetype || "application/octet-stream";
          mediaFilename = m.documentMessage.fileName || undefined;
        } else {
          continue;
        }

        // Safely download media payload to confined folder
        if (msgType !== "text" && rt.socket) {
          try {
            const buf = (await downloadMediaMessage(
              msg,
              "buffer",
              {},
              { logger: silentLogger, reuploadRequest: rt.socket.updateMediaMessage }
            )) as Buffer;
            if (Buffer.isBuffer(buf) && buf.length > 0 && buf.length <= 20 * 1024 * 1024) {
              ensureWaMediaDir();
              const ext = mimeToExt(mediaMime || "");
              const safeOwner = username.replace(/[^a-zA-Z0-9_-]/g, "_").slice(0, 32) || "u";
              const stored = `${safeOwner}_${crypto.randomUUID()}${ext}`;
              const fullPath = path.resolve(WA_MEDIA_ROOT, stored);
              if (fullPath.startsWith(WA_MEDIA_ROOT + path.sep)) {
                fs.writeFileSync(fullPath, buf);
                mediaUrl = `/api/whatsapp/media/${stored}`;
              }
            }
          } catch (dlErr: any) {
            console.warn("WA media download skipped:", dlErr?.message || dlErr);
          }
        }

        const phone = extractPhoneFromJid(jid);
        await ingestIncomingMessage({
          channel: "whatsapp",
          externalChatId: jid,
          ownerUsername: username,
          displayName: msg.pushName || phone || jid,
          phone: phone || undefined,
          messageType: msgType,
          textContent: text,
          mediaUrl,
          mediaMime,
          mediaFilename,
          externalMessageId: msg.key.id || undefined,
          skipAutoReply: type === "append",
        });
      } catch (err: any) {
        console.warn("WA upsert error:", err?.message || err);
      }
    }
  });

  return rt;
};

const sendViaUserWhatsApp = async (params: {
  ownerUsername: string;
  jidOrPhone: string;
  mediaType: OmniMediaType;
  text?: string;
  file?: { buffer: Buffer; filename: string; contentType: string };
  mediaUrl?: string;
}): Promise<{ externalMessageId?: string }> => {
  const rt = sessions.get(params.ownerUsername);
  if (!rt?.socket || rt.status !== "connected") {
    throw new Error("نشست واتساپ شما متصل نیست. لطفاً ابتدا از بخش واتساپ وارد شوید.");
  }

  const jid = normalizeToJid(params.jidOrPhone);
  const text = String(params.text || "").trim();
  const type = params.mediaType || "text";
  let payload: any;

  if (params.file) {
    if (type === "photo") {
      payload = { image: params.file.buffer, caption: text || undefined, mimetype: params.file.contentType };
    } else if (type === "video") {
      payload = { video: params.file.buffer, caption: text || undefined, mimetype: params.file.contentType };
    } else if (type === "voice" || type === "audio") {
      payload = {
        audio: params.file.buffer,
        ptt: type === "voice",
        mimetype: params.file.contentType || "audio/ogg; codecs=opus",
      };
    } else {
      payload = {
        document: params.file.buffer,
        fileName: params.file.filename,
        mimetype: params.file.contentType || "application/octet-stream",
        caption: text || undefined,
      };
    }
  } else {
    payload = { text };
  }

  const res = await rt.socket.sendMessage(jid, payload);
  return { externalMessageId: res?.key?.id || undefined };
};

// Register sender callback for Unified Inbox replies
registerWhatsAppSender(sendViaUserWhatsApp);

// =====================================================================
// Express Routes (per-user isolated)
// =====================================================================

const requireAuth: express.RequestHandler = (req, res, next) => {
  const session = extractSession(req);
  if (!session) {
    return res.status(401).json({ error: "لطفاً ابتدا وارد حساب کاربری خود شوید." });
  }
  (req as any).session = session;
  next();
};

export const mountWhatsappRoutes = (app: express.Express | express.Router): void => {
  const register = (
    method: "get" | "post" | "delete",
    routePath: string,
    ...handlers: express.RequestHandler[]
  ) => {
    (app as any)[method](`/api/whatsapp${routePath}`, ...handlers);
    (app as any)[method](`/whatsapp${routePath}`, ...handlers);
  };

  register("get", "/status", requireAuth, async (req, res) => {
    try {
      const session = (req as any).session;
      const username = String(session.username);
      const db = getPool();
      await ensureWhatsappTables();
      await ensureOmnichannelTables();

      const rt = sessions.get(username);
      const [dbRows] = await db.query<RowDataPacket[]>(
        "SELECT * FROM `wa_sessions` WHERE username = ? LIMIT 1",
        [username]
      );
      const [cntRows] = await db.query<RowDataPacket[]>(
        "SELECT COUNT(*) AS c FROM `omni_conversations` WHERE channel = 'whatsapp' AND owner_username = ?",
        [username]
      );

      res.json({
        username,
        status: rt?.status || dbRows[0]?.status || "disconnected",
        qrDataUrl: rt?.qrDataUrl || null,
        phoneNumber: rt?.phoneNumber || dbRows[0]?.phone_number || null,
        pushName: rt?.pushName || dbRows[0]?.push_name || null,
        lastError: rt?.lastError || dbRows[0]?.last_error || null,
        syncedChatsCount: Number(cntRows[0]?.c || 0),
      });
    } catch (err: any) {
      res.status(500).json({ error: err?.message || "خطا در دریافت وضعیت واتساپ." });
    }
  });

  register("post", "/connect", requireAuth, async (req, res) => {
    try {
      const session = (req as any).session;
      const username = String(session.username);
      const rt = await startUserWhatsAppSession(username);
      res.json({
        success: true,
        status: rt.status,
        qrDataUrl: rt.qrDataUrl,
        phoneNumber: rt.phoneNumber,
      });
    } catch (err: any) {
      res.status(500).json({ error: err?.message || "خطا در راه‌اندازی نشست واتساپ." });
    }
  });

  register("post", "/logout", requireAuth, async (req, res) => {
    try {
      const session = (req as any).session;
      const username = String(session.username);
      const rt = sessions.get(username);
      if (rt?.socket) {
        try {
          await rt.socket.logout();
        } catch {
          try {
            rt.socket.end(undefined);
          } catch {}
        }
      }
      if (rt?.clearAllAuth) await rt.clearAllAuth().catch(() => {});
      const db = getPool();
      await ensureWhatsappTables();
      await db.execute("DELETE FROM `wa_auth_keys` WHERE username = ?", [username]);
      await db.execute(
        "UPDATE `wa_sessions` SET status = 'disconnected', phone_number = NULL, push_name = NULL, last_error = NULL WHERE username = ?",
        [username]
      );
      sessions.delete(username);
      res.json({ success: true, status: "disconnected" });
    } catch (err: any) {
      res.status(500).json({ error: err?.message || "خطا در خروج از واتساپ." });
    }
  });

  register("post", "/send", requireAuth, async (req, res) => {
    try {
      const session = (req as any).session;
      const username = String(session.username);
      const to = String(req.body?.to || req.body?.phone || "").trim();
      const text = String(req.body?.text || req.body?.message || "").trim();
      const mediaType = (String(req.body?.mediaType || "text").trim() || "text") as OmniMediaType;
      const mediaDataUrl = String(req.body?.mediaDataUrl || "").trim();
      const mediaFilename = String(req.body?.mediaFilename || "").trim();

      if (!to) return res.status(400).json({ error: "شماره یا شناسه گیرنده الزامی است." });
      if (!text && !mediaDataUrl) {
        return res.status(400).json({ error: "متن پیام یا فایل پیوست الزامی است." });
      }

      let fileForSend: { buffer: Buffer; filename: string; contentType: string } | undefined;
      if (mediaDataUrl) {
        const saved = saveBase64MediaFile(mediaDataUrl, mediaFilename);
        fileForSend = { buffer: saved.buffer, filename: saved.filename, contentType: saved.mime };
      }

      const result = await sendViaUserWhatsApp({
        ownerUsername: username,
        jidOrPhone: to,
        mediaType: fileForSend ? mediaType : "text",
        text,
        file: fileForSend,
      });

      // Also persist outbound message into unified inbox
      const jid = normalizeToJid(to);
      const db = getPool();
      await ensureOmnichannelTables();
      const phone = extractPhoneFromJid(jid);
      await db.execute(
        `INSERT INTO \`omni_conversations\` (channel, external_chat_id, owner_username, display_name, phone, last_message_text, last_message_at, status)
         VALUES ('whatsapp', ?, ?, ?, ?, ?, NOW(), 'open')
         ON DUPLICATE KEY UPDATE last_message_text = VALUES(last_message_text), last_message_at = NOW()`,
        [jid, username, phone || jid, phone || null, (text || `[${mediaType}]`).slice(0, 500)]
      );
      const [cRows] = await db.query<RowDataPacket[]>(
        "SELECT id FROM `omni_conversations` WHERE channel = 'whatsapp' AND external_chat_id = ? AND owner_username = ? LIMIT 1",
        [jid, username]
      );
      if (cRows[0]) {
        await db.execute(
          `INSERT INTO \`omni_messages\` (conversation_id, channel, direction, sender_type, sender_name, message_type, text_content, external_message_id, status)
           VALUES (?, 'whatsapp', 'out', 'agent', ?, ?, ?, ?, 'sent')`,
          [
            cRows[0].id,
            session.fullName || username,
            fileForSend ? mediaType : "text",
            text || null,
            result.externalMessageId || null,
          ]
        );
      }

      res.json({ success: true, ...result });
    } catch (err: any) {
      res.status(500).json({ error: err?.message || "خطا در ارسال پیام واتساپ." });
    }
  });

  // Authenticated media serving (strict ownership check by filename prefix)
  register("get", "/media/:filename", requireAuth, (req, res) => {
    const session = (req as any).session;
    const isFull = session.isAdmin || session.permissionLevel === 0 || session.permissionLevel >= 10;
    const rawName = path.basename(String(req.params.filename || ""));
    if (!/^[a-zA-Z0-9_-]+_[a-f0-9-]{36}\.[a-z0-9]{2,5}$/i.test(rawName)) {
      return res.status(400).json({ error: "نام فایل نامعتبر است." });
    }
    const safeOwner = String(session.username).replace(/[^a-zA-Z0-9_-]/g, "_").slice(0, 32) || "u";
    if (!isFull && !rawName.startsWith(`${safeOwner}_`)) {
      return res.status(403).json({ error: "دسترسی به این فایل مجاز نیست." });
    }
    const fullPath = path.resolve(WA_MEDIA_ROOT, rawName);
    if (!fullPath.startsWith(WA_MEDIA_ROOT + path.sep) || !fs.existsSync(fullPath)) {
      return res.status(404).json({ error: "فایل یافت نشد." });
    }
    res.sendFile(fullPath);
  });
};
