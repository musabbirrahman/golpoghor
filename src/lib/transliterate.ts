/**
 * Lightweight Roman/English -> Bangla transliteration and phonetic matcher.
 * Zero external dependencies; safe for browser, Node tests, and serverless code.
 */

const LATIN_RE = /[a-zA-Z]/;

/**
 * Curated literary & GolpoNeer phrase/word dictionary (lowercase keys).
 * Kept compact and prototype-safe (always read via Object.hasOwn).
 */
const DICT: Record<string, string[]> = {
  // Classics & famous titles
  postmaster: ["পোস্টমাস্টার"],
  kabuliwala: ["কাবুলিওয়ালা"],
  kabuliwalla: ["কাবুলিওয়ালা"],
  "shesher kobita": ["শেষের কবিতা"],
  "sesher kobita": ["শেষের কবিতা"],
  shesher: ["শেষের"],
  sesher: ["শেষের"],
  devdas: ["দেবদাস"],
  debdas: ["দেবদাস"],
  kapalkundala: ["কপালকুণ্ডলা"],
  kopalkundola: ["কপালকুণ্ডলা"],
  mahesh: ["মহেশ"],
  mohesh: ["মহেশ"],
  chhuti: ["ছুটি"],
  chuti: ["ছুটি"],
  bilashi: ["বিলাসী"],
  bilasi: ["বিলাসী"],
  "khudhito pashan": ["ক্ষুধিত পাষাণ"],
  "khudito pashan": ["ক্ষুধিত পাষাণ"],
  "hungry stones": ["ক্ষুধিত পাষাণ"],
  khudhito: ["ক্ষুধিত"],
  khudito: ["ক্ষুধিত"],
  pashan: ["পাষাণ"],
  "abagir swargo": ["অভাগীর স্বর্গ"],
  "obhagir shorgo": ["অভাগীর স্বর্গ"],
  abagir: ["অভাগীর"],
  obhagir: ["অভাগীর"],
  swargo: ["স্বর্গ"],
  shorgo: ["স্বর্গ"],
  srikanta: ["শ্রীকান্ত"],
  srikanto: ["শ্রীকান্ত"],
  "pather panchali": ["পথের পাঁচালী"],
  "pother panchali": ["পথের পাঁচালী"],
  pather: ["পথের"],
  pother: ["পথের"],
  panchali: ["পাঁচালী"],
  // Characters & authors
  feluda: ["ফেলুদা"],
  himu: ["হিমু"],
  "misir ali": ["মিসির আলি"],
  misir: ["মিসির"],
  ali: ["আলি"],
  rabindranath: ["রবীন্দ্রনাথ"],
  robindronath: ["রবীন্দ্রনাথ"],
  tagore: ["রবীন্দ্রনাথ"],
  sarat: ["শরৎচন্দ্র"],
  sharat: ["শরৎচন্দ্র"],
  saratchandra: ["শরৎচন্দ্র"],
  bankim: ["বঙ্কিমচন্দ্র"],
  bonkim: ["বঙ্কিমচন্দ্র"],
  bankimchandra: ["বঙ্কিমচন্দ্র"],
  nazrul: ["নজরুল"],
  nojrul: ["নজরুল"],
  humayun: ["হুমায়ূন"],
  // Common GolpoNeer story & search words
  professor: ["প্রফেসর"],
  profesor: ["প্রফেসর"],
  ishan: ["ঈশান"],
  borsha: ["বর্ষা"],
  barsha: ["বর্ষা"],
  borshar: ["বর্ষার"],
  barshar: ["বর্ষার"],
  chithi: ["চিঠি"],
  brishti: ["বৃষ্টি"],
  bristi: ["বৃষ্টি"],
  kagojer: ["কাগজের"],
  kagoj: ["কাগজ"],
  nouka: ["নৌকা"],
  noukay: ["নৌকায়"],
  golpo: ["গল্প"],
  chotogolpo: ["ছোটগল্প"],
  uponyas: ["উপন্যাস"],
  uponnash: ["উপন্যাস"],
  rohossho: ["রহস্য"],
  rohosyo: ["রহস্য"],
  bhoot: ["ভূত"],
  bhut: ["ভূত"],
  prem: ["প্রেম"],
  kobita: ["কবিতা"],
  shorot: ["শরৎ"],
  sharot: ["শরৎ"],
  bosonto: ["বসন্ত"],
  hemonto: ["হেমন্ত"],
  nodir: ["নদীর"],
  nodi: ["নদী"],
  akash: ["আকাশ"],
  rat: ["রাত"],
  raat: ["রাত"],
  shopno: ["স্বপ্ন"],
  swopno: ["স্বপ্ন"],
  manush: ["মানুষ"],
  chaya: ["ছায়া"],
  chhaya: ["ছায়া"],
  alo: ["আলো"],
  shondha: ["সন্ধ্যা"],
  sondha: ["সন্ধ্যা"],
  tumi: ["তুমি"],
  ami: ["আমি"],
  valobasha: ["ভালোবাসা"],
  bhalobasha: ["ভালোবাসা"],
  megh: ["মেঘ"],
  amanot: ["আমানত"],
  amanote: ["আমানতে"],
  kheyatori: ["খেয়াতরী"],
  kheya: ["খেয়া"],
  sonali: ["সোনালী"],
  shonali: ["সোনালী"],
  smriti: ["স্মৃতি"],
  duto: ["দুটো"],
  choto: ["ছোট"],
  boro: ["বড়"],
  ek: ["এক"],
  dekha: ["দেখা"],
  kotha: ["কথা"],
  mon: ["মন"],
  ghor: ["ঘর"],
  pakhir: ["পাখির"],
  pakhi: ["পাখি"],
  ful: ["ফুল"],
  phul: ["ফুল"],
  shomoy: ["সময়"],
  somoy: ["সময়"],
  jibon: ["জীবন"],
  khela: ["খেলা"],
  dukkho: ["দুঃখ"],
  shukh: ["সুখ"],
  sukh: ["সুখ"],
  din: ["দিন"],
  path: ["পথ"],
  nusrat: ["নুসরাত"],
  rahman: ["রহমান"],
  tanvir: ["তানভীর"],
  ahmed: ["আহমেদ"],
  sami: ["সামি"],
  chisti: ["চিশতী"],
  risad: ["রিসাদ"],
  classic: ["ক্লাসিক"],
  horror: ["হরর"],
  mystery: ["রহস্য"],
  romance: ["রোমান্স"],
  fantasy: ["ফ্যান্টাসি"],
};

const INITIAL_VOWELS: [string, string][] = [
  ["aa", "আ"],
  ["ee", "ঈ"],
  ["oo", "ঊ"],
  ["oi", "ঐ"],
  ["ou", "ঔ"],
  ["ai", "ঐ"],
  ["au", "ঔ"],
  ["ri", "ঋ"],
  ["a", "আ"],
  ["i", "ই"],
  ["u", "উ"],
  ["e", "এ"],
  ["o", "ও"],
];

const VOWEL_SIGNS: [string, string][] = [
  ["aa", "া"],
  ["ee", "ী"],
  ["oo", "ূ"],
  ["oi", "ৈ"],
  ["ou", "ৌ"],
  ["ai", "ৈ"],
  ["au", "ৌ"],
  ["a", "া"],
  ["i", "ি"],
  ["u", "ু"],
  ["e", "ে"],
  ["o", "ো"],
];

const CONJUNCTS: [string, string][] = [
  ["shw", "শ্ব"],
  ["chh", "ছ"],
  ["st", "স্ট"],
  ["nt", "ন্ত"],
  ["nd", "ন্দ"],
  ["tr", "ত্র"],
  ["pr", "প্র"],
  ["br", "ব্র"],
  ["kr", "ক্র"],
  ["gr", "গ্র"],
  ["dr", "দ্র"],
  ["sp", "স্প"],
  ["sk", "স্ক"],
  ["sm", "স্ম"],
  ["sw", "স্ব"],
  ["kh", "খ"],
  ["gh", "ঘ"],
  ["ng", "ং"],
  ["ch", "চ"],
  ["jh", "ঝ"],
  ["th", "থ"],
  ["dh", "ধ"],
  ["ph", "ফ"],
  ["bh", "ভ"],
  ["sh", "শ"],
  ["rh", "ঢ়"],
  ["k", "ক"],
  ["g", "গ"],
  ["c", "ক"],
  ["j", "জ"],
  ["t", "ত"],
  ["d", "দ"],
  ["n", "ন"],
  ["p", "প"],
  ["f", "ফ"],
  ["b", "ব"],
  ["v", "ভ"],
  ["m", "ম"],
  ["y", "য়"],
  ["r", "র"],
  ["l", "ল"],
  ["w", "ও"],
  ["s", "স"],
  ["h", "হ"],
  ["z", "জ"],
  ["q", "ক"],
  ["x", "ক্স"],
];

function matchPrefix(str: string, pos: number, table: [string, string][]): [string, string] | null {
  for (const entry of table) {
    if (str.startsWith(entry[0], pos)) return entry;
  }
  return null;
}

/**
 * Avro-style phonetic Roman -> Bangla converter for a single Latin word.
 * Returns up to 2 compact candidates (e.g. "স্ট" and "স্ত" variant for "st").
 */
export function romanWordToBangla(rawWord: string): string[] {
  const w = rawWord.toLowerCase().replace(/[^a-z]/g, "");
  if (!w) return [];

  const convert = (stAsDental: boolean): string => {
    let out = "";
    let i = 0;
    let afterConsonant = false;
    while (i < w.length) {
      if (afterConsonant) {
        const vs = matchPrefix(w, i, VOWEL_SIGNS);
        if (vs) {
          const [lat, bn] = vs;
          const isWordEnd = i + lat.length === w.length;
          // Suppress default "o" kar right before another consonant or at end when ambiguous
          if (lat === "o" && isWordEnd) {
            out += "ো";
          } else {
            out += bn;
          }
          i += lat.length;
          afterConsonant = false;
          continue;
        }
      } else {
        const iv = matchPrefix(w, i, INITIAL_VOWELS);
        if (iv) {
          out += iv[1];
          i += iv[0].length;
          afterConsonant = false;
          continue;
        }
      }

      if (stAsDental && w.startsWith("st", i)) {
        out += "স্ত";
        i += 2;
        afterConsonant = true;
        continue;
      }

      const cs = matchPrefix(w, i, CONJUNCTS);
      if (cs) {
        out += cs[1];
        i += cs[0].length;
        afterConsonant = cs[0] !== "ng" && cs[0] !== "w";
        continue;
      }

      i += 1;
      afterConsonant = false;
    }
    return out;
  };

  const out: string[] = [];
  const first = convert(false);
  if (first) out.push(first);
  if (w.includes("st")) {
    const alt = convert(true);
    if (alt && !out.includes(alt)) out.push(alt);
  }
  return out;
}

/**
 * Expand a search query with Bangla transliteration equivalents.
 * Original term is always first; capped at 6 unique terms.
 */
export function expandSearchTerms(raw: string): string[] {
  const clean = raw.trim();
  if (!clean) return [];
  const out: string[] = [clean];
  const seen = new Set<string>([clean.toLowerCase()]);

  const push = (t: string) => {
    const v = t.trim();
    if (!v || out.length >= 6) return;
    const key = v.toLowerCase();
    if (seen.has(key)) return;
    seen.add(key);
    out.push(v);
  };

  if (!LATIN_RE.test(clean)) return out;

  const lower = clean.toLowerCase().replace(/\s+/g, " ");
  if (Object.hasOwn(DICT, lower)) {
    for (const bn of DICT[lower]) push(bn);
  }

  const words = lower.split(" ").filter(Boolean);
  if (words.length === 1) {
    const w = words[0].replace(/[^a-z]/g, "");
    if (w && Object.hasOwn(DICT, w)) {
      for (const bn of DICT[w]) push(bn);
    }
    if (w.length >= 3) {
      for (const bn of romanWordToBangla(w)) push(bn);
    }
  } else {
    const mappedWords = words.map((rawW) => {
      const w = rawW.replace(/[^a-z]/g, "");
      if (!w) return rawW;
      if (Object.hasOwn(DICT, w)) return DICT[w][0];
      const ph = romanWordToBangla(w);
      return ph[0] ?? rawW;
    });
    push(mappedWords.join(" "));
    // Also include individual mapped Bangla words for partial matching (cap respected).
    for (const rawW of words) {
      const w = rawW.replace(/[^a-z]/g, "");
      if (!w) continue;
      if (Object.hasOwn(DICT, w)) {
        for (const bn of DICT[w]) push(bn);
      } else if (w.length >= 4) {
        const ph = romanWordToBangla(w);
        if (ph[0]) push(ph[0]);
      }
    }
  }

  return out;
}

const BN_TO_LATIN: Record<string, string> = {
  // Independent vowels
  "অ": "o", "আ": "a", "ই": "i", "ঈ": "i", "উ": "u", "ঊ": "u",
  "ঋ": "ri", "এ": "e", "ঐ": "oi", "ও": "o", "ঔ": "ou",
  // Vowel signs (matras)
  "া": "a", "ি": "i", "ী": "i", "ু": "u", "ূ": "u",
  "ৃ": "ri", "ে": "e", "ৈ": "oi", "ো": "o", "ৌ": "ou",
  // Special signs
  "ং": "ng", "ঃ": "h", "ঁ": "", "্": "",
  // Consonants
  "ক": "k", "খ": "kh", "গ": "g", "ঘ": "gh", "ঙ": "ng",
  "চ": "ch", "ছ": "chh", "জ": "j", "ঝ": "jh", "ঞ": "n",
  "ট": "t", "ঠ": "th", "ড": "d", "ঢ": "dh", "ণ": "n",
  "ত": "t", "থ": "th", "দ": "d", "ধ": "dh", "ন": "n",
  "প": "p", "ফ": "ph", "ব": "b", "ভ": "bh", "ম": "m",
  "য": "j", "র": "r", "ল": "l",
  "শ": "sh", "ষ": "sh", "স": "s", "হ": "h",
  "ড়": "r", "ঢ়": "r", "য়": "y", "ৎ": "t",
  "ড়": "r", "ঢ়": "r", "য়": "y",
  // Digits
  "০": "0", "১": "1", "২": "2", "৩": "3", "৪": "4",
  "৫": "5", "৬": "6", "৭": "7", "৮": "8", "৯": "9",
};

const BN_CONSONANTS = new Set([
  "ক","খ","গ","ঘ","ঙ","চ","ছ","জ","ঝ","ঞ",
  "ট","ঠ","ড","ঢ","ণ","ত","থ","দ","ধ","ন",
  "প","ফ","ব","ভ","ম","য","র","ল","শ","ষ","স","হ",
  "ড়","ঢ়","য়","ড়","ঢ়","য়",
]);

const BN_MATRAS = new Set([
  "া","ি","ী","ু","ূ","ৃ","ে","ৈ","ো","ৌ","্",
]);

/** Convert Bangla text to an approximate lowercase Latin phonetic string. */
export function banglaToLatin(text: string): string {
  if (!text) return "";
  const chars = Array.from(text);
  let out = "";
  for (let i = 0; i < chars.length; i++) {
    const ch = chars[i];
    const next = chars[i + 1] ?? "";
    // Handle nukta pairs (e.g. ড + ় -> r)
    if (next === "়") {
      const pair = ch + next;
      if (Object.hasOwn(BN_TO_LATIN, pair)) {
        out += BN_TO_LATIN[pair];
        i += 1;
        continue;
      }
    }
    if (Object.hasOwn(BN_TO_LATIN, ch)) {
      out += BN_TO_LATIN[ch];
      // Add subtle inherent vowel only between consonants (not before matra/hasanta/end)
      if (
        BN_CONSONANTS.has(ch) &&
        next &&
        !BN_MATRAS.has(next) &&
        !/[\s.,;:!?—\-()/"']/.test(next)
      ) {
        out += "o";
      }
    } else {
      out += ch.toLowerCase();
    }
  }
  return out;
}

/**
 * Collapse spelling variants so Roman queries match Bangla phonetic skeletons:
 * e.g. "Postmaster" and "পোস্টমাস্টার" ("postomastor") both normalize cleanly.
 */
function normalizePhoneticLatin(input: string): string {
  return input
    .toLowerCase()
    .replace(/[^a-z0-9]/g, "")
    .replace(/aa/g, "a")
    .replace(/ee/g, "i")
    .replace(/oo/g, "u")
    .replace(/sh/g, "s")
    .replace(/chh/g, "c")
    .replace(/ch/g, "c")
    .replace(/ph/g, "f")
    .replace(/bh/g, "v")
    .replace(/kh/g, "k")
    .replace(/gh/g, "g")
    .replace(/th/g, "t")
    .replace(/dh/g, "d")
    .replace(/w/g, "o")
    .replace(/y/g, "i")
    .replace(/[ao]/g, "a")
    .replace(/([a-z0-9])\1+/g, "$1");
}

function stripOptionalVowels(s: string): string {
  // Remove weak internal vowel placeholders ("a"/"e") for consonant-skeleton checks
  if (s.length <= 3) return s;
  return s[0] + s.slice(1).replace(/[ae]/g, "");
}

/**
 * Returns true if `haystack` matches `query` directly, via any expanded
 * Bangla transliteration term, or via normalized phonetic skeleton matching.
 */
export function matchesTransliterated(
  haystack: string | null | undefined,
  query: string
): boolean {
  if (!haystack) return false;
  const q = query.trim();
  if (!q) return true;
  const hLower = haystack.toLowerCase();
  if (hLower.includes(q.toLowerCase())) return true;

  const terms = expandSearchTerms(q);
  for (const term of terms) {
    if (hLower.includes(term.toLowerCase())) return true;
  }

  if (LATIN_RE.test(q) && /[\u0980-\u09FF]/.test(haystack)) {
    const hLat = normalizePhoneticLatin(banglaToLatin(haystack));
    const qLat = normalizePhoneticLatin(q);
    if (qLat.length >= 3 && hLat.includes(qLat)) return true;
    const hSkel = stripOptionalVowels(hLat);
    const qSkel = stripOptionalVowels(qLat);
    if (qSkel.length >= 4 && hSkel.includes(qSkel)) return true;
  }

  return false;
}
