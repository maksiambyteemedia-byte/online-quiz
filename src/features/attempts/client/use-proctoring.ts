"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { isPhotoBreak } from "@/lib/domain/photo-break";

type EventType = "TAB_HIDDEN" | "WINDOW_BLUR" | "FULLSCREEN_EXIT";
type ProctorEvent = {
  type: EventType;
  occurredAt: string;
  awayMs?: number;
  questionPosition?: number;
};

/** Ignore very short focus losses (OS notifications, permission prompts). */
const MIN_BLUR_MS = 2000;
/** Browsers differ in whether the page regains focus before or after a photo is chosen. */
const PICKER_SETTLE_MS = 1500;

/**
 * Integrity signals, transparently: the student is told about every recorded event, the
 * teacher sees the count and timeline, and nothing is ever failed automatically.
 */
export function useProctoring(opts: {
  attemptId: string;
  requireFullscreen: boolean;
  currentPosition: number;
  onAway: (event: { type: EventType; awayMs: number }) => void;
}) {
  const { attemptId, requireFullscreen, onAway } = opts;
  const endpoint = `/api/attempts/${attemptId}/events`;
  const position = useRef(opts.currentPosition);
  useEffect(() => {
    position.current = opts.currentPosition;
  }, [opts.currentPosition]);

  const hiddenAt = useRef<number | null>(null);
  const blurAt = useRef<number | null>(null);
  // When the camera or file picker for an answer photo was opened (null = not open).
  const pickerAt = useRef<number | null>(null);
  // A photo was dropped from another window and the student has not clicked the page yet.
  const dropped = useRef(false);
  const pickerTimer = useRef<number | undefined>(undefined);
  const [isFullscreen, setIsFullscreen] = useState(
    () => typeof document !== "undefined" && !!document.fullscreenElement,
  );

  const send = useCallback(
    (event: ProctorEvent, viaBeacon = false) => {
      const body = JSON.stringify({ events: [event] });
      if (viaBeacon) {
        navigator.sendBeacon(endpoint, new Blob([body], { type: "application/json" }));
        return;
      }
      void fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body,
        keepalive: true,
      }).catch(() =>
        navigator.sendBeacon(endpoint, new Blob([body], { type: "application/json" })),
      );
    },
    [endpoint],
  );

  const onPickerOpen = useCallback(() => {
    window.clearTimeout(pickerTimer.current);
    pickerAt.current = Date.now();
  }, []);
  const onPickerClose = useCallback(() => {
    window.clearTimeout(pickerTimer.current);
    pickerTimer.current = window.setTimeout(() => {
      pickerAt.current = null;
    }, PICKER_SETTLE_MS);
  }, []);

  /**
   * Dragging a photo in means using another window first. It gets the same short time as the file
   * picker, counted from when the page lost focus; anyone away longer is recorded as usual.
   */
  const onDragStart = useCallback(() => {
    const now = Date.now();
    const since = blurAt.current ?? now;
    if (!isPhotoBreak(since, now)) return;
    window.clearTimeout(pickerTimer.current);
    pickerAt.current = since;
  }, []);
  const onDropped = useCallback(() => {
    if (blurAt.current === null || !isPhotoBreak(pickerAt.current, Date.now())) {
      onPickerClose();
      return;
    }
    // The page often gets the focus back only with the next click.
    window.clearTimeout(pickerTimer.current);
    blurAt.current = pickerAt.current = Date.now();
    dropped.current = true;
  }, [onPickerClose]);

  useEffect(() => {
    const onVisibility = () => {
      if (document.visibilityState === "hidden") {
        hiddenAt.current = Date.now();
        blurAt.current = null;
      } else if (hiddenAt.current !== null) {
        const awayMs = Date.now() - hiddenAt.current;
        if (isPhotoBreak(pickerAt.current, Date.now())) {
          hiddenAt.current = null;
          return;
        }
        send({
          type: "TAB_HIDDEN",
          occurredAt: new Date(hiddenAt.current).toISOString(),
          awayMs,
          questionPosition: position.current,
        });
        hiddenAt.current = null;
        onAway({ type: "TAB_HIDDEN", awayMs });
      }
    };
    const onBlur = () => {
      if (document.visibilityState === "visible") blurAt.current = Date.now();
    };
    const onFocus = () => {
      if (blurAt.current === null) return;
      const awayMs = Date.now() - blurAt.current;
      const startedAt = blurAt.current;
      blurAt.current = null;
      if (awayMs >= MIN_BLUR_MS && !isPhotoBreak(pickerAt.current, Date.now())) {
        send({
          type: "WINDOW_BLUR",
          occurredAt: new Date(startedAt).toISOString(),
          awayMs,
          questionPosition: position.current,
        });
        onAway({ type: "WINDOW_BLUR", awayMs });
      }
      if (dropped.current) {
        dropped.current = false;
        onPickerClose();
      }
    };
    const onFullscreen = () => {
      const active = !!document.fullscreenElement;
      setIsFullscreen(active);
      // Some browsers leave fullscreen to show the file picker.
      if (!active && requireFullscreen && !isPhotoBreak(pickerAt.current, Date.now())) {
        send({
          type: "FULLSCREEN_EXIT",
          occurredAt: new Date().toISOString(),
          questionPosition: position.current,
        });
        onAway({ type: "FULLSCREEN_EXIT", awayMs: 0 });
      }
    };
    // If the page is closed while hidden, record the departure anyway.
    const onPageHide = () => {
      if (hiddenAt.current !== null && !isPhotoBreak(pickerAt.current, Date.now())) {
        send(
          {
            type: "TAB_HIDDEN",
            occurredAt: new Date(hiddenAt.current).toISOString(),
            questionPosition: position.current,
          },
          true,
        );
        hiddenAt.current = null;
      }
    };
    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("blur", onBlur);
    window.addEventListener("focus", onFocus);
    document.addEventListener("fullscreenchange", onFullscreen);
    window.addEventListener("pagehide", onPageHide);
    return () => {
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("blur", onBlur);
      window.removeEventListener("focus", onFocus);
      document.removeEventListener("fullscreenchange", onFullscreen);
      window.removeEventListener("pagehide", onPageHide);
    };
  }, [onAway, onPickerClose, requireFullscreen, send]);

  const enterFullscreen = useCallback(async () => {
    if (document.fullscreenEnabled && !document.fullscreenElement) {
      await document.documentElement.requestFullscreen().catch(() => undefined);
    }
  }, []);

  return {
    isFullscreen,
    enterFullscreen,
    onPickerOpen,
    onPickerClose,
    onDragStart,
    onDropped,
  };
}
