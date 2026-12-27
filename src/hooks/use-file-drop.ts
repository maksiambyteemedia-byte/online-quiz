"use client";

import { useEffect, useRef, type RefObject } from "react";

type Options = {
  disabled: boolean;
  onFiles: (files: File[]) => void;
  /** Also take a picture from the clipboard (Ctrl+V anywhere in the area). */
  paste?: boolean;
  /** Files are being dragged over the area, and are gone again without a drop. */
  onDragStart?: () => void;
  onDragCancel?: () => void;
};

const hasFiles = (event: DragEvent) => event.dataTransfer?.types.includes("Files") ?? false;

/**
 * Drag and drop of files, in addition to a button. The area is the nearest `data-drop-area`
 * around `ref`; it carries `data-dropping` while files are over it (styled in globals.css).
 */
export function useFileDrop(ref: RefObject<HTMLElement | null>, options: Options) {
  const latest = useRef(options);
  useEffect(() => {
    latest.current = options;
  });

  useEffect(() => {
    const area = ref.current?.closest<HTMLElement>("[data-drop-area]");
    if (!area) return;
    const clear = () => area.removeAttribute("data-dropping");
    const onOver = (event: DragEvent) => {
      if (!hasFiles(event) || latest.current.disabled) return;
      event.preventDefault();
      event.dataTransfer!.dropEffect = "copy";
      if (area.hasAttribute("data-dropping")) return;
      area.setAttribute("data-dropping", "");
      latest.current.onDragStart?.();
    };
    const onLeave = (event: DragEvent) => {
      if (event.relatedTarget instanceof Node && area.contains(event.relatedTarget)) return;
      if (!area.hasAttribute("data-dropping")) return;
      clear();
      latest.current.onDragCancel?.();
    };
    const onDrop = (event: DragEvent) => {
      clear();
      if (!hasFiles(event) || latest.current.disabled) return;
      event.preventDefault();
      latest.current.onFiles([...event.dataTransfer!.files]);
    };
    const onPaste = (event: ClipboardEvent) => {
      const data = event.clipboardData;
      // Text copied from Word also carries a picture of itself: then the text is meant.
      if (!latest.current.paste || latest.current.disabled || !data?.files.length) return;
      if (data.types.includes("text/plain")) return;
      event.preventDefault();
      latest.current.onFiles([...data.files]);
    };
    area.addEventListener("dragover", onOver);
    area.addEventListener("dragleave", onLeave);
    area.addEventListener("drop", onDrop);
    area.addEventListener("paste", onPaste);
    return () => {
      clear();
      area.removeEventListener("dragover", onOver);
      area.removeEventListener("dragleave", onLeave);
      area.removeEventListener("drop", onDrop);
      area.removeEventListener("paste", onPaste);
    };
  }, [ref]);
}

/** A file dropped beside an area must not make the browser open it and leave the page. */
export function useBlockStrayDrops() {
  useEffect(() => {
    const block = (event: DragEvent) => {
      if (event.defaultPrevented || !hasFiles(event)) return;
      event.preventDefault();
      event.dataTransfer!.dropEffect = "none";
    };
    window.addEventListener("dragover", block);
    window.addEventListener("drop", block);
    return () => {
      window.removeEventListener("dragover", block);
      window.removeEventListener("drop", block);
    };
  }, []);
}
