export interface NavatelLightAccount {
  id: number;
  label: string;
  username: string;
  didNumber: string;
  enabled: boolean;
}

export interface SttStatus {
  geminiConfigured: boolean;
  customConfigured: boolean;
  customBaseUrl: string;
  customModel: string;
  customUrlValid: boolean;
  tinyasrLocalSupported: boolean;
}

export interface CallAnalysisResult {
  recordingId?: string;
  summary: string;
  agentName: string;
  customerName: string;
  locationsMentioned: string[];
  hasAfterSalesMention: boolean;
  afterSalesDetails: string;
  isAwaitingDelivery: boolean;
  deliveryStatusDetails: string;
  customerRequest: string;
  vehiclesDiscussed: string[];
  responseTone: string;
  toneRating: "positive" | "neutral" | "mixed" | "negative";
  needsFollowUp: boolean;
  followUpReason: string;
  hasPurchaseIntent: boolean;
  purchaseIntentLevel: "high" | "medium" | "low" | "none";
  purchaseIntentNote: string;
  followUpSms: string;
  surveyTopic: string;
  tags: string[];
  model?: string;
  outputLanguage?: "fa" | "en";
  analyzedAt?: string;
}

export interface NavatelRecording {
  recordingId: string;
  recPath: string;
  accountId: number;
  xCid: string;
  caller: string;
  callerNormalized: string;
  destination: string;
  didNumber: string;
  queueName: string;
  callType: string;
  setupTime: string;
  durationSec: number;
  waitingTime: number;
  transcript: string | null;
  transcriptProvider: string | null;
  transcriptModel: string | null;
  languageHint: string | null;
  transcribedAt: string | null;
  analysis: CallAnalysisResult | null;
  analysisModel: string | null;
  analyzedAt: string | null;
}

export interface NavatelRecordingsResponse {
  account: NavatelLightAccount;
  accounts: NavatelLightAccount[];
  totalCnt: number;
  fromDate: string;
  toDate: string;
  offset: number;
  limit: number;
  recordings: NavatelRecording[];
}

const getAuthToken = (): string =>
  localStorage.getItem("authToken") ||
  sessionStorage.getItem("authToken") ||
  localStorage.getItem("token") ||
  sessionStorage.getItem("token") ||
  "";

const getHeaders = (json = true): Record<string, string> => {
  const token = getAuthToken();
  const h: Record<string, string> = {};
  if (json) h["Content-Type"] = "application/json";
  h["Accept"] = "application/json";
  if (token) h["Authorization"] = `Bearer ${token}`;
  return h;
};

const parseJsonOrThrow = async <T>(res: Response): Promise<T> => {
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data?.error || data?.message || `خطای سرور (کد ${res.status})`);
  }
  return data as T;
};

export const fetchSttStatus = async (): Promise<SttStatus> => {
  const res = await fetch("/api/navatel/stt-status", { headers: getHeaders(false) });
  return parseJsonOrThrow<SttStatus>(res);
};

export const fetchNavatelRecordings = async (params: {
  accountId?: number | null;
  fromDate?: string;
  toDate?: string;
  offset?: number;
  limit?: number;
  caller?: string;
  destination?: string;
}): Promise<NavatelRecordingsResponse> => {
  const qs = new URLSearchParams();
  if (params.accountId) qs.set("accountId", String(params.accountId));
  if (params.fromDate) qs.set("fromDate", params.fromDate);
  if (params.toDate) qs.set("toDate", params.toDate);
  if (params.offset !== undefined) qs.set("offset", String(params.offset));
  if (params.limit !== undefined) qs.set("limit", String(params.limit));
  if (params.caller) qs.set("caller", params.caller);
  if (params.destination) qs.set("destination", params.destination);

  const res = await fetch(`/api/navatel/recordings?${qs.toString()}`, {
    headers: getHeaders(false),
  });
  return parseJsonOrThrow<NavatelRecordingsResponse>(res);
};

export const fetchRecordingAudioBlob = async (
  recordingId: string,
  accountId?: number | null
): Promise<Blob> => {
  const qs = new URLSearchParams();
  if (accountId) qs.set("accountId", String(accountId));
  const suffix = qs.toString() ? `?${qs.toString()}` : "";
  const token = getAuthToken();
  const res = await fetch(
    `/api/navatel/recordings/${encodeURIComponent(recordingId)}/audio${suffix}`,
    {
      headers: token ? { Authorization: `Bearer ${token}` } : {},
    }
  );
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err?.error || `خطا در دانلود فایل صوتی (کد ${res.status})`);
  }
  return res.blob();
};

export const saveTranscriptToDb = async (payload: {
  recordingId: string;
  accountId?: number | null;
  caller?: string;
  destination?: string;
  didNumber?: string;
  queueName?: string;
  callType?: string;
  setupTime?: string;
  durationSec?: number;
  transcript: string;
  provider: string;
  model: string;
  languageHint: "auto" | "fa" | "en";
}): Promise<{
  recordingId: string;
  transcript: string;
  provider: string;
  model: string;
  languageHint: string;
  generatedAt: string;
}> => {
  const res = await fetch(
    `/api/navatel/recordings/${encodeURIComponent(payload.recordingId)}/transcript`,
    {
      method: "POST",
      headers: getHeaders(true),
      body: JSON.stringify(payload),
    }
  );
  return parseJsonOrThrow(res);
};

export const transcribeRecordingServerSide = async (payload: {
  recordingId: string;
  accountId?: number | null;
  caller?: string;
  destination?: string;
  didNumber?: string;
  queueName?: string;
  callType?: string;
  setupTime?: string;
  durationSec?: number;
  provider: "gemini" | "custom";
  languageHint: "auto" | "fa" | "en";
}): Promise<{
  recordingId: string;
  transcript: string;
  model: string;
  provider: string;
  bytes: number;
  languageHint: string;
  generatedAt: string;
}> => {
  const res = await fetch("/api/navatel/transcribe", {
    method: "POST",
    headers: getHeaders(true),
    body: JSON.stringify(payload),
  });
  return parseJsonOrThrow(res);
};

export const analyzeRecordingTranscript = async (payload: {
  recordingId: string;
  accountId?: number | null;
  caller?: string;
  destination?: string;
  didNumber?: string;
  queueName?: string;
  callType?: string;
  setupTime?: string;
  durationSec?: number;
  transcript: string;
  language: "fa" | "en";
}): Promise<CallAnalysisResult> => {
  const res = await fetch("/api/navatel/analyze-call", {
    method: "POST",
    headers: getHeaders(true),
    body: JSON.stringify(payload),
  });
  return parseJsonOrThrow<CallAnalysisResult>(res);
};
