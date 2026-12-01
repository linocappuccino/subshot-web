// 2026-12-01, Lino («Ja, mit Jetzt-Linie»): which scene of the list should be running now by its planned time
// (scheduled_at + duration, today in Zurich) — or, between scenes, before which one the «Jetzt» line goes.
// Ticked-off / cancelled scenes never count as running.
type LiveScene = { id: string; scheduled_at?: string | null; duration_minutes?: number | null; completed?: boolean; not_shot?: boolean };

const zurichDay = (d: Date) => d.toLocaleDateString("sv-SE", { timeZone: "Europe/Zurich" });

export function liveTableState(scenes: LiveScene[], now: number): { activeId: string | null; leftMin: number; lineBeforeId: string | null; nextInMin: number } {
  const today = zurichDay(new Date(now));
  const timed = scenes
    .filter((s) => s.scheduled_at && zurichDay(new Date(s.scheduled_at)) === today)
    .map((s) => ({ s, start: new Date(s.scheduled_at as string).getTime(), end: new Date(s.scheduled_at as string).getTime() + (s.duration_minutes ?? 0) * 60000 }))
    .sort((a, b) => a.start - b.start);
  const out = { activeId: null as string | null, leftMin: 0, lineBeforeId: null as string | null, nextInMin: 0 };
  if (!timed.length) return out;
  const running = timed.find((x) => !x.s.completed && !x.s.not_shot && x.start <= now && now < x.end);
  if (running) {
    out.activeId = running.s.id;
    out.leftMin = Math.max(1, Math.ceil((running.end - now) / 60000));
    return out;
  }
  const next = timed.find((x) => x.start > now && !x.s.completed && !x.s.not_shot);
  if (next && timed[0].start - now < 12 * 3600000) {
    out.lineBeforeId = next.s.id;
    out.nextInMin = Math.max(1, Math.ceil((next.start - now) / 60000));
  }
  return out;
}

