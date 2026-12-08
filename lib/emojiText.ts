/** 2026-12-08 — an emoji copied from a web page is often not a character but a small IMAGE (<img alt="🇮🇹">); the
 * board only keeps text, so it vanished on save. Here the real emoji is read back from the image's alt text; the
 * «OBJ» placeholder (U+FFFC) is never inserted. */

export const OBJECT_PLACEHOLDER = "￼";

const EMOJI = /\p{Extended_Pictographic}|\p{Regional_Indicator}{2}|[0-9#*]️?⃣/u;
const EMOJI_ONLY = /^(?:\p{Extended_Pictographic}|\p{Regional_Indicator}|\p{Emoji_Modifier}|[0-9#*](?=️?⃣)|[‍️⃣\s]|[\u{E0020}-\u{E007F}])+$/u;

function isEmojiText(s: string): boolean {
  return s.length <= 64 && EMOJI.test(s) && EMOJI_ONLY.test(s);
}

/** Replaces every emoji image in `root` with its character; returns how many. */
export function emojiImagesToText(root: ParentNode): number {
  let n = 0;
  for (const img of Array.from(root.querySelectorAll("img"))) {
    const label = [img.getAttribute("alt"), img.getAttribute("data-emoji"), img.getAttribute("aria-label")].find((v) => v && isEmojiText(v.trim()));
    if (!label) continue;
    img.replaceWith(label.trim());
    n++;
  }
  return n;
}

export function stripPlaceholders(s: string): string {
  return s.split(OBJECT_PLACEHOLDER).join("");
}

/** The first `max` UTF-16 units of `s`, never cutting through an emoji (flag pair, skin tone, family …). */
export function cutText(s: string, max: number): string {
  if (s.length <= max) return s;
  if (typeof Intl === "undefined" || !("Segmenter" in Intl)) return s.slice(0, max).replace(/[\uD800-\uDBFF]$/, "");
  let end = 0;
  for (const g of new Intl.Segmenter(undefined, { granularity: "grapheme" }).segment(s)) {
    if (g.index + g.segment.length > max) break;
    end = g.index + g.segment.length;
  }
  return s.slice(0, end);
}

/** First visible character (avatar initials). */
export function firstChar(s: string): string {
  if (typeof Intl === "undefined" || !("Segmenter" in Intl)) return Array.from(s)[0] ?? "";
  for (const g of new Intl.Segmenter(undefined, { granularity: "grapheme" }).segment(s)) return g.segment;
  return "";
}
