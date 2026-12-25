/**
 * Dynamic OG image endpoint for public Keepsakes (/api/og-keepsake-image?slug=...).
 *
 * Revocation-safe: reads ONLY the restricted public projection `keepsakes_public`.
 * If the keepsake is private, restricted, deleted, or its source story is hidden,
 * this endpoint returns 404 with `Cache-Control: no-store`.
 *
 * For cover-backed keepsakes with a valid public cover_path, it proxies the public
 * `cover-thumbs` image directly (short 60s cache). For template-styled keepsakes
 * (or when no cover exists), it generates a valid 1200x630 PNG styled in that
 * template's exact palette gradient, double frame, and gold accent bar — zero
 * external dependencies (pure Node `node:zlib`).
 */

import { deflateSync } from "node:zlib";

const COVER_PATH_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\/[A-Za-z0-9._-]+$/i;

/** Template palettes (RGB start, end, border, accent) mirrored from src/lib/keepsake-card.ts. */
const TEMPLATE_PALETTES = {
  "classic-paper": { bg1: [249, 244, 232], bg2: [236, 224, 198], border: [194, 138, 66], accent: [148, 102, 42] },
  midnight: { bg1: [16, 24, 34], bg2: [29, 44, 60], border: [198, 158, 92], accent: [226, 190, 116] },
  "quiet-garden": { bg1: [232, 240, 233], bg2: [198, 217, 203], border: [66, 110, 86], accent: [40, 92, 75] },
  "old-letters": { bg1: [244, 234, 213], bg2: [222, 201, 165], border: [148, 106, 62], accent: [110, 74, 38] },
  "modern-ink": { bg1: [24, 26, 28], bg2: [44, 48, 52], border: [204, 174, 120], accent: [228, 196, 138] },
  neer: { bg1: [234, 242, 238], bg2: [196, 218, 208], border: [40, 92, 75], accent: [194, 138, 66] },
  "ink-wash": { bg1: [232, 236, 239], bg2: [188, 201, 210], border: [72, 92, 108], accent: [158, 116, 64] },
  "botanical-deep": { bg1: [16, 44, 36], bg2: [30, 74, 58], border: [198, 164, 98], accent: [226, 194, 124] },
  "maroon-atelier": { bg1: [64, 22, 30], bg2: [108, 38, 48], border: [212, 172, 106], accent: [238, 202, 136] },
  "starlit-night": { bg1: [14, 20, 44], bg2: [30, 40, 78], border: [198, 176, 120], accent: [234, 212, 146] },
};

const CRC_TABLE = new Uint32Array(256);
for (let n = 0; n < 256; n++) {
  let c = n;
  for (let k = 0; k < 8; k++) c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
  CRC_TABLE[n] = c >>> 0;
}

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const typeBuf = Buffer.from(type, "ascii");
  const crcBuf = Buffer.alloc(4);
  const combined = Buffer.concat([typeBuf, data]);
  crcBuf.writeUInt32BE(crc32(combined), 0);
  return Buffer.concat([len, combined, crcBuf]);
}

function renderTemplatePng(templateId) {
  const pal = Object.hasOwn(TEMPLATE_PALETTES, templateId)
    ? TEMPLATE_PALETTES[templateId]
    : TEMPLATE_PALETTES["classic-paper"];
  const width = 1200;
  const height = 630;
  const stride = 1 + width * 3;
  const raw = Buffer.alloc(stride * height);

  const outer = 34;
  const inner = 48;
  const barW = 140;
  const barH = 6;
  const barX0 = Math.floor((width - barW) / 2);
  const barX1 = barX0 + barW;
  const barY0 = Math.floor(height / 2) - 3;
  const barY1 = barY0 + barH;

  // Inner subtle card box
  const cardX0 = 140;
  const cardX1 = width - 140;
  const cardY0 = 96;
  const cardY1 = height - 96;

  for (let y = 0; y < height; y++) {
    const rowOff = y * stride;
    raw[rowOff] = 0; // filter type 0 (None)
    const ty = y / (height - 1);
    for (let x = 0; x < width; x++) {
      const tx = x / (width - 1);
      const t = 0.45 * tx + 0.55 * ty;
      let r = Math.round(pal.bg1[0] + (pal.bg2[0] - pal.bg1[0]) * t);
      let g = Math.round(pal.bg1[1] + (pal.bg2[1] - pal.bg1[1]) * t);
      let b = Math.round(pal.bg1[2] + (pal.bg2[2] - pal.bg1[2]) * t);

      const onOuter =
        (x >= outer && x < width - outer && (y === outer || y === outer + 1 || y === height - outer - 1 || y === height - outer - 2)) ||
        (y >= outer && y < height - outer && (x === outer || x === outer + 1 || x === width - outer - 1 || x === width - outer - 2));
      const onInner =
        (x >= inner && x < width - inner && (y === inner || y === height - inner - 1)) ||
        (y >= inner && y < height - inner && (x === inner || x === width - inner - 1));
      const onCardFrame =
        (x >= cardX0 && x <= cardX1 && (y === cardY0 || y === cardY1)) ||
        (y >= cardY0 && y <= cardY1 && (x === cardX0 || x === cardX1));
      const onAccentBar = x >= barX0 && x <= barX1 && y >= barY0 && y <= barY1;
      const onDiamond =
        Math.abs(x - width / 2) + Math.abs(y - (cardY0 + 36)) <= 10 ||
        Math.abs(x - width / 2) + Math.abs(y - (cardY1 - 36)) <= 10;

      if (onOuter || onInner) {
        r = pal.border[0];
        g = pal.border[1];
        b = pal.border[2];
      } else if (onAccentBar || onDiamond) {
        r = pal.accent[0];
        g = pal.accent[1];
        b = pal.accent[2];
      } else if (onCardFrame) {
        r = Math.round(r * 0.6 + pal.border[0] * 0.4);
        g = Math.round(g * 0.6 + pal.border[1] * 0.4);
        b = Math.round(b * 0.6 + pal.border[2] * 0.4);
      }

      const px = rowOff + 1 + x * 3;
      raw[px] = r;
      raw[px + 1] = g;
      raw[px + 2] = b;
    }
  }

  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 2; // RGB
  ihdr[10] = 0; // compression
  ihdr[11] = 0; // filter
  ihdr[12] = 0; // interlace

  const sig = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const idat = deflateSync(raw, { level: 6 });
  return Buffer.concat([sig, pngChunk("IHDR", ihdr), pngChunk("IDAT", idat), pngChunk("IEND", Buffer.alloc(0))]);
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

  // If this keepsake uses a cover background and the source story exposes a valid public cover_path, proxy its thumbnail.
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
          ? stories.find((s) => s?.author?.username?.toLowerCase() === String(k.source_author_username).toLowerCase())
          : null;
        const thumbUrl = coverThumbUrl(base, match?.cover_path);
        if (thumbUrl) {
          const imgRes = await fetch(thumbUrl, { signal: AbortSignal.timeout(3500) });
          const ct = String(imgRes.headers.get("content-type") || "").toLowerCase();
          if (imgRes.ok && /^image\/(jpeg|png|webp)/.test(ct)) {
            const buf = Buffer.from(await imgRes.arrayBuffer());
            res.setHeader("Content-Type", ct);
            res.setHeader("Cache-Control", "public, max-age=60, s-maxage=60");
            res.status(200).send(buf);
            return;
          }
        }
      }
    } catch {
      // Fall through cleanly to the styled template PNG below.
    }
  }

  const png = renderTemplatePng(String(k.template || "classic-paper"));
  res.setHeader("Content-Type", "image/png");
  res.setHeader("Cache-Control", "public, max-age=60, s-maxage=60");
  res.status(200).send(png);
}

export { TEMPLATE_PALETTES, renderTemplatePng };
