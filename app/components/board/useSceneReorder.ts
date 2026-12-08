"use client";

import { useEffect, useRef, useState } from "react";

/** 2026-12-08, Lino: «kann man die Reihenfolge der gespeicherten Screenshots ändern?» — drag the saved scenes of a
 * board into another order. Mouse / pen: press and pull. Finger: hold briefly, then pull (a plain swipe still
 * scrolls the row). While dragging only the CSS `order` changes — moving the DOM node would end a touch in Safari. */
export function useSceneReorder({
  ids,
  enabled,
  holdMs,
  attr,
  rowRef,
  onReorder,
  onHold,
  onLift,
}: {
  ids: string[];
  enabled: boolean;
  /** finger: how long to hold before the scene can be pulled */
  holdMs: number;
  /** data attribute that carries the scene id on each item */
  attr: string;
  rowRef: React.RefObject<HTMLDivElement | null>;
  onReorder: (ids: string[]) => void;
  /** finger held long enough (phone: opens the menu) */
  onHold?: (id: string, item: HTMLElement) => void;
  /** the scene really starts to move */
  onLift?: () => void;
}) {
  const [drag, setDrag] = useState<{ id: string; order: string[] } | null>(null);
  const swallowClick = useRef(false);
  const stopRef = useRef<(() => void) | null>(null);
  const latest = useRef({ ids, onReorder, onHold, onLift });
  useEffect(() => {
    latest.current = { ids, onReorder, onHold, onLift };
  });
  useEffect(() => () => stopRef.current?.(), []);

  function onPointerDown(e: React.PointerEvent) {
    swallowClick.current = false;
    if (!enabled || !e.isPrimary || e.button !== 0) return;
    const target = e.target as HTMLElement;
    const item = target.closest<HTMLElement>(`[${attr}]`);
    const row = rowRef.current;
    if (!item || !row || target.closest("input, [data-no-reorder]")) return;
    stopRef.current?.();
    const id = item.getAttribute(attr)!;
    const touch = e.pointerType === "touch";
    const pointer = e.pointerId;
    const start = { x: e.clientX, y: e.clientY };
    let x = e.clientX;
    let held = !touch;
    let order: string[] | null = null;
    let frame = 0;

    const place = () => {
      const others = latest.current.ids.filter((i) => i !== id);
      const centre = new Map<string, number>();
      for (const el of row.querySelectorAll<HTMLElement>(`[${attr}]`)) {
        const r = el.getBoundingClientRect();
        centre.set(el.getAttribute(attr)!, r.left + r.width / 2);
      }
      const now = order!.filter((i) => i !== id && others.includes(i));
      const rest = [...now, ...others.filter((i) => !now.includes(i))];
      const at = rest.filter((i) => (centre.get(i) ?? Infinity) < x).length;
      const next = [...rest.slice(0, at), id, ...rest.slice(at)];
      if (next.join() !== order!.join()) {
        order = next;
        setDrag({ id, order });
      }
    };
    // near an edge the row scrolls on, so a scene can travel past what is visible
    const tick = () => {
      const r = row.getBoundingClientRect();
      const d = x < r.left + 40 ? -8 : x > r.right - 40 ? 8 : 0;
      if (d) {
        const before = row.scrollLeft;
        row.scrollLeft += d;
        if (row.scrollLeft !== before) place();
      }
      frame = requestAnimationFrame(tick);
    };
    const timer = touch
      ? setTimeout(() => {
          held = true;
          swallowClick.current = true;
          latest.current.onHold?.(id, item);
        }, holdMs)
      : null;
    const move = (ev: PointerEvent) => {
      if (ev.pointerId !== pointer) return;
      x = ev.clientX;
      const far = Math.hypot(ev.clientX - start.x, ev.clientY - start.y) > (touch ? 8 : 5);
      if (!held) {
        if (far) stop(); // a swipe: the row scrolls
        return;
      }
      if (!order) {
        if (!far) return;
        order = [...latest.current.ids];
        swallowClick.current = true;
        latest.current.onLift?.();
        setDrag({ id, order });
        frame = requestAnimationFrame(tick);
      }
      place();
    };
    const noScroll = (ev: TouchEvent) => {
      if (held && ev.cancelable) ev.preventDefault();
    };
    const up = (ev: PointerEvent) => {
      if (ev.pointerId !== pointer) return;
      const done = order;
      const known = latest.current.ids;
      stop();
      if (done && ev.type === "pointerup" && done.join() !== known.join()) latest.current.onReorder(done);
    };
    const key = (ev: KeyboardEvent) => {
      if (ev.key !== "Escape" || !order) return;
      ev.stopPropagation();
      stop();
    };
    const stop = () => {
      if (timer) clearTimeout(timer);
      cancelAnimationFrame(frame);
      window.removeEventListener("pointermove", move, true);
      window.removeEventListener("pointerup", up, true);
      window.removeEventListener("pointercancel", up, true);
      window.removeEventListener("keydown", key, true);
      item.removeEventListener("touchmove", noScroll);
      stopRef.current = null;
      setDrag(null);
    };
    stopRef.current = stop;
    window.addEventListener("pointermove", move, true);
    window.addEventListener("pointerup", up, true);
    window.addEventListener("pointercancel", up, true);
    window.addEventListener("keydown", key, true);
    item.addEventListener("touchmove", noScroll, { passive: false });
  }

  return {
    draggingId: drag?.id ?? null,
    orderOf: (id: string): number | undefined => {
      if (!drag) return undefined;
      const i = drag.order.indexOf(id);
      return i < 0 ? drag.order.length : i;
    },
    rowProps: {
      onPointerDown,
      // the click that ends a drag / a long press must not fly to the scene
      onClickCapture: (e: React.MouseEvent) => {
        if (!swallowClick.current) return;
        swallowClick.current = false;
        e.preventDefault();
        e.stopPropagation();
      },
      onDragStart: (e: React.DragEvent) => e.preventDefault(),
    },
  };
}
