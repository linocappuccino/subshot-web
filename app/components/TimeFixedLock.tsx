"use client";

import { useLanguage } from "@/lib/i18n";

/** 2026-12-01, Lino: «Zeit fix» of the board's scene card as a small lock next to the start time (only shown; it's
 * changed on the board) */
export function TimeFixedLock({ fixed, className = "" }: { fixed?: boolean; className?: string }) {
  const { t } = useLanguage();
  if (!fixed) return null;
  return (
    <span data-time-fixed title={t("scene.timeFixed")} aria-label={t("scene.timeFixed")} className={`inline-flex items-center align-[-2px] text-amber-300 ${className}`}>
      <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
        <rect x="4" y="11" width="16" height="10" rx="2" />
        <path d="M8 11V7a4 4 0 0 1 8 0v4" />
      </svg>
    </span>
  );
}
