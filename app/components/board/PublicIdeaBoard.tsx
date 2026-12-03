"use client";
import { downloadPdf } from "@/lib/downloadPdf";

import { useEffect, useRef, useState } from "react";
import { IdeaBoard, type BoardPin, type BoardPinAnchor } from "./IdeaBoard";
import { startDownload, type BoardVote } from "@/lib/board";
import { BoardTodoContext } from "./BoardTodo";
import { publicIdeasPreviewApi } from "@/lib/publicIdeasPreviewApi";
import { subscribeToChanges } from "@/lib/realtime";
import { useLanguage } from "@/lib/i18n";
import type { BoardData, PublicBoardTodoList } from "@/lib/board";

/** 2026-10-08, Lino: "Board nur ansehen" — the client preview shows an idea's
 * board read-only (pan/zoom, play media, open links), in place of the old
 * slideshow + text, for every idea that has a board. */
export function PublicIdeaBoard({
  token,
  unlockToken,
  ideaId,
  pins,
  onPinClick,
  pinPlacing,
  onPlacePin,
  pendingPin,
  focusRequest,
  initialView,
  voterName = "",
  onNeedName,
  onVoteError,
}: {
  /** 2026-10-08 — 👍🏼 votes are cast under the visitor's feedback name */
  voterName?: string;
  /** no name yet: ask for it, then `retry(name)` casts the vote (2026-11-09) */
  onNeedName?: (retry: (name: string) => void) => void;
  onVoteError?: (message: string) => void;
  token: string;
  unlockToken: string | null;
  ideaId: string;
  /** 2026-10-08 — Feedback-Pins (see PublicIdeaLightbox) */
  pins?: BoardPin[];
  onPinClick?: (id: string) => void;
  pinPlacing?: boolean;
  onPlacePin?: (anchor: BoardPinAnchor) => void;
  pendingPin?: (BoardPinAnchor & { color?: string }) | null;
  focusRequest?: { elementId: string; nonce: number } | null;
  /** «Aktuellen Ausschnitt teilen» (2026-11-11): the area the link was shared with */
  initialView?: { x: number; y: number; w: number; h: number } | null;
}) {
  const { t } = useLanguage();
  const [data, setData] = useState<BoardData | null>(null);
  const [failed, setFailed] = useState(false);
  const [todoLists, setTodoLists] = useState<Record<string, PublicBoardTodoList>>({});
  const [votes, setVotes] = useState<BoardVote[]>([]);
  // 2026-11-11, Lino: «Ausblenden» — the live document would carry hidden nodes too, so the client page
  // polls the server's filtered board instead (every 6 s while the tab is visible; only a new version
  // re-renders)
  const [remote, setRemote] = useState<{ data: BoardData; nonce: number } | null>(null);
  const versionRef = useRef<number | null>(null);
  useEffect(() => {
    if (!data) return;
    let cancelled = false;
    const tick = () => {
      if (document.visibilityState !== "visible") return;
      publicIdeasPreviewApi
        .fetchIdeaBoard(token, unlockToken, ideaId)
        .then((res) => {
          if (cancelled || res.version === versionRef.current) return;
          versionRef.current = res.version;
          setRemote({ data: res.data, nonce: Date.now() });
          // votes on variants that were hidden / shown meanwhile
          publicIdeasPreviewApi.fetchBoardVotes(token, unlockToken, ideaId, voterName.trim()).then((r) => !cancelled && setVotes(r.votes)).catch(() => {});
        })
        .catch(() => {});
    };
    const id = window.setInterval(tick, 6000);
    // 2026-12-03, Lino («muss IMMER live sein»): shot-list ticks on the scene cards — the server pings the idea's
    // channel once the board has them, so the client board re-reads right away instead of at the next poll
    let pingTimer: number | undefined;
    const unsub = subscribeToChanges("idea", ideaId, () => {
      window.clearTimeout(pingTimer);
      pingTimer = window.setTimeout(tick, 250);
    });
    return () => {
      cancelled = true;
      window.clearInterval(id);
      window.clearTimeout(pingTimer);
      unsub();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [!!data, token, unlockToken, ideaId]);

  // the visitor's own votes come back as voter_key "me" (no names on share links, 2026-11-09);
  // re-read shortly after the name changes so the own 👍🏼 highlight follows it
  const nameForVotes = voterName.trim();
  useEffect(() => {
    let cancelled = false;
    const id = window.setTimeout(() => {
      publicIdeasPreviewApi
        .fetchBoardVotes(token, unlockToken, ideaId, nameForVotes)
        .then((r) => !cancelled && setVotes(r.votes))
        .catch(() => {});
    }, nameForVotes ? 500 : 0);
    return () => {
      cancelled = true;
      window.clearTimeout(id);
    };
  }, [token, unlockToken, ideaId, nameForVotes]);

  function vote(groupId: string, elementId: string, nameOverride?: string) {
    const name = (nameOverride ?? voterName).trim();
    // 2026-11-09, Lino: "der Vote-Button auf der Preview-Seite geht nicht" — without a name nothing
    // visible happened (the name field + hint sit in the closed comments panel); now the page asks
    if (!name) return onNeedName?.((n) => vote(groupId, elementId, n));
    publicIdeasPreviewApi
      .toggleBoardVote(token, unlockToken, ideaId, groupId, elementId, name)
      .then((r) => setVotes(r.votes))
      .catch((e) => onVoteError?.(e instanceof Error ? e.message : "…"));
  }

  useEffect(() => {
    let cancelled = false;
    publicIdeasPreviewApi
      .fetchIdeaBoard(token, unlockToken, ideaId)
      .then((res) => {
        if (cancelled) return;
        versionRef.current = res.version;
        setData(res.data);
      })
      .catch(() => !cancelled && setFailed(true));
    publicIdeasPreviewApi
      .fetchIdeaTodoLists(token, unlockToken, ideaId)
      .then((ls) => !cancelled && setTodoLists(Object.fromEntries(ls.map((l) => [l.id, l]))))
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [token, unlockToken, ideaId]);

  if (!data) {
    return (
      <div className="absolute inset-0 flex items-center justify-center text-sm text-white/40 bg-[#161616]">
        {failed ? t("ideaBoard.loadFailed") : <span className="animate-pulse">…</span>}
      </div>
    );
  }
  return (
    <BoardTodoContext.Provider value={{ publicLists: todoLists }}>
      <IdeaBoard
        key={ideaId}
        className="absolute inset-0"
        initial={data}
        editable={false}
        pins={pins}
        onPinClick={onPinClick}
        pinPlacing={pinPlacing}
        onPlacePin={onPlacePin}
        pendingPin={pendingPin}
        focusRequest={focusRequest}
        initialView={initialView}
        externalData={remote}
        // 2026-10-09, Lino: clients can't download anything from the board —
        // no downloadFile here = no download buttons, no "open file" links,
        // no save-image / video-download menus (see BoardDownloadContext)
        // 2026-10-09, Lino: no presentation mode on the client page
        allowPresentation={false}
        // 2026-11-19, Lino: «pro video oder bild (oder auch gruppe) einstellen … ob kunden … herunterladen können» —
        // only the nodes the team allowed get a (blue) button; the server checks again (403 otherwise)
        clientDownload={{
          label: t("ideaBoard.clientDownload.file"),
          allLabel: t("ideaBoard.clientDownload.all"),
          file: (elementId) =>
            publicIdeasPreviewApi
              .boardDownload(token, unlockToken, ideaId, elementId)
              .then((r) => startDownload(r.url))
              .catch((e) => window.alert(e instanceof Error ? e.message : String(e))),
          zip: (groupId) =>
            publicIdeasPreviewApi
              .boardGroupZip(token, unlockToken, ideaId, groupId)
              .then((r) => startDownload(r.url))
              .catch((e) => window.alert(e instanceof Error ? e.message : String(e))),
        }}
        // 2026-11-18, Lino: «kunden dürfen diese pdf herunterladen» — the Timetable PDF only (what the client's board shows)
        timetablePdf={() =>
          downloadPdf(`${process.env.NEXT_PUBLIC_API_BASE_URL}/share/${token}/ideas/${ideaId}/board/timetable.pdf`,
            unlockToken ? { "X-Share-Unlock": unlockToken } : {}, "Timetable.pdf").catch((e) => window.alert(e instanceof Error ? e.message : String(e)))
        }
        votes={votes}
        myVoterKey={voterName.trim() ? "me" : null}
        onVote={vote}
      />
    </BoardTodoContext.Provider>
  );
}
