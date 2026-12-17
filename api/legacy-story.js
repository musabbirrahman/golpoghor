/**
 * Legacy single-segment story URLs: /stories/<slug>.
 *
 * The domain's previous owner used this shape; current story URLs are
 * /stories/<username>/<slug>. Inherited /stories/<slug> URLs still rank
 * in Google (Search Console 2026-12-17: 10 in the top-15 pages alone,
 * 17 clicks / 8,131 impressions in 28 days) but had no route, so they
 * fell through to the SPA catch-all and served the generic homepage
 * shell with HTTP 200 (soft-404/duplicate).
 *
 * This handler (rewritten from /stories/:slug for ALL user-agents, so
 * humans redirect too) looks the slug up among public stories:
 * - exact slug match, or an exact title match when the inherited slug
 *   is the story's Bangla title but the canonical slug differs
 *   (e.g. /stories/শাস্তি -> /stories/golponeer/shasti,
 *   /stories/হৈমন্তী -> /stories/golponeer/haimanti) — title match only
 *   when exactly one public story carries that title;
 * - 301 to the canonical /stories/<username>/<slug>;
 * - no match -> honest 404 (SPA shell body so humans see the app's
 *   not-found page; status stays 404 for crawlers). No guessed
 *   targets: inherited slugs with no current story (আহবান, বলাই,
 *   the-village) 404 until/unless those stories are published, at
 *   which point the lookup finds them automatically.
 *
 * Public gate matches api/og-page.js listStories: status
 * ongoing/complete AND >= 1 published chapter (chapters!inner join),
 * so drafts never leak and never redirect. Only public fields are
 * fetched (slug, title, author username).
 *
 * Env: reuses VITE_SUPABASE_URL / VITE_SUPABASE_ANON_KEY.
 */

import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

let shellCache = null;
let shellTried = false;
function readShell() {
  if (shellTried) return shellCache;
  shellTried = true;
  const candidates = [
    path.join(process.cwd(), "dist", "index.html"),
    path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "dist", "index.html"),
  ];
  for (const candidate of candidates) {
    try {
      shellCache = readFileSync(candidate, "utf8");
      return shellCache;
    } catch {
      // Try the next candidate.
    }
  }
  return null;
}

function stripBakeTags(shell) {
  return shell
    .replace(/<link rel="preload"[^>]*>/g, "")
    .replace(/<script>window\.__BAKED_FEATURED__=[\s\S]*?<\/script>/g, "");
}

export default async function handler(req, res) {
  const params =
    req.query ?? Object.fromEntries(new URL(req.url, "https://golponeer.com").searchParams);
  const slug = String(params.slug ?? "").trim();
  const base = process.env.VITE_SUPABASE_URL || process.env.SUPABASE_URL || "";
  const key = process.env.VITE_SUPABASE_ANON_KEY || process.env.SUPABASE_ANON_KEY || "";

  let lookupFailed = !base || !key;
  async function get(pathname) {
    if (!base || !key) return null;
    try {
      const r = await fetch(`${base}/rest/v1/${pathname}`, {
        signal: AbortSignal.timeout(3500),
        headers: { apikey: key, Authorization: `Bearer ${key}`, Accept: "application/json" },
      });
      if (!r.ok) { lookupFailed = true; return null; }
      const rows = await r.json();
      return Array.isArray(rows) ? rows : null;
    } catch {
      lookupFailed = true;
      return null;
    }
  }

  const SELECT =
    "select=slug,title,author:profiles!stories_author_id_fkey(username),chapters!inner(id)&chapters.status=eq.published&chapters.limit=1&status=in.(ongoing,complete)";
  let match = null;
  if (slug) {
    const bySlug = await get(`stories?slug=eq.${encodeURIComponent(slug)}&${SELECT}&limit=2`);
    if (bySlug?.length === 1) match = bySlug[0];
    if (!match && bySlug?.length === 0) {
      // Inherited slug may be the Bangla title while the canonical slug
      // is romanized. Only an unambiguous single title match redirects.
      const byTitle = await get(`stories?title=eq.${encodeURIComponent(slug)}&${SELECT}&limit=2`);
      if (byTitle?.length === 1) match = byTitle[0];
    }
  }

  const username = match?.author?.username;
  if (match && username && match.slug) {
    res.setHeader("Cache-Control", "public, max-age=3600, s-maxage=86400");
    res.redirect(
      301,
      `https://golponeer.com/stories/${encodeURIComponent(username)}/${encodeURIComponent(match.slug)}`
    );
    return;
  }

  // No public story for this slug (or lookup unavailable): honest 404.
  // Short cache so a story published later starts redirecting quickly;
  // no-store when the lookup itself failed, so a transient Supabase
  // error never caches a 404 for a real story.
  res.setHeader("Cache-Control", lookupFailed ? "no-store" : "public, max-age=300, s-maxage=300");
  res.setHeader("Content-Type", "text/html; charset=utf-8");
  const shell = readShell();
  res
    .status(404)
    .send(
      shell
        ? stripBakeTags(shell)
        : '<!doctype html><html lang="bn"><head><meta charset="utf-8"><title>Page not found | GolpoNeer</title></head><body><p>Page not found. <a href="https://golponeer.com/">GolpoNeer</a></p></body></html>'
    );
}
