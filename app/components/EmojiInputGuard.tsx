"use client";

import { useEffect } from "react";
import DOMPurify from "dompurify";
import { useToast } from "@/app/components/ui/Toast";
import { useLanguage } from "@/lib/i18n";
import { OBJECT_PLACEHOLDER, emojiImagesToText, stripPlaceholders } from "@/lib/emojiText";

/** 2026-12-08 — one guard for every text field of the app and the guest pages (see lib/emojiText.ts): pasted emoji
 * images become real emojis, the «OBJ» placeholder never gets into a text. Any other paste is left alone. */
export function EmojiInputGuard() {
  const { showError } = useToast();
  const { t } = useLanguage();
  useEffect(() => {
    const field = (target: EventTarget | null) => {
      const el = target instanceof Element ? target : target instanceof Node ? target.parentElement : null;
      if (!el) return null;
      if (el instanceof HTMLTextAreaElement || el instanceof HTMLInputElement) return el.readOnly || el.disabled ? null : "plain";
      return el instanceof HTMLElement && el.isContentEditable ? "rich" : null;
    };
    function onPaste(e: ClipboardEvent) {
      const kind = field(e.target);
      if (!kind || !e.clipboardData) return;
      const html = e.clipboardData.getData("text/html");
      const plain = e.clipboardData.getData("text/plain");
      const doc = html ? new DOMParser().parseFromString(html, "text/html") : null;
      const found = doc ? emojiImagesToText(doc.body) : 0;
      if (!found && !plain.includes(OBJECT_PLACEHOLDER)) return;
      e.preventDefault();
      e.stopPropagation();
      if (kind === "rich" && doc) {
        const clean = stripPlaceholders(
          DOMPurify.sanitize(doc.body.innerHTML, {
            ALLOWED_TAGS: ["b", "strong", "i", "em", "u", "s", "br", "div", "p", "ul", "ol", "li", "h1", "h2", "h3", "blockquote"],
            ALLOWED_ATTR: [],
          }),
        );
        const text = clean.replace(/<[^>]*>/g, "").trim();
        if (text) {
          // one line (the usual case: just the emoji) goes in as plain text, so it keeps the title's style
          const block = /<(?:br|div|p|ul|ol|li|h[1-3]|blockquote)\b/i.test(clean);
          if (block) document.execCommand("insertHTML", false, clean);
          else document.execCommand("insertText", false, stripPlaceholders(doc.body.textContent ?? ""));
          return;
        }
      }
      const text = stripPlaceholders(found && doc ? doc.body.innerText || doc.body.textContent || "" : plain);
      if (text.trim()) document.execCommand("insertText", false, text);
      else showError(t("emoji.asImage"));
    }
    document.addEventListener("paste", onPaste, true);
    return () => document.removeEventListener("paste", onPaste, true);
  }, [showError, t]);
  return null;
}
