import React, { useEffect, useState, useCallback, useMemo, useRef } from 'react';
import { LeadStatus } from '../types';
import type { User, LeadMessage, Car, CarSaleCondition, CustomerJournal, MyProfile, CrmCallLog, CrmMeeting, TelephonyCallLog, StaffUser } from '../types';
import { CloseIcon } from './icons/CloseIcon';
import Spinner from './Spinner';
import Toast from './Toast';
import { 
    getCustomerJournals, createCustomerJournal, getMyProfile,
    clearCrmLock,
    createCallLog, getCallLogs, createCrmMeeting, getCrmMeetings, updateCrmMeeting,
    updateUser, getTelephonyCallLogs, getStaffUsers, getCachedStaffUsers
} from '../services/api';
import SendMessageModal from './SendMessageModal';
import CustomerCallAnalyticsCard from './CustomerCallAnalyticsCard';
import {
    DateRangeMs,
    analyzeCustomerCalls,
    extractResponderIdentifier,
    getResponderAliases,
    resolveTelephonyResponderName,
} from '../utils/customerCallAnalytics';
import { 
    MessageSquare, 
    Edit,
    FileText, 
    ClipboardList, 
    Info, 
    Star, 
    Sparkles, 
    Check, 
    UserCheck, 
    Compass, 
    HelpCircle, 
    Smile, 
    AlertCircle,
    Calendar,
    Send,
    Phone,
    PhoneIncoming,
    PhoneOutgoing,
    PhoneMissed,
    Clock,
    XCircle,
    CheckCircle,
    MapPin,
    Users,
    BarChart3,
    TrendingUp,
    Award,
    Activity,
    Share2,
    Copy,
    CheckCheck,
    PlusCircle,
    Headphones,
    PhoneCall,
    RefreshCw,
    CloudUpload,
    MessageSquareWarning,
    Sliders
} from 'lucide-react';
import { DocumentUploadsPanel } from './common/DocumentUploadsPanel';
import { CustomerRequestsTab } from './CustomerRequestsTab';
import { QuestionnaireSettingsModal } from './QuestionnaireSettingsModal';
import {
    CRM_TICKETS_UPDATED_EVENT,
    evaluateTicketSla,
    getCustomerTickets,
} from '../utils/crmRequestsStore';
import {
    SURVEY_TEMPLATES_UPDATED_EVENT,
    getSurveyTemplates,
} from '../utils/surveyTemplatesStore';
import { getAdChannels } from '../utils/marketingStrategyStore';
import { normalizePhone10, toEnglishDigits } from '../utils/customerCallAnalytics';
import type { SurveyTemplate } from '../types';
import {
    SMS_CAMPAIGNS_UPDATED_EVENT,
    SMS_RECIPIENTS_UPDATED_EVENT,
    classifyDeliveryStatus,
    getSmsRecipientsForPhone,
} from '../utils/smsCampaignReportsStore';

interface LeadDetailHistoryModalProps {
    isOpen: boolean;
    onClose: () => void;
    lead: User | null;
    fullUserDetails: User | null;
    messages: LeadMessage[];
    isLoading: boolean;
    error: string | null;
    onSendMessage: (message: string, type: 'SMS' | 'WHATSAPP' | 'BALE', botId?: number) => Promise<void>;
    onRegisterOrder: (user: User) => void;
    onEdit: (user: User) => void;
    cars: Car[];
    conditions: CarSaleCondition[];
    loggedInUser: MyProfile | null;
    onStatusChange?: (userId: number, newStatus: LeadStatus) => Promise<void>;
    onUserUpdate?: (updatedUser: User) => void;
    hasPrevious?: boolean;
    hasNext?: boolean;
    onNavigate?: (direction: 'prev' | 'next') => void;
    initialTab?: 'COMBINED_HISTORY' | 'EDIT_LEAD' | 'BEHAVIOR_RATING' | 'SURVEYS' | 'REQUESTS_COMPLAINTS' | 'DOCUMENTS';
    staffUsers?: StaffUser[];
    onTelephonyLogsLoaded?: (phoneNumber: string, logs: TelephonyCallLog[]) => void;
    dateRange?: DateRangeMs | null;
}

const DetailItem: React.FC<{ label: string; value: React.ReactNode; }> = ({ label, value }) => (
    <div>
        <span className="text-xs text-slate-500 dark:text-slate-400">{label}</span>
        <p className="text-sm font-semibold text-slate-800 dark:text-white">{value || '-'}</p>
    </div>
);

const LeadDetailHistoryModal: React.FC<LeadDetailHistoryModalProps> = ({ 
    isOpen, onClose, lead, fullUserDetails, messages, isLoading, error, 
    onSendMessage, onRegisterOrder, onEdit, cars, conditions, loggedInUser,
    onStatusChange, onUserUpdate, hasPrevious = false, hasNext = false, onNavigate,
    initialTab, staffUsers: propStaffUsers, onTelephonyLogsLoaded, dateRange = null
}) => {
    const [activeTab, setActiveTab] = useState<'COMBINED_HISTORY' | 'EDIT_LEAD' | 'BEHAVIOR_RATING' | 'SURVEYS' | 'REQUESTS_COMPLAINTS' | 'DOCUMENTS'>('COMBINED_HISTORY');
    const [surveySubTab, setSurveySubTab] = useState<'REGISTRATION' | 'DELIVERY' | 'CUSTOM' | 'DELIVERY_STATS'>('REGISTRATION');
    const [copiedStats, setCopiedStats] = useState(false);
    const [isQuestionnaireSettingsOpen, setIsQuestionnaireSettingsOpen] = useState(false);
    const [surveyTemplates, setSurveyTemplates] = useState<SurveyTemplate[]>(() => getSurveyTemplates());
    const [selectedCustomTemplateId, setSelectedCustomTemplateId] = useState<string>('');
    const [customAnswers, setCustomAnswers] = useState<Record<string, string | number | null>>({});
    const [customComment, setCustomComment] = useState('');
    const [extraDelAnswers, setExtraDelAnswers] = useState<Record<string, number | string | null>>({});
    const [ticketsRevision, setTicketsRevision] = useState(0);
    
    // Send Message Modal visibility
    const [isSendMessageOpen, setIsSendMessageOpen] = useState(false);
    
    // Journals / Logs
    const [journals, setJournals] = useState<CustomerJournal[]>([]);
    const [newJournalContent, setNewJournalContent] = useState('');
    const [isJournalLoading, setIsJournalLoading] = useState(false);
    const [isJournalSending, setIsJournalSending] = useState(false);
    const [callLogs, setCallLogs] = useState<CrmCallLog[]>([]);
    const [isCallLogsLoading, setIsCallLogsLoading] = useState(false);
    const [telephonyLogs, setTelephonyLogs] = useState<TelephonyCallLog[]>([]);
    const [isTelephonyLoading, setIsTelephonyLoading] = useState(false);
    const [crmMeetings, setCrmMeetings] = useState<CrmMeeting[]>([]);
    const [isCrmMeetingsLoading, setIsCrmMeetingsLoading] = useState(false);
    const [editingMeetingId, setEditingMeetingId] = useState<number | string | null>(null);
    const [currentUser, setCurrentUser] = useState<any>(null);
    const [validationError, setValidationError] = useState<string | null>(null);
    const [crmStatus, setCrmStatus] = useState<any>({ activeViews: [], locks: [] });
    const [timelineFilter, setTimelineFilter] = useState<'ALL' | 'NEW_CALLS' | 'ANSWERED_CALLS' | 'TELEPHONY' | 'MESSAGES' | 'JOURNALS' | 'MEETINGS'>('ALL');
    const [operatorFilter, setOperatorFilter] = useState<string>('ALL');
    const [fetchedStaffUsers, setFetchedStaffUsers] = useState<StaffUser[]>(() => getCachedStaffUsers());
    const [aliasRevision, setAliasRevision] = useState(0);
    const [smsRevision, setSmsRevision] = useState(0);
    const [applyParentDateRange, setApplyParentDateRange] = useState<boolean>(true);

    useEffect(() => {
        if (isOpen) {
            setApplyParentDateRange(true);
        }
    }, [isOpen, lead?.id]);

    useEffect(() => {
        const handleAliasUpdate = () => setAliasRevision((v) => v + 1);
        const handleTemplatesUpdate = () => setSurveyTemplates(getSurveyTemplates());
        const handleTicketsUpdate = () => setTicketsRevision((v) => v + 1);
        const handleSmsUpdate = () => setSmsRevision((v) => v + 1);
        window.addEventListener('voip_responder_aliases_updated', handleAliasUpdate);
        window.addEventListener(SURVEY_TEMPLATES_UPDATED_EVENT, handleTemplatesUpdate);
        window.addEventListener(CRM_TICKETS_UPDATED_EVENT, handleTicketsUpdate);
        window.addEventListener(SMS_RECIPIENTS_UPDATED_EVENT, handleSmsUpdate);
        window.addEventListener(SMS_CAMPAIGNS_UPDATED_EVENT, handleSmsUpdate);
        return () => {
            window.removeEventListener('voip_responder_aliases_updated', handleAliasUpdate);
            window.removeEventListener(SURVEY_TEMPLATES_UPDATED_EVENT, handleTemplatesUpdate);
            window.removeEventListener(CRM_TICKETS_UPDATED_EVENT, handleTicketsUpdate);
            window.removeEventListener(SMS_RECIPIENTS_UPDATED_EVENT, handleSmsUpdate);
            window.removeEventListener(SMS_CAMPAIGNS_UPDATED_EVENT, handleSmsUpdate);
        };
    }, []);

    const effectiveStaffUsers = useMemo(() => {
        return propStaffUsers && propStaffUsers.length > 0 ? propStaffUsers : fetchedStaffUsers;
    }, [propStaffUsers, fetchedStaffUsers]);

    const uniqueOperators = useMemo(() => {
        const aliases = getResponderAliases();
        const ops = new Set<string>();
        telephonyLogs.forEach(tLog => {
            if (tLog.operator) {
                const res = resolveTelephonyResponderName(tLog.operator, effectiveStaffUsers, aliases);
                ops.add(res.isNameResolved ? res.name : tLog.operator);
            }
            if (tLog.destination) {
                const res = resolveTelephonyResponderName(tLog.destination, effectiveStaffUsers, aliases);
                ops.add(res.isNameResolved ? res.name : tLog.destination);
            }
        });
        return Array.from(ops).sort();
    }, [telephonyLogs, effectiveStaffUsers, aliasRevision]);

    const exportToCSV = () => {
        
                                        const filteredItems = timelineItems.filter(item => {
                                            if (timelineFilter !== 'ALL') {
                                                if (timelineFilter === 'NEW_CALLS') {
                                                    if (item.type === 'TELEPHONY_CALL' && item.telephonyLog) {
                                                        const dur = Number(item.telephonyLog.callDuration) || 0;
                                                        return !(dur > 5);
                                                    }
                                                    if (item.type === 'CALL_LOG' && item.callLog) {
                                                        return item.callLog.callStatus === 'MISSED' || item.callLog.callStatus === 'NO_ANSWER' || item.callLog.callStatus === 'REJECTED';
                                                    }
                                                    return false;
                                                }
                                                if (timelineFilter === 'ANSWERED_CALLS') {
                                                    if (item.type === 'TELEPHONY_CALL' && item.telephonyLog) {
                                                        const dur = Number(item.telephonyLog.callDuration) || 0;
                                                        return dur > 5;
                                                    }
                                                    if (item.type === 'CALL_LOG' && item.callLog) {
                                                        return item.callLog.callStatus === 'SUCCESSFUL' || ((Number(item.callLog.duration) || 0) > 5);
                                                    }
                                                    return false;
                                                }
                                                if (timelineFilter === 'TELEPHONY') return item.type === 'TELEPHONY_CALL' || item.type === 'CALL_LOG';
                                                if (timelineFilter === 'MESSAGES') return item.type === 'MESSAGE';
                                                if (timelineFilter === 'JOURNALS') return item.type === 'JOURNAL';
                                                if (timelineFilter === 'MEETINGS') return item.type === 'MEETING';
                                            }
                                            if (operatorFilter !== 'ALL' && (item.type === 'TELEPHONY_CALL' || item.type === 'CALL_LOG')) {
                                                const author = item.author || '';
                                                if (!author.includes(operatorFilter)) return false;
                                            }
                                            return true;
                                        });


        const headers = ['نوع', 'محتوا', 'تاریخ', 'پاسخگو/نویسنده'];
        const csvContent = [
            headers.join(','),
            ...filteredItems.map(item => [
                item.type,
                `"${item.content.replace(/"/g, '""')}"`,
                item.createdAt,
                item.author || '-'
            ].join(','))
        ].join('\n');

        const blob = new Blob([new Uint8Array([0xEF, 0xBB, 0xBF]), csvContent], { type: 'text/csv;charset=utf-8' });
        const url = URL.createObjectURL(blob);
        const link = document.createElement('a');
        link.href = url;
        link.download = `customer_logs_${lead?.id || 'export'}.csv`;
        link.click();
        URL.revokeObjectURL(url);
    };
    const lastFetchedKeyRef = useRef<string | null>(null);
    const [hasFetchError, setHasFetchError] = useState(false);
    const [fetchErrorMessage, setFetchErrorMessage] = useState<string | null>(null);

    const formatDisconnectionCause = (cause?: string) => {
        if (!cause) return 'پایان مکالمه';
        switch (cause.toUpperCase()) {
            case 'NORMAL_CLEARING':
                return 'پایان عادی مکالمه';
            case 'NO_ANSWER':
                return 'عدم پاسخگویی';
            case 'ORIGINATOR_CANCEL':
                return 'قطع تماس توسط تماس‌گیرنده';
            case 'CALL_REJECTED':
                return 'رد تماس';
            case 'USER_BUSY':
                return 'مشغول بودن خط';
            default:
                return cause;
        }
    };

    // CRM Ratings & Tagging States
    const [crmTags, setCrmTags] = useState<string[]>([]);
    const [crmBehaviorScore, setCrmBehaviorScore] = useState<number>(0);
    const [crmDealDifficulty, setCrmDealDifficulty] = useState<string>('متوسط');
    const [crmOpinion, setCrmOpinion] = useState<string>('');
    const [newCrmTagInput, setNewCrmTagInput] = useState<string>('');
    const [isSavingCrmRatings, setIsSavingCrmRatings] = useState<boolean>(false);
    const [toastMessage, setToastMessage] = useState<string | null>(null);
    const [toastType, setToastType] = useState<'success' | 'error'>('success');

    // Edit Lead Form States
    const [editFullName, setEditFullName] = useState('');
    const [editNumber, setEditNumber] = useState('');
    const [editCarModel, setEditCarModel] = useState('');
    const [editProvince, setEditProvince] = useState('');
    const [editCity, setEditCity] = useState('');
    const [editDescription, setEditDescription] = useState('');
    const [editReference, setEditReference] = useState('');
    const [editLeadStatus, setEditLeadStatus] = useState<LeadStatus>(LeadStatus.NEW);
    const [editCrmPerson, setEditCrmPerson] = useState('');
    const [customEditCrmPerson, setCustomEditCrmPerson] = useState('');
    const [editFailReason, setEditFailReason] = useState('');
    const [customFailReason, setCustomFailReason] = useState('');
    const [editFailExplanation, setEditFailExplanation] = useState('');
    const [editErrors, setEditErrors] = useState<Record<string, string>>({});
    const [isSavingEditLead, setIsSavingEditLead] = useState(false);

    const PRESET_CRM_PERSONS = ['مبین غلامی', 'درسا محمدی', 'زهرا رستمی', 'علی حسینی'];

    const availableCrmPersons = useMemo(() => {
        const set = new Set(PRESET_CRM_PERSONS);
        const curName = currentUser?.full_name || (currentUser as any)?.FullName || currentUser?.username;
        if (curName && curName !== 'کاربر سیستم') {
            set.add(curName);
        }
        return Array.from(set);
    }, [currentUser]);


    // Registration Survey State
    const [regQ1Type, setRegQ1Type] = useState<'internet' | 'presence' | ''>('');
    const [regQ1Detail, setRegQ1Detail] = useState('');
    const [regQ2Channel, setRegQ2Channel] = useState('');
    const [regQ3Consultation, setRegQ3Consultation] = useState<'yes' | 'no' | ''>('');
    const [regQ4Staff, setRegQ4Staff] = useState('');
    const [regQ5Satisfaction, setRegQ5Satisfaction] = useState<'yes' | 'no' | ''>('');
    const [regComment, setRegComment] = useState('');

    // Delivery Survey State (0-10 scale; null = not yet answered)
    const [delQ1, setDelQ1] = useState<number | null>(null);
    const [delQ2, setDelQ2] = useState<number | null>(null);
    const [delQ3, setDelQ3] = useState<number | null>(null);
    const [delQ4, setDelQ4] = useState<number | null>(null);
    const [delQ5, setDelQ5] = useState<number | null>(null);
    const [delQ6, setDelQ6] = useState<number | null>(null);
    const [delComment, setDelComment] = useState('');

    // Manual Call Log Form State
    const [logFormTab, setLogFormTab] = useState<'NOTE' | 'CALL' | 'MEETING'>('NOTE');
    const [callType, setCallType] = useState<'INBOUND' | 'OUTBOUND'>('OUTBOUND');
    const [callStatus, setCallStatus] = useState<'SUCCESSFUL' | 'MISSED' | 'NO_ANSWER' | 'BUSY' | 'REJECTED'>('SUCCESSFUL');
    const [durationMin, setDurationMin] = useState<number>(0);
    const [durationSec, setDurationSec] = useState<number>(0);
    const [callNotes, setCallNotes] = useState('');
    const [manualFollowUpPhone, setManualFollowUpPhone] = useState('');

    // Meeting Scheduler Form State
    const [meetingStage, setMeetingStage] = useState<'دعوت' | 'تعیین وقت' | 'برگزار شد' | 'برگزار نشد'>('دعوت');
    const [meetingDate, setMeetingDate] = useState<string>('');
    const [meetingTime, setMeetingTime] = useState<string>('');
    const [meetingLocation, setMeetingLocation] = useState<string>('نمایشگاه مرکزی');
    const [meetingResult, setMeetingResult] = useState<string>('');

    const getTodayJalaliDate = () => {
        try {
            const now = new Date();
            const formatted = new Intl.DateTimeFormat('fa-IR', {
                year: 'numeric',
                month: '2-digit',
                day: '2-digit',
            }).format(now);
            let cleaned = formatted.trim();
            const persianDigits = [/۰/g, /۱/g, /۲/g, /۳/g, /۴/g, /۵/g, /۶/g, /۷/g, /۸/g, /۹/g];
            for (let i = 0; i < 10; i++) {
                cleaned = cleaned.replace(persianDigits[i], String(i));
            }
            return cleaned;
        } catch (e) {
            return "1405/04/20";
        }
    };

    const [localUserOverride, setLocalUserOverride] = useState<User | null>(null);

    const targetUser: User = useMemo(() => {
        if (localUserOverride) return localUserOverride;

        const isWebhookEcho = (u: any) => Boolean(
            u && (u.webhookUrl || u.headers || (!u.id && !u.Number && !u.FullName))
        );
        
        const validFull = fullUserDetails && !isWebhookEcho(fullUserDetails) ? fullUserDetails : null;
        const validLead = lead && !isWebhookEcho(lead) ? lead : null;

        if (validLead && validFull) {
            return {
                ...validLead,
                ...validFull,
                CarModel: validFull.CarModel || validLead.CarModel || (validFull as any).carModel || (validLead as any).carModel || '',
                Province: (validFull.Province !== undefined && validFull.Province !== null && validFull.Province !== '') 
                    ? validFull.Province 
                    : (validLead.Province ?? null),
                City: validFull.City || validLead.City || '',
                reference: validFull.reference || validLead.reference || (validFull as any).Reference || (validLead as any).Reference || '',
                RegisterTime: validFull.RegisterTime || validLead.RegisterTime || (validFull as any).createdAt || (validLead as any).createdAt || (validFull as any).crmDate || (validLead as any).crmDate || '',
                LastAction: validFull.LastAction || validLead.LastAction || validFull.updatedAt || validLead.updatedAt || null,
                Decription: validFull.Decription || validLead.Decription || (validFull as any).Description || (validLead as any).Description || (validFull as any).description || (validLead as any).description || '',
            };
        }
        if (validFull) return validFull;
        if (validLead) return validLead;
        return ({} as User);
    }, [fullUserDetails, lead, localUserOverride]);

    const customerSmsDeliveries = useMemo(() => {
        if (!targetUser?.Number) return [];
        return getSmsRecipientsForPhone(targetUser.Number);
    }, [targetUser?.Number, smsRevision]);

    const availableCarModels = useMemo(() => {
        const defaultModels = [
            'KMC T8', 'KMC T9', 'KMC J7', 'KMC X5', 'KMC A5', 'KMC EAGLE', 'KMC SR3', 'KMC SR6', 'KMC SHADOW',
            'JAC J4', 'JAC S3', 'JAC S5', 'JAC J5', 'BAC X3PRO', 'BAC X3 Pro'
        ];
        const carList = (cars || []).map((c: any) => c.name || c.model).filter(Boolean);
        const set = new Set<string>([...defaultModels, ...carList]);
        if (editCarModel && editCarModel.trim()) {
            set.add(editCarModel.trim());
        }
        if (targetUser?.CarModel && targetUser.CarModel.trim()) {
            set.add(targetUser.CarModel.trim());
        }
        return Array.from(set);
    }, [cars, editCarModel, targetUser?.CarModel]);

    useEffect(() => {
        if (!isOpen) {
            setLocalUserOverride(null);
        }
    }, [isOpen]);

    useEffect(() => {
        if (isOpen && targetUser && (targetUser.id || targetUser.Number || targetUser.FullName)) {
            setActiveTab(initialTab || 'COMBINED_HISTORY');
            setSurveySubTab('REGISTRATION');
            getMyProfile().then(p => setCurrentUser(p)).catch(() => {});
            fetchJournals();
            // Prefill meeting date & time
            setMeetingDate(getTodayJalaliDate());
            setMeetingTime('10:00');

            // Initialize CRM Ratings and Tags
            setCrmTags(targetUser.tags || []);
            setCrmBehaviorScore(targetUser.behaviorScore || 0);
            setCrmDealDifficulty(targetUser.dealDifficulty || 'متوسط');
            setCrmOpinion(targetUser.behaviorRatingOpinion || '');
            setNewCrmTagInput('');

            // Initialize Edit Lead Form States
            setEditFullName(targetUser.FullName || '');
            setEditNumber(targetUser.Number || '');
            setEditCarModel(targetUser.CarModel || (targetUser as any).carModel || '');
            setEditProvince(targetUser.Province || (targetUser as any).province || '');
            setEditCity(targetUser.City || (targetUser as any).city || '');
            setEditDescription(targetUser.Decription || (targetUser as any).Description || (targetUser as any).description || '');
            setEditReference(targetUser.reference || (targetUser as any).Reference || '');
            setEditLeadStatus(targetUser.leadStatus || LeadStatus.NEW);

            const existingCrmPerson = targetUser.crmPerson || '';
            if (existingCrmPerson) {
                if (availableCrmPersons.includes(existingCrmPerson)) {
                    setEditCrmPerson(existingCrmPerson);
                    setCustomEditCrmPerson('');
                } else {
                    setEditCrmPerson('CUSTOM');
                    setCustomEditCrmPerson(existingCrmPerson);
                }
            } else {
                setEditCrmPerson('');
                setCustomEditCrmPerson('');
            }
            
            const existingReason = targetUser.failReason || '';
            const PREDEFINED_LIST = [
                "قیمت بالا / عدم توافق مالی روی جزئیات معامله",
                "انصراف مشتری از خرید خودرو / تغییر تصمیم",
                "خرید از رقیب یا همکار دیگر",
                "عدم تایید خودرو در کارشناسی فنی و بدنه",
                "عدم تامین نقدینگی / عدم موافقت با شرایط پرداخت",
                "عدم پاسخگویی مشتری به تماس‌ها و پیگیری‌های مکرر",
                "یافتن مورد مناسب‌تر در بازار آزاد"
            ];
            if (existingReason && !PREDEFINED_LIST.includes(existingReason)) {
                setEditFailReason('سایر دلایل');
                setCustomFailReason(existingReason);
            } else {
                setEditFailReason(existingReason);
                setCustomFailReason('');
            }
            setEditFailExplanation(targetUser.failExplanation || '');
            setEditErrors({});
        } else if (!isOpen) {
            setNewJournalContent('');
            setValidationError(null);
            resetRegSurvey();
            resetDelSurvey();
            // Reset manual call log form
            setLogFormTab('NOTE');
            setCallType('OUTBOUND');
            setCallStatus('SUCCESSFUL');
            setDurationMin(0);
            setDurationSec(0);
            setCallNotes('');
            setManualFollowUpPhone('');
            // Reset meeting form
            setMeetingStage('دعوت');
            setMeetingDate('');
            setMeetingTime('');
            setMeetingLocation('نمایشگاه مرکزی');
            setMeetingResult('');

            // Reset CRM Ratings and Tags
            setCrmTags([]);
            setCrmBehaviorScore(0);
            setCrmDealDifficulty('متوسط');
            setCrmOpinion('');
            setNewCrmTagInput('');

            // Reset Edit Lead Form States
            setEditFullName('');
            setEditNumber('');
            setEditCarModel('');
            setEditProvince('');
            setEditCity('');
            setEditDescription('');
            setEditReference('');
            setEditLeadStatus(LeadStatus.NEW);
            setEditCrmPerson('');
            setCustomEditCrmPerson('');
            setEditFailReason('');
            setCustomFailReason('');
            setEditFailExplanation('');
            setEditErrors({});
        }
    }, [isOpen, lead, fullUserDetails, initialTab]);

    const handleAddCrmTag = () => {
        const cleanTag = newCrmTagInput.trim();
        if (!cleanTag) return;
        if (crmTags.includes(cleanTag)) {
            setNewCrmTagInput('');
            return;
        }
        setCrmTags([...crmTags, cleanTag]);
        setNewCrmTagInput('');
    };

    const handleRemoveCrmTag = (tagToRemove: string) => {
        setCrmTags(crmTags.filter(t => t !== tagToRemove));
    };

    const handleToggleCrmTag = (tag: string) => {
        if (crmTags.includes(tag)) {
            setCrmTags(crmTags.filter(t => t !== tag));
        } else {
            setCrmTags([...crmTags, tag]);
        }
    };

    const handleSaveBehaviorRating = async () => {
        const userId = targetUser?.id;
        if (!userId) return;

        setIsSavingCrmRatings(true);
        try {
            const updatedUser: User = {
                ...targetUser,
                behaviorScore: crmBehaviorScore,
                dealDifficulty: crmDealDifficulty,
                behaviorRatingOpinion: crmOpinion,
                tags: crmTags,
                LastAction: new Date().toISOString()
            };

            const result = await updateUser(Number(userId), updatedUser);

            // Create customer journal log entry for history timeline
            const authorName = currentUser?.full_name || currentUser?.username || 'کاربر سیستم';
            const stars = '★'.repeat(crmBehaviorScore) + '☆'.repeat(5 - crmBehaviorScore);
            const journalContent = `⭐ ثبت/به‌روزرسانی امتیاز اخلاق و برچسب‌های مشتری:
- امتیاز اخلاق و رفتار: ${crmBehaviorScore} از ۵ (${stars})
- میزان سختی معامله: ${crmDealDifficulty}
- برچسب‌ها: ${crmTags.length > 0 ? crmTags.join('، ') : 'بدون برچسب'}
${crmOpinion ? `- نظر کارشناس: ${crmOpinion}` : ''}`;

            const targetCustId = Number(userId || targetUser?.id);
            const targetCustNumber = targetUser?.Number || '';
            await createCustomerJournal({
                userId: targetCustId,
                customerId: targetCustId,
                customer_id: targetCustId,
                number: targetCustNumber,
                customerNumber: targetCustNumber,
                content: journalContent,
                author: authorName
            });

            if (onUserUpdate) {
                onUserUpdate(result);
            }

            // Fetch journals to immediately show on history timeline
            fetchJournals();

            setToastType('success');
            setToastMessage('امتیاز اخلاق و برچسب‌های مشتری با موفقیت ذخیره شد.');
        } catch (err) {
            console.error("Failed to save behavior rating and tags:", err);
            setToastType('error');
            setToastMessage('خطا در ذخیره‌سازی امتیاز اخلاق و برچسب‌ها.');
        } finally {
            setIsSavingCrmRatings(false);
        }
    };

    const handleAppendEditSignature = () => {
        const authorName = currentUser?.full_name || currentUser?.username || 'کاربر سیستم';
        const faDate = new Date().toLocaleDateString('fa-IR');
        const faTime = new Date().toLocaleTimeString('fa-IR', { hour: '2-digit', minute: '2-digit' });
        const tag = `\n[📝 یادداشت ${authorName} - ${faDate} ${faTime}]: `;
        setEditDescription(prev => prev ? `${prev.trim()}\n${tag}` : `[📝 یادداشت ${authorName} - ${faDate} ${faTime}]: `);
    };

    const handleSaveEditLead = async (e?: React.FormEvent) => {
        if (e) e.preventDefault();
        const userId = targetUser?.id;
        if (!userId) return;

        // Validation
        const newErrors: Record<string, string> = {};
        if (!editFullName.trim()) newErrors.FullName = 'نام کامل الزامی است.';
        const cleanNumber = editNumber.replace(/\D/g, '');
        if (!cleanNumber) newErrors.Number = 'شماره تماس الزامی است.';
        else if (!/^\d{10,11}$/.test(cleanNumber)) newErrors.Number = 'شماره تماس باید ۱۰ یا ۱۱ رقمی باشد.';
        
        const finalFailReason = editLeadStatus === LeadStatus.LOST
            ? (editFailReason === 'سایر دلایل' ? customFailReason.trim() : editFailReason.trim())
            : undefined;

        if (editLeadStatus === LeadStatus.LOST) {
            if (!finalFailReason) {
                newErrors.FailReason = 'لطفاً علت شکست معامله را انتخاب یا وارد کنید.';
            }
        }
        
        if (Object.keys(newErrors).length > 0) {
            setEditErrors(newErrors);
            setToastType('error');
            setToastMessage('لطفاً خطاهای فرم را برطرف کنید.');
            return;
        }

        const authorName = currentUser?.full_name || currentUser?.username || 'کاربر سیستم';
        const finalCrmPerson = editCrmPerson === 'CUSTOM' ? customEditCrmPerson.trim() : editCrmPerson.trim();
        setIsSavingEditLead(true);
        try {
            const updatedUser: User = {
                ...targetUser,
                FullName: editFullName.trim(),
                Number: cleanNumber,
                CarModel: editCarModel.trim(),
                Province: editProvince.trim() || null,
                City: editCity.trim(),
                Decription: editDescription.trim(),
                reference: editReference.trim(),
                leadStatus: editLeadStatus,
                crmPerson: finalCrmPerson || null,
                failReason: editLeadStatus === LeadStatus.LOST ? finalFailReason : undefined,
                failExplanation: editLeadStatus === LeadStatus.LOST ? editFailExplanation.trim() : undefined,
                lastEditedBy: authorName,
                phoneRegisteredBy: (targetUser.Number !== cleanNumber) ? authorName : targetUser.phoneRegisteredBy,
                successful_calls: targetUser.successful_calls ?? 0,
                total_calls: targetUser.total_calls ?? 0,
                last_successful_call: targetUser.last_successful_call ?? null,
                LastAction: new Date().toISOString(),
                updatedAt: new Date().toISOString()
            };
            (updatedUser as any).Description = editDescription.trim();

            const result = await updateUser(Number(userId), updatedUser);
            const finalSavedUser: User = {
                ...updatedUser,
                ...(result && (result.id || result.FullName) ? result : {})
            };
            setLocalUserOverride(finalSavedUser);

            // Create customer journal log entry for history timeline
            const nowFa = new Date().toLocaleString('fa-IR');
            let changes: string[] = [];
            if (targetUser.FullName !== updatedUser.FullName) changes.push(`👤 نام: "${targetUser.FullName || '-'}" ← "${updatedUser.FullName || '-'}"`);
            if (targetUser.Number !== updatedUser.Number) changes.push(`📞 شماره تماس: "${targetUser.Number || '-'}" ← "${updatedUser.Number || '-'}" (ثبت شماره توسط: ${authorName})`);
            if (targetUser.CarModel !== updatedUser.CarModel) changes.push(`🚘 خودروی درخواستی: "${targetUser.CarModel || '-'}" ← "${updatedUser.CarModel || '-'}"`);
            if ((targetUser.crmPerson || '') !== (updatedUser.crmPerson || '')) changes.push(`🎧 پاسخگوی تماس: "${targetUser.crmPerson || 'ثبت نشده'}" ← "${updatedUser.crmPerson || 'ثبت نشده'}"`);
            if ((targetUser.Province || '') !== (updatedUser.Province || '')) changes.push(`📍 استان: "${targetUser.Province || ''}" ← "${updatedUser.Province || ''}"`);
            if ((targetUser.City || '') !== (updatedUser.City || '')) changes.push(`📍 شهر: "${targetUser.City || ''}" ← "${updatedUser.City || ''}"`);
            if ((targetUser.reference || '') !== (updatedUser.reference || '')) changes.push(`🏷️ مرجع جذب: "${targetUser.reference || ''}" ← "${updatedUser.reference || ''}"`);
            if (targetUser.leadStatus !== updatedUser.leadStatus) changes.push(`📊 وضعیت: "${targetUser.leadStatus || ''}" ← "${updatedUser.leadStatus || ''}"`);
            if (updatedUser.leadStatus === LeadStatus.LOST && updatedUser.failReason) {
                changes.push(`❌ علت شکست معامله: "${updatedUser.failReason}"`);
                if (updatedUser.failExplanation) {
                    changes.push(`توضیحات شکست: "${updatedUser.failExplanation}"`);
                }
            }
            const oldDesc = (targetUser.Decription || '').trim();
            const newDesc = (updatedUser.Decription || '').trim();
            if (oldDesc !== newDesc) {
                if (!oldDesc && newDesc) {
                    changes.push(`📝 افزودن توضیحات سرنخ توسط [${authorName}]:\n${newDesc}`);
                } else if (oldDesc && !newDesc) {
                    changes.push(`📝 حذف توضیحات سرنخ توسط [${authorName}]`);
                } else {
                    changes.push(`📝 ویرایش توضیحات سرنخ توسط [${authorName}]:\n${newDesc}`);
                }
            }

            if (changes.length > 0) {
                const journalContent = `✏️ ویرایش مشخصات اصلی سرنخ (ثبت در فعالیت‌های CRM):
👤 کاربر ویرایش‌کننده: ${authorName}
${changes.join('\n')}`;

                const targetCustId = Number(userId || targetUser?.id);
                const targetCustNumber = cleanNumber || updatedUser.Number || targetUser?.Number || '';
                await createCustomerJournal({
                    userId: targetCustId,
                    customerId: targetCustId,
                    customer_id: targetCustId,
                    number: targetCustNumber,
                    customerNumber: targetCustNumber,
                    content: journalContent,
                    author: authorName
                });

                await createCallLog({
                    userId,
                    customerName: updatedUser.FullName || '',
                    customerNumber: updatedUser.Number || '',
                    callType: 'OUTBOUND',
                    callStatus: updatedUser.leadStatus === LeadStatus.LOST ? 'REJECTED' : 'SUCCESSFUL',
                    duration: 0,
                    agentName: authorName,
                    notes: `✏️ ثبت گزارش فعالیت و تغییر اطلاعات سرنخ (CRM) توسط ${authorName}:
${changes.join('\n')}`,
                    timestamp: nowFa
                });

                window.dispatchEvent(new Event('crm_call_logs_updated'));
            }

            if (updatedUser.leadStatus === LeadStatus.LOST && updatedUser.failReason) {
                try {
                    await createCallLog({
                        userId,
                        customerName: updatedUser.FullName || '',
                        customerNumber: updatedUser.Number || '',
                        callType: 'OUTBOUND',
                        callStatus: 'REJECTED',
                        duration: 0,
                        agentName: authorName,
                        notes: `❌ ثبت علت شکست و ناموفق شدن معامله: ${updatedUser.failReason}${updatedUser.failExplanation ? ` (${updatedUser.failExplanation})` : ''}`,
                        timestamp: nowFa
                    });
                } catch (cErr) {
                    console.warn("Failed to create call log on LOST edit:", cErr);
                }
            }

            if (onUserUpdate) {
                onUserUpdate(finalSavedUser);
            }

            // Fetch journals to immediately show on history timeline
            fetchJournals(true);

            setToastType('success');
            setToastMessage('مشخصات مشتری با موفقیت ذخیره شد.');
            
            // Switch back to combined history to see the result
            setActiveTab('COMBINED_HISTORY');
        } catch (err) {
            console.error("Failed to save lead info:", err);
            setToastType('error');
            setToastMessage('خطا در ذخیره‌سازی اطلاعات سرنخ.');
        } finally {
            setIsSavingEditLead(false);
        }
    };

    // Operator Filter defined above at line 110

    const fetchJournals = useCallback(async (force = false) => {
        const userId = fullUserDetails?.id || lead?.id || targetUser?.id;
        const userNumber = fullUserDetails?.Number || lead?.Number || targetUser?.Number || '';
        const leadName = fullUserDetails?.FullName || lead?.FullName || targetUser?.FullName || '';
        if (!userId && !userNumber) return;

        const currentLeadKey = `${userId || ''}_${userNumber || ''}_${operatorFilter}`;
        if (!force && lastFetchedKeyRef.current === currentLeadKey && !hasFetchError) {
            return;
        }

        // Reset previous customer's timeline immediately when switching customers
        if (lastFetchedKeyRef.current && lastFetchedKeyRef.current !== currentLeadKey) {
            setJournals([]);
            setCallLogs([]);
            setCrmMeetings([]);
            setTelephonyLogs([]);
        }

        setIsJournalLoading(true);
        setIsCallLogsLoading(true);
        setIsCrmMeetingsLoading(true);
        setIsTelephonyLoading(true);
        setHasFetchError(false);
        setFetchErrorMessage(null);

        try {
            // Priority: use userId if available, otherwise userNumber
            const primaryParam = userId ? Number(userId) : userNumber;
            const needStaffFetch = (!propStaffUsers || propStaffUsers.length === 0) && fetchedStaffUsers.length === 0;
            const opFilter = operatorFilter && operatorFilter !== 'ALL' ? operatorFilter : undefined;
            const [journalData, callLogData, meetingData, telephonyData, staffData] = await Promise.all([
                getCustomerJournals(primaryParam),
                userNumber
                    ? getCallLogs(opFilter, userNumber).catch(err => {
                        console.error("Failed to fetch CRM call logs:", err);
                        return [] as CrmCallLog[];
                    })
                    : Promise.resolve([] as CrmCallLog[]),
                userId
                    ? getCrmMeetings(userId).catch(err => {
                        console.error("Failed to fetch CRM meetings:", err);
                        return [] as CrmMeeting[];
                    })
                    : Promise.resolve([] as CrmMeeting[]),
                getTelephonyCallLogs(userNumber).catch(err => {
                    console.warn("Failed to fetch VoIP telephony logs:", err);
                    return [] as TelephonyCallLog[];
                }),
                needStaffFetch ? getStaffUsers().catch(() => [] as StaffUser[]) : Promise.resolve(null)
            ]);
            if (Array.isArray(staffData) && staffData.length > 0) {
                setFetchedStaffUsers(staffData);
            }

            const normalizedUserNum = userNumber
                ? String(userNumber)
                    .replace(/[۰-۹]/g, d => '۰۱۲۳۴۵۶۷۸۹'.indexOf(d).toString())
                    .replace(/[٠-٩]/g, d => '٠١٢٣٤٥٦٧٨٩'.indexOf(d).toString())
                    .replace(/\D/g, '')
                : '';
            const last10User = normalizedUserNum
                ? normalizedUserNum.substring(Math.max(0, normalizedUserNum.length - 10))
                : '';

            // Defensive filter so records from other customers can never appear in the timeline
            const filteredJournals = (journalData || []).filter(j => {
                if (!j) return false;
                if (userId && j.userId !== undefined && j.userId !== null && String(j.userId).trim() !== '') {
                    return Number(j.userId) === Number(userId);
                }
                const jNumRaw = (j as any).customerNumber || (j as any).number || (j as any).customer_phone || '';
                if (jNumRaw && last10User) {
                    const jNorm = String(jNumRaw).replace(/\D/g, '');
                    const last10J = jNorm.substring(Math.max(0, jNorm.length - 10));
                    return last10J === last10User;
                }
                return !userId;
            });
            setJournals(filteredJournals);
            setTelephonyLogs(telephonyData || []);
            if (onTelephonyLogsLoaded && userNumber) {
                onTelephonyLogsLoaded(userNumber, telephonyData || []);
            }

            const genericPlaceholderNames = new Set(['مشتری', 'نامشخص', 'کاربر', 'بدون نام']);
            const cleanLeadName = leadName ? leadName.trim() : '';
            const filteredMeetings = (meetingData || []).filter(m => {
                if (userId && m.userId && Number(m.userId) === Number(userId)) return true;

                const normalizedMeetingNum = String(m.customerNumber || '').replace(/\D/g, '');
                if (normalizedMeetingNum && last10User) {
                    const last10Meeting = normalizedMeetingNum.substring(Math.max(0, normalizedMeetingNum.length - 10));
                    if (last10Meeting === last10User) return true;
                }

                if (cleanLeadName && m.customerName && !genericPlaceholderNames.has(cleanLeadName)) {
                    if (m.customerName.trim() === cleanLeadName) return true;
                }
                return false;
            });
            setCrmMeetings(filteredMeetings);

            const filteredLogs = (callLogData || []).filter(log => {
                if (userId && log.userId && Number(log.userId) === Number(userId)) return true;

                const normalizedLogNum = String(log.customerNumber || (log as any).destination || (log as any).cid || '').replace(/\D/g, '');
                if (normalizedLogNum && last10User) {
                    const last10Log = normalizedLogNum.substring(Math.max(0, normalizedLogNum.length - 10));
                    return last10Log === last10User;
                }
                return false;
            });
            setCallLogs(filteredLogs);
            lastFetchedKeyRef.current = currentLeadKey;
        } catch (e: any) {
            console.error("Failed to fetch journals, call logs, meetings or VoIP logs", e);
            setHasFetchError(true);
            setFetchErrorMessage(e?.message || 'خطا در دریافت اطلاعات از سرور. لطفاً مجدداً تلاش نمایید.');
        } finally {
            setIsJournalLoading(false);
            setIsCallLogsLoading(false);
            setIsCrmMeetingsLoading(false);
            setIsTelephonyLoading(false);
        }
    }, [fullUserDetails, lead, targetUser, hasFetchError, operatorFilter, propStaffUsers, fetchedStaffUsers.length, onTelephonyLogsLoaded]);

    useEffect(() => {
        if (isOpen && activeTab === 'COMBINED_HISTORY') {
            fetchJournals();
        }
    }, [activeTab, isOpen, fetchJournals]);

    const resetRegSurvey = () => {
        setRegQ1Type('');
        setRegQ1Detail('');
        setRegQ2Channel('');
        setRegQ3Consultation('');
        setRegQ4Staff('');
        setRegQ5Satisfaction('');
        setRegComment('');
    };

    const resetDelSurvey = () => {
        setDelQ1(null);
        setDelQ2(null);
        setDelQ3(null);
        setDelQ4(null);
        setDelQ5(null);
        setDelQ6(null);
        setDelComment('');
        setExtraDelAnswers({});
    };

    const handleAddJournal = async () => {
        if (!newJournalContent.trim() || isJournalSending) return;
        const userId = fullUserDetails?.id || lead?.id || targetUser?.id;
        const userNumber = fullUserDetails?.Number || lead?.Number || targetUser?.Number || '';
        if (!userId && !userNumber) return;

        setIsJournalSending(true);
        try {
            await createCustomerJournal({
                userId: userId ? Number(userId) : undefined,
                number: userNumber,
                customerNumber: userNumber,
                content: newJournalContent,
                author: currentUser?.full_name || currentUser?.username || 'کاربر سیستم'
            });
            setNewJournalContent('');
            fetchJournals(true);
        } catch (e) {
            console.error("Failed to add journal", e);
            setValidationError('خطا در ثبت گزارش جدید.');
        } finally {
            setIsJournalSending(false);
        }
    };

    const handleSaveManualCallLog = async () => {
        if (!callNotes.trim() || isJournalSending) return;
        const userId = fullUserDetails?.id || lead?.id;
        if (!userId) return;

        setIsJournalSending(true);
        setValidationError(null);

        const durationTotal = callStatus === 'SUCCESSFUL' ? (durationMin * 60 + durationSec) : 0;
        
        let pTime = '1405/03/28 12:00';
        try {
            const now = new Date();
            const formatted = new Intl.DateTimeFormat('fa-IR', {
                year: 'numeric',
                month: '2-digit',
                day: '2-digit',
                hour: '2-digit',
                minute: '2-digit',
                hour12: false
            }).format(now);
            
            // Convert Persian digits to English digits
            let cleaned = formatted.replace(/،/g, '').replace(/\s+/g, ' ');
            const persianDigits = [/۰/g, /۱/g, /۲/g, /۳/g, /۴/g, /۵/g, /۶/g, /۷/g, /۸/g, /۹/g];
            for (let i = 0; i < 10; i++) {
                cleaned = cleaned.replace(persianDigits[i], String(i));
            }
            pTime = cleaned;
        } catch (e) {
            console.error(e);
        }

        try {
            // 1. Create Call Log via API
            await createCallLog({
                userId,
                customerName: targetUser?.FullName || 'ناشناس',
                customerNumber: targetUser?.Number || '',
                callType,
                callStatus,
                duration: durationTotal,
                agentName: currentUser?.full_name || currentUser?.username || 'کاربر سیستم',
                followUpPhone: manualFollowUpPhone || undefined,
                notes: callNotes.trim(),
                timestamp: pTime
            });

            // 2. Add Journal Entry for the customer history timeline
            const callTypeLabel = callType === 'INBOUND' ? 'ورودی' : 'خروجی';
            let callStatusLabel = 'موفق';
            if (callStatus === 'MISSED') callStatusLabel = 'از دست رفته';
            else if (callStatus === 'NO_ANSWER') callStatusLabel = 'بدون پاسخ';
            else if (callStatus === 'BUSY') callStatusLabel = 'مشغول';
            else if (callStatus === 'REJECTED') callStatusLabel = 'رد تماس';

            const durationStr = durationTotal > 0 ? ` (مدت زمان مکالمه: ${durationMin} دقیقه و ${durationSec} ثانیه)` : '';
            const followUpPhoneStr = manualFollowUpPhone ? ` (خط پیگیری: ${manualFollowUpPhone})` : '';
            const journalContent = `📞 لاگ تماس تلفنی ${callTypeLabel}${followUpPhoneStr} [وضعیت: ${callStatusLabel}]${durationStr}:\n${callNotes.trim()}`;

            await createCustomerJournal({
                userId,
                content: journalContent,
                author: currentUser?.full_name || currentUser?.username || 'کاربر سیستم'
            });

            // 3. Reset form and refresh list
            setCallNotes('');
            setDurationMin(0);
            setDurationSec(0);
            setManualFollowUpPhone('');
            setLogFormTab('NOTE'); // Go back to note tab

            window.dispatchEvent(new Event('crm_call_logs_updated'));
            fetchJournals(true);
        } catch (e) {
            console.error("Failed to save manual call log", e);
            setValidationError('خطا در ثبت لاگ تماس تلفنی جدید.');
        } finally {
            setIsJournalSending(false);
        }
    };

    const handleSaveMeeting = async () => {
        if (!meetingDate.trim() || !meetingTime.trim() || !meetingLocation.trim() || isJournalSending) {
            setValidationError('لطفا تمامی فیلدهای الزامی ملاقات حضوری (تاریخ، ساعت و محل جلسه) را وارد کنید.');
            return;
        }

        const userId = fullUserDetails?.id || lead?.id;
        if (!userId) return;

        setIsJournalSending(true);
        setValidationError(null);

        const isEditing = editingMeetingId !== null && editingMeetingId !== undefined;
        const journalContent = isEditing 
            ? `📝 ویرایش و به‌روزرسانی ملاقات حضوری:
مرحله: ${meetingStage}
زمان جلسه: ${meetingDate.trim()} ساعت ${meetingTime.trim()}
محل جلسه: ${meetingLocation.trim()}
نتیجه و توضیحات جدید: ${meetingResult.trim() || 'بدون توضیحات اضافی'}`
            : `🤝 ملاقات حضوری:
مرحله: ${meetingStage}
زمان جلسه: ${meetingDate.trim()} ساعت ${meetingTime.trim()}
محل جلسه: ${meetingLocation.trim()}
نتیجه و توضیحات: ${meetingResult.trim() || 'بدون توضیحات اضافی'}`;

        try {
            if (isEditing) {
                // Update real CRM meeting
                await updateCrmMeeting({
                    id: editingMeetingId!,
                    userId,
                    customerName: fullUserDetails?.FullName || lead?.FullName || 'مشتری',
                    customerNumber: fullUserDetails?.Number || lead?.Number || '',
                    stage: meetingStage,
                    meetingDate: meetingDate.trim(),
                    meetingTime: meetingTime.trim(),
                    meetingLocation: meetingLocation.trim(),
                    meetingResult: meetingResult.trim(),
                    agentName: currentUser?.full_name || currentUser?.username || 'کاربر سیستم'
                });
            } else {
                // Create real CRM meeting
                await createCrmMeeting({
                    userId,
                    customerName: fullUserDetails?.FullName || lead?.FullName || 'مشتری',
                    customerNumber: fullUserDetails?.Number || lead?.Number || '',
                    stage: meetingStage,
                    meetingDate: meetingDate.trim(),
                    meetingTime: meetingTime.trim(),
                    meetingLocation: meetingLocation.trim(),
                    meetingResult: meetingResult.trim(),
                    agentName: currentUser?.full_name || currentUser?.username || 'کاربر سیستم'
                });
            }

            // 2. Create customer journal timeline entry
            await createCustomerJournal({
                userId,
                content: journalContent,
                author: currentUser?.full_name || currentUser?.username || 'کاربر سیستم'
            });

            // Automatically set lead status to MEETING (جلسه حضوری)
            if (lead && lead.leadStatus !== LeadStatus.MEETING && onStatusChange) {
                await onStatusChange(userId, LeadStatus.MEETING);
            }

            // Reset form
            setEditingMeetingId(null);
            setMeetingStage('دعوت');
            setMeetingDate(getTodayJalaliDate());
            setMeetingTime('10:00');
            setMeetingLocation('نمایشگاه مرکزی');
            setMeetingResult('');
            setLogFormTab('NOTE');

            fetchJournals(true);
        } catch (e) {
            console.error("Failed to save meeting log", e);
            setValidationError('خطا در ثبت ملاقات حضوری جدید.');
        } finally {
            setIsJournalSending(false);
        }
    };

    const handlePrefillMeeting = (meeting: { id?: number | string; stage: string; dateTime: string; location: string; result: string }) => {
        setLogFormTab('MEETING');
        setEditingMeetingId(meeting.id || null);
        if (meeting.stage === 'دعوت' || meeting.stage === 'تعیین وقت' || meeting.stage === 'برگزار شد' || meeting.stage === 'برگزار نشد') {
            setMeetingStage(meeting.stage);
        } else {
            setMeetingStage('دعوت');
        }
        
        const parts = meeting.dateTime.split(' ساعت ');
        if (parts.length === 2) {
            setMeetingDate(parts[0]);
            setMeetingTime(parts[1]);
        } else {
            setMeetingDate(meeting.dateTime);
            setMeetingTime('10:00');
        }
        
        setMeetingLocation(meeting.location);
        setMeetingResult(meeting.result);
        
        const container = document.getElementById('log-activity-form');
        if (container) {
            container.scrollIntoView({ behavior: 'smooth' });
        }
    };

    const handleQuickStatusChange = async (newStatus: LeadStatus) => {
        const userId = fullUserDetails?.id || lead?.id;
        if (!userId || isJournalSending) return;

        if (newStatus === LeadStatus.LOST) {
            if (onStatusChange) {
                await onStatusChange(userId, newStatus);
                fetchJournals();
            }
            return;
        }

        setIsJournalSending(true);
        try {
            const authorName = currentUser?.full_name || currentUser?.username || 'کاربر سیستم';
            await createCustomerJournal({
                userId,
                content: `تغییر وضعیت سرنخ به "${newStatus}"`,
                author: authorName
            });

            if (onStatusChange) {
                await onStatusChange(userId, newStatus);
            }
            fetchJournals();
        } catch (e) {
            console.error("Failed to update status and register journal", e);
        } finally {
            setIsJournalSending(false);
        }
    };

    // Surveys Submission to CRM Journals
    const handleSaveRegSurvey = async () => {
        if (!regQ1Type || !regQ2Channel || !regQ3Consultation || !regQ4Staff || !regQ5Satisfaction) {
            setValidationError('لطفا به تمامی سوالات الزامی نظرسنجی پاسخ دهید.');
            return;
        }

        const userId = fullUserDetails?.id || lead?.id;
        if (!userId) return;

        const content = `📝 گزارش نظرسنجی ثبت‌نام / خرید:
۱. نوع ثبت‌نام: ${regQ1Type === 'internet' ? 'اینترنتی' : 'حضوری'} (${regQ1Detail || 'بدون جزئیات'})
۲. نحوه آشنایی با ما: ${regQ2Channel}
۳. دریافت مشاوره قبل از ثبت‌نام: ${regQ3Consultation === 'yes' ? 'بله' : 'خیر'}
۴. تکمیل مدارک توسط کارشناس: ${regQ4Staff}
۵. رضایت از برخورد پرسنل و مراحل ثبت‌نام: ${regQ5Satisfaction === 'yes' ? 'بله' : 'خیر'}
${regComment ? `توضیحات تکمیلی: ${regComment}` : ''}`;

        setIsJournalSending(true);
        try {
            await createCustomerJournal({
                userId,
                content,
                author: currentUser?.full_name || currentUser?.username || 'کاربر سیستم'
            });
            resetRegSurvey();
            fetchJournals();
            window.dispatchEvent(new Event('crm_customer_journals_updated'));
            setValidationError(null);
            alert('گزارش نظرسنجی ثبت‌نام با موفقیت ثبت و به تاریخچه اضافه شد.');
        } catch (e) {
            console.error("Failed to save survey", e);
            setValidationError('خطا در ذخیره‌سازی نظرسنجی.');
        } finally {
            setIsJournalSending(false);
        }
    };

    const handleSaveDeliverySurvey = async () => {
        const deliveryTemplate = surveyTemplates.find((t) => t.kind === 'delivery');
        const activeQuestions = (deliveryTemplate?.questions || []).filter((q) => q.enabled);

        // Check core questions that are enabled & required
        const missingCore = [
            { key: 'q1Speed', val: delQ1 },
            { key: 'q2Process', val: delQ2 },
            { key: 'q3Staff', val: delQ3 },
            { key: 'q4Quality', val: delQ4 },
            { key: 'q5Info', val: delQ5 },
            { key: 'q6Facilities', val: delQ6 },
        ].some((item) => {
            const cfg = activeQuestions.find((q) => q.metricKey === item.key);
            if (cfg && (!cfg.enabled || !cfg.required)) return false;
            return item.val === null;
        });

        if (missingCore) {
            setValidationError('لطفا به تمامی سوالات الزامی از ۰ تا ۱۰ امتیاز دهید.');
            return;
        }

        const extraQuestions = activeQuestions.filter((q) => !q.metricKey);
        const missingExtra = extraQuestions.some(
            (q) => q.required && (extraDelAnswers[q.id] === undefined || extraDelAnswers[q.id] === null || extraDelAnswers[q.id] === '')
        );
        if (missingExtra) {
            setValidationError('لطفا به سوالات تکمیلی الزامی پاسخ دهید.');
            return;
        }

        const userId = fullUserDetails?.id || lead?.id;
        if (!userId) return;

        const qText = (metricKey: string, fallback: string) =>
            activeQuestions.find((q) => q.metricKey === metricKey)?.text || fallback;

        const lines: string[] = ['🚗 نظرسنجی تحویل خودرو:'];
        if (delQ1 !== null) lines.push(`${qText('q1Speed', '۱. رضایت از سرعت خدمات نمایندگی')}: [${delQ1} از ۱۰]`);
        if (delQ2 !== null) lines.push(`${qText('q2Process', '۲. رضایت از فرایند تحویل خودرو (مدارک، زمان، توضیحات هنگام تحویل)')}: [${delQ2} از ۱۰]`);
        if (delQ3 !== null) lines.push(`${qText('q3Staff', '۳. رضایت از برخورد و پاسخگویی پرسنل نمایندگی')}: [${delQ3} از ۱۰]`);
        if (delQ4 !== null) lines.push(`${qText('q4Quality', '۴. رضایت از سلامت و کیفیت خودرو تحویل‌شده')}: [${delQ4} از ۱۰]`);
        if (delQ5 !== null) lines.push(`${qText('q5Info', '۵. رضایت از اطلاع‌رسانی نمایندگی (تماس‌ها، پیامک‌ها و توضیحات)')}: [${delQ5} از ۱۰]`);
        if (delQ6 !== null) lines.push(`${qText('q6Facilities', '۶. رضایت از امکانات رفاهی نمایندگی (اتاق انتظار، نوشیدنی، پارکینگ)')}: [${delQ6} از ۱۰]`);

        extraQuestions.forEach((q) => {
            const ans = extraDelAnswers[q.id];
            if (ans === undefined || ans === null || ans === '') return;
            lines.push(q.type === 'scale_0_10' ? `- ${q.text}: [${ans} از ۱۰]` : `- ${q.text}: ${ans}`);
        });
        if (delComment) {
            lines.push(`توضیحات تکمیلی: ${delComment}`);
        }
        const content = lines.join('\n');

        setIsJournalSending(true);
        try {
            await createCustomerJournal({
                userId,
                content,
                author: currentUser?.full_name || currentUser?.username || 'کاربر سیستم'
            });
            resetDelSurvey();
            fetchJournals();
            window.dispatchEvent(new Event('crm_customer_journals_updated'));
            setValidationError(null);
            alert('نظرسنجی تحویل خودرو با موفقیت ثبت و به تاریخچه اضافه شد.');
        } catch (e) {
            console.error("Failed to save survey", e);
            setValidationError('خطا در ذخیره‌سازی نظرسنجی.');
        } finally {
            setIsJournalSending(false);
        }
    };

    const handleSaveCustomSurvey = async () => {
        const customTemplates = surveyTemplates.filter((t) => t.kind === 'custom' && t.enabled);
        const activeTpl = customTemplates.find((t) => t.id === selectedCustomTemplateId) || customTemplates[0];
        if (!activeTpl) {
            setValidationError('هیچ پرسشنامه سفارشی فعالی انتخاب نشده است.');
            return;
        }
        const enabledQuestions = activeTpl.questions.filter((q) => q.enabled);
        const missing = enabledQuestions.some((q) => {
            if (!q.required) return false;
            const v = customAnswers[q.id];
            return v === undefined || v === null || String(v).trim() === '';
        });
        if (missing) {
            setValidationError('لطفا به تمامی سوالات الزامی پرسشنامه پاسخ دهید.');
            return;
        }

        const userId = fullUserDetails?.id || lead?.id;
        if (!userId) return;

        const numericScores: number[] = [];
        const lines: string[] = [`📋 گزارش نظرسنجی: ${activeTpl.title}`];
        enabledQuestions.forEach((q) => {
            const ans = customAnswers[q.id];
            if (ans === undefined || ans === null || String(ans).trim() === '') return;
            if (q.type === 'scale_0_10' && typeof ans === 'number') {
                numericScores.push(ans);
                lines.push(`- ${q.text}: [${ans} از ۱۰]`);
            } else {
                lines.push(`- ${q.text}: ${ans}`);
            }
        });
        if (numericScores.length > 0) {
            const avg = Number((numericScores.reduce((a, b) => a + b, 0) / numericScores.length).toFixed(1));
            lines.push(`⭐️ میانگین امتیاز: ${avg} از ۱۰`);
        }
        if (customComment.trim()) {
            lines.push(`توضیحات تکمیلی: ${customComment.trim()}`);
        }

        setIsJournalSending(true);
        try {
            await createCustomerJournal({
                userId,
                content: lines.join('\n'),
                author: currentUser?.full_name || currentUser?.username || 'کاربر سیستم'
            });
            setCustomAnswers({});
            setCustomComment('');
            fetchJournals();
            window.dispatchEvent(new Event('crm_customer_journals_updated'));
            setValidationError(null);
            alert('پرسشنامه نظرسنجی با موفقیت ثبت شد.');
        } catch (e) {
            console.error('Failed to save custom survey', e);
            setValidationError('خطا در ذخیره‌سازی پرسشنامه.');
        } finally {
            setIsJournalSending(false);
        }
    };

    // Formatting date
    const formatDate = (dateString: string) => {
        if (!dateString) return '-';
        try {
            const parsableDateString = dateString.replace(' ', 'T');
            return new Intl.DateTimeFormat('fa-IR', {
                year: 'numeric',
                month: '2-digit',
                day: '2-digit',
                hour: '2-digit',
                minute: '2-digit',
            }).format(new Date(parsableDateString));
        } catch (e) {
            return dateString;
        }
    };

    const parseMeetingContent = (content: string) => {
        const lines = (content || '').toString().split('\n');
        let stage = 'دعوت';
        let dateTime = '';
        let location = '';
        let result = '';

        for (const line of lines) {
            const trimmed = (line || '').toString().trim();
            if (trimmed.startsWith('مرحله:')) {
                stage = trimmed.substring(trimmed.indexOf(':') + 1).trim();
            } else if (trimmed.startsWith('زمان جلسه:')) {
                dateTime = trimmed.substring(trimmed.indexOf(':') + 1).trim();
            } else if (trimmed.startsWith('محل جلسه:')) {
                location = trimmed.substring(trimmed.indexOf(':') + 1).trim();
            } else if (trimmed.startsWith('نتیجه و توضیحات:') || trimmed.startsWith('نتیجه و توضیحات جدید:')) {
                result = trimmed.substring(trimmed.indexOf(':') + 1).trim();
            }
        }
        return { stage, dateTime, location, result };
    };

    // Compile combined list of both messages, journals, and call logs sorted by date
    const getCombinedTimeline = () => {
        const list: Array<{
            id: string;
            type: 'MESSAGE' | 'JOURNAL' | 'CALL_LOG' | 'MEETING' | 'TELEPHONY_CALL';
            content: string;
            createdAt: string;
            parsedDate: Date;
            author?: string;
            receive?: number;
            media?: string;
            callLog?: CrmCallLog;
            telephonyLog?: TelephonyCallLog;
            meeting?: {
                id?: number | string;
                stage: string;
                dateTime: string;
                location: string;
                result: string;
                author: string;
                originalJournalId: number;
            };
        }> = [];

        const parseDateSafely = (dateStr: string) => {
            if (!dateStr) return new Date();
            let clean = dateStr.trim().replace('T', ' ');
            
            // If it's a Jalali date (starts with '140')
            if (clean.startsWith('140')) {
                try {
                    const parts = clean.split(' ');
                    const dateParts = parts[0].split(/[\/\-]/);
                    const timeParts = parts[1] ? parts[1].split(':') : ['0', '0', '0'];
                    
                    const jYear = parseInt(dateParts[0], 10);
                    const jMonth = parseInt(dateParts[1], 10);
                    const jDay = parseInt(dateParts[2], 10);
                    
                    const hour = timeParts[0] ? parseInt(timeParts[0], 10) : 0;
                    const minute = timeParts[1] ? parseInt(timeParts[1], 10) : 0;
                    const second = timeParts[2] ? parseInt(timeParts[2], 10) : 0;

                    // Jalali to Gregorian conversion (roughly +621 or +622 depending on month)
                    // This is highly accurate for chronological sorting!
                    let gYear = jYear + 621;
                    // Approximate the month offset
                    let gMonth = jMonth + 2; 
                    if (gMonth > 11) {
                        gMonth -= 12;
                        gYear += 1;
                    }
                    const d = new Date(gYear, gMonth, jDay, hour, minute, second);
                    if (!isNaN(d.getTime())) return d;
                } catch (e) {
                    console.error("Failed to parse Jalali date in timeline", e);
                }
            }
            
            try {
                const d = new Date(clean.replace(' ', 'T'));
                if (!isNaN(d.getTime())) return d;
            } catch {}
            
            return new Date();
        };

        // Add Messages
        messages.forEach(msg => {
            list.push({
                id: `msg-${msg.id}`,
                type: 'MESSAGE',
                content: msg.Message,
                createdAt: msg.createdAt,
                parsedDate: parseDateSafely(msg.createdAt),
                receive: msg.receive,
                media: msg.media
            });
        });

        // Keep track of times/dates of meetings we loaded from structured database
        const addedMeetingTimes = new Set<string>();

        // 1. Add structured CRM Meetings from DB
        crmMeetings.forEach(m => {
            const dateTimeStr = `${m.meetingDate} ساعت ${m.meetingTime}`;
            addedMeetingTimes.add(dateTimeStr);
            list.push({
                id: `crm-meeting-${m.id}`,
                type: 'MEETING',
                content: m.meetingResult || '',
                createdAt: m.createdAt || new Date().toLocaleString('fa-IR'),
                parsedDate: parseDateSafely(m.createdAt || ''),
                author: m.agentName,
                meeting: {
                    id: m.id,
                    stage: m.stage,
                    dateTime: dateTimeStr,
                    location: m.meetingLocation,
                    result: m.meetingResult || '',
                    author: m.agentName || 'کاربر سیستم',
                    originalJournalId: m.id ? Number(m.id) : 0
                }
            });
        });

        // 2. Add Journals (filter out manual call logs and deduplicate meetings)
        journals.forEach(j => {
            const jContent = (j?.content || '').toString();
            if (jContent.startsWith('📞 لاگ تماس تلفنی')) {
                return; // skip duplicate manual journal
            }
            const isMeetingJournal = jContent.includes('ملاقات حضوری') && (jContent.includes('زمان جلسه:') || jContent.includes('مرحله:'));
            if (isMeetingJournal) {
                const { stage, dateTime, location, result } = parseMeetingContent(j.content);
                // Deduplicate if we already added a CRM meeting at this exact time
                if (addedMeetingTimes.has(dateTime)) {
                    return;
                }
                list.push({
                    id: `meeting-journal-${j.id}`,
                    type: 'MEETING',
                    content: j.content,
                    createdAt: j.createdAt,
                    parsedDate: parseDateSafely(j.createdAt),
                    author: j.author,
                    meeting: {
                        stage,
                        dateTime,
                        location,
                        result,
                        author: j.author || 'کاربر سیستم',
                        originalJournalId: Number(j.id)
                    }
                });
                return;
            }
            list.push({
                id: `journal-${j.id}`,
                type: 'JOURNAL',
                content: j.content,
                createdAt: j.createdAt,
                parsedDate: parseDateSafely(j.createdAt),
                author: j.author
            });
        });

        // Add Call Logs
        callLogs.forEach(log => {
            list.push({
                id: `calllog-${log.id}`,
                type: 'CALL_LOG',
                content: log.notes,
                createdAt: log.timestamp,
                parsedDate: parseDateSafely(log.timestamp),
                author: log.agentName,
                callLog: log
            });
        });

        // Add Telephony VoIP Call Logs grouped by CID (collecting all operators/destinations)
        const cidMap = new Map<string, { logs: TelephonyCallLog[]; primary: TelephonyCallLog }>();
        const noCidLogs: TelephonyCallLog[] = [];

        telephonyLogs.forEach(tLog => {
            const cidKey = tLog.cid ? String(tLog.cid).trim() : '';
            if (cidKey) {
                if (!cidMap.has(cidKey)) {
                    cidMap.set(cidKey, { logs: [tLog], primary: tLog });
                } else {
                    cidMap.get(cidKey)!.logs.push(tLog);
                }
            } else {
                noCidLogs.push(tLog);
            }
        });

        const aliases = getResponderAliases();
        const customerNumForResolve = targetUser?.Number || lead?.Number || '';

        const processTelephonyGroup = (primary: TelephonyCallLog, allLogsForCid: TelephonyCallLog[]) => {
            const answeredLogs = allLogsForCid.filter(l => (Number(l.callDuration) || 0) > 5);
            const isAnswered = answeredLogs.length > 0;
            
            // If answered, make the *first successful log* the primary one for display
            const activePrimary = isAnswered ? answeredLogs[0] : primary;
            // Only show successful operators if answered
            const logsToUse = isAnswered ? answeredLogs : allLogsForCid;
            const rawResponders = Array.from(
                new Set(logsToUse.map(l => extractResponderIdentifier(l, customerNumForResolve)).filter(Boolean))
            );
            const resolvedLabels = rawResponders.map(rawId => {
                const res = resolveTelephonyResponderName(rawId, effectiveStaffUsers, aliases);
                return res.isNameResolved && res.rawFormatted && res.rawFormatted !== res.name
                    ? `${res.name} (${res.rawFormatted})`
                    : res.name;
            });
            const fallbackResolved = resolveTelephonyResponderName(
                extractResponderIdentifier(activePrimary, customerNumForResolve),
                effectiveStaffUsers,
                aliases
            );
            const destinationsStr = resolvedLabels.length > 0
                ? resolvedLabels.join('، ')
                : (fallbackResolved.isNameResolved && fallbackResolved.rawFormatted !== fallbackResolved.name
                    ? `${fallbackResolved.name} (${fallbackResolved.rawFormatted})`
                    : fallbackResolved.name);
            
            const isInbound = activePrimary.direction === 'enterprise_did' || activePrimary.direction?.toLowerCase().includes('in');

            list.push({
                id: `telephony-${activePrimary.id || activePrimary.cid || Math.random()}`,
                type: 'TELEPHONY_CALL',
                content: `تماس ${isInbound ? 'ورودی' : 'خروجی'} سانترال تلفنی (VoIP)${activePrimary.queueName ? ` - صف: ${activePrimary.queueName}` : ''}${resolvedLabels.length > 1 ? ` [پاسخگویان: ${destinationsStr}]` : ` [پاسخگو: ${destinationsStr}]`}${activePrimary.cid ? ` (CID: ${activePrimary.cid})` : ''}`,
                createdAt: activePrimary.callTime || activePrimary.created_at || '',
                parsedDate: parseDateSafely(activePrimary.callTime || activePrimary.created_at || ''),
                author: destinationsStr,
                telephonyLog: {
                    ...activePrimary,
                    destination: destinationsStr
                }
            });
        };

        cidMap.forEach(({ logs, primary }) => {
            processTelephonyGroup(primary, logs);
        });

        noCidLogs.forEach(tLog => {
            processTelephonyGroup(tLog, [tLog]);
        });

        // Sort descending: newest first
        return list.sort((a, b) => b.parsedDate.getTime() - a.parsedDate.getTime());
    };

    // Helper to get unique telephony groups by CID
    const getUniqueTelephonyGroups = () => {
        const cidMap = new Map<string, { logs: TelephonyCallLog[]; primary: TelephonyCallLog }>();
        const noCidLogs: TelephonyCallLog[] = [];

        telephonyLogs.forEach(tLog => {
            const cidKey = tLog.cid ? String(tLog.cid).trim() : '';
            if (cidKey) {
                if (!cidMap.has(cidKey)) {
                    cidMap.set(cidKey, { logs: [tLog], primary: tLog });
                } else {
                    cidMap.get(cidKey)!.logs.push(tLog);
                }
            } else {
                noCidLogs.push(tLog);
            }
        });

        const groups: Array<{ primary: TelephonyCallLog; logs: TelephonyCallLog[]; isAnswered: boolean }> = [];
        cidMap.forEach(({ logs, primary }) => {
            const answeredLogs = logs.filter(l => (Number(l.callDuration) || 0) > 5);
            const isAnswered = answeredLogs.length > 0;
            // Use the first answered log as primary if answered
            const primaryToUse = isAnswered ? answeredLogs[0] : primary;
            groups.push({ primary: primaryToUse, logs, isAnswered });
        });
        noCidLogs.forEach(tLog => {
            const isAnswered = (Number(tLog.callDuration) || 0) > 5;
            groups.push({ primary: tLog, logs: [tLog], isAnswered });
        });
        return groups;
    };

    const effectiveDateRange = useMemo<DateRangeMs | null>(() => {
        return applyParentDateRange && dateRange ? dateRange : null;
    }, [applyParentDateRange, dateRange]);

    const telephonyAnalyticsSummary = useMemo(() => {
        return analyzeCustomerCalls(
            targetUser?.Number || lead?.Number || '',
            telephonyLogs,
            effectiveStaffUsers,
            getResponderAliases(),
            callLogs,
            effectiveDateRange
        );
    }, [targetUser?.Number, lead?.Number, telephonyLogs, effectiveStaffUsers, aliasRevision, callLogs, effectiveDateRange]);

    if (!isOpen || !lead) return null;

    const leadName = lead.FullName || fullUserDetails?.FullName;
    const leadNumber = lead.Number;
    const timelineItems = getCombinedTimeline();

    // Scan for submitted surveys in journals list
    const historicalRegSurveys = journals.filter(j => (j?.content || '').toString().includes('📝 گزارش نظرسنجی ثبت‌نام / خرید'));
    const historicalDelSurveys = journals.filter(j => (j?.content || '').toString().includes('🚗 نظرسنجی تحویل خودرو'));
    const historicalCustomSurveys = journals.filter(j => (j?.content || '').toString().includes('📋 گزارش نظرسنجی'));

    // Parser for delivery survey entries (supports 0-10 scale accurately)
    const parseDeliverySurvey = (journal: CustomerJournal) => {
        const content = toEnglishDigits((journal?.content || '').toString());
        if (!content.includes('🚗 نظرسنجی تحویل خودرو')) return null;

        const lines = content.split('\n');
        let q1: number | null = null;
        let q2: number | null = null;
        let q3: number | null = null;
        let q4: number | null = null;
        let q5: number | null = null;
        let q6: number | null = null;
        let comment = '';

        const extractScore = (str: string): number | null => {
            const match = str.match(/\[(\d+)\s*(?:از|\/)\s*10\]/) || str.match(/(\d+)\s*(?:از|\/)\s*10/);
            if (!match) return null;
            const v = parseInt(match[1], 10);
            return Number.isFinite(v) && v >= 0 && v <= 10 ? v : null;
        };

        lines.forEach(line => {
            const l = (line || '').toString();
            if (l.includes('سرعت')) {
                q1 = extractScore(l);
            } else if (l.includes('فرایند') || l.includes('تحویل خودرو') || l.includes('مدارک') || l.includes('توضیحات هنگام')) {
                if (!l.startsWith('🚗')) q2 = extractScore(l);
            } else if (l.includes('برخورد') || l.includes('پاسخگویی') || l.includes('پرسنل')) {
                q3 = extractScore(l);
            } else if (l.includes('سلامت') || l.includes('کیفیت')) {
                q4 = extractScore(l);
            } else if (l.includes('اطلاع') || l.includes('پیامک') || l.includes('تماس')) {
                q5 = extractScore(l);
            } else if (l.includes('امکانات') || l.includes('رفاهی') || l.includes('انتظار') || l.includes('پارکینگ')) {
                q6 = extractScore(l);
            } else if (l.includes('توضیحات تکمیلی') || l.includes('توضیحات:')) {
                comment = l.replace(/توضیحات تکمیلی مشتری:|توضیحات تکمیلی:|توضیحات:/g, '').trim();
            }
        });

        // Fallback: match bracket scores sequentially if names changed
        if (q1 === null && q2 === null && q3 === null && q4 === null && q5 === null && q6 === null) {
            const allMatches = [...content.matchAll(/\[(\d+)\s*(?:از|\/)\s*10\]/g)]
                .map(m => parseInt(m[1], 10))
                .filter(v => Number.isFinite(v) && v >= 0 && v <= 10);
            if (allMatches.length >= 6) {
                [q1, q2, q3, q4, q5, q6] = allMatches;
            }
        }

        const rawScores: (number | null)[] = [q1, q2, q3, q4, q5, q6];
        const validScores = rawScores.filter((s): s is number => s !== null && s >= 0 && s <= 10);
        const hasNumericScores = validScores.length > 0;
        const averageScore = hasNumericScores ? Number((validScores.reduce((a, b) => a + b, 0) / validScores.length).toFixed(1)) : 0;
        const csiPercentage = Math.round((averageScore / 10) * 100);

        return {
            id: journal.id,
            createdAt: journal.createdAt,
            author: journal.author,
            q1Speed: q1 ?? 0,
            q2Process: q2 ?? 0,
            q3Staff: q3 ?? 0,
            q4Quality: q4 ?? 0,
            q5Info: q5 ?? 0,
            q6Facilities: q6 ?? 0,
            rawScores,
            hasNumericScores,
            averageScore,
            csiPercentage,
            comment,
            rawContent: journal.content
        };
    };

    const parsedDeliverySurveys = historicalDelSurveys.map(parseDeliverySurvey).filter(Boolean) as Array<{
        id: number | string;
        createdAt: string;
        author: string;
        q1Speed: number;
        q2Process: number;
        q3Staff: number;
        q4Quality: number;
        q5Info: number;
        q6Facilities: number;
        rawScores: (number | null)[];
        hasNumericScores: boolean;
        averageScore: number;
        csiPercentage: number;
        comment: string;
        rawContent: string;
    }>;

    // Delivery Survey Aggregate Statistics
    const deliveryStatsSummary = (() => {
        if (parsedDeliverySurveys.length === 0) return null;

        const avgDim = (idx: number) => {
            const vals = parsedDeliverySurveys.map((s) => s.rawScores[idx]).filter((v): v is number => v !== null);
            return vals.length > 0 ? Number((vals.reduce((a, b) => a + b, 0) / vals.length).toFixed(1)) : 0;
        };
        const avgQ1 = avgDim(0);
        const avgQ2 = avgDim(1);
        const avgQ3 = avgDim(2);
        const avgQ4 = avgDim(3);
        const avgQ5 = avgDim(4);
        const avgQ6 = avgDim(5);

        const overallAvg = Number(((avgQ1 + avgQ2 + avgQ3 + avgQ4 + avgQ5 + avgQ6) / 6).toFixed(1));
        const overallCsi = Math.round((overallAvg / 10) * 100);

        const dimensions = [
            {
                id: 'q1',
                title: '۱. رضایت از سرعت خدمات نمایندگی',
                shortTitle: 'سرعت خدمات',
                score: avgQ1,
                percent: Math.round((avgQ1 / 10) * 100),
                color: avgQ1 >= 8 ? 'emerald' : avgQ1 >= 6 ? 'amber' : 'rose'
            },
            {
                id: 'q2',
                title: '۲. رضایت از فرایند تحویل خودرو (مدارک، زمان، توضیحات هنگام تحویل)',
                shortTitle: 'فرایند تحویل',
                score: avgQ2,
                percent: Math.round((avgQ2 / 10) * 100),
                color: avgQ2 >= 8 ? 'emerald' : avgQ2 >= 6 ? 'amber' : 'rose'
            },
            {
                id: 'q3',
                title: '۳. رضایت از برخورد و پاسخگویی پرسنل نمایندگی',
                shortTitle: 'برخورد پرسنل',
                score: avgQ3,
                percent: Math.round((avgQ3 / 10) * 100),
                color: avgQ3 >= 8 ? 'emerald' : avgQ3 >= 6 ? 'amber' : 'rose'
            },
            {
                id: 'q4',
                title: '۴. رضایت از سلامت و کیفیت خودرو تحویل‌شده',
                shortTitle: 'سلامت خودرو',
                score: avgQ4,
                percent: Math.round((avgQ4 / 10) * 100),
                color: avgQ4 >= 8 ? 'emerald' : avgQ4 >= 6 ? 'amber' : 'rose'
            },
            {
                id: 'q5',
                title: '۵. رضایت از اطلاع‌رسانی نمایندگی (تماس‌ها، پیامک‌ها و توضیحات)',
                shortTitle: 'اطلاع‌رسانی',
                score: avgQ5,
                percent: Math.round((avgQ5 / 10) * 100),
                color: avgQ5 >= 8 ? 'emerald' : avgQ5 >= 6 ? 'amber' : 'rose'
            },
            {
                id: 'q6',
                title: '۶. رضایت از امکانات رفاهی نمایندگی (اتاق انتظار، نوشیدنی، پارکینگ)',
                shortTitle: 'امکانات رفاهی',
                score: avgQ6,
                percent: Math.round((avgQ6 / 10) * 100),
                color: avgQ6 >= 8 ? 'emerald' : avgQ6 >= 6 ? 'amber' : 'rose'
            },
        ];

        const allScores = parsedDeliverySurveys.flatMap(s => s.rawScores).filter((s): s is number => s !== null && s >= 0 && s <= 10);
        const excellentCount = allScores.filter(s => s >= 9).length;
        const goodCount = allScores.filter(s => s >= 7 && s <= 8).length;
        const mediumCount = allScores.filter(s => s >= 5 && s <= 6).length;
        const weakCount = allScores.filter(s => s < 5).length;

        const sortedDims = [...dimensions].sort((a, b) => b.score - a.score);
        const bestDim = sortedDims[0];
        const weakestDim = sortedDims[sortedDims.length - 1];

        let satisfactionLevel = 'بسیار عالی و وفادار';
        let levelBadgeClass = 'bg-emerald-100 text-emerald-800 border-emerald-300 dark:bg-emerald-950 dark:text-emerald-300 dark:border-emerald-800';
        if (overallAvg < 5) {
            satisfactionLevel = 'ناراضی (نیازمند رسیدگی و پیگیری)';
            levelBadgeClass = 'bg-rose-100 text-rose-800 border-rose-300 dark:bg-rose-950 dark:text-rose-300 dark:border-rose-800';
        } else if (overallAvg < 7) {
            satisfactionLevel = 'متوسط (نیازمند بهبود عملکرد)';
            levelBadgeClass = 'bg-amber-100 text-amber-800 border-amber-300 dark:bg-amber-950 dark:text-amber-300 dark:border-amber-800';
        } else if (overallAvg < 8.5) {
            satisfactionLevel = 'خوب و رضایت‌بخش';
            levelBadgeClass = 'bg-sky-100 text-sky-800 border-sky-300 dark:bg-sky-950 dark:text-sky-300 dark:border-sky-800';
        }

        return {
            totalSurveys: parsedDeliverySurveys.length,
            overallAvg,
            overallCsi,
            dimensions,
            satisfactionLevel,
            levelBadgeClass,
            bestDim,
            weakestDim,
            distribution: {
                excellentCount,
                goodCount,
                mediumCount,
                weakCount,
                totalAnswers: allScores.length
            }
        };
    })();

    const handleCopyDeliveryStatsReport = () => {
        if (!deliveryStatsSummary) return;
        const reportText = `📊 گزارش آماری نظرسنجی تحویل خودرو (CRM)
نام مشتری: ${leadName || '-'} | شماره: ${leadNumber || '-'}
تعداد نظرسنجی‌های ثبت‌شده: ${deliveryStatsSummary.totalSurveys}
━━━━━━━━━━━━━━━━━━━━
⭐️ شاخص کل رضایت مشتری (CSI): ${deliveryStatsSummary.overallAvg} از ۱۰ (${deliveryStatsSummary.overallCsi}٪)
وضعیت سطح رضایت: ${deliveryStatsSummary.satisfactionLevel}
━━━━━━━━━━━━━━━━━━━━
📈 نمرات تفکیکی شاخص‌های ۶‌گانه:
${deliveryStatsSummary.dimensions.map(d => `• ${d.title}: ${d.score} از ۱۰ (${d.percent}٪)`).join('\n')}
━━━━━━━━━━━━━━━━━━━━
🏆 بالاترین امتیاز: ${deliveryStatsSummary.bestDim.shortTitle} (${deliveryStatsSummary.bestDim.score} از ۱۰)
⚠️ نیازمند توجه: ${deliveryStatsSummary.weakestDim.shortTitle} (${deliveryStatsSummary.weakestDim.score} از ۱۰)`;

        if (navigator.clipboard) {
            navigator.clipboard.writeText(reportText);
            setCopiedStats(true);
            setTimeout(() => setCopiedStats(false), 2500);
            setToastMessage('گزارش آماری نظرسنجی با موفقیت کپی شد.');
            setToastType('success');
        }
    };

    const RatingSelector: React.FC<{
        value: number | null;
        onChange: (val: number) => void;
    }> = ({ value, onChange }) => {
        return (
            <div className="flex flex-wrap gap-1.5 mt-1">
                {Array.from({ length: 11 }, (_, i) => i).map((score) => (
                    <button
                        key={score}
                        type="button"
                        onClick={() => onChange(score)}
                        className={`w-8 h-8 sm:w-9 sm:h-9 rounded-xl text-xs font-bold transition-all flex items-center justify-center border ${
                            value === score
                                ? score <= 4
                                    ? 'bg-rose-600 border-rose-600 text-white shadow-md scale-105'
                                    : score <= 6
                                    ? 'bg-amber-500 border-amber-500 text-white shadow-md scale-105'
                                    : 'bg-sky-600 border-sky-600 text-white shadow-md scale-105'
                                : 'bg-white dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-700'
                        }`}
                    >
                        {score.toLocaleString('fa-IR')}
                    </button>
                ))}
            </div>
        );
    };

    // Tickets summary badge for this customer
    const userTicketStats = (() => {
        void ticketsRevision;
        const p10 = normalizePhone10(targetUser?.Number || leadNumber);
        const list = getCustomerTickets().filter((t) => {
            if (targetUser?.id && t.userId && Number(t.userId) === Number(targetUser.id)) return true;
            if (p10 && normalizePhone10(t.customerNumber) === p10) return true;
            return false;
        });
        let openCount = 0;
        let overdueCount = 0;
        list.forEach((t) => {
            const sla = evaluateTicketSla(t);
            if (sla.isOpen) openCount += 1;
            if (sla.isOverdue) overdueCount += 1;
        });
        return { total: list.length, openCount, overdueCount };
    })();

    const availableAdChannels = getAdChannels();
    const deliveryTemplateConfig = surveyTemplates.find((t) => t.kind === 'delivery');
    const customSurveyTemplates = surveyTemplates.filter((t) => t.kind === 'custom' && t.enabled);

    return (
        <>
            <div className="fixed inset-0 bg-black/60 backdrop-blur-sm flex justify-center items-center z-50 p-4" onClick={onClose}>
                <div className="bg-white dark:bg-slate-900 rounded-2xl shadow-2xl w-full max-w-2xl h-[90vh] flex flex-col overflow-hidden border border-slate-100 dark:border-slate-800" onClick={(e) => e.stopPropagation()}>
                    <header className="p-4 border-b border-slate-150 dark:border-slate-800 flex-shrink-0 bg-white dark:bg-slate-950 z-10">
                        <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-3 mb-4">
                            <div className="flex items-center gap-3 w-full sm:w-auto">
                                {/* Next & Previous Navigation */}
                                <div className="flex items-center gap-1 bg-slate-100 dark:bg-slate-800 p-1 rounded-xl flex-shrink-0">
                                    <button 
                                        disabled={!hasPrevious}
                                        type="button"
                                        onClick={() => onNavigate && onNavigate('prev')}
                                        className={`p-1.5 rounded-lg transition-colors flex items-center gap-1 ${hasPrevious ? 'text-slate-700 dark:text-slate-200 hover:bg-white dark:hover:bg-slate-700 bg-transparent' : 'text-slate-300 dark:text-slate-600 cursor-not-allowed'}`}
                                        title="مشتری قبلی"
                                    >
                                        <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M9 5l7 7-7 7" />
                                        </svg>
                                        <span className="text-[10px] font-black hidden sm:inline">قبلی</span>
                                    </button>

                                    <button 
                                        disabled={!hasNext}
                                        type="button"
                                        onClick={() => onNavigate && onNavigate('next')}
                                        className={`p-1.5 rounded-lg transition-colors flex items-center gap-1 ${hasNext ? 'text-slate-700 dark:text-slate-200 hover:bg-white dark:hover:bg-slate-700 bg-transparent' : 'text-slate-300 dark:text-slate-600 cursor-not-allowed'}`}
                                        title="مشتری بعدی"
                                    >
                                        <span className="text-[10px] font-black hidden sm:inline">بعدی</span>
                                        <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M15 19l-7-7 7-7" />
                                        </svg>
                                    </button>
                                </div>

                                <div className="min-w-0">
                                    <h2 className="text-sm sm:text-base font-extrabold text-slate-800 dark:text-white truncate">
                                       جزئیات و تاریخچه مشتری
                                    </h2>
                                    <p className="text-[10px] sm:text-xs font-bold text-slate-500 dark:text-slate-400 truncate" dir="ltr">
                                        {leadNumber} {leadName && `(${leadName})`}
                                    </p>
                                </div>
                            </div>
                            <div className="flex items-center gap-1.5 w-full sm:w-auto justify-end">
                                {/* Edit Customer Button */}
                                <button 
                                    onClick={() => setActiveTab('EDIT_LEAD')}
                                    type="button"
                                    className={`px-2.5 py-1.5 rounded-lg text-xs font-bold border transition-colors flex items-center gap-1 ${
                                        activeTab === 'EDIT_LEAD'
                                            ? 'bg-amber-500 text-white border-amber-500 shadow-xs'
                                            : 'bg-amber-50 dark:bg-amber-950 text-amber-600 dark:text-amber-400 border-amber-100 dark:border-amber-900/50 hover:bg-amber-100 dark:hover:bg-amber-900'
                                    }`}
                                    title="ویرایش اطلاعات مشتری"
                                >
                                    <Edit className="w-4 h-4" />
                                    <span>ویرایش مشخصات</span>
                                </button>

                                {/* Send Message to Customer Button */}
                                <button 
                                    onClick={() => setIsSendMessageOpen(true)}
                                    type="button"
                                    className="px-2.5 py-1.5 rounded-lg text-xs font-bold bg-sky-50 dark:bg-sky-950 text-sky-600 dark:text-sky-400 border border-sky-100 dark:border-sky-900/50 hover:bg-sky-100 dark:hover:bg-sky-900 transition-colors flex items-center gap-1"
                                    title="ارسال پیام به مشتری"
                                >
                                    <MessageSquare className="w-4 h-4" />
                                    <span className="hidden sm:inline">ارسال پیام</span>
                                </button>

                                <button 
                                    onClick={() => fullUserDetails && onRegisterOrder(fullUserDetails)} 
                                    type="button"
                                    className="p-1.5 rounded-lg transition-colors bg-emerald-50 dark:bg-emerald-950 text-emerald-600 dark:text-emerald-400 border border-emerald-100 dark:border-emerald-900/50 hover:bg-emerald-100 dark:hover:bg-emerald-900" 
                                    title="ثبت سفارش فروش"
                                >
                                    <ClipboardList className="w-4 h-4" />
                                </button>
                                <button onClick={onClose} type="button" className="p-1.5 rounded-lg text-slate-400 hover:text-slate-600 dark:hover:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800">
                                    <CloseIcon />
                                </button>
                            </div>
                        </div>
                        
                        {/* Tab Switcher */}
                        <div className="flex flex-wrap bg-slate-100 dark:bg-slate-800 p-1 rounded-xl gap-1">
                            <button
                                onClick={() => setActiveTab('COMBINED_HISTORY')}
                                className={`flex-1 min-w-[70px] py-2 text-[10px] sm:text-xs font-bold rounded-lg transition-all flex items-center justify-center gap-1 ${
                                    activeTab === 'COMBINED_HISTORY' 
                                        ? 'bg-white dark:bg-slate-700 text-slate-850 dark:text-white shadow-sm' 
                                        : 'text-slate-500 hover:text-slate-700 dark:hover:text-slate-300'
                                }`}
                            >
                                <FileText className="w-4 h-4" />
                                <span className="hidden xs:inline">تاریخچه</span>
                            </button>
                            <button
                                onClick={() => setActiveTab('EDIT_LEAD')}
                                className={`flex-1 min-w-[70px] py-2 text-[10px] sm:text-xs font-bold rounded-lg transition-all flex items-center justify-center gap-1 ${
                                    activeTab === 'EDIT_LEAD' 
                                        ? 'bg-white dark:bg-slate-700 text-slate-850 dark:text-white shadow-sm' 
                                        : 'text-slate-500 hover:text-slate-700 dark:hover:text-slate-300'
                                }`}
                            >
                                <Edit className="w-4 h-4 text-indigo-500" />
                                <span>ویرایش</span>
                            </button>
                            <button
                                onClick={() => setActiveTab('BEHAVIOR_RATING')}
                                className={`flex-1 min-w-[70px] py-2 text-[10px] sm:text-xs font-bold rounded-lg transition-all flex items-center justify-center gap-1 ${
                                    activeTab === 'BEHAVIOR_RATING' 
                                        ? 'bg-white dark:bg-slate-700 text-slate-850 dark:text-white shadow-sm' 
                                        : 'text-slate-500 hover:text-slate-700 dark:hover:text-slate-300'
                                }`}
                            >
                                <Star className="w-4 h-4 text-amber-500" />
                                <span>امتیاز اخلاق</span>
                            </button>
                            <button
                                onClick={() => setActiveTab('REQUESTS_COMPLAINTS')}
                                className={`flex-1 min-w-[85px] py-2 text-[10px] sm:text-xs font-bold rounded-lg transition-all flex items-center justify-center gap-1 ${
                                    activeTab === 'REQUESTS_COMPLAINTS' 
                                        ? 'bg-white dark:bg-slate-700 text-slate-850 dark:text-white shadow-sm' 
                                        : 'text-slate-500 hover:text-slate-700 dark:hover:text-slate-300'
                                }`}
                            >
                                <MessageSquareWarning className="w-4 h-4 text-rose-500" />
                                <span>درخواست و شکایت</span>
                                {userTicketStats.openCount > 0 && (
                                    <span className={`text-[9px] px-1.5 py-0.5 rounded-full font-mono font-black text-white ${
                                        userTicketStats.overdueCount > 0 ? 'bg-rose-600' : 'bg-amber-500'
                                    }`}>
                                        {userTicketStats.openCount.toLocaleString('fa-IR')}
                                    </span>
                                )}
                            </button>
                            <button
                                onClick={() => setActiveTab('SURVEYS')}
                                className={`flex-1 min-w-[70px] py-2 text-[10px] sm:text-xs font-bold rounded-lg transition-all flex items-center justify-center gap-1 ${
                                    activeTab === 'SURVEYS' 
                                        ? 'bg-white dark:bg-slate-700 text-slate-850 dark:text-white shadow-sm' 
                                        : 'text-slate-500 hover:text-slate-700 dark:hover:text-slate-300'
                                }`}
                            >
                                <Smile className="w-4 h-4" />
                                <span>نظرسنجی</span>
                            </button>
                            <button
                                onClick={() => setActiveTab('DOCUMENTS')}
                                className={`flex-1 min-w-[70px] py-2 text-[10px] sm:text-xs font-bold rounded-lg transition-all flex items-center justify-center gap-1 ${
                                    activeTab === 'DOCUMENTS' 
                                        ? 'bg-white dark:bg-slate-700 text-slate-850 dark:text-white shadow-sm' 
                                        : 'text-slate-500 hover:text-slate-700 dark:hover:text-slate-300'
                                }`}
                            >
                                <CloudUpload className="w-4 h-4 text-sky-500" />
                                <span>مدارک</span>
                            </button>
                        </div>
                    </header>

                    <main className="flex-grow overflow-y-auto bg-slate-50 dark:bg-slate-950/40 p-4 space-y-4">
                        {/* Live Notices */}
                        {(() => {
                            if (!lead || !currentUser) return null;
                            const otherViewers = (crmStatus?.activeViews || []).filter(
                                (v: any) => v.leadId === Number(lead.id) && v.username !== currentUser.username
                            );
                            const otherEditors = otherViewers.filter((v: any) => v.isEditing);
                            const otherReaders = otherViewers.filter((v: any) => !v.isEditing);
                            const leadLock = (crmStatus?.locks || []).find(
                                (l: any) => l.leadId === Number(lead.id)
                            );

                            return (
                                <>
                                    {otherEditors.length > 0 && (
                                        <div className="p-3 bg-amber-50 dark:bg-amber-950/40 text-amber-800 dark:text-amber-300 border border-amber-200 dark:border-amber-900 rounded-xl flex items-center gap-2 text-xs font-bold shadow-sm">
                                            <AlertCircle className="w-4.5 h-4.5 text-amber-600 dark:text-amber-400" />
                                            <span>این سرنخ در حال حاضر توسط <strong>{otherEditors.map((e: any) => e.fullName).join(', ')}</strong> در حال ویرایش است.</span>
                                        </div>
                                    )}
                                    {otherReaders.length > 0 && (
                                        <div className="p-3 bg-sky-50/80 dark:bg-sky-950/30 text-sky-800 dark:text-sky-300 border border-sky-150 dark:border-sky-900/40 rounded-xl flex items-center gap-2 text-xs font-bold shadow-sm">
                                            <Info className="w-4.5 h-4.5 text-sky-600 dark:text-sky-400" />
                                            <span>این سرنخ توسط فرد دیگری (<strong>{otherReaders.map((r: any) => r.fullName).join(', ')}</strong>) در حال مشاهده است.</span>
                                        </div>
                                    )}
                                    {leadLock && (
                                        <div className="p-3 bg-rose-50 dark:bg-rose-950/40 text-rose-800 dark:text-rose-300 border border-rose-200 dark:border-rose-900/50 rounded-xl flex items-center justify-between gap-2 text-xs font-bold shadow-sm">
                                            <div className="flex items-center gap-2">
                                                <svg className="w-4 h-4 text-rose-600 dark:text-rose-400 flex-shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2.5" d="M12 15v2m-6 4h12a2 2 0 002-2v-6a2 2 0 00-2-2H6a2 2 0 00-2 2v6a2 2 0 002 2zm10-10V7a4 4 0 00-8 0v4h8z" />
                                                </svg>
                                                <span>این سرنخ قفل است؛ فعالیت ثبت شده توسط: <strong>{leadLock.fullName}</strong></span>
                                            </div>
                                            {(currentUser.isAdmin === 1 || loggedInUser?.isAdmin === 1) && (
                                                <button 
                                                    type="button" 
                                                    onClick={async () => {
                                                        await clearCrmLock(Number(lead.id));
                                                        setCrmStatus(prev => ({
                                                            ...prev,
                                                            locks: prev.locks.filter(l => l.leadId !== Number(lead.id))
                                                        }));
                                                    }}
                                                    className="px-2 py-1 bg-rose-600 text-white hover:bg-rose-750 rounded-md transition text-[10px] shadow-sm font-black flex-shrink-0 mr-2"
                                                >
                                                    حذف قفل (مدیریت)
                                                </button>
                                            )}
                                        </div>
                                    )}
                                </>
                            );
                        })()}

                        {/* TAB 1: Unified History and Reports */}
                        {activeTab === 'COMBINED_HISTORY' && (
                            <div className="space-y-4">
                                {/* Customer Header Info */}
                                <div className="p-3.5 bg-gradient-to-br from-white to-slate-50/80 dark:from-slate-900 dark:to-slate-900/90 rounded-2xl border border-slate-200/80 dark:border-slate-800 shadow-sm space-y-3">
                                    <div className="flex items-center justify-between pb-2 border-b border-slate-100 dark:border-slate-800">
                                        <div className="flex items-center gap-2">
                                            <span className="w-2.5 h-2.5 rounded-full bg-indigo-500 animate-pulse" />
                                            <span className="text-xs font-black text-slate-800 dark:text-white tracking-wide">مشخصات و اطلاعات سرنخ مشتری</span>
                                        </div>
                                        <button
                                            type="button"
                                            onClick={() => setActiveTab('EDIT_LEAD')}
                                            className="text-xs font-bold text-indigo-600 dark:text-indigo-400 hover:text-indigo-700 dark:hover:text-indigo-300 flex items-center gap-1.5 bg-indigo-50/80 dark:bg-indigo-950/50 px-3 py-1.5 rounded-xl border border-indigo-200/80 dark:border-indigo-800 transition shadow-xs hover:bg-indigo-100"
                                            title="ویرایش مشخصات، خودرو، شهر، استان، مرجع و توضیحات"
                                        >
                                            <Edit className="w-3.5 h-3.5" />
                                            <span>ویرایش مشخصات</span>
                                        </button>
                                    </div>

                                    {targetUser && (targetUser.FullName || targetUser.Number || targetUser.id) ? (
                                        <div className="space-y-3">
                                            {/* Primary Info Chips Grid */}
                                            <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-2.5 text-xs">
                                                <div className="bg-white dark:bg-slate-850 p-2.5 rounded-xl border border-slate-200/60 dark:border-slate-800 shadow-2xs">
                                                    <span className="text-[10px] text-slate-400 dark:text-slate-500 block mb-0.5">خودروی درخواستی</span>
                                                    <span className="font-bold text-slate-800 dark:text-white text-xs truncate block">{targetUser.CarModel || (targetUser as any).carModel || '-'}</span>
                                                </div>
                                                <div className="bg-white dark:bg-slate-850 p-2.5 rounded-xl border border-slate-200/60 dark:border-slate-800 shadow-2xs">
                                                    <span className="text-[10px] text-slate-400 dark:text-slate-500 block mb-0.5">پاسخگوی تماس</span>
                                                    <span className="inline-flex items-center gap-1 font-bold text-sky-700 dark:text-sky-300 bg-sky-50 dark:bg-sky-950/60 px-2 py-0.5 rounded-md border border-sky-200/80 dark:border-sky-800/80 text-[11px]">
                                                        <Headphones className="w-3 h-3 text-sky-500 shrink-0" />
                                                        {targetUser.crmPerson || 'ثبت نشده'}
                                                    </span>
                                                </div>
                                                <div className="bg-white dark:bg-slate-850 p-2.5 rounded-xl border border-slate-200/60 dark:border-slate-800 shadow-2xs">
                                                    <span className="text-[10px] text-slate-400 dark:text-slate-500 block mb-0.5">تماس‌های موفق</span>
                                                    <span className="inline-flex items-center gap-1 font-bold font-mono text-emerald-700 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/60 px-2 py-0.5 rounded-md border border-emerald-200/80 dark:border-emerald-800/80 text-[11px]">
                                                        <PhoneCall className="w-3 h-3 text-emerald-500 shrink-0" />
                                                        {(() => {
                                                            const voipSuccessCount = getUniqueTelephonyGroups().filter(g => g.isAnswered).length;
                                                            const count = (targetUser.successful_calls !== null && targetUser.successful_calls !== undefined && targetUser.successful_calls > 0)
                                                                ? targetUser.successful_calls
                                                                : (voipSuccessCount > 0 ? voipSuccessCount : (targetUser.successful_calls ?? 0));
                                                            return count.toLocaleString('fa-IR');
                                                        })()} تماس
                                                    </span>
                                                </div>
                                                <div className="bg-white dark:bg-slate-850 p-2.5 rounded-xl border border-slate-200/60 dark:border-slate-800 shadow-2xs">
                                                    <span className="text-[10px] text-slate-400 dark:text-slate-500 block mb-0.5">استان / شهر</span>
                                                    <span className="font-semibold text-slate-800 dark:text-slate-200 text-xs truncate block">
                                                        {targetUser.Province || (targetUser as any).province || '-'} / {targetUser.City || (targetUser as any).city || '-'}
                                                    </span>
                                                </div>
                                                <div className="bg-white dark:bg-slate-850 p-2.5 rounded-xl border border-slate-200/60 dark:border-slate-800 shadow-2xs">
                                                    <span className="text-[10px] text-slate-400 dark:text-slate-500 block mb-0.5">مرجع جذب</span>
                                                    <span className="font-semibold text-indigo-600 dark:text-indigo-400 text-xs truncate block">
                                                        {targetUser.reference || (targetUser as any).Reference || '-'}
                                                    </span>
                                                </div>
                                                <div className="bg-white dark:bg-slate-850 p-2.5 rounded-xl border border-slate-200/60 dark:border-slate-800 shadow-2xs">
                                                    <span className="text-[10px] text-slate-400 dark:text-slate-500 block mb-0.5">زمان ثبت</span>
                                                    <span className="font-mono text-slate-700 dark:text-slate-300 text-[11px]">
                                                        {formatDate(targetUser.RegisterTime || targetUser.createdAt || (targetUser as any).crmDate)}
                                                    </span>
                                                </div>
                                                <div className="bg-white dark:bg-slate-850 p-2.5 rounded-xl border border-slate-200/60 dark:border-slate-800 shadow-2xs">
                                                    <span className="text-[10px] text-slate-400 dark:text-slate-500 block mb-0.5">آخرین فعالیت</span>
                                                    <span className="font-mono text-slate-700 dark:text-slate-300 text-[11px]">
                                                        {formatDate(targetUser.LastAction || targetUser.updatedAt)}
                                                    </span>
                                                </div>
                                                <div className="bg-white dark:bg-slate-850 p-2.5 rounded-xl border border-slate-200/60 dark:border-slate-800 shadow-2xs">
                                                    <span className="text-[10px] text-slate-400 dark:text-slate-500 block mb-0.5">آخرین ویرایش</span>
                                                    <span className="font-semibold text-slate-700 dark:text-slate-300 text-xs truncate block">
                                                        {targetUser.lastEditedBy || '-'}
                                                    </span>
                                                </div>
                                            </div>

                                            {targetUser.failReason && (
                                                <div className="bg-red-50/80 dark:bg-red-950/40 p-2.5 rounded-xl border border-red-200 dark:border-red-900/50 flex items-center justify-between text-xs">
                                                    <span className="text-red-700 dark:text-red-300 font-bold">علت شکست معامله:</span>
                                                    <span className="font-extrabold text-red-600 dark:text-red-400 bg-white dark:bg-red-900 px-2 py-0.5 rounded shadow-2xs">
                                                        {targetUser.failReason}
                                                    </span>
                                                </div>
                                            )}
                                            {targetUser.failExplanation && (
                                                <div className="bg-red-50/50 dark:bg-red-950/20 p-2.5 rounded-xl border border-red-100 dark:border-red-900/30 text-xs space-y-1">
                                                    <span className="font-bold text-red-700 dark:text-red-300 block">توضیحات تکمیلی شکست معامله:</span>
                                                    <p className="whitespace-pre-wrap text-red-600 dark:text-red-400 font-medium leading-relaxed">
                                                        {targetUser.failExplanation}
                                                    </p>
                                                </div>
                                            )}

                                            {/* Descriptions Section */}
                                            <div className="border-t border-slate-100 dark:border-slate-800 pt-2.5 mt-2">
                                                <div className="flex items-center justify-between mb-1.5">
                                                    <span className="text-xs font-bold text-slate-700 dark:text-slate-300 flex items-center gap-1.5">
                                                        <FileText className="w-3.5 h-3.5 text-indigo-500" />
                                                        <span>توضیحات و یادداشت‌های مشتری:</span>
                                                    </span>
                                                    <button
                                                        type="button"
                                                        onClick={() => setActiveTab('EDIT_LEAD')}
                                                        className="text-[11px] font-bold text-indigo-600 dark:text-indigo-400 hover:text-indigo-700 dark:hover:text-indigo-300 flex items-center gap-1 bg-indigo-50/70 dark:bg-indigo-950/40 px-2 py-0.5 rounded-lg border border-indigo-200/60 dark:border-indigo-800 hover:bg-indigo-100 transition"
                                                    >
                                                        <Edit className="w-3 h-3" />
                                                        <span>{(targetUser.Decription || (targetUser as any).Description || (targetUser as any).description) ? 'ویرایش توضیحات' : 'ثبت توضیحات'}</span>
                                                    </button>
                                                </div>
                                                {(targetUser.Decription || (targetUser as any).Description || (targetUser as any).description) ? (
                                                    <div className="bg-slate-50 dark:bg-slate-850 p-3 rounded-xl border border-slate-200/80 dark:border-slate-800 text-xs text-slate-700 dark:text-slate-200 leading-relaxed whitespace-pre-wrap font-sans shadow-2xs">
                                                        {targetUser.Decription || (targetUser as any).Description || (targetUser as any).description}
                                                    </div>
                                                ) : (
                                                    <div 
                                                        onClick={() => setActiveTab('EDIT_LEAD')}
                                                        className="p-3 rounded-xl border border-dashed border-slate-300 dark:border-slate-700 bg-slate-50/50 dark:bg-slate-850/50 text-slate-400 dark:text-slate-500 text-xs flex items-center justify-between cursor-pointer hover:border-indigo-400 dark:hover:border-indigo-600 hover:bg-indigo-50/20 transition-all"
                                                    >
                                                        <span>هنوز توضیحی برای این مشتری ثبت نشده است.</span>
                                                        <span className="text-indigo-600 dark:text-indigo-400 font-bold text-[11px] flex items-center gap-1">
                                                            <PlusCircle className="w-3.5 h-3.5" />
                                                            افزودن توضیحات
                                                        </span>
                                                    </div>
                                                )}
                                            </div>
                                        </div>
                                    ) : (
                                        <p className="text-slate-500 text-xs">جزئیات کامل کاربر یافت نشد.</p>
                                    )}
                                </div>

                                {/* Quick Status Assignment */}
                                <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4 rounded-2xl shadow-sm">
                                    <p className="text-xs font-bold text-slate-700 dark:text-slate-300 mb-2.5">تعیین سریع وضعیت سرنخ (ثبت گزارش خودکار):</p>
                                    <div className="grid grid-cols-2 md:grid-cols-4 gap-2">
                                        {[
                                            { status: LeadStatus.NEW, label: 'جدید', activeClass: 'bg-slate-100 dark:bg-slate-800 border-slate-300 text-slate-800 dark:text-slate-200 ring-2 ring-slate-400', normalClass: 'bg-slate-50/50 dark:bg-slate-800/30 border-slate-200 text-slate-700 dark:text-slate-400 hover:bg-slate-100' },
                                            { status: LeadStatus.CONTACTED, label: 'تماس گرفته شده', activeClass: 'bg-sky-100 dark:bg-sky-950 border-sky-300 text-sky-850 dark:text-sky-300 ring-2 ring-sky-400', normalClass: 'bg-sky-50/30 dark:bg-sky-950/10 border-sky-150 text-sky-700 dark:text-sky-400 hover:bg-sky-50' },
                                            { status: LeadStatus.MEETING, label: 'جلسه حضوری', activeClass: 'bg-purple-100 dark:bg-purple-950 border-purple-300 text-purple-850 dark:text-purple-300 ring-2 ring-purple-400', normalClass: 'bg-purple-50/30 dark:bg-purple-950/10 border-purple-150 text-purple-700 dark:text-purple-400 hover:bg-purple-50' },
                                            { status: LeadStatus.NEGOTIATION, label: 'در حال مذاکره', activeClass: 'bg-amber-100 dark:bg-amber-950 border-amber-300 text-amber-850 dark:text-amber-300 ring-2 ring-amber-400', normalClass: 'bg-amber-50/30 dark:bg-amber-950/10 border-amber-150 text-amber-700 dark:text-amber-400 hover:bg-amber-50' },
                                            { status: LeadStatus.WON, label: 'موفق (خرید)', activeClass: 'bg-emerald-100 dark:bg-emerald-950 border-emerald-300 text-emerald-850 dark:text-emerald-300 ring-2 ring-emerald-400', normalClass: 'bg-emerald-50/30 dark:bg-emerald-950/10 border-emerald-150 text-emerald-700 dark:text-emerald-400 hover:bg-emerald-50' },
                                            { status: LeadStatus.LOST, label: 'ناموفق', activeClass: 'bg-rose-100 dark:bg-rose-950 border-rose-300 text-rose-850 dark:text-rose-300 ring-2 ring-rose-400', normalClass: 'bg-rose-50/30 dark:bg-rose-950/10 border-rose-150 text-rose-700 dark:text-rose-400 hover:bg-rose-50' },
                                            { status: LeadStatus.NO_ANSWER, label: 'پاسخ نداد', activeClass: 'bg-orange-100 dark:bg-orange-950 border-orange-300 text-orange-850 dark:text-orange-300 ring-2 ring-orange-400', normalClass: 'bg-orange-50/30 dark:bg-orange-950/10 border-orange-150 text-orange-700 dark:text-orange-400 hover:bg-orange-50' },
                                        ].map((item) => {
                                            const currentStatus = targetUser?.leadStatus || LeadStatus.NEW;
                                            const isActive = currentStatus === item.status;
                                            return (
                                                <button
                                                    key={item.status}
                                                    type="button"
                                                    disabled={isJournalSending}
                                                    onClick={() => handleQuickStatusChange(item.status)}
                                                    className={`border py-2 px-1.5 rounded-xl text-[11px] font-bold transition-all text-center flex justify-center items-center ${isActive ? item.activeClass : item.normalClass} disabled:opacity-50`}
                                                >
                                                    {item.label}
                                                    {isActive && <span className="mr-1 text-[8px] bg-slate-850 dark:bg-white text-white dark:text-slate-850 px-1 rounded-full">فعال</span>}
                                                </button>
                                            );
                                        })}
                                    </div>
                                </div>

                                {/* Add Custom Log / Report */}
                                <div id="log-activity-form" className="bg-white dark:bg-slate-900 p-4 rounded-2xl shadow-sm border border-slate-200 dark:border-slate-800 space-y-3">
                                    <div className="flex justify-between items-center border-b border-slate-100 dark:border-slate-800 pb-2">
                                        <p className="text-xs font-bold text-slate-700 dark:text-slate-300">ثبت گزارش تماس یا فعالیت جدید (CRM):</p>
                                        
                                        {/* Sub-tab selection */}
                                        <div className="flex bg-slate-100 dark:bg-slate-800 p-0.5 rounded-lg border border-slate-200/50 dark:border-slate-750">
                                            <button
                                                type="button"
                                                onClick={() => {
                                                    setLogFormTab('NOTE');
                                                    setValidationError(null);
                                                }}
                                                className={`px-2.5 py-1 text-[10px] font-bold rounded-md transition-all flex items-center gap-1 ${logFormTab === 'NOTE' ? 'bg-white dark:bg-slate-700 text-slate-850 dark:text-white shadow-xs' : 'text-slate-500 hover:text-slate-700 dark:hover:text-slate-300'}`}
                                            >
                                                <FileText className="w-3 h-3 text-sky-500" />
                                                یادداشت متنی
                                            </button>
                                            <button
                                                type="button"
                                                onClick={() => {
                                                    setLogFormTab('CALL');
                                                    setValidationError(null);
                                                }}
                                                className={`px-2.5 py-1 text-[10px] font-bold rounded-md transition-all flex items-center gap-1 ${logFormTab === 'CALL' ? 'bg-white dark:bg-slate-700 text-slate-850 dark:text-white shadow-xs' : 'text-slate-500 hover:text-slate-700 dark:hover:text-slate-300'}`}
                                            >
                                                <Phone className="w-3 h-3 text-emerald-500" />
                                                ثبت تماس تلفنی
                                            </button>
                                            <button
                                                type="button"
                                                onClick={() => {
                                                    setLogFormTab('MEETING');
                                                    setValidationError(null);
                                                }}
                                                className={`px-2.5 py-1 text-[10px] font-bold rounded-md transition-all flex items-center gap-1 ${logFormTab === 'MEETING' ? 'bg-white dark:bg-slate-700 text-slate-850 dark:text-white shadow-xs' : 'text-slate-500 hover:text-slate-700 dark:hover:text-slate-300'}`}
                                            >
                                                <Calendar className="w-3 h-3 text-purple-500" />
                                                ملاقات حضوری
                                            </button>
                                        </div>
                                    </div>

                                    {validationError && (
                                        <p className="text-[11px] font-bold text-rose-500 dark:text-rose-400 bg-rose-50 dark:bg-rose-950/20 p-2 rounded-lg border border-rose-100 dark:border-rose-900/40">{validationError}</p>
                                    )}

                                    {logFormTab === 'NOTE' ? (
                                        <div>
                                            <textarea
                                                value={newJournalContent}
                                                onChange={(e) => setNewJournalContent(e.target.value)}
                                                placeholder="شرح فعالیت، یادداشت یا کار متفرقه مشتری را اینجا بنویسید..."
                                                className="w-full p-3 border border-slate-200 dark:border-slate-700 rounded-xl focus:ring-2 focus:ring-sky-500 bg-white dark:bg-slate-800 dark:text-white text-xs outline-none resize-none min-h-[70px]"
                                                rows={3}
                                            />
                                            <div className="flex justify-end mt-2">
                                                <button 
                                                    onClick={handleAddJournal} 
                                                    disabled={!newJournalContent.trim() || isJournalSending}
                                                    className="bg-sky-600 text-white px-4 py-2 rounded-xl text-xs font-bold hover:bg-sky-700 disabled:bg-slate-300 dark:disabled:bg-slate-800 disabled:text-slate-500 disabled:cursor-not-allowed flex items-center gap-1"
                                                >
                                                    {isJournalSending ? 'در حال ثبت...' : 'ثبت یادداشت'}
                                                </button>
                                            </div>
                                        </div>
                                    ) : logFormTab === 'CALL' ? (
                                        <div className="space-y-3 pt-1">
                                            {/* Call Type and Status Grid */}
                                            <div className="grid grid-cols-2 gap-3">
                                                <div>
                                                    <label className="block text-[11px] font-bold text-slate-500 dark:text-slate-400 mb-1">نوع تماس</label>
                                                    <div className="grid grid-cols-2 gap-1 bg-slate-50 dark:bg-slate-900 p-0.5 rounded-lg border border-slate-100 dark:border-slate-800/80">
                                                        <button
                                                            type="button"
                                                            onClick={() => setCallType('INBOUND')}
                                                            className={`py-1 rounded-md text-[10px] font-bold transition-all flex items-center justify-center gap-1 ${callType === 'INBOUND' ? 'bg-emerald-500 text-white shadow-xs' : 'text-slate-450 hover:text-slate-600 dark:text-slate-400'}`}
                                                        >
                                                            <PhoneIncoming className="w-3 h-3" />
                                                            ورودی
                                                        </button>
                                                        <button
                                                            type="button"
                                                            onClick={() => setCallType('OUTBOUND')}
                                                            className={`py-1 rounded-md text-[10px] font-bold transition-all flex items-center justify-center gap-1 ${callType === 'OUTBOUND' ? 'bg-sky-600 text-white shadow-xs' : 'text-slate-450 hover:text-slate-600 dark:text-slate-400'}`}
                                                        >
                                                            <PhoneOutgoing className="w-3 h-3" />
                                                            خروجی
                                                        </button>
                                                    </div>
                                                </div>

                                                <div>
                                                    <label className="block text-[11px] font-bold text-slate-500 dark:text-slate-400 mb-1">وضعیت نهایی مکالمه</label>
                                                    <select
                                                        value={callStatus}
                                                        onChange={e => setCallStatus(e.target.value as any)}
                                                        className="w-full px-2.5 py-1.5 text-[11px] bg-slate-50 dark:bg-slate-900 border border-slate-100 dark:border-slate-800/80 rounded-lg focus:border-sky-500 focus:outline-none dark:text-white font-bold"
                                                    >
                                                        <option value="SUCCESSFUL" className="text-emerald-600 font-bold">موفق (صحبت شد)</option>
                                                        <option value="NO_ANSWER" className="text-amber-600 font-bold">بدون پاسخ</option>
                                                        <option value="BUSY" className="text-stone-600 font-bold">خط مشغول بود</option>
                                                        <option value="REJECTED" className="text-red-700 font-bold">رد تماس توسط مخاطب</option>
                                                        <option value="MISSED" className="text-rose-600 font-bold">از دست رفته</option>
                                                    </select>
                                                </div>
                                            </div>

                                            {/* Duration (Only if successful) */}
                                            {callStatus === 'SUCCESSFUL' && (
                                                <div className="p-2.5 bg-slate-50 dark:bg-slate-900 rounded-xl space-y-1.5 border border-slate-100 dark:border-slate-800/80">
                                                    <span className="block text-[10px] font-bold text-slate-500 dark:text-slate-400 flex items-center gap-1">
                                                        <Clock className="w-3 h-3 text-emerald-500" />
                                                        مدت زمان مکالمه تلفنی
                                                    </span>
                                                    <div className="flex items-center gap-3">
                                                        <div className="flex items-center gap-1">
                                                            <input
                                                                type="number"
                                                                min="0"
                                                                max="59"
                                                                value={durationMin}
                                                                onChange={e => setDurationMin(Math.max(0, parseInt(e.target.value, 10) || 0))}
                                                                className="w-12 px-1.5 py-1 text-center font-mono text-[11px] bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-md dark:text-white"
                                                            />
                                                            <span className="text-[10px] text-slate-400">دقیقه</span>
                                                        </div>
                                                        <div className="flex items-center gap-1">
                                                            <input
                                                                type="number"
                                                                min="0"
                                                                max="59"
                                                                value={durationSec}
                                                                onChange={e => setDurationSec(Math.min(59, Math.max(0, parseInt(e.target.value, 10) || 0)))}
                                                                className="w-12 px-1.5 py-1 text-center font-mono text-[11px] bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-md dark:text-white"
                                                            />
                                                            <span className="text-[10px] text-slate-400">ثانیه</span>
                                                        </div>
                                                    </div>
                                                </div>
                                            )}

                                            {/* Follow-up Telephone */}
                                            <div>
                                                <label className="block text-[11px] font-bold text-slate-500 dark:text-slate-400 mb-1">
                                                    {callType === 'INBOUND' ? 'تلفن پیگیری (کدام خط شرکت زنگ خورد؟)' : 'تلفن پیگیری (از کدام خط تماس گرفته شد؟)'}
                                                </label>
                                                <select
                                                    value={manualFollowUpPhone}
                                                    onChange={e => setManualFollowUpPhone(e.target.value)}
                                                    className="w-full px-2.5 py-1.5 text-[11px] bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg focus:border-sky-500 focus:outline-none dark:text-white font-bold"
                                                >
                                                    <option value="">-- نامشخص / انتخاب نشده --</option>
                                                    <option value="خط اصلی تهران (۰۲۱-۹۱۰۰۰۰۰۰)">خط اصلی تهران (۰۲۱-۹۱۰۰۰۰۰۰)</option>
                                                    <option value="خط مستقیم فروش (داخلی ۱۰۱)">خط مستقیم فروش (داخلی ۱۰۱)</option>
                                                    <option value="خط پشتیبانی (داخلی ۱۰۲)">خط پشتیبانی (داخلی ۱۰۲)</option>
                                                    <option value="خط تبلیغات دیوار">خط تبلیغات دیوار</option>
                                                    <option value="خط آگهی‌های باما">خط آگهی‌های باما</option>
                                                    <option value="همراه کارشناس پیگیری">همراه کارشناس پیگیری</option>
                                                </select>
                                            </div>

                                            {/* Notes / Description */}
                                            <div>
                                                <textarea
                                                    value={callNotes}
                                                    onChange={(e) => setCallNotes(e.target.value)}
                                                    placeholder="شرح گفتگو، توافقات یا صحبت‌های رد و بدل شده تلفنی با مشتری..."
                                                    className="w-full p-3 border border-slate-200 dark:border-slate-700 rounded-xl focus:ring-2 focus:ring-emerald-500 bg-white dark:bg-slate-800 dark:text-white text-xs outline-none resize-none min-h-[70px]"
                                                    rows={3}
                                                />
                                            </div>

                                            {/* Submit Button */}
                                            <div className="flex justify-end mt-2">
                                                <button 
                                                    onClick={handleSaveManualCallLog} 
                                                    disabled={!callNotes.trim() || isJournalSending}
                                                    className="bg-emerald-600 hover:bg-emerald-700 text-white px-4 py-2 rounded-xl text-xs font-bold disabled:bg-slate-300 dark:disabled:bg-slate-800 disabled:text-slate-500 disabled:cursor-not-allowed flex items-center gap-1"
                                                >
                                                    {isJournalSending ? 'در حال ثبت...' : 'ثبت تماس و گزارش'}
                                                </button>
                                            </div>
                                        </div>
                                    ) : (
                                        <div className="space-y-3 pt-1">
                                            {/* Meeting Stage, Date & Time Grid */}
                                            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                                                <div>
                                                    <label className="block text-[11px] font-bold text-slate-500 dark:text-slate-400 mb-1">مرحله جلسه حضوری</label>
                                                    <div className="grid grid-cols-4 gap-1 bg-slate-50 dark:bg-slate-900 p-0.5 rounded-lg border border-slate-150 dark:border-slate-800/60">
                                                        {(['دعوت', 'تعیین وقت', 'برگزار شد', 'برگزار نشد'] as const).map(stage => {
                                                            const isSelected = meetingStage === stage;
                                                            let stageColor = 'bg-sky-500';
                                                            if (stage === 'تعیین وقت') stageColor = 'bg-purple-500';
                                                            if (stage === 'برگزار شد') stageColor = 'bg-emerald-500';
                                                            if (stage === 'برگزار نشد') stageColor = 'bg-rose-500';

                                                            return (
                                                                <button
                                                                    key={stage}
                                                                    type="button"
                                                                    onClick={() => setMeetingStage(stage)}
                                                                    className={`py-1.5 rounded-md text-[9px] font-bold transition-all text-center ${isSelected ? `${stageColor} text-white shadow-xs` : 'text-slate-500 hover:text-slate-750 dark:text-slate-400'}`}
                                                                >
                                                                    {stage}
                                                                </button>
                                                            );
                                                        })}
                                                    </div>
                                                </div>

                                                <div className="grid grid-cols-2 gap-2">
                                                    <div>
                                                        <label className="block text-[11px] font-bold text-slate-500 dark:text-slate-400 mb-1">تاریخ (جلالی)</label>
                                                        <input
                                                            type="text"
                                                            value={meetingDate}
                                                            onChange={e => setMeetingDate(e.target.value)}
                                                            placeholder="۱۴۰۵/۰۴/۲۰"
                                                            className="w-full px-2.5 py-1.5 text-xs bg-slate-50 dark:bg-slate-900 border border-slate-100 dark:border-slate-800/80 rounded-lg focus:border-sky-500 focus:outline-none dark:text-white font-mono"
                                                        />
                                                    </div>
                                                    <div>
                                                        <label className="block text-[11px] font-bold text-slate-500 dark:text-slate-400 mb-1">ساعت</label>
                                                        <input
                                                            type="text"
                                                            value={meetingTime}
                                                            onChange={e => setMeetingTime(e.target.value)}
                                                            placeholder="۱۶:۳۰"
                                                            className="w-full px-2.5 py-1.5 text-xs bg-slate-50 dark:bg-slate-900 border border-slate-100 dark:border-slate-800/80 rounded-lg focus:border-sky-500 focus:outline-none dark:text-white font-mono"
                                                        />
                                                    </div>
                                                </div>
                                            </div>

                                            {/* Meeting Location */}
                                            <div className="space-y-1">
                                                <label className="block text-[11px] font-bold text-slate-500 dark:text-slate-400">محل جلسه حضوری</label>
                                                <input
                                                    type="text"
                                                    value={meetingLocation}
                                                    onChange={e => setMeetingLocation(e.target.value)}
                                                    placeholder="مانند: نمایشگاه مرکزی، دفتر فروش تهران، محل مشتری و..."
                                                    className="w-full px-2.5 py-1.5 text-xs bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg focus:border-sky-500 focus:outline-none dark:text-white font-bold"
                                                />
                                                <div className="flex flex-wrap gap-1 mt-1">
                                                    {['نمایشگاه مرکزی', 'دفتر مرکزی تهران', 'کارگاه کارشناسی', 'محل مشتری'].map(loc => (
                                                        <button
                                                            key={loc}
                                                            type="button"
                                                            onClick={() => setMeetingLocation(loc)}
                                                            className={`text-[9px] font-bold px-2 py-0.5 rounded-full border transition ${meetingLocation === loc ? 'bg-purple-100 text-purple-700 border-purple-300 dark:bg-purple-950/40 dark:text-purple-400 font-bold' : 'bg-slate-50 text-slate-500 border-slate-200 hover:bg-slate-100 dark:bg-slate-800 dark:border-slate-700 dark:text-slate-400'}`}
                                                        >
                                                            {loc}
                                                        </button>
                                                    ))}
                                                </div>
                                            </div>

                                            {/* Meeting Outcome / Result */}
                                            <div>
                                                <textarea
                                                    value={meetingResult}
                                                    onChange={(e) => setMeetingResult(e.target.value)}
                                                    placeholder="نتیجه جلسه، توافقات، مدل خودروهای مورد پسند یا توضیحات تکمیلی..."
                                                    className="w-full p-3 border border-slate-200 dark:border-slate-700 rounded-xl focus:ring-2 focus:ring-purple-500 bg-white dark:bg-slate-800 dark:text-white text-xs outline-none resize-none min-h-[70px]"
                                                    rows={3}
                                                />
                                            </div>

                                            {/* Submit Button */}
                                            <div className="flex justify-end mt-2">
                                                <button 
                                                    onClick={handleSaveMeeting} 
                                                    disabled={!meetingDate.trim() || !meetingTime.trim() || !meetingLocation.trim() || isJournalSending}
                                                    className="bg-purple-600 hover:bg-purple-750 text-white px-4 py-2 rounded-xl text-xs font-bold disabled:bg-slate-300 dark:disabled:bg-slate-800 disabled:text-slate-500 disabled:cursor-not-allowed flex items-center gap-1"
                                                >
                                                    {isJournalSending ? 'در حال ثبت...' : 'ثبت جلسه و گزارش'}
                                                </button>
                                            </div>
                                        </div>
                                    )}
                                </div>

                                {/* CRM Active Date Range Sync Banner for VoIP Analytics */}
                                {dateRange && (
                                    <div className={`px-3.5 py-2.5 rounded-xl border flex flex-wrap items-center justify-between gap-2 text-xs ${
                                        applyParentDateRange
                                            ? 'bg-sky-50 dark:bg-sky-950/40 border-sky-200 dark:border-sky-800 text-sky-800 dark:text-sky-200'
                                            : 'bg-slate-100 dark:bg-slate-800/70 border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'
                                    }`}>
                                        <div className="flex items-center gap-2 font-bold">
                                            <Calendar className="w-4 h-4 text-sky-500 shrink-0" />
                                            <span>
                                                {applyParentDateRange
                                                    ? `تحلیل مکالمات VoIP بر اساس فیلتر تاریخ فعال: ${dateRange.label}`
                                                    : `در حال نمایش تحلیل کل سوابق تماس (بازه «${dateRange.label}» لغو شد)`}
                                            </span>
                                        </div>
                                        <button
                                            type="button"
                                            onClick={() => setApplyParentDateRange((prev) => !prev)}
                                            className="px-2.5 py-1 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-[11px] font-bold text-indigo-600 dark:text-indigo-300 hover:bg-indigo-50 dark:hover:bg-indigo-950/50 transition-colors"
                                        >
                                            {applyParentDateRange ? 'نمایش کل زمان‌ها' : `بازگشت به بازه «${dateRange.label}»`}
                                        </button>
                                    </div>
                                )}

                                {/* VoIP Customer Call Analytics Card */}
                                <CustomerCallAnalyticsCard
                                    summary={telephonyAnalyticsSummary}
                                    customerName={targetUser?.FullName || leadName}
                                    isLoading={isTelephonyLoading}
                                    onRefresh={() => fetchJournals(true)}
                                    staffUsers={effectiveStaffUsers}
                                    onAliasesChanged={() => setAliasRevision((v) => v + 1)}
                                />

                                {/* Integrated SMS Campaign Deliveries for this Customer */}
                                {customerSmsDeliveries.length > 0 && (
                                    <div className="bg-white dark:bg-slate-900 rounded-2xl border border-indigo-200/80 dark:border-indigo-900/60 p-3.5 shadow-sm space-y-2.5">
                                        <div className="flex items-center justify-between gap-2">
                                            <div className="flex items-center gap-2 text-xs font-black text-slate-800 dark:text-white">
                                                <MessageSquare className="w-4 h-4 text-indigo-500" />
                                                <span>پیامک‌های کمپین ارسال‌شده به این مخاطب</span>
                                            </div>
                                            <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-indigo-50 dark:bg-indigo-950/60 text-indigo-600 dark:text-indigo-300 font-mono">
                                                {customerSmsDeliveries.length.toLocaleString('fa-IR')} پیامک
                                            </span>
                                        </div>
                                        <div className="space-y-1.5 max-h-40 overflow-y-auto">
                                            {customerSmsDeliveries.map((sms) => {
                                                const cat = classifyDeliveryStatus(sms.deliveryStatus, sms.sendStatus);
                                                const badgeCls =
                                                    cat === 'DELIVERED'
                                                        ? 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/50 dark:text-emerald-300 dark:border-emerald-800'
                                                        : cat === 'OPERATOR_REJECTED'
                                                          ? 'bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-950/50 dark:text-amber-300 dark:border-amber-800'
                                                          : cat === 'PENDING'
                                                            ? 'bg-slate-100 text-slate-600 border-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700'
                                                            : 'bg-rose-50 text-rose-700 border-rose-200 dark:bg-rose-950/50 dark:text-rose-300 dark:border-rose-800';
                                                return (
                                                    <div
                                                        key={sms.id}
                                                        className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-850 border border-slate-200/70 dark:border-slate-800 text-[11px]"
                                                    >
                                                        <div className="flex items-center gap-2 flex-wrap">
                                                            <span className="font-mono font-bold text-indigo-600 dark:text-indigo-400">
                                                                #{sms.campaignCode}
                                                            </span>
                                                            <span className="font-bold text-slate-800 dark:text-slate-200">
                                                                {sms.campaignTitle || 'کمپین پیامکی'}
                                                            </span>
                                                            {sms.sentAt && (
                                                                <span className="font-mono text-[10px] text-slate-400">
                                                                    {sms.sentAt}
                                                                </span>
                                                            )}
                                                        </div>
                                                        <span className={`px-2 py-0.5 rounded-lg border font-bold text-[10px] ${badgeCls}`}>
                                                            {sms.deliveryStatus}
                                                        </span>
                                                    </div>
                                                );
                                            })}
                                        </div>
                                    </div>
                                )}

                                {/* Combined Activity Timeline */}
                                <div className="space-y-3.5">
                                    <div className="flex items-center justify-between px-1 flex-wrap gap-2">
                                        <div className="flex items-center gap-2">
                                            <h3 className="text-xs font-bold text-slate-500 dark:text-slate-400">جدول زمانی ارتباطات و فعالیت‌های مشتری:</h3>
                                            <div className="relative">
                                                <input
                                                    type="text"
                                                    list="lead-voip-operators-list"
                                                    placeholder="جستجو نام یا شماره پاسخگو..."
                                                    value={operatorFilter === 'ALL' ? '' : operatorFilter}
                                                    onChange={(e) => setOperatorFilter(e.target.value || 'ALL')}
                                                    className="text-[10px] font-bold px-2 py-1 rounded-lg bg-slate-50 border border-slate-200 dark:bg-slate-800 dark:border-slate-700 dark:text-slate-200 outline-none w-44"
                                                />
                                                <datalist id="lead-voip-operators-list">
                                                    {uniqueOperators.map((op) => (
                                                        <option key={op} value={op} />
                                                    ))}
                                                </datalist>
                                            </div>
                                            <button
                                                type="button"
                                                onClick={exportToCSV}
                                                className="flex items-center gap-1 text-[10px] font-bold px-2 py-0.5 rounded-lg bg-emerald-100 hover:bg-emerald-200 dark:bg-emerald-900/50 dark:hover:bg-emerald-800 text-emerald-700 dark:text-emerald-300 transition border border-emerald-200 dark:border-emerald-800"
                                            >
                                                <Share2 className="w-3 h-3" />
                                                <span>خروجی CSV</span>
                                            </button>
                                            <button
                                                type="button"
                                                onClick={() => fetchJournals(true)}
                                                disabled={isJournalLoading || isTelephonyLoading}
                                                title="فراخوانی مجدد اطلاعات از سرور"
                                                className="flex items-center gap-1 text-[10px] font-bold px-2 py-0.5 rounded-lg bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-600 dark:text-slate-300 transition border border-slate-200 dark:border-slate-700 disabled:opacity-50"
                                            >
                                                <RefreshCw className={`w-3 h-3 ${isJournalLoading || isTelephonyLoading ? 'animate-spin' : ''}`} />
                                                <span>فراخوانی مجدد</span>
                                            </button>
                                        </div>
                                        {telephonyLogs.length > 0 && (
                                            <span className="text-[10px] font-bold text-sky-700 dark:text-sky-300 bg-sky-50 dark:bg-sky-950/60 px-2.5 py-1 rounded-full border border-sky-200/80 dark:border-sky-800/80 flex items-center gap-1.5 shadow-xs">
                                                <Headphones className="w-3.5 h-3.5 text-sky-500 shrink-0" />
                                                <span>{getUniqueTelephonyGroups().length.toLocaleString('fa-IR')} تماس یکتا در سانترال VoIP (از {telephonyLogs.length} رکورد تلاش)</span>
                                            </span>
                                        )}
                                    </div>

                                    {hasFetchError && (
                                        <div className="bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 p-3.5 rounded-2xl flex items-center justify-between gap-3 text-xs text-rose-700 dark:text-rose-300 shadow-xs">
                                            <div className="flex items-center gap-2">
                                                <AlertCircle className="w-4 h-4 text-rose-500 shrink-0" />
                                                <div>
                                                    <p className="font-bold">خطا در دریافت اطلاعات از سرور</p>
                                                    <p className="text-[11px] opacity-80">{fetchErrorMessage || 'زمان پاسخگویی به پایان رسید یا بازخوانی با خطا مواجه شد (تایم‌اوت ۳۰ ثانیه‌ای)'}</p>
                                                </div>
                                            </div>
                                            <button
                                                type="button"
                                                onClick={() => fetchJournals(true)}
                                                className="flex items-center gap-1.5 px-3 py-1.5 bg-rose-600 hover:bg-rose-700 text-white font-bold text-xs rounded-xl transition shadow-xs shrink-0"
                                            >
                                                <RefreshCw className="w-3.5 h-3.5" />
                                                <span>فراخوانی مجدد</span>
                                            </button>
                                        </div>
                                    )}

                                    {/* Timeline Filter Pills */}
                                    <div className="flex items-center gap-1.5 flex-wrap px-1 pt-0.5">
                                        <button
                                            type="button"
                                            onClick={() => setTimelineFilter('ALL')}
                                            className={`px-2.5 py-1 rounded-lg text-[10px] font-bold transition-all border ${
                                                timelineFilter === 'ALL'
                                                    ? 'bg-slate-800 text-white border-slate-800 dark:bg-slate-200 dark:text-slate-900 shadow-xs'
                                                    : 'bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-750'
                                            }`}
                                        >
                                            همه رویدادها ({timelineItems.length})
                                        </button>
                                        <button
                                            type="button"
                                            onClick={() => setTimelineFilter('NEW_CALLS')}
                                            className={`px-2.5 py-1 rounded-lg text-[10px] font-bold transition-all border flex items-center gap-1 ${
                                                timelineFilter === 'NEW_CALLS'
                                                    ? 'bg-amber-600 text-white border-amber-600 shadow-xs'
                                                    : 'bg-amber-50 dark:bg-amber-950/40 text-amber-700 dark:text-amber-300 border-amber-200 dark:border-amber-800 hover:bg-amber-100 dark:hover:bg-amber-900/40'
                                            }`}
                                        >
                                            <PhoneIncoming className="w-3 h-3" />
                                            <span>تماس‌های جدید (بی‌پاسخ) ({getUniqueTelephonyGroups().filter(g => !g.isAnswered).length})</span>
                                        </button>
                                        <button
                                            type="button"
                                            onClick={() => setTimelineFilter('ANSWERED_CALLS')}
                                            className={`px-2.5 py-1 rounded-lg text-[10px] font-bold transition-all border flex items-center gap-1 ${
                                                timelineFilter === 'ANSWERED_CALLS'
                                                    ? 'bg-emerald-600 text-white border-emerald-600 shadow-xs'
                                                    : 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800 hover:bg-emerald-100 dark:hover:bg-emerald-900/40'
                                            }`}
                                        >
                                            <Headphones className="w-3 h-3" />
                                            <span>پاسخ داده شده ({getUniqueTelephonyGroups().filter(g => g.isAnswered).length})</span>
                                        </button>
                                        <button
                                            type="button"
                                            onClick={() => setTimelineFilter('TELEPHONY')}
                                            className={`px-2.5 py-1 rounded-lg text-[10px] font-bold transition-all border flex items-center gap-1 ${
                                                timelineFilter === 'TELEPHONY'
                                                    ? 'bg-sky-600 text-white border-sky-600 shadow-xs'
                                                    : 'bg-sky-50 dark:bg-sky-950/40 text-sky-700 dark:text-sky-300 border-sky-200 dark:border-sky-800 hover:bg-sky-100 dark:hover:bg-sky-900/40'
                                            }`}
                                        >
                                            <Phone className="w-3 h-3" />
                                            <span>کل تماس‌های سانترال ({getUniqueTelephonyGroups().length})</span>
                                        </button>
                                        <button
                                            type="button"
                                            onClick={() => setTimelineFilter('MESSAGES')}
                                            className={`px-2.5 py-1 rounded-lg text-[10px] font-bold transition-all border flex items-center gap-1 ${
                                                timelineFilter === 'MESSAGES'
                                                    ? 'bg-emerald-600 text-white border-emerald-600 shadow-xs'
                                                    : 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800 hover:bg-emerald-100 dark:hover:bg-emerald-900/40'
                                            }`}
                                        >
                                            <MessageSquare className="w-3 h-3" />
                                            <span>پیام‌ها ({messages.length})</span>
                                        </button>
                                        <button
                                            type="button"
                                            onClick={() => setTimelineFilter('JOURNALS')}
                                            className={`px-2.5 py-1 rounded-lg text-[10px] font-bold transition-all border flex items-center gap-1 ${
                                                timelineFilter === 'JOURNALS'
                                                    ? 'bg-amber-600 text-white border-amber-600 shadow-xs'
                                                    : 'bg-amber-50 dark:bg-amber-950/40 text-amber-700 dark:text-amber-300 border-amber-200 dark:border-amber-800 hover:bg-amber-100 dark:hover:bg-amber-900/40'
                                            }`}
                                        >
                                            <FileText className="w-3 h-3" />
                                            <span>یادداشت‌ها ({journals.length})</span>
                                        </button>
                                        <button
                                            type="button"
                                            onClick={() => setTimelineFilter('MEETINGS')}
                                            className={`px-2.5 py-1 rounded-lg text-[10px] font-bold transition-all border flex items-center gap-1 ${
                                                timelineFilter === 'MEETINGS'
                                                    ? 'bg-purple-600 text-white border-purple-600 shadow-xs'
                                                    : 'bg-purple-50 dark:bg-purple-950/40 text-purple-700 dark:text-purple-300 border-purple-200 dark:border-purple-800 hover:bg-purple-100 dark:hover:bg-purple-900/40'
                                            }`}
                                        >
                                            <Calendar className="w-3 h-3" />
                                            <span>جلسات ({crmMeetings.length})</span>
                                        </button>
                                    </div>
                                    
                                    {isLoading || isJournalLoading || isTelephonyLoading ? (
                                        <div className="flex justify-center py-10"><Spinner /></div>
                                    ) : (() => {
                                        const filteredItems = timelineItems.filter(item => {
                                            if (operatorFilter && operatorFilter !== 'ALL') {
                                                const q = operatorFilter.trim().toLowerCase();
                                                if (q && (item.type === 'TELEPHONY_CALL' || item.type === 'CALL_LOG')) {
                                                    const searchable = `${item.author || ''} ${item.telephonyLog?.operator || ''} ${item.telephonyLog?.destination || ''} ${item.callLog?.agentName || ''}`.toLowerCase();
                                                    if (!searchable.includes(q)) return false;
                                                }
                                            }
                                            if (timelineFilter === 'ALL') return true;
                                            if (timelineFilter === 'NEW_CALLS') {
                                                if (item.type === 'TELEPHONY_CALL' && item.telephonyLog) {
                                                    return !((Number(item.telephonyLog.callDuration) || 0) > 5);
                                                }
                                                if (item.type === 'CALL_LOG' && item.callLog) {
                                                    return item.callLog.callStatus === 'MISSED' || item.callLog.callStatus === 'NO_ANSWER' || item.callLog.callStatus === 'REJECTED';
                                                }
                                                return false;
                                            }
                                            if (timelineFilter === 'ANSWERED_CALLS') {
                                                if (item.type === 'TELEPHONY_CALL' && item.telephonyLog) {
                                                    return (Number(item.telephonyLog.callDuration) || 0) > 5;
                                                }
                                                if (item.type === 'CALL_LOG' && item.callLog) {
                                                    return item.callLog.callStatus === 'SUCCESSFUL' || ((Number(item.callLog.duration) || 0) > 5);
                                                }
                                                return false;
                                            }
                                            if (timelineFilter === 'TELEPHONY') return item.type === 'TELEPHONY_CALL' || item.type === 'CALL_LOG';
                                            if (timelineFilter === 'MESSAGES') return item.type === 'MESSAGE';
                                            if (timelineFilter === 'JOURNALS') return item.type === 'JOURNAL';
                                            if (timelineFilter === 'MEETINGS') return item.type === 'MEETING';
                                            return true;
                                        });

                                        if (filteredItems.length === 0) {
                                            return (
                                                <div className="text-center text-slate-400 py-10 text-xs border border-dashed border-slate-200 dark:border-slate-800 rounded-2xl bg-white dark:bg-slate-900">
                                                    {timelineFilter === 'NEW_CALLS'
                                                        ? 'هیچ تماس جدید یا بی‌پاسخی برای این مخاطب یافت نشد.'
                                                        : timelineFilter === 'ANSWERED_CALLS'
                                                        ? 'هیچ تماس پاسخ‌داده‌شده‌ای برای این مخاطب ثبت نشده است.'
                                                        : timelineFilter === 'TELEPHONY' 
                                                        ? 'هیچ رکورد تماسی در سامانه سانترال برای این شماره ثبت نشده است.'
                                                        : 'هیچ رکوردی برای فیلتر انتخابی یافت نشد.'}
                                                </div>
                                            );
                                        }

                                        return filteredItems.map((item) => {
                                            if (item.type === 'MESSAGE') {
                                                const isWhatsApp = item.media === 'WHATSAPP';
                                                return (
                                                    <div key={item.id} className="bg-white dark:bg-slate-900 p-4 rounded-2xl border-r-4 border-l border-y border-r-sky-500 border-l-slate-200 dark:border-l-slate-850 border-y-slate-200 dark:border-y-slate-850 shadow-sm flex flex-col gap-1.5">
                                                        <div className="flex justify-between items-center text-[10px] text-slate-500 border-b border-slate-50 dark:border-slate-800/40 pb-1.5">
                                                            <div className="flex items-center gap-1.5">
                                                                <span className={`px-2 py-0.5 rounded-full text-[9px] font-bold ${isWhatsApp ? 'bg-green-100 text-green-700 dark:bg-green-950/50 dark:text-green-400' : 'bg-sky-100 text-sky-700 dark:bg-sky-950/50 dark:text-sky-400'}`}>
                                                                    {isWhatsApp ? 'واتساپ' : 'پیامک'}
                                                                </span>
                                                                <span className="font-semibold text-slate-700 dark:text-slate-300">
                                                                    {item.receive === 1 ? 'پیام دریافتی از مشتری' : 'پیام ارسالی به مشتری'}
                                                                </span>
                                                            </div>
                                                            <span className="font-mono text-slate-400">{formatDate(item.createdAt)}</span>
                                                        </div>
                                                        <p className="text-xs text-slate-800 dark:text-slate-250 whitespace-pre-wrap leading-relaxed break-words" dangerouslySetInnerHTML={{ __html: item.content }} />
                                                    </div>
                                                );
                                            } else if (item.type === 'JOURNAL') {
                                                // Journal Log
                                                const isSurvey = item.content.includes('نظرسنجی');
                                                const isLostDeal = item.content.includes('علت شکست') || item.content.includes('ناموفق شدن معامله') || item.content.includes('معامله نا‌موفق');
                                                const isNewLead = item.content.includes('سرنخ جدید') || item.content.includes('ایجاد سرنخ');
                                                const isLeadEdit = item.content.includes('ویرایش مشخصات') || item.content.includes('به‌روزرسانی مشخصات') || item.content.includes('تغییر اطلاعات سرنخ');

                                                let borderCol = 'border-r-amber-400';
                                                let badgeText = 'گزارش فعالیت CRM';
                                                let badgeStyle = 'bg-amber-100 text-amber-700 dark:bg-amber-950/50 dark:text-amber-400 font-bold';

                                                if (isSurvey) {
                                                    borderCol = 'border-r-emerald-500';
                                                    badgeText = 'نظرسنجی';
                                                    badgeStyle = 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-400 font-bold';
                                                } else if (isLostDeal) {
                                                    borderCol = 'border-r-rose-600';
                                                    badgeText = '❌ علت شکست معامله';
                                                    badgeStyle = 'bg-rose-100 text-rose-700 dark:bg-rose-950/50 dark:text-rose-400 font-extrabold';
                                                } else if (isNewLead) {
                                                    borderCol = 'border-r-indigo-500';
                                                    badgeText = '✨ ایجاد سرنخ جدید';
                                                    badgeStyle = 'bg-indigo-100 text-indigo-700 dark:bg-indigo-950/50 dark:text-indigo-400 font-extrabold';
                                                } else if (isLeadEdit) {
                                                    borderCol = 'border-r-amber-500';
                                                    badgeText = '✏️ ویرایش مشخصات و توضیحات';
                                                    badgeStyle = 'bg-amber-100 text-amber-800 dark:bg-amber-950/50 dark:text-amber-300 font-extrabold';
                                                }

                                                return (
                                                    <div key={item.id} className={`bg-white dark:bg-slate-900 p-4 rounded-2xl border-r-4 border-l border-y ${borderCol} border-l-slate-200 dark:border-l-slate-850 border-y-slate-200 dark:border-y-slate-850 shadow-sm flex flex-col gap-1.5`}>
                                                        <div className="flex justify-between items-center text-[10px] text-slate-500 border-b border-slate-50 dark:border-slate-800/40 pb-1.5">
                                                            <div className="flex items-center gap-1.5">
                                                                <span className={`px-2 py-0.5 rounded-full text-[9px] ${badgeStyle}`}>
                                                                    {badgeText}
                                                                </span>
                                                                <span className="font-bold text-slate-600 dark:text-slate-300">{item.author}</span>
                                                            </div>
                                                            <span className="font-mono text-slate-400">{item.createdAt}</span>
                                                        </div>
                                                        <p className="text-xs text-slate-800 dark:text-slate-250 whitespace-pre-wrap leading-relaxed">{item.content}</p>
                                                    </div>
                                                );
                                            } else if (item.type === 'MEETING') {
                                                const m = item.meeting!;
                                                
                                                // Color theme based on stage
                                                let stageBadgeColor = 'bg-blue-50 text-blue-700 dark:bg-blue-950/40 dark:text-blue-400';
                                                let borderCol = 'border-r-sky-500';
                                                
                                                if (m.stage === 'تعیین وقت') {
                                                    stageBadgeColor = 'bg-purple-50 text-purple-700 dark:bg-purple-950/40 dark:text-purple-400';
                                                    borderCol = 'border-r-purple-500';
                                                } else if (m.stage === 'برگزار شد') {
                                                    stageBadgeColor = 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-400';
                                                    borderCol = 'border-r-emerald-500';
                                                } else if (m.stage === 'برگزار نشد') {
                                                    stageBadgeColor = 'bg-rose-50 text-rose-700 dark:bg-rose-950/40 dark:text-rose-400';
                                                    borderCol = 'border-r-rose-500';
                                                }

                                                return (
                                                    <div key={item.id} className={`bg-white dark:bg-slate-900 p-4 rounded-2xl border-r-4 border-l border-y ${borderCol} border-l-slate-200 dark:border-l-slate-850 border-y-slate-200 dark:border-y-slate-850 shadow-sm flex flex-col gap-2`}>
                                                        <div className="flex justify-between items-center text-[10px] text-slate-500 border-b border-slate-50 dark:border-slate-800/40 pb-2">
                                                            <div className="flex items-center gap-2">
                                                                <span className="p-1 rounded-lg bg-purple-50 text-purple-600 dark:bg-purple-950/30">
                                                                    <Calendar className="w-3.5 h-3.5" />
                                                                </span>
                                                                <span className="font-bold text-slate-700 dark:text-slate-300">
                                                                    ملاقات حضوری با مشتری
                                                                </span>
                                                                <span className={`px-2 py-0.5 rounded-full text-[9px] font-bold ${stageBadgeColor}`}>
                                                                    {m.stage}
                                                                </span>
                                                            </div>
                                                            <span className="font-mono text-slate-400">{formatDate(item.createdAt)}</span>
                                                        </div>

                                                        {/* Meeting details section */}
                                                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-[11px] text-slate-600 dark:text-slate-300 bg-slate-50 dark:bg-slate-900 p-2.5 rounded-xl border border-slate-150 dark:border-slate-850">
                                                            <div className="flex items-center gap-1.5 font-bold">
                                                                <Clock className="w-3.5 h-3.5 text-slate-400" />
                                                                <span>زمان جلسه:</span>
                                                                <span className="text-slate-850 dark:text-slate-1050 font-mono">{m.dateTime}</span>
                                                            </div>
                                                            <div className="flex items-center gap-1.5 font-bold">
                                                                <MapPin className="w-3.5 h-3.5 text-slate-400" />
                                                                <span>محل جلسه:</span>
                                                                <span className="text-slate-850 dark:text-slate-1050">{m.location}</span>
                                                            </div>
                                                        </div>

                                                        {/* Notes and Results */}
                                                        {m.result && (
                                                            <p className="text-xs text-slate-800 dark:text-slate-250 leading-relaxed font-medium whitespace-pre-wrap mt-1">
                                                                {m.result}
                                                            </p>
                                                        )}

                                                        <div className="text-[9px] text-slate-400 dark:text-slate-500 font-bold flex items-center justify-between mt-1 border-t border-slate-50 dark:border-slate-800/30 pt-1.5">
                                                            <div className="flex items-center gap-1">
                                                                <span>ثبت کننده:</span>
                                                                <span className="text-slate-600 dark:text-slate-400">{m.author}</span>
                                                            </div>
                                                            <button
                                                                type="button"
                                                                onClick={() => handlePrefillMeeting(m)}
                                                                className="text-purple-600 hover:text-purple-700 dark:text-purple-400 dark:hover:text-purple-300 text-[10px] font-black hover:underline"
                                                            >
                                                                تغییر مرحله یا ویرایش جلسه 
                                                            </button>
                                                        </div>
                                                    </div>
                                                );
                                            } else if (item.type === 'TELEPHONY_CALL') {
                                                const tLog = item.telephonyLog!;
                                                const isInbound = tLog.direction === 'enterprise_did' || tLog.direction?.toLowerCase().includes('in');
                                                const isSuccessful = (Number(tLog.callDuration) || 0) > 5;
                                                
                                                const dur = tLog.callDuration || 0;
                                                const formattedDuration = dur > 0
                                                    ? (dur >= 60 ? `${Math.floor(dur / 60)} دقیقه و ${dur % 60} ثانیه` : `${dur} ثانیه`)
                                                    : '۰ ثانیه (قطع بدون مکالمه)';

                                                const borderCol = isSuccessful ? 'border-r-emerald-500' : 'border-r-amber-500';
                                                const badgeBg = isInbound
                                                    ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300 border-emerald-200/80 dark:border-emerald-800/80'
                                                    : 'bg-indigo-50 text-indigo-700 dark:bg-indigo-950/40 dark:text-indigo-300 border-indigo-200/80 dark:border-indigo-800/80';

                                                return (
                                                    <div key={item.id} className={`bg-white dark:bg-slate-900 p-4 rounded-2xl border-r-4 border-l border-y ${borderCol} border-l-slate-200 dark:border-l-slate-850 border-y-slate-200 dark:border-y-slate-850 shadow-sm flex flex-col gap-2.5 transition-all hover:shadow-md`}>
                                                        {/* Header */}
                                                        <div className="flex justify-between items-center text-[10px] text-slate-500 border-b border-slate-100 dark:border-slate-800/50 pb-2 flex-wrap gap-2">
                                                            <div className="flex items-center gap-2 flex-wrap">
                                                                <span className="p-1 rounded-lg bg-sky-50 dark:bg-sky-950/40 text-sky-600 dark:text-sky-300 border border-sky-150 dark:border-sky-800/60">
                                                                    {isInbound ? <PhoneIncoming className="w-3.5 h-3.5" /> : <PhoneOutgoing className="w-3.5 h-3.5" />}
                                                                </span>
                                                                <span className={`px-2 py-0.5 rounded-full text-[9px] font-black border ${badgeBg} flex items-center gap-1`}>
                                                                    <Headphones className="w-3 h-3 shrink-0" />
                                                                    {isInbound ? 'تماس ورودی سانترال (VoIP)' : 'تماس خروجی سانترال (VoIP)'}
                                                                </span>
                                                                <span className={`px-2 py-0.5 rounded-full text-[9px] font-bold ${
                                                                    isSuccessful 
                                                                        ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300' 
                                                                        : 'bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300'
                                                                }`}>
                                                                    {isSuccessful ? '✓ پاسخ داده شده' : '⏳ تماس جدید (بی‌پاسخ)'}
                                                                </span>
                                                                {tLog.queueName && (
                                                                    <span className="px-2 py-0.5 rounded-full text-[9px] font-bold bg-amber-50 text-amber-800 dark:bg-amber-950/40 dark:text-amber-300 border border-amber-200/70 dark:border-amber-800/60">
                                                                        صف: {tLog.queueName}
                                                                    </span>
                                                                )}
                                                            </div>
                                                            <div className="flex items-center gap-1 font-mono text-slate-400 text-[10px]" dir="ltr">
                                                                <Clock className="w-3 h-3 text-slate-400" />
                                                                <span>{formatDate(tLog.callTime || item.createdAt)}</span>
                                                            </div>
                                                        </div>

                                                        {/* Structured Telephony Details Grid */}
                                                        <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-2.5 bg-slate-50/70 dark:bg-slate-850/60 p-3 rounded-xl border border-slate-150 dark:border-slate-800 text-[11px]">
                                                            {/* پاسخگو / داخلی */}
                                                            <div className="flex flex-col gap-0.5">
                                                                <span className="text-[10px] font-medium text-slate-500 dark:text-slate-400 flex items-center gap-1">
                                                                    <Users className="w-3 h-3 text-sky-500" />
                                                                    پاسخگوی تماس:
                                                                </span>
                                                                <span className="font-bold text-slate-800 dark:text-slate-100" dir="rtl">
                                                                    {tLog.destination || 'نامشخص'}
                                                                </span>
                                                            </div>

                                                            {/* شماره تماس گیرنده */}
                                                            <div className="flex flex-col gap-0.5">
                                                                <span className="text-[10px] font-medium text-slate-500 dark:text-slate-400 flex items-center gap-1">
                                                                    <Phone className="w-3 h-3 text-emerald-500" />
                                                                    شماره تماس‌گیرنده (مشتری):
                                                                </span>
                                                                <span className="font-bold text-slate-800 dark:text-slate-100 font-mono" dir="ltr">
                                                                    {tLog.operator || leadNumber}
                                                                </span>
                                                            </div>

                                                            {/* مدت زمان مکالمه */}
                                                            <div className="flex flex-col gap-0.5">
                                                                <span className="text-[10px] font-medium text-slate-500 dark:text-slate-400 flex items-center gap-1">
                                                                    <Clock className="w-3 h-3 text-emerald-500" />
                                                                    مدت زمان مکالمه:
                                                                </span>
                                                                <span className="font-bold text-emerald-700 dark:text-emerald-300 font-mono">
                                                                    {formattedDuration}
                                                                </span>
                                                            </div>

                                                            {/* زمان انتظار در صف */}
                                                            <div className="flex flex-col gap-0.5">
                                                                <span className="text-[10px] font-medium text-slate-500 dark:text-slate-400 flex items-center gap-1">
                                                                    <Clock className="w-3 h-3 text-amber-500" />
                                                                    زمان انتظار در صف:
                                                                </span>
                                                                <span className="font-bold text-slate-700 dark:text-slate-200 font-mono">
                                                                    {(tLog.waitingTime ?? 0).toLocaleString('fa-IR')} ثانیه
                                                                </span>
                                                            </div>

                                                            {/* علت قطع تماس */}
                                                            <div className="flex flex-col gap-0.5">
                                                                <span className="text-[10px] font-medium text-slate-500 dark:text-slate-400 flex items-center gap-1">
                                                                    <Info className="w-3 h-3 text-slate-400" />
                                                                    علت پایان مکالمه:
                                                                </span>
                                                                <span className="font-bold text-slate-700 dark:text-slate-200">
                                                                    {formatDisconnectionCause(tLog.disconnectionCause)}
                                                                </span>
                                                            </div>

                                                            {/* شناسه یکتای تماس (CID) */}
                                                            {tLog.cid && (
                                                                <div className="flex flex-col gap-0.5">
                                                                    <span className="text-[10px] font-medium text-slate-500 dark:text-slate-400 flex items-center gap-1">
                                                                        <Sparkles className="w-3 h-3 text-indigo-400" />
                                                                        شناسه تماس سانترال (CID):
                                                                    </span>
                                                                    <span className="font-mono text-[9px] text-slate-500 dark:text-slate-400 truncate" title={tLog.cid} dir="ltr">
                                                                        {tLog.cid}
                                                                    </span>
                                                                </div>
                                                            )}
                                                        </div>
                                                    </div>
                                                );
                                            } else {
                                                // CALL_LOG Log
                                                const log = item.callLog;
                                                const isIncoming = log?.callType === 'INBOUND';
                                                const isLeadCreationLog = log?.notes?.includes('ایجاد سرنخ جدید') || log?.notes?.includes('ایجاد و ثبت سرنخ');
                                                const isLeadEditLog = log?.notes?.includes('تغییر اطلاعات سرنخ') || log?.notes?.includes('به‌روزرسانی مشخصات');

                                                let callBorderCol = 'border-r-emerald-500';
                                                let callBadgeText = isIncoming ? 'تماس ورودی / دایورت' : 'تماس خروجی';
                                                let callBadgeColor = isIncoming ? 'bg-emerald-50 text-emerald-600 dark:bg-emerald-950/30' : 'bg-sky-50 text-sky-600 dark:bg-sky-950/30';

                                                if (isLeadCreationLog) {
                                                    callBorderCol = 'border-r-indigo-500';
                                                    callBadgeText = '✨ ثبت سرنخ جدید در CRM';
                                                    callBadgeColor = 'bg-indigo-50 text-indigo-700 dark:bg-indigo-950/40 dark:text-indigo-300';
                                                } else if (isLeadEditLog) {
                                                    callBorderCol = 'border-r-amber-500';
                                                    callBadgeText = '✏️ گزارش تغییرات و مشخصات';
                                                    callBadgeColor = 'bg-amber-50 text-amber-700 dark:bg-amber-950/40 dark:text-amber-300';
                                                }
                                                
                                                // Status styling
                                                let statusBadgeColor = 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300';
                                                let statusLabel = 'پاسخ داده شده';
                                                if (log?.callStatus === 'MISSED') {
                                                    statusBadgeColor = 'bg-rose-100 text-rose-700 dark:bg-rose-950/40 dark:text-rose-400';
                                                    statusLabel = 'از دست رفته';
                                                } else if (log?.callStatus === 'NO_ANSWER') {
                                                    statusBadgeColor = 'bg-amber-100 text-amber-700 dark:bg-amber-950/40 dark:text-amber-400';
                                                    statusLabel = 'بدون پاسخ';
                                                } else if (log?.callStatus === 'BUSY') {
                                                    statusBadgeColor = 'bg-stone-100 text-stone-700 dark:bg-stone-900 dark:text-stone-300';
                                                    statusLabel = 'مشغول';
                                                } else if (log?.callStatus === 'REJECTED') {
                                                    statusBadgeColor = 'bg-red-100 text-red-700 dark:bg-red-950/40 dark:text-red-400';
                                                    statusLabel = 'رد تماس';
                                                } else if (log?.callStatus === 'SUCCESSFUL') {
                                                    statusBadgeColor = 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-400';
                                                    statusLabel = 'پاسخ داده شده';
                                                }

                                                const formattedDuration = log && log.duration > 0
                                                    ? `${Math.floor(log.duration / 60)} دقیقه و ${log.duration % 60} ثانیه`
                                                    : '';

                                                return (
                                                    <div key={item.id} className={`bg-white dark:bg-slate-900 p-4 rounded-2xl border-r-4 border-l border-y ${callBorderCol} border-l-slate-200 dark:border-l-slate-850 border-y-slate-200 dark:border-y-slate-850 shadow-sm flex flex-col gap-2`}>
                                                        <div className="flex justify-between items-center text-[10px] text-slate-500 border-b border-slate-50 dark:border-slate-800/40 pb-2">
                                                            <div className="flex items-center gap-2">
                                                                <span className={`p-1 rounded-lg ${callBadgeColor}`}>
                                                                    {isLeadCreationLog ? <Sparkles className="w-3.5 h-3.5" /> : isLeadEditLog ? <Edit className="w-3.5 h-3.5" /> : isIncoming ? <PhoneIncoming className="w-3.5 h-3.5" /> : <PhoneOutgoing className="w-3.5 h-3.5" />}
                                                                </span>
                                                                <span className="font-bold text-slate-700 dark:text-slate-300">
                                                                    {callBadgeText}
                                                                </span>
                                                                {!isLeadCreationLog && !isLeadEditLog && (
                                                                    <span className={`px-2 py-0.5 rounded-full text-[9px] font-bold ${statusBadgeColor}`}>
                                                                        {statusLabel}
                                                                    </span>
                                                                )}
                                                                {log?.followUpPhone && (
                                                                    <span className="text-[10px] font-bold text-sky-600 dark:text-sky-400 bg-sky-50 dark:bg-sky-950/30 px-2 py-0.5 rounded-full">
                                                                        تلفن پیگیری: {log.followUpPhone}
                                                                    </span>
                                                                )}
                                                            </div>
                                                            <span className="font-mono text-slate-400">{formatDate(item.createdAt)}</span>
                                                        </div>
                                                        
                                                        {formattedDuration && (
                                                            <div className="flex items-center gap-1 text-[10px] text-slate-500 font-bold">
                                                                <Clock className="w-3 h-3 text-slate-400" />
                                                                <span>مدت مکالمه: {formattedDuration}</span>
                                                            </div>
                                                        )}

                                                        <p className="text-xs text-slate-800 dark:text-slate-250 leading-relaxed font-medium whitespace-pre-wrap">
                                                            {log?.notes || 'فاقد توضیحات تماس'}
                                                        </p>

                                                        <div className="text-[9px] text-slate-400 dark:text-slate-500 font-bold flex items-center gap-1 mt-1 border-t border-slate-50 dark:border-slate-800/30 pt-1.5">
                                                            <span>ثبت کننده:</span>
                                                            <span className="text-slate-600 dark:text-slate-400">{log?.agentName}</span>
                                                        </div>
                                                    </div>
                                                );
                                            }
                                        });
                                    })()}
                                </div>
                            </div>
                        )}

                        {/* TAB: Edit Lead Details */}
                        {activeTab === 'EDIT_LEAD' && (
                            <form onSubmit={handleSaveEditLead} className="space-y-4">
                                <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 rounded-2xl shadow-sm space-y-4">
                                    <div className="flex items-center gap-2 border-b border-slate-100 dark:border-slate-800 pb-3">
                                        <Edit className="w-5 h-5 text-indigo-500 animate-pulse" />
                                        <p className="text-xs font-extrabold text-slate-800 dark:text-white">فرم ویرایش اطلاعات و مشخصات پایه مشتری</p>
                                    </div>

                                    {/* Current User Audit Banner */}
                                    <div className="bg-indigo-50/70 dark:bg-indigo-950/40 border border-indigo-150 dark:border-indigo-800/60 p-3 rounded-xl flex flex-wrap items-center justify-between gap-2 text-xs">
                                        <div className="flex items-center gap-2">
                                            <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse" />
                                            <span className="font-bold text-slate-700 dark:text-slate-300">کاربر ثبت‌کننده / ویرایش‌کننده این رکورد:</span>
                                            <span className="font-extrabold text-indigo-700 dark:text-indigo-300 bg-white dark:bg-slate-900 px-2.5 py-0.5 rounded-lg border border-indigo-200 dark:border-indigo-800">
                                                {currentUser?.full_name || currentUser?.username || 'کاربر سیستم'}
                                            </span>
                                        </div>
                                        <span className="text-[10px] text-slate-500 dark:text-slate-400">تمام تغییرات و یادداشت‌ها با نام شما در گزارش فعالیت CRM ثبت می‌شود.</span>
                                    </div>

                                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                                        {/* Full Name */}
                                        <div className="space-y-1.5">
                                            <label htmlFor="editFullName" className="block text-xs font-bold text-slate-700 dark:text-slate-300">نام و نام خانوادگی:</label>
                                            <input 
                                                type="text" 
                                                id="editFullName" 
                                                value={editFullName} 
                                                onChange={(e) => setEditFullName(e.target.value)}
                                                className={`w-full px-3 py-2 text-xs border rounded-xl dark:bg-slate-800 dark:border-slate-750 dark:text-white ${editErrors.FullName ? 'border-red-500 focus:ring-red-400' : 'border-slate-200 focus:ring-indigo-500'}`} 
                                            />
                                            {editErrors.FullName && <p className="text-red-500 text-[10px] font-bold">{editErrors.FullName}</p>}
                                        </div>

                                        {/* Phone Number */}
                                        <div className="space-y-1.5">
                                            <label htmlFor="editNumber" className="block text-xs font-bold text-slate-700 dark:text-slate-300">
                                                شماره تماس: <span className="text-[10px] text-sky-600 dark:text-sky-400 font-bold mr-1">(ثبت‌کننده شماره: {currentUser?.full_name || currentUser?.username || 'کاربر جاری'})</span>
                                            </label>
                                            <input 
                                                type="tel" 
                                                id="editNumber" 
                                                value={editNumber} 
                                                onChange={(e) => setEditNumber(e.target.value)}
                                                className={`w-full px-3 py-2 text-xs border rounded-xl dark:bg-slate-800 dark:border-slate-750 dark:text-white font-mono text-left ${editErrors.Number ? 'border-red-500 focus:ring-red-400' : 'border-slate-200 focus:ring-indigo-500'}`} 
                                                dir="ltr"
                                            />
                                            {editErrors.Number && <p className="text-red-500 text-[10px] font-bold">{editErrors.Number}</p>}
                                        </div>

                                        {/* Requested Vehicle */}
                                        <div className="space-y-1.5">
                                            <label htmlFor="editCarModel" className="block text-xs font-bold text-slate-700 dark:text-slate-300">خودروی درخواستی / مورد علاقه:</label>
                                            <select 
                                                id="editCarModel" 
                                                value={editCarModel} 
                                                onChange={(e) => setEditCarModel(e.target.value)}
                                                className="w-full px-3 py-2 text-xs border border-slate-200 dark:border-slate-750 rounded-xl dark:bg-slate-800 dark:text-white"
                                            >
                                                <option value="">-- بدون انتخاب خودرو / نامشخص --</option>
                                                {availableCarModels.map(model => (
                                                    <option key={model} value={model}>{model}</option>
                                                ))}
                                            </select>
                                        </div>

                                        {/* Lead Status */}
                                        <div className="space-y-1.5">
                                            <label htmlFor="editLeadStatus" className="block text-xs font-bold text-slate-700 dark:text-slate-300">وضعیت سرنخ:</label>
                                            <select 
                                                id="editLeadStatus" 
                                                value={editLeadStatus} 
                                                onChange={(e) => setEditLeadStatus(e.target.value as LeadStatus)}
                                                className="w-full px-3 py-2 text-xs border border-slate-200 dark:border-slate-750 rounded-xl dark:bg-slate-800 dark:text-white"
                                            >
                                                {Object.values(LeadStatus).map(status => (
                                                    <option key={status} value={status}>
                                                        {status === LeadStatus.NEW ? 'جدید' :
                                                         status === LeadStatus.CONTACTED ? 'تماس گرفته شده' :
                                                         status === LeadStatus.MEETING ? 'جلسه حضوری' :
                                                         status === LeadStatus.NEGOTIATION ? 'در حال مذاکره' :
                                                         status === LeadStatus.WON ? 'موفق (خرید)' :
                                                         status === LeadStatus.LOST ? 'ناموفق' :
                                                         status === LeadStatus.NO_ANSWER ? 'پاسخ نداد' : status}
                                                    </option>
                                                ))}
                                            </select>
                                        </div>

                                        {editLeadStatus === LeadStatus.LOST && (
                                            <div className="col-span-full border border-red-150 dark:border-red-900 bg-red-50/20 dark:bg-red-950/10 p-4 rounded-2xl space-y-3">
                                                <p className="text-xs font-bold text-red-650 dark:text-red-400">⚠️ علت شکست معامله (معامله ناموفق)</p>
                                                
                                                <div className="space-y-1">
                                                    <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-400">علت شکست معامله:</label>
                                                    <select
                                                        value={editFailReason}
                                                        onChange={(e) => {
                                                            const val = e.target.value;
                                                            setEditFailReason(val);
                                                            if (val !== 'سایر دلایل') {
                                                                setCustomFailReason('');
                                                            }
                                                        }}
                                                        className="w-full px-3 py-2 text-xs border border-slate-200 dark:border-slate-750 rounded-xl dark:bg-slate-800 dark:text-white"
                                                    >
                                                        <option value="">-- انتخاب علت شکست --</option>
                                                        <option value="قیمت بالا / عدم توافق مالی روی جزئیات معامله">قیمت بالا / عدم توافق مالی روی جزئیات معامله</option>
                                                        <option value="انصراف مشتری از خرید خودرو / تغییر تصمیم">انصراف مشتری از خرید خودرو / تغییر تصمیم</option>
                                                        <option value="خرید از رقیب یا همکار دیگر">خرید از رقیب یا همکار دیگر</option>
                                                        <option value="عدم تایید خودرو در کارشناسی فنی و بدنه">عدم تایید خودرو در کارشناسی فنی و بدنه</option>
                                                        <option value="عدم تامین نقدینگی / عدم موافقت با شرایط پرداخت">عدم تامین نقدینگی / عدم موافقت با شرایط پرداخت</option>
                                                        <option value="عدم پاسخگویی مشتری به تماس‌ها و پیگیری‌های مکرر">عدم پاسخگویی مشتری به تماس‌ها و پیگیری‌های مکرر</option>
                                                        <option value="یافتن مورد مناسب‌تر در بازار آزاد">یافتن مورد مناسب‌تر در بازار آزاد</option>
                                                        <option value="سایر دلایل">سایر دلایل</option>
                                                    </select>
                                                    {editErrors.FailReason && <p className="text-red-500 text-[10px] font-bold">{editErrors.FailReason}</p>}
                                                </div>

                                                {editFailReason === 'سایر دلایل' && (
                                                    <div className="space-y-1">
                                                        <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-400">علت شکست دلخواه شما:</label>
                                                        <input
                                                            type="text"
                                                            value={customFailReason}
                                                            onChange={(e) => setCustomFailReason(e.target.value)}
                                                            placeholder="علت شکست دلخواه را اینجا وارد کنید..."
                                                            className="w-full px-3 py-2 text-xs border border-slate-200 dark:border-slate-750 rounded-xl dark:bg-slate-850 dark:text-white"
                                                        />
                                                    </div>
                                                )}

                                                <div className="space-y-1">
                                                    <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-400">توضیحات تکمیلی شکست:</label>
                                                    <textarea
                                                        value={editFailExplanation}
                                                        onChange={(e) => setEditFailExplanation(e.target.value)}
                                                        placeholder="جزئیات علت شکست معامله را بنویسید..."
                                                        rows={2}
                                                        className="w-full px-3 py-2 text-xs border border-slate-200 dark:border-slate-750 rounded-xl dark:bg-slate-850 dark:text-white"
                                                    />
                                                </div>
                                            </div>
                                        )}

                                        {/* Responder: crmPerson */}
                                        <div className="space-y-1.5">
                                            <label htmlFor="editCrmPerson" className="block text-xs font-bold text-slate-700 dark:text-slate-300 flex items-center gap-1.5">
                                                <Headphones className="w-3.5 h-3.5 text-sky-600 dark:text-sky-400" />
                                                <span>پاسخگوی تماس (crmPerson):</span>
                                            </label>
                                            <select 
                                                id="editCrmPerson" 
                                                value={editCrmPerson} 
                                                onChange={(e) => {
                                                    const val = e.target.value;
                                                    setEditCrmPerson(val);
                                                    if (val !== 'CUSTOM') {
                                                        setCustomEditCrmPerson('');
                                                    }
                                                }}
                                                className="w-full px-3 py-2 text-xs border border-slate-200 dark:border-slate-750 rounded-xl dark:bg-slate-800 dark:text-white"
                                            >
                                                <option value="">-- بدون پاسخگو / نامشخص --</option>
                                                {availableCrmPersons.map((person) => {
                                                    const isCur = person === (currentUser?.full_name || (currentUser as any)?.FullName || currentUser?.username);
                                                    return (
                                                        <option key={person} value={person}>{person} {isCur ? '(شما)' : ''}</option>
                                                    );
                                                })}
                                                <option value="CUSTOM">✏️ سایر (تایپ دستی نام پاسخگو)...</option>
                                            </select>
                                            {editCrmPerson === 'CUSTOM' && (
                                                <input 
                                                    type="text" 
                                                    value={customEditCrmPerson} 
                                                    onChange={(e) => setCustomEditCrmPerson(e.target.value)}
                                                    placeholder="نام و نام خانوادگی پاسخگوی تماس را وارد کنید..."
                                                    className="w-full px-3 py-2 text-xs border border-sky-300 dark:border-sky-600 rounded-xl dark:bg-slate-750 dark:text-white bg-sky-50/30 mt-1"
                                                />
                                            )}
                                        </div>

                                        {/* Telephony Statistics (Read-Only) */}
                                        <div className="col-span-full p-3.5 bg-slate-50 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 rounded-2xl space-y-2">
                                            <div className="flex items-center justify-between pb-1.5 border-b border-slate-200/60 dark:border-slate-700/60">
                                                <div className="flex items-center gap-1.5 text-xs font-bold text-slate-700 dark:text-slate-300">
                                                    <PhoneCall className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                                                    <span>آمار تماس‌های تلفنی و سانترال مشترک (همگام‌سازی خودکار):</span>
                                                </div>
                                                <span className="text-[10px] text-slate-500 dark:text-slate-400 bg-slate-200/70 dark:bg-slate-700 px-2 py-0.5 rounded-full font-bold">
                                                    فقط خواندنی
                                                </span>
                                            </div>
                                            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5 text-xs">
                                                <div className="p-2.5 rounded-xl bg-white dark:bg-slate-750 border border-slate-200/80 dark:border-slate-700 flex flex-col gap-0.5">
                                                    <span className="text-[11px] text-slate-500 dark:text-slate-400">تماس‌های موفق:</span>
                                                    <span className="font-black font-mono text-emerald-600 dark:text-emerald-400 text-sm">
                                                        {(targetUser?.successful_calls ?? 0).toLocaleString('fa-IR')} تماس
                                                    </span>
                                                </div>
                                                <div className="p-2.5 rounded-xl bg-white dark:bg-slate-750 border border-slate-200/80 dark:border-slate-700 flex flex-col gap-0.5">
                                                    <span className="text-[11px] text-slate-500 dark:text-slate-400">کل تماس‌ها:</span>
                                                    <span className="font-black font-mono text-slate-700 dark:text-slate-200 text-sm">
                                                        {(targetUser?.total_calls ?? 0).toLocaleString('fa-IR')} تماس
                                                    </span>
                                                </div>
                                                <div className="col-span-2 sm:col-span-1 p-2.5 rounded-xl bg-white dark:bg-slate-750 border border-slate-200/80 dark:border-slate-700 flex flex-col gap-0.5">
                                                    <span className="text-[11px] text-slate-500 dark:text-slate-400">آخرین تماس موفق:</span>
                                                    <span className="font-bold text-slate-800 dark:text-slate-200 text-xs">
                                                        {targetUser?.last_successful_call ? formatDate(targetUser.last_successful_call) : 'هنوز تماسی ثبت نشده'}
                                                    </span>
                                                </div>
                                            </div>
                                        </div>

                                        {/* Reference */}
                                        <div className="space-y-1.5">
                                            <label htmlFor="editReference" className="block text-xs font-bold text-slate-700 dark:text-slate-300">منبع تبلیغاتی / مرجع جذب:</label>
                                            <input 
                                                type="text" 
                                                id="editReference" 
                                                list="lead-ad-channels-datalist"
                                                value={editReference} 
                                                onChange={(e) => setEditReference(e.target.value)} 
                                                className="w-full px-3 py-2 text-xs border border-slate-200 dark:border-slate-750 rounded-xl dark:bg-slate-800 dark:text-white" 
                                                placeholder="مثال: سایت، اینستاگرام، دیوار..."
                                            />
                                            <datalist id="lead-ad-channels-datalist">
                                                {availableAdChannels.map((ch) => (
                                                    <option key={ch.id} value={ch.name} />
                                                ))}
                                            </datalist>
                                            <div className="flex flex-wrap gap-1 pt-0.5">
                                                {availableAdChannels.slice(0, 6).map((ch) => (
                                                    <button
                                                        key={ch.id}
                                                        type="button"
                                                        onClick={() => setEditReference(ch.name)}
                                                        className={`px-2 py-0.5 rounded-md text-[10px] font-bold border transition ${
                                                            editReference === ch.name
                                                                ? 'bg-indigo-600 text-white border-indigo-600'
                                                                : 'bg-slate-50 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:bg-indigo-50'
                                                        }`}
                                                    >
                                                        {ch.name}
                                                    </button>
                                                ))}
                                            </div>
                                        </div>

                                        {/* Province */}
                                        <div className="space-y-1.5">
                                            <label htmlFor="editProvince" className="block text-xs font-bold text-slate-700 dark:text-slate-300">استان:</label>
                                            <input 
                                                type="text" 
                                                id="editProvince" 
                                                value={editProvince} 
                                                onChange={(e) => setEditProvince(e.target.value)}
                                                className="w-full px-3 py-2 text-xs border border-slate-200 dark:border-slate-750 rounded-xl dark:bg-slate-800 dark:text-white" 
                                            />
                                        </div>

                                        {/* City */}
                                        <div className="space-y-1.5">
                                            <label htmlFor="editCity" className="block text-xs font-bold text-slate-700 dark:text-slate-300">شهر:</label>
                                            <input 
                                                type="text" 
                                                id="editCity" 
                                                value={editCity} 
                                                onChange={(e) => setEditCity(e.target.value)}
                                                className="w-full px-3 py-2 text-xs border border-slate-200 dark:border-slate-750 rounded-xl dark:bg-slate-800 dark:text-white" 
                                            />
                                        </div>

                                        {/* Description */}
                                        <div className="space-y-1.5 md:col-span-2">
                                            <div className="flex items-center justify-between">
                                                <label htmlFor="editDescription" className="block text-xs font-bold text-slate-700 dark:text-slate-300">
                                                    توضیحات تکمیلی: <span className="text-[10px] text-indigo-600 dark:text-indigo-400 font-bold mr-1">(نویسنده: {currentUser?.full_name || currentUser?.username || 'کاربر جاری'})</span>
                                                </label>
                                                <button
                                                    type="button"
                                                    onClick={handleAppendEditSignature}
                                                    className="text-[10px] font-bold text-indigo-600 dark:text-indigo-400 hover:text-indigo-700 dark:hover:text-indigo-300 flex items-center gap-1 bg-indigo-50 dark:bg-indigo-950/40 px-2.5 py-1 rounded-lg border border-indigo-200 dark:border-indigo-800 transition"
                                                >
                                                    <PlusCircle className="w-3.5 h-3.5" />
                                                    <span>درج نام و تاریخ یادداشت من</span>
                                                </button>
                                            </div>
                                            <textarea 
                                                id="editDescription" 
                                                rows={4} 
                                                value={editDescription} 
                                                onChange={(e) => setEditDescription(e.target.value)}
                                                className="w-full px-3 py-2 text-xs border border-slate-200 dark:border-slate-750 rounded-xl dark:bg-slate-800 dark:text-white" 
                                                placeholder="توضیحات، سوابق مذاکره و نیازمندی‌های مشتری..."
                                            />
                                        </div>
                                    </div>

                                    {/* Action buttons */}
                                    <div className="flex justify-end gap-2 border-t border-slate-100 dark:border-slate-800 pt-4 mt-2">
                                        <button
                                            type="button"
                                            onClick={() => setActiveTab('COMBINED_HISTORY')}
                                            className="px-4 py-2 bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-750 text-slate-700 dark:text-slate-300 rounded-xl text-xs font-bold transition-all"
                                        >
                                            انصراف
                                        </button>
                                        <button
                                            type="submit"
                                            disabled={isSavingEditLead}
                                            className="px-5 py-2 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-xs font-bold transition-all flex items-center gap-1.5 shadow-sm disabled:opacity-50"
                                        >
                                            {isSavingEditLead ? (
                                                <>
                                                    <span className="w-3 h-3 border-2 border-white border-t-transparent rounded-full animate-spin"></span>
                                                    <span>در حال ذخیره...</span>
                                                </>
                                            ) : (
                                                <>
                                                    <CheckCircle className="w-4 h-4" />
                                                    <span>ذخیره مشخصات سرنخ</span>
                                                </>
                                            )}
                                        </button>
                                    </div>
                                </div>
                            </form>
                        )}

                        {/* TAB 2: Behavior & Ethics Rating */}
                        {activeTab === 'BEHAVIOR_RATING' && (
                            <div className="space-y-4">
                                <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 rounded-2xl shadow-sm space-y-5">
                                    <div className="flex items-center gap-2 border-b border-slate-100 dark:border-slate-800 pb-3">
                                        <Star className="w-5 h-5 text-amber-500 fill-amber-500 animate-pulse" />
                                        <p className="text-xs font-extrabold text-slate-800 dark:text-white">پنل تخصصی امتیازدهی اخلاق و میزان سختی معامله مشتری</p>
                                    </div>

                                    {/* Star Rating Section */}
                                    <div className="space-y-2.5">
                                        <label className="block text-[11px] font-black text-slate-600 dark:text-slate-300">امتیاز اخلاق و رفتار مشتری (از نگاه کارشناسان فروش):</label>
                                        <div className="flex items-center gap-2 bg-slate-50 dark:bg-slate-950 p-3 rounded-xl border border-slate-150 dark:border-slate-850">
                                            {[1, 2, 3, 4, 5].map((star) => (
                                                <button
                                                    key={star}
                                                    type="button"
                                                    onClick={() => setCrmBehaviorScore(star)}
                                                    className="text-3xl transition-all focus:outline-none hover:scale-125 active:scale-95"
                                                >
                                                    <Star 
                                                        className={`w-8 h-8 ${
                                                            star <= crmBehaviorScore 
                                                                ? 'text-amber-500 fill-amber-500' 
                                                                : 'text-slate-300 dark:text-slate-700'
                                                        }`} 
                                                    />
                                                </button>
                                            ))}
                                            <span className="text-xs font-extrabold text-slate-700 dark:text-slate-300 mr-3 px-2.5 py-1 bg-amber-50 dark:bg-amber-950/50 rounded-lg text-amber-700 dark:text-amber-400">
                                                {crmBehaviorScore === 0 && "بدون امتیاز"}
                                                {crmBehaviorScore === 1 && "بسیار ضعیف / سرد"}
                                                {crmBehaviorScore === 2 && "ضعیف"}
                                                {crmBehaviorScore === 3 && "معمولی"}
                                                {crmBehaviorScore === 4 && "خوب و باحوصله"}
                                                {crmBehaviorScore === 5 && "بسیار خوش‌اخلاق و عالی"}
                                            </span>
                                        </div>
                                    </div>

                                    {/* Difficulty Level */}
                                    <div className="space-y-2.5">
                                        <label className="block text-[11px] font-black text-slate-600 dark:text-slate-300">میزان سختی معامله با این مشتری:</label>
                                        <div className="flex flex-wrap gap-1.5 bg-slate-50 dark:bg-slate-950 p-1.5 rounded-xl border border-slate-150 dark:border-slate-850">
                                            {['خیلی آسان', 'آسان', 'متوسط', 'سخت', 'خیلی سخت'].map((level) => {
                                                const isSelected = crmDealDifficulty === level;
                                                let colorClass = "bg-white text-slate-700 border-slate-200 dark:bg-slate-900 dark:text-slate-300 dark:border-slate-850 hover:bg-slate-100 dark:hover:bg-slate-800";
                                                if (isSelected) {
                                                    if (level === 'خیلی آسان' || level === 'آسان') {
                                                        colorClass = "bg-emerald-500 text-white border-emerald-500 font-extrabold shadow-sm scale-102";
                                                    } else if (level === 'متوسط') {
                                                        colorClass = "bg-sky-500 text-white border-sky-500 font-extrabold shadow-sm scale-102";
                                                    } else {
                                                        colorClass = "bg-rose-500 text-white border-rose-500 font-extrabold shadow-sm scale-102";
                                                    }
                                                }
                                                return (
                                                    <button
                                                        key={level}
                                                        type="button"
                                                        onClick={() => setCrmDealDifficulty(level)}
                                                        className={`text-xs px-4 py-2 rounded-xl border transition-all ${colorClass}`}
                                                    >
                                                        {level}
                                                    </button>
                                                );
                                            })}
                                        </div>
                                    </div>

                                    {/* Sales expert opinion input */}
                                    <div className="space-y-2">
                                        <label className="block text-[11px] font-black text-slate-600 dark:text-slate-300">ثبت نظر، یادداشت یا انتقاد کارشناس بابت اخلاق و رفتار مشتری:</label>
                                        <textarea
                                            value={crmOpinion}
                                            onChange={(e) => setCrmOpinion(e.target.value)}
                                            placeholder="نظرات، جزئیات رفتار یا اطلاعات تکمیلی در مورد اخلاق و نحوه معامله با این مشتری را یادداشت کنید..."
                                            className="w-full p-3 border border-slate-200 dark:border-slate-700 rounded-xl focus:ring-2 focus:ring-amber-500 bg-white dark:bg-slate-850 dark:text-white text-xs outline-none resize-none min-h-[120px]"
                                            rows={4}
                                        />
                                    </div>

                                    <div className="flex justify-end pt-2 border-t border-slate-100 dark:border-slate-800">
                                        <button
                                            type="button"
                                            onClick={handleSaveBehaviorRating}
                                            disabled={isSavingCrmRatings}
                                            className="bg-amber-500 hover:bg-amber-600 active:bg-amber-700 text-white px-6 py-2.5 rounded-xl text-xs font-black transition disabled:opacity-50 flex items-center gap-1.5 shadow-md hover:shadow-lg"
                                        >
                                            {isSavingCrmRatings ? 'در حال ذخیره‌سازی...' : '✓ ثبت و ذخیره امتیاز و نظر اخلاقی'}
                                        </button>
                                    </div>
                                </div>

                                {/* Customer Tagging (CRM Club Merged) */}
                                <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4 rounded-2xl shadow-sm space-y-4">
                                    <div className="flex items-center gap-2 border-b border-slate-100 dark:border-slate-800 pb-2.5">
                                        <Sparkles className="w-4.5 h-4.5 text-indigo-500" />
                                        <p className="text-xs font-bold text-slate-700 dark:text-slate-300">برچسب‌گذاری مشتری (باشگاه مشتریان):</p>
                                    </div>

                                    {/* Ready-made tags selection list */}
                                    <div className="space-y-2">
                                        <span className="block text-[11px] font-bold text-slate-500 dark:text-slate-400">برچسب‌های توصیفی آماده (انتخاب سریع):</span>
                                        <div className="flex flex-wrap gap-1.5">
                                            {['سختگیر', 'خوش اخلاق', 'محتاط و بادقت', 'سرمایه‌گذار', 'نفوذ سیاسی/حاکمیتی', 'سابقه دوستی', 'سفارشی', 'تخفیف مشاغل'].map((tag) => {
                                                const isSelected = crmTags.includes(tag);
                                                return (
                                                    <button
                                                        key={tag}
                                                        type="button"
                                                        onClick={() => handleToggleCrmTag(tag)}
                                                        className={`text-[10px] px-2.5 py-1 rounded-full border transition-all ${
                                                            isSelected 
                                                                ? 'bg-indigo-500 text-white border-indigo-500 font-bold shadow-xs' 
                                                                : 'bg-slate-50 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-750'
                                                        }`}
                                                    >
                                                        {isSelected ? `✓ ${tag}` : `+ ${tag}`}
                                                    </button>
                                                );
                                            })}
                                        </div>
                                    </div>

                                    {/* Typed/Custom tags */}
                                    <div className="space-y-2">
                                        <span className="block text-[11px] font-bold text-slate-500 dark:text-slate-400">برچسب‌های اختصاصی و دلخواه مشتری:</span>
                                        <div className="flex gap-2">
                                            <input
                                                type="text"
                                                value={newCrmTagInput}
                                                onChange={(e) => setNewCrmTagInput(e.target.value)}
                                                onKeyDown={(e) => {
                                                    if (e.key === 'Enter') {
                                                        e.preventDefault();
                                                        handleAddCrmTag();
                                                    }
                                                }}
                                                placeholder="تایپ برچسب جدید و فشردن اینتر..."
                                                className="flex-grow px-3 py-1.5 border border-slate-200 dark:border-slate-700 rounded-xl focus:ring-2 focus:ring-sky-500 bg-white dark:bg-slate-850 dark:text-white text-xs outline-none"
                                            />
                                            <button
                                                type="button"
                                                onClick={handleAddCrmTag}
                                                className="bg-slate-800 hover:bg-slate-900 dark:bg-slate-700 dark:hover:bg-slate-600 text-white px-4 py-1.5 rounded-xl text-xs font-bold transition"
                                            >
                                                افزودن برچسب
                                            </button>
                                        </div>

                                        {/* Display Active Tags */}
                                        {crmTags.length > 0 && (
                                            <div className="flex flex-wrap gap-1.5 p-2 bg-slate-50 dark:bg-slate-950/40 rounded-xl border border-slate-150 dark:border-slate-850">
                                                {crmTags.map((tag) => (
                                                    <span 
                                                        key={tag} 
                                                        className="inline-flex items-center gap-1 bg-slate-200 dark:bg-slate-800 text-slate-800 dark:text-slate-200 text-[10px] font-bold px-2.5 py-0.5 rounded-full"
                                                    >
                                                        {tag}
                                                        <button 
                                                            type="button" 
                                                            onClick={() => handleRemoveCrmTag(tag)}
                                                            className="text-slate-400 hover:text-rose-500 font-bold ml-0.5 transition focus:outline-none"
                                                        >
                                                            ×
                                                        </button>
                                                    </span>
                                                ))}
                                            </div>
                                        )}
                                    </div>

                                    <div className="flex justify-end pt-1">
                                        <button
                                            type="button"
                                            onClick={handleSaveBehaviorRating}
                                            disabled={isSavingCrmRatings}
                                            className="bg-indigo-650 hover:bg-indigo-700 text-white px-5 py-2 rounded-xl text-xs font-bold transition disabled:opacity-50 flex items-center gap-1.5 shadow-sm"
                                        >
                                            {isSavingCrmRatings ? 'در حال ذخیره‌سازی...' : '✓ ثبت و ذخیره برچسب‌های مشتری'}
                                        </button>
                                    </div>
                                </div>
                            </div>
                        )}

                        {/* TAB 2: Customer Surveys */}
                        {activeTab === 'SURVEYS' && (
                            <div className="space-y-4">
                                {/* Survey Type Selector + Settings button */}
                                <div className="flex flex-wrap items-center gap-1.5 bg-white dark:bg-slate-900 p-1.5 rounded-xl border border-slate-200 dark:border-slate-800">
                                    <button
                                        type="button"
                                        onClick={() => setSurveySubTab('REGISTRATION')}
                                        className={`flex-1 min-w-[110px] py-2 px-2 text-xs font-bold rounded-lg transition-colors ${
                                            surveySubTab === 'REGISTRATION' 
                                                ? 'bg-sky-50 dark:bg-sky-950/50 text-sky-700 dark:text-sky-300 shadow-xs border border-sky-150 dark:border-sky-800' 
                                                : 'text-slate-500 hover:text-slate-800 dark:hover:text-slate-300'
                                        }`}
                                    >
                                        📝 نظرسنجی ثبت‌نام
                                    </button>
                                    <button
                                        type="button"
                                        onClick={() => setSurveySubTab('DELIVERY')}
                                        className={`flex-1 min-w-[110px] py-2 px-2 text-xs font-bold rounded-lg transition-colors ${
                                            surveySubTab === 'DELIVERY' 
                                                ? 'bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300 shadow-xs border border-emerald-150 dark:border-emerald-800' 
                                                : 'text-slate-500 hover:text-slate-800 dark:hover:text-slate-300'
                                        }`}
                                    >
                                        🚗 تحویل (۰ تا ۱۰)
                                    </button>
                                    <button
                                        type="button"
                                        onClick={() => {
                                            if (customSurveyTemplates.length > 0 && !selectedCustomTemplateId) {
                                                setSelectedCustomTemplateId(customSurveyTemplates[0].id);
                                            }
                                            setSurveySubTab('CUSTOM');
                                        }}
                                        className={`flex-1 min-w-[110px] py-2 px-2 text-xs font-bold rounded-lg transition-colors ${
                                            surveySubTab === 'CUSTOM' 
                                                ? 'bg-violet-50 dark:bg-violet-950/50 text-violet-700 dark:text-violet-300 shadow-xs border border-violet-200 dark:border-violet-800' 
                                                : 'text-slate-500 hover:text-slate-800 dark:hover:text-slate-300'
                                        }`}
                                    >
                                        📋 سفارشی ({customSurveyTemplates.length.toLocaleString('fa-IR')})
                                    </button>
                                    <button
                                        type="button"
                                        onClick={() => setSurveySubTab('DELIVERY_STATS')}
                                        className={`flex-1 min-w-[110px] py-2 px-2 text-xs font-bold rounded-lg transition-colors flex items-center justify-center gap-1 ${
                                            surveySubTab === 'DELIVERY_STATS' 
                                                ? 'bg-indigo-50 dark:bg-indigo-950/50 text-indigo-700 dark:text-indigo-300 shadow-xs border border-indigo-150 dark:border-indigo-800' 
                                                : 'text-slate-500 hover:text-slate-800 dark:hover:text-slate-300'
                                        }`}
                                    >
                                        <BarChart3 className="w-3.5 h-3.5" />
                                        <span>آمار تحویل</span>
                                        {parsedDeliverySurveys.length > 0 && (
                                            <span className="bg-indigo-600 text-white text-[10px] px-1.5 py-0.5 rounded-full font-mono font-bold">
                                                {parsedDeliverySurveys.length}
                                            </span>
                                        )}
                                    </button>
                                    <button
                                        type="button"
                                        onClick={() => setIsQuestionnaireSettingsOpen(true)}
                                        className="py-2 px-2.5 text-xs font-bold rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-indigo-50 hover:text-indigo-700 flex items-center gap-1"
                                        title="تنظیم پرسشنامه‌ها و سوالات مقیاس ۰ تا ۱۰"
                                    >
                                        <Sliders className="w-3.5 h-3.5" />
                                        <span className="hidden sm:inline">تنظیمات</span>
                                    </button>
                                </div>

                                {/* Survey C: Delivery Statistics & Analytics Report */}
                                {surveySubTab === 'DELIVERY_STATS' && (
                                    <div className="space-y-4">
                                        {!deliveryStatsSummary ? (
                                            <div className="bg-white dark:bg-slate-900 p-8 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-sm text-center space-y-3">
                                                <div className="w-12 h-12 bg-slate-100 dark:bg-slate-800 text-slate-400 rounded-2xl flex items-center justify-center mx-auto">
                                                    <BarChart3 className="w-6 h-6" />
                                                </div>
                                                <h4 className="text-sm font-black text-slate-700 dark:text-slate-200">هنوز نظرسنجی تحویل خودرو ثبت نشده است</h4>
                                                <p className="text-xs text-slate-500 dark:text-slate-400 max-w-sm mx-auto">
                                                    برای مشاهده آمار و شاخص‌های رضایت‌سنجی تحویل (CSI)، ابتدا فرم نظرسنجی تحویل خودرو را تکمیل نمایید.
                                                </p>
                                                <button
                                                    type="button"
                                                    onClick={() => setSurveySubTab('DELIVERY')}
                                                    className="inline-flex items-center gap-1.5 px-4 py-2 bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold rounded-xl transition shadow-xs mt-2"
                                                >
                                                    <Compass className="w-4 h-4" />
                                                    ثبت اولین نظرسنجی تحویل خودرو
                                                </button>
                                            </div>
                                        ) : (
                                            <div className="space-y-4">
                                                {/* Header Stats Overview */}
                                                <div className="bg-gradient-to-br from-indigo-900 to-slate-900 text-white p-5 rounded-2xl shadow-md border border-indigo-800 relative overflow-hidden">
                                                    <div className="absolute top-0 left-0 right-0 h-1 bg-gradient-to-r from-emerald-400 via-sky-400 to-indigo-400"></div>
                                                    
                                                    <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4 pb-4 border-b border-indigo-800/60">
                                                        <div className="flex items-center gap-3">
                                                            <div className="p-2.5 bg-indigo-500/20 rounded-xl text-indigo-300 border border-indigo-500/30">
                                                                <Award className="w-6 h-6" />
                                                            </div>
                                                            <div>
                                                                <h4 className="text-sm font-black text-white flex items-center gap-2">
                                                                    شاخص رضایت تحویل خودرو (CSI)
                                                                    <span className="text-[10px] px-2 py-0.5 rounded-full font-bold bg-indigo-500/30 text-indigo-200 border border-indigo-400/30">
                                                                        {deliveryStatsSummary.totalSurveys} نظرسنجی ثبت‌شده
                                                                    </span>
                                                                </h4>
                                                                <p className="text-xs text-indigo-200/80 mt-0.5">
                                                                    ارزیابی ۶ شاخص کیفیت و خدمات تحویل خودرو به مشتری
                                                                </p>
                                                            </div>
                                                        </div>

                                                        <button
                                                            type="button"
                                                            onClick={handleCopyDeliveryStatsReport}
                                                            className="flex items-center gap-1.5 px-3 py-1.5 bg-indigo-600/60 hover:bg-indigo-600 text-white rounded-lg text-xs font-bold transition border border-indigo-400/30 shadow-xs"
                                                            title="کپی گزارش متنی جهت اشتراک‌گذاری"
                                                        >
                                                            {copiedStats ? <CheckCheck className="w-3.5 h-3.5 text-emerald-300" /> : <Copy className="w-3.5 h-3.5" />}
                                                            <span>{copiedStats ? 'کپی شد!' : 'کپی گزارش تحلیلی'}</span>
                                                        </button>
                                                    </div>

                                                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-4 items-center">
                                                        <div className="bg-indigo-950/60 p-3 rounded-xl border border-indigo-800/40 flex items-center justify-between">
                                                            <div>
                                                                <span className="text-[11px] text-indigo-300 block">نمره کل رضایت (CSI)</span>
                                                                <div className="flex items-baseline gap-1 mt-0.5">
                                                                    <span className="text-2xl font-black font-mono text-emerald-400">{deliveryStatsSummary.overallAvg}</span>
                                                                    <span className="text-xs text-indigo-300 font-mono">از ۱۰</span>
                                                                </div>
                                                            </div>
                                                            <div className="text-right">
                                                                <span className="text-lg font-black font-mono text-white">{deliveryStatsSummary.overallCsi}٪</span>
                                                                <span className="text-[10px] text-indigo-300 block">ضریب رضایت</span>
                                                            </div>
                                                        </div>

                                                        <div className="bg-indigo-950/60 p-3 rounded-xl border border-indigo-800/40">
                                                            <span className="text-[11px] text-indigo-300 block mb-1">سطح کیفی رضایت مشتری</span>
                                                            <span className={`inline-block text-xs font-black px-2.5 py-1 rounded-lg border ${deliveryStatsSummary.levelBadgeClass}`}>
                                                                {deliveryStatsSummary.satisfactionLevel}
                                                            </span>
                                                        </div>

                                                        <div className="bg-indigo-950/60 p-3 rounded-xl border border-indigo-800/40">
                                                            <div className="text-xs space-y-1">
                                                                <div className="flex justify-between items-center text-[11px]">
                                                                    <span className="text-emerald-300 font-bold">🏆 نقطه قوت:</span>
                                                                    <span className="text-white font-black truncate max-w-[120px]">{deliveryStatsSummary.bestDim.shortTitle}</span>
                                                                </div>
                                                                <div className="flex justify-between items-center text-[11px]">
                                                                    <span className="text-amber-300 font-bold">⚠️ نیازمند توجه:</span>
                                                                    <span className="text-white font-black truncate max-w-[120px]">{deliveryStatsSummary.weakestDim.shortTitle}</span>
                                                                </div>
                                                            </div>
                                                        </div>
                                                    </div>
                                                </div>

                                                {/* 6 Dimensions Detailed Progress Cards */}
                                                <div className="bg-white dark:bg-slate-900 p-5 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-sm space-y-3.5">
                                                    <div className="flex justify-between items-center pb-2 border-b border-slate-100 dark:border-slate-800">
                                                        <h4 className="text-xs font-black text-slate-800 dark:text-white flex items-center gap-1.5">
                                                            <TrendingUp className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
                                                            تحلیل نمرات ۶ شاخص ارزیابی تحویل خودرو
                                                        </h4>
                                                        <span className="text-[11px] text-slate-400">میانگین از ۱۰</span>
                                                    </div>

                                                    <div className="space-y-3">
                                                        {deliveryStatsSummary.dimensions.map((dim) => {
                                                            const isHigh = dim.score >= 8;
                                                            const isMid = dim.score >= 6 && dim.score < 8;
                                                            return (
                                                                <div key={dim.id} className="p-3 bg-slate-50 dark:bg-slate-800/60 rounded-xl border border-slate-150 dark:border-slate-700/60 space-y-1.5">
                                                                    <div className="flex justify-between items-center text-xs">
                                                                        <span className="font-bold text-slate-700 dark:text-slate-200">{dim.title}</span>
                                                                        <div className="flex items-center gap-2">
                                                                            <span className="font-black font-mono text-slate-800 dark:text-white">{dim.score} از ۱۰</span>
                                                                            <span className={`text-[10px] px-1.5 py-0.5 rounded-md font-bold font-mono ${
                                                                                isHigh 
                                                                                    ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300' 
                                                                                    : isMid 
                                                                                        ? 'bg-amber-100 text-amber-700 dark:bg-amber-950 dark:text-amber-300' 
                                                                                        : 'bg-rose-100 text-rose-700 dark:bg-rose-950 dark:text-rose-300'
                                                                            }`}>
                                                                                {dim.percent}٪
                                                                            </span>
                                                                        </div>
                                                                    </div>
                                                                    {/* Visual Progress Bar */}
                                                                    <div className="w-full bg-slate-200 dark:bg-slate-700 h-2 rounded-full overflow-hidden">
                                                                        <div 
                                                                            className={`h-full rounded-full transition-all duration-500 ${
                                                                                isHigh 
                                                                                    ? 'bg-emerald-500' 
                                                                                    : isMid 
                                                                                        ? 'bg-amber-500' 
                                                                                        : 'bg-rose-500'
                                                                            }`}
                                                                            style={{ width: `${Math.min(100, Math.max(5, dim.percent))}%` }}
                                                                        />
                                                                    </div>
                                                                </div>
                                                            );
                                                        })}
                                                    </div>
                                                </div>

                                                {/* Distribution Cards */}
                                                <div className="bg-white dark:bg-slate-900 p-4 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-sm">
                                                    <h4 className="text-xs font-black text-slate-800 dark:text-white mb-3 flex items-center gap-1.5">
                                                        <Activity className="w-4 h-4 text-slate-500" />
                                                        توزیع نمرات ارزیابی (تعداد پاسخ‌ها)
                                                    </h4>
                                                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-center text-xs">
                                                        <div className="p-2.5 rounded-xl bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-800/60">
                                                            <span className="text-[11px] text-emerald-700 dark:text-emerald-300 font-bold block">عالی (۹-۱۰)</span>
                                                            <span className="text-lg font-black font-mono text-emerald-800 dark:text-emerald-200 mt-0.5 block">
                                                                {deliveryStatsSummary.distribution.excellentCount}
                                                            </span>
                                                        </div>
                                                        <div className="p-2.5 rounded-xl bg-sky-50 dark:bg-sky-950/30 border border-sky-200 dark:border-sky-800/60">
                                                            <span className="text-[11px] text-sky-700 dark:text-sky-300 font-bold block">خوب (۷-۸)</span>
                                                            <span className="text-lg font-black font-mono text-sky-800 dark:text-sky-200 mt-0.5 block">
                                                                {deliveryStatsSummary.distribution.goodCount}
                                                            </span>
                                                        </div>
                                                        <div className="p-2.5 rounded-xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800/60">
                                                            <span className="text-[11px] text-amber-700 dark:text-amber-300 font-bold block">متوسط (۵-۶)</span>
                                                            <span className="text-lg font-black font-mono text-amber-800 dark:text-amber-200 mt-0.5 block">
                                                                {deliveryStatsSummary.distribution.mediumCount}
                                                            </span>
                                                        </div>
                                                        <div className="p-2.5 rounded-xl bg-rose-50 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-800/60">
                                                            <span className="text-[11px] text-rose-700 dark:text-rose-300 font-bold block">ضعیف (زیر ۵)</span>
                                                            <span className="text-lg font-black font-mono text-rose-800 dark:text-rose-200 mt-0.5 block">
                                                                {deliveryStatsSummary.distribution.weakCount}
                                                            </span>
                                                        </div>
                                                    </div>
                                                </div>
                                            </div>
                                        )}
                                    </div>
                                )}

                                {/* Survey A: Registration / Purchase Form */}
                                {surveySubTab === 'REGISTRATION' && (
                                    <div className="bg-white dark:bg-slate-900 p-5 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-sm space-y-4">
                                        <div className="flex items-center gap-2 pb-2 border-b border-slate-100 dark:border-slate-800">
                                            <HelpCircle className="w-5 h-5 text-sky-500" />
                                            <h4 className="text-xs font-extrabold text-slate-800 dark:text-white">نظرسنجی ثبت‌نام و خرید خودرو</h4>
                                        </div>

                                        <div className="space-y-4 text-xs">
                                            {/* Q1 */}
                                            <div className="space-y-2">
                                                <span className="font-bold text-slate-700 dark:text-slate-300 block">
                                                    ۱. ثبت نام شما به صورت اینترنتی بوده یا حضوری؟
                                                </span>
                                                <div className="flex gap-4">
                                                    <label className="flex items-center gap-2 cursor-pointer">
                                                        <input 
                                                            type="radio" 
                                                            name="regQ1" 
                                                            checked={regQ1Type === 'internet'} 
                                                            onChange={() => setRegQ1Type('internet')}
                                                            className="w-4 h-4 text-sky-600 focus:ring-sky-500"
                                                        />
                                                        <span className="font-semibold text-slate-700 dark:text-slate-300">اینترنتی (خودتان در منزل / کافی نت)</span>
                                                    </label>
                                                    <label className="flex items-center gap-2 cursor-pointer">
                                                        <input 
                                                            type="radio" 
                                                            name="regQ1" 
                                                            checked={regQ1Type === 'presence'} 
                                                            onChange={() => setRegQ1Type('presence')}
                                                            className="w-4 h-4 text-sky-600 focus:ring-sky-500"
                                                        />
                                                        <span className="font-semibold text-slate-700 dark:text-slate-300">حضوری</span>
                                                    </label>
                                                </div>
                                                <input
                                                    type="text"
                                                    value={regQ1Detail}
                                                    onChange={(e) => setRegQ1Detail(e.target.value)}
                                                    placeholder="مثلا: از طریق کافی‌نت ثبت‌نام شد / خودم در منزل فیلم آموزشی دیده بودم..."
                                                    className="w-full px-3 py-2 border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 dark:text-white rounded-lg focus:ring-1 focus:ring-sky-500 outline-none text-xs"
                                                />
                                            </div>

                                            {/* Q2 */}
                                            <div className="space-y-1.5">
                                                <label className="font-bold text-slate-700 dark:text-slate-300 block">
                                                    ۲. قبل از ثبت نام از چه طریقی با ما آشنا شدید؟
                                                </label>
                                                <input
                                                    type="text"
                                                    value={regQ2Channel}
                                                    onChange={(e) => setRegQ2Channel(e.target.value)}
                                                    placeholder="مثال: معرفی دوستان، اینستاگرام نمایندگی، تبلیغات محیطی..."
                                                    className="w-full px-3 py-2 border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 dark:text-white rounded-lg focus:ring-1 focus:ring-sky-500 outline-none text-xs"
                                                />
                                            </div>

                                            {/* Q3 */}
                                            <div className="space-y-2">
                                                <span className="font-bold text-slate-700 dark:text-slate-300 block">
                                                    ۳. قبل از ثبت نام از کارشناس های ما مشاوره گرفتید؟
                                                </span>
                                                <div className="flex gap-4">
                                                    <label className="flex items-center gap-2 cursor-pointer">
                                                        <input 
                                                            type="radio" 
                                                            name="regQ3" 
                                                            checked={regQ3Consultation === 'yes'} 
                                                            onChange={() => setRegQ3Consultation('yes')}
                                                            className="w-4 h-4 text-sky-600"
                                                        />
                                                        <span className="font-semibold text-slate-700 dark:text-slate-300">بله مشاوره گرفتم</span>
                                                    </label>
                                                    <label className="flex items-center gap-2 cursor-pointer">
                                                        <input 
                                                            type="radio" 
                                                            name="regQ3" 
                                                            checked={regQ3Consultation === 'no'} 
                                                            onChange={() => setRegQ3Consultation('no')}
                                                            className="w-4 h-4 text-sky-600"
                                                        />
                                                        <span className="font-semibold text-slate-700 dark:text-slate-300">خیر مستقیم ثبت نام کردم</span>
                                                    </label>
                                                </div>
                                            </div>

                                            {/* Q4 */}
                                            <div className="space-y-1.5">
                                                <label className="font-bold text-slate-700 dark:text-slate-300 block">
                                                    ۴. تکمیل مدارک شما توسط کدام کارشناس انجام شد؟
                                                </label>
                                                <input
                                                    type="text"
                                                    value={regQ4Staff}
                                                    onChange={(e) => setRegQ4Staff(e.target.value)}
                                                    placeholder="نام کارشناس پذیرش یا ثبت‌نام..."
                                                    className="w-full px-3 py-2 border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 dark:text-white rounded-lg focus:ring-1 focus:ring-sky-500 outline-none text-xs"
                                                />
                                            </div>

                                            {/* Q5 */}
                                            <div className="space-y-2">
                                                <span className="font-bold text-slate-700 dark:text-slate-300 block">
                                                    ۵. آیا از برخورد پرسنل و مراحل ثبت نام راضی بودید؟
                                                </span>
                                                <div className="flex gap-4">
                                                    <label className="flex items-center gap-2 cursor-pointer">
                                                        <input 
                                                            type="radio" 
                                                            name="regQ5" 
                                                            checked={regQ5Satisfaction === 'yes'} 
                                                            onChange={() => setRegQ5Satisfaction('yes')}
                                                            className="w-4 h-4 text-sky-600"
                                                        />
                                                        <span className="font-semibold text-slate-700 dark:text-slate-300">بله راضی بودم</span>
                                                    </label>
                                                    <label className="flex items-center gap-2 cursor-pointer">
                                                        <input 
                                                            type="radio" 
                                                            name="regQ5" 
                                                            checked={regQ5Satisfaction === 'no'} 
                                                            onChange={() => setRegQ5Satisfaction('no')}
                                                            className="w-4 h-4 text-sky-600"
                                                        />
                                                        <span className="font-semibold text-slate-700 dark:text-slate-300">خیر ناراضی بودم</span>
                                                    </label>
                                                </div>
                                            </div>

                                            {/* Extra comment */}
                                            <div className="space-y-1.5">
                                                <label className="font-bold text-slate-700 dark:text-slate-300 block">
                                                    توضیحات یا نظر تکمیلی مشتری:
                                                </label>
                                                <textarea
                                                    value={regComment}
                                                    onChange={(e) => setRegComment(e.target.value)}
                                                    placeholder="در صورت وجود نکته یا توضیحات تکمیلی مشتری اینجا بنویسید..."
                                                    className="w-full p-2.5 border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 dark:text-white rounded-lg focus:ring-1 focus:ring-sky-500 outline-none text-xs resize-none"
                                                    rows={2}
                                                />
                                            </div>
                                        </div>

                                        <div className="flex justify-end pt-3">
                                            <button
                                                type="button"
                                                onClick={handleSaveRegSurvey}
                                                disabled={isJournalSending}
                                                className="bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs py-2 px-5 rounded-xl transition-all shadow disabled:opacity-50"
                                            >
                                                {isJournalSending ? 'در حال ذخیره‌سازی...' : 'ثبت و ذخیره نظرسنجی خرید'}
                                            </button>
                                        </div>
                                    </div>
                                )}

                                {/* Survey B: Vehicle Delivery Form (0-10 Scale + Dynamic Questions) */}
                                {surveySubTab === 'DELIVERY' && (
                                    <div className="bg-white dark:bg-slate-900 p-5 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-sm space-y-4">
                                        <div className="flex items-center justify-between gap-2 pb-2 border-b border-slate-100 dark:border-slate-800">
                                            <div className="flex items-center gap-2">
                                                <Compass className="w-5 h-5 text-emerald-500" />
                                                <h4 className="text-xs font-extrabold text-slate-800 dark:text-white">
                                                    {deliveryTemplateConfig?.title || 'فرم نظرسنجی تحویل خودرو (مقیاس ۰ تا ۱۰)'}
                                                </h4>
                                            </div>
                                            <button type="button" onClick={() => setIsQuestionnaireSettingsOpen(true)} className="text-[11px] font-bold text-indigo-600 hover:underline">
                                                ویرایش سوالات
                                            </button>
                                        </div>

                                        <div className="space-y-4 text-xs">
                                            <div className="bg-emerald-50 dark:bg-emerald-950/20 text-emerald-800 dark:text-emerald-400 p-3 rounded-xl border border-emerald-150 flex items-start gap-2">
                                                <Info className="w-4 h-4 text-emerald-500 mt-0.5 flex-shrink-0" />
                                                <span>لطفا برای هر یک از شاخص‌های زیر امتیاز مشتری را در مقیاس ۰ (کاملاً ناراضی) تا ۱۰ (کاملاً راضی) انتخاب کنید.</span>
                                            </div>

                                            {[
                                                { metricKey: 'q1Speed', val: delQ1, setter: setDelQ1, fallback: '۱. رضایت از سرعت خدمات نمایندگی' },
                                                { metricKey: 'q2Process', val: delQ2, setter: setDelQ2, fallback: '۲. رضایت از فرایند تحویل خودرو (مدارک، زمان، توضیحات هنگام تحویل)' },
                                                { metricKey: 'q3Staff', val: delQ3, setter: setDelQ3, fallback: '۳. رضایت از برخورد و پاسخگویی پرسنل نمایندگی' },
                                                { metricKey: 'q4Quality', val: delQ4, setter: setDelQ4, fallback: '۴. رضایت از سلامت و کیفیت خودرو تحویل‌شده' },
                                                { metricKey: 'q5Info', val: delQ5, setter: setDelQ5, fallback: '۵. رضایت از اطلاع‌رسانی نمایندگی (تماس‌ها، پیامک‌ها و توضیحات)' },
                                                { metricKey: 'q6Facilities', val: delQ6, setter: setDelQ6, fallback: '۶. رضایت از امکانات رفاهی نمایندگی (اتاق انتظار، نوشیدنی، پارکینگ)' },
                                            ].map((dim, idx) => {
                                                const cfg = deliveryTemplateConfig?.questions.find((q) => q.metricKey === dim.metricKey);
                                                if (cfg && !cfg.enabled) return null;
                                                return (
                                                    <div key={dim.metricKey} className={`space-y-1.5 ${idx > 0 ? 'border-t border-slate-100 dark:border-slate-800/60 pt-3' : ''}`}>
                                                        <span className="font-bold text-slate-700 dark:text-slate-300 block">
                                                            {cfg?.text || dim.fallback} (از ۰ تا ۱۰):
                                                        </span>
                                                        <RatingSelector value={dim.val} onChange={dim.setter} />
                                                    </div>
                                                );
                                            })}

                                            {(deliveryTemplateConfig?.questions || []).filter((q) => q.enabled && !q.metricKey).map((eq) => (
                                                <div key={eq.id} className="space-y-1.5 border-t border-slate-100 dark:border-slate-800/60 pt-3">
                                                    <span className="font-bold text-slate-700 dark:text-slate-300 block">{eq.text}</span>
                                                    {eq.type === 'scale_0_10' ? (
                                                        <RatingSelector
                                                            value={typeof extraDelAnswers[eq.id] === 'number' ? (extraDelAnswers[eq.id] as number) : null}
                                                            onChange={(v) => setExtraDelAnswers((prev) => ({ ...prev, [eq.id]: v }))}
                                                        />
                                                    ) : (
                                                        <input
                                                            value={String(extraDelAnswers[eq.id] ?? '')}
                                                            onChange={(e) => setExtraDelAnswers((prev) => ({ ...prev, [eq.id]: e.target.value }))}
                                                            className="w-full px-3 py-2 border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 dark:text-white rounded-lg text-xs"
                                                        />
                                                    )}
                                                </div>
                                            ))}

                                            {/* Extra comment */}
                                            <div className="space-y-1.5 border-t border-slate-100 dark:border-slate-800/60 pt-3">
                                                <label className="font-bold text-slate-700 dark:text-slate-300 block">
                                                    توضیحات یا نظر تکمیلی تحویل خودرو:
                                                </label>
                                                <textarea
                                                    value={delComment}
                                                    onChange={(e) => setDelComment(e.target.value)}
                                                    placeholder="در صورت وجود انتقاد، پیشنهاد یا تشکر خاص مشتری بنویسید..."
                                                    className="w-full p-2.5 border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 dark:text-white rounded-lg focus:ring-1 focus:ring-sky-500 outline-none text-xs resize-none"
                                                    rows={2}
                                                />
                                            </div>
                                        </div>

                                        <div className="flex justify-end pt-3">
                                            <button
                                                type="button"
                                                onClick={handleSaveDeliverySurvey}
                                                disabled={isJournalSending}
                                                className="bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs py-2 px-5 rounded-xl transition-all shadow disabled:opacity-50"
                                            >
                                                {isJournalSending ? 'در حال ذخیره‌سازی...' : 'ثبت و ذخیره نظرسنجی تحویل'}
                                            </button>
                                        </div>
                                    </div>
                                )}

                                {/* Survey D: Custom Configurable Surveys */}
                                {surveySubTab === 'CUSTOM' && (
                                    <div className="bg-white dark:bg-slate-900 p-5 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-sm space-y-4">
                                        {customSurveyTemplates.length === 0 ? (
                                            <div className="text-center py-6 space-y-3">
                                                <p className="text-xs font-bold text-slate-600 dark:text-slate-300">
                                                    هنوز پرسشنامه سفارشی تعریف نشده است.
                                                </p>
                                                <button
                                                    type="button"
                                                    onClick={() => setIsQuestionnaireSettingsOpen(true)}
                                                    className="px-4 py-2 rounded-xl text-xs font-black bg-indigo-600 text-white"
                                                >
                                                    ساخت پرسشنامه جدید (مقیاس ۰ تا ۱۰)
                                                </button>
                                            </div>
                                        ) : (() => {
                                            const activeTpl = customSurveyTemplates.find((t) => t.id === selectedCustomTemplateId) || customSurveyTemplates[0];
                                            return (
                                                <>
                                                    <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-slate-100 dark:border-slate-800">
                                                        <select
                                                            value={activeTpl.id}
                                                            onChange={(e) => {
                                                                setSelectedCustomTemplateId(e.target.value);
                                                                setCustomAnswers({});
                                                            }}
                                                            className="px-3 py-1.5 rounded-xl text-xs font-black border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 dark:text-white"
                                                        >
                                                            {customSurveyTemplates.map((t) => (
                                                                <option key={t.id} value={t.id}>{t.title}</option>
                                                            ))}
                                                        </select>
                                                        <button type="button" onClick={() => setIsQuestionnaireSettingsOpen(true)} className="text-[11px] font-bold text-indigo-600 hover:underline">
                                                            تنظیمات پرسشنامه
                                                        </button>
                                                    </div>
                                                    <div className="space-y-4 text-xs">
                                                        {activeTpl.questions.filter((q) => q.enabled).map((q) => (
                                                            <div key={q.id} className="space-y-1.5">
                                                                <span className="font-bold text-slate-700 dark:text-slate-300 block">
                                                                    {q.text} {q.required && <span className="text-rose-500">*</span>}
                                                                </span>
                                                                {q.type === 'scale_0_10' && (
                                                                    <RatingSelector
                                                                        value={typeof customAnswers[q.id] === 'number' ? (customAnswers[q.id] as number) : null}
                                                                        onChange={(v) => setCustomAnswers((prev) => ({ ...prev, [q.id]: v }))}
                                                                    />
                                                                )}
                                                                {(q.type === 'yes_no' || q.type === 'single_choice') && (
                                                                    <div className="flex flex-wrap gap-2">
                                                                        {(q.options && q.options.length > 0 ? q.options : ['بله', 'خیر']).map((opt) => (
                                                                            <button
                                                                                key={opt}
                                                                                type="button"
                                                                                onClick={() => setCustomAnswers((prev) => ({ ...prev, [q.id]: opt }))}
                                                                                className={`px-3 py-1.5 rounded-xl border text-xs font-bold ${
                                                                                    customAnswers[q.id] === opt
                                                                                        ? 'bg-violet-600 text-white border-violet-600'
                                                                                        : 'bg-slate-50 dark:bg-slate-800 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700'
                                                                                }`}
                                                                            >
                                                                                {opt}
                                                                            </button>
                                                                        ))}
                                                                    </div>
                                                                )}
                                                                {q.type === 'text' && (
                                                                    <input
                                                                        value={String(customAnswers[q.id] ?? '')}
                                                                        onChange={(e) => setCustomAnswers((prev) => ({ ...prev, [q.id]: e.target.value }))}
                                                                        className="w-full px-3 py-2 border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 dark:text-white rounded-lg text-xs"
                                                                    />
                                                                )}
                                                            </div>
                                                        ))}
                                                        <textarea
                                                            value={customComment}
                                                            onChange={(e) => setCustomComment(e.target.value)}
                                                            placeholder="توضیحات تکمیلی..."
                                                            rows={2}
                                                            className="w-full p-2.5 border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 dark:text-white rounded-lg text-xs"
                                                        />
                                                    </div>
                                                    <div className="flex justify-end">
                                                        <button
                                                            type="button"
                                                            onClick={handleSaveCustomSurvey}
                                                            disabled={isJournalSending}
                                                            className="bg-violet-600 hover:bg-violet-700 text-white font-bold text-xs py-2 px-5 rounded-xl transition-all shadow disabled:opacity-50"
                                                        >
                                                            {isJournalSending ? 'در حال ذخیره‌سازی...' : 'ثبت پرسشنامه'}
                                                        </button>
                                                    </div>
                                                </>
                                            );
                                        })()}
                                    </div>
                                )}

                                {/* Survey History Logs */}
                                <div className="space-y-2 pt-2">
                                    <div className="flex justify-between items-center px-1">
                                        <h4 className="text-xs font-bold text-slate-500 dark:text-slate-400">سوابق نظرسنجی‌های ثبت‌شده برای این مشتری:</h4>
                                        <span className="text-[10px] text-slate-400 font-mono">
                                            {(historicalRegSurveys.length + historicalDelSurveys.length + historicalCustomSurveys.length).toLocaleString('fa-IR')} مورد
                                        </span>
                                    </div>
                                    
                                    {historicalRegSurveys.length === 0 && historicalDelSurveys.length === 0 && historicalCustomSurveys.length === 0 ? (
                                        <div className="text-center text-slate-400 py-6 text-xs bg-white dark:bg-slate-900 border border-slate-150 dark:border-slate-850 rounded-2xl">
                                            هیچ سابقه نظرسنجی هنوز برای این مشتری ثبت نشده است. با تکمیل فرم بالا اولین نظرسنجی را ثبت کنید.
                                        </div>
                                    ) : (
                                        <div className="space-y-3">
                                            {[...historicalRegSurveys, ...historicalDelSurveys, ...historicalCustomSurveys].map((s) => {
                                                const isDel = s.content.includes('🚗 نظرسنجی تحویل خودرو');
                                                const isCustom = s.content.includes('📋 گزارش نظرسنجی');
                                                const parsed = isDel ? parseDeliverySurvey(s) : null;

                                                return (
                                                    <div key={s.id} className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4 rounded-xl flex flex-col gap-2.5 shadow-2xs">
                                                        <div className="flex justify-between items-center text-[10px] text-slate-400 border-b border-slate-50 dark:border-slate-800/50 pb-2">
                                                            <div className="flex items-center gap-2">
                                                                <span className="font-bold text-slate-700 dark:text-slate-200">{s.author}</span>
                                                                <span className={`px-2 py-0.5 rounded-full font-bold text-[9px] ${
                                                                    isDel 
                                                                        ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300' 
                                                                        : isCustom
                                                                        ? 'bg-violet-100 text-violet-700 dark:bg-violet-950 dark:text-violet-300'
                                                                        : 'bg-sky-100 text-sky-700 dark:bg-sky-950 dark:text-sky-300'
                                                                }`}>
                                                                    {isDel ? 'نظرسنجی تحویل' : isCustom ? 'پرسشنامه سفارشی' : 'نظرسنجی خرید'}
                                                                </span>
                                                            </div>
                                                            <div className="flex items-center gap-2">
                                                                {parsed && parsed.hasNumericScores && (
                                                                    <span className="font-bold font-mono text-emerald-600 dark:text-emerald-400 bg-emerald-50 dark:bg-emerald-950/60 px-2 py-0.5 rounded-md border border-emerald-200 dark:border-emerald-800 text-[10px]">
                                                                        CSI: {parsed.averageScore}/۱۰ ({parsed.csiPercentage}٪)
                                                                    </span>
                                                                )}
                                                                <span className="font-mono">{s.createdAt}</span>
                                                            </div>
                                                        </div>

                                                        {parsed && (
                                                            <div className="grid grid-cols-2 sm:grid-cols-3 gap-1.5 pt-1">
                                                                {[
                                                                    { label: '۱. سرعت:', val: parsed.rawScores[0] },
                                                                    { label: '۲. فرایند تحویل:', val: parsed.rawScores[1] },
                                                                    { label: '۳. پرسنل:', val: parsed.rawScores[2] },
                                                                    { label: '۴. کیفیت خودرو:', val: parsed.rawScores[3] },
                                                                    { label: '۵. اطلاع‌رسانی:', val: parsed.rawScores[4] },
                                                                    { label: '۶. امکانات:', val: parsed.rawScores[5] },
                                                                ].map((d) => (
                                                                    <div key={d.label} className="p-2 bg-slate-50 dark:bg-slate-800/60 rounded-lg text-[11px] flex justify-between items-center border border-slate-100 dark:border-slate-800">
                                                                        <span className="text-slate-600 dark:text-slate-400">{d.label}</span>
                                                                        <span className="font-black font-mono text-slate-800 dark:text-white">
                                                                            {d.val !== null ? `${d.val}/۱۰` : '-'}
                                                                        </span>
                                                                    </div>
                                                                ))}
                                                            </div>
                                                        )}

                                                        <p className="text-xs text-slate-800 dark:text-slate-200 whitespace-pre-wrap leading-relaxed pt-1">
                                                            {s.content}
                                                        </p>
                                                    </div>
                                                );
                                            })}
                                        </div>
                                    )}
                                </div>
                            </div>
                        )}

                        {activeTab === 'REQUESTS_COMPLAINTS' && targetUser && (
                            <CustomerRequestsTab
                                user={targetUser}
                                staffUsers={effectiveStaffUsers}
                                currentUser={currentUser}
                                onJournalLogged={() => {
                                    fetchJournals();
                                    window.dispatchEvent(new Event('crm_customer_journals_updated'));
                                }}
                                onToast={(msg, t) => {
                                    setToastType(t === 'error' ? 'error' : 'success');
                                    setToastMessage(msg);
                                }}
                            />
                        )}

                        {activeTab === 'DOCUMENTS' && targetUser && (
                            <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-4 shadow-sm">
                                <DocumentUploadsPanel
                                    scopeType="LEAD"
                                    scopeId={String(targetUser.id || targetUser.Number)}
                                    nationalCode={(targetUser as any).NationalCode || (targetUser as any).nationalCode || undefined}
                                    customerName={targetUser.FullName}
                                    phone={targetUser.Number}
                                    compact
                                />
                            </div>
                        )}
                    </main>
                </div>
            </div>

            {/* The separate SendMessageModal form as requested */}
            {isSendMessageOpen && (
                <SendMessageModal
                    isOpen={isSendMessageOpen}
                    onClose={() => setIsSendMessageOpen(false)}
                    lead={targetUser}
                    cars={cars}
                    conditions={conditions}
                    onSendMessage={onSendMessage}
                />
            )}

            {isQuestionnaireSettingsOpen && (
                <QuestionnaireSettingsModal
                    isOpen={isQuestionnaireSettingsOpen}
                    onClose={() => setIsQuestionnaireSettingsOpen(false)}
                    onSaved={() => setSurveyTemplates(getSurveyTemplates())}
                />
            )}

            {validationError && (
                <Toast 
                    message={validationError} 
                    type="error" 
                    onClose={() => setValidationError(null)} 
                />
            )}

            {toastMessage && (
                <Toast 
                    message={toastMessage} 
                    type={toastType} 
                    onClose={() => setToastMessage(null)} 
                />
            )}
        </>
    );
};

export default LeadDetailHistoryModal;
