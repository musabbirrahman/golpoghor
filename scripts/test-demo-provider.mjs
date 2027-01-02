/**
 * Headless smoke test of the DemoProvider data layer.
 * Run: node scripts/test-demo-provider.mjs
 */
import { register } from "node:module";
register("./ts-resolve.mjs", import.meta.url);

// --- minimal browser shims -------------------------------------------------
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

const [{ DemoProvider }, utils, card, cache] = await Promise.all([
  import("../src/lib/providers/demo-provider.ts"),
  import("../src/lib/utils.ts"),
  import("../src/lib/keepsake-card.ts"),
  import("../src/lib/signed-url-cache.ts"),
]);
const { paragraphsToDoc } = utils;

const dp = new DemoProvider();
const results = [];
const check = (name, cond) => {
  results.push([cond ? "PASS" : "FAIL", name]);
  if (!cond) process.exitCode = 1;
};

// 1. seed loaded
{
  const { stories } = await dp.listStories({ limit: 50 });
  check("seed has 4 public stories", stories.length === 4);
  check("Bangla story present", stories.some((s) => s.title === "বর্ষার চিঠি"));
  const bn = stories.find((s) => s.slug === "borshar-chithi");
  check("seed story has author joined", !!bn?.author?.username);
  check("seed story has chapter count", (bn?.chapter_count ?? 0) === 3);
}

// 2. draft chapter hidden from guests
{
  const s = (await dp.listStories({ q: "বর্ষার চিঠি" })).stories[0];
  const ch = await dp.listChapters(s.id, { publishedOnly: true });
  check("guest sees 3 published chapters", ch.length === 3);
  check("draft chapter not listed", !ch.some((c) => c.slug === "khosra-pata"));
  const direct = await dp.getChapterBySlug(s.id, "khosra-pata", { publishedOnly: true });
  check("draft chapter not fetchable by guest", direct === null);
}

// 2b. chapter lists are light (V4-04): list fields only, no bodies —
// the reader/editor load bodies one chapter at a time.
{
  const s = (await dp.listStories({ q: "বর্ষার চিঠি" })).stories[0];
  const ch = await dp.listChapters(s.id, { publishedOnly: true });
  check("chapter list carries list fields", ch.every((c) =>
    typeof c.id === "string" && typeof c.title === "string" && typeof c.slug === "string" &&
    typeof c.position === "number" && typeof c.status === "string" &&
    typeof c.word_count === "number" && "published_at" in c));
  check("chapter list has no body_json", ch.every((c) => !("body_json" in c)));
  check("chapter list has no body_text", ch.every((c) => !("body_text" in c)));
  const full = await dp.getChapterBySlug(s.id, ch[0].slug, { publishedOnly: true });
  check("single-chapter fetch still returns the body", !!full?.body_json && typeof full?.body_text === "string");
}

// 3. search (bn + en + author)
{
  const r1 = await dp.listStories({ q: "বর্ষা" });
  check("bangla search finds story", r1.stories.some((s) => s.slug === "borshar-chithi"));
  const r2 = await dp.listStories({ q: "dhaka" });
  check("english search finds story", r2.stories.some((s) => s.slug === "a-map-of-old-dhaka"));
  const r3 = await dp.listStories({ q: "nusrat_rahman" });
  check("author search finds stories", r3.stories.length === 2);
  const r4 = await dp.listStories({ language: "bn" });
  check("language filter", r4.stories.every((s) => s.language === "bn") && r4.total === 2);
}

// 3b. featured stories (seed: first two published stories featured 1, 2)
{
  const picks = await dp.listAllFeatured();
  check("seed has 2 featured stories", picks.length === 2);
  check("seed featured positions are 1, 2", picks.map((s) => s.featured_position).join(",") === "1,2");
  const shelf = await dp.listFeaturedStories(4);
  check("shelf returns featured picks only (no backfill)", shelf.length === 2 && shelf.every((s) => s.featured_position != null));
  check("shelf starts with picks in order", shelf[0].id === picks[0].id && shelf[1].id === picks[1].id);
  check("shelf is all public", shelf.every((s) => s.status === "ongoing" || s.status === "complete"));
  const feat = await dp.listStories({ sort: "featured" });
  check("featured sort returns picks in order, no fill", feat.stories.length === 2 && feat.stories[0].id === picks[0].id && feat.stories[1].id === picks[1].id);

  // moderator: feature a third story, swap it to first, then unfeature
  await dp.signIn("moderator@golpoghor.demo", "golpoghor-demo-2026");
  const pub = await dp.listStories({});
  const third = pub.stories.find((s) => !picks.some((p) => p.id === s.id));
  await dp.setFeaturedPosition(third.id, 3);
  let after = await dp.listAllFeatured();
  check("featuring appends at position 3", after.length === 3 && after[2].id === third.id);
  await dp.setFeaturedPosition(third.id, 1);
  await dp.setFeaturedPosition(picks[0].id, 3);
  after = await dp.listAllFeatured();
  check("swap moves third story first", after[0].id === third.id && after[2].id === picks[0].id);
  await dp.setFeaturedPosition(third.id, null);
  after = await dp.listAllFeatured();
  check("unfeature removes from list", after.length === 2 && !after.some((s) => s.id === third.id));
  await dp.signOut();

  // author cannot feature (demo mirror of the DB guard trigger)
  await dp.signIn("tanvir@golpoghor.demo", "golpoghor-demo-2026");
  let blocked = false;
  try { await dp.setFeaturedPosition(third.id, 1); } catch (e) { blocked = e?.code === "notAllowed"; }
  check("author cannot feature (guard)", blocked);
  await dp.signOut();
}

// 3c. curated shelves (Phase 3b)
{
  let shelves = await dp.listCuratedShelves();
  check("no curated shelves at seed", shelves.length === 0);
  await dp.signIn("moderator@golpoghor.demo", "golpoghor-demo-2026");
  const pub = await dp.listStories({});
  const [a, b] = pub.stories;
  const shelf = await dp.createShelf("Editor's picks", "vertical");
  check("shelf created at position 1, vertical", shelf.position === 1 && shelf.layout === "vertical" && shelf.stories.length === 0);
  await dp.addShelfItem(shelf.id, a.id);
  await dp.addShelfItem(shelf.id, b.id);
  await dp.addShelfItem(shelf.id, a.id);
  shelves = await dp.listCuratedShelves();
  check("items append in order, duplicate ignored", shelves[0].stories.length === 2 && shelves[0].stories[0].id === a.id && shelves[0].stories[1].id === b.id);
  await dp.setShelfItemPosition(shelf.id, b.id, 1);
  await dp.setShelfItemPosition(shelf.id, a.id, 2);
  shelves = await dp.listCuratedShelves();
  check("item swap reorders", shelves[0].stories[0].id === b.id && shelves[0].stories[1].id === a.id);
  await dp.removeShelfItem(shelf.id, b.id);
  shelves = await dp.listCuratedShelves();
  check("item removal leaves the rest", shelves[0].stories.length === 1 && shelves[0].stories[0].id === a.id);
  await dp.updateShelf(shelf.id, { name: "Renamed", layout: "horizontal" });
  shelves = await dp.listCuratedShelves();
  check("rename + relayout apply", shelves[0].name === "Renamed" && shelves[0].layout === "horizontal");
  const second = await dp.createShelf("Second", "horizontal");
  check("second shelf at position 2", second.position === 2);
  await dp.updateShelf(second.id, { position: 1 });
  await dp.updateShelf(shelf.id, { position: 2 });
  shelves = await dp.listCuratedShelves();
  check("shelf swap reorders", shelves[0].id === second.id && shelves[1].id === shelf.id);
  await dp.deleteShelf(second.id);
  shelves = await dp.listCuratedShelves();
  check("shelf delete removes it (items cascade)", shelves.length === 1 && shelves[0].id === shelf.id);
  await dp.signOut();
  await dp.signIn("tanvir@golpoghor.demo", "golpoghor-demo-2026");
  let blocked = false;
  try { await dp.createShelf("Nope", "horizontal"); } catch (e) { blocked = e?.code === "notAllowed"; }
  check("author cannot create shelves (guard)", blocked);
  await dp.signOut();
}

// 3d. shelf pages (slug + tagline)
{
  await dp.signIn("moderator@golpoghor.demo", "golpoghor-demo-2026");
  const first = await dp.createShelf("My Picks", "horizontal", "A line about this shelf");
  check("slug derived from name, tagline stored", first.slug === "my-picks" && first.tagline === "A line about this shelf");
  const dup = await dp.createShelf("My Picks", "vertical");
  check("duplicate name de-dupes slug", dup.slug === "my-picks-2");
  const found = await dp.getShelfBySlug("my-picks");
  check("getShelfBySlug finds by slug", !!found && found.id === first.id);
  check("getShelfBySlug misses unknown", (await dp.getShelfBySlug("no-such-shelf")) === null);
  await dp.updateShelf(first.id, { name: "Renamed Picks", tagline: "New line" });
  const after = await dp.getShelfBySlug("my-picks");
  check("rename keeps slug, updates tagline", !!after && after.name === "Renamed Picks" && after.tagline === "New line");
  await dp.signOut();
}

// 3f. finished stories (Library Finished shelf)
{
  await dp.signIn("tanvir@golpoghor.demo", "golpoghor-demo-2026");
  const s = (await dp.listStories({ q: "বর্ষার চিঠি" })).stories[0];
  check("finished starts unmarked", (await dp.isFinished(s.id)) === false);
  check("toggleFinished marks", (await dp.toggleFinished(s.id)) === true);
  check("finished list contains story", (await dp.getFinishedStories()).some((x) => x.id === s.id));
  await dp.saveProgress(s.id, null, { scrollRatio: 0.5, blockIndex: 0, blockOffset: 0 });
  check("finished story leaves in-progress", !(await dp.getInProgressStories()).some((x) => x.story.id === s.id));
  check("toggleFinished unmarks", (await dp.toggleFinished(s.id)) === false);
  check("finished list empty after unmark", (await dp.getFinishedStories()).length === 0);
  check("unmarked story returns to in-progress", (await dp.getInProgressStories()).some((x) => x.story.id === s.id));
  await dp.signOut();
  check("guests see no finished mark", (await dp.isFinished(s.id)) === false);
}

// 3g. finished chapters (Contents ticks + auto story finish)
{
  await dp.signIn("tanvir@golpoghor.demo", "golpoghor-demo-2026");
  const s = (await dp.listStories({ q: "বর্ষার চিঠি" })).stories[0];
  const chs = await dp.listChapters(s.id, { publishedOnly: true });
  check("finished chapters start empty", (await dp.getFinishedChapterIds(s.id)).length === 0);
  check("mark one chapter", (await dp.setChapterFinished(s.id, chs[0].id, true)) === true);
  check("chapter id recorded", (await dp.getFinishedChapterIds(s.id)).includes(chs[0].id));
  check("story not finished until all chapters done", (await dp.isFinished(s.id)) === false);
  await dp.saveProgress(s.id, chs[0].id, { scrollRatio: 0.5, blockIndex: 0, blockOffset: 0 });
  for (const c of chs.slice(1)) await dp.setChapterFinished(s.id, c.id, true);
  check("all chapters finished auto-finishes story", (await dp.isFinished(s.id)) === true);
  check("auto-finished story in Finished shelf", (await dp.getFinishedStories()).some((x) => x.id === s.id));
  check("auto-finished story leaves in-progress", !(await dp.getInProgressStories()).some((x) => x.story.id === s.id));
  await dp.setChapterFinished(s.id, chs[0].id, false);
  check("unmarking a chapter clears the auto story mark", (await dp.isFinished(s.id)) === false);
  check("story returns to in-progress after chapter unmark", (await dp.getInProgressStories()).some((x) => x.story.id === s.id));
  check("manual story mark survives chapter unmark", (await dp.toggleFinished(s.id)) === true && (await dp.setChapterFinished(s.id, chs[0].id, false)) === false && (await dp.isFinished(s.id)) === true);
  await dp.healAutoFinished(s.id);
  check("heal never removes a manual mark", (await dp.isFinished(s.id)) === true);
  await dp.toggleFinished(s.id);
  await dp.signOut();
  check("guests see no finished chapters", (await dp.getFinishedChapterIds(s.id)).length === 0);
}

// 3e. author suggestions
{
  const hits = await dp.searchAuthors("nusrat");
  check("author search matches username/display name", hits.some((p) => p.username === "nusrat_rahman"));
  check("author search caps at 5", (await dp.searchAuthors("a")).length <= 5);
  check("author search empty on blank", (await dp.searchAuthors("  ")).length === 0);
}

// 4. signup + signin
{
  await dp.signUp({ email: "test@example.com", password: "secret12", username: "test_author", displayName: "Test Author" });
  const sess = await dp.getSession();
  check("signup creates session", !!sess?.user?.id);
  const prof = await dp.getProfile(sess.user.id);
  check("profile created with reader role", prof?.role === "reader" && prof?.username === "test_author");
  await dp.signOut();
  check("signout clears session", (await dp.getSession()) === null);
  await dp.signIn("test@example.com", "secret12");
  check("signin works", !!(await dp.getSession()));
  let failed = false;
  try { await dp.signIn("test@example.com", "wrong"); } catch { failed = true; }
  check("wrong password rejected", failed);
}

// 5. authoring: story -> chapter -> autosave -> publish
let storyId, chapterId;
{
  const story = await dp.createStory({
    title: "আমার প্রথম গল্প",
    summary: "একটি পরীক্ষামূলক গল্প।",
    language: "bn",
    genre: "ছোটগল্প",
    tags: ["পরীক্ষা"],
  });
  storyId = story.id;
  check("story created as draft", story.status === "draft" && story.slug === "আমার-প্রথম-গল্প");
  const mine = await dp.listStories({ includeDrafts: true });
  check("dashboard lists own draft", mine.stories.some((s) => s.id === storyId));
  const pub = await dp.listStories({});
  check("draft invisible publicly", !pub.stories.some((s) => s.id === storyId));

  const ch = await dp.createChapter(storyId, {
    title: "প্রথম অধ্যায়",
    body: paragraphsToDoc(["বৃষ্টি পড়ছে। জানালার কাচে ফোঁটা ফোঁটা জল।", "মিশ্র text with English words।"]),
  });
  chapterId = ch.id;
  check("chapter created as draft, position 0", ch.status === "draft" && ch.position === 0);
  check("word count computed", ch.word_count > 5);

  // autosave update (simulates editor debounce save)
  const updated = await dp.updateChapter(chapterId, {
    body: paragraphsToDoc(["বৃষ্টি পড়ছে। জানালার কাচে ফোঁটা ফোঁটা জল।", "নতুন লাইন যোগ হলো।"]),
  });
  check("autosave updates body_text", updated.body_text.includes("নতুন লাইন"));

  const published = await dp.updateChapter(chapterId, { status: "published" });
  check("chapter published", published.status === "published" && !!published.published_at);
  await dp.updateStory(storyId, { status: "ongoing" });
  const live = await dp.getStory(storyId);
  check("story published", live?.status === "ongoing");
  const pub2 = await dp.listStories({ q: "আমার প্রথম গল্প" });
  check("published story publicly visible", pub2.stories.some((s) => s.id === storyId));
}

// 6. reading: progress, reading list, like, follow, comment
{
  await dp.saveProgress(storyId, chapterId, { scrollRatio: 0.42, blockIndex: 7, blockOffset: 0.25 });
  const prog = await dp.getProgress(storyId);
  check("progress saved", prog?.chapter_id === chapterId && Math.abs((prog?.scroll_ratio ?? 0) - 0.42) < 1e-9);
  check("progress anchor saved", prog?.block_index === 7 && Math.abs((prog?.block_offset ?? 0) - 0.25) < 1e-9);
  const inprog = await dp.getInProgressStories();
  check("in-progress lists story", inprog.some((x) => x.story.id === storyId));

  check("reading list toggle on", (await dp.toggleReadingList(storyId)) === true);
  check("in reading list", await dp.isInReadingList(storyId));
  const rl = await dp.getReadingList();
  check("reading list returns story", rl.some((s) => s.id === storyId));
  check("reading list toggle off", (await dp.toggleReadingList(storyId)) === false);

  check("like toggle on", (await dp.toggleLike(storyId)) === true);
  check("like count 1", (await dp.getLikeCount(storyId)) === 1);

  const nusrat = await dp.getProfileByUsername("nusrat_rahman");
  check("follow toggle on", (await dp.toggleFollow(nusrat.id)) === true);
  check("follower count 1", (await dp.getFollowerCount(nusrat.id)) === 1);
  const following = await dp.getFollowing((await dp.getSession()).user.id);
  check("following list includes nusrat", following.some((p) => p.id === nusrat.id));
  let selfFail = false;
  try { await dp.toggleFollow((await dp.getSession()).user.id); } catch { selfFail = true; }
  check("self-follow rejected", selfFail);

  const comment = await dp.createComment(chapterId, "চমৎকার লেখা! Loved the rain imagery।");
  check("comment created", comment.body.includes("চমৎকার"));
  const comments = await dp.listComments(chapterId);
  check("comment listed", comments.length === 1);
  await dp.deleteComment(comment.id);
  check("comment deleted", (await dp.listComments(chapterId)).length === 0);
}

// 7. reports + moderation (as moderator)
{
  const me = (await dp.getSession()).user.id;
  const rep = await dp.createReport("story", storyId, "test reason", "details here");
  check("report filed", rep.status === "open");
  let blocked = false;
  try { await dp.listReports(); } catch { blocked = true; }
  check("non-moderator cannot list reports", blocked);

  await dp.signOut();
  await dp.signIn("moderator@golpoghor.demo", "golpoghor-demo-2026");
  const queue = await dp.listReports("open");
  check("moderator sees report", queue.some((r) => r.id === rep.id));
  const target = await dp.resolveReportTarget("story", storyId);
  check("target resolves with url", !!target?.url?.includes("/stories/"));
  await dp.updateReport(rep.id, "in_review");
  await dp.moderateStory(storyId, "hidden");
  const hidden = await dp.getStory(storyId);
  check("story hidden", hidden?.status === "hidden");
  const events = await dp.listModerationEvents("story", storyId);
  check("audit event logged", events.some((e) => e.action === "hide_story"));
  await dp.moderateStory(storyId, "ongoing");
  await dp.updateReport(rep.id, "resolved");
  check("report resolved", (await dp.listReports("resolved")).some((r) => r.id === rep.id));

  // privilege: moderator cannot self-promote, author cannot moderate
  await dp.signOut();
  await dp.signIn("test@example.com", "secret12");
  let modBlocked = false;
  try { await dp.moderateStory(storyId, "hidden"); } catch { modBlocked = true; }
  check("author cannot moderate", modBlocked);
  const ownStory = await dp.getStory(storyId);
  check("author still owns story", ownStory?.author_id === me);
}

// 8. cross-user isolation: another user cannot edit the story
{
  await dp.signOut();
  await dp.signUp({ email: "intruder@example.com", password: "secret12", username: "intruder", displayName: "Intruder" });
  let blocked = false;
  try { await dp.updateStory(storyId, { title: "Hacked" }); } catch { blocked = true; }
  check("non-owner cannot edit story", blocked);
  blocked = false;
  try { await dp.deleteChapter(chapterId); } catch { blocked = true; }
  check("non-owner cannot delete chapter", blocked);
  const s = await dp.getStoryBySlug("test_author", "আমার-প্রথম-গল্প");
  check("public slug lookup works", s?.id === storyId);
}

// 9. restore controls
{
  await dp.signOut();
  await dp.signIn("moderator@golpoghor.demo", "golpoghor-demo-2026");
  await dp.moderateStory(storyId, "hidden");
  check("story hidden again", (await dp.getStory(storyId))?.status === "hidden");
  await dp.restoreStory(storyId);
  check("story restored to pre-hide status", (await dp.getStory(storyId))?.status === "ongoing");
  check("restore event logged", (await dp.listModerationEvents("story", storyId)).some((e) => e.action === "restore_story"));
  let fail = false;
  try { await dp.restoreStory(storyId); } catch { fail = true; }
  check("restore non-hidden rejected", fail);
  fail = false;
  try { await dp.restoreChapter("00000000-0000-0000-0000-000000000000"); } catch { fail = true; }
  check("restore missing chapter rejected", fail);

  await dp.moderateChapter(chapterId, "hidden");
  check("chapter hidden", (await dp.resolveReportTarget("chapter", chapterId))?.status === "hidden");
  await dp.restoreChapter(chapterId);
  check("chapter restored to published", (await dp.resolveReportTarget("chapter", chapterId))?.status === "published");

  // comment hide + restore
  await dp.signOut();
  await dp.signIn("intruder@example.com", "secret12");
  const cm = await dp.createComment(chapterId, "restore me");
  await dp.signOut();
  await dp.signIn("moderator@golpoghor.demo", "golpoghor-demo-2026");
  await dp.moderateComment(cm.id, "hidden");
  check("comment hidden", (await dp.resolveReportTarget("comment", cm.id))?.status === "hidden");
  await dp.restoreComment(cm.id);
  check("comment restored to visible", (await dp.resolveReportTarget("comment", cm.id))?.status === "visible");
  // non-moderator cannot restore
  await dp.signOut();
  await dp.signIn("intruder@example.com", "secret12");
  fail = false;
  try { await dp.restoreComment(cm.id); } catch { fail = true; }
  check("non-moderator cannot restore", fail);
}

// 10. appeals
let appealId;
{
  // moderator hides the author's chapter; author appeals
  await dp.signOut();
  await dp.signIn("moderator@golpoghor.demo", "golpoghor-demo-2026");
  await dp.moderateChapter(chapterId, "hidden");
  await dp.signOut();
  await dp.signIn("test@example.com", "secret12");
  const ap = await dp.createAppeal("chapter", chapterId, "এটি ভুল করে লুকানো হয়েছে।");
  appealId = ap.id;
  check("appeal created pending", ap.status === "pending");
  let fail = false;
  try { await dp.createAppeal("chapter", chapterId, "again"); } catch { fail = true; }
  check("duplicate pending appeal rejected", fail);
  fail = false;
  try { await dp.createAppeal("story", storyId, "not hidden"); } catch { fail = true; }
  check("appeal of visible content rejected", fail);
  const mine = await dp.listMyAppeals();
  check("writer sees own appeal", mine.some((a) => a.id === appealId));
  // non-owner cannot appeal
  await dp.signOut();
  await dp.signIn("intruder@example.com", "secret12");
  fail = false;
  try { await dp.createAppeal("chapter", chapterId, "not mine"); } catch { fail = true; }
  check("non-owner appeal rejected", fail);
  fail = false;
  try { await dp.listAppeals(); } catch { fail = true; }
  check("non-moderator cannot list appeals", fail);

  // moderator decides
  await dp.signOut();
  await dp.signIn("moderator@golpoghor.demo", "golpoghor-demo-2026");
  check("moderator sees pending appeal", (await dp.listAppeals("pending")).some((a) => a.id === appealId));
  const decided = await dp.decideAppeal(appealId, "approved", "ঠিক আছে, ফিরিয়ে আনছি।");
  check("appeal approved with note", decided.status === "approved" && decided.decision_note.includes("ঠিক আছে"));
  check("appeal decision audited", (await dp.listModerationEvents("chapter", chapterId)).some((e) => e.action === "appeal_approved"));
  // approving auto-restores (the takedown was wrong) — Round 1 fix
  check("content restored after approval", (await dp.resolveReportTarget("chapter", chapterId))?.status === "published");
  // manual restore still works (queue RestoreButton path)
  await dp.moderateChapter(chapterId, "hidden");
  await dp.restoreChapter(chapterId);
  check("moderator restores manually", (await dp.resolveReportTarget("chapter", chapterId))?.status === "published");
  // writer sees the decision
  await dp.signOut();
  await dp.signIn("test@example.com", "secret12");
  check("writer sees decision", (await dp.listMyAppeals()).some((a) => a.id === appealId && a.status === "approved"));
}

// 11. notifications
{
  // follow author -> new chapter notification
  await dp.signOut();
  await dp.signIn("intruder@example.com", "secret12");
  const author = await dp.getProfileByUsername("test_author");
  await dp.toggleFollow(author.id);
  await dp.signOut();
  await dp.signIn("test@example.com", "secret12");
  const ch2 = await dp.createChapter(storyId, { title: "দ্বিতীয় অধ্যায়", body: { type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: "আরও গল্প।" }] }] } });
  await dp.updateChapter(ch2.id, { status: "published" });
  await dp.signOut();
  await dp.signIn("intruder@example.com", "secret12");
  const notifs = await dp.listNotifications();
  check("follower notified of new chapter", notifs.some((n) => n.type === "new_chapter" && n.data.chapterTitle === "দ্বিতীয় অধ্যায়"));
  check("notification links to chapter", notifs.some((n) => n.type === "new_chapter" && (n.link ?? "").includes(ch2.slug)));
  check("unread count > 0", (await dp.getUnreadNotificationCount()) > 0);
  const first = notifs.find((n) => n.type === "new_chapter");
  await dp.markNotificationRead(first.id, true);
  check("mark read works", (await dp.listNotifications({ unreadOnly: true })).every((n) => n.id !== first.id));
  await dp.markAllNotificationsRead();
  check("mark all read works", (await dp.getUnreadNotificationCount()) === 0);

  // opt-out respected
  await dp.updateNotificationPrefs({ new_chapter: false });
  await dp.signOut();
  await dp.signIn("test@example.com", "secret12");
  const ch3 = await dp.createChapter(storyId, { title: "তৃতীয় অধ্যায়", body: { type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: "শেষ।" }] }] } });
  await dp.updateChapter(ch3.id, { status: "published" });
  await dp.signOut();
  await dp.signIn("intruder@example.com", "secret12");
  check("opt-out suppresses notification", !(await dp.listNotifications()).some((n) => n.type === "new_chapter" && n.data.chapterTitle === "তৃতীয় অধ্যায়"));
  await dp.updateNotificationPrefs({ new_chapter: true });

  // report -> moderator notified; resolve -> reporter notified
  const rep2 = await dp.createReport("chapter", ch3.id, "test", "");
  await dp.signOut();
  await dp.signIn("moderator@golpoghor.demo", "golpoghor-demo-2026");
  check("moderator notified of report", (await dp.listNotifications()).some((n) => n.type === "report_received"));
  await dp.updateReport(rep2.id, "resolved");
  await dp.signOut();
  await dp.signIn("intruder@example.com", "secret12");
  check("reporter notified of resolution", (await dp.listNotifications()).some((n) => n.type === "report_update" && n.data.status === "resolved"));

  // hide -> author notified; appeal -> moderator + writer notified
  await dp.signOut();
  await dp.signIn("moderator@golpoghor.demo", "golpoghor-demo-2026");
  await dp.moderateChapter(ch3.id, "hidden");
  await dp.signOut();
  await dp.signIn("test@example.com", "secret12");
  check("author notified of hide", (await dp.listNotifications()).some((n) => n.type === "content_hidden"));
  const ap2 = await dp.createAppeal("chapter", ch3.id, "please review");
  await dp.signOut();
  await dp.signIn("moderator@golpoghor.demo", "golpoghor-demo-2026");
  check("moderator notified of appeal", (await dp.listNotifications()).some((n) => n.type === "appeal_submitted"));
  await dp.decideAppeal(ap2.id, "declined", "not this time");
  await dp.signOut();
  await dp.signIn("test@example.com", "secret12");
  const dec = (await dp.listNotifications()).find((n) => n.type === "appeal_decision");
  check("writer notified of appeal decision", !!dec && dec.data.decision === "declined");
  // cannot notify someone else's inbox
  let fail = false;
  try { await dp.markNotificationRead("00000000-0000-0000-0000-000000000000", true); } catch { fail = true; }
  check("cannot mark missing notification", fail);

  // admin message: moderator sends free text to one user; recipient sees it
  await dp.signOut();
  await dp.signIn("moderator@golpoghor.demo", "golpoghor-demo-2026");
  await dp.sendAdminMessage("test_author", "Hello from the founder", "Welcome to GolpoNeer.", null);
  await dp.signOut();
  await dp.signIn("test@example.com", "secret12");
  const adminMsg = (await dp.listNotifications()).find((n) => n.type === "admin_message");
  check("admin message delivered", !!adminMsg && adminMsg.data.title === "Hello from the founder" && adminMsg.data.body === "Welcome to GolpoNeer.");
  // unknown username refused
  await dp.signOut();
  await dp.signIn("moderator@golpoghor.demo", "golpoghor-demo-2026");
  let msgFail = false;
  try { await dp.sendAdminMessage("no_such_user", "Hi", "Hello"); } catch { msgFail = true; }
  check("admin message to unknown user refused", msgFail);
}


// ---------------------------------------------------------------- views
{
  // author = test@example.com, reader = intruder, moderator as needed
  await dp.signOut();
  await dp.signIn("test@example.com", "secret12");
  const me = (await dp.getSession()).user.id;
  const { stories } = await dp.listStories({ limit: 5 });
  const target = stories.find((x) => x.author_id !== me);
  check("view test story exists", !!target);

  // guest (signed out) without an id is not tracked (anon id required)
  await dp.signOut();
  check("guest view not counted", (await dp.recordStoryView(target.id)) === false);

  // another signed-in reader counts once per day
  await dp.signIn("intruder@example.com", "secret12");
  const before = target.view_count;
  check("reader view counted", (await dp.recordStoryView(target.id)) === true);
  const after = (await dp.getStoryBySlug(target.author.username, target.slug)).view_count;
  check("view_count incremented by 1", after === before + 1);

  // same-day repeat does not inflate
  check("repeat view same day not counted", (await dp.recordStoryView(target.id)) === false);
  const after2 = (await dp.getStoryBySlug(target.author.username, target.slug)).view_count;
  check("view_count unchanged on repeat", after2 === after);

  // author viewing own story does not count
  await dp.signOut();
  await dp.signIn("test@example.com", "secret12");
  const mine = (await dp.listStories({ limit: 50, includeDrafts: true })).stories.find((x) => x.author_id === me && (x.status === "ongoing" || x.status === "complete"));
  if (mine) {
    check("self view not counted", (await dp.recordStoryView(mine.id)) === false);
  } else {
    check("self view story present", false);
  }

  // draft stories never count, even for non-authors (called directly by id)
  const myDraft = await dp.createStory({ title: "Draft only", slug: "draft-only-x", summary: "t", language: "en", genre: "general", tags: [], content_notice: "" });
  check("draft view not counted", (await dp.recordStoryView(myDraft.id)) === false);

  // most_viewed sorts by view_count desc, only public stories
  const mv = await dp.listStories({ sort: "most_viewed", limit: 50 });
  check("most_viewed only public", mv.stories.every((x) => x.status === "ongoing" || x.status === "complete"));
  const counts = mv.stories.map((x) => x.view_count);
  check("most_viewed sorted desc", counts.every((c, i) => i === 0 || counts[i - 1] >= c));
  check("most_viewed puts viewed story first", (() => {
    // deterministic: every story ahead of target must have >= its count
    const tCount = (mv.stories.find((x) => x.id === target.id) ?? { view_count: -1 }).view_count;
    const idx = mv.stories.findIndex((x) => x.id === target.id);
    return idx >= 0 && mv.stories.slice(0, idx).every((x) => x.view_count >= tCount);
  })());
}

// ---------------------------------------------------------------- views Phase 1: anonymous + chapter views + score
{
  const ANON = "11111111-2222-3333-4444-555555555555";
  await dp.signOut();
  await dp.signIn("test@example.com", "secret12");
  const story = await dp.createStory({ title: "View Score Tale", slug: "view-score-tale", summary: "t", language: "en", genre: "general", tags: [], content_notice: "" });
  const chIds = [];
  for (let i = 1; i <= 3; i++) {
    const ch = await dp.createChapter(story.id, { title: `Ch ${i}`, body: paragraphsToDoc([`Chapter ${i} body.`]) });
    await dp.updateChapter(ch.id, { status: "published" });
    chIds.push(ch.id);
  }
  await dp.updateStory(story.id, { status: "ongoing" });
  await dp.signOut();

  // guest without an id, or with a malformed id, is not tracked
  check("anon view without id not counted", (await dp.recordStoryView(story.id)) === false);
  check("anon view with malformed id not counted", (await dp.recordStoryView(story.id, "not-a-uuid")) === false);
  // guest with an anon id counts once per story per day, once per chapter per day
  check("anon story view counted", (await dp.recordStoryView(story.id, ANON)) === true);
  check("anon story view repeat not counted", (await dp.recordStoryView(story.id, ANON)) === false);
  check("anon chapter view counted", (await dp.recordChapterView(chIds[0], ANON)) === true);
  check("anon chapter view repeat not counted", (await dp.recordChapterView(chIds[0], ANON)) === false);
  // score (Phase 2 blend, read-through 0): 1 reader, 1/3 chapters -> depth = 0.4*(1/3) + 0.3*(1/4); score = 1*(0.5 + 0.5*depth)
  const scored = (await dp.listStories({ q: "View Score Tale" })).stories[0];
  check("score after 1 reader 1/3 chapters", Math.abs((scored.popularity_score ?? -1) - 0.6041666666666666) < 1e-9);
  check("story view_count is 1 after anon view", scored.view_count === 1);

  // signed-in reader passing the SAME anon uuid still counts (u: key != a: key)
  await dp.signIn("tanvir@golpoghor.demo", "golpoghor-demo-2026");
  check("signed-in view with anon uuid counted under account key", (await dp.recordStoryView(story.id, ANON)) === true);
  check("signed-in chapter view counted", (await dp.recordChapterView(chIds[1], ANON)) === true);
  // now 2 readers, each 1/3 chapters -> score doubles (read-through still 0)
  const scored2 = (await dp.listStories({ q: "View Score Tale" })).stories[0];
  check("score after 2 readers 1/3 chapters each", Math.abs((scored2.popularity_score ?? -1) - 1.2083333333333333) < 1e-9);

  // author self-view excluded even when an anon id is supplied
  await dp.signOut();
  await dp.signIn("test@example.com", "secret12");
  check("author story self-view not counted even with anon id", (await dp.recordStoryView(story.id, ANON)) === false);
  check("author chapter self-view not counted even with anon id", (await dp.recordChapterView(chIds[2], ANON)) === false);
  await dp.signOut();

  // popular sort orders by score desc (viewed story first; seed stories score 0)
  const pop = await dp.listStories({ sort: "popular", limit: 50 });
  check("popular sort puts viewed story first", pop.stories[0].id === story.id);
  const pops = pop.stories.map((x) => x.popularity_score ?? 0);
  check("popular sorted desc", pops.every((v, i) => i === 0 || pops[i - 1] >= v));

  // uppercase anon id canonicalizes to lowercase (Postgres casts uuid::text lowercase)
  const UPPER = "AAAAAAAA-BBBB-CCCC-DDDD-EEEEEEEEEEEE";
  check("uppercase anon id counts", (await dp.recordStoryView(story.id, UPPER)) === true);
  check("lowercase same id dedups (canonicalized)", (await dp.recordStoryView(story.id, UPPER.toLowerCase())) === false);

  // fallback id is stable within a session when localStorage throws
  const origGet = globalThis.localStorage.getItem;
  globalThis.localStorage.getItem = () => { throw new Error("no storage"); };
  const f1 = utils.getAnonViewerId();
  const f2 = utils.getAnonViewerId();
  globalThis.localStorage.getItem = origGet;
  check("anon fallback id stable within session", f1 === f2 && /^[0-9a-f-]{36}$/i.test(f1));
}

// ---------------------------------------------------------------- views Phase 2: dwell tracking
{
  const ANON2 = "22222222-3333-4444-5555-666666666666";
  const ANON3 = "33333333-4444-5555-6666-777777777777";
  const words220 = Array(220).fill("word").join(" ");
  await dp.signOut();
  await dp.signIn("test@example.com", "secret12");
  // Story with 3 long chapters (220 words each -> expected 60s, cap 90s).
  const story = await dp.createStory({ title: "Dwell Tale", slug: "dwell-tale", summary: "t", language: "en", genre: "general", tags: [], content_notice: "" });
  const chIds = [];
  for (let i = 1; i <= 3; i++) {
    const ch = await dp.createChapter(story.id, { title: `Ch ${i}`, body: paragraphsToDoc([words220]) });
    await dp.updateChapter(ch.id, { status: "published" });
    chIds.push(ch.id);
  }
  await dp.updateStory(story.id, { status: "ongoing" });
  // Tiny story: 1 chapter of 1 word (expected 0.27s, cap ceil = 1s).
  const tiny = await dp.createStory({ title: "Tiny Tale", slug: "tiny-tale", summary: "t", language: "en", genre: "general", tags: [], content_notice: "" });
  const tinyCh = await dp.createChapter(tiny.id, { title: "Only", body: paragraphsToDoc(["Hi."]) });
  await dp.updateChapter(tinyCh.id, { status: "published" });
  await dp.updateStory(tiny.id, { status: "ongoing" });
  await dp.signOut();

  // Dwell implies a view row but never bumps view_count.
  check("dwell without prior view counts", (await dp.recordChapterDwell(chIds[0], 30, ANON2)) === true);
  const dwellStory = (await dp.listStories({ q: "Dwell Tale" })).stories[0];
  check("dwell does not bump view_count", dwellStory.view_count === 0);
  // Accumulate to the 90s cap, then further dwell returns false.
  check("dwell second 30s counts", (await dp.recordChapterDwell(chIds[0], 30, ANON2)) === true);
  check("dwell third 30s counts (hits cap)", (await dp.recordChapterDwell(chIds[0], 30, ANON2)) === true);
  check("dwell past cap returns false", (await dp.recordChapterDwell(chIds[0], 30, ANON2)) === false);
  check("dwell zero seconds returns false", (await dp.recordChapterDwell(chIds[0], 0, ANON2)) === false);
  check("dwell negative seconds returns false", (await dp.recordChapterDwell(chIds[0], -5, ANON2)) === false);
  // Score: story view + 1 chapter fully dwelled -> depth = 0.4/3 + 0.3/4 + 0.3*1.0
  await dp.recordStoryView(story.id, ANON2);
  const scored = (await dp.listStories({ q: "Dwell Tale" })).stories[0];
  check("score with full read-through", Math.abs((scored.popularity_score ?? -1) - 0.7541666666666666) < 1e-9);

  // Tiny chapter reaches read-through 1.0 despite sub-second expected time.
  await dp.recordStoryView(tiny.id, ANON2);
  check("tiny chapter dwell counts", (await dp.recordChapterDwell(tinyCh.id, 30, ANON2)) === true);
  const tinyScored = (await dp.listStories({ q: "Tiny Tale" })).stories[0];
  check("tiny chapter score (rt 1.0)", Math.abs((tinyScored.popularity_score ?? -1) - 0.8875) < 1e-9);

  // Author self-dwell excluded; draft chapter dwell excluded.
  await dp.signIn("test@example.com", "secret12");
  check("author self-dwell not counted", (await dp.recordChapterDwell(chIds[1], 30)) === false);
  const draft = await dp.createStory({ title: "Dwell Draft", slug: "dwell-draft", summary: "t", language: "en", genre: "general", tags: [], content_notice: "" });
  const draftCh = await dp.createChapter(draft.id, { title: "D", body: paragraphsToDoc([words220]) });
  await dp.signOut();
  check("draft chapter dwell not counted", (await dp.recordChapterDwell(draftCh.id, 30, ANON2)) === false);

  // 50-chapter daily cap: dwell cannot create a 51st chapter-view row.
  await dp.signIn("test@example.com", "secret12");
  const big = await dp.createStory({ title: "Big Tale", slug: "big-tale", summary: "t", language: "en", genre: "general", tags: [], content_notice: "" });
  const bigIds = [];
  for (let i = 1; i <= 51; i++) {
    const ch = await dp.createChapter(big.id, { title: `C ${i}`, body: paragraphsToDoc(["Some text here."]) });
    await dp.updateChapter(ch.id, { status: "published" });
    bigIds.push(ch.id);
  }
  await dp.updateStory(big.id, { status: "ongoing" });
  await dp.signOut();
  let viewed50 = true;
  for (let i = 0; i < 50; i++) viewed50 = (await dp.recordChapterView(bigIds[i], ANON3)) === true && viewed50;
  check("50 chapter views counted", viewed50);
  check("dwell cannot create 51st chapter row", (await dp.recordChapterDwell(bigIds[50], 30, ANON3)) === false);
  check("dwell on existing row still counts", (await dp.recordChapterDwell(bigIds[0], 30, ANON3)) === true);
  await dp.signOut();
}

// ------------------------------------------------- zero-chapter publish
{
  await dp.signOut();
  await dp.signIn("test@example.com", "secret12");
  const me = (await dp.getSession()).user.id;

  // 1. publishing a story with NO chapters is blocked in the data layer
  const s0 = await dp.createStory({ title: "No chapter story", slug: "no-chapter-story", summary: "t", language: "en", genre: "general", tags: [], content_notice: "" });
  let blocked = false;
  try { await dp.updateStory(s0.id, { status: "ongoing" }); } catch (e) { blocked = e.code === "noPublishedChapters"; }
  check("publish with zero chapters blocked", blocked);
  check("story stays draft", (await dp.getStory(s0.id)).status === "draft");
  check("zero-chapter story not public", !(await dp.listStories({ limit: 100 })).stories.some((x) => x.id === s0.id));
  check("zero-chapter story invisible to guests", (await dp.getStoryBySlug("test", "no-chapter-story")) === null);
  check("owner can still see own draft", !!(await dp.getStory(s0.id)));

  // 2. publishing with one published chapter succeeds
  const ch = await dp.createChapter(s0.id, { title: "Ch 1", slug: "ch-1" });
  await dp.updateChapter(ch.id, { title: "Ch 1", body: paragraphsToDoc(["hello"]), status: "published" });
  const pub = await dp.updateStory(s0.id, { status: "ongoing" });
  check("publish with one chapter works", pub.status === "ongoing");
  check("published story is public", (await dp.listStories({ limit: 100 })).stories.some((x) => x.id === s0.id));

  // 3. removing the last published chapter hides the story publicly
  await dp.updateChapter(ch.id, { status: "unpublished" });
  check("story gone from public list", !(await dp.listStories({ limit: 100 })).stories.some((x) => x.id === s0.id));
  check("story gone from public search", !(await dp.listStories({ q: "No chapter story", limit: 100 })).stories.some((x) => x.id === s0.id));
  check("story invisible to guests", (await dp.getStoryBySlug("test", "no-chapter-story")) === null);
  check("owner still sees it", !!(await dp.getStory(s0.id)));
  check("status stays ongoing (visibility is derived)", (await dp.getStory(s0.id)).status === "ongoing");

  // 4. moderator cannot restore a chapterless hidden story to public
  await dp.signOut();
  await dp.signIn("moderator@golpoghor.demo", "golpoghor-demo-2026");
  await dp.moderateStory(s0.id, "hidden");
  let restoreBlocked = false;
  try { await dp.restoreStory(s0.id); } catch (e) { restoreBlocked = e.code === "noPublishedChapters"; }
  check("restore of chapterless story blocked", restoreBlocked);

  // 5. moderator hiding the last published chapter removes it publicly
  await dp.signOut();
  await dp.signIn("test@example.com", "secret12");
  await dp.updateChapter(ch.id, { title: "Ch 1", body: paragraphsToDoc(["hello"]), status: "published" });
  await dp.signOut();
  await dp.signIn("moderator@golpoghor.demo", "golpoghor-demo-2026");
  await dp.restoreStory(s0.id); // chapter exists again -> restore works
  check("restore works with chapter", (await dp.listStories({ limit: 100 })).stories.some((x) => x.id === s0.id));
  await dp.moderateChapter(ch.id, "hidden");
  check("hidden last chapter -> story not public", !(await dp.listStories({ limit: 100 })).stories.some((x) => x.id === s0.id));
  // writer is told the story consequence
  await dp.signOut();
  await dp.signIn("test@example.com", "secret12");
  const hn = (await dp.listNotifications()).find((n) => n.type === "content_hidden" && n.data.targetType === "chapter");
  check("writer notified of chapter hide", !!hn);
  check("notification explains story now hidden", hn?.data.storyHidden === "true");
}

// 19. account self-service (V4-07): rename + reservation + cooldown,
// password change, and full deletion — mirroring the Postgres functions.
{
  const code = async (fn) => {
    try { await fn(); return null; } catch (e) { return e?.code ?? "threw"; }
  };
  await dp.signUp({ email: "renamer@example.com", password: "secret12", username: "rename_author", displayName: "Renamer" });
  const story = await dp.createStory({ title: "Rename Test Story", summary: "x", language: "en", genre: "Mystery", tags: [] });
  await dp.createChapter(story.id, { title: "One", body: paragraphsToDoc(["Some body text here."]) });
  await dp.signUp({ email: "other@example.com", password: "secret12", username: "other_handle", displayName: "Other" });
  await dp.signIn("renamer@example.com", "secret12");

  check("rename: invalid format refused", (await code(() => dp.changeUsername("Bad Name!"))) === "usernameInvalid");
  check("rename: own current name refused", (await code(() => dp.changeUsername("rename_author"))) === "usernameSame");
  check("rename: taken name refused", (await code(() => dp.changeUsername("other_handle"))) === "usernameTaken");
  check("rename: valid free name succeeds", (await code(() => dp.changeUsername("renamed_author"))) === null);
  check("old handle no longer resolves as a profile", (await dp.getProfileByUsername("rename_author")) === null);
  check("new handle resolves", (await dp.getProfileByUsername("renamed_author"))?.username === "renamed_author");
  check("old handle redirects to the new one", (await dp.resolveUsername("rename_author")) === "renamed_author");
  check("current handle needs no redirect", (await dp.resolveUsername("renamed_author")) === null);
  check("unknown handle has no redirect", (await dp.resolveUsername("nobody_here")) === null);
  check("rename: immediate second change hits the cooldown", (await code(() => dp.changeUsername("third_name"))) === "usernameCooldown");

  await dp.signIn("other@example.com", "secret12");
  check("rename: another user cannot take the reserved handle", (await code(() => dp.changeUsername("rename_author"))) === "usernameReserved");
  check("signup: a fresh account cannot take the reserved handle",
    (await code(() => dp.signUp({ email: "third@example.com", password: "secret12", username: "rename_author", displayName: "Third" }))) === "usernameReserved");

  // Backdate the cooldown in the stored DB and reload, as if 31 days passed.
  const raw = JSON.parse(store.get("golpoghor-demo-v1"));
  const prof = raw.profiles.find((p) => p.username === "renamed_author");
  prof.username_changed_at = new Date(Date.now() - 31 * 86400000).toISOString();
  store.set("golpoghor-demo-v1", JSON.stringify(raw));
  const dp2 = new DemoProvider();
  await dp2.signIn("renamer@example.com", "secret12");
  check("rename: owner reclaims their own old handle after cooldown", (await code(() => dp2.changeUsername("rename_author"))) === null);
  check("reclaim swaps the redirect", (await dp2.resolveUsername("renamed_author")) === "rename_author");

  check("password: change succeeds in session", (await code(() => dp2.updatePassword("newsecret1"))) === null);
  await dp2.signOut();
  check("password: old password no longer signs in", (await code(() => dp2.signIn("renamer@example.com", "secret12"))) === "signInFailed");
  await dp2.signIn("renamer@example.com", "newsecret1");
  check("password: new password signs in", !!(await dp2.getSession()));

  const authorId = (await dp2.getSession()).user.id;
  check("delete: story present before deletion", (await dp2.listStories({ authorId, includeDrafts: true })).stories.some((s) => s.id === story.id));
  await dp2.deleteAccount();
  check("delete: session cleared", (await dp2.getSession()) === null);
  check("delete: profile gone", (await dp2.getProfileByUsername("rename_author")) === null);
  await dp2.signIn("other@example.com", "secret12");
  check("delete: stories gone with the account", (await dp2.listStories({ authorId })).stories.length === 0);
  await dp2.signOut();
  check("delete: redirects removed with the account", (await dp2.resolveUsername("renamed_author")) === null);
  check("delete: sign-in no longer possible", (await code(() => dp2.signIn("renamer@example.com", "newsecret1"))) === "signInFailed");
  check("delete: other users untouched", (await dp2.getProfileByUsername("other_handle"))?.username === "other_handle");
}

// Story slug redirects: a rename records the old slug, and old slugs
// resolve to the current slug (mirroring the SQL trigger behaviour).
{
  await dp.signUp({ email: "slugger@example.com", password: "secret12", username: "slug_author", displayName: "Slugger" });
  const story = await dp.createStory({ title: "Slug Test Story", summary: "x", language: "en", genre: "Mystery", tags: [] });
  const authorId = (await dp.getSession()).user.id;
  const oldSlug = story.slug;
  check("slug redirect: no redirect before any rename", (await dp.resolveStorySlug(authorId, oldSlug)) === null);
  await dp.updateStory(story.id, { slug: "renamed-slug" });
  check("slug redirect: old slug resolves to the new slug", (await dp.resolveStorySlug(authorId, oldSlug)) === "renamed-slug");
  check("slug redirect: live story found at the new slug", (await dp.getStoryBySlug("slug_author", "renamed-slug"))?.id === story.id);
  check("slug redirect: old slug no longer resolves live", (await dp.getStoryBySlug("slug_author", oldSlug)) === null);
  await dp.updateStory(story.id, { slug: "second-slug" });
  check("slug redirect: first slug still resolves to the latest slug", (await dp.resolveStorySlug(authorId, oldSlug)) === "second-slug");
  check("slug redirect: intermediate slug resolves to the latest slug", (await dp.resolveStorySlug(authorId, "renamed-slug")) === "second-slug");
  check("slug redirect: unknown slug resolves to null", (await dp.resolveStorySlug(authorId, "never-existed")) === null);
  await dp.deleteStory(story.id);
  check("slug redirect: rows removed with the story", (await dp.resolveStorySlug(authorId, oldSlug)) === null);
}

// Slug re-take + rename-back (Argon Medium): claiming a slug clears its
// stale redirects, so a deleted previous owner never misdirects.
{
  await dp.signUp({ email: "retaker@example.com", password: "secret12", username: "retake_author", displayName: "Retaker" });
  const first = await dp.createStory({ title: "Monsoon", summary: "x", language: "en", genre: "Mystery", tags: [] });
  const authorId = (await dp.getSession()).user.id;
  await dp.updateStory(first.id, { slug: "monsoon-revised" });
  check("slug retake: old slug recorded", (await dp.resolveStorySlug(authorId, "monsoon")) === "monsoon-revised");
  const second = await dp.createStory({ title: "Monsoon", summary: "y", language: "en", genre: "Mystery", tags: [] });
  await dp.deleteStory(second.id);
  check("slug retake: deleted previous owner does not misdirect", (await dp.resolveStorySlug(authorId, "monsoon")) === null);
  await dp.updateStory(first.id, { slug: "monsoon" });
  check("slug rename-back: live story found at the reclaimed slug", (await dp.getStoryBySlug("retake_author", "monsoon"))?.id === first.id);
  check("slug rename-back: no self-redirect residue", (await dp.resolveStorySlug(authorId, "monsoon")) === null);
  check("slug rename-back: intermediate slug resolves to the live slug", (await dp.resolveStorySlug(authorId, "monsoon-revised")) === "monsoon");
}

// 20. write throttles (V4-17): rapid-fire comments/reports are refused
// after the per-hour limit, per user, mirroring the Postgres triggers.
{
  const code = async (fn) => {
    try { await fn(); return null; } catch (e) { return e?.code ?? "threw"; }
  };
  await dp.signUp({ email: "spammy@example.com", password: "secret12", username: "spammy", displayName: "Spammy" });
  const story = (await dp.listStories({ q: "বর্ষার চিঠি" })).stories[0];
  const chapter = (await dp.listChapters(story.id, { publishedOnly: true }))[0];
  let commentFails = 0;
  for (let i = 0; i < 30; i++) {
    if ((await code(() => dp.createComment(chapter.id, `comment ${i}`))) !== null) commentFails++;
  }
  check("throttle: 30 comments in an hour pass", commentFails === 0);
  check("throttle: the 31st comment is refused", (await code(() => dp.createComment(chapter.id, "one too many"))) === "rateLimited");
  let reportFails = 0;
  for (let i = 0; i < 10; i++) {
    if ((await code(() => dp.createReport("story", story.id, "spam", ""))) !== null) reportFails++;
  }
  check("throttle: 10 reports in an hour pass", reportFails === 0);
  check("throttle: the 11th report is refused", (await code(() => dp.createReport("story", story.id, "spam", ""))) === "rateLimited");
  await dp.signUp({ email: "calm@example.com", password: "secret12", username: "calm_user", displayName: "Calm" });
  check("throttle: another user is unaffected", (await code(() => dp.createComment(chapter.id, "hello"))) === null);
  await dp.signOut();
}

// 21. genre freeze (V4-14/D6): legacy English values group under the
// canonical taxonomy; filters accept either spelling.
{
  const code = async (fn) => {
    try { await fn(); return null; } catch (e) { return e?.code ?? "threw"; }
  };
  await dp.signUp({ email: "genre@example.com", password: "secret12", username: "genre_writer", displayName: "Genre Writer" });
  const st = await dp.createStory({ title: "Genre Grouping Tale", summary: "x", language: "en", genre: "Mystery", tags: [] });
  const ch = await dp.createChapter(st.id, { title: "One", body: paragraphsToDoc(["Mystery body text here."]) });
  await dp.updateChapter(ch.id, { status: "published" });
  await dp.updateStory(st.id, { status: "ongoing" });
  const genres = await dp.listGenres();
  check("genre: listGenres returns the canonical value", genres.includes("রহস্য"));
  check("genre: listGenres hides the legacy alias", !genres.includes("Mystery"));
  check("genre: filter by canonical finds the legacy story",
    (await dp.listStories({ genre: "রহস্য" })).stories.some((s) => s.id === st.id));
  check("genre: filter by legacy alias also finds it",
    (await dp.listStories({ genre: "Mystery" })).stories.some((s) => s.id === st.id));
  check("genre: unrelated genre filter excludes it",
    !(await dp.listStories({ genre: "হরর" })).stories.some((s) => s.id === st.id));
  await dp.signOut();
}

// 22. avatar upload (V4-22): demo stores a data URL as avatar_path and
// avatarUrl passes it through; type/size guards match the live provider.
{
  const code = async (fn) => {
    try { await fn(); return null; } catch (e) { return e?.code ?? "threw"; }
  };
  globalThis.FileReader = class {
    readAsDataURL() {
      this.result = "data:image/png;base64,iVBORw0KGgo=";
      this.onload?.();
    }
  };
  await dp.signUp({ email: "avatar@example.com", password: "secret12", username: "avatar_user", displayName: "Avatar User" });
  const me = (await dp.getSession()).user.id;
  const path = await dp.uploadAvatar({ type: "image/png", size: 2048 });
  check("avatar: upload returns a data URL in demo", typeof path === "string" && path.startsWith("data:image/png"));
  await dp.updateProfile(me, { avatar_path: path });
  check("avatar: profile carries the path", (await dp.getProfile(me))?.avatar_path === path);
  check("avatar: avatarUrl resolves the data URL", dp.avatarUrl(path) === path);
  check("avatar: avatarUrl of null is null", dp.avatarUrl(null) === null);
  check("avatar: non-image refused", (await code(() => dp.uploadAvatar({ type: "text/plain", size: 10 }))) === "generic");
  check("avatar: oversize refused", (await code(() => dp.uploadAvatar({ type: "image/png", size: 2 * 1024 * 1024 }))) === "generic");
  await dp.signOut();
}

// 23. keepsakes (V4-27a): private foundation — owner CRUD, snapshot
// attribution, K1 cap, readability gate, publish matrix, projection.
{
  const code = async (fn) => {
    try { await fn(); return null; } catch (e) { return e?.code ?? "threw"; }
  };
  await dp.signUp({ email: "keeper-author@example.com", password: "secret12", username: "keeper_author", displayName: "Keeper Author" });
  const st = await dp.createStory({ title: "Kept Tale", summary: "x", language: "en", genre: "general", tags: [] });
  const ch = await dp.createChapter(st.id, { title: "One", body: paragraphsToDoc(["A line worth keeping, and more."]) });
  await dp.updateChapter(ch.id, { status: "published" });
  await dp.updateStory(st.id, { status: "ongoing" });
  const st2 = await dp.createStory({ title: "Other Tale", summary: "x", language: "en", genre: "general", tags: [] });
  const ch2 = await dp.createChapter(st2.id, { title: "One", body: paragraphsToDoc(["Another story's line."]) });
  await dp.updateChapter(ch2.id, { status: "published" });
  await dp.updateStory(st2.id, { status: "ongoing" });
  const draft = await dp.createStory({ title: "Draft Tale", summary: "x", language: "en", genre: "general", tags: [] });
  await dp.signOut();
  await dp.signUp({ email: "keeper-reader@example.com", password: "secret12", username: "keeper_reader", displayName: "Keeper Reader" });
  check("keepsake: draft source is not readable to a reader",
    (await code(() => dp.createKeepsake({ storyId: draft.id, excerpt: "nope" }))) === "keepsakeSourceNotReadable");
  check("keepsake: empty excerpt refused",
    (await code(() => dp.createKeepsake({ storyId: st.id, excerpt: "  " }))) === "invalidInput");
  check("keepsake: 1001-char excerpt refused (K1)",
    (await code(() => dp.createKeepsake({ storyId: st.id, excerpt: "x".repeat(1001) }))) === "invalidInput");
  check("keepsake: unknown template refused",
    (await code(() => dp.createKeepsake({ storyId: st.id, excerpt: "ok", template: "nope" }))) === "invalidInput");
  check("keepsake: chapter from another story refused",
    (await code(() => dp.createKeepsake({ storyId: st.id, chapterId: ch2.id, excerpt: "ok" }))) === "invalidInput");
  const k = await dp.createKeepsake({ storyId: st.id, chapterId: ch.id, excerpt: "A line worth keeping", template: "midnight", echo: "It stayed with me." });
  check("keepsake: created private with snapshot title/author",
    k.visibility === "private" && k.source_title === "Kept Tale" && k.source_author_name === "Keeper Author");
  check("keepsake: projection hides private cards", (await dp.listPublicKeepsakes()).every((p) => p.id !== k.id));
  check("keepsake: publish from another author's uncovered original is refused with the licence code",
    (await code(() => dp.publishKeepsake(k.id))) === "keepsakeNotEligibleLicence");
  check("keepsake: owner list shows it", (await dp.listMyKeepsakes()).some((x) => x.id === k.id));
  await dp.signOut();
  await dp.signIn("keeper-author@example.com", "secret12");
  check("keepsake: other user cannot see it", (await dp.getKeepsake(k.id)) === null);
  check("keepsake: other user cannot update it",
    (await code(() => dp.updateKeepsake(k.id, { excerpt: "hijack" }))) === "notAuthor");
  check("keepsake: other user cannot delete it",
    (await code(() => dp.deleteKeepsake(k.id))) === "notAuthor");
  check("keepsake: author list is empty", (await dp.listMyKeepsakes()).length === 0);
  const own = await dp.createKeepsake({ storyId: st.id, excerpt: "My own line", echo: "Mine." });
  check("keepsake: author can save from own draft", (await dp.createKeepsake({ storyId: draft.id, excerpt: "draft line" })).story_id === draft.id);
  const pub = await dp.publishKeepsake(own.id);
  check("keepsake: own-story publish succeeds with basis",
    pub.visibility === "public" && pub.eligibility_basis === "own-story");
  const shown = (await dp.listPublicKeepsakes()).find((p) => p.id === own.id);
  check("keepsake: projection shows it, echo gated off by default",
    !!shown && shown.echo === null && shown.source_title === "Kept Tale");
  await dp.updateKeepsake(own.id, { echo_public: true });
  check("keepsake: echo appears only after per-keepsake opt-in",
    (await dp.listPublicKeepsakes()).find((p) => p.id === own.id)?.echo === "Mine.");
  await dp.updateStory(st.id, { title: "Renamed Tale" });
  check("keepsake: snapshot is not rewritten by a story edit",
    (await dp.getKeepsake(own.id)).source_title === "Kept Tale");
  await dp.updateStory(st.id, { status: "hidden" });
  check("keepsake: projection drops it when the source goes private",
    !(await dp.listPublicKeepsakes()).some((p) => p.id === own.id));
  await dp.updateStory(st.id, { status: "ongoing" });
  check("keepsake: projection restores it when the source returns",
    (await dp.listPublicKeepsakes()).some((p) => p.id === own.id));
  const maker = await dp.createKeepsake({ storyId: null, excerpt: "Maker line", makerTitle: null });
  check("keepsake: maker save stores null story and empty title",
    maker.story_id === null && maker.source_title === "");
  check("keepsake: maker save appears in My Keepsakes",
    (await dp.listMyKeepsakes()).some((k) => k.id === maker.id));
  check("keepsake: maker save never appears in public projection",
    !(await dp.listPublicKeepsakes()).some((p) => p.id === maker.id));
  check("keepsake: maker save cannot publish",
    (await code(() => dp.publishKeepsake(maker.id))) === "keepsakeNotEligible");
  await dp.deleteKeepsake(own.id);
  check("keepsake: delete removes it everywhere",
    !(await dp.listMyKeepsakes()).some((x) => x.id === own.id) &&
    !(await dp.listPublicKeepsakes()).some((p) => p.id === own.id));
  await dp.signOut();
}

// 24. keepsakes studio helpers (V4-27b, Node-safe pure functions).
{
  const { normalizeExcerpt, keepsakeAttribution, CARD_TEMPLATES } = card;
  check("studio: normalize collapses spaces but keeps line breaks",
    normalizeExcerpt("  a   b\n\nc  ") === "a b\n\nc");
  check("studio: normalize caps at 1000 on a word boundary",
    (() => {
      const out = normalizeExcerpt("word ".repeat(300));
      return out.length <= 1000 && !out.endsWith(" ") && out.split(" ").every((w) => w === "word");
    })());
  check("studio: ten templates with distinct palettes",
    Object.keys(CARD_TEMPLATES).length === 10 &&
    new Set(Object.values(CARD_TEMPLATES).map((p) => p.bg)).size === 10);
  check("studio: attribution from story metadata, absent author is empty",
    keepsakeAttribution({ title: "T", author: { display_name: "A" } }).author === "A" &&
    keepsakeAttribution({ title: "T", author: null }).author === "");
}

// 25. attribution metadata (V4-28): conditional fields round-trip in both
// providers' demo mirror; snapshot + card credit translator separately.
{
  await dp.signUp({ email: "attr@example.com", password: "secret12", username: "attr_author", displayName: "Attr Author" });
  const tr = await dp.createStory({
    title: "Translated Tale", summary: "x", language: "en", genre: "general", tags: [],
    origin_type: "translation", original_author: "Old Master", original_title: "Old Title",
    translator_name: "Attr Author", edition_source: "Gutenberg #123",
  });
  check("attr: translation fields round-trip",
    tr.origin_type === "translation" && tr.original_author === "Old Master" &&
    tr.translator_name === "Attr Author" && tr.edition_source === "Gutenberg #123");
  const ch = await dp.createChapter(tr.id, { title: "One", body: paragraphsToDoc(["Translated line here."]) });
  await dp.updateChapter(ch.id, { status: "published" });
  await dp.updateStory(tr.id, { status: "ongoing" });
  const k = await dp.createKeepsake({ storyId: tr.id, excerpt: "Translated line here." });
  check("attr: snapshot carries original + translator + edition",
    k.source_original_author === "Old Master" && k.source_translator_name === "Attr Author" &&
    k.source_edition === "Gutenberg #123");
  const { keepsakeAttribution: attr } = card;
  check("attr: card credits original author and translator as different people",
    attr(tr, "en").author === "Old Master · Translated by Attr Author");
  check("attr: card in Bangla uses Bangla credit words",
    attr(tr, "bn").author === "Old Master · অনুবাদ: Attr Author");
  await dp.updateStory(tr.id, { origin_type: "original", original_author: null, original_title: null, translator_name: null, edition_source: null });
  const back = await dp.getStory(tr.id);
  check("attr: switching to original clears attribution fields",
    back.origin_type === "original" && back.original_author === null && back.translator_name === null);
  const plain = await dp.createStory({ title: "Plain Tale", summary: "x", language: "en", genre: "general", tags: [] });
  check("attr: new stories default to original with no extra fields",
    plain.origin_type === "original" && plain.original_author === null);
  await dp.signOut();
}

// 26. echo display + edit (Library): echo saved at creation is listed,
// editable by its owner, clearable, and never editable by another user.
{
  await dp.signUp({ email: "echo@example.com", password: "secret12", username: "echo_author", displayName: "Echo Author" });
  const s = await dp.createStory({ title: "Echo Tale", summary: "x", language: "en", genre: "general", tags: [] });
  const ch = await dp.createChapter(s.id, { title: "One", body: paragraphsToDoc(["An echo line."]) });
  await dp.updateChapter(ch.id, { status: "published" });
  await dp.updateStory(s.id, { status: "ongoing" });
  const k = await dp.createKeepsake({ storyId: s.id, excerpt: "An echo line.", echo: "This line stayed with me." });
  const mine = await dp.listMyKeepsakes();
  check("echo: saved echo is listed with the keepsake",
    mine.some((x) => x.id === k.id && x.echo === "This line stayed with me."));
  const edited = await dp.updateKeepsake(k.id, { echo: "Edited echo." });
  check("echo: owner can edit the echo", edited.echo === "Edited echo.");
  const cleared = await dp.updateKeepsake(k.id, { echo: null });
  check("echo: echo can be cleared", cleared.echo === null);
  await dp.signOut();
  await dp.signUp({ email: "echo2@example.com", password: "secret12", username: "echo_other", displayName: "Echo Other" });
  let blocked = false;
  try { await dp.updateKeepsake(k.id, { echo: "Hijack." }); } catch { blocked = true; }
  check("echo: another user cannot edit someone else's echo", blocked);
  await dp.signOut();
}

// 27. poem line breaks survive (card renderer + studio normalization).
{
  const { normalizeExcerpt } = card;
  check("poem: blank lines take half height on the card",
    card.cardLineHeight("", 44) === 38.5 && card.cardLineHeight("text", 44) === 77);
  const stubCtx = { measureText: (s) => ({ width: s.length * 10 }) };
  check("poem: canvas wrap keeps explicit lines and stanza gaps",
    JSON.stringify(card.wrapText(stubCtx, "short line\nlonger second line\n\nstanza two", 100)) ===
    JSON.stringify(["short line", "longer", "second", "line", "", "stanza two"]));
  check("poem: line breaks and stanza gaps are preserved",
    normalizeExcerpt("line one\nline two\n\nline four") === "line one\nline two\n\nline four");
  check("poem: spaces collapse within a line, breaks stay",
    normalizeExcerpt("  too   many   spaces\nnext   line  ") === "too many spaces\nnext line");
  check("poem: leading/trailing blank lines trimmed, inner gap kept to one",
    normalizeExcerpt("\n\nfirst\n\n\n\nsecond\n\n") === "first\n\nsecond");
  const long = "a".repeat(400) + "\n" + "b".repeat(400) + "\n" + "c".repeat(400);
  const capped = normalizeExcerpt(long);
  check("poem: 1000-char cap cuts at a line boundary, keeps earlier breaks",
    capped.length <= 1000 && capped.includes("\n") && !capped.includes("c"));
  await dp.signUp({ email: "poem@example.com", password: "secret12", username: "poem_author", displayName: "Poem Author" });
  const s = await dp.createStory({ title: "Poem Tale", summary: "x", language: "bn", genre: "general", tags: [] });
  const ch = await dp.createChapter(s.id, { title: "One", body: paragraphsToDoc(["Poem line."]) });
  await dp.updateChapter(ch.id, { status: "published" });
  await dp.updateStory(s.id, { status: "ongoing" });
  const k = await dp.createKeepsake({ storyId: s.id, excerpt: "first line\nsecond line\n\nthird stanza" });
  const mine = await dp.listMyKeepsakes();
  check("poem: stored keepsake excerpt keeps its line breaks",
    mine.some((x) => x.id === k.id && x.excerpt === "first line\nsecond line\n\nthird stanza"));
  await dp.signOut();
}

// 28. keepsakes public sharing (V4-27c): publish matrix, public page,
// unpublish, licence accept/withdraw (future-only default), moderation.
{
  const code = async (fn) => {
    try { await fn(); return null; } catch (e) { return e?.code ?? "threw"; }
  };
  // Author + original story; reader publishes from it.
  await dp.signUp({ email: "pub-author@example.com", password: "secret12", username: "pub_author", displayName: "Pub Author" });
  const st = await dp.createStory({ title: "Shared Tale", summary: "x", language: "en", genre: "general", tags: [] });
  const ch = await dp.createChapter(st.id, { title: "One", body: paragraphsToDoc(["A line for the world."]) });
  await dp.updateChapter(ch.id, { status: "published" });
  await dp.updateStory(st.id, { status: "ongoing" });
  await dp.signOut();
  await dp.signUp({ email: "pub-reader@example.com", password: "secret12", username: "pub_reader", displayName: "Pub Reader" });
  const me = (await dp.getSession()).user.id;
  const k = await dp.createKeepsake({ storyId: st.id, excerpt: "A line for the world." });
  check("27c: uncovered original publish refused (licence code)",
    (await code(() => dp.publishKeepsake(k.id))) === "keepsakeNotEligibleLicence");
  // Licence accept is author-only.
  check("27c: non-author cannot accept the licence",
    (await code(() => dp.acceptKeepsakeLicence(st.id))) === "notAuthor");
  await dp.signOut();
  await dp.signIn("pub-author@example.com", "secret12");
  const lic = await dp.acceptKeepsakeLicence(st.id);
  check("27c: author accepts licence", lic.covered === true);
  await dp.signOut();
  await dp.signIn("pub-reader@example.com", "secret12");
  const pub = await dp.publishKeepsake(k.id);
  check("27c: covered story publishes with licence basis + slug",
    pub.visibility === "public" && pub.eligibility_basis === "licence" && !!pub.slug);
  const page = await dp.getPublicKeepsake(pub.slug);
  check("27c: public page serves the projection row",
    !!page && page.excerpt === "A line for the world." && page.source_slug === st.slug);
  check("27c: public page hides the echo without opt-in", page.echo === null);
  // Echo opt-in flows through.
  await dp.updateKeepsake(k.id, { echo: "It stayed.", echo_public: true });
  check("27c: public page shows echo after opt-in",
    (await dp.getPublicKeepsake(pub.slug)).echo === "It stayed.");
  // Withdrawal: new publishes blocked, already-public stays (draft default).
  await dp.signOut();
  await dp.signIn("pub-author@example.com", "secret12");
  await dp.withdrawKeepsakeLicence(st.id);
  check("27c: licence withdrawn", (await dp.getKeepsakeLicence(st.id)).covered === false);
  await dp.signOut();
  await dp.signIn("pub-reader@example.com", "secret12");
  const k2 = await dp.createKeepsake({ storyId: st.id, excerpt: "A second line." });
  check("27c: post-withdrawal publish blocked",
    (await code(() => dp.publishKeepsake(k2.id))) === "keepsakeNotEligibleLicence");
  check("27c: already-public keepsake stays public after withdrawal (future-only)",
    !!(await dp.getPublicKeepsake(pub.slug)));
  // Unpublish revokes the page on next read.
  await dp.unpublishKeepsake(k.id);
  check("27c: unpublish removes the public page",
    (await dp.getPublicKeepsake(pub.slug)) === null);
  // Verified-PD path: any reader publishes, no licence anywhere.
  const classic = (await dp.listStories({ limit: 50 })).stories.find((s) => s.slug === "demo-classic-tale");
  const kc = await dp.createKeepsake({ storyId: classic.id, excerpt: "It was an old tale, told by the river, of a traveller who carried nothing but a lantern and a promise." });
  const pubc = await dp.publishKeepsake(kc.id);
  check("27c: verified-PD publishes with public-domain basis",
    pubc.visibility === "public" && pubc.eligibility_basis === "public-domain");
  // Moderation: report → restrict → page down → restore → page back.
  const rep = await dp.createReport("keepsake", kc.id, "Test report", "");
  check("27c: keepsake report filed", rep.target_type === "keepsake");
  await dp.signOut();
  await dp.signIn("moderator@golpoghor.demo", "golpoghor-demo-2026");
  await dp.restrictKeepsake(kc.id);
  check("27c: moderator restrict takes the public page down",
    (await dp.getPublicKeepsake(pubc.slug)) === null);
  await dp.restoreKeepsake(kc.id);
  check("27c: moderator restore brings the public page back",
    !!(await dp.getPublicKeepsake(pubc.slug)));
  const target = await dp.resolveReportTarget("keepsake", kc.id);
  check("27c: report target resolves to the keepsake excerpt",
    !!target && target.label.startsWith("Keepsake:"));
  await dp.signOut();
  // Own-story publish still works.
  await dp.signIn("pub-author@example.com", "secret12");
  const own = await dp.createKeepsake({ storyId: st.id, excerpt: "My own line." });
  const pubOwn = await dp.publishKeepsake(own.id);
  check("27c: own-story publish works with own-story basis",
    pubOwn.visibility === "public" && pubOwn.eligibility_basis === "own-story");
  await dp.signOut();
}

// 29. keepsakes shelf (27c follow-up): projection list is newest-first
// and never includes private cards.
{
  await dp.signUp({ email: "shelf@example.com", password: "secret12", username: "shelf_user", displayName: "Shelf User" });
  const st = await dp.createStory({ title: "Shelf Tale", summary: "x", language: "en", genre: "general", tags: [] });
  const ch = await dp.createChapter(st.id, { title: "One", body: paragraphsToDoc(["First shelf line."]) });
  await dp.updateChapter(ch.id, { status: "published" });
  await dp.updateStory(st.id, { status: "ongoing" });
  const a = await dp.createKeepsake({ storyId: st.id, excerpt: "First shelf line." });
  const b = await dp.createKeepsake({ storyId: st.id, excerpt: "Private shelf line." });
  await dp.publishKeepsake(a.id);
  const list = await dp.listPublicKeepsakes();
  check("shelf: published card listed, private card absent",
    list.some((x) => x.id === a.id) && !list.some((x) => x.id === b.id));
  const sorted = [...list].sort((x, y) => (y.published_at ?? "").localeCompare(x.published_at ?? ""));
  check("shelf: list orders newest first",
    list.every((x, i) => x.id === sorted[i].id));
  await dp.signOut();
}

// 30. keeper credit (27c follow-up): the public projection carries the
// keeper's display name; private cards never expose it.
{
  await dp.signUp({ email: "keeper2@example.com", password: "secret12", username: "keeper_two", displayName: "Keeper Two" });
  const st = await dp.createStory({ title: "Keeper Tale", summary: "x", language: "en", genre: "general", tags: [] });
  const ch = await dp.createChapter(st.id, { title: "One", body: paragraphsToDoc(["A kept line."]) });
  await dp.updateChapter(ch.id, { status: "published" });
  await dp.updateStory(st.id, { status: "ongoing" });
  const k = await dp.createKeepsake({ storyId: st.id, excerpt: "A kept line." });
  const pub = await dp.publishKeepsake(k.id);
  const page = await dp.getPublicKeepsake(pub.slug);
  check("keeper: public page carries the keeper display name",
    !!page && page.keeper_name === "Keeper Two");
  check("keeper: shelf row carries the keeper display name",
    (await dp.listPublicKeepsakes()).some((x) => x.id === k.id && x.keeper_name === "Keeper Two"));
  await dp.signOut();
}

// 31. admin metrics (V4-12): numbers match independent reads, and move
// exactly with the actions that should move them.
{
  const code = async (fn) => {
    try { await fn(); return null; } catch (e) { return e?.code ?? "threw"; }
  };
  await dp.signIn("moderator@golpoghor.demo", "golpoghor-demo-2026");
  const m0 = await dp.getAdminMetrics();
  check("metrics: all fields are non-negative numbers",
    [m0.signups, m0.storiesPublished, m0.chaptersPublished, m0.views7d, m0.views30d, m0.openReports, m0.appealsPending]
      .every((v) => typeof v === "number" && v >= 0));
  check("metrics: 7-day views never exceed 30-day views", m0.views7d <= m0.views30d);
  const openNow = (await dp.listReports()).filter((r) => r.status === "open" || r.status === "in_review").length;
  check("metrics: open reports match the report queue", m0.openReports === openNow);
  const pendingNow = (await dp.listAppeals()).filter((a) => a.status === "pending").length;
  check("metrics: pending appeals match the appeals list", m0.appealsPending === pendingNow);
  await dp.signOut();

  // A counted view moves both windows by exactly one (or zero if already
  // counted today by this reader — the return value says which).
  await dp.signIn("tanvir@golpoghor.demo", "golpoghor-demo-2026");
  const mine = (await dp.getSession()).user.id;
  const target = (await dp.listStories({ limit: 50 })).stories.find((s) => s.author_id !== mine);
  const counted = await dp.recordStoryView(target.id);
  await dp.signOut();
  await dp.signIn("moderator@golpoghor.demo", "golpoghor-demo-2026");
  const m1 = await dp.getAdminMetrics();
  check("metrics: a counted view moves views7d by one", m1.views7d === m0.views7d + (counted ? 1 : 0));
  check("metrics: a counted view moves views30d by one", m1.views30d === m0.views30d + (counted ? 1 : 0));
  await dp.signOut();

  // A new signup, a newly published story, and a newly published chapter
  // each move exactly their own counter.
  await dp.signUp({ email: "metrics@example.com", password: "secret12", username: "metrics_user", displayName: "Metrics User" });
  const st = await dp.createStory({ title: "Metrics Tale", summary: "x", language: "en", genre: "general", tags: [] });
  const ch = await dp.createChapter(st.id, { title: "One", body: paragraphsToDoc(["A line."]) });
  await dp.updateChapter(ch.id, { status: "published" });
  await dp.updateStory(st.id, { status: "ongoing" });
  await dp.signOut();
  await dp.signIn("moderator@golpoghor.demo", "golpoghor-demo-2026");
  const m2 = await dp.getAdminMetrics();
  check("metrics: a new signup moves signups by one", m2.signups === m0.signups + 1);
  check("metrics: a newly published story moves storiesPublished by one", m2.storiesPublished === m0.storiesPublished + 1);
  check("metrics: a newly published chapter moves chaptersPublished by one", m2.chaptersPublished === m0.chaptersPublished + 1);
  await dp.signOut();

  // Non-moderators cannot read metrics at all.
  await dp.signIn("tanvir@golpoghor.demo", "golpoghor-demo-2026");
  check("metrics: non-moderator refused", (await code(() => dp.getAdminMetrics())) === "notModerator");
  await dp.signOut();
}

// 32. comment editing (V4-15): owner-only, visible-only, edited marker.
{
  const code = async (fn) => {
    try { await fn(); return null; } catch (e) { return e?.code ?? "threw"; }
  };
  await dp.signIn("tanvir@golpoghor.demo", "golpoghor-demo-2026");
  const story = (await dp.listStories({ q: "বর্ষার চিঠি" })).stories[0];
  const chapter = (await dp.listChapters(story.id, { publishedOnly: true }))[0];
  const c = await dp.createComment(chapter.id, "first draft of this thought");
  check("comment edit: fresh comment has no edited marker", !c.edited_at);
  const edited = await dp.updateComment(c.id, "revised thought");
  check("comment edit: owner edit changes the body", edited.body === "revised thought");
  check("comment edit: owner edit sets edited_at", !!edited.edited_at);
  const listed = (await dp.listComments(chapter.id)).find((x) => x.id === c.id);
  check("comment edit: listed comment carries the marker", !!listed?.edited_at);
  await dp.signOut();

  await dp.signIn("nusrat@golpoghor.demo", "golpoghor-demo-2026");
  check("comment edit: another user refused",
    (await code(() => dp.updateComment(c.id, "hijacked"))) === "notAuthor");
  await dp.signOut();

  await dp.signIn("tanvir@golpoghor.demo", "golpoghor-demo-2026");
  check("comment edit: empty edit refused",
    (await code(() => dp.updateComment(c.id, "   "))) === "generic");
  await dp.signOut();

  await dp.signIn("moderator@golpoghor.demo", "golpoghor-demo-2026");
  await dp.moderateComment(c.id, "hidden");
  await dp.signOut();
  await dp.signIn("tanvir@golpoghor.demo", "golpoghor-demo-2026");
  check("comment edit: hidden comment cannot be edited",
    (await code(() => dp.updateComment(c.id, "back from hiding"))) === "generic");
  const stillHidden = (await dp.listComments(chapter.id)).some((x) => x.id === c.id);
  check("comment edit: hidden comment stays hidden after refused edit", !stillHidden);
  await dp.signOut();
}

// 33. chapter reordering (V4-20): up/down swaps neighbours, ends are
// no-ops, and only the story author may move chapters.
{
  const code = async (fn) => {
    try { await fn(); return null; } catch (e) { return e?.code ?? "threw"; }
  };
  await dp.signUp({ email: "reorder@example.com", password: "secret12", username: "reorder_user", displayName: "Reorder User" });
  const st = await dp.createStory({ title: "Reorder Tale", summary: "x", language: "en", genre: "general", tags: [] });
  const one = await dp.createChapter(st.id, { title: "One", body: paragraphsToDoc(["First."]) });
  const two = await dp.createChapter(st.id, { title: "Two", body: paragraphsToDoc(["Second."]) });
  const three = await dp.createChapter(st.id, { title: "Three", body: paragraphsToDoc(["Third."]) });
  const order = async () => (await dp.listChapters(st.id, { publishedOnly: false })).map((c) => c.title);
  check("reorder: initial order is creation order", (await order()).join(",") === "One,Two,Three");
  await dp.moveChapter(two.id, "up");
  check("reorder: middle chapter moves up", (await order()).join(",") === "Two,One,Three");
  await dp.moveChapter(two.id, "up");
  check("reorder: moving the first chapter up is a no-op", (await order()).join(",") === "Two,One,Three");
  await dp.moveChapter(three.id, "down");
  check("reorder: moving the last chapter down is a no-op", (await order()).join(",") === "Two,One,Three");
  await dp.moveChapter(one.id, "down");
  check("reorder: middle chapter moves down", (await order()).join(",") === "Two,Three,One");
  await dp.signOut();
  await dp.signIn("tanvir@golpoghor.demo", "golpoghor-demo-2026");
  check("reorder: non-author refused",
    (await code(() => dp.moveChapter(two.id, "up"))) === "notAuthor");
  await dp.signOut();
}

// Phase 1A: cover thumbnails (demo parity of the guard state machine)
{
  const { thumbPath } = utils;
  check("thumb: derives thumb- name", thumbPath("11111111-1111-4111-8111-111111111111/1699999-abc.jpeg") === "11111111-1111-4111-8111-111111111111/thumb-1699999-abc.jpeg");
  check("thumb: data: URL has no thumb", thumbPath("data:image/png;base64,AAA") === null);
  check("thumb: path without folder has no thumb", thumbPath("cover.jpeg") === null);
  check("thumb: existing thumb is not re-derived", thumbPath("uid123/thumb-1699999-abc.jpeg") === null);
  const tiny = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";
  const other = { id: "x", author_id: "someone-else", cover_path: tiny };
  check("thumb: signed-out backfill refused", (await dp.ensureCoverThumbnail(other)) === "refused");
  await dp.signUp({ email: "thumb@example.com", password: "secret12", username: "thumb_user", displayName: "Thumb User" });
  const me = (await dp.getSession())?.user.id;
  check("thumb: non-author backfill refused", (await dp.ensureCoverThumbnail(other)) === "refused");
  check("thumb: missing thumbnail reads null", (await dp.coverThumbUrl(tiny)) === null);
  const mine = { id: "y", author_id: me, cover_path: tiny };
  check("thumb: owner backfill creates", (await dp.ensureCoverThumbnail(mine)) === "created");
  check("thumb: created thumbnail readable", (await dp.coverThumbUrl(tiny)) === tiny);
  check("thumb: second backfill is already, not a retry", (await dp.ensureCoverThumbnail(mine)) === "already");
  const demoCover = { id: "z", author_id: me, cover_path: "demo:Some Title:en" };
  check("thumb: generated placeholder has no derivation, refused", (await dp.ensureCoverThumbnail(demoCover)) === "refused");
  const storageLike = { id: "w", author_id: me, cover_path: "someuid/cover.jpeg" };
  check("thumb: non-data storage path fails in demo", (await dp.ensureCoverThumbnail(storageLike)) === "failed");
  check("thumb: failed backfill stays failed, no loop", (await dp.ensureCoverThumbnail(storageLike)) === "failed");
  const real = await dp.createStory({ title: "Thumb Tale", summary: "x", language: "en", genre: "general", tags: [] });
  const tiny2 = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";
  const withCover = await dp.updateStory(real.id, { cover_path: tiny2 });
  check("thumb: real story backfill creates", (await dp.ensureCoverThumbnail(withCover)) === "created");
  await dp.deleteAccount();
  check("thumb: account deletion clears thumbnails", (await dp.coverThumbUrl(tiny2)) === null);
}

// Phase 1B: persisted signed-URL cache (pure helpers + demo parity)
{
  const { signedUrlCacheKey, isFresh, readCachedUrl, writeCachedUrl, dropCachedUrl, clearCachedUrls, countCachedUrls, SIGNED_URL_TTL_MS, SIGNED_URL_REFRESH_MARGIN_MS } = cache;
  const now = Date.now();
  check("urlcache: key distinguishes bucket",
    signedUrlCacheKey("covers", "anon", "u/f") !== signedUrlCacheKey("avatars", "anon", "u/f"));
  check("urlcache: key distinguishes auth context",
    signedUrlCacheKey("covers", "anon", "u/f") !== signedUrlCacheKey("covers", "uid1", "u/f"));
  check("urlcache: key distinguishes thumb from original",
    signedUrlCacheKey("covers", "anon", "u/f") !== signedUrlCacheKey("covers", "anon", "u/thumb-f"));
  check("urlcache: key carries version prefix",
    signedUrlCacheKey("covers", "anon", "u/f").startsWith("gh:coverurl:v1:"));
  check("urlcache: fresh at mint", isFresh(now, now) === true);
  check("urlcache: fresh just inside margin",
    isFresh(now - (SIGNED_URL_TTL_MS - SIGNED_URL_REFRESH_MARGIN_MS - 1000), now) === true);
  check("urlcache: stale past margin",
    isFresh(now - (SIGNED_URL_TTL_MS - SIGNED_URL_REFRESH_MARGIN_MS + 1000), now) === false);
  check("urlcache: rejects garbage savedAt",
    isFresh(NaN, now) === false && isFresh(0, now) === false && isFresh(-5, now) === false);
  check("urlcache: future savedAt rejected (Argon finding 3)",
    isFresh(now + 1000, now) === false);
  clearCachedUrls();
  writeCachedUrl("covers", "anon", "u1/cover.jpg", "https://example.com/signed?token=abc");
  check("urlcache: write then read round-trips",
    readCachedUrl("covers", "anon", "u1/cover.jpg") === "https://example.com/signed?token=abc");
  check("urlcache: other auth cannot read it",
    readCachedUrl("covers", "uid1", "u1/cover.jpg") === null);
  dropCachedUrl("covers", "anon", "u1/cover.jpg");
  check("urlcache: drop removes entry",
    readCachedUrl("covers", "anon", "u1/cover.jpg") === null);
  const staleKey = signedUrlCacheKey("covers", "anon", "u1/old.jpg");
  globalThis.localStorage.setItem(staleKey, JSON.stringify({ u: "https://example.com/old", t: now - SIGNED_URL_TTL_MS }));
  check("urlcache: stale entry reads null", readCachedUrl("covers", "anon", "u1/old.jpg") === null);
  const badKey = signedUrlCacheKey("covers", "anon", "u1/bad.jpg");
  globalThis.localStorage.setItem(badKey, "not-json");
  check("urlcache: corrupt entry reads null", readCachedUrl("covers", "anon", "u1/bad.jpg") === null);
  globalThis.localStorage.setItem(badKey, JSON.stringify({ u: "data:text/plain,hi", t: now }));
  check("urlcache: non-http URL rejected", readCachedUrl("covers", "anon", "u1/bad.jpg") === null);
  clearCachedUrls();
  writeCachedUrl("captest", "anon", "c/1.jpg", "https://example.com/1", 3);
  writeCachedUrl("captest", "anon", "c/2.jpg", "https://example.com/2", 3);
  writeCachedUrl("captest", "anon", "c/3.jpg", "https://example.com/3", 3);
  writeCachedUrl("captest", "anon", "c/4.jpg", "https://example.com/4", 3);
  check("urlcache: cap enforced", countCachedUrls() === 3);
  check("urlcache: cap evicts oldest, keeps newest",
    readCachedUrl("captest", "anon", "c/1.jpg") === null &&
    readCachedUrl("captest", "anon", "c/4.jpg") === "https://example.com/4");
  check("urlcache: demo invalidate resolves",
    (await dp.invalidateCoverUrl("u1/cover.jpg")) === undefined);
  clearCachedUrls();
  check("urlcache: clear empties cache", countCachedUrls() === 0);
}

// Scale Phase 2: public thumbnails, moderator backfill, cleanup booleans
{
  await dp.signUp({ email: "thumbpub@example.com", password: "secret12", username: "thumb_pub", displayName: "Thumb Pub" });
  const story = await dp.createStory({ title: "Thumb Pub Story", summary: "x", language: "en", genre: "Mystery", tags: [] });
  const dataCover = "data:image/png;base64,THUMBPUB-UNIQUE-20261030";
  await dp.updateStory(story.id, { cover_path: dataCover });
  const authorId = (await dp.getSession()).user.id;
  await dp.signOut();
  await dp.signIn("moderator@golpoghor.demo", "golpoghor-demo-2026");
  check("phase2: non-owner without moderator flag is refused",
    (await dp.ensureCoverThumbnail({ id: story.id, author_id: authorId, cover_path: dataCover, status: "ongoing" })) === "refused");
  check("phase2: moderator backfills a public story",
    (await dp.ensureCoverThumbnail({ id: story.id, author_id: authorId, cover_path: dataCover, status: "ongoing" }, { moderator: true })) === "created");
  check("phase2: second backfill without force is already",
    (await dp.ensureCoverThumbnail({ id: story.id, author_id: authorId, cover_path: dataCover, status: "ongoing" }, { moderator: true })) === "already");
  check("phase2: force re-runs after done",
    (await dp.ensureCoverThumbnail({ id: story.id, author_id: authorId, cover_path: dataCover, status: "ongoing" }, { moderator: true, force: true })) === "created");
  check("phase2: public URL returns the recorded thumb",
    dp.coverThumbPublicUrl(dataCover) === dataCover);
  check("phase2: public URL helper null-guards",
    dp.coverThumbPublicUrl(null) === null);
  check("phase2: moderateStory returns cleanup status",
    (await dp.moderateStory(story.id, "hidden")) === true);
  await dp.signOut();
  await dp.signIn("thumbpub@example.com", "secret12");
  check("phase2: deleteStory returns cleanup status",
    (await dp.deleteStory(story.id)) === true);
  await dp.signOut();
}

// Perf: card-size (440px) thumbnails — derivation, moderator backfill,
// and the Argon checklist: a 640px done-set must never suppress the
// small generation for the same cover.
{
  const { thumbSmPath } = utils;
  check("sm: derives thumb-sm- name", thumbSmPath("11111111-1111-4111-8111-111111111111/1699999-abc.jpeg") === "11111111-1111-4111-8111-111111111111/thumb-sm-1699999-abc.jpeg");
  check("sm: data: URL has no small thumb", thumbSmPath("data:image/png;base64,AAA") === null);
  check("sm: existing thumb is not re-derived", thumbSmPath("uid123/thumb-1699999-abc.jpeg") === null);
  check("sm: existing small thumb is not re-derived", thumbSmPath("uid123/thumb-sm-1699999-abc.jpeg") === null);
  await dp.signUp({ email: "thumbsm@example.com", password: "secret12", username: "thumb_sm", displayName: "Thumb Sm" });
  const story = await dp.createStory({ title: "Thumb Sm Story", summary: "x", language: "en", genre: "Mystery", tags: [] });
  const dataCover = "data:image/png;base64,THUMBSM-UNIQUE-20261030";
  await dp.updateStory(story.id, { cover_path: dataCover });
  const authorId = (await dp.getSession()).user.id;
  await dp.signOut();
  await dp.signIn("moderator@golpoghor.demo", "golpoghor-demo-2026");
  const pub = { id: story.id, author_id: authorId, cover_path: dataCover, status: "ongoing" };
  check("sm: non-owner without moderator flag is refused",
    (await dp.ensureCoverThumbnailSmall(pub)) === "refused");
  check("sm: moderator backfills a public story",
    (await dp.ensureCoverThumbnailSmall(pub, { moderator: true })) === "created");
  check("sm: second backfill without force is already",
    (await dp.ensureCoverThumbnailSmall(pub, { moderator: true })) === "already");
  check("sm: force re-runs after done",
    (await dp.ensureCoverThumbnailSmall(pub, { moderator: true, force: true })) === "created");
  check("sm: small public URL returns the recorded thumb",
    dp.coverThumbSmallPublicUrl(dataCover) === dataCover);
  check("sm: small URL helpers null-guard",
    dp.coverThumbSmallPublicUrl(null) === null && (await dp.coverThumbSmallUrl(null)) === null);
  check("sm: moderateStory returns cleanup status",
    (await dp.moderateStory(story.id, "hidden")) === true);
  await dp.signOut();
  await dp.signIn("thumbsm@example.com", "secret12");
  // A cover never backfilled before: 640px first, then small must
  // still create (separate done-sets — the Argon checklist item).
  const freshCover = "data:image/png;base64,THUMBSM-FRESH-20261030";
  check("sm: 640px done does not suppress small generation",
    (await dp.ensureCoverThumbnail({ id: story.id, author_id: authorId, cover_path: freshCover, status: "ongoing" })) === "created" &&
    (await dp.ensureCoverThumbnailSmall({ id: story.id, author_id: authorId, cover_path: freshCover, status: "ongoing" })) === "created");
  check("sm: small signed URL readable after backfill",
    (await dp.coverThumbSmallUrl(dataCover)) === dataCover);
  check("sm: deleteStory returns cleanup status",
    (await dp.deleteStory(story.id)) === true);
  await dp.signOut();
}

// Perf: extra-small card-size (320px) thumbnails — derivation,
// moderator backfill, and the Argon checklist: a 440px done-set must
// never suppress the xs generation for the same cover.
{
  const { thumbXsPath } = utils;
  check("xs: derives thumb-xs- name", thumbXsPath("11111111-1111-4111-8111-111111111111/1699999-abc.jpeg") === "11111111-1111-4111-8111-111111111111/thumb-xs-1699999-abc.jpeg");
  check("xs: data: URL has no xs thumb", thumbXsPath("data:image/png;base64,AAA") === null);
  check("xs: existing thumb is not re-derived", thumbXsPath("uid123/thumb-1699999-abc.jpeg") === null);
  check("xs: existing xs thumb is not re-derived", thumbXsPath("uid123/thumb-xs-1699999-abc.jpeg") === null);
  await dp.signUp({ email: "thumbxs@example.com", password: "secret12", username: "thumb_xs", displayName: "Thumb Xs" });
  const story = await dp.createStory({ title: "Thumb Xs Story", summary: "x", language: "en", genre: "Mystery", tags: [] });
  const dataCover = "data:image/png;base64,THUMBXS-UNIQUE-20261112";
  await dp.updateStory(story.id, { cover_path: dataCover });
  const authorId = (await dp.getSession()).user.id;
  await dp.signOut();
  await dp.signIn("moderator@golpoghor.demo", "golpoghor-demo-2026");
  const pub = { id: story.id, author_id: authorId, cover_path: dataCover, status: "ongoing" };
  check("xs: non-owner without moderator flag is refused",
    (await dp.ensureCoverThumbnailXs(pub)) === "refused");
  check("xs: moderator backfills a public story",
    (await dp.ensureCoverThumbnailXs(pub, { moderator: true })) === "created");
  check("xs: second backfill without force is already",
    (await dp.ensureCoverThumbnailXs(pub, { moderator: true })) === "already");
  check("xs: force re-runs after done",
    (await dp.ensureCoverThumbnailXs(pub, { moderator: true, force: true })) === "created");
  check("xs: xs public URL returns the recorded thumb",
    dp.coverThumbXsPublicUrl(dataCover) === dataCover);
  check("xs: xs URL helpers null-guard",
    dp.coverThumbXsPublicUrl(null) === null && (await dp.coverThumbXsUrl(null)) === null);
  // Same cover, all three sizes recorded, so the cleanup check below
  // is meaningful for every size (not just xs).
  check("xs: 640px and small backfill for the same cover",
    (await dp.ensureCoverThumbnail(pub, { moderator: true })) === "created" &&
    (await dp.ensureCoverThumbnailSmall(pub, { moderator: true })) === "created");
  check("xs: moderateStory returns cleanup status",
    (await dp.moderateStory(story.id, "hidden")) === true);
  await dp.signOut();
  await dp.signIn("thumbxs@example.com", "secret12");
  // A cover never backfilled before: 640px first, then small, then xs
  // must still create (separate done-sets — the Argon checklist item).
  const freshCover = "data:image/png;base64,THUMBXS-FRESH-20261112";
  check("xs: 640px/small done does not suppress xs generation",
    (await dp.ensureCoverThumbnail({ id: story.id, author_id: authorId, cover_path: freshCover, status: "ongoing" })) === "created" &&
    (await dp.ensureCoverThumbnailSmall({ id: story.id, author_id: authorId, cover_path: freshCover, status: "ongoing" })) === "created" &&
    (await dp.ensureCoverThumbnailXs({ id: story.id, author_id: authorId, cover_path: freshCover, status: "ongoing" })) === "created");
  check("xs: xs signed URL readable after backfill",
    (await dp.coverThumbXsUrl(dataCover)) === dataCover);
  // retryPublicThumbCleanup is moderator-only: switch to the
  // moderator session for the cleanup check, then back to the author
  // for the delete.
  await dp.signOut();
  await dp.signIn("moderator@golpoghor.demo", "golpoghor-demo-2026");
  check("xs: retryPublicThumbCleanup clears all three sizes",
    (await dp.retryPublicThumbCleanup(story.id)) === true &&
    (await dp.coverThumbUrl(dataCover)) === null &&
    (await dp.coverThumbSmallUrl(dataCover)) === null &&
    (await dp.coverThumbXsUrl(dataCover)) === null);
  await dp.signOut();
  await dp.signIn("thumbxs@example.com", "secret12");
  check("xs: deleteStory returns cleanup status",
    (await dp.deleteStory(story.id)) === true);
  await dp.signOut();
}

// ------------------------------------------------ Pack A1: editor normalize
{
  const { normalizeChapterDoc } = await import("../src/lib/editor-normalize.ts");
  const p = (text) => ({ type: "paragraph", content: text ? [{ type: "text", text }] : undefined });
  const emptyP = () => ({ type: "paragraph" });
  const wsP = () => ({ type: "paragraph", content: [{ type: "text", text: " \u00A0\u200B " }] });
  const brP = () => ({ type: "paragraph", content: [{ type: "hardBreak" }] });

  // Double-spaced pasted text (systematic spacing: 4/4 gaps empty) collapses to none
  const doubleSpaced = {
    type: "doc",
    content: [p("One"), emptyP(), p("Two"), wsP(), p("Three"), brP(), p("Four"), emptyP(), p("Five")],
  };
  const collapsed = normalizeChapterDoc(doubleSpaced);
  check("editor: double-spaced paste collapses all empty paragraphs",
    collapsed.content.length === 5 &&
    collapsed.content.every((n) => n.type === "paragraph" && n.content?.[0]?.text));

  // Chapter with one deliberate blank between scenes keeps that blank
  const sceneBreak = {
    type: "doc",
    content: [p("Scene 1 line 1"), p("Scene 1 line 2"), emptyP(), p("Scene 2 line 1"), p("Scene 2 line 2")],
  };
  const kept = normalizeChapterDoc(sceneBreak);
  check("editor: single intentional blank between scenes is preserved byte-equivalently",
    kept === sceneBreak && JSON.stringify(kept) === JSON.stringify(sceneBreak));

  // 2-paragraph doc with 1 deliberate blank stays preserved (filledGaps = 1 < 2)
  const twoPara = { type: "doc", content: [p("Alpha"), emptyP(), p("Beta")] };
  check("editor: 2-paragraph doc with 1 intentional blank preserved",
    normalizeChapterDoc(twoPara) === twoPara);

  // 3 consecutive empty paragraphs at one scene break caps to 1
  const tripleGap = {
    type: "doc",
    content: [p("A"), p("B"), emptyP(), emptyP(), emptyP(), p("C"), p("D")],
  };
  const capped = normalizeChapterDoc(tripleGap);
  check("editor: triple empty gap at single scene break caps to 1",
    capped.content.length === 5 && capped.content[2].type === "paragraph" && !capped.content[2].content);

  // Non-empty blocks preserved verbatim in order (headings, lists, quotes, hr, marks, scene-break line)
  const rich = {
    type: "doc",
    content: [
      { type: "heading", attrs: { level: 2 }, content: [{ type: "text", text: "Title" }] },
      emptyP(),
      { type: "blockquote", content: [p("Quote")] },
      emptyP(),
      { type: "bulletList", content: [{ type: "listItem", content: [p("Item 1")] }] },
      emptyP(),
      { type: "orderedList", content: [{ type: "listItem", content: [p("First")] }] },
      emptyP(),
      { type: "horizontalRule" },
      emptyP(),
      p("* * *"),
      emptyP(),
      { type: "paragraph", content: [{ type: "text", text: "Bold", marks: [{ type: "bold" }] }] },
    ],
  };
  const richNorm = normalizeChapterDoc(rich);
  check("editor: rich blocks and scene-break line preserved verbatim in order",
    richNorm.content.length === 7 &&
    richNorm.content[0].type === "heading" &&
    richNorm.content[1].type === "blockquote" &&
    richNorm.content[2].type === "bulletList" &&
    richNorm.content[3].type === "orderedList" &&
    richNorm.content[4].type === "horizontalRule" &&
    richNorm.content[5].content?.[0]?.text === "* * *" &&
    richNorm.content[6].content?.[0]?.marks?.[0]?.type === "bold");

  // Clean chapter saved again is byte-equivalent
  const clean = { type: "doc", content: [p("First paragraph."), p("Second paragraph."), p("Third paragraph.")] };
  check("editor: clean chapter stays byte-equivalent",
    normalizeChapterDoc(clean) === clean && JSON.stringify(normalizeChapterDoc(clean)) === JSON.stringify(clean));
}

// ------------------------------------------------ Pack A1: messaging & privacy
{
  // Create dedicated recipient + third account
  await dp.signOut();
  await dp.signUp({ email: "msg_recipient@example.com", password: "secret12", username: "msg_recipient", displayName: "Msg Recipient" });
  await dp.signOut();
  await dp.signUp({ email: "msg_third@example.com", password: "secret12", username: "msg_third", displayName: "Msg Third" });
  await dp.signOut();

  // Valid vs invalid username lookup
  const found = await dp.getProfileByUsername("msg_recipient");
  check("msg: valid username lookup returns profile preview fields",
    !!found && found.username === "msg_recipient" && found.display_name === "Msg Recipient" && "avatar_path" in found);
  const missing = await dp.getProfileByUsername("no_such_user_xyz");
  check("msg: invalid username lookup returns null", missing === null);

  // Non-moderator cannot send
  await dp.signIn("msg_third@example.com", "secret12");
  let blocked = false;
  try { await dp.sendAdminMessage("msg_recipient", "Nope", "Should fail"); } catch (e) { blocked = e?.code === "notModerator"; }
  check("msg: non-moderator refused", blocked);
  await dp.signOut();

  // Moderator sends with leading @ pasted, checks invalid link refused
  await dp.signIn("moderator@golpoghor.demo", "golpoghor-demo-2026");
  let badLink = false;
  try { await dp.sendAdminMessage("@msg_recipient", "Bad", "Link", "https://evil.example"); } catch (e) { badLink = e?.code === "invalidInput"; }
  check("msg: external link refused", badLink);
  await dp.sendAdminMessage("@msg_recipient", "A1 Test Title", "Line one\nLine two", "/discover");
  const senderSent = await dp.listSentMessages();
  const sentRow = senderSent.find((m) => m.title === "A1 Test Title");
  check("msg: sender sees sent message with recipient, title, body, link, and time",
    !!sentRow &&
    sentRow.recipient?.username === "msg_recipient" &&
    sentRow.body === "Line one\nLine two" &&
    sentRow.link === "/discover" &&
    !!sentRow.created_at);
  await dp.signOut();

  // Recipient sees received message, NOT in sent
  await dp.signIn("msg_recipient@example.com", "secret12");
  const recInbox = await dp.listNotifications();
  const recSent = await dp.listSentMessages();
  check("msg: recipient receives message in inbox",
    recInbox.some((n) => n.type === "admin_message" && n.data.title === "A1 Test Title"));
  check("msg: recipient does not see message in sent list",
    recSent.every((m) => m.title !== "A1 Test Title"));
  await dp.signOut();

  // Third user sees neither
  await dp.signIn("msg_third@example.com", "secret12");
  const thirdInbox = await dp.listNotifications();
  const thirdSent = await dp.listSentMessages();
  check("msg: third user sees neither received nor sent",
    thirdInbox.every((n) => n.data?.title !== "A1 Test Title") &&
    thirdSent.every((m) => m.title !== "A1 Test Title"));
  await dp.signOut();
}

// ------------------------------------------------ Pack A1: Discover shelves (>50 pool)
{
  // Use a fresh isolated DB so earlier test stories don't exceed the shelf display cap of 8
  globalThis.localStorage.removeItem("golpoghor-demo-v1");
  new DemoProvider();
  const raw = JSON.parse(globalThis.localStorage.getItem("golpoghor-demo-v1"));
  const risadId = "00000000-0000-4000-8000-000000009999";
  raw.profiles.push({
    id: risadId,
    username: "risad",
    display_name: "Risad",
    bio: "",
    avatar_path: null,
    locale: "bn",
    role: "reader",
    notification_prefs: {},
    created_at: new Date(Date.now() - 200 * 86400000).toISOString(),
    updated_at: new Date(Date.now() - 200 * 86400000).toISOString(),
  });
  const addPubStory = ({ title, slug, status, language, genre, pd_verified = false, daysOld, words = 10000 }) => {
    const sid = `a1-story-${slug}`;
    const iso = new Date(Date.now() - daysOld * 86400000).toISOString();
    raw.stories.push({
      id: sid,
      author_id: risadId,
      title,
      slug,
      summary: title,
      language,
      genre,
      tags: [],
      status,
      content_notice: "",
      cover_path: null,
      view_count: 0,
      popularity_score: 0,
      pd_verified,
      created_at: iso,
      updated_at: iso,
      published_at: iso,
    });
    raw.chapters.push({
      id: `a1-ch-${slug}`,
      story_id: sid,
      title: "Ch 1",
      slug: "ch-1",
      body_json: paragraphsToDoc(["word"]),
      body_text: "word",
      position: 0,
      status: "published",
      word_count: words,
      published_at: iso,
      created_at: iso,
      updated_at: iso,
    });
  };

  // Clear seed ongoing/short stories status so this test isolates the exact 3 ongoing scenario
  for (const s of raw.stories) {
    s.status = "complete";
    s.genre = "general";
    s.pd_verified = false;
  }
  for (const c of raw.chapters) {
    c.word_count = 10000;
  }

  // Oldest stories beyond newest-50 ceiling
  addPubStory({ title: "প্রভালয়", slug: "probaloy", status: "ongoing", language: "bn", genre: "সমকালীন", daysOld: 180 });
  addPubStory({ title: "Old Horror", slug: "old-horror", status: "complete", language: "bn", genre: "horror", daysOld: 179 });
  addPubStory({ title: "Old Mystery", slug: "old-mystery", status: "complete", language: "bn", genre: "mystery", daysOld: 178 });
  addPubStory({ title: "Old Fantasy", slug: "old-fantasy", status: "complete", language: "bn", genre: "ফ্যান্টাসি", daysOld: 177 });
  addPubStory({ title: "Old Classic", slug: "old-classic", status: "complete", language: "bn", genre: "ছোটগল্প", pd_verified: true, daysOld: 176 });
  addPubStory({ title: "Old Quick", slug: "old-quick", status: "complete", language: "en", genre: "ছোটগল্প", daysOld: 175, words: 400 });
  // 2 newer ongoing stories
  addPubStory({ title: "New Ongoing 1", slug: "new-ongoing-1", status: "ongoing", language: "bn", genre: "সমকালীন", daysOld: 2 });
  addPubStory({ title: "New Ongoing 2", slug: "new-ongoing-2", status: "ongoing", language: "bn", genre: "সমকালীন", daysOld: 1 });
  // 55 newer complete long non-genre stories to push old ones outside top 50
  for (let i = 1; i <= 55; i++) {
    addPubStory({
      title: `Filler Complete ${i}`,
      slug: `filler-complete-${i}`,
      status: "complete",
      language: "en",
      genre: "general",
      daysOld: 10 + i * 0.1,
      words: 10000,
    });
  }
  globalThis.localStorage.setItem("golpoghor-demo-v1", JSON.stringify(raw));

  const dpBig = new DemoProvider();
  const allPub = await dpBig.listStories({ limit: 100 });
  check("shelves: >50 public stories present", allPub.total > 58);

  const ongoingShelf = await dpBig.listStories({ status: "ongoing", limit: 8 });
  check("shelves: Ongoing includes প্রভালয় beyond newest-50 and no complete stories",
    ongoingShelf.stories.length === 3 &&
    ongoingShelf.stories.some((s) => s.title === "প্রভালয়") &&
    ongoingShelf.stories.some((s) => s.title === "New Ongoing 1") &&
    ongoingShelf.stories.some((s) => s.title === "New Ongoing 2") &&
    ongoingShelf.stories.every((s) => s.status === "ongoing"));

  const horrorShelf = await dpBig.listStories({ genre: "হরর", limit: 8 });
  check("shelves: Horror finds older legacy-alias story beyond newest-50",
    horrorShelf.stories.some((s) => s.title === "Old Horror"));

  const mysteryShelf = await dpBig.listStories({ genre: "রহস্য", limit: 8 });
  check("shelves: Mystery finds older legacy-alias story beyond newest-50",
    mysteryShelf.stories.some((s) => s.title === "Old Mystery"));

  const fantasyShelf = await dpBig.listStories({ genre: "ফ্যান্টাসি", limit: 8 });
  check("shelves: Fantasy finds older story beyond newest-50",
    fantasyShelf.stories.some((s) => s.title === "Old Fantasy"));

  const classicsShelf = await dpBig.listStories({ language: "bn", pdVerified: true, limit: 8 });
  check("shelves: Classics finds older pd_verified Bangla story beyond newest-50",
    classicsShelf.stories.some((s) => s.title === "Old Classic"));

  const quickShelf = await dpBig.listStories({ time: "under15", limit: 8 });
  check("shelves: Quick reads finds older <15m story beyond newest-50",
    quickShelf.stories.some((s) => s.title === "Old Quick"));

  const completeShelf = await dpBig.listStories({ status: "complete", limit: 8 });
  check("shelves: Complete caps at 8 and contains only complete stories",
    completeShelf.stories.length === 8 &&
    completeShelf.stories.every((s) => s.status === "complete"));
}

// ------------------------------------------------ Pack A2: badges + featured notif + carousel
{
  const { getBadgeDef, sortUserBadges, BADGE_DEFS } = await import("../src/lib/badges.ts");
  check("badges: all 28 badge types defined (incl. anthology_champion + 10 reader/streak badges)", Object.keys(BADGE_DEFS).length === 28);
  check("badges: prototype keys rejected",
    getBadgeDef("toString") === null &&
    getBadgeDef("constructor") === null &&
    getBadgeDef("__proto__") === null &&
    sortUserBadges(["toString", "constructor", "translated", "founder"]).join(",") === "founder");

  // Isolated clean DB for exact badge criteria assertions
  globalThis.localStorage.removeItem("golpoghor-demo-v1");
  const dpA2 = new DemoProvider();
  const raw = JSON.parse(globalThis.localStorage.getItem("golpoghor-demo-v1"));
  const now = Date.now();
  const isoAgo = (days) => new Date(now - days * 86400000).toISOString();

  const mkProfile = (id, username, display_name, role = "reader") => {
    raw.profiles.push({
      id,
      username,
      display_name,
      bio: "",
      avatar_path: null,
      locale: "bn",
      role,
      notification_prefs: {},
      created_at: isoAgo(100),
      updated_at: isoAgo(100),
    });
    raw.users.push({ id, email: `${username}@test.demo`, passwordHash: raw.users[0].passwordHash });
  };
  const mkStory = (id, authorId, title, opts = {}) => {
    const pub = isoAgo(opts.daysOld ?? 5);
    raw.stories.push({
      id,
      author_id: authorId,
      title,
      slug: opts.slug ?? id,
      summary: title,
      language: opts.language ?? "bn",
      genre: opts.genre ?? "general",
      tags: [],
      status: opts.status ?? "ongoing",
      content_notice: "",
      cover_path: null,
      view_count: 0,
      popularity_score: 0,
      featured_position: opts.featured_position ?? null,
      origin_type: opts.origin_type ?? "original",
      pd_verified: !!opts.pd_verified,
      created_at: pub,
      updated_at: pub,
      published_at: pub,
    });
  };
  const mkChapter = (id, storyId, words, daysOld = 5, pos = 0) => {
    const pub = isoAgo(daysOld);
    raw.chapters.push({
      id,
      story_id: storyId,
      title: `Ch ${pos + 1}`,
      slug: `ch-${pos + 1}-${id}`,
      body_json: paragraphsToDoc(["text"]),
      body_text: "text",
      position: pos,
      status: "published",
      word_count: words,
      published_at: pub,
      created_at: pub,
      updated_at: pub,
    });
  };

  mkProfile("a2-founder", "golponeer", "Musabbir", "reader");
  mkProfile("a2-admin", "site_admin", "Admin", "admin");
  mkProfile("a2-plain", "plain_reader", "Plain Reader", "reader");
  mkProfile("a2-writer", "one_story", "One Story Writer", "reader");
  mkProfile("a2-novel-ok", "novel_ok", "Novelist", "reader");
  mkProfile("a2-novel-short", "novel_short", "Short Novelist", "reader");
  mkProfile("a2-novel-ongoing", "novel_ongoing", "Ongoing Novelist", "reader");
  mkProfile("a2-cons-ok", "cons_ok", "Consistent Writer", "reader");
  mkProfile("a2-cons-miss", "cons_miss", "Inconsistent Writer", "reader");
  mkProfile("a2-trans", "trans_writer", "Translator", "reader");
  mkProfile("a2-enc-ok", "enc_ok", "Encourager", "reader");
  mkProfile("a2-enc-9", "enc_9", "Almost Encourager", "reader");
  mkProfile("a2-ks-ok", "ks_ok", "Keepsake Maker", "reader");
  mkProfile("a2-ks-4", "ks_4", "Four Keepsakes", "reader");

  // Single published story
  mkStory("a2-s-one", "a2-writer", "Single Story");
  mkChapter("a2-c-one", "a2-s-one", 500, 10, 0);

  // Completed novel threshold: >= 15,000 words AND complete
  mkStory("a2-s-nov-ok", "a2-novel-ok", "Long Novel", { status: "complete" });
  mkChapter("a2-c-nov-ok", "a2-s-nov-ok", 15000, 10, 0);
  mkStory("a2-s-nov-short", "a2-novel-short", "Almost Novel", { status: "complete" });
  mkChapter("a2-c-nov-short", "a2-s-nov-short", 14999, 10, 0);
  mkStory("a2-s-nov-ong", "a2-novel-ongoing", "Ongoing Long", { status: "ongoing" });
  mkChapter("a2-c-nov-ong", "a2-s-nov-ong", 20000, 10, 0);

  // Consistent writer: published chapter in each of the 4 rolling 7-day weeks
  mkStory("a2-s-cons-ok", "a2-cons-ok", "Weekly Tale");
  [1, 9, 16, 23].forEach((d, i) => mkChapter(`a2-c-cok-${i}`, "a2-s-cons-ok", 300, d, i));
  mkStory("a2-s-cons-miss", "a2-cons-miss", "Spotty Tale");
  [1, 9, 23].forEach((d, i) => mkChapter(`a2-c-cmiss-${i}`, "a2-s-cons-miss", 300, d, i));

  // Translator
  mkStory("a2-s-trans", "a2-trans", "Translated Tale", { origin_type: "translation" });
  mkChapter("a2-c-trans", "a2-s-trans", 600, 8, 0);

  // 10 distinct other writers' public stories for encourager
  for (let i = 0; i < 10; i++) {
    mkProfile(`a2-oth-${i}`, `other_w_${i}`, `Other ${i}`, "reader");
    mkStory(`a2-s-oth-${i}`, `a2-oth-${i}`, `Other Story ${i}`);
    mkChapter(`a2-c-oth-${i}`, `a2-s-oth-${i}`, 200, 12, 0);
    raw.comments.push({
      id: `a2-cm-ok-${i}`,
      chapter_id: `a2-c-oth-${i}`,
      author_id: "a2-enc-ok",
      body: "Great!",
      status: "visible",
      created_at: isoAgo(1),
      updated_at: isoAgo(1),
    });
    if (i < 9) {
      raw.comments.push({
        id: `a2-cm-9-${i}`,
        chapter_id: `a2-c-oth-${i}`,
        author_id: "a2-enc-9",
        body: "Nice!",
        status: "visible",
        created_at: isoAgo(1),
        updated_at: isoAgo(1),
      });
    }
  }
  // 10th comment by enc-9 on own story must NOT count
  mkStory("a2-s-enc9-own", "a2-enc-9", "Own Story");
  mkChapter("a2-c-enc9-own", "a2-s-enc9-own", 200, 12, 0);
  raw.comments.push({
    id: "a2-cm-9-own",
    chapter_id: "a2-c-enc9-own",
    author_id: "a2-enc-9",
    body: "Self",
    status: "visible",
    created_at: isoAgo(1),
    updated_at: isoAgo(1),
  });

  // Keepsake maker: 5 public active eligible keepsakes vs 4 public + 2 private
  mkStory("a2-s-pd", "a2-oth-0", "PD Source", { status: "complete", origin_type: "classic", pd_verified: true });
  mkChapter("a2-c-pd", "a2-s-pd", 300, 20, 0);
  const mkKs = (id, ownerId, vis) => {
    raw.keepsakes.push({
      id,
      owner_id: ownerId,
      story_id: "a2-s-pd",
      chapter_id: "a2-c-pd",
      excerpt: "Line",
      template: "classic-paper",
      echo: null,
      echo_public: false,
      visibility: vis,
      status: "active",
      slug: vis === "public" ? `k-${id}` : null,
      source_title: "PD Source",
      source_author_name: "Other 0",
      source_original_author: null,
      source_original_title: null,
      source_translator_name: null,
      source_adapter_name: null,
      source_edition: null,
      published_at: vis === "public" ? isoAgo(1) : null,
      eligibility_basis: vis === "public" ? "public-domain" : null,
      created_at: isoAgo(2),
      updated_at: isoAgo(1),
    });
  };
  for (let i = 0; i < 5; i++) mkKs(`a2-ks-ok-${i}`, "a2-ks-ok", "public");
  for (let i = 0; i < 4; i++) mkKs(`a2-ks-4p-${i}`, "a2-ks-4", "public");
  for (let i = 0; i < 2; i++) mkKs(`a2-ks-4r-${i}`, "a2-ks-4", "private");

  globalThis.localStorage.setItem("golpoghor-demo-v1", JSON.stringify(raw));
  const dpBadge = new DemoProvider();

  const b = await dpBadge.getUserBadges([
    "a2-founder", "a2-admin", "a2-plain", "a2-writer",
    "a2-novel-ok", "a2-novel-short", "a2-novel-ongoing",
    "a2-cons-ok", "a2-cons-miss", "a2-trans",
    "a2-enc-ok", "a2-enc-9", "a2-ks-ok", "a2-ks-4",
  ]);
  const future = ["readers_choice", "most_loved", "rising_writer", "top_writer", "popular_writer"];
  check("badges: founder awarded to @golponeer only", b["a2-founder"].includes("founder") && !b["a2-founder"].includes("admin"));
  check("badges: admin awarded to admin role only", b["a2-admin"].includes("admin") && !b["a2-admin"].includes("founder"));
  check("badges: non-qualifying reader gets no badges", b["a2-plain"].length === 0);
  check("badges: first_story & first_100_writers awarded cleanly",
    b["a2-writer"].includes("first_story") && b["a2-writer"].includes("first_100_writers") &&
    !b["a2-writer"].includes("completed_novel") && !b["a2-writer"].includes("translator") &&
    !b["a2-writer"].includes("consistent_writer") && !b["a2-writer"].includes("featured_writer"));
  check("badges: completed_novel requires complete AND >= 15,000 words",
    b["a2-novel-ok"].includes("completed_novel") &&
    !b["a2-novel-short"].includes("completed_novel") &&
    !b["a2-novel-ongoing"].includes("completed_novel"));
  check("badges: consistent_writer requires all 4 consecutive weeks",
    b["a2-cons-ok"].includes("consistent_writer") &&
    !b["a2-cons-miss"].includes("consistent_writer"));
  check("badges: translator awarded for published translated story",
    b["a2-trans"].includes("translator") && !b["a2-writer"].includes("translator"));
  check("badges: encourager requires >= 10 distinct OTHER writers' stories",
    b["a2-enc-ok"].includes("encourager") && !b["a2-enc-9"].includes("encourager"));
  check("badges: keepsake_maker requires >= 5 public keepsakes",
    b["a2-ks-ok"].includes("keepsake_maker") && !b["a2-ks-4"].includes("keepsake_maker"));
  check("badges: 5 future badges are never awarded",
    Object.values(b).every((list) => list.every((id) => !future.includes(id))));

  // Item 2: featured_writer badge + single notification + no dup + unfeature keeps notif + privacy
  await dpBadge.signIn("moderator@golpoghor.demo", "golpoghor-demo-2026");
  await dpBadge.setFeaturedPosition("a2-s-one", 3);
  const bAfterFeat = await dpBadge.getUserBadges(["a2-writer"]);
  check("featured: badge awarded on feature", bAfterFeat["a2-writer"].includes("featured_writer"));
  // Re-save / reorder already-featured story -> NO duplicate
  await dpBadge.setFeaturedPosition("a2-s-one", 4);
  await dpBadge.signOut();

  const writerSess = JSON.parse(globalThis.localStorage.getItem("golpoghor-demo-v1"));
  writerSess.sessionUserId = "a2-writer";
  globalThis.localStorage.setItem("golpoghor-demo-v1", JSON.stringify(writerSess));
  const dpWriter = new DemoProvider();
  const wNotifs = (await dpWriter.listNotifications()).filter((n) => n.type === "story_featured");
  check("featured: exactly one story_featured notification with story link",
    wNotifs.length === 1 && wNotifs[0].link === "/stories/one_story/a2-s-one");

  // Privacy: another user cannot read the notification
  writerSess.sessionUserId = "a2-plain";
  globalThis.localStorage.setItem("golpoghor-demo-v1", JSON.stringify(writerSess));
  const dpPlain = new DemoProvider();
  check("featured: third account cannot see story_featured notification",
    (await dpPlain.listNotifications()).every((n) => n.type !== "story_featured"));

  // Unfeature removes badge, keeps past notification
  await dpBadge.signIn("moderator@golpoghor.demo", "golpoghor-demo-2026");
  await dpBadge.setFeaturedPosition("a2-s-one", null);
  const bAfterUnfeat = await dpBadge.getUserBadges(["a2-writer"]);
  check("featured: unfeaturing removes featured_writer badge",
    !bAfterUnfeat["a2-writer"].includes("featured_writer"));
  writerSess.sessionUserId = "a2-writer";
  // Preserve latest db state
  const latestRaw = JSON.parse(globalThis.localStorage.getItem("golpoghor-demo-v1"));
  latestRaw.sessionUserId = "a2-writer";
  globalThis.localStorage.setItem("golpoghor-demo-v1", JSON.stringify(latestRaw));
  const dpWriterAfter = new DemoProvider();
  check("featured: past story_featured notification stays after unfeature",
    (await dpWriterAfter.listNotifications()).filter((n) => n.type === "story_featured").length === 1);

  // Item 3: Featured shelf returns >4 stories in exact admin order (5th story included)
  await dpWriterAfter.signIn("moderator@golpoghor.demo", "golpoghor-demo-2026");
  await dpWriterAfter.setFeaturedPosition("a2-s-nov-ok", 3);
  await dpWriterAfter.setFeaturedPosition("a2-s-nov-short", 4);
  await dpWriterAfter.setFeaturedPosition("a2-s-cons-ok", 5);
  await dpWriterAfter.setFeaturedPosition("a2-s-trans", 6);
  const shelf10 = await dpWriterAfter.listFeaturedStories(10);
  check("carousel: listFeaturedStories(10) returns featured stories only in admin order with 5th+ visible",
    shelf10.length === 6 &&
    shelf10.every((s) => s.featured_position != null) &&
    shelf10[4]?.id === "a2-s-cons-ok" &&
    shelf10[5]?.id === "a2-s-trans");
  // Empty featured list returns [] (no non-featured backfill)
  for (const s of shelf10) {
    await dpWriterAfter.setFeaturedPosition(s.id, null);
  }
  const emptyShelf = await dpWriterAfter.listFeaturedStories(10);
  check("carousel: listFeaturedStories(10) returns empty when nothing is featured",
    emptyShelf.length === 0);
  void dpA2;
}

// ---------------------------------------------------------------- Pack B1: comments upgrade
{
  const code = async (fn) => {
    try { await fn(); return null; } catch (e) { return e?.code ?? "err"; }
  };
  const dpB1 = new DemoProvider();
  await dpB1.signOut();

  // Sign in as author (tanvir) and create a fresh public story + chapter
  await dpB1.signIn("tanvir@golpoghor.demo", "golpoghor-demo-2026");
  const authorId = (await dpB1.getSession()).user.id;
  const authorUsername = (await dpB1.getProfile(authorId)).username;
  const b1Story = await dpB1.createStory({
    title: "B1 Comments Tale",
    slug: "b1-comments-tale",
    summary: "test story for Pack B1",
    language: "en",
    genre: "general",
    tags: [],
    content_notice: "",
  });
  const b1Ch = await dpB1.createChapter(b1Story.id, {
    title: "Chapter One",
    body: paragraphsToDoc(["Once upon a B1 test."]),
  });
  await dpB1.updateChapter(b1Ch.id, { status: "published" });
  await dpB1.updateStory(b1Story.id, { status: "ongoing" });

  // Author comments on own chapter -> NO self-notification
  const selfCm = await dpB1.createComment(b1Ch.id, "Author note on chapter one");
  const authorNotifsAfterSelf = (await dpB1.listNotifications()).filter(
    (n) => n.type === "comment_new" && n.data?.commentId === selfCm.id
  );
  check("b1: author commenting on own story sends no self-notification", authorNotifsAfterSelf.length === 0);

  // Author can like own comment
  const ownLike = await dpB1.toggleCommentLike(selfCm.id);
  check("b1: author can like own comment", ownLike.liked === true && ownLike.count === 1);

  // Author loving own comment sends NO self-notification
  const ownLove = await dpB1.toggleCommentAuthorLove(selfCm.id);
  check("b1: author can toggle author-love on own comment", ownLove === true);
  const authorLoveSelfNotif = (await dpB1.listNotifications()).filter(
    (n) => n.type === "comment_loved" && n.data?.commentId === selfCm.id
  );
  check("b1: loving own comment sends no self-notification", authorLoveSelfNotif.length === 0);
  await dpB1.signOut();

  // Signed-out cannot like or love
  check("b1: signed-out like refused", (await code(() => dpB1.toggleCommentLike(selfCm.id))) !== null);
  check("b1: signed-out author-love refused", (await code(() => dpB1.toggleCommentAuthorLove(selfCm.id))) !== null);

  // Second user (reader1: fresh signup) comments on chapter & likes
  await dpB1.signUp({
    email: "b1_reader@example.com",
    password: "secret12",
    username: "b1_reader",
    displayName: "B1 Reader",
  });
  const reader1Cm = await dpB1.createComment(b1Ch.id, "Loved this chapter!");
  const r1Like = await dpB1.toggleCommentLike(selfCm.id);
  check("b1: second user like increments count to 2", r1Like.liked === true && r1Like.count === 2);

  // Persistence check across new provider instance
  const dpB1Reload = new DemoProvider();
  const chListReload = await dpB1Reload.listComments(b1Ch.id);
  const selfCmReload = chListReload.find((c) => c.id === selfCm.id);
  check("b1: comment likes persist across reload", selfCmReload?.like_count === 2 && selfCmReload?.liked_by_me === true);

  // Non-author (reader1) cannot toggle author-love
  check("b1: commenter cannot set author-love",
    (await code(() => dpB1.toggleCommentAuthorLove(reader1Cm.id))) === "notAuthor");

  // Story-page comment is separate from chapter comments
  const storyCm = await dpB1.createStoryComment(b1Story.id, "Overall, a lovely book!");
  check("b1: story-page comment created with null chapter_id", storyCm.chapter_id === null && storyCm.story_id === b1Story.id);
  const chAfterStoryCm = await dpB1.listComments(b1Ch.id);
  const stAfterStoryCm = await dpB1.listStoryComments(b1Story.id);
  check("b1: story-page comment stays separate from chapter thread",
    chAfterStoryCm.length === 2 && stAfterStoryCm.length === 1 && stAfterStoryCm[0].id === storyCm.id);

  // Editing a comment sends no extra notification
  await dpB1.updateComment(reader1Cm.id, "Loved this chapter so much!");
  await dpB1.signOut();

  // Third user / non-author moderator (moderator@golpoghor.demo) replies, cannot author-love, cannot delete reader1's like
  await dpB1.signIn("moderator@golpoghor.demo", "golpoghor-demo-2026");
  const reply1 = await dpB1.createComment(b1Ch.id, "Totally agree with you!", reader1Cm.id);
  check("b1: reply linked under parent", reply1.parent_id === reader1Cm.id);
  check("b1: reply-to-reply rejected",
    (await code(() => dpB1.createComment(b1Ch.id, "Nested attempt", reply1.id))) === "generic");
  check("b1: non-author moderator cannot set author-love",
    (await code(() => dpB1.toggleCommentAuthorLove(reader1Cm.id))) === "notAuthor");
  // Toggle mod's own like on & off -> count goes 2 -> 3 -> 2 (reader1 & author likes untouched)
  const modLikeOn = await dpB1.toggleCommentLike(selfCm.id);
  const modLikeOff = await dpB1.toggleCommentLike(selfCm.id);
  check("b1: second/third user cannot remove others' likes",
    modLikeOn.count === 3 && modLikeOff.count === 2);
  // Privacy: third user cannot see story author's comment_new or reader1's comment_reply
  const modNotifs = await dpB1.listNotifications();
  check("b1: third user cannot see others' comment notifications",
    modNotifs.every((n) => n.data?.commentId !== reader1Cm.id && n.data?.commentId !== storyCm.id));

  // Story-page comment report target resolves to story URL with #comment- anchor
  const storyReportTarget = await dpB1.resolveReportTarget("comment", storyCm.id);
  check("b1: resolveReportTarget supports story-page comments",
    storyReportTarget?.url === `/stories/${authorUsername}/b1-comments-tale#comment-${storyCm.id}`);

  // Author loves reader1's comment twice (on -> off -> on) -> strictly 1 notification
  await dpB1.signOut();
  await dpB1.signIn("tanvir@golpoghor.demo", "golpoghor-demo-2026");
  const authorNewNotifs = (await dpB1.listNotifications()).filter(
    (n) => n.type === "comment_new" && (n.data?.commentId === reader1Cm.id || n.data?.commentId === storyCm.id)
  );
  check("b1: author receives comment_new for chapter & story comments with #comment- links (no dup on edit)",
    authorNewNotifs.length === 2 &&
    authorNewNotifs.some((n) => n.link === `/stories/${authorUsername}/b1-comments-tale/${b1Ch.slug}#comment-${reader1Cm.id}`) &&
    authorNewNotifs.some((n) => n.link === `/stories/${authorUsername}/b1-comments-tale#comment-${storyCm.id}`));

  check("b1: author loves reader1 comment (on)", (await dpB1.toggleCommentAuthorLove(reader1Cm.id)) === true);
  check("b1: author unloves reader1 comment (off)", (await dpB1.toggleCommentAuthorLove(reader1Cm.id)) === false);
  check("b1: author re-loves reader1 comment (on)", (await dpB1.toggleCommentAuthorLove(reader1Cm.id)) === true);
  await dpB1.signOut();

  // Reader1 receives comment_reply and exactly ONE comment_loved notification
  await dpB1.signIn("b1_reader@example.com", "secret12");
  const r1Notifs = await dpB1.listNotifications();
  const r1ReplyNotifs = r1Notifs.filter((n) => n.type === "comment_reply" && n.data?.commentId === reply1.id);
  const r1LovedNotifs = r1Notifs.filter((n) => n.type === "comment_loved" && n.data?.commentId === reader1Cm.id);
  check("b1: parent commenter notified on reply with #comment- link",
    r1ReplyNotifs.length === 1 &&
    r1ReplyNotifs[0].link === `/stories/${authorUsername}/b1-comments-tale/${b1Ch.slug}#comment-${reply1.id}`);
  check("b1: commenter receives exactly one comment_loved notification on re-love",
    r1LovedNotifs.length === 1 &&
    r1LovedNotifs[0].link === `/stories/${authorUsername}/b1-comments-tale/${b1Ch.slug}#comment-${reader1Cm.id}`);

  // Deleting parent comment cascades to reply and likes
  await dpB1.deleteComment(reader1Cm.id);
  const chAfterDel = await dpB1.listComments(b1Ch.id);
  check("b1: deleting parent cascades to reply",
    chAfterDel.every((c) => c.id !== reader1Cm.id && c.id !== reply1.id));
  await dpB1.signOut();

  // Verify author id used cleanly
  check("b1: author account valid", !!authorId);
}

// ---------------------------------------------------------------- Pack B2: follow, publish notifs, continue reading
{
  const code = async (fn) => {
    try { await fn(); return null; } catch (e) { return e?.code ?? "err"; }
  };
  const dpB2 = new DemoProvider();
  await dpB2.signOut();

  // Fresh author, follower, and third user
  await dpB2.signUp({ email: "b2_author@example.com", password: "secret12", username: "b2_author", displayName: "B2 Author" });
  const b2AuthorId = (await dpB2.getSession()).user.id;
  await dpB2.signOut();

  await dpB2.signUp({ email: "b2_follower@example.com", password: "secret12", username: "b2_follower", displayName: "B2 Follower" });
  const b2FollowerId = (await dpB2.getSession()).user.id;
  await dpB2.signOut();

  await dpB2.signUp({ email: "b2_third@example.com", password: "secret12", username: "b2_third", displayName: "B2 Third" });
  const b2ThirdId = (await dpB2.getSession()).user.id;
  await dpB2.signOut();

  // Signed-out follow refused & getProgress returns null
  check("b2: signed-out follow refused", (await code(() => dpB2.toggleFollow(b2AuthorId))) !== null);
  check("b2: signed-out getProgress returns null", (await dpB2.getProgress("nonexistent")) === null);

  // Self-follow refused
  await dpB2.signIn("b2_author@example.com", "secret12");
  check("b2: self-follow refused", (await code(() => dpB2.toggleFollow(b2AuthorId))) === "generic");
  await dpB2.signOut();

  // Follow -> counts update, persists, unfollow + refollow sends NO duplicate notification
  await dpB2.signIn("b2_follower@example.com", "secret12");
  check("b2: follow author returns true", (await dpB2.toggleFollow(b2AuthorId)) === true);
  check("b2: follower count is 1", (await dpB2.getFollowerCount(b2AuthorId)) === 1);
  check("b2: following count is 1", (await dpB2.getFollowingCount(b2FollowerId)) === 1);
  const dpB2Reload = new DemoProvider();
  check("b2: follow persists across reload", (await dpB2Reload.isFollowing(b2AuthorId)) === true);
  check("b2: unfollow returns false", (await dpB2.toggleFollow(b2AuthorId)) === false);
  check("b2: follower count drops to 0", (await dpB2.getFollowerCount(b2AuthorId)) === 0);
  check("b2: refollow returns true", (await dpB2.toggleFollow(b2AuthorId)) === true);
  const followerOwnNotifs = await dpB2.listNotifications();
  check("b2: follower does not self-notify on follow",
    followerOwnNotifs.every((n) => n.type !== "new_follower"));
  await dpB2.signOut();

  // Author receives exactly ONE new_follower notification with /authors/<username> link
  await dpB2.signIn("b2_author@example.com", "secret12");
  const followNotifs = (await dpB2.listNotifications()).filter(
    (n) => n.type === "new_follower" && n.data?.followerId === b2FollowerId
  );
  check("b2: author receives exactly one new_follower notification on refollow",
    followNotifs.length === 1 && followNotifs[0].link === "/authors/b2_follower");

  // Publish flow: draft story + publish ch1 -> NO new_chapter yet
  const b2Story = await dpB2.createStory({
    title: "B2 Journey",
    slug: "b2-journey",
    summary: "test story for Pack B2",
    language: "en",
    genre: "general",
    tags: [],
    content_notice: "",
  });
  const ch1 = await dpB2.createChapter(b2Story.id, {
    title: "Ch One",
    body: paragraphsToDoc(["Chapter one content."]),
  });
  await dpB2.updateChapter(ch1.id, { status: "published" });
  await dpB2.signOut();

  await dpB2.signIn("b2_follower@example.com", "secret12");
  check("b2: publishing chapter on draft story sends no notification",
    (await dpB2.listNotifications()).every((n) => n.data?.storyId !== b2Story.id));
  await dpB2.signOut();

  // Publish story (draft -> ongoing) -> follower receives new_story once
  await dpB2.signIn("b2_author@example.com", "secret12");
  await dpB2.updateStory(b2Story.id, { status: "ongoing" });
  // Edit story & toggle ongoing -> complete -> ongoing -> NO duplicate new_story
  await dpB2.updateStory(b2Story.id, { summary: "Updated summary" });
  await dpB2.updateStory(b2Story.id, { status: "complete" });
  await dpB2.updateStory(b2Story.id, { status: "ongoing" });
  // Author gets NO self new_story
  check("b2: author does not receive own new_story notification",
    (await dpB2.listNotifications()).every((n) => n.type !== "new_story"));

  // Publish ch2 on public story -> notifies follower ONCE
  const ch2 = await dpB2.createChapter(b2Story.id, {
    title: "Ch Two",
    body: paragraphsToDoc(["Chapter two content."]),
  });
  await dpB2.updateChapter(ch2.id, { status: "published" });
  // Edit ch2, reorder, unpublish + republish ch2 -> NO duplicate notification
  await dpB2.updateChapter(ch2.id, { title: "Ch Two Revised" });
  await dpB2.moveChapter(ch2.id, "up");
  await dpB2.updateChapter(ch2.id, { status: "unpublished" });
  await dpB2.updateChapter(ch2.id, { status: "published" });
  // Draft ch3 -> NO notification
  await dpB2.createChapter(b2Story.id, {
    title: "Ch Three Draft",
    body: paragraphsToDoc(["Not yet published."]),
  });
  // Author gets NO self new_chapter
  check("b2: author does not receive own new_chapter notification",
    (await dpB2.listNotifications()).every((n) => n.type !== "new_chapter"));
  await dpB2.signOut();

  // Follower checks exact counts: 1 new_story, 1 new_chapter (ch2), 0 for draft ch3 / edits / republish
  await dpB2.signIn("b2_follower@example.com", "secret12");
  const fNotifs = await dpB2.listNotifications();
  const fStoryNotifs = fNotifs.filter((n) => n.type === "new_story" && n.data?.storyId === b2Story.id);
  const fChNotifs = fNotifs.filter((n) => n.type === "new_chapter" && n.data?.storyId === b2Story.id);
  check("b2: follower receives exactly one new_story notification with story link",
    fStoryNotifs.length === 1 && fStoryNotifs[0].link === "/stories/b2_author/b2-journey");
  check("b2: follower receives exactly one new_chapter notification for ch2 (no edit/reorder/republish/draft dup)",
    fChNotifs.length === 1 && fChNotifs[0].data?.chapterId === ch2.id && fChNotifs[0].link === `/stories/b2_author/b2-journey/${ch2.slug}`);

  // Opt-out suppresses new_story and new_chapter
  await dpB2.updateNotificationPrefs({ new_chapter: false });
  await dpB2.signOut();
  await dpB2.signIn("b2_author@example.com", "secret12");
  const chOptOut = await dpB2.createChapter(b2Story.id, {
    title: "Ch Opt Out",
    body: paragraphsToDoc(["Should not notify opted-out follower."]),
  });
  await dpB2.updateChapter(chOptOut.id, { status: "published" });
  const optStory = await dpB2.createStory({
    title: "B2 Opt Out Story",
    slug: "b2-opt-out-story",
    summary: "test opt out",
    language: "en",
    genre: "general",
    tags: [],
    content_notice: "",
  });
  const optCh = await dpB2.createChapter(optStory.id, {
    title: "Only Ch",
    body: paragraphsToDoc(["Body."]),
  });
  await dpB2.updateChapter(optCh.id, { status: "published" });
  await dpB2.updateStory(optStory.id, { status: "ongoing" });
  await dpB2.signOut();

  await dpB2.signIn("b2_follower@example.com", "secret12");
  const fAfterOptOut = await dpB2.listNotifications();
  check("b2: opt-out suppresses both new_chapter and new_story",
    fAfterOptOut.every((n) => n.data?.chapterId !== chOptOut.id && n.data?.storyId !== optStory.id));

  // Continue Reading: start ch1 of multi-chapter b2Story -> appears in inProgress
  await dpB2.saveProgress(b2Story.id, ch1.id, { scrollRatio: 0.45, blockIndex: 0, blockOffset: 0.45 });
  const ip1 = await dpB2.getInProgressStories();
  const entry = ip1.find((x) => x.story.id === b2Story.id);
  check("b2: continue reading shows started multi-chapter story at ch1 with saved ratio",
    !!entry && entry.progress.chapter_id === ch1.id && Math.abs(entry.progress.scroll_ratio - 0.45) < 1e-6);

  // Privacy: third user cannot see follower's progress OR author's new_follower notification
  await dpB2.signOut();
  await dpB2.signIn("b2_third@example.com", "secret12");
  check("b2: third user cannot read follower's reading progress",
    (await dpB2.getProgress(b2Story.id)) === null &&
    (await dpB2.getInProgressStories()).every((x) => x.story.id !== b2Story.id));
  check("b2: third user cannot see author's new_follower notification",
    (await dpB2.listNotifications()).every((n) => n.type !== "new_follower"));
  await dpB2.signOut();

  // Finishing all published chapters removes story from Continue Reading into Finished
  await dpB2.signIn("b2_follower@example.com", "secret12");
  const pubChs = await dpB2.listChapters(b2Story.id, { publishedOnly: true });
  for (const c of pubChs) await dpB2.setChapterFinished(b2Story.id, c.id, true);
  check("b2: finished story leaves Continue Reading shelf",
    (await dpB2.getInProgressStories()).every((x) => x.story.id !== b2Story.id));
  check("b2: finished story appears in Finished shelf",
    (await dpB2.getFinishedStories()).some((s) => s.id === b2Story.id));
  await dpB2.signOut();

  // Publishing a new chapter heals auto-finish and brings story back to Continue Reading
  await dpB2.signIn("b2_author@example.com", "secret12");
  const chExtra = await dpB2.createChapter(b2Story.id, {
    title: "Bonus Chapter",
    body: paragraphsToDoc(["New chapter after completion."]),
  });
  await dpB2.updateChapter(chExtra.id, { status: "published" });
  await dpB2.signOut();

  await dpB2.signIn("b2_follower@example.com", "secret12");
  check("b2: new chapter returns auto-finished story to Continue Reading",
    (await dpB2.getInProgressStories()).some((x) => x.story.id === b2Story.id));
  await dpB2.signOut();
  void b2ThirdId;
}

// ---------------------------------------------------------------- Pack C1: keepsake display upgrade
{
  const { keepsakeFontTier, getKeepsakePalette, CARD_W, CARD_H, FOOTER_H, FOOTER_TOP_Y } = card;
  check("c1: canvas export is exact 4:5 (1080x1350)", CARD_W === 1080 && CARD_H === 1350 && FOOTER_TOP_Y === CARD_H - FOOTER_H);

  // Font scaling tiers: ~10 words -> ~100 words -> ~1,000 chars monotonically decrease
  const tShortEn = keepsakeFontTier("Some rain falls quietly tonight across the old roof.");
  const tMedEn = keepsakeFontTier("word ".repeat(85).trim());
  const tLongEn = keepsakeFontTier("passage ".repeat(120).trim());
  check("c1: EN font tiers decrease across short/medium/long",
    tShortEn.canvasPx === 54 && tMedEn.canvasPx < tShortEn.canvasPx && tLongEn.canvasPx === 24);

  const tShortBn = keepsakeFontTier("বৃষ্টির শব্দে আজ পুরনো চিঠির কথা মনে পড়ছে।");
  const tLongBn = keepsakeFontTier("গল্পের প্রতিটি পাতায় লুকিয়ে থাকে সময়ের নীরব প্রতিধ্বনি। ".repeat(16).trim());
  check("c1: BN font tiers decrease across short/long",
    tShortBn.canvasPx === 54 && tLongBn.canvasPx === 24);

  // Echo bumps tier down by one step for short quotes
  const tShortEcho = keepsakeFontTier("Short line.", true);
  check("c1: echo steps font tier down cleanly", tShortEcho.canvasPx < keepsakeFontTier("Short line.", false).canvasPx);

  // Prototype-pollution safety on template lookup
  const protoPal = getKeepsakePalette("__proto__");
  const ctorPal = getKeepsakePalette("constructor");
  const tsPal = getKeepsakePalette("toString");
  check("c1: getKeepsakePalette guards prototype keys with fallback",
    protoPal.bg === getKeepsakePalette("classic-paper").bg &&
    ctorPal.bg === getKeepsakePalette("classic-paper").bg &&
    tsPal.bg === getKeepsakePalette("classic-paper").bg);

  // Story-page keepsakes + cover hydration
  const dpC1 = new DemoProvider();
  await dpC1.signOut();
  await dpC1.signIn("nusrat@golpoghor.demo", "golpoghor-demo-2026");
  const { stories: c1Stories } = await dpC1.listStories({ authorId: (await dpC1.getSession()).user.id, limit: 10 });
  const c1Story = c1Stories.find((s) => s.slug === "borshar-chithi") ?? c1Stories[0];
  const c1AuthorUsername = (await dpC1.getProfile((await dpC1.getSession()).user.id)).username;
  const kShort = await dpC1.createKeepsake({ storyId: c1Story.id, excerpt: "বৃষ্টির রাতে পুরনো খাম।", template: "midnight", echo: "First echo" });
  const kPrivate = await dpC1.createKeepsake({ storyId: c1Story.id, excerpt: "শুধু নিজের জন্য।", template: "classic-paper" });
  const kLong = await dpC1.createKeepsake({ storyId: c1Story.id, excerpt: "আকাশ মেঘলা হয়ে এলে মনে পড়ে সেই পুরনো বারান্দার কথা। ".repeat(18).trim(), template: "neer" });
  await dpC1.publishKeepsake(kShort.id);
  await dpC1.publishKeepsake(kLong.id);
  await dpC1.updateKeepsake(kShort.id, { echo_public: true });

  const mineC1 = await dpC1.listMyKeepsakes();
  check("c1: listMyKeepsakes hydrates source_cover_path",
    mineC1.some((k) => k.id === kShort.id && k.source_cover_path === c1Story.cover_path));

  await dpC1.signOut();
  const byStory = await dpC1.listPublicKeepsakesByStory(c1AuthorUsername, c1Story.slug);
  check("c1: listPublicKeepsakesByStory returns public active keepsakes with cover_path only",
    byStory.some((k) => k.id === kShort.id && k.source_cover_path === c1Story.cover_path && k.echo === "First echo") &&
    byStory.some((k) => k.id === kLong.id) &&
    byStory.every((k) => k.id !== kPrivate.id));

  // Unrelated story returns empty
  const byOther = await dpC1.listPublicKeepsakesByStory(c1AuthorUsername, "no-such-story-slug");
  check("c1: listPublicKeepsakesByStory returns [] for unknown story", byOther.length === 0);

  // Clean up test keepsakes
  await dpC1.signIn("nusrat@golpoghor.demo", "golpoghor-demo-2026");
  await dpC1.deleteKeepsake(kShort.id);
  await dpC1.deleteKeepsake(kPrivate.id);
  await dpC1.deleteKeepsake(kLong.id);
  await dpC1.signOut();
}

// ---------------------------------------------------------------- Pack C2: keepsake art templates + keepsake likes
{
  const code = async (fn) => {
    try { await fn(); return null; } catch (e) { return e?.code ?? "err"; }
  };
  const { CARD_TEMPLATES, keepsakeTemplateLabelKey, keepsakeFontTier } = card;
  const newTemplates = ["ink-wash", "botanical-deep", "maroon-atelier", "starlit-night"];
  check("c2: all 4 new art templates defined in CARD_TEMPLATES",
    newTemplates.every((tpl) => Object.hasOwn(CARD_TEMPLATES, tpl)));
  check("c2: keepsakeTemplateLabelKey guards prototype keys safely",
    keepsakeTemplateLabelKey("__proto__") === "templateClassicPaper" &&
    keepsakeTemplateLabelKey("ink-wash") === "templateInkWash" &&
    keepsakeTemplateLabelKey("starlit-night") === "templateStarlitNight");
  // Font tiers intentionally unchanged from Pack C1
  check("c2: font tiers unchanged (54 -> 44 -> 36 -> 30 -> 24)",
    keepsakeFontTier("Short line.").canvasPx === 54 &&
    keepsakeFontTier("a ".repeat(40)).canvasPx === 44 &&
    keepsakeFontTier("a ".repeat(100)).canvasPx === 36 &&
    keepsakeFontTier("a ".repeat(200)).canvasPx === 30 &&
    keepsakeFontTier("a ".repeat(320)).canvasPx === 24);

  const dpC2 = new DemoProvider();
  await dpC2.signOut();
  await dpC2.signUp({ email: "c2_keeper@example.com", password: "secret12", username: "c2_keeper", displayName: "C2 Keeper" });
  const c2KeeperId = (await dpC2.getSession()).user.id;
  const c2Story = await dpC2.createStory({
    title: "C2 Art Story",
    slug: "c2-art-story",
    summary: "test story for Pack C2",
    language: "en",
    genre: "general",
    tags: [],
    content_notice: "",
  });
  const c2Ch = await dpC2.createChapter(c2Story.id, {
    title: "Chapter 1",
    body: paragraphsToDoc(["Quiet ink on warm paper."]),
  });
  await dpC2.updateChapter(c2Ch.id, { status: "published" });
  await dpC2.updateStory(c2Story.id, { status: "ongoing", cover_path: `demo:C2:en` });

  // bg_style defaults to "cover" and honors "template"
  const kCover = await dpC2.createKeepsake({ storyId: c2Story.id, excerpt: "Cover background quote.", template: "classic-paper" });
  const kArt = await dpC2.createKeepsake({ storyId: c2Story.id, excerpt: "Template art quote.", template: "starlit-night", bgStyle: "template" });
  const kPriv = await dpC2.createKeepsake({ storyId: c2Story.id, excerpt: "Private secret quote.", template: "ink-wash", bgStyle: "template" });
  check("c2: bg_style defaults to cover and stores template choice",
    kCover.bg_style === "cover" && kArt.bg_style === "template" && kPriv.bg_style === "template");

  await dpC2.publishKeepsake(kCover.id);
  await dpC2.publishKeepsake(kArt.id);

  // Edit bg_style later
  const kCoverFlipped = await dpC2.updateKeepsake(kCover.id, { bg_style: "template" });
  check("c2: bg_style can be updated later", kCoverFlipped.bg_style === "template");
  await dpC2.updateKeepsake(kCover.id, { bg_style: "cover" });

  // Verify public projection reflects bg_style
  const pubArt = await dpC2.getPublicKeepsake((await dpC2.getKeepsake(kArt.id)).slug);
  const pubCov = await dpC2.getPublicKeepsake((await dpC2.getKeepsake(kCover.id)).slug);
  check("c2: public keepsake preserves bg_style",
    pubArt?.bg_style === "template" && pubCov?.bg_style === "cover");

  // Private keepsake cannot be liked (even by owner)
  check("c2: private keepsake is not likeable",
    (await code(() => dpC2.toggleKeepsakeLike(kPriv.id))) === "notFound");

  // Own-like allowed on public keepsake, NO self-notification
  const ownLike = await dpC2.toggleKeepsakeLike(kArt.id);
  check("c2: owner can like own public keepsake", ownLike.liked === true && ownLike.count === 1);
  check("c2: self-like sends no keepsake_liked notification",
    (await dpC2.listNotifications()).every((n) => n.type !== "keepsake_liked"));
  await dpC2.signOut();

  // Signed-out cannot like
  check("c2: signed-out keepsake like refused",
    (await code(() => dpC2.toggleKeepsakeLike(kArt.id))) !== null);

  // Second user likes -> count 2, persists; unlike + relike sends NO duplicate
  await dpC2.signUp({ email: "c2_reader@example.com", password: "secret12", username: "c2_reader", displayName: "C2 Reader" });
  const rLike1 = await dpC2.toggleKeepsakeLike(kArt.id);
  check("c2: second user like increments count to 2", rLike1.liked === true && rLike1.count === 2);
  const dpC2Reload = new DemoProvider();
  const reloadPub = await dpC2Reload.getPublicKeepsake(pubArt.slug);
  check("c2: keepsake likes persist across reload",
    reloadPub?.like_count === 2 && reloadPub?.liked_by_me === true);
  // Private keepsake also refused to second user (no existence leak)
  check("c2: second user cannot like private keepsake",
    (await code(() => dpC2.toggleKeepsakeLike(kPriv.id))) === "notFound");
  // Unlike & relike: owner's like untouched (count 2 -> 1 -> 2)
  const rUnlike = await dpC2.toggleKeepsakeLike(kArt.id);
  const rRelike = await dpC2.toggleKeepsakeLike(kArt.id);
  check("c2: second user cannot remove first user's like",
    rUnlike.count === 1 && rRelike.count === 2);
  await dpC2.signOut();

  // Third user cannot see keeper's notification
  await dpC2.signUp({ email: "c2_third@example.com", password: "secret12", username: "c2_third", displayName: "C2 Third" });
  check("c2: third user cannot see keeper's keepsake_liked notification",
    (await dpC2.listNotifications()).every((n) => n.type !== "keepsake_liked"));
  await dpC2.signOut();

  // Keeper receives exactly ONE keepsake_liked notification linking to /k/<slug>
  await dpC2.signIn("c2_keeper@example.com", "secret12");
  const kNotifs = (await dpC2.listNotifications()).filter(
    (n) => n.type === "keepsake_liked" && n.data?.keepsakeId === kArt.id
  );
  check("c2: keeper receives exactly one keepsake_liked notification on relike",
    kNotifs.length === 1 && kNotifs[0].link === `/k/${pubArt.slug}`);
  await dpC2.signOut();
  void c2KeeperId;
}

// ======================================================= Pack C3: discovery shelves + continue reading remove
{
  const dpC3 = new DemoProvider();
  dpC3.resetDemo();

  // Helper: publish a story with 1 published chapter for the signed-in user
  async function publishDemoStory(title, slug, opts = {}) {
    const st = await dpC3.createStory({
      title,
      slug,
      summary: "Pack C3 test story",
      language: opts.language ?? "en",
      genre: "সমকালীন",
      tags: [],
      origin_type: opts.origin_type ?? "original",
      original_author: opts.original_author ?? null,
    });
    const ch = await dpC3.createChapter(st.id, {
      title: "Ch 1",
      slug: "ch-1",
      body: { type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: "Hello world for Pack C3 testing." }] }] },
    });
    await dpC3.updateChapter(ch.id, { status: "published" });
    await dpC3.updateStory(st.id, { status: "complete" });
    return st;
  }

  const rawDb = () => JSON.parse(localStorage.getItem("golpoghor-demo-v1"));
  const saveRawDb = (db) => {
    localStorage.setItem("golpoghor-demo-v1", JSON.stringify(db));
    dpC3.db = db;
  };

  // Seed a classic story, a seed-account ('golponeer') story, and 2 debuting authors
  await dpC3.signUp({ email: "c3_seed@example.com", password: "secret12", username: "golponeer", displayName: "GolpoNeer" });
  const seedStory = await publishDemoStory("Seed House Story", "c3-seed-story");
  await dpC3.signOut();

  await dpC3.signUp({ email: "c3_classic_u@example.com", password: "secret12", username: "c3_classic_u", displayName: "C3 Classic Uploader" });
  const classicStory = await publishDemoStory("Classic Story", "c3-classic-story", { origin_type: "classic", original_author: "Old Author" });
  // Mark a separate story pd_verified to verify exclusion
  const pdStory = await publishDemoStory("PD Story", "c3-pd-story");
  await dpC3.signOut();

  await dpC3.signUp({ email: "c3_writer1@example.com", password: "secret12", username: "c3_writer1", displayName: "Writer One" });
  const w1First = await publishDemoStory("Writer1 First", "c3-w1-first");
  const w1Second = await publishDemoStory("Writer1 Second", "c3-w1-second");
  await dpC3.signOut();

  await dpC3.signUp({ email: "c3_writer2@example.com", password: "secret12", username: "c3_writer2", displayName: "Writer Two" });
  const w2First = await publishDemoStory("Writer2 First", "c3-w2-first");
  await dpC3.signOut();

  // Backdate/adjust timestamps cleanly for deterministic ordering
  {
    const db = rawDb();
    const setPub = (id, daysAgoNum) => {
      const s = db.stories.find((x) => x.id === id);
      if (s) s.published_at = new Date(Date.now() - daysAgoNum * 86400000).toISOString();
    };
    setPub(seedStory.id, 0.05);
    setPub(classicStory.id, 0.04);
    setPub(pdStory.id, 0.03);
    const pd = db.stories.find((x) => x.id === pdStory.id);
    if (pd) pd.pd_verified = true;
    setPub(w1First.id, 2);
    setPub(w1Second.id, 0.1);
    setPub(w2First.id, 1);
    saveRawDb(db);
  }

  const nw = await dpC3.listNewWriterStories(10);
  check("c3: new writers excludes golponeer seed account",
    nw.every((s) => s.id !== seedStory.id && s.author?.username !== "golponeer"));
  check("c3: new writers excludes classic and pd_verified stories",
    nw.every((s) => s.id !== classicStory.id && s.id !== pdStory.id));
  check("c3: new writers keeps only each author's first published story",
    nw.some((s) => s.id === w1First.id) && nw.every((s) => s.id !== w1Second.id));
  check("c3: new writers orders newest debuting author first",
    nw[0]?.id === w2First.id && nw[1]?.id === w1First.id);
  check("c3: new writers respects cap",
    (await dpC3.listNewWriterStories(1)).length === 1);

  // Rising Stories: empty when no 14-day signal
  check("c3: rising stories hidden (empty) when no 14-day signal",
    (await dpC3.listRisingStories()).length === 0);

  // Add signals: w1First gets 1 comment (4) + 1 like (3) = 7; w2First gets 1 view (1) = 1;
  // also give a Featured story huge activity and an old (>14d) like to verify exclusions.
  const featuredList = await dpC3.listFeaturedStories(1);
  const featId = featuredList[0]?.id;
  {
    const db = rawDb();
    const nowIso = new Date().toISOString();
    const oldIso = new Date(Date.now() - 20 * 86400000).toISOString();
    const todayDate = nowIso.slice(0, 10);
    const oldDate = oldIso.slice(0, 10);
    const readerId = db.profiles.find((p) => p.username === "c3_writer2").id;
    // Featured story: 5 likes today -> must be excluded when excludeFeatured=true
    if (featId) {
      for (let i = 0; i < 5; i++) {
        db.likes.push({ user_id: `${readerId}-${i}`, story_id: featId, created_at: nowIso });
      }
    }
    // w1First: 1 visible comment (4) + 1 hidden comment (0) + 1 recent like (3) + 1 old like (0) = 7
    db.comments.push({
      id: "c3-cm-vis",
      story_id: w1First.id,
      chapter_id: null,
      parent_id: null,
      author_id: readerId,
      body: "Great debut!",
      status: "visible",
      author_loved: false,
      author_loved_at: null,
      created_at: nowIso,
      updated_at: nowIso,
    });
    db.comments.push({
      id: "c3-cm-hid",
      story_id: w1Second.id,
      chapter_id: null,
      parent_id: null,
      author_id: readerId,
      body: "Hidden",
      status: "hidden",
      author_loved: false,
      author_loved_at: null,
      created_at: nowIso,
      updated_at: nowIso,
    });
    db.likes.push({ user_id: readerId, story_id: w1First.id, created_at: nowIso });
    db.likes.push({ user_id: readerId, story_id: w1Second.id, created_at: oldIso });
    // w2First: 1 recent view (1) + 1 old view (0) = 1
    db.storyViews.push({ story_id: w2First.id, viewer_id: readerId, anon_id: null, viewer_key: `u:${readerId}`, viewed_on: todayDate, created_at: nowIso });
    db.storyViews.push({ story_id: w1Second.id, viewer_id: readerId, anon_id: null, viewer_key: `u:${readerId}`, viewed_on: oldDate, created_at: oldIso });
    // Public keepsake like (3) on w2First -> total w2First = 1 + 3 = 4; private keepsake like (0) on w1Second
    const author1 = db.profiles.find((p) => p.username === "c3_writer1");
    db.keepsakes.push({
      id: "c3-k-pub",
      owner_id: author1.id,
      story_id: w2First.id,
      chapter_id: null,
      slug: "c3-k-pub",
      excerpt: "Nice line",
      template: "classic-paper",
      bg_style: "cover",
      echo: null,
      echo_public: false,
      visibility: "public",
      status: "active",
      eligibility_basis: "owner",
      source_title: "Writer2 First",
      source_author_name: "Writer Two",
      source_original_author: null,
      source_original_title: null,
      source_translator_name: null,
      source_adapter_name: null,
      source_edition: null,
      published_at: nowIso,
      created_at: nowIso,
      updated_at: nowIso,
    });
    db.keepsakes.push({
      id: "c3-k-priv",
      owner_id: author1.id,
      story_id: w1Second.id,
      chapter_id: null,
      slug: "c3-k-priv",
      excerpt: "Secret line",
      template: "classic-paper",
      bg_style: "cover",
      echo: null,
      echo_public: false,
      visibility: "private",
      status: "active",
      eligibility_basis: null,
      source_title: "Writer1 Second",
      source_author_name: "Writer One",
      source_original_author: null,
      source_original_title: null,
      source_translator_name: null,
      source_adapter_name: null,
      source_edition: null,
      published_at: null,
      created_at: nowIso,
      updated_at: nowIso,
    });
    // Make w2First's keepsake owner-eligible (author2 owns it)
    const pubK = db.keepsakes.find((k) => k.id === "c3-k-pub");
    pubK.owner_id = readerId;
    db.keepsakeLikes.push({ keepsake_id: "c3-k-pub", user_id: author1.id, created_at: nowIso });
    db.keepsakeLikes.push({ keepsake_id: "c3-k-priv", user_id: author1.id, created_at: nowIso });
    saveRawDb(db);
  }

  const risingDefault = await dpC3.listRisingStories({ limit: 10, excludeFeatured: true });
  check("c3: rising stories excludes featured by default",
    !featId || risingDefault.every((s) => s.id !== featId));
  check("c3: rising stories ignores hidden comments, private keepsake likes, and >14d events",
    risingDefault.every((s) => s.id !== w1Second.id));
  check("c3: rising stories orders by 14-day weighted score (7 > 4)",
    risingDefault[0]?.id === w1First.id && risingDefault[1]?.id === w2First.id);
  const risingIncl = await dpC3.listRisingStories({ limit: 10, excludeFeatured: false });
  check("c3: rising stories includes featured when excludeFeatured is false",
    !featId || risingIncl[0]?.id === featId);

  // Continue Reading remove: owner-only, removes target story only
  await dpC3.signIn("c3_writer1@example.com", "secret12");
  await dpC3.saveProgress(w1First.id, null, { scrollRatio: 0.4 });
  await dpC3.saveProgress(w2First.id, null, { scrollRatio: 0.7 });
  check("c3: two progress rows exist before remove",
    (await dpC3.getInProgressStories()).length === 2);
  await dpC3.signOut();

  // Another user calling removeProgress does not affect writer1's row
  await dpC3.signIn("c3_writer2@example.com", "secret12");
  await dpC3.removeProgress(w1First.id);
  await dpC3.signOut();

  await dpC3.signIn("c3_writer1@example.com", "secret12");
  check("c3: other user cannot delete writer1's progress",
    (await dpC3.getInProgressStories()).length === 2);
  await dpC3.removeProgress(w1First.id);
  const remaining = await dpC3.getInProgressStories();
  check("c3: removeProgress deletes only target story and keeps others",
    remaining.length === 1 && remaining[0].story.id === w2First.id);
  await dpC3.signOut();
}

// ======================================================= Pack D1: Sami Chisti New Writers reproduction
{
  const dpD1 = new DemoProvider();
  dpD1.resetDemo();

  async function publishD1Story(title, slug, opts = {}) {
    const st = await dpD1.createStory({
      title,
      slug,
      summary: "Pack D1 New Writers reproduction story",
      language: "bn",
      genre: "রোমান্স",
      tags: [],
      origin_type: opts.origin_type ?? "original",
      original_author: opts.original_author ?? null,
    });
    const ch = await dpD1.createChapter(st.id, {
      title: "অধ্যায় ১",
      slug: "ch-1",
      body: { type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: "পরীক্ষামূলক গল্পের প্রথম অধ্যায়।" }] }] },
    });
    await dpD1.updateChapter(ch.id, { status: "published" });
    await dpD1.updateStory(st.id, { status: opts.status ?? "ongoing" });
    return st;
  }

  const rawDb = () => JSON.parse(localStorage.getItem("golpoghor-demo-v1"));
  const saveRawDb = (db) => {
    localStorage.setItem("golpoghor-demo-v1", JSON.stringify(db));
    dpD1.db = db;
  };

  // Seed account (@golponeer) + classic story (must stay excluded)
  await dpD1.signUp({ email: "d1_seed@example.com", password: "secret12", username: "golponeer", displayName: "GolpoNeer" });
  const seedStory = await publishD1Story("Seed Story", "d1-seed-story");
  await dpD1.signOut();

  await dpD1.signUp({ email: "d1_classic@example.com", password: "secret12", username: "d1_classic", displayName: "Classic Uploader" });
  const classicStory = await publishD1Story("Classic Story", "d1-classic-story", { origin_type: "classic", original_author: "Old Classic Author" });
  await dpD1.signOut();

  // Three real writers: Risad (10d ago), Sami Chisti mis-marked as classic (3d ago), MR Tufajjol (2d ago)
  await dpD1.signUp({ email: "d1_risad@example.com", password: "secret12", username: "d1_risad", displayName: "Risad E Rabby" });
  const risadStory = await publishD1Story("প্রভালয়", "d1-probhaloy");
  await dpD1.signOut();

  await dpD1.signUp({ email: "d1_sami@example.com", password: "secret12", username: "d1_sami", displayName: "Sami Chisti" });
  const samiStory = await publishD1Story("প্রফেসর ঈশান", "d1-professor-ishan", {
    origin_type: "classic",
    original_author: "Sami Chisti",
  });
  await dpD1.signOut();

  await dpD1.signUp({ email: "d1_tufajjol@example.com", password: "secret12", username: "d1_tufajjol", displayName: "MR TUFAJJOL" });
  const tufajjolStory = await publishD1Story("কাগজের নৌকায় এক লাইন", "d1-kagojer-noukay", { status: "complete" });
  await dpD1.signOut();

  // Match production timestamps, pd_verified, and featured_position
  {
    const db = rawDb();
    const patch = (id, fn) => {
      const s = db.stories.find((x) => x.id === id);
      if (s) fn(s);
    };
    const daysAgoIso = (d) => new Date(Date.now() - d * 86400000).toISOString();
    patch(seedStory.id, (s) => { s.published_at = daysAgoIso(1); });
    patch(classicStory.id, (s) => { s.published_at = daysAgoIso(1); s.pd_verified = true; });
    patch(tufajjolStory.id, (s) => { s.published_at = daysAgoIso(2); s.featured_position = 5; });
    patch(samiStory.id, (s) => { s.published_at = daysAgoIso(3); s.pd_verified = false; s.featured_position = 6; });
    patch(risadStory.id, (s) => { s.published_at = daysAgoIso(10); s.featured_position = 4; });
    saveRawDb(db);
  }

  // BEFORE fix: reproduces exact live bug — only Tufajjol + Risad appear among the D1 writers; Sami excluded because origin_type='classic'
  const beforeFix = await dpD1.listNewWriterStories(10);
  const d1Ids = new Set([tufajjolStory.id, samiStory.id, risadStory.id]);
  const beforeD1 = beforeFix.filter((s) => d1Ids.has(s.id));
  check("d1: BEFORE fix reproduces Sami Chisti missing (origin_type=classic)",
    beforeD1.length === 2 &&
    beforeD1[0]?.id === tufajjolStory.id &&
    beforeD1[1]?.id === risadStory.id &&
    beforeFix.every((s) => s.id !== samiStory.id));

  // Fix data marking: set Sami's story to origin_type='original', original_author=null
  await dpD1.signIn("d1_sami@example.com", "secret12");
  await dpD1.updateStory(samiStory.id, { origin_type: "original", original_author: null });
  await dpD1.signOut();

  // AFTER fix: Sami appears in exact debut order while seed and classic stay excluded
  const afterFix = await dpD1.listNewWriterStories(10);
  const afterD1 = afterFix.filter((s) => d1Ids.has(s.id));
  check("d1: AFTER fix includes Sami Chisti in debut order (Tufajjol -> Sami -> Risad)",
    afterD1.length === 3 &&
    afterD1[0]?.id === tufajjolStory.id &&
    afterD1[1]?.id === samiStory.id &&
    afterD1[2]?.id === risadStory.id);
  check("d1: AFTER fix still excludes golponeer seed and classic stories",
    afterFix.every((s) => s.id !== seedStory.id && s.id !== classicStory.id));
}

// ======================================================= Pack D2: anthology, milestones, digest, Start Here ceiling, comment hide, search & streak helpers
{
  const [{ searchGuides }, { searchClassicAuthors }, { mergeWeekReadingDays }] = await Promise.all([
    import("../src/lib/guides.ts"),
    import("../src/lib/classic-authors.ts"),
    import("../src/lib/reading-streak.ts"),
  ]);

  const dpD2 = new DemoProvider();
  dpD2.resetDemo();

  const rawDb = () => JSON.parse(localStorage.getItem("golpoghor-demo-v1"));
  const saveRawDb = (db) => {
    localStorage.setItem("golpoghor-demo-v1", JSON.stringify(db));
    dpD2.db = db;
  };
  const expectThrow = async (fn, name) => {
    let threw = false;
    try { await fn(); } catch { threw = true; }
    check(name, threw);
  };

  async function publishD2Story(title, slug, opts = {}) {
    const st = await dpD2.createStory({
      title,
      slug,
      summary: "Pack D2 test story",
      language: opts.language ?? "bn",
      genre: "রোমান্স",
      tags: [],
      origin_type: "original",
    });
    const text = opts.bodyText ?? Array(40).fill("গল্পের পরীক্ষামূলক বাক্য।").join(" ");
    const ch = await dpD2.createChapter(st.id, {
      title: "অধ্যায় ১",
      slug: "ch-1",
      body: { type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text }] }] },
    });
    await dpD2.updateChapter(ch.id, { status: "published" });
    await dpD2.updateStory(st.id, { status: opts.status ?? "ongoing", cover_path: opts.cover_path ?? null });
    return { st, ch };
  }

  // Accounts
  await dpD2.signUp({ email: "d2_writer@example.com", password: "secret12", username: "d2_writer", displayName: "D2 Writer" });
  const writerId = (await dpD2.getSession()).user.id;
  const { st: wPub, ch: wCh } = await publishD2Story("শরতের মেঘ", "d2-shoroter-megh");
  const wDraft = await dpD2.createStory({ title: "খসড়া গল্প", slug: "d2-draft", summary: "Draft", language: "bn", genre: "রোমান্স", tags: [] });
  await dpD2.signOut();

  await dpD2.signUp({ email: "d2_writer2@example.com", password: "secret12", username: "d2_writer2", displayName: "D2 Writer 2" });
  const { st: w2Pub } = await publishD2Story("অন্য গল্প", "d2-onno-golpo");
  await dpD2.signOut();

  await dpD2.signUp({ email: "d2_reader@example.com", password: "secret12", username: "d2_reader", displayName: "D2 Reader" });
  await dpD2.signOut();

  await dpD2.signUp({ email: "d2_idle@example.com", password: "secret12", username: "d2_idle", displayName: "D2 Idle" });
  await publishD2Story("নীরব গল্প", "d2-nirob-golpo");
  await dpD2.signOut();

  // --- Anthology lifecycle
  const futureDeadline = new Date(Date.now() + 14 * 86400000).toISOString();
  await dpD2.signIn("d2_writer@example.com", "secret12");
  await expectThrow(
    () => dpD2.createAnthology({
      slug: "d2-bad-anthology", title_bn: "বাজে", title_en: "Bad",
      theme_bn: "", theme_en: "", prize_text_bn: "", prize_text_en: "", deadline: futureDeadline,
    }),
    "d2 anthology: non-moderator cannot create anthology"
  );
  await dpD2.signOut();

  await dpD2.signIn("moderator@golpoghor.demo", "golpoghor-demo-2026");
  const anth = await dpD2.createAnthology({
    slug: "d2-test-anthology",
    title_bn: "পরীক্ষামূলক সংকলন",
    title_en: "Test Anthology",
    theme_bn: "শরতের গল্প",
    theme_en: "Autumn tales",
    prize_text_bn: "সংকলন বিজয়ী ব্যাজ",
    prize_text_en: "Anthology Winner badge",
    deadline: futureDeadline,
  });
  check("d2 anthology: moderator creates anthology", anth.slug === "d2-test-anthology" && anth.status === "open");
  await dpD2.signOut();

  await dpD2.signIn("d2_writer@example.com", "secret12");
  const sub1 = await dpD2.submitToAnthology(anth.id, wPub.id, "For autumn");
  check("d2 anthology: writer submits own public story", sub1.story_id === wPub.id && !sub1.is_winner);
  await expectThrow(() => dpD2.submitToAnthology(anth.id, wDraft.id), "d2 anthology: draft story rejected");
  await expectThrow(() => dpD2.submitToAnthology(anth.id, w2Pub.id), "d2 anthology: foreign story rejected");
  await expectThrow(() => dpD2.submitToAnthology(anth.id, wPub.id), "d2 anthology: duplicate submission rejected");
  await expectThrow(() => dpD2.setAnthologyWinner(sub1.id, true, 1), "d2 anthology: non-moderator cannot pick winner");
  await dpD2.signOut();

  await dpD2.signIn("d2_writer2@example.com", "secret12");
  const sub2 = await dpD2.submitToAnthology(anth.id, w2Pub.id, "Second entry");
  await dpD2.signOut();

  await dpD2.signIn("moderator@golpoghor.demo", "golpoghor-demo-2026");
  await dpD2.setAnthologyWinner(sub1.id, true, 1);
  await dpD2.updateAnthology(anth.id, { status: "announced" });
  await dpD2.signOut();

  const guestSubs = await dpD2.listAnthologySubmissions(anth.id);
  check("d2 anthology: guest sees only winning submissions", guestSubs.length === 1 && guestSubs[0].id === sub1.id && guestSubs[0].winner_rank === 1);
  const wBadges = await dpD2.getUserBadges([writerId]);
  check("d2 anthology: winner receives anthology_winner badge", (wBadges[writerId] ?? []).includes("anthology_winner"));

  await dpD2.signIn("d2_writer@example.com", "secret12");
  await expectThrow(() => dpD2.withdrawAnthologySubmission(sub1.id), "d2 anthology: winner cannot withdraw winning submission");
  await dpD2.signOut();

  await dpD2.signIn("d2_writer2@example.com", "secret12");
  await dpD2.withdrawAnthologySubmission(sub2.id);
  check("d2 anthology: writer withdraws non-winning submission", (await dpD2.listAnthologySubmissions(anth.id)).every((s) => s.id !== sub2.id));
  await dpD2.signOut();

  // --- Writer encouragement: milestones (deduped, self excluded)
  await dpD2.signIn("d2_writer@example.com", "secret12");
  await dpD2.toggleLike(wPub.id); // self like
  await dpD2.createComment(wCh.id, "Self note"); // self comment
  await dpD2.signOut();

  await dpD2.signIn("d2_reader@example.com", "secret12");
  await dpD2.toggleFollow(writerId);
  await dpD2.toggleFollow(writerId); // unfollow
  await dpD2.toggleFollow(writerId); // re-follow
  await dpD2.toggleLike(wPub.id);
  await dpD2.toggleLike(wPub.id); // unlike
  await dpD2.toggleLike(wPub.id); // re-like
  const rComment = await dpD2.createComment(wCh.id, "Lovely story!");
  await dpD2.createComment(wCh.id, "Second comment!");
  await dpD2.signOut();

  // View milestones: seed view_count right below 100 / 500 / 1000 and trigger 1 valid UUID anon view each
  for (const [idx, threshold] of [100, 500, 1000].entries()) {
    const db = rawDb();
    const st = db.stories.find((x) => x.id === wPub.id);
    st.view_count = threshold - 1;
    saveRawDb(db);
    await dpD2.recordStoryView(wPub.id, `00000000-0000-4000-8000-000000000${idx}0a`);
    await dpD2.recordStoryView(wPub.id, `00000000-0000-4000-8000-000000000${idx}0b`); // threshold + 1 must NOT duplicate
  }

  await dpD2.signIn("d2_writer@example.com", "secret12");
  const wNotifs = await dpD2.listNotifications();
  const ms = wNotifs.filter((n) => n.type === "writer_milestone").map((n) => n.data.milestone);
  check("d2 milestones: first_follower fires once (deduped)", ms.filter((x) => x === "first_follower").length === 1);
  check("d2 milestones: first_like fires once (deduped)", ms.filter((x) => x === "first_like").length === 1);
  check("d2 milestones: first_comment fires once (deduped)", ms.filter((x) => x === "first_comment").length === 1);
  check("d2 milestones: views_100/500/1000 fire once each",
    ms.filter((x) => x === "views_100").length === 1 &&
    ms.filter((x) => x === "views_500").length === 1 &&
    ms.filter((x) => x === "views_1000").length === 1);

  // Weekly digest: created once per ISO week with trailing 7d activity
  const digest1 = await dpD2.ensureWriterWeeklyDigest();
  const digest2 = await dpD2.ensureWriterWeeklyDigest();
  const digests = (await dpD2.listNotifications()).filter((n) => n.type === "writer_weekly_digest");
  check("d2 digest: created once and deduped per week", digest1 === true && digest2 === false && digests.length === 1);
  check("d2 digest: aggregates views/likes/comments/followers",
    Number(digests[0]?.data?.views) >= 1 &&
    Number(digests[0]?.data?.likes) >= 1 &&
    Number(digests[0]?.data?.comments) >= 1 &&
    Number(digests[0]?.data?.followers) >= 1);
  await dpD2.signOut();

  // Zero-activity writer gets no digest
  await dpD2.signIn("d2_idle@example.com", "secret12");
  const idleDigest = await dpD2.ensureWriterWeeklyDigest();
  check("d2 digest: 0-activity writer gets no digest", idleDigest === false);
  await dpD2.signOut();

  // --- Author comment hide
  await dpD2.signIn("d2_writer2@example.com", "secret12");
  await expectThrow(() => dpD2.authorHideComment(rComment.id), "d2 comment hide: non-author cannot hide comment");
  await dpD2.signOut();

  await dpD2.signIn("d2_writer@example.com", "secret12");
  await dpD2.authorHideComment(rComment.id);
  const afterHideComments = await dpD2.listComments(wCh.id);
  check("d2 comment hide: story author hides comment from list", afterHideComments.every((c) => c.id !== rComment.id));
  await dpD2.signOut();

  // --- Start Here ceiling fix (beyond newest-100)
  {
    const db = rawDb();
    const olderTime = new Date(Date.now() - 200 * 86400000).toISOString();
    const oldEligibleId = "d2-old-start-here-eligible";
    db.stories.push({
      ...wPub,
      id: oldEligibleId,
      slug: "d2-old-start-here-eligible",
      title: "পুরনো ছোট গল্প",
      status: "complete",
      cover_path: `${writerId}/old-cover.jpg`,
      language: "bn",
      word_count: 900, // 5 min at 180 wpm
      created_at: olderTime,
      published_at: olderTime,
      updated_at: olderTime,
    });
    // attachCounts recomputes word_count from published chapters
    db.chapters.push({
      ...wCh,
      id: "d2-old-start-here-ch-1",
      story_id: oldEligibleId,
      slug: "ch-1",
      status: "published",
      word_count: 900,
      created_at: olderTime,
      published_at: olderTime,
      updated_at: olderTime,
    });
    for (let i = 0; i < 105; i++) {
      const t = new Date(Date.now() - (i + 1) * 60000).toISOString();
      db.stories.push({
        ...wPub,
        id: `d2-newer-filler-${i}`,
        slug: `d2-newer-filler-${i}`,
        title: `নতুন গল্প ${i}`,
        status: "ongoing",
        cover_path: null,
        word_count: 200,
        created_at: t,
        published_at: t,
        updated_at: t,
      });
    }
    saveRawDb(db);
    const pool = await dpD2.listStartHereStories();
    check("d2 start here: older eligible story still included beyond newest-100",
      pool.some((s) => s.id === oldEligibleId));
  }

  // --- Search helpers (BN + EN) & gentle reading streak merge
  check("d2 search: guides matches BN query হিমু",
    searchGuides("হিমু", 8).some((g) => g.to.includes("himu")));
  check("d2 search: guides matches EN query short stories",
    searchGuides("short stories", 8).some((g) => g.to.includes("short-stories")));
  check("d2 search: classic authors matches BN রবীন্দ্রনাথ",
    searchClassicAuthors("রবীন্দ্রনাথ").some((a) => a.slug === "rabindranath-tagore"));
  check("d2 search: classic authors matches EN Tagore",
    searchClassicAuthors("Tagore").some((a) => a.slug === "rabindranath-tagore"));

  const todayStr = new Date().toISOString().slice(0, 10);
  const yestStr = new Date(Date.now() - 86400000).toISOString().slice(0, 10);
  const streakMerged = mergeWeekReadingDays([todayStr, yestStr], [todayStr, "2020-01-01"]);
  check("d2 streak: merge deduplicates days and bounds to 7-day window",
    streakMerged.days.length === 7 && streakMerged.count === 2);

  // --- Rich reading streak upgrade: local log, gentle yesterday continuation, DemoProvider activity isolation
  const { recordReadingSession, getLocalReadingActivity, buildReadingStreakSummary } = await import("../src/lib/reading-streak.ts");
  const streakUser = "streak-test-user";
  const now = new Date("2026-12-25T15:00:00Z");
  const d1 = new Date(now.getTime() - 86400000); // yesterday (Dec 24)
  const d2 = new Date(now.getTime() - 2 * 86400000); // 2 days ago (Dec 23)
  recordReadingSession(streakUser, {
    storyId: "s-1", storyTitle: "কপালকুণ্ডলা", storySlug: "kopalkundala",
    authorUsername: "golponeer", chapterId: "c-1", chapterTitle: "অধ্যায় ১",
    chapterSlug: "ch-1", secondsDelta: 180,
  }, d1);
  recordReadingSession(streakUser, {
    storyId: "s-1", storyTitle: "কপালকুণ্ডলা", storySlug: "kopalkundala",
    authorUsername: "golponeer", chapterId: "c-1", chapterTitle: "অধ্যায় ১",
    chapterSlug: "ch-1", secondsDelta: 120,
  }, d1);
  recordReadingSession(streakUser, {
    storyId: "s-2", storyTitle: "শেষের কবিতা", storySlug: "shesher-kobita",
    authorUsername: "golponeer", chapterId: "c-2", chapterTitle: "প্রথম অধ্যায়",
    chapterSlug: "ch-1", secondsDelta: 240,
  }, d2);

  const localAct = getLocalReadingActivity(streakUser, 30, now);
  check("streak upgrade: local activity accumulates dwell seconds across repeated updates",
    localAct.length === 2 &&
    localAct[0].entries[0].seconds === 300 &&
    localAct[0].minutes === 5);

  const gentleSummary = buildReadingStreakSummary(localAct, [], [], now);
  check("streak upgrade: gentle streak continues from yesterday when today not yet read",
    gentleSummary.readToday === false &&
    gentleSummary.currentStreakDays === 2 &&
    gentleSummary.daysThisWeek === 2 &&
    gentleSummary.minutesThisWeek === 9);

  // Deduplication when server reports same story/chapter with higher dwell seconds
  const serverDup = [{
    date: d1.toISOString().slice(0, 10),
    minutes: 8,
    entries: [{
      storyId: "s-1", storyTitle: "কপালকুণ্ডলা", storySlug: "kopalkundala",
      authorUsername: "golponeer", chapterId: "c-1", chapterTitle: "অধ্যায় ১",
      chapterSlug: "ch-1", seconds: 480, minutes: 8,
    }],
  }];
  const mergedSummary = buildReadingStreakSummary(localAct, serverDup, [], now);
  check("streak upgrade: merges local+server using max seconds without double-counting",
    mergedSummary.minutesThisWeek === 12 &&
    mergedSummary.days.find((d) => d.date === d1.toISOString().slice(0, 10))?.entries.length === 1);

  // DemoProvider getMyReadingActivity scoped to current user only
  await dpD2.signIn("d2_reader@example.com", "secret12");
  await dpD2.recordChapterView(wCh.id);
  await dpD2.recordChapterDwell(wCh.id, 60);
  const readerAct = await dpD2.getMyReadingActivity(7);
  check("streak upgrade: DemoProvider getMyReadingActivity returns story/chapter + dwell minutes",
    readerAct.length >= 1 &&
    readerAct[0].entries.some((e) => e.storyId === wPub.id && e.chapterId === wCh.id && e.seconds >= 60));
  await dpD2.signOut();

  await dpD2.signIn("d2_idle@example.com", "secret12");
  const idleAct = await dpD2.getMyReadingActivity(7);
  check("streak upgrade: DemoProvider getMyReadingActivity isolates users (idle sees empty)",
    idleAct.length === 0);
  await dpD2.signOut();
}

// === Reading Streak & Community Badges (10 new badges + 27 unique medallion styles)
{
  const { BADGE_DEFS } = await import("../src/lib/badges.ts");
  const allDefs = Object.values(BADGE_DEFS);
  const styleSigs = new Set(allDefs.map((d) => `${d.shape}|${d.medallionGrad.join(",")}|${d.filigree}|${d.rimColor}`));
  check("streak badges: ALL 28 badges have unique visual style signatures", styleSigs.size === 28);
  check("streak badges: streak_100 is supreme sunburst with radiant glow class",
    BADGE_DEFS.streak_100.tier === "supreme" &&
    BADGE_DEFS.streak_100.shape === "sunburst" &&
    BADGE_DEFS.streak_100.pillClass.includes("badge-supreme-glow"));
  check("streak badges: all 28 badges have BN+EN labels & descriptions (no guilt copy)",
    allDefs.every((d) =>
      d.label.bn.length > 0 && d.label.en.length > 0 &&
      d.description.bn.length > 0 && d.description.en.length > 0 &&
      !/broken|lost|failed|guilt|shame|penalty/i.test(d.description.en)
    ));

  globalThis.localStorage.removeItem("golpoghor-demo-v1");
  new DemoProvider();
  const raw = JSON.parse(globalThis.localStorage.getItem("golpoghor-demo-v1"));
  const baseMs = Date.parse("2026-12-25T10:00:00Z");
  const dayIso = (daysAgo, hourUtc = 10) => {
    const dt = new Date(baseMs - daysAgo * 86400000);
    dt.setUTCHours(hourUtc, 0, 0, 0);
    return dt.toISOString();
  };
  const dayKey = (daysAgo) => dayIso(daysAgo).slice(0, 10);

  const mkU = (id, username) => {
    raw.profiles.push({
      id, username, display_name: username, bio: "", avatar_path: null,
      locale: "bn", role: "reader", notification_prefs: {},
      created_at: dayIso(200), updated_at: dayIso(200),
    });
    raw.users.push({ id, email: `${username}@sb.demo`, passwordHash: raw.users[0].passwordHash });
  };
  const mkS = (id, authorId, originType = "original", pdVerified = false) => {
    raw.stories.push({
      id, author_id: authorId, title: id, slug: id, summary: id,
      language: "bn", genre: "general", tags: [], status: "complete",
      content_notice: "", cover_path: null, view_count: 0, popularity_score: 0,
      featured_position: null, origin_type: originType, pd_verified: pdVerified,
      created_at: dayIso(150), updated_at: dayIso(150), published_at: dayIso(150),
    });
    raw.chapters.push({
      id: `${id}-ch`, story_id: id, title: "Ch 1", slug: "ch-1",
      body_json: paragraphsToDoc(["text"]), body_text: "text", position: 0,
      status: "published", word_count: 300,
      published_at: dayIso(150), created_at: dayIso(150), updated_at: dayIso(150),
    });
  };
  const addReadDays = (uid, storyId, offsets, hourUtc = 10) => {
    for (const off of offsets) {
      const iso = dayIso(off, hourUtc);
      raw.storyViews.push({
        story_id: storyId, viewer_id: uid, anon_id: null,
        viewer_key: `u:${uid}`, viewed_on: iso.slice(0, 10), created_at: iso,
      });
    }
  };

  mkU("sb-author", "sb_author");
  for (let i = 0; i < 10; i++) mkS(`sb-orig-${i}`, "sb-author", "original", false);
  for (let i = 0; i < 5; i++) mkS(`sb-cls-${i}`, "sb-author", "classic", true);

  mkU("sb-s2", "s2"); addReadDays("sb-s2", "sb-orig-0", [0, 1]);
  mkU("sb-s3", "s3"); addReadDays("sb-s3", "sb-orig-0", [0, 1, 2]);
  mkU("sb-s7", "s7"); addReadDays("sb-s7", "sb-orig-0", [2, 3, 4, 5, 6, 7, 8]); // rest day today/yesterday keeps badge!
  mkU("sb-s30", "s30"); addReadDays("sb-s30", "sb-orig-0", Array.from({ length: 30 }, (_, i) => i + 1));
  mkU("sb-s100", "s100"); addReadDays("sb-s100", "sb-orig-0", Array.from({ length: 100 }, (_, i) => i + 1));

  mkU("sb-bw9", "bw9");
  for (let i = 0; i < 9; i++) raw.finished.push({ user_id: "sb-bw9", story_id: `sb-orig-${i}`, finished_at: dayIso(1) });
  mkU("sb-bw10", "bw10");
  for (let i = 0; i < 10; i++) raw.finished.push({ user_id: "sb-bw10", story_id: `sb-orig-${i}`, finished_at: dayIso(1) });

  mkU("sb-cl4", "cl4");
  for (let i = 0; i < 4; i++) addReadDays("sb-cl4", `sb-cls-${i}`, [i]);
  mkU("sb-cl5", "cl5");
  for (let i = 0; i < 5; i++) addReadDays("sb-cl5", `sb-cls-${i}`, [i]);

  // Night reader: 22:00-03:59 Asia/Dhaka = 16:00-21:59 UTC
  mkU("sb-nr2", "nr2"); addReadDays("sb-nr2", "sb-orig-0", [1, 2], 18); // 00:00 Dhaka
  mkU("sb-nr3", "nr3"); addReadDays("sb-nr3", "sb-orig-0", [1, 2, 3], 18);
  mkU("sb-day", "day"); addReadDays("sb-day", "sb-orig-0", [1, 2, 3], 8); // 14:00 Dhaka

  // Early supporter: 0 activity = NO badge; with 1 like = YES
  mkU("sb-idle", "sb_idle");
  mkU("sb-sup", "sb_sup");
  raw.likes.push({ user_id: "sb-sup", story_id: "sb-orig-0", created_at: dayIso(2) });

  // Helpful commenter: 24 + self = NO; 25 other-author = YES
  mkU("sb-hc24", "hc24");
  mkS("sb-hc24-own", "sb-hc24", "original", false);
  for (let i = 0; i < 24; i++) {
    raw.comments.push({
      id: `hc24-${i}`, story_id: "sb-orig-0", chapter_id: "sb-orig-0-ch",
      author_id: "sb-hc24", body: "Great!", status: "visible", created_at: dayIso(1), updated_at: dayIso(1),
    });
  }
  raw.comments.push({
    id: "hc24-self", story_id: "sb-hc24-own", chapter_id: "sb-hc24-own-ch",
    author_id: "sb-hc24", body: "Self", status: "visible", created_at: dayIso(1), updated_at: dayIso(1),
  });
  mkU("sb-hc25", "hc25");
  for (let i = 0; i < 25; i++) {
    raw.comments.push({
      id: `hc25-${i}`, story_id: "sb-orig-0", chapter_id: "sb-orig-0-ch",
      author_id: "sb-hc25", body: "Thoughtful!", status: "visible", created_at: dayIso(1), updated_at: dayIso(1),
    });
  }

  // Keepsake curator: 24 public + 2 private = NO; 25 public = YES
  const pushKs = (ownerId, idx, vis) => {
    raw.keepsakes.push({
      id: `sb-ks-${ownerId}-${idx}`, owner_id: ownerId, story_id: "sb-cls-0", chapter_id: "sb-cls-0-ch",
      excerpt: "Line", template: "classic-paper", bg_style: "template", echo: null, echo_public: false,
      visibility: vis, status: "active", slug: vis === "public" ? `sb-ks-${ownerId}-${idx}` : null,
      source_title: "sb-cls-0", source_author_name: "sb_author",
      source_original_author: null, source_original_title: null, source_translator_name: null,
      source_adapter_name: null, source_edition: null, published_at: vis === "public" ? dayIso(1) : null,
      eligibility_basis: vis === "public" ? "public-domain" : null, created_at: dayIso(1), updated_at: dayIso(1),
    });
  };
  mkU("sb-kc24", "kc24");
  for (let i = 0; i < 24; i++) pushKs("sb-kc24", i, "public");
  pushKs("sb-kc24", 99, "private");
  mkU("sb-kc25", "kc25");
  for (let i = 0; i < 25; i++) pushKs("sb-kc25", i, "public");

  globalThis.localStorage.setItem("golpoghor-demo-v1", JSON.stringify(raw));
  const dpSB = new DemoProvider();
  const sbRes = await dpSB.getUserBadges([
    "sb-s2", "sb-s3", "sb-s7", "sb-s30", "sb-s100",
    "sb-bw9", "sb-bw10", "sb-cl4", "sb-cl5",
    "sb-nr2", "sb-nr3", "sb-day", "sb-idle", "sb-sup",
    "sb-hc24", "sb-hc25", "sb-kc24", "sb-kc25",
  ]);
  void dayKey;

  check("streak badges: 2 days earns no streak badge", !sbRes["sb-s2"].includes("streak_3"));
  check("streak badges: 3 days earns streak_3 only", sbRes["sb-s3"].includes("streak_3") && !sbRes["sb-s3"].includes("streak_7"));
  check("streak badges: 7-day run preserved even after rest days (no guilt)",
    sbRes["sb-s7"].includes("streak_7") && sbRes["sb-s7"].includes("streak_3") && !sbRes["sb-s7"].includes("streak_30"));
  check("streak badges: 30 days earns streak_3/7/30",
    sbRes["sb-s30"].includes("streak_30") && sbRes["sb-s30"].includes("streak_7") && sbRes["sb-s30"].includes("streak_3") && !sbRes["sb-s30"].includes("streak_100"));
  check("streak badges: 100 days earns supreme streak_100 FIRST among streak badges",
    sbRes["sb-s100"].includes("streak_100") && sbRes["sb-s100"][0] === "streak_100");
  check("streak badges: bookworm requires >= 10 finished public stories",
    !sbRes["sb-bw9"].includes("bookworm") && sbRes["sb-bw10"].includes("bookworm"));
  check("streak badges: classic_lover requires >= 5 classic stories",
    !sbRes["sb-cl4"].includes("classic_lover") && sbRes["sb-cl5"].includes("classic_lover"));
  check("streak badges: night_reader requires >= 3 Asia/Dhaka late nights (22:00-03:59)",
    !sbRes["sb-nr2"].includes("night_reader") && sbRes["sb-nr3"].includes("night_reader") && !sbRes["sb-day"].includes("night_reader"));
  check("streak badges: early_supporter requires real engagement (idle excluded)",
    !sbRes["sb-idle"].includes("early_supporter") && sbRes["sb-sup"].includes("early_supporter"));
  check("streak badges: helpful_commenter requires >= 25 visible other-author comments",
    !sbRes["sb-hc24"].includes("helpful_commenter") && sbRes["sb-hc25"].includes("helpful_commenter"));
  check("streak badges: keepsake_curator requires >= 25 public keepsakes",
    !sbRes["sb-kc24"].includes("keepsake_curator") && sbRes["sb-kc25"].includes("keepsake_curator"));
}

// === Anthology Visibility: notifications, win counts, supreme champion, admin delete recalc
{
  const { BADGE_DEFS } = await import("../src/lib/badges.ts");
  check("anthology visibility: anthology_champion is supreme imperial_star with unique glow",
    BADGE_DEFS.anthology_champion.tier === "supreme" &&
    BADGE_DEFS.anthology_champion.shape === "imperial_star" &&
    BADGE_DEFS.anthology_champion.pillClass.includes("badge-champion-glow"));

  const dpAV = new DemoProvider();
  dpAV.resetDemo();
  const futureDl = new Date(Date.now() + 20 * 86400000).toISOString();

  await dpAV.signUp({ email: "av_w1@example.com", password: "secret12", username: "av_w1", displayName: "AV Writer 1" });
  const w1Id = (await dpAV.getSession()).user.id;
  const pubAv = async (title, slug) => {
    const st = await dpAV.createStory({ title, slug, summary: title, language: "bn", genre: "রোমান্স", tags: [] });
    const ch = await dpAV.createChapter(st.id, { title: "অধ্যায় ১", slug: "ch-1", body: paragraphsToDoc(["পাঠ"]) });
    await dpAV.updateChapter(ch.id, { status: "published" });
    await dpAV.updateStory(st.id, { status: "complete" });
    return st;
  };
  const s1 = await pubAv("গল্প ১", "av-s1");
  const s2 = await pubAv("গল্প ২", "av-s2");
  const s3 = await pubAv("গল্প ৩", "av-s3");
  await dpAV.signOut();

  await dpAV.signUp({ email: "av_w2@example.com", password: "secret12", username: "av_w2", displayName: "AV Writer 2" });
  await pubAv("অন্যের গল্প", "av-w2-s1");
  await dpAV.signOut();

  // Admin creates 3 open anthologies -> all writers receive anthology_open notifications
  await dpAV.signIn("moderator@golpoghor.demo", "golpoghor-demo-2026");
  const a1 = await dpAV.createAnthology({
    slug: "av-anth-1", title_bn: "সংকলন ১", title_en: "Anthology 1",
    theme_bn: "থিম ১", theme_en: "Theme 1", prize_text_bn: "", prize_text_en: "", deadline: futureDl,
  });
  const a2 = await dpAV.createAnthology({
    slug: "av-anth-2", title_bn: "সংকলন ২", title_en: "Anthology 2",
    theme_bn: "থিম ২", theme_en: "Theme 2", prize_text_bn: "", prize_text_en: "", deadline: futureDl,
  });
  const a3 = await dpAV.createAnthology({
    slug: "av-anth-3", title_bn: "সংকলন ৩", title_en: "Anthology 3",
    theme_bn: "থিম ৩", theme_en: "Theme 3", prize_text_bn: "", prize_text_en: "", deadline: futureDl,
  });
  await dpAV.signOut();

  await dpAV.signIn("av_w2@example.com", "secret12");
  const w2OpenNotifs = (await dpAV.listNotifications()).filter((n) => n.type === "anthology_open");
  check("anthology visibility: all writers receive anthology_open notifications (3 anthologies)",
    w2OpenNotifs.length === 3);
  let delRefused = false;
  try { await dpAV.deleteAnthology(a3.id); } catch { delRefused = true; }
  check("anthology visibility: non-admin cannot delete anthology", delRefused);
  await dpAV.signOut();

  // Writer 1 wins all 3 anthologies
  await dpAV.signIn("av_w1@example.com", "secret12");
  const sub1 = await dpAV.submitToAnthology(a1.id, s1.id, "");
  const sub2 = await dpAV.submitToAnthology(a2.id, s2.id, "");
  const sub3 = await dpAV.submitToAnthology(a3.id, s3.id, "");
  await dpAV.signOut();

  await dpAV.signIn("moderator@golpoghor.demo", "golpoghor-demo-2026");
  await dpAV.setAnthologyWinner(sub1.id, true, 1);
  await dpAV.signOut();

  // Unannounced anthology winners must stay hidden from guests and uncounted in badges/win counts
  const unannGuestSubs = await dpAV.listAnthologySubmissions(a1.id);
  const unannWc = await dpAV.getAnthologyWinCounts([w1Id]);
  const unannBadges = (await dpAV.getUserBadges([w1Id]))[w1Id];
  check("anthology visibility: unannounced winner is hidden from guest and uncounted",
    unannGuestSubs.length === 0 &&
    (unannWc[w1Id] ?? 0) === 0 &&
    !unannBadges.includes("anthology_winner"));

  await dpAV.signIn("moderator@golpoghor.demo", "golpoghor-demo-2026");
  await dpAV.updateAnthology(a1.id, { status: "announced" });
  await dpAV.updateAnthology(a1.id, { status: "announced" }); // repeat must dedupe!
  await dpAV.signOut();

  const wc1 = await dpAV.getAnthologyWinCounts([w1Id]);
  const annGuestSubs = await dpAV.listAnthologySubmissions(a1.id);
  check("anthology visibility: 1 announced win -> visible to guest, winCount=1, winner only (not champion)",
    annGuestSubs.length === 1 &&
    annGuestSubs[0].id === sub1.id &&
    wc1[w1Id] === 1 &&
    (await dpAV.getUserBadges([w1Id]))[w1Id].includes("anthology_winner") &&
    !(await dpAV.getUserBadges([w1Id]))[w1Id].includes("anthology_champion"));

  await dpAV.signIn("av_w1@example.com", "secret12");
  const w1WinNotif = (await dpAV.listNotifications()).filter((n) => n.type === "anthology_winners" && n.data.anthologyId === a1.id);
  check("anthology visibility: winner receives personalized anthology_winners notif (deduped)",
    w1WinNotif.length === 1 && w1WinNotif[0].data.isWinner === "true" && w1WinNotif[0].data.rank === "1");
  await dpAV.signOut();

  await dpAV.signIn("av_w2@example.com", "secret12");
  const w2WinNotif = (await dpAV.listNotifications()).filter((n) => n.type === "anthology_winners" && n.data.anthologyId === a1.id);
  check("anthology visibility: non-winning writer receives anthology_winners announcement",
    w2WinNotif.length === 1 && w2WinNotif[0].data.isWinner === "false");
  await dpAV.signOut();

  await dpAV.signIn("moderator@golpoghor.demo", "golpoghor-demo-2026");
  await dpAV.setAnthologyWinner(sub2.id, true, 1);
  await dpAV.updateAnthology(a2.id, { status: "announced" });
  await dpAV.setAnthologyWinner(sub3.id, true, 1);
  const wcBeforeAnn3 = await dpAV.getAnthologyWinCounts([w1Id]);
  const badgesBeforeAnn3 = (await dpAV.getUserBadges([w1Id]))[w1Id];
  check("anthology visibility: 3rd win unannounced stays at 2 (no champion yet)",
    wcBeforeAnn3[w1Id] === 2 && !badgesBeforeAnn3.includes("anthology_champion"));
  await dpAV.updateAnthology(a3.id, { status: "announced" });
  const wc3 = await dpAV.getAnthologyWinCounts([w1Id]);
  const badges3 = (await dpAV.getUserBadges([w1Id]))[w1Id];
  check("anthology visibility: 3 announced wins -> winCount=3, earns supreme anthology_champion",
    wc3[w1Id] === 3 && badges3.includes("anthology_champion") && badges3.includes("anthology_winner"));

  // Admin deletes a3 -> drops to 2 wins -> champion removed, winner kept
  await dpAV.deleteAnthology(a3.id);
  const wc2 = await dpAV.getAnthologyWinCounts([w1Id]);
  const badges2 = (await dpAV.getUserBadges([w1Id]))[w1Id];
  check("anthology visibility: deleting anthology drops 3 -> 2 (removes champion, keeps winner)",
    (await dpAV.getAnthologyBySlug("av-anth-3")) === null &&
    wc2[w1Id] === 2 &&
    !badges2.includes("anthology_champion") &&
    badges2.includes("anthology_winner"));

  // Admin deletes a1 and a2 -> drops to 0 wins -> winner badge removed
  await dpAV.deleteAnthology(a1.id);
  await dpAV.deleteAnthology(a2.id);
  const wc0 = await dpAV.getAnthologyWinCounts([w1Id]);
  const badges0 = (await dpAV.getUserBadges([w1Id]))[w1Id];
  check("anthology visibility: deleting remaining anthologies removes anthology_winner badge",
    (wc0[w1Id] ?? 0) === 0 && !badges0.includes("anthology_winner"));
  await dpAV.signOut();
}

// === Pack E: transliteration search, signup @golponeer opt-in, original-only anthology, winner hydration, leaderboard
{
  const { expandSearchTerms, matchesTransliterated } = await import("../src/lib/transliterate.ts");
  const { searchGuides } = await import("../src/lib/guides.ts");

  check("pack e translit: expandSearchTerms('Postmaster') includes পোস্টমাস্টার",
    expandSearchTerms("Postmaster").includes("পোস্টমাস্টার"));
  check("pack e translit: matchesTransliterated matches Postmstr/Borshar Chithi/Shesher Kobita",
    matchesTransliterated("পোস্টমাস্টার", "Postmaster") &&
    matchesTransliterated("বর্ষার চিঠি", "Borshar Chithi") &&
    matchesTransliterated("শেষের কবিতা", "Shesher Kobita") &&
    matchesTransliterated("প্রফেসর ঈশান", "profesor ishan"));
  check("pack e translit: searchGuides('Shesher Kobita') finds শেষের কবিতা guide",
    searchGuides("Shesher Kobita").some((g) => g.to.includes("shesher-kobita") || g.title.bn.includes("শেষের কবিতা")));

  const dpE = new DemoProvider();
  dpE.resetDemo();
  const futureDl = new Date(Date.now() + 10 * 86400000).toISOString();

  // Seed @golponeer official profile if absent (ensure demo DB is persisted first)
  await dpE.signIn("moderator@golpoghor.demo", "golpoghor-demo-2026");
  await dpE.signOut();
  const rawSeed = JSON.parse(globalThis.localStorage.getItem("golpoghor-demo-v1"));
  let official = rawSeed.profiles.find((p) => p.username === "golponeer");
  if (!official) {
    official = {
      id: "official-golponeer", username: "golponeer", display_name: "গল্পনীড়", bio: "Official",
      avatar_path: null, locale: "bn", role: "admin", created_at: new Date().toISOString(), updated_at: new Date().toISOString(),
    };
    rawSeed.profiles.push(official);
    globalThis.localStorage.setItem("golpoghor-demo-v1", JSON.stringify(rawSeed));
  }
  const dpE2 = new DemoProvider();

  // Signup opt-in follow @golponeer
  await dpE2.signUp({ email: "pe_optin@example.com", password: "secret12", username: "pe_optin", displayName: "Opt In", followOfficial: true });
  const optInFollowing = (await dpE2.getFollowing((await dpE2.getSession()).user.id)).some((p) => p.username === "golponeer");
  check("pack e signup: followOfficial=true follows @golponeer", optInFollowing);
  await dpE2.signOut();

  await dpE2.signUp({ email: "pe_optout@example.com", password: "secret12", username: "pe_optout", displayName: "Opt Out", followOfficial: false });
  const optOutFollowing = (await dpE2.getFollowing((await dpE2.getSession()).user.id)).some((p) => p.username === "golponeer");
  check("pack e signup: followOfficial=false does NOT follow @golponeer", !optOutFollowing);
  await dpE2.signOut();

  // Search transliteration on DemoProvider (Postmaster -> পোস্টমাস্টার)
  await dpE2.signUp({ email: "pe_writer@example.com", password: "secret12", username: "pe_writer", displayName: "নুসরাত লেখক" });
  const wId = (await dpE2.getSession()).user.id;
  const mkPub = async (title, slug, originType = "original") => {
    const st = await dpE2.createStory({ title, slug, summary: title, language: "bn", genre: "ছোটগল্প", tags: [], origin_type: originType });
    const ch = await dpE2.createChapter(st.id, { title: "অধ্যায় ১", slug: "ch-1", body: paragraphsToDoc(["গল্পের পাঠ"]) });
    await dpE2.updateChapter(ch.id, { status: "published" });
    await dpE2.updateStory(st.id, { status: "complete" });
    return st;
  };
  const sOrig = await mkPub("মৌলিক বর্ষার চিঠি", "pe-orig", "original");
  const sClassic = await mkPub("পোস্টমাস্টার", "pe-postmaster", "classic");
  const sTrans = await mkPub("অনুবাদ গল্প", "pe-trans", "translation");
  const sPd = await mkPub("পাবলিক ডোমেইন", "pe-pd", "original");
  await dpE2.signOut();
  {
    const dbNow = JSON.parse(globalThis.localStorage.getItem("golpoghor-demo-v1"));
    const row = dbNow.stories.find((x) => x.id === sPd.id);
    if (row) row.pd_verified = true;
    globalThis.localStorage.setItem("golpoghor-demo-v1", JSON.stringify(dbNow));
  }

  // Reload to pick up pd_verified edit
  const dpE3 = new DemoProvider();
  const pmHits = (await dpE3.listStories({ q: "Postmaster" })).stories;
  check("pack e search: English 'Postmaster' finds Bangla 'পোস্টমাস্টার'",
    pmHits.some((s) => s.id === sClassic.id));
  const borshaHits = (await dpE3.listStories({ q: "Borshar Chithi" })).stories;
  check("pack e search: English 'Borshar Chithi' finds Bangla 'মৌলিক বর্ষার চিঠি'",
    borshaHits.some((s) => s.id === sOrig.id));
  const authHits = await dpE3.searchAuthors("Nusrat");
  check("pack e search: searchAuthors('Nusrat') finds Bangla display name",
    authHits.some((p) => p.id === wId));

  // Anthology original-only enforcement
  await dpE3.signIn("moderator@golpoghor.demo", "golpoghor-demo-2026");
  const anthE = await dpE3.createAnthology({
    slug: "pe-anth-1", title_bn: "প্যাক ই সংকলন", title_en: "Pack E Anthology",
    theme_bn: "থিম", theme_en: "Theme", prize_text_bn: "", prize_text_en: "", deadline: futureDl,
  });
  await dpE3.signOut();

  await dpE3.signIn("pe_writer@example.com", "secret12");
  const expectOrigErr = async (storyId, label) => {
    let code = null;
    try { await dpE3.submitToAnthology(anthE.id, storyId, ""); } catch (e) { code = e?.code ?? "err"; }
    check(label, code === "anthologyOriginalOnly");
  };
  await expectOrigErr(sClassic.id, "pack e anthology: classic story blocked");
  await expectOrigErr(sTrans.id, "pack e anthology: translated story blocked");
  await expectOrigErr(sPd.id, "pack e anthology: pd_verified story blocked");
  const subOrig = await dpE3.submitToAnthology(anthE.id, sOrig.id, "My original");
  check("pack e anthology: original story accepted", subOrig.story_id === sOrig.id);

  // Add original story to reading list & progress to verify winner badge hydration everywhere
  await dpE3.toggleReadingList(sOrig.id);
  await dpE3.saveProgress(sOrig.id, null, { scrollRatio: 0.4 });
  await dpE3.signOut();

  // Pick winner while unannounced -> badge must stay false
  await dpE3.signIn("moderator@golpoghor.demo", "golpoghor-demo-2026");
  await dpE3.setAnthologyWinner(subOrig.id, true, 1);
  await dpE3.setFeaturedPosition(sOrig.id, 1);
  await dpE3.signOut();

  const beforeAnn = await dpE3.getStory(sOrig.id);
  check("pack e winner badge: false before anthology announced", beforeAnn?.is_anthology_winner === false);

  // Announce -> badge hydrated across getStory, listStories, listFeaturedStories, readingList, inProgress, finished
  await dpE3.signIn("moderator@golpoghor.demo", "golpoghor-demo-2026");
  await dpE3.updateAnthology(anthE.id, { status: "announced" });
  await dpE3.signOut();

  const afterAnn = await dpE3.getStory(sOrig.id);
  const featAnn = (await dpE3.listFeaturedStories(10)).find((s) => s.id === sOrig.id);
  await dpE3.signIn("pe_writer@example.com", "secret12");
  const rlAnn = (await dpE3.getReadingList()).find((s) => s.id === sOrig.id);
  const ipAnn = (await dpE3.getInProgressStories()).find((x) => x.story.id === sOrig.id)?.story;
  await dpE3.toggleFinished(sOrig.id);
  const finAnn = (await dpE3.getFinishedStories()).find((s) => s.id === sOrig.id);
  await dpE3.signOut();

  check("pack e winner badge: hydrated across story/featured/readingList/inProgress/finished",
    afterAnn?.is_anthology_winner === true &&
    afterAnn?.anthology_winner_rank === 1 &&
    featAnn?.is_anthology_winner === true &&
    rlAnn?.is_anthology_winner === true &&
    ipAnn?.is_anthology_winner === true &&
    finAnn?.is_anthology_winner === true);

  // Writer leaderboard excludes @golponeer and classics, ranks pe_writer accurately
  const board = await dpE3.listWriterLeaderboard(20);
  const peEntry = board.find((e) => e.profile.id === wId);
  check("pack e leaderboard: excludes @golponeer and classics, ranks pe_writer with win + featured",
    board.every((e) => e.profile.username !== "golponeer") &&
    !!peEntry &&
    peEntry.anthology_wins === 1 &&
    peEntry.featured_count === 1 &&
    peEntry.story_count === 2 &&
    peEntry.score === 670);
}

// auth pack: helpers, resend verification (no enumeration), Google sign-in degradation
{
  const authHelpers = await import("../src/lib/auth-helpers.ts");
  const {
    RESEND_COOLDOWN_SECONDS,
    sanitizeNextPath,
    buildOAuthRedirectUrl,
    deriveDisplayName,
    buildUsernameCandidates,
    shouldPromptGoogleFollowOfficial,
    parseOAuthCallbackError,
  } = authHelpers;

  check("auth pack: resend cooldown is 60s", RESEND_COOLDOWN_SECONDS === 60);

  check("auth pack: sanitizeNextPath allows safe relative paths",
    sanitizeNextPath("/discover?sort=newest") === "/discover?sort=newest" &&
    sanitizeNextPath("/stories/a/b") === "/stories/a/b" &&
    sanitizeNextPath("/") === "/");
  check("auth pack: sanitizeNextPath blocks open redirects",
    sanitizeNextPath("//evil.com") === "/" &&
    sanitizeNextPath("https://evil.com/phish") === "/" &&
    sanitizeNextPath("/\\evil.com") === "/" &&
    sanitizeNextPath("/ok\r\nSet-Cookie:x=1") === "/" &&
    sanitizeNextPath(null) === "/");

  check("auth pack: buildOAuthRedirectUrl joins origin + sanitized next",
    buildOAuthRedirectUrl("https://golponeer.com/", "/write") === "https://golponeer.com/write" &&
    buildOAuthRedirectUrl("https://golponeer.com", "//evil.com") === "https://golponeer.com/");

  const longName = "A".repeat(100);
  check("auth pack: deriveDisplayName precedence + truncation + Bangla",
    deriveDisplayName({ display_name: "Disp", full_name: "Full", name: "Name" }, "u") === "Disp" &&
    deriveDisplayName({ full_name: "Full", name: "Name" }, "u") === "Full" &&
    deriveDisplayName({ name: "Name" }, "u") === "Name" &&
    deriveDisplayName({ given_name: "অনিকা", family_name: "সেন" }, "u") === "অনিকা সেন" &&
    deriveDisplayName({ full_name: longName }, "u").length === 80 &&
    deriveDisplayName({}, "fallback_user") === "fallback_user");

  const c1 = buildUsernameCandidates("musab.rahman+test@gmail.com", "12345678-aaaa-bbbb-cccc-1234567890ab", {});
  const c2 = buildUsernameCandidates("ab@gmail.com", "abcdef12-0000-0000-0000-000000000000", {});
  const c3 = buildUsernameCandidates("___@gmail.com", "deadbeef-0000-0000-0000-000000000000", { full_name: "Anika Sen" });
  const c4 = buildUsernameCandidates("___@gmail.com", "cafebabe-0000-0000-0000-000000000000", { full_name: "অনিকা সেন" });
  const allCandidates = [...c1, ...c2, ...c3, ...c4];

  check("auth pack: email prefix candidates strip +tag and dedupe",
    c1[0] === "musab_rahman" && c1[1] === "musab_rahman_2" && c1[2] === "musab_rahman_3");
  check("auth pack: short email prefix padded without reader_",
    c2[0] === "ab_abcd");
  check("auth pack: empty email prefix falls back to full_name",
    c3[0] === "anika_sen");
  check("auth pack: Bangla-only name falls back to user_<hex>",
    c4[0] === "user_cafebabe");
  check("auth pack: all username candidates valid and never reader_",
    allCandidates.every((u) => /^[a-z0-9_]{3,30}$/.test(u) && !u.startsWith("reader_")));

  const cReaderClub = buildUsernameCandidates("someone@gmail.com", "11112222-3333-4444-5555-666677778888", { username: "readerclub" });
  const cLegacyExplicit = buildUsernameCandidates("maya.sen@gmail.com", "11112222-3333-4444-5555-666677778888", { username: "reader_12345678" });
  const cReaderEmail = buildUsernameCandidates("reader.alex@gmail.com", "11112222-3333-4444-5555-666677778888", {});
  check("auth pack: explicit readerclub allowed (no LIKE wildcard bug)",
    cReaderClub[0] === "readerclub");
  check("auth pack: explicit reader_* metadata skipped in favor of email prefix",
    cLegacyExplicit[0] === "maya_sen" && !cLegacyExplicit.includes("reader_12345678"));
  check("auth pack: email-derived reader_* prefix preserved in parity with SQL trigger",
    cReaderEmail[0] === "reader_alex" && cReaderEmail[1] === "reader_alex_2" && cReaderEmail[2] === "reader_alex_3");

  const nowMs = Date.parse("2027-01-02T12:00:00Z");
  const freshIso = new Date(nowMs - 60_000).toISOString();
  const staleIso = new Date(nowMs - 48 * 3600_000).toISOString();
  const baseProfile = {
    id: "u1",
    username: "anika_sen",
    display_name: "Anika Sen",
    bio: "",
    avatar_path: null,
    locale: "bn",
    role: "reader",
    created_at: freshIso,
    updated_at: freshIso,
  };
  check("auth pack: shouldPromptGoogleFollowOfficial returns true for fresh Google-only user",
    shouldPromptGoogleFollowOfficial({
      user: { id: "u1", email: "a@b.com", provider: "google", providers: ["google"], createdAt: freshIso, hasSignupFollowChoice: false },
      profile: baseProfile,
      alreadyDismissed: false,
      nowMs,
    }) === true);
  check("auth pack: shouldPromptGoogleFollowOfficial skips email/linked/old/official/dismissed",
    shouldPromptGoogleFollowOfficial({
      user: { id: "u1", email: "a@b.com", provider: "google", providers: ["google"], createdAt: freshIso, hasSignupFollowChoice: true },
      profile: baseProfile, alreadyDismissed: false, nowMs,
    }) === false &&
    shouldPromptGoogleFollowOfficial({
      user: { id: "u1", email: "a@b.com", provider: "google", providers: ["email", "google"], createdAt: freshIso, hasSignupFollowChoice: false },
      profile: baseProfile, alreadyDismissed: false, nowMs,
    }) === false &&
    shouldPromptGoogleFollowOfficial({
      user: { id: "u1", email: "a@b.com", provider: "google", providers: ["google"], createdAt: staleIso, hasSignupFollowChoice: false },
      profile: { ...baseProfile, created_at: staleIso }, alreadyDismissed: false, nowMs,
    }) === false &&
    shouldPromptGoogleFollowOfficial({
      user: { id: "u1", email: "a@b.com", provider: "google", providers: ["google"], createdAt: freshIso, hasSignupFollowChoice: false },
      profile: { ...baseProfile, username: "golponeer" }, alreadyDismissed: false, nowMs,
    }) === false &&
    shouldPromptGoogleFollowOfficial({
      user: { id: "u1", email: "a@b.com", provider: "google", providers: ["google"], createdAt: freshIso, hasSignupFollowChoice: false },
      profile: baseProfile, alreadyDismissed: true, nowMs,
    }) === false);

  check("auth pack: parseOAuthCallbackError maps callback errors",
    parseOAuthCallbackError("?error=access_denied", "") === "googleAuthCancelled" &&
    parseOAuthCallbackError("", "#error=server_error&error_description=Unsupported+provider%3A+provider+is+not+enabled") === "googleAuthUnavailable" &&
    parseOAuthCallbackError("?error=invalid_request", "") === "googleAuthFailed" &&
    parseOAuthCallbackError("?next=/write", "#access_token=abc&error=ignored") === null);

  const dpAuth = new DemoProvider();
  let blankErr = null;
  try { await dpAuth.resendSignupConfirmation("   "); } catch (e) { blankErr = e?.code ?? "threw"; }
  let existingOk = false;
  let missingOk = false;
  try { await dpAuth.resendSignupConfirmation("nusrat@golpoghor.demo"); existingOk = true; } catch { existingOk = false; }
  try { await dpAuth.resendSignupConfirmation("nobody-exists@example.com"); missingOk = true; } catch { missingOk = false; }
  let googleErr = null;
  try { await dpAuth.signInWithGoogle("/write"); } catch (e) { googleErr = e?.code ?? "threw"; }

  check("auth pack: demo resend no-enumeration + blank rejected",
    blankErr === "invalidInput" && existingOk && missingOk);
  check("auth pack: demo Google sign-in degrades gracefully",
    googleErr === "googleAuthDemoUnavailable");

  // GIS + signInWithIdToken helpers
  const { sha256Hex, generateGoogleNonce, clampGisButtonWidth } = authHelpers;
  const helloHash = await sha256Hex("hello");
  const nonce1 = await generateGoogleNonce();
  const nonce2 = await generateGoogleNonce();
  check("auth pack: sha256Hex matches known digest",
    helloHash === "2cf24dba5fb0a30e26e83b2ac5b9e29e1b161e5c1fa7425e73043362938b9824");
  check("auth pack: generateGoogleNonce produces unique 64-hex pair matching sha256",
    !!nonce1 && !!nonce2 &&
    /^[a-f0-9]{64}$/.test(nonce1.rawNonce) &&
    /^[a-f0-9]{64}$/.test(nonce1.hashedNonce) &&
    nonce1.rawNonce !== nonce1.hashedNonce &&
    nonce1.hashedNonce === (await sha256Hex(nonce1.rawNonce)) &&
    nonce1.rawNonce !== nonce2.rawNonce);
  check("auth pack: clampGisButtonWidth enforces GIS [200, 400] integer bounds",
    clampGisButtonWidth(0) === 240 &&
    clampGisButtonWidth(180) === 200 &&
    clampGisButtonWidth(240) === 240 &&
    clampGisButtonWidth(355.9) === 355 &&
    clampGisButtonWidth(520) === 400);

  let idTokenErr = null;
  try { await dpAuth.signInWithGoogleIdToken("fake.jwt.token", nonce1.rawNonce); } catch (e) { idTokenErr = e?.code ?? "threw"; }
  check("auth pack: demo signInWithGoogleIdToken degrades gracefully",
    idTokenErr === "googleAuthDemoUnavailable");
}

console.log("");
for (const [st, name] of results) console.log(`${st}  ${name}`);
const fails = results.filter((r) => r[0] === "FAIL").length;
console.log(`\n${results.length - fails}/${results.length} passed`);
