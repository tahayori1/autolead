import Dexie, { type Table } from 'dexie';
import type {
    AdCampaign,
    Car,
    CarOrder,
    CarSaleCondition,
    CrmCallLog,
    CrmMeeting,
    CustomerJournal,
    LeadMessage,
    StaffUser,
    TelephonyCallLog,
    User,
} from '../types';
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

export interface CachedVoipPhoneEntry {
    phone10: string;
    rawPhone: string;
    logs: TelephonyCallLog[];
    latestCallMs: number;
    updatedAtMs: number;
}

const db = new Dexie('AutoLeadDB') as Dexie & {
    conditions: Table<CarSaleCondition, number>;
    users: Table<User, number>;
    leadMessages: Table<LeadMessage, number>;
    identityUploads: Table<UploadedIdentityDocument, string>;
    reportSnapshots: Table<CachedReportsCrmSnapshot, string>;
    voipPhoneLogs: Table<CachedVoipPhoneEntry, string>;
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

export { db };