import Dexie, { type Table } from 'dexie';
import type {
    ActivityLogEntry,
    ActivityProject,
    ActivityTask,
    AdCampaign,
    Car,
    CarOrder,
    CarSaleCondition,
    CrmCallLog,
    CrmMeeting,
    CustomerJournal,
    LeadMessage,
    OrgChartNode,
    StaffUser,
    TelephonyCallLog,
    User,
} from '../types';
import type { Reference } from './api';
import type { UploadedIdentityDocument } from '../types/uploads';

export interface CachedReportsCrmSnapshot {
    key: string; // 'crm_bundle'
    users: User[];
    cars: Car[];
    conditions: CarSaleCondition[];
    orders: CarOrder[];
    callLogs: CrmCallLog[];
    meetings: CrmMeeting[];
    staffUsers: StaffUser[];
    customerJournals: CustomerJournal[];
    campaigns: AdCampaign[];
    updatedAtMs: number;
    staticSyncedAtMs: number;
    fullUsersSyncedAtMs: number;
}

export interface CachedCrmWorkspaceSnapshot {
    key: string; // 'crm_main'
    users: User[];
    cars: Car[];
    conditions: CarSaleCondition[];
    references: Reference[];
    staffUsers: StaffUser[];
    callLogs: CrmCallLog[];
    customerJournals: CustomerJournal[];
    crmMeetings: CrmMeeting[];
    cachedItemsLimit: number | 'all';
    hasAllUsers: boolean;
    updatedAtMs: number;
    staticSyncedAtMs: number;
    auxSyncedAtMs: number;
}

export interface CachedVoipPhoneEntry {
    phone10: string;
    rawPhone: string;
    logs: TelephonyCallLog[];
    latestCallMs: number;
    updatedAtMs: number;
}

export interface CachedOfflineApiEntry {
    key: string; // normalized URL or logical key (e.g. '__staff_users__')
    data: unknown;
    updatedAtMs: number;
}

const db = new Dexie('AutoLeadDB') as Dexie & {
    conditions: Table<CarSaleCondition, number>;
    users: Table<User, number>;
    leadMessages: Table<LeadMessage, number>;
    identityUploads: Table<UploadedIdentityDocument, string>;
    reportSnapshots: Table<CachedReportsCrmSnapshot, string>;
    crmSnapshots: Table<CachedCrmWorkspaceSnapshot, string>;
    voipPhoneLogs: Table<CachedVoipPhoneEntry, string>;
    orgNodes: Table<OrgChartNode, string>;
    activityProjects: Table<ActivityProject, string>;
    activityTasks: Table<ActivityTask, string>;
    activityLogs: Table<ActivityLogEntry, string>;
    offlineApiCache: Table<CachedOfflineApiEntry, string>;
};

db.version(1).stores({
    conditions: '++id, status, car_model, sale_type',
    users: '++id, FullName, Number, CarModel, RegisterTime',
    leadMessages: '++id, number, createdAt',
});

db.version(2).stores({
    conditions: '++id, status, car_model, sale_type',
    users: '++id, FullName, Number, CarModel, RegisterTime',
    leadMessages: '++id, number, createdAt',
    identityUploads: 'id, scopeKey, scopeType, scopeId, nationalCode, category, syncStatus, createdAt',
});

db.version(3).stores({
    conditions: '++id, status, car_model, sale_type',
    users: '++id, FullName, Number, CarModel, RegisterTime',
    leadMessages: '++id, number, createdAt',
    identityUploads: 'id, scopeKey, scopeType, scopeId, nationalCode, category, syncStatus, createdAt',
    reportSnapshots: 'key, updatedAtMs',
    voipPhoneLogs: 'phone10, updatedAtMs, latestCallMs',
});

db.version(4).stores({
    conditions: '++id, status, car_model, sale_type',
    users: '++id, FullName, Number, CarModel, RegisterTime',
    leadMessages: '++id, number, createdAt',
    identityUploads: 'id, scopeKey, scopeType, scopeId, nationalCode, category, syncStatus, createdAt',
    reportSnapshots: 'key, updatedAtMs',
    crmSnapshots: 'key, updatedAtMs',
    voipPhoneLogs: 'phone10, updatedAtMs, latestCallMs',
});

db.version(5).stores({
    conditions: '++id, status, car_model, sale_type',
    users: '++id, FullName, Number, CarModel, RegisterTime',
    leadMessages: '++id, number, createdAt',
    identityUploads: 'id, scopeKey, scopeType, scopeId, nationalCode, category, syncStatus, createdAt',
    reportSnapshots: 'key, updatedAtMs',
    crmSnapshots: 'key, updatedAtMs',
    voipPhoneLogs: 'phone10, updatedAtMs, latestCallMs',
    orgNodes: 'id, parentId, department, username, staffUserId, level',
    activityProjects: 'id, code, department, status',
    activityTasks: 'id, code, projectId, department, assigneeUsername, status, assignedDateJalali',
    activityLogs: 'id, taskId, projectId, department, username, dateJalali, approvalStatus',
});

db.version(6).stores({
    conditions: '++id, status, car_model, sale_type',
    users: '++id, FullName, Number, CarModel, RegisterTime',
    leadMessages: '++id, number, createdAt',
    identityUploads: 'id, scopeKey, scopeType, scopeId, nationalCode, category, syncStatus, createdAt',
    reportSnapshots: 'key, updatedAtMs',
    crmSnapshots: 'key, updatedAtMs',
    voipPhoneLogs: 'phone10, updatedAtMs, latestCallMs',
    orgNodes: 'id, parentId, department, username, staffUserId, level',
    activityProjects: 'id, code, department, status',
    activityTasks: 'id, code, projectId, department, assigneeUsername, status, assignedDateJalali',
    activityLogs: 'id, taskId, projectId, department, username, dateJalali, approvalStatus',
    offlineApiCache: 'key, updatedAtMs',
});

export { db };