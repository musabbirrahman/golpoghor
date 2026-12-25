/**
 * Dynamic 1200x630 Keepsake Quote Card OG image endpoint (/api/og-keepsake-image?slug=...).
 *
 * Uses @napi-rs/canvas (Skia + HarfBuzz) with bundled static Bengali + Latin TTF
 * fonts so conjuncts, matras, and quotes shape cleanly on both Windows and Vercel Linux.
 *
 * Revocation-safe: reads ONLY `keepsakes_public`. If the keepsake is private,
 * restricted, deleted, or its source story is hidden, returns 404 with no-store.
 * NEVER returns the raw unrendered story cover.
 */

import { existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createCanvas, GlobalFonts, loadImage } from "@napi-rs/canvas";

const W = 1200;
const H = 630;
const COVER_PATH_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\/[A-Za-z0-9._-]+$/i;

/** Template palettes mirrored from src/lib/keepsake-card.ts. */
const TEMPLATE_PALETTES = {
  "classic-paper": {
    bg: "#f9f3e6",
    bgEnd: "#efe4cd",
    overlayTop: "rgba(249,243,230,0.86)",
    overlayBottom: "rgba(239,228,205,0.93)",
    frame: "rgba(176,127,46,0.34)",
    ink: "#262018",
    faint: "rgba(38,32,24,0.72)",
    accent: "#b07f2e",
    rule: "rgba(38,32,24,0.22)",
    isDark: false,
  },
  midnight: {
    bg: "#1f2926",
    bgEnd: "#121816",
    overlayTop: "rgba(18,24,22,0.76)",
    overlayBottom: "rgba(12,17,16,0.90)",
    frame: "rgba(217,164,65,0.38)",
    ink: "#f2ece0",
    faint: "rgba(242,236,224,0.74)",
    accent: "#d9a441",
    rule: "rgba(242,236,224,0.24)",
    isDark: true,
  },
  "quiet-garden": {
    bg: "#ecf2e8",
    bgEnd: "#dce6d6",
    overlayTop: "rgba(236,242,232,0.86)",
    overlayBottom: "rgba(220,230,214,0.93)",
    frame: "rgba(74,110,64,0.32)",
    ink: "#223022",
    faint: "rgba(34,48,34,0.72)",
    accent: "#527848",
    rule: "rgba(34,48,34,0.22)",
    isDark: false,
  },
  "old-letters": {
    bg: "#f2ead6",
    bgEnd: "#e3d4b6",
    overlayTop: "rgba(242,234,214,0.86)",
    overlayBottom: "rgba(227,212,182,0.94)",
    frame: "rgba(138,90,43,0.34)",
    ink: "#3c2e1d",
    faint: "rgba(60,46,29,0.72)",
    accent: "#8a5a2b",
    rule: "rgba(60,46,29,0.22)",
    isDark: false,
  },
  "modern-ink": {
    bg: "#faf9f7",
    bgEnd: "#eee8df",
    overlayTop: "rgba(250,249,247,0.88)",
    overlayBottom: "rgba(238,232,223,0.95)",
    frame: "rgba(138,44,44,0.28)",
    ink: "#1c1c1c",
    faint: "rgba(28,28,28,0.68)",
    accent: "#9e3b33",
    rule: "rgba(28,28,28,0.20)",
    isDark: false,
  },
  neer: {
    bg: "#264c40",
    bgEnd: "#17322a",
    overlayTop: "rgba(26,54,45,0.76)",
    overlayBottom: "rgba(15,34,28,0.90)",
    frame: "rgba(224,180,92,0.40)",
    ink: "#f4eee1",
    faint: "rgba(244,238,225,0.74)",
    accent: "#e0b45c",
    rule: "rgba(244,238,225,0.24)",
    isDark: true,
  },
  "ink-wash": {
    bg: "#f6f4ef",
    bgEnd: "#e4e6e5",
    overlayTop: "rgba(246,244,239,0.86)",
    overlayBottom: "rgba(228,230,229,0.93)",
    frame: "rgba(49,64,74,0.30)",
    ink: "#1f272c",
    faint: "rgba(31,39,44,0.70)",
    accent: "#476070",
    rule: "rgba(31,39,44,0.22)",
    isDark: false,
  },
  "botanical-deep": {
    bg: "#1f3d32",
    bgEnd: "#13261f",
    overlayTop: "rgba(24,48,39,0.78)",
    overlayBottom: "rgba(14,31,25,0.92)",
    frame: "rgba(198,169,108,0.38)",
    ink: "#f3efe4",
    faint: "rgba(243,239,228,0.74)",
    accent: "#c9aa6e",
    rule: "rgba(243,239,228,0.24)",
    isDark: true,
  },
  "maroon-atelier": {
    bg: "#4a2227",
    bgEnd: "#2c1317",
    overlayTop: "rgba(62,27,32,0.78)",
    overlayBottom: "rgba(36,15,19,0.92)",
    frame: "rgba(218,176,104,0.40)",
    ink: "#f6eee2",
    faint: "rgba(246,238,226,0.74)",
    accent: "#dab068",
    rule: "rgba(246,238,226,0.24)",
    isDark: true,
  },
  "starlit-night": {
    bg: "#1b2438",
    bgEnd: "#0f1523",
    overlayTop: "rgba(22,30,48,0.78)",
    overlayBottom: "rgba(12,18,30,0.92)",
    frame: "rgba(226,195,126,0.34)",
    ink: "#f2efe6",
    faint: "rgba(242,239,230,0.72)",
    accent: "#e2c37e",
    rule: "rgba(242,239,230,0.22)",
    isDark: true,
  },
};

const __dir = path.dirname(fileURLToPath(import.meta.url));
let fontsRegistered = false;

function resolveFontFile(filename) {
  const candidates = [
    path.join(__dir, "fonts", filename),
    path.join(process.cwd(), "api", "fonts", filename),
  ];
  return candidates.find((p) => existsSync(p)) || null;
}

function ensureFonts() {
  if (fontsRegistered) return;
  const specs = [
    ["NotoSerifBengali-Regular.ttf", "NotoSerifBengali"],
    ["NotoSerifBengali-Bold.ttf", "NotoSerifBengali"],
    ["NotoSansBengali-Regular.ttf", "NotoSansBengali"],
    ["NotoSansBengali-SemiBold.ttf", "NotoSansBengali"],
    // Distinct family aliases guarantee exact weight selection across Skia builds.
    ["NotoSerifBengali-Bold.ttf", "NotoSerifBengaliBold"],
    ["NotoSansBengali-SemiBold.ttf", "NotoSansBengaliSemiBold"],
  ];
  for (const [file, family] of specs) {
    const p = resolveFontFile(file);
    if (p) GlobalFonts.registerFromPath(p, family);
  }
  fontsRegistered = true;
}

function drawProceduralArt(ctx, template) {
  if (template === "ink-wash") {
    ctx.save();
    const w1 = ctx.createRadialGradient(990, 130, 20, 990, 130, 320);
    w1.addColorStop(0, "rgba(56,76,90,0.16)");
    w1.addColorStop(1, "rgba(76,94,106,0)");
    ctx.fillStyle = w1;
    ctx.fillRect(0, 0, W, H);
    const w2 = ctx.createRadialGradient(180, 460, 20, 180, 460, 340);
    w2.addColorStop(0, "rgba(44,58,68,0.14)");
    w2.addColorStop(1, "rgba(68,82,92,0)");
    ctx.fillStyle = w2;
    ctx.fillRect(0, 0, W, H);
    ctx.restore();
  } else if (template === "botanical-deep") {
    ctx.save();
    const glow = ctx.createRadialGradient(W / 2, H / 2 - 40, 30, W / 2, H / 2 - 40, 520);
    glow.addColorStop(0, "rgba(74,122,96,0.24)");
    glow.addColorStop(1, "rgba(19,38,31,0)");
    ctx.fillStyle = glow;
    ctx.fillRect(0, 0, W, H);
    ctx.strokeStyle = "rgba(201,170,110,0.28)";
    ctx.fillStyle = "rgba(201,170,110,0.11)";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(1160, 36);
    ctx.quadraticCurveTo(1060, 120, 975, 205);
    ctx.stroke();
    const leaf = (cx, cy, rx, ry, ang) => {
      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate(ang);
      ctx.beginPath();
      ctx.ellipse(0, 0, rx, ry, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    };
    leaf(1090, 94, 28, 10, -0.5);
    leaf(1040, 126, 25, 9, -1.1);
    leaf(1018, 174, 24, 9, -0.35);
    ctx.restore();
  } else if (template === "maroon-atelier") {
    ctx.save();
    const glow = ctx.createRadialGradient(W / 2, 260, 20, W / 2, 260, 540);
    glow.addColorStop(0, "rgba(148,72,78,0.26)");
    glow.addColorStop(1, "rgba(44,19,23,0)");
    ctx.fillStyle = glow;
    ctx.fillRect(0, 0, W, H);
    ctx.strokeStyle = "rgba(218,176,104,0.32)";
    ctx.lineWidth = 1.6;
    const diamond = (x, y, r) => {
      ctx.beginPath();
      ctx.moveTo(x, y - r);
      ctx.lineTo(x + r, y);
      ctx.lineTo(x, y + r);
      ctx.lineTo(x - r, y);
      ctx.closePath();
      ctx.stroke();
    };
    diamond(1110, 82, 20);
    diamond(1110, 82, 9);
    diamond(90, 82, 16);
    diamond(W / 2, 56, 7);
    ctx.restore();
  } else if (template === "starlit-night") {
    ctx.save();
    const n1 = ctx.createRadialGradient(960, 120, 20, 960, 120, 380);
    n1.addColorStop(0, "rgba(74,98,148,0.32)");
    n1.addColorStop(1, "rgba(15,21,35,0)");
    ctx.fillStyle = n1;
    ctx.fillRect(0, 0, W, H);
    const stars = [
      [140, 84, 2.0, 0.72], [290, 68, 1.4, 0.48], [460, 96, 1.6, 0.52],
      [740, 74, 1.8, 0.60], [920, 92, 2.4, 0.80], [1070, 130, 1.6, 0.58],
      [110, 240, 1.5, 0.42], [1120, 290, 1.7, 0.46], [160, 410, 1.5, 0.40],
      [1040, 420, 2.0, 0.60],
    ];
    for (const [x, y, r, a] of stars) {
      ctx.fillStyle = `rgba(244,234,202,${a})`;
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }
}

function truncateLine(ctx, text, maxWidth) {
  const clean = String(text || "").replace(/\s+/g, " ").trim();
  if (!clean) return "";
  if (ctx.measureText(clean).width <= maxWidth) return clean;
  let out = clean;
  while (out.length > 1 && ctx.measureText(out + "…").width > maxWidth) {
    out = out.slice(0, -1).trimEnd();
  }
  return out + "…";
}

function wrapQuoteLines(ctx, text, maxWidth, maxLines) {
  const paragraphs = String(text || "")
    .replace(/\r\n/g, "\n")
    .split("\n")
    .map((p) => p.replace(/\s+/g, " ").trim())
    .filter((p) => p.length > 0);
  const lines = [];
  let truncated = false;

  outer: for (let pIdx = 0; pIdx < paragraphs.length; pIdx++) {
    const words = paragraphs[pIdx].split(" ");
    let current = "";
    for (let wIdx = 0; wIdx < words.length; wIdx++) {
      const word = words[wIdx];
      const candidate = current ? `${current} ${word}` : word;
      if (ctx.measureText(candidate).width <= maxWidth) {
        current = candidate;
      } else if (current) {
        lines.push(current);
        current = word;
        if (lines.length === maxLines) {
          truncated = true;
          break outer;
        }
      } else {
        // Single very long token: break by characters.
        let chunk = "";
        for (const ch of word) {
          if (ctx.measureText(chunk + ch).width <= maxWidth) chunk += ch;
          else {
            lines.push(chunk);
            chunk = ch;
            if (lines.length === maxLines) {
              truncated = true;
              break outer;
            }
          }
        }
        current = chunk;
      }
    }
    if (current) {
      lines.push(current);
      if (lines.length === maxLines) {
        if (pIdx < paragraphs.length - 1) truncated = true;
        break;
      }
    }
  }

  if (truncated && lines.length > 0) {
    lines[lines.length - 1] = truncateLine(ctx, lines[lines.length - 1] + "…", maxWidth);
  }
  return lines;
}

function pickQuoteStyle(len) {
  if (len <= 70) return { fontSize: 48, lineHeight: 1.50, maxLines: 4 };
  if (len <= 150) return { fontSize: 38, lineHeight: 1.52, maxLines: 5 };
  if (len <= 260) return { fontSize: 32, lineHeight: 1.50, maxLines: 6 };
  return { fontSize: 27, lineHeight: 1.48, maxLines: 7 };
}

/**
 * Render a complete 1200x630 keepsake quote card PNG.
 * Uses blurred cover background with tonal veil when coverBuffer is provided,
 * otherwise uses the keepsake's exact template gradient + procedural art.
 */
async function renderKeepsakeOgPng(keepsake, coverBuffer = null) {
  ensureFonts();
  const templateId = String(keepsake?.template || "classic-paper");
  const pal = Object.hasOwn(TEMPLATE_PALETTES, templateId)
    ? TEMPLATE_PALETTES[templateId]
    : TEMPLATE_PALETTES["classic-paper"];

  const canvas = createCanvas(W, H);
  const ctx = canvas.getContext("2d");

  // 1. Background
  let drewCover = false;
  if (keepsake?.bg_style !== "template" && coverBuffer && coverBuffer.length > 0) {
    try {
      const img = await loadImage(coverBuffer);
      const scale = Math.max(W / img.width, H / img.height) * 1.08;
      const dw = img.width * scale;
      const dh = img.height * scale;
      const dx = (W - dw) / 2;
      const dy = (H - dh) / 2;
      ctx.save();
      ctx.filter = "blur(16px)";
      ctx.drawImage(img, dx, dy, dw, dh);
      ctx.restore();
      ctx.filter = "none";

      const veil = ctx.createLinearGradient(0, 0, 0, H);
      veil.addColorStop(0, pal.overlayTop);
      veil.addColorStop(1, pal.overlayBottom);
      ctx.fillStyle = veil;
      ctx.fillRect(0, 0, W, H);
      drewCover = true;
    } catch {
      drewCover = false;
    }
  }

  if (!drewCover) {
    const grad = ctx.createLinearGradient(0, 0, W, H);
    grad.addColorStop(0, pal.bg);
    grad.addColorStop(1, pal.bgEnd);
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, W, H);
    drawProceduralArt(ctx, templateId);
  }

  // 2. Double ornamental frame
  ctx.strokeStyle = pal.frame;
  ctx.lineWidth = 2;
  ctx.strokeRect(28, 28, W - 56, H - 56);
  ctx.lineWidth = 1;
  ctx.strokeRect(40, 40, W - 80, H - 80);

  // 3. Decorative opening quote mark
  ctx.save();
  ctx.fillStyle = pal.accent;
  ctx.globalAlpha = 0.65;
  ctx.font = '104px "NotoSerifBengaliBold", "NotoSerifBengali", Georgia, serif';
  ctx.textAlign = "left";
  ctx.textBaseline = "top";
  ctx.fillText("“", 72, 46);
  ctx.restore();

  // 4. Hero quote text (vertically centered between y=112 and y=456)
  const excerpt = String(keepsake?.excerpt || "").trim();
  const qStyle = pickQuoteStyle(excerpt.length);
  const maxQuoteWidth = 980;
  ctx.fillStyle = pal.ink;
  ctx.font = `${qStyle.fontSize}px "NotoSerifBengali", Georgia, serif`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";

  const lines = wrapQuoteLines(ctx, excerpt, maxQuoteWidth, qStyle.maxLines);
  const lineH = Math.round(qStyle.fontSize * qStyle.lineHeight);
  const blockH = lines.length * lineH;
  const zoneTop = 104;
  const zoneBottom = 462;
  const startY = Math.round((zoneTop + zoneBottom - blockH) / 2 + lineH / 2);
  for (let i = 0; i < lines.length; i++) {
    ctx.fillText(lines[i], W / 2, startY + i * lineH);
  }

  // 5. Pinned footer divider
  const ruleY = 486;
  ctx.strokeStyle = pal.rule;
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(76, ruleY);
  ctx.lineTo(W - 76, ruleY);
  ctx.stroke();

  // 6. Left footer attribution: Story title + Author · Kept by <keeper>
  const storyTitle = String(keepsake?.source_title || "").trim();
  const author = String(
    keepsake?.source_original_author || keepsake?.source_author_name || ""
  ).trim();
  const keeper = String(keepsake?.keeper_name || "").trim();
  const metaParts = [author, keeper ? `Kept by ${keeper}` : ""].filter(Boolean);
  const metaLine = metaParts.join(" · ");

  ctx.textAlign = "left";
  ctx.textBaseline = "top";
  if (storyTitle) {
    ctx.fillStyle = pal.ink;
    ctx.font = '26px "NotoSansBengaliSemiBold", "NotoSansBengali", sans-serif';
    ctx.fillText(truncateLine(ctx, storyTitle, 740), 76, 510);
  }
  if (metaLine) {
    ctx.fillStyle = pal.faint;
    ctx.font = '20px "NotoSansBengali", sans-serif';
    ctx.fillText(truncateLine(ctx, metaLine, 740), 76, storyTitle ? 548 : 526);
  }

  // 7. Right footer brand mark
  ctx.textAlign = "right";
  ctx.textBaseline = "top";
  ctx.fillStyle = pal.accent;
  ctx.font = '22px "NotoSansBengaliSemiBold", "NotoSansBengali", sans-serif';
  ctx.fillText("গল্পনীড় · GolpoNeer", W - 76, 512);
  ctx.fillStyle = pal.faint;
  ctx.font = '16px "NotoSansBengali", sans-serif';
  ctx.fillText("golponeer.com", W - 76, 548);

  return canvas.encode("png");
}

function coverThumbUrl(base, cp) {
  if (!cp || !COVER_PATH_RE.test(cp)) return null;
  const [uid, file] = cp.split("/");
  return `${base}/storage/v1/object/public/cover-thumbs/${encodeURIComponent(uid)}/thumb-${encodeURIComponent(file)}`;
}

export default async function handler(req, res) {
  const slug = String(
    req.query?.slug ??
      new URL(req.url || "/", "https://golponeer.com").searchParams.get("slug") ??
      ""
  ).trim();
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

  if (!k) {
    res.setHeader("Cache-Control", "no-store");
    res.setHeader("Content-Type", "text/plain; charset=utf-8");
    res.status(404).send("Keepsake not found");
    return;
  }

  // Optional blurred cover backdrop (never sent raw — always rendered underneath the quote).
  let coverBuffer = null;
  if (k.bg_style !== "template" && k.source_author_username && k.source_slug && base && key) {
    try {
      const storyRes = await fetch(
        `${base}/rest/v1/stories?slug=eq.${encodeURIComponent(k.source_slug)}&status=in.(ongoing,complete)&select=cover_path,author:profiles!stories_author_id_fkey(username)&limit=5`,
        {
          signal: AbortSignal.timeout(3000),
          headers: { apikey: key, Authorization: `Bearer ${key}`, Accept: "application/json" },
        }
      );
      if (storyRes.ok) {
        const stories = await storyRes.json();
        const match = Array.isArray(stories)
          ? stories.find(
              (s) =>
                s?.author?.username?.toLowerCase() ===
                String(k.source_author_username).toLowerCase()
            )
          : null;
        const thumbUrl = coverThumbUrl(base, match?.cover_path);
        if (thumbUrl) {
          const imgRes = await fetch(thumbUrl, { signal: AbortSignal.timeout(3500) });
          const ct = String(imgRes.headers.get("content-type") || "").toLowerCase();
          if (imgRes.ok && /^image\/(jpeg|png|webp)/.test(ct)) {
            coverBuffer = Buffer.from(await imgRes.arrayBuffer());
          }
        }
      }
    } catch {
      coverBuffer = null;
    }
  }

  const png = await renderKeepsakeOgPng(k, coverBuffer);
  res.setHeader("Content-Type", "image/png");
  res.setHeader("Cache-Control", "public, max-age=60, s-maxage=60");
  res.status(200).send(png);
}

export { TEMPLATE_PALETTES, renderKeepsakeOgPng };
