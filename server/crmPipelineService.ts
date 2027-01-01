import type express from "express";
import type { Pool, RowDataPacket } from "mysql2/promise";
import { extractSession, getPool, getTableColumns, resolveActualTableName, type SessionPayload } from "./mysqlApi";
import {
  CRM_PIPELINE_PHASES,
  CRM_PIPELINE_STAGES,
  VALID_PHASE_COLORS,
  VALID_STAGE_FIELDS,
  buildStageMap,
  canonicalizePhone10,
  getMissingRequiredActions,
  getNextPipelineStage,
  sanitizeSlugId,
  type CrmCustomerRole,
  type CrmPhaseColor,
  type CrmPhaseDef,
  type CrmPipelineStageId,
  type CrmStageActionDef,
  type CrmStageDef,
  type CrmStageFieldKey,
} from "../utils/crmPipelineConfig";

const safeJsonParse = <T>(raw: unknown, fallback: T): T => {
  if (!raw || typeof raw !== "string") return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
};

const formatSqlNow = (): string => {
  const d = new Date();
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`;
};

const isAdminSession = (session: SessionPayload): boolean =>
  Boolean(session.isAdmin || session.permissionLevel === 0 || session.permissionLevel >= 10);

const requireAuth = (req: express.Request, res: express.Response): SessionPayload | null => {
  const session = extractSession(req);
  if (!session) {
    res.status(401).json({ error: "برای دسترسی به فرایند گام‌بندی‌شده CRM باید وارد حساب شوید." });
    return null;
  }
  return session;
};

const requireAdmin = (req: express.Request, res: express.Response): SessionPayload | null => {
  const session = requireAuth(req, res);
  if (!session) return null;
  if (!isAdminSession(session)) {
    res.status(403).json({ error: "فقط مدیران سیستم مجاز به طراحی و تغییر مراحل CRM هستند." });
    return null;
  }
  return session;
};

let schemaReady = false;

interface LoadedPipelineConfig {
  phases: CrmPhaseDef[];
  stages: CrmStageDef[];
  stageMap: Record<string, CrmStageDef>;
  phaseMap: Record<string, CrmPhaseDef>;
  defaultStage: CrmStageDef;
}

let cachedConfig: { value: LoadedPipelineConfig; expiresAt: number } | null = null;

const invalidatePipelineConfigCache = () => {
  cachedConfig = null;
};

const seedDefaultConfig = async (db: Pool): Promise<void> => {
  for (let i = 0; i < CRM_PIPELINE_PHASES.length; i++) {
    const p = CRM_PIPELINE_PHASES[i];
    await db.execute(
      `INSERT INTO \`crm_pipeline_phases\` (\`id\`, \`sort_order\`, \`title\`, \`subtitle\`, \`color\`)
       VALUES (?, ?, ?, ?, ?)
       ON DUPLICATE KEY UPDATE \`sort_order\` = VALUES(\`sort_order\`), \`title\` = VALUES(\`title\`),
         \`subtitle\` = VALUES(\`subtitle\`), \`color\` = VALUES(\`color\`)`,
      [p.id, i + 1, p.title, p.subtitle, p.color]
    );
  }
  for (let i = 0; i < CRM_PIPELINE_STAGES.length; i++) {
    const s = CRM_PIPELINE_STAGES[i];
    await db.execute(
      `INSERT INTO \`crm_pipeline_stages\`
       (\`id\`, \`phase_id\`, \`sort_order\`, \`title\`, \`short_title\`, \`subtitle\`, \`survey_number\`,
        \`requires_delivery\`, \`counts_as_delivery\`, \`actions_json\`, \`fields_json\`, \`is_active\`)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1)
       ON DUPLICATE KEY UPDATE \`phase_id\` = VALUES(\`phase_id\`), \`sort_order\` = VALUES(\`sort_order\`),
         \`title\` = VALUES(\`title\`), \`short_title\` = VALUES(\`short_title\`), \`subtitle\` = VALUES(\`subtitle\`),
         \`survey_number\` = VALUES(\`survey_number\`), \`requires_delivery\` = VALUES(\`requires_delivery\`),
         \`counts_as_delivery\` = VALUES(\`counts_as_delivery\`), \`actions_json\` = VALUES(\`actions_json\`),
         \`fields_json\` = VALUES(\`fields_json\`), \`is_active\` = 1`,
      [
        s.id,
        s.phase,
        i + 1,
        s.title,
        s.shortTitle,
        s.subtitle,
        s.surveyNumber ?? null,
        s.requiresDelivery ? 1 : 0,
        s.countsAsDelivery ? 1 : 0,
        JSON.stringify(s.actions),
        JSON.stringify(s.fields),
      ]
    );
  }
};

export const ensureCrmPipelineTables = async (db?: Pool): Promise<void> => {
  if (schemaReady) return;
  const pool = db || getPool();

  await pool.query(`
    CREATE TABLE IF NOT EXISTS \`crm_pipeline_phases\` (
      \`id\` VARCHAR(64) NOT NULL PRIMARY KEY,
      \`sort_order\` INT NOT NULL DEFAULT 1,
      \`title\` VARCHAR(191) NOT NULL,
      \`subtitle\` VARCHAR(255) NOT NULL DEFAULT '',
      \`color\` VARCHAR(32) NOT NULL DEFAULT 'sky',
      \`updated_at\` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  `);

  await pool.query(`
    CREATE TABLE IF NOT EXISTS \`crm_pipeline_stages\` (
      \`id\` VARCHAR(64) NOT NULL PRIMARY KEY,
      \`phase_id\` VARCHAR(64) NOT NULL,
      \`sort_order\` INT NOT NULL DEFAULT 1,
      \`title\` VARCHAR(191) NOT NULL,
      \`short_title\` VARCHAR(120) NOT NULL DEFAULT '',
      \`subtitle\` VARCHAR(255) NOT NULL DEFAULT '',
      \`survey_number\` INT NULL,
      \`requires_delivery\` TINYINT(1) NOT NULL DEFAULT 0,
      \`counts_as_delivery\` TINYINT(1) NOT NULL DEFAULT 0,
      \`actions_json\` TEXT NULL,
      \`fields_json\` TEXT NULL,
      \`is_active\` TINYINT(1) NOT NULL DEFAULT 1,
      \`updated_at\` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
      INDEX \`idx_crm_pipe_stage_phase\` (\`phase_id\`),
      INDEX \`idx_crm_pipe_stage_order\` (\`sort_order\`)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  `);

  await pool.query(`
    CREATE TABLE IF NOT EXISTS \`crm_pipeline_records\` (
      \`phone_norm\` VARCHAR(20) NOT NULL PRIMARY KEY,
      \`contact_id\` INT NULL,
      \`phone_raw\` VARCHAR(32) NOT NULL DEFAULT '',
      \`full_name\` VARCHAR(191) NOT NULL DEFAULT '',
      \`customer_role\` ENUM('buyer','seller','both') NOT NULL DEFAULT 'buyer',
      \`role_explicit\` TINYINT(1) NOT NULL DEFAULT 0,
      \`phase\` VARCHAR(64) NOT NULL DEFAULT 'leads',
      \`stage\` VARCHAR(64) NOT NULL DEFAULT 'new_lead',
      \`assigned_to\` VARCHAR(120) NULL,
      \`car_model\` VARCHAR(191) NULL,
      \`budget_text\` VARCHAR(191) NULL,
      \`contract_number\` VARCHAR(120) NULL,
      \`paid_amount\` VARCHAR(120) NULL,
      \`chassis_number\` VARCHAR(120) NULL,
      \`plate_number\` VARCHAR(64) NULL,
      \`meeting_at\` VARCHAR(64) NULL,
      \`next_followup_at\` VARCHAR(64) NULL,
      \`delivery_date\` VARCHAR(64) NULL,
      \`successful_deliveries_count\` INT NOT NULL DEFAULT 0,
      \`has_successful_call\` TINYINT(1) NOT NULL DEFAULT 0,
      \`total_calls\` INT NOT NULL DEFAULT 0,
      \`answered_calls\` INT NOT NULL DEFAULT 0,
      \`last_call_at\` VARCHAR(64) NULL,
      \`checklist_json\` TEXT NULL,
      \`survey_data_json\` TEXT NULL,
      \`last_note\` TEXT NULL,
      \`stage_entered_at\` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      \`updated_by\` VARCHAR(120) NULL,
      \`created_at\` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      \`updated_at\` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
      INDEX \`idx_crm_pipe_phase\` (\`phase\`),
      INDEX \`idx_crm_pipe_stage\` (\`stage\`),
      INDEX \`idx_crm_pipe_role\` (\`customer_role\`),
      INDEX \`idx_crm_pipe_assigned\` (\`assigned_to\`),
      INDEX \`idx_crm_pipe_updated\` (\`updated_at\`)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  `);

  // Safely widen legacy ENUM('leads','club_1','club_2') column to VARCHAR(64) for custom phases
  try {
    const [colRows] = await pool.query<RowDataPacket[]>(
      "SHOW COLUMNS FROM `crm_pipeline_records` LIKE 'phase'"
    );
    const colType = String(colRows[0]?.Type || "").toLowerCase();
    if (colType.startsWith("enum")) {
      await pool.query(
        "ALTER TABLE `crm_pipeline_records` MODIFY COLUMN `phase` VARCHAR(64) NOT NULL DEFAULT 'leads'"
      );
    }
    const [stRows] = await pool.query<RowDataPacket[]>(
      "SHOW COLUMNS FROM `crm_pipeline_records` LIKE 'stage'"
    );
    const stType = String(stRows[0]?.Type || "").toLowerCase();
    if (stType.includes("varchar(40)")) {
      await pool.query(
        "ALTER TABLE `crm_pipeline_records` MODIFY COLUMN `stage` VARCHAR(64) NOT NULL DEFAULT 'new_lead'"
      );
    }
  } catch {
    // ignore migration notice
  }

  await pool.query(`
    CREATE TABLE IF NOT EXISTS \`crm_pipeline_logs\` (
      \`id\` INT AUTO_INCREMENT PRIMARY KEY,
      \`phone_norm\` VARCHAR(20) NOT NULL,
      \`action_type\` VARCHAR(48) NOT NULL,
      \`from_stage\` VARCHAR(64) NULL,
      \`to_stage\` VARCHAR(64) NULL,
      \`note\` TEXT NULL,
      \`payload_json\` TEXT NULL,
      \`actor_username\` VARCHAR(120) NULL,
      \`actor_name\` VARCHAR(191) NULL,
      \`created_at\` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      INDEX \`idx_crm_pipe_log_phone\` (\`phone_norm\`),
      INDEX \`idx_crm_pipe_log_created\` (\`created_at\`)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  `);

  // Seed default 3 phases / 13 stages once if empty
  const [pCnt] = await pool.query<RowDataPacket[]>("SELECT COUNT(*) AS cnt FROM `crm_pipeline_phases`");
  const [sCnt] = await pool.query<RowDataPacket[]>("SELECT COUNT(*) AS cnt FROM `crm_pipeline_stages`");
  if (Number(pCnt[0]?.cnt || 0) === 0 || Number(sCnt[0]?.cnt || 0) === 0) {
    await seedDefaultConfig(pool);
  }

  schemaReady = true;
};

const loadPipelineConfig = async (db: Pool): Promise<LoadedPipelineConfig> => {
  await ensureCrmPipelineTables(db);
  if (cachedConfig && cachedConfig.expiresAt > Date.now()) {
    return cachedConfig.value;
  }

  const [phaseRows] = await db.query<RowDataPacket[]>(
    "SELECT * FROM `crm_pipeline_phases` ORDER BY `sort_order` ASC, `id` ASC"
  );
  const [stageRows] = await db.query<RowDataPacket[]>(
    "SELECT * FROM `crm_pipeline_stages` WHERE `is_active` = 1 ORDER BY `sort_order` ASC, `id` ASC"
  );

  const phases: CrmPhaseDef[] = phaseRows.length
    ? phaseRows.map((r, i) => ({
        id: String(r.id),
        order: Number(r.sort_order || i + 1),
        title: String(r.title || r.id),
        subtitle: String(r.subtitle || ""),
        color: VALID_PHASE_COLORS.has(r.color as CrmPhaseColor) ? (r.color as CrmPhaseColor) : "sky",
      }))
    : CRM_PIPELINE_PHASES;

  const phaseIds = new Set(phases.map((p) => p.id));
  const fallbackPhaseId = phases[0]?.id || "leads";

  const stages: CrmStageDef[] = stageRows.length
    ? stageRows.map((r, i) => {
        const actionsRaw = safeJsonParse<CrmStageActionDef[]>(r.actions_json, []);
        const fieldsRaw = safeJsonParse<CrmStageFieldKey[]>(r.fields_json, []);
        const phId = phaseIds.has(String(r.phase_id)) ? String(r.phase_id) : fallbackPhaseId;
        return {
          id: String(r.id),
          order: i + 1,
          title: String(r.title || r.id),
          shortTitle: String(r.short_title || r.title || r.id),
          subtitle: String(r.subtitle || ""),
          phase: phId,
          surveyNumber: r.survey_number !== null && r.survey_number !== undefined ? Number(r.survey_number) : undefined,
          requiresDelivery: Boolean(r.requires_delivery),
          countsAsDelivery: Boolean(r.counts_as_delivery),
          actions: Array.isArray(actionsRaw) ? actionsRaw : [],
          fields: Array.isArray(fieldsRaw)
            ? fieldsRaw.filter((f) => VALID_STAGE_FIELDS.has(f))
            : [],
          isActive: Boolean(r.is_active),
        };
      })
    : CRM_PIPELINE_STAGES;

  const stageMap = buildStageMap(stages);
  const phaseMap = phases.reduce((acc, p) => {
    acc[p.id] = p;
    return acc;
  }, {} as Record<string, CrmPhaseDef>);

  const value: LoadedPipelineConfig = {
    phases,
    stages,
    stageMap,
    phaseMap,
    defaultStage: stages[0] || CRM_PIPELINE_STAGES[0],
  };
  cachedConfig = { value, expiresAt: Date.now() + 15000 };
  return value;
};

export interface PipelineSurveyEntry {
  sent?: boolean;
  sentAt?: string;
  score?: number;
  comment?: string;
  recordedAt?: string;
}

export type PipelineSurveyMap = Record<string, PipelineSurveyEntry>;

const mapRowToPublic = (row: RowDataPacket, cfg: LoadedPipelineConfig) => {
  const stageDef = cfg.stageMap[String(row.stage)] || cfg.defaultStage;
  const stage: CrmPipelineStageId = stageDef.id;
  const checklist = safeJsonParse<Record<string, boolean>>(row.checklist_json, {});
  const surveyData = safeJsonParse<PipelineSurveyMap>(row.survey_data_json, {});
  const missingActions = getMissingRequiredActions(stage, checklist, cfg.stages);
  const requiredCount = stageDef.actions.filter((a) => a.required).length;

  return {
    phoneNorm: String(row.phone_norm),
    contactId: row.contact_id ? Number(row.contact_id) : null,
    phoneRaw: String(row.phone_raw || `0${row.phone_norm}`),
    fullName: String(row.full_name || ""),
    customerRole: (["buyer", "seller", "both"].includes(row.customer_role)
      ? row.customer_role
      : "buyer") as CrmCustomerRole,
    roleExplicit: Boolean(row.role_explicit),
    phase: stageDef.phase,
    stage,
    assignedTo: row.assigned_to ? String(row.assigned_to) : "",
    carModel: row.car_model ? String(row.car_model) : "",
    budgetText: row.budget_text ? String(row.budget_text) : "",
    contractNumber: row.contract_number ? String(row.contract_number) : "",
    paidAmount: row.paid_amount ? String(row.paid_amount) : "",
    chassisNumber: row.chassis_number ? String(row.chassis_number) : "",
    plateNumber: row.plate_number ? String(row.plate_number) : "",
    meetingAt: row.meeting_at ? String(row.meeting_at) : "",
    nextFollowupAt: row.next_followup_at ? String(row.next_followup_at) : "",
    deliveryDate: row.delivery_date ? String(row.delivery_date) : "",
    successfulDeliveriesCount: Number(row.successful_deliveries_count || 0),
    hasSuccessfulCall: Boolean(row.has_successful_call),
    totalCalls: Number(row.total_calls || 0),
    answeredCalls: Number(row.answered_calls || 0),
    lastCallAt: row.last_call_at ? String(row.last_call_at) : "",
    checklist,
    surveyData,
    lastNote: row.last_note ? String(row.last_note) : "",
    stageEnteredAt: row.stage_entered_at ? String(row.stage_entered_at) : "",
    updatedBy: row.updated_by ? String(row.updated_by) : "",
    createdAt: row.created_at ? String(row.created_at) : "",
    updatedAt: row.updated_at ? String(row.updated_at) : "",
    requiredActionsCount: requiredCount,
    completedActionsCount: Math.max(0, requiredCount - missingActions.length),
    missingActionIds: missingActions.map((a) => a.id),
    canAdvance: missingActions.length === 0,
  };
};

const addLog = async (
  db: Pool,
  entry: {
    phoneNorm: string;
    actionType: string;
    fromStage?: string | null;
    toStage?: string | null;
    note?: string | null;
    payload?: any;
    session: SessionPayload;
  }
) => {
  await db.execute(
    `INSERT INTO \`crm_pipeline_logs\`
     (\`phone_norm\`, \`action_type\`, \`from_stage\`, \`to_stage\`, \`note\`, \`payload_json\`, \`actor_username\`, \`actor_name\`)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      entry.phoneNorm,
      entry.actionType,
      entry.fromStage ?? null,
      entry.toStage ?? null,
      entry.note ?? null,
      entry.payload ? JSON.stringify(entry.payload) : null,
      entry.session.username || null,
      entry.session.fullName || entry.session.username || null,
    ]
  );
};

const findColCI = (cols: Set<string>, candidates: string[]): string | undefined => {
  const map = new Map<string, string>();
  for (const c of cols) map.set(c.toLowerCase(), c);
  for (const cand of candidates) {
    const found = map.get(cand.toLowerCase());
    if (found) return found;
  }
  return undefined;
};

const getColumnTypesCI = async (db: Pool, table: string): Promise<Map<string, string>> => {
  const map = new Map<string, string>();
  try {
    const [rows] = await db.query<RowDataPacket[]>(`SHOW COLUMNS FROM \`${table}\``);
    for (const r of rows) {
      map.set(String(r.Field || "").toLowerCase(), String(r.Type || "").toLowerCase());
    }
  } catch {
    // ignore
  }
  return map;
};

const syncFromContactsAndCalls = async (
  db: Pool,
  session: SessionPayload,
  opts?: { autoPromoteAnswered?: boolean; maxContacts?: number }
) => {
  const cfg = await loadPipelineConfig(db);
  const autoPromoteAnswered = opts?.autoPromoteAnswered !== false;
  const maxContacts = Math.min(20000, Math.max(100, Number(opts?.maxContacts) || 5000));

  const callAgg = new Map<
    string,
    { total: number; answered: number; lastCallAt: string; lastPhoneRaw: string }
  >();
  try {
    const callTable = await resolveActualTableName(db, "crm_call_logs");
    const cols = await getTableColumns(callTable);
    const colTypes = await getColumnTypesCI(db, callTable);
    const opCol = findColCI(cols, ["operator", "caller", "callerNumber"]);
    const destCol = findColCI(cols, ["destination", "callee", "calleeNumber"]);
    const dirCol = findColCI(cols, ["direction", "call_type", "callType"]);
    const durCol = findColCI(cols, ["callDuration", "call_duration", "duration", "billsec"]);
    const causeCol = findColCI(cols, ["disconnectionCause", "disconnection_cause", "disposition"]);
    const timeCol = findColCI(cols, ["callTime", "call_time", "created_at"]);

    const selectParts = [
      opCol ? `\`${opCol}\` AS op` : "NULL AS op",
      destCol ? `\`${destCol}\` AS dest` : "NULL AS dest",
      dirCol ? `\`${dirCol}\` AS dir` : "NULL AS dir",
      durCol ? `\`${durCol}\` AS dur` : "0 AS dur",
      causeCol ? `\`${causeCol}\` AS cause` : "'' AS cause",
      timeCol ? `\`${timeCol}\` AS ctime` : "NULL AS ctime",
    ];

    const isNativeTime = timeCol
      ? /\b(datetime|timestamp|date)\b/i.test(colTypes.get(timeCol.toLowerCase()) || "")
      : false;
    const orderClause = timeCol ? `ORDER BY \`${timeCol}\` DESC` : "";
    const whereClause = timeCol
      ? isNativeTime
        ? `WHERE \`${timeCol}\` IS NOT NULL`
        : `WHERE \`${timeCol}\` IS NOT NULL AND \`${timeCol}\` <> ''`
      : "";

    const [callRows] = await db.query<RowDataPacket[]>(
      `SELECT ${selectParts.join(", ")} FROM \`${callTable}\` ${whereClause} ${orderClause} LIMIT 25000`
    );

    for (const r of callRows) {
      const dir = String(r.dir || "").toLowerCase();
      const rawCustomer = dir.includes("out") ? (r.dest || r.op) : (r.op || r.dest);
      const norm = canonicalizePhone10(rawCustomer);
      if (!norm || norm.length < 7) continue;

      const dur = Number(r.dur || 0);
      const cause = String(r.cause || "").toUpperCase();
      const answered = dur > 0 || cause === "NORMAL_CLEARING";
      const ctimeStr = r.ctime ? String(r.ctime) : "";

      let entry = callAgg.get(norm);
      if (!entry) {
        entry = { total: 0, answered: 0, lastCallAt: ctimeStr, lastPhoneRaw: String(rawCustomer || "") };
        callAgg.set(norm, entry);
      }
      entry.total += 1;
      if (answered) entry.answered += 1;
      if (ctimeStr && (!entry.lastCallAt || ctimeStr > entry.lastCallAt)) {
        entry.lastCallAt = ctimeStr;
      }
    }
  } catch {
    // crm_call_logs optional
  }

  let importedContacts = 0;
  let updatedCalls = 0;
  let promotedToFollowUp = 0;

  const firstStage = cfg.defaultStage;
  const followUpStage = cfg.stageMap["follow_up"] || cfg.stages[1] || firstStage;
  const pickStage = (id: string) => (cfg.stageMap[id] ? id : firstStage.id);

  try {
    const contactsTable = await resolveActualTableName(db, "contacts");
    const cCols = await getTableColumns(contactsTable);
    const idCol = findColCI(cCols, ["id", "ID"]);
    const numCol = findColCI(cCols, ["Number", "number", "phone"]);
    const nameCol = findColCI(cCols, ["FullName", "fullName", "full_name"]);
    const carCol = findColCI(cCols, ["CarModel", "carModel", "car_model"]);
    const personCol = findColCI(cCols, ["crmPerson", "assigned_to"]);
    const statusCol = findColCI(cCols, ["leadStatus", "lead_status"]);
    const descCol = findColCI(cCols, ["Decription", "Description", "description"]);

    if (numCol) {
      const sel = [
        idCol ? `\`${idCol}\` AS cid` : "NULL AS cid",
        `\`${numCol}\` AS num`,
        nameCol ? `\`${nameCol}\` AS fname` : "'' AS fname",
        carCol ? `\`${carCol}\` AS car` : "'' AS car",
        personCol ? `\`${personCol}\` AS person` : "'' AS person",
        statusCol ? `\`${statusCol}\` AS lstatus` : "'' AS lstatus",
        descCol ? `\`${descCol}\` AS descr` : "'' AS descr",
      ];
      const orderBy = idCol ? `ORDER BY \`${idCol}\` DESC` : "";
      const [contactRows] = await db.query<RowDataPacket[]>(
        `SELECT ${sel.join(", ")} FROM \`${contactsTable}\` ${orderBy} LIMIT ${maxContacts}`
      );

      const [existingRows] = await db.query<RowDataPacket[]>(
        "SELECT phone_norm, stage, checklist_json, has_successful_call, car_model, full_name, assigned_to FROM `crm_pipeline_records`"
      );
      const existingMap = new Map<string, RowDataPacket>();
      for (const er of existingRows) existingMap.set(String(er.phone_norm), er);

      const seenInContacts = new Set<string>();
      for (const c of contactRows) {
        const norm = canonicalizePhone10(c.num);
        if (!norm || norm.length < 7 || seenInContacts.has(norm)) continue;
        seenInContacts.add(norm);

        const agg = callAgg.get(norm);
        const totalCalls = agg?.total || 0;
        const answeredCalls = agg?.answered || 0;
        const hasSuccessfulCall = answeredCalls > 0;
        const lastCallAt = agg?.lastCallAt || null;

        const existing = existingMap.get(norm);
        if (!existing) {
          const initialChecklist: Record<string, boolean> = {};
          if (hasSuccessfulCall) {
            initialChecklist.contact_attempted = true;
            initialChecklist.successful_call_logged = true;
          }
          const carVal = String(c.car || "").trim();
          if (carVal) initialChecklist.car_interest_recorded = true;

          const legacyStatus = String(c.lstatus || "");
          let stage = firstStage.id;
          if (legacyStatus.includes("جلسه")) stage = pickStage("in_person");
          else if (legacyStatus.includes("مذاکره")) stage = pickStage("prospect");
          else if (legacyStatus.includes("موفق (خرید)")) stage = pickStage("contract_payment");
          else if (hasSuccessfulCall && autoPromoteAnswered) stage = followUpStage.id;

          const phase = (cfg.stageMap[stage] || firstStage).phase;
          const phoneRaw = String(c.num || "").trim() || `0${norm}`;
          await db.execute(
            `INSERT INTO \`crm_pipeline_records\`
             (\`phone_norm\`, \`contact_id\`, \`phone_raw\`, \`full_name\`, \`phase\`, \`stage\`, \`assigned_to\`, \`car_model\`,
              \`has_successful_call\`, \`total_calls\`, \`answered_calls\`, \`last_call_at\`, \`checklist_json\`, \`last_note\`, \`updated_by\`)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            [
              norm,
              c.cid ? Number(c.cid) : null,
              phoneRaw,
              String(c.fname || "").trim().slice(0, 190),
              phase,
              stage,
              String(c.person || "").trim().slice(0, 120) || null,
              carVal.slice(0, 190) || null,
              hasSuccessfulCall ? 1 : 0,
              totalCalls,
              answeredCalls,
              lastCallAt,
              JSON.stringify(initialChecklist),
              String(c.descr || "").trim().slice(0, 500) || null,
              session.username,
            ]
          );
          importedContacts += 1;
        } else {
          const checklist = safeJsonParse<Record<string, boolean>>(existing.checklist_json, {});
          if (hasSuccessfulCall && !checklist.successful_call_logged) {
            checklist.successful_call_logged = true;
            checklist.contact_attempted = true;
          }
          const carVal = String(c.car || "").trim();
          const finalCar = String(existing.car_model || "").trim() || carVal || null;
          if (finalCar && !checklist.car_interest_recorded) {
            checklist.car_interest_recorded = true;
          }

          let nextStage = String(existing.stage);
          if (!cfg.stageMap[nextStage]) nextStage = firstStage.id;
          let nextPhase = cfg.stageMap[nextStage].phase;
          if (autoPromoteAnswered && nextStage === firstStage.id && followUpStage.id !== firstStage.id && hasSuccessfulCall) {
            nextStage = followUpStage.id;
            nextPhase = followUpStage.phase;
            promotedToFollowUp += 1;
          }

          await db.execute(
            `UPDATE \`crm_pipeline_records\`
             SET \`total_calls\` = ?, \`answered_calls\` = ?, \`has_successful_call\` = ?,
                 \`last_call_at\` = COALESCE(?, \`last_call_at\`),
                 \`full_name\` = COALESCE(NULLIF(\`full_name\`, ''), ?),
                 \`car_model\` = COALESCE(NULLIF(\`car_model\`, ''), ?),
                 \`assigned_to\` = COALESCE(NULLIF(\`assigned_to\`, ''), ?),
                 \`stage\` = ?, \`phase\` = ?,
                 \`checklist_json\` = ?
             WHERE \`phone_norm\` = ?`,
            [
              totalCalls,
              answeredCalls,
              hasSuccessfulCall || existing.has_successful_call ? 1 : 0,
              lastCallAt,
              String(c.fname || "").trim().slice(0, 190),
              finalCar,
              String(c.person || "").trim().slice(0, 120) || null,
              nextStage,
              nextPhase,
              JSON.stringify(checklist),
              norm,
            ]
          );
          updatedCalls += 1;
        }
      }
    }
  } catch (err) {
    console.warn("syncFromContactsAndCalls warning:", err);
  }

  return {
    importedContacts,
    updatedCalls,
    promotedToFollowUp,
    uniqueCallPhonesFound: callAgg.size,
  };
};

// ---------- Stage/Phase Config Sanitization ----------

const sanitizePhaseInput = (raw: any, index: number, seenIds: Set<string>): CrmPhaseDef | null => {
  const title = String(raw?.title || "").trim().slice(0, 190);
  if (!title) return null;
  let id = sanitizeSlugId(raw?.id || `phase_${index + 1}`, "phase");
  if (seenIds.has(id)) id = `${id}_${index + 1}`;
  seenIds.add(id);
  const colorRaw = String(raw?.color || "sky") as CrmPhaseColor;
  return {
    id,
    order: index + 1,
    title,
    subtitle: String(raw?.subtitle || "").trim().slice(0, 250),
    color: VALID_PHASE_COLORS.has(colorRaw) ? colorRaw : "sky",
  };
};

const sanitizeActionInput = (raw: any, index: number, seenActionIds: Set<string>): CrmStageActionDef | null => {
  const label = String(raw?.label || "").trim().slice(0, 240);
  if (!label) return null;
  let id = sanitizeSlugId(raw?.id || `action_${index + 1}`, "action");
  if (seenActionIds.has(id)) id = `${id}_${index + 1}`;
  seenActionIds.add(id);

  const surveyNum = raw?.surveyNumber ? Number(raw.surveyNumber) : undefined;
  const validSurveyNum = surveyNum && Number.isInteger(surveyNum) && surveyNum >= 1 && surveyNum <= 20
    ? surveyNum
    : undefined;
  const surveyKind: "sent" | "recorded" | undefined =
    raw?.surveyKind === "sent" || raw?.surveyKind === "recorded"
      ? raw.surveyKind
      : undefined;

  return {
    id,
    label,
    description: raw?.description ? String(raw.description).trim().slice(0, 300) : undefined,
    required: raw?.required !== false,
    ...(validSurveyNum ? { surveyNumber: validSurveyNum } : {}),
    ...(validSurveyNum && surveyKind ? { surveyKind } : {}),
  };
};

const sanitizeStageInput = (
  raw: any,
  index: number,
  seenStageIds: Set<string>,
  validPhaseIds: Set<string>,
  fallbackPhaseId: string
): CrmStageDef | null => {
  const title = String(raw?.title || "").trim().slice(0, 190);
  if (!title) return null;
  let id = sanitizeSlugId(raw?.id || `stage_${index + 1}`, "stage");
  if (seenStageIds.has(id)) id = `${id}_${index + 1}`;
  seenStageIds.add(id);

  const phase = validPhaseIds.has(String(raw?.phase)) ? String(raw.phase) : fallbackPhaseId;
  const surveyRaw = raw?.surveyNumber ? Number(raw.surveyNumber) : undefined;
  const surveyNumber = surveyRaw && Number.isInteger(surveyRaw) && surveyRaw >= 1 && surveyRaw <= 20
    ? surveyRaw
    : undefined;

  const seenActions = new Set<string>();
  const actions: CrmStageActionDef[] = Array.isArray(raw?.actions)
    ? raw.actions
        .map((a: any, ai: number) => sanitizeActionInput(a, ai, seenActions))
        .filter((a: CrmStageActionDef | null): a is CrmStageActionDef => Boolean(a))
    : [];

  const fields: CrmStageFieldKey[] = Array.isArray(raw?.fields)
    ? Array.from(new Set(raw.fields.filter((f: any) => VALID_STAGE_FIELDS.has(f)))) as CrmStageFieldKey[]
    : [];

  return {
    id,
    order: index + 1,
    title,
    shortTitle: String(raw?.shortTitle || title).trim().slice(0, 120),
    subtitle: String(raw?.subtitle || "").trim().slice(0, 250),
    phase,
    ...(surveyNumber ? { surveyNumber } : {}),
    requiresDelivery: Boolean(raw?.requiresDelivery),
    countsAsDelivery: Boolean(raw?.countsAsDelivery),
    actions,
    fields,
    isActive: true,
  };
};

// ---------- Express Routes ----------

export const mountCrmPipelineRoutes = (app: express.Application): void => {
  // Get live customizable pipeline phases & stages (+ counts & edit permission)
  app.get("/api/crm-pipeline/config", async (req, res) => {
    const session = requireAuth(req, res);
    if (!session) return;
    try {
      const db = getPool();
      const cfg = await loadPipelineConfig(db);
      const [rows] = await db.query<RowDataPacket[]>(
        "SELECT stage, COUNT(*) AS cnt FROM `crm_pipeline_records` GROUP BY stage"
      );
      const stageCounts: Record<string, number> = {};
      const phaseCounts: Record<string, number> = {};
      for (const p of cfg.phases) phaseCounts[p.id] = 0;
      for (const s of cfg.stages) stageCounts[s.id] = 0;
      for (const r of rows) {
        const cnt = Number(r.cnt || 0);
        const st = cfg.stageMap[String(r.stage)] || cfg.defaultStage;
        stageCounts[st.id] = (stageCounts[st.id] || 0) + cnt;
        phaseCounts[st.phase] = (phaseCounts[st.phase] || 0) + cnt;
      }

      res.json({
        phases: cfg.phases,
        stages: cfg.stages,
        stageCounts,
        phaseCounts,
        canEditConfig: isAdminSession(session),
      });
    } catch (err: any) {
      res.status(500).json({ error: String(err?.message || "خطا در دریافت تنظیمات مراحل CRM") });
    }
  });

  // Save custom pipeline phases & stages design (Admin only)
  app.put("/api/crm-pipeline/config", async (req, res) => {
    const session = requireAdmin(req, res);
    if (!session) return;
    try {
      const rawPhases = Array.isArray(req.body?.phases) ? req.body.phases : [];
      const rawStages = Array.isArray(req.body?.stages) ? req.body.stages : [];
      const migrationsRaw = req.body?.stageMigrations && typeof req.body.stageMigrations === "object"
        ? (req.body.stageMigrations as Record<string, string>)
        : {};

      const seenPhaseIds = new Set<string>();
      const phases = rawPhases
        .map((p: any, i: number) => sanitizePhaseInput(p, i, seenPhaseIds))
        .filter((p: CrmPhaseDef | null): p is CrmPhaseDef => Boolean(p));

      if (phases.length === 0) {
        return res.status(400).json({ error: "حداقل یک بخش (Phase) باید در پایپ‌لاین وجود داشته باشد." });
      }
      if (phases.length > 12) {
        return res.status(400).json({ error: "حداکثر ۱۲ بخش قابل تعریف است." });
      }

      const validPhaseIds = new Set<string>(phases.map((p: CrmPhaseDef) => p.id));
      const seenStageIds = new Set<string>();
      const stages = rawStages
        .map((s: any, i: number) => sanitizeStageInput(s, i, seenStageIds, validPhaseIds, phases[0].id))
        .filter((s: CrmStageDef | null): s is CrmStageDef => Boolean(s));

      if (stages.length === 0) {
        return res.status(400).json({ error: "حداقل یک مرحله (Stage) باید در پایپ‌لاین وجود داشته باشد." });
      }
      if (stages.length > 40) {
        return res.status(400).json({ error: "حداکثر ۴۰ مرحله قابل تعریف است." });
      }

      const db = getPool();
      await ensureCrmPipelineTables(db);
      const newStageMap = buildStageMap(stages);

      // Check if any removed stage still has customer records without migration target
      const [usedRows] = await db.query<RowDataPacket[]>(
        "SELECT stage, COUNT(*) AS cnt FROM `crm_pipeline_records` GROUP BY stage"
      );
      const blocked: Array<{ stageId: string; count: number }> = [];
      for (const r of usedRows) {
        const oldStageId = String(r.stage);
        const cnt = Number(r.cnt || 0);
        if (cnt > 0 && !newStageMap[oldStageId]) {
          const targetId = migrationsRaw[oldStageId];
          if (!targetId || !newStageMap[targetId]) {
            blocked.push({ stageId: oldStageId, count: cnt });
          }
        }
      }
      if (blocked.length > 0) {
        return res.status(409).json({
          error: "برخی مراحل حذف‌شده دارای مشتری هستند. لطفاً برای آن‌ها مرحله مقصد جهت انتقال مشتریان انتخاب کنید.",
          blockedStages: blocked,
        });
      }

      const conn = await db.getConnection();
      try {
        await conn.beginTransaction();

        // Replace phases cleanly
        await conn.query("DELETE FROM `crm_pipeline_phases`");
        for (let i = 0; i < phases.length; i++) {
          const p = phases[i];
          await conn.execute(
            `INSERT INTO \`crm_pipeline_phases\` (\`id\`, \`sort_order\`, \`title\`, \`subtitle\`, \`color\`)
             VALUES (?, ?, ?, ?, ?)`,
            [p.id, i + 1, p.title, p.subtitle, p.color]
          );
        }

        // Replace stages cleanly
        await conn.query("DELETE FROM `crm_pipeline_stages`");
        for (let i = 0; i < stages.length; i++) {
          const s = stages[i];
          await conn.execute(
            `INSERT INTO \`crm_pipeline_stages\`
             (\`id\`, \`phase_id\`, \`sort_order\`, \`title\`, \`short_title\`, \`subtitle\`, \`survey_number\`,
              \`requires_delivery\`, \`counts_as_delivery\`, \`actions_json\`, \`fields_json\`, \`is_active\`)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1)`,
            [
              s.id,
              s.phase,
              i + 1,
              s.title,
              s.shortTitle,
              s.subtitle,
              s.surveyNumber ?? null,
              s.requiresDelivery ? 1 : 0,
              s.countsAsDelivery ? 1 : 0,
              JSON.stringify(s.actions),
              JSON.stringify(s.fields),
            ]
          );
        }

        // Migrate any customers from removed stages
        for (const r of usedRows) {
          const oldStageId = String(r.stage);
          if (!newStageMap[oldStageId]) {
            const targetId = migrationsRaw[oldStageId];
            if (targetId && newStageMap[targetId]) {
              const targetPhase = newStageMap[targetId].phase;
              await conn.execute(
                "UPDATE `crm_pipeline_records` SET `stage` = ?, `phase` = ?, `stage_entered_at` = NOW(), `updated_by` = ? WHERE `stage` = ?",
                [targetId, targetPhase, session.username, oldStageId]
              );
            }
          }
        }

        // Keep existing records' phase in sync if a stage moved to another phase
        for (const s of stages) {
          await conn.execute(
            "UPDATE `crm_pipeline_records` SET `phase` = ? WHERE `stage` = ? AND `phase` <> ?",
            [s.phase, s.id, s.phase]
          );
        }

        await conn.commit();
      } catch (txErr) {
        await conn.rollback();
        throw txErr;
      } finally {
        conn.release();
      }

      invalidatePipelineConfigCache();
      const freshCfg = await loadPipelineConfig(db);
      res.json({
        success: true,
        phases: freshCfg.phases,
        stages: freshCfg.stages,
        canEditConfig: true,
      });
    } catch (err: any) {
      res.status(500).json({ error: String(err?.message || "خطا در ذخیره طراحی مراحل CRM") });
    }
  });

  // Reset pipeline design back to the standard 3-phase / 13-stage workflow (Admin only)
  app.post("/api/crm-pipeline/config/reset", async (req, res) => {
    const session = requireAdmin(req, res);
    if (!session) return;
    try {
      const db = getPool();
      await ensureCrmPipelineTables(db);
      const conn = await db.getConnection();
      try {
        await conn.beginTransaction();
        await conn.query("DELETE FROM `crm_pipeline_stages`");
        await conn.query("DELETE FROM `crm_pipeline_phases`");
        for (let i = 0; i < CRM_PIPELINE_PHASES.length; i++) {
          const p = CRM_PIPELINE_PHASES[i];
          await conn.execute(
            `INSERT INTO \`crm_pipeline_phases\` (\`id\`, \`sort_order\`, \`title\`, \`subtitle\`, \`color\`)
             VALUES (?, ?, ?, ?, ?)`,
            [p.id, i + 1, p.title, p.subtitle, p.color]
          );
        }
        for (let i = 0; i < CRM_PIPELINE_STAGES.length; i++) {
          const s = CRM_PIPELINE_STAGES[i];
          await conn.execute(
            `INSERT INTO \`crm_pipeline_stages\`
             (\`id\`, \`phase_id\`, \`sort_order\`, \`title\`, \`short_title\`, \`subtitle\`, \`survey_number\`,
              \`requires_delivery\`, \`counts_as_delivery\`, \`actions_json\`, \`fields_json\`, \`is_active\`)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1)`,
            [
              s.id,
              s.phase,
              i + 1,
              s.title,
              s.shortTitle,
              s.subtitle,
              s.surveyNumber ?? null,
              s.requiresDelivery ? 1 : 0,
              s.countsAsDelivery ? 1 : 0,
              JSON.stringify(s.actions),
              JSON.stringify(s.fields),
            ]
          );
        }

        // Move any orphaned custom-stage records to `new_lead`
        const defaultIds = CRM_PIPELINE_STAGES.map((s) => s.id);
        const placeholders = defaultIds.map(() => "?").join(",");
        await conn.execute(
          `UPDATE \`crm_pipeline_records\`
           SET \`stage\` = 'new_lead', \`phase\` = 'leads', \`updated_by\` = ?
           WHERE \`stage\` NOT IN (${placeholders})`,
          [session.username, ...defaultIds]
        );
        for (const s of CRM_PIPELINE_STAGES) {
          await conn.execute(
            "UPDATE `crm_pipeline_records` SET `phase` = ? WHERE `stage` = ? AND `phase` <> ?",
            [s.phase, s.id, s.phase]
          );
        }

        await conn.commit();
      } catch (txErr) {
        await conn.rollback();
        throw txErr;
      } finally {
        conn.release();
      }

      invalidatePipelineConfigCache();
      const freshCfg = await loadPipelineConfig(db);
      res.json({
        success: true,
        phases: freshCfg.phases,
        stages: freshCfg.stages,
        canEditConfig: true,
      });
    } catch (err: any) {
      res.status(500).json({ error: String(err?.message || "خطا در بازنشانی مراحل استاندارد CRM") });
    }
  });

  // Summary counts across all live phases, stages, and buyer/seller roles
  app.get("/api/crm-pipeline/summary", async (req, res) => {
    const session = requireAuth(req, res);
    if (!session) return;
    try {
      const db = getPool();
      const cfg = await loadPipelineConfig(db);
      const isAdmin = isAdminSession(session);
      const restrictToMine = !isAdmin || String(req.query.visibilityScope || "mine") !== "all";
      const visWhere = restrictToMine
        ? "WHERE (`has_successful_call` = 0 OR `assigned_to` = ?)"
        : "";
      const visParams = restrictToMine ? [session.username] : [];

      const [stageRows] = await db.query<RowDataPacket[]>(
        `SELECT stage, phase, customer_role, COUNT(*) AS cnt
         FROM \`crm_pipeline_records\`
         ${visWhere}
         GROUP BY stage, phase, customer_role`,
        visParams
      );
      const [allRows] = await db.query<RowDataPacket[]>(
        `SELECT stage, checklist_json FROM \`crm_pipeline_records\` ${visWhere}`,
        visParams
      );

      const stageCounts: Record<string, number> = {};
      const phaseCounts: Record<string, number> = {};
      const roleCounts: Record<string, number> = { buyer: 0, seller: 0, both: 0 };
      let total = 0;

      for (const p of cfg.phases) phaseCounts[p.id] = 0;
      for (const s of cfg.stages) stageCounts[s.id] = 0;
      for (const r of stageRows) {
        const cnt = Number(r.cnt || 0);
        const stDef = cfg.stageMap[String(r.stage)] || cfg.defaultStage;
        stageCounts[stDef.id] = (stageCounts[stDef.id] || 0) + cnt;
        phaseCounts[stDef.phase] = (phaseCounts[stDef.phase] || 0) + cnt;
        if (r.customer_role in roleCounts) roleCounts[r.customer_role] += cnt;
        total += cnt;
      }

      let pendingActionsCount = 0;
      for (const r of allRows) {
        const stDef = cfg.stageMap[String(r.stage)] || cfg.defaultStage;
        const checklist = safeJsonParse<Record<string, boolean>>(r.checklist_json, {});
        if (getMissingRequiredActions(stDef.id, checklist, cfg.stages).length > 0) {
          pendingActionsCount += 1;
        }
      }

      res.json({
        total,
        pendingActionsCount,
        phaseCounts,
        stageCounts,
        roleCounts,
        phases: cfg.phases,
        stages: cfg.stages,
        canEditConfig: isAdmin,
      });
    } catch (err: any) {
      res.status(500).json({ error: String(err?.message || "خطا در دریافت آمار پایپ‌لاین CRM") });
    }
  });

  // List customers in pipeline with phase/stage/role/search filtering
  app.get("/api/crm-pipeline/customers", async (req, res) => {
    const session = requireAuth(req, res);
    if (!session) return;
    try {
      const db = getPool();
      const cfg = await loadPipelineConfig(db);

      const where: string[] = [];
      const params: any[] = [];

      const restrictToMine = !isAdminSession(session) || String(req.query.visibilityScope || "mine") !== "all";
      if (restrictToMine) {
        where.push("(`has_successful_call` = 0 OR `assigned_to` = ?)");
        params.push(session.username);
      }

      const phase = String(req.query.phase || "").trim();
      if (phase && cfg.phaseMap[phase]) {
        where.push("`phase` = ?");
        params.push(phase);
      }

      const stage = String(req.query.stage || "").trim();
      if (stage && cfg.stageMap[stage]) {
        where.push("`stage` = ?");
        params.push(stage);
      }

      const role = String(req.query.role || "").trim();
      if (["buyer", "seller", "both"].includes(role)) {
        where.push("`customer_role` = ?");
        params.push(role);
      }

      const assignedTo = String(req.query.assignedTo || "").trim();
      if (assignedTo && assignedTo !== "all") {
        where.push("`assigned_to` = ?");
        params.push(assignedTo);
      }

      const search = String(req.query.search || "").trim();
      if (search) {
        const phoneSearch = canonicalizePhone10(search);
        const like = `%${search}%`;
        if (phoneSearch && phoneSearch.length >= 3) {
          where.push(
            "(`phone_norm` LIKE ? OR `phone_raw` LIKE ? OR `full_name` LIKE ? OR `car_model` LIKE ? OR `contract_number` LIKE ?)"
          );
          params.push(`%${phoneSearch}%`, like, like, like, like);
        } else {
          where.push(
            "(`full_name` LIKE ? OR `car_model` LIKE ? OR `contract_number` LIKE ? OR `chassis_number` LIKE ? OR `plate_number` LIKE ?)"
          );
          params.push(like, like, like, like, like);
        }
      }

      const limit = Math.min(200, Math.max(1, Number(req.query.limit) || 60));
      const offset = Math.max(0, Number(req.query.offset) || 0);
      const onlyMissing = req.query.onlyMissingActions === "true" || req.query.onlyMissingActions === "1";

      const whereSql = where.length ? `WHERE ${where.join(" AND ")}` : "";
      const [rows] = await db.query<RowDataPacket[]>(
        `SELECT * FROM \`crm_pipeline_records\` ${whereSql} ORDER BY \`updated_at\` DESC LIMIT ? OFFSET ?`,
        [...params, onlyMissing ? 500 : limit, onlyMissing ? 0 : offset]
      );
      const [countRows] = await db.query<RowDataPacket[]>(
        `SELECT COUNT(*) AS cnt FROM \`crm_pipeline_records\` ${whereSql}`,
        params
      );

      let customers = rows.map((r) => mapRowToPublic(r, cfg));
      if (onlyMissing) {
        customers = customers.filter((c) => !c.canAdvance).slice(0, limit);
      }

      res.json({
        total: Number(countRows[0]?.cnt || 0),
        limit,
        offset,
        customers,
      });
    } catch (err: any) {
      res.status(500).json({ error: String(err?.message || "خطا در دریافت لیست مشتریان پایپ‌لاین") });
    }
  });

  // Get single customer profile + immutable audit timeline + linked transcripts
  app.get("/api/crm-pipeline/customers/:phone", async (req, res) => {
    const session = requireAuth(req, res);
    if (!session) return;
    const phoneNorm = canonicalizePhone10(req.params.phone);
    if (!phoneNorm || phoneNorm.length < 7) {
      return res.status(400).json({ error: "شماره تماس نامعتبر است." });
    }
    try {
      const db = getPool();
      const cfg = await loadPipelineConfig(db);
      const [rows] = await db.execute<RowDataPacket[]>(
        "SELECT * FROM `crm_pipeline_records` WHERE `phone_norm` = ? LIMIT 1",
        [phoneNorm]
      );
      if (!rows[0]) return res.status(404).json({ error: "مشتری در پایپ‌لاین یافت نشد." });

      const [logs] = await db.execute<RowDataPacket[]>(
        "SELECT * FROM `crm_pipeline_logs` WHERE `phone_norm` = ? ORDER BY `id` DESC LIMIT 60",
        [phoneNorm]
      );

      let transcripts: any[] = [];
      try {
        const [trRows] = await db.execute<RowDataPacket[]>(
          "SELECT recording_id, setup_time, duration_sec, summary, tone_rating, purchase_intent_level, needs_follow_up, analyzed_at FROM `navatel_call_transcripts` WHERE `caller_normalized` = ? ORDER BY `setup_time` DESC LIMIT 10",
          [phoneNorm]
        );
        transcripts = trRows;
      } catch {
        // table optional
      }

      res.json({
        customer: mapRowToPublic(rows[0], cfg),
        logs,
        transcripts,
      });
    } catch (err: any) {
      res.status(500).json({ error: String(err?.message || "خطا در دریافت پرونده مشتری") });
    }
  });

  // Create or register a unique customer (1 phone = 1 customer)
  app.post("/api/crm-pipeline/customers", async (req, res) => {
    const session = requireAuth(req, res);
    if (!session) return;
    const rawPhone = String(req.body?.phone || req.body?.phoneRaw || "").trim();
    const phoneNorm = canonicalizePhone10(rawPhone);
    if (!phoneNorm || phoneNorm.length < 7) {
      return res.status(400).json({ error: "شماره تماس معتبر وارد کنید (حداقل ۷ رقم)." });
    }
    const role: CrmCustomerRole = ["buyer", "seller", "both"].includes(req.body?.customerRole)
      ? req.body.customerRole
      : "buyer";
    const fullName = String(req.body?.fullName || "").trim().slice(0, 190);
    const carModel = String(req.body?.carModel || "").trim().slice(0, 190) || null;
    const assignedTo = String(req.body?.assignedTo || session.username || "").trim().slice(0, 120) || null;
    const note = String(req.body?.note || "").trim().slice(0, 1000) || null;

    try {
      const db = getPool();
      const cfg = await loadPipelineConfig(db);
      const initialStage = (req.body?.initialStage && cfg.stageMap[String(req.body.initialStage)])
        ? cfg.stageMap[String(req.body.initialStage)]
        : cfg.defaultStage;

      const [exists] = await db.execute<RowDataPacket[]>(
        "SELECT phone_norm FROM `crm_pipeline_records` WHERE `phone_norm` = ? LIMIT 1",
        [phoneNorm]
      );
      if (exists[0]) {
        return res.status(409).json({
          error: "این شماره تماس قبلاً به‌عنوان یک مشتری در CRM ثبت شده است.",
          phoneNorm,
        });
      }

      const checklist: Record<string, boolean> = { role_defined: true };
      if (carModel) checklist.car_interest_recorded = true;
      if (note) checklist.initial_note = true;

      await db.execute(
        `INSERT INTO \`crm_pipeline_records\`
         (\`phone_norm\`, \`phone_raw\`, \`full_name\`, \`customer_role\`, \`role_explicit\`, \`phase\`, \`stage\`,
          \`assigned_to\`, \`car_model\`, \`checklist_json\`, \`last_note\`, \`updated_by\`)
         VALUES (?, ?, ?, ?, 1, ?, ?, ?, ?, ?, ?, ?)`,
        [
          phoneNorm,
          rawPhone || `0${phoneNorm}`,
          fullName,
          role,
          initialStage.phase,
          initialStage.id,
          assignedTo,
          carModel,
          JSON.stringify(checklist),
          note,
          session.username,
        ]
      );
      await addLog(db, {
        phoneNorm,
        actionType: "created",
        toStage: initialStage.id,
        note: note || `ایجاد پرونده جدید مشتری در مرحله «${initialStage.title}»`,
        payload: { role, carModel },
        session,
      });

      const [created] = await db.execute<RowDataPacket[]>(
        "SELECT * FROM `crm_pipeline_records` WHERE `phone_norm` = ? LIMIT 1",
        [phoneNorm]
      );
      res.status(201).json({ success: true, customer: mapRowToPublic(created[0], cfg) });
    } catch (err: any) {
      res.status(500).json({ error: String(err?.message || "خطا در ثبت مشتری جدید") });
    }
  });

  // Update customer stage fields, role, and mandatory checklist actions
  app.put("/api/crm-pipeline/customers/:phone", async (req, res) => {
    const session = requireAuth(req, res);
    if (!session) return;
    const phoneNorm = canonicalizePhone10(req.params.phone);
    if (!phoneNorm || phoneNorm.length < 7) {
      return res.status(400).json({ error: "شماره تماس نامعتبر است." });
    }
    try {
      const db = getPool();
      const cfg = await loadPipelineConfig(db);
      const [rows] = await db.execute<RowDataPacket[]>(
        "SELECT * FROM `crm_pipeline_records` WHERE `phone_norm` = ? LIMIT 1",
        [phoneNorm]
      );
      const current = rows[0];
      if (!current) return res.status(404).json({ error: "مشتری یافت نشد." });

      const role: CrmCustomerRole = ["buyer", "seller", "both"].includes(req.body?.customerRole)
        ? req.body.customerRole
        : current.customer_role;
      const roleExplicit = req.body?.customerRole !== undefined ? 1 : Number(current.role_explicit || 0);

      const fullName = req.body?.fullName !== undefined ? String(req.body.fullName).trim().slice(0, 190) : current.full_name;
      const assignedTo = req.body?.assignedTo !== undefined ? String(req.body.assignedTo).trim().slice(0, 120) || null : current.assigned_to;
      const carModel = req.body?.carModel !== undefined ? String(req.body.carModel).trim().slice(0, 190) || null : current.car_model;
      const budgetText = req.body?.budgetText !== undefined ? String(req.body.budgetText).trim().slice(0, 190) || null : current.budget_text;
      const contractNumber = req.body?.contractNumber !== undefined ? String(req.body.contractNumber).trim().slice(0, 120) || null : current.contract_number;
      const paidAmount = req.body?.paidAmount !== undefined ? String(req.body.paidAmount).trim().slice(0, 120) || null : current.paid_amount;
      const chassisNumber = req.body?.chassisNumber !== undefined ? String(req.body.chassisNumber).trim().slice(0, 120) || null : current.chassis_number;
      const plateNumber = req.body?.plateNumber !== undefined ? String(req.body.plateNumber).trim().slice(0, 64) || null : current.plate_number;
      const meetingAt = req.body?.meetingAt !== undefined ? String(req.body.meetingAt).trim().slice(0, 64) || null : current.meeting_at;
      const nextFollowupAt = req.body?.nextFollowupAt !== undefined ? String(req.body.nextFollowupAt).trim().slice(0, 64) || null : current.next_followup_at;
      const deliveryDate = req.body?.deliveryDate !== undefined ? String(req.body.deliveryDate).trim().slice(0, 64) || null : current.delivery_date;
      const lastNote = req.body?.lastNote !== undefined ? String(req.body.lastNote).trim().slice(0, 2000) || null : current.last_note;

      const existingChecklist = safeJsonParse<Record<string, boolean>>(current.checklist_json, {});
      const incomingChecklist = req.body?.checklist && typeof req.body.checklist === "object" ? req.body.checklist : {};
      const mergedChecklist: Record<string, boolean> = { ...existingChecklist };
      for (const [k, v] of Object.entries(incomingChecklist)) {
        if (typeof v === "boolean") mergedChecklist[k] = v;
      }

      if (roleExplicit) mergedChecklist.role_defined = true;
      if (carModel) mergedChecklist.car_interest_recorded = true;
      if (nextFollowupAt) mergedChecklist.next_followup_set = true;
      if (lastNote && req.body?.lastNote !== undefined && String(req.body.lastNote).trim()) {
        mergedChecklist.initial_note = true;
      }
      if (contractNumber) mergedChecklist.contract_signed = true;
      if (paidAmount) mergedChecklist.payment_verified = true;
      if (deliveryDate) mergedChecklist.delivery_date_recorded = true;

      const hasSuccessfulCall =
        Number(current.has_successful_call || 0) === 1 || mergedChecklist.successful_call_logged ? 1 : 0;

      await db.execute(
        `UPDATE \`crm_pipeline_records\`
         SET \`full_name\` = ?, \`customer_role\` = ?, \`role_explicit\` = ?, \`assigned_to\` = ?,
             \`car_model\` = ?, \`budget_text\` = ?, \`contract_number\` = ?, \`paid_amount\` = ?,
             \`chassis_number\` = ?, \`plate_number\` = ?, \`meeting_at\` = ?, \`next_followup_at\` = ?,
             \`delivery_date\` = ?, \`has_successful_call\` = ?, \`checklist_json\` = ?, \`last_note\` = ?,
             \`updated_by\` = ?
         WHERE \`phone_norm\` = ?`,
        [
          fullName,
          role,
          roleExplicit,
          assignedTo,
          carModel,
          budgetText,
          contractNumber,
          paidAmount,
          chassisNumber,
          plateNumber,
          meetingAt,
          nextFollowupAt,
          deliveryDate,
          hasSuccessfulCall,
          JSON.stringify(mergedChecklist),
          lastNote,
          session.username,
          phoneNorm,
        ]
      );

      await addLog(db, {
        phoneNorm,
        actionType: "updated",
        fromStage: String(current.stage),
        toStage: String(current.stage),
        note: req.body?.logNote ? String(req.body.logNote).slice(0, 500) : "به‌روزرسانی اطلاعات و اقدامات مرحله",
        session,
      });

      const [updated] = await db.execute<RowDataPacket[]>(
        "SELECT * FROM `crm_pipeline_records` WHERE `phone_norm` = ? LIMIT 1",
        [phoneNorm]
      );
      res.json({ success: true, customer: mapRowToPublic(updated[0], cfg) });
    } catch (err: any) {
      res.status(500).json({ error: String(err?.message || "خطا در به‌روزرسانی پرونده مشتری") });
    }
  });

  // Record Survey 1..N send/score and mark mandatory stage action complete
  app.post("/api/crm-pipeline/customers/:phone/survey-action", async (req, res) => {
    const session = requireAuth(req, res);
    if (!session) return;
    const phoneNorm = canonicalizePhone10(req.params.phone);
    const surveyNum = Number(req.body?.surveyNumber);
    if (!phoneNorm || !Number.isInteger(surveyNum) || surveyNum < 1 || surveyNum > 20) {
      return res.status(400).json({ error: "شماره تماس یا شماره نظرسنجی نامعتبر است." });
    }
    const kind: "sent" | "recorded" = req.body?.kind === "recorded" ? "recorded" : "sent";
    const key = String(surveyNum);

    try {
      const db = getPool();
      const cfg = await loadPipelineConfig(db);
      const [rows] = await db.execute<RowDataPacket[]>(
        "SELECT * FROM `crm_pipeline_records` WHERE `phone_norm` = ? LIMIT 1",
        [phoneNorm]
      );
      const current = rows[0];
      if (!current) return res.status(404).json({ error: "مشتری یافت نشد." });

      const currentStageDef = cfg.stageMap[String(current.stage)] || cfg.defaultStage;
      const surveyData = safeJsonParse<PipelineSurveyMap>(current.survey_data_json, {});
      const checklist = safeJsonParse<Record<string, boolean>>(current.checklist_json, {});
      const now = formatSqlNow();
      const entry = { ...(surveyData[key] || {}) };

      if (kind === "sent") {
        entry.sent = true;
        entry.sentAt = now;
        checklist[`survey_${surveyNum}_sent`] = true;
        // Also check any custom action bound to this surveyNumber + sent
        for (const a of currentStageDef.actions) {
          if (a.surveyNumber === surveyNum && a.surveyKind === "sent") {
            checklist[a.id] = true;
          }
        }
      } else {
        const score = Number(req.body?.score);
        if (!Number.isFinite(score) || score < 1 || score > 5) {
          return res.status(400).json({ error: "امتیاز نظرسنجی باید عددی بین ۱ تا ۵ باشد." });
        }
        entry.score = Math.round(score);
        entry.comment = String(req.body?.comment || "").trim().slice(0, 1000);
        entry.recordedAt = now;
        checklist[`survey_${surveyNum}_recorded`] = true;
        for (const a of currentStageDef.actions) {
          if (a.surveyNumber === surveyNum && a.surveyKind === "recorded") {
            checklist[a.id] = true;
          }
        }
      }
      surveyData[key] = entry;

      await db.execute(
        "UPDATE `crm_pipeline_records` SET `survey_data_json` = ?, `checklist_json` = ?, `updated_by` = ? WHERE `phone_norm` = ?",
        [JSON.stringify(surveyData), JSON.stringify(checklist), session.username, phoneNorm]
      );

      await addLog(db, {
        phoneNorm,
        actionType: kind === "sent" ? `survey_${surveyNum}_sent` : `survey_${surveyNum}_recorded`,
        fromStage: String(current.stage),
        toStage: String(current.stage),
        note:
          kind === "sent"
            ? `ارسال نظرسنجی ${surveyNum}`
            : `ثبت امتیاز ${entry.score} برای نظرسنجی ${surveyNum}${entry.comment ? ` - ${entry.comment}` : ""}`,
        payload: entry,
        session,
      });

      const [updated] = await db.execute<RowDataPacket[]>(
        "SELECT * FROM `crm_pipeline_records` WHERE `phone_norm` = ? LIMIT 1",
        [phoneNorm]
      );
      res.json({ success: true, customer: mapRowToPublic(updated[0], cfg) });
    } catch (err: any) {
      res.status(500).json({ error: String(err?.message || "خطا در ثبت نظرسنجی") });
    }
  });

  // Strict Stage-Gate transition endpoint (uses dynamic stages & delivery rule flags)
  app.post("/api/crm-pipeline/customers/:phone/transition", async (req, res) => {
    const session = requireAuth(req, res);
    if (!session) return;
    const phoneNorm = canonicalizePhone10(req.params.phone);
    if (!phoneNorm) return res.status(400).json({ error: "شماره تماس نامعتبر است." });

    try {
      const db = getPool();
      const cfg = await loadPipelineConfig(db);
      const [rows] = await db.execute<RowDataPacket[]>(
        "SELECT * FROM `crm_pipeline_records` WHERE `phone_norm` = ? LIMIT 1",
        [phoneNorm]
      );
      const current = rows[0];
      if (!current) return res.status(404).json({ error: "مشتری یافت نشد." });

      const fromDef = cfg.stageMap[String(current.stage)] || cfg.defaultStage;
      const requestedStage = req.body?.targetStage;
      const targetDef = requestedStage
        ? cfg.stageMap[String(requestedStage)] || null
        : getNextPipelineStage(fromDef.id, cfg.stages);

      if (!targetDef) {
        return res.status(400).json({ error: "مرحله مقصد نامعتبر است یا مشتری در آخرین مرحله قرار دارد." });
      }
      if (targetDef.id === fromDef.id) {
        return res.json({ success: true, customer: mapRowToPublic(current, cfg) });
      }

      const fromOrder = fromDef.order;
      const toOrder = targetDef.order;
      const note = String(req.body?.note || "").trim().slice(0, 1000);
      const adminOverride = Boolean(req.body?.adminOverride) && isAdminSession(session);
      const checklist = safeJsonParse<Record<string, boolean>>(current.checklist_json, {});

      if (toOrder > fromOrder) {
        const missing = getMissingRequiredActions(fromDef.id, checklist, cfg.stages);
        if (missing.length > 0 && !adminOverride) {
          return res.status(409).json({
            error: "برای انتقال به مرحله بعدی، باید تمامی اقدامات الزامی مرحله فعلی تکمیل شوند.",
            missingActions: missing.map((m) => ({ id: m.id, label: m.label })),
          });
        }
        if (missing.length > 0 && adminOverride && !note) {
          return res.status(400).json({
            error: "برای عبور مدیریتی با اقدامات ناقص، ثبت دلیل در فیلد یادداشت الزامی است.",
          });
        }
      } else if (!note) {
        return res.status(400).json({
          error: "برای بازگشت به مرحله قبلی، ثبت دلیل الزامی است.",
        });
      }

      // Dynamic delivery-count rule driven by stage flags
      let deliveriesCount = Number(current.successful_deliveries_count || 0);
      if (fromDef.countsAsDelivery && toOrder >= fromOrder) {
        deliveriesCount = Math.max(deliveriesCount, 1);
      }
      if (targetDef.countsAsDelivery) {
        deliveriesCount = Math.max(deliveriesCount, 1);
      }
      if (targetDef.requiresDelivery && deliveriesCount < 1 && !adminOverride) {
        return res.status(409).json({
          error: `ورود به مرحله «${targetDef.title}» نیازمند حداقل یک خرید و تحویل موفق است.`,
        });
      }

      await db.execute(
        `UPDATE \`crm_pipeline_records\`
         SET \`stage\` = ?, \`phase\` = ?, \`successful_deliveries_count\` = ?,
             \`stage_entered_at\` = NOW(), \`last_note\` = COALESCE(NULLIF(?, ''), \`last_note\`),
             \`updated_by\` = ?
         WHERE \`phone_norm\` = ?`,
        [targetDef.id, targetDef.phase, deliveriesCount, note, session.username, phoneNorm]
      );

      await addLog(db, {
        phoneNorm,
        actionType: adminOverride ? "stage_override" : toOrder > fromOrder ? "stage_advance" : "stage_back",
        fromStage: fromDef.id,
        toStage: targetDef.id,
        note: note || `انتقال از «${fromDef.title}» به «${targetDef.title}»`,
        session,
      });

      const [updated] = await db.execute<RowDataPacket[]>(
        "SELECT * FROM `crm_pipeline_records` WHERE `phone_norm` = ? LIMIT 1",
        [phoneNorm]
      );
      res.json({ success: true, customer: mapRowToPublic(updated[0], cfg) });
    } catch (err: any) {
      res.status(500).json({ error: String(err?.message || "خطا در تغییر مرحله مشتری") });
    }
  });

  // Hydrate/Sync unique customers from contacts + answered calls from crm_call_logs
  app.post("/api/crm-pipeline/sync-from-crm", async (req, res) => {
    const session = requireAuth(req, res);
    if (!session) return;
    try {
      const db = getPool();
      const result = await syncFromContactsAndCalls(db, session, {
        autoPromoteAnswered: req.body?.autoPromoteAnswered !== false,
        maxContacts: req.body?.maxContacts,
      });
      res.json({ success: true, ...result });
    } catch (err: any) {
      res.status(500).json({ error: String(err?.message || "خطا در همگام‌سازی سرنخ‌ها و تماس‌ها") });
    }
  });
};
