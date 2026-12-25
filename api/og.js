/**
 * V4-27c OG function (K7) — Keepsake Quote Card Preview.
 * Shared Keepsake links (/k/:slug) are SPA routes, so social and search
 * crawlers are rewritten here by vercel.json. Reads ONLY the restricted
 * public projection `keepsakes_public` — private, restricted, deleted,
 * or source-hidden keepsakes return 404 with no-store and generic meta
 * so zero quote/story/author/keeper information leaks.
 *
 * Env: reuses VITE_SUPABASE_URL / VITE_SUPABASE_ANON_KEY.
 */

function esc(s) {
  return String(s ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function cleanQuote(s, max) {
  const flat = String(s ?? "").replace(/\s+/g, " ").trim();
  if (!flat) return "";
  if (flat.length <= max) return flat;
  return flat.slice(0, max - 1).trimEnd() + "…";
}

export default async function handler(req, res) {
  const slug =
    req.query?.slug ||
    new URL(req.url || "/", "https://golponeer.com").searchParams.get("slug") ||
    "";
  const base = (process.env.VITE_SUPABASE_URL || process.env.SUPABASE_URL || "").replace(/\/$/, "");
  const key = process.env.VITE_SUPABASE_ANON_KEY || process.env.SUPABASE_ANON_KEY || "";

  let k = null;
  if (slug && base && key) {
    try {
      const r = await fetch(
        `${base}/rest/v1/rpc/keepsakes_public?slug=eq.${encodeURIComponent(slug)}`,
        {
          signal: AbortSignal.timeout(3500),
          headers: {
            apikey: key,
            Authorization: `Bearer ${key}`,
            Accept: "application/json",
          },
        }
      );
      if (r.ok) {
        const rows = await r.json();
        k = Array.isArray(rows) ? rows[0] ?? null : null;
      }
    } catch {
      k = null;
    }
  }

  const siteTitle = "GolpoNeer · গল্পনীড়";
  const siteDesc = "GolpoNeer — a nest for stories. Read and share Bangla and English stories.";
  const cover = "https://golponeer.com/og-cover.jpg";
  const canonical = `https://golponeer.com/k/${encodeURIComponent(slug)}`;

  res.setHeader("Content-Type", "text/html; charset=utf-8");

  if (!k) {
    res.setHeader("Cache-Control", "no-store");
    res.status(404).send(`<!doctype html>
<html lang="bn"><head><meta charset="utf-8">
<title>${esc(siteTitle)}</title>
<meta name="description" content="${esc(siteDesc)}">
<link rel="canonical" href="${esc(canonical)}">
<meta property="og:type" content="website">
<meta property="og:title" content="${esc(siteTitle)}">
<meta property="og:description" content="${esc(siteDesc)}">
<meta property="og:url" content="${esc(canonical)}">
<meta property="og:image" content="${esc(cover)}">
<meta property="og:site_name" content="GolpoNeer">
<meta name="twitter:card" content="summary_large_image">
<meta name="twitter:title" content="${esc(siteTitle)}">
<meta name="twitter:description" content="${esc(siteDesc)}">
<meta name="twitter:image" content="${esc(cover)}">
</head><body>
<p>This Keepsake is not public. <a href="https://golponeer.com/">Visit GolpoNeer</a></p>
</body></html>`);
    return;
  }

  const quoteOg = cleanQuote(k.excerpt, 110);
  const quoteTitle = cleanQuote(k.excerpt, 80);
  const ogTitle = quoteOg ? `“${quoteOg}”` : siteTitle;
  const pageTitle = quoteTitle ? `“${quoteTitle}” — GolpoNeer` : siteTitle;

  const storyTitle = String(k.source_title || "").trim();
  const author = String(k.source_original_author || k.source_author_name || "").trim();
  const keeper = String(k.keeper_name || "").trim();
  const descParts = [storyTitle, author, keeper ? `Kept by ${keeper}` : ""].filter(Boolean);
  const desc = descParts.length ? `${descParts.join(" · ")} | GolpoNeer` : siteDesc;

  const ogImage = `https://golponeer.com/api/og-keepsake-image?slug=${encodeURIComponent(slug)}&v=2`;
  const imageAlt = [quoteOg ? `“${quoteOg}”` : "", storyTitle, author].filter(Boolean).join(" — ") || siteTitle;

  // Short cache: a revoked keepsake must stop unfurling promptly.
  res.setHeader("Cache-Control", "public, max-age=60, s-maxage=60");
  res.status(200).send(`<!doctype html>
<html lang="bn"><head><meta charset="utf-8">
<title>${esc(pageTitle)}</title>
<meta name="description" content="${esc(desc)}">
<link rel="canonical" href="${esc(canonical)}">
<meta property="og:type" content="article">
<meta property="og:title" content="${esc(ogTitle)}">
<meta property="og:description" content="${esc(desc)}">
<meta property="og:url" content="${esc(canonical)}">
<meta property="og:image" content="${esc(ogImage)}">
<meta property="og:image:type" content="image/png">
<meta property="og:image:width" content="1200">
<meta property="og:image:height" content="630">
<meta property="og:image:alt" content="${esc(imageAlt)}">
<meta property="og:site_name" content="GolpoNeer">
<meta name="twitter:card" content="summary_large_image">
<meta name="twitter:title" content="${esc(ogTitle)}">
<meta name="twitter:description" content="${esc(desc)}">
<meta name="twitter:image" content="${esc(ogImage)}">
<meta name="twitter:image:alt" content="${esc(imageAlt)}">
</head><body>
<blockquote>${esc(quoteOg)}</blockquote>
<p>${esc(desc)}</p>
<p><a href="${esc(canonical)}">View this Keepsake on GolpoNeer</a></p>
</body></html>`);
}
