import {
    AdCampaign,
    AdChannel,
    AdPlatform,
    AnnualSalesPlan,
    CarOrder,
    LeadStatus,
    OrderStatus,
    SalesTarget,
    User,
} from '../types';
import { normalizePhone10 } from './customerCallAnalytics';

const normalizeText = (val?: string | null): string =>
    (val || '')
        .toString()
        .trim()
        .toLowerCase()
        .replace(/ي/g, 'ی')
        .replace(/ك/g, 'ک')
        .replace(/\u200c/g, ' ')
        .replace(/\s+/g, ' ');

const PLATFORM_CHANNEL_HINTS: Record<AdPlatform, string[]> = {
    INSTAGRAM: ['اینستاگرام', 'instagram', 'اینستا', 'پیج', 'ریلز', 'استوری'],
    GOOGLE: ['گوگل', 'google', 'وب‌سایت', 'سایت'],
    SMS: ['پیامک', 'sms', 'اس‌ام‌اس'],
    WEBSITE: ['وب‌سایت', 'وبسایت', 'سایت', 'website'],
    BILLBOARD: ['بیلبورد', 'محیطی', 'بنر'],
    OTHER: [],
};

export interface ChannelMatchResult {
    channelId: string;
    channelName: string;
    matchedKeyword?: string;
    matchedCampaignTitle?: string;
    isMatched: boolean;
}

export const resolveLeadChannel = (
    reference: string | null | undefined,
    channels: AdChannel[],
    campaigns: AdCampaign[] = []
): ChannelMatchResult => {
    const normRef = normalizeText(reference);
    if (!normRef) {
        return {
            channelId: 'unattributed',
            channelName: 'ثبت‌نشده (بدون منبع)',
            isMatched: false,
        };
    }

    // 1. Direct match against configured AdChannels and their sourceKeywords
    for (const ch of channels) {
        if (!ch.isActive) continue;
        const chNameNorm = normalizeText(ch.name);
        if (chNameNorm && (normRef === chNameNorm || normRef.includes(chNameNorm) || chNameNorm.includes(normRef))) {
            return {
                channelId: ch.id,
                channelName: ch.name,
                matchedKeyword: ch.name,
                isMatched: true,
            };
        }
        for (const kw of ch.sourceKeywords || []) {
            const kwNorm = normalizeText(kw);
            if (kwNorm && normRef.includes(kwNorm)) {
                return {
                    channelId: ch.id,
                    channelName: ch.name,
                    matchedKeyword: kw,
                    isMatched: true,
                };
            }
        }
    }

    // 2. Match against inactive channels too (historical attribution)
    for (const ch of channels) {
        const chNameNorm = normalizeText(ch.name);
        if (chNameNorm && normRef.includes(chNameNorm)) {
            return {
                channelId: ch.id,
                channelName: ch.name,
                matchedKeyword: ch.name,
                isMatched: true,
            };
        }
        for (const kw of ch.sourceKeywords || []) {
            const kwNorm = normalizeText(kw);
            if (kwNorm && normRef.includes(kwNorm)) {
                return {
                    channelId: ch.id,
                    channelName: ch.name,
                    matchedKeyword: kw,
                    isMatched: true,
                };
            }
        }
    }

    // 3. Match against AdCampaign title -> map to corresponding AdChannel by platform
    for (const camp of campaigns) {
        const titleNorm = normalizeText(camp.title);
        if (titleNorm && (normRef.includes(titleNorm) || titleNorm.includes(normRef))) {
            const hints = PLATFORM_CHANNEL_HINTS[camp.platform] || [];
            const linkedChannel = channels.find((ch) => {
                const nameN = normalizeText(ch.name);
                return hints.some((h) => nameN.includes(h) || (ch.sourceKeywords || []).some((k) => normalizeText(k).includes(h)));
            });
            if (linkedChannel) {
                return {
                    channelId: linkedChannel.id,
                    channelName: linkedChannel.name,
                    matchedCampaignTitle: camp.title,
                    isMatched: true,
                };
            }
            return {
                channelId: `campaign_${camp.id}`,
                channelName: camp.title,
                matchedCampaignTitle: camp.title,
                isMatched: true,
            };
        }
    }

    // 4. Fallback: preserve explicit reference text as an unmapped custom source
    return {
        channelId: `raw_${normRef}`,
        channelName: (reference || '').trim(),
        isMatched: false,
    };
};

export interface ChannelSalesRow {
    channelId: string;
    channelName: string;
    isConfiguredChannel: boolean;
    totalLeads: number;
    contactedOrActiveLeads: number;
    wonLeads: number;
    matchedOrdersCount: number;
    completedOrdersCount: number;
    effectiveSalesUnits: number; // Orders if available, otherwise WON leads
    totalRevenue: number;
    completedRevenue: number;
    conversionRatePercent: number;
    campaignBudget: number;
    campaignSpent: number;
    costPerLead: number | null;
    costPerSale: number | null;
    leadSharePercent: number;
    revenueSharePercent: number;
}

export interface UnmappedReferenceSummary {
    rawReference: string;
    leadsCount: number;
    wonCount: number;
    ordersCount: number;
}

export interface ChannelAttributionReport {
    totalLeads: number;
    attributedLeads: number;
    unattributedLeads: number;
    totalEffectiveSales: number;
    totalOrdersCount: number;
    totalRevenue: number;
    rows: ChannelSalesRow[];
    unmappedReferences: UnmappedReferenceSummary[];
    unattributedUsers: User[];
}

export const getOrderValue = (order: CarOrder): number => {
    const val = Number(order.finalPrice || order.sellingPrice || order.proposedPrice || 0);
    return Number.isFinite(val) && val > 0 ? val : 0;
};

export const isEffectiveSaleOrder = (order: CarOrder): boolean =>
    order.status !== OrderStatus.REJECTED && order.status !== OrderStatus.DRAFT;

export const analyzeChannelSalesAttribution = (
    users: User[],
    orders: CarOrder[],
    campaigns: AdCampaign[],
    channels: AdChannel[]
): ChannelAttributionReport => {
    const userByPhone10 = new Map<string, User>();
    const userByNameNorm = new Map<string, User>();

    users.forEach((u) => {
        const p10 = normalizePhone10(u.Number);
        if (p10 && !userByPhone10.has(p10)) {
            userByPhone10.set(p10, u);
        }
        const n = normalizeText(u.FullName);
        if (n && !userByNameNorm.has(n)) {
            userByNameNorm.set(n, u);
        }
    });

    const ordersByUserId = new Map<number, CarOrder[]>();
    const unmatchedOrders: CarOrder[] = [];

    orders.forEach((order) => {
        if (!isEffectiveSaleOrder(order)) return;
        const p10 = normalizePhone10(order.buyerPhone);
        let matchedUser = p10 ? userByPhone10.get(p10) : undefined;
        if (!matchedUser) {
            const nameNorm = normalizeText(order.buyerName);
            if (nameNorm) matchedUser = userByNameNorm.get(nameNorm);
        }
        if (matchedUser && matchedUser.id) {
            const arr = ordersByUserId.get(matchedUser.id) || [];
            arr.push(order);
            ordersByUserId.set(matchedUser.id, arr);
        } else {
            unmatchedOrders.push(order);
        }
    });

    interface Acc {
        channelId: string;
        channelName: string;
        isConfiguredChannel: boolean;
        totalLeads: number;
        contactedOrActiveLeads: number;
        wonLeads: number;
        matchedOrdersCount: number;
        completedOrdersCount: number;
        totalRevenue: number;
        completedRevenue: number;
        campaignBudget: number;
        campaignSpent: number;
        explicitUserIdsWithSales: Set<number>;
    }

    const accMap = new Map<string, Acc>();
    const ensureAcc = (channelId: string, channelName: string, isConfiguredChannel: boolean): Acc => {
        const existing = accMap.get(channelId);
        if (existing) return existing;
        const fresh: Acc = {
            channelId,
            channelName,
            isConfiguredChannel,
            totalLeads: 0,
            contactedOrActiveLeads: 0,
            wonLeads: 0,
            matchedOrdersCount: 0,
            completedOrdersCount: 0,
            totalRevenue: 0,
            completedRevenue: 0,
            campaignBudget: 0,
            campaignSpent: 0,
            explicitUserIdsWithSales: new Set<number>(),
        };
        accMap.set(channelId, fresh);
        return fresh;
    };

    // Seed configured channels so 0-lead channels are visible too
    channels.forEach((ch) => {
        const acc = ensureAcc(ch.id, ch.name, true);
        acc.campaignBudget += Number(ch.monthlyBudget || 0);
    });

    // Link AdCampaign spend & budget to matching AdChannel
    campaigns.forEach((camp) => {
        const hints = PLATFORM_CHANNEL_HINTS[camp.platform] || [];
        const matchedChannel = channels.find((ch) => {
            const chN = normalizeText(ch.name);
            return hints.some((h) => chN.includes(h) || (ch.sourceKeywords || []).some((k) => normalizeText(k).includes(h)));
        });
        if (matchedChannel) {
            const acc = ensureAcc(matchedChannel.id, matchedChannel.name, true);
            acc.campaignSpent += Number(camp.spent || 0);
            if (!matchedChannel.monthlyBudget && camp.budget) {
                acc.campaignBudget += Number(camp.budget || 0);
            }
        }
    });

    const unmappedMap = new Map<string, UnmappedReferenceSummary>();
    const unattributedUsers: User[] = [];
    let attributedLeads = 0;

    users.forEach((u) => {
        const match = resolveLeadChannel(u.reference, channels, campaigns);
        const isConfigured = channels.some((c) => c.id === match.channelId);
        const acc = ensureAcc(match.channelId, match.channelName, isConfigured);

        acc.totalLeads += 1;
        if (u.leadStatus && u.leadStatus !== LeadStatus.NEW) {
            acc.contactedOrActiveLeads += 1;
        }

        const isWon = u.leadStatus === LeadStatus.WON;
        if (isWon) {
            acc.wonLeads += 1;
        }

        const userOrders = ordersByUserId.get(u.id) || [];
        userOrders.forEach((ord) => {
            const val = getOrderValue(ord);
            acc.matchedOrdersCount += 1;
            acc.totalRevenue += val;
            if (ord.status === OrderStatus.COMPLETED) {
                acc.completedOrdersCount += 1;
                acc.completedRevenue += val;
            }
        });

        if (isWon || userOrders.length > 0) {
            acc.explicitUserIdsWithSales.add(u.id);
        }

        const rawRef = (u.reference || '').trim();
        if (!rawRef) {
            unattributedUsers.push(u);
        } else if (match.isMatched) {
            attributedLeads += 1;
        } else {
            unattributedUsers.push(u);
            const cur = unmappedMap.get(rawRef) || {
                rawReference: rawRef,
                leadsCount: 0,
                wonCount: 0,
                ordersCount: 0,
            };
            cur.leadsCount += 1;
            if (isWon) cur.wonCount += 1;
            cur.ordersCount += userOrders.length;
            unmappedMap.set(rawRef, cur);
        }
    });

    // Include unmatched orders (orders whose buyer isn't in CRM leads list) under 'unmatched_orders' if any
    if (unmatchedOrders.length > 0) {
        const acc = ensureAcc('unattributed_orders_only', 'سفارش بدون پرونده سرنخ در CRM', false);
        unmatchedOrders.forEach((ord) => {
            const val = getOrderValue(ord);
            acc.matchedOrdersCount += 1;
            acc.totalRevenue += val;
            if (ord.status === OrderStatus.COMPLETED) {
                acc.completedOrdersCount += 1;
                acc.completedRevenue += val;
            }
        });
    }

    const totalLeads = users.length;
    let totalEffectiveSales = 0;
    let totalOrdersCount = 0;
    let totalRevenue = 0;

    const rawRows: ChannelSalesRow[] = Array.from(accMap.values())
        .filter((a) => a.totalLeads > 0 || a.matchedOrdersCount > 0 || a.isConfiguredChannel)
        .map((a) => {
            const effectiveSalesUnits = Math.max(a.matchedOrdersCount, a.wonLeads);
            totalEffectiveSales += effectiveSalesUnits;
            totalOrdersCount += a.matchedOrdersCount;
            totalRevenue += a.totalRevenue;

            const conversionBase = a.totalLeads > 0 ? a.totalLeads : 0;
            const convertedCount = Math.max(a.explicitUserIdsWithSales.size, a.matchedOrdersCount);
            const conversionRatePercent =
                conversionBase > 0 ? Math.min(100, Number(((convertedCount / conversionBase) * 100).toFixed(1))) : 0;

            const effectiveCost = a.campaignSpent > 0 ? a.campaignSpent : a.campaignBudget;
            const costPerLead = effectiveCost > 0 && a.totalLeads > 0 ? Math.round(effectiveCost / a.totalLeads) : null;
            const costPerSale = effectiveCost > 0 && effectiveSalesUnits > 0 ? Math.round(effectiveCost / effectiveSalesUnits) : null;

            return {
                channelId: a.channelId,
                channelName: a.channelName,
                isConfiguredChannel: a.isConfiguredChannel,
                totalLeads: a.totalLeads,
                contactedOrActiveLeads: a.contactedOrActiveLeads,
                wonLeads: a.wonLeads,
                matchedOrdersCount: a.matchedOrdersCount,
                completedOrdersCount: a.completedOrdersCount,
                effectiveSalesUnits,
                totalRevenue: a.totalRevenue,
                completedRevenue: a.completedRevenue,
                conversionRatePercent,
                campaignBudget: a.campaignBudget,
                campaignSpent: a.campaignSpent,
                costPerLead,
                costPerSale,
                leadSharePercent: 0,
                revenueSharePercent: 0,
            };
        });

    const rows = rawRows
        .map((r) => ({
            ...r,
            leadSharePercent: totalLeads > 0 ? Number(((r.totalLeads / totalLeads) * 100).toFixed(1)) : 0,
            revenueSharePercent: totalRevenue > 0 ? Number(((r.totalRevenue / totalRevenue) * 100).toFixed(1)) : 0,
        }))
        .sort((a, b) => b.totalRevenue - a.totalRevenue || b.effectiveSalesUnits - a.effectiveSalesUnits || b.totalLeads - a.totalLeads);

    const unmappedReferences = Array.from(unmappedMap.values()).sort((a, b) => b.leadsCount - a.leadsCount);

    return {
        totalLeads,
        attributedLeads,
        unattributedLeads: Math.max(0, totalLeads - attributedLeads),
        totalEffectiveSales,
        totalOrdersCount,
        totalRevenue,
        rows,
        unmappedReferences,
        unattributedUsers,
    };
};

export interface SalesTargetProgress {
    target: SalesTarget;
    actualUnits: number;
    actualRevenue: number;
    unitsProgressPercent: number;
    revenueProgressPercent: number;
}

export interface AnnualPlanProgress {
    plan: AnnualSalesPlan;
    actualUnits: number;
    actualRevenue: number;
    unitsProgressPercent: number;
    revenueProgressPercent: number;
}

export const computeSalesTargetProgress = (
    plans: AnnualSalesPlan[],
    targets: SalesTarget[],
    users: User[],
    orders: CarOrder[],
    channels: AdChannel[],
    campaigns: AdCampaign[]
): {
    planProgressList: AnnualPlanProgress[];
    targetProgressList: SalesTargetProgress[];
} => {
    const validOrders = orders.filter(isEffectiveSaleOrder);

    // Map orders to user channel if possible
    const userByPhone10 = new Map<string, User>();
    const userByNameNorm = new Map<string, User>();
    users.forEach((u) => {
        const p10 = normalizePhone10(u.Number);
        if (p10 && !userByPhone10.has(p10)) userByPhone10.set(p10, u);
        const n = normalizeText(u.FullName);
        if (n && !userByNameNorm.has(n)) userByNameNorm.set(n, u);
    });

    const orderMeta = validOrders.map((o) => {
        const p10 = normalizePhone10(o.buyerPhone);
        const u = (p10 ? userByPhone10.get(p10) : undefined) || userByNameNorm.get(normalizeText(o.buyerName));
        const ch = u ? resolveLeadChannel(u.reference, channels, campaigns) : null;
        return {
            order: o,
            carNorm: normalizeText(o.carName),
            channelNorm: normalizeText(ch?.channelName),
            value: getOrderValue(o),
        };
    });

    const wonUsers = users.filter((u) => u.leadStatus === LeadStatus.WON);
    const totalActualUnits = Math.max(validOrders.length, wonUsers.length);
    const totalActualRevenue = orderMeta.reduce((sum, item) => sum + item.value, 0);

    const planProgressList: AnnualPlanProgress[] = plans.map((plan) => ({
        plan,
        actualUnits: totalActualUnits,
        actualRevenue: totalActualRevenue,
        unitsProgressPercent:
            plan.totalUnitsTarget > 0 ? Math.min(999, Math.round((totalActualUnits / plan.totalUnitsTarget) * 100)) : 0,
        revenueProgressPercent:
            plan.totalRevenueTarget > 0 ? Math.min(999, Math.round((totalActualRevenue / plan.totalRevenueTarget) * 100)) : 0,
    }));

    const targetProgressList: SalesTargetProgress[] = targets.map((target) => {
        const modelFilter = normalizeText(target.carModel);
        const channelFilter = normalizeText(target.channelName);
        const hasModel = Boolean(modelFilter && modelFilter !== 'all' && modelFilter !== 'همه');
        const hasChannel = Boolean(channelFilter && channelFilter !== 'all' && channelFilter !== 'همه');

        const matchingOrders = orderMeta.filter((m) => {
            if (hasModel && !m.carNorm.includes(modelFilter) && !modelFilter.includes(m.carNorm)) return false;
            if (hasChannel && !m.channelNorm.includes(channelFilter) && !channelFilter.includes(m.channelNorm)) return false;
            return true;
        });

        const matchingWonLeads = wonUsers.filter((u) => {
            if (hasModel) {
                const uCar = normalizeText(u.CarModel);
                if (!uCar.includes(modelFilter) && !modelFilter.includes(uCar)) return false;
            }
            if (hasChannel) {
                const ch = resolveLeadChannel(u.reference, channels, campaigns);
                const chN = normalizeText(ch.channelName);
                if (!chN.includes(channelFilter) && !channelFilter.includes(chN)) return false;
            }
            return true;
        });

        const actualUnits = Math.max(matchingOrders.length, matchingWonLeads.length);
        const actualRevenue = matchingOrders.reduce((s, item) => s + item.value, 0);

        return {
            target,
            actualUnits,
            actualRevenue,
            unitsProgressPercent:
                target.targetUnits > 0 ? Math.min(999, Math.round((actualUnits / target.targetUnits) * 100)) : 0,
            revenueProgressPercent:
                target.targetRevenue > 0 ? Math.min(999, Math.round((actualRevenue / target.targetRevenue) * 100)) : 0,
        };
    });

    return { planProgressList, targetProgressList };
};
