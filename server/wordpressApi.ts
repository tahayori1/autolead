import type express from "express";
import type { Pool, RowDataPacket } from "mysql2/promise";
import { getPool, extractSession, resolveActualTableName } from "./mysqlApi";
import {
  buildInventoryListDigest,
  getInventoryItems,
  type ParsedInventoryItem,
} from "./systemNotifications";

let wpTablesReady = false;
let wpTablesPromise: Promise<void> | null = null;

export const ensureWordpressTables = async (): Promise<void> => {
  if (wpTablesReady) return;
  if (wpTablesPromise) return wpTablesPromise;
  wpTablesPromise = (async () => {
    const db = getPool();

    // 1. WordPress Site Configuration
    await db.query(`
      CREATE TABLE IF NOT EXISTS \`wordpress_site_config\` (
        \`id\` INT NOT NULL AUTO_INCREMENT,
        \`site_url\` VARCHAR(255) NOT NULL,
        \`wp_username\` VARCHAR(128) NOT NULL,
        \`wp_app_password\` VARCHAR(255) NOT NULL,
        \`updated_by\` VARCHAR(128) NULL,
        \`updated_at\` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        PRIMARY KEY (\`id\`)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `);

    // 2. WordPress Pages Cache (including WooCommerce default pages)
    await db.query(`
      CREATE TABLE IF NOT EXISTS \`wp_pages_cache\` (
        \`id\` INT NOT NULL AUTO_INCREMENT,
        \`wp_id\` INT NOT NULL UNIQUE,
        \`parent\` INT NOT NULL DEFAULT 0,
        \`menu_order\` INT NOT NULL DEFAULT 0,
        \`title\` VARCHAR(500) NOT NULL,
        \`slug\` VARCHAR(255) NOT NULL,
        \`status\` VARCHAR(60) NOT NULL DEFAULT 'publish',
        \`link\` VARCHAR(1000) NULL,
        \`content_html\` LONGTEXT NULL,
        \`excerpt_html\` TEXT NULL,
        \`is_woocommerce_page\` TINYINT(1) NOT NULL DEFAULT 0,
        \`raw_json\` LONGTEXT NULL,
        \`synced_at\` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        PRIMARY KEY (\`id\`),
        UNIQUE KEY \`uniq_wp_page_id\` (\`wp_id\`),
        KEY \`idx_wp_pages_parent\` (\`parent\`),
        KEY \`idx_wp_pages_slug\` (\`slug\`)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `);

    // 3. WordPress Posts Cache
    await db.query(`
      CREATE TABLE IF NOT EXISTS \`wp_posts_cache\` (
        \`id\` INT NOT NULL AUTO_INCREMENT,
        \`wp_id\` INT NOT NULL UNIQUE,
        \`title\` VARCHAR(500) NOT NULL,
        \`slug\` VARCHAR(255) NOT NULL,
        \`status\` VARCHAR(60) NOT NULL DEFAULT 'publish',
        \`post_date\` DATETIME NULL,
        \`link\` VARCHAR(1000) NULL,
        \`categories_json\` TEXT NULL,
        \`tags_json\` TEXT NULL,
        \`featured_media_url\` VARCHAR(1000) NULL,
        \`content_html\` LONGTEXT NULL,
        \`excerpt_html\` TEXT NULL,
        \`raw_json\` LONGTEXT NULL,
        \`synced_at\` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        PRIMARY KEY (\`id\`),
        UNIQUE KEY \`uniq_wp_post_id\` (\`wp_id\`),
        KEY \`idx_wp_posts_slug\` (\`slug\`),
        KEY \`idx_wp_posts_date\` (\`post_date\`)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `);

    // 4. WooCommerce Products Cache
    await db.query(`
      CREATE TABLE IF NOT EXISTS \`wp_products_cache\` (
        \`id\` INT NOT NULL AUTO_INCREMENT,
        \`wp_id\` INT NOT NULL UNIQUE,
        \`name\` VARCHAR(500) NOT NULL,
        \`slug\` VARCHAR(255) NOT NULL,
        \`status\` VARCHAR(60) NOT NULL DEFAULT 'publish',
        \`type\` VARCHAR(60) NOT NULL DEFAULT 'simple',
        \`price\` DECIMAL(15,2) NULL DEFAULT 0,
        \`regular_price\` DECIMAL(15,2) NULL DEFAULT 0,
        \`sale_price\` DECIMAL(15,2) NULL DEFAULT 0,
        \`stock_status\` VARCHAR(60) NOT NULL DEFAULT 'instock',
        \`stock_quantity\` INT NULL,
        \`sku\` VARCHAR(120) NULL,
        \`categories_json\` TEXT NULL,
        \`images_json\` TEXT NULL,
        \`permalink\` VARCHAR(1000) NULL,
        \`description_html\` LONGTEXT NULL,
        \`short_description_html\` TEXT NULL,
        \`raw_json\` LONGTEXT NULL,
        \`synced_at\` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        PRIMARY KEY (\`id\`),
        UNIQUE KEY \`uniq_wp_prod_id\` (\`wp_id\`),
        KEY \`idx_wp_prod_slug\` (\`slug\`),
        KEY \`idx_wp_prod_stock\` (\`stock_status\`),
        KEY \`idx_wp_prod_price\` (\`price\`)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `);

    // 5. Sync History Log
    await db.query(`
      CREATE TABLE IF NOT EXISTS \`wp_sync_history\` (
        \`id\` INT NOT NULL AUTO_INCREMENT,
        \`sync_type\` VARCHAR(60) NOT NULL,
        \`items_synced\` INT NOT NULL DEFAULT 0,
        \`details_json\` TEXT NULL,
        \`synced_by\` VARCHAR(128) NULL,
        \`created_at\` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
        PRIMARY KEY (\`id\`),
        KEY \`idx_wp_sync_type\` (\`sync_type\`),
        KEY \`idx_wp_sync_created\` (\`created_at\`)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `);

    wpTablesReady = true;
  })().finally(() => {
    wpTablesPromise = null;
  });
  return wpTablesPromise;
};

export interface WpConfigRow extends RowDataPacket {
  id: number;
  site_url: string;
  wp_username: string;
  wp_app_password: string;
  updated_by?: string;
  updated_at?: string;
}

const getWordpressConfig = async (db: Pool): Promise<WpConfigRow | null> => {
  await ensureWordpressTables();
  const [rows] = await db.query<WpConfigRow[]>(
    "SELECT * FROM `wordpress_site_config` ORDER BY id DESC LIMIT 1"
  );
  return rows[0] || null;
};

const requireAdmin: express.RequestHandler = (req, res, next) => {
  const session = extractSession(req);
  if (!session) {
    return res.status(401).json({ error: "لطفاً ابتدا وارد حساب کاربری خود شوید." });
  }
  const isFull = session.isAdmin || session.permissionLevel === 0 || session.permissionLevel >= 10;
  if (!isFull) {
    return res.status(403).json({ error: "فقط مدیر کل مجاز به مدیریت سایت وردپرس است." });
  }
  (req as any).session = session;
  next();
};

export const callWpApi = async (
  config: { site_url: string; wp_username: string; wp_app_password: string },
  endpoint: string,
  method = "GET",
  body?: any
): Promise<any> => {
  const base = config.site_url.replace(/\/+$/, "");
  let cleanEndpoint = endpoint.replace(/^\/+/, "");

  let url = "";
  if (cleanEndpoint.startsWith("http://") || cleanEndpoint.startsWith("https://")) {
    url = cleanEndpoint;
  } else if (cleanEndpoint.startsWith("wp-json/")) {
    url = `${base}/${cleanEndpoint}`;
  } else if (cleanEndpoint.startsWith("wc/") || cleanEndpoint.startsWith("wp/")) {
    url = `${base}/wp-json/${cleanEndpoint}`;
  } else {
    url = `${base}/wp-json/wp/v2/${cleanEndpoint}`;
  }

  const authHeader =
    "Basic " + Buffer.from(`${config.wp_username}:${config.wp_app_password}`).toString("base64");

  const res = await fetch(url, {
    method,
    headers: {
      "Content-Type": "application/json",
      Authorization: authHeader,
      Accept: "application/json",
    },
    body: body ? JSON.stringify(body) : undefined,
  });

  const text = await res.text();
  let data: any = {};
  try {
    data = text ? JSON.parse(text) : {};
  } catch {
    data = { rawText: text };
  }

  if (!res.ok) {
    throw new Error(data?.message || data?.code || `WordPress API error (${res.status})`);
  }
  return data;
};

// =====================================================================
// Fetch All Remote Data with Pagination
// =====================================================================

const fetchAllWpPages = async (cfg: WpConfigRow): Promise<any[]> => {
  const all: any[] = [];
  let page = 1;
  while (page <= 10) {
    const res = await callWpApi(cfg, `pages?per_page=100&page=${page}&orderby=menu_order&order=asc`);
    if (!Array.isArray(res) || res.length === 0) break;
    all.push(...res);
    if (res.length < 100) break;
    page++;
  }
  return all;
};

const fetchAllWpPosts = async (cfg: WpConfigRow): Promise<any[]> => {
  const all: any[] = [];
  let page = 1;
  while (page <= 10) {
    const res = await callWpApi(cfg, `posts?per_page=100&page=${page}&orderby=date&order=desc`);
    if (!Array.isArray(res) || res.length === 0) break;
    all.push(...res);
    if (res.length < 100) break;
    page++;
  }
  return all;
};

const fetchAllWcProducts = async (cfg: WpConfigRow): Promise<any[]> => {
  const all: any[] = [];
  let page = 1;

  // 1. Try WooCommerce REST API endpoint (/wp-json/wc/v3/products)
  try {
    while (page <= 10) {
      const res = await callWpApi(cfg, `wc/v3/products?per_page=100&page=${page}`);
      if (!Array.isArray(res) || res.length === 0) break;
      all.push(...res);
      if (res.length < 100) break;
      page++;
    }
    if (all.length > 0) return all;
  } catch (err: any) {
    console.warn("WooCommerce wc/v3/products endpoint attempt failed:", err?.message);
  }

  // 2. Fallback to WordPress custom post type (/wp-json/wp/v2/product)
  try {
    page = 1;
    while (page <= 10) {
      const res = await callWpApi(cfg, `product?per_page=100&page=${page}`);
      if (!Array.isArray(res) || res.length === 0) break;
      all.push(...res);
      if (res.length < 100) break;
      page++;
    }
  } catch (err: any) {
    console.warn("WooCommerce wp/v2/product endpoint fallback attempt failed:", err?.message);
  }

  return all;
};

// =====================================================================
// Batch Database Persistence (AutoLead MySQL)
// =====================================================================

const savePagesToDatabase = async (db: Pool, pages: any[]): Promise<number> => {
  if (!pages.length) return 0;
  const CHUNK_SIZE = 40;
  let savedCount = 0;

  for (let i = 0; i < pages.length; i += CHUNK_SIZE) {
    const chunk = pages.slice(i, i + CHUNK_SIZE);
    for (const p of chunk) {
      const slug = String(p.slug || "").trim().toLowerCase();
      const content = String(p.content?.rendered || "");
      const isWc =
        ["shop", "cart", "checkout", "my-account"].includes(slug) ||
        content.includes("woocommerce") ||
        content.includes("[woocommerce_");

      await db.query(
        `
        INSERT INTO \`wp_pages_cache\` (
          \`wp_id\`, \`parent\`, \`menu_order\`, \`title\`, \`slug\`, \`status\`, \`link\`, \`content_html\`, \`excerpt_html\`, \`is_woocommerce_page\`, \`raw_json\`
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON DUPLICATE KEY UPDATE
          \`parent\` = VALUES(\`parent\`),
          \`menu_order\` = VALUES(\`menu_order\`),
          \`title\` = VALUES(\`title\`),
          \`slug\` = VALUES(\`slug\`),
          \`status\` = VALUES(\`status\`),
          \`link\` = VALUES(\`link\`),
          \`content_html\` = VALUES(\`content_html\`),
          \`excerpt_html\` = VALUES(\`excerpt_html\`),
          \`is_woocommerce_page\` = VALUES(\`is_woocommerce_page\`),
          \`raw_json\` = VALUES(\`raw_json\`),
          \`synced_at\` = CURRENT_TIMESTAMP
      `,
        [
          p.id,
          p.parent || 0,
          p.menu_order || 0,
          p.title?.rendered || p.title || "بدون عنوان",
          p.slug || "",
          p.status || "publish",
          p.link || "",
          p.content?.rendered || "",
          p.excerpt?.rendered || "",
          isWc ? 1 : 0,
          JSON.stringify(p),
        ]
      );
      savedCount++;
    }
  }
  return savedCount;
};

const savePostsToDatabase = async (db: Pool, posts: any[]): Promise<number> => {
  if (!posts.length) return 0;
  const CHUNK_SIZE = 40;
  let savedCount = 0;

  for (let i = 0; i < posts.length; i += CHUNK_SIZE) {
    const chunk = posts.slice(i, i + CHUNK_SIZE);
    for (const p of chunk) {
      const postDate = p.date ? new Date(p.date) : null;
      await db.query(
        `
        INSERT INTO \`wp_posts_cache\` (
          \`wp_id\`, \`title\`, \`slug\`, \`status\`, \`post_date\`, \`link\`, \`categories_json\`, \`tags_json\`, \`featured_media_url\`, \`content_html\`, \`excerpt_html\`, \`raw_json\`
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON DUPLICATE KEY UPDATE
          \`title\` = VALUES(\`title\`),
          \`slug\` = VALUES(\`slug\`),
          \`status\` = VALUES(\`status\`),
          \`post_date\` = VALUES(\`post_date\`),
          \`link\` = VALUES(\`link\`),
          \`categories_json\` = VALUES(\`categories_json\`),
          \`tags_json\` = VALUES(\`tags_json\`),
          \`featured_media_url\` = VALUES(\`featured_media_url\`),
          \`content_html\` = VALUES(\`content_html\`),
          \`excerpt_html\` = VALUES(\`excerpt_html\`),
          \`raw_json\` = VALUES(\`raw_json\`),
          \`synced_at\` = CURRENT_TIMESTAMP
      `,
        [
          p.id,
          p.title?.rendered || p.title || "بدون عنوان",
          p.slug || "",
          p.status || "publish",
          postDate,
          p.link || "",
          JSON.stringify(p.categories || []),
          JSON.stringify(p.tags || []),
          p.jetpack_featured_media_url || null,
          p.content?.rendered || "",
          p.excerpt?.rendered || "",
          JSON.stringify(p),
        ]
      );
      savedCount++;
    }
  }
  return savedCount;
};

const saveProductsToDatabase = async (db: Pool, products: any[]): Promise<number> => {
  if (!products.length) return 0;
  const CHUNK_SIZE = 40;
  let savedCount = 0;

  for (let i = 0; i < products.length; i += CHUNK_SIZE) {
    const chunk = products.slice(i, i + CHUNK_SIZE);
    for (const pr of chunk) {
      const name = pr.name || pr.title?.rendered || pr.title || "محصول ووکامرس";
      const price = Number(pr.price || 0);
      const regularPrice = Number(pr.regular_price || 0);
      const salePrice = Number(pr.sale_price || 0);

      await db.query(
        `
        INSERT INTO \`wp_products_cache\` (
          \`wp_id\`, \`name\`, \`slug\`, \`status\`, \`type\`, \`price\`, \`regular_price\`, \`sale_price\`, \`stock_status\`, \`stock_quantity\`, \`sku\`, \`categories_json\`, \`images_json\`, \`permalink\`, \`description_html\`, \`short_description_html\`, \`raw_json\`
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON DUPLICATE KEY UPDATE
          \`name\` = VALUES(\`name\`),
          \`slug\` = VALUES(\`slug\`),
          \`status\` = VALUES(\`status\`),
          \`type\` = VALUES(\`type\`),
          \`price\` = VALUES(\`price\`),
          \`regular_price\` = VALUES(\`regular_price\`),
          \`sale_price\` = VALUES(\`sale_price\`),
          \`stock_status\` = VALUES(\`stock_status\`),
          \`stock_quantity\` = VALUES(\`stock_quantity\`),
          \`sku\` = VALUES(\`sku\`),
          \`categories_json\` = VALUES(\`categories_json\`),
          \`images_json\` = VALUES(\`images_json\`),
          \`permalink\` = VALUES(\`permalink\`),
          \`description_html\` = VALUES(\`description_html\`),
          \`short_description_html\` = VALUES(\`short_description_html\`),
          \`raw_json\` = VALUES(\`raw_json\`),
          \`synced_at\` = CURRENT_TIMESTAMP
      `,
        [
          pr.id,
          name,
          pr.slug || "",
          pr.status || "publish",
          pr.type || "simple",
          price,
          regularPrice,
          salePrice,
          pr.stock_status || "instock",
          pr.stock_quantity ?? null,
          pr.sku || null,
          JSON.stringify(pr.categories || []),
          JSON.stringify(pr.images || []),
          pr.permalink || pr.link || "",
          pr.description || pr.content?.rendered || "",
          pr.short_description || pr.excerpt?.rendered || "",
          JSON.stringify(pr),
        ]
      );
      savedCount++;
    }
  }
  return savedCount;
};

// =====================================================================
// Rich WordPress HTML Table Generator for Inventory Sync
// =====================================================================

const formatDescriptionsHtml = (desc: string): string => {
  if (!desc) return '<span style="color: #94a3b8;">-</span>';

  // Check if description contains tabbed columns (table format)
  if (desc.includes("\t")) {
    const lines = desc.split(/\r?\n/).filter((l) => l.trim().length > 0);
    const rows = lines.map((line) => line.split("\t").map((c) => c.trim()));
    const maxCols = Math.max(...rows.map((r) => r.length));

    let html =
      '<div style="overflow-x: auto; margin-top: 6px;"><table style="width: 100%; border-collapse: collapse; font-size: 11px; background: #ffffff; border: 1px solid #e2e8f0; border-radius: 4px;">';
    rows.forEach((row, rIdx) => {
      const isHeader = rIdx === 0;
      html += `<tr style="${isHeader ? "background: #f1f5f9; font-weight: bold; color: #0f172a;" : "border-top: 1px solid #f1f5f9;"}">`;
      for (let c = 0; c < maxCols; c++) {
        const val = row[c] || "";
        html += `<td style="padding: 4px 8px; text-align: center; border: 1px solid #e2e8f0;">${val}</td>`;
      }
      html += "</tr>";
    });
    html += "</table></div>";
    return html;
  }

  // Regular text with linebreaks
  return desc
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean)
    .join("<br />");
};

export const generateInventoryHtmlPageContent = (
  items: ParsedInventoryItem[],
  prependNote?: string,
  _pageTitle?: string
): string => {
  const tehranTime = new Date().toLocaleString("fa-IR", {
    timeZone: "Asia/Tehran",
    dateStyle: "full",
    timeStyle: "short",
  });

  const availableCount = items.length;
  const immediateDeliveryCount = items.filter((i) => i.deliveryTime.includes("فوری")).length;

  let tableRows = "";
  items.forEach((item, idx) => {
    const rowNum = (idx + 1).toLocaleString("fa-IR");
    const isEven = idx % 2 === 0;
    const bg = isEven ? "#ffffff" : "#f8fafc";
    const statusBg = item.status.includes("موجود") || item.status.includes("فعال") ? "#dcfce7" : "#f1f5f9";
    const statusColor = item.status.includes("موجود") || item.status.includes("فعال") ? "#15803d" : "#475569";

    tableRows += `
      <tr style="background: ${bg}; border-bottom: 1px solid #e2e8f0; transition: background 0.15s ease;">
        <td style="padding: 10px 8px; text-align: center; font-weight: bold; color: #64748b; font-size: 12px; border-left: 1px solid #e2e8f0;">${rowNum}</td>
        <td style="padding: 10px 12px; font-weight: bold; color: #0f172a; font-size: 13px; border-left: 1px solid #e2e8f0;">
          <div style="font-size: 14px; color: #0369a1;">${item.carName}</div>
          ${item.modelYear ? `<div style="font-size: 11px; color: #64748b; margin-top: 2px;">مدل سال: ${item.modelYear}</div>` : ""}
        </td>
        <td style="padding: 10px 10px; font-size: 12px; color: #334155; text-align: center; border-left: 1px solid #e2e8f0;">
          <span style="background: #e0f2fe; color: #0369a1; padding: 2px 6px; border-radius: 4px; font-size: 11px; font-weight: bold;">
            ${item.saleType || "فروش آزاد"}
          </span>
          ${item.payType ? `<div style="font-size: 11px; color: #64748b; margin-top: 3px;">${item.payType}</div>` : ""}
        </td>
        <td style="padding: 10px 10px; font-size: 12px; color: #334155; text-align: center; border-left: 1px solid #e2e8f0;">
          ${item.colors || '<span style="color: #94a3b8;">مشخص نشده</span>'}
        </td>
        <td style="padding: 10px 10px; font-size: 12px; color: #0f172a; text-align: center; font-weight: 500; border-left: 1px solid #e2e8f0;">
          ${
            item.deliveryTime.includes("فوری")
              ? `<span style="background: #ecfdf5; color: #047857; padding: 3px 8px; border-radius: 6px; font-weight: bold;">${item.deliveryTime}</span>`
              : `<span style="color: #475569;">${item.deliveryTime || "تماس"}</span>`
          }
        </td>
        <td style="padding: 10px 12px; font-size: 13px; font-weight: bold; color: #047857; text-align: left; direction: ltr; border-left: 1px solid #e2e8f0; white-space: nowrap;">
          ${item.priceFormatted}
        </td>
        <td style="padding: 10px 8px; text-align: center; border-left: 1px solid #e2e8f0;">
          <span style="background: ${statusBg}; color: ${statusColor}; padding: 3px 8px; border-radius: 6px; font-size: 11px; font-weight: bold;">
            ${item.status || "موجود"}
          </span>
        </td>
        <td style="padding: 10px 12px; font-size: 11px; color: #475569; line-height: 1.6; max-width: 320px;">
          ${formatDescriptionsHtml(item.descriptions)}
        </td>
      </tr>
    `;
  });

  return `
<div class="autolead-inventory-wrapper" style="direction: rtl; font-family: Tahoma, 'Vazirmatn', sans-serif; padding: 20px; background: #ffffff; border-radius: 12px; box-shadow: 0 1px 3px rgba(0,0,0,0.05); border: 1px solid #e2e8f0; margin: 20px 0;">
  <!-- Header Banner -->
  <div style="background: linear-gradient(135deg, #0284c7 0%, #0369a1 100%); color: #ffffff; padding: 24px; border-radius: 10px; margin-bottom: 20px; text-align: center;">
    <h2 style="margin: 0 0 8px 0; font-size: 22px; font-weight: 800; color: #ffffff;">بخشنامه فروش و لیست موجودی روز خودروها</h2>
    <p style="margin: 0; font-size: 13px; color: #e0f2fe; opacity: 0.95;">آخرین بروزرسانی مستقیم از سیستم جامع فروش AutoLead: <strong>${tehranTime}</strong></p>
  </div>

  ${
    prependNote
      ? `
  <div style="background: #fffbeb; border-right: 4px solid #f59e0b; padding: 14px 18px; border-radius: 6px; margin-bottom: 20px; font-size: 13px; color: #92400e; line-height: 1.8;">
    <strong>اطلاعیه مهم فروش:</strong> ${prependNote}
  </div>
  `
      : ""
  }

  <!-- Stats Ribbon -->
  <div style="display: flex; flex-wrap: wrap; gap: 12px; margin-bottom: 20px;">
    <div style="flex: 1; min-width: 160px; background: #f0fdf4; border: 1px solid #bbf7d0; border-radius: 8px; padding: 12px; text-align: center;">
      <div style="font-size: 11px; color: #166534; font-weight: 500;">تعداد طرح‌های فعال</div>
      <div style="font-size: 18px; font-weight: 800; color: #15803d; margin-top: 4px;">${availableCount.toLocaleString("fa-IR")} مدل</div>
    </div>
    <div style="flex: 1; min-width: 160px; background: #f0f9ff; border: 1px solid #bae6fd; border-radius: 8px; padding: 12px; text-align: center;">
      <div style="font-size: 11px; color: #075985; font-weight: 500;">تحویل فوری آماده تحویل</div>
      <div style="font-size: 18px; font-weight: 800; color: #0284c7; margin-top: 4px;">${immediateDeliveryCount.toLocaleString("fa-IR")} خودرو</div>
    </div>
    <div style="flex: 1; min-width: 160px; background: #faf5ff; border: 1px solid #e9d5ff; border-radius: 8px; padding: 12px; text-align: center;">
      <div style="font-size: 11px; color: #6b21a8; font-weight: 500;">شرایط پرداخت</div>
      <div style="font-size: 15px; font-weight: 700; color: #7e22ce; margin-top: 6px;">نقدی، اقساطی، لیزینگی</div>
    </div>
  </div>

  <!-- Interactive Responsive Inventory Table -->
  <div style="overflow-x: auto; -webkit-overflow-scrolling: touch; border-radius: 8px; border: 1px solid #cbd5e1;">
    <table style="width: 100%; border-collapse: collapse; direction: rtl; text-align: right; font-size: 13px; min-width: 780px;">
      <thead>
        <tr style="background: #0f172a; color: #ffffff;">
          <th style="padding: 12px 8px; text-align: center; font-size: 12px; width: 45px; border-left: 1px solid #334155;">#</th>
          <th style="padding: 12px 12px; font-size: 13px; border-left: 1px solid #334155;">خودرو و مشخصات</th>
          <th style="padding: 12px 10px; font-size: 12px; text-align: center; border-left: 1px solid #334155;">نوع فروش</th>
          <th style="padding: 12px 10px; font-size: 12px; text-align: center; border-left: 1px solid #334155;">رنگ‌های موجود</th>
          <th style="padding: 12px 10px; font-size: 12px; text-align: center; border-left: 1px solid #334155;">موعد تحویل</th>
          <th style="padding: 12px 12px; font-size: 13px; text-align: center; border-left: 1px solid #334155;">پیش‌پرداخت / قیمت (تومان)</th>
          <th style="padding: 12px 8px; font-size: 12px; text-align: center; border-left: 1px solid #334155;">وضعیت</th>
          <th style="padding: 12px 12px; font-size: 12px;">توضیحات و شرایط فروش</th>
        </tr>
      </thead>
      <tbody>
        ${tableRows}
      </tbody>
    </table>
  </div>

  <!-- Footer Watermark & Notes -->
  <div style="margin-top: 18px; padding-top: 14px; border-top: 1px solid #e2e8f0; display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap; gap: 10px; font-size: 11px; color: #64748b;">
    <div>جهت کسب اطلاعات بیشتر، رزرو خودرو و عقد قرارداد با کارشناسان فروش تماس حاصل فرمایید.</div>
    <div style="font-weight: bold; color: #0284c7;">سامانه یکپارچه فروش AutoLead &copy;</div>
  </div>
</div>
  `.trim();
};

// =====================================================================
// Express Routes
// =====================================================================

export const mountWordpressApiRoutes = (app: express.Express | express.Router): void => {
  const register = (
    method: "get" | "post" | "put" | "patch" | "delete",
    path: string,
    ...handlers: express.RequestHandler[]
  ) => {
    (app as any)[method](`/api/wordpress${path}`, ...handlers);
    (app as any)[method](`/wordpress${path}`, ...handlers);
  };

  // Get WP Config (hiding app password)
  register("get", "/config", requireAdmin, async (_req, res) => {
    try {
      const db = getPool();
      const cfg = await getWordpressConfig(db);
      if (!cfg) {
        return res.json({ configured: false, siteUrl: "", wpUsername: "" });
      }
      res.json({
        configured: true,
        siteUrl: String(cfg.site_url || ""),
        wpUsername: String(cfg.wp_username || ""),
        hasPassword: Boolean(cfg.wp_app_password),
        updatedAt: cfg.updated_at,
      });
    } catch (err: any) {
      res.status(500).json({ error: err?.message || "خطا در دریافت تنظیمات وردپرس." });
    }
  });

  // Save WP Config
  register("post", "/config", requireAdmin, async (req, res) => {
    try {
      const session = (req as any).session;
      const siteUrl = String(req.body?.siteUrl || "").trim().replace(/\/+$/, "");
      const wpUsername = String(req.body?.wpUsername || "").trim();
      const wpAppPassword = String(req.body?.wpAppPassword || "").trim();

      if (!siteUrl || !wpUsername) {
        return res.status(400).json({ error: "آدرس سایت و نام کاربری وردپرس الزامی است." });
      }

      const db = getPool();
      await ensureWordpressTables();
      const existing = await getWordpressConfig(db);
      const passwordToSave = wpAppPassword || (existing ? existing.wp_app_password : "");

      if (existing) {
        await db.execute(
          "UPDATE `wordpress_site_config` SET site_url = ?, wp_username = ?, wp_app_password = ?, updated_by = ? WHERE id = ?",
          [siteUrl, wpUsername, passwordToSave, session.username, existing.id]
        );
      } else {
        await db.execute(
          "INSERT INTO `wordpress_site_config` (site_url, wp_username, wp_app_password, updated_by) VALUES (?, ?, ?, ?)",
          [siteUrl, wpUsername, passwordToSave, session.username]
        );
      }

      res.json({ success: true, siteUrl, wpUsername });
    } catch (err: any) {
      res.status(500).json({ error: err?.message || "خطا در ذخیره تنظیمات وردپرس." });
    }
  });

  // Test WP Connection
  register("post", "/test", requireAdmin, async (_req, res) => {
    try {
      const db = getPool();
      const cfg = await getWordpressConfig(db);
      if (!cfg || !cfg.site_url || !cfg.wp_username || !cfg.wp_app_password) {
        return res.status(400).json({ error: "تنظیمات اتصال وردپرس کامل نیست." });
      }
      const me = await callWpApi(cfg, "users/me");
      res.json({ success: true, user: { name: me?.name, slug: me?.slug, email: me?.email } });
    } catch (err: any) {
      res.status(500).json({ error: err?.message || "اتصال به وردپرس ناموفق بود." });
    }
  });

  // Get WP Posts (from remote with live query, or cached in MySQL)
  register("get", "/posts", requireAdmin, async (req, res) => {
    try {
      const db = getPool();
      await ensureWordpressTables();
      const source = String(req.query.source || "").toLowerCase();

      if (source === "cache") {
        const [rows] = await db.query<RowDataPacket[]>(
          "SELECT * FROM `wp_posts_cache` ORDER BY post_date DESC, id DESC LIMIT 200"
        );
        return res.json(rows);
      }

      const cfg = await getWordpressConfig(db);
      if (!cfg) return res.status(400).json({ error: "تنظیمات وردپرس انجام نشده است." });
      const posts = await callWpApi(cfg, "posts?per_page=50&orderby=date&order=desc");
      res.json(posts);
    } catch (err: any) {
      // Fallback to cache on remote fetch error
      try {
        const db = getPool();
        const [rows] = await db.query<RowDataPacket[]>(
          "SELECT * FROM `wp_posts_cache` ORDER BY post_date DESC, id DESC LIMIT 200"
        );
        if (rows.length > 0) return res.json(rows);
      } catch {}
      res.status(500).json({ error: err?.message || "خطا در دریافت نوشته‌های وردپرس." });
    }
  });

  // Get WP Pages structure (including WooCommerce pages)
  register("get", "/pages", requireAdmin, async (req, res) => {
    try {
      const db = getPool();
      await ensureWordpressTables();
      const source = String(req.query.source || "").toLowerCase();

      if (source === "cache") {
        const [rows] = await db.query<RowDataPacket[]>(
          "SELECT * FROM `wp_pages_cache` ORDER BY menu_order ASC, id ASC LIMIT 200"
        );
        return res.json(rows);
      }

      const cfg = await getWordpressConfig(db);
      if (!cfg) return res.status(400).json({ error: "تنظیمات وردپرس انجام نشده است." });
      const pages = await callWpApi(cfg, "pages?per_page=100&orderby=menu_order&order=asc");
      res.json(pages);
    } catch (err: any) {
      // Fallback to cache on remote fetch error
      try {
        const db = getPool();
        const [rows] = await db.query<RowDataPacket[]>(
          "SELECT * FROM `wp_pages_cache` ORDER BY menu_order ASC, id ASC LIMIT 200"
        );
        if (rows.length > 0) return res.json(rows);
      } catch {}
      res.status(500).json({ error: err?.message || "خطا در دریافت صفحات وردپرس." });
    }
  });

  // Get WooCommerce Products
  register("get", "/products", requireAdmin, async (req, res) => {
    try {
      const db = getPool();
      await ensureWordpressTables();
      const source = String(req.query.source || "").toLowerCase();

      if (source === "cache") {
        const [rows] = await db.query<RowDataPacket[]>(
          "SELECT * FROM `wp_products_cache` ORDER BY id DESC LIMIT 200"
        );
        return res.json(rows);
      }

      const cfg = await getWordpressConfig(db);
      if (!cfg) return res.status(400).json({ error: "تنظیمات وردپرس انجام نشده است." });
      const products = await fetchAllWcProducts(cfg);
      res.json(products);
    } catch (err: any) {
      // Fallback to cache on remote fetch error
      try {
        const db = getPool();
        const [rows] = await db.query<RowDataPacket[]>(
          "SELECT * FROM `wp_products_cache` ORDER BY id DESC LIMIT 200"
        );
        if (rows.length > 0) return res.json(rows);
      } catch {}
      res.status(500).json({ error: err?.message || "خطا در دریافت محصولات ووکامرس." });
    }
  });

  // Get all cached structures, counts, and sync history stored in AutoLead Database
  register("get", "/cached-data", requireAdmin, async (_req, res) => {
    try {
      const db = getPool();
      await ensureWordpressTables();

      const [pages] = await db.query<RowDataPacket[]>(
        "SELECT id, wp_id, parent, menu_order, title, slug, status, link, is_woocommerce_page, synced_at FROM `wp_pages_cache` ORDER BY menu_order ASC, id ASC"
      );
      const [posts] = await db.query<RowDataPacket[]>(
        "SELECT id, wp_id, title, slug, status, post_date, link, featured_media_url, synced_at FROM `wp_posts_cache` ORDER BY post_date DESC, id DESC LIMIT 100"
      );
      const [products] = await db.query<RowDataPacket[]>(
        "SELECT id, wp_id, name, slug, status, type, price, regular_price, sale_price, stock_status, stock_quantity, sku, permalink, synced_at FROM `wp_products_cache` ORDER BY id DESC LIMIT 100"
      );
      const [history] = await db.query<RowDataPacket[]>(
        "SELECT * FROM `wp_sync_history` ORDER BY id DESC LIMIT 20"
      );

      const [pagesCountRow] = await db.query<RowDataPacket[]>("SELECT COUNT(*) AS c FROM `wp_pages_cache`");
      const [postsCountRow] = await db.query<RowDataPacket[]>("SELECT COUNT(*) AS c FROM `wp_posts_cache`");
      const [productsCountRow] = await db.query<RowDataPacket[]>("SELECT COUNT(*) AS c FROM `wp_products_cache`");

      const lastSyncedAt = history[0]?.created_at || (pages[0] as any)?.synced_at || null;

      res.json({
        counts: {
          pages: (pagesCountRow as any[])[0]?.c || 0,
          posts: (postsCountRow as any[])[0]?.c || 0,
          products: (productsCountRow as any[])[0]?.c || 0,
        },
        lastSyncedAt,
        pages,
        posts,
        products,
        history,
      });
    } catch (err: any) {
      res.status(500).json({ error: err?.message || "خطا در خواندن داده‌های ذخیره‌شده از دیتابیس اتولید." });
    }
  });

  // Sync All Data (Pages, Posts, WooCommerce Products) into AutoLead Database
  register("post", "/sync-all", requireAdmin, async (req, res) => {
    try {
      const session = (req as any).session;
      const db = getPool();
      await ensureWordpressTables();

      const cfg = await getWordpressConfig(db);
      if (!cfg || !cfg.site_url || !cfg.wp_username || !cfg.wp_app_password) {
        return res.status(400).json({ error: "تنظیمات اتصال وردپرس کامل نیست." });
      }

      // 1. Fetch remote data in parallel
      const [remotePages, remotePosts, remoteProducts] = await Promise.all([
        fetchAllWpPages(cfg),
        fetchAllWpPosts(cfg),
        fetchAllWcProducts(cfg),
      ]);

      // 2. Persist to AutoLead database
      const [savedPagesCount, savedPostsCount, savedProductsCount] = await Promise.all([
        savePagesToDatabase(db, remotePages),
        savePostsToDatabase(db, remotePosts),
        saveProductsToDatabase(db, remoteProducts),
      ]);

      const totalItems = savedPagesCount + savedPostsCount + savedProductsCount;
      const details = {
        pages: savedPagesCount,
        posts: savedPostsCount,
        products: savedProductsCount,
        timestamp: new Date().toISOString(),
      };

      // 3. Record history log
      await db.execute(
        "INSERT INTO `wp_sync_history` (sync_type, items_synced, details_json, synced_by) VALUES (?, ?, ?, ?)",
        ["all_structures_and_products", totalItems, JSON.stringify(details), session.username]
      );

      res.json({
        success: true,
        message: "تمامی ساختار صفحات، نوشته‌ها و محصولات ووکامرس در دیتابیس اتولید ذخیره شدند.",
        counts: {
          pages: savedPagesCount,
          posts: savedPostsCount,
          products: savedProductsCount,
          total: totalItems,
        },
        syncedAt: new Date().toISOString(),
      });
    } catch (err: any) {
      console.error("sync-all error:", err);
      res.status(500).json({ error: err?.message || "خطا در همگام‌سازی و ذخیره اطلاعات وردپرس در دیتابیس." });
    }
  });

  // Create or Update Post
  register("post", "/posts", requireAdmin, async (req, res) => {
    try {
      const db = getPool();
      const cfg = await getWordpressConfig(db);
      if (!cfg) return res.status(400).json({ error: "تنظیمات وردپرس انجام نشده است." });
      const { id, title, content, status } = req.body || {};
      const payload = {
        title: title || "بدون عنوان",
        content: content || "",
        status: status || "draft",
      };
      const result = id
        ? await callWpApi(cfg, `posts/${id}`, "PUT", payload)
        : await callWpApi(cfg, "posts", "POST", payload);

      // Also upsert into local posts cache
      try {
        await savePostsToDatabase(db, [result]);
      } catch {}

      res.json({ success: true, post: result });
    } catch (err: any) {
      res.status(500).json({ error: err?.message || "خطا در ثبت/ویرایش نوشته در وردپرس." });
    }
  });

  // Sync Inventory List to a Specific WordPress Page
  register("post", "/pages/:id/sync-inventory", requireAdmin, async (req, res) => {
    try {
      const session = (req as any).session;
      const pageId = Number(req.params.id);
      if (!Number.isInteger(pageId) || pageId <= 0) {
        return res.status(400).json({ error: "شناسه صفحه وردپرس نامعتبر است." });
      }

      const db = getPool();
      await ensureWordpressTables();
      const cfg = await getWordpressConfig(db);
      if (!cfg) return res.status(400).json({ error: "تنظیمات وردپرس انجام نشده است." });

      // 1. Get parsed inventory items
      const items = await getInventoryItems(db, resolveActualTableName, 30);
      const customTitle = String(req.body?.pageTitle || "").trim();
      const prependNote = String(req.body?.prependNote || "").trim();

      // 2. Build rich, responsive HTML table + clean summary
      const htmlContent = generateInventoryHtmlPageContent(items, prependNote, customTitle);

      const payload: any = {
        content: htmlContent,
      };
      if (customTitle) {
        payload.title = customTitle;
      }

      // 3. Update WordPress page via WP REST API
      const updatedPage = await callWpApi(cfg, `pages/${pageId}`, "PUT", payload);

      // 4. Also immediately update the local wp_pages_cache in AutoLead database!
      try {
        await savePagesToDatabase(db, [updatedPage]);
        await db.execute(
          "INSERT INTO `wp_sync_history` (sync_type, items_synced, details_json, synced_by) VALUES (?, ?, ?, ?)",
          [
            "page_inventory_sync",
            items.length,
            JSON.stringify({
              pageId,
              pageTitle: updatedPage?.title?.rendered || customTitle,
              itemsCount: items.length,
            }),
            session.username,
          ]
        );
      } catch (cacheErr: any) {
        console.warn("Update local page cache warning:", cacheErr?.message);
      }

      res.json({
        success: true,
        page: updatedPage,
        itemsCount: items.length,
        message: `موجودی ${items.length} خودرو با موفقیت روی صفحه وردپرس همگام‌سازی و ذخیره شد.`,
      });
    } catch (err: any) {
      console.error("sync-inventory error:", err);
      res.status(500).json({ error: err?.message || "خطا در همگام‌سازی لیست موجودی با صفحه وردپرس." });
    }
  });
};
