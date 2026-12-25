// Official Kerman Motor (KMC & JAC) product specifications, images, and resource links
// Source: https://kermanmotor.com/products

export interface KermanMotorResourceLink {
    label: string;
    url: string;
}

export interface KermanMotorVideoLink {
    title: string;
    url: string;
}

export interface KermanMotorProduct {
    slug: string;
    brand: 'KMC' | 'JAC';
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
    catalogLinks: KermanMotorResourceLink[];
    manualLinks: KermanMotorResourceLink[];
    view360Url: string;
    videoLinks: KermanMotorVideoLink[];
}

export const KERMAN_MOTOR_PRODUCTS: KermanMotorProduct[] = [
    {
        "slug": "a5",
        "brand": "KMC",
        "name": "KMC A5",
        "persianName": "کی ام سی A5",
        "aliases": [
            "kmc a5",
            "a5",
            "ای ۵",
            "ای 5",
            "آ ۵",
            "آ5"
        ],
        "productPageUrl": "https://kermanmotor.com/products/a5",
        "technical_specs": "حجم موتور (سی سی): بنزینی 1499 سی سی مجهز به سیستم توربو شارژ\nاستاندارد آلایندگی: Euro V (یورو 5)\nحداکثر قدرت (HP/RPM): 137 اسب بخار در دور موتور 5500 دور در دقیقه\nحداکثر گشتاور (NM/RPM): 212 نیوتن متر در طیف دور موتوری 1500 الی 4500 دور در دقیقه\nجعبه دنده: 7 سرعته اتوماتیک دو کلاچه (DCT)\nسیستم ترمز: جلو و عقب دیسکی\nسیستم تعلیق: جلو Macpherson و عقب میل پیچشی\nسیستم فرمان: برقی\nسایز چرخها: مجهز به رینگ 18 اینچ آلومینیومی - 225/60 R18\nطول خودرو (میلی متر): 4670\nعرض خودرو (میلی متر): 1885\nارتفاع خودرو (میلی متر): 1740\nفاصله دو محور (میلی متر): 2750\nوزن خالص (کیلوگرم): 1550\nوزن ناخالص (کیلوگرم): 1925",
        "comfort_features": "کروز کنترل\nسانروف پانوراما به همراه پرده برقی با قابلیت تشخیص مانع\nتهویه مطبوع اتوماتیک با پنل لمسی 3/4 اینچی\nخروجی هوای ردیف دوم\nتریم داخلی 2 رنگ\nپشت آمپر دیجیتال 7 اینچی\nتنظیم برقی صندلی راننده در 6 جهت\nگرمکن و سردکن صندلی راننده\nتنظیم دستی صندلی سرنشین جلو در 4 جهت\nکنسول میانی ردیف های جلو و عقب\nاهرم عملگر تعویض دنده الکترونیکی\nپاور ویندوز و پاور سانروف\nپوشش چرمی صندلی ها و فرمان\nقابلیت تنظیم غربیلک فرمان در دو جهت\nسیستم ورود بدون کلید\nاستارت دکمه ای\nدوربین ثبت وقایع\nدرب صندوق عقب برقی با قابلیت تشخیص مانع\nآینه های جانبی تاشونده برقی مجهز به گرمکن\nآینه های جانبی با تنظیم برقی مجهز به چراغ راهنما LED\nچراغ های جلو : نورپایین LED + نور بالا هالوژن\nچراغ روشنایی در روز LED\nسیستم مشایعت تا درب منزل\nنمایشگر مرکزی 10 اینچی + بلوتوث + USB\nکلیدهای کنترل سیستم صوتی روی غربیلک فرمان\nسیستم صوتی شامل 8 بلندگو و یک ساب ووفر\nشارژر بی سیم موبایل\nنور پردازی داخل کابین\nمجهز به 6 کیسه هوا (جلو، جانبی و پرده ای)\nABS + EBD + TCS + HAC + HBA+BAS\nسیستم کنترل پایداری الکترونیکی (ESC)\nسیستم هشدار برخورد از جلو (FCW)\nسیستم هشدار دهنده خروج از مسیر (LDWS)\nسیستم پایش فشار باد تایر ها (TPMS)\nترمز پارک برقی (EPB)\nسنسور پارک جلو و عقب\nسنسور نقطه کور (BSD)\nدوربین دنده عقب\nدوربین 360 درجه\n5 سال یا 150,000 کیلومتر گارانتی با ارائه خدمات پس از فروش گسترده در سراسر کشور",
        "main_image_url": "https://kermanmotor.com/images/product/A5/430-a5.jpg",
        "front_image_url": "https://kermanmotor.com/images/product/A5/gal-1.jpg",
        "side_image_url": "https://kermanmotor.com/images/product/A5/gal-2.jpg",
        "rear_image_url": "https://kermanmotor.com/images/product/A5/gal-3.jpg",
        "dashboard_image_url": "https://kermanmotor.com/images/product/A5/gal-4.jpg",
        "interior_image_1_url": "https://kermanmotor.com/images/product/A5/gal-5.jpg",
        "interior_image_2_url": "https://kermanmotor.com/images/product/A5/gal-6.jpg",
        "catalogLinks": [
            {
                "label": "کاتالوگ",
                "url": "https://kermanmotor.com/files/Catalogue/A5/A5_catalogue.pdf"
            },
            {
                "label": "کاتالوگ دفترچه ای",
                "url": "https://kermanmotor.com/files/Catalogue/A5/A5_catalogue1.pdf"
            }
        ],
        "manualLinks": [
            {
                "label": "دفترچه راهنمای استفاده، گارانتی و خدمات",
                "url": "https://kermanmotor.com/files/Catalogue/A5/A5_warranty.pdf"
            }
        ],
        "view360Url": "",
        "videoLinks": []
    },
    {
        "slug": "eagle",
        "brand": "KMC",
        "name": "KMC Eagle",
        "persianName": "کی ام سی ایگل",
        "aliases": [
            "kmc eagle",
            "eagle",
            "ایگل"
        ],
        "productPageUrl": "https://kermanmotor.com/products/eagle",
        "technical_specs": "حجم موتور (سی سی): 1499 سی سی مجهز به VVT\nاستاندارد آلایندگی: Euro V (یورو 5)\nحداکثر قدرت (HP/RPM): 104.5 اسب بخار در دور موتور 6000 دور در دقیقه\nحداکثر گشتاور (NM/RPM): 137 نیوتن متر در طیف دور موتوری 4800 دور در دقیقه\nجعبه دنده: اتوماتیک از نوع CVT\nسیستم فرمان: برقی EPS\nسیستم ترمز: جلو و عقب دیسکی\nسیستم تعلیق: مک فرسون مستقل در جلو و بازو پیچشی در عقب\nحجم مخزن سوخت (لیتر): 45\nسایز چرخها: رینگهای 15 اینچی آلومینیومی 15 185/65R\nطول خودرو (میلی متر): 4435\nعرض خودرو (میلی متر): 1725\nارتفاع خودرو (میلی متر): 1505\nفاصله دو محور (میلی متر): 2560\nوزن خالص (کیلوگرم): 1160\nتعداد صندلی: 5",
        "comfort_features": "کیسه هوای راننده و سرنشین جلو\nABS + ESC + EBD\nایزوفیکس\nسیستم پایش فشار باد تایرها (TPMS)\nسنسور دنده عقب\nدوربین دنده عقب\nسیستم ضد سرقت\nقفل مرکزی\nقفل شدن اتوماتیک درب ها\nریموت با کنترل از راه دور\nسنسور نور Auto Light\nتنظیم ارتفاع نور چراغ های جلو\nچراغ مه شکن عقب\nچراغ‌های جلو و عقب Full LED\nچراغ روشنایی در روز Day Light\nآینه های جانبی با تنظیم برقی همراه با گرمکن و چراغ راهنما\nقابلیت تنظیم غربیلک فرمان در دو جهت\nکلیدهای کنترل سیستم صوتی روی فرمان\nکروز کنترل\nکامپیوتر سفری\nقابلیت تنظیم نور صفحه کیلومتر دیجیتالی\nشیشه های جانبی برقی\nشیشه بالابر راننده با قابلیت باز شدن به صورت تک لمسی\nمانیتور 8 اینچی مجهز به سیستم پخش MP5 با ورودی USB + بلوتوث\nخروجی برق 12 ولت\nدارای 6 بلندگو\nعایق درب موتور\nتریم داخلی دو رنگ",
        "main_image_url": "https://kermanmotor.com/images/product/Eagle/430-Eagle.jpg",
        "front_image_url": "https://kermanmotor.com/images/product/Eagle/eagle.jpg",
        "side_image_url": "https://kermanmotor.com/images/product/Eagle/eagle1.jpg",
        "rear_image_url": "https://kermanmotor.com/images/product/Eagle/eagle2.jpg",
        "dashboard_image_url": "",
        "interior_image_1_url": "",
        "interior_image_2_url": "",
        "catalogLinks": [
            {
                "label": "کاتالوگ",
                "url": "https://kermanmotor.com/files/Catalogue/Eagle/Eagle_catalogue.pdf"
            },
            {
                "label": "کاتالوگ ایگل هیبرید",
                "url": "https://kermanmotor.com/files/Catalogue/Eagle/Eagle_catalogue_hybrid.pdf"
            }
        ],
        "manualLinks": [
            {
                "label": "دفترچه راهنمای استفاده، گارانتی و خدمات",
                "url": "https://kermanmotor.com/files/Catalogue/Eagle/Eagle_warranty.pdf"
            }
        ],
        "view360Url": "https://kerman-motor-eagle.optictour.ir/",
        "videoLinks": [
            {
                "title": "معرفي و آموزش خودرو KMC EAGLE قسمت اول",
                "url": "https://www.aparat.com/video/video/embed/videohash/sgh19jc/vt/frame"
            },
            {
                "title": "معرفي و آموزش خودرو KMC EAGLE قسمت دوم",
                "url": "https://www.aparat.com/v/ses0zq8"
            },
            {
                "title": "معرفي و آموزش خودرو KMC EAGLE قسمت سوم",
                "url": "https://www.aparat.com/v/djiy5w8"
            },
            {
                "title": "معرفي و آموزش خودرو KMC EAGLE قسمت چهارم",
                "url": "https://www.aparat.com/v/fgv71sk"
            }
        ]
    },
    {
        "slug": "ej7",
        "brand": "KMC",
        "name": "KMC EJ7",
        "persianName": "کی ام سی EJ7 (برقی)",
        "aliases": [
            "kmc ej7",
            "ej7",
            "j7 برقی",
            "e50a",
            "ای جی 7",
            "ای جی ۷"
        ],
        "productPageUrl": "https://kermanmotor.com/products/ej7",
        "technical_specs": "طول خودرو: 4770 میلی متر\nعرض خودرو: 1820 میلی متر\nارتفاع خودرو: 1510 میلی متر\nفاصله دو محور: 2760 میلی متر\nحداقل فاصله از سطح زمین: 130 میلی متر\nوزن ناخالص خودرو: 2025 کیلوگرم\nوزن خالص خودرو: 1650 کیلوگرم\nحجم صندوق عقب: 540 لیتر - 1650 لیتر\nحداکثر قدرت: 142 کیلووات\nشتاب صفر تا 50: 3/5 ثانیه\nشتاب صفر تا 100: 7/6 ثانیه\nنوع باتری: LFP\nاستاندارد شارژ: CN\nمسافت قابل پیمایش: 250-300 کیلومتر (بستگی به شرایط محیطی و نوع رانندگی)\nظرفیت باتری: 50/1 کیلو وات ساعت\nقدرت شارژر نرمال: 6/6 کیلووات\nمدت زمان شارژ باتری در حالت AC: 8 الی 10 ساعت\nمدت زمان شارژ باتری در حالت DC: 60 دقیقه\nنوع فرمان: برقی\nسیستم ترمز جلو و عقب: دیسکی\nسیستم تعلیق جلو: مک فرسون\nسیستم تعلیق عقب: چند اتصاله (مولتی لینک)\nابعاد رینگ و لاستیک: 215/55/ R17",
        "comfort_features": "سیستم خنک کننده: Liquid Cooling\nحداقل شعاع قابل گردش: 5/8 متر\nزاویه تقرب: 15 درجه\nزاویه ترک: 17 درجه\nتعداد سر نشین: 5 نفر\nتریم داخلی: 2 رنگ\nآفتابگیر جلو مجهز به آینه\nکلیدهای کنترل سیستم صوتی روی فرمان\nفرمان چرمی با قابلیت تنظیم ارتفاع در دو جهت\nپشت آمپر: دیجیتال\nطاقچه صندوق عقب\nعایق صدای محفظه موتور\nچراغ نشانگر میزان باتری\nتهویه مطبوع: اتوماتیک بصورت لمسی\nدریچه تهویه مطبوع ردیف دوم\nتنظیم صندلی راننده: 6 جهته دستی\nتنظیم صندلی سر نشین جلو: 4 جهته دستی\nکنسولی میانی ردیف جلو\nسنسور باران\nنمایشگر مرکزی: 10/4 اینچ مجهز به بلوتوث و رادیو و USB\nتعداد بلندگو: 4\nUSB ردیف جلو و عقب\nخروجی 12 ولت ردیف جلو\nکروز کنترل\nسیستم ورود بدون کلید\nاستارت دکمه ای\nآنتن بال کوسه ای\nچراغ روشنایی در روز\nچراغ مه شکن عقب\nچراغ صندوق عقب\nقابلیت تنظیم ارتفاع نور چراغ های جلو\nروشن شدن اتوماتیک چراغ های جلو\nسیستم مشایعت تا درب منزل\nچراغ خوش آمدگویی\nچراغ های مطالعه ردیف جلو و عقب\nشیشه های جانبی برقی مجهز به سیستم تک لمسی\nسیستم پاور ویندوز\nتنظیم برقی آینه های جانبی و گرمکن و راهنمای LED\nتعداد کیسه های هوا: 2\nترمز ضد قفل ABS\nتوزیع نیروی ترمز بین چرخ ها EBD\nسیستم کنترل پایداری ESC\nهشدار چشمک زن چراغ عقب در هنگام ترمز ناگهانی ESS\nسیستم ترمز کمکی هیدرولیکی HBA\nسیستم کنترل کشش TCS\nسیستم پایش فشار باد تایرها TPMS\nسنسور دنده عقب\nدوربین دنده عقب",
        "main_image_url": "https://kermanmotor.com/images/product/EJ7/430-EJ7.jpg",
        "front_image_url": "https://kermanmotor.com/images/product/EJ7/gal-2.jpg",
        "side_image_url": "https://kermanmotor.com/images/product/EJ7/gal-3.jpg",
        "rear_image_url": "https://kermanmotor.com/images/product/EJ7/gal-4.jpg",
        "dashboard_image_url": "https://kermanmotor.com/images/product/EJ7/gal-5.jpg",
        "interior_image_1_url": "https://kermanmotor.com/images/product/EJ7/gal-6.jpg",
        "interior_image_2_url": "https://kermanmotor.com/images/product/EJ7/gal-10.jpg",
        "catalogLinks": [
            {
                "label": "کاتالوگ",
                "url": "https://kermanmotor.com/files/Catalogue/EJ7/EJ7_catalogue.pdf"
            }
        ],
        "manualLinks": [
            {
                "label": "دفترچه راهنمای استفاده، گارانتی و خدمات",
                "url": "https://kermanmotor.com/files/Catalogue/EJ7/EJ7_warranty.pdf"
            }
        ],
        "view360Url": "https://kerman-motor-ej7.optictour.ir/",
        "videoLinks": []
    },
    {
        "slug": "ej7plus",
        "brand": "KMC",
        "name": "KMC EJ7 Plus",
        "persianName": "کی ام سی EJ7 پلاس (برقی)",
        "aliases": [
            "kmc ej7 plus",
            "ej7plus",
            "ej7 plus",
            "ej7+",
            "جک j7 پلاس برقی",
            "ای جی 7 پلاس"
        ],
        "productPageUrl": "https://kermanmotor.com/products/ej7plus",
        "technical_specs": "طول خودرو: 4770 میلی متر\nعرض خودرو: 1820 میلی متر\nارتفاع خودرو: 1510 میلی متر\nفاصله دو محور: 2760 میلی متر\nحداقل فاصله از سطح زمین: 130 میلی متر\nوزن ناخالص خودرو: 2025 کیلوگرم\nوزن خالص خودرو: 1650 کیلوگرم\nحجم صندوق عقب: 540 لیتر - 1650 لیتر\nحداکثر قدرت: 142 کیلووات\nشتاب صفر تا 50: 3/5 ثانیه\nشتاب صفر تا 100: 7/6 ثانیه\nنوع باتری: LFP\nاستاندارد شارژ: CN\nمسافت قابل پیمایش: 250-300 کیلومتر (بستگی به شرایط محیطی و نوع رانندگی)\nظرفیت باتری: 50/1 کیلو وات ساعت\nقدرت شارژر نرمال: 6/6 کیلووات\nمدت زمان شارژ باتری در حالت AC: 8 الی 10 ساعت\nمدت زمان شارژ باتری در حالت DC: 60 دقیقه\nنوع فرمان: برقی\nسیستم ترمز جلو و عقب: دیسکی\nسیستم تعلیق جلو: مک فرسون\nسیستم تعلیق عقب: چند اتصاله (مولتی لینک)\nابعاد رینگ و لاستیک: 215/55/ R17",
        "comfort_features": "سیستم خنک کننده: Liquid Cooling\nحداقل شعاع قابل گردش: 5/8 متر\nزاویه تقرب: 15 درجه\nزاویه ترک: 17 درجه\nتعداد سر نشین: 5 نفر\nتریم داخلی: 2 رنگ\nآفتابگیر جلو مجهز به آینه\nکلیدهای کنترل سیستم صوتی روی فرمان\nفرمان چرمی با قابلیت تنظیم ارتفاع در دو جهت\nپشت آمپر: دیجیتال\nطاقچه صندوق عقب\nعایق صدای محفظه موتور\nچراغ نشانگر میزان باتری\nتهویه مطبوع: اتوماتیک بصورت لمسی\nدریچه تهویه مطبوع ردیف دوم\nتنظیم صندلی راننده: 4 جهته برقی\nتنظیم صندلی سر نشین جلو: 4 جهته دستی\nگرمکن صندلی راننده\nکنسولی میانی ردیف جلو\nسنسور باران\nنمایشگر مرکزی: 10/4 اینچ مجهز به بلوتوث و رادیو و USB\nتعداد بلندگو: 4\nUSB ردیف جلو و عقب\nخروجی 12 ولت ردیف جلو\nکروز کنترل\nسیستم ورود بدون کلید\nاستارت دکمه ای\nآنتن بال کوسه ای\nچراغ روشنایی در روز\nچراغ مه شکن عقب\nچراغ صندوق عقب\nقابلیت تنظیم ارتفاع نور چراغ های جلو\nدرب صندوق عقب برقی\nروشن شدن اتوماتیک چراغ های جلو\nسیستم مشایعت تا درب منزل\nچراغ خوش آمدگویی\nچراغ های مطالعه ردیف جلو و عقب\nشیشه های جانبی برقی مجهز به سیستم تک لمسی\nپانورامیک سانروف\nسیستم پاور ویندوز\nآینه های جانبی تاشونده برقی\nتنظیم برقی آینه های جانبی و گرمکن و راهنمای LED\nتعداد کیسه های هوا: 6\nترمز ضد قفل ABS\nتوزیع نیروی ترمز بین چرخ ها EBD\nسیستم کنترل پایداری ESC\nهشدار چشمک زن چراغ عقب در هنگام ترمز ناگهانی ESS\nسیستم ترمز کمکی هیدرولیکی HBA\nسیستم کنترل کشش TCS\nسیستم پایش فشار باد تایرها TPMS\nسنسور دنده عقب\nدوربین دنده عقب",
        "main_image_url": "https://kermanmotor.com/images/product/EJ7Plus/430-EjPlus.jpg",
        "front_image_url": "https://kermanmotor.com/images/product/EJ7Plus/670-2-EjPlus.jpg",
        "side_image_url": "https://kermanmotor.com/images/product/EJ7Plus/670-EjPlus.jpg",
        "rear_image_url": "https://kermanmotor.com/images/product/EJ7Plus/1800-1200-G-1.jpg",
        "dashboard_image_url": "https://kermanmotor.com/images/product/EJ7Plus/1800-1200-G-2.jpg",
        "interior_image_1_url": "https://kermanmotor.com/images/product/EJ7Plus/1800-1200-G-3.jpg",
        "interior_image_2_url": "https://kermanmotor.com/images/product/EJ7Plus/1800-1200-G-4.jpg",
        "catalogLinks": [
            {
                "label": "کاتالوگ",
                "url": "https://kermanmotor.com/files/Catalogue/EJ7Plus/EJ7Plus.pdf"
            }
        ],
        "manualLinks": [
            {
                "label": "دفترچه راهنمای استفاده، گارانتی و خدمات",
                "url": "https://kermanmotor.com/files/Catalogue/EJ7/EJ7_warranty.pdf"
            }
        ],
        "view360Url": "https://kerman-motor-ej7.optictour.ir/",
        "videoLinks": []
    },
    {
        "slug": "j3",
        "brand": "JAC",
        "name": "JAC J3",
        "persianName": "جک J3",
        "aliases": [
            "jac j3",
            "j3",
            "جک j3",
            "جی 3",
            "جی ۳"
        ],
        "productPageUrl": "https://kermanmotor.com/products/j3",
        "technical_specs": "حجم موتور (سی سی): 1299\nاستاندارد آلایندگی: Euro IV (یورو 4)\nحداکثر قدرت (HP/RPM): 93 اسب بخار در دور موتور 6000 دور در دقیقه\nحداکثر گشتاور (NM/RPM): 114 نیوتن متر در طیف دور موتوری 4500 دور در دقیقه\nجعبه دنده: 5 سرعته دستی\nسیستم فرمان: چرخ دنده شانه ای (Rack & Pinion)، کمک هیدرولیکی\nسیستم ترمز: جلو دیسک دو جداره عقب کاسه ای - مجهز به ترمز ضد قفل (A.B.S) چهار کاناله (تمامی چرخها)\nسیستم تعلیق: جلو، فنر حلقوی با ستون مک فرسون - عقب، فنر حلقوی با ستون مک فرسون و اتصالات مستقل\nحجم مخزن سوخت (لیتر): 45\nحداکثر سرعت (کیلومتر بر ساعت): 160 | 158\nسایز چرخها: مجهز به رینگ 14 اینچ آلومینیومی\nطول خودرو (میلی متر): 3965 | 4155\nعرض خودرو (میلی متر): 1650\nارتفاع خودرو (میلی متر): 1445 | 1465\nفاصله دو محور (میلی متر): 2400 | 2410\nوزن خالص (کیلوگرم): 1060 | 1100",
        "comfort_features": "گرم کن شیشه عقب\nسیستم کولر و تهویه مطبوع\nچراغ لادری\nصندلی عقب تاشو\nسنسور دنده عقب\nچراغ مه شکن جلو\nچراغ ترمز سوم\nچراغ جلو و عقب هالوژن\nآئینه های جانبی برقی\nسیستم رادیو پخش MP3/CD/USB با 6 بلندگو\nآنتن روی شیشه\nچراغ مطالعه\nکیسه هوای راننده و سرنشین جلو\nکمربند ایمنی سرنشین جلو و عقب\nسیستم هشدار دهنده باز بودن درب\nقفل ایمنی کودک\nترمز ABS+EBD\nفرمان هیدرولیک قابل تنظیم\nسیستم تنظیم ارتفاع چراغهای جلو\nقفل مرکزی به همراه ریموت کنترل\nرینگ آلومنیومی",
        "main_image_url": "https://kermanmotor.com/images/product/J3HB/J3-F.png",
        "front_image_url": "https://kermanmotor.com/images/product/J3HB/J3bc.png",
        "side_image_url": "",
        "rear_image_url": "",
        "dashboard_image_url": "",
        "interior_image_1_url": "",
        "interior_image_2_url": "",
        "catalogLinks": [
            {
                "label": "کاتالوگ",
                "url": "https://kermanmotor.com/files/Catalogue/J3HB/J3_catalogue.pdf"
            }
        ],
        "manualLinks": [
            {
                "label": "دفترچه راهنما",
                "url": "https://kermanmotor.com/files/Catalogue/J3HB/J3_warranty.pdf"
            }
        ],
        "view360Url": "",
        "videoLinks": []
    },
    {
        "slug": "j4",
        "brand": "JAC",
        "name": "JAC J4",
        "persianName": "جک J4",
        "aliases": [
            "jac j4",
            "j4",
            "جک j4",
            "جی 4",
            "جی ۴"
        ],
        "productPageUrl": "https://kermanmotor.com/products/j4",
        "technical_specs": "حجم موتور (سی سی): 1499\nاستاندارد آلایندگی: Euro V (یورو 5)\nحداکثر قدرت (HP/RPM): 103 اسب بخار در دور موتور 6000 دور در دقیقه\nحداکثر گشتاور (NM/RPM): 146 نیوتن متر در طیف دور موتوری 4500 دور در دقیقه\nسیستم انتقال قدرت: اتوماتیک با مکانیزم CVT\nسیستم فرمان: برقی (EPS)\nسیستم ترمز: جلو دیسک و عقب کاسه ای | چهار چرخ ها دیسکی\nسیستم تعلیق: جلو: مک فرسون مستقل عقب: بازو جناغی\nحجم مخزن سوخت (لیتر): 45\nحداکثر سرعت (کیلومتر بر ساعت): 180\nسایز چرخها: رینگ 15 اینچ آلومینیومی\nطول خودرو (میلی متر): 4335\nعرض خودرو (میلی متر): 1725\nارتفاع خودرو (میلی متر): 1505\nفاصله دو محور (میلی متر): 2560\nحجم صندوق عقب (لیتر): 550",
        "comfort_features": "کیسه هوای راننده و سرنشین جلو\nترمز ضد قفل ABS\nتوزیع الکترونیکی نیروی ترمز EBD\nکنترل فشار باد لاستیک ها TPMS\nسیستم ضد سرقت\nریموت با كنترل از راه دور\nقفل مركزی + دزدگیر\nقفل شدن اتوماتیك دربها\nسنسور پارك عقب\nسنسور نور (Auto light)\nچراغ های مه شکن جلو و عقب\nتنظیم ارتفاع چراغهای جلو\nچراغهای جلو مجهز به سیستم مشایعت تا درب منزل\nISOFIX\nروكش صندلی چرم\nشیشه های جانبی برقی\nشیشه بالابر راننده با قابلیت باز شدن بصورت تک لمسی\nآینه های جانبی برقی با گرمکن\nچراغ راهنما بر روی آینه های جانبی\nتنظیم دستی ارتفاع فرمان\nكامپیوتر سفری\nرادیو + CD + AUX + USB\n6 عدد بلندگو\nكنترل سیستم صوتی از روی فرمان\nكروز كنترل\nتنظیم نور صفحه كیلومتر\nعایق درب موتور\nچراغ دیلایت\nESP سیستم کنترل پایداری\nسیستم مولتی مدیا، MP5",
        "main_image_url": "https://kermanmotor.com/images/product/j4/430-j4.jpg",
        "front_image_url": "https://kermanmotor.com/images/product/J4/gal-1.jpg",
        "side_image_url": "https://kermanmotor.com/images/product/J4/gal-2.jpg",
        "rear_image_url": "https://kermanmotor.com/images/product/j4/670-j4.jpg",
        "dashboard_image_url": "https://kermanmotor.com/images/product/J4/370-j4.jpg",
        "interior_image_1_url": "",
        "interior_image_2_url": "",
        "catalogLinks": [
            {
                "label": "کاتالوگ",
                "url": "https://kermanmotor.com/files/Catalogue/J4/j4_catalogue.pdf"
            }
        ],
        "manualLinks": [
            {
                "label": "دفترچه راهنمای استفاده، گارانتی و خدمات",
                "url": "https://kermanmotor.com/files/Catalogue/J4/j4_warranty.pdf"
            }
        ],
        "view360Url": "https://jac-j4.optictour.ir/",
        "videoLinks": []
    },
    {
        "slug": "j5",
        "brand": "JAC",
        "name": "JAC J5",
        "persianName": "جک J5",
        "aliases": [
            "jac j5",
            "j5",
            "جک j5",
            "جی 5",
            "جی ۵"
        ],
        "productPageUrl": "https://kermanmotor.com/products/j5",
        "technical_specs": "حجم موتور (سی سی): 1834 | 1499\nاستاندارد آلایندگی: Euro IV (یورو 4)\nحداکثر قدرت (HP/RPM): 140 اسب بخار در دور موتور 6500 دور در دقیقه | 111 اسب بخار در دور موتور 5500 دور در دقیقه\nحداکثر گشتاور (NM/RPM): 165 نیوتن متر در طیف دور موتوری 5000 دور در دقیقه | 146 نیوتن متر در طیف دور موتوری 4000 دور در دقیقه\nجعبه دنده: 4 سرعته اتوماتیک جلو (Tip Tronic) | 5 سرعته دستی\nسیستم فرمان: چرخ دنده شانه ای (Rack & Pinion)، کمک هیدرولیکی\nسیستم ترمز: جلو دیسک دو جداره با قابلیت تهویه و خنک شونده، عقب دیسک - مجهز به ترمز ضد قفل (A.B.S) چهار کاناله (تمامی چرخها) – قابلیت توزیع هوشمند نیروی ترمزی بر حسب وزن و بار (E.B.D)\nسیستم تعلیق: جلو، فنر حلقوی با ستون مک فرسون – عقب فنر حلقوی و اتصال جناقی دوبل مستقل\nحجم مخزن سوخت (لیتر): 55\nحداکثر سرعت (کیلومتر بر ساعت): 175\nسایز چرخها: مجهز به رینگ 16 اینچ آلومینیومی\nطول خودرو (میلی متر): 4590\nعرض خودرو (میلی متر): 1765\nارتفاع خودرو (میلی متر): 1465\nفاصله دو محور (میلی متر): 2710\nوزن خالص (کیلوگرم): 1355 | 1315",
        "comfort_features": "کیسه هوای راننده و سرنشین جلو\nصندلی جلو با قابلیت تنظیم در 8 جهت\nتنظیم دستی پشت سری\nسیستم کنترل باد لاستیک ها TPMS\nکنترل سیستم پخش روی غربیلک فرمان\nسیستم خنک کننده روغن گیربکس اتوماتیک\nکمربند ایمنی سرنشینان جلو پیش کشنده\nکمربند ایمنی سرنشینان عقب\nکمربند ایمنی با تنظیم ارتفاع\nسیستم ضد سرقت\nقفل ایمنی کودک\nترمز ABS و EBD\nچراغ مه شکن جلو و عقب\nچراغ خطر لادری (چهار درب)\nرینگ اسپورت آلومینیومی\nچراغ جلو و عقب هالوژن\nشیششه بالابر جلو و عقب برقی\nآینه جانبی برقی\nصندلی و روکش فرمان چرمی\nسیستم رادیو پخش MP3/CD/USB با 4 باند\nتنظیم نور صفحه کیلومتر\nآنتن شیشه ای\nآینه جانبی دارای گرمکن\nتنظیم ارتفاع نور چراغ جلو\nفرمان هیدرولیک با قابلیت تنظیم ارتفاع\nسیستم تهویه مطبوع خودکار\nگرمکن شیشه عقب\nسنسور دنده عقب",
        "main_image_url": "https://kermanmotor.com/images/product/j5/j5-F.png",
        "front_image_url": "https://kermanmotor.com/images/product/J5/gal-1.jpg",
        "side_image_url": "https://kermanmotor.com/images/product/J5/gal-2.jpg",
        "rear_image_url": "https://kermanmotor.com/images/product/J5/gal-3.jpg",
        "dashboard_image_url": "https://kermanmotor.com/images/product/J5/gal-4.jpg",
        "interior_image_1_url": "https://kermanmotor.com/images/product/J5/gal-5.jpg",
        "interior_image_2_url": "https://kermanmotor.com/images/product/J5/gal-6.jpg",
        "catalogLinks": [
            {
                "label": "کاتالوگ",
                "url": "https://kermanmotor.com/files/Catalogue/J5/j5_catalogue.pdf"
            }
        ],
        "manualLinks": [
            {
                "label": "دفترچه راهنما",
                "url": "https://kermanmotor.com/files/Catalogue/J5/j5_warranty.pdf"
            }
        ],
        "view360Url": "",
        "videoLinks": []
    },
    {
        "slug": "j7",
        "brand": "KMC",
        "name": "KMC J7",
        "persianName": "کی ام سی J7",
        "aliases": [
            "kmc j7",
            "j7",
            "کی ام سی j7",
            "کی ام سی جی ۷",
            "کی ام سی جی 7"
        ],
        "productPageUrl": "https://kermanmotor.com/products/j7",
        "technical_specs": "حجم موتور (سی سی): 1500\nاستاندارد آلایندگی: Euro V (یورو 5)\nحداکثر قدرت (HP/RPM): 172 اسب بخار در دور موتور 5500 دور در دقیقه\nحداکثر گشتاور (NM/RPM): 280 نیوتن متر در طیف دور موتوری 1800 الی 3500 دور در دقیقه\nجعبه دنده: 6 سرعته اتوماتیک دو کلاچه DCT\nسیستم فرمان: برقی EPS\nسیستم ترمز: جلو و عقب دیسکی\nسیستم تعلیق: مک فرسون در جلو مالتی لینک در عقب\nحجم مخزن سوخت (لیتر): 55\nسایز چرخها: مجهز به رینگ 18 اینچ آلومینیومی - فینیش سیاه مات\nطول خودرو (میلی متر): 4780\nعرض خودرو (میلی متر): 1820\nارتفاع خودرو (میلی متر): 1492\nفاصله دو محور (میلی متر): 2770\nوزن خالص (کیلوگرم): 1485\nتعداد صندلی: 5",
        "comfort_features": "مجهز به 6 کیسه هوا (سرنشینان ، جلو ، جانبی و پرده ای )\nسیستم کنترل ایستایی در سربالایی HAC\nسیستم کنترل پایداری الکترونیکی ESC\nسیستم پایش فشار باد تایرها TPMS\nسیستم ترمز کمکی هیدرولیکی HBA\nسیستم کمکی ترمز اضطراری BOS\nسیستم کنترل کشش TCS\nروشن شدن چراغ های ترمز به صورت چشمک زن در هنگام ترمز ناگهانی\nترمز پارک برقی EPB\nدوربین 360 درجه\nسنسور پارک عقب\nسنسور باران\nقفل ایمنی کودک\nقفل مرکزی\nABS + EBD\nIMMOBILIZER\nAUTO HOLD\nISO FIX\nسانروف پانورامیک\nشیشه بالابر با قابلیت تشخیص مانع\nسیستم ورود بدون کلید KEYLESS\nاستارت دکمه ای STOP / START\nسیستم POWER WINDOW\nآینه های جانبی تا شونده برقی مجهز به گرمکن\nآینه های جانبی با تنظیم برقی مجهز به چراغ راهنما LED\nروشن شدن اتوماتیک چراغهای جلو AUTO LIGHT\nسیستم بدرقه و خوش آمدگویی چراغ های جلو و عقب\nشارژر وایرلس\nنمایشگر مرکزی 10،4 اینچی دیجیتالی مجهز به بلوتوث\nکروز کنترل\nگرمکن شیشه عقب\nپشت آمپر دیجیتال 7 اینچی با 3 حالت نمایش متفاوت گرافیکی\nقابلیت تنظیم حالت رانندگی ECO - SPORT\nچراغ مه شکن عقب\nفرمان چرمی با طرح مدرن D - CUT\nتنظیم برقی حرکت جلو ، عقب، ارتفاع و گرمکن صندلی راننده\nقابلیت تنظیم ارتفاع نور چراغ های جلو\nکنسول میانی مجهز به سردکن\nاهرم تعویض دنده با عملگر الکترونیکی\nقابلیت تنظیم راحتی فرمان در سه حالت STANDARD - COMFORT - SPORT\nاهرم تعویض دنده پشت فرمان\nآنتن بال کوسه ای\nصندوق عقب برقی با تشخیص مانع هنگام بسته شدن و تنظیم ارتفاع\nورودی های USB ردیف جلو و عقب\nدارای 8 بلندگو و خروجی 12 ولت ردیف جلو و صندوق عقب\nدریچه های تهویه مطبوع مختص سرنشیان عقب\nتهویه مطبوع اتوماتیک مجهز به فیلتر تصفیه هوا و به صورت تمام لمسی\nنور محیطی داخل کابین با قابلیت تغییر در چند رنگ\nچراغ های جلو مجهز به سیستم مشایعت تا درب منزل\nعایق حرارتی درب موتور\nکنسول جلو و زیر آرنجی ردیف عقب\nکلیدهای کنترل سیستم صوتی روی فرمان\nچراغ های جلو و عقب تمام LED",
        "main_image_url": "https://kermanmotor.com/images/product/j7/430-j7.jpg",
        "front_image_url": "https://kermanmotor.com/images/product/J7/gal-1.jpg",
        "side_image_url": "https://kermanmotor.com/images/product/J7/gal-2.jpg",
        "rear_image_url": "https://kermanmotor.com/images/product/J7/gal-4.jpg",
        "dashboard_image_url": "https://kermanmotor.com/images/product/J7/gal-5.jpg",
        "interior_image_1_url": "https://kermanmotor.com/images/product/J7/gal-6.jpg",
        "interior_image_2_url": "https://kermanmotor.com/images/product/j7/gal-7.jpg",
        "catalogLinks": [
            {
                "label": "کاتالوگ",
                "url": "https://kermanmotor.com/files/Catalogue/J7/J7_catalogue.pdf"
            }
        ],
        "manualLinks": [
            {
                "label": "دفترچه راهنمای استفاده، گارانتی و خدمات",
                "url": "https://kermanmotor.com/files/Catalogue/j7/J7_warranty.pdf"
            }
        ],
        "view360Url": "https://kerman-motor-j7.optictour.ir",
        "videoLinks": [
            {
                "title": "معرفي و آموزش خودرو KMC j7 قسمت اول",
                "url": "https://www.aparat.com/v/uim86s5"
            },
            {
                "title": "معرفي و آموزش خودرو KMC j7 قسمت دوم",
                "url": "https://www.aparat.com/v/hmxcs7r"
            },
            {
                "title": "معرفي و آموزش خودرو KMC J7 قسمت سوم",
                "url": "https://www.aparat.com/v/kbx4851"
            },
            {
                "title": "معرفي و آموزش خودرو KMC J7 قسمت چهارم",
                "url": "https://www.aparat.com/v/ifj2dj3"
            }
        ]
    },
    {
        "slug": "k7",
        "brand": "KMC",
        "name": "KMC K7",
        "persianName": "کی ام سی K7",
        "aliases": [
            "kmc k7",
            "k7",
            "کی ام سی k7",
            "کی ام سی کی ۷",
            "کی ام سی کی 7"
        ],
        "productPageUrl": "https://kermanmotor.com/products/k7",
        "technical_specs": "حجم موتور (سی سی): 1499\nاستاندارد آلایندگی: Euro V (یورو 5)\nحداکثر قدرت (HP/RPM): 171 اسب بخار در دور موتور 5500 دور در دقیقه - 161 اسب بخار در دور موتور 5500 دور در دقیقه (یورو 5)\nحداکثر گشتاور (NM/RPM): 251 نیوتن متر در طیف دور موتوری 1500 الی 4500 دور در دقیقه\nجعبه دنده: 6 سرعته اتوماتیک دو کلاچه DCT\nسیستم فرمان: برقی EPS\nسیستم ترمز: جلو دیسکی خنک شونده و عقب دیسکی\nسیستم تعلیق: جلو مک فرسون ، عقب مستقل (چند بازو)\nحجم مخزن سوخت (لیتر): 64\nحداکثر سرعت (کیلومتر بر ساعت): 160\nسایز چرخها: مجهز به رینگ 18 اینچ آلومینیومی - 235/60R18\nطول خودرو (میلی متر): 4776\nعرض خودرو (میلی متر): 1900\nارتفاع خودرو (میلی متر): 1760\nفاصله دو محور (میلی متر): 2750\nوزن خالص (کیلوگرم): 1735\nحجم صندوق عقب (لیتر): 1358-960\nتعداد صندلی: 5",
        "comfort_features": "مجهز به چهار کیسه هوا (سرنشینان جلو،جانبی)\nABS+EBD\nسیستم کنترل پایداری الکترونیکی ESC\nسیستم کنترل ایستایی در سربالایی HSA\nسیستم کنترل سرعت خودرو در سرپایینی HDC\nسیستم نیروی کمکی ترمز BAS\nترمز پارک برقی EPB\nAuto Hold\nسیستم جلوگیری از هرز گردی چرخ ها ESC\nسیستم پایش فشار باد تایرها TPMS\nسنسور پارک جلو و عقب\nدوربین 360 درجه\nایموبیلایزر Immobilizer\nISOFIX\nسانروف پانوراما\nریل سقفی\nسیستم ورود بدون کلید + استارت دکمه ای\nآنتن بال کوسه ای\nسنسور نور Auto Light\nچراغ های جلو مجهز به سیستم مشایعت تا درب منزل\nمجهز به سیستم Power Windows\nسیستم تک لمسی برای باز و بسته شدن تمامی شیشه ها\nشیشه بالابر با قابلیت تشخیص مانع در هنگام بسته شدن\nآینه های جانبی تاشونده اتوماتیک همراه با گرمکن\nآینه های جانبی یا تنظیم برقی و چراغ راهنما\nآینه وسط الکتروکرومیک\nبرف پاک کن شیشه عقب\nکلیدهای کنترلی روی غربیلک فرمان\nتنظیم غربیلک فرمان در دو جهت\nکامپیوتر سفری\nپشت آمپر تمام دیجیتال 12.3 اینچی\nتنظیم کننده نور صفحه کیلومتر\nتهویه مطبوع اتوماتیک دوگانه\nفیلتر تصفیه کننده هوای کابین\nدریچه های تهویه مطبوع برای سرنشینان عقب\nاهرم تعویض دنده با عملگر الکترونیکی\nدرب صندوق عقب برقی با قابلیت تنظیم ارتفاع\nچراغ های جلو و عقب LED\nچراغ های روشنایی در روز DayLight\nچراغ های مه شکن عقب\nصندلی چرمی\nتنظیم برقی صندلی راننده در 6 جهت\nتنظیم برقی صندلی شاگرد در 4 جهت\nتنظیم زاویه پشتی صندلی های ردیف دوم\nصندلی های ردیف دوم تا شونده 4:6\nکنسول میانی ردیف های جلو و عقب\nحافظه و ماساژور صندلی راننده\nسیستم پخش MP5 با نمایشگر 12،3 اینچی+ بلوتوث\nقابلیت اتصال تلفن همراه / iPod + GPS\nخروجی برق ردیف جلو ، ردیف عقب USB 5 ولتی\nسیستم باز شدن درب صندوق عقب با حسگر پا\nسیستم صوتی Infinity با 10 بلندگو\nکروز کنترل\nعایق درب موتور\nپرده کشویی صندوق عقب\nگرمکن و سردکن صندلی های جلو",
        "main_image_url": "https://kermanmotor.com/images/product/k7/430-k7.jpg",
        "front_image_url": "https://kermanmotor.com/images/product/K7/gal-1.jpg",
        "side_image_url": "https://kermanmotor.com/images/product/K7/gal-2.jpg",
        "rear_image_url": "https://kermanmotor.com/images/product/K7/gal-3.jpg",
        "dashboard_image_url": "https://kermanmotor.com/images/product/K7/gal-4.jpg",
        "interior_image_1_url": "https://kermanmotor.com/images/product/K7/gal-5.jpg",
        "interior_image_2_url": "https://kermanmotor.com/images/product/K7/gal-6.jpg",
        "catalogLinks": [
            {
                "label": "کاتالوگ",
                "url": "https://kermanmotor.com/files/Catalogue/K7/k7_catalogue.pdf"
            }
        ],
        "manualLinks": [
            {
                "label": "دفترچه راهنما",
                "url": "https://kermanmotor.com/files/Catalogue/K7/k7_warranty.pdf"
            }
        ],
        "view360Url": "",
        "videoLinks": [
            {
                "title": "سيستم پاور ويندوز خودروي KMC K7",
                "url": "https://www.aparat.com/video/video/embed/videohash/utCHk/vt/frame"
            },
            {
                "title": "ويژگي هاي شيشه هاي خودروي KMC K7",
                "url": "https://www.aparat.com/video/video/embed/videohash/J52SD/vt/frame"
            },
            {
                "title": "ويژگي هاي آيينه هاي خودروي KMC K7",
                "url": "https://www.aparat.com/video/video/embed/videohash/Gxuvf/vt/frame"
            },
            {
                "title": "گرمکن و سردکن صندلي هاي KMC K7",
                "url": "https://www.aparat.com/video/video/embed/videohash/ifrx0/vt/frame"
            },
            {
                "title": "سيستم صوتي خودروي KMC K7",
                "url": "https://www.aparat.com/video/video/embed/videohash/UtTzy/vt/frame"
            },
            {
                "title": "تهويه مطبوع اتوماتيک دوگانه خودروي KMC K7",
                "url": "https://www.aparat.com/video/video/embed/videohash/9U8u3/vt/frame"
            },
            {
                "title": "تنظيم فرمان برقي و کليدهاي چند منظوره / کروز کنترل",
                "url": "https://www.aparat.com/video/video/embed/videohash/JziKr/vt/frame"
            },
            {
                "title": "ويژگي هاي دسته دنده خودروي KMC K7",
                "url": "https://www.aparat.com/video/video/embed/videohash/DfP2c/vt/frame"
            },
            {
                "title": "صندوق عقب برقي و هوشمند خودروي KMC K7",
                "url": "https://www.aparat.com/video/video/embed/videohash/QjwlS/vt/frame"
            },
            {
                "title": "سيستم چراغ ها و روشنايي خودروي KMC K7",
                "url": "https://www.aparat.com/video/video/embed/videohash/NGng8/vt/frame"
            },
            {
                "title": "ويژگي صندلي هاي خودروي KMC K7",
                "url": "https://www.aparat.com/video/video/embed/videohash/pKS17/vt/frame"
            },
            {
                "title": "سنسور نور و سيستم مشايعت تا منزل خودروي KMC K7",
                "url": "https://www.aparat.com/video/video/embed/videohash/C7NHn/vt/frame"
            }
        ]
    },
    {
        "slug": "s3",
        "brand": "JAC",
        "name": "JAC S3",
        "persianName": "جک S3",
        "aliases": [
            "jac s3",
            "s3",
            "جک s3",
            "اس 3",
            "اس ۳"
        ],
        "productPageUrl": "https://kermanmotor.com/products/s3",
        "technical_specs": "حجم موتور (سی سی): 1590\nاستاندارد آلایندگی: Euro V (یورو 5)\nحداکثر قدرت (HP/RPM): 107 اسب بخار در دور موتور 6000 دور در دقیقه\nحداکثر گشتاور (NM/RPM): 155 نیوتن متر در طیف دور موتوری 3500 الی 4500 دور در دقیقه\nجعبه دنده: اتوماتیک با مکانیزم CVT\nسیستم فرمان: برقی EPS با قابلیت تنظیم ارتفاع\nسیستم ترمز: جلو و عقب دیسکی\nسیستم تعلیق: جلو: مک فرسون عقب: میل پیچشی نیمه مستقل\nحجم مخزن سوخت (لیتر): 45\nحداکثر سرعت (کیلومتر بر ساعت): 175\nسایز چرخها: رینگ 16 اینچ آلومینیومی\nطول خودرو (میلی متر): 4325\nعرض خودرو (میلی متر): 1765\nارتفاع خودرو (میلی متر): 1660\nفاصله دو محور (میلی متر): 2560\nوزن خالص (کیلوگرم): 1250",
        "comfort_features": "ایربگ راننده و سرنشین جلو\nكنترل فشار باد چرخ ها TPMS\nسنسور پارك عقب\nسان روف\nABS+EBD\nسیستم كنترل پایداری ESC\nترمز كمكی هیدورلیك HBA\nسیستم كنترل ایستایی در سر بالایی HAC\nDaylight\nچراغ های مه شکن جلو و عقب\nبرف پاک کن شیشه عقب\nروشن شدن اتوماتیك چراغ های جلو با توجه به نور محیط\nچراغ های جلو مجهز به سیستم مشایعت تا درب منزل\nآینه های جانبی با تنظیم برقی و گرمكن\nتنظیم سیستم صوتی از روی فرمان\nكامپیوتر سفری\nتهویه مطبوع اتوماتیك\nصندلی چرمی\nسیستم پخش MP5\nبلوتوث\nورودی AUX و USB\nورودی ipod\n6 بلندگو\nیربکس با قابلیت تیپ ترونیک (تعویض دنده در حالت دستی)\nسوکت پاور 12 ولت روی داشبورد",
        "main_image_url": "https://kermanmotor.com/images/product/s3/430-s3.jpg",
        "front_image_url": "https://kermanmotor.com/images/product/s3/gal-1.jpg",
        "side_image_url": "https://kermanmotor.com/images/product/s3/gal-2.jpg",
        "rear_image_url": "https://kermanmotor.com/images/product/s3/gal-3.jpg",
        "dashboard_image_url": "https://kermanmotor.com/images/product/s3/gal-4.jpg",
        "interior_image_1_url": "https://kermanmotor.com/images/product/s3/gal-5.jpg",
        "interior_image_2_url": "https://kermanmotor.com/images/product/s3/gal-6.jpg",
        "catalogLinks": [
            {
                "label": "کاتالوگ",
                "url": "https://kermanmotor.com/files/Catalogue/S3/s3_catalogue.pdf"
            }
        ],
        "manualLinks": [
            {
                "label": "دفترچه راهنما",
                "url": "https://kermanmotor.com/files/Catalogue/S3/s3_warranty.pdf"
            }
        ],
        "view360Url": "",
        "videoLinks": []
    },
    {
        "slug": "s5",
        "brand": "JAC",
        "name": "JAC S5",
        "persianName": "جک S5",
        "aliases": [
            "jac s5",
            "s5",
            "جک s5",
            "اس 5",
            "اس ۵"
        ],
        "productPageUrl": "https://kermanmotor.com/products/s5",
        "technical_specs": "حجم موتور (سی سی): 1997\nاستاندارد آلایندگی: Euro V (یورو 5)\nحداکثر قدرت (HP/RPM): 174 اسب بخار در دور موتور 5200 دور در دقیقه\nحداکثر گشتاور (NM/RPM): 265 نیوتن متر در طیف دور موتوری 2000 الی 4000 دور در دقیقه\nجعبه دنده: 6 سرعته اتوماتیک با مکانیزم DCT | 6 سرعته دستی\nسیستم فرمان: چرخ دنده شانه ای با کمک برقی\nسیستم ترمز: چهارچرخ دیسک و مجهز به سیستم ضدقفل برای هر چهارچرخ (ABS چهار کاناله)\nسیستم تعلیق: جلو: فنر حلقوی با ستون مک فرسون عقب:سیستم تعلیق مستقل (چند بازو)\nحجم مخزن سوخت (لیتر): 55\nحداکثر سرعت (کیلومتر بر ساعت): 180\nسایز چرخها: مجهز به رینگ 18 اینچ آلومینیومی\nطول خودرو (میلی متر): 4430\nعرض خودرو (میلی متر): 1840\nارتفاع خودرو (میلی متر): 1660\nفاصله دو محور (میلی متر): 2645\nوزن خالص (کیلوگرم): 1545 | 1505",
        "comfort_features": "سان روف\nآینه های جانبی برقی همراه با گرمکن\nآینه های جانبی تا شونده برقی\nروشن شدن اتوماتیک چراغ های جلو\nچراغ های مه شکن جلو و عقب\nچراغ های عقب LED\nتنظیم ارتفاع نور چراغ های جلو\nچراغ راهنما روی آینه\nدارای دیمر (تنظیم كننده نور صفحه كیلومتر)\nکامپیوتر سفری\nصندلی چرمی\nپوشش چرمی فرمان\nتنظیم ارتفاع صندلی راننده\nتظیم برقی صندلی راننده\nمموری صندلی راننده\nمجهز به گرمكن صندلی های جلو\nقفل ایمنی كودك\nمجهز به سیستم ISOFIX\nسیستم ضد سرقت\nسیستم ترمز ضد قفل ABS\nسیستم ترمز كمكی هیدرولیك HBA\nسیستم توزیع الكترونیكی نیروی ترمز EBD\nسیستم پایداری الكترونیكی ESC\nسیستم كنترل سرعت خودرو در سر پایینی HDC\nسیستم كنترل ایستایی در سر بالایی HAC\nترمز پارك برقی EPB\nکیسه هوا راننده و سرنشین جلو+ كیسه هوای جانبی جلو (4عدد)\nاخطاردهنده فشار باد چرخ ها\nفرمان برقی + Servomotor\nقابلیت تنظیم غربیلك فرمان در 2 جهت، تهویه مطبوع اتوماتیک دو کاناله\nسنسور پارك جلو و عقب\nدوربین دنده عقب\nسیستم پخش DVD با خروجی AUX و ورودی IPOD،USB\nبلوتوث\nدارای 6 بلندگو\nكلیدهای مولتی مدیا روی فرمان\nخروجی پاور 12ولت\nآنتن شیشه ای\nکنسول جلو و عقب\nشیشه Reflex\nچراغ های جلو مجهز به سیستم مشایعت تا درب منزل\nسنسور باران\nشیشه های جلو و عقب برقی گرمكن شیشه جلو\nاستارت دكمه ای\nسیستم ورود بدون كلید",
        "main_image_url": "https://kermanmotor.com/images/product/s5AT/S5-F.png",
        "front_image_url": "https://kermanmotor.com/images/product/S5AT/gal-1.jpg",
        "side_image_url": "https://kermanmotor.com/images/product/S5AT/gal-2.jpg",
        "rear_image_url": "https://kermanmotor.com/images/product/S5AT/gal-3.jpg",
        "dashboard_image_url": "https://kermanmotor.com/images/product/S5AT/gal-4.jpg",
        "interior_image_1_url": "https://kermanmotor.com/images/product/S5AT/gal-5.jpg",
        "interior_image_2_url": "https://kermanmotor.com/images/product/S5AT/gal-6.jpg",
        "catalogLinks": [
            {
                "label": "کاتالوگ S5 MT",
                "url": "https://kermanmotor.com/files/Catalogue/S5AT/s5_mt_catalogue.pdf"
            },
            {
                "label": "کاتالوگ S5 AT",
                "url": "https://kermanmotor.com/files/Catalogue/S5AT/s5_catalogue.pdf"
            }
        ],
        "manualLinks": [
            {
                "label": "دفترچه راهنما",
                "url": "https://kermanmotor.com/files/Catalogue/S5AT/s5_warranty.pdf"
            }
        ],
        "view360Url": "",
        "videoLinks": []
    },
    {
        "slug": "s5-1500",
        "brand": "JAC",
        "name": "JAC S5 TGDI",
        "persianName": "جک S5 نیوفیس (1500 توربو)",
        "aliases": [
            "jac s5 1500",
            "s5 1500",
            "s5 tgdi",
            "s5 new",
            "جک s5 نیو",
            "s5 نیوفیس",
            "جک s5 1500"
        ],
        "productPageUrl": "https://kermanmotor.com/products/s5-1500",
        "technical_specs": "حجم موتور (سی سی): 1499\nاستاندارد آلایندگی: Euro V (یورو 5)\nحداکثر قدرت (HP/RPM): 171 اسب بخار در دور موتور 5500 دور در دقیقه\nحداکثر گشتاور (NM/RPM): 251 نیوتن متر در طیف دور موتوری 1500 الی 4500 دور در دقیقه\nجعبه دنده: 6 سرعته اتوماتیک دو کلاچه DCT\nسیستم فرمان: چرخ دنده شانه ای\nسیستم ترمز: جلو و عقب دیسکی\nسیستم تعلیق: جلو: مک فرسون فنر پیچشی مستقل عقب:فنر پیچشی چند اتصاله نیمه مستقل\nحجم مخزن سوخت (لیتر): 55\nحداکثر سرعت (کیلومتر بر ساعت): 190\nسایز چرخها: 225 / 55 R 18 رینگ آلومینیومی\nطول خودرو (میلی متر): 4475\nعرض خودرو (میلی متر): 1840\nارتفاع خودرو (میلی متر): 1680\nفاصله دو محور (میلی متر): 2645\nوزن خالص (کیلوگرم): 1505",
        "comfort_features": "سانروف\nآینه های جانبی برقی همراه با گرمکن\nآینه های جانبی تا شونده برقی\nروشن شدن اتوماتیک چراغ های جلو\nچراغ های مه شکن جلو و عقب\nچراغ های عقب LED\nتنظیم ارتفاع نور چراغ های جلو\nچراغ راهنما روی آینه های جانبی\nچراغ روشنایی در روز DRL\nچراغ های جلو مجهز به سیستم مشایعت تا درب منزل\nدارای دیمر (تنظیم کننده نور صفحه کیلومتر)\nکامپیوتر سفری\nصندلی چرمی\nتریم داخلی دو رنگ\nتنظیم ارتفاع صندلی راننده\nتنظیم برقی صندلی راننده\nحافظه صندلی راننده\nمجهز به گرمکن صندلی های جلو\nقفل ایمنی کودک\nISOFIX\nسیستم ضد سرقت\nسیستم ترمز ضد قفل ABS\nسیستم ترمز کمکی هیدرولیکی HBA\nسیستم توزیع الکترونیکی نیروی ترمز EBD\nسیستم کنترل پایداری الکترونیکی ESC\nترمز پارک برقی EPB\nسیستم کنترل سرعت خودرو در سرپایینی HDC\nسیستم کنترل ایستایی در سر بال\nایی HAC\nکروز کنترل\nکیسه هوای راننده و سرنشین جلو+کیسه هوای جانبی جلو (4 عدد)\nسیستم پایش میزان باد تایرها TPMS\nفرمان برقی\nپوشش چرمی فرمان\nقابلیت تنظیم غربیلک فرمان در 2 جهت\nتهویه مطبوع اتوماتیک دوگانه در ردیف جلو\nسنسور پارک جلو و عقب\nدوربین دنده عقب\nسیستم پخش MP5 با وروردی AUX و IPOD و USB\nبلوتوث+GPS\nدارای 6 بلندگو\nکلیدهای مولتی مدیا روی فرمان\nآنتن شیشه ای\nکنسول جلو\nزیر آرنجی صندلی های ردیف عقب\nسنسور باران\nشیشه های جلو و عقب برقی\nگرمکن شیشه جلو\nاستارت دکمه ای\nسیستم ورود بدون کلید",
        "main_image_url": "https://kermanmotor.com/images/product/s5-TGDI/430-s5.jpg",
        "front_image_url": "https://kermanmotor.com/images/product/S5-TGDI/gal-1.jpg",
        "side_image_url": "https://kermanmotor.com/images/product/S5-TGDI/gal-2.jpg",
        "rear_image_url": "https://kermanmotor.com/images/product/S5-TGDI/gal-3.jpg",
        "dashboard_image_url": "https://kermanmotor.com/images/product/S5-TGDI/gal-4.jpg",
        "interior_image_1_url": "https://kermanmotor.com/images/product/S5-TGDI/gal-5.jpg",
        "interior_image_2_url": "https://kermanmotor.com/images/product/S5-TGDI/gal-6.jpg",
        "catalogLinks": [
            {
                "label": "کاتالوگ",
                "url": "https://kermanmotor.com/files/Catalogue/S5-TGDI/s5_catalogue.pdf"
            }
        ],
        "manualLinks": [
            {
                "label": "دفترچه راهنما",
                "url": "https://kermanmotor.com/files/Catalogue/S5-TGDI/s5_warranty.pdf"
            }
        ],
        "view360Url": "",
        "videoLinks": []
    },
    {
        "slug": "sr3",
        "brand": "KMC",
        "name": "KMC SR3",
        "persianName": "کی ام سی SR3",
        "aliases": [
            "kmc sr3",
            "sr3",
            "اس آر 3",
            "اس آر ۳"
        ],
        "productPageUrl": "https://kermanmotor.com/products/sr3",
        "technical_specs": "حجم موتور (سی سی): 1600\nحداکثر قدرت (hp/RPM): 107 اسب بخار در دور موتور6000 دور بر دقیقه\nحداکثر گشتاور (Nm/RPM): 150 نیوتن متر در دور موتور 3500 دور بر دقیقه\nجعبه دنده: اتوماتیک از نوع CVT\nسیستم فرمان: برقی EPS\nسیستم ترمز: جلو و عقب دیسکی\nسیستم تعلیق: مک فرسون (Macpherson) در جلو / نیمه مستقل میل پیچشی در عقب\nسایز چرخها: مجهز به رینگ 16 اینچی آلومینیومی\nطول (mm): 4345\nعرض (mm): 1765\nارتفاع (mm): 1640\nفاصله دو محور (mm): 2560\nوزن خالص (kg): 1290",
        "comfort_features": "سیستم پایش فشار باد تایرها (TPMS)\nمجهز به 4 کیسه هوا (سرنشینان جلو و جانبی)\nسیستم پایش فشار باد تایرها TPMS\nسیستم ضد سرقت Immobilizer\nABS + EBD\nسیستم کنترل پایداری الکترونیکی ESC\nسیستم کنترل ایستایی در سربالایی HAC\nسنسور پارک جلو و عقب\nدوربین دنده عقب به همراه خطوط متحرک راهنمای پارک\nقفل مرکزی\nISOFIX\nسیستم تهویه مطبوع اتوماتیک\nقابلیت تنظیم دستی صندلی راننده در 6 جهت\nقابلیت تنظیم دستی صندلی سرنشین جلو در 4 جهت\nقابلیت تنظیم حالت رانندگی Normal - Sport - Snow\nگرمکن صندلی های ردیف جلو\nروکش صندلی چرمی\nکنسول جلو و زیر آرنجی ردیف عقب\nسیستم تک لمسی برای باز و بسته شدن تمامی شیشه ها\nآنتن بال کوسه ای\nهشدار نبستن کمربندهای کلیه سرنشین ها\nسانروف مجهز به سیستم Power Sunroof\nسیستم ورود بدون کلید + استارت دکمه ای\nچراغ های جلو LED\nچراغ های جلو مجهز به سیستم مشایعت تا درب منزل\nچراغ های مه شکن عقب\nروشن شدن اتوماتیک چراغ های جلو AUTO LIGHT\nچراغ روشنایی در روز DAY LIGHT\nآینه های جانبی تاشونده برقی همراه با گرمکن\nآینه های جانبی با تنظیم برقی مجهز به راهنمای LED\nقابلیت تنظیم غربیلک فرمان در 2 جهت\nکلیدهای کنترل سیستم صوتی روی غربیلک فرمان\nکروز کنترل\nباز و بسته شدن شیشه ها از طریق ریموت کنترل (Power Windows)\nنمایشگر مرکزی 10.23 اینچی لمسی + بلوتوث + USB\nمجهز به Andrroid Auto و Apple Car Play\nورودی های USB ردیف جلو و عقب\n2 خروجی برق 12 ولت (ردیف جلو و صندوق عقب)\nدارای 6 بلندگو",
        "main_image_url": "https://kermanmotor.com/images/product/SR3/670.634-SR3-2.jpg",
        "front_image_url": "https://kermanmotor.com/images/product/SR3/gal-1.jpg",
        "side_image_url": "https://kermanmotor.com/images/product/SR3/gal-2.jpg",
        "rear_image_url": "https://kermanmotor.com/images/product/SR3/gal-3.jpg",
        "dashboard_image_url": "https://kermanmotor.com/images/product/SR3/gal-4.jpg",
        "interior_image_1_url": "https://kermanmotor.com/images/product/SR3/gal-5.jpg",
        "interior_image_2_url": "https://kermanmotor.com/images/product/SR3/gal-6.jpg",
        "catalogLinks": [
            {
                "label": "کاتالوگ",
                "url": "https://kermanmotor.com/files/Catalogue/SR3/SR3.pdf"
            }
        ],
        "manualLinks": [
            {
                "label": "دفترچه راهنمای استفاده، گارانتی و خدمات",
                "url": "https://kermanmotor.com/files/Catalogue/SR3/SR3_warranty.pdf"
            }
        ],
        "view360Url": "https://kerman-motor-sr3.optictour.ir/",
        "videoLinks": [
            {
                "title": "بررسي ظاهر خودرو SR3 و چراغ‌ها",
                "url": "https://www.aparat.com/v/hcetc7x"
            },
            {
                "title": "فضاي داخلي و تغييرات نماي عقب خودرو SR3",
                "url": "https://www.aparat.com/v/bah68sn"
            },
            {
                "title": "ابعاد و اندازه فضاي داخلي خودرو KMC SR3",
                "url": "https://www.aparat.com/v/nzs55eb"
            },
            {
                "title": "سيستم بدون کليد و فرمان برقي در خودرو KMC SR3",
                "url": "https://www.aparat.com/v/mgbsh52"
            },
            {
                "title": "موتور و گيربکس خودرو KMC SR3",
                "url": "https://www.aparat.com/v/hvj34tv"
            },
            {
                "title": "آينه هاي جانبي KMC SR3",
                "url": "https://www.aparat.com/v/wei19jp"
            }
        ]
    },
    {
        "slug": "sr6",
        "brand": "KMC",
        "name": "KMC SR6",
        "persianName": "کی ام سی SR6",
        "aliases": [
            "kmc sr6",
            "sr6",
            "اس آر 6",
            "اس آر ۶"
        ],
        "productPageUrl": "https://kermanmotor.com/products/sr6",
        "technical_specs": "حجم موتور (سی سی): 1500سی سی مجهز به سیستم توربو شارژ و پاشش مستقیم سوخت(TGDI)\nحداکثر قدرت: 171/5 hp\nحداکثر گشتاور: 280 Nm\nحداکثر سرعت: 180 Km/h\nاستاندارد آلایندگی: EURO V (یورو 5)\nگیربکس: 6 سرعته اتوماتیک دو کلاچه DCT\nفرمان: مجهز به سیستم فرمان برقی EPS\nسیستم ترمز: جلو و عقب دیسکی\nسیستم تعلیق: جلو MacPherson / سیستم تعلیق عقب مولتی لینک Multi-link\nسایز چرخها: رینگ های 18 اینچی آلومینیومی 235/55R18\nطول (mm): 4605\nعرض (mm): 1890\nارتفاع (mm): 1700\nفاصله دو محور (mm): 2720\nوزن خالص (kg): 1590\nوزن ناخالص (kg): 2015\nتعداد سرنشین: 5 نفر\nحجم باک: 55 L\nحجم صندوق عقب: 490 L",
        "comfort_features": "کروز کنترل\nعملگر تعویض دنده الکترونیکی\nسانروف پانورامیک به همراه پرده برقی\nشارژر بی سیم تلفن همراه\nسیستم ورود بدون کلید + استارت دکمه ای\nباز و بسته شدن شیشه ها از طریق ریموت کنترل\nچهار شیشه برقی با قابلیت تک لمسی و تشخیص مانع\nسیستم مشایعت تا درب منزل\nسیستم خوش آمد گویی چراغ های جلو و عقب\nسیستم چراغ های جلو LED\nچراغ روشنایی در روز\nمه شکن عقب\nروشن و خاموش شدن اتوماتیک چراغ های جلو Auto Light\nتنظیم کننده ارتفاع چراغ های جلو\nآینه های جانبی تا شونده برقی مجهز به گرمکن\nآینه های جانبی با تنظیم برقی مجهز به چراغ راهنما LED\nحافظه آینه های جانبی\nآینه وسط الکتروکرومیک\nسنسور باران\nبرف پاک کن ژله ای جلو و عقب\nکامپیوتر سفری\nکلیدهای کنترل سیستم صوتی روی غربیلک فرمان\nقابلیت تنظیم فرمان در 2 جهت\nاهرم تعویض دنده پشت فرمان\nچراغ های مطالعه ردیف جلو و عقب با لامپ LED\nروکش چرمی صندلی ها و غربیلک فرمان\nصندلی راننده با تنظیم برقی در 6 جهت به همراه تنظیم گودی کمر در 4 جهت\nصندلی سرنشین جلو با تنظیم برقی در 4 جهت\nگرمکن صندلی های ردیف جلو با قابلیت تنظیم دما\nحافظه صندلی راننده\nقابلیت تاشوندگی صندلی های ردیف عقب\nکنسول میانی ردیف جلو مجهز به سردکن (Cool Box)\nزیر آرنجی ردیف عقب\nگرمکن شیشه عقب\nسیستم تهویه مطبوع اتوماتیک دوگانه\nدریچه های تهویه مطبوع سرنشینان عقب\nصندوق عقب برقی مجهز به حسگر برخورد با مانع\nنمایشگر میانی مجهز به بلوتوث + رادیو\nخروجی USB + خروجی برق 12 ولت ردیف جلو\n8 بلندگو\nنور محیطی داخل کابین با قابلیت تنظیم در چند رنگ\nآنتن بال کوسه ای\nکاور روی موتور\nجک بادی درب موتور\nمجهز به 6 کیسه هوا (سرنشینان جلو، جانبی و پرده ای)\nABS+EBD\nسیستم کنترل ایستایی در سربالایی HAC\nسیستم کنترل پایداری الکترونیکی ESC\nسیستم پایش فشار باد تایرها TPMS\nسیستم ترمز کمکی هیدرولیکی HBA\nسیستم کمکی ترمز BOS\nسیستم کنترل کشش TCS\nسیستم تشخیص رادار نقطه کور BSD\nترمز پارک برقی EPB + اتوهلد Auto Hold\nسنسور پارک جلو و عقب\nدوربین °360\nایموبلایزر\nکمربندهای ایمنی 3 نقطه ای",
        "main_image_url": "https://kermanmotor.com/images/product/SR6/370-390-1.jpg",
        "front_image_url": "https://kermanmotor.com/images/product/SR6/370-390-2.jpg",
        "side_image_url": "https://kermanmotor.com/images/product/SR6/370-390-3.jpg",
        "rear_image_url": "https://kermanmotor.com/images/product/SR6/G1-1800-1200.png",
        "dashboard_image_url": "https://kermanmotor.com/images/product/SR6/G2-1800-1200.png",
        "interior_image_1_url": "https://kermanmotor.com/images/product/SR6/G3-1800-1200.png",
        "interior_image_2_url": "https://kermanmotor.com/images/product/SR6/G4-1800-1200.png",
        "catalogLinks": [],
        "manualLinks": [
            {
                "label": "دفترچه راهنمای استفاده، گارانتی و خدمات",
                "url": "https://kermanmotor.com/files/Catalogue/SR6/SR6_warranty.pdf"
            }
        ],
        "view360Url": "",
        "videoLinks": []
    },
    {
        "slug": "t8",
        "brand": "KMC",
        "name": "KMC T8",
        "persianName": "کی ام سی T8",
        "aliases": [
            "kmc t8",
            "t8",
            "کی ام سی t8",
            "تی 8",
            "تی ۸"
        ],
        "productPageUrl": "https://kermanmotor.com/products/t8",
        "technical_specs": "حجم موتور (سی سی): 1997\nاستاندارد آلایندگی: Euro V (یورو 5)\nحداکثر قدرت (HP/RPM): 174 اسب بخار در دور موتور 5000 دور در دقیقه\nحداکثر گشتاور (NM/RPM): 290 نیوتن متر در طیف دور موتوری 1800 الی 4000 دور در دقیقه\nجعبه دنده: 6 سرعته دستی\nسیستم فرمان: هیدرولیکی\nسیستم ترمز: جلو و عقب دیسکی\nسیستم تعلیق: جلو:مستقل از نوع جناقی دوبل با فنر مارپیچ عقب:غیر مستقل از نوع فنر تخت\nحجم مخزن سوخت (لیتر): 76\nحداکثر سرعت (کیلومتر بر ساعت): 150\nسایز چرخها: مجهز به رینگ 18 اینچ آلومینیومی\nطول خودرو (میلی متر): 5325\nعرض خودرو (میلی متر): 1880\nارتفاع خودرو (میلی متر): 1830\nفاصله دو محور (میلی متر): 3090\nوزن خالص (کیلوگرم): 1965\nوزن بار مجاز (کیلوگرم): 840\nنوع اتاق: دو کابین",
        "comfort_features": "صندلی کمک راننده با تنظیم دستی در 4 جهت\nشیشه بالابر برقی Power Window\nگرمکن شیشه عقب\nتهویه مطبوع دستی\nرکاب جانبی\nچراغ روشنایی در روز\nتریم داخلی مشکی\nسیستم پخش MP5 با ورودی USB\nدارای 6 بلندگو\nBluetooth\nعایق درب موتور\nجک بادی نگهدارنده درب موتور\nکروز کنترل\nسیستم ورود بدون کلید\nاستارت دکمه ای\nاتولایت\nتنظیم ارتفاع نور چراغ های جلو\nچراغ های جلو زنون\nچراغ های عقب LED\nمه شکن جلو و عقب\nآینه های جانبی با تنظیم برقی و دارای گرمکن\nفرمان هیدرولیکی با پوشش چرمی\nقابلیت تنظیم غربیلک فرمان در دو جهت\nکلیدهای کنترل سیستم صوتی روی فرمان\nتنظیم کننده نور صفحه کیلومتر\nکامپیوتر سفری\nصندلی چرمی\nصندلی راننده با تنظیم دستی در 6 جهت\nسیستم ترمر ضد قفل ABS\nسیستم توزیع الکترونیکی نیروی ترمز EBD\nسیستم کمکی ترمز اظطراری BOS\nسیستم کنترل ایستایی در سربالایی HAC\nسیستم ترمز کمکی هیدرولیکی HBA\nسیستم کنترل کشش ESC\nسیستم کنترل دینامیکی خودرو VDC\nسیستم کنترل پایداری الکترونیکی ESC\nسیستم کنترل فشار باد تایرها TPMS\nکیسه هوای راننده و سرنشین جلو\nقفل مرکزی و قفل خودکار\nسیستم ضد سرقت\nقفل ایمنی کودک\nسنسور پارک عقب\nدوربین دنده عقب",
        "main_image_url": "https://kermanmotor.com/images/product/T8/430-t8.jpg",
        "front_image_url": "https://kermanmotor.com/images/product/T8/gal-1.jpg",
        "side_image_url": "https://kermanmotor.com/images/product/T8/gal-2.jpg",
        "rear_image_url": "https://kermanmotor.com/images/product/T8/gal-3.jpg",
        "dashboard_image_url": "https://kermanmotor.com/images/product/T8/gal-4.jpg",
        "interior_image_1_url": "https://kermanmotor.com/images/product/T8/gal-5.jpg",
        "interior_image_2_url": "https://kermanmotor.com/images/product/T8/gal-6.jpg",
        "catalogLinks": [
            {
                "label": "کاتالوگ",
                "url": "https://kermanmotor.com/files/Catalogue/T8/t8_catalogue.pdf"
            }
        ],
        "manualLinks": [
            {
                "label": "دفترچه راهنمای استفاده، گارانتی و خدمات",
                "url": "https://kermanmotor.com/files/Catalogue/T8/t8_warranty.pdf"
            }
        ],
        "view360Url": "https://kerman-motor-t8.optictour.ir/",
        "videoLinks": [
            {
                "title": "مقدمه",
                "url": "https://www.aparat.com/video/video/embed/videohash/M64ZF/vt/frame"
            },
            {
                "title": "چراغ ها",
                "url": "https://www.aparat.com/video/video/embed/videohash/5Qrnu/vt/frame"
            },
            {
                "title": "ايمني",
                "url": "https://www.aparat.com/video/video/embed/videohash/eImGl/vt/frame"
            },
            {
                "title": "مولتي مديا، سيستم تهويه مطبوع و محفظه زير صندلي عقب",
                "url": "https://www.aparat.com/video/video/embed/videohash/JCUKi/vt/frame"
            },
            {
                "title": "سيستم ورود بدون کليد",
                "url": "https://www.aparat.com/video/video/embed/videohash/KIMaw/vt/frame"
            },
            {
                "title": "سرويس‌ها و امداد",
                "url": "https://www.aparat.com/video/video/embed/videohash/hU9AM/vt/frame"
            },
            {
                "title": "موتور و نگهداري",
                "url": "https://www.aparat.com/video/video/embed/videohash/ncNMl/vt/frame"
            },
            {
                "title": "فناوري‌هاي مديريت حرکت",
                "url": "https://www.aparat.com/video/video/embed/videohash/VP9jX/vt/frame"
            },
            {
                "title": "زاويه ورود و خروج، بارمجاز، سيستم تعليق",
                "url": "https://www.aparat.com/video/video/embed/videohash/ADf8j/vt/frame"
            },
            {
                "title": "سيستم چهارچرخ",
                "url": "https://www.aparat.com/video/video/embed/videohash/q0SFW/vt/frame"
            },
            {
                "title": "کروز کنترل و سيستم‌هاي کمکي پارک",
                "url": "https://www.aparat.com/video/video/embed/videohash/2J3bo/vt/frame"
            }
        ]
    },
    {
        "slug": "t9",
        "brand": "KMC",
        "name": "KMC T9",
        "persianName": "کی ام سی T9",
        "aliases": [
            "kmc t9",
            "t9",
            "کی ام سی t9",
            "تی 9",
            "تی ۹"
        ],
        "productPageUrl": "https://kermanmotor.com/products/t9",
        "technical_specs": "ترمز پارک: برقی\nحجم موتور: 2000 سی سی\nتکنولوژی موتور: توربو شارژ با پاشش مستقیم سوخت\nحداکثر قدرت موتور: 221\nحداکثر گشتاور موتور: 390\nاستاندارد آلایندگی: یورو 5\nگیربکس: 8 سرعته اتوماتیک\nحداکثر سرعت: 150 کیلومتر بر ساعت\nنوع فرمان: برقی\nسیستم ترمز جلو و عقب: دیسکی\nسیستم تعلیق جلو: مستقل از نوع جناغی با فنر مارپیچ\nسیستم تعلیق عقب: غیر مستقل از نوع فنر تخت\nطول خودرو: 5330 میلی متر\nعرض خودرو: 1965 میلی متر\nارتفاع خودرو: 1880 میلی متر\nفاصله دو محور: 3110 میلی متر\nحداکثر فاصله از سطح زمین: 209 میلی متر\nوزن خالص: 1970 کیلوگرم\nحجم مخزن سوخت: 74 لیتر\nطول فضای بار: 1520 میلی متر\nعرض فضای بار: 1590 میلی متر\nارتفاع فضای بار: 470 میلی متر\nوزن قابل حمل: 840 کیلوگرم",
        "comfort_features": "کیسه هوا: 6\nABS+ EBD\nسیستم کنترل پایداری ESC\nسیستم کنترل ایستایی در سر بالایی HAC\nسیستم ترمز کمکی هیدرولیکی HBA\nسیستم کنترل کشش TCS\nسیستم کنترل دینامیکی خودرو VDC\nسیستم کمکی ترمز اضطراری BOS\nسیستم پایش فشار باد تایرها TPMS\nقفل ایمنی کودک\nایزوفیکس\nAuto Hold\nسنسور پارک عقب\nسنسور پارک جلو\nدوربین 360\nدوربین دنده عقب\nسنسور باران\nسانروف با قابلیت تشخیص مانع\nباز شدن تمامی شیشه ها به صورت تک لمسی با قابلیت تشخیص مانع\nسیستم پاور سانروف و شیشه ها\nآینه های جانبی تاشونده برقی\nآینه های جانبی با تنظیم برقی، گرمکن و راهنمای LED\nتکنولوژی LED در چراغ های جلو\nچراغ های عقب تمام LED\nچراغ مه شکن جلو و عقب\nروشن شدن اتوماتیک چراغ ها Auto Light\nقابلیت تنظیم ارتفاع نور چراغ های جلو\nسیستم ورود بدون کلید\nاستارت دکمه ای\nچراغ های مطالعه ردیف جلو و عقب LED\nپشت آمپر: دیجیتال 7 اینچی با دو حالت نمایش متفاوت گرافیکی\nکلیدهای کنترل سیستم صوتی روی فرمان\nتنظیم کننده نور صفحه کیلومتر\nقابلیت تنظیم ارتفاع فرمان در 2 جهت\nفرمان چرمی با طرح مدرن D-Cut\nقابلیت تنظیم راحتی فرمان در 3 حالت Standard - Comfort - Sport\nکنسول میانی مجهز به سردکن\nروکش صندلی چرمی\nتنظیم برقی صندلی راننده در 6 جهت\nتنظیم برقی صندلی شاگرد در 4 جهت\nگرمکن صندلی های ردیف جلو\nتهویه مطبوع اتوماتیک\nدریچه های تهویه مطبوع جهت سرنشینان ردیف عقب\nخروجی برق 220 ولت ردیف عقب\nنمایشگر مرکزی: 10.4 اینچی مجهز به بلوتوث\nکروز کنترل\nشارژر وایرلس\nتعداد بلندگو\nورودی های USB ردیف جلو\nکنسول زیر آرنجی ردیف دوم\nچراغ های جلو مجهز به سیستم مشایعت تا درب منزل\nقابلیت تنظیم حالت رانندگی Snow, Eco, Sport\nرکاب جانبی\nجک بادی نگهدارنده درب موتور\nآینه وسط الکتروکرومیک برقی\nنور محیطی داخل کابین با قابلیت تغییر در چند رنگ\n4 سیلندر، 16 سوپاپ\nدو دیفرانسیل همراه با قفل دیفرانسیل\nابعاد چرخ ها: 265/60/R18\nحداکثر شیب پیمایی: 30 درجه\nزاویه تقرب: 27 درجه\nزاویه ترک: 23 درجه\nدو کابین\nتعداد سرنشین: 5",
        "main_image_url": "https://kermanmotor.com/images/product/T9/430-t9.jpg",
        "front_image_url": "https://kermanmotor.com/images/product/T9/gal-1.jpg",
        "side_image_url": "https://kermanmotor.com/images/product/T9/gal-2.jpg",
        "rear_image_url": "https://kermanmotor.com/images/product/T9/gal-3.jpg",
        "dashboard_image_url": "https://kermanmotor.com/images/product/T9/gal-4.jpg",
        "interior_image_1_url": "https://kermanmotor.com/images/product/T9/gal-5.jpg",
        "interior_image_2_url": "https://kermanmotor.com/images/product/T9/gal-7.jpg",
        "catalogLinks": [
            {
                "label": "کاتالوگ",
                "url": "https://kermanmotor.com/files/Catalogue/T9/t9_catalogue.pdf"
            }
        ],
        "manualLinks": [
            {
                "label": "دفترچه راهنمای استفاده، گارانتی و خدمات",
                "url": "https://kermanmotor.com/files/Catalogue/T9/T9_warranty.pdf"
            }
        ],
        "view360Url": "https://kerman-motor-t9.optictour.ir/",
        "videoLinks": []
    },
    {
        "slug": "x5",
        "brand": "KMC",
        "name": "KMC X5",
        "persianName": "کی ام سی X5",
        "aliases": [
            "kmc x5",
            "x5",
            "کی ام سی x5",
            "ایکس 5",
            "ایکس ۵"
        ],
        "productPageUrl": "https://kermanmotor.com/products/x5",
        "technical_specs": "حجم موتور (سی سی): 1499\nاستاندارد آلایندگی: Euro V (یورو 5)\nحداکثر قدرت (HP/RPM): 172 اسب بخار در دور موتور 5500 دور در دقیقه\nحداکثر گشتاور (NM/RPM): 280 نیوتن متر در طیف دور موتوری 1800 الی 3500 دور در دقیقه\nجعبه دنده: 6 سرعته اتوماتیک دو کلاچه DCT\nسیستم فرمان: برقی EPS\nسیستم ترمز: جلو دیسکی خنک شونده و عقب دیسکی\nسیستم تعلیق: مک فرسون (MacPherson) در جلو / نیمه مستقل چند اتصالی در عقب\nحجم مخزن سوخت (لیتر): 55\nسایز چرخها: مجهز به رینگ 18 اینچ آلومینیومی دو رنگ\nطول خودرو (میلی متر): 4505\nعرض خودرو (میلی متر): 1850\nارتفاع خودرو (میلی متر): 1698\nفاصله دو محور (میلی متر): 2660\nوزن خالص (کیلوگرم): 1560\nحجم صندوق عقب (لیتر): 485\nتعداد صندلی: 5",
        "comfort_features": "چراغ های جلو وعقب LED\nچراغ های مه شکن عقب\nصندلی چرمی\nتنظیم برقی صندلی راننده در 6 جهت\nتنظیم دستی صندلی شاگرد در 4 جهت\nصندلی های ردیف عقب تا شونده 4:6\nکنسول میانی ردیف های جلو و عقب\nسیستم پخش MP5 با نمایشگر 12.8 اینچی + بلوتوث + USB\nقابلیت اتصال تلفن همراه Carplay + Andriod Auto\nخروجی برق ردیف جلو 12 ولت + 5 ولت\nخروجی برق ردیف عقب 5 ولت ( 2 عدد)\n10اسپیکر + 1ساب ووفر\nعایق درب موتور\nگرمکن صندلی های جلو\nحافظه صندلی راننده با قابلیت تنظیم گودی کمر در 4 جهت\nچراغ مطالعه جلو LED\nچراغ های مطالعه ردیف دوم LED\nچراغ صندوق عقب هالوژن\nفرمان چرمی با طرح مدرن D – CUT\nکنسول میانی مجهز به سرد کن\nصندلی راننده مجهز به سیستم Easy Access\nنورپردازی داخل بلند گوهای جلو\nWelcome Sound\nمجهز به چهار کیسه هوا\nABS+EBD\nسیستم کنترل پایداری الکترونیکی ESC\nسیستم کنترل ایستایی در سربالایی HAC\nسیستم ترمز کمکی هیدرولیکی HBA\nسیستم کمکی ترمز اضطراری BOS\nسیستم کنترل کشش TCS\nسیستم فشار باد تایرها TPMS\nترمز پارک برقی EPB\nاتوهلد Auto Hold\nاهرم تعویض دنده با عملگر الکترونیکی\nچراغ های روشنایی در روز (Day Light)\nسنسور پارک عقب\nدوربین 360 درجه\nISOFIX\nImmobilizer\nهشدار نبستن کمربند برای کلیه سرنشینان\nکمربند ایمنی سه نقطه ای برای کلیه سرنشینان\nکمربند ایمنی جلو پیش کشنده\nقابلیت تنظیم ارتفاع کمربندهای ایمنی ردیف جلو\nقفل مرکزی درب ها\nقفل کودک\nهشدار چشمک زن چراغ عقب در هنگام ترمز ناگهانی ESS\nریل سقفی\nکروز کنترل\nسنسور باران\nآنتن بال کوسه ای\nسنسور نور (Auto Light)\nسانروف پانارومیک به همراه پرده برقی\nسیستم ورود بدون کلید + استارت دکمه ای\nچراغ های جلو مجهز به سیستم مشایعت تا درب منزل\nمجهز به سیستم Power Windows\nمجهز به سیستم Power Sunroof با قابلیت تشخیص مانع\nسیستم تک لمسی برای باز و بسته شدن تمامی شیشه ها با قابلیت تشخیص مانع\nآینه های جانبی تاشونده اتوماتیک همراه با گرمکن\nآینه های جانبی با تنظیم برقی مجهز به راهنمای LED\nحافظه آینه های جانبی (متصل به صندلی ها)\nکلیدهای کنترلی روی غربیلک فرمان\nتنظیم غربیلک فرمان در دو جهت\nکامپیوتر سفری\nپشت آمپر دیجیتال 7 اینچی\nقابلیت تنظیم نور صفحه کیلومتر به صورت لمسی\nقابلیت تنظیم ارتفاع نور چراغ های جلو\nتنطیم تهویه مطبوع الکتریکی بصورت لمسی\nدریچه های تهویه مطبوع برای سرنشنان عقب",
        "main_image_url": "https://kermanmotor.com/images/product/X5/430-X5.jpg",
        "front_image_url": "https://kermanmotor.com/images/product/X5/670-X5.jpg",
        "side_image_url": "https://kermanmotor.com/images/product/X5/370-x5.jpg",
        "rear_image_url": "",
        "dashboard_image_url": "",
        "interior_image_1_url": "",
        "interior_image_2_url": "",
        "catalogLinks": [
            {
                "label": "کاتالوگ",
                "url": "https://kermanmotor.com/files/Catalogue/X5/X5_catalogue1.pdf"
            },
            {
                "label": "کاتالوگ دفترچه ای",
                "url": "https://kermanmotor.com/files/Catalogue/X5/X5_catalogue.pdf"
            }
        ],
        "manualLinks": [
            {
                "label": "دفترچه راهنمای استفاده، گارانتی و خدمات",
                "url": "https://kermanmotor.com/files/Catalogue/X5/X5_warranty.pdf"
            }
        ],
        "view360Url": "https://kerman-motor-x5.optictour.ir/",
        "videoLinks": [
            {
                "title": "معرفي خودرو",
                "url": "https://www.aparat.com/v/xvv5j61"
            },
            {
                "title": "معرفي قطعات و کيسه هوا",
                "url": "https://www.aparat.com/v/wuu7k6t"
            },
            {
                "title": "علائم هشدار و فرمان",
                "url": "https://www.aparat.com/v/cncbk4e"
            },
            {
                "title": "برف پاک کن ، چراغ و شيشه ها",
                "url": "https://www.aparat.com/v/pykv9tg"
            },
            {
                "title": "امکانات رديف دوم",
                "url": "https://www.aparat.com/v/lfxif83"
            },
            {
                "title": "قسمت بار",
                "url": "https://www.aparat.com/v/oqac54l"
            },
            {
                "title": "ريموت کنترل",
                "url": "https://www.aparat.com/v/tmxpxq9"
            },
            {
                "title": "امکانات جانبي ، رفاهي و رانندگي",
                "url": "https://www.aparat.com/v/btb8911"
            },
            {
                "title": "نکات آموزشي",
                "url": "https://www.aparat.com/v/sbf83l0"
            },
            {
                "title": "نکات آموزشي تکميلي",
                "url": "https://www.aparat.com/v/wxvef44"
            },
            {
                "title": "شست و شوي اصولي خودرو",
                "url": "https://www.aparat.com/v/emh39k0"
            },
            {
                "title": "سرويس ادواري و امداد در محل",
                "url": "https://www.aparat.com/v/wdqjd1k"
            }
        ]
    }
];
