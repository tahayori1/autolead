
export enum ConditionStatus {
    AVAILABLE = 'موجود',
    SOLD_OUT = 'فروخته شد',
    CAPACITY_FULL = 'تکمیل ظرفیت',
}

export enum SaleType {
    FACTORY_REGISTRATION = 'ثبت‌نام کارخانه',
    TRANSFER = 'حواله',
    LEASING = 'لیزینگی',
    NEW_MARKET = 'صفر بازار',
    USED = 'کارکرده',
}

export enum PayType {
    INSTALLMENT = 'قسطی',
    CASH = 'نقدی',
    PRE_SALE = 'پیش فروش',
}

export enum DocumentStatus {
    FREE = 'آزاد',
    PLEDGED = 'در رهن',
}

// --- Customer Club Types ---
export enum CustomerSegment {
    REGULAR = 'عادی',
    INVESTOR = 'سرمایه‌گذار',
    POLITICAL = 'نفوذ سیاسی/حاکمیتی',
    FRIEND = 'سابقه دوستی',
    VIP = 'سفارشی',
    OCCUPATIONAL = 'تخفیف مشاغل',
}

export enum LeadStatus {
    NEW = 'جدید',
    CONTACTED = 'تماس گرفته شده',
    MEETING = 'جلسه حضوری',
    NEGOTIATION = 'در حال مذاکره',
    WON = 'موفق (خرید)',
    LOST = 'ناموفق',
    NO_ANSWER = 'پاسخ نداد',
}

export type AnnouncementCategory = 'CIRCULAR' | 'NEWS' | 'ALERT' | 'SYSTEM' | 'EVENT';
export type AnnouncementAudience = 'ALL' | 'ADMIN' | 'MANAGERS' | 'SALES' | 'FINANCE' | 'HR' | 'STAFF' | string;

export interface AnnouncementEmailMetadata {
    sender?: string;
    senderEmail?: string;
    subject?: string;
    date?: string;
    receiver?: string;
    organization?: string;
}

export interface Announcement {
    id: number;
    title: string;
    content: string;
    htmlContent?: string;
    category: AnnouncementCategory;
    isUrgent: boolean;
    author: string;
    createdBy?: string;
    updatedBy?: string;
    createdAt: string;
    updatedAt?: string;
    tags?: string[];
    targetAudience?: AnnouncementAudience;
    targetRoles?: string[];
    minPermissionLevel?: number;
    isFromEmail?: boolean;
    emailMetadata?: AnnouncementEmailMetadata;
}

export interface CustomerJournal {
    id?: number | string;
    userId?: number;
    customerId?: number;
    customer_id?: number;
    number?: string;
    customerNumber?: string;
    author: string;
    content: string;
    createdAt: string;
}

export interface CarSaleCondition {
    id: number;
    status: ConditionStatus;
    car_model: string;
    model: number; // Sale year
    sale_type: SaleType;
    pay_type: PayType;
    document_status: DocumentStatus;
    colors: string[];
    delivery_time: string; // e.g., '30 روز کاری'
    initial_deposit: number;
    descriptions?: string;
    partner_notes?: string | null;
    is_public: boolean;
    stock_quantity: number;
    owner_id?: number | null;
    owner_name?: string | null;
    owner_phone?: string | null;
    contract_status?: string | null;
    attorney_status?: string | null;
    owner_notes?: string | null;
    expert_report_id?: number | null;
    expert_report_title?: string | null;
    created_by?: string | null;
    createdBy?: string | null;
    created_by_name?: string | null;
    updated_by?: string | null;
    updatedBy?: string | null;
    updated_by_name?: string | null;
    updatedAt?: string | null;
    updated_at?: string | null;
    last_update?: string | null;
    last_updated?: string | null;
    createdAt?: string | null;
    created_at?: string | null;
}

export interface User {
    id: number;
    CarModel?: string | null;
    FullName?: string | null;
    Number: string;
    Province?: string | null;
    City?: string | null;
    Decription?: string | null;
    IP?: string | null;
    RegisterTime?: string | null;
    reference?: string | null;
    LastAction?: string | null;
    createdAt?: string;
    updatedAt?: string;
    crmIsSend?: 0 | 1;
    crmPerson?: string | null;
    crmDate?: string | null;
    lastEditedBy?: string | null;
    total_calls?: number | null;
    successful_calls?: number | null;
    last_successful_call?: string | null;
    calls_stats_checked_at?: string | null;
    // Club Fields
    segment?: CustomerSegment;
    behaviorScore?: number; // 1 to 5
    tags?: string[]; // e.g., ["خوش‌حساب", "عجول"]
    dealDifficulty?: 'VERY_EASY' | 'EASY' | 'MEDIUM' | 'HARD' | 'VERY_HARD' | string;
    behaviorRatingOpinion?: string;
    // CRM Fields
    leadStatus?: LeadStatus;
    reservedByUserId?: number | null;
    reservedByUserName?: string | null;
    failReason?: string;
    failExplanation?: string;
    registeredBy?: string;
    phoneRegisteredBy?: string;
}

export interface LeadMessage {
    id: number;
    number: string;
    Message: string;
    media: string | null;
    receive: 0 | 1; // 1 for incoming (customer), 0 for outgoing (agent/system)
    createdAt: string;
    updatedAt: string;
}

export interface Car {
    id: number;
    name: string;
    brand: string;
    technical_specs: string;
    comfort_features: string;
    main_image_url: string;
    front_image_url: string;
    side_image_url: string;
    rear_image_url: string;
    dashboard_image_url: string;
    interior_image_1_url: string;
    interior_image_2_url: string;
}

export interface DealershipInfo {
    dealership_name: string;
    company_name: string;
    logo_url: string;
    establishment_year: number | string;
    activity_area: string;
    address: string;
    google_maps_url: string;
    neshan_maps_url: string;
    contact_phones: string;
    mobile_numbers: string;
    instagram_url: string;
    youtube_url: string;
    telegram_channel_url: string;
    whatsapp_channel_url: string;
    threads_url: string;
    competitive_advantages: string;
    description: string;
    working_hours?: string;
}

export interface CarPrice {
    id: number;
    car_model: string;
    price_date: string;
    factory_price: number;
    market_price: number;
}

export interface ScrapedCarPrice {
    id: number;
    source_name: string;
    model_name: string;
    price_text: string;
    price_rial: number;
    status: string;
    captured_at: string;
}

export interface CarPriceSource {
    source_name: string;
}

export interface CarPriceStats {
    id: number;
    model_name: string;
    minimum: number;
    maximum: number;
    average: number;
    computed_at: string;
    lowestLimit?: number;
}

export interface DivarPriceItem {
    title: string | null;
    price: number | null;
    km: string | number | null;
    desc: string | null;
    car_name: string;
    href: string | null;
    [key: string]: any;
}

export interface DivarAdvDetail {
    details?: string;
    km?: string;
    color?: string;
    year?: string;
    engine?: string;
    shasi?: string;
    body?: string;
    gearbox?: string;
    brand?: string;
    fuel?: string;
    price?: string;
    lease?: string;
    title?: string;
    info?: string;
    'date-time-create'?: string;
    'date-time-update'?: string;
    [key: string]: any;
}

export interface DivarModelStats {
    car_name: string;
    displayName: string;
    totalListings: number;
    validPriceCount: number;
    minPrice: number;
    maxPrice: number;
    avgPrice: number;
    modePrice: number;
    modeCount: number;
    priceSpread: number;
    zeroKmCount: number;
    usedCount: number;
    items: DivarPriceItem[];
}

export interface ActiveLead {
    FullName: string;
    CarModel: string | null;
    Message: string;
    number: string;
    updatedAt: string;
}

export enum DeliveryStatus {
    AWAITING_DOCUMENTS = 'در انتظار مدارک',
    PREPARING_VEHICLE = 'آماده‌سازی خودرو',
    READY_FOR_PICKUP = 'آماده تحویل',
    DELIVERED = 'تحویل داده شد',
}

export interface DeliveryProcess {
    id: number;
    customerName: string;
    carModel: string;
    chassisNumber: string;
    status: DeliveryStatus;
    scheduledDate: string; // ISO date string
    deliveredDate: string | null; // ISO date string
    notes?: string;
}

// --- Car Sale Orders ---

export enum OrderStatus {
    DRAFT = 'پیش‌نویس',
    PENDING_ADMIN = 'در انتظار تایید مدیریت',
    REJECTED = 'رد شده',
    PENDING_PAYMENT = 'منتظر پرداخت کاربر',
    PENDING_FINANCE = 'در انتظار تایید مالی',
    READY_FOR_DELIVERY = 'آماده تحویل',
    EXIT_PROCESS = 'در فرآیند خروج',
    COMPLETED = 'تکمیل شده',
}

export interface OrderPartner {
    name: string;
    side: 'فروش' | 'خرید'; // سمت فروش یا سمت خرید
    role?: string;
    userId?: number | string;
}

export interface CarOrder {
    id: number;
    trackingCode?: string;
    // Step 1: Buyer
    buyerName: string;
    buyerNationalId: string;
    buyerPhone: string;
    buyerCity: string;
    buyerAddress: string;
    buyerAddressPostalCode?: string; // Potential legacy field
    buyerPostalCode: string;
    // Step 2: Car & Condition
    carName: string;
    conditionId: number;
    conditionSummary: string; // Detailed snapshot
    // Step 3: Proposal & Pricing
    selectedColor: string;
    proposedPrice: number;
    userNotes: string;

    // Financial breakdown (Purchase, Selling, Transport, Net Commission, Commission Bonus)
    purchasePrice?: number;         // قیمت خرید خودرو (تومان)
    sellingPrice?: number;          // قیمت فروش خودرو (تومان)
    shippingCost?: number;          // هزینه حمل (تومان)
    netCommission?: number;         // کمیسیون خالص: قیمت فروش - قیمت خرید - هزینه حمل
    commissionRatePercent?: number; // درصد پورسانت معامله (پیش‌فرض ۱۰ درصد)
    totalCommissionBonus?: number;  // درصد پورسانت از کمیسیون خالص (پورسانت کل)
    partnerCommissionShare?: number;// سهم پورسانت هر یک از همکاران

    // Seller & Warehouse info
    sellerType?: 'COMPANY_WAREHOUSE' | 'OTHER' | string; // انبار خود شرکت یا سایر
    sellerName?: string;            // نام فروشنده یا انبار
    sellerPhone?: string;           // شماره تماس فروشنده / مالک
    sellerNationalId?: string;      // کد ملی فروشنده / مالک
    sellerSheba?: string;           // شماره شبا / کارت فروشنده
    sellerCity?: string;            // شهر فروشنده
    sellerAddress?: string;         // نشانی فروشنده
    sellerNotes?: string;           // توضیحات فروشنده / مالک خودرو

    // Collaborating Partners (Max 4 partners, either sale side or buy side)
    partners?: OrderPartner[];

    // Car Experts (Legacy / Max 4 experts involved in the purchase/deal)
    carExperts?: string[];
    expertIds?: number[];
    // Admin Review
    adminNotes?: string;
    finalPrice?: number;
    deliveryDeadline?: string;
    deductFromStock?: boolean;
    // System
    status: OrderStatus;
    createdBy: string; // username
    createdAt: string;
    updatedAt: string;
}

export interface CollaborationShowroom {
    id: string | number;
    name: string;                // نام نمایشگاه
    address: string;             // آدرس
    phone: string;               // تلفن نمایشگاه
    contact_name: string;        // نام رابط
    contact_phone: string;       // شماره رابط
    introducer: string;          // معرف (از بین کاربران اتولید)
    product_basket: string | string[]; // سبد محصولات: وارداتی | سایپا | ایران خودرو | مدیران خودرو | کارکرده | مونتاژی | سایر
    status: string;              // وضعیت همکاری: در حال همکاری | توقف همکاری | در حال مذاکره
    description: string;         // توضیح نوع همکاری
    createdAt?: string;
    updatedAt?: string;
    [key: string]: any;
}

export interface CollaborationCar {
    id: string | number;
    car_name: string;            // نام و مشخصات خودرو
    brand: string;               // برند خودرو
    model: string;               // مدل خودرو
    year: string | number;       // سال ساخت
    color: string;               // رنگ
    body_status: string;         // وضعیت بدنه
    inspection_status: string;   // وضعیت کارشناسی
    showroom_name: string;       // نام نمایشگاه ارائه دهنده
    showroom_id?: string | number; // شناسه نمایشگاه
    price?: string | number;     // قیمت (سایر مشخصات مهم)
    mileage?: string | number;   // کارکرد (سایر مشخصات مهم)
    description?: string;        // توضیحات تکمیلی
    createdAt?: string;
    updatedAt?: string;
    [key: string]: any;
}

// --- Access Control Types ---

// --- Storage Center (انبار اداری و مصرفی) Types ---
export interface StorageItem {
    id: string | number;
    name?: string;               // نام کالا (مثلاً چای سیاه دبش، لیوان کاغذی، خودکار آبی، مایع دستشویی و...)
    title?: string;
    category?: string;           // دسته بندی: لوازم تحریر | شوینده و سلولوزی | ظروف یکبار مصرف | قهوه، چای و دمنوش | مواد غذایی | سایر مصرفی اداری
    quantity: number;            // موجودی فعلی
    unit?: string;               // واحد: بسته، کارتن، عدد، کیلوگرم، قوطی، لیتر، پاکت
    minStock?: number;           // حداقل موجودی هشدار
    minQuantity?: number;
    location?: string;           // محل نگهداری: قفسه انبار اداری | آبدارخانه | اتاق مدیران | بایگانی
    unitPrice?: number;          // قیمت واحد (تومان)
    totalValue?: number;         // ارزش کل
    supplier?: string;           // تامین کننده / برند
    lastRestockDate?: string;    // آخرین تاریخ ورود به انبار
    status?: 'AVAILABLE' | 'LOW_STOCK' | 'OUT_OF_STOCK';
    description?: string;        // توضیحات و مشخصات
    createdAt?: string;
    updatedAt?: string;
    [key: string]: any;
}

export type AppModule = 
    | 'users' 
    | 'conditions' 
    | 'cars' 
    | 'prices' 
    | 'vehicle-exit' 
    | 'settings' 
    | 'orders'
    | 'announcements'
    | 'inventory'
    | 'reports'
    | 'commission'
    | 'corrective-actions'
    | 'meeting-minutes'
    | 'leave-requests'
    | 'attendance'
    | 'anonymous-feedback'
    | 'zero-car-delivery'
    | 'customer-club'
    | 'notification-center'
    | 'used-cars'
    | 'salary-advance'
    | 'overtime'
    | 'bank-letter'
    | 'advertising-report'
    | 'poll'
    | 'access-control'
    | 'collaboration'
    | 'collaboration-cars'
    | 'storage-center'
    | 'org-chart'
    | 'activity-management';

export type ActionType = 'view' | 'add' | 'edit' | 'delete';

export interface Permission {
    module: AppModule;
    actions: ActionType[];
}

export interface UserRoleDefinition {
    id: string; // e.g. 'management', 'sales-manager', 'sales-expert', 'human-resources', 'custom-xxx'
    apiId?: number; // Backend database ID from Permissions API
    name: string; // Persian name, e.g. 'مدیر فروش'
    code: string; // e.g. 'SALES_MGR'
    description: string;
    level: number; // 1 to 10 (Access level rank, 10 being Full Access)
    color: string; // e.g. 'rose', 'sky', 'emerald', 'amber', 'purple', 'indigo', 'teal', 'cyan', 'orange', 'pink', 'slate'
    department?: string; // Matching ORG_DEPARTMENTS name for org chart sync
    parentRoleId?: string | null; // Parent role ID in organizational hierarchy
    isSystem: boolean;
    isRoleDefinition?: boolean;
    permissions: Permission[];
    createdAt?: string;
    updatedAt?: string;
}

export interface ApiSystemUser {
    id: number;
    username: string;
    full_name: string | null;
    whatsapp_apikey: string | null;
    permission_level: number; // 0 or 1
    isAdmin: number; // 0 or 1
    register_time: string;
    last_update: string;
    last_login?: string | null;
    last_activity?: string | null;
    last_activity_action?: string | null;
    mobile: string | null;
    email: string | null;
    password?: string; // Optional for request payloads
    // Expanded Profile Fields
    personality_type?: string;
    birth_date?: string;
    org_phone?: string;
    org_email?: string;
    didar_username?: string;
}

export interface MyProfile {
    id: number;
    username: string;
    full_name: string | null;
    whatsapp_apikey: string | null;
    permission_level: number;
    isAdmin: 0 | 1;
    register_time: string;
    last_update: string;
    mobile: string | null;
    email: string | null;
    mbti: string | null;
    description: string | null;
    last_login: string | null;
    last_activity?: string | null;
    last_activity_action?: string | null;
    birth_date: string | null;
    roleId?: string;
    roleTitle?: string;
    userLevel?: number;
    permissions?: Permission[];
}

export interface StaffUser {
    id: number | string; // string for new users
    username: string;
    password?: string; // Optional, used only for creation
    fullName: string;
    full_name?: string;
    role: 'ADMIN' | 'STAFF' | string;
    roleTitle?: string;
    roleId?: string;
    userLevel?: number; // 0 to 10
    permission_level?: number;
    permissions: Permission[];
    registerTime?: string;
    register_time?: string;
    createdAt?: string;
    lastLogin?: string;
    last_login?: string;
    lastActivity?: string;
    last_activity?: string;
    lastActivityAction?: string;
    mobile?: string | null;
    email?: string | null;
    isActive: boolean;
}

// --- Poll Types ---

export interface PollQuestionMap {
    Title: string;
    Key: string;
}

export interface PollCustomerFields {
    [key: string]: string | number;
}

export interface PollCustomerContact {
    DisplayName: string | null;
    MobilePhone: string | null;
}

export interface PollCustomerResult {
    Fields: PollCustomerFields;
    Description: string; 
    Contact: PollCustomerContact;
    PipelineChangeTime: string;
    DeliveryDate?: string;
    DeliveryMonth?: number;
    DeliveryYear?: string;
    ignore?: boolean;
}

export interface PollAverages {
    [key: string]: number;
}

export interface PollApiResponseItem {
    AverageAll?: PollAverages;
    perCustomerResults?: PollCustomerResult[];
    inProgress?: PollCustomerResult[];
    NotAnswered?: PollCustomerResult[];
    fieldsGuid?: PollQuestionMap[];
}

export interface ProcessedPollData {
    averages: PollAverages;
    customers: PollCustomerResult[]; // Completed
    inProgress: PollCustomerResult[]; // In Progress
    notAnswered: PollCustomerResult[]; // Not Answered
    questions: Record<string, string>; // Key -> Title Mapping
}

// --- HR & Admin Types ---

export type CorrectiveActionPriority = 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL';
export type CorrectiveActionStatus = 'PENDING' | 'IN_PROGRESS' | 'COMPLETED' | 'OVERDUE' | 'CANCELLED';
export type CorrectiveActionEffectiveness = 'PENDING_REVIEW' | 'EFFECTIVE' | 'PARTIALLY_EFFECTIVE' | 'INEFFECTIVE';

export interface CorrectiveAction {
    id: number;
    title: string;
    description: string;
    responsiblePerson: string;
    dueDate: string; // مهلت اجرا (Due Date)
    isCompleted: boolean;
    createdAt?: string; // زمان ثبت اقدام اصلاحی
    registrationDate?: string; // تاریخ ثبت
    registrationTime?: string; // ساعت ثبت
    executionDate?: string; // تاریخ اجرا (Execution Date)
    executedAt?: string; // زمان دقیق انجام
    department?: string; // واحد / بخش مرتبط
    priority?: CorrectiveActionPriority; // اولویت / فوریت
    status?: CorrectiveActionStatus; // وضعیت اقدام
    rootCause?: string; // ریشه‌یابی و علت وقوع مشکل
    actionPlan?: string; // برنامه و شرح اقدام اصلاحی
    executionNotes?: string; // توضیحات و گزارش اجرای اقدام
    effectiveness?: CorrectiveActionEffectiveness; // ارزیابی اثربخشی
    registeredBy?: string; // ثبت‌کننده اقدام
    verifierPerson?: string; // مسئول تایید و نظارت
    resourcesRequired?: string; // منابع و الزامات مورد نیاز
}

export interface MeetingMinute {
    id: number;
    title: string;
    date: string;
    attendees: string;
    decisions: string;
    category?: string;
    isPrivate?: boolean;
    allowedUsernames?: string;
    externalAttendees?: string;
    createdBy?: string;
    createdByName?: string;
}

export type LeaveType = 'HOURLY' | 'DAILY';
export type LeaveStatus = 'PENDING' | 'APPROVED' | 'REJECTED';

export interface LeaveRequest {
    id: number;
    requesterName: string;
    type: LeaveType;
    startDate: string;
    endDate?: string; // For daily
    hours?: number; // For hourly
    startTime?: string; // For hourly, e.g. "09:00"
    endTime?: string; // For hourly, e.g. "12:00"
    hourlyCategory?: string; // e.g. 'استحقاقی', 'درمانی / پزشکی', 'شخصی / اضطراری', 'ماموریت ساعتی'
    reason: string;
    status: LeaveStatus;
    createdAt: string;
}

export interface AnonymousFeedback {
    id: number;
    subject: string;
    message: string;
    createdAt: string;
    isRead: boolean;
}

export type SalaryAdvanceStatus = 'PENDING' | 'APPROVED' | 'REJECTED';

export interface SalaryAdvanceRequest {
    id: number;
    requesterName: string;
    amount: number; // amount in Tomans
    targetDate: string; // "jYYYY/jMM/jDD"
    reason: string;
    status: SalaryAdvanceStatus;
    createdAt: string;
    notes?: string;
}

// --- Overtime Request Types ---
export type OvertimeStatus = 'PENDING' | 'APPROVED' | 'REJECTED';

export interface OvertimeRequest {
    id: number;
    requesterName: string;
    date: string; // "jYYYY/jMM/jDD" or "YYYY/MM/DD"
    hours: number; // e.g., 2.5
    reason: string;
    status: OvertimeStatus;
    createdAt: string;
    notes?: string;
}

// --- Zero Car Delivery / Vehicle Entry & Exit Types ---

export interface ZeroCarDelivery {
    id: number;
    // Section 1: Verification & Customer Info
    customerName: string;
    phoneNumber: string;
    carModel: string;
    color: string;
    chassisNumber: string;
    plateNumber?: string | null;
    contractNumber?: string | null;
    documentNumber?: string | null;
    documentDate?: string | null;
    status: string;
    secondOwnerName?: string | null;
    verificationNotes?: string | null;

    // Vehicle Location, Pricing & Sale Flow
    storageLocation?: string | null; // محل نگهداری: نمایشگاه (سالن)، انبار ۱، انبار ۲، انبار مرکزی، پارکینگ تحویل
    carPrice?: number | string | null; // مبلغ خودرو (تومان/ریال)
    saleStatus?: string | null; // وضعیت فروش: فروخته شده، امانی، نقدی، اقساطی، موجود/آزاد، رزرو
    entryDate?: string | null; // تاریخ ورود به نمایندگی (fallback to arrivalDateTime)
    exitDate?: string | null; // تاریخ خروج از نمایندگی (fallback to deliveryDateTime)

    // Section 2: Delivery Process & Logistics
    arrivalDateTime?: string | null;
    contactDateTime?: string | null;
    deliveryDateTime?: string | null;
    installedOptions?: string | null;
    deliveryNotes?: string | null;
    createdAt?: string | null;
    updatedAt?: string | null;
}

// --- Secure Transaction (Transfer Paks) Types ---

export enum TransactionStatus {
    DRAFT = 'پیش‌نویس',
    TECH_CHECK = 'کارشناسی فنی',
    LEGAL_CHECK = 'استعلام حقوقی',
    FINANCE_CHECK = 'تایید مالی',
    CONTRACT_SIGN = 'امضای قرارداد',
    COMPLETED = 'تکمیل شده',
}

export type TransactionRole = 'ADMIN' | 'TECH_EXPERT' | 'LEGAL_EXPERT' | 'FINANCE_EXPERT' | 'CUSTOMER';

export type TransactionType = 'ZERO' | 'USED' | 'HAVALEH';

export interface TransactionStep {
    id: number;
    title: string;
    roleRequired: TransactionRole[];
    isCompleted: boolean;
}

export interface SecureTransaction {
    id: string;
    type: TransactionType;
    status: TransactionStatus;
    carModel: string;
    sellerName: string;
    buyerName: string;
    price: number;
    currentStep: number;
    createdAt: string;
    steps: TransactionStep[];
}

// --- Notification Center ---

export type NotificationType = 'WHATSAPP' | 'SMS' | 'BALE';
export type NotificationStatus = 'SENT' | 'FAILED' | 'PENDING';

export interface NotificationLog {
    id: string;
    type: NotificationType;
    recipientName: string;
    recipientNumber: string;
    message: string;
    status: NotificationStatus;
    sentAt: string;
    sender: string;
}

export interface MessageTemplate {
    id: string;
    title: string;
    content: string;
    category: string; // e.g., 'Conditions', 'FollowUp', 'Greeting'
    createdAt: string;
}

// --- Advertising Types ---

export type AdPlatform = 'INSTAGRAM' | 'GOOGLE' | 'SMS' | 'WEBSITE' | 'BILLBOARD' | 'OTHER';
export type AdStatus = 'ACTIVE' | 'PAUSED' | 'COMPLETED' | 'DRAFT';

export interface AdCampaign {
    id: number;
    title: string;
    platform: AdPlatform;
    status: AdStatus;
    budget: number; // In Tomans
    spent: number; // In Tomans
    startDate: string;
    endDate?: string;
    impressions?: number;
    leads?: number; // Number of leads generated
    notes?: string;
}

export interface AdvertisementReport {
    id: number;
    title: string;
    campaign_date?: string;
    start_time?: string;
    author_name?: string;
    ig_total_followers?: number;
    ig_story_views?: number;
    ig_story_replies?: number;
    ig_story_notes?: string;
    ig_reels_views?: number;
    ig_reels_notes?: string;
    ig_channel_members?: number;
    ig_channel_notes?: string;
    telegram_members?: number;
    telegram_new_members?: number;
    telegram_notes?: string;
    bale_members?: number;
    bale_notes?: string;
    whatsapp_members?: number;
    whatsapp_notes?: string;
    threads_members?: number;
    threads_notes?: string;
    sms_sent_count?: number;
    sms_database_total?: number;
    sms_target_audience?: string;
    sms_notes?: string;
    call_center_inbound?: number;
    call_center_notes?: string;
    website_status?: string;
    sales_team_coordination?: string;
    total_views?: number;
    total_leads_calls?: number;
    executive_summary?: string;
    attachments?: string[];
    status?: 'DRAFT' | 'SUBMITTED' | 'APPROVED' | 'ARCHIVED';
    created_at?: string;
    updated_at?: string;
}

// --- Used Car Types ---

export type UsedCarLocation = 'OWNER' | 'SHOWROOM' | 'WAREHOUSE' | 'OTHER';
export type UsedCarStatus = 'EXPERT_REVIEW' | 'ADVERTISING' | 'SELLING';

export interface UsedCar {
    id: number;
    // Seller
    sellerName: string;
    sellerPhone1: string;
    sellerPhone2?: string;
    // Car
    carName: string;
    modelYear: number;
    mileage: number;
    color: string;
    // Technical
    bodyStatus: string;
    engineStatus: string;
    expertReportImage?: string;
    // Images
    imageFront?: string;
    imageBack?: string;
    imageRight?: string;
    imageLeft?: string;
    imageInterior?: string;
    imageDashboard?: string;
    imageEngine?: string;
    imageTrunk?: string;
    // Status
    insuranceThirdParty: string;
    insuranceBody: string;
    warrantyStatus: string;
    location: UsedCarLocation;
    // Sales
    price: number;
    salesRep: string;
    status: UsedCarStatus;
    createdAt: string;
}

export interface CrmCallLog {
    id: string;
    userId?: number;
    customerName: string;
    customerNumber: string;
    callType: 'INBOUND' | 'OUTBOUND';
    callStatus: 'SUCCESSFUL' | 'MISSED' | 'NO_ANSWER' | 'BUSY' | 'REJECTED';
    duration: number; // in seconds
    agentName: string;
    followUpPhone?: string; // تلفن پیگیری
    notes: string;
    timestamp: string; // "jYYYY/jMM/jDD HH:mm"
}

export interface TelephonyCallLog {
    id: string;
    operator: string; // شماره تماس تماس گیرنده (Caller phone number)
    destination: string; // شماره تماس کسی که پاسخ داده است (Answerer/Extension/Agent number)
    callTime: string; // تاریخ و زمان برقراری تماس (e.g. "2026-08-15 08:53:06")
    waitingTime: number; // زمان انتظار (ثانیه)
    disconnectionCause: string; // علت قطع مکالمه (NORMAL_CLEARING, etc.)
    cid?: string; // شناسه یکتای تماس در سانترال
    direction: string; // جهت تماس: 'enterprise_did' (ورودی)، 'outbound', etc.
    queueId?: string;
    queueName?: string; // نام صف (واحد فروش، پشتیبانی، ...)
    created_at?: string;
    callDuration: number; // مدت مکالمه بر حسب ثانیه
}

export interface CrmMeeting {
    id?: string | number;
    userId: number;
    customerName: string;
    customerNumber: string;
    stage: 'دعوت' | 'تعیین وقت' | 'برگزار شد' | 'برگزار نشد';
    meetingDate: string;
    meetingTime: string;
    meetingLocation: string;
    meetingResult?: string;
    agentName: string;
    createdAt?: string;
}

export type CommissionPaymentStatus = 'PAID' | 'PENDING' | 'PARTIAL';
export type CommissionCategory = 'ANBAR' | 'AZAD' | 'HAVALEH' | 'LEASING' | 'REGISTRATION';

export interface KaranehShareConfig {
    id: string;
    recipientName: string; // e.g. خانم زارع، خانم یوسفی
    mode: 'PERCENT' | 'FIXED';
    percent?: number; // decimal e.g. 0.25 or percentage if displayed; stored as decimal (0.25 = 25%) or fraction of کارانه
    fixedAmount?: number; // Rials
}

export interface CommissionPayoutAdjustmentItem {
    gift?: number; // هدیه
    ceremony?: number; // مراسم
    t9Backlog?: number; // کمسیون t9 خرداد / معوقه
    optionCommission?: number; // آپشن
    lateRegistration?: number; // ثبت‌نام معوقه
    other?: number; // سایر پرداختی‌ها
    notes?: string;
}

export interface CommissionDeal {
    id: string;
    rowNumber?: number;
    transactionId?: string; // شناسه معامله یکتا برای اتصال ردیف‌های همکار
    periodId: string; // e.g. '1405-05', '1405-04'
    periodName: string; // e.g. 'مرداد ۱۴۰۵', 'تیر ۱۴۰۵'
    category: CommissionCategory; // انبار، آزاد، حواله، لیزینگ، ثبت‌نام
    
    purchaseDate?: string; // تاریخ خرید
    saleDate: string; // تاریخ فروش
    salesPerson: string; // نام پرسنل فروش (یا همکار اول)
    secondSalesPerson?: string; // همکار دوم در فروش (در صورت معامله ۲ یا ۳ نفره)
    thirdSalesPerson?: string; // همکار سوم در فروش (در صورت معامله ۳ نفره)
    contractWriter?: string; // نویسنده قولنامه (قولنامه‌نویس - فیلد مجزا)
    customerName: string; // نام مشتری / خریدار
    sellerName?: string; // نام فروشنده (برای فروش آزاد)
    buyerName?: string; // نام خریدار
    customerPhone?: string; // شماره تماس مشتری
    carModel: string; // مدل خودرو
    
    purchasePrice?: number; // نرخ خرید
    dailyPrice?: number; // قیمت روز / مبنا
    salePrice?: number; // نرخ فروش
    nextBasketAmount?: number; // مبلغ سبد بعدی (برای حواله - فقط اطلاعاتی)
    downPayment?: number; // پیش‌پرداخت (برای لیزینگ و ثبت‌نام)
    contractNumber?: string; // شماره قرارداد (برای ثبت‌نام)
    deliveryDate?: string; // تاریخ تحویل خودرو (برای ثبت‌نام)
    
    dailyProfitLoss?: number; // سود یا زیان روز (نرخ فروش - نرخ خرید)
    grossProfit?: number; // سود / مابه‌التفاوت (نرخ فروش - نرخ خرید)
    commissionRate?: number; // نرخ پورسانت به اعشار (مثلاً 0.05 = ۵٪)
    oldCommissionAmount?: number; // پورسانت قدیم انبار: MAX(0, (فروش - قیمت روز) × نرخ)
    incentiveBonusAmount?: number; // پورسانت تشویقی انبار (مثلاً ۵۰,۰۰۰,۰۰۰ ریال)
    commissionAmount: number; // مبلغ پورسانت کل (پورسانت نهایی معامله)
    perPersonCommission?: number; // پورسانت نهایی هر نفر (پورسانت کل ÷ تعداد پرسنل مشارکت‌کننده)
    tenPercentCommission?: number; // پورسانت ۱۰ درصدی (سهم ۱۰٪ پرسنل در آزاد / ذخیره)
    paidCommissionShare?: number; // سهم پورسانت پرداختی / تسهیم شده
    sharedPersons?: string[]; // تفکیک اسامی برای تسهیم بین همکاران
    customPersonCommissions?: Record<string, number>; // سهم پورسانت دستی اختصاصی برای هر یک از پرسنل معامله (به ریال)
    isManualCommission?: boolean; // آیا پورسانت به صورت دستی تغییر کرده است؟
    manualCommissionReason?: string; // علت / توضیح تغییر دستی پورسانت

    // فلگ‌های اعتبارسنجی و سیاست‌های محاسبه
    isHardDeal?: boolean; // معامله سخت ۱۵٪ (آزاد)
    isUnrealisticPurchasePrice?: boolean; // Flag: عدد نرخ خرید غیر واقعی است
    managerApprovedUnrealistic?: boolean; // تأیید مدیر برای محاسبه ردیف با نرخ خرید غیرواقعی
    isDraftLeasing?: boolean; // پیش‌نویس لیزینگ به علت نامشخص بودن نرخ لیزینگ
    
    paymentStatus: CommissionPaymentStatus; // وضعیت واریز
    paymentDate?: string; // تاریخ واریز
    paidAt?: string; // زمان ثبت واریز سیستمی
    paymentNotes?: string; // یادداشت و جزئیات واریز
    createdAt?: string;
    updatedAt?: string;
}

export interface CommissionSettings {
    settingsVersion?: number; // نسخه ۲: نرخ‌ها به اعشار (0.05 = 5%)

    // پارامترهای اصلی پیشنهادی به صورت اعشاری (مثلاً 0.05 = ۵٪)
    anbarRate: number; // پیش‌فرض: 0.05 (۵٪ مابه‌التفاوت فروش و قیمت روز)
    anbarIncentiveBonus: number; // پیش‌فرض: 50,000,000 ریال
    azadRate: number; // پیش‌فرض: 0.10 (۱۰٪ سود برای معاملات عادی)
    azadHardRate: number; // پیش‌فرض: 0.15 (۱۵٪ سود برای معاملات سخت)
    havalehRate: number; // پیش‌فرض: 0.10 (۱۰٪ مابه‌التفاوت فروش و قیمت روز)
    registrationRate: number; // پیش‌فرض: 0.09 (۹٪ پیش‌پرداخت)
    leasingRate: number | null; // پیش‌فرض: null (نامشخص - نیازمند تایید مدیر)
    leasingRateConfirmed?: boolean; // آیا نرخ لیزینگ توسط مدیر تایید شده است؟

    // تنظیمات پرداختی ماهانه و کارانه
    payoutHoldRate?: number; // پیش‌فرض: 0.10 (۱۰٪ کمسیون نهایی در شیت پرداختی)
    payoutHoldMode?: 'DEDUCT' | 'ADD'; // کسر ۱۰٪ (پیش‌فرض) یا اضافه شدن در پرداختی
    karanehSectionCount?: number; // تعداد بخش‌ها برای تقسیم کارانه کلی (مثلاً ۴ بخش)
    karanehShares?: KaranehShareConfig[]; // جدول سهام کارانه (خانم زارع، خانم یوسفی و...)

    // فیلدهای میراثی/اختیاری برای سازگاری
    azadFlatRate?: number;
    azadKaranehDivisor?: number;
    lossPenaltyRate?: number;

    // تنظیمات محاسبه با عدد ثابت (Fixed Amount in Rials)
    anbarCalcType?: 'PERCENT' | 'FIXED';
    anbarFixedAmount?: number;

    azadCalcType?: 'PERCENT' | 'FIXED';
    azadFixedAmount?: number;

    havalehCalcType?: 'PERCENT' | 'FIXED';
    havalehFixedAmount?: number;

    leasingCalcType?: 'PERCENT' | 'FIXED';
    leasingFixedAmount?: number;

    registrationCalcType?: 'PERCENT' | 'FIXED';
    registrationFixedAmount?: number;
}

export interface PersonnelCommissionAdjustment {
    staffName: string;
    bonus: number; // پاداش
    deductions: number; // کسورات / جریمه
    gift?: number; // هدیه
    ceremony?: number; // مراسم
    notes?: string;
}

export interface CommissionTargetGoal {
    id: string;
    title: string;
    category?: CommissionCategory | 'ANY';
    targetCount: number;
    modelKeyword?: string;
    rewardText?: string;
}

export interface MonthlyCommissionTarget {
    title: string;
    goals: CommissionTargetGoal[];
    specialNotes?: string;
    instantPayoutModels?: string[];
    announcedDate?: string;
    status?: 'ACTIVE' | 'COMPLETED' | 'ARCHIVED';
}

export interface CommissionPeriod {
    id: string; // e.g. '1405-05'
    title: string; // e.g. 'مرداد ۱۴۰۵'
    startDate?: string;
    endDate?: string;
    isLocked?: boolean;
    target?: MonthlyCommissionTarget;
    adjustments?: Record<string, { bonus: number; deductions: number; gift?: number; ceremony?: number; notes?: string }>;
    payoutExtras?: Record<string, CommissionPayoutAdjustmentItem>;
    approvals?: {
        salesApproved?: boolean;
        salesApprovedBy?: string;
        salesApprovedAt?: string;
        financeApproved?: boolean;
        financeApprovedBy?: string;
        financeApprovedAt?: string;
        ceoApproved?: boolean;
        ceoApprovedBy?: string;
        ceoApprovedAt?: string;
        voucherNumber?: string;
    };
}

export type CommissionUserRole = 'CEO' | 'SALES_MANAGER' | 'SALES_REP';


export interface CarYardItem {
    id: string;
    rowNumber?: number;
    periodId?: string;
    carModel: string; // نوع خودرو
    carColor: string; // رنگ خودرو
    chassisNumber?: string; // شماره شاسی
    plateNumber?: string; // شماره پلاک
    ownerName: string; // نام مالک سند
    entryDate: string; // تاریخ ورود
    releaseDate?: string; // تاریخ ترخیص
    storageLocation: string; // محل نگهداری خودرو (پارکینگ ۱، نمایشگاه مرکزی، انبار و...)
    deliveredBy: string; // نام تحویل‌دهنده خودرو
    status: 'PARKED' | 'RELEASED' | 'IN_REPAIR'; // وضعیت (در پارکینگ / ترخیص شده)
    notes?: string;
}

export interface CommissionBackupData {
    version: string;
    exportedAt: string;
    system: string;
    activePeriodId?: string;
    settings?: CommissionSettings;
    periods: CommissionPeriod[];
    deals: CommissionDeal[];
    yardItems: CarYardItem[];
}

// --- Attendance / Timesheet Types (حضور و غیاب) ---
export interface TimesheetDayRecord {
    id: string;
    dayOfWeek: string;           // روز هفته
    date: string;                // تاریخ (مثلاً 1405/06/01)
    morningEntry: string;        // ورود صبح
    morningExit: string;         // خروج صبح
    afternoonEntry: string;      // ورود عصر
    afternoonExit: string;       // خروج عصر
    dutyHours: string;           // موظفی
    presence: string;            // حضور
    workTime: string;            // کارکرد
    morningDelay: string;        // تاخیر صبح
    morningEarlyExit: string;    // تعجیل خروج صبح
    afternoonEarlyExit: string;  // تعجیل خروج عصر
    unauthorizedDelay: string;   // تاخیر غیر مجاز
    holidayOvertime: string;     // اضافه کاری تعطیلی
    finalWorkTime: string;       // کارکرد نهایی
    leaveDuty: string;           // موظفی مرخصی
    leaveTime: string;           // مرخصی
    missionTime: string;         // ماموریت
    punchesCount: number;        // تعداد تردد
    status: string;              // وضعیت: کاری / تعطیل / مرخصی استحقاقی / غیبت
    overtime: string;            // مجموع اضافه کار
    deficit: string;             // مجموع کسر کار
    notes?: string;
}

export interface TimesheetSummary {
    totalDuty: string;
    totalPresence: string;
    totalWorkTime: string;
    totalMorningDelay: string;
    totalMorningEarlyExit: string;
    totalAfternoonEarlyExit: string;
    totalUnauthorizedDelay: string;
    totalHolidayOvertime: string;
    totalFinalWorkTime: string;
    totalLeaveDuty: string;
    totalLeaveTime: string;
    totalMissionTime: string;
    totalOvertime: string;
    totalDeficit: string;
    workDaysCount: number;
    holidayDaysCount: number;
    leaveDaysCount: number;
    totalPunches: number;
}

export interface StockTransaction {
    id: string | number;
    itemId?: string | number;
    date?: string;               // Gregorian date / datetime (e.g. 2026-10-13 14:30)
    createdAt?: string;          // Gregorian creation date
    type?: 'IN' | 'OUT' | 'ADJUSTMENT';
    name?: string;
    itemName?: string;
    itemCode?: string;
    quantity?: number;
    transactionQuantity?: number;
    previousStock?: number;
    newStock?: number;
    unit?: string;
    reason?: string;
    referenceNumber?: string;
    receiverOrSource?: string;
    sourceOrDestination?: string;
    supplier?: string;
    operator?: string;
    location?: string;
    category?: string;
    unitPrice?: number;
    totalPrice?: number;
    notes?: string;
    [key: string]: any;
}

export interface EmployeeTimesheet {
    id: string;
    organization: string;
    title: string;
    startDate: string;
    endDate: string;
    employeeName: string;
    employeeCode: string;
    records: TimesheetDayRecord[];
    summary: TimesheetSummary;
    lastUpdated: string;
    source: 'api' | 'csv_import' | 'manual' | 'sample';
}

export interface CallScoreItem {
    report_type: 'total' | 'agent';
    agent_name: string;
    successful_calls_1_day: number;
    successful_calls_yesterday?: number;
    successful_calls_1_week: number;
    successful_calls_4_weeks: number;
    successful_calls_8_weeks: number;
    successful_calls_12_weeks: number;
    successful_calls_24_weeks: number;
    total_successful_all_time?: number;
    total_calls_all_time?: number;
    total_talk_seconds?: number;
    last_call_at?: string | null;
}

// --- 7.4 Marketing & Product Introduction Strategy Types ---

export interface AnnualSalesPlan {
    id: string;
    fiscalYear: string; // e.g., '1405'
    title: string;
    totalUnitsTarget: number;
    totalRevenueTarget: number; // Tomans
    q1UnitsTarget: number;
    q2UnitsTarget: number;
    q3UnitsTarget: number;
    q4UnitsTarget: number;
    status: 'ACTIVE' | 'DRAFT' | 'CLOSED';
    strategicNotes?: string;
    createdBy?: string;
    createdAt: string;
    updatedAt: string;
}

export interface SalesTarget {
    id: string;
    planId?: string;
    title: string;
    periodType: 'ANNUAL' | 'SEASONAL' | 'MONTHLY';
    periodLabel: string; // e.g. '1405' or 'بهار 1405' or 'مرداد 1405'
    carModel?: string; // Empty / 'ALL' means all models
    channelName?: string; // Empty / 'ALL' means all channels
    targetUnits: number;
    targetRevenue: number; // Tomans
    responsibleOwner?: string;
    notes?: string;
    createdAt: string;
    updatedAt: string;
}

export interface TargetMarket {
    id: string;
    name: string;
    segmentType: string; // e.g., 'مصرف‌کننده نهایی', 'سرمایه‌گذار', 'سازمانی / ناوگان', 'خرید اقساطی'
    targetRegions: string; // Provinces / Cities
    ageIncomeProfile: string;
    preferredCarModels: string[];
    preferredChannels: string[];
    valueProposition: string;
    priority: 'HIGH' | 'MEDIUM' | 'LOW';
    notes?: string;
    createdAt: string;
    updatedAt: string;
}

export interface AdChannel {
    id: string;
    name: string;
    platformCategory: 'SOCIAL' | 'CLASSIFIEDS' | 'WEBSITE' | 'MESSENGER' | 'SMS' | 'SHOWROOM' | 'REFERRAL' | 'OTHER';
    sourceKeywords: string[]; // Matches User.reference values for attribution
    monthlyBudget: number;
    costModel: 'FIXED' | 'CPL' | 'CPC' | 'ORGANIC';
    ownerName?: string;
    handleOrUrl?: string;
    isActive: boolean;
    notes?: string;
    createdAt: string;
    updatedAt: string;
}

export interface PublishedContent {
    id: string;
    title: string;
    contentType: 'INSTAGRAM_POST' | 'INSTAGRAM_REEL' | 'INSTAGRAM_STORY' | 'TELEGRAM' | 'BALE' | 'WHATSAPP' | 'WEBSITE_ARTICLE' | 'DIVAR_AD' | 'SMS' | 'VIDEO' | 'OTHER';
    channelId?: string;
    channelName: string;
    campaignId?: number;
    campaignTitle?: string;
    carModel?: string;
    publishDate: string; // Jalali YYYY/MM/DD
    publishTime?: string; // HH:mm
    status: 'SCHEDULED' | 'PUBLISHED' | 'ARCHIVED';
    contentUrl?: string;
    summary?: string;
    viewsCount?: number;
    leadsCount?: number;
    author: string;
    createdAt: string;
    updatedAt: string;
}

export interface WeeklyDigitalReport {
    id: string;
    weekTitle: string; // e.g., 'هفته سوم شهریور ۱۴۰۵'
    weekStartDate: string; // Jalali YYYY/MM/DD
    weekEndDate: string; // Jalali YYYY/MM/DD
    updatedChannels: string[]; // ['وب‌سایت نمایندگی', 'صفحه بخشنامه‌ها و قیمت روز', 'اینستاگرام', ...]
    websiteUpdated: boolean;
    socialUpdated: boolean;
    updatesChecklist: string[]; // ['به‌روزرسانی قیمت روز', 'درج بخشنامه‌های فروش', ...]
    summary: string;
    publishedLinks?: string;
    trafficOrFollowerDelta?: string;
    nextWeekPlan?: string;
    status: 'DRAFT' | 'SUBMITTED' | 'REVIEWED';
    author: string;
    createdAt: string;
    updatedAt: string;
}

// --- 7.5 Customer Requests, Complaints & Configurable Surveys Types ---

export type CustomerTicketType = 'REQUEST' | 'COMPLAINT';
export type CustomerTicketStatus = 'OPEN' | 'IN_PROGRESS' | 'WAITING_CUSTOMER' | 'RESOLVED' | 'CLOSED';
export type CustomerTicketPriority = 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL';

export interface CustomerRequestComplaint {
    id: string;
    ticketCode: string;
    type: CustomerTicketType;
    category: string;
    priority: CustomerTicketPriority;
    status: CustomerTicketStatus;
    userId?: number;
    customerName: string;
    customerNumber: string;
    carModel?: string;
    subject: string;
    description: string;
    assigneeName: string;
    responseDeadlineDate: string; // Jalali YYYY/MM/DD or ISO
    responseDeadlineTime?: string; // HH:mm
    responseDeadlineMs: number | null;
    resolutionOutcome?: string;
    resolvedAt?: string;
    resolvedAtMs?: number | null;
    resolvedBy?: string;
    satisfactionScore?: number | null; // 0 to 10
    satisfactionNote?: string;
    createdBy: string;
    createdAt: string;
    createdAtMs: number;
    updatedAt: string;
}

export type SurveyQuestionType = 'scale_0_10' | 'yes_no' | 'single_choice' | 'text';

export interface SurveyQuestionConfig {
    id: string;
    text: string;
    type: SurveyQuestionType;
    options?: string[];
    required: boolean;
    enabled: boolean;
    metricKey?: string; // e.g. 'q1Speed'..'q6Facilities', 'regQ1'..'regQ5'
}

export interface SurveyTemplate {
    id: string;
    kind: 'registration' | 'delivery' | 'custom';
    title: string;
    description: string;
    enabled: boolean;
    isSystem?: boolean;
    questions: SurveyQuestionConfig[];
    updatedAt: string;
}

export interface SmsCampaignReport {
    id: number | string;
    code: string;
    title: string;
    messageText: string;
    partCount: number;
    requestedTime: string;
    sentTime: string;
    requestedCount: number;
    sentCount: number;
    unsentCount: number;
    notes?: string;
    senderNumber: string;
}

export interface SmsCampaignRecipientReport {
    id: string;
    recipientNumber: string; // شماره گیرنده
    sentAt: string; // تاریخ و ساعت
    sendStatus: string; // وضعیت ارسال
    deliveryStatus: string; // وضعیت تحویل
    trackingCode: string; // کد ارسال (smsc_...)
    campaignCode: string; // کد اوپراتور / کد کمپین پیامکی
    notes?: string;
    createdAt?: string;
}

export interface GscMetricRow {
    label: string;
    clicks: number;
    impressions: number;
    ctr: number; // percentage e.g. 4.25 for 4.25%
    position: number;
}

export interface GscDateRow {
    date: string;
    clicks: number;
    impressions: number;
    ctr: number;
    position: number;
}

export interface GscFilterMeta {
    filter: string;
    value: string;
}

export interface GscReportUpload {
    id: string;
    title: string;
    fileName: string;
    uploadedAt: string;
    uploadedBy?: string;
    siteUrl?: string;
    dateRangeLabel?: string;
    filters: GscFilterMeta[];
    totals: {
        clicks: number;
        impressions: number;
        avgCtr: number;
        avgPosition: number;
    };
    dates: GscDateRow[];
    queries: GscMetricRow[];
    pages: GscMetricRow[];
    devices: GscMetricRow[];
    countries: GscMetricRow[];
    searchAppearances: GscMetricRow[];
    notes?: string;
}

// --- Organizational Chart & Activity / Timesheet Management ---

export type OrgEmploymentType = 'FULL_TIME' | 'PART_TIME' | 'CONTRACT' | 'INTERN';

export interface OrgChartNode {
    id: string;
    parentId: string | null;
    positionTitle: string; // سمت سازمانی
    positionCode?: string; // کد سمت استاندارد
    department: string; // واحد / دپارتمان
    level: number; // 1 (viewer) .. 10 (CEO / Super Admin)
    staffUserId?: number | string | null;
    username?: string; // نام کاربری متصل
    fullName?: string; // نام و نام خانوادگی متصل
    roleTitle?: string;
    roleId?: string;
    mobile?: string;
    color: string; // sky | indigo | emerald | amber | rose | purple | teal | slate
    employmentType: OrgEmploymentType;
    weeklyCapacityHours: number; // استاندارد قانون کار ایران: ۴۴ ساعت
    quickTaskPresets: string[]; // برچسب‌های فعالیت سریع ویژه این سمت
    isVacant?: boolean;
    notes?: string;
    createdAt: string;
    updatedAt: string;
}

export type ActivityProjectCategory =
    | 'OPERATIONAL'
    | 'PROJECT'
    | 'CAMPAIGN'
    | 'MISSION'
    | 'SUPPORT'
    | 'IMPROVEMENT';

export interface ActivityProject {
    id: string;
    code: string;
    name: string;
    department: string;
    category: ActivityProjectCategory;
    budgetHours: number;
    status: 'ACTIVE' | 'PAUSED' | 'COMPLETED';
    color: string;
    ownerUsername?: string;
    description?: string;
    createdAt: string;
    updatedAt: string;
}

export type ActivityTaskType =
    | 'DAILY_DUTY'
    | 'ASSIGNED_TASK'
    | 'MISSION'
    | 'PROJECT_MILESTONE'
    | 'MEETING';

export type ActivityTaskStatus = 'TODO' | 'IN_PROGRESS' | 'REVIEW' | 'DONE' | 'BLOCKED';
export type ActivityTaskPriority = 'LOW' | 'MEDIUM' | 'HIGH' | 'URGENT';

export interface ActivityTask {
    id: string;
    code: string;
    title: string;
    description?: string;
    projectId: string;
    department: string;
    taskType: ActivityTaskType;
    priority: ActivityTaskPriority;
    status: ActivityTaskStatus;
    assigneeUsername: string;
    assigneeFullName: string;
    assigneePosition?: string;
    assignedByUsername?: string;
    assignedByFullName?: string;
    assignedDateJalali: string; // jYYYY/jMM/jDD
    dueDateJalali?: string; // jYYYY/jMM/jDD
    estimatedMinutes: number;
    createdAt: string;
    updatedAt: string;
}

export type ActivityLogType = 'TASK' | 'MISSION' | 'MEETING' | 'SUPPORT' | 'FOLLOW_UP';
export type ActivityWorkLocation = 'ONSITE' | 'FIELD_MISSION' | 'REMOTE';
export type ActivityApprovalStatus = 'APPROVED' | 'PENDING' | 'REVISION_NEEDED';

export interface ActivityLogEntry {
    id: string;
    taskId?: string;
    taskCode?: string;
    taskTitle: string;
    projectId: string;
    department: string;
    activityType: ActivityLogType;
    username: string;
    fullName: string;
    positionTitle?: string;
    dateJalali: string; // jYYYY/jMM/jDD
    startTime?: string; // HH:mm
    endTime?: string; // HH:mm
    durationMinutes: number; // دقیق بر حسب دقیقه برای محاسبه دقیق نفر-ساعت
    workLocation: ActivityWorkLocation;
    isOvertime?: boolean;
    status: 'COMPLETED' | 'IN_PROGRESS' | 'NEEDS_FOLLOWUP';
    approvalStatus: ActivityApprovalStatus;
    approvedByUsername?: string;
    approvedAt?: string;
    note?: string;
    source?: 'MANUAL' | 'VOIP_AUTO';
    voipCallCount?: number;
    voipTalkSeconds?: number;
    createdAt: string;
    updatedAt: string;
}
