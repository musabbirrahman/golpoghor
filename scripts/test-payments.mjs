/**
 * Unit + DemoProvider negative tests for GolpoNeer Author Tips & Support GolpoNeer.
 * Run: node scripts/test-payments.mjs
 *
 * IMPORTANT: Any RLS or Postgres concurrency test that requires a live Supabase
 * database is NOT claimed Passed here — those are reported as
 * "Not tested (requires live migration)" in the delivery report.
 */
import { register } from "node:module";
register("./ts-resolve.mjs", import.meta.url);

// Minimal localStorage shim
const store = new Map();
globalThis.localStorage = {
  getItem: (k) => (store.has(k) ? store.get(k) : null),
  setItem: (k, v) => store.set(k, String(v)),
  removeItem: (k) => store.delete(k),
  clear: () => store.clear(),
  get length() { return store.size; },
  key: (i) => [...store.keys()][i] ?? null,
};
globalThis.window = globalThis;

const [{ DemoProvider }, payments] = await Promise.all([
  import("../src/lib/providers/demo-provider.ts"),
  import("../src/lib/payments.ts"),
]);

const {
  DEMO_BKASH_NUMBER,
  buildCsv,
  computeTipSplit,
  deriveAuthorBalances,
  isMissingPaymentsSchemaError,
  isValidBkashNumber,
  isValidSenderLast4,
  isValidTrxId,
  normalizeTrxId,
  parseTakaInteger,
  shortSubmissionRef,
} = payments;

const results = [];
function check(name, cond, detail = "") {
  results.push({ status: cond ? "PASS" : "FAIL", name, detail });
  if (!cond) process.exitCode = 1;
  console.log(`${cond ? "PASS" : "FAIL"}  ${name}${detail ? " — " + detail : ""}`);
}

async function expectErrorCode(name, fn, expectedCode) {
  try {
    await fn();
    check(name, false, `expected error ${expectedCode}, got success`);
  } catch (e) {
    const got = e?.code ?? e?.message ?? String(e);
    check(name, got === expectedCode, `expected=${expectedCode}, got=${got}`);
  }
}

// ================================================================ 1. Money math unit tests
const splitCases = [
  [20, 18, 2],
  [50, 45, 5],
  [100, 90, 10],
  [250, 225, 25],
  [33, 29, 4],
  [5000, 4500, 500],
  [21, 18, 3],
];
for (const [gross, net, fee] of splitCases) {
  const s = computeTipSplit(gross);
  check(
    `split ${gross} -> ${net}/${fee}`,
    s.grossTaka === gross && s.authorNetTaka === net && s.platformFeeTaka === fee,
    `got ${s.authorNetTaka}/${s.platformFeeTaka}`,
  );
}

for (const bad of [0, 19, 5001, -10, 100.5, NaN]) {
  let threw = false;
  try { computeTipSplit(bad); } catch { threw = true; }
  check(`computeTipSplit rejects ${bad}`, threw);
}

// Balance derivation with hold, payout, held reversal, available reversal
{
  const now = Date.parse("2026-12-27T12:00:00Z");
  const past = "2026-12-20T12:00:00Z";
  const future = "2027-01-03T12:00:00Z";
  const earnings = [
    { net_taka: 900, available_at: past },   // available
    { net_taka: 90, available_at: future },  // held
    { net_taka: -90, available_at: future }, // reversal of held tip -> offsets hold only!
  ];
  const payouts = [{ amount_taka: 500 }];
  const b = deriveAuthorBalances(earnings, payouts, now);
  check(
    "balance: held reversal leaves available untouched",
    b.availableTaka === 400 && b.heldTaka === 0 && b.totalPaidOutTaka === 500 && b.totalNetEarnedTaka === 900,
    JSON.stringify(b),
  );

  const b2 = deriveAuthorBalances(
    [
      { net_taka: 900, available_at: past },
      { net_taka: -90, available_at: past }, // reversal of available tip
      { net_taka: 225, available_at: future },
    ],
    [{ amount_taka: 500 }],
    now,
  );
  check(
    "balance: available reversal offsets available only",
    b2.availableTaka === 310 && b2.heldTaka === 225 && b2.totalPaidOutTaka === 500,
    JSON.stringify(b2),
  );
}

// Validation helpers
check("normalizeTrxId trims & uppercases", normalizeTrxId("  ab12cd34  ") === "AB12CD34");
check("isValidTrxId accepts 8-20 alnum", isValidTrxId("ab12cd34") && isValidTrxId("A".repeat(20)));
check("isValidTrxId rejects short/long/symbols", !isValidTrxId("AB12345") && !isValidTrxId("A".repeat(21)) && !isValidTrxId("AB12-3456"));
check("isValidBkashNumber strict BD prefix", isValidBkashNumber("01712345678") && isValidBkashNumber("01399999999") && !isValidBkashNumber("01000000000") && !isValidBkashNumber("01212345678") && !isValidBkashNumber("0171234567"));
check("isValidSenderLast4 exact 4 digits", isValidSenderLast4("4321") && !isValidSenderLast4("432") && !isValidSenderLast4("43a1"));
check("parseTakaInteger rejects decimals", parseTakaInteger("100") === 100 && parseTakaInteger("100.5") === null && parseTakaInteger("-10") === null);
check("shortSubmissionRef format", /^GN-[A-Z0-9]{8}$/.test(shortSubmissionRef("12345678-aaaa-bbbb-cccc-ddddeeeeffff")));

// Missing schema codes
for (const code of ["42P01", "42883", "PGRST202", "PGRST205"]) {
  check(`isMissingPaymentsSchemaError(${code})`, isMissingPaymentsSchemaError({ code }));
}
check("isMissingPaymentsSchemaError ignores unrelated error", !isMissingPaymentsSchemaError({ code: "23505", message: "duplicate key" }));

// CSV formula injection guard
{
  const csv = buildCsv(["name", "note", "amount"], [["=CMD()", "hello, \"world\"", 100], ["+1+1", "-bad", 50]]);
  check("CSV includes UTF-8 BOM", csv.startsWith("\uFEFF"));
  check("CSV neutralizes formula prefixes", csv.includes("'=CMD()") && csv.includes("'+1+1") && csv.includes("'-bad"));
  check("CSV quotes commas & double quotes", csv.includes('"hello, ""world"""'));
}

// ================================================================ 2. DemoProvider negative tests
const dp = new DemoProvider();
dp.resetDemo();

const { stories } = await dp.listStories({ limit: 20 });
const borsha = stories.find((s) => s.slug === "borshar-chithi");
const classic = stories.find((s) => s.slug === "demo-classic-tale");
const mapOld = stories.find((s) => s.slug === "a-map-of-old-dhaka"); // tanvir (not opted in)
const nusrat = await dp.getProfileByUsername("nusrat_rahman");
const tanvir = await dp.getProfileByUsername("tanvir_ahmed");

// Demo seed uses 01000000000 and defaults guest_submissions_enabled to false
{
  const pub = await dp.getPublicPaymentSettings();
  check(
    "demo seed uses DEMO_BKASH_NUMBER and guest_submissions_enabled=false",
    pub.payments_enabled === true && pub.bkash_number === DEMO_BKASH_NUMBER && pub.guest_submissions_enabled === false,
  );
}

// Public eligibility never leaks payout bKash number
{
  const elig = await dp.checkAuthorTipEligibility(nusrat.id);
  check("eligibility returns only author_id + eligible", elig.eligible === true && !("bkash_number" in elig));
  const nonOpt = await dp.checkAuthorTipEligibility(tanvir.id);
  check("non-opted-in author not eligible", nonOpt.eligible === false);
}

// Feature hidden + receiving number NULL when admin disables
{
  await dp.signIn("admin@golpoghor.demo", "golpoghor-demo-2026");
  await expectErrorCode(
    "admin cannot enable guest submissions without server Turnstile verifier",
    () => dp.adminUpdateSitePaymentSettings({ bkash_number: DEMO_BKASH_NUMBER, payments_enabled: true, guest_submissions_enabled: true }),
    "guestSubmissionsDisabled",
  );
  await dp.adminUpdateSitePaymentSettings({ bkash_number: DEMO_BKASH_NUMBER, payments_enabled: false, guest_submissions_enabled: false });
  await dp.signOut();
  const pubOff = await dp.getPublicPaymentSettings();
  check("receiving number hidden (null) when disabled", pubOff.payments_enabled === false && pubOff.bkash_number === null);
  const eligOff = await dp.checkAuthorTipEligibility(nusrat.id);
  check("author not eligible when site payments disabled", eligOff.eligible === false);
  await expectErrorCode(
    "submit rejected while payments disabled",
    () => dp.submitPaymentSubmission({ kind: "support", amount_taka: 50, trx_id: "TESTDIS01", sender_last4: "9001" }),
    "paymentsDisabled",
  );
  // Re-enable for remaining tests
  await dp.signIn("admin@golpoghor.demo", "golpoghor-demo-2026");
  await dp.adminUpdateSitePaymentSettings({ bkash_number: DEMO_BKASH_NUMBER, payments_enabled: true, guest_submissions_enabled: false });
  await dp.signOut();
}

// Duplicate TrxID (pending) + rejected TrxID resubmission
{
  await dp.signIn("tanvir@golpoghor.demo", "golpoghor-demo-2026");
  const sub = await dp.submitPaymentSubmission({
    kind: "tip",
    author_id: nusrat.id,
    story_id: borsha.id,
    amount_taka: 100,
    trx_id: "trxdup001",
    sender_last4: "8801",
    message: "Great chapter!",
  });
  check("valid tip submitted pending", sub.status === "pending" && sub.trx_id === "TRXDUP001");

  await expectErrorCode(
    "duplicate active TrxID rejected",
    () => dp.submitPaymentSubmission({
      kind: "tip",
      author_id: nusrat.id,
      story_id: borsha.id,
      amount_taka: 100,
      trx_id: "TRXDUP001",
      sender_last4: "8802",
    }),
    "duplicateTrxId",
  );

  // Admin rejects with reason -> payer can resubmit corrected amount with same TrxID
  await dp.signOut();
  await dp.signIn("admin@golpoghor.demo", "golpoghor-demo-2026");
  await expectErrorCode(
    "reject requires reason",
    () => dp.adminRejectPaymentSubmission(sub.submission_id, "   "),
    "rejectReasonRequired",
  );
  await dp.adminRejectPaymentSubmission(sub.submission_id, "Received ৳50, submitted ৳100 — please resubmit ৳50");
  await dp.signOut();

  // Resubmit same TrxID with ৳50 succeeds
  await dp.signIn("tanvir@golpoghor.demo", "golpoghor-demo-2026");
  const resub = await dp.submitPaymentSubmission({
    kind: "tip",
    author_id: nusrat.id,
    story_id: borsha.id,
    amount_taka: 50,
    trx_id: "trxdup001",
    sender_last4: "8801",
  });
  check("rejected TrxID resubmitted successfully", resub.status === "pending" && resub.amount_taka === 50);
  await dp.signOut();
}

// Rejected rows hidden from author history; TrxID & sender_last4 never returned to author
{
  await dp.signIn("nusrat@golpoghor.demo", "golpoghor-demo-2026");
  const hist = await dp.getMyAuthorTipHistory();
  check("author history hides rejected rows", hist.every((h) => h.status !== "rejected"));
  check("author history never exposes trx_id or sender_last4", hist.every((h) => !("trx_id" in h) && !("sender_last4" in h)));
  await dp.signOut();
}

// Self-tip rejected
{
  await dp.signIn("nusrat@golpoghor.demo", "golpoghor-demo-2026");
  await expectErrorCode(
    "self-tip rejected",
    () => dp.submitPaymentSubmission({
      kind: "tip",
      author_id: nusrat.id,
      story_id: borsha.id,
      amount_taka: 50,
      trx_id: "SELFTIP01",
      sender_last4: "9002",
    }),
    "selfTipNotAllowed",
  );
  await dp.signOut();
}

// Classic story tip rejected
{
  await dp.signIn("nusrat@golpoghor.demo", "golpoghor-demo-2026");
  await expectErrorCode(
    "tip on classic story rejected",
    () => dp.submitPaymentSubmission({
      kind: "tip",
      author_id: classic.author_id,
      story_id: classic.id,
      amount_taka: 50,
      trx_id: "CLASSICTIP1",
      sender_last4: "9003",
    }),
    "authorTipsDisabled", // tanvir also not opted in; next test checks opted-in author with classic story
  );
  // Enable tanvir's tips with valid BD number, then verify classic story is STILL blocked
  await dp.signOut();
  await dp.signIn("tanvir@golpoghor.demo", "golpoghor-demo-2026");
  await dp.updateMyPayoutSettings({ tips_enabled: true, bkash_number: "01711111111" });
  await dp.signOut();
  await dp.signIn("nusrat@golpoghor.demo", "golpoghor-demo-2026");
  await expectErrorCode(
    "tip on classic story rejected even when author opted in",
    () => dp.submitPaymentSubmission({
      kind: "tip",
      author_id: tanvir.id,
      story_id: classic.id,
      amount_taka: 50,
      trx_id: "CLASSICTIP2",
      sender_last4: "9004",
    }),
    "storyNotEligibleForTip",
  );
  // Disable tanvir again
  await dp.signOut();
  await dp.signIn("tanvir@golpoghor.demo", "golpoghor-demo-2026");
  await dp.updateMyPayoutSettings({ tips_enabled: false, bkash_number: "01711111111" });
  await dp.signOut();
}

// Tip to non-opted-in author rejected
{
  await dp.signIn("nusrat@golpoghor.demo", "golpoghor-demo-2026");
  await expectErrorCode(
    "tip to non-opted-in author rejected",
    () => dp.submitPaymentSubmission({
      kind: "tip",
      author_id: tanvir.id,
      story_id: mapOld.id,
      amount_taka: 50,
      trx_id: "NOOPTIN01",
      sender_last4: "9005",
    }),
    "authorTipsDisabled",
  );
  await dp.signOut();
}

// Tip to @golponeer platform account rejected
{
  await dp.signUp({ email: "gp@golpoghor.demo", password: "secret123", username: "golponeer", displayName: "GolpoNeer" });
  const gp = await dp.getProfileByUsername("golponeer");
  await expectErrorCode(
    "@golponeer cannot opt in to author tips",
    () => dp.updateMyPayoutSettings({ tips_enabled: true, bkash_number: "01722222222" }),
    "platformTipNotAllowed",
  );
  await dp.signOut();
  await dp.signIn("tanvir@golpoghor.demo", "golpoghor-demo-2026");
  await expectErrorCode(
    "tip to @golponeer platform account rejected",
    () => dp.submitPaymentSubmission({
      kind: "tip",
      author_id: gp.id,
      amount_taka: 50,
      trx_id: "PLATFORMP1",
      sender_last4: "9006",
    }),
    "platformTipNotAllowed",
  );
  await dp.signOut();
}

// Invalid amounts rejected
await dp.signIn("tanvir@golpoghor.demo", "golpoghor-demo-2026");
for (const amt of [19, 5001, 20.5]) {
  await expectErrorCode(
    `amount ${amt} rejected`,
    () => dp.submitPaymentSubmission({
      kind: "support",
      amount_taka: amt,
      trx_id: "BADAMT001",
      sender_last4: "9007",
    }),
    "invalidPaymentAmount",
  );
}
// Support submission with non-null author_id or story_id rejected
await expectErrorCode(
  "support submission with non-null author_id rejected",
  () => dp.submitPaymentSubmission({
    kind: "support",
    author_id: nusrat.id,
    amount_taka: 50,
    trx_id: "SUPBAD001",
    sender_last4: "9008",
  }),
  "invalidInput",
);
await expectErrorCode(
  "support submission with non-null story_id rejected",
  () => dp.submitPaymentSubmission({
    kind: "support",
    story_id: borsha.id,
    amount_taka: 50,
    trx_id: "SUPBAD002",
    sender_last4: "9009",
  }),
  "invalidInput",
);
await dp.signOut();

// Guest cannot read contributions/earnings/payouts/admin
await expectErrorCode("guest cannot read contributions", () => dp.getMyContributions(), "signInRequired");
await expectErrorCode("guest cannot read author earnings", () => dp.getMyAuthorEarningsSummary(), "signInRequired");
await expectErrorCode("guest cannot read admin submissions", () => dp.adminListPaymentSubmissions(), "signInRequired");

// Non-admin (reader AND moderator) cannot approve / reject / reverse / payout / read balances
for (const [label, email] of [
  ["reader", "tanvir@golpoghor.demo"],
  ["moderator", "moderator@golpoghor.demo"],
]) {
  await dp.signIn(email, "golpoghor-demo-2026");
  await expectErrorCode(`${label} cannot approve`, () => dp.adminApprovePaymentSubmission("demo-pay-sub-3", 50), "adminOnly");
  await expectErrorCode(`${label} cannot record payout`, () => dp.adminRecordAuthorPayout({ author_id: nusrat.id, amount_taka: 500, payout_trx_id: "BADPAY001" }), "adminOnly");
  await expectErrorCode(`${label} cannot list author balances (payout numbers)`, () => dp.adminListAuthorBalances(), "adminOnly");
  await expectErrorCode(`${label} cannot update site payment settings`, () => dp.adminUpdateSitePaymentSettings({ bkash_number: "01733333333", payments_enabled: true }), "adminOnly");
  await dp.signOut();
}

// Admin approve mismatch, double-approve, reversal of held tip, double-reversal, payout > available
{
  await dp.signIn("admin@golpoghor.demo", "golpoghor-demo-2026");
  await expectErrorCode(
    "approve with mismatched amount rejected",
    () => dp.adminApprovePaymentSubmission("demo-pay-sub-3", 100),
    "paymentAmountMismatch",
  );
  await dp.adminApprovePaymentSubmission("demo-pay-sub-3", 50);
  await expectErrorCode(
    "double-approve rejected",
    () => dp.adminApprovePaymentSubmission("demo-pay-sub-3", 50),
    "invalidPaymentTransition",
  );

  // Reverse held tip (demo-pay-sub-2: ৳100 gross / ৳90 net, available_at in future)
  const before = (await dp.adminListAuthorBalances()).find((b) => b.author_id === nusrat.id);
  await dp.adminReversePaymentSubmission("demo-pay-sub-2", "Duplicate report");
  const after = (await dp.adminListAuthorBalances()).find((b) => b.author_id === nusrat.id);
  check(
    "reversal of held tip offsets hold only (available unchanged)",
    after.available_taka === before.available_taka && after.held_taka === before.held_taka - 90,
    `avail ${before.available_taka}->${after.available_taka}, held ${before.held_taka}->${after.held_taka}`,
  );
  await expectErrorCode(
    "double-reversal rejected",
    () => dp.adminReversePaymentSubmission("demo-pay-sub-2", "Again"),
    "invalidPaymentTransition",
  );

  // Payout below min and payout above available
  await expectErrorCode(
    "payout below 500 rejected",
    () => dp.adminRecordAuthorPayout({ author_id: nusrat.id, amount_taka: 400, payout_trx_id: "LOWPAY400" }),
    "payoutBelowMinimum",
  );
  await expectErrorCode(
    "payout above available balance rejected",
    () => dp.adminRecordAuthorPayout({ author_id: nusrat.id, amount_taka: before.available_taka + 100, payout_trx_id: "OVERPAY01" }),
    "payoutExceedsAvailable",
  );
  await dp.signOut();
}

// Rate limit: max 3 pending per sender_last4 per hour (signed in)
{
  const dpL4 = new DemoProvider();
  dpL4.resetDemo();
  await dpL4.signIn("nusrat@golpoghor.demo", "golpoghor-demo-2026");
  const last4 = "6543";
  for (let i = 1; i <= 3; i++) {
    await dpL4.submitPaymentSubmission({
      kind: "support",
      amount_taka: 20,
      trx_id: `RLAST400${i}`,
      sender_last4: last4,
    });
  }
  await expectErrorCode(
    "4th pending submission with same sender_last4 rate-limited",
    () => dpL4.submitPaymentSubmission({
      kind: "support",
      amount_taka: 20,
      trx_id: "RLAST4004",
      sender_last4: last4,
    }),
    "rateLimitedLast4Payment",
  );
  await dpL4.signOut();
}

// Guest submission blocked by default (guest_submissions_enabled=false)
{
  await expectErrorCode(
    "guest submission blocked when guest_submissions_enabled=false",
    () => dp.submitPaymentSubmission({
      kind: "support",
      amount_taka: 20,
      trx_id: "GUESTBLK1",
      sender_last4: "7766",
    }),
    "guestSubmissionsDisabled",
  );
}

// Adaptation and pd_verified = true stories rejected even when author opted in
{
  await dp.signIn("tanvir@golpoghor.demo", "golpoghor-demo-2026");
  await dp.updateMyPayoutSettings({ tips_enabled: true, bkash_number: "01711111111" });
  const adStory = await dp.createStory({
    title: "Demo Adaptation Story",
    summary: "Adaptation tale for testing.",
    language: "en",
    genre: "general",
    tags: [],
    origin_type: "adaptation",
    original_author: "Original Author",
  });
  const adCh = await dp.createChapter(adStory.id, {
    title: "Ch 1",
    body: { type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: "Adapted line." }] }] },
  });
  await dp.updateChapter(adCh.id, { status: "published" });
  await dp.updateStory(adStory.id, { status: "complete" });

  const pdStory = await dp.createStory({
    title: "Demo PD Verified Original",
    summary: "Marked pd_verified for testing.",
    language: "en",
    genre: "general",
    tags: [],
    origin_type: "original",
  });
  const pdCh = await dp.createChapter(pdStory.id, {
    title: "Ch 1",
    body: { type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: "Public domain line." }] }] },
  });
  await dp.updateChapter(pdCh.id, { status: "published" });
  await dp.updateStory(pdStory.id, { status: "complete" });
  await dp.signOut();

  // Flip pd_verified = true in demo DB directly (mimicking admin SQL backfill)
  const rawPd = JSON.parse(globalThis.localStorage.getItem("golpoghor-demo-v1"));
  const targetPd = rawPd.stories.find((s) => s.id === pdStory.id);
  targetPd.pd_verified = true;
  globalThis.localStorage.setItem("golpoghor-demo-v1", JSON.stringify(rawPd));
  const dpPd = new DemoProvider();

  await dpPd.signIn("nusrat@golpoghor.demo", "golpoghor-demo-2026");
  await expectErrorCode(
    "tip on adaptation story rejected even when author opted in",
    () => dpPd.submitPaymentSubmission({
      kind: "tip",
      author_id: tanvir.id,
      story_id: adStory.id,
      amount_taka: 50,
      trx_id: "ADAPTTIP1",
      sender_last4: "4456",
    }),
    "storyNotEligibleForTip",
  );
  await expectErrorCode(
    "tip on pd_verified=true story rejected even when origin_type=original",
    () => dpPd.submitPaymentSubmission({
      kind: "tip",
      author_id: tanvir.id,
      story_id: pdStory.id,
      amount_taka: 50,
      trx_id: "PDVERTIP1",
      sender_last4: "4457",
    }),
    "storyNotEligibleForTip",
  );
  await dpPd.signOut();

  await dpPd.signIn("tanvir@golpoghor.demo", "golpoghor-demo-2026");
  await dpPd.updateMyPayoutSettings({ tips_enabled: false, bkash_number: "01711111111" });
  await dpPd.signOut();
}

// adminRecordAuthorPayout success + duplicate payout_trx_id rejected
{
  globalThis.localStorage.removeItem("golpoghor-demo-v1");
  new DemoProvider(); // seeds localStorage
  // Seed an extra past-hold earning of ৳600 so nusrat has ৳1000 available (৳900 + ৳600 - ৳500)
  const rawPay = JSON.parse(globalThis.localStorage.getItem("golpoghor-demo-v1"));
  rawPay.authorEarnings.push({
    id: "demo-earn-payout-test",
    submission_id: "demo-pay-sub-1",
    entry_type: "credit",
    reverses_earning_id: null,
    author_id: nusrat.id,
    gross_taka: 667,
    fee_taka: 67,
    net_taka: 600,
    available_at: new Date(Date.now() - 86400_000).toISOString(),
    created_at: new Date(Date.now() - 8 * 86400_000).toISOString(),
  });
  globalThis.localStorage.setItem("golpoghor-demo-v1", JSON.stringify(rawPay));
  const dpPay2 = new DemoProvider();
  await dpPay2.signIn("admin@golpoghor.demo", "golpoghor-demo-2026");
  const beforeBal = (await dpPay2.adminListAuthorBalances()).find((b) => b.author_id === nusrat.id);
  const rec = await dpPay2.adminRecordAuthorPayout({
    author_id: nusrat.id,
    amount_taka: 500,
    payout_trx_id: "payok0500a",
    note: "Test payout",
  });
  const afterBal = (await dpPay2.adminListAuthorBalances()).find((b) => b.author_id === nusrat.id);
  check(
    "adminRecordAuthorPayout succeeds and deducts available balance",
    rec.amount_taka === 500 && rec.payout_trx_id === "PAYOK0500A" && afterBal.available_taka === beforeBal.available_taka - 500,
    `avail ${beforeBal.available_taka}->${afterBal.available_taka}`,
  );
  await expectErrorCode(
    "duplicate payout_trx_id rejected",
    () => dpPay2.adminRecordAuthorPayout({
      author_id: nusrat.id,
      amount_taka: 500,
      payout_trx_id: "PAYOK0500A",
    }),
    "duplicatePayoutTrxId",
  );
  await dpPay2.signOut();
}

// Translation story tip rejected (even when author opted in)
{
  await dp.signIn("tanvir@golpoghor.demo", "golpoghor-demo-2026");
  await dp.updateMyPayoutSettings({ tips_enabled: true, bkash_number: "01711111111" });
  const trStory = await dp.createStory({
    title: "Demo Translation Story",
    summary: "Translated tale for testing.",
    language: "en",
    genre: "general",
    tags: [],
    origin_type: "translation",
    original_author: "Original Author",
  });
  const ch = await dp.createChapter(trStory.id, {
    title: "Ch 1",
    body: { type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: "Hello world." }] }] },
  });
  await dp.updateChapter(ch.id, { status: "published" });
  await dp.updateStory(trStory.id, { status: "complete" });
  await dp.signOut();

  await dp.signIn("nusrat@golpoghor.demo", "golpoghor-demo-2026");
  await expectErrorCode(
    "tip on translation story rejected even when author opted in",
    () => dp.submitPaymentSubmission({
      kind: "tip",
      author_id: tanvir.id,
      story_id: trStory.id,
      amount_taka: 50,
      trx_id: "TRANSLAT1",
      sender_last4: "4455",
    }),
    "storyNotEligibleForTip",
  );
  await dp.signOut();

  await dp.signIn("tanvir@golpoghor.demo", "golpoghor-demo-2026");
  await dp.updateMyPayoutSettings({ tips_enabled: false, bkash_number: "01711111111" });
  await dp.signOut();
}

// Author isolation: Author B sees only their own settings/earnings/history/payouts (never Author A's)
{
  await dp.signIn("tanvir@golpoghor.demo", "golpoghor-demo-2026");
  const tSettings = await dp.getMyPayoutSettings();
  const tSummary = await dp.getMyAuthorEarningsSummary();
  const tHistory = await dp.getMyAuthorTipHistory();
  const tPayouts = await dp.getMyAuthorPayouts();
  check(
    "author isolation: tanvir sees only own payout settings (not nusrat's)",
    tSettings?.author_id === tanvir.id && tSettings?.bkash_number !== DEMO_BKASH_NUMBER,
  );
  check(
    "author isolation: tanvir sees zero of nusrat's earnings/history/payouts",
    tSummary.total_earned_taka === 0 && tSummary.total_paid_out_taka === 0 && tHistory.length === 0 && tPayouts.length === 0,
    JSON.stringify({ earned: tSummary.total_earned_taka, hist: tHistory.length, payouts: tPayouts.length }),
  );
  await dp.signOut();
}

// Reversal of an already-paid available tip that would push available balance negative is refused
{
  await dp.signIn("admin@golpoghor.demo", "golpoghor-demo-2026");
  // In demo seed, nusrat has demo-pay-sub-1 (৳1000 gross / ৳900 net available) and payout ৳500 -> available ৳400.
  // Reversing demo-pay-sub-1 would give 400 - 900 = -500 -> MUST be refused!
  await expectErrorCode(
    "reversal of available tip that would overdraw is refused",
    () => dp.adminReversePaymentSubmission("demo-pay-sub-1", "Chargeback attempt"),
    "reversalWouldOverdraw",
  );
  await dp.signOut();
}

// Signed-in reader rate limit: 6th pending submission per hour rejected
{
  const dpRL = new DemoProvider();
  dpRL.resetDemo();
  await dpRL.signIn("tanvir@golpoghor.demo", "golpoghor-demo-2026");
  // tanvir already has 2 pending rows in demo seed (demo-pay-sub-3 & demo-pay-sub-4)
  for (let i = 1; i <= 3; i++) {
    await dpRL.submitPaymentSubmission({
      kind: "support",
      amount_taka: 20,
      trx_id: `READERRL${i}`,
      sender_last4: `300${i}`,
    });
  }
  await expectErrorCode(
    "6th pending submission by same signed-in reader rate-limited",
    () => dpRL.submitPaymentSubmission({
      kind: "support",
      amount_taka: 20,
      trx_id: "READERRL6",
      sender_last4: "3099",
    }),
    "rateLimitedReaderPayment",
  );
  await dpRL.signOut();
}

// Guest pending queue cap: reject guest submission when total pending >= 100
{
  const raw = JSON.parse(globalThis.localStorage.getItem("golpoghor-demo-v1"));
  const existingPending = raw.paymentSubmissions.filter((ps) => ps.status === "pending").length;
  for (let i = 0; i < 100 - existingPending; i++) {
    raw.paymentSubmissions.push({
      id: `cap-fill-${i}`,
      kind: "support",
      author_id: null,
      story_id: null,
      story_title_snapshot: null,
      reader_id: null,
      display_name: "",
      is_anonymous: true,
      message: "",
      amount_taka: 20,
      trx_id: `CAPFILL${String(i).padStart(3, "0")}`,
      sender_last4: String(1000 + i).slice(-4),
      status: "pending",
      reviewed_by: null,
      reviewed_at: null,
      reject_reason: "",
      created_at: new Date().toISOString(),
    });
  }
  // Enable guest flag directly in demo DB solely to exercise the >=100 pending queue guard
  raw.sitePaymentSettings.guest_submissions_enabled = true;
  globalThis.localStorage.setItem("golpoghor-demo-v1", JSON.stringify(raw));
  const dpCap = new DemoProvider();
  await expectErrorCode(
    "guest submission rejected when total pending queue reaches 100",
    () => dpCap.submitPaymentSubmission({
      kind: "support",
      amount_taka: 20,
      trx_id: "CAPOVER01",
      sender_last4: "8765",
    }),
    "pendingQueueFull",
  );
}

console.log(`\nSummary: ${results.filter((r) => r.status === "PASS").length}/${results.length} passed.`);
