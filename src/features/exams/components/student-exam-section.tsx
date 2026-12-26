import { ClockIcon, PlayIcon } from "lucide-react";
import Link from "next/link";
import { LocalTime } from "@/components/local-time";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import type { listStudentExams } from "../queries";
import { ExamPhaseBadge } from "./exam-phase-badge";

type StudentExam = Awaited<ReturnType<typeof listStudentExams>>[number];

function ExamCard({ exam }: { exam: StudentExam }) {
  return (
    <Card size="sm" className="h-full">
      <CardHeader>
        <div className="flex flex-wrap items-center gap-2">
          <Badge variant="outline">{exam.subject.code}</Badge>
          <ExamPhaseBadge phase={exam.phase} />
        </div>
        <CardTitle className="mt-2">
          <h3>
            <Link href={`/student/exams/${exam.id}`} className="underline-offset-4 hover:underline">
              {exam.title}
            </Link>
          </h3>
        </CardTitle>
        <CardDescription className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <span className="inline-flex items-center gap-1">
            <ClockIcon className="size-3.5" aria-hidden /> {exam.durationMinutes} min
          </span>
          <span>{exam.totalMarks} marks</span>
          <span>
            {exam.maxAttempts} attempt{exam.maxAttempts === 1 ? "" : "s"}
          </span>
        </CardDescription>
      </CardHeader>
      <CardContent className="text-sm text-muted-foreground">
        {exam.phase === "SCHEDULED" ? (
          <p>
            Opens <LocalTime iso={exam.startsAt.toISOString()} dateStyle="full" timeStyle="short" />
          </p>
        ) : exam.phase === "OPEN" ? (
          <p>
            Open until{" "}
            <LocalTime iso={exam.endsAt.toISOString()} dateStyle="full" timeStyle="short" />
          </p>
        ) : (
          <p>
            Closed{" "}
            <LocalTime iso={exam.endsAt.toISOString()} dateStyle="medium" timeStyle="short" />
          </p>
        )}
        {exam.phase === "OPEN" ? (
          <Button
            asChild
            size="sm"
            className="mt-3"
            variant={exam.activeAttemptId ? "default" : "outline"}
          >
            <Link
              href={
                exam.activeAttemptId
                  ? `/attempt/${exam.activeAttemptId}`
                  : `/student/exams/${exam.id}`
              }
            >
              <PlayIcon aria-hidden />
              {exam.activeAttemptId
                ? "Resume"
                : exam.attemptsUsed >= exam.maxAttempts
                  ? "View"
                  : "Open exam"}
            </Link>
          </Button>
        ) : null}
      </CardContent>
    </Card>
  );
}

/** A titled list of exam cards; nothing when it is empty. */
export function StudentExamSection({
  id,
  title,
  exams,
}: {
  id: string;
  title: string;
  exams: StudentExam[];
}) {
  if (exams.length === 0) return null;
  return (
    <section aria-labelledby={id} className="mb-8">
      <h2 id={id} className="mb-3 text-lg font-medium">
        {title}
      </h2>
      <ul className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
        {exams.map((e) => (
          <li key={e.id}>
            <ExamCard exam={e} />
          </li>
        ))}
      </ul>
    </section>
  );
}

/** The student's exams: open now, coming up, and past. */
export function groupStudentExams(exams: StudentExam[]) {
  return {
    open: exams.filter((e) => e.phase === "OPEN"),
    upcoming: exams.filter((e) => e.phase === "SCHEDULED"),
    closed: exams.filter((e) => e.phase === "CLOSED").reverse(),
  };
}
