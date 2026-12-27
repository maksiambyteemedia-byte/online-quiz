"use client";

import { useEffect } from "react";

/**
 * Keeps the screen on during the exam: a phone that locks itself while the student writes on paper
 * would hide the page, which counts as leaving. The browser drops the lock whenever the page is
 * hidden, so it is asked for again on return. `onUnavailable` runs once when it is not possible
 * (an old browser, or a phone in low power mode).
 */
export function useKeepScreenOn(onUnavailable: () => void) {
  useEffect(() => {
    let lock: WakeLockSentinel | null = null;
    let asking = false;
    let ended = false;
    let told = false;
    const tell = () => {
      if (!told && !ended) onUnavailable();
      told = true;
    };
    const ask = async (touched: boolean) => {
      if (asking || (lock && !lock.released) || document.visibilityState !== "visible") return;
      if (!("wakeLock" in navigator)) return tell();
      asking = true;
      try {
        lock = await navigator.wakeLock.request("screen");
        if (ended) void lock.release();
      } catch {
        // Some browsers allow it only after a touch, so only then is it a real refusal.
        if (touched) tell();
      } finally {
        asking = false;
      }
    };
    const onVisible = () => void ask(false);
    const onTouch = () => void ask(true);
    void ask(false);
    document.addEventListener("visibilitychange", onVisible);
    document.addEventListener("click", onTouch);
    return () => {
      ended = true;
      document.removeEventListener("visibilitychange", onVisible);
      document.removeEventListener("click", onTouch);
      void lock?.release().catch(() => undefined);
    };
  }, [onUnavailable]);
}
