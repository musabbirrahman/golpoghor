/**
 * Parity check: the guide data the prerender serves must match the
 * data the SPA renders.
 *
 * Compares `src/lib/guides.ts` (single source of truth, imported by
 * `src/pages/guides.tsx`) with `api/guides-data.js` (the generated
 * plain-JS copy, imported by `api/prerender.js` and
 * `api/sitemap.js`). If they differ, the copy is stale — regenerate:
 *
 *   node scripts/generate-guides.mjs
 *
 * Also checks the order arrays name exactly the guides that exist,
 * so an index page cannot link to a missing guide (or hide one).
 *
 * Run: `node scripts/check-guides-parity.mjs`
 * CI: wired into `.github/workflows/ci.yml` (after the legal check).
 */
import {
  APP_PAGE as SRC_APP,
  BOOKS_INDEX as SRC_BOOKS_INDEX,
  BOOK_GUIDES as SRC_BOOKS,
  BOOK_ORDER as SRC_BOOK_ORDER,
  CHARACTERS_INDEX as SRC_CHARACTERS_INDEX,
  CHARACTER_GUIDES as SRC_CHARACTERS,
  CHARACTER_ORDER as SRC_CHARACTER_ORDER,
  GUIDES_HUB as SRC_HUB,
  STORY_TO_GUIDE as SRC_STORY_TO_GUIDE,
  TOPIC_GUIDES as SRC_TOPICS,
  TOPIC_GUIDE_ORDER as SRC_TOPIC_ORDER,
} from "../src/lib/guides.ts";
import {
  APP_PAGE as API_APP,
  BOOKS_INDEX as API_BOOKS_INDEX,
  BOOK_GUIDES as API_BOOKS,
  BOOK_ORDER as API_BOOK_ORDER,
  CHARACTERS_INDEX as API_CHARACTERS_INDEX,
  CHARACTER_GUIDES as API_CHARACTERS,
  CHARACTER_ORDER as API_CHARACTER_ORDER,
  GUIDES_HUB as API_HUB,
  STORY_TO_GUIDE as API_STORY_TO_GUIDE,
  TOPIC_GUIDES as API_TOPICS,
  TOPIC_GUIDE_ORDER as API_TOPIC_ORDER,
} from "../api/guides-data.js";

const failures = [];
function fail(msg) {
  failures.push(msg);
  console.error(`FAIL: ${msg}`);
}

function compare(name, src, api) {
  if (JSON.stringify(src) !== JSON.stringify(api)) {
    fail(`${name} differs between src/lib/guides.ts and api/guides-data.js — regenerate with: node scripts/generate-guides.mjs`);
  }
}

compare("BOOK_GUIDES", SRC_BOOKS, API_BOOKS);
compare("CHARACTER_GUIDES", SRC_CHARACTERS, API_CHARACTERS);
compare("BOOK_ORDER", SRC_BOOK_ORDER, API_BOOK_ORDER);
compare("CHARACTER_ORDER", SRC_CHARACTER_ORDER, API_CHARACTER_ORDER);
compare("BOOKS_INDEX", SRC_BOOKS_INDEX, API_BOOKS_INDEX);
compare("CHARACTERS_INDEX", SRC_CHARACTERS_INDEX, API_CHARACTERS_INDEX);
compare("APP_PAGE", SRC_APP, API_APP);
compare("GUIDES_HUB", SRC_HUB, API_HUB);
compare("STORY_TO_GUIDE", SRC_STORY_TO_GUIDE, API_STORY_TO_GUIDE);
compare("TOPIC_GUIDES", SRC_TOPICS, API_TOPICS);
compare("TOPIC_GUIDE_ORDER", SRC_TOPIC_ORDER, API_TOPIC_ORDER);

// Validate every guide reference inside GUIDES_HUB (prototype-safe).
function checkHubRef(ref, where) {
  const map = ref.kind === "book" ? SRC_BOOKS : ref.kind === "character" ? SRC_CHARACTERS : null;
  if (!map || !Object.hasOwn(map, ref.slug)) {
    fail(`GUIDES_HUB.${where} references missing ${ref.kind} guide "${ref.slug}"`);
  }
}
for (const ref of SRC_HUB.popular) checkHubRef(ref, "popular");
for (const author of SRC_HUB.authors) {
  for (const ref of author.guides) checkHubRef(ref, `authors[${author.id}].guides`);
}

// Validate every story -> guide mapping (canonical key + target exists).
for (const [key, ref] of Object.entries(SRC_STORY_TO_GUIDE)) {
  const parts = key.split("/");
  const [user, slug] = parts;
  if (
    parts.length !== 2 ||
    !user ||
    !slug ||
    user !== user.toLowerCase() ||
    /%[0-9a-f]{2}/i.test(key)
  ) {
    fail(`STORY_TO_GUIDE key "${key}" must be "lowercase_username/raw_utf8_slug"`);
  }
  checkHubRef(ref, `STORY_TO_GUIDE["${key}"]`);
}

// Every guide must carry non-empty bilingual hooks for /guides hub cards.
for (const [slug, g] of Object.entries(SRC_BOOKS)) {
  if (!g.hook?.bn?.trim() || !g.hook?.en?.trim()) {
    fail(`book guide "${slug}" is missing a bilingual hook`);
  }
}
for (const [slug, g] of Object.entries(SRC_CHARACTERS)) {
  if (!g.hook?.bn?.trim() || !g.hook?.en?.trim()) {
    fail(`character guide "${slug}" is missing a bilingual hook`);
  }
}

// Order arrays must name exactly the guides that exist.
for (const slug of SRC_BOOK_ORDER) {
  if (!(slug in SRC_BOOKS)) fail(`BOOK_ORDER names "${slug}", which is not in BOOK_GUIDES`);
}
for (const slug of Object.keys(SRC_BOOKS)) {
  if (!SRC_BOOK_ORDER.includes(slug)) fail(`book guide "${slug}" is missing from BOOK_ORDER — it would not appear on /books`);
}
for (const slug of SRC_CHARACTER_ORDER) {
  if (!(slug in SRC_CHARACTERS)) fail(`CHARACTER_ORDER names "${slug}", which is not in CHARACTER_GUIDES`);
}
for (const slug of Object.keys(SRC_CHARACTERS)) {
  if (!SRC_CHARACTER_ORDER.includes(slug)) fail(`character guide "${slug}" is missing from CHARACTER_ORDER — it would not appear on /characters`);
}
for (const slug of SRC_TOPIC_ORDER) {
  if (!Object.hasOwn(SRC_TOPICS, slug)) fail(`TOPIC_GUIDE_ORDER names "${slug}", which is not in TOPIC_GUIDES`);
}
for (const [slug, g] of Object.entries(SRC_TOPICS)) {
  if (!SRC_TOPIC_ORDER.includes(slug)) fail(`topic guide "${slug}" is missing from TOPIC_GUIDE_ORDER`);
  if (g.slug !== slug) fail(`topic guide key "${slug}" has slug "${g.slug}" — key and slug must match`);
  if (!g.hook?.bn?.trim() || !g.hook?.en?.trim()) fail(`topic guide "${slug}" is missing a bilingual hook`);
}

for (const [slug, g] of Object.entries(SRC_BOOKS)) {
  if (g.slug !== slug) fail(`book guide key "${slug}" has slug "${g.slug}" — key and slug must match`);
}
for (const [slug, g] of Object.entries(SRC_CHARACTERS)) {
  if (g.slug !== slug) fail(`character guide key "${slug}" has slug "${g.slug}" — key and slug must match`);
}

if (failures.length > 0) {
  console.error(`\nGuides parity FAILED (${failures.length} issue${failures.length === 1 ? "" : "s"}).`);
  process.exit(1);
}
console.log(
  `Guides parity OK: ${Object.keys(SRC_BOOKS).length} books, ${Object.keys(SRC_CHARACTERS).length} characters, all matching.`,
);
