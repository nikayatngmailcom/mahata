"use strict";

/**
 * يولّد data/communes.json و data/tires.json كبيانات تجريبية.
 *
 * ⚠️ هذه بيانات نموذجية للاختبار وليست التصدير الرسمي لمرجعيات نفتال.
 *    عند التشغيل الفعلي استبدل الملفين بتصدير رسمي بنفس البنية
 *    (انظر tools/import-reference.js).
 *
 * التشغيل: node tools/seed-reference.js
 */

const fs = require("node:fs");
const path = require("node:path");

const DATA_DIR = path.join(__dirname, "..", "data");

/* ------------------------- الولايات والبلديات ------------------------ */

const WILAYAS = [
  [1, "Adrar", "أدرار", ["Adrar|أدرار", "Reggane|رقان", "Aoulef|أولف"]],
  [2, "Chlef", "الشلف", ["Chlef|الشلف", "Ténès|تنس", "Boukadir|بوقادير"]],
  [3, "Laghouat", "الأغواط", ["Laghouat|الأغواط", "Aflou|أفلو", "Hassi R'Mel|حاسي الرمل"]],
  [4, "Oum El Bouaghi", "أم البواقي", ["Oum El Bouaghi|أم البواقي", "Aïn Beïda|عين البيضاء", "Aïn M'lila|عين مليلة"]],
  [5, "Batna", "باتنة", ["Batna|باتنة", "Barika|بريكة", "Merouana|مروانة"]],
  [6, "Béjaïa", "بجاية", ["Béjaïa|بجاية", "Akbou|أقبو", "Kherrata|خراطة"]],
  [7, "Biskra", "بسكرة", ["Biskra|بسكرة", "Tolga|طولقة", "Sidi Okba|سيدي عقبة"]],
  [8, "Béchar", "بشار", ["Béchar|بشار", "Kenadsa|القنادسة", "Abadla|العبادلة"]],
  [9, "Blida", "البليدة", ["Blida|البليدة", "Boufarik|بوفاريك", "Larbaâ|الأربعاء"]],
  [10, "Bouira", "البويرة", ["Bouira|البويرة", "Lakhdaria|الأخضرية", "Sour El Ghozlane|سور الغزلان"]],
  [11, "Tamanrasset", "تمنراست", ["Tamanrasset|تمنراست", "Abalessa|أبلسة"]],
  [12, "Tébessa", "تبسة", ["Tébessa|تبسة", "Bir El Ater|بير العاتر", "Cheria|الشريعة"]],
  [13, "Tlemcen", "تلمسان", ["Tlemcen|تلمسان", "Maghnia|مغنية", "Remchi|الرمشي"]],
  [14, "Tiaret", "تيارت", ["Tiaret|تيارت", "Frenda|فرندة", "Sougueur|سوقر"]],
  [15, "Tizi Ouzou", "تيزي وزو", ["Tizi Ouzou|تيزي وزو", "Azazga|عزازقة", "Draâ Ben Khedda|ذراع بن خدة"]],
  [16, "Alger", "الجزائر", ["Alger Centre|الجزائر الوسطى", "Bab Ezzouar|باب الزوار", "Hydra|حيدرة", "Kouba|القبة", "Bir Mourad Raïs|بئر مراد رايس"]],
  [17, "Djelfa", "الجلفة", ["Djelfa|الجلفة", "Aïn Oussera|عين وسارة", "Messaad|مسعد"]],
  [18, "Jijel", "جيجل", ["Jijel|جيجل", "Taher|الطاهير", "El Milia|الميلية"]],
  [19, "Sétif", "سطيف", ["Sétif|سطيف", "El Eulma|العلمة", "Aïn Oulmene|عين ولمان"]],
  [20, "Saïda", "سعيدة", ["Saïda|سعيدة", "Aïn El Hadjar|عين الحجر", "Ouled Brahim|أولاد براهيم"]],
  [21, "Skikda", "سكيكدة", ["Skikda|سكيكدة", "Collo|القل", "Azzaba|عزابة"]],
  [22, "Sidi Bel Abbès", "سيدي بلعباس", ["Sidi Bel Abbès|سيدي بلعباس", "Telagh|تلاغ", "Sfisef|سفيزف"]],
  [23, "Annaba", "عنابة", ["Annaba|عنابة", "El Bouni|البوني", "Seraïdi|سرايدي"]],
  [24, "Guelma", "قالمة", ["Guelma|قالمة", "Oued Zenati|وادي الزناتي", "Bouchegouf|بوشقوف"]],
  [25, "Constantine", "قسنطينة", ["Constantine|قسنطينة", "El Khroub|الخروب", "Aïn Smara|عين السمارة"]],
  [26, "Médéa", "المدية", ["Médéa|المدية", "Berrouaghia|البرواقية", "Ksar El Boukhari|قصر البخاري"]],
  [27, "Mostaganem", "مستغانم", ["Mostaganem|مستغانم", "Aïn Tédeles|عين تادلس", "Sidi Ali|سيدي علي"]],
  [28, "M'Sila", "المسيلة", ["M'Sila|المسيلة", "Bou Saâda|بوسعادة", "Sidi Aïssa|سيدي عيسى"]],
  [29, "Mascara", "معسكر", ["Mascara|معسكر", "Sig|سيق", "Mohammadia|المحمدية"]],
  [30, "Ouargla", "ورقلة", ["Ouargla|ورقلة", "Hassi Messaoud|حاسي مسعود", "N'Goussa|انقوسة"]],
  [31, "Oran", "وهران", ["Oran|وهران", "Es Sénia|السانية", "Bir El Djir|بئر الجير", "Aïn El Turk|عين الترك"]],
  [32, "El Bayadh", "البيض", ["El Bayadh|البيض", "Bougtoub|بوقطب", "Rogassa|رقاصة"]],
  [33, "Illizi", "إليزي", ["Illizi|إليزي", "In Amenas|عين أميناس", "Bordj Omar Driss|برج عمر إدريس"]],
  [34, "Bordj Bou Arreridj", "برج بوعريريج", ["Bordj Bou Arreridj|برج بوعريريج", "Ras El Oued|رأس الوادي", "Bordj Zemoura|برج زمورة"]],
  [35, "Boumerdès", "بومرداس", ["Boumerdès|بومرداس", "Boudouaou|بودواو", "Dellys|دلس"]],
  [36, "El Tarf", "الطارف", ["El Tarf|الطارف", "El Kala|القالة", "Besbes|البسباس"]],
  [37, "Tindouf", "تندوف", ["Tindouf|تندوف", "Oum El Assel|أم العسل"]],
  [38, "Tissemsilt", "تيسمسيلت", ["Tissemsilt|تيسمسيلت", "Theniet El Had|ثنية الحد", "Bordj Bounaama|برج بونعامة"]],
  [39, "El Oued", "الوادي", ["El Oued|الوادي", "Guemar|قمار", "Debila|الدبيلة"]],
  [40, "Khenchela", "خنشلة", ["Khenchela|خنشلة", "Kais|قايس", "Chechar|ششار"]],
  [41, "Souk Ahras", "سوق أهراس", ["Souk Ahras|سوق أهراس", "Sedrata|سدراتة", "M'Daourouch|مداوروش"]],
  [42, "Tipaza", "تيبازة", ["Tipaza|تيبازة", "Cherchell|شرشال", "Koléa|القليعة"]],
  [43, "Mila", "ميلة", ["Mila|ميلة", "Chelghoum Laïd|شلغوم العيد", "Tadjenanet|تاجنانت"]],
  [44, "Aïn Defla", "عين الدفلى", ["Aïn Defla|عين الدفلى", "Khemis Miliana|خميس مليانة", "Miliana|مليانة"]],
  [45, "Naâma", "النعامة", ["Naâma|النعامة", "Mécheria|المشرية", "Aïn Sefra|عين الصفراء"]],
  [46, "Aïn Témouchent", "عين تموشنت", ["Aïn Témouchent|عين تموشنت", "Beni Saf|بني صاف", "Hammam Bou Hadjar|حمام بوحجر"]],
  [47, "Ghardaïa", "غرداية", ["Ghardaïa|غرداية", "Metlili|متليلي", "Berriane|بريان"]],
  [48, "Relizane", "غليزان", ["Relizane|غليزان", "Oued Rhiou|وادي ارهيو", "Mazouna|مازونة"]],
  [49, "Timimoun", "تيميمون", ["Timimoun|تيميمون", "Aougrout|أوقروت"]],
  [50, "Bordj Badji Mokhtar", "برج باجي مختار", ["Bordj Badji Mokhtar|برج باجي مختار", "Timiaouine|تيمياوين"]],
  [51, "Ouled Djellal", "أولاد جلال", ["Ouled Djellal|أولاد جلال", "Sidi Khaled|سيدي خالد", "Doucen|دوسن"]],
  [52, "Béni Abbès", "بني عباس", ["Béni Abbès|بني عباس", "Kerzaz|كرزاز"]],
  [53, "In Salah", "عين صالح", ["In Salah|عين صالح", "Foggaret Ezzoua|فقارة الزوى"]],
  [54, "In Guezzam", "عين قزام", ["In Guezzam|عين قزام", "Tin Zaouatine|تين زواتين"]],
  [55, "Touggourt", "تقرت", ["Touggourt|تقرت", "Nezla|نزلة", "Temacine|تماسين"]],
  [56, "Djanet", "جانت", ["Djanet|جانت", "Bordj El Haouas|برج الحواس"]],
  [57, "El M'Ghair", "المغير", ["El M'Ghair|المغير", "Djamaa|جامعة", "Sidi Khelil|سيدي خليل"]],
  [58, "El Meniaa", "المنيعة", ["El Meniaa|المنيعة", "Hassi Gara|حاسي القارة"]],
];

function buildCommunes() {
  const communes = [];
  for (const [code, fr, ar, list] of WILAYAS) {
    const wilayaCode = String(code).padStart(2, "0");
    list.forEach((entry, index) => {
      const [nameFr, nameAr] = entry.split("|");
      communes.push({
        CODE_COMMUNE: `${wilayaCode}${String(index + 1).padStart(2, "0")}`,
        CODE_WILAYA: wilayaCode,
        DESIGNATION: nameFr,
        DESIGNATION_ar: nameAr,
        Wilaya: { DESIGNATION: fr, DESIGNATION_ar: ar },
      });
    });
  }
  return communes;
}

/* --------------------------- منتجات العجلات ------------------------- */

const SIZES = [
  ["155/70 R13", 7800],
  ["165/70 R13", 8300],
  ["175/70 R13", 9100],
  ["165/65 R14", 9600],
  ["175/65 R14", 10200],
  ["185/65 R14", 10900],
  ["185/60 R15", 11500],
  ["195/65 R15", 12400],
  ["195/60 R15", 13100],
  ["205/55 R16", 15800],
  ["205/60 R16", 14900],
  ["215/55 R17", 19500],
  ["225/45 R17", 21800],
  ["215/60 R16", 17200],
  ["225/65 R17", 23400],
  ["235/55 R18", 31500],
  ["265/65 R17", 28900],
  ["7.50 R16", 24500],
  ["8.25 R16", 27800],
  ["9.00 R20", 41500],
  ["10.00 R20", 49800],
  ["11.00 R20", 56200],
  ["12.00 R20", 64500],
  ["195 R14C", 13600],
  ["205/70 R15C", 15200],
];

const BRANDS = ["IRIS", "KLEBER", "MICHELIN", "CONTINENTAL", "GOODYEAR", "TRIANGLE"];

function buildProducts() {
  const products = [];
  let counter = 1;
  for (const [dimension, basePrice] of SIZES) {
    const brandCount = dimension.includes("R1") && Number(dimension.match(/R(\d+)/)[1]) >= 17 ? 2 : 3;
    for (let i = 0; i < brandCount; i++) {
      const brand = BRANDS[(counter + i) % BRANDS.length];
      const price = basePrice + ((counter * 137) % 2100);
      products.push({
        code: `PNEU-${String(counter).padStart(4, "0")}`,
        dimension,
        brand,
        price: Math.round(price / 100) * 100,
        designation: `${brand} ${dimension}`,
      });
      counter++;
    }
  }
  return products;
}

/* ------------------------------ الكتابة ----------------------------- */

fs.mkdirSync(DATA_DIR, { recursive: true });

const communes = buildCommunes();
const products = buildProducts();

fs.writeFileSync(
  path.join(DATA_DIR, "communes.json"),
  JSON.stringify(
    {
      _note:
        "بيانات مرجعية تجريبية (ليست التصدير الرسمي). استبدلها بتصدير نفتال عبر tools/import-reference.js",
      sample: true,
      communes,
    },
    null,
    2
  ),
  "utf8"
);

fs.writeFileSync(
  path.join(DATA_DIR, "tires.json"),
  JSON.stringify(
    {
      _note: "كتالوج تجريبي للاختبار. استبدله بالكتالوج الرسمي عند التشغيل الفعلي.",
      sample: true,
      products,
    },
    null,
    2
  ),
  "utf8"
);

const stockFile = path.join(DATA_DIR, "stock.json");
if (!fs.existsSync(stockFile)) {
  const stock = {};
  for (const product of products) stock[product.code] = 3;
  fs.writeFileSync(stockFile, JSON.stringify({ stock }, null, 2), "utf8");
}

console.log(`✔ ${communes.length} بلدية، ${products.length} منتج.`);
