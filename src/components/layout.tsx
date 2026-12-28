import { Link, NavLink, useLocation, useNavigate, useNavigationType } from "react-router-dom";
import { useEffect, useRef, useState, type ReactNode, type Ref } from "react";
import { useApp } from "../lib/app-context";
import { NotificationBell } from "./notifications";
import { SearchSuggestions } from "./search-suggestions";
import { SupportGolpoNeerBlock, usePublicPaymentSettings } from "./support-payment";
import { PwaInstallPrompt } from "./pwa-install-prompt";
import { Avatar } from "./ui";

/**
 * New-page navigations start at the top (e.g. tapping a footer link deep at
 * the bottom of a long page on mobile). Back/forward (POP) keeps the
 * browser's own scroll handling. The reader's position restore runs after
 * this and still lands on the saved paragraph.
 */
export function ScrollToTopOnNavigate() {
  const { pathname, search } = useLocation();
  const navigationType = useNavigationType();
  const first = useRef(true);
  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    if (navigationType === "PUSH") window.scrollTo({ top: 0 });
  }, [pathname, search, navigationType]);
  return null;
}

function Brand() {
  const { t } = useApp();
  return (
    <Link to="/" className="flex shrink-0 items-center gap-1.5 sm:gap-2" aria-label="GolpoNeer home">
      <img src="/logo.png" alt="" className="h-8 w-8 shrink-0 rounded-lg object-cover xl:h-9 xl:w-9" />
      <span className="hidden font-serif text-lg font-bold tracking-tight sm:inline xl:text-xl">{t("brand", "brand")}</span>
    </Link>
  );
}

function LocaleToggle() {
  const { locale, setLocale } = useApp();
  return (
    <div className="flex shrink-0 overflow-hidden rounded-lg border border-ink/15 text-xs sm:text-sm" role="group" aria-label="Interface language">
      {(["bn", "en"] as const).map((l) => (
        <button
          key={l}
          onClick={() => setLocale(l)}
          aria-pressed={locale === l}
          className={`px-1.5 py-1.5 font-medium transition-colors sm:px-2 xl:px-2.5 ${
            locale === l ? "bg-river text-white" : "bg-white text-ink-soft hover:bg-sage"
          }`}
        >
          {l === "bn" ? "বাং" : "EN"}
        </button>
      ))}
    </div>
  );
}

function SearchBox({ mobile = false, inputRef, onClose, onSubmitDone }: { mobile?: boolean; inputRef?: Ref<HTMLInputElement>; onClose?: () => void; onSubmitDone?: () => void }) {
  const { t } = useApp();
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const [q, setQ] = useState("");
  const [debouncedQ, setDebouncedQ] = useState("");
  const [show, setShow] = useState(false);
  const formRef = useRef<HTMLFormElement | null>(null);
  // Suggestions wait for a typing pause so every keystroke is not a query.
  useEffect(() => {
    const id = setTimeout(() => setDebouncedQ(q), 250);
    return () => clearTimeout(id);
  }, [q]);
  // A navigation (suggestion tap, submit) hides the dropdown; the header
  // itself never unmounts, so nothing else would.
  useEffect(() => {
    setShow(false);
  }, [pathname]);
  // Tapping anywhere outside the form hides the dropdown (mobile's
  // search-area handler closes the whole search on top of this).
  useEffect(() => {
    if (!show) return;
    const onDown = (e: MouseEvent | TouchEvent) => {
      if (formRef.current && !formRef.current.contains(e.target as Node)) setShow(false);
    };
    document.addEventListener("mousedown", onDown);
    document.addEventListener("touchstart", onDown);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("touchstart", onDown);
    };
  }, [show]);
  return (
    <form
      ref={formRef}
      role="search"
      className={mobile ? "relative min-w-0 flex-1" : "relative ml-auto hidden min-w-[140px] max-w-[260px] flex-1 lg:block"}
      onSubmit={(e) => {
        e.preventDefault();
        setShow(false);
        navigate(q.trim() ? `/search?q=${encodeURIComponent(q.trim())}` : "/discover");
        onSubmitDone?.();
      }}
    >
      <input
        type="search"
        value={q}
        ref={inputRef}
        onFocus={() => setShow(true)}
        onKeyDown={(e) => {
          if (e.key === "Escape") {
            if (show) setShow(false);
            else onClose?.();
          }
          // ArrowDown enters the suggestion list at its first visible row.
          if (e.key === "ArrowDown" && show) {
            const row = formRef.current?.querySelector<HTMLElement>("[data-suggest-row]");
            if (row && row.offsetParent !== null) {
              e.preventDefault();
              row.focus();
            }
          }
        }}
        onChange={(e) => {
          setQ(e.target.value);
          setShow(true);
        }}
        placeholder={t("discover", "searchPlaceholder")}
        aria-label={t("nav", "search")}
        className={`w-full border border-ink/15 bg-white px-4 py-2 text-sm placeholder:text-ink-faint focus:border-river focus:outline-none focus:ring-1 focus:ring-river ${mobile ? "rounded-xl focus-visible:rounded-xl" : "rounded-full focus-visible:rounded-full"}`}
      />
      {show && <SearchSuggestions query={debouncedQ} onPick={() => setShow(false)} />}
    </form>
  );
}

function AccountMenu() {
  const { t, session, profile, isModerator, dp } = useApp();
  const [open, setOpen] = useState(false);
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const wrapRef = useRef<HTMLDivElement>(null);

  // Any navigation dismisses the menu (not just menu-item taps).
  useEffect(() => {
    setOpen(false);
  }, [pathname]);

  // Outside tap + Escape dismiss it. NOTE: the old fixed inset-0
  // backdrop div could not do this job — the header's backdrop-blur
  // makes the header the containing block for fixed descendants, so
  // that backdrop only ever covered the 64px header strip and page
  // taps below it never reached it.
  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent | TouchEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("mousedown", onDown);
    document.addEventListener("touchstart", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("touchstart", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open ]);

  if (!session) {
    return (
      <Link
        to="/login"
        className="shrink-0 whitespace-nowrap rounded-lg bg-river px-2.5 py-2 text-xs font-medium text-white hover:bg-river-dark sm:px-3 sm:text-sm xl:px-4"
      >
        {t("nav", "signIn")}
      </Link>
    );
  }

  return (
    <div className="relative shrink-0" ref={wrapRef}>
      <button
        onClick={() => setOpen((v) => !v)}
        className="flex h-9 w-9 items-center justify-center overflow-hidden rounded-full"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={t("nav", "profile")}
      >
        <Avatar
          name={profile?.display_name ?? "?"}
          src={dp.avatarUrl(profile?.avatar_path ?? null)}
          size="header"
        />
      </button>
      {open && (
        <div className="absolute right-0 z-50 mt-2 w-52 overflow-hidden rounded-xl bg-white py-1 shadow-lift" role="menu">
            {profile?.username ? (
              <Link
                to={`/authors/${encodeURIComponent(profile.username)}`}
                role="menuitem"
                onClick={() => setOpen(false)}
                className="block border-b border-ink/10 px-4 py-2.5 transition-colors hover:bg-sage focus:bg-sage focus:outline-none"
              >
                <p className="truncate text-sm font-semibold text-ink">{profile.display_name}</p>
                <p className="truncate text-xs text-river">@{profile.username}</p>
              </Link>
            ) : (
              <div className="border-b border-ink/10 px-4 py-2">
                <p className="truncate text-sm font-semibold">{profile?.display_name}</p>
                <p className="truncate text-xs text-ink-faint">@{profile?.username}</p>
              </div>
            )}
            {[
              { to: "/inbox", label: t("notifications", "inbox") },
              { to: "/anthologies", label: t("nav", "anthologies") },
              { to: "/leaderboard", label: t("nav", "leaderboard") },
              { to: "/library", label: t("nav", "library") },
              { to: "/library/offline", label: t("offline", "libraryNav") },
              { to: "/write", label: t("nav", "write") },
              { to: "/settings/profile", label: t("nav", "settings") },
              ...(isModerator ? [{ to: "/admin/reports", label: t("nav", "admin") }] : []),
            ].map((l) => (
              <Link
                key={l.to}
                to={l.to}
                role="menuitem"
                onClick={() => setOpen(false)}
                className="block px-4 py-2 text-sm hover:bg-sage"
              >
                {l.label}
              </Link>
            ))}
            <button
              role="menuitem"
              className="block w-full px-4 py-2 text-left text-sm text-clay hover:bg-clay-soft"
              onClick={async () => {
                await dp.signOut();
                setOpen(false);
                navigate("/");
              }}
            >
              {t("nav", "signOut")}
            </button>
          </div>
      )}
    </div>
  );
}

export function Header() {
  const { t, session } = useApp();
  const { pathname } = useLocation();
  // The chapter-reading page is immersive: Layout skips this header
  // entirely on chapter routes and the reader's own floating bar
  // replaces it. (The search-box guard below is now dead on those
  // routes but harmless; story page and everywhere else keep it.)
  const isReader = /^\/stories\/[^/]+\/[^/]+\/[^/]+$/.test(pathname);
  // Mobile search lives in the header row itself: a wide pill that, when
  // tapped, becomes the input and pops wider to the full row (logo, nav
  // and controls fade/collapse away on phones only), then closes back to
  // the pill on submit, Escape, the close button, or any route change.
  // No second row below the header. Desktop search is untouched.
  const [mobileSearchOpen, setMobileSearchOpen] = useState(false);
  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const searchAreaRef = useRef<HTMLDivElement | null>(null);
  // How far Chrome's own bar is currently overlapping the top of the page
  // (0 when it isn't). Only read while the mobile search is open, so the
  // normal header never moves.
  const [chromeBarOffset, setChromeBarOffset] = useState(0);
  // Closing the search must also drop focus: on a real phone keyboard the
  // keyboard otherwise lingers after the input is gone, and opening the
  // search must never scroll the page — the input lives in the sticky
  // header, already at the top of the viewport, so a scroll jump only
  // fights Chrome's own address bar (twin search bars, typing blind).
  const closeMobileSearch = () => {
    searchInputRef.current?.blur();
    setMobileSearchOpen(false);
  };
  useEffect(() => {
    setMobileSearchOpen(false);
  }, [pathname]);
  useEffect(() => {
    if (mobileSearchOpen) searchInputRef.current?.focus({ preventScroll: true });
  }, [mobileSearchOpen]);
  // While the mobile search is open, track Chrome's bar: on Android
  // Chrome it can slide back over the top of the page (for example on a
  // small upward scroll), covering the site's input. visualViewport's
  // offsetTop is exactly that overlap, so the header slides down by the
  // same amount only in that moment; when the bar hides, the offset
  // returns to 0 and the header is back where it always was.
  useEffect(() => {
    if (!mobileSearchOpen) return;
    const vv = window.visualViewport;
    if (!vv) return;
    const update = () => {
      const next = Math.round(vv.offsetTop || 0);
      setChromeBarOffset((prev) => (prev === next ? prev : next));
    };
    update();
    vv.addEventListener("resize", update);
    vv.addEventListener("scroll", update);
    return () => {
      vv.removeEventListener("resize", update);
      vv.removeEventListener("scroll", update);
    };
  }, [mobileSearchOpen]);
  // Tapping anywhere outside the expanded search cancels it (the old
  // below-header row stayed open forever on an outside tap — that bug
  // is what this closes).
  useEffect(() => {
    if (!mobileSearchOpen) return;
    const onDown = (e: MouseEvent | TouchEvent) => {
      if (searchAreaRef.current && !searchAreaRef.current.contains(e.target as Node)) {
        closeMobileSearch();
      }
    };
    document.addEventListener("mousedown", onDown);
    document.addEventListener("touchstart", onDown);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("touchstart", onDown);
    };
  }, [mobileSearchOpen]);
  const linkCls = ({ isActive }: { isActive: boolean }) =>
    `rounded-lg px-1.5 py-1.5 text-[12px] font-medium transition-colors lg:px-2 lg:py-2 lg:text-sm xl:px-3 ${
      isActive ? "bg-sage text-ink" : "text-ink-soft hover:bg-sage/60 hover:text-ink"
    }`;
  return (
    <header className="sticky top-0 z-40 border-b border-ink/10 bg-paper/95 backdrop-blur" style={mobileSearchOpen && chromeBarOffset > 0 ? { top: chromeBarOffset } : undefined}>
      <div className="mx-auto flex h-16 max-w-6xl items-center gap-1.5 px-3 sm:gap-2 sm:px-4 xl:gap-3">
        <div className={`shrink-0 whitespace-nowrap transition-all duration-300 ease-out ${mobileSearchOpen ? "max-lg:max-w-0 max-lg:overflow-hidden max-lg:opacity-0" : "max-lg:opacity-100"}`}>
          <Brand />
        </div>
        <nav className={`hidden shrink-0 items-center gap-0.5 whitespace-nowrap transition-all duration-300 ease-out md:flex xl:ml-2 xl:gap-1 ${mobileSearchOpen ? "max-lg:max-w-0 max-lg:overflow-hidden max-lg:opacity-0" : "max-lg:opacity-100"}`} aria-label="Primary">
          <NavLink to="/" className={linkCls} end>{t("nav", "home")}</NavLink>
          <NavLink to="/discover" className={linkCls}>{t("nav", "discover")}</NavLink>
          <NavLink to="/guides" className={linkCls}>{t("nav", "guides")}</NavLink>
          <NavLink to="/keepsakes" className={linkCls}>{t("nav", "keepsakes")}</NavLink>
          {session && <NavLink to="/library" className={linkCls}>{t("nav", "library")}</NavLink>}
          {session && <NavLink to="/write" className={linkCls}>{t("nav", "write")}</NavLink>}
        </nav>
        {!isReader && (
          <div ref={searchAreaRef} className={`flex min-w-0 flex-1 items-center gap-2 md:ml-auto md:flex-none lg:hidden ${mobileSearchOpen ? "max-lg:absolute max-lg:inset-x-3 max-lg:top-3.5 max-lg:z-10" : ""}`}>
            {mobileSearchOpen ? (
              <>
                <div className="min-w-0 flex-1 origin-right animate-[header-search-pop_0.3s_ease-out]">
                  <SearchBox mobile inputRef={searchInputRef} onClose={closeMobileSearch} onSubmitDone={closeMobileSearch} />
                </div>
                <button
                  type="button"
                  onClick={closeMobileSearch}
                  aria-label={t("common", "close")}
                  className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-ink-soft hover:bg-sage/60 hover:text-ink"
                >
                  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden>
                    <line x1="6" y1="6" x2="18" y2="18" />
                    <line x1="18" y1="6" x2="6" y2="18" />
                  </svg>
                </button>
              </>
            ) : (
              <button
                type="button"
                onClick={() => setMobileSearchOpen(true)}
                aria-expanded={false}
                aria-label={t("nav", "search")}
                className="flex h-9 min-w-0 flex-1 items-center gap-1 rounded-full border border-ink/15 bg-white px-2.5 text-[13px] text-ink-faint hover:text-ink sm:gap-1.5 sm:px-3 sm:text-sm md:w-9 md:flex-none md:justify-center md:px-0"
              >
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden className="h-4 w-4 shrink-0 sm:h-[18px] sm:w-[18px]">
                  <circle cx="11" cy="11" r="7" />
                  <line x1="21" y1="21" x2="16.5" y2="16.5" />
                </svg>
                <span className="truncate md:hidden">{t("nav", "search")}</span>
              </button>
            )}
          </div>
        )}
        {!isReader && <SearchBox />}
        <div className={`flex shrink-0 items-center gap-1.5 transition-opacity duration-300 ease-out sm:gap-2 xl:gap-3 ${isReader ? "ml-auto" : ""} ${mobileSearchOpen ? "max-lg:pointer-events-none max-lg:opacity-0" : "max-lg:opacity-100"}`}>
          <LocaleToggle />
          <NotificationBell />
          <AccountMenu />
        </div>
      </div>
    </header>
  );
}

export function BottomNav() {
  const { t, session } = useApp();
  const guidesIcon = (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d="M2 3h6a4 4 0 0 1 4 4v14a3 3 0 0 0-3-3H2z" />
      <path d="M22 3h-6a4 4 0 0 0-4 4v14a3 3 0 0 1 3-3h7z" />
    </svg>
  );
  const items = [
    { to: "/", label: t("nav", "home"), icon: "⌂" },
    { to: "/discover", label: t("nav", "discover"), icon: "❦" },
    { to: "/guides", label: t("nav", "guides"), icon: guidesIcon },
    { to: "/keepsakes", label: t("nav", "keepsakes"), icon: "✦" },
    ...(session
      ? [
          { to: "/library", label: t("nav", "library"), icon: "▤" },
          { to: "/write", label: t("nav", "write"), icon: "✎" },
        ]
      : []),
  ];
  const compact = items.length > 4;
  return (
    <nav
      className="fixed inset-x-0 bottom-0 z-40 border-t border-ink/10 bg-paper/95 backdrop-blur md:hidden"
      aria-label="Mobile"
    >
      <div className="flex items-stretch justify-around px-1">
        {items.map((it) => (
          <NavLink
            key={it.to}
            to={it.to}
            end={it.to === "/"}
            className={({ isActive }) =>
              `flex grow shrink-0 basis-auto flex-col items-center justify-center gap-0.5 whitespace-nowrap px-1 py-2 font-medium leading-tight ${
                compact ? "text-[10px] min-[390px]:text-[11px]" : "text-[11px]"
              } ${isActive ? "text-river" : "text-ink-faint"}`
            }
          >
            <span className="flex h-[18px] items-center justify-center text-lg leading-none" aria-hidden>{it.icon}</span>
            <span>{it.label}</span>
          </NavLink>
        ))}
      </div>
    </nav>
  );
}

export function DemoBanner() {
  const { t, isDemoMode } = useApp();
  if (!isDemoMode) return null;
  return (
    <div className="bg-gold-soft px-4 py-1.5 text-center text-xs font-medium text-ink">
      {t("common", "demoMode")}
    </div>
  );
}

export function Footer() {
  const { t } = useApp();
  const { pathname } = useLocation();
  const paymentSettingsQuery = usePublicPaymentSettings();
  const paymentsEnabled = Boolean(
    paymentSettingsQuery.data?.payments_enabled && paymentSettingsQuery.data?.bkash_number,
  );
  // The old 112px mobile bottom padding only existed to clear the
  // fixed bottom nav. Reader routes hide the nav, so they get the
  // desktop 40px; other pages keep 80px — still clears the 53px nav
  // with room, without the dead space.
  const isReader = /^\/stories\/[^/]+\/[^/]+\/[^/]+$/.test(pathname);
  const colTitle = "font-serif text-base font-bold text-ink";
  const linkCls =
    "rounded text-sm text-ink-soft underline-offset-4 hover:text-river-dark hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-river";
  const col = (title: string, links: { to: string; label: string }[]) => (
    <nav aria-label={title}>
      <h2 className={colTitle}>{title}</h2>
      <ul className="mt-3 flex flex-col gap-2">
        {links.map((l) => (
          <li key={l.to + l.label}>
            <Link to={l.to} className={linkCls}>{l.label}</Link>
          </li>
        ))}
      </ul>
    </nav>
  );
  return (
    <footer className="mt-10 border-t border-ink/10 bg-paper-dark/40 md:mt-16">
      <div className={`mx-auto max-w-6xl px-4 pt-10 md:py-10 ${isReader ? "pb-10" : "pb-20"}`}>
        <PwaInstallPrompt />
        <div className="grid grid-cols-2 gap-8 lg:grid-cols-[1.5fr_1fr_1fr_1.3fr] lg:gap-10">
          <div className="col-span-2 lg:col-span-1">
            <p className="flex items-center gap-2">
              <img src="/logo.png" alt="" className="h-9 w-9 rounded-lg object-cover" aria-hidden />
              <span className="font-serif text-xl font-bold tracking-tight">{t("brand", "brand")}</span>
            </p>
            <p className="mt-3 max-w-xs text-sm leading-relaxed text-ink-faint">{t("brand", "tagline")}</p>
            <SupportGolpoNeerBlock variant="footer" className="mt-3" />
          </div>

          {col(t("footer", "explore"), [
            { to: "/", label: t("nav", "home") },
            { to: "/discover", label: t("nav", "discover") },
            { to: "/search", label: t("nav", "search") },
            { to: "/keepsakes", label: t("footer", "keepsakesShelf") },
            { to: "/anthologies", label: t("nav", "anthologies") },
            { to: "/leaderboard", label: t("nav", "leaderboard") },
            { to: "/guides", label: t("nav", "guides") },
            { to: "/books", label: t("footer", "bookGuides") },
            { to: "/characters", label: t("footer", "characters") },
          ])}

          {col(t("footer", "readWrite"), [
            { to: "/library", label: t("nav", "library") },
            { to: "/library/offline", label: t("offline", "libraryNav") },
            { to: "/write", label: t("nav", "write") },
            { to: "/inbox", label: t("notifications", "inbox") },
          ])}

          <div className="col-span-2 lg:col-span-1">
            <h2 className={colTitle}>{t("footer", "classics")}</h2>
            <ul className="mt-3 flex flex-col gap-2">
              <li>
                <Link to={`/search?q=${encodeURIComponent("ক্লাসিক")}`} className={linkCls}>
                  {t("footer", "classicsBn")}
                </Link>
              </li>
              <li>
                <Link to="/search?q=Classic" className={linkCls}>
                  {t("footer", "classicsEn")}
                </Link>
              </li>
            </ul>
            <p className="mt-3 max-w-xs text-xs leading-relaxed text-ink-faint">{t("footer", "classicsNote")}</p>
          </div>
        </div>

        <div className="mt-10 flex flex-wrap items-center justify-between gap-2 border-t border-ink/10 pt-4 text-xs text-ink-faint">
          <p>{t("footer", "rights")}</p>
          <nav className="flex flex-wrap gap-x-4 gap-y-1" aria-label="Legal">
            <Link to="/about" className={linkCls}>{t("footer", "about")}</Link>
            <Link to="/guidelines" className={linkCls}>{t("footer", "guidelines")}</Link>
            <Link to="/terms" className={linkCls}>{t("footer", "terms")}</Link>
            <Link to="/privacy" className={linkCls}>{t("footer", "privacy")}</Link>
            <Link to="/licence" className={linkCls}>{t("footer", "licence")}</Link>
            <Link to="/keepsakes-policy" className={linkCls}>{t("footer", "keepsakesPolicy")}</Link>
            <Link to="/contact" className={linkCls}>{t("footer", "contact")}</Link>
            {paymentsEnabled && (
              <Link to="/support" className={linkCls}>{t("footer", "support")}</Link>
            )}
            <a href="https://www.facebook.com/golponeerofficial" target="_blank" rel="noreferrer" className={linkCls}>Facebook</a>
          </nav>
        </div>
      </div>
    </footer>
  );
}

export function Layout({ children }: { children: ReactNode }) {
  const { t } = useApp();
  const { pathname } = useLocation();
  // Reading pages get no site header and no bottom nav at all — the
  // reader's own floating bar replaces them (same chapter-route
  // test as Header); the main's bottom padding also drops to the
  // footer-only value since nothing floats above it anymore.
  const isReader = /^\/stories\/[^/]+\/[^/]+\/[^/]+$/.test(pathname);
  return (
    <div className="flex min-h-screen flex-col">
      <a href="#main-content" className="sr-only focus:not-sr-only focus:absolute focus:left-4 focus:top-4 focus:z-[60] focus:rounded-lg focus:bg-river focus:px-4 focus:py-2 focus:text-sm focus:font-medium focus:text-white">{t("common", "skipToContent")}</a>
      <DemoBanner />
      {!isReader && <Header />}
      <main id="main-content" tabIndex={-1} className={`mx-auto w-full max-w-6xl flex-1 px-4 ${isReader ? "pb-12" : "pb-24 md:pb-12"}`}>{children}</main>
      <Footer />
      {!isReader && <BottomNav />}
    </div>
  );
}

export function NarrowLayout({ children }: { children: ReactNode }) {
  const { t } = useApp();
  return (
    <div className="flex min-h-screen flex-col">
      <a href="#main-content" className="sr-only focus:not-sr-only focus:absolute focus:left-4 focus:top-4 focus:z-[60] focus:rounded-lg focus:bg-river focus:px-4 focus:py-2 focus:text-sm focus:font-medium focus:text-white">{t("common", "skipToContent")}</a>
      <DemoBanner />
      <Header />
      <main id="main-content" tabIndex={-1} className="mx-auto w-full max-w-2xl flex-1 px-4 pb-24 pt-8 md:pb-12">{children}</main>
      <Footer />
      <BottomNav />
    </div>
  );
}
