/**
 * Keepsakes unified 4:5 renderer & shared display tokens (Pack C1).
 *
 * Rules:
 * - Fixed 4:5 portrait ratio everywhere (1080x1350 export, CSS aspect-[4/5] DOM cards).
 * - Font size scales in shared tiers by quote length (few words = large display
 *   serif; near-1,000-char passages = smallest tier); the card NEVER grows or shrinks.
 * - Credits live in a pinned bottom zone behind a full-width hairline divider,
 *   with a quiet corner brand mark; they never shift with quote length.
 * - When a story cover exists, draw it softly blurred behind the template's
 *   translucent tonal veil; otherwise render a subtle linear gradient.
 * - Never draw on canvas before the used fonts are loaded.
 */
import type { KeepsakeBgStyle, KeepsakeTemplate } from "./types";
import { KEEPSAKE_EXCERPT_MAX } from "./data-provider";

export const CARD_W = 1080;
export const CARD_H = 1350;
/** Pinned footer height in canvas pixels (matches DOM h-[22%]). */
export const FOOTER_H = 296;
export const FOOTER_TOP_Y = CARD_H - FOOTER_H;

const SERIF = '"Literata", "Noto Serif Bengali", Georgia, serif';
const SANS = '"Inter", "Noto Sans Bengali", system-ui, sans-serif';

export interface Palette {
  bg: string;
  bgEnd: string;
  overlayTop: string;
  overlayBottom: string;
  frame: string;
  ink: string;
  faint: string;
  accent: string;
  rule: string;
  isDark: boolean;
}

export const CARD_TEMPLATES: Record<KeepsakeTemplate, Palette> = {
  "classic-paper": {
    bg: "#f9f3e6",
    bgEnd: "#efe4cd",
    overlayTop: "rgba(249,243,230,0.86)",
    overlayBottom: "rgba(239,228,205,0.93)",
    frame: "rgba(176,127,46,0.28)",
    ink: "#262018",
    faint: "rgba(38,32,24,0.66)",
    accent: "#b07f2e",
    rule: "rgba(38,32,24,0.20)",
    isDark: false,
  },
  midnight: {
    bg: "#1f2926",
    bgEnd: "#121816",
    overlayTop: "rgba(18,24,22,0.72)",
    overlayBottom: "rgba(12,17,16,0.88)",
    frame: "rgba(217,164,65,0.32)",
    ink: "#f2ece0",
    faint: "rgba(242,236,224,0.68)",
    accent: "#d9a441",
    rule: "rgba(242,236,224,0.22)",
    isDark: true,
  },
  "quiet-garden": {
    bg: "#ecf2e8",
    bgEnd: "#dce6d6",
    overlayTop: "rgba(236,242,232,0.85)",
    overlayBottom: "rgba(220,230,214,0.93)",
    frame: "rgba(74,110,64,0.26)",
    ink: "#223022",
    faint: "rgba(34,48,34,0.66)",
    accent: "#527848",
    rule: "rgba(34,48,34,0.20)",
    isDark: false,
  },
  "old-letters": {
    bg: "#f2ead6",
    bgEnd: "#e3d4b6",
    overlayTop: "rgba(242,234,214,0.86)",
    overlayBottom: "rgba(227,212,182,0.94)",
    frame: "rgba(138,90,43,0.28)",
    ink: "#3c2e1d",
    faint: "rgba(60,46,29,0.68)",
    accent: "#8a5a2b",
    rule: "rgba(60,46,29,0.22)",
    isDark: false,
  },
  "modern-ink": {
    bg: "#faf9f7",
    bgEnd: "#eee8df",
    overlayTop: "rgba(250,249,247,0.87)",
    overlayBottom: "rgba(238,232,223,0.94)",
    frame: "rgba(138,44,44,0.22)",
    ink: "#1c1c1c",
    faint: "rgba(28,28,28,0.64)",
    accent: "#9e3b33",
    rule: "rgba(28,28,28,0.18)",
    isDark: false,
  },
  neer: {
    bg: "#264c40",
    bgEnd: "#17322a",
    overlayTop: "rgba(26,54,45,0.72)",
    overlayBottom: "rgba(15,34,28,0.89)",
    frame: "rgba(224,180,92,0.34)",
    ink: "#f4eee1",
    faint: "rgba(244,238,225,0.68)",
    accent: "#e0b45c",
    rule: "rgba(244,238,225,0.22)",
    isDark: true,
  },
  // Pack C2 procedural art templates (no external images/CORS).
  "ink-wash": {
    bg: "#f6f4ef",
    bgEnd: "#e4e6e5",
    overlayTop: "rgba(246,244,239,0.86)",
    overlayBottom: "rgba(228,230,229,0.93)",
    frame: "rgba(49,64,74,0.24)",
    ink: "#1f272c",
    faint: "rgba(31,39,44,0.66)",
    accent: "#476070",
    rule: "rgba(31,39,44,0.20)",
    isDark: false,
  },
  "botanical-deep": {
    bg: "#1f3d32",
    bgEnd: "#13261f",
    overlayTop: "rgba(24,48,39,0.74)",
    overlayBottom: "rgba(14,31,25,0.90)",
    frame: "rgba(198,169,108,0.34)",
    ink: "#f3efe4",
    faint: "rgba(243,239,228,0.68)",
    accent: "#c9aa6e",
    rule: "rgba(243,239,228,0.22)",
    isDark: true,
  },
  "maroon-atelier": {
    bg: "#4a2227",
    bgEnd: "#2c1317",
    overlayTop: "rgba(62,27,32,0.75)",
    overlayBottom: "rgba(36,15,19,0.90)",
    frame: "rgba(218,176,104,0.36)",
    ink: "#f6eee2",
    faint: "rgba(246,238,226,0.68)",
    accent: "#dab068",
    rule: "rgba(246,238,226,0.22)",
    isDark: true,
  },
  "starlit-night": {
    bg: "#1b2438",
    bgEnd: "#0f1523",
    overlayTop: "rgba(22,30,48,0.74)",
    overlayBottom: "rgba(12,18,30,0.90)",
    frame: "rgba(226,195,126,0.30)",
    ink: "#f2efe6",
    faint: "rgba(242,239,230,0.66)",
    accent: "#e2c37e",
    rule: "rgba(242,239,230,0.20)",
    isDark: true,
  },
};

export const TEMPLATE_I18N: Record<KeepsakeTemplate, string> = {
  "classic-paper": "templateClassicPaper",
  midnight: "templateMidnight",
  "quiet-garden": "templateQuietGarden",
  "old-letters": "templateOldLetters",
  "modern-ink": "templateModernInk",
  neer: "templateNeer",
  "ink-wash": "templateInkWash",
  "botanical-deep": "templateBotanicalDeep",
  "maroon-atelier": "templateMaroonAtelier",
  "starlit-night": "templateStarlitNight",
};

export function keepsakeTemplateLabelKey(template: string): string {
  return Object.hasOwn(TEMPLATE_I18N, template)
    ? TEMPLATE_I18N[template as KeepsakeTemplate]
    : TEMPLATE_I18N["classic-paper"];
}

/** Deterministic star coordinates in 1080×1350 card space (shared DOM SVG + Canvas). */
export const STARLIT_STARS: readonly { x: number; y: number; r: number; a: number }[] = [
  { x: 142, y: 120, r: 2.2, a: 0.72 },
  { x: 248, y: 86, r: 1.4, a: 0.45 },
  { x: 376, y: 148, r: 1.8, a: 0.52 },
  { x: 520, y: 92, r: 1.6, a: 0.40 },
  { x: 644, y: 164, r: 2.0, a: 0.65 },
  { x: 788, y: 108, r: 2.6, a: 0.80 },
  { x: 912, y: 174, r: 1.5, a: 0.48 },
  { x: 964, y: 112, r: 2.0, a: 0.62 },
  { x: 118, y: 290, r: 1.5, a: 0.36 },
  { x: 958, y: 312, r: 1.8, a: 0.44 },
  { x: 86, y: 468, r: 1.6, a: 0.30 },
  { x: 992, y: 510, r: 1.4, a: 0.34 },
  { x: 126, y: 740, r: 1.5, a: 0.32 },
  { x: 962, y: 792, r: 1.9, a: 0.42 },
  { x: 168, y: 938, r: 1.6, a: 0.38 },
  { x: 882, y: 948, r: 2.2, a: 0.58 },
  { x: 320, y: 970, r: 1.3, a: 0.30 },
  { x: 734, y: 976, r: 1.4, a: 0.34 },
];

export const STARLIT_SPARKLES: readonly { x: number; y: number; s: number; a: number }[] = [
  { x: 864, y: 184, s: 18, a: 0.72 },
  { x: 938, y: 264, s: 10, a: 0.52 },
  { x: 164, y: 896, s: 12, a: 0.48 },
];

/** Draw procedural template art on 1080×1350 canvas (zero external assets). */
export function drawTemplateArt(ctx: CanvasRenderingContext2D, template: string): void {
  if (template === "ink-wash") {
    ctx.save();
    const w1 = ctx.createRadialGradient(860, 210, 20, 860, 210, 420);
    w1.addColorStop(0, "rgba(56,76,90,0.16)");
    w1.addColorStop(0.55, "rgba(76,94,106,0.08)");
    w1.addColorStop(1, "rgba(76,94,106,0)");
    ctx.fillStyle = w1;
    ctx.fillRect(0, 0, CARD_W, CARD_H);

    const w2 = ctx.createRadialGradient(180, 920, 30, 180, 920, 440);
    w2.addColorStop(0, "rgba(44,58,68,0.15)");
    w2.addColorStop(0.6, "rgba(68,82,92,0.07)");
    w2.addColorStop(1, "rgba(68,82,92,0)");
    ctx.fillStyle = w2;
    ctx.fillRect(0, 0, CARD_W, CARD_H);

    ctx.strokeStyle = "rgba(49,64,74,0.13)";
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(920, 180, 230, Math.PI * 0.65, Math.PI * 1.15);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(140, 1020, 260, -Math.PI * 0.35, Math.PI * 0.08);
    ctx.stroke();
    ctx.restore();
    return;
  }

  if (template === "botanical-deep") {
    ctx.save();
    const glow = ctx.createRadialGradient(540, 520, 40, 540, 520, 620);
    glow.addColorStop(0, "rgba(74,122,96,0.22)");
    glow.addColorStop(1, "rgba(19,38,31,0)");
    ctx.fillStyle = glow;
    ctx.fillRect(0, 0, CARD_W, CARD_H);

    ctx.strokeStyle = "rgba(201,170,110,0.26)";
    ctx.fillStyle = "rgba(201,170,110,0.10)";
    ctx.lineWidth = 2.2;
    // Upper-right botanical stem + leaves
    ctx.beginPath();
    ctx.moveTo(1040, 40);
    ctx.quadraticCurveTo(910, 160, 815, 295);
    ctx.stroke();
    const drawLeaf = (cx: number, cy: number, rx: number, ry: number, angle: number) => {
      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate(angle);
      ctx.beginPath();
      ctx.ellipse(0, 0, rx, ry, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    };
    drawLeaf(948, 128, 38, 13, -0.55);
    drawLeaf(882, 162, 34, 12, -1.15);
    drawLeaf(874, 232, 36, 12, -0.35);
    drawLeaf(822, 260, 28, 10, -1.3);
    // Lower-left botanical stem + leaves
    ctx.beginPath();
    ctx.moveTo(40, 1040);
    ctx.quadraticCurveTo(150, 945, 240, 845);
    ctx.stroke();
    drawLeaf(110, 980, 34, 12, -0.45);
    drawLeaf(170, 942, 30, 11, -1.2);
    drawLeaf(198, 882, 28, 10, -0.3);
    ctx.restore();
    return;
  }

  if (template === "maroon-atelier") {
    ctx.save();
    const glow = ctx.createRadialGradient(540, 460, 20, 540, 460, 620);
    glow.addColorStop(0, "rgba(148,72,78,0.22)");
    glow.addColorStop(1, "rgba(44,19,23,0)");
    ctx.fillStyle = glow;
    ctx.fillRect(0, 0, CARD_W, CARD_H);

    ctx.strokeStyle = "rgba(218,176,104,0.28)";
    ctx.lineWidth = 1.8;
    const cornerDiamond = (x: number, y: number, r: number) => {
      ctx.beginPath();
      ctx.moveTo(x, y - r);
      ctx.lineTo(x + r, y);
      ctx.lineTo(x, y + r);
      ctx.lineTo(x - r, y);
      ctx.closePath();
      ctx.stroke();
    };
    // Subtle heritage diamond medallions in outer corners
    cornerDiamond(974, 106, 30);
    cornerDiamond(974, 106, 14);
    cornerDiamond(106, 980, 26);
    cornerDiamond(106, 980, 12);
    // Faint arch crown above quote zone
    ctx.strokeStyle = "rgba(218,176,104,0.18)";
    ctx.beginPath();
    ctx.moveTo(390, 96);
    ctx.lineTo(516, 96);
    ctx.moveTo(564, 96);
    ctx.lineTo(690, 96);
    ctx.stroke();
    cornerDiamond(540, 96, 9);
    ctx.restore();
    return;
  }

  if (template === "starlit-night") {
    ctx.save();
    const n1 = ctx.createRadialGradient(840, 200, 20, 840, 200, 460);
    n1.addColorStop(0, "rgba(74,98,148,0.30)");
    n1.addColorStop(1, "rgba(15,21,35,0)");
    ctx.fillStyle = n1;
    ctx.fillRect(0, 0, CARD_W, CARD_H);

    const n2 = ctx.createRadialGradient(200, 860, 20, 200, 860, 420);
    n2.addColorStop(0, "rgba(226,195,126,0.10)");
    n2.addColorStop(1, "rgba(15,21,35,0)");
    ctx.fillStyle = n2;
    ctx.fillRect(0, 0, CARD_W, CARD_H);

    for (const st of STARLIT_STARS) {
      ctx.fillStyle = `rgba(244,234,202,${st.a})`;
      ctx.beginPath();
      ctx.arc(st.x, st.y, st.r, 0, Math.PI * 2);
      ctx.fill();
    }
    for (const sp of STARLIT_SPARKLES) {
      ctx.fillStyle = `rgba(226,195,126,${sp.a})`;
      ctx.beginPath();
      ctx.moveTo(sp.x, sp.y - sp.s);
      ctx.lineTo(sp.x + sp.s * 0.24, sp.y - sp.s * 0.24);
      ctx.lineTo(sp.x + sp.s, sp.y);
      ctx.lineTo(sp.x + sp.s * 0.24, sp.y + sp.s * 0.24);
      ctx.lineTo(sp.x, sp.y + sp.s);
      ctx.lineTo(sp.x - sp.s * 0.24, sp.y + sp.s * 0.24);
      ctx.lineTo(sp.x - sp.s, sp.y);
      ctx.lineTo(sp.x - sp.s * 0.24, sp.y - sp.s * 0.24);
      ctx.closePath();
      ctx.fill();
    }
    ctx.restore();
  }
}

export function getKeepsakePalette(template: string): Palette {
  return Object.hasOwn(CARD_TEMPLATES, template)
    ? CARD_TEMPLATES[template as KeepsakeTemplate]
    : CARD_TEMPLATES["classic-paper"];
}

export interface KeepsakeFontTier {
  tier: 1 | 2 | 3 | 4 | 5;
  canvasPx: number;
  cqw: string;
  lineHeight: number;
  maxLines: number;
}

const FONT_TIERS: readonly KeepsakeFontTier[] = [
  { tier: 1, canvasPx: 54, cqw: "5.0cqw", lineHeight: 1.52, maxLines: 6 },
  { tier: 2, canvasPx: 44, cqw: "4.05cqw", lineHeight: 1.56, maxLines: 8 },
  { tier: 3, canvasPx: 36, cqw: "3.3cqw", lineHeight: 1.58, maxLines: 10 },
  { tier: 4, canvasPx: 30, cqw: "2.75cqw", lineHeight: 1.56, maxLines: 13 },
  { tier: 5, canvasPx: 24, cqw: "2.2cqw", lineHeight: 1.5, maxLines: 16 },
];

/**
 * Shared 5-tier font scaler used by both DOM `<KeepsakeCard />` and the
 * 1080×1350 canvas PNG export. Accounts for explicit line breaks (poems/stanzas)
 * and steps down one tier when an echo is rendered inside the card.
 */
export function keepsakeFontTier(excerpt: string, hasEcho = false): KeepsakeFontTier {
  const clean = excerpt.trim();
  const lines = clean ? clean.split(/\r\n|\r|\n/).length : 1;
  const effectiveLen = Math.max(clean.length, lines * 38);
  let idx =
    effectiveLen <= 65
      ? 0
      : effectiveLen <= 150
        ? 1
        : effectiveLen <= 290
          ? 2
          : effectiveLen <= 540
            ? 3
            : 4;
  if (hasEcho && idx < FONT_TIERS.length - 1) idx += 1;
  return FONT_TIERS[idx];
}

/** Preserve line breaks (poems, stanzas) and cap at K1, cutting at a
 * word/line boundary. Only spaces/tabs collapse within a line; blank
 * lines collapse to at most one (a stanza gap). */
export function normalizeExcerpt(raw: string): string {
  const lines = raw.split(/\r\n|\r|\n/).map((l) => l.replace(/[ \t]+/g, " ").trim());
  const out: string[] = [];
  let blanks = 0;
  for (const l of lines) {
    if (l === "") {
      blanks++;
      if (blanks <= 1) out.push("");
      continue;
    }
    blanks = 0;
    out.push(l);
  }
  while (out[0] === "") out.shift();
  while (out[out.length - 1] === "") out.pop();
  const text = out.join("\n");
  if (text.length <= KEEPSAKE_EXCERPT_MAX) return text;
  const cut = text.slice(0, KEEPSAKE_EXCERPT_MAX);
  const lastBreak = Math.max(cut.lastIndexOf("\n"), cut.lastIndexOf(" "));
  return (lastBreak > 0 ? cut.slice(0, lastBreak) : cut).trim();
}

export function wrapText(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string[] {
  const lines: string[] = [];
  const fits = (s: string) => ctx.measureText(s).width <= maxWidth;
  const pushLongWord = (word: string) => {
    let cur = "";
    for (const ch of word) {
      if (cur && !fits(cur + ch)) {
        lines.push(cur);
        cur = ch;
      } else cur += ch;
    }
    return cur;
  };
  for (const para of text.split("\n")) {
    if (para === "") {
      lines.push("");
      continue;
    }
    let line = "";
    for (const w of para.split(/\s+/).filter(Boolean)) {
      const trial = line ? line + " " + w : w;
      if (fits(trial)) {
        line = trial;
        continue;
      }
      if (line) lines.push(line);
      line = fits(w) ? w : pushLongWord(w);
    }
    if (line) lines.push(line);
  }
  return lines;
}

async function ensureFonts(text: string): Promise<void> {
  if (typeof document === "undefined" || !document.fonts?.load) return;
  const jobs: Promise<unknown>[] = [];
  for (const s of [54, 48, 44, 40, 36, 32, 30, 28, 26, 24, 22]) {
    jobs.push(document.fonts.load(`400 ${s}px "Noto Serif Bengali"`, text));
    jobs.push(document.fonts.load(`400 ${s}px "Literata"`, text));
  }
  jobs.push(document.fonts.load('400 96px "Literata"', "“"));
  jobs.push(document.fonts.load('italic 400 28px "Noto Serif Bengali"', text));
  jobs.push(document.fonts.load('italic 400 28px "Literata"', text));
  jobs.push(document.fonts.load('600 30px "Noto Serif Bengali"', text));
  jobs.push(document.fonts.load('600 30px "Literata"', text));
  jobs.push(document.fonts.load('500 22px "Noto Sans Bengali"', "গল্পনীড়"));
  jobs.push(document.fonts.load('500 22px "Inter"', "GolpoNeer"));
  await Promise.all(jobs);
  await document.fonts.ready;
}

function loadCoverImage(url?: string | null): Promise<HTMLImageElement | null> {
  if (!url || typeof Image === "undefined") return Promise.resolve(null);
  return new Promise((resolve) => {
    const img = new Image();
    if (/^https?:/i.test(url)) img.crossOrigin = "anonymous";
    const done = (val: HTMLImageElement | null) => {
      window.clearTimeout(timer);
      resolve(val);
    };
    const timer = window.setTimeout(() => done(null), 4000);
    img.onload = () => done(img.naturalWidth > 0 ? img : null);
    img.onerror = () => done(null);
    img.src = url;
  });
}

export interface CardRender {
  fontSize: number;
  lineCount: number;
  trimmed: boolean;
  excerpt: string;
  echoTrimmed?: boolean;
}

/** Height of one laid-out line. Blank lines (stanza gaps) take half a line. */
export function cardLineHeight(line: string, fontSize: number): number {
  return line === "" ? fontSize * 0.875 : fontSize * 1.75;
}

function layout(
  ctx: CanvasRenderingContext2D,
  text: string,
  textW: number,
  textAreaH: number,
  startPx: number
): { fontSize: number; lines: string[]; heights: number[]; fits: boolean } {
  let fontSize = startPx;
  let lines: string[] = [];
  let heights: number[] = [];
  for (; fontSize >= 22; fontSize -= 2) {
    ctx.font = `400 ${fontSize}px ${SERIF}`;
    lines = wrapText(ctx, text, textW);
    heights = lines.map((l) => cardLineHeight(l, fontSize));
    if (heights.reduce((a, b) => a + b, 0) <= textAreaH) break;
  }
  const totalH = heights.reduce((a, b) => a + b, 0);
  return { fontSize, lines, heights, fits: totalH <= textAreaH };
}

/** Truncate a single footer line with an ellipsis so it fits maxW without squashing. */
function fitLine(ctx: CanvasRenderingContext2D, text: string, maxW: number): string {
  if (maxW <= 0) return "…";
  if (ctx.measureText(text).width <= maxW) return text;
  const ell = " …";
  let lo = 0;
  let hi = text.length;
  while (lo < hi) {
    const mid = Math.ceil((lo + hi) / 2);
    if (ctx.measureText(text.slice(0, mid) + ell).width <= maxW) lo = mid;
    else hi = mid - 1;
  }
  return text.slice(0, lo) + ell;
}

/** Draw one fixed 4:5 card at export resolution (1080×1350). */
export async function renderKeepsakeCard(
  canvas: HTMLCanvasElement,
  input: {
    excerpt: string;
    title: string;
    author: string;
    template: KeepsakeTemplate;
    /** Optional blurred cover image behind the template veil. */
    coverUrl?: string | null;
    /** Background choice: "cover" (blurred cover when present) or "template" (pure art). */
    bgStyle?: KeepsakeBgStyle;
    /** Optional UI locale for corner brand mark wording. */
    locale?: "bn" | "en";
    /** Keeper credit (public cards only): drawn on a quiet bottom line inside footer. */
    keeper?: string | null;
    keeperLabel?: string;
    /** Optional echo (owner downloads only — never passed for public cards). */
    echo?: string | null;
  }
): Promise<CardRender> {
  canvas.width = CARD_W;
  canvas.height = CARD_H;
  const ctx = canvas.getContext("2d")!;
  const tpl = getKeepsakePalette(input.template);
  const echoText = input.echo?.trim() ? input.echo.trim() : null;
  const tier = keepsakeFontTier(input.excerpt, !!echoText);
  const brand = input.locale === "bn" ? "গল্পনীড়" : "GolpoNeer";

  const useCover = (input.bgStyle ?? "cover") === "cover" && !!input.coverUrl;
  const [_, coverImg] = await Promise.all([
    ensureFonts(input.excerpt + input.title + input.author + (echoText ?? "") + brand + "Echo · প্রতিধ্বনি"),
    useCover ? loadCoverImage(input.coverUrl) : Promise.resolve(null),
  ]);

  // Background: softly blurred cover + translucent template overlay, or gradient + procedural art.
  if (coverImg) {
    const iw = coverImg.naturalWidth;
    const ih = coverImg.naturalHeight;
    const overscan = 1.12;
    const scale = Math.max(CARD_W / iw, CARD_H / ih) * overscan;
    const dw = iw * scale;
    const dh = ih * scale;
    const dx = (CARD_W - dw) / 2;
    const dy = (CARD_H - dh) / 2;
    ctx.save();
    ctx.filter = "blur(20px)";
    ctx.drawImage(coverImg, dx, dy, dw, dh);
    ctx.restore();
    ctx.filter = "none";

    const veil = ctx.createLinearGradient(0, 0, 0, CARD_H);
    veil.addColorStop(0, tpl.overlayTop);
    veil.addColorStop(1, tpl.overlayBottom);
    ctx.fillStyle = veil;
    ctx.fillRect(0, 0, CARD_W, CARD_H);
  } else {
    const grad = ctx.createLinearGradient(0, 0, CARD_W, CARD_H);
    grad.addColorStop(0, tpl.bg);
    grad.addColorStop(1, tpl.bgEnd);
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, CARD_W, CARD_H);
    drawTemplateArt(ctx, input.template);
  }

  // Subtle inner hairline frame for refined literary card finish.
  const frameInset = 28;
  ctx.strokeStyle = tpl.frame;
  ctx.lineWidth = 2;
  if (typeof ctx.roundRect === "function") {
    ctx.beginPath();
    ctx.roundRect(frameInset, frameInset, CARD_W - frameInset * 2, CARD_H - frameInset * 2, 24);
    ctx.stroke();
  } else {
    ctx.strokeRect(frameInset, frameInset, CARD_W - frameInset * 2, CARD_H - frameInset * 2);
  }

  const padX = 92;
  const textW = CARD_W - padX * 2;
  const topY = 178;
  const bottomLimitY = FOOTER_TOP_Y - 46;
  const textAreaH = bottomLimitY - topY;

  // Calm decorative open-quote mark pinned top-left inside frame.
  ctx.fillStyle = tpl.accent;
  ctx.font = `400 108px ${SERIF}`;
  ctx.textAlign = "left";
  ctx.fillText("“", padX - 8, 152);

  // Reserve echo block inside the fixed quote zone when included.
  const echoAreaH = echoText ? 290 : 0;
  const passageAreaH = textAreaH - echoAreaH;

  let excerpt = input.excerpt;
  let trimmed = false;
  let lay = layout(ctx, excerpt, textW, passageAreaH, tier.canvasPx);
  while (!lay.fits && excerpt.length > 0) {
    const clean = excerpt.replace(/ …$/, "");
    const cutAt = Math.max(clean.lastIndexOf(" "), clean.lastIndexOf("\n"));
    if (cutAt <= 0) break;
    excerpt = clean.slice(0, cutAt) + " …";
    trimmed = true;
    lay = layout(ctx, excerpt, textW, passageAreaH, tier.canvasPx);
  }

  let echoLines: string[] = [];
  let echoHeights: number[] = [];
  let echoTrimmed = false;
  if (echoText) {
    ctx.font = `italic 400 28px ${SERIF}`;
    echoLines = wrapText(ctx, echoText, textW - 28);
    if (echoLines.length > 4) {
      echoLines = echoLines.slice(0, 4);
      echoTrimmed = true;
      let last = echoLines[3].replace(/ …$/, "");
      while (last.length > 0 && ctx.measureText(last + " …").width > textW - 28) last = last.slice(0, -1);
      echoLines[3] = last + " …";
    }
    echoHeights = echoLines.map((l) => (l === "" ? 20 : 42));
  }

  // Center quote (+ optional echo) vertically inside the fixed quote zone.
  const blockH = lay.heights.reduce((a, b) => a + b, 0);
  const echoH = echoHeights.reduce((a, b) => a + b, 0);
  const totalH = blockH + (echoText ? 68 + echoH : 0);
  let y = topY + lay.fontSize * 0.85 + Math.max(0, (textAreaH - totalH) / 2);

  ctx.fillStyle = tpl.ink;
  ctx.font = `400 ${lay.fontSize}px ${SERIF}`;
  ctx.textAlign = "left";
  for (let i = 0; i < lay.lines.length; i++) {
    ctx.fillText(lay.lines[i], padX, y);
    y += lay.heights[i];
  }

  if (echoText) {
    const echoStartY = y + 20;
    ctx.strokeStyle = tpl.accent;
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(padX, echoStartY);
    ctx.lineTo(padX, echoStartY + 42 + echoH - 10);
    ctx.stroke();

    ctx.fillStyle = tpl.accent;
    ctx.font = `600 22px ${SANS}`;
    ctx.fillText("Echo · প্রতিধ্বনি", padX + 24, echoStartY + 22);
    let ey = echoStartY + 62;
    ctx.fillStyle = tpl.faint;
    ctx.font = `italic 400 28px ${SERIF}`;
    for (let i = 0; i < echoLines.length; i++) {
      ctx.fillText(echoLines[i], padX + 24, ey);
      ey += echoHeights[i];
    }
  }

  // Pinned bottom credits zone (identical position on every single card).
  ctx.strokeStyle = tpl.rule;
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(padX, FOOTER_TOP_Y);
  ctx.lineTo(CARD_W - padX, FOOTER_TOP_Y);
  ctx.stroke();

  const titleY = FOOTER_TOP_Y + 74;
  const authorY = FOOTER_TOP_Y + 124;
  const keeperY = FOOTER_TOP_Y + 170;

  if (input.title) {
    ctx.fillStyle = tpl.ink;
    ctx.font = `600 32px ${SERIF}`;
    ctx.textAlign = "left";
    ctx.fillText(fitLine(ctx, input.title, textW), padX, titleY);
  }

  ctx.font = `500 22px ${SANS}`;
  const brandW = ctx.measureText(brand).width;

  ctx.fillStyle = tpl.faint;
  ctx.font = `400 26px ${SERIF}`;
  ctx.textAlign = "left";
  if (input.author) {
    ctx.fillText(fitLine(ctx, input.author, textW - brandW - 28), padX, input.title ? authorY : titleY + 10);
  }

  if (input.keeper) {
    ctx.font = `400 22px ${SANS}`;
    ctx.fillStyle = tpl.faint;
    ctx.fillText(
      fitLine(ctx, `${input.keeperLabel ?? "Kept by"} ${input.keeper}`, textW - brandW - 28),
      padX,
      keeperY
    );
  }

  // Quiet corner brand mark pinned bottom-right.
  ctx.font = `500 22px ${SANS}`;
  ctx.fillStyle = tpl.accent;
  ctx.textAlign = "right";
  ctx.fillText(brand, CARD_W - padX, input.title ? authorY : titleY + 10);
  ctx.textAlign = "left";

  return { fontSize: lay.fontSize, lineCount: lay.lines.length, trimmed, excerpt, echoTrimmed };
}

/** Attribution from story metadata (V4-28). */
export function keepsakeAttribution(
  story: {
    title: string;
    author?: { display_name: string } | null;
    original_author?: string | null;
    translator_name?: string | null;
    adapter_name?: string | null;
  },
  locale: "bn" | "en" = "en"
): { title: string; author: string } {
  const base = story.original_author?.trim() || story.author?.display_name || "";
  const bits: string[] = [];
  if (story.translator_name?.trim())
    bits.push(locale === "bn" ? `অনুবাদ: ${story.translator_name.trim()}` : `Translated by ${story.translator_name.trim()}`);
  if (story.adapter_name?.trim())
    bits.push(locale === "bn" ? `রূপান্তর: ${story.adapter_name.trim()}` : `Adapted by ${story.adapter_name.trim()}`);
  const title = story.title.trim() === "" || story.title.trim() === "Untitled" ? "" : story.title;
  return { title, author: bits.length ? `${base} · ${bits.join(" · ")}` : base };
}

/** Trigger a browser download of the canvas as a PNG. */
export function downloadKeepsakePNG(canvas: HTMLCanvasElement, filename: string): void {
  canvas.toBlob((blob) => {
    if (!blob) return;
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 5000);
  }, "image/png");
}
