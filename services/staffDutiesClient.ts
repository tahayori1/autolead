export type DutyCategory =
  | "etiquette"
  | "phone"
  | "reception"
  | "appearance"
  | "team"
  | "sales"
  | "general";

export type DutyPriority = "normal" | "important" | "critical";
export type ScheduleType = "daily" | "weekly" | "interval_days" | "once";
export type DispatchChannel = "in_app" | "bale" | "sms";

export interface StaffTargetInfo {
  username: string;
  fullName: string;
  mobile: string;
}

export interface StaffDutyItem {
  id: number;
  title: string;
  description: string;
  category: DutyCategory;
  priority: DutyPriority;
  targetMode: "all" | "selected";
  targetUsernames: string[];
  isActive: boolean;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
  acknowledgedToday?: boolean;
  acknowledgedAt?: string | null;
  ackedTodayCount?: number;
}

export interface StaffDutySchedule {
  id: number;
  title: string;
  dutyIds: number[];
  customIntro: string;
  scheduleType: ScheduleType;
  sendTime: string;
  weekdays: number[];
  intervalDays: number;
  onceDate: string;
  targetMode: "all" | "selected";
  targetUsernames: string[];
  channels: DispatchChannel[];
  isActive: boolean;
  lastRunAt: string | null;
  lastRunDateKey: string | null;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
}

export interface StaffDutyLog {
  id: number;
  schedule_id: number | null;
  duty_id: number | null;
  recipient_username: string;
  recipient_name: string;
  recipient_phone: string;
  channel: string;
  title: string;
  message_text: string;
  status: string;
  error_message: string | null;
  trigger_type: string;
  sent_at: string;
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
    throw new Error(data?.error || `خطا در ارتباط با سرور (${res.status})`);
  }
  return data as T;
};

export const fetchMyTodayDuties = () =>
  apiFetch<{
    dateKey: string;
    canManage: boolean;
    duties: StaffDutyItem[];
    recentReminders: Array<{
      id: number;
      title: string;
      message_text: string;
      channel: string;
      sent_at: string;
    }>;
  }>("/api/staff-duties/my-today");

export const acknowledgeDutyToday = (dutyId: number) =>
  apiFetch<{ success: boolean; dutyId: number; ackDate: string }>(
    `/api/staff-duties/duties/${dutyId}/ack`,
    { method: "POST" }
  );

export const fetchStaffDutiesOverview = () =>
  apiFetch<{
    dateKey: string;
    serverTimeTehran: string;
    duties: StaffDutyItem[];
    schedules: StaffDutySchedule[];
    logs: StaffDutyLog[];
    staff: StaffTargetInfo[];
  }>("/api/staff-duties/overview");

export const createStaffDuty = (payload: {
  title: string;
  description: string;
  category: DutyCategory;
  priority: DutyPriority;
  targetMode: "all" | "selected";
  targetUsernames: string[];
  isActive?: boolean;
}) =>
  apiFetch<{ success: boolean; duty: StaffDutyItem }>("/api/staff-duties/duties", {
    method: "POST",
    body: JSON.stringify(payload),
  });

export const updateStaffDuty = (
  id: number,
  payload: Partial<{
    title: string;
    description: string;
    category: DutyCategory;
    priority: DutyPriority;
    targetMode: "all" | "selected";
    targetUsernames: string[];
    isActive: boolean;
  }>
) =>
  apiFetch<{ success: boolean; duty: StaffDutyItem }>(`/api/staff-duties/duties/${id}`, {
    method: "PUT",
    body: JSON.stringify(payload),
  });

export const deleteStaffDuty = (id: number) =>
  apiFetch<{ success: boolean }>(`/api/staff-duties/duties/${id}`, { method: "DELETE" });

export const sendStaffDutyNow = (
  id: number,
  payload: { channels: DispatchChannel[]; intro?: string }
) =>
  apiFetch<{ success: boolean; sentCount: number; failedCount: number; recipientCount: number }>(
    `/api/staff-duties/duties/${id}/send-now`,
    { method: "POST", body: JSON.stringify(payload) }
  );

export const createDutySchedule = (payload: {
  title: string;
  dutyIds: number[];
  customIntro: string;
  scheduleType: ScheduleType;
  sendTime: string;
  weekdays: number[];
  intervalDays: number;
  onceDate: string;
  targetMode: "all" | "selected";
  targetUsernames: string[];
  channels: DispatchChannel[];
  isActive?: boolean;
}) =>
  apiFetch<{ success: boolean; schedule: StaffDutySchedule }>("/api/staff-duties/schedules", {
    method: "POST",
    body: JSON.stringify(payload),
  });

export const updateDutySchedule = (
  id: number,
  payload: Partial<{
    title: string;
    dutyIds: number[];
    customIntro: string;
    scheduleType: ScheduleType;
    sendTime: string;
    weekdays: number[];
    intervalDays: number;
    onceDate: string;
    targetMode: "all" | "selected";
    targetUsernames: string[];
    channels: DispatchChannel[];
    isActive: boolean;
  }>
) =>
  apiFetch<{ success: boolean; schedule: StaffDutySchedule }>(`/api/staff-duties/schedules/${id}`, {
    method: "PUT",
    body: JSON.stringify(payload),
  });

export const deleteDutySchedule = (id: number) =>
  apiFetch<{ success: boolean }>(`/api/staff-duties/schedules/${id}`, { method: "DELETE" });

export const runDutyScheduleNow = (id: number) =>
  apiFetch<{ success: boolean; sentCount: number; failedCount: number; recipientCount: number }>(
    `/api/staff-duties/schedules/${id}/run-now`,
    { method: "POST" }
  );
