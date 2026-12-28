import { CalendarIcon, ClockIcon, FileTextIcon, PlayIcon, RotateCcwIcon } from "lucide-react";
import Link from "next/link";
import { LocalTime } from "@/components/local-time";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import type { StudentExamState } from "@/lib/domain/student-progress";
import { cn } from "@/lib/utils";
import type { listStudentExams } from "../queries";

export type StudentExam = Awaited<ReturnType<typeof listStudentExams>>[number];

const STATE: Record<StudentExamState, { label: string; bar: string; badge: string }> = {
  IN_PROGRESS: {
    label: "In progress",
    bar: "border-t-amber-500",
    badge: "border-amber-600/40 bg-amber-500/10 text-amber-900 dark:text-amber-200",
  },
  NOT_STARTED: {
    label: "Not started",
    bar: "border-t-(--area)",
    badge: "border-(--area)/30 bg-(--area-tint) text-primary",
  },
  UPCOMING: {
    label: "Upcoming",
    bar: "border-t-sky-600",
    badge: "border-sky-600/30 bg-sky-600/10 text-sky-800 dark:text-sky-300",
  },
  COMPLETED: {
    label: "Completed",
    bar: "border-t-emerald-600",
    badge: "border-emerald-600/30 bg-emerald-600/10 text-emerald-800 dark:text-emerald-300",
  },
  MISSED: {
    label: "Missed",
    bar: "border-t-zinc-400",
    badge: "border-zinc-500/30 bg-zinc-500/10 text-zinc-700 dark:text-zinc-300",
  },
};

function ExamWhen({ exam }: { exam: StudentExam }) {
  const [label, date] =
    exam.phase === "SCHEDULED"
      ? ["Opens", exam.startsAt]
      : exam.phase === "OPEN"
        ? ["Open until", exam.endsAt]
        : ["Closed", exam.endsAt];
  return (
    <span className="flex items-start gap-1.5">
      <CalendarIcon className="mt-0.5 size-3.5 shrink-0" aria-hidden />
      <span>
        {label} <LocalTime iso={date.toISOString()} dateStyle="medium" timeStyle="short" />
      </span>
    </span>
  );
}

function ExamAction({ exam }: { exam: StudentExam }) {
  const page = `/student/exams/${exam.id}`;
  if (exam.activeAttemptId) {
    return (
      <Button asChild size="sm">
        <Link href={`/attempt/${exam.activeAttemptId}`}>
          <PlayIcon aria-hidden /> Resume
        </Link>
      </Button>
    );
  }
  if (exam.state === "NOT_STARTED") {
    return (
      <Button asChild size="sm">
        <Link href={page}>
          <PlayIcon aria-hidden /> Open exam
        </Link>
      </Button>
    );
  }
  return (
    <>
      {exam.canStartAgain ? (
        <Button asChild size="sm">
          <Link href={page}>
            <RotateCcwIcon aria-hidden /> Start again
          </Link>
        </Button>
      ) : null}
      <Button asChild size="sm" variant="outline">
        <Link href={page}>View details</Link>
      </Button>
    </>
  );
}

function ExamCard({ exam }: { exam: StudentExam }) {
  const state = STATE[exam.state];
  return (
    <article
      className={cn(
        "flex h-full flex-col gap-3 rounded-xl border border-t-4 bg-card p-4 sm:p-5",
        state.bar,
      )}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Badge variant="outline">{exam.subject.code}</Badge>
        <Badge variant="outline" className={state.badge}>
          {state.label}
        </Badge>
      </div>
      <h3 className="font-medium wrap-break-word">
        <Link href={`/student/exams/${exam.id}`} className="underline-offset-4 hover:underline">
          {exam.title}
        </Link>
      </h3>
      <div className="flex flex-col gap-1.5 text-sm text-muted-foreground">
        <ExamWhen exam={exam} />
        <span className="flex flex-wrap items-center gap-x-4 gap-y-1">
          <span className="inline-flex items-center gap-1.5">
            <FileTextIcon className="size-3.5" aria-hidden /> {exam.totalMarks} marks
          </span>
          <span className="inline-flex items-center gap-1.5">
            <ClockIcon className="size-3.5" aria-hidden /> {exam.durationMinutes} min
          </span>
          {exam.maxAttempts > 1 ? (
            <span>
              {exam.attemptsUsed} of {exam.maxAttempts} attempts used
            </span>
          ) : null}
        </span>
      </div>
      <div className="mt-auto flex flex-wrap gap-2 pt-1">
        <ExamAction exam={exam} />
      </div>
    </article>
  );
}

export function StudentExamCards({ exams }: { exams: StudentExam[] }) {
  return (
    <ul className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
      {exams.map((e) => (
        <li key={e.id}>
          <ExamCard exam={e} />
        </li>
      ))}
    </ul>
  );
}

/** Active first, then what comes next, then the latest finished. */
export function groupStudentExams(exams: StudentExam[]) {
  const active = exams.filter((e) => e.state === "IN_PROGRESS" || e.state === "NOT_STARTED");
  const upcoming = exams.filter((e) => e.state === "UPCOMING");
  const completed = exams.filter((e) => e.state === "COMPLETED").reverse();
  const missed = exams.filter((e) => e.state === "MISSED").reverse();
  return { active, upcoming, completed, all: [...active, ...upcoming, ...completed, ...missed] };
}
