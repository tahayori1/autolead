export type BankLetterType = 'CORPORATE' | 'PERSONAL';
export type BankAccountType = 'COMPANY' | 'INDIVIDUAL';
export type BankLetterStatus = 'DRAFT' | 'ISSUED' | 'PRINTED';
export type DocumentPaperSize = 'A4' | 'A5';

export interface SavedBankAccount {
    id: string;
    accountHolderName: string; // e.g. شرکت حسینی خودرو شیراز / امیر رضا محمدی پیراهی
    shebaNumber: string; // 24 digits e.g. 590130100000000358157511 or with IR prefix
    bankName: string; // e.g. بانک رفاه کارگران، بانک سینا، بانک ملت
    bankCode?: string; // 3 digit code e.g. 013, 059, 012
    accountType: BankAccountType; // COMPANY or INDIVIDUAL
    accountNumber?: string;
    branchName?: string;
    isDefault?: boolean;
    description?: string;
    createdAt?: string;
}

export interface BankLetter {
    id: string;
    letterNumber: string; // شماره نامه e.g. 1405/KM2606/1042
    letterDate: string; // تاریخ صدور e.g. 1405/06/15
    letterType: BankLetterType; // شرکتی یا شخصی
    
    // Addressee (بانک مقصد)
    destinationBankName: string; // e.g. بانک ملی، بانک ملت، بانک صادرات
    destinationBranchName?: string; // e.g. شعبه مرکزی شیراز

    // Customer / Introducee (شخص معرفی شده)
    customerTitle: string; // خانم / آقای / شرکت / مدیریت محترم
    customerName: string; // e.g. نوش آفرین گورنگی، زهرا غفاریان
    customerNationalCode: string; // کد ملی ۱۰ رقمی

    // Financial
    amountRials: number; // مبلغ به ریال e.g. 25000000000
    amountWords?: string; // مبلغ به حروف
    paymentMethod: string; // حواله ساتنا / حواله پایا / واریز نقدی / چک رمزدار بانکی

    // Beneficiary Account (حساب مقصد واریز)
    shebaNumber: string; // شماره شبا ۲۴ رقمی
    beneficiaryBankName: string; // نام بانک شبا (e.g. بانک رفاه کارگران، بانک سینا، بانک ملت)
    accountHolderName: string; // نام صاحب حساب بنام ... (شرکت حسینی خودرو شیراز / شخص)
    accountHolderType: BankAccountType;

    // Vehicle Details (مشخصات خودرو)
    carModel: string; // e.g. KMC eagle, BAC X3 pro, KMC J7, KMC T8, KMC X5, KMC A5
    carModelYear: string; // e.g. 1405, 1404
    carColor: string; // e.g. سفید، مشکی، خاکستری طوسی

    // Dealership & Sign-off
    dealershipName: string; // نمایندگی ۲۶۰۶ کرمان موتور (شرکت حسینی خودرو شیراز)
    signatoryTitle?: string; // مدیریت نمایندگی ۲۶۰۶ کرمان موتور

    notes?: string;
    status: BankLetterStatus;
    createdBy?: string;
    createdAt: string;
    updatedAt?: string;
}

export interface ShebaValidationResult {
    isValid: boolean;
    rawDigits: string;
    formattedSheba: string;
    fullIban: string;
    bankInfo: {
        code: string;
        name: string;
        logoName?: string;
        themeColor?: string;
    } | null;
    errorMessage?: string;
}

export interface NationalCodeValidationResult {
    isValid: boolean;
    cleanCode: string;
    errorMessage?: string;
    cityHint?: string;
}

export interface PostalCodeValidationResult {
    isValid: boolean;
    cleanCode: string;
    formattedCode: string;
    provinceHint?: string;
    errorMessage?: string;
}

export interface MobileValidationResult {
    isValid: boolean;
    cleanNumber: string;
    formattedNumber: string;
    operatorName?: string;
    operatorColor?: string;
    errorMessage?: string;
}

export interface IranianPlateParts {
    part1: string; // 2 digits (e.g. "12")
    letter: string; // Persian letter (e.g. "ل" or "ب")
    part2: string; // 3 digits (e.g. "345")
    iranCode: string; // 2 digits (e.g. "63")
    isZeroOrFree?: boolean; // پلاک صفر یا فاقد پلاک
    freeText?: string;
}

export interface PlateValidationResult {
    isValid: boolean;
    formattedPlate: string;
    plateType: 'NATIONAL_PRIVATE' | 'NATIONAL_COMMERCIAL' | 'TAXI' | 'GOVERNMENT' | 'ZERO_KM' | 'TEMPORARY' | 'CUSTOM';
    provinceHint?: string;
    parts?: IranianPlateParts;
    errorMessage?: string;
}

// --- قرارداد صلح خودرو (Vehicle Peace Agreement) ---
export interface CarPeaceContract {
    id: string;
    contractNumber: string; // شماره قرارداد صلح e.g. 1405/PC/1001
    contractDate: string; // تاریخ صلحنامه e.g. 1405/06/22
    transactionTime: string; // ساعت انجام معامله e.g. 11:30

    // مصالح (First Party / Releasor)
    releasorName: string; // شرکت تضامنی حسینی خودرو شیراز به نمایندگی خانم حسینی
    releasorNationalId: string; // 14012274787
    releasorAddress: string; // شیراز، چهارراه بنفشه، روبروی کوچه 18 استقلال
    releasorPostalCode: string; // 7173714734
    releasorPhone: string; // 09370518538

    // متصالح (Second Party / Releasee)
    releaseeTitle: string; // آقای / خانم
    releaseeName: string; // نام و نام خانوادگی
    releaseeFatherName: string; // فرزند
    releaseeIdNumber: string; // شماره شناسنامه
    releaseeIssuePlace: string; // صادره از
    releaseeNationalCode: string; // کد ملی (۱۰ رقم)
    releaseeAddress: string; // آدرس
    releaseePostalCode: string; // کد پستی (۱۰ رقم)
    releaseePhone: string; // شماره تلفن همراه

    // مورد صلح (Vehicle Subject)
    carModel: string; // یک دستگاه خودروی ...
    chassisNumber: string; // شماره شاسی
    plateNumber: string; // شماره پلاک انتظامی
    modelYear: string; // مدل e.g. 1405
    color: string; // رنگ e.g. سفید

    // مبلغ مورد صلح و پرداخت
    totalAmountRials: number; // مبلغ مورد صلح به ریال
    paidAmountRials: number; // مبلغ واریز شده به ریال
    trackingNumber: string; // شماره پیگیری واریز

    // اطلاعات حساب بانکی متصالح (ماده ۵)
    releaseeAccountNumber: string; // شماره حساب متصالح
    releaseeShebaNumber: string; // شماره شبا متصالح
    releaseeBankName: string; // نام بانک متصالح

    notes?: string;
    status: 'DRAFT' | 'SIGNED' | 'ARCHIVED';
    createdAt: string;
    updatedAt?: string;
}

// --- 1. فرم پیش قرارداد (Pre-Contract Form) ---
export interface PreContractForm {
    id: string;
    contractNumber: string;
    contractDate: string;
    buyerTitle: string; // خانم / آقای
    buyerName: string;
    buyerFatherName: string;
    buyerNationalCode: string;
    carModel: string;
    modelYear: string;
    color: string;
    totalPriceRials: number;
    prepaymentRials: number;
    remainingPaymentDate: string;
    status: 'DRAFT' | 'SIGNED';
    createdAt: string;
    updatedAt?: string;
}

// --- 2. فرم تایید نهایی حواله (Remittance Final Approval Form) ---
export interface RemittanceApprovalForm {
    id: string;
    formNumber: string;
    formDate: string;
    // 1. مشخصات خودرو
    carModel: string;
    color: string;
    deliveryTime: string;
    // 2. اطلاعات مشتری
    customerName: string;
    customerNationalCode: string;
    customerPhone: string;
    // 3. کنترل وضعیت مالی (حسابداری)
    accCheckNoDebt: boolean;
    accCheckMatched: boolean;
    accCheckClear: boolean;
    totalAmountRials: number;
    paidAmountRials: number;
    remainingAmountRials: number;
    accountingManagerName: string;
    accountingDate: string;
    // 4. کنترل وضعیت فروش
    salesCheckCorrect: boolean;
    salesCheckInvoice: boolean;
    salesManagerName: string;
    salesDate: string;
    salesNotes: string;
    // 5. تایید مدیریت
    mgmtCheckSignatures: boolean;
    salesResponsibilityWith: string;
    status: 'DRAFT' | 'APPROVED';
    createdAt: string;
    updatedAt?: string;
}

// --- 3. قولنامه آزاد (Free-market Bill of Sale) ---
export interface FreeBillOfSale {
    id: string;
    contractNumber: string;
    contractDate: string;
    transactionTime: string;
    // فروشنده
    sellerTitle: string; // خانم / آقای
    sellerName: string;
    sellerFatherName: string;
    sellerIdNumber: string;
    sellerIssuePlace: string;
    sellerNationalCode: string;
    sellerAddress: string;
    sellerPostalCode: string;
    sellerPhone: string;
    // خریدار
    buyerTitle: string; // خانم / آقای
    buyerName: string;
    buyerFatherName: string;
    buyerIdNumber: string;
    buyerIssuePlace: string;
    buyerNationalCode: string;
    buyerAddress: string;
    buyerPostalCode: string;
    buyerPhone: string;
    // مورد معامله
    carModel: string;
    chassisNumber: string; // شماره بدنه
    color: string;
    plateNumber: string; // شماره شهربانی
    totalAmountRials: number;
    totalAmountDescription: string;
    deliveredDocuments: string;
    status: 'DRAFT' | 'SIGNED';
    createdAt: string;
    updatedAt?: string;
}

// --- پرونده یکپارچه اسناد و قراردادها (Unified Single-Entry Document Dossier) ---
export type DocumentCaseFormId =
    | 'PEACE_CONTRACT'
    | 'BANK_LETTER'
    | 'PRE_CONTRACT'
    | 'REMITTANCE_APPROVAL'
    | 'FREE_BILL_OF_SALE';

export interface DocumentDossier {
    id: string;
    dossierNumber: string; // شماره پرونده یکپارچه
    dossierDate: string; // تاریخ مشترک اسناد
    transactionTime: string; // ساعت معامله

    // شماره‌های اختصاصی هر فرم (به‌صورت خودکار تولید می‌شوند و قابل ویرایش‌اند)
    peaceContractNumber: string;
    bankLetterNumber: string;
    preContractNumber: string;
    remittanceFormNumber: string;
    freeBillNumber: string;

    // ۱. مشخصات مشترک مشتری / خریدار / متصالح
    customerTitle: string; // آقای / خانم
    customerName: string;
    customerFatherName: string;
    customerIdNumber: string; // شماره شناسنامه
    customerIssuePlace: string; // صادره از
    customerNationalCode: string;
    customerAddress: string;
    customerPostalCode: string;
    customerPhone: string;

    // اطلاعات بانکی مشتری (ماده ۵ قرارداد صلح)
    customerAccountNumber: string;
    customerShebaNumber: string;
    customerBankName: string;

    // ۲. مشخصات مشترک خودرو و تحویل
    carModel: string;
    modelYear: string;
    color: string;
    chassisNumber: string;
    plateNumber: string;
    deliveryTime: string;
    deliveredDocuments: string;

    // ۳. مشخصات مالی مشترک
    totalAmountRials: number; // ثمن معامله / مبلغ کل
    paidAmountRials: number; // مبلغ واریزی / پیش‌پرداخت
    trackingNumber: string; // شماره پیگیری واریز
    remainingPaymentDate: string; // موعد پرداخت الباقی (پیش‌قرارداد)
    totalAmountDescription: string; // شرح پرداخت (قولنامه آزاد)

    // ۴. اطلاعات اختصاصی نامه معرفی به بانک
    letterType: BankLetterType;
    destinationBankName: string;
    destinationBranchName: string;
    bankLetterAmountRials: number; // پیش‌فرض برابر مبلغ واریزی یا ثمن معامله، قابل تنظیم جداگانه
    paymentMethod: string;
    beneficiaryShebaNumber: string;
    beneficiaryBankName: string;
    beneficiaryAccountHolderName: string;
    beneficiaryAccountHolderType: BankAccountType;
    dealershipName: string;
    signatoryTitle: string;

    // ۵. اطلاعات مصالح (صلح‌نامه - شرکت تضامنی حسینی خودرو شیراز)
    releasorName: string;
    releasorNationalId: string;
    releasorAddress: string;
    releasorPostalCode: string;
    releasorPhone: string;

    // ۶. اطلاعات فروشنده (قولنامه آزاد)
    sellerTitle: string;
    sellerName: string;
    sellerFatherName: string;
    sellerIdNumber: string;
    sellerIssuePlace: string;
    sellerNationalCode: string;
    sellerAddress: string;
    sellerPostalCode: string;
    sellerPhone: string;

    // ۷. کنترل وضعیت حواله (حسابداری، فروش و مدیریت)
    accCheckNoDebt: boolean;
    accCheckMatched: boolean;
    accCheckClear: boolean;
    accountingManagerName: string;
    accountingDate: string;
    salesCheckCorrect: boolean;
    salesCheckInvoice: boolean;
    salesManagerName: string;
    salesDate: string;
    salesNotes: string;
    mgmtCheckSignatures: boolean;
    salesResponsibilityWith: string;

    // ۸. توضیحات و بندهای الحاقی مشترک
    notes: string;
    status: 'DRAFT' | 'COMPLETED';
    createdAt: string;
    updatedAt?: string;
    created_by?: string | null;
    created_by_name?: string | null;
    updated_by?: string | null;
    updated_by_name?: string | null;
    created_at?: string | null;
    updated_at?: string | null;
    edit_history?: Array<{
        username: string;
        fullName: string;
        action: 'create' | 'edit';
        at: string;
    }>;
}

