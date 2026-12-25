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
    name: string;
    persianName: string;
    aliases: string[];
    productPageUrl: string;
    technical_specs: string;
    comfort_features: string;
    main_image_url: string;
    front_image_url: string;
    side_image_url: string;
    rear_image_url: string;
    dashboard_image_url: string;
    interior_image_1_url: string;
    interior_image_2_url: string;
    catalogLinks: MultiBrandResourceLink[];
    manualLinks: MultiBrandResourceLink[];
    view360Url: string;
    videoLinks: MultiBrandVideoLink[];
}

export const MULTIBRAND_CATALOG_PRODUCTS: MultiBrandCarProduct[] = [
    // --- SAIPA ---
    {
        slug: 'saipa_shahin',
        brand: 'SAIPA',
        name: 'شاهین G',
        persianName: 'سایپا شاهین G',
        aliases: ['شاهین', 'shahin', 'shahin g', 'سایپا شاهین'],
        productPageUrl: 'https://www.saipacorp.com/fa/products/producing',
        technical_specs: 'حجم موتور: ۱.۵ لیتر توربوشارژ (M15T)\nقدرت: ۱۱۰ اسب بخار\nگشتاور: ۱۷۸ نیوتن‌متر\nجعبه دنده: ۵ سرعته دستی یا اتوماتیک CVT\nاستاندارد آلایندگی: یورو ۵\nسیستم ترمز: دیسکی خنک‌شونده جلو و دیسکی عقب\nتعلیق جلو: مک‌فرسون\nتعلیق عقب: تیر پیچشی',
        comfort_features: 'سانروف، استارت دکمه‌ای، ورود بدون کلید، مانیتور لمسی ۷ اینچی، دوربین دنده عقب، سنسور پارک عقب، فرمان برقی (EPS)، تهویه مطبوع اتوماتیک، صندلی چرمی، آینه‌های برقی تاشو، چراغ روز (Daylight)، کنترل پایداری الکترونیکی (ESC)، سیستم پایش باد لاستیک‌ها (TPMS)',
        main_image_url: 'https://images.unsplash.com/photo-1541899481282-d53bffe3c35d?auto=format&fit=crop&w=1200&q=80',
        front_image_url: '',
        side_image_url: '',
        rear_image_url: '',
        dashboard_image_url: '',
        interior_image_1_url: '',
        interior_image_2_url: '',
        catalogLinks: [{ label: 'کاتالوگ رسمی سایپا شاهین', url: 'https://www.saipacorp.com/fa/products/producing' }],
        manualLinks: [{ label: 'دفترچه راهنما و گارانتی شاهین', url: 'https://www.saipacorp.com/fa/products/producing' }],
        view360Url: 'https://www.saipacorp.com/fa/products/producing',
        videoLinks: [{ title: 'بررسی تخصصی و تست رانندگی سایپا شاهین', url: 'https://www.aparat.com' }],
    },
    {
        slug: 'saipa_quick',
        brand: 'SAIPA',
        name: 'کوییک اتوماتیک پلاس',
        persianName: 'سایپا کوییک پلاس',
        aliases: ['کوییک', 'quick', 'quick plus', 'کوییک اتوماتیک', 'کوییک اس'],
        productPageUrl: 'https://www.saipacorp.com/fa/products/producing',
        technical_specs: 'حجم موتور: ۱.۵ لیتر (M15)\nقدرت: ۸۷ اسب بخار\nگشتاور: ۱۲۸ نیوتن‌متر\nجعبه دنده: اتوماتیک CVT / ۵ سرعته دستی\nترمز: ABS و EBD\nفرمان: هیدرولیک / برقی در تیپ‌های جدید',
        comfort_features: 'نمایشگر لمسی ۷ اینچی، دوربین و سنسور دنده عقب، صندلی چرمی، رینگ آلومینیومی، سیستم پایش باد لاستیک‌ها (TPMS)، چراغ روشنایی روز، دی‌لایت، سنسور نور',
        main_image_url: 'https://images.unsplash.com/photo-1552519507-da3b142c6e3d?auto=format&fit=crop&w=1200&q=80',
        front_image_url: '',
        side_image_url: '',
        rear_image_url: '',
        dashboard_image_url: '',
        interior_image_1_url: '',
        interior_image_2_url: '',
        catalogLinks: [{ label: 'کاتالوگ رسمی کوییک', url: 'https://www.saipacorp.com/fa/products/producing' }],
        manualLinks: [],
        view360Url: '',
        videoLinks: [{ title: 'معرفی آپشن‌ها و تست کوییک اتوماتیک', url: 'https://www.aparat.com' }],
    },
    {
        slug: 'saipa_saina',
        brand: 'SAIPA',
        name: 'ساینا S',
        persianName: 'سایپا ساینا اس',
        aliases: ['ساینا', 'saina', 'saina s', 'ساینا اس'],
        productPageUrl: 'https://www.saipacorp.com/fa/products/producing',
        technical_specs: 'حجم موتور: ۱.۵ لیتر (M15)\nقدرت: ۸۷ اسب بخار\nگشتاور: ۱۲۸ نیوتن‌متر\nجعبه دنده: ۵ سرعته دستی\nترمز: ABS + EBD',
        comfort_features: 'دی‌لایت، سنسور دنده عقب، تهویه مطبوع نیمه اتوماتیک، چراغ همراهی تا منزل، تریم داخلی جدید، نمایشگر تعویض دنده (GSI)',
        main_image_url: 'https://images.unsplash.com/photo-1549399542-7e3f8b79c341?auto=format&fit=crop&w=1200&q=80',
        front_image_url: '',
        side_image_url: '',
        rear_image_url: '',
        dashboard_image_url: '',
        interior_image_1_url: '',
        interior_image_2_url: '',
        catalogLinks: [{ label: 'کاتالوگ رسمی ساینا اس', url: 'https://www.saipacorp.com/fa/products/producing' }],
        manualLinks: [],
        view360Url: '',
        videoLinks: [],
    },
    {
        slug: 'saipa_arya',
        brand: 'SAIPA',
        name: 'آریا (کراس‌اوور)',
        persianName: 'سایپا آریا',
        aliases: ['آریا', 'arya', 'سایپا آریا', 'arya crossover'],
        productPageUrl: 'https://www.saipacorp.com/fa/products/producing',
        technical_specs: 'موتور: ۱.۵ لیتر توربوشارژ (M15T)\nقدرت: ۱۱۰ اسب بخار\nگشتاور: ۱۷۸ نیوتن‌متر\nجعبه دنده: دستی یا اتوماتیک ۶ سرعته AT',
        comfort_features: 'سانروف، سیستم کنترل پایداری، دوربین ۳۶۰ درجه، کروز کنترل، صندلی برقی، ورود و استارت بدون کلید',
        main_image_url: 'https://images.unsplash.com/photo-1533473359331-0135ef1b58bf?auto=format&fit=crop&w=1200&q=80',
        front_image_url: '',
        side_image_url: '',
        rear_image_url: '',
        dashboard_image_url: '',
        interior_image_1_url: '',
        interior_image_2_url: '',
        catalogLinks: [{ label: 'کاتالوگ رسمی آریا سایپا', url: 'https://www.saipacorp.com/fa/products/producing' }],
        manualLinks: [],
        view360Url: '',
        videoLinks: [],
    },
    {
        slug: 'saipa_import_changan',
        brand: 'SAIPA',
        name: 'چانگآن CS35 پلاس (وارداتی)',
        persianName: 'چانگآن CS35 پلاس سایپا',
        aliases: ['چangan', 'changan', 'cs35', 'چانگان', 'چانگان cs35 پلاس', 'وارداتی سایپا'],
        productPageUrl: 'https://www.saipacorp.com/fa/products/imported',
        technical_specs: 'حجم موتور: ۱.۴ لیتر توربو GDI\nقدرت: ۱۵۸ اسب بخار\nگشتاور: ۲۶۰ نیوتن‌متر\nجعبه دنده: ۷ سرعته دوکلاچه تر (W-DCT)\nسیستم تعلیق جلو: مک‌فرسون\nسیستم تعلیق عقب: توییست بیم',
        comfort_features: 'سانروف پانورامیک، ترمز اضطراری خودکار (AEB)، هشدار برخورد از جلو (FCW)، کروز کنترل تطبیقی (ACC)، دوربین ۳۶۰ درجه، صندلی چرمی، استارت دکمه‌ای، شارژر وایرلس',
        main_image_url: 'https://images.unsplash.com/photo-1563720223185-11003d516935?auto=format&fit=crop&w=1200&q=80',
        front_image_url: '',
        side_image_url: '',
        rear_image_url: '',
        dashboard_image_url: '',
        interior_image_1_url: '',
        interior_image_2_url: '',
        catalogLinks: [{ label: 'کاتالوگ رسمی چانگان وارداتی سایپا', url: 'https://www.saipacorp.com/fa/products/imported' }],
        manualLinks: [{ label: 'راهنمای کاربری چانگان CS35 پلاس', url: 'https://www.saipacorp.com/fa/products/imported' }],
        view360Url: 'https://www.saipacorp.com/fa/products/imported',
        videoLinks: [{ title: 'بررسی و تست رانندگی چانگان CS35 پلاس وارداتی سایپا', url: 'https://www.aparat.com' }],
    },

    // --- IKCO (ایران خودرو) ---
    {
        slug: 'ikco_tara',
        brand: 'IKCO',
        name: 'تارا اتوماتیک V4',
        persianName: 'ایران خودرو تارا اتوماتیک V4',
        aliases: ['تارا', 'tara', 'تارا اتوماتیک', 'تارا v4', 'تارا دستی'],
        productPageUrl: 'https://www.ikco.ir/fa/ProductList.aspx',
        technical_specs: 'حجم موتور: ۱.۶ لیتر (TU5P)\nقدرت: ۱۱۳ اسب بخار\nگشتاور: ۱۴۴ نیوتن‌متر\nجعبه دنده: ۶ سرعته اتوماتیک / ۵ سرعته دستی\nترمز: دیسکی خنک‌شونده جلو و دیسکی عقب\nاستاندارد آلایندگی: یورو ۵',
        comfort_features: 'سانروف، صندلی‌های جلو برقی با گرمکن، سانروف، دوربین دنده عقب، سنسور نور و باران، کنترل پایداری الکترونیکی (ESC)، کنترل کشش (TCS)، سیستم پایش باد لاستیک (TPMS)، فرمان برقی، کروز کنترل',
        main_image_url: 'https://images.unsplash.com/photo-1555215695-3004980ad54e?auto=format&fit=crop&w=1200&q=80',
        front_image_url: '',
        side_image_url: '',
        rear_image_url: '',
        dashboard_image_url: '',
        interior_image_1_url: '',
        interior_image_2_url: '',
        catalogLinks: [{ label: 'کاتالوگ رسمی تارا ایران خودرو', url: 'https://www.ikco.ir/fa/ProductList.aspx' }],
        manualLinks: [{ label: 'دفترچه راهنمای تارا و گارانتی', url: 'https://www.ikco.ir/fa/ProductList.aspx' }],
        view360Url: 'https://www.ikco.ir/fa/ProductList.aspx',
        videoLinks: [{ title: 'بررسی جامع تارا اتوماتیک V4 و آپشن‌های جدید', url: 'https://www.aparat.com' }],
    },
    {
        slug: 'ikco_dena_plus',
        brand: 'IKCO',
        name: 'دنا پلاس توربوشارژ اتوماتیک',
        persianName: 'ایران خودرو دنا پلاس توربو اتومات',
        aliases: ['دنا', 'dena', 'دنا پلاس', 'dena plus', 'دنا توربو اتوماتیک'],
        productPageUrl: 'https://www.ikco.ir/fa/ProductList.aspx',
        technical_specs: 'حجم موتور: ۱.۶۵ لیتر توربوشارژ (EF7P / EFP)\nقدرت: ۱۶۰ اسب بخار\nگشتاور: ۲۴۰ نیوتن‌متر\nجعبه دنده: ۶ سرعته اتوماتیک (AT)',
        comfort_features: 'سانروف، صندلی‌های جلو ۸ حالته برقی، مانیتور لمسی، دوربین دید عقب، ایربگ‌های جانبی، سیستم کنترل پایداری ESC، فرمان کمکی برقی، رینگ آلومینیومی ۱۶ اینچی',
        main_image_url: 'https://images.unsplash.com/photo-1503376780353-7e6692767b70?auto=format&fit=crop&w=1200&q=80',
        front_image_url: '',
        side_image_url: '',
        rear_image_url: '',
        dashboard_image_url: '',
        interior_image_1_url: '',
        interior_image_2_url: '',
        catalogLinks: [{ label: 'کاتالوگ رسمی دنا پلاس توربو', url: 'https://www.ikco.ir/fa/ProductList.aspx' }],
        manualLinks: [],
        view360Url: '',
        videoLinks: [{ title: 'بررسی مشخصات و تست دنا پلاس توربو اتوماتیک', url: 'https://www.aparat.com' }],
    },
    {
        slug: 'ikco_runna_plus',
        brand: 'IKCO',
        name: 'رونا پلاس (راندا پلاس / رانا پلاس)',
        persianName: 'ایران خودرو رانا پلاس پانوراما',
        aliases: ['رانا', 'runna', 'رانا پلاس', 'رانا پانوراما', 'runna plus'],
        productPageUrl: 'https://www.ikco.ir/fa/ProductList.aspx',
        technical_specs: 'موتور: ۱.۶ لیتر TU5P\nقدرت: ۱۱۳ اسب بخار\nگشتاور: ۱۴۴ نیوتن‌متر\nجعبه دنده: ۶ سرعته دستی',
        comfort_features: 'سقف شیشه‌ای (پانوراما)، کروز کنترل، فرمان برقی با کلیدهای کنترلی، چراغ‌های جدید جلو و عقب با دی‌لایت',
        main_image_url: 'https://images.unsplash.com/photo-1511919884226-fd3cad34687c?auto=format&fit=crop&w=1200&q=80',
        front_image_url: '',
        side_image_url: '',
        rear_image_url: '',
        dashboard_image_url: '',
        interior_image_1_url: '',
        interior_image_2_url: '',
        catalogLinks: [{ label: 'کاتالوگ رسمی رانا پلاس', url: 'https://www.ikco.ir/fa/ProductList.aspx' }],
        manualLinks: [],
        view360Url: '',
        videoLinks: [],
    },
    {
        slug: 'ikco_207',
        brand: 'IKCO',
        name: 'پژو ۲۰۷ اتوماتیک سقف شیشه‌ای',
        persianName: 'ایران خودرو پژو ۲۰۷ پانوراما',
        aliases: ['207', 'پژو 207', 'پژو ۲۰۷', 'peugeot 207', '۲۰۷ اتوماتیک'],
        productPageUrl: 'https://www.ikco.ir/fa/ProductList.aspx',
        technical_specs: 'موتور: ۱.۶ لیتر (TU5)\nقدرت: ۱۰۵ اسب بخار\nجعبه دنده: ۶ سرعته اتوماتیک / ۵ سرعته دستی',
        comfort_features: 'سقف شیشه‌ای پانوراما، کروز کنترل، دوربین و سنسور دنده عقب، سیستم مالتی‌مدیا با قابلیت اتصال تلفن همراه، رینگ آلومینیومی',
        main_image_url: 'https://images.unsplash.com/photo-1542282088-72c9c27ed0cd?auto=format&fit=crop&w=1200&q=80',
        front_image_url: '',
        side_image_url: '',
        rear_image_url: '',
        dashboard_image_url: '',
        interior_image_1_url: '',
        interior_image_2_url: '',
        catalogLinks: [{ label: 'کاتالوگ رسمی پژو ۲۰۷', url: 'https://www.ikco.ir/fa/ProductList.aspx' }],
        manualLinks: [],
        view360Url: '',
        videoLinks: [],
    },
    {
        slug: 'ikco_reysas',
        brand: 'IKCO',
        name: 'ریرا (Rira — کراس‌اوور ملی)',
        persianName: 'ایران خودرو ریرا',
        aliases: ['ریرا', 'rira', 'ri-ra', 'ایران خودرو ریرا'],
        productPageUrl: 'https://www.ikco.ir/fa/ProductList.aspx',
        technical_specs: 'موتور: ۱.۶۵ لیتر توربوشارژ (EFP)\nقدرت: ۱۶۰ اسب بخار\nگشتاور: ۲۴۰ نیوتن‌متر\nجعبه دنده: ۶ سرعته اتوماتیک (AT)',
        comfort_features: 'دو نمایشگر ۱۲ اینچی پیوسته، سقف پانورامیک، در صندوق عقب برقی، رادار نقطه کور، سیستم کنترل پایداری، صندلی‌های برقی گرمکن‌دار، دوربین ۳۶۰ درجه',
        main_image_url: 'https://images.unsplash.com/photo-1502877338535-766e1452684a?auto=format&fit=crop&w=1200&q=80',
        front_image_url: '',
        side_image_url: '',
        rear_image_url: '',
        dashboard_image_url: '',
        interior_image_1_url: '',
        interior_image_2_url: '',
        catalogLinks: [{ label: 'کاتالوگ رسمی ریرا ایران خودرو', url: 'https://www.ikco.ir/fa/ProductList.aspx' }],
        manualLinks: [],
        view360Url: 'https://www.ikco.ir/fa/ProductList.aspx',
        videoLinks: [{ title: 'معرفی رسمی و تست فنی ریرا ایران خودرو', url: 'https://www.aparat.com' }],
    },

    // --- BAHMAN MOTOR (بهمن موتور) ---
    {
        slug: 'bahman_fidelity_prime',
        brand: 'BAHMAN',
        name: 'فیدلیتی پرایم (Fidelity Prime)',
        persianName: 'بهمن موتور فیدلیتی پرایم (۵ و ۷ نفره)',
        aliases: ['فیدلیتی', 'fidelity', 'fidelity prime', 'فیدلیتی پرایم', 'بهمن فیدلیتی'],
        productPageUrl: 'https://bahman.ir/product',
        technical_specs: 'حجم موتور: ۱.۵ لیتر توربوشارژ\nقدرت: ۱۵۵ اسب بخار\nگشتاور: ۲۳۰ نیوتن‌متر\nجعبه دنده: ۶ سرعته دوکلاچه تر (DCT)\nظرفیت سرنشین: ۵ نفره و ۷ نفره',
        comfort_features: 'سقف پانورامیک، دوربین ۳۶۰ درجه، سیستم هشدار حرکت بین خطوط (LDW)، رادار نقطه کور (BSD)، در صندوق عقب برقی با سنسور پا، صندلی‌های برقی مجهز به گرمکن، شارژر وایرلس، ترمز پارک برقی و اتوهلد',
        main_image_url: 'https://images.unsplash.com/photo-1533473359331-0135ef1b58bf?auto=format&fit=crop&w=1200&q=80',
        front_image_url: '',
        side_image_url: '',
        rear_image_url: '',
        dashboard_image_url: '',
        interior_image_1_url: '',
        interior_image_2_url: '',
        catalogLinks: [{ label: 'کاتالوگ رسمی فیدلیتی پرایم', url: 'https://bahman.ir/product' }],
        manualLinks: [{ label: 'دفترچه راهنما و گارانتی فیدلیتی', url: 'https://bahman.ir/product' }],
        view360Url: 'https://bahman.ir/product',
        videoLinks: [{ title: 'بررسی جامع فیدلیتی پرایم بهمن موتور', url: 'https://www.aparat.com' }],
    },
    {
        slug: 'bahman_direspect',
        brand: 'BAHMAN',
        name: 'دیگنیتی پرایم / پرستیژ (Dignity)',
        persianName: 'بهمن موتور دیگنیتی پرستیژ',
        aliases: ['دیگنیتی', 'dignity', 'ديگنيتی', 'دایگنیتی', 'دیگنیتی پرستیژ', 'دیگنیتی پرایم'],
        productPageUrl: 'https://bahman.ir/product',
        technical_specs: 'حجم موتور: ۲.۰ لیتر توربو GDI (در تیپ پرستیژ)\nقدرت: ۲۲۸ اسب بخار\nگشتاور: ۳۵۵ نیوتن‌متر\nجعبه دنده: ۶ سرعته اتوماتیک (AT) / CVT در پرایم',
        comfort_features: 'طراحی کوپه، سقف پانورامیک، رینگ‌های اسپرت بزرگ، دوربین ۳۶۰ درجه، صندلی‌های چرمی برقی، سیستم صوتی حرفه‌ای، کنترل پایداری الکترونیکی، صندلی‌های مجهز به گرمکن و سردکن',
        main_image_url: 'https://images.unsplash.com/photo-1553440569-bcc63803a83d?auto=format&fit=crop&w=1200&q=80',
        front_image_url: '',
        side_image_url: '',
        rear_image_url: '',
        dashboard_image_url: '',
        interior_image_1_url: '',
        interior_image_2_url: '',
        catalogLinks: [{ label: 'کاتالوگ رسمی دیگنیتی', url: 'https://bahman.ir/product' }],
        manualLinks: [{ label: 'دفترچه راهنمای دیگنیتی', url: 'https://bahman.ir/product' }],
        view360Url: 'https://bahman.ir/product',
        videoLinks: [{ title: 'تست و بررسی دیگنیتی پرستیژ ۲۲۸ اسب بخاری', url: 'https://www.aparat.com' }],
    },
    {
        slug: 'bahman_respect',
        brand: 'BAHMAN',
        name: 'ریسپکت پرایم (Respect Prime)',
        persianName: 'بهمن موتور ریسپکت پرایم',
        aliases: ['ریسپکت', 'respect', 'respect prime', 'ریسپکت پرایم'],
        productPageUrl: 'https://bahman.ir/product',
        technical_specs: 'حجم موتور: ۱.۵ لیتر توربوشارژ\nقدرت: ۱۵۴ اسب بخار\nگشتاور: ۲۳۰ نیوتن‌متر\nجعبه دنده: ۷ سرعته دوکلاچه تر (wet DCT)',
        comfort_features: 'سانروف، صندلی برقی راننده، دوربین ۳۶۰ درجه، ترمز پارک برقی با اتوهلد، سیستم ورود و استارت بدون کلید، ۶ ایربگ، کنترل پایداری ESC',
        main_image_url: 'https://images.unsplash.com/photo-1552519507-da3b142c6e3d?auto=format&fit=crop&w=1200&q=80',
        front_image_url: '',
        side_image_url: '',
        rear_image_url: '',
        dashboard_image_url: '',
        interior_image_1_url: '',
        interior_image_2_url: '',
        catalogLinks: [{ label: 'کاتالوگ رسمی ریسپکت پرایم', url: 'https://bahman.ir/product' }],
        manualLinks: [],
        view360Url: '',
        videoLinks: [{ title: 'بررسی شتاب و تست رانندگی ریسپکت پرایم', url: 'https://www.aparat.com' }],
    },

    // --- BAMA (باما / جامع بازار) ---
    {
        slug: 'bama_imported_ev',
        brand: 'BAMA',
        name: 'خودروهای برقی وارداتی (همگام‌سازی باما)',
        persianName: 'مرجع بررسی و مشخصات خودروهای برقی',
        aliases: ['برقی', 'ev', 'electric', 'imported ev', 'خودرو برقی'],
        productPageUrl: 'https://bama.ir/car-reviews',
        technical_specs: 'سیستم محرک: تمام الکتریکی (BEV)\nتوان موتور برقی: ۲۰۰ تا ۵۰۰ اسب بخار\nپیمایش با یک شارژ: ۴۰۰ تا ۶۰۰ کیلومتر\nقابلیت شارژ سریع DC',
        comfort_features: 'سیستم‌های پیشرفته کمک راننده (ADAS)، سقف پانورامیک کامل، نمایشگرهای هوشمند سرتاسری، به‌روزرسانی ابری OTA، صندلی‌های ماساژوردار',
        main_image_url: 'https://images.unsplash.com/photo-1563720223185-11003d516935?auto=format&fit=crop&w=1200&q=80',
        front_image_url: '',
        side_image_url: '',
        rear_image_url: '',
        dashboard_image_url: '',
        interior_image_1_url: '',
        interior_image_2_url: '',
        catalogLinks: [{ label: 'راهنمای بررسی و مشخصات باما', url: 'https://bama.ir/car-reviews' }],
        manualLinks: [],
        view360Url: '',
        videoLinks: [{ title: 'گزارش بازار و بررسی تخصصی خودروهای جدید در باما', url: 'https://www.aparat.com' }],
    },
];

const normalizeText = (value?: string | null): string =>
    String(value || '')
        .toLowerCase()
        .replace(/ي/g, 'ی')
        .replace(/ك/g, 'ک')
        .replace(/[۰-۹]/g, (d) => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d)))
        .replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)))
        .replace(/\u200c/g, ' ')
        .replace(/[^\w\u0600-\u06FF+]+/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();

const compactText = (value?: string | null): string => normalizeText(value).replace(/\s+/g, '');

export const findMultiBrandProduct = (
    car: Pick<Car, 'name' | 'brand'> | null | undefined
): MultiBrandCarProduct | null => {
    if (!car) return null;
    const normName = normalizeText(car.name);
    const compName = compactText(car.name);
    const normBrand = normalizeText(car.brand);
    const combinedComp = compactText(`${normBrand} ${normName}`);

    for (const prod of MULTIBRAND_CATALOG_PRODUCTS) {
        const pComp = compactText(prod.name);
        const persComp = compactText(prod.persianName);
        if (compName === pComp || compName === persComp || combinedComp === pComp) {
            return prod;
        }
    }

    for (const prod of MULTIBRAND_CATALOG_PRODUCTS) {
        for (const alias of prod.aliases) {
            const aComp = compactText(alias);
            if (aComp.length >= 2 && (compName === aComp || combinedComp.includes(aComp))) {
                return prod;
            }
        }
    }

    return null;
};

export const mergeWithMultiBrandCars = (apiCars: Car[]): Car[] => {
    const existingNames = new Set(apiCars.map((c) => compactText(c.name)));
    const missing: Car[] = MULTIBRAND_CATALOG_PRODUCTS.filter(
        (p) => !existingNames.has(compactText(p.name))
    ).map((p, idx) => ({
        id: -(5000 + idx),
        name: p.name,
        brand: p.brand,
        technical_specs: p.technical_specs,
        comfort_features: p.comfort_features,
        main_image_url: p.main_image_url,
        front_image_url: p.front_image_url,
        side_image_url: p.side_image_url,
        rear_image_url: p.rear_image_url,
        dashboard_image_url: p.dashboard_image_url,
        interior_image_1_url: p.interior_image_1_url,
        interior_image_2_url: p.interior_image_2_url,
    }));

    return [...apiCars, ...missing];
};
