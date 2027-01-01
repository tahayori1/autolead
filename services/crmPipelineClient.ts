import type {
  CrmCustomerRole,
  CrmPhaseDef,
  CrmPipelinePhaseId,
  CrmPipelineStageId,
  CrmStageDef,
} from "../utils/crmPipelineConfig";

export interface PipelineSurveyEntry {
  sent?: boolean;
  sentAt?: string;
  score?: number;
  comment?: string;
  recordedAt?: string;
}

export interface PipelineCustomer {
  phoneNorm: string;
  contactId: number | null;
  phoneRaw: string;
  fullName: string;
  customerRole: CrmCustomerRole;
  roleExplicit: boolean;
  phase: CrmPipelinePhaseId;
  stage: CrmPipelineStageId;
  assignedTo: string;
  carModel: string;
  budgetText: string;
  contractNumber: string;
  paidAmount: string;
  chassisNumber: string;
  plateNumber: string;
  meetingAt: string;
  nextFollowupAt: string;
  deliveryDate: string;
  successfulDeliveriesCount: number;
  hasSuccessfulCall: boolean;
  totalCalls: number;
  answeredCalls: number;
  lastCallAt: string;
  checklist: Record<string, boolean>;
  surveyData: Record<string, PipelineSurveyEntry>;
  lastNote: string;
  stageEnteredAt: string;
  updatedBy: string;
  createdAt: string;
  updatedAt: string;
  requiredActionsCount: number;
  completedActionsCount: number;
  missingActionIds: string[];
  canAdvance: boolean;
}

export interface PipelineLogItem {
  id: number;
  phone_norm: string;
  action_type: string;
  from_stage: string | null;
  to_stage: string | null;
  note: string | null;
  payload_json: string | null;
  actor_username: string | null;
  actor_name: string | null;
  created_at: string;
}

export interface PipelineTranscriptSummary {
  recording_id: string;
  setup_time: string | null;
  duration_sec: number | null;
  summary: string | null;
  tone_rating: string | null;
  purchase_intent_level: string | null;
  needs_follow_up: number | null;
  analyzed_at: string | null;
}

export interface PipelineSummaryResponse {
  total: number;
  pendingActionsCount: number;
  phaseCounts: Record<string, number>;
  stageCounts: Record<string, number>;
  roleCounts: Record<CrmCustomerRole, number>;
  phases: CrmPhaseDef[];
  stages: CrmStageDef[];
  canEditConfig: boolean;
}

export interface PipelineConfigResponse {
  phases: CrmPhaseDef[];
  stages: CrmStageDef[];
  stageCounts?: Record<string, number>;
  phaseCounts?: Record<string, number>;
  canEditConfig: boolean;
}

const getAuthHeaders = (): HeadersInit => {
  const token =
    typeof window !== "undefined"
      ? localStorage.getItem("authToken") || sessionStorage.getItem("authToken") || ""
      : "";
  return {
    "Content-Type": "application/json",
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
  };
};

const apiFetch = async <T>(url: string, init?: RequestInit): Promise<T> => {
  const res = await fetch(url, {
    ...init,
    headers: {
      ...getAuthHeaders(),
      ...(init?.headers || {}),
    },
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err: any = new Error(data?.error || `خطا در ارتباط با سرور (${res.status})`);
    err.status = res.status;
    err.data = data;
    throw err;
  }
  return data as T;
};

export const fetchPipelineConfig = () =>
  apiFetch<PipelineConfigResponse>("/api/crm-pipeline/config");

export const savePipelineConfig = (payload: {
  phases: CrmPhaseDef[];
  stages: CrmStageDef[];
  stageMigrations?: Record<string, string>;
}) =>
  apiFetch<{ success: boolean; phases: CrmPhaseDef[]; stages: CrmStageDef[]; canEditConfig: boolean }>(
    "/api/crm-pipeline/config",
    { method: "PUT", body: JSON.stringify(payload) }
  );

export const resetPipelineConfig = () =>
  apiFetch<{ success: boolean; phases: CrmPhaseDef[]; stages: CrmStageDef[]; canEditConfig: boolean }>(
    "/api/crm-pipeline/config/reset",
    { method: "POST" }
  );

export const fetchPipelineSummary = (visibilityScope: "mine" | "all" = "mine") =>
  apiFetch<PipelineSummaryResponse>(`/api/crm-pipeline/summary?visibilityScope=${encodeURIComponent(visibilityScope)}`);

export const fetchPipelineCustomers = (params: {
  phase?: string;
  stage?: string;
  role?: string;
  assignedTo?: string;
  search?: string;
  onlyMissingActions?: boolean;
  visibilityScope?: "mine" | "all";
  limit?: number;
  offset?: number;
}) => {
  const qs = new URLSearchParams();
  if (params.phase && params.phase !== "all") qs.set("phase", params.phase);
  if (params.stage && params.stage !== "all") qs.set("stage", params.stage);
  if (params.role && params.role !== "all") qs.set("role", params.role);
  if (params.assignedTo && params.assignedTo !== "all") qs.set("assignedTo", params.assignedTo);
  if (params.search?.trim()) qs.set("search", params.search.trim());
  if (params.onlyMissingActions) qs.set("onlyMissingActions", "1");
  if (params.visibilityScope) qs.set("visibilityScope", params.visibilityScope);
  if (params.limit) qs.set("limit", String(params.limit));
  if (params.offset) qs.set("offset", String(params.offset));
  return apiFetch<{ total: number; limit: number; offset: number; customers: PipelineCustomer[] }>(
    `/api/crm-pipeline/customers?${qs.toString()}`
  );
};

export const fetchPipelineCustomerDetail = (phone: string) =>
  apiFetch<{
    customer: PipelineCustomer;
    logs: PipelineLogItem[];
    transcripts: PipelineTranscriptSummary[];
  }>(`/api/crm-pipeline/customers/${encodeURIComponent(phone)}`);

export const createPipelineCustomer = (payload: {
  phone: string;
  fullName?: string;
  customerRole: CrmCustomerRole;
  carModel?: string;
  assignedTo?: string;
  initialStage?: string;
  note?: string;
}) =>
  apiFetch<{ success: boolean; customer: PipelineCustomer }>("/api/crm-pipeline/customers", {
    method: "POST",
    body: JSON.stringify(payload),
  });

export const updatePipelineCustomer = (
  phone: string,
  payload: Partial<{
    fullName: string;
    customerRole: CrmCustomerRole;
    assignedTo: string;
    carModel: string;
    budgetText: string;
    contractNumber: string;
    paidAmount: string;
    chassisNumber: string;
    plateNumber: string;
    meetingAt: string;
    nextFollowupAt: string;
    deliveryDate: string;
    lastNote: string;
    checklist: Record<string, boolean>;
    logNote: string;
  }>
) =>
  apiFetch<{ success: boolean; customer: PipelineCustomer }>(
    `/api/crm-pipeline/customers/${encodeURIComponent(phone)}`,
    { method: "PUT", body: JSON.stringify(payload) }
  );

export const recordPipelineSurveyAction = (
  phone: string,
  payload: {
    surveyNumber: number;
    kind: "sent" | "recorded";
    score?: number;
    comment?: string;
  }
) =>
  apiFetch<{ success: boolean; customer: PipelineCustomer }>(
    `/api/crm-pipeline/customers/${encodeURIComponent(phone)}/survey-action`,
    { method: "POST", body: JSON.stringify(payload) }
  );

export const transitionPipelineCustomer = (
  phone: string,
  payload: {
    targetStage?: string;
    note?: string;
    adminOverride?: boolean;
  }
) =>
  apiFetch<{ success: boolean; customer: PipelineCustomer }>(
    `/api/crm-pipeline/customers/${encodeURIComponent(phone)}/transition`,
    { method: "POST", body: JSON.stringify(payload) }
  );

export const syncPipelineFromCrm = (opts?: { autoPromoteAnswered?: boolean; maxContacts?: number }) =>
  apiFetch<{
    success: boolean;
    importedContacts: number;
    updatedCalls: number;
    promotedToFollowUp: number;
    uniqueCallPhonesFound: number;
  }>("/api/crm-pipeline/sync-from-crm", {
    method: "POST",
    body: JSON.stringify(opts || {}),
  });
