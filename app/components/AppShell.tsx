"use client";
import { useAppMode } from "@/lib/appMode";

import { SeatGuard } from "./SeatGuard";
import Link from "next/link";
import { useEffect, useState } from "react";
import { UserButton } from "@clerk/nextjs";
import { NotificationBell } from "./NotificationBell";
import { CreditsNavLink } from "./CreditsNavLink";
import { LanguageDialog } from "./LanguageDialog";
import { NotificationSettingsDialog } from "./NotificationSettingsDialog";
import { McpConnectDialog } from "./McpConnectDialog";
import { StorageOverviewModal } from "./StorageOverviewModal";
import { LanguageProvider, useLanguage } from "@/lib/i18n";
import { useApi } from "@/lib/useApi";
import type { TeamStorageUsage } from "@/lib/types";

// 2026-07-18: Team-Name+Admin-Status als Modul-Singleton zwischenspeichern
// (überlebt Client-Side-Navigationen, da das Modul nicht neu geladen wird —
// nur ein echter Seiten-Reload leert es). AppShell mountet bei JEDER
// Navigation neu (siehe Doc-Kommentar unten), ohne diesen Cache würde der
// Team-Link für Admins auf JEDER Seite kurz fehlen und dann reinpoppen —
// exakt das Wackeln, das mit CreditsNavLink schon einmal gefixt wurde, nur
// diesmal für einen ganzen Nav-Eintrag statt nur Text. 2026-07-28: die
// Speicheranzeige (siehe unten) zieht in dieselbe Cache-Struktur ein, aus
// demselben Grund.
let teamInfoCache: {
  teamName: string | null;
  teamLogoUrl: string | null;
  showTeamLink: boolean;
  storageUsage: TeamStorageUsage | null;
} | null = null;

/** Persistent top bar for every signed-in screen — replaces the bare
 * "Subshot" <h1> each page used to render on its own. One shared shell so
 * navigation/branding is consistent everywhere instead of every page
 * reinventing its own header.
 *
 * `tint` (2026-07-17, Lino: "jeder workflow seite eine andere
 * hintergrundfarbe... Szenenseite und Postproduction seite dürfen keine
 * farbe haben... die anderen können eine dezente dunkle hintergrund
 * farbe haben") — layout.tsx's bg-[#161616] on <body> is global/shared
 * (Szenen+Ideen sind sogar dieselbe Route, nur ein activeView-State-
 * Unterschied, siehe page.tsx), kann darum nicht pro Seite variieren.
 * Stattdessen ein full-bleed Overlay HINTER children, per CSS-Transition
 * eingefaerbt — undefined/null (Szenen, Postproduction) heisst "transparent",
 * die Basis bleibt exakt das bisherige neutrale Grau.
 *
 * 2026-07-21, Lino: "der wechsel vom hintergrund ist einfach ploetzlich" —
 * die alte Fassung war ein plain `<div>` mit `transition-colors`, nur
 * gemountet wenn `tint` gesetzt war (`{tint && (...)}`). AppShell mountet
 * aber bei JEDER Navigation neu (kein gemeinsames layout.tsx zwischen
 * /projects und /projects/[id]) — eine frisch gemountete Seite mit sofort
 * gesetztem tint (z.B. Ideen) hatte also nie ein "vorher", von dem eine
 * reine CSS-`transition` hätte überblenden können; ein neuer DOM-Knoten
 * committet seinen ersten Style-Wert sofort, ohne Animation. Fix: ein
 * `motion.div` mit `initial`/`animate` statt CSS-`transition` — das
 * animiert (anders als CSS-`transition`) auch beim allerersten Mount von
 * `initial` zu `animate`, exakt das gleiche Prinzip, das der Rest dieser App
 * für jede Enter-Animation schon verwendet. */
export function AppShell({ children, tint }: { children: React.ReactNode; tint?: string }) {
  return (
    <LanguageProvider>
      <AppShellInner tint={tint}>{children}</AppShellInner>
    </LanguageProvider>
  );
}

/** 2026-07-21, Lino: "oben soll man auf seinen avatar klicken koennen dann
 * geht ein dialog auf bei dem man sich von der app ausloggen kann, und die
 * sprache der app aendern kann" — split out of AppShell so it can sit
 * INSIDE LanguageProvider and call useLanguage(). Sign-out itself needed no
 * new code: Clerk's <UserButton> already opens exactly this "click avatar →
 * dialog" menu with its own built-in Sign out item; only the Sprache/
 * Language action below is new, added via Clerk's official custom-menu-item
 * API (<UserButton.MenuItems>/<UserButton.Action>) rather than replacing
 * their whole account dropdown with a hand-rolled one. */
function AppShellInner({ children, tint }: { children: React.ReactNode; tint?: string }) {
  const api = useApi();
  const appMode = useAppMode();
  const { language, setLanguage, t } = useLanguage();
  const [showLanguageDialog, setShowLanguageDialog] = useState(false);
  const [showNotificationSettings, setShowNotificationSettings] = useState(false);
  const [showMcpDialog, setShowMcpDialog] = useState(false);
  const [teamName, setTeamName] = useState<string | null>(teamInfoCache?.teamName ?? null);
  const [teamLogoUrl, setTeamLogoUrl] = useState<string | null>(teamInfoCache?.teamLogoUrl ?? null);
  // 2026-07-18, Lino: "ich sehe den Team Button nicht mehr wo ich die Team
  // Sachen einstellen könnte" — real bug found (not an account/role
  // problem): gating this purely on isAdmin also hid the link for anyone
  // WITHOUT a team yet (teams[0] undefined → isAdmin stayed false), but
  // someone with no team is exactly who needs this link to CREATE one
  // (buy seats) in the first place — team/page.tsx already handles that
  // "no team yet" case with its own create-team form. Default `true` (not
  // `false`) so a no-team user never sees it flash-hidden while the check
  // is in flight; only an existing team's NON-admin member ever actually
  // loses the link, once the fetch below resolves.
  const [showTeamLink, setShowTeamLink] = useState(teamInfoCache?.showTeamLink ?? true);
  // 2026-07-28, Lino: "der Balken mit der Speicheranzeige soll mittig in der
  // Navigation stehen" — was its own left-aligned row on just /projects
  // (projects/page.tsx), moved here so it's centered in the persistent nav
  // and visible on every signed-in page, not just the project overview.
  const [storageOpen, setStorageOpen] = useState(false);
  const [storageUsage, setStorageUsage] = useState<TeamStorageUsage | null>(
    teamInfoCache?.storageUsage ?? null
  );

  // 2026-07-18, Lino: "Team button... nur dem Admin dargestellt" +
  // "gibt man beim Seats kaufen einen Namen ein wird dieser oben neben dem
  // Subshot logo angezeigt" — beides hängt am selben Team-Datensatz, darum
  // ein Fetch dafür. Team-weite Admin-Rolle kommt aus TeamMember.role
  // (siehe team/page.tsx's isCurrentUserAdmin — dort dieselbe Logik), NICHT
  // aus dem projekt-scoped Member.role. Rein UI-seitig, Backend bleibt die
  // eigentliche Durchsetzung (403 für Nicht-Admins). State startet aus
  // teamInfoCache (siehe oben), damit spätere Mounts in derselben Session
  // sofort den richtigen Zustand zeigen; der Fetch hier aktualisiert still
  // im Hintergrund, ohne vorher zurückzusetzen.
  useEffect(() => {
    let cancelled = false;
    Promise.all([api.me(), api.myTeams()])
      .then(async ([me, teams]) => {
        if (cancelled) return;
        // 2026-07-21 — DB is the source of truth for language (so web+iOS
        // always agree), the cookie LanguageProvider read on mount is just
        // a fast local cache that can be stale/absent on a new device.
        // Reconcile once this fetch resolves; setLanguage also re-writes
        // the cookie, so subsequent loads on THIS device start correct.
        if (me.language && me.language !== language) setLanguage(me.language);
        const team = teams[0];
        if (!team) {
          // Kein Team -> Link bleibt sichtbar, siehe Doc-Kommentar oben.
          // Auch kein Speichertarif ohne Team, also keine Anzeige.
          // 2026-11-15 — single users see their trial storage line too (opens the storage overview)
          const mine = await api.myStorageUsage().catch(() => null);
          if (cancelled) return;
          teamInfoCache = { teamName: null, teamLogoUrl: null, showTeamLink: true, storageUsage: mine };
          setTeamName(null);
          setTeamLogoUrl(null);
          setShowTeamLink(true);
          setStorageUsage(mine);
          return;
        }
        const [members, usage] = await Promise.all([
          api.teamMembers(team.id),
          api.teamStorageUsage(team.id).catch(() => null),
        ]);
        if (cancelled) return;
        const admin = members.some((m) => m.user_id === me.id && m.role === "admin");
        teamInfoCache = { teamName: team.name, teamLogoUrl: team.logo_url, showTeamLink: admin, storageUsage: usage };
        setTeamName(team.name);
        setTeamLogoUrl(team.logo_url);
        setShowTeamLink(admin);
        setStorageUsage(usage);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <div className="flex-1 flex flex-col min-h-screen relative">
      <div
        aria-hidden
        className="absolute inset-0 pointer-events-none"
        style={{ backgroundColor: tint ?? "rgba(0, 0, 0, 0)" }}
      />
      {/* 2026-11-18 — iOS app mode (lib/appMode.ts): the app has its own navigation, no website header */}
      {!appMode && (
      <header className="sticky top-0 z-40 backdrop-blur-xl bg-[#161616]/80 border-b border-white/8">
        {/* 2026-07-28, Lino: "der Balken mit der Speicheranzeige soll mittig
            in der Navigation stehen" — grid statt flex-justify-between: die
            mittlere 1fr-Spalte zentriert relativ zur GESAMTEN Nav-Breite,
            unabhängig davon wie breit Logo links bzw. Links rechts gerade
            sind (ein reines `justify-between` mit einem 3. Kind in der Mitte
            würde stattdessen nur den Leerraum dazwischen zentrieren, nicht
            die ganze Bar). */}
        <div className="max-w-6xl mx-auto px-4 sm:px-6 h-14 grid grid-cols-[auto_1fr_auto] items-center gap-4">
          <Link href="/projects" className="flex items-center gap-2 tracking-tight">
            {/* 2026-07-17, Lino: "das emoji oben in der navigation bitte
                löschen" — der 🎬-Clapperboard vor dem Logo-Schriftzug ist
                raus, kein Ersatz-Icon (reiner Text-Wortmarke jetzt). */}
            {/* 2026-07-17, Lino: erst Thunder, dann "wir wechseln da auf den
                Font ANTON" — the logo isn't an <h1> (see AppShell's own doc
                comment on replacing the old per-page bare <h1>), so it needs
                the utility class directly rather than picking it up from
                globals.css's `h1 { }` rule. */}
            {/* 2026-07-17, Lino: "Subshot als Logo Text immer alles gross
                schreiben" — uppercase (not the literal string), same
                non-destructive reasoning as globals.css's h1 rule. */}
            {/* 2026-09-06, Lino: "hat man ein Logo hochgeladen muss es aber
                überall den geschriebenen Firmennamen ersetzen, auch oben im
                Header" — same full-replacement rule as the public preview
                pages' brand header (see Team.logo_key's own doc comment on
                the backend): the logo takes the place of "Subshot - Team"
                entirely, not just the team-name suffix. */}
            {teamLogoUrl ? (
              // eslint-disable-next-line @next/next/no-img-element -- presigned R2 URL, not a static/local asset next/image can optimize
              <img src={teamLogoUrl} alt={teamName ?? "Team"} className="w-8 h-8 rounded-lg object-cover" />
            ) : (
              <>
                <span className="font-anton text-xl uppercase">Subshot</span>
                {teamName && (
                  <span className="font-anton text-xl uppercase text-white/40">
                    &nbsp;- {teamName}
                  </span>
                )}
              </>
            )}
          </Link>
          {storageUsage && (
            <button
              type="button"
              onClick={() => setStorageOpen(true)}
              title={t("nav.storageOverview")}
              data-storage-line
              className="min-w-0 flex items-center justify-center gap-2.5 text-[11px] sm:text-xs text-white/40 hover:text-white/75 rounded-full px-2 sm:px-3 py-1.5 -my-1.5 hover:bg-white/[0.05] transition-colors whitespace-nowrap"
            >
              <div className="hidden sm:block w-[180px] h-1.5 rounded-full bg-white/[0.06] overflow-hidden shrink-0">
                <div
                  className="h-full rounded-full bg-[#3875bd]"
                  style={{ width: `${Math.min(100, (storageUsage.used_bytes / storageUsage.tier_bytes) * 100)}%` }}
                />
              </div>
              {/* 2026-12-03, Lino: on a phone the header was wider than the screen (avatar cut off) — the storage
                  line may shrink and cut, the right-hand links keep their place */}
              <span className="truncate">
                {t("nav.storageUsage", {
                  used: (storageUsage.used_bytes / 1024 / 1024 / 1024).toFixed(1),
                  tier: storageUsage.tier_gb,
                })}
              </span>
            </button>
          )}
          <div className="flex items-center gap-3 sm:gap-4 justify-self-end shrink-0">
            {/* 2026-09-18, Lino: "Feedback und Devlog brauchen wir nicht mehr" —
                Nav-Links entfernt, Routen (/devlog, /feedback) + Backend absichtlich
                unangetastet gelassen (gleiches Muster wie SUBLIs devlog-Nav-Entfernung,
                siehe project_subli_devlog_nav_removal): /devlog hat eine eingebaute
                ?post=<id> Deep-Link-Faehigkeit, die weiter funktionieren muss, falls
                ein Ghost-Post-Link geteilt wird.
                2026-10-09, Lino: Devlog wieder da — er ist jetzt DER offizielle
                Subshot-Devlog (der SUBLI-Devlog wird nicht mehr gebraucht). */}
            <Link href="/how-to" className="hidden sm:flex items-center gap-1.5 text-sm text-white/60 hover:text-white transition-colors">
              <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" /><path d="M14 2v6h6" />
              </svg>
              {t("nav.devlog")}
            </Link>
            {/* 2026-10-31, Lino: MCP-Button — öffnet die Anleitung «Subshot mit deiner KI verbinden» */}
            <button
              type="button"
              onClick={() => setShowMcpDialog(true)}
              title={t("mcp.title")}
              aria-label={t("nav.mcp")}
              className="flex items-center gap-1.5 text-sm text-white/60 hover:text-white transition-colors"
            >
              <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <path d="M9 2v6M15 2v6" /><path d="M6 8h12v3a6 6 0 0 1-12 0z" /><path d="M12 17v5" />
              </svg>
              <span className="hidden md:inline">{t("nav.mcp")}</span>
            </button>
            <CreditsNavLink />
            {showTeamLink && (
              <Link href="/team" className="flex items-center gap-1.5 text-sm text-white/60 hover:text-white transition-colors">
                <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2" /><circle cx="9" cy="7" r="4" />
                  <path d="M23 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75" />
                </svg>
                <span className="hidden sm:inline">{t("nav.team")}</span>
              </Link>
            )}
            <NotificationBell />
            <UserButton
              appearance={{
                elements: { userButtonAvatarBox: "w-8 h-8" },
              }}
            >
              <UserButton.MenuItems>
                <UserButton.Action
                  label={t("avatar.language")}
                  onClick={() => setShowLanguageDialog(true)}
                  labelIcon={
                    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                      <circle cx="12" cy="12" r="10" /><path d="M2 12h20M12 2a15 15 0 0 1 0 20 15 15 0 0 1 0-20z" />
                    </svg>
                  }
                />
                <UserButton.Action
                  label={t("avatar.notifications")}
                  onClick={() => setShowNotificationSettings(true)}
                  labelIcon={
                    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                      <path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9" /><path d="M10.3 21a1.94 1.94 0 0 0 3.4 0" />
                    </svg>
                  }
                />
                <UserButton.Action
                  label={t("avatar.mcp")}
                  onClick={() => setShowMcpDialog(true)}
                  labelIcon={
                    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                      <path d="M9 2v6M15 2v6" /><path d="M6 8h12v3a6 6 0 0 1-12 0z" /><path d="M12 17v5" />
                    </svg>
                  }
                />
                {/* 2026-10-28 — AI apps connected through the Subshot MCP connector */}
                <UserButton.Link
                  label={t("avatar.aiApps")}
                  href="/oauth/connections"
                  labelIcon={
                    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                      <path d="M12 3l1.9 5.6L19.5 10l-5.6 1.9L12 17.5l-1.9-5.6L4.5 10l5.6-1.4z" /><path d="M19 17l.7 2 2 .7-2 .7-.7 2-.7-2-2-.7 2-.7z" />
                    </svg>
                  }
                />
                {/* 2026-07-22 (pre-public-launch checklist) — legal pages live on the
                    backend (subshot.ch/impressum, cross-links to /datenschutz and
                    /agb from there), not duplicated into this Next.js app. */}
                <UserButton.Link
                  label={t("avatar.legal")}
                  href="https://subshot.ch/impressum"
                  labelIcon={
                    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                      <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" /><path d="M14 2v6h6" /><line x1="16" y1="13" x2="8" y2="13" /><line x1="16" y1="17" x2="8" y2="17" />
                    </svg>
                  }
                />
              </UserButton.MenuItems>
            </UserButton>
          </div>
        </div>
      </header>
      )}
      <SeatGuard />
      <main className="flex-1 flex flex-col">{children}</main>
      <LanguageDialog open={showLanguageDialog} onClose={() => setShowLanguageDialog(false)} />
      <NotificationSettingsDialog open={showNotificationSettings} onClose={() => setShowNotificationSettings(false)} />
      <StorageOverviewModal
        open={storageOpen}
        onClose={() => setStorageOpen(false)}
        onChanged={() => {
          (teamInfoCache?.teamName ? Promise.resolve(null) : api.myStorageUsage().catch(() => null)).then((u) => u && setStorageUsage(u));
        }}
      />
      <McpConnectDialog open={showMcpDialog} onClose={() => setShowMcpDialog(false)} />
    </div>
  );
}
