import type express from "express";
import type { Pool, RowDataPacket } from "mysql2/promise";
import { getPool, extractSession, resolveActualTableName } from "./mysqlApi";
import {
  buildInventoryListDigest,
  getInventoryItems,
  type ParsedInventoryItem,
} from "./systemNotifications";
import {
  analyzeCompetitorsWithAi,
  analyzePostSeoWithAi,
  findContentGapsWithAi,
  generateCarCatalogContent,
  isGeminiConfigured,
} from "./geminiClient";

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

    // 6. Categories & Tags Cache
    await db.query(`
      CREATE TABLE IF NOT EXISTS \`wp_categories_cache\` (
        \`wp_id\` INT NOT NULL,
        \`name\` VARCHAR(255) NOT NULL,
        \`slug\` VARCHAR(255) NOT NULL,
        \`parent\` INT NOT NULL DEFAULT 0,
        \`count\` INT NOT NULL DEFAULT 0,
        \`description\` TEXT NULL,
        \`synced_at\` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        PRIMARY KEY (\`wp_id\`)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `);

    await db.query(`
      CREATE TABLE IF NOT EXISTS \`wp_tags_cache\` (
        \`wp_id\` INT NOT NULL,
        \`name\` VARCHAR(255) NOT NULL,
        \`slug\` VARCHAR(255) NOT NULL,
        \`count\` INT NOT NULL DEFAULT 0,
        \`description\` TEXT NULL,
        \`synced_at\` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        PRIMARY KEY (\`wp_id\`)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `);

    // 7. WooCommerce Orders Cache
    await db.query(`
      CREATE TABLE IF NOT EXISTS \`wp_orders_cache\` (
        \`wp_id\` INT NOT NULL,
        \`order_number\` VARCHAR(64) NOT NULL,
        \`status\` VARCHAR(40) NOT NULL,
        \`total\` DECIMAL(15,2) NOT NULL DEFAULT 0,
        \`currency\` VARCHAR(16) NOT NULL DEFAULT 'IRT',
        \`customer_name\` VARCHAR(255) NULL,
        \`customer_phone\` VARCHAR(64) NULL,
        \`customer_email\` VARCHAR(255) NULL,
        \`line_items_json\` LONGTEXT NULL,
        \`billing_json\` TEXT NULL,
        \`date_created\` DATETIME NULL,
        \`synced_at\` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        PRIMARY KEY (\`wp_id\`),
        KEY \`idx_wp_orders_status\` (\`status\`),
        KEY \`idx_wp_orders_date\` (\`date_created\`)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `);

    // 8. WordPress Comments Cache
    await db.query(`
      CREATE TABLE IF NOT EXISTS \`wp_comments_cache\` (
        \`wp_id\` INT NOT NULL,
        \`post_id\` INT NOT NULL DEFAULT 0,
        \`parent\` INT NOT NULL DEFAULT 0,
        \`author_name\` VARCHAR(255) NULL,
        \`author_email\` VARCHAR(255) NULL,
        \`content_text\` LONGTEXT NULL,
        \`status\` VARCHAR(32) NOT NULL DEFAULT 'hold',
        \`link\` VARCHAR(1000) NULL,
        \`date_created\` DATETIME NULL,
        \`synced_at\` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        PRIMARY KEY (\`wp_id\`),
        KEY \`idx_wp_comments_status\` (\`status\`),
        KEY \`idx_wp_comments_post\` (\`post_id\`)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `);

    // 9. SEO Scores & Content Intelligence History
    await db.query(`
      CREATE TABLE IF NOT EXISTS \`wp_seo_scores\` (
        \`post_wp_id\` INT NOT NULL,
        \`score\` INT NOT NULL DEFAULT 0,
        \`summary_json\` LONGTEXT NULL,
        \`analyzed_at\` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        PRIMARY KEY (\`post_wp_id\`)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `);

    await db.query(`
      CREATE TABLE IF NOT EXISTS \`wp_content_ideas\` (
        \`id\` INT NOT NULL AUTO_INCREMENT,
        \`idea_type\` VARCHAR(40) NOT NULL,
        \`title\` VARCHAR(500) NOT NULL,
        \`input_json\` LONGTEXT NULL,
        \`output_json\` LONGTEXT NULL,
        \`created_by\` VARCHAR(128) NULL,
        \`created_at\` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
        PRIMARY KEY (\`id\`),
        KEY \`idx_wp_ideas_type\` (\`idea_type\`)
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
  const CHUNK_SIZE = 15;
  let savedCount = 0;

  for (let i = 0; i < posts.length; i += CHUNK_SIZE) {
    const chunk = posts.slice(i, i + CHUNK_SIZE);
    const placeholders: string[] = [];
    const params: any[] = [];
    for (const p of chunk) {
      const postDate = p.date ? new Date(p.date) : null;
      placeholders.push("(?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)");
      params.push(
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
        JSON.stringify(p)
      );
      savedCount++;
    }
    await db.query(
      `INSERT INTO \`wp_posts_cache\` (
        \`wp_id\`, \`title\`, \`slug\`, \`status\`, \`post_date\`, \`link\`, \`categories_json\`, \`tags_json\`, \`featured_media_url\`, \`content_html\`, \`excerpt_html\`, \`raw_json\`
      ) VALUES ${placeholders.join(", ")}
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
        \`synced_at\` = CURRENT_TIMESTAMP`,
      params
    );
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

  // =====================================================================
  // Categories & Tags Sync
  // =====================================================================

  register("get", "/taxonomies", requireAdmin, async (_req, res) => {
    try {
      const db = getPool();
      await ensureWordpressTables();
      const [categories] = await db.query<RowDataPacket[]>(
        "SELECT * FROM `wp_categories_cache` ORDER BY count DESC, name ASC"
      );
      const [tags] = await db.query<RowDataPacket[]>(
        "SELECT * FROM `wp_tags_cache` ORDER BY count DESC, name ASC"
      );
      res.json({ categories, tags });
    } catch (err: any) {
      res.status(500).json({ error: err?.message || "خطا در دریافت دسته‌بندی‌ها و برچسب‌ها." });
    }
  });

  register("post", "/taxonomies/sync", requireAdmin, async (req, res) => {
    try {
      const session = (req as any).session;
      const db = getPool();
      await ensureWordpressTables();
      const cfg = await getWordpressConfig(db);
      if (!cfg) return res.status(400).json({ error: "تنظیمات وردپرس انجام نشده است." });

      const fetchTerms = async (endpoint: string) => {
        const all: any[] = [];
        let page = 1;
        while (page <= 10) {
          const items = await callWpApi(cfg, `${endpoint}?per_page=100&page=${page}`);
          if (!Array.isArray(items) || items.length === 0) break;
          all.push(...items);
          if (items.length < 100) break;
          page++;
        }
        return all;
      };

      const [cats, tags] = await Promise.all([fetchTerms("categories"), fetchTerms("tags")]);

      for (const c of cats) {
        await db.execute(
          `INSERT INTO \`wp_categories_cache\` (wp_id, name, slug, parent, count, description)
           VALUES (?, ?, ?, ?, ?, ?)
           ON DUPLICATE KEY UPDATE name = VALUES(name), slug = VALUES(slug), parent = VALUES(parent), count = VALUES(count), description = VALUES(description)`,
          [c.id, String(c.name || ""), String(c.slug || ""), Number(c.parent || 0), Number(c.count || 0), String(c.description || "")]
        );
      }
      for (const t of tags) {
        await db.execute(
          `INSERT INTO \`wp_tags_cache\` (wp_id, name, slug, count, description)
           VALUES (?, ?, ?, ?, ?)
           ON DUPLICATE KEY UPDATE name = VALUES(name), slug = VALUES(slug), count = VALUES(count), description = VALUES(description)`,
          [t.id, String(t.name || ""), String(t.slug || ""), Number(t.count || 0), String(t.description || "")]
        );
      }

      await db.execute(
        "INSERT INTO `wp_sync_history` (sync_type, items_synced, details_json, synced_by) VALUES (?, ?, ?, ?)",
        ["taxonomies", cats.length + tags.length, JSON.stringify({ categories: cats.length, tags: tags.length }), session.username]
      );

      res.json({ success: true, categoriesCount: cats.length, tagsCount: tags.length });
    } catch (err: any) {
      res.status(500).json({ error: err?.message || "خطا در همگام‌سازی دسته‌بندی‌ها و برچسب‌ها." });
    }
  });

  register("post", "/taxonomies/categories", requireAdmin, async (req, res) => {
    try {
      const db = getPool();
      const cfg = await getWordpressConfig(db);
      if (!cfg) return res.status(400).json({ error: "تنظیمات وردپرس انجام نشده است." });
      const name = String(req.body?.name || "").trim();
      if (!name) return res.status(400).json({ error: "نام دسته‌بندی الزامی است." });
      const created = await callWpApi(cfg, "categories", "POST", {
        name,
        slug: req.body?.slug || undefined,
        description: req.body?.description || undefined,
        parent: req.body?.parent ? Number(req.body.parent) : 0,
      });
      await db.execute(
        `INSERT INTO \`wp_categories_cache\` (wp_id, name, slug, parent, count, description)
         VALUES (?, ?, ?, ?, ?, ?)
         ON DUPLICATE KEY UPDATE name = VALUES(name), slug = VALUES(slug), parent = VALUES(parent), count = VALUES(count), description = VALUES(description)`,
        [created.id, String(created.name || name), String(created.slug || ""), Number(created.parent || 0), Number(created.count || 0), String(created.description || "")]
      );
      res.json({ success: true, category: created });
    } catch (err: any) {
      res.status(500).json({ error: err?.message || "خطا در ایجاد دسته‌بندی در وردپرس." });
    }
  });

  register("post", "/taxonomies/tags", requireAdmin, async (req, res) => {
    try {
      const db = getPool();
      const cfg = await getWordpressConfig(db);
      if (!cfg) return res.status(400).json({ error: "تنظیمات وردپرس انجام نشده است." });
      const name = String(req.body?.name || "").trim();
      if (!name) return res.status(400).json({ error: "نام برچسب الزامی است." });
      const created = await callWpApi(cfg, "tags", "POST", {
        name,
        slug: req.body?.slug || undefined,
        description: req.body?.description || undefined,
      });
      await db.execute(
        `INSERT INTO \`wp_tags_cache\` (wp_id, name, slug, count, description)
         VALUES (?, ?, ?, ?, ?)
         ON DUPLICATE KEY UPDATE name = VALUES(name), slug = VALUES(slug), count = VALUES(count), description = VALUES(description)`,
        [created.id, String(created.name || name), String(created.slug || ""), Number(created.count || 0), String(created.description || "")]
      );
      res.json({ success: true, tag: created });
    } catch (err: any) {
      res.status(500).json({ error: err?.message || "خطا در ایجاد برچسب در وردپرس." });
    }
  });

  // =====================================================================
  // WooCommerce Site Orders
  // =====================================================================

  register("get", "/orders", requireAdmin, async (req, res) => {
    try {
      const db = getPool();
      await ensureWordpressTables();
      const status = String(req.query.status || "").trim();
      const [rows] =
        status && status !== "all"
          ? await db.query<RowDataPacket[]>(
              "SELECT * FROM `wp_orders_cache` WHERE status = ? ORDER BY date_created DESC, wp_id DESC LIMIT 200",
              [status]
            )
          : await db.query<RowDataPacket[]>(
              "SELECT * FROM `wp_orders_cache` ORDER BY date_created DESC, wp_id DESC LIMIT 200"
            );
      res.json(rows);
    } catch (err: any) {
      res.status(500).json({ error: err?.message || "خطا در دریافت سفارشات سایت." });
    }
  });

  register("post", "/orders/sync", requireAdmin, async (req, res) => {
    try {
      const session = (req as any).session;
      const db = getPool();
      await ensureWordpressTables();
      const cfg = await getWordpressConfig(db);
      if (!cfg) return res.status(400).json({ error: "تنظیمات وردپرس انجام نشده است." });

      const allOrders: any[] = [];
      let page = 1;
      while (page <= 5) {
        const chunk = await callWpApi(cfg, `wc/v3/orders?per_page=100&page=${page}&orderby=date&order=desc`);
        if (!Array.isArray(chunk) || chunk.length === 0) break;
        allOrders.push(...chunk);
        if (chunk.length < 100) break;
        page++;
      }

      for (const ord of allOrders) {
        const b = ord.billing || {};
        const customerName = [b.first_name, b.last_name].filter(Boolean).join(" ").trim() || b.company || "مشتری سایت";
        const dateCreated = ord.date_created ? new Date(ord.date_created) : null;
        await db.execute(
          `INSERT INTO \`wp_orders_cache\` (wp_id, order_number, status, total, currency, customer_name, customer_phone, customer_email, line_items_json, billing_json, date_created)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
           ON DUPLICATE KEY UPDATE status = VALUES(status), total = VALUES(total), customer_name = VALUES(customer_name), customer_phone = VALUES(customer_phone), customer_email = VALUES(customer_email), line_items_json = VALUES(line_items_json), billing_json = VALUES(billing_json), date_created = VALUES(date_created)`,
          [
            ord.id,
            String(ord.number || ord.id),
            String(ord.status || "pending"),
            Number(ord.total || 0),
            String(ord.currency || "IRT"),
            customerName,
            String(b.phone || ""),
            String(b.email || ""),
            JSON.stringify(ord.line_items || []),
            JSON.stringify(b),
            dateCreated,
          ]
        );
      }

      await db.execute(
        "INSERT INTO `wp_sync_history` (sync_type, items_synced, details_json, synced_by) VALUES (?, ?, ?, ?)",
        ["orders", allOrders.length, JSON.stringify({ orders: allOrders.length }), session.username]
      );

      res.json({ success: true, count: allOrders.length });
    } catch (err: any) {
      res.status(500).json({ error: err?.message || "خطا در همگام‌سازی سفارشات ووکامرس." });
    }
  });

  // =====================================================================
  // WordPress Comments Management (accessible to authenticated agents/admins)
  // =====================================================================

  const requireAuth: express.RequestHandler = (req, res, next) => {
    const session = extractSession(req);
    if (!session) return res.status(401).json({ error: "لطفاً ابتدا وارد حساب کاربری خود شوید." });
    (req as any).session = session;
    next();
  };

  register("get", "/comments", requireAuth, async (req, res) => {
    try {
      const db = getPool();
      await ensureWordpressTables();
      const status = String(req.query.status || "").trim();
      const [rows] =
        status && status !== "all"
          ? await db.query<RowDataPacket[]>(
              "SELECT * FROM `wp_comments_cache` WHERE status = ? ORDER BY date_created DESC, wp_id DESC LIMIT 200",
              [status]
            )
          : await db.query<RowDataPacket[]>(
              "SELECT * FROM `wp_comments_cache` ORDER BY date_created DESC, wp_id DESC LIMIT 200"
            );
      res.json(rows);
    } catch (err: any) {
      res.status(500).json({ error: err?.message || "خطا در دریافت دیدگاه‌های سایت." });
    }
  });

  register("post", "/comments/sync", requireAuth, async (_req, res) => {
    try {
      const db = getPool();
      await ensureWordpressTables();
      const cfg = await getWordpressConfig(db);
      if (!cfg) return res.status(400).json({ error: "تنظیمات وردپرس انجام نشده است." });

      const allComments: any[] = [];
      for (const st of ["approve", "hold", "spam"]) {
        try {
          const items = await callWpApi(cfg, `comments?per_page=100&status=${st}&orderby=date&order=desc`);
          if (Array.isArray(items)) allComments.push(...items);
        } catch {}
      }

      const stripHtml = (h: string) => String(h || "").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
      for (const c of allComments) {
        const dt = c.date ? new Date(c.date) : null;
        await db.execute(
          `INSERT INTO \`wp_comments_cache\` (wp_id, post_id, parent, author_name, author_email, content_text, status, link, date_created)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
           ON DUPLICATE KEY UPDATE status = VALUES(status), content_text = VALUES(content_text), author_name = VALUES(author_name), link = VALUES(link)`,
          [
            c.id,
            Number(c.post || 0),
            Number(c.parent || 0),
            String(c.author_name || "کاربر"),
            String(c.author_email || ""),
            stripHtml(c.content?.rendered || c.content?.raw || ""),
            String(c.status || "hold"),
            String(c.link || ""),
            dt,
          ]
        );
      }

      res.json({ success: true, count: allComments.length });
    } catch (err: any) {
      res.status(500).json({ error: err?.message || "خطا در همگام‌سازی دیدگاه‌ها." });
    }
  });

  register("post", "/comments/:id/moderate", requireAuth, async (req, res) => {
    try {
      const commentId = Number(req.params.id);
      const status = String(req.body?.status || "").trim();
      if (!["approved", "approve", "hold", "spam", "trash"].includes(status)) {
        return res.status(400).json({ error: "وضعیت دیدگاه نامعتبر است." });
      }
      const db = getPool();
      const cfg = await getWordpressConfig(db);
      if (!cfg) return res.status(400).json({ error: "تنظیمات وردپرس انجام نشده است." });

      if (status === "trash") {
        await callWpApi(cfg, `comments/${commentId}`, "DELETE");
        await db.execute("DELETE FROM `wp_comments_cache` WHERE wp_id = ?", [commentId]);
      } else {
        const wpStatus = status === "approve" ? "approve" : status;
        const normalizedLocal = wpStatus === "approve" ? "approved" : wpStatus;
        await callWpApi(cfg, `comments/${commentId}`, "PUT", { status: wpStatus });
        await db.execute("UPDATE `wp_comments_cache` SET status = ? WHERE wp_id = ?", [
          normalizedLocal,
          commentId,
        ]);
      }
      res.json({ success: true });
    } catch (err: any) {
      res.status(500).json({ error: err?.message || "خطا در تغییر وضعیت دیدگاه." });
    }
  });

  register("post", "/comments/:id/reply", requireAuth, async (req, res) => {
    try {
      const commentId = Number(req.params.id);
      const content = String(req.body?.content || "").trim();
      const postId = Number(req.body?.postId || 0);
      if (!content) return res.status(400).json({ error: "متن پاسخ الزامی است." });
      const db = getPool();
      const cfg = await getWordpressConfig(db);
      if (!cfg) return res.status(400).json({ error: "تنظیمات وردپرس انجام نشده است." });

      const reply = await callWpApi(cfg, "comments", "POST", {
        post: postId || undefined,
        parent: commentId,
        content,
        status: "approve",
      });
      await db.execute(
        `INSERT INTO \`wp_comments_cache\` (wp_id, post_id, parent, author_name, content_text, status, link, date_created)
         VALUES (?, ?, ?, ?, ?, 'approved', ?, NOW())
         ON DUPLICATE KEY UPDATE content_text = VALUES(content_text)`,
        [
          reply.id,
          Number(reply.post || postId || 0),
          commentId,
          String(reply.author_name || "پشتیبانی سایت"),
          content,
          String(reply.link || ""),
        ]
      );
      res.json({ success: true, comment: reply });
    } catch (err: any) {
      res.status(500).json({ error: err?.message || "خطا در ارسال پاسخ به دیدگاه." });
    }
  });

  // =====================================================================
  // SEO Scoring for WordPress Posts
  // =====================================================================

  const computeDeterministicSeo = (post: {
    title: string;
    slug: string;
    excerpt_html: string;
    content_html: string;
    featured_media_url?: string | null;
  }) => {
    const html = String(post.content_html || "");
    const text = html.replace(/<script[\s\S]*?<\/script>/gi, "").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
    const words = text ? text.split(" ").filter(Boolean).length : 0;
    const titleLen = String(post.title || "").trim().length;
    const excerptText = String(post.excerpt_html || "").replace(/<[^>]+>/g, " ").trim();
    const h2Count = (html.match(/<h2\b/gi) || []).length;
    const h3Count = (html.match(/<h3\b/gi) || []).length;
    const imgs = html.match(/<img\b[^>]*>/gi) || [];
    const imgsWithAlt = imgs.filter((tag) => /alt=["'][^"']+["']/i.test(tag)).length;
    const linksCount = (html.match(/<a\b[^>]*href=/gi) || []).length;

    let score = 0;
    const checks: Array<{ key: string; label: string; passed: boolean; points: number; detail: string }> = [];

    const add = (key: string, label: string, passed: boolean, points: number, detail: string) => {
      if (passed) score += points;
      checks.push({ key, label, passed, points, detail });
    };

    add("title_len", "طول عنوان (۳۰ تا ۷۰ کاراکتر)", titleLen >= 30 && titleLen <= 70, 15, `${titleLen} کاراکتر`);
    add("slug", "نامک (Slug) مناسب", Boolean(post.slug && post.slug.length >= 3 && post.slug.length <= 90), 10, post.slug || "ندارد");
    add("excerpt", "توضیحات متا / چکیده", excerptText.length >= 50, 15, `${excerptText.length} کاراکتر`);
    add("word_count", "حجم محتوا (حداقل ۴۵۰ کلمه)", words >= 450, 20, `${words} کلمه`);
    add("headings", "ساختار تیترهای H2/H3", h2Count >= 1, 15, `${h2Count} تیتر H2 و ${h3Count} تیتر H3`);
    add("images", "تصاویر با متن جایگزین (Alt)", imgs.length === 0 ? Boolean(post.featured_media_url) : imgsWithAlt === imgs.length, 10, imgs.length ? `${imgsWithAlt}/${imgs.length} دارای Alt` : post.featured_media_url ? "تصویر شاخص موجود" : "بدون تصویر");
    add("links", "لینک‌سازی داخلی یا خارجی", linksCount >= 1, 10, `${linksCount} لینک`);
    add("featured", "تصویر شاخص", Boolean(post.featured_media_url), 5, post.featured_media_url ? "ثبت شده" : "نامشخص");

    return { score: Math.min(100, score), words, h2Count, h3Count, imgsCount: imgs.length, linksCount, checks, text };
  };

  register("get", "/seo-scores", requireAdmin, async (_req, res) => {
    try {
      const db = getPool();
      await ensureWordpressTables();
      const [rows] = await db.query<RowDataPacket[]>(
        `SELECT p.wp_id, p.title, p.slug, p.status, p.link, p.post_date, s.score, s.summary_json, s.analyzed_at
         FROM \`wp_posts_cache\` p
         LEFT JOIN \`wp_seo_scores\` s ON s.post_wp_id = p.wp_id
         ORDER BY COALESCE(p.post_date, p.synced_at) DESC
         LIMIT 200`
      );
      res.json(rows);
    } catch (err: any) {
      res.status(500).json({ error: err?.message || "خطا در دریافت امتیازهای سئو." });
    }
  });

  register("post", "/posts/:id/seo-score", requireAdmin, async (req, res) => {
    try {
      const wpId = Number(req.params.id);
      const useAi = Boolean(req.body?.useAi);
      const db = getPool();
      await ensureWordpressTables();

      const [rows] = await db.query<RowDataPacket[]>(
        "SELECT * FROM `wp_posts_cache` WHERE wp_id = ? LIMIT 1",
        [wpId]
      );
      const post = rows[0];
      if (!post) return res.status(404).json({ error: "این نوشته هنوز در دیتابیس اتولید ذخیره نشده است. ابتدا همگام‌سازی کامل بزنید." });

      const base = computeDeterministicSeo({
        title: String(post.title || ""),
        slug: String(post.slug || ""),
        excerpt_html: String(post.excerpt_html || ""),
        content_html: String(post.content_html || ""),
        featured_media_url: post.featured_media_url,
      });

      let aiFeedback: any = null;
      let finalScore = base.score;
      if (useAi && isGeminiConfigured()) {
        aiFeedback = await analyzePostSeoWithAi({
          title: String(post.title || ""),
          slug: String(post.slug || ""),
          excerpt: String(post.excerpt_html || "").replace(/<[^>]+>/g, " ").trim(),
          contentText: base.text,
          ruleScore: base.score,
          ruleFindings: base.checks.map((c) => `${c.label}: ${c.passed ? "تایید" : "نیاز به بهبود"} (${c.detail})`),
        });
        const adj = Math.max(-10, Math.min(10, Number(aiFeedback.aiScoreAdjustment || 0)));
        finalScore = Math.max(0, Math.min(100, base.score + adj));
      }

      const summary = {
        baseScore: base.score,
        finalScore,
        words: base.words,
        h2Count: base.h2Count,
        h3Count: base.h3Count,
        imgsCount: base.imgsCount,
        linksCount: base.linksCount,
        checks: base.checks,
        aiFeedback,
      };

      await db.execute(
        `INSERT INTO \`wp_seo_scores\` (post_wp_id, score, summary_json)
         VALUES (?, ?, ?)
         ON DUPLICATE KEY UPDATE score = VALUES(score), summary_json = VALUES(summary_json)`,
        [wpId, finalScore, JSON.stringify(summary)]
      );

      res.json({ success: true, postWpId: wpId, score: finalScore, summary });
    } catch (err: any) {
      res.status(500).json({ error: err?.message || "خطا در تحلیل سئو نوشته." });
    }
  });

  // =====================================================================
  // Content Generation (Car Catalog) + Competitor Analysis + Content Gaps
  // =====================================================================

  register("get", "/content-ideas", requireAdmin, async (req, res) => {
    try {
      const db = getPool();
      await ensureWordpressTables();
      const type = String(req.query.type || "").trim();
      const [rows] = type
        ? await db.query<RowDataPacket[]>(
            "SELECT * FROM `wp_content_ideas` WHERE idea_type = ? ORDER BY id DESC LIMIT 30",
            [type]
          )
        : await db.query<RowDataPacket[]>(
            "SELECT * FROM `wp_content_ideas` ORDER BY id DESC LIMIT 40"
          );
      res.json(rows);
    } catch (err: any) {
      res.status(500).json({ error: err?.message || "خطا در دریافت سوابق تولید محتوا." });
    }
  });

  register("post", "/content/generate-from-catalog", requireAdmin, async (req, res) => {
    try {
      const session = (req as any).session;
      const carId = req.body?.carId;
      const carNameFallback = String(req.body?.carName || "").trim();
      const articleType = String(req.body?.articleType || "بررسی تخصصی و راهنمای خرید").trim();
      const targetKeyword = String(req.body?.targetKeyword || "").trim();
      const tone = String(req.body?.tone || "").trim();

      const db = getPool();
      await ensureWordpressTables();

      let carRow: any = null;
      if (carId) {
        const carsTable = await resolveActualTableName(db, "cars");
        const [rows] = await db.query<RowDataPacket[]>(`SELECT * FROM \`${carsTable}\` WHERE id = ? LIMIT 1`, [
          carId,
        ]);
        carRow = rows[0] || null;
      }

      const carName = String(carRow?.name || carRow?.model_name || carNameFallback || "").trim();
      if (!carName) return res.status(400).json({ error: "لطفاً یک خودرو از کاتالوگ انتخاب کنید." });

      // Pull matching live inventory / price hints
      let priceInfo = "";
      try {
        const inv = await getInventoryItems(db, resolveActualTableName, 30);
        const matches = inv.filter((i) => i.carName.toLowerCase().includes(carName.toLowerCase().slice(0, 5)));
        if (matches.length) {
          priceInfo = matches.map((m) => `${m.carName}: ${m.saleType} - ${m.priceFormatted} (${m.deliveryTime})`).join("\n");
        }
      } catch {}

      const generated = await generateCarCatalogContent({
        carName,
        brand: carRow?.brand || undefined,
        category: carRow?.category || undefined,
        technicalSpecs: carRow?.technical_specs || undefined,
        comfortFeatures: carRow?.comfort_features || undefined,
        description: carRow?.description || undefined,
        priceInfo: priceInfo || undefined,
        articleType,
        targetKeyword: targetKeyword || undefined,
        tone: tone || undefined,
      });

      await db.execute(
        "INSERT INTO `wp_content_ideas` (idea_type, title, input_json, output_json, created_by) VALUES ('catalog_post', ?, ?, ?, ?)",
        [
          generated.title,
          JSON.stringify({ carId, carName, articleType, targetKeyword, tone }),
          JSON.stringify(generated),
          session.username,
        ]
      );

      res.json({ success: true, article: generated });
    } catch (err: any) {
      res.status(500).json({ error: err?.message || "خطا در تولید مقاله از کاتالوگ خودروها." });
    }
  });

  register("post", "/analytics/competitors", requireAdmin, async (req, res) => {
    try {
      const session = (req as any).session;
      const competitorsRaw: string[] = Array.isArray(req.body?.competitors)
        ? req.body.competitors.map((x: any) => String(x).trim()).filter(Boolean)
        : String(req.body?.competitorsText || "")
            .split(/[\n,،]+/)
            .map((x) => x.trim())
            .filter(Boolean);
      const marketFocus = String(req.body?.marketFocus || "").trim();

      if (!competitorsRaw.length) {
        return res.status(400).json({ error: "حداقل نام یا آدرس یک رقیب را وارد کنید." });
      }

      const db = getPool();
      await ensureWordpressTables();
      const cfg = await getWordpressConfig(db);
      const [postTitles] = await db.query<RowDataPacket[]>(
        "SELECT title FROM `wp_posts_cache` ORDER BY post_date DESC LIMIT 60"
      );
      const ourTopicsSummary = postTitles.map((r) => String(r.title)).join(" | ");

      const analysis = await analyzeCompetitorsWithAi({
        ourSiteUrl: cfg?.site_url || "https://hoseinikhodro.com",
        ourTopicsSummary,
        competitors: competitorsRaw.slice(0, 8),
        marketFocus,
      });

      await db.execute(
        "INSERT INTO `wp_content_ideas` (idea_type, title, input_json, output_json, created_by) VALUES ('competitor', ?, ?, ?, ?)",
        [
          `تحلیل رقبا: ${competitorsRaw.slice(0, 3).join("، ")}`,
          JSON.stringify({ competitors: competitorsRaw, marketFocus }),
          JSON.stringify(analysis),
          session.username,
        ]
      );

      res.json({ success: true, analysis });
    } catch (err: any) {
      res.status(500).json({ error: err?.message || "خطا در تحلیل رقبا." });
    }
  });

  register("post", "/analytics/content-gaps", requireAdmin, async (req, res) => {
    try {
      const session = (req as any).session;
      const marketNotes = String(req.body?.marketNotes || "").trim();
      const db = getPool();
      await ensureWordpressTables();

      const carsTable = await resolveActualTableName(db, "cars");
      const [carRows] = await db.query<RowDataPacket[]>(`SELECT * FROM \`${carsTable}\` LIMIT 150`);
      const catalogCars = carRows
        .map((c) => String(c.name || c.model_name || c.car_model || [c.brand, c.model].filter(Boolean).join(" ")).trim())
        .filter(Boolean);

      const [postRows] = await db.query<RowDataPacket[]>(
        "SELECT title FROM `wp_posts_cache` ORDER BY post_date DESC LIMIT 200"
      );
      const existingPostTitles = postRows.map((p) => String(p.title || "")).filter(Boolean);

      const [catRows] = await db.query<RowDataPacket[]>(
        "SELECT name FROM `wp_categories_cache` ORDER BY count DESC LIMIT 100"
      );
      const existingCategories = catRows.map((c) => String(c.name || "")).filter(Boolean);

      const result = await findContentGapsWithAi({
        catalogCars: Array.from(new Set(catalogCars)),
        existingPostTitles,
        existingCategories,
        marketNotes,
      });

      await db.execute(
        "INSERT INTO `wp_content_ideas` (idea_type, title, input_json, output_json, created_by) VALUES ('content_gap', ?, ?, ?, ?)",
        [
          `تحلیل گپ محتوا (${catalogCars.length} خودرو / ${existingPostTitles.length} مقاله)`,
          JSON.stringify({ carsCount: catalogCars.length, postsCount: existingPostTitles.length, marketNotes }),
          JSON.stringify(result),
          session.username,
        ]
      );

      res.json({ success: true, gapAnalysis: result });
    } catch (err: any) {
      res.status(500).json({ error: err?.message || "خطا در شناسایی گپ محتوا." });
    }
  });

  // =====================================================================
  // Public Unauthenticated Blog Endpoints (Published Posts Only)
  // =====================================================================

  const safeHttpUrl = (raw: unknown): string | null => {
    const s = String(raw || "").trim();
    if (!s) return null;
    try {
      const u = new URL(s);
      if (u.protocol === "http:" || u.protocol === "https:") return u.toString();
    } catch {}
    return null;
  };

  const parseIdArray = (raw: unknown): number[] => {
    if (Array.isArray(raw)) return raw.map((x) => Number(x)).filter((n) => Number.isFinite(n) && n > 0);
    if (typeof raw === "string" && raw.trim()) {
      try {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) {
          return parsed.map((x) => Number(x)).filter((n) => Number.isFinite(n) && n > 0);
        }
      } catch {}
    }
    return [];
  };

  const decodeHtmlEntitiesBasic = (s: string): string =>
    s
      .replace(/&nbsp;/gi, " ")
      .replace(/&amp;/gi, "&")
      .replace(/&lt;/gi, "<")
      .replace(/&gt;/gi, ">")
      .replace(/&quot;/gi, '"')
      .replace(/&#0?39;/gi, "'")
      .replace(/&#8211;/g, "–")
      .replace(/&#8212;/g, "—")
      .replace(/&#8230;/g, "…")
      .replace(/&hellip;/gi, "…");

  const htmlToPlainExcerpt = (html: string, maxLen = 190): string => {
    const stripped = decodeHtmlEntitiesBasic(
      String(html || "")
        .replace(/<script[\s\S]*?<\/script>/gi, " ")
        .replace(/<style[\s\S]*?<\/style>/gi, " ")
        .replace(/<[^>]+>/g, " ")
        .replace(/\s+/g, " ")
        .trim()
    );
    if (stripped.length <= maxLen) return stripped;
    return `${stripped.slice(0, maxLen).trim()}…`;
  };

  const sanitizePublicPostHtml = (html: string): string =>
    String(html || "")
      .replace(/<script[\s\S]*?<\/script>/gi, "")
      .replace(/<style[\s\S]*?<\/style>/gi, "")
      .replace(/<iframe[\s\S]*?<\/iframe>/gi, "")
      .replace(/<(object|embed|form|input|button|textarea|select)[^>]*>[\s\S]*?<\/\1>/gi, "")
      .replace(/<(object|embed|input|meta|link|base)[^>]*\/?>/gi, "")
      .replace(/\s+on[a-z]+\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi, "")
      .replace(/\s+(href|src)\s*=\s*(["'])\s*javascript:[^"']*\2/gi, "")
      .replace(/\s+(href|src)\s*=\s*(["'])\s*data:text\/html[^"']*\2/gi, "");

  const extractFeaturedImage = (row: RowDataPacket): string | null => {
    const direct = safeHttpUrl(row.featured_media_url);
    if (direct) return direct;
    const content = String(row.content_html || "");
    if (content) {
      const match = content.match(/<img[^>]+src=["'](https?:\/\/[^"']+)["']/i);
      if (match?.[1]) {
        const img = safeHttpUrl(match[1]);
        if (img) return img;
      }
    }
    return null;
  };

  // Public blog categories & tags (read-only cache)
  register("get", "/public/taxonomies", async (_req, res) => {
    try {
      const db = getPool();
      await ensureWordpressTables();
      const [categories] = await db.query<RowDataPacket[]>(
        "SELECT wp_id, name, slug, parent, count, description FROM `wp_categories_cache` ORDER BY count DESC, name ASC LIMIT 200"
      );
      const [tags] = await db.query<RowDataPacket[]>(
        "SELECT wp_id, name, slug, count, description FROM `wp_tags_cache` ORDER BY count DESC, name ASC LIMIT 200"
      );
      res.json({ categories, tags });
    } catch (err: any) {
      res.status(500).json({ error: err?.message || "خطا در دریافت دسته‌بندی‌ها و برچسب‌ها." });
    }
  });

  // Public blog articles list (lightweight, paginated, filterable by category/tag/search)
  register("get", "/public/posts", async (req, res) => {
    try {
      const db = getPool();
      await ensureWordpressTables();
      const page = Math.max(1, Math.min(200, Number(req.query.page) || 1));
      const limit = Math.max(1, Math.min(36, Number(req.query.limit) || 12));
      const categoryId = Number(req.query.category) || 0;
      const tagId = Number(req.query.tag) || 0;
      const search = String(req.query.search || "").trim().slice(0, 120);

      const whereParts: string[] = ["(status = 'publish' OR status = 'published')"];
      const params: any[] = [];
      if (search) {
        whereParts.push("(title LIKE ? OR excerpt_html LIKE ? OR slug LIKE ?)");
        const like = `%${search}%`;
        params.push(like, like, like);
      }

      const [rows] = await db.execute<RowDataPacket[]>(
        `SELECT wp_id, title, slug, post_date, link, categories_json, tags_json, featured_media_url, excerpt_html,
                SUBSTRING(content_html, 1, 2500) AS content_preview
         FROM \`wp_posts_cache\`
         WHERE ${whereParts.join(" AND ")}
         ORDER BY post_date DESC, id DESC
         LIMIT 500`,
        params
      );

      const filtered = rows
        .map((r) => {
          const categoryIds = parseIdArray(r.categories_json);
          const tagIds = parseIdArray(r.tags_json);
          const featuredImage =
            safeHttpUrl(r.featured_media_url) ||
            extractFeaturedImage({ ...r, content_html: r.content_preview } as RowDataPacket);
          const excerptSource = String(r.excerpt_html || "").trim() || String(r.content_preview || "");
          return {
            wp_id: Number(r.wp_id),
            title: decodeHtmlEntitiesBasic(String(r.title || "بدون عنوان")),
            slug: String(r.slug || ""),
            post_date: r.post_date || null,
            link: safeHttpUrl(r.link),
            categoryIds,
            tagIds,
            featured_media_url: featuredImage,
            excerpt: htmlToPlainExcerpt(excerptSource, 190),
          };
        })
        .filter((item) => {
          if (categoryId > 0 && !item.categoryIds.includes(categoryId)) return false;
          if (tagId > 0 && !item.tagIds.includes(tagId)) return false;
          return true;
        });

      const total = filtered.length;
      const totalPages = Math.max(1, Math.ceil(total / limit));
      const safePage = Math.min(page, totalPages);
      const start = (safePage - 1) * limit;
      const posts = filtered.slice(start, start + limit);

      res.json({
        posts,
        total,
        page: safePage,
        limit,
        totalPages,
      });
    } catch (err: any) {
      res.status(500).json({ error: err?.message || "خطا در دریافت مقالات وبلاگ." });
    }
  });

  // Public single blog article detail (sanitized HTML)
  register("get", "/public/posts/:idOrSlug", async (req, res) => {
    try {
      const db = getPool();
      await ensureWordpressTables();
      const rawParam = String(req.params.idOrSlug || "").trim();
      if (!rawParam) return res.status(400).json({ error: "شناسه مقاله نامعتبر است." });

      const isNumericId = /^\d+$/.test(rawParam);
      const [rows] = isNumericId
        ? await db.execute<RowDataPacket[]>(
            `SELECT wp_id, title, slug, post_date, link, categories_json, tags_json, featured_media_url, excerpt_html, content_html
             FROM \`wp_posts_cache\`
             WHERE wp_id = ? AND (status = 'publish' OR status = 'published')
             LIMIT 1`,
            [Number(rawParam)]
          )
        : await db.execute<RowDataPacket[]>(
            `SELECT wp_id, title, slug, post_date, link, categories_json, tags_json, featured_media_url, excerpt_html, content_html
             FROM \`wp_posts_cache\`
             WHERE slug = ? AND (status = 'publish' OR status = 'published')
             LIMIT 1`,
            [rawParam]
          );

      if (!rows.length) {
        return res.status(404).json({ error: "مقاله مورد نظر یافت نشد." });
      }
      const r = rows[0];
      res.json({
        wp_id: Number(r.wp_id),
        title: decodeHtmlEntitiesBasic(String(r.title || "بدون عنوان")),
        slug: String(r.slug || ""),
        post_date: r.post_date || null,
        link: safeHttpUrl(r.link),
        categoryIds: parseIdArray(r.categories_json),
        tagIds: parseIdArray(r.tags_json),
        featured_media_url: extractFeaturedImage(r),
        excerpt: htmlToPlainExcerpt(String(r.excerpt_html || r.content_html || ""), 220),
        content_html: sanitizePublicPostHtml(String(r.content_html || "")),
      });
    } catch (err: any) {
      res.status(500).json({ error: err?.message || "خطا در دریافت متن مقاله." });
    }
  });
};
