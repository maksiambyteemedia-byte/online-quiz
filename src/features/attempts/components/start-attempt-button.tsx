"use client";

import { Loader2Icon, PlayIcon } from "lucide-react";
import { useState, useTransition } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { startAttemptAction } from "../actions";

export function StartAttemptButton({
  examId,
  durationMinutes,
  minutesAvailable,
  attemptNo,
  requireFullscreen,
  closeOnLeave,
  failOnLeave,
  timeLeft,
}: {
  examId: string;
  durationMinutes: number;
  minutesAvailable: number;
  attemptNo: number;
  requireFullscreen: boolean;
  closeOnLeave: boolean;
  failOnLeave: boolean;
  /** Set when the teacher reopened the exam: continue with this much time. */
  timeLeft?: string;
}) {
  const [open, setOpen] = useState(false);
  const [pending, startTransition] = useTransition();
  const late = minutesAvailable < durationMinutes;

  const start = () =>
    startTransition(async () => {
      // Fullscreen must be requested from the click itself (a user gesture).
      if (requireFullscreen && document.fullscreenEnabled && !document.fullscreenElement) {
        await document.documentElement.requestFullscreen().catch(() => undefined);
      }
      const result = await startAttemptAction(examId);
      // On success the action redirects into the exam; only failures return here.
      if (result && !result.ok) {
        toast.error(result.error);
        setOpen(false);
      }
    });

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button size="lg">
          <PlayIcon aria-hidden />{" "}
          {timeLeft ? "Continue exam" : attemptNo > 1 ? `Start attempt ${attemptNo}` : "Start exam"}
        </Button>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{timeLeft ? "Continue the exam now?" : "Start the exam now?"}</DialogTitle>
          <DialogDescription>
            The timer starts immediately and cannot be paused. You will have{" "}
            <strong>{timeLeft ?? `${minutesAvailable} minutes`}</strong>.
          </DialogDescription>
        </DialogHeader>
        {late ? (
          <p className="rounded-md bg-amber-500/10 px-3 py-2 text-sm text-amber-900 dark:text-amber-200">
            The exam window closes soon, so you get {minutesAvailable} minutes instead of the full{" "}
            {durationMinutes}.
          </p>
        ) : null}
        <ul className="list-inside list-disc text-sm text-muted-foreground">
          <li>Answers are saved automatically as you go.</li>
          <li>
            If your connection drops, keep working — answers are kept on this device and synced
            later.
          </li>
          {closeOnLeave ? (
            <li className="font-medium text-foreground">
              Do not switch tab or app{requireFullscreen ? " or exit fullscreen" : ""}. The first
              time you get a warning, the second time your exam is submitted and closed
              {failOnLeave ? " and you fail it" : ""}. Opening the camera or gallery with the photo
              button is fine.
            </li>
          ) : (
            <li>
              Leaving the exam tab{requireFullscreen ? " or exiting fullscreen" : ""} is recorded
              for your teacher.
            </li>
          )}
          <li>When the time is up, your exam is submitted automatically.</li>
        </ul>
        <DialogFooter>
          <Button variant="ghost" onClick={() => setOpen(false)} disabled={pending}>
            Not yet
          </Button>
          <Button onClick={start} disabled={pending}>
            {pending ? (
              <Loader2Icon className="animate-spin" aria-hidden />
            ) : (
              <PlayIcon aria-hidden />
            )}
            {pending ? "Starting…" : timeLeft ? "Continue now" : "Start now"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
