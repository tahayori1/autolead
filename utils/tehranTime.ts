export const formatTehranTime = (
    val?: string | number | Date | null,
    options: Intl.DateTimeFormatOptions = { hour: '2-digit', minute: '2-digit', second: '2-digit' }
): string => {
    if (!val) return '';
    try {
        const d =
            typeof val === 'object' && val instanceof Date
                ? val
                : new Date(
                      typeof val === 'string' && !val.endsWith('Z') && !val.includes('+') && !val.includes('-')
                          ? val.replace(' ', 'T') + 'Z'
                          : val
                  );
        if (isNaN(d.getTime())) return String(val);
        return d.toLocaleTimeString('fa-IR', { timeZone: 'Asia/Tehran', ...options });
    } catch {
        return String(val);
    }
};

export const formatTehranDateTime = (val?: string | number | Date | null): string => {
    if (!val) return '—';
    try {
        const d =
            typeof val === 'object' && val instanceof Date
                ? val
                : new Date(
                      typeof val === 'string' && !val.endsWith('Z') && !val.includes('+') && !val.includes('-')
                          ? val.replace(' ', 'T') + 'Z'
                          : val
                  );
        if (isNaN(d.getTime())) return String(val);
        return d.toLocaleString('fa-IR', {
            timeZone: 'Asia/Tehran',
            year: 'numeric',
            month: '2-digit',
            day: '2-digit',
            hour: '2-digit',
            minute: '2-digit',
        });
    } catch {
        return String(val);
    }
};

export const formatTehranDate = (val?: string | number | Date | null): string => {
    if (!val) return '';
    try {
        const d =
            typeof val === 'object' && val instanceof Date
                ? val
                : new Date(
                      typeof val === 'string' && !val.endsWith('Z') && !val.includes('+') && !val.includes('-')
                          ? val.replace(' ', 'T') + 'Z'
                          : val
                  );
        if (isNaN(d.getTime())) return String(val);
        return d.toLocaleDateString('fa-IR', { timeZone: 'Asia/Tehran' });
    } catch {
        return String(val);
    }
};

export const getTehranCurrentTimeStr = (): string => {
    try {
        const now = new Date();
        return now.toLocaleTimeString('fa-IR', {
            timeZone: 'Asia/Tehran',
            hour: '2-digit',
            minute: '2-digit',
            hour12: false,
        });
    } catch {
        const now = new Date();
        return `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
    }
};

export const getTehranCurrentDateStr = (): string => {
    try {
        const now = new Date();
        return now.toLocaleDateString('fa-IR', { timeZone: 'Asia/Tehran' });
    } catch {
        return new Date().toLocaleDateString('fa-IR');
    }
};
