import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useApp } from "../lib/app-context";
import { usePageMeta } from "../lib/page-meta";
import { Layout } from "../components/layout";
import { Avatar, Badge, Button, ButtonLink, Card, Dropdown, EmptyState, Input, Label, Modal, Spinner, Textarea } from "../components/ui";
import { SentMessagesList } from "../components/sent-messages";
import { AdminPaymentsTab } from "../components/admin-payments";
import { AuditListSkeleton, FeaturedListSkeleton, MetricCardSkeleton, ReportCardSkeleton, ShelfEditorSkeleton } from "../components/skeleton";
import { AppError, formatDate, timeAgo } from "../lib/utils";
import type { AnthologyStatus, Appeal, CuratedShelf, Report, ReportTarget, ShelfLayout, Story } from "../lib/types";
import { storyPath } from "../components/story-card";
import { SHELF_ACCENTS } from "../components/shelf-blocks";

function RequireModerator({ children }: { children: React.ReactNode }) {
  const { t, session, sessionLoading, isModerator } = useApp();
  if (sessionLoading) return <Layout><Spinner /></Layout>;
  if (!session || !isModerator) {
    return (
      <Layout>
        <EmptyState
          title={t("errors", !session ? "signInRequired" : "notModerator")}
          action={<ButtonLink to="/">{t("nav", "home")}</ButtonLink>}
        />
      </Layout>
    );
  }
  return <>{children}</>;
}

function useTarget(type: ReportTarget, id: string) {
  const { dp } = useApp();
  return useQuery({
    queryKey: ["reportTarget", type, id],
    queryFn: () => dp.resolveReportTarget(type, id),
  });
}

function TargetLink({ type, id }: { type: ReportTarget; id: string }) {
  const { data, isLoading } = useTarget(type, id);
  if (isLoading) return <span className="text-xs text-ink-faint">…</span>;
  if (!data) return <span className="text-xs text-clay">({type} — deleted?)</span>;
  return data.url ? (
    <Link to={data.url} className="text-sm font-medium text-river hover:underline">{data.label}</Link>
  ) : (
    <span className="text-sm">{data.label}</span>
  );
}

/** Restore button with a confirmation step (restoring makes content public again). */
function RestoreButton({ targetType, targetId, onDone }: { targetType: ReportTarget; targetId: string; onDone: () => void }) {
  const { t, dp } = useApp();
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function restore() {
    setBusy(true);
    setError(null);
    try {
      if (targetType === "story") await dp.restoreStory(targetId);
      else if (targetType === "chapter") await dp.restoreChapter(targetId);
      else if (targetType === "comment") await dp.restoreComment(targetId);
      else if (targetType === "keepsake") await dp.restoreKeepsake(targetId);
      setConfirm(false);
      onDone();
    } catch (e) {
      // Was try/finally with no catch: a failed restore left the modal
      // open with no explanation. Now the failure is shown, and the
      // moderator can retry or close.
      setError(e instanceof AppError ? t("errors", e.code) : t("errors", "generic"));
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <Button size="sm" variant="secondary" disabled={busy} onClick={() => setConfirm(true)}>
        {t("moderation", "restore")}
      </Button>
      <Modal open={confirm} onClose={() => setConfirm(false)} title={t("moderation", "restoreConfirmTitle")}>
        <p className="text-sm text-ink-soft">{t("moderation", "restoreConfirmBody")}</p>
        {error && <p className="mt-3 text-sm text-clay">{error}</p>}
        <div className="mt-4 flex justify-end gap-2">
          <Button variant="ghost" onClick={() => setConfirm(false)}>{t("common", "cancel")}</Button>
          <Button disabled={busy} onClick={restore}>{t("common", "confirm")}</Button>
        </div>
      </Modal>
    </>
  );
}

function ContentStatusBadge({ status }: { status: string | null | undefined }) {
  const { t } = useApp();
  if (!status) return null;
  if (status === "hidden") return <Badge tone="clay">{t("story", "hidden")}</Badge>;
  if (status === "visible") return <Badge tone="sage">{t("moderation", "resolved")}</Badge>;
  return <Badge>{status}</Badge>;
}

function ReportCard({ report }: { report: Report }) {
  const { t, locale, dp } = useApp();
  const queryClient = useQueryClient();
  const [busy, setBusy] = useState<string | null>(null);
  const [cleanupWarn, setCleanupWarn] = useState(false);
  const [cleanupOk, setCleanupOk] = useState(false);
  const target = useTarget(report.target_type, report.target_id);

  const refresh = () => {
    queryClient.invalidateQueries({ queryKey: ["reports"] });
    queryClient.invalidateQueries({ queryKey: ["audit"] });
    queryClient.invalidateQueries({ queryKey: ["reportTarget"] });
  };

  async function act(label: string, fn: () => Promise<unknown>) {
    setBusy(label);
    try {
      const result = await fn();
      refresh();
      return result;
    } finally {
      setBusy(null);
    }
  }

  const statusTone = { open: "clay", in_review: "gold", resolved: "sage", dismissed: "sage" } as const;
  const isHidden = target.data?.status === "hidden";
  const isRestricted = target.data?.status === "restricted";
  const restorable = ((report.target_type === "story" || report.target_type === "chapter" || report.target_type === "comment") && isHidden)
    || (report.target_type === "keepsake" && isRestricted);

  return (
    <Card className="p-5">
      <div className="flex flex-wrap items-center gap-2">
        <Badge tone={statusTone[report.status]}>{t("moderation", report.status === "open" ? "open" : report.status === "in_review" ? "inReview" : report.status === "resolved" ? "resolved" : "dismissed")}</Badge>
        <Badge>{report.target_type}</Badge>
        <ContentStatusBadge status={target.data?.status} />
        <span className="ml-auto text-xs text-ink-faint">{timeAgo(report.created_at, locale)}</span>
      </div>

      <div className="mt-3">
        <p className="text-xs font-semibold uppercase tracking-wide text-ink-faint">{t("moderation", "target")}</p>
        <TargetLink type={report.target_type} id={report.target_id} />
      </div>

      <div className="mt-2">
        <p className="text-sm"><strong>{t("reports", "reason")}:</strong> {report.reason}</p>
        {report.details && <p className="mt-1 text-sm text-ink-soft">{report.details}</p>}
      </div>

      <div className="mt-4 flex flex-wrap gap-2 border-t border-ink/10 pt-4">
        {report.status === "open" && (
          <Button size="sm" variant="secondary" disabled={!!busy}
            onClick={() => act("review", () => dp.updateReport(report.id, "in_review"))}>
            {t("moderation", "markInReview")}
          </Button>
        )}
        {(report.status === "open" || report.status === "in_review") && (
          <>
            {report.target_type === "story" && !isHidden && (
              <Button size="sm" variant="danger" disabled={!!busy}
                onClick={async () => {
                  setCleanupWarn(false);
                  const ok = await act("hide", () => dp.moderateStory(report.target_id, "hidden"));
                  if (ok === false) setCleanupWarn(true);
                }}>
                {t("moderation", "hideStory")}
              </Button>
            )}
            {report.target_type === "chapter" && !isHidden && (
              <Button size="sm" variant="danger" disabled={!!busy}
                onClick={() => act("hide", () => dp.moderateChapter(report.target_id, "hidden"))}>
                {t("moderation", "hideChapter")}
              </Button>
            )}
            {report.target_type === "comment" && !isHidden && (
              <Button size="sm" variant="danger" disabled={!!busy}
                onClick={() => act("hide", () => dp.moderateComment(report.target_id, "hidden"))}>
                {t("moderation", "hideComment")}
              </Button>
            )}
            {report.target_type === "keepsake" && !isRestricted && (
              <Button size="sm" variant="danger" disabled={!!busy}
                onClick={() => act("restrict", () => dp.restrictKeepsake(report.target_id))}>
                {t("moderation", "restrictKeepsake")}
              </Button>
            )}
            <Button size="sm" variant="secondary" disabled={!!busy}
              onClick={() => act("resolve", () => dp.updateReport(report.id, "resolved"))}>
              {t("moderation", "markResolved")}
            </Button>
            <Button size="sm" variant="ghost" disabled={!!busy}
              onClick={() => act("dismiss", () => dp.updateReport(report.id, "dismissed"))}>
              {t("moderation", "dismiss")}
            </Button>
          </>
        )}
        {restorable && (
          <RestoreButton targetType={report.target_type} targetId={report.target_id} onDone={refresh} />
        )}
        {report.target_type === "story" && isHidden && (
          <Button size="sm" variant="secondary" disabled={!!busy}
            onClick={async () => {
              setCleanupWarn(false);
              setCleanupOk(false);
              const ok = await act("retryThumb", () => dp.retryPublicThumbCleanup(report.target_id));
              if (ok) setCleanupOk(true);
              else setCleanupWarn(true);
            }}>
            {t("moderation", "retryThumbCleanup")}
          </Button>
        )}
        {busy && <span className="self-center text-xs text-ink-faint">{t("common", "loading")}</span>}
        {cleanupWarn && <p className="w-full text-sm text-clay">{t("moderation", "thumbCleanupWarn")}</p>}
        {cleanupOk && <p className="w-full text-sm text-river">{t("moderation", "thumbCleanupOk")}</p>}
      </div>
    </Card>
  );
}

function AppealCard({ appeal }: { appeal: Appeal }) {
  const { t, locale, dp } = useApp();
  const queryClient = useQueryClient();
  const [deciding, setDeciding] = useState<"approved" | "declined" | null>(null);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const target = useTarget(appeal.target_type, appeal.target_id);
  // Fallback restore only if auto-restore did not complete. Appeals only
  // ever target stories/chapters/comments (AppealTarget excludes
  // keepsakes), and those hide with status "hidden" — so the gate is
  // just "still hidden". Without it, every approved card shows a Restore
  // button that fails (the target is already public after auto-restore).
  const restorable = target.data?.status === "hidden";

  const refresh = () => {
    queryClient.invalidateQueries({ queryKey: ["appeals"] });
    queryClient.invalidateQueries({ queryKey: ["audit"] });
    queryClient.invalidateQueries({ queryKey: ["reportTarget"] });
  };

  async function decide() {
    if (!deciding) return;
    setBusy(true);
    try {
      await dp.decideAppeal(appeal.id, deciding, note);
      setDeciding(null);
      setNote("");
      refresh();
    } finally {
      setBusy(false);
    }
  }

  const tone = appeal.status === "pending" ? "gold" : appeal.status === "approved" ? "sage" : "clay";

  return (
    <Card className="p-5">
      <div className="flex flex-wrap items-center gap-2">
        <Badge tone={tone}>{t("appeals", appeal.status)}</Badge>
        <Badge>{appeal.target_type}</Badge>
        <span className="ml-auto text-xs text-ink-faint">{timeAgo(appeal.created_at, locale)}</span>
      </div>

      <div className="mt-3">
        <p className="text-xs font-semibold uppercase tracking-wide text-ink-faint">{t("moderation", "target")}</p>
        {appeal.target_url ? (
          <Link to={appeal.target_url} className="text-sm font-medium text-river hover:underline">
            {appeal.target_label ?? appeal.target_id}
          </Link>
        ) : (
          <span className="text-sm">{appeal.target_label ?? appeal.target_id}</span>
        )}
        <p className="mt-1 text-xs text-ink-faint">
          {appeal.author?.display_name ?? appeal.author_id.slice(0, 8)}
          {appeal.author ? ` (@${appeal.author.username})` : ""}
        </p>
      </div>

      <div className="mt-2">
        <p className="text-sm"><strong>{t("appeals", "reason")}:</strong> {appeal.reason}</p>
        {appeal.status !== "pending" && appeal.decision_note && (
          <p className="mt-1 text-sm text-ink-soft">
            <strong>{t("appeals", "decidedNote")}:</strong> {appeal.decision_note}
          </p>
        )}
      </div>

      {appeal.status === "pending" && (
        <div className="mt-4 flex flex-wrap gap-2 border-t border-ink/10 pt-4">
          <Button size="sm" onClick={() => setDeciding("approved")}>{t("appeals", "approve")}</Button>
          <Button size="sm" variant="danger" onClick={() => setDeciding("declined")}>{t("appeals", "decline")}</Button>
        </div>
      )}

      {appeal.status === "approved" && restorable && (
        <div className="mt-4 flex flex-wrap gap-2 border-t border-ink/10 pt-4">
          <RestoreButton targetType={appeal.target_type} targetId={appeal.target_id} onDone={refresh} />
        </div>
      )}

      <Modal
        open={deciding !== null}
        onClose={() => setDeciding(null)}
        title={deciding === "approved" ? t("appeals", "approve") : t("appeals", "decline")}
      >
        <p className="text-sm text-ink-soft">{t("appeals", "approveNote")}</p>
        <label className="mt-3 block text-sm font-medium text-ink-soft" htmlFor={`appeal-note-${appeal.id}`}>
          {t("appeals", "decisionNote")}
        </label>
        <Textarea
          id={`appeal-note-${appeal.id}`}
          rows={3}
          value={note}
          onChange={(e) => setNote(e.target.value)}
          placeholder={t("appeals", "decisionNotePlaceholder")}
        />
        <div className="mt-4 flex justify-end gap-2">
          <Button variant="ghost" onClick={() => setDeciding(null)}>{t("common", "cancel")}</Button>
          <Button variant={deciding === "declined" ? "danger" : "primary"} disabled={busy} onClick={decide}>
            {t("common", "confirm")}
          </Button>
        </div>
      </Modal>
    </Card>
  );
}

function FeaturedTab() {
  const { t, dp } = useApp();
  const queryClient = useQueryClient();
  const [selected, setSelected] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const featuredQuery = useQuery({ queryKey: ["admin-featured"], queryFn: () => dp.listAllFeatured() });
  const publicQuery = useQuery({ queryKey: ["admin-public-stories"], queryFn: () => dp.listStories({ limit: 100 }) });

  const featured = featuredQuery.data ?? [];
  const featuredIds = new Set(featured.map((s) => s.id));
  const candidates = (publicQuery.data?.stories ?? []).filter((s) => !featuredIds.has(s.id));

  const refresh = () => {
    queryClient.invalidateQueries({ queryKey: ["admin-featured"] });
    queryClient.invalidateQueries({ queryKey: ["admin-public-stories"] });
    queryClient.invalidateQueries({ queryKey: ["stories"] });
    queryClient.invalidateQueries({ queryKey: ["user-badges"] });
    queryClient.invalidateQueries({ queryKey: ["notifications"] });
  };

  async function act(label: string, fn: () => Promise<unknown>) {
    setBusy(label);
    setError(null);
    try {
      await fn();
      refresh();
    } catch (e: any) {
      setError(e?.code ?? "generic");
    } finally {
      setBusy(null);
    }
  }

  async function feature() {
    if (!selected) return;
    const pos = Math.max(0, ...featured.map((s) => s.featured_position ?? 0)) + 1;
    await act("feature", () => dp.setFeaturedPosition(selected, pos));
    setSelected("");
  }

  async function move(story: Story, dir: -1 | 1) {
    const idx = featured.findIndex((s) => s.id === story.id);
    const neighbor = featured[idx + dir];
    if (idx < 0 || !neighbor) return;
    const a = story.featured_position ?? 0;
    const b = neighbor.featured_position ?? 0;
    // No unique constraint on positions, so a plain two-step swap cannot collide.
    await act("move", async () => {
      await dp.setFeaturedPosition(story.id, b);
      await dp.setFeaturedPosition(neighbor.id, a);
    });
  }

  async function remove(story: Story) {
    const pos = story.featured_position ?? 0;
    await act("remove", async () => {
      await dp.setFeaturedPosition(story.id, null);
      // Renumber so positions stay dense 1..N.
      for (const s of featured) {
        if (s.id !== story.id && (s.featured_position ?? 0) > pos) {
          await dp.setFeaturedPosition(s.id, (s.featured_position ?? 0) - 1);
        }
      }
    });
  }

  return (
    <div className="flex flex-col gap-4">
      <Card className="p-5">
        <div className="flex flex-wrap items-center gap-2">
          <Dropdown
            ariaLabel={t("moderation", "featureStory")}
            value={selected}
            options={[{ value: "", label: t("moderation", "chooseStory") }, ...candidates.map((s) => ({ value: s.id, label: s.title }))]}
            onChange={setSelected}
          />
          <Button size="sm" disabled={!selected || busy !== null} onClick={feature}>
            {t("moderation", "featureStory")}
          </Button>
        </div>
        {error ? <p className="mt-2 text-sm text-clay">{t("errors", error)}</p> : null}
      </Card>
      {featuredQuery.isLoading ? (
        <FeaturedListSkeleton />
      ) : featured.length ? (
        <Card className="divide-y divide-ink/10">
          {featured.map((s, i) => (
            <div key={s.id} className="flex flex-wrap items-center gap-2 px-5 py-3 text-sm">
              <span className="font-serif font-bold">#{s.featured_position}</span>
              <Link to={storyPath(s)} className="font-medium hover:underline">{s.title}</Link>
              <span className="text-ink-faint">{s.author?.display_name ?? ""}</span>
              <span className="ml-auto flex gap-2">
                <Button size="sm" variant="secondary" disabled={i === 0 || busy !== null} onClick={() => move(s, -1)}>
                  ↑ {t("moderation", "moveUp")}
                </Button>
                <Button size="sm" variant="secondary" disabled={i === featured.length - 1 || busy !== null} onClick={() => move(s, 1)}>
                  ↓ {t("moderation", "moveDown")}
                </Button>
                <Button size="sm" variant="danger" disabled={busy !== null} onClick={() => remove(s)}>
                  {t("moderation", "removeFeatured")}
                </Button>
              </span>
            </div>
          ))}
        </Card>
      ) : (
        <EmptyState title={t("moderation", "featuredEmpty")} />
      )}
    </div>
  );
}

/** Accent swatches for a shelf: gold is the default look shelves already had. */
function AccentPicker({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const { t } = useApp();
  return (
    <div className="flex shrink-0 items-center gap-2" role="group" aria-label={t("moderation", "shelfAccent")}>
      {SHELF_ACCENTS.map((a) => (
        <button
          key={a.key}
          type="button"
          title={a.key}
          aria-label={a.key}
          aria-pressed={value === a.key}
          onClick={() => onChange(a.key)}
          className={`h-7 w-7 rounded-full ${value === a.key ? "ring-2 ring-ink ring-offset-2" : "border border-ink/15"}`}
          style={{ backgroundColor: a.hex }}
        />
      ))}
    </div>
  );
}

function ShelfEditor({ shelf, shelves, publicStories, refresh }: { shelf: CuratedShelf; shelves: CuratedShelf[]; publicStories: Story[]; refresh: () => void }) {
  const { t, dp } = useApp();
  const [name, setName] = useState(shelf.name);
  const [tagline, setTagline] = useState(shelf.tagline ?? "");
  const [layout, setLayout] = useState<ShelfLayout>(shelf.layout);
  const [accent, setAccent] = useState(shelf.accent ?? "gold");
  const [selected, setSelected] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const inShelf = new Set(shelf.stories.map((s) => s.id));
  const candidates = publicStories.filter((s) => !inShelf.has(s.id));

  async function act(label: string, fn: () => Promise<unknown>) {
    setBusy(label);
    setError(null);
    try {
      await fn();
      refresh();
    } catch (e: any) {
      setError(e?.code ?? "generic");
    } finally {
      setBusy(null);
    }
  }

  async function save() {
    await act("save", () => dp.updateShelf(shelf.id, { name, tagline, layout, accent }));
  }

  async function moveShelf(dir: -1 | 1) {
    const idx = shelves.findIndex((s) => s.id === shelf.id);
    const neighbor = shelves[idx + dir];
    if (idx < 0 || !neighbor) return;
    await act("move", async () => {
      await dp.updateShelf(shelf.id, { position: neighbor.position });
      await dp.updateShelf(neighbor.id, { position: shelf.position });
    });
  }

  async function removeShelf() {
    const pos = shelf.position;
    await act("delete", async () => {
      await dp.deleteShelf(shelf.id);
      for (const s of shelves) {
        if (s.id !== shelf.id && s.position > pos) await dp.updateShelf(s.id, { position: s.position - 1 });
      }
    });
  }

  async function addItem() {
    if (!selected) return;
    await act("add", () => dp.addShelfItem(shelf.id, selected));
    setSelected("");
  }

  async function moveItem(story: Story, dir: -1 | 1) {
    const idx = shelf.stories.findIndex((s) => s.id === story.id);
    const neighbor = shelf.stories[idx + dir];
    if (idx < 0 || !neighbor) return;
    await act("moveItem", async () => {
      await dp.setShelfItemPosition(shelf.id, story.id, idx + dir + 1);
      await dp.setShelfItemPosition(shelf.id, neighbor.id, idx + 1);
    });
  }

  async function removeItem(story: Story) {
    const idx = shelf.stories.findIndex((s) => s.id === story.id);
    await act("removeItem", async () => {
      await dp.removeShelfItem(shelf.id, story.id);
      for (let i = idx + 1; i < shelf.stories.length; i++) {
        await dp.setShelfItemPosition(shelf.id, shelf.stories[i].id, i);
      }
    });
  }

  return (
    <Card className="p-5">
      <div className="flex flex-wrap items-center gap-2">
        <input
          aria-label={t("moderation", "shelfName")}
          className="min-w-[200px] flex-1 rounded-lg border border-ink/15 bg-white px-3 py-2 text-sm focus:border-river focus:outline-none"
          value={name}
          onChange={(e) => setName(e.target.value)}
        />
        <input
          aria-label={t("moderation", "shelfTagline")}
          className="min-w-[200px] flex-1 rounded-lg border border-ink/15 bg-white px-3 py-2 text-sm focus:border-river focus:outline-none"
          value={tagline}
          onChange={(e) => setTagline(e.target.value)}
          placeholder={t("moderation", "shelfTaglinePlaceholder")}
          maxLength={160}
        />
        {shelf.slug ? (
          <Link to={`/shelves/${shelf.slug}`} className="shrink-0 text-sm font-medium text-river hover:underline">
            {t("home", "viewAll")} →
          </Link>
        ) : null}
        <Dropdown
          ariaLabel={t("moderation", "shelfLayout")}
          value={layout}
          options={[
            { value: "horizontal", label: t("moderation", "layoutHorizontal") },
            { value: "vertical", label: t("moderation", "layoutVertical") },
          ]}
          onChange={(v) => setLayout(v as ShelfLayout)}
        />
        <AccentPicker value={accent} onChange={setAccent} />
        <Button size="sm" disabled={busy !== null || !name.trim()} onClick={save}>
          {t("moderation", "saveShelf")}
        </Button>
        <Button size="sm" variant="secondary" disabled={shelves[0]?.id === shelf.id || busy !== null} onClick={() => moveShelf(-1)}>
          ↑ {t("moderation", "moveUp")}
        </Button>
        <Button size="sm" variant="secondary" disabled={shelves[shelves.length - 1]?.id === shelf.id || busy !== null} onClick={() => moveShelf(1)}>
          ↓ {t("moderation", "moveDown")}
        </Button>
        <Button size="sm" variant="danger" disabled={busy !== null} onClick={removeShelf}>
          {t("moderation", "deleteShelf")}
        </Button>
      </div>
      {error ? <p className="mt-2 text-sm text-clay">{t("errors", error)}</p> : null}
      <div className="mt-4 flex flex-wrap items-center gap-2">
        <Dropdown
          ariaLabel={t("moderation", "addStoryToShelf")}
          value={selected}
          options={[{ value: "", label: t("moderation", "chooseStory") }, ...candidates.map((s) => ({ value: s.id, label: s.title }))]}
          onChange={setSelected}
        />
        <Button size="sm" disabled={!selected || busy !== null} onClick={addItem}>
          {t("moderation", "addStoryToShelf")}
        </Button>
      </div>
      {shelf.stories.length ? (
        <div className="mt-4 divide-y divide-ink/10 border-t border-ink/10">
          {shelf.stories.map((s, i) => (
            <div key={s.id} className="flex flex-wrap items-center gap-2 py-3 text-sm">
              <span className="font-serif font-bold">#{i + 1}</span>
              <Link to={storyPath(s)} className="font-medium hover:underline">{s.title}</Link>
              <span className="text-ink-faint">{s.author?.display_name ?? ""}</span>
              <span className="ml-auto flex gap-2">
                <Button size="sm" variant="secondary" disabled={i === 0 || busy !== null} onClick={() => moveItem(s, -1)}>
                  ↑ {t("moderation", "moveUp")}
                </Button>
                <Button size="sm" variant="secondary" disabled={i === shelf.stories.length - 1 || busy !== null} onClick={() => moveItem(s, 1)}>
                  ↓ {t("moderation", "moveDown")}
                </Button>
                <Button size="sm" variant="danger" disabled={busy !== null} onClick={() => removeItem(s)}>
                  {t("moderation", "removeShelfItem")}
                </Button>
              </span>
            </div>
          ))}
        </div>
      ) : null}
    </Card>
  );
}

function ShelvesTab() {
  const { t, dp } = useApp();
  const queryClient = useQueryClient();
  const [name, setName] = useState("");
  const [tagline, setTagline] = useState("");
  const [layout, setLayout] = useState<ShelfLayout>("horizontal");
  const [accent, setAccent] = useState("gold");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const shelvesQuery = useQuery({ queryKey: ["admin-shelves"], queryFn: () => dp.listCuratedShelves() });
  const publicQuery = useQuery({ queryKey: ["admin-public-stories"], queryFn: () => dp.listStories({ limit: 100 }) });

  const shelves = shelvesQuery.data ?? [];
  const publicStories = publicQuery.data?.stories ?? [];

  const refresh = () => {
    queryClient.invalidateQueries({ queryKey: ["admin-shelves"] });
    queryClient.invalidateQueries({ queryKey: ["curated-shelves"] });
    queryClient.invalidateQueries({ queryKey: ["stories"] });
  };

  async function create() {
    if (!name.trim()) return;
    setBusy(true);
    setError(null);
    try {
      await dp.createShelf(name, layout, tagline, accent);
      setName("");
      setTagline("");
      setLayout("horizontal");
      setAccent("gold");
      refresh();
    } catch (e: any) {
      setError(e?.code ?? "generic");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex flex-col gap-4">
      <Card className="p-5">
        <div className="flex flex-wrap items-center gap-2">
          <input
            aria-label={t("moderation", "shelfName")}
            className="min-w-[200px] flex-1 rounded-lg border border-ink/15 bg-white px-3 py-2 text-sm focus:border-river focus:outline-none"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder={t("moderation", "shelfNamePlaceholder")}
          />
          <input
            aria-label={t("moderation", "shelfTagline")}
            className="min-w-[200px] flex-1 rounded-lg border border-ink/15 bg-white px-3 py-2 text-sm focus:border-river focus:outline-none"
            value={tagline}
            onChange={(e) => setTagline(e.target.value)}
            placeholder={t("moderation", "shelfTaglinePlaceholder")}
            maxLength={160}
          />
          <Dropdown
            ariaLabel={t("moderation", "shelfLayout")}
            value={layout}
            options={[
              { value: "horizontal", label: t("moderation", "layoutHorizontal") },
              { value: "vertical", label: t("moderation", "layoutVertical") },
            ]}
            onChange={(v) => setLayout(v as ShelfLayout)}
          />
          <AccentPicker value={accent} onChange={setAccent} />
          <Button size="sm" disabled={!name.trim() || busy} onClick={create}>
            {t("moderation", "createShelf")}
          </Button>
        </div>
        {error ? <p className="mt-2 text-sm text-clay">{t("errors", error)}</p> : null}
      </Card>
      {shelvesQuery.isLoading ? (
        <>
          <ShelfEditorSkeleton />
          <ShelfEditorSkeleton />
        </>
      ) : shelves.length ? (
        shelves.map((s) => <ShelfEditor key={s.id} shelf={s} shelves={shelves} publicStories={publicStories} refresh={refresh} />)
      ) : (
        <EmptyState title={t("moderation", "shelvesEmpty")} />
      )}
    </div>
  );
}

function MessageTab() {
  const { t, dp } = useApp();
  const queryClient = useQueryClient();
  const [username, setUsername] = useState("");
  const [debouncedUsername, setDebouncedUsername] = useState("");
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [link, setLink] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [toast, setToast] = useState<{ username: string; displayName: string } | null>(null);
  const toastTimerRef = useRef<number | null>(null);

  const cleanUsername = username.trim().replace(/^@+/, "").toLowerCase();

  useEffect(() => {
    const id = window.setTimeout(() => setDebouncedUsername(cleanUsername), 250);
    return () => window.clearTimeout(id);
  }, [cleanUsername]);

  useEffect(() => {
    return () => {
      if (toastTimerRef.current !== null) window.clearTimeout(toastTimerRef.current);
    };
  }, []);

  const lookupQuery = useQuery({
    queryKey: ["profile-lookup", debouncedUsername],
    queryFn: () => dp.getProfileByUsername(debouncedUsername),
    enabled: debouncedUsername.length > 0,
    retry: 0,
  });

  const isLookingUp =
    cleanUsername.length > 0 &&
    (cleanUsername !== debouncedUsername || lookupQuery.isFetching);
  const recipient =
    cleanUsername.length > 0 &&
    cleanUsername === debouncedUsername &&
    !lookupQuery.isFetching
      ? (lookupQuery.data ?? null)
      : null;
  const notFound =
    cleanUsername.length > 0 &&
    cleanUsername === debouncedUsername &&
    lookupQuery.isFetched &&
    !lookupQuery.isFetching &&
    !lookupQuery.isError &&
    !recipient;

  async function send() {
    if (!recipient) return;
    setBusy(true);
    setError(null);
    setToast(null);
    try {
      await dp.sendAdminMessage(recipient.username, title, body, link || null);
      const sentInfo = { username: recipient.username, displayName: recipient.display_name };
      setToast(sentInfo);
      if (toastTimerRef.current !== null) window.clearTimeout(toastTimerRef.current);
      toastTimerRef.current = window.setTimeout(() => setToast(null), 5000);
      setUsername("");
      setDebouncedUsername("");
      setTitle("");
      setBody("");
      setLink("");
      queryClient.invalidateQueries({ queryKey: ["sent-messages"] });
    } catch (e: unknown) {
      const code =
        typeof e === "object" && e !== null && "code" in e && typeof (e as { code?: unknown }).code === "string"
          ? (e as { code: string }).code
          : "generic";
      const translated = t("errors", code);
      setError(translated === code ? t("errors", "generic") : translated);
    } finally {
      setBusy(false);
    }
  }

  const valid = !!recipient && !isLookingUp && title.trim() !== "" && body.trim() !== "";

  return (
    <div className="flex flex-col gap-8">
      <Card className="max-w-xl p-5">
        <div className="flex flex-col gap-4">
          <div>
            <Label htmlFor="msg-username">{t("moderation", "messageUsername")}</Label>
            <Input
              id="msg-username"
              value={username}
              onChange={(e) => {
                setUsername(e.target.value);
                setError(null);
              }}
              placeholder={t("moderation", "messageUsernamePlaceholder")}
              autoComplete="off"
            />
            {isLookingUp && (
              <p className="mt-2 text-xs text-ink-faint" role="status">
                {t("moderation", "recipientLookingUp")}
              </p>
            )}
            {recipient && (
              <div
                className="mt-2 flex items-center gap-3 rounded-lg border border-river/25 bg-river-soft/40 px-3 py-2"
                role="status"
                aria-label={t("moderation", "recipientFound")}
              >
                <Avatar
                  name={recipient.display_name}
                  src={dp.avatarUrl(recipient.avatar_path)}
                  size="sm"
                />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-semibold text-ink">{recipient.display_name}</p>
                  <p className="truncate text-xs text-ink-soft">@{recipient.username}</p>
                </div>
              </div>
            )}
            {notFound && (
              <p className="mt-2 rounded-lg bg-clay-soft px-3 py-2 text-sm text-clay-dark" role="alert">
                {t("moderation", "recipientNotFound")}
              </p>
            )}
            {lookupQuery.isError && cleanUsername === debouncedUsername && (
              <p className="mt-2 rounded-lg bg-clay-soft px-3 py-2 text-sm text-clay-dark" role="alert">
                {t("errors", "generic")}
              </p>
            )}
          </div>
          <div>
            <Label htmlFor="msg-title">{t("moderation", "messageTitle")}</Label>
            <Input id="msg-title" value={title} onChange={(e) => setTitle(e.target.value)} maxLength={200} placeholder={t("moderation", "messageTitlePlaceholder")} />
          </div>
          <div>
            <Label htmlFor="msg-body">{t("moderation", "messageBody")}</Label>
            <Textarea id="msg-body" value={body} onChange={(e) => setBody(e.target.value)} maxLength={2000} rows={5} placeholder={t("moderation", "messageBodyPlaceholder")} />
          </div>
          <div>
            <Label htmlFor="msg-link">{t("moderation", "messageLink")}</Label>
            <Input id="msg-link" value={link} onChange={(e) => setLink(e.target.value)} placeholder={t("moderation", "messageLinkPlaceholder")} />
            <p className="mt-1 text-xs text-ink-faint">{t("moderation", "messageLinkHint")}</p>
          </div>
          {error ? <p className="text-sm text-clay" role="alert">{error}</p> : null}
          <div>
            <Button onClick={send} disabled={!valid || busy}>{t("moderation", "messageSend")}</Button>
          </div>
        </div>
      </Card>

      <section className="max-w-2xl">
        <h2 className="font-serif text-xl font-bold">{t("moderation", "sentMessages")}</h2>
        <div className="mb-4 mt-2 h-0.5 w-10 bg-gold" aria-hidden />
        <SentMessagesList />
      </section>

      {toast && (
        <div
          role="status"
          aria-live="polite"
          className="fixed bottom-20 right-4 z-50 flex max-w-[calc(100vw-2rem)] items-center gap-3 rounded-xl bg-river px-4 py-3 text-sm font-medium text-paper shadow-lift md:bottom-6"
        >
          <span>
            {t("moderation", "messageSentTo")} {toast.displayName} (@{toast.username})
          </span>
          <button
            type="button"
            onClick={() => setToast(null)}
            aria-label={t("common", "close")}
            className="shrink-0 rounded px-1 text-paper/80 hover:text-paper"
          >
            ✕
          </button>
        </div>
      )}
    </div>
  );
}

function AnthologiesTab() {
  const { t, locale, dp } = useApp();
  const qc = useQueryClient();

  const [slug, setSlug] = useState("");
  const [titleBn, setTitleBn] = useState("");
  const [titleEn, setTitleEn] = useState("");
  const [themeBn, setThemeBn] = useState("");
  const [themeEn, setThemeEn] = useState("");
  const [prizeBn, setPrizeBn] = useState("");
  const [prizeEn, setPrizeEn] = useState("");
  const [deadline, setDeadline] = useState("");
  const [createErr, setCreateErr] = useState<string | null>(null);
  const [busyCreate, setBusyCreate] = useState(false);

  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [rankDrafts, setRankDrafts] = useState<Record<string, string>>({});
  const [actionErr, setActionErr] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [deleteTargetId, setDeleteTargetId] = useState<string | null>(null);

  const anthologiesQuery = useQuery({
    queryKey: ["anthologies"],
    queryFn: () => dp.listAnthologies(),
  });
  const list = anthologiesQuery.data ?? [];
  const activeAnthology = list.find((a) => a.id === selectedId) ?? list[0] ?? null;

  const subsQuery = useQuery({
    queryKey: ["anthology-submissions", activeAnthology?.id ?? ""],
    queryFn: () => dp.listAnthologySubmissions(activeAnthology!.id),
    enabled: !!activeAnthology?.id,
  });
  const subs = subsQuery.data ?? [];

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    setCreateErr(null);
    const cleanSlug = slug.trim().toLowerCase();
    if (!cleanSlug || !titleBn.trim() || !titleEn.trim() || !deadline) {
      setCreateErr(t("errors", "generic"));
      return;
    }
    setBusyCreate(true);
    try {
      const created = await dp.createAnthology({
        slug: cleanSlug,
        title_bn: titleBn.trim(),
        title_en: titleEn.trim(),
        theme_bn: themeBn.trim(),
        theme_en: themeEn.trim(),
        prize_text_bn: prizeBn.trim(),
        prize_text_en: prizeEn.trim(),
        deadline: new Date(deadline).toISOString(),
      });
      setSlug("");
      setTitleBn("");
      setTitleEn("");
      setThemeBn("");
      setThemeEn("");
      setPrizeBn("");
      setPrizeEn("");
      setDeadline("");
      setSelectedId(created.id);
      qc.invalidateQueries({ queryKey: ["anthologies"] });
      qc.invalidateQueries({ queryKey: ["notifications"] });
    } catch (err) {
      setCreateErr(err instanceof AppError ? t("errors", err.code) : t("errors", "generic"));
    } finally {
      setBusyCreate(false);
    }
  }

  async function handleStatusChange(id: string, status: AnthologyStatus) {
    setActionErr(null);
    setBusyId(id);
    try {
      await dp.updateAnthology(id, { status });
      qc.invalidateQueries({ queryKey: ["anthologies"] });
      qc.invalidateQueries({ queryKey: ["anthology-submissions", id] });
      qc.invalidateQueries({ queryKey: ["notifications"] });
      qc.invalidateQueries({ queryKey: ["user-badges"] });
      qc.invalidateQueries({ queryKey: ["anthology-win-counts"] });
    } catch (err) {
      setActionErr(err instanceof AppError ? t("errors", err.code) : t("errors", "generic"));
    } finally {
      setBusyId(null);
    }
  }

  async function handleWinnerToggle(subId: string, currentlyWinner: boolean) {
    setActionErr(null);
    setBusyId(subId);
    try {
      const rawRank = Object.hasOwn(rankDrafts, subId) ? rankDrafts[subId] : "1";
      const parsedRank = Math.max(1, parseInt(rawRank || "1", 10) || 1);
      await dp.setAnthologyWinner(subId, !currentlyWinner, !currentlyWinner ? parsedRank : null);
      qc.invalidateQueries({ queryKey: ["anthology-submissions", activeAnthology?.id ?? ""] });
      qc.invalidateQueries({ queryKey: ["anthologies"] });
      qc.invalidateQueries({ queryKey: ["user-badges"] });
      qc.invalidateQueries({ queryKey: ["anthology-win-counts"] });
    } catch (err) {
      setActionErr(err instanceof AppError ? t("errors", err.code) : t("errors", "generic"));
    } finally {
      setBusyId(null);
    }
  }

  async function handleDeleteConfirm() {
    if (!deleteTargetId) return;
    setActionErr(null);
    setBusyId(deleteTargetId);
    try {
      await dp.deleteAnthology(deleteTargetId);
      setDeleteTargetId(null);
      if (selectedId === deleteTargetId) setSelectedId(null);
      qc.invalidateQueries({ queryKey: ["anthologies"] });
      qc.invalidateQueries({ queryKey: ["anthology-submissions"] });
      qc.invalidateQueries({ queryKey: ["notifications"] });
      qc.invalidateQueries({ queryKey: ["user-badges"] });
      qc.invalidateQueries({ queryKey: ["anthology-win-counts"] });
    } catch (err) {
      setActionErr(err instanceof AppError ? t("errors", err.code) : t("errors", "generic"));
    } finally {
      setBusyId(null);
    }
  }

  const statusOptions = [
    { value: "open", label: t("anthology", "statusOpen") },
    { value: "closed", label: t("anthology", "statusClosed") },
    { value: "announced", label: t("anthology", "statusAnnounced") },
  ];

  return (
    <div className="flex flex-col gap-8">
      <Card className="p-5">
        <h2 className="font-serif text-xl font-bold">{t("anthology", "adminCreateTitle")}</h2>
        <div className="mb-4 mt-2 h-0.5 w-10 bg-gold" aria-hidden />
        <p className="mb-4 rounded-lg border border-gold/30 bg-gold-soft/40 px-3 py-2 text-xs text-ink-soft">
          <strong>{t("anthology", "splitNoteTitle")}:</strong> {t("anthology", "splitNoteBody")}
        </p>
        <form onSubmit={handleCreate} className="grid gap-4 sm:grid-cols-2">
          <div>
            <Label htmlFor="anth-slug">{t("anthology", "adminSlug")}</Label>
            <Input
              id="anth-slug"
              value={slug}
              onChange={(e) => setSlug(e.target.value)}
              placeholder="shorot-golpo-2026"
              required
            />
          </div>
          <div>
            <Label htmlFor="anth-deadline">{t("anthology", "adminDeadline")}</Label>
            <Input
              id="anth-deadline"
              type="datetime-local"
              value={deadline}
              onChange={(e) => setDeadline(e.target.value)}
              required
            />
          </div>
          <div>
            <Label htmlFor="anth-title-bn">{t("anthology", "adminTitleBn")}</Label>
            <Input id="anth-title-bn" value={titleBn} onChange={(e) => setTitleBn(e.target.value)} required />
          </div>
          <div>
            <Label htmlFor="anth-title-en">{t("anthology", "adminTitleEn")}</Label>
            <Input id="anth-title-en" value={titleEn} onChange={(e) => setTitleEn(e.target.value)} required />
          </div>
          <div>
            <Label htmlFor="anth-theme-bn">{t("anthology", "adminThemeBn")}</Label>
            <Textarea id="anth-theme-bn" rows={2} value={themeBn} onChange={(e) => setThemeBn(e.target.value)} />
          </div>
          <div>
            <Label htmlFor="anth-theme-en">{t("anthology", "adminThemeEn")}</Label>
            <Textarea id="anth-theme-en" rows={2} value={themeEn} onChange={(e) => setThemeEn(e.target.value)} />
          </div>
          <div>
            <Label htmlFor="anth-prize-bn">{t("anthology", "adminPrizeBn")}</Label>
            <Input id="anth-prize-bn" value={prizeBn} onChange={(e) => setPrizeBn(e.target.value)} />
          </div>
          <div>
            <Label htmlFor="anth-prize-en">{t("anthology", "adminPrizeEn")}</Label>
            <Input id="anth-prize-en" value={prizeEn} onChange={(e) => setPrizeEn(e.target.value)} />
          </div>
          {createErr && <p className="text-sm text-clay sm:col-span-2" role="alert">{createErr}</p>}
          <div className="sm:col-span-2">
            <Button type="submit" disabled={busyCreate}>
              {t("anthology", "adminCreateBtn")}
            </Button>
          </div>
        </form>
      </Card>

      {actionErr && (
        <p className="rounded-lg bg-clay-soft px-3 py-2 text-sm text-clay-dark" role="alert">
          {actionErr}
        </p>
      )}

      {anthologiesQuery.isLoading ? (
        <Spinner />
      ) : list.length === 0 ? (
        <EmptyState title={t("anthology", "empty")} />
      ) : (
        <div className="grid gap-6 lg:grid-cols-3">
          <div className="flex flex-col gap-3">
            {list.map((a) => {
              const selected = activeAnthology?.id === a.id;
              return (
                <button
                  key={a.id}
                  type="button"
                  onClick={() => setSelectedId(a.id)}
                  className={`rounded-xl border p-4 text-left transition ${
                    selected ? "border-river bg-river-soft/30 shadow-card" : "border-ink/10 bg-white hover:border-gold/50"
                  }`}
                >
                  <p className="font-serif text-base font-bold text-ink">
                    {locale === "bn" ? a.title_bn : a.title_en}
                  </p>
                  <p className="mt-0.5 text-xs text-ink-faint">/{a.slug}</p>
                  <div className="mt-2 flex items-center gap-2">
                    <Badge tone={a.status === "open" ? "river" : a.status === "announced" ? "gold" : "sage"}>
                      {a.status === "open"
                        ? t("anthology", "statusOpen")
                        : a.status === "announced"
                          ? t("anthology", "statusAnnounced")
                          : t("anthology", "statusClosed")}
                    </Badge>
                    <Link
                      to={`/anthologies/${encodeURIComponent(a.slug)}`}
                      onClick={(e) => e.stopPropagation()}
                      className="text-xs font-medium text-river hover:underline"
                    >
                      {t("anthology", "viewAnthology")}
                    </Link>
                  </div>
                </button>
              );
            })}
          </div>

          {activeAnthology && (
            <Card className="p-5 lg:col-span-2">
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-ink/10 pb-4">
                <div className="min-w-0">
                  <h3 className="font-serif text-xl font-bold text-ink">
                    {locale === "bn" ? activeAnthology.title_bn : activeAnthology.title_en}
                  </h3>
                  <p className="text-xs text-ink-faint">
                    {t("anthology", "adminSubmissions")}: {subs.length}
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-xs text-ink-soft">{t("anthology", "adminStatus")}:</span>
                  <Dropdown
                    value={activeAnthology.status}
                    onChange={(v) => handleStatusChange(activeAnthology.id, v as AnthologyStatus)}
                    options={statusOptions}
                    ariaLabel={t("anthology", "adminStatus")}
                  />
                  <Button
                    size="sm"
                    variant="ghost"
                    className="!text-clay hover:!bg-clay-soft"
                    disabled={busyId === activeAnthology.id}
                    onClick={() => setDeleteTargetId(activeAnthology.id)}
                  >
                    {t("anthology", "adminDeleteBtn")}
                  </Button>
                </div>
              </div>

              <div className="mt-4">
                {subsQuery.isLoading ? (
                  <Spinner />
                ) : subs.length === 0 ? (
                  <p className="text-sm text-ink-faint">{t("anthology", "adminNoSubmissions")}</p>
                ) : (
                  <div className="divide-y divide-ink/10">
                    {subs.map((sub) => {
                      const rankValue = Object.hasOwn(rankDrafts, sub.id)
                        ? rankDrafts[sub.id]
                        : String(sub.winner_rank ?? 1);
                      return (
                        <div key={sub.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
                          <div className="min-w-0 flex-1">
                            <div className="flex flex-wrap items-center gap-2">
                              {sub.story ? (
                                <Link
                                  to={storyPath(sub.story)}
                                  className="font-serif text-base font-bold text-river hover:underline"
                                >
                                  {sub.story.title}
                                </Link>
                              ) : (
                                <span className="font-serif text-base font-bold text-ink">{sub.story_id}</span>
                              )}
                              {sub.is_winner && (
                                <Badge tone="gold">
                                  {t("anthology", "winnerRank").replace("{rank}", String(sub.winner_rank ?? 1))}
                                </Badge>
                              )}
                            </div>
                            <p className="text-xs text-ink-faint">
                              {sub.author?.display_name ?? sub.author_id.slice(0, 8)} · {formatDate(sub.created_at, locale)}
                            </p>
                            {sub.note && <p className="mt-1 text-xs text-ink-soft">{sub.note}</p>}
                          </div>
                          <div className="flex shrink-0 items-center gap-2">
                            {!sub.is_winner && (
                              <label className="flex items-center gap-1 text-xs text-ink-soft">
                                <span>{t("anthology", "adminRank")}</span>
                                <Input
                                  type="number"
                                  min={1}
                                  max={99}
                                  value={rankValue}
                                  onChange={(e) =>
                                    setRankDrafts((prev) => ({ ...prev, [sub.id]: e.target.value }))
                                  }
                                  className="!w-16 !py-1 text-xs"
                                />
                              </label>
                            )}
                            <Button
                              size="sm"
                              variant={sub.is_winner ? "secondary" : "gold"}
                              disabled={busyId === sub.id}
                              onClick={() => handleWinnerToggle(sub.id, sub.is_winner)}
                            >
                              {sub.is_winner
                                ? t("anthology", "adminRemoveWinner")
                                : t("anthology", "adminPickWinner")}
                            </Button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </Card>
          )}
        </div>
      )}

      <Modal
        open={!!deleteTargetId}
        onClose={() => setDeleteTargetId(null)}
        title={t("anthology", "adminDeleteConfirmTitle")}
      >
        <p className="text-sm text-ink-soft">{t("anthology", "adminDeleteConfirmBody")}</p>
        <div className="mt-4 flex justify-end gap-2">
          <Button variant="ghost" onClick={() => setDeleteTargetId(null)}>
            {t("common", "cancel")}
          </Button>
          <Button
            variant="danger"
            disabled={!!deleteTargetId && busyId === deleteTargetId}
            onClick={handleDeleteConfirm}
          >
            {t("common", "delete")}
          </Button>
        </div>
      </Modal>
    </div>
  );
}

export function AdminPage() {
  usePageMeta({ robots: "noindex" });
  const { t, locale, dp, isAdmin } = useApp();
  const [tab, setTab] = useState<"queue" | "appeals" | "resolved" | "audit" | "metrics" | "featured" | "shelves" | "anthologies" | "message" | "payments">("queue");

  const reportsQuery = useQuery({ queryKey: ["reports"], queryFn: () => dp.listReports() });
  const metricsQuery = useQuery({
    queryKey: ["admin-metrics"],
    queryFn: () => dp.getAdminMetrics(),
    enabled: tab === "metrics",
  });
  const appealsQuery = useQuery({
    queryKey: ["appeals"],
    queryFn: () => dp.listAppeals(),
    // No tab gate: the Appeals tab badge shows pendingAppeals.length,
    // and a tab-gated query reads 0 until the tab is first clicked.
  });
  const auditQuery = useQuery({
    queryKey: ["audit"],
    queryFn: () => dp.listModerationEvents(),
    enabled: tab === "audit",
  });

  const reports = reportsQuery.data ?? [];
  const queue = reports.filter((r) => r.status === "open" || r.status === "in_review");
  const resolved = reports.filter((r) => r.status === "resolved" || r.status === "dismissed");
  const appeals = appealsQuery.data ?? [];
  const pendingAppeals = appeals.filter((a) => a.status === "pending");

  const tabBtn = (active: boolean) =>
    `rounded-lg px-4 py-2 text-sm font-medium ${active ? "bg-river text-white" : "bg-sage text-ink hover:bg-sage-dark"}`;

  return (
    <RequireModerator>
      <Layout>
        <h1 className="mt-6 font-serif text-3xl font-bold">{t("moderation", "title")}</h1>
        <div className="mt-2 h-0.5 w-10 bg-gold" />

        <div className="mt-4 flex flex-wrap gap-2" role="tablist">
          <button role="tab" aria-selected={tab === "queue"} className={tabBtn(tab === "queue")} onClick={() => setTab("queue")}>
            {t("moderation", "queue")} ({queue.length})
          </button>
          <button role="tab" aria-selected={tab === "appeals"} className={tabBtn(tab === "appeals")} onClick={() => setTab("appeals")}>
            {t("appeals", "title")} ({pendingAppeals.length})
          </button>
          <button role="tab" aria-selected={tab === "resolved"} className={tabBtn(tab === "resolved")} onClick={() => setTab("resolved")}>
            {t("moderation", "resolved")} ({resolved.length})
          </button>
          <button role="tab" aria-selected={tab === "audit"} className={tabBtn(tab === "audit")} onClick={() => setTab("audit")}>
            {t("moderation", "audit")}
          </button>
          <button role="tab" aria-selected={tab === "metrics"} className={tabBtn(tab === "metrics")} onClick={() => setTab("metrics")}>
            {t("moderation", "metrics")}
          </button>
          <button role="tab" aria-selected={tab === "featured"} className={tabBtn(tab === "featured")} onClick={() => setTab("featured")}>
            {t("moderation", "featured")}
          </button>
          <button role="tab" aria-selected={tab === "shelves"} className={tabBtn(tab === "shelves")} onClick={() => setTab("shelves")}>
            {t("moderation", "shelves")}
          </button>
          <button role="tab" aria-selected={tab === "anthologies"} className={tabBtn(tab === "anthologies")} onClick={() => setTab("anthologies")}>
            {t("moderation", "anthologies")}
          </button>
          <button role="tab" aria-selected={tab === "message"} className={tabBtn(tab === "message")} onClick={() => setTab("message")}>
            {t("moderation", "message")}
          </button>
          {isAdmin && (
            <button role="tab" aria-selected={tab === "payments"} className={tabBtn(tab === "payments")} onClick={() => setTab("payments")}>
              {t("moderation", "payments")}
            </button>
          )}
        </div>

        <div className="mt-6">
          {tab === "metrics" ? (
            metricsQuery.isLoading ? (
              <div className="grid grid-cols-2 gap-4 sm:grid-cols-3">
                {[0, 1, 2, 3, 4, 5, 6].map((i) => <MetricCardSkeleton key={i} />)}
              </div>
            ) : metricsQuery.data ? (
              <div className="grid grid-cols-2 gap-4 sm:grid-cols-3">
                {([
                  ["metricsSignups", metricsQuery.data.signups],
                  ["metricsStories", metricsQuery.data.storiesPublished],
                  ["metricsChapters", metricsQuery.data.chaptersPublished],
                  ["metricsViews7d", metricsQuery.data.views7d],
                  ["metricsViews30d", metricsQuery.data.views30d],
                  ["metricsOpenReports", metricsQuery.data.openReports],
                  ["metricsAppealsPending", metricsQuery.data.appealsPending],
                ] as const).map(([key, value]) => (
                  <Card key={key} className="p-5">
                    <p className="font-serif text-3xl font-bold">{value}</p>
                    <p className="mt-1 text-sm text-ink-soft">{t("moderation", key)}</p>
                  </Card>
                ))}
              </div>
            ) : (
              <EmptyState title={t("moderation", "empty")} />
            )
          ) : tab === "appeals" ? (
            appealsQuery.isLoading ? (
              <div className="flex flex-col gap-4">
                {[0, 1, 2].map((i) => <ReportCardSkeleton key={i} />)}
              </div>
            ) : appeals.length ? (
              <div className="flex flex-col gap-4">
                {appeals.map((a) => <AppealCard key={a.id} appeal={a} />)}
              </div>
            ) : (
              <EmptyState title={t("appeals", "empty")} />
            )
          ) : tab === "featured" ? (
            <FeaturedTab />
          ) : tab === "shelves" ? (
            <ShelvesTab />
          ) : tab === "anthologies" ? (
            <AnthologiesTab />
          ) : tab === "message" ? (
            <MessageTab />
          ) : tab === "payments" ? (
            <AdminPaymentsTab />
          ) : tab !== "audit" ? (
            reportsQuery.isLoading ? (
              <div className="flex flex-col gap-4">
                {[0, 1, 2].map((i) => <ReportCardSkeleton key={i} />)}
              </div>
            ) : (tab === "queue" ? queue : resolved).length ? (
              <div className="flex flex-col gap-4">
                {(tab === "queue" ? queue : resolved).map((r) => <ReportCard key={r.id} report={r} />)}
              </div>
            ) : (
              <EmptyState title={t("moderation", "empty")} />
            )
          ) : auditQuery.isLoading ? (
            <AuditListSkeleton />
          ) : auditQuery.data?.length ? (
            <Card className="divide-y divide-ink/10">
              {auditQuery.data.map((e) => (
                <div key={e.id} className="flex flex-wrap items-center gap-2 px-5 py-3 text-sm">
                  <Badge tone="river">{e.action}</Badge>
                  <span className="text-ink-faint">{e.target_type}</span>
                  <TargetLink type={e.target_type as ReportTarget} id={e.target_id} />
                  <span className="ml-auto text-xs text-ink-faint">
                    {t("moderation", "by")} {e.moderator?.display_name ?? e.moderator_id.slice(0, 8)} · {formatDate(e.created_at, locale)}
                  </span>
                </div>
              ))}
            </Card>
          ) : (
            <EmptyState title={t("moderation", "empty")} />
          )}
        </div>
      </Layout>
    </RequireModerator>
  );
}
