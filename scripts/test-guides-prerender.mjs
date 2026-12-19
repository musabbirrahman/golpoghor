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
check("opekkha: title", opekkha.body.includes("<title>অপেক্ষা — হুমায়ূন আহমেদ: কাহিনী, চরিত্র ও পাঠ-পর্যালোচনা | GolpoNeer</title>"));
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
check("opekkha: og:title is the guide's", opekkha.body.includes('<meta property="og:title" content="অপেক্ষা — হুমায়ূন আহমেদ: কাহিনী, চরিত্র ও পাঠ-পর্যালোচনা | GolpoNeer" />'));
check("opekkha: og:url is the guide's", opekkha.body.includes('<meta property="og:url" content="https://golponeer.com/books/opekkha" />'));
check("opekkha: twitter:title is the guide's", opekkha.body.includes('<meta name="twitter:title" content="অপেক্ষা'));
check("opekkha: NO generic og:title", !opekkha.body.includes('property="og:title" content="GolpoNeer — গল্পনীড় · A nest for stories"'));
check("opekkha: og:description is the guide's", opekkha.body.includes('<meta property="og:description" content="হুমায়ূন আহমেদের অপেক্ষা উপন্যাসের কাহিনী'));
check("opekkha: twitter:description is the guide's", opekkha.body.includes('<meta name="twitter:description" content="হুমায়ূন আহমেদের অপেক্ষা উপন্যাসের কাহিনী'));
check("opekkha: NO generic og:description", !opekkha.body.includes('property="og:description"') || !opekkha.body.includes("Read and publish stories in Bangla and English — originals"));

// 2. হিমু character guide (Googlebot).
const himu = await call({ kind: "character", slug: "himu" }, GB);
check("himu: 200", himu.statusCode === 200);
check("himu: title", himu.body.includes("<title>হিমু চরিত্র — হুমায়ূন আহমেদের সৃষ্টি: পরিচিতি ও বৈশিষ্ট্য | GolpoNeer</title>"));
check("himu: canonical", himu.body.includes('href="https://golponeer.com/characters/himu"'));
check("himu: h1", himu.body.includes("<h1>হিমু</h1>"));
check("himu: Article JSON-LD", himu.body.includes('"@type":"Article"'));

// 3. Books index (Googlebot) — links to every guide.
const books = await call({ kind: "books" }, GB);
check("books: 200", books.statusCode === 200);
check("books: h1", books.body.includes("<h1>বই পরিচিতি</h1>"));
check("books: canonical", books.body.includes('href="https://golponeer.com/books"'));
for (const slug of ["opekkha", "shesher-kobita", "devdas", "himu"]) {
  check(`books: links /books/${slug}`, books.body.includes(`href="https://golponeer.com/books/${slug}"`));
}
check("books: ItemList JSON-LD", books.body.includes('"@type":"ItemList"'));

// 4. Characters index + app page (Googlebot).
const chars = await call({ kind: "characters" }, GB);
check("characters: 200", chars.statusCode === 200);
check("characters: h1", chars.body.includes("<h1>প্রিয় চরিত্র</h1>"));
check("characters: links misir-ali", chars.body.includes('href="https://golponeer.com/characters/misir-ali"'));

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
  hub.body.includes("<title>গাইড — বই নিয়ে জানুন: বাংলা বই ও চরিত্র পরিচিতি | GolpoNeer</title>"),
);
check(
  "guides hub: canonical",
  hub.body.includes('<link rel="canonical" href="https://golponeer.com/guides" />'),
);
check(
  "guides hub: own meta description",
  hub.body.includes("বইটা কেমন, চরিত্রটা কে, কোথা থেকে শুরু করবেন জানুন গল্পনীড়ের গাইডে।"),
);
check(
  "guides hub: og:title",
  hub.body.includes('<meta property="og:title" content="গাইড — বই নিয়ে জানুন: বাংলা বই ও চরিত্র পরিচিতি | GolpoNeer" />'),
);
check(
  "guides hub: og:description",
  hub.body.includes('<meta property="og:description" content="অপেক্ষা, শেষের কবিতা, দেবদাস, হিমু ও মিসির আলি'),
);
check(
  "guides hub: og:url",
  hub.body.includes('<meta property="og:url" content="https://golponeer.com/guides" />'),
);
check(
  "guides hub: twitter:title",
  hub.body.includes('<meta name="twitter:title" content="গাইড — বই নিয়ে জানুন'),
);
check(
  "guides hub: twitter:description",
  hub.body.includes('<meta name="twitter:description" content="অপেক্ষা, শেষের কবিতা, দেবদাস, হিমু ও মিসির আলি'),
);
check("guides hub: h1", hub.body.includes("<h1>গাইড — বই নিয়ে জানুন</h1>"));
for (const h2 of ["জনপ্রিয় গাইড", "বই পরিচিতি", "চরিত্র পরিচিতি", "লেখক অনুযায়ী", "সাধারণ প্রশ্ন"]) {
  check(`guides hub: section ${h2}`, hub.body.includes(`<h2>${h2}</h2>`));
}
for (const slug of ["opekkha", "shesher-kobita", "devdas", "himu"]) {
  check(`guides hub: links /books/${slug}`, hub.body.includes(`href="https://golponeer.com/books/${slug}"`));
}
for (const slug of ["himu", "misir-ali"]) {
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
  "guides hub: NO Humayun Ahmed author page link",
  !hub.body.includes("/authors/humayun-ahmed"),
);
check("guides hub: links /write", hub.body.includes('href="https://golponeer.com/write"'));
check("guides hub: CollectionPage JSON-LD", hub.body.includes('"@type":"CollectionPage"'));
check("guides hub: ItemList JSON-LD", hub.body.includes('"@type":"ItemList"'));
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

    const tagore = await callHandler(ogPageHandler, { kind: "author", username: "rabindranath-tagore" });
    check("og-page tagore: 200", tagore.statusCode === 200);
    check(
      "og-page tagore: links /books/shesher-kobita",
      tagore.body.includes('href="https://golponeer.com/books/shesher-kobita"'),
    );

    const sharat = await callHandler(ogPageHandler, { kind: "author", username: "sharat-chandra-chattopadhyay" });
    check("og-page sharat: 200", sharat.statusCode === 200);
    check(
      "og-page sharat: links /books/devdas",
      sharat.body.includes('href="https://golponeer.com/books/devdas"'),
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

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail > 0 ? 1 : 0);
