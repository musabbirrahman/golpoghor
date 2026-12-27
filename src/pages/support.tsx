import { Link } from "react-router-dom";
import { useApp } from "../lib/app-context";
import { Layout } from "../components/layout";
import { usePageMeta } from "../lib/page-meta";
import { Card, EmptyState, Spinner } from "../components/ui";
import { SupportGolpoNeerBlock, usePublicPaymentSettings } from "../components/support-payment";
import { SUPPORT_CONTACT_EMAIL } from "../lib/payments";

export function SupportPage() {
  const { t, locale } = useApp();
  const settingsQuery = usePublicPaymentSettings();
  const settings = settingsQuery.data;

  usePageMeta({
    title: `${t("payments", "supportPageTitle")} | GolpoNeer`,
    description: t("payments", "supportNote"),
    path: "/support",
  });

  const enabled = Boolean(settings?.configured && settings?.payments_enabled && settings?.bkash_number);

  return (
    <Layout>
      <div className="mx-auto mt-6 max-w-3xl">
        <h1 className="font-serif text-3xl font-bold text-ink">
          {t("payments", "supportPageTitle")}
        </h1>
        <div className="mt-2 h-0.5 w-10 bg-gold" aria-hidden />

        {settingsQuery.isLoading ? (
          <div className="mt-6">
            <Spinner />
          </div>
        ) : !enabled ? (
          <div className="mt-6">
            <EmptyState
              title={t("payments", "notSetUpTitle")}
              hint={t("payments", "notSetUpBody")}
            />
          </div>
        ) : (
          <div className="mt-6 space-y-6">
            <SupportGolpoNeerBlock />

            <Card className="p-6">
              <h2 className="font-serif text-xl font-bold text-ink">
                {t("payments", "supportPageTipHeading")}
              </h2>
              <p className="mt-2 text-sm leading-relaxed text-ink-soft">
                {t("payments", "tipNote")} {t("payments", "supportPageTipDetail")}
              </p>
            </Card>

            <Card className="p-6">
              <h2 className="font-serif text-xl font-bold text-ink">
                {t("payments", "supportPageDisclaimersTitle")}
              </h2>
              <ul className="mt-3 list-disc space-y-2 pl-5 text-sm leading-relaxed text-ink-soft">
                <li>{t("payments", "disclaimerFree")}</li>
                <li>{t("payments", "disclaimerManual")}</li>
                <li>{t("payments", "disclaimerSplit")}</li>
                <li>
                  {t("payments", "disclaimerRefund")
                    .split(SUPPORT_CONTACT_EMAIL)
                    .map((part, idx, arr) => (
                      <span key={idx}>
                        {part}
                        {idx < arr.length - 1 && (
                          <a
                            href={`mailto:${SUPPORT_CONTACT_EMAIL}`}
                            className="font-medium text-river hover:underline"
                          >
                            {SUPPORT_CONTACT_EMAIL}
                          </a>
                        )}
                      </span>
                    ))}
                </li>
                <li>{t("payments", "disclaimerNotCharity")}</li>
                <li>{t("payments", "disclaimerNoGoods")}</li>
              </ul>
            </Card>
          </div>
        )}

        <p className="mt-6 text-sm text-ink-faint">
          <Link to="/about" className="text-river hover:underline">
            {t("footer", "about")}
          </Link>
          {" · "}
          <Link to="/contact" className="text-river hover:underline">
            {t("footer", "contact")}
          </Link>
          {" · "}
          {locale === "bn" ? "গল্পনীড় চিরদিন বিনামূল্যে।" : "GolpoNeer stays free forever."}
        </p>
      </div>
    </Layout>
  );
}
