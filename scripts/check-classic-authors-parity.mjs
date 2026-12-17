// Classic-author parity check.
//
// src/lib/classic-authors.ts is the source of truth for classic-author
// pages. api/og-page.js carries a hand-synced CLASSIC_AUTHORS mirror
// (bot title/description/prerender) and api/sitemap.js a slug list.
// If they drift, bots serve a different page than visitors, or the
// sitemap lists a slug nobody serves. This script fails CI on drift.
// Run: `node scripts/check-classic-authors-parity.mjs`.

import { CLASSIC_AUTHORS as SRC } from "../src/lib/classic-authors.ts";
import { CLASSIC_AUTHORS as API } from "../api/og-page.js";
import { CLASSIC_AUTHOR_SLUGS as SITEMAP_SLUGS, CLASSIC_AUTHORS as SITEMAP_MATCH } from "../api/sitemap.js";

const failures = [];
const srcKeys = Object.keys(SRC).sort();
const apiKeys = Object.keys(API).sort();

if (JSON.stringify(srcKeys) !== JSON.stringify(apiKeys)) {
  failures.push(
    `Slugs differ: src [${srcKeys.join(", ")}] vs api/og-page.js [${apiKeys.join(", ")}]`
  );
}
for (const k of srcKeys) {
  const a = SRC[k];
  const b = API[k];
  if (!b) continue;
  for (const field of ["slug", "bn", "en", "titleBn"]) {
    if (a[field] !== b[field])
      failures.push(`"${k}".${field} differs: src "${a[field]}" vs api "${b[field]}"`);
  }
  if (JSON.stringify(a.match) !== JSON.stringify(b.match))
    failures.push(
      `"${k}".match differs: src [${a.match.join(", ")}] vs api [${b.match.join(", ")}]`
    );
  if (a.slug !== k) failures.push(`"${k}": slug field "${a.slug}" != registry key`);
}
const sitemapSorted = [...SITEMAP_SLUGS].sort();
if (JSON.stringify(srcKeys) !== JSON.stringify(sitemapSorted)) {
  failures.push(
    `Sitemap slugs differ: src [${srcKeys.join(", ")}] vs api/sitemap.js [${sitemapSorted.join(", ")}]`
  );
}

for (const k of srcKeys) {
  if (JSON.stringify(SRC[k].match) !== JSON.stringify(SITEMAP_MATCH[k]))
    failures.push(`"${k}".match differs: src [${SRC[k].match.join(", ")}] vs sitemap [${(SITEMAP_MATCH[k] ?? []).join(", ")}]`);
}

if (failures.length > 0) {
  console.error(`Classic-author parity FAILED (${failures.length} problem${failures.length > 1 ? "s" : ""}):`);
  for (const f of failures) console.error(`  - ${f}`);
  console.error("Fix the api/ copy (or the src/ source) so the registry matches, then re-run.");
  process.exit(1);
}
console.log(
  `Classic-author parity OK: ${srcKeys.length} classic authors — src/, api/og-page.js and api/sitemap.js agree.`
);
