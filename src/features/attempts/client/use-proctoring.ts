"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { leaveFor, leftThePage, type Leave, type PageLeft } from "@/lib/domain/leave";
import { isPhotoBreak, PHOTO_BREAK_MS } from "@/lib/domain/photo-break";

type EventType = "TAB_HIDDEN" | "WINDOW_BLUR" | "FULLSCREEN_EXIT";
type LeaveEvent = {
  type: EventType;
  leaveId: string;
  occurredAt: string;
  awayMs?: number;
  questionPosition?: number;
  photo?: boolean;
};

export type Away = {
  type: EventType;
  awayMs: number;
  /** Leaves so far that count towards closing the exam. */
  leaves: number;
};

/** Ignore very short focus losses (OS notifications, permission prompts). */
const MIN_BLUR_MS = 2000;
/** Browsers differ in whether the page regains focus before or after a photo is chosen. */
const PICKER_SETTLE_MS = 1500;
const RETRY_MS = 3000;
/** Browsers refuse larger bodies for requests that outlive the page. */
const KEEPALIVE_MAX = 60_000;

const newId = () => `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;

function read<T>(key: string): T | null {
  try {
    const raw = window.localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : null;
  } catch {
    return null;
  }
}
function write(key: string, value: unknown): void {
  try {
    if (value === null) window.localStorage.removeItem(key);
    else window.localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Private mode or storage full: reports are still sent, only not kept across page loads.
  }
}

/**
 * Reports leaving the exam, transparently: the student is told about every recorded leave. The
 * server counts them and, with `closeOnLeave`, closes the exam at the second one (its reply says
 * so). Reports that cannot be sent (no internet) are kept on this device and sent later; being
 * offline is never itself a leave.
 */
export function useProctoring(opts: {
  attemptId: string;
  requireFullscreen: boolean;
  closeOnLeave: boolean;
  /** Leaves the server had counted when the page was loaded. */
  leaveCount: number;
  currentPosition: number;
  /** False once the exam is being submitted. */
  isActive: () => boolean;
  /** Sent along, so that closing the exam cannot lose what was just typed. */
  unsavedAnswers: () => unknown[];
  onAway: (event: Away) => void;
  /** The server has counted: `leaves` so far, and whether that closed the exam. */
  onCounted: (leaves: number, closed: boolean) => void;
  onClosed: () => void;
}) {
  const { attemptId, requireFullscreen, closeOnLeave, isActive, unsavedAnswers } = opts;
  const { onAway, onCounted, onClosed } = opts;
  const endpoint = `/api/attempts/${attemptId}/events`;
  const queueKey = `examflow.leaves.${attemptId}`;
  const leftKey = `examflow.left.${attemptId}`;
  const position = useRef(opts.currentPosition);
  useEffect(() => {
    position.current = opts.currentPosition;
  }, [opts.currentPosition]);

  const hiddenAt = useRef<number | null>(null);
  const blurAt = useRef<number | null>(null);
  const blurTimer = useRef<number | undefined>(undefined);
  const leave = useRef<Leave | null>(null);
  const leaves = useRef(opts.leaveCount);
  // When the camera or file picker for an answer photo was opened (null = not open).
  const pickerAt = useRef<number | null>(null);
  // A photo was dropped from another window and the student has not clicked the page yet.
  const dropped = useRef(false);
  const pickerTimer = useRef<number | undefined>(undefined);
  const [isFullscreen, setIsFullscreen] = useState(
    () => typeof document !== "undefined" && !!document.fullscreenElement,
  );
  // iPhones have no fullscreen for web pages, and a browser may refuse it.
  const [canFullscreen, setCanFullscreen] = useState(
    () => typeof document !== "undefined" && document.fullscreenEnabled === true,
  );

  // ── Sending ────────────────────────────────────────────────────────────
  // Unsent reports by leave and type; repeating one is harmless (the server knows its id).
  const queue = useRef(new Map<string, LeaveEvent>());
  const sending = useRef(false);
  const retry = useRef<number | undefined>(undefined);
  const flushRef = useRef<() => Promise<void>>(async () => undefined);
  const flush = useCallback(async () => {
    if (sending.current || queue.current.size === 0) return;
    sending.current = true;
    window.clearTimeout(retry.current);
    const sent = [...queue.current];
    try {
      const body = JSON.stringify({ events: sent.map(([, e]) => e), answers: unsavedAnswers() });
      const res = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body,
        keepalive: body.length < KEEPALIVE_MAX,
      });
      if (res.ok) {
        const json = (await res.json()) as { leaveCount: number; closed: boolean };
        for (const [key, e] of sent) if (queue.current.get(key) === e) queue.current.delete(key);
        leaves.current = json.leaveCount;
        onCounted(json.leaveCount, json.closed);
      } else if (res.status === 409 || res.status === 404) {
        queue.current.clear();
        if (res.status === 409) onClosed();
      } else if (res.status === 400) {
        queue.current.clear();
      } else {
        throw new Error(`HTTP ${res.status}`);
      }
      write(queueKey, queue.current.size > 0 ? [...queue.current] : null);
      if (queue.current.size > 0) retry.current = window.setTimeout(() => flushRef.current(), 0);
    } catch {
      retry.current = window.setTimeout(() => void flushRef.current(), RETRY_MS);
    } finally {
      sending.current = false;
    }
  }, [endpoint, onClosed, onCounted, queueKey, unsavedAnswers]);
  useEffect(() => {
    flushRef.current = flush;
  }, [flush]);

  /** Records one signal of the leave that began at `startedAt`; again with `awayMs` afterwards. */
  const report = useCallback(
    (type: EventType, startedAt: number, extra: { awayMs?: number; photo?: boolean } = {}) => {
      const before = leave.current;
      leave.current = leaveFor(before, startedAt, newId);
      const { id } = leave.current;
      if (leave.current !== before && closeOnLeave && !extra.photo) leaves.current += 1;
      queue.current.set(`${id}:${type}`, {
        type,
        leaveId: id,
        occurredAt: new Date(startedAt).toISOString(),
        questionPosition: position.current,
        ...(extra.awayMs === undefined ? {} : { awayMs: Math.min(extra.awayMs, 86_400_000) }),
        ...(extra.photo ? { photo: true } : {}),
      });
      write(queueKey, [...queue.current]);
      void flushRef.current();
    },
    [closeOnLeave, queueKey],
  );
  const back = useCallback((now: number) => {
    if (leave.current) leave.current = { ...leave.current, endedAt: now };
  }, []);

  // ── Photos ─────────────────────────────────────────────────────────────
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

  // ── Signals ────────────────────────────────────────────────────────────
  useEffect(() => {
    // Set while the page is being closed or reloaded: that hides it too, but may be a reload.
    let unloading = false;

    const onVisibility = () => {
      const now = Date.now();
      if (document.visibilityState === "hidden") {
        window.clearTimeout(blurTimer.current);
        blurAt.current = null;
        if (unloading || !isActive()) return;
        hiddenAt.current = now;
        // Told at once: the server must not depend on the student coming back.
        if (!isPhotoBreak(pickerAt.current, now)) report("TAB_HIDDEN", now);
        return;
      }
      const startedAt = hiddenAt.current;
      hiddenAt.current = null;
      if (startedAt === null || isPhotoBreak(pickerAt.current, now)) return;
      const awayMs = now - startedAt;
      report("TAB_HIDDEN", startedAt, { awayMs, photo: isPhotoBreak(pickerAt.current, startedAt) });
      back(now);
      onAway({ type: "TAB_HIDDEN", awayMs, leaves: leaves.current });
    };

    const blurred = () => {
      const now = Date.now();
      const startedAt = blurAt.current;
      if (startedAt === null || !isActive()) return;
      const awayMs = now - startedAt;
      if (awayMs < MIN_BLUR_MS || isPhotoBreak(pickerAt.current, now)) return;
      report("WINDOW_BLUR", startedAt, {
        awayMs,
        photo: isPhotoBreak(pickerAt.current, startedAt),
      });
      onAway({ type: "WINDOW_BLUR", awayMs, leaves: leaves.current });
    };
    const onBlur = () => {
      if (document.visibilityState !== "visible") return;
      blurAt.current = Date.now();
      window.clearTimeout(blurTimer.current);
      // Reported on return, as it may turn out to be a photo dragged in; at the latest now.
      blurTimer.current = window.setTimeout(blurred, PHOTO_BREAK_MS + 1000);
    };
    const onFocus = () => {
      window.clearTimeout(blurTimer.current);
      blurred();
      if (blurAt.current !== null) back(Date.now());
      blurAt.current = null;
      if (dropped.current) {
        dropped.current = false;
        onPickerClose();
      }
    };

    const onFullscreen = () => {
      const active = !!document.fullscreenElement;
      setIsFullscreen(active);
      const now = Date.now();
      // Some browsers leave fullscreen to show the file picker.
      if (active || unloading || !requireFullscreen || !isActive()) return;
      if (isPhotoBreak(pickerAt.current, now)) return;
      report("FULLSCREEN_EXIT", now);
      if (hiddenAt.current === null) back(now);
      onAway({ type: "FULLSCREEN_EXIT", awayMs: 0, leaves: leaves.current });
    };

    // Closing the tab or opening another page in it cannot be told from a reload yet. A mark is
    // left behind, and the page that opens next decides (see `leftThePage`).
    const markLeft = () => {
      if (!isActive()) return write(leftKey, null);
      const now = Date.now();
      const away = hiddenAt.current !== null && leave.current?.endedAt === null;
      const mark: PageLeft = {
        at: hiddenAt.current ?? now,
        online: navigator.onLine,
        leaveId: away ? leave.current!.id : null,
        photo: isPhotoBreak(pickerAt.current, now),
      };
      write(leftKey, mark);
    };
    const returned = (reloaded: boolean) => {
      const mark = read<PageLeft>(leftKey);
      write(leftKey, null);
      const now = Date.now();
      if (!mark || !leftThePage(mark, now, reloaded)) return;
      const awayMs = now - mark.at;
      if (mark.photo && awayMs <= PHOTO_BREAK_MS) return;
      if (mark.leaveId) leave.current = { id: mark.leaveId, endedAt: null };
      report("TAB_HIDDEN", mark.at, { awayMs, photo: mark.photo });
      back(now);
      onAway({ type: "TAB_HIDDEN", awayMs, leaves: leaves.current });
    };
    const onPageHide = () => {
      unloading = true;
      markLeft();
    };
    const onPageShow = (e: PageTransitionEvent) => {
      if (!e.persisted) return;
      unloading = false;
      returned(false);
    };

    const start = window.setTimeout(() => {
      const unsent = read<Array<[string, LeaveEvent]>>(queueKey) ?? [];
      for (const [key, e] of unsent) if (!queue.current.has(key)) queue.current.set(key, e);
      const entry = performance.getEntriesByType("navigation")[0] as
        PerformanceNavigationTiming | undefined;
      returned(entry?.type === "reload" && entry.name.includes(attemptId));
      void flushRef.current();
    }, 0);
    const onOnline = () => void flushRef.current();

    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("blur", onBlur);
    window.addEventListener("focus", onFocus);
    document.addEventListener("fullscreenchange", onFullscreen);
    window.addEventListener("pagehide", onPageHide);
    window.addEventListener("pageshow", onPageShow);
    window.addEventListener("online", onOnline);
    return () => {
      window.clearTimeout(start);
      window.clearTimeout(blurTimer.current);
      window.clearTimeout(retry.current);
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("blur", onBlur);
      window.removeEventListener("focus", onFocus);
      document.removeEventListener("fullscreenchange", onFullscreen);
      window.removeEventListener("pagehide", onPageHide);
      window.removeEventListener("pageshow", onPageShow);
      window.removeEventListener("online", onOnline);
      // Another page of this site was opened in the tab.
      if (!unloading) markLeft();
    };
  }, [
    attemptId,
    back,
    isActive,
    leftKey,
    onAway,
    onPickerClose,
    queueKey,
    report,
    requireFullscreen,
  ]);

  const enterFullscreen = useCallback(async () => {
    if (!document.fullscreenEnabled) return;
    try {
      if (!document.fullscreenElement) await document.documentElement.requestFullscreen();
    } catch {
      setCanFullscreen(false);
    }
  }, []);

  return {
    /** Fullscreen is asked for, possible here, and off. */
    outsideFullscreen: requireFullscreen && canFullscreen && !isFullscreen,
    enterFullscreen,
    onPickerOpen,
    onPickerClose,
    onDragStart,
    onDropped,
  };
}
