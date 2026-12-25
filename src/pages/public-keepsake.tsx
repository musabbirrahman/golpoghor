import { useEffect, useRef, useState } from "react";
import { useNavigate, useParams, Link } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { useApp } from "../lib/app-context";
import { renderKeepsakeCard, keepsakeAttribution, downloadKeepsakePNG } from "../lib/keepsake-card";
import { KeepsakeHeartIcon, useKeepsakeCoverUrl, useKeepsakeLike } from "../components/keepsake-card";
import { ShareBar } from "../components/share-bar";
import { canonicalUrl } from "../lib/share";
import { toBnDigits } from "../lib/utils";
import { Card, Button } from "../components/ui";
import { PublicKeepsakeSkeleton } from "../components/skeleton";
import { ReportDialog } from "../components/report-dialog";
import { Layout } from "../components/layout";
import { usePageMeta, SHELL_TITLE } from "../lib/page-meta";

/**
 * Public Keepsake page (V4-27c). Reads ONLY the restricted projection:
 * if the row stops being served (unpublish / restrict / source hidden),
 * this page renders not-found on next load — nothing leaks about the
 * source, and nothing here touches the base keepsakes table.
 */
export function PublicKeepsakePage() {
  const { slug } = useParams<{ slug: string }>();
  const navigate = useNavigate();
  const { t, dp, session, locale } = useApp();
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [reportOpen, setReportOpen] = useState(false);
  const [trimmed, setTrimmed] = useState(false);
  const [signInPrompt, setSignInPrompt] = useState(false);
  const { toggle: toggleLike, isPending: likePending } = useKeepsakeLike(() =>
    setSignInPrompt(true)
  );

  const { data: k, isLoading } = useQuery({
    queryKey: ["public-keepsake", slug],
    queryFn: () => dp.getPublicKeepsake(slug ?? ""),
    enabled: !!slug,
  });
  const bgStyle = k?.bg_style === "template" ? "template" : "cover";
  const coverUrl = useKeepsakeCoverUrl(bgStyle === "cover" ? k?.source_cover_path : null);

  usePageMeta({
    title: k
      ? `${k.excerpt.length > 60 ? k.excerpt.slice(0, 60).trimEnd() + "…" : k.excerpt} | GolpoNeer`
      : SHELL_TITLE,
    description: k?.excerpt,
    path: `/k/${slug ?? ""}`,
  });

  useEffect(() => {
    if (!k || !canvasRef.current) return;
    let cancelled = false;
    const attr = keepsakeAttribution(
      {
        title: k.source_title,
        author: { display_name: k.source_author_name },
        original_author: k.source_original_author,
        translator_name: k.source_translator_name,
        adapter_name: k.source_adapter_name,
      },
      locale
    );
    renderKeepsakeCard(canvasRef.current, {
      excerpt: k.excerpt,
      title: attr.title,
      author: attr.author,
      template: k.template,
      bgStyle: k.source_cover_path ? bgStyle : "template",
      coverUrl: bgStyle === "cover" ? coverUrl : null,
      locale,
      keeper: k.keeper_name,
      keeperLabel: t("keepsakes", "keptBy"),
    })
      .then((r) => {
        if (!cancelled) setTrimmed(r.trimmed);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [k, locale, coverUrl, bgStyle]);

  if (isLoading) return <Layout><PublicKeepsakeSkeleton /></Layout>;
  if (!k) {
    return (
      <Layout>
      <Card className="p-6 text-center">
        <p className="text-sm text-ink-soft">{t("keepsakes", "notFound")}</p>
        <Link to="/discover" className="mt-3 inline-block text-sm font-medium text-river hover:underline">
          {t("nav", "discover")}
        </Link>
      </Card>
      </Layout>
    );
  }

  const download = () => {
    if (!canvasRef.current) return;
    downloadKeepsakePNG(canvasRef.current, `golponeer-keepsake-${k.slug}.png`);
  };

  // Text alternative for the canvas card (its text is pixels, not DOM text).
  const cardAttr = keepsakeAttribution(
    {
      title: k.source_title,
      author: { display_name: k.source_author_name },
      original_author: k.source_original_author,
      translator_name: k.source_translator_name,
      adapter_name: k.source_adapter_name,
    },
    locale
  );

  return (
    <Layout>
    <div className="mx-auto max-w-xl">
      <h1 className="sr-only">{t("keepsakes", "title")}: {k.source_title}</h1>
      <div className="mb-4">
        {/* Shared links carry no in-app history, so Back always lands on
            the shelf — the keepsakes home — instead of leaving the site. */}
        <Button size="sm" variant="ghost" onClick={() => navigate("/keepsakes")}>
          ← {t("common", "back")}
        </Button>
      </div>
      <Card className="overflow-hidden rounded-2xl p-0">
        <div className="aspect-[4/5] w-full">
          <canvas ref={canvasRef} className="block h-full w-full" role="img" aria-label={`${cardAttr.title} · ${cardAttr.author}`} />
        </div>
      </Card>
      {trimmed && (
        <Card className="mt-4 p-4">
          <p className="text-xs font-semibold uppercase tracking-wide text-ink-faint">
            {t("keepsakes", "fullPassage")}
          </p>
          <p className="mt-1.5 whitespace-pre-line break-words font-serif text-base leading-relaxed text-ink">
            {k.excerpt}
          </p>
        </Card>
      )}
      <div className="mt-4 flex flex-wrap gap-2">
        <Button
          size="sm"
          variant={k.liked_by_me ? "gold" : "outline"}
          disabled={likePending}
          aria-pressed={!!k.liked_by_me}
          aria-label={k.liked_by_me ? t("keepsakes", "unlike") : t("keepsakes", "like")}
          onClick={() => toggleLike(k.id)}
        >
          <KeepsakeHeartIcon filled={!!k.liked_by_me} className="h-4 w-4" />
          <span>
            {(k.like_count ?? 0) > 0
              ? locale === "bn"
                ? toBnDigits(k.like_count ?? 0)
                : String(k.like_count ?? 0)
              : t("keepsakes", "like")}
          </span>
        </Button>
        <Button size="sm" variant="secondary" onClick={download}>
          {t("keepsakes", "download")}
        </Button>
        <Link to={`/stories/${k.source_author_username}/${k.source_slug}`}>
          <Button size="sm" variant="ghost">
            {t("keepsakes", "sourceLabel")}: {k.source_title}
          </Button>
        </Link>
        {session && (
          <Button size="sm" variant="ghost" onClick={() => setReportOpen(true)}>
            {t("keepsakes", "report")}
          </Button>
        )}
      </div>
      <div className="mt-3">
        <ShareBar
          url={canonicalUrl(`/k/${k.slug}`)}
          title={`${k.source_title} · GolpoNeer`}
          text={k.excerpt.slice(0, 120)}
          label={t("share", "storyShareLabel")}
        />
      </div>
      {!session && signInPrompt && (
        <p className="mt-3 rounded-lg bg-sage px-3.5 py-2.5 text-sm text-ink-soft">
          {t("keepsakes", "signInToLike")}{" "}
          <Link
            to={`/login?next=${encodeURIComponent(`/k/${k.slug}`)}`}
            className="font-semibold text-river underline"
          >
            {t("nav", "signIn")}
          </Link>
        </p>
      )}
      {k.echo && (
        <Card className="mt-4 border-l-4 border-l-gold p-4">
          <p className="text-xs font-semibold uppercase tracking-wide text-ink-faint">
            {t("keepsakes", "echoPublicNote")}
          </p>
          <p className="mt-1 whitespace-pre-line break-words text-sm italic text-ink-soft">{k.echo}</p>
        </Card>
      )}
      {reportOpen && (
        <ReportDialog
          open={reportOpen}
          targetType="keepsake"
          targetId={k.id}
          targetLabel={k.source_title}
          onClose={() => setReportOpen(false)}
        />
      )}
    </div>
    </Layout>
  );
}
