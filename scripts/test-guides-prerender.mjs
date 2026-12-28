/**
 * Live handler tests for the guide routes in api/prerender.js
 * (/books/*, /characters/*, /app).
 * Run from the repo root with dist/index.html present.
 * Expects dist/index.html to be the LIVE shell (with the homepage
 * bake tags) so the stripping is actually exercised.
 */
import handler from "../api/prerender.js";
import ogStoryHandler from "../api/og-story.js";
import ogPageHandler from "../api/og-page.js";
import keepsakeOgHandler from "../api/og.js";
import keepsakeImgHandler from "../api/og-keepsake-image.js";

const GB = "Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)";
const BROWSER = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Safari/537.36";

function mockReq(query, ua) {
  return { query, headers: { "user-agent": ua } };
}
function mockRes() {
  const r = { headers: {}, statusCode: 0, body: "", redirected: null };
  r.setHeader = (k, v) => { r.headers[k] = v; };
  r.status = (c) => { r.statusCode = c; return r; };
  r.send = (b) => { r.body = b; return r; };
  r.redirect = (c, u) => { r.statusCode = c; r.redirected = u; return r; };
  return r;
}

let pass = 0, fail = 0;
function check(name, ok, extra = "") {
  if (ok) { pass++; console.log(`PASS  ${name}`); }
  else { fail++; console.log(`FAIL  ${name} ${extra}`); }
}

async function call(query, ua) {
  const req = mockReq(query, ua);
  const res = mockRes();
  await handler(req, res);
  return res;
}

// 1. অপেক্ষা book guide (Googlebot) — full prerender, own meta.
const opekkha = await call({ kind: "book", slug: "opekkha" }, GB);
check("opekkha: 200", opekkha.statusCode === 200);
check("opekkha: 1h cache", /s-maxage=3600/.test(opekkha.headers["Cache-Control"] || ""));
check("opekkha: title", opekkha.body.includes("<title>অপেক্ষা উপন্যাস — হুমায়ূন আহমেদের কাহিনী, সুরাইয়া চরিত্র ও পাঠ-গাইড | গল্পনীড়</title>"));
check("opekkha: canonical", opekkha.body.includes('<link rel="canonical" href="https://golponeer.com/books/opekkha" />'));
check("opekkha: own meta description", opekkha.body.includes("সুরাইয়ার দীর্ঘ অপেক্ষা"));
check("opekkha: meta is not shell description", !opekkha.body.includes('name="description" content="GolpoNeer (গল্পনীড়) — read and publish'));
check("opekkha: h1", opekkha.body.includes("<h1>অপেক্ষা</h1>"));
check("opekkha: author line", opekkha.body.includes("<p>হুমায়ূন আহমেদ</p>"));
check("opekkha: facts", opekkha.body.includes("আফসার ব্রাদার্স"));
check("opekkha: section heading", opekkha.body.includes("<h2>কাহিনী সংক্ষেপ</h2>"));
check("opekkha: quote", opekkha.body.includes("বেঁচে থাকার টনিক"));
check("opekkha: FAQ section", opekkha.body.includes("<h2>সাধারণ প্রশ্ন</h2>") && opekkha.body.includes("অপেক্ষা উপন্যাসের লেখক কে?"));
check("opekkha: Book JSON-LD", opekkha.body.includes('"@type":"Book"') && opekkha.body.includes("data-page-jsonld"));
check("opekkha: FAQPage JSON-LD", opekkha.body.includes('"@type":"FAQPage"'));
check("opekkha: BreadcrumbList JSON-LD", opekkha.body.includes('"@type":"BreadcrumbList"'));
check("opekkha: related links", opekkha.body.includes('href="https://golponeer.com/characters/himu"'));
check("opekkha: NO bake preload", !opekkha.body.includes('rel="preload"'));
check("opekkha: NO baked featured data", !opekkha.body.includes("__BAKED_FEATURED__"));
check("opekkha: shell JS bundle still present", /\/assets\/index-[^"]+\.js/.test(opekkha.body));
check("opekkha: Organization JSON-LD kept", opekkha.body.includes('"@type": "Organization"'));
check("opekkha: read CTA", opekkha.body.includes('href="https://golponeer.com/genres/romance"') && opekkha.body.includes("এমন আরও গল্প পড়ুন গল্পনীড়ে"));
check("opekkha: og:title is the guide's", opekkha.body.includes('<meta property="og:title" content="অপেক্ষা উপন্যাস — হুমায়ূন আহমেদের কাহিনী, সুরাইয়া চরিত্র ও পাঠ-গাইড | গল্পনীড়" />'));
check("opekkha: og:url is the guide's", opekkha.body.includes('<meta property="og:url" content="https://golponeer.com/books/opekkha" />'));
check("opekkha: twitter:title is the guide's", opekkha.body.includes('<meta name="twitter:title" content="অপেক্ষা'));
check("opekkha: NO generic og:title", !opekkha.body.includes('property="og:title" content="GolpoNeer — গল্পনীড় · A nest for stories"'));
check("opekkha: og:description is the guide's", opekkha.body.includes('<meta property="og:description" content="হুমায়ূন আহমেদের অপেক্ষা (১৯৯৭) উপন্যাসের স্পয়লারমুক্ত কাহিনী'));
check("opekkha: twitter:description is the guide's", opekkha.body.includes('<meta name="twitter:description" content="হুমায়ূন আহমেদের অপেক্ষা (১৯৯৭) উপন্যাসের স্পয়লারমুক্ত কাহিনী'));
check("opekkha: NO generic og:description", !opekkha.body.includes('property="og:description"') || !opekkha.body.includes("Read and publish stories in Bangla and English — originals"));

// 2. হিমু character guide (Googlebot).
const himu = await call({ kind: "character", slug: "himu" }, GB);
check("himu: 200", himu.statusCode === 200);
check("himu: title", himu.body.includes("<title>হিমু চরিত্র — হুমায়ূন আহমেদের হিমু কে, কোন বই দিয়ে শুরু করবেন | গল্পনীড়</title>"));
check("himu: canonical", himu.body.includes('href="https://golponeer.com/characters/himu"'));
check("himu: h1", himu.body.includes("<h1>হিমু</h1>"));
check("himu: Article JSON-LD", himu.body.includes('"@type":"Article"'));
check("himu: FAQPage + BreadcrumbList JSON-LD", himu.body.includes('"@type":"FAQPage"') && himu.body.includes('"@type":"BreadcrumbList"'));
check("himu: links reading order", himu.body.includes('href="https://golponeer.com/guides/himu-reading-order"'));

// 3. Books index (Googlebot) — links to every guide.
const books = await call({ kind: "books" }, GB);
check("books: 200", books.statusCode === 200);
check("books: h1", books.body.includes("<h1>বই পরিচিতি</h1>"));
check("books: canonical", books.body.includes('href="https://golponeer.com/books"'));
for (const slug of [
  "opekkha",
  "shesher-kobita",
  "devdas",
  "himu",
  "pather-panchali",
  "kapalkundala",
  "kabuliwala",
  "srikanta",
  "chokher-bali",
]) {
  check(`books: links /books/${slug}`, books.body.includes(`href="https://golponeer.com/books/${slug}"`));
}
check("books: ItemList JSON-LD", books.body.includes('"@type":"ItemList"'));
check("books: BreadcrumbList + FAQPage JSON-LD", books.body.includes('"@type":"BreadcrumbList"') && books.body.includes('"@type":"FAQPage"'));

// 4. Characters index + app page (Googlebot).
const chars = await call({ kind: "characters" }, GB);
check("characters: 200", chars.statusCode === 200);
check("characters: h1", chars.body.includes("<h1>প্রিয় চরিত্র</h1>"));
for (const slug of ["himu", "misir-ali", "feluda", "byomkesh", "shuvro"]) {
  check(`characters: links /characters/${slug}`, chars.body.includes(`href="https://golponeer.com/characters/${slug}"`));
}
check("characters: BreadcrumbList + FAQPage JSON-LD", chars.body.includes('"@type":"BreadcrumbList"') && chars.body.includes('"@type":"FAQPage"'));

const app = await call({ kind: "app" }, GB);
check("app: 200", app.statusCode === 200);
check("app: canonical", app.body.includes('href="https://golponeer.com/app"'));
check("app: h1", app.body.includes("<h1>গল্পনীড় অ্যাপ</h1>"));
check("app: FAQ", app.body.includes("গল্পনীড় অ্যাপ কোথায় ডাউনলোড করব?"));

// 4b. Guides hub (Googlebot) — CollectionPage + ItemList + FAQPage, all links.
const hub = await call({ kind: "guides" }, GB);
check("guides hub: 200", hub.statusCode === 200);
check("guides hub: 1h cache", /s-maxage=3600/.test(hub.headers["Cache-Control"] || ""));
check(
  "guides hub: title",
  hub.body.includes("<title>বাংলা বই ও চরিত্র গাইড — কাহিনী, পড়ার ক্রম ও ফ্রি ক্লাসিক বই | গল্পনীড়</title>"),
);
check(
  "guides hub: canonical",
  hub.body.includes('<link rel="canonical" href="https://golponeer.com/guides" />'),
);
check(
  "guides hub: own meta description",
  hub.body.includes("দেবদাস, পথের পাঁচালী, শেষের কবিতা, হিমু ও মিসির আলিসহ বাংলা বই ও চরিত্রের স্পয়লারমুক্ত গাইড"),
);
check(
  "guides hub: og:title",
  hub.body.includes('<meta property="og:title" content="বাংলা বই ও চরিত্র গাইড — কাহিনী, পড়ার ক্রম ও ফ্রি ক্লাসিক বই | গল্পনীড়" />'),
);
check(
  "guides hub: og:description",
  hub.body.includes('<meta property="og:description" content="দেবদাস, পথের পাঁচালী, শেষের কবিতা, হিমু ও মিসির আলি'),
);
check(
  "guides hub: og:url",
  hub.body.includes('<meta property="og:url" content="https://golponeer.com/guides" />'),
);
check(
  "guides hub: twitter:title",
  hub.body.includes('<meta name="twitter:title" content="বাংলা বই ও চরিত্র গাইড'),
);
check(
  "guides hub: twitter:description",
  hub.body.includes('<meta name="twitter:description" content="দেবদাস, পথের পাঁচালী, শেষের কবিতা, হিমু ও মিসির আলি'),
);
check("guides hub: h1", hub.body.includes("<h1>গাইড — বই নিয়ে জানুন</h1>"));
for (const h2 of ["জনপ্রিয় গাইড", "বই পরিচিতি", "চরিত্র পরিচিতি", "লেখক অনুযায়ী", "সাধারণ প্রশ্ন"]) {
  check(`guides hub: section ${h2}`, hub.body.includes(`<h2>${h2}</h2>`));
}
for (const slug of [
  "opekkha",
  "shesher-kobita",
  "devdas",
  "himu",
  "pather-panchali",
  "kapalkundala",
  "kabuliwala",
  "srikanta",
  "chokher-bali",
]) {
  check(`guides hub: links /books/${slug}`, hub.body.includes(`href="https://golponeer.com/books/${slug}"`));
}
for (const slug of ["himu", "misir-ali", "feluda", "byomkesh", "shuvro"]) {
  check(`guides hub: links /characters/${slug}`, hub.body.includes(`href="https://golponeer.com/characters/${slug}"`));
}
check(
  "guides hub: links Tagore author page",
  hub.body.includes('href="https://golponeer.com/authors/rabindranath-tagore"'),
);
check(
  "guides hub: links Sarat Chandra author page",
  hub.body.includes('href="https://golponeer.com/authors/sharat-chandra-chattopadhyay"'),
);
check(
  "guides hub: links Bankimchandra author page",
  hub.body.includes('href="https://golponeer.com/authors/bankimchandra-chattopadhyay"'),
);
check(
  "guides hub: NO Bibhutibhushan author page link",
  !hub.body.includes("/authors/bibhutibhushan-bandyopadhyay"),
);
check(
  "guides hub: NO Humayun Ahmed author page link",
  !hub.body.includes("/authors/humayun-ahmed"),
);
check(
  "guides hub: NO Satyajit Ray author page link",
  !hub.body.includes("/authors/satyajit-ray"),
);
check(
  "guides hub: NO Sharadindu author page link",
  !hub.body.includes("/authors/sharadindu-bandyopadhyay"),
);
check("guides hub: links /write", hub.body.includes('href="https://golponeer.com/write"'));
check("guides hub: CollectionPage JSON-LD", hub.body.includes('"@type":"CollectionPage"'));
check("guides hub: ItemList JSON-LD", hub.body.includes('"@type":"ItemList"'));
check("guides hub: BreadcrumbList JSON-LD", hub.body.includes('"@type":"BreadcrumbList"'));
check("guides hub: FAQPage JSON-LD", hub.body.includes('"@type":"FAQPage"'));
check("guides hub: NO bake preload", !hub.body.includes('rel="preload"'));
check("guides hub: NO baked featured data", !hub.body.includes("__BAKED_FEATURED__"));

// Non-indexer UA on /guides — untouched SPA shell, no-store.
const hubBrowser = await call({ kind: "guides" }, BROWSER);
check("guides hub browser UA: 200", hubBrowser.statusCode === 200);
check("guides hub browser UA: no-store", hubBrowser.headers["Cache-Control"] === "no-store");
check("guides hub browser UA: NO injected h1", !hubBrowser.body.includes("<h1>গাইড — বই নিয়ে জানুন</h1>"));

// 5. দেবদাস guide links to the story on GolpoNeer (encoded Bangla slug).
const devdas = await call({ kind: "book", slug: "devdas" }, GB);
check("devdas: 200", devdas.statusCode === 200);
check(
  "devdas: story link encoded",
  devdas.body.includes(`href="https://golponeer.com/stories/golponeer/${encodeURIComponent("দেবদাস")}"`),
);

// 5a. শেষের কবিতা guide links directly to the live story (encoded Bangla slug).
const shesher = await call({ kind: "book", slug: "shesher-kobita" }, GB);
check("shesher-kobita: 200", shesher.statusCode === 200);
check(
  "shesher-kobita: story link encoded",
  shesher.body.includes(`href="https://golponeer.com/stories/golponeer/${encodeURIComponent("শেষের-কবিতা")}"`) &&
    shesher.body.includes("পুরো উপন্যাসটি ফ্রি পড়ুন"),
);
check(
  "shesher-kobita: On GolpoNeer fact present",
  shesher.body.includes("পুরো উপন্যাস ফ্রি পড়া যায়"),
);
check(
  "shesher-kobita: NO stale not-on-site FAQ text",
  !shesher.body.includes("পূর্ণ পাঠ এখনো গল্পনীড়ে নেই"),
);

// 5b. Batch 1 new book guides (Googlebot) — full prerender, metadata, JSON-LD, FAQ, readCta.
const newBookChecks = [
  {
    slug: "pather-panchali",
    title: "পথের পাঁচালী — বিভূতিভূষণের কাহিনী, অপু-দুর্গা চরিত্র ও ফ্রি পড়ুন | গল্পনীড়",
    h1: "পথের পাঁচালী",
    author: "বিভূতিভূষণ বন্দ্যোপাধ্যায়",
    metaSnippet: "পথের পাঁচালী",
    fact: "বিচিত্রা পত্রিকায় ১৯২৮–২৯",
    quote: "পথের কোনো শেষ নেই",
    ctaHref: "https://golponeer.com/stories/golponeer/pother-pachali",
  },
  {
    slug: "kapalkundala",
    title: "কপালকুণ্ডলা উপন্যাস — বঙ্কিমচন্দ্রের কাহিনী, চরিত্র ও ফ্রি পড়ুন | গল্পনীড়",
    h1: "কপালকুণ্ডলা",
    author: "বঙ্কিমচন্দ্র চট্টোপাধ্যায়",
    metaSnippet: "কপালকুণ্ডলা",
    fact: "১৮৬৬",
    quote: "পথিক, তুমি পথ হারাইয়াছ?",
    ctaHref: "https://golponeer.com/stories/golponeer/kopalkundala",
  },
  {
    slug: "kabuliwala",
    title: "কাবুলিওয়ালা গল্প — রবীন্দ্রনাথের কাহিনী, রহমত-মিনি ও ফ্রি পড়ুন | গল্পনীড়",
    h1: "কাবুলিওয়ালা",
    author: "রবীন্দ্রনাথ ঠাকুর",
    metaSnippet: "কাবুলিওয়ালা",
    fact: "সাধনা পত্রিকা",
    quote: "তিনিও পিতা, আমিও পিতা",
    ctaHref: `https://golponeer.com/stories/golponeer/${encodeURIComponent("কাবুলিওয়ালা")}`,
  },
  {
    slug: "srikanta",
    title: "শ্রীকান্ত উপন্যাস — শরৎচন্দ্রের কাহিনী, চরিত্র ও প্রথম পর্ব ফ্রি পড়ুন | গল্পনীড়",
    h1: "শ্রীকান্ত",
    author: "শরৎচন্দ্র চট্টোপাধ্যায়",
    metaSnippet: "শ্রীকান্ত",
    fact: "১৯১৭–১৯৩৩",
    quote: "মানুষের ভালোবাসার চেয়ে বড় সত্য",
    ctaHref: `https://golponeer.com/stories/golponeer/${encodeURIComponent("শ্রীকান্ত-প্রথম-পর্ব")}`,
  },
];
for (const nb of newBookChecks) {
  const r = await call({ kind: "book", slug: nb.slug }, GB);
  check(`${nb.slug}: 200`, r.statusCode === 200);
  check(`${nb.slug}: 1h cache`, /s-maxage=3600/.test(r.headers["Cache-Control"] || ""));
  check(`${nb.slug}: title`, r.body.includes(`<title>${nb.title}</title>`));
  check(`${nb.slug}: canonical`, r.body.includes(`<link rel="canonical" href="https://golponeer.com/books/${nb.slug}" />`));
  check(`${nb.slug}: own meta description`, r.body.includes(`name="description" content="`) && r.body.includes(nb.metaSnippet));
  check(`${nb.slug}: meta is not shell description`, !r.body.includes('name="description" content="GolpoNeer (গল্পনীড়) — read and publish'));
  check(`${nb.slug}: h1`, r.body.includes(`<h1>${nb.h1}</h1>`));
  check(`${nb.slug}: author line`, r.body.includes(`<p>${nb.author}</p>`));
  check(`${nb.slug}: fact`, r.body.includes(nb.fact));
  check(`${nb.slug}: core sections`, r.body.includes("<h2>কাহিনী সংক্ষেপ</h2>") && r.body.includes("<h2>প্রধান চরিত্র</h2>") && r.body.includes("<h2>বিষয়বস্তু ও থিম</h2>") && r.body.includes("<h2>রচনাশৈলী ও ভাষা</h2>") && r.body.includes("<h2>ঐতিহাসিক ও সাংস্কৃতিক পটভূমি</h2>"));
  check(`${nb.slug}: quote`, r.body.includes(nb.quote));
  const faqMatches = r.body.match(/"@type":"Question"/g) || [];
  check(`${nb.slug}: FAQ section (>= 5 questions)`, r.body.includes("<h2>সাধারণ প্রশ্ন</h2>") && faqMatches.length >= 5, `found ${faqMatches.length}`);
  check(`${nb.slug}: Book + FAQPage + BreadcrumbList JSON-LD`, r.body.includes('"@type":"Book"') && r.body.includes('"@type":"FAQPage"') && r.body.includes('"@type":"BreadcrumbList"') && r.body.includes("data-page-jsonld"));
  check(`${nb.slug}: readCta link`, r.body.includes(`href="${nb.ctaHref}"`));
  check(`${nb.slug}: og/twitter tags`, r.body.includes(`<meta property="og:title" content="${nb.title}" />`) && r.body.includes(`<meta property="og:url" content="https://golponeer.com/books/${nb.slug}" />`) && r.body.includes('<meta name="twitter:title"'));
  check(`${nb.slug}: NO bake preload / __BAKED_FEATURED__`, !r.body.includes('rel="preload"') && !r.body.includes("__BAKED_FEATURED__"));
}

// 5c. Batch 2 new guides (Googlebot) — full prerender, metadata, JSON-LD, FAQ, honest copyright/queue notes.
const batch2Checks = [
  {
    kind: "character",
    pathPrefix: "/characters/",
    schemaType: "Article",
    slug: "feluda",
    title: "ফেলুদা চরিত্র — সত্যজিৎ রায়ের ফেলুদা কে, তোপসে-জটায়ু ও পড়ার ক্রম | গল্পনীড়",
    h1: "ফেলুদা",
    creatorOrAuthor: "সৃষ্টি: সত্যজিৎ রায়",
    fact: "ফেলুদার গোয়েন্দাগিরি",
    expectedLinks: [
      "https://golponeer.com/genres/mystery",
      "https://golponeer.com/characters/byomkesh",
      "https://golponeer.com/characters/misir-ali",
    ],
    forbiddenLinks: ["/authors/satyajit-ray", "/authors/sharadindu-bandyopadhyay", "/authors/humayun-ahmed"],
  },
  {
    kind: "character",
    pathPrefix: "/characters/",
    schemaType: "Article",
    slug: "byomkesh",
    title: "ব্যোমকেশ বক্সী চরিত্র — শরদিন্দুর সত্যান্বেষী কে, অজিত ও পড়ার ক্রম | গল্পনীড়",
    h1: "ব্যোমকেশ বক্সী",
    creatorOrAuthor: "সৃষ্টি: শরদিন্দু বন্দ্যোপাধ্যায়",
    fact: "সত্যান্বেষী",
    expectedLinks: [
      "https://golponeer.com/genres/mystery",
      "https://golponeer.com/characters/feluda",
      "https://golponeer.com/characters/misir-ali",
    ],
    forbiddenLinks: ["/authors/sharadindu-bandyopadhyay", "/authors/satyajit-ray", "/authors/humayun-ahmed"],
  },
  {
    kind: "character",
    pathPrefix: "/characters/",
    schemaType: "Article",
    slug: "shuvro",
    title: "শুভ্র চরিত্র — হুমায়ূন আহমেদের শুভ্র কে, বইয়ের তালিকা ও পড়ার ক্রম | গল্পনীড়",
    h1: "শুভ্র",
    creatorOrAuthor: "সৃষ্টি: হুমায়ূন আহমেদ",
    fact: "দারুচিনি দ্বীপ",
    expectedLinks: [
      "https://golponeer.com/characters/himu",
      "https://golponeer.com/characters/misir-ali",
      "https://golponeer.com/books/opekkha",
    ],
    forbiddenLinks: ["/authors/humayun-ahmed", "/authors/satyajit-ray", "/authors/sharadindu-bandyopadhyay"],
  },
  {
    kind: "book",
    pathPrefix: "/books/",
    schemaType: "Book",
    slug: "chokher-bali",
    title: "চোখের বালি উপন্যাস — রবীন্দ্রনাথের কাহিনী, বিনোদিনী চরিত্র ও বিশ্লেষণ | গল্পনীড়",
    h1: "চোখের বালি",
    creatorOrAuthor: "<p>রবীন্দ্রনাথ ঠাকুর</p>",
    fact: "বঙ্গদর্শনে ধারাবাহিক (১৯০১–০২), গ্রন্থাকারে ১৯০৩",
    expectedLinks: [
      "https://golponeer.com/authors/rabindranath-tagore",
      "https://golponeer.com/books/shesher-kobita",
      "https://golponeer.com/books/kabuliwala",
    ],
    forbiddenLinks: ["/authors/humayun-ahmed", "/authors/satyajit-ray", "/authors/sharadindu-bandyopadhyay"],
  },
];
for (const b2 of batch2Checks) {
  const urlPath = `${b2.pathPrefix}${b2.slug}`;
  const r = await call({ kind: b2.kind, slug: b2.slug }, GB);
  check(`batch2 ${b2.slug}: 200`, r.statusCode === 200);
  check(`batch2 ${b2.slug}: 1h cache`, /s-maxage=3600/.test(r.headers["Cache-Control"] || ""));
  check(`batch2 ${b2.slug}: title`, r.body.includes(`<title>${b2.title}</title>`));
  check(`batch2 ${b2.slug}: canonical`, r.body.includes(`<link rel="canonical" href="https://golponeer.com${urlPath}" />`));
  check(`batch2 ${b2.slug}: og:title + og:url + twitter:title`, r.body.includes(`<meta property="og:title" content="${b2.title}" />`) && r.body.includes(`<meta property="og:url" content="https://golponeer.com${urlPath}" />`) && r.body.includes(`<meta name="twitter:title" content="${b2.title}" />`));
  check(`batch2 ${b2.slug}: NO false free-read claim in title/desc`, !/<title>[^<]*ফ্রি পড়ুন/.test(r.body) && !/<meta\s+name="description"\s+content="[^"]*ফ্রি পড়ুন/.test(r.body));
  check(`batch2 ${b2.slug}: h1 + author/creator`, r.body.includes(`<h1>${b2.h1}</h1>`) && r.body.includes(b2.creatorOrAuthor));
  check(`batch2 ${b2.slug}: key fact`, r.body.includes(b2.fact));
  const faqMatches = r.body.match(/"@type":"Question"/g) || [];
  check(`batch2 ${b2.slug}: FAQ section (>= 5 questions)`, r.body.includes("<h2>সাধারণ প্রশ্ন</h2>") && faqMatches.length >= 5, `found ${faqMatches.length}`);
  check(`batch2 ${b2.slug}: ${b2.schemaType} + FAQPage + BreadcrumbList JSON-LD`, r.body.includes(`"@type":"${b2.schemaType}"`) && r.body.includes('"@type":"FAQPage"') && r.body.includes('"@type":"BreadcrumbList"') && r.body.includes("data-page-jsonld"));
  for (const href of b2.expectedLinks) {
    check(`batch2 ${b2.slug}: links ${href}`, r.body.includes(`href="${href}"`));
  }
  for (const bad of b2.forbiddenLinks) {
    check(`batch2 ${b2.slug}: NO ${bad}`, !r.body.includes(bad));
  }
  check(`batch2 ${b2.slug}: NO bake preload / __BAKED_FEATURED__`, !r.body.includes('rel="preload"') && !r.body.includes("__BAKED_FEATURED__"));
}

// 5d. Batch 2 review-fix regressions.
check("books index meta includes চোখের বালি", books.body.includes("চোখের বালি") && /<meta\s+name="description"\s+content="[^"]*চোখের বালি/.test(books.body));
for (const name of ["হিমু", "মিসির আলি", "ফেলুদা", "ব্যোমকেশ", "শুভ্র"]) {
  check(`characters index meta includes ${name}`, /<meta\s+name="description"\s+content="[^"]*/.test(chars.body) && chars.body.match(/<meta\s+name="description"\s+content="([^"]*)"/)?.[1].includes(name));
}
for (const slug of ["feluda", "byomkesh", "shuvro"]) {
  const r = await call({ kind: "character", slug }, GB);
  check(`batch2 ${slug}: NO synthetic quotes section`, !r.body.includes("<h2>বিখ্যাত উক্তি</h2>"));
}
{
  const byom = await call({ kind: "character", slug: "byomkesh" }, GB);
  check("batch2 byomkesh: চোরাবালি (১৯৩৪) and শজারুর কাঁটা", byom.body.includes("‘চোরাবালি’ (১৯৩৪)") && byom.body.includes("শজারুর কাঁটা") && !byom.body.includes("সজারুর") && !byom.body.includes("চোরাবালি’ (১৯৩৮)"));
  const shuv = await call({ kind: "character", slug: "shuvro" }, GB);
  check("batch2 shuvro: কানাবাবা nickname & বিনু village girl & সঞ্জু, বল্টু", shuv.body.includes("ডাকনাম হয়ে উঠেছে ‘কানাবাবা’") && !shuv.body.includes("কানাবাবা ও বহির্জগতের মানুষ") && shuv.body.includes("সঞ্জু, বল্টু ও দারুচিনি দ্বীপের বন্ধুমহল") && shuv.body.includes("গ্রামের এক সহজ-সরল মেয়ে"));
  const cb = await call({ kind: "book", slug: "chokher-bali" }, GB);
  const tagoreHits = (cb.body.match(/href="https:\/\/golponeer\.com\/authors\/rabindranath-tagore"/g) || []).length;
  check("batch2 chokher-bali: kapalkundala related + single tagore CTA link", cb.body.includes('href="https://golponeer.com/books/kapalkundala"') && tagoreHits === 1, `tagoreHits=${tagoreHits}`);
}

// 6. Non-indexer UA — the SPA shell untouched, no-store.
const browser = await call({ kind: "book", slug: "opekkha" }, BROWSER);
check("browser UA: 200", browser.statusCode === 200);
check("browser UA: no-store", browser.headers["Cache-Control"] === "no-store");
check("browser UA: shell title (not prerendered)", browser.body.includes("<title>GolpoNeer — গল্পনীড় · A nest for stories, in two languages</title>"));
check("browser UA: NO injected content", !browser.body.includes("<h1>অপেক্ষা</h1>"));

// 7. Unknown guide slug / kind — 404.
const badBook = await call({ kind: "book", slug: "nope" }, GB);
check("unknown book: 404", badBook.statusCode === 404);
const badKind = await call({ kind: "nope" }, GB);
check("unknown kind: 404", badKind.statusCode === 404);

// 8. Prototype-named slugs — 404, never a throw (Object.hasOwn guard).
for (const slug of ["toString", "constructor", "hasOwnProperty", "__proto__"]) {
  const r = await call({ kind: "book", slug }, GB);
  check(`book slug "${slug}": 404`, r.statusCode === 404);
  const c = await call({ kind: "character", slug }, GB);
  check(`character slug "${slug}": 404`, c.statusCode === 404);
}

// 9. Story & classic-author guide backlinks (offline mocked fetch — zero network / .env).
{
  const prevUrl = process.env.VITE_SUPABASE_URL;
  const prevKey = process.env.VITE_SUPABASE_ANON_KEY;
  const prevFetch = globalThis.fetch;
  const mockStories = [
    {
      id: "st-shesher",
      title: "শেষের কবিতা",
      slug: "শেষের-কবিতা",
      summary: "রবীন্দ্রনাথ ঠাকুরের বিখ্যাত রোমান্টিক উপন্যাস।",
      status: "complete",
      cover_path: null,
      language: "bn",
      genre: "রোমান্স",
      tags: ["ক্লাসিক", "রবীন্দ্রনাথ ঠাকুর"],
      subcategories: [],
      published_at: "2026-12-24T09:48:35Z",
      updated_at: "2026-12-24T09:48:35Z",
      origin_type: "classic",
      original_author: "রবীন্দ্রনাথ ঠাকুর",
      original_title: "শেষের কবিতা",
      translator_name: null,
      adapter_name: null,
      edition_source: null,
      author_id: "u-gp",
    },
    {
      id: "st-devdas",
      title: "দেবদাস",
      slug: "দেবদাস",
      summary: "শরৎচন্দ্রের বিয়োগান্ত প্রেমের উপন্যাস।",
      status: "complete",
      cover_path: null,
      language: "bn",
      genre: "রোমান্স",
      tags: ["ক্লাসিক"],
      subcategories: [],
      published_at: "2026-10-01T00:00:00Z",
      updated_at: "2026-10-01T00:00:00Z",
      origin_type: "classic",
      original_author: "শরৎচন্দ্র চট্টোপাধ্যায়",
      original_title: "দেবদাস",
      translator_name: null,
      adapter_name: null,
      edition_source: null,
      author_id: "u-gp",
    },
    {
      id: "st-kwaidan",
      title: "Kwaidan",
      slug: "kwaidan",
      summary: "Japanese ghost stories.",
      status: "complete",
      cover_path: null,
      language: "en",
      genre: "হরর",
      tags: ["Classic"],
      subcategories: [],
      published_at: "2026-10-02T00:00:00Z",
      updated_at: "2026-10-02T00:00:00Z",
      origin_type: "classic",
      original_author: "Lafcadio Hearn",
      original_title: "Kwaidan",
      translator_name: null,
      adapter_name: null,
      edition_source: null,
      author_id: "u-gp",
    },
    {
      id: "st-pother",
      title: "পথের পাঁচালী",
      slug: "pother-pachali",
      summary: "বিভূতিভূষণ বন্দ্যোপাধ্যায়ের অমর উপন্যাস।",
      status: "ongoing",
      cover_path: null,
      language: "bn",
      genre: "সমকালীন",
      tags: ["ক্লাসিক"],
      subcategories: [],
      published_at: "2026-10-03T00:00:00Z",
      updated_at: "2026-10-03T00:00:00Z",
      origin_type: "classic",
      original_author: "বিভূতিভূষণ বন্দ্যোপাধ্যায়",
      original_title: "পথের পাঁচালী",
      translator_name: null,
      adapter_name: null,
      edition_source: null,
      author_id: "u-gp",
    },
    {
      id: "st-kopal",
      title: "কপালকুণ্ডলা",
      slug: "kopalkundala",
      summary: "বঙ্কিমচন্দ্র চট্টোপাধ্যায়ের রোমান্টিক উপন্যাস।",
      status: "complete",
      cover_path: null,
      language: "bn",
      genre: "রোমান্স",
      tags: ["ক্লাসিক"],
      subcategories: [],
      published_at: "2026-10-04T00:00:00Z",
      updated_at: "2026-10-04T00:00:00Z",
      origin_type: "classic",
      original_author: "বঙ্কিমচন্দ্র চট্টোপাধ্যায়",
      original_title: "কপালকুণ্ডলা",
      translator_name: null,
      adapter_name: null,
      edition_source: null,
      author_id: "u-gp",
    },
    {
      id: "st-kabuli",
      title: "কাবুলিওয়ালা",
      slug: "কাবুলিওয়ালা",
      summary: "রবীন্দ্রনাথ ঠাকুরের বিখ্যাত ছোটগল্প।",
      status: "complete",
      cover_path: null,
      language: "bn",
      genre: "ছোটগল্প",
      tags: ["ক্লাসিক", "রবীন্দ্রনাথ ঠাকুর"],
      subcategories: [],
      published_at: "2026-10-05T00:00:00Z",
      updated_at: "2026-10-05T00:00:00Z",
      origin_type: "classic",
      original_author: "রবীন্দ্রনাথ ঠাকুর",
      original_title: "কাবুলিওয়ালা",
      translator_name: null,
      adapter_name: null,
      edition_source: null,
      author_id: "u-gp",
    },
    {
      id: "st-srikanta",
      title: "শ্রীকান্ত (প্রথম পর্ব)",
      slug: "শ্রীকান্ত-প্রথম-পর্ব",
      summary: "শরৎচন্দ্র চট্টোপাধ্যায়ের আত্মজৈবনিক উপন্যাস।",
      status: "complete",
      cover_path: null,
      language: "bn",
      genre: "সমকালীন",
      tags: ["ক্লাসিক"],
      subcategories: [],
      published_at: "2026-10-06T00:00:00Z",
      updated_at: "2026-10-06T00:00:00Z",
      origin_type: "classic",
      original_author: "শরৎচন্দ্র চট্টোপাধ্যায়",
      original_title: "শ্রীকান্ত",
      translator_name: null,
      adapter_name: null,
      edition_source: null,
      author_id: "u-gp",
    },
  ];
  const mockResp = (data) =>
    Promise.resolve({ ok: true, status: 200, json: async () => data });
  try {
    process.env.VITE_SUPABASE_URL = "https://mock.supabase.invalid";
    process.env.VITE_SUPABASE_ANON_KEY = "mock-anon-key";
    globalThis.fetch = async (url) => {
      const s = String(url);
      if (s.includes("/username_redirects?")) return mockResp([]);
      if (s.includes("/profiles?username=eq.golponeer")) {
        return mockResp([{ id: "u-gp", username: "golponeer", display_name: "GolpoNeer", avatar_path: null }]);
      }
      if (s.includes("/profiles?username=eq.")) return mockResp([]);
      if (s.includes("/profiles?id=in.")) {
        return mockResp([{ id: "u-gp", username: "golponeer", display_name: "GolpoNeer" }]);
      }
      if (s.includes("/stories?author_id=eq.u-gp&slug=eq.")) {
        const m = s.match(/slug=eq\.([^&]+)/);
        const slug = m ? decodeURIComponent(m[1]) : "";
        return mockResp(mockStories.filter((x) => x.slug === slug));
      }
      if (s.includes("/stories?original_author=eq.")) {
        const m = s.match(/original_author=eq\.([^&]+)/);
        const oa = m ? decodeURIComponent(m[1]) : "";
        return mockResp(mockStories.filter((x) => x.original_author === oa));
      }
      if (s.includes("/chapters?")) {
        return mockResp([{ id: "ch-1", title: "প্রথম পরিচ্ছেদ", slug: "ch-1", position: 0, word_count: 200, body_json: { type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: "গল্প শুরু হলো।" }] }] } }]);
      }
      return mockResp([]);
    };

    const callHandler = async (fn, query) => {
      const r = mockRes();
      await fn(mockReq(query, GB), r);
      return r;
    };

    const shesherStory = await callHandler(ogStoryHandler, { username: "golponeer", slug: "শেষের-কবিতা" });
    check("og-story shesher-kobita: 200", shesherStory.statusCode === 200);
    check(
      "og-story shesher-kobita: links /books/shesher-kobita guide",
      shesherStory.body.includes('href="https://golponeer.com/books/shesher-kobita"') &&
        shesherStory.body.includes("বই পরিচিতি পড়ুন: শেষের কবিতা"),
    );

    const devdasStory = await callHandler(ogStoryHandler, { username: "golponeer", slug: "দেবদাস" });
    check("og-story devdas: 200", devdasStory.statusCode === 200);
    check(
      "og-story devdas: links /books/devdas guide",
      devdasStory.body.includes('href="https://golponeer.com/books/devdas"') &&
        devdasStory.body.includes("বই পরিচিতি পড়ুন: দেবদাস"),
    );

    const unmappedStory = await callHandler(ogStoryHandler, { username: "golponeer", slug: "kwaidan" });
    check("og-story kwaidan: 200", unmappedStory.statusCode === 200);
    check(
      "og-story kwaidan: NO guide backlink",
      !unmappedStory.body.includes("/books/") && !unmappedStory.body.includes("/characters/"),
    );

    const potherStory = await callHandler(ogStoryHandler, { username: "golponeer", slug: "pother-pachali" });
    check("og-story pother-pachali: 200", potherStory.statusCode === 200);
    check(
      "og-story pother-pachali: links /books/pather-panchali guide",
      potherStory.body.includes('href="https://golponeer.com/books/pather-panchali"') &&
        potherStory.body.includes("বই পরিচিতি পড়ুন: পথের পাঁচালী"),
    );

    const kopalStory = await callHandler(ogStoryHandler, { username: "golponeer", slug: "kopalkundala" });
    check("og-story kopalkundala: 200", kopalStory.statusCode === 200);
    check(
      "og-story kopalkundala: links /books/kapalkundala guide",
      kopalStory.body.includes('href="https://golponeer.com/books/kapalkundala"') &&
        kopalStory.body.includes("বই পরিচিতি পড়ুন: কপালকুণ্ডলা"),
    );

    const kabuliStory = await callHandler(ogStoryHandler, { username: "golponeer", slug: "কাবুলিওয়ালা" });
    check("og-story kabuliwala: 200", kabuliStory.statusCode === 200);
    check(
      "og-story kabuliwala: links /books/kabuliwala guide",
      kabuliStory.body.includes('href="https://golponeer.com/books/kabuliwala"') &&
        kabuliStory.body.includes("বই পরিচিতি পড়ুন: কাবুলিওয়ালা"),
    );

    const srikantaStory = await callHandler(ogStoryHandler, { username: "golponeer", slug: "শ্রীকান্ত-প্রথম-পর্ব" });
    check("og-story srikanta: 200", srikantaStory.statusCode === 200);
    check(
      "og-story srikanta: links /books/srikanta guide",
      srikantaStory.body.includes('href="https://golponeer.com/books/srikanta"') &&
        srikantaStory.body.includes("বই পরিচিতি পড়ুন: শ্রীকান্ত"),
    );

    const tagore = await callHandler(ogPageHandler, { kind: "author", username: "rabindranath-tagore" });
    check("og-page tagore: 200", tagore.statusCode === 200);
    check(
      "og-page tagore: links /books/shesher-kobita, /books/kabuliwala, and /books/chokher-bali",
      tagore.body.includes('href="https://golponeer.com/books/shesher-kobita"') &&
        tagore.body.includes('href="https://golponeer.com/books/kabuliwala"') &&
        tagore.body.includes('href="https://golponeer.com/books/chokher-bali"'),
    );

    const sharat = await callHandler(ogPageHandler, { kind: "author", username: "sharat-chandra-chattopadhyay" });
    check("og-page sharat: 200", sharat.statusCode === 200);
    check(
      "og-page sharat: links /books/devdas and /books/srikanta",
      sharat.body.includes('href="https://golponeer.com/books/devdas"') &&
        sharat.body.includes('href="https://golponeer.com/books/srikanta"'),
    );

    const bankim = await callHandler(ogPageHandler, { kind: "author", username: "bankimchandra-chattopadhyay" });
    check("og-page bankim: 200", bankim.statusCode === 200);
    check(
      "og-page bankim: links /books/kapalkundala",
      bankim.body.includes('href="https://golponeer.com/books/kapalkundala"'),
    );

    const nazrul = await callHandler(ogPageHandler, { kind: "author", username: "kazi-nazrul-islam" });
    check("og-page nazrul: 200", nazrul.statusCode === 200);
    check(
      "og-page nazrul: NO guide chip",
      !nazrul.body.includes("/books/") && !nazrul.body.includes("/characters/"),
    );
  } finally {
    globalThis.fetch = prevFetch;
    if (prevUrl === undefined) delete process.env.VITE_SUPABASE_URL;
    else process.env.VITE_SUPABASE_URL = prevUrl;
    if (prevKey === undefined) delete process.env.VITE_SUPABASE_ANON_KEY;
    else process.env.VITE_SUPABASE_ANON_KEY = prevKey;
  }
}

// ------------------------------------------------ Pack C3: /guides/how-to-publish
const htp = await call({ kind: "guide", slug: "how-to-publish" }, GB);
check("how-to-publish: 200", htp.statusCode === 200);
check("how-to-publish: 1h cache", /s-maxage=3600/.test(htp.headers["Cache-Control"] || ""));
check(
  "how-to-publish: title",
  htp.body.includes("<title>গল্পনীড়ে কীভাবে গল্প লিখবেন ও প্রকাশ করবেন — ধাপে ধাপে ফ্রি গাইড | গল্পনীড়</title>"),
);
check(
  "how-to-publish: canonical",
  htp.body.includes('<link rel="canonical" href="https://golponeer.com/guides/how-to-publish" />'),
);
check(
  "how-to-publish: own meta description",
  htp.body.includes("বাংলা বা ইংরেজিতে গল্প প্রকাশ করতে চান? অ্যাকাউন্ট খোলা"),
);
check(
  "how-to-publish: og:title",
  htp.body.includes('<meta property="og:title" content="গল্পনীড়ে কীভাবে গল্প লিখবেন ও প্রকাশ করবেন'),
);
check(
  "how-to-publish: h1",
  htp.body.includes("<h1>গল্পনীড়ে কীভাবে লিখবেন ও প্রকাশ করবেন</h1>"),
);
check(
  "how-to-publish: step headings + FAQ + /write CTA",
  htp.body.includes("১. ফ্রি অ্যাকাউন্ট খুলুন") &&
    htp.body.includes("৫. চলমান (Ongoing) নাকি সমাপ্ত (Complete)?") &&
    htp.body.includes("<h2>সাধারণ প্রশ্ন</h2>") &&
    htp.body.includes('href="https://golponeer.com/write"'),
);
check(
  "how-to-publish: Article + BreadcrumbList + FAQPage JSON-LD",
  htp.body.includes('"@type":"Article"') &&
    htp.body.includes('"@type":"BreadcrumbList"') &&
    htp.body.includes('"@type":"FAQPage"'),
);
check("how-to-publish: NO bake preload", !htp.body.includes('rel="preload"'));
check("how-to-publish: NO baked featured data", !htp.body.includes("__BAKED_FEATURED__"));

const htpBrowser = await call({ kind: "guide", slug: "how-to-publish" }, BROWSER);
check("how-to-publish browser UA: 200", htpBrowser.statusCode === 200);
check("how-to-publish browser UA: no-store", htpBrowser.headers["Cache-Control"] === "no-store");
check("how-to-publish browser UA: NO injected h1", !htpBrowser.body.includes("<h1>গল্পনীড়ে কীভাবে লিখবেন ও প্রকাশ করবেন</h1>"));

// Hub links to /guides/how-to-publish
check("guides hub: links /guides/how-to-publish", hub.body.includes('href="https://golponeer.com/guides/how-to-publish"'));

// Prototype-safe 404 guards on kind=guide
for (const bad of ["nonexistent", "toString", "__proto__", "constructor"]) {
  const r = await call({ kind: "guide", slug: bad }, GB);
  check(`guide bad slug '${bad}': 404`, r.statusCode === 404);
}

// ------------------------------------------------ Pack D1: Batch 2 guides + reading paths
const d1GuideChecks = [
  {
    slug: "himu-reading-order",
    title: "হিমু সিরিজ পড়ার ক্রম — কোন বই দিয়ে শুরু করবেন, সম্পূর্ণ তালিকা | গল্পনীড়",
    h1: "হিমু পড়ার ক্রম — কোন বই দিয়ে শুরু করবেন",
    metaSnippet: "ময়ূরাক্ষী",
    ctaHref: "https://golponeer.com/discover?language=bn",
    mustInclude: ["ময়ূরাক্ষী", "দরজার ওপাশে", "এবং হিমু", "হিমুর দ্বিতীয় প্রহর", "PDF ডাউনলোড"],
    hasQuote: "হিমুদের কোনো ঠিকানা থাকে না",
  },
  {
    slug: "misir-ali-reading-order",
    title: "মিসির আলি পড়ার ক্রম — দেবী ও নিশীথিনী থেকে শুরু করার সম্পূর্ণ গাইড | গল্পনীড়",
    h1: "মিসির আলি পড়ার ক্রম — দেবী থেকে শুরু করে সম্পূর্ণ গাইড",
    metaSnippet: "দেবী",
    ctaHref: "https://golponeer.com/genres/mystery",
    mustInclude: ["দেবী", "নিশীথিনী", "ভয়", "হিমুর দ্বিতীয় প্রহর", "PDF ডাউনলোড"],
    hasQuote: "পৃথিবীতে অলৌকিক বলে কিছু নেই",
  },
  {
    slug: "start-with-short-stories",
    title: "সেরা বাংলা ছোটগল্প — ১০ মিনিটে ফ্রি পড়ার ক্লাসিক গল্পের তালিকা | গল্পনীড়",
    h1: "ছোটগল্প দিয়ে শুরু — পড়ার অভ্যাস গড়ার সহজ গাইড",
    metaSnippet: "পোস্টমাস্টার",
    ctaHref: "https://golponeer.com/genres/short-story",
    mustInclude: ["পোস্টমাস্টার", "কাবুলিওয়ালা", "মহেশ", "The Gift of the Magi", "অ্যাপ ডাউনলোড ছাড়াই"],
    hasQuote: null,
  },
];
for (const dg of d1GuideChecks) {
  const r = await call({ kind: "guide", slug: dg.slug }, GB);
  check(`${dg.slug}: 200`, r.statusCode === 200);
  check(`${dg.slug}: 1h cache`, /s-maxage=3600/.test(r.headers["Cache-Control"] || ""));
  check(`${dg.slug}: title`, r.body.includes(`<title>${dg.title}</title>`));
  check(`${dg.slug}: canonical`, r.body.includes(`<link rel="canonical" href="https://golponeer.com/guides/${dg.slug}" />`));
  check(`${dg.slug}: own meta description`, r.body.includes(`name="description" content="`) && r.body.includes(dg.metaSnippet));
  check(`${dg.slug}: h1`, r.body.includes(`<h1>${dg.h1}</h1>`));
  for (const snippet of dg.mustInclude) {
    check(`${dg.slug}: contains "${snippet}"`, r.body.includes(snippet));
  }
  if (dg.hasQuote) {
    check(`${dg.slug}: brief quote present`, r.body.includes(dg.hasQuote));
  }
  const faqMatches = r.body.match(/"@type":"Question"/g) || [];
  check(`${dg.slug}: FAQ >= 5 questions`, r.body.includes("<h2>সাধারণ প্রশ্ন</h2>") && faqMatches.length >= 5, `found ${faqMatches.length}`);
  check(`${dg.slug}: Article + BreadcrumbList + FAQPage JSON-LD`,
    r.body.includes('"@type":"Article"') && r.body.includes('"@type":"BreadcrumbList"') && r.body.includes('"@type":"FAQPage"'));
  check(`${dg.slug}: CTA link`, r.body.includes(`href="${dg.ctaHref}"`));
  check(`${dg.slug}: NO bake tags`, !r.body.includes('rel="preload"') && !r.body.includes("__BAKED_FEATURED__"));
  check(`guides hub: links /guides/${dg.slug}`, hub.body.includes(`href="https://golponeer.com/guides/${dg.slug}"`));

  const br = await call({ kind: "guide", slug: dg.slug }, BROWSER);
  check(`${dg.slug} browser UA: 200 + no-store + untouched shell`,
    br.statusCode === 200 && br.headers["Cache-Control"] === "no-store" && !br.body.includes(`<h1>${dg.h1}</h1>`));
}

// Guides hub: curated reading paths section + all 4 paths + encoded story links
check("guides hub: reading paths heading", hub.body.includes("<h2>পড়ার পথ — কোথা থেকে শুরু করবেন</h2>"));
for (const pathTitle of [
  "রবীন্দ্রনাথ দিয়ে শুরু",
  "শরৎচন্দ্রের সেরা",
  "ছোট ক্লাসিক গল্প",
  "নতুন বাংলা গল্প ও উপন্যাস",
]) {
  check(`guides hub: reading path "${pathTitle}"`, hub.body.includes(`<h3>${pathTitle}</h3>`));
}
for (const storyHref of [
  `https://golponeer.com/stories/golponeer/${encodeURIComponent("পোস্টমাস্টার")}`,
  `https://golponeer.com/stories/golponeer/${encodeURIComponent("ক্ষুধিত-পাষাণ")}`,
  `https://golponeer.com/stories/golponeer/${encodeURIComponent("শেষের-কবিতা")}`,
  `https://golponeer.com/stories/golponeer/${encodeURIComponent("মহেশ")}`,
  `https://golponeer.com/stories/golponeer/${encodeURIComponent("অভাগীর-স্বর্গ")}`,
  `https://golponeer.com/stories/golponeer/${encodeURIComponent("ছুটি")}`,
  "https://golponeer.com/stories/golponeer/bilashi",
  "https://golponeer.com/stories/golponeer/the-gift-of-the-magi",
  "https://golponeer.com/stories/golponeer/the-tell-tale-heart",
  `https://golponeer.com/stories/risad/${encodeURIComponent("আমানতে-খেয়াতরী")}`,
  `https://golponeer.com/stories/sami_chisti/${encodeURIComponent("প্রফেসর-ঈশান")}`,
  "https://golponeer.com/stories/mrtufajjol/kagojer-noukay-ek-line",
  "https://golponeer.com/stories/mrtufajjol/brishtibheja-sondhay-tumi",
]) {
  check(`guides hub: path link ${storyHref}`, hub.body.includes(`href="${storyHref}"`));
}

// ------------------------------------------------ Pack D1: author profile badge prerender (offline mocked fetch)
{
  const prevUrl = process.env.VITE_SUPABASE_URL;
  const prevKey = process.env.VITE_SUPABASE_ANON_KEY;
  const prevFetch = globalThis.fetch;
  const FB = "facebookexternalhit/1.1 (+http://www.facebook.com/externalhit_uatext.php)";
  const AI_BOTS = [
    ["OAI-SearchBot", "Mozilla/5.0 (compatible; OAI-SearchBot/1.0; +https://openai.com/searchbot)"],
    ["PerplexityBot", "Mozilla/5.0 (compatible; PerplexityBot/1.0; +https://perplexity.ai/perplexitybot)"],
    ["Claude-SearchBot", "Mozilla/5.0 (compatible; Claude-SearchBot/1.0)"],
    ["ChatGPT-User", "Mozilla/5.0 (compatible; ChatGPT-User/1.0)"],
  ];
  const mockProfileEarned = {
    id: "u-founder",
    username: "golponeer",
    display_name: "Musabbir Rahman",
    bio: "Founder bio",
    avatar_path: null,
  };
  const mockProfileEmpty = {
    id: "u-newbie",
    username: "newbie",
    display_name: "New Reader",
    bio: "",
    avatar_path: null,
  };
  const mockProfileRpcFail = {
    id: "u-rpcfail",
    username: "rpcfail",
    display_name: "RPC Fail User",
    bio: "",
    avatar_path: null,
  };
  const mockProfileOther = {
    id: "u-other",
    username: "other_author",
    display_name: "Other Writer",
    bio: "Other bio",
    avatar_path: null,
  };
  const mockStory = {
    id: "st-1",
    title: "Test Story",
    slug: "test-story",
    genre: "ছোটগল্প",
    author_id: "u-founder",
    published_at: "2026-12-01T00:00:00Z",
    origin_type: "original",
    original_author: null,
    translator_name: null,
    summary: "Summary",
    tags: [],
    subcategories: [],
    status: "complete",
    language: "bn",
    cover_path: null,
  };
  const mockStoryOther = {
    ...mockStory,
    id: "st-2",
    title: "Other Story",
    slug: "other-story",
    author_id: "u-other",
  };
  const mockResp = (data, status = 200) =>
    Promise.resolve({ ok: status >= 200 && status < 300, status, json: async () => data });

  try {
    process.env.VITE_SUPABASE_URL = "https://mock.supabase.invalid";
    process.env.VITE_SUPABASE_ANON_KEY = "mock-anon-key";
    globalThis.fetch = async (url, init) => {
      const s = String(url);
      if (s.includes("/username_redirects?")) return mockResp([]);
      if (s.includes("/profiles?username=eq.golponeer")) return mockResp([mockProfileEarned]);
      if (s.includes("/profiles?username=eq.newbie")) return mockResp([mockProfileEmpty]);
      if (s.includes("/profiles?username=eq.rpcfail")) return mockResp([mockProfileRpcFail]);
      if (s.includes("/profiles?username=eq.other_author")) return mockResp([mockProfileOther]);
      if (s.includes("/profiles?id=in.")) return mockResp([mockProfileEarned, mockProfileEmpty, mockProfileRpcFail, mockProfileOther]);
      if (s.includes("/stories?author_id=eq.u-founder")) return mockResp([mockStory]);
      if (s.includes("/stories?author_id=eq.u-other")) return mockResp([mockStoryOther]);
      if (s.includes("/stories?author_id=eq.")) return mockResp([]);
      if (s.includes("/rpc/get_user_badges")) {
        const body = init?.body ? JSON.parse(String(init.body)) : {};
        const uid = body.p_user_ids?.[0];
        if (uid === "u-founder") {
          return mockResp([{
            user_id: "u-founder",
            badges: [
              "first_story",
              "founder",
              "featured_writer",
              "completed_novel",
              "first_100_writers",
              "translator",
              "keepsake_maker",
              "founder", // duplicate — must dedupe
              "__proto__", // prototype key — must ignore
              "constructor", // prototype key — must ignore
              "readers_choice", // un-awarded future badge — must ignore
              "translated", // story badge, not user badge — must ignore
            ],
          }]);
        }
        if (uid === "u-newbie") return mockResp([{ user_id: "u-newbie", badges: [] }]);
        if (uid === "u-other") return mockResp([{ user_id: "u-other", badges: ["first_story"] }]);
        if (uid === "u-rpcfail") return mockResp({ message: "boom" }, 500);
        return mockResp([]);
      }
      return mockResp([]);
    };

    const callOg = async (query, ua) => {
      const r = mockRes();
      await ogPageHandler(mockReq(query, ua), r);
      return r;
    };

    const earnedExpected = [
      "প্রতিষ্ঠাতা (Founder)",
      "ফিচার্ড লেখক (Featured Writer)",
      "সম্পূর্ণ উপন্যাস (Completed Novel)",
      "প্রথম ১০০ লেখক (First 100 Writers)",
      "অনুবাদক (Translator)",
      "কিপসেক নির্মাতা (Keepsake Maker)",
      "প্রথম গল্প (First Story)",
    ];
    const unearnedForbidden = [
      "অ্যাডমিন", "Admin",
      "ধারাবাহিক লেখক", "Consistent Writer",
      "উৎসাহদাতা", "Encourager",
      "পাঠকের পছন্দ", "Readers' Choice",
      "সবচেয়ে প্রিয়", "Most Loved",
      "উদীয়মান লেখক", "Rising Writer",
      "সেরা লেখক", "Top Writer",
      "জনপ্রিয় লেখক", "Popular Writer",
      "অনুবাদ (Translated)",
    ];

    const authorGb = await callOg({ kind: "author", username: "golponeer" }, GB);
    check("d1 badges GB: 200", authorGb.statusCode === 200);
    check("d1 badges GB: Achievements heading", authorGb.body.includes("<h2>অর্জন · Achievements</h2>"));
    const expectedListHtml = `<ul>${earnedExpected.map((x) => `<li>${x}</li>`).join("")}</ul>`;
    check("d1 badges GB: ALL earned badges BN+EN in exact priority order (deduped)", authorGb.body.includes(expectedListHtml));
    for (const bad of unearnedForbidden) {
      check(`d1 badges GB: NO unearned badge "${bad}"`, !authorGb.body.includes(bad));
    }
    check("d1 badges GB: Person JSON-LD award array matches earned badges",
      authorGb.body.includes(`"award":${JSON.stringify(earnedExpected)}`));

    for (const [botName, ua] of AI_BOTS) {
      const r = await callOg({ kind: "author", username: "golponeer" }, ua);
      check(`d1 badges ${botName}: 200 + heading + all earned badges`,
        r.statusCode === 200 &&
        r.body.includes("<h2>অর্জন · Achievements</h2>") &&
        r.body.includes(expectedListHtml));
    }

    const authorEmpty = await callOg({ kind: "author", username: "newbie" }, GB);
    check("d1 badges empty GB: 200, NO Achievements heading, NO award JSON-LD",
      authorEmpty.statusCode === 200 &&
      !authorEmpty.body.includes("অর্জন · Achievements") &&
      !authorEmpty.body.includes('"award":'));

    const authorRpcFail = await callOg({ kind: "author", username: "rpcfail" }, GB);
    check("d1 badges RPC fail GB: 200, NO fake badges, NO Achievements heading",
      authorRpcFail.statusCode === 200 &&
      !authorRpcFail.body.includes("অর্জন · Achievements") &&
      !authorRpcFail.body.includes("প্রতিষ্ঠাতা") &&
      !authorRpcFail.body.includes('"award":'));

    const authorFb = await callOg({ kind: "author", username: "golponeer" }, FB);
    check("d1 badges FB social bot: head-only OG response without body Achievements section",
      authorFb.statusCode === 200 &&
      !authorFb.body.includes("<h2>অর্জন · Achievements</h2>") &&
      authorFb.body.includes("Visit this page on GolpoNeer"));

    // Founder Person schema identity link (Item 2) + Medium URL check (Item 3)
    const extractJsonLdBlocks = (html) => {
      const blocks = [];
      const re = /<script\s+type="application\/ld\+json">([\s\S]*?)<\/script>/g;
      let m;
      while ((m = re.exec(html)) !== null) {
        blocks.push({ raw: m[1].trim(), data: JSON.parse(m[1]) });
      }
      return blocks;
    };
    const findAuthorBlock = (html) =>
      extractJsonLdBlocks(html).find(
        (b) =>
          Array.isArray(b.data?.["@graph"]) &&
          b.data["@graph"].some(
            (node) =>
              node?.["@type"] === "Person" &&
              typeof node.url === "string" &&
              node.url.startsWith("https://golponeer.com/authors/")
          )
      );
    const findOrgBlock = (html) =>
      extractJsonLdBlocks(html).find(
        (b) =>
          Array.isArray(b.data?.["@graph"]) &&
          b.data["@graph"].some((node) => node?.["@type"] === "Organization")
      );
    const expectedFounderSameAs = JSON.stringify([
      "https://musabbirrahman.dev",
      "https://musabbirrahman.me",
    ]);

    const founderGbBlock = findAuthorBlock(authorGb.body);
    const founderGbPerson = founderGbBlock?.data["@graph"].find((n) => n["@type"] === "Person");
    check("founder identity GB: @id + both sameAs once each + award intact + no .tech",
      founderGbPerson?.["@id"] === "https://musabbirrahman.dev/#person" &&
      Array.isArray(founderGbPerson?.sameAs) &&
      JSON.stringify(founderGbPerson.sameAs) === expectedFounderSameAs &&
      JSON.stringify(founderGbPerson.award) === JSON.stringify(earnedExpected) &&
      !authorGb.body.includes("musabbirrahman.tech"));

    const founderFbBlock = findAuthorBlock(authorFb.body);
    const founderFbPerson = founderFbBlock?.data["@graph"].find((n) => n["@type"] === "Person");
    check("founder identity FB: @id + both sameAs once each + award intact",
      founderFbPerson?.["@id"] === "https://musabbirrahman.dev/#person" &&
      Array.isArray(founderFbPerson?.sameAs) &&
      JSON.stringify(founderFbPerson.sameAs) === expectedFounderSameAs &&
      JSON.stringify(founderFbPerson.award) === JSON.stringify(earnedExpected));

    const orgBlock = findOrgBlock(authorGb.body);
    const orgNode = orgBlock?.data["@graph"].find((n) => n["@type"] === "Organization");
    check("item 3 shell Organization.founder.sameAs: uses musabbirrahman.medium.com",
      Array.isArray(orgNode?.founder?.sameAs) &&
      orgNode.founder.sameAs.includes("https://musabbirrahman.medium.com") &&
      !orgNode.founder.sameAs.includes("https://medium.com/@musabbirrahman") &&
      !authorGb.body.includes("https://medium.com/@musabbirrahman"));

    const emptyBlock = findAuthorBlock(authorEmpty.body);
    const emptyPerson = emptyBlock?.data["@graph"].find((n) => n["@type"] === "Person");
    const expectedEmptyJson =
      '{"@context":"https://schema.org","@graph":[{"@type":"Person","name":"New Reader","url":"https://golponeer.com/authors/newbie"},{"@type":"BreadcrumbList","itemListElement":[{"@type":"ListItem","position":1,"name":"Home","item":"https://golponeer.com/"},{"@type":"ListItem","position":2,"name":"New Reader","item":"https://golponeer.com/authors/newbie"}]}]}';
    check("non-founder empty GB: no @id, no sameAs, byte-identical JSON-LD",
      emptyPerson &&
      !("@id" in emptyPerson) &&
      !("sameAs" in emptyPerson) &&
      emptyBlock.raw === expectedEmptyJson);

    const rpcFailBlock = findAuthorBlock(authorRpcFail.body);
    const rpcFailPerson = rpcFailBlock?.data["@graph"].find((n) => n["@type"] === "Person");
    check("non-founder rpcfail GB: no @id, no sameAs",
      rpcFailPerson && !("@id" in rpcFailPerson) && !("sameAs" in rpcFailPerson));

    const authorOther = await callOg({ kind: "author", username: "other_author" }, GB);
    const otherBlock = findAuthorBlock(authorOther.body);
    const otherPerson = otherBlock?.data["@graph"].find((n) => n["@type"] === "Person");
    const expectedOtherPersonJson =
      '{"@type":"Person","name":"Other Writer","url":"https://golponeer.com/authors/other_author","description":"Other bio","jobTitle":"Author","award":["প্রথম গল্প (First Story)"]}';
    check("non-founder with story + badge GB: no @id, no sameAs, byte-identical Person JSON-LD",
      authorOther.statusCode === 200 &&
      otherPerson &&
      !("@id" in otherPerson) &&
      !("sameAs" in otherPerson) &&
      JSON.stringify(otherPerson) === expectedOtherPersonJson);
  } finally {
    globalThis.fetch = prevFetch;
    if (prevUrl === undefined) delete process.env.VITE_SUPABASE_URL;
    else process.env.VITE_SUPABASE_URL = prevUrl;
    if (prevKey === undefined) delete process.env.VITE_SUPABASE_ANON_KEY;
    else process.env.VITE_SUPABASE_ANON_KEY = prevKey;
  }
}

// === Pack D2: keepsake OG meta, dynamic OG PNG/cover proxy, anthology_winner badge prerender
{
  const prevUrl = process.env.VITE_SUPABASE_URL;
  const prevKey = process.env.VITE_SUPABASE_ANON_KEY;
  const prevFetch = globalThis.fetch;
  const fakeJpeg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46]);
  const tplKeepsake = {
    slug: "tpl-demo",
    excerpt: "মেঘের আড়ালে রোদ।",
    template: "midnight",
    bg_style: "template",
    source_title: "বর্ষার চিঠি",
    source_author_name: "নুসরাত রহমান",
    source_original_author: null,
    keeper_name: "মুসাব্বির",
    source_author_username: "nusrat_rahman",
    source_slug: "borshar-chithi",
  };
  const coverKeepsake = {
    ...tplKeepsake,
    slug: "cov-demo",
    bg_style: "cover",
  };
  const anthWinnerProfile = {
    id: "u-anth-winner",
    username: "anth_winner",
    display_name: "সংকলন লেখক",
    bio: "Contest winner bio.",
    avatar_path: null,
    role: "user",
  };

  process.env.VITE_SUPABASE_URL = "https://mock-d2.supabase.invalid";
  process.env.VITE_SUPABASE_ANON_KEY = "mock-anon-key";
  globalThis.fetch = async (url) => {
    const u = String(url);
    const jsonRes = (data, status = 200) => ({ ok: status >= 200 && status < 300, status, json: async () => data, headers: new Headers({ "content-type": "application/json" }) });
    if (u.includes("/rest/v1/rpc/keepsakes_public?slug=eq.tpl-demo")) return jsonRes([tplKeepsake]);
    if (u.includes("/rest/v1/rpc/keepsakes_public?slug=eq.cov-demo")) return jsonRes([coverKeepsake]);
    if (u.includes("/rest/v1/rpc/keepsakes_public?slug=eq.revoked")) return jsonRes([]);
    if (u.includes("/rest/v1/stories?slug=eq.borshar-chithi")) {
      return jsonRes([{ cover_path: "11111111-1111-1111-1111-111111111111/cover.jpg", author: { username: "nusrat_rahman" } }]);
    }
    if (u.includes("/storage/v1/object/public/cover-thumbs/")) {
      return {
        ok: true,
        status: 200,
        headers: new Headers({ "content-type": "image/jpeg" }),
        arrayBuffer: async () => fakeJpeg.buffer.slice(fakeJpeg.byteOffset, fakeJpeg.byteOffset + fakeJpeg.byteLength),
      };
    }
    if (u.includes("/rest/v1/profiles") && u.includes("anth_winner")) return jsonRes([anthWinnerProfile]);
    if (u.includes("/rest/v1/stories?") && u.includes("u-anth-winner")) return jsonRes([]);
    if (u.includes("/rest/v1/rpc/get_user_badges")) {
      const uid = u.includes("all_reader") ? "u-all-reader" : "u-anth-winner";
      return jsonRes([{ user_id: uid, badges: ["anthology_winner"] }]);
    }
    return jsonRes([], 404);
  };

  try {
    const callKeepsakeOg = async (slug) => {
      const req = { query: { slug }, url: `/k/${encodeURIComponent(slug)}`, headers: {} };
      const res = mockRes();
      await keepsakeOgHandler(req, res);
      return res;
    };
    const callKeepsakeImg = async (slug) => {
      const req = { query: { slug }, url: `/api/og-keepsake-image?slug=${encodeURIComponent(slug)}`, headers: {} };
      const res = mockRes();
      await keepsakeImgHandler(req, res);
      return res;
    };

    const ogPub = await callKeepsakeOg("tpl-demo");
    check("d2 keepsake OG public: quote as og:title/twitter:title + story/author/keeper in description + 1200x630 PNG URL",
      ogPub.statusCode === 200 &&
      ogPub.body.includes('property="og:title" content="“মেঘের আড়ালে রোদ।”"') &&
      ogPub.body.includes('name="twitter:title" content="“মেঘের আড়ালে রোদ।”"') &&
      ogPub.body.includes('property="og:description" content="বর্ষার চিঠি · নুসরাত রহমান · Kept by মুসাব্বির | GolpoNeer"') &&
      ogPub.body.includes('name="twitter:description" content="বর্ষার চিঠি · নুসরাত রহমান · Kept by মুসাব্বির | GolpoNeer"') &&
      ogPub.body.includes('property="og:image" content="https://golponeer.com/api/og-keepsake-image?slug=tpl-demo&amp;v=2"') &&
      ogPub.body.includes('name="twitter:image" content="https://golponeer.com/api/og-keepsake-image?slug=tpl-demo&amp;v=2"') &&
      ogPub.body.includes('property="og:image:type" content="image/png"') &&
      ogPub.body.includes('property="og:image:width" content="1200"') &&
      ogPub.body.includes('property="og:image:height" content="630"'));

    const ogRev = await callKeepsakeOg("revoked");
    check("d2 keepsake OG revoked: 404 + no-store + generic og-cover.jpg + zero leak",
      ogRev.statusCode === 404 &&
      ogRev.headers["Cache-Control"] === "no-store" &&
      ogRev.body.includes("https://golponeer.com/og-cover.jpg") &&
      !ogRev.body.includes("মেঘের আড়ালে রোদ") &&
      !ogRev.body.includes("বর্ষার চিঠি") &&
      !ogRev.body.includes("মুসাব্বির"));

    const pngMagic = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    const readPngDims = (buf) => ({ w: buf.readUInt32BE(16), h: buf.readUInt32BE(20) });

    const imgTpl = await callKeepsakeImg("tpl-demo");
    const tplDims = Buffer.isBuffer(imgTpl.body) && imgTpl.body.length > 24 ? readPngDims(imgTpl.body) : { w: 0, h: 0 };
    check("d2 keepsake img template: 200 + image/png + 1200x630 PNG (>10KB)",
      imgTpl.statusCode === 200 &&
      imgTpl.headers["Content-Type"] === "image/png" &&
      Buffer.isBuffer(imgTpl.body) &&
      imgTpl.body.subarray(0, 8).equals(pngMagic) &&
      tplDims.w === 1200 &&
      tplDims.h === 630 &&
      imgTpl.body.length > 10000);

    const imgCov = await callKeepsakeImg("cov-demo");
    const covDims = Buffer.isBuffer(imgCov.body) && imgCov.body.length > 24 ? readPngDims(imgCov.body) : { w: 0, h: 0 };
    check("d2 keepsake img cover: 200 + rendered 1200x630 PNG (never raw JPEG)",
      imgCov.statusCode === 200 &&
      imgCov.headers["Content-Type"] === "image/png" &&
      Buffer.isBuffer(imgCov.body) &&
      imgCov.body.subarray(0, 8).equals(pngMagic) &&
      !imgCov.body.equals(fakeJpeg) &&
      covDims.w === 1200 &&
      covDims.h === 630 &&
      imgCov.body.length > 10000);

    const imgRev = await callKeepsakeImg("revoked");
    check("d2 keepsake img revoked: 404 + no-store",
      imgRev.statusCode === 404 &&
      imgRev.headers["Cache-Control"] === "no-store");

    const ogWinnerRes = mockRes();
    await ogPageHandler(mockReq({ kind: "author", username: "anth_winner" }, GB), ogWinnerRes);
    check("d2 author prerender: anthology_winner badge in list + JSON-LD award",
      ogWinnerRes.statusCode === 200 &&
      ogWinnerRes.body.includes("<li>সংকলন বিজয়ী (Anthology Winner)</li>") &&
      ogWinnerRes.body.includes('"award":["সংকলন বিজয়ী (Anthology Winner)"]'));

    // Reading streak & community badges prerender parity (all 10 new badges in exact priority order)
    const prevFetch2 = globalThis.fetch;
    globalThis.fetch = async (url) => {
      const u = String(url);
      const jsonRes = (data, status = 200) => ({ ok: status >= 200 && status < 300, status, json: async () => data, headers: new Headers({ "content-type": "application/json" }) });
      if (u.includes("/rest/v1/profiles") && u.includes("supreme_reader")) {
        return jsonRes([{ id: "u-supreme", username: "supreme_reader", display_name: "শতদিনের পাঠক", bio: "Avid reader", avatar_path: null, role: "reader" }]);
      }
      if (u.includes("/rest/v1/stories?")) return jsonRes([]);
      if (u.includes("/rest/v1/rpc/get_user_badges")) {
        return jsonRes([{
          user_id: "u-supreme",
          badges: [
            "streak_3", "first_story", "early_supporter", "night_reader", "streak_7",
            "classic_lover", "helpful_commenter", "keepsake_curator", "bookworm",
            "streak_30", "streak_100", "streak_100",
          ],
        }]);
      }
      return jsonRes([], 404);
    };
    const expectedAllReader = [
      "শতদিনের পাঠক (100-Day Reader)",
      "৩০ দিনের পাঠক (30-Day Reader)",
      "বইপোকা (Bookworm)",
      "কিপসেক সংগ্রাহক (Keepsake Curator)",
      "সহৃদয় মন্তব্যকারী (Helpful Commenter)",
      "ক্লাসিকপ্রেমী (Classic Lover)",
      "৭ দিনের পাঠক (7-Day Reader)",
      "রাতের পাঠক (Night Reader)",
      "শুরুর সঙ্গী (Early Supporter)",
      "৩ দিনের পাঠক (3-Day Reader)",
      "প্রথম গল্প (First Story)",
    ];
    const ogSupRes = mockRes();
    await ogPageHandler(mockReq({ kind: "author", username: "supreme_reader" }, GB), ogSupRes);
    globalThis.fetch = prevFetch2;
    check("streak badges prerender: ALL 10 new badges + first_story in exact priority order (deduped)",
      ogSupRes.statusCode === 200 &&
      ogSupRes.body.includes(`<ul>${expectedAllReader.map((x) => `<li>${x}</li>`).join("")}</ul>`) &&
      ogSupRes.body.includes(`"award":${JSON.stringify(expectedAllReader)}`));

    // Anthology champion (×3) author prerender + /anthologies/:slug OG prerender
    const prevFetch3 = globalThis.fetch;
    globalThis.fetch = async (url) => {
      const u = String(url);
      const jsonRes = (data, status = 200) => ({ ok: status >= 200 && status < 300, status, json: async () => data, headers: new Headers({ "content-type": "application/json" }) });
      if (u.includes("/rest/v1/profiles") && u.includes("champ_writer")) {
        return jsonRes([{ id: "u-champ", username: "champ_writer", display_name: "চ্যাম্পিয়ন লেখক", bio: "3-time winner", avatar_path: null, role: "reader" }]);
      }
      if (u.includes("/rest/v1/rpc/get_user_badges")) {
        return jsonRes([{ user_id: "u-champ", badges: ["anthology_winner", "anthology_champion"] }]);
      }
      if (u.includes("/rest/v1/rpc/get_anthology_win_counts")) {
        return jsonRes([{ user_id: "u-champ", win_count: 3 }]);
      }
      if (u.includes("/rest/v1/anthologies?slug=eq.shorot-2026")) {
        return jsonRes([{
          id: "anth-1", slug: "shorot-2026",
          title_bn: "শরৎ সংকলন ২০২৬", title_en: "Autumn Anthology 2026",
          theme_bn: "শরতের গল্প", theme_en: "Autumn tales",
          deadline: "2027-01-15T00:00:00Z", status: "announced",
        }]);
      }
      if (u.includes("/rest/v1/anthologies?slug=eq.draft-open-2026")) {
        return jsonRes([{
          id: "anth-open", slug: "draft-open-2026",
          title_bn: "খোলা সংকলন ২০২৬", title_en: "Open Anthology 2026",
          theme_bn: "চলমান প্রতিযোগিতা", theme_en: "Ongoing contest",
          deadline: "2027-03-15T00:00:00Z", status: "open",
        }]);
      }
      if (u.includes("/rest/v1/rpc/get_writer_leaderboard")) {
        return jsonRes([
          {
            user_id: "u-top1", username: "top_writer", display_name: "শীর্ষ লেখক",
            story_count: 5, total_views: 1200, total_likes: 90, follower_count: 40,
            anthology_wins: 2, featured_count: 1, score: 3395,
          },
        ]);
      }
      if (u.includes("/rest/v1/anthology_submissions?")) {
        return jsonRes([{
          winner_rank: 1,
          story: { title: "সোনালী শরৎ", slug: "sonali-shorot", author: { username: "champ_writer", display_name: "চ্যাম্পিয়ন লেখক" } },
          author: { username: "champ_writer", display_name: "চ্যাম্পিয়ন লেখক" },
        }]);
      }
      if (u.includes("/rest/v1/stories?")) return jsonRes([]);
      return jsonRes([], 404);
    };
    const ogChampRes = mockRes();
    await ogPageHandler(mockReq({ kind: "author", username: "champ_writer" }, GB), ogChampRes);
    const ogAnthRes = mockRes();
    await ogPageHandler(mockReq({ kind: "anthology", slug: "shorot-2026" }, GB), ogAnthRes);
    const ogAnthFb = mockRes();
    await ogPageHandler(mockReq({ kind: "anthology", slug: "shorot-2026" }, "facebookexternalhit/1.1"), ogAnthFb);
    const ogOpenAnthRes = mockRes();
    await ogPageHandler(mockReq({ kind: "anthology", slug: "draft-open-2026" }, GB), ogOpenAnthRes);
    const ogOpenAnthFb = mockRes();
    await ogPageHandler(mockReq({ kind: "anthology", slug: "draft-open-2026" }, "facebookexternalhit/1.1"), ogOpenAnthFb);
    const ogBoardGb = mockRes();
    await ogPageHandler(mockReq({ kind: "leaderboard" }, GB), ogBoardGb);
    const ogBoardFb = mockRes();
    await ogPageHandler(mockReq({ kind: "leaderboard" }, "facebookexternalhit/1.1"), ogBoardFb);
    globalThis.fetch = prevFetch3;

    check("leaderboard prerender GB: 200 + canonical + ranked author link",
      ogBoardGb.statusCode === 200 &&
      ogBoardGb.body.includes('<link rel="canonical" href="https://golponeer.com/leaderboard" />') &&
      ogBoardGb.body.includes("লেখক লিডারবোর্ড") &&
      ogBoardGb.body.includes('href="https://golponeer.com/authors/top_writer"') &&
      ogBoardGb.body.includes("শীর্ষ লেখক"));
    check("leaderboard OG FB: 200 + title + top writer description",
      ogBoardFb.statusCode === 200 &&
      ogBoardFb.body.includes("লেখক লিডারবোর্ড · Writer Leaderboard | GolpoNeer") &&
      ogBoardFb.body.includes("#1 শীর্ষ লেখক"));

    check("anthology champion prerender: supreme champion + winner include ×3 multiplier",
      ogChampRes.statusCode === 200 &&
      ogChampRes.body.includes("<li>সংকলন চ্যাম্পিয়ন (Anthology Champion) ×3</li>") &&
      ogChampRes.body.includes("<li>সংকলন বিজয়ী (Anthology Winner) ×3</li>") &&
      ogChampRes.body.includes('"award":["সংকলন চ্যাম্পিয়ন (Anthology Champion) ×3","সংকলন বিজয়ী (Anthology Winner) ×3"]'));
    check("anthology detail prerender GB: title + theme + ranked winner #1",
      ogAnthRes.statusCode === 200 &&
      ogAnthRes.body.includes("শরৎ সংকলন ২০২৬") &&
      ogAnthRes.body.includes("সোনালী শরৎ") &&
      ogAnthRes.body.includes("#1"));
    check("anthology detail OG FB: title + Winners description",
      ogAnthFb.statusCode === 200 &&
      ogAnthFb.body.includes("শরৎ সংকলন ২০২৬") &&
      ogAnthFb.body.includes("Winners: #1 সোনালী শরৎ"));
    check("anthology open prerender GB: does NOT leak unannounced winners",
      ogOpenAnthRes.statusCode === 200 &&
      ogOpenAnthRes.body.includes("খোলা সংকলন ২০২৬") &&
      !ogOpenAnthRes.body.includes("সোনালী শরৎ") &&
      !ogOpenAnthRes.body.includes("Winners:") &&
      !ogOpenAnthRes.body.includes("বিজয়ী ও র‍্যাংকিং"));
    check("anthology open OG FB: does NOT leak unannounced winners",
      ogOpenAnthFb.statusCode === 200 &&
      ogOpenAnthFb.body.includes("খোলা সংকলন ২০২৬") &&
      !ogOpenAnthFb.body.includes("সোনালী শরৎ") &&
      !ogOpenAnthFb.body.includes("Winners:"));
  } finally {
    globalThis.fetch = prevFetch;
    if (prevUrl === undefined) delete process.env.VITE_SUPABASE_URL;
    else process.env.VITE_SUPABASE_URL = prevUrl;
    if (prevKey === undefined) delete process.env.VITE_SUPABASE_ANON_KEY;
    else process.env.VITE_SUPABASE_ANON_KEY = prevKey;
  }
}

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail > 0 ? 1 : 0);
