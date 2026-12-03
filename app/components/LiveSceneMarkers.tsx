"use client";
// 2026-12-03, Lino («egal welche ansicht»): the shooting-day live marker of the list (lib/liveTable.ts) also in the
// card views — team (projects/[id]) and guest (/preview-scenes): the running scene's card gets the blue frame +
// «läuft · noch X Min.», the «Jetzt» line goes full width before the next card. Same logic, minute tick, Zurich.
import { useEffect, useState, type ReactNode } from "react";
import { useLanguage } from "@/lib/i18n";

export function useMinuteNow(): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), 60000);
    return () => window.clearInterval(id);
  }, []);
  return now;
}

export function zurichTime(now: number): string {
  return new Date(now).toLocaleTimeString("de-CH", { hour: "2-digit", minute: "2-digit", timeZone: "Europe/Zurich" });
}

/** the «Jetzt» line across the whole card grid (sits in the grid as its own full-width row) */
export function CardsNowLine({ now, inMin }: { now: number; inMin: number }) {
  const { t } = useLanguage();
  return (
    <div data-now-line aria-hidden className="col-span-full relative flex items-center gap-2 -my-1">
      <span className="shrink-0 px-2 py-0.5 rounded-full bg-blue-600 text-white text-[11px] font-semibold whitespace-nowrap">
        {t("sceneTable.nowLine", { time: zurichTime(now), n: inMin })}
      </span>
      <span className="h-0.5 flex-1 bg-blue-500" />
    </div>
  );
}

/** wraps a card: the running one gets the blue frame and the «läuft · noch X Min.» pill on its top edge */
export function LiveCardFrame({ live, leftMin, children }: { live: boolean; leftMin: number; children: ReactNode }) {
  const { t } = useLanguage();
  return (
    <div data-live-card={live ? "1" : undefined} className={`relative ${live ? "rounded-2xl ring-2 ring-blue-500 ring-offset-2 ring-offset-[#161616]" : ""}`}>
      {live && (
        <span data-live-scene className="absolute -top-3 left-4 z-10 px-2 py-0.5 rounded-full bg-blue-600 text-white text-[11px] font-semibold whitespace-nowrap shadow">
          {t("sceneTable.liveRunning", { n: leftMin })}
        </span>
      )}
      {children}
    </div>
  );
}
