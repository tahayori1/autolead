import {
    BAMA_CAR_REVIEWS,
    type BamaCarReviewRecord,
    type BamaVehicleCategory,
} from './bamaReviewsCatalog';
import {
    findBamaReviewForCar,
    getAllBamaCarReviews,
    getBrandGroupPersianLabel,
    mapImagesToCarSlots,
} from '../utils/bamaReviews';
import type { Car } from '../types';

export interface MultiBrandResourceLink {
    label: string;
    url: string;
}

export interface MultiBrandVideoLink {
    title: string;
    url: string;
}

export interface MultiBrandCarProduct {
    slug: string;
    brand: 'SAIPA' | 'IKCO' | 'BAHMAN' | 'BAMA';
    brandLabelFa: string;
    category: BamaVehicleCategory;
    name: string;
    persianName: string;
    yearRange: string;
    aliases: string[];
    productPageUrl: string;
    priceUrl: string;
    technical_specs: string;
    comfort_features: string;
    main_image_url: string;
    front_image_url: string;
    side_image_url: string;
    rear_image_url: string;
    dashboard_image_url: string;
    interior_image_1_url: string;
    interior_image_2_url: string;
    imagesCount: number;
    rating: number;
    userReviewsCount: number;
    commentsTotalCount: number;
    catalogLinks: MultiBrandResourceLink[];
    manualLinks: MultiBrandResourceLink[];
    view360Url: string;
    videoLinks: MultiBrandVideoLink[];
}

const getOfficialBrandPortalUrl = (record: BamaCarReviewRecord): string => {
    if (record.brandGroup === 'SAIPA') {
        return record.category === 'imported'
            ? 'https://www.saipacorp.com/fa/products/imported'
            : 'https://www.saipacorp.com/fa/products/producing';
    }
    if (record.brandGroup === 'IKCO') {
        return 'https://www.ikco.ir/fa/ProductList.aspx';
    }
    if (record.brandGroup === 'BAHMAN') {
        return 'https://bahman.ir/product';
    }
    return record.reviewUrl;
};

export const toMultiBrandProduct = (record: BamaCarReviewRecord): MultiBrandCarProduct => {
    const slots = mapImagesToCarSlots(record.images);
    const brand = record.brandGroup as 'SAIPA' | 'IKCO' | 'BAHMAN' | 'BAMA';
    const portalUrl = getOfficialBrandPortalUrl(record);

    const catalogLinks: MultiBrandResourceLink[] = [
        { label: `مشخصات و بررسی ${record.fullName} در باما`, url: record.reviewUrl },
    ];
    if (record.brandGroup !== 'BAMA') {
        catalogLinks.push({
            label: `پورتال رسمی ${getBrandGroupPersianLabel(record.brandGroup)}`,
            url: portalUrl,
        });
    }
    if (record.priceUrl) {
        catalogLinks.push({
            label: `قیمت روز ${record.fullName} در باما`,
            url: record.priceUrl,
        });
    }

    return {
        slug: record.slug,
        brand,
        brandLabelFa: getBrandGroupPersianLabel(record.brandGroup),
        category: record.category,
        name: record.fullName,
        persianName: record.fullName,
        yearRange: record.yearRange,
        aliases: record.aliases,
        productPageUrl: record.reviewUrl,
        priceUrl: record.priceUrl,
        technical_specs: record.technical_specs,
        comfort_features: record.comfort_features,
        ...slots,
        imagesCount: record.images.length,
        rating: record.rating,
        userReviewsCount: record.userReviews.length,
        commentsTotalCount: record.commentsCount,
        catalogLinks,
        manualLinks: [],
        view360Url: '',
        videoLinks: (record.videos || []).filter((v) => v.url && v.url.startsWith('http')),
    };
};

export const getMultiBrandCatalogProducts = (): MultiBrandCarProduct[] =>
    getAllBamaCarReviews()
        .filter((r) => r.brandGroup !== 'KMC' && r.brandGroup !== 'JAC')
        .map(toMultiBrandProduct);

// Static snapshot array exported for compatibility with existing callers
export const MULTIBRAND_CATALOG_PRODUCTS: MultiBrandCarProduct[] = BAMA_CAR_REVIEWS.filter(
    (r) => r.brandGroup !== 'KMC' && r.brandGroup !== 'JAC'
).map(toMultiBrandProduct);

export const findMultiBrandProduct = (
    car: Pick<Car, 'name' | 'brand'> | null | undefined
): MultiBrandCarProduct | null => {
    const matched = findBamaReviewForCar(car, { excludeGroups: ['KMC', 'JAC'] });
    return matched ? toMultiBrandProduct(matched) : null;
};

export const buildCarPayloadFromMultiBrand = (
    p: MultiBrandCarProduct
): Omit<Car, 'id'> => ({
    name: p.name,
    brand: p.brandLabelFa,
    technical_specs: p.technical_specs,
    comfort_features: p.comfort_features,
    main_image_url: p.main_image_url,
    front_image_url: p.front_image_url,
    side_image_url: p.side_image_url,
    rear_image_url: p.rear_image_url,
    dashboard_image_url: p.dashboard_image_url,
    interior_image_1_url: p.interior_image_1_url,
    interior_image_2_url: p.interior_image_2_url,
});
