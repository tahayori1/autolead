import { SmsCampaignReport } from '../types';

export const SMS_CAMPAIGNS_UPDATED_EVENT = 'sms_campaigns_updated_event';

const STORAGE_KEY = 'autolead_sms_campaign_reports_v1';

const INITIAL_SMS_CAMPAIGNS: SmsCampaignReport[] = [
    { id: 7210131, code: '7210131', title: 'حواله', messageText: 'از ایران خودرو جا موندی؟ فرصت حواله ایگل از دست نده 07191690906 لغو۱۱', partCount: 1, requestedTime: '۱۴۰۵/۰۹/۲۱ ۱۴:۰۸', sentTime: '۱۴۰۵/۰۹/۲۱ ۱۴:۰۹', requestedCount: 19698, sentCount: 19698, unsentCount: 0, notes: '', senderNumber: '2170002104' },
    { id: 7207622, code: '7207622', title: 'بیعانه', messageText: 'ساعت ۱۳ امروز با واریز بیعانه حواله ایگل رزرو کنید ۰۷۱۹۱۶۹۰۹۰۶ لغو۱۱', partCount: 1, requestedTime: '۱۴۰۵/۰۹/۱۹ ۰۹:۵۵', sentTime: '۱۴۰۵/۰۹/۱۹ ۰۹:۵۹', requestedCount: 3225, sentCount: 3225, unsentCount: 0, notes: '', senderNumber: '2170002104' },
    { id: 7204305, code: '7204305', title: 'حواله ایگل', messageText: 'ایگل حواله کارخانه نقدی سند بنام سرمایه گذاری حسینی 07191690906 لغو۱۱', partCount: 1, requestedTime: '۱۴۰۵/۰۹/۱۷ ۰۹:۲۷', sentTime: '۱۴۰۵/۰۹/۱۷ ۰۹:۳۰', requestedCount: 19619, sentCount: 19619, unsentCount: 0, notes: '', senderNumber: '2170002104' },
    { id: 7202469, code: '7202469', title: 'حواله ایگل', messageText: 'موجودی امروز اکس۵ تی۹ ایگل جی۴ کرمان موتور حسینی 07191690906 لغو۱۱', partCount: 1, requestedTime: '۱۴۰۵/۰۹/۱۶ ۱۰:۱۴', sentTime: '۱۴۰۵/۰۹/۱۶ ۱۰:۱۸', requestedCount: 3126, sentCount: 3126, unsentCount: 0, notes: '', senderNumber: '2170002104' },
    { id: 7198706, code: '7198706', title: 'حواله', messageText: 'فروش حواله ایگل با قیمت قبلی فقط امروز 07191690906 حسینی خودرو لغو۱۱', partCount: 1, requestedTime: '۱۴۰۵/۰۹/۱۴ ۱۰:۰۸', sentTime: '۱۴۰۵/۰۹/۱۴ ۱۰:۱۶', requestedCount: 19487, sentCount: 19487, unsentCount: 0, notes: '', senderNumber: '2170002104' },
    { id: 7193592, code: '7193592', title: 'ایگل نقد و اقساط', messageText: '۵۰۰ میلیون وام خرید فقط امروز J7 X5 ایگل J4 T9 07191690906 لغو۱۱', partCount: 1, requestedTime: '۱۴۰۵/۰۹/۱۰ ۱۰:۲۶', sentTime: '۱۴۰۵/۰۹/۱۰ ۱۰:۲۸', requestedCount: 19412, sentCount: 19412, unsentCount: 0, notes: '', senderNumber: '2170002104' },
    { id: 7191583, code: '7191583', title: 'حواله ایگل', messageText: 'حواله ایگل سند به نام شما از بازار جا نمانید ۰۷۱۹۱۶۹۰۹۰۶ لغو۱۱', partCount: 1, requestedTime: '۱۴۰۵/۰۹/۰۹ ۱۱:۰۱', sentTime: '۱۴۰۵/۰۹/۰۹ ۱۱:۰۲', requestedCount: 2860, sentCount: 2860, unsentCount: 0, notes: '', senderNumber: '2170002104' },
    { id: 7179776, code: '7179776', title: 'پیامک بلک فرایدی', messageText: 'کمسیون صفر ویژه بلک‌فرایدی حسینی خودرو ایگل، جی۴ 07191690906 لغو۱۱', partCount: 1, requestedTime: '۱۴۰۵/۰۹/۰۴ ۰۹:۲۳', sentTime: '۱۴۰۵/۰۹/۰۴ ۰۹:۲۵', requestedCount: 19339, sentCount: 19339, unsentCount: 0, notes: '', senderNumber: '2170002104' },
    { id: 7174936, code: '7174936', title: 'تبلیغ امروز', messageText: 'طلا ریخت؟ فرصت سرمایه گذاری و کسب سود حواله ایگل 07191690906 لغو۱۱', partCount: 1, requestedTime: '۱۴۰۵/۰۹/۰۲ ۰۹:۴۷', sentTime: '۱۴۰۵/۰۹/۰۲ ۰۹:۵۰', requestedCount: 19296, sentCount: 19296, unsentCount: 0, notes: '', senderNumber: '2170002104' },
    { id: 7173121, code: '7173121', title: 'حل شد یا داستانه هنوز', messageText: 'موجودی صفر و کارکرده ایگل جی۴ اکس۵ تی۸ تی۹ جی۷ 07191690906 لغو۱۱', partCount: 1, requestedTime: '۱۴۰۵/۰۹/۰۱ ۱۲:۱۶', sentTime: '۱۴۰۵/۰۹/۰۱ ۱۲:۲۰', requestedCount: 198, sentCount: 198, unsentCount: 0, notes: '', senderNumber: '2170002104' }
];

export const getSmsCampaignReports = (): SmsCampaignReport[] => {
    try {
        const raw = localStorage.getItem(STORAGE_KEY);
        if (!raw) {
            localStorage.setItem(STORAGE_KEY, JSON.stringify(INITIAL_SMS_CAMPAIGNS));
            return INITIAL_SMS_CAMPAIGNS;
        }
        return JSON.parse(raw);
    } catch {
        return INITIAL_SMS_CAMPAIGNS;
    }
};

export const saveSmsCampaignReports = (reports: SmsCampaignReport[]): void => {
    try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(reports));
        window.dispatchEvent(new Event(SMS_CAMPAIGNS_UPDATED_EVENT));
    } catch (e) {
        console.error('Failed to save SMS campaign reports', e);
    }
};

export const addSmsCampaignReport = (report: Omit<SmsCampaignReport, 'id'>): SmsCampaignReport => {
    const list = getSmsCampaignReports();
    const newId = Date.now();
    const newReport: SmsCampaignReport = {
        ...report,
        id: newId,
        code: report.code || String(newId)
    };
    const updated = [newReport, ...list];
    saveSmsCampaignReports(updated);
    return newReport;
};

export const updateSmsCampaignReport = (id: number | string, updatedFields: Partial<SmsCampaignReport>): void => {
    const list = getSmsCampaignReports();
    const updated = list.map(item => item.id == id ? { ...item, ...updatedFields } : item);
    saveSmsCampaignReports(updated);
};

export const deleteSmsCampaignReport = (id: number | string): void => {
    const list = getSmsCampaignReports();
    const updated = list.filter(item => item.id != id);
    saveSmsCampaignReports(updated);
};

export const parseCsvToSmsCampaigns = (csvText: string): SmsCampaignReport[] => {
    const lines = csvText.split(/\r?\n/).filter(line => line.trim().length > 0);
    if (lines.length <= 1) return [];

    const results: SmsCampaignReport[] = [];
    for (let i = 1; i < lines.length; i++) {
        const line = lines[i];
        const row: string[] = [];
        let inQuotes = false;
        let currentValue = '';
        
        for (let j = 0; j < line.length; j++) {
            const char = line[j];
            if (char === '"') {
                inQuotes = !inQuotes;
            } else if (char === ',' && !inQuotes) {
                row.push(currentValue.trim());
                currentValue = '';
            } else {
                currentValue += char;
            }
        }
        row.push(currentValue.trim());

        if (row.length >= 2) {
            const code = row[0] || String(Date.now() + i);
            const title = row[1] || 'بدون عنوان';
            const messageText = row[2] || '';
            const partCount = Number(row[3]) || 1;
            const requestedTime = row[4] || '';
            const sentTime = row[5] || '';
            const requestedCount = Number(row[6]) || 0;
            const sentCount = Number(row[7]) || 0;
            const unsentCount = Number(row[8]) || 0;
            const notes = row[9] || '';
            const senderNumber = row[10] || '2170002104';

            results.push({
                id: code || Date.now() + i,
                code,
                title,
                messageText,
                partCount,
                requestedTime,
                sentTime,
                requestedCount,
                sentCount,
                unsentCount,
                notes,
                senderNumber
            });
        }
    }
    return results;
};

export const exportSmsCampaignsToCsv = (reports: SmsCampaignReport[]): void => {
    const headers = ['کد ارسال', 'عنوان ارسال', 'متن پیامک', 'تعداد بخش', 'زمان ارسال درخواستی', 'زمان ارسال', 'تعداد درخواستی', 'ارسال شده', 'ارسال نشده', 'توضیحات', 'فرستنده'];
    const rows = reports.map(r => [
        r.code,
        `"${(r.title || '').replace(/"/g, '""')}"`,
        `"${(r.messageText || '').replace(/"/g, '""')}"`,
        r.partCount,
        `"${r.requestedTime}"`,
        `"${r.sentTime}"`,
        r.requestedCount,
        r.sentCount,
        r.unsentCount,
        `"${(r.notes || '').replace(/"/g, '""')}"`,
        `"${r.senderNumber}"`
    ]);

    const csvContent = [
        headers.join(','),
        ...rows.map(row => row.join(','))
    ].join('\n');

    const blob = new Blob([new Uint8Array([0xEF, 0xBB, 0xBF]), csvContent], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `sms_campaign_reports_${new Date().toISOString().slice(0, 10)}.csv`;
    link.click();
    URL.revokeObjectURL(url);
};
