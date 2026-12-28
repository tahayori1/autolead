import type { SurveyTemplate, SurveyQuestionConfig } from '../types';
import { syncCollectionToMysql } from '../services/mysqlAppStoreClient';

const SURVEY_TEMPLATES_STORAGE_KEY = 'autolead_survey_templates_v1';
export const SURVEY_TEMPLATES_UPDATED_EVENT = 'autolead_survey_templates_updated';

const emitTemplatesUpdated = () => {
    try {
        window.dispatchEvent(new Event(SURVEY_TEMPLATES_UPDATED_EVENT));
    } catch {
        // ignore
    }
};

export const DEFAULT_SURVEY_TEMPLATES: SurveyTemplate[] = [
    {
        id: 'tpl_registration_default',
        kind: 'registration',
        title: 'نظرسنجی ثبت‌نام / خرید خودرو',
        description: 'ارزیابی نحوه آشنایی، مشاوره پیش از خرید، ثبت‌نام و برخورد پرسنل پذیرش',
        enabled: true,
        isSystem: true,
        updatedAt: new Date().toISOString(),
        questions: [
            {
                id: 'reg_q1',
                metricKey: 'regQ1',
                text: '۱. ثبت نام شما به صورت اینترنتی بوده یا حضوری؟',
                type: 'single_choice',
                options: ['اینترنتی (خودتان در منزل / کافی نت)', 'حضوری'],
                required: true,
                enabled: true,
            },
            {
                id: 'reg_q2',
                metricKey: 'regQ2',
                text: '۲. قبل از ثبت نام از چه طریقی با ما آشنا شدید؟',
                type: 'text',
                required: true,
                enabled: true,
            },
            {
                id: 'reg_q3',
                metricKey: 'regQ3',
                text: '۳. قبل از ثبت نام از کارشناس های ما مشاوره گرفتید؟',
                type: 'yes_no',
                options: ['بله مشاوره گرفتم', 'خیر مستقیم ثبت نام کردم'],
                required: true,
                enabled: true,
            },
            {
                id: 'reg_q4',
                metricKey: 'regQ4',
                text: '۴. تکمیل مدارک شما توسط کدام کارشناس انجام شد؟',
                type: 'text',
                required: true,
                enabled: true,
            },
            {
                id: 'reg_q5',
                metricKey: 'regQ5',
                text: '۵. آیا از برخورد پرسنل و مراحل ثبت نام راضی بودید؟',
                type: 'yes_no',
                options: ['بله راضی بودم', 'خیر ناراضی بودم'],
                required: true,
                enabled: true,
            },
        ],
    },
    {
        id: 'tpl_delivery_default',
        kind: 'delivery',
        title: 'فرم نظرسنجی تحویل خودرو (مقیاس ۰ تا ۱۰)',
        description: 'سنجش ۶ شاخص اصلی رضایت مشتری هنگام تحویل خودرو با امتیازدهی ۰ تا ۱۰',
        enabled: true,
        isSystem: true,
        updatedAt: new Date().toISOString(),
        questions: [
            {
                id: 'del_q1',
                metricKey: 'q1Speed',
                text: '۱. رضایت از سرعت خدمات نمایندگی',
                type: 'scale_0_10',
                required: true,
                enabled: true,
            },
            {
                id: 'del_q2',
                metricKey: 'q2Process',
                text: '۲. رضایت از فرایند تحویل خودرو (مدارک، زمان، توضیحات هنگام تحویل)',
                type: 'scale_0_10',
                required: true,
                enabled: true,
            },
            {
                id: 'del_q3',
                metricKey: 'q3Staff',
                text: '۳. رضایت از برخورد و پاسخگویی پرسنل نمایندگی',
                type: 'scale_0_10',
                required: true,
                enabled: true,
            },
            {
                id: 'del_q4',
                metricKey: 'q4Quality',
                text: '۴. رضایت از سلامت و کیفیت خودرو تحویل‌شده',
                type: 'scale_0_10',
                required: true,
                enabled: true,
            },
            {
                id: 'del_q5',
                metricKey: 'q5Info',
                text: '۵. رضایت از اطلاع‌رسانی نمایندگی (تماس‌ها، پیامک‌ها و توضیحات)',
                type: 'scale_0_10',
                required: true,
                enabled: true,
            },
            {
                id: 'del_q6',
                metricKey: 'q6Facilities',
                text: '۶. رضایت از امکانات رفاهی نمایندگی (اتاق انتظار، نوشیدنی، پارکینگ)',
                type: 'scale_0_10',
                required: true,
                enabled: true,
            },
        ],
    },
];

export const getSurveyTemplates = (): SurveyTemplate[] => {
    try {
        const raw = localStorage.getItem(SURVEY_TEMPLATES_STORAGE_KEY);
        if (!raw) return DEFAULT_SURVEY_TEMPLATES;
        const parsed = JSON.parse(raw);
        if (!Array.isArray(parsed) || parsed.length === 0) return DEFAULT_SURVEY_TEMPLATES;
        // Guarantee system templates always exist even if old storage lacked one
        const hasReg = parsed.some((t: SurveyTemplate) => t.kind === 'registration');
        const hasDel = parsed.some((t: SurveyTemplate) => t.kind === 'delivery');
        const merged = [...parsed];
        if (!hasReg) merged.unshift(DEFAULT_SURVEY_TEMPLATES[0]);
        if (!hasDel) merged.splice(1, 0, DEFAULT_SURVEY_TEMPLATES[1]);
        return merged;
    } catch {
        return DEFAULT_SURVEY_TEMPLATES;
    }
};

export const saveSurveyTemplates = (templates: SurveyTemplate[]): SurveyTemplate[] => {
    try {
        localStorage.setItem(SURVEY_TEMPLATES_STORAGE_KEY, JSON.stringify(templates));
        syncCollectionToMysql('crm_survey_templates', templates);
        emitTemplatesUpdated();
    } catch (e) {
        console.error('Failed saving survey templates:', e);
    }
    return templates;
};

export const saveSingleSurveyTemplate = (template: SurveyTemplate): SurveyTemplate[] => {
    const list = getSurveyTemplates();
    const idx = list.findIndex((t) => t.id === template.id);
    const updated: SurveyTemplate = { ...template, updatedAt: new Date().toISOString() };
    const next = idx >= 0 ? list.map((t) => (t.id === template.id ? updated : t)) : [...list, updated];
    return saveSurveyTemplates(next);
};

export const deleteCustomSurveyTemplate = (id: string): SurveyTemplate[] => {
    const list = getSurveyTemplates().filter((t) => t.id !== id || t.isSystem);
    return saveSurveyTemplates(list);
};

export const resetDefaultSurveyTemplates = (): SurveyTemplate[] => {
    const customOnly = getSurveyTemplates().filter((t) => !t.isSystem && t.kind === 'custom');
    const next = [
        ...DEFAULT_SURVEY_TEMPLATES.map((t) => ({
            ...t,
            questions: t.questions.map((q) => ({ ...q })),
            updatedAt: new Date().toISOString(),
        })),
        ...customOnly,
    ];
    return saveSurveyTemplates(next);
};

export const createBlankQuestion = (type: SurveyQuestionConfig['type'] = 'scale_0_10'): SurveyQuestionConfig => ({
    id: `q_${Date.now()}_${Math.floor(Math.random() * 1000)}`,
    text: '',
    type,
    options: type === 'single_choice' ? ['گزینه ۱', 'گزینه ۲'] : undefined,
    required: true,
    enabled: true,
});
