/**
 * Regenerates `api/guides-data.js` (the plain-JS copy of the guide
 * data) from the single source of truth, `src/lib/guides.ts`.
 *
 * Run: `node scripts/generate-guides.mjs`
 * Check: `node scripts/check-guides-parity.mjs` (also run in CI) —
 * it fails if the generated copy has drifted from the source.
 *
 * The prerender function (`api/prerender.js`) and the sitemap
 * (`api/sitemap.js`) import the generated copy because Vercel's
 * api/ functions must not depend on importing TypeScript out of
 * `src/`; the copy keeps that boundary clean.
 */
import { writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";
import {
  APP_PAGE,
  BOOKS_INDEX,
  BOOK_GUIDES,
  BOOK_ORDER,
  CHARACTERS_INDEX,
  CHARACTER_GUIDES,
  CHARACTER_ORDER,
  GUIDES_HUB,
  STORY_TO_GUIDE,
  TOPIC_GUIDES,
  TOPIC_GUIDE_ORDER,
  READING_PATHS,
  READING_PATH_ORDER,
} from "../src/lib/guides.ts";

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const outPath = path.join(repoRoot, "api", "guides-data.js");

const header = `/**
 * GENERATED — do not edit by hand.
 * Plain-JS copy of the guide data in \`src/lib/guides.ts\`,
 * produced by \`scripts/generate-guides.mjs\`. Edit the source file
 * only, regenerate this copy, and let the parity check
 * (\`npm run check-guides\`, run in CI) catch any drift.
 *
 * The prerender function (\`api/prerender.js\`) and the sitemap
 * (\`api/sitemap.js\`) import this copy because Vercel's api/
 * functions must not import TypeScript out of \`src/\`; the copy
 * keeps that boundary clean.
 */
`;

const body =
  `export const BOOK_GUIDES = ${JSON.stringify(BOOK_GUIDES, null, 2)};\n` +
  `export const CHARACTER_GUIDES = ${JSON.stringify(CHARACTER_GUIDES, null, 2)};\n` +
  `export const BOOK_ORDER = ${JSON.stringify(BOOK_ORDER)};\n` +
  `export const CHARACTER_ORDER = ${JSON.stringify(CHARACTER_ORDER)};\n` +
  `export const BOOKS_INDEX = ${JSON.stringify(BOOKS_INDEX, null, 2)};\n` +
  `export const CHARACTERS_INDEX = ${JSON.stringify(CHARACTERS_INDEX, null, 2)};\n` +
  `export const APP_PAGE = ${JSON.stringify(APP_PAGE, null, 2)};\n` +
  `export const GUIDES_HUB = ${JSON.stringify(GUIDES_HUB, null, 2)};\n` +
  `export const STORY_TO_GUIDE = ${JSON.stringify(STORY_TO_GUIDE, null, 2)};\n` +
  `export const TOPIC_GUIDES = ${JSON.stringify(TOPIC_GUIDES, null, 2)};\n` +
  `export const TOPIC_GUIDE_ORDER = ${JSON.stringify(TOPIC_GUIDE_ORDER)};\n` +
  `export const READING_PATHS = ${JSON.stringify(READING_PATHS, null, 2)};\n` +
  `export const READING_PATH_ORDER = ${JSON.stringify(READING_PATH_ORDER)};\n`;

writeFileSync(outPath, header + body);
console.log(
  `Wrote ${outPath} (${Object.keys(BOOK_GUIDES).length} books, ${Object.keys(CHARACTER_GUIDES).length} characters, ${Object.keys(TOPIC_GUIDES).length} topic guides, ${Object.keys(READING_PATHS).length} reading paths).`,
);
