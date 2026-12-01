"use client";

import { TimeFixedLock } from "./TimeFixedLock";
import { useEffect, useRef, useState } from "react";
import { type DraggableAttributes, type DraggableSyntheticListeners } from "@dnd-kit/core";
import { useSortable, arrayMove } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { useApi } from "@/lib/useApi";
import { useLanguage } from "@/lib/i18n";
import { ApiError } from "@/lib/api";
import { PALETTE, PRIORITY_COLORS, type Annotation, type Member, type Scene, type Shot } from "@/lib/types";
import { AuthImage } from "./AuthImage";
import { usePinnedUrl } from "./ReferenceVideoBlock";
import { Pill, ColorBadge } from "./ui/Badge";
import { Avatar } from "./ui/Avatar";
import { Menu, MenuItem } from "./ui/Menu";
import { IconButton } from "./ui/Button";
import { useToast } from "./ui/Toast";
import { ShotEditModal } from "./ShotEditModal";
import { useSceneWeather, weatherLabel, weatherTitle } from "@/lib/sceneWeather";
import { useShotlistPlaces } from "@/lib/shotlistPlaces";
import { PlacePill, PinGlyph, PlaceChangeIcon, mapsUrlForAddress } from "./PlacePill";

/** True from `scheduled_at` until `scheduled_at + duration_minutes` — the
 * card pulses for exactly this window (Lino: "bei der kachel wo der timer
 * gerade läuft, soll die ganze kachel leicht pulsieren"). Re-checked every
 * 15s so the pulse starts/stops on its own without a page reload; no timer
 * at all (missing scheduled_at or duration_minutes) never pulses. */
function useSceneTimerRunning(scene: Scene): boolean {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 15000);
    return () => clearInterval(id);
  }, []);
  if (scene.completed || !scene.scheduled_at || !scene.duration_minutes) return false;
  const start = new Date(scene.scheduled_at).getTime();
  const end = start + scene.duration_minutes * 60000;
  return now >= start && now < end;
}

export function googleMapsUrl(scene: Scene): string {
  const query = scene.location_lat != null && scene.location_lng != null ? `${scene.location_lat},${scene.location_lng}` : scene.location_address ?? "";
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(query)}`;
}

/** Renders an address with a `<wbr>` after every comma, so a wrapping
 * browser prefers breaking at "Strasse 1," / "8001 Zürich" boundaries over
 * splitting mid-word — falls back to the normal break-words behavior for
 * any segment still too long to fit on one line.
 *
 * 2026-07-15 fix: this used to return the per-part <span>s as a bare
 * array, which the caller spreads directly as children of Pill's
 * `inline-flex` span — every part then became its own FLEX ITEM (with
 * Pill's own `gap-1.5` between each) instead of flowing as normal inline
 * text, which read as justified/"Blocksatz" spacing (Lino). Same bug
 * class as SUBLI's dialogue-list flex-splitting. Wrapped in one outer
 * <span> so Pill only ever sees ONE flex child; the comma parts are
 * ordinary nested inline content inside it. */
function addressWithCommaBreaks(address: string) {
  const parts = address.split(", ");
  return (
    <span>
      {parts.map((part, i) => (
        <span key={i}>
          {part}
          {i < parts.length - 1 && (
            <>
              ,<wbr />{" "}
            </>
          )}
        </span>
      ))}
    </span>
  );
}

/** Wraps the FIRST matching "highlight"-kind annotation's `text` substring
 * in `.subshot-annot-mark` (2026-07-14, comment mode — mirrors
 * share_view.py's _wrap_highlights on the public preview page). Only the
 * first match, not every one that could theoretically match this field —
 * overlapping highlights on the same field would need interval merging,
 * out of scope for a first version here (matches the preview page's own
 * per-scene grouping, which likewise renders one <mark> per matched
 * substring in encounter order). */
/** See share_view.py's .annot-mark.multiline doc comment for the full
 * reasoning — the highlight's ::before fill is generated exactly ONCE per
 * element, so a mark whose text wraps across a line break only ever paints
 * on ONE of its lines with the fancy rotated/oversized ::before look
 * (2026-07-15, Lino: "skaliert komisch über mehrere zeilen"). Measures
 * after mount/update (getClientRects().length > 1) and swaps to a plain,
 * per-line-cloneable background via the .multiline class — same fallback
 * the preview page uses. */
function HighlightMark({
  text,
  title,
  highlighted,
  onClick,
}: {
  text: string;
  title: string;
  highlighted: boolean;
  onClick: (e: React.MouseEvent) => void;
}) {
  const ref = useRef<HTMLElement>(null);
  const [multiline, setMultiline] = useState(false);
  useEffect(() => {
    if (ref.current) setMultiline(ref.current.getClientRects().length > 1);
  }, [text]);
  return (
    <mark
      ref={ref}
      title={title}
      onClick={onClick}
      className={`subshot-annot-mark ${multiline ? "multiline" : ""} ${highlighted ? "subshot-annot-highlighted subshot-annot-pulse" : ""}`}
    >
      {text}
    </mark>
  );
}

function renderHighlightedText(
  text: string,
  field: string,
  annotations: Annotation[],
  highlightedAnnotationId: string | null | undefined,
  onAnnotationClick: ((a: Annotation) => void) | undefined
): React.ReactNode {
  const match = annotations.find((a) => a.field === field && a.text && text.includes(a.text));
  if (!match || !match.text) return text;
  const idx = text.indexOf(match.text);
  const before = text.slice(0, idx);
  const middle = text.slice(idx, idx + match.text.length);
  const after = text.slice(idx + match.text.length);
  return (
    <>
      {before}
      <HighlightMark
        text={middle}
        title={match.comment ? `${match.author_name}: ${match.comment}` : match.author_name}
        highlighted={highlightedAnnotationId === match.id}
        onClick={(e) => {
          e.stopPropagation();
          onAnnotationClick?.(match);
        }}
      />
      {after}
    </>
  );
}

function parsePenPath(raw: string): { x: number; y: number }[] {
  try {
    const points = JSON.parse(raw);
    if (Array.isArray(points)) return points;
  } catch {
    // malformed pen_path shouldn't take the whole card down
  }
  return [];
}

type PenPoint = { x: number; y: number };

// Mirrors share_view.py's _smooth_points/_pen_curve_points/
// _pen_segment_widths exactly (2026-07-15, Lino: "der stift muss genau so
// aussehen wie auf der preview app, hier ist noch ein alter style vom
// stift") -- this used to be a single flat-width stroke, nothing like the
// preview page's tapered, smoothed look. Same constants, same three-stage
// pipeline: light smoothing -> Catmull-Rom curve (real curvature between
// points, not just more points on the same straight lines) -> tapered
// per-segment widths, grouped under one <g opacity=...> per layer so
// overlapping segment joints don't compound into visible "dots" (see that
// Python file's own doc comments for the full reasoning on each step).
const PEN_TAPER_FRAC = 0.3;
const PEN_MIN_WIDTH_RATIO = 0.08;
const PEN_CURVE_SAMPLES_PER_SEGMENT = 10;
const PEN_CORE_WIDTH = 6.5;
const PEN_GLOW_WIDTH = 9.5;

function smoothPoints(points: PenPoint[]): PenPoint[] {
  let pts = points;
  for (let pass = 0; pass < 2; pass++) {
    if (pts.length < 3) return pts;
    const out: PenPoint[] = [pts[0]];
    for (let i = 1; i < pts.length - 1; i++) {
      const prev = pts[i - 1], cur = pts[i], next = pts[i + 1];
      out.push({ x: (prev.x + cur.x * 2 + next.x) / 4, y: (prev.y + cur.y * 2 + next.y) / 4 });
    }
    out.push(pts[pts.length - 1]);
    pts = out;
  }
  return pts;
}

function curvePoints(points: PenPoint[]): PenPoint[] {
  const n = points.length;
  if (n < 3) return points;
  const padded = [points[0], ...points, points[n - 1]];
  const out: PenPoint[] = [];
  for (let i = 0; i < n - 1; i++) {
    const p0 = padded[i], p1 = padded[i + 1], p2 = padded[i + 2], p3 = padded[i + 3];
    for (let s = 0; s < PEN_CURVE_SAMPLES_PER_SEGMENT; s++) {
      const t = s / PEN_CURVE_SAMPLES_PER_SEGMENT, t2 = t * t, t3 = t2 * t;
      out.push({
        x: 0.5 * (2 * p1.x + (-p0.x + p2.x) * t + (2 * p0.x - 5 * p1.x + 4 * p2.x - p3.x) * t2 + (-p0.x + 3 * p1.x - 3 * p2.x + p3.x) * t3),
        y: 0.5 * (2 * p1.y + (-p0.y + p2.y) * t + (2 * p0.y - 5 * p1.y + 4 * p2.y - p3.y) * t2 + (-p0.y + 3 * p1.y - 3 * p2.y + p3.y) * t3),
      });
    }
  }
  out.push(points[n - 1]);
  return out;
}

function segmentWidths(points: PenPoint[], maxWidth: number): number[] {
  const n = points.length;
  const dists = [0];
  for (let i = 1; i < n; i++) {
    const dx = points[i].x - points[i - 1].x, dy = points[i].y - points[i - 1].y;
    dists.push(dists[i - 1] + Math.sqrt(dx * dx + dy * dy));
  }
  const total = dists[n - 1] || 1;
  const taperLen = total * PEN_TAPER_FRAC;
  function smoothstep(t: number) {
    t = Math.max(0, Math.min(1, t));
    return t * t * (3 - 2 * t);
  }
  function widthAt(d: number) {
    const near = Math.min(d, total - d);
    const scale = near >= taperLen ? 1 : PEN_MIN_WIDTH_RATIO + (1 - PEN_MIN_WIDTH_RATIO) * smoothstep(near / taperLen);
    return maxWidth * scale;
  }
  const widths: number[] = [];
  for (let i = 0; i < n - 1; i++) widths.push(widthAt((dists[i] + dists[i + 1]) / 2));
  return widths;
}

/** Freehand pen-stroke markups (2026-07-14, comment mode) — mirrors
 * share_view.py's _pen_overlay_svg exactly: a 0-100 viewBox with
 * preserveAspectRatio="none" so pen_path's stored 0-100-relative points
 * (a percentage of the tile's own width/height, not a 0.0-1.0 fraction)
 * redraw correctly at THIS card's actual rendered size, whatever that is,
 * without any per-card pixel math. */
function PenAnnotationOverlay({
  annotations,
  highlightedAnnotationId,
  onAnnotationClick,
}: {
  annotations: Annotation[];
  highlightedAnnotationId?: string | null;
  onAnnotationClick?: (a: Annotation) => void;
}) {
  return (
    <svg className="subshot-annot-pen-overlay" viewBox="0 0 100 100" preserveAspectRatio="none">
      {annotations.map((a) => {
        const raw = parsePenPath(a.pen_path!);
        if (raw.length < 2) return null;
        const points = curvePoints(smoothPoints(raw));
        const glowWidths = segmentWidths(points, PEN_GLOW_WIDTH);
        const coreWidths = segmentWidths(points, PEN_CORE_WIDTH);
        const isHighlighted = highlightedAnnotationId === a.id;
        const title = a.comment ? `${a.author_name}: ${a.comment}` : a.author_name;
        return (
          <g
            key={a.id}
            className={isHighlighted ? "subshot-annot-pulse" : undefined}
            onClick={(e) => {
              e.stopPropagation();
              onAnnotationClick?.(a);
            }}
          >
            {/* Opacity on each GROUP, never per-segment -- see
                share_view.py's .annot-pen-core/.annot-pen-glow doc comment
                for why (overlapping round-cap joints would otherwise
                compound into visible darker "dots"). */}
            <g className="subshot-annot-pen-glow">
              {glowWidths.map((w, i) => (
                <path key={i} style={{ strokeWidth: w }} d={`M ${points[i].x},${points[i].y} L ${points[i + 1].x},${points[i + 1].y}`}>
                  <title>{title}</title>
                </path>
              ))}
            </g>
            <g className="subshot-annot-pen-core">
              {coreWidths.map((w, i) => (
                <path key={i} style={{ strokeWidth: w }} d={`M ${points[i].x},${points[i].y} L ${points[i + 1].x},${points[i + 1].y}`}>
                  <title>{title}</title>
                </path>
              ))}
            </g>
          </g>
        );
      })}
    </svg>
  );
}

/** Pure — what `shots` (already scoped to one scene) would look like with
 * `activeId` moved to `overId`'s position, sort_order reassigned to match.
 * 2026-07-17: shot reordering moved out of this tile entirely, into
 * SceneEditModal's own drag handler (see that file's handleShotDragEnd) —
 * exported so it isn't duplicated there. */
export function computeShotReorder(shots: Shot[], activeId: string, overId: string): Shot[] | null {
  const oldIndex = shots.findIndex((s) => s.id === activeId);
  const newIndex = shots.findIndex((s) => s.id === overId);
  if (oldIndex === -1 || newIndex === -1 || oldIndex === newIndex) return null;
  return arrayMove(shots, oldIndex, newIndex).map((s, idx) => ({ ...s, sort_order: idx }));
}

function CalendarIcon() {
  return (
    <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <rect x="3" y="4" width="18" height="18" rx="2" />
      <path d="M16 2v4M8 2v4M3 10h18" />
    </svg>
  );
}
function PinIcon() {
  return (
    <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M20 10c0 6-8 12-8 12s-8-6-8-12a8 8 0 0 1 16 0Z" />
      <circle cx="12" cy="10" r="3" />
    </svg>
  );
}
function TextIcon() {
  return (
    <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M4 6h16M4 12h16M4 18h10" />
    </svg>
  );
}
function QuoteIcon() {
  return (
    <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M21 11.5a8.38 8.38 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.38 8.38 0 0 1-3.8-.9L3 21l1.9-5.7a8.38 8.38 0 0 1-.9-3.8 8.5 8.5 0 0 1 4.7-7.6 8.38 8.38 0 0 1 3.8-.9h.5a8.48 8.48 0 0 1 8 8v.5z" />
    </svg>
  );
}
function CheckIcon() {
  return (
    <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round">
      <path d="M20 6 9 17l-5-5" />
    </svg>
  );
}
function XIcon({ size = 11 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round">
      <path d="M18 6 6 18M6 6l12 12" />
    </svg>
  );
}
/** Web equivalent of iOS's "sdcard.fill" SF Symbol, used on the good-take
 * button — a memory card with a clipped top-left corner. */
function SdCardIcon() {
  return (
    <svg width="12" height="12" viewBox="0 0 24 24" fill="currentColor">
      <path d="M17 2H9L4 7v13a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V4a2 2 0 0 0-2-2Zm-9 4h2v5H8V6Zm4 0h2v5h-2V6Zm4 0h2v5h-2V6Z" />
    </svg>
  );
}

export function SceneCard({
  scene,
  displayNumber,
  shots,
  members,
  onEdit,
  onDelete,
  onDuplicate,
  onChange,
  dragHandleProps,
  annotations,
  highlightedAnnotationId,
  onAnnotationClick,
}: {
  scene: Scene;
  /** Position-in-section count, 1..N (see sceneNumberBySectionId in
   * page.tsx) — falls back to the old stable scene.number/letter identity
   * if a caller ever omits it. */
  displayNumber?: number;
  shots: Shot[];
  members: Member[];
  onEdit: () => void;
  onDuplicate?: () => void;
  onDelete: () => void;
  onChange: (updater: (data: { scenes: Scene[]; shots: Shot[] }) => { scenes: Scene[]; shots: Shot[] }) => void;
  dragHandleProps?: { attributes: DraggableAttributes; listeners: DraggableSyntheticListeners };
  /** Open annotations for THIS scene only (2026-07-14, comment mode in the
   * logged-in app — see page.tsx) — already filtered by the caller, this
   * component just renders them. */
  annotations?: Annotation[];
  highlightedAnnotationId?: string | null;
  onAnnotationClick?: (a: Annotation) => void;
}) {
  const penAnnotations = (annotations ?? []).filter((a) => a.kind === "pen" && a.pen_path);
  const highlightAnnotations = (annotations ?? []).filter((a) => a.kind === "highlight" && a.field && a.text);
  // Pin by path (see usePinnedUrl's own doc comment) — image_url is
  // re-signed fresh on every 12s poll, and without this the tile's cover
  // photo visibly flickers/reloads on every tick even though it's still
  // the exact same file.
  const pinnedImageUrl = usePinnedUrl(scene.image_thumb_url ?? scene.image_url); // 800-px display version (2026-11-01)
  const api = useApi();
  const toast = useToast();
  const { t } = useLanguage();
  const [editingShot, setEditingShot] = useState<Shot | null>(null);
  // Quick inline good-take editor, bottom-left of the tile — mirrors iOS's
  // sceneGoodTakeButton exactly (same capsule pill, same position in the
  // bottom action row), previously web-only had a read-only badge and the
  // full edit modal, no quick way to set/clear it straight from the tile.
  const [editingGoodTake, setEditingGoodTake] = useState(false);
  const [goodTakeText, setGoodTakeText] = useState(scene.good_take_filename ?? "");
  // Dialog list on the tile itself, collapsed by clicking its "Dialog"
  // header (2026-07-11, Lino) — defaults open so nothing changes for
  // scenes that were already showing their dialogue lines.
  const [dialogOpen, setDialogOpen] = useState(true);
  // Same collapsible idea as the Dialog list, for the description block.
  const [descriptionOpen, setDescriptionOpen] = useState(true);
  // ...and for the shot ("Einstellung") list.
  const [shotsOpen, setShotsOpen] = useState(true);
  // 2026-09-13, Lino: "wenn eine szene als 'im kasten' markiert wird, wird
  // sie minimiert, klickt man auf den titel soll sie wieder die normale
  // grösse einnehmen... NUR bei szenen die schon im kasten sind" — web-
  // parity port of iOS's expandedCompletedSceneIds/isCollapsed (see
  // ShotListView.swift), which already had this and web never did. Local
  // to this one card (like dialogOpen/descriptionOpen/shotsOpen above), not
  // persisted — resets to collapsed on remount, same session-local
  // reasoning as iOS's own comment on that state.
  const [expanded, setExpanded] = useState(false);
  const isCollapsed = scene.completed && !expanded;

  // Tapping the tile body: for an "im Kasten" scene this toggles
  // collapse/expand (same as iOS's sceneTile onTapGesture) rather than
  // opening the edit modal — editing a completed scene still works, just
  // via the "…" menu's own "Bearbeiten" item instead, exactly like iOS
  // routes it through the long-press context menu there. Scenes that
  // aren't completed are never collapsed, so they keep opening the edit
  // modal on tap like before.
  function handleTileClick() {
    if (scene.completed) {
      setExpanded(false);
    } else {
      onEdit();
    }
  }

  async function saveGoodTake() {
    setEditingGoodTake(false);
    const trimmed = goodTakeText.trim();
    if (trimmed === (scene.good_take_filename ?? "")) return;
    try {
      const updated = await api.patchScene(scene.id, { good_take_filename: trimmed || null, clear_good_take: !trimmed });
      onChange((d) => ({ ...d, scenes: d.scenes.map((s) => (s.id === updated.id ? updated : s)) }));
    } catch (e) {
      toast.showError(e instanceof ApiError ? e.message : t("common.failed"));
    }
  }

  async function toggleCompleted() {
    try {
      // "Im Kasten" is the normal/positive completion path — always clears
      // not_shot too, so correcting a mistakenly red-marked scene back to
      // green is a single click, not two.
      const updated = await api.patchScene(scene.id, { completed: !scene.completed, not_shot: false });
      onChange((d) => ({ ...d, scenes: d.scenes.map((s) => (s.id === updated.id ? updated : s)) }));
    } catch (e) {
      toast.showError(e instanceof ApiError ? e.message : t("common.failed"));
    }
  }

  // 2026-09-16, Lino: roter X-Button links neben "Im Kasten" — Szene wurde
  // NICHT gedreht, soll aber den Pipeline-Workflow nicht blockieren, zählt
  // also backend-seitig genau wie "im Kasten" (completed immer zusammen mit
  // not_shot gesetzt, siehe ScenePatch's eigener Kommentar). Symmetrischer
  // Toggle wie toggleCompleted: erneutes Klicken macht beides rückgängig
  // (zurück in den neutralen, nicht entschiedenen Zustand).
  async function toggleNotShot() {
    try {
      const nextNotShot = !scene.not_shot;
      const updated = await api.patchScene(scene.id, { not_shot: nextNotShot, completed: nextNotShot });
      onChange((d) => ({ ...d, scenes: d.scenes.map((s) => (s.id === updated.id ? updated : s)) }));
    } catch (e) {
      toast.showError(e instanceof ApiError ? e.message : t("common.failed"));
    }
  }

  async function toggleDialogueLine(dialogueId: string, done: boolean) {
    onChange((d) => ({
      ...d,
      scenes: d.scenes.map((s) =>
        s.id === scene.id ? { ...s, dialogues: s.dialogues.map((x) => (x.id === dialogueId ? { ...x, done: !done } : x)) } : s
      ),
    }));
    try {
      await api.patchDialogue(dialogueId, { done: !done });
    } catch (e) {
      toast.showError(e instanceof ApiError ? e.message : t("common.failed"));
    }
  }

  async function toggleShotDone(shot: Shot) {
    try {
      const updated = await api.patchShot(shot.id, { status: shot.status === "done" ? "open" : "done" });
      onChange((d) => ({ ...d, shots: d.shots.map((s) => (s.id === updated.id ? updated : s)) }));
    } catch (e) {
      toast.showError(e instanceof ApiError ? e.message : t("common.failed"));
    }
  }

  // 2026-07-14, Lino: "mehrere Personen auswählen können und auch wieder
  // entfernen können" — assignee_ids (see lib/types.ts) replaces the old
  // single assignee_id for editing; toggles one id in/out of the list
  // rather than replacing the whole selection, so the menu can stay open
  // across multiple picks.
  async function toggleAssignee(userId: string) {
    const current = scene.assignee_ids ?? [];
    const next = current.includes(userId) ? current.filter((id) => id !== userId) : [...current, userId];
    try {
      const updated = await api.patchScene(scene.id, { assignee_ids: next });
      onChange((d) => ({ ...d, scenes: d.scenes.map((s) => (s.id === updated.id ? updated : s)) }));
    } catch (e) {
      toast.showError(e instanceof ApiError ? e.message : t("common.failed"));
    }
  }

  const assignees = members.filter((m) => (scene.assignee_ids ?? []).includes(m.user_id));
  const color = PRIORITY_COLORS[scene.priority ?? "none"];
  const isTimerRunning = useSceneTimerRunning(scene);
  const sceneWeather = useSceneWeather(scene.id);
  // 2026-10-12, Lino: the scene's Drehort right on the card, written out in its colour, pick another
  // place by name (the shotlist's places, see lib/shotlistPlaces.tsx)
  const shotlistPlaces = useShotlistPlaces();
  const places = shotlistPlaces && !scene.is_intermediate_step && !scene.is_project_info ? shotlistPlaces.placesFor(scene.section_id ?? null) : [];
  const defaultPlace = places.find((p) => p.isDefault) ?? null;
  const placeAddress = scene.location_address ?? defaultPlace?.address ?? null;
  const placeColor = places.find((p) => p.address === placeAddress)?.color ?? null;

  return (
    <div className="relative">
      {/* Timer-running cue: a pulsing white glow behind the tile, not the
          tile itself moving (Lino, 2026-07-13: the old whole-card scale
          pulse "sieht scheisse aus"). Sits behind via -z-10 on a plain div
          in this same stacking context, no separate positioned ancestor
          needed since SortableSceneCard's wrapper is already `relative`.
          Toned way down 2026-07-14 (Lino: "kann den text kaum mehr lesen,
          soll ein dezentes langsam pulsierendes glowen sein, nur aussen")
          — 0.5 peak opacity on a blur-xl (bleeds inward a lot) washed out
          the card's own text. Pushed further out (-inset-5, was -inset-2)
          so the blur's spread lands outside the card instead of over its
          content, opacity capped much lower, and a slower cycle. Dimmed
          twice more 2026-07-15 (Lino: "immer noch zu hell" both times) —
          peak 0.18→0.11→0.07, floor 0.06→0.05→0.03. Same values on iOS
          (SceneTimerRunningGlow). */}
      {isTimerRunning && (
        // 2026-08-26 — was an infinite pulsing `animate` loop (0.03↔0.07
        // opacity, ran continuously the entire time a timer was active);
        // Lino: "wir entfernen uns von Übergangsanimationen, soll super
        // schnell sein" — static at the pulse's midpoint now, same visual
        // presence, zero ongoing JS animation cost.
        <div
          aria-hidden
          className="absolute -inset-5 rounded-3xl bg-white blur-xl opacity-[0.05] pointer-events-none -z-10"
        />
      )}
      <div
        // backdrop-blur is safe here (unlike TileShell's photo tiles) — this
        // card has no 3D hover transform (rotateX/rotateY + preserve-3d),
        // which is what caused the earlier "mega verschwommen" compositing
        // bug on the folder/project tiles (see project memory). A real
        // frosted-glass material now, not just a gradient standing in for one
        // (Lino: "der apple glas effekt soll auf ALLEN Kacheln sein").
        className={`relative rounded-2xl p-4 border backdrop-blur-md backdrop-saturate-150 transition-colors shadow-[inset_0_1px_0_rgba(255,255,255,0.09),0_1px_2px_rgba(0,0,0,0.2)] ${
          scene.not_shot
            ? "bg-gradient-to-b from-red-500/[0.14] to-red-500/[0.06] border-red-500/20"
            : scene.completed
              ? "bg-gradient-to-b from-emerald-500/[0.14] to-emerald-500/[0.06] border-emerald-500/20"
              : "bg-gradient-to-b from-white/[0.075] to-white/[0.025] border-white/8 hover:border-white/15"
        }`}
      >
      {isCollapsed ? (
        // Collapsed "im Kasten" summary — number/title/priority plus the
        // start date if there is one, same idea as iOS's sceneCollapsedRow.
        // Tap the title area to expand back to the full card; edit/
        // duplicate/delete/"nicht mehr im Kasten" all stay reachable via
        // the "…" menu without expanding first, mirroring iOS's
        // long-press context menu on its own collapsed row.
        <div className="flex items-center gap-2">
          <div className="flex-1 min-w-0 cursor-pointer" onClick={() => setExpanded(true)}>
            <div className="flex items-center gap-2 flex-wrap">
              <ColorBadge label={displayNumber != null ? String(displayNumber) : `${scene.number}${scene.letter ?? ""}`} color={color} />
              <h3 className="font-semibold leading-snug min-w-0 break-words [overflow-wrap:anywhere]">
                {scene.name ? renderHighlightedText(scene.name, "name", highlightAnnotations, highlightedAnnotationId, onAnnotationClick) : t("scene.unnamed")}
              </h3>
              {scene.priority && <ColorBadge label={t(`priority.${scene.priority}` as const)} color={color} />}
            </div>
            {scene.scheduled_at && (
              <p className="text-[11px] text-white/40 mt-1">
                Start: {new Date(scene.scheduled_at).toLocaleString("de-CH", { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" })}
                <TimeFixedLock fixed={scene.time_fixed} className="ml-1" />
              </p>
            )}
          </div>
          {dragHandleProps && (
            <button
              {...dragHandleProps.attributes}
              {...dragHandleProps.listeners}
              className="shrink-0 touch-none text-white/20 hover:text-white/50 cursor-grab active:cursor-grabbing p-1.5"
              aria-label={t("scene.dragHandle")}
            >
              <svg width="14" height="18" viewBox="0 0 12 16" fill="currentColor">
                <circle cx="2" cy="2" r="1.4" /><circle cx="2" cy="8" r="1.4" /><circle cx="2" cy="14" r="1.4" />
                <circle cx="9" cy="2" r="1.4" /><circle cx="9" cy="8" r="1.4" /><circle cx="9" cy="14" r="1.4" />
              </svg>
            </button>
          )}
          <Menu
            trigger={
              <IconButton size={30}>
                <svg width="15" height="15" viewBox="0 0 24 24" fill="currentColor">
                  <circle cx="5" cy="12" r="1.8" />
                  <circle cx="12" cy="12" r="1.8" />
                  <circle cx="19" cy="12" r="1.8" />
                </svg>
              </IconButton>
            }
          >
            {(close) => (
              <>
                <MenuItem
                  onClick={() => {
                    onEdit();
                    close();
                  }}
                >
                  {t("common.edit")}
                </MenuItem>
                <MenuItem
                  onClick={() => {
                    toggleCompleted();
                    close();
                  }}
                >
                  {t("sceneCard.untick")}
                </MenuItem>
                {onDuplicate && (
                  <MenuItem
                    onClick={() => {
                      onDuplicate();
                      close();
                    }}
                  >
                    {t("sceneCard.duplicate")}
                  </MenuItem>
                )}
                <MenuItem
                  danger
                  onClick={() => {
                    onDelete();
                    close();
                  }}
                >
                  {t("common.delete")}
                </MenuItem>
              </>
            )}
          </Menu>
        </div>
      ) : (
        <>
      {/* Comment-mode pen-stroke overlays (2026-07-14) — see
          PenAnnotationOverlay's own doc comment. Sits above the card's own
          background/border (this element is `relative`) but below its
          actual content buttons, same layering as the public preview
          page's equivalent. */}
      {penAnnotations.length > 0 && (
        <PenAnnotationOverlay
          annotations={penAnnotations}
          highlightedAnnotationId={highlightedAnnotationId}
          onAnnotationClick={onAnnotationClick}
        />
      )}
      <div className="flex items-start gap-2 mb-2">
        <div className="flex-1 min-w-0 cursor-pointer" onClick={handleTileClick}>
          <div className="flex items-center gap-2 mb-1 flex-wrap">
            <ColorBadge label={displayNumber != null ? String(displayNumber) : `${scene.number}${scene.letter ?? ""}`} color={color} />
            {scene.priority && <ColorBadge label={t(`priority.${scene.priority}` as const)} color={color} />}
            {shotlistPlaces && (placeAddress || places.length > 0) && !scene.is_intermediate_step && !scene.is_project_info && (
              <span onClick={(e) => e.stopPropagation()} className="min-w-0 max-w-full">
                <PlacePill
                  address={placeAddress}
                  color={placeColor}
                  emptyLabel={t("sectionLocation.button")}
                  muted={!scene.location_address}
                  size="xs"
                  full
                  href={placeAddress ? mapsUrlForAddress(placeAddress) : undefined}
                  trailing={
                <Menu
                  align="start"
                  portal
                  trigger={
                    <button type="button" title={t("sectionLocation.change")} aria-label={t("sectionLocation.change")} className="flex h-5 w-5 cursor-pointer items-center justify-center rounded-full text-white/70 transition-colors hover:bg-white/15 hover:text-white">
                      <PlaceChangeIcon />
                    </button>
                  }
                >
                  {(close) => (
                    <>
                      {places.map((p) => (
                        <MenuItem
                          key={p.address}
                          onClick={() => {
                            close();
                            if (p.address !== placeAddress) shotlistPlaces.assign(scene, p);
                          }}
                        >
                          <span className="flex items-center gap-2 whitespace-nowrap">
                            <PinGlyph color={p.color} />
                            {p.address.split(",")[0]}
                            {p.isDefault && <span className="text-white/40">· {t("sectionLocation.default")}</span>}
                            {p.address === placeAddress && <span className="ml-auto pl-3 text-[#0a84ff]">✓</span>}
                          </span>
                        </MenuItem>
                      ))}
                      {scene.section_id && (
                        <MenuItem
                          onClick={() => {
                            close();
                            shotlistPlaces.manage(scene.section_id ?? null);
                          }}
                        >
                          <span className="text-[#0a84ff]">{t("sectionLocation.manage")}</span>
                        </MenuItem>
                      )}
                    </>
                  )}
                </Menu>
                  }
                />
              </span>
            )}
            {scene.not_shot ? (
              <Pill tone="danger" icon={<XIcon size={9} />}>
                Cancelled
              </Pill>
            ) : (
              scene.completed && (
                <Pill tone="good" icon={<CheckIcon />}>
                  Ticked off
                </Pill>
              )
            )}
          </div>
          <h3 className="font-semibold mb-1.5 break-words">
            {scene.name
              ? renderHighlightedText(scene.name, "name", highlightAnnotations, highlightedAnnotationId, onAnnotationClick)
              : t("scene.unnamed")}
          </h3>
          {!scene.scheduled_at && scene.duration_minutes ? (
            <div className="flex flex-wrap gap-1.5 mb-1.5"><Pill icon={<CalendarIcon />} className="rounded-lg">{scene.duration_minutes} Min.</Pill></div>
          ) : null}
          {(scene.scheduled_at || sceneWeather || (scene.location_address && !shotlistPlaces)) && (
            <div className="flex flex-wrap gap-1.5 mb-1.5">
              {scene.scheduled_at && (
                <Pill icon={<CalendarIcon />} className="rounded-lg">
                  Start: {new Date(scene.scheduled_at).toLocaleString("de-CH", { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" })}
                  {scene.duration_minutes ? ` · ${scene.duration_minutes} Min.` : ""}
                  <TimeFixedLock fixed={scene.time_fixed} className="ml-1" />
                </Pill>
              )}
              {/* 2026-10-12, Lino: weather at the scene's start and place */}
              {sceneWeather && (
                <span title={weatherTitle(sceneWeather, t("weather.rain"), t("weather.wind"))}>
                  <Pill className="rounded-lg tabular-nums">{weatherLabel(sceneWeather)}</Pill>
                </span>
              )}
              {scene.location_address && !shotlistPlaces && (
                <a
                  href={googleMapsUrl(scene)}
                  target="_blank"
                  rel="noopener noreferrer"
                  onClick={(e) => e.stopPropagation()}
                  className="hover:brightness-125 transition-[filter] max-w-full min-w-0"
                >
                  <Pill icon={<PinIcon />} wrap className="rounded-lg">
                    {addressWithCommaBreaks(scene.location_address)}
                  </Pill>
                </a>
              )}
            </div>
          )}
        </div>
        {dragHandleProps && (
          <button
            {...dragHandleProps.attributes}
            {...dragHandleProps.listeners}
            className="shrink-0 touch-none text-white/20 hover:text-white/50 cursor-grab active:cursor-grabbing p-1.5"
            aria-label={t("scene.dragHandle")}
          >
            <svg width="14" height="18" viewBox="0 0 12 16" fill="currentColor">
              <circle cx="2" cy="2" r="1.4" /><circle cx="2" cy="8" r="1.4" /><circle cx="2" cy="14" r="1.4" />
              <circle cx="9" cy="2" r="1.4" /><circle cx="9" cy="8" r="1.4" /><circle cx="9" cy="14" r="1.4" />
            </svg>
          </button>
        )}
        <Menu
          trigger={
            <IconButton size={30}>
              <svg width="15" height="15" viewBox="0 0 24 24" fill="currentColor">
                <circle cx="5" cy="12" r="1.8" />
                <circle cx="12" cy="12" r="1.8" />
                <circle cx="19" cy="12" r="1.8" />
              </svg>
            </IconButton>
          }
        >
          {(close) => (
            <>
              <MenuItem
                onClick={() => {
                  onEdit();
                  close();
                }}
              >
                {t("common.edit")}
              </MenuItem>
              {onDuplicate && (
                <MenuItem
                  onClick={() => {
                    onDuplicate();
                    close();
                  }}
                >
                  {t("sceneCard.duplicate")}
                </MenuItem>
              )}
              <MenuItem
                danger
                onClick={() => {
                  onDelete();
                  close();
                }}
              >
                {t("common.delete")}
              </MenuItem>
            </>
          )}
        </Menu>
      </div>

      {pinnedImageUrl && (
        <div className="cursor-pointer mb-2 rounded-xl overflow-hidden" onClick={handleTileClick}>
          <AuthImage path={pinnedImageUrl} alt={scene.name ?? t("ideaBoard.scene")} className="w-full object-cover" lockAspectRatio />
        </div>
      )}

      {scene.description && (
        <div className="mb-1.5">
          <button
            onClick={() => setDescriptionOpen((v) => !v)}
            className="flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wide text-white/40 hover:text-white/70 transition-colors w-full mb-1"
          >
            <TextIcon /> Beschreibung
            <span className="ml-auto transition-transform duration-200 shrink-0" style={{ transform: descriptionOpen ? "rotate(90deg)" : "rotate(0deg)" }}>
              <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round">
                <path d="m9 18 6-6-6-6" />
              </svg>
            </span>
          </button>
          <div className={`grid transition-[grid-template-rows] duration-200 ease-out ${descriptionOpen ? "grid-rows-[1fr]" : "grid-rows-[0fr]"}`}>
            <div className="overflow-hidden min-h-0">
              <p className="text-sm text-white/80 whitespace-pre-wrap">
                {renderHighlightedText(scene.description, "description", highlightAnnotations, highlightedAnnotationId, onAnnotationClick)}
              </p>
            </div>
          </div>
        </div>
      )}
      {scene.dialogue && (
        <p className="text-sm italic text-white/50 mb-1.5">
          „{renderHighlightedText(scene.dialogue, "dialogue", highlightAnnotations, highlightedAnnotationId, onAnnotationClick)}“
        </p>
      )}

      {scene.dialogues.length > 0 && (
        <div className="bg-white/[0.03] rounded-lg p-2.5 mb-2">
          <button
            onClick={() => setDialogOpen((v) => !v)}
            className="flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wide text-white/40 hover:text-white/70 transition-colors w-full"
          >
            <QuoteIcon /> Dialog
            <span className="ml-auto text-white/30 normal-case tracking-normal font-medium">{scene.dialogues.length}</span>
            <span className="transition-transform duration-200 shrink-0" style={{ transform: dialogOpen ? "rotate(90deg)" : "rotate(0deg)" }}>
              <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round">
                <path d="m9 18 6-6-6-6" />
              </svg>
            </span>
          </button>
          <div className={`grid transition-[grid-template-rows] duration-200 ease-out ${dialogOpen ? "grid-rows-[1fr] mt-1.5" : "grid-rows-[0fr]"}`}>
            <div className="overflow-hidden min-h-0">
              <div className="space-y-1">
                {scene.dialogues.map((d, i) => {
                  // Cycles through the shared PALETTE (same swatches as
                  // project/folder colors) so consecutive lines read as
                  // visually separate blocks — dezent, not per-speaker
                  // (SceneDialogue has no speaker field), just enough to
                  // tell one line apart from the next at a glance.
                  const lineColor = PALETTE[i % PALETTE.length];
                  return (
                    <button
                      key={d.id}
                      onClick={() => toggleDialogueLine(d.id, d.done)}
                      className="flex items-start gap-2 text-left w-full group rounded-md px-1.5 py-1 -mx-1.5 border-l-2"
                      style={{ backgroundColor: `${lineColor}14`, borderColor: `${lineColor}80` }}
                    >
                      <span
                        className="w-3.5 h-3.5 rounded-full border-[1.5px] flex items-center justify-center shrink-0 mt-0.5 transition-colors"
                        style={{ borderColor: d.done ? "#4caf6d" : "rgba(255,255,255,0.3)", backgroundColor: d.done ? "#4caf6d" : "transparent" }}
                      >
                        {d.done && <CheckIcon />}
                      </span>
                      {/* whitespace-pre-line (2026-07-15, Lino: "dialoge sollen genau so
                          dargestellt werden wie man sie eingibt, auch mit allen
                          zeilenschlägen") -- description (above) already had this,
                          dialogue lines never did. */}
                      <span className={`text-sm whitespace-pre-line ${d.done ? "line-through text-white/35" : "text-white/70"}`}>{d.text}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        </div>
      )}

      {!scene.is_intermediate_step && shots.length > 0 && (
        <div className="mb-2">
          <button
            onClick={() => setShotsOpen((v) => !v)}
            className="flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wide text-white/40 hover:text-white/70 transition-colors w-full mb-1.5"
          >
            {t("sceneCard.shotsHeading")}
            <span className="ml-auto text-white/30 normal-case tracking-normal font-medium">{shots.length}</span>
            <span className="transition-transform duration-200 shrink-0" style={{ transform: shotsOpen ? "rotate(90deg)" : "rotate(0deg)" }}>
              <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round">
                <path d="m9 18 6-6-6-6" />
              </svg>
            </span>
          </button>
          <div className={`grid transition-[grid-template-rows] duration-200 ease-out ${shotsOpen ? "grid-rows-[1fr]" : "grid-rows-[0fr]"}`}>
            <div className="overflow-hidden min-h-0">
              {/* 2026-07-17, Lino: die Kachelübersicht zeigt Einstellungen nur
                  noch read-only zum schnellen Überblick — Reihenfolge ändern
                  und Hinzufügen leben jetzt ausschliesslich im geöffneten
                  Bearbeiten-Fenster (SceneEditModal). Kein DndContext mehr
                  hier; toggleShotDone (Häkchen) und onEdit (öffnet
                  ShotEditModal) bleiben, da das Status setzen bzw. bearbeiten
                  ist, kein Umsortieren. */}
              <div className="space-y-1.5">
                {shots.map((shot) => (
                  <ShotRowContent key={shot.id} shot={shot} onToggleDone={() => toggleShotDone(shot)} onEdit={() => setEditingShot(shot)} />
                ))}
              </div>
            </div>
          </div>
        </div>
      )}

      <div className="flex items-center justify-between gap-2">
        {!scene.is_intermediate_step ? (
          editingGoodTake ? (
            <input
              autoFocus
              value={goodTakeText}
              onChange={(e) => setGoodTakeText(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && saveGoodTake()}
              onBlur={saveGoodTake}
              placeholder={t("sceneCard.goodTakePlaceholder")}
              className="bg-white/5 border border-white/10 rounded-full px-3 py-1.5 text-xs w-36 min-w-0 focus:outline-none focus:ring-2 focus:ring-blue-500/50"
            />
          ) : (
            <button
              onClick={() => {
                setGoodTakeText(scene.good_take_filename ?? "");
                setEditingGoodTake(true);
              }}
              className={`text-xs font-semibold px-3 py-1.5 rounded-full flex items-center gap-1.5 transition-colors min-w-0 ${
                scene.good_take_filename ? "bg-emerald-500/20 text-emerald-400" : "bg-white/8 text-white/50 hover:bg-white/14"
              }`}
            >
              <SdCardIcon />
              <span className="truncate max-w-[9rem]">{scene.good_take_filename || t("scene.goodTake")}</span>
            </button>
          )
        ) : (
          <span />
        )}
        <Menu
          align="start"
          trigger={
            assignees.length > 0 ? (
              // Overlapping stack, most recent on top — same idea as
              // avatar-stack patterns elsewhere, just built inline since
              // this is the only spot that needs one.
              <div className="flex items-center cursor-pointer" style={{ paddingRight: Math.min(assignees.length - 1, 2) * 14 }}>
                {assignees.slice(0, 3).map((m, i) => (
                  <div key={m.user_id} style={{ marginLeft: i === 0 ? 0 : -14, zIndex: i }}>
                    <Avatar name={m.name} email={m.email} avatarUrl={m.avatar_url} size={28} className="ring-2 ring-[#1c1c1e]" />
                  </div>
                ))}
                {assignees.length > 3 && (
                  <div
                    className="flex items-center justify-center rounded-full bg-white/15 text-[10px] font-semibold text-white/70 ring-2 ring-[#1c1c1e]"
                    style={{ width: 28, height: 28, marginLeft: -14 }}
                  >
                    +{assignees.length - 3}
                  </div>
                )}
              </div>
            ) : (
              <IconButton size={28} className="bg-white/5">
                <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8">
                  <circle cx="12" cy="8" r="4" />
                  <path d="M4 20c0-4 3.6-7 8-7s8 3 8 7" />
                </svg>
              </IconButton>
            )
          }
        >
          {() => (
            <>
              {members.map((m) => {
                const isAssigned = (scene.assignee_ids ?? []).includes(m.user_id);
                return (
                  <MenuItem key={m.user_id} onClick={() => toggleAssignee(m.user_id)}>
                    <span className="flex items-center gap-2">
                      <span
                        className={`flex items-center justify-center w-4 h-4 rounded border shrink-0 ${
                          isAssigned ? "bg-blue-500 border-blue-500" : "border-white/25"
                        }`}
                      >
                        {isAssigned && (
                          <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="white" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round">
                            <path d="M20 6 9 17l-5-5" />
                          </svg>
                        )}
                      </span>
                      {m.name || m.email}
                    </span>
                  </MenuItem>
                );
              })}
            </>
          )}
        </Menu>
        <button
          onClick={toggleNotShot}
          aria-label="Cancel"
          title="Cancel"
          className={`shrink-0 w-7 h-7 rounded-full flex items-center justify-center transition-colors ${
            scene.not_shot ? "bg-red-500/25 text-red-400" : "bg-white/8 text-white/40 hover:bg-red-500/15 hover:text-red-400"
          }`}
        >
          <XIcon />
        </button>
        <button
          onClick={toggleCompleted}
          className={`text-xs font-semibold px-3 py-1.5 rounded-full flex items-center gap-1.5 transition-colors ${
            scene.completed ? "bg-emerald-500/20 text-emerald-400" : "bg-white/8 text-white/60 hover:bg-white/14"
          }`}
        >
          {scene.completed && <CheckIcon />}
          Tick off
        </button>
      </div>
        </>
      )}

      <ShotEditModal
        open={editingShot !== null}
        onClose={() => setEditingShot(null)}
        shot={editingShot}
        onUpdated={(updated) => {
          onChange((d) => ({ ...d, shots: d.shots.map((s) => (s.id === updated.id ? updated : s)) }));
        }}
      />
      </div>
    </div>
  );
}

export function SortableShotRow({ shot, onToggleDone, onEdit }: { shot: Shot; onToggleDone: () => void; onEdit: () => void }) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id: shot.id });
  return (
    <div ref={setNodeRef} style={{ transform: CSS.Translate.toString(transform), transition, opacity: isDragging ? 0.4 : 1 }}>
      <ShotRowContent shot={shot} onToggleDone={onToggleDone} onEdit={onEdit} dragHandleProps={{ attributes, listeners }} />
    </div>
  );
}

/** Plain presentational row, no useSortable of its own - reused as-is for
 * the DragOverlay's floating clone, which must NOT register its own
 * sortable id (dnd-kit doesn't allow two elements claiming the same one). */
export function ShotRowContent({
  shot,
  onToggleDone,
  onEdit,
  dragHandleProps,
}: {
  shot: Shot;
  onToggleDone: () => void;
  onEdit: () => void;
  dragHandleProps?: { attributes: DraggableAttributes; listeners: DraggableSyntheticListeners };
}) {
  const { t } = useLanguage();
  const pinnedImageUrl = usePinnedUrl(shot.image_thumb_url ?? shot.image_url);
  return (
    <div className="flex gap-2 items-center bg-white/[0.03] hover:bg-white/[0.06] rounded-lg p-2 transition-colors">
      {dragHandleProps && (
        <button
          {...dragHandleProps.attributes}
          {...dragHandleProps.listeners}
          className="shrink-0 touch-none text-white/20 hover:text-white/50 cursor-grab active:cursor-grabbing"
        >
          <svg width="12" height="16" viewBox="0 0 12 16" fill="currentColor">
            <circle cx="2" cy="2" r="1.4" /><circle cx="2" cy="8" r="1.4" /><circle cx="2" cy="14" r="1.4" />
            <circle cx="9" cy="2" r="1.4" /><circle cx="9" cy="8" r="1.4" /><circle cx="9" cy="14" r="1.4" />
          </svg>
        </button>
      )}
      <button onClick={onToggleDone} className="shrink-0">
        <span
          className="w-5 h-5 rounded-full border-[1.5px] flex items-center justify-center transition-colors"
          style={{
            borderColor: shot.status === "done" ? "#4caf6d" : "rgba(255,255,255,0.3)",
            backgroundColor: shot.status === "done" ? "#4caf6d" : "transparent",
          }}
        >
          {shot.status === "done" && <CheckIcon />}
        </span>
      </button>
      {pinnedImageUrl ? (
        <AuthImage path={pinnedImageUrl} alt="" className="w-14 h-10 object-cover rounded-md shrink-0 cursor-pointer" />
      ) : (
        <div className="w-14 h-10 rounded-md shrink-0 bg-white/5" />
      )}
      <div className="text-sm min-w-0 flex-1 cursor-pointer" onClick={onEdit}>
        <div className={`truncate ${shot.status === "done" ? "line-through text-white/40" : ""}`}>
          {shot.description || t("shot.noDescription")}
        </div>
        {shot.good_take_filename && <div className="text-xs text-emerald-400">{shot.good_take_filename}</div>}
      </div>
    </div>
  );
}
