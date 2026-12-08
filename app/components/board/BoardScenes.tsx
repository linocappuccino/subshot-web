"use client";

/* 2026-10-09, Lino: "Szenen" like Apple Freeform — zoom/pan to an area,
 * save it under a name; the saved scenes sit at the bottom of the screen,
 * and a click flies the board back to exactly that spot.
 * A scene stores the board area that was on screen (world coordinates), so
 * it frames the same area on any screen size. Its thumbnail is a live
 * miniature of that area (it stays current when the board changes). */

import { useEffect, useMemo, useRef, useState } from "react";
import { useLanguage } from "@/lib/i18n";
import { ConfirmDialog } from "../ui/ConfirmDialog";
import {
  STICKY_STYLES,
  MB_HEADER,
  MB_PAD,
  hiddenElementIds,
  mbInnerH,
  mbInnerW,
  moodboardItems,
  mosaicBoxes,
  type BoardElement,
  type BoardView,
} from "@/lib/board";
import { strokePath } from "./BoardElementView";
import { useSceneReorder } from "./useSceneReorder";

const THUMB_H = 56;

function Thumb({ view, elements }: { view: BoardView; elements: BoardElement[] }) {
  const shown = useMemo(() => {
    const hidden = hiddenElementIds(elements);
    const pad = Math.max(view.w, view.h) * 0.05;
    return elements
      .filter((el) => !hidden.has(el.id))
      .filter((el) => el.x < view.x + view.w + pad && el.x + el.w > view.x - pad && el.y < view.y + view.h + pad && el.y + el.h > view.y - pad)
      .sort((a, b) => a.z - b.z);
  }, [elements, view]);
  const w = Math.round(Math.min(150, Math.max(THUMB_H * 0.75, (THUMB_H * view.w) / view.h)));
  return (
    <svg width={w} height={THUMB_H} viewBox={`${view.x} ${view.y} ${view.w} ${view.h}`} preserveAspectRatio="xMidYMid slice" className="block rounded-md bg-[#141415]">
      {shown.map((el) => (
        <ThumbEl key={el.id} el={el} />
      ))}
    </svg>
  );
}

export function ThumbEl({ el }: { el: BoardElement }) {
  const r = Math.min(10, el.w / 10);
  const card = <rect x={el.x} y={el.y} width={el.w} height={el.h} rx={r} fill="#232325" />;
  switch (el.type) {
    case "image":
      return el.thumb_src || el.src ? (
        <image href={el.thumb_src || el.src || ""} x={el.x} y={el.y} width={el.w} height={el.h} preserveAspectRatio="xMidYMid slice" />
      ) : card;
    case "video":
      return el.thumb_src ? <image href={el.thumb_src} x={el.x} y={el.y} width={el.w} height={el.h} preserveAspectRatio="xMidYMid slice" /> : card;
    case "scene": {
      const imgH = el.image_src ? Math.min(el.h * 0.7, (el.w - 24) / Math.min(3, Math.max(0.5, el.image_ratio ?? 16 / 9))) : 0;
      return (
        <g>
          {card}
          {el.image_src && (
            <image href={el.image_thumb_src || el.image_src} x={el.x + 12} y={el.y + 48} width={el.w - 24} height={imgH} preserveAspectRatio="xMidYMid slice" />
          )}
        </g>
      );
    }
    case "moodboard": {
      const items = moodboardItems(el);
      if (!el.row_h || !items.length) return card;
      const { boxes } = mosaicBoxes(items, mbInnerW(el.w), mbInnerH(el.h), el.row_h);
      const ox = el.x + 1 + MB_PAD;
      const oy = el.y + 1 + MB_PAD + MB_HEADER;
      const byId = new Map(items.map((it) => [it.id, it]));
      return (
        <g>
          {card}
          {boxes.map((b) => {
            const it = byId.get(b.id);
            const src = it?.thumb_src || it?.src;
            return src ? (
              <image key={b.id} href={src} x={ox + b.x} y={oy + b.y} width={b.w} height={b.h} preserveAspectRatio="xMidYMid slice" />
            ) : (
              <rect key={b.id} x={ox + b.x} y={oy + b.y} width={b.w} height={b.h} fill="#333" />
            );
          })}
        </g>
      );
    }
    case "sticky":
      return <rect x={el.x} y={el.y} width={el.w} height={el.h} fill={STICKY_STYLES[el.color]?.paper ?? "#fff383"} />;
    case "color":
      return <rect x={el.x} y={el.y} width={el.w} height={el.h} rx={r} fill={el.hex} />;
    case "palette":
      return (
        <g>
          {card}
          {el.colors.map((c, i) => (
            <rect key={i} x={el.x + (el.w / Math.max(1, el.colors.length)) * i} y={el.y} width={el.w / Math.max(1, el.colors.length)} height={el.h * 0.7} fill={c} />
          ))}
        </g>
      );
    case "location":
      return (
        <g>
          {card}
          <rect x={el.x} y={el.y} width={el.w} height={(el.w * 34) / 64} fill="#e8e4dc" />
        </g>
      );
    case "drawing":
      return <path transform={`translate(${el.x} ${el.y})`} d={strokePath(el.points)} fill="none" stroke={el.color} strokeWidth={el.stroke_width} strokeLinecap="round" strokeLinejoin="round" />;
    case "text":
      return (
        <g>
          {[0, 1, 2].filter((i) => (i + 1) * 22 < el.h + 10).map((i) => (
            <rect key={i} x={el.x} y={el.y + 6 + i * 22} width={el.w * (i === 2 ? 0.55 : 0.9)} height={9} rx={4} fill="#ffffff55" />
          ))}
        </g>
      );
    case "placeholder":
      return <rect x={el.x} y={el.y} width={el.w} height={el.h} rx={r} fill="#ffffff08" stroke="#ffffff40" strokeWidth={Math.max(2, el.w / 80)} strokeDasharray={`${Math.max(6, el.w / 20)} ${Math.max(4, el.w / 30)}`} />;
    case "group":
      return el.collapsed ? card : <rect x={el.x} y={el.y} width={el.w} height={el.h} rx={r} fill="#ffffff08" stroke="#ffffff30" strokeWidth={2} />;
    default:
      return card;
  }
}

export function BoardScenesBar({
  views,
  elements,
  editable,
  activeId,
  onCapture,
  onRename,
  onDelete,
  onReorder,
  onGo,
}: {
  views: BoardView[];
  elements: BoardElement[];
  editable: boolean;
  activeId: string | null;
  onCapture: (name: string) => void;
  onRename: (id: string, name: string) => void;
  onDelete: (id: string) => void;
  onReorder: (ids: string[]) => void;
  onGo: (view: BoardView) => void;
}) {
  const { t } = useLanguage();
  const [naming, setNaming] = useState<string | null>(null);
  const [renaming, setRenaming] = useState<{ id: string; name: string } | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  // 2026-11-29 (Lino) — a scene is only deleted after a question (the × sat right on the thumbnail)
  const [confirmDelete, setConfirmDelete] = useState<BoardView | null>(null);
  // 2026-11-29 (Lino, iPhone: «die Szenen-Auswahl unten ist so unbrauchbar») — on a phone the strip becomes one button
  // «Szenen (n)» that opens a sheet with a real list; tablets / desktop keep the strip
  const [phone, setPhone] = useState(false);
  useEffect(() => {
    const mq = window.matchMedia("(max-width: 639px)");
    const on = () => setPhone(mq.matches);
    on();
    mq.addEventListener("change", on);
    return () => mq.removeEventListener("change", on);
  }, []);
  // 2026-11-27, Lino: «warum ist unten bei der scene creation … ein horizontaler scrollbalken??» — the strip
  // still scrolls (swipe, trackpad, mouse wheel), but without a scrollbar; a soft fade + arrow shows that
  // more scenes are hidden on that side, nothing when everything fits
  const stripRef = useRef<HTMLDivElement>(null);
  const [more, setMore] = useState({ left: false, right: false });
  const measure = () => {
    const s = stripRef.current;
    if (!s) return;
    const left = s.scrollLeft > 1;
    const right = s.scrollLeft + s.clientWidth < s.scrollWidth - 1;
    setMore((m) => (m.left === left && m.right === right ? m : { left, right }));
  };
  useEffect(() => {
    const s = stripRef.current;
    if (!s) return;
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(s);
    if (s.firstElementChild) ro.observe(s.firstElementChild);
    return () => ro.disconnect();
  }, [views.length]);
  const reorder = useSceneReorder({ ids: views.map((v) => v.id), enabled: editable && !phone && !renaming, holdMs: 300, attr: "data-scene-id", rowRef: stripRef, onReorder });
  // (the delete × used to stick out 6 px past the last scene → the strip always overflowed and showed a scrollbar)
  // the active scene stays in sight
  useEffect(() => {
    const s = stripRef.current;
    const el = activeId ? s?.querySelector<HTMLElement>(`[data-scene-id="${CSS.escape(activeId)}"]`) : null;
    if (s && el) {
      const l = el.offsetLeft - s.offsetLeft;
      if (l < s.scrollLeft) s.scrollTo({ left: l, behavior: "smooth" });
      else if (l + el.offsetWidth > s.scrollLeft + s.clientWidth) s.scrollTo({ left: l + el.offsetWidth - s.clientWidth, behavior: "smooth" });
    }
  }, [activeId]);
  const page = (dir: 1 | -1) => stripRef.current?.scrollBy({ left: dir * Math.max(120, stripRef.current.clientWidth * 0.8), behavior: "smooth" });
  // the name is selected once when the field opens (typing replaces it)
  const open = naming !== null ? "new" : renaming?.id ?? null;
  useEffect(() => {
    if (open) inputRef.current?.select();
  }, [open]);

  if (!views.length && !editable) return null;

  const saveNew = () => {
    const name = (naming ?? "").trim() || `${t("ideaBoard.scenes.default")} ${views.length + 1}`;
    onCapture(name);
    setNaming(null);
  };
  const saveRename = () => {
    if (renaming) onRename(renaming.id, renaming.name.trim() || t("ideaBoard.scenes.default"));
    setRenaming(null);
  };

  const askDelete = (v: BoardView) => setConfirmDelete(v);
  // 2026-11-29 — the dialog is portaled to <body>, but React still bubbles its pointer events up the component
  // tree into the board, which took them as a canvas press (pointer capture) and swallowed the click on
  // «Abbrechen» / «Löschen»: stop them here
  const stop = (e: React.SyntheticEvent) => e.stopPropagation();
  const deleteDialog = (
    <span className="contents" onPointerDown={stop} onPointerMove={stop} onPointerUp={stop} onMouseDown={stop} onTouchStart={stop} onClick={stop} onDoubleClick={stop}>
    <ConfirmDialog
      open={confirmDelete !== null}
      title={t("ideaBoard.scenes.deleteTitle")}
      message={t("ideaBoard.scenes.deleteMessage", { name: confirmDelete?.name ?? "" })}
      onConfirm={() => {
        if (confirmDelete) onDelete(confirmDelete.id);
        setConfirmDelete(null);
      }}
      onCancel={() => setConfirmDelete(null)}
    />
    </span>
  );

  if (phone) {
    return (
      <>
        <PhoneScenes
          views={views}
          editable={editable}
          activeId={activeId}
          onCapture={onCapture}
          onRename={onRename}
          onAskDelete={askDelete}
          onReorder={onReorder}
          onGo={onGo}
        />
        {deleteDialog}
      </>
    );
  }

  return (
    <div data-board-scenesbar className={`absolute z-30 bottom-3 left-[76px] right-[262px] flex justify-center pointer-events-none max-sm:left-2 max-sm:right-[196px] max-sm:justify-start ${editable ? "max-sm:bottom-[calc(max(8px,env(safe-area-inset-bottom))_+_58px)]" : ""}`}>
      <div data-board-ui className="pointer-events-auto relative flex items-end gap-1.5 max-w-full p-1.5 rounded-xl bg-[#1c1c1e]/95 border border-white/10 shadow-xl backdrop-blur text-white/80">
        {naming !== null && (
          // name the new scene: above the bar
          <form
            onSubmit={(e) => {
              e.preventDefault();
              saveNew();
            }}
            className="absolute bottom-full mb-2 left-0 flex items-center gap-1.5 p-1.5 rounded-xl bg-[#1c1c1e] border border-white/10 shadow-xl"
          >
            <input
              ref={inputRef}
              value={naming}
              onChange={(e) => setNaming(e.target.value)}
              onKeyDown={(e) => e.key === "Escape" && setNaming(null)}
              maxLength={80}
              placeholder={t("ideaBoard.scenes.namePlaceholder")}
              className="w-48 h-8 px-2.5 rounded-lg bg-white/10 text-sm text-white outline-none focus:ring-2 focus:ring-blue-500"
            />
            <button type="submit" className="h-8 px-3 rounded-lg bg-blue-600 hover:bg-blue-500 text-xs font-semibold text-white">
              {t("ideaBoard.scenes.save")}
            </button>
            <button type="button" onClick={() => setNaming(null)} className="h-8 w-8 rounded-lg hover:bg-white/10 text-white/60" aria-label="×">
              ×
            </button>
          </form>
        )}
        {editable && (
          <button
            title={t("ideaBoard.scenes.captureHint")}
            onClick={() => setNaming(`${t("ideaBoard.scenes.default")} ${views.length + 1}`)}
            className={`shrink-0 flex flex-col items-center justify-center gap-1 rounded-lg hover:bg-white/10 text-[10px] font-semibold text-white/70 ${views.length ? "w-14" : "px-3 py-1.5 flex-row gap-2 text-xs"}`}
            style={views.length ? { height: THUMB_H + 18 } : undefined}
          >
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <path d="M14.5 4h-5L7 7H4a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V9a2 2 0 0 0-2-2h-3l-2.5-3z" />
              <circle cx="12" cy="13" r="3.5" />
            </svg>
            {/* phones: just the camera icon, the label covered the zoom controls */}
            <span className={views.length ? undefined : "max-sm:hidden"}>{views.length ? t("ideaBoard.scenes.add") : t("ideaBoard.scenes.capture")}</span>
          </button>
        )}
        {views.length > 0 && (
          <div className="relative min-w-0">
          <div
            ref={stripRef}
            data-scenes-strip
            {...reorder.rowProps}
            onScroll={measure}
            onWheel={(e) => {
              // a plain mouse wheel (vertical) scrolls the strip sideways; the board ignores wheels over its UI
              const s = stripRef.current;
              if (s && Math.abs(e.deltaY) > Math.abs(e.deltaX)) s.scrollLeft += e.deltaY;
            }}
            className="flex items-end gap-1.5 overflow-x-auto overscroll-contain [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
          >
            {views.map((v) => (
              <div
                key={v.id}
                data-scene-id={v.id}
                style={{ order: reorder.orderOf(v.id) }}
                className={`group/scene relative shrink-0 select-none [-webkit-touch-callout:none] ${reorder.draggingId === v.id ? "z-10 rounded-lg outline-2 -outline-offset-2 outline-blue-500 bg-[#3a3a3c] [&_*]:!cursor-grabbing" : ""}`}
                onContextMenu={(e) => editable && e.preventDefault()}
              >
                <button
                  title={editable ? t("ideaBoard.scenes.goOrDrag") : t("ideaBoard.scenes.go")}
                  onClick={() => onGo(v)}
                  className={`block rounded-lg p-0.5 text-left transition-colors ${activeId === v.id ? "bg-blue-600/80" : "hover:bg-white/10"}`}
                >
                  <Thumb view={v} elements={elements} />
                </button>
                {renaming?.id === v.id ? (
                  <input
                    ref={inputRef}
                    value={renaming.name}
                    onChange={(e) => setRenaming({ id: v.id, name: e.target.value })}
                    onBlur={saveRename}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") saveRename();
                      if (e.key === "Escape") setRenaming(null);
                    }}
                    maxLength={80}
                    className="mt-0.5 w-full h-4 px-1 rounded bg-white/10 text-[11px] text-white outline-none"
                  />
                ) : (
                  <div
                    title={editable ? t("ideaBoard.scenes.renameHint") : v.name}
                    onClick={() => onGo(v)}
                    onDoubleClick={() => editable && setRenaming({ id: v.id, name: v.name })}
                    className="mt-0.5 h-4 px-1 text-[11px] leading-4 text-white/75 truncate max-w-[150px] cursor-pointer select-none"
                  >
                    {v.name}
                  </div>
                )}
                {editable && (
                  <button
                    data-no-reorder
                    title={t("ideaBoard.scenes.delete")}
                    onClick={() => askDelete(v)}
                    className="absolute top-1 right-1 w-5 h-5 rounded-full bg-black/80 border border-white/20 text-white text-xs leading-none opacity-0 group-hover/scene:opacity-100 [@media(hover:none)]:opacity-70 hover:bg-red-600 transition-opacity"
                    aria-label="×"
                  >
                    ×
                  </button>
                )}
              </div>
            ))}
          </div>
          {(["left", "right"] as const).map((side) =>
            more[side] ? (
              <button
                key={side}
                data-scenes-more={side}
                tabIndex={-1}
                aria-label={side === "left" ? "‹" : "›"}
                onClick={() => page(side === "left" ? -1 : 1)}
                className={`absolute top-0 bottom-0 ${side === "left" ? "left-0 justify-start bg-gradient-to-r" : "right-0 justify-end bg-gradient-to-l"} w-9 flex items-center from-[#1c1c1e] via-[#1c1c1e]/80 to-transparent text-white/70 hover:text-white`}
              >
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                  <path d={side === "left" ? "M15 18l-6-6 6-6" : "M9 18l6-6-6-6"} />
                </svg>
              </button>
            ) : null,
          )}
          </div>
        )}
      </div>
      {deleteDialog}
    </div>
  );
}

/** 2026-11-29 (Lino, iPhone: «das muss viel simpler und schneller gehen») — the scenes on a phone: ONE row of big
 * name pills right above the tool row, swipe sideways. «+» saves the current view at once («Szene n», no question),
 * a tap on a pill flies there, a long press (500 ms) opens Umbenennen / Löschen, pulling on from there moves the scene. Same rights as the strip: viewers
 * who can't edit (clients, share links) only fly — no «+», no long-press menu. */
function PhoneScenes({
  views,
  editable,
  activeId,
  onCapture,
  onRename,
  onAskDelete,
  onReorder,
  onGo,
}: {
  views: BoardView[];
  editable: boolean;
  activeId: string | null;
  onCapture: (name: string) => void;
  onRename: (id: string, name: string) => void;
  onAskDelete: (v: BoardView) => void;
  onReorder: (ids: string[]) => void;
  onGo: (view: BoardView) => void;
}) {
  const { t } = useLanguage();
  const rowRef = useRef<HTMLDivElement>(null);
  const [menu, setMenu] = useState<{ v: BoardView; left: number } | null>(null);
  const [renaming, setRenaming] = useState<{ id: string; name: string } | null>(null);
  const nameRef = useRef<HTMLInputElement>(null);
  // hold = menu; keep holding and pull = move the scene (2026-12-08)
  const reorder = useSceneReorder({
    ids: views.map((v) => v.id),
    enabled: editable && !renaming,
    holdMs: 500,
    attr: "data-scene-pill",
    rowRef,
    onReorder,
    onHold: (id, item) => {
      const v = views.find((x) => x.id === id);
      const row = rowRef.current;
      if (v) setMenu({ v, left: Math.max(0, Math.min(item.offsetLeft - (row?.scrollLeft ?? 0), (row?.clientWidth ?? 300) - 176)) });
    },
    onLift: () => setMenu(null),
  });

  // the active scene is scrolled into view
  useEffect(() => {
    const row = rowRef.current;
    const el = activeId ? row?.querySelector<HTMLElement>(`[data-scene-pill="${CSS.escape(activeId)}"]`) : null;
    if (row && el) {
      const l = el.offsetLeft - row.offsetLeft;
      if (l < row.scrollLeft + 8) row.scrollTo({ left: Math.max(0, l - 8), behavior: "smooth" });
      else if (l + el.offsetWidth > row.scrollLeft + row.clientWidth - 8) row.scrollTo({ left: l + el.offsetWidth - row.clientWidth + 8, behavior: "smooth" });
    }
  }, [activeId, views.length]);
  useEffect(() => {
    if (renaming) nameRef.current?.select();
  }, [renaming]);

  if (!views.length && !editable) return null;

  const saveRename = () => {
    if (renaming) onRename(renaming.id, renaming.name.trim() || t("ideaBoard.scenes.default"));
    setRenaming(null);
  };

  return (
    <div
      data-board-scenesbar
      data-board-ui
      className={`absolute z-30 left-2 right-2 ${editable ? "bottom-[calc(max(8px,env(safe-area-inset-bottom))_+_114px)]" : "bottom-[60px]"}`}
    >
      {(menu || renaming) && <div className="fixed inset-0 z-0" onPointerDown={() => (renaming ? saveRename() : setMenu(null))} />}
      {menu && (
        <div data-scene-menu className="absolute bottom-full mb-2 z-10 w-44 rounded-xl bg-[#2c2c2e] border border-white/10 shadow-xl overflow-hidden" style={{ left: menu.left }}>
          <button
            className="w-full h-11 px-4 text-left text-[15px] text-white/90 border-b border-white/10"
            onClick={() => {
              setRenaming({ id: menu.v.id, name: menu.v.name });
              setMenu(null);
            }}
          >
            {t("ideaBoard.scenes.rename")}
          </button>
          <button
            data-scene-delete
            className="w-full h-11 px-4 text-left text-[15px] text-red-400"
            onClick={() => {
              onAskDelete(menu.v);
              setMenu(null);
            }}
          >
            {t("ideaBoard.scenes.delete")}
          </button>
        </div>
      )}
      {renaming && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            saveRename();
          }}
          className="absolute bottom-full mb-2 left-0 right-0 z-10 flex gap-2 p-1.5 rounded-xl bg-[#2c2c2e] border border-white/10 shadow-xl"
        >
          <input
            ref={nameRef}
            value={renaming.name}
            onChange={(e) => setRenaming({ id: renaming.id, name: e.target.value })}
            maxLength={80}
            className="flex-1 min-w-0 h-10 px-3 rounded-lg bg-white/10 text-base text-white outline-none focus:ring-2 focus:ring-blue-500"
          />
          <button type="submit" className="h-10 px-4 rounded-lg bg-blue-600 text-sm font-semibold text-white">
            {t("ideaBoard.scenes.save")}
          </button>
        </form>
      )}
      <div ref={rowRef} data-scenes-row {...reorder.rowProps} className="relative flex items-center gap-2 overflow-x-auto overscroll-contain [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
        {editable && (
          <button
            data-scenes-add
            // stays at the left edge while the pills scroll underneath
            aria-label={t("ideaBoard.scenes.captureHint")}
            onClick={() => onCapture(`${t("ideaBoard.scenes.default")} ${views.length + 1}`)}
            className="sticky left-0 z-10 -order-1 shrink-0 w-11 h-11 rounded-full bg-[#1c1c1e] border border-white/15 shadow-xl text-white/90 flex items-center justify-center active:bg-[#3a3a3c]"
          >
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round">
              <path d="M12 5v14M5 12h14" />
            </svg>
          </button>
        )}
        {views.map((v) => (
          <button
            key={v.id}
            data-scene-pill={v.id}
            onContextMenu={(e) => e.preventDefault()}
            onClick={() => onGo(v)}
            style={{ order: reorder.orderOf(v.id) }}
            className={`${reorder.draggingId === v.id ? "z-[5] outline-2 -outline-offset-2 outline-blue-400 " : ""}shrink-0 h-11 max-w-[220px] px-4 rounded-full border shadow-xl text-[15px] font-medium truncate select-none [-webkit-touch-callout:none] ${
              activeId === v.id ? "bg-blue-600 border-blue-500 text-white" : "bg-[#1c1c1e]/95 border-white/15 text-white/90 active:bg-white/20"
            }`}
          >
            {v.name}
          </button>
        ))}
      </div>
    </div>
  );
}
