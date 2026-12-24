import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { useApp } from "../lib/app-context";
import { usePageMeta } from "../lib/page-meta";
import { keepsakeAttribution } from "../lib/keepsake-card";
import { KeepsakeCard, useKeepsakeLike } from "../components/keepsake-card";
import { Button, EmptyState } from "../components/ui";
import { KeepsakeCardSkeleton } from "../components/skeleton";
import { Layout } from "../components/layout";
import { StandaloneKeepsake } from "../components/standalone-keepsake";

/**
 * Public Keepsakes shelf: even grid of fixed 4:5 portrait keepsake cards
 * (not masonry). Reads ONLY the restricted projection.
 */
export function KeepsakesShelfPage() {
  usePageMeta({
    title: "Keepsakes shelf | GolpoNeer",
    description:
      "Quote cards kept by GolpoNeer readers — passages from Bangla and English stories, made to keep and share.",
    path: "/keepsakes",
  });
  const { t, dp, locale, session } = useApp();
  const navigate = useNavigate();
  const [makerOpen, setMakerOpen] = useState(false);
  const [signInPrompt, setSignInPrompt] = useState(false);
  const { toggle: toggleLike } = useKeepsakeLike(() => setSignInPrompt(true));
  const { data, isLoading } = useQuery({
    queryKey: ["public-keepsakes"],
    queryFn: () => dp.listPublicKeepsakes(),
  });

  const rows = [...(data ?? [])].sort((a, b) =>
    (b.published_at ?? "").localeCompare(a.published_at ?? "")
  );

  return (
    <Layout>
      <div className="mx-auto max-w-5xl">
        <h1 className="font-serif text-3xl font-bold sm:text-4xl">
          {t("keepsakes", "shelfTitle")}
        </h1>
        <div className="mt-2 h-0.5 w-10 bg-gold" />
        <p className="mt-2 text-sm text-ink-soft">{t("keepsakes", "shelfSubtitle")}</p>
        <div className="mt-4">
          <Button variant="secondary" onClick={() => setMakerOpen(true)}>
            {t("keepsakes", "makeOwn")}
          </Button>
        </div>
        {!session && signInPrompt && (
          <p className="mt-4 rounded-lg bg-sage px-3.5 py-2.5 text-sm text-ink-soft">
            {t("keepsakes", "signInToLike")}{" "}
            <Link to="/login?next=/keepsakes" className="font-semibold text-river underline">
              {t("nav", "signIn")}
            </Link>
          </p>
        )}
        {isLoading ? (
          <div className="mt-6 grid grid-cols-1 gap-5 min-[480px]:grid-cols-2 lg:grid-cols-3">
            {[0, 1, 2, 3, 4, 5].map((i) => (
              <KeepsakeCardSkeleton key={i} />
            ))}
          </div>
        ) : rows.length === 0 ? (
          <div className="mt-6">
            <EmptyState title={t("keepsakes", "shelfEmpty")} />
          </div>
        ) : (
          <div className="mt-6 grid grid-cols-1 gap-5 min-[480px]:grid-cols-2 lg:grid-cols-3">
            {rows.map((k) => {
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
              return (
                <KeepsakeCard
                  key={k.id}
                  excerpt={k.excerpt}
                  template={k.template}
                  bgStyle={k.bg_style ?? "cover"}
                  title={attr.title}
                  author={attr.author}
                  echo={k.echo}
                  coverPath={k.source_cover_path}
                  keeperName={k.keeper_name}
                  keeperLabel={t("keepsakes", "keptBy")}
                  likeCount={k.like_count}
                  likedByMe={k.liked_by_me}
                  likeLabel={k.liked_by_me ? t("keepsakes", "unlike") : t("keepsakes", "like")}
                  onToggleLike={() => toggleLike(k.id)}
                  locale={locale}
                  onClick={() => navigate(`/k/${k.slug}`)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" || e.key === " ") {
                      e.preventDefault();
                      navigate(`/k/${k.slug}`);
                    }
                  }}
                />
              );
            })}
          </div>
        )}
      </div>
      <StandaloneKeepsake open={makerOpen} onClose={() => setMakerOpen(false)} />
    </Layout>
  );
}
