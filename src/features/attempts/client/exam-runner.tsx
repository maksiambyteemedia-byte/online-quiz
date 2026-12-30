"use client";

import {
  AlertTriangleIcon,
  ChevronLeftIcon,
  ChevronRightIcon,
  CloudOffIcon,
  CloudUploadIcon,
  FlagIcon,
  Loader2Icon,
  MaximizeIcon,
  CheckIcon,
  ListIcon,
  SendIcon,
} from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { toast } from "sonner";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { QuestionImage } from "@/components/question-image";
import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetHeader, SheetTitle, SheetTrigger } from "@/components/ui/sheet";
import { Skeleton } from "@/components/ui/skeleton";
import { useIsClient } from "@/hooks/use-is-client";
import { closesExam } from "@/lib/domain/leave";
import { formatCountdown, SAVE_GRACE_MS } from "@/lib/domain/timing";
import { isAnswered } from "@/lib/exams/responses";
import type { StudentQuestion } from "@/lib/exams/student-view";
import { QUESTION_TYPE_LABEL } from "@/lib/questions/constants";
import { cn } from "@/lib/utils";
import { AnswerPhotoUpload } from "./answer-photo-upload";
import { QuestionInput } from "./question-input";
import { QuestionNavigator } from "./question-navigator";
import { useAnswerPhotos } from "./use-answer-photos";
import { useAutosave, type SaveStatus } from "./use-autosave";
import { useBlockStrayDrops } from "@/hooks/use-file-drop";
import { useKeepScreenOn } from "./use-keep-screen-on";
import { useProctoring, type Away } from "./use-proctoring";
import { useServerClock } from "./use-server-clock";
import { useTimeTracking } from "./use-time-tracking";

type Props = {
  attemptId: string;
  examId: string;
  examTitle: string;
  deadlineAt: string;
  serverNow: string;
  requireFullscreen: boolean;
  closeOnLeave: boolean;
  failOnLeave: boolean;
  leaveCount: number;
  questions: StudentQuestion[];
};

/** The exam depends on the browser's clock and storage, so it renders only on the client. */
export function ExamRunner(props: Props) {
  const isClient = useIsClient();
  if (!isClient) {
    return (
      <div
        className="mx-auto flex max-w-3xl flex-col gap-4 p-6"
        aria-busy="true"
        aria-label="Loading exam"
      >
        <Skeleton className="h-10 w-full" />
        <Skeleton className="h-64 w-full" />
      </div>
    );
  }
  return <Runner {...props} />;
}

const WARNINGS = [
  { ms: 5 * 60_000, text: "5 minutes left." },
  { ms: 60_000, text: "1 minute left. Your answers are submitted automatically when time is up." },
];

function Runner({
  attemptId,
  examId,
  examTitle,
  deadlineAt,
  serverNow,
  requireFullscreen,
  closeOnLeave,
  failOnLeave,
  leaveCount,
  questions,
}: Props) {
  const router = useRouter();
  // Moves later when the teacher extends the exam while it is running.
  const [deadline, setDeadline] = useState(() => Date.parse(deadlineAt));
  const deadlineRef = useRef(deadline);
  const onDeadline = useCallback((iso: string) => {
    const next = Date.parse(iso);
    if (!(next > deadlineRef.current)) return;
    deadlineRef.current = next;
    setDeadline(next);
    warned.current.clear();
    toast.info("The exam time has been extended.");
  }, []);
  const [confirmSubmit, setConfirmSubmit] = useState(false);
  // Counts answers replaced by another tab, so that a submit can stop for a review.
  const conflicts = useRef(0);
  const onConflict = useCallback(() => {
    conflicts.current += 1;
    toast.warning(
      "An answer was changed in another tab or device. The saved answer is now shown here.",
    );
  }, []);
  const lobby = `/student/exams/${examId}`;
  const [index, setIndex] = useState(0);
  const current = questions[index]!;
  const answerIds = questions.map((q) => q.answerId);

  const warned = useRef(new Set<number>());
  const clock = useServerClock(serverNow);
  const getTimeSpent = useTimeTracking(
    current.answerId,
    Object.fromEntries(questions.map((q) => [q.answerId, q.timeSpentMs])),
  );

  const [phase, setPhase] = useState<"running" | "submitting" | "closing" | "timeup" | "stuck">(
    "running",
  );
  const finished = useRef(false);
  // Set for the whole submit flow, so the 250 ms timer cannot start a second submission and a
  // late "attempt closed" reply from autosave cannot race the submit's own redirect.
  const submitting = useRef(false);

  const goToLobby = useCallback(
    (submittedId?: string) => {
      if (document.fullscreenElement) void document.exitFullscreen().catch(() => undefined);
      router.replace(submittedId ? `${lobby}?submitted=${submittedId}` : lobby);
    },
    [lobby, router],
  );

  const onClosed = useCallback(() => {
    if (finished.current || submitting.current) return;
    finished.current = true;
    toast.info("This attempt has already been closed.");
    goToLobby(attemptId);
  }, [attemptId, goToLobby]);

  const autosave = useAutosave({
    attemptId,
    questions,
    getTimeSpent,
    onServerTime: clock.sync,
    onClosed,
    onDeadline,
    onConflict,
  });
  const { answers, invalid, invalidIds, isClosed, setAnswer, flushAll } = autosave;
  const { pause, resume, clearLocal, unsaved } = autosave;

  // Photos of handwritten pages are stored by their own requests; kept here for "answered".
  const {
    photos,
    status: photoStatus,
    upload: uploadPhotos,
    remove: removePhoto,
    pending: pendingPhotos,
  } = useAnswerPhotos(attemptId, questions);
  const photosBusy = Object.values(photoStatus).some((s) => s.busy !== null);
  const photosFailed = Object.values(photoStatus).some((s) => s.error !== null);
  const withPhotos = new Set(answerIds.filter((id) => (photos[id]?.length ?? 0) > 0));

  // ── Submission ─────────────────────────────────────────────────────────
  const submit = useCallback(
    async (auto: boolean) => {
      if (finished.current || submitting.current) return;
      // A photo that arrives after submitting is refused, so let it finish first.
      if (!auto && pendingPhotos.busy) {
        toast.info("A photo is still uploading. Submit again when it is done.");
        return;
      }
      submitting.current = true;
      // At time-up, ask once whether the exam was extended.
      if (auto) {
        try {
          const res = await fetch(`/api/attempts/${attemptId}/state`, {
            cache: "no-store",
            signal: AbortSignal.timeout(2500),
          });
          const json = (await res.json()) as { status: string; deadlineAt: string };
          if (json.status === "IN_PROGRESS" && Date.parse(json.deadlineAt) > deadlineRef.current) {
            onDeadline(json.deadlineAt);
            submitting.current = false;
            return;
          }
        } catch {
          // Offline: carry on with the deadline we know.
        }
      }
      setPhase(auto ? "timeup" : "submitting");
      const conflictsBefore = conflicts.current;
      let saved = await flushAll(auto ? 4000 : 8000);
      // At time-up the server still takes saves for a short grace period: use all of it.
      while (auto && !saved && clock.now() < deadline + SAVE_GRACE_MS) {
        await new Promise((r) => setTimeout(r, 500));
        saved = await flushAll(1000);
      }
      if (auto) await pendingPhotos.idle(deadline + SAVE_GRACE_MS - clock.now());
      // The server refused an answer (e.g. letters in a number): show it instead of losing it.
      const refused = invalidIds();
      if (!auto && saved && refused.length > 0) {
        submitting.current = false;
        setPhase("running");
        setConfirmSubmit(false);
        setIndex(
          Math.max(
            0,
            questions.findIndex((q) => refused.includes(q.answerId)),
          ),
        );
        toast.error("Not submitted: correct or clear the answer that could not be saved.");
        return;
      }
      // Never submit by hand over unsaved answers: submitting closes the attempt for good. When it
      // is closed already (in another tab), submitting only leads to the result.
      if (!saved && !auto && !isClosed()) {
        submitting.current = false;
        setPhase("running");
        toast.error(
          "Not submitted: your latest answers are not saved yet. Check your connection and try again.",
        );
        return;
      }
      if (!auto && conflicts.current !== conflictsBefore) {
        submitting.current = false;
        setPhase("running");
        setConfirmSubmit(false);
        return;
      }
      pause();
      for (let attempt = 0; attempt < 30 && !finished.current; attempt++) {
        try {
          const res = await fetch(`/api/attempts/${attemptId}/submit`, { method: "POST" });
          if (res.ok) {
            const json = (await res.json()) as { redirectTo: string };
            finished.current = true;
            // Unsaved answers stay on this device, as the only copy of what was typed.
            if (saved) clearLocal();
            else {
              toast.error(
                `Some answers did not reach the server before ${auto ? "time ran out" : "the exam closed"}. Keep this browser's data and tell your teacher.`,
                { duration: Infinity },
              );
            }
            if (document.fullscreenElement) void document.exitFullscreen().catch(() => undefined);
            router.replace(json.redirectTo);
            return;
          }
          if (res.status === 404 || res.status === 401 || res.status === 403) break;
        } catch {
          // Offline: keep trying. The server closes the attempt at the deadline regardless.
        }
        await new Promise((r) => setTimeout(r, 5000));
      }
      if (!finished.current && !auto) {
        submitting.current = false;
        resume();
        setPhase("running");
        toast.error("Could not reach the server to submit. Check your connection and try again.");
      }
      if (!finished.current && auto) setPhase("stuck");
    },
    [
      attemptId,
      clearLocal,
      clock,
      deadline,
      flushAll,
      invalidIds,
      isClosed,
      onDeadline,
      pause,
      pendingPhotos,
      questions,
      resume,
      router,
    ],
  );

  // ── Timer ──────────────────────────────────────────────────────────────
  // null until the first tick (the clock may only be read outside render).
  const [remaining, setRemaining] = useState<number | null>(null);
  const [announcement, setAnnouncement] = useState("");
  useEffect(() => {
    const tick = () => {
      const left = Math.max(0, deadline - clock.now());
      setRemaining((prev) =>
        prev !== null && Math.ceil(prev / 1000) === Math.ceil(left / 1000) ? prev : left,
      );
      for (const w of WARNINGS) {
        if (left <= w.ms && left > 0 && !warned.current.has(w.ms)) {
          warned.current.add(w.ms);
          toast.warning(w.text);
          setAnnouncement(w.text);
        }
      }
      if (left <= 0 && !finished.current) void submit(true);
    };
    tick();
    const id = window.setInterval(tick, 250);
    return () => window.clearInterval(id);
  }, [clock, deadline, submit]);

  // Re-sync the clock (and detect a closed attempt) whenever the tab comes back.
  useEffect(() => {
    const sync = async () => {
      if (document.visibilityState !== "visible" || finished.current) return;
      const sentAt = Date.now();
      try {
        const res = await fetch(`/api/attempts/${attemptId}/state`, { cache: "no-store" });
        if (!res.ok) return;
        const json = (await res.json()) as {
          status: string;
          serverNow: string;
          deadlineAt: string;
        };
        clock.sync(sentAt, Date.now(), json.serverNow);
        onDeadline(json.deadlineAt);
        if (json.status !== "IN_PROGRESS") onClosed();
      } catch {
        /* offline — the local estimate keeps running */
      }
    };
    void sync();
    document.addEventListener("visibilitychange", sync);
    window.addEventListener("online", sync);
    return () => {
      document.removeEventListener("visibilitychange", sync);
      window.removeEventListener("online", sync);
    };
  }, [attemptId, clock, onClosed, onDeadline]);

  // ── Proctoring ─────────────────────────────────────────────────────────
  const [away, setAway] = useState<Away | null>(null);
  const [recorded, setRecorded] = useState(0);
  const onAway = useCallback(
    (e: Away) => {
      setRecorded((n) => n + 1);
      // Without internet the reply that closes the exam comes later; nothing can be done here now.
      if (closeOnLeave && closesExam(e.leaves)) {
        setAway(null);
        setPhase((p) => (p === "running" ? "closing" : p));
      } else {
        setAway(e);
      }
    },
    [closeOnLeave, setAway],
  );
  const onCounted = useCallback(
    (leaves: number, closed: boolean) => {
      if (!closed) {
        setPhase((p) => (p === "closing" ? "running" : p));
        return;
      }
      if (finished.current) return;
      finished.current = true;
      clearLocal();
      goToLobby(attemptId);
    },
    [attemptId, clearLocal, goToLobby],
  );
  const onLongPhoto = useCallback(() => {
    toast.info(
      "You were away for more than 2 minutes to add a photo. Your teacher can see this, but it does not count as leaving.",
    );
  }, []);
  const onPhotoReload = useCallback(() => {
    toast.info("The page was loaded again. If your last photo is not here, please add it again.", {
      duration: 10_000,
    });
  }, []);
  const isActive = useCallback(() => !finished.current && !submitting.current, []);
  useBlockStrayDrops();
  const {
    outsideFullscreen,
    enterFullscreen,
    onPickerOpen,
    onPickerClose,
    onDragStart,
    onDropped,
  } = useProctoring({
    attemptId,
    requireFullscreen,
    closeOnLeave,
    leaveCount,
    currentPosition: index,
    isActive,
    unsavedAnswers: unsaved,
    onAway,
    onLongPhoto,
    onPhotoReload,
    onCounted,
    onClosed,
  });

  const onScreenMayLock = useCallback(() => {
    if (!closeOnLeave) return;
    toast.warning(
      "This device may turn its screen off by itself, which counts as leaving. Touch the screen now and then.",
      { duration: 15_000 },
    );
  }, [closeOnLeave]);
  useKeepScreenOn(onScreenMayLock);

  // ── Navigation ─────────────────────────────────────────────────────────
  const heading = useRef<HTMLHeadingElement>(null);
  const [navOpen, setNavOpen] = useState(false);
  // Kept for this tab, so a page that is loaded again (after the camera, say) opens where it was.
  const placeKey = `examflow.place.${attemptId}`;
  useEffect(() => {
    const id = window.setTimeout(() => {
      const place = Number(readPlace(placeKey));
      if (Number.isInteger(place) && place > 0 && place < questions.length) setIndex(place);
    }, 0);
    return () => window.clearTimeout(id);
  }, [placeKey, questions.length]);
  const go = (next: number) => {
    const place = Math.min(Math.max(next, 0), questions.length - 1);
    setIndex(place);
    try {
      window.sessionStorage.setItem(placeKey, String(place));
    } catch {
      /* private mode */
    }
    setNavOpen(false);
    window.scrollTo({ top: 0 });
    requestAnimationFrame(() => heading.current?.focus());
  };

  const unanswered = answerIds.filter(
    (id) => !isAnswered(answers[id]?.response ?? null) && !withPhotos.has(id),
  ).length;
  const flagged = answerIds.filter((id) => answers[id]?.flagged).length;
  const local = answers[current.answerId]!;
  const lowTime = remaining !== null && remaining <= 5 * 60_000;
  const criticalTime = remaining !== null && remaining <= 60_000;
  const timeText = remaining === null ? "--:--" : formatCountdown(remaining);

  const navigator = (
    <QuestionNavigator
      answerIds={answerIds}
      answers={answers}
      withPhotos={withPhotos}
      current={index}
      onSelect={go}
    />
  );

  return (
    <div className="flex min-h-dvh flex-col bg-muted/30">
      <header className="sticky top-0 z-30 border-b bg-background/95 backdrop-blur">
        <div className="mx-auto flex max-w-6xl items-center gap-3 px-4 py-2.5">
          <div className="min-w-0 flex-1">
            <p className="truncate font-medium" title={examTitle}>
              {examTitle}
            </p>
            <SaveIndicator status={Object.keys(invalid).length > 0 ? "invalid" : autosave.status} />
          </div>
          <div
            className={cn(
              "flex items-center gap-1.5 rounded-md px-2.5 py-1 font-mono text-base font-semibold tabular-nums",
              criticalTime
                ? "bg-destructive text-white"
                : lowTime
                  ? "bg-amber-500/15 text-amber-900 dark:text-amber-200"
                  : "bg-muted",
            )}
            role="timer"
            aria-label={`Time remaining ${timeText}`}
          >
            {timeText}
          </div>
          <Button onClick={() => setConfirmSubmit(true)} disabled={phase !== "running"} size="sm">
            <SendIcon aria-hidden /> Submit
          </Button>
        </div>
        <p className="sr-only" aria-live="assertive">
          {announcement}
        </p>
      </header>

      {autosave.status === "signedout" ? (
        <div role="alert" className="border-b bg-destructive/10">
          <div className="mx-auto flex max-w-6xl flex-wrap items-center gap-3 px-4 py-2 text-sm">
            <AlertTriangleIcon className="size-4 text-destructive" aria-hidden />
            <span className="min-w-0 flex-1 basis-52">
              You are signed out, so answers are only kept on this device. Sign in again, then come
              back to this page.
            </span>
            <Button asChild size="sm">
              <Link href="/login" target="_blank" onClick={onPickerOpen}>
                Sign in again
              </Link>
            </Button>
          </div>
        </div>
      ) : null}

      {outsideFullscreen && !closeOnLeave ? (
        <div className="border-b bg-amber-500/10">
          <div className="mx-auto flex max-w-6xl flex-wrap items-center gap-3 px-4 py-2 text-sm">
            <AlertTriangleIcon className="size-4 text-amber-700" aria-hidden />
            <span className="flex-1">
              This exam asks you to stay in fullscreen. Leaving fullscreen is recorded.
            </span>
            <Button size="sm" variant="outline" onClick={() => void enterFullscreen()}>
              <MaximizeIcon aria-hidden /> Enter fullscreen
            </Button>
          </div>
        </div>
      ) : null}

      <div className="mx-auto grid w-full max-w-6xl flex-1 gap-6 px-4 py-6 lg:grid-cols-[minmax(0,1fr)_17rem]">
        <main id="main" className="flex min-w-0 flex-col gap-4">
          <article
            data-drop-area
            className="rounded-xl border bg-card p-5 sm:p-6"
            aria-labelledby="question-heading"
          >
            <div className="mb-4 flex flex-wrap items-center gap-2">
              <h1
                id="question-heading"
                ref={heading}
                tabIndex={-1}
                className="text-sm font-medium text-muted-foreground outline-none"
              >
                Question {index + 1} of {questions.length}
              </h1>
              <span className="text-xs text-muted-foreground">
                · {QUESTION_TYPE_LABEL[current.type]} · {current.marks}{" "}
                {current.marks === "1" ? "mark" : "marks"}
              </span>
              <Button
                variant={local.flagged ? "secondary" : "ghost"}
                size="sm"
                className="ml-auto"
                aria-pressed={local.flagged}
                onClick={() => setAnswer(current.answerId, { flagged: !local.flagged })}
              >
                <FlagIcon
                  className={local.flagged ? "fill-amber-500 text-amber-600" : undefined}
                  aria-hidden
                />
                {local.flagged ? "Flagged" : "Flag for review"}
              </Button>
            </div>
            <p className="mb-6 text-lg leading-relaxed whitespace-pre-wrap">{current.stem}</p>
            {current.image ? <QuestionImage image={current.image} className="mb-6" eager /> : null}
            <QuestionInput
              key={current.answerId}
              question={current}
              response={local.response}
              error={invalid[current.answerId]}
              onChange={(response) => setAnswer(current.answerId, { response })}
            />
            {current.type === "ESSAY" ? (
              <div className="mt-4 border-t pt-4">
                <AnswerPhotoUpload
                  key={current.answerId}
                  photos={photos[current.answerId] ?? []}
                  status={photoStatus[current.answerId] ?? { busy: null, error: null }}
                  onUpload={(files) => void uploadPhotos(current.answerId, files)}
                  onRemove={(photoId) => void removePhoto(current.answerId, photoId)}
                  onPickerOpen={onPickerOpen}
                  onPickerClose={onPickerClose}
                  onDragStart={onDragStart}
                  onDropped={onDropped}
                />
              </div>
            ) : null}
          </article>

          {/* Phones: "Previous" becomes an icon and the row may wrap, so nothing is cut off. */}
          <div className="flex flex-wrap items-center gap-2">
            <Button variant="outline" onClick={() => go(index - 1)} disabled={index === 0}>
              <ChevronLeftIcon aria-hidden /> <span className="max-sm:sr-only">Previous</span>
            </Button>
            <Sheet open={navOpen} onOpenChange={setNavOpen}>
              <SheetTrigger asChild>
                <Button variant="ghost" className="lg:hidden">
                  <ListIcon aria-hidden /> Questions
                </Button>
              </SheetTrigger>
              <SheetContent side="bottom" className="max-h-[80dvh] overflow-y-auto">
                <SheetHeader>
                  <SheetTitle>Questions</SheetTitle>
                </SheetHeader>
                <div className="px-4 pb-6">{navigator}</div>
              </SheetContent>
            </Sheet>
            <div className="flex-1" />
            {index < questions.length - 1 ? (
              <Button onClick={() => go(index + 1)}>
                Next <ChevronRightIcon aria-hidden />
              </Button>
            ) : (
              <Button onClick={() => setConfirmSubmit(true)} disabled={phase !== "running"}>
                <SendIcon aria-hidden /> Review and submit
              </Button>
            )}
          </div>
        </main>

        <aside className="hidden lg:block">
          <div className="sticky top-20 rounded-xl border bg-card p-4">{navigator}</div>
        </aside>
      </div>

      <AlertDialog
        open={confirmSubmit}
        onOpenChange={(open) => phase === "running" && setConfirmSubmit(open)}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Submit your exam?</AlertDialogTitle>
            <AlertDialogDescription>
              You cannot change your answers after submitting.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <ul className="flex flex-col gap-1 text-sm">
            <li>
              <span className="font-medium tabular-nums">{questions.length - unanswered}</span> of{" "}
              {questions.length} questions answered
            </li>
            {unanswered > 0 ? (
              <li className="text-amber-800 dark:text-amber-300">
                {unanswered} unanswered — they score 0.
              </li>
            ) : null}
            {flagged > 0 ? (
              <li className="text-amber-800 dark:text-amber-300">
                {flagged} still flagged for review.
              </li>
            ) : null}
            {photosBusy ? (
              <li role="status" className="text-amber-800 dark:text-amber-300">
                A photo is still uploading. You can submit when it is done.
              </li>
            ) : photosFailed ? (
              <li className="text-amber-800 dark:text-amber-300">
                A photo could not be uploaded. Check your written answers before submitting.
              </li>
            ) : null}
            <li className="text-muted-foreground">Time left: {timeText}</li>
          </ul>
          <AlertDialogFooter>
            <Button
              variant="ghost"
              onClick={() => setConfirmSubmit(false)}
              disabled={phase !== "running"}
            >
              Keep working
            </Button>
            <Button onClick={() => void submit(false)} disabled={phase !== "running" || photosBusy}>
              {phase === "submitting" ? (
                <Loader2Icon className="animate-spin" aria-hidden />
              ) : (
                <SendIcon aria-hidden />
              )}
              {phase === "submitting" ? "Submitting…" : "Submit now"}
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog
        open={away !== null && phase === "running"}
        onOpenChange={(open) => !open && setAway(null)}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle className="flex items-center gap-2">
              <AlertTriangleIcon className="size-5 text-amber-600" aria-hidden />
              {away?.type === "FULLSCREEN_EXIT" ? "You left fullscreen" : "You left the exam"}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {closeOnLeave && away && away.leaves > 0 ? (
                <>
                  <strong className="text-foreground">This is your only warning.</strong> If you
                  leave again, your exam is submitted and closed at once
                  {failOnLeave ? " and you fail it" : ""}. Your answers are safe and the timer kept
                  running.
                </>
              ) : (
                <>
                  {away?.type === "FULLSCREEN_EXIT"
                    ? "Leaving fullscreen is recorded and shown to your teacher."
                    : `You were away for about ${Math.round((away?.awayMs ?? 0) / 1000)} seconds. Leaving the exam is recorded and shown to your teacher.`}{" "}
                  This happened {recorded} time{recorded === 1 ? "" : "s"} during this attempt. Your
                  answers are safe and the timer kept running.
                </>
              )}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            {outsideFullscreen ? (
              <AlertDialogAction
                onClick={() => {
                  void enterFullscreen();
                  setAway(null);
                }}
              >
                <MaximizeIcon aria-hidden /> Back to fullscreen
              </AlertDialogAction>
            ) : (
              <AlertDialogAction onClick={() => setAway(null)}>Back to the exam</AlertDialogAction>
            )}
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {closeOnLeave && outsideFullscreen && away === null && phase === "running" ? (
        <Cover title="This exam runs in fullscreen" id="fullscreen-title">
          <p className="mt-2 text-sm text-muted-foreground">
            The timer is running. Your answers and photos are kept.
          </p>
          <Button className="mt-4" autoFocus onClick={() => void enterFullscreen()}>
            <MaximizeIcon aria-hidden /> Continue in fullscreen
          </Button>
        </Cover>
      ) : null}

      {phase === "closing" ? (
        <Cover title="You left the exam a second time" id="closing-title" busy>
          <p className="mt-2 text-sm text-muted-foreground">
            Your answers are being submitted and the exam is closing. Keep this page open if you are
            offline.
          </p>
        </Cover>
      ) : null}

      {phase === "timeup" || phase === "stuck" ? (
        <Cover title="Time is up" id="timeup-title" busy={phase === "timeup"}>
          <p className="mt-2 text-sm text-muted-foreground">
            {phase === "timeup"
              ? "Submitting your answers… If you are offline, everything"
              : "Everything"}{" "}
            saved before the deadline is submitted automatically.
          </p>
          {phase === "stuck" ? (
            <Button asChild className="mt-4">
              <a href={lobby}>Back to the exam page</a>
            </Button>
          ) : null}
        </Cover>
      ) : null}
    </div>
  );
}

function readPlace(key: string): string | null {
  try {
    return window.sessionStorage.getItem(key);
  } catch {
    return null;
  }
}

/** Covers the whole exam, so nothing under it can be read or changed. */
function Cover({
  title,
  id,
  busy = false,
  children,
}: {
  title: string;
  id: string;
  busy?: boolean;
  children: ReactNode;
}) {
  return (
    <div
      role="alertdialog"
      aria-modal="true"
      aria-labelledby={id}
      className="fixed inset-0 z-50 flex items-center justify-center bg-background p-6"
    >
      <div className="max-w-sm text-center">
        {busy ? (
          <Loader2Icon className="mx-auto mb-4 size-8 animate-spin text-primary" aria-hidden />
        ) : null}
        <h2 id={id} className="text-xl font-semibold">
          {title}
        </h2>
        {children}
      </div>
    </div>
  );
}

function SaveIndicator({ status }: { status: SaveStatus | "invalid" }) {
  const map = {
    invalid: {
      icon: AlertTriangleIcon,
      text: "An answer is not saved",
      className: "text-destructive",
    },
    saved: { icon: CheckIcon, text: "Saved", className: "text-muted-foreground" },
    saving: { icon: CloudUploadIcon, text: "Saving…", className: "text-muted-foreground" },
    offline: {
      icon: CloudOffIcon,
      text: "Offline — saved on this device",
      className: "text-amber-700 dark:text-amber-300",
    },
    error: {
      icon: CloudOffIcon,
      text: "Retrying save…",
      className: "text-amber-700 dark:text-amber-300",
    },
    signedout: { icon: CloudOffIcon, text: "Signed out", className: "text-destructive" },
  } as const;
  const { icon: Icon, text, className } = map[status];
  return (
    <span
      className={cn("flex items-center gap-1 text-xs", className)}
      role="status"
      aria-live="polite"
    >
      <Icon className="size-3.5 shrink-0" aria-hidden />
      {text}
    </span>
  );
}
