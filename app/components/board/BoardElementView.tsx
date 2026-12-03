"use client";

import { FlowNode, type FlowPatch } from "./BoardFlow";
import { CreditsNode } from "./BoardCredits";
import { PageNode } from "./BoardPageNode";
import { DubbingNode, type DubbingPatch } from "./BoardDubbing";
import { LightPlotNode } from "./LightPlotNode";
import { BoardClientDownloadContext, BoardDownloadContext, BoardImageZoomContext, SharpImg } from "./BoardDownload";
import { PlacePill, PlaceChangeIcon, mapsUrlForAddress } from "../PlacePill";
import { MoodboardNode } from "./BoardMoodboard";
import { LutPreviewNode, type LutPreviewLabels } from "./BoardLutPreview";
import { LocationMap } from "./BoardMap";
import { TimetableNode } from "./BoardTimetable";
import { formatDuration, parseDuration, parseTimeInput, sceneTimes, fromMin, type TimeField } from "@/lib/timetable";
import { activeBoardVideo, boardImageConfig, markersFirst, onActiveBoardVideo, setActiveBoardVideo } from "@/lib/board";
import { isPhoneBoard, openVideoFullscreen } from "@/lib/videoFullscreen";

/** 2026-11-19 — read-only boards: a long press must not open a video (the browser still fires «click» after it) */
let pressStart = 0;
const markPress = () => { pressStart = Date.now(); };
const shortPress = () => Date.now() - pressStart < 500;
import { PRIORITY_COLORS, type Priority } from "@/lib/types";
import DOMPurify from "dompurify";
import { useLanguage } from "@/lib/i18n";
import { TodoNode, type TodoLabels } from "./BoardTodo";
import { useContext, useEffect, useLayoutEffect, useRef, useState } from "react";
import {
  TEXT_COLOR_STYLES,
  formatBytes,
  hostOf,
  videoEmbedFor,
  type BoardElement,
  type DrawingElement,
  type LinkElement,
  type GroupElement,
  type MediaElement,
  type SceneElement,
  type TextElement,
  type PaletteElement,
  type LocationElement,
  type StickyElement,
  type TimetableElement,
  type CreditsElement,
  type ColorElement,
  type MoodboardItem,
  type PlaceholderElement,
  type PlaceholderSlot,
  STICKY_STYLES,
  colorCodes,
  googleMapsLink,
  imageSources,
} from "@/lib/board";

/** Renders one board element's CONTENT (the board engine in IdeaBoard.tsx owns
 * the positioned wrapper, selection outline and handles around it). */

const ALLOWED_TAGS = [
  "b", "strong", "i", "em", "u", "s", "strike", "br", "div", "p", "big", "small", "code",
  "ul", "ol", "li", "h1", "h2", "h3", "blockquote",
];

export function sanitizeBoardHtml(html: string): string {
  return DOMPurify.sanitize(html ?? "", { ALLOWED_TAGS, ALLOWED_ATTR: [] });
}

export function boardHtmlToPlain(html: string): string {
  if (typeof document === "undefined") return html.replace(/<[^>]*>/g, " ").trim();
  const div = document.createElement("div");
  div.innerHTML = sanitizeBoardHtml(html);
  return (div.innerText || div.textContent || "").trim();
}

// 2026-11-11, Lino: no file-name bar inside video nodes any more — the video fills the whole node and the
// name sits as a small label ABOVE the node, outside its frame (like a Figma frame label). Older nodes still
// sized with the 32 px bar shrink to the video's aspect on load.
export const VIDEO_HEADER = 0;
/** room the label above a video node takes (world px) — the selection bar sits above it */
export const VIDEO_LABEL = 22;

export type ScenePatch = {
  title?: string;
  html?: string;
  dialogues?: string[];
  /** one time field edited — the board derives the rest (lib/timetable.ts editSceneTime) */
  timeEdit?: { field: TimeField; value: string | number | null };
  time_fixed?: boolean;
  /** 2026-11-18 — the card's shooting day "YYYY-MM-DD", null = none (then the group title's date / Tag 1) */
  date?: string | null;
};

export interface ElementViewLabels extends TodoLabels {
  /** 2026-11-19 — group badge «Kunden-Download» (team) */
  clientDownloadGroup?: string;
  clientDownloadGroupTitle?: string;
  textPlaceholder: string;
  open: string;
  download: string;
  missingFile: string;
  /** name shown for a file without one */
  fileFallback?: string;
  scene: string;
  priorities: Record<Priority, string>;
  palette: string;
  location: string;
  stickyPlaceholder: string;
  moodboard: string;
  moodboardEmpty: string;
  lutPreview: LutPreviewLabels;
  moodboardAdd: string;
  voteGroup: string;
  openInMaps: string;
  sceneTitlePlaceholder: string;
  changePlace?: string;
  sceneTextPlaceholder: string;
  sceneTime: string;
  sceneTimeFrom: string;
  sceneTimeTo: string;
  sceneDuration: string;
  sceneDate: string;
  sceneDurationPlaceholder: string;
  sceneFix: string;
  sceneUnfix: string;
  addImage: string;
  addDialogue: string;
  uploadImage: string;
  aiImage: string;
  aiGenerating: string;
  dialoguePlaceholder: string;
  removeDialogue: string;
  play: string;
  stop: string;
  group: string;
  groupNamePlaceholder: string;
  groupItems: string;
  collapse: string;
  expand: string;
  /** template placeholders: what was there + how to fill it */
  placeholder: Record<PlaceholderSlot, string>;
  placeholderHint: { file: string; link: string; color: string };
}

export function BoardElementView({
  el,
  editing,
  editable,
  labels,
  onCommitText,
  onCommitScene,
  onCommitTimetable,
  onRequestDialogue,
  addDialogueOnEdit,
  onGenerateSceneImage,
  sceneGenerating,
  scenePlaceColor,
  onEditScenePlace,
  onPickSceneImage,
  groupMembers,
  onToggleGroup,
  onCommitGroupTitle,
  onMeasure,
  onNaturalSize,
  moodboardActive,
  onMoodboardChange,
  onMoodboardAdd,
  lutActive,
  lutBusy,
  onLutPick,
  voted,
  canEditFlow,
  onCommitFlow,
  onOpenLightPlot,
  onCommitCredits,
  onCommitPageTitle,
  onPickPageIcon,
  onCommitDubbing,
}: {
  el: BoardElement;
  editing: boolean;
  editable: boolean;
  labels: ElementViewLabels;
  onCommitText: (html: string, opts?: { keepEditing?: boolean }) => void;
  onCommitScene?: (patch: ScenePatch) => void;
  /** Timetable node: title / sort / column choice */
  onCommitTimetable?: (patch: Partial<Pick<TimetableElement, "title" | "sort" | "columns" | "chain">>) => void;
  onRequestDialogue?: () => void;
  addDialogueOnEdit?: boolean;
  onGenerateSceneImage?: () => void;
  sceneGenerating?: boolean;
  /** colour of the scene's Drehort (one colour per place on this board) */
  scenePlaceColor?: string | null;
  /** the "change place" chevron on the scene card's place pill */
  onEditScenePlace?: () => void;
  onPickSceneImage?: () => void;
  groupMembers?: BoardElement[];
  onToggleGroup?: () => void;
  onCommitGroupTitle?: (title: string) => void;
  /** content needs more height than el.h (text/link cards grow with content) */
  onMeasure: (height: number) => void;
  /** media reported its real pixel size (used to fix the element's aspect ratio) */
  onNaturalSize: (w: number, h: number) => void;
  /** moodboard card selected alone (+ editable): its images are interactive */
  moodboardActive?: boolean;
  onMoodboardChange?: (items: MoodboardItem[]) => void;
  onMoodboardAdd?: () => void;
  /** LUT preview selected alone: a press anywhere on the image moves the wipe */
  lutActive?: boolean;
  lutBusy?: string | null;
  onLutPick?: () => void;
  /** «Frageablauf» (admin-only, 2026-11-11): this viewer may switch the node to «Bearbeiten» */
  canEditFlow?: boolean;
  onCommitFlow?: (patch: FlowPatch) => void;
  /** «Live-Dubbing» node (2026-11-12) */
  onCommitDubbing?: (patch: DubbingPatch) => void;
  /** «Lichtplan» (2026-11-20): opens the full-screen editor */
  onOpenLightPlot?: () => void;
  /** «Credits» node (2026-11-11): currency / list collapsed */
  onCommitCredits?: (patch: Partial<Pick<CreditsElement, "currency" | "collapsed" | "title">>) => void;
  /** 2026-11-23 «Seite»: new title (inline rename) */
  onCommitPageTitle?: (title: string) => void;
  /** 2026-11-23 «Seite»: open the icon / colour picker */
  onPickPageIcon?: () => void;
  /** member of a vote group: the letter badge sits on the top-left corner → the video label starts after it */
  voted?: boolean;
}) {
  switch (el.type) {
    case "light_plot":
      return <LightPlotNode el={el} editable={editable} onOpen={onOpenLightPlot} />;
    case "lutpreview":
      return <LutPreviewNode el={el} active={!!lutActive} busy={lutBusy} labels={labels.lutPreview} onPick={onLutPick} />;
    case "text":
      return <TextNode el={el} editing={editing} placeholder={labels.textPlaceholder} onCommit={onCommitText} onMeasure={onMeasure} />;
    case "image":
      return <ImageNode el={el} onNaturalSize={onNaturalSize} missing={labels.missingFile} />;
    case "video":
      return <VideoNode el={el} onNaturalSize={onNaturalSize} editable={editable} voted={voted} />;
    case "audio":
      return <AudioNode el={el} />;
    case "pdf":
    case "file":
      return <FileNode el={el} labels={labels} />;
    case "link":
      return <LinkNode el={el} onMeasure={onMeasure} editable={editable} labels={labels} />;
    case "drawing":
      return <DrawingNode el={el} />;
    case "todo":
      return <TodoWrapper el={el} editable={editable} labels={labels} onMeasure={onMeasure} />;
    case "palette":
      return <PaletteNode el={el} labels={labels} onMeasure={onMeasure} />;
    case "sticky":
      return <TextNode el={el} editing={editing} placeholder={labels.stickyPlaceholder} onCommit={onCommitText} onMeasure={onMeasure} />;
    case "color":
      return <ColorNode el={el} onMeasure={onMeasure} />;
    case "moodboard":
      return (
        <MoodboardNode
          el={el}
          active={!!moodboardActive}
          emptyLabel={labels.moodboardEmpty}
          addLabel={labels.moodboardAdd}
          headerLabel={labels.moodboard}
          downloadLabel={labels.download}
          onMeasure={onMeasure}
          onChange={onMoodboardChange}
          onAdd={onMoodboardAdd}
        />
      );
    case "location":
      return <LocationNode el={el} labels={labels} onMeasure={onMeasure} />;
    case "placeholder":
      return <PlaceholderNode el={el} editable={editable} labels={labels} />;
    case "group":
      return (
        <GroupNode
          el={el}
          members={groupMembers ?? []}
          editing={editing}
          labels={labels}
          onToggle={() => onToggleGroup?.()}
          onCommitTitle={(title) => onCommitGroupTitle?.(title)}
        />
      );
    case "dubbing":
      return <DubbingNode el={el} editable={editable} onCommit={(patch) => onCommitDubbing?.(patch)} onMeasure={onMeasure} />;
    case "page":
      return <PageNode el={el} editing={editing} editable={editable} onCommitTitle={(title) => onCommitPageTitle?.(title)} onPickIcon={onPickPageIcon} />;
    case "credits":
      return <CreditsNode el={el} editable={editable} onCommit={(patch) => onCommitCredits?.(patch)} onMeasure={onMeasure} />;
    case "flow":
      return <FlowNode el={el} editable={editable} canEdit={!!canEditFlow && editable} onCommit={(patch) => onCommitFlow?.(patch)} onMeasure={onMeasure} />;
    case "timetable":
      return <TimetableNode el={el} editing={editing} editable={editable} onCommit={(patch) => onCommitTimetable?.(patch)} onMeasure={onMeasure} />;
    case "scene":
      return (
        <SceneNode
          el={el}
          editing={editing}
          editable={editable}
          labels={labels}
          onCommit={(patch) => onCommitScene?.(patch)}
          onPickImage={() => onPickSceneImage?.()}
          onRequestDialogue={() => onRequestDialogue?.()}
          addDialogueOnEdit={!!addDialogueOnEdit}
          onGenerate={onGenerateSceneImage}
          generating={!!sceneGenerating}
          placeColor={scenePlaceColor ?? null}
          onEditPlace={editable ? onEditScenePlace : undefined}
          onImageSize={onNaturalSize}
          onMeasure={onMeasure}
        />
      );
  }
}

function SceneNode({
  el,
  editing,
  editable,
  labels,
  onCommit,
  onPickImage,
  onRequestDialogue,
  addDialogueOnEdit,
  onGenerate,
  generating,
  placeColor,
  onEditPlace,
  onImageSize,
  onMeasure,
}: {
  el: SceneElement;
  editing: boolean;
  editable: boolean;
  labels: ElementViewLabels;
  onCommit: (patch: ScenePatch) => void;
  onPickImage: () => void;
  onRequestDialogue: () => void;
  addDialogueOnEdit: boolean;
  onGenerate?: () => void;
  generating: boolean;
  placeColor: string | null;
  onEditPlace?: () => void;
  onImageSize: (w: number, h: number) => void;
  onMeasure: (h: number) => void;
}) {
  const imgZoom = useContext(BoardImageZoomContext);
  const { t } = useLanguage();
  const cardRef = useRef<HTMLDivElement>(null);
  const titleRef = useRef<HTMLInputElement>(null);
  const editorRef = useRef<HTMLDivElement>(null);
  // the card follows its content both ways (dialogue lines come and go)
  useGrowToContent(cardRef, el.h, onMeasure, true);

  // dialogue lines being edited (only while the card is in edit mode)
  const [lines, setLines] = useState<string[]>([]);
  const linesRef = useRef<string[]>([]);
  linesRef.current = lines;
  const lineRefs = useRef<(HTMLInputElement | null)[]>([]);
  const focusLine = useRef<number | null>(null);

  useLayoutEffect(() => {
    if (!editing) return;
    if (editorRef.current) editorRef.current.innerHTML = sanitizeBoardHtml(el.html);
    const start = [...(el.dialogues ?? [])];
    if (addDialogueOnEdit) {
      start.push("");
      focusLine.current = start.length - 1;
    }
    setLines(start);
    const title = titleRef.current;
    if (title && !addDialogueOnEdit) {
      title.focus({ preventScroll: true });
      title.select();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editing]);

  useLayoutEffect(() => {
    if (focusLine.current === null) return;
    lineRefs.current[focusLine.current]?.focus({ preventScroll: true });
    focusLine.current = null;
  }, [lines]);

  function addLine() {
    focusLine.current = linesRef.current.length;
    setLines([...linesRef.current, ""]);
  }
  function commitLines(next: string[]) {
    onCommit({ dialogues: next });
  }

  const textEmpty = !el.html || !el.html.replace(/<[^>]*>/g, "").trim();
  return (
    <div
      ref={cardRef}
      data-card-shot-status={el.shot_status ?? "open"}
      className={`rounded-lg bg-[#232325] border overflow-hidden shadow-[0_2px_10px_rgba(0,0,0,0.35)] ${
        el.shot_status === "done" ? "border-emerald-500/60" : el.shot_status === "not_shot" ? "border-red-500/50" : "border-white/10"
      }`}
    >
      <div className="flex items-center gap-2.5 px-3 pt-3 pb-2">
        <div
          className="shrink-0 h-7 min-w-7 px-2 rounded-md text-white text-sm font-bold flex items-center justify-center tabular-nums"
          style={{ background: PRIORITY_COLORS[el.priority ?? "none"] }}
        >
          {el.number}
        </div>
        <div className="min-w-0 flex-1">
          <div className="text-[10px] font-semibold uppercase tracking-wider text-white/40 leading-none mb-1">
            {labels.scene}
            {el.priority && (
              <span style={{ color: PRIORITY_COLORS[el.priority] }}>
                {" · "}
                {labels.priorities[el.priority]}
              </span>
            )}
          </div>
          {editing ? (
            <input
              ref={titleRef}
              defaultValue={el.title}
              placeholder={labels.sceneTitlePlaceholder}
              onBlur={(e) => onCommit({ title: markersFirst(e.currentTarget.value) })}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  editorRef.current?.focus();
                }
              }}
              className="w-full bg-transparent text-[15px] font-semibold text-white/90 outline-none placeholder:text-white/30 select-text"
            />
          ) : (
            <div className={`text-[15px] font-semibold truncate ${el.title ? "text-white/90" : "text-white/30"} ${el.shot_status === "not_shot" ? "line-through decoration-white/40" : ""}`}>
              {el.title || labels.sceneTitlePlaceholder}
            </div>
          )}
        </div>
        <SceneShotBadge status={el.shot_status} />
      </div>
      {editing ? (
        // 2026-10-29, Lino: Drehzeit — Beginn / Ende / Dauer (two give the third) + 🔒
        <SceneTimeFields el={el} labels={labels} onCommit={onCommit} />
      ) : (
        !!(el.time || el.time_end || el.duration) && <SceneTimePill el={el} />
      )}
      {el.location_address && (
        <div className="px-3 pb-2">
          <PlacePill
            address={el.location_address}
            color={placeColor}
            size="xs"
            full
            href={mapsUrlForAddress(el.location_address)}
            trailing={
              onEditPlace ? (
                <button
                  type="button"
                  title={labels.changePlace}
                  aria-label={labels.changePlace}
                  onClick={onEditPlace}
                  className="flex h-5 w-5 cursor-pointer items-center justify-center rounded-full text-white/70 transition-colors hover:bg-white/15 hover:text-white"
                >
                  <PlaceChangeIcon />
                </button>
              ) : undefined
            }
          />
        </div>
      )}
      <div className="px-3">
        {generating ? (
          <div className="w-full aspect-video rounded-md bg-gradient-to-br from-violet-500/25 via-blue-500/15 to-transparent animate-pulse flex flex-col items-center justify-center gap-1.5 text-xs text-white/70">
            <span className="text-lg">✨</span>
            {labels.aiGenerating}
          </div>
        ) : el.image_src ? (
          // the image's own format; only extreme panoramas/strips get cropped
          <div
            className="relative w-full rounded-md overflow-hidden bg-white/5"
            style={{ aspectRatio: Math.min(3, Math.max(0.5, el.image_ratio ?? 16 / 9)) }}
          >
            <SharpImg
              {...imageSources(el.image_src, el.image_thumb_src, el.image_ratio ?? 16 / 9, (el.w - 24) * imgZoom, el.image_srcset)}
              alt=""
              draggable={false}
              onLoad={(e) => onImageSize(e.currentTarget.naturalWidth, e.currentTarget.naturalHeight)}
              className="object-cover pointer-events-none select-none"
            />
          </div>
        ) : editable ? (
          <div className="w-full aspect-video rounded-md border border-dashed border-white/20 flex flex-col items-center justify-center gap-2 p-2">
            <span className="text-xs text-white/40">{labels.addImage}</span>
            <div className="flex gap-1.5">
              <button
                data-no-drag
                onClick={onPickImage}
                className="flex items-center gap-1.5 rounded-lg bg-white/10 hover:bg-white/15 px-2.5 py-1.5 text-xs font-semibold text-white/80"
              >
                <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"><path d="M12 16V4M7 9l5-5 5 5M4 20h16" /></svg>
                {labels.uploadImage}
              </button>
              {onGenerate && (
                <button
                  data-no-drag
                  onClick={onGenerate}
                  className="flex items-center gap-1.5 rounded-lg bg-violet-500/20 hover:bg-violet-500/30 px-2.5 py-1.5 text-xs font-semibold text-violet-200"
                >
                  ✨ {labels.aiImage}
                </button>
              )}
            </div>
          </div>
        ) : (
          <div className="w-full aspect-video rounded-md bg-white/5" />
        )}
      </div>
      <div className="px-3.5 pt-2.5 pb-3 text-white/85">
        {editing ? (
          <div
            ref={editorRef}
            contentEditable
            suppressContentEditableWarning
            data-placeholder={labels.sceneTextPlaceholder}
            className="board-text outline-none cursor-text select-text min-h-[1.5em]"
            onInput={(e) => {
              e.currentTarget.dataset.empty = String(!e.currentTarget.textContent);
            }}
            onBlur={(e) => onCommit({ html: e.currentTarget.innerHTML })}
          />
        ) : (
          <div
            className="board-text"
            data-empty={textEmpty ? "true" : "false"}
            data-placeholder={labels.sceneTextPlaceholder}
            dangerouslySetInnerHTML={{ __html: sanitizeBoardHtml(el.html) }}
          />
        )}
      </div>
      {(editing ? lines.length > 0 : (el.dialogues?.length ?? 0) > 0) && (
        <div className="px-3 pb-2 flex flex-col gap-1.5">
          {(editing ? lines : el.dialogues ?? []).map((line, i) => (
            <div key={i} data-card-dialogue-done={!editing && el.dialogues_done?.[i] ? "1" : "0"} className="flex items-start gap-2 rounded-md bg-white/[0.05] border border-white/10 px-2.5 py-1.5">
              {!editing && el.dialogues_done?.[i] ? (
                // 2026-12-03 — ticked off in the shot list (read-only here)
                <span title={t("ideaBoard.dialogueDoneHint")} className="shrink-0 mt-[3px] w-3.5 h-3.5 rounded-full bg-[#4caf6d] flex items-center justify-center">
                  <svg width="8" height="8" viewBox="0 0 24 24" fill="none" stroke="white" strokeWidth="4" strokeLinecap="round" strokeLinejoin="round"><path d="M20 6 9 17l-5-5" /></svg>
                </span>
              ) : (
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="shrink-0 mt-[3px] text-violet-300">
                  <path d="M21 11.5a8.4 8.4 0 0 1-9 8.4 8.6 8.6 0 0 1-3.8-.9L3 21l1.9-5.2A8.4 8.4 0 1 1 21 11.5z" />
                </svg>
              )}
              {editing ? (
                <>
                  <input
                    ref={(n) => {
                      lineRefs.current[i] = n;
                    }}
                    value={line}
                    placeholder={labels.dialoguePlaceholder}
                    onChange={(e) => setLines(linesRef.current.map((l, j) => (j === i ? e.target.value : l)))}
                    onBlur={() => commitLines(linesRef.current)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") {
                        e.preventDefault();
                        addLine();
                      }
                    }}
                    className="min-w-0 flex-1 bg-transparent text-sm italic text-white/90 outline-none placeholder:text-white/30 select-text"
                  />
                  <button
                    data-no-drag
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => {
                      const next = linesRef.current.filter((_, j) => j !== i);
                      setLines(next);
                      commitLines(next);
                    }}
                    title={labels.removeDialogue}
                    aria-label={labels.removeDialogue}
                    className="shrink-0 w-5 h-5 rounded-md text-white/40 hover:text-white hover:bg-white/10 flex items-center justify-center"
                  >
                    <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round"><path d="M18 6 6 18M6 6l12 12" /></svg>
                  </button>
                </>
              ) : (
                <span className={`min-w-0 flex-1 text-sm italic break-words ${el.dialogues_done?.[i] ? "line-through text-white/40" : "text-white/80"}`}>{line}</span>
              )}
            </div>
          ))}
        </div>
      )}
      {editable && (
        <div className="px-3 pb-3">
          <button
            data-no-drag
            onMouseDown={(e) => editing && e.preventDefault()}
            onClick={() => (editing ? addLine() : onRequestDialogue())}
            className="w-full rounded-lg border border-dashed border-white/15 text-white/45 hover:text-white/80 hover:border-white/35 text-xs font-semibold py-1.5 flex items-center justify-center gap-1.5 transition-colors"
          >
            <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round"><path d="M12 5v14M5 12h14" /></svg>
            {labels.addDialogue}
          </button>
        </div>
      )}
    </div>
  );
}

/** 2026-12-03, Lino: the linked shot-list scene's «Tick off» / «Cancel» on the card (read-only mirror, server-written) */
export function SceneShotBadge({ status, size = "sm" }: { status?: "done" | "not_shot"; size?: "sm" | "lg" }) {
  const { t } = useLanguage();
  if (status !== "done" && status !== "not_shot") return null;
  const done = status === "done";
  return (
    <span
      data-shot-badge={status}
      title={t(done ? "ideaBoard.shotDoneHint" : "ideaBoard.shotCancelHint")}
      className={`shrink-0 inline-flex items-center gap-1 rounded-full font-semibold whitespace-nowrap ${
        size === "lg" ? "h-8 px-3 text-sm" : "h-6 px-2 text-[11px]"
      } ${done ? "bg-emerald-500/20 text-emerald-300" : "bg-red-500/20 text-red-300"}`}
    >
      <svg width={size === "lg" ? 13 : 10} height={size === "lg" ? 13 : 10} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3.5" strokeLinecap="round" strokeLinejoin="round">
        {done ? <path d="M20 6 9 17l-5-5" /> : <path d="M18 6 6 18M6 6l12 12" />}
      </svg>
      {t(done ? "ideaBoard.shotDone" : "ideaBoard.shotCancel")}
    </span>
  );
}

function SceneTimePill({ el }: { el: SceneElement }) {
  const t = sceneTimes(el);
  const range = t.start !== null && t.end !== null ? `${fromMin(t.start)}–${fromMin(t.end)}${t.endNextDay ? " (+1)" : ""}` : t.start !== null ? fromMin(t.start) : t.end !== null ? `–${fromMin(t.end)}` : "";
  return (
    <div className="px-3 pb-2">
      <span className="inline-flex items-center gap-1.5 rounded-full bg-white/[0.07] border border-white/10 px-2 py-[3px] text-[11px] font-semibold tabular-nums text-white/80">
        <ClockGlyph />
        {el.date && /^\d{4}-\d{2}-\d{2}$/.test(el.date) && <span className="font-medium text-white/60">{`${el.date.slice(8, 10)}.${el.date.slice(5, 7)}.`}</span>}
        {range}
        {t.duration !== null && <span className="font-medium text-white/50">{range ? "· " : ""}{formatDuration(t.duration)}</span>}
        {el.time_fixed && <LockGlyph locked />}
      </span>
    </div>
  );
}

/** Beginn / Ende / Dauer inputs in the scene card's edit mode; a field shows
 * the card's (derived) value again as soon as it isn't being typed in */
function SceneTimeFields({ el, labels, onCommit }: { el: SceneElement; labels: ElementViewLabels; onCommit: (patch: ScenePatch) => void }) {
  const t = sceneTimes(el);
  const shown = {
    time: t.start === null ? "" : fromMin(t.start),
    time_end: t.end === null ? "" : fromMin(t.end),
    duration: formatDuration(t.duration),
  };
  const [draft, setDraft] = useState<Partial<Record<TimeField, string>>>({});
  const value = (f: TimeField) => draft[f] ?? shown[f];
  const commit = (f: TimeField) => {
    const v = draft[f];
    setDraft((d) => {
      const n = { ...d };
      delete n[f];
      return n;
    });
    if (v === undefined || v === shown[f]) return;
    onCommit({ timeEdit: { field: f, value: f === "duration" ? parseDuration(v) : parseTimeInput(v) } });
  };
  const input = "w-full min-w-0 rounded-md bg-white/[0.07] border border-white/10 px-1.5 py-1 text-[12px] tabular-nums text-white/90 outline-none focus:border-blue-400/60 [color-scheme:dark] select-text";
  const head = "flex items-center gap-1 text-[9px] font-semibold uppercase tracking-wider text-white/45";
  return (
    <>
    {/* 2026-11-18, Lino: shooting day of the card — the Timetable shows one block per day */}
    <label className="px-3 pb-2 flex flex-col gap-1">
      <span className={head}>{labels.sceneDate}</span>
      <input
        type="date"
        data-scene-date
        value={el.date ?? ""}
        onChange={(e) => onCommit({ date: e.target.value || null })}
        className={input}
      />
    </label>
    <div className="px-3 pb-2 flex items-end gap-1.5">
      {(["time", "time_end"] as const).map((f) => (
        <label key={f} className="flex min-w-0 flex-1 flex-col gap-1">
          <span className={head}>
            {f === "time" && <ClockGlyph />}
            {f === "time" ? labels.sceneTimeFrom : labels.sceneTimeTo}
          </span>
          {/* plain text, always 24 h (a type="time" field shows AM/PM in English browsers and is
              too wide for the card); 8 / 800 / 8:30 / 8.30 are understood */}
          <input
            type="text"
            inputMode="numeric"
            placeholder="--:--"
            value={value(f)}
            onChange={(e) => setDraft((d) => ({ ...d, [f]: e.target.value }))}
            onBlur={() => commit(f)}
            onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
            className={input}
          />
        </label>
      ))}
      <label className="flex w-[68px] shrink-0 flex-col gap-1">
        <span className={head}>{labels.sceneDuration}</span>
        <input
          type="text"
          inputMode="numeric"
          value={value("duration")}
          placeholder={labels.sceneDurationPlaceholder}
          onChange={(e) => setDraft((d) => ({ ...d, duration: e.target.value }))}
          onBlur={() => commit("duration")}
          onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
          className={input}
        />
      </label>
      <button
        data-no-drag
        type="button"
        onMouseDown={(e) => e.preventDefault()}
        onClick={() => onCommit({ time_fixed: !el.time_fixed })}
        title={el.time_fixed ? labels.sceneUnfix : labels.sceneFix}
        aria-label={el.time_fixed ? labels.sceneUnfix : labels.sceneFix}
        aria-pressed={!!el.time_fixed}
        className={`mb-[1px] flex h-[26px] w-[26px] shrink-0 items-center justify-center rounded-md border transition-colors ${el.time_fixed ? "border-amber-400/40 bg-amber-400/20 text-amber-300" : "border-white/10 text-white/40 hover:bg-white/10 hover:text-white/80"}`}
      >
        <LockGlyph locked={!!el.time_fixed} />
      </button>
    </div>
    </>
  );
}

function LockGlyph({ locked }: { locked: boolean }) {
  return (
    <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" className="shrink-0">
      <rect x="4" y="11" width="16" height="10" rx="2" />
      <path d={locked ? "M8 11V7a4 4 0 0 1 8 0v4" : "M8 11V7a4 4 0 0 1 7.5-2"} />
    </svg>
  );
}

function ClockGlyph() {
  return (
    <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" className="shrink-0">
      <circle cx="12" cy="12" r="9" />
      <path d="M12 7v5l3 2" />
    </svg>
  );
}

/** Reports the content's height when it needs more than el.h (text grows).
 * With `exact`, also when it needs less — link cards follow their content
 * both ways (a playing video makes them taller, closing it shrinks them). */
function useGrowToContent(ref: React.RefObject<HTMLElement | null>, height: number, onMeasure: (h: number) => void, exact = false) {
  const heightRef = useRef(height);
  heightRef.current = height;
  const cb = useRef(onMeasure);
  cb.current = onMeasure;
  useEffect(() => {
    const node = ref.current;
    if (!node) return;
    const check = () => {
      // offsetHeight is layout size, unaffected by the board's scale transform
      const h = node.offsetHeight;
      if (h > heightRef.current + 1 || (exact && h < heightRef.current - 1)) cb.current(h);
    };
    check();
    const ro = new ResizeObserver(check);
    ro.observe(node);
    return () => ro.disconnect();
  }, [ref, exact]);
}

function TextNode({
  el,
  editing,
  placeholder,
  onCommit,
  onMeasure,
}: {
  el: TextElement | StickyElement;
  editing: boolean;
  placeholder: string;
  onCommit: (html: string, opts?: { keepEditing?: boolean }) => void;
  onMeasure: (h: number) => void;
}) {
  const sticky = el.type === "sticky" ? STICKY_STYLES[el.color] ?? STICKY_STYLES.yellow : null;
  const style = el.type === "text" ? TEXT_COLOR_STYLES[el.color] ?? TEXT_COLOR_STYLES.default : TEXT_COLOR_STYLES.default;
  const cardRef = useRef<HTMLDivElement>(null);
  const editorRef = useRef<HTMLDivElement>(null);
  useGrowToContent(cardRef, el.h, onMeasure);

  useLayoutEffect(() => {
    const node = editorRef.current;
    if (!editing || !node) return;
    node.innerHTML = sanitizeBoardHtml(el.html);
    node.dataset.empty = String(!node.textContent);
    node.focus({ preventScroll: true });
    const range = document.createRange();
    range.selectNodeContents(node);
    range.collapse(false);
    const sel = window.getSelection();
    sel?.removeAllRanges();
    sel?.addRange(range);
    try {
      document.execCommand("styleWithCSS", false, "false");
      document.execCommand("defaultParagraphSeparator", false, "div");
    } catch {
      // older engines — harmless
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editing]);

  const isEmpty = !el.html || !el.html.replace(/<[^>]*>/g, "").trim();
  return (
    <div
      ref={cardRef}
      className={sticky ? "relative board-sticky rounded-[2px] px-5 pt-7 pb-6" : "rounded-lg px-3.5 py-3 shadow-[0_2px_10px_rgba(0,0,0,0.35)]"}
      style={
        sticky
          ? {
              // paper with a slightly darker glue strip at the top and a
              // lifted, curling bottom edge (shadow strongest at the corners)
              background: `linear-gradient(180deg, ${sticky.glue} 0, ${sticky.paper} 22px, ${sticky.paper} 100%)`,
              color: "#2b2a26",
              minHeight: Math.max(el.h, el.w),
              textAlign: el.align ?? "left",
            }
          : {
              background: style.bg,
              color: style.fg,
              border: `1px solid ${style.border}`,
              minHeight: el.h,
              textAlign: el.align ?? "left",
              boxShadow: el.type === "text" && el.color === "transparent" ? "none" : undefined,
            }
      }
    >
      {editing ? (
        <div
          ref={editorRef}
          contentEditable
          suppressContentEditableWarning
          data-placeholder={placeholder}
          className="board-text outline-none cursor-text select-text min-h-[1.5em]"
          onInput={(e) => {
            const node = e.currentTarget;
            node.dataset.empty = String(!node.textContent);
          }}
          onBlur={(e) => {
            // 2026-11-11, Lino: «Emoji im Textfeld löscht die Textbox / fügt nichts ein» — the macOS
            // emoji palette (and any app switch) takes the WINDOW's focus: the box gets a blur although
            // nobody left it. Ending the edit there unmounted the editor (nowhere for the emoji to go)
            // and dropped a still-empty new box. Now the edit goes on (focus comes back to this field),
            // only the text so far is saved, never deleted.
            if (typeof document !== "undefined" && !document.hasFocus()) {
              onCommit(e.currentTarget.innerHTML, { keepEditing: true });
              return;
            }
            onCommit(e.currentTarget.innerHTML);
          }}
        />
      ) : (
        <div
          className="board-text"
          data-empty={isEmpty ? "true" : "false"}
          data-placeholder={placeholder}
          dangerouslySetInnerHTML={{ __html: sanitizeBoardHtml(el.html) }}
        />
      )}
    </div>
  );
}

function ColorNode({ el, onMeasure }: { el: ColorElement; onMeasure: (h: number) => void }) {
  const ref = useRef<HTMLDivElement>(null);
  useGrowToContent(ref, el.h, onMeasure, true);
  const codes = colorCodes(el.hex);
  return (
    <div ref={ref} className="rounded-lg bg-[#232325] border border-white/10 p-2.5 shadow-[0_2px_10px_rgba(0,0,0,0.35)]">
      <div className="w-full aspect-square rounded-md border border-black/20" style={{ background: el.hex }} />
      {el.name && <div className="text-sm font-semibold text-white/90 mt-2.5 truncate">{el.name}</div>}
      <dl className={`grid grid-cols-[auto_1fr] gap-x-2.5 gap-y-0.5 text-[11px] font-mono ${el.name ? "mt-1" : "mt-2.5"}`}>
        {(["hex", "rgb", "hsl", "cmyk"] as const).map((k) => (
          <div key={k} className="contents">
            <dt className="uppercase text-white/35">{k}</dt>
            <dd className="text-white/80 truncate select-text">{codes[k]}</dd>
          </div>
        ))}
      </dl>
    </div>
  );
}

function PaletteNode({ el, labels, onMeasure }: { el: PaletteElement; labels: ElementViewLabels; onMeasure: (h: number) => void }) {
  const ref = useRef<HTMLDivElement>(null);
  useGrowToContent(ref, el.h, onMeasure, true);
  return (
    <div ref={ref} className="rounded-lg bg-[#232325] border border-white/10 p-3 shadow-[0_2px_10px_rgba(0,0,0,0.35)]">
      <div className="text-[10px] font-semibold uppercase tracking-wider text-white/40 mb-0.5">{labels.palette}</div>
      {el.title && <div className="text-sm font-semibold text-white/90 mb-2 truncate">{el.title}</div>}
      <div className="flex rounded-md overflow-hidden h-20 mt-1.5">
        {el.colors.map((c, i) => (
          <div key={i} className="flex-1" style={{ background: c }} />
        ))}
      </div>
      <div className="flex mt-1.5">
        {el.colors.map((c, i) => (
          <div key={i} className="flex-1 min-w-0 text-center text-[10px] font-mono uppercase text-white/55 truncate">
            {c}
          </div>
        ))}
      </div>
    </div>
  );
}

function LocationNode({ el, labels, onMeasure }: { el: LocationElement; labels: ElementViewLabels; onMeasure: (h: number) => void }) {
  const ref = useRef<HTMLDivElement>(null);
  useGrowToContent(ref, el.h, onMeasure, true);
  return (
    <div ref={ref} className="rounded-lg bg-[#232325] border border-white/10 overflow-hidden shadow-[0_2px_10px_rgba(0,0,0,0.35)]">
      {typeof el.lat === "number" && typeof el.lng === "number" ? (
        <LocationMap lat={el.lat} lng={el.lng} style={el.map_style ?? "map"} w={el.w - 2} fallbackSrc={el.image_src} />
      ) : el.image_src ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={el.image_src} alt="" draggable={false} className="w-full aspect-[64/34] object-cover bg-white/5 pointer-events-none select-none" />
      ) : (
        <div className="w-full aspect-[64/34] bg-white/5 flex items-center justify-center text-3xl">📍</div>
      )}
      <div className="p-3">
        <div className="text-[10px] font-semibold uppercase tracking-wider text-white/40 mb-0.5">📍 {labels.location}</div>
        {el.title && <div className="text-sm font-semibold text-white/90 truncate">{el.title}</div>}
        {el.address && <div className="text-xs text-white/60 mt-0.5 line-clamp-2">{el.address}</div>}
        <a
          data-no-drag
          href={googleMapsLink(el)}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex items-center gap-1 mt-2 text-xs font-semibold text-blue-300 hover:text-blue-200"
        >
          {labels.openInMaps} ↗
        </a>
      </div>
    </div>
  );
}

// 2026-10-09 (board templates): an empty slot — dashed frame, what belongs
// here, and how to fill it (drop a file / double-click)
const PLACEHOLDER_ICONS: Record<PlaceholderSlot, string> = { image: "🖼", video: "🎬", audio: "🎵", pdf: "📄", file: "📎", link: "🔗", color: "🎨" };
function PlaceholderNode({ el, editable, labels }: { el: PlaceholderElement; editable: boolean; labels: ElementViewLabels }) {
  const hint = el.slot === "link" ? labels.placeholderHint.link : el.slot === "color" ? labels.placeholderHint.color : labels.placeholderHint.file;
  const small = el.h < 110 || el.w < 160;
  return (
    <div className="w-full h-full rounded-lg border-2 border-dashed border-white/20 bg-white/[0.03] flex flex-col items-center justify-center text-center px-3 gap-1 overflow-hidden">
      <div className={small ? "text-lg leading-none" : "text-3xl leading-none"}>{PLACEHOLDER_ICONS[el.slot] ?? "📎"}</div>
      <div className="text-sm font-semibold text-white/70 truncate max-w-full">{el.title || labels.placeholder[el.slot] || labels.placeholder.file}</div>
      {editable && !small && <div className="text-[11px] text-white/40 leading-snug">{hint}</div>}
    </div>
  );
}

function ImageNode({ el, onNaturalSize, missing }: { el: MediaElement; onNaturalSize: (w: number, h: number) => void; missing: string }) {
  const imgZoom = useContext(BoardImageZoomContext);
  // 2026-11-18 (iOS app embed): «off» = placeholder; «still» = an animated GIF shows its still thumb until tapped
  const [gifOn, setGifOn] = useState(false);
  const isGif = el.mime === "image/gif" || /\.gif$/i.test(el.name || "");
  if (boardImageConfig.media === "off") return <MediaPlaceholder el={el} kind={isGif ? "GIF" : "Image"} />;
  if (boardImageConfig.media === "still" && isGif && !gifOn && el.thumb_src) {
    return (
      <div data-gif-still className="relative w-full h-full rounded-lg overflow-hidden shadow-[0_2px_10px_rgba(0,0,0,0.35)] bg-white/5" onDoubleClick={() => setGifOn(true)} onClick={() => setGifOn(true)}>
        {/* eslint-disable-next-line @next/next/no-img-element -- presigned R2 still */}
        <img src={el.thumb_src} alt={el.name || ""} draggable={false} className="absolute inset-0 w-full h-full object-cover pointer-events-none select-none" />
        <span className="absolute left-2 bottom-2 rounded bg-black/60 px-1.5 py-0.5 text-[10px] font-bold text-white pointer-events-none">GIF ▶</span>
      </div>
    );
  }
  if (!el.src) {
    return (
      <div className="w-full h-full rounded-lg bg-[#232325] border border-white/10 flex items-center justify-center text-xs text-white/40">
        {missing}
      </div>
    );
  }
  return (
    <div className="relative w-full h-full rounded-lg overflow-hidden shadow-[0_2px_10px_rgba(0,0,0,0.35)] bg-white/5">
      <SharpImg
        {...imageSources(el.src, el.thumb_src, el.w / Math.max(1, el.h), el.w * imgZoom, el.srcset)}
        alt={el.name || ""}
        draggable={false}
        className="object-cover pointer-events-none select-none"
        onLoad={(e) => onNaturalSize(e.currentTarget.naturalWidth, e.currentTarget.naturalHeight)}
      />
    </div>
  );
}

/** 2026-11-09, Lino: one medium at a time — starting a video / audio on the board pauses the others */
function pauseOtherMedia(me: HTMLMediaElement) {
  document.querySelectorAll<HTMLMediaElement>("video, audio").forEach((m) => {
    if (m !== me && !m.paused) m.pause();
  });
}

/** 2026-11-18 (iOS app embed, boardImageConfig.media): a stand-in without any media element — «off» = name + type */
function MediaPlaceholder({ el, kind }: { el: MediaElement; kind: string }) {
  return (
    <div data-media-placeholder className="w-full h-full rounded-lg bg-[#232325] border border-white/10 flex flex-col items-center justify-center gap-1 px-2 text-center">
      <span className="text-[11px] font-semibold uppercase tracking-wider text-white/45">{kind}</span>
      <span className="max-w-full truncate text-xs text-white/70">{el.name || kind}</span>
    </div>
  );
}

/** 2026-11-18 — «still» mode: the poster as a plain <img> + play button; a tap creates THE one <video> on the board
 * (any other one unmounts), pausing / ending / scrolling away removes it again (src cleared, load()) */
function StillVideoNode({ el, editable, voted }: { el: MediaElement; editable?: boolean; voted?: boolean }) {
  const canDownload = !!useContext(BoardDownloadContext);
  const [active, setActive] = useState(() => activeBoardVideo() === el.id);
  const toggleRef = useRef<HTMLDivElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  useEffect(() => onActiveBoardVideo((id) => setActive(id === el.id)), [el.id]);
  useEffect(() => {
    const node = toggleRef.current;
    if (!node) return;
    const on = () => setActiveBoardVideo(el.id);
    const fs = () => { if (el.src) { setActiveBoardVideo(null); openVideoFullscreen(el.src, el.thumb_src, el.name); } };
    node.addEventListener("subshot-video-activate", on);
    node.addEventListener("subshot-video-fullscreen", fs);
    return () => { node.removeEventListener("subshot-video-activate", on); node.removeEventListener("subshot-video-fullscreen", fs); };
  }, [el.id, el.src, el.thumb_src, el.name, active]);
  useEffect(() => {
    const v = videoRef.current;
    return () => {
      // free the decoder right away (WebKit keeps it otherwise)
      if (v) { v.pause(); v.removeAttribute("src"); v.load(); }
    };
  }, [active]);
  useEffect(() => () => { if (activeBoardVideo() === el.id) setActiveBoardVideo(null); }, [el.id]);
  const stop = () => { if (activeBoardVideo() === el.id) setActiveBoardVideo(null); };
  return (
    <div className="relative w-full h-full">
      <span className="absolute bottom-full left-0 right-0 mb-1 truncate text-[12px] leading-4 font-medium text-white/60 pointer-events-none select-none" style={{ paddingLeft: voted ? 26 : 2 }}>
        {el.name || "Video"}
      </span>
      <div title={el.name || "Video"} className="w-full h-full rounded-lg overflow-hidden bg-black border border-white/10 flex flex-col shadow-[0_2px_10px_rgba(0,0,0,0.35)]">
        {active && el.src ? (
          <video
            ref={videoRef}
            data-board-player
            src={el.src}
            controls
            autoPlay
            playsInline
            controlsList={canDownload ? undefined : "nodownload"}
            disablePictureInPicture
            poster={el.thumb_src ?? undefined}
            data-no-drag
            className="flex-1 min-h-0 w-full bg-black object-contain"
            onPlay={(e) => pauseOtherMedia(e.currentTarget)}
            onPause={stop}
            onEnded={stop}
          />
        ) : (
          <div className="relative flex-1 min-h-0">
            {el.thumb_src && (
              // eslint-disable-next-line @next/next/no-img-element -- presigned R2 poster
              <img data-video-still src={el.thumb_src} alt="" draggable={false} className="absolute inset-0 w-full h-full object-contain pointer-events-none select-none" />
            )}
            <div
              ref={toggleRef}
              data-no-drag={editable ? undefined : true}
              data-video-toggle
              role="button"
              aria-label="Play"
              onPointerDown={editable ? undefined : markPress}
              onClick={editable ? undefined : () => (isPhoneBoard() && el.src ? shortPress() && openVideoFullscreen(el.src, el.thumb_src, el.name) : setActiveBoardVideo(el.id))}
              className="absolute inset-0 cursor-pointer flex items-center justify-center"
            >
              <span className="flex items-center justify-center w-14 h-14 max-w-[40%] max-h-[40%] aspect-square rounded-full bg-black/55 text-white shadow-lg pointer-events-none">
                <svg width="26" height="26" viewBox="0 0 24 24" fill="currentColor" className="ml-1"><path d="M8 5v14l11-7z" /></svg>
              </span>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

function VideoNode({ el, onNaturalSize, editable, voted }: { el: MediaElement; onNaturalSize: (w: number, h: number) => void; editable?: boolean; voted?: boolean }) {
  if (boardImageConfig.media === "off") return <MediaPlaceholder el={el} kind="Video" />;
  if (boardImageConfig.media === "still") return <StillVideoNode el={el} editable={editable} voted={voted} />;
  return <FullVideoNode el={el} onNaturalSize={onNaturalSize} editable={editable} voted={voted} />;
}

function FullVideoNode({ el, onNaturalSize, editable, voted }: { el: MediaElement; onNaturalSize: (w: number, h: number) => void; editable?: boolean; voted?: boolean }) {
  const canDownload = !!useContext(BoardDownloadContext);
  // 2026-11-09, Lino: "mit einem Klick aufs Video das Video starten oder stoppen — jetzt muss man immer auf
  // den kleinen Play-Button": a click / tap anywhere on the picture plays or pauses. A layer over the
  // picture takes the click (the native player never sees it → no double toggle); the bottom strip with
  // the player's own controls (scrubbing, volume, fullscreen) stays native. data-no-drag: on the team's
  // board the click also selects the card as before (the whole picture drags the card).
  const videoRef = useRef<HTMLVideoElement>(null);
  const toggleRef = useRef<HTMLDivElement>(null);
  const [playing, setPlaying] = useState(false);
  useEffect(() => {
    const node = toggleRef.current;
    if (!node) return;
    const fs = () => { if (el.src) { videoRef.current?.pause(); openVideoFullscreen(el.src, el.thumb_src, el.name); } };
    node.addEventListener("subshot-video-fullscreen", fs);
    return () => node.removeEventListener("subshot-video-fullscreen", fs);
  }, [el.src, el.thumb_src, el.name]);
  function toggle() {
    const v = videoRef.current;
    if (!v) return;
    if (v.paused || v.ended) void v.play().catch(() => {});
    else v.pause();
  }
  return (
    <div className="relative w-full h-full">
    <span
      className="absolute bottom-full left-0 right-0 mb-1 truncate text-[12px] leading-4 font-medium text-white/60 pointer-events-none select-none"
      style={{ paddingLeft: voted ? 26 : 2 }}
    >
      {el.name || "Video"}
    </span>
    <div title={el.name || "Video"} className="w-full h-full rounded-lg overflow-hidden bg-black border border-white/10 flex flex-col shadow-[0_2px_10px_rgba(0,0,0,0.35)]">
      {el.src ? (
        <div className="relative flex-1 min-h-0 flex">
          <video
            ref={videoRef}
            src={el.src}
            controls
            // no download in the player's menu where downloads are off (client view)
            controlsList={canDownload ? undefined : "nodownload"}
            disablePictureInPicture={!canDownload}
            playsInline
            // with a poster nothing of the video loads until it's played
            poster={el.thumb_src ?? undefined}
            preload={el.thumb_src ? "none" : "metadata"}
            data-no-drag
            className="flex-1 min-h-0 w-full bg-black object-contain"
            onLoadedMetadata={(e) => onNaturalSize(e.currentTarget.videoWidth, e.currentTarget.videoHeight)}
            onPlay={(e) => {
              setPlaying(true);
              // 2026-11-09, Lino: "klickt man auf ein anderes Video, wird das vorherige automatisch gestoppt"
              // — only one video / audio plays at a time on the board
              pauseOtherMedia(e.currentTarget);
            }}
            onPause={() => setPlaying(false)}
            onEnded={() => setPlaying(false)}
          />
          {/* editable board (2026-11-09): no data-no-drag — the whole picture drags the card, the board
              plays / pauses on a click without movement (IdeaBoard, data-video-toggle); read-only views
              (client preview) keep their own click */}
          <div
            ref={toggleRef}
            data-no-drag={editable ? undefined : true}
            data-video-toggle
            role="button"
            aria-label={playing ? "Pause" : "Play"}
            onPointerDown={editable ? undefined : markPress}
            onClick={editable ? undefined : () => (isPhoneBoard() && el.src ? shortPress() && openVideoFullscreen(el.src, el.thumb_src, el.name) : toggle())}
            className="absolute inset-x-0 top-0 bottom-12 cursor-pointer flex items-center justify-center"
          >
            {!playing && (
              <span className="flex items-center justify-center w-14 h-14 max-w-[40%] max-h-[40%] aspect-square rounded-full bg-black/55 text-white shadow-lg pointer-events-none">
                <svg width="26" height="26" viewBox="0 0 24 24" fill="currentColor" className="ml-1"><path d="M8 5v14l11-7z" /></svg>
              </span>
            )}
          </div>
        </div>
      ) : (
        <div className="flex-1 bg-black" />
      )}
    </div>
    </div>
  );
}

function AudioNode({ el }: { el: MediaElement }) {
  const canDownload = !!useContext(BoardDownloadContext);
  return (
    <div className="w-full h-full rounded-lg bg-[#232325] border border-white/10 p-3 flex flex-col justify-between gap-2 shadow-[0_2px_10px_rgba(0,0,0,0.35)]">
      <div className="flex items-center gap-2.5 min-w-0">
        <div className="w-9 h-9 shrink-0 rounded-lg bg-violet-500/20 text-violet-300 flex items-center justify-center">
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M9 18V5l12-2v13" /><circle cx="6" cy="18" r="3" /><circle cx="18" cy="16" r="3" /></svg>
        </div>
        <span className="text-sm text-white/85 truncate">{el.name || "Audio"}</span>
      </div>
      {el.src && (
        <audio
          src={el.src}
          controls
          controlsList={canDownload ? undefined : "nodownload"}
          preload="metadata"
          data-no-drag
          className="w-full h-9"
          onPlay={(e) => pauseOtherMedia(e.currentTarget)}
        />
      )}
    </div>
  );
}

function FileNode({ el, labels }: { el: MediaElement; labels: ElementViewLabels }) {
  const isPdf = el.type === "pdf";
  // the client view has no downloads: the file is only shown, not opened
  const canDownload = !!useContext(BoardDownloadContext);
  return (
    <div className="w-full h-full rounded-lg bg-[#232325] border border-white/10 p-3 flex items-center gap-3 shadow-[0_2px_10px_rgba(0,0,0,0.35)]">
      <div className={`w-11 h-14 shrink-0 rounded-md flex items-end justify-center pb-1.5 text-[10px] font-bold ${isPdf ? "bg-red-500/20 text-red-300" : "bg-white/10 text-white/60"}`}>
        {isPdf ? "PDF" : (el.name.split(".").pop() ?? "").slice(0, 4).toUpperCase()}
      </div>
      <div className="min-w-0 flex-1">
        <div className="text-sm text-white/90 font-medium line-clamp-2 break-words">{el.name || labels.fileFallback || "Datei"}</div>
        <div className="text-xs text-white/40 mt-0.5">{formatBytes(el.size)}</div>
        {el.src && canDownload && (
          <a
            href={el.src}
            target="_blank"
            rel="noopener noreferrer"
            data-no-drag
            className="inline-block mt-1.5 text-xs font-semibold text-blue-400 hover:text-blue-300"
          >
            {labels.open} ↗
          </a>
        )}
      </div>
    </div>
  );
}

function LinkNode({
  el,
  onMeasure,
  labels,
}: {
  el: LinkElement;
  onMeasure: (h: number) => void;
  editable: boolean;
  labels: ElementViewLabels;
}) {
  const ref = useRef<HTMLDivElement>(null);
  useGrowToContent(ref, el.h, onMeasure, true);
  const embed = videoEmbedFor(el.url);
  const [playing, setPlaying] = useState(false);
  return (
    <div
      ref={ref}
      className="rounded-lg bg-[#232325] border border-white/10 overflow-hidden shadow-[0_2px_10px_rgba(0,0,0,0.35)]"
    >
      {embed && playing ? (
        <div className="relative w-full bg-black" style={{ aspectRatio: String(embed.aspect) }} data-no-drag>
          {embed.kind === "iframe" ? (
            <iframe
              src={embed.src}
              title={el.title || el.url}
              className="absolute inset-0 w-full h-full"
              allow="autoplay; encrypted-media; picture-in-picture; fullscreen; clipboard-write"
              allowFullScreen
            />
          ) : (
            <video src={embed.src} controls autoPlay playsInline className="absolute inset-0 w-full h-full object-contain" />
          )}
          <button
            data-no-drag
            onClick={() => setPlaying(false)}
            aria-label={labels.stop}
            title={labels.stop}
            className="absolute top-2 right-2 w-7 h-7 rounded-full bg-black/60 text-white flex items-center justify-center hover:bg-black/80"
          >
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round"><path d="M18 6 6 18M6 6l12 12" /></svg>
          </button>
        </div>
      ) : embed ? (
        <div className="relative w-full aspect-[1.91/1] bg-black/40">
          {el.image_src && (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={el.image_src} alt="" draggable={false} className="absolute inset-0 w-full h-full object-cover pointer-events-none select-none" />
          )}
          <button
            data-no-drag
            onClick={() => setPlaying(true)}
            aria-label={labels.play}
            title={labels.play}
            className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 w-14 h-14 rounded-full bg-black/60 hover:bg-black/80 hover:scale-105 transition-transform text-white flex items-center justify-center shadow-xl backdrop-blur-sm"
          >
            <svg width="22" height="22" viewBox="0 0 24 24" fill="currentColor"><path d="M8 5v14l11-7z" /></svg>
          </button>
        </div>
      ) : (
        el.image_src && (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={el.image_src} alt="" draggable={false} className="w-full aspect-[1.91/1] object-cover bg-white/5 pointer-events-none select-none" />
        )
      )}
      <div className="p-3">
        <div className="text-sm font-semibold text-white/90 line-clamp-2 break-words">{el.title || hostOf(el.url)}</div>
        {el.description && <div className="text-xs text-white/55 mt-1 line-clamp-3 break-words">{el.description}</div>}
        <a
          href={el.url}
          target="_blank"
          rel="noopener noreferrer"
          data-no-drag
          title={labels.open}
          className="mt-2 flex items-center gap-1.5 text-xs text-blue-400 hover:text-blue-300 min-w-0"
        >
          <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" className="shrink-0"><path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71" /><path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71" /></svg>
          <span className="truncate">{el.site_name || hostOf(el.url)}</span>
        </a>
      </div>
    </div>
  );
}

export function strokePath(points: [number, number][]): string {
  if (points.length === 0) return "";
  if (points.length === 1) {
    const [x, y] = points[0];
    return `M ${x} ${y} L ${x + 0.01} ${y + 0.01}`;
  }
  // quadratic curves through midpoints — smooth without a dependency
  let d = `M ${points[0][0]} ${points[0][1]}`;
  for (let i = 1; i < points.length - 1; i++) {
    const [x, y] = points[i];
    const [nx, ny] = points[i + 1];
    d += ` Q ${x} ${y} ${(x + nx) / 2} ${(y + ny) / 2}`;
  }
  const last = points[points.length - 1];
  d += ` L ${last[0]} ${last[1]}`;
  return d;
}

function DrawingNode({ el }: { el: DrawingElement }) {
  const d = strokePath(el.points);
  return (
    <svg width={el.w} height={el.h} className="absolute inset-0 overflow-visible pointer-events-none">
      {/* wide invisible path = comfortable hit area for selecting a thin stroke */}
      <path d={d} fill="none" stroke="transparent" strokeWidth={el.stroke_width + 14} strokeLinecap="round" strokeLinejoin="round" style={{ pointerEvents: "stroke" }} />
      <path d={d} fill="none" stroke={el.color} strokeWidth={el.stroke_width} strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

function TodoWrapper({ el, editable, labels, onMeasure }: { el: Extract<BoardElement, { type: "todo" }>; editable: boolean; labels: ElementViewLabels; onMeasure: (h: number) => void }) {
  const ref = useRef<HTMLDivElement>(null);
  // follows its content both ways (items come and go, the @ picker opens)
  useGrowToContent(ref, el.h, onMeasure, true);
  return (
    <div ref={ref}>
      <TodoNode el={el} editable={editable} labels={labels} />
    </div>
  );
}

function previewOf(el: BoardElement): string | null {
  if (el.type === "image") return el.src ?? null;
  if (el.type === "scene" || el.type === "link") return el.image_src ?? null;
  return null;
}

function GroupNode({
  el,
  members,
  editing,
  labels,
  onToggle,
  onCommitTitle,
}: {
  el: GroupElement;
  members: BoardElement[];
  editing: boolean;
  labels: ElementViewLabels;
  onToggle: () => void;
  onCommitTitle: (title: string) => void;
}) {
  const titleRef = useRef<HTMLInputElement>(null);
  useLayoutEffect(() => {
    if (editing && titleRef.current) {
      titleRef.current.focus({ preventScroll: true });
      titleRef.current.select();
    }
  }, [editing]);

  const title = editing ? (
    <input
      ref={titleRef}
      defaultValue={el.title}
      placeholder={labels.groupNamePlaceholder}
      onBlur={(e) => onCommitTitle(e.currentTarget.value)}
      onKeyDown={(e) => {
        if (e.key === "Enter") e.currentTarget.blur();
      }}
      className="min-w-0 flex-1 bg-transparent text-sm font-semibold text-white/90 outline-none select-text"
    />
  ) : (
    <span data-group-title className={`min-w-0 flex-1 truncate text-sm font-semibold ${el.title ? "text-white/85" : "text-white/40"}`}>{el.title || labels.group}</span>
  );
  const clientDl = useContext(BoardClientDownloadContext);
  const count = (
    <span className="shrink-0 text-xs text-white/40 tabular-nums">
      {el.vote && <span className="mr-1.5 text-amber-300/90">🗳️ {labels.voteGroup}</span>}
      {labels.groupItems.replace("{count}", String(members.length))}
    </span>
  );
  // 2026-11-19, Lino — team: the group lets clients download its images / videos; client: «Alle herunterladen» as ZIP
  const downloads = clientDl && el.download_count ? (
    <button
      data-no-drag
      data-board-ui
      data-client-download-zip
      onPointerDown={(e) => e.stopPropagation()}
      onClick={(e) => {
        e.stopPropagation();
        clientDl.zip(el.id);
      }}
      className="shrink-0 h-7 px-2.5 rounded-lg bg-blue-600 hover:bg-blue-500 text-white text-xs font-semibold flex items-center gap-1.5"
    >
      <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round"><path d="M12 4v11M7 10l5 5 5-5M5 20h14" /></svg>
      {clientDl.allLabel} ({el.download_count})
    </button>
  ) : !clientDl && el.allow_download ? (
    <span data-client-download-badge="group" title={labels.clientDownloadGroupTitle ?? ""}
      className="shrink-0 h-6 px-2 rounded-full bg-blue-600 text-white text-[11px] font-semibold flex items-center gap-1">
      <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round"><path d="M12 4v11M7 10l5 5 5-5M5 20h14" /></svg>
      {labels.clientDownloadGroup ?? ""}
    </span>
  ) : null;
  const toggle = (
    <button
      data-no-drag
      onClick={onToggle}
      title={el.collapsed ? labels.expand : labels.collapse}
      aria-label={el.collapsed ? labels.expand : labels.collapse}
      className="shrink-0 w-7 h-7 rounded-lg flex items-center justify-center text-white/60 hover:text-white hover:bg-white/10"
    >
      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" className={`transition-transform ${el.collapsed ? "-rotate-90" : ""}`}>
        <path d="m6 9 6 6 6-6" />
      </svg>
    </button>
  );

  if (!el.collapsed) {
    // frame around the members, frosted: whatever lies behind the open group
    // is blurred (2026-10-08, Lino). Its empty inside behaves like the empty
    // board (data-group-body), so nothing behind the glass can be grabbed.
    return (
      <div
        data-group-body
        className="absolute inset-0 rounded-[10px] border border-white/15 pointer-events-auto"
        style={{ background: "rgba(28,28,30,0.55)", backdropFilter: "blur(12px)", WebkitBackdropFilter: "blur(12px)" }}
      >
        <div data-group-header className="pointer-events-auto flex items-center gap-2 px-2.5 h-10 rounded-t-[10px] bg-white/[0.04] border-b border-white/10 cursor-grab">
          {toggle}
          {title}
          {count}
          {downloads}
        </div>
      </div>
    );
  }

  const thumbs = members.map(previewOf).filter((x): x is string => !!x).slice(0, 4);
  return (
    <div className="w-full h-full rounded-[10px] bg-[#232325] border border-white/15 shadow-[0_2px_10px_rgba(0,0,0,0.35)] overflow-hidden flex flex-col">
      <div className="flex items-center gap-2 px-2.5 h-10 border-b border-white/10">
        {toggle}
        {title}
        {count}
        {downloads}
      </div>
      <div className="flex-1 min-h-0 p-2.5 flex gap-1.5">
        {thumbs.length > 0 ? (
          thumbs.map((src, i) => (
            // eslint-disable-next-line @next/next/no-img-element
            <img key={i} src={src} alt="" draggable={false} className="h-full flex-1 min-w-0 object-cover rounded-md bg-white/5 pointer-events-none" />
          ))
        ) : (
          <div className="flex-1 rounded-md border border-dashed border-white/15 flex items-center justify-center gap-1.5 text-white/30">
            {members.slice(0, 6).map((m) => (
              <span key={m.id} className="w-2 h-2 rounded-full bg-white/25" />
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
