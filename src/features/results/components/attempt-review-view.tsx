import {
  ArrowLeftIcon,
  BookmarkIcon,
  ClockIcon,
  DownloadIcon,
  FlagIcon,
  ShieldCheckIcon,
} from "lucide-react";
import Link from "next/link";
import { LocalTime } from "@/components/local-time";
import { PageHeader } from "@/components/page-header";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import type { LogEntry } from "@/lib/domain/leave-log";
import { formatDuration } from "@/lib/domain/timing";
import type { TeacherAttemptReview } from "../queries";
import { AiNote } from "./ai-note";
import { ReopenExam } from "./reopen-exam";
import { GradeAnswerForm } from "./grade-answer-form";
import { ReviewQuestion } from "./review-question";
import { countOutcomes } from "@/lib/results/outcome";
import { ScoreSummary } from "./score-summary";

const SIGNAL_LABEL = {
  TAB_HIDDEN: "Switched tab or app, or minimised",
  WINDOW_BLUR: "Used another window",
  FULLSCREEN_EXIT: "Left fullscreen",
} as const;

function logTitle(entry: LogEntry): string {
  if (entry.kind === "closed") return "Exam submitted and closed";
  if (entry.kind === "reopened") return "Reopened by the teacher";
  if (entry.kind === "photo") return "Camera or gallery open for long (not counted)";
  return entry.signals.map((s) => SIGNAL_LABEL[s]).join(" + ");
}

const STATUS_LABEL = {
  IN_PROGRESS: "In progress",
  SUBMITTED: "Submitted by the student",
  EXPIRED: "Closed when time ran out",
} as const;

/**
 * One attempt as the exam's teacher (who can grade) or an admin (read-only) sees it: answers
 * with the key, time spent, grading state and the integrity timeline.
 */
export function AttemptReviewView({
  data,
  backHref,
  canGrade,
}: {
  data: TeacherAttemptReview;
  backHref: string;
  canGrade: boolean;
}) {
  const { attempt, student, exam, result, log, items, reopen } = data;
  const finished = attempt.status !== "IN_PROGRESS";
  const usedMs =
    (attempt.submittedAt ?? attempt.deadlineAt).getTime() -
    attempt.startedAt.getTime() -
    attempt.pausedMs;

  return (
    <>
      <PageHeader
        title={`${student.name} — attempt ${attempt.attemptNo}`}
        description={
          <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <Link
              href={backHref}
              className="inline-flex items-center gap-1 underline-offset-4 hover:underline"
            >
              <ArrowLeftIcon className="size-3.5" aria-hidden /> Results
            </Link>
            <span>{exam.title}</span>
            <span>·</span>
            <span>{student.email}</span>
          </span>
        }
        actions={
          finished && result ? (
            <Button asChild variant="outline">
              <a href={`/api/results/${attempt.id}/pdf`}>
                <DownloadIcon aria-hidden /> PDF
              </a>
            </Button>
          ) : null
        }
      />

      {reopen ? (
        <div className="mb-6 flex flex-wrap items-center gap-3 rounded-xl border border-amber-600/40 bg-amber-500/10 p-4 text-sm">
          <FlagIcon className="size-5 shrink-0 text-amber-700 dark:text-amber-400" aria-hidden />
          <p className="min-w-0 flex-1 basis-60">
            <strong>The student left the exam a second time, so it was closed</strong> with{" "}
            {formatDuration(reopen.timeLeftMs)} left.{" "}
            {reopen.check.ok ? "You can let them continue." : reopen.check.message}
          </p>
          {reopen.check.ok && canGrade ? (
            <ReopenExam
              attemptId={attempt.id}
              studentName={student.name}
              timeLeft={formatDuration(reopen.timeLeftMs)}
            />
          ) : null}
        </div>
      ) : null}

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_20rem]">
        <div className="flex min-w-0 flex-col gap-6">
          {result ? (
            <ScoreSummary
              result={result}
              passMarks={exam.passMarks}
              counts={countOutcomes(items.map((item) => item.outcome))}
            />
          ) : null}

          <section aria-labelledby="answers-heading" className="flex flex-col gap-4">
            <h2 id="answers-heading" className="text-lg font-medium">
              Answers
            </h2>
            <ol className="flex flex-col gap-4">
              {items.map((item) => (
                <li key={item.answerId}>
                  <ReviewQuestion
                    item={item}
                    perspective="teacher"
                    meta={
                      <span className="inline-flex flex-wrap items-center gap-x-2 text-xs text-muted-foreground">
                        <span className="inline-flex items-center gap-1">
                          <ClockIcon className="size-3" aria-hidden />
                          {formatDuration(item.timeSpentMs)}
                        </span>
                        {item.flagged ? (
                          <span className="inline-flex items-center gap-1">
                            <BookmarkIcon className="size-3" aria-hidden /> Marked for review
                          </span>
                        ) : null}
                        {item.gradingStatus === "MANUAL" && item.gradedBy ? (
                          <span>Graded by {item.gradedBy}</span>
                        ) : null}
                        {item.gradingStatus === "AI" ? <span>Marked by AI</span> : null}
                      </span>
                    }
                    footer={
                      <>
                        <AiNote ai={item.ai} maxMarks={item.marks} />
                        {finished && canGrade ? (
                          <GradeAnswerForm
                            answerId={item.answerId}
                            maxMarks={item.marks}
                            awarded={item.awarded}
                            feedback={item.feedback}
                            gradingStatus={item.gradingStatus}
                            isEssay={item.type === "ESSAY"}
                            collapsible={item.gradingStatus !== "PENDING_MANUAL"}
                          />
                        ) : null}
                      </>
                    }
                  />
                </li>
              ))}
            </ol>
          </section>
        </div>

        <div className="flex flex-col gap-6 lg:sticky lg:top-6 lg:self-start">
          <Card size="sm">
            <CardHeader>
              <CardTitle>
                <h2>Attempt</h2>
              </CardTitle>
            </CardHeader>
            <CardContent>
              <dl className="grid grid-cols-[7rem_1fr] gap-2 text-sm">
                <dt className="text-muted-foreground">Status</dt>
                <dd>
                  {attempt.submitReason === "VIOLATION"
                    ? "Closed: left the exam a second time"
                    : attempt.waiting
                      ? "Reopened: waiting for the student"
                      : STATUS_LABEL[attempt.status]}
                </dd>
                <dt className="text-muted-foreground">Started</dt>
                <dd>
                  <LocalTime
                    iso={attempt.startedAt.toISOString()}
                    dateStyle="medium"
                    timeStyle="short"
                  />
                </dd>
                <dt className="text-muted-foreground">Finished</dt>
                <dd>
                  {attempt.submittedAt ? (
                    <LocalTime
                      iso={attempt.submittedAt.toISOString()}
                      dateStyle="medium"
                      timeStyle="short"
                    />
                  ) : (
                    "—"
                  )}
                </dd>
                <dt className="text-muted-foreground">Time used</dt>
                <dd>{finished ? formatDuration(usedMs) : "—"}</dd>
              </dl>
            </CardContent>
          </Card>

          <Card size="sm">
            <CardHeader>
              <CardTitle>
                <h2 className="inline-flex items-center gap-2">
                  {attempt.flagCount > 0 ? (
                    <FlagIcon className="size-4 text-amber-600" aria-hidden />
                  ) : (
                    <ShieldCheckIcon className="size-4 text-emerald-600" aria-hidden />
                  )}
                  Integrity events ({attempt.flagCount})
                </h2>
              </CardTitle>
              <CardDescription>
                {data.exam.failOnLeave
                  ? "The first time is a warning, the second time closes the exam and the student fails it. The marks stay as they are."
                  : data.exam.closeOnLeave
                    ? "The first time is a warning, the second time closes the exam. They never change the grade."
                    : "Recorded for the teacher's judgement. They never change the grade automatically."}
              </CardDescription>
            </CardHeader>
            <CardContent>
              {log.length === 0 ? (
                <p className="text-sm text-muted-foreground">None recorded.</p>
              ) : (
                <ol className="flex flex-col gap-2 text-sm" aria-label="Integrity log">
                  {log.map((e) => (
                    <li key={e.id} className="flex flex-col rounded-md bg-muted/50 px-2.5 py-1.5">
                      <span className="flex items-start justify-between gap-2 font-medium">
                        {logTitle(e)}
                        {e.effect ? (
                          <Badge variant={e.effect === "closed" ? "default" : "outline"}>
                            {e.effect === "closed" ? "2nd time" : "Warning"}
                          </Badge>
                        ) : null}
                      </span>
                      <span className="text-xs text-muted-foreground">
                        <LocalTime iso={e.at.toISOString()} dateStyle="medium" timeStyle="medium" />
                        {e.awayMs ? ` · away ${formatDuration(e.awayMs)}` : ""}
                        {e.questionPosition !== null
                          ? ` · on question ${e.questionPosition + 1}`
                          : ""}
                      </span>
                    </li>
                  ))}
                </ol>
              )}
            </CardContent>
          </Card>
        </div>
      </div>
    </>
  );
}
