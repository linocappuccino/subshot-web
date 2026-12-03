"use client";

// 2026-12-02, Lino: «wieso kann der gast bei der shotlist ansicht nicht wechseln zwischen kachel und listen ansicht??
// so das er das gleiche sieht wie die internen auf der listen ansicht» — the guest's list view: the same columns and
// colours as the team's SceneTable (Cancel / Tick off, green / red rows, every dialogue line, times with the «Zeit fix»
// lock, the live marker on the shooting day), strictly read-only: no clicks on the circles, no editing, no menus.
// Only what the guest page already gets (and already shows on the cards) is shown here.

import { useEffect, useState } from "react";
import { useLanguage } from "@/lib/i18n";
import { liveTableState } from "@/lib/liveTable";
import type { Member, Scene, Shot } from "@/lib/types";
import { TimeFixedLock } from "./TimeFixedLock";

const PRIORITY_COLORS: Record<string, string> = { must: "#d1504f", should: "#e08a3c", optional: "#3d84d8" };

function useMinuteNow(): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), 60000);
    return () => window.clearInterval(id);
  }, []);
  return now;
}

// 2026-12-03, Lino: guests set Tick off / Cancel themselves (only these + dialogue lines) — the circles are buttons
// when the page passes onToggle, otherwise read-only as before
function Circle({ on, kind, label, onToggle }: { on: boolean; kind: "cancel" | "tick"; label: string; onToggle?: () => void }) {
  const red = kind === "cancel";
  const full = red ? "#ef4444" : "#4caf6d";
  const soft = red ? "rgba(239,68,68,0.55)" : "rgba(76,175,109,0.6)";
  const stroke = on ? "white" : red ? "rgba(239,68,68,0.9)" : "rgba(76,175,109,0.95)";
  const dot = (
    <span
      data-guest-status={kind}
      data-on={on ? "1" : "0"}
      title={onToggle ? undefined : label}
      aria-label={onToggle ? undefined : label}
      className="inline-flex w-5 h-5 rounded-full border-[1.5px] items-center justify-center"
      style={{ borderColor: on ? full : soft, backgroundColor: on ? full : "transparent" }}
    >
      <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke={stroke} strokeWidth="3.5" strokeLinecap="round" strokeLinejoin="round">
        <path d={red ? "M18 6 6 18M6 6l12 12" : "M20 6 9 17l-5-5"} />
      </svg>
    </span>
  );
  if (!onToggle) return dot;
  return (
    <button type="button" onClick={onToggle} title={label} aria-label={label} aria-pressed={on} className="inline-flex p-1.5 -m-1.5 rounded-full hover:bg-white/[0.06] transition-colors">
      {dot}
    </button>
  );
}

export function PublicSceneTable({
  scenes,
  displayNumber,
  shotsFor,
  memberById,
  onToggleCompleted,
  onToggleNotShot,
  onToggleDialogue,
}: {
  scenes: Scene[];
  displayNumber: (scene: Scene) => number | undefined;
  shotsFor: (sceneId: string) => Shot[];
  memberById: Map<string, Member>;
  onToggleCompleted?: (scene: Scene) => void;
  onToggleNotShot?: (scene: Scene) => void;
  onToggleDialogue?: (scene: Scene, dialogueId: string, done: boolean) => void;
}) {
  const { t } = useLanguage();
  const now = useMinuteNow();
  const live = liveTableState(scenes, now);
  const nowTime = new Date(now).toLocaleTimeString("de-CH", { hour: "2-digit", minute: "2-digit", timeZone: "Europe/Zurich" });
  return (
    <div data-guest-table className="rounded-xl border border-white/10 bg-[#161616] overflow-x-auto">
      <table className="w-full text-sm min-w-[900px]">
        <thead>
          <tr className="text-left text-[10px] uppercase tracking-wider text-white/40">
            <th className="px-2 py-2.5 w-14">{t("sceneTable.colImage")}</th>
            <th className="px-2 py-2.5 w-12">{t("sceneTable.colNumber")}</th>
            <th className="px-2 xl:px-3 py-2.5 min-w-[130px]">{t("sceneTable.colName")}</th>
            <th className="px-2 xl:px-3 py-2.5">{t("sceneTable.colPriority")}</th>
            <th className="px-2 xl:px-3 py-2.5">{t("sceneTable.colStart")}</th>
            <th className="px-2 xl:px-3 py-2.5">{t("sceneTable.colLocation")}</th>
            <th className="px-2 xl:px-3 py-2.5 min-w-[150px]">{t("sceneTable.colDescription")}</th>
            <th className="px-2 xl:px-3 py-2.5 min-w-[180px]">{t("sceneTable.colDialogue")}</th>
            <th className="px-2 xl:px-3 py-2.5">{t("sceneTable.colAssignee")}</th>
            <th className="px-2 py-2.5 text-center">{t("sceneTable.colShots")}</th>
            <th className="px-2 py-2.5 text-center w-16 whitespace-nowrap">{t("sceneTable.colCancel")}</th>
            <th className="px-2 py-2.5 text-center w-16 whitespace-nowrap">{t("sceneTable.colTickOff")}</th>
          </tr>
        </thead>
        <tbody>
          {scenes.map((scene) => {
            const isLive = live.activeId === scene.id;
            const color = scene.priority ? PRIORITY_COLORS[scene.priority] : "#7a7a7a";
            const dialogues = [...(scene.dialogues ?? [])].sort((a, b) => a.sort_order - b.sort_order);
            const names = (scene.assignee_ids ?? []).map((id) => memberById.get(id)).filter(Boolean).map((m) => m!.name || m!.email);
            const img = scene.image_thumb_url ?? scene.image_url;
            return [
              live.lineBeforeId === scene.id ? (
                <tr key={`${scene.id}-now`} data-now-line aria-hidden>
                  <td colSpan={12} className="p-0">
                    <div className="relative flex items-center gap-2 py-1">
                      <span className="shrink-0 ml-2 px-2 py-0.5 rounded-full bg-blue-600 text-white text-[11px] font-semibold whitespace-nowrap">
                        {t("sceneTable.nowLine", { time: nowTime, n: live.nextInMin })}
                      </span>
                      <span className="h-0.5 flex-1 bg-blue-500" />
                    </div>
                  </td>
                </tr>
              ) : null,
              <tr
                key={scene.id}
                data-guest-row={scene.id}
                className={`border-t border-white/6 align-top ${scene.not_shot ? "bg-red-500/[0.16]" : scene.completed ? "bg-emerald-500/[0.18]" : isLive ? "bg-blue-500/[0.16] shadow-[inset_3px_0_0_0_#3b82f6]" : ""}`}
              >
                <td className="px-2 py-2.5">
                  {img ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={img} alt="" className="w-11 h-11 object-cover rounded-lg" />
                  ) : (
                    <div className="w-11 h-11 rounded-lg bg-white/5" />
                  )}
                </td>
                <td className="px-2 py-2.5">
                  <span className="inline-flex min-w-[22px] h-[22px] px-1.5 rounded-full items-center justify-center text-[11px] font-bold text-white" style={{ backgroundColor: color }}>
                    {displayNumber(scene) ?? `${scene.number}${scene.letter ?? ""}`}
                  </span>
                </td>
                <td className="px-2 xl:px-3 py-2.5 font-medium max-w-[200px] break-words">
                  <span className={scene.not_shot ? "line-through text-white/50" : undefined}>
                    {scene.is_project_info ? t("sceneTable.projectInfo") : scene.name || t("sceneTable.unnamedScene")}
                  </span>
                  {isLive && (
                    <span data-live-scene className="mt-1 block w-fit px-2 py-0.5 rounded-full bg-blue-600 text-white text-[11px] font-semibold whitespace-nowrap">
                      {t("sceneTable.liveRunning", { n: live.leftMin })}
                    </span>
                  )}
                </td>
                <td className="px-2 xl:px-3 py-2.5">
                  {scene.priority ? (
                    <span className="inline-block px-2 py-0.5 rounded-full text-[11px] font-semibold text-white" style={{ backgroundColor: color }}>
                      {t(`priority.${scene.priority}` as const)}
                    </span>
                  ) : (
                    <span className="text-white/25">—</span>
                  )}
                </td>
                <td className="px-2 xl:px-3 py-2.5 text-white/70 whitespace-nowrap">
                  {scene.scheduled_at ? (
                    <>
                      {new Date(scene.scheduled_at).toLocaleString("de-CH", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit", timeZone: "Europe/Zurich" })}
                      <TimeFixedLock fixed={scene.time_fixed} className="ml-1" />
                      {scene.duration_minutes ? (
                        <>
                          <br />
                          {t("sceneTable.minutesShort", { count: scene.duration_minutes })}
                        </>
                      ) : null}
                    </>
                  ) : (
                    <span className="text-white/25">—</span>
                  )}
                </td>
                <td className="px-2 xl:px-3 py-2.5 text-white/70 max-w-[180px] break-words [overflow-wrap:anywhere]">{scene.location_address || <span className="text-white/25">—</span>}</td>
                <td className="px-2 xl:px-3 py-2.5 text-white/70 whitespace-pre-wrap break-words [overflow-wrap:anywhere] max-w-[360px]">{scene.description || <span className="text-white/25">—</span>}</td>
                <td className="px-2 xl:px-3 py-2.5 max-w-[420px] break-words [overflow-wrap:anywhere]">
                  {scene.dialogue && <div className="italic text-white/50 mb-1">„{scene.dialogue}“</div>}
                  {dialogues.length > 0 ? (
                    <ul className="space-y-1">
                      {dialogues.map((d) => (
                        <li key={d.id} className="flex items-start gap-1.5">
                          {onToggleDialogue && (
                            <button
                              type="button"
                              data-guest-dialogue={d.id}
                              data-done={d.done ? "1" : "0"}
                              onClick={() => onToggleDialogue(scene, d.id, d.done)}
                              aria-pressed={d.done}
                              className="shrink-0 mt-0.5 p-1 -m-1 rounded-full hover:bg-white/[0.06]"
                            >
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
                          )}
                          <span className={`text-xs whitespace-pre-line ${d.done ? "line-through text-white/35" : "text-white/70"}`}>{d.text}</span>
                        </li>
                      ))}
                    </ul>
                  ) : !scene.dialogue ? (
                    <span className="text-white/25">—</span>
                  ) : null}
                </td>
                <td className="px-2 xl:px-3 py-2.5 text-white/70 text-xs">{names.length ? names.join(", ") : <span className="text-white/25">—</span>}</td>
                <td className="px-2 py-2.5 text-center text-white/60">{scene.is_intermediate_step ? "—" : shotsFor(scene.id).length}</td>
                <td className="px-2 py-2.5 text-center">
                  <Circle on={!!scene.not_shot} kind="cancel" label={t("sceneTable.cancelHint")} onToggle={onToggleNotShot && !scene.is_project_info ? () => onToggleNotShot(scene) : undefined} />
                </td>
                <td className="px-2 py-2.5 text-center">
                  <Circle on={!!scene.completed} kind="tick" label={t("sceneTable.tickOffHint")} onToggle={onToggleCompleted && !scene.is_project_info ? () => onToggleCompleted(scene) : undefined} />
                </td>
              </tr>,
            ];
          })}
        </tbody>
      </table>
    </div>
  );
}
