"use client";

import { useEffect, useState } from "react";
import { useDroppable } from "@dnd-kit/core";
import { SortableContext, verticalListSortingStrategy, useSortable } from "@dnd-kit/sortable";
import { useApi } from "@/lib/useApi";
import { ApiError } from "@/lib/api";
import { PRIORITY_COLORS, type Member, type Scene, type Shot } from "@/lib/types";
import { useLanguage } from "@/lib/i18n";
import { googleMapsUrl } from "./SceneCard";
import { ColorBadge, Pill } from "./ui/Badge";
import { Avatar } from "./ui/Avatar";
import { AuthImage } from "./AuthImage";
import { usePinnedUrl } from "./ReferenceVideoBlock";
import { useToast } from "./ui/Toast";
import { Menu, MenuItem } from "./ui/Menu";
import { IconButton } from "./ui/Button";
import { useSceneWeather, weatherLabel, weatherTitle } from "@/lib/sceneWeather";
import { liveTableState } from "@/lib/liveTable";
import { TimeFixedLock } from "./TimeFixedLock";

/** Full-detail alternative to the card grid — every field the card shows
 * (image, description, dialogue lines, good-take, location, ...) still
 * shown, just as one wide row per scene instead of a tile, for scanning a
 * long shot list without scrolling past photos. Rows are drag-sortable the
 * same way the card grid is.
 *
 * No DndContext/sensors here — a scene needs to be draggable from one
 * section's table straight into another's (or into/out of the card grid,
 * since both views share the same underlying scenes), which needs dnd-kit's
 * "multiple containers" pattern: one shared DndContext up on the page,
 * every section just contributes its own SortableContext. An own DndContext
 * here used to swallow every drag before it could ever reach the page-level
 * handler — the exact bug that made cross-section drag impossible in the
 * table view (see project memory). */
// 2026-12-01, Lino («läuft sichtbar was mit, das man sieht, wo man zeitlich liegt?» → «Ja, mit Jetzt-Linie»): on the
// shooting day the list marks the scene that should be running by its planned time (blue, «läuft · noch X Min.»)
// and, between scenes, a «Jetzt» line above the next one. Same planned times as the cards' pulse (scheduled_at +
// duration); ticked-off / cancelled scenes keep their green / red and never count as running.
function useMinuteNow(): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), 60000);
    return () => window.clearInterval(id);
  }, []);
  return now;
}

export function SceneTable({
  scenes,
  sceneNumberById,
  shotsFor,
  members,
  onEditScene,
  onDeleteScene,
  onDuplicateScene,
  onChange,
  sectionId,
  insertionIndicator,
}: {
  scenes: Scene[];
  /** Position-in-section count, 1..N — see sceneNumberBySectionId's own
   * doc comment in page.tsx. */
  sceneNumberById: Map<string, number>;
  shotsFor: (sceneId: string) => Shot[];
  members: Member[];
  onEditScene: (scene: Scene) => void;
  onDeleteScene: (scene: Scene) => void;
  onDuplicateScene?: (scene: Scene) => void;
  onChange: (updater: (d: { scenes: Scene[]; shots: Shot[] }) => { scenes: Scene[]; shots: Shot[] }) => void;
  /** Undefined for the "Ohne Abschnitt" bucket, same convention as
   * SectionBlock's own `section` prop. */
  sectionId?: string | null;
  insertionIndicator?: { targetId: string; edge: "left" | "right" | "top" | "bottom" } | null;
}) {
  const api = useApi();
  const toast = useToast();
  const { t } = useLanguage();
  const now = useMinuteNow();
  const live = liveTableState(scenes, now);

  async function toggleCompleted(scene: Scene) {
    try {
      const updated = await api.patchScene(scene.id, { completed: !scene.completed, not_shot: false });
      onChange((d) => ({ ...d, scenes: d.scenes.map((s) => (s.id === updated.id ? updated : s)) }));
    } catch (e) {
      toast.showError(e instanceof ApiError ? e.message : t("sceneTable.toggleFailed"));
    }
  }

  // 2026-09-16 — table-view equivalent of SceneCard's toggleNotShot, same
  // web-parity reasoning: always sets completed alongside not_shot so the
  // pipeline workflow (im-Kasten-based) isn't blocked by a scene that was
  // never actually shot.
  async function toggleNotShot(scene: Scene) {
    try {
      const nextNotShot = !scene.not_shot;
      const updated = await api.patchScene(scene.id, { not_shot: nextNotShot, completed: nextNotShot });
      onChange((d) => ({ ...d, scenes: d.scenes.map((s) => (s.id === updated.id ? updated : s)) }));
    } catch (e) {
      toast.showError(e instanceof ApiError ? e.message : t("sceneTable.toggleFailed"));
    }
  }

  async function toggleDialogueLine(scene: Scene, dialogueId: string, done: boolean) {
    onChange((d) => ({
      ...d,
      scenes: d.scenes.map((s) =>
        s.id === scene.id ? { ...s, dialogues: s.dialogues.map((x) => (x.id === dialogueId ? { ...x, done: !done } : x)) } : s
      ),
    }));
    try {
      await api.patchDialogue(dialogueId, { done: !done });
    } catch (e) {
      toast.showError(e instanceof ApiError ? e.message : t("sceneTable.toggleFailed"));
    }
  }

  return (
    <div className="overflow-x-auto rounded-2xl border border-white/8 mb-2">
      {/* min-w on the table (not just w-full) so text-heavy columns below
          get real breathing room instead of being squeezed down to fit the
          viewport — the outer overflow-x-auto above picks up the slack with
          a horizontal scrollbar on narrower screens instead. */}
      <table className="w-full min-w-[1200px] text-sm border-collapse">
        <thead>
          <tr className="bg-white/[0.04] text-left text-[11px] font-semibold text-white/40 uppercase tracking-wide">
            <th className="w-6" />
            <th className="px-3 py-2.5 w-16">{t("sceneTable.colImage")}</th>
            <th className="px-3 py-2.5 w-16">{t("sceneTable.colNumber")}</th>
            <th className="px-3 py-2.5 min-w-[140px]">{t("sceneTable.colName")}</th>
            <th className="px-3 py-2.5 min-w-[90px]">{t("sceneTable.colPriority")}</th>
            <th className="px-3 py-2.5 min-w-[110px]">{t("sceneTable.colStart")}</th>
            <th className="px-3 py-2.5 min-w-[150px]">{t("sceneTable.colLocation")}</th>
            <th className="px-3 py-2.5 min-w-[220px]">{t("sceneTable.colDescription")}</th>
            <th className="px-3 py-2.5 min-w-[260px]">{t("sceneTable.colDialogue")}</th>
            <th className="px-3 py-2.5 min-w-[110px]">{t("scene.goodTake")}</th>
            <th className="px-3 py-2.5 min-w-[110px]">{t("sceneTable.colAssignee")}</th>
            <th className="px-3 py-2.5 text-center w-16">{t("sceneTable.colShots")}</th>
            {/* 2026-12-01, Lino: «woher soll man wissen welcher kreis was ist?» — two own columns, one circle each */}
            <th className="px-2 py-2.5 text-center w-16 whitespace-nowrap">{t("sceneTable.colCancel")}</th>
            <th className="px-2 py-2.5 text-center w-16 whitespace-nowrap">{t("sceneTable.colTickOff")}</th>
            <th className="w-10" />
          </tr>
        </thead>
        <SortableContext items={scenes.map((s) => s.id)} strategy={verticalListSortingStrategy}>
          <tbody>
            {scenes.map((scene) => (
              <SceneRowWithLine key={scene.id} line={live.lineBeforeId === scene.id ? live.nextInMin : null} now={now}>
              <SceneRow
                live={live.activeId === scene.id ? live.leftMin : null}
                key={scene.id}
                scene={scene}
                displayNumber={sceneNumberById.get(scene.id)}
                shots={shotsFor(scene.id)}
                members={members}
                onEditScene={onEditScene}
                onDeleteScene={onDeleteScene}
                onDuplicateScene={onDuplicateScene}
                onToggleCompleted={toggleCompleted}
                onToggleNotShot={toggleNotShot}
                onToggleDialogue={toggleDialogueLine}
                insertionEdge={insertionIndicator?.targetId === scene.id ? insertionIndicator.edge : null}
              />
              </SceneRowWithLine>
            ))}
            {/* Table equivalent of the grid's SectionDropZone — makes an
                empty section (or dropping past the last row) a valid target
                for a cross-section drag, same "section-drop:{id}" id the
                page-level handler already decodes. */}
            <TableDropZone sectionId={sectionId ?? null} insertionIndicator={insertionIndicator} />
          </tbody>
        </SortableContext>
      </table>
    </div>
  );
}

function SceneRowWithLine({ line, now, children }: { line: number | null; now: number; children: React.ReactNode }) {
  const { t } = useLanguage();
  if (line == null) return <>{children}</>;
  const time = new Date(now).toLocaleTimeString("de-CH", { hour: "2-digit", minute: "2-digit", timeZone: "Europe/Zurich" });
  return (
    <>
      <tr data-now-line aria-hidden>
        <td colSpan={15} className="p-0">
          <div className="relative flex items-center gap-2 py-1">
            <span className="shrink-0 ml-2 px-2 py-0.5 rounded-full bg-blue-600 text-white text-[11px] font-semibold whitespace-nowrap">
              {t("sceneTable.nowLine", { time, n: line })}
            </span>
            <span className="h-0.5 flex-1 bg-blue-500" />
          </div>
        </td>
      </tr>
      {children}
    </>
  );
}

function TableDropZone({ sectionId, insertionIndicator }: { sectionId: string | null; insertionIndicator?: { targetId: string } | null }) {
  const { setNodeRef } = useDroppable({ id: `section-drop:${sectionId ?? ""}`, data: { sectionId } });
  const active = insertionIndicator?.targetId === `section-drop:${sectionId ?? ""}`;
  return (
    <tr ref={setNodeRef}>
      <td colSpan={15} className={`h-11 border-2 border-dashed transition-colors ${active ? "border-blue-500 bg-blue-500/10" : "border-transparent"}`} />
    </tr>
  );
}

function SceneRow({
  live,
  scene,
  displayNumber,
  shots,
  members,
  onEditScene,
  onDeleteScene,
  onDuplicateScene,
  onToggleCompleted,
  onToggleNotShot,
  onToggleDialogue,
  insertionEdge,
}: {
  /** minutes left when this is the scene that should be running now (shooting day), else null */
  live?: number | null;
  scene: Scene;
  displayNumber?: number;
  shots: Shot[];
  members: Member[];
  onEditScene: (scene: Scene) => void;
  onDeleteScene: (scene: Scene) => void;
  onDuplicateScene?: (scene: Scene) => void;
  onToggleCompleted: (scene: Scene) => void;
  onToggleNotShot: (scene: Scene) => void;
  onToggleDialogue: (scene: Scene, dialogueId: string, done: boolean) => void;
  /** Notion-style insertion indicator, table equivalent of
   * SortableSceneCard's left/right line — a row is a horizontal strip, so
   * top/bottom is the meaningful edge here instead. */
  insertionEdge?: "left" | "right" | "top" | "bottom" | null;
}) {
  // See SortableSceneCard's comment on the same pattern — transform/transition
  // deliberately dropped so dnd-kit's own rectSortingStrategy reflow can't
  // fight the insertion-line indicator.
  const { t } = useLanguage();
  // Same fix as SceneCard's tile view — pin by path so the 12s live-update
  // poll's freshly re-signed image_url doesn't flicker/reload this thumbnail.
  const pinnedImageUrl = usePinnedUrl(scene.image_thumb_url ?? scene.image_url);
  const { attributes, listeners, setNodeRef, isDragging } = useSortable({ id: scene.id, data: { sectionId: scene.section_id ?? null } });
  const color = PRIORITY_COLORS[scene.priority ?? "none"];
  // 2026-07-14: read-only display of possibly several assignees — editing
  // happens in SceneEditModal's own multi-select, this row just lists them.
  const assignees = members.filter((m) => (scene.assignee_ids ?? []).includes(m.user_id));
  const dialogues = [...scene.dialogues].sort((a, b) => a.sort_order - b.sort_order);

  return (
    <tr
      ref={setNodeRef}
      style={{ opacity: isDragging ? 0.4 : 1 }}
      data-scene-row={scene.id}
      className={`relative border-t border-white/6 transition-colors hover:bg-white/[0.05] align-top ${scene.not_shot ? "bg-red-500/[0.16]" : scene.completed ? "bg-emerald-500/[0.18]" : live != null ? "bg-blue-500/[0.16] shadow-[inset_3px_0_0_0_#3b82f6]" : ""} ${
        insertionEdge === "top" ? "shadow-[inset_0_2px_0_0_#3b82f6]" : insertionEdge === "bottom" ? "shadow-[inset_0_-2px_0_0_#3b82f6]" : ""
      }`}
    >
      <td className="pl-2 pt-3">
        <button
          {...attributes}
          {...listeners}
          className="touch-none text-white/20 hover:text-white/50 cursor-grab active:cursor-grabbing"
          aria-label={t("sceneTable.dragSceneAria")}
        >
          <svg width="12" height="16" viewBox="0 0 12 16" fill="currentColor">
            <circle cx="2" cy="2" r="1.4" /><circle cx="2" cy="8" r="1.4" /><circle cx="2" cy="14" r="1.4" />
            <circle cx="9" cy="2" r="1.4" /><circle cx="9" cy="8" r="1.4" /><circle cx="9" cy="14" r="1.4" />
          </svg>
        </button>
      </td>
      <td className="px-3 py-2.5 cursor-pointer" onClick={() => onEditScene(scene)}>
        {pinnedImageUrl ? (
          <AuthImage path={pinnedImageUrl} alt="" className="w-11 h-11 object-cover rounded-lg" />
        ) : (
          <div className="w-11 h-11 rounded-lg bg-white/5" />
        )}
      </td>
      <td className="px-3 py-2.5 cursor-pointer" onClick={() => onEditScene(scene)}>
        <ColorBadge label={displayNumber != null ? String(displayNumber) : `${scene.number}${scene.letter ?? ""}`} color={color} />
      </td>
      <td className="px-3 py-2.5 font-medium cursor-pointer max-w-[160px]" onClick={() => onEditScene(scene)}>
        <span className={scene.not_shot ? "line-through text-white/50" : undefined}>
          {scene.is_project_info ? t("sceneTable.projectInfo") : scene.name || t("sceneTable.unnamedScene")}
        </span>
        {live != null && (
          <span data-live-scene className="mt-1 block w-fit px-2 py-0.5 rounded-full bg-blue-600 text-white text-[11px] font-semibold whitespace-nowrap">
            {t("sceneTable.liveRunning", { n: live })}
          </span>
        )}
      </td>
      <td className="px-3 py-2.5 cursor-pointer" onClick={() => onEditScene(scene)}>
        {scene.priority ? <ColorBadge label={t(`priority.${scene.priority}` as const)} color={color} /> : <span className="text-white/25">—</span>}
      </td>
      <td className="px-3 py-2.5 text-white/70 whitespace-nowrap cursor-pointer" onClick={() => onEditScene(scene)}>
        {scene.scheduled_at ? (
          <>
            {new Date(scene.scheduled_at).toLocaleString("de-CH", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" })}
            <TimeFixedLock fixed={scene.time_fixed} className="ml-1" />
            {scene.duration_minutes ? (
              <>
                <br />
                {t("sceneTable.minutesShort", { count: scene.duration_minutes })}
              </>
            ) : null}
            {/* 2026-10-12 — weather at the scene's start and place */}
            <SceneWeatherLine sceneId={scene.id} />
          </>
        ) : (
          <span className="text-white/25">—</span>
        )}
      </td>
      <td className="px-3 py-2.5 text-white/60">
        {scene.location_address ? (
          <a href={googleMapsUrl(scene)} target="_blank" rel="noopener noreferrer" className="hover:text-white hover:underline">
            {scene.location_address}
          </a>
        ) : (
          <span className="text-white/25 cursor-pointer" onClick={() => onEditScene(scene)}>
            —
          </span>
        )}
      </td>
      {/* 2026-07-19, Lino: Zeilenumbrüche in der Beschreibung (aus einer
          Idee mit Zeilenumbrüchen im Fliesstext übernommen) sollen auch in
          der Vorschau/Tabelle sichtbar bleiben — ohne whitespace-pre-wrap
          kollabiert eine <td> jedes "\n" stillschweigend zu einem Leerzeichen. */}
      <td className="px-3 py-2.5 text-white/70 cursor-pointer whitespace-pre-wrap" onClick={() => onEditScene(scene)}>
        {scene.description || <span className="text-white/25">—</span>}
      </td>
      <td className="px-3 py-2.5">
        {scene.dialogue && <div className="italic text-white/50 mb-1">„{scene.dialogue}“</div>}
        {dialogues.length > 0 ? (
          <ul className="space-y-1">
            {dialogues.map((d) => (
              <li key={d.id} className="flex items-start gap-1.5">
                <button onClick={() => onToggleDialogue(scene, d.id, d.done)} className="shrink-0 mt-0.5">
                  <span
                    className="w-3.5 h-3.5 rounded-full border-[1.5px] flex items-center justify-center"
                    style={{ borderColor: d.done ? "#4caf6d" : "rgba(255,255,255,0.3)", backgroundColor: d.done ? "#4caf6d" : "transparent" }}
                  >
                    {d.done && (
                      <svg width="8" height="8" viewBox="0 0 24 24" fill="none" stroke="white" strokeWidth="4" strokeLinecap="round" strokeLinejoin="round">
                        <path d="M20 6 9 17l-5-5" />
                      </svg>
                    )}
                  </span>
                </button>
                <span className={`text-xs whitespace-pre-line ${d.done ? "line-through text-white/35" : "text-white/70"}`}>{d.text}</span>
              </li>
            ))}
          </ul>
        ) : (
          !scene.dialogue && <span className="text-white/25">—</span>
        )}
      </td>
      <td className="px-3 py-2.5 cursor-pointer" onClick={() => onEditScene(scene)}>
        {scene.good_take_filename ? (
          <Pill tone="good">{scene.good_take_filename}</Pill>
        ) : (
          <span className="text-white/25">—</span>
        )}
      </td>
      <td className="px-3 py-2.5 cursor-pointer" onClick={() => onEditScene(scene)}>
        {assignees.length > 0 ? (
          <div className="flex flex-col gap-1">
            {assignees.map((a) => (
              <div key={a.user_id} className="flex items-center gap-1.5">
                <Avatar name={a.name} email={a.email} avatarUrl={a.avatar_url} size={20} />
                <span className="text-xs text-white/60 max-w-[90px]">{a.name || a.email}</span>
              </div>
            ))}
          </div>
        ) : (
          <span className="text-white/25">—</span>
        )}
      </td>
      <td className="px-3 py-2.5 text-center text-white/60 cursor-pointer" onClick={() => onEditScene(scene)}>
        {scene.is_intermediate_step ? "—" : shots.length}
      </td>
      <td className="px-2 py-2.5">
        <div className="flex items-center justify-center">
          <button
            onClick={(e) => {
              e.stopPropagation();
              onToggleNotShot(scene);
            }}
            data-scene-cancel
            aria-label={t("sceneTable.cancelHint")}
            title={t("sceneTable.cancelHint")}
          >
            <span
              className="inline-flex w-5 h-5 rounded-full border-[1.5px] items-center justify-center transition-colors"
              style={{
                borderColor: scene.not_shot ? "#ef4444" : "rgba(239,68,68,0.55)",
                backgroundColor: scene.not_shot ? "#ef4444" : "transparent",
              }}
            >
              {/* the empty circle shows a faint ✕ so it reads as «Cancel», not as a second tick box */}
              {(
                <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke={scene.not_shot ? "white" : "rgba(239,68,68,0.9)"} strokeWidth="3.5" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M18 6 6 18M6 6l12 12" />
                </svg>
              )}
            </span>
          </button>
        </div>
      </td>
      <td className="px-2 py-2.5">
        <div className="flex items-center justify-center">
          <button
            onClick={(e) => {
              e.stopPropagation();
              onToggleCompleted(scene);
            }}
            data-scene-tickoff
            aria-label={t("sceneTable.tickOffHint")}
            title={t("sceneTable.tickOffHint")}
          >
            <span
              className="inline-flex w-5 h-5 rounded-full border-[1.5px] items-center justify-center transition-colors"
              style={{
                borderColor: scene.completed ? "#4caf6d" : "rgba(76,175,109,0.6)",
                backgroundColor: scene.completed ? "#4caf6d" : "transparent",
              }}
            >
              {(
                <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke={scene.completed ? "white" : "rgba(76,175,109,0.95)"} strokeWidth="3.5" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M20 6 9 17l-5-5" />
                </svg>
              )}
            </span>
          </button>
        </div>
      </td>
      <td className="px-1 py-2.5 text-center">
        <Menu
          trigger={
            <IconButton size={28}>
              <svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor">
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
                  onEditScene(scene);
                  close();
                }}
              >
                {t("sceneTable.edit")}
              </MenuItem>
              {onDuplicateScene && (
                <MenuItem
                  onClick={() => {
                    onDuplicateScene(scene);
                    close();
                  }}
                >
                  {t("sceneTable.duplicate")}
                </MenuItem>
              )}
              <MenuItem
                danger
                onClick={() => {
                  onDeleteScene(scene);
                  close();
                }}
              >
                {t("common.delete")}
              </MenuItem>
            </>
          )}
        </Menu>
      </td>
    </tr>
  );
}


function SceneWeatherLine({ sceneId }: { sceneId: string }) {
  const { t } = useLanguage();
  const w = useSceneWeather(sceneId);
  if (!w) return null;
  return (
    <>
      <br />
      <span className="tabular-nums text-white/60" title={weatherTitle(w, t("weather.rain"), t("weather.wind"))}>
        {weatherLabel(w)}
      </span>
    </>
  );
}
