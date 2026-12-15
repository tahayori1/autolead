import React, { useState } from 'react';
import {
    X,
    Plus,
    Trash2,
    RotateCcw,
    Save,
    ArrowUp,
    ArrowDown,
    Sliders,
} from 'lucide-react';
import type { SurveyQuestionConfig, SurveyQuestionType, SurveyTemplate } from '../types';
import {
    createBlankQuestion,
    deleteCustomSurveyTemplate,
    getSurveyTemplates,
    resetDefaultSurveyTemplates,
    saveSurveyTemplates,
} from '../utils/surveyTemplatesStore';

interface QuestionnaireSettingsModalProps {
    isOpen: boolean;
    onClose: () => void;
    onSaved?: () => void;
}

const QUESTION_TYPE_LABELS: Record<SurveyQuestionType, string> = {
    scale_0_10: 'مقیاس عددی ۰ تا ۱۰',
    yes_no: 'بله / خیر',
    single_choice: 'چندگزینه‌ای (تک‌انتخابی)',
    text: 'متن آزاد',
};

export const QuestionnaireSettingsModal: React.FC<QuestionnaireSettingsModalProps> = ({
    isOpen,
    onClose,
    onSaved,
}) => {
    const [templates, setTemplates] = useState<SurveyTemplate[]>(() => getSurveyTemplates());
    const [selectedTemplateId, setSelectedTemplateId] = useState<string>(
        () => getSurveyTemplates()[1]?.id || getSurveyTemplates()[0]?.id || ''
    );

    if (!isOpen) return null;

    const currentTemplate = templates.find((t) => t.id === selectedTemplateId) || templates[0];

    const updateCurrentTemplate = (patch: Partial<SurveyTemplate>) => {
        if (!currentTemplate) return;
        setTemplates((prev) =>
            prev.map((t) =>
                t.id === currentTemplate.id ? { ...t, ...patch, updatedAt: new Date().toISOString() } : t
            )
        );
    };

    const updateQuestion = (qId: string, patch: Partial<SurveyQuestionConfig>) => {
        if (!currentTemplate) return;
        updateCurrentTemplate({
            questions: currentTemplate.questions.map((q) => (q.id === qId ? { ...q, ...patch } : q)),
        });
    };

    const moveQuestion = (idx: number, dir: -1 | 1) => {
        if (!currentTemplate) return;
        const targetIdx = idx + dir;
        if (targetIdx < 0 || targetIdx >= currentTemplate.questions.length) return;
        const next = [...currentTemplate.questions];
        const [item] = next.splice(idx, 1);
        next.splice(targetIdx, 0, item);
        updateCurrentTemplate({ questions: next });
    };

    const handleAddCustomTemplate = () => {
        const newTpl: SurveyTemplate = {
            id: `tpl_custom_${Date.now()}`,
            kind: 'custom',
            title: 'پرسشنامه جدید رضایت‌سنجی (۰ تا ۱۰)',
            description: 'پرسشنامه سفارشی با قابلیت امتیازدهی ۰ تا ۱۰',
            enabled: true,
            isSystem: false,
            updatedAt: new Date().toISOString(),
            questions: [
                {
                    ...createBlankQuestion('scale_0_10'),
                    text: '۱. میزان رضایت کلی شما از خدمات نمایندگی چقدر است؟ (۰ تا ۱۰)',
                },
            ],
        };
        setTemplates((prev) => [...prev, newTpl]);
        setSelectedTemplateId(newTpl.id);
    };

    const handleSaveAll = () => {
        saveSurveyTemplates(templates);
        onSaved?.();
        onClose();
    };

    const handleResetDefaults = () => {
        const next = resetDefaultSurveyTemplates();
        setTemplates(next);
        setSelectedTemplateId(next[1]?.id || next[0]?.id || '');
        onSaved?.();
    };

    return (
        <div className="fixed inset-0 z-[70] bg-black/60 backdrop-blur-sm flex items-center justify-center p-4" onClick={onClose}>
            <div
                className="bg-white dark:bg-slate-900 rounded-3xl shadow-2xl w-full max-w-4xl max-h-[90vh] flex flex-col overflow-hidden border border-slate-200 dark:border-slate-700"
                onClick={(e) => e.stopPropagation()}
            >
                <div className="p-4 sm:p-5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between bg-slate-50 dark:bg-slate-950">
                    <div className="flex items-center gap-2.5">
                        <div className="w-9 h-9 rounded-xl bg-indigo-600 text-white flex items-center justify-center">
                            <Sliders className="w-5 h-5" />
                        </div>
                        <div>
                            <h3 className="text-sm font-black text-slate-800 dark:text-white">
                                تنظیمات پرسشنامه‌ها و مقیاس ۰ تا ۱۰
                            </h3>
                            <p className="text-[11px] text-slate-500">
                                ویرایش سوالات نظرسنجی ثبت‌نام، تحویل و ساخت پرسشنامه‌های سفارشی
                            </p>
                        </div>
                    </div>
                    <button type="button" onClick={onClose} className="p-1.5 rounded-xl text-slate-400 hover:bg-slate-200 dark:hover:bg-slate-800">
                        <X className="w-5 h-5" />
                    </button>
                </div>

                <div className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-4">
                    {/* Template selector pills */}
                    <div className="flex flex-wrap items-center gap-2">
                        {templates.map((tpl) => (
                            <button
                                key={tpl.id}
                                type="button"
                                onClick={() => setSelectedTemplateId(tpl.id)}
                                className={`px-3 py-1.5 rounded-xl text-xs font-bold border transition cursor-pointer ${
                                    currentTemplate?.id === tpl.id
                                        ? 'bg-indigo-600 text-white border-indigo-600'
                                        : 'bg-slate-50 dark:bg-slate-800 text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-700'
                                }`}
                            >
                                {tpl.title}
                            </button>
                        ))}
                        <button
                            type="button"
                            onClick={handleAddCustomTemplate}
                            className="px-3 py-1.5 rounded-xl text-xs font-black bg-emerald-50 text-emerald-700 border border-emerald-200 hover:bg-emerald-100 flex items-center gap-1 cursor-pointer"
                        >
                            <Plus className="w-3.5 h-3.5" />
                            <span>پرسشنامه سفارشی جدید</span>
                        </button>
                    </div>

                    {currentTemplate && (
                        <div className="space-y-4 bg-slate-50/70 dark:bg-slate-950/50 p-4 rounded-2xl border border-slate-200 dark:border-slate-800">
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                                <div>
                                    <label className="block font-bold text-slate-600 dark:text-slate-300 mb-1">عنوان پرسشنامه</label>
                                    <input
                                        value={currentTemplate.title}
                                        onChange={(e) => updateCurrentTemplate({ title: e.target.value })}
                                        className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 dark:text-white"
                                    />
                                </div>
                                <div>
                                    <label className="block font-bold text-slate-600 dark:text-slate-300 mb-1">توضیح کوتاه</label>
                                    <input
                                        value={currentTemplate.description}
                                        onChange={(e) => updateCurrentTemplate({ description: e.target.value })}
                                        className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 dark:text-white"
                                    />
                                </div>
                            </div>

                            <div className="flex flex-wrap items-center justify-between gap-2">
                                <label className="flex items-center gap-2 text-xs font-bold text-slate-700 dark:text-slate-200 cursor-pointer">
                                    <input
                                        type="checkbox"
                                        checked={currentTemplate.enabled}
                                        onChange={(e) => updateCurrentTemplate({ enabled: e.target.checked })}
                                    />
                                    <span>این پرسشنامه در بخش نظرسنجی CRM فعال باشد</span>
                                </label>
                                {!currentTemplate.isSystem && (
                                    <button
                                        type="button"
                                        onClick={() => {
                                            const next = deleteCustomSurveyTemplate(currentTemplate.id);
                                            setTemplates(next);
                                            setSelectedTemplateId(next[0]?.id || '');
                                        }}
                                        className="px-3 py-1 rounded-lg text-xs font-bold text-rose-600 hover:bg-rose-50 flex items-center gap-1"
                                    >
                                        <Trash2 className="w-3.5 h-3.5" />
                                        <span>حذف پرسشنامه سفارشی</span>
                                    </button>
                                )}
                            </div>

                            {/* Questions List */}
                            <div className="space-y-2.5">
                                {currentTemplate.questions.map((q, idx) => (
                                    <div key={q.id} className="bg-white dark:bg-slate-900 p-3 rounded-xl border border-slate-200 dark:border-slate-700 space-y-2 text-xs">
                                        <div className="flex flex-wrap items-center justify-between gap-2">
                                            <span className="font-black text-indigo-600">سوال {(idx + 1).toLocaleString('fa-IR')}</span>
                                            <div className="flex items-center gap-2">
                                                <label className="flex items-center gap-1 text-[11px] font-bold text-slate-600 dark:text-slate-300 cursor-pointer">
                                                    <input type="checkbox" checked={q.enabled} onChange={(e) => updateQuestion(q.id, { enabled: e.target.checked })} />
                                                    <span>فعال</span>
                                                </label>
                                                <label className="flex items-center gap-1 text-[11px] font-bold text-slate-600 dark:text-slate-300 cursor-pointer">
                                                    <input type="checkbox" checked={q.required} onChange={(e) => updateQuestion(q.id, { required: e.target.checked })} />
                                                    <span>اجباری</span>
                                                </label>
                                                <button type="button" onClick={() => moveQuestion(idx, -1)} className="p-1 text-slate-400 hover:text-slate-700" title="بالا">
                                                    <ArrowUp className="w-3.5 h-3.5" />
                                                </button>
                                                <button type="button" onClick={() => moveQuestion(idx, 1)} className="p-1 text-slate-400 hover:text-slate-700" title="پایین">
                                                    <ArrowDown className="w-3.5 h-3.5" />
                                                </button>
                                                {!q.metricKey && (
                                                    <button
                                                        type="button"
                                                        onClick={() =>
                                                            updateCurrentTemplate({
                                                                questions: currentTemplate.questions.filter((item) => item.id !== q.id),
                                                            })
                                                        }
                                                        className="p-1 text-slate-400 hover:text-rose-600"
                                                        title="حذف سوال"
                                                    >
                                                        <Trash2 className="w-3.5 h-3.5" />
                                                    </button>
                                                )}
                                            </div>
                                        </div>

                                        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                                            <div className="sm:col-span-2">
                                                <input
                                                    value={q.text}
                                                    onChange={(e) => updateQuestion(q.id, { text: e.target.value })}
                                                    placeholder="متن سوال..."
                                                    className="w-full px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 dark:text-white"
                                                />
                                            </div>
                                            <div>
                                                <select
                                                    value={q.type}
                                                    disabled={Boolean(q.metricKey)}
                                                    onChange={(e) => updateQuestion(q.id, { type: e.target.value as SurveyQuestionType })}
                                                    className="w-full px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 dark:text-white disabled:opacity-70"
                                                >
                                                    {Object.entries(QUESTION_TYPE_LABELS).map(([k, v]) => (
                                                        <option key={k} value={k}>{v}</option>
                                                    ))}
                                                </select>
                                            </div>
                                        </div>

                                        {(q.type === 'single_choice' || q.type === 'yes_no') && (
                                            <div>
                                                <input
                                                    value={(q.options || []).join('، ')}
                                                    onChange={(e) =>
                                                        updateQuestion(q.id, {
                                                            options: e.target.value.split(/[،,]/).map((s) => s.trim()).filter(Boolean),
                                                        })
                                                    }
                                                    placeholder="گزینه‌ها (با ویرگول جدا کنید)..."
                                                    className="w-full px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 dark:text-white text-[11px]"
                                                />
                                            </div>
                                        )}
                                    </div>
                                ))}

                                <div className="flex flex-wrap gap-2 pt-1">
                                    <button
                                        type="button"
                                        onClick={() =>
                                            updateCurrentTemplate({
                                                questions: [...currentTemplate.questions, createBlankQuestion('scale_0_10')],
                                            })
                                        }
                                        className="px-3 py-1.5 rounded-xl text-xs font-bold bg-indigo-50 text-indigo-700 hover:bg-indigo-100 flex items-center gap-1 cursor-pointer"
                                    >
                                        <Plus className="w-3.5 h-3.5" />
                                        <span>افزودن سوال با مقیاس ۰ تا ۱۰</span>
                                    </button>
                                    <button
                                        type="button"
                                        onClick={() =>
                                            updateCurrentTemplate({
                                                questions: [...currentTemplate.questions, createBlankQuestion('single_choice')],
                                            })
                                        }
                                        className="px-3 py-1.5 rounded-xl text-xs font-bold bg-sky-50 text-sky-700 hover:bg-sky-100 flex items-center gap-1 cursor-pointer"
                                    >
                                        <Plus className="w-3.5 h-3.5" />
                                        <span>افزودن سوال چندگزینه‌ای</span>
                                    </button>
                                    <button
                                        type="button"
                                        onClick={() =>
                                            updateCurrentTemplate({
                                                questions: [...currentTemplate.questions, createBlankQuestion('text')],
                                            })
                                        }
                                        className="px-3 py-1.5 rounded-xl text-xs font-bold bg-slate-100 text-slate-700 hover:bg-slate-200 flex items-center gap-1 cursor-pointer"
                                    >
                                        <Plus className="w-3.5 h-3.5" />
                                        <span>افزودن سوال متنی</span>
                                    </button>
                                </div>
                            </div>
                        </div>
                    )}
                </div>

                <div className="p-4 border-t border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2 bg-slate-50 dark:bg-slate-950">
                    <button
                        type="button"
                        onClick={handleResetDefaults}
                        className="px-3 py-2 rounded-xl text-xs font-bold text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-800 flex items-center gap-1.5 cursor-pointer"
                    >
                        <RotateCcw className="w-3.5 h-3.5" />
                        <span>بازگردانی سوالات پیش‌فرض</span>
                    </button>

                    <div className="flex items-center gap-2">
                        <button type="button" onClick={onClose} className="px-4 py-2 rounded-xl text-xs font-bold bg-slate-200 dark:bg-slate-800 text-slate-700 dark:text-slate-200 cursor-pointer">
                            بستن
                        </button>
                        <button type="button" onClick={handleSaveAll} className="px-5 py-2 rounded-xl text-xs font-black bg-indigo-600 hover:bg-indigo-700 text-white flex items-center gap-1.5 cursor-pointer">
                            <Save className="w-4 h-4" />
                            <span>ذخیره تنظیمات پرسشنامه</span>
                        </button>
                    </div>
                </div>
            </div>
        </div>
    );
};
