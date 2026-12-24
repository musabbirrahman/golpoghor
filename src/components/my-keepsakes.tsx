import { useEffect, useState, type KeyboardEvent } from "react";
import { Link } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useApp } from "../lib/app-context";
import { AppError } from "../lib/utils";
import type { Keepsake, KeepsakeBgStyle } from "../lib/types";
import { downloadKeepsakePNG, keepsakeAttribution, keepsakeTemplateLabelKey, renderKeepsakeCard } from "../lib/keepsake-card";
import { KeepsakeCard } from "./keepsake-card";
import { ButtonLink, EmptyState } from "./ui";
import { KeepsakeCardSkeleton } from "./skeleton";
import { KeepsakeViewer } from "./keepsake-viewer";

/**
 * My Keepsakes, shared by the Library page (3-card strip) and /library/keepsakes
 * (full even 4:5 grid). Uses the unified fixed 4:5 KeepsakeCard everywhere.
 */
export function MyKeepsakesSection({ limit }: { limit?: number }) {
  const { t, dp, session, locale } = useApp();
  const queryClient = useQueryClient();
  const [keepsakeBusy, setKeepsakeBusy] = useState(false);
  const [keepsakeError, setKeepsakeError] = useState<{ id: string; message: string } | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);

  const keepsakesQuery = useQuery({
    queryKey: ["keepsakes", "mine"],
    queryFn: () => dp.listMyKeepsakes(),
    enabled: !!session,
  });

  const data = keepsakesQuery.data ?? [];
  const selected = data.find((k) => k.id === selectedId) ?? null;
  useEffect(() => {
    if (selectedId && keepsakesQuery.data && !selected) setSelectedId(null);
  }, [selectedId, keepsakesQuery.data, selected]);

  /** Re-render a saved keepsake's 4:5 card offscreen (with cover) and download PNG. */
  const redownload = async (k: Keepsake, withEcho = false) => {
    const canvas = document.createElement("canvas");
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
    const bgStyle: KeepsakeBgStyle = k.bg_style === "template" ? "template" : "cover";
    const coverUrl =
      bgStyle === "cover" && k.source_cover_path
        ? dp.coverThumbSmallPublicUrl(k.source_cover_path) ??
          (await dp.coverUrl(k.source_cover_path).catch(() => null))
        : null;
    await renderKeepsakeCard(canvas, {
      excerpt: k.excerpt,
      title: attr.title,
      author: attr.author,
      template: k.template,
      bgStyle: k.source_cover_path ? bgStyle : "template",
      coverUrl,
      locale,
      echo: withEcho ? k.echo : undefined,
    });
    downloadKeepsakePNG(canvas, `golponeer-keepsake-${k.id.slice(0, 8)}.png`);
  };

  const publishKeepsake = async (k: Keepsake) => {
    setKeepsakeBusy(true);
    setKeepsakeError(null);
    try {
      await dp.publishKeepsake(k.id);
      queryClient.invalidateQueries({ queryKey: ["keepsakes"] });
      queryClient.invalidateQueries({ queryKey: ["public-keepsakes"] });
      queryClient.invalidateQueries({ queryKey: ["public-keepsake"] });
      queryClient.invalidateQueries({ queryKey: ["story-keepsakes"] });
    } catch (e) {
      setKeepsakeError({ id: k.id, message: e instanceof AppError ? t("errors", e.code) : t("errors", "generic") });
    } finally {
      setKeepsakeBusy(false);
    }
  };

  const unpublishKeepsake = async (k: Keepsake) => {
    setKeepsakeBusy(true);
    setKeepsakeError(null);
    try {
      await dp.unpublishKeepsake(k.id);
      queryClient.invalidateQueries({ queryKey: ["keepsakes"] });
      queryClient.invalidateQueries({ queryKey: ["public-keepsakes"] });
      queryClient.invalidateQueries({ queryKey: ["public-keepsake"] });
      queryClient.invalidateQueries({ queryKey: ["story-keepsakes"] });
    } catch (e) {
      setKeepsakeError({ id: k.id, message: e instanceof AppError ? t("errors", e.code) : t("errors", "generic") });
    } finally {
      setKeepsakeBusy(false);
    }
  };

  const deleteKeepsake = async (k: Keepsake) => {
    setKeepsakeBusy(true);
    setKeepsakeError(null);
    try {
      await dp.deleteKeepsake(k.id);
      queryClient.invalidateQueries({ queryKey: ["keepsakes"] });
      queryClient.invalidateQueries({ queryKey: ["public-keepsakes"] });
      queryClient.invalidateQueries({ queryKey: ["public-keepsake"] });
      queryClient.invalidateQueries({ queryKey: ["story-keepsakes"] });
    } catch (e) {
      setKeepsakeError({ id: k.id, message: e instanceof AppError ? t("errors", e.code) : t("errors", "generic") });
    } finally {
      setKeepsakeBusy(false);
    }
  };

  const saveEcho = async (k: Keepsake, draft: string) => {
    setKeepsakeBusy(true);
    setKeepsakeError(null);
    try {
      const echo = draft.trim() ? draft.trim() : null;
      await dp.updateKeepsake(k.id, echo ? { echo } : { echo: null, echo_public: false });
      queryClient.invalidateQueries({ queryKey: ["keepsakes"] });
      queryClient.invalidateQueries({ queryKey: ["public-keepsakes"] });
      queryClient.invalidateQueries({ queryKey: ["public-keepsake"] });
      queryClient.invalidateQueries({ queryKey: ["story-keepsakes"] });
    } catch (e) {
      setKeepsakeError({ id: k.id, message: e instanceof AppError ? t("errors", e.code) : t("errors", "generic") });
      throw e;
    } finally {
      setKeepsakeBusy(false);
    }
  };

  const toggleEchoPublic = async (k: Keepsake, value: boolean) => {
    setKeepsakeBusy(true);
    setKeepsakeError(null);
    try {
      await dp.updateKeepsake(k.id, { echo_public: value });
      queryClient.invalidateQueries({ queryKey: ["keepsakes"] });
      queryClient.invalidateQueries({ queryKey: ["public-keepsakes"] });
      queryClient.invalidateQueries({ queryKey: ["public-keepsake"] });
      queryClient.invalidateQueries({ queryKey: ["story-keepsakes"] });
    } catch (e) {
      setKeepsakeError({ id: k.id, message: e instanceof AppError ? t("errors", e.code) : t("errors", "generic") });
    } finally {
      setKeepsakeBusy(false);
    }
  };

  const changeBgStyle = async (k: Keepsake, next: KeepsakeBgStyle) => {
    setKeepsakeBusy(true);
    setKeepsakeError(null);
    try {
      await dp.updateKeepsake(k.id, { bg_style: next });
      queryClient.invalidateQueries({ queryKey: ["keepsakes"] });
      queryClient.invalidateQueries({ queryKey: ["public-keepsakes"] });
      queryClient.invalidateQueries({ queryKey: ["public-keepsake"] });
      queryClient.invalidateQueries({ queryKey: ["story-keepsakes"] });
    } catch (e) {
      setKeepsakeError({ id: k.id, message: e instanceof AppError ? t("errors", e.code) : t("errors", "generic") });
    } finally {
      setKeepsakeBusy(false);
    }
  };

  const templateLabel = (k: Keepsake) =>
    t("keepsakes", keepsakeTemplateLabelKey(k.template));
  const visibilityLabel = (k: Keepsake) =>
    k.visibility === "public" ? t("keepsakes", "publicBadge") : t("keepsakes", "privateBadge");

  const renderCard = (k: Keepsake) => {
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
        excerpt={k.excerpt}
        template={k.template}
        bgStyle={k.bg_style ?? "cover"}
        title={attr.title}
        author={attr.author}
        echo={k.echo}
        coverPath={k.source_cover_path}
        metaLine={`${visibilityLabel(k)} · ${templateLabel(k)}`}
        locale={locale}
        dataTestId="keepsake-card"
        onClick={() => setSelectedId(k.id)}
        onKeyDown={(e: KeyboardEvent) => {
          if (e.key === "Enter" || e.key === " ") {
            e.preventDefault();
            setSelectedId(k.id);
          }
        }}
      />
    );
  };

  return (
    <section className={limit ? "mt-10" : "mx-auto mt-10 max-w-5xl"}>
      <h2 className="font-serif text-xl font-bold">{t("keepsakes", "myKeepsakes")}</h2>
      <div className="mb-4 mt-2 h-0.5 w-10 bg-gold" />
      {keepsakesQuery.isLoading ? (
        limit ? (
          <div className="shelf-scroll flex gap-4 overflow-x-auto pb-2 sm:grid sm:grid-cols-3 sm:overflow-visible">
            {[0, 1, 2].map((i) => (
              <div key={i} className="w-[220px] shrink-0 sm:w-auto">
                <KeepsakeCardSkeleton />
              </div>
            ))}
          </div>
        ) : (
          <div className="mt-6 grid grid-cols-1 gap-5 min-[480px]:grid-cols-2 lg:grid-cols-3">
            {[0, 1, 2].map((i) => (
              <KeepsakeCardSkeleton key={i} />
            ))}
          </div>
        )
      ) : data.length ? (
        limit ? (
          <>
            <div className="shelf-scroll flex gap-4 overflow-x-auto pb-2 sm:grid sm:grid-cols-3 sm:overflow-visible">
              {data.slice(0, limit).map((k) => (
                <div key={k.id} className="w-[220px] shrink-0 sm:w-auto">
                  {renderCard(k)}
                </div>
              ))}
            </div>
            {data.length > limit && (
              <div className="mt-4 text-center">
                <ButtonLink to="/library/keepsakes" variant="secondary" size="sm">
                  {t("keepsakes", "showAll")}
                </ButtonLink>
              </div>
            )}
          </>
        ) : (
          <div className="mt-6 grid grid-cols-1 gap-5 min-[480px]:grid-cols-2 lg:grid-cols-3">
            {data.map((k) => (
              <div key={k.id} className="flex min-w-0 flex-col">
                {renderCard(k)}
                {k.slug && (
                  <Link
                    to={`/k/${k.slug}`}
                    className="mt-2 self-start text-xs font-medium text-river hover:underline"
                  >
                    {t("keepsakes", "viewPublicPage")} →
                  </Link>
                )}
              </div>
            ))}
          </div>
        )
      ) : (
        <EmptyState
          title={t("keepsakes", "empty")}
          action={
            <ButtonLink to="/discover" variant="secondary">
              {t("discover", "title")}
            </ButtonLink>
          }
        />
      )}
      {selected && (
        <KeepsakeViewer
          key={selected.id}
          keepsake={selected}
          busy={keepsakeBusy}
          error={keepsakeError?.id === selected.id ? keepsakeError.message : null}
          onClose={() => setSelectedId(null)}
          onDownload={redownload}
          onPublish={publishKeepsake}
          onUnpublish={unpublishKeepsake}
          onDelete={deleteKeepsake}
          onSaveEcho={saveEcho}
          onToggleEchoPublic={toggleEchoPublic}
          onChangeBgStyle={changeBgStyle}
        />
      )}
    </section>
  );
}
